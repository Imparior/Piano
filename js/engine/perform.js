// Perform measures (Learn / Perform plan, stage W1-B): the separate numbers of one Performance run. Pure: no DOM, no clock.
//
// Input is the createTiming object of the run (timing.js) after the line has passed the last note, plus the pedal (CC64)
// events of the run. Every time is on the run's judged clock: the app already shifts keys and pedal back by the calibrated
// MIDI / audio delay (P.lat) before they reach timing.js, so a constant delay never shows here. o.offsetMs re-judges with
// one more constant subtracted (as rhythmScore does). Hand sync and chord spread compare keys with each other, so no
// constant delay can change them at all.
//
// Tolerances grow with the beat (perfTol), so a slow tempo is not judged in milliseconds meant for a fast one:
//   onBeat   max(80 ms, 15 % of a beat)       a note inside it is on the beat (as timing.js; early / late outside)
//   sync     max(60 ms, 10 % of a beat)       right and left notes written together further apart = a coordination error
//   chordOk  50 ms                            chord keys of one hand within it are together; a natural roll, never an error
//   chordLoose max(90 ms, 12 % of a beat)     chord keys further apart = "chord not together" (counted, reported)
//   tempo    local pace of each bar within ±10 % of the run's own pace = steady; more = uneven
// Measures, each its own number (perfMeasures):
//   notes    right / missed / extra (as perfScore: right share = (total - missed) / (total + extra))
//   rhythm   on the beat, early, late, median deviation ms
//   tempo    pace (played / set, rhythmScore), stability (spread of the bar paces), drift (second half vs first half)
//   sync     hands together: pairs, median and worst offset (ms, + = right hand later), out-of-sync pairs and their bars
//   spread   chord keys together: chords, median and worst spread (ms), loose chords and their bars
//   lengths  long notes (1 beat or more) held: judged, short, and skipped because the pedal kept them sounding
//   stops    unplanned stops (perfScore's rule)
//   problem  problem events: written onsets with a missed note, a timing error, out-of-sync hands or a loose chord
// perfFields(m) gives the compact numbers stored on the attempt record (sync, spread, ...).

import { TIMING_DEFAULTS } from './timing.js';

export const PERF_TOL = { syncMin: 60, sync: 0.1, chordOk: 50, chordLooseMin: 90, chordLoose: 0.12, tempoTol: 0.1, minBarBeats: 1 };

// The tolerances of one beat length (ms).
export function perfTol(beatMs, o = {}) {
  const c = { ...TIMING_DEFAULTS, ...PERF_TOL, ...o };
  return {
    onBeat: Math.round(Math.max(c.okMinMs, c.ok * beatMs)),
    sync: Math.round(Math.max(c.syncMin, c.sync * beatMs)),
    chordOk: c.chordOk,
    chordLoose: Math.round(Math.max(c.chordLooseMin, c.chordLoose * beatMs)),
    tempo: c.tempoTol,
  };
}

const played = (s) => s.press != null && s.j && s.j !== 'miss';
const median = (xs) => {
  if (!xs.length) return null;
  const a = [...xs].sort((x, y) => x - y), k = a.length >> 1;
  return a.length % 2 ? a[k] : (a[k - 1] + a[k]) / 2;
};
const onsetKey = (t) => Math.round(t * 48);
const r1 = (x) => (x == null ? null : Math.round(x));

// Written onsets of the run: [{ t (beats), bar, R: [states], L: [states] }], sorted.
export function onsetGroups(states, barOf = (n) => n.bar ?? 0) {
  const by = new Map();
  for (const s of states) {
    const k = onsetKey(s.n.t);
    let g = by.get(k);
    if (!g) by.set(k, (g = { t: s.n.t, bar: barOf(s.n), R: [], L: [] }));
    (s.n.h === 'L' ? g.L : g.R).push(s);
  }
  return [...by.values()].sort((a, b) => a.t - b.t);
}

