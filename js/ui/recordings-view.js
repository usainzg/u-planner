// The Recorded tab: the same route on different days or with different watches.
import { Charts } from '../chart.js';
import { compareRecordings, kilometres } from '../match.js';
import { readRecording } from '../recording.js';
import { deleteRecording, listRecordings, saveRecording } from '../store.js';
import { paceFrom } from '../pace.js';
import { km, metres, paceText } from '../format.js';
import { bounds } from '../geo.js';
import { $, esc } from './shared.js';

const COLOURS = ['#0b4fa8', '#d95f02', '#1c2326', '#1f8a5f']; // with a letter each, so colour is never alone
const LETTERS = 'ABCD';
const MOST = COLOURS.length;
const badge = (i) => `<b class="letter" style="background:${COLOURS[i]}">${LETTERS[i]}</b>`;

/** Seconds as 4:05 or 1:02:03, with a minus when negative. */
function clock(s) {
  const v = Math.round(Math.abs(s)), two = (n) => String(n).padStart(2, '0');
  const hours = Math.floor(v / 3600), minutes = Math.floor(v / 60) % 60;
  return `${s < 0 && v ? '−' : ''}${hours ? `${hours}:${two(minutes)}` : minutes}:${two(v % 60)}`;
}
const signed = (s) => (Math.round(s) > 0 ? `+${clock(s)}` : clock(s));

/** `map` is the RouteMap; `toast(text, action, run)`; `showMap()` brings the map in front on a phone;
 * `pace` is { activity(), tired(), use({ pace, factors }) } for the settings under Plan. */
