import test from 'node:test';
import assert from 'node:assert/strict';
import { stripModel, barInfo, rangeChips, perfScore, firstTry, calibrate, PERF_PASS, STRIP_LEVELS } from '../js/engine/songmodes.js';
import { recordRun, logAbandoned, emptyProgress, rangeKey } from '../js/engine/songprogress.js';
import { createTiming } from '../js/engine/timing.js';
import { bars, sliceNotes, makeSong } from '../js/engine/song.js';
import { nextStep, rangeRuns } from '../js/engine/piece.js';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';

// Synthetic runs only (no real data), written through songprogress.recordRun the way the app writes them.
const S = SHCHEDRYK, BS = bars(S), DAY = 86400000;
const run = (prog, from, to, hands, mode, o = {}) => recordRun(prog, S.id, rangeKey(from, to), { hands, mode, errs: 0, ms: 1000, tempo: 100, keys: [[0, 70, 64, null, 0, 1]], ...o }, o.t ?? 1000, BS);

test('strip: Shchedryk has 7 right-hand and 5 left-hand patterns; all new before any run', () => {
  const m = stripModel(S, emptyProgress());
  assert.equal(m.n, 24);
  assert.equal(m.fin, 'B');
  assert.equal(m.count.R.patterns, 7);
  assert.equal(m.count.L.patterns, 5);
  assert.equal(m.rows.R[0].p, 'A');
  assert.equal(m.rows.L[0].p, 'a');
  assert.ok(m.rows.R[0].rep, 'the motif repeats');
  assert.ok(m.rows.R.every((c) => c.lv === 0) && m.rows.B.every((c) => c.lv === 0));
  assert.equal(STRIP_LEVELS.length, 4);
});

test('strip: a pattern learned in one bar shows as known in every bar that shares it', () => {
  const p = emptyProgress();
  run(p, 0, 1, 'R', 'notes'); run(p, 0, 1, 'R', 'notes');
  const m = stripModel(S, p);
  const A = m.rows.R.filter((c) => c.p === 'A');
  assert.ok(A.length >= 15 && A.every((c) => c.lv === 1), 'all motif bars: Notes known');
  assert.equal(m.rows.R.find((c) => c.p === 'B').lv, 0);
  assert.equal(m.count.R.known, 1);
  // two clean Recall runs: from memory; a clean Rhythm run on top: in rhythm
  run(p, 0, 1, 'R', 'recall'); run(p, 0, 1, 'R', 'recall');
  assert.equal(stripModel(S, p).rows.R[5].lv, 2);
  run(p, 0, 1, 'R', 'rhythm');
  assert.equal(stripModel(S, p).rows.R[5].lv, 3);
});

test('Recall with a Hint is logged only; a clean Recall run counts in its own counters', () => {
  const p = emptyProgress();
  const m1 = run(p, 0, 4, 'R', 'recall', { hint: 1 });
  assert.equal(p.log.length, 1);
  assert.equal(p.log[0].hint, 1);
  assert.ok(!m1.c && !m1.runs, 'nothing counted');
  assert.ok(!p.songs[S.id].bars[0], 'no per-bar summary');
  const m2 = run(p, 0, 4, 'R', 'recall');
  assert.equal(m2.c.clean, 1);
  assert.equal(m2.runs, 0, 'the Notes / Rhythm ladder is left alone');
  assert.equal(p.songs[S.id].bars[0].R.c.clean, 1);
  assert.equal(rangeRuns(p, S.id, 0, 4, 'c', 'R').length, 1, 'piece.js sees one Recall run');
  // abandoned Recall after a mistake: a failed attempt in its own counter
  logAbandoned(p, S.id, rangeKey(0, 4), { hands: 'R', mode: 'recall', errs: 1, bar: 1, keys: [] }, 2000, BS);
  assert.equal(p.songs[S.id].ranges['0-4'].modes.R.c.streak, 0);
});

