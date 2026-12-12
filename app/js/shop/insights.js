// What the saved receipts tell you: products and their prices per shop, price changes, when something is
// probably running out, what a shopping list will roughly cost, and how the grocery budget is going.
// Pure functions (no screen, no storage), so they are easy to test.
import { normName } from '../receipts/names.js';

/* ---------------- dates (ISO yyyy-mm-dd, counted in whole days, no time zones involved) ---------------- */

const DAY = 86400000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
export const dayNum = (iso) => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY);
export const isoOf = (n) => new Date(n * DAY).toISOString().slice(0, 10);
export const addDays = (iso, n) => isoOf(dayNum(iso) + n);
export const daysBetween = (a, b) => dayNum(b) - dayNum(a);
/** Monday of the week the date is in. */
export const weekStart = (iso) => addDays(iso, -((new Date(dayNum(iso) * DAY).getUTCDay() + 6) % 7));
export const weekDays = (monday) => Array.from({ length: 7 }, (_, i) => addDays(monday, i));
export const daysInMonth = (month) => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();

const r2 = (n) => Math.round(n * 100 + (n >= 0 ? 1e-7 : -1e-7)) / 100;
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/* ---------------- the words of a product name ---------------- */

const STOP = new Set(['cu', 'de', 'si', 'la', 'din', 'in', 'pe', 'pt', 'pentru', 'fara', 'the', 'and', 'with', 'of', 'for',
  'buc', 'bucata', 'bucati', 'kg', 'g', 'gr', 'ml', 'l', 'cl', 'x', 'pcs', 'pc']);
const SIZE = /^\d+(?:[.,]\d+)?(?:kg|g|gr|ml|cl|l|buc|pcs|x|%)?$/;

/** Words that tell products apart: "Lapte UHT 3,5% 1L" -> ["lapte", "uht"] (sizes and little words left out). */
export function words(text) {
  return normName(text).split(/[\s/,-]+/).map((w) => w.replace(/^\.+|\.+$/g, ''))
    .filter((w) => w.length > 1 && !STOP.has(w) && !SIZE.test(w));
}

/** Sizes written in a name: "Lapte 1,5L 3,5%" -> ["1.5l", "3.5%"]. Names with different sizes are different products. */
export function sizes(text) {
  return normName(text).split(/\s+/).filter((w) => SIZE.test(w) && /[a-z%]$/.test(w)).map((w) => w.replace(',', '.'));
}

const jaccard = (a, b) => {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return n / (a.size + b.size - n);
};

/* ---------------- quantities typed by people ---------------- */

const QTY_HEAD = /^(\d+(?:[.,]\d+)?)\s*(kg|g|gr|l|ml|buc|bucati|x|×)?\s+(.+)$/i;
const QTY_TAIL = /^(.+?)\s+(?:x|×)\s*(\d+(?:[.,]\d+)?)$/i;

/** "2 lapte", "lapte x2", "1,5 kg mere", "500 g carne tocata" -> { name, qty } (the qty keeps its unit: "1,5 kg"). */
export function parseQuickAdd(text) {
  const t = String(text || '').trim().replace(/\s+/g, ' ');
  let m = t.match(QTY_TAIL);
  if (m) return { name: m[1].trim(), qty: m[2] };
  m = t.match(QTY_HEAD);
  if (m) {
    const unit = (m[2] || '').toLowerCase();
    return { name: m[3].trim(), qty: unit && unit !== 'x' && unit !== '×' ? `${m[1]} ${unit === 'gr' ? 'g' : unit === 'bucati' ? 'buc' : unit}` : m[1] };
  }
  return { name: t, qty: '' };
}
export const parseIngredient = parseQuickAdd;

