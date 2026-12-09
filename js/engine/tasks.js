// Task generation. An item key identifies one thing to learn (adaptive stats are kept per key);
// makeTask turns a key into a concrete task with steps[] the matcher understands.
//   note:<pc>                       note:1 (any octave)
//   pitch:<midi>                    pitch:60 (exact key, C4; used when notes.octave is 'Exact')
//   int:<+|-><semitones>            int:+4
//   chord:<type>:<root>[:<inv>]     chord:major:E♭, chord:minor:A:1 (1st inversion)
//
// opts (all optional): {
//   blackNames: 'sharp'|'flat'|'both',
//   notes:     { keys: 'White'|'Black'|'All', octave: 'Any'|'Exact', span: 'near'|'wide'|'full', range: 'Any' | [loMidi, hiMidi] },
//   intervals: { max: 1..12, dir: 'Up'|'Down'|'Both', names: false },
//   chords:    { major, minor, diminished, augmented, sus2, sus4, dom7, maj7, min7: bool, inversions: false },
// }

import {
  CHORDS, ROOTS, INTERVALS, LETTER_PC, chordNotes, chordTitle, intervalNote, isWhite, noteName, octaveOf, parseName, pcName, pcOf,
  rootFor, SHARP, FLAT,
} from './theory.js';

export const RANGE = [60, 83]; // midi range every task target stays inside (C4..B5)

// Teaching order: landmarks first (C left of two black keys, F left of three), then their neighbours.
const WHITE_ORDER = [0, 5, 4, 11, 2, 7, 9]; // C F E B D G A
const BLACK_ORDER = [6, 10, 1, 3, 8]; // F♯ B♭ C♯ E♭ A♭
const TYPE_ORDER = ['major', 'minor', 'dom7', 'diminished', 'augmented', 'sus2', 'sus4', 'maj7', 'min7'];

// Ranges for exact-octave practice (scientific pitch notation, middle C = C4, FP-10 = A0..C8).
export const SPANS = { near: [48, 83], wide: [36, 95], full: [21, 108] }; // C3-B5, C2-B6, A0-C8

const DEFAULTS = {
  blackNames: 'both',
  notes: { keys: 'White', octave: 'Any', span: 'wide', range: 'Any' },
  intervals: { max: 7, dir: 'Up', names: false },
  chords: { major: true, minor: true, inversions: false },
};
const withDefaults = (o = {}) => ({
  blackNames: o.blackNames || DEFAULTS.blackNames,
  notes: { ...DEFAULTS.notes, ...o.notes },
  intervals: { ...DEFAULTS.intervals, ...o.intervals },
  chords: { ...DEFAULTS.chords, ...o.chords },
});

// Item keys for a trainer, in teaching order (the adaptive picker unlocks them in this order).
export function poolFor(kind, opts) {
  const o = withDefaults(opts);
  if (kind === 'note') {
    const k = o.notes.keys;
    if (o.notes.octave === 'Exact') {
      const [lo, hi] = SPANS[o.notes.span] || SPANS.wide;
      const order = [...WHITE_ORDER, ...BLACK_ORDER];
      const ok = (m) => k === 'All' || (k === 'White') === isWhite(m);
      const ms = [];
      for (let m = lo; m <= hi; m++) if (ok(m)) ms.push(m);
      // Spread over the chosen range from the start: octaves near middle C first, note letters in teaching order,
      // taken diagonally (C4; C3, F4; C5, F3, E4; C2, F5, E3, B4; ...). A plain octave-by-octave order kept a whole
      // round inside octave 4 even with "All 88" chosen.
      const octs = [...new Set(ms.map(octaveOf))].sort((a, b) => Math.abs(a - 4) - Math.abs(b - 4) || a - b);
      const rank = (m) => { const o = octs.indexOf(octaveOf(m)), p = order.indexOf(pcOf(m)); return [o + p, o]; };
      ms.sort((a, b) => { const x = rank(a), y = rank(b); return x[0] - y[0] || x[1] - y[1]; });
      return ms.map((m) => 'pitch:' + m);
    }
    const pcs = k === 'White' ? WHITE_ORDER : k === 'Black' ? BLACK_ORDER : [...WHITE_ORDER, ...BLACK_ORDER];
    return pcs.map((p) => 'note:' + p);
  }
  if (kind === 'interval') {
    const keys = [];
    for (let s = 1; s <= Math.min(12, o.intervals.max); s++) {
      if (o.intervals.dir !== 'Down') keys.push('int:+' + s);
      if (o.intervals.dir !== 'Up') keys.push('int:-' + s);
    }
    return keys;
  }
  const keys = [];
  const types = TYPE_ORDER.filter((t) => o.chords[t]);
  for (const r of ROOTS) {
    for (const t of types) {
      const name = isWhite(r.pc) ? r.n : rootFor(r.pc, t).n;
      keys.push('chord:' + t + ':' + name);
      if (o.chords.inversions) for (let i = 1; i < CHORDS[t].length; i++) keys.push('chord:' + t + ':' + name + ':' + i);
    }
  }
  return keys;
}

export function kindOf(key) {
  return key.startsWith('note:') || key.startsWith('pitch:') ? 'note' : key.startsWith('int:') ? 'interval' : 'chord';
}

