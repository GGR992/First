// Shop › Meal planner: what to cook this week, recipes to reuse, and their ingredients straight onto the shopping list.
import { esc, todayISO } from '../util.js';
import { weekStart, weekDays, addDays, parseIngredient } from '../shop/insights.js';
import { normName } from '../receipts/names.js';
import { openSheet, shareNote, addToList, plural, undoAdds, listSnapshot } from './shop-common.js';

const SLOTS = [
  { id: 'breakfast', label: 'Breakfast', icon: '🍳' },
  { id: 'lunch', label: 'Lunch', icon: '🥪' },
  { id: 'dinner', label: 'Dinner', icon: '🍽️' },
  { id: 'snack', label: 'Snack', icon: '🍎' },
];
const SLOT = new Map(SLOTS.map((s, i) => [s.id, { ...s, i }]));
let week = null;                      // Monday of the week shown (null: this week)

const thisMonday = () => weekStart(todayISO());
const shown = () => week || thisMonday();
const dayLabel = (iso, opts = { weekday: 'long', day: 'numeric', month: 'short' }) => new Date(`${iso}T12:00`).toLocaleDateString('en-GB', opts);
const linesOf = (text) => String(text || '').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 60);
const recipeNamed = (ctx, name) => ctx.shop.all('recipes').find((r) => normName(r.name) === normName(name)) || null;
const mealsIn = (ctx, mon) => { const end = addDays(mon, 6); return ctx.shop.all('meals').filter((m) => m.date >= mon && m.date <= end); };

/* ---------- the week ---------- */

function mealRow(m) {
  const s = SLOT.get(m.slot) || SLOT.get('dinner');
  const n = m.ingredients?.length || 0;
  return `<li><button type="button" class="ml-meal" data-action="ml-edit" data-id="${esc(m.id)}">
    <span class="ml-ico" aria-hidden="true">${s.icon}</span>
    <span class="ml-main"><span class="ml-name">${esc(m.name)}</span>
      <small>${s.label}${n ? ` · ${plural(n, 'ingredient')}` : ''}${m.listed ? ' · <span class="good-text">✓ on the list</span>' : ''}</small></span>
  </button></li>`;
}

function dayBlock(d, meals, today) {
  meals.sort((a, b) => (SLOT.get(a.slot)?.i ?? 9) - (SLOT.get(b.slot)?.i ?? 9));
  return `<div class="ml-day${d === today ? ' today' : ''}${d < today ? ' past' : ''}">
    <div class="ml-day-head"><b>${dayLabel(d)}</b>${d === today ? '<span class="count">Today</span>' : ''}
      <button type="button" class="icon-btn sm ml-add" data-action="ml-add" data-date="${d}" aria-label="Plan a meal on ${dayLabel(d)}">＋</button></div>
    ${meals.length ? `<ul class="ml-meals">${meals.map(mealRow).join('')}</ul>` : ''}
  </div>`;
}

function recipesCard(ctx) {
  const recipes = ctx.shop.all('recipes').sort((a, b) => a.name.localeCompare(b.name));
  if (!recipes.length) return '<p class="hint">Meals saved as recipes appear here, ready to plan again with one tap.</p>';
  return `<div class="card flush"><div class="card-head pad"><h2>Recipes <span class="count">${recipes.length}</span></h2></div>
    <ul class="ml-recipes">${recipes.map((r) => `<li class="ml-recipe">
      <button type="button" class="ml-main" data-action="ml-recipe" data-id="${esc(r.id)}"><span class="ml-name">${esc(r.name)}</span>
        <small>${r.ingredients?.length ? plural(r.ingredients.length, 'ingredient') : 'No ingredients yet'}</small></button>
      <button type="button" class="btn sm" data-action="ml-plan" data-id="${esc(r.id)}">Plan</button></li>`).join('')}</ul></div>`;
}