/** A typed quantity -> { n, unit }: "2" -> {2, ''}, "500 g" -> {0.5, 'kg'}, "1,5 l" -> {1.5, 'l'}, "" -> {1, ''}. */
export function readQty(qty) {
  const m = String(qty || '').trim().match(/^(\d+(?:[.,]\d+)?)\s*(kg|g|gr|l|ml|buc|bucati|x|×)?$/i);
  if (!m) return { n: 1, unit: '' };
  const n = Number(m[1].replace(',', '.'));
  if (!(n > 0)) return { n: 1, unit: '' };
  const u = (m[2] || '').toLowerCase();
  if (u === 'g' || u === 'gr') return { n: n / 1000, unit: 'kg' };
  if (u === 'ml') return { n: n / 1000, unit: 'l' };
  if (u === 'kg' || u === 'l') return { n, unit: u };
  return { n: n < 100 ? n : 1, unit: '' };
}

/* ---------------- purchases and products ---------------- */

/**
 * Receipts + their item rows (as the app keeps them: [receipt id, line, name, normalized, qty, unit, unit price,
 * amount, discount, net, vat, section, code]) -> one purchase per bought line, with the shop and the date.
 */
export function purchasesFrom(receipts, rows) {
  const byId = new Map(receipts.map((r) => [r.id, r]));
  const out = [];
  for (const a of rows) {
    const r = byId.get(a[0]);
    if (!r || !ISO.test(r.date || '')) continue;
    const amount = Number(a[7]) || 0;
    if (amount <= 0) continue;                         // free things, returned deposits
    const norm = a[3] || normName(a[2]);
    if (!norm) continue;
    const qty = Number(a[4]) > 0 ? Number(a[4]) : 1;
    const discount = Number(a[8]) || 0;
    const unitPrice = Number(a[6]) > 0 ? Number(a[6]) : amount / qty;   // the shelf price (before discounts)
    out.push({ rid: r.id, date: r.date, store: String(r.store || '?').trim(), name: a[2] || norm, norm, qty, unit: a[5] || 'buc',
      unitPrice: r2(unitPrice), amount, discount, net: r2(amount - discount) });
  }
  return out;
}

/**
 * Groups purchases into products. Lines with the same normalized name are one product, in every shop;
 * links the people confirmed ("these two are the same") join more names into one product.
 * links: [{ a, b, same }] with normalized names.
 * aliases: [{ name, norm }] your own names for a product ("pasta tomate" for "K. ROSII PAS.500G"); norm is one of
 * the product's normalized receipt names. One name can stand for several products ("mancare pisici" for every
 * flavour of cat food). Returns { list, byNorm, byKey, byAlias: Map(name -> [products, most bought first]) }.
 */
export function buildProducts(purchases, links = [], aliases = []) {
  const parent = new Map();
  const find = (x) => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r);
    while (parent.get(x) !== r) { const n = parent.get(x); parent.set(x, r); x = n; }
    return r;
  };
  for (const l of links) {
    if (!l || !l.same || !l.a || !l.b) continue;
    for (const n of [l.a, l.b]) if (!parent.has(n)) parent.set(n, n);
    const ra = find(l.a), rb = find(l.b);
    if (ra !== rb) { if (ra < rb) parent.set(rb, ra); else parent.set(ra, rb); }   // the alphabetically first name names the group
  }
  const groups = new Map();
  for (const p of purchases) {
    const key = parent.has(p.norm) ? find(p.norm) : p.norm;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, norms: new Set(), buys: [] }));
    g.norms.add(p.norm);
    g.buys.push(p);
  }
  const list = [...groups.values()].map(finishProduct).sort((a, b) => b.count - a.count || b.lastDate.localeCompare(a.lastDate));
  const byNorm = new Map();
  for (const g of list) for (const n of g.norms) byNorm.set(n, g);
  const byAlias = new Map();
  for (const a of aliases) {
    const g = a && byNorm.get(a.norm);
    const norm = normName(a?.name);
    if (!g || !norm || byNorm.has(norm)) continue;   // a name printed on receipts already means its own product
    if (g.aliases.some((x) => x.norm === norm)) continue;
    g.aliases.push({ name: String(a.name).trim(), norm, words: new Set(words(norm)), id: a.id });
    if (!byAlias.has(norm)) byAlias.set(norm, []);
    byAlias.get(norm).push(g);
  }
  for (const gs of byAlias.values()) gs.sort((a, b) => b.count - a.count || b.lastDate.localeCompare(a.lastDate));
  return { list, byNorm, byKey: new Map(list.map((g) => [g.key, g])), byAlias };
}

