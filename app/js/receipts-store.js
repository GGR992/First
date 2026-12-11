// Saved receipts and their items.
// Like the budget data, they are kept on this phone first (fast, works offline) and sent to the shared
// Google Sheet in the background: tabs DB_Receipts (one row per receipt) and DB_ReceiptItems (one row per item).
// Changes wait in a queue until the sheet can be reached, so nothing is lost.

import { uid, round2 } from './util.js';

const KEY = 'budget.receipts';
const PENDING_KEY = 'budget.receiptsPending';

const readJSON = (k) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch { return null; } };
const writeJSON = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { console.warn('storage', e); return false; } };

// Items are kept as short arrays (compact in storage and on the wire).
const FIELDS = ['rid', 'line', 'name', 'norm', 'qty', 'unit', 'unitPrice', 'amount', 'discount', 'net', 'vat', 'section', 'code'];
export const itemFromRow = (a) => Object.fromEntries(FIELDS.map((k, i) => [k, a[i]]));
const rowFromItem = (rid, line, it) => [rid, line, it.name || '', it.norm || '', it.qty ?? 1, it.unit || 'buc', it.unitPrice ?? null,
  round2(it.amount), round2(it.discount || 0), round2(it.net ?? (it.amount - (it.discount || 0))), it.vat ?? '', it.section || '', it.code || ''];

export class ReceiptStore {
  /** main: the budget Store (shares its connection to the Google Sheet) */
  constructor(main) {
    this.main = main;
    this.receipts = [];
    this.items = [];            // rows (see FIELDS)
    this.rev = '';              // version of the sheet's receipts we last downloaded
    this.pending = [];          // queued changes: {op:'add', receipt, items} | {op:'remove', id}
    this.status = { state: 'idle', error: '', supported: true, lastPull: 0 };
    this.listeners = new Set();
    this.busy = null;
    this.ver = 0;               // goes up on every change (lets the Shop page reuse what it worked out)
  }

