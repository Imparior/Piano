// Mastery from attempts (plan "Learn vs Perform", stage W1-A). Pure: no DOM, no clock (callers pass now and a tz).
// Reads the attempts of attempts.js; never lifetime totals.
//
//   readSong(log, song, opts)      every logged attempt of one piece (or pattern variant), read, oldest first
//   bucketStats(list, opts)        one comparable bucket: first 5 / last 5, best 3 in a row, streaks, trends, tempo, days
//   barStatus(list, bar, hands)    status of one bar and hands: New .. Retained + attention flag and reasons
//   songStatus(list, song, opts)   every bar and hands; fragment(from, to, hands) = the lowest bar
//   retention(list, opts)          cold set against the sitting before: four lines, each only with data
//   trouble(list, song, opts)      trouble bars, beats and seams; apart fine / together not; was hard, now steady;
//                                  0.43.0: notes, hesitation beats, chords, eye-hold spots, restart spots
//   transitions(list, song, opts)  the pause before each step over the attempts: first vs latest
//   insights(stats, trans, trouble) up to 3 short lines of fact, each only past its sample gate
// Explore runs (stage, plan "Song practice upgrade") feed history and trouble spots only: never a level, status or streak.
//
// Statuses (MASTERY in attempts.js holds every number):
//   new         no attempt on the bar
//   exploring   fewer than 3 finished Learn attempts
//   learning    3 or more
//   improving   6 or more, and problem events in the last 3 at most 60 % of the first 3 (or of the 3 before them)
//   consistent  4 of the last 5 finished Learn attempts clean, the clean ones from at least 2 sittings; clean here means
//               also without an eye hold in this bar (0.43.0, per bar since 0.72.0; runs before the eye button count as before)
//   ready       consistent, and the real pace of the last 3 clean ones at least 70 % of the original tempo
//   verified    2 Perform passes of the bar in separate attempts at 90 % tempo or more (at 70-89 %: verified, at: 70);
//               independent of the Learn stage. "From memory" is a mark (mem), not a condition (Viktor 2026-12-13).
//   retained    verified, and a cold Perform attempt (12 h+ after the attempt before it) passed 20 h+ after verification
// Down: after verification two failed Perform attempts in a row, or a failed cold one: back to consistent, attention.
// A Perform attempt passes a bar when it was finished and none of its issues fell in the bar.
// An honest word (0.72.0, big check z05, Viktor 2026-12-23): a bar with a stop or a wrong key in 3 of the last 5 times he
// played through it is not Consistent or better, whatever the finished tries say: Improving, attention 'trips'. Counted for
// this are broken-off tries too (up to the bar where he broke off, that one only when something went wrong in it: Restart
// alone is no failed try) and the first tries on a new range (explore). Perform: a pass of the bar is a good time through;
// a finished one with a stop or a wrong key in the bar is a bad one (0.74.0: before that, runs without the click were
// judged wrong and did not count); early, late or let go alone is neither.
// Attention (orange, a flag on any stage): last 5 Learn worse than the 5 before by half or more; 15 finished attempts
// without reaching improving; a stop into the bar in 2 of the last 3 Learn runs that crossed into it; the last cold
// attempt failed; both hands two stages under each hand alone (when each hand alone is consistent or better);
// slipped from verified. Statuses recommend only: nothing is locked.

import { MASTERY, freeIn, readAttempt, mean, songHash } from './attempts.js';
import { bars } from './song.js';
import { dayOf } from './session.js';

export const STATUSES = ['new', 'exploring', 'learning', 'improving', 'consistent', 'ready', 'verified', 'retained'];
export const STATUS_NAME = { new: 'New', exploring: 'Exploring', learning: 'Learning', improving: 'Improving', consistent: 'Consistent', ready: 'Performance ready', verified: 'Verified', retained: 'Retained' };
// Map colours of the plan: grey not started, blue learning, green steady; orange comes from the attention flag.
export const STATUS_COLOR = { new: 'grey', exploring: 'blue', learning: 'blue', improving: 'blue', consistent: 'green', ready: 'green', verified: 'green', retained: 'green' };
const rank = (s) => STATUSES.indexOf(s);

// readAttempt of one log entry, kept while the entry and the arrangement stay the same (0.62.4, "the app hangs" on the
// Fold): the song screen and a lesson read the whole log of the piece several times after every try (bar statuses, seams,
// the planner); with ~1000 runs of Shchedryk each read took 0.1-0.3 s on the phone. A logged entry only changes when its
// keys are thinned (thinLog: new keys array, thin = 1); the fingerprint below catches that and any other in-place change
// that matters (end, stage, hints, hold times). Each caller gets its own shallow copy (inferStages sets stage and lvl on the copies).
const memo = new WeakMap();
// (keys released after a run ended get their hold time in place, in the same array: the hold sum catches that)
const holdSum = (keys) => { let a = 0; if (Array.isArray(keys)) for (const r of keys) if (r && r[3] != null) a += 1 + r[3]; return a; };
const fpOf = (e, ck) => ck + '|' + (e.keys ? e.keys.length + ':' + holdSum(e.keys) : -1) + '|' + (e.thin || 0) + '|' + (e.end || '') + '|' + (e.stage || '') + '|' + (e.ab || 0) + '|' + (Array.isArray(e.hints) ? e.hints.length : -1) + '|' + (e.ms || 0);
function readMemo(e, ctx, ck) {
  if (typeof e !== 'object') return readAttempt(e, ctx);
  const fp = fpOf(e, ck), m = memo.get(e);
  if (m && m.fp === fp && m.keys === e.keys) return { ...m.A };
  const A = readAttempt(e, ctx);
  memo.set(e, { fp, keys: e.keys, A: { ...A } });
  return A;
}

