// Inventory (pantry, fridge, freezer): guessing places, remembering them, adding and showing stock. Invented data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { guessPlace, rememberedPlace, putAwayRows, stockAmount, addStock, inventoryView, useSoon, unsortedCount } from '../app/js/shop/inventory.js';

test('guesses a place from receipt names', () => {
  assert.equal(guessPlace('MOZZARELLA 125G'), 'fridge');
  assert.equal(guessPlace('IAURT GREC. 2%'), 'fridge');
  assert.equal(guessPlace('LAPTE 1.5% 1L'), 'fridge');
  assert.equal(guessPlace('MAZARE CONG. 400G'), 'freezer');
  assert.equal(guessPlace('Inghetata vanilie'), 'freezer');
  assert.equal(guessPlace('K. ROSII PAS.500G'), 'pantry');    // tomato paste, not fresh tomatoes
  assert.equal(guessPlace('PASTE PENNE 500G'), 'pantry');
  assert.equal(guessPlace('Ulei floarea soarelui'), 'pantry');
  assert.equal(guessPlace('PUNGA RAFIE'), 'none');
  assert.equal(guessPlace('GARANTIE SGR'), 'none');
  assert.equal(guessPlace('Detergent vase'), 'none');
  assert.equal(guessPlace('ZZZ PRODUS 1'), '');
});

test('remembers your choice, also for another name of the same product', () => {
  const homes = [{ id: 'piept pui 1kg', place: 'freezer' }];
  assert.equal(rememberedPlace('piept pui 1kg', homes), 'freezer');
  assert.equal(rememberedPlace('altceva', homes), '');
  const idx = { byNorm: new Map([['piept pui 1.2kg', { key: 'piept pui 1kg', norms: new Set(['piept pui 1kg', 'piept pui 1.2kg']) }]]) };
  assert.equal(rememberedPlace('piept pui 1.2kg', homes, idx), 'freezer');
});

test('pieces are counted, weighed things count as one', () => {
  assert.deepEqual(stockAmount(2, 'buc'), { qty: 2, size: '' });
  assert.deepEqual(stockAmount(0.854, 'kg'), { qty: 1, size: '0.854 kg' });
  assert.deepEqual(stockAmount('', ''), { qty: 1, size: '' });
});

test('receipt lines: same product joined, remembered places folded, guesses explained', () => {
  const rows = putAwayRows([
    { name: 'MOZZARELLA 125G', norm: 'mozzarella 125g', qty: 1, unit: 'buc' },
    { name: 'MOZZARELLA 125G', norm: 'mozzarella 125g', qty: 1, unit: 'buc' },
    { name: 'LAPTE 1.5% 1L', norm: 'lapte 1.5% 1l', qty: 2, unit: 'buc' },
    { name: 'XYZ', norm: 'xyz', qty: 1, unit: 'buc' },
  ], { homes: [{ id: 'lapte 1.5% 1l', place: 'pantry' }] });
  assert.equal(rows.length, 3);
  assert.equal(rows[0].qty, 2);
  assert.equal(rows[0].place, 'fridge');
  assert.equal(rows[0].known, false);
  assert.equal(rows[1].place, 'pantry');         // your choice wins over the guess
  assert.equal(rows[1].known, true);
  assert.equal(rows[2].place, '');
});

test('adding stock: more of the same, or back after being used up', () => {
  const a = addStock(null, { key: 'lapte', name: 'Lapte', place: 'fridge', qty: 2 }, '2026-12-13');
  assert.equal(a.id, 'fridge|lapte');
  assert.equal(a.qty, 2);
  const b = addStock(a, { key: 'lapte', name: 'Lapte', place: 'fridge', qty: 1 }, '2026-12-14');
  assert.equal(b.qty, 3);
  const c = addStock({ ...b, qty: 0, out: '2026-12-15' }, { key: 'lapte', place: 'fridge', qty: 1 }, '2026-12-16');
  assert.equal(c.qty, 1);
  assert.equal(c.out, '');
  assert.equal(c.name, 'Lapte');
});