/** Every set of words a product can be found by: its receipt names, then each of your own names for it. */
const wordSets = (g) => [g.words, ...(g.aliases || []).map((a) => a.words)];

function finishProduct(g) {
  g.buys.sort((x, y) => x.date.localeCompare(y.date) || x.rid.localeCompare(y.rid));
  g.last = g.buys[g.buys.length - 1];
  g.name = g.last.name;
  g.lastDate = g.last.date;
  g.count = new Set(g.buys.map((b) => b.rid)).size;
  const units = new Map();
  for (const b of g.buys) units.set(b.unit, (units.get(b.unit) || 0) + 1);
  g.unit = [...units].sort((a, b) => b[1] - a[1])[0][0];
  g.priced = g.buys.filter((b) => b.unit === g.unit);               // prices are compared in one unit only
  g.lastPriced = g.priced[g.priced.length - 1];
  g.typicalQty = median(g.priced.map((b) => b.qty));
  const stores = new Map();
  for (const b of g.priced) {
    if (!stores.has(b.store)) stores.set(b.store, { store: b.store, buys: [] });
    stores.get(b.store).buys.push(b);
  }
  g.stores = [...stores.values()].map((s) => {
    const prices = s.buys.map((b) => b.unitPrice);
    return { ...s, latest: s.buys[s.buys.length - 1], min: Math.min(...prices), max: Math.max(...prices),
      avg: r2(prices.reduce((a, x) => a + x, 0) / prices.length), n: s.buys.length };
  }).sort((a, b) => a.latest.unitPrice - b.latest.unitPrice || b.latest.date.localeCompare(a.latest.date));
  g.words = new Set([...g.norms].flatMap(words));
  g.sizes = new Set([...g.norms].flatMap(sizes));
  g.spent = r2(g.buys.reduce((a, b) => a + b.net, 0));
  g.aliases = [];
  return g;
}

/* ---------------- typing mistakes ---------------- */

/**
 * Typing mistakes between two words: a letter missing, a letter too many, two letters swapped, or (in long words
 * only) a wrong letter. Returns how many, or max + 1 when there are more than max.
 * A wrong letter in a short word changes the meaning too often (ceapa / ceafa, mere / pere), so it is not a typo there.
 */
export function typoDistance(a, b, max = 2) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const sub = Math.min(a.length, b.length) >= 8 ? 1 : max + 1;
  let prev2 = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : sub));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2] + 1);   // swapped
      cur.push(d);
      if (d < low) low = d;
    }
    if (low > max) return max + 1;
    prev2 = prev; prev = cur;
  }
  return Math.min(prev[b.length], max + 1);
}

/** How many typing mistakes a word may have: none in words up to 4 letters, 1 up to 7, then 2. */
export const typosAllowed = (word) => (word.length <= 4 ? 0 : word.length <= 7 ? 1 : 2);

/** The word of a product closest to a typed word: { word, d }, or null when none is close enough. */
function closestWord(typed, productWords) {
  if (productWords.has(typed)) return { word: typed, d: 0 };
  const max = typosAllowed(typed);
  if (!max) return null;
  let best = null;
  for (const w of productWords) {
    if (typosAllowed(w) === 0) continue;
    const d = typoDistance(typed, w, max);
    if (d <= max && (!best || d < best.d)) best = { word: w, d };
  }
  return best;
}

/* ---------------- what a typed name means ---------------- */

