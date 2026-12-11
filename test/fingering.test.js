// Every song note has a finger (0.26.1): automatic fingering for imports, and the timeline shows a finger on every cell.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fingerSong, stepCost, chordFingers } from '../js/engine/fingering.js';
import { makeSong, fromMidi, suggestHands, sliceNotes } from '../js/engine/song.js';
import { parseMidi, writeMidi } from '../js/engine/midifile.js';
import { withPattern, patternsOf, hasPatterns } from '../js/engine/accomp.js';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';
import { ODE, JINGLE, SAINTS, LESSON_SONGS, SCALES, WARMUPS, DRILLS, CIRCLE } from '../js/songs/lessonsongs.js';
import { timeline } from '../js/songview.js';

const bare = (s) => ({ ...s, notes: s.notes.map((n) => ({ ...n, f: 0 })) });
const hand = (s, h) => s.notes.filter((n) => n.h === h).map((n) => n.f).join('');

test('every built-in piece, pattern, warm-up and drill has a finger on every note', () => {
  const all = [SHCHEDRYK, ...LESSON_SONGS, ...SCALES, ...WARMUPS, ...DRILLS, ...CIRCLE];
  for (const s of all) {
    const vs = [s, ...(hasPatterns(s) ? patternsOf(s).map((p) => withPattern(s, p)) : [])];
    for (const v of vs) assert.ok(v.notes.every((n) => n.f >= 1 && n.f <= 5), v.id + ': a note without a finger');
  }
});

test('Shchedryk bars 17-20: B♭4 in bar 18 is 2 over the thumb on C5, C5 in bar 19 on 3', () => {
  const rh = sliceNotes(SHCHEDRYK, 16, 20).filter((n) => n.h === 'R').map((n) => n.f).join('');
  assert.equal(rh, '55543' + '22212' + '33343' + '1111');
});

test('a song with every finger written comes back unchanged (same object)', () => {
  assert.equal(fingerSong(SHCHEDRYK), SHCHEDRYK);
});

test('automatic fingering matches the hand-written fingers of plain tunes and scales', () => {
  for (const s of [ODE, JINGLE]) assert.equal(hand(fingerSong(bare(s)), 'R'), hand(s, 'R'), s.id);
  for (const s of SCALES.filter((x) => x.id !== 'wu-scale-F')) for (const h of ['R', 'L']) assert.equal(hand(fingerSong(bare(s)), h), hand(s, h), s.id + ' ' + h);
  assert.equal(hand(fingerSong(bare(JINGLE)), 'L'), hand(JINGLE, 'L'), 'left-hand triads 5 3 1');
  // the Shchedryk motif keeps the thumb on G4: 3 2 3 1
  assert.equal(hand(fingerSong(bare(SHCHEDRYK)), 'R').slice(0, 8), '32313231');
});

test('written fingers stay; missing ones are filled', () => {
  const s = makeSong({ id: 't', title: 't', bpm: 100, sig: [4, 4], rh: 'C4:1:1 D4:1 E4:1 F4:1:4', lh: 'C3+E3+G3:4' });
  const f = fingerSong(s);
  assert.equal(hand(f, 'R'), '1234');
  assert.equal(hand(f, 'L'), '531', 'left hand chord: little finger on the bass, thumb on top');
  assert.notEqual(f, s);
  assert.equal(s.notes[1].f, 0, 'the original song is not changed');
});

