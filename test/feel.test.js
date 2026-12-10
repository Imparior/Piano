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
    assert.ok(r.slice(0, 4).every((x) => [0, 5].includes(x.m % 12)), 'landmarks C and F first');
    for (let i = 1; i < r.length; i++) assert.notEqual(r[i].m, r[i - 1].m, 'never the same key twice in a row');
    const phases = r.map((x) => x.ph);
    assert.deepEqual(phases, [...phases].sort(), 'phases in order');
    assert.equal(phases.includes(2), E.LADDER[s].oct.length > 1, 'across octaves only with two or more octaves');
  }
});

test('neighbours come in a random order, not a fixed cycle', () => {
  const seen = new Set();
  for (let i = 0; i < 40; i++) seen.add(E.feelRound(0).filter((x) => x.ph === 1).map((x) => x.m).join(','));
  assert.ok(seen.size > 5);
});

test('a missed note comes back after two others and never right after the same key', () => {
  const q = (ms) => ms.map((m) => ({ m, ph: 0, hand: 'r' }));
  // C F C F: C missed at 0 would land after the second C; it goes one later
  let r = E.feelRequeue(q([60, 65, 60, 65, 71]), 0, 0);
  assert.deepEqual(r.map((x) => x.m), [60, 65, 60, 65, 60, 71]); assert.equal(r[4].again, true);
  r = E.feelRequeue(q([60, 65, 67, 69]), 0, 0);
  assert.deepEqual(r.map((x) => x.m), [60, 65, 67, 60, 69]);
  // the last note missed: another key goes first
  for (let k = 0; k < 20; k++) {
    r = E.feelRequeue(q([60, 65, 71]), 2, 0);
    assert.equal(r.length, 5); assert.equal(r[4].m, 71); assert.notEqual(r[3].m, 71); assert.equal(r[3].hand, 'r');
  }
  // the original round is not changed
  const a = q([60, 65]); E.feelRequeue(a, 1, 0); assert.equal(a.length, 2);
  // random rounds with misses everywhere: never the same key twice in a row
  for (let k = 0; k < 200; k++) {
    let x = E.feelRound(k % 7);
    for (let i = 0; i < x.length && x.length < 30; i += 2) x = E.feelRequeue(x, i, k % 7);
    for (let i = 1; i < x.length; i++) assert.notEqual(x[i].m, x[i - 1].m);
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

test('tempo: start 30, +5 per round with at most 1 miss, step opens after a clean round at 40, cap 60', () => {
  const data = E.emptyData(), ok = Array(20).fill({ ok: true, ms: 900 });
  assert.equal(E.feelStep(E.feelLadder(data.feel), 0).bpm, 30);
  let r = E.feelFinish(data, 'White', 0, 30, ok);
  assert.equal(r.up, 35); assert.equal(r.unlock, null);
  const miss = { ok: false, ms: 2000, late: true };
  r = E.feelFinish(data, 'White', 0, 35, [...ok.slice(2), miss, miss]);
  assert.equal(r.clean, false); assert.equal(r.miss, 2); assert.equal(r.up, 35, 'two misses keep the tempo');
  r = E.feelFinish(data, 'White', 0, 35, [...ok.slice(1), miss]);
  assert.equal(r.clean, false); assert.equal(r.miss, 1); assert.equal(r.up, 40, 'one miss still adds 5 bpm');
  r = E.feelFinish(data, 'White', 0, 40, [...ok.slice(1), miss]);
  assert.equal(r.up, 45); assert.equal(r.unlock, null, 'a round with a miss never opens the next step');
  r = E.feelFinish(data, 'White', 0, 40, ok);
  assert.equal(r.unlock, 1); assert.equal(E.feelLadder(data.feel).open, 2);
  assert.equal(E.feelStatus(E.feelLadder(data.feel), 0), 'done');
  assert.equal(E.feelStatus(E.feelLadder(data.feel), 1), 'now');
  assert.equal(E.feelStatus(E.feelLadder(data.feel), 2), 'lock');
  assert.deepEqual(r.hist, [900, 900, 900, 900], 'medians of earlier rounds');
  r = E.feelFinish(data, 'White', 0, 50, ok); assert.equal(r.unlock, null, 'a done step opens nothing more');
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

test('the full stats export carries the By feel ladder', () => {
  const data = E.emptyData();
  E.feelFinish(data, 'White', 0, 30, Array(20).fill({ ok: true, ms: 900 }));
  const o = E.fullStats(data, { now: Date.now() });
  assert.equal(o.feel.White.steps[0].bpm, 35);
  assert.ok(o.fields.feel);
  assert.deepEqual(E.fullStats(E.emptyData()).feel, {});
});
