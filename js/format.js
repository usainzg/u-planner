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

const LONGEST = 200 * 3600;
/** True for a target time or cut-off that makes sense: whole seconds after the start, up to 200 hours. */
export const isSpan = (s) => Number.isInteger(s) && s > 0 && s <= LONGEST;
/** Hours and minutes to type and read back: 23400 as "6:30". */
export const spanText = (s) => { const min = Math.round(s / 60); return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`; };
/** "6:30", "6h30", "630" or "6" as seconds, or null when it is not a time like that. */
export function parseSpan(text) {
  const m = /^\s*(\d{1,3})\s*[:h]\s*([0-5]\d)?\s*$/i.exec(text) ?? /^\s*(\d{1,2})([0-5]\d)?\s*$/.exec(text);
  const s = m ? m[1] * 3600 + Number(m[2] ?? 0) * 60 : 0;
  return isSpan(s) ? s : null;
}
/** A name of at most `most` letters, for where there is little room. */
export const shorten = (name, most = 24) => (name.length > most ? `${name.slice(0, most - 1).trimEnd()}…` : name);
