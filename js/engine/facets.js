// Bar facets and the seven shown statuses (plan "Guided learning", thread A; Viktor 2026-12-16 "Как советуешь").
// Pure: no DOM, no clock (callers pass now and tz).
//
// mastery.js keeps its eight stored statuses (New .. Retained). This file shows his seven names, each with its own
// evidence, over the same attempts. A name is only shown when every name below it holds (a ladder):
//   not-started  no try at all
//   learning     tries, not yet clean
//   notes        Notes learned: mastery.js Consistent or better (clean Learn tries, no eye hold), or Memorized evidence
//   memorized    clean from memory twice, no eye hold, and one of them cold (12 h+ after the try before on the bar)
//   connected    memorized, and both seams settled (seams.js: 2 clean crossings in runs of 4+ bars, over 2 sittings)
//   rhythm       Rhythm stable: 2 passes in time in runs of 4+ bars, steady tempo, no Keep Going loss in the bar, on 2 days
//                (Viktor 2026-12-16 "Я ж сказал доделать все" on the audit's question: never from one sitting)
//   ready        Performance ready: connected, rhythm stable, passes at 90 % of the written tempo or more on 2 days, and
//                no 'trips' (0.72.0: 3 of the last 5 times through the bar with a stop or a wrong key, mastery.js)
// So "Performance ready" from Learn runs alone (mastery.js ready) is shown as "Notes learned" here.
// Helper exercises (run fields lhm, seam drills of a beat window, trouble drills, Join hands) never lift the notes
// status on their own: they are views of the real notes. lhm runs feed the left hand memory facet only.
//
//   barFacets(list, song, opts)   -> { bars: [{ bar, R?, L?, B? }], seams, status (mastery songStatus),
//                                      fragment(from, to, hands), hands }
//   facet = { shown, name, flags { notes, memory, connected, rhythm, ready }, values (each 0..1 or null = not enough
//             tries yet): notes, independence, memory, steadiness, rhythm, continuity, together, retention, tempo (%),
//             seamIn, seamOut (seam states), engine (mastery status), attention, next (the rule for the next name) }
//   plainMeasures(x)              -> { notes, steadiness, rhythm, memory } (0..1 or null) of a facet or a fragment
//   advice(x, range)              -> one sentence: what to do next, from the weakest measure

import { bars } from './song.js';
import { MASTERY } from './attempts.js';
import { songStatus, STATUSES } from './mastery.js';
import { dayOf } from './session.js';
import { finalHands } from './songprogress.js';
import { seamRecords, seamOf, SEAM } from './seams.js';

export const SHOWN = ['not-started', 'learning', 'notes', 'memorized', 'connected', 'rhythm', 'ready'];
export const SHOWN_NAME = { 'not-started': 'Not started', learning: 'Learning', notes: 'Notes learned', memorized: 'Memorized', connected: 'Connected', rhythm: 'Rhythm stable', ready: 'Performance ready' };
export const FACETS = {
  notesOf: 5, notesNeed: 3, // notes: clean share of the last 5 Learn tries with notes shown, from 3
  indOf: 10, indNeed: 3, // independence: tries without an eye hold, of the last 10 with a recorded eye state, from 3
  memOf: 5, memNeed: 2, memClean: 2, // memory: clean from memory, last 5, from 2; Memorized needs 2 clean, one cold
  rhyOf: 5, rhyNeed: 2, rhyPass: 2, rhyDays: 2, // rhythm: Perform passes of the bar in runs of 4+ bars; Rhythm stable needs 2, on 2 days
  readyTempo: 90, readyDays: 2, // Performance ready: passes at 90 % tempo or more on 2 days
  contNeed: 2, // continuity: crossings in and out, from 2
  good: 0.8, // a measure at 80 % or more is fine for the advice line
};
export const shownRank = (s) => SHOWN.indexOf(s);
const rank = (s) => STATUSES.indexOf(s);
const share = (xs, f, need) => (xs.length >= need ? Math.round((xs.filter(f).length / xs.length) * 100) / 100 : null);

