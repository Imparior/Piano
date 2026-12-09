import test from 'node:test';
import assert from 'node:assert/strict';
import { createTiming } from '../js/engine/timing.js';

// 72 bpm: one beat = 833 ms. Motif: quarter, two eighths, quarter; a dotted half in the left hand.
const BEAT = 833;
const notes = () => [
  { m: 55, t: 0, d: 3, h: 'L', bar: 0 },
  { m: 70, t: 0, d: 1, h: 'R', bar: 0 },
  { m: 69, t: 1, d: 0.5, h: 'R', bar: 0 },
  { m: 70, t: 1.5, d: 0.5, h: 'R', bar: 0 },
  { m: 67, t: 2, d: 1, h: 'R', bar: 0 },
];
const mk = () => createTiming({ notes: notes(), beatMs: BEAT, t0: 10000 });

test('on time, early, late and extra presses', () => {
  const T = mk();
  assert.equal(T.press(70, 10000 + 100).s.j, 'ok'); // inside 15 % of a beat (125 ms)
  assert.equal(T.press(55, 10000 - 200).s.j, 'early');
  assert.equal(T.press(69, 10000 + BEAT + 200).s.j, 'late');
  assert.equal(T.press(62, 10000 + BEAT).type, 'extra'); // no such note
  assert.equal(T.press(67, 10000).type, 'extra'); // right key, far from its beat (2 beats early)
  assert.equal(T.extra, 2);
});

test('the ok window is never tighter than 80 ms', () => {
  const T = createTiming({ notes: [{ m: 60, t: 0, d: 1 }], beatMs: 300, t0: 0 }); // 15 % = 45 ms
  assert.equal(T.press(60, 75).s.j, 'ok');
});

test('same pitch twice: each press goes to the nearest pending note', () => {
  const T = mk();
  assert.equal(T.press(70, 10000).s.n.t, 0);
  T.release(70, 10700);
  assert.equal(T.press(70, 10000 + 1.5 * BEAT + 20).s.n.t, 1.5);
});

test('missed notes are marked when the playhead has passed them', () => {
  const T = mk();
  assert.equal(T.tick(10000 + 0.2 * BEAT).length, 0);
  assert.deepEqual(T.tick(10000 + 0.31 * BEAT).map((s) => s.n.m).sort(), [55, 70]);
  assert.equal(T.press(70, 10000 + 0.35 * BEAT).type, 'extra'); // already judged
});

test('hold is judged at release: 60 % of the length, only for notes of a beat or longer', () => {
  const T = mk();
  T.press(55, 10000); T.press(70, 10000);
  assert.equal(T.release(70, 10000 + 0.55 * BEAT).short, true);
  assert.equal(T.release(55, 10000 + 2.0 * BEAT).short, false); // 67 % of three beats
  T.press(69, 10000 + BEAT);
  assert.equal(T.release(69, 10000 + BEAT + 50).short, false); // an eighth is never "short"
});

test('a plain finger change at any point after 60 % is fine (no dead zone)', () => {
  for (const at of [0.62, 0.8, 1.0]) {
    const T = mk();
    T.press(70, 10000);
    assert.equal(T.release(70, 10000 + at * BEAT).short, false, String(at));
  }
});

test('fill grows while the key is down and freezes at release', () => {
  const T = mk();
  const s = T.press(55, 10000).s;
  assert.equal(T.fill(s, 10000 + 1.5 * BEAT), 0.5);
  T.release(55, 10000 + 1.5 * BEAT);
  assert.equal(T.fill(s, 10000 + 3 * BEAT), 0.5);
});

test('summary lists issues per bar and knows a clean run', () => {
  const T = mk();
  T.press(55, 10000); T.press(70, 10000); T.release(70, 10000 + 0.9 * BEAT);
  T.press(69, 10000 + BEAT + 200); T.release(69, 10000 + 1.5 * BEAT);
  T.press(70, 10000 + 1.5 * BEAT); T.release(70, 10000 + 2 * BEAT);
  T.release(55, 10000 + 1.0 * BEAT);
  T.tick(10000 + 2.4 * BEAT);
  assert.equal(T.over(10000 + 3.2 * BEAT), false);
  assert.equal(T.over(10000 + 3.4 * BEAT), true);
  const sum = T.summary();
  assert.equal(sum.clean, false);
  assert.deepEqual(sum.issues.map((i) => [i.m, i.what]), [[55, 'short'], [69, 'late'], [67, 'miss']]);

  const C = mk();
  for (const n of notes()) { C.press(n.m, 10000 + n.t * BEAT); C.release(n.m, 10000 + (n.t + n.d * 0.9) * BEAT); }
  assert.equal(C.summary().clean, true);
});

test('windows scale with the tempo: at 30 % tempo a note 200 ms off is still on time, at full tempo 120 ms off is late', () => {
  const slow = createTiming({ notes: [{ m: 60, t: 0, d: 1 }], beatMs: 1667, t0: 0 });
  assert.equal(slow.press(60, 200).s.j, 'ok');
  const fast = createTiming({ notes: [{ m: 60, t: 0, d: 1 }], beatMs: 500, t0: 0 });
  assert.equal(fast.press(60, 120).s.j, 'late');
  // 40 % of a beat away is not this note: an extra key, and the note stays missed
  const far = createTiming({ notes: [{ m: 60, t: 0, d: 1 }], beatMs: 1667, t0: 0 });
  assert.equal(far.press(60, 700).type, 'extra');
});
