// Shop › Receipts: add a receipt (photo, screenshot or PDF), check what was read, and keep its items for comparing prices.
import { esc, money, fmtDate, monthLabel, round2, parseAmount, sum, todayISO } from '../util.js';
import { catColor } from '../charts.js';
import { statStrip, emptyState, segmented } from '../ui.js';
import { readReceiptFile } from '../receipts/read.js';
import { parseReceipt, recheck, toNum } from '../receipts/parse.js';
import { STORE_CHOICES, profileById } from '../receipts/profiles.js';
import { normName, snapName } from '../receipts/names.js';
import { copyText } from '../script.js';
import { purchasesFrom, buildProducts, matchProduct, daysBetween } from '../shop/insights.js';
import { n2, rm } from './shop-common.js';
import { queuePutAway, openPutAway } from './shop-inventory.js';

let scan = null;        // the receipt being added: { files, i, phase, res, … }
let showAll = false;    // list: all months instead of the selected one
let toSort = [];        // receipts saved in this round whose items still need a place in the inventory

const MAX_FILES = 10;
const isReceiptFile = (f) => /^image\//.test(f.type) || f.type === 'application/pdf' || /\.(pdf|png|jpe?g|webp|heic|heif)$/i.test(f.name);
const qtyText = (q) => String(+Number(q).toFixed(3));

/* ---------- small pieces ---------- */

const avatar = (name) => `<span class="rc-logo" style="--c:${catColor(name, [])}" aria-hidden="true">${esc((name || '?').trim()[0]?.toUpperCase() || '?')}</span>`;

function qtyLine(it) {
  const q = Number(it.qty), u = it.unit || 'buc';
  if (u === 'buc' && q === 1) return '';
  const price = n2(it.unitPrice);
  return `${qtyText(q)}${u === 'buc' ? '' : ' ' + u}${price ? ` × ${price}` : ''}`;
}

/** One item line, in the review (editable, with warnings) and in a saved receipt (read-only). */
function itemRow(it, i, { editable = false, problem = '' } = {}) {
  const sub = [qtyLine(it), it.vat !== '' && it.vat != null ? `VAT ${esc(it.vat)}${typeof it.vat === 'number' ? '%' : ''}` : ''].filter(Boolean).join(' · ');
  const body = `<span class="rc-name">${esc(it.name || '(no name)')}</span>
      ${sub ? `<span class="rc-sub">${sub}</span>` : ''}
      ${it.section ? `<span class="rc-sub rc-sec">${esc(it.section)}</span>` : ''}
      ${it.discount ? `<span class="rc-disc">discount −${n2(it.discount)}</span>` : ''}
      ${editable && it.fixed ? `<span class="rc-note">✎ ${esc(it.fixed)}</span>` : ''}
      ${editable && it.renamed ? '<span class="rc-note">✎ name matched with an earlier receipt</span>' : ''}
      ${problem ? `<span class="rc-problem">⚠ ${esc(problem)}</span>` : ''}`;
  const amt = `<span class="rc-amt">${n2(it.discount ? it.amount - it.discount : it.amount)}</span>`;
  return `<li class="rc-item${problem ? ' warn' : ''}">${editable
    ? `<button type="button" class="rc-main" data-action="edit-line" data-i="${i}">${body}</button>`
    : `<div class="rc-main">${body}</div>`}${amt}</li>`;
}

/** Delivery, tips and credits that are part of the total but are not items. */
const adjustCard = (amount, note) => (amount
  ? `<div class="card rc-adjust"><div><span>Delivery, tips and credits</span>${note ? `<small>${esc(note)}</small>` : ''}</div><b>${amount < 0 ? '−' : '+'}${n2(Math.abs(amount))}</b></div>`
  : '');

function syncNote(ctx) {
  const { receipts: rs, store } = ctx;
  if (!store.connected) {
    return `<p class="callout slim">Receipts are saved on this phone only. <a href="#/settings">Connect your Google Sheet</a> to keep them in the <b>DB_Receipts</b> and <b>DB_ReceiptItems</b> tabs.</p>`;
  }
  if (rs.status.supported === false) return '';   // the update notice is shown at the top of the page
  if (rs.waiting) return `<p class="callout slim">${rs.waiting} receipt change${rs.waiting > 1 ? 's' : ''} waiting to be saved to the sheet${rs.status.state === 'offline' ? ' (you are offline)' : ''}.</p>`;
  return '';
}

/* ---------- list ---------- */