// Every attempt of one piece, read, oldest first. opts = { id (log song id, default song.id), barList?, all: keep
// uncounted ones too (default false) }. Attempts of another arrangement (arr differs) are left out.
export function readSong(log, song, opts = {}) {
  const id = opts.id || song.id, barList = opts.barList || bars(song), arr = songHash(song);
  const ck = arr + '|' + barList.map((b) => b.t + ':' + b.len).join(',');
  const out = [];
  for (const e of log || []) {
    if (!e || e.song !== id || (e.arr && e.arr !== arr)) continue;
    const A = readMemo(e, { song, barList, arr }, ck);
    if (opts.all || A.counted) out.push(A);
  }
  out.sort((a, b) => a.t - b.t);
  inferStages(out);
  return out;
}

// Runs without a stored stage (everything before the stage switch): the Learn runs of a bucket before its first finished
// counted run are explore, that run and later ones practice; timed runs are perform. Marked stageInferred. Oldest first, in place.
export function inferStages(list) {
  const seen = new Set();
  for (const a of list) {
    if (a.done && a.counted) seen.add(a.bucket); // the first finished run is practice: it ends the first look
    if (a.stageInferred && a.kind !== 'perform') a.stage = seen.has(a.bucket) ? 'practice' : 'explore';
    a.lvl = a.counted && a.stage !== 'explore';
  }
  return list;
}

// Sittings: attempts with no gap over MASTERY.sittingMin minutes. Returns the sitting index per attempt (same order).
export function sittings(list) {
  let s = 0, last = null;
  return list.map((a) => { if (last !== null && a.t - last > MASTERY.sittingMin * 60000) s++; last = a.t + (a.ms || 0); return s; });
}

const avg = (xs, f) => { const v = mean(xs.map(f)); return v == null ? null : Math.round(v * 100) / 100; };
const sideOf = (xs) => (xs.length ? { n: xs.length, problem: avg(xs, (a) => a.problem), wrong: avg(xs, (a) => a.wrong), retries: avg(xs, (a) => a.retries), hes: avg(xs, (a) => a.hes), ms: Math.round(mean(xs.map((a) => a.ms))), gap: avg(xs.filter((a) => a.gapMed != null), (a) => a.gapMed) } : null);

