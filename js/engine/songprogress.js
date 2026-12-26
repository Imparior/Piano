// Song practice progress: per song, per bar range ("phrase"), per hand mode, and per bar. Pure except load/save (take a Storage).
// prog = { v: 2, songs: { [songId]: { last, ranges: { ['from-to']: R }, bars: { [bar]: { R|L|B: { n|r: B } } } } }, log, mig? }
//   R = { last, modes: { R|L|B: M } }
//   M = { runs, clean, streak, best, errs, avgMs, bestTempo, last, missed: { [midi]: n }, v, n, r, old, ab, lg } (ladder fields: see stage())
//     runs: finished runs; clean: runs with no wrong key; streak: clean runs in a row; best: longest streak
//     ab: abandoned runs with an error (schema 2): each one is a failed attempt and resets the streaks
//     errs: wrong keys over all runs; avgMs: mean time per run
//     bestTempo: the SET tempo % (slider) of a clean run in any mode; in Notes the real speed is free, so this is not an
//       achieved tempo. The achieved tempo is r.bestTempo (Rhythm runs only).
//     lg: 1 = counters from before schema 2 (abandoned runs did not reset streaks; bestTempo includes Notes runs)
//     missed: expected keys at the steps where a wrong key was played (where it goes wrong)
//     0.23.0, facts the path needs after the log has dropped the runs (the log keeps MAX_RUNS):
//       n.cl  clean runs made in the Learn mode (0.17.0 or later; runs of the old Notes screen are not in it)
//       r.pt  { [tempo %]: Rhythm passes at that set tempo } (the tempo ladder of piece.js)
//       p.h   [[t, 1 pass | 0]] every Performance run of the whole piece (the learned check of piece.js)
//   B = per-bar summary (schema 2), mode n = Notes (Learn), r = Rhythm, later c = Recall, p = Performance:
//     { runs, clean, errs, streak, last, rec, lg } over every finished run and every abandoned run with an error that reached the bar.
//     rec = the last 6 results of the bar, newest last, '1' clean / '0' with a mistake (e.g. "1101").
//     lg (mode n only, 0.23.0) = how many of `runs` were made on the old Notes screen, before the Learn mode (0.17.0):
//       they stay counted and shown, but piece.js does not open Recall on them. The newest runs are the new ones.
//     Kept outside the raw log, so they survive its trimming and thinning. Built from prog.log on migration from v1.
// prog.up = 1 once upgradeProgress went over data stored before 0.23.0 (legacy marks, n.cl, r.pt, p.h from the log).
// prog.log = newest MAX_RUNS runs, raw, for later analysis (dynamics, timing); lg: 1 = a run of the old Notes screen:
//   { t, song, range, hands, mode 'notes'|'rhythm', hide (hints hidden), metro (metronome on), loop (a bar looped after a mistake),
//     tempo, bpm, errs, rhythm: [issue], dev, ms, keys: [[ms, midi, velocity 1-127, holdMs, stepBeat, result]], off?, thin? }
//   off: 1 = played during a lesson but not the lesson block's song, bars, hands or mode: not counted in the block result.
//   thin: 1 = keys (and dev) dropped to keep storage under SONG_BUDGET; the summaries above are never thinned.
//   Rhythm mode: rhythm = [{ bar, m, h, what 'early'|'late'|'miss'|'short'|'early+short'|'late+short', ms off the beat }],
//     dev = ms off the beat for every expected note in order (null = missed), errs = issues + extra keys, extra = extra keys.
//   Runs before 0.5.0 (no mode field): wait mode with the old hold check, rhythm = [{type 'hold'|'early', m, beat, ms, need}].
//   Runs of 0.4.0 (2026-12-08) have no hide / metro flags: their false values mean unknown, not "hints shown".
//   An abandoned run (restarted, stopped or left before the end) has ab: 1, bar = 0-based bar where it stopped,
//     step / steps = how far it got, errs = mistakes so far (Rhythm: judged notes so far + extra keys). With an error it is a
//     failed attempt (streaks reset, M.ab + 1, per-bar summaries); without an error it changes nothing.
//   ms from the first key of the run; holdMs = how long the key was held (null if still down at the end);
//   stepBeat = beat position (quarter = 1) of the step that was expected; result 1 right, 0 wrong, 2 ignored (held over),
//   3 echo (0.38.0: the chord just accepted struck again (2+ keys); no error, matcher ECHO_MS).
// Schema 3 attempt fields (0.38.0, attempts.js attemptFields; added when the caller passes ctx = { song }, older runs have
//   none and are read the same way): id, kind learn|perform|legacy, shown 1|0, arr (arrangement hash), end done|stopped|
//   restarted|left|switched (0.43.0: why a run was broken off, from the app; older stops read 'stopped'), src free|lesson|check|teach, gapH (hours since the last attempt on these bars and hands), cold (1-3 in
//   the cold set), pace (real pace / original tempo), ev (problem events [beat, wrong, retries, hesMs, classes]), es (totals).
// Thresholds are settings, not constants: { solidStreak } (default 3 clean runs in a row).

import { attemptFields, attemptId, attemptKind, attemptShown, gapInfo, readAttempt, eventFields } from './attempts.js';
import { flowField } from './flowstats.js';

export const SONG_KEY = 'piano.songs.v1';
export const DEFAULT_THRESHOLDS = { solidStreak: 3 };
export const rangeKey = (from, to) => from + '-' + to;

