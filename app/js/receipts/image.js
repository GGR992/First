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

/** Width that reads well: small pictures are enlarged, huge ones shrunk (faster, and no less accurate). */
export function targetWidth(w, h, scale = 1) {
  let t;
  if (h / w > 2.5) t = Math.min(w, 1100);        // long screenshot of a receipt
  else if (w < 1000) t = Math.min(w * 3, 1400);  // small picture: enlarge
  else t = Math.min(w, 1500);
  t *= scale;                                     // other settings: a little bigger or smaller
  const maxArea = 12e6;                           // phone browsers refuse very large canvases
  if (t * (t * h / w) > maxArea) t = Math.floor(Math.sqrt(maxArea * w / h));
  return Math.max(300, Math.round(t));
}

/**
 * mode: 'lum' ordinary grey · 'red' ignores red/pink stamps and watermarks · 'max' ignores any colour overlay
 * stretch: stretch the contrast so faint print gets darker
 * scale: multiplies the working size (default 1)
 */
export function prepare(bitmap, { mode = 'lum', stretch = false, scale = 1, canvas = null } = {}) {
  const w = targetWidth(bitmap.width, bitmap.height, scale);
  const h = Math.round(bitmap.height * w / bitmap.width);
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
  for (let i = 0, j = 0; i < d.length; i += 4, j++) { d[i] = d[i + 1] = d[i + 2] = gray[j]; d[i + 3] = 255; }
  g.putImageData(img, 0, 0);
  return c;
}
