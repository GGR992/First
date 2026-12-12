// Store profiles: how to read each shop's receipt.
//
// To support a new shop, add one object to PROFILES (copy the closest one). A profile only
// describes the *shape* of the lines; the shared engine in parse.js does the rest.
//
//   detect     patterns that tell this shop's receipt apart (any text on the receipt)
//   start/end  the item list begins after the `start` line and stops at the `end` line
//   names      'last'  the item name is the single text line right before its quantity line
//              'multi' long names wrap over several lines (all lines until the quantity line)
//   sections   true when the receipt groups items under department headings (e.g. Kaufland)
//   qty        quantity lines: "0,930 KG x 6,99"  /  "2 * 4,19   8,38 C"  /  "1× RON15.49 RON15.49"
//   item       "Name ........ 14,99 A": name, amount and optional VAT letter on one line
//   discount   "Economisire … 2,70-B" or "REDUCERE … -0,10": reduces the item above it
//   code       a line that only holds a barcode / product code
//   totals / subtotals / payments / adjust   footer lines
//   date / time / receiptNo / branch         header or footer details
//
// In the patterns, {px} = a price (14,99), {amt} = a price that may have 3 digits after the comma
// (so that a misread like 0,135 is still caught and flagged), {qty} = a quantity (0,930; the first character may be a look-alike letter such as B or O that
// the reader mistook for a digit: the maths on the line then decides which digit it was).

const R = (src, flags = 'i') => new RegExp(
  src.replace(/\{px\}/g, '\\d+[.,]\\d{2}').replace(/\{amt\}/g, '\\d+[.,]\\d{2,3}').replace(/\{qty\}/g, '[\\dOoQDBSIl]\\d*(?:[.,]\\d{1,3})?'),
  flags,
);

const TOTAL = String.raw`^total(?!\s*(?:tva|taxa))\b[^\d-]*(?<v>{px})\s*(?:lei|ron)?$`;