export const SONG_BAK = 'piano.songs.v1.bak1'; // the raw v1 string, copied once before the migration to schema 2
export const SONG_UNREAD = 'piano.songs.v1.unread'; // a stored string this version cannot read, copied before anything overwrites it
export const PROG_V = 2;
export const PROG_UP = 3; // upgradeProgress pass (prog.up): 1 legacy marks (0.23.0), 2 old Shchedryk retired (0.29.0), 3 old Nuvole Bianche retired (0.63.0)
export const MAX_RUNS = 2000;
export const SONG_BUDGET = 1200000; // characters of the saved progress; past it the oldest runs lose their raw keys
// The Learn mode went live with 0.17.0 (2026-12-10 8:12 PM Florida time). Runs of the Notes screen before that are
// legacy for the path: Recall opens only on clean runs made in Learn (Viktor, 2026-12-11).
export const LEARN_SINCE = Date.UTC(2026, 11, 11, 1, 12, 41);
export const emptyProgress = () => ({ v: PROG_V, up: PROG_UP, songs: {}, log: [] });
const songRec = (prog, songId) => {
  const s = (prog.songs[songId] = prog.songs[songId] || { last: 0, ranges: {} });
  if (!s.bars) s.bars = {};
  return s;
};

export function modeStat(prog, songId, key, hands) {
  const s = prog.songs[songId];
  return (s && s.ranges[key] && s.ranges[key].modes[hands]) || null;
}

// Learning ladder of one phrase and hand mode (0.5.0). A run is played in wait mode ('notes': keys only) or in
// Rhythm mode ('rhythm': real time, judged by timing.js). Stages, in order:
//   0 Notes     until solidStreak clean wait-mode runs in a row
//   1 Rhythm    until solidStreak clean Rhythm runs in a row, any tempo
//   2 Fast      until solidStreak clean Rhythm runs in a row at FAST_TEMPO % or faster with hints hidden   (final mode only)
//   3 Next day  until one more such run at least CONFIRM_GAP later (a night in between)                    (final mode only)
//   4 Solid
// The final mode is both hands (or the only hand of a one-hand song): hands apart are a step towards it, so they are
// solid after stage 1. M gets: v = 2, n = { streak, best } (wait mode), r = { runs, clean, streak, best, bestTempo,
// fast (streak of qualifying runs), q (time the fast streak was reached), conf (time confirmed) }.
// Phrases that were solid under the old rule (3 clean wait-mode runs) stay solid: M.old = 1.
export const FAST_TEMPO = 80;
export const CONFIRM_GAP = 8 * 3600000;
export const STAGES = ['Notes', 'Rhythm', 'Fast', 'Next day', 'Solid'];

export function stage(m, th = DEFAULT_THRESHOLDS, full = true) {
  if (!m || !m.runs) return 0;
  if (m.old || (m.v !== 2 && m.best >= th.solidStreak)) return 4;
  // clean Rhythm runs prove the notes too: whoever starts in Rhythm does not have to go back to Notes
  const rOk = !!m.r && m.r.best >= th.solidStreak;
  if (!rOk && (!m.n || m.n.best < th.solidStreak)) return 0;
  if (!rOk) return 1;
  if (!full) return 4;
  if (!m.r.q) return 2;
  return m.r.conf ? 4 : 3;
}

const rangeStat = (prog, songId, key, hands) => {
  const s = songRec(prog, songId);
  const r = (s.ranges[key] = s.ranges[key] || { last: 0, modes: {} });
  return (r.modes[hands] = r.modes[hands] || { runs: 0, clean: 0, streak: 0, best: 0, errs: 0, avgMs: 0, bestTempo: 0, last: 0, missed: {} });
};
const touchRange = (prog, songId, key, now) => { const s = prog.songs[songId]; s.last = s.ranges[key].last = now; };

