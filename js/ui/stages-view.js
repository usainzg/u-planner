// Details: Race plan, with a target time, the stages between stops and their cut-offs.
import { duration, km, metres, paceText, parseSpan, spanText } from '../format.js';
import { stagesOf } from '../stages.js';
import { showClimb } from './breakdown-view.js';
import { analysis, stops } from './render.js';
import { planner } from './screen.js';
import { $, click, download, esc, fileName, PRESS, toast } from './shared.js';
import { arrival, dayText, startDate, totalTime } from './timing-view.js';

let stages = [];

export function renderStages() {
  if (!analysis) return;
  const { target, limit } = planner.state;
  stages = stagesOf(analysis, stops, totalTime(), limit);
  $('target').value = target ? spanText(target) : '';
  $('target').placeholder = spanText(totalTime());
  $('target-note').textContent = targetText(target);
  $('stages').innerHTML = stages.map(stageRow).join('');
  $('plan-image').disabled = !planner.ready;
}

function targetText(target) {
  if (!target) return 'Leave it empty to use your own pace. Breaks count as part of it.';
  if (stops.some((s) => s.night)) return 'Not used on a route of several days.';
  if (!analysis.usual) return 'Not used: your breaks alone take longer than this.';
  const change = Math.round((analysis.usual / analysis.time - 1) * 100), pace = `${paceText(analysis.time / (analysis.distance / 1000))} per km on average`;
  if (!change) return `That is your own pace, ${pace}.`;
  return `${Math.abs(change)}% ${change > 0 ? 'faster' : 'slower'} than your own pace: ${pace}.`;
}

/** What to say about a cut-off, and whether it is a problem. */
function cutOff(s) {
  if (!s.limit) return null;
  const at = arrival(s.limit), gap = duration(Math.abs(s.spare));
  if (s.spare < 0) return { bad: true, at, gap: `${gap} late`, text: `Cut-off at ${at}. You arrive ${gap} too late.` };
  if (s.id && s.leave >= s.limit + 60) return { bad: true, at, gap: 'Break too long', text: `Cut-off at ${at}. You arrive in time, but your break runs past it.` };
  return { bad: false, at, gap: `${gap} spare`, text: `Cut-off at ${at}, ${gap} to spare.` };
}

function stageRow(s, i) {
  const climbed = analysis.hasElevation ? `${metres(s.up)} m up · ${metres(s.down)} m down · ` : '', cut = cutOff(s);
  return `<li><button class="open" data-stage="${i}">
        <b>${esc(stages[i - 1]?.name ?? 'Start')} → ${esc(s.name)}</b>
        <span>${km(s.distance)} km · ${climbed}${duration(s.moving)}</span>
        <span>Arrive ${arrival(s.arrive)}, after ${duration(s.arrive)}</span></button>
      <label>Cut-off <input type="text" inputmode="numeric" data-limit="${s.id ?? 'finish'}" value="${s.limit ? spanText(s.limit) : ''}"
        placeholder="h:min" autocomplete="off" aria-label="Cut-off at ${esc(s.name)}, hours and minutes after the start"></label>
      ${cut ? `<p class="${cut.bad ? 'warn' : 'note'}">${cut.text}</p>` : ''}</li>`;
}

/** The time typed in a field: seconds, null when it is empty, or undefined when it makes no sense. */
function typed(field) {
  if (!field.value.trim()) return null;
  const s = parseSpan(field.value);
  if (s) return s;
  toast('Enter hours and minutes from the start, such as 6:30.');
  renderStages();
  return undefined;
}

$('target').addEventListener('change', (e) => {
  const target = typed(e.target);
  if (target !== undefined) planner.commit({ target });
});

$('stages').addEventListener('change', (e) => {
  const limit = typed(e.target), id = e.target.dataset.limit;
  if (limit === undefined) return;
  if (id === 'finish') planner.commit({ limit }); else planner.changeStop(id, { limit });
});

$('stages').addEventListener('click', (e) => {
  const s = stages[e.target.closest('button')?.dataset.stage];
  if (s) showClimb({ start: s.from, end: s.to });
});

click('plan-image', async () => {
  const name = planner.state.name.trim() || 'Route';
  const card = await import('../card.js').catch(() => null);
  if (!card) { toast('The image could not be made. Check your connection.'); return; }
  const canvas = card.drawCard({
    name, analysis,
    start: `${dayText.format(startDate())}, ${arrival(0)}`,
    total: totalTime(),
    rows: stages.map((s) => ({ ...s, at: arrival(s.arrive), cut: cutOff(s) })),
  });
  canvas.toBlob((blob) => {
    if (!blob) { toast('The image could not be made.'); return; }
    download(blob, 'image/png', `${fileName(name)} plan.png`);
    toast(stages.length > 1 ? 'Plan saved as an image.' : `Plan saved. ${PRESS} “Add stop” below the map to split it into stages.`);
  }, 'image/png');
});
