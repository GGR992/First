/**
 * Home Budget – Google Sheets API  (script version 4)
 * ---------------------------------------------------------------
 * HOW TO USE (details in SETUP.md):
 *   1. Create a Google Sheet (or open the one you already use).
 *   2. Extensions → Apps Script → delete everything → paste this file.
 *   3. The app can paste it for you with your secret already filled in.
 *   4. Deploy → New deployment → Web app → Execute as: Me, Who has access: Anyone.
 *
 * What it does:
 *   • "DB_Transactions" tab (created automatically if missing):
 *       A Date | B Month | C Description | D Category | E Amount |
 *       F Payer | G Type | H ID | I Status
 *     Status: Active = still to pay · Hidden / Inactive = paid.
 *   • "App_Settings" tab (created automatically): shared settings such as the
 *     people's names, categories and colours, so every phone sees the same.
 *   • "DB_Receipts" and "DB_ReceiptItems" tabs (created automatically, only when you
 *     add a receipt in the app): one row per shopping receipt and one row per item on it,
 *     ready for comparing prices between shops.
 *   • "DB_Shop" tab (created automatically, only when you first use the shopping list,
 *     meal planner or the other Shop sections): one row per list item, planned meal,
 *     recipe and Shop choice, shared between your phones.
 *
 * Only these tabs are touched. Other tabs are never modified.
 */

// Leave as is when the script was created from inside the sheet (Extensions → Apps Script).
// Only if you made a standalone script, put the spreadsheet ID here
// (the long part of the sheet's address between /d/ and /edit).
const SHEET_ID = 'PASTE_SPREADSHEET_ID_HERE';

// A long secret only you know. The app must send the same one.
const SECRET = 'PASTE_YOUR_SECRET_HERE';

// Usually no need to change anything below.
const TAB = 'DB_Transactions';
const SETTINGS_TAB = 'App_Settings';
const RECEIPTS_TAB = 'DB_Receipts';
const ITEMS_TAB = 'DB_ReceiptItems';
const SHOP_TAB = 'DB_Shop';
const COLS = 9;
const SCRIPT_VERSION = 4;
const HEADER = ['Date', 'Month', 'Description', 'Category', 'Amount', 'Payer', 'Type', 'ID', 'Status'];
const RECEIPT_HEADER = ['Date', 'Time', 'Store', 'Total', 'Items', 'Payment', 'Branch', 'Adjustments', 'Note', 'Check', 'Receipt no.', 'Source', 'Added', 'ID'];
const ITEM_HEADER = ['Date', 'Store', 'Item', 'Qty', 'Unit', 'Unit price', 'Amount', 'Discount', 'Net', 'VAT', 'Section', 'Code', 'Normalized', 'Line', 'Receipt ID'];
const SHOP_HEADER = ['Kind', 'Name', 'Details', 'Date', 'Done', 'Updated', 'ID', 'Data'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

function doGet() {
  return json_({ ok: true, app: 'home-budget', version: SCRIPT_VERSION, message: 'The Budget API is running. Connect from the app.' });
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'bad_request' });
  }
  if (!SECRET || SECRET.indexOf('PASTE_') === 0 || body.key !== SECRET) {
    return json_({ ok: false, error: 'unauthorized' });
  }
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(25000);
    if (body.action === 'list') {
      return json_({ ok: true, version: SCRIPT_VERSION, transactions: listTx_(), serverTime: Date.now() });
    }
    if (body.action === 'batch') {
      const result = applyOps_(body.ops || []);
      SpreadsheetApp.flush();
      return json_({ ok: true, applied: result.applied });
    }
    if (body.action === 'getSettings') {
      return json_(Object.assign({ ok: true }, readSettings_()));
    }
    if (body.action === 'setSettings') {
      return json_(Object.assign({ ok: true }, writeSettings_(body.settings, body.updatedAt)));
    }
    if (body.action === 'receiptsList') {
      return json_(receiptsList_(body.rev));
    }
    if (body.action === 'receiptsBatch') {
      return json_(receiptsBatch_(body.ops || []));
    }
    if (body.action === 'shopList') {
      return json_(shopList_(body.rev));
    }
    if (body.action === 'shopBatch') {
      return json_(shopBatch_(body.ops || []));
    }
    return json_({ ok: false, error: 'unknown_action' });
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err) });
  } finally {
    try { lock.releaseLock(); } catch (e2) { /* ignore */ }
  }
}

