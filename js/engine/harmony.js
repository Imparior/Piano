// Harmony drills (redesign stage 4, as in the approved Harmony mockup): Chords in six steps, Chord changes on the
// beat, Build a chord. Pure: no DOM, no clock (callers pass times). Root position only, lead-sheet names.
//
// State in data.harmony (absent until the first drill; store.js keeps unknown top-level fields):
//   ch[id]      = { now: 1..7 (step to do next; 7 = all six done), res: [6 x last result], bpm: tempo of step 5, t }
//                 res[i] = 'done' (teaching steps) | { first, n, med } (steps 3, 4) | { on, n, bpm } (step 5)
//   pairs[a-b]  = { bpm, p (time it became Practiced), t }      a-b as in H_PAIRS
//   chains[a>b>c>d] = { bpm, p, t, last: { on, n } }
//   dirs[a>b]   = [[ok 1|0, change ms, bpm], ...] the newest 16 changes of one direction (pairs and chains both feed it)
//   build       = { now: 1..6, res: [5 x { first, n, med }] }
// Attempts of the task steps are normal attempts in data.log (keys chord:<type>:<root>, note:<pc>, build:<what>);
// a finished round of changes adds { t, kind: 'drill', key: 'change:C>G' | 'change:C>F>G>C', bpm, n, ok, ms, errs, dep? }
// (skills.js reads them: a direction entry is the window of its last 8 changes, see dirWindow).

import { CHORDS, chordNames, chordTitle, detectChord, isWhite, parseName, pcOf, LETTERS, LETTER_PC, SHARP, FLAT } from './theory.js';
import { bars, sliceNotes } from './song.js';

// Teaching order: the basics C F G Am, then G7 Dm Em (open after the basics and the changes between them).
export const H_CHORDS = [
  { id: 'C', type: 'major', root: 'C' }, { id: 'F', type: 'major', root: 'F' }, { id: 'G', type: 'major', root: 'G' },
  { id: 'Am', type: 'minor', root: 'A' }, { id: 'G7', type: 'dom7', root: 'G' }, { id: 'Dm', type: 'minor', root: 'D' },
  { id: 'Em', type: 'minor', root: 'E' },
];
export const H_BASICS = ['C', 'F', 'G', 'Am'];
export const H_STEPS = ['Tones', 'Shape and fingers', 'By name', 'Mixed', 'To the metronome', 'In a piece'];
export const H_STEP_PASS = ['Each tone, then the chord', '4 placements per hand', '4 of 4 first try', '5 of 6 first try, each under 3 s', '7 of 8 on the beat at 60 bpm', 'A clean Learn run of the bars'];
// Pairs: both directions count apart. The basics always show; the later ones only once both chords are open.
export const H_PAIRS = [['C', 'F'], ['C', 'G'], ['F', 'G'], ['C', 'Am'], ['G', 'Am'], ['F', 'Am'], ['G7', 'C'], ['Dm', 'G'], ['Am', 'Dm'], ['Em', 'Am']];
export const H_CHAINS = [['C', 'F', 'G', 'C'], ['C', 'G', 'Am', 'F']];
export const H_BUILD = [
  { id: 'third', t: 'Third', what: 'Skip one white key: C (D) E', ex: [52, 55], exText: 'Third up from E: E and G' },
  { id: 'fifth', t: 'Fifth', what: 'Skip three white keys: C (D E F) G', ex: [50, 57], exText: 'Fifth up from D: D and A' },
  { id: 'octave', t: 'Octave', what: 'The same letter, eight white keys up', ex: [53, 65], exText: 'Octave up from F: F and F' },
  { id: 'thirds', t: 'Major or minor third', what: 'Major: 4 keys up, black keys count. Minor: 3 keys', ex: [50, 54], exText: 'Major third up from D: D and F♯' },
  { id: 'triad', t: 'Triad', what: 'Root, third, fifth from steps. Minor lowers the third', ex: [50, 53, 57], exText: 'Dm: D, F, A' },
];
// Thresholds (starting values from the mockup; tune on real data).
export const H_RULES = {
  byName: { need: 4 }, // step 3: 4 of 4 first try
  mixed: { n: 6, need: 5, each: 3000 }, // step 4: 5 of 6 first try, each of them under 3 s
  beat: { start: 40, step: 5, goal: 60, n: 8, need: 7, tolMs: 80, tolShare: 0.15, early: 0.6 }, // changes and step 5
  build: { n: 12, need: 10 }, // Build a chord: 10 of 12 first try opens the next step
  window: 8, // a direction is judged on its last 8 changes
};
const FING = { l3: [5, 3, 1], r3: [1, 3, 5], l4: [5, 3, 2, 1], r4: [1, 2, 3, 5] };

