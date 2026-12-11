import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';

test('a round of moves: 16, never the same target twice in a row, the bass step goes by an octave', () => {
  for (let s = 0; s < E.SHIFT_STEPS.length; s++) {
    const r = E.shiftRound(s);
    assert.equal(r.length, E.SHIFT.MOVES);
    for (let i = 1; i < r.length; i++) assert.notEqual(r[i].id, r[i - 1].id);
  }
  const ids = new Set(E.shiftRound(1).map((x) => x.id));
  assert.deepEqual([...ids].sort(), ['C', 'F', 'G']);
  const b = E.shiftRound(2);
  assert.ok(b.every((x) => x.keys.length === 1 && x.hand === 'l'));
  let oct = 0; for (let i = 1; i < b.length; i++) if (b[i].keys[0] % 12 === b[i - 1].keys[0] % 12) { oct++; assert.equal(Math.abs(b[i].keys[0] - b[i - 1].keys[0]), 12); }
  assert.ok(oct >= 4, 'octave moves of the same note');
  const r = E.shiftRound(3);
  for (let i = 1; i < r.length; i++) assert.notEqual(r[i].keys[0] % 12, r[i - 1].keys[0] % 12, 'roots: always another note');
  assert.ok(E.shiftRound(4).every((x) => x.keys.length === 3 && x.keys[0] < 60));
});

test('step 1 is three places in a random order, not C and G in turn', () => {
  let seed = 11; const r = E.shiftRound(0, () => ((seed = (seed * 16807) % 2147483647) / 2147483647));
  assert.deepEqual([...new Set(r.map((x) => x.id))].sort(), ['C4', 'C5', 'G4']);
  assert.ok(r.some((x, i) => i >= 2 && x.id !== r[i - 2].id), 'not a strict alternation');
  assert.deepEqual(E.SHIFT_STEPS[0].targets()[2].keys, [72, 79]);
  assert.equal(E.moveText(E.SHIFT_STEPS[0].targets()[0], E.SHIFT_STEPS[0].targets()[2]), 'C4 → C5 · up an octave');
});

test('landing: both keys together, one key off says which way', () => {
  const [C, F, G] = E.SHIFT_STEPS[1].targets();
  assert.deepEqual(C.keys, [60, 67]); assert.deepEqual(F.keys, [65, 72]); assert.deepEqual(G.keys, [67, 74]);
  assert.equal(E.judgeLanding(F, [72, 65]).ok, true);
  let j = E.judgeLanding(F, [65, 71]);
  assert.equal(j.why, 'narrow'); assert.match(j.text, /Thumb F4 right, pinky on B4: the hand is one key too narrow/);
  assert.equal(E.judgeLanding(F, [65, 74]).why, 'wide');
  assert.equal(E.judgeLanding(F, [65]).why, 'partial');
  assert.equal(E.judgeLanding(F, [64, 72]).why, 'thumb');
  j = E.judgeLanding(F, [64, 71]); assert.equal(j.why, 'low'); assert.match(j.text, /one key too low/);
  // 0.22.4: thumb and pinky right with fingers between them down too (1-3-5, the whole hand) is the hand in its place;
  // until then it was a miss that said "one key too high" with the thumb on the right key
  assert.equal(E.judgeLanding(F, [65, 72, 69]).ok, true, 'a finger between thumb and pinky does not spoil the landing');
  assert.equal(E.judgeLanding(F, [65, 67, 69, 70, 72]).ok, true, 'the whole hand in the position');
  j = E.judgeLanding(F, [65, 72, 74]); assert.equal(j.ok, false); assert.equal(j.why, 'extra'); assert.match(j.text, /Thumb F4 and pinky C5 right, but D5 went down too/);
  j = E.judgeLanding(F, [65, 69]); assert.equal(j.why, 'narrow'); assert.doesNotMatch(j.text, /one key too narrow/, 'two keys short is not "one key"');
  assert.match(E.judgeLanding(F, [65, 74]).text, /one key too wide/);
  const bass = E.SHIFT_STEPS[2].targets()[0];
  assert.equal(E.judgeLanding(bass, [48]).ok, true);
  assert.equal(E.judgeLanding(bass, [36]).why, 'low');
  const both = E.SHIFT_STEPS[4].targets()[0];
  assert.equal(E.judgeLanding(both, [48, 60, 67]).ok, true);
  assert.match(E.judgeLanding(both, [60, 67]).text, /left hand did not land/);
});

test('move words', () => {
  const [C, F, G] = E.SHIFT_STEPS[1].targets();
  assert.equal(E.moveText(G, C), 'G → C · down a fifth');
  assert.equal(E.moveText(F, G), 'F → G · one key up');
  assert.equal(E.moveText(C, F), 'C → F · up a fourth');
});

