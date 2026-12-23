// Lets the app itself open without a connection. Maps, routing and weather still need one.
const CACHE = 'u-planner';
const FILES = [
  './', 'css/style.css', 'manifest.webmanifest', 'icons/192.png',
  ...['app', 'colours', 'elevation', 'format', 'geo', 'gpx', 'map', 'places', 'planner', 'profile', 'router', 'share', 'slope', 'store', 'weather'].map((f) => `js/${f}.js`),
  ...['maplibre-gl.css', 'maplibre-gl.mjs', 'maplibre-gl-shared.mjs', 'maplibre-gl-worker.mjs'].map((f) => `vendor/maplibre/${f}`),
];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Network first, so updates appear at once and files never mix versions while online.
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = url.origin + url.pathname;
    try {
      const res = await fetch(e.request);
      if (res.ok) e.waitUntil(cache.put(key, res.clone()));
      return res;
    } catch (err) {
      const hit = await cache.match(key);
      if (hit) return hit;
      throw err;
    }
  })());
});
