// What is at home: the pantry, the fridge and the freezer. No screen code here, only the rules (so they can be tested).
//
// Kept in the Shop data (Google Sheet tab DB_Shop) as three kinds of records:
//   stock    one row per thing at home in one place:  { id: 'fridge|lapte 1.5% 1l', key, name, place, qty, size, added, out, rid }
//            qty 0 = used up (kept so it can be shown under "Just ran out" and bought again later)
//   homes    the usual place of a product, learned from your choices:  { id: product name (normalized), name, place }
//            place 'none' = not kept in the inventory (bags, cleaning things…): never asked again
//   unsorted a saved receipt whose items still need a place:  { id: receipt id, store, date, items: [{ name, norm, qty, unit }] }

import { normName } from '../receipts/names.js';
import { words, matchProduct, parseIngredient } from './insights.js';

export const PLACES = [
  { id: 'pantry', icon: '🥫', label: 'Pantry' },
  { id: 'fridge', icon: '🧊', label: 'Fridge' },
  { id: 'freezer', icon: '❄️', label: 'Freezer' },
  { id: 'none', icon: '🚫', label: 'None' },
];
export const STORAGE = PLACES.filter((p) => p.id !== 'none');   // the places that hold things
export const placeInfo = (id) => PLACES.find((p) => p.id === id) || null;

/** How many days fridge things stay before "Use soon"; how long used-up things stay under "Just ran out". */
export const USE_SOON_DAYS = 7;
export const RAN_OUT_DAYS = 14;
/** Receipts older than this are not sorted into the inventory by themselves (the food is probably eaten by now). */
export const RECENT_DAYS = 7;

/* ---------- guessing a place from the name on the receipt ---------- */

// Checked in this order: the first rule that matches wins. Words are matched at their start, because receipts cut
// them short ("BRANZA TELEM.", "IAURT GREC.").
const RULES = [
  ['none', /\b(punga|pungi|sacos|sac(i)? menaj|garantie|sgr\b|ambalaj|detergent|balsam rufe|hartie igien|prosop(ape)? hartie|servet|sampon|sapun|gel (de )?dus|pasta (de )?dinti|periu|burete|lavet|odorizant|solutie|inalbitor|dezinfect|baterii|bec\b|folie|scutec|absorbant|tampoane|deodorant|crema (de )?(fata|maini|corp)|mancare (pentru )?(pisic|caini)|hrana)/],
  ['freezer', /\b(cong\b|congel|inghetat|ice ?cream|frozen|mix (de )?legume|cartofi (pai|prajiti)|gheata)/],
  ['pantry', /\b(rosii pas|pasta (de )?(rosii|tomat)|pas\.? ?(de )?rosii|bulion|passata|sos\b|ketchup|mustar|maionez|conserv|ton\b|zacusca|pate\b)/],
  ['fridge', /\b(lapte|iaurt|kefir|sana\b|lapte batut|branz|telem|cascaval|mozzarel|parmez|ricotta|mascarpone|feta\b|smantan|frisca|unt\b|margarin|ou(a|ale)?\b|carne|tocat|pui\b|piept|pulp|aripi|porc|vita|curcan|carnat|crenvurst|sunca|salam|parizer|bacon|kaizer|muschi|pastram|peste|somon|hering|cod\b|creveti|drojdie|hummus|salata|castravet|ardei|dovlecel|vinete|spanac|rucola|ciuperci|patrunjel|marar|ceapa verde|capsun|struguri|lamai|tofu)/],
  ['pantry', /\b(paste\b|spaghet|penne|fusilli|tagliatel|macaroan|orez|faina|malai|gris|zahar|sare\b|piper|boia|condiment|ulei|otet|fasole|naut|linte|mazare uscata|cereale|fulgi|ovaz|musli|biscuit|napolitan|ciocolat|bomboan|chips|covrig|cafea|ceai|miere|gem\b|dulceata|nutella|crema de alune|apa\b|suc\b|bere|vin\b|sirop|paine|chifl|lipii|toast|cartof|ceapa|usturoi|banan|mere\b|pere\b|portocal|mandarin|nuci|alune|migdale|seminte|stafide|praf de copt|vanilie|cacao|budinca|supa instant|bulion de)/],
];

/** A likely place for a product, from words in its name. '' when there is no good guess. */
export function guessPlace(name) {
  const n = ` ${normName(name)} `;
  for (const [place, re] of RULES) if (re.test(n)) return place;
  return '';
}

/* ---------- the usual place of a product ---------- */

/**
 * The place you chose last time for this product (or for another name of the same product), else ''.
 * homes: the 'homes' records; idx: the products from buildProducts (optional).
 */
export function rememberedPlace(norm, homes, idx = null) {
  const byId = homes instanceof Map ? homes : new Map((homes || []).map((h) => [h.id, h]));
  if (byId.get(norm)?.place) return byId.get(norm).place;
  const g = idx?.byNorm?.get(norm);
  if (g) for (const n of g.norms) if (byId.get(n)?.place) return byId.get(n).place;
  return '';
}

