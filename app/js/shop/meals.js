// Meal planner helpers that do not touch the screen (so they can be tested): which meals you have not had for a while.
import { normName } from '../receipts/names.js';
import { daysBetween } from './insights.js';

/**
 * Meals worth having again: things you ate before (or saved as recipes) that you have not had for at least
 * `minDays` days and that are not already planned from today on.
 * meals: the planned meals [{ date, slot, name, ingredients }], recipes: [{ name, ingredients, slot }].
 * slot: the meal being planned ('dinner', …): meals usually eaten then come first.
 * Returns [{ name, ingredients, slot, last, ago, times }], `last`/`ago` empty/null for a recipe never planned.
 */
export function mealsToRevisit({ meals = [], recipes = [], today, slot = '', minDays = 14, limit = 8 }) {
  const byName = new Map();
  const entry = (name) => {
    const key = normName(name);
    if (!key) return null;
    if (!byName.has(key)) byName.set(key, { name: String(name).trim(), ingredients: [], slots: {}, last: '', times: 0, planned: false, recipe: false });
    return byName.get(key);
  };
  for (const m of meals) {
    const e = entry(m.name);
    if (!e || !m.date) continue;
    if (m.date >= today) { e.planned = true; continue; }
    e.times++;
    if (m.slot) e.slots[m.slot] = (e.slots[m.slot] || 0) + 1;
    if (m.date > e.last) { e.last = m.date; e.name = String(m.name).trim(); if (m.ingredients?.length) e.ingredients = m.ingredients; }
  }
  for (const r of recipes) {
    const e = entry(r.name);
    if (!e) continue;
    e.recipe = true;
    e.name = String(r.name).trim();
    if (r.ingredients?.length) e.ingredients = r.ingredients;
    if (r.slot && !e.times) e.slots[r.slot] = (e.slots[r.slot] || 0) + 1;
  }
  const out = [];
  for (const e of byName.values()) {
    if (e.planned) continue;
    const ago = e.last ? daysBetween(e.last, today) : null;
    if (ago !== null && ago < minDays) continue;
    if (ago === null && !e.recipe) continue;
    const usual = Object.entries(e.slots).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    out.push({ name: e.name, ingredients: e.ingredients, slot: usual, last: e.last, ago, times: e.times });
  }
  // Same kind of meal first, then the longest ago; recipes never planned come after the ones you had before.
  const fits = (x) => (!slot || !x.slot || x.slot === slot ? 0 : 1);
  out.sort((a, b) => fits(a) - fits(b) || (a.ago === null) - (b.ago === null) || (b.ago ?? 0) - (a.ago ?? 0) || a.name.localeCompare(b.name));
  return out.slice(0, limit);
}

/** "3 weeks ago" style text for a number of days. */
export function agoText(days) {
  if (days == null) return 'not planned yet';
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  if (days < 365) return `${Math.round(days / 30)} months ago`;
  const y = Math.round(days / 365);
  return y === 1 ? 'a year ago' : `${y} years ago`;
}
