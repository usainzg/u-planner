// Contour lines from elevation tiles, as MapLibre vector tiles. Runs in contour-worker.js.
const EXTENT = 4096;

/** A 256-pixel tile plus one pixel of each neighbour, so lines meet at the edges. */
export const GRID = 258;

/** Light smoothing, which removes the stair steps of the elevation model. */
export function smooth(grid, n = GRID) {
  const pass = (from, step, cross) => {
    const to = new Float32Array(from);
    for (let a = 0; a < n; a++) for (let b = 1; b < n - 1; b++) {
      const i = a * cross + b * step;
      to[i] = (from[i - step] + 2 * from[i] + from[i + step]) / 4;
    }
    return to;
  };
  return pass(pass(grid, 1, n), n, 1);
}

/** Lines of equal height as [{ ele, line: [x, y, x, y, …] }] in grid units, by marching squares. */
export function contourLines(grid, interval, n = GRID) {
  const levels = new Map(); // height → segments keyed by the grid edges they join
  for (let y = 0; y < n - 1; y++) {
    for (let x = 0; x < n - 1; x++) {
      const i = y * n + x, a = grid[i], b = grid[i + 1], c = grid[i + n + 1], d = grid[i + n];
      const lo = Math.min(a, b, c, d), hi = Math.max(a, b, c, d);
      for (let e = Math.floor(lo / interval) * interval + interval; e <= hi; e += interval) {
        // Edges are numbered so that neighbouring cells agree: 2i along x, 2i + 1 along y.
        const hit = [];
        if ((a < e) !== (b < e)) hit.push(2 * i);
        if ((b < e) !== (c < e)) hit.push(2 * (i + 1) + 1);
        if ((d < e) !== (c < e)) hit.push(2 * (i + n));
        if ((a < e) !== (d < e)) hit.push(2 * i + 1);
        if (hit.length < 2) continue;
        // A saddle has two lines; its middle decides which corners they cut off.
        if (hit.length === 4 && ((a + b + c + d) / 4 < e) === (a < e)) hit.push(hit.shift());
        if (!levels.has(e)) levels.set(e, new Map());
        const links = levels.get(e);
        for (let k = 0; k < hit.length; k += 2) {
          for (const [p, q] of [[hit[k], hit[k + 1]], [hit[k + 1], hit[k]]]) {
            if (links.has(p)) links.get(p).push(q); else links.set(p, [q]);
          }
        }
      }
    }
  }
  const out = [];
  for (const [ele, links] of levels) {
    const point = (edge) => {
      const i = edge >> 1, x = i % n, y = (i - x) / n, next = edge & 1 ? i + n : i + 1;
      const t = (ele - grid[i]) / (grid[next] - grid[i]);
      return edge & 1 ? [x, y + t] : [x + t, y];
    };
    const walk = (start) => {
      const line = point(start);
      let at = start;
      for (;;) {
        const next = links.get(at)?.pop();
        if (next === undefined) break;
        const back = links.get(next);
        back.splice(back.indexOf(at), 1);
        line.push(...point(next));
        at = next;
      }
      if (line.length > 6) out.push({ ele, line });
    };
    for (const [edge, to] of links) if (to.length === 1) walk(edge); // open ends first
    for (const [edge, to] of links) if (to.length) walk(edge);
  }
  return out;
}

// ---- Mapbox Vector Tile encoding (protocol buffers) ----
function varint(out, v) {
  while (v > 127) { out.push((v & 127) | 128); v >>>= 7; }
  out.push(v);
}
const zigzag = (v) => ((v << 1) ^ (v >> 31)) >>> 0;
function field(out, id, bytes) {
  varint(out, (id << 3) | 2);
  varint(out, bytes.length);
  for (const b of bytes) out.push(b);
}
/** One layer named "contour" whose features carry `ele`. */
export function encode(lines, n = GRID) {
  if (!lines.length) return new Uint8Array();
  const heights = [...new Set(lines.map((l) => l.ele))], scale = EXTENT / (n - 2);
  const layer = [];
  field(layer, 1, new TextEncoder().encode('contour'));
  for (const { ele, line } of lines) {
    const geometry = [];
    let px = 0, py = 0, moves = 0;
    const steps = [];
    for (let i = 0; i < line.length; i += 2) {
      // Pixel values sit at pixel centres, and the grid starts one pixel outside the tile.
      const x = Math.round((line[i] - 0.5) * scale), y = Math.round((line[i + 1] - 0.5) * scale);
      if (i && x === px && y === py) continue;
      if (i) { varint(steps, zigzag(x - px)); varint(steps, zigzag(y - py)); moves++; }
      else { varint(geometry, 9); varint(geometry, zigzag(x)); varint(geometry, zigzag(y)); }
      px = x; py = y;
    }
    if (!moves) continue;
    varint(geometry, (moves << 3) | 2);
    for (const b of steps) geometry.push(b);
    const feature = [], tags = [0];
    varint(tags, heights.indexOf(ele));
    field(feature, 2, tags);
    feature.push(3 << 3, 2); // a line
    field(feature, 4, geometry);
    field(layer, 2, feature);
  }
  field(layer, 3, new TextEncoder().encode('ele'));
  for (const h of heights) {
    const value = [6 << 3]; // signed integer
    varint(value, zigzag(h));
    field(layer, 4, value);
  }
  layer.push(5 << 3); varint(layer, EXTENT);
  layer.push(15 << 3, 2);
  const tile = [];
  field(tile, 3, layer);
  return new Uint8Array(tile);
}