test('a line never puts one finger on two different keys in a row, and long fingers do not cross', () => {
  const rh = 'C4:.5 E4:.5 G4:.5 C5:.5 B4:.5 G4:.5 F4:.5 D4:.5 | E4:.5 F#4:.5 G4:.5 A4:.5 B4:.5 C5:.5 D5:.5 E5:.5 | F5:.5 E5:.5 D5:.5 C5:.5 Bb4:.5 A4:.5 G4:.5 F4:.5 | E4:4';
  const lh = 'C3:1 G2:1 C3:1 E3:1 | D3:1 A2:1 F2:1 G2:1 | C3:1 Bb2:1 A2:1 F2:1 | C3:4';
  const f = fingerSong(makeSong({ id: 'x', title: 'x', bpm: 100, sig: [4, 4], rh, lh }));
  for (const h of ['R', 'L']) {
    const ns = f.notes.filter((n) => n.h === h);
    assert.ok(ns.every((n) => n.f >= 1 && n.f <= 5));
    for (let i = 1; i < ns.length; i++) {
      const a = ns[i - 1], b = ns[i];
      if (a.m !== b.m) assert.notEqual(a.f, b.f, `${h} ${i}: same finger ${a.f} on ${a.m} then ${b.m}`);
      if (a.f > 1 && b.f > 1) { const up = (h === 'R' ? 1 : -1) * (b.m - a.m); assert.ok(Math.sign(up) === Math.sign(b.f - a.f) || up === 0, `${h} ${i}: ${a.f}->${b.f} crosses`); }
    }
  }
});

test('stepCost and chordFingers basics', () => {
  assert.ok(stepCost(60, 1, 62, 2) < stepCost(60, 1, 62, 1), 'same finger on the next key costs more');
  assert.ok(stepCost(64, 3, 65, 1) < stepCost(64, 3, 65, 4) + 5, 'thumb under is allowed');
  assert.ok(stepCost(64, 3, 62, 4) > 10, '4 crossing under 3 is not practical');
  assert.deepEqual(chordFingers(7, 3), [1, 3, 5]);
  assert.deepEqual(chordFingers(7, 2), [1, 5]);
});

test('a MIDI import gets a finger on every note', () => {
  const bytes = writeMidi({ tracks: [
    { notes: [{ m: 72, tick: 0, dur: 240 }, { m: 74, tick: 240, dur: 240 }, { m: 76, tick: 480, dur: 240 }, { m: 77, tick: 720, dur: 240 }, { m: 79, tick: 960, dur: 960 }] },
    { notes: [{ m: 48, tick: 0, dur: 960 }, { m: 52, tick: 0, dur: 960 }, { m: 55, tick: 0, dur: 960 }, { m: 43, tick: 960, dur: 960 }] },
  ] });
  const mid = parseMidi(bytes);
  const s = fromMidi(mid, suggestHands(mid), { title: 'T' });
  assert.ok(s.notes.every((n) => n.f >= 1 && n.f <= 5));
  assert.equal(hand(s, 'R'), '12345');
  assert.equal(hand(s, 'L').slice(0, 3), '531');
});

test('timeline: every note cell carries its finger, eighths on a phone too', () => {
  for (const [s, from, to] of [[SHCHEDRYK, 16, 20], [withPattern(JINGLE, 'alberti'), 0, 4], [withPattern(SHCHEDRYK, 'waltz'), 16, 20], [withPattern(SAINTS, 'chord1'), 0, 4]]) {
    const n = sliceNotes(s, from, to).length;
    for (const width of [380, 412, 832]) {
      const svg = timeline(s, { from, to, hands: 'B', names: true, fingers: true, width });
      assert.equal((svg.match(/class="fg t0"/g) || []).length, n, `${s.id} ${width}px: ${n} fingers`);
    }
    const off = timeline(s, { from, to, hands: 'B', names: true, fingers: false, width: 412 });
    assert.ok(!off.includes('class="fg'), 'Fingers off hides them');
  }
  // eighth-note chords (an import): the finger always shows; the name gets smaller or is left out, never overlaps
  const s = fingerSong(makeSong({ id: 'c', title: 'c', bpm: 100, sig: [2, 4], rh: 'Eb4+Gb4+Bb4:.5 Eb4+Gb4+Bb4:.5 Eb4+Gb4+Bb4:.5 Eb4+Gb4+Bb4:.5', lh: 'Eb3:2' }));
  const svg = timeline(s, { from: 0, to: 1, hands: 'B', names: true, fingers: true, width: 120 });
  assert.equal((svg.match(/class="fg t0"/g) || []).length, 13);
});