test('Performance runs: pass decides clean, stops and right notes are logged', () => {
  const p = emptyProgress();
  const m = run(p, 0, 8, 'B', 'perf', { errs: 2, pass: false, stops: 1, notes: 0.8, sc: { on: 10, total: 30 } });
  assert.equal(m.p.runs, 1);
  assert.equal(m.p.clean, 0);
  const e = p.log[0];
  assert.equal(e.mode, 'perf');
  assert.equal(e.pass, false);
  assert.equal(e.stops, 1);
  assert.equal(e.notes, 0.8);
  run(p, 0, 8, 'B', 'perf', { pass: true, stops: 0, notes: 1 });
  assert.equal(p.songs[S.id].ranges['0-8'].modes.B.p.streak, 1);
});

test('chips of a range: Learn and Recall in a row (max 2), Rhythm ladder, Performance', () => {
  const p = emptyProgress();
  let c = rangeChips(S, p, 0, 4, 'R');
  assert.deepEqual([c.learn, c.recall, c.rhythm.tempo, c.rhythm.passes, c.perf.runs], [0, 0, 60, 0, 0]);
  run(p, 0, 4, 'R', 'notes', { t: 1 }); run(p, 0, 4, 'R', 'notes', { t: 2 }); run(p, 0, 4, 'R', 'notes', { t: 3 });
  run(p, 0, 4, 'R', 'recall', { t: 4 });
  run(p, 0, 4, 'R', 'rhythm', { t: 5, pass: true, tempo: 60 });
  c = rangeChips(S, p, 0, 4, 'R');
  assert.equal(c.learn, 2);
  assert.equal(c.recall, 1);
  assert.equal(c.rhythm.passes, 1);
});

// A Performance run judged by timing.js: notes of bars 1-4 both hands at 500 ms a beat.
function perf(skipBars = [], o = {}) {
  const notes = sliceNotes(S, 0, 4, 'B');
  const T = createTiming({ notes, beatMs: 500, t0: 0, fromBeat: 0 });
  const presses = [];
  for (const s of T.states) {
    const b = Math.floor(s.n.t / 3);
    if (skipBars.includes(b)) continue;
    const t = s.at + (o.late && b === skipBars[skipBars.length - 1] + 1 ? 200 : 0);
    T.press(s.n.m, t); presses.push(t);
  }
  for (const t of o.extra || []) { T.press(30, t); presses.push(t); }
  T.tick(1e9);
  return perfScore(T, { beatMs: 500, presses, end: 6000, barOf: (n) => Math.floor(n.t / 3) });
}

test('Performance score: clean run passes, a silent bar is a stop, a missed single note is not', () => {
  const a = perf();
  assert.equal(a.notes, 1);
  assert.equal(a.stops.length, 0);
  assert.ok(a.pass);
  const b = perf([1]);
  assert.equal(b.stops.length, 1);
  assert.equal(b.stops[0].bar, 1);
  assert.ok(!b.pass);
  // the same silent bar while wrong keys are played: not a stop (he kept playing), but notes < 90 %
  const c = perf([1], { extra: [1600, 2000, 2400] });
  assert.equal(c.stops.length, 0);
  assert.ok(c.notes < PERF_PASS.notes && !c.pass);
});

test('first try of the day: per range and hands, by local day', () => {
  const p = emptyProgress();
  const now = 10 * DAY + 3600000;
  assert.ok(firstTry(p, S.id, 0, 8, 'B', now));
  run(p, 0, 8, 'B', 'perf', { t: now - 1000, pass: false, errs: 3 });
  assert.ok(!firstTry(p, S.id, 0, 8, 'B', now));
  assert.ok(firstTry(p, S.id, 0, 8, 'B', now + DAY));
  assert.ok(firstTry(p, S.id, 0, 24, 'B', now), 'another range has its own first try');
});

test('calibration: median of tap - click, too uneven when spread or missing', () => {
  const clicks = Array.from({ length: 8 }, (_, i) => 1000 + i * 600);
  const good = calibrate(clicks.map((c, i) => c + 40 + (i % 2 ? 5 : -5)), clicks);
  assert.ok(good.ok);
  assert.equal(good.ms, 40);
  assert.equal(good.n, 8);
  const wide = calibrate(clicks.map((c, i) => c + [0, 150, 20, 120, 40, 90, 10, 140][i]), clicks);
  assert.ok(!wide.ok && wide.spread > 90);
  const few = calibrate(clicks.slice(0, 4).map((c) => c + 30), clicks);
  assert.ok(!few.ok && few.n === 4 && few.ms === null);
});

