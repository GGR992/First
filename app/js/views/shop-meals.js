// Shop › Meal planner: what to cook this week, recipes to reuse, and their ingredients straight onto the shopping list.
import { esc, todayISO } from '../util.js';
import { weekStart, weekDays, addDays, parseIngredient } from '../shop/insights.js';
import { normName } from '../receipts/names.js';
import { mealsToRevisit, agoText } from '../shop/meals.js';
import { findInStock, stockLabel, cookable, mealsToConfirm, placeInfo, readAmount, showQty, leaveInStock, usedGuess } from '../shop/inventory.js';
import { openSheet, shareNote, addToList, onList, plural, undoAdds, listSnapshot, insights } from './shop-common.js';

const SLOTS = [
  { id: 'breakfast', label: 'Breakfast', head: 'Breakfast', icon: '🍳' },
  { id: 'lunch', label: 'Lunch', head: 'Lunch', icon: '🥪' },
  { id: 'dinner', label: 'Dinner', head: 'Dinner', icon: '🍽️' },
  { id: 'snack', label: 'Snack', head: 'Snacks', icon: '🍎' },
];
const SLOT = new Map(SLOTS.map((s, i) => [s.id, { ...s, i }]));
let week = null;                      // Monday of the week shown (null: this week)

const thisMonday = () => weekStart(todayISO());
const shown = () => week || thisMonday();
const dayLabel = (iso, opts = { weekday: 'long', day: 'numeric', month: 'short' }) => new Date(`${iso}T12:00`).toLocaleDateString('en-GB', opts);
const linesOf = (text) => String(text || '').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 60);
const recipeNamed = (ctx, name) => ctx.shop.all('recipes').find((r) => normName(r.name) === normName(name)) || null;
const mealsIn = (ctx, mon) => { const end = addDays(mon, 6); return ctx.shop.all('meals').filter((m) => m.date >= mon && m.date <= end); };

/* ---------- the week: a table, days down the side and the meals across ---------- */

function mealChip(m) {
  return `<button type="button" class="ml-chip${m.listed ? ' listed' : ''}" data-action="ml-edit" data-id="${esc(m.id)}"
    title="${esc(m.name)}${m.listed ? ' (ingredients on the list)' : ''}"><span>${esc(m.name)}${m.listed ? '<span class="good-text" aria-label="ingredients on the list"> ✓</span>' : ''}</span></button>`;
}

function dayRow(d, meals, today) {
  const cls = [d === today && 'today', d < today && 'past'].filter(Boolean).join(' ');
  const cells = SLOTS.map((s) => {
    const here = meals.filter((m) => (SLOT.has(m.slot) ? m.slot : 'dinner') === s.id);
    const add = `<button type="button" class="ml-cell-add${here.length ? ' more' : ''}" data-action="ml-add" data-date="${d}" data-slot="${s.id}"
      aria-label="Plan ${s.label.toLowerCase()} on ${dayLabel(d)}">＋</button>`;
    return `<td>${here.map(mealChip).join('')}${add}</td>`;
  }).join('');
  return `<tr${cls ? ` class="${cls}"` : ''}><th scope="row"><span class="ml-wd">${dayLabel(d, { weekday: 'short' })}</span>
    <span class="ml-dn">${dayLabel(d, { day: 'numeric' })}</span>${d === today ? '<span class="ml-today">Today</span>' : ''}</th>${cells}</tr>`;
}

