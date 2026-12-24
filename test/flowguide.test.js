// Guided Flow at a fixed tempo (0.83.0, stage F6): the count, the start tempo, when a pass on the click ends, and a pass
// judged against the click (flow.js grid), also when it is read again from the stored row.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';
import { SHCHEDRYK as SONG } from '../js/songs/shchedryk.js';

const BARS = E.bars(SONG);

test('count: Shchedryk bar 17 is ONE, TWO-and, THREE; a part of a beat only where a note starts', () => {
  const notes = E.sliceNotes(SONG, 16, 17, 'B');
  const [c] = E.countBars(BARS, notes, 16, 17);
  assert.deepEqual(c.words, ['ONE', 'TWO-and', 'THREE']);
  assert.deepEqual(c.items.map((x) => x.text), ['1', '2', 'and', '3']);
  const [left] = E.countBars(BARS, E.sliceNotes(SONG, 16, 17, 'L'), 16, 17); // the left hand holds the whole bar
  assert.deepEqual(left.words, ['ONE', 'TWO', 'THREE']);
});

test('count: 6/8 is two beats of three, 4/4 is four', () => {
  const bar = (num, den, len) => [{ i: 0, t: 0, len, num, den }];
  const six = E.countBars(bar(6, 8, 3), [{ t: 0 }, { t: 0.5 }, { t: 1 }, { t: 1.5 }], 0, 1)[0];
  assert.deepEqual(six.words, ['ONE-and-a', 'TWO']);
  const four = E.countBars(bar(4, 4, 4), [{ t: 0 }, { t: 2.5 }], 0, 1)[0];
  assert.deepEqual(four.words, ['ONE', 'TWO', 'THREE-and', 'FOUR']);
});

test('count aloud says "and" only where a note is, the click plays every eighth', () => {
  const counts = E.countBars(BARS, E.sliceNotes(SONG, 16, 17, 'B'), 16, 17), spoken = E.spokenParts(counts);
  const clicks = E.grid(BARS, 16, BARS[17].t, 2);
  assert.equal(clicks.length, 6);
  assert.deepEqual(clicks.filter(spoken).map((c) => [c.k, c.part]), [[0, 0], [1, 0], [1, 1], [2, 0]]);
});

test('start tempo: his choice, else 85 % of his recent tries, else the Learn reading, else 60 %', () => {
  const tryOf = (bpm, o = {}) => ({ song: 'shchedryk', hands: 'B', fl: { c: 'free', cf: 2, bpm }, ...o });
  const base = { song: 'shchedryk', hands: 'B', written: 105 };
  assert.deepEqual(E.guideTempo({ ...base, log: [tryOf(80), tryOf(84), tryOf(92)] }), { bpm: 72, own: 84, start: 72 });
  assert.equal(E.guideTempo({ ...base, log: [tryOf(84)], saved: 60 }).bpm, 60);
  assert.equal(E.guideTempo({ ...base, log: [tryOf(84, { hands: 'R' }), tryOf(84, { fl: { c: 'free', cf: 0, bpm: 84 } })] }).own, 0);
  assert.equal(E.guideTempo({ ...base, learn: 70 }).bpm, 70);
  assert.equal(E.guideTempo(base).bpm, 78); // 75 % of 105, to even
});

test('a pass on the click ends at its last bar, waits for a late player, never restarts', () => {
  const o = { done: false, reach: 5, n: 16, idle: 0, held: 0, bar: 3 };
  assert.equal(E.guidedPassEnd({ ...o, over: -0.1 }), null);
  assert.equal(E.guidedPassEnd({ ...o, over: 0.5 }), null); // still playing
  assert.equal(E.guidedPassEnd({ ...o, over: 1, idle: 4 }), 'left'); // stopped half way
  assert.equal(E.guidedPassEnd({ ...o, done: true, reach: 15, over: 0 }), 'end');
  assert.equal(E.guidedPassEnd({ ...o, done: true, reach: 15, held: 2, over: 0.5 }), null); // the last chord is still held
  assert.equal(E.guidedPassEnd({ ...o, reach: 14, over: 0.2, next: true }), 'end'); // the next loop pass has begun
  assert.equal(E.guidedPassEnd({ ...o, over: 3 }), 'left');
  // behind the click (he paused on the way): he may finish, a bar and more after the end
  const late = { ...o, behind: 2.5, rest: 1, max: 24 };
  assert.equal(E.guidedPassEnd({ ...late, over: 4, idle: 1.7 }), null);
  assert.equal(E.guidedPassEnd({ ...late, over: 6, idle: 4 }), 'left'); // he has stopped
  assert.equal(E.guidedPassEnd({ ...late, over: 24 }), 'left');
  assert.equal(E.guidedPassEnd({ ...late, done: true, reach: 15, over: 4 }), 'end');
});

