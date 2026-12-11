// The Google Sheets script (app/apps-script/Code.gs): receipts and Shop tabs, safety and compatibility. Runs the real script text against an in-memory sheet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { makeSS, load } = createRequire(import.meta.url)('./fake-sheets.cjs');

const SECRET = 'test-secret';
const code = readFileSync(new URL('../app/apps-script/Code.gs', import.meta.url), 'utf8').replace("'PASTE_YOUR_SECRET_HERE'", `'${SECRET}'`);
const fresh = () => { const ss = makeSS(); const call = load(code, ss); return { ss, call: (o) => call({ key: SECRET, ...o }) }; };

// rows as the app sends them: [receipt id, line, name, normalized, qty, unit, unit price, amount, discount, net, vat, section, code]
const rc1 = { id: 'rc_1', date: '2026-11-20', time: '18:05', store: 'Lidl', branch: 'Strada Exemplu 10', total: 12.38, adjust: 0, note: '', payment: 'Card', receiptNo: '', check: 'OK', source: 'Picture', count: 3, addedAt: 1765460000000 };
const items1 = [
  ['rc_1', 1, 'Clementine cu frunze', 'clementine cu frunze', 1.35, 'kg', 7.99, 10.79, 2.7, 8.09, 11, '', ''],
  ['rc_1', 2, 'Zahar brun', 'zahar brun', 1, 'buc', 4.29, 4.29, 0, 4.29, 11, '', ''],
  ['rc_1', 3, '=SUM(A1) evil', 'evil', 1, 'buc', 0, 0, 0, 0, 'B', 'Casa mea', '5940000000017'],
];
const rc2 = { id: 'rc_2', date: '2026-11-18', time: '09:05', store: 'Kaufland', branch: 'Store 1234', total: 4.19, adjust: 0, note: '', payment: 'Card', receiptNo: '10042', check: 'OK', source: 'PDF', count: 1, addedAt: 1765400000000 };
const items2 = [['rc_2', 1, 'SHEBA TON 85G', 'sheba ton 85g', 1, 'buc', 4.19, 4.19, 0, 4.19, 11, 'Drogerie', '']];

test('the receipts tabs appear when the first receipt is saved, not just by looking', () => {
  const { ss, call } = fresh();
  const r = call({ action: 'receiptsList' });
  assert.ok(r.ok);
  assert.deepEqual([r.receipts.length, r.items.length], [0, 0]);
  assert.equal(ss.tabs.DB_Receipts, undefined, 'listing an empty shop does not add tabs to the sheet');
  assert.equal(ss.tabs.DB_ReceiptItems, undefined);
  call({ action: 'receiptsBatch', ops: [{ op: 'add', receipt: rc2, items: items2 }] });
  assert.equal(ss.tabs.DB_Receipts.data[0].join('|'), 'Date|Time|Store|Total|Items|Payment|Branch|Adjustments|Note|Check|Receipt no.|Source|Added|ID');
  assert.equal(ss.tabs.DB_ReceiptItems.data[0].join('|'), 'Date|Store|Item|Qty|Unit|Unit price|Amount|Discount|Net|VAT|Section|Code|Normalized|Line|Receipt ID');
});

test('adding is safe to repeat (a retry after a bad connection adds nothing twice)', () => {
  const { ss, call } = fresh();
  const r = call({ action: 'receiptsBatch', ops: [{ op: 'add', receipt: rc1, items: items1 }, { op: 'add', receipt: rc2, items: items2 }] });
  assert.equal(r.applied, 2);
  assert.equal(call({ action: 'receiptsBatch', ops: [{ op: 'add', receipt: rc1, items: items1 }] }).applied, 0);
  assert.equal(ss.tabs.DB_Receipts.getLastRow(), 3);
  assert.equal(ss.tabs.DB_ReceiptItems.getLastRow(), 5);
});

test('text that looks like a formula or a number stays plain text', () => {
  const { ss, call } = fresh();
  call({ action: 'receiptsBatch', ops: [{ op: 'add', receipt: rc1, items: items1 }] });
  const row = ss.tabs.DB_ReceiptItems.data[3];
  assert.equal(row[2], '=SUM(A1) evil', 'not turned into a formula');
  assert.equal(row[11], '5940000000017', 'a barcode keeps its leading zero');
  assert.equal(typeof row[11], 'string');
});