export function render(ctx) {
  const mon = shown();
  const days = weekDays(mon);
  const today = todayISO();
  const meals = mealsIn(ctx, mon);
  const unlisted = meals.filter((m) => !m.listed && m.ingredients?.length && m.date >= today);
  const before = mealsIn(ctx, addDays(mon, -7));
  const range = `${dayLabel(days[0], { day: 'numeric', month: 'short' })} – ${dayLabel(days[6], { day: 'numeric', month: 'short' })}`;
  return `<section class="stack">
    <div class="week-nav">
      <button type="button" class="icon-btn" data-action="ml-week" data-step="-1" aria-label="Previous week">‹</button>
      <div class="week-label"><b>${range}</b>${mon === thisMonday() ? '<small>This week</small>' : '<button type="button" class="link-btn" data-action="ml-week" data-step="0">Back to this week</button>'}</div>
      <button type="button" class="icon-btn" data-action="ml-week" data-step="1" aria-label="Next week">›</button>
    </div>
    ${unlisted.length ? `<button type="button" class="btn primary block" data-action="ml-list-week">＋ Put the ingredients of ${plural(unlisted.length, 'meal')} on the list</button>` : ''}
    <div class="card flush ml-week">${days.map((d) => dayBlock(d, meals.filter((m) => m.date === d), today)).join('')}</div>
    ${!meals.length && before.length ? `<button type="button" class="btn block" data-action="ml-copy-week">Copy last week’s ${plural(before.length, 'meal')}</button>` : ''}
    ${recipesCard(ctx)}
    ${shareNote(ctx, 'the meal plan')}
  </section>`;
}

/* ---------- ingredients onto the shopping list ---------- */

/** Puts the ingredients of these meals on the list (skipping what is already there). Undo-able. */
function listMeals(ctx, meals) {
  const added = [], flagged = [];
  const before = listSnapshot(ctx);
  let skipped = 0;
  ctx.shop.batch(() => {
    for (const m of meals) {
      for (const line of m.ingredients || []) {
        const { name, qty } = parseIngredient(line);
        const it = name && addToList(ctx, { name, qty, note: `for ${m.name}`, src: 'meal' });
        if (it) added.push(it.id); else skipped++;
      }
      if (!m.listed) { ctx.shop.patch('meals', m.id, { listed: true }); flagged.push(m.id); }
    }
  });
  const undo = () => ctx.shop.batch(() => {
    undoAdds(ctx, before, added);
    flagged.forEach((id) => ctx.shop.patch('meals', id, { listed: false }));
  });
  if (!added.length) ctx.toast(skipped ? 'Everything is already on the list' : 'No ingredients to add');
  else ctx.toast(`Added ${plural(added.length, 'item')} to the list${skipped ? ` (${skipped} already there)` : ''}`, { undo });
}

/* ---------- planning a meal ---------- */

function openMeal(ctx, meal, defaults = {}) {
  const editing = Boolean(meal);
  const m = meal || { date: defaults.date || todayISO(), slot: defaults.slot || 'dinner', name: defaults.name || '', ingredients: defaults.ingredients || [] };
  const recipes = ctx.shop.all('recipes').sort((a, b) => a.name.localeCompare(b.name));
  const known = recipeNamed(ctx, m.name);
  const { form } = openSheet({
    title: editing ? 'Edit meal' : 'Plan a meal',
    body: `<div class="row2">
        <label class="field"><span>Day</span><input type="date" name="date" value="${esc(m.date)}" required></label>
        <label class="field"><span>Meal</span><select name="slot">${SLOTS.map((s) => `<option value="${s.id}" ${s.id === m.slot ? 'selected' : ''}>${s.label}</option>`).join('')}</select></label>
      </div>
      <label class="field"><span>What</span><input name="name" value="${esc(m.name)}" list="ml-recipe-names" maxlength="80" placeholder="e.g. Chicken soup" required autocomplete="off"></label>
      <datalist id="ml-recipe-names">${recipes.map((r) => `<option value="${esc(r.name)}"></option>`).join('')}</datalist>
      <label class="field"><span>Ingredients <small>(one per line, e.g. “500 g minced meat”)</small></span>
        <textarea name="ingredients" rows="5" maxlength="3000">${esc((m.ingredients || []).join('\n'))}</textarea></label>
      <label class="opt-row"><input type="checkbox" name="remember" ${known ? '' : 'checked'}><span data-remember>${known ? 'Update the saved recipe' : 'Save as a recipe for next time'}</span></label>
      <label class="opt-row"><input type="checkbox" name="tolist" ${m.listed ? 'disabled' : ''}><span>${m.listed ? '✓ The ingredients are on the shopping list' : 'Put the ingredients on the shopping list'}</span></label>`,
    submit: editing ? 'Save' : 'Add to the plan',
    del: editing ? 'Delete' : '',
    focus: editing ? '' : 'name',
    onSubmit(f, showError) {
      const name = f.name.value.trim();
      if (!f.date.value) { showError('Choose the day'); return false; }
      if (!name) { showError('Write what you will cook'); return false; }
      const ingredients = linesOf(f.ingredients.value);
      ctx.shop.batch(() => {
        const changed = !meal || meal.ingredients?.join('\n') !== ingredients.join('\n');
        const saved = ctx.shop.put('meals', { ...(meal || {}), date: f.date.value, slot: f.slot.value, name, ingredients, listed: Boolean(meal?.listed && !changed) });
        if (f.remember.checked) {
          const r = recipeNamed(ctx, name);
          if (r) ctx.shop.patch('recipes', r.id, { name, ingredients });
          else ctx.shop.put('recipes', { name, ingredients, slot: f.slot.value });
        }
        if (f.tolist.checked && ingredients.length) setTimeout(() => listMeals(ctx, [ctx.shop.get('meals', saved.id)]), 0);
      });
      if (!f.tolist.checked) ctx.toast(editing ? 'Meal saved' : `Planned for ${dayLabel(f.date.value, { weekday: 'long' })}`);
      return true;
    },
    onDelete() {
      const copy = ctx.shop.del('meals', meal.id);
      ctx.toast(`Removed ${meal.name}`, { undo: () => ctx.shop.put('meals', copy) });
      return true;
    },
  });
  // Choosing a saved recipe fills in its ingredients.
  const f = form.elements;
  f.name.addEventListener('change', () => {
    const r = recipeNamed(ctx, f.name.value);
    form.querySelector('[data-remember]').textContent = r ? 'Update the saved recipe' : 'Save as a recipe for next time';
    f.remember.checked = !r;
    if (r && !f.ingredients.value.trim()) f.ingredients.value = (r.ingredients || []).join('\n');
  });
}