// ---------- chords ----------
export const hChordDef = (id) => H_CHORDS.find((c) => c.id === id) || null;
export const hChordKey = (id) => { const c = hChordDef(id); return c ? 'chord:' + c.type + ':' + c.root : null; };
// Root position with the root in octave `oct` (3 = left hand, C3 = 48). { midis, names }
export function hNotes(id, oct = 3) {
  const c = hChordDef(id), root = parseName(c.root), names = chordNames(root, c.type);
  const base = 12 * (oct + 1) + root.pc;
  return { midis: CHORDS[c.type].map(([, s]) => base + s), names };
}
export const hPcs = (id) => hNotes(id).midis.map(pcOf);
export const hTones = (id) => hNotes(id).names.join(' ');
const nameIn = (id) => { const { midis, names } = hNotes(id); return Object.fromEntries(midis.map((m, i) => [pcOf(m), names[i]])); };
// Key names in the spelling of the chord asked for (F A C♯ next to F, E♭ next to Cm); other keys sharp, or flat in a flat chord.
function spellKeys(id, keys, oct = false) {
  const lab = id ? nameIn(id) : {}, flat = Object.values(lab).some((n) => n.includes('♭'));
  return [...keys].sort((a, b) => a - b).map((m) => (lab[pcOf(m)] || (flat ? FLAT : SHARP)[pcOf(m)]) + (oct ? Math.floor(m / 12) - 1 : ''));
}
const nid = (m, n) => (n || SHARP[pcOf(m)]) + (Math.floor(m / 12) - 1);

// ---------- state ----------
export function hState(data) {
  const h = data.harmony && typeof data.harmony === 'object' ? data.harmony : (data.harmony = {});
  for (const k of ['ch', 'pairs', 'chains', 'dirs']) if (!h[k] || typeof h[k] !== 'object') h[k] = {};
  if (!h.build || typeof h.build !== 'object') h.build = { now: 1, res: [] };
  return h;
}
export const hChordNow = (h, id) => (h.ch[id] && h.ch[id].now) || 1;
export const pairKey = (a, b) => a + '-' + b;
const findPair = (a, b) => H_PAIRS.find(([x, y]) => (x === a && y === b) || (x === b && y === a));
export const dirKey = (a, b) => a + '>' + b;

// The last `RULES.window` changes of a direction: { on, n, ms (median), bpm (slowest in the window) }.
export function dirWindow(h, a, b) {
  const w = (h.dirs[dirKey(a, b)] || []).slice(-H_RULES.window);
  const ms = w.filter((x) => x[0] && x[1] > 0).map((x) => x[1]);
  return { on: w.filter((x) => x[0]).length, n: w.length, ms: median(ms), bpm: w.length ? Math.min(...w.map((x) => x[2])) : 0 };
}
const winPracticed = (w) => w.n >= H_RULES.window && w.on >= H_RULES.beat.need && w.bpm >= H_RULES.beat.goal;
export const pairPracticed = (h, a, b) => winPracticed(dirWindow(h, a, b)) && winPracticed(dirWindow(h, b, a));

// Why a chord is locked (null = open). G7, Dm, Em come after C, F, G, Am and the changes between them.
export function chordLock(h, id) {
  if (H_BASICS.includes(id)) return null;
  const need = [];
  for (const b of H_BASICS) if (hChordNow(h, b) < 5) need.push(b + ' Practiced');
  for (const [a, b] of H_PAIRS) if (H_BASICS.includes(a) && H_BASICS.includes(b) && !pairPracticed(h, a, b)) need.push(a + ' ⇄ ' + b + ' at ' + H_RULES.beat.goal + ' bpm');
  return need.length ? { text: 'Comes after C, F, G, Am and the changes between them', need } : null;
}
export const chordState = (h, id, skills = {}) => {
  const now = hChordNow(h, id), sk = skills['ha.name.' + hChordKey(id).slice(6)];
  if (sk && sk.s === 'R' && now >= 5) return 'Retained';
  return now >= 5 ? 'Practiced' : now >= 2 ? 'Introduced' : 'New';
};
// Other chords for step 4: chords already at step 3 or later first, filled up with the basics; two or three of them.
export function mixMates(h, id) {
  const open = H_CHORDS.filter((c) => c.id !== id && !chordLock(h, c.id) && hChordNow(h, c.id) >= 3).map((c) => c.id);
  const out = open.slice(0, 3);
  for (const b of H_BASICS) if (out.length < 2 && b !== id && !out.includes(b)) out.push(b);
  return out;
}

