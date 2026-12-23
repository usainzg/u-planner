export const km = (m) => (m < 99950 ? (m / 1000).toFixed(1) : Math.round(m / 1000).toString());
// Kept, because making one takes far longer than using it.
const whole = new Intl.NumberFormat('en');
export const metres = (m) => whole.format(Math.round(m) || 0);
export function duration(s) {
  const min = Math.round(s / 60);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
}
export const paceText = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
export function parsePace(text) {
  const m = /^\s*(\d{1,2})(?::([0-5]\d))?\s*$/.exec(text);
  const s = m ? m[1] * 60 + Number(m[2] ?? 0) : 0;
  return s >= 120 && s <= 3600 ? s : null;
}
