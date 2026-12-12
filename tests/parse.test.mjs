// Receipt reading: each shop's profile, reading mistakes that get repaired, and a receipt edited by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReceipt, recheck, detectProfile, cleanLines } from '../app/js/receipts/parse.js';
import * as F from './fixtures.mjs';

const brief = (r) => r.items.map((i) => [i.name, i.qty, i.unit, i.unitPrice, i.amount, i.discount]);

test('Kaufland (PDF text)', () => {
  const r = parseReceipt(F.KAUFLAND);
  assert.equal(r.profile.id, 'kaufland');
  assert.equal(r.store, 'Kaufland');
  assert.equal(r.date, '2026-11-20');
  assert.equal(r.time, '18:05');
  assert.equal(r.total, 48.83);
  assert.deepEqual(brief(r), [
    ['PIEPT DE PUI', 0.512, 'kg', 30, 15.36, 0],      // weighed: the price per kg is worked out
    ['LAPTE 3,5% 1L', 2, 'buc', 5.49, 10.98, 0],
    ['IAURT GRECESC 400G', 1, 'buc', 9.99, 9.99, 0],
    ['SPALATOR VASE 500ML', 1, 'buc', 12.5, 12.5, 0],
  ]);
  assert.deepEqual(r.items.map((i) => i.section), ['Carne/ Autoservire carne', 'Lactate', 'Lactate', 'Casa mea']);
  assert.deepEqual(r.items.map((i) => i.vat), [11, 11, 11, 21]);   // the printed letter is turned into the rate
  assert.equal(r.check, 'ok');
  assert.equal(r.score, 0);
  assert.equal(r.payment, 'Card');
  assert.equal(r.receiptNo, '10042');
  assert.equal(r.branch, 'Store 1234');
});

test('Sezamo (delivery note): long names, delivery/tip/credits kept apart from the items', () => {
  const r = parseReceipt(F.SEZAMO);
  assert.equal(r.profile.id, 'sezamo');
  assert.equal(r.date, '2026-11-05');
  assert.equal(r.time, '17:00');
  assert.deepEqual(brief(r), [
    ['Farm Eggs Size M 10pcs', 1, 'buc', 12, 12, 0],
    ['Fresh Mozzarella Cheese with Basil and Cherry Tomatoes 125g', 2, 'buc', 5.5, 11, 0],
    ['Pork Sausages', 0.4, 'kg', 40, 16, 0],
  ]);
  assert.equal(r.adjust, 4.99);            // 9.99 delivery + 5.00 tip − 10.00 credits
  assert.equal(r.total, 43.99);
  assert.equal(r.itemsNet, 39);
  assert.equal(r.check, 'ok');
  assert.equal(r.receiptNo, '1000000001');
  assert.equal(r.score, 0);
});

test('Lidl: quantity before the item, discounts after it, VAT letters, total from the payments', () => {
  const r = parseReceipt(F.LIDL);
  assert.equal(r.profile.id, 'lidl');
  assert.equal(r.date, '2026-11-20');
  assert.equal(r.time, '18:05');
  assert.equal(r.branch, 'Strada Exemplu 10');
  assert.equal(r.items.length, 6);
  assert.deepEqual(brief(r).slice(0, 5), [
    ['Paine alba', 1, 'buc', 6.49, 6.49, 0],
    ['Banane', 0.93, 'kg', 6.99, 6.5, 0],
    ['Iaurt natural', 2, 'buc', 3.99, 7.98, 0],
    ['Clementine cu frunze', 1.35, 'kg', 7.99, 10.79, 2.7],
    ['BUC_Antricot manzat', 0.417, 'kg', 126.9, 52.92, 11.26],
  ]);
  assert.equal(r.items[4].norm, 'antricot manzat');   // the same product is spelled the same on every receipt
  assert.equal(r.items[3].net, 8.09);
  assert.equal(r.total, 85.71);
  assert.equal(r.itemsNet, 85.71);
  assert.deepEqual(r.items.map((i) => i.vat), [11, 11, 11, 11, 11, 21]);
  assert.equal(r.payment, 'Card');
  assert.equal(r.check, 'ok');
  assert.equal(r.score, 0);
});