test('listing: everything round-trips, and "unchanged" saves downloading it again', () => {
  const { call } = fresh();
  const first = call({ action: 'receiptsBatch', ops: [{ op: 'add', receipt: rc1, items: items1 }, { op: 'add', receipt: rc2, items: items2 }] });
  assert.ok(first.rev);
  assert.equal(call({ action: 'receiptsList', rev: first.rev }).unchanged, true);
  const r = call({ action: 'receiptsList', rev: 'something old' });
  assert.equal(r.receipts.length, 2);
  const a = r.receipts.find((x) => x.id === 'rc_1');
  assert.deepEqual([a.date, a.time, a.store, a.count, a.addedAt], ['2026-11-20', '18:05', 'Lidl', 3, 1765460000000]);
  assert.ok(Math.abs(a.total - 12.38) < 1e-9);
  assert.deepEqual(r.items.find((x) => x[0] === 'rc_1' && x[1] === 1), ['rc_1', 1, 'Clementine cu frunze', 'clementine cu frunze', 1.35, 'kg', 7.99, 10.79, 2.7, 8.09, 11, '', '']);
  const third = r.items.find((x) => x[1] === 3);
  assert.deepEqual([third[2], third[10], third[12]], ['=SUM(A1) evil', 'B', '5940000000017']);
});

test('removing a receipt removes its item rows too', () => {
  const { ss, call } = fresh();
  call({ action: 'receiptsBatch', ops: [{ op: 'add', receipt: rc1, items: items1 }, { op: 'add', receipt: rc2, items: items2 }] });
  assert.equal(call({ action: 'receiptsBatch', ops: [{ op: 'remove', id: 'rc_1' }] }).applied, 1);
  assert.equal(ss.tabs.DB_Receipts.getLastRow(), 2);
  assert.equal(ss.tabs.DB_ReceiptItems.getLastRow(), 2);
  const r = call({ action: 'receiptsList' });
  assert.deepEqual(r.receipts.map((x) => x.id), ['rc_2']);
  assert.equal(call({ action: 'receiptsBatch', ops: [{ op: 'remove', id: 'rc_1' }] }).applied, 0, 'removing twice is harmless');
});

test('the budget itself keeps working next to the new tabs', () => {
  const { call } = fresh();
  const tx = { id: 't1', date: '2026-12-01', month: '2026-12', description: 'Rent', category: 'Housing', amount: 1000, payer: 'Gabi', type: 'expense', paid: false };
  assert.ok(call({ action: 'batch', ops: [{ op: 'add', tx }] }).ok);
  const r = call({ action: 'list' });
  assert.equal(r.version, 4);
  assert.equal(r.transactions.length, 1);
  assert.ok(call({ action: 'setSettings', settings: { people: ['A'] }, updatedAt: 5 }).ok);
  assert.equal(call({ action: 'getSettings' }).settings.people[0], 'A');
});

test('a wrong secret or an unknown action is refused', () => {
  const { call } = fresh();
  assert.equal(call({ key: 'wrong', action: 'receiptsList' }).error, 'unauthorized');
  assert.equal(call({ action: 'nope' }).error, 'unknown_action');
});

test('the script in the repository still has placeholders, never a real secret', () => {
  const raw = readFileSync(new URL('../app/apps-script/Code.gs', import.meta.url), 'utf8');
  assert.match(raw, /'PASTE_YOUR_SECRET_HERE'/);
  assert.match(raw, /SCRIPT_VERSION = 4/);
  assert.match(raw, /'PASTE_SPREADSHEET_ID_HERE'/);
});

/* ---------------- DB_Shop: shopping list, meal plan, recipes … ---------------- */

const item = (id, u, extra = {}) => ({ op: 'put', c: 'list', d: { id, u, name: 'Lapte', qty: '2', done: false, added: u, ...extra }, v: { name: extra.name || 'Lapte', details: '2', date: '2026-12-11', done: extra.done ? 'Yes' : '' } });

test('shop: listing an empty sheet adds no tab; the first save adds DB_Shop', () => {
  const { ss, call } = fresh();
  const r = call({ action: 'shopList' });
  assert.ok(r.ok);
  assert.deepEqual(r.rows, []);
  assert.equal(ss.tabs.DB_Shop, undefined);
  assert.equal(call({ action: 'shopBatch', ops: [item('l1', 100)] }).applied, 1);
  const sh = ss.tabs.DB_Shop;
  assert.equal(sh.data[0].join('|'), 'Kind|Name|Details|Date|Done|Updated|ID|Data');
  assert.deepEqual(sh.data[1].slice(0, 3).map(String), ['list', 'Lapte', '2']);   // readable columns (Sheets may turn "2" into a number)
  assert.equal(sh.data[1][6], 'l1');
  assert.equal(JSON.parse(sh.data[1][7]).name, 'Lapte');
  const back = call({ action: 'shopList' }).rows;
  assert.deepEqual(back, [{ c: 'list', d: { id: 'l1', u: 100, name: 'Lapte', qty: '2', done: false, added: 100 } }]);
});