test('round result: tempo by the move time, next step at most 1 miss at 40, log entry for skills', () => {
  const data = E.emptyData();
  const ok = (ms, n = 16) => Array.from({ length: n }, (_, i) => ({ ok: true, ms, move: 'C → G', why: 'ok' }));
  assert.equal(E.moveMs(30), 4000);
  let r = E.shiftFinish(data, 0, 30, ok(1300));
  assert.equal(r.up, 55, '1,3 s of a 4 s move: under 40 %, straight to where 1,3 s is 60 % of the move'); assert.equal(r.why, 'jump'); assert.equal(r.unlock, null);
  assert.equal(E.shiftFinish(E.emptyData(), 0, 30, ok(1200)).up, 60, 'Viktor 2026-12-11: 1,2 s moves at 30 bpm');
  assert.equal(E.shiftFinish(E.emptyData(), 0, 30, ok(400)).up, 60, 'at most +30 a round');
  assert.equal(E.shiftFinish(E.emptyData(), 0, 30, ok(2000)).up, 40, '2,0 s of 4 s: under 60 %, +10 as before');
  assert.equal(E.shiftFinish(E.emptyData(), 0, 30, ok(1200, 8), false).up, 30, 'a round ended early keeps the tempo');
  r = E.shiftFinish(data, 0, 40, [...ok(2000, 15), { ok: false, ms: 0, move: 'G → C', why: 'narrow' }]);
  assert.equal(r.up, 45, '2,0 s of 3,0 s: +5'); assert.equal(r.unlock, 1); assert.equal(r.off, 1);
  assert.equal(r.slow[0].move, 'G → C', 'the move that missed comes first');
  assert.equal(E.shiftLadder(data.shift).open, 2);
  const e = E.shiftEntry({ step: 3, bpm: 60, res: ok(900, 12), now: 5 });
  assert.equal(e.kind, 'drill'); assert.equal(e.key, 'shift:roots'); assert.equal(e.n, 12); assert.equal(e.ok, 12);
  assert.deepEqual(E.cleanShift({ open: 99, steps: { 0: { bpm: 999, n: 2, hist: [1, 'x'] } } }), { open: 5, steps: { 0: { bpm: 120, n: 2, hist: [1] } } });
});

// 0.22.4, check thread
const lcg = (s) => () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
test('a round of moves: never A B A B, every place of the step comes, all six moves of three places', () => {
  for (let s = 0; s < E.SHIFT_STEPS.length; s++) {
    const rnd = lcg(40 + s), places = E.SHIFT_STEPS[s].targets().map((x) => x.id);
    for (let k = 0; k < 200; k++) {
      const ids = E.shiftRound(s, rnd).map((x) => x.id);
      for (let i = 1; i < ids.length; i++) assert.notEqual(ids[i], ids[i - 1]);
      if (places.length === 3) {
        for (let i = 3; i < ids.length; i++) assert.ok(!(ids[i] === ids[i - 2] && ids[i - 1] === ids[i - 3]), `step ${s + 1}: ${ids.slice(i - 3, i + 1).join(' ')} is two places in turn`);
        assert.equal(new Set(ids.slice(1).map((x, i) => ids[i] + '>' + x)).size, 6, 'all six moves in a round of 16');
      }
      assert.equal(new Set(ids).size, places.length, `step ${s + 1}: every place comes in a round`);
    }
  }
  // the order is not a fixed cycle: two rounds differ
  const rnd = lcg(7);
  assert.notDeepEqual(E.shiftRound(0, rnd).map((x) => x.id), E.shiftRound(0, rnd).map((x) => x.id));
  // and there are many different rounds ("always the least used move" allowed under 400 of them, so the same 16 moves came back)
  const seen = new Set();
  for (let k = 0; k < 2000; k++) seen.add(E.shiftRound(0, rnd).map((x) => x.id).join(' '));
  assert.ok(seen.size > 800, 'different rounds of step 1 in 2000: ' + seen.size);
});

test('both hands: the left hand is judged as the left hand whatever the root', () => {
  const F = E.SHIFT_STEPS[4].targets()[1];
  assert.deepEqual(F.keys, [41, 65, 72]);
  assert.equal(E.judgeLanding(F, [41, 65, 72]).ok, true);
  assert.match(E.judgeLanding(F, [48, 65, 72]).text, /Left hand on C3 · the root is F2/); // was "The left hand did not land"
  assert.equal(E.judgeLanding(F, [41, 65, 69, 72]).ok, true);
  assert.equal(E.judgeLanding(F, [41, 48, 65, 72]).why, 'extra');
  assert.match(E.judgeLanding(F, [41]).text, /right hand did not land/);
});