function openRecipe(ctx, r) {
  openSheet({
    title: 'Recipe',
    body: `<label class="field"><span>Name</span><input name="name" value="${esc(r.name)}" maxlength="80" required autocomplete="off"></label>
      <label class="field"><span>Ingredients <small>(one per line)</small></span><textarea name="ingredients" rows="7" maxlength="3000">${esc((r.ingredients || []).join('\n'))}</textarea></label>`,
    del: 'Delete',
    extra: [{ label: 'Plan it', onClick: () => { setTimeout(() => planRecipe(ctx, r), 0); return true; } }],
    onSubmit(f, showError) {
      const name = f.name.value.trim();
      if (!name) { showError('Give the recipe a name'); return false; }
      ctx.shop.patch('recipes', r.id, { name, ingredients: linesOf(f.ingredients.value) });
      return true;
    },
    onDelete() {
      const copy = ctx.shop.del('recipes', r.id);
      ctx.toast(`Deleted ${r.name}`, { undo: () => ctx.shop.put('recipes', copy) });
      return true;
    },
  });
}

/** A day in the week shown for a new meal: today when it is in that week, otherwise its Monday. */
function defaultDay() {
  const mon = shown(), today = todayISO();
  return today >= mon && today <= addDays(mon, 6) ? today : mon;
}

function planRecipe(ctx, r) {
  openMeal(ctx, null, { date: defaultDay(), slot: r.slot || 'dinner', name: r.name, ingredients: r.ingredients || [] });
}

export const actions = {
  'ml-week'(el, ctx) {
    const step = Number(el.dataset.step);
    week = step === 0 ? null : addDays(shown(), 7 * step);
    if (week === thisMonday()) week = null;
    ctx.render();
  },
  'ml-add'(el, ctx) { openMeal(ctx, null, { date: el.dataset.date }); },
  'ml-edit'(el, ctx) { const m = ctx.shop.get('meals', el.dataset.id); if (m) openMeal(ctx, m); },
  'ml-list-week'(el, ctx) {
    const today = todayISO();
    listMeals(ctx, mealsIn(ctx, shown()).filter((m) => !m.listed && m.ingredients?.length && m.date >= today));
  },
  'ml-copy-week'(el, ctx) {
    const from = mealsIn(ctx, addDays(shown(), -7));
    const ids = [];
    ctx.shop.batch(() => from.forEach((m) => {
      const { id, u, ...rest } = m;
      ids.push(ctx.shop.put('meals', { ...rest, date: addDays(m.date, 7), listed: false }).id);
    }));
    ctx.toast(`Copied ${plural(ids.length, 'meal')}`, { undo: () => ctx.shop.batch(() => ids.forEach((id) => ctx.shop.del('meals', id))) });
  },
  'ml-recipe'(el, ctx) { const r = ctx.shop.get('recipes', el.dataset.id); if (r) openRecipe(ctx, r); },
  'ml-plan'(el, ctx) { const r = ctx.shop.get('recipes', el.dataset.id); if (r) planRecipe(ctx, r); },
};
