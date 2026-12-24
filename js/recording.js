// Reads recorded activities from watches: FIT (the watch's own format), GPX and TCX.
// A recording is { id, name, device, start, distance, ascent, points }, with points as
// [seconds since the start, lng, lat, elevation|null, heart rate|null]. `distance` and `ascent`
// are the watch's own totals, or null when the file does not say.

const FIT_EPOCH = 631065600; // seconds between 1970 and FIT's 1989-12-31
const DEGREES = 180 / 2 ** 31;
// https://developer.garmin.com/fit/ : message numbers, then field numbers
const MESSAGES = { 0: 'file', 18: 'session', 20: 'record', 23: 'device' };
const MAKERS = { 1: 'Garmin', 23: 'Suunto', 32: 'Wahoo', 123: 'Polar', 294: 'COROS', 339: 'Zepp' };
const DAMAGED = 'This file is damaged or is not an activity.';

/** One field of a FIT message, or null when the watch left it empty. */
function fitValue(view, at, size, type, little) {
  const whole = (n, invalid) => (n === invalid ? null : n);
  switch (type & 0x1f) {
    case 0: case 2: case 13: return whole(view.getUint8(at), 0xff);
    case 1: return whole(view.getInt8(at), 0x7f);
    case 3: return size < 2 ? null : whole(view.getInt16(at, little), 0x7fff);
    case 4: return size < 2 ? null : whole(view.getUint16(at, little), 0xffff);
    case 5: return size < 4 ? null : whole(view.getInt32(at, little), 0x7fffffff);
    case 6: return size < 4 ? null : whole(view.getUint32(at, little), 0xffffffff);
    case 7: {
      const bytes = new Uint8Array(view.buffer, view.byteOffset + at, size), end = bytes.indexOf(0);
      return new TextDecoder().decode(end < 0 ? bytes : bytes.subarray(0, end)).trim() || null;
    }
    default: return null;
  }
}

/** The messages we need from a FIT file: [{ kind, fields: { number: value } }]. */
export function readFit(buffer) {
  const view = new DataView(buffer), out = [], kinds = new Map();
  let at = view.getUint8(0), clock = null;
  const end = at + view.getUint32(4, true);
  if (end > view.byteLength) throw new Error(DAMAGED);
  while (at < end) {
    const head = view.getUint8(at++), short = head & 0x80, local = short ? (head >> 5) & 3 : head & 15;
    if (!short && head & 0x40) {
      const little = view.getUint8(at + 1) === 0, count = view.getUint8(at + 4), fields = [];
      const kind = MESSAGES[view.getUint16(at + 2, little)];
      at += 5;
      for (let i = 0; i < count; i++, at += 3) fields.push([view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2)]);
      let extra = 0; // fields added by apps on the watch
      if (head & 0x20) for (let n = view.getUint8(at++); n > 0; n--, at += 3) extra += view.getUint8(at + 1);
      kinds.set(local, { kind, little, fields, extra });
      continue;
    }
    const def = kinds.get(local);
    if (!def) throw new Error(DAMAGED);
    const fields = {};
    for (const [number, size, type] of def.fields) {
      if (def.kind || number === 253) fields[number] = fitValue(view, at, size, type, def.little);
      at += size;
    }
    at += def.extra;
    // A short header holds only the last five bits of the time.
    if (short && clock !== null) fields[253] = clock + (((head & 31) - (clock & 31) + 32) & 31);
    if (fields[253]) clock = fields[253];
    if (def.kind) out.push({ kind: def.kind, fields });
  }
  return out;
}

