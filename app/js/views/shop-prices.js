// Shop › Prices: price alerts, products written differently by each shop, and every product's prices per shop over time.
import { esc, fmtDate } from '../util.js';
import { emptyState } from '../ui.js';
import { dayNum, isoOf, suggestLinks, searchProducts } from '../shop/insights.js';
import { normName } from '../receipts/names.js';
import { insights, rm, n2, priceText, plural, openSheet, saveAlias } from './shop-common.js';

const UNIT_WORD = { kg: 'kg', l: 'litre', buc: 'piece' };
const pctText = (p) => `${Math.round(Math.abs(p) * 100)}%`;
const linkId = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/* ---------- the list ---------- */

function alertRow(a) {
  const g = a.product, u = g.unit;
  let text;
  if (a.type === 'up') text = `<b>${esc(g.name)}</b> costs ${priceText(a.to, u)} at ${esc(a.store)}, up from ${priceText(a.from, u)} (+${pctText(a.pct)})`;
  else if (a.type === 'down') text = `<b>${esc(g.name)}</b> costs ${priceText(a.to, u)} at ${esc(a.store)}, down from ${priceText(a.from, u)} (−${pctText(a.pct)})`;
  else text = `<b>${esc(g.name)}</b> is ${pctText(a.pct)} cheaper at ${esc(a.other)}: ${priceText(a.otherPrice, u)} instead of ${priceText(a.to, u)} at ${esc(a.store)}`;
  const icon = { up: '▲', down: '▼', cheaper: '⇄' }[a.type];
  return `<li class="pr-alert ${a.type}">
    <span class="pr-ico" aria-hidden="true">${icon}</span>
    <button type="button" class="pr-main" data-action="pr-open" data-key="${esc(g.key)}"><span>${text}</span><small>${a.type === 'cheaper' ? `${esc(a.other)} price from ${fmtDate(a.otherDate)}` : fmtDate(a.date)}</small></button>
    <button type="button" class="icon-btn sm" data-action="pr-close" data-id="${esc(a.id)}" aria-label="Dismiss this alert">✕</button>
  </li>`;
}

function side(g) {
  const s = g.stores[0];
  return `<span class="pr-side"><b>${esc(g.name)}</b><small>${g.stores.map((x) => esc(x.store)).join(', ')} · ${priceText(s.latest.unitPrice, g.unit)}</small></span>`;
}

function linkRow(s) {
  return `<li class="pr-link">
    <div class="pr-pair">${side(s.a)}<span class="pr-eq" aria-hidden="true">=?</span>${side(s.b)}</div>
    <div class="btn-row wrap"><button type="button" class="btn sm primary" data-action="pr-same" data-a="${esc(s.a.key)}" data-b="${esc(s.b.key)}">Same product</button>
      <button type="button" class="btn sm" data-action="pr-diff" data-a="${esc(s.a.key)}" data-b="${esc(s.b.key)}">Different</button></div>
  </li>`;
}

function productRow(g) {
  const best = g.stores[0];
  const prices = g.stores.slice(0, 3).map((s, i) => `${i === 0 && g.stores.length > 1 ? '<b>' : ''}${esc(s.store)} ${priceText(s.latest.unitPrice, g.unit)}${i === 0 && g.stores.length > 1 ? '</b>' : ''}`).join(' · ');
  return `<li class="pr-row">
    <button type="button" class="pr-open" data-action="pr-open" data-key="${esc(g.key)}">
      <span class="pr-name">${esc(g.name)}</span>
      <small>${prices}${g.stores.length > 3 ? ` · +${g.stores.length - 3}` : ''}</small>
    </button>
    <span class="pr-count" title="Times bought">${g.count}×</span>
  </li>`;
}