// The results of one bar and hands, oldest first, with the raw run (helper fields) and whether it was cold.
function results(list, bar, hands, raw) {
  const out = [];
  let prevT = null;
  for (const a of list) {
    if (!a.counted || !a.bars[bar]) continue;
    // the gap is per bar, over every hands value (any touch of the bar warms it up)
    const cold = prevT != null && (a.t - prevT) / 3600000 >= MASTERY.gap.coldH;
    prevT = a.t + (a.ms || 0);
    if (a.hands !== hands || a.stage === 'explore') continue;
    const e = raw ? raw.get(a.id) : null;
    out.push({ a, e, x: a.bars[bar], cold, helper: !!(e && (e.lhm || e.drill || e.seam)) || !!a.win || !!a.join });
  }
  return out;
}

const steadyRun = (r) => { const s = r.e && r.e.pf ? r.e.pf.stab : null; return s == null || s <= 0.1 + 1e-9; };
const lostIn = (r, bar) => !!(r.e && r.e.kg && Array.isArray(r.e.kg.lost) && r.e.kg.lost.some((l) => l && l.bar === bar));
const runLen = (a) => a.to - a.from;

// One bar and hands. st = mastery barStatus result, sIn / sOut = seam records (null at the ends of the piece).
// Left hand memory exercises (thread C, data.lhm.s[song].log: { t, ex, bar, ok, hint, errs, ms }) as results of one bar for the
// memory measure of the left hand (thread F). Asked with a hint is not memory. They count as from memory (shown 0), a gap of
// 12 h or more to the bar's previous ask is cold. They never lift the notes status (the flag below leaves them out).
export function lhmResults(entries, bar) {
  const mine = (Array.isArray(entries) ? entries : []).filter((e) => e && e.bar === bar && !e.hint).sort((a, b) => a.t - b.t);
  let prev = null;
  return mine.map((e) => {
    const cold = prev != null && (e.t - prev) / 3600000 >= MASTERY.gap.coldH;
    prev = e.t;
    return { a: { shown: 0, done: true, t: e.t, free: true, hands: 'L' }, x: { ok: !!e.ok }, cold, helper: true, p: true, e: { lhm: true } };
  });
}

