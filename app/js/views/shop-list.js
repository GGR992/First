// Shop › Shopping list: one list for the whole home, with what things cost last time and where they are cheaper.
import { esc, todayISO, round2 } from '../util.js';
import { emptyState } from '../ui.js';
import { parseQuickAdd, estimateList, findProduct, fixSpelling, suggestItems, priceHint, searchProducts } from '../shop/insights.js';
import { normName } from '../receipts/names.js';
import { findInStock, placeInfo } from '../shop/inventory.js';
import { insights, rm, n2, priceText, plural, CHECK_SVG, addToList, onList, openSheet, shareNote, budgetFor, saveAlias } from './shop-common.js';

function itemRow(it, est, home = null) {
  const e = est?.byId.get(it.id);
  const h = e?.hint;
  const sub = [it.qty, it.note].filter(Boolean).map(esc).join(' · ');
  let price = '';
  if (h && !it.done) {
    price = `${e.fuzzy ? `≈ ${esc(e.g.name)} · ` : e.alias ? `${esc(e.g.name)}${e.others ? ` (or ${plural(e.others, 'other')})` : ''} · ` : ''}last ${priceText(h.last.unitPrice, h.unit)} at ${esc(h.last.store)}`;
    if (h.cheaper) price += ` · <b class="good-text">${priceText(h.cheaper.unitPrice, h.unit)} at ${esc(h.cheaper.store)}</b>`;
  }
  const label = it.done ? `Put ${it.name} back on the list` : `Mark ${it.name} as bought`;
  return `<li class="sl-item${it.done ? ' done' : ''}">
    <button type="button" class="check${it.done ? ' on' : ''}" data-action="sl-toggle" data-id="${esc(it.id)}" aria-pressed="${Boolean(it.done)}" aria-label="${esc(label)}">${CHECK_SVG}</button>
    <button type="button" class="sl-main" data-action="sl-edit" data-id="${esc(it.id)}">
      <span class="sl-name">${esc(it.name)}</span>
      ${sub ? `<span class="sl-sub">${sub}</span>` : ''}
      ${price ? `<span class="sl-sub">${price}</span>` : ''}
      ${home && !it.done ? `<span class="sl-sub sl-home">You have ${esc(home)}</span>` : ''}
    </button>
    ${e?.est != null && !it.done ? `<span class="sl-est" title="At the price paid last time">~${n2(e.est)}</span>` : ''}
  </li>`;
}

function estimateCard(ctx, est, count) {
  if (!count || !est.priced) return '';
  const shops = est.stores.filter((s) => s.covered >= 2).slice(0, 3);
  const b = budgetFor(ctx, todayISO().slice(0, 7));
  let fit = '';
  if (b.cfg.set && b.sum.thisWeek) {
    const left = round2(b.sum.thisWeek.allowance - b.sum.thisWeek.spent);
    fit = left <= 0 ? `<p class="sl-fit bad-text">This week's grocery budget is used up: you already spent ${rm(b.sum.thisWeek.spent)} (${b.sum.used === 'receipts' ? 'saved receipts' : 'grocery expenses'}) of its ${rm(b.sum.thisWeek.allowance)} share. The items on this list are not counted until you buy them.</p>`
      : `<p class="sl-fit ${left >= est.total ? 'good-text' : 'warn-text'}">${left >= est.total ? '✓' : '⚠'} ${rm(left)} left in this week's grocery budget.</p>`;
  }
  return `<div class="card sl-estimate">
    <div class="sl-total"><span>About <b>${rm(est.total)}</b></span><small>${est.priced} of ${plural(count, 'item')} priced, at what you paid last time</small></div>
    ${shops.length >= 2 ? `<table class="table sl-shops"><thead><tr><th>Everything in one shop</th><th>Items</th><th class="num">Total</th></tr></thead><tbody>
      ${shops.map((s) => `<tr><td>${esc(s.store)}</td><td>${s.covered} of ${est.priced}</td><td class="num">${rm(s.total)}</td></tr>`).join('')}</tbody></table>
      <p class="hint left">Only items with a price from that shop are counted.</p>` : ''}
    ${fit}
  </div>`;
}

