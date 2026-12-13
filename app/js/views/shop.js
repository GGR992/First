// The Shop page. Seven sections, chosen with the menu at the top left (where the other pages choose the person):
// shopping list, receipts, meal planner, restock reminders, grocery budget and prices. The inventory (pantry, fridge, freezer) has its own
// button next to the menu, so it opens in one tap.
import * as receipts from './shop-receipts.js';
import * as list from './shop-list.js';
import * as inventory from './shop-inventory.js';
import * as meals from './shop-meals.js';
import * as restock from './shop-restock.js';
import * as budget from './shop-budget.js';
import * as prices from './shop-prices.js';
import { copyText, loadTemplate, scriptWithSecret } from '../script.js';
import { insights, needsUpdate, updateNotice, toBuy } from './shop-common.js';

export const SECTIONS = [
  { id: 'list', icon: '🛒', label: 'Shopping list', view: list },
  { id: 'inventory', icon: '📦', label: 'Inventory', view: inventory, own: true },   // its own button next to the menu (one tap)
  { id: 'receipts', icon: '🧾', label: 'Receipts', view: receipts },
  { id: 'meals', icon: '🍽️', label: 'Meal planner', view: meals },
  { id: 'restock', icon: '🔔', label: 'Restock reminders', view: restock },
  { id: 'budget', icon: '💰', label: 'Grocery budget', view: budget },
  { id: 'prices', icon: '🏷️', label: 'Prices', view: prices },
];
const BY_ID = new Map(SECTIONS.map((s) => [s.id, s]));
const KEY = 'budget.shopSection';
const MENU_KEY = 'budget.shopMenuSection';
let last = 'list';
let lastInMenu = 'list';   // the menu shows this while a section with its own button (Inventory) is open
try { const v = localStorage.getItem(KEY); if (BY_ID.has(v)) last = v; } catch { /* ignore */ }
try { const v = localStorage.getItem(MENU_KEY); if (BY_ID.has(v) && !BY_ID.get(v).own) lastInMenu = v; } catch { /* ignore */ }

/** The sections listed in the menu (the others have their own button). */
export const MENU = SECTIONS.filter((s) => !s.own);
export const BUTTONS = SECTIONS.filter((s) => s.own);
/** The section named on the menu button: the open one, or the menu section used last. */
export const menuSection = (ctx) => { const id = current(ctx); return BY_ID.get(id).own ? lastInMenu : id; };

const params = (ctx) => new URLSearchParams(ctx.state.query);

/** The section shown now: from the address (#/shop?s=meals), otherwise the one used last. */
export function current(ctx) {
  const p = params(ctx);
  if (p.get('r')) return 'receipts';
  if (p.get('p')) return 'prices';
  const s = p.get('s');
  return BY_ID.has(s) ? s : last;
}

/** The count on the Inventory button (cheap: shown all the time). */
export const ownBadges = (ctx) => ({ inventory: inventory.badge(ctx) });

/** Small counts next to the sections in the menu. */
export function badges(ctx) {
  const ins = insights(ctx);
  return { list: toBuy(ctx).length, inventory: inventory.badge(ctx), restock: ins.restock.due.length, prices: ins.alerts.length };
}

export function enter(ctx) {
  const id = current(ctx);
  if (id !== last) { last = id; try { localStorage.setItem(KEY, id); } catch { /* ignore */ } }
  if (!BY_ID.get(id).own && id !== lastInMenu) { lastInMenu = id; try { localStorage.setItem(MENU_KEY, id); } catch { /* ignore */ } }
  // Not on every visit: only when something may have changed.
  const stale = (s) => s.waiting || Date.now() - s.status.lastPull > 20000;
  if (stale(ctx.receipts)) ctx.receipts.sync();
  if (stale(ctx.shop)) ctx.shop.sync();
  BY_ID.get(id).view.enter?.(ctx, params(ctx));
}

export function render(ctx) {
  const sec = BY_ID.get(current(ctx));
  const notice = needsUpdate(ctx) && !(sec.id === 'receipts' && receipts.busy()) ? updateNotice() : '';
  return `<div class="stack shop-page" data-section="${sec.id}">${notice}${sec.view.render(ctx, params(ctx))}</div>`;
}

export function mount(root, ctx) {
  BY_ID.get(current(ctx)).view.mount?.(root, ctx, params(ctx));
  if (needsUpdate(ctx)) loadTemplate();   // ready before “Copy new script” is tapped
}

const common = {
  async 'copy-new-script'(el, ctx) {
    const cfg = ctx.store.syncConfig();
    const code = cfg ? await scriptWithSecret(cfg.key) : '';
    if (!code) { ctx.toast('Could not load the script. Check your connection.'); return; }
    ctx.toast(await copyText(code) ? 'Script copied — paste it in Apps Script' : 'Could not copy. Open Settings → Copy script instead.');
  },
  async 'retry-sync'(el, ctx) {
    await Promise.all([ctx.receipts.sync(), ctx.shop.sync()]);
    ctx.toast(needsUpdate(ctx) ? 'The script still needs the new version' : 'Synced with the Google Sheet');
  },
};

const seen = new Set();
for (const s of SECTIONS) for (const k of Object.keys(s.view.actions || {})) { if (seen.has(k)) console.warn('Shop: action name used twice:', k); seen.add(k); }
export const actions = Object.assign({}, ...SECTIONS.map((s) => s.view.actions || {}), common);
