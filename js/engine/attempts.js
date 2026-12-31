// Attempt engine (plan "Learn vs Perform", stage W1-A, approved by Viktor 2026-12-13 "Да да"). Pure: no DOM, no clock.
//
// The raw run log (songprogress.js prog.log) is the only stored truth. This file reads one logged run as an ATTEMPT:
//   kind   learn (the next note waits: modes notes, recall) | perform (in time: rhythm, perf, with a graded result)
//          | legacy (timed runs before 0.17.0 without a graded result, runs of the old Notes screen, lg: 1)
//   shown  1 notes shown (notes, rhythm) | 0 from memory (recall, perf)
//   band   perform only: set tempo under 70 % 'lo', 70-89 % 'mid', 90 % and more 'full'
//   bucket song | arrangement hash | range | hands | kind | shown | band: attempts are compared only inside one bucket
// and splits a Learn attempt into EVENTS (one step of the score = a note, or all keys that start together) from the raw
// key rows [ms, midi, velocity, holdMs, stepBeat, result 0 wrong | 1 right | 2 held over | 3 echo]. Classes of a press
// that was not right (MASTERY.graze, MASTERY.echoMs, MASTERY.slip):
//   echo   the chord just accepted (2+ keys) struck again: 2+ of its keys within 250 ms, before any other key of this
//          step, within 1.5 s (no error; matcher ECHO_MS since 0.38.0, recomputed for older runs)
//   graze  short (< 80 ms) or very soft (velocity < 8) press next to a right key of this step pressed within 60 ms
//   ahead  a key of the NEXT step (one hand went on before the other): a coordination error, not a wrong note
//   slip   1-2 semitones from a key of this step;  other  anything else.   Wrong notes = slip + other.
// Per event: wrong presses, retries (each new try after a wrong key, or after all keys of the event were lifted),
// hesitation (the gap before the event over 2.5 x the run's own pace per written beat and at least 700 ms;
// never a gap shorter than the written note at the piece's own tempo).
//   left   notes of the step nobody played while the player went on (run field lo).
// Problem event = an event with a wrong note, an ahead key or a note left out. A clean Learn attempt = finished, no problem
// event, no hesitation. Perform attempts are read from the graded result (rhythm issues, extra keys, pass, stops);
// hand sync and chord spread come from W1-B (perform.js perfFields, stored as e.pf: sync, spread, syncOut) when the run has them.
//
// Nothing here rewrites a run: every number is recomputed from the raw keys whenever it is read.

import { bars, sliceNotes, steps as songSteps, winNotes } from './song.js';
import { runBars } from './songprogress.js';
import { atOwnPace, pitchErrs } from './ownpace.js';

