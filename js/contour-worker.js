// Draws contour tiles away from the page, so the map stays smooth.
import { GRID, contourLines, encode, smooth } from './contours.js';
import { SIZE, elevationTile } from './elevation.js';

async function tile(z, x, y) {
  const n = 2 ** z, around = [-1, 0, 1];
  const near = await Promise.all(around.flatMap((dy) => around.map((dx) =>
    (y + dy < 0 || y + dy >= n ? null : elevationTile(z, (x + dx + n) % n, y + dy)))));
  const own = near[4];
  if (!own) throw new Error('No elevation tile');
  const grid = new Float32Array(GRID * GRID);
  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) {
      let px = i - 1, py = j - 1;
      const tx = px < 0 ? 0 : px < SIZE ? 1 : 2, ty = py < 0 ? 0 : py < SIZE ? 1 : 2;
      let data = near[ty * 3 + tx];
      if (data) { px = (px + SIZE) % SIZE; py = (py + SIZE) % SIZE; }
      else { data = own; px = Math.max(0, Math.min(SIZE - 1, px)); py = Math.max(0, Math.min(SIZE - 1, py)); }
      const k = (py * SIZE + px) * 4;
      grid[j * GRID + i] = data[k] * 256 + data[k + 1] + data[k + 2] / 256 - 32768;
    }
  }
  return encode(contourLines(smooth(grid), z < 12 ? 100 : z < 13 ? 50 : 10));
}

self.onmessage = async ({ data: { id, z, x, y } }) => {
  try {
    const { buffer } = await tile(z, x, y);
    self.postMessage({ id, buffer }, [buffer]);
  } catch (e) { self.postMessage({ id, error: e.message }); }
};