// One comparable bucket (attempts with one bucket key; pass them oldest first). opts = { tz (minutes or function),
// others: every attempt of the piece (readSong), for afterSwitch }.
// Level numbers count only attempts with lvl (counted, not explore); history numbers (attempts, abandoned, window,
// depth, completion) count explore too.
//   enough   finished attempts >= MASTERY.enough;  need = how many there are of that
//   cmp      5 (first 5 / last 5), 3 (6-9 attempts: first 3 / last 3) or 0 (not enough data)
//   best3    the 3 finished attempts in a row with the fewest problem events: { at (index among finished), problem, ms }
//   streak, bestStreak   clean finished attempts in a row (an abandoned attempt with a mistake breaks it)
//   trend    per finished attempt: problem events, duration ms, median gap between events (Learn)
//   tempo    highest set tempo % of a passed Perform attempt (perform buckets), confirmed when passed twice
// 0.43.0 (thread A of the practice upgrade), every gate in MASTERY.prog:
//   window   the last 10 attempts, oldest first: { id, t, done, stage, depth, reached, steps, problem, ms, hints, end, empty, stopErr, firstErr, clean }
//   gates    { depth, time, level }: { need, have, ok } (depth: attempts without empty ones; time and level: finished)
//   depth    { steps, series (reached, last 10 non-empty), dir up|flat|down|null, slope (steps per attempt), max,
//            prevMax (the best before the latest attempt), newMax (the latest attempt went further than ever) }
//   completion { done, tries (attempts without empty ones), share, empty }
//   firstErr { series, dir }
//   row      { done (finished in a row at the end), stopsBefore (stops just before that row), clean (clean in a row at the end) }
//   time     { first, last (ms of the first and the latest finished attempt), pct (change, negative = faster), n }
//   snapshots { first (the first 3 attempts), sessionStart (first 3 of the latest sitting), bestStable (best 3 in a row),
//            current (last 5 finished), betweenSessions ({ gapH, before: last 3 finished of the sitting before, after: the
//            first finished of this one }) }
//   nextDayFirst  the first attempt after the latest gap of 12 h+: { gapH, a, before }
//   backToBest    { level (best 3), n (finished attempts of the latest sitting until that level again, null not yet), of }
//   afterSwitch   { n (finished attempts until the level held before another bucket was played in the same sitting),
//            of, level, other (bucket key played in between) }
//   hints    { known (attempts with recorded eye state), perTry, share (steps without letters), series, prep (prepMed series) }
export function bucketStats(list, opts = {}) {
  const P = MASTERY.prog;
  const hist = list.filter((a) => a.counted);
  const all = hist.filter((a) => a.lvl !== false && a.stage !== 'explore');
  const fin = all.filter((a) => a.done);
  const ab = hist.filter((a) => !a.done);
  const n = fin.length;
  const cmp = n >= MASTERY.cmpBigNeed ? MASTERY.cmpBig : n >= MASTERY.enough ? MASTERY.cmpSmall : 0;
  let streak = 0, best = 0;
  for (const a of all) {
    if (a.empty) continue; // an empty start or a sitting ended by choice breaks no streak
    if (a.done && a.clean) { streak++; best = Math.max(best, streak); } else if (a.done || a.problem) streak = 0;
  }
  let best3 = null;
  for (let i = 0; i + 3 <= n; i++) {
    const w = fin.slice(i, i + 3), p = w.reduce((s, a) => s + a.problem, 0) / 3, ms = mean(w.map((a) => a.ms));
    if (!best3 || p < best3.problem || (p === best3.problem && ms < best3.ms)) best3 = { at: i, problem: Math.round(p * 100) / 100, ms: Math.round(ms), t: w[2].t };
  }
  const passes = {};
  for (const a of fin) if (a.kind === 'perform' && a.pass) passes[a.tempo] = (passes[a.tempo] || 0) + 1;
  const tps = Object.keys(passes).map(Number);
  const confirmed = tps.filter((t) => tps.filter((u) => u >= t).reduce((s, u) => s + passes[u], 0) >= MASTERY.verify.passes);
  const days = new Set(hist.map((a) => dayOf(a.t, opts.tz || 0)));
  // history: depth, stops, completion
  const real = hist.filter((a) => !a.empty);
  const win = hist.slice(-P.window);
  const dSeries = real.slice(-P.window).map((a) => a.reached ?? null).filter((x) => x != null);
  const steps = hist.reduce((m, a) => Math.max(m, a.steps || 0), 0) || null;
  const reach = hist.filter((a) => a.reached != null);
  const max = reach.length ? Math.max(...reach.map((a) => a.reached)) : null;
  const prevMax = reach.length > 1 ? Math.max(...reach.slice(0, -1).map((a) => a.reached)) : null;
  const lastR = reach.length ? reach[reach.length - 1] : null;
  const dTrend = trendOf(dSeries, steps, P.depthNeed);
  const feSeries = real.slice(-P.window).map((a) => a.firstErr).filter((x) => x != null);
  // the row of finished attempts at the end (empty starts do not break it) and the stops right before it
  let rowDone = 0, stopsBefore = 0, rowClean = 0, i = all.length - 1;
  const tail = hist.filter((a) => !a.empty);
  for (i = tail.length - 1; i >= 0 && tail[i].done && tail[i].lvl !== false; i--) rowDone++;
  for (; i >= 0 && !tail[i].done; i--) stopsBefore++;
  for (let j = fin.length - 1; j >= 0 && fin[j].clean; j--) rowClean++;
  rowClean = Math.min(rowClean, rowDone);
  const time = n >= P.timeNeed ? { first: fin[0].ms, last: fin[n - 1].ms, pct: fin[0].ms ? Math.round(((fin[n - 1].ms - fin[0].ms) / fin[0].ms) * 100) : null, n } : null;
  // sittings over the whole bucket history
  const sit = sittings(hist), cur = sit.length ? sit[sit.length - 1] : 0;
  const inCur = hist.filter((_, j) => sit[j] === cur);
  const prevSit = (() => { for (let s = cur - 1; s >= 0; s--) { const xs = hist.filter((a, j) => sit[j] === s && a.done && a.lvl !== false && a.stage !== 'explore'); if (xs.length) return xs; } return null; })();
  const curFin = inCur.filter((a) => a.done && a.lvl !== false && a.stage !== 'explore');
  const snapshots = {
    first: snap(hist.slice(0, P.first)),
    sessionStart: cur > 0 ? snap(inCur.slice(0, P.sessionStart)) : null,
    bestStable: best3,
    current: n ? snap(fin.slice(-P.current)) : null,
    betweenSessions: prevSit && curFin.length ? { gapH: Math.round(((curFin[0].t - (prevSit[prevSit.length - 1].t + (prevSit[prevSit.length - 1].ms || 0))) / 3600000) * 10) / 10, before: snap(prevSit.slice(-3)), after: snap(curFin.slice(0, 1)) } : null,
  };
  // the first attempt after the latest gap of 12 h or more
  let nextDayFirst = null;
  for (let j = hist.length - 1; j > 0; j--) {
    const gap = (hist[j].t - (hist[j - 1].t + (hist[j - 1].ms || 0))) / 3600000;
    if (gap >= MASTERY.gap.coldH) {
      const before = hist.slice(0, j).filter((a) => a.done && a.lvl !== false && a.stage !== 'explore').slice(-3);
      nextDayFirst = { gapH: Math.round(gap * 10) / 10, a: snap([hist[j]]), before: before.length ? snap(before) : null };
      break;
    }
  }
  // back to the best 3 level in the latest sitting (when that level was set in an earlier one)
  let backToBest = null;
  if (best3 && cur > 0 && best3.t < (inCur[0] || {}).t) {
    const k = curFin.findIndex((a) => atLevel(a, best3));
    backToBest = { level: { problem: best3.problem, ms: best3.ms }, n: k < 0 ? null : k + 1, of: curFin.length };
  }
  return {
    attempts: hist.length, completed: n, abandoned: ab.length, activeMs: hist.reduce((s, a) => s + (a.ms || 0), 0),
    enough: n >= MASTERY.enough, need: MASTERY.enough, have: n,
    cmp, first: cmp ? sideOf(fin.slice(0, cmp)) : null, last: cmp ? sideOf(fin.slice(-cmp)) : null,
    best3, streak, bestStreak: best,
    trend: { problem: fin.map((a) => a.problem), ms: fin.map((a) => a.ms), gap: fin.map((a) => a.gapMed) },
    tempo: tps.length ? Math.max(...tps) : null, tempoConfirmed: confirmed.length ? Math.max(...confirmed) : null,
    lastT: hist.length ? hist[hist.length - 1].t : null, days: days.size,
    window: win.map((a) => ({ id: a.id, t: a.t, done: a.done, stage: a.stage, depth: a.depth, reached: a.reached, steps: a.steps, problem: a.problem, ms: a.ms, hints: a.names === 'unknown' || a.names === 'on' ? null : a.hintN, end: a.end, empty: a.empty, stopErr: a.stopErr, firstErr: a.firstErr, clean: a.clean })),
    gates: { depth: gate(real.length, P.depthNeed), time: gate(n, P.timeNeed), level: gate(n, P.levelNeed) },
    depth: { steps, series: dSeries, dir: dTrend.dir, slope: dTrend.slope, max, prevMax, newMax: !!lastR && prevMax != null && lastR.reached > prevMax },
    completion: { done: hist.filter((a) => a.done).length, tries: real.length, share: real.length ? Math.round((real.filter((a) => a.done).length / real.length) * 1000) / 1000 : null, empty: hist.length - real.length },
    firstErr: { series: feSeries, dir: trendOf(feSeries, steps, P.depthNeed).dir },
    row: { done: rowDone, stopsBefore: rowDone ? stopsBefore : 0, clean: rowClean },
    time, snapshots, nextDayFirst, backToBest,
    afterSwitch: opts.others ? afterSwitch(hist, opts.others) : null,
    hints: hintStats(hist.slice(-P.window)),
  };
}
const gate = (have, need) => ({ need, have, ok: have >= need });
// a short summary of some attempts: { n, done, problem, ms, depth }
function snap(xs) {
  if (!xs || !xs.length) return null;
  const f = xs.filter((a) => a.done);
  return { n: xs.length, done: f.length, problem: f.length ? avg(f, (a) => a.problem) : null, ms: f.length ? Math.round(mean(f.map((a) => a.ms))) : null, depth: avg(xs.filter((a) => a.depth != null), (a) => a.depth) };
}
// An attempt is at a level when finished with no more problem events and at most levelTol slower.
const atLevel = (a, lv) => a.done && a.problem <= lv.problem + 1e-9 && a.ms <= lv.ms * (1 + MASTERY.prog.levelTol);
// Direction of a series (least squares over the attempt index): moves when the line rises or falls by depthMove of the
// steps (at least one step) from first to last attempt. null under the sample gate.
function trendOf(xs, steps, need) {
  if (xs.length < need) return { dir: null, slope: null };
  const k = xs.length, mx = (k - 1) / 2, my = mean(xs);
  let sxy = 0, sxx = 0;
  xs.forEach((y, x) => { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; });
  const slope = sxx ? sxy / sxx : 0, move = slope * (k - 1), lim = Math.max(1, MASTERY.prog.depthMove * (steps || 0));
  return { dir: move >= lim ? 'up' : move <= -lim ? 'down' : 'flat', slope: Math.round(slope * 100) / 100 };
}
// Finished attempts the bucket took, after another bucket of the piece was played in the same sitting, to get back to
// the level of its last 3 finished attempts before that. list = the bucket (oldest first), others = the whole piece.
export function afterSwitch(list, others) {
  const L = list.filter((a) => a.counted);
  for (let j = L.length - 1; j > 0; j--) {
    const a0 = L[j - 1], a1 = L[j];
    if ((a1.t - (a0.t + (a0.ms || 0))) / 60000 > MASTERY.sittingMin) continue;
    const mid = others.find((o) => o.counted && o.bucket !== a1.bucket && o.t > a0.t && o.t < a1.t);
    if (!mid) continue;
    const before = L.slice(0, j).filter((a) => a.done && a.stage !== 'explore').slice(-3);
    if (!before.length) return null;
    const level = { problem: avg(before, (a) => a.problem), ms: Math.round(mean(before.map((a) => a.ms))) };
    const after = L.slice(j).filter((a) => a.done);
    const k = after.findIndex((a) => atLevel(a, level));
    return { n: k < 0 ? null : k + 1, of: after.length, level, other: mid.bucket, t: a1.t };
  }
  return null;
}
// Eye holds over some attempts (only those with a recorded eye state).
function hintStats(xs) {
  const k = xs.filter((a) => a.names !== 'unknown' && a.names !== 'on');
  const reached = k.reduce((s, a) => s + (a.reached || 0), 0);
  return {
    known: k.length, unknown: xs.length - k.length,
    perTry: k.length ? avg(k, (a) => a.hintN) : null,
    share: reached ? Math.round(((reached - k.reduce((s, a) => s + Math.min(a.reached || 0, a.hintSteps), 0)) / reached) * 1000) / 1000 : null,
    series: k.map((a) => a.hintN), prep: xs.map((a) => a.prepMed),
  };
}
// Group attempts by bucket key: Map key -> [A] (oldest first).
export function buckets(list) {
  const m = new Map();
  for (const a of list) { if (!a.counted) continue; if (!m.has(a.bucket)) m.set(a.bucket, []); m.get(a.bucket).push(a); }
  return m;
}

