# Home Budget

A free, mobile-first web app for a shared home budget for **one to six people**. It started from the `NewBudget_sys` Google Sheet.
It is a static site written in plain HTML, CSS and JavaScript. There is no build step, no server and no dependencies. It is hosted for free on GitHub Pages
and can be installed on a phone ("Add to Home Screen"). It also works offline.

## Screens

| App screen | Sheet equivalent | What it does |
|---|---|---|
| **Home** | Top-right "at a glance" | Shows what is left this month, income vs expenses, how much is still to pay and each person's fair share. It also shows who paid what and who owes whom to even out, a category donut and the unpaid items. |
| **Month** | Bottom-right current expenses | Lists this month's expenses under To pay / Paid / All. Tap ✓ to mark an item paid (it moves to the back), tap the name to swap the payer, and tap a row to edit it. |
| **Add** | Top-left "Add to database" + left "Smart Recurring" | **Expense** form with quick-fill chips and autofill from past entries. **Income** per person, with "copy last month's income". **From last month** lets you pick last month's bills, adjust the amount or payer, and add them to this month. You can add an entry to any budget month, including last month. |
| **Stats** | Right-side detailed view / trend analyzer | Shows a 6/12/24-month trend and categories vs last month. Category drill-down shows top items, times bought, last and total amounts. It also has a who-paid-by-month table and a month-vs-month comparison. |
| **History** | `DB_Transactions` | Every transaction, with search and filters (type, status, month, category, payer) and month totals. |
| **Shop** | *(new)* `DB_Receipts`, `DB_ReceiptItems` | Add a shopping receipt (photo, screenshot or PDF). The items and prices are read for you, you check them, and they are kept in the sheet so prices can be compared between shops later. See **Receipts** below. |
| **Settings** (⚙) | `DB_Setup` | People, currency and categories. Import and export as CSV or JSON. |

Every screen has a compact month switcher at the top right, and most have a row of quick stats.
The selector at the top left (**All** or one person) narrows **Home, Month and Stats** to one person's expenses and income.
With two people it is a pair of pills; with three or more it is a button that opens a small menu.
"Spent vs income" shows everyone and turns green → orange → red as expenses approach and pass income.

The layout adapts to the number of people:
* **1 person:** nothing is ever assigned to a payer (no selector, no "paid by"), and "Still to pay" shows more rows.
* **2 people:** adds "fair share" and the "who paid more" line.
* **3–6 people:** more room for "Spent vs income"; no fair-share comparison.

Names are compared without notes in brackets, so "Chiria (cash)" and "Chiria" count as one expense in Stats and
in the quick-add / copy-from-last-month features. Expenses whose name contains a keyword (Joint, Cash, …) are
coloured everywhere; edit the keywords in **Settings → Highlight colours**.

## Receipts (Shop tab)

Tap **Add a receipt**, choose a photo, a screenshot or a PDF (several at once is fine), and the app reads it **on your phone**:

* **PDF with text** (Kaufland, Sezamo, …): the printed text is used as it is, which is exact.
* **Photo or screenshot** (Lidl, Mega Image, …): read with an OCR engine (Tesseract compiled to WebAssembly, Romanian language data) that runs
  inside the browser. **Nothing is uploaded anywhere.** The first time, about 6 MB of reader files are downloaded and then kept for offline use.
  If a reading does not add up, the app automatically tries other image settings and keeps the best one.

You then see a **check screen**: store, date, time, total and every line with quantity, price, discount and VAT. Anything that does not add up is
marked ⚠ (for example a price that was misread, or items that do not sum to the total), and values the app repaired by itself are marked ✎.
Tap a line to fix it, add a missing line, or switch the store. Saving writes one row per receipt to a **`DB_Receipts`** tab and one row per item to
**`DB_ReceiptItems`** (with a normalized product name, so the same product can be matched across shops). Saving the same receipt twice shows a warning first. Receipts are kept on the phone first and sent to the sheet in the background, like the budget.

**Store profiles** (`app/js/receipts/profiles.js`) describe how each shop prints its receipts: Lidl, Kaufland, Sezamo and Mega Image, plus a generic
fallback for any other shop. A new shop is one more entry in that file (how to recognize it, where the items start and end, how quantity, discount and
total lines look), plus an invented sample in `tests/fixtures.mjs`. The reading engine itself is `app/js/receipts/parse.js`.

Privacy: receipts contain card digits, addresses and sometimes names, so **no real receipt is stored in this repository**; the tests use invented ones.
Your receipts live only on your phone and in your own sheet.

## Data

* **Shared mode (recommended):** the app reads and writes a Google Sheet (`DB_Transactions` tab, plus an `App_Settings` tab
  for names, categories and colours) through a small Apps Script that lives in **your own** Google account and is protected
  by a secret key. Setup takes about 10 minutes: **[app/apps-script/SETUP.md](app/apps-script/SETUP.md)**.
  The app can copy the script for you with a fresh secret filled in, and **Share via…** invites other phones.
  Each phone keeps a local copy and a queue of changes, so it is fast, works offline and catches up later.
* **Local mode:** without a connection, data lives only in this browser (`localStorage`).
  Use **Settings → Export / Import** to back it up or move it.

The Shop tab needs script **version 3**. If your sheet still runs an older script, the Shop tab shows a short "one quick update" box with a
**Copy new script** button (it fills in your secret); receipts wait safely on the phone until the script is updated.

Code: `app/js/store.js` (local copy, change queue, settings sync), `app/js/receipts-store.js` (the same for receipts), `app/js/sync.js` (talks to the script),
`app/apps-script/Code.gs` (the script).

## Run locally

```bash
cd app && python3 -m http.server 8000
# open http://localhost:8000
```

## Tests

```bash
npm test      # or: node --test      (Node 20 or newer, nothing to install)
```

They cover the receipt reader (one invented receipt per shop, with and without typical reading mistakes), the helper functions, and the Apps Script
(`Code.gs` runs against a small in-memory stand-in for Google Sheets).

## Deploy (free)

1. Merge into `main`.
2. In GitHub go to **Settings → Pages → Source**, choose **GitHub Actions**, and save.
3. The workflow in `.github/workflows/pages.yml` publishes the `app/` folder to
   `https://<user>.github.io/<repo>/`.

GitHub Pages is free for public repositories. The code is public, but your budget data is **not** in the repo. If you want
the repo private, Cloudflare Pages or Netlify host private repos for free. Point them at the `app/` folder.

## Structure

```
app/
  index.html, manifest.webmanifest, sw.js, icons/
  css/styles.css
  js/app.js        router, shared actions
  js/store.js      data layer + storage adapter
  js/stats.js      calculations (pure)
  js/charts.js     tiny SVG charts
  js/csv.js        import/export
  js/sync.js       Google Sheet API client, invite codes
  js/people-editor.js  1–6 people editor
  js/ui.js         shared components, edit sheet
  js/script.js     the Apps Script template + "copy script with my secret" helpers
  js/receipts-store.js  saved receipts and items (local copy + change queue)
  js/receipts/     reading a receipt: profiles.js (per shop), parse.js (engine), read.js (PDF or picture → lines),
                   pdf.js, ocr.js, image.js, lines.js, names.js
  js/views/*.js    one file per screen
  vendor/          pdf.js and Tesseract (OCR) with their licences, see vendor/README.md
  apps-script/     Code.gs (Google Sheet backend) + SETUP.md
tests/             node --test: receipt reader, helpers, Apps Script (invented receipts only)
```