test('what the screen shows: counts, use soon, just ran out, search', () => {
  const today = '2026-12-13';
  const stock = [
    { id: '1', key: 'iaurt', name: 'Iaurt', place: 'fridge', qty: 1, added: '2026-12-04' },
    { id: '2', key: 'lapte', name: 'Lapte', place: 'fridge', qty: 2, added: '2026-12-11' },
    { id: '3', key: 'paste', name: 'Paste', place: 'pantry', qty: 2, added: '2026-11-01' },
    { id: '4', key: 'smantana', name: 'Smantana', place: 'fridge', qty: 0, out: '2026-12-12' },
    { id: '5', key: 'unt', name: 'Unt', place: 'fridge', qty: 0, out: '2026-10-01' },
  ];
  const v = inventoryView(stock, today);
  assert.deepEqual(v.counts, { all: 3, pantry: 1, fridge: 2, freezer: 0 });
  assert.deepEqual(v.soon.map((s) => s.id), ['1']);            // the pantry pasta is old but does not go off
  assert.deepEqual(v.rest.map((s) => s.id), ['2', '3']);
  assert.deepEqual(v.ranOut.map((s) => s.id), ['4']);          // used up long ago: not shown
  assert.deepEqual(inventoryView(stock, today, { place: 'pantry' }).rest.map((s) => s.id), ['3']);
  assert.deepEqual(inventoryView(stock, today, { search: 'lap' }).rest.map((s) => s.id), ['2']);
  assert.equal(useSoon(stock[1], today), false);
  assert.equal(unsortedCount([{ items: [1, 2] }, { items: [3] }]), 3);
});

/* ---------- step 2: recipes and meals ---------- */
import { findInStock, stockLabel, cookable, mealsToConfirm } from '../app/js/shop/inventory.js';

const home = [
  { id: 'pantry|fasole boabe 400g', key: 'fasole boabe 400g', name: 'FASOLE BOABE 400G', place: 'pantry', qty: 2, added: '2026-12-10' },
  { id: 'pantry|ceapa rosie', key: 'ceapa rosie', name: 'CEAPA ROSIE', place: 'pantry', qty: 1, added: '2026-12-10' },
  { id: 'freezer|piept pui 1kg', key: 'piept pui 1kg', name: 'PIEPT PUI 1KG', place: 'freezer', qty: 1, added: '2026-12-10' },
  { id: 'fridge|smantana 20%', key: 'smantana 20%', name: 'Smantana 20%', place: 'fridge', qty: 0, out: '2026-12-12' },
  { id: 'fridge|mozzarella 125g', key: 'mozzarella 125g', name: 'MOZZARELLA 125G', place: 'fridge', qty: 1, added: '2026-12-01' },
  { id: 'pantry|k. rosii pas.500g', key: 'k. rosii pas.500g', name: 'K. ROSII PAS.500G', place: 'pantry', qty: 1, added: '2026-12-10' },
];

test('finds recipe ingredients in the inventory', () => {
  assert.equal(findInStock('500 g fasole', home).qty, 2);
  assert.equal(findInStock('2 ceapa', home).have[0].id, 'pantry|ceapa rosie');
  assert.equal(findInStock('piept de pui', home).have[0].place, 'freezer');
  assert.equal(findInStock('boia', home).have.length, 0);
  assert.equal(findInStock('smantana', home).out.id, 'fridge|smantana 20%');   // used up: "ran out" label
  assert.equal(findInStock('mere', home).have.length, 0);                      // short words must match exactly
  assert.equal(stockLabel(findInStock('fasole', home)), '🥫 Pantry · 2');
  assert.equal(stockLabel(findInStock('boia', home)), null);
});

