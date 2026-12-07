// Music theory helpers. Pure functions, no DOM. Pitch class (pc) = 0..11, midi = 0..127 (60 = C4, as on Roland).
// Spelling rule: a note is a letter + accidental. An interval is (letter steps, semitones), so the name of the
// upper note follows from the root by counting letters: E♭ + major 3rd (2, 4) = G, never F𝄪.

export const SHARP = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
export const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
export const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];
const ACC = { '-2': '𝄫', '-1': '♭', 0: '', 1: '♯', 2: '𝄪' };

export const pcOf = (m) => ((m % 12) + 12) % 12;
export const isWhite = (m) => LETTER_PC.includes(pcOf(m));
export const octaveOf = (m) => Math.floor(m / 12) - 1;

// Name of a black key in one style. 'both' gives "C♯ / D♭". White keys have one name.
export function pcName(pc, style = 'both') {
  pc = pcOf(pc);
  if (isWhite(pc) || style === 'sharp') return SHARP[pc];
  if (style === 'flat') return FLAT[pc];
  return SHARP[pc] + ' / ' + FLAT[pc];
}

// Name with octave, for logs and free play: noteName(63) = "D♯4", noteName(63, 'flat') = "E♭4".
export function noteName(m, style = 'sharp') {
  return (style === 'flat' ? FLAT : SHARP)[pcOf(m)] + octaveOf(m);
}

// Accidental of a letter that should sound as pc: -2..2, or null when it is further away.
function accOf(letter, pc) {
  let d = pcOf(pc - LETTER_PC[letter]);
  if (d > 6) d -= 12;
  return Math.abs(d) <= 2 ? d : null;
}

// Name of the note `steps` letters and `semis` semitones from the root (both may be negative, for "down").
// spell(2, 3, 4, 7) = E♭ + perfect 5th = "B♭".
export function spell(rootLetter, rootPc, steps, semis) {
  const li = (((rootLetter + steps) % 7) + 7) % 7;
  const d = accOf(li, rootPc + semis);
  return LETTERS[li] + (d === null ? '?' : ACC[d]);
}

// "E♭" -> { l: 2, pc: 3, n: "E♭" }. Accepts ♯ ♭ 𝄪 𝄫 and ASCII # b.
export function parseName(n) {
  const l = LETTERS.indexOf(n[0]);
  if (l < 0) return null;
  let acc = 0;
  for (const ch of n.slice(1)) {
    if (ch === '♯' || ch === '#') acc++;
    else if (ch === '♭' || ch === 'b') acc--;
    else if (ch === '𝄪') acc += 2;
    else if (ch === '𝄫') acc -= 2;
    else if (ch !== '︎') return null;
  }
  return { l, pc: pcOf(LETTER_PC[l] + acc), n: LETTERS[l] + ACC[acc] };
}

// Intervals by size in semitones: letter steps, short and long names. The tritone is spelled as an augmented 4th.
export const INTERVALS = [
  { semis: 0, steps: 0, short: 'P1', name: 'unison' },
  { semis: 1, steps: 1, short: 'm2', name: 'minor 2nd' },
  { semis: 2, steps: 1, short: 'M2', name: 'major 2nd' },
  { semis: 3, steps: 2, short: 'm3', name: 'minor 3rd' },
  { semis: 4, steps: 2, short: 'M3', name: 'major 3rd' },
  { semis: 5, steps: 3, short: 'P4', name: 'perfect 4th' },
  { semis: 6, steps: 3, short: 'TT', name: 'tritone' },
  { semis: 7, steps: 4, short: 'P5', name: 'perfect 5th' },
  { semis: 8, steps: 5, short: 'm6', name: 'minor 6th' },
  { semis: 9, steps: 5, short: 'M6', name: 'major 6th' },
  { semis: 10, steps: 6, short: 'm7', name: 'minor 7th' },
  { semis: 11, steps: 6, short: 'M7', name: 'major 7th' },
  { semis: 12, steps: 7, short: 'P8', name: 'octave' },
];

// Name of the note `semis` above (dir 1) or below (dir -1) a root { l, pc }. C + 3 = "E♭", C − 3 = "A".
// The tritone takes whichever spelling (augmented 4th or diminished 5th) has fewer accidentals: F − 6 = B, not C♭.
export function intervalNote(root, semis, dir = 1) {
  const a = spell(root.l, root.pc, dir * INTERVALS[semis].steps, dir * semis);
  if (semis !== 6) return a;
  const b = spell(root.l, root.pc, dir * 4, dir * semis);
  return b.length < a.length ? b : a;
}