function listView(ctx) {
  const ins = insights(ctx);
  const products = ins.idx.list;
  if (!products.length) {
    return `<section class="stack">${emptyState('No prices yet', 'Prices come from the receipts you save. Add a few and every product shows what it costs in each shop.', '<a class="btn primary" href="#/shop?s=receipts">Add a receipt</a>', '🏷️')}</section>`;
  }
  const links = suggestLinks(ins.idx, ins.links);
  const shown = products.slice(0, 400);
  return `<section class="stack">
    <div class="search"><input id="pr-q" type="search" placeholder="Search ${plural(products.length, 'product')}" autocomplete="off" aria-label="Search products"></div>
    ${ins.alerts.length ? `<div class="card flush pr-block"><div class="card-head pad"><h2>Price alerts <span class="count">${ins.alerts.length}</span></h2></div>
      <ul class="pr-alerts">${ins.alerts.slice(0, 12).map(alertRow).join('')}</ul></div>` : ''}
    ${links.length ? `<div class="card flush pr-block"><div class="card-head pad"><h2>Same product?</h2></div>
      <p class="hint left pad">Each shop writes names its own way. Joining them lets you compare their prices.</p>
      <ul class="pr-links">${links.map(linkRow).join('')}</ul></div>` : ''}
    <div class="card flush"><div class="card-head pad"><h2>Products <span class="count">${products.length}</span></h2></div>
      <ul class="pr-list" id="pr-list">${shown.map(productRow).join('')}</ul>
      <p class="hint pad" id="pr-none" hidden>No product matches.</p></div>
    <p class="hint">Shelf prices from your receipts, before discounts.${products.length > shown.length ? ` The ${shown.length} most bought are listed; search finds them all.` : ''}</p>
  </section>`;
}

/* ---------- one product ---------- */

/** Round numbers for the price axis. */
function niceTicks(lo, hi, count = 4) {
  if (hi - lo < 1e-9) { const pad = Math.max(0.5, Math.abs(hi) * 0.1); lo -= pad; hi += pad; }
  const raw = (hi - lo) / (count - 1);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw - 1e-12);
  const out = [];
  for (let v = Math.floor(lo / step) * step; v <= Math.ceil(hi / step) * step + step / 2; v += step) out.push(Math.round(v * 1000) / 1000);
  return { ticks: out, step };
}

let chart = null;   // the product chart on screen: its points and scales, for the readout

/** Unit price over time, one line per shop (colours by the order the shops were first seen, so they stay put). */
function priceChart(g, order) {
  const stores = [...new Set(g.priced.map((b) => b.store))].sort((a, b) => (order.get(a) ?? 99) - (order.get(b) ?? 99) || a.localeCompare(b));
  const slot = new Map(stores.map((s, i) => [s, Math.min(i, 7) + 1]));
  const pts = g.priced.map((b) => ({ x: dayNum(b.date), y: b.unitPrice, store: b.store, date: b.date }));
  if (pts.length < 2) { chart = null; return { svg: '', legend: '' }; }
  const W = 320, H = 156, L = 42, R = 10, T = 8, B = 22;
  let x0 = Math.min(...pts.map((p) => p.x)), x1 = Math.max(...pts.map((p) => p.x));
  if (x0 === x1) { x0 -= 1; x1 += 1; }
  const { ticks, step } = niceTicks(Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.y)));
  const y0 = ticks[0], y1 = ticks[ticks.length - 1];
  const sx = (x) => L + ((x - x0) / (x1 - x0)) * (W - L - R);
  const sy = (y) => T + (1 - (y - y0) / (y1 - y0)) * (H - T - B);
  const dec = step < 1 ? 2 : 0;
  const grid = ticks.map((t) => `<line class="pr-grid" x1="${L}" x2="${W - R}" y1="${sy(t).toFixed(1)}" y2="${sy(t).toFixed(1)}"/>
    <text class="pr-tick" x="${L - 6}" y="${(sy(t) + 3.5).toFixed(1)}" text-anchor="end">${t.toFixed(dec)}</text>`).join('');
  const xLabels = `<text class="pr-tick" x="${L}" y="${H - 6}" text-anchor="start">${fmtDate(isoOf(x0))}</text>
    <text class="pr-tick" x="${W - R}" y="${H - 6}" text-anchor="end">${fmtDate(isoOf(x1))}</text>`;
  const series = stores.map((s) => {
    const mine = pts.filter((p) => p.store === s).sort((a, b) => a.x - b.x);
    const line = mine.length > 1 ? `<polyline points="${mine.map((p) => `${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ')}"/>` : '';
    return `<g class="pr-series" style="--c:var(--viz-${slot.get(s)})">${line}${mine.map((p) => `<circle r="5" cx="${sx(p.x).toFixed(1)}" cy="${sy(p.y).toFixed(1)}" data-x="${p.x}"/>`).join('')}</g>`;
  }).join('');
  chart = { pts, sx, sy, W, H, T, B, unit: g.unit, xs: [...new Set(pts.map((p) => p.x))].sort((a, b) => a - b) };
  const label = `Price per ${UNIT_WORD[g.unit] || g.unit} over time at ${stores.join(', ')}, from ${n2(Math.min(...pts.map((p) => p.y)))} to ${n2(Math.max(...pts.map((p) => p.y)))}. Every purchase is listed below.`;
  return {
    svg: `<svg class="pr-chart" id="pr-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}" tabindex="0">
      ${grid}<line class="pr-axis" x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}"/>${xLabels}
      <line class="pr-cross" id="pr-cross" y1="${T}" y2="${H - B}" x1="0" x2="0" visibility="hidden"/>${series}</svg>`,
    legend: stores.length > 1 ? `<ul class="pr-legend">${stores.map((s) => `<li><i class="key" style="--c:var(--viz-${slot.get(s)})"></i>${esc(s)}</li>`).join('')}</ul>` : '',
  };
}

