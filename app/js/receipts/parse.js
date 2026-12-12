// Turns the text lines of a receipt into structured data (store, date, total, items) and checks that it adds up.
// Pure functions, no browser needed: the same code is tested in Node and runs on the phone.
import { PROFILES, GENERIC, profileById } from './profiles.js';
import { normName, normUnit } from './names.js';

export const r2 = (n) => Math.round(n * 100 + (n >= 0 ? 1e-7 : -1e-7)) / 100;
const r3 = (n) => Math.round(n * 1000 + (n >= 0 ? 1e-7 : -1e-7)) / 1000;

const LOOKALIKE = { O: '0', o: '0', Q: '0', D: '0', I: '1', l: '1', S: '5', B: '8' };
const fixDigits = (str) => String(str ?? '').replace(/[OoQDIlSB]/g, (c) => LOOKALIKE[c]);

/** "1.234,56", "14,99", "RON15.49", "-0,10", "2,70-" -> number (NaN when there are no digits). */
export function toNum(s) {
  let t = String(s ?? '').replace(/[^\d.,\-]/g, '');
  const neg = t.includes('-');
  t = t.replace(/-/g, '');
  if (!/\d/.test(t)) return NaN;
  const dot = t.lastIndexOf('.'), comma = t.lastIndexOf(',');
  if (dot >= 0 && comma >= 0) {
    t = dot > comma ? t.replace(/,/g, '') : t.replace(/\./g, '').replace(',', '.');
  } else if (comma >= 0) {
    t = t.split(',').length > 2 ? t.replace(/,/g, '') : t.replace(',', '.');
  } else if (dot >= 0 && t.split('.').length > 2) {
    t = t.replace(/\./g, '');
  }
  const v = Number(t);
  return Number.isNaN(v) ? NaN : neg ? -v : v;
}

/** Tidy lines: no empty lines, odd spaces and symbols replaced by plain ones. */
export function cleanLines(raw) {
  return (raw || [])
    .map((l) => String(l)
      .replace(/[   \t]/g, ' ')
      .replace(/[​-‍﻿]/g, '')
      .replace(/[×✕]/g, 'x')
      .replace(/[–—−]/g, '-')
      .replace(/\s+/g, ' ')
      .replace(/(\d[.,]) (\d{2})(?!\d)/g, '$1$2')   // "19, 69": a space read inside a price
      .trim())
    .filter(Boolean);
}

export function detectProfile(text) {
  let best = null, bestScore = 0;
  for (const p of PROFILES) {
    const s = p.detect.reduce((a, re) => a + (re.test(text) ? 1 : 0), 0);
    if (s > bestScore) { best = p; bestScore = s; }
  }
  return best || GENERIC;
}

/* ---------------- line -> token ---------------- */

function tokenize(line, p) {
  let m;
  for (const re of p.discount || []) {
    if ((m = re.exec(line))) return { t: 'discount', label: m.groups.label || '', amount: Math.abs(toNum(m.groups.amount)) };
  }
  for (const re of p.qty || []) {
    if ((m = re.exec(line))) {
      const g = m.groups;
      return {
        t: 'qty', qty: toNum(fixDigits(g.qty)), unit: normUnit(g.unit || g.unit2),
        unitPrice: g.unitPrice ? toNum(g.unitPrice) : null,
        amount: g.amount ? toNum(g.amount) : null, vat: g.vat || '',
        raw: { qty: g.qty, unitPrice: g.unitPrice || '', amount: g.amount || '' },
      };
    }
  }
  if (p.item && (m = p.item.exec(line))) {
    return { t: 'item', name: m.groups.name.trim(), amount: toNum(m.groups.amount), vat: m.groups.vat || '', raw: { amount: m.groups.amount } };
  }
  if (p.code && p.code.test(line)) return { t: 'code', code: line };
  return { t: 'text', text: line };
}

/* ---------------- items ---------------- */

