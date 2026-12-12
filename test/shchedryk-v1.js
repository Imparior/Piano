// Test fixture: the app's own beginner arrangement of Shchedryk (0.2.0-0.28.0), replaced in the app by Viktor's MIDI
// arrangement on 2026-12-12 (js/songs/shchedryk.js). Engine rule tests keep using this 24-bar piece as a fixture.
// Shchedryk (Carol of the Bells), Mykola Leontovych, 1916. The melody is in the public domain.
// This is an original beginner arrangement for this app, not a copy of any published arrangement.
//
// Key G minor, 3/4, quarter = 120 at 100 %. 24 bars in 6 phrases of 4 bars.
// Right hand: the four-note motif B♭4 A4 B♭4 G4 (quarter, two eighths, quarter), fingers 3 2 3 1 with the thumb on G4.
//   Bars 13-16 the motif a third higher (D5 C5 D5 B♭4), bars 17-20 the descending "bells" line
//   G5 G5 G5 F5 E♭5 | D5 D5 D5 C5 B♭4 | C5 C5 C5 D5 C5 | G4 G4 G4 G4.
// Left hand: one note per bar (dotted half), all inside one five-finger position C3..G3 (5 on C3, 1 on G3):
//   G3 held, then the walking bass G F E♭ D, then E♭ D C G; under the higher motif G F G D, leading to E♭.
// Checked in test/song.test.js: every bar of both hands is 3 beats; only notes of G natural minor; every downbeat
// has the bass and melody a third, fifth, sixth or octave apart, except the passing B♭/F (a fourth) in the
// walking bass G-F-E♭-D and Cm7 (B♭ over C); the A and C on the "and" of beat 2 are passing notes.
import { makeSong } from '../js/engine/song.js';

const motif = 'Bb4:1:3 A4:.5:2 Bb4:.5:3 G4:1:1';
const up = 'D5:1:5 C5:.5:4 D5:.5:5 Bb4:1:3';
const rep = (s, n) => Array(n).fill(s).join(' | ');

const rh = [
  rep(motif, 4), // 1-4    motif
  rep(motif, 4), // 5-8    motif over the walking bass
  rep(motif, 4), // 9-12   motif, bass goes down to C
  rep(up, 4), // 13-16  motif a third higher
  'G5:1:5 G5:.5:5 G5:.5:5 F5:.5:4 Eb5:.5:3 | D5:1:2 D5:.5:2 D5:.5:2 C5:.5:1 Bb4:.5:2 | C5:1:3 C5:.5:3 C5:.5:3 D5:.5:4 C5:.5:3 | G4:1:1 G4:.5:1 G4:.5:1 G4:1:1', // 17-20 bells
  rep(motif, 3) + ' | G4:3:1', // 21-24  ending
].join(' | ');

const lh = [
  rep('G3:3:1', 4),
  'G3:3:1 | F3:3:2 | Eb3:3:3 | D3:3:4',
  'Eb3:3:3 | D3:3:4 | C3:3:5 | G3:3:1',
  'G3:3:1 | F3:3:2 | G3:3:1 | D3:3:4',
  'Eb3:3:3 | D3:3:4 | C3:3:5 | G3:3:1',
  'G3:3:1 | Eb3:3:3 | D3:3:4 | G3:3:1',
].join(' | ');

export const SHCHEDRYK = makeSong({
  id: 'shchedryk',
  title: 'Shchedryk (Carol of the Bells)',
  composer: 'Mykola Leontovych',
  source: 'Original beginner arrangement of the public-domain melody',
  keyName: 'G minor',
  flats: true,
  bpm: 120,
  sig: [3, 4],
  rh,
  lh,
  phrases: [
    { name: 'Motif', from: 0, to: 4 },
    { name: 'Walking bass', from: 4, to: 8 },
    { name: 'Down to C', from: 8, to: 12 },
    { name: 'Motif up', from: 12, to: 16 },
    { name: 'Bells', from: 16, to: 20 },
    { name: 'Ending', from: 20, to: 24 },
  ],
});
// Left-hand patterns (0.20.0, redesign stage 6, js/engine/accomp.js): every chord stands on the written bass note
// (G3 Gm, F3 F, E♭3 E♭, D3 D, C3 Cm). Bass line = the left hand above (its progress keeps the song id).
SHCHEDRYK.lhp = { onBass: { 55: 'Gm', 53: 'F', 51: 'E♭', 50: 'D', 48: 'Cm' }, pats: ['line', 'fifth', 'waltz'], pat0: 'line', keep: 'line' };
export const SHCHEDRYK_TEXT = { rh, lh };