/**
 * The product a typed name most likely means, and whether it was a guess:
 * { g, fuzzy: false } for the same name or a product that has all the typed words (most bought wins);
 * { g, fuzzy: true, fix: Map(typed word -> product word) } when the words are only spelled a bit differently
 * ("mozarella" -> "Mozzarella"). null when nothing fits.
 */
export function findProduct(text, idx) {
  const norm = normName(text);
  if (!norm || !idx) return null;
  const exact = idx.byNorm.get(norm);
  if (exact) return { g: exact, fuzzy: false };
  const named = idx.byAlias?.get(norm);
  if (named?.length) return { g: named[0], fuzzy: false, alias: true, others: named.length - 1 };
  const w = words(norm);
  if (!w.length) return null;
  const sz = sizes(norm);
  const sizeOk = (g) => !(sz.length && g.sizes.size && !sz.some((s) => g.sizes.has(s)));
  const better = (g, b) => !b || g.count > b.count || (g.count === b.count && g.lastDate > b.lastDate);
  let best = null, bestAlias = false;
  for (const g of idx.list) {
    if (!sizeOk(g) || !better(g, best)) continue;
    const i = wordSets(g).findIndex((set) => w.every((x) => set.has(x)));
    if (i >= 0) { best = g; bestAlias = i > 0; }
  }
  if (best) return { g: best, fuzzy: false, alias: bestAlias };
  // Nothing has exactly these words: allow small typing mistakes (fewest mistakes wins, then most bought).
  let guess = null;
  for (const g of idx.list) {
    if (!sizeOk(g)) continue;
    wordSets(g).forEach((set, i) => {
      const fix = new Map();
      let d = 0;
      for (const x of w) {
        const c = closestWord(x, set);
        if (!c) { d = -1; break; }
        d += c.d;
        if (c.d) fix.set(x, c.word);
      }
      if (d <= 0) return;
      if (!guess || d < guess.d || (d === guess.d && better(g, guess.g))) guess = { g, d, fix, alias: i > 0 };
    });
  }
  return guess ? { g: guess.g, fuzzy: true, fix: guess.fix, alias: guess.alias } : null;
}

/** The product a typed name most likely means (small typing mistakes allowed), or null. */
export const matchProduct = (text, idx) => findProduct(text, idx)?.g || null;

/**
 * A typed name with its misspelled words written like the product you bought: "mozarella" -> "Mozzarella",
 * "2 lapte si mozarela" keeps everything else as typed. null when nothing needs fixing.
 */
export function fixSpelling(text, idx) {
  const m = findProduct(text, idx);
  if (!m?.fuzzy) return null;
  // How the product writes each word (with its accents), e.g. "mozzarella" -> "Mozzarella" or "MOZZARELLA".
  const shown = new Map();
  for (const name of [...m.g.aliases.map((a) => a.name), m.g.name]) {   // your own names first: they are written your way
    for (const tok of String(name).split(/[\s/,()-]+/)) { const n = normName(tok); if (n && !shown.has(n)) shown.set(n, tok); }
  }
  const out = String(text).split(/(\s+)/).map((tok) => {
    const n = normName(tok);
    const to = m.fix.get(n);
    if (!to) return tok;
    let word = shown.get(to) || to;
    if (word === word.toUpperCase()) word = word.toLowerCase();               // receipts often SHOUT
    const firstUp = tok[0] && tok[0] !== tok[0].toLowerCase();
    return firstUp ? word[0].toUpperCase() + word.slice(1) : word.toLowerCase();
  }).join('');
  return out === text ? null : { name: out, product: m.g };
}

/**
 * Suggestions while typing: products you bought (with prices) first, then other names you used (recipe
 * ingredients, earlier list items). Names that start with the typed text come first, then names that contain it,
 * then names that are only spelled a bit differently. Returns [{ name, product }], at most limit.
 */
