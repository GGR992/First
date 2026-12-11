// The Google Sheets script (app/apps-script/Code.gs): receipts tabs, safety and compatibility. Runs the real script text against an in-memory sheet.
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
  assert.equal(r.version, 3);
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
  assert.match(raw, /SCRIPT_VERSION = 3/);
});
