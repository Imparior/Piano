// A timed run without a click is read at the player's own pace (0.74.0, big check F6, claims z26). Pure: no DOM, no clock.
//
// The judge (rjudge.js) already reads such a run at his own tempo, but the key rows and the wrong-key list came from
// timing.js, which holds every note to the set tempo: 23 right keys at 92 bpm against 84 set gave "9 wrong keys". Here the
// rows, the note marks and the Perform measures are built from the judge's own matching, so all of them say the same.
//   ownTiming(J, o)        a timing object (timing.js shape) with the judge's verdicts, and the new [beat, ok] of each key
//   atOwnPace(e, song)     an old logged run judged again when it is read; the stored row stays as it was
import { createTiming } from './timing.js';
import { judgeRun } from './rjudge.js';
import { perfScore } from './songmodes.js';
import { bars as barsOf, sliceNotes, winNotes } from './song.js';
import { parseRange, songHash } from './attempts.js';

const EPS = 1e-6;
const VERDICT = (v, r) => (v === 'ok' || v === 'early' || v === 'late' ? v : r < 0 ? 'early' : 'late'); // a hitch or a stop is early or late

// J: judgeRun's result for notes (the run's notes, the same objects the screen draws) and keys [{ t (ms), m, hold, i }].
// cut: a run that was broken off: notes after the last one he reached are not judged.
export function ownTiming(J, { notes, keys, t0 = 0, fromBeat = 0, cut = false }) {
  const bm = J.numbers ? J.numbers.beatMs : 0;
  const T = createTiming({ notes, beatMs: bm, t0, fromBeat });
  const rows = new Map((keys || []).map((k) => [k.i, [null, 0]]));
  const byBeat = new Map();
  for (const s of T.states) { const k = Math.round(s.n.t * 48); if (!byBeat.has(k)) byBeat.set(k, []); byBeat.get(k).push(s); }
  // where each written onset falls at his pace: where he played it less what the judge found it off by; in between by beats
  const O = J.onsets.map((o) => ({ ...o, exp: o.at == null ? null : t0 + o.at - (o.r || 0) }));
  const played = O.map((o, i) => (o.exp == null ? -1 : i)).filter((i) => i >= 0);
  const last = played.length ? played[played.length - 1] : -1;
  const expOf = (i) => {
    if (O[i].exp != null) return O[i].exp;
    const a = [...played].reverse().find((k) => k < i), z = played.find((k) => k > i);
    if (a != null && z != null) return O[a].exp + ((O[z].exp - O[a].exp) * (O[i].t - O[a].t)) / (O[z].t - O[a].t);
    const n = a ?? z;
    return n == null ? t0 + (O[i].t - fromBeat) * bm : O[n].exp + (O[i].t - O[n].t) * bm;
  };
  const presses = [];
  O.forEach((o, i) => {
    const ss = byBeat.get(Math.round(o.t * 48)) || [];
    const exp = expOf(i);
    for (const s of ss) {
      s.at = exp;
      if (cut && i > last) continue;
      const hit = o.hits && o.hits[s.n.m];
      if (!hit) { s.j = 'miss'; continue; }
      s.press = hit.t;
      s.j = VERDICT(o.v, o.r);
      s.d = Math.round(o.v === 'ok' ? o.r || 0 : hit.t - exp);
      if (hit.hold != null) { s.rel = hit.t + hit.hold; s.short = s.n.d >= 1 - EPS && hit.hold < 0.6 * s.n.d * bm; }
      rows.set(hit.i, [s.n.t, 1]);
    }
    if (o.at == null || !ss.length) return;
    for (const k of o.dups || []) rows.set(k.i, [ss[0].n.t, 1]); // the same right key again: not a wrong key
  });
  for (const k of J.afterKeys || []) rows.set(k.i, [null, 2]); // keys after the piece's end are not part of the run
  for (const k of keys || []) if (rows.get(k.i)[1] !== 2) presses.push(k.t);
  T.load(presses, [...rows.values()].filter((r) => r[1] === 0).length);
  const reached = last >= 0 ? O[last].t : -Infinity;
  const issues = cut ? J.issues.filter((x) => notes[x.k] && notes[x.k].t <= reached + EPS) : J.issues;
  return { T, rows, issues, bm, reached };
}

// The run had no click. Since 0.65.0 the judge's clock is stored; before that only Performance could run without a click,
// with the Metronome switch off, no piano click, and not under 60 bpm (there the click stayed on).
export function noClickRun(e) {
  if (!e || (e.mode !== 'rhythm' && e.mode !== 'perf')) return false;
  if (e.rt && e.rt.j) return e.rt.j.clk === 0;
  return e.mode === 'perf' && e.metro === false && !e.pm && e.bpm >= 60;
}

const MEMO = new WeakMap();
// A logged run as today's judge reads it at his own pace (new runs carry own: 1 and are already like that). The result is a
// copy; runs with a click, thinned rows and other arrangements come back as they are.
export function atOwnPace(e, song) {
  if (!noClickRun(e) || e.own || e.end === 'unjudged' || !song || !Array.isArray(song.notes) || !Array.isArray(e.keys) || !e.keys.length) return e;
  const m = MEMO.get(e);
  if (m && m.keys === e.keys && m.song === song) return m.run;
  let run = e;
  try { run = reread(e, song) || e; } catch (_) { run = e; } // a row the judge cannot read stays as stored
  MEMO.set(e, { keys: e.keys, song, run });
  return run;
}

