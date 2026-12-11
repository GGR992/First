// Invented receipts that look like the real ones of each shop: same layout, made-up products, prices and numbers.
// (No real receipt, card number, name or address is stored in this repository.)
const lines = (s) => s.split('\n');

// Kaufland: the text of a PDF receipt. Weighed items print "0,512 KG  15,36 C" (no unit price); department names are headings.
export const KAUFLAND = lines(`You earned 48 points for this purchase.
Receipt Copy
Preț RON
Carne/ Autoservire carne
PIEPT DE PUI
0,512 KG                        15,36 C
Lactate
LAPTE 3,5% 1L
2 * 5,49                        10,98 C
IAURT GRECESC 400G                9,99 C
Casa mea
SPALATOR VASE 500ML              12,50 B
TOTAL                            48,83
Plată card                       48,83
Rest                              0,00
TVA %         Brut       Net       Tva
B=21,00%     12,50     10,33      2,17
C=11,00%     36,33     32,73      3,60
Kaufland Card XTRA:          xxxxx0000
Plată cu card
Kaufland RO 1234
Str.Exemplu 10
010101 Bucuresti
Chitanţă Client
Date: 20.11.26             Time: 18:06
Tranzacţie cu succes
suma   48,83 RON
Data: 20.11.26 Timp:  18:05:11 Bon:10042
Magazin:  1234 Casa:  5    Casier:   7`);

// Sezamo: a delivery note (PDF text). Long names continue on the next line; delivery, tip and credits are not items.
export const SEZAMO = lines(`* * * * * * * * * * * * * * * * * * * * * * * * * * * * *
DELIVERY NOTE
Order #1000000001
* * * * * * * * * * * * * * * * * * * * * * * * * * * * *
Delivered items
Farm Eggs Size M 10pcs
1× RON12.00                   RON12.00
Fresh Mozzarella Cheese with Basil and Cherry
Tomatoes 125g
2× RON5.50                    RON11.00
Pork Sausages
0.400 kg × RON40.00/kg           RON16.00
Transport and payment
Delivery                                  RON9.99
Courier tip                                  RON5.00
Discount in credits                       -RON10.00
Total price after discount                RON43.99
By card to
Payment method                       courier
Customer pays RON43.99
Customer:
Example Customer
Strada Exemplu 1
Deliver to:                        05.11.2026 17:00
Batch:                                       001`);

// Lidl: a screenshot read by the text reader. The quantity line comes BEFORE the item; discounts come after it.
export const LIDL_TEXT = `S.C. LIDL DISCOUNT S.R.L.
Strada Exemplu 10
010101 București
Cod Fiscal C.I.F.:   12345678
Lei
1,000 BUC x 6,49
Paine alba                           6,49 B
0,930 KG x 6,99
Banane                               6,50 B
2,000 BUC x 3,99
Iaurt natural                        7,98 B
1,350 KG x 7,99
Clementine cu frunze                10,79 B
1001_Clementine cu frunze kg
Economisire în urma reducerilor      2,70-B
0,417 KG x 126,90
BUC_Antricot manzat                 52,92 B
Reducere Lidl Plus
Economisire în urma reducerilor     11,26-B
1,000 BUC x 14,99
Detergent lichid                    14,99 A
Subtotal                            85,71
TOTAL                               85,71
TOTAL TVA                            9,61
TVA A   21,00%                       2,60
TVA B   11,00%                       7,01
CARD                                60,00
CARD                                25,71
TRANZACŢIE CARD ************0000
Casa:1
Mg                    Tz/POS
0001                  100001/1
DATA:20/11/2026       ORA:18-05-11
BON FISCAL
ÎŢI MULŢUMIM PENTRU VIZITĂ!`;
export const LIDL = lines(LIDL_TEXT);

// The same receipt with typical reading mistakes: a 0 read as B, a quantity 1,000 read as 1,800, and the big TOTAL misread.
export const LIDL_MISREAD = lines(LIDL_TEXT
  .replace('0,930 KG x 6,99', 'B,930 KG x 6,99')
  .replace('1,000 BUC x 14,99', '1,800 BUC x 14,99')
  .replace('TOTAL                               85,71', 'TOTAL                              329,71'));

// Mega Image: the item name comes first, then "quantity Kg X unit price/ Kg amount"; barcodes on their own lines.
export const MEGA_TEXT = `BANANE
0,980 Kg X     5,99/ Kg        5,87
2910580
REDUCERE LOIALITATE -0,50
PORTOCALE PLASA
1,250 Kg X     6,49/ Kg        8,11
PUNGA LEGUME RUCTE             0,19
5941234567890
TOTAL                         13,67
MASTERCARD
TERMINAL MI000000 COMERCIANT MEGA000001
VANZARE                 1234567890123
CONTACTLESS CIP
NUMAR BATCH 0001 NUMAR CHITANTA 000123
DATA 06.11.26               ORA 16:42:25
SUMA 13,67 RON
CARD                        13,67
REST                         0,00
AI PRIMIT 4 PUNCTE LOIALITATE`;
export const MEGA = lines(MEGA_TEXT);

// Typical mistakes: a price 5,99 read as 5,39, 0,19 read as 0,135, the total as 43,67 and the card slip as 13-67.
export const MEGA_MISREAD = lines(MEGA_TEXT
  .replace('5,99/ Kg', '5,39/ Kg')
  .replace('0,19', '0,135')
  .replace('TOTAL                         13,67', 'TOTAL                         43,67')
  .replace('SUMA 13,67 RON', 'SUMA 13-67 RON'));

// A shop without a profile.
export const FRESHMART = lines(`FRESHMART SRL
Str. Exemplu nr. 10, Bucuresti
CUI RO1234567
BON FISCAL

Lapte 1L                      7,49
Paine alba                    4,20
2 x 3,50
Mere rosii                    7,00
Detergent lichid             23,90

TOTAL                        42,59
CARD                         42,59

DATA: 10-12-2026   ORA: 09:30
Va multumim!`);