export function pairLock(h, a, b) {
  for (const c of [a, b]) if (chordLock(h, c)) return 'Opens when ' + c + ' is open';
  const low = [a, b].filter((c) => hChordNow(h, c) < 3);
  return low.length ? 'Opens when ' + low.join(' and ') + (low.length > 1 ? ' reach' : ' reaches') + ' step 3' : null;
}
export function chainLock(h, seq) {
  const low = [...new Set(seq)].filter((c) => chordLock(h, c) || hChordNow(h, c) < 3);
  return low.length ? 'Needs ' + low.join(' and ') + ' at step 3' : null;
}

// Everything the Practice screen shows, in one object. songs: pieces to look for a chord in; prog: song progress.
export function hModel(data, { songs = [], prog = null } = {}) {
  const h = hState(data), skills = data.skills || {};
  const chords = H_CHORDS.map((c) => {
    const lock = chordLock(h, c.id);
    const r = h.ch[c.id] || {};
    const piece = pieceFor(c.id, songs);
    return { id: c.id, minor: c.type === 'minor', seventh: c.type === 'dom7', now: hChordNow(h, c.id), state: chordState(h, c.id, skills), lock,
      res: r.res || [], bpm: r.bpm || H_RULES.beat.start, piece, pieceDone: !!(piece && pieceDone(prog, piece)), mates: mixMates(h, c.id), tones: hNotes(c.id).names };
  });
  const pairs = H_PAIRS.map(([a, b]) => {
    const lock = pairLock(h, a, b), extra = !H_BASICS.includes(a) || !H_BASICS.includes(b);
    if (lock && extra) return null; // a later pair shows once its chords are open
    const p = h.pairs[pairKey(a, b)] || {};
    return { a, b, key: pairKey(a, b), lock, bpm: p.bpm || H_RULES.beat.start, ab: dirWindow(h, a, b), ba: dirWindow(h, b, a),
      state: pairPracticed(h, a, b) ? 'Practiced' : p.t ? 'Introduced' : 'New' };
  }).filter(Boolean);
  const chains = H_CHAINS.map((seq) => {
    const k = seq.join('>'), c = h.chains[k] || {};
    return { seq, key: k, lock: chainLock(h, seq), bpm: c.bpm || H_RULES.beat.start, last: c.last || null, state: c.p ? 'Practiced' : c.t ? 'Introduced' : 'New',
      dirs: seq.slice(1).map((x, i) => ({ a: seq[i], b: x, ...dirWindow(h, seq[i], x) })) };
  });
  return { chords, pairs, chains, build: { now: h.build.now || 1, res: h.build.res || [] }, rules: H_RULES };
}

// ---------- step 6: a piece whose left hand plays the chord ----------
const EPS = 1e-6;
export function pieceFor(id, songs = []) {
  const c = hChordDef(id);
  for (const s of songs) {
    if (!s || s.warm || s.drill || !Array.isArray(s.notes)) continue;
    const bs = bars(s);
    const phrases = s.phrases && s.phrases.length ? s.phrases : [{ from: 0, to: bs.length }];
    for (let pi = 0; pi < phrases.length; pi++) {
      const p = phrases[pi], L = sliceNotes(s, p.from, p.to, 'L', bs);
      const on = [...new Set(L.map((x) => Math.round(x.t * 48)))].map((t) => L.filter((x) => Math.abs(x.t * 48 - t) < 0.5));
      if (on.some((g) => { if (g.length < 3) return false; const d = detectChord(g.map((x) => x.m)); return d && d.type === c.type && pcOf(parseName(d.root).pc) === parseName(c.root).pc && d.inversion === 0; }))
        return { song: s.id, title: s.title, ph: pi, from: p.from, to: p.to };
    }
  }
  return null;
}
// Step 6 passes with a clean Learn (Notes) run of every bar of that phrase, left hand or both hands.
export function pieceDone(prog, piece) {
  const sg = prog && prog.songs && prog.songs[piece.song];
  if (!sg || !sg.bars) return false;
  for (let b = piece.from; b < piece.to; b++) {
    const bar = sg.bars[b] || {}, ok = ['L', 'B'].some((hd) => bar[hd] && bar[hd].n && bar[hd].n.clean > 0);
    if (!ok) return false;
  }
  return true;
}

// ---------- task lists (keys the trainer turns into tasks with makeTask) ----------
const shuffle = (a, rnd) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
// A list where no item follows itself (by `same`), from a shuffled pool.
function spread(items, rnd, same = (x, y) => x === y) {
  for (let tries = 0; tries < 50; tries++) {
    const a = shuffle([...items], rnd);
    if (a.every((x, i) => !i || !same(a[i - 1], x))) return a;
  }
  const out = [], pool = [...items];
  while (pool.length) { const i = pool.findIndex((x) => !out.length || !same(out[out.length - 1], x)); out.push(pool.splice(i < 0 ? 0 : i, 1)[0]); }
  return out;
}

