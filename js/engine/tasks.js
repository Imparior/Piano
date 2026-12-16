// Task generation. An item key identifies one thing to learn (adaptive stats are kept per key);
// makeTask turns a key into a concrete task with steps[] the matcher understands.
//   note:<pc>                       note:1 (any octave)
//   pitch:<midi>                    pitch:60 (exact key, C4; used when notes.octave is 'Exact')
//   staff:<midi>                    staff:67 (read the note from the staff, play that exact key; same items as Read notes)
//   hands:<pc>                      hands:7 (the same note in two octaves at once, left hand lower, right hand higher)
//   int:<+|-><semitones>            int:+4
//   chord:<type>:<root>[:<inv>]     chord:major:E♭, chord:minor:A:1 (1st inversion)
//   chord:<type>:<root>[:<inv>]@<oct>  an exact rep of a chord: the lowest key is in octave <oct> (C4 = 60), every key exact.
//                                   Used by the Weak spot drill. Stats stay on the base item chord:<type>:<root>.
//   prog:<key>                      prog:C (I – IV – I – V7 – I in C major, one chord per step)
//   build:<what>[@<root>]           Build a chord (harmony.js): build:third@52 (a third up from E3), build:third-major@50,
//                                   build:triad@Dm. Stats stay on build:<what>; without @ a root is picked at random.
//   htone:<id>, hshape:<id>@<i>, hchord:<id>   Chords in six steps (harmony.js), id = C F G Am G7 Dm Em. Stats go to
//                                   the chord item (chord:major:C); hchord = by name, any octave, root position.
//
// opts (all optional): {
//   blackNames: 'sharp'|'flat'|'both',
//   notes:     { keys: 'White'|'Black'|'All', octave: 'Any'|'Exact', span: 'near'|'wide'|'full', range: 'Any' | [loMidi, hiMidi],
//                prompt: 'Letter'|'Staff', hands: 'One'|'Both' },
//   intervals: { max: 1..12, dir: 'Up'|'Down'|'Both' },
//   chords:    { major, minor, diminished, augmented, sus2, sus4, dom7, maj7, min7: bool, inversions: false,
//                mode: 'Single'|'Progression' },
// }

import {
  CHORDS, ROOTS, INTERVALS, LETTER_PC, chordNotes, chordTitle, intervalNote, isWhite, noteName, octaveOf, parseName, pcName, pcOf,
  rootFor, SHARP, FLAT,
} from './theory.js';
import { readPool, clefOf } from './read.js';
import { hTask, H_BUILD } from './harmony.js';

export const RANGE = [60, 83]; // midi range every task target stays inside (C4..B5)

// Teaching order: landmarks first (C left of two black keys, F left of three), then their neighbours.
const WHITE_ORDER = [0, 5, 4, 11, 2, 7, 9]; // C F E B D G A
const BLACK_ORDER = [6, 10, 1, 3, 8]; // F♯ B♭ C♯ E♭ A♭
const TYPE_ORDER = ['major', 'minor', 'dom7', 'diminished', 'augmented', 'sus2', 'sus4', 'maj7', 'min7'];

// Ranges for exact-octave practice (scientific pitch notation, middle C = C4, FP-10 = A0..C8).
export const SPANS = { near: [48, 83], wide: [36, 95], full: [21, 108] }; // C3-B5, C2-B6, A0-C8

// Staff reading: the stages of read.js (treble clef, ledger lines above, bass clef, below the bass staff), white keys.
const STAFF_NAMES = { 60: 'Middle C', 67: 'Treble G', 53: 'Bass F' };
export const CHORD_FIRST = ['major:C', 'major:F', 'major:G', 'minor:A', 'dom7:G', 'minor:D', 'minor:E', 'major:D', 'major:E', 'major:A', 'dom7:C', 'dom7:D'];
// Keys for chord progressions, easiest first.
export const PROG_KEYS = ['C', 'G', 'F'];
const PROG_ROMAN = 'I – IV – I – V7 – I';

