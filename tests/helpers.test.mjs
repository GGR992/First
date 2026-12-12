// Small helpers: numbers, names, text from PDF pieces, and the "same product" matching.
import test from 'node:test';
import assert from 'node:assert/strict';
import { toNum, r2 } from '../app/js/receipts/parse.js';
import { normName, normUnit, snapName } from '../app/js/receipts/names.js';
import { linesFromItems, hasUsableText } from '../app/js/receipts/lines.js';
import { targetWidth, linePitch, otsu } from '../app/js/receipts/image.js';

test('numbers as printed on receipts', () => {
  assert.equal(toNum('14,99'), 14.99);
  assert.equal(toNum('1.234,50'), 1234.5);
  assert.equal(toNum('0.578'), 0.578);
  assert.equal(toNum('-0,10'), -0.1);
  assert.ok(Number.isNaN(toNum('abc')));
  assert.equal(r2(1.005), 1.01);
  assert.equal(r2(-1.005), -1.01);
});

test('product names are compared without shop codes, accents, notes and case', () => {
  assert.equal(normName('BUC_Antricot mânzat (500g)'), 'antricot manzat');
  assert.equal(normName('1001_Clementine cu frunze kg'), 'clementine cu frunze kg');
  assert.equal(normName('Lapte UHT 3,5%'), 'lapte uht 3,5%');
  assert.equal(normName('  Țuică  de   prună '), 'tuica de pruna');
  assert.equal(normName(null), '');
  assert.equal(normName('Lapte 1L'), normName('LAPTE 1l'));
});

test('units', () => {
  assert.equal(normUnit('BUC'), 'buc');
  assert.equal(normUnit('Kg'), 'kg');
  assert.equal(normUnit('litri'), 'l');
  assert.equal(normUnit(''), '');
});

test('a misread name is matched with an earlier receipt only for look-alike letters', () => {
  const known = new Map([['lapte zuzu 1l', 'Lapte Zuzu 1L'], ['iaurt grecesc 400g', 'Iaurt grecesc 400g'], ['lapte zuzu 3l', 'Lapte Zuzu 3L']]);
  assert.equal(snapName('iapte zuzu 1l', known), 'Lapte Zuzu 1L', 'l read as i');
  assert.equal(snapName('laote zuzu 1l', known), null, 'p/o are not look-alikes: no guess');
  assert.equal(snapName('iaurt grecesc 400g', known), null, 'already the same: nothing to fix');
  assert.equal(snapName('lapte zuzu 2l', known), null, 'digits are never changed (1l / 3l are different products)');
  assert.equal(snapName('iaurt grecesc 4o0g', known), null, 'a digit read as a letter is not touched here');
  assert.equal(snapName('ab', known), null, 'too short to guess');
  assert.equal(snapName('iapte zuzu 1l', new Map()), null);
  // two earlier names fit equally well: do not guess
  const twins = new Map([['lapte zuzu 1l', 'A'], ['iapte zuzu 1l', 'B']]);
  assert.equal(snapName('iapte zuzu 1i', twins), null);
});

test('PDF text pieces are put back into printed lines', () => {
  const piece = (str, x, y, width, height = 10) => ({ str, width, height, transform: [1, 0, 0, 1, x, y] });
  const lines = linesFromItems([
    piece('TOTAL', 10, 100, 30), piece('153,93', 200, 100, 36),     // same line, far apart
    piece('Plată card', 10, 88, 55), piece('153,93', 200, 88, 36),
    piece('Preț RON', 10, 130, 40),                                  // higher on the page = earlier
    piece('   ', 60, 130, 5),                                        // blanks are ignored
  ]);
  assert.equal(lines.length, 3);
  assert.equal(lines[0], 'Preț RON');
  assert.match(lines[1], /^TOTAL\s{3,}153,93$/);
  assert.match(lines[2], /^Plată card\s{3,}153,93$/);
  assert.equal(hasUsableText(['a', 'b']), false);
  assert.equal(hasUsableText(['x'.repeat(50)]), true);
});

test('pictures are scaled to a size that reads well', () => {
  assert.equal(targetWidth(1170, 7591), 1100, 'long screenshot');
  assert.equal(targetWidth(420, 413), 1260, 'small picture is enlarged');
  assert.equal(targetWidth(4000, 3000), 1500, 'big photo is shrunk');
  assert.ok(targetWidth(1170, 7591, 1.3) > 1100);
  assert.ok(targetWidth(100, 100) >= 300);
  assert.equal(targetWidth(420, 474, 1, 12), 1750, 'tiny print is enlarged until lines are about 50 px apart');
  assert.equal(targetWidth(420, 474, 1, 40), 1260, 'big print in a small picture: as before');
  assert.equal(targetWidth(4000, 3000, 1, 12), 1500, 'big photos are not affected');
});

test('line distance and ink/paper split of a picture', () => {
  // 10 text lines, 12 px apart, each 7 px tall, with a barcode-style second line every other row
  const w = 50, h = 130, gray = new Uint8ClampedArray(w * h).fill(255);
  for (let line = 0; line < 10; line++) for (let y = 3; y < 10; y++) for (let x = 5; x < (line % 2 ? 30 : 45); x++) gray[(line * 12 + y) * w + x] = 20;
  assert.equal(linePitch(gray, w, h), 12);
  assert.equal(linePitch(new Uint8ClampedArray(w * h).fill(255), w, h), 0, 'blank picture');
  const two = Uint8ClampedArray.from([...Array(50).fill(30), ...Array(50).fill(220)]);
  const th = otsu(two);
  assert.ok(th >= 30 && th < 220);
});
