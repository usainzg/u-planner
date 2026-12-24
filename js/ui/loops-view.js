// Plan: Suggest a loop.
import { km, metres } from '../format.js';
import { cumulative } from '../geo.js';
import { pointsFromTrack } from '../planner.js';
import { routeLoop } from '../router.js';
import { analysis } from './render.js';
import { fit, map, planner } from './screen.js';
import { $, click, keep, prefs, toast } from './shared.js';

let heading = Math.random() * 360;

/** Trails rarely allow an exact loop, so try a few directions and lengths and keep the closest. */
async function closestLoop(start, options) {
  const target = prefs.loop * 1000;
  let best = null, off = Infinity, ask = target, trouble = null;
  for (let i = 0; i < 3 && off > 0.15; i++) {
    heading += 137.5; // spreads attempts around the compass
    let leg = null;
    try { leg = await routeLoop(start, ask, heading, options); } catch (e) {
      if (/service/.test(e.message)) trouble = e; // it is down or busy, so this says nothing about loops here
      if (/limiting/.test(e.message)) break; // it asked for a pause
    }
    if (!leg) continue;
    const length = cumulative(leg.coords).at(-1), miss = Math.abs(length / target - 1);
    if (miss < off) { best = leg; off = miss; }
    ask = Math.min(target * 2, Math.max(target * 0.3, (ask * target) / length));
  }
  if (!best && trouble) throw trouble;
  return best;
}

async function suggestLoop() {
  const before = planner.state, first = before.points[0];
  $('loop-go').disabled = true;
  $('loop-go').textContent = 'Finding a loop…';
  try {
    const leg = await closestLoop(first ? [first.lng, first.lat] : map.center(), before);
    if (!leg) throw new Error('No loop found from here. Try again for another direction, or move the start.');
    if (planner.state.points !== before.points) return; // the route was edited meanwhile
    const { runs, turns } = leg.info, points = pointsFromTrack(leg.coords, { runs, turns, imported: false, max: 6 });
    planner.commit({ ...(first ? {} : planner.blank()), variants: [], points });
    fit();
    const near = Math.abs(analysis.distance / prefs.loop / 1000 - 1) <= 0.2;
    toast(`${near ? 'Found a loop of' : 'The closest loop found is'} ${km(analysis.distance)} km with ${metres(analysis.ascent)} m of climb.`,
      'Undo', () => planner.undo());
  } catch (e) {
    toast(e.message);
  } finally {
    $('loop-go').disabled = false;
    $('loop-go').textContent = 'Suggest a loop';
  }
}

click('loop-go', suggestLoop);

$('loop-km').addEventListener('change', (e) => {
  prefs.loop = Math.min(60, Math.max(2, Number(e.target.value) || prefs.loop));
  e.target.value = prefs.loop;
  keep();
});

$('loop-km').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.target.blur(); suggestLoop(); } });
