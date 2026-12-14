// Beat windows (0.42.0, practice upgrade thread R): a run may cover only some beats of its bars.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeSong, bars, sliceNotes, steps, winNotes, clipWin, winBars, seamWindow, inWin, beatLen } from '../js/engine/song.js';
import { emptyProgress, recordRun, logAbandoned, rangeKey, modeStat, barSummary, winStreak } from '../js/engine/songprogress.js';
import { readAttempt, bucketKey, learnEvents } from '../js/engine/attempts.js';
import { rangeRuns } from '../js/engine/piece.js';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';

const SH = SHCHEDRYK, SBS = bars(SH);
// 4 bars of 4/4: right hand C4 D4 E4 F4, left hand a C chord held the whole bar
const SONG = makeSong({ id: 't', title: 't', bpm: 100, rh: Array(4).fill('C4:1 D4:1 E4:1 F4:1').join(' | '), lh: Array(4).fill('C3+E3+G3:4').join(' | ') });
const BS = bars(SONG);

test('clipWin: inside the bars, rounded, null when it is the whole bars or empty', () => {
  assert.deepEqual(clipWin([3, 5], 0, 2, BS), [3, 5]);
  assert.deepEqual(clipWin([-2, 5], 1, 2, BS), [4, 5]); // clipped to bar 2
  assert.equal(clipWin([0, 8], 0, 2, BS), null); // whole bars = no window
  assert.equal(clipWin([5, 5], 0, 2, BS), null);
  assert.equal(clipWin(null, 0, 2, BS), null);
  assert.deepEqual(clipWin([3.0000001, 4.99999], 0, 2, BS), [3, 5]);
  assert.deepEqual(winBars([3, 5], BS), { from: 0, to: 2 });
  assert.deepEqual(winBars([4, 8], BS), { from: 1, to: 2 });
});

test('seamWindow: last beat of the bar before + first beat of the bar, then one and two bars each side, clipped', () => {
  // Shchedryk is 3/4; the seam into bar 21 (index 20) = bar 20 beat 3 and bar 21 beat 1
  assert.equal(beatLen(SBS[20]), 1);
  assert.deepEqual(seamWindow(SH, 20, 0), { from: 19, to: 21, win: [59, 61] });
  assert.deepEqual(seamWindow(SH, 20, 1), { from: 19, to: 21, win: null });
  assert.deepEqual(seamWindow(SH, 20, 2), { from: 18, to: 22, win: null });
  assert.deepEqual(seamWindow(SH, 0, 0), { from: 0, to: 1, win: [0, 1] });
  assert.deepEqual(seamWindow(SH, 0, 2), { from: 0, to: 2, win: null });
  assert.deepEqual(seamWindow(SH, SBS.length - 1, 2), { from: SBS.length - 3, to: SBS.length, win: null });
  assert.equal(beatLen({ num: 6, den: 8 }), 1.5);
});

test('window steps across a bar line: the seam into bar 21, both hands, every original note kept', () => {
  const { from, to, win } = seamWindow(SH, 20, 0);
  const all = sliceNotes(SH, from, to, 'B', SBS), ns = winNotes(all, win), st = steps(ns);
  // beat 59 (bar 20 beat 3): L62 + R67 R70; beat 60 (bar 21 beat 1): L58 L62 R79
  assert.deepEqual(st.map((s) => s.t), [59, 60]);
  assert.deepEqual(st.map((s) => s.ids.slice().sort((a, b) => a - b)), [[62, 67, 70], [58, 62, 79]]);
  // lengths stay as written (a note may sound past the window)
  assert.ok(ns.every((n) => all.includes(n)));
});

