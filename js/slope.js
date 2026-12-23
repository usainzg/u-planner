// Terrain steepness, computed in the browser from elevation tiles.
import { SIZE, elevationTile } from './elevation.js';

export const SLOPES = [
  { from: 30, rgb: [245, 215, 0], label: '30–35°' },
  { from: 35, rgb: [245, 130, 0], label: '35–40°' },
  { from: 40, rgb: [215, 30, 30], label: '40–45°' },
  { from: 45, rgb: [120, 40, 160], label: 'Over 45°' },
];

/** RGBA pixels for a Terrarium tile whose pixels are `metres` across. */
export function shadeSlopes(data, metres, size = SIZE) {
  const ele = new Float32Array(size * size);
  for (let i = 0; i < ele.length; i++) ele[i] = data[i * 4] * 256 + data[i * 4 + 1] + data[i * 4 + 2] / 256;
  const out = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    const n = Math.max(0, y - 1), s = Math.min(size - 1, y + 1);
    for (let x = 0; x < size; x++) {
      const w = Math.max(0, x - 1), e = Math.min(size - 1, x + 1);
      const dx = (ele[y * size + e] - ele[y * size + w]) / ((e - w) * metres);
      const dy = (ele[s * size + x] - ele[n * size + x]) / ((s - n) * metres);
      const angle = (Math.atan(Math.hypot(dx, dy)) * 180) / Math.PI;
      const band = SLOPES.findLast((b) => angle >= b.from);
      if (band) out.set([...band.rgb, 255], (y * size + x) * 4);
    }
  }
  return out;
}

/** MapLibre protocol handler for slope://z/x/y. */
export async function slopeTile({ url }) {
  const [z, x, y] = url.replace('slope://', '').split('/').map(Number);
  const data = await elevationTile(z, x, y);
  if (!data) throw new Error('No elevation tile');
  const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / 2 ** z)));
  const metres = (40075016.7 * Math.cos(lat)) / 2 ** z / SIZE;
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  canvas.getContext('2d').putImageData(new ImageData(shadeSlopes(data, metres), SIZE, SIZE), 0, 0);
  return { data: await (await canvas.convertToBlob()).arrayBuffer() };
}
