// Shop › Restock reminders: things you buy regularly, and when they are probably running out.
// Worked out from the receipts: how often something is bought and how much (2 packs last twice as long as 1).
import { esc, fmtDate } from '../util.js';
import { emptyState } from '../ui.js';
import { addDays } from '../shop/insights.js';
import { insights, onList, addToList, plural, undoAdds, listSnapshot } from './shop-common.js';

const ago = (n) => (n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`);
function dueText(e) {
  if (e.snoozed) return `Snoozed until ${fmtDate(e.until)}`;
  if (e.over > 1) return `Probably ran out ${e.over} days ago`;
  if (e.over === 1) return 'Probably ran out yesterday';
  if (e.over === 0) return 'Probably running out today';
  if (e.over === -1) return 'Probably runs out tomorrow';
  return `Probably runs out in ${-e.over} days`;
}

function row(ctx, e, ins, { snooze = true } = {}) {
  const g = e.product;
  const listed = onList(ctx, g, ins.idx);
  return `<li class="rs-item">
    <div class="rs-main">
      <span class="rs-name">${esc(g.name)}</span>
      <small>Lasts about ${plural(e.lasts, 'day')} · last bought ${fmtDate(e.last)} (${ago(e.since)})</small>
      <small class="${e.over >= 0 && !e.snoozed ? 'warn-text' : ''}">${dueText(e)}</small>
    </div>
    <div class="rs-actions">
      ${listed ? '<span class="tag good">✓ On the list</span>' : `<button type="button" class="btn sm" data-action="rs-list" data-key="${esc(g.key)}">＋ List</button>`}
      ${snooze && !e.snoozed ? `<button type="button" class="btn ghost sm" data-action="rs-snooze" data-key="${esc(g.key)}">Snooze 3 days</button>` : ''}
      <button type="button" class="btn ghost sm" data-action="rs-stop" data-key="${esc(g.key)}">Stop</button>
    </div>
  </li>`;
}

const tracked = (e) => `<li class="rs-line"><span>${esc(e.product.name)}</span><small>${e.atHome ? `${e.atHome} at home · waits until used up` : e.snoozed ? `snoozed until ${fmtDate(e.until)}` : `every ~${plural(e.every, 'day')} · next ${fmtDate(e.dueDate)}`}</small></li>`;

export function render(ctx) {
  const ins = insights(ctx);
  const { due, soon, later, learning, stopped } = ins.restock;
  const any = due.length + soon.length + later.length + stopped.length;
  const how = '<p class="hint">Reminders appear by themselves once something has been bought on 3 different days. They learn how long a purchase lasts from how often and how much you buy.</p>';
  if (!any) {
    return `<section class="stack">${emptyState('No reminders yet', `Save receipts for a few weeks and the things you buy regularly show up here before they run out.${learning.length ? ` Learning so far: ${learning.slice(0, 6).map((e) => esc(e.product.name)).join(', ')}.` : ''}`, ctx.receipts.receipts.length ? '' : '<a class="btn" href="#/shop?s=receipts">Add a receipt</a>', '🔔')}${how}</section>`;
  }
  return `<section class="stack">
    ${due.length ? `<div class="card flush"><div class="card-head pad"><h2>Time to buy again <span class="count">${due.length}</span></h2>
      ${due.filter((e) => !onList(ctx, e.product, ins.idx)).length > 1 ? '<button type="button" class="btn sm" data-action="rs-list-all">＋ All</button>' : ''}</div>
      <ul class="rs-list">${due.map((e) => row(ctx, e, ins)).join('')}</ul></div>`
    : '<div class="callout good slim">✓ Nothing is due right now.</div>'}
    ${soon.length ? `<div class="card flush"><div class="card-head pad"><h2>Coming up <span class="count">${soon.length}</span></h2></div>
      <ul class="rs-list">${soon.map((e) => row(ctx, e, ins, { snooze: false })).join('')}</ul></div>` : ''}
    ${later.length || learning.length || stopped.length ? `<details class="card rs-more"><summary>All tracked (${later.length + due.length + soon.length})${stopped.length ? ` · ${stopped.length} stopped` : ''}</summary>
      ${later.length ? `<ul class="rs-lines">${later.map(tracked).join('')}</ul>` : ''}
      ${learning.length ? `<p class="hint left">Learning (bought twice so far): ${learning.slice(0, 12).map((e) => esc(e.product.name)).join(', ')}.</p>` : ''}
      ${stopped.length ? `<h3 class="rs-sub">Not reminded</h3><ul class="rs-lines">${stopped.map((e) => `<li class="rs-line"><span>${esc(e.product.name)}</span>
        <button type="button" class="btn ghost sm" data-action="rs-resume" data-key="${esc(e.product.key)}">Remind again</button></li>`).join('')}</ul>` : ''}
    </details>` : ''}
    ${how}
  </section>`;
}

const markId = (key) => `restock|${key}`;
function setMark(ctx, key, data, msg) {
  const id = markId(key);
  const before = ctx.shop.get('marks', id);
  ctx.shop.put('marks', { id, ...data });
  ctx.toast(msg, { undo: () => (before ? ctx.shop.put('marks', before) : ctx.shop.del('marks', id)) });
}

export const actions = {
  'rs-list'(el, ctx) {
    const g = insights(ctx).idx.byKey.get(el.dataset.key);
    if (g && addToList(ctx, { name: g.name, product: g, src: 'restock' })) ctx.toast(`Added ${g.name} to the list`);
  },
  'rs-list-all'(el, ctx) {
    const ins = insights(ctx);
    const ids = [];
    const before = listSnapshot(ctx);
    ctx.shop.batch(() => ins.restock.due.forEach((e) => {
      const it = addToList(ctx, { name: e.product.name, product: e.product, src: 'restock' });
      if (it) ids.push(it.id);
    }));
    if (ids.length) ctx.toast(`Added ${plural(ids.length, 'item')} to the list`, { undo: () => undoAdds(ctx, before, ids) });
  },
  'rs-snooze'(el, ctx) {
    const g = insights(ctx).idx.byKey.get(el.dataset.key);
    setMark(ctx, el.dataset.key, { until: addDays(insights(ctx).today, 3) }, `${g?.name || 'Reminder'}: snoozed for 3 days`);
  },
  'rs-stop'(el, ctx) {
    const g = insights(ctx).idx.byKey.get(el.dataset.key);
    setMark(ctx, el.dataset.key, { stop: true }, `No more reminders for ${g?.name || 'this'}`);
  },
  'rs-resume'(el, ctx) {
    const id = markId(el.dataset.key);
    const before = ctx.shop.del('marks', id);
    if (before) ctx.toast('Reminders back on', { undo: () => ctx.shop.put('marks', before) });
  },
};
