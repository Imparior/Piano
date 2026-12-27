// 0.100.0: a run with a stop passes no step, and from memory is never planned by itself (Viktor 2026-12-26).
import test from 'node:test';
import assert from 'node:assert/strict';
import { SHCHEDRYK as SONG } from '../js/songs/shchedryk.js';
import { GUIDE, passed } from '../js/engine/guide.js';
import { blockSteps } from '../js/engine/guiderun.js';

const run = (o = {}) => ({ counted: true, done: true, problem: 0, hes: 0, from: 0, to: 4, hands: 'B', shown: 1, stage: 'practice', bars: {}, ...o });

test('a clean run with a stop does not pass; an even one does, the first time', () => {
  assert.equal(passed([run({ hes: 1 })], 'B').B.size, 0);
  assert.equal(passed([run()], 'B').B.size, 4);
  assert.equal(passed([run({ hes: 1 })], 'B', true).B.size, 4, 'Flow still counts it as played');
});

test('a run with one hand passes that hand only', () => {
  const p = passed([run({ hands: 'R' })], 'B');
  assert.deepEqual([p.R.size, p.L.size, p.B.size], [4, 0, 0]);
});

test('no Memory step unless planned on purpose', () => {
  assert.equal(GUIDE.memory, false);
  const st = blockSteps({ kind: 'learn', from: 4, to: 8, hands: 'B' }, SONG);
  assert.deepEqual(st.map((s) => s.id), ['B']);
});