function facet(R, bar, hands, st, sIn, sOut, ends, tz, touched, lhmR = []) {
  const learnShown = R.filter((r) => r.a.kind === 'learn' && r.a.shown === 1 && r.a.done && !r.helper);
  const known = R.filter((r) => r.a.names !== 'unknown' && r.a.names !== 'on'); // letters on all the time says nothing about needing them
  const mem0 = R.filter((r) => r.a.shown === 0 && r.a.done && (!r.helper || (r.e && r.e.lhm && hands === 'L')));
  const mem = hands === 'L' && lhmR.length ? [...mem0, ...lhmR].sort((x, y) => x.a.t - y.a.t) : mem0;
  const memOk = (r) => r.x.ok && !r.x.eye; // an eye hold counts in its own bar (0.72.0)
  const perf = R.filter((r) => r.a.kind === 'perform' && !r.helper && runLen(r.a) >= SEAM.long);
  const perfOk = (r) => r.x.ok && steadyRun(r) && !lostIn(r, bar);
  const v = {
    notes: share(learnShown.slice(-FACETS.notesOf), (r) => r.x.ok, FACETS.notesNeed),
    independence: share(known.slice(-FACETS.indOf), (r) => !r.x.eye, FACETS.indNeed),
    memory: share(mem.slice(-FACETS.memOf), memOk, FACETS.memNeed),
    steadiness: share(perf.slice(-FACETS.rhyOf).filter((r) => r.e && r.e.pf && r.e.pf.stab != null), steadyRun, FACETS.rhyNeed),
    rhythm: share(perf.slice(-FACETS.rhyOf), perfOk, FACETS.rhyNeed),
    continuity: null, together: null, retention: null, tempo: null,
  };
  // continuity: the last crossings into and out of the bar
  const cr = [...(sIn ? sIn.last : []), ...(sOut ? sOut.last : [])];
  v.continuity = share(cr, (x) => x.ok, FACETS.contNeed);
  const coldOnes = R.filter((r) => r.cold && r.a.done);
  if (coldOnes.length) v.retention = coldOnes[coldOnes.length - 1].x.ok ? 1 : 0;
  const passes = perf.filter(perfOk);
  const tps = passes.map((r) => r.a.tempo).sort((x, y) => y - x);
  v.tempo = tps.length >= FACETS.rhyPass ? tps[FACETS.rhyPass - 1] : null;
  // flags
  const memClean = mem.filter(memOk);
  const memFlag = (cl, vm) => cl.length >= FACETS.memClean && cl.some((r) => r.cold) && (vm == null || vm >= 0.5);
  const memory = memFlag(memClean, v.memory);
  // the notes status is never lifted by the left hand memory exercises: the memory they would give counts without them
  const memReal = lhmR.length ? memFlag(mem0.filter(memOk), share(mem0.slice(-FACETS.memOf), memOk, FACETS.memNeed)) : memory;
  const notes = rank(st.status) >= rank('consistent') || memReal;
  const seamOk = (s, end) => end || (!!s && s.state === 'settled');
  const connected = memory && seamOk(sIn, ends.first) && seamOk(sOut, ends.last);
  const lastPerf = perf.slice(-3);
  const rhyDays = new Set(passes.map((r) => dayOf(r.a.t, tz)));
  const rhythm = passes.length >= FACETS.rhyPass && rhyDays.size >= FACETS.rhyDays && lastPerf.filter(perfOk).length >= Math.min(2, lastPerf.length);
  const readyDays = new Set(passes.filter((r) => r.a.tempo >= FACETS.readyTempo).map((r) => dayOf(r.a.t, tz)));
  const tempoDays = readyDays.size >= FACETS.readyDays;
  const trips = (st.reasons || []).includes('trips'); // 3 of the last 5 times through it went wrong (mastery.js, 0.72.0): never Performance ready
  const ready = connected && rhythm && tempoDays && !trips;
  const flags = { notes, memory, connected, rhythm, tempoDays, trips, ready };
  let shown = touched || R.length ? 'learning' : 'not-started';
  if (shown === 'learning' && notes) { shown = 'notes'; if (memory) { shown = 'memorized'; if (connected) { shown = 'connected'; if (rhythm) { shown = 'rhythm'; if (ready) shown = 'ready'; } } } }
  return {
    shown, name: SHOWN_NAME[shown], flags, ...v,
    seamIn: sIn ? sIn.state : ends.first ? null : 'new', seamOut: sOut ? sOut.state : ends.last ? null : 'new',
    engine: st.status, attention: st.attention, reasons: st.reasons,
    next: nextShown(shown, { st, memClean, sIn, sOut, ends, passes, readyDays, rhyDays }),
  };
}

