// QR codes, so that a phone can open a link shown on a computer. Only what links need: text as bytes,
// the lowest error correction (a screen is clean) and up to 117 squares a side, which phones still read.
// The steps have the names of the standard, ISO/IEC 18004.

const LARGEST = 25; // version: the size, 17 + 4 × version squares a side
// For each version, from 1: check bytes in each block, and the number of blocks.
const CHECKS = [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26];
const BLOCKS = [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12];

/** All bytes a version holds, data and checks. */
function bytesIn(version) {
  let squares = (16 * version + 128) * version + 64;
  if (version > 1) {
    const n = Math.floor(version / 7) + 2;
    squares -= (25 * n - 10) * n - 55;
    if (version > 6) squares -= 36;
  }
  return Math.floor(squares / 8);
}
const dataIn = (version) => bytesIn(version) - CHECKS[version - 1] * BLOCKS[version - 1];

/** Multiplies in the field of 256 numbers that the check bytes use. */
function times(a, b) {
  let out = 0;
  for (let i = 7; i >= 0; i--) {
    out = (out << 1) ^ ((out >>> 7) * 0x11d);
    out ^= ((b >>> i) & 1) * a;
  }
  return out;
}

/** Reed-Solomon check bytes. */
function checksFor(data, count) {
  const divisor = new Array(count).fill(0);
  divisor[count - 1] = 1;
  for (let i = 0, root = 1; i < count; i++, root = times(root, 2)) {
    for (let j = 0; j < count; j++) divisor[j] = times(divisor[j], root) ^ (divisor[j + 1] ?? 0);
  }
  const rest = new Array(count).fill(0);
  for (const b of data) {
    const factor = b ^ rest.shift();
    rest.push(0);
    divisor.forEach((d, i) => { rest[i] ^= times(d, factor); });
  }
  return rest;
}

/** The data with its length in front and padding behind. */
function fill(bytes, version) {
  const bits = [], put = (value, n) => { for (let i = n - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
  const room = dataIn(version);
  put(4, 4); // bytes
  put(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, room * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const out = [];
  for (let i = 0; i < bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; out.length < room; pad ^= 0xec ^ 0x11) out.push(pad);
  return out;
}

/** Splits the data into blocks, adds the checks, and deals them out in turns. */
function interleave(data, version) {
  const count = BLOCKS[version - 1], checks = CHECKS[version - 1];
  const short = Math.floor(data.length / count), long = data.length % count; // the last `long` blocks have one more
  const blocks = [];
  for (let i = 0, at = 0; i < count; i++) {
    const size = short + (i >= count - long ? 1 : 0);
    blocks.push(data.slice(at, at + size));
    at += size;
  }
  const ends = blocks.map((b) => checksFor(b, checks)), out = [];
  for (let k = 0; k <= short; k++) for (const b of blocks) if (k < b.length) out.push(b[k]);
  for (let k = 0; k < checks; k++) for (const e of ends) out.push(e[k]);
  return out;
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** How hard a code is to read: long runs, blocks, shapes like the corners, too much of one colour. */
function penalty(dark) {
  const size = dark.length;
  let out = 0, black = 0;
  for (const line of [...dark, ...dark.map((_, x) => dark.map((row) => row[x]))]) {
    const text = line.map(Number).join('');
    for (const [run] of text.matchAll(/0{5,}|1{5,}/g)) out += run.length - 2;
    out += 40 * [...text.matchAll(/(?=00001011101|10111010000)/g)].length;
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = dark[y][x];
      black += v;
      if (x && y && v === dark[y - 1][x] && v === dark[y][x - 1] && v === dark[y - 1][x - 1]) out += 3;
    }
  }
  return out + 10 * Math.floor(Math.abs((black * 20) / size ** 2 - 10));
}

/** The code as rows of true (dark) and false, or null when the text is too long for one. */
export function qr(text) {
  const bytes = new TextEncoder().encode(text);
  let version = 1;
  while (version <= LARGEST && bytes.length + (version < 10 ? 2 : 3) > dataIn(version)) version++;
  if (version > LARGEST) return null;

  const size = 17 + 4 * version;
  const dark = Array.from({ length: size }, () => new Array(size).fill(false));
  const fixed = Array.from({ length: size }, () => new Array(size).fill(false)); // not for data
  const set = (x, y, on) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    dark[y][x] = !!on;
    fixed[y][x] = true;
  };

  // Timing lines, the three corners and the small squares that help with a skewed picture.
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) {
      const ring = Math.max(Math.abs(x), Math.abs(y));
      set(cx + x, cy + y, ring !== 2 && ring !== 4);
    }
  }
  if (version > 1) {
    const n = Math.floor(version / 7) + 2, step = Math.floor((version * 8 + n * 3 + 5) / (n * 4 - 4)) * 2;
    const at = [6, ...Array.from({ length: n - 1 }, (_, i) => size - 7 - (n - 2 - i) * step)];
    at.forEach((cx, i) => at.forEach((cy, j) => {
      if ((!i && !j) || (!i && j === n - 1) || (i === n - 1 && !j)) return; // a corner is there
      for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(cx + x, cy + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
    }));
  }
  if (version > 6) {
    let rest = version;
    for (let i = 0; i < 12; i++) rest = (rest << 1) ^ ((rest >>> 11) * 0x1f25);
    const bits = (version << 12) | rest;
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3), b = Math.floor(i / 3);
      set(a, b, (bits >>> i) & 1);
      set(b, a, (bits >>> i) & 1);
    }
  }
  /** Says which mask is used, twice. */
  const format = (mask) => {
    const data = (1 << 3) | mask; // 1 is the lowest error correction
    let rest = data;
    for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >>> 9) * 0x537);
    const bits = ((data << 10) | rest) ^ 0x5412, bit = (i) => (bits >>> i) & 1;
    for (let i = 0; i < 6; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  format(0);

  // The data goes up and down in columns two wide, from the right.
  const all = interleave(fill(bytes, version), version);
  let i = 0;
  for (let right = size - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right = 5; // the timing line
    for (let k = 0; k < size; k++) {
      const y = up ? size - 1 - k : k;
      for (const x of [right, right - 1]) {
        if (fixed[y][x]) continue;
        dark[y][x] = !!((all[i >>> 3] >>> (7 - (i & 7))) & 1);
        i++;
      }
    }
  }

  const flip = (mask) => dark.forEach((row, y) => row.forEach((_, x) => { if (!fixed[y][x] && MASKS[mask](x, y)) row[x] = !row[x]; }));
  let best = 0, least = Infinity;
  MASKS.forEach((_, m) => {
    flip(m); format(m);
    const p = penalty(dark);
    if (p < least) { least = p; best = m; }
    flip(m); // back to how it was
  });
  flip(best); format(best);
  return dark;
}

/** The code as an SVG picture, with the white edge that readers need. */
export function drawQr(rows) {
  const size = rows.length + 8;
  const path = rows.flatMap((row, y) => row.flatMap((on, x) => (on ? [`M${x + 4} ${y + 4}h1v1h-1z`] : []))).join('');
  return `<svg viewBox="0 0 ${size} ${size}" role="img" aria-label="QR code with the link" shape-rendering="crispEdges">`
    + `<path fill="#fff" d="M0 0h${size}v${size}H0z"/><path d="${path}"/></svg>`;
}