// All rules in one place: printed in the export (W2-D) and tuned after the first week of real data. Not verified on
// the FP-10 yet.
export const MASTERY = {
  enough: 6, // fewer completed attempts in a bucket: "Not enough data yet (n of 6)"
  cmpBig: 5, cmpBigNeed: 10, cmpSmall: 3, // first 5 / last 5 needs 10; with 6-9 it compares first 3 / last 3
  bands: { mid: 70, full: 90 },
  echoMs: 1500, echoPairMs: 250, // the chord struck again: 2+ of its keys within 250 ms (the matcher's chord window)
  graze: { holdMs: 80, vel: 8, nearMs: 60, semis: 2 },
  slip: 2,
  hes: { ratio: 2.5, minMs: 700, minEvents: 4 },
  sittingMin: 60, // a sitting = attempts with no gap over 60 minutes
  gap: { warmH: 1, coldH: 12 }, // under 1 h warm, 1-12 h break, 12 h and more cold
  coldSet: 3, // the first 3 completed attempts after a cold gap
  explore: 3, // Exploring until 3 completed Learn attempts
  improve: { min: 6, ratio: 0.6, n: 3 },
  consistent: { of: 5, clean: 4, sittings: 2 },
  ready: { pace: 0.7, last: 3 },
  verify: { passes: 2, full: 90, low: 70 },
  retainH: 20,
  attention: { worse: 1.5, worseMin: 1, stuck: 15, seamNeed: 2, seamOf: 3, dropFails: 2 },
  trips: { of: 5, bad: 3 }, // 0.72.0: 3 of the last 5 times through a bar with a stop or a wrong key: not Consistent or better
  timing: { ms: 80, beat: 0.15 }, // perform: early / late beyond max(80 ms, 15 % of a beat) (timing.js judges it)
  coord: { ms: 60, beat: 0.1 }, // perform: notes written together, hands more than max(60 ms, 10 % of a beat) apart
  spreadOk: 50, // chord spread up to 50 ms is normal, never an error
  // 0.43.0 progression (plan "Song practice upgrade" thread A): every gate and limit of the new bucket numbers
  prog: {
    window: 10, // the attempt strip and the depth series: the last 10 comparable attempts
    depthNeed: 4, // depth trend from 4 attempts (empty runs left out)
    timeNeed: 3, // time comparison from 3 finished attempts
    levelNeed: 5, // the current level from 5 finished attempts (explore left out)
    depthMove: 0.1, // the depth trend moves when the fitted line rises or falls by 10 % of the steps (at least 1 step)
    emptySteps: 1, emptyMs: 3000, // a stop at 0-1 steps, no wrong key, under 3 s: an empty start, neither a try nor a fail
    stopErrLast: 2, // a wrong key within the last 2 presses before a stop
    levelTol: 0.1, // back to a level: as few problem events and at most 10 % slower
    first: 3, sessionStart: 3, current: 5, // snapshot sizes
    noteOf: 5, noteNeed: 2, // a note with wrong keys in 2 of the last 5 attempts that reached it
    chordSpread: 120, // a chord pressed over more than 120 ms first to last key
    transNeed: 2, transMinMs: 2000, // a transition line needs 2 attempts and a pause of 2 s or more at one end
  },
};
// Stages of a run (plan "Song practice upgrade"): explore (first look: history and trouble spots only, never level,
// status or streak), practice (Learn after that), perform (in time). Runs without a stored stage are inferred by readSong.
export const RUN_STAGES = ['explore', 'practice', 'perform'];

const EPS = 1e-6;
const rb48 = (b) => Math.round(b * 48) / 48;
const median = (a) => { const s = a.filter((x) => x != null && isFinite(x)).sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
export const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const barIdx = (bs, beat) => { const i = bs.findIndex((b) => beat < b.t + b.len - EPS); return i < 0 ? bs.length - 1 : i; };
export const parseRange = (r) => { const m = /^(\d+)-(\d+)$/.exec(String(r || '')); return m ? [+m[1], +m[2]] : null; };

// Arrangement hash: FNV-1a over every note (onset, key, hand, length). A changed arrangement starts a new history.
export function songHash(song) {
  let h = 0x811c9dc5;
  const add = (s) => { for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } };
  for (const n of (song && song.notes) || []) add(rb48(n.t) + ':' + n.m + ':' + n.h + ':' + rb48(n.d || 0) + ';');
  return h.toString(36);
}

export const LEARN_MODES = ['notes', 'recall', 'learn'];
export const PERFORM_MODES = ['rhythm', 'perf'];
export function attemptKind(e) {
  if (!e) return 'legacy';
  if (e.kind === 'learn' || e.kind === 'perform' || e.kind === 'legacy') return e.kind;
  const mode = e.mode || 'notes';
  if (LEARN_MODES.includes(mode)) return e.lg || !e.mode ? 'legacy' : 'learn';
  if (PERFORM_MODES.includes(mode)) return typeof e.pass === 'boolean' ? 'perform' : 'legacy';
  return 'legacy';
}
export const attemptShown = (e) => (e && (e.shown === 0 || e.shown === 1) ? e.shown : e && (e.mode === 'recall' || e.mode === 'perf') ? 0 : 1);
export const tempoBand = (tempo) => (tempo >= MASTERY.bands.full ? 'full' : tempo >= MASTERY.bands.mid ? 'mid' : 'lo');
export const BAND_PCT = { lo: 0, mid: MASTERY.bands.mid, full: MASTERY.bands.full };

// An attempt stays out of every comparison: Hint or Listen, a lesson teaching step, a legacy run.
// end 'unjudged' (big check F2): a run the judge could not read; its keys are kept, it says nothing about him
export const counted = (e) => !!e && !e.hint && e.src !== 'teach' && e.end !== 'unjudged' && attemptKind(e) !== 'legacy';
export const completed = (e) => !!e && !e.ab;

