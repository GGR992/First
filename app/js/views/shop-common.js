// Pieces shared by the sections of the Shop page.
import { esc, money, todayISO } from '../util.js';
import { GUIDE } from '../script.js';
import { purchasesFrom, buildProducts, findAlerts, restockPlan, budgetSummary, matchProduct, fixSpelling } from '../shop/insights.js';
import { normName } from '../receipts/names.js';

export const n2 = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? '' : (Math.round(Number(v) * 100) / 100).toFixed(2));
export const rm = (n) => money(n, { decimals: 2 });          // shop amounts always show cents
export const perUnit = (u) => (u === 'kg' ? '/kg' : u === 'l' ? '/l' : '');
export const priceText = (p, unit) => `${n2(p)}${perUnit(unit)}`;
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const CHECK_SVG = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

/* ---------- what the receipts tell us (worked out once per change) ---------- */

let cache = null;
/** Products, prices, alerts and restock reminders from the saved receipts and the Shop choices. */
export function insights(ctx) {
  const today = todayISO();
  const key = `${ctx.receipts.ver}|${ctx.shop.ver}|${today}`;
  if (cache?.key === key) return cache;
  const purchases = purchasesFrom(ctx.receipts.receipts, ctx.receipts.items);
  const links = ctx.shop.all('links');
  const idx = buildProducts(purchases, links, ctx.shop.all('aliases'));
  const marks = new Map(ctx.shop.all('marks').map((m) => [m.id, m]));
  const closed = new Set([...marks.values()].filter((m) => m.closed).map((m) => m.id));
  const restock = restockPlan(idx, today, marks);
  // Something you still have at home (inventory) is not due: its reminder waits until it is used up.
  const stock = ctx.shop.all('stock').filter((s) => s.qty > 0);
  if (stock.length) {
    const home = (g) => stock.filter((s) => s.key === g.key || g.norms.has(s.key)).reduce((a, s) => a + Number(s.qty), 0);
    for (const k of ['due', 'soon']) {
      restock[k] = restock[k].filter((e) => { const n = home(e.product); if (n) { e.atHome = n; restock.later.push(e); } return !n; });
    }
  }
  cache = { key, today, purchases, idx, links, marks, alerts: findAlerts(idx, today, closed), restock };
  return cache;
}

/* ---------- your own names for products ---------- */

/**
 * Remembers a name of yours for a product ("pasta tomate" for "K. ROSII PAS.500G"). One name can be given to several
 * products ("mancare pisici" for every flavour): it is added, never moved. Returns false when there is nothing to save.
 */
export function saveAlias(ctx, g, name) {
  const norm = normName(name);
  const idx = insights(ctx).idx;
  if (!norm) return false;
  if (idx.byNorm.has(norm)) { ctx.toast(`“${name}” is already the name of a product on a receipt`); return false; }
  if (g.aliases.some((a) => a.norm === norm)) { ctx.toast(`“${name}” is already a name for it`); return false; }
  const others = (idx.byAlias.get(norm) || []).filter((x) => x !== g);
  const id = `${norm}|${g.key}`;
  ctx.shop.put('aliases', { id, name: String(name).trim(), norm: g.key, product: g.name });
  ctx.toast(others.length ? `Saved: “${name}” means ${g.name} and ${others.length === 1 ? others[0].name : `${others.length} other products`}`
    : `Saved: “${name}” means ${g.name}`, { undo: () => ctx.shop.del('aliases', id) });
  return true;
}

/** The shopping list items still to buy. */
export const toBuy = (ctx) => ctx.shop.all('list').filter((x) => !x.done);

/** Is something (a product, or a typed name) already on the list, not bought yet? Returns the list item. */
export function onList(ctx, nameOrProduct, idx = insights(ctx).idx) {
  const open = toBuy(ctx);
  if (typeof nameOrProduct !== 'string') return open.find((x) => matchProduct(x.name, idx) === nameOrProduct) || null;
  const norm = normName(nameOrProduct);
  return open.find((x) => normName(x.name) === norm) || null;
}

/**
 * Adds a typed name or a product to the shopping list, unless it is already there to buy. Something bought earlier
 * (ticked) with the same name goes back on the list instead of being added twice. A small typing mistake in the name of
 * something bought before is fixed. Returns the item, or null.
 */
export function addToList(ctx, { name, qty = '', note = '', src = '', product = null }) {
  if (!product) name = fixSpelling(name, insights(ctx).idx)?.name || name;   // "Mozarella" from a recipe -> "Mozzarella" you bought
  if (onList(ctx, name) || (product && onList(ctx, product))) return null;
  const norm = normName(name);
  const bought = ctx.shop.all('list').find((x) => x.done && normName(x.name) === norm);
  if (bought) return ctx.shop.patch('list', bought.id, { done: false, doneAt: 0, qty: String(qty || '').trim() || bought.qty, note: note || bought.note, src: src || bought.src, added: Date.now() });
  return ctx.shop.put('list', { name: String(name).trim(), qty: String(qty || '').trim(), note, done: false, added: Date.now(), src });
}

/** A copy of the list before addToList runs, for undoAdds. */
export const listSnapshot = (ctx) => new Map(ctx.shop.all('list').map((x) => [x.id, x]));