function fromFit(buffer) {
  const all = readFit(buffer), of = (kind) => all.filter((m) => m.kind === kind).map((m) => m.fields);
  const [file = {}] = of('file'), sessions = of('session');
  const device = of('device').find((d) => d[0] === 0 && d[27])?.[27];
  const maker = MAKERS[file[1]] ?? '', product = file[8] ?? device ?? '';
  const total = (n) => (sessions.length && sessions.every((s) => s[n] != null) ? sessions.reduce((t, s) => t + s[n], 0) : null);
  const metres = total(9);
  return {
    device: product.toLowerCase().startsWith(maker.toLowerCase()) ? product : `${maker} ${product}`.trim(),
    distance: metres === null ? null : metres / 100, ascent: total(22),
    raw: of('record').map((r) => {
      const ele = r[78] ?? r[2];
      return [
        r[253] + FIT_EPOCH,
        r[1] == null ? NaN : r[1] * DEGREES,
        r[0] == null ? NaN : r[0] * DEGREES,
        ele == null ? null : ele / 5 - 500,
        r[3] ?? null,
      ];
    }),
  };
}

function fromXml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error(DAMAGED);
  const all = (node, tag) => [...node.getElementsByTagNameNS('*', tag)];
  const value = (node, tag) => all(node, tag)[0]?.textContent.trim() ?? '';
  const number = (s) => (s !== '' && Number.isFinite(Number(s)) ? Number(s) : null);
  const seconds = (s) => Date.parse(s) / 1000;
  const tcx = all(doc, 'Trackpoint');
  if (tcx.length) {
    const laps = all(doc, 'Lap').map((lap) => {
      const distance = [...lap.children].find((c) => c.localName === 'DistanceMeters');
      return number(distance?.textContent.trim() ?? '');
    });
    const creator = all(doc, 'Creator')[0];
    return {
      device: creator ? value(creator, 'Name') : '', ascent: null,
      distance: laps.length && laps.every((d) => d !== null) ? laps.reduce((a, b) => a + b, 0) : null,
      raw: tcx.map((p) => {
        const heart = all(p, 'HeartRateBpm')[0];
        return [
          seconds(value(p, 'Time')),
          number(value(p, 'LongitudeDegrees')) ?? NaN,
          number(value(p, 'LatitudeDegrees')) ?? NaN,
          number(value(p, 'AltitudeMeters')),
          number(heart ? value(heart, 'Value') : ''),
        ];
      }),
    };
  }
  return {
    device: doc.documentElement.getAttribute('creator') ?? '', distance: null, ascent: null,
    raw: all(doc, 'trkpt').map((p) => [
      seconds(value(p, 'time')),
      parseFloat(p.getAttribute('lon')),
      parseFloat(p.getAttribute('lat')),
      number(value(p, 'ele')),
      number(value(p, 'hr') || value(p, 'heartrate')),
    ]),
  };
}

/** Reads a file's bytes. Throws an Error with a message for the user when it cannot be used. */
export function readRecording(buffer, fileName = '') {
  const isFit = buffer.byteLength > 12 && new TextDecoder().decode(new Uint8Array(buffer, 8, 4)) === '.FIT';
  let found;
  try { found = isFit ? fromFit(buffer) : fromXml(new TextDecoder().decode(buffer)); }
  catch { throw new Error(DAMAGED); }
  const placed = found.raw.filter(([, lng, lat]) => Math.abs(lng) <= 180 && Math.abs(lat) <= 85 && (lng || lat));
  if (placed.length < 2) throw new Error('This file has no GPS positions.');
  const timed = placed.filter(([t]) => Number.isFinite(t));
  if (timed.length < placed.length / 2) throw new Error('This file has no times. Export the recorded activity, not the route.');
  const start = timed[0][0], points = [];
  for (const [t, lng, lat, ele, hr] of timed) {
    if (points.length && t - start <= points.at(-1)[0]) continue;
    points.push([t - start, lng, lat, ele, hr || null]);
  }
  if (points.length < 2) throw new Error(DAMAGED);
  const device = found.device.slice(0, 60), plain = fileName.replace(/\.[^.]+$/, '').slice(0, 60);
  // The same file added twice is one recording.
  return {
    id: `${Math.round(start)}-${points.length}-${device}`,
    name: device || plain || 'Recording',
    device,
    start: start * 1000,
    distance: found.distance,
    ascent: found.ascent,
    points,
  };
}
