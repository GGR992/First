// A small stand-in for Google Sheets, just good enough to run the real app/apps-script/Code.gs in Node.
// It behaves like Sheets in the ways that matter here: date-looking text becomes a Date, time-looking text becomes a time
// (unless the column is formatted as plain text), a leading apostrophe is dropped, "=..." becomes a formula,
// deleteRows works and whole-column ranges accept number formats.
const vm = require('vm');

function parseTyped(v, fmt) {
  if (typeof v !== 'string') return v;
  if (v.startsWith("'")) return v.slice(1);        // text marker: stored as plain text
  if (fmt === '@') return v;
  if (v.startsWith('=')) return { formula: v };       // would be evaluated by Sheets
  let m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  m = v.match(/^(\d{1,2}):(\d{2})$/);
  if (m) return new Date(Date.UTC(1899, 11, 30, +m[1], +m[2]));
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return v;
}

function mkSheet(name, ss) {
  const data = [];
  const fmt = {};      // column number (1-based) -> format
  const sh = {
    name, data, fmt,
    getLastRow: () => { let n = data.length; while (n > 0 && (!data[n - 1] || data[n - 1].every((x) => x === '' || x == null))) n--; return n; },
    getParent: () => ss,
    setFrozenRows() {},
    deleteRow: (r) => data.splice(r - 1, 1),
    deleteRows: (r, n) => data.splice(r - 1, n),
    getRange(a, b, nr = 1, nc = 1) {
      if (typeof a === 'string') {
        const m = a.match(/^([A-Z]):([A-Z])$/);
        const from = m[1].charCodeAt(0) - 64, to = m[2].charCodeAt(0) - 64;
        return { setNumberFormat: (f) => { for (let col = from; col <= to; col++) fmt[col] = f; } };
      }
      const r = a, c = b;
      return {
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (data[r - 1 + i] || [])[c - 1 + j] ?? '')),
        getValue: () => (data[r - 1] || [])[c - 1] ?? '',
        setValues: (vals) => vals.forEach((row, i) => { data[r - 1 + i] = data[r - 1 + i] || []; row.forEach((v, j) => { data[r - 1 + i][c - 1 + j] = parseTyped(v, fmt[c + j]); }); }),
        setValue: (v) => { data[r - 1] = data[r - 1] || []; data[r - 1][c - 1] = parseTyped(v, fmt[c]); },
        setNumberFormat: (f) => { for (let j = 0; j < nc; j++) fmt[c + j] = f; },
      };
    },
  };
  return sh;
}

function makeSS() {
  const ss = { tabs: {}, getSpreadsheetTimeZone: () => 'UTC' };
  ss.getSheetByName = (n) => ss.tabs[n] || null;
  ss.insertSheet = (n) => (ss.tabs[n] = mkSheet(n, ss));
  return ss;
}

const p2 = (n) => String(n).padStart(2, '0');
function load(code, ss) {
  const ctx = {
    SpreadsheetApp: { openById: () => ss, getActiveSpreadsheet: () => ss, flush() {} },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { createTextOutput: (s) => ({ s, setMimeType() { return this; } }), MimeType: { JSON: 'json' } },
    Utilities: {
      formatDate: (d, tz, pat) => (pat === 'HH:mm' ? `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}` : `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`),
      getUuid: () => 'u-' + Math.random().toString(16).slice(2) + Date.now(),
    },
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  return (body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).s);
}
module.exports = { makeSS, load };