// Chord step 1..4 -> { keys, teach }
export function stepTasks(h, id, step, rnd = Math.random) {
  if (step === 1) return { keys: ['htone:' + id], teach: true };
  if (step === 2) return { keys: [0, 1, 2, 3].map((i) => 'hshape:' + id + '@' + i), teach: true };
  if (step === 3) {
    const pcs = hPcs(id), whites = LETTER_PC.filter((p) => p !== pcs[0]);
    const notes = shuffle([...whites], rnd).slice(0, 2);
    return { keys: ['note:' + notes[0], 'hchord:' + id, 'note:' + notes[1], 'hchord:' + id], teach: false };
  }
  const mates = mixMates(h, id), list = [id, id];
  for (let i = 0; list.length < H_RULES.mixed.n; i++) list.push(mates[i % mates.length]);
  return { keys: spread(list, rnd).map((c) => 'hchord:' + c), teach: false };
}

// Build a chord step 1..5 -> 12 keys build:<what>@<root midi | chord id>; never the same root twice in a row.
const BUILD_TRIADS = ['C', 'Dm', 'Em', 'F', 'G', 'Am', 'D', 'A', 'E'];
export function buildTasks(step, rnd = Math.random, n = H_RULES.build.n) {
  const id = H_BUILD[step - 1].id, whites = [];
  for (let m = 48; m <= 71; m++) if (isWhite(m)) whites.push(m);
  let pool;
  if (id === 'third') pool = whites.filter((m) => m <= 67).map((m) => 'build:third@' + m);
  else if (id === 'fifth') pool = whites.filter((m) => pcOf(m) !== 11 && m <= 64).map((m) => 'build:fifth@' + m);
  else if (id === 'octave') pool = whites.filter((m) => m <= 59).map((m) => 'build:octave@' + m);
  else if (id === 'thirds') pool = whites.filter((m) => m <= 67).flatMap((m) => ['build:third-major@' + m, 'build:third-minor@' + m]);
  else pool = BUILD_TRIADS.map((c) => 'build:triad@' + c);
  const out = [];
  while (out.length < n) out.push(...shuffle([...pool], rnd));
  const rootOf = (k) => k.split('@')[1];
  return spread(out.slice(0, n), rnd, (a, b) => rootOf(a) === rootOf(b));
}

// ---------- tasks ----------
const LETTER_OF = (m) => LETTER_PC.indexOf(pcOf(m)); // white keys only
const whiteUp = (m, steps) => { let k = m, s = 0; while (s < steps) { k++; if (isWhite(k)) s++; } return k; };
const intervalWord = (semis) => ['a unison', 'a semitone', 'a second', 'a minor third', 'a major third', 'a fourth', 'a tritone', 'a fifth', 'a minor sixth', 'a major sixth', 'a minor seventh', 'a major seventh', 'an octave'][semis] || 'more than an octave';
const H2 = (rule) => [rule + ' This one won\'t count.', '', 'The keys are lit. This one won\'t count.'];

