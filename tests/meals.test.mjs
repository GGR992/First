// Meal planner: which meals you have not had for a while. All meals here are invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mealsToRevisit, agoText } from '../app/js/shop/meals.js';

const today = '2026-12-12';
const meals = [
  { date: '2026-10-01', slot: 'dinner', name: 'Sarmale', ingredients: ['1 kg varza'] },
  { date: '2026-11-02', slot: 'dinner', name: 'sarmale', ingredients: [] },
  { date: '2026-09-10', slot: 'dinner', name: 'Pizza' },
  { date: '2026-12-20', slot: 'dinner', name: 'Pizza' },               // already planned again
  { date: '2026-12-08', slot: 'dinner', name: 'Ciorba' },              // had it this week
  { date: '2026-08-01', slot: 'breakfast', name: 'Clatite' },
  { date: '2026-11-20', slot: 'lunch', name: 'Paste' },
];
const recipes = [
  { name: 'Sarmale', ingredients: ['1 kg varza', '500 g carne tocata'] },
  { name: 'Tocana', ingredients: ['ciuperci'], slot: 'dinner' },        // never planned
];

test('suggests old meals, oldest first, the chosen kind of meal first', () => {
  const got = mealsToRevisit({ meals, recipes, today, slot: 'dinner' });
  assert.deepEqual(got.map((x) => x.name), ['Sarmale', 'Tocana', 'Clatite', 'Paste']);
  const s = got[0];
  assert.equal(s.last, '2026-11-02');
  assert.equal(s.ago, 40);
  assert.equal(s.times, 2);
  assert.deepEqual(s.ingredients, ['1 kg varza', '500 g carne tocata']);   // the saved recipe wins
  assert.equal(got[1].ago, null);
});

test('leaves out meals had recently or already planned', () => {
  const names = mealsToRevisit({ meals, recipes, today }).map((x) => x.name);
  assert.ok(!names.includes('Pizza'));
  assert.ok(!names.includes('Ciorba'));
  assert.deepEqual(mealsToRevisit({ meals, recipes, today, slot: 'breakfast' })[0].name, 'Clatite');
  assert.deepEqual(mealsToRevisit({ meals, recipes, today, minDays: 30 }).map((x) => x.name).includes('Paste'), false);
});

test('ago text', () => {
  assert.equal(agoText(null), 'not planned yet');
  assert.equal(agoText(15), '2 weeks ago');
  assert.equal(agoText(40), '6 weeks ago');
  assert.equal(agoText(100), '3 months ago');
  assert.equal(agoText(400), 'a year ago');
});
