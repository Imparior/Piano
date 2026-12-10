import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';

const WHITE = [0, 2, 4, 5, 7, 9, 11];
const oct = (m) => Math.floor(m / 12) - 1;

test('a round: 20 notes, inside the step octaves, white keys by default, landmarks first', () => {
  for (let s = 0; s < E.LADDER.length; s++) {
    const r = E.feelRound(s, 'White');
    assert.equal(r.length, E.FEEL.ROUND);
    for (const x of r) { assert.ok(E.LADDER[s].oct.includes(oct(x.m)), 'octave ' + x.m); assert.ok(WHITE.includes(x.m % 12)); }
    assert.deepEqual(r.slice(0, 4).map((x) => x.m % 12), [0, 5, 0, 5]);
    for (let i = 1; i < r.length; i++) if (r[i].ph === 3) assert.notEqual(r[i].m, r[i - 1].m, 'no same key twice in the random part');
    const phases = r.map((x) => x.ph);
    assert.deepEqual(phases, [...phases].sort(), 'phases in order');
    assert.equal(phases.includes(2), E.LADDER[s].oct.length > 1, 'across octaves only with two or more octaves');
  }
});

test('hands: one-hand steps keep their hand, both-hand steps split at octave 4', () => {
  assert.ok(E.feelRound(0).every((x) => x.hand === 'r'));
  assert.ok(E.feelRound(1).every((x) => x.hand === 'l'));
  for (const x of E.feelRound(6)) assert.equal(x.hand, oct(x.m) >= 4 ? 'r' : 'l');
  assert.equal(E.feelHand(2, 60), 'r'); assert.equal(E.feelHand(2, 59), 'l');
});

test('All keys adds black keys in the random part', () => {
  let black = 0;
  for (let i = 0; i < 30; i++) black += E.feelRound(0, 'All').filter((x) => !WHITE.includes(x.m % 12)).length;
  assert.ok(black > 0);
});

test('tempo: start 30, +5 per clean round, step opens after a clean round at 40, cap 60', () => {
  const data = E.emptyData(), ok = Array(20).fill({ ok: true, ms: 900 });
  assert.equal(E.feelStep(E.feelLadder(data.feel), 0).bpm, 30);
  let r = E.feelFinish(data, 'White', 0, 30, ok);
  assert.equal(r.up, 35); assert.equal(r.unlock, null);
  r = E.feelFinish(data, 'White', 0, 35, [...ok.slice(1), { ok: false, ms: 2000, late: true }]);
  assert.equal(r.clean, false); assert.equal(r.up, 35, 'a miss keeps the tempo');
  r = E.feelFinish(data, 'White', 0, 35, ok); assert.equal(r.up, 40);
  r = E.feelFinish(data, 'White', 0, 40, ok);
  assert.equal(r.unlock, 1); assert.equal(E.feelLadder(data.feel).open, 2);
  assert.equal(E.feelStatus(E.feelLadder(data.feel), 0), 'done');
  assert.equal(E.feelStatus(E.feelLadder(data.feel), 1), 'now');
  assert.equal(E.feelStatus(E.feelLadder(data.feel), 2), 'lock');
  assert.deepEqual(r.hist, [900, 900, 900], 'medians of earlier rounds');
  r = E.feelFinish(data, 'White', 0, 45, ok); assert.equal(r.unlock, null, 'a done step opens nothing more');
  for (let i = 0; i < 6; i++) E.feelFinish(data, 'White', 0, 60, ok);
  assert.equal(E.feelStep(E.feelLadder(data.feel), 0).bpm, 60);
  assert.equal(E.feelLadder(data.feel, 'All').open, 1, 'White and All keys have their own steps');
});

test('a round ended early is never clean', () => {
  const data = E.emptyData();
  const r = E.feelFinish(data, 'White', 0, 40, [{ ok: true, ms: 500 }], false);
  assert.equal(r.clean, false); assert.equal(r.unlock, null); assert.equal(r.up, 30);
});

test('attempt log entry and backup / merge keep By feel progress', () => {
  const a = E.feelAttempt({ m: 60, res: { ok: false, late: true, ms: 2000 }, step: 0, bpm: 30, again: false, now: 5 });
  assert.equal(a.mode, 'feel'); assert.equal(a.key, 'pitch:60'); assert.equal(a.late, 1); assert.equal(a.first, 0);
  const d1 = E.emptyData();
  for (const b of [30, 35, 40]) E.feelFinish(d1, 'White', 0, b, Array(20).fill({ ok: true, ms: 800 }));
  E.logAttempt(d1, a);
  const back = E.parseBackup(E.toBackup(d1));
  assert.deepEqual(back.feel, d1.feel); assert.equal(back.log.length, 1);
  const d2 = E.emptyData();
  E.feelFinish(d2, 'White', 1, 30, [{ ok: true, ms: 700 }]);
  const m = E.mergeData(d2, d1).data;
  assert.equal(m.feel.White.open, 2);
  assert.equal(m.feel.White.steps[0].bpm, 45);
  assert.equal(E.parseBackup(JSON.stringify({ v: 1, items: {}, feel: { White: { open: 99, steps: { 0: { bpm: 999, hist: ['x', 5] }, __proto__: {} } } } })).feel.White.open, 7);
});
