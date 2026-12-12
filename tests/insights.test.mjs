// Shop insights: products and prices, alerts, restock reminders, list estimates and the grocery budget.
// All receipts here are invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normName } from '../app/js/receipts/names.js';
import {
  weekStart, weekDays, daysInMonth, addDays, daysBetween, words, sizes, parseQuickAdd, readQty,
  purchasesFrom, buildProducts, matchProduct, findProduct, fixSpelling, suggestItems, typoDistance, searchProducts, priceHint, findAlerts, suggestLinks,
  restockPlan, estimateList, budgetSummary,
} from '../app/js/shop/insights.js';

let n = 0;
const receipts = [];
const rows = [];
/** One invented receipt: buy('Lidl', '2026-11-03', [[name, qty, unit, unitPrice, discount?], …]) */
function buy(store, date, lines) {
  const id = `rc_${++n}`;
  let total = 0;
  lines.forEach(([name, qty, unit, price, discount = 0], i) => {
    const amount = Math.round(qty * price * 100) / 100;
    total += amount - discount;
    rows.push([id, i + 1, name, normName(name), qty, unit, price, amount, discount, amount - discount, '', '', '']);
  });
  receipts.push({ id, store, date, total: Math.round(total * 100) / 100 });
  return id;
}

// Milk every week at Lidl, a price rise for coffee, bananas by weight in two shops, a dearer cheese at Kaufland.
['2026-11-06', '2026-11-13', '2026-11-20', '2026-11-27', '2026-12-04'].forEach((d, i) => {
  buy('Lidl', d, [
    ['Lapte UHT 3,5% 1L', 1, 'buc', 5.99],
    ['Banane', 1.2 + i / 10, 'kg', 6.99],
    ...(i < 4 ? [['Cafea macinata 500g', 1, 'buc', 21.49]] : [['Cafea macinata 500g', 1, 'buc', 23.99]]),
  ]);
});
buy('Kaufland', '2026-11-30', [['BANANE CAL. 1', 1.1, 'kg', 7.49], ['Cascaval Delaco 400g', 1, 'buc', 18.99]]);
buy('Lidl', '2026-11-16', [['Cascaval Delaco 400g', 1, 'buc', 16.49]]);
buy('Kaufland', '2026-12-08', [['Cascaval Delaco 400g', 1, 'buc', 18.99], ['Paine alba', 2, 'buc', 4.5]]);
buy('Lidl', '2026-09-01', [['Detergent Ariel 2L', 1, 'buc', 49.99]]);
buy('Lidl', '2026-09-15', [['Detergent Ariel 2L', 1, 'buc', 49.99]]);

const TODAY = '2026-12-11';
const purchases = purchasesFrom(receipts, rows);
const idx = buildProducts(purchases);

test('dates: weeks start on Monday, months have the right length', () => {
  assert.equal(weekStart('2026-12-11'), '2026-12-07');   // a Friday
  assert.equal(weekStart('2026-12-07'), '2026-12-07');
  assert.equal(weekStart('2026-12-13'), '2026-12-07');   // Sunday belongs to the week before
  assert.deepEqual(weekDays('2026-12-28').slice(-2), ['2027-01-02', '2027-01-03']);
  assert.equal(daysInMonth('2026-02'), 28);
  assert.equal(daysInMonth('2028-02'), 29);
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(daysBetween('2026-03-28', '2026-03-30'), 2);   // no daylight-saving surprises
});

test('names: the words that matter and the sizes', () => {
  assert.deepEqual(words('Lapte UHT 3,5% 1L'), ['lapte', 'uht']);
  assert.deepEqual(sizes('Lapte UHT 3,5% 1L'), ['3.5%', '1l']);
  assert.deepEqual(words('BANANE CAL. 1'), ['banane', 'cal']);
});

test('quantities typed in a list or a recipe', () => {
  assert.deepEqual(parseQuickAdd('2 lapte'), { name: 'lapte', qty: '2' });
  assert.deepEqual(parseQuickAdd('lapte x2'), { name: 'lapte', qty: '2' });
  assert.deepEqual(parseQuickAdd('1,5 kg mere'), { name: 'mere', qty: '1,5 kg' });
  assert.deepEqual(parseQuickAdd('500 gr carne tocata'), { name: 'carne tocata', qty: '500 g' });
  assert.deepEqual(parseQuickAdd('  paine  '), { name: 'paine', qty: '' });
  assert.deepEqual(readQty('500 g'), { n: 0.5, unit: 'kg' });
  assert.deepEqual(readQty('250ml'), { n: 0.25, unit: 'l' });
  assert.deepEqual(readQty('3'), { n: 3, unit: '' });
  assert.deepEqual(readQty(''), { n: 1, unit: '' });
});