// Store one finished run. res = { hands, errs, ms, tempo, missed: [midi], mode: 'notes'|'rhythm', hide, full, solidStreak, off }.
// barList = bars(song) (optional): when given, the per-bar summaries are updated too. Returns the updated mode stat.
// ctx = { song } (0.38.0, optional): the run entry gets the schema 3 attempt fields (attempts.js).
export function recordRun(prog, songId, key, res, now = Date.now(), barList = null, ctx = null) {
  if (res.win) return winRun(prog, songId, key, res, now, barList, ctx, false);
  const m = rangeStat(prog, songId, key, res.hands);
  const need = res.solidStreak || DEFAULT_THRESHOLDS.solidStreak;
  const clean = !res.errs;
  // Recall and Performance (0.16.0) keep their own counters (m.c, m.p) and leave the Notes / Rhythm ladder alone.
  // Performance is clean when it passed (res.pass). A run with a Hint or Listen (res.hint) is only logged: it counts nowhere.
  if (res.mode === 'recall' || res.mode === 'perf') {
    const e = { ...runEntry(songId, key, res, now), errs: res.errs, rhythm: res.rhythm || [], ...(res.dev ? { dev: res.dev, extra: res.extra || 0 } : {}) };
    if (ctx) pieceFields(prog.log, e, ctx, barList);
    if (!res.hint) {
      const ok = res.mode === 'perf' ? !!res.pass : clean;
      const k = res.mode === 'perf' ? 'p' : 'c';
      const x = (m[k] = m[k] || { runs: 0, clean: 0, streak: 0, best: 0, bestTempo: 0 });
      x.runs++;
      if (ok) { x.clean++; x.streak++; x.best = Math.max(x.best, x.streak); x.bestTempo = Math.max(x.bestTempo, res.tempo || 0); } else x.streak = 0;
      if (k === 'p' && wholePiece(key, barList)) (x.h = x.h || []).push([now, ok ? 1 : 0]);
      m.last = now;
      touchRange(prog, songId, key, now);
      if (barList) addBars(prog, e, barList);
    }
    pushLog(prog, e);
    return m;
  }
  if (m.v !== 2) { if (m.best >= need) m.old = 1; m.v = 2; }
  m.runs++;
  m.errs += res.errs;
  m.avgMs = Math.round(m.avgMs + ((res.ms || 0) - m.avgMs) / m.runs);
  if (clean) { m.clean++; m.streak++; m.best = Math.max(m.best, m.streak); m.bestTempo = Math.max(m.bestTempo, res.tempo || 0); } else m.streak = 0;
  if (res.mode === 'rhythm') {
    const x = (m.r = m.r || { runs: 0, clean: 0, streak: 0, best: 0, bestTempo: 0, fast: 0, q: 0, conf: 0 });
    const fast = clean && (res.tempo || 0) >= FAST_TEMPO && !!res.hide;
    x.runs++;
    if (clean) { x.clean++; x.streak++; x.best = Math.max(x.best, x.streak); x.bestTempo = Math.max(x.bestTempo, res.tempo || 0); } else x.streak = 0;
    if (x.q && !x.conf && fast && now - x.q >= CONFIRM_GAP) x.conf = now;
    x.fast = fast ? x.fast + 1 : 0;
    if (!x.q && x.fast >= need) x.q = now;
    if (typeof res.pass === 'boolean' ? res.pass : clean) addPass(x, res.tempo);
  } else {
    const x = (m.n = m.n || { streak: 0, best: 0 });
    if (clean) { x.streak++; x.best = Math.max(x.best, x.streak); x.cl = (x.cl || 0) + 1; } else x.streak = 0;
  }
  for (const x of res.missed || []) m.missed[x] = (m.missed[x] || 0) + 1;
  m.last = now;
  touchRange(prog, songId, key, now);
  const e = { ...runEntry(songId, key, res, now), errs: res.errs, rhythm: res.rhythm || [], ...(res.dev ? { dev: res.dev, extra: res.extra || 0 } : {}) };
  if (ctx) pieceFields(prog.log, e, ctx, barList);
  if (barList) addBars(prog, e, barList);
  if (res.keys) pushLog(prog, e);
  return m;
}
// Tries the archive holds and the stored progress lost (archive.js lostTries): each is counted as when it was played and
// put back into the log as it is. barsOf(songId) -> bars of the piece (null = unknown: no per-bar summaries).
export function restoreTries(prog, tries, barsOf = () => null, solidStreak = 0) {
  prog.log = prog.log || [];
  for (const e of tries) {
    const count = { songs: prog.songs, log: [...prog.log] }; // recordRun / logAbandoned count into songs and log a new row
    const res = { ...e, solidStreak, missed: e.missed || [] };
    if (e.ab) logAbandoned(count, e.song, e.range, res, e.t, barsOf(e.song));
    else recordRun(count, e.song, e.range, res, e.t, barsOf(e.song));
    pushLog(prog, { ...e });
  }
  return tries.length;
}
const wholePiece = (key, barList) => !!barList && key === rangeKey(0, barList.length);
const addPass = (x, tempo) => { const t = Math.round(tempo || 0); x.pt = x.pt || {}; x.pt[t] = (x.pt[t] || 0) + 1; };
const pushLog = (prog, e) => {
  prog.log = prog.log || [];
  prog.log.push(e);
  if (prog.log.length > MAX_RUNS) prog.log.splice(0, prog.log.length - MAX_RUNS);
};

