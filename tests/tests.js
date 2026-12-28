import { direction, strayLimit, strayWatch } from '../js/stray.js';
import { drawPoster, fit, placeLabels } from '../js/poster.js';
import { contourLines, encode, smooth } from '../js/contours.js';
import { fromBackup, missing, newer, pick, toBackup } from '../js/backup.js';
import { tilesAlong } from '../js/offline.js';
// Open /tests/ through the local server. Routing is faked, so no network is needed.
import { analyse, climb, climbs, cumulative, densify, dist, fillElevation, infoFromRuns, modelFactors, nearest, onLine, personalTime, progress, segmentTime, simplify, sliceRuns, splits, sunTimes, tagSamples, tire } from '../js/geo.js';
import { fromGpx, givenName, isGiven, toGpx } from '../js/gpx.js';
import { nameStops } from '../js/profile.js';
import { bend, cleanTurns, flipTurns, routeTurns, sliceTurns, turnsFromHints, turnsFromManeuvers } from '../js/turns.js';
import { classify, routeLeg, summarise } from '../js/router.js';
import { Planner, geometry, pointsFromTrack } from '../js/planner.js';
import { qr } from '../js/qr.js';
import { fromLink, speedsFromLink, toLink } from '../js/share.js';
import { between, isLoop, stretches } from '../js/trails.js';
import { chooseNights, cutLine, daysOf, schedule } from '../js/days.js';
import { better, decode, fastLeg, readEdges, spread } from '../js/valhalla.js';
import { flip, lengthOf, lineOf, locate } from '../js/variants.js';
import { readRecording } from '../js/recording.js';
import { compareRecordings, kilometres, movingTime } from '../js/match.js';
import { paceFrom } from '../js/pace.js';
import { coordinates, merge, readNominatim, readPhoton } from '../js/search.js';
import { dryStretch, placesAlong } from '../js/places.js';
import { readPlaces } from '../js/tile-places.js';
import { shadeSlopes } from '../js/slope.js';
import { agreement, compass, hazards, outing, spotsAlong, weatherAt } from '../js/weather.js';
import { parsePace } from '../js/format.js';
import { isSpan, parseSpan, spanText } from '../js/format.js';
import { darkParts, figuresOf } from '../js/geo.js';
import { aimFor, stagesOf, supplies, versusPlan } from '../js/stages.js';
import { drawCard } from '../js/card.js';

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const eq = (a, b, m = '') => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`); };
const near = (a, b, tol, m = '') => { if (!(Math.abs(a - b) <= tol)) throw new Error(`${m} got ${a}, expected ${b} ± ${tol}`); };
const wait = (ms = 20) => new Promise((r) => setTimeout(r, ms));

test('distance: one degree of latitude', () => near(dist([0, 0], [0, 1]), 111195, 5));
test('climb: ignores wobble, counts real climbs', () => {
  eq(climb([0, 1, 0, 1, 0]), { up: 0, down: 0 });
  eq(climb([100, 200, 150, 300]), { up: 250, down: 50 });
  eq(climb([300, 100]), { up: 0, down: 200 });
  eq(climb([100, 98, 200]), { up: 102, down: 2 });
});
test('elevation gaps are interpolated', () => {
  eq(fillElevation([[0, 0, 10], [0, 0, null], [0, 0, 30], [0, 0, null]], [0, 5, 10, 15]), [10, 20, 30, 30]);
  eq(fillElevation([[0, 0, null]], [0]), null);
});
test('time: flat pace holds, climbs cost more', () => {
  near(segmentTime(1000, 0, 'run', 390), 390, 1);
  near(segmentTime(1000, 0, 'hike', 800), 800, 1);
  near(segmentTime(4500, 600, 'hike', 800), 5400 + 1800, 1);
  if (segmentTime(1000, 200, 'run', 390) < 700) throw new Error('climb too fast');
  if (segmentTime(1000, -350, 'run', 390) < 390) throw new Error('steep descent too fast');
});
test('figures of a section: climb, time, pace and gradient', () => {
  const samples = Array.from({ length: 101 }, (_, i) => ({ d: i * 10, time: i * 5, ele: i < 50 ? 100 + i : 149 - (i - 50) }));
  const f = figuresOf(samples, 10, 40);
  eq([f.distance, f.time, f.up, f.down, Math.round(f.pace), f.grade, f.low, f.high], [300, 150, 30, 0, 500, 10, 110, 140]);
  eq([figuresOf(samples, 0, 100).grade, figuresOf(samples, 60, 90).grade], [0, -10]);
});
test('stops: names the app makes up, and those people type', () => {
  const s = (...names) => names.map((name) => ({ name }));
  eq([givenName(undefined, []), givenName('Waypoint', s('Hut', 'Stop 3')), givenName('Peak', []), givenName('Peak', s('Peak', 'Peak 2'))], ['Stop 1', 'Stop 4', 'Peak', 'Peak 3']);
  eq(['Stop 3', 'Aid station', 'Peak 2', 'Aizkorri', 'Peak of the day', 'Stop'].map(isGiven), [true, true, true, false, false, true]);
});
test('profile: names of stops share the room above it', () => {
  const [a, b, c, d] = nameStops(['Aid station 1', 'Urbia', 'A very long name indeed', 'End'], [100, 300, 340, 590], 600);
  eq([a.text, a.x, b.text, b.end, c.text, d.text, d.end], ['Aid station 1', 112, 'Urbia', true, 'A very long name indeed', 'End', true]);
  eq(nameStops(['One', 'Two', 'Three'], [100, 120, 140], 600).map((n) => n?.text), ['One', undefined, 'Three']);
  eq(nameStops(['Aizkorri summit'], [100], 180)[0].text.endsWith('…'), true);
});
test('personal pace: hits each step, interpolates, and holds vertical speed when steeper', () => {
  const f = [1.1, 0.9, 1.4, 2.2], t = (g) => personalTime(1000, g, 400, f);
  [[-20, 440], [-10, 360], [0, 400], [10, 560], [20, 880], [5, 480], [-15, 400], [40, 1760], [-40, 880]].forEach(([g, want]) => near(t(g), want, 0.01, `${g}%`));
  eq(modelFactors('hike', 800).length, 4);
  const flat = densify([7, 46], [7, 46.05]).map((c) => [...c, 500]);
  near(analyse(flat, 'run', 400, f).time, analyse(flat, 'run', 400).time, 1);
});
test('speeds link: read and checked', () => {
  eq(speedsFromLink('#s=run:405,1.1,0.9,1.3,2.1'), { run: { pace: 405, factors: [1.1, 0.9, 1.3, 2.1] } });
  for (const bad of ['#s=', '#s=run:405', '#s=run:9,1,1,1,1', '#s=swim:405,1,1,1,1', '#s=run:405,1,1,1,99']) { let threw = false; try { speedsFromLink(bad); } catch { threw = true; } eq(threw, true, bad); }
});
test('offline tiles: cover both sides of the route once, also far apart', () => {
  const tiles = tilesAlong([[-2.8, 43.03], [-2.7, 43.03]], [16]), keys = new Set(tiles.map(String));
  eq(keys.size, tiles.length);
  const at = (lng, lat) => { const n = 2 ** 16; return String([16, Math.floor(((lng + 180) / 360) * n), Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n)]); };
  for (const [lng, lat, want] of [[-2.75, 43.03, true], [-2.75, 43.036, true], [-2.75, 43.024, true], [-2.808, 43.03, true], [-2.75, 43.05, false]]) eq(keys.has(at(lng, lat)), want, `${lng},${lat}`);
});
test('backup: comes back the same, keeps the newer copy, and refuses bad files', () => {
  const runs = [{ m: 900, surface: 'trail', sac: 'T2' }];
  const route = { id: 'aaaaaaaa-1', name: 'Aizkorri', profile: 'trail', maxSac: 3, distance: 900, ascent: 50, updated: 5,
    points: [{ lng: -2.3, lat: 42.95, mode: 'route' }, { lng: -2.31, lat: 42.95, mode: 'route' }],
    stops: [{ lng: -2.3, lat: 42.95, id: 'bbbbbbbb-1', name: 'Iturria', kind: 'stop', type: 'Water_point', minutes: 10 }],
    legs: [['k', { coords: [[-2.3, 42.95, 1000], [-2.31, 42.95, null]], info: infoFromRuns(runs) }]] };
  eq(fromBackup(toBackup([route])), [route]);
  const [evil] = fromBackup(toBackup([{ ...route, id: '"><img src=x>', extra: 1 }]));
  eq([/^[\w-]+$/.test(evil.id), 'extra' in evil], [true, false]);
  eq(newer([route, { ...route, id: 'c', updated: 9 }, { ...route, id: 'd' }], [{ id: 'aaaaaaaa-1', updated: 5 }, { id: 'c', updated: 8 }]).map((r) => r.id), ['c', 'd']);
  for (const bad of ['', '{}', '[]', toBackup([null]), toBackup([{ ...route, points: [{ lng: 999, lat: 0 }] }]), toBackup([{ ...route, distance: 'x' }])]) { let threw = false; try { fromBackup(bad); } catch { threw = true; } eq(threw, true, bad.slice(0, 40)); }
});
test('backup: counts the routes that are new or changed since the last one', () => {
  const r = [{ id: 'a', updated: 5 }, { id: 'b', updated: 7 }, { id: 'c', updated: 1 }];
  eq([missing(r, {}), missing(r, { a: 5, b: 6 }), missing(r, { a: 5, b: 7, c: 2 }), missing([], {})], [3, 2, 0, 0]);
});
test('saved routes: search ignores accents, sorting works', () => {
  const r = [{ name: 'Gorbeia 10', distance: 9, ascent: 3, updated: 1 }, { name: 'Peña de Lekanda', distance: 5, ascent: 8, updated: 3 }, { name: 'gorbeia 2', distance: 7, ascent: null, updated: 2 }];
  eq(pick(r, 'pena lek', 'newest').length, 1);
  eq(['newest', 'name', 'longest', 'shortest', 'climb'].map((s) => pick(r, '', s)[0].name), ['Peña de Lekanda', 'gorbeia 2', 'Gorbeia 10', 'Peña de Lekanda', 'Peña de Lekanda']);
});
/** Every file that js/app.js loads, directly or through others, found by reading the code. */
async function filesOfTheApp(pattern) {
  const seen = new Set(), todo = ['app'];
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    const code = await (await fetch(`../js/${f}.js`)).text();
    // './shared.js' inside ui/ is ui/shared, and '../geo.js' there is geo.
    for (const [, path] of code.matchAll(pattern)) todo.push(new URL(`${path}.js`, `http://x/${f}`).pathname.slice(1, -3));
  }
  return [...seen].sort();
}
test('every module is stored for offline use', async () => {
  const worker = await (await fetch('../sw.js')).text();
  const listed = (name) => worker.match(new RegExp(`const ${name} = \\[.*\n([^\\]]*)`))[1].match(/[\w-]+/g);
  const stored = [...listed('LOGIC'), ...listed('SCREEN').map((f) => `ui/${f}`)];
  eq(stored.sort(), await filesOfTheApp(/'(\.\.?\/[\w/-]+)\.js'/g));
});
test('every module needed at the start is asked for at once', async () => {
  const page = await (await fetch('../index.html')).text();
  const listed = [...page.matchAll(/modulepreload" href="js\/([\w/-]+)\.js"/g)].map((m) => m[1]);
  const needed = await filesOfTheApp(/^import (?:.*from )?'(\.\.?\/[\w/-]+)\.js'/gm);
  eq(listed.sort(), needed.filter((f) => f !== 'app'));
});
test('the guide names every file, and only files that exist', async () => {
  const guide = await (await fetch('../CODE.md')).text();
  const named = new Set([...guide.matchAll(/^\|.*$/gm)].flatMap(([row]) => [...row.matchAll(/`js\/([\w/-]+)\.js`/g)].map((m) => m[1])));
  eq([...named].sort(), await filesOfTheApp(/'(\.\.?\/[\w/-]+)\.js'/g));
});
test('contours: a cone gives one closed ring per level, a slope gives straight lines', () => {
  const n = 41, make = (f) => Float32Array.from({ length: n * n }, (_, i) => f(i % n, Math.floor(i / n)));
  const rings = contourLines(make((x, y) => 100 - 5 * Math.hypot(x - 20, y - 20)), 10, n).filter((r) => r.ele > 0 && r.ele < 100);
  eq(rings.map((r) => r.ele).sort((a, b) => a - b), [10, 20, 30, 40, 50, 60, 70, 80, 90]);
  for (const { ele, line } of rings) {
    eq(line.slice(0, 2), line.slice(-2), `closed at ${ele}`);
    for (let i = 0; i < line.length; i += 2) near(Math.hypot(line[i] - 20, line[i + 1] - 20), (100 - ele) / 5, 0.15, `radius at ${ele}`);
  }
  const slope = contourLines(make((x) => x * 3 + 1), 50, n);
  eq(slope.map((s) => [s.ele, s.line.length / 2]), [[50, n], [100, n]]);
  slope[0].line.forEach((v, i) => { if (i % 2 === 0) near(v, 49 / 3, 0.001); });
  eq(contourLines(make(() => 50), 10, n), []);
  near(smooth(make((x) => x * 3), n)[5 * n + 7], 21, 0.001);
});
test('contour tiles: decode back to the same line', () => {
  const bytes = encode([{ ele: 1450, line: [0.5, 0.5, 128.5, 0.5, 256.5, 256.5] }]);
  let i = 0;
  const varint = () => { let v = 0, s = 0, b; do { b = bytes[i++]; v |= (b & 127) << s; s += 7; } while (b & 128); return v >>> 0; };
  const un = (v) => (v >>> 1) ^ -(v & 1), seen = {};
  eq(varint() >> 3, 3); eq(varint(), bytes.length - i);
  while (i < bytes.length) {
    const tag = varint(), id = tag >> 3;
    if (tag & 7) { const end = varint() + i; if (id === 2) seen.feature = [i, end]; if (id === 4) { varint(); seen.ele = un(varint()); } i = end; } else seen[id] = varint();
  }
  eq([seen.ele, seen[5], seen[15]], [1450, 4096, 2]);
  i = seen.feature[0];
  let geometry;
  while (i < seen.feature[1]) { const tag = varint(); if (tag & 7) { const end = varint() + i; if (tag >> 3 === 4) { geometry = []; while (i < end) geometry.push(varint()); } i = end; } else varint(); }
  eq([geometry[0], geometry[3], geometry.slice(1, 3).map(un), geometry.slice(4).map(un)], [9, 18, [0, 0], [2048, 0, 2048, 4096]]);
});
test('profile image: labels never overlap or leave the image', () => {
  const box = { left: 50, right: 1550, rows: 3 };
  for (const n of [2, 6, 12, 30, 80]) {
    const labels = Array.from({ length: n }, (_, i) => ({ x: 90 + (i / (n - 1)) ** 2 * 1460, width: 120 + (i % 5) * 25, must: i === 0 || i === n - 1 }));
    const out = placeLabels(labels, box);
    eq([out.labels[0].x, out.labels.at(-1).x], [labels[0].x, labels.at(-1).x], `${n}: start and finish kept`);
    out.labels.forEach((a, i) => {
      eq(a.at >= 50 && a.at + (out.upright ? 0 : a.width) <= 1550, true, `${n}: inside`);
      for (const b of out.labels.slice(i + 1)) eq(out.upright ? b.at - a.at >= 43.9 : a.row !== b.row || b.at >= a.at + a.width, true, `${n}: apart`);
    });
    if (n <= 30) eq(out.labels.length, n, `${n}: all kept`);
  }
  for (const n of [0, 3, 25]) {
    const line = densify([-2.9, 43], [-2.7, 43]).map((c, i, a) => [...c, 400 + 900 * Math.sin((i / a.length) * Math.PI)]);
    const analysis = analyse(line, 'run', 390);
    const stops = Array.from({ length: n }, (_, i) => ({ name: `Avituallamiento ${i}`, at: analysis.samples[Math.floor(((i + 1) / (n + 2)) * analysis.samples.length)] }));
    const { foot, summit, left } = drawPoster({ name: 'Test', analysis, stops, climbs: climbs(analysis), by: 'gradient' });
    eq([summit > foot + 15, left], [true, 0], `${n} stops: the summit stays below the labels`);
  }
  eq([fit('Gorbeia', 99, (t) => t.length), fit('Gorbeiako gurutzea', 10, (t) => t.length)], ['Gorbeia', 'Gorbeiako…']);
});
test('analysis of a steady 10% climb', () => {
  const line = densify([7, 46], [7, 46.02], 20).map((c, i, a) => [...c, 1000 + (222.4 * i) / (a.length - 1)]);
  const a = analyse(line, 'run', 390);
  near(a.distance, 2224, 2); near(a.ascent, 222.4, 2); near(a.descent, 0, 0.1);
  near(a.samples[100].grade, 10, 0.2); eq([Math.round(a.min), Math.round(a.max)], [1000, 1222]);
  const s = splits(a);
  eq(s.length, 3); near(s.reduce((t, x) => t + x.length, 0), a.distance, 0.01); near(s.reduce((t, x) => t + x.time, 0), a.time, 0.01);
});
test('splits: a few metres at the end are not a split of their own', () => {
  const rows = (metres) => splits(analyse(densify([7, 46], [7, 46 + metres / 111195], 20).map((c) => [...c, 100]), 'run', 390)).length;
  eq([rows(3020), rows(3200), rows(400), rows(1000)], [3, 4, 1, 1]);
});
test('surface and difficulty tags', () => {
  eq(classify('highway=path sac_scale=mountain_hiking'), { surface: 'trail', sac: 'T2' });
  eq(classify('highway=track surface=fine_gravel').surface, 'gravel');
  eq(classify('highway=residential').surface, 'paved');
  eq(summarise([['Distance', 'WayTags'], ['100', 'highway=path'], ['50', 'highway=path sac_scale=hiking']]), { surface: { trail: 150 }, sac: { T1: 50 }, runs: [{ m: 100, surface: 'trail', sac: null }, { m: 50, surface: 'trail', sac: 'T1' }] });
});
test('GPX round trip, with special characters', () => {
  const g = fromGpx(toGpx('A & B <"loop">', [[7.1, 46.1, 1000], [7.2, 46.2, null]], [{ lng: 7.1, lat: 46.1, name: 'Hut & spring' }]));
  eq(g, { name: 'A & B <"loop">', coords: [[7.1, 46.1, 1000], [7.2, 46.2, null]], stops: [{ lng: 7.1, lat: 46.1, name: 'Hut & spring', type: 'Waypoint' }] });
});
test('GPX: rejects bad files, reads routes', () => {
  for (const bad of ['nope', '<gpx></gpx>']) { let threw = false; try { fromGpx(bad); } catch { threw = true; } eq(threw, true, bad); }
  eq(fromGpx('<gpx><rte><name>R</name><rtept lat="1" lon="2"/><rtept lat="1.1" lon="2"/></rte></gpx>').name, 'R');
});
test('pace input', () => { eq(parsePace('6:30'), 390); eq(parsePace('7'), 420); eq(parsePace('abc'), null); eq(parsePace('6:75'), null); });

const ridge = () => densify([7, 46], [7, 46.09], 20).map((c, i, a) => {
  const d = (10008 * i) / (a.length - 1); // 1 km flat, 3 km up at 10%, 2 km flat, 2 km down, 2 km up at 5%
  const z = d < 1000 ? 0 : d < 4000 ? (d - 1000) / 10 : d < 6000 ? 300 : d < 8000 ? 300 - (d - 6000) / 10 : 100 + (d - 8000) / 20;
  return [...c, 1000 + z];
});
test('climbs: finds each one with its start, length and gain', () => {
  const list = climbs(analyse(ridge(), 'run', 390));
  eq(list.length, 2);
  near(list[0].from, 1000, 40); near(list[0].length, 3000, 60); near(list[0].gain, 300, 4); near(list[0].grade, 10, 0.3);
  near(list[1].from, 8000, 40); near(list[1].gain, 100, 4);
  const flat = densify([7, 46], [7, 46.05]).map((c) => [...c, 500]);
  eq(climbs(analyse(flat, 'run', 390)), []);
});
test('climbs: a short dip does not split a climb', () => {
  const line = densify([7, 46], [7, 46.045], 20).map((c, i, a) => { const d = (5004 * i) / (a.length - 1); return [...c, d < 2000 ? d / 10 : d < 2200 ? 200 - (d - 2000) / 20 : 190 + (d - 2200) / 10]; });
  eq(climbs(analyse(line, 'run', 390)).length, 1);
});
test('surface runs: slicing and tagging samples', () => {
  const runs = [{ m: 100, surface: 'trail', sac: 'T2' }, { m: 100, surface: 'paved', sac: null }];
  eq(sliceRuns(runs, 50, 150).map((r) => r.m), [50, 50]);
  const a = analyse(ridge(), 'run', 390);
  tagSamples(a.samples, [{ coords: ridge(), info: { runs } }]);
  eq([a.samples[10].surface, a.samples.at(-10).surface, a.samples[10].sac], ['trail', 'paved', 'T2']);
  tagSamples(a.samples, [{ coords: ridge(), info: { surface: {}, sac: {} } }]); // routes saved by the first version
  eq(a.samples[10].surface, 'unknown');
});
test('nearest: an out-and-back stop counts on the way out', () => {
  const pts = [0, 1, 2, 1, 0].map((x) => ({ lng: 7 + x / 100, lat: 46 }));
  eq(nearest(pts, [7.01, 46]).index, 1);
});
test('progress: follows an out-and-back both ways', () => {
  const xs = [...Array(101).keys(), ...[...Array(100).keys()].reverse()];
  const pts = xs.map((x, i) => ({ lng: 7 + x / 5000, lat: 46, d: i * 15.45 }));
  let last = null;
  for (let i = 0; i < pts.length; i += 5) { const p = progress(pts, [pts[i].lng, 46.00005], last); near(p.index, i, 1, `step ${i}`); near(p.off, 5.6, 0.5); last = p.index; }
  eq(progress(pts, [pts[0].lng, 46]).index, 0);
});
test('daylight: London at midsummer, and polar day', () => {
  const s = sunTimes(new Date(2026, 5, 21), 51.5, -0.13);
  near(s.sunrise.getTime(), Date.UTC(2026, 5, 21, 3, 43), 180000); near(s.sunset.getTime(), Date.UTC(2026, 5, 21, 20, 21), 180000);
  eq(sunTimes(new Date(2026, 5, 21), 75, 20), null);
});

function fake(shift = 0) {
  const calls = [];
  const route = async (a, b) => {
    calls.push([a, b]);
    await wait(1);
    if (b[0] > 50) throw new Error('No trail');
    const s = (p) => [p[0], Math.round((p[1] + (Math.abs(p[1] % 1) < 1e-9 ? shift : 0)) * 1e6) / 1e6, 100];
    return { coords: [s(a), [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 0.001, 150], s(b)], info: { surface: { trail: 10 }, sac: {}, runs: [{ m: 10, surface: 'trail', sac: null }] } };
  };
  const p = new Planner({ route, elevate: async (c) => c.map((x) => [...x, 5]) });
  return { p, calls };
}
test('planner: add, undo, redo without routing again', async () => {
  const { p, calls } = fake();
  p.add([7, 46], 'route'); p.add([7.01, 46], 'route'); p.add([7.02, 46], 'route');
  await wait(60);
  eq(p.ready, true); eq(calls.length, 2);
  p.undo(); eq(p.state.points.length, 2); p.redo(); eq(p.state.points.length, 3);
  await wait(); eq(calls.length, 2);
});
test('planner: points snap to the trail once, with no extra requests', async () => {
  const { p, calls } = fake(0.0005);
  p.add([7, 46], 'route'); p.add([7.01, 46], 'route'); p.add([7.02, 46], 'line');
  await wait(60);
  eq(p.state.points.map((x) => x.lat), [46.0005, 46.0005, 46]); eq(calls.length, 1); eq(p.ready, true);
  p.undo(); await wait(); eq(calls.length, 1);
});
test('planner: reverse keeps the exact line', async () => {
  const { p } = fake();
  p.add([7, 46], 'route'); p.add([7.01, 46], 'line'); p.add([7.02, 46], 'route');
  await wait(60);
  // Positions only: the fake line and trail disagree on elevation where they meet.
  const xy = () => p.coords().map((c) => c.slice(0, 2));
  const before = xy();
  p.reverse(); eq(xy(), before.toReversed());
  p.reverse(); eq(xy(), before);
});
test('planner: out and back doubles the route; moving a point frees its legs', async () => {
  const { p } = fake();
  p.add([7, 46], 'route'); p.add([7.01, 46], 'route');
  await wait(40);
  const one = analyse(p.coords(), 'run', 390).distance;
  p.outAndBack(); near(analyse(p.coords(), 'run', 390).distance, one * 2, 0.01);
  p.move(1, [7.015, 46]); eq(p.state.points.some((x) => x.track), false);
  await wait(40); eq(p.ready, true);
});
test('planner: insert, remove, close loop', async () => {
  const { p } = fake();
  p.add([7, 46], 'route'); p.add([7.02, 46], 'route'); p.insert(0, [7.01, 46.01]);
  eq(p.state.points.map((x) => x.lng), [7, 7.01, 7.02]);
  p.closeLoop('route'); eq(p.state.points.length, 4); p.closeLoop('route'); eq(p.state.points.length, 4);
  p.remove(0); eq(p.state.points.length, 3); await wait(60); eq(p.ready, true);
});
test('planner: a failed leg is reported and can be retried', async () => {
  const { p, calls } = fake();
  p.add([49, 46], 'route'); p.add([51, 46], 'route'); await wait(40);
  eq([p.legs()[0].status, p.busy, p.ready], ['failed', false, false]);
  p.retry(); await wait(40); eq(calls.length, 2);
});
test('planner: imported track keeps its geometry; clear and undo keep identity', async () => {
  const { p, calls } = fake();
  const line = densify([7, 46], [7.1, 46], 20).map((c) => [...c, 500]);
  p.commit({ ...p.blank(), name: 'Imported', points: pointsFromTrack(line) });
  eq(p.coords(), line); eq(calls.length, 0);
  p.setRouting({ profile: 'shortest' }); eq(p.coords(), line);
  const id = p.state.id; p.rename('New name'); p.clear(); if (p.state.id === id) throw new Error('id reused');
  p.undo(); eq([p.state.id, p.state.name], [id, 'New name']);
});
test('planner: stops can be undone, survive edits and are cleared with the route', async () => {
  const { p } = fake();
  p.add([7, 46], 'route'); p.addStop({ lng: 7, lat: 46, name: 'Hut' }); p.add([7.01, 46], 'route');
  eq(p.state.stops.length, 1); const { id } = p.state.stops[0];
  p.changeStop(id, { name: 'Spring' }); eq(p.state.stops[0].name, 'Spring'); p.undo(); eq(p.state.stops[0].name, 'Hut');
  p.removeStop(id); eq(p.state.stops, []); p.undo(); p.clear(); eq(p.state.stops, []);
  p.open({ id: 'old', name: 'Old', points: [], profile: 'trail', maxSac: 3 }); eq(p.state.stops, []);
});
test('marked trails: ways are turned and joined, and gaps start a new stretch', () => {
  const HALF = 20037508.342789244;
  const way = (tags, ...pts) => ({ route_type: 'base', tags, geometry: { coordinates: pts.map(([x, y]) => [((7 + x / 1000) * HALF) / 180, (Math.log(Math.tan(((90 + 46) * Math.PI) / 360)) * HALF) / Math.PI + y]) } });
  const s = stretches({ main: [
    { route_type: 'linear', ways: [way({ highway: 'path', sac_scale: 'mountain_hiking' }, [1, 0], [0, 0]), way({ surface: 'asphalt' }, [2, 0], [1, 0])] },
    { route_type: 'split', forward: [way({}, [2, 0], [3, 0])], backward: [way({}, [3, 0], [2.5, 50], [2, 0])] },
    { route_type: 'linear', ways: [way({}, [10, 0], [11, 0])] },
  ] });
  eq(s.map((x) => x.coords.map((c) => Math.round((c[0] - 7) * 1000))), [[0, 1, 2, 3], [10, 11]]);
  eq(s[0].runs.map((r) => [r.surface, r.sac]), [['trail', 'T2'], ['paved', null], ['unknown', null]]);
});
test('marked trails: a part keeps the chosen direction, also around a loop', () => {
  const at = (s, lng, lat) => onLine(s.coords, [lng, lat]);
  const line = { coords: [[7, 46], [7.01, 46], [7.02, 46], [7.03, 46]], runs: [{ m: 1, surface: 'trail', sac: null }, { m: 2, surface: 'paved', sac: null }] };
  const x = (p) => p.coords.map((c) => Math.round((c[0] - 7) * 1000));
  eq([x(between(line, at(line, 7.005, 46), at(line, 7.025, 46))), x(between(line, at(line, 7.025, 46), at(line, 7.005, 46)))], [[5, 10, 20, 25], [25, 20, 10, 5]]);
  eq(between(line, at(line, 7.025, 46), at(line, 7.005, 46)).runs.map((r) => r.surface), ['paved', 'trail']);
  const loop = { coords: [[7, 46], [7.01, 46], [7.01, 46.01], [7, 46.01], [7, 46]], runs: [{ m: 1, surface: 'trail', sac: null }] };
  eq(isLoop(loop), true);
  const xy = (p) => p.coords.map((c) => [Math.round((c[0] - 7) * 1000), Math.round((c[1] - 46) * 1000)]);
  const a = at(loop, 7.002, 46), b = at(loop, 7, 46.002);
  eq(xy(between(loop, a, b)), [[2, 0], [0, 0], [0, 2]]); eq(xy(between(loop, b, a)), [[0, 2], [0, 0], [2, 0]]);
  eq(xy(between(loop, a, b, true)), [[2, 0], [10, 0], [10, 10], [0, 10], [0, 2]]);
  const total = cumulative(loop.coords).at(-1), len = (p) => cumulative(p.coords).at(-1);
  near(len(between(loop, a, b)) + len(between(loop, a, b, true)), total, 1);
});
test('turns: from the router, reversed, sliced and checked', () => {
  const turns = turnsFromHints([[3, 2, 0, 10, -90], [5, 1, 0, 0, 0], [7, 9, 0, 10, 20], [9, 7, 0, 5, 140]]);
  eq(turns, [[3, 'Left_turn'], [7, 'Right_at_fork_turn'], [9, 'Sharp_right_turn']]);
  eq(flipTurns(turns, 11), [[1, 'Sharp_left_turn'], [7, 'Right_turn']]);
  eq([sliceTurns(turns, 0, 7), sliceTurns(turns, 7, 10)], [[[3, 'Left_turn'], [7, 'Right_at_fork_turn']], [[2, 'Sharp_right_turn']]]);
  eq([flipTurns(undefined, 5), cleanTurns(0, 5), cleanTurns([[1, 'Left_turn'], [9, 'U_turn'], [2, '<b>'], [1.5, 'U_turn'], null], 5)], [undefined, undefined, [[1, 'Left_turn']]]);
});
test('turns: bends where legs meet count once, imports have none', () => {
  const north = [[7, 46], [7, 46.001], [7, 46.002]], east = [[7, 46.002], [7.001, 46.002], [7.002, 46.002]];
  near(bend([...north, ...east.slice(1)], 2), 90, 1); near(bend([...north, [7, 46.001]], 2), -180, 1);
  const leg = (coords, turns, imported = false) => ({ coords, turns, imported });
  eq(routeTurns([leg(north, [[1, 'Slight_left_turn'], [2, 'Right_turn']]), leg(east, [])]), [[1, 'Slight_left_turn'], [2, 'Right_turn']]);
  eq(routeTurns([leg(north, []), leg(north.toReversed(), [])]), [[2, 'U_turn']]);
  eq(routeTurns([leg(north, undefined, true), leg(east, undefined, true)]), []);
});
test('gpx for Suunto: every stop shares its coordinates with a track point', () => {
  const coords = [[7, 46, 100], [7.01, 46, 200], [7.02, 46, 300]];
  const stops = [
    { lng: 7.005, lat: 46.001, name: 'Hut', type: 'Lodging' }, { lng: 7.002, lat: 46, name: 'Tap', type: 'Water_point' },
    { lng: 7.01, lat: 46, name: 'Pass' }, { lng: 7.01, lat: 46.1, name: 'Far', type: 'Peak' },
  ];
  const text = toGpx('T', coords, stops, [[1, 'Left_turn']]);
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const at = (n) => `${n.getAttribute('lat')},${n.getAttribute('lon')}`;
  const track = [...doc.querySelectorAll('trkpt')], on = track.map(at);
  eq([...doc.querySelectorAll('wpt')].map((w) => on.includes(at(w))), [true, true, true, false]);
  eq(on, ['46.000000,7.000000', '46.000000,7.002000', '46.000000,7.005000', '46.000000,7.010000', '46.000000,7.020000']);
  eq(track[2].querySelector('ele').textContent, '150.0');
  eq(track.map((n) => n.querySelector('type')?.textContent ?? ''), ['', '', '', 'Left_turn', '']);
  // Opened here again, places are back where they really are.
  eq(fromGpx(text).stops.map((s) => [s.lng, s.lat, s.type]), [[7.005, 46.001, 'Lodging'], [7.002, 46, 'Water_point'], [7.01, 46, 'Waypoint'], [7.01, 46.1, 'Peak']]);
});
test('planner: turns survive reversing, links and backups; old routes look theirs up', async () => {
  const { p } = fake();
  p.add([7, 46], 'route'); p.add([7.01, 46], 'route'); await wait(40);
  eq(p.legs()[0].turns, undefined);
  p.lookup = async (a, b) => ({ coords: p.leg(0).coords.map((c) => [...c]), info: infoFromRuns([], [[1, 'Left_turn']]) });
  await p.findTurns(); eq(p.legs()[0].turns, [[1, 'Left_turn']]);
  p.reverse(); eq(p.legs()[0].turns, [[1, 'Right_turn']]);
  const back = await fromLink(new URL(await toLink(p.state, [], 'https://example.org/')).hash);
  eq(back.points[1].track.info.turns, [[1, 'Right_turn']]);
  const [r] = fromBackup(toBackup([{ ...p.state, name: 'x', distance: 1, updated: 1, legs: p.savedLegs() }]));
  eq(r.points[1].track.info.turns, [[1, 'Right_turn']]);
});
const steady = (n, time) => Array.from({ length: n + 1 }, (_, i) => ({ d: i * 100, ele: 500 + 10 * i, time: (time * i) / n }));
test('planner: an early line is shown until the search ends', async () => {
  let finish;
  const p = new Planner({
    elevate: async (c) => c,
    route: (a, b, o, signal, draft) => { draft([[7.001, 46.001, 5], [7.005, 46.002, 6]]); return new Promise((r) => { finish = r; }); },
  });
  p.add([7, 46], 'route'); p.add([7.01, 46], 'route'); await wait(20);
  eq([p.legs()[0].status, p.legs()[0].coords.length, p.ready, p.savedLegs()], ['pending', 4, false, []]);
  finish({ coords: [[7, 46, 1], [7.01, 46, 2]], info: infoFromRuns([], []) }); await wait(20);
  eq([p.legs()[0].status, p.legs()[0].coords.length, p.sketches.size], ['ok', 2, 0]);
});
test('router: BRouter is asked only when the fast line is missing or mostly road', async () => {
  const leg = (road) => ({ coords: [[7, 46, 1]], info: { from: 'fast' }, length: 2000, road }), slow = { info: { from: 'slow' } };
  const ask = async (fast, thorough, profile = 'trail') => (await routeLeg([7, 46], [7.01, 46], { profile, maxSac: 3 }, undefined, undefined, { fast: async () => fast, thorough })).info.from;
  const never = async () => { throw new Error('asked'); }, ok = async () => slow;
  eq([await ask(leg(300), never), await ask(leg(1500), never, 'shortest'), await ask(leg(1500), ok), await ask(null, ok), await ask(leg(1500), async () => null)], ['fast', 'fast', 'slow', 'slow', 'fast']);
  eq(await ask(leg(1500), never), 'fast'); // BRouter is down: still a route
  let error = ''; try { await ask(null, never); } catch (e) { error = e.message; } eq(error, 'asked');
});
test('fast router: heights, surface, grades, roads and turns are read', () => {
  const coords = [[7, 46], [7.001, 46], [7.002, 46], [7.004, 46]];
  eq(spread(coords, [100, 200, 300, 400, 500]).map((c) => Math.round(c[2])), [100, 200, 300, 500]);
  eq([spread(coords, undefined)[0][2], spread(coords, [7]).map((c) => c[2])], [null, [7, 7, 7, 7]]);
  const e = (surface, use, sac_scale, begin_shape_index, end_shape_index) => ({ surface, use, sac_scale, begin_shape_index, end_shape_index });
  const { runs, road } = readEdges(coords, [e('dirt', 'path', 2, 0, 1), e('paved', 'road', 0, 1, 2), e('paved', 'footway', 0, 2, 3)]);
  eq(readEdges(coords, [e('dirt', 'track', 0, 0, 1), e('compacted', 'path', 0, 1, 2), e('paved', 'track', 0, 2, 3)]).runs.map((r) => r.surface), ['gravel', 'trail', 'paved']);
  eq(runs.map((r) => [r.surface, r.sac]), [['trail', 'T2'], ['paved', null]]);
  const total = cumulative(coords).at(-1); near(road, total / 4, 0.1); near(runs[0].m + runs[1].m, total, 0.1);
  eq(turnsFromManeuvers([{ type: 2, begin_shape_index: 0 }, { type: 15, begin_shape_index: 1 }, { type: 23, begin_shape_index: 2 }, { type: 4, begin_shape_index: 3 }]), [[1, 'Left_turn'], [2, 'Right_at_fork_turn']]);
  eq([better({ length: 3400, road: 1100 }, { length: 3700, road: 480 }).road, better({ length: 3770, road: 1260 }, { length: 5320, road: 1840 }).road, better({ road: 5 }, null).road], [480, 1260, 5]);
});
test('planner: a search is dropped when its leg goes, and restarted when it returns', async () => {
  const searches = [];
  const p = new Planner({ elevate: async (c) => c, route: (a, b, o, signal) => new Promise((r) => {
    searches.push({ b, signal, finish: () => r({ coords: [[...a, 1], [...b, 2]], info: infoFromRuns([], []) }) });
    signal.addEventListener('abort', () => r(null));
  }) });
  p.add([7, 46], 'route'); p.add([7.01, 46], 'route'); await wait(10);
  p.undo(); eq(searches[0].signal.aborted, true);
  p.redo(); await wait(10);
  eq([searches.length, searches[1].signal.aborted], [2, false]);
  p.add([7.02, 46], 'route'); await wait(10); eq(searches[1].signal.aborted, false); // still part of the route
  searches[1].finish(); searches[2].finish(); await wait(10); eq([p.ready, p.failed.size], [true, 0]);
});
test('fast router: encoded lines are read back', () => eq(decode('_izlhA~rlgdF_{geC~ywl@_kwzCn`{nI'), [[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]]));
const drawn = async () => {
  const { p, calls } = fake();
  for (const x of [7, 7.01, 7.02, 7.03]) p.add([x, 46], 'route');
  await wait(60);
  return { p, calls, length: () => cumulative(p.coords()).at(-1) };
};
test('section: keeping a part leaves its line, surface and points alone', async () => {
  const { p, calls, length } = await drawn(), total = length(), leg = total / 3;
  p.keepPart(leg / 2, leg * 2.25);
  near(length(), leg * 1.75, 1); eq([p.ready, p.state.points.length, calls.length], [true, 4, 3]);
  eq(p.state.points.map((x) => !!x.track), [false, true, false, true]); // whole legs stay editable
  near(p.legs()[0].info.runs.reduce((t, r) => t + r.m, 0), 5, 0.1);
  p.undo(); near(length(), total, 0.01);
  p.keepPart(0, Infinity); near(length(), total, 0.01); eq(p.state.points.length, 4);
  p.keepPart(leg * 1.2, leg * 1.4); near(length(), leg * 0.2, 1); eq(p.state.points.length, 2);
});
test('section: cutting out the start, the end and the middle', async () => {
  const { p, calls, length } = await drawn(), total = length(), leg = total / 3;
  p.cutPart(0, leg * 0.5); near(length(), leg * 2.5, 1); p.undo();
  p.cutPart(leg * 2.5, Infinity); near(length(), leg * 2.5, 1); p.undo();
  eq(calls.length, 3);
  p.cutPart(leg * 0.5, leg * 2.5, { tag: 'here' }); eq(p.ready, false); await wait(40);
  eq([p.ready, calls.length, p.state.points.findIndex((x) => x.tag === 'here')], [true, 4, 2]);
  p.insert(1, [7.015, 45.99]); await wait(40); eq([p.ready, p.state.points.findIndex((x) => x.tag === 'here')], [true, 3]);
});
test('section: a detour that comes back is cut without a new leg', async () => {
  const { p } = fake();
  for (const x of [7, 7.01, 7.02, 7.01, 7.005]) p.add([x, 46], 'line');
  await wait(60);
  const cum = cumulative(p.coords()), total = cum.at(-1), one = dist([7, 46], [7.01, 46]);
  p.cutPart(one, one * 3); eq([p.ready, p.state.points.map((x) => x.lng)], [true, [7, 7.01, 7.005]]);
  near(cumulative(p.coords()).at(-1), total - 2 * one, 1);
});
const withVariant = async (loose = false) => {
  const d = await drawn(), leg = d.length() / 3, a = analyse(d.p.coords(), 'run', 360), near2 = (x) => a.samples.reduce((m, s) => (Math.abs(s.d - x) < Math.abs(m.d - x) ? s : m));
  const [s, z] = [near2(leg / 2), near2(leg * 2.5)], end = loose ? [7.015, 45.98] : [z.lng, z.lat], mid = [7.012, 45.985, 80];
  const points = [{ lng: s.lng, lat: s.lat, mode: 'route' }, { lng: end[0], lat: end[1], mode: 'route', track: { coords: [[s.lng, s.lat, 90], mid, [...end, 70]], info: infoFromRuns([{ m: 3000, surface: 'gravel', sac: 'T2' }], [[1, 'Left_turn']]), imported: false } }];
  d.p.addVariant({ name: 'V', points, at: [s.d, loose ? a.distance : z.d], loose });
  return { ...d, a, id: d.p.state.variants[0].id, total: a.distance, s, z, long: lengthOf(points) };
};
test('variants: using one and switching back restores the route', async () => {
  const { p, length, a, id, total, s, z, long, calls } = await withVariant(), before = JSON.stringify(p.coords().map((c) => c.map((x) => Math.round(x * 1e5))));
  const place = locate(a.samples, p.state.variants[0]); near(place.from, s.d, 1); near(place.to, z.d, 1);
  p.swapVariant(id, place); near(length(), total - (z.d - s.d) + long, 2); eq([p.ready, p.state.variants[0].used, calls.length], [true, true, 3]);
  near(lengthOf(p.state.variants[0].points), z.d - s.d, 2);
  const again = locate(analyse(p.coords(), 'run', 360).samples, p.state.variants[0]); near(again.to - again.from, long, 25);
  p.swapVariant(id, again); near(length(), total, 25); eq(p.state.variants[0].used, false); near(lengthOf(p.state.variants[0].points), long, 25);
  p.undo(); p.undo(); eq(JSON.stringify(p.coords().map((c) => c.map((x) => Math.round(x * 1e5)))), before);
});
test('variants: an escape route ends elsewhere, and comes back whole', async () => {
  const { p, length, a, id, total, s, long } = await withVariant(true);
  p.swapVariant(id, locate(a.samples, p.state.variants[0])); near(length(), s.d + long, 2);
  p.swapVariant(id, locate(analyse(p.coords(), 'run', 360).samples, p.state.variants[0])); near(length(), total, 25);
});
test('variants: follow a reversed route, and rest when the route moves away', async () => {
  const { p, a, total, s, z, id, long } = await withVariant();
  p.reverse(); const place = locate(analyse(p.coords(), 'run', 360).samples, p.state.variants[0]);
  near(place.from, total - z.d, 12); near(place.to, total - s.d, 12); eq(p.state.variants[0].points[1].track.info.turns, [[1, 'Right_turn']]);
  p.swapVariant(id, place); near(cumulative(p.coords()).at(-1), total - (z.d - s.d) + long, 25);
  eq(locate(a.samples.map((x) => ({ ...x, lat: x.lat + 0.1 })), p.state.variants[0]), null);
  const v = { points: [{ lng: 7, lat: 46 }], loose: true }, twice = [0, 1, 2, 3, 4].map((i) => ({ lng: [7, 7.01, 7.02, 7.01, 7][i], lat: 46, d: i * 773 }));
  eq([locate(twice, { ...v, at: [0, 0] })?.from, locate(twice, { points: [{ lng: 7.01, lat: 46 }], loose: true, at: [2300, 0] })?.from], [0, 2319]);
});
test('variants: links and backups keep them, and damaged ones are refused', async () => {
  const { p } = await withVariant(), link = await toLink(p.state, [], 'https://example.org/'), v = (await fromLink(new URL(link).hash)).variants[0];
  eq([v.name, v.loose, v.used, v.at.length, v.points.length, v.points[1].track.info.turns], ['V', false, false, 2, 2, [[1, 'Left_turn']]]);
  near(lengthOf(v.points), lengthOf(p.state.variants[0].points), 3);
  const file = JSON.parse(toBackup([{ ...p.state, name: 'x', distance: 1, updated: 1, legs: p.savedLegs() }]));
  near(lengthOf(fromBackup(JSON.stringify(file))[0].variants[0].points), lengthOf(p.state.variants[0].points), 0.1);
  delete file.routes[0].variants[0].points[1].track; let error = ''; try { fromBackup(JSON.stringify(file)); } catch (e) { error = e.message; } eq(error.includes('damaged'), true);
  delete file.routes[0].variants; eq(fromBackup(JSON.stringify(file))[0].variants, undefined);
});
// ---- recordings ----
/** A walk along a wiggly line. `watch` changes what the watch makes of it. */
function walk({ speed = 2.5, noise = 0, seed = 1, line = (s) => [7 + s / 77000, 46 + Math.sin(s / 300) / 500], length = 5000, from = 0, stop = null, every = 1, detour = null } = {}) {
  let r = seed, s = from, t = 0, off = [0, 0];
  const rand = () => { r = (r * 16807) % 2147483647; return r / 2147483647 - 0.5; }, points = [];
  while (s < length) {
    off = off.map((v) => v * 0.95 + rand() * noise);
    const [lng, lat] = line(s), side = detour && s > detour[0] && s < detour[1] ? detour[2] : 0;
    points.push([t, lng + off[0] / 77000, lat + (off[1] + side) / 111195, 500 + 100 * Math.sin(s / 800), 140]);
    if (!stop || s < stop[0] || t > stop[2]) s += speed * every; else stop[2] ??= t + stop[1];
    t += every;
  }
  return { points };
}
const gpxOf = (points, extra = '') => new TextEncoder().encode(`<?xml version="1.0"?><gpx version="1.1" creator="COROS PACE 3" xmlns="http://www.topografix.com/GPX/1/1" xmlns:x="http://x"><trk>${extra}<trkseg>${points.map((p) => `<trkpt lat="${p[2]}" lon="${p[1]}"><ele>${p[3]}</ele><time>${new Date(1.7e12 + p[0] * 1000).toISOString()}</time><extensions><x:TrackPointExtension><x:hr>${p[4]}</x:hr></x:TrackPointExtension></extensions></trkpt>`).join('')}</trkseg></trk></gpx>`).buffer;
/** A small FIT file: maker, product name, one session, records; one with a short time header. */
function fitOf(little = true) {
  const body = [], u8 = (...v) => body.push(...v);
  const n = (v, size) => { const b = Array.from({ length: size }, (_, i) => Math.floor(v / 256 ** i) & 255); u8(...(little ? b : b.reverse())); };
  const s32 = (v) => n(v < 0 ? v + 2 ** 32 : v, 4), define = (local, id, fields, own = []) => {
    u8(0x40 | local | (own.length ? 0x20 : 0), 0, little ? 0 : 1); n(id, 2); u8(fields.length, ...fields.flat()); if (own.length) u8(own.length, ...own.flat());
  };
  define(0, 0, [[1, 2, 0x84], [8, 8, 7]]); u8(0); n(294, 2); u8(...[...'PACE 3\0\0'].map((c) => c.charCodeAt(0)));
  define(2, 49, [[1, 1, 2]]); u8(2, 9); // a kind of message we do not know
  define(1, 20, [[253, 4, 0x86], [0, 4, 0x85], [1, 4, 0x85], [78, 4, 0x86], [3, 1, 2]], [[0, 2, 0]]);
  const semi = (d) => Math.round((d / 180) * 2 ** 31), T = 1000000000;
  const record = (t, lat, lng, ele, hr) => { u8(1); n(T + t, 4); s32(lat); s32(lng); n(ele, 4); u8(hr, 1, 2); };
  record(0, 0x7fffffff, 0x7fffffff, 0xffffffff, 255);
  record(1, semi(43), semi(-2.8), (600 + 500) * 5, 120); record(3, semi(43.001), semi(-2.8), 0xffffffff, 255);
  define(3, 20, [[0, 4, 0x85], [1, 4, 0x85]]); u8(0x80 | (3 << 5) | ((T + 8) & 31)); s32(semi(43.002)); s32(semi(-2.8));
  define(0, 18, [[9, 4, 0x86], [22, 2, 0x84]]); u8(0); n(22240, 4); n(37, 2);
  const size = body.length;
  return new Uint8Array([14, 16, 0, 0, size & 255, (size >> 8) & 255, 0, 0, 46, 70, 73, 84, 0, 0, ...body, 0, 0]).buffer;
}
test('recording: reads FIT files, whichever way round their bytes are', () => {
  for (const little of [true, false]) {
    const r = readRecording(fitOf(little), 'x.fit');
    eq([r.device, r.name, r.distance, r.ascent, r.points.length], ['COROS PACE 3', 'COROS PACE 3', 222.4, 37, 3]);
    eq(r.points.map((p) => [p[0], p[3], p[4]]), [[0, 600, 120], [2, null, null], [7, null, null]]);
    near(r.points[2][2], 43.002, 1e-6); near(r.points[0][1], -2.8, 1e-6); eq(r.start, (1000000001 + 631065600) * 1000);
  }
});
test('recording: reads GPX and TCX, and says what is wrong with others', () => {
  const p = [[0, 7, 46, 500, 120], [5, 7.001, 46, 510, 130]], g = readRecording(gpxOf(p), 'a.gpx');
  eq([g.device, g.distance, g.points], ['COROS PACE 3', null, p]);
  const tcx = `<TrainingCenterDatabase xmlns="http://t"><Activity><Lap><DistanceMeters>77</DistanceMeters><Track>${p.map((q) => `<Trackpoint><Time>${new Date(1.7e12 + q[0] * 1000).toISOString()}</Time><Position><LatitudeDegrees>${q[2]}</LatitudeDegrees><LongitudeDegrees>${q[1]}</LongitudeDegrees></Position><AltitudeMeters>${q[3]}</AltitudeMeters><DistanceMeters>5</DistanceMeters><HeartRateBpm><Value>${q[4]}</Value></HeartRateBpm></Trackpoint>`).join('')}</Track></Lap><Creator><Name>Suunto Race</Name></Creator></Activity></TrainingCenterDatabase>`;
  const t = readRecording(new TextEncoder().encode(tcx).buffer); eq([t.device, t.distance, t.points], ['Suunto Race', 77, p]);
  const says = (buffer) => { try { readRecording(buffer); return ''; } catch (e) { return e.message; } };
  const planned = new TextEncoder().encode(toGpx('T', [[7, 46, 1], [7.1, 46, 2]])).buffer;
  eq([says(planned).includes('no times'), says(new ArrayBuffer(3)).includes('damaged'), says(fitOf().slice(0, 90)).includes('damaged')], [true, true, true]);
});
test('compare recordings: finds the true time gap in spite of GPS noise and another start', () => {
  const a = walk({ noise: 2 }), b = walk({ noise: 3, seed: 7, speed: 2, from: 300 }), c = compareRecordings([a, b]), [A, B] = c.items;
  near(c.distance, A.length, 1); near(A.length, 4700 * 1.2, 700); near(A.time.at(-1), 4700 / 2.5, 25); near(B.time.at(-1), 4700 / 2, 25);
  const half = c.x.length >> 1; near(B.time[half] / A.time[half], 1.25, 0.02);
  near(B.off, 3, 4); near(A.meanHr, 140, 0.1); near(A.up, B.up, 25);
  const ks = kilometres(c); near(ks.reduce((t, k) => t + k.times[1], 0), B.time.at(-1), 0.01); near(ks.reduce((t, k) => t + k.length, 0), c.distance, 0.01);
});
test('compare recordings: stops, detours and out-and-back routes', () => {
  const stop = walk({ noise: 1, stop: [2000, 300, undefined] });
  near(movingTime(stop.points).at(-1), 2000, 40); near(stop.points.at(-1)[0], 2300, 10);
  const [A, B] = compareRecordings([walk(), stop]).items; near(B.time.at(-1) - A.time.at(-1), 300, 15); near(B.moving.at(-1) - A.moving.at(-1), 0, 40);
  const paused = walk(); paused.points = paused.points.map((p) => [p[0] + (p[0] > 900 ? 600 : 0), ...p.slice(1)]); near(movingTime(paused.points).at(-1), 2000, 15);
  const around = compareRecordings([walk(), walk({ detour: [2000, 2300, 200] })]); near(around.items[1].time.at(-1), 2000, 30); near(around.distance, compareRecordings([walk(), walk()]).distance, 60);
  const there = (s) => [7 + (s < 2500 ? s : 5000 - s) / 77000, 46], both = compareRecordings([walk({ line: there, noise: 2 }), walk({ line: there, noise: 2, seed: 9, speed: 5 })]);
  near(both.items[0].time.at(-1), 2000, 60); near(both.items[1].time[both.x.length >> 1], 500, 30);
});
test('compare recordings: refuses another route or the other direction', () => {
  const back = (s) => walkLine(5000 - s), walkLine = (s) => [7 + s / 77000, 46 + Math.sin(s / 300) / 500];
  eq(compareRecordings([walk(), walk({ line: back })]).items[1].problem, 'Goes the other way round');
  const c = compareRecordings([walk(), walk({ line: (s) => [8 + s / 77000, 46] }), walk({ seed: 3 })]);
  eq([c.items[0].problem, c.items[1].problem, c.items[2].problem, c.distance > 4900], [undefined, 'Not on the same route', undefined, true]);
});
/** An outing that follows known paces exactly, apart from GPS noise. */
function recorded(pace, factors, { length = 12000, noise = 0, hills = (s) => 600 + 250 * Math.sin(s / 900), tired = 0 } = {}) {
  let t = 0, r = 5, off = 0;
  const points = [], T = 1;
  for (let s = 0; s <= length; s += 5) {
    r = (r * 16807) % 2147483647; off = off * 0.95 + (r / 2147483647 - 0.5) * noise;
    points.push([t, 7 + s / 77000, 46 + off / 111195, hills(s), null]);
    t += personalTime(5, ((hills(s + 50) - hills(s - 50)) / 100) * 100, pace, factors) * (1 + (tired / 100) * (s / length)) * T;
  }
  return { points };
}
test('own pace: found again from an outing, with or without GPS noise', () => {
  const mine = [1.5, 0.95, 1.6, 2.6];
  for (const noise of [0, 1.5]) {
    const p = paceFrom([recorded(330, mine, { noise })], 'run');
    near(p.pace, 330, 330 * 0.06, 'flat'); p.factors.forEach((f, i) => near(f * p.pace, mine[i] * 330, mine[i] * 330 * 0.08, `slope ${i}`));
  }
  const o = recorded(330, mine), p = paceFrom([o], 'run'), a = analyse(o.points.map((q) => q.slice(1, 4)), 'run', p.pace, p.factors);
  near(a.time, o.points.at(-1)[0], o.points.at(-1)[0] * 0.02);
});
test('own pace: missing slopes stay near the standard, and a rest changes nothing', () => {
  const flat = paceFrom([recorded(400, [1, 1, 1, 1], { hills: () => 500 })], 'run'), usual = modelFactors('run', 400);
  near(flat.pace, 400, 4); flat.factors.forEach((f, i) => near(f, usual[i], 0.05)); eq(flat.unsure, [true, true, true, true]);
  const o = recorded(700, [1.6, 1, 1.5, 2.4]), rest = { points: o.points.map((p, i) => [p[0] + (i > 900 ? 1800 : 0), ...p.slice(1)]) };
  near(paceFrom([rest], 'hike').pace, paceFrom([o], 'hike').pace, 8);
  const fast = paceFrom([recorded(330, [1.5, 0.95, 1.6, 2.6])], 'hike', 20); near(fast.pace, 330 / 1.1, 20); // a run taken as a hike, with tiredness set
  eq([paceFrom([recorded(400, [1, 1, 1, 1], { length: 1000 })], 'run'), paceFrom([{ points: o.points.map((p) => [p[0], p[1], p[2], null, null]) }], 'run')], [null, null]);
});
/** A map tile with one `poi` layer: features are { id, subclass, name, x, y } in tile units. */
function tileOf(features) {
  const num = (n) => { const o = []; do { o.push((n % 128) | (n >= 128 ? 128 : 0)); n = Math.floor(n / 128); } while (n); return o; };
  const part = (k, b) => [...num(k * 8 + 2), ...num(b.length), ...b], str = (s) => [...new TextEncoder().encode(s)], zig = (n) => n * 2;
  const values = [...new Set(features.flatMap((f) => [f.subclass, f.name].filter(Boolean)))];
  const layer = [...part(1, str('poi')), ...features.flatMap((f) => part(2, [8, ...num(f.id), ...part(2, [0, values.indexOf(f.subclass), ...(f.name ? [1, values.indexOf(f.name)] : [])]), 24, 1, ...part(4, [9, ...num(zig(f.x)), ...num(zig(f.y))])])),
    ...part(3, str('subclass')), ...part(3, str('name')), ...values.flatMap((v) => part(4, part(1, str(v)))), 40, ...num(4096)];
  return new Uint8Array([...part(3, [...part(1, str('water'))]), ...part(3, layer)]);
}
test('places: read from a map tile', () => {
  const [p, q] = readPlaces(tileOf([{ id: 122498656851, subclass: 'toilets', x: 0, y: 0 }, { id: 5705137532, subclass: 'hotel', name: 'Añorga', x: 2048, y: 2048 }]), [1, 1, 0]);
  eq([p.type, p.id, p.what, p.name, p.lon], ['node', 12249865685, 'toilets', undefined, 0]); near(p.lat, 85.0511, 0.001);
  eq([q.type, q.id, q.name, q.lon], ['way', 570513753, 'Añorga', 90]); near(q.lat, 66.513, 0.01);
});
test('places: the tiles step in when the service fails or is slow, and give way to it later', async () => {
  const real = window.fetch, samples = Array.from({ length: 101 }, (_, i) => ({ d: i * 100, lng: -2.7 + i * 0.00123, lat: 43.1 }));
  const n = 2 ** 14, tx = ((-2.65 + 180) / 360) * n, ty = ((1 - Math.asinh(Math.tan((43.1 * Math.PI) / 180)) / Math.PI) / 2) * n;
  const tile = tileOf([{ id: 71, subclass: 'drinking_water', x: Math.floor((tx % 1) * 4096), y: Math.floor((ty % 1) * 4096) }, { id: 81, subclass: 'hotel', x: Math.floor((tx % 1) * 4096), y: Math.floor((ty % 1) * 4096) }]);
  let service = 'down', asked = 0;
  const answer = { elements: [{ type: 'node', id: 7, lon: -2.65, lat: 43.1, tags: { amenity: 'drinking_water' } }, { type: 'node', id: 9, lon: -2.61, lat: 43.1, tags: { natural: 'spring', name: 'Iturri' } }] };
  window.fetch = async (url) => {
    if (String(url).includes('overpass')) { asked++; if (service === 'down') return new Response('', { status: 502 }); if (service === 'slow') await wait(60); return Response.json(answer); }
    if (String(url).endsWith('/planet')) return Response.json({ tiles: ['https://t/{z}/{x}/{y}'] });
    return new Response(String(url).endsWith(`/${Math.floor(tx)}/${Math.floor(ty)}`) ? tile : new Uint8Array());
  };
  try {
    const a = await placesAlong(samples, ['water'], 300, { patience: 20, retry: 30 });
    eq([a.partial, a.places.map((p) => p.id), asked], [true, ['node7'], 1]); near(samples[a.places[0].index].d, 4070, 120);
    service = 'slow'; eq((await a.later).map((p) => [p.id, p.note]), [['node7', ''], ['node9', 'May not be drinkable']]);
    const b = await placesAlong(samples, ['water'], 300, { patience: 20 }); eq([b.partial, b.places.length, asked], [false, 2, 2]); // kept
    const d = dryStretch(b.places, samples); near(d.from, 4070, 120); eq(d.to, 10000); // the spring does not count
    const c = await placesAlong(samples, ['water', 'sleep'], 300, { patience: 20 }); eq([c.partial, c.places.length], [true, 2]); eq((await c.later).length, 2);
  } finally { window.fetch = real; }
});
test('search: mountains first, no repeats, addresses after', () => {
  const f = (name, osm_key, osm_value, at, more) => ({ properties: { name, osm_key, osm_value, state: 'Euskadi', countrycode: 'ES', ...more }, geometry: { coordinates: at } });
  const list = readPhoton([f('Anboto', 'place', 'house', [-2.6, 43.1]), f('Anboto', 'waterway', 'stream', [-2.6, 43.09]), f('Anboto', 'waterway', 'stream', [-2.61, 43.09]),
    f('Anboto', 'natural', 'peak', [-2.59, 43.08], { city: 'Atxondo' }), f(undefined, 'natural', 'peak', [0, 0])]);
  eq(list.map((r) => [r.name, r.kind, r.where]), [['Anboto', 'Peak', 'Atxondo, Euskadi'], ['Anboto', 'Stream', 'Euskadi']]);
  eq(readPhoton([f('Zegama', 'place', 'village', [-2.29, 42.97], { extent: [-2.4, 43, -2.2, 42.9] })])[0].box, [[-2.4, 42.9], [-2.2, 43]]);
  const more = readNominatim([{ display_name: 'Anboto, Bizkaia', lon: '-2.59', lat: '43.08', boundingbox: ['43', '43.1', '-2.6', '-2.5'] }, { display_name: 'Anboto kalea, Bilbao', lon: '-2.9', lat: '43.2', boundingbox: ['43', '43.1', '-2.6', '-2.5'] }]);
  eq(merge(list, more, 'anboto').map((r) => r.name), ['Anboto', 'Anboto', 'Anboto kalea']);
  eq(merge(list, more, 'kalea bilbao').map((r) => r.name), ['Anboto kalea', 'Anboto', 'Anboto']);
  const wide = [f('Anbo', 'place', 'town', [121, 39]), f('Zegerscappel', 'place', 'village', [2.4, 50.9]), f('Zegama', 'place', 'village', [-2.29, 42.97]), f('Plaza', 'place', 'square', [-2.3, 43])];
  eq(readPhoton(wide, 'zeg', [-2.5, 43]).map((r) => r.name), ['Zegama', 'Zegerscappel']);
  eq([coordinates('43.05, -2.75'), coordinates('43.05 -2.75'), coordinates('95, 3'), coordinates('Anboto 3')], [[-2.75, 43.05], [-2.75, 43.05], null, null]);
});
test('planner: a straight line where no trail was found, undone in one step', async () => {
  const p = new Planner({ route: async (a) => { if (a[0] < 1) throw new Error('No trail.'); return { coords: [[1, 0, 5], [2, 0, 5]], info: { runs: [], turns: [] } }; }, elevate: async (c) => c.map((x) => [...x, 5]) });
  p.add([0, 0], 'route'); p.add([1, 0], 'route'); p.add([2, 0], 'route'); await wait(20);
  eq([p.legs().map((l) => l.status), p.ready], [['failed', 'ok'], false]);
  p.straighten(); await wait(20); eq([p.state.points.map((x) => x.mode), p.ready], [['route', 'line', 'route'], true]);
  p.undo(); eq(p.state.points[1].mode, 'route');
});
/** The opposite of decode, for [lng, lat] pairs. */
function encodeLine(coords) {
  let out = '', px = 0, py = 0;
  const put = (n) => { let v = n < 0 ? ~(n << 1) : n << 1; while (v >= 32) { out += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5; } out += String.fromCharCode(v + 63); };
  for (const [x, y] of coords) { const a = Math.round(x * 1e6), b = Math.round(y * 1e6); put(b - py); put(a - px); px = a; py = b; }
  return out;
}
test('fast router: legs that wait together share a request, and a bad one does not spoil the rest', async () => {
  const real = window.fetch, asked = [], limit = { profile: 'shortest', maxSac: 3 }, P = [[-2.7, 43], [-2.69, 43], [-2.68, 43], [-2.67, 43], [0, 0]];
  window.fetch = async (url, { body }) => {
    const { locations: at } = JSON.parse(body);
    asked.push(at ? at.length : 'about');
    if (!at) return Response.json({ edges: [{ surface: 'dirt', use: 'path', begin_shape_index: 0, end_shape_index: 1 }] });
    if (at.some((p) => p.lon === 0)) return new Response('{}', { status: 400 });
    return Response.json({ trip: { legs: at.slice(1).map((q, i) => ({ shape: encodeLine([[at[i].lon, at[i].lat], [q.lon, q.lat]]), elevation: [100 * i, 100 * i + 50], maneuvers: [] })) } });
  };
  try {
    const drafts = [], stop = new AbortController(), leg = (i, signal) => fastLeg(P[i], P[i + 1], limit, signal, (c) => drafts.push([i, c[0][0], c.at(-1)[2]]));
    const found = await Promise.all([leg(1), leg(0), leg(2)]);
    eq(asked, [4, 'about', 'about', 'about']); eq(drafts.sort(), [[0, -2.7, 50], [1, -2.69, 150], [2, -2.68, 250]]);
    eq(found.map((l) => [l.coords[0][0], l.coords[1][0]]), [[-2.69, -2.68], [-2.7, -2.69], [-2.68, -2.67]]);
    asked.length = 0;
    const kept = leg(0), left = leg(1, stop.signal); stop.abort(); eq([await left, (await kept).coords.length, asked], [null, 2, [2, 'about']]);
    asked.length = 0;
    eq((await Promise.all([leg(2), leg(3)])).map((l) => l?.coords.length), [2, undefined]); eq(asked, [3, 2, 2, 'about']);
  } finally { window.fetch = real; }
});
test('slowing down: grows over the day and starts afresh after a night', () => {
  const make = () => Array.from({ length: 101 }, (_, i) => ({ d: i * 100, time: i * 60 }));
  let s = make(); near(tire(s, 20), 6600, 0.001); near(s[100].time, 6600, 0.001); near(s[50].time, 3150, 0.001);
  near((s[100].time - s[99].time) / 60, 1.2, 0.002); near((s[1].time - s[0].time) / 60, 1, 0.002);
  s = make(); near(tire(s, 20, [50]), 6600, 0.001); near(s[50].time, 3300, 0.001);
  near((s[51].time - s[50].time) / 60, 1, 0.003); near((s[50].time - s[49].time) / 60, 1.2, 0.003);
  s = make(); near(tire(s, 0), 6000, 0.001); near(s[37].time, 37 * 60, 0.001);
  s = make(); near(tire(s, 20, [0, 100]), 6600, 0.001);
});
test('days: a night lasts until the start time next morning', () => {
  const samples = steady(100, 36000), start = new Date(2026, 5, 1, 8);
  const at = (i, more) => ({ at: samples[i], index: i, walk: 0, name: `S${i}`, ...more });
  const s = schedule([at(20, { minutes: 30 }), at(50, { night: true, minutes: 45, walk: 600 }), at(70)], start);
  eq(s[0].arrive, 7200); eq(s[1].arrive, 18000 + 1800 + 300); eq(s[1].wake, 86400);
  eq(s[2].arrive, 86400 + 300 + 7200); // out of bed at 8:00, back to the trail, then two hours
  const days = daysOf({ samples, hasElevation: true }, s, 1e5);
  eq(days.map((d) => [d.n, d.distance, d.up, d.moving, d.start, d.names]), [[1, 5000, 500, 18000, 0, ['Start', 'S50']], [2, 5000, 500, 18000, 86400, ['S50', 'Finish']]]);
  eq(daysOf({ samples }, schedule([at(20)], start), 1), []);
  // A first day longer than 24 hours skips a morning.
  const slow = steady(100, 400000);
  eq(schedule([{ at: slow[50], index: 50, walk: 0, night: true }], start)[0].wake, 3 * 86400);
});
test('days: nights go to the nearest place, or to the spot itself', () => {
  const samples = steady(100, 36000), p = (index) => ({ id: index, index });
  eq(chooseNights(samples, [p(5), p(38), p(30), p(90)], 3).map((n) => [n.place?.id ?? null, n.index]), [[30, 30], [null, 67]]);
  eq(chooseNights(samples, [], 2).map((n) => n.index), [50]);
});
test('days: cutting the line keeps its turns in place', () => {
  const coords = [[7, 46, 0], [7.01, 46, 100], [7.02, 46, 200], [7.03, 46, 300]], cum = cumulative(coords);
  const cut = cutLine(coords, [[1, 'Left_turn'], [2, 'Right_turn']], cum[1] + cum[1] / 2, cum[3]);
  eq(cut.coords.map((c) => [Math.round(c[0] * 1000), Math.round(c[2])]), [[7015, 150], [7020, 200], [7030, 300]]);
  eq(cut.turns, [[1, 'Right_turn']]);
  const a = cutLine(coords, [], 0, cum[2]), b = cutLine(coords, [], cum[2], cum[3]);
  near(cumulative(a.coords).at(-1) + cumulative(b.coords).at(-1), cum[3], 0.01);
});
test('days: the night survives links and backups', async () => {
  const s = { id: 'cccccccc-1', lng: 7, lat: 46, name: 'Hut', type: 'Lodging', night: true, minutes: 0 };
  const state = { name: 'x', points: [{ lng: 7, lat: 46, mode: 'route' }], stops: [s, { ...s, night: false }], profile: 'trail', maxSac: 3 };
  eq((await fromLink(new URL(await toLink(state, [], 'https://example.org/')).hash)).stops.map((x) => x.night), [true, undefined]);
  eq(fromBackup(toBackup([{ ...state, id: 'dddddddd-1', distance: 1, updated: 1 }]))[0].stops.map((x) => x.night), [true, undefined]);
});
test('race plan: times are read as hours and minutes', () => {
  eq(['6:30', '6h30', '630', '6', ' 12:05 ', '100:00', '6h'].map(parseSpan), [23400, 23400, 23400, 21600, 43500, 360000, 21600]);
  eq(['', '0', '0:00', '6:75', '675', 'abc', '-3', '6:30:10', '900:00', '5.5'].map(parseSpan), Array(10).fill(null));
  eq([23400, 43500, 360000, 59].map(spanText), ['6:30', '12:05', '100:00', '0:01']);
  eq([1, 0, -1, 1.5, '60', null, 1e9].map(isSpan), [true, false, false, false, false, false, false]);
});
/** 10 km up in 10 hours, with a break of half an hour after 2 km and a stop too far away. */
const race = () => {
  const samples = steady(100, 36000), a = { samples, distance: samples.at(-1).d, time: 36000, hasElevation: true };
  const at = (i, more) => ({ id: `s${i}`, at: samples[i], index: i, walk: 0, name: `S${i}`, ...more });
  const stops = () => schedule([at(0), at(20, { minutes: 30, limit: 8000 }), at(50, { limit: 18000 }), { at: null, name: 'Far' }], new Date(2026, 5, 1, 8));
  return { a, stops, total: () => a.time + 1800 };
};
test('race plan: stages between stops, with what is left before each cut-off', () => {
  const { a, stops, total } = race(), s = stagesOf(a, stops(), total(), 40000);
  eq(s.map((x) => [x.name, x.distance, x.up, x.moving, x.arrive, x.spare]),
    [['S20', 2000, 200, 7200, 7200, 800], ['S50', 3000, 300, 10800, 19800, -1800], ['Finish', 5000, 500, 18000, 37800, 2200]]);
  eq([s[0].leave, s[2].id], [9000, null]);
  eq(stagesOf(a, [], 7229, 7200)[0].spare, 0); eq(stagesOf(a, [], 7231, 7200)[0].spare, -60); // by whole minutes, as shown
  eq(stagesOf(a, [], a.time, null).map((x) => [x.name, x.distance, x.spare]), [['Finish', 10000, null]]);
});
test('race plan: a target time covers the breaks, and says when it cannot', () => {
  const { a, stops, total } = race();
  eq(aimFor(a, stops(), 1800), false); eq(a.time, 36000);
  eq(aimFor(a, stops().map((s) => ({ ...s, night: true })), 19800), false);
  eq(aimFor(a, stops(), 19800), true);
  eq([a.time, a.usual, total(), a.samples.at(-1).time], [18000, 36000, 19800, 18000]);
  eq(stagesOf(a, stops(), total(), null).map((x) => x.arrive), [3600, 10800, 19800]);
});
test('race plan: links, backups and undo keep it, reversing drops cut-offs of stops', async () => {
  const { p } = fake(0.0005);
  p.add([7, 46], 'route'); p.add([7.01, 46], 'route'); await wait(40);
  p.addStop({ lng: 7.005, lat: 46, name: 'Aid', limit: 3600 }); p.addStop({ lng: 7.006, lat: 46, name: 'Peak' });
  p.commit({ target: 7200, limit: 9000 });
  const back = await fromLink(new URL(await toLink(p.state, [], 'https://example.org/')).hash);
  eq([back.target, back.limit, back.stops.map((s) => s.limit ?? null)], [7200, 9000, [3600, null]]);
  const [saved] = fromBackup(toBackup([{ ...p.state, distance: 1, updated: 1 }]));
  eq([saved.target, saved.limit, saved.stops.map((s) => s.limit ?? null)], [7200, 9000, [3600, null]]);
  const [odd] = fromBackup(toBackup([{ ...p.state, target: '<b>', limit: -5, distance: 1, updated: 1 }]));
  eq(['target' in odd, 'limit' in odd], [false, false]);
  p.reverse(); eq(p.state.stops.map((s) => 'limit' in s), [false, false]);
  p.undo(); eq(p.state.stops[0].limit, 3600);
  const { state } = p; p.clear(); eq([p.state.target, p.state.limit], [null, null]);
  p.open({ ...state, target: undefined, limit: undefined }); eq([p.state.target, p.state.limit], [null, null]); // saved before there were plans
  p.open(state); eq([p.state.target, p.state.limit], [7200, 9000]);
});
test('race plan: what to take goes from one place to fill up to the next', () => {
  const s = [['Water', 'Water_point', 1], ['Top', 'Peak', 1], ['Aid', 'Aid_station', 0.5], ['Finish', undefined, 2]].map(([name, type, h]) => ({ name, type, moving: h * 3600 }));
  const d = (amount, to) => ({ what: 'drink', amount, to }), c = (amount, to) => ({ what: 'carbs', amount, to });
  eq(supplies(s, { drink: 500, carbs: 0 }), [[d(500, 'Water')], [d(800, 'Aid')], [], [d(1000, 'Finish')]]);
  eq(supplies(s, { drink: 500, carbs: 61 }), [[d(500, 'Water'), c(155, 'Aid')], [d(800, 'Aid')], [], [d(1000, 'Finish'), c(125, 'Finish')]]);
  eq(supplies(s, { drink: 0, carbs: 0 }), [[], [], [], []]);
});
test('outing: behind, ahead and during a break', () => {
  // An hour to a hut with a break of 10 minutes, then another hour to the finish.
  const stops = [{ at: { d: 5000 }, arrive: 3600, pause: 600 }], hut = { d: 5000, time: 3600 }, finish = { d: 10000, time: 7800 };
  const go = (elapsed, d, planned) => { const o = versusPlan({ elapsed, d, planned }, stops); return [o.late, o.eta(hut), o.eta(finish)].map(Math.round); };
  eq(go(1800, 2500, 1800), [0, 3600, 7800]);
  eq(go(1500, 2500, 1800), [-300, 3300, 7500]); // early: no faster than planned from here
  eq(go(2160, 2500, 1800), [360, 4320, 9240]); // 20% slower so far, and for the rest, but not for the break
  eq(go(700, 700, 500), [200, 3800, 8000]); // too soon to tell
  const rest = (elapsed) => { const o = versusPlan({ elapsed, d: 5010, planned: 4207 }, stops); return [o.late, o.eta(finish)]; };
  eq(rest(3600), [0, 7200]); eq(rest(4200), [0, 7800]); eq(rest(3000), [-600, 6600]);
  eq(rest(5040), [840, 5040 + 3600 * 1.2]);
});
test('outing: a night ends in the morning', () => {
  const stops = [{ at: { d: 5000 }, arrive: 3600, pause: 82800, night: true }];
  const o = versusPlan({ elapsed: 7200, d: 5000, planned: 3600, since: 0 }, stops);
  eq([o.late, o.eta({ d: 10000, time: 90000 })], [0, 90000]);
  // The next day counts from its own morning.
  near(versusPlan({ elapsed: 86400 + 4320, d: 8000, planned: 86400 + 3600, since: 86400 }, stops).eta({ d: 10000, time: 86400 + 7200 }), 86400 + 4320 * 2, 1);
});
test('stray: says once that you left the route', () => {
  const go = strayWatch(), at = (off, t) => go({ off, limit: 50, t: t * 1000 });
  eq([at(400, 0), at(400, 60)], [false, false]); // never been on it
  eq([at(10, 61), at(90, 62), at(20, 65), at(90, 66), at(95, 73)], [false, false, false, false, false]); // a bad position
  eq([at(95, 75), at(120, 90), at(300, 200)], [true, false, false]);
  eq([at(45, 201), at(80, 202), at(80, 220)], [false, false, false]); // not really back
  eq([at(5, 230), at(80, 231), at(80, 240)], [false, false, true]);
  eq([strayLimit(8), strayLimit(60)], [50, 90]);
});
test('direction: names of the compass', () => {
  const from = [-2.5, 43], to = (x, y) => direction(from, [-2.5 + x / Math.cos(43 * Math.PI / 180), 43 + y]);
  eq([to(0, 1), to(1, 1), to(1, 0), to(1, -1), to(0, -1), to(-1, -1), to(-1, 0), to(-1, 1), to(-0.1, 1)],
    ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north']);
});
test('dark: the parts between sunset and sunrise', () => {
  const samples = Array.from({ length: 241 }, (_, i) => ({ lat: 43, lng: -2.5, time: i * 360 })); // a whole day
  const noon = new Date(2026, 5, 21, 12), sun = sunTimes(noon, 43, -2.5), next = sunTimes(new Date(2026, 5, 22, 12), 43, -2.5);
  const at = (start) => (s) => start.getTime() + s.time * 1000;
  const p = darkParts(samples, at(new Date(sun.sunrise.getTime() + 60000)));
  eq(p.length, 1); near(p[0].start * 360, (sun.sunset - sun.sunrise) / 1000, 400); near((p[0].end - p[0].start) * 360, (next.sunrise - sun.sunset) / 1000, 720);
  eq(darkParts(samples.slice(0, 20), at(new Date(sun.sunrise.getTime() + 60000))), []);
  eq(darkParts(samples.slice(0, 20), at(new Date(sun.sunset.getTime() + 60000))), [{ start: 0, end: 19 }]);
  eq(darkParts(samples.map((s) => ({ ...s, lat: 75 })), at(noon)), []);
});
test('race plan: the image is drawn with any number of stages', () => {
  const { a, stops, total } = race(), rows = stagesOf(a, stops(), total(), null).map((s) => ({ ...s, at: '09:00', cut: null }));
  const size = (r) => { const c = drawCard({ name: 'Long name '.repeat(20), analysis: { ...a, ascent: 1, descent: 1 }, start: '', total: total(), rows: r }); return [c.width, c.height]; };
  eq(size(rows)[0], size(rows.slice(2))[0]); eq(size(rows)[1] > size(rows.slice(2))[1], true);
});
test('planner: legs that did not change stay the same object, so the map is not sent them again', async () => {
  const { p } = fake(0.0005);
  p.add([7, 46], 'route'); p.add([7.01, 46], 'route'); p.add([7.02, 46], 'route'); await wait(60);
  const a = p.legs(); p.addStop({ lng: 7.005, lat: 46 }); p.commit({ target: 7200 });
  eq(p.legs().map((l, i) => l === a[i]), [true, true]);
  p.move(2, [7.03, 46]); await wait(40);
  const b = p.legs(); eq(b.map((l, i) => l === a[i]), [true, false]); eq(b[1].coords.at(-1).slice(0, 2), [p.state.points[2].lng, p.state.points[2].lat]);
  p.leg(0).info.turns = [[1, 'Left_turn']]; // looked up later
  eq([p.legs()[0] === a[0], p.legs()[0].turns.length], [false, 1]);
  p.undo(); p.reverse(); eq(p.legs()[1].coords.at(-1).slice(0, 2), [p.state.points[2].lng, p.state.points[2].lat]);
});
test('loop: split into points without losing surface data', () => {
  const line = ridge(), pts = pointsFromTrack(line, { runs: [{ m: 4000, surface: 'trail', sac: 'T2' }, { m: 6000, surface: 'paved', sac: null }], imported: false, max: 6 });
  eq(pts.length, 7);
  near(pts.slice(1).reduce((t, x) => t + (x.track.info.surface.trail ?? 0), 0), 4000, 1);
  eq(pts.slice(1).flatMap((x, i) => x.track.coords.slice(i ? 1 : 0)), line);
});
test('comparison: a stored route gives its geometry without opening it', async () => {
  const { p } = fake(0.0005);
  p.add([7, 46], 'route'); p.add([7.01, 46], 'route'); p.add([7.02, 46], 'line'); await wait(60);
  const g = geometry({ ...p.state, legs: p.savedLegs() });
  eq(g.coords, p.coords()); eq(g.complete, true); eq(g.legs[0].info.surface.trail, 10);
  eq(geometry({ ...p.state, legs: [] }).complete, false);
});
test('share link: points, stops and fixed geometry survive the trip', async () => {
  const line = ridge();
  const points = [...pointsFromTrack(line, { runs: [{ m: 10000, surface: 'trail', sac: 'T2' }], imported: false, max: 3 }), { lng: 7.123456, lat: 46.2, mode: 'line' }];
  const state = { name: 'Été & <b>', points, stops: [{ id: 'x', lng: 7, lat: 46.01, name: 'Hut', minutes: 20, kind: 'stop' }], profile: 'shortest', maxSac: 4 };
  const url = await toLink(state, [], 'https://example.org/app/');
  eq(/^https:\/\/example\.org\/app\/#r=[\w-]+$/.test(url), true);
  const back = await fromLink(new URL(url).hash);
  eq([back.name, back.profile, back.maxSac, back.stops[0].name, back.stops[0].minutes, back.points.length], ['Été & <b>', 'shortest', 4, 'Hut', 20, 5]);
  eq(back.points[4], { lng: 7.12346, lat: 46.2, mode: 'line' });
  const t = back.points[1].track;
  near(cumulative(t.coords).at(-1), cumulative(points[1].track.coords).at(-1), 5); near(t.coords.at(-1)[2], points[1].track.coords.at(-1)[2], 0.5);
  eq([t.imported, t.info.runs[0].surface, t.info.runs[0].sac], [false, 'trail', 'T2']);
  for (const bad of ['#r=abc', '#r=']) { let threw = false; try { await fromLink(bad); } catch { threw = true; } eq(threw, true, bad); }
});
test('share link: opens with the same line, without routing', async () => {
  const a = fake(0.0005), b = fake(0.0005);
  a.p.add([7, 46], 'route'); a.p.add([7.01, 46], 'route'); a.p.add([7.02, 46], 'route'); await wait(40);
  const { state } = a.p, { found, ...route } = await fromLink(new URL(await toLink(state, [a.p.leg(0), a.p.leg(1)], 'https://example.org/')).hash);
  b.p.open({ ...b.p.blank(), ...route, legs: found.map(([i, leg]) => [b.p.key(i, route), leg]) }); await wait(20);
  eq([b.calls.length, b.p.ready], [0, true]);
  near(cumulative(b.p.coords()).at(-1), cumulative(a.p.coords()).at(-1), 5);
  const short = await fromLink(new URL(await toLink(state, null, 'https://example.org/')).hash);
  eq([short.found, short.points.length], [[], 3]);
});
test('share link: links from before still open, and bad lines do not', async () => {
  // Made by the first version: a line of three points, the middle one without a height
  const link = async (data) => {
    const bytes = new Uint8Array(await new Response(new Blob([JSON.stringify(data)]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    return `#r=${btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')}`;
  };
  const w = (line) => [[700000, 4600000, 0], [702000, 4600000, 0, line, 1, [[1500, 'trail', 'T2']], [[1, 'Left_turn']]]];
  const old = await fromLink(await link({ v: 1, n: 'Old', p: 'trail', m: 3, s: [], w: w([700000, 4600000, 500, 1000, 0, null, 1000, 0, 20]) }));
  eq(old.points[1].track.coords, [[7, 46, 500], [7.01, 46, null], [7.02, 46, 520]]);
  eq([old.points[1].track.info.turns, old.found], [[[1, 'Left_turn']], []]);
  for (const bad of ['', '-', 'a b', '\u0000', 'zzzz', {}, 7]) {
    let threw = false;
    try { await fromLink(await link({ v: 1, w: w([700000, 4600000, 500, 1000, 0, null]), l: [[0, bad]] })); } catch { threw = true; }
    eq(threw, true, JSON.stringify(bad));
  }
});
test('fewer points: a line keeps its shape, heights and marked places', () => {
  const line = Array.from({ length: 501 }, (_, i) => [7 + i * 1e-4, 46 + (i > 250 ? (i - 250) * 1e-4 : 0), i < 100 ? 500 + i * 3 : 800]);
  eq(simplify(line, 1, [33]), [0, 33, 100, 250, 500]);
});
test('qr code: the size fits the text, and null when too long', () => {
  const rows = qr('https://example.org/');
  eq([rows.length, rows.every((r) => r.length === 25)], [25, true]);
  eq(rows[0].slice(0, 8).map(Number).join(''), '11111110'); // a corner
  eq([qr('x'.repeat(1273)).length, qr('x'.repeat(1274))], [117, null]);
});
test('steepness: a 37° plane is orange, a 20° plane is clear', () => {
  const plane = (deg, size = 8, m = 10) => {
    const px = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const v = 33768 + x * m * Math.tan((deg * Math.PI) / 180);
      px.set([Math.floor(v / 256), Math.floor(v % 256), Math.floor((v % 1) * 256), 255], (y * size + x) * 4);
    }
    return [...shadeSlopes(px, m, size)];
  };
  eq(plane(37).slice(36, 40), [245, 130, 0, 255]); eq(plane(20).some(Boolean), false); eq(plane(50).slice(36, 40), [120, 40, 160, 255]);
});
const hours = (n, make) => {
  const h = { time: Array.from({ length: n }, (_, i) => i * 3600) };
  for (const k of ['temperature_2m', 'apparent_temperature', 'precipitation', 'weather_code', 'wind_gusts_10m']) h[k] = h.time.map((_, i) => make(i)[k] ?? 5);
  return h;
};
test('weather: looks between the named places too, but not twice', () => {
  const samples = Array.from({ length: 101 }, (_, i) => ({ d: i * 200, time: i * 216, ele: 0 })), named = [0, 34, 100].map((i) => ({ name: `n${i}`, at: samples[i], t: samples[i].time }));
  const s = spotsAlong(samples, named, (x) => x.time); // six hours, a stop just after two
  eq(s.map((x) => x.name ?? Math.round(x.at.time / 3600)), ['n0', 1, 'n34', 3, 4, 5, 'n100']);
  eq(spotsAlong(samples, named, (x) => x.time, 5).length <= 5, true);
});
test('weather: a whole outing, its rain, storms and other forecasts', () => {
  const spots = [0, 1, 2, 12, 13].map((h) => ({ name: `${h}`, t: h * 3600 })), start = new Date(0);
  const wetDay = hours(30, (i) => ({ precipitation: i > 2 && i < 12 ? 9 : 1, temperature_2m: i, weather_code: i === 14 ? 95 : 3 }));
  const o = outing(spots.map(() => wetDay), spots, start);
  eq([o.low, o.high, o.rain, o.storm], [0, 13, 3, true]); // the night indoors does not count
  eq(outing(spots.map(() => wetDay), spots, new Date(20 * 3600e3)), null);
  const dry = { rain: 0.2, gusts: 30 };
  eq([agreement([dry, { rain: 6, gusts: 35 }]).differ, agreement([dry, { rain: 1, gusts: 40 }]).differ, agreement([dry, { rain: 0, gusts: 70 }]).differ, agreement([dry, null])], [true, false, true, null]);
  eq([compass(0), compass(333), compass(350), compass(225)], ['N', 'NW', 'N', 'SW']);
  const h = hours(4, (i) => ({ precipitation: i })); eq(weatherAt(h, new Date(1.2 * 3600e3)).rain, 2); // falls during the hour that ends at 2
  eq(hazards([1, 2, 3, 4, 5].map((n) => ({ name: `p${n}`, w: { gusts: 70, feels: 5, temp: 5, code: 3, snow: null, uv: null } }))), ['Gusts of 60 km/h or more: p1, p2, p3 and 2 more.']);
});
test('weather: picks the nearest hour and flags hazards', () => {
  const h = { time: [0, 3600, 7200], temperature_2m: [1, 2, null], apparent_temperature: [0, -16, null], precipitation_probability: [0, null, null], precipitation: [0, 1, 0], weather_code: [0, 95, 0], wind_gusts_10m: [10, 70, 0] };
  eq(weatherAt(h, new Date(3000e3)).temp, 2); eq(weatherAt(h, new Date(7200e3)), null); eq(weatherAt(h, new Date(-7200e3)), null); eq(weatherAt(h, new Date(9e8)), null);
  eq(hazards([{ name: 'Hut', w: weatherAt(h, new Date(3600e3)) }, { name: 'End', w: null }]).length, 3);
  eq(hazards([{ name: 'Start', w: weatherAt(h, new Date(0)) }]), ['Thunderstorms: Start.']); // one is due an hour later
  const f = { ...h, weather_code: [0, 0, 0], visibility: [200, 200, 200], relative_humidity_2m: [98, 70, 98] };
  eq(hazards([{ name: 'Valley', w: weatherAt(f, new Date(0)) }]), ['Fog or cloud, so little to see: Valley.']);
  eq([weatherAt(f, new Date(0)).code, weatherAt(f, new Date(3600e3)).code], [45, 0]); // above the clouds
});
test('planner: saved legs reopen without routing', async () => {
  const a = fake(0.0005), b = fake(0.0005);
  a.p.add([7, 46], 'route'); a.p.add([7.01, 46], 'route'); await wait(40);
  b.p.open({ ...a.p.state, legs: a.p.savedLegs() }); await wait(20);
  eq(b.calls.length, 0); eq(b.p.coords(), a.p.coords());
});

let failed = 0;
for (const [name, fn] of tests) {
  const li = document.createElement('li');
  try { await fn(); li.textContent = name; } catch (e) { failed++; li.className = 'fail'; li.textContent = `FAILED ${name}: ${e.message}`; }
  document.getElementById('out').append(li);
}
document.getElementById('sum').textContent = failed ? `${failed} of ${tests.length} failed` : `All ${tests.length} tests passed`;