// win (thread R: a beat window inside the bars) and join (thread F: the app sounded one hand) are appended only when set,
// so every key of a run without them stays as it was.
export function bucketKey(e, arr = e && e.arr) {
  const k = attemptKind(e);
  return [e.song, arr || '-', e.range, e.hands, k, attemptShown(e), k === 'perform' ? tempoBand(e.tempo || 0) : '-'].join('|')
    + (Array.isArray(e.win) && e.win.length === 2 ? '|' + rb48(e.win[0]) + '-' + rb48(e.win[1]) : '') + (e.join ? '|' + e.join : '');
}

// Steps of the attempt's bars and hands, by beat. ctx = { song, barList? }. Cached per song (reading 20 000 attempts
// slices each range once).
const smCache = new WeakMap();
function stepMap(e, ctx) {
  const r = parseRange(e.range);
  if (!ctx || !ctx.song || !r) return null;
  const bs = ctx.barList || bars(ctx.song);
  if (r[1] > bs.length) return null;
  let c = smCache.get(ctx.song);
  if (!c || c.bs !== bs) smCache.set(ctx.song, (c = { bs, m: new Map() }));
  const k = e.range + '|' + (e.hands || 'B') + '|' + (Array.isArray(e.win) ? e.win.join('-') : '');
  if (!c.m.has(k)) {
    const st = songSteps(winNotes(sliceNotes(ctx.song, r[0], r[1], e.hands || 'B', bs), e.win));
    const list = st.map((s) => ({ beat: rb48(s.t), ids: s.ids, bar: barIdx(bs, rb48(s.t)) }));
    const beats = [...new Set(list.map((x) => x.beat))].sort((a, b) => a - b);
    c.m.set(k, { bs, list, beats, idx: new Map(beats.map((b, i) => [b, i])) });
  }
  return c.m.get(k);
}

// Key rows in time order, held-over rows (result 2) left out; step = only rows with a step beat. Sorts only when needed.
function sortedRows(keys, step) {
  const rows = (keys || []).filter((k) => Array.isArray(k) && k[5] !== 2 && (!step || k[4] != null));
  for (let i = 1; i < rows.length; i++) if (rows[i][0] < rows[i - 1][0]) return rows.sort((a, b) => a[0] - b[0]);
  return rows;
}