export function suggestItems(text, idx, others = [], limit = 5) {
  const q = normName(text);
  const qw = words(q);
  if (q.length < 2) return [];
  const rank = (norm, ws) => {
    if (norm.startsWith(q)) return 0;
    if (ws.some((x) => x.startsWith(q))) return 1;
    if (norm.includes(q)) return 2;
    if (!qw.length) return -1;
    // The last word may still be half typed: compare it with the start of each word.
    const ok = qw.every((x, i) => {
      const last = i === qw.length - 1;
      return ws.some((y) => {
        if (y === x || (last && y.startsWith(x))) return true;
        const max = typosAllowed(x);
        if (max && typoDistance(x, y, max) <= max) return true;
        if (!last || x.length < 4) return false;
        const most = Math.max(1, max);
        return [x.length - 1, x.length, x.length + 1].some((n) => typoDistance(x, y.slice(0, n), most) <= most);
      });
    });
    return ok ? 3 : -1;
  };
  const hits = [];
  const seen = new Set();
  if (idx) {
    for (const g of idx.list) {
      const r = rank(normName(g.name), [...g.words]);
      const best = r < 0 ? Math.max(-1, ...[...g.norms].map((n) => rank(n, words(n)))) : r;
      // Your own name for it, when it fits the typed text better ("pasta" -> "pasta tomate", not "K. ROSII PAS.500G").
      let alias = null;
      for (const a of g.aliases) {
        if (seen.has(a.norm)) continue;   // the same name of yours for several products: suggested once
        const ra = rank(a.norm, [...a.words]);
        if (ra >= 0 && (best < 0 || ra < best) && (!alias || ra < alias.r)) alias = { name: a.name, r: ra };
      }
      if (alias) seen.add(normName(alias.name));
      if (alias) hits.push({ name: alias.name, product: g, r: alias.r, i: hits.length });
      else if (best >= 0) hits.push({ name: g.name, product: g, r: best, i: hits.length });
      seen.add(normName(g.name));
    }
  }
  for (const name of others) {
    const n = normName(name);
    if (!n || seen.has(n)) continue;
    seen.add(n);
    const r = rank(n, words(n));
    if (r < 0 || (idx && findProduct(n, idx))) continue;   // a product you bought already stands for it (maybe spelled better)
    hits.push({ name, product: null, r: r + 0.5, i: hits.length });
  }
  return hits.sort((a, b) => a.r - b.r || a.i - b.i).slice(0, limit).map(({ name, product }) => ({ name, product }));
}

/** Products whose name contains the typed text (for search and suggestions), most bought first. */
export function searchProducts(idx, text, limit = Infinity) {
  const q = normName(text);
  if (!q) return idx.list.slice(0, limit);
  const out = [];
  for (const g of idx.list) {
    if (normName(g.name).includes(q) || [...g.norms].some((n) => n.includes(q)) || g.aliases.some((a) => a.norm.includes(q))) out.push(g);
    if (out.length >= limit) break;
  }
  return out;
}

/** Last price paid, and the cheapest shop seen recently when it is another, cheaper one. */
export function priceHint(g, today, { maxAge = 120 } = {}) {
  if (!g) return null;
  const last = g.lastPriced;
  const best = g.stores.find((s) => daysBetween(s.latest.date, today) <= maxAge);
  const cheaper = best && best.store !== last.store && best.latest.unitPrice < last.unitPrice - 0.005 ? best.latest : null;
  return { last, cheaper, unit: g.unit };
}

/* ---------------- price alerts ---------------- */

/**
 * up / down: the price at a shop changed compared with what you usually paid there.
 * cheaper: the shop you bought it from last is noticeably dearer than another shop you also buy it from.
 * dismissed: Set of alert ids the people closed.
 */
