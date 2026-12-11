// Reads text from a picture on this device (Tesseract compiled to WebAssembly; nothing is uploaded anywhere).
// The reader files live in /vendor/tesseract. They are downloaded the first time a picture is read
// (about 6 MB: engine + Romanian language data) and then kept by the browser.

const BASE = new URL('../../vendor/tesseract/', import.meta.url).href;
let lib = null;

async function loadLib() {
  if (!lib) {
    const m = await import(BASE + 'tesseract.esm.min.js');
    lib = m.createWorker ? m : m.default;
  }
  return lib;
}

// How far along each stage is, as a share of the whole job (for the progress bar).
const STAGES = {
  'loading tesseract core': [0, 0.15, 'Loading the reader…'],
  'initializing tesseract': [0.15, 0.2, 'Loading the reader…'],
  'loading language traineddata': [0.2, 0.4, 'Loading the language data…'],
  'initializing api': [0.4, 0.45, 'Getting ready…'],
  'recognizing text': [0.45, 1, 'Reading the receipt…'],
};

/** Runs fn(worker) with a ready reader and always shuts it down afterwards (frees memory on phones). */
export async function withOcr(onProgress, fn) {
  const T = await loadLib();
  let worker;
  try {
    worker = await T.createWorker('ron', 1, {
      workerPath: BASE + 'worker.min.js',
      corePath: BASE + 'core',
      langPath: BASE + 'lang',
      gzip: true,
      workerBlobURL: false,
      logger: (m) => {
        const s = STAGES[m.status];
        if (s && onProgress) onProgress({ pct: Math.round((s[0] + (s[1] - s[0]) * (m.progress || 0)) * 100), msg: s[2] });
      },
    });
  } catch (e) {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    throw new Error(offline
      ? 'The reader has to be downloaded once (about 6 MB). Connect to the internet and try again.'
      : `Could not start the reader: ${e?.message || e}`);
  }
  try {
    return await fn(worker);
  } finally {
    worker.terminate().catch(() => {});
  }
}

/** psm 6 = one block of text (best for receipts), 4 = one column of text of varying size. */
export async function recognize(worker, canvas, { psm = 6 } = {}) {
  await worker.setParameters({ tessedit_pageseg_mode: String(psm), preserve_interword_spaces: '1' });
  const { data } = await worker.recognize(canvas);
  return { text: data.text || '', confidence: data.confidence || 0 };
}
