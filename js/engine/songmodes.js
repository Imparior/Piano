// Songs modes (redesign stage 2, 0.16.0): what the Songs screens show and how Performance and the delay calibration
// are judged. Pure: no DOM, no clock (callers pass times). The path itself (what to play next) is piece.js nextStep.
//
//   stripModel(song, prog)       the per-bar strip: pattern letter and level per hand, level per bar for both hands
//   rangeChips(song, prog, ...)   the four chips of one range: Learn n/2, Recall n/2, Rhythm tempo · passes/2, Performance
//   perfScore(T, o)              Performance result: right notes, on the beat, stops, pass
//   firstTry(prog, ...)          is a Performance run of this range the first try of the day
//   calibrate(taps, clicks, o)   tap calibration: the delay between the click you hear and the key the app gets

import { bars } from './song.js';
import { patterns, barStat, barStates, barRec, rangeRuns, rangeStreak, rhythmLadder, ladderRules, PIECE_RULES } from './piece.js';
import { rhythmScore } from './timing.js';
import { dayOf } from './session.js';
import { perfMeasures, perfFields } from './perform.js';

// Levels on the strip: 0 New, 1 Notes known, 2 From memory, 3 In rhythm.
export const STRIP_LEVELS = ['New', 'Notes known', 'From memory', 'In rhythm'];
const MODES = ['n', 'c', 'r', 'p'];
const letter = (h, i) => (i < 26 ? String.fromCharCode((h === 'R' ? 65 : 97) + i) : (h === 'R' ? 'P' : 'p') + (i + 1));
const streakOk = (s, n) => !!s && ((s.streak || 0) >= n || (typeof s.rec === 'string' && s.rec.includes('1'.repeat(n))));

// Level of one pattern of one hand: its bars played by that hand alone or with both hands, any mode.
function patternLevel(prog, songId, h, bs) {
  let clean = 0, runs = 0, memory = false, rhythm = false;
  for (const b of bs) for (const hh of [h, 'B']) for (const m of MODES) {
    const s = barStat(prog, songId, b, hh, m);
    if (!s) continue;
    runs += s.runs || 0;
    clean += s.clean || 0;
    if (m === 'c' && streakOk(s, PIECE_RULES.recallStreak)) memory = true;
    if (m === 'r' && (s.clean || 0) > 0) rhythm = true;
  }
  const known = clean >= PIECE_RULES.patternClean;
  return { lv: rhythm && known ? 3 : memory ? 2 : known ? 1 : 0, runs };
}

// { n (bars), fin, rows: { R, L: [{ p: letter or '', lv (-1 = no notes), rep (pattern repeats), cls }], B: [{ lv }] },
//   count: { R, L: { patterns, bars, known, memory, started } }, pat: { R, L } (piece.js patterns) }
export function stripModel(song, prog) {
  const bs = bars(song);
  const fin = song.notes.some((n) => n.h === 'R') && song.notes.some((n) => n.h === 'L') ? 'B' : song.notes.some((n) => n.h === 'R') ? 'R' : 'L';
  const out = { n: bs.length, fin, rows: { R: [], L: [], B: [] }, count: {}, pat: {} };
  for (const h of ['R', 'L']) {
    const P = patterns(song, h, bs);
    out.pat[h] = P;
    const lv = P.classes.map((c) => patternLevel(prog, song.id, h, c.bars));
    out.rows[h] = P.bar.map((ci) => (ci < 0 ? { p: '', lv: -1, rep: false, cls: -1 } : { p: letter(h, ci), lv: lv[ci].lv, rep: P.classes[ci].bars.length > 1, cls: ci }));
    out.count[h] = { patterns: P.classes.length, bars: P.bar.filter((x) => x >= 0).length, known: lv.filter((x) => x.lv >= 1).length, memory: lv.filter((x) => x.lv >= 2).length, started: lv.filter((x) => x.runs > 0).length };
  }
  const st = barStates(song, prog);
  out.rows.B = st.map((x) => ({ lv: x.state === 'rest' ? -1 : (x.state === 'recalled' || x.state === 'performed') ? (x.rhythm ? 3 : 2) : x.state === 'learned' ? 1 : 0, state: x.state }));
  return out;
}

// What one bar holds, for the bar sheet: per hand the pattern, the bars sharing it, its level; per mode the record
// the path goes by (piece.js barRec: runs of the piece's hands, or of the one hand that plays the bar, whichever was
// played last): { runs, clean, streak } or null.
export function barInfo(song, prog, b, model = stripModel(song, prog)) {
  const hands = {};
  for (const h of ['R', 'L']) {
    const r = model.rows[h][b];
    if (!r || r.lv < 0) continue;
    hands[h] = { p: r.p, lv: r.lv, bars: model.pat[h].classes[r.cls].bars.slice() };
  }
  const hh = hands.R && hands.L ? 'B' : hands.R ? 'R' : 'L';
  const modes = {}, rec = barRec(song, prog);
  for (const m of MODES) { const s = rec(b, m); modes[m] = s ? { runs: s.runs || 0, clean: s.clean || 0, streak: s.streak || 0 } : null; }
  return { bar: b, hands, both: hh, lvB: (model.rows.B[b] || { lv: -1 }).lv, modes };
}

