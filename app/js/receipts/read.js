// From a file (PDF, photo, screenshot) to a parsed receipt.
//   PDF with text      -> the printed text is used as it is (exact).
//   Picture / scanned  -> read on this device; if the result does not add up, try other settings and keep the best.
import { parseReceipt } from './parse.js';
import { loadBitmap, prepare, measure } from './image.js';
import { withOcr, recognize } from './ocr.js';
import { readPdfText, renderPdfPages } from './pdf.js';

// Reading settings tried in turn until the receipt adds up.
const VARIANTS = [
  { id: 'plain', mode: 'lum', psm: 6, stretch: false },
  { id: 'sharp', mode: 'max', psm: 6, stretch: true, sharp: true },   // black-or-white: small or blurry print (e-receipt screenshots)
  { id: 'contrast', mode: 'red', psm: 4, stretch: true },   // also removes red/pink stamps like “COPY”
  { id: 'bright', mode: 'max', psm: 6, stretch: true },
];

// “Read again with other settings”: a second set that differs in size, colour handling and layout analysis.
const OTHER = [
  { id: 'big', mode: 'lum', psm: 6, stretch: true, scale: 1.3 },
  { id: 'crisp', mode: 'max', psm: 6, stretch: true, sharp: true, scale: 1.15 },
  { id: 'small', mode: 'red', psm: 6, stretch: false, scale: 0.75 },
  { id: 'column', mode: 'max', psm: 4, stretch: true, scale: 1 },
];

const better = (a, b) => !b
  || a.parsed.score < b.parsed.score
  || (a.parsed.score === b.parsed.score && a.parsed.items.length > b.parsed.items.length);

export const isPdf = (file) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');

/**
 * Returns { parsed, lines, source: 'pdf'|'ocr', tries }.
 * onProgress({ pct, msg }) keeps the screen informed. profileId forces a store's rules.
 * round: 0 = usual settings, 1 = the other set (odd rounds use it), for a picture that did not read well.
 */
export async function readReceiptFile(file, { onProgress, profileId, isCancelled = () => false, round = 0 } = {}) {
  const say = (msg, pct) => onProgress?.({ msg, pct });
  let canvases = null;

  if (isPdf(file)) {
    say('Opening the PDF…', 5);
    const pdf = await readPdfText(file);
    if (pdf.usable) {
      const parsed = parseReceipt(pdf.lines, { profileId });
      return { parsed, lines: pdf.lines, source: 'pdf', tries: 1 };
    }
    say('This PDF is a picture, reading it like a photo…', 10);
    canvases = await renderPdfPages(pdf.doc);
  }

  const bitmap = canvases ? null : await loadBitmap(file);
  let info = null;
  try { info = bitmap ? measure(bitmap) : null; } catch { info = null; }   // line size and colour overlay; reading works without it
  let best = null, tries = 0;
  await withOcr(onProgress, async (worker) => {
    for (const v of round % 2 ? OTHER : VARIANTS) {
      if (isCancelled()) break;
      tries++;
      if (tries > 1) say('Checking again with other settings…', 50);
      let text = '', conf = 0;
      if (canvases) {
        for (const c of canvases) {
          const r = await recognize(worker, prepare(c, v), v);
          text += r.text + '\n';
          conf += r.confidence / canvases.length;
        }
      } else {
        const r = await recognize(worker, prepare(bitmap, { ...v, info }), v);
        text = r.text; conf = r.confidence;
      }
      const lines = text.split('\n');
      const attempt = { parsed: parseReceipt(lines, { profileId }), lines, conf, variant: v.id };
      if (better(attempt, best)) best = attempt;
      if (attempt.parsed.score === 0) break;   // adds up: no need to try again
    }
  });
  bitmap?.close?.();
  if (!best) throw new Error('Cancelled');
  return { parsed: best.parsed, lines: best.lines, source: 'ocr', tries, variant: best.variant };
}
