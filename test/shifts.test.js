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
  assert.equal(E.judgeLanding(F, [65, 72, 69]).ok, false, 'an extra key is not a landing');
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
