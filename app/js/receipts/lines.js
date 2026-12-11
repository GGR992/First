// Rebuilds the printed lines of a PDF page from the pieces of text pdf.js reports (each with a position).
// Gaps between pieces become spaces, so columns ("name ........ price") stay apart like on paper.

/** items: pdf.js text items [{ str, transform:[a,b,c,d,x,y], width, height }] -> array of line strings, top to bottom. */
export function linesFromItems(items) {
  const cells = [];
  for (const it of items || []) {
    if (!it || typeof it.str !== 'string' || !it.str.trim()) continue;   // spaces are recovered from the gaps
    cells.push({ s: it.str, x: it.transform[4], y: it.transform[5], w: it.width || 0, h: Math.abs(it.height) || Math.abs(it.transform[3]) || 8 });
  }
  cells.sort((a, b) => b.y - a.y || a.x - b.x);

  const rows = [];
  for (const c of cells) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row.y - c.y) <= Math.max(1.5, 0.4 * row.h)) row.cells.push(c);
    else rows.push({ y: c.y, h: c.h, cells: [c] });
  }

  return rows.map((row) => {
    row.cells.sort((a, b) => a.x - b.x);
    let out = '', end = null, charW = 0;
    for (const c of row.cells) {
      if (end !== null) {
        const gap = c.x - end;
        if (gap > charW * 0.25) out += ' '.repeat(Math.max(1, Math.round(gap / (charW || c.h * 0.5))));
      }
      out += c.s;
      end = c.x + c.w;
      charW = c.w / Math.max(1, c.s.length) || c.h * 0.5;
    }
    return out.replace(/\s+$/, '');
  }).filter(Boolean);
}

/** Text that clearly looks like a receipt layer (not just a scanned picture with a few stray letters). */
export const hasUsableText = (lines) => lines.join('').replace(/\s/g, '').length >= 40;
