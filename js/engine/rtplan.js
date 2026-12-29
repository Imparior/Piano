// Rhythm blocks of Guided Practice (Rhythm Trainer plan 2026-12-18, stage W3-F, Viktor's brief section 8). Pure: no DOM, no clock.
//
// A Rhythm block puts the Rhythm Trainer into a sitting for a fragment he has MEMORIZED (never new notes and a new rhythm at
// once: a fragment not yet memorized has its own Rhythm step inside New material / Go on). It is offered when his own judged
// Rhythm runs on these bars are weak ("notes known, rhythm bad"), and not when the weak spots are the moves between bars
// (then the sitting gets a Transition block instead, which is the seam ladder of guide.js).
//
//   rtMinutes(sitMin)                            1-5 minutes for a sitting of 5-60 (null = no limit: 3)
//   rhythmRuns(log, song, from, to, o)           his judged Rhythm runs on these bars, oldest first: [{ t, onTime, hit, stops, bpm, ev }]
//   rhythmNeed(log, song, from, to, bs, o)       { state: 'none' | 'ok' | 'weak' | 'moves', runs, onTime, weak, moves: { bar, n, of } | null, why }
//   rtKey(song, from, to, hands)                 the key of data.rt (the trainer's counters), as rtrainer.js rtKeyOf
//   rtBlockSteps(d, o)                           the steps of the block from the trainer's counters d = data.rt[key]: Listen (when
//                                                the bars were never heard), Tap (until 2 clean), Guided (2 clean at his tempo)
//
// The runs read are the ones the Rhythm run logs (run field rt.j: on / pl (onsets on time of played), hit and st (hitches and
// stops: [bar, beat, ms])), mode 'rhythm', not a broken-off run, not a beat window.

import { judgeRun } from './rjudge.js';
import { bars as barsOf, sliceNotes } from './song.js';

export const RTP = {
  look: 4, days: 30, minRuns: 2, // the newest 4 judged runs of the last 30 days; 2 are needed to say anything
  onTime: 0.8, hit: 2, stops: 2, // a run is lost under 80 % on time, or with 2+ hitches, or 2+ stops
  weakOf: 3, weakNeed: 2, // 2 lost runs among the last 3: weak
  moveShare: 0.6, moveMin: 2, // 60 %+ of the hitches and stops at the first beat of a bar (2+ of them): the moves, not the rhythm
  minutes: [[5, 1], [10, 2], [15, 2], [20, 3], [30, 4], [45, 5], [60, 5]], free: 3,
  listen: 1, tap: 2, guided: 2, // Listen once; Tap 2 clean; Guided 2 clean
};

// Minutes of a Rhythm block for a sitting of this length (5, 10, 20, 30, 60: 1, 2, 3, 4, 5; no limit: 3).
export function rtMinutes(sit) {
  if (sit == null) return RTP.free;
  for (const [m, v] of RTP.minutes) if (sit <= m) return v;
  return RTP.minutes[RTP.minutes.length - 1][1];
}

const rangeOf = (r) => { const m = /^(\d+)-(\d+)$/.exec(r || ''); return m ? [+m[1], +m[2]] : null; };

// His judged Rhythm runs (the app's judge, a click on) over these bars, oldest first.
export function rhythmRuns(log, song, from, to, o = {}) {
  const out = [];
  const now = o.now || 0;
  for (const e of log || []) {
    if (!e || e.song !== song.id || e.mode !== 'rhythm' || e.ab || e.win) continue;
    if (now && e.t && now - e.t > RTP.days * 864e5) continue;
    const r = rangeOf(e.range);
    if (!r || r[0] >= to || r[1] <= from) continue;
    const j = e.rt && e.rt.j ? e.rt.j : oldJudge(e, song, r);
    if (!j || !(j.pl > 0)) continue;
    out.push({ t: e.t || 0, onTime: j.on / j.pl, hit: Array.isArray(j.hit) ? j.hit : [], stops: Array.isArray(j.st) ? j.st : [], bpm: e.bpm || null, own: !!j.own });
  }
  out.sort((a, b) => a.t - b.t);
  return out.slice(-RTP.look);
}

// 0.70.0 (stage G P1 5): a Rhythm run from before 0.65.0 has no rt.j; it is judged once from its own keys with today's judge
// (the click's grid, as the run's line had it), so his old runs count and Guided Practice can pick the rhythm. Cached per row.
const OLD = new WeakMap();
let BARS = { song: null, bs: null };
function oldJudge(e, song, r) {
  if (OLD.has(e)) return OLD.get(e);
  let j = null;
  try {
    if (Array.isArray(e.keys) && e.keys.length && e.bpm > 0 && song.notes) {
      if (BARS.song !== song) BARS = { song, bs: barsOf(song) };
      const bs = BARS.bs;
      if (bs[r[0]]) {
        const J = judgeRun({ notes: sliceNotes(song, r[0], r[1], e.hands || 'B', bs), keys: e.keys.map((k) => ({ t: k[0], m: k[1], hold: k[3] })), beatMs: 60000 / e.bpm, t0: 0, fromBeat: bs[r[0]].t, clock: e.metro !== false, bars: bs });
        const N = J.numbers;
        if (N) j = { on: N.rhy.on, pl: N.rhy.played, own: N.rhy.own ? 1 : 0, hit: J.hitches.map((h) => [h.bar, h.beat, h.ms]), st: J.stops.map((x) => [x.bar, x.beat, x.ms]), old: 1 };
      }
    }
  } catch (_) { j = null; }
  OLD.set(e, j);
  return j;
}

