import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';

const WHITE = [0, 2, 4, 5, 7, 9, 11];
const oct = (m) => Math.floor(m / 12) - 1;

test('a round: 20 notes, inside the step octaves, white keys by default, random from the first note', () => {
  for (let s = 0; s < E.LADDER.length; s++) {
    const r = E.feelRound(s, 'White');
    assert.equal(r.length, E.FEEL.ROUND);
    for (const x of r) { assert.ok(E.LADDER[s].oct.includes(oct(x.m)), 'octave ' + x.m); assert.ok(WHITE.includes(x.m % 12)); }
    for (let i = 1; i < r.length; i++) assert.notEqual(r[i].m, r[i - 1].m, 'never the same key twice in a row');
  }
  const firsts = new Set();
  for (let i = 0; i < 60; i++) firsts.add(E.feelRound(0)[0].m % 12);
  assert.ok(firsts.size > 3, 'the first note is not always a landmark');
  // a shuffled bag: in a one-octave step of 7 keys every key comes at least twice in 20
  for (let k = 0; k < 20; k++) { const r = E.feelRound(0); for (const pc of WHITE) assert.ok(r.filter((x) => x.m % 12 === pc).length >= 2); }
});

test('a round never goes A B A: a new bag does not start with one of the last two keys', () => {
  // fails without the rule: six rounds in ten of a one-octave step had a key again after one other ("F4 E4 F4") where a new bag began
  for (let s = 0; s < E.LADDER.length; s++) {
    for (let k = 0; k < 300; k++) {
      const r = E.feelRound(s, k % 2 ? 'All' : 'White');
      for (let i = 2; i < r.length; i++) assert.notEqual(r[i].m, r[i - 2].m, 'step ' + s + ': ' + r.map((x) => x.m).join(' '));
    }
  }
  // and every key still comes about equally often
  for (let k = 0; k < 50; k++) { const r = E.feelRound(0); for (const pc of WHITE) { const c = r.filter((x) => x.m % 12 === pc).length; assert.ok(c >= 2 && c <= 3, 'count ' + c); } }
});

test('the order is random, not a fixed cycle', () => {
  const seen = new Set();
  for (let i = 0; i < 40; i++) seen.add(E.feelRound(0).map((x) => x.m).join(','));
  assert.ok(seen.size > 30);
});

