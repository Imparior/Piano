import test from 'node:test';
import assert from 'node:assert/strict';
import { createTiming } from '../js/engine/timing.js';
import { perfMeasures, perfTol, pedalDownIn, perfFields } from '../js/engine/perform.js';
import { perfScore } from '../js/engine/songmodes.js';

// 4 bars of 4/4: right hand a three-note chord (C E G) on every beat, left hand a C on every second beat (2 beats long).
const piece = () => {
  const n = [];
  for (let t = 0; t < 16; t++) {
    for (const m of [60, 64, 67]) n.push({ m, t, d: 1, h: 'R' });
    if (t % 2 === 0) n.push({ m: 48, t, d: 2, h: 'L' });
  }
  return n;
};
const barOf = (n) => Math.floor(n.t / 4);
const bpmMs = (bpm) => 60000 / bpm;

// Plays the piece. at(note, i) -> extra ms for this key; hold(note) -> share of the written length held; skip(note, i).
function play(beatMs, { at = () => 0, hold = () => 0.9, skip = () => false, pace = 1, extraKeys = [] } = {}) {
  const notes = piece();
  const T = createTiming({ notes, beatMs, t0: 0 });
  const evs = [];
  notes.forEach((n, i) => {
    if (skip(n, i)) return;
    const t = (n.t * beatMs) / (typeof pace === 'function' ? pace(n.t) : pace) + at(n, i);
    evs.push([t, 'p', n.m], [t + hold(n) * n.d * beatMs, 'r', n.m]);
  });
  for (const t of extraKeys) evs.push([t, 'p', 100], [t + 50, 'r', 100]);
  evs.sort((a, b) => a[0] - b[0] || (a[1] === 'r' ? -1 : 1));
  for (const [t, k, m] of evs) { T.tick(t); if (k === 'p') T.press(m, t); else T.release(m, t); }
  T.tick(1e9);
  return T;
}

for (const bpm of [50, 84, 120]) {
  test(`${bpm} bpm: a natural 30 ms chord roll and hands 20 ms apart are no error`, () => {
    const bm = bpmMs(bpm);
    // chord keys 0, 15, 30 ms after the beat; left hand 20 ms early
    const T = play(bm, { at: (n) => (n.h === 'L' ? -20 : [60, 64, 67].indexOf(n.m) * 15) });
    const m = perfMeasures(T, { beatMs: bm, barOf });
    assert.equal(m.spread.chords, 16);
    assert.equal(m.spread.medianMs, 30);
    assert.equal(m.spread.loose, 0);
    assert.equal(m.spread.together, 16);
    assert.equal(m.sync.pairs, 8);
    assert.equal(m.sync.medianMs, 20);
    assert.equal(m.sync.out, 0);
    assert.equal(m.sync.lead, 'L');
    assert.equal(m.problem.events, 0);
    assert.equal(m.notes.missed, 0);
    assert.equal(m.tempo.steady, true);
  });

  test(`${bpm} bpm: tolerances grow with the beat`, () => {
    const t = perfTol(bpmMs(bpm));
    assert.equal(t.onBeat, Math.round(Math.max(80, 0.15 * bpmMs(bpm))));
    assert.equal(t.sync, Math.round(Math.max(60, 0.1 * bpmMs(bpm))));
    assert.equal(t.chordLoose, Math.round(Math.max(90, 0.12 * bpmMs(bpm))));
    assert.equal(t.chordOk, 50);
  });
}

test('hands apart: 100 ms is in sync at 50 bpm (tolerance 120 ms) and out of sync at 120 bpm (60 ms)', () => {
  for (const [bpm, out] of [[50, 0], [120, 8]]) {
    const bm = bpmMs(bpm);
    const m = perfMeasures(play(bm, { at: (n) => (n.h === 'L' ? 100 : 0) }), { beatMs: bm, barOf });
    assert.equal(m.sync.out, out, bpm + ' bpm');
    assert.equal(m.sync.lead, 'R');
    assert.equal(m.sync.medianMs, 100);
  }
});

test('one late left hand in bar 3 = one coordination error, one problem event, bar 3 named', () => {
  const bm = bpmMs(84);
  const m = perfMeasures(play(bm, { at: (n) => (n.h === 'L' && n.t === 8 ? 130 : 0) }), { beatMs: bm, barOf });
  assert.equal(m.sync.out, 1);
  assert.deepEqual(m.sync.bars, [2]);
  assert.equal(m.problem.events, 1);
  assert.deepEqual(m.problem.list[0].why, ['timing', 'hands']);
});

test('a rolled chord (keys 80 ms apart, 160 ms in all) at 120 bpm is a loose chord; at 50 bpm 100 ms is not', () => {
  let bm = bpmMs(120);
  let m = perfMeasures(play(bm, { at: (n) => (n.h === 'R' && n.t === 5 ? [60, 64, 67].indexOf(n.m) * 80 : 0) }), { beatMs: bm, barOf });
  assert.equal(m.spread.loose, 1);
  assert.equal(m.spread.worstMs, 160);
  assert.deepEqual(m.spread.bars, [1]);
  bm = bpmMs(50);
  m = perfMeasures(play(bm, { at: (n) => (n.h === 'R' && n.t === 5 ? [60, 64, 67].indexOf(n.m) * 50 : 0) }), { beatMs: bm, barOf });
  assert.equal(m.spread.loose, 0); // 100 ms <= max(90, 12 % of 1200) = 144
});