test('finds things by your own name for them (through the products)', () => {
  const g = { key: 'k. rosii pas.500g', norms: new Set(['k. rosii pas.500g']), aliases: [] };
  const idx = { byNorm: new Map([['k. rosii pas.500g', g]]), byAlias: new Map([['pasta tomate', [g]]]), list: [g] };
  assert.equal(findInStock('pasta tomate', home, idx).have[0].id, 'pantry|k. rosii pas.500g');
});

test('recipes sorted by how much is at home', () => {
  const recipes = [
    { name: 'Iahnie', ingredients: ['500 g fasole', '2 ceapa', 'boia', 'pasta de rosii'] },
    { name: 'Omleta', ingredients: ['mozzarella', 'oua'] },
    { name: 'Sarmale', ingredients: ['varza', 'orez'] },
  ];
  const c = cookable(recipes, home, null, '2026-12-13');
  // Both have half at home; Omleta first because its mozzarella has been in the fridge 12 days. Nothing of Sarmale.
  assert.deepEqual(c.map((x) => x.recipe.name), ['Omleta', 'Iahnie']);
  assert.equal(c[0].soon, true);
  assert.equal(c[1].have, 2);
  assert.deepEqual(c[1].missing, ['boia', 'pasta de rosii']);
});

test('meals of the last days to confirm as cooked', () => {
  const meals = [
    { id: 'm1', date: '2026-12-12', name: 'Pui', ingredients: ['piept de pui', 'smantana'] },
    { id: 'm2', date: '2026-12-13', name: 'Today', ingredients: ['fasole'] },             // not over yet
    { id: 'm3', date: '2026-12-01', name: 'Old', ingredients: ['fasole'] },               // too long ago
    { id: 'm4', date: '2026-12-11', name: 'Done', ingredients: ['fasole'], cooked: 'yes' },
    { id: 'm5', date: '2026-12-11', name: 'Nothing at home', ingredients: ['boia'] },
  ];
  const c = mealsToConfirm(meals, home, null, '2026-12-13');
  assert.deepEqual(c.map((x) => x.meal.id), ['m1']);
  assert.deepEqual(c[0].uses.map((u) => u.rec.id), ['freezer|piept pui 1kg']);
});

import { readAmount, showQty } from '../app/js/shop/inventory.js';

test('reads amounts you type, halves too', () => {
  assert.equal(readAmount('2'), 2);
  assert.equal(readAmount('0.5'), 0.5);
  assert.equal(readAmount('0,5'), 0.5);
  assert.equal(readAmount('1/2'), 0.5);
  assert.equal(readAmount('½'), 0.5);
  assert.equal(readAmount('1 1/2'), 1.5);
  assert.equal(readAmount(' 0 '), 0);
  assert.equal(readAmount(''), null);
  assert.equal(readAmount('abc'), null);
  assert.equal(readAmount('1/0'), null);
  assert.equal(readAmount('-1'), null);
  assert.equal(showQty(0.1 + 0.2), '0.3');
  assert.equal(showQty(2), '2');
});


test("today's meals are asked about once their time has passed", () => {
  const meals = [
    { id: 'b', date: '2026-12-13', slot: 'breakfast', name: 'Mic dejun', ingredients: ['fasole'] },
    { id: 'l', date: '2026-12-13', slot: 'lunch', name: 'Pranz', ingredients: ['ceapa'] },
    { id: 'd', date: '2026-12-13', slot: 'dinner', name: 'Cina', ingredients: ['piept de pui'] },
    { id: 'y', date: '2026-12-12', slot: 'dinner', name: 'Ieri', ingredients: ['mozzarella'] },
  ];
  const ids = (hour) => mealsToConfirm(meals, home, null, '2026-12-13', { hour }).map((x) => x.meal.id);
  assert.deepEqual(ids(9), ['y']);                  // morning: only yesterday
  assert.deepEqual(ids(12), ['b', 'y']);            // breakfast from 12:00
  assert.deepEqual(ids(17), ['l', 'b', 'y']);       // lunch from 17:00, newest first
  assert.deepEqual(ids(21), ['d', 'l', 'b', 'y']);  // dinner from 21:00
});