const readoutAt = (x) => {
  const here = chart.pts.filter((p) => p.x === x);
  return `${fmtDate(isoOf(x))} · ${here.map((p) => `${p.store} ${priceText(p.y, chart.unit)}`).join(' · ')}`;
};

function detailView(ctx, key) {
  const ins = insights(ctx);
  const g = ins.idx.byKey.get(key) || ins.idx.byNorm.get(key);
  const back = '<a class="back-link" href="#/shop?s=prices">‹ Prices</a>';
  if (!g) return `<section class="stack">${back}${emptyState('Product not found', 'Its receipts may have been deleted.', '', '🏷️')}</section>`;
  const order = storeOrder(ctx);
  const { svg, legend } = priceChart(g, order);
  const cheapest = g.stores.length > 1 ? g.stores[0].store : '';
  const names = [...g.norms];
  const history = [...g.buys].reverse();
  const lastX = chart ? chart.xs[chart.xs.length - 1] : null;
  return `<section class="stack">
    ${back}
    <div class="card">
      <h2 class="pr-title">${esc(g.name)}</h2>
      <p class="muted">Bought ${plural(g.count, 'time')} · ${rm(g.spent)} in total · prices per ${UNIT_WORD[g.unit] || esc(g.unit)}</p>
      <table class="table pr-shops"><thead><tr><th>Shop</th><th class="num">Last</th><th class="num">Lowest</th><th class="num">Highest</th></tr></thead>
        <tbody>${g.stores.map((s) => `<tr><td>${esc(s.store)}${s.store === cheapest ? ' <span class="tag good">cheapest</span>' : ''}<br><small class="muted">${plural(s.n, 'time')} · last ${fmtDate(s.latest.date)}</small></td>
          <td class="num"><b>${n2(s.latest.unitPrice)}</b></td><td class="num">${n2(s.min)}</td><td class="num">${n2(s.max)}</td></tr>`).join('')}</tbody></table>
    </div>
    <div class="card">
      <div class="card-head"><h2>Your names for it</h2></div>
      ${g.aliases.length ? `<ul class="pr-aliases">${g.aliases.map((a) => `<li class="chip static">${esc(a.name)}<button type="button" data-action="pr-alias-del" data-norm="${esc(a.norm)}" data-key="${esc(g.key)}" aria-label="Remove ${esc(a.name)}">✕</button></li>`).join('')}</ul>`
        : '<p class="hint left">What do you call it on the shopping list? Add that name here and the list will find this product, with its price.</p>'}
      <form class="pr-alias-add" id="pr-alias-form" autocomplete="off" data-key="${esc(g.key)}">
        <input name="alias" maxlength="60" placeholder="e.g. pasta tomate" aria-label="Your name for this product" enterkeyhint="done">
        <button type="submit" class="btn sm primary">Add</button>
      </form>
    </div>
    ${svg ? `<div class="card"><div class="card-head"><h2>Price over time</h2></div>${legend}
      <p class="pr-readout" id="pr-readout" aria-live="polite">${esc(readoutAt(lastX))}</p>${svg}
      <p class="hint left">Tap the chart to see the prices of a day.</p></div>` : ''}
    <div class="card flush"><div class="card-head pad"><h2>Every purchase <span class="count">${history.length}</span></h2></div>
      <table class="table pr-history"><thead><tr><th>Date</th><th>Shop</th><th class="num">Qty</th><th class="num">Price</th><th class="num">Paid</th></tr></thead>
        <tbody>${history.map((b) => `<tr><td>${fmtDate(b.date)}</td><td>${esc(b.store)}</td><td class="num">${+b.qty.toFixed(3)}${b.unit === 'buc' ? '' : ' ' + esc(b.unit)}</td>
          <td class="num">${n2(b.unitPrice)}</td><td class="num">${n2(b.net)}${b.discount ? '<br><small class="good-text">−' + n2(b.discount) + '</small>' : ''}</td></tr>`).join('')}</tbody></table></div>
    <div class="card">
      <div class="card-head"><h2>Names on receipts</h2></div>
      <ul class="pr-names">${names.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
      <div class="btn-row wrap">
        <button type="button" class="btn sm" data-action="pr-link" data-key="${esc(g.key)}">Join with another product…</button>
        ${names.length > 1 ? `<button type="button" class="btn sm danger ghost" data-action="pr-split" data-key="${esc(g.key)}">These are different products</button>` : ''}
      </div>
    </div>
  </section>`;
}

