// Options in the box with your position: a screen that stays on, and a warning when you leave the route.
import { $, keep, prefs, toast } from './shared.js';

let tracking = false; // the phone's position is on

/** The position was turned on or off. */
export function setTracking(on) {
  if (tracking === on) return;
  tracking = on;
  keepAwake(true);
}

// ---- the screen ----
let lock = null, asking = false;
const wanted = () => tracking && prefs.awake && document.visibilityState === 'visible';

/** Asks for the screen to stay on, or lets it go. The browser itself lets go when the page is hidden. With `say` it tells when that is refused. */
async function keepAwake(say) {
  if (!navigator.wakeLock || asking) return;
  if (!wanted()) { lock?.release().catch(() => {}); lock = null; return; }
  if (lock && !lock.released) return;
  asking = true;
  try { lock = await navigator.wakeLock.request('screen'); } catch {
    lock = null;
    if (say) toast('The screen may turn off: this device does not allow keeping it on now, perhaps to save battery.');
  }
  asking = false;
  if (lock && !wanted()) keepAwake(); // changed while asking
}
document.addEventListener('visibilitychange', () => keepAwake());

// ---- the warning ----
let audio = null;
const TONES = [[0, 880], [0.25, 660], [0.5, 880]]; // seconds from now, and pitch

/** Browsers only allow sound after a tap, so this runs on one. */
function readySound() {
  if (audio || !window.AudioContext) return;
  audio = new AudioContext();
  audio.resume().then(() => audio.suspend()).catch(() => {});
}
document.addEventListener('click', (e) => {
  if (prefs.warn && (tracking || e.target.closest?.('.maplibregl-ctrl-geolocate'))) readySound();
}, true);

/** Three tones, and a buzz where the phone can. */
export async function warn() {
  if (!prefs.warn) return;
  navigator.vibrate?.([300, 150, 300, 150, 300]);
  if (!audio) return;
  try {
    await audio.resume();
    for (const [after, pitch] of TONES) {
      const tone = new OscillatorNode(audio, { frequency: pitch }), volume = new GainNode(audio, { gain: 0.4 });
      tone.connect(volume).connect(audio.destination);
      tone.start(audio.currentTime + after);
      tone.stop(audio.currentTime + after + 0.18);
      if (after === TONES.at(-1)[0]) tone.onended = () => audio.suspend().catch(() => {});
    }
  } catch { /* the box says it too */ }
}

$('awake').checked = prefs.awake;
$('awake').closest('label').hidden = !navigator.wakeLock;
$('awake').addEventListener('change', (e) => { prefs.awake = e.target.checked; keep(); keepAwake(true); });
$('warn').checked = prefs.warn;
$('warn').addEventListener('change', (e) => {
  prefs.warn = e.target.checked;
  keep();
  if (prefs.warn) { readySound(); warn(); } // so you know what to listen for
});