function nextShown(shown, { st, memClean, sIn, sOut, ends, passes, readyDays, rhyDays }) {
  switch (shown) {
    case 'not-started': return 'Play it once with the notes.';
    case 'learning': return 'Clean tries with the notes, without the eye, over two sittings.';
    case 'notes': return memClean.length < FACETS.memClean ? `Play it from memory: ${FACETS.memClean - memClean.length} clean ${memClean.length ? 'try' : 'tries'} more, one of them the next day.` : 'One clean try from memory after a break of 12 h or more.';
    case 'memorized': {
      const open = [!ends.first && (!sIn || sIn.state !== 'settled') ? 'into the bar' : null, !ends.last && (!sOut || sOut.state !== 'settled') ? 'out of it' : null].filter(Boolean);
      return `Play across the seam ${open.join(' and ')} without a stop, in runs of ${SEAM.long} bars or more, on two sittings.`;
    }
    case 'connected': {
      const more = Math.max(0, FACETS.rhyPass - passes.length);
      return more ? `${more} more ${more === 1 ? 'pass' : 'passes'} in time in a run of ${SEAM.long} bars or more, steady tempo, on ${FACETS.rhyDays} days.` : `Passes in time on one more day (now ${rhyDays.size} of ${FACETS.rhyDays}).`;
    }
    case 'rhythm': return readyDays.size >= FACETS.readyDays && (st.reasons || []).includes('trips') ? st.next : `Passes at ${FACETS.readyTempo} % of the tempo or faster on ${FACETS.readyDays} days (now ${readyDays.size}).`;
    default: return 'Keep it: play it now and then.';
  }
}

// Every bar and hands. list = readSong(log, song); opts = { log (raw run log: helper fields, Keep Going, pf),
// barList, hands, tz, status (a songStatus already computed), seams (seamRecords already computed), lhm (the left hand memory
// log of the song, data.lhm.s[id].log: its asks feed the memory measure of the left hand, never the notes status) }.
export function barFacets(list, song, opts = {}) {
  const bs = opts.barList || bars(song);
  const has = (h) => song.notes.some((n) => n.h === h);
  const hs = opts.hands || [...(has('R') ? ['R'] : []), ...(has('L') ? ['L'] : []), ...(has('R') && has('L') ? ['B'] : [])];
  const raw = opts.log ? new Map(opts.log.filter(Boolean).map((e) => [e.id || (e.t || 0) + ':' + e.range + ':' + e.hands, e])) : null;
  const status = opts.status || songStatus(list, song, { barList: bs, hands: hs });
  const seams = opts.seams || seamRecords(list, song, { barList: bs, hands: hs, log: opts.log });
  const sounds = (b, h) => song.notes.some((n) => (h === 'B' || n.h === h) && n.t >= bs[b].t - 1e-6 && n.t < bs[b].t + bs[b].len - 1e-6);
  // the seam a bar is entered by, for a hands value: the nearest bar before with notes of that hand is the "bar before"
  const out = bs.map((_, b) => {
    const o = { bar: b };
    for (const h of hs) {
      if (!sounds(b, h)) continue;
      const st = (status.bars[b] && status.bars[b][h]) || { status: 'new', attention: false, reasons: [] };
      const nextBar = (() => { for (let k = b + 1; k < bs.length; k++) if (sounds(k, h)) return k; return null; })();
      const prevBar = (() => { for (let k = b - 1; k >= 0; k--) if (sounds(k, h)) return k; return null; })();
      const ends = { first: prevBar == null, last: nextBar == null };
      const sIn = prevBar == null ? null : seamOf(seams, b, h);
      const sOut = nextBar == null ? null : seamOf(seams, nextBar, h);
      const touched = (opts.touched || list).some((a) => a.hands === h && a.bars[b]); // explore and Hint tries too: history, never a level
      o[h] = facet(results(list, b, h, raw), b, h, st, sIn, sOut, ends, opts.tz || 0, touched, h === 'L' && opts.lhm ? lhmResults(opts.lhm, b) : []);
    }
    if (o.B && o.R && o.L) o.B.together = o.B.notes;
    return o;
  });
  const fragment = (from, to, hands = finalHands(song)) => fragmentOf(out, seams, from, to, hands, sounds);
  return { bars: out, seams, status, hands: hs, fragment };
}

