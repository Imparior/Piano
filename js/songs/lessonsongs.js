// Songs, warm-ups and short drills used by the lessons (js/engine/lessons.js).
// The three melodies (Ode to Joy, Jingle Bells, When the Saints Go Marching In) are in the public domain.
// These are original beginner arrangements for this app: C major, the right hand stays in the C position
// (thumb on C4, fingers 1-5 on C D E F G). The left hand comes from a chord chart per bar (song.lhp, js/engine/accomp.js):
// Bass note, Root and fifth, Chord on beat 1, Chord on 1 and 3, Broken chord, Alberti, all in ROOT POSITION
// (0.20.0, redesign stage 6; Viktor 2026-12-09: no inversions): C = C3 E3 G3, F = F2 A2 C3, G = G2 B2 D3, Am = A2 C3 E3.
// Before 0.20.0 the chords were in close position (F = C3 F3 A3, G = B2 D3 G3).
// Checked in test/lessons.test.js: every bar of both hands is full, only white keys.
import { makeSong, bars } from '../engine/song.js';

const whole = (s, extra) => Object.assign(s, { phrases: [{ name: 'All', from: 0, to: bars(s).length }] }, extra);

const FING = { C4: 1, D4: 2, E4: 3, F4: 4, G4: 5 };
// "E E F G" -> "E4:1:3 E4:1:3 F4:1:4 G4:1:5"; a token may carry its own length: "E:1.5", "r:1" is a rest
const cpos = (s) => s.split('|').map((bar) => bar.trim().split(/\s+/).map((tok) => {
  const [p, d = '1'] = tok.split(':');
  if (p === 'r') return 'r:' + d;
  const n = p + '4';
  return n + ':' + d + ':' + FING[n];
}).join(' ')).join(' | ');
const CH = { C: 'C3+E3+G3:#:5+3+1', F: 'F2+A2+C3:#:5+3+1', G: 'G2+B2+D3:#:5+3+1', Am: 'A2+C3+E3:#:5+3+1' }; // root position
// "C | G:2 C:2" -> chord tokens; default length is the whole bar (len beats)
const chords = (s, len = 4) => s.split('|').map((bar) => bar.trim().split(/\s+/).map((tok) => { const [c, d = len] = tok.split(':'); return CH[c].replace('#', d); }).join(' ')).join(' | ');
const BASS = { C: 'C3:#:5', G: 'G3:#:1', F: 'F3:#:2' };
const BASS_KEYS = { C: [48, 5], G: [55, 1], F: [53, 2] }; // the Bass note pattern: as before 0.20.0
const bass = (s, len = 4) => s.split('|').map((bar) => bar.trim().split(/\s+/).map((tok) => { const [c, d = len] = tok.split(':'); return BASS[c].replace('#', d); }).join(' ')).join(' | ');
// broken chord, one note per beat: root, fifth, third, fifth (root position)
const BR = { C: 'C3:1:5 G3:1:1 E3:1:3 G3:1:1', F: 'F2:1:5 C3:1:1 A2:1:3 C3:1:1', G: 'G2:1:5 D3:1:1 B2:1:3 D3:1:1' };
const broken = (s) => s.split('|').map((c) => BR[c.trim()]).join(' | ');
// Left-hand patterns of a C major piece (accomp.js): the ladder of the accompaniment mockup, approved 2026-12-10.
const PATS44 = ['bass', 'fifth', 'chord1', 'pulse', 'broken', 'alberti'];
const lhp = (harm, pat0, keep) => ({ harm, pats: PATS44, pat0, keep, bass: BASS_KEYS });
const four = (n) => [0, 1, 2, 3].slice(0, n).map((i) => ({ name: 'Line ' + (i + 1), from: i * 4, to: i * 4 + 4 }));

