// Shop › Grocery budget: a monthly amount for groceries, how much is left per day and per week,
// where the money goes (shops, biggest items), and whether the shopping list fits.
import { esc, money, monthLabel, round2, parseAmount, fmtDate } from '../util.js';
import { statStrip, emptyState, deltaBadge } from '../ui.js';
import { hbars } from '../charts.js';
import { estimateList } from '../shop/insights.js';
import { insights, rm, plural, budgetFor, budgetConfig, openSheet, toBuy } from './shop-common.js';

const SOURCES = [
  { id: 'max', label: 'Receipts or budget expenses, whichever is higher', short: 'the higher of receipts and expenses' },
  { id: 'receipts', label: 'Saved receipts only', short: 'saved receipts' },
  { id: 'expenses', label: 'Budget expenses in the category only', short: 'budget expenses' },
];
const rangeText = (w) => (w.from === w.to ? fmtDate(w.from) : `${fmtDate(w.from)} – ${fmtDate(w.to)}`);

/** One bar per week: what was spent, with a mark at that week's share of the monthly budget. */
function weekRows(sum) {
  const what = sum.used === 'receipts' ? 'receipt' : 'expense';
  const top = Math.max(...sum.weeks.map((w) => Math.max(w.spent, w.allowance)), 1);
  return `<ul class="wk-list">${sum.weeks.map((w) => {
    const over = w.allowance && w.spent > w.allowance;
    const label = `${rangeText(w)}: spent ${money(w.spent, { decimals: 2 })}${w.allowance ? ` of ${money(w.allowance, { decimals: 2 })}` : ''}`;
    return `<li class="wk${w.current ? ' now' : ''}" aria-label="${esc(label)}">
      <div class="hbar-top"><span>${rangeText(w)}${w.current ? ' <span class="count">This week</span>' : ''}</span>
        <span class="hbar-val">${money(w.spent, { decimals: 0 })}${w.allowance ? ` <small>of ${money(w.allowance, { decimals: 0 })}</small>` : ''}</span></div>
      <div class="wk-track">
        <div class="wk-fill${over ? ' over' : ''}" style="width:${(w.spent / top) * 100}%"></div>
        ${w.allowance ? `<i class="wk-mark" style="left:${(w.allowance / top) * 100}%" aria-hidden="true"></i>` : ''}
      </div>
      ${w.count ? `<div class="hbar-extra muted">From ${plural(w.count, what)}${over ? ` · <span class="warn-text">⚠ ${money(w.spent - w.allowance, { decimals: 0 })} over this week’s share</span>` : ''}</div>` : ''}
    </li>`;
  }).join('')}</ul>`;
}

function hero(sum, cfg, month) {
  const ratio = cfg.monthly ? sum.spent / cfg.monthly : 0;
  const left = sum.remaining;
  let sub;
  if (sum.state === 'current') sub = left > 0 ? `${rm(sum.perDay)} a day for the ${plural(sum.daysLeft, 'day')} left (today included)` : `${rm(-left)} over the budget`;
  else if (sum.state === 'past') sub = left >= 0 ? `${rm(left)} under the budget` : `${rm(-left)} over the budget`;
  else sub = `${rm(cfg.monthly / sum.dim)} a day`;
  return `<div class="card hero">
    <div class="hero-label">${sum.state === 'past' ? 'Left at the end of' : 'Left for groceries in'} ${esc(monthLabel(month))}</div>
    <div class="hero-value ${left < 0 ? 'neg' : ''}">${money(left, { decimals: 2 })}</div>
    <div class="progress" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(ratio * 100)}" aria-label="Spent ${Math.round(ratio * 100)}% of the grocery budget"><div style="width:${Math.min(ratio, 1) * 100}%"></div></div>
    <div class="hero-sub">Spent ${money(sum.spent, { decimals: 2 })} of ${money(cfg.monthly)} · ${sub}</div>
  </div>`;
}

function listFit(ctx, sum) {
  if (sum.state !== 'current' || !sum.thisWeek) return '';
  const open = toBuy(ctx);
  if (!open.length) return '';
  const ins = insights(ctx);
  const est = estimateList(open, ins.idx, ins.today);
  if (!est.priced) return '';
  const left = round2(sum.thisWeek.allowance - sum.thisWeek.spent);
  const fits = left >= est.total;
  return `<a class="card list-fit" href="#/shop?s=list">
    <div><b>Shopping list: about ${rm(est.total)}</b><small>${est.priced} of ${plural(open.length, 'item')} priced</small></div>
    <span class="${fits ? 'good-text' : 'warn-text'}">${left <= 0 ? `⚠ ${money(sum.thisWeek.spent, { decimals: 0 })} already spent this week` : fits ? `✓ fits (${money(left, { decimals: 0 })} left)` : `⚠ ${money(est.total - left, { decimals: 0 })} more than this week’s share`}</span>
  </a>`;
}