test('past the end of the click: a player who paused is behind, one who sat out two bars is at the end', () => {
  const W = E.writtenOnsets(E.sliceNotes(SONG, 16, 20, 'B')), t0 = BARS[16].t, click = { at: (b) => (b - t0) * 1000, beat: () => 1000 };
  const play = (at, want) => W.filter((w) => want(w.t)).flatMap((w) => w.ns.map((n) => ({ t: at(w.t), m: n.m })));
  const barOf = (t) => Math.floor((t - t0) / 3 + 1e-6);
  const paused = E.guidedPlace(W, play((t) => (t - t0) * 1000 + barOf(t) * 700, (t) => t < BARS[19].t + 0.9), BARS, click); // now on beat 1 of bar 20
  assert.equal(W[paused.i].t, BARS[19].t);
  assert.ok(Math.abs(paused.behind - 2.1) < 0.05 && paused.rest === 1, JSON.stringify(paused));
  const out = E.guidedPlace(W, play((t) => (t - t0) * 1000, (t) => barOf(t) === 0 || barOf(t) === 3), BARS, click);
  assert.equal(out.i, W.length - 1);
  assert.ok(Math.abs(out.behind) < 0.05);
});

// bars 17-20 at 60 bpm; the click's times are counted from his first key, as the app stores them (late = how far behind it)
const keysAt = (bm, late = 0, skip = []) => E.sliceNotes(SONG, 16, 20, 'B').filter((n) => !skip.some((b) => n.t >= BARS[b].t && n.t < BARS[b].t + BARS[b].len))
  .map((n) => ({ t: 5000 + (n.t - BARS[16].t) * bm + late, m: n.m, hold: n.d * bm * 0.8, vel: 70 })).sort((a, b) => a.t - b.t);
function pass(keys, grid) {
  const notes = E.sliceNotes(SONG, 16, 20, 'B');
  const p = E.createPass({ notes, bars: BARS, from: 16, to: 20, bm: 1000 });
  for (const k of keys) { p.press(k.m, k.t, k.vel); p.release(k.m, k.t + k.hold); }
  return p.result({ grid });
}
const gridAt = (ms0, bm, lat = 0) => ({ points: [[BARS[16].t, ms0], [BARS[16].t + 1, ms0 + bm]], lat });

test('a late player is read against the click: the sound delay counts, a left-out bar is missed, not a restart', () => {
  const on = pass(keysAt(1000, 100), gridAt(-100, 1000, 100));
  assert.equal(on.r.n.beatOff, 0);
  assert.equal(on.r.n.pauses, 0);
  const late = pass(keysAt(1000, 250), gridAt(-250, 1000, 0));
  assert.equal(late.r.n.beatOff, 250);
  const gap = pass(keysAt(1000, 0, [17, 18]), gridAt(0, 1000));
  assert.equal(gap.r.n.pauses, 0); // he came in again on the beat
  assert.equal(gap.r.n.total - gap.r.n.right, E.sliceNotes(SONG, 17, 19, 'B').length);
  assert.equal(gap.from, 16);
});

test('playing slower than the click shows as pauses against it, though his own pace is even', () => {
  const slow = keysAt(1500);
  assert.equal(pass(slow, null).r.n.pauses, 0);
  assert.ok(pass(slow, gridAt(0, 1000)).r.n.pauses > 3);
});

test('a stored guided try is read against its click again', () => {
  const x = pass(keysAt(1500), gridAt(0, 1000));
  const row = { t: 1, song: SONG.id, range: '16-20', hands: 'B', mode: 'notes', ctx: 'on', bpm: 60, keys: x.rows, clk: gridAt(0, 1000) };
  assert.equal(E.flowOfRow(row, SONG).n.pauses, x.r.n.pauses);
  const prog = { songs: {}, log: [] };
  E.recordRun(prog, SONG.id, '16-20', { ...row, errs: 0, metro: true }, 2);
  assert.deepEqual(prog.log[prog.log.length - 1].clk, row.clk);
});

test('two bars sat out on the click: the next keys are read at the bar the click was on, not the look-alike before it', () => {
  const keys = keysAt(1000, 0, [17, 18]);
  const x = pass(keys, gridAt(0, 1000)), bar20 = E.sliceNotes(SONG, 19, 20, 'B');
  assert.equal(x.r.reach, Math.max(...bar20.map((n) => n.t)));
  assert.equal(x.r.n.pauses, 0);
  // the same keys right after bar 17 (no time sat out) are still a jump he did not mean: nothing changes for them
  const bm = 1000, early = keys.map((k) => (k.t >= 5000 + 9 * bm ? { ...k, t: k.t - 6 * bm } : k));
  assert.ok(pass(early, gridAt(0, 1000)).r.reach < x.r.reach);
});
