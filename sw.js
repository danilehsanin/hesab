// Offline cache for GitHub Pages hosting (ignored inside the claude.ai artifact).
// scripts/build-site.mjs rewrites VERSION and PRECACHE on every deploy, so the whole app is cached at install.
// Strategy: NETWORK-FIRST for everything same-origin (so a new deploy shows up on the very next open when online),
// falling back to the cache after 4 s or when offline. data/*.json (rates): same, never from the HTTP cache.
const VERSION = 'hesab-dev';
const PRECACHE = ['./', './index.html', './manifest.webmanifest', './src/ui/app.js', './src/ui/styles/app.css', './assets/fonts/Vazirmatn-var.woff2'];
self.addEventListener('install', (e) => {
  // cache:'reload' bypasses the browser HTTP cache so the precache is never filled with stale files.
  e.waitUntil(caches.open(VERSION).then((c) => Promise.all(PRECACHE.map((u) => fetch(new Request(u, { cache: 'reload' })).then((r) => { if (!r.ok) throw new Error(u); return c.put(u, r); })))));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => { if (e.data === 'version') e.source?.postMessage({ version: VERSION }); });
const TIMEOUT = 4000;
function networkFirst(req) {
  const net = fetch(req, { cache: 'no-store' }).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
    return res;
  });
  const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), TIMEOUT));
  return Promise.race([net, timeout]).catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || net.catch(() => caches.match('./index.html'))));
}
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(networkFirst(req));
});