function receiptRow(r) {
  return `<li class="rc-row"><button type="button" class="rc-open" data-action="open-receipt" data-id="${esc(r.id)}">
    ${avatar(r.store)}
    <span class="rc-title"><b>${esc(r.store)}</b>
      <small>${fmtDate(r.date)}${r.time ? ' · ' + esc(r.time) : ''} · ${r.count} item${r.count === 1 ? '' : 's'}${r.check === 'Check' ? ' · <span class="warn-text">check</span>' : ''}</small></span>
    <span class="rc-total">${rm(r.total)}</span></button></li>`;
}

function listView(ctx) {
  const { receipts, state } = ctx;
  const all = receipts.list();
  const month = all.filter((r) => r.date.slice(0, 7) === state.month);
  const rows = showAll ? all : month;
  let body = '';
  if (!all.length) {
    body = emptyState('No receipts yet', 'Tap <b>Add a receipt</b> and choose a photo, a screenshot or a PDF. The items and prices are read for you and kept for comparing shops later.', '', '🧾');
  } else if (!rows.length) {
    body = emptyState('No receipts in this month', `${all.length} receipt${all.length > 1 ? 's' : ''} in other months.`, '<button class="btn" data-action="rc-scope" data-value="all">Show all receipts</button>', '🧾');
  } else {
    let cur = null;
    for (const r of rows) {
      const m = r.date.slice(0, 7);
      if (showAll && m !== cur) {
        if (cur) body += '</ul>';
        cur = m;
        body += `<h3 class="group-head"><span>${esc(monthLabel(m))}</span><span>${money(sum(rows.filter((x) => x.date.slice(0, 7) === m), (x) => x.total), { decimals: 0 })}</span></h3><ul class="rc-list card flush">`;
      } else if (!showAll && !cur) { cur = m; body += '<ul class="rc-list card flush">'; }
      body += receiptRow(r);
    }
    body += '</ul>';
  }
  return `<section class="stack">
    <button type="button" class="scan-cta" data-action="pick-file">
      <span class="scan-plus" aria-hidden="true"><svg viewBox="0 0 24 24" class="ico"><path d="M12 5v14M5 12h14"/></svg></span>
      <span><b>Add a receipt</b><small>Photo, screenshot or PDF</small></span>
    </button>
    <input type="file" id="rc-file" class="vh" accept="image/*,application/pdf" multiple aria-label="Choose receipt files">
    ${syncNote(ctx)}
    ${all.length ? `<div class="toolbar between">${segmented('rc-scope', [{ value: 'month', label: 'This month' }, { value: 'all', label: 'All' }], showAll ? 'all' : 'month', { action: 'rc-scope' })}</div>` : ''}
    ${rows.length ? statStrip([
      { label: 'Receipts', value: String(rows.length) },
      { label: 'Spent', value: money(sum(rows, (r) => r.total), { decimals: 0 }) },
      { label: 'Items', value: String(sum(rows, (r) => r.count)) },
    ]) : ''}
    ${body}
    <p class="hint">Reads receipts from ${STORE_CHOICES.filter((s) => s.id !== 'generic').map((s) => esc(s.name)).join(', ')}. Other shops work too, just check the lines before saving. Pictures are read on this phone and are never uploaded.</p>
  </section>`;
}

/* ---------- a saved receipt ---------- */

function detailView(ctx, id) {
  const r = ctx.receipts.get(id);
  if (!r) return `<section class="stack"><a class="back-link" href="#/shop?s=receipts">‹ Receipts</a>${emptyState('Receipt not found', 'It may have been deleted on another phone.', '', '🧾')}</section>`;
  const items = ctx.receipts.itemsOf(id);
  const meta = [r.payment, r.branch, r.receiptNo ? 'No. ' + r.receiptNo : '', r.source].filter(Boolean).map(esc).join(' · ');
  return `<section class="stack">
    <a class="back-link" href="#/shop?s=receipts">‹ Receipts</a>
    <div class="card rc-head">
      ${avatar(r.store)}
      <div class="rc-head-main"><h2>${esc(r.store)}</h2><div class="muted">${fmtDate(r.date)}${r.time ? ' · ' + esc(r.time) : ''}</div></div>
      <div class="rc-head-total">${rm(r.total)}</div>
    </div>
    ${meta ? `<p class="hint left">${meta}</p>` : ''}
    ${paidWithDetail(ctx, r)}
    ${r.check === 'Check' ? '<p class="callout slim">This receipt was saved with a difference between the items and the total. You can delete it and add it again.</p>' : ''}
    <ul class="rc-items card flush">${items.map((it, i) => itemRow(it, i)).join('')}</ul>
    ${adjustCard(r.adjust, r.note)}
    <p class="hint">${items.length} item${items.length === 1 ? '' : 's'} · To correct a receipt, delete it and add it again.</p>
    ${items.length ? (ctx.shop.get('unsorted', r.id)
    ? `<button class="btn block" data-action="rc-sort" data-id="${esc(r.id)}">📦 Choose where these items go</button>`
    : ctx.shop.all('stock').some((x) => x.rid === r.id) ? '<p class="hint">📦 These items are in the inventory.</p>'
    : `<button class="btn ghost block" data-action="rc-sort" data-id="${esc(r.id)}">📦 Put these items in the inventory</button>`) : ''}
    <button class="btn danger ghost block" data-action="delete-receipt" data-id="${esc(r.id)}">Delete this receipt</button>
  </section>`;
}