test('products: same name in every shop is one product, cheapest shop first', () => {
  const cheese = idx.byNorm.get(normName('Cascaval Delaco 400g'));
  assert.equal(cheese.count, 3);
  assert.deepEqual(cheese.stores.map((s) => [s.store, s.latest.unitPrice, s.n]), [['Lidl', 16.49, 1], ['Kaufland', 18.99, 2]]);
  const milk = idx.byNorm.get(normName('Lapte UHT 3,5% 1L'));
  assert.equal(milk.count, 5);
  assert.equal(milk.unit, 'buc');
  assert.equal(milk.typicalQty, 1);
  const bananas = idx.byNorm.get('banane');
  assert.equal(bananas.unit, 'kg');
  assert.equal(bananas.stores.length, 1, 'Kaufland writes bananas differently: a separate product until linked');
  assert.equal(idx.list[0].count, 5, 'most bought first');
});

test('linking two names joins their prices', () => {
  const linked = buildProducts(purchases, [{ a: 'banane', b: normName('BANANE CAL. 1'), same: true }]);
  const g = linked.byNorm.get('banane');
  assert.equal(g, linked.byNorm.get(normName('BANANE CAL. 1')));
  assert.equal(g.key, 'banane');
  assert.deepEqual(g.stores.map((s) => s.store), ['Lidl', 'Kaufland']);
  assert.equal(g.count, 6);
});

test('link suggestions: look-alike names from different shops, until answered', () => {
  const s = suggestLinks(idx);
  assert.equal(s.length, 1);
  assert.deepEqual([s[0].a.key, s[0].b.key].sort(), ['banane', 'banane cal. 1']);
  assert.equal(suggestLinks(idx, [{ a: 'banane cal. 1', b: 'banane', same: false }]).length, 0);
  const linked = buildProducts(purchases, [{ a: 'banane', b: 'banane cal. 1', same: true }]);
  assert.equal(suggestLinks(linked, [{ a: 'banane', b: 'banane cal. 1', same: true }]).length, 0);
});

test('matching what people type to products', () => {
  assert.equal(matchProduct('lapte', idx).key, normName('Lapte UHT 3,5% 1L'));
  assert.equal(matchProduct('Cascaval', idx).key, normName('Cascaval Delaco 400g'));
  assert.equal(matchProduct('lapte 1,5%', idx), null, 'a different size is a different product');
  assert.equal(matchProduct('ciocolata', idx), null);
  assert.deepEqual(searchProducts(idx, 'ban').map((g) => g.key).sort(), ['banane', 'banane cal. 1']);
});

test('typing mistakes: a missing, extra or swapped letter; a wrong letter only in long words', () => {
  assert.equal(typoDistance('mozarella', 'mozzarella'), 1);
  assert.equal(typoDistance('lpate', 'lapte'), 1, 'two letters swapped');
  assert.equal(typoDistance('casacval', 'cascaval'), 1);
  assert.ok(typoDistance('ceapa', 'ceafa') > 1, 'a wrong letter in a short word is another word');
  assert.equal(typoDistance('ciocolata', 'ciocolato'), 1, 'a wrong letter in a long word is a typo');
});

