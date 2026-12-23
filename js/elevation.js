// Elevation from the open Terrarium tiles: lookups for unrouted sections, and raw tiles for slope shading.
const Z = 13;
export const DEM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export const SIZE = 256;
const tiles = new Map();

async function loadTile(z, x, y) {
  const res = await fetch(DEM_URL.replace('{z}', z).replace('{x}', x).replace('{y}', y), {
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Elevation tile ${res.status}`);
  const bmp = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const ctx = new OffscreenCanvas(SIZE, SIZE).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  return ctx.getImageData(0, 0, SIZE, SIZE).data;
}

export function elevationTile(z, x, y) {
  const key = `${z}/${x}/${y}`;
  if (!tiles.has(key)) {
    if (tiles.size > 80) tiles.delete(tiles.keys().next().value);
    tiles.set(key, loadTile(z, x, y).catch(() => { tiles.delete(key); return null; }));
  }
  return tiles.get(key);
}

/** Returns new [lng, lat, ele] coordinates; ele is null where no data could be loaded. */
export async function withElevation(coords) {
  const n = 2 ** Z;
  return Promise.all(coords.map(async ([lng, lat]) => {
    const s = Math.sin((lat * Math.PI) / 180);
    const px = ((lng + 180) / 360) * n;
    const py = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
    const x = Math.floor(px), y = Math.floor(py);
    const data = await elevationTile(Z, x, y);
    if (!data) return [lng, lat, null];
    const i = (Math.floor((py - y) * SIZE) * SIZE + Math.floor((px - x) * SIZE)) * 4;
    return [lng, lat, data[i] * 256 + data[i + 1] + data[i + 2] / 256 - 32768];
  }));
}