const pick = (a, rnd) => a[Math.floor(rnd() * a.length) % a.length];
const ORD = ['', '1st', '2nd', '3rd'];
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

// Exact key with octave: "C4", "F♯3", or "F♯3 / G♭3" when both black key names are on.
export function pitchLabel(m, style = 'both') {
  if (isWhite(m) || style !== 'both') return noteName(m, style === 'flat' ? 'flat' : 'sharp');
  return noteName(m, 'sharp') + ' / ' + noteName(m, 'flat');
}

// Short human name of an item for chips and lists (weak points, round summary).
export function itemLabel(key, blackNames = 'both') {
  const kind = kindOf(key);
  if (key.startsWith('pitch:')) {
    return pitchLabel(+key.slice(6), blackNames);
  }
  if (kind === 'note') return pcName(+key.slice(5), blackNames);
  if (kind === 'interval') return (key[4] === '+' ? '+' : '−') + key.slice(5);
  const [, type, root, inv] = key.split(':');
  return chordTitle(root, type) + (inv ? ' · ' + ORD[inv] + ' inv.' : '');
}

// Label for a key on the screen keyboard (short: one name even for black keys).
const keyLab = (pc, style) => (style === 'flat' ? FLAT : SHARP)[pcOf(pc)];

export function makeTask(key, opts, rnd = Math.random) {
  const o = withDefaults(opts);
  const kind = kindOf(key);

  if (key.startsWith('pitch:')) {
    const m = +key.slice(6), pc = pcOf(m);
    const nm = pitchLabel(m, o.blackNames);
    return {
      key, kind, k: 'Find the key', title: nm, sub: (isWhite(pc) ? 'white key' : 'black key') + ' · exact octave',
      steps: [{ ids: [m], exact: true, neutral: [], disp: [m], hintLab: { [m]: noteName(m, o.blackNames === 'flat' ? 'flat' : 'sharp') } }],
    };
  }

  if (kind === 'note') {
    const pc = +key.slice(5);
    const black = !isWhite(pc);
    const color = black ? 'black key' : 'white key';
    const range = o.notes.range;
    if (Array.isArray(range)) {
      // One exact key inside the chosen range.
      const cands = [];
      for (let m = range[0]; m <= range[1]; m++) if (pcOf(m) === pc) cands.push(m);
      const m = pick(cands, rnd);
      return {
        key, kind, k: 'Find the note', title: pcName(pc, o.blackNames), sub: color + ' · octave ' + (Math.floor(m / 12) - 1),
        steps: [{ ids: [m], exact: true, neutral: [], disp: [m], hintLab: { [m]: keyLab(pc, o.blackNames) } }],
      };
    }
    return {
      key, kind, k: 'Find the note', title: pcName(pc, o.blackNames), sub: color + ' · any octave',
      steps: [{ ids: [pc], exact: false, neutral: [], disp: [60 + pc], hintLab: { [60 + pc]: keyLab(pc, o.blackNames) } }],
    };
  }

  if (kind === 'interval') {
    const up = key[4] === '+';
    const semis = +key.slice(5);
    const roots = [];
    for (let m = RANGE[0]; m <= RANGE[1]; m++) {
      const t = up ? m + semis : m - semis;
      if (isWhite(m) && t >= RANGE[0] && t <= RANGE[1]) roots.push(m);
    }
    const root = pick(roots, rnd);
    const target = up ? root + semis : root - semis;
    const r = { l: LETTER_PC.indexOf(pcOf(root)), pc: pcOf(root) };
    const rn = SHARP[r.pc];
    const tn = intervalNote(r, semis, up ? 1 : -1);
    const exact = semis === 12; // an octave has the same pitch class as the root: ask for the exact key
    const where = (up ? ' above ' : ' below ') + rn;
    const sub = (o.intervals.names ? INTERVALS[semis].name + ' · ' : '') +
      (exact ? 'one octave' + where + ' · exact key' : plural(semis, 'semitone') + where + ' · any octave');
    return {
      key, kind, k: 'Find the note', title: (up ? '+' : '−') + semis + ' from ' + rn, sub,
      answer: tn,
      steps: [{
        ids: [exact ? target : pcOf(target)], exact, neutral: [exact ? root : pcOf(root)], disp: [target], root,
        hintLab: { [root]: rn, [target]: tn },
      }],
    };
  }

  const [, type, rootName, invS] = key.split(':');
  const root = parseName(rootName);
  const inv = +(invS || 0);
  let { midis, names } = chordNotes(root, type, 60, inv);
  // Any chord shape spans less than an octave: put the lowest note in C4..B4 and the rest stays inside RANGE.
  const shift = Math.floor((midis[0] - RANGE[0]) / 12) * 12;
  midis = midis.map((m) => m - shift);
  const hintLab = {};
  midis.forEach((m, i) => (hintLab[m] = names[i]));
  const title = chordTitle(root.n, type);
  return {
    key, kind, k: 'Play the chord',
    title: title + (inv ? ', ' + ORD[inv] + ' inversion' : ''),
    sub: names.join(' – ') + (inv ? ' · ' + names[0] + ' lowest' : ' · any octave, any order'),
    steps: [{
      ids: [...new Set(midis.map(pcOf))], exact: false, neutral: [], disp: midis, hintLab,
      ...(inv ? { bass: pcOf(midis[0]) } : {}),
    }],
  };
}
