// The Shop page's own data: the shopping list, the meal plan, recipes, which product names are the same thing,
// snoozed reminders, closed alerts, the grocery budget and the inventory (what is at home and where).
// Kept on this phone first (fast, works offline) and shared through the Google Sheet (tab DB_Shop, one row per
// record). Every record carries the time of its last change ("u"): when two phones change the same thing,
// the newer change wins.

import { uid } from './util.js';

const KEY = 'budget.shop';
const PENDING_KEY = 'budget.shopPending';
export const COLLECTIONS = ['list', 'meals', 'recipes', 'links', 'aliases', 'marks', 'config', 'stock', 'homes', 'unsorted', 'paidwith'];

const readJSON = (k) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch { return null; } };
const writeJSON = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { console.warn('storage', e); return false; } };

const PLACE = { pantry: 'Pantry', fridge: 'Fridge', freezer: 'Freezer', none: 'None (not kept)' };
const SLOT = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' };
const cut = (s, n = 180) => { const t = String(s || ''); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const dayOf = (ms) => { if (!ms) return ''; const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** The readable columns of a record in the sheet. The app itself reads only the last column (the whole record) back. */
export function describe(c, r) {
  switch (c) {
    case 'list': return { name: r.name, details: [r.qty, r.note].filter(Boolean).join(' · '), date: dayOf(r.added), done: r.done ? 'Yes' : '' };
    case 'meals': return { name: r.name, details: `${SLOT[r.slot] || r.slot || ''}${r.ingredients?.length ? ` · ${cut(r.ingredients.join(', '))}` : ''}`, date: r.date || '', done: r.listed ? 'On the list' : '' };
    case 'recipes': return { name: r.name, details: cut((r.ingredients || []).join(', ')), date: dayOf(r.u), done: '' };
    case 'links': return { name: `${r.a} ${r.same ? '=' : '≠'} ${r.b}`, details: r.same ? 'Same product' : 'Different products', date: dayOf(r.u), done: '' };
    case 'aliases': return { name: r.name, details: `Your name for ${r.product || r.norm}`, date: dayOf(r.u), done: '' };
    case 'stock': return { name: r.name, details: `${PLACE[r.place] || r.place || ''} · ${r.qty > 0 ? `${r.qty}${r.size ? ` × ${r.size}` : ''}` : 'used up'}`, date: r.added || '', done: r.qty > 0 ? '' : `Used up ${r.out || ''}`.trim() };
    case 'homes': return { name: r.name || r.id, details: `Usually goes in: ${PLACE[r.place] || r.place}`, date: dayOf(r.u), done: '' };
    case 'unsorted': return { name: r.store || r.id, details: `Waiting for a place: ${cut((r.items || []).map((x) => x.name).join(', '))}`, date: r.date || '', done: '' };
    case 'paidwith': return { name: r.store || r.id, details: `Paid with: ${r.name || ''} · ${r.total ?? ''}`, date: r.date || '', done: '' };
    case 'marks': return { name: r.id, details: r.stop ? 'Reminder stopped' : r.until ? `Snoozed until ${r.until}` : 'Closed', date: dayOf(r.u), done: '' };
    default: return { name: r.id, details: cut(JSON.stringify({ ...r, id: undefined, u: undefined })), date: dayOf(r.u), done: '' };
  }
}

const keyOf = (op) => `${op.c}|${op.op === 'put' ? op.d.id : op.id}`;

/** Applies a change to a set of records, unless the records already hold a newer version. */
function apply(data, op) {
  const coll = (data[op.c] ||= {});
  if (op.op === 'put') {
    const cur = coll[op.d.id];
    if (!cur || (cur.u || 0) <= op.d.u) coll[op.d.id] = op.d;
  } else if (op.op === 'del') {
    const cur = coll[op.id];
    if (cur && (cur.u || 0) <= op.u) delete coll[op.id];
  }
}

export class ShopStore {
  /** main: the budget Store (shares its connection to the Google Sheet). flushDelay: ms to wait so quick taps go in one request (-1: only when asked). */
  constructor(main, { flushDelay = 400 } = {}) {
    this.main = main;
    this.data = {};             // collection -> id -> record
    this.rev = '';              // version of DB_Shop we last downloaded
    this.pending = [];          // changes not yet in the sheet: {op:'put', c, d, v} | {op:'del', c, id, u}
    this.status = { state: 'idle', error: '', supported: true, lastPull: 0 };
    this.listeners = new Set();
    this.ver = 0;               // goes up on every change (lets the screens reuse what they worked out)
    this.flushDelay = flushDelay;
    this.timer = null;
    this.busy = null;
    this.syncing = null;
    this.sentDuringList = null;
  }

  init() {
    const d = readJSON(KEY);
    if (d) { this.data = d.data || {}; this.rev = d.rev || ''; this.status.lastPull = d.lastPull || 0; }
    this.pending = readJSON(PENDING_KEY) || [];
    this.ver++;
  }

  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn(); }
  setStatus(patch) { this.status = { ...this.status, ...patch }; this.emit(); }
  save() {
    const ok = writeJSON(KEY, { data: this.data, rev: this.rev, lastPull: this.status.lastPull });
    writeJSON(PENDING_KEY, this.pending);
    return ok;
  }

  /* ---------- reading ---------- */
  all(c) { return Object.values(this.data[c] || {}); }
  get(c, id) { return this.data[c]?.[id] || null; }
  get connected() { return this.main.connected; }
  get waiting() { return this.pending.length; }

  /* ---------- changes ---------- */
  /** Saves a record (new or changed) and returns it as stored. */
  put(c, rec) {
    const prev = rec.id ? this.get(c, rec.id) : null;
    const d = { ...rec, id: rec.id || `${c[0]}${uid()}`, u: Math.max(Date.now(), (prev?.u || 0) + 1) };
    (this.data[c] ||= {})[d.id] = d;
    this.queue({ op: 'put', c, d, v: describe(c, d) });
    return d;
  }

  /** Changes some fields of a record. */
  patch(c, id, changes) {
    const cur = this.get(c, id);
    return cur ? this.put(c, { ...cur, ...changes }) : null;
  }

  /** Several changes at once (one screen update, one request). */
  batch(fn) {
    this.holding = (this.holding || 0) + 1;
    try { return fn(); } finally {
      if (--this.holding === 0) { this.save(); this.emit(); this.flushSoon(); }
    }
  }

  del(c, id) {
    const cur = this.get(c, id);
    if (!cur) return null;
    delete this.data[c][id];
    this.queue({ op: 'del', c, id, u: Math.max(Date.now(), (cur.u || 0) + 1) });
    return cur;
  }

  queue(op) {
    const k = keyOf(op);
    this.pending = this.pending.filter((p) => keyOf(p) !== k);   // only the latest change of a record needs sending
    this.pending.push(op);
    this.ver++;
    if (this.holding) return;
    this.save();
    this.emit();
    this.flushSoon();
  }

  flushSoon() {
    if (!this.main.remote || this.flushDelay < 0) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; this.flush().catch(() => {}); }, this.flushDelay);
  }

  /* ---------- sync ---------- */
  /** Sends the waiting changes to the sheet. */
  flush() {
    const remote = this.main.remote;
    if (!remote || !this.pending.length) return Promise.resolve();
    if (this.status.error === 'old_script') return Promise.resolve();
    if (this.busy) return this.busy;
    clearTimeout(this.timer);
    this.timer = null;
    this.busy = (async () => {
      this.setStatus({ state: 'syncing', error: '' });
      try {
        while (this.pending.length && this.main.remote) {
          const batch = this.pending.slice(0, 40);
          await remote.shopBatch(batch);
          this.pending = this.pending.filter((p) => !batch.includes(p));   // newer changes made meanwhile stay
          if (this.sentDuringList) this.sentDuringList.push(...batch);
          this.save();
        }
        this.setStatus({ state: 'idle', error: '', supported: true });
      } catch (e) {
        this.fail(e);
        throw e;
      } finally {
        this.busy = null;
      }
    })();
    this.busy.catch(() => {});
    return this.busy;
  }

  fail(e) {
    if (e.code === 'unknown_action') this.setStatus({ state: 'error', supported: false, error: 'old_script' });
    else this.setStatus({ state: e.code === 'offline' ? 'offline' : 'error', error: e.message });
  }

  /** Sends waiting changes, then downloads the sheet's records if they changed since last time. */
  sync() {
    const remote = this.main.remote;
    if (!remote) return Promise.resolve();
    if (this.syncing) return this.syncing;
    if (this.status.error === 'old_script') this.status = { ...this.status, supported: true, error: '' };   // maybe updated since
    this.syncing = (async () => {
      try {
        await this.flush();
        this.setStatus({ state: 'syncing' });
        this.sentDuringList = [];
        const r = await remote.shopList(this.rev);
        const sent = this.sentDuringList;
        this.sentDuringList = null;
        if (!r.unchanged) {
          const data = {};
          for (const row of r.rows || []) if (row && row.c && row.d && row.d.id) (data[row.c] ||= {})[row.d.id] = row.d;
          for (const op of [...sent, ...this.pending]) apply(data, op);   // changes the download may not include yet
          this.data = data;
          this.rev = r.rev || '';
          this.ver++;
        }
        this.status.lastPull = Date.now();
        this.save();
        this.setStatus({ state: 'idle', error: '', supported: true });
      } catch (e) {
        this.sentDuringList = null;
        this.fail(e);
      } finally {
        this.syncing = null;
      }
    })();
    return this.syncing;
  }
}