// The results of one bar and hands, oldest first: [{ a (attempt), kind, p, h, ok, free (no eye hold in this bar), cross (the run
// entered the bar from the bar before) }]. Explore runs only with hist (trouble spots), never for a status.
function barResults(list, bar, hands, hist = false) {
  const out = [];
  for (const a of list) {
    if (!a.counted || a.hands !== hands || !a.bars[bar] || (!hist && a.stage === 'explore')) continue;
    out.push({ a, kind: a.kind, p: a.bars[bar].p, bad: !!a.bars[bar].bad, h: a.bars[bar].h, ok: a.bars[bar].ok, free: freeIn(a, bar), cross: a.from < bar });
  }
  return out;
}

// The last times through a bar, newest last: true = a stop or a wrong key in it (rule: An honest word, above).
function lastTimes(list, bar, hands) {
  const out = [];
  for (const x of barResults(list, bar, hands, true)) {
    if (x.kind === 'learn') { if (!x.a.empty) out.push(!x.ok); }
    else if (x.kind === 'perform' && x.a.done && (!x.p || x.bad)) out.push(x.bad); // timing slips alone: neither
  }
  return out.slice(-MASTERY.trips.of);
}

// Status of one bar and hands. Returns { status, at (verified band: 90 | 70), mem (a pass from memory), attention: bool,
// reasons: [code], learn: finished Learn results, passes, why (one line for the panel), next (the rule for the next status) }.
// reasons: worse | stuck | seam | cold | slipped | trips (hands is added by songStatus).
export function barStatus(list, bar, hands) {
  const R = barResults(list, bar, hands);
  const L = R.filter((x) => x.kind === 'learn' && x.a.done);
  const reasons = [];
  if (!R.length) return { status: 'new', attention: false, reasons, learn: 0, passes: 0, why: 'Not played yet.', next: 'Play it once in Learn.' };
  // Learn stage
  let st = L.length >= MASTERY.explore ? 'learning' : 'exploring';
  const k = MASTERY.improve.n;
  if (L.length >= MASTERY.improve.min) {
    const lastP = L.slice(-k).reduce((s, x) => s + x.p, 0);
    const base = [L.slice(0, k), L.slice(-2 * k, -k)].map((w) => w.reduce((s, x) => s + x.p, 0));
    if (base.some((b) => b > 0 && lastP <= MASTERY.improve.ratio * b)) st = 'improving';
  }
  const C = MASTERY.consistent;
  const last5 = L.slice(-C.of);
  const cleanLast = last5.filter((x) => x.ok && x.free); // 0.43.0: a clean run with an eye hold is not clean for Consistent+
  const sitOf = new Map();
  { const all = list.filter((a) => a.counted && a.stage !== 'explore'); const s = sittings(all); all.forEach((a, i) => sitOf.set(a, s[i])); }
  // 0.50.3: the two sittings are looked for among ALL clean tries of the bar, not only the last five (10 clean tries today
  // and 10 more tomorrow are two sittings; 20 clean tries in one sitting are still one).
  const cleanAll = L.filter((x) => x.ok && x.free);
  if (last5.length >= C.of && cleanLast.length >= C.clean && new Set(cleanAll.map((x) => sitOf.get(x.a))).size >= C.sittings) {
    st = 'consistent';
    const lc = L.filter((x) => x.ok && x.free).slice(-MASTERY.ready.last);
    if (lc.length >= MASTERY.ready.last && lc.every((x) => x.a.pace != null && x.a.pace >= MASTERY.ready.pace)) st = 'ready';
  }
  // Perform: verification state machine, oldest first
  const P = R.filter((x) => x.kind === 'perform');
  let pass = { full: 0, low: 0 }, verified = 0, vAt = 0, retained = 0, retH = 0, fails = 0, slipped = false, mem = false, lastCold = null;
  const prevT = (x) => { const i = R.indexOf(x); return i > 0 ? R[i - 1].a.t : null; };
  for (const x of P) {
    const cold = prevT(x) != null && (x.a.t - prevT(x)) / 3600000 >= MASTERY.gap.coldH;
    const ok = x.a.done && !x.p;
    if (cold) lastCold = ok;
    if (ok) {
      fails = 0;
      if (x.a.tempo >= MASTERY.verify.full) pass.full++;
      if (x.a.tempo >= MASTERY.verify.low) pass.low++;
      if (!x.a.shown) mem = true;
      const v = pass.full >= MASTERY.verify.passes ? 90 : pass.low >= MASTERY.verify.passes ? 70 : 0;
      if (v > verified) { verified = v; vAt = x.a.t; slipped = false; }
      if (verified && cold && x.a.t - vAt >= MASTERY.retainH * 3600000) { retained = 1; retH = Math.max(retH, Math.round((x.a.t - prevT(x)) / 3600000)); }
    } else if (x.a.done || x.p) {
      fails++;
      if (verified && (fails >= MASTERY.attention.dropFails || cold)) { verified = 0; retained = 0; pass = { full: 0, low: 0 }; slipped = true; fails = 0; }
    }
  }
  // 0.50.3: Improving (last 3 against the first 3) and Worse (last 5 against the 5 before) cannot both be shown: when the
  // latest tries are worse, the bar is Learning and carries the one "worse" message.
  const A = MASTERY.attention;
  let worse = false;
  if (L.length >= 10) {
    const a = mean(L.slice(-5).map((x) => x.p)), b = mean(L.slice(-10, -5).map((x) => x.p));
    worse = a >= A.worseMin && a >= A.worse * Math.max(b, 0.5);
  }
  if (worse && st === 'improving') st = 'learning';
  let status = st;
  if (verified) status = retained ? 'retained' : 'verified';
  else if (slipped && rank(status) < rank('consistent')) status = 'consistent';
  const times = lastTimes(list, bar, hands), bad = times.filter(Boolean).length;
  const trips = bad >= MASTERY.trips.bad && rank(status) >= rank('consistent');
  if (trips) { status = 'improving'; verified = 0; retained = 0; }
  // attention
  // an old failed Perform pass says nothing about a bar played clean the last 5 times after it (0.100.1: bars 1-8 stayed
  // orange for ten days over 9 clean whole runs of 9, only another Perform pass could clear the mark)
  const lastBad = P.reduce((t, x) => (x.a.done && !x.p ? t : Math.max(t, x.a.t)), 0);
  const since = L.filter((x) => x.a.t > lastBad).slice(-C.of);
  if (since.length >= C.of && since.every((x) => x.ok)) { slipped = false; lastCold = null; }
  if (slipped) reasons.push('slipped');
  if (worse) reasons.push('worse');
  // 0.50.3: clean tries are never "stuck": 4 of the last 5 clean means the bar is only waiting for its second sitting.
  if (L.length >= A.stuck && rank(st) < rank('improving') && cleanLast.length < C.clean) reasons.push('stuck');
  const crossed = R.filter((x) => x.kind === 'learn' && x.cross).slice(-A.seamOf);
  if (crossed.filter((x) => x.h > 0).length >= A.seamNeed) reasons.push('seam');
  if (lastCold === false) reasons.push('cold');
  if (trips) reasons.push('trips');
  const why = trips ? `${bad} of the last ${times.length} times through it had a stop or a wrong key.` : verified ? `Passed in Perform ${verified === 90 ? 'at 90 % or more' : 'at 70-89 %'}${retained ? ', and again after ' + retH + ' h' : ''}.`
    : `${L.length} finished in Learn, ${cleanLast.length} of the last ${last5.length} clean.`;
  return { status, at: verified || null, mem, retH: retained ? retH : null, attention: reasons.length > 0, reasons, learn: L.length, passes: pass.full, why, next: trips ? `Play through it without a stop or a wrong key: at least ${MASTERY.trips.of - MASTERY.trips.bad + 1} of the last ${MASTERY.trips.of} times (now ${times.length - bad}).` : nextRule(status, { L, last5, cleanLast, pass, verified }) };
}