// Chips of the range [from, to) with `hands`: Learn and Recall = clean runs in a row (max 2), Rhythm = its tempo ladder,
// Performance = passes in a row and whether it ever ran.
export function rangeChips(song, prog, from, to, hands) {
  const id = song.id;
  const cap = (n) => Math.min(2, n);
  const perf = rangeRuns(prog, id, from, to, 'p', hands);
  return {
    learn: cap(rangeStreak(prog, id, from, to, 'n', hands)),
    recall: cap(rangeStreak(prog, id, from, to, 'c', hands)),
    rhythm: rhythmLadder(prog, id, from, to, hands, ladderRules(song)),
    perf: { runs: perf.length, streak: cap(rangeStreak(prog, id, from, to, 'p', hands)) },
  };
}

// Performance is judged against the moving line like Rhythm, plus stops. A stop: one or more onsets in a row with no
// note played and no key at all, lasting at least stopBeats, and either two onsets or more, or the player came back late
// (or not at all). A single forgotten note while the rest goes on in time is a missed note, not a stop.
// Pass = no stops, at least `notes` of the notes right, at least `onBeat` of them on the beat.
export const PERF_PASS = { notes: 0.9, onBeat: 0.85, stopBeats: 1 };

// T: createTiming object (or { states, extra }); o: { beatMs, presses: [ms of every key pressed], end (ms), barOf(n), ped: [{ t, down }], offsetMs }
// -> { total, right, notes (0..1), onBeat, onBeatShare, missed, extra, stops: [{ bar, ms }], tempo, pace, pass, sc, m (perfMeasures), fields (perfFields) }
export function perfScore(T, o = {}) {
  const sc = rhythmScore(T, { beatMs: o.beatMs });
  const bm = o.beatMs || 500, near = 0.3 * bm;
  const st = T.states || [];
  const groups = [];
  for (const s of [...st].sort((a, b) => a.at - b.at)) {
    const g = groups[groups.length - 1];
    if (g && Math.abs(g.at - s.at) < 1) g.ss.push(s); else groups.push({ at: s.at, ss: [s] });
  }
  const played = (g) => g.ss.some((s) => s.press != null && s.j && s.j !== 'miss');
  const presses = (o.presses || []).slice().sort((a, b) => a - b);
  const stops = [];
  for (let i = 0; i < groups.length; i++) {
    if (played(groups[i])) continue;
    let j = i;
    while (j < groups.length && !played(groups[j])) j++;
    const start = groups[i].at;
    const back = j < groups.length ? Math.min(...groups[j].ss.filter((s) => s.press != null).map((s) => s.press)) : (o.end ?? start);
    const late = j >= groups.length || groups[j].ss.some((s) => s.j === 'late');
    const silent = !presses.some((t) => t > start - near && t < back - near / 2);
    if (silent && back - start >= PERF_PASS.stopBeats * bm && (j - i >= 2 || late)) {
      stops.push({ bar: o.barOf ? o.barOf(groups[i].ss[0].n) : 0, ms: Math.round(back - start) });
    }
    i = j - 1;
  }
  const total = sc.total, right = total - sc.missed;
  const notes = total ? Math.round((right / (total + sc.extra)) * 1000) / 1000 : 0;
  const onBeatShare = total ? Math.round((sc.onBeat / total) * 1000) / 1000 : 0;
  const pass = total > 0 && !stops.length && notes >= PERF_PASS.notes - 1e-9 && onBeatShare >= PERF_PASS.onBeat - 1e-9;
  // the separate Perform measures (perform.js): hands together, chord keys together, tempo stability, pedal-aware lengths.
  // They are reported, never part of `pass` (the pass rule above is unchanged).
  const m = perfMeasures(T, { beatMs: bm, ped: o.ped, offsetMs: o.offsetMs, barOf: o.barOf, stops });
  return { total, right, notes, onBeat: sc.onBeat, onBeatShare, missed: sc.missed, extra: sc.extra, stops, tempo: sc.tempo, pace: sc.pace, lengths: sc.lengths, pass, sc, m, fields: perfFields(m) };
}

// The first Performance try of the day of exactly this range and hands (an abandoned run without a mistake does not count).
export function firstTry(prog, songId, from, to, hands, now, tzMin = 0) {
  const today = dayOf(now, tzMin);
  return !rangeRuns(prog, songId, from, to, 'p', hands, true).some((r) => dayOf(r.t, tzMin) === today);
}

// Tap calibration: 8 clicks, a key with each. Every tap is matched to its nearest click (within half a beat); the delay
// is the median of tap - click. Too uneven when fewer than minTaps matched or the middle taps (without the two
// extremes) spread more than maxSpread ms. -> { ok, ms, spread, n }
export const CALIBRATION = { clicks: 8, beatMs: 600, minTaps: 6, maxSpread: 90 };
export function calibrate(taps, clicks, o = {}) {
  const c = { ...CALIBRATION, ...o };
  const d = [];
  for (const t of taps) {
    let best = null;
    for (const k of clicks) if (best === null || Math.abs(t - k) < Math.abs(t - best)) best = k;
    if (best !== null && Math.abs(t - best) < c.beatMs / 2) d.push(t - best);
  }
  d.sort((a, b) => a - b);
  if (d.length < c.minTaps) return { ok: false, ms: null, spread: null, n: d.length };
  const mid = d.length > 4 ? d.slice(1, -1) : d;
  const spread = Math.round(mid[mid.length - 1] - mid[0]);
  const ms = Math.round(d.length % 2 ? d[(d.length - 1) / 2] : (d[d.length / 2 - 1] + d[d.length / 2]) / 2);
  return { ok: spread <= c.maxSpread, ms, spread, n: d.length };
}