// Task for a harmony key, in the shape the matcher and the trainer screen use. null for other keys.
export function hTask(key) {
  const at = key.indexOf('@'), head = at < 0 ? key : key.slice(0, at), arg = at < 0 ? '' : key.slice(at + 1);
  if (head.startsWith('htone:')) {
    const id = head.slice(6), { midis, names } = hNotes(id), c = hChordDef(id), lab = Object.fromEntries(midis.map((m, i) => [m, names[i]]));
    const role = ['root', c.type === 'minor' ? 'minor 3rd' : 'third', 'fifth', 'seventh'];
    const steps = midis.map((m, i) => ({ ids: [m], exact: true, neutral: [], disp: [m], hintLab: lab, hv: 'tone', say: 'Play ' + nid(m, names[i]) + ' · ' + role[i], hints: H2(''), wrongOf: role[i] }));
    steps.push({ ids: midis, exact: true, neutral: [], disp: midis, hintLab: lab, hv: 'chord', name: id, say: 'Now ' + names.join(' ') + ' together', hints: H2('') });
    return { key: hChordKey(id), rep: key, kind: 'chord', h: 'tone', teach: true, show: true, hand: 'l', k: 'Tones of the chord', title: id, chord: id,
      sub: names.map((n, i) => role[i] + ' ' + n).join(' · '), chips: [...names, midis.length === 4 ? 'All four' : 'All three'], tones: names.join(' – '),
      rule: names.join(' ') + ': root, skip one, skip one.', steps };
  }
  if (head.startsWith('hshape:')) {
    const id = head.slice(7), i = +arg, { midis, names } = hNotes(id), four = midis.length === 4;
    const left = i < 2, shift = [0, -12, 12, 24][i] || 0, ms = midis.map((m) => m + shift);
    const fing = left ? (four ? FING.l4 : FING.l3) : four ? FING.r4 : FING.r3;
    const lab = Object.fromEntries(ms.map((m, j) => [m, names[j]]));
    return { key: hChordKey(id), rep: key, kind: 'chord', h: 'shape', teach: true, show: true, hand: left ? 'l' : 'r', k: 'Place the hand', title: id, chord: id, rep4: i,
      sub: (left ? 'Left hand · ' : 'Right hand · ') + fing.join(' ') + ' · fingers are a guide: the piano can\'t see them', fingers: Object.fromEntries(ms.map((m, j) => [m, fing[j]])),
      tones: names.join(' – '), rule: 'Lift the hand and place it again, all ' + (four ? 'four' : 'three') + ' fingers at once.',
      steps: [{ ids: ms, exact: true, neutral: [], disp: ms, hintLab: lab, hv: 'chord', name: id, hints: H2('') }] };
  }
  if (head.startsWith('hchord:')) {
    const id = head.slice(7), { midis, names } = hNotes(id), lab = Object.fromEntries(midis.map((m, j) => [m, names[j]]));
    const rule = names.join(' ') + ': root, skip one, skip one.';
    return { key: hChordKey(id), rep: key, kind: 'chord', h: 'chord', teach: false, show: false, hand: null, k: 'Play the chord', title: id, chord: id,
      sub: 'any octave · keys hidden', tones: names.join(' – '), rule,
      steps: [{ ids: midis.map(pcOf), exact: false, neutral: [], disp: midis, hintLab: lab, lab: nameIn(id), bass: pcOf(midis[0]), hv: 'chord', name: id, hints: H2(rule) }] };
  }
  if (head.startsWith('build:')) {
    const what = head.slice(6);
    if (what === 'triad') {
      const id = BUILD_TRIADS.includes(arg) ? arg : 'C', p = parseName(id.replace('m', '')), type = id.endsWith('m') ? 'minor' : 'major';
      const names = chordNames(p, type), root = 48 + p.pc, ms = CHORDS[type].map(([, s]) => root + s);
      const minor = type === 'minor', lab = Object.fromEntries(ms.map((m, j) => [m, names[j]]));
      const rule = id + ': ' + names.join(' ') + '. ' + (minor ? 'Minor: the middle key is 3 keys above the root.' : 'Major: the middle key is 4 keys above the root.');
      return { key: 'build:triad', rep: key, kind: 'build', h: 'build', what, k: 'Build the triad', title: id, root, sub: 'from ' + nid(root, names[0]) + ' · root, ' + (minor ? 'minor third' : 'major third') + ', fifth', how: 'Play three keys together: ' + nid(root, names[0]) + ', the ' + (minor ? 'minor' : 'major') + ' third and the fifth above it',
        tones: names.join(' – '), rule, steps: [{ ids: ms, exact: true, neutral: [], disp: ms, hintLab: lab, hv: 'chord', name: id, hints: H2(rule) }] };
    }
    const r = +arg, rn = SHARP[pcOf(r)];
    let t, title, rule, kk = 'build:' + what;
    if (what === 'third') { t = whiteUp(r, 2); title = 'Third up'; rule = 'A third skips one white key: ' + rn + ' (' + SHARP[pcOf(whiteUp(r, 1))] + ') ' + SHARP[pcOf(t)] + '.'; }
    else if (what === 'fifth') { t = whiteUp(r, 4); title = 'Fifth up'; rule = 'A fifth skips three white keys: ' + rn + ' (' + [1, 2, 3].map((s) => SHARP[pcOf(whiteUp(r, s))]).join(' ') + ') ' + SHARP[pcOf(t)] + '. Thumb and little finger.'; }
    else if (what === 'octave') { t = r + 12; title = 'Octave up'; rule = 'The same letter, eight white keys up.'; }
    else { const maj = what === 'third-major'; t = r + (maj ? 4 : 3); title = (maj ? 'Major' : 'Minor') + ' third'; rule = title + ': ' + (maj ? 4 : 3) + ' keys up from ' + rn + ', black keys count. ' + rn + ' – ' + spellThird(r, maj) + '.'; }
    const tn = what.startsWith('third-') ? spellThird(r, what === 'third-major') : SHARP[pcOf(t)];
    const lab = { [r]: rn, [t]: tn };
    return { key: kk, rep: key, kind: 'build', h: 'build', what, k: 'Build', title, root: r, sub: (what.startsWith('third-') ? 'up from ' : 'from ') + nid(r), how: 'Play two keys together: ' + nid(r) + ' and the ' + (what === 'octave' ? 'same letter an octave' : title.replace(/ up$/, '').toLowerCase()) + ' up from it', tones: rn + ' – ' + tn, rule,
      steps: [{ ids: [r, t], exact: true, neutral: [], disp: [r, t], hintLab: lab, hv: 'chord', name: title, hints: H2(rule) }] };
  }
  return null;
}
// The letter of a third above a white key: D -> F♯ (major), F (minor).
function spellThird(r, major) {
  const l = LETTERS[(LETTER_OF(r) + 2) % 7], pc = pcOf(r + (major ? 4 : 3)), base = LETTER_PC[LETTERS.indexOf(l)];
  const d = ((pc - base + 18) % 12) - 6;
  return l + (d === 1 ? '♯' : d === -1 ? '♭' : d === 2 ? '𝄪' : d === -2 ? '𝄫' : '');
}

