// The Recorded tab: the same route on different days or with different watches.
import { Charts } from './chart.js';
import { compareRecordings, kilometres } from './match.js';
import { readRecording } from './recording.js';
import { deleteRecording, listRecordings, saveRecording } from './store.js';
import { paceFrom } from './pace.js';
import { km, metres, paceText } from './format.js';
import { bounds } from './geo.js';

const COLOURS = ['#0b4fa8', '#d95f02', '#1c2326', '#1f8a5f']; // with a letter each, so colour is never alone
const MOST = COLOURS.length;
const $ = (id) => document.getElementById(id);
const esc = (s) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
const clock = (s) => { const v = Math.round(Math.abs(s)); return `${s < 0 && v ? '−' : ''}${v >= 3600 ? `${Math.floor(v / 3600)}:${String(Math.floor(v / 60) % 60).padStart(2, '0')}` : Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`; };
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
    const now = chosen(), letter = (r) => { const i = now.indexOf(r); return i < 0 ? '' : 'ABCD'[i]; };
    $('rec-list').innerHTML = all.toReversed().map((r) => {
      const i = now.indexOf(r), day = new Date(r.start).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
      return `<li><input type="checkbox" data-pick="${esc(r.id)}" aria-label="Compare ${esc(r.name)}, ${day}"${i < 0 ? (now.length >= MOST ? ' disabled' : '') : ' checked'}>
        <input type="text" data-name="${esc(r.id)}" value="${esc(r.name)}" maxlength="60" aria-label="Name of recording">
        <button class="delete" data-drop="${esc(r.id)}" aria-label="Remove ${esc(r.name)}" title="Remove">×</button>
        <span>${i < 0 ? '' : `<b class="letter" style="background:${COLOURS[i]}">${letter(r)}</b>`}${day}</span></li>`;
    }).join('');
    $('rec-note').hidden = now.length > 1;
    $('rec-note').textContent = all.length ? 'Tick two to four recordings of the same route to compare them, or one to take your pace from it.' : 'Add the activity files of two or more outings on the same route. In the Suunto or COROS app, export each activity as FIT or GPX.';
    $('rec-show').hidden = !now.length;
    map.showRecorded(lines());
    const key = now.map((r) => r.id).join('|');
    if (key !== compared) { compared = key; result = now.length > 1 ? compareRecordings(now) : null; }
    renderResult(now);
    renderPace(now);
  }

  let own = null;
  function renderPace(now) {
    $('rec-pace').hidden = !now.length;
    if (!now.length) return;
    const activity = pace.activity();
    own = paceFrom(now, activity, pace.tired());
    $('rec-pace-use').hidden = !own;
    if (!own) { $('rec-pace-text').textContent = 'These recordings are too short, or have no elevation, to tell your pace.'; $('rec-pace-table').innerHTML = ''; return; }
    const [down2, down1, up1, up2] = own.factors.map((f, i) => `${paceText(f * own.pace)}${own.unsure[i] ? ' *' : ''}`);
    $('rec-pace-text').textContent = `From ${km(own.distance)} km in the ${now.length === 1 ? 'recording' : `${now.length} recordings`} ticked, without stops. Tick only outings at the effort you plan for.`;
    $('rec-pace-table').innerHTML = [['Steep up, 20%', up2], ['Up, 10%', up1], ['Flat', paceText(own.pace)], ['Down, 10%', down1], ['Steep down, 20%', down2]].map(([n, v]) => `<tr><td>${n}</td><td>${v}</td></tr>`).join('');
    $('rec-pace-few').hidden = !own.unsure.includes(true);
    $('rec-pace-use').textContent = `Use for ${activity === 'run' ? 'trail runs' : 'hikes'}`;
  }
  $('rec-pace-use').addEventListener('click', () => { if (own) pace.use(own); });

  function renderResult(now) {
    $('rec-result').hidden = !result;
    if (!result) { charts.set([], []); return; }
    const { items, x, distance } = result, time = moving ? 'moving' : 'time', problems = items.flatMap((it, i) => (it.problem ? [`${'ABCD'[i]}: ${it.problem}.`] : []));
    $('rec-problem').hidden = !problems.length && x.length > 0;
    $('rec-problem').textContent = problems.join(' ') || 'These recordings share no stretch.';
    $('rec-facts').hidden = !x.length;
    if (!x.length) { charts.set([], []); return; }
    const ok = items.map((it) => it.problem === undefined), head = `<tr><th></th>${now.map((r, i) => `<th title="${esc(r.name)}"><b class="letter" style="background:${COLOURS[i]}">${'ABCD'[i]}</b></th>`).join('')}</tr>`;
    const row = (name, show) => { const cells = items.map((it, i) => (ok[i] ? show(it, now[i]) : null)); return cells.every((c) => c === null) ? '' : `<tr><td>${name}</td>${cells.map((c) => `<td>${c ?? '–'}</td>`).join('')}</tr>`; };
    $('rec-shared').textContent = `Compared over the ${km(distance)} km they share, measured along A.`;
    $('rec-you').innerHTML = head + row('Time', (it) => clock(it.time.at(-1))) + row('Moving', (it) => clock(it.moving.at(-1)))
      + row('Pace /km', (it) => paceText(it[time].at(-1) / (distance / 1000))) + row('Heart rate', (it) => it.meanHr && Math.round(it.meanHr));
    $('rec-watch').innerHTML = head + row('Same stretch, km', (it) => (it.length / 1000).toFixed(2)) + row('Climb, m', (it) => (it.up === null ? null : metres(it.up)))
      + row('Whole, km', (it, r) => r.distance && (r.distance / 1000).toFixed(2)) + row('Whole climb, m', (it, r) => r.ascent !== null && r.ascent !== undefined ? metres(r.ascent) : null)
      + row('Off A, m', (it) => (it.off === null ? null : Math.round(it.off))) + row('Off A, worst', (it) => (it.offMost === null ? null : Math.round(it.offMost)));
    const base = items[0][time], series = (values) => items.flatMap((it, i) => { const v = ok[i] && values(it); return v && v.some((n) => n !== null) ? [{ letter: 'ABCD'[i], color: COLOURS[i], values: v }] : []; });
    charts.set(x, [
      { title: 'Time behind A', note: 'Below zero is ahead.', zero: true, unit: 60, least: 60, show: signed, series: series((it) => (it === items[0] ? null : it[time].map((t, i) => t - base[i]))) },
      { title: 'Heart rate', least: 20, show: (v) => String(Math.round(v)), series: series((it) => it.hr) },
      { title: 'Elevation, m', least: 40, show: metres, series: series((it) => it.ele) },
    ].filter((c) => c.series.length));
    $('rec-splits').innerHTML = `<thead>${head.replace('<th></th>', '<th>km</th>')}</thead><tbody>${kilometres(result, time).map((k) => {
      const best = Math.min(...k.times.filter((t) => t !== null));
      return `<tr><td>${(k.end / 1000).toFixed(k.length > 950 ? 0 : 1)}</td>${k.times.map((t) => `<td>${t === null ? '–' : t === best ? `<b>${clock(t)}</b>` : clock(t)}</td>`).join('')}</tr>`;
    }).join('')}</tbody>`;
  }

  $('rec-add').addEventListener('click', () => $('rec-files').click());
  $('rec-files').addEventListener('change', async (e) => { const files = [...e.target.files]; e.target.value = ''; await add(files); });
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
  return { show(on) { if (on === open) return; open = on; if (on) load().catch(() => toast('Recordings could not be opened.')); else { map.showRecorded([]); map.highlight(null); } } };
}
