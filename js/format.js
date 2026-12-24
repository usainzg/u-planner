// Numbers as text. Distances come in metres and times in seconds.

/** Text made safe to put inside HTML. Use it for every name that comes from a person, a file or a service. */
export const esc = (s) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** "12.3", without the unit. */
export const km = (m) => (m < 99950 ? (m / 1000).toFixed(1) : Math.round(m / 1000).toString());
// Kept, because making one takes far longer than using it.
const whole = new Intl.NumberFormat('en');
/** "1,234", without the unit. */
export const metres = (m) => whole.format(Math.round(m) || 0);
/** "45 min" or "2 h 05". */
export function duration(s) {
  const min = Math.round(s / 60);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
}
/** Seconds per km as "6:30". */
export const paceText = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
/** "6:30" or "6" as seconds, or null when it is not a pace from 2 to 60 minutes. */
export function parsePace(text) {
  const m = /^\s*(\d{1,2})(?::([0-5]\d))?\s*$/.exec(text);
  const s = m ? m[1] * 60 + Number(m[2] ?? 0) : 0;
  return s >= 120 && s <= 3600 ? s : null;
}
