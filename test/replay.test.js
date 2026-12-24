// Flow "Hear it" (0.82.0, stage F5): what is played back, js/engine/replay.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as E from '../js/engine/index.js';
import { SHCHEDRYK as SONG } from '../js/songs/shchedryk.js';

const F = JSON.parse(fs.readFileSync(new URL('./fixtures/flow-reference.json', import.meta.url)));
const bars = E.bars(SONG);
const written = E.sliceNotes(SONG, F.from, F.to, 'B');
const keys = F.keys.map(([t, m, h]) => ({ t, m, hold: h }));
const result = E.analyse({ notes: written, keys, bars });
const rows = result.marks.map(({ key, beat, kind }) => [key.t, key.m, 70, key.hold, beat, kind]);

test('mine: every key at its stored time, with its velocity and hold', () => {
  const t = E.mineTake({ keys: F.keys.map(([at, m, h], i) => [at + 500, m, 30 + i, h ?? 300, null, 1]) });
  assert.equal(t.notes.length, F.keys.length);
  t.notes.forEach((n, i) => {
    assert.ok(Math.abs(n.at - (F.keys[i][0] - F.keys[0][0])) < 1);
    assert.equal(n.vel, 30 + i);
    assert.equal(n.m, F.keys[i][1]);
  });
});

test('mine: a try with no velocity and no holds still plays; a key struck again ends the one before it', () => {
  const t = E.mineTake({ keys: [[0, 60, 0, null, 0, 1], [100, 60, undefined, 900, 1, 1], [2000, 62, 50, null, 2, 0]] });
  assert.equal(t.notes[0].vel, E.REPLAY.vel);
  assert.ok(t.notes[0].dur < 100, 'ends before the next strike');
  assert.equal(t.notes[2].dur, E.REPLAY.hold);
  assert.equal(t.notes[2].wrong, true);
  assert.deepEqual(t.marks, [[0, 0], [100, 1]], 'a wrong key does not move the cursor');
  assert.equal(E.mineTake({ keys: [] }).notes.length, 0);
});

test('mine: the pedal is replayed, held from before the first key, never left down', () => {
  const t = E.mineTake({ keys: [[1000, 60, 80, 100, 0, 1], [2000, 62, 80, 100, 1, 1]], ped: [[0, 1], [1500, 0], [1900, 1]] });
  assert.deepEqual(t.pedal, [{ at: 0, down: true }, { at: 500, down: false }, { at: 900, down: true }, { at: t.ms, down: false }]);
  assert.equal(t.notes[0].dur, 100, 'the key hold is not the sound');
  assert.equal(t.notes[0].ring, 500, 'it rings until the pedal comes up');
  assert.ok(t.notes[1].ring > 1000, 'still under the pedal at the end');
});

test('correct: score positions at one tempo', () => {
  const t = E.refTake({ notes: written, bm: 700, from: bars[F.from].t });
  assert.equal(t.notes.length, written.length);
  for (const n of t.notes) assert.ok(written.some((w) => w.m === n.m && Math.abs((w.t - bars[F.from].t) * 700 - n.at) < 1e-6));
  assert.equal(t.marks[0][0], 0);
  assert.ok(E.refTake({ notes: written, bm: 1400, from: bars[F.from].t }).ms > 1.9 * t.ms);
});

test('both in turn: mine, a silence, correct', () => {
  const a = E.mineTake({ keys: rows }), b = E.refTake({ notes: written, bm: result.bm, from: bars[F.from].t });
  const x = E.alternate(a, b);
  assert.equal(x.notes.length, a.notes.length + b.notes.length);
  assert.equal(x.parts[1], a.ms + E.REPLAY.turn);
  assert.equal(x.notes[a.notes.length].at, x.parts[1]);
});

test('together: the correct one starts on his first note, soft, on the phone', () => {
  const a = E.mineTake({ keys: rows }), x = E.together(a, E.refTake({ notes: written, bm: result.bm, from: bars[F.from].t }));
  const ref = x.notes.filter((n) => n.soft);
  assert.equal(ref.length, written.length);
  assert.ok(ref.every((n) => n.phone));
  assert.ok(Math.abs(ref[0].at - a.notes[0].at) < 1);
  assert.deepEqual(x.marks, a.marks);
  assert.ok(E.soundingAt(x.notes, ref[0].at + 1).every((n) => !n.soft));
});

test('one move: the same onsets for his keys and the written notes', () => {
  const i = result.gaps.findIndex((g) => g.kind === 'pause' && g.line);
  const s = E.gapSpan(result, i);
  const g = result.gaps[i];
  assert.ok(s.from <= g.from && s.to >= g.to && s.from >= g.to - E.REPLAY.side - 1e-6 && s.to < g.to + E.REPLAY.side);
  const mine = E.mineTake({ keys: rows, fromMs: s.fromMs, toMs: s.toMs }), ref = E.refTake({ notes: written, bm: result.bm, from: s.from, to: s.to });
  assert.ok(mine.notes.length >= 2 && mine.notes.length < rows.length);
  assert.deepEqual([mine.marks[0][1], mine.marks[mine.marks.length - 1][1]], [ref.marks[0][1], ref.marks[ref.marks.length - 1][1]]);
  assert.equal(E.gapSpan(result, 999), null);
});

test('the cursor waits where he waited', () => {
  const marks = [[0, 4], [300, 5], [2000, 6]];
  assert.equal(E.beatAtMs(marks, 0), 4);
  assert.equal(E.beatAtMs(marks, 1999), 5);
  assert.equal(E.beatAtMs(marks, 2000), 6);
  assert.equal(E.beatAtMs([], 10), null);
});
