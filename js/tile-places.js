// Reads named places out of the vector map tiles. They come from the same data as the places service.
// Format: https://github.com/mapbox/vector-tile-spec/tree/master/2.1
import { tilesAlong } from './offline.js';

const INDEX = 'https://tiles.openfreemap.org/planet'; // the one the map uses, so it works with saved maps too
const ZOOM = 14, MOST = 400, PARALLEL = 6;
const text = new TextDecoder();

/** The parts of a protocol buffer as [number, value]: a number, or bytes. */
function* parts(bytes) {
  let p = 0;
  const number = () => { let n = 0, m = 1, c; do { c = bytes[p++]; n += (c & 127) * m; m *= 128; } while (c & 128); return n; };
  while (p < bytes.length) {
    const key = number(), kind = key & 7;
    if (kind === 0) yield [key >>> 3, number()];
    else {
      const size = kind === 2 ? number() : kind === 5 ? 4 : 8;
      yield [key >>> 3, bytes.subarray(p, p += size)];
    }
  }
}
function numbers(bytes) {
  const out = [];
  let n = 0, m = 1;
  for (const c of bytes) { n += (c & 127) * m; if (c & 128) m *= 128; else { out.push(n); n = 0; m = 1; } }
  return out;
}
const signed = (n) => (n % 2 ? -(n + 1) / 2 : n / 2);

/** Points of the `poi` layer of a tile, shaped like answers of the places service. */
export function readPlaces(bytes, [z, x, y]) {
  const out = [];
  for (const [n, layer] of parts(bytes)) {
    if (n !== 3) continue;
    let name = '', extent = 4096;
    const keys = [], values = [], features = [];
    for (const [k, v] of parts(layer)) {
      if (k === 1) name = text.decode(v);
      else if (k === 2) features.push(v);
      else if (k === 3) keys.push(text.decode(v));
      else if (k === 4) values.push([...parts(v)].map(([type, w]) => (type === 1 ? text.decode(w) : w))[0]);
      else if (k === 5) extent = v;
    }
    if (name !== 'poi') continue;
    for (const f of features) {
      const all = Object.fromEntries(parts(f)), tags = numbers(all[2] ?? []), shape = numbers(all[4] ?? []), info = {};
      for (let i = 0; i < tags.length; i += 2) info[keys[tags[i]]] = values[tags[i + 1]];
      if (all[3] !== 1 || shape.length < 3) continue;
      const px = (x + signed(shape[1]) / extent) / 2 ** z, py = (y + signed(shape[2]) / extent) / 2 ** z;
      // Ids are ten times those of OpenStreetMap, plus the kind of object.
      const type = { 1: 'node', 2: 'way', 3: 'relation' }[all[1] % 10] ?? 'tile';
      out.push({
        type,
        id: type === 'tile' ? all[1] : Math.floor(all[1] / 10),
        lon: px * 360 - 180,
        lat: (Math.atan(Math.sinh(Math.PI * (1 - 2 * py))) * 180) / Math.PI,
        what: info.subclass,
        name: info.name,
      });
    }
  }
  return out;
}

const read = new Map(); // tiles already looked at
export async function placesInTiles(samples, radius) {
  const line = samples.filter((_, i) => i % 10 === 0 || i === samples.length - 1).map((s) => [s.lng, s.lat]);
  const tiles = tilesAlong(line, [ZOOM], radius);
  if (tiles.length > MOST) throw new Error('Too long for the map tiles.');
  const get = async (url) => {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`Tiles ${res.status}`);
    return res;
  };
  const { tiles: [template] } = await (await get(INDEX)).json(), waiting = tiles.slice(), found = new Map();
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let t = waiting.pop(); t; t = waiting.pop()) {
      const url = template.replace('{z}', t[0]).replace('{x}', t[1]).replace('{y}', t[2]);
      if (!read.has(url)) {
        if (read.size > 1000) read.clear();
        read.set(url, readPlaces(new Uint8Array(await (await get(url)).arrayBuffer()), t));
      }
      for (const p of read.get(url)) found.set(`${p.type}${p.id}`, p); // tiles overlap a little
    }
  }));
  return [...found.values()];
}