test('Lidl with reading mistakes: repaired so the lines add up, and the repairs are reported', () => {
  const r = parseReceipt(F.LIDL_MISREAD);
  assert.equal(r.items.length, 6, 'no phantom line for "B,930 KG x 6,99"');
  assert.equal(r.items[1].qty, 0.93);
  assert.equal(r.items[5].qty, 1);
  assert.equal(r.total, 85.71, 'the misread big TOTAL (329,71) is outvoted by the subtotal and the card payments');
  assert.equal(r.check, 'ok');
  assert.equal(r.score, 0);
  const fixed = r.issues.filter((i) => i.type === 'fixed');
  assert.ok(fixed.length >= 2, 'each repair is listed so the person can glance at it');
  assert.ok(r.items.filter((i) => i.fixed).length >= 2);
});

test('Mega Image: name first, then quantity × unit price; barcode and discount lines', () => {
  const r = parseReceipt(F.MEGA);
  assert.equal(r.profile.id, 'mega');
  assert.equal(r.date, '2026-11-06');
  assert.equal(r.time, '16:42');
  assert.equal(r.receiptNo, '000123');
  assert.deepEqual(brief(r), [
    ['BANANE', 0.98, 'kg', 5.99, 5.87, 0.5],
    ['PORTOCALE PLASA', 1.25, 'kg', 6.49, 8.11, 0],
    ['PUNGA LEGUME RUCTE', 1, 'buc', 0.19, 0.19, 0],
  ]);
  assert.equal(r.items[2].code, '5941234567890');
  assert.equal(r.total, 13.67);
  assert.equal(r.check, 'ok');
  assert.equal(r.score, 0);
});

test('Mega Image with reading mistakes: wrong digits are repaired from the arithmetic and the card slip', () => {
  const r = parseReceipt(F.MEGA_MISREAD);
  assert.equal(r.total, 13.67);
  assert.equal(r.items.length, 3);
  assert.equal(r.items[0].unitPrice, 5.99);
  assert.equal(r.items[2].amount, 0.19);
  assert.equal(r.check, 'ok');
  assert.equal(r.score, 0);
  assert.ok(r.issues.some((i) => i.type === 'fixed'));
});

test('Mega e-receipt with a watermark: lines whose price was not read are kept and flagged, so the picture is read again', () => {
  const r = parseReceipt(F.MEGA_COPY_BAD);
  assert.equal(r.profile.id, 'mega');
  // (GARANTIE is lost: its barcode was misread too, so nothing shows it was an item)
  assert.deepEqual(r.items.map((i) => i.name), ['COCA COLA ZR ZR', 'CIUPERCI FEL', 'HOCHLAND MOZZA3', 'CHIPES ULEI MAS160']);
  assert.ok(r.items.slice(0, 3).every((i) => i.missing && i.amount === 0));
  assert.equal(r.total, 54.12, 'the card slip gives the total');
  assert.equal(r.issues.filter((i) => i.type === 'missing').length, 3);
  assert.ok(r.score > 0, 'a reading like this must never count as good');
});

test('Mega e-receipt: a space inside a price and a 9 read as 5 are repaired', () => {
  const r = parseReceipt(F.MEGA_COPY);
  assert.deepEqual(r.items.map((i) => [i.name, i.amount, i.discount]), [
    ['COCA COLA ZR ZR 2L', 11.99, 0],
    ['GARANTIE AMBALAJ', 0.5, 0],
    ['CIUPERCI FELIATE', 6.29, 0],
    ['HOCHLAND MOZZA300G', 19.69, 0],
    ['CHIPS ULEI MAS160', 16.19, 0.54],
  ]);
  assert.equal(r.items[2].code, '52023361545€', 'a barcode with a stray last character is still a barcode');
  assert.match(r.items[0].fixed, /11\.95/);
  assert.equal(r.total, 54.12);
  assert.equal(r.date, '2026-12-12');
  assert.equal(r.check, 'ok');
  assert.equal(r.score, 0);
});