function findRegion(lines, p) {
  let start = 0, end = lines.length;
  if (p.start) {
    const i = lines.findIndex((l) => p.start.test(l));
    if (i >= 0) start = i + 1;
  }
  if (p.end) {
    const j = lines.findIndex((l, i) => i >= start && p.end.test(l));
    if (j >= 0) end = j;
  }
  return [start, end];
}

function assemble(lines, [start, end], p) {
  const items = [];
  let names = [];        // text lines waiting for their quantity line
  let loose = null;      // a quantity line (no amount) waiting for its item line
  let section = '';
  const last = () => items[items.length - 1];
  const push = (it) => { items.push({ discount: 0, code: '', section, ...it }); names = []; };

  for (let i = start; i < end; i++) {
    const t = tokenize(lines[i], p);
    if (t.t === 'discount') {
      const it = last();
      if (it && t.amount) it.discount = r2(it.discount + t.amount);
    } else if (t.t === 'qty') {
      if (t.amount == null) {
        // Quantity line without an amount: it belongs to the item just above (if the sums match) or the one below.
        const it = last();
        if (it && !it.qtyGiven && it.unitPrice != null && Math.abs(r2(t.qty * t.unitPrice) - it.amount) <= 0.011 + 0.002 * t.qty) {
          Object.assign(it, { qty: t.qty, unit: t.unit || 'kg', unitPrice: t.unitPrice, qtyGiven: true, raw: { ...it.raw, qty: t.raw.qty, unitPrice: t.raw.unitPrice } });
        } else loose = t;
      } else {
        push({ name: names.join(' '), qty: t.qty, unit: t.unit, unitPrice: t.unitPrice, amount: t.amount, vat: t.vat, qtyGiven: true, raw: t.raw });
      }
    } else if (t.t === 'item') {
      const q = loose; loose = null;
      push({
        name: t.name, amount: t.amount, vat: t.vat,
        qty: q ? q.qty : 1, unit: q ? q.unit : 'buc', unitPrice: q ? q.unitPrice : t.amount, qtyGiven: Boolean(q),
        raw: { qty: q?.raw.qty || '1', unitPrice: q?.raw.unitPrice || t.raw.amount, amount: t.raw.amount },
      });
    } else if (t.t === 'code') {
      if (p.codeAfter && names.length) {
        // The barcode follows the item line, so the text just above it was an item whose price could not be read.
        const name = names.join(' ').replace(/\s+(?:\S*[^\w\s%]\S*|\S)$/, '').trim();
        push({ name, amount: 0, vat: '', qty: 1, unit: 'buc', unitPrice: null, qtyGiven: false, missing: true, raw: { qty: '1', unitPrice: '', amount: '' } });
      }
      const it = last();
      if (it && !it.code) it.code = t.code;
    } else {
      const nextLine = lines[i + 1] !== undefined && i + 1 < end ? tokenize(lines[i + 1], p) : null;
      const heading = p.sections && !(nextLine && nextLine.t === 'qty') && /[a-zăâîșțş]/.test(t.text);
      if (heading) { section = t.text; names = []; }
      else if (p.names === 'multi') names.push(t.text);
      else names = [t.text];
    }
  }
  return items.filter((it) => it.name || it.amount);
}

/* ---------------- header / footer details ---------------- */