function nextRule(status, { L, cleanLast, pass, verified }) {
  switch (status) {
    case 'new': return 'Play it once in Learn.';
    case 'exploring': return `${MASTERY.explore - L.length} more finished in Learn.`;
    case 'learning': return L.length < MASTERY.improve.min ? `${MASTERY.improve.min - L.length} more finished in Learn to see the trend.` : 'Fewer problem notes in the last 3 than in the first 3.';
    case 'improving': return `${MASTERY.consistent.clean} of the last ${MASTERY.consistent.of} clean in Learn, over two sittings (now ${cleanLast.length}).`;
    case 'consistent': return `The last ${MASTERY.ready.last} clean ones at ${Math.round(MASTERY.ready.pace * 100)} % of the tempo or faster.`;
    case 'ready': return `${Math.max(0, MASTERY.verify.passes - pass.full)} Perform passes at 90 % tempo.`;
    case 'verified': return verified === 70 ? `${Math.max(0, MASTERY.verify.passes - pass.full)} Perform passes at 90 % tempo, or a pass after ${MASTERY.retainH} h.` : `A Perform pass after a break of ${MASTERY.retainH} h or more.`;
    default: return 'Keep it: a Perform pass now and then.';
  }
}

// Every bar and hands of a piece. hands = list of hands to read (default R, L and B when the piece has both).
// Returns { bars: [{ bar, R?, L?, B? }], fragment(from, to, hands) -> { status, attention, reasons, bars: [i] } }.
export function songStatus(list, song, opts = {}) {
  const bs = opts.barList || bars(song);
  const has = (h) => song.notes.some((n) => n.h === h);
  const hs = opts.hands || [...(has('R') ? ['R'] : []), ...(has('L') ? ['L'] : []), ...(has('R') && has('L') ? ['B'] : [])];
  const out = bs.map((b, i) => {
    const o = { bar: i };
    for (const h of hs) o[h] = barStatus(list, i, h);
    if (o.B && o.R && o.L) {
      const lone = Math.min(rank(o.R.status), rank(o.L.status));
      if (lone >= rank('consistent') && rank(o.B.status) <= lone - 2) { o.B.reasons.push('hands'); o.B.attention = true; }
    }
    return o;
  });
  const fragment = (from, to, hands) => {
    let low = null;
    const why = new Set(), att = [];
    for (let b = from; b < to && b < out.length; b++) {
      const x = out[b][hands];
      if (!x) continue;
      if (!low || rank(x.status) < rank(low.status)) low = x;
      if (x.attention) { att.push(b); x.reasons.forEach((r) => why.add(r)); }
    }
    return { status: low ? low.status : 'new', attention: att.length > 0, reasons: [...why], bars: att };
  };
  return { bars: out, fragment };
}