function weekTable(days, meals, today) {
  return `<div class="card flush ml-week"><table class="ml-table">
    <colgroup><col class="ml-col-day">${SLOTS.map(() => '<col>').join('')}</colgroup>
    <thead><tr><th scope="col" aria-label="Day"></th>${SLOTS.map((s) => `<th scope="col"><span aria-hidden="true">${s.icon}</span>${s.head}</th>`).join('')}</tr></thead>
    <tbody>${days.map((d) => dayRow(d, meals.filter((m) => m.date === d), today)).join('')}</tbody>
  </table></div>`;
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

/* ---------- with the inventory: what you can cook, and what you cooked ---------- */

const haveStock = (ctx) => ctx.shop.all('stock').some((x) => x.qty > 0);

function cookCard(ctx) {
  if (!haveStock(ctx)) return '';
  const list = cookable(ctx.shop.all('recipes'), ctx.shop.all('stock'), insights(ctx).idx, todayISO());
  if (!list.length) return '';
  return `<div class="card ml-cook"><h2>🏠 Cook with what you have</h2>
    <p class="hint left">Your recipes, sorted by how much of them is already at home.</p>
    <ul class="ml-cook-list">${list.map((c) => `<li>
      <div class="ml-cook-head"><b>${esc(c.recipe.name)}</b><span class="good-text">${c.have === c.total ? `All ${c.total} ✓` : `${c.have} of ${c.total}`}</span></div>
      <small class="hint left">${c.missing.length ? `Missing: ${esc(c.missing.join(', '))}` : 'Everything is at home'}${c.soon ? ' · uses something to eat soon' : ''}</small>
      <div class="ml-bar"><div style="width:${Math.round((c.have / c.total) * 100)}%"></div></div>
      <div class="btn-row"><button type="button" class="btn sm" data-action="ml-plan" data-id="${esc(c.recipe.id)}">📅 Plan it</button>
        ${c.missing.length ? `<button type="button" class="btn sm" data-action="ml-missing" data-id="${esc(c.recipe.id)}">＋ Missing to list</button>` : ''}</div>
    </li>`).join('')}</ul></div>`;
}

// One thing the meal used: tick it to take it out, and change how much was used or is left.
function useRow(rec, guess = 1) {
  const have = Number(rec.qty) || 0;
  const used = Math.min(guess, have);
  const id = esc(rec.id);
  return `<div class="ml-use" data-have="${have}">
    <label class="opt-row"><input type="checkbox" value="${id}" checked>
      <span>${esc(rec.name)}</span><span class="tag">${placeInfo(rec.place).icon} have ${showQty(have)}</span></label>
    <div class="ml-amt">
      <label>Used <input type="text" inputmode="decimal" autocomplete="off" data-x="ml-used|${id}" value="${showQty(used)}" aria-label="How much ${esc(rec.name)} you used"></label>
      <label>Left <input type="text" inputmode="decimal" autocomplete="off" data-x="ml-left|${id}" value="${showQty(have - used)}" aria-label="How much ${esc(rec.name)} is left"></label>
    </div>
  </div>`;
}

function confirmCards(ctx) {
  if (!haveStock(ctx)) return '';
  const today = todayISO();
  return mealsToConfirm(ctx.shop.all('meals'), ctx.shop.all('stock'), insights(ctx).idx, today).slice(0, 2).map(({ meal, uses }) => `
    <div class="card ml-confirm" data-meal="${esc(meal.id)}">
      <h2>🍳 ${esc(dayLabel(meal.date, { weekday: 'short' }))}: ${esc(meal.name)}</h2>
      <p class="hint left">Did you cook it? Take what you used out of the inventory:</p>
      ${uses.map((u) => useRow(u.rec, usedGuess(u.line))).join('')}
      <p class="hint left ml-amt-hint">Change "used" or "left" if it was different. Halves are fine: 0.5 or 1/2.</p>
      <div class="btn-row"><button type="button" class="btn sm" data-action="ml-cooked" data-id="${esc(meal.id)}" data-v="no">Not cooked</button>
        <button type="button" class="btn sm primary grow" data-action="ml-cooked" data-id="${esc(meal.id)}" data-v="yes">Yes, update the inventory</button></div>
    </div>`).join('');
}

/** "Used" and "Left" follow each other: what you had = used + left. */
export function mount(root) {
  root.querySelectorAll('.ml-confirm .ml-use').forEach((row) => {
    const have = Number(row.dataset.have) || 0;
    const used = row.querySelector('[data-x^="ml-used|"]');
    const left = row.querySelector('[data-x^="ml-left|"]');
    const tick = row.querySelector('input[type=checkbox]');
    const follow = (from, to) => () => {
      const n = readAmount(from.value);
      from.classList.toggle('bad', from.value.trim() !== '' && n === null);
      if (n === null) return;
      to.value = showQty(Math.max(0, have - n));
      to.classList.remove('bad');
      tick.checked = true;
    };
    used.addEventListener('input', follow(used, left));
    left.addEventListener('input', follow(left, used));
  });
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
    ${confirmCards(ctx)}
    ${weekTable(days, meals, today)}
    ${!meals.length && before.length ? `<button type="button" class="btn block" data-action="ml-copy-week">Copy last week’s ${plural(before.length, 'meal')}</button>` : ''}
    ${cookCard(ctx)}
    ${recipesCard(ctx)}
    ${shareNote(ctx, 'the meal plan')}
  </section>`;
}

/* ---------- ingredients onto the shopping list ---------- */

/**
 * Asks which ingredients of these meals to put on the list (some may already be in the pantry), then adds the ticked
 * ones (skipping what is already there). Undo-able.
 */
function listMeals(ctx, meals) {
  const rows = [];
  const stock = ctx.shop.all('stock');
  const tracked = stock.some((x) => x.qty > 0);
  const idx = insights(ctx).idx;
  for (const m of meals) {
    for (const line of m.ingredients || []) {
      const { name, qty } = parseIngredient(line);
      if (name) rows.push({ meal: m, line, name, qty, there: Boolean(onList(ctx, name)), home: findInStock(line, stock, idx) });
    }
  }
  if (!rows.length) { ctx.toast('No ingredients to add'); return; }
  const groups = meals.filter((m) => rows.some((r) => r.meal === m));
  const tag = (r) => {
    if (r.there) return '';
    const have = stockLabel(r.home);
    if (have) return `<span class="tag${r.home.have[0].place === 'freezer' ? ' blue' : ''}">${esc(have)}</span>`;
    if (r.home.out) return '<span class="tag warn">Ran out</span>';
    return tracked ? '<span class="tag warn">Not at home</span>' : '';
  };
  const box = (r, i) => `<label class="opt-row ml-ing${r.there ? ' there' : ''}"><input type="checkbox" name="ing" value="${i}" ${r.there ? 'disabled' : r.home.have.length ? '' : 'checked'}>
    <span>${esc(r.line)}${r.there ? ' <small>already on the list</small>' : ''}</span>${tag(r)}</label>`;
  const { form } = openSheet({
    title: 'Which ingredients do you need?',
    body: `<p class="hint left">${tracked ? 'Things in your inventory start unticked. Tick them if you want to buy more anyway.' : 'Untick what you already have at home.'} Only the ticked ones go on the shopping list.</p>
      <div class="ml-ing-tools"><button type="button" class="chip" data-all="1">Tick all</button><button type="button" class="chip" data-all="0">Untick all</button></div>
      ${groups.map((m) => `<fieldset class="ml-ing-group"><legend>${esc(m.name)} <small>${dayLabel(m.date, { weekday: 'short', day: 'numeric', month: 'short' })}</small></legend>
        ${rows.map((r, i) => (r.meal === m ? box(r, i) : '')).join('')}</fieldset>`).join('')}`,
    submit: 'Add to the list',
    onSubmit(f) {
      const picked = [...form.querySelectorAll('input[name="ing"]:checked')].map((x) => rows[Number(x.value)]);
      addRows(ctx, picked, groups);
      return true;
    },
  });
  const submit = form.querySelector('button[type="submit"]');
  const count = () => {
    const n = form.querySelectorAll('input[name="ing"]:checked').length;
    submit.textContent = n ? `Add ${plural(n, 'item')} to the list` : 'Add nothing (I have everything)';
  };
  form.addEventListener('change', count);
  form.querySelectorAll('[data-all]').forEach((b) => b.addEventListener('click', () => {
    form.querySelectorAll('input[name="ing"]:not(:disabled)').forEach((x) => { x.checked = b.dataset.all === '1'; });
    count();
  }));
  count();
}

/** Adds the chosen ingredient rows and marks the meals as done (their ingredients are sorted out). */
function addRows(ctx, picked, meals) {
  const added = [], flagged = [];
  const before = listSnapshot(ctx);
  let skipped = 0;
  ctx.shop.batch(() => {
    for (const r of picked) {
      const it = addToList(ctx, { name: r.name, qty: r.qty, note: `for ${r.meal.name}`, src: 'meal' });
      if (it) added.push(it.id); else skipped++;
    }
    for (const m of meals) if (!m.listed) { ctx.shop.patch('meals', m.id, { listed: true }); flagged.push(m.id); }
  });
  const undo = () => ctx.shop.batch(() => {
    undoAdds(ctx, before, added);
    flagged.forEach((id) => ctx.shop.patch('meals', id, { listed: false }));
  });
  if (!added.length) ctx.toast(skipped ? 'Everything is already on the list' : 'Nothing added: you have everything', { undo });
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
      ${editing ? '' : '<div class="ml-suggest" data-suggest hidden></div>'}
      <datalist id="ml-recipe-names">${recipes.map((r) => `<option value="${esc(r.name)}"></option>`).join('')}</datalist>
      <label class="field"><span>Ingredients <small>(one per line, e.g. “500 g minced meat”)</small></span>
        <textarea name="ingredients" rows="5" maxlength="3000">${esc((m.ingredients || []).join('\n'))}</textarea></label>
      <label class="opt-row"><input type="checkbox" name="remember" ${known ? '' : 'checked'}><span data-remember>${known ? 'Update the saved recipe' : 'Save as a recipe for next time'}</span></label>
      <label class="opt-row"><input type="checkbox" name="tolist" ${m.listed ? 'disabled' : ''}><span>${m.listed ? '✓ The ingredients are on the shopping list' : 'Put the ingredients on the shopping list (you choose which)'}</span></label>`,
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
  const nameChanged = () => {
    const r = recipeNamed(ctx, f.name.value);
    form.querySelector('[data-remember]').textContent = r ? 'Update the saved recipe' : 'Save as a recipe for next time';
    f.remember.checked = !r;
    if (r && !f.ingredients.value.trim()) f.ingredients.value = (r.ingredients || []).join('\n');
  };
  f.name.addEventListener('change', nameChanged);
  if (editing) return;

  // "Haven't had it in a while": meals from before (and saved recipes) to bring back, tap one to fill it in.
  const box = form.querySelector('[data-suggest]');
  let picks = [];
  const showSuggestions = () => {
    picks = f.name.value.trim() ? [] : mealsToRevisit({ meals: ctx.shop.all('meals'), recipes, today: todayISO(), slot: f.slot.value });
    box.hidden = !picks.length;
    box.innerHTML = picks.length ? `<span class="ml-suggest-head">💡 Haven't had it in a while</span>
      <div class="chips-wrap">${picks.map((p, i) => `<button type="button" class="chip ml-pick" data-pick="${i}">${esc(p.name)} <small>${agoText(p.ago)}</small></button>`).join('')}</div>` : '';
  };
  box.addEventListener('click', (e) => {
    const p = picks[Number(e.target.closest('[data-pick]')?.dataset.pick)];
    if (!p) return;
    f.name.value = p.name;
    f.ingredients.value = (p.ingredients || []).join('\n');
    nameChanged();
    showSuggestions();
  });
  f.name.addEventListener('input', showSuggestions);
  f.slot.addEventListener('change', showSuggestions);
  showSuggestions();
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
  'ml-add'(el, ctx) { openMeal(ctx, null, { date: el.dataset.date, slot: el.dataset.slot }); },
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
  'ml-missing'(el, ctx) {
    const r = ctx.shop.get('recipes', el.dataset.id);
    if (!r) return;
    const stock = ctx.shop.all('stock'), idx = insights(ctx).idx;
    const before = listSnapshot(ctx);
    const added = [];
    ctx.shop.batch(() => {
      for (const line of r.ingredients || []) {
        if (findInStock(line, stock, idx).have.length) continue;
        const { name, qty } = parseIngredient(line);
        const it = name && addToList(ctx, { name, qty, note: `for ${r.name}`, src: 'meal' });
        if (it) added.push(it.id);
      }
    });
    ctx.toast(added.length ? `Added ${plural(added.length, 'item')} to the list` : 'They are already on the list', added.length ? { undo: () => undoAdds(ctx, before, added) } : {});
  },
  'ml-cooked'(el, ctx) {
    const m = ctx.shop.get('meals', el.dataset.id);
    if (!m) return;
    if (el.dataset.v !== 'yes') {
      ctx.shop.patch('meals', m.id, { cooked: 'no' });
      ctx.toast(`${m.name}: not cooked`, { undo: () => ctx.shop.patch('meals', m.id, { cooked: '' }) });
      return;
    }
    // Ticked rows: what is left of each (what you typed under "Left").
    const rows = [...(el.closest('.ml-confirm')?.querySelectorAll('.ml-use') || [])]
      .filter((r) => r.querySelector('input[type=checkbox]')?.checked);
    const changes = [];
    for (const r of rows) {
      const s = ctx.shop.get('stock', r.querySelector('input[type=checkbox]').value);
      if (!s) continue;
      const box = r.querySelector('[data-x^="ml-left|"]');
      const left = readAmount(box?.value);
      if (left === null) { box?.classList.add('bad'); box?.focus(); ctx.toast(`Write how much ${s.name} is left (a number, like 0.5)`); return; }
      if (left !== Number(s.qty)) changes.push({ s, left });
    }
    const before = changes.map((c) => c.s);
    const today = todayISO();
    ctx.shop.batch(() => {
      for (const { s, left } of changes) ctx.shop.put('stock', leaveInStock(s, left, today));
      ctx.shop.patch('meals', m.id, { cooked: 'yes' });
    });
    ctx.toast(before.length ? `Updated ${plural(before.length, 'item')} in the inventory` : `${m.name}: cooked`, {
      undo: () => ctx.shop.batch(() => { before.forEach((s) => ctx.shop.put('stock', s)); ctx.shop.patch('meals', m.id, { cooked: '' }); }),
    });
  },
};