/* ---------- songs ---------- */
const odeA = 'E E F G | G F E D | C C D E | E:1.5 D:.5 D:2';
const odeB = 'E E F G | G F E D | C C D E | D:1.5 C:.5 C:2';
const odeRh = cpos([odeA, odeB, 'D D E C | D E:.5 F:.5 E C | D E:.5 F:.5 E D | C D G:2', odeB].join(' | '));
const odeHarm = 'C | G | C | C:2 G:2 | C | G | C | G:2 C:2 | G:2 C:2 | G:2 C:2 | G | C:2 G:2 | C | G | C | G:2 C:2';
const odeMeta = { composer: 'Ludwig van Beethoven', source: 'Original beginner arrangement of the public-domain melody', keyName: 'C major', bpm: 100, sig: [4, 4], phrases: four(4) };
export const ODE = Object.assign(makeSong({ id: 'ode', title: 'Ode to Joy', ...odeMeta, rh: odeRh, lh: bass(odeHarm) }), { lhp: lhp(odeHarm, 'bass', 'bass') });
// 0.20.0: the old "· chords" and "· broken chords" songs are left-hand patterns of their pieces now (alias). The objects stay
// (root position) for the old lessons and the skill map; the Songs screen opens the piece with that pattern instead.
export const ODE2 = Object.assign(makeSong({ id: 'ode2', title: 'Ode to Joy · chords', ...odeMeta, rh: odeRh, lh: chords(odeHarm) }), { alias: { base: 'ode', pat: 'chord1' } });

const jbA = 'E E E:2 | E E E:2 | E G C:1.5 D:.5 | E:4';
const jbRh = cpos([jbA, 'F F F:1.5 F:.5 | F E E E:.5 E:.5 | E D D E | D:2 G:2', jbA, 'F F F:1.5 F:.5 | F E E E:.5 E:.5 | G G F D | C:4'].join(' | '));
const jbHarm = 'C | C | C | C | F | C | G | G | C | C | C | C | F | C | G | C';
const jbMeta = { composer: 'James Lord Pierpont', source: 'Original beginner arrangement of the public-domain melody', keyName: 'C major', bpm: 110, sig: [4, 4], phrases: four(4) };
export const JINGLE = Object.assign(makeSong({ id: 'jingle', title: 'Jingle Bells', ...jbMeta, rh: jbRh, lh: chords(jbHarm) }), { lhp: lhp(jbHarm, 'chord1', null) });
export const JINGLE2 = Object.assign(makeSong({ id: 'jingle2', title: 'Jingle Bells · broken chords', ...jbMeta, rh: jbRh, lh: broken(jbHarm) }), { alias: { base: 'jingle', pat: 'broken' } });

const saRh = cpos('r C E F | G:4 | r C E F | G:4 | r C E F | G:2 E:2 | C:2 E:2 | D:4 | r E E D | C:2 C E | G G F:2 | r:2 E F | G:2 E:2 | C:2 D:2 | C:4');
const saHarm = 'C | C | C | C | C | C | C | G | C | C | F | F | C | G | C';
export const SAINTS = Object.assign(makeSong({
  id: 'saints', title: 'When the Saints Go Marching In', composer: 'Traditional', source: 'Original beginner arrangement of the public-domain melody', keyName: 'C major', bpm: 110, sig: [4, 4],
  rh: saRh, lh: chords(saHarm),
  phrases: [{ name: 'Line 1', from: 0, to: 4 }, { name: 'Line 2', from: 4, to: 8 }, { name: 'Line 3', from: 8, to: 12 }, { name: 'Line 4', from: 12, to: 15 }],
}), { lhp: lhp(saHarm, 'chord1', null) });

/* ---------- warm-ups: short patterns that sound like music ---------- */
const down = (s) => s.replace(/([A-G])(\d)/g, (_, l, o) => l + (o - 1)); // an octave lower
const refinger = (s, map) => s.replace(/:(\d)(?= |$)/g, (_, f) => ':' + map[f]);
const mirror = { 1: 5, 2: 4, 3: 3, 4: 2, 5: 1 };
const lhOf = (rh) => refinger(down(rh), mirror); // same keys an octave lower, left-hand fingers
const wu = (id, title, what, bpm, rh, lh, hands, sig = [4, 4]) => whole(makeSong({ id: 'wu-' + id, title, composer: 'Warm-up', source: 'Written for this app', keyName: 'C major', bpm, sig, rh, lh }), { warm: true, what, hands });