// Hands together: for each written onset with notes in both hands and at least one played in each, the offset between
// the first right-hand key and the first left-hand key. + = right hand later.
export function handSync(groups, beatMs, o = {}) {
  const tol = perfTol(beatMs, o).sync;
  const pairs = [];
  for (const g of groups) {
    const r = g.R.filter(played), l = g.L.filter(played);
    if (!r.length || !l.length) continue;
    const off = Math.min(...r.map((s) => s.press)) - Math.min(...l.map((s) => s.press));
    pairs.push({ t: g.t, bar: g.bar, ms: Math.round(off), out: Math.abs(off) > tol });
  }
  const abs = pairs.map((p) => Math.abs(p.ms));
  const out = pairs.filter((p) => p.out);
  return {
    pairs: pairs.length,
    medianMs: r1(median(abs)),
    worstMs: abs.length ? Math.max(...abs) : null,
    lead: pairs.length ? (median(pairs.map((p) => p.ms)) > 0 ? 'L' : median(pairs.map((p) => p.ms)) < 0 ? 'R' : null) : null,
    out: out.length,
    bars: [...new Set(out.map((p) => p.bar))],
    list: out,
    tol,
  };
}

// Chord keys together: for each written onset, per hand, with two or more notes played, the time from the first key to
// the last. Up to chordOk is normal. A chord is loose above chordLoose. Between the two it is counted as neither.
export function chordSpread(groups, beatMs, o = {}) {
  const T = perfTol(beatMs, o);
  const chords = [];
  for (const g of groups) for (const h of ['R', 'L']) {
    const p = g[h].filter(played);
    if (p.length < 2) continue;
    const ts = p.map((s) => s.press);
    const ms = Math.round(Math.max(...ts) - Math.min(...ts));
    chords.push({ t: g.t, bar: g.bar, h, n: p.length, ms, loose: ms > T.chordLoose });
  }
  const loose = chords.filter((c) => c.loose);
  return {
    chords: chords.length,
    medianMs: r1(median(chords.map((c) => c.ms))),
    worstMs: chords.length ? Math.max(...chords.map((c) => c.ms)) : null,
    together: chords.filter((c) => c.ms <= T.chordOk).length,
    loose: loose.length,
    bars: [...new Set(loose.map((c) => c.bar))],
    list: loose,
    ok: T.chordOk,
    tol: T.chordLoose,
  };
}

// Is the pedal down at any moment in [a, b]? ped: [{ t, down }] in time order (the run's clock).
export function pedalDownIn(ped, a, b) {
  let atA = false;
  for (const e of ped || []) {
    if (e.t <= a) atA = e.down; // state when the span starts
    else if (e.t <= b && e.down) return true; // pressed inside the span
  }
  return atA;
}

// Long notes held. Only notes of minBeats (1 beat) or longer that were played and released. A note let go early while the
// pedal was down at any moment between the release and its written end still sounds: its length cannot be told from
// the keys, so it is skipped (not short, not right). Without pedal: short = released before `hold` (60 %) of its length.
export function noteLengths(states, beatMs, ped = [], o = {}) {
  const c = { ...TIMING_DEFAULTS, ...o };
  let total = 0, judged = 0, short = 0, skipped = 0;
  const bars = [];
  for (const s of states) {
    if (!played(s) || s.n.d < c.minBeats - 1e-6) continue;
    total++;
    if (s.rel == null) { judged++; continue; } // still held when the run ended: long enough
    const need = c.hold * s.n.d * beatMs;
    if (s.rel - s.press >= need) { judged++; continue; }
    if (pedalDownIn(ped, s.rel, s.press + s.n.d * beatMs)) { skipped++; continue; }
    judged++; short++; bars.push(s.n.bar ?? null);
  }
  return { total, judged, short, skipped, bars: [...new Set(bars.filter((b) => b !== null))] };
}