test('a look-alike digit is not "repaired" when two lines could be the wrong one', () => {
  const r = parseReceipt(F.MEGA_COPY.map((l) => l.replace('0,50', '0,59')));   // 11,95 and 0,59: two candidates
  assert.notEqual(r.check, 'ok');
  assert.ok(r.score > 0);
});

test('a total that only comes from the items is not trusted for a picture', () => {
  const r = parseReceipt(['MEGA IMAGE', 'PAINE 4,50', 'LAPTE 7,99', 'TOTAL', 'DATA 12.12.26 ORA 10:00']);
  assert.equal(r.totalSource, 'items');
  assert.ok(r.score > 0);
});

test('A shop without a profile still gives a usable reading', () => {
  const r = parseReceipt(F.FRESHMART);
  assert.equal(r.profile.id, 'generic');
  assert.equal(r.profile.known, false);
  assert.equal(r.storeGuess, 'FRESHMART SRL');
  assert.equal(r.date, '2026-12-10');
  assert.equal(r.time, '09:30');
  assert.equal(r.total, 42.59);
  assert.deepEqual(r.items.map((i) => [i.name, i.amount]), [['Lapte 1L', 7.49], ['Paine alba', 4.2], ['Mere rosii', 7], ['Detergent lichid', 23.9]]);
  assert.equal(r.items[2].qty, 2, '"2 x 3,50" belongs to the next item');
  assert.equal(r.check, 'ok');
});

test('a profile can be forced (the person picks the shop)', () => {
  const r = parseReceipt(F.FRESHMART, { profileId: 'lidl' });
  assert.equal(r.profile.id, 'lidl');
});

test('profile detection', () => {
  assert.equal(detectProfile(F.KAUFLAND.join('\n')).id, 'kaufland');
  assert.equal(detectProfile(F.SEZAMO.join('\n')).id, 'sezamo');
  assert.equal(detectProfile(F.LIDL.join('\n')).id, 'lidl');
  assert.equal(detectProfile(F.MEGA.join('\n')).id, 'mega');
  assert.equal(detectProfile(F.FRESHMART.join('\n')).id, 'generic');
});

test('a receipt edited by hand is checked again', () => {
  const r = parseReceipt(F.KAUFLAND);
  const edit = { ...r, total: String(r.total), items: r.items.map((i) => ({ ...i })) };
  assert.equal(recheck(edit).check, 'ok');
  edit.items[3].amount = 13.5;                       // a price typed wrongly
  const bad = recheck(edit);
  assert.equal(bad.check, 'mismatch');
  assert.equal(bad.diff, -1);
  edit.items[3].discount = 1;                        // …and a discount that explains the difference
  assert.equal(recheck(edit).check, 'ok');
  edit.total = '';
  assert.equal(recheck(edit).check, 'unknown');
  assert.ok(recheck({ ...edit, items: [] }).issues.some((i) => i.type === 'no-items'));
});

test('empty and strange input never throws', () => {
  for (const input of [[], [''], ['hello', 'world'], ['TOTAL'], ['1,000 BUC x'], ['Lei', 'TOTAL 5,00'], ['-', '---', '***']]) {
    const r = parseReceipt(input);
    assert.ok(Array.isArray(r.items) && Array.isArray(r.issues));
  }
  assert.equal(parseReceipt([]).check, 'unknown');
  assert.equal(parseReceipt(null).items.length, 0);
});

test('shuffled garbage never throws (200 random receipts)', () => {
  let seed = 12345;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const pool = [...F.LIDL, ...F.KAUFLAND, ...F.SEZAMO, ...F.MEGA, ...F.FRESHMART, 'x', '0,00', '--', 'B,930 KG x 6,99', '99999999999'];
  for (let n = 0; n < 200; n++) {
    const picked = Array.from({ length: 5 + Math.floor(rnd() * 40) }, () => pool[Math.floor(rnd() * pool.length)]);
    const r = parseReceipt(picked);
    assert.ok(Number.isFinite(r.score));
    for (const it of r.items) assert.ok(Number.isFinite(it.amount) && Number.isFinite(it.qty), JSON.stringify(it));
  }
});

test('cleanLines removes blanks and invisible characters', () => {
  assert.deepEqual(cleanLines(['  a  b ', '', '​x', '   ']), ['a b', 'x']);
});
