import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';

const white = (m) => [0, 2, 4, 5, 7, 9, 11].includes(m % 12);

test('phrases: one note, 2 notes, 3-4 notes by steps and skips inside the clef range', () => {
  for (let i = 0; i < 200; i++) {
    const a = E.makePhrase(0); assert.equal(a.length, 1);
    assert.ok([67, 60, 72, 53].includes(E.makePhrase(0, { served: 0 })[0]), 'a round opens with a landmark');
    const b = E.makePhrase(1); assert.equal(b.length, 2);
    const c = E.makePhrase(2); assert.ok(c.length === 3 || c.length === 4);
    for (const ph of [b, c]) {
      assert.ok(ph.every((m) => white(m) && m >= 60 && m <= 79), 'treble C4-G5: ' + ph);
      for (let k = 1; k < ph.length; k++) assert.ok(Math.abs(ph[k] - ph[k - 1]) <= 4 && ph[k] !== ph[k - 1], 'a step or a skip');
    }
    assert.ok(E.makePhrase(2, { clef: 'Bass' }).every((m) => m >= 41 && m <= 60));
    assert.ok(E.makePhrase(0, { clef: 'Treble' })[0] >= 60);
  }
  assert.equal(E.phraseId([64, 67, 65]), 'phrase:64-67-65');
  assert.equal(E.phraseId([60]), 'staff:60');
  const ph = E.makePhrase(1, { avoid: 'phrase:67-69' }); assert.notEqual(E.phraseId(ph), 'phrase:67-69');
});

test('melody chunks: two bars each, bar line after the first bar', () => {
  const rh = SHCHEDRYK.notes.filter((n) => n.h === 'R').sort((a, b) => a.t - b.t);
  const ch = E.melodyChunks('shchedryk', rh, 3, true);
  assert.equal(ch.length, 12);
  assert.equal(ch[0].id, 'phrase:shchedryk:1'); assert.equal(ch[0].notes.length, 8);
  assert.deepEqual(ch[0].notes.slice(0, 4).map((n) => n.name), ['B♭4', 'A4', 'B♭4', 'G4']);
  assert.deepEqual(ch[0].barAt, [3]);
});

test('ladder: 9 of 10 first try opens the next step; a second try does not count', () => {
  const data = E.emptyData();
  const res = (first, n = 10) => Array.from({ length: n }, (_, i) => ({ first: i < first }));
  let r = E.readpFinish(data, 0, res(8));
  assert.equal(r.unlock, null); assert.equal(r.first, 8); assert.equal(E.readpLadder(data.readp).open, 1);
  r = E.readpFinish(data, 0, [...res(9), { first: true, again: true }]);
  assert.equal(r.n, 10); assert.equal(r.unlock, 1); assert.equal(E.readpLadder(data.readp).open, 2);
  assert.equal(E.readpStatus(data.readp, 0), 'done');
  r = E.readpFinish(data, 1, res(9), false); assert.equal(r.unlock, null, 'a round ended early opens nothing');
  r = E.readpFinish(data, 1, res(9, 9)); assert.equal(r.unlock, null, 'fewer than 10 phrases opens nothing');
});

test('attempt and mix-ups', () => {
  const a = E.phraseAttempt({ id: 'phrase:64-67', ms: 3000, notes: [64, 67], res: { ms: 3000, errs: 1, wrong: [62], per: [1200, 1800] }, step: 1, now: 5 });
  assert.equal(a.kind, 'phrase'); assert.equal(a.mode, 'readplay'); assert.equal(a.first, 0); assert.deepEqual(a.exp, [[64], [67]]);
  const b = E.phraseAttempt({ id: 'staff:60', notes: [60], res: { ms: 900 }, step: 0, now: 6 });
  assert.equal(b.kind, 'note'); assert.equal(b.first, 1);
  assert.deepEqual(E.mixUps([{ mix: [[64, 62]] }, { mix: [[64, 62], [81, 79]] }])[0], { m: 64, as: 62, n: 2 });
});
