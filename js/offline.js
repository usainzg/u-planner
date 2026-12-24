// Saved maps: the tiles around a route, each saved map in its own browser cache. sw.js serves them.
import { cumulative, densify } from './geo.js';
import { DEM_URL } from './elevation.js';

const PREFIX = 'u-planner-map-', INFO = 'saved-map.json';
const AROUND = 700; // metres on each side of the route
// OpenFreeMap allows 3,000 tiles and 50 MB per download, 4 at a time. The same limits are used everywhere.
export const LIMIT = { tiles: 3000, bytes: 50e6, parallel: 4 };
const STREETS = 'https://tiles.openfreemap.org/';

/** Tiles as [z, x, y] within `around` metres of a line. */
export function tilesAlong(coords, zooms, around = AROUND) {
  const line = coords.length < 2 ? coords : coords.slice(1).flatMap((c, i) => densify(coords[i], c, 250));
  const out = new Map();
  for (const z of zooms) {
    const n = 2 ** z;
    const y = (lat) => Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n);
    const x = (lng) => Math.floor(((lng + 180) / 360) * n);
    for (const [lng, lat] of line) {
      const dLat = around / 111320, dLng = dLat / Math.cos((lat * Math.PI) / 180);
      for (let i = x(lng - dLng); i <= x(lng + dLng); i++) {
        for (let j = y(lat + dLat); j <= y(lat - dLat); j++) out.set(`${z}/${i}/${j}`, [z, i, j]);
      }
    }
  }
  return [...out.values()];
}
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const fill = (template, [z, x, y]) => template.replace('{z}', z).replace('{x}', x).replace('{y}', y);

/** The most detailed set of tiles that fits the limit. */
function plan(coords, min, max, spare = 0) {
  for (let top = max; top > min; top--) {
    const tiles = tilesAlong(coords, range(min, top));
    if (tiles.length + spare <= LIMIT.tiles) return tiles;
  }
  throw new Error('This route is too long for one offline map. Split it into shorter routes.');
}
const json = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error('The map service did not answer. Try again later.');
  return res.json();
};
/** Streets and Outdoor are drawn from data, so they also need fonts, symbols and (Outdoor) elevation. */
async function vectorFiles(coords, given) {
  const byUrl = typeof given === 'string', style = byUrl ? await json(given) : given;
  const source = Object.values(style.sources).find((s) => s.type === 'vector' && s.url);
  const { tiles: [template] } = await json(source.url);
  const fonts = new Set(style.layers.map((l) => l.layout?.['text-font']).filter(Array.isArray).map((f) => f.join(',')));
  const extra = byUrl ? [given, source.url] : [source.url];
  for (const font of fonts) {
    for (const range of ['0-255', '256-511', '8192-8447']) { // the letters used here
      extra.push(style.glyphs.replace('{fontstack}', encodeURI(font)).replace('{range}', range));
    }
  }
  if (style.sprite) for (const end of ['.json', '.png', '@2x.json', '@2x.png']) extra.push(style.sprite + end);
  if (![...extra, template].every((u) => u.startsWith(STREETS))) throw new Error('The street map has changed and cannot be saved right now.');
  // Contours look one tile further, so elevation covers a wider strip.
  const terrain = Object.values(style.sources).some((s) => s.type === 'raster-dem')
    ? tilesAlong(coords, range(9, 13), 2500).map((t) => fill(DEM_URL, t)) : [];
  return [...extra, ...terrain, ...plan(coords, 8, 14, extra.length + terrain.length).map((t) => fill(template, t))];
}

/** Download the map around a route. Nothing is kept unless it completes. */
export const saveMap = (options) => navigator.locks.request('u-planner-map', () => download(options));
async function download({ name, base, style, coords, bounds, signal, onProgress }) {
  const urls = style.sources?.base ? plan(coords, 9, 16).map((t) => fill(style.sources.base.tiles[0], t))
    : await vectorFiles(coords, style);
  const key = PREFIX + crypto.randomUUID(), cache = await caches.open(key);
  let next = 0, done = 0, bytes = 0, missing = 0;
  const stop = new AbortController();
  signal?.addEventListener('abort', () => stop.abort());
  const work = async () => {
    while (next < urls.length) {
      const url = urls[next++];
      for (let attempt = 0; ; attempt++) {
        if (stop.signal.aborted) throw new DOMException('Stopped', 'AbortError');
        try {
          const res = await fetch(url, { signal: stop.signal });
          if (!res.ok) throw new Error(res.status);
          const body = await res.blob();
          bytes += body.size;
          if (bytes > LIMIT.bytes) throw new RangeError('This map is over 50 MB. Choose another base map or a shorter route.');
          await cache.put(url, new Response(body, { headers: { 'Content-Type': res.headers.get('Content-Type') ?? body.type } }));
          break;
        } catch (e) {
          if (e.name === 'AbortError' || e.name === 'QuotaExceededError' || e instanceof RangeError) throw e;
          if (attempt < 2) { await new Promise((r) => setTimeout(r, 800 * (attempt + 1))); continue; }
          // A few gaps are fine, since the map shows a coarser tile there.
          if (++missing > Math.max(3, urls.length * 0.03)) throw new Error('Too much of the map failed to download. Check your connection and try again.');
          break;
        }
      }
      onProgress?.(++done / urls.length, bytes);
    }
  };
  try {
    await Promise.all(Array.from({ length: LIMIT.parallel }, work));
    const info = { key, name, base, bounds, bytes, length: cumulative(coords).at(-1), saved: Date.now() };
    const old = (await listMaps()).filter((m) => m.name === name && m.base === base && String(m.bounds) === String(bounds));
    await cache.put(INFO, new Response(JSON.stringify(info)));
    for (const m of old) await caches.delete(m.key); // saving again replaces the earlier copy
    navigator.storage?.persist?.(); // ask the browser not to clear it when space runs low
    return info;
  } catch (e) {
    stop.abort();
    await caches.delete(key);
    if (e.name === 'QuotaExceededError') throw new Error('There is not enough free space for this map.');
    throw e;
  }
}
export async function listMaps() {
  if (!('caches' in self)) return [];
  const all = await Promise.all((await caches.keys()).filter((k) => k.startsWith(PREFIX))
    .map(async (k) => (await (await caches.open(k)).match(INFO))?.json() ?? { key: k }));
  // A download cut short, by closing the app for example, has no info file.
  return all.filter((m) => m.name !== undefined).sort((a, b) => b.saved - a.saved);
}
export const deleteMap = (key) => caches.delete(key);
/** Remove downloads that never finished, unless another tab is still working on one. */
export const sweep = () => navigator.locks?.request('u-planner-map', { ifAvailable: true }, async (lock) => {
  if (!lock) return;
  for (const k of await caches.keys()) {
    if (k.startsWith(PREFIX) && !(await (await caches.open(k)).match(INFO))) await caches.delete(k);
  }
});