const runEntry = (songId, key, res, now) => ({
  t: now, song: songId, range: key, hands: res.hands, mode: res.mode || 'notes', hide: !!res.hide, metro: !!res.metro, loop: !!res.loop,
  tempo: res.tempo || 0, bpm: res.bpm || 0, ms: res.ms || 0, keys: res.keys || [],
  ...(res.pm ? { pm: res.pm } : {}), // Metronome on piano: { rtt, snap }
  ...(res.off ? { off: 1 } : {}),
  ...(res.win ? { win: [res.win[0], res.win[1]] } : {}), // 0.42.0: a beat window inside the bars of `range`
  ...(res.g ? { g: res.g } : {}), // 0.52.0: the Guided Learning block kind the run was played in (src 'guide')
  ...(res.join ? { join: res.join } : {}), // 0.45.0: Join hands: appL / appR = the app sounded that hand while `hands` was played alone
  // 0.16.0: Recall with a Hint or Listen (not counted), graded Rhythm / Performance pass, Performance stops and share of
  // right notes (0..1), the graded score { on, total, missed, extra, long, short, tempo, pace }, the tap-calibrated delay
  ...(res.hint ? { hint: 1 } : {}),
  // Rhythm Trainer W2-E: the stage of the trainer { s: along|guided|alone, e: l (Learning) | p (Performance), a: Along choice, v: the app's level, h: Alone's helps off }
  ...(res.ts ? { ts: res.ts } : {}),
  // Keep Going (W1 B): { lost: [{ bar, beats (null = not back) }], back (every loss came back on the first entry point), inTime, bars }
  ...(res.kg ? { kg: res.kg } : {}),
  // thread F: the memory mode of a Recall try { fade: Notes|Heads|First notes|None level id, start: 'random' | 'lead' (a start in the middle, bar = 0-based) }
  ...(res.mem ? { mem: res.mem } : {}),
  ...(typeof res.pass === 'boolean' ? { pass: res.pass } : {}),
  ...(res.stops != null ? { stops: res.stops } : {}),
  ...(res.notes != null ? { notes: res.notes } : {}),
  ...(res.sc ? { sc: res.sc } : {}),
  // Rhythm Trainer W1 B: the fair judge's numbers (rjudge.js) { v: 1, j: { clk, own, on, pl, n, w, m, x, hit, st, stab, pace, bpm, sync, late, behind } }
  ...(res.rt ? { rt: res.rt } : {}),
  ...(res.own ? { own: 1 } : {}), // 0.74.0: rows judged at his own pace (no click), ownpace.js
  ...(res.lat ? { lat: res.lat } : {}),
  ...(res.src ? { src: res.src } : {}),
  ...(res.end ? { end: res.end } : {}),
  // W1-B: Perform measures (perform.js perfFields: sync, spread, stab, ...) and the pedal (CC64) events [ms from t0, 1|0]
  // 0.44.0: the eye button. names 'hold' = letters only while it is held, 'on' (0.99.0) = they stayed on; hints = one row per hold (eyelog.js), [] = none
  // 0.45.0: the stage the player was in (explore | practice | perform); a lesson writes none (the engine infers it)
  ...(res.stage ? { stage: res.stage } : {}),
  ...(res.names ? { names: res.names } : {}),
  ...(res.drill ? { drill: { bar: res.drill.bar, lv: res.drill.lv, spot: res.drill.spot } } : {}), // 0.45.0: a trouble spot drill try
  ...(res.hints ? { hints: res.hints } : {}),
  // 0.71.0: Learn / Recall: notes left out while the player went on (matcher.js `left`): [[step beat, [midi, ..], new mistakes 0|1], ..]
  ...(res.lo && res.lo.length ? { lo: res.lo } : {}),
  ...(res.pf ? { pf: res.pf } : {}),
  ...(res.ped && res.ped.length ? { ped: res.ped } : {}),
  // 0.89.0: the pedal verdict (pedal.js pedalSummary), only with pedal practice on; no status or ladder reads it
  ...(res.pd ? { pd: res.pd } : {}),
  // 0.79.0: did the app wait for the right key ('wait') or go on with the player ('on')
  ...(res.ctx ? { ctx: res.ctx } : {}),
  // 0.83.0: the click of a Guided Flow pass { points: [[beat, ms from the first key], x2], lat (sound delay, ms) }
  ...(res.clk ? { clk: res.clk } : {}),
});

// A run that was not finished: restarted, stopped, or the screen was left. res = recordRun's res plus { bar, step, steps, errs }
// (Rhythm: rhythm = the issues judged so far). Without an error it is only logged. With an error it is a failed attempt:
// the streaks of its phrase and hand reset (Notes or Rhythm, and the fast streak), M.ab + 1, per-bar summaries updated.
export function logAbandoned(prog, songId, key, res, now = Date.now(), barList = null, ctx = null) {
  if (res.win) { winRun(prog, songId, key, res, now, barList, ctx, true); return; }
  const e = { ...runEntry(songId, key, res, now), ab: 1, bar: res.bar ?? null, step: res.step || 0, steps: res.steps || 0, errs: res.errs || 0, ...(res.rhythm && res.rhythm.length ? { rhythm: res.rhythm } : {}) };
  if (ctx) pieceFields(prog.log, e, ctx, barList);
  if (e.errs > 0 && !e.hint) {
    const m = rangeStat(prog, songId, key, res.hands);
    failAbandoned(m, e.mode);
    if (e.mode === 'perf' && wholePiece(key, barList)) { const x = (m.p = m.p || { runs: 0, clean: 0, streak: 0, best: 0, bestTempo: 0 }); (x.h = x.h || []).push([now, 0]); }
    m.last = now;
    touchRange(prog, songId, key, now);
    if (barList) addBars(prog, e, barList);
  }
  pushLog(prog, e);
}
// A run on a beat window (res.win, 0.42.0): logged only, read by the attempt engine (its own bucket). It never touches the
// range counters, the old ladder or the per-bar summaries: a window of two beats says nothing about whole bars.
// Returns a stat-like { n, c, r, p } whose streak counts the clean runs in a row of this window, mode and hands (newest
// last in the log), so the song screen can say "Clean · 3 in a row" as for bars.
function winRun(prog, songId, key, res, now, barList, ctx, ab) {
  const e = { ...runEntry(songId, key, res, now), errs: res.errs || 0, ...(ab ? { ab: 1, bar: res.bar ?? null, step: res.step || 0, steps: res.steps || 0 } : {}), ...(res.rhythm && res.rhythm.length ? { rhythm: res.rhythm } : !ab ? { rhythm: res.rhythm || [] } : {}), ...(!ab && res.dev ? { dev: res.dev, extra: res.extra || 0 } : {}) };
  if (ctx) pieceFields(prog.log, e, ctx, barList);
  pushLog(prog, e);
  return winStreak(prog, songId, key, res.win, res.hands, res.mode || 'notes');
}
export const sameWin = (a, b) => !!a && !!b && Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
export function winStreak(prog, songId, key, win, hands, mode) {
  let streak = 0;
  for (let i = (prog.log || []).length - 1; i >= 0; i--) {
    const e = prog.log[i];
    if (!e || e.song !== songId || e.range !== key || e.hands !== hands || (e.mode || 'notes') !== mode || !sameWin(e.win, win) || e.hint) continue;
    if (e.ab && !(e.errs > 0)) continue; // a restart without a mistake is no attempt
    if (e.ab || (typeof e.pass === 'boolean' ? !e.pass : e.errs > 0)) break;
    streak++;
  }
  const x = { streak, best: streak, runs: streak, clean: streak };
  return { win: 1, n: x, c: x, r: x, p: x };
}
// The fields that need the piece: the schema 3 attempt fields, then the Flow tag of the keys (0.79.0). A try is stored even
// when its analysis fails.
function pieceFields(log, e, ctx, barList) {
  Object.assign(e, attemptFields(log, e, { ...ctx, barList }));
  if (ctx.fl) { e.fl = ctx.fl; return; } // a Flow pass (0.80.0) brings the tag of the analysis he saw
  try { const fl = flowField(e, ctx.song, barList); if (fl) e.fl = fl; } catch (_) { /* computed again from the keys later */ }
}
const failAbandoned = (m, mode) => {
  m.ab = (m.ab || 0) + 1;
  m.streak = 0;
  if (mode === 'recall' || mode === 'perf') { const x = m[mode === 'perf' ? 'p' : 'c']; if (x) x.streak = 0; return; }
  if (mode === 'rhythm') { if (m.r) { m.r.streak = 0; m.r.fast = 0; } } else if (m.n) m.n.streak = 0;
};

