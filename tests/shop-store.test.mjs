// The Shop page's data on the phone (shop-store.js), synced through the real Apps Script running on an in-memory sheet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { makeSS, load } = createRequire(import.meta.url)('./fake-sheets.cjs');

// localStorage stand-in (one per "phone"; swapped in before each phone does something)
const mkStorage = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
};
globalThis.localStorage = mkStorage();
const { ShopStore, describe } = await import('../app/js/shop-store.js');

const SECRET = 's';
const code = readFileSync(new URL('../app/apps-script/Code.gs', import.meta.url), 'utf8').replace("'PASTE_YOUR_SECRET_HERE'", `'${SECRET}'`);
const check = (r) => { if (!r.ok) throw Object.assign(new Error(r.error), { code: r.error }); return r; };

/** A connection to the sheet, as SheetsRemote would make it (data goes through JSON, like over the network). */
function remoteFor(call) {
  const r = {
    offline: false, old: false, calls: 0,
    async go(body) {
      r.calls++;
      if (r.offline) throw Object.assign(new Error('You are offline'), { code: 'offline' });
      if (r.old) throw Object.assign(new Error('unknown_action'), { code: 'unknown_action' });
      return check(call({ key: SECRET, ...JSON.parse(JSON.stringify(body)) }));
    },
    shopList(rev) { return r.go({ action: 'shopList', rev }); },
    shopBatch(ops) { return r.go({ action: 'shopBatch', ops }); },
  };
  return r;
}

function setup() {
  const ss = makeSS();
  const call = load(code, ss);
  const phone = () => {
    const storage = mkStorage();
    globalThis.localStorage = storage;
    const remote = remoteFor(call);
    const store = new ShopStore({ remote, connected: true }, { flushDelay: -1 });
    store.init();
    return { store, remote, storage, use: () => { globalThis.localStorage = storage; } };
  };
  return { ss, phone };
}

test('changes are kept on the phone and only the latest change of a record waits to be sent', () => {
  const { phone } = setup();
  const { store, storage } = phone();
  const a = store.put('list', { name: 'Lapte', qty: '2', done: false, added: 1 });
  store.patch('list', a.id, { done: true });
  store.patch('list', a.id, { qty: '3' });
  const b = store.put('list', { name: 'Paine' });
  store.del('list', b.id);
  assert.equal(store.waiting, 2, 'one change for Lapte, one delete for Paine');
  assert.deepEqual(store.all('list').map((x) => [x.name, x.qty, x.done]), [['Lapte', '3', true]]);
  const saved = JSON.parse(storage.getItem('budget.shop'));
  assert.equal(Object.keys(saved.data.list).length, 1);
  assert.equal(JSON.parse(storage.getItem('budget.shopPending')).length, 2);
  const again = new ShopStore({ remote: null, connected: false }, { flushDelay: -1 });
  again.init();
  assert.equal(again.get('list', a.id).qty, '3', 'still there after the app is closed and opened');
  assert.ok(store.get('list', a.id).u > 0);
});

test('two phones share the list through the sheet', async () => {
  const { ss, phone } = setup();
  const A = phone();
  const x = A.store.put('list', { name: 'Lapte', qty: '2', done: false, added: 1 });
  A.store.put('meals', { date: '2026-12-12', slot: 'dinner', name: 'Paste', ingredients: ['500 g paste', 'sos'] });
  await A.store.sync();
  assert.equal(A.store.waiting, 0);
  assert.equal(ss.tabs.DB_Shop.getLastRow(), 3);
  const B = phone();
  await B.store.sync();
  assert.equal(B.store.get('list', x.id).name, 'Lapte');
  assert.equal(B.store.all('meals')[0].ingredients.length, 2);
  B.store.patch('list', x.id, { done: true });
  await B.store.sync();
  A.use();
  await A.store.sync();
  assert.equal(A.store.get('list', x.id).done, true, 'ticked on B, seen on A');
  B.use();
  B.store.del('list', x.id);
  await B.store.sync();
  A.use();
  await A.store.sync();
  assert.equal(A.store.get('list', x.id), null, 'deleted on B, gone on A');
});