const DEFAULTS = {
  blackNames: 'both',
  notes: { keys: 'White', octave: 'Any', span: 'wide', range: 'Any', prompt: 'Letter', hands: 'One' },
  read: { clef: 'Auto' },
  intervals: { max: 7, dir: 'Up' },
  chords: { major: true, minor: true, inversions: false, mode: 'Single' },
};
const withDefaults = (o = {}) => ({
  blackNames: o.blackNames || DEFAULTS.blackNames,
  notes: { ...DEFAULTS.notes, ...o.notes },
  intervals: { ...DEFAULTS.intervals, ...o.intervals },
  chords: { ...DEFAULTS.chords, ...o.chords },
  read: { ...DEFAULTS.read, ...o.read },
});

// Item keys for a trainer, in teaching order (the adaptive picker unlocks them in this order).
export function poolFor(kind, opts) {
  const o = withDefaults(opts);
  if (kind === 'note') {
    const k = o.notes.keys;
    if (o.notes.prompt === 'Staff') return readPool(o.read.clef);
    if (o.notes.hands === 'Both') return (k === 'Black' ? BLACK_ORDER : k === 'All' ? [...WHITE_ORDER, ...BLACK_ORDER] : WHITE_ORDER).map((p) => 'hands:' + p);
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
  if (o.chords.mode === 'Progression') return PROG_KEYS.map((k) => 'prog:' + k);
  const keys = [];
  const types = TYPE_ORDER.filter((t) => o.chords[t] === true);
  for (const r of ROOTS) {
    for (const t of types) {
      const name = isWhite(r.pc) ? r.n : rootFor(r.pc, t).n;
      keys.push('chord:' + t + ':' + name);
      if (o.chords.inversions) for (let i = 1; i < CHORDS[t].length; i++) keys.push('chord:' + t + ':' + name + ':' + i);
    }
  }
  // The basics first, by how often a beginner meets them: the four chords of most songs in C (C, F, G, Am),
  // then G7, Dm, Em, then D, E, A. Rarer ones (Cm, Fm, E♭...) follow in root order. Stats are per item, so a
  // new order never loses progress: what was already practiced stays in rotation.
  const first = CHORD_FIRST.map((k) => 'chord:' + k).filter((k) => keys.includes(k));
  return [...first, ...keys.filter((k) => !first.includes(k))];
}

// "chord:major:E♭:1@3" -> "chord:major:E♭" (the item whose stats a rep feeds); other keys come back as they are.
export const baseKey = (key) => (key.includes('@') ? key.slice(0, key.indexOf('@')).split(':').slice(0, 3).join(':') : key);
export const repKey = (base, inv, oct) => base + (inv ? ':' + inv : '') + '@' + oct;

export function kindOf(key) {
  if (key.startsWith('build:')) return 'build';
  return key.startsWith('note:') || key.startsWith('pitch:') || key.startsWith('staff:') || key.startsWith('hands:') ? 'note' : key.startsWith('int:') ? 'interval' : 'chord';
}

const pick = (a, rnd) => a[Math.floor(rnd() * a.length) % a.length];
const ORD = ['', '1st', '2nd', '3rd'];
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const cap = (s) => s[0].toUpperCase() + s.slice(1);
// "5th" from "perfect 5th"; "octave", "tritone" stay
const shortInt = (semis) => INTERVALS[semis].name.split(' ').pop();

// Where a note sits among the black keys: the hint of a beginner who looks for "G" by its neighbours.
const LAND = {
  0: ['left of the two black keys', 2], 2: ['between the two black keys', 2], 4: ['right of the two black keys', 2],
  5: ['left of the three black keys', 3], 7: ['between the 1st and 2nd of the three black keys', 3],
  9: ['between the 2nd and 3rd of the three black keys', 3], 11: ['right of the three black keys', 3],
  1: ['the 1st of the two black keys', 2], 3: ['the 2nd of the two black keys', 2],
  6: ['the 1st of the three black keys', 3], 8: ['the 2nd of the three black keys', 3], 10: ['the 3rd of the three black keys', 3],
};
// "G sits between the 1st and 2nd of the three black keys." / "C♯ / D♭ is the 1st of the two black keys."
export const landmark = (pc, name) => {
  pc = pcOf(pc);
  const n = name || SHARP[pc];
  return n + (isWhite(pc) ? ' sits ' : ' is ') + LAND[pc][0] + '.';
};
// How many black keys are in the group that note belongs to (the group gets the outline in Hint 1).
export const groupSize = (pc) => LAND[pcOf(pc)][1];
export const article = (n) => (/^[AEF]/.test(n) ? 'an ' : 'a ') + n;
const octLab = (m, n) => n + octaveOf(m);

// The three hints of a key that must be found with its octave (exact tasks, staff reading).
const exactHints = (m, name) => [
  landmark(pcOf(m), name.replace(/\d+/g, '')) + ' You need octave ' + octaveOf(m) + ': it starts at the key labelled C' + octaveOf(m) + '.',
  'Letters are on the white keys. Find ' + name + '.',
  'Here is ' + name + '.',
];

// The three hints of a note in any octave.
const anyHints = (pc, name) => [
  landmark(pc, name),
  isWhite(pc) ? 'Letters are on the white keys. Any ' + name + ' counts.' : 'Letters are on the white keys. ' + name + ' is the black key between ' + SHARP[pcOf(pc - 1)] + ' and ' + SHARP[pcOf(pc + 1)] + '.',
  'Here is ' + (isWhite(pc) ? article(name) : name) + '. Any ' + name + ' on the keyboard counts.',
];

// Hint 1 of an interval: the rule in letters. rn/tn = names of the first and the second note.
function intervalRule(semis, up, rn, tn) {
  const { steps } = INTERVALS[semis], name = cap(INTERVALS[semis].name), side = up ? 'right' : 'left';
  const li = parseName(rn).l;
  const letters = (n) => Array.from({ length: n }, (_, i) => 'CDEFGAB'[(((li + (up ? i : -i)) % 7) + 7) % 7]);
  const tail = ' ' + name + ' = ' + plural(semis, 'semitone') + '.';
  if (semis === 1) return 'The very next key to the ' + side + ', black or white: 1 semitone.';
  if (semis === 6) return 'Tritone = 6 semitones, halfway to the octave. Count them to the ' + side + ', black keys too.';
  if (semis === 12) return 'The same letter, 12 semitones away, to the ' + side + '.';
  if (steps === 1) return 'A 2nd is the next letter: ' + letters(2).join(' → ') + '.' + tail;
  if (steps === 2) { const l = letters(3); return 'A 3rd skips one letter: ' + l[0] + ' → ' + l[2] + ' (' + l[1] + ' is skipped).' + tail; }
  return 'Count ' + (steps + 1) + ' letters' + (up ? '' : ' down') + ': ' + letters(steps + 1).join(' ') + '.' + tail;
}

// Exact key with octave: "C4", "F♯3", or "F♯3 / G♭3" when both black key names are on.
export function pitchLabel(m, style = 'both') {
  if (isWhite(m) || style !== 'both') return noteName(m, style === 'flat' ? 'flat' : 'sharp');
  return noteName(m, 'sharp') + ' / ' + noteName(m, 'flat');
}

// Short human name of an item for chips and lists (weak points, round summary).
export function itemLabel(key, blackNames = 'both') {
  const kind = kindOf(key);
  if (key.includes('@')) return itemLabel(baseKey(key), blackNames);
  if (key.startsWith('pitch:')) {
    return pitchLabel(+key.slice(6), blackNames);
  }
  if (key.startsWith('staff:')) return noteName(+key.slice(6)) + ' on the staff';
  if (key.startsWith('hands:')) return pcName(+key.slice(6), blackNames).split(' / ')[0] + ' with both hands';
  if (key.startsWith('prog:')) return PROG_ROMAN + ' in ' + key.slice(5);
  if (kind === 'build') { const w = key.slice(6); const b = H_BUILD.find((x) => x.id === w); return b ? b.t : w === 'third-major' ? 'Major third' : w === 'third-minor' ? 'Minor third' : cap(w); }
  if (/^h(tone|shape|chord):/.test(key)) { const t = hTask(key); return t ? t.title : key; }
  if (kind === 'note') return pcName(+key.slice(5), blackNames);
  if (kind === 'interval') return cap(INTERVALS[+key.slice(5)].name) + (key[4] === '+' ? ' up' : ' down');
  const [, type, root, inv] = key.split(':');
  return chordTitle(root, type) + (inv ? '/' + chordNotes(parseName(root), type, 60, +inv).names[0] : '');
}

// Label for a key on the screen keyboard (short: one name even for black keys).
const keyLab = (pc, style) => (style === 'flat' ? FLAT : SHARP)[pcOf(pc)];
// Mixed round: one pool per trainer, with the current settings; the round takes them in turn.
export function mixPools(opts) {
  const o = withDefaults(opts);
  return ['note', 'interval', 'chord'].map((k) => poolFor(k, k === 'chord' ? { ...o, chords: { ...o.chords, mode: 'Single' } } : o)).filter((p) => p.length);
}

export function makeTask(key, opts, rnd = Math.random) {
  const o = withDefaults(opts);
  const kind = kindOf(key);

  if (kind === 'build' || /^h(tone|shape|chord):/.test(key)) { // Harmony drills (harmony.js); a bare build key gets a root
    if (kind === 'build' && !key.includes('@')) {
      const w = key.slice(6), roots = [48, 50, 52, 53, 55, 57, 59, 60, 62, 64, 65, 67].filter((m) => w !== 'fifth' || m % 12 !== 11);
      key = key + '@' + (w === 'triad' ? pick(['C', 'Dm', 'Em', 'F', 'G', 'Am'], rnd) : pick(roots, rnd));
    }
    const t = hTask(key);
    if (t) return t;
  }

  if (key.startsWith('staff:')) {
    const m = +key.slice(6);
    return {
      key, kind, k: 'Play the note on the staff', title: '', answer: (STAFF_NAMES[m] ? STAFF_NAMES[m] + ' · ' : '') + noteName(m),
      sub: 'exact key', staff: [{ m, name: noteName(m) }], clef: clefOf(m),
      steps: [{ ids: [m], exact: true, neutral: [], disp: [m], hintLab: { [m]: SHARP[pcOf(m)] }, hv: 'land', hints: exactHints(m, noteName(m)) }],
    };
  }

  if (key.startsWith('hands:')) {
    const pc = +key.slice(6), nm = pcName(pc, o.blackNames), lo = 48 + pc, hi = 60 + pc;
    const one = nm.split(' / ')[0], L = noteName(lo, o.blackNames === 'flat' ? 'flat' : 'sharp'), H = noteName(hi, o.blackNames === 'flat' ? 'flat' : 'sharp');
    return {
      key, kind, k: 'Find the note with both hands', title: nm, sub: 'left hand the lower one, right hand the higher one · any two octaves',
      steps: [{ ids: [pc], exact: false, pair: true, neutral: [], disp: [lo, hi], hintLab: { [lo]: keyLab(pc, o.blackNames), [hi]: keyLab(pc, o.blackNames) }, hv: 'hands', one,
        hints: [landmark(pc, one) + ' Find it in two octaves.', 'Letters are on the white keys. Find ' + one + ' twice: the left hand takes the lower one, the right hand the higher one.', 'Here are two ' + one + 's. Left hand ' + L + ', right hand ' + H + '. Any two octaves count.'] }],
    };
  }

  if (key.startsWith('pitch:')) {
    const m = +key.slice(6), pc = pcOf(m);
    const nm = pitchLabel(m, o.blackNames);
    return {
      key, kind, k: 'Find the key', title: nm, sub: (isWhite(pc) ? 'white key' : 'black key') + ' · exact octave',
      steps: [{ ids: [m], exact: true, neutral: [], disp: [m], hintLab: { [m]: noteName(m, o.blackNames === 'flat' ? 'flat' : 'sharp') }, hv: 'land', hints: exactHints(m, nm) }],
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
        steps: [{ ids: [m], exact: true, neutral: [], disp: [m], hintLab: { [m]: keyLab(pc, o.blackNames) }, hv: 'land', hints: exactHints(m, pcName(pc, o.blackNames).split(' / ')[0] + octaveOf(m)) }],
      };
    }
    return {
      key, kind, k: 'Find the note', title: pcName(pc, o.blackNames), sub: color + ' · any octave',
      steps: [{ ids: [pc], exact: false, neutral: [], disp: [60 + pc], hintLab: { [60 + pc]: keyLab(pc, o.blackNames) }, hv: 'land', hints: anyHints(pc, pcName(pc, o.blackNames)) }],
    };
  }

  if (key.startsWith('prog:')) {
    const tonic = parseName(key.slice(5));
    const defs = [[0, 'major'], [5, 'major'], [0, 'major'], [7, 'dom7'], [0, 'major']];
    // Root position (Viktor, 2026-12-09: no inversions for now): every chord is shown and named from its root, in the
    // octave nearest to the tonic chord but never below C4 or above B5, the two octaves a phone keyboard shows
    // (C E G, F A C, G B D F). Any order and any octave of the notes is accepted.
    const roots = defs.map(([up, type]) => rootFor((tonic.pc + up) % 12, type));
    const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    const target = mean(chordNotes(roots[0], 'major', 60, 0).midis);
    const voiced = defs.map(([, type], i) => {
      const cn = chordNotes(roots[i], type, 60, 0);
      let shift = 0;
      while (mean(cn.midis) + shift - target > 6) shift -= 12;
      while (target - (mean(cn.midis) + shift) > 6) shift += 12;
      while (cn.midis[0] + shift < 60) shift += 12;
      while (cn.midis[cn.midis.length - 1] + shift > 83) shift -= 12;
      return { midis: cn.midis.map((m) => m + shift), names: cn.names };
    });
    const line = voiced.map((v) => v.names.join(' ')).join(' → ');
    const chords = defs.map(([, type], i) => {
      const { midis: disp, names } = voiced[i];
      const root = roots[i];
      const hintLab = {}, lab = {};
      disp.forEach((m, j) => { hintLab[m] = names[j]; lab[pcOf(m)] = names[j]; });
      const name = chordTitle(root.n, type);
      return {
        ids: [...new Set(disp.map(pcOf))], exact: false, neutral: [], disp, hintLab, lab, keep: true, name, tones: names.join(' – '), short: root.n + (type === 'dom7' ? '7' : ''),
        hv: 'chord', hints: [line + ' · every chord from its root', 'Letters are on the white keys. Any octave, any order.', 'The keys of ' + name + ' are lit.'],
      };
    });
    return {
      key, kind, k: 'Play the progression', title: chords[0].name, sub: PROG_ROMAN + ' in ' + tonic.n,
      prog: chords.map((c) => c.short), steps: chords,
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
    const dir = up ? 'up' : 'down', side = up ? 'right' : 'left';
    const move = plural(semis, 'semitone') + ' ' + dir;
    // The first note is accepted in any octave: the task says "from G", not "from this G". The second note and the pair
    // are counted from the key that was actually pressed (derive runs when the step before is finished).
    const ctx = { root, target };
    const counts = (r0) => Array.from({ length: semis }, (_, i) => ({ m: up ? r0 + i + 1 : r0 - i - 1, n: i + 1 }));
    const second = (r0, t0) => ({
      ids: [t0], neutral: [r0], disp: [t0], root: r0, hintLab: { [r0]: octLab(r0, rn), [t0]: octLab(t0, tn) },
      say: 'You played ' + octLab(r0, rn) + ' · now ' + move,
      count: counts(r0), hv: 'count',
      hints: [intervalRule(semis, up, rn, tn), 'Count to the ' + side + ' from ' + octLab(r0, rn) + ', black keys too: ' + (semis <= 4 ? Array.from({ length: semis }, (_, i) => i + 1).join(', ') : '1, 2, 3 … ' + semis) + '.', 'Here is ' + octLab(t0, tn) + '.'],
    });
    const both = (r0, t0) => ({
      ids: [r0, t0], neutral: [], disp: [r0, t0], hintLab: { [r0]: octLab(r0, rn), [t0]: octLab(t0, tn) },
      say: 'Now both together: ' + octLab(r0, rn) + ' + ' + octLab(t0, tn), hv: 'pair',
      hints: Array(3).fill('Press ' + octLab(r0, rn) + ' and ' + octLab(t0, tn) + ' together.'),
    });
    // Three steps so the hand learns the distance: the first note, the second note, then both together.
    // The interval is named; the second line says what to do in semitones.
    return {
      key, kind, k: 'Play the interval', title: cap(INTERVALS[semis].name) + (up ? ' up' : ' down') + ' from ' + rn,
      sub: plural(semis, 'semitone'), answer: tn, semis, summary: cap(INTERVALS[semis].name) + ' = ' + plural(semis, 'semitone'), staff: [{ m: root, name: rn }, { m: target, name: tn }],
      steps: [
        { ids: [r.pc], exact: false, neutral: [], disp: [root], root, any: true, hintLab: { [root]: octLab(root, rn) }, say: 'Start on any ' + rn + ' · then ' + move + ' (count black keys too)', hv: 'land', hints: anyHints(r.pc, rn) },
        { exact: true, ...second(root, target), derive: (prev) => {
          // 0.50.3: the first note is accepted in any octave, but the second must be a real key (MIDI 21-108): when the
          // pressed key has no room, the pair moves to the octave of the task and the line says so.
          let r0 = prev[0], t0 = up ? r0 + semis : r0 - semis, moved = false;
          while (t0 > 108 || t0 < 21) { r0 += t0 > 108 ? -12 : 12; t0 = up ? r0 + semis : r0 - semis; moved = true; }
          ctx.root = r0; ctx.target = t0;
          const st = second(r0, t0);
          if (moved) st.say = 'No key ' + move + ' from there · start on ' + octLab(r0, rn) + ' · then ' + move;
          return st;
        } },
        { exact: true, keep: true, ...both(root, target), derive: () => both(ctx.root, ctx.target) },
      ],
    };
  }

  const at = key.indexOf('@'), oct = at >= 0 ? +key.slice(at + 1) : null;
  const [, type, rootName, invS] = (at >= 0 ? key.slice(0, at) : key).split(':');
  const root = parseName(rootName);
  const inv = +(invS || 0);
  let { midis, names } = chordNotes(root, type, 60, inv);
  const title = chordTitle(root.n, type);
  const hintLab = {};
  if (oct !== null) { // an exact rep: the lowest key sits in octave `oct`, every key must be that one
    const shift = midis[0] - (12 * (oct + 1) + pcOf(midis[0]));
    midis = midis.map((m) => m - shift);
    midis.forEach((m, i) => (hintLab[m] = names[i] + octaveOf(m)));
    const full = midis.map((m, i) => names[i] + octaveOf(m));
    return {
      key: 'chord:' + type + ':' + rootName, rep: key, kind, k: 'Play the chord',
      title: title + (inv ? '/' + names[0] : ''),
      // the tones are the answer: the screen shows them only after a hint, a skip or the answer itself
      sub: 'from ' + full[0], band: oct, tones: full.join(' – '),
      steps: [{
        hv: 'chord', hints: [full.join(' – ') + ': press them all together, in exactly these octaves.', 'Letters are on the white keys. Octave ' + oct + ' starts at the key labelled C' + oct + '. ' + names[0] + ' is the lowest.', 'The keys of ' + title + ' are lit.'],
        ids: midis, exact: true, neutral: [], disp: midis, hintLab, name: title,
        lab: Object.fromEntries(midis.map((m, i) => [pcOf(m), names[i]])),
      }],
    };
  }
  // Any chord shape spans less than an octave: put the lowest note in C4..B4 and the rest stays inside RANGE.
  const shift = Math.floor((midis[0] - RANGE[0]) / 12) * 12;
  midis = midis.map((m) => m - shift);
  midis.forEach((m, i) => (hintLab[m] = names[i]));
  return {
    key, kind, k: 'Play the chord',
    title: title + (inv ? '/' + names[0] : ''),
    // the tones are the answer: the screen shows them only after a hint, a skip or the answer itself
    sub: inv ? names[0] + ' lowest' : 'any octave, any order', tones: names.join(' – '),
    steps: [{
      hv: 'chord', hints: [names.join(' – ') + ': press them all together, any octave.', 'Letters are on the white keys. Any octave, any order.', 'The keys of ' + title + ' are lit.' + (inv ? ' ' + names[0] + ' is the lowest.' : '')],
      ids: [...new Set(midis.map(pcOf))], exact: false, neutral: [], disp: midis, hintLab, name: title,
      lab: Object.fromEntries(midis.map((m, i) => [pcOf(m), names[i]])),
      ...(inv ? { bass: pcOf(midis[0]) } : {}),
    }],
  };
}
