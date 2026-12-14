// Trouble spot drill (0.45.0, practice upgrade thread E): spots, growth levels, the 3-clean growth rule.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeSong, bars } from '../js/engine/song.js';
import { drillSpots, drillLevels, drillStart, drillAfter, DRILL } from '../js/engine/drill.js';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';

const SH = SHCHEDRYK, SBS = bars(SH);
const SONG = makeSong({ id: 't', title: 't', bpm: 100, rh: Array(8).fill('C4:1 D4:1 E4:1 F4:1').join(' | '), lh: Array(8).fill('C3+E3+G3:4').join(' | ') });
const BS = bars(SONG);
const T = (o = {}) => ({ bars: [], beats: [], seams: [], notes: [], hesBeats: [], chords: [], hintSpots: [], restartSpots: [], ...o });

test('drillSpots: every list becomes a spot with a fact, inside the fragment, one per place, capped', () => {
  const t = T({ seams: [{ bar: 4, stops: 3, of: 5 }], notes: [{ bar: 2, beat: 3, at: 10, midi: 64, n: 2, of: 4 }], hesBeats: [{ bar: 6, beat: 1, at: 24, n: 3, ms: 2400 }], restartSpots: [{ bar: 2, beat: 3, at: 10, n: 2, err: 1 }], hintSpots: [{ bar: 7, beat: 2, n: 2 }] });
  const s = drillSpots(t, [], { from: 0, to: 6 }, SONG, { barList: BS });
  assert.deepEqual(s.map((x) => x.kind), ['note', 'seam']); // bar 7 / 8 are outside; the stop at beat 10 is the note's place
  assert.equal(s[0].title, 'Bar 3, beat 3');
  assert.match(s[0].why, /2 of the last 4 tries/);
  assert.equal(s[1].title, 'Into bar 5');
  const all = drillSpots(t, [], { from: 0, to: 8 }, SONG, { barList: BS });
  assert.deepEqual(all.map((x) => x.kind), ['note', 'seam', 'hes', 'hint']);
  assert.equal(drillSpots(t, [], { from: 0, to: 8 }, SONG, { barList: BS, max: 2 }).length, 2);
});

test('drillSpots: a window fragment keeps only spots inside it; slow pauses come from transitions', () => {
  const tr = [{ at: 5, bar: 1, beat: 2, latest: 2600, n: 3 }, { at: 6, bar: 1, beat: 3, latest: 900, n: 3 }];
  const s = drillSpots(T(), tr, { from: 0, to: 4, win: [4, 8] }, SONG, { barList: BS });
  assert.deepEqual(s.map((x) => x.at), [5]);
  assert.match(s[0].why, /2.6 s before this step/);
  assert.equal(drillSpots(T(), tr, { from: 0, to: 4, win: [6, 8] }, SONG, { barList: BS }).length, 0);
});

test('drillLevels: 1 beat each side, 1 bar, 2 bars, then the fragment itself', () => {
  const spot = { bar: 4, beat: 1, at: 16 };
  const L = drillLevels(SONG, spot, { from: 0, to: 8, label: 'bars 1–8' }, BS);
  assert.deepEqual(L.map((l) => l.label), ['1 beat each side', '1 bar each side', '2 bars each side', 'bars 1–8']);
  assert.deepEqual(L[0], { from: 3, to: 5, win: [15, 17], label: '1 beat each side' });
  assert.deepEqual([L[1].from, L[1].to, L[1].win], [3, 5, null]);
  assert.deepEqual([L[2].from, L[2].to], [2, 6]);
  assert.deepEqual([L[3].from, L[3].to, L[3].win], [0, 8, null]);
});

test('drillLevels: a mid-bar spot uses a beat on each side; levels that reach the fragment end the list; clipped to a window', () => {
  const L = drillLevels(SONG, { bar: 2, beat: 3, at: 10 }, { from: 2, to: 4, label: 'bars 3–4' }, BS);
  assert.deepEqual(L[0].win, [9, 11]);
  assert.equal(L[L.length - 1].label, 'bars 3–4');
  assert.ok(L.every((l, i) => !i || l.label !== L[i - 1].label));
  const W = drillLevels(SONG, { bar: 2, beat: 3, at: 10 }, { from: 1, to: 3, win: [6, 11], label: 'beats' }, BS);
  assert.ok(W.every((l) => !l.win || (l.win[0] >= 6 && l.win[1] <= 11)));
  assert.deepEqual(W[W.length - 1].win, [6, 11]);
  // Shchedryk (3/4): the seam into bar 21 is the 1-beat window of the seam
  const S = drillLevels(SH, { bar: 20, beat: 1, at: SBS[20].t }, { from: 16, to: 24, label: 'bars 17–24' }, SBS);
  assert.deepEqual([S[0].from, S[0].to, S[0].win], [19, 21, [59, 61]]);
});

test('drillAfter: 3 clean tries in a row grow one level, a miss resets, the last level is the fragment and ends the drill', () => {
  let d = drillStart(SONG, { bar: 4, beat: 1, at: 16, title: 'x', why: 'y', kind: 'seam' }, { from: 0, to: 8, label: 'bars 1–8' }, BS);
  assert.equal(d.lv, 0); assert.equal(d.need, DRILL.need);
  let r = drillAfter(d, true); assert.equal(r.d.row, 1); assert.equal(r.grew, false); d = r.d;
  r = drillAfter(d, true); assert.equal(r.d.row, 2); d = r.d;
  r = drillAfter(d, false); assert.equal(r.d.row, 0); assert.match(r.line, /0 of 3/); d = r.d;
  for (let i = 0; i < 2; i++) d = drillAfter(d, true).d;
  r = drillAfter(d, true);
  assert.equal(r.grew, true); assert.equal(r.d.lv, 1); assert.equal(r.d.row, 0); assert.equal(r.done, false);
  assert.match(r.line, /Grew to 1 bar each side: 3 clean tries in a row/);
  d = r.d;
  for (let k = 0; k < 2; k++) { for (let i = 0; i < 3; i++) r = drillAfter(d, true), d = r.d; }
  assert.equal(r.done, true); assert.equal(d.lv, d.levels.length - 1); assert.match(r.line, /bars 1–8/);
});