// Per-bar summaries ------------------------------------------------------------------------------------------------
export const BAR_REC = 6; // B.rec = the bar's last results, newest last: '1' clean, '0' with a mistake
export const BAR_MODE = { notes: 'n', rhythm: 'r', recall: 'c', perf: 'p' };
const barIndex = (barList, beat) => { const i = barList.findIndex((b) => beat < b.t + b.len - 1e-6); return i < 0 ? barList.length - 1 : i; };

// Which bars a logged run played and how many mistakes fell in each. Returns { bars: [index], errs: { [bar]: n } } or null
// when the range does not fit the song. A finished run played every bar of its range. An abandoned run played the bars
// before the one where it stopped, plus that bar only when a mistake fell in it (a bar left half-played proves nothing).
export function runBars(e, barList) {
  const [from, to] = String(e.range || '').split('-').map(Number);
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to > barList.length || to <= from) return null;
  const errs = {};
  const add = (bar, n = 1) => { if (bar >= from && bar < to) { errs[bar] = (errs[bar] || 0) + n; return n; } return 0; };
  let got = 0;
  const beatMs = e.bpm ? 60000 / e.bpm : 0;
  if (e.mode === 'rhythm' || e.mode === 'perf') {
    for (const i of e.rhythm || []) got += add(i.bar);
    // extra keys: no expected note, placed by their time (ms from the first beat of the range)
    if (beatMs) for (const k of e.keys || []) if (k[5] === 0 && k[4] == null) got += add(barIndex(barList, barList[from].t + k[0] / beatMs));
  } else {
    for (const k of e.keys || []) if (k[5] === 0 && k[4] != null) got += add(barIndex(barList, k[4]));
    for (const x of e.lo || []) if (x[2]) got += add(barIndex(barList, x[0]), x[2]); // notes left out
    for (const i of e.rhythm || []) if (i && i.type && i.beat != null) got += add(barIndex(barList, i.beat)); // before 0.5.0: hold check
  }
  const stop = e.ab ? Math.max(from, Math.min(to - 1, e.bar ?? from)) : to - 1;
  const rest = (e.errs || 0) - got; // mistakes the log cannot place (thinned keys): on the last bar played
  if (rest > 0) errs[stop] = (errs[stop] || 0) + rest;
  const out = [];
  for (let b = from; b <= stop; b++) if (b < stop || !e.ab || errs[b]) out.push(b);
  for (const b of Object.keys(errs)) if (!out.includes(+b)) { errs[stop] = (errs[stop] || 0) + errs[b]; delete errs[b]; if (!out.includes(stop)) out.push(stop); }
  return { bars: out, errs };
}

// Add one logged run to prog.songs[song].bars. An abandoned run without a mistake adds nothing.
export function addBars(prog, e, barList) {
  if ((e.ab && !(e.errs > 0)) || e.hint || e.win) return; // a Recall run with a Hint or Listen counts nowhere; a beat window (0.42.0) never counts for whole bars
  const rb = runBars(e, barList);
  if (!rb) return;
  const s = songRec(prog, e.song), mk = BAR_MODE[e.mode] || 'n';
  for (const b of rb.bars) {
    const h = ((s.bars[b] = s.bars[b] || {})[e.hands] = s.bars[b][e.hands] || {});
    const x = (h[mk] = h[mk] || { runs: 0, clean: 0, errs: 0, streak: 0, last: 0, rec: '' });
    const n = rb.errs[b] || 0;
    x.rec = ((x.rec || '') + (n ? '0' : '1')).slice(-BAR_REC);
    x.runs++;
    x.errs += n;
    if (n) x.streak = 0; else { x.clean++; x.streak++; }
    x.last = Math.max(x.last, e.t || 0);
  }
}
export const barSummary = (prog, songId, bar, hands, mode = 'n') => {
  const s = prog.songs[songId];
  return (s && s.bars && s.bars[bar] && s.bars[bar][hands] && s.bars[bar][hands][mode]) || null;
};

// 0 new, 1 learning (played), 2 solid
export function level(m, th = DEFAULT_THRESHOLDS, full = true) {
  if (!m || !m.runs) return 0;
  return stage(m, th, full) === 4 ? 2 : 1;
}

// The final hand mode of a song: both hands, or the only hand it has.
export function finalHands(song) {
  const has = (h) => song.notes.some((n) => n.h === h);
  return has('R') && has('L') ? 'B' : has('R') ? 'R' : 'L';
}

