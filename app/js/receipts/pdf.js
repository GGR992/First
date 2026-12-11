// Reads receipts that arrive as PDF (shop apps, e-mailed receipts). Most have real text inside, which is exact.
import { linesFromItems, hasUsableText } from './lines.js';

const BASE = new URL('../../vendor/pdfjs/', import.meta.url).href;
let pdfjs = null;

async function loadPdfjs() {
  if (!pdfjs) {
    pdfjs = await import(BASE + 'pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = BASE + 'pdf.worker.min.mjs';
  }
  return pdfjs;
}

/** { lines, doc }: the printed lines of every page, in order. `lines` is empty when the PDF is only a picture. */
export async function readPdfText(file) {
  const lib = await loadPdfjs();
  const data = new Uint8Array(await file.arrayBuffer());
  let doc;
  try {
    doc = await lib.getDocument({ data, isEvalSupported: false }).promise;
  } catch (e) {
    throw new Error(e?.name === 'PasswordException' ? 'This PDF is password protected.' : 'Could not open this PDF.');
  }
  const lines = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    lines.push(...linesFromItems(tc.items));
  }
  return { lines, doc, usable: hasUsableText(lines) };
}

/** Draws PDF pages to canvases (for scanned PDFs, which then go through the picture reader). */
export async function renderPdfPages(doc, { width = 1400, maxPages = 4 } = {}) {
  const out = [];
  for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
    const page = await doc.getPage(i);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: width / base.width });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await page.render({ canvasContext: canvas.getContext('2d'), canvas, viewport }).promise;
    out.push(canvas);
  }
  return out;
}
