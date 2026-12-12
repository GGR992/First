// Prepares a photo or screenshot of a receipt for text reading: sensible size, grey, good contrast.

/** Decode a picture file, honouring the phone's rotation info. */
export async function loadBitmap(file) {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    try { return await createImageBitmap(file); } catch {
      throw new Error('This picture format is not supported. Take a screenshot of the receipt, or share it as a JPEG/PNG.');
    }
  }
}

// The reader works best when one printed line is about this many pixels tall (line to line).
const GOOD_PITCH = 50;

/**
 * Width that reads well: small pictures are enlarged, huge ones shrunk (faster, and no less accurate).
 * pitch: distance between printed lines in the original picture (from measure()), 0 when unknown.
 * A small picture with tiny text (an e-receipt screenshot, a cropped photo) is enlarged until the lines are about
 * GOOD_PITCH pixels apart: with the old fixed ×3 the digits 9, 5 and 3 were often confused.
 */
export function targetWidth(w, h, scale = 1, pitch = 0) {
  let t;
  if (h / w > 2.5) t = Math.min(w, 1100);        // long screenshot of a receipt
  else if (w < 1000) {                            // small picture: enlarge
    t = pitch > 0 && pitch < 30 ? Math.min(w * Math.min(5, GOOD_PITCH / pitch), 2200) : Math.min(w * 3, 1400);
  } else t = Math.min(w, 1500);
  t *= scale;                                     // other settings: a little bigger or smaller
  const maxArea = 12e6;                           // phone browsers refuse very large canvases
  if (t * (t * h / w) > maxArea) t = Math.floor(Math.sqrt(maxArea * w / h));
  return Math.max(300, Math.round(t));
}

/**
 * Line distance from the rows of a grey picture: rows with ink repeat every `pitch` rows.
 * Returns the smallest strong repeat (so a name line + barcode line pair is not taken as one line), or 0.
 */
export function linePitch(gray, w, h) {
  const prof = new Float64Array(h);
  for (let y = 0; y < h; y++) {
    let n = 0;
    for (let x = 0, o = y * w; x < w; x++) if (gray[o + x] < 128) n++;
    prof[y] = n;
  }
  let mean = 0;
  for (let y = 0; y < h; y++) mean += prof[y];
  mean /= h || 1;
  for (let y = 0; y < h; y++) prof[y] -= mean;
  const maxLag = Math.min(150, Math.floor(h / 3));
  const corr = new Float64Array(maxLag + 2);
  for (let lag = 4; lag <= maxLag + 1; lag++) {
    let s = 0;
    for (let y = 0; y + lag < h; y++) s += prof[y] * prof[y + lag];
    corr[lag] = s / (h - lag);
  }
  let top = 0;
  for (let lag = 5; lag <= maxLag; lag++) top = Math.max(top, corr[lag]);
  if (top <= 0) return 0;
  for (let lag = 5; lag <= maxLag; lag++) {
    if (corr[lag] >= 0.6 * top && corr[lag] >= corr[lag - 1] && corr[lag] >= corr[lag + 1]) return lag;
  }
  return 0;
}

/** Share of clearly coloured pixels (a pink “COPY” watermark, a red stamp), 0…1. */
export function colourShare(rgba) {
  let n = 0, all = 0;
  for (let i = 0; i < rgba.length; i += 16) {      // every 4th pixel is plenty
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    if (Math.max(r, g, b) - Math.min(r, g, b) > 60) n++;
    all++;
  }
  return all ? n / all : 0;
}

/** Looks at the picture once: line distance and whether it has a coloured overlay. */
export function measure(bitmap) {
  const k = Math.min(1, 1200 / bitmap.width);     // big photos are measured on a smaller copy
  const w = Math.max(1, Math.round(bitmap.width * k)), h = Math.max(1, Math.round(bitmap.height * k));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  g.drawImage(bitmap, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  const gray = new Uint8ClampedArray(w * h);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) gray[j] = Math.max(d[i], d[i + 1], d[i + 2]);
  const p = linePitch(gray, w, h);
  return { pitch: p ? p / k : 0, colour: colourShare(d) };
}

/** Otsu's method: the grey level that best separates ink from paper. */
export function otsu(gray) {
  const hist = new Uint32Array(256);
  for (let j = 0; j < gray.length; j++) hist[gray[j]]++;
  let sum = 0;
  for (let k = 0; k < 256; k++) sum += k * hist[k];
  let sB = 0, wB = 0, best = -1, th = 128;
  for (let k = 0; k < 256; k++) {
    wB += hist[k];
    if (!wB) continue;
    const wF = gray.length - wB;
    if (!wF) break;
    sB += k * hist[k];
    const v = wB * wF * (sB / wB - (sum - sB) / wF) ** 2;
    if (v > best) { best = v; th = k; }
  }
  return th;
}

/**
 * mode: 'lum' ordinary grey (switches to 'max' by itself when the picture has a coloured overlay)
 *       · 'red' ignores red/pink stamps and watermarks · 'max' ignores any colour overlay
 * stretch: stretch the contrast so faint print gets darker
 * sharp: turn every pixel black or white (crisp edges for small, blurry print such as e-receipt screenshots)
 * scale: multiplies the working size (default 1)
 * info: the result of measure(bitmap), when known
 */
export function prepare(bitmap, { mode = 'lum', stretch = false, sharp = false, scale = 1, info = null, canvas = null } = {}) {
  const w = targetWidth(bitmap.width, bitmap.height, scale, info?.pitch || 0);
  const h = Math.round(bitmap.height * w / bitmap.width);
  if (mode === 'lum' && info?.colour > 0.02) mode = 'max';
  const c = canvas || document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  g.drawImage(bitmap, 0, 0, w, h);
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  const gray = new Uint8ClampedArray(w * h);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) {
    const r = d[i], gg = d[i + 1], b = d[i + 2];
    gray[j] = mode === 'red' ? r : mode === 'max' ? Math.max(r, gg, b) : 0.299 * r + 0.587 * gg + 0.114 * b;
  }
  if (stretch) {
    const hist = new Uint32Array(256);
    for (let j = 0; j < gray.length; j++) hist[gray[j]]++;
    let acc = 0, lo = 0, hi = 255;
    for (let k = 0; k < 256; k++) { acc += hist[k]; if (acc > gray.length * 0.005) { lo = k; break; } }   // darkest 0.5%: ink
    acc = 0;
    for (let k = 255; k >= 0; k--) { acc += hist[k]; if (acc > gray.length * 0.2) { hi = k; break; } }       // paper = the lightest fifth
    const span = Math.max(40, hi - lo);
    for (let j = 0; j < gray.length; j++) gray[j] = Math.max(0, Math.min(255, (gray[j] - lo) * 255 / span));
  }
  if (sharp) {
    const th = otsu(gray);
    for (let j = 0; j < gray.length; j++) gray[j] = gray[j] > th ? 255 : 0;
  }
  for (let i = 0, j = 0; i < d.length; i += 4, j++) { d[i] = d[i + 1] = d[i + 2] = gray[j]; d[i + 3] = 255; }
  g.putImageData(img, 0, 0);
  return c;
}
