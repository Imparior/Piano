// Music theory helpers. Pure functions, no DOM. Pitch class (pc) = 0..11, midi = 0..127 (60 = C4).

export const SHARP = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
export const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
export const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];

export const pcOf = (m) => ((m % 12) + 12) % 12;
export const isWhite = (m) => LETTER_PC.includes(pcOf(m));
export const noteName = (m) => SHARP[pcOf(m)] + (Math.floor(m / 12) - 1);

// style: 'sharp' | 'flat' | 'both'. White keys have one name.
export function pcName(pc, style = 'both') {
  pc = pcOf(pc);
  if (isWhite(pc)) return SHARP[pc];
  if (style === 'sharp') return SHARP[pc];
  if (style === 'flat') return FLAT[pc];
  return SHARP[pc] + ' / ' + FLAT[pc];
}

// Correct spelling: name of the note `steps` letters above the root letter, `semis` semitones above the root pitch class.
// Example: spell(2, 3, 4, 7) = E♭ + fifth = B♭.
export function spell(rootLetter, rootPc, steps, semis) {
  const li = (rootLetter + steps) % 7;
  const pc = (rootPc + semis) % 12;
  let d = (pc - LETTER_PC[li] + 12) % 12;
  if (d > 6) d -= 12;
  return LETTERS[li] + (d === 0 ? '' : d > 0 ? '♯'.repeat(d) : '♭'.repeat(-d));
}

// Roots used by the chord trainer: letter index, pitch class, display name.
export const ROOTS = [
  { n: 'C', l: 0, pc: 0 },
  { n: 'F', l: 3, pc: 5 },
  { n: 'G', l: 4, pc: 7 },
  { n: 'D', l: 1, pc: 2 },
  { n: 'A', l: 5, pc: 9 },
  { n: 'E♭', l: 2, pc: 3 },
  { n: 'B♭', l: 6, pc: 10 },
  { n: 'E', l: 2, pc: 4 },
];

// Chords are generated from intervals: [letter steps, semitones] above the root.
// Adding a type (diminished, 7th...) = adding a line here.
export const CHORDS = {
  major: [[0, 0], [2, 4], [4, 7]],
  minor: [[0, 0], [2, 3], [4, 7]],
};

export function chordNotes(root, type, base = 60) {
  const shape = CHORDS[type];
  return {
    midis: shape.map(([, semis]) => base + root.pc + semis),
    names: shape.map(([steps, semis]) => spell(root.l, root.pc, steps, semis)),
  };
}

// Shapes for free-play chord detection (semitones from the root).
const SHAPES = {
  major: [0, 4, 7],
  minor: [0, 3, 7],
  diminished: [0, 3, 6],
  augmented: [0, 4, 8],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
};
export const SHAPES_FOR_TEST = SHAPES;

// held: iterable of midi numbers. Returns { root, type, inversion } or null.
export function detectChord(held) {
  const ms = [...held].sort((a, b) => a - b);
  if (ms.length < 3) return null;
  const pcs = [...new Set(ms.map(pcOf))].sort((a, b) => a - b);
  for (let r = 0; r < 12; r++) {
    for (const type in SHAPES) {
      const s = SHAPES[type].map((x) => (x + r) % 12).sort((a, b) => a - b);
      if (s.length === pcs.length && s.every((v, i) => v === pcs[i])) {
        return { root: FLAT[r] === SHARP[r] ? SHARP[r] : FLAT[r], type, inversion: pcOf(ms[0]) !== r };
      }
    }
  }
  return null;
}

export function chordLabel(c) {
  if (!c) return null;
  return c.root + ' ' + c.type + (c.inversion ? ' · inversion' : ' · root position');
}
