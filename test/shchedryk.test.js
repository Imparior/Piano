import test from 'node:test';
import assert from 'node:assert/strict';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';
import { bars, sliceNotes, validSong } from '../js/engine/song.js';
import { songLabel, hasPatterns } from '../js/engine/accomp.js';

// The built-in Shchedryk = Viktor's MIDI file "Carol of the Bells (Easy version in G minor)" (2026-12-12), note for note.
const L = (n) => songLabel(SHCHEDRYK, n.m);
const line = (from, to, h) => sliceNotes(SHCHEDRYK, from, to, h).map((n) => L(n) + '/' + n.d).join(' ');

test('Shchedryk is the MIDI arrangement: 3/4, quarter 84, 69 bars, 329 right-hand and 206 left-hand notes', () => {
  assert.ok(validSong(SHCHEDRYK));
  assert.equal(SHCHEDRYK.bpm, 84);
  assert.deepEqual([SHCHEDRYK.sigs[0].num, SHCHEDRYK.sigs[0].den], [3, 4]);
  assert.equal(bars(SHCHEDRYK).length, 69);
  assert.equal(SHCHEDRYK.notes.filter((n) => n.h === 'R').length, 329);
  assert.equal(SHCHEDRYK.notes.filter((n) => n.h === 'L').length, 206);
  assert.ok(!hasPatterns(SHCHEDRYK), 'the left hand is the written one, no generated patterns');
});

test('Shchedryk: the written lines', () => {
  assert.equal(line(0, 1, 'R'), 'B♭4/1 A4/0.5 B♭4/0.5 G4/1');
  assert.equal(line(0, 4, 'L'), '', 'bars 1-4: right hand alone');
  assert.equal(line(4, 8, 'L'), 'G3/3 F3/3 E♭3/3 D3/3');
  assert.equal(line(20, 21, 'R'), 'G5/1 G5/0.5 G5/0.5 F5/0.5 E♭5/0.5');
  assert.equal(line(24, 25, 'R'), 'D4/0.5 E4/0.5 F♯4/0.5 G4/0.5 A4/0.5 B♭4/0.5', 'F♯, never G♭');
  const g = sliceNotes(SHCHEDRYK, 28, 29, 'L').find((n) => n.m === 55);
  assert.equal(g.d, 12, 'bar 29: G3 held for four bars under F3 E♭3 D3 C3');
  assert.equal(line(68, 69, 'R'), 'G4/0.5', 'the last note');
});

test('Shchedryk: bars 37-64 repeat bars 5-32 in both hands', () => {
  const bs = bars(SHCHEDRYK);
  const rel = (i) => sliceNotes(SHCHEDRYK, i, i + 1, 'B').map((n) => [n.m, n.h, n.t - bs[i].t, n.d, n.f].join(':')).join(' ');
  for (let i = 4; i < 32; i++) assert.equal(rel(i + 32), rel(i), 'bar ' + (i + 33));
});

test('Shchedryk: a finger on every note; phrases cover every bar once', () => {
  assert.ok(SHCHEDRYK.notes.every((n) => n.f >= 1 && n.f <= 5));
  assert.deepEqual(sliceNotes(SHCHEDRYK, 0, 1, 'R').map((n) => n.f), [3, 2, 3, 1]);
  let at = 0;
  for (const p of SHCHEDRYK.phrases) { assert.equal(p.from, at); assert.ok(p.to > p.from); at = p.to; }
  assert.equal(at, 69);
});

test('stored progress of the old arrangement moves to shchedryk-v1 once, unchanged; new runs stay', async () => {
  const { loadProgress, saveProgress, SONG_KEY, PROG_UP, emptyProgress } = await import('../js/engine/songprogress.js');
  const mem = new Map();
  const st = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  const old = { v: 2, up: 1, songs: { shchedryk: { last: 5, ranges: { '0-4': { last: 5, modes: {} } }, bars: { 0: { B: { n: { runs: 3, clean: 2 } } } } }, 'shchedryk~fifth': { last: 6, ranges: {}, bars: {} }, ode: { last: 1, ranges: {}, bars: {} } },
    log: [{ t: 5, song: 'shchedryk', range: '0-4', hands: 'B', mode: 'recall', errs: 0 }, { t: 6, song: 'shchedryk~fifth', range: '0-4', hands: 'L', mode: 'notes', errs: 0 }, { t: 7, song: 'ode', range: '0-4', hands: 'R', mode: 'notes', errs: 0 }] };
  st.setItem(SONG_KEY, JSON.stringify(old));
  const p = loadProgress(st, () => null, 100);
  assert.equal(p.up, PROG_UP);
  assert.deepEqual(Object.keys(p.songs).sort(), ['ode', 'shchedryk-v1', 'shchedryk-v1~fifth']);
  assert.deepEqual(p.songs['shchedryk-v1'].bars, old.songs.shchedryk.bars, 'moved whole');
  assert.deepEqual(p.log.map((e) => e.song), ['shchedryk-v1', 'shchedryk-v1~fifth', 'ode']);
  assert.equal(p.ret.shchedryk.runs, 2);
  // the new piece is played; the next load moves nothing
  p.log.push({ t: 200, song: 'shchedryk', range: '0-2', hands: 'R', mode: 'notes', errs: 0 });
  p.songs.shchedryk = { last: 200, ranges: {}, bars: {} };
  saveProgress(st, p);
  const q = loadProgress(st, () => null, 300);
  assert.equal(q.log[q.log.length - 1].song, 'shchedryk');
  assert.ok(q.songs.shchedryk && q.songs['shchedryk-v1']);
  // a new device starts with nothing to move
  assert.equal(emptyProgress().up, PROG_UP);
});

test('a session still picks Shchedryk when his runs so far are of the old arrangement (shchedryk-v1)', async () => {
  const { pickSong } = await import('../js/engine/generator.js');
  const { LESSON_SONGS } = await import('../js/songs/lessonsongs.js');
  const prog = { v: 2, up: 2, songs: { 'shchedryk-v1': { last: 9, ranges: {}, bars: {} }, ode: { last: 1, ranges: {}, bars: {} } },
    log: [{ t: 1, song: 'ode', range: '0-4', hands: 'R', mode: 'notes' }, { t: 9, song: 'shchedryk-v1', range: '4-8', hands: 'B', mode: 'recall' }] };
  assert.equal(pickSong({ data: {}, prog, songs: [SHCHEDRYK, ...LESSON_SONGS] }).id, 'shchedryk');
});