export const PROFILES = [
  {
    id: 'lidl',
    name: 'Lidl',
    detect: [R('\\blidl\\b')],
    start: R('^lei$'),
    end: R('^(?:sub)?total\\b'),
    names: 'last',
    // "1,000 BUC x 14,99" comes first, the item line follows: "Crema speculatius SK1   14,99 A"
    qty: [R('^(?<qty>{qty})\\s*(?<unit>buc|kg|l)\\s*[x*]\\s*(?<unitPrice>{px})$')],
    item: R('^(?<name>.+?)\\s+(?<amount>{amt})\\s*(?<vat>[A-Z])?$', ''),
    discount: [R('^(?<label>economisire.*?)\\s+(?<amount>{px})\\s*-\\s*(?<vat>[A-Z])?$')],
    totals: [R(TOTAL)],
    subtotals: [R('^subtotal\\s+(?<v>{px})$')],
    payments: [R('^(?:card|numerar|cash)\\s+(?<v>{px})$')],
    date: [R('data\\s*:?\\s*(?<d>\\d{2})[/.](?<m>\\d{2})[/.](?<y>\\d{4})')],
    time: [R('[o0]ra\\s*:?\\s*(?<h>\\d{2})[-:.](?<mi>\\d{2})')],
    vat: [R('^tva\\s+(?<l>[A-Z])[.:]?\\s+(?<rate>\\d+[.,]\\d+)\\s*%')],
    branch: [R('^(?<v>(?:bulevardul|bd\\.?|str\\.?|strada|calea|[sș]os\\.?|[sș]oseaua|pia[tț]a|splaiul)\\b.*)$')],
  },
  {
    id: 'kaufland',
    name: 'Kaufland',
    detect: [R('kaufland')],
    start: R('^pre[tț]\\s*ron$'),
    end: R('^total\\b'),
    names: 'last',
    sections: true,
    qty: [
      R('^(?<qty>{qty})\\s*(?<unit>kg|buc|l)\\s+(?<amount>{amt})\\s*(?<vat>[A-Z])$'),                          // 0,372 KG    11,32 C
      R('^(?<qty>\\d+)\\s*[x*]\\s*(?<unitPrice>{px})\\s+(?<amount>{amt})\\s*(?<vat>[A-Z])$'),                  // 2 * 4,19     8,38 C
    ],
    item: R('^(?<name>.+?)\\s+(?<amount>{amt})\\s*(?<vat>[A-Z])$', ''),
    totals: [R(TOTAL)],
    payments: [R('^plat[aă]\\s+card\\s+(?<v>{px})$'), R('^plat[aă]\\s+numerar\\s+(?<v>{px})$')],
    date: [R('data\\s*:?\\s*(?<d>\\d{2})[./](?<m>\\d{2})[./](?<y>\\d{2,4})\\s+timp')],
    time: [R('timp\\s*:?\\s*(?<h>\\d{2})[:.](?<mi>\\d{2})')],
    slips: [R('^suma\\s+(?<v>\\d+[.,-]\\d{2})\\s*ron')],
    receiptNo: [R('\\bbon\\s*:\\s*(?<v>\\d+)')],
    branch: [R('^magazin\\s*:\\s*(?<v>\\d+)')],
    vat: [R('^(?<l>[A-Z])\\s*=\\s*(?<rate>\\d+[.,]\\d+)\\s*%')],
  },
  {
    id: 'sezamo',
    name: 'Sezamo',
    detect: [R('sezamo'), R('^delivered items$', 'im'), R('^transport and payment$', 'im')],   // the layout is recognized even if the brand is not in the text
    start: R('^delivered items$'),
    end: R('^transport and payment$'),
    names: 'multi',
    // "Fabio Cucumbers (piece) 1pcs"  then  "1× RON3.49   RON3.49"  or  "0.578 kg × RON48.79/kg   RON28.20"
    qty: [R('^(?<qty>{qty})\\s*(?:(?<unit>kg|l)\\s*)?x\\s*RON\\s*(?<unitPrice>{px})(?:\\s*/\\s*(?<unit2>kg|l|buc))?\\s+RON\\s*(?<amount>{px})$')],
    totals: [R('^(?:customer pays|total price after discount)\\s+RON\\s*(?<v>{px})$')],
    adjust: [
      { label: 'Delivery', re: R('^delivery\\s+RON\\s*(?<v>{px})$'), sign: 1 },
      { label: 'Courier tip', re: R('^courier tip\\s+RON\\s*(?<v>{px})$'), sign: 1 },
      { label: 'Discount in credits', re: R('^discount[a-z ]*\\s+-\\s*RON\\s*(?<v>{px})$'), sign: -1 },
    ],
    payments: [],
    paymentWord: [[R('by card'), 'Card'], [R('cash'), 'Cash']],
    date: [R('deliver to\\s*:?\\s*(?<d>\\d{2})[./](?<m>\\d{2})[./](?<y>\\d{4})')],
    time: [R('deliver to\\s*:?\\s*\\d{2}[./]\\d{2}[./]\\d{4}\\s+(?<h>\\d{2}):(?<mi>\\d{2})')],
    receiptNo: [R('order\\s*#\\s*(?<v>\\d+)')],
  },
  {
    id: 'mega',
    name: 'Mega Image',
    detect: [R('mega\\s*image'), R('comerciant\\s+mega'), R('puncte\\s+loialitate'), R('reducere\\s+loialit')],
    end: R('^total\\b'),
    names: 'last',
    qty: [R('^(?<qty>{qty})\\s*(?<unit>kg|buc|l)?\\s*[x*]\\s*(?<unitPrice>{px})\\s*(?:/\\s*(?<unit2>kg|buc|l))?\\s+(?<amount>{amt})\\s*(?<vat>[A-Z])?$')],
    item: R('^(?<name>.+?)\\s+(?<amount>{amt})\\s*(?<vat>[A-Z])?$', ''),
    discount: [R('^(?<label>reducere.*?)\\s+-\\s*(?<amount>{px})$'), R('^(?<label>.*?(?:reducere|discount|voucher).*?)\\s*-(?<amount>{px})$')],
    code: /^\d{6,14}[^\s\d]?$/,   // a stray last character ("52023361545€") is a common misread
    codeAfter: true,   // each item's barcode is printed on the line after it
    totals: [R(TOTAL)],
    payments: [R('^card\\s+(?<v>{px})$'), R('^numerar\\s+(?<v>{px})$')],
    date: [R('data\\s*:?\\s*(?<d>\\d{2})[./](?<m>\\d{2})[./](?<y>\\d{2,4})')],
    time: [R('[o0]ra\\s*:?\\s*(?<h>\\d{2})[:.\\-](?<mi>\\d{2})')],
    slips: [R('^suma\\s+(?<v>\\d+[.,-]\\d{2})(?:\\s*ron|$)')],
    receiptNo: [R('numar\\s+chitanta\\s+(?<v>\\d+)')],
  },
];