// What to say after a wrong answer. keys = the keys down when it was judged (sorted or not).
export function hWrongText(task, keys, stepIndex = 0, reason = 'note') {
  const ks = [...new Set(keys)].sort((a, b) => a - b);
  if (task.h === 'tone' && stepIndex < task.steps.length - 1) {
    const st = task.steps[stepIndex], want = st.ids[0], m = ks.find((k) => k !== want) ?? ks[0];
    return 'You played ' + nid(m) + ' · the ' + st.wrongOf + ' is ' + nid(want, st.hintLab[want]);
  }
  if (task.kind === 'build') {
    const r = task.root, other = ks.filter((k) => k !== r);
    if (task.what === 'triad' || other.length !== 1 || !ks.includes(r)) {
      const d = ks.length >= 3 ? detectChord(ks) : null;
      return 'You played ' + spellKeys(null, ks).join(' ') + (d && !d.inversion && ['major', 'minor', 'dom7'].includes(d.type) ? ': that is ' + chordTitle(d.root, d.type) : '') + '. ' + task.title + ' is ' + task.tones.replace(/ – /g, ' ');
    }
    const semis = other[0] - r, word = intervalWord(Math.abs(semis));
    const pair = SHARP[pcOf(r)] + ' – ' + SHARP[pcOf(other[0])];
    if (semis < 0) return 'You played ' + pair + ': that is below ' + SHARP[pcOf(r)] + '. Build up from it';
    if (task.what === 'third') return 'You played ' + pair + ': that is ' + word + '. A third skips one white key';
    if (task.what === 'fifth') return 'You played ' + pair + ': that is ' + word + '. A fifth skips three white keys';
    if (task.what === 'octave') return 'You played ' + nid(other[0]) + ' · the octave is ' + nid(r + 12);
    const maj = task.what === 'third-major';
    if (semis === 3 || semis === 4) return 'You played ' + pair + ': that is ' + (semis === 4 ? 'a major' : 'a minor') + ' third. ' + (maj ? 'Major is one key higher' : 'Minor is one key lower');
    return 'You played ' + pair + ': that is ' + word + '. ' + (maj ? 'Major' : 'Minor') + ' is ' + (maj ? 4 : 3) + ' keys up';
  }
  const id = task.chord, want = hNotes(id).names.join(' ');
  if (reason === 'bass') {
    const names = spellKeys(id, ks);
    return 'You played ' + names.join(' ') + ': that is ' + id + ' with ' + names[0] + ' at the bottom. For now the root goes at the bottom: ' + want;
  }
  const d = ks.length >= 3 ? detectChord(ks) : null, known = d && ['major', 'minor', 'dom7'].includes(d.type) && !d.inversion;
  const other = known && chordTitle(d.root, d.type) !== id ? chordTitle(d.root, d.type) : null;
  return 'You played ' + spellKeys(id, ks).join(' ') + (other ? ' · that is ' + other + '. ' : ' · ') + id + ' is ' + want;
}

