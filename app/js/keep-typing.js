// Keeps what the person typed when the screen is drawn again by a background update (a sync with the Google Sheet).
// Without this, a search or a name box went blank again: the refresh replaced the boxes with new, empty ones.
// Before the refresh: remember every box whose text was changed (and which box had the cursor).
// After it: put the text back in the new boxes, tell them it changed (so a search filters its list again),
// and give the cursor back to the box that had it.

const SKIP = new Set(['hidden', 'file', 'checkbox', 'radio', 'button', 'submit', 'reset', 'image']);

function fields(root) {
  return [...root.querySelectorAll('input, textarea, select')].filter((el) => !(el.tagName === 'INPUT' && SKIP.has(el.type)));
}

/** A name for a box that stays the same when the screen is drawn again. */
function keys(list) {
  const seen = new Map();
  return list.map((el) => {
    const d = el.dataset;
    const base = [el.tagName, el.id, el.name, el.form?.id, d.f, d.x, d.filter, d.pickAmount, d.ruleColor, el.getAttribute('aria-label')].join('|');
    const n = seen.get(base) || 0;
    seen.set(base, n + 1);
    return `${base}#${n}`;
  });
}

const changed = (el) => (el.tagName === 'SELECT'
  ? [...el.options].some((o) => o.selected !== o.defaultSelected)
  : el.value !== el.defaultValue);

/** Call before the screen is replaced. */
export function rememberTyping(root) {
  const list = fields(root);
  const ks = keys(list);
  const values = new Map();
  let focus = null;
  list.forEach((el, i) => {
    if (changed(el)) values.set(ks[i], el.value);
    if (el === document.activeElement) {
      let start = null, end = null;
      try { start = el.selectionStart; end = el.selectionEnd; } catch { /* some boxes (date, number) have no cursor position */ }
      focus = { key: ks[i], start, end };
    }
  });
  return { values, focus };
}

/** Call after the new screen is in place (and its event listeners are attached). */
export function restoreTyping(root, saved) {
  if (!saved || (!saved.values.size && !saved.focus)) return;
  const list = fields(root);
  const ks = keys(list);
  list.forEach((el, i) => {
    const k = ks[i];
    if (saved.values.has(k) && !changed(el)) {
      el.value = saved.values.get(k);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (saved.focus?.key === k) {
      el.focus({ preventScroll: true });
      if (saved.focus.start != null) { try { el.setSelectionRange(saved.focus.start, saved.focus.end); } catch { /* no cursor position */ } }
    }
  });
}