test('a missed note comes back after two others and never right after the same key', () => {
  const q = (ms) => ms.map((m) => ({ m, hand: 'r' }));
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

test('tempo rule: +10 / +5 / same / -5 by misses and the median against the beat', () => {
  const B = 2000; // 30 bpm
  assert.deepEqual(E.tempoNext(30, 0, 1100, B), { up: 40, why: 'ten' }, 'median under 60 % of the beat');
  assert.deepEqual(E.tempoNext(30, 1, 600, B), { up: 60, why: 'jump' }, 'under 40 %: straight to where 0,6 s is 60 % of the beat');
  assert.deepEqual(E.tempoNext(30, 0, 300, B), { up: 60, why: 'jump' }, 'at most +30 a round');
  assert.deepEqual(E.tempoNext(30, 2, 300, B), { up: 30, why: 'miss' }, '2 misses: no jump');
  assert.deepEqual(E.tempoNext(30, 0, 790, B), { up: 45, why: 'jump' });
  assert.deepEqual(E.tempoNext(30, 1, 1199, B), { up: 40, why: 'ten' });
  assert.deepEqual(E.tempoNext(30, 1, 1200, B), { up: 35, why: 'five' }, '60 % itself is +5');
  assert.deepEqual(E.tempoNext(30, 0, 1599, B), { up: 35, why: 'five' });
  assert.deepEqual(E.tempoNext(30, 0, 1600, B), { up: 30, why: 'slow' }, 'slower than 80 % keeps the tempo');
  assert.deepEqual(E.tempoNext(40, 2, 500, 1500), { up: 40, why: 'miss' }, '2 misses keep it');
  assert.deepEqual(E.tempoNext(40, 3, 500, 1500), { up: 40, why: 'miss' }, '3 misses keep it');
  assert.deepEqual(E.tempoNext(40, 4, 500, 1500), { up: 35, why: 'down' }, '4 misses step back');
  assert.deepEqual(E.tempoNext(30, 9, 500, 2000), { up: 25, why: 'down' }, 'under 30 too (2026-12-11)');
  assert.deepEqual(E.tempoNext(20, 9, 500, 3000), { up: 20, why: 'down' }, 'never under 20');
  assert.deepEqual(E.tempoNext(40, 0, 100, 1500, { complete: false }), { up: 40, why: 'short' }, 'a round ended early changes nothing');
  assert.equal(E.tempoNext(115, 0, 100, 500).up, E.FEEL.MAX, 'capped');
});

test('ladder: start 30, next step opens after a round with at most 1 miss at 40 bpm', () => {
  const data = E.emptyData(), ok = (ms) => Array(20).fill({ ok: true, ms });
  assert.equal(E.feelStep(E.feelLadder(data.feel), 0).bpm, 30);
  let r = E.feelFinish(data, 'White', 0, 30, ok(1100));
  assert.equal(r.up, 40); assert.equal(r.why, 'ten'); assert.equal(r.unlock, null); assert.equal(r.beatMs, 2000);
  const miss = { ok: false, ms: 2000, late: true };
  r = E.feelFinish(data, 'White', 0, 40, [...ok(1000).slice(2), miss, miss]);
  assert.equal(r.clean, false); assert.equal(r.miss, 2); assert.equal(r.up, 40, 'two misses keep the tempo'); assert.equal(r.unlock, null);
  r = E.feelFinish(data, 'White', 0, 40, [...ok(1000).slice(1), miss]);
  assert.equal(r.miss, 1); assert.equal(r.up, 45, 'median 1,0 s on a 1,5 s beat: +5');
  assert.equal(r.unlock, 1, 'one miss at 40 bpm opens the next step'); assert.equal(E.feelLadder(data.feel).open, 2);
  assert.equal(E.feelStatus(E.feelLadder(data.feel), 0), 'done');
  assert.equal(E.feelStatus(E.feelLadder(data.feel), 1), 'now');
  assert.equal(E.feelStatus(E.feelLadder(data.feel), 2), 'lock');
  assert.deepEqual(r.hist, [1100, 1000], 'medians of earlier rounds');
  r = E.feelFinish(data, 'White', 0, 50, ok(500)); assert.equal(r.unlock, null, 'a done step opens nothing more');
  r = E.feelFinish(data, 'White', 1, 35, ok(500)); assert.equal(r.unlock, null, 'under 40 bpm opens nothing');
  r = E.feelFinish(data, 'White', 1, 45, Array(5).fill(miss).concat(ok(500).slice(5)));
  assert.equal(r.up, 40, '5 misses: -5'); assert.equal(r.why, 'down');
  assert.equal(E.feelLadder(data.feel, 'All').open, 1, 'White and All keys have their own steps');
});

test('a round ended early is never clean', () => {
  const data = E.emptyData();
  const r = E.feelFinish(data, 'White', 0, 40, [{ ok: true, ms: 500 }], false);
  assert.equal(r.clean, false); assert.equal(r.unlock, null); assert.equal(r.up, 40); assert.equal(r.why, 'short');
});

test('attempt log entry and backup / merge keep By feel progress', () => {
  const a = E.feelAttempt({ m: 60, res: { ok: false, late: true, ms: 2000 }, step: 0, bpm: 30, again: false, now: 5 });
  assert.equal(a.mode, 'feel'); assert.equal(a.key, 'pitch:60'); assert.equal(a.late, 1); assert.equal(a.first, 0);
  const d1 = E.emptyData();
  for (const b of [30, 35, 40]) E.feelFinish(d1, 'White', 0, b, Array(20).fill({ ok: true, ms: 1400 }));
  E.logAttempt(d1, a);
  const back = E.parseBackup(E.toBackup(d1));
  assert.deepEqual(back.feel, d1.feel); assert.equal(back.log.length, 1);
  const d2 = E.emptyData();
  E.feelFinish(d2, 'White', 1, 30, [{ ok: true, ms: 700 }]);
  const m = E.mergeData(d2, d1).data;
  assert.equal(m.feel.White.open, 2);
  assert.equal(m.feel.White.steps[0].bpm, 40);
  assert.equal(E.parseBackup(JSON.stringify({ v: 1, items: {}, feel: { White: { open: 99, steps: { 0: { bpm: 999, hist: ['x', 5] }, __proto__: {} } } } })).feel.White.open, 7);
});

test('the full stats export carries the By feel ladder', () => {
  const data = E.emptyData();
  E.feelFinish(data, 'White', 0, 30, Array(20).fill({ ok: true, ms: 900 }));
  const o = E.fullStats(data, { now: Date.now() });
  assert.equal(o.feel.White.steps[0].bpm, 40, 'median 0,9 s on a 2 s beat: +10');
  assert.ok(o.fields.feel);
  assert.deepEqual(E.fullStats(E.emptyData()).feel, {});
});

// 0.22.5, check thread
test('a new By feel step starts near the tempo of the step below; a step back needs two good rounds to go up again', () => {
  assert.equal(E.feelStep({ open: 2, steps: { 0: { bpm: 70, n: 2, hist: [] } } }, 1).bpm, 50);
  assert.equal(E.feelStep({ open: 2, steps: { 0: { bpm: 110, n: 2, hist: [] } } }, 1).bpm, 60);
  assert.equal(E.feelStep({ open: 2, steps: { 0: { bpm: 50, n: 2, hist: [] } } }, 1).bpm, 30);
  assert.equal(E.feelStep({ open: 1, steps: {} }, 0).bpm, 30);
  assert.equal(E.startBpm({ bpm: 72, n: 1 }), 50, 'steps of 5');
  const data = { feel: { White: { open: 1, steps: { 0: { bpm: 70, n: 3, hist: [] } } } } };
  const good = () => Array.from({ length: 20 }, () => ({ ok: true, ms: 650 })), bad = () => good().map((r, i) => (i < 4 ? { ok: false, ms: 857 } : r));
  let r = E.feelFinish(data, 'White', 0, 70, bad());
  assert.equal(r.why, 'down'); assert.equal(r.up, 65);
  r = E.feelFinish(data, 'White', 0, 65, good()); // 650 of 923 ms: under 80 %, +5 by the rule
  assert.equal(r.why, 'steady'); assert.equal(r.up, 65); assert.equal(r.to, 70);
  assert.equal(data.feel.White.steps[0].bpm, 65);
  r = E.feelFinish(data, 'White', 0, 65, good());
  assert.equal(r.why, 'five'); assert.equal(r.up, 70);
  r = E.feelFinish(data, 'White', 0, 70, good());
  assert.notEqual(r.why, 'steady', 'without a step back the rule is as before');
  // a round ended early changes nothing
  data.feel.White.steps[0] = { bpm: 65, n: 5, hist: [], fell: { bpm: 70, ok: 1 } };
  r = E.feelFinish(data, 'White', 0, 65, good().slice(0, 5), false);
  assert.equal(r.why, 'short'); assert.deepEqual(data.feel.White.steps[0].fell, { bpm: 70, ok: 1 });
  assert.deepEqual(E.cleanFeel(data.feel).White.steps[0].fell, { bpm: 70, ok: 1 });
});

test('By feel: a learner too slow for 30 bpm steps back to 25 and 20, never under (2026-12-11)', () => {
  const data = {};
  const slow = Array.from({ length: 20 }, (_, i) => ({ ok: i % 2 === 0, ms: 1800 })); // 10 missed, the rest at 1,8 s
  let r = E.feelFinish(data, 'White', 0, 30, slow);
  assert.equal(r.up, 25); assert.equal(r.why, 'down');
  r = E.feelFinish(data, 'White', 0, 25, slow);
  assert.equal(r.up, 20);
  r = E.feelFinish(data, 'White', 0, 20, slow);
  assert.equal(r.up, 20);
  assert.equal(E.feelLadder(E.cleanFeel(data.feel), 'White').steps[0].bpm, 20, 'a stored 20 survives the clean-up');
});