const walkRh = 'C4:1:1 D4:1:2 E4:1:3 F4:1:4 | G4:1:5 F4:1:4 E4:1:3 D4:1:2 | C4:1:1 E4:1:3 G4:1:5 E4:1:3 | C4:4:1';
const skipsRh = 'C4:1:1 E4:1:3 D4:1:2 F4:1:4 | E4:1:3 G4:1:5 F4:1:4 D4:1:2 | C4:1:1 E4:1:3 D4:1:2 F4:1:4 | E4:2:3 C4:2:1';
const hanon = (o) => { const sc = ['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5', 'D5']; return [0, 2, 3, 4, 5, 4, 3, 2].map((d, i) => sc[o + d] + ':.5:' + [1, 2, 3, 4, 5, 4, 3, 2][i]).join(' '); };
const hanonRh = [0, 1, 2, 3].map(hanon).join(' | ') + ' | G4:2:1 C4:2:1';
const harp = (lo, hi) => [`${lo[0]}:.5:5 ${lo[1]}:.5:1 r:3`, `r:1 ${hi[0]}:.5:1 ${hi[1]}:.5:2 ${hi[2]}:.5:3 ${hi[3]}:1.5:5`];
const harps = [harp(['C3', 'G3'], ['C4', 'E4', 'G4', 'C5']), harp(['A2', 'E3'], ['A3', 'C4', 'E4', 'A4']), harp(['F2', 'C3'], ['F3', 'A3', 'C4', 'F4']), harp(['G2', 'D3'], ['G3', 'B3', 'D4', 'G4'])];
const pulse = (c) => Array(4).fill(c + ':1:1+3+5').join(' ');
const alb = (a, b, c, f) => Array(2).fill(`${a}:.5:5 ${c}:.5:1 ${b}:.5:${f} ${c}:.5:1`).join(' ');
const scaleUp = 'C4:1:1 D4:1:2 E4:1:3 F4:1:1 | G4:1:2 A4:1:3 B4:1:4 C5:1:5';
const scaleDn = 'C5:1:5 B4:1:4 A4:1:3 G4:1:2 | F4:1:1 E4:1:3 D4:1:2 C4:1:1';