/** Shops in the order they were first seen (gives each shop the same colour on every product). */
function storeOrder(ctx) {
  const first = new Map();
  for (const r of ctx.receipts.receipts) {
    const s = String(r.store || '').trim();
    const at = `${r.date}|${r.addedAt || 0}`;
    if (!first.has(s) || at < first.get(s)) first.set(s, at);
  }
  return new Map([...first].sort((a, b) => a[1].localeCompare(b[1])).map(([s], i) => [s, i]));
}

/* ---------- section contract ---------- */

export function render(ctx, params) {
  return params.get('p') ? detailView(ctx, params.get('p')) : listView(ctx);
}

export function mount(root, ctx) {
  const af = root.querySelector('#pr-alias-form');
  if (af) {
    af.addEventListener('submit', (e) => {
      e.preventDefault();
      const g = insights(ctx).idx.byKey.get(af.dataset.key);
      const name = af.elements.alias.value.trim();
      if (g && name && saveAlias(ctx, g, name)) ctx.render();
    });
  }
  const q = root.querySelector('#pr-q');
  if (q) {
    const list = root.querySelector('#pr-list');
    const none = root.querySelector('#pr-none');
    const all = insights(ctx).idx;
    q.addEventListener('input', () => {   // searches every product, not only the ones listed
      const hits = normName(q.value) ? searchProducts(all, q.value, 400) : all.list.slice(0, 400);
      list.innerHTML = hits.map(productRow).join('');
      none.hidden = hits.length > 0;
    });
  }
  const svg = root.querySelector('#pr-chart');
  if (svg && chart) {
    const cross = svg.querySelector('#pr-cross');
    const out = root.querySelector('#pr-readout');
    let at = chart.xs.length - 1;
    const show = (i) => {
      at = Math.max(0, Math.min(chart.xs.length - 1, i));
      const x = chart.xs[at];
      const px = chart.sx(x).toFixed(1);
      cross.setAttribute('x1', px); cross.setAttribute('x2', px); cross.setAttribute('visibility', 'visible');
      svg.querySelectorAll('circle').forEach((c) => c.classList.toggle('on', Number(c.dataset.x) === x));
      out.textContent = readoutAt(x);
    };
    const nearest = (e) => {
      const r = svg.getBoundingClientRect();
      const vx = ((e.clientX - r.left) / r.width) * chart.W;
      let best = 0;
      chart.xs.forEach((x, i) => { if (Math.abs(chart.sx(x) - vx) < Math.abs(chart.sx(chart.xs[best]) - vx)) best = i; });
      return best;
    };
    svg.addEventListener('pointermove', (e) => show(nearest(e)));
    svg.addEventListener('pointerdown', (e) => show(nearest(e)));
    svg.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); show(at + (e.key === 'ArrowRight' ? 1 : -1)); }
    });
  }
}