test('shop: the newer change wins, an older one is ignored', () => {
  const { ss, call } = fresh();
  call({ action: 'shopBatch', ops: [item('l1', 100)] });
  assert.equal(call({ action: 'shopBatch', ops: [item('l1', 300, { done: true })] }).applied, 1);
  assert.equal(call({ action: 'shopBatch', ops: [item('l1', 200, { name: 'Old' })] }).applied, 0, 'an older change arriving late');
  const rows = call({ action: 'shopList' }).rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].d.done, true);
  assert.equal(ss.tabs.DB_Shop.data[1][4], 'Yes');
  assert.equal(ss.tabs.DB_Shop.getLastRow(), 2, 'updated in place');
});

test('shop: deleting, and changes made after a delete on another phone', () => {
  const { ss, call } = fresh();
  call({ action: 'shopBatch', ops: [item('l1', 100), item('l2', 100), item('l3', 100)] });
  assert.equal(call({ action: 'shopBatch', ops: [{ op: 'del', c: 'list', id: 'l2', u: 150 }] }).applied, 1);
  assert.equal(call({ action: 'shopBatch', ops: [{ op: 'del', c: 'list', id: 'l2', u: 160 }] }).applied, 0, 'deleting twice is harmless');
  call({ action: 'shopBatch', ops: [item('l3', 500, { name: 'Edited later' })] });
  assert.equal(call({ action: 'shopBatch', ops: [{ op: 'del', c: 'list', id: 'l3', u: 400 }] }).applied, 0, 'edited after it was deleted elsewhere: kept');
  assert.deepEqual(call({ action: 'shopList' }).rows.map((r) => r.d.id).sort(), ['l1', 'l3']);
  assert.equal(ss.tabs.DB_Shop.getLastRow(), 3);
});

test('shop: several changes to one record in one request, kinds kept apart', () => {
  const { call } = fresh();
  const r = call({ action: 'shopBatch', ops: [
    item('x', 100), { op: 'del', c: 'list', id: 'x', u: 110 }, item('x', 120, { name: 'Again' }),
    { op: 'put', c: 'meals', d: { id: 'x', u: 100, name: 'Ciorba', date: '2026-12-12', slot: 'lunch', ingredients: ['500 g carne'] }, v: { name: 'Ciorba', details: 'Lunch', date: '2026-12-12' } },
  ] });
  assert.equal(r.applied, 4);
  const rows = call({ action: 'shopList' }).rows;
  assert.deepEqual(rows.map((x) => `${x.c}:${x.d.name}`).sort(), ['list:Again', 'meals:Ciorba']);
});

test('shop: names that look like formulas stay text; bad requests change nothing', () => {
  const { ss, call } = fresh();
  call({ action: 'shopBatch', ops: [item('f1', 100, { name: '=IMPORTXML("x")' })] });
  assert.equal(ss.tabs.DB_Shop.data[1][1], '=IMPORTXML("x")');
  assert.equal(typeof ss.tabs.DB_Shop.data[1][1], 'string');
  assert.equal(call({ action: 'shopBatch', ops: [{ op: 'put', c: 'list' }, { op: 'del' }, null, { op: 'put', c: '', d: { id: 'z', u: 1 } }] }).applied, 0);
  const huge = item('big', 100, { note: 'x'.repeat(50000) });
  assert.equal(call({ action: 'shopBatch', ops: [huge, item('ok', 100)] }).applied, 1, 'a record too big for a cell is skipped, the rest is saved');
});

test('shop: "unchanged" saves downloading again; receipts and Shop have separate counters', () => {
  const { call } = fresh();
  const a = call({ action: 'shopBatch', ops: [item('l1', 100)] });
  assert.ok(a.rev);
  assert.equal(call({ action: 'shopList', rev: a.rev }).unchanged, true);
  const rc = call({ action: 'receiptsBatch', ops: [{ op: 'add', receipt: rc2, items: items2 }] });
  assert.equal(call({ action: 'shopList', rev: a.rev }).unchanged, true, 'a new receipt does not make the Shop data download again');
  call({ action: 'shopBatch', ops: [item('l2', 100)] });
  assert.equal(call({ action: 'receiptsList', rev: rc.rev }).unchanged, true);
  assert.equal(call({ action: 'shopList', rev: a.rev }).unchanged, undefined);
});
