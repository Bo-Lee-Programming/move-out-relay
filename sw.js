// Offline-first app shell: precache everything, serve cache first, refresh in background.
const CACHE = 'mor-v4';
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './icon.svg',
  './src/app.js',
  './src/core/store.js',
  './src/core/impact.js',
  './src/core/allocate.js',
  './src/core/slots.js',
  './src/core/partners.js',
  './src/core/qr.js',
  './src/core/sha256.js',
  './src/core/demo.js',
  './src/core/season.js',
  './src/core/repair.js',
  './src/core/warehouse.js',
  './src/core/staffing.js',
  './src/core/points.js',
  './src/data/contexts.js',
  './src/data/catalog.js',
  './src/data/warm.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((hit) => {
      const net = fetch(e.request)
        .then((res) => {
          if (res.ok) caches.open(CACHE).then((c) => c.put(e.request, res.clone()));
          return res;
        })
        .catch(() => hit);
      return hit || net;
    }),
  );
});