// A fragment = its weakest bar, its inner seams only (the outer seams belong to the joins with its neighbours).
function fragmentOf(out, seams, from, to, hands, sounds) {
  const xs = [];
  for (let b = from; b < to && b < out.length; b++) if (out[b][hands]) xs.push({ bar: b, f: out[b][hands] });
  if (!xs.length) return { from, to, hands, shown: 'not-started', name: SHOWN_NAME['not-started'], bars: [], seams: [], open: [], flags: {}, weakest: null };
  const inner = [];
  for (let i = 1; i < xs.length; i++) { const s = seamOf(seams, xs[i].bar, hands); inner.push({ bar: xs[i].bar, state: s ? s.state : 'new', rec: s }); }
  const innerOk = inner.every((s) => s.state === 'settled');
  const all = (k) => xs.every((x) => x.f.flags[k]);
  const flags = { notes: all('notes'), memory: all('memory'), connected: all('memory') && innerOk, rhythm: all('rhythm'), tempoDays: all('tempoDays'), ready: false };
  flags.trips = xs.some((x) => x.f.flags.trips);
  flags.ready = flags.connected && flags.rhythm && flags.tempoDays && !flags.trips;
  const started = xs.some((x) => x.f.shown !== 'not-started');
  let shown = started ? 'learning' : 'not-started';
  if (started && flags.notes) { shown = 'notes'; if (flags.memory) { shown = 'memorized'; if (flags.connected) { shown = 'connected'; if (flags.rhythm) { shown = 'rhythm'; if (flags.ready) shown = 'ready'; } } } }
  const weakest = xs.reduce((w, x) => (!w || shownRank(x.f.shown) < shownRank(w.f.shown) ? x : w), null);
  const low = (k) => { const v = xs.map((x) => x.f[k]).filter((y) => y != null); return v.length ? Math.round(Math.min(...v) * 100) / 100 : null; };
  return {
    from, to, hands, shown, name: SHOWN_NAME[shown], flags, weakest: weakest.bar, bars: xs.map((x) => x.bar),
    seams: inner.map((s) => ({ bar: s.bar, state: s.state })), open: inner.filter((s) => s.state === 'open').map((s) => s.bar),
    // each measure of a fragment = its weakest bar
    notes: low('notes'), independence: low('independence'), memory: low('memory'), steadiness: low('steadiness'), rhythm: low('rhythm'),
    continuity: low('continuity'), retention: low('retention'),
    // the tempo the whole fragment passes in time at (2 passes each bar): the slowest bar's; null = no 2 passes in time yet
    tempo: xs.some((x) => x.f.tempo == null) ? null : low('tempo'),
    attention: xs.some((x) => x.f.attention),
  };
}

// Four plain measures of a facet or a fragment (0..1, null = not enough tries yet).
export function plainMeasures(x) {
  if (!x) return { notes: null, steadiness: null, rhythm: null, memory: null };
  return { notes: x.notes ?? null, steadiness: x.steadiness ?? x.continuity ?? null, rhythm: x.rhythm ?? null, memory: x.memory ?? null };
}

// One sentence: what to do next, from the shown name and the weakest measure. range = 'bars 5-8' (text for the place).
export function advice(x, range = 'these bars') {
  if (!x) return `Play ${range} once with the notes.`;
  const m = plainMeasures(x), low = (k) => m[k] != null && m[k] < FACETS.good;
  switch (x.shown) {
    case 'not-started': return `Start ${range}: listen once, then play them with the notes.`;
    case 'learning': return low('notes') ? `Play ${range} slowly with the notes until they come out clean.` : `Play ${range} with the notes a few more times, without the eye.`;
    case 'notes': return `The notes of ${range} are learned: play them from memory now.`;
    case 'memorized': return x.open && x.open.length ? `Join the bars at bar ${x.open[0] + 1}: play across it without a stop.` : `Play ${range} from memory inside a longer run, without stops.`;
    case 'connected': return low('steadiness') ? `Play ${range} at an even pace with no click first.` : `Play ${range} in time with the click.`;
    case 'rhythm': return `Raise the tempo of ${range} step by step and keep it on another day.`;
    default: return `Keep ${range}: a run from memory now and then.`;
  }
}