test('when both phones change the same item, the newer change wins everywhere', async () => {
  const { phone } = setup();
  const A = phone();
  const x = A.store.put('list', { name: 'Mere', qty: '1' });
  await A.store.sync();
  const B = phone();
  await B.store.sync();
  A.use();
  A.store.patch('list', x.id, { qty: '2' });          // A changes first...
  await new Promise((r) => setTimeout(r, 5));
  B.use();
  B.store.patch('list', x.id, { qty: '5' });          // ...B changes later
  await B.store.sync();
  A.use();
  await A.store.sync();                               // A's older change arrives last
  assert.equal(A.store.get('list', x.id).qty, '5');
  B.use();
  await B.store.sync();
  assert.equal(B.store.get('list', x.id).qty, '5');
});

test('offline: changes wait, then go up when the sheet can be reached', async () => {
  const { ss, phone } = setup();
  const A = phone();
  A.remote.offline = true;
  A.store.put('list', { name: 'Oua' });
  await A.store.sync();
  assert.equal(A.store.status.state, 'offline');
  assert.equal(A.store.waiting, 1);
  A.remote.offline = false;
  await A.store.sync();
  assert.equal(A.store.status.state, 'idle');
  assert.equal(A.store.waiting, 0);
  assert.equal(ss.tabs.DB_Shop.data[1][1], 'Oua');
});

test('an old script: the phone keeps everything, says so, and tries again on the next sync', async () => {
  const { phone } = setup();
  const A = phone();
  A.remote.old = true;
  A.store.put('list', { name: 'Cafea' });
  await A.store.sync();
  assert.equal(A.store.status.supported, false);
  assert.equal(A.store.status.error, 'old_script');
  const calls = A.remote.calls;
  await A.store.flush();
  assert.equal(A.remote.calls, calls, 'no point sending to an old script');
  A.remote.old = false;                               // updated
  await A.store.sync();
  assert.equal(A.store.status.supported, true);
  assert.equal(A.store.waiting, 0);
});

test('a change sent while the list was downloading is not lost', async () => {
  const { phone } = setup();
  const A = phone();
  A.store.put('list', { name: 'Unt' });
  await A.store.sync();
  // B downloads slowly; meanwhile it saves a new item that reaches the sheet before the download ends.
  const B = phone();
  const realList = B.remote.shopList;
  let release;
  B.remote.shopList = (rev) => { const answer = realList(rev); return new Promise((ok) => { release = () => ok(answer); }); };   // read now, answered later
  const syncing = B.store.sync();
  await new Promise((r) => setTimeout(r, 0));
  const y = B.store.put('list', { name: 'Iaurt' });
  await B.store.flush();
  release();
  await syncing;
  assert.ok(B.store.get('list', y.id), 'the new item is still shown');
  assert.equal(B.store.all('list').length, 2);
});

test('several changes at once make one update', () => {
  const { phone } = setup();
  const { store } = phone();
  let updates = 0;
  store.subscribe(() => updates++);
  store.batch(() => { for (const n of ['a', 'b', 'c']) store.put('list', { name: n }); });
  assert.equal(updates, 1);
  assert.equal(store.waiting, 3);
});

test('readable columns for the sheet', () => {
  assert.deepEqual(describe('list', { name: 'Lapte', qty: '2', note: 'fara lactoza', done: true, added: Date.UTC(2026, 11, 11, 12) }),
    { name: 'Lapte', details: '2 · fara lactoza', date: '2026-12-11', done: 'Yes' });
  assert.equal(describe('meals', { name: 'Ciorba', slot: 'lunch', date: '2026-12-12', ingredients: ['carne', 'legume'] }).details, 'Lunch · carne, legume');
  assert.equal(describe('links', { a: 'banane', b: 'banane cal. 1', same: true }).name, 'banane = banane cal. 1');
  assert.equal(describe('marks', { id: 'restock|lapte', until: '2026-12-14' }).details, 'Snoozed until 2026-12-14');
});
