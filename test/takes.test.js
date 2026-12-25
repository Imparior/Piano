import test from 'node:test';
import assert from 'node:assert/strict';
import { fullTries } from '../js/engine/replay.js';

const k = [[0, 60, 80, 300, 0, 1]];
const row = (t, range, extra = {}) => ({ t, song: 'shchedryk', range, hands: 'B', mode: 'notes', keys: k, ...extra });

test('old takes: finished tries from bar 1 of 16 bars or more, newest first', () => {
  const log = [
    row(1, '0-24'), row(2, '0-69'), row(3, '0-8'), row(4, '8-69'), row(5, '0-69', { ab: 1 }),
    row(6, '0-16', { song: 'shchedryk-v1' }), row(7, '0-24', { song: 'shchedryk~fifth' }), row(8, '0-24', { song: 'ode' }),
    row(9, '0-24', { keys: [], thin: 1 }), row(10, '0-24', { win: [0, 4] }), row(11, '0-24', { rt: { s: 'tap' } }),
  ];
  assert.deepEqual(fullTries(log, 'shchedryk', 69).map((r) => r.t), [7, 6, 2, 1]);
});

test('old takes: a piece shorter than 16 bars needs all of it', () => {
  const log = [row(1, '0-8', { song: 'ode' }), row(2, '0-4', { song: 'ode' })];
  assert.deepEqual(fullTries(log, 'ode', 8).map((r) => r.t), [1]);
});