test('held notes that start before the window are not asked for; repeated notes stay separate steps', () => {
  // bar 20 (index 19) of Shchedryk: L55 held 3 beats from beat 57; the window = beats 2-3 of that bar
  const win = clipWin([58, 60], 19, 20, SBS);
  const ns = winNotes(sliceNotes(SH, 19, 20, 'L', SBS), win);
  assert.ok(!ns.some((n) => n.m === 55 && n.t === 57)); // struck before the window: not a step
  assert.deepEqual(steps(ns).map((s) => s.ids), [[63], [62]]);
  // bar 21 (index 20) right hand: G5 G5 G5 repeated in beats 1-2
  const rs = steps(winNotes(sliceNotes(SH, 20, 21, 'R', SBS), [60, 62]));
  assert.deepEqual(rs.map((s) => [s.t, s.ids]), [[60, [79]], [61, [79]], [61.5, [79]]]);
  assert.ok(inWin(60, [60, 62]) && !inWin(62, [60, 62]));
});

// a clean Learn run of the given steps: keys [ms, midi, vel, hold, beat, 1]
const keysOf = (st, gap = 500) => st.flatMap((s, i) => s.ids.map((m) => [i * gap, m, 64, 200, s.t, 1]));

test('a windowed run is logged only: no range counters, no per-bar summaries, no bars runs for the ladder', () => {
  const prog = emptyProgress();
  const win = [3, 5], st = steps(winNotes(sliceNotes(SONG, 0, 2, 'R', BS), win));
  assert.equal(st.length, 2);
  const res = { hands: 'R', mode: 'notes', tempo: 100, bpm: 100, errs: 0, ms: 600, keys: keysOf(st), win };
  const m = recordRun(prog, 't', rangeKey(0, 2), res, 1000, BS, { song: SONG });
  assert.equal(m.n.streak, 1);
  recordRun(prog, 't', rangeKey(0, 2), res, 2000, BS, { song: SONG });
  assert.equal(winStreak(prog, 't', '0-2', win, 'R', 'notes').n.streak, 2);
  logAbandoned(prog, 't', rangeKey(0, 2), { ...res, errs: 1, bar: 1, step: 1, steps: 2 }, 3000, BS, { song: SONG });
  assert.equal(winStreak(prog, 't', '0-2', win, 'R', 'notes').n.streak, 0); // a stop after a mistake breaks the row
  assert.equal(prog.log.length, 3);
  assert.deepEqual(prog.log[0].win, [3, 5]);
  assert.equal(prog.log[2].ab, 1);
  assert.equal(modeStat(prog, 't', '0-2', 'R'), null); // no range counters
  assert.equal(barSummary(prog, 't', 0, 'R'), null); // no per-bar summaries
  assert.equal(rangeRuns(prog, 't', 0, 2, 'n', 'R').length, 0); // the bars ladder does not see it
  // a whole-bars run next to it still counts as before
  recordRun(prog, 't', rangeKey(0, 2), { ...res, win: undefined, keys: keysOf(steps(sliceNotes(SONG, 0, 2, 'R', BS))) }, 4000, BS, { song: SONG });
  assert.equal(modeStat(prog, 't', '0-2', 'R').runs, 1);
  assert.equal(rangeRuns(prog, 't', 0, 2, 'n', 'R').length, 1);
});

test('the attempt engine reads a window as its own bucket with the window steps only', () => {
  const win = [3, 5], st = steps(winNotes(sliceNotes(SONG, 0, 2, 'R', BS), win));
  const e = { t: 1, song: 't', range: '0-2', hands: 'R', mode: 'notes', tempo: 100, bpm: 100, ms: 600, errs: 0, keys: keysOf(st), win };
  const whole = { ...e, win: undefined };
  assert.notEqual(bucketKey(e), bucketKey(whole));
  assert.equal(bucketKey(whole).includes('3-5'), false); // old keys unchanged
  const L = learnEvents(e, { song: SONG });
  assert.deepEqual(L.events.map((x) => x.beat), [3, 4]);
  const A = readAttempt(e, { song: SONG });
  assert.deepEqual(A.win, [3, 5]);
  assert.equal(A.clean, true);
  assert.deepEqual(Object.keys(A.bars), []); // no bar is covered whole: no bar credit
  const A2 = readAttempt({ ...e, win: [4, 8], keys: keysOf(steps(winNotes(sliceNotes(SONG, 0, 2, 'R', BS), [4, 8]))) }, { song: SONG });
  assert.deepEqual(Object.keys(A2.bars), ['1']); // bar 2 is inside the window whole
});