// The events of one Learn attempt. Returns { events: [E], pace, gapMed } or null (no keys: thinned, or not Learn).
//   E = { beat, bar, ids, first, acc, right, wrong, slip, other, ahead, graze, echo, retries, hes, problem }
//   first = ms of the first press of the event (right or wrong), acc = ms of its last right press (accepted)
export function learnEvents(e, ctx = {}) {
  if (!e || !Array.isArray(e.keys) || !e.keys.length || !LEARN_MODES.includes(e.mode || 'notes')) return null;
  const sm = stepMap(e, ctx);
  const bs = sm ? sm.bs : ctx.barList || (ctx.song ? bars(ctx.song) : null);
  const ev = new Map(); // beat -> E
  const prs = new Map(); // beat -> presses of that step (kept off E: deleting a field later slows every read)
  const order = [];
  const mk = (beat, ids, bar) => {
    if (!ev.has(beat)) { ev.set(beat, { beat, bar: bar != null ? bar : bs ? barIdx(bs, beat) : null, ids: ids || [], first: null, acc: null, right: 0, wrong: 0, slip: 0, other: 0, ahead: 0, graze: 0, echo: 0, retries: 0, hes: 0, prep: null, db: null, spread: null, miss: [], problem: false }); prs.set(beat, []); order.push(beat); }
    return ev.get(beat);
  };
  if (sm) for (const s of sm.list) mk(s.beat, s.ids, s.bar);
  const rows = sortedRows(e.keys, true);
  // ids from the log when the song is not known: the keys that were right at that beat
  if (!sm) for (const k of rows) { const x = mk(rb48(k[4])); if (k[5] === 1 && !x.ids.includes(k[1])) x.ids.push(k[1]); }
  const beats = sm ? sm.beats : [...ev.keys()].sort((a, b) => a - b);
  const idxOf = sm ? sm.idx : new Map(beats.map((b, i) => [b, i]));
  const G = MASTERY.graze;
  for (const k of rows) {
    const [ms, m, vel, hold, b0, res] = k;
    const beat = rb48(b0);
    const x = ev.get(beat) || mk(beat);
    const i = idxOf.has(beat) ? idxOf.get(beat) : -1;
    const prev = i > 0 ? ev.get(beats[i - 1]) : null, next = i >= 0 && i + 1 < beats.length ? ev.get(beats[i + 1]) : null;
    const p = { ms, m, vel, up: hold == null ? Infinity : ms + hold, cls: 'right' };
    if (res === 3) p.cls = 'echo';
    else if (res === 0) {
      const touched = prs.get(x.beat).some((q) => q.cls !== 'echo' && q.cls !== 'graze');
      const cand = (q) => prev && prev.ids.length > 1 && prev.ids.includes(q[1]) && !x.ids.includes(q[1]) && prev.acc != null && q[0] - prev.acc <= MASTERY.echoMs;
      if (!touched && cand(k) && rows.some((q) => q !== k && q[1] !== m && (q[5] === 0 || q[5] === 3) && rb48(q[4]) === beat && Math.abs(q[0] - ms) <= MASTERY.echoPairMs && cand(q))) p.cls = 'echo';
      else if (((hold != null && hold < G.holdMs) || (vel || 64) < G.vel) && rows.some((q) => q[5] === 1 && rb48(q[4]) === beat && Math.abs(q[0] - ms) <= G.nearMs && Math.abs(q[1] - m) <= G.semis)) p.cls = 'graze';
      else if (next && next.ids.includes(m)) p.cls = 'ahead';
      else if (x.ids.length && Math.min(...x.ids.map((id) => Math.abs(id - m))) <= MASTERY.slip) p.cls = 'slip';
      else p.cls = 'other';
    }
    prs.get(x.beat).push(p);
    x[p.cls === 'right' ? 'right' : p.cls]++;
    // the written note a wrong key was meant for: the nearest key of the step (a chord: the closest one)
    if ((p.cls === 'slip' || p.cls === 'other') && x.ids.length) {
      const near = x.ids.reduce((a, id) => (Math.abs(id - m) < Math.abs(a - m) ? id : a), x.ids[0]);
      if (!x.miss.includes(near)) x.miss.push(near);
    }
    if (p.cls === 'right') x.acc = ms;
    if (p.cls !== 'echo' && p.cls !== 'graze' && x.first == null) x.first = ms;
  }
  // notes left out while the player went on (run field lo, 0.71.0): a mistake of that step, not a wrong note
  for (const [b, ids] of e.lo || []) { const x = ev.get(rb48(b)); if (x) { x.left = ids.length; for (const id of ids) if (!x.miss.includes(id)) x.miss.push(id); } }
  // retries: each new try after a wrong key (slip, other, ahead), or after every key of the event was up
  for (const x of ev.values()) {
    let tries = 0, bad = false, upAt = -Infinity, rights = [];
    for (const p of prs.get(x.beat)) {
      if (p.cls === 'echo' || p.cls === 'graze') continue;
      if (p.cls !== 'right') { if (!tries) tries = 1; bad = true; upAt = Math.max(upAt, p.up); continue; }
      if (!tries) tries = 1;
      else if (bad || upAt < p.ms) { tries++; rights = []; }
      bad = false;
      upAt = Math.max(upAt, p.up);
      rights.push(p.ms);
    }
    x.retries = Math.max(0, tries - 1);
    // spread: first to last right key of the try that was accepted, only for a step of 2+ keys (never part of prep)
    if (x.ids.length > 1 && rights.length > 1) x.spread = Math.max(...rights) - Math.min(...rights);
    x.wrong = x.slip + x.other;
  }
  // hesitations: the gap from the previous event's acceptance to this event's first press, per written beat
  const done = beats.map((b) => ev.get(b)).filter((x) => x.first != null && x.acc != null);
  const gaps = [];
  for (let i = 1; i < done.length; i++) {
    const db = done[i].beat - done[i - 1].beat, dt = done[i].first - done[i - 1].acc;
    // prep: from the previous step's acceptance to the first press of this one (ms), with the written beats between them
    if (db > EPS && done[i].beat === beats[idxOf.get(done[i - 1].beat) + 1]) { done[i].prep = Math.max(0, dt); done[i].db = Math.round(db * 1000) / 1000; }
    if (db > EPS && dt >= 0) gaps.push({ x: done[i], db, dt, r: dt / db });
  }
  const pr = median(gaps.map((g) => g.r));
  // a gap shorter than the written note at the piece's own tempo is no hesitation, however fast the other keys came (0.100.1)
  const full = ctx.song && ctx.song.bpm ? 60000 / ctx.song.bpm : 0;
  // A fragment of 2 or 3 steps (a short join) has no own pace to speak of: each gap is held against the written one at the
  // piece's tempo, or against the fastest other gap when he plays slower than written. Else a 2.6 s stop right on the
  // join passed as clean.
  const short = beats.length < MASTERY.hes.minEvents, own = !short && done.length >= MASTERY.hes.minEvents && gaps.length >= 3;
  if (own ? pr != null : short && full > 0) {
    for (const g of gaps) {
      const rest = own ? null : gaps.filter((o) => o !== g).map((o) => o.r);
      const pace = own ? pr : Math.max(full, rest.length ? Math.min(...rest) : 0);
      if (g.dt >= MASTERY.hes.minMs && g.dt >= MASTERY.hes.ratio * pace * g.db && g.dt > full * g.db) g.x.hes = Math.round(g.dt - (own ? pr : pace) * g.db);
    }
  }
  // A new try with no wrong key in it (a right key struck again, a chord tried key by key) is no mistake: the lesson
  // calls such a run clean, so the bar map does too (lessons check of 0.107.2). retries still says it happened.
  for (const x of ev.values()) x.problem = x.wrong > 0 || x.ahead > 0 || x.left > 0;
  // real pace: written beats over the time taken, as a share of the original tempo
  let pace = null;
  const orig = ctx.song && ctx.song.bpm ? ctx.song.bpm : e.bpm && e.tempo ? (e.bpm * 100) / e.tempo : null;
  if (done.length >= 2 && orig) {
    const span = done[done.length - 1].beat - done[0].beat, dt = done[done.length - 1].acc - done[0].first;
    if (span > EPS && dt > 0) pace = Math.round(((span * 60000) / orig / dt) * 1000) / 1000;
  }
  return { events: beats.map((b) => ev.get(b)), pace, gapMed: median(gaps.map((g) => g.dt)) };
}