/* ---------------- reading ---------------- */

function listTx_() {
  const sh = sheet_();
  const last = sh.getLastRow();
  if (last < 2) return [];
  const tz = sh.getParent().getSpreadsheetTimeZone();
  const values = sh.getRange(2, 1, last - 1, COLS).getValues();
  const out = [];
  const missingIds = [];
  for (let i = 0; i < values.length; i++) {
    const r = values[i];
    const desc = String(r[2] == null ? '' : r[2]).trim();
    if (!desc && (r[4] === '' || r[4] == null)) continue; // empty row
    let id = String(r[7] == null ? '' : r[7]).trim();
    if (!id) {
      id = 'r' + Utilities.getUuid().replace(/-/g, '').slice(0, 10);
      missingIds.push({ row: i + 2, id: id });
    }
    const iso = toIso_(r[0], tz);
    const month = budgetMonth_(r[1], iso);
    if (!month) continue;
    const type = /income/i.test(String(r[6])) ? 'income' : 'expense';
    const status = String(r[8] || '').trim();
    out.push({
      id: id,
      date: iso || month + '-01',
      month: month,
      description: desc,
      category: String(r[3] || 'Other').trim(),
      amount: toNumber_(r[4]),
      payer: String(r[5] || '').trim(),
      type: type,
      paid: type === 'income' ? true : status.toLowerCase() !== 'active',
      row: i + 2,
    });
  }
  // Rows without an ID get one, so the app can edit them later.
  missingIds.forEach(function (m) { sh.getRange(m.row, 8).setValue(m.id); });
  return out;
}

/* ---------------- writing ---------------- */

function applyOps_(ops) {
  const sh = sheet_();
  const index = idIndex_(sh); // id -> row number
  let applied = 0;
  ops.forEach(function (op) {
    if (op.op === 'add' || op.op === 'update') {
      const tx = op.tx || {};
      const id = String(tx.id || '');
      if (!id) return;
      const row = index[id];
      if (row) {
        const prevStatus = String(sh.getRange(row, 9).getValue() || '');
        sh.getRange(row, 1, 1, COLS).setValues([toRow_(tx, prevStatus)]);
      } else {
        const newRow = sh.getLastRow() + 1;
        sh.getRange(newRow, 1, 1, COLS).setValues([toRow_(tx, '')]);
        index[id] = newRow;
      }
      applied++;
    } else if (op.op === 'remove') {
      const id = String(op.id || '');
      const row = index[id];
      if (!row) return;
      sh.deleteRow(row);
      delete index[id];
      Object.keys(index).forEach(function (k) { if (index[k] > row) index[k] -= 1; });
      applied++;
    }
  });
  return { applied: applied };
}

function toRow_(tx, prevStatus) {
  const month = String(tx.month || '').slice(0, 7);
  const mIdx = Number(month.slice(5, 7)) - 1;
  let status;
  if (tx.type === 'income') {
    status = prevStatus || 'Active';
  } else if (tx.paid) {
    // Keep "Inactive" (old archived rows) as it was; otherwise paid = Hidden.
    status = prevStatus && prevStatus !== 'Active' ? prevStatus : 'Hidden';
  } else {
    status = 'Active';
  }
  return [
    String(tx.date || month + '-01'),
    MONTHS[mIdx] || '',
    safeText_(tx.description),
    safeText_(tx.category),
    Number(tx.amount) || 0,
    safeText_(tx.payer),
    tx.type === 'income' ? 'Income' : 'Expense',
    String(tx.id),
    status,
  ];
}

/* ---------------- shared settings ---------------- */