// ---------- results of a task round ----------
// results: [{ ok (first try), ms, dep: [...], teach, again }]. Returns the summary and updates the state.
export function finishSteps(h, id, step, results, now = 0) {
  const r = (h.ch[id] = h.ch[id] || { now: 1, res: [] });
  r.res = r.res || [];
  // n = tasks of the round (a missed task that came back again is extra); only answers without help count as first try
  const tasks = results.filter((x) => !x.again), first = tasks.filter((x) => x.ok && !(x.dep && x.dep.length));
  const med = median(first.map((x) => x.ms));
  const teach = step <= 2;
  let pass;
  if (teach) pass = results.length > 0;
  else if (step === 3) pass = first.length >= H_RULES.byName.need && first.length === tasks.length;
  else pass = first.length >= H_RULES.mixed.need && first.filter((x) => x.ms < H_RULES.mixed.each).length >= H_RULES.mixed.need;
  r.res[step - 1] = teach ? 'done' : { first: first.length, n: tasks.length, med };
  r.t = now;
  const was = r.now || 1;
  if (pass && step === was) r.now = step + 1;
  return { kind: 'chord', id, step, n: tasks.length, first: first.length, med, teach, pass, practiced: pass && step === 4 && was === 4, dep: results.filter((x) => x.dep && x.dep.length && !x.teach) };
}
export function finishBuild(h, step, results, now = 0) {
  const tasks = results.filter((x) => !x.again), first = tasks.filter((x) => x.ok && !(x.dep && x.dep.length));
  const med = median(first.map((x) => x.ms));
  const pass = first.length >= H_RULES.build.need;
  h.build.res = h.build.res || [];
  h.build.res[step - 1] = { first: first.length, n: tasks.length, med };
  h.build.t = now;
  if (pass && step === (h.build.now || 1)) h.build.now = step + 1;
  return { kind: 'build', step, n: tasks.length, first: first.length, med, pass, dep: results.filter((x) => x.dep && x.dep.length) };
}

// ---------- chords on the beat (Changes and chord step 5) ----------
// D = { type: 'pair'|'chain'|'step5', seq: [ids], key, bpm, every, hand, title }
export function beatPlan(h, type, arg, { hand = 'l', every = 2 } = {}) {
  let seq, title, bpm, key;
  if (type === 'pair') {
    const [a, b] = arg, p = findPair(a, b) || [a, b];
    key = pairKey(p[0], p[1]); seq = []; for (let i = 0; i <= H_RULES.beat.n; i++) seq.push(i % 2 ? p[1] : p[0]);
    title = p[0] + ' ⇄ ' + p[1]; bpm = (h.pairs[key] && h.pairs[key].bpm) || H_RULES.beat.start;
  } else if (type === 'chain') {
    key = arg.join('>'); const loop = arg[arg.length - 1] === arg[0] ? arg.slice(0, -1) : arg;
    seq = []; for (let i = 0; i <= H_RULES.beat.n; i++) seq.push(loop[i % loop.length]);
    title = arg.join('–'); bpm = (h.chains[key] && h.chains[key].bpm) || H_RULES.beat.start;
  } else {
    key = arg; seq = Array(H_RULES.beat.n + 1).fill(arg); title = arg + ' · step 5 · To the metronome';
    bpm = (h.ch[arg] && h.ch[arg].bpm) || H_RULES.beat.start; every = 2;
  }
  return { type, key, seq, title, bpm, every, hand };
}
export const beatTol = (beatMs) => Math.max(H_RULES.beat.tolMs, H_RULES.beat.tolShare * beatMs);
// The window after the due beat in which a chord can still land; later = missed.
export const lateLimit = (beatMs, every) => Math.min(every / 2, 1) * beatMs;

// Is this the chord? keys = keys that count (held now). hand 'b' = the chord in two octaves.
//   'ok' | { wrong: 'chord' | 'bass' } | null (not complete yet)
export function landCheck(id, keys, hand = 'l') {
  const want = hPcs(id), ks = [...keys].sort((a, b) => a - b);
  if (!ks.length) return null;
  const pcs = ks.map(pcOf), foreign = pcs.some((p) => !want.includes(p));
  if (foreign) return ks.length >= want.length ? { wrong: 'chord' } : null;
  const cnt = (p) => pcs.filter((x) => x === p).length;
  if (!want.every((p) => cnt(p) >= (hand === 'b' ? 2 : 1))) return null;
  if (pcs[0] !== want[0]) return { wrong: 'bass' };
  return 'ok';
}
// Where a landing falls: 'ok' | 'early' | 'late' | null (far too early: not taken as this chord).
export function judgeOff(off, beatMs) {
  if (off < -H_RULES.beat.early * beatMs) return null;
  const tol = beatTol(beatMs);
  return Math.abs(off) <= tol ? 'ok' : off < 0 ? 'early' : 'late';
}