// One attempt, read. ctx = { song (the piece or pattern variant the run was played on), barList? }.
// Returns A = { t, id, song, range, from, to, hands, mode, kind, shown, band, tempo, bucket, counted, done, clean, approx,
//   ms, pace, gapMed, problem, wrong, retries, hes, hesMs, ahead, echo, graze, missed, extra, timing, short, stops, coord,
//   sync, spread, pass, events, bars: { [bar]: { p problems, h hesitation ms or 0, ok, eye? (letters were open in this bar) } },
//   0.43.0 progression (thread A of the practice upgrade):
//   stage explore|practice|perform, stageInferred (no stored stage: readSong decides explore vs practice), lvl (counts
//   for level, status and streak: counted and not explore), end done|stopped|restarted|left|switched,
//   steps (of the range and hands), reached (steps accepted; a finished run = steps), depth reached / steps,
//   firstErr (steps before the first problem event; Learn with keys), empty (a stop at 0-1 steps, no wrong key, under 3 s,
//   or end 'choice': the sitting ended by his choice, 0.51.0),
//   stopErr (a wrong key within the last 2 presses before the stop), names hold|unknown (letters only while the eye was
//   held | not recorded), hints (stored rows or null), hintN, hintMs, hintSteps (steps accepted while the eye was open),
//   hintAfter [{ dt ms from release to the next press, right }], free (no eye hold in the whole run; one bar of it: freeIn(A, bar)),
//   noHintShare (steps accepted without letters / reached; null when names unknown), prepMed (median prep of steps
//   played without the eye) }
export function readAttempt(e, ctx = {}) {
  e = atOwnPace(e, ctx.song); // a run without a click stored before 0.74.0 is judged again as it is read; the row stays
  const r = parseRange(e.range) || [0, 0];
  const kind = attemptKind(e), shown = attemptShown(e);
  const arr = e.arr || ctx.arr || (ctx.song ? songHash(ctx.song) : null); // a run without a hash was played on the arrangement it is read with
  const A = {
    t: e.t || 0, id: attemptId(e), song: e.song, range: e.range, from: r[0], to: r[1], hands: e.hands, mode: e.mode || 'notes', kind, shown,
    band: kind === 'perform' ? tempoBand(e.tempo || 0) : null, tempo: e.tempo || 0, arr, bucket: bucketKey(e, arr),
    counted: counted(e), done: completed(e), clean: false, approx: false, ms: e.ms || 0, pace: null, gapMed: null,
    problem: 0, wrong: 0, retries: 0, hes: 0, hesMs: 0, ahead: 0, echo: 0, graze: 0, missed: 0, extra: 0, timing: 0, short: 0,
    stops: e.stops || 0, coord: 0, sync: (e.pf && e.pf.sync) ?? e.sync ?? null, spread: (e.pf && e.pf.spread) ?? e.spread ?? null, pass: typeof e.pass === 'boolean' ? e.pass : null, events: null, bars: {},
    gapH: e.gapH ?? null, src: e.src || null, lg: !!e.lg,
    stage: RUN_STAGES.includes(e.stage) ? e.stage : kind === 'perform' ? 'perform' : 'practice', stageInferred: !RUN_STAGES.includes(e.stage), lvl: false,
    end: e.end || (e.ab ? 'stopped' : 'done'), steps: null, reached: null, depth: null, firstErr: null, empty: false, stopErr: false,
    names: e.names || 'unknown', hints: Array.isArray(e.hints) ? e.hints : null, hintN: 0, hintMs: 0, hintSteps: 0, hintAfter: [], free: true,
    noHintShare: null, prepMed: null, win: Array.isArray(e.win) ? e.win : null, join: e.join || null,
  };
  const bs = ctx.barList || (ctx.song ? bars(ctx.song) : null);
  if (LEARN_MODES.includes(A.mode)) {
    const L = learnEvents(e, { ...ctx, barList: bs });
    if (L) {
      A.events = L.events; A.pace = L.pace; A.gapMed = L.gapMed;
      for (const x of L.events) {
        if (x.problem) A.problem++;
        A.wrong += x.wrong; A.retries += x.retries; A.ahead += x.ahead; A.echo += x.echo; A.graze += x.graze;
        if (x.hes) { A.hes++; A.hesMs += x.hes; }
      }
      A.coord = A.ahead;
      if (bs) {
        // bars played: every bar of a finished run; an abandoned run the bars before its stop, plus that bar with a mistake
        const stop = e.ab ? Math.max(r[0], Math.min(r[1] - 1, e.bar ?? r[0])) : r[1] - 1;
        for (let b = r[0]; b <= stop; b++) A.bars[b] = { p: 0, h: 0, ok: true };
        for (const x of L.events) {
          if (x.bar == null || !A.bars[x.bar]) continue;
          if (x.problem) A.bars[x.bar].p++;
          if (x.hes) A.bars[x.bar].h = Math.max(A.bars[x.bar].h, x.hes);
        }
        if (e.ab && A.bars[stop] && !A.bars[stop].p) delete A.bars[stop];
        for (const v of Object.values(A.bars)) v.ok = !v.p && !v.h;
      }
    } else {
      // no keys (thinned run, or none logged): the stored mistake count stands in for problem events
      A.approx = true;
      A.problem = A.wrong = e.errs || 0;
      if (bs) { const rbx = runBars(e, bs); if (rbx) for (const b of rbx.bars) A.bars[b] = { p: rbx.errs[b] || 0, h: 0, ok: !rbx.errs[b] }; }
    }
    A.clean = A.done && !A.problem && !A.hes;
  } else {
    const is = Array.isArray(e.rhythm) ? e.rhythm.filter((i) => i && i.what) : [];
    A.missed = is.filter((i) => i.what === 'miss').length;
    A.timing = is.filter((i) => /early|late/.test(i.what)).length;
    A.short = is.filter((i) => /short/.test(i.what)).length;
    A.extra = e.extra || 0;
    A.problem = is.length;
    A.coord = (e.pf && e.pf.syncOut) ?? e.coord ?? 0; // W1-B: onsets where the hands were more than the tolerance apart
    if (e.sc && e.sc.pace && A.tempo) A.pace = Math.round(e.sc.pace * A.tempo * 10) / 1000;
    if (bs) { const rbx = runBars(e, bs); if (rbx) for (const b of rbx.bars) A.bars[b] = { p: rbx.errs[b] || 0, h: 0, ok: !rbx.errs[b] }; }
    // bad: a stop or a wrong key in the bar (a note only early, late or let go early is neither): a bad time through it
    // for the honest word of the bar (0.74.0, as a Learn crossing; a right key played off its time is not a wrong key)
    if (bs && ctx.song) { const w = pitchErrs(e, bs, ctx.song); for (const i of is) if ((i.stop || i.what === 'wrong') && A.bars[i.bar]) A.bars[i.bar].bad = true; for (const b of Object.keys(w)) if (w[b] && A.bars[b]) A.bars[b].bad = true; }
    A.clean = A.done && A.pass === true;
  }
  progressFields(A, e, ctx);
  // a beat window (0.42.0): only bars it covers whole speak for a bar
  if (e.win) {
    A.win = e.win;
    if (bs) for (const b of Object.keys(A.bars)) { const B = bs[b]; if (!B || B.t < e.win[0] - EPS || B.t + B.len > e.win[1] + EPS) delete A.bars[b]; }
  }
  return A;
}