/** The key that says two lines are the same product: the product group (same product under other names), else the name. */
export const productKey = (norm, idx = null) => idx?.byNorm?.get(norm)?.key || norm;

/** How a receipt line goes into the inventory: pieces are counted, things sold by weight count as 1 (with the weight). */
export function stockAmount(qty, unit) {
  const q = Number(qty);
  const u = unit || 'buc';
  if (u === 'buc' || !(q > 0)) return { qty: Math.max(1, Math.round(q) || 1), size: '' };
  return { qty: 1, size: `${+q.toFixed(3)} ${u}` };
}

/**
 * The lines of the "Where does it go?" step for one receipt. The same product on two lines becomes one line.
 * Each line: { name, norm, key, qty, size, place, known, why }
 *   known: the place comes from your earlier choice (shown folded away); why: a short reason for a guess.
 */
export function putAwayRows(items, { homes = [], idx = null } = {}) {
  const byNorm = new Map();
  for (const it of items || []) {
    const norm = it.norm || normName(it.name);
    if (!norm) continue;
    const { qty, size } = stockAmount(it.qty, it.unit);
    const cur = byNorm.get(norm);
    if (cur) { cur.qty += qty; continue; }
    byNorm.set(norm, { name: it.name, norm, key: productKey(norm, idx), qty, size });
  }
  return [...byNorm.values()].map((r) => {
    const known = rememberedPlace(r.norm, homes, idx);
    if (known) return { ...r, place: known, known: true, why: 'Your usual place' };
    const guess = guessPlace(r.name);
    return { ...r, place: guess, known: false, why: guess ? `Guess: ${placeInfo(guess).label.toLowerCase()}${guess === 'none' ? ' (not kept in the inventory)' : ''}` : 'New: tap where you put it' };
  });
}

/* ---------- the stock itself ---------- */

export const stockId = (place, key) => `${place}|${key}`;

/**
 * The record after adding qty of a product to a place: the existing one gets more (or comes back if it was used up),
 * otherwise a new one. Returns the record to save.
 */
export function addStock(existing, { key, name, place, qty = 1, size = '', rid = '' }, today) {
  if (existing) {
    const had = existing.qty > 0 ? Number(existing.qty) : 0;
    return { ...existing, name: name || existing.name, qty: had + Number(qty || 1), size: size || existing.size || '', added: today, out: '', rid: rid || existing.rid || '' };
  }
  return { id: stockId(place, key), key, name, place, qty: Number(qty || 1), size: size || '', added: today, out: '', rid };
}

const dayNum = (iso) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 864e5);
export const daysSince = (iso, today) => (iso ? dayNum(today) - dayNum(iso) : 0);

/** Should this be eaten soon? (fridge things that have been there a while) */
export const useSoon = (s, today) => s.place === 'fridge' && s.qty > 0 && daysSince(s.added, today) >= USE_SOON_DAYS;

/**
 * Everything the Inventory screen shows, worked out from the stock records.
 * place: 'all' | 'pantry' | 'fridge' | 'freezer'; search: text typed in the search box.
 */
export function inventoryView(stock, today, { place = 'all', search = '' } = {}) {
  const have = stock.filter((s) => s.qty > 0 && placeInfo(s.place));
  const counts = { all: have.length };
  for (const p of STORAGE) counts[p.id] = have.filter((s) => s.place === p.id).length;
  const q = normName(search);
  const fits = (s) => (place === 'all' || s.place === place) && (!q || normName(s.name).includes(q) || String(s.key).includes(q));
  const byName = (a, b) => String(a.name).localeCompare(String(b.name));
  const shown = have.filter(fits);
  const soon = shown.filter((s) => useSoon(s, today)).sort((a, b) => daysSince(b.added, today) - daysSince(a.added, today));
  const rest = shown.filter((s) => !useSoon(s, today)).sort(byName);
  const ranOut = stock.filter((s) => !(s.qty > 0) && s.out && daysSince(s.out, today) <= RAN_OUT_DAYS && fits(s))
    .sort((a, b) => b.out.localeCompare(a.out));
  return { counts, soon, rest, ranOut };
}

/** How many items wait for a place, over all unsorted receipts. */
export const unsortedCount = (unsorted) => (unsorted || []).reduce((n, u) => n + (u.items?.length || 0), 0);

/* ---------- what is at home for a recipe ---------- */

/** Does a word typed in a recipe fit a word of a product name? Short words must be the same; longer ones may be cut short on the receipt. */
const wordFits = (typed, w) => typed === w || (typed.length >= 5 && w.length >= 4 && (typed.startsWith(w) || w.startsWith(typed)));

/**
 * The inventory records an ingredient or list item means ("fasole" -> FASOLE BOABE 400G, "pasta tomate" -> K. ROSII PAS.500G
 * through your own name for it). Returns { have: records with some left (most first), qty: how many in all,
 * out: the one used up most recently when nothing is left, or null }.
 */