function reread(e, song) {
  const r = parseRange(e.range), bs = barsOf(song);
  if (!r || !bs[r[0]] || !(e.bpm > 0) || (e.arr && e.arr !== songHash(song))) return null;
  const notes = winNotes(sliceNotes(song, r[0], r[1], e.hands || 'B', bs), e.win);
  if (!notes.length) return null;
  const fromBeat = e.win ? e.win[0] : bs[r[0]].t, cut = !!e.ab;
  const keys = e.keys.map((k, i) => ({ t: k[0], m: k[1], hold: k[3], i })).filter((k) => e.keys[k.i][5] !== 2);
  const J = judgeRun({ notes, keys, beatMs: 60000 / e.bpm, t0: 0, fromBeat, clock: false, bars: bs });
  if (!J.numbers) return null;
  const own = ownTiming(J, { notes, keys, t0: 0, fromBeat, cut });
  const rows = e.keys.map((k, i) => (own.rows.has(i) ? [k[0], k[1], k[2], k[3], ...own.rows.get(i)] : k));
  const x = own.T.extra, barOf = (n) => { let b = 0; while (b + 1 < bs.length && bs[b + 1].t <= n.t + EPS) b++; return b; };
  const out = { ...e, keys: rows, rhythm: own.issues, errs: own.issues.length + x, extra: x, dev: own.T.states.map((s) => (s.j && s.j !== 'miss' ? s.d : null)), own: 1 };
  if (cut) return out;
  const last = keys.length ? keys[keys.length - 1].t : 0;
  const ps = perfScore(own.T, { beatMs: own.bm, presses: own.T.presses, end: last, barOf, ped: (e.ped || []).map((p) => ({ t: p[0], down: !!p[1] })) });
  const N = J.numbers, nt = N.notes;
  out.pf = ps.fields;
  if (typeof e.pass === 'boolean') out.pass = e.mode === 'perf' ? J.passPerf : J.passRhythm;
  if (e.sc) out.sc = { ...e.sc, on: N.rhy.on, total: N.rhy.total, missed: nt ? nt.missed + nt.wrong : 0, extra: nt ? nt.extra : J.extra.length, long: N.hold.judged, short: N.hold.short, pace: N.pace ?? e.sc.pace, u: 'onset' };
  if (e.stops != null) out.stops = J.stops.length;
  if (e.notes != null && nt) out.notes = nt.share;
  return out;
}

// Wrong and missed keys per bar of a Perform / Rhythm run (raw log entry). Timing issues (early, late, short, lost) are left
// out, and so is a key played off its time: an extra key (no expected note) whose pitch is written in that bar or a bar
// next to it, and a 'miss' whose pitch was played as such an extra key there (his 2026-12-17 Perform runs of bars 1-8: 20
// of 43 keys outside the time window, every one the right pitch). What is left is a wrong or missing key. Cached per entry.
const PE = new WeakMap();
export function pitchErrs(e, bs, song) {
  if (PE.has(e)) return PE.get(e);
  const run = atOwnPace(e, song); // without a click the stored rows were held to the set tempo (0.74.0)
  const out = {};
  const from = Number(String(e.range || '').split('-')[0]);
  const hands = e.hands === 'R' || e.hands === 'L' ? e.hands : null;
  const barOf = (beat) => { let bi = -1; for (let j = 0; j < bs.length; j++) if (bs[j].t <= beat + EPS) bi = j; else break; return bi; };
  const written = new Map(); // bar -> Set of pitches
  for (const n of (song && song.notes) || []) {
    if (hands && n.h !== hands) continue;
    const bi = barOf(n.t);
    if (!written.has(bi)) written.set(bi, new Set());
    written.get(bi).add(n.m);
  }
  const near = (bi, m) => [bi - 1, bi, bi + 1].some((x) => written.has(x) && written.get(x).has(m));
  const offTime = new Map(); // bar -> [pitch] of right-pitch keys played off their time
  const beatMs = e.bpm ? 60000 / e.bpm : 0;
  if (beatMs && Number.isInteger(from) && bs[from]) {
    for (const k of run.keys || []) {
      if (!(k && k[5] === 0 && k[4] == null)) continue;
      const bi = barOf(bs[from].t + k[0] / beatMs);
      if (bi < 0) continue;
      if (!song || !near(bi, k[1])) out[bi] = (out[bi] || 0) + 1;
      else { if (!offTime.has(bi)) offTime.set(bi, []); offTime.get(bi).push(k[1]); }
    }
  }
  for (const i of run.rhythm || []) {
    if (!(i && i.what === 'miss' && i.bar != null)) continue;
    let hit = false;
    for (const x of [i.bar, i.bar - 1, i.bar + 1]) {
      const l = offTime.get(x), j = l ? l.indexOf(i.m) : -1;
      if (j >= 0) { l.splice(j, 1); hit = true; break; }
    }
    if (!hit) out[i.bar] = (out[i.bar] || 0) + 1;
  }
  PE.set(e, out);
  return out;
}