// least squares slope over [[x, y]]
function fit(pts) {
  const n = pts.length;
  const mx = pts.reduce((a, p) => a + p[0], 0) / n, my = pts.reduce((a, p) => a + p[1], 0) / n;
  let sxy = 0, sxx = 0;
  for (const [x, y] of pts) { sxy += (x - mx) * (y - my); sxx += (x - mx) * (x - mx); }
  return sxx ? { slope: sxy / sxx, icpt: my - (sxy / sxx) * mx } : null;
}

// Tempo stability from the played onsets (first key of each written onset; o.presses = every key pressed, see below). The run's own pace is fitted over all of
// them; each bar with onsets spanning at least minBarBeats gets its own pace. stability = (highest - lowest bar pace) /
// run pace, from the 10th to the 90th percentile when there are 5 bars or more (one odd bar does not decide).
// drift = pace of the second half / pace of the first half - 1 (+ = sped up). jitterMs = median distance of an onset
// from the straight line of the run's pace. Steady when stability <= tempoTol.
export function tempoStability(groups, beatMs, o = {}) {
  const T = perfTol(beatMs, o);
  const c = { ...PERF_TOL, ...o };
  let pts = [];
  for (const g of groups) {
    const p = [...g.R, ...g.L].filter(played);
    if (p.length) pts.push({ t: g.t, bar: g.bar, ms: Math.min(...p.map((s) => s.press)) });
  }
  // As rhythmScore: when the keys (keys of one chord = one) are exactly as many as the written onsets, pair them in order.
  // This stays right when he drifts so far from the line that timing.js judged the notes missed or extra.
  if (o.presses && o.presses.length && groups.length >= 2) {
    let gap = Infinity;
    for (let i = 1; i < groups.length; i++) gap = Math.min(gap, groups[i].t - groups[i - 1].t);
    const chord = Math.min(120, 0.25 * gap * beatMs);
    const keys = [];
    for (const t of [...o.presses].sort((a, b) => a - b)) if (!keys.length || t - keys[keys.length - 1].last > chord) keys.push({ ms: t, last: t }); else keys[keys.length - 1].last = t;
    if (keys.length === groups.length) pts = groups.map((g, i) => ({ t: g.t, bar: g.bar, ms: keys[i].ms }));
  }
  const none = { pace: null, stability: null, drift: null, jitterMs: null, bars: [], steady: null, tol: T.tempo };
  if (pts.length < 3 || pts[pts.length - 1].t - pts[0].t < 2) return none;
  const all = fit(pts.map((p) => [p.t, p.ms]));
  if (!all || all.slope <= 0) return none;
  const pace = beatMs / all.slope;
  const jitterMs = r1(median(pts.map((p) => Math.abs(p.ms - (all.icpt + all.slope * p.t)))));
  const byBar = new Map();
  for (const p of pts) (byBar.get(p.bar) || byBar.set(p.bar, []).get(p.bar)).push(p);
  const bars = [];
  for (const [bar, ps] of byBar) {
    if (ps.length < 2 || ps[ps.length - 1].t - ps[0].t < c.minBarBeats - 1e-6) continue;
    const f = fit(ps.map((p) => [p.t, p.ms]));
    if (f && f.slope > 0) bars.push({ bar, pace: Math.round((beatMs / f.slope) * 100) / 100 });
  }
  let stability = null;
  if (bars.length >= 2) {
    const ps = bars.map((b) => b.pace / pace).sort((a, b) => a - b);
    const lo = ps.length >= 5 ? ps[Math.floor(0.1 * (ps.length - 1))] : ps[0];
    const hi = ps.length >= 5 ? ps[Math.ceil(0.9 * (ps.length - 1))] : ps[ps.length - 1];
    stability = Math.round((hi - lo) * 100) / 100;
  }
  let drift = null;
  const mid = (pts[0].t + pts[pts.length - 1].t) / 2;
  const a = pts.filter((p) => p.t <= mid), b = pts.filter((p) => p.t >= mid);
  if (a.length >= 2 && b.length >= 2) {
    const fa = fit(a.map((p) => [p.t, p.ms])), fb = fit(b.map((p) => [p.t, p.ms]));
    if (fa && fb && fa.slope > 0 && fb.slope > 0) drift = Math.round((fa.slope / fb.slope - 1) * 100) / 100;
  }
  return { pace: Math.round(pace * 100) / 100, stability, drift, jitterMs, bars, steady: stability === null ? null : stability <= T.tempo + 1e-9, tol: T.tempo };
}