export function render(ctx) {
  const month = ctx.state.month;
  const { cfg, sum } = budgetFor(ctx, month);
  const src = SOURCES.find((s) => s.id === cfg.source) || SOURCES[0];
  const counting = `<p class="hint">Counting ${src.short}${cfg.source === 'max' ? ` (receipts ${money(sum.sumReceipts, { decimals: 0 })}, ${esc(cfg.category)} expenses ${money(sum.sumExpenses, { decimals: 0 })})` : ''}, so nothing is counted twice.
    <button type="button" class="link-btn" data-action="bd-edit">Change</button></p>`;
  const visits = sum.stores.reduce((a, s) => a + s.visits, 0);
  const tiles = [
    { label: 'Spent', value: money(sum.spent, { decimals: 0 }), sub: sum.change != null ? deltaBadge(sum.spent, sum.prev, { suffix: ' vs last month' }) : '' },
    { label: 'Shopping trips', value: String(visits), sub: visits ? `avg ${money(sum.sumReceipts / visits, { decimals: 0 })}` : 'from receipts' },
  ];
  if (sum.projection != null) tiles.push({ label: 'At this pace', value: money(sum.projection, { decimals: 0 }), sub: cfg.monthly ? (sum.over > 0 ? `⚠ ${money(sum.over, { decimals: 0 })} over` : '✓ within budget') : 'by the month’s end', tone: cfg.monthly && sum.over > 0 ? 'warn' : '' });

  if (!cfg.set) {
    return `<section class="stack">
      ${emptyState('Set a grocery budget', `Choose how much you want to spend on groceries each month. You will see what is left per day and per week, and whether the shopping list fits.${sum.spent ? ` So far in ${esc(monthLabel(month))}: <b>${money(sum.spent, { decimals: 2 })}</b>.` : ''}`, '<button type="button" class="btn primary" data-action="bd-edit">Set a budget</button>', '💰')}
      ${sum.spent ? statStrip(tiles) : ''}
      ${sum.stores.length ? `<div class="card"><div class="card-head"><h2>By shop</h2></div>${shopBars(sum)}</div>` : ''}
    </section>`;
  }
  return `<section class="stack">
    ${hero(sum, cfg, month)}
    ${statStrip(tiles)}
    ${listFit(ctx, sum)}
    <div class="card"><div class="card-head"><h2>Each week</h2></div>
      ${weekRows(sum)}
      <p class="hint left">Each bar is what you already spent that week (${sum.used === 'receipts' ? 'saved receipts' : `${esc(cfg.category)} expenses`}). The shopping list is not counted until you buy it. The mark is that week’s share of ${money(cfg.monthly)}.${sum.outside ? ` ${money(sum.outside, { decimals: 0 })} is dated outside the month.` : ''}</p></div>
    ${sum.stores.length ? `<div class="card"><div class="card-head"><h2>By shop</h2></div>${shopBars(sum)}</div>` : ''}
    ${sum.topItems.length ? `<div class="card"><div class="card-head"><h2>Biggest items</h2></div>
      <table class="table"><tbody>${sum.topItems.map((it) => `<tr><td>${esc(it.name)}</td><td class="muted">${it.times}×</td><td class="num">${rm(it.amount)}</td></tr>`).join('')}</tbody></table></div>` : ''}
    ${counting}
  </section>`;
}

function shopBars(sum) {
  return hbars(sum.stores.map((s) => ({ label: s.store, value: s.total, color: 'var(--accent)',
    extra: `${plural(s.visits, 'trip')} · avg basket ${money(s.avg, { decimals: 0 })}` })));
}

function openBudget(ctx) {
  const cfg = budgetConfig(ctx);
  const cats = ctx.store.categoriesFor('expense');
  openSheet({
    title: 'Grocery budget',
    body: `<label class="field"><span>Each month</span><input name="monthly" inputmode="decimal" value="${cfg.monthly || ''}" placeholder="e.g. 2000" autocomplete="off"></label>
      <label class="field"><span>Category in your budget</span><select name="category">${cats.map((c) => `<option ${c === cfg.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
      <label class="field"><span>What counts as spent</span><select name="source">${SOURCES.map((s) => `<option value="${s.id}" ${s.id === cfg.source ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}</select></label>
      <p class="hint left">Receipts are the ones saved in the Shop page. Expenses are those in the chosen category of your budget. “Whichever is higher” avoids counting a receipt twice when you also added it as an expense.</p>`,
    del: cfg.set ? 'Remove budget' : '',
    focus: cfg.set ? '' : 'monthly',
    onSubmit(f, showError) {
      const monthly = parseAmount(f.monthly.value);
      if (Number.isNaN(monthly) || monthly <= 0) { showError('Type the amount for one month'); return false; }
      ctx.shop.put('config', { id: 'budget', monthly: round2(monthly), category: f.category.value, source: f.source.value });
      ctx.toast('Grocery budget saved');
      return true;
    },
    onDelete() {
      const before = ctx.shop.get('config', 'budget');
      ctx.shop.put('config', { ...before, id: 'budget', monthly: 0 });
      ctx.toast('Grocery budget removed', { undo: () => ctx.shop.put('config', before) });
      return true;
    },
  });
}

export const actions = {
  'bd-edit'(el, ctx) { openBudget(ctx); },
};