test('matching names with small typing mistakes, and fixing them', () => {
  const p = [...purchases, ...purchasesFrom([{ id: 'rc_x', date: '2026-11-20', store: 'Sezamo' }],
    [['rc_x', 1, 'Mozzarella', normName('Mozzarella'), 1, 'buc', 5.57, 5.57], ['rc_x', 2, 'Ceafa porc', normName('Ceafa porc'), 1, 'kg', 25, 25]])];
  const ix = buildProducts(p);
  const m = findProduct('Mozarella', ix);
  assert.equal(m.g.name, 'Mozzarella');
  assert.equal(m.fuzzy, true);
  assert.equal(findProduct('Mozzarella', ix).fuzzy, false);
  assert.equal(matchProduct('lpate', ix).key, normName('Lapte UHT 3,5% 1L'));
  assert.equal(matchProduct('ceapa', ix), null, 'onions are not pork neck');
  assert.equal(matchProduct('lapte 1,5%', ix), null, 'sizes still have to match');
  assert.equal(fixSpelling('Mozarella', ix).name, 'Mozzarella');
  assert.equal(fixSpelling('mozarela', ix).name, 'mozzarella', 'keeps lower case as typed');
  assert.equal(fixSpelling('Mozzarella', ix), null, 'nothing to fix');
  assert.equal(fixSpelling('lapte', ix), null);
  const est = estimateList([{ id: 'a', name: 'Mozarella', qty: '' }], ix, TODAY);
  assert.equal(est.byId.get('a').est, 5.57, 'a misspelled item still gets a price');
  assert.equal(est.byId.get('a').fuzzy, true);
});

test('suggestions while typing: bought products first, typos allowed, misspelled names left out', () => {
  const p = [...purchases, ...purchasesFrom([{ id: 'rc_y', date: '2026-11-20', store: 'Lidl' }],
    [['rc_y', 1, 'Mozzarella', normName('Mozzarella'), 1, 'buc', 4.49, 4.49]])];
  const ix = buildProducts(p);
  const names = (q, others) => suggestItems(q, ix, others).map((x) => x.name);
  assert.deepEqual(names('moz', ['Mozarella', 'Ciuperci']), ['Mozzarella'], 'the recipe’s “Mozarella” is the same thing');
  assert.deepEqual(names('mozar'), ['Mozzarella'], 'half typed, with a letter missing');
  assert.deepEqual(names('ciup', ['Ciuperci conserva']), ['Ciuperci conserva'], 'names from recipes count too');
  assert.ok(names('casc').includes('Cascaval Delaco 400g'));
  assert.deepEqual(names('m'), [], 'one letter is too little');
});

test('your own names for a product: found by them, with typos, and suggested', () => {
  const p = [...purchases, ...purchasesFrom([{ id: 'rc_z', date: '2026-11-09', store: 'Kaufland' }],
    [['rc_z', 1, 'K. ROSII PAS.500G', normName('K. ROSII PAS.500G'), 1, 'buc', 3.55, 3.55]])];
  const key = normName('K. ROSII PAS.500G');
  assert.equal(matchProduct('pasta tomate', buildProducts(p)), null, 'not found without a name of yours');
  const ix = buildProducts(p, [], [{ id: 'pasta tomate', name: 'Pasta tomate', norm: key }, { id: 'x', name: 'Lapte UHT 3,5% 1L', norm: key }]);
  const m = findProduct('pasta tomate', ix);
  assert.equal(m.g.key, key);
  assert.equal(m.alias, true);
  assert.equal(findProduct('Pasta Tomate', ix).g.key, key, 'case and accents do not matter');
  assert.equal(findProduct('tomate pasta', ix).g.key, key, 'the same words in another order');
  const typo = findProduct('pasta tomtae', ix);
  assert.equal(typo.g.key, key);
  assert.equal(typo.fuzzy, true);
  assert.equal(fixSpelling('pasta tomtae', ix).name, 'pasta tomate');
  assert.equal(matchProduct('lapte uht', ix).key, normName('Lapte UHT 3,5% 1L'), 'receipt names win over a name of yours that clashes');
  assert.equal(ix.byKey.get(key).aliases.length, 1, 'a name already printed on receipts is not taken as a name of yours');
  assert.deepEqual(suggestItems('pasta', ix).map((x) => x.name), ['Pasta tomate'], 'your name is suggested, not the receipt name');
  assert.equal(suggestItems('pasta', ix)[0].product.key, key);
  assert.equal(estimateList([{ id: 'a', name: 'Pasta tomate', qty: '' }], ix, TODAY).byId.get('a').est, 3.55);
  assert.deepEqual(searchProducts(ix, 'tomate').map((g) => g.key), [key], 'the Prices search finds it too');
});