export function findAlerts(idx, today, dismissed = new Set()) {
  const out = [];
  for (const g of idx.list) {
    for (const s of g.stores) {
      if (s.n < 2 || daysBetween(s.latest.date, today) > 45) continue;
      const before = median(s.buys.slice(0, -1).map((b) => b.unitPrice));
      const now = s.latest.unitPrice;
      const diff = r2(now - before);
      const pct = before ? diff / before : 0;
      if (pct >= 0.08 && diff >= 0.1) out.push({ type: 'up', product: g, store: s.store, from: r2(before), to: now, pct, date: s.latest.date });
      else if (pct <= -0.1 && diff <= -0.1) out.push({ type: 'down', product: g, store: s.store, from: r2(before), to: now, pct, date: s.latest.date });
    }
    const recent = g.stores.filter((s) => daysBetween(s.latest.date, today) <= 90);
    if (recent.length >= 2) {
      const here = recent.find((s) => s.store === g.lastPriced.store);
      const best = recent[0];
      if (here && best.store !== here.store && daysBetween(here.latest.date, today) <= 45) {
        const diff = r2(here.latest.unitPrice - best.latest.unitPrice);
        const pct = diff / here.latest.unitPrice;
        if (pct >= 0.08 && diff >= 0.1) {
          out.push({ type: 'cheaper', product: g, store: here.store, to: here.latest.unitPrice, other: best.store,
            otherPrice: best.latest.unitPrice, otherDate: best.latest.date, pct: -pct, date: here.latest.date });
        }
      }
    }
  }
  const order = { cheaper: 0, up: 1, down: 2 };
  return out
    .map((a) => ({ ...a, id: `${a.type}|${a.product.key}|${a.store}|${a.date}|${a.to}` }))
    .filter((a) => !dismissed.has(a.id))
    .sort((a, b) => order[a.type] - order[b.type] || Math.abs(b.pct) - Math.abs(a.pct));
}

/**
 * Products from different shops whose names look alike ("Banane" / "Banane cal. 1"): maybe the same thing,
 * written differently by each shop. Pairs the people already answered (same or not) are left out. Best first.
 */
export function suggestLinks(idx, links = [], { max = 6 } = {}) {
  const answered = new Set();
  for (const l of links) if (l && l.a && l.b) { answered.add(`${l.a}|${l.b}`); answered.add(`${l.b}|${l.a}`); }
  const byWord = new Map();                     // only pairs that share a real word are compared
  for (const g of idx.list) {
    for (const w of g.words) if (w.length >= 4) {
      if (!byWord.has(w)) byWord.set(w, []);
      byWord.get(w).push(g);
    }
  }
  const seen = new Set();
  const out = [];
  for (const group of byWord.values()) {
    if (group.length > 60) continue;            // a word on everything ("bio") says nothing
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i], b = group[j];
        const pair = a.key < b.key ? `${a.key}|${b.key}` : `${b.key}|${a.key}`;
        if (seen.has(pair)) continue;
        seen.add(pair);
        if (answered.has(pair) || a.unit !== b.unit) continue;
        const shops = new Set(a.stores.map((s) => s.store));
        if (b.stores.some((s) => shops.has(s.store))) continue;      // one shop names one product one way
        if (a.sizes.size && b.sizes.size && ![...a.sizes].some((s) => b.sizes.has(s))) continue;
        const sim = jaccard(a.words, b.words);
        if (sim >= 0.5) out.push({ a, b, sim, id: pair });
      }
    }
  }
  return out.sort((x, y) => y.sim - x.sim || (y.a.count + y.b.count) - (x.a.count + x.b.count)).slice(0, max);
}

/* ---------------- restock reminders ---------------- */

/**
 * For things bought on at least 3 different days: how long one purchase usually lasts, and when it is due again.
 * The amount bought counts (4 packs last longer than 1). marks: Map(id -> { until, stop }) of snoozed / stopped ones.
 * Returns { due, soon, later, learning, stopped }.
 */