// Depth, stops and eye holds of a read attempt (A filled by readAttempt). Pure arithmetic over stored fields and keys.
function progressFields(A, e, ctx) {
  const P = MASTERY.prog;
  const sm = A.kind === 'learn' ? stepMap(e, ctx) : null;
  A.steps = e.steps || (sm ? sm.list.length : A.events ? A.events.length : null) || null;
  if (A.done) A.reached = A.steps;
  else if (e.step != null) A.reached = e.step;
  else if (A.events) A.reached = A.events.filter((x) => x.acc != null).length;
  if (A.steps && A.reached != null) A.depth = Math.round((Math.min(A.reached, A.steps) / A.steps) * 1000) / 1000;
  else if (A.done) A.depth = 1;
  if (A.events) {
    const lim = A.reached != null ? A.reached : A.events.length;
    const i = A.events.findIndex((x, j) => j < lim && x.problem);
    A.firstErr = i < 0 ? lim : i;
  }
  // presses in time order (held-over rows left out)
  const rows = sortedRows(e.keys, false);
  if (!A.done) {
    const wrongs = A.kind === 'learn' && A.events ? A.wrong + A.ahead : e.errs || 0;
    // 0.51.0 (plan "Guided learning"): a sitting ended by his choice (Finish now) is neither a try nor a fail
    A.empty = e.end === 'choice' || ((A.reached || 0) <= P.emptySteps && !wrongs && (e.ms || 0) < P.emptyMs);
    A.stopErr = rows.slice(-P.stopErrLast).some((k) => k[5] === 0);
  }
  // eye holds: [msFromStart, durMs, bar, beatInBar, stepIndex, [midis], hands]; same zero as the key rows
  const H = A.hints || [];
  const open = H.filter((h) => Array.isArray(h) && h[1] > 0).map((h) => [h[0], h[0] + h[1]]);
  A.hintN = open.length;
  A.hintMs = open.reduce((s, [a, b]) => s + (b - a), 0);
  A.free = !A.hintN;
  const inHold = (t) => open.some(([a, b]) => t >= a && t <= b);
  if (A.events) {
    A.hintSteps = A.events.filter((x) => x.acc != null && inHold(x.acc)).length;
    const preps = A.events.filter((x) => x.prep != null && !open.some(([a, b]) => a <= x.first && b >= x.first - x.prep)).map((x) => x.prep);
    A.prepMed = median(preps);
  }
  for (const [, b] of open) {
    const k = rows.find((r) => r[0] >= b);
    if (k) A.hintAfter.push({ dt: k[0] - b, right: k[5] === 1 || k[5] === 3, m: k[1] });
  }
  if (A.names === 'hold' && A.reached) A.noHintShare = Math.round(((A.reached - Math.min(A.reached, A.hintSteps)) / A.reached) * 1000) / 1000;
  // 0.72.0 (big check z03): a hold counts in the bar it was opened in and in every bar played while it was open, not in the whole run
  const bs = ctx.barList || (ctx.song ? bars(ctx.song) : null);
  for (const h of H) if (Array.isArray(h) && h[1] > 0 && A.bars[h[2]]) A.bars[h[2]].eye = 1;
  if (bs && open.length) for (const k of rows) { if (k[4] == null || !inHold(k[0])) continue; const b = A.bars[barIdx(bs, k[4])]; if (b) b.eye = 1; }
  A.lvl = A.counted && A.stage !== 'explore';
}
// One bar of a read attempt was played without the letters open in it.
export const freeIn = (A, bar) => !(A && A.bars && A.bars[bar] && A.bars[bar].eye);

