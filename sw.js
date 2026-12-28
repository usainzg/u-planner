// Lets the app itself open without a connection, and serves maps saved for offline use.
const CACHE = 'u-planner';
// Every file of the app. A new file must be added here, or the app will not open offline: the tests check it.
const LOGIC = [ // js/
  'app', 'backup', 'card', 'chart', 'colours', 'contour-worker', 'contours', 'days', 'elevation', 'format', 'geo',
  'gpx', 'map', 'match', 'offline', 'organic', 'outdoor', 'pace', 'places', 'planner', 'poster', 'profile',
  'qr', 'recording', 'router', 'search', 'share', 'slope', 'stages', 'store', 'stray', 'tile-places', 'trails', 'turns',
  'valhalla', 'variants', 'weather',
];
const SCREEN = [ // js/ui/
  'breakdown-view', 'compare-view', 'days-view', 'drop-view', 'files-view', 'loops-view', 'measure', 'offline-view',
  'outing-view', 'places-view', 'position-view', 'recordings-view', 'render', 'saved-view', 'screen', 'search-view',
  'section-view', 'settings-view', 'share-view', 'shared', 'stages-view', 'stops-view', 'stretch-view',
  'tabs-view', 'timing-view', 'tools-view', 'trails-view', 'variants-view', 'weather-view',
];
const FILES = [
  './', 'css/style.css', 'manifest.webmanifest', 'icons/192.png',
  ...LOGIC.map((f) => `js/${f}.js`),
  ...SCREEN.map((f) => `js/ui/${f}.js`),
  ...[
    'maplibre-gl.css',
    'maplibre-gl.mjs',
    'maplibre-gl-shared.mjs',
    'maplibre-gl-worker.mjs',
  ].map((f) => `vendor/maplibre/${f}`),
];

const MAPS = ['tiles.openfreemap.org', 'www.ign.es', 'wmts-mapa-lidar.idee.es', 'www.geo.euskadi.eus', 's3.amazonaws.com'];

const OWN = new Set(FILES.map((f) => new URL(f, self.location).href));
let replaced = false; // this worker took the place of an earlier version
const fresh = () => FILES.map((f) => new Request(f, { cache: 'no-cache' }));

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(async (c) => {
    replaced = Boolean(await c.match('./'));
    await c.addAll(fresh());
  }));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim().then(() => replaced && announce())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (MAPS.includes(url.hostname)) { e.respondWith(mapFile(e.request, url)); return; }
  const key = (url.origin + url.pathname).replace(/index\.html$/, '');
  if (!OWN.has(key)) return;
  // Stored copy first, so the app opens at once even with a weak signal.
  e.respondWith(caches.open(CACHE).then((c) => c.match(key)).then((hit) => (hit ? askAgain(hit) : fetch(e.request))));
  if (e.request.mode === 'navigate') e.waitUntil(update());
});

/** Without this the browser may reuse its own copy for some minutes, and a reload would still show the version before. */
function askAgain(stored) {
  const headers = new Headers(stored.headers);
  headers.set('Cache-Control', 'no-cache');
  return new Response(stored.body, { status: stored.status, statusText: stored.statusText, headers });
}

async function announce() {
  for (const page of await self.clients.matchAll()) page.postMessage('updated');
}

let updating = null;
/** Look for a new version once the page has loaded. All files are replaced together, so versions never mix. */
function update() {
  updating ??= (async () => {
    try {
      await new Promise((r) => setTimeout(r, 4000));
      const cache = await caches.open(CACHE), requests = fresh();
      const now = await Promise.all(requests.map((r) => fetch(r)));
      if (!now.every((r) => r.ok)) return;
      const mark = (r) => r?.headers.get('ETag') ?? r?.headers.get('Last-Modified');
      const before = await Promise.all(requests.map((r) => cache.match(r.url)));
      if (now.every((r, i) => mark(r) === mark(before[i]))) return;
      await Promise.all(now.map((r, i) => cache.put(requests[i].url, r)));
      await announce();
    } catch { /* no connection: keep the stored version */ } finally { updating = null; }
  })();
  return updating;
}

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