export function restockPlan(idx, today, marks = new Map(), { soonDays = 4 } = {}) {
  const due = [], soon = [], later = [], learning = [], stopped = [];
  for (const g of idx.list) {
    const days = new Map();
    for (const b of g.priced) if (b.date <= today) days.set(b.date, (days.get(b.date) || 0) + b.qty);
    const dates = [...days.keys()].sort();
    if (dates.length < 3) {
      if (dates.length === 2) learning.push({ product: g, times: 2, last: dates[1] });
      continue;
    }
    const recent = dates.slice(-8);
    const first = recent[0], last = recent[recent.length - 1];
    const span = daysBetween(first, last);
    if (span < 4) continue;
    const used = recent.slice(0, -1).reduce((a, d) => a + days.get(d), 0);
    const rate = used / span;                                     // used per day
    const lasts = Math.min(120, Math.max(1, days.get(last) / rate));
    const since = daysBetween(last, today);
    if (since > Math.max(45, 3 * lasts)) continue;                // not bought any more
    const dueDate = addDays(last, Math.round(lasts));
    const entry = { product: g, id: `restock|${g.key}`, lasts: Math.round(lasts), every: Math.round(span / (recent.length - 1)),
      last, since, dueDate, over: daysBetween(dueDate, today), times: dates.length };
    const m = marks.get(entry.id);
    if (m?.stop) { stopped.push(entry); continue; }
    entry.snoozed = Boolean(m?.until && m.until > today);
    if (entry.snoozed) entry.until = m.until;
    if (!entry.snoozed && entry.over >= 0) due.push(entry);
    else if (!entry.snoozed && entry.over >= -soonDays) soon.push(entry);
    else later.push(entry);
  }
  due.sort((a, b) => b.over - a.over);
  soon.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  later.sort((a, b) => (a.until || a.dueDate).localeCompare(b.until || b.dueDate));
  learning.sort((a, b) => b.last.localeCompare(a.last));
  return { due, soon, later, learning, stopped };
}

/* ---------------- what a shopping list will cost ---------------- */

/** How much of a product a list line means, in the product's unit: "2" -> 2 usual purchases, "500 g" -> 0.5 kg. */
function amountFor(qty, g) {
  const q = readQty(qty);
  if (q.unit && q.unit === g.unit) return q.n;
  return (q.unit ? 1 : q.n) * (g.typicalQty || 1);
}

/**
 * items: [{ id, name, qty }] -> what each will roughly cost (at the price paid last time), the total,
 * and what everything you know prices for would cost in each shop: [{ store, total, covered }].
 */
export function estimateList(items, idx, today) {
  const rows = items.map((it) => {
    const m = findProduct(it.name, idx);
    const g = m?.g;
    if (!g) return { id: it.id, g: null, est: null };
    const amount = amountFor(it.qty, g);
    return { id: it.id, g, fuzzy: m.fuzzy, alias: Boolean(m.alias), others: m.others || 0, amount, est: r2(amount * g.lastPriced.unitPrice), hint: priceHint(g, today) };
  });
  const priced = rows.filter((r) => r.g);
  const recent = (s) => daysBetween(s.latest.date, today) <= 180;
  const names = new Set(priced.flatMap((r) => r.g.stores.filter(recent).map((s) => s.store)));
  const stores = [...names].map((store) => {
    let total = 0, covered = 0;
    for (const r of priced) {
      const s = r.g.stores.find((x) => x.store === store && recent(x));
      if (!s) continue;
      covered++;
      total += r.amount * s.latest.unitPrice;
    }
    return { store, total: r2(total), covered };
  }).sort((a, b) => b.covered - a.covered || a.total - b.total);
  return { rows, byId: new Map(rows.map((r) => [r.id, r])), total: r2(priced.reduce((a, r) => a + r.est, 0)), priced: priced.length, stores };
}

/* ---------------- the grocery budget ---------------- */