test('a new step starts near the tempo of the step below, not at 30 again', () => {
  assert.equal(E.shiftStep({ open: 2, steps: { 0: { bpm: 70, n: 2, hist: [] } } }, 1).bpm, 50);
  assert.equal(E.shiftStep({ open: 2, steps: { 0: { bpm: 120, n: 5, hist: [] } } }, 1).bpm, 60, 'at most 60');
  assert.equal(E.shiftStep({ open: 2, steps: { 0: { bpm: 45, n: 3, hist: [] } } }, 1).bpm, 30, 'never under 30');
  assert.equal(E.shiftStep({ open: 1, steps: {} }, 0).bpm, 30);
  assert.equal(E.shiftStep({ open: 3, steps: { 0: { bpm: 90, n: 2, hist: [] } } }, 2).bpm, 30, 'the step below was never played: 30');
  assert.equal(E.shiftStep({ open: 2, steps: { 0: { bpm: 70, n: 2, hist: [] }, 1: { bpm: 35, n: 1, hist: [] } } }, 1).bpm, 35, 'a played step keeps its own tempo');
});

test('after a step back the tempo goes up again only after two good rounds in a row', () => {
  const data = {}, good = (n = 16) => Array.from({ length: n }, () => ({ ok: true, ms: 1400, move: 'a' }));
  const bad = () => good().map((r, i) => (i < 5 ? { ...r, ok: false } : r));
  data.shift = { open: 1, steps: { 0: { bpm: 70, n: 3, hist: [] } } };
  let r = E.shiftFinish(data, 0, 70, bad());
  assert.equal(r.why, 'down'); assert.equal(r.up, 65); assert.deepEqual(data.shift.steps[0].fell, { bpm: 70, ok: 0 });
  r = E.shiftFinish(data, 0, 65, good()); // median 1400 of 1846 ms: +5 by the rule, but it waits
  assert.equal(r.why, 'steady'); assert.equal(r.up, 65); assert.equal(r.to, 70);
  r = E.shiftFinish(data, 0, 65, good());
  assert.equal(r.why, 'five'); assert.equal(r.up, 70); assert.equal(data.shift.steps[0].fell, undefined);
  // a round that keeps the tempo in between starts the count again
  data.shift.steps[0] = { bpm: 65, n: 9, hist: [], fell: { bpm: 70, ok: 1 } };
  r = E.shiftFinish(data, 0, 65, good().map((x, i) => (i < 2 ? { ...x, ok: false } : x)));
  assert.equal(r.why, 'miss'); assert.equal(data.shift.steps[0].fell.ok, 0);
  // at the slowest tempo nothing went down, so nothing waits
  data.shift.steps[0] = { bpm: 30, n: 1, hist: [] };
  r = E.shiftFinish(data, 0, 30, bad()); assert.equal(r.up, 30); assert.equal(data.shift.steps[0].fell, undefined);
  assert.deepEqual(E.cleanShift({ open: 1, steps: { 0: { bpm: 65, n: 2, hist: [], fell: { bpm: 70, ok: 1 } } } }).steps[0].fell, { bpm: 70, ok: 1 });
  const m = E.mergeShift({ open: 2, steps: { 0: { bpm: 60, n: 4, hist: [] } } }, { open: 1, steps: { 0: { bpm: 40, n: 6, hist: [] } } });
  assert.equal(m.open, 2); assert.equal(m.steps[0].n, 6);
});

test('result list: the slowest mark sits on the slowest landed move, not on the first row', () => {
  const res = [{ ok: false, ms: 0, move: 'C → G', why: 'late' }, { ok: true, ms: 900, move: 'C → G' }, { ok: true, ms: 2600, move: 'G → F' }, { ok: true, ms: 1200, move: 'F → C' }];
  const r = E.shiftFinish({}, 0, 30, res);
  assert.equal(r.slow[0].move, 'C → G', 'missed moves stay first');
  assert.equal(r.slow.find((x) => x.slowest).move, 'G → F');
  // the first landing of a round is no move: it is never "slowest" and stands last when it landed
  const r2 = E.shiftFinish({}, 0, 30, [{ ok: true, ms: 3000, move: 'Start · C5' }, { ok: true, ms: 900, move: 'C → G' }, { ok: true, ms: 1400, move: 'G → F' }]);
  assert.equal(r2.slow.find((x) => x.slowest).move, 'G → F');
  assert.equal(r2.slow[r2.slow.length - 1].move, 'Start · C5');
  const r3 = E.shiftFinish({}, 0, 30, [{ ok: false, ms: 0, move: 'Start · C5', why: 'wrong' }, { ok: true, ms: 900, move: 'C → G' }]);
  assert.equal(r3.slow[0].move, 'Start · C5', 'a missed first landing is still listed first');
  assert.ok(!r3.slow.some((x) => x.slowest), 'one landed move: nothing to compare');
});