// What to practice next in a song, by actual results. Per phrase the order is right hand, left hand, both hands.
// First anything waiting for its next-day check that is now due; then the first mode that is not solid and not
// waiting for tomorrow; if everything left is waiting, the first of those with wait = true.
// Returns { phrase index, hands, stage, due?, wait? } or null when all are solid.
export function suggestNext(song, prog, th = DEFAULT_THRESHOLDS, now = Date.now()) {
  const fin = finalHands(song);
  const has = (h) => song.notes.some((n) => n.h === h);
  let first = null, waiting = null;
  for (let i = 0; i < song.phrases.length; i++) {
    const p = song.phrases[i];
    const k = rangeKey(p.from, p.to);
    for (const h of ['R', 'L', 'B']) {
      if (h !== 'B' && !has(h)) continue;
      if (h === 'B' && fin !== 'B') continue;
      const m = modeStat(prog, song.id, k, h);
      const st = stage(m, th, h === fin);
      if (st === 4) continue;
      if (st === 3) {
        if (now - m.r.q >= CONFIRM_GAP) return { phrase: i, hands: h, stage: st, due: true };
        if (!waiting) waiting = { phrase: i, hands: h, stage: st, wait: true };
        continue;
      }
      if (!first) first = { phrase: i, hands: h, stage: st };
    }
  }
  return first || waiting;
}

// Schema 1 -> 2, in place, additive: per-bar summaries and M.ab from the run log (replayed in time order), legacy marks on
// the old counters (kept as they are). barsOf(songId) -> bars(song) or null (a song no longer in the library: its runs
// stay in the log but add no per-bar summary). Running it on a v2 object changes nothing. Returns prog.
export function migrateProgress(prog, barsOf = () => null, now = Date.now()) {
  if (!prog || prog.v === PROG_V) return prog;
  if (!Array.isArray(prog.log)) prog.log = [];
  const runs = [...prog.log].sort((a, b) => (a.t || 0) - (b.t || 0));
  let replayed = 0, skipped = 0;
  for (const s of Object.values(prog.songs)) {
    s.bars = {};
    for (const r of Object.values(s.ranges || {})) for (const m of Object.values(r.modes || {})) { m.lg = 1; m.ab = 0; }
  }
  for (const e of runs) {
    if (!e || !e.song || e.win) continue;
    if (e.ab && e.errs > 0) { const m = modeStat(prog, e.song, e.range, e.hands); if (m) m.ab = (m.ab || 0) + 1; }
    const bl = barsOf(e.song);
    if (!bl) { skipped++; continue; }
    if (!prog.songs[e.song]) continue; // runs of a song whose progress was removed
    addBars(prog, e, bl);
    replayed++;
  }
  prog.v = PROG_V;
  prog.mig = { from: 1, t: now, runs: replayed, skipped };
  return prog;
}

// One pass over progress stored before 0.23.0 (prog.up missing), in place and additive; nothing is removed or recounted.
//   1 Learn runs made before the Learn mode (LEARN_SINCE; or before this device moved to schema 2, when that was later)
//     get a legacy mark: the log entry lg: 1, the per-bar Learn summary lg = how many of its runs they are (its newer
//     runs are counted from the log). piece.js opens Recall only on the runs after them.
//   2 Facts the path read from the log, which keeps only MAX_RUNS runs, are copied to the range counters: clean Learn
//     runs (n.cl), Rhythm passes by tempo (r.pt), every Performance run of the whole piece (p.h).
// barsOf as in migrateProgress. Returns prog.
export function upgradeProgress(prog, barsOf = () => null) {
  if (!prog || prog.up >= PROG_UP) return prog;
  retireOldShchedryk(prog); // pass 2 first: pass 1 must not read the old arrangement's runs with the new piece's bars
  if (!(prog.up >= 3)) retireOldNuvole(prog); // pass 3, the same way
  if (prog.up >= 1) { prog.up = PROG_UP; return prog; }
  const cut = Math.max(LEARN_SINCE, (prog.mig && prog.mig.t) || 0);
  const fresh = new Map(); // 'song|bar|hands' -> Learn runs since the cut
  const bl = new Map();
  const barsFor = (id) => { if (!bl.has(id)) bl.set(id, barsOf(id) || null); return bl.get(id); };
  for (const e of prog.log || []) {
    if (!e || !e.song || e.win) continue;
    const mk = BAR_MODE[e.mode] || 'n';
    const old = mk === 'n' && (e.t || 0) < cut;
    if (old) e.lg = 1;
    if ((e.ab && !(e.errs > 0)) || e.hint) continue;
    const bars = barsFor(e.song);
    if (mk === 'n' && !old && bars) {
      const rb = runBars(e, bars);
      for (const b of rb ? rb.bars : []) { const k = e.song + '|' + b + '|' + e.hands; fresh.set(k, (fresh.get(k) || 0) + 1); }
    }
    const m = prog.songs[e.song] ? modeStat(prog, e.song, e.range, e.hands) : null;
    if (!m) continue;
    if (mk === 'n' && !old && !e.ab && !e.errs && m.n) m.n.cl = (m.n.cl || 0) + 1;
    if (mk === 'r' && !e.ab && m.r && (typeof e.pass === 'boolean' ? e.pass : !e.errs)) addPass(m.r, e.tempo);
    if (mk === 'p' && wholePiece(e.range, bars)) { const x = (m.p = m.p || { runs: 0, clean: 0, streak: 0, best: 0, bestTempo: 0 }); (x.h = x.h || []).push([e.t || 0, !e.ab && e.pass ? 1 : 0]); }
  }
  for (const [id, s] of Object.entries(prog.songs || {})) {
    for (const [b, bb] of Object.entries((s && s.bars) || {})) {
      for (const [h, x] of Object.entries(bb || {})) {
        const n = x && x.n;
        if (!n || !n.runs) continue;
        const lg = Math.max(0, n.runs - (fresh.get(id + '|' + b + '|' + h) || 0));
        if (lg) n.lg = lg;
      }
    }
  }
  prog.up = PROG_UP;
  return prog;
}