// Rhythm accuracy of the played notes: on the beat, early, late, median |deviation| (ms), with o.offsetMs subtracted.
export function rhythmAccuracy(states, beatMs, o = {}) {
  const tol = perfTol(beatMs, o).onBeat, off = o.offsetMs || 0;
  let on = 0, early = 0, late = 0, n = 0;
  const dev = [];
  for (const s of states) {
    if (!played(s)) continue;
    n++;
    const d = (s.d || 0) - off;
    dev.push(Math.abs(d));
    if (Math.abs(d) <= tol) on++; else if (d < 0) early++; else late++;
  }
  return { played: n, onBeat: on, early, late, share: n ? Math.round((on / n) * 1000) / 1000 : null, medianMs: r1(median(dev)), tol };
}

// All measures of one Performance run.
// T: createTiming object (or { states, extra, presses }); o: { beatMs, ped: [{ t, down }], offsetMs, barOf(n), stops (from perfScore),
//   presses (every key pressed, ms; default T.presses) }
export function perfMeasures(T, o = {}) {
  const beatMs = o.beatMs || 500;
  const barOf = o.barOf || ((n) => n.bar ?? 0);
  const st = (T.states || []).map((s) => ({ ...s, n: { ...s.n, bar: barOf(s.n) } }));
  const groups = onsetGroups(st, (n) => n.bar);
  const total = st.length, missed = st.filter((s) => !played(s)).length, extra = T.extra || 0;
  const rhythm = rhythmAccuracy(st, beatMs, o);
  const sync = handSync(groups, beatMs, o);
  const spread = chordSpread(groups, beatMs, o);
  const lengths = noteLengths(st, beatMs, o.ped, o);
  const tempo = tempoStability(groups, beatMs, { ...o, presses: o.presses || T.presses });
  // problem events: written onsets where something went wrong (one event = one onset, however many keys were wrong)
  const syncAt = new Set(sync.list.map((p) => onsetKey(p.t)));
  const looseAt = new Set(spread.list.map((c) => onsetKey(c.t)));
  const off = o.offsetMs || 0;
  const problems = [];
  for (const g of groups) {
    const ss = [...g.R, ...g.L];
    const why = [];
    if (ss.some((s) => !played(s))) why.push('missed');
    if (ss.some((s) => played(s) && Math.abs((s.d || 0) - off) > rhythm.tol)) why.push('timing');
    if (syncAt.has(onsetKey(g.t))) why.push('hands');
    if (looseAt.has(onsetKey(g.t))) why.push('chord');
    if (why.length) problems.push({ t: g.t, bar: g.bar, why });
  }
  return {
    notes: { total, right: total - missed, missed, extra, share: total ? Math.round(((total - missed) / (total + extra)) * 1000) / 1000 : 0 },
    rhythm,
    tempo,
    sync,
    spread,
    lengths,
    stops: o.stops || [],
    problem: { events: problems.length, of: groups.length, list: problems },
    tol: perfTol(beatMs, o),
  };
}

// Compact numbers for the attempt record (plan: sync, spread = medians in ms) and the export.
export function perfFields(m) {
  return {
    sync: m.sync.medianMs,
    syncOut: m.sync.out,
    spread: m.spread.medianMs,
    loose: m.spread.loose,
    rhyMs: m.rhythm.medianMs,
    early: m.rhythm.early,
    late: m.rhythm.late,
    stab: m.tempo.stability,
    drift: m.tempo.drift,
    lenShort: m.lengths.short,
    lenSkip: m.lengths.skipped,
    prob: m.problem.events,
  };
}