// Scales (0.24.0, plan "Keyboard without looking", approved 2026-12-11): one octave up and down in quarter notes, one hand at
// a time (right, then left), fingers in the note data (shown, never checked: the piano cannot see them). C is the Scale
// song above; G and A minor use the fingers of C, F has B flat (right hand 1 2 3 4, thumb on C). `scale: true` = played
// through the Songs path (Learn with fingers, Rhythm, Performance without keys), one hand at a time (song.fin).
const SCALE_FING = { c: [[1, 2, 3, 1, 2, 3, 4, 5], [5, 4, 3, 2, 1, 3, 2, 1]], f: [[1, 2, 3, 4, 1, 2, 3, 4], [5, 4, 3, 2, 1, 3, 2, 1]] };
// up = 8 names with octaves, rf / lf = fingers going up (down mirrors them)
const scaleHand = (up, f) => {
  const dn = up.slice().reverse(), fd = f.slice().reverse(), tok = (n, x) => n + ':1:' + x;
  return [up.slice(0, 4).map((n, i) => tok(n, f[i])).join(' '), up.slice(4).map((n, i) => tok(n, f[i + 4])).join(' '), dn.slice(0, 4).map((n, i) => tok(n, fd[i])).join(' '), dn.slice(4).map((n, i) => tok(n, fd[i + 4])).join(' '), up[0] + ':4:' + f[0]].join(' | ');
};
const scale = (id, title, what, keyName, rh, lh, fing, flats = false) => whole(makeSong({ id: 'wu-' + id, title, composer: 'Warm-up', source: 'Written for this app', keyName, flats, bpm: 80, sig: [4, 4], rh: scaleHand(rh, fing[0]), lh: scaleHand(lh, fing[1]) }), { warm: true, scale: true, what, hands: 'R' });
const oct = (names, o0) => { let o = o0, prev = -1; return names.map((n) => { const i = 'CDEFGAB'.indexOf(n[0]); if (prev >= 0 && i < prev) o++; prev = i; return n + o; }); };
export const SCALES = [
  scale('scale-G', 'G major scale', 'G to G, one black key: F♯ · fingers as in C, thumb under after B', 'G major', oct(['G', 'A', 'B', 'C', 'D', 'E', 'F#', 'G'], 4), oct(['G', 'A', 'B', 'C', 'D', 'E', 'F#', 'G'], 2), SCALE_FING.c),
  scale('scale-Am', 'A minor scale', 'A to A, white keys only · fingers as in C, thumb under after C', 'A minor', oct(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'A'], 3), oct(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'A'], 2), SCALE_FING.c),
  scale('scale-F', 'F major scale', 'F to F with B♭ · right hand 1 2 3 4, then the thumb on C', 'F major', oct(['F', 'G', 'A', 'Bb', 'C', 'D', 'E', 'F'], 4), oct(['F', 'G', 'A', 'Bb', 'C', 'D', 'E', 'F'], 2), SCALE_FING.f, true),
];