/** Used for shops without a profile: reads the usual "name … price" receipts and flags what it is unsure about. */
export const GENERIC = {
  id: 'generic',
  name: 'Other store',
  detect: [],
  end: R('^(?:sub)?total\\b'),
  names: 'last',
  qty: [R('^(?<qty>{qty})\\s*(?<unit>kg|buc|bc|l|pcs)?\\s*[x*]\\s*(?<unitPrice>{px})\\s*(?:/\\s*(?<unit2>kg|buc|l))?(?:\\s+(?<amount>{amt}))?\\s*(?<vat>[A-Z])?$')],
  item: R('^(?<name>.+?)\\s+(?<amount>{amt})\\s*(?<vat>[A-Z])?$', ''),
  discount: [
    R('^(?<label>.*?(?:reducere|economisire|discount|rabat|cupon|voucher|promo).*?)\\s+-?\\s*(?<amount>{px})\\s*-?\\s*(?<vat>[A-Z])?$'),
    R('^(?<label>.+?)\\s+-\\s*(?<amount>{px})\\s*(?<vat>[A-Z])?$'),
  ],
  code: /^\d{6,14}$/,
  totals: [R('^(?:total(?:\\s+de\\s+plat[aă])?|de\\s+plat[aă])(?!\\s*(?:tva|taxa))\\b[^\\d-]*(?<v>{px})\\s*(?:lei|ron)?$')],
  subtotals: [R('^subtotal\\b[^\\d-]*(?<v>{px})$')],
  payments: [R('^(?:card|numerar|cash)\\s+(?<v>{px})$')],
  slips: [R('^suma\\s+(?<v>\\d+[.,-]\\d{2})\\s*ron')],
  date: [R('(?:data|date)\\s*:?\\s*(?<d>\\d{2})[./-](?<m>\\d{2})[./-](?<y>\\d{2,4})'), R('(?<d>\\d{2})[./](?<m>\\d{2})[./](?<y>\\d{4})'), R('(?<y>\\d{4})-(?<m>\\d{2})-(?<d>\\d{2})')],
  time: [R('(?:[o0]ra|time|timp)\\s*:?\\s*(?<h>\\d{1,2})[:.\\-](?<mi>\\d{2})'), R('\\b(?<h>[01]?\\d|2[0-3]):(?<mi>[0-5]\\d)(?::\\d{2})?\\b')],
  branch: [R('^(?<v>(?:bulevardul|bd\\.?|str\\.?|strada|calea|[sș]os\\.?|[sș]oseaua|pia[tț]a|splaiul)\\b.*)$')],
};

export const profileById = (id) => PROFILES.find((p) => p.id === id) || (id === GENERIC.id ? GENERIC : null);

/** Names shown in the store picker. */
export const STORE_CHOICES = [...PROFILES.map((p) => ({ id: p.id, name: p.name })), { id: GENERIC.id, name: GENERIC.name }];