// Retention of one bucket (or any list of comparable attempts, oldest first). The gap is real hours, not dates.
// Returns null without two sittings, else { gapH, cls warm|break|cold, before: last 5 of the sitting before,
// coldSet: first 3 of this sitting (only after a cold gap), now: last 5 of this sitting (when it has more than 3),
// recovery: finished attempts this sitting took to get back to the sitting before's level (null: not yet),
// inSession: { first, last } of this sitting, between: { before, now } }. Each side = { n, problem, wrong, ms }.
export function retention(list) {
  const fin = list.filter((a) => a.counted && a.done && a.stage !== 'explore');
  if (!fin.length) return null;
  const s = sittings(fin), cur = s[s.length - 1];
  const now = fin.filter((_, i) => s[i] === cur), prev = fin.filter((_, i) => s[i] === cur - 1);
  if (!prev.length) return null;
  const last = prev[prev.length - 1], gapH = Math.round(((now[0].t - (last.t + (last.ms || 0))) / 3600000) * 10) / 10;
  const cls = gapH < MASTERY.gap.warmH ? 'warm' : gapH < MASTERY.gap.coldH ? 'break' : 'cold';
  const before = sideOf(prev.slice(-MASTERY.cmpBig));
  const lvl = before.problem;
  const back = now.findIndex((a) => a.problem <= lvl);
  return {
    gapH, cls, before,
    coldSet: cls === 'cold' ? sideOf(now.slice(0, MASTERY.coldSet)) : null,
    now: now.length > MASTERY.coldSet ? sideOf(now.slice(-MASTERY.cmpBig)) : null,
    recovery: back < 0 ? null : back + 1,
    inSession: now.length >= 2 ? { first: sideOf(now.slice(0, Math.min(MASTERY.coldSet, now.length))), last: sideOf(now.slice(-Math.min(MASTERY.cmpBig, now.length))) } : null,
    between: { before, now: sideOf(now.slice(-MASTERY.cmpBig)) },
  };
}