function pickProduct(ctx, g) {
  const idx = insights(ctx).idx;
  const { form, close } = openSheet({
    title: `Join “${g.name}” with…`,
    body: `<label class="field"><span>Search</span><input name="q" type="search" autocomplete="off" placeholder="Name as another shop writes it"></label>
      <ul class="pr-pick" id="pr-pick"></ul>`,
    submit: 'Done',
    onSubmit: () => true,
    focus: 'q',
  });
  const list = form.querySelector('#pr-pick');
  form.elements.q.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });   // Enter searches, it does not close
  const fill = () => {
    const hits = searchProducts(idx, form.elements.q.value, 40).filter((x) => x !== g).slice(0, 25);
    list.innerHTML = hits.length ? hits.map((x) => `<li><button type="button" class="pr-open" data-key="${esc(x.key)}"><span class="pr-name">${esc(x.name)}</span>
      <small>${x.stores.map((s) => esc(s.store)).join(', ')} · ${priceText(x.stores[0].latest.unitPrice, x.unit)}</small></button></li>`).join('') : '<li class="hint">No product matches.</li>';
  };
  form.elements.q.addEventListener('input', fill);
  list.addEventListener('click', (e) => {
    const b = e.target.closest('[data-key]');
    if (!b) return;
    const other = idx.byKey.get(b.dataset.key);
    ctx.shop.put('links', { id: linkId(g.key, other.key), a: g.key, b: other.key, same: true });
    close();
    ctx.toast(`Joined with ${other.name}`);
  });
  fill();
}

export const actions = {
  'pr-open'(el) { location.hash = `#/shop?s=prices&p=${encodeURIComponent(el.dataset.key)}`; },
  'pr-close'(el, ctx) {
    const id = el.dataset.id;
    ctx.shop.put('marks', { id, closed: true });
    ctx.toast('Alert dismissed', { undo: () => ctx.shop.del('marks', id) });
  },
  'pr-same'(el, ctx) {
    const { a, b } = el.dataset;
    const id = linkId(a, b);
    ctx.shop.put('links', { id, a, b, same: true });
    ctx.toast('Joined: their prices are compared now', { undo: () => ctx.shop.del('links', id) });
  },
  'pr-diff'(el, ctx) {
    const { a, b } = el.dataset;
    const id = linkId(a, b);
    ctx.shop.put('links', { id, a, b, same: false });
    ctx.toast('Kept apart', { undo: () => ctx.shop.del('links', id) });
  },
  'pr-alias-del'(el, ctx) {
    const g = insights(ctx).idx.byKey.get(el.dataset.key);
    if (!g) return;
    // Every saved copy of this name for this product (also ones saved by an older version of the app).
    const gone = ctx.shop.all('aliases').filter((a) => g.norms.has(a.norm) && normName(a.name) === el.dataset.norm);
    if (!gone.length) return;
    ctx.shop.batch(() => gone.forEach((a) => ctx.shop.del('aliases', a.id)));
    ctx.toast(`Removed “${gone[0].name}”`, { undo: () => ctx.shop.batch(() => gone.forEach((a) => ctx.shop.put('aliases', a))) });
  },
  'pr-link'(el, ctx) { const g = insights(ctx).idx.byKey.get(el.dataset.key); if (g) pickProduct(ctx, g); },
  'pr-split'(el, ctx) {
    const g = insights(ctx).idx.byKey.get(el.dataset.key);
    if (!g || !confirm(`Treat the ${g.norms.size} names of “${g.name}” as different products again?`)) return;
    const joined = ctx.shop.all('links').filter((l) => l.same && g.norms.has(l.a) && g.norms.has(l.b));
    ctx.shop.batch(() => joined.forEach((l) => ctx.shop.put('links', { ...l, same: false })));
    ctx.toast('Separated', { undo: () => ctx.shop.batch(() => joined.forEach((l) => ctx.shop.put('links', { ...l, same: true }))) });
  },
};