/**
 * month 'yyyy-mm'; receipts [{date,total,store}] of the month; expenses [{date,amount}] of the month in the grocery
 * category of the budget; purchases of the month (for the biggest items). source: which one counts as spent:
 * 'receipts', 'expenses' or 'max' (the higher one, so a receipt also entered as an expense is not counted twice).
 */
export function budgetSummary({ month, today, monthly = 0, source = 'max', receipts = [], expenses = [], purchases = [],
  prevReceipts = [], prevExpenses = [] }) {
  const dim = daysInMonth(month);
  const cur = today.slice(0, 7);
  const state = cur === month ? 'current' : cur > month ? 'past' : 'future';
  const sumR = r2(receipts.reduce((a, r) => a + (Number(r.total) || 0), 0));
  const sumE = r2(expenses.reduce((a, t) => a + (Number(t.amount) || 0), 0));
  const useReceipts = source === 'receipts' || (source === 'max' && sumR >= sumE);
  const spent = useReceipts ? sumR : sumE;
  const entries = (useReceipts ? receipts.map((r) => ({ date: r.date, amount: r.total })) : expenses)
    .map((e) => ({ date: e.date, amount: Number(e.amount) || 0 }));
  const day = state === 'current' ? Number(today.slice(8, 10)) : state === 'past' ? dim : 0;
  const daysLeft = state === 'current' ? dim - day + 1 : state === 'future' ? dim : 0;   // today included
  const remaining = r2(monthly - spent);
  const projection = state === 'current' && day >= 5 ? r2((spent / day) * dim) : null;

  const weeks = [];                                       // Monday to Sunday, cut at the month's edges
  for (let d = `${month}-01`; d.slice(0, 7) === month;) {
    let end = addDays(weekStart(d), 6);
    if (end.slice(0, 7) !== month) end = `${month}-${String(dim).padStart(2, '0')}`;
    const n = daysBetween(d, end) + 1;
    const inWeek = entries.filter((e) => e.date >= d && e.date <= end);
    const amount = r2(inWeek.reduce((a, e) => a + e.amount, 0));
    weeks.push({ from: d, to: end, days: n, spent: amount, count: inWeek.length, allowance: monthly ? r2((monthly * n) / dim) : 0, current: today >= d && today <= end });
    d = addDays(end, 1);
  }
  const outside = r2(spent - weeks.reduce((a, w) => a + w.spent, 0));   // expenses dated outside the month

  const stores = new Map();
  for (const r of receipts) {
    const s = stores.get(r.store) || { store: r.store, total: 0, visits: 0 };
    s.total += Number(r.total) || 0;
    s.visits++;
    stores.set(r.store, s);
  }
  const byItem = new Map();
  for (const p of purchases) {
    const it = byItem.get(p.norm) || { name: p.name, amount: 0, times: 0 };
    it.amount += p.net;
    it.times++;
    byItem.set(p.norm, it);
  }
  const prev = r2(useReceipts ? prevReceipts.reduce((a, r) => a + (Number(r.total) || 0), 0)
    : prevExpenses.reduce((a, t) => a + (Number(t.amount) || 0), 0));
  const thisWeek = weeks.find((w) => w.current) || null;
  return {
    month, state, monthly, spent, sumReceipts: sumR, sumExpenses: sumE, used: useReceipts ? 'receipts' : 'expenses',
    remaining, pct: monthly ? spent / monthly : 0, day, dim, daysLeft,
    perDay: daysLeft && remaining > 0 ? r2(remaining / daysLeft) : 0,
    projection, over: projection != null && monthly ? r2(projection - monthly) : null,
    weeks, thisWeek, outside,
    stores: [...stores.values()].map((s) => ({ ...s, total: r2(s.total), avg: r2(s.total / s.visits) })).sort((a, b) => b.total - a.total),
    topItems: [...byItem.values()].map((x) => ({ ...x, amount: r2(x.amount) })).sort((a, b) => b.amount - a.amount).slice(0, 6),
    prev, change: prev ? (spent - prev) / prev : null,
  };
}