// Stored as JSON in App_Settings!B1, with the time of the last change in C1.
// The newest change wins.
function readSettings_() {
  const sh = settingsSheet_();
  const raw = String(sh.getRange(1, 2).getValue() || '');
  let settings = null;
  if (raw) {
    try { settings = JSON.parse(raw); } catch (e) { settings = null; }
  }
  return { settings: settings, updatedAt: Number(sh.getRange(1, 3).getValue()) || 0 };
}

function writeSettings_(settings, updatedAt) {
  if (!settings || typeof settings !== 'object') throw new Error('bad_settings');
  const current = readSettings_();
  const at = Number(updatedAt) || Date.now();
  if (current.settings && current.updatedAt > at) {
    return { settings: current.settings, updatedAt: current.updatedAt, accepted: false };
  }
  const sh = settingsSheet_();
  sh.getRange(1, 1, 1, 3).setValues([['settings', JSON.stringify(settings), at]]);
  return { settings: settings, updatedAt: at, accepted: true };
}

/* ---------------- receipts ---------------- */

// One row per receipt in DB_Receipts, one row per item in DB_ReceiptItems (linked by "Receipt ID").
// A change counter ("rev", kept in App_Settings row 2) lets the app skip downloading when nothing changed.

function receiptsList_(clientRev) {
  const rev = readRev_(2);
  if (clientRev && clientRev === rev) return { ok: true, unchanged: true, rev: rev };
  const ss = spreadsheet_();
  // The two tabs are created when the first receipt is saved, not just by looking.
  const rs = ss.getSheetByName(RECEIPTS_TAB);
  const is = ss.getSheetByName(ITEMS_TAB);
  const tz = ss.getSpreadsheetTimeZone();
  const receipts = [];
  let last = rs ? rs.getLastRow() : 0;
  if (last >= 2) {
    rs.getRange(2, 1, last - 1, RECEIPT_HEADER.length).getValues().forEach(function (r) {
      const id = String(r[13] == null ? '' : r[13]).trim();
      if (!id) return;
      receipts.push({
        id: id, date: toIso_(r[0], tz), time: timeText_(r[1], tz), store: String(r[2] || ''),
        total: toNumber_(r[3]), count: Number(r[4]) || 0, payment: String(r[5] || ''), branch: String(r[6] || ''),
        adjust: toNumber_(r[7]), note: String(r[8] || ''), check: String(r[9] || ''), receiptNo: String(r[10] || ''),
        source: String(r[11] || ''), addedAt: dateMs_(r[12]),
      });
    });
  }
  const items = [];
  last = is ? is.getLastRow() : 0;
  if (last >= 2) {
    is.getRange(2, 1, last - 1, ITEM_HEADER.length).getValues().forEach(function (r) {
      const rid = String(r[14] == null ? '' : r[14]).trim();
      if (!rid) return;
      // [receipt id, line, name, normalized, qty, unit, unit price, amount, discount, net, vat, section, code]
      items.push([rid, Number(r[13]) || 0, String(r[2] || ''), String(r[12] || ''), numOrNull_(r[3]), String(r[4] || ''),
        numOrNull_(r[5]), numOrNull_(r[6]) || 0, numOrNull_(r[7]) || 0, numOrNull_(r[8]) || 0, r[9], String(r[10] || ''), String(r[11] || '')]);
    });
  }
  return { ok: true, rev: rev, receipts: receipts, items: items };
}

function receiptsBatch_(ops) {
  const rs = receiptsSheet_();
  const is = itemsSheet_();
  let applied = 0;
  ops.forEach(function (op) {
    if (op.op === 'add' && op.receipt && op.receipt.id) {
      if (addReceipt_(rs, is, op.receipt, op.items || [])) applied++;
    } else if (op.op === 'remove' && op.id) {
      if (removeReceipt_(rs, is, String(op.id))) applied++;
    }
  });
  if (applied) touchRev_(2, 'receiptsRev');
  SpreadsheetApp.flush();
  return { ok: true, applied: applied, rev: readRev_(2) };
}