const lost = (r) => r.onTime < RTP.onTime || r.hit.length >= RTP.hit || r.stops.length >= RTP.stops;

// What his judged runs on these bars say. bs: the bar list (song.js bars) for "at the first beat of a bar".
export function rhythmNeed(log, song, from, to, bs, o = {}) {
  const runs = rhythmRuns(log, song, from, to, o);
  const n = runs.length;
  if (n < RTP.minRuns) return { state: 'none', runs: n, onTime: null, weak: 0, moves: null, why: '' };
  const last = runs.slice(-RTP.weakOf);
  const bad = last.filter(lost);
  const onTime = Math.round((last.reduce((a, r) => a + r.onTime, 0) / last.length) * 100) / 100;
  if (bad.length < Math.min(RTP.weakNeed, last.length)) return { state: 'ok', runs: n, onTime, weak: bad.length, moves: null, why: '' };
  // where the trouble is: the hitches and stops of the lost runs, at the first beat of a bar (a move) or inside one
  const ev = bad.flatMap((r) => [...r.hit, ...r.stops]).filter((x) => Array.isArray(x) && x[0] != null);
  const atStart = (x) => !!bs && !!bs[x[0]] && x[1] - bs[x[0]].t < 1 - 1e-6;
  const mv = ev.filter(atStart);
  const byBar = new Map();
  for (const x of mv) byBar.set(x[0], (byBar.get(x[0]) || 0) + 1);
  const top = [...byBar.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  const moves = mv.length >= RTP.moveMin && mv.length >= RTP.moveShare * ev.length && top ? { bar: top[0], n: top[1], of: ev.length } : null;
  const pct = Math.round(onTime * 100);
  return {
    state: moves ? 'moves' : 'weak', runs: n, onTime, weak: bad.length, moves,
    why: moves ? `the click loses you going into bar ${top[0] + 1}` : `${bad.length} of your last ${last.length} tries with the click were off the beat (${pct} % on time)`,
  };
}

// The key of the trainer's counters (data.rt): piece (left-hand patterns share it), bars, hands. As rtrainer.js rtKeyOf.
export const rtKey = (song, from, to, hands) => `${song.base || song.id}:${from}-${to}:${hands}`;

// The steps of a Rhythm block. d = { l (Listen runs), t (Tap runs), tok (clean Tap runs) } of this range, or null. Listen is
// left out once the bars were heard, Tap once it was clean twice (the stages are never forced again and again).
export function rtBlockSteps(d, o = {}) {
  const c = d || {};
  const out = [];
  if (!(c.l >= 1)) out.push({ id: 'rtlisten', rt: 'listen', need: RTP.listen });
  const tok = c.tok || 0;
  if (tok < RTP.tap) out.push({ id: 'rttap', rt: 'tap', need: Math.max(1, RTP.tap - tok) });
  out.push({ id: 'rtguided', rt: 'guided', need: o.guided || RTP.guided });
  return out;
}

// ---------- data.rt / data.rtap on Restore and sync (0.69.0) ----------
// data.rt[key] = { l (Listen runs), s (See), t (Tap runs), tok (clean Tap runs), last } per piece:bars:hands; data.rtap = the last 60
// Tap runs { at, song, from, to, hands, mode, bpm, n, on, miss, extra, ms, hitches, pass }. A restore or a pull from another device
// keeps the higher counter of each key and the Tap runs of both (until 0.69.0 the local copy won and the other one was dropped).
const isO = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const BADK = new Set(['__proto__', 'constructor', 'prototype']);
export function mergeRt(a, b) {
  if (!isO(a)) return isO(b) ? b : null;
  if (!isO(b)) return a;
  const out = { ...a };
  for (const [k, y] of Object.entries(b)) {
    if (BADK.has(k) || !isO(y)) continue;
    const x = out[k];
    if (!isO(x)) { out[k] = y; continue; }
    const m = { ...x };
    for (const f of ['l', 's', 't', 'tok', 'last']) if (Number.isFinite(y[f]) || Number.isFinite(x[f])) m[f] = Math.max(Number.isFinite(x[f]) ? x[f] : 0, Number.isFinite(y[f]) ? y[f] : 0);
    out[k] = m;
  }
  return out;
}
export function mergeRtap(a, b) {
  const A = Array.isArray(a) ? a : null, B = Array.isArray(b) ? b : null;
  if (!A) return B;
  if (!B) return A;
  const key = (x) => [x.at, x.song, x.from, x.to, x.hands].join('|');
  const seen = new Set(A.filter((x) => isO(x)).map(key));
  const add = B.filter((x) => isO(x) && Number.isFinite(x.at) && !seen.has(key(x)));
  return [...A, ...add].sort((p, q) => (p.at || 0) - (q.at || 0)).slice(-60);
}
