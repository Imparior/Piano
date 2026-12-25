// What Auto keeps and what may be deleted (audio stage 4). Pure rules over the rows of `piano.audio`, no DOM, no store.
//   cfg.rec: full (keep full pieces), keep (seconds, 0 = none), weekly (one take a week), lim (GB, 0 = none), when ('ask' | 'old')
import { quantile } from '../mic/analyze.js';

const DAY1 = Date.UTC(2026, 11, 8); // his first day at the piano
export const dayN = (t) => { const d = new Date(t); return Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - DAY1) / 86400000) + 1; };
export const weekN = (t) => Math.floor((dayN(t) - 1) / 7) + 1;

// ms = first to last key; full = played from the first bar to the last
export const keepTry = ({ ms, full }, c) => !!((full && c.full) || (c.keep > 0 && ms >= c.keep * 1000));

// Length of the part that is heard: from (2 s before the first note, 0 for a recording by hand) to ms.
export const lenOf = (r) => Math.max(0, r.ms - (r.from || 0));
export const timeOf = (r) => r.t + (r.from || 0);
export const starred = (r) => !!(r.star || r.wk);
// Never deleted without his word: a star, the take of a week, everything recorded by hand.
export const mayGo = (r) => r.mode === 'auto' && !starred(r) && !r.del;

// A recording by hand is a full piece too when a whole one, heard from start to end, makes up most of it; a long session is not.
export const fullByHand = (r) => r.mode === 'man' && !r.full && (r.tries || []).some((x) => x.full && !x.part && x.z - x.a >= lenOf(r) / 2);

const tryOf = (r) => (r.tries || []).find((x) => x.full) || null;
const miss = (r) => { const x = tryOf(r); return x && x.n ? x.errs / x.n : 1; };
const PARTS = { B: 0 };
// The full take of a week to keep for good: the main piece first, both hands before one, then the bigger piece
// (he may have chosen no main piece: an easy one must not take the week from it), then the fewest mistakes per note, then the later one. off = he took its star away. Returns the row or null.
export function weekBest(rows, wk, main = '') {
  const l = rows.filter((r) => r.full && !r.del && !r.off && weekN(timeOf(r)) === wk && tryOf(r));
  const rank = (r) => { const x = tryOf(r); return [x.song === main ? 0 : 1, PARTS[x.hands] ?? 1, -(x.n || 0), miss(r), -r.t]; };
  return l.sort((a, b) => { const p = rank(a), q = rank(b); for (let i = 0; i < p.length; i++) if (p[i] !== q[i]) return p[i] - q[i]; return 0; })[0] || null;
}

export const bytesOf = (rows) => rows.reduce((a, r) => a + (r.bytes || 0), 0);
// The oldest ones that may go so that the rest is a tenth under the limit; [] while it is not reached.
export function overLimit(rows, limGb) {
  const max = limGb * 1073741824;
  let left = bytesOf(rows) - max;
  if (!limGb || left <= 0) return [];
  left += max * 0.1;
  const out = [];
  for (const r of rows.filter(mayGo).sort((a, b) => a.t - b.t)) { if (left <= 0) break; out.push(r); left -= r.bytes || 0; }
  return out;
}

/* ---------- sound and keys ---------- */
// sync() of js/mic/analyze.js finds how much later than the key's time its sound is in the file. It always answers; this says
// when the answer counts: enough onsets, most of them really heard, and no second place that fits as well.
export const SYNC_V = 1;
export function syncField(y, ms) {
  const base = { v: SYNC_V, n: y.total, ms: Math.round(ms) };
  if (y.offset == null) return { ...base, off: null, why: 'few' };
  const share = y.total ? y.matched / y.total : 0, out = { ...base, got: y.matched, dev: y.dev == null ? null : Math.round(y.dev * 1000), dev90: y.dev90 == null ? null : Math.round(y.dev90 * 1000), ratio: +y.ratio.toFixed(2), ...(y.first != null ? { first: Math.round(y.first * 1000), last: Math.round(y.last * 1000) } : {}) };
  const ok = share >= 0.6 && y.ratio < 0.92;
  return { ...out, off: ok ? Math.round(y.offset * 1000) : null, ...(ok ? {} : { why: 'unsure', guess: Math.round(y.offset * 1000) }) };
}
// The offset to use for a row: its own, else the usual one of this phone (median of the sure ones), else 0; plus what he
// moved it by hand in the player (row.nudge, the "Sound and keys" sheet).
export function offsetOf(row, rows = []) {
  const hand = row.nudge || 0, more = hand ? { hand } : {};
  if (row.sync && row.sync.off != null) return { ms: row.sync.off + hand, from: 'own', ...more };
  const l = rows.map((r) => r.sync && r.sync.off).filter((v) => v != null);
  return l.length ? { ms: Math.round(quantile(l, 0.5)) + hand, from: 'usual', ...more } : { ms: hand, from: 'none', ...more };
}