// After a round: marks[0] = start, marks[i] = { k: ok|early|late|wrong|miss, off, ms }. Updates the state, returns the
// summary and the log entries. hint: a Hint was shown (the round does not count). Partial rounds count nothing.
export function finishBeat(h, D, marks, { hint = false, now = 0 } = {}) {
  const ch = marks.slice(1).filter(Boolean), full = ch.length >= D.seq.length - 1;
  const on = ch.filter((m) => m.k === 'ok').length, ms = median(ch.filter((m) => m.ms > 0).map((m) => m.ms));
  const by = {};
  for (let i = 1; i < D.seq.length && i < marks.length; i++) {
    const m = marks[i]; if (!m) continue;
    const k = D.seq[i - 1] + ' → ' + D.seq[i];
    const b = (by[k] = by[k] || { a: D.seq[i - 1], b: D.seq[i], n: 0, on: 0, ms: [] });
    b.n++; if (m.k === 'ok') b.on++; if (m.ms > 0) b.ms.push(m.ms);
  }
  const counts = full && !hint, pass = counts && on >= H_RULES.beat.need, R = H_RULES.beat;
  // every change on the beat: straight to the goal tempo, not 5 bpm a round (2026-12-11: four rounds of the same C)
  const up = pass ? (on === ch.length ? Math.max(D.bpm, R.goal) : Math.min(R.goal, D.bpm + R.step)) : D.bpm;
  const out = { type: D.type, key: D.key, title: D.title, bpm: D.bpm, every: D.every, hand: D.hand, n: ch.length, on, ms, by, seq: D.seq, marks, full, hint, counts, pass, next: up, practiced: false, entries: [] };
  if (!full) return out;
  const dep = hint ? { dep: ['hint'] } : {}, errs = ch.filter((m) => m.k === 'wrong').length;
  if (D.type === 'step5') {
    const r = (h.ch[D.key] = h.ch[D.key] || { now: 1, res: [] }); r.res = r.res || [];
    if (counts) {
      r.res[4] = { on, n: ch.length, bpm: D.bpm };
      if (pass && D.bpm >= R.goal && (r.now || 1) === 5) { r.now = 6; out.done = true; }
      r.bpm = up;
    }
    r.t = now;
    out.entries.push({ t: now, kind: 'drill', key: 'land:' + hChordKey(D.key).slice(6), bpm: D.bpm, n: ch.length, ok: on, ms, errs, hand: D.hand, every: D.every, ...dep });
    return out;
  }
  // directions: every change of a counted round goes into its direction's window
  if (counts) for (let i = 1; i < D.seq.length; i++) {
    const m = marks[i], k = dirKey(D.seq[i - 1], D.seq[i]);
    (h.dirs[k] = h.dirs[k] || []).push([m && m.k === 'ok' ? 1 : 0, m && m.ms > 0 ? m.ms : 0, D.bpm]);
    h.dirs[k] = h.dirs[k].slice(-16);
  }
  const dirs = [...new Set(Object.values(by).map((b) => dirKey(b.a, b.b)))];
  for (const d of dirs) {
    const [a, b] = d.split('>');
    if (counts) { const w = dirWindow(h, a, b); out.entries.push({ t: now, kind: 'drill', key: 'change:' + d, bpm: w.bpm, n: w.n, ok: w.on, ms: w.ms, hand: D.hand, every: D.every, src: D.type }); }
    else { const x = Object.values(by).filter((y) => dirKey(y.a, y.b) === d); out.entries.push({ t: now, kind: 'drill', key: 'change:' + d, bpm: D.bpm, n: x.reduce((s, y) => s + y.n, 0), ok: x.reduce((s, y) => s + y.on, 0), hand: D.hand, every: D.every, src: D.type, ...dep }); }
  }
  if (D.type === 'pair') {
    const p = (h.pairs[D.key] = h.pairs[D.key] || {}), [a, b] = D.key.split('-');
    const was = !!p.p;
    if (counts) p.bpm = up;
    p.t = now;
    if (!was && pairPracticed(h, a, b)) { p.p = now; out.practiced = true; }
    out.windows = { ab: dirWindow(h, a, b), ba: dirWindow(h, b, a) };
  } else {
    const c = (h.chains[D.key] = h.chains[D.key] || {});
    if (counts) { c.bpm = up; c.last = { on, n: ch.length }; if (pass && D.bpm >= R.goal && !c.p) { c.p = now; out.practiced = true; } }
    c.t = now;
    out.entries.unshift({ t: now, kind: 'drill', key: 'change:' + D.key, bpm: D.bpm, n: ch.length, ok: on, ms, errs, hand: D.hand, every: D.every, ...dep });
  }
  return out;
}

function median(a) {
  if (!a.length) return 0;
  const b = [...a].sort((x, y) => x - y), m = b.length >> 1;
  return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
}