export function findInStock(text, stock, idx = null) {
  const name = parseIngredient(String(text || '')).name;
  const none = { have: [], qty: 0, out: null };
  if (!normName(name)) return none;
  const g = idx ? matchProduct(name, idx) : null;
  const typed = words(name);
  const fits = (s) => {
    if (g && (s.key === g.key || g.norms?.has(s.key))) return true;
    if (!typed.length) return normName(s.name) === normName(name);
    const ws = words(s.name);
    return typed.every((t) => ws.some((w) => wordFits(t, w)));
  };
  const hits = stock.filter((s) => placeInfo(s.place) && s.place !== 'none' && fits(s));
  const have = hits.filter((s) => s.qty > 0).sort((a, b) => b.qty - a.qty);
  const out = have.length ? null : hits.filter((s) => s.out).sort((a, b) => b.out.localeCompare(a.out))[0] || null;
  return { have, qty: have.reduce((a, s) => a + Number(s.qty), 0), out };
}

/** A short label for an ingredient: "🥫 Pantry · 2", or null when it is not at home. */
export function stockLabel(found) {
  if (!found.have.length) return null;
  const places = [...new Set(found.have.map((s) => s.place))].map((p) => placeInfo(p));
  return `${places.map((p) => p.icon).join('')} ${places.length === 1 ? places[0].label : 'At home'} · ${found.qty}`;
}

/**
 * Your recipes sorted by how much of them is at home: [{ recipe, total, have, missing: [ingredient lines], soon }].
 * Only recipes with at least one ingredient at home. soon: it uses something from the fridge that should be eaten soon.
 */
export function cookable(recipes, stock, idx, today, { limit = 5 } = {}) {
  const out = [];
  for (const r of recipes || []) {
    const lines = (r.ingredients || []).filter((l) => normName(l));
    if (!lines.length) continue;
    let have = 0, soon = false;
    const missing = [];
    for (const line of lines) {
      const f = findInStock(line, stock, idx);
      if (f.have.length) { have++; if (f.have.some((s) => useSoon(s, today))) soon = true; } else missing.push(line);
    }
    if (have) out.push({ recipe: r, total: lines.length, have, missing, soon });
  }
  return out.sort((a, b) => (b.have / b.total) - (a.have / a.total) || Number(b.soon) - Number(a.soon) || b.have - a.have
    || String(a.recipe.name).localeCompare(String(b.recipe.name))).slice(0, limit);
}

/**
 * Meals of the last few days not confirmed as cooked yet, with the inventory records their ingredients used.
 * [{ meal, uses: [{ line, rec }] }] (only meals that use something in the inventory).
 */
export function mealsToConfirm(meals, stock, idx, today, { days = 3 } = {}) {
  const from = isoAdd(today, -days);
  return (meals || []).filter((m) => m.date < today && m.date >= from && !m.cooked && m.ingredients?.length)
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((m) => {
      const uses = [];
      for (const line of m.ingredients) {
        const rec = findInStock(line, stock, idx).have[0];
        if (rec && !uses.some((u) => u.rec.id === rec.id)) uses.push({ line, rec });
      }
      return { meal: m, uses };
    }).filter((x) => x.uses.length);
}

const isoAdd = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/* ---------- amounts you type: "2", "0.5", "0,5", "1/2", "½", "1 1/2" ---------- */

const HALVES = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };

/** Amounts are kept with at most 2 decimals (0.1 + 0.2 must not show as 0.30000000000000004). */
export const roundQty = (n) => Math.round(Number(n) * 100) / 100;

/** A typed amount as a number (0 or more), or null when it is not a number. */
export function readAmount(text) {
  let t = String(text ?? '').trim().replace(',', '.');
  if (!t) return null;
  let n = 0;
  t = t.replace(/[½¼¾⅓⅔]/g, (c) => { n += HALVES[c]; return ' '; }).trim();
  const m = t.match(/^(\d+(?:\.\d+)?)?\s*(?:(\d+)\s*\/\s*(\d+))?$/);
  if (!m || (!m[1] && !m[2] && !n)) return null;
  if (m[1]) n += Number(m[1]);
  if (m[2]) { if (!Number(m[3])) return null; n += Number(m[2]) / Number(m[3]); }
  return roundQty(n);
}

/** An amount for showing: 2, 0.5, 1.25 (no trailing zeros). */
export const showQty = (n) => String(roundQty(Number(n) || 0));

/**
 * After cooking: the stock record with `left` of it still at home (0 = used up, marked as ran out today).
 * `left` may be more than the record said (you had more than the app knew).
 */
export function leaveInStock(rec, left, today) {
  const qty = Math.max(0, roundQty(left));
  return { ...rec, qty, out: qty ? '' : today };
}

/** How much of a thing a meal probably used: the count in the ingredient line ("2 oua", "3 buc oua"), else 1. */
export function usedGuess(line) {
  const q = String(parseIngredient(String(line || '')).qty || '').replace(/\s*(buc|bucati|pcs|x)\.?$/i, '');
  const n = readAmount(q);
  return n && n > 0 ? n : 1;
}