// Ids: new attempts get time + random suffix; older runs are keyed by time + range + hands (merge by that, as today).
export const newAttemptId = (t, rnd = Math.random) => t.toString(36) + '-' + Math.floor(rnd() * 46656).toString(36).padStart(3, '0');
export const attemptId = (e) => (e && e.id) || (e ? (e.t || 0) + ':' + e.range + ':' + e.hands : '');

// The hours since the previous attempt on the same piece, hands and bars (any overlap), and the place in the cold set:
// 1-3 for the first three finished attempts after a gap of MASTERY.gap.coldH hours or more. log = prog.log (older runs).
export function gapInfo(log, e) {
  const r = parseRange(e.range);
  if (!r) return {};
  const over = (x) => { const q = parseRange(x.range); return !!q && q[0] < r[1] && r[0] < q[1]; };
  const chain = []; // newest first: attempts on these bars and hands until the first cold gap
  let gapH = null;
  let t = e.t;
  for (let i = (log || []).length - 1; i >= 0; i--) {
    const x = log[i];
    if (!x || x === e || x.song !== e.song || x.hands !== e.hands || x.hint || !over(x) || !(x.t < t + 1)) continue;
    const h = (t - x.t) / 3600000;
    if (gapH === null) gapH = Math.round(((e.t - x.t) / 3600000) * 100) / 100;
    if (h >= MASTERY.gap.coldH) { chain.push({ start: true }); break; }
    chain.push(x);
    t = x.t;
  }
  const out = gapH === null ? {} : { gapH };
  if (gapH === null || e.ab) return out;
  if (gapH >= MASTERY.gap.coldH) return { ...out, cold: 1 };
  if (!chain.length || !chain[chain.length - 1].start) return out;
  const n = chain.filter((x) => !x.start && !x.ab).length + 1;
  return n <= MASTERY.coldSet ? { ...out, cold: n } : out;
}
export const gapClass = (h) => (h == null ? null : h < MASTERY.gap.warmH ? 'warm' : h < MASTERY.gap.coldH ? 'break' : 'cold');