// Pass 2 (2026-12-12): the built-in Shchedryk became Viktor's MIDI arrangement (69 bars, js/songs/shchedryk.js); every
// run and summary stored before that is of the app's old 24-bar arrangement. They move, whole and unchanged, to the id
// `shchedryk-v1` (`shchedryk~fifth` -> `shchedryk-v1~fifth`), so nothing of them counts for the new piece and nothing
// is deleted: they stay in the export and in a backup. prog.ret = { shchedryk: { to, t, songs, runs } } says what moved.
export const RETIRED_SHCH = 'shchedryk-v1';
export function retireOldShchedryk(prog, now = Date.now()) {
  return retireSong(prog, 'shchedryk', RETIRED_SHCH, 'shchedryk', now);
}

// Pass 3 (0.63.0, 2026-12-18): the built-in Nuvole Bianche (0.50.0, a live performance snapped to a 4/4 grid, 188 bars)
// became Viktor's score MIDI (102 bars, 4/4 and 12/8, js/songs/nuvole.js). Its runs and summaries move the same way to
// `nuvole-bianche-v1`. keep(e) = a run that is of the new piece already (an attempt whose arr is the new arrangement's
// hash: a Restore of attempts made after the change), it stays.
export const RETIRED_NUV = 'nuvole-bianche-v1';
export function retireOldNuvole(prog, now = Date.now(), keep = null) {
  return retireSong(prog, 'nuvole-bianche', RETIRED_NUV, 'nuvole', now, keep);
}

// Moves a built-in piece's progress to an id of its own: prog.songs[id] and every log entry of the piece and of its
// left-hand pattern variants (`id~pat` -> `to~pat`); prog.ret[key] = { to, t, songs, runs } records it (once).
export function retireSong(prog, id, to, key, now = Date.now(), keep = null) {
  if (!prog || !prog.songs || (prog.ret && prog.ret[key])) return 0;
  const map = (x) => (x === id || (typeof x === 'string' && x.startsWith(id + '~')) ? to + x.slice(id.length) : null);
  let songs = 0, runs = 0;
  for (const sid of Object.keys(prog.songs)) {
    const nid = map(sid);
    if (!nid || prog.songs[nid]) continue; // already there (never expected): both stay as they are
    prog.songs[nid] = prog.songs[sid];
    delete prog.songs[sid];
    songs++;
  }
  for (const e of prog.log || []) { const nid = e && map(e.song); if (nid && !(keep && keep(e))) { e.song = nid; runs++; } }
  prog.ret = Object.assign(prog.ret || {}, { [key]: { to, t: now, songs, runs } });
  return songs + runs;
}

// The same move for what the app keeps per piece outside the progress (0.63.0): Guided Learning sittings (data.guide)
// and left hand memory (data.lhm.s), and the tempo / left-hand pattern set for the piece (cfg.song.tempo, cfg.song.lh).
// Nothing is deleted; an id already taken by the old one stays as it is. Returns how many were moved.
export function retireSongData(data, id, to) {
  let n = 0;
  const mv = (o) => { if (!o || typeof o !== 'object') return; for (const k of Object.keys(o)) { if (k !== id && !k.startsWith(id + '~')) continue; const nk = to + k.slice(id.length); if (o[nk] !== undefined) continue; o[nk] = o[k]; delete o[k]; n++; } };
  if (data) { mv(data.guide); if (data.lhm) mv(data.lhm.s); }
  return n;
}
export function retireSongCfg(song, id, to) {
  let n = 0;
  for (const o of song ? [song.tempo, song.lh] : []) if (o && typeof o === 'object') for (const k of Object.keys(o)) { if (k !== id && !k.startsWith(id + '~')) continue; const nk = to + k.slice(id.length); if (o[nk] === undefined) o[nk] = o[k]; delete o[k]; n++; }
  return n;
}

// storage = localStorage. barsOf as in migrateProgress. A v1 string is copied once to SONG_BAK, migrated and saved.
// A stored string this version cannot read (broken text, a newer schema written by a newer app version) is copied to
// SONG_UNREAD before empty progress is returned: the next save would overwrite it for good.
export function loadProgress(storage, barsOf, now = Date.now()) {
  let raw = null;
  try {
    raw = storage.getItem(SONG_KEY);
    const o = JSON.parse(raw);
    if (o && (o.v === 1 || o.v === PROG_V) && o.songs && typeof o.songs === 'object' && !Array.isArray(o.songs)) {
      if (!Array.isArray(o.log)) o.log = [];
      const was = o.v + ':' + (o.up || 0);
      if (o.v === 1) {
        try { if (storage.getItem(SONG_BAK) == null) storage.setItem(SONG_BAK, raw); } catch (_) { /* no room for the copy: the v2 data still holds all of v1 */ }
        migrateProgress(o, barsOf, now);
      }
      for (const s of Object.values(o.songs)) if (s && !s.bars) s.bars = {};
      upgradeProgress(o, barsOf);
      if (was !== o.v + ':' + (o.up || 0)) saveProgress(storage, o);
      return o;
    }
  } catch (_) { /* fall through */ }
  if (raw != null && raw !== '') { try { if (storage.getItem(SONG_UNREAD) == null) storage.setItem(SONG_UNREAD, raw); } catch (_) { /* no room: nothing more can be done here */ } }
  return emptyProgress();
}