test('one name of yours for several products: kept for each, the most bought one is used', () => {
  const p = [...purchases, ...purchasesFrom([{ id: 'rc_c1', date: '2026-12-01', store: 'Kaufland' }, { id: 'rc_c2', date: '2026-12-08', store: 'Kaufland' }],
    [['rc_c1', 1, 'SHEBA PASARE SI VITA', normName('SHEBA PASARE SI VITA'), 1, 'buc', 4.19, 4.19],
      ['rc_c1', 2, 'SHEBA CURCAN 85G', normName('SHEBA CURCAN 85G'), 1, 'buc', 4.19, 4.19],
      ['rc_c2', 1, 'SHEBA CURCAN 85G', normName('SHEBA CURCAN 85G'), 1, 'buc', 4.29, 4.29]])];
  const a = normName('SHEBA PASARE SI VITA'), b = normName('SHEBA CURCAN 85G');
  const ix = buildProducts(p, [], [
    { id: `mancare pisiki|${a}`, name: 'mancare pisiki', norm: a },
    { id: `mancare pisiki|${b}`, name: 'mancare pisiki', norm: b },
    { id: 'mancare pisiki', name: 'mancare pisiki', norm: b },   // saved by the older version: no double
  ]);
  assert.equal(ix.byKey.get(a).aliases.length, 1);
  assert.equal(ix.byKey.get(b).aliases.length, 1);
  assert.deepEqual(ix.byAlias.get('mancare pisiki').map((g) => g.key), [b, a], 'most bought first');
  const m = findProduct('Mancare pisiki', ix);
  assert.equal(m.g.key, b);
  assert.equal(m.others, 1);
  assert.equal(suggestItems('manc', ix).filter((x) => x.name === 'mancare pisiki').length, 1, 'suggested once');
});

test('price hint: last price and a cheaper shop', () => {
  const cheese = idx.byNorm.get(normName('Cascaval Delaco 400g'));
  const h = priceHint(cheese, TODAY);
  assert.equal(h.last.store, 'Kaufland');
  assert.equal(h.last.unitPrice, 18.99);
  assert.equal(h.cheaper.store, 'Lidl');
  assert.equal(h.cheaper.unitPrice, 16.49);
  assert.equal(priceHint(idx.byNorm.get(normName('Lapte UHT 3,5% 1L')), TODAY).cheaper, null);
});

test('alerts: a price rise and a cheaper shop; closed alerts stay closed', () => {
  const alerts = findAlerts(idx, TODAY);
  const types = alerts.map((a) => `${a.type}:${a.product.name}:${a.store}`);
  assert.deepEqual(types, ['cheaper:Cascaval Delaco 400g:Kaufland', 'up:Cafea macinata 500g:Lidl']);
  const up = alerts[1];
  assert.equal(up.from, 21.49);
  assert.equal(up.to, 23.99);
  assert.equal(alerts[0].other, 'Lidl');
  assert.equal(findAlerts(idx, TODAY, new Set([up.id])).length, 1);
  assert.equal(findAlerts(idx, '2027-03-01').length, 0, 'old prices raise no alerts');
});

test('restock: weekly milk is due, two purchases are still learning, old things are left out', () => {
  const plan = restockPlan(idx, TODAY);
  const milk = [...plan.due, ...plan.soon].find((e) => e.product.key === normName('Lapte UHT 3,5% 1L'));
  assert.ok(milk, 'milk is coming up');
  assert.equal(milk.lasts, 7);
  assert.equal(milk.dueDate, '2026-12-11');
  assert.equal(milk.over, 0);
  assert.ok(plan.due.includes(milk));
  assert.ok(plan.learning.some((e) => e.product.key === normName('Cascaval Delaco 400g')) === false, 'cheese was bought 3 times');
  assert.ok(!plan.due.concat(plan.soon, plan.later).some((e) => e.product.key === normName('Detergent Ariel 2L')), 'not bought since September');
  const early = restockPlan(idx, '2026-12-08');
  assert.ok(early.soon.some((e) => e.product.key === milk.product.key), 'three days before: coming up');
});

test('restock: snoozed and stopped reminders', () => {
  const key = `restock|${normName('Lapte UHT 3,5% 1L')}`;
  const snoozed = restockPlan(idx, TODAY, new Map([[key, { until: '2026-12-14' }]]));
  assert.ok(!snoozed.due.some((e) => e.id === key));
  assert.ok(snoozed.later.some((e) => e.id === key && e.snoozed));
  const after = restockPlan(idx, '2026-12-15', new Map([[key, { until: '2026-12-14' }]]));
  assert.ok(after.due.some((e) => e.id === key), 'due again after the snooze');
  const stopped = restockPlan(idx, TODAY, new Map([[key, { stop: true }]]));
  assert.ok(stopped.stopped.some((e) => e.id === key));
  assert.ok(!stopped.due.some((e) => e.id === key));
});