/** Undo for items added with addToList: new ones are removed, ones put back on the list are ticked again. */
export function undoAdds(ctx, before, ids) {
  ctx.shop.batch(() => ids.forEach((id) => (before.has(id) ? ctx.shop.put('list', before.get(id)) : ctx.shop.del('list', id))));
}

/* ---------- the grocery budget ---------- */

export const budgetConfig = (ctx) => {
  const c = ctx.shop.get('config', 'budget') || {};
  const cats = ctx.store.categoriesFor('expense');
  const category = cats.includes(c.category) ? c.category : cats.find((x) => /food|groc|aliment|mancare|mâncare|cumpar/i.test(x)) || cats[0] || 'Food';
  return { monthly: Number(c.monthly) || 0, category, source: c.source || 'max', set: Boolean(c.monthly) };
};

/** The budget numbers for a month (receipts of the Shop page and expenses of the grocery category). */
export function budgetFor(ctx, month) {
  const cfg = budgetConfig(ctx);
  const prevMonth = (() => { const [y, m] = month.split('-').map(Number); const t = y * 12 + m - 2; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; })();
  const all = ctx.receipts.receipts;
  const ex = ctx.store.tx.filter((t) => t.type === 'expense' && t.category === cfg.category);
  const { purchases } = insights(ctx);
  return {
    cfg,
    sum: budgetSummary({
      month, today: todayISO(), monthly: cfg.monthly, source: cfg.source,
      receipts: all.filter((r) => r.date.slice(0, 7) === month),
      expenses: ex.filter((t) => t.month === month),
      purchases: purchases.filter((p) => p.date.slice(0, 7) === month),
      prevReceipts: all.filter((r) => r.date.slice(0, 7) === prevMonth),
      prevExpenses: ex.filter((t) => t.month === prevMonth),
    }),
  };
}

/* ---------- notes about saving to the Google Sheet ---------- */

export function updateNotice() {
  return `<div class="callout">
    <b>One quick update is needed to keep the Shop page in your Google Sheet.</b> Everything stays safe on this phone until then.
    <ol class="steps">
      <li>Tap <b>Copy new script</b>.</li>
      <li>In your sheet open <b>Extensions → Apps Script</b>, select all the code and paste. If your old script had a spreadsheet ID on the <code>SHEET_ID</code> line, put it back.</li>
      <li>Save, then <b>Deploy → Manage deployments → ✏️ → Version: New version → Deploy</b>.</li>
    </ol>
    <div class="btn-row wrap">
      <button class="btn primary" data-action="copy-new-script">Copy new script</button>
      <a class="btn" href="${GUIDE}" target="_blank" rel="noopener">Open the guide</a>
      <button class="btn" data-action="retry-sync">I updated it — try again</button>
    </div>
  </div>`;
}

export const needsUpdate = (ctx) => ctx.store.connected && (ctx.receipts.status.supported === false || ctx.shop.status.supported === false);

/** A line under shared things (list, meals…) when they are not shared yet. */
export function shareNote(ctx, what) {
  if (!ctx.store.connected) return `<p class="hint">Saved on this phone only. <a href="#/settings">Connect your Google Sheet</a> to share ${esc(what)} between your phones.</p>`;
  if (ctx.shop.waiting && ctx.shop.status.state === 'offline') return `<p class="hint">You are offline: changes will be shared when you are back online.</p>`;
  return '';
}

/* ---------- a bottom sheet with a form ---------- */

/**
 * Opens the bottom sheet. onSubmit(fields, showError) returns false to keep it open.
 * extra: [{ label, onClick, cls }] more buttons next to Save.
 */
export function openSheet({ title, body, submit = 'Save', del = '', onSubmit, onDelete, focus, extra = [] }) {
  const dlg = document.getElementById('sheet');
  dlg.setAttribute('aria-label', title);
  dlg.innerHTML = `<form method="dialog" class="sheet-body" novalidate>
    <div class="sheet-head"><h2>${esc(title)}</h2><button type="button" class="icon-btn" data-close aria-label="Close">✕</button></div>
    ${body}
    <p class="form-error" role="alert"></p>
    <div class="sheet-actions">
      ${del ? `<button type="button" class="btn danger ghost" data-delete>${esc(del)}</button>` : ''}
      ${extra.map((x, i) => `<button type="button" class="btn ${x.cls || ''}" data-extra="${i}">${esc(x.label)}</button>`).join('')}
      <button type="submit" class="btn primary">${esc(submit)}</button>
    </div>
  </form>`;
  const form = dlg.querySelector('form');
  const close = () => dlg.close();
  const showError = (msg) => { form.querySelector('.form-error').textContent = msg; };
  dlg.querySelector('[data-close]').onclick = close;
  dlg.onclick = (e) => { if (e.target === dlg) close(); };
  form.onsubmit = (e) => { e.preventDefault(); if (onSubmit(form.elements, showError) !== false) close(); };
  const d = dlg.querySelector('[data-delete]');
  if (d) d.onclick = () => { if (onDelete() !== false) close(); };
  dlg.querySelectorAll('[data-extra]').forEach((b) => { b.onclick = () => { if (extra[Number(b.dataset.extra)].onClick(form.elements, showError) !== false) close(); }; });
  dlg.showModal();
  if (focus) setTimeout(() => form.elements[focus]?.focus(), 50);
  return { dlg, form, close };
}