// Trouble spots of a piece for one hands value, from the newest attempts (opts.last per bar, default 10). Explore runs count.
// Returns { bars: [{ bar, problems, of, hes }] most trouble first, beats: [{ bar, beat (in the bar, 1-based), n }],
//   seams: [{ bar (entered), stops, of }], together: [bar] (each hand alone consistent+, both hands two stages lower),
//   solved: [bar] (the first 5 Learn results averaged one problem or more, now consistent or better),
//   0.43.0 (beat = place in the bar, 1-based, may be fractional; at = absolute beat):
//   notes: [{ bar, beat, at, midi, n, of }] a written note with wrong keys in 2+ of the last 5 attempts that reached it,
//   hesBeats: [{ bar, beat, at, n, ms }] steps with a hesitation in 2+ of the last 10 attempts (ms = median),
//   chords: [{ bar, beat, at, n, spread, retries }] steps of 2+ keys pressed over 120 ms apart or retried, 2+ times,
//   hintSpots: [{ bar, beat, n }] where the eye was held, restartSpots: [{ bar, beat, at, n, err }] where runs stopped
//   (empty starts left out; err = stops with a wrong key just before) }.
export function trouble(list, song, opts = {}) {
  const hands = opts.hands || 'B', lastN = opts.last || 10, P = MASTERY.prog;
  const bs = opts.barList || bars(song);
  const st = opts.status || songStatus(list, song, { barList: bs });
  const barsOut = [], seams = [], beatsMap = new Map(), together = [], solved = [];
  for (let b = 0; b < bs.length; b++) {
    const R = barResults(list, b, hands, true).slice(-lastN);
    if (!R.length) continue;
    const problems = R.reduce((s, x) => s + x.p, 0), hes = R.filter((x) => x.h > 0).length;
    if (problems || hes) barsOut.push({ bar: b, problems, of: R.length, hes });
    const cr = R.filter((x) => x.kind === 'learn' && x.cross);
    const stops = cr.filter((x) => x.h > 0).length;
    if (stops) seams.push({ bar: b, stops, of: cr.length });
    for (const x of R) for (const ev of x.a.events || []) {
      if (ev.bar !== b || !ev.problem) continue;
      const beat = Math.floor(ev.beat - bs[b].t + 1e-6) + 1, k = b + ':' + beat;
      beatsMap.set(k, { bar: b, beat, n: ((beatsMap.get(k) || {}).n || 0) + 1 });
    }
    const s = st.bars[b];
    if (s && s.B && s.B.reasons.includes('hands')) together.push(b);
    const L = barResults(list, b, hands, true).filter((x) => x.kind === 'learn' && x.a.done);
    if (L.length >= 5 && mean(L.slice(0, 5).map((x) => x.p)) >= 1 && s && s[hands] && rank(s[hands].status) >= rank('consistent')) solved.push(b);
  }
  barsOut.sort((x, y) => y.problems / y.of - x.problems / x.of || y.hes - x.hes || x.bar - y.bar);
  seams.sort((x, y) => y.stops - x.stops || x.bar - y.bar);
  return { bars: barsOut, beats: [...beatsMap.values()].sort((x, y) => y.n - x.n || x.bar - y.bar), seams, together, solved, ...spots(list, bs, hands, lastN, P) };
}
const inBar = (bs, at) => { let i = bs.findIndex((b) => at < b.t + b.len - 1e-6); if (i < 0) i = bs.length - 1; return { bar: i, beat: Math.round((at - bs[i].t + 1) * 100) / 100 }; };
const byN = (x, y) => y.n - x.n || x.at - y.at;
// The 0.43.0 trouble lists of one hands value (see trouble).
function spots(list, bs, hands, lastN, P) {
  const mine = list.filter((a) => a.counted && a.hands === hands && a.kind === 'learn');
  const recent = mine.slice(-lastN);
  // notes: per written note, did the last attempts that reached it miss it
  const seen = new Map(); // at:midi -> [bool]
  for (const a of mine) for (const ev of a.events || []) {
    if (ev.first == null) continue;
    for (const m of ev.ids) { const k = ev.beat + ':' + m; if (!seen.has(k)) seen.set(k, []); seen.get(k).push(ev.miss.includes(m)); }
  }
  const notes = [];
  for (const [k, xs] of seen) {
    const w = xs.slice(-P.noteOf), n = w.filter(Boolean).length;
    if (n >= P.noteNeed) { const [at, m] = k.split(':').map(Number); notes.push({ ...inBar(bs, at), at, midi: m, n, of: w.length }); }
  }
  const hesM = new Map(), chM = new Map(), hintM = new Map(), rsM = new Map();
  const bump = (M, at, f) => { if (!M.has(at)) M.set(at, { ...inBar(bs, at), at, n: 0, v: [] }); const o = M.get(at); o.n++; f && f(o); };
  for (const a of recent) {
    for (const ev of a.events || []) {
      if (ev.hes) bump(hesM, ev.beat, (o) => o.v.push(ev.hes));
      if (ev.ids.length > 1 && ev.acc != null && ((ev.spread || 0) > P.chordSpread || ev.retries > 0)) bump(chM, ev.beat, (o) => { o.v.push(ev.spread || 0); o.r = (o.r || 0) + ev.retries; });
    }
    for (const h of a.hints || []) if (Array.isArray(h) && h[2] != null) { const k = h[2] + ':' + h[3]; if (!hintM.has(k)) hintM.set(k, { bar: h[2], beat: h[3], n: 0 }); hintM.get(k).n++; }
    if (!a.done && !a.empty && a.reached != null) {
      const ev = a.events && a.events[a.reached];
      const at = ev ? ev.beat : null;
      if (at != null) bump(rsM, at, (o) => { o.err = (o.err || 0) + (a.stopErr ? 1 : 0); });
    }
  }
  const med = (v) => { const q = [...v].sort((x, y) => x - y); return q.length ? q[q.length >> 1] : null; };
  const clean = (o) => { const { v, r, ...x } = o; return x; };
  return {
    notes: notes.sort(byN),
    hesBeats: [...hesM.values()].filter((o) => o.n >= P.noteNeed).map((o) => ({ ...clean(o), ms: med(o.v) })).sort(byN),
    chords: [...chM.values()].filter((o) => o.n >= P.noteNeed).map((o) => ({ ...clean(o), spread: med(o.v), retries: o.r || 0 })).sort(byN),
    hintSpots: [...hintM.values()].sort((x, y) => y.n - x.n || x.bar - y.bar || x.beat - y.beat),
    restartSpots: [...rsM.values()].map((o) => ({ ...clean(o), err: o.err || 0 })).sort(byN),
  };
}

