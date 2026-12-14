// Join hands (0.45.0, thread F): steps, pieces, how the app follows the user's steps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeSong, bars, sliceNotes, winNotes } from '../js/engine/song.js';
import { JOIN_STEPS, joinSeq, joinSuggest, joinUser, joinApp, userPace, appFollow, appCut, appLen } from '../js/engine/joinhands.js';

const SONG = makeSong({ id: 't', title: 't', bpm: 100, rh: Array(4).fill('C4:1 D4:1 E4:1 F4:1').join(' | '), lh: Array(4).fill('C3+E3+G3:4').join(' | ') });
const BS = bars(SONG);

test('six steps, hands and join values', () => {
  assert.equal(JOIN_STEPS.length, 6);
  assert.equal(joinUser('appL'), 'R'); assert.equal(joinApp('appL'), 'L');
  assert.equal(joinUser('appR'), 'L'); assert.equal(joinApp('appR'), 'R');
  assert.equal(joinUser(null), null);
  assert.equal(joinSuggest(new Set()), 'right');
  assert.equal(joinSuggest(new Set(['right', 'left'])), 'beat');
  assert.equal(joinSuggest(new Set(JOIN_STEPS.map((s) => s.id))), 'whole');
});

test('pieces: 16 beats, 4 bars, 3 pairs, whole', () => {
  assert.equal(joinSeq(SONG, 0, 4, 'beat', BS).length, 16);
  const b = joinSeq(SONG, 0, 4, 'beat', BS)[5];
  assert.deepEqual([b.from, b.to, b.win], [1, 2, [5, 6]]);
  assert.deepEqual(joinSeq(SONG, 0, 4, 'bar', BS).map((x) => x.from), [0, 1, 2, 3]);
  assert.deepEqual(joinSeq(SONG, 0, 4, 'two', BS).map((x) => [x.from, x.to]), [[0, 2], [1, 3], [2, 4]]);
  assert.deepEqual(joinSeq(SONG, 1, 3, 'whole', BS), [{ from: 1, to: 3, win: null }]);
  assert.deepEqual(joinSeq(SONG, 2, 3, 'two', BS), [{ from: 2, to: 3, win: null }]); // one bar: nothing to join, the bar itself
});

test('pieces: a beat with no note in either hand is left out', () => {
  const S = makeSong({ id: 'r', title: 'r', bpm: 100, rh: 'C4:1 r:1 D4:2 | E4:4', lh: 'C3:4 | G3:4' });
  const b = bars(S);
  assert.equal(joinSeq(S, 0, 2, 'beat', b).length, 3); // onsets on beats 1, 3 of bar 1 and beat 1 of bar 2
  const wins = joinSeq(S, 0, 1, 'beat', b);
  for (const w of wins) assert.ok(winNotes(sliceNotes(S, 0, 1, 'B', b), w.win).length > 0);
});

test('userPace follows the user, clamped, smoothed', () => {
  const def = 600;
  assert.equal(userPace(null, { t: 0, at: 0 }, def, 0), def);
  assert.equal(userPace({ t: 0, at: 0 }, { t: 1, at: 1000 }, def, 0), 1000);
  assert.equal(userPace({ t: 0, at: 0 }, { t: 1, at: 100 }, def, 0), 240); // too fast: 0.4x
  assert.equal(userPace({ t: 0, at: 0 }, { t: 1, at: 9000 }, def, 0), 1500); // too slow: 2.5x
  assert.equal(userPace({ t: 0, at: 0 }, { t: 1, at: 1000 }, def, 600), 800); // smoothed with the last pace
});

test('appFollow: same onset now, between steps spaced by pace and before the next step, earlier ones skipped', () => {
  const lh = SONG.notes.filter((n) => n.h === 'L');
  const mk = (t, d = 1) => ({ t, d, m: 60, h: 'L' });
  const A = [mk(0, 2), mk(1), mk(1.5), mk(2)], sounded = new Set();
  let r = appFollow(A, sounded, 0, 1, 500);
  assert.deepEqual(r.now, [A[0]]); assert.equal(r.later.length, 0); assert.equal(r.skip.length, 0);
  r.now.forEach((n) => sounded.add(n));
  r = appFollow(A, sounded, 1, 2, 500);
  assert.deepEqual(r.now, [A[1]]); assert.deepEqual(r.later.map((x) => [x.n.t, x.ms]), [[1.5, 250]]); // 0.5 beat x 500
  r = appFollow(A, sounded, 2, Infinity, 400);
  assert.deepEqual(r.skip, [A[1], A[2]].filter((n) => !sounded.has(n))); // never played, user moved on
  assert.deepEqual(r.now, [A[3]]);
  assert.ok(lh.length);
});

test('appFollow: after the last user step the rest sounds, spaced', () => {
  const mk = (t) => ({ t, d: 1, m: 60, h: 'L' });
  const A = [mk(3), mk(4), mk(5)];
  const r = appFollow(A, new Set(), 3, Infinity, 500);
  assert.deepEqual(r.later.map((x) => x.ms), [500, 1000]);
});

test('appCut / appLen', () => {
  const n = { t: 0, d: 4, m: 60, h: 'L' };
  assert.equal(appCut(n, 3), false);
  assert.equal(appCut(n, 4), true);
  assert.equal(appCut(n, 5), true);
  assert.equal(appLen({ t: 0, d: 0.1, m: 60 }, 500), 150);
  assert.equal(appLen(n, 500), 1900);
});
