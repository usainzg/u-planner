// The three big parts of the screen: the route being edited, the map and the profile.
import { bounds, nearest } from '../geo.js';
import { RouteMap } from '../map.js';
import { Planner } from '../planner.js';
import { Profile } from '../profile.js';
import { locked, setPosition } from './position-view.js';
import { analysis } from './render.js';
import { pickSection, renderSection, tapSection } from './section-view.js';
import { checkBase } from './settings-view.js';
import { $, keep, prefs, toast } from './shared.js';
import { tapStop } from './stops-view.js';
import { showStretch, tapStretch } from './stretch-view.js';
import { tapTrail } from './trails-view.js';
import { showVariant } from './variants-view.js';

if (!document.createElement('canvas').getContext('webgl2')) {
  $('map').innerHTML = '<p class="empty">This browser cannot use the graphics card right now, and the map needs it (WebGL2).<br><br>If the map worked before, restart the computer: a graphics driver update is often waiting for that. Otherwise, turn on hardware or graphics acceleration in the browser settings, or try another browser. Your saved routes are safe.</p>';
  throw new Error('WebGL2 is not available');
}

export const planner = new Planner();

/** A tap on the map does what the chosen tool says. */
function tapMap(p) {
  if (prefs.mode === 'trail') tapTrail(p);
  else if (prefs.mode === 'part') tapSection(p);
  else if (prefs.mode === 'stop') tapStop(p);
  else if (!locked()) planner.add(p, prefs.mode);
}

/** A tap on a point of the route removes it while drawing. For the other tools it is a place like any other. */
function tapPoint(i) {
  const { lng, lat } = planner.state.points[i];
  if (prefs.mode !== 'route' && prefs.mode !== 'line') tapMap([lng, lat]);
  else if (!locked()) planner.remove(i);
}

export const map = new RouteMap($('map'), {
  ...prefs,
  on: {
    add: tapMap,
    remove: tapPoint,
    move: (i, p) => planner.move(i, p),
    insert: (leg, p) => planner.insert(leg, p),
    variant: showVariant,
    hover: (p) => profile.select(p && analysis ? nearest(analysis.samples, p).index : null),
    view: (view) => { prefs.view = view; keep(); checkBase(); },
    message: toast,
    position: setPosition,
  },
});

export const profile = new Profile($('profile'), {
  onHover: (pos) => map.highlight(pos),
  onPick: (index) => { if (prefs.mode === 'part') pickSection(index); else tapStretch(index); },
  onRange: (from, to, done) => { if (from === undefined) renderSection(); else showStretch(from, to, done); },
});

/** Shows the whole route. */
export function fit() {
  const { points } = planner.state;
  if (points.length) map.fit(bounds(planner.legs().length ? planner.coords() : points.map((p) => [p.lng, p.lat])));
}
