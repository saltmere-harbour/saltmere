// Saltmere service worker: keeps the app's own files so it opens with no signal. It never touches the diary.
//
// Bump rules:
// 1. Any change to any file in app/ needs a new VERSION here, in the same upload. Without it, phones keep the
//    old files. Never reuse a number: the new files would land in the running version's cache.
// 2. A new, renamed or removed file also changes FILES. tests/core.test.py fails if the two disagree.
// 3. A new version waits until the person taps "Update ready". Don't call skipWaiting anywhere else.
// 4. Before release, restore last month's backup with the new version (see the architecture doc).
const VERSION = '1.1.0';

const FILES = [
  'index.html', 'app.css', 'manifest.webmanifest',
  'ui.js', 'core.js', 'core-db.js', 'core-rules.js', 'core-backup.js', 'core-sample.js',
  'icon-180.png', 'icon-192.png', 'icon-512.png',
];

const SCOPE = self.registration.scope;
const PREFIX = `saltmere-app:${SCOPE}:`; // the address is shared with other GitHub Pages projects: only touch our own
const CACHE = PREFIX + VERSION;
const URLS = new Set(FILES.map((f) => new URL(f, SCOPE).href));

self.addEventListener('install', (e) => {
  // addAll keeps every file or none. 'reload' skips the browser's own cache, which could hand back old files.
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll([...URLS].map((u) => new Request(u, { cache: 'reload' }))))
    .catch(async (err) => { await caches.delete(CACHE); throw err; }));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
    await self.clients.claim(); // so the very first visit already works offline
  })());
});

self.addEventListener('message', (e) => {
  if (e.data?.type === 'skipWaiting') self.skipWaiting();
  if (e.data?.type === 'version') e.ports[0]?.postMessage(VERSION);
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  url.search = '';
  url.hash = '';
  if (url.href === SCOPE) url.pathname += 'index.html';
  if (e.request.method !== 'GET' || !URLS.has(url.href)) return;
  // Only this version's files, so old and new are never mixed.
  e.respondWith(caches.open(CACHE).then((c) => c.match(url.href)).then((hit) => hit ?? fetch(e.request)));
});