// Chords are generated from intervals: [letter steps, semitones] above the root. A new type = one line here.
export const CHORDS = {
  major: [[0, 0], [2, 4], [4, 7]],
  minor: [[0, 0], [2, 3], [4, 7]],
  diminished: [[0, 0], [2, 3], [4, 6]],
  augmented: [[0, 0], [2, 4], [4, 8]],
  sus2: [[0, 0], [1, 2], [4, 7]],
  sus4: [[0, 0], [3, 5], [4, 7]],
  dom7: [[0, 0], [2, 4], [4, 7], [6, 10]],
  maj7: [[0, 0], [2, 4], [4, 7], [6, 11]],
  min7: [[0, 0], [2, 3], [4, 7], [6, 10]],
};
// Display: "E♭ major", "G7", "Cmaj7". `space` false glues the name to the root.
export const CHORD_NAMES = {
  major: 'major', minor: 'minor', diminished: 'diminished', augmented: 'augmented', sus2: 'sus2', sus4: 'sus4',
  dom7: '7', maj7: 'maj7', min7: 'm7',
};
export const chordTitle = (rootName, type) =>
  rootName + (CHORDS[type].length > 3 ? '' : ' ') + CHORD_NAMES[type];

// Roots used by the chord trainer by default, in teaching order (as in the mockup).
export const ROOTS = ['C', 'F', 'G', 'D', 'A', 'E♭', 'B♭', 'E'].map(parseName);

// Best spelling of a root for a chord type: fewest accidentals in the chord, no E♯ B♯ F♭ C♭ or doubles;
// on a tie the usual name wins (D♭ E♭ F♯ A♭ B♭). pc 3 major -> E♭, pc 1 minor -> C♯, pc 6 major -> F♯.
const USUAL = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
export function rootFor(pc, type = 'major') {
  pc = pcOf(pc);
  let best = null;
  for (let l = 0; l < 7; l++) {
    const a = accOf(l, pc);
    if (a === null || Math.abs(a) > 1) continue;
    const root = { l, pc, n: LETTERS[l] + ACC[a] };
    let cost = 0;
    for (const n of chordNames(root, type)) {
      const p = parseName(n);
      const acc = p ? Math.abs(accOf(p.l, p.pc)) : 9;
      cost += acc + (acc > 1 || /^(E♯|B♯|F♭|C♭)$/.test(n) ? 3 : 0);
    }
    if (!best || cost < best.cost || (cost === best.cost && root.n === USUAL[pc])) best = { cost, root };
  }
  return best.root;
}

// Root as { l, pc, n } from a name or a root object.
const asRoot = (r) => (typeof r === 'string' ? parseName(r) : r);

export function chordNames(root, type) {
  root = asRoot(root);
  return CHORDS[type].map(([steps, semis]) => spell(root.l, root.pc, steps, semis));
}

// Notes of a chord from `base` (the octave of the root, 60 = C4). inversion 1 moves the root up an octave, etc.
// Returns midis in playing order (low to high) and names in the same order.
export function chordNotes(root, type, base = 60, inversion = 0) {
  root = asRoot(root);
  const shape = CHORDS[type];
  const out = shape.map(([steps, semis], i) => ({
    midi: base + root.pc + semis + (i < inversion ? 12 : 0),
    name: spell(root.l, root.pc, steps, semis),
  }));
  out.sort((a, b) => a.midi - b.midi);
  return { midis: out.map((x) => x.midi), names: out.map((x) => x.name) };
}

// Free play: name what is held. held = iterable of midi numbers. Returns
// { root, type, inversion (0 = root position, 1 = 1st...), bass } or null. Root and bass are spelled for the chord.
export function detectChord(held) {
  const ms = [...held].sort((a, b) => a - b);
  if (ms.length < 3) return null;
  const pcs = [...new Set(ms.map(pcOf))];
  const bassPc = pcOf(ms[0]);
  let found = null;
  for (const type in CHORDS) {
    const shape = CHORDS[type];
    if (shape.length !== pcs.length) continue;
    for (let r = 0; r < 12; r++) {
      const set = shape.map(([, s]) => pcOf(r + s));
      if (!pcs.every((p) => set.includes(p))) continue;
      // Symmetric chords (augmented) match several roots: prefer the one in the bass.
      if (!found || r === bassPc) found = { r, type, set };
      if (r === bassPc) break;
    }
    if (found && found.r === bassPc) break;
  }
  if (!found) return null;
  const root = rootFor(found.r, found.type);
  const names = chordNames(root, found.type);
  const inv = found.set.indexOf(bassPc);
  return { root: root.n, type: found.type, inversion: inv, bass: names[inv] };
}

const INV = ['root position', '1st inversion', '2nd inversion', '3rd inversion'];
export function chordLabel(c) {
  if (!c) return null;
  return chordTitle(c.root, c.type) + ' · ' + INV[c.inversion] + (c.inversion ? ' (' + c.bass + ' in bass)' : '');
}
