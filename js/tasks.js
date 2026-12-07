// Task generation. An item key identifies one thing to learn (this is what adaptive stats are kept for);
// makeTask turns an item key into a concrete task with steps[] the matcher understands.
//   note:<pc>                 note:1
//   int:<+|-><semitones>      int:+4
//   chord:<type>:<root name>  chord:major:E♭

import { CHORDS, ROOTS, chordNotes, isWhite, pcName, pcOf, SHARP, LETTER_PC } from './theory.js';

const WHITE_PCS = LETTER_PC;
const BLACK_PCS = [1, 3, 6, 8, 10];
export const RANGE = [60, 83]; // midi range every task target stays inside (C4..B5)

export function poolFor(kind, o) {
  if (kind === 'note') {
    const pcs = o.notes.keys === 'White' ? WHITE_PCS : o.notes.keys === 'Black' ? BLACK_PCS : [...WHITE_PCS, ...BLACK_PCS];
    return pcs.map((p) => 'note:' + p);
  }
  if (kind === 'interval') {
    const keys = [];
    for (let s = 1; s <= o.intervals.max; s++) {
      if (o.intervals.dir !== 'Down') keys.push('int:+' + s);
      if (o.intervals.dir !== 'Up') keys.push('int:-' + s);
    }
    return keys;
  }
  const keys = [];
  for (const type of Object.keys(CHORDS)) if (o.chords[type]) for (const r of ROOTS) keys.push('chord:' + type + ':' + r.n);
  return keys;
}

export function kindOf(key) {
  return key.startsWith('note:') ? 'note' : key.startsWith('int:') ? 'interval' : 'chord';
}

const pick = (a, rnd) => a[Math.floor(rnd() * a.length)];

// Human name of an item for lists (weak points, summary).
export function itemLabel(key, blackNames = 'both') {
  if (key.startsWith('note:')) return pcName(+key.slice(5), blackNames);
  if (key.startsWith('int:')) return key[4] + key.slice(5) + ' semitones';
  const [, type, root] = key.split(':');
  return root + ' ' + type;
}

export function makeTask(key, o, rnd = Math.random) {
  const kind = kindOf(key);
  if (kind === 'note') {
    const pc = +key.slice(5);
    const black = !isWhite(pc);
    return {
      key, kind, k: 'Find the note', title: pcName(pc, o.blackNames), sub: (black ? 'black key' : 'white key') + ' · any octave',
      steps: [{ ids: [pc], exact: false, neutral: [], disp: [60 + pc], hintLab: { [60 + pc]: SHARP[pc] } }],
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
    const rn = SHARP[pcOf(root)];
    const exact = semis === 12;
    return {
      key, kind, k: 'Find the note', title: (up ? '+' : '−') + semis + ' from ' + rn,
      sub: exact ? 'one octave ' + (up ? 'above ' : 'below ') + rn + ' · exact key' : semis + ' semitone' + (semis > 1 ? 's' : '') + (up ? ' above ' : ' below ') + rn + ' · any octave',
      steps: [{ ids: [exact ? target : pcOf(target)], exact, neutral: [exact ? root : pcOf(root)], disp: [target], root, hintLab: { [root]: rn, [target]: SHARP[pcOf(target)] } }],
    };
  }
  const [, type, rootName] = key.split(':');
  const root = ROOTS.find((r) => r.n === rootName);
  const { midis, names } = chordNotes(root, type);
  const hintLab = {};
  midis.forEach((m, i) => (hintLab[m] = names[i]));
  return {
    key, kind, k: 'Play the chord', title: root.n + ' ' + type, sub: names.join(' – ') + ' · any octave, any order',
    steps: [{ ids: [...new Set(midis.map(pcOf))], exact: false, neutral: [], disp: midis, hintLab }],
  };
}
