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

test('a missed note fails; one extra key passes, two do not; short holds are counted, not failed', () => {
  const miss = rhythmScore(run(undefined, { skip: [5] }), { beatMs: BEAT });
  assert.deepEqual([miss.missed, miss.pass], [1, false]);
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