test('restock: buying more lasts longer', () => {
  const r = [], it = [];
  ['2026-11-01', '2026-11-08', '2026-11-15'].forEach((d, i) => {
    r.push({ id: `x${i}`, store: 'Lidl', date: d, total: 1 });
    it.push([`x${i}`, 1, 'Iaurt', 'iaurt', i === 2 ? 4 : 1, 'buc', 2, i === 2 ? 8 : 2, 0, 0, '', '', '']);
  });
  const plan = restockPlan(buildProducts(purchasesFrom(r, it)), '2026-11-20');
  const e = [...plan.due, ...plan.soon, ...plan.later][0];
  assert.equal(e.lasts, 28, '4 pots at one pot a week');
  assert.equal(e.dueDate, '2026-12-13');
});

test('list estimate: prices from the last purchase, totals per shop', () => {
  const est = estimateList([
    { id: 'a', name: 'lapte', qty: '2' },
    { id: 'b', name: 'banane', qty: '500 g' },
    { id: 'c', name: 'Cascaval Delaco', qty: '' },
    { id: 'd', name: 'servetele', qty: '' },
  ], idx, TODAY);
  assert.equal(est.byId.get('a').est, 11.98);
  assert.equal(est.byId.get('b').est, 3.5);
  assert.equal(est.byId.get('c').est, 18.99);
  assert.equal(est.byId.get('d').est, null);
  assert.equal(est.priced, 3);
  assert.equal(est.total, 34.47);
  assert.deepEqual(est.stores.map((s) => [s.store, s.covered, s.total]), [['Lidl', 3, 31.97], ['Kaufland', 1, 18.99]]);
});

test('budget: spent, what is left per day, weeks and shops', () => {
  const month = '2026-12';
  const inMonth = receipts.filter((r) => r.date.startsWith(month));
  const b = budgetSummary({
    month, today: TODAY, monthly: 1200, source: 'max', receipts: inMonth,
    expenses: [{ date: '2026-12-02', amount: 50 }],
    purchases: purchases.filter((p) => p.date.startsWith(month)),
    prevReceipts: receipts.filter((r) => r.date.startsWith('2026-11')),
  });
  assert.equal(b.used, 'receipts');
  assert.equal(b.spent, Math.round(inMonth.reduce((a, r) => a + r.total, 0) * 100) / 100);
  assert.equal(b.daysLeft, 21);
  assert.equal(b.perDay, Math.round(((1200 - b.spent) / 21) * 100) / 100);
  assert.deepEqual(b.weeks.map((w) => [w.from, w.to]), [
    ['2026-12-01', '2026-12-06'], ['2026-12-07', '2026-12-13'], ['2026-12-14', '2026-12-20'], ['2026-12-21', '2026-12-27'], ['2026-12-28', '2026-12-31']]);
  assert.equal(b.thisWeek.from, '2026-12-07');
  assert.equal(b.weeks.reduce((a, w) => a + w.count, 0), inMonth.length, 'each week says how many receipts make it up');
  assert.ok(Math.abs(b.weeks.reduce((a, w) => a + w.allowance, 0) - 1200) < 0.05, 'the weeks share the month');
  assert.equal(b.stores[0].store, 'Lidl');
  assert.equal(b.topItems[0].name, 'Cafea macinata 500g');
  assert.ok(b.projection > b.spent);
  assert.ok(b.change !== null);
  const byExpenses = budgetSummary({ month, today: TODAY, monthly: 1200, source: 'expenses', receipts: inMonth, expenses: [{ date: '2026-12-02', amount: 50 }] });
  assert.equal(byExpenses.spent, 50);
  assert.equal(byExpenses.weeks[0].count, 1);
  const past = budgetSummary({ month: '2026-11', today: TODAY, monthly: 1200, receipts: [] });
  assert.equal(past.state, 'past');
  assert.equal(past.daysLeft, 0);
  assert.equal(past.perDay, 0);
});
