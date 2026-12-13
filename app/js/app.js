import { Store } from './store.js';
import { ReceiptStore } from './receipts-store.js';
import { ShopStore } from './shop-store.js';
import { monthKey, addMonths, monthLabelShort, setCurrency, esc } from './util.js';
import { openTxSheet, toast } from './ui.js';
import * as home from './views/home.js';
import * as current from './views/current.js';
import * as add from './views/add.js';
import * as stats from './views/stats.js';
import * as history from './views/history.js';
import * as shop from './views/shop.js';
import * as settings from './views/settings.js';
import * as welcome from './views/welcome.js';
import { personIndex } from './ui.js';
import { rememberTyping, restoreTyping } from './keep-typing.js';

const views = { home, current, add, stats, history, shop, settings, welcome };
// Screens that follow the person selector (All / one person).
const PERSON_TABS = new Set(['home', 'current', 'stats']);
let personMenuOpen = false;
const TITLES = { home: 'Overview', current: 'This month', add: 'Add', stats: 'Stats', history: 'History', shop: 'Shopping', settings: 'Settings' };

const state = { month: monthKey(), tab: 'home', query: '', person: 'all' };
try { state.person = localStorage.getItem('budget.person') || 'all'; } catch { /* ignore */ }
try { const m = sessionStorage.getItem('budget.month'); if (/^\d{4}-\d{2}$/.test(m)) state.month = m; } catch { /* ignore */ }

const store = new Store();
const receipts = new ReceiptStore(store);
const shopData = new ShopStore(store);   // shopping list, meal plan, recipes… (Shop page)
const root = document.getElementById('view');

const ctx = {
  store,
  receipts,
  shop: shopData,
  state,
  toast,
  render: () => render(),
  go: (tab) => { location.hash = `#/${tab}`; },
  setMonth(m) {
    state.month = m;
    try { sessionStorage.setItem('budget.month', m); } catch { /* ignore */ }
    render();
  },
  openTx: (tx, defaults) => openTxSheet(ctx, tx, defaults),
  /** Connect this device to a shared Google Sheet (after asking for confirmation when data would be replaced). */
  async connectTo(url, key, { confirmFirst = true } = {}) {
    if (store.connected && store.syncConfig()?.url === url) { toast('Already connected'); return true; }
    if (confirmFirst && store.tx.length && !confirm('Connect this device to the shared Google Sheet?\n\nThe budget on this device will be replaced by the data from the sheet.')) return false;
    toast('Connecting…');
    try {
      const n = await store.connect(url, key);
      toast(`Connected · ${n} transactions loaded`);
      return true;
    } catch (e) {
      alert(`Could not connect: ${e.message}`);
      return false;
    }
  },
};

// Actions available on every screen.
const shared = {
  async 'toggle-paid'(el) {
    const t = store.get(el.dataset.id);
    if (!t) return;
    const was = t.paid;
    await store.update(t.id, { paid: !was });
    toast(was ? `“${t.description}” back to “to pay”` : `“${t.description}” paid`, { undo: () => store.update(t.id, { paid: was }) });
  },
  async swap(el) {
    const t = store.get(el.dataset.id);
    const ppl = store.settings.people;
    if (!t || ppl.length < 2) return;
    const next = ppl[(ppl.indexOf(t.payer) + 1) % ppl.length];
    await store.update(t.id, { payer: next });
    toast(`${t.description}: now paid by ${next}`);
  },
  edit(el) { const t = store.get(el.dataset.id); if (t) ctx.openTx(t); },
  'new-expense'() { ctx.openTx(null, { type: 'expense' }); },
  'new-income'() { ctx.openTx(null, { type: 'income' }); },
  'month-prev'() { ctx.setMonth(addMonths(state.month, -1)); },
  'month-next'() { ctx.setMonth(addMonths(state.month, 1)); },
  'month-today'() { ctx.setMonth(monthKey()); },
  'pick-month'(el) { ctx.setMonth(el.dataset.month); },
  'set-person'(el) {
    state.person = el.dataset.value;
    personMenuOpen = false;
    try { localStorage.setItem('budget.person', state.person); } catch { /* ignore */ }
    render();
  },
  'toggle-person-menu'() { personMenuOpen = !personMenuOpen; render(); },
  'shop-section'(el) {
    personMenuOpen = false;
    const target = `#/shop?s=${el.dataset.value}`;
    if (location.hash === target) render(); else location.hash = target;
  },
  async 'sync-now'() {
    if (!store.connected) { ctx.go('settings'); return; }
    try { await store.pull(); toast('Up to date with the Google Sheet'); } catch (e) { toast(`Sync failed: ${e.message}`); }
  },
};