function paidWithDetail(ctx, r) {
  const pw = ctx.shop.get('paidwith', r.id);
  const exists = pw && ctx.store.tx.some((t) => t.id === pw.tx);
  return `<div class="card rc-budget">
    <label class="field compact rc-payer"><span>Paid with</span>
      ${paidWithSelect(ctx, r.date.slice(0, 7), exists ? pw.tx : '', `data-pw="${esc(r.id)}"`)}</label>
    ${pw && !exists ? `<p class="hint left">Was: ${esc(pw.name)} (that expense is no longer in the budget)</p>` : ''}
  </div>`;
}

/* ---------- adding: reading ---------- */

function readingView() {
  const sc = scan;
  return `<section class="stack">
    <div class="card rc-reading">
      <div class="spinner" aria-hidden="true"></div>
      <h2>${sc.files.length > 1 ? `Receipt ${sc.i + 1} of ${sc.files.length}` : 'Reading the receipt'}</h2>
      <p class="muted rc-file">${esc(sc.files[sc.i].name || 'receipt')}</p>
      <p id="rc-msg" class="rc-msg">${esc(sc.msg)}</p>
      <div class="meter"><div id="rc-bar" class="meter-fill rc-bar" style="width:${sc.pct}%"></div></div>
      <p class="hint">The first time, a reader of about 6 MB is downloaded; after that it also works offline. The picture never leaves your phone.</p>
      <button class="btn ghost" data-action="scan-cancel">Cancel</button>
    </div>
  </section>`;
}

function errorView() {
  return `<section class="stack"><div class="card">
    <h2>Could not read this receipt</h2>
    <p class="muted">${esc(scan.error)}</p>
    <div class="btn-row wrap">
      <button class="btn primary" data-action="scan-retry">Try again</button>
      <button class="btn" data-action="scan-manual">Enter it by hand</button>
      <button class="btn ghost" data-action="scan-cancel">Cancel</button>
    </div></div></section>`;
}

function progressUpdate() {
  const msg = document.getElementById('rc-msg'), bar = document.getElementById('rc-bar');
  if (msg && scan) msg.textContent = scan.msg;
  if (bar && scan) bar.style.width = `${scan.pct}%`;
}

async function readCurrent(ctx) {
  const sc = scan;
  Object.assign(sc, { phase: 'reading', msg: 'Starting…', pct: 2, error: '' });
  ctx.render();
  try {
    const out = await readReceiptFile(sc.files[sc.i], {
      round: sc.round || 0,
      isCancelled: () => scan !== sc,
      onProgress: (p) => { if (scan !== sc) return; if (p.msg) sc.msg = p.msg; if (p.pct != null) sc.pct = Math.max(sc.pct, p.pct); progressUpdate(); },
    });
    if (scan !== sc) return;
    sc.res = toEditable(out.parsed, ctx);
    Object.assign(sc, { lines: out.lines, source: out.source, tries: out.tries, phase: 'review', dirty: false });
  } catch (e) {
    if (scan !== sc) return;
    Object.assign(sc, { phase: 'error', error: e?.message || 'Something went wrong while reading.' });
  }
  ctx.render();
  window.scrollTo(0, 0);
}