function addReceipt_(rs, is, rc, items) {
  const id = String(rc.id);
  if (rowsWithId_(rs, 14, id).length) return false; // already stored (a retried request)
  const added = new Date(Number(rc.addedAt) || Date.now());
  const row = rs.getLastRow() + 1;
  rs.getRange(row, 1, 1, RECEIPT_HEADER.length).setValues([[
    String(rc.date || ''), String(rc.time || ''), safeText_(rc.store), Number(rc.total) || 0, items.length, safeText_(rc.payment),
    safeText_(rc.branch), Number(rc.adjust) || 0, safeText_(rc.note), safeText_(rc.check), safeText_(rc.receiptNo), safeText_(rc.source), added, id,
  ]]);
  if (items.length) {
    const start = is.getLastRow() + 1;
    // item rows from the app: [receipt id, line, name, normalized, qty, unit, unit price, amount, discount, net, vat, section, code]
    is.getRange(start, 1, items.length, ITEM_HEADER.length).setValues(items.map(function (it) {
      return [String(rc.date || ''), safeText_(rc.store), safeText_(it[2]), it[4] == null ? '' : Number(it[4]), safeText_(it[5]),
        it[6] == null ? '' : Number(it[6]), Number(it[7]) || 0, Number(it[8]) || 0, Number(it[9]) || 0, it[10] === '' || it[10] == null ? '' : (isNaN(Number(it[10])) ? safeText_(it[10]) : Number(it[10])),
        safeText_(it[11]), safeText_(it[12]), safeText_(it[3]), Number(it[1]) || 0, id];
    }));
  }
  return true;
}

function removeReceipt_(rs, is, id) {
  const a = deleteRows_(rs, rowsWithId_(rs, 14, id));
  const b = deleteRows_(is, rowsWithId_(is, 15, id));
  return a || b;
}

// Row numbers (2 and up) whose cell in column `col` equals id.
function rowsWithId_(sh, col, id) {
  const last = sh.getLastRow();
  const rows = [];
  if (last < 2) return rows;
  const values = sh.getRange(2, col, last - 1, 1).getValues();
  for (let i = 0; i < values.length; i++) if (String(values[i][0]).trim() === id) rows.push(i + 2);
  return rows;
}

// Deletes the given rows, bottom first, in runs (so a receipt's items go in one step).
function deleteRows_(sh, rows) {
  if (!rows.length) return false;
  rows.sort(function (x, y) { return y - x; });
  let i = 0;
  while (i < rows.length) {
    let j = i;
    while (j + 1 < rows.length && rows[j + 1] === rows[j] - 1) j++;
    sh.deleteRows(rows[j], rows[i] - rows[j] + 1);
    i = j + 1;
  }
  return true;
}

// Change counters in App_Settings: row 2 for the receipts, row 3 for the Shop page.
function readRev_(row) {
  return String(settingsSheet_().getRange(row, 2).getValue() || '');
}

function touchRev_(row, name) {
  settingsSheet_().getRange(row, 1, 1, 2).setValues([[name, Utilities.getUuid()]]);
}

function receiptsSheet_() {
  const ss = spreadsheet_();
  let sh = ss.getSheetByName(RECEIPTS_TAB);
  if (!sh) {
    sh = ss.insertSheet(RECEIPTS_TAB);
    sh.getRange(1, 1, 1, RECEIPT_HEADER.length).setValues([RECEIPT_HEADER]);
    sh.getRange('B:B').setNumberFormat('@');   // time as plain text (HH:MM)
    sh.getRange('K:K').setNumberFormat('@');   // receipt numbers keep their leading zeros
    sh.getRange('N:N').setNumberFormat('@');
    sh.setFrozenRows(1);
  }
  return sh;
}

function itemsSheet_() {
  const ss = spreadsheet_();
  let sh = ss.getSheetByName(ITEMS_TAB);
  if (!sh) {
    sh = ss.insertSheet(ITEMS_TAB);
    sh.getRange(1, 1, 1, ITEM_HEADER.length).setValues([ITEM_HEADER]);
    sh.getRange('L:L').setNumberFormat('@');   // barcodes are text, not numbers
    sh.getRange('O:O').setNumberFormat('@');
    sh.setFrozenRows(1);
  }
  return sh;
}

