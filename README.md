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
| **Shop** | *(new)* `DB_Receipts`, `DB_ReceiptItems`, `DB_Shop` | Groceries in six sections: shared **shopping list**, **receipts** (photo, screenshot or PDF, read on the phone), **meal planner**, **restock reminders**, **grocery budget** and **prices** per shop. See **Shop tab** below. |
| **Settings** (⚙) | `DB_Setup` | People, currency and categories. Import and export as CSV or JSON. |

Every screen has a compact month switcher at the top right, and most have a row of quick stats.
The selector at the top left (**All** or one person) narrows **Home, Month and Stats** to one person's expenses and income.
With two people it is a pair of pills; with three or more it is a button that opens a small menu.
On the **Shop** tab the same spot switches between the Shop sections instead.
"Spent vs income" shows everyone and turns green → orange → red as expenses approach and pass income.

The layout adapts to the number of people:
* **1 person:** nothing is ever assigned to a payer (no selector, no "paid by"), and "Still to pay" shows more rows.
* **2 people:** adds "fair share" and the "who paid more" line.
* **3–6 people:** more room for "Spent vs income"; no fair-share comparison.

Names are compared without notes in brackets, so "Chiria (cash)" and "Chiria" count as one expense in Stats and
in the quick-add / copy-from-last-month features. Expenses whose name contains a keyword (Joint, Cash, …) are
coloured everywhere; edit the keywords in **Settings → Highlight colours**.

## Shop tab

The button at the top left switches between six sections. The app remembers the last one you used.

| Section | What it does |
|---|---|
| 🛒 **Shopping list** | One list for both phones. Type `2 lapte` or `bread 500g` and press **Add**. While you type, it suggests things you bought before (with their last price) and ingredients from your recipes, even with a small typo: `mozar` suggests **Mozzarella**. A small typo in something you bought before is fixed when you add it (`mozarella` → `Mozzarella`, with Undo), and an item that is still spelled differently gets its price anyway (shown as `≈ Mozzarella`). When your name for something is nothing like the receipt (`pasta tomate` for `K. ROSII PAS.500G`), tap the item and **Which product is it?**: pick the product once, and from then on that name finds it, with its price. Tap the circle when it is in the cart. Each item shows the last price you paid and where it was cheaper, plus an estimate of the whole list. **Running low** suggests things you usually buy. Saving a receipt ticks what you bought. |
| 🧾 **Receipts** | Add a receipt and the items and prices are read for you (see below). Optionally the total is also added to the budget as an expense. |
| 🍽️ **Meal planner** | The week as a table: days down the side, Breakfast / Lunch / Dinner / Snacks across. Tap ＋ in a box to plan that meal, tap a meal to change it. When you plan a meal, **Haven't had it in a while** suggests meals and recipes you have not eaten for 2 weeks or more (oldest first), so old favourites are not forgotten. Save favourites as recipes and put the ingredients on the shopping list: you tick which ones you need, so what is already in the pantry stays off the list. |
| 🔔 **Restock reminders** | Learns how often you buy something (after it was bought on 3 different days) and reminds you when it is probably running out. Snooze or stop any reminder. |
| 💰 **Grocery budget** | Set a monthly grocery budget and see what is left, per week and per day, the pace of spending, spending by shop and whether the shopping list fits. It counts the receipts and the expenses of your grocery category without counting anything twice. |
| 🏷️ **Prices** | Every product you bought, with its price in each shop over time, a chart and the full history. Alerts tell you when a price went up or when another shop is cheaper. Shops write names differently, so you can join two names into one product (**Same product?**). **Your names for it** on a product's page keeps the names you use on the shopping list (aliases, kept in `DB_Shop` as `aliases`). One name can be given to several products (`mancare pisici` for every flavour of cat food); the list then uses the one you bought most. |

Restock reminders, price alerts and comparisons get better as more receipts are saved; with only a week of receipts they have little to work with.

### Receipts

Tap **Add a receipt**, choose a photo, a screenshot or a PDF (several at once is fine), and the app reads it **on your phone**:

* **PDF with text** (Kaufland, Sezamo, …): the printed text is used as it is, which is exact.
* **Photo or screenshot** (Lidl, Mega Image, …): read with an OCR engine (Tesseract compiled to WebAssembly, Romanian language data) that runs
  inside the browser. **Nothing is uploaded anywhere.** The first time, about 6 MB of reader files are downloaded and then kept for offline use.
  If a reading does not add up, the app automatically tries other image settings and keeps the best one.
  Coloured overlays such as the pink **COPY** watermark on Mega Image e-receipts are removed first, and small print (a screenshot
  of an e-receipt) is enlarged until each line is about 50 pixels tall and turned into crisp black and white, which stops 9 being read as 5.
  A total that only comes from adding up the items does not count as checked, so such a reading is always tried again.

You then see a **check screen**: store, date, time, total and every line with quantity, price, discount and VAT. Anything that does not add up is
marked ⚠ (for example a price that was misread, or items that do not sum to the total), and values the app repaired by itself are marked ✎.
Tap a line to fix it, add a missing line, or switch the store. Saving writes one row per receipt to a **`DB_Receipts`** tab and one row per item to
**`DB_ReceiptItems`** (with a normalized product name, so the same product can be matched across shops). Saving the same receipt twice shows a warning first. Receipts are kept on the phone first and sent to the sheet in the background, like the budget.

**Store profiles** (`app/js/receipts/profiles.js`) describe how each shop prints its receipts: Lidl, Kaufland, Sezamo and Mega Image, plus a generic
fallback for any other shop. A new shop is one more entry in that file (how to recognize it, where the items start and end, how quantity, discount and
total lines look), plus an invented sample in `tests/fixtures.mjs`. The reading engine itself is `app/js/receipts/parse.js`.

Privacy: receipts contain card digits, addresses and sometimes names, so **no real receipt is stored in this repository**; the tests use invented ones.
Your receipts live only on your phone and in your own sheet.

The shopping list, meal plan, recipes, the grocery budget and joined products are kept in one **`DB_Shop`** tab (one row each, readable, with the
full record in the last column). Changes are saved on the phone first and sent in small batches; when both phones change the same thing, the newer
change wins.

## Data

* **Shared mode (recommended):** the app reads and writes a Google Sheet (`DB_Transactions` tab, plus an `App_Settings` tab
  for names, categories and colours) through a small Apps Script that lives in **your own** Google account and is protected
  by a secret key. Setup takes about 10 minutes: **[app/apps-script/SETUP.md](app/apps-script/SETUP.md)**.
  The app can copy the script for you with a fresh secret filled in, and **Share via…** invites other phones.
  Each phone keeps a local copy and a queue of changes, so it is fast, works offline and catches up later.
* **Local mode:** without a connection, data lives only in this browser (`localStorage`).
  Use **Settings → Export / Import** to back it up or move it.

The Shop tab needs script **version 4**. If your sheet still runs an older script, the Shop tab shows a short "one quick update" box with a
**Copy new script** button (it fills in your secret); receipts, the list and the meal plan wait safely on the phone until the script is updated.

Code: `app/js/store.js` (local copy, change queue, settings sync), `app/js/receipts-store.js` (the same for receipts), `app/js/shop-store.js` (the same
for the list, meals, recipes and Shop settings), `app/js/sync.js` (talks to the script), `app/apps-script/Code.gs` (the script).

## Run locally

```bash
cd app && python3 -m http.server 8000
# open http://localhost:8000
```

## Tests

```bash
npm test      # or: node --test      (Node 20 or newer, nothing to install)
```

They cover the receipt reader (one invented receipt per shop, with and without typical reading mistakes), the helper functions, the Shop
calculations (products across shops, price alerts, restock, budget), syncing the Shop data between two phones, and the Apps Script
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
  js/shop-store.js shopping list, meals, recipes, Shop settings (local copy + change queue)
  js/shop/insights.js  Shop calculations (pure): products across shops, price alerts, restock, budget
  js/receipts/     reading a receipt: profiles.js (per shop), parse.js (engine), read.js (PDF or picture → lines),
                   pdf.js, ocr.js, image.js, lines.js, names.js
  js/views/*.js    one file per screen; shop.js switches between the shop-*.js sections
  vendor/          pdf.js and Tesseract (OCR) with their licences, see vendor/README.md
  apps-script/     Code.gs (Google Sheet backend) + SETUP.md
tests/             node --test: receipt reader, helpers, Shop calculations and sync, Apps Script (invented data only)
```