/** Parsed receipt -> the editable form state. Names are matched with earlier receipts of the same shop. */
function toEditable(p, ctx) {
  const known = p.store ? ctx.receipts.knownNames(p.store) : new Map();
  const items = p.items.map((it) => {
    const hit = snapName(it.norm, known);
    return hit ? { ...it, name: hit, norm: normName(hit), renamed: it.name } : { ...it };
  });
  return {
    storeId: p.profile.id, storeName: p.profile.known ? '' : p.storeGuess,
    date: p.date, time: p.time, total: p.total == null ? '' : String(p.total), totalSource: p.totalSource,
    payment: p.payment, branch: p.branch, receiptNo: p.receiptNo, adjust: p.adjust, adjustNote: p.adjustNote, items,
  };
}

function emptyEditable() {
  return { storeId: 'generic', storeName: '', date: todayISO(), time: '', total: '', totalSource: '', payment: '', branch: '', receiptNo: '', adjust: 0, adjustNote: '', items: [] };
}

/* ---------- adding: review ---------- */

const storeLabel = (res) => (res.storeId === 'generic' ? (res.storeName || '').trim() : profileById(res.storeId)?.name || '');

function bannerHTML(ctx) {
  const res = scan.res, rc = recheck(res), n = res.items.length;
  const dup = ctx.receipts.findDuplicate({ store: storeLabel(res), date: res.date, time: res.time, total: res.total === '' ? rc.expected : Number(res.total) });
  let main;
  if (rc.check === 'ok') main = `<div class="callout good slim">✓ Adds up: ${n} item${n === 1 ? '' : 's'} = ${rm(rc.expected)}${res.adjust ? ` (including ${n2(res.adjust)} delivery/credits)` : ''}</div>`;
  else if (rc.check === 'mismatch') {
    main = `<div class="callout slim"><b>Items add up to ${rm(rc.expected)}, the total says ${rm(Number(res.total))}</b> (difference ${rm(Math.abs(rc.diff))}).
      Check the total, and the lines marked ⚠ if there are any — a line may be missing or a price misread.</div>`;
  } else main = '<div class="callout slim">The total was not found. Type it above and I will check the items against it.</div>';
  const info = rc.issues.filter((x) => x.type === 'fixed').length;
  const need = missing();
  return `${need.length ? `<div class="callout slim">To save, add ${need.join(' and ')}.</div>` : ''}
    ${dup ? `<div class="callout slim">You already saved a receipt from <b>${esc(dup.store)}</b> on ${fmtDate(dup.date)} with the same total. Saving again creates a copy.</div>` : ''}
    ${main}
    ${info ? `<p class="hint left">${info} value${info > 1 ? 's were' : ' was'} corrected automatically so the lines add up (marked ✎). Please glance at ${info > 1 ? 'them' : 'it'}.</p>` : ''}`;
}