/* ---------------- shop: shopping list, meal plan, recipes … ---------------- */

// One row per record in DB_Shop. The app reads back only Kind, ID and Data (the whole record, as JSON);
// the other columns are there so the list and the meal plan are easy to read in the sheet.
// Every record carries the time of its last change: an older change never overwrites a newer one.

function shopList_(clientRev) {
  const rev = readRev_(3);
  if (clientRev && clientRev === rev) return { ok: true, unchanged: true, rev: rev };
  const sh = spreadsheet_().getSheetByName(SHOP_TAB);   // created when the first record is saved, not just by looking
  const rows = [];
  const last = sh ? sh.getLastRow() : 0;
  if (last >= 2) {
    sh.getRange(2, 1, last - 1, SHOP_HEADER.length).getValues().forEach(function (r) {
      const kind = String(r[0] == null ? '' : r[0]).trim();
      const d = parseJson_(r[7]);
      if (kind && d && d.id) rows.push({ c: kind, d: d });
    });
  }
  return { ok: true, rev: rev, rows: rows };
}

function shopBatch_(ops) {
  const sh = shopSheet_();
  const last = sh.getLastRow();
  const index = {};   // "kind|id" -> { row, u }, or { add, u } for a row added by this request
  if (last >= 2) {
    sh.getRange(2, 1, last - 1, SHOP_HEADER.length).getValues().forEach(function (r, i) {
      const id = String(r[6] == null ? '' : r[6]).trim();
      const d = parseJson_(r[7]);
      if (id) index[String(r[0]).trim() + '|' + id] = { row: i + 2, u: d ? Number(d.u) || 0 : 0 };
    });
  }
  const updates = [], removals = [], adds = [];
  let applied = 0;
  ops.forEach(function (op) {
    const kind = String((op && op.c) || '').trim();
    const id = String(op && op.op === 'put' ? (op.d && op.d.id) || '' : (op && op.id) || '').trim();
    if (!kind || !id || kind.length > 20 || id.length > 300) return;
    const k = kind + '|' + id;
    const hit = index[k];
    if (op.op === 'put') {
      const u = Number(op.d.u) || 0;
      if (hit && hit.u > u) return;                         // a newer change is already saved
      const values = shopRow_(kind, op.d, op.v || {});
      if (values[7].length > 45000) return;                 // too big for one cell
      if (!hit) { index[k] = { add: adds.length, u: u }; adds.push(values); }
      else {
        if (hit.row) updates.push({ row: hit.row, values: values }); else adds[hit.add] = values;
        hit.u = u;
      }
      applied++;
    } else if (op.op === 'del') {
      if (!hit || hit.u > (Number(op.u) || Infinity)) return;   // changed on another phone after this was deleted: keep it
      if (hit.row) removals.push(hit.row); else adds[hit.add] = null;
      delete index[k];
      applied++;
    }
  });
  updates.forEach(function (x) { sh.getRange(x.row, 1, 1, SHOP_HEADER.length).setValues([x.values]); });
  deleteRows_(sh, removals);
  const fresh = adds.filter(function (v) { return v; });
  if (fresh.length) sh.getRange(sh.getLastRow() + 1, 1, fresh.length, SHOP_HEADER.length).setValues(fresh);
  if (applied) touchRev_(3, 'shopRev');
  SpreadsheetApp.flush();
  return { ok: true, applied: applied, rev: readRev_(3) };
}

function shopRow_(kind, d, v) {
  return [kind, safeText_(cut_(v.name, 200)), safeText_(cut_(v.details, 500)), String(v.date || ''), safeText_(cut_(v.done, 40)),
    new Date(Number(d.u) || Date.now()), String(d.id), JSON.stringify(d)];
}