  init() {
    const d = readJSON(KEY);
    if (d) { this.receipts = d.receipts || []; this.items = d.items || []; this.rev = d.rev || ''; this.status.lastPull = d.lastPull || 0; }
    this.pending = readJSON(PENDING_KEY) || [];
    this.index();
  }

  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn(); }
  setStatus(patch) { this.status = { ...this.status, ...patch }; this.emit(); }

  index() {
    this.ver++;
    this.byReceipt = new Map();
    for (const r of this.items) {
      if (!this.byReceipt.has(r[0])) this.byReceipt.set(r[0], []);
      this.byReceipt.get(r[0]).push(r);
    }
    for (const rows of this.byReceipt.values()) rows.sort((a, b) => a[1] - b[1]);
  }

  save() {
    const ok = writeJSON(KEY, { receipts: this.receipts, items: this.items, rev: this.rev, lastPull: this.status.lastPull });
    writeJSON(PENDING_KEY, this.pending);
    return ok;
  }

  /* ---------- reading ---------- */
  list() {
    return this.receipts.slice().sort((a, b) =>
      b.date.localeCompare(a.date) || (b.time || '').localeCompare(a.time || '') || (b.addedAt || 0) - (a.addedAt || 0));
  }
  get(id) { return this.receipts.find((r) => r.id === id) || null; }
  itemsOf(id) { return (this.byReceipt.get(id) || []).map(itemFromRow); }
  get connected() { return this.main.connected; }
  get waiting() { return this.pending.length; }

  /** A saved receipt that looks like the same paper (same shop and day, same total, same time when known). */
  findDuplicate({ store, date, time, total }) {
    const s = String(store || '').trim().toLowerCase();
    return this.receipts.find((r) => r.store.trim().toLowerCase() === s && r.date === date
      && Math.abs((r.total || 0) - (total || 0)) < 0.01 && (!time || !r.time || r.time === time)) || null;
  }

  /** Names of items already bought at a shop, to keep names consistent between receipts. */
  knownNames(store) {
    const s = String(store || '').trim().toLowerCase();
    const ids = new Set(this.receipts.filter((r) => r.store.trim().toLowerCase() === s).map((r) => r.id));
    const names = new Map();
    for (const row of this.items) if (ids.has(row[0]) && row[3] && !names.has(row[3])) names.set(row[3], row[2]);
    return names;
  }

  /* ---------- changes ---------- */
  /** receipt: {date,time,store,branch,total,adjust,note,payment,receiptNo,check,source}; items: [{name,norm,qty,unit,unitPrice,amount,discount,net,vat,section,code}] */
  add(receipt, items) {
    const rc = { ...receipt, id: `rc_${uid()}`, count: items.length, addedAt: Date.now() };
    const rows = items.map((it, i) => rowFromItem(rc.id, i + 1, it));
    this.receipts.push(rc);
    this.items.push(...rows);
    this.index();
    this.pending.push({ op: 'add', receipt: rc, items: rows });
    this.save();
    this.emit();
    this.flush().catch(() => {});
    return rc;
  }

  remove(id) {
    const rc = this.get(id);
    if (!rc) return;
    const rows = this.byReceipt.get(id) || [];
    this.receipts = this.receipts.filter((r) => r.id !== id);
    this.items = this.items.filter((r) => r[0] !== id);
    this.index();
    // A receipt that never reached the sheet is simply forgotten; otherwise ask the sheet to delete it.
    const unsent = this.pending.findIndex((p) => p.op === 'add' && p.receipt.id === id);
    if (unsent >= 0) this.pending.splice(unsent, 1);
    else this.pending.push({ op: 'remove', id });
    this.save();
    this.emit();
    this.flush().catch(() => {});
    return { rc, rows };
  }

  /** Put a removed receipt back (undo). */
  restore({ rc, rows }) {
    this.receipts.push(rc);
    this.items.push(...rows);
    this.index();
    this.pending = this.pending.filter((p) => !(p.op === 'remove' && p.id === rc.id));
    this.pending.push({ op: 'add', receipt: rc, items: rows });
    this.save();
    this.emit();
    this.flush().catch(() => {});
  }

  /* ---------- sync ---------- */
  /** Send queued changes to the sheet. */
  flush() {
    const remote = this.main.remote;
    if (!remote || !this.pending.length) return Promise.resolve();
    if (this.status.supported === false && this.status.error === 'old_script') return Promise.resolve();
    if (this.busy) return this.busy;
    this.busy = (async () => {
      this.setStatus({ state: 'syncing', error: '' });
      try {
        while (this.pending.length) {
          const batch = this.pending.slice(0, 5);   // a receipt can have many lines: keep requests small
          await remote.receiptsBatch(batch);
          this.pending.splice(0, batch.length);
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

  /** Send queued changes, then download the sheet's receipts if they changed since last time. */
  async sync() {
    const remote = this.main.remote;
    if (!remote) return;
    // Maybe the script was updated since the last try: look again.
    if (this.status.error === 'old_script') this.status = { ...this.status, supported: true, error: '' };
    try {
      await this.flush();
      this.setStatus({ state: 'syncing' });
      const r = await remote.receiptsList(this.rev);
      if (!r.unchanged) {
        this.receipts = r.receipts.map((x) => ({ ...x }));
        this.items = r.items;
        // Anything still waiting to be sent stays visible.
        for (const p of this.pending) {
          if (p.op === 'add' && !this.receipts.some((x) => x.id === p.receipt.id)) { this.receipts.push(p.receipt); this.items.push(...p.items); }
          if (p.op === 'remove') { this.receipts = this.receipts.filter((x) => x.id !== p.id); this.items = this.items.filter((x) => x[0] !== p.id); }
        }
        this.rev = r.rev;
        this.index();
      }
      this.status.lastPull = Date.now();
      this.save();
      this.setStatus({ state: 'idle', error: '', supported: true });
    } catch (e) {
      this.fail(e);
    }
  }
}