export function recordingsView({ map, toast, showMap, pace }) {
  let all = [], picked = [], result = null, compared = '', open = false, moving = false;
  const charts = new Charts($('rec-charts'), (i) => map.highlight(i === null || !result?.places ? null : result.places[i]));
  const chosen = () => all.filter((r) => picked.includes(r.id)); // all is sorted by date, so the oldest is A

  async function load() {
    all = (await listRecordings()).sort((a, b) => a.start - b.start);
    picked = picked.filter((id) => all.some((r) => r.id === id));
    render();
  }

  async function add(files) {
    const before = new Set(all.map((r) => r.id)), bad = [], added = [];
    for (const file of files) {
      try {
        const r = readRecording(await file.arrayBuffer(), file.name);
        added.push(r.id);
        if (!before.has(r.id)) await saveRecording(r);
      } catch (e) { bad.push(`${file.name}: ${e.name === 'Error' ? e.message : 'It could not be stored.'}`); }
    }
    // Whatever was just added is what you want to look at.
    picked = [...new Set([...added, ...picked])].slice(0, MOST);
    await load();
    if (picked.length) fit();
    if (bad.length) toast(bad.join(' '));
  }

  const lines = () => (open ? chosen().map((r, i) => ({ color: COLOURS[i], coords: r.points.map((p) => [p[1], p[2]]) })) : []);
  const fit = () => { const c = lines().flatMap((l) => l.coords); if (c.length) map.fit(bounds(c)); };

  function render() {
    const now = chosen();
    $('rec-list').innerHTML = all.toReversed().map((r) => recordingRow(r, now)).join('');
    $('rec-note').hidden = now.length > 1;
    $('rec-note').textContent = all.length
      ? 'Tick two to four recordings of the same route to compare them, or one to take your pace from it.'
      : 'Add the activity files of two or more outings on the same route. '
        + 'In the Suunto or COROS app, export each activity as FIT or GPX.';
    $('rec-show').hidden = !now.length;
    map.showRecorded(lines());
    const key = now.map((r) => r.id).join('|');
    if (key !== compared) { compared = key; result = now.length > 1 ? compareRecordings(now) : null; }
    renderResult(now);
    renderPace(now);
  }

  function recordingRow(r, now) {
    const i = now.indexOf(r), id = esc(r.id), name = esc(r.name);
    const day = new Date(r.start).toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    let state = ' checked';
    if (i < 0) state = now.length >= MOST ? ' disabled' : '';
    return `<li><input type="checkbox" data-pick="${id}" aria-label="Compare ${name}, ${day}"${state}>
        <input type="text" data-name="${id}" value="${name}" maxlength="60" aria-label="Name of recording">
        <button class="delete" data-drop="${id}" aria-label="Remove ${name}" title="Remove">×</button>
        <span>${i < 0 ? '' : badge(i)}${day}</span></li>`;
  }

  let own = null; // the pace found in the ticked recordings

  function renderPace(now) {
    $('rec-pace').hidden = !now.length;
    if (!now.length) return;
    const activity = pace.activity();
    own = paceFrom(now, activity, pace.tired());
    $('rec-pace-use').hidden = !own;
    if (!own) {
      $('rec-pace-text').textContent = 'These recordings are too short, or have no elevation, to tell your pace.';
      $('rec-pace-table').innerHTML = '';
      return;
    }
    const [down2, down1, up1, up2] = own.factors.map((f, i) => `${paceText(f * own.pace)}${own.unsure[i] ? ' *' : ''}`);
    const rows = [
      ['Steep up, 20%', up2],
      ['Up, 10%', up1],
      ['Flat', paceText(own.pace)],
      ['Down, 10%', down1],
      ['Steep down, 20%', down2],
    ];
    const from = now.length === 1 ? 'recording' : `${now.length} recordings`;
    $('rec-pace-text').textContent = `From ${km(own.distance)} km in the ${from} ticked, without stops. `
      + 'Tick only outings at the effort you plan for.';
    $('rec-pace-table').innerHTML = rows.map(([name, value]) => `<tr><td>${name}</td><td>${value}</td></tr>`).join('');
    $('rec-pace-few').hidden = !own.unsure.includes(true);
    $('rec-pace-use').textContent = `Use for ${activity === 'run' ? 'trail runs' : 'hikes'}`;
  }
  $('rec-pace-use').addEventListener('click', () => { if (own) pace.use(own); });

  /** The comparison: what they share, the tables, the charts and the time for each kilometre. */
  function renderResult(now) {
    $('rec-result').hidden = !result;
    if (!result) { charts.set([], []); return; }
    const { items, x, distance } = result;
    const problems = items.flatMap((it, i) => (it.problem ? [`${LETTERS[i]}: ${it.problem}.`] : []));
    $('rec-problem').hidden = !problems.length && x.length > 0;
    $('rec-problem').textContent = problems.join(' ') || 'These recordings share no stretch.';
    $('rec-facts').hidden = !x.length;
    if (!x.length) { charts.set([], []); return; }
    const names = now.map((r, i) => `<th title="${esc(r.name)}">${badge(i)}</th>`).join('');
    $('rec-shared').textContent = `Compared over the ${km(distance)} km they share, measured along A.`;
    renderTables(now, names);
    renderCharts();
    renderSplits(names);
  }

  function renderTables(now, names) {
    const { items, distance } = result, time = moving ? 'moving' : 'time';
    const head = `<tr><th></th>${names}</tr>`;
    /** A row with a cell for each recording, or nothing when none of them knows it. */
    const row = (name, show) => {
      const cells = items.map((it, i) => (it.problem === undefined ? show(it, now[i]) : null));
      if (cells.every((c) => c === null)) return '';
      return `<tr><td>${name}</td>${cells.map((c) => `<td>${c ?? '–'}</td>`).join('')}</tr>`;
    };
    const known = (value, show) => (value === null || value === undefined ? null : show(value));
    const kilometre = (m) => m && (m / 1000).toFixed(2);
    $('rec-you').innerHTML = [
      head,
      row('Time', (it) => clock(it.time.at(-1))),
      row('Moving', (it) => clock(it.moving.at(-1))),
      row('Pace /km', (it) => paceText(it[time].at(-1) / (distance / 1000))),
      row('Heart rate', (it) => it.meanHr && Math.round(it.meanHr)),
    ].join('');
    $('rec-watch').innerHTML = [
      head,
      row('Same stretch, km', (it) => (it.length / 1000).toFixed(2)),
      row('Climb, m', (it) => known(it.up, metres)),
      row('Whole, km', (it, r) => kilometre(r.distance)),
      row('Whole climb, m', (it, r) => known(r.ascent, metres)),
      row('Off A, m', (it) => known(it.off, Math.round)),
      row('Off A, worst', (it) => known(it.offMost, Math.round)),
    ].join('');
  }

  function renderCharts() {
    const { items, x } = result, time = moving ? 'moving' : 'time', base = items[0][time];
    /** A line for each recording that has these values. */
    const series = (values) => items.flatMap((it, i) => {
      const v = it.problem === undefined && values(it);
      return v && v.some((n) => n !== null) ? [{ letter: LETTERS[i], color: COLOURS[i], values: v }] : [];
    });
    const behind = (it) => (it === items[0] ? null : it[time].map((t, i) => t - base[i]));
    charts.set(x, [
      {
        title: 'Time behind A',
        note: 'Below zero is ahead.',
        zero: true,
        unit: 60,
        least: 60,
        show: signed,
        series: series(behind),
      },
      { title: 'Heart rate', least: 20, show: (v) => String(Math.round(v)), series: series((it) => it.hr) },
      { title: 'Elevation, m', least: 40, show: metres, series: series((it) => it.ele) },
    ].filter((c) => c.series.length));
  }

  function renderSplits(names) {
    const rows = kilometres(result, moving ? 'moving' : 'time').map((k) => {
      const best = Math.min(...k.times.filter((t) => t !== null));
      const cell = (t) => (t === null ? '–' : t === best ? `<b>${clock(t)}</b>` : clock(t));
      const end = (k.end / 1000).toFixed(k.length > 950 ? 0 : 1); // the last one is rarely whole
      return `<tr><td>${end}</td>${k.times.map((t) => `<td>${cell(t)}</td>`).join('')}</tr>`;
    });
    $('rec-splits').innerHTML = `<thead><tr><th>km</th>${names}</tr></thead><tbody>${rows.join('')}</tbody>`;
  }

  $('rec-add').addEventListener('click', () => $('rec-files').click());
  $('rec-files').addEventListener('change', async (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    await add(files);
  });
  $('rec-show').addEventListener('click', () => { showMap(); fit(); });
  $('rec-moving').addEventListener('change', (e) => { moving = e.target.checked; render(); });
  $('rec-list').addEventListener('change', async (e) => {
    const { pick, name } = e.target.dataset;
    if (pick) { picked = e.target.checked ? [...picked, pick] : picked.filter((id) => id !== pick); render(); }
    if (name) {
      const r = all.find((x) => x.id === name);
      r.name = e.target.value.trim() || r.device || 'Recording';
      await saveRecording(r);
      render();
    }
  });
  $('rec-list').addEventListener('click', async (e) => {
    const id = e.target.closest('button')?.dataset.drop, r = all.find((x) => x.id === id);
    if (!r) return;
    const was = picked;
    await deleteRecording(id);
    await load();
    toast(`Removed “${r.name}”.`, 'Undo', async () => { await saveRecording(r); picked = was; load(); });
  });
  return {
    /** Called when the tab opens and closes. */
    show(on) {
      if (on === open) return;
      open = on;
      if (on) load().catch(() => toast('Recordings could not be opened.'));
      else { map.showRecorded([]); map.highlight(null); }
    },
  };
}
