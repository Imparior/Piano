import test from 'node:test';
import assert from 'node:assert/strict';
import { createTiming, rhythmScore } from '../js/engine/timing.js';

// 60 bpm: one beat = 1000 ms. 16 quarter notes, one per beat, plus a 2-beat note at the end.
const BEAT = 1000;
const notes = () => [...Array(16)].map((_, i) => ({ m: 60 + (i % 5), t: i, d: 1, h: 'R' })).concat([{ m: 67, t: 16, d: 2, h: 'R' }]);
function run(offset = (i) => 0, { skip = [], extra = 0, short = [] } = {}) {
  const T = createTiming({ notes: notes(), beatMs: BEAT, t0: 0 });
  notes().forEach((n, i) => {
    if (skip.includes(i)) return;
    const at = n.t * BEAT + offset(i);
    T.press(n.m, at);
    T.release(n.m, at + (short.includes(i) ? 0.3 : 0.9) * n.d * BEAT);
  });
  for (let k = 0; k < extra; k++) T.press(100, 500 + k * BEAT);
  T.tick(30 * BEAT);
  return T;
}

test('all on the beat: pass, steady', () => {
  const r = rhythmScore(run(), { beatMs: BEAT });
  assert.deepEqual([r.onBeat, r.total, r.missed, r.extra, r.tempo, r.pass], [17, 17, 0, 0, 'steady', true]);
  assert.deepEqual(r.lengths, { total: 17, short: 0 });
});

test('graded: 14 of 17 on the beat (82 %) does not pass, 15 of 17 (88 %) does', () => {
  const off3 = rhythmScore(run((i) => (i < 3 ? 200 : 0)), { beatMs: BEAT });
  assert.equal(off3.onBeat, 14);
  assert.equal(off3.pass, false);
  const off2 = rhythmScore(run((i) => (i < 2 ? -200 : 0)), { beatMs: BEAT });
  assert.equal(off2.onBeat, 15);
  assert.equal(off2.pass, true);
});

test('one missed note passes, two do not (Viktor 2026-12-11); one extra key passes, two do not; short holds are counted, not failed', () => {
  const miss = rhythmScore(run(undefined, { skip: [5] }), { beatMs: BEAT });
  assert.deepEqual([miss.missed, miss.pass], [1, true]);
  const miss2 = rhythmScore(run(undefined, { skip: [5, 9] }), { beatMs: BEAT });
  assert.deepEqual([miss2.missed, miss2.pass], [2, false]);
  const both = rhythmScore(run(undefined, { skip: [5], extra: 1 }), { beatMs: BEAT });
  assert.deepEqual([both.missed, both.extra, both.pass], [1, 1, true]);
  assert.equal(rhythmScore(run(undefined, { extra: 1 }), { beatMs: BEAT }).pass, true);
  assert.equal(rhythmScore(run(undefined, { extra: 2 }), { beatMs: BEAT }).pass, false);
  const sh = rhythmScore(run(undefined, { short: [3, 16] }), { beatMs: BEAT });
  assert.deepEqual([sh.lengths.short, sh.pass], [2, true]);
});

test('tempo: rushing, dragging; a constant delay stays steady', () => {
  const rush = rhythmScore(run((i) => -i * 12), { beatMs: BEAT }); // every beat 12 ms short: about 1 % fast
  assert.equal(rush.tempo, 'steady'); // inside the 5 % tolerance
  const rush2 = rhythmScore(run((i) => -i * 15), { beatMs: BEAT, paceTol: 0.01 });
  assert.equal(rush2.tempo, 'rushing');
  assert.ok(rush2.pace > 1);
  const drag = rhythmScore(run((i) => i * 18), { beatMs: BEAT, paceTol: 0.01 });
  assert.equal(drag.tempo, 'dragging');
  assert.ok(drag.pace < 1);
  const lag = rhythmScore(run(() => 120), { beatMs: BEAT });
  assert.equal(lag.tempo, 'steady');
  assert.equal(lag.onBeat, 17); // 120 ms late is inside the 150 ms window at 60 bpm
});

test('tap calibration offset re-judges played notes', () => {
  const T = run(() => 200); // 200 ms late everywhere: Bluetooth plus audio
  assert.equal(rhythmScore(T, { beatMs: BEAT }).onBeat, 0);
  assert.equal(rhythmScore(T, { beatMs: BEAT, offsetMs: 190 }).onBeat, 17);
});