// Drop the raw keys (and per-note offsets) of the oldest runs that still have them until the JSON fits in max characters.
// Summaries, counters and the run entries themselves stay. Returns how many runs were thinned.
// kept(e) (0.39.0, W2-D): true when the run is in the attempt archive (archive.js, IndexedDB) with its raw keys. Those
// runs are thinned first and marked ak: 1 (the keys are in the archive); runs the archive does not hold are thinned
// only when that is not enough, as before (thin: 1 without ak = the keys are gone).
export function thinLog(prog, max = SONG_BUDGET, len = JSON.stringify(prog).length, kept = null) {
  let n = 0;
  const pass = (ok) => {
    for (const e of prog.log || []) {
      if (len <= max) break;
      if (e.thin || !(e.keys && e.keys.length) || !ok(e)) continue;
      const before = JSON.stringify(e).length;
      const ak = !!kept && kept(e);
      e.nk = e.keys.length; e.keys = []; delete e.dev; e.thin = 1;
      if (ak) { e.ak = 1; delete e.fl; } // the archive holds the whole try, the Flow tag with it
      len -= before - JSON.stringify(e).length;
      n++;
    }
  };
  if (kept) pass(kept);
  pass(() => true);
  return n;
}

// Save; over SONG_BUDGET the oldest runs are thinned first (archived ones first, see thinLog). On a quota error: thin to
// half the size and try once more. Returns false when it still did not fit (the caller says so: nothing is lost silently).
export function saveProgress(storage, prog, kept = null) {
  try {
    let str = JSON.stringify(prog);
    // 0.62.4: past the budget it thins to 90 % of it, so the next tries save with one JSON pass instead of thinning one
    // run and writing the whole text twice after every try (the Fold stalled at each try end)
    if (str.length > SONG_BUDGET && thinLog(prog, Math.floor(SONG_BUDGET * 0.9), str.length, kept)) str = JSON.stringify(prog);
    storage.setItem(SONG_KEY, str);
    return true;
  } catch (_) {
    try {
      // thin a copy: the raw keys in memory are dropped only when the smaller copy was really stored
      const copy = JSON.parse(JSON.stringify(prog));
      const max = Math.floor(JSON.stringify(copy).length / 2);
      thinLog(copy, max, JSON.stringify(copy).length, kept);
      storage.setItem(SONG_KEY, JSON.stringify(copy));
      thinLog(prog, max, JSON.stringify(prog).length, kept);
      return true;
    } catch (_) { return false; }
  }
}

// Schema 3 of the run log (0.39.0, plan "Learn vs Perform" W2-D). The progress object keeps v: 2 (older app versions
// in another window still read it; every field is only added) and gets sch: 3 once every run carries the attempt fields.
//   SONG_V2_BAK  the untouched stored text, copied once before the first pass (the app also keeps it in the archive)
//   migrateAttempts(prog, songOf)  in place, additive, idempotent: every log entry without `kind` gets
//     id (attemptId: time:range:hands, the key merge and restore always used), kind learn|perform|legacy, shown, end,
//     gapH / cold (real hours since the previous attempt on these bars and hands), and, when its raw keys are there and
//     its piece is known (songOf(id) -> song), pace and ev / es (problem events, attempts.js). Thinned runs keep only their
//     totals (thin: 1). No arr (arrangement hash) on old runs: they are read with the arrangement the app has now, as
//     W1-A does; the Shchedryk of before 0.29.0 was moved to shchedryk-v1 and is never read as the new piece.
//     prog.m3 = { t, runs (entries given fields), ev (with events), thin, legacy, nosong }.
export const SONG_V2_BAK = 'piano.songs.v2.bak';
export const PROG_SCH = 3;
// max (optional): give at most that many runs their fields in this call and return without sch while some are left,
// so a caller can spread the pass over several frames (the app does: about 3 s on a slow phone for 2000 runs).
export function migrateAttempts(prog, songOf = () => null, now = Date.now(), max = Infinity) {
  if (!prog || !Array.isArray(prog.log)) return prog;
  const log = prog.log;
  const st = prog.m3p || { t: now, runs: 0, ev: 0, thin: 0, legacy: 0, nosong: 0 };
  let left = max;
  const songs = new Map();
  const get = (id) => { if (!songs.has(id)) { let s = null; try { s = songOf(id) || null; } catch (_) { s = null; } songs.set(id, s); } return songs.get(id); };
  for (const e of log) {
    if (!e || e.kind) continue;
    if (left-- <= 0) { prog.m3p = st; return prog; }
    e.id = e.id || attemptId(e);
    e.kind = attemptKind(e);
    e.shown = attemptShown(e);
    if (!e.end) e.end = e.ab ? 'stopped' : 'done';
    const g = gapInfo(log, e);
    if (g.gapH != null) e.gapH = g.gapH;
    if (g.cold) e.cold = g.cold;
    st.runs++;
    if (e.kind === 'legacy') st.legacy++;
    if (e.thin) { st.thin++; continue; }
    const song = get(e.song);
    if (!song) { st.nosong++; continue; }
    try {
      const A = readAttempt(e, { song });
      if (A.pace != null && e.pace == null) e.pace = A.pace;
      const f = eventFields(A);
      if (f.ev) { e.ev = f.ev; e.es = f.es; st.ev++; }
    } catch (_) { /* a run that does not fit the piece any more: it keeps its totals */ }
  }
  delete prog.m3p;
  prog.sch = PROG_SCH;
  if (st.runs || !prog.m3) prog.m3 = st;
  return prog;
}
