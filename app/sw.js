// Offline support: network-first (so updates show up right away), cache as fallback.
// The big text-reading files in /vendor/ never change: they are kept in their own cache and served from it first,
// so an app update does not download them again.
const CACHE = 'budget-v10';
const VENDOR = 'budget-vendor-v1';
const ASSETS = [
  './', 'index.html', 'css/styles.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png',
  'js/app.js', 'js/util.js', 'js/store.js', 'js/stats.js', 'js/charts.js', 'js/ui.js', 'js/csv.js', 'js/sync.js', 'js/people-editor.js', 'js/keep-typing.js',
  'js/script.js', 'js/receipts-store.js', 'js/shop-store.js', 'js/shop/insights.js', 'js/shop/meals.js', 'js/shop/inventory.js',
  'js/views/home.js', 'js/views/current.js', 'js/views/add.js', 'js/views/stats.js', 'js/views/history.js', 'js/views/settings.js', 'js/views/welcome.js',
  'js/views/shop.js', 'js/views/shop-common.js', 'js/views/shop-receipts.js', 'js/views/shop-list.js', 'js/views/shop-meals.js',
  'js/views/shop-inventory.js', 'js/views/shop-restock.js', 'js/views/shop-budget.js', 'js/views/shop-prices.js',
  'js/receipts/names.js', 'js/receipts/profiles.js', 'js/receipts/parse.js', 'js/receipts/lines.js',
  'js/receipts/image.js', 'js/receipts/ocr.js', 'js/receipts/pdf.js', 'js/receipts/read.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== VENDOR).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function vendorFirst(req) {
  const cache = await caches.open(VENDOR);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.status === 200) cache.put(req, res.clone()).catch(() => {});
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.includes('/vendor/')) { e.respondWith(vendorFirst(req)); return; }
  e.respondWith(
    fetch(req)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))),
  );
});