// The pause before each step over the attempts (Learn, explore included): prep = ms from the previous step's acceptance to
// the first press of this one, with the written beats between them (a long written note before it is in `beats`; the
// screen says the fact, no cause). opts = { hands, barList }. Returns [{ hands, at, prev, bar, beat, seam (first step of
// its bar), beats, n, first, latest, pct (latest vs first, negative = shorter), series (last 10: { t, id, ms, h eye open }) }],
// pairs played in at least one attempt.
export function transitions(list, song, opts = {}) {
  const bs = opts.barList || bars(song);
  const m = new Map();
  for (const a of list) {
    if (!a.counted || a.kind !== 'learn' || !a.events || (opts.hands && a.hands !== opts.hands)) continue;
    const holds = (a.hints || []).filter((h) => Array.isArray(h) && h[1] > 0).map((h) => [h[0], h[0] + h[1]]);
    let prev = null;
    for (const ev of a.events) {
      if (ev.prep != null && prev) {
        const k = a.hands + '|' + prev.beat + '|' + ev.beat;
        if (!m.has(k)) { const p = inBar(bs, ev.beat); m.set(k, { hands: a.hands, at: ev.beat, prev: prev.beat, ...p, seam: Math.abs(bs[p.bar].t - ev.beat) < 1e-6, beats: ev.db, series: [] }); }
        m.get(k).series.push({ t: a.t, id: a.id, ms: ev.prep, h: holds.some(([x, y]) => x <= ev.first && y >= ev.first - ev.prep) ? 1 : 0 });
      }
      prev = ev;
    }
  }
  return [...m.values()].map((o) => {
    const f = o.series[0].ms, l = o.series[o.series.length - 1].ms;
    return { ...o, n: o.series.length, first: f, latest: l, pct: f ? Math.round(((l - f) / f) * 100) : null, series: o.series.slice(-MASTERY.prog.window) };
  }).sort((x, y) => x.at - y.at || (x.hands < y.hands ? -1 : 1));
}

// Up to 3 lines of fact about one bucket, each only past its sample gate. st = bucketStats, trans = transitions (same
// hands), tr = trouble. Returns [{ code, text, n }]; wording states what the numbers show, never a cause.
//   row         "4 finished in a row after 6 stops, last 3 clean, 11.8 s to 8.6 s"
//   depth       "12 of 19 steps, best before 6; no full run yet" (while fewer than 3 runs of the bucket were finished)
//   switch      "Back to the earlier level 2 tries after other hands"
//   transition  "Pause before bar 22: 19.2 s to 7.9 s (59 % shorter)"
//   nextday     "First try after 14 h: 1 mistake, 9.7 s (before: 0, 8.5 s)"
//   best        "Best level again after 3 tries this sitting"
//   hints       "Letters held 0.5 times a try, 92 % of steps without letters"
export function insights(st, trans = [], tr = null) {
  if (!st) return [];
  const P = MASTERY.prog, out = [];
  const s1 = (ms) => (ms / 1000).toFixed(1) + ' s';
  const pl = (n, w) => n + ' ' + (n === 1 ? w : w === 'try' ? 'tries' : w + 's');
  if (st.gates && st.gates.time.ok && st.row && st.row.done >= P.timeNeed && st.time) {
    const r = st.row;
    out.push({ code: 'row', n: r.done, text: `${r.done} finished in a row${r.stopsBefore ? ' after ' + pl(r.stopsBefore, 'stop') : ''}, ${r.clean ? 'last ' + r.clean + ' clean' : 'with mistakes'}, ${s1(st.time.first)} to ${s1(st.time.last)}` });
  }
  if (st.gates && st.gates.depth.ok && st.depth && st.depth.steps && (st.depth.newMax || st.depth.dir === 'up') && st.completion && st.completion.done < P.timeNeed) {
    const d = st.depth;
    const full = st.completion && st.completion.done ? '' : '; no full run yet';
    out.push({ code: 'depth', n: d.series.length, text: d.newMax ? `${d.max} of ${d.steps} steps, best before ${d.prevMax}${full}` : `Steps reached: ${d.series.join(', ')} of ${d.steps}${full}` });
  }
  if (st.afterSwitch && st.afterSwitch.n != null) out.push({ code: 'switch', n: st.afterSwitch.of, text: `Back to the earlier level ${pl(st.afterSwitch.n, 'try')} after other hands` });
  const tb = (trans || []).filter((t) => t.n >= P.transNeed && Math.max(t.first, t.latest) >= P.transMinMs && t.pct != null && Math.abs(t.pct) >= 25)
    .sort((x, y) => Math.abs(y.first - y.latest) - Math.abs(x.first - x.latest))[0];
  if (tb) out.push({ code: 'transition', n: tb.n, text: `Pause ${tb.seam ? 'before bar ' + (tb.bar + 1) : 'at bar ' + (tb.bar + 1) + ', beat ' + tb.beat}: ${s1(tb.first)} to ${s1(tb.latest)} (${Math.abs(tb.pct)} % ${tb.pct < 0 ? 'shorter' : 'longer'})` });
  if (st.nextDayFirst && st.nextDayFirst.a && st.nextDayFirst.a.done) {
    const x = st.nextDayFirst, b = x.before;
    out.push({ code: 'nextday', n: 1, text: `First try after ${Math.round(x.gapH)} h: ${pl(Math.round(x.a.problem), 'mistake')}, ${s1(x.a.ms)}${b && b.ms != null ? ` (before: ${Math.round(b.problem * 10) / 10}, ${s1(b.ms)})` : ''}` });
  }
  if (st.backToBest && st.backToBest.n != null) out.push({ code: 'best', n: st.backToBest.of, text: `Best level again after ${pl(st.backToBest.n, 'try')} this sitting` });
  if (st.hints && st.hints.known >= P.timeNeed && st.hints.share != null) out.push({ code: 'hints', n: st.hints.known, text: `Letters held ${st.hints.perTry} times a try, ${Math.round(st.hints.share * 100)} % of steps without letters` });
  return out.slice(0, 3);
}

// Where to practice a trouble spot: the bar with the bar before it (the transition), never past the piece.
export const practiceRange = (bar, nBars) => ({ from: Math.max(0, bar - 1), to: Math.min(nBars, bar + 1) });

// Counts by error class over a list of attempts (Learn and Perform apart).
export function classCounts(list) {
  const c = { wrong: 0, problem: 0, retries: 0, hes: 0, missed: 0, extra: 0, timing: 0, coord: 0, echo: 0, graze: 0, short: 0, stops: 0 };
  for (const a of list) if (a.counted) for (const k of Object.keys(c)) c[k] += a[k] || 0;
  return c;
}