/* ---------- sync status + invite links ---------- */
const SYNC_TEXT = {
  synced: '✓ Synced', syncing: '↻ Syncing…', pending: '↑ Saving…', offline: '⏸ Offline', error: '⚠ Sync error',
};
function renderSync() {
  const b = document.getElementById('syncBtn');
  const st = store.sync.state;
  b.hidden = st === 'local';
  b.dataset.state = st;
  const n = store.pending.length;
  b.textContent = SYNC_TEXT[st] + ((st === 'offline' || st === 'error') && n ? ` · ${n} waiting` : '');
  b.title = store.sync.error || 'Tap to sync now';
}
// Background updates (sync) must never wipe a field the person is typing in: wait until they leave it,
// and then keep what they typed (render with keepTyping).
let renderPending = false;
const isEditing = () => {
  const a = document.activeElement;
  if (!a || !root.contains(a)) return false;
  return a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || (a.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'file'].includes(a.type));
};
function renderBackground() {
  if (isEditing()) { renderPending = true; return; }
  render({ keepTyping: true });
}
// Leaving a box by tapping something (a search result, a button) must not redraw the page under the finger,
// or that tap is lost: wait until the finger or mouse is lifted and the tap has done its job.
let pointerDown = false;
const renderLater = () => setTimeout(() => {
  if (renderPending && !isEditing() && !pointerDown) { renderPending = false; render({ keepTyping: true }); }
}, 150);
document.addEventListener('pointerdown', () => { pointerDown = true; }, true);
const pointerEnd = () => { pointerDown = false; renderLater(); };
document.addEventListener('pointerup', pointerEnd, true);
document.addEventListener('pointercancel', pointerEnd, true);
document.addEventListener('focusout', renderLater);
let wasConnected = false;
store.onSync(() => {
  renderSync();
  if (store.connected && !wasConnected) { receipts.sync(); shopData.sync(); }   // just connected: what was saved here goes up, the sheet's comes down
  if (!store.connected && wasConnected) {
    receipts.setStatus({ state: 'idle', error: '', supported: true });
    shopData.setStatus({ state: 'idle', error: '', supported: true });
  }
  wasConnected = store.connected;
  if (state.tab === 'settings' && store.connected) renderBackground();
});

async function handleInvite(query) {
  const p = new URLSearchParams(query);
  window.history.replaceState(null, '', '#/settings'); // don't keep the secret in the address bar
  const url = p.get('u'), key = p.get('k');
  if (!url || !key) return;
  await ctx.connectTo(url, key);
}

