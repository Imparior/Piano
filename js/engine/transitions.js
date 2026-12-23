// Stops between bars, read from the real key times of his runs (0.30.0, Viktor 2026-12-12: the piece lesson starts at
// the part he has not learned, reviews what he passed and joins groups of bars that were learned apart).
// A Learn run waits for the next note, so a long gap is not a mistake there; but where he stops before a bar every
// time, the two bars around it were learned apart and never joined in the hands. This file finds those places.
// Pure: no DOM, no clock.
//
// Each Learn run (log mode notes, the piece's hands, finished) stores keys [ms, midi, vel, holdMs, stepBeat, result].
// The time of a step = its first right key. Every gap between two steps is divided by the written beats between them
// (rests included), so a written rest or a long note is no pause. The run's own pace = the median of those ratios.
// A gap longer than STOP.ratio times that pace (and at least STOP.minMs) before the first step of bar b is a stop at b.
// A step with a wrong key before it is left out: that is a mistake, the bar rules of piece.js take it.
// stopsAt(song, prog, { hands, runs }) -> [{ bar, stops, runs, ms }] bars entered with a stop in at least STOP.need of
//   the last STOP.last runs that crossed into them, oldest bar first. ms = the median length of those stops.

import { bars } from './song.js';

export const STOP = { ratio: 2.5, minMs: 700, last: 3, need: 2 };

const EPS = 1e-6;
const barAt = (bs, beat) => { const i = bs.findIndex((b) => beat < b.t + b.len - EPS); return i < 0 ? bs.length - 1 : i; };
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

// The stops of one logged run: [{ bar, ms }] (bar = the bar the stop led into).
export function runStops(e, bs) {
  const m = /^(\d+)-(\d+)$/.exec(String(e.range || ''));
  if (!m || !Array.isArray(e.keys) || !e.keys.length) return null;
  const from = +m[1], to = +m[2];
  const first = new Map(), wrong = new Set();
  for (const k of e.keys) {
    if (!Array.isArray(k) || k[4] == null) continue;
    const beat = Math.round(k[4] * 48) / 48;
    if (k[5] === 0) { wrong.add(beat); continue; }
    if (k[5] !== 1) continue;
    if (!first.has(beat) || first.get(beat) > k[0]) first.set(beat, k[0]);
  }
  for (const x of e.lo || []) wrong.add(Math.round(x[0] * 48) / 48); // a note left out is a mistake too
  const st = [...first.entries()].sort((a, b) => a[0] - b[0]);
  if (st.length < 4) return null;
  const gaps = [];
  for (let i = 1; i < st.length; i++) {
    const db = st[i][0] - st[i - 1][0], dt = st[i][1] - st[i - 1][1];
    if (db > EPS && dt >= 0) gaps.push({ i, beat: st[i][0], dt, r: dt / db, db });
  }
  if (gaps.length < 3) return null;
  const pace = median(gaps.map((g) => g.r));
  const out = [];
  for (const g of gaps) {
    if (wrong.has(g.beat)) continue;
    const b = barAt(bs, g.beat);
    if (b <= from || b >= to) continue;
    // only the step that opens the bar: the first step of bar b
    const prev = st[g.i - 1][0];
    if (barAt(bs, prev) === b) continue;
    if (g.dt >= STOP.minMs && g.dt >= STOP.ratio * pace * g.db) out.push({ bar: b, ms: Math.round(g.dt - pace * g.db) });
  }
  return { from, to, stops: out };
}

export function stopsAt(song, prog, { hands = null, last = STOP.last, need = STOP.need } = {}) {
  const bs = bars(song), fin = hands || (song.notes.some((n) => n.h === 'L') && song.notes.some((n) => n.h === 'R') ? 'B' : song.notes.some((n) => n.h === 'R') ? 'R' : 'L');
  const per = new Map(); // bar -> [{ stop, ms }] newest first
  const log = (prog && prog.log) || [];
  for (let k = log.length - 1; k >= 0; k--) {
    const e = log[k];
    if (!e || e.song !== song.id || !(e.mode === 'notes' || e.mode === 'learn') || e.hands !== fin || e.ab || e.lg || e.thin) continue;
    const r = runStops(e, bs);
    if (!r) continue;
    for (let b = r.from + 1; b < r.to; b++) {
      const list = per.get(b) || [];
      if (list.length >= last) continue;
      const s = r.stops.find((x) => x.bar === b);
      list.push({ stop: !!s, ms: s ? s.ms : 0 });
      per.set(b, list);
    }
  }
  const out = [];
  for (const [bar, list] of per) {
    const st = list.filter((x) => x.stop);
    if (st.length >= need) out.push({ bar, stops: st.length, runs: list.length, ms: median(st.map((x) => x.ms)) });
  }
  return out.sort((a, b) => a.bar - b.bar);
}
