// Lets the app itself open without a connection, and serves maps saved for offline use.
const CACHE = 'u-planner';
const FILES = [
  './', 'css/style.css', 'manifest.webmanifest', 'icons/192.png',
  ...['app', 'backup', 'colours', 'elevation', 'format', 'geo', 'gpx', 'map', 'offline', 'places', 'planner', 'profile', 'router', 'share', 'slope', 'store', 'weather'].map((f) => `js/${f}.js`),
  ...['maplibre-gl.css', 'maplibre-gl.mjs', 'maplibre-gl-shared.mjs', 'maplibre-gl-worker.mjs'].map((f) => `vendor/maplibre/${f}`),
];

const MAPS = ['tiles.openfreemap.org', 'www.ign.es', 'wmts-mapa-lidar.idee.es', 'www.geo.euskadi.eus'];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (MAPS.includes(url.hostname)) { e.respondWith(mapFile(e.request, url)); return; }
  if (url.origin !== self.location.origin) return;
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

/** Saved map files (see js/offline.js) save data and work without signal. */
async function mapFile(request, url) {
  const saved = await caches.match(request.url, { ignoreVary: true });
  if (!saved) return fetch(request);
  // The street map's index names its current tiles, so prefer a fresh one while online.
  const index = url.hostname === 'tiles.openfreemap.org' && /^\/(styles\/\w+|planet)$/.test(url.pathname);
  if (!index) return saved;
  try {
    const res = await fetch(request, { signal: AbortSignal.timeout(4000) });
    return res.ok ? res : saved;
  } catch { return saved; }
}