function reviewView(ctx) {
  const res = scan.res, rc = recheck(res);
  const prob = new Map();
  rc.issues.forEach((x) => { if (x.level === 'warn' && x.item >= 0 && !prob.has(x.item)) prob.set(x.item, x.type === 'math' ? 'Quantity × price does not match the amount' : x.type === 'missing' ? 'The price could not be read: tap to type it' : 'Price looks misread'); });
  const stores = [...STORE_CHOICES.filter((s) => s.id !== 'generic'), { id: 'generic', name: 'Other store…' }];
  const guessed = !profileById(res.storeId)?.id || res.storeId === 'generic';
  return `<section class="stack">
    <div class="toolbar between"><b>${scan.files.length > 1 ? `Receipt ${scan.i + 1} of ${scan.files.length}` : 'Check the receipt'}</b>
      <span class="muted">${scan.source === 'pdf' ? 'Read from the PDF text' : 'Read from the picture'}</span></div>
    <div class="card form">
      <div class="row2">
        <label class="field"><span>Store</span>
          <select data-f="storeId">${stores.map((s) => `<option value="${s.id}" ${s.id === res.storeId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
        <label class="field"><span>Date</span><input type="date" data-f="date" value="${esc(res.date)}" required></label>
      </div>
      ${guessed ? `<label class="field"><span>Store name</span><input data-f="storeName" value="${esc(res.storeName)}" placeholder="e.g. Carrefour" autocomplete="off"></label>` : ''}
      <div class="row2">
        <label class="field"><span>Time</span><input type="time" data-f="time" value="${esc(res.time)}"></label>
        <label class="field"><span>Total</span><input data-f="total" inputmode="decimal" value="${esc(res.total === '' ? '' : n2(res.total))}" placeholder="0.00"></label>
      </div>
    </div>
    <div id="rc-banner" class="stack tight">${bannerHTML(ctx)}</div>
    <div class="card-head"><h2>Items <span class="count">${res.items.length}</span></h2>
      <button class="btn" data-action="edit-line" data-i="-1">+ Add a line</button></div>
    ${res.items.length ? `<ul class="rc-items card flush">${res.items.map((it, i) => itemRow(it, i, { editable: true, problem: prob.get(i) || '' })).join('')}</ul>` : emptyState('No lines found', 'Add the items by hand, or go back and try another picture.', '<button class="btn" data-action="edit-line" data-i="-1">Add a line</button>')}
    ${adjustCard(res.adjust, res.adjustNote)}
    ${paidWithBox(ctx)}
    <details class="card rc-raw"><summary>Text that was read</summary>
      <pre>${esc((scan.lines || []).join('\n'))}</pre>
      <div class="btn-row wrap"><button class="btn" data-action="copy-lines">Copy text</button>
        ${scan.source === 'ocr' ? '<button class="btn" data-action="scan-reread">Read again with other settings</button>' : ''}</div>
    </details>
    <div class="sticky-cta btn-row">
      <button class="btn ghost" data-action="scan-cancel">Discard</button>
      <button class="btn primary" id="rc-save" data-action="scan-save" ${canSave() ? '' : 'disabled'}>Save receipt</button>
    </div>
  </section>`;
}

/** What is still needed before the receipt can be saved (empty list = ready). */
const missing = () => {
  const res = scan?.res;
  if (!res) return ['the receipt'];
  const out = [];
  if (!storeLabel(res)) out.push('the store name');
  if (!res.date) out.push('the date');
  if (!res.items.length) out.push('at least one line');
  return out;
};
const canSave = () => missing().length === 0;

function refreshBanner(ctx) {
  const box = document.getElementById('rc-banner');
  if (box && scan?.res) box.innerHTML = bannerHTML(ctx);
  const save = document.getElementById('rc-save');
  if (save) save.disabled = !canSave();
}

/* ---------- adding: editing one line ---------- */

function openLineSheet(ctx, i) {
  const dlg = document.getElementById('sheet');
  const adding = i < 0;
  const it = adding ? { name: '', qty: 1, unit: 'buc', unitPrice: '', amount: '', discount: '', section: '' } : scan.res.items[i];
  dlg.setAttribute('aria-label', adding ? 'Add a line' : 'Edit line');
  dlg.innerHTML = `<form method="dialog" class="sheet-body">
    <div class="sheet-head"><h2>${adding ? 'Add a line' : 'Edit line'}</h2><button type="button" class="icon-btn" data-close aria-label="Close">✕</button></div>
    ${it.fixed ? `<p class="callout slim">✎ ${esc(it.fixed)}</p>` : ''}
    <label class="field"><span>Item</span><input name="name" value="${esc(it.name)}" required autocomplete="off"></label>
    <div class="row2">
      <label class="field"><span>Quantity</span><input name="qty" inputmode="decimal" value="${esc(qtyText(it.qty || 1))}"></label>
      <label class="field"><span>Unit</span><select name="unit">${['buc', 'kg', 'l'].map((u) => `<option value="${u}" ${u === (it.unit || 'buc') ? 'selected' : ''}>${u === 'buc' ? 'pieces' : u}</option>`).join('')}</select></label>
    </div>
    <div class="row2">
      <label class="field"><span>Price per unit</span><input name="unitPrice" inputmode="decimal" value="${esc(n2(it.unitPrice))}"></label>
      <label class="field"><span>Line amount</span><input name="amount" inputmode="decimal" value="${esc(n2(it.amount))}" required></label>
    </div>
    <div class="row2">
      <label class="field"><span>Discount on this line</span><input name="discount" inputmode="decimal" value="${esc(it.discount ? n2(it.discount) : '')}" placeholder="0.00"></label>
      <label class="field"><span>Section <small>(optional)</small></span><input name="section" value="${esc(it.section || '')}" autocomplete="off"></label>
    </div>
    <p class="form-error" role="alert"></p>
    <div class="sheet-actions">
      ${adding ? '' : '<button type="button" class="btn danger ghost" data-delete>Delete line</button>'}
      <button type="submit" class="btn primary">${adding ? 'Add' : 'Save'}</button>
    </div>
  </form>`;
  const form = dlg.querySelector('form');
  const f = form.elements;
  let amountTouched = false;   // once the amount is typed by hand it is left alone
  form.addEventListener('input', (e) => {
    if (e.target === f.amount) amountTouched = true;
    if ((e.target === f.qty || e.target === f.unitPrice) && !amountTouched) {
      const q = toNum(f.qty.value), u = parseAmount(f.unitPrice.value);
      if (!Number.isNaN(q) && !Number.isNaN(u)) f.amount.value = n2(round2(q * u));
    }
  });
  const close = () => dlg.close();
  dlg.querySelector('[data-close]').onclick = close;
  dlg.onclick = (e) => { if (e.target === dlg) close(); };
  form.onsubmit = (e) => {
    e.preventDefault();
    const amount = parseAmount(f.amount.value);
    const qty = toNum(f.qty.value);
    const unitPrice = f.unitPrice.value.trim() === '' ? null : parseAmount(f.unitPrice.value);
    const discount = f.discount.value.trim() === '' ? 0 : Math.abs(parseAmount(f.discount.value));
    const err = form.querySelector('.form-error');
    if (!f.name.value.trim()) { err.textContent = 'Add the item name'; return; }
    if (Number.isNaN(amount)) { err.textContent = 'The amount is not a number'; return; }
    if (Number.isNaN(qty) || qty <= 0) { err.textContent = 'The quantity is not a number'; return; }
    if (Number.isNaN(unitPrice) || Number.isNaN(discount)) { err.textContent = 'A price is not a number'; return; }
    const next = { ...it, name: f.name.value.trim(), qty, unit: f.unit.value, unitPrice: unitPrice ?? round2(amount / qty), amount, discount, section: f.section.value.trim(), fixed: '', renamed: '', raw: null, derived: unitPrice == null };
    next.norm = normName(next.name);
    if (adding) scan.res.items.push(next); else scan.res.items[i] = next;
    scan.dirty = true;
    close();
    ctx.render();
  };
  const del = dlg.querySelector('[data-delete]');
  if (del) del.onclick = () => { scan.res.items.splice(i, 1); scan.dirty = true; close(); ctx.render(); };
  dlg.showModal();
  if (adding) setTimeout(() => f.name.focus(), 50);
}

/* ---------- fields of the review header ---------- */

function reparse(ctx, profileId) {
  if (scan.dirty && !confirm('Reading this receipt again with another store’s rules will discard your changes. Continue?')) return false;
  const keep = { date: scan.res.date, time: scan.res.time };
  const p = parseReceipt(scan.lines, { profileId });
  scan.res = toEditable(p, ctx);
  scan.res.storeId = profileId;
  if (profileId === 'generic') scan.res.storeName = scan.res.storeName || p.storeGuess;
  scan.res.date ||= keep.date; scan.res.time ||= keep.time;
  scan.dirty = false;
  return true;
}

function onField(el, ctx) {
  const key = el.dataset.f, res = scan?.res;
  if (!res) return;
  if (key === 'storeId') {
    if (el.value === res.storeId) return;
    const was = res.storeId;
    if (!reparse(ctx, el.value)) { el.value = was; return; }
    ctx.render();
    return;
  }
  if (key === 'total') {
    const v = parseAmount(el.value);
    res.total = Number.isNaN(v) ? '' : String(v);
    res.totalSource = 'typed';
  } else res[key] = el.value;
  scan.dirty = true;
  refreshBanner(ctx);
}

/* ---------- adding: start / save ---------- */

function startScan(files, ctx) {
  const ok = files.filter(isReceiptFile).slice(0, MAX_FILES);
  if (!ok.length) { ctx.toast('Choose a photo, a screenshot or a PDF'); return; }
  if (files.length > MAX_FILES) ctx.toast(`Reading the first ${MAX_FILES} files`);
  toSort = [];
  scan = { files: ok, i: 0, phase: 'reading', msg: 'Starting…', pct: 2, res: null, lines: [], source: '', dirty: false, round: 0 };
  readCurrent(ctx);
}

function advance(ctx) {
  scan.i++;
  if (scan.i < scan.files.length) { scan.round = 0; readCurrent(ctx); return; }
  scan = null;
  ctx.render();
  window.scrollTo(0, 0);
  sortNext(ctx);
}

/** After the last receipt is saved: "Where does it go?" for each saved receipt, one after the other. */
function sortNext(ctx) {
  const rid = toSort.shift();
  if (rid) openPutAway(ctx, rid, { then: () => sortNext(ctx) });
}

function saveCurrent(ctx) {
  const res = scan.res, rc = recheck(res);
  const store = storeLabel(res);
  if (!store) { ctx.toast('Add the store name'); return false; }
  if (!res.date) { ctx.toast('Add the date'); return false; }
  if (!res.items.length) { ctx.toast('Add at least one line'); return false; }
  const total = res.total === '' ? rc.expected : Number(res.total);
  const saved = ctx.receipts.add({
    date: res.date, time: res.time || '', store, branch: res.branch || '', total: round2(total),
    adjust: round2(res.adjust || 0), note: res.adjustNote || '', payment: res.payment || '', receiptNo: res.receiptNo || '',
    check: res.total === '' ? 'No total' : rc.check === 'ok' ? 'OK' : 'Check', source: scan.source === 'pdf' ? 'PDF' : 'Picture',
  }, rc.items.map((it) => ({
    name: it.name, norm: normName(it.name), qty: it.qty, unit: it.unit, unitPrice: it.unitPrice, amount: it.amount,
    discount: it.discount, net: it.net, vat: it.vat, section: it.section, code: it.code,
  })));
  const pw = setPaidWith(ctx, saved, scan.paidWith);
  const ticked = tickBought(ctx, saved);
  if (queuePutAway(ctx, saved, ctx.receipts.itemsOf(saved.id))) toSort.push(saved.id);
  ctx.toast(`Saved · ${store} · ${rm(saved.total)}${pw ? ` · paid with ${pw.name}` : ''}${ticked ? ` · ${ticked} ticked on your list` : ''}`);
  return true;
}

/** Things on the shopping list that this (recent) receipt shows were bought get ticked. Returns how many. */
function tickBought(ctx, rc) {
  const open = ctx.shop.all('list').filter((x) => !x.done);
  if (!open.length || daysBetween(rc.date, todayISO()) > 1) return 0;   // an old receipt says nothing about today's list
  const idx = buildProducts(purchasesFrom([rc], ctx.receipts.byReceipt.get(rc.id) || []));
  let n = 0;
  ctx.shop.batch(() => {
    for (const it of open) if (matchProduct(it.name, idx)) { ctx.shop.patch('list', it.id, { done: true, doneAt: Date.now(), byReceipt: rc.id }); n++; }
  });
  return n;
}

/* ---------- "Paid with": which of the month's expenses (budgets) the receipt was paid from ----------
   Only a note on the receipt: nothing is added to the budget and nothing is counted.
   Kept in DB_Shop (kind "paidwith", id = receipt id), so both phones see it. The last choice is
   remembered on this phone by name (e.g. "Joint mancare"), so next month's line with that name is picked. */

const PW_KEY = 'budget.rcPaidWith';
const lastPaidWith = () => { try { return localStorage.getItem(PW_KEY) || ''; } catch { return ''; } };
const rememberPaidWith = (name) => { try { localStorage.setItem(PW_KEY, name); } catch { /* ignore */ } };

/** The expenses of the month a receipt belongs to, to choose from. */
export function paidWithChoices(tx, month) {
  return tx.filter((t) => t.type === 'expense' && t.month === month)
    .sort((a, b) => a.description.localeCompare(b.description) || b.amount - a.amount);
}

/** Which expense to pick first: the one with the name chosen last time, if this month has it. */
export function defaultPaidWith(choices, lastName) {
  const n = String(lastName || '').trim().toLowerCase();
  return (n && choices.find((t) => t.description.trim().toLowerCase() === n)) || null;
}

function paidWithSelect(ctx, month, selectedId, attr) {
  const choices = paidWithChoices(ctx.store.tx, month);
  const people = ctx.store.settings.people.filter(Boolean).length > 1;
  return `<select ${attr}>
    <option value="">— Not chosen —</option>
    ${choices.map((t) => `<option value="${esc(t.id)}" ${t.id === selectedId ? 'selected' : ''}>${esc(t.description || t.category)} · ${esc(t.category)} · ${esc(money(t.amount, { decimals: 0 }))}${people && t.payer ? ` · ${esc(t.payer)}` : ''}</option>`).join('')}
  </select>${!choices.length ? `<span class="hint left">No expenses in ${esc(monthLabel(month))} yet.</span>` : ''}`;
}

function paidWithBox(ctx) {
  const month = (scan.res.date || todayISO()).slice(0, 7);
  const choices = paidWithChoices(ctx.store.tx, month);
  // First time, or the date moved to another month: pick the expense with last time's name.
  if (scan.paidWith === undefined || (scan.paidWith && !choices.some((t) => t.id === scan.paidWith))) {
    scan.paidWith = defaultPaidWith(choices, lastPaidWith())?.id || '';
  }
  return `<div class="card rc-budget">
    <label class="field compact rc-payer"><span>Paid with (which expense the money came from)</span>
      ${paidWithSelect(ctx, month, scan.paidWith, 'data-x="paidwith"')}</label>
    <p class="hint left">Only a note on the receipt. Nothing is added to the budget.</p>
  </div>`;
}

/** Saves (or clears) the "Paid with" note of a receipt. */
function setPaidWith(ctx, rc, txId) {
  const t = txId ? ctx.store.tx.find((x) => x.id === txId) : null;
  if (!t) { if (ctx.shop.get('paidwith', rc.id)) ctx.shop.batch(() => ctx.shop.del('paidwith', rc.id)); return null; }
  rememberPaidWith(t.description);
  return ctx.shop.batch(() => ctx.shop.put('paidwith', { id: rc.id, tx: t.id, name: t.description || t.category, store: rc.store, date: rc.date, total: rc.total }));
}

/* ---------- section contract (see shop.js) ---------- */

export function render(ctx, params) {
  if (scan) return scan.phase === 'reading' ? readingView() : scan.phase === 'error' ? errorView() : reviewView(ctx);
  if (params.get('r')) return detailView(ctx, params.get('r'));
  return listView(ctx);
}

/** A receipt is being read or checked (the page then shows only that). */
export const busy = () => Boolean(scan);

export function mount(root, ctx) {
  const input = root.querySelector('#rc-file');
  if (input) input.addEventListener('change', () => { const files = [...input.files]; input.value = ''; if (files.length) startScan(files, ctx); });
  root.querySelectorAll('[data-f]').forEach((el) => el.addEventListener('change', () => onField(el, ctx)));
  root.querySelectorAll('[data-x="paidwith"]').forEach((el) => el.addEventListener('change', () => { if (scan) scan.paidWith = el.value; }));
  root.querySelectorAll('[data-pw]').forEach((el) => el.addEventListener('change', () => {
    const r = ctx.receipts.get(el.dataset.pw);
    if (!r) return;
    const pw = setPaidWith(ctx, r, el.value);
    ctx.toast(pw ? `Paid with ${pw.name}` : 'Paid with: not chosen');
  }));
}

export const actions = {
  'pick-file'() { document.getElementById('rc-file')?.click(); },
  'rc-scope'(el, ctx) { showAll = el.dataset.value === 'all'; ctx.render(); },
  'open-receipt'(el) { location.hash = `#/shop?s=receipts&r=${encodeURIComponent(el.dataset.id)}`; },
  'delete-receipt'(el, ctx) {
    const r = ctx.receipts.get(el.dataset.id);
    if (!r || !confirm(`Delete this ${r.store} receipt and its ${r.count} items?`)) return;
    const removed = ctx.receipts.remove(r.id);
    if (ctx.shop.get('unsorted', r.id)) ctx.shop.del('unsorted', r.id);   // nothing left to put away from it
    if (ctx.shop.get('paidwith', r.id)) ctx.shop.del('paidwith', r.id);
    ctx.go('shop?s=receipts');
    ctx.toast('Receipt deleted', { undo: () => ctx.receipts.restore(removed) });
  },
  'rc-sort'(el, ctx) {
    const r = ctx.receipts.get(el.dataset.id);
    if (!r) return;
    if (!ctx.shop.get('unsorted', r.id)) queuePutAway(ctx, r, ctx.receipts.itemsOf(r.id), { force: true });
    openPutAway(ctx, r.id);
  },
  'edit-line'(el, ctx) { openLineSheet(ctx, Number(el.dataset.i)); },
  'scan-cancel'(el, ctx) {
    if (scan?.phase === 'review' && scan.dirty && !confirm('Discard this receipt?')) return;
    scan = null;
    ctx.render();
  },
  'scan-retry'(el, ctx) { readCurrent(ctx); },
  'scan-manual'(el, ctx) { scan.res = emptyEditable(); Object.assign(scan, { phase: 'review', lines: [], source: 'manual', dirty: true }); ctx.render(); },
  'scan-reread'(el, ctx) {
    if (scan.dirty && !confirm('Reading again will discard your changes. Continue?')) return;
    scan.round = (scan.round || 0) + 1;
    readCurrent(ctx);
  },
  'scan-save'(el, ctx) {
    if (!saveCurrent(ctx)) return;
    advance(ctx);
  },
  async 'copy-lines'(el, ctx) {
    ctx.toast(await copyText((scan?.lines || []).join('\n')) ? 'Text copied' : 'Could not copy');
  },
};
