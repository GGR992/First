// Helpers to compare product names across stores and receipts (used for price comparison later).

/** "BUC_Antricot mânzat (500g)" -> "antricot manzat". Same product, written the same way, in every store. */
export function normName(name) {
  return String(name || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')      // ă â î ș ț -> a a i s t
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')                            // (notes)
    .replace(/^(?:[a-z]{2,4}|\d{3,5})_/, '')               // store codes in front: "BUC_", "1001_"
    .replace(/[^a-z0-9%.,&/\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Unit written on a receipt -> 'buc' | 'kg' | 'l' | 'g' | ''. */
export function normUnit(u) {
  const s = String(u || '').toLowerCase().replace(/[^a-z]/g, '');
  if (!s) return '';
  if (/^(buc|bucati|bucata|bc|pcs|pc|x)$/.test(s)) return 'buc';
  if (/^(kg|kgs|kilo|kilogram)$/.test(s)) return 'kg';
  if (/^(l|lt|litri|litru|liter|litre)$/.test(s)) return 'l';
  if (s === 'g') return 'g';
  return s;
}

// Letters that text recognition often swaps. Digits are never touched, so sizes (1.5 vs 3.5) and prices stay exact.
const LOOKALIKE = new Set(['il', 'li', 'ce', 'ec', 'co', 'oc', 'uv', 'vu', 'nh', 'hn']);

/**
 * A name that was probably misread: it is one or two look-alike letters away from a name saved from an earlier
 * receipt of the same shop. Returns that earlier name, or null (also when two names fit: no guessing).
 * norm: normalized name read now; known: Map(normalized -> name) of earlier receipts.
 */
export function snapName(norm, known) {
  if (!known?.size || !norm || norm.length < 6 || known.has(norm)) return null;
  let hit = null;
  for (const [k, shown] of known) {
    if (k.length !== norm.length) continue;
    let diff = 0, ok = true;
    for (let i = 0; i < k.length && ok; i++) {
      if (k[i] === norm[i]) continue;
      if (++diff > 2 || !LOOKALIKE.has(k[i] + norm[i])) ok = false;
    }
    if (ok && diff) { if (hit) return null; hit = shown; }
  }
  return hit;
}
