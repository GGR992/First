// Shop › Inventory: what is at home in the pantry, the fridge and the freezer.
// Filled by the "Where does it go?" step after saving a receipt (see openPutAway) and by hand; emptied with the − button.
import { esc, fmtDate, todayISO } from '../util.js';
import { emptyState } from '../ui.js';
import { normName } from '../receipts/names.js';
import { matchProduct } from '../shop/insights.js';
import { PLACES, STORAGE, RECENT_DAYS, placeInfo, putAwayRows, addStock, stockId, inventoryView, daysSince, unsortedCount, readAmount, showQty, roundQty } from '../shop/inventory.js';
import { insights, plural, openSheet, shareNote, onList, addToList, listSnapshot, undoAdds } from './shop-common.js';

const KEY = 'budget.invPlace';
let filter = 'all';
try { const v = localStorage.getItem(KEY); if (v === 'all' || STORAGE.some((p) => p.id === v)) filter = v; } catch { /* ignore */ }

const ago = (n) => (n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`);

/** The place buttons (one tap each): radio buttons that look like tiles. */
function placeTiles(name, chosen, places = PLACES) {
  return `<div class="inv-places" role="radiogroup">${places.map((p) => `<label class="inv-pl"><input type="radio" name="${esc(name)}" value="${p.id}" ${p.id === chosen ? 'checked' : ''}>
    <i aria-hidden="true">${p.icon}</i><span>${p.label}</span></label>`).join('')}</div>`;
}

function row(ctx, s, today, { soon = false } = {}) {
  const d = daysSince(s.added, today);
  const where = placeInfo(s.place);
  const sub = soon ? `In the fridge ${plural(d, 'day')}${d >= 9 ? ' · check it' : ''}`
    : [filter === 'all' ? `${where.icon} ${where.label}` : '', s.size, s.added ? `added ${ago(d)}` : ''].filter(Boolean).join(' · ');
  return `<li class="inv-item" data-n="${esc(normName(s.name))}">
    <button type="button" class="inv-main" data-action="inv-edit" data-id="${esc(s.id)}">
      <span class="inv-name">${esc(s.name)}</span><small class="${soon ? 'warn-text' : ''}">${esc(sub)}</small></button>
    <div class="inv-step">
      <button type="button" data-action="inv-minus" data-id="${esc(s.id)}" aria-label="Used one ${esc(s.name)}">−</button>
      <b aria-label="How many">${showQty(s.qty)}</b>
      <button type="button" data-action="inv-plus" data-id="${esc(s.id)}" aria-label="One more ${esc(s.name)}">+</button>
    </div>
  </li>`;
}

function ranOutRow(ctx, s, today) {
  const listed = onList(ctx, s.name);
  return `<li class="inv-item out" data-n="${esc(normName(s.name))}">
    <button type="button" class="inv-main" data-action="inv-edit" data-id="${esc(s.id)}">
      <span class="inv-name">${esc(s.name)}</span><small>${placeInfo(s.place)?.icon || ''} Used up ${ago(daysSince(s.out, today))}</small></button>
    ${listed ? '<span class="tag good">✓ On the list</span>' : `<button type="button" class="btn sm" data-action="inv-list" data-id="${esc(s.id)}">＋ List</button>`}
  </li>`;
}

function unsortedBanner(ctx) {
  const waiting = ctx.shop.all('unsorted').filter((u) => u.items?.length).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return waiting.map((u) => `<div class="callout good slim inv-wait">🧾 <span><b>${plural(u.items.length, 'item')}</b> from ${esc(u.store || 'a receipt')} (${fmtDate(u.date)}) still need a place.</span>
    <button type="button" class="btn sm primary" data-action="inv-sort" data-id="${esc(u.id)}">Sort now</button></div>`).join('');
}

export function render(ctx) {
  const today = todayISO();
  const stock = ctx.shop.all('stock');
  const v = inventoryView(stock, today, { place: filter });
  const chips = [{ id: 'all', icon: '', label: 'All' }, ...STORAGE].map((p) => `<button type="button" class="chip${filter === p.id ? ' on' : ''}" data-action="inv-filter" data-value="${p.id}" aria-pressed="${filter === p.id}">
    ${p.icon ? `${p.icon} ` : ''}${p.label} <b>${v.counts[p.id]}</b></button>`).join('');
  const any = v.soon.length + v.rest.length + v.ranOut.length;
  const empty = !stock.some((s) => s.qty > 0) && !v.ranOut.length;
  return `<section class="stack inv">
    ${unsortedBanner(ctx)}
    ${empty ? emptyState('Nothing in the inventory yet', 'When you save a new receipt, the app asks where each item goes (pantry, fridge or freezer) and remembers your choice for next time. You can also add things by hand.', '', '📦')
    : `<div class="chips-wrap inv-chips">${chips}</div>
      <div class="search"><input id="inv-q" type="search" placeholder="Search what you have…" autocomplete="off" aria-label="Search the inventory"></div>
      ${any ? '' : `<p class="hint">Nothing here${filter === 'all' ? '' : ` in the ${placeInfo(filter).label.toLowerCase()}`}.</p>`}
      ${v.soon.length || v.rest.length ? `<div class="card flush"><ul class="inv-list">
        ${v.soon.length ? `<li class="inv-sec">Use soon</li>${v.soon.map((s) => row(ctx, s, today, { soon: true })).join('')}${v.rest.length ? '<li class="inv-sec">The rest</li>' : ''}` : ''}
        ${v.rest.map((s) => row(ctx, s, today)).join('')}
      </ul></div>` : ''}
      ${v.ranOut.length ? `<div class="card flush"><ul class="inv-list"><li class="inv-sec">Just ran out</li>${v.ranOut.map((s) => ranOutRow(ctx, s, today)).join('')}</ul></div>` : ''}
      <p class="hint inv-none" hidden>Nothing matches.</p>`}
    <button type="button" class="btn block" data-action="inv-add">＋ Add something by hand</button>
    ${shareNote(ctx, 'the inventory')}
  </section>`;
}

export function mount(root) {
  const q = root.querySelector('#inv-q');
  if (!q) return;
  const run = () => {
    const t = normName(q.value);
    let shown = 0;
    root.querySelectorAll('.inv-item').forEach((li) => { const ok = !t || li.dataset.n.includes(t); li.hidden = !ok; if (ok) shown++; });
    root.querySelectorAll('.inv-sec').forEach((h) => { h.hidden = Boolean(t); });
    const none = root.querySelector('.inv-none');
    if (none) none.hidden = !t || shown > 0;
  };
  q.addEventListener('input', run);
  run();   // the box may keep its text across a redraw
}

/** A badge in the Shop menu: items from receipts that still need a place. */
export const badge = (ctx) => unsortedCount(ctx.shop.all('unsorted'));

/* ---------- changing the stock ---------- */

/** Saves records (or deletes them) in one go, and returns an undo for it. */
function change(ctx, puts = [], dels = []) {
  const before = [...puts.map((r) => ['stock', r.id]), ...dels.map((d) => d)].map(([c, id]) => [c, id, ctx.shop.get(c, id)]);
  ctx.shop.batch(() => { dels.forEach(([c, id]) => ctx.shop.del(c, id)); puts.forEach((r) => ctx.shop.put('stock', r)); });
  return () => ctx.shop.batch(() => before.forEach(([c, id, prev]) => (prev ? ctx.shop.put(c, prev) : ctx.shop.del(c, id))));
}

function step(ctx, id, by) {
  const s = ctx.shop.get('stock', id);
  if (!s) return;
  const qty = Math.max(0, roundQty((Number(s.qty) || 0) + by));
  const undo = change(ctx, [{ ...s, qty, out: qty ? '' : todayISO(), added: by > 0 && !(s.qty > 0) ? todayISO() : s.added }]);
  if (!qty) ctx.toast(`${s.name}: used up`, { undo });
}

/**
 * The add / change sheet. s: a stock record, or null to add something new.
 * Also opened from the meal planner; saved(id) is called after a change is saved (id: the record, maybe in a new place).
 */
export function openItem(ctx, s, { saved } = {}) {
  const { form } = openSheet({
    title: s ? s.name : 'Add to the inventory',
    body: `<label class="field"><span>Name</span><input name="name" maxlength="80" value="${esc(s?.name || '')}" autocomplete="off" required></label>
      <div class="field"><span>Where is it?</span>${placeTiles('place', s?.place || (filter !== 'all' ? filter : ''), STORAGE)}</div>
      <div class="inv-row2">
        <label class="field"><span>How many</span><input name="qty" inputmode="decimal" autocomplete="off" value="${s ? showQty(s.qty) : 1}"></label>
        <label class="field"><span>Size <small>(optional)</small></span><input name="size" maxlength="30" placeholder="e.g. 500 g" value="${esc(s?.size || '')}"></label>
      </div>`,
    submit: s ? 'Save' : 'Add',
    del: s ? 'Delete' : '',
    focus: s ? '' : 'name',
    onSubmit(f, showError) {
      const name = f.name.value.trim();
      const place = f.place.value;
      const qty = readAmount(f.qty.value);
      if (!name) { showError('Write a name'); return false; }
      if (qty === null) { showError('Write how many as a number (halves are fine: 0.5)'); return false; }
      if (!place) { showError('Choose the pantry, the fridge or the freezer'); return false; }
      const size = f.size.value.trim();
      const today = todayISO();
      if (s) {
        // Same place: just update. Another place: it moves (joining the same thing already there).
        if (place === s.place) { saved?.(s.id); change(ctx, [{ ...s, name, qty, size, out: qty ? '' : s.out || today }]); return true; }
        const there = ctx.shop.get('stock', stockId(place, s.key));
        const moved = there ? { ...there, name, qty: (there.qty > 0 ? Number(there.qty) : 0) + qty, size: size || there.size, out: '' }
          : { ...s, id: stockId(place, s.key), place, name, qty, size };
        saved?.(moved.id);   // first: saving redraws the screen
        const undo = change(ctx, [moved], [['stock', s.id]]);
        rememberPlace(ctx, s.key, name, place);
        ctx.toast(`Moved to the ${placeInfo(place).label.toLowerCase()}`, { undo });
        return true;
      }
      const g = matchProduct(name, insights(ctx).idx);
      const key = g ? g.key : normName(name);
      const rec = addStock(ctx.shop.get('stock', stockId(place, key)), { key, name, place, qty: qty || 1, size }, today);
      const undo = change(ctx, [rec]);
      rememberPlace(ctx, key, name, place);
      ctx.toast(`Added to the ${placeInfo(place).label.toLowerCase()}`, { undo });
      return true;
    },
    onDelete() {
      const undo = change(ctx, [], [['stock', s.id]]);
      ctx.toast(`${s.name} deleted`, { undo });
      return true;
    },
  });
  return form;
}

/** The usual place of a product, used the next time it is on a receipt. */
function rememberPlace(ctx, norm, name, place) {
  const cur = ctx.shop.get('homes', norm);
  if (cur?.place !== place) ctx.shop.put('homes', { id: norm, name, place });
}

/* ---------- "Where does it go?" after saving a receipt ---------- */

/**
 * Asks where each item of a receipt goes. Items you placed before are folded away (with your usual place chosen),
 * new ones get a guess. Items left without a place keep waiting (the Inventory section shows them).
 * then: called when the sheet closes (to show the next receipt).
 */
export function openPutAway(ctx, rid, { then } = {}) {
  const u = ctx.shop.get('unsorted', rid);
  if (!u?.items?.length) { then?.(); return; }
  const idx = insights(ctx).idx;
  const rows = putAwayRows(u.items, { homes: ctx.shop.all('homes'), idx });
  const known = rows.map((r, i) => [r, i]).filter(([r]) => r.known);
  const asked = rows.map((r, i) => [r, i]).filter(([r]) => !r.known);
  const line = ([r, i]) => `<div class="inv-put">
      <div class="inv-put-name"><b>${esc(r.name)}</b>${r.qty > 1 ? `<small>× ${r.qty}</small>` : r.size ? `<small>${esc(r.size)}</small>` : ''}</div>
      <small class="inv-why">${esc(r.why)}</small>
      ${placeTiles(`p${i}`, r.place)}
    </div>`;
  const { dlg, form } = openSheet({
    title: 'Where does it go?',
    body: `<p class="hint left">${esc(u.store || 'Receipt')} · ${fmtDate(u.date)} · ${plural(rows.length, 'item')}. Tap to change. The app remembers your choice for next time.</p>
      ${known.length ? `<details class="inv-known"><summary><span>✓ <b>${plural(known.length, 'item')}</b> already ${known.length === 1 ? 'has' : 'have'} a usual place</span><span class="inv-show">Show</span></summary>${known.map(line).join('')}</details>` : ''}
      ${asked.length > 1 ? `<div class="inv-all"><span class="hint">Put all new ones in:</span>${STORAGE.map((p) => `<button type="button" class="chip" data-all="${p.id}">${p.icon} ${p.label}</button>`).join('')}</div>` : ''}
      ${asked.map(line).join('')}`,
    submit: 'Put away',
    extra: [{ label: 'Later', onClick: () => true }],
    onSubmit(f) {
      const today = todayISO();
      const picked = rows.map((r, i) => ({ ...r, place: f[`p${i}`]?.value || '' }));
      const left = picked.filter((r) => !r.place);
      const puts = [];
      const homes = [];
      for (const r of picked) {
        if (!r.place) continue;
        if (ctx.shop.get('homes', r.norm)?.place !== r.place) homes.push({ id: r.norm, name: r.name, place: r.place });
        if (r.place === 'none') continue;
        const id = stockId(r.place, r.key);
        const prev = puts.find((x) => x.id === id) || ctx.shop.get('stock', id);
        const rec = addStock(prev, { key: r.key, name: r.name, place: r.place, qty: r.qty, size: r.size, rid }, today);
        const at = puts.findIndex((x) => x.id === id);
        if (at >= 0) puts[at] = rec; else puts.push(rec);
      }
      const before = [...puts.map((r) => ['stock', r.id]), ...homes.map((h) => ['homes', h.id]), ['unsorted', rid]].map(([c, id]) => [c, id, ctx.shop.get(c, id)]);
      ctx.shop.batch(() => {
        puts.forEach((r) => ctx.shop.put('stock', r));
        homes.forEach((h) => ctx.shop.put('homes', h));
        const keepNorms = new Set(left.map((r) => r.norm));
        if (left.length) ctx.shop.put('unsorted', { ...u, items: u.items.filter((it) => keepNorms.has(it.norm || normName(it.name))) });
        else ctx.shop.del('unsorted', rid);
      });
      const undo = () => ctx.shop.batch(() => before.forEach(([c, id, prev]) => (prev ? ctx.shop.put(c, prev) : ctx.shop.del(c, id))));
      const n = picked.filter((r) => r.place && r.place !== 'none').length;
      ctx.toast(`${n ? `Put away ${plural(n, 'item')}` : 'Nothing to put away'}${left.length ? ` · ${left.length} still need a place` : ''}`, { undo });
      return true;
    },
  });
  // The button says how many things go in (None does not count).
  const submit = form.querySelector('button[type="submit"]');
  const count = () => {
    const n = rows.filter((r, i) => { const v = form.elements[`p${i}`]?.value; return v && v !== 'none'; }).length;
    const open = rows.filter((r, i) => !form.elements[`p${i}`]?.value).length;
    submit.textContent = n ? `Put away ${plural(n, 'item')}` : open ? 'Choose a place first' : 'Done';
    submit.disabled = !n && open === rows.length;
  };
  form.addEventListener('change', count);
  form.querySelectorAll('[data-all]').forEach((b) => b.addEventListener('click', () => {
    for (const [, i] of asked) { const el = form.querySelector(`input[name="p${i}"][value="${b.dataset.all}"]`); if (el) el.checked = true; }
    count();
  }));
  count();
  if (then) dlg.addEventListener('close', () => setTimeout(then, 0), { once: true });
}

/**
 * Called after a receipt is saved: keeps its items as "waiting for a place" when the receipt is recent
 * (an old receipt's food is probably eaten already). Returns true when there is something to sort.
 */
export function queuePutAway(ctx, rc, items, { force = false } = {}) {
  if (!items?.length) return false;
  if (!force && daysSince(rc.date, todayISO()) > RECENT_DAYS) return false;
  ctx.shop.put('unsorted', {
    id: rc.id, store: rc.store || '', date: rc.date,
    items: items.map((it) => ({ name: it.name, norm: it.norm || normName(it.name), qty: it.qty ?? 1, unit: it.unit || 'buc' })),
  });
  return true;
}

export const actions = {
  'inv-filter'(el, ctx) {
    filter = el.dataset.value;
    try { localStorage.setItem(KEY, filter); } catch { /* ignore */ }
    ctx.render();
  },
  'inv-minus'(el, ctx) { step(ctx, el.dataset.id, -1); },
  'inv-plus'(el, ctx) { step(ctx, el.dataset.id, 1); },
  'inv-edit'(el, ctx) { const s = ctx.shop.get('stock', el.dataset.id); if (s) openItem(ctx, s); },
  'inv-add'(el, ctx) { openItem(ctx, null); },
  'inv-sort'(el, ctx) { openPutAway(ctx, el.dataset.id); },
  'inv-list'(el, ctx) {
    const s = ctx.shop.get('stock', el.dataset.id);
    if (!s) return;
    const before = listSnapshot(ctx);
    const it = addToList(ctx, { name: s.name, src: 'inventory' });
    ctx.toast(it ? `${s.name} added to the shopping list` : `${s.name} is already on the list`, it ? { undo: () => undoAdds(ctx, before, [it.id]) } : {});
  },
};