export const WARMUPS = [
  wu('walk', 'Five-finger walk', 'Hand position and an even sound', 100, walkRh, lhOf(walkRh), 'R'),
  wu('mirror', 'Mirror', 'Both hands move apart and back, same fingers', 100,
    'C4:1:1 D4:1:2 E4:1:3 F4:1:4 | G4:1:5 F4:1:4 E4:1:3 D4:1:2 | C4:4:1',
    'C3:1:1 B2:1:2 A2:1:3 G2:1:4 | F2:1:5 G2:1:4 A2:1:3 B2:1:2 | C3:4:1', 'B'),
  wu('skips', 'Skips', 'Every other key: thirds and finger independence', 100, skipsRh, lhOf(skipsRh), 'R'),
  wu('broken', 'Broken chords', 'C, F and G one key at a time, root position: the lowest key names the chord', 120,
    'C4:1:1 E4:1:3 G4:1:5 E4:1:3 | F4:1:1 A4:1:3 C5:1:5 A4:1:3 | C4:1:1 E4:1:3 G4:1:5 E4:1:3 | G3:1:1 B3:1:3 D4:1:5 B3:1:3 | C4+E4+G4:4:1+3+5', // root position (0.20.0)
    'C3:4:5 | F3:4:2 | C3:4:5 | G2:4:5 | C3:4:2', 'R'), // bar 4: G2, not G3 (0.23.0: both thumbs were sent to the same key G3)
  wu('harp', 'Harp', 'Arpeggio from the left hand into the right, like a harp', 132,
    harps.map((h) => h[1]).join(' | ') + ' | C4+E4+G4:4:1+3+5', harps.map((h) => h[0]).join(' | ') + ' | C3+G3:4:5+1', 'B'),
  wu('hanon', 'Hanon lite', 'Fluency: the first bars of Hanon No. 1', 100, hanonRh, lhOf(hanonRh).replace('G3:2:5 C3:2:5', 'G3:2:1 C3:2:5'), 'R'),
  wu('four', 'Four chords', 'C, G, A minor, F in a steady pulse: the progression of a thousand songs', 100,
    [pulse('C4+E4+G4'), pulse('G3+B3+D4'), pulse('A3+C4+E4'), pulse('F3+A3+C4'), 'C4+E4+G4:4:1+3+5'].join(' | '), // root position (0.20.0)
    'C3:4:5 | G2:4:5 | A2:4:5 | F2:4:5 | C3:4:5', 'B'),
  wu('alberti', 'Alberti', 'A rolling left hand under a slow tune, as in Mozart', 100,
    'E4:2:3 G4:2:5 | F4:4:4 | D4:2:2 G4:2:5 | E4:4:3 | C4:4:1',
    [alb('C3', 'E3', 'G3', 3), alb('F2', 'A2', 'C3', 3), alb('G2', 'B2', 'D3', 3), alb('C3', 'E3', 'G3', 3), 'C3+E3+G3:4:5+3+1'].join(' | '), 'L'), // root position (0.20.0)
  // 0.20.0: the drill a Waltz pattern pulls in first (skill ha.waltz): bass on 1, the other two chord keys on 2 and 3
  wu('waltz', 'Waltz', 'Bass on 1, chord on 2 and 3, in C, F and G', 100,
    'E4:2:3 G4:1:5 | F4:3:4 | D4:2:2 F4:1:4 | E4:3:3 | C4:3:1',
    'C3:1:5 E3+G3:1:3+1 E3+G3:1:3+1 | F2:1:5 A2+C3:1:3+1 A2+C3:1:3+1 | G2:1:5 B2+D3:1:3+1 B2+D3:1:3+1 | C3:1:5 E3+G3:1:3+1 E3+G3:1:3+1 | C3+E3+G3:3:5+3+1', 'L', [3, 4]),
  wu('canon', 'Canon', 'A long bass line with thirds on top', 80,
    'C5+E5:2:1+3 B4+D5:2:1+3 | A4+C5:2:1+3 G4+B4:2:1+3 | F4+A4:2:1+3 E4+G4:2:1+3 | F4+A4:2:1+3 G4+B4:2:1+3 | C5+E5:4:1+3',
    'C3:2:1 G2:2:4 | A2:2:3 E2:2:5 | F2:2:4 C3:2:1 | F2:2:4 G2:2:3 | C3:4:1', 'L'),
  wu('scale', 'C major scale', 'One octave up and down, thumb under after E · right hand, then left hand', 100,
    scaleUp + ' | ' + scaleDn + ' | C4:4:1',
    'C3:1:5 D3:1:4 E3:1:3 F3:1:2 | G3:1:1 A3:1:3 B3:1:2 C4:1:1 | C4:1:1 B3:1:2 A3:1:3 G3:1:1 | F3:1:2 E3:1:3 D3:1:4 C3:1:5 | C3:4:5', 'R'),
  ...SCALES,
];
Object.assign(WARMUPS.find((w) => w.id === 'wu-scale'), { scale: true }); // 0.24.0: the C scale goes the Songs path too (was "Scale song")

// Optional pedal practice (0.89.0): warm-ups whose hands move key by key get no pedal, it would smear them
for (const w of WARMUPS) if (/^wu-(walk|mirror|skips|hanon|scale)/.test(w.id)) w.pedalBars = [];

/* ---------- drills for the "New" block of a lesson ---------- */
const dr = (id, title, bpm, rh, lh, sig = [4, 4]) => whole(makeSong({ id: 'dr-' + id, title, composer: 'Drill', source: 'Written for this app', keyName: 'C major', bpm, sig, rh, lh }), { drill: true });
export const DRILLS = [
  dr('count', 'Quarter and half notes', 90, cpos('C C C:2 | D:2 D:2 | E E E E | C:4'), ''),
  dr('bass', 'Melody over one bass note', 90, cpos('C D E F | G:2 G:2 | G F E D | C:4'), bass('C | G | G | C')),
  dr('whole', 'A chord for a whole bar', 90, '', chords('C | F | G | C')),
  dr('both', 'Melody and a chord on beat one', 90, cpos('E E F G | F F E:2 | D D E F | E:4'), chords('C | F | G | C')),
  dr('eighths', 'Eighth notes: count 1-and', 80, cpos('C C:.5 C:.5 C C | D:.5 D:.5 D:.5 D:.5 D:2 | E E:.5 E:.5 E:.5 E:.5 E | C:4'), ''),
  dr('rests', 'Pickup notes and rests', 90, cpos('r C E F | G:2 r:2 | r E r D | C:4'), ''),
  dr('34', 'Three beats and a hand move', 100, 'C4:1:1 E4:1:3 G4:1:5 | A4:1:1 C5:1:3 E5:1:5 | A4:1:1 C5:1:3 E5:1:5 | C4:1:1 E4:1:3 G4:1:5 | C4:3:1', '', [3, 4]),
];