// Schema 3 fields added to a new run entry (songprogress.js runEntry spreads them; nothing existing is renamed).
// ctx = { song, barList?, rnd? }. Returns { id, kind, shown, arr, end, src, gapH?, cold?, pace?, ev?, es? }:
//   ev = problem events only, [[beat, wrong, retries, hesMs, classes 'w'|'a'|'g'|'e'...]]; es = totals per class.
export function attemptFields(log, e, ctx = {}) {
  const f = { id: e.id || newAttemptId(e.t || 0, ctx.rnd), kind: attemptKind(e), shown: attemptShown(e), end: e.end || (e.ab ? 'stopped' : 'done'), src: e.src || 'free' };
  if (ctx.song) f.arr = songHash(ctx.song);
  Object.assign(f, gapInfo(log, { ...e, ...f }));
  const A = readAttempt({ ...e, ...f }, ctx);
  if (A.pace != null) f.pace = A.pace;
  Object.assign(f, eventFields(A));
  return f;
}
// ev and es of a read Learn attempt (empty object when it has no events): ev = problem events only (and hesitations,
// echo, graze), [[beat, wrong, retries, hesMs, classes]], es = totals. Used for new runs and by the W2-D migration.
export function eventFields(A) {
  if (!A || !A.events) return {};
  return {
    ev: A.events.filter((x) => x.problem || x.hes || x.echo || x.graze).map((x) => [x.beat, x.wrong, x.retries, x.hes, (x.slip ? 's' : '') + (x.other ? 'o' : '') + (x.ahead ? 'a' : '') + (x.graze ? 'g' : '') + (x.echo ? 'e' : '')]),
    es: { p: A.problem, w: A.wrong, r: A.retries, h: A.hes, a: A.ahead, g: A.graze, e: A.echo },
  };
}