function shopSheet_() {
  const ss = spreadsheet_();
  let sh = ss.getSheetByName(SHOP_TAB);
  if (!sh) {
    sh = ss.insertSheet(SHOP_TAB);
    sh.getRange(1, 1, 1, SHOP_HEADER.length).setValues([SHOP_HEADER]);
    sh.getRange('G:H').setNumberFormat('@');   // IDs and the app's data stay plain text
    sh.setFrozenRows(1);
  }
  return sh;
}

function parseJson_(v) {
  if (v == null || v === '') return null;
  try {
    const o = JSON.parse(String(v));
    return o && typeof o === 'object' ? o : null;
  } catch (e) {
    return null;
  }
}

function cut_(v, n) {
  const s = String(v == null ? '' : v);
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

function timeText_(v, tz) {
  if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v)) return Utilities.formatDate(v, tz, 'HH:mm');
  const m = String(v || '').match(/(\d{1,2}):(\d{2})/);
  return m ? pad_(Number(m[1])) + ':' + m[2] : '';
}

function dateMs_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v)) return v.getTime();
  return Number(v) || 0;
}

function numOrNull_(v) {
  if (v === '' || v == null) return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  return isNaN(n) ? null : n;
}

/* ---------------- helpers ---------------- */

function spreadsheet_() {
  if (SHEET_ID && SHEET_ID.indexOf('PASTE_') !== 0) return SpreadsheetApp.openById(SHEET_ID);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('No spreadsheet: create this script from inside the sheet (Extensions → Apps Script) or fill in SHEET_ID');
  return ss;
}

// The transactions tab; created with a header row if it does not exist yet.
function sheet_() {
  const ss = spreadsheet_();
  let sh = ss.getSheetByName(TAB);
  if (!sh) {
    sh = ss.insertSheet(TAB);
    sh.getRange(1, 1, 1, COLS).setValues([HEADER]);
    sh.setFrozenRows(1);
  }
  return sh;
}

function settingsSheet_() {
  const ss = spreadsheet_();
  let sh = ss.getSheetByName(SETTINGS_TAB);
  if (!sh) {
    sh = ss.insertSheet(SETTINGS_TAB);
    sh.getRange(1, 1, 1, 3).setValues([['settings', '', 0]]);
  }
  return sh;
}

function idIndex_(sh) {
  const last = sh.getLastRow();
  const map = {};
  if (last < 2) return map;
  const ids = sh.getRange(2, 8, last - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    const id = String(ids[i][0] == null ? '' : ids[i][0]).trim();
    if (id) map[id] = i + 2;
  }
  return map;
}

// Stops text like "=SUM(...)" from becoming a formula.
function safeText_(v) {
  const s = String(v == null ? '' : v);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function toNumber_(v) {
  if (typeof v === 'number') return Math.round(v * 100) / 100;
  let s = String(v || '').replace(/[^\d.,\-]/g, '');
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  return Number(s) || 0;
}

function pad_(n) { return (n < 10 ? '0' : '') + n; }

function toIso_(v, tz) {
  if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v)) return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  const s = String(v || '').trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return m[1] + '-' + pad_(Number(m[2])) + '-' + pad_(Number(m[3]));
  m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})/);
  if (m) return m[3] + '-' + pad_(Number(m[2])) + '-' + pad_(Number(m[1]));
  return '';
}

// "November" + row date -> "2026-11" (nearest year to the row's date)
function budgetMonth_(name, iso) {
  const raw = String(name || '').trim();
  if (/^\d{4}-\d{2}$/.test(raw)) return raw;
  if (!iso) return '';
  const y = Number(iso.slice(0, 4));
  const mo = Number(iso.slice(5, 7));
  const idx = MONTHS.map(function (x) { return x.toLowerCase(); }).indexOf(raw.toLowerCase());
  if (idx < 0) return iso.slice(0, 7);
  let best = '', bestDist = Infinity;
  [y - 1, y, y + 1].forEach(function (yy) {
    const dist = Math.abs(yy * 12 + idx - (y * 12 + mo - 1));
    if (dist < bestDist) { bestDist = dist; best = yy + '-' + pad_(idx + 1); }
  });
  return best;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