export const LESSON_SONGS = [ODE, JINGLE, SAINTS, ODE2, JINGLE2];

/* ---------- Circle progression (vi – ii – V – I), a daily warm-up ---------- */
// From a minor chord: the minor a fifth below, then the two majors next to them on the circle of fifths
// (Am – Dm – G – C). The left hand holds the root; the right hand rocks between the other two notes of the chord an
// octave higher, eight notes per chord. Level 2: the left hand plays root, third, fifth, third instead of one note.
// Twelve chains, easiest keys first. Hints are hidden by default: the screen names the chords, the notes are yours to build.
const SHN = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'], FLN = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
export const CIRCLE_ROOTS = [9, 4, 2, 11, 7, 6, 0, 1, 5, 8, 10, 3]; // Am, Em, Dm, Bm, Gm, F♯m, Cm, C♯m, Fm, G♯m, B♭m, E♭m
const FLAT_KEYS = new Set([2, 7, 0, 5, 10, 3]);
function circleSong(k, level) {
  const r = CIRCLE_ROOTS[k], flats = FLAT_KEYS.has(r), nm = (pc) => (flats ? FLN : SHN)[pc % 12];
  const ch = [[r, 3], [r + 5, 3], [r + 10, 4], [r + 3, 4]].map(([root, third]) => ({ pc: root % 12, third, name: nm(root) + (third === 3 ? 'm' : '') }));
  const notes = [];
  ch.forEach((c, i) => {
    let b = 36 + c.pc; if (b < 40) b += 12; // bass between E2 and E♭3
    const t = i * 4;
    if (level === 1) notes.push({ m: b, t, d: 4, h: 'L', f: 5 });
    else [[0, 5], [c.third, 3], [7, 1], [c.third, 3]].forEach(([iv, f], j) => notes.push({ m: b + iv, t: t + j, d: 1, h: 'L', f }));
    for (let j = 0; j < 8; j++) notes.push({ m: b + 12 + (j % 2 ? 7 : c.third), t: t + j / 2, d: 0.5, h: 'R', f: j % 2 ? 3 : 1 });
  });
  const last = ch[3];
  let b = 36 + last.pc; if (b < 40) b += 12;
  notes.push({ m: b, t: 16, d: 4, h: 'L', f: 5 }, { m: b + 12 + last.third, t: 16, d: 4, h: 'R', f: 1 }, { m: b + 19, t: 16, d: 4, h: 'R', f: 3 });
  const s = makeSong({ id: `wu-circle${level === 2 ? '2' : ''}-${k}`, title: 'Circle: ' + ch.map((c) => c.name).join(' – ') + (level === 2 ? ' · rolling bass' : ''), composer: 'Warm-up', source: 'Written for this app', keyName: last.name + ' major', flats, bpm: 100, sig: [4, 4] });
  s.notes = notes.sort((x, y) => x.t - y.t || x.m - y.m);
  return whole(s, { warm: true, circle: k, level, hide: true, hands: 'B', chords: ch.map((c) => c.name), chordTones: ch.map((c) => [nm(c.pc), nm(c.pc + c.third), nm(c.pc + 7)]), what: 'Left hand holds the root, right hand rocks between the other two notes. Build each chord yourself from its name' });
}
export const CIRCLE = [1, 2].flatMap((lv) => CIRCLE_ROOTS.map((_, k) => circleSong(k, lv)));