test('bar info: pattern per hand, shared bars, counts per mode', () => {
  const p = emptyProgress();
  run(p, 4, 8, 'B', 'notes');
  const i = barInfo(S, p, 6);
  assert.equal(i.hands.R.p, 'A');
  assert.ok(i.hands.R.bars.length >= 15);
  assert.equal(i.both, 'B');
  assert.equal(i.modes.n.clean, 1);
  assert.equal(i.modes.c, null);
});

test('bar sheet: a bar where one hand rests shows the runs played with both hands (they are stored that way)', () => {
  const s = makeSong({ id: 'rest', title: 'rest', sig: [3, 4], rh: 'E4:1 F4:1 G4:1 | r:3 | E4:3', lh: 'C3:3 | G3:1 C3:1 G3:1 | C3:3', phrases: [{ name: 'All', from: 0, to: 3 }] });
  const p = emptyProgress(), bs = bars(s);
  for (const t of [1000, 2000]) recordRun(p, s.id, rangeKey(0, 3), { hands: 'B', mode: 'notes', errs: 0, ms: 1000, tempo: 100, keys: [[0, 64, 64, null, 0, 1]] }, t, bs);
  const i = barInfo(s, p, 1); // bar 2: the right hand rests
  assert.deepEqual(Object.keys(i.hands), ['L']);
  assert.equal(i.both, 'L');
  assert.deepEqual(i.modes.n, { runs: 2, clean: 2, streak: 2 }, 'runs of the phrase with both hands count for the bar');
  // a later drill of that bar with the left hand alone is the same task: one history, the newer run last
  recordRun(p, s.id, rangeKey(1, 2), { hands: 'L', mode: 'notes', errs: 1, ms: 1000, tempo: 100, keys: [[0, 50, 64, null, 3, 0]] }, 3000, bs);
  assert.deepEqual(barInfo(s, p, 1).modes.n, { runs: 3, clean: 2, streak: 0 });
  assert.equal(stripModel(s, p).rows.B[1].lv, 1, 'one slip after two clean runs: the notes stay known on the strip');
  // in a bar that both hands play, a hand alone is another task: bar 1 keeps the record of both hands
  recordRun(p, s.id, rangeKey(0, 1), { hands: 'R', mode: 'notes', errs: 1, ms: 1000, tempo: 100, keys: [[0, 50, 64, null, 0, 0]] }, 4000, bs);
  assert.deepEqual(barInfo(s, p, 0).modes.n, { runs: 2, clean: 2, streak: 2 });
});

test('the path moves from Learn to Recall with runs written by the app', () => {
  const p = emptyProgress();
  let t = 1000;
  // learn every new pattern of phrase 1 and the phrase with both hands, as nextStep asks
  for (let k = 0; k < 20; k++) {
    const st = nextStep(S, p, t);
    if (st.mode === 'c') break;
    run(p, st.from, st.to, st.hands, { n: 'notes', c: 'recall', r: 'rhythm', p: 'perf' }[st.mode], { t: (t += 1000) });
  }
  const st = nextStep(S, p, t);
  assert.equal(st.mode, 'c');
  // from memory two bars first (Viktor, 2026-12-11); bars 3-4 repeat bars 1-2, so the whole phrase comes next
  assert.deepEqual([st.from, st.to, st.chunk], [0, 2, true]);
  run(p, 0, 2, 'B', 'recall', { t: (t += 1000) });
  const whole = nextStep(S, p, t);
  assert.deepEqual([whole.mode, whole.from, whole.to, whole.chunk], ['c', 0, 4, undefined]);
  run(p, 0, 4, 'B', 'recall', { t: (t += 1000) });
  run(p, 0, 4, 'B', 'recall', { t: (t += 1000) });
  const nx = nextStep(S, p, t);
  assert.ok(nx.from >= 4, 'two clean Recall runs open the next phrase: ' + JSON.stringify(nx));
});