function ymd(g) {
  let y = Number(g.y), m = Number(g.m), d = Number(g.d);
  if (y < 100) y += 2000;
  if (!(y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return '';
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function firstMatch(lines, res, pick) {
  for (const re of res || []) {
    for (const line of lines) {
      const m = re.exec(line);
      if (m) { const v = pick(m.groups, line); if (v) return v; }
    }
  }
  return '';
}

function extractMeta(lines, p) {
  const all = (res) => {
    const out = [];
    for (const line of lines) for (const re of res || []) { const m = re.exec(line); if (m) out.push(toNum(String(m.groups.v).replace(/(\d)-(\d{2})$/, '$1.$2'))); }
    return out.filter((n) => !Number.isNaN(n));
  };
  const meta = {
    totals: all(p.totals), subtotals: all(p.subtotals), payments: all(p.payments),
    slips: all(p.slips),
    date: firstMatch(lines, p.date, ymd),
    time: firstMatch(lines, p.time, (g) => `${String(g.h).padStart(2, '0')}:${g.mi}`),
    receiptNo: firstMatch(lines, p.receiptNo, (g) => g.v),
    branch: firstMatch(lines, p.branch, (g) => (/^\d+$/.test(g.v) ? `Store ${g.v}` : g.v.trim())),
    vat: {}, adjust: [], payment: '',
  };
  for (const line of lines) {
    for (const re of p.vat || []) {
      const m = re.exec(line);
      if (m) meta.vat[m.groups.l] = toNum(m.groups.rate);
    }
    for (const a of p.adjust || []) {
      const m = a.re.exec(line);
      if (m) { const v = toNum(m.groups.v); if (!Number.isNaN(v) && v) meta.adjust.push({ label: a.label, amount: a.sign * v }); }
    }
  }
  const text = lines.join('\n');
  for (const [re, label] of p.paymentWord || []) if (re.test(text)) { meta.payment = label; break; }
  if (!meta.payment) meta.payment = /\b(?:numerar|cash)\b/i.test(text) && !/\bcard\b/i.test(text) ? 'Cash' : /\bcard\b|mastercard|visa|maestro/i.test(text) ? 'Card' : '';
  return meta;
}

/* ---------------- checks and self-correction ---------------- */

const digits = (s) => String(s ?? '').replace(/\D/g, '');
const tol = (qty) => 0.011 + 0.002 * Math.abs(qty);
const net = (it) => r2(it.amount - (it.discount || 0));
const sumNet = (items) => r2(items.reduce((a, it) => a + net(it), 0));

function editDistance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

const lineOk = (it) => it.unitPrice == null || Math.abs(r2(it.qty * it.unitPrice) - it.amount) <= tol(it.qty);
const decimalsOf = (s) => { const m = String(s || '').match(/[.,](\d+)$/); return m ? m[1].length : 2; };

/** Changes that would make "quantity × unit price = amount" true, with how many digits each would change. */
function lineCandidates(it, amountTrusted) {
  const out = [];
  const add = (field, value, decimals) => {
    const dist = editDistance(digits(it.raw?.[field]), digits(value.toFixed(decimals)));
    out.push({ field, value, dist });
  };
  if (it.unit === 'buc' || !it.unit) {
    const q = Math.round(it.amount / it.unitPrice);
    if (q >= 1 && Math.abs(r2(q * it.unitPrice) - it.amount) <= tol(q)) add('qty', q, decimalsOf(it.raw?.qty));
  } else {
    const q = r3(it.amount / it.unitPrice);
    if (q > 0 && Math.abs(r2(q * it.unitPrice) - it.amount) <= tol(q)) add('qty', q, decimalsOf(it.raw?.qty));
  }
  if (it.qty > 0) {
    const u = r2(it.amount / it.qty);
    if (Math.abs(r2(it.qty * u) - it.amount) <= tol(it.qty)) add('unitPrice', u, 2);
  }
  if (!amountTrusted) add('amount', r2(it.qty * it.unitPrice), decimalsOf(it.raw?.amount));
  return out;
}

function chooseTotal(meta, itemsNet, adjustSum) {
  // Every independent place that states the total votes for its value; the value with most sources wins.
  const rank = { total: 0, payments: 1, slip: 2, subtotal: 3 };
  const sources = [];
  for (const v of meta.totals) sources.push({ v, src: 'total' });
  if (meta.payments.length) sources.push({ v: r2(meta.payments.reduce((a, b) => a + b, 0)), src: 'payments' });
  for (const v of meta.slips) sources.push({ v, src: 'slip' });
  for (const v of meta.subtotals) sources.push({ v, src: 'subtotal' });
  const fromItems = r2(itemsNet + adjustSum);
  const groups = [];
  for (const s of sources) {
    const g = groups.find((x) => Math.abs(x.v - s.v) <= 0.011);
    if (g) g.srcs.add(s.src); else groups.push({ v: s.v, srcs: new Set([s.src]) });
  }
  for (const g of groups) g.votes = g.srcs.size + (Math.abs(fromItems - g.v) <= 0.011 ? 1 : 0);
  groups.sort((a, b) => b.votes - a.votes || Math.min(...[...a.srcs].map((x) => rank[x])) - Math.min(...[...b.srcs].map((x) => rank[x])));
  if (groups.length) return { total: groups[0].v, source: [...groups[0].srcs].sort((a, b) => rank[a] - rank[b])[0], votes: groups[0].votes };
  return itemsNet ? { total: fromItems, source: 'items', votes: 0 } : { total: null, source: '', votes: 0 };
}

function reconcile(items, meta) {
  const notes = [];
  const adjustSum = r2(meta.adjust.reduce((a, x) => a + x.amount, 0));
  for (const it of items) {
    if (it.unitPrice == null && it.qty) { it.unitPrice = r2(it.amount / it.qty); it.derived = true; }
    it.flags = [];
  }
  let pick = chooseTotal(meta, sumNet(items), adjustSum);
  const sumOk = () => pick.total != null && Math.abs(r2(sumNet(items) + adjustSum) - pick.total) <= 0.011;

  // 1. "quantity × price = amount" on every line: repair a single misread number when the maths shows which one.
  const trusted = sumOk();
  for (const it of items) {
    if (lineOk(it)) continue;
    const c = lineCandidates(it, trusted).filter((x) => x.dist <= 2).sort((a, b) => a.dist - b.dist);
    if (c.length && (c.length === 1 || c[0].dist < c[1].dist)) {
      const was = it[c[0].field];
      it[c[0].field] = c[0].value;
      if (c[0].field === 'amount') it.raw = { ...it.raw, amount: c[0].value.toFixed(2) };
      it.fixed = `${c[0].field === 'qty' ? 'Quantity' : c[0].field === 'unitPrice' ? 'Unit price' : 'Amount'} read as ${was}, corrected to ${c[0].value} so the line adds up`;
      notes.push(it.fixed);
    }
  }
  pick = chooseTotal(meta, sumNet(items), adjustSum);

  // 2. One line still looks wrong and the receipt total says what it should be: use that.
  if (!sumOk() && pick.total != null) {
    const delta = r2(pick.total - adjustSum - sumNet(items));
    const bad = items.filter((it) => it.missing || !lineOk(it) || decimalsOf(it.raw?.amount) !== 2);
    if (bad.length === 1 && Math.abs(delta) > 0.001) {
      const it = bad[0];
      const cand = r2(it.amount + delta);
      const close = it.missing ? cand > 0
        : decimalsOf(it.raw?.amount) === 3 ? oneExtraDigit(digits(it.raw.amount), digits(cand.toFixed(2)))
          : editDistance(digits(it.raw?.amount), digits(cand.toFixed(2))) <= 2 || Math.abs(delta) <= 0.5;
      if (cand >= 0 && close && (it.unitPrice == null || it.qty === 1 || Math.abs(r2(it.qty * it.unitPrice) - cand) <= tol(it.qty) || decimalsOf(it.raw?.amount) !== 2)) {
        it.fixed = it.missing
          ? `The price could not be read; set to ${cand} so the receipt adds up`
          : `Amount read as ${it.amount}, corrected to ${cand} so the receipt adds up`;
        it.missing = false;
        notes.push(it.fixed);
        it.amount = cand;
        it.raw = { ...it.raw, amount: cand.toFixed(2) };
        if (it.qty === 1) it.unitPrice = cand;
      }
    }
  }
  pick = chooseTotal(meta, sumNet(items), adjustSum);

  // 3. Every line looks fine, but the sum is off and two places on the receipt agree on the total (e.g. TOTAL and the
  //    card slip): one digit was misread as a look-alike (9 as 5, 8 as 3, …). Fix it only if exactly one line fits.
  if (!sumOk() && pick.total != null && pick.votes >= 2) {
    const delta = r2(pick.total - adjustSum - sumNet(items));
    const fits = items.filter((it) => {
      const cand = r2(it.amount + delta);
      if (cand <= 0 || (it.qtyGiven && it.unitPrice != null && it.qty !== 1)) return false;
      return digitSwap(it.amount.toFixed(2), cand.toFixed(2));
    });
    if (fits.length === 1) {
      const it = fits[0], cand = r2(it.amount + delta);
      it.fixed = `Amount read as ${it.amount}, corrected to ${cand} so the receipt adds up`;
      notes.push(it.fixed);
      it.amount = cand;
      it.raw = { ...it.raw, amount: cand.toFixed(2) };
      if (it.qty === 1) it.unitPrice = cand;
    }
  }
  return { pick, adjustSum, notes };
}

// Digits the reader mixes up on small receipt print.
const LOOKALIKE_DIGITS = new Set(['59', '39', '38', '68', '08', '17', '56', '09', '35', '58', '49']);

/**
 * "11,939" for 11,99 or "0,135" for 0,19: the reader saw one digit too many (often a 9 as "35").
 * True when removing one digit from `raw` gives `want`, allowing one look-alike digit as well.
 */
function oneExtraDigit(raw, want) {
  for (let i = 0; i < raw.length; i++) {
    const d = raw.slice(0, i) + raw.slice(i + 1);
    if (d === want || digitSwap(d, want)) return true;
  }
  return false;
}

/** True when a and b differ in exactly one digit and that digit pair is an easy look-alike. */
function digitSwap(a, b) {
  if (a.length !== b.length) return false;
  const diff = [];
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff.push([a[i], b[i]].sort().join(''));
  return diff.length === 1 && LOOKALIKE_DIGITS.has(diff[0]);
}

/* ---------------- main entry ---------------- */

/**
 * rawLines: text lines of one receipt. Options: { profileId } to force a store's rules.
 * Returns { store, profile, date, time, total, items:[…], issues:[…], check, score, … }
 */
export function parseReceipt(rawLines, { profileId } = {}) {
  const lines = cleanLines(rawLines);
  const text = lines.join('\n');
  const forced = profileId ? profileById(profileId) : null;
  const p = forced || detectProfile(text);
  const meta = extractMeta(lines, p);
  let items = assemble(lines, findRegion(lines, p), p);
  // A profile whose start marker was misread would find nothing: try again from the top.
  if (!items.length && p.start) items = assemble(lines, [0, findRegion(lines, { ...p, start: null })[1]], p);

  const { pick, adjustSum, notes } = reconcile(items, meta);
  items.forEach((it) => {
    it.net = net(it);
    it.vatRate = meta.vat[it.vat] ?? null;
    it.norm = normName(it.name);
    if (!it.unit) it.unit = 'buc';
  });
  const a = analyze(items, { total: pick.total, totalSource: pick.source, adjust: adjustSum, date: meta.date });

  return {
    profile: { id: p.id, name: p.name, known: p.id !== 'generic' },
    store: p.id === 'generic' ? '' : p.name,
    storeGuess: p.id === 'generic' ? (lines[0] || '').slice(0, 40) : p.name,
    date: meta.date, time: meta.time,
    total: pick.total, totalSource: pick.source,
    adjust: adjustSum, adjustNote: meta.adjust.map((x) => `${x.label} ${x.amount.toFixed(2)}`).join(', '),
    payment: meta.payment, branch: meta.branch, receiptNo: meta.receiptNo,
    items: items.map((it) => ({
      name: it.name, norm: it.norm, qty: it.qty, unit: it.unit, unitPrice: it.unitPrice, amount: it.amount,
      discount: it.discount || 0, net: it.net, vat: it.vatRate ?? it.vat, section: it.section || '', code: it.code || '',
      derived: Boolean(it.derived), fixed: it.fixed || '', missing: Boolean(it.missing),
      raw: it.raw ? { amount: it.raw.amount } : null,   // kept so a price that still looks misread stays flagged in the review
    })),
    itemsNet: a.itemsNet, expected: a.expected, diff: a.diff, check: a.check, issues: a.issues, score: a.score, notes, lines,
  };
}

/** Sums, total check and the list of things worth a look. Works for parsed and for hand-edited receipts. */
function analyze(items, { total, totalSource = '', adjust = 0, date = '' }) {
  const itemsNet = sumNet(items);
  const expected = r2(itemsNet + adjust);
  const diff = total == null ? null : r2(total - expected);
  const check = total == null ? 'unknown' : Math.abs(diff) <= 0.011 ? 'ok' : 'mismatch';
  const issues = [];
  items.forEach((it, i) => {
    if (it.missing && !it.amount) issues.push({ level: 'warn', type: 'missing', item: i, msg: `“${it.name}”: the price could not be read` });
    else if (it.raw && decimalsOf(it.raw.amount) !== 2) issues.push({ level: 'warn', type: 'format', item: i, msg: `“${it.name}”: the price ${it.raw.amount} looks misread` });
    if (!lineOk(it)) issues.push({ level: 'warn', type: 'math', item: i, msg: `“${it.name}”: ${it.qty} × ${it.unitPrice} is ${r2(it.qty * it.unitPrice)}, but the line says ${it.amount}` });
    if (it.fixed) issues.push({ level: 'info', type: 'fixed', item: i, msg: `“${it.name}”: ${it.fixed}` });
  });
  if (!items.length) issues.push({ level: 'warn', type: 'no-items', item: -1, msg: 'No items found' });
  if (total == null) issues.push({ level: 'warn', type: 'no-total', item: -1, msg: 'The total was not found' });
  else if (check === 'mismatch') issues.push({ level: 'warn', type: 'total', item: -1, msg: `Items add up to ${expected.toFixed(2)} but the receipt total is ${total.toFixed(2)} (difference ${diff.toFixed(2)})` });
  else if (totalSource === 'items') issues.push({ level: 'info', type: 'unverified', item: -1, msg: 'The total was not printed clearly, so the sum of the items is used' });
  if (!date) issues.push({ level: 'warn', type: 'no-date', item: -1, msg: 'The date was not found' });
  // A total that only comes from the items proves nothing, so a picture is read again with other settings (+5).
  const score = issues.reduce((acc, x) => acc + (x.level === 'warn' ? 10 : 0) + (x.type === 'total' ? 15 : 0) + (x.type === 'no-items' ? 90 : 0) + (x.type === 'unverified' ? 5 : 0), 0);
  return { itemsNet, expected, diff, check, issues, score };
}

/** Re-checks a receipt after the person edited it: fills in each line's net and returns fresh sums and issues. */
export function recheck(r) {
  const items = (r.items || []).map((it) => {
    const amount = Number(it.amount) || 0;
    const discount = Number(it.discount) || 0;
    return { ...it, qty: Number(it.qty) || 0, unitPrice: it.unitPrice === '' || it.unitPrice == null ? null : Number(it.unitPrice), amount, discount, net: r2(amount - discount) };
  });
  const total = r.total === '' || r.total == null || Number.isNaN(Number(r.total)) ? null : Number(r.total);
  return { items, ...analyze(items, { total, totalSource: r.totalSource, adjust: Number(r.adjust) || 0, date: r.date }) };
}