test('too few notes: tempo unknown; an empty run does not pass', () => {
  const T = createTiming({ notes: [{ m: 60, t: 0, d: 1 }, { m: 62, t: 1, d: 1 }], beatMs: BEAT, t0: 0 });
  T.press(60, 0); T.press(62, BEAT);
  assert.equal(rhythmScore(T, { beatMs: BEAT }).tempo, null);
  assert.equal(rhythmScore({ states: [], extra: 0 }, { beatMs: BEAT }).pass, false);
});

// 0.23.0: the pace is read from the keys in order, so it holds when he leaves the judging window (30 % of a beat)
const drift = (k, o = {}) => run((i) => Math.round(notes()[i].t * BEAT * (k - 1)), o); // his beat lasts k of the set beat

test('tempo: far ahead of the line is rushing, far behind is dragging, with the played pace (0.22.3: "slower" or "steady")', () => {
  // 8 % fast over 18 beats: from the sixth note on every key is outside the window, later ones match other notes
  const fast = rhythmScore(drift(0.92), { beatMs: BEAT });
  assert.ok(fast.missed >= 5 && fast.extra >= 5, 'most keys no longer match their note');
  assert.deepEqual([fast.tempo, fast.pace, fast.paceWhy], ['rushing', 1.09, null]);
  const slow = rhythmScore(drift(1.12), { beatMs: BEAT });
  assert.deepEqual([slow.tempo, slow.pace], ['dragging', 0.89]);
  for (const k of [0.88, 0.94, 0.97, 1.03, 1.06, 1.1]) {
    const r = rhythmScore(drift(k), { beatMs: BEAT });
    assert.ok(Math.abs(r.pace - 1 / k) < 0.011, 'beat ' + k + ': pace ' + r.pace);
    assert.equal(r.tempo, 1 / k > 1.05 ? 'rushing' : 1 / k < 0.95 ? 'dragging' : 'steady', 'beat ' + k);
  }
});

test('tempo: wrong keys in time still tell the pace; a chord is one onset; both hands a little apart too', () => {
  // every key wrong (all extra, all notes missed), played 10 % slow
  const T = createTiming({ notes: notes(), beatMs: BEAT, t0: 0 });
  notes().forEach((n) => T.press(90, n.t * BEAT * 1.1));
  T.tick(40 * BEAT);
  const r = rhythmScore(T, { beatMs: BEAT });
  assert.deepEqual([r.missed, r.extra, r.tempo, r.pace], [17, 17, 'dragging', 0.91]);
  // chords of three keys rolled within 30 ms, a melody note with each, 6 % fast
  const ch = [];
  for (let i = 0; i < 8; i++) { ch.push({ m: 48, t: i * 2, d: 2, h: 'L' }, { m: 52, t: i * 2, d: 2, h: 'L' }, { m: 55, t: i * 2, d: 2, h: 'L' }, { m: 72, t: i * 2, d: 1, h: 'R' }, { m: 74, t: i * 2 + 1, d: 1, h: 'R' }); }
  const C = createTiming({ notes: ch, beatMs: 600, t0: 0 });
  for (let i = 0; i < 8; i++) { const at = i * 2 * 600 * 0.94; C.press(48, at); C.press(52, at + 15); C.press(55, at + 30); C.press(72, at + 40); C.press(74, at + 600 * 0.94); }
  C.tick(1e6);
  const rc = rhythmScore(C, { beatMs: 600 });
  assert.deepEqual([rc.tempo, rc.pace], ['rushing', 1.06]);
});

test('tempo: keys that do not fit the notes: the judged notes while few are off, else no verdict', () => {
  // one note left out: 16 keys for 17 onsets, 1 of 17 missed: the judged notes still tell
  const one = rhythmScore(run(undefined, { skip: [5] }), { beatMs: BEAT });
  assert.deepEqual([one.missed, one.tempo, one.paceWhy], [1, 'steady', null]);
  // a third of the notes left out: no pace is better than a wrong one
  const many = rhythmScore(run(undefined, { skip: [2, 5, 7, 9, 11, 13] }), { beatMs: BEAT });
  assert.deepEqual([many.missed, many.tempo, many.pace, many.paceWhy], [6, null, null, 'off']);
  // two notes: too few to tell
  const T = createTiming({ notes: [{ m: 60, t: 0, d: 1 }, { m: 62, t: 1, d: 1 }], beatMs: BEAT, t0: 0 });
  T.press(60, 0); T.press(62, BEAT);
  assert.equal(rhythmScore(T, { beatMs: BEAT }).paceWhy, 'few');
  // an object without the key list (older callers): the judged notes, as before
  const plain = run((i) => i * 18);
  const r = rhythmScore({ states: plain.states, extra: 0 }, { beatMs: BEAT, paceTol: 0.01 });
  assert.equal(r.tempo, 'dragging');
});