function route() {
  const [tab, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  if (tab === 'connect') { handleInvite(query).then(route); return; }
  state.tab = views[tab] ? tab : 'home';
  state.query = query;
  views[state.tab].enter?.(ctx);
  render();
  window.scrollTo(0, 0);
}

// On the Shop page the same place switches between its sections.
function renderSectionControl(box) {
  const cur = shop.current(ctx);
  const inMenu = shop.menuSection(ctx);
  const sec = shop.SECTIONS.find((x) => x.id === inMenu);
  const counts = personMenuOpen ? shop.badges(ctx) : shop.ownBadges(ctx);
  const menuOpen = !shop.BUTTONS.some((x) => x.id === cur);
  box.hidden = false;
  box.className = 'person-wrap section-wrap';
  box.setAttribute('role', 'navigation');
  box.setAttribute('aria-label', 'Shop sections');
  box.innerHTML = `<button type="button" class="person-btn${menuOpen ? '' : ' dim'}" data-action="toggle-person-menu" aria-haspopup="true" aria-expanded="${personMenuOpen}">
      <span class="sec-ico" aria-hidden="true">${sec.icon}</span><b>${sec.label}</b><span class="chev" aria-hidden="true">▾</span></button>
    ${shop.BUTTONS.map((x) => `<button type="button" class="person-btn sec-own${x.id === cur ? ' on' : ''}" data-action="shop-section" data-value="${x.id}"${x.id === cur ? ' aria-current="page"' : ''}>
      <span class="sec-ico" aria-hidden="true">${x.icon}</span><b>${x.label}</b>${counts[x.id] ? `<span class="badge">${counts[x.id]}</span>` : ''}</button>`).join('')}
    ${personMenuOpen ? `<ul class="menu">${shop.MENU.map((x) =>
      `<li><button type="button" class="menu-item${x.id === cur ? ' on' : ''}" data-action="shop-section" data-value="${x.id}"${x.id === cur ? ' aria-current="page"' : ''}>
        <span class="sec-ico" aria-hidden="true">${x.icon}</span><span>${x.label}</span>${counts[x.id] ? `<span class="badge">${counts[x.id]}</span>` : ''}${x.id === cur ? '<span class="tick" aria-hidden="true">✓</span>' : ''}</button></li>`).join('')}</ul>` : ''}`;
}

function renderPersonControl(people, tab) {
  const box = document.getElementById('personSeg');
  if (tab === 'shop') { renderSectionControl(box); return; }
  box.setAttribute('role', 'tablist');
  box.setAttribute('aria-label', 'Whose budget');
  const show = people.length > 1 && PERSON_TABS.has(tab);
  box.hidden = !show;
  if (!show) { personMenuOpen = false; return; }
  const all = state.person === 'all';
  if (people.length === 2) {
    box.className = 'seg compact';
    box.innerHTML = ['all', ...people].map((v) => `<button type="button" role="tab" class="seg-btn${v === state.person ? ' on' : ''}" aria-selected="${v === state.person}" data-action="set-person" data-value="${esc(v)}">${v === 'all' ? 'All' : esc(v)}</button>`).join('');
    return;
  }
  // Three or more people: one button showing the current choice; tapping it opens a small menu.
  const dot = (name) => (name === 'all' ? '<span class="avatar xs all">∗</span>' : `<span class="avatar xs p${personIndex(store, name)}">${esc(name[0] || '?')}</span>`);
  box.className = 'person-wrap';
  box.innerHTML = `<button type="button" class="person-btn" data-action="toggle-person-menu" aria-haspopup="listbox" aria-expanded="${personMenuOpen}">
      ${dot(state.person)}<b>${all ? 'All' : esc(state.person)}</b><span class="chev" aria-hidden="true">▾</span></button>
    ${personMenuOpen ? `<ul class="menu" role="listbox" aria-label="Whose budget">${['all', ...people].map((v) =>
      `<li><button type="button" role="option" class="menu-item${v === state.person ? ' on' : ''}" aria-selected="${v === state.person}" data-action="set-person" data-value="${esc(v)}">${dot(v)}<span>${v === 'all' ? 'All' : esc(v)}</span>${v === state.person ? '<span class="tick" aria-hidden="true">✓</span>' : ''}</button></li>`).join('')}</ul>` : ''}`;
}

let lastScreen = '';
/** keepTyping: a background refresh of the same screen keeps the text in its boxes (searches, names…). */
function render({ keepTyping = false } = {}) {
  setCurrency(store.settings.currency);
  const label = document.getElementById('monthLabel');
  label.textContent = monthLabelShort(state.month);
  label.setAttribute('aria-label', `${new Date(state.month + '-01T12:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}${state.month === monthKey() ? '' : ', tap to return to today'}`);
  const people = store.settings.people;
  if (state.person !== 'all' && !people.includes(state.person)) state.person = 'all';
  const tab = !store.settings.configured && state.tab !== 'settings' ? 'welcome' : state.tab;
  renderPersonControl(people, tab);
  label.classList.toggle('is-now', state.month === monthKey());
  document.getElementById('pageTitle').textContent = tab === 'welcome' ? 'Welcome' : TITLES[tab];
  document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('on', a.dataset.tab === tab));
  document.body.dataset.tab = tab;
  document.body.dataset.section = tab === 'shop' ? shop.current(ctx) : '';
  const v = views[tab];
  const y = window.scrollY;
  document.documentElement.style.setProperty('--hdr', document.querySelector('.topbar').offsetHeight + 'px');
  const screen = `${tab}?${state.query}`;
  const typed = keepTyping && screen === lastScreen ? rememberTyping(root) : null;
  lastScreen = screen;
  renderPending = false;   // this draw includes every update so far
  root.innerHTML = v.render(ctx);
  v.mount?.(root, ctx);
  restoreTyping(root, typed);
  window.scrollTo(0, y);
}

document.addEventListener('click', (e) => {
  if (personMenuOpen && !e.target.closest('.person-wrap')) { personMenuOpen = false; render(); }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && personMenuOpen) { personMenuOpen = false; render(); }
});

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.closest('dialog')) return;
  const name = el.dataset.action;
  const view = views[!store.settings.configured && state.tab !== 'settings' ? 'welcome' : state.tab];
  const fn = view.actions?.[name] || shared[name];
  if (!fn) return;
  e.preventDefault();
  try {
    await fn(el, ctx, e);
  } catch (err) {
    console.error(err);
    toast('Something went wrong');
  }
});

store.subscribe((info) => (info?.background ? renderBackground() : render()));
receipts.subscribe(() => { if (state.tab === 'shop') renderBackground(); });
shopData.subscribe(() => { if (state.tab === 'shop') renderBackground(); });
await store.init();
receipts.init();
shopData.init();
wasConnected = store.connected;
window.addEventListener('hashchange', route);
route();
renderSync();

// Keep both phones up to date: on start, when the app comes back to the
// foreground, when the connection returns, and every 2 minutes while open.
const autoPull = (minAgeMs) => {
  if (!store.connected || document.visibilityState !== 'visible') return;
  if (state.tab === 'shop') { receipts.sync(); shopData.sync(); }   // on the Shop page: keep it fresh
  else {
    if (receipts.waiting) receipts.flush().catch(() => {});       // saved while offline
    if (shopData.waiting) shopData.flush().catch(() => {});
  }
  if (Date.now() - store.sync.lastPull < minAgeMs) { store.flush(); return; }
  store.pull().catch(() => {});
};
autoPull(0);
document.addEventListener('visibilitychange', () => autoPull(15000));
window.addEventListener('online', () => autoPull(0));
setInterval(() => autoPull(110000), 120000);

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
