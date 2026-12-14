import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';

// two bars of 3/4: a step per beat in bar 0, a chord on beat 2 of bar 1
const bars = [{ t: 0, len: 3 }, { t: 3, len: 3 }];
const steps = [
  { t: 0, notes: [{ m: 70 }] }, { t: 1, notes: [{ m: 69 }] }, { t: 2.5, notes: [{ m: 70 }, { m: 55 }] },
  { t: 3, notes: [{ m: 67 }] }, { t: 4, notes: [{ m: 62 }, { m: 74 }, { m: 62 }] },
];

test('holdStart: bar 0-based, beat 1-based and fractional, expected notes sorted and unique', () => {
  assert.deepEqual(E.holdStart(steps, 0, bars, 100, 'R'), { at: 100, bar: 0, beat: 1, step: 0, exp: [70], hands: 'R' });
  assert.deepEqual(E.holdStart(steps, 2, bars, 5, 'B'), { at: 5, bar: 0, beat: 3.5, step: 2, exp: [55, 70], hands: 'B' });
  const h = E.holdStart(steps, 4, bars, 0, 'B');
  assert.equal(h.bar, 1); assert.equal(h.beat, 2); assert.deepEqual(h.exp, [62, 74]);
});

test('holdStart: an index past the end is the last step, no steps = no row', () => {
  assert.equal(E.holdStart(steps, 99, bars, 0, 'R').step, 4);
  assert.equal(E.holdStart([], 0, bars, 0, 'R'), null);
});

test('stepAtBeat: first step not more than a quarter beat behind the beat', () => {
  assert.equal(E.stepAtBeat(steps, 0), 0);
  assert.equal(E.stepAtBeat(steps, 1.1), 1);
  assert.equal(E.stepAtBeat(steps, 1.3), 2);
  assert.equal(E.stepAtBeat(steps, 99), 4);
  assert.equal(E.stepAtBeat([], 1), -1);
});

test('holdRows: ms on the run zero, the delay taken off, negative before the first key', () => {
  const holds = [{ at: 1000, dur: 250.4, bar: 0, beat: 1, step: 0, exp: [70], hands: 'R' }, { at: 1900, dur: 120, bar: 0, beat: 2, step: 1, exp: [69], hands: 'R' }];
  assert.deepEqual(E.holdRows(holds, 1300), [[-300, 250, 0, 1, 0, [70], 'R'], [600, 120, 0, 2, 1, [69], 'R']]);
  assert.deepEqual(E.holdRows(holds, 1300, 40), [[-340, 250, 0, 1, 0, [70], 'R'], [560, 120, 0, 2, 1, [69], 'R']]);
  assert.deepEqual(E.holdRows([], 1300), []);
  assert.deepEqual(E.holdRows(undefined, 1300), []);
  assert.equal(E.holdRows(holds, 0)[0][0], 0); // no zero yet: the hold is at zero
});

test('a run keeps names and hints (and a run without them stays unknown)', () => {
  const prog = E.emptyProgress();
  E.recordRun(prog, 'x', '0-1', { hands: 'R', errs: 0, ms: 5000, tempo: 100, missed: [], mode: 'notes', names: 'hold', hints: [[-10, 200, 0, 1, 0, [70], 'R']], keys: [] }, 1000);
  E.recordRun(prog, 'x', '0-1', { hands: 'R', errs: 0, ms: 5000, tempo: 100, missed: [], mode: 'notes', names: 'hold', hints: [], keys: [] }, 2000);
  E.recordRun(prog, 'x', '0-1', { hands: 'R', errs: 0, ms: 5000, tempo: 100, missed: [], mode: 'notes', keys: [] }, 3000);
  const [a, b, c] = prog.log;
  assert.equal(a.names, 'hold'); assert.deepEqual(a.hints, [[-10, 200, 0, 1, 0, [70], 'R']]);
  assert.equal(b.names, 'hold'); assert.deepEqual(b.hints, []);
  assert.equal(c.names, undefined); assert.equal(c.hints, undefined);
  assert.ok(!('hint' in a), 'a hold never sets hint');
});