/** "2 🥫 in the pantry" when the inventory has some of a list item (only a reminder: nothing is blocked). */
function atHome(ctx, it, idx) {
  const stock = ctx.shop.all('stock');
  if (!stock.length) return '';
  const f = findInStock(it.name, stock, idx);
  if (!f.have.length) return '';
  const places = [...new Set(f.have.map((s) => s.place))].map(placeInfo);
  return `${f.qty} ${places.map((p) => p.icon).join('')}${places.length === 1 ? ` in the ${places[0].label.toLowerCase()}` : ''}`;
}

export function render(ctx) {
  const ins = insights(ctx);
  const items = ctx.shop.all('list');
  const open = items.filter((x) => !x.done).sort((a, b) => (b.added || 0) - (a.added || 0));
  const done = items.filter((x) => x.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  const est = estimateList(open, ins.idx, ins.today);
  const low = [...ins.restock.due, ...ins.restock.soon].filter((e) => !onList(ctx, e.product, ins.idx)).slice(0, 12);
  return `<section class="stack">
    <form class="sl-add" id="sl-form" autocomplete="off">
      <input id="sl-input" name="entry" placeholder="Add an item, e.g. 2 lapte" enterkeyhint="done" maxlength="80" aria-label="Item to add" autocapitalize="sentences" spellcheck="false">
      <button type="submit" class="btn primary">Add</button>
      <div id="sl-suggest" class="sl-suggest" aria-live="polite" hidden></div>
    </form>
    ${low.length ? `<div class="stack tight"><h3 class="group-head"><span>Running low</span><a href="#/shop?s=restock">Reminders</a></h3>
      <div class="chips-scroll">${low.map((e) => `<button type="button" class="chip" data-action="sl-low" data-key="${esc(e.product.key)}">＋ ${esc(e.product.name)}</button>`).join('')}</div></div>` : ''}
    ${open.length ? `<div class="card flush"><div class="card-head pad"><h2>To buy <span class="count">${open.length}</span></h2></div>
      <ul class="sl-list">${open.map((it) => itemRow(it, est, atHome(ctx, it, ins.idx))).join('')}</ul></div>`
    : emptyState(done.length ? 'All bought' : 'Your list is empty', done.length ? 'Everything on the list is in the cart.' : 'Type what you need above, or add a meal’s ingredients from the <a href="#/shop?s=meals">meal planner</a>. Things you buy often appear under <b>Running low</b> once a few receipts are saved.', '', done.length ? '✅' : '🛒')}
    ${estimateCard(ctx, est, open.length)}
    ${done.length ? `<div class="card flush"><div class="card-head pad"><h2>In the cart <span class="count">${done.length}</span></h2>
      <button type="button" class="btn ghost sm" data-action="sl-clear">Clear</button></div>
      <ul class="sl-list">${done.map((it) => itemRow(it, null)).join('')}</ul></div>` : ''}
    ${open.length || done.length ? '<p class="hint">Tick things as they go in the cart. Saving the shop’s receipt ticks them for you.</p>' : ''}
    ${shareNote(ctx, 'the list')}
  </section>`;
}

/** Names you used before that are not products from receipts: recipe ingredients and earlier list items. */
function otherNames(ctx) {
  const out = [];
  for (const r of ctx.shop.all('recipes')) for (const line of r.ingredients || []) out.push(parseQuickAdd(line).name);
  for (const it of ctx.shop.all('list')) out.push(it.name);
  return out.filter(Boolean);
}

/** Shows suggestions under the box while typing: things you bought (with their last price) and names you used. */
function showSuggestions(ctx, input) {
  const box = document.getElementById('sl-suggest');
  if (!box) return;
  const { name } = parseQuickAdd(input.value);
  const ins = insights(ctx);
  const hits = name ? suggestItems(name, ins.idx, otherNames(ctx), 6) : [];
  // Nothing to suggest when the box already says exactly that.
  const useful = hits.filter((h) => normName(h.name) !== normName(name) || hits.length > 1);
  box.hidden = !useful.length;
  box.innerHTML = useful.length ? `<span class="sl-suggest-label">Tap to add:</span>${useful.map((h) => {
    const p = h.product && priceHint(h.product, ins.today);
    const price = p ? ` <small>${priceText(p.last.unitPrice, h.product.unit)}</small>` : '';
    return `<button type="button" class="chip" data-action="sl-pick" data-name="${esc(h.name)}" data-key="${esc(h.product?.key || '')}">＋ ${esc(h.name)}${price}</button>`;
  }).join('')}` : '';
}

/** Adds a name to the list (or puts a bought item back). Returns the item, or null when it is already there. */
function addName(ctx, name, qty) {
  const same = ctx.shop.all('list').find((x) => normName(x.name) === normName(name));
  if (same && !same.done) { ctx.toast(`${same.name} is already on the list`); return null; }
  if (same) return ctx.shop.patch('list', same.id, { done: false, doneAt: 0, qty: qty || same.qty, added: Date.now() });
  return ctx.shop.put('list', { name, qty, note: '', done: false, added: Date.now(), src: '' });
}

function afterAdd(ctx) {
  const input = document.getElementById('sl-input');
  if (input) input.value = '';
  ctx.render();
  document.getElementById('sl-input')?.focus();   // keep the keyboard open for the next item
}

/**
 * Adds what was typed in the box (or puts a bought item back on the list). A small typing mistake in the name of
 * something you bought before is fixed ("mozarella" -> "Mozzarella"), with Undo to keep it as typed.
 */
function addTyped(ctx, input) {
  const text = input.value.trim();
  if (!text) return;
  const { name: typed, qty } = parseQuickAdd(text);
  if (!typed) return;
  const fix = fixSpelling(typed, insights(ctx).idx);
  const name = fix ? fix.name : typed;
  const it = addName(ctx, name, qty);
  if (!it) { input.select(); return; }
  if (fix) {
    ctx.toast(`Added ${name} (you typed “${typed}”)`, { undo: () => {
      if (ctx.shop.get('list', it.id)) ctx.shop.patch('list', it.id, { name: typed });
    } });
  }
  afterAdd(ctx);
}

function openEdit(ctx, it) {
  const ins = insights(ctx);
  const m = findProduct(it.name, ins.idx);
  const g = m?.g;
  const fix = m?.fuzzy ? fixSpelling(it.name, ins.idx) : null;
  const pick = ins.idx.list.length ? `<button type="button" class="btn sm sl-pick-product" id="sl-pick-product">${g ? 'Wrong product? Pick the right one…' : 'Which product is it? Pick it from your receipts…'}</button>` : '';
  const info = (g ? `<p class="hint left">${m.fuzzy ? `Looks like <b>${esc(g.name)}</b>. ` : m.alias ? `Your name for <b>${esc(g.name)}</b>. ` : ''}Bought ${plural(g.count, 'time')} · last ${priceText(g.lastPriced.unitPrice, g.unit)} at ${esc(g.lastPriced.store)}.
    <a href="#/shop?s=prices&amp;p=${encodeURIComponent(g.key)}">See prices</a></p>` : '') + pick;
  const { form } = openSheet({
    title: 'Edit item',
    body: `<label class="field"><span>Item</span><input name="name" value="${esc(it.name)}" maxlength="80" required autocomplete="off"></label>
      <div class="row2">
        <label class="field"><span>Quantity</span><input name="qty" value="${esc(it.qty || '')}" maxlength="20" placeholder="e.g. 2 or 500 g" autocomplete="off"></label>
        <label class="field"><span>Note</span><input name="note" value="${esc(it.note || '')}" maxlength="80" placeholder="e.g. the big pack" autocomplete="off"></label>
      </div>${info}`,
    del: 'Delete',
    extra: fix ? [{ label: `Use “${fix.name}”`, onClick(f) { ctx.shop.patch('list', it.id, { name: fix.name, qty: f.qty.value.trim(), note: f.note.value.trim() }); } }] : [],
    onSubmit(f, showError) {
      const name = f.name.value.trim();
      if (!name) { showError('Add the item name'); return false; }
      ctx.shop.patch('list', it.id, { name, qty: f.qty.value.trim(), note: f.note.value.trim() });
      return true;
    },
    onDelete() {
      const copy = ctx.shop.del('list', it.id);
      ctx.toast(`Removed ${it.name}`, { undo: () => ctx.shop.put('list', copy) });
      return true;
    },
  });
  form.querySelector('#sl-pick-product')?.addEventListener('click', () => {
    const name = form.elements.name.value.trim() || it.name;
    if (name !== it.name) ctx.shop.patch('list', it.id, { name });
    pickFor(ctx, name);
  });
}

/**
 * "Which product is it?": search the products from your receipts and pick one. The name on the list is remembered
 * as your name for that product, so next time it is found by itself (with its price).
 */
function pickFor(ctx, name) {
  const idx = insights(ctx).idx;
  const { form, close } = openSheet({
    title: `Which product is “${name}”?`,
    body: `<label class="field"><span>Search the products you bought</span><input name="q" type="search" autocomplete="off" placeholder="e.g. rosii, pas"></label>
      <ul class="pr-pick" id="sl-pick-list"></ul>
      <p class="hint left">“${esc(name)}” will be remembered as your name for it. You can see and remove your names on the product’s page under Prices.</p>`,
    submit: 'Cancel',
    onSubmit: () => true,
    focus: 'q',
  });
  const list = form.querySelector('#sl-pick-list');
  form.elements.q.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
  const fill = () => {
    const q = form.elements.q.value;
    const hits = (q.trim() ? searchProducts(idx, q, 30) : idx.list.slice(0, 30));
    list.innerHTML = hits.length ? hits.map((x) => `<li><button type="button" class="pr-open" data-key="${esc(x.key)}"><span class="pr-name">${esc(x.name)}</span>
      <small>${x.stores.map((st) => esc(st.store)).join(', ')} · ${priceText(x.stores[0].latest.unitPrice, x.unit)}</small></button></li>`).join('') : '<li class="hint">No product matches. Try a shorter word.</li>';
  };
  form.elements.q.addEventListener('input', fill);
  list.addEventListener('click', (e) => {
    const b = e.target.closest('[data-key]');
    const g = b && idx.byKey.get(b.dataset.key);
    if (!g) return;
    if (saveAlias(ctx, g, name)) close();
  });
  fill();
}

export function mount(root, ctx) {
  const form = root.querySelector('#sl-form');
  if (!form) return;
  const input = form.elements.entry;   // (not “item”: that name is taken by elements.item())
  form.addEventListener('submit', (e) => { e.preventDefault(); addTyped(ctx, input); });
  input.addEventListener('input', () => showSuggestions(ctx, input));
}

export const actions = {
  'sl-toggle'(el, ctx) {
    const it = ctx.shop.get('list', el.dataset.id);
    if (it) ctx.shop.patch('list', it.id, { done: !it.done, doneAt: it.done ? 0 : Date.now() });
  },
  'sl-pick'(el, ctx) {
    const input = document.getElementById('sl-input');
    const { qty } = parseQuickAdd(input?.value || '');
    if (addName(ctx, el.dataset.name, qty)) afterAdd(ctx);
  },
  'sl-edit'(el, ctx) { const it = ctx.shop.get('list', el.dataset.id); if (it) openEdit(ctx, it); },
  'sl-clear'(el, ctx) {
    const done = ctx.shop.all('list').filter((x) => x.done);
    if (!done.length) return;
    ctx.shop.batch(() => done.forEach((x) => ctx.shop.del('list', x.id)));
    ctx.toast(`Cleared ${plural(done.length, 'item')}`, { undo: () => ctx.shop.batch(() => done.forEach((x) => ctx.shop.put('list', x))) });
  },
  'sl-low'(el, ctx) {
    const g = insights(ctx).idx.byKey.get(el.dataset.key);
    if (!g) return;
    if (addToList(ctx, { name: g.name, product: g, src: 'restock' })) ctx.toast(`Added ${g.name}`);
  },
};