test('long notes: let go early without pedal = short; with the pedal down they still sound = skipped', () => {
  const bm = bpmMs(84);
  const T = play(bm, { hold: (n) => (n.h === 'L' ? 0.3 : 0.9) });
  const dry = perfMeasures(T, { beatMs: bm, barOf });
  assert.equal(dry.lengths.total, 48 + 8); // right-hand quarter notes are 1 beat (minBeats, judged), left-hand halves
  assert.equal(dry.lengths.short, 8);
  assert.equal(dry.lengths.skipped, 0);
  // pedal down all run long
  const wet = perfMeasures(T, { beatMs: bm, barOf, ped: [{ t: -100, down: true }] });
  assert.equal(wet.lengths.short, 0);
  assert.equal(wet.lengths.skipped, 8);
  // pedal only in bars 1-2 (beats 0..7.5): the four left-hand notes there are skipped, the four in bars 3-4 are short
  const half = perfMeasures(T, { beatMs: bm, barOf, ped: [{ t: -100, down: true }, { t: 7.5 * bm, down: false }] });
  assert.equal(half.lengths.skipped, 4);
  assert.equal(half.lengths.short, 4);
  assert.deepEqual(half.lengths.bars, [2, 3]);
});

test('pedalDownIn: down before the span, pressed inside it, lifted before it', () => {
  const ped = [{ t: 100, down: true }, { t: 500, down: false }, { t: 900, down: true }];
  assert.equal(pedalDownIn(ped, 200, 300), true);
  assert.equal(pedalDownIn(ped, 600, 800), false);
  assert.equal(pedalDownIn(ped, 600, 950), true);
  assert.equal(pedalDownIn([], 0, 1000), false);
});

test('tempo: an even run is steady; slowing down by 20 % in the second half is uneven with negative drift', () => {
  const bm = bpmMs(84);
  const even = perfMeasures(play(bm, { at: (n, i) => ((i * 7) % 5) - 2 }), { beatMs: bm, barOf }).tempo;
  assert.equal(even.steady, true);
  assert.ok(Math.abs(even.pace - 1) < 0.02);
  assert.ok(even.jitterMs <= 3);
  // beats 0..8 at tempo, then each beat 25 % longer (pace 0.8)
  const slow = (t) => (t <= 8 ? t * bm : 8 * bm + (t - 8) * bm * 1.25);
  const T = play(bm, { at: (n) => slow(n.t) - n.t * bm });
  const s = perfMeasures(T, { beatMs: bm, barOf }).tempo;
  assert.equal(s.steady, false);
  assert.ok(s.drift < -0.15, 'drift ' + s.drift);
  assert.equal(s.bars.length, 4);
});

test('a constant delay changes neither sync nor spread; offsetMs takes it out of the rhythm numbers', () => {
  const bm = bpmMs(84);
  const T = play(bm, { at: (n) => 60 + (n.h === 'L' ? -20 : [60, 64, 67].indexOf(n.m) * 10) });
  const m0 = perfMeasures(T, { beatMs: bm, barOf });
  const m1 = perfMeasures(T, { beatMs: bm, barOf, offsetMs: 60 });
  assert.equal(m0.sync.medianMs, m1.sync.medianMs);
  assert.equal(m0.spread.medianMs, 20);
  assert.equal(m1.spread.medianMs, 20);
  assert.ok(m1.rhythm.medianMs < m0.rhythm.medianMs);
  assert.equal(m1.rhythm.onBeat, m1.rhythm.played);
});

test('a missed chord note and an extra key: one problem event, notes counted apart', () => {
  const bm = bpmMs(84);
  const T = play(bm, { skip: (n) => n.t === 3 && n.m === 64, extraKeys: [10.5 * bm] });
  const m = perfMeasures(T, { beatMs: bm, barOf });
  assert.equal(m.notes.missed, 1);
  assert.equal(m.notes.extra, 1);
  assert.equal(m.problem.events, 1);
  assert.deepEqual(m.problem.list[0], { t: 3, bar: 0, why: ['missed'] });
  assert.equal(m.spread.chords, 16); // the two keys played still make a chord
});

test('perfScore carries the measures; its pass rule is unchanged by them', () => {
  const bm = bpmMs(120);
  const T = play(bm, { at: (n) => (n.h === 'L' ? 100 : 0) }); // hands 100 ms apart
  const ps = perfScore(T, { beatMs: bm, barOf, presses: [] });
  assert.ok(ps.m && ps.fields);
  assert.equal(ps.fields.syncOut, 8);
  assert.equal(ps.fields.sync, 100);
  const f = perfFields(ps.m);
  assert.deepEqual(Object.keys(f), ['sync', 'syncOut', 'spread', 'loose', 'rhyMs', 'early', 'late', 'stab', 'drift', 'lenShort', 'lenSkip', 'prob']);
  const clean = perfScore(play(bm), { beatMs: bm, barOf, presses: [] });
  assert.equal(clean.pass, true);
  assert.equal(clean.fields.prob, 0);
});
