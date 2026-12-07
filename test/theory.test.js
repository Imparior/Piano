import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  pcName, noteName, isWhite, spell, parseName, intervalNote, chordNames, chordNotes, rootFor, detectChord,
  chordLabel, chordTitle, ROOTS, CHORDS,
} from '../js/engine/theory.js';

test('note names', () => {
  assert.equal(noteName(60), 'C4');
  assert.equal(noteName(21), 'A0');
  assert.equal(noteName(108), 'C8');
  assert.equal(noteName(63), 'D♯4');
  assert.equal(noteName(63, 'flat'), 'E♭4');
  assert.equal(pcName(1), 'C♯ / D♭');
  assert.equal(pcName(1, 'flat'), 'D♭');
  assert.equal(pcName(13, 'sharp'), 'C♯');
  assert.equal(pcName(4, 'both'), 'E');
  assert.ok(isWhite(60) && !isWhite(61) && isWhite(71) && !isWhite(70));
});

test('spelling by letters, not by table', () => {
  assert.equal(spell(2, 3, 2, 4), 'G'); // E♭ + major 3rd
  assert.equal(spell(2, 3, 4, 7), 'B♭'); // E♭ + perfect 5th
  assert.equal(spell(1, 2, 2, 4), 'F♯'); // D + major 3rd
  assert.equal(spell(6, 11, 2, 4), 'D♯'); // B + major 3rd
  assert.equal(spell(0, 0, -2, -3), 'A'); // C down a minor 3rd
  assert.equal(spell(1, 3, 2, 4), 'F𝄪'); // D♯ + major 3rd
});

test('parseName', () => {
  assert.deepEqual(parseName('E♭'), { l: 2, pc: 3, n: 'E♭' });
  assert.deepEqual(parseName('F#'), { l: 3, pc: 6, n: 'F♯' });
  assert.deepEqual(parseName('Cb'), { l: 0, pc: 11, n: 'C♭' });
  assert.equal(parseName('H'), null);
});

test('intervals spell by context', () => {
  const C = parseName('C');
  assert.equal(intervalNote(C, 3), 'E♭');
  assert.equal(intervalNote(C, 4), 'E');
  assert.equal(intervalNote(C, 6), 'F♯');
  assert.equal(intervalNote(C, 8), 'A♭');
  assert.equal(intervalNote(C, 10), 'B♭');
  assert.equal(intervalNote(C, 1), 'D♭');
  assert.equal(intervalNote(C, 12), 'C');
  assert.equal(intervalNote(C, 3, -1), 'A');
  assert.equal(intervalNote(C, 1, -1), 'B');
  assert.equal(intervalNote(parseName('E'), 1, -1), 'D♯');
  assert.equal(intervalNote(parseName('F'), 4), 'A');
  assert.equal(intervalNote(parseName('F'), 6, -1), 'B');
  assert.equal(intervalNote(parseName('B'), 6), 'F');
  assert.equal(intervalNote(C, 6, -1), 'G♭');
});

test('chords from intervals, E♭ not D♯', () => {
  assert.deepEqual(chordNames('E♭', 'major'), ['E♭', 'G', 'B♭']);
  assert.deepEqual(chordNames('C', 'minor'), ['C', 'E♭', 'G']);
  assert.deepEqual(chordNames('A', 'minor'), ['A', 'C', 'E']);
  assert.deepEqual(chordNames('D', 'major'), ['D', 'F♯', 'A']);
  assert.deepEqual(chordNames('B♭', 'major'), ['B♭', 'D', 'F']);
  assert.deepEqual(chordNames('B', 'diminished'), ['B', 'D', 'F']);
  assert.deepEqual(chordNames('C', 'augmented'), ['C', 'E', 'G♯']);
  assert.deepEqual(chordNames('G', 'dom7'), ['G', 'B', 'D', 'F']);
  assert.deepEqual(chordNames('F', 'maj7'), ['F', 'A', 'C', 'E']);
  assert.deepEqual(chordNames('D', 'sus4'), ['D', 'G', 'A']);
  assert.deepEqual(chordNames('D', 'sus2'), ['D', 'E', 'A']);
  assert.deepEqual(chordNames('A', 'min7'), ['A', 'C', 'E', 'G']);
});

test('chordNotes: midis, inversions', () => {
  assert.deepEqual(chordNotes('E♭', 'major'), { midis: [63, 67, 70], names: ['E♭', 'G', 'B♭'] });
  assert.deepEqual(chordNotes('C', 'major', 60, 1), { midis: [64, 67, 72], names: ['E', 'G', 'C'] });
  assert.deepEqual(chordNotes('C', 'major', 60, 2), { midis: [67, 72, 76], names: ['G', 'C', 'E'] });
});

test('rootFor picks the readable spelling', () => {
  assert.equal(rootFor(3, 'major').n, 'E♭');
  assert.equal(rootFor(1, 'major').n, 'D♭');
  assert.equal(rootFor(1, 'minor').n, 'C♯');
  assert.equal(rootFor(8, 'major').n, 'A♭');
  assert.equal(rootFor(8, 'minor').n, 'G♯');
  assert.equal(rootFor(6, 'major').n, 'F♯');
  assert.equal(rootFor(6, 'minor').n, 'F♯');
  assert.equal(rootFor(10, 'minor').n, 'B♭');
  assert.equal(rootFor(3, 'diminished').n, 'D♯');
  assert.equal(rootFor(0, 'major').n, 'C');
});

test('every default root and type spells without ? or doubles in major/minor', () => {
  for (const r of ROOTS) for (const t of ['major', 'minor']) {
    for (const n of chordNames(r, t)) assert.ok(!/[?𝄪𝄫]/.test(n), r.n + ' ' + t + ': ' + n);
  }
  for (let pc = 0; pc < 12; pc++) for (const t of Object.keys(CHORDS)) {
    for (const n of chordNames(rootFor(pc, t), t)) assert.ok(!n.includes('?'), pc + ' ' + t + ': ' + n);
  }
});

test('detectChord: types, inversions, spelling', () => {
  assert.deepEqual(detectChord([63, 67, 70]), { root: 'E♭', type: 'major', inversion: 0, bass: 'E♭' });
  assert.deepEqual(detectChord([55, 60, 64]), { root: 'C', type: 'major', inversion: 2, bass: 'G' });
  assert.deepEqual(detectChord([57, 60, 64, 72]), { root: 'A', type: 'minor', inversion: 0, bass: 'A' });
  assert.deepEqual(detectChord([61, 64, 68]), { root: 'C♯', type: 'minor', inversion: 0, bass: 'C♯' });
  assert.equal(detectChord([55, 59, 62, 65]).type, 'dom7');
  assert.equal(detectChord([64, 68, 72]).root, 'E'); // augmented: the bass is taken as root
  assert.equal(detectChord([60, 61, 62]), null);
  assert.equal(detectChord([60, 64]), null);
  assert.equal(chordLabel(detectChord([64, 67, 72])), 'C major · 1st inversion (E in bass)');
  assert.equal(chordLabel(detectChord([60, 64, 67])), 'C major · root position');
  assert.equal(chordTitle('G', 'dom7'), 'G7');
  assert.equal(chordLabel(null), null);
});
