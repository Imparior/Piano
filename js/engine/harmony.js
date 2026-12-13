// Harmony drills (redesign stage 4, as in the approved Harmony mockup): Chords in six steps, Chord changes on the
// beat, Build a chord. Pure: no DOM, no clock (callers pass times). Root position only, lead-sheet names.
//
// State in data.harmony (absent until the first drill; store.js keeps unknown top-level fields):
//   ch[id]      = { now: 1..7 (step to do next; 7 = all six done), res: [6 x last result], bpm: tempo of step 5, t }
//                 res[i] = 'done' (teaching steps) | { first, n, med } (steps 3, 4) | { on, n, bpm } (step 5)
//   pairs[a-b]  = { bpm, p (time it became Practiced; Practiced stays, see pairPracticed), t }      a-b as in H_PAIRS
//   chains[a>b>c>d] = { bpm, p, t, last: { on, n } }
//   dirs[a>b]   = [[ok 1|0, change ms, bpm], ...] the newest 16 changes of one direction (pair rounds, and chain rounds
//                 that are not slower than what the direction already holds)
//   build       = { now: 1..6, res: [5 x { first, n, med, miss: [rep keys missed, they open the next round] }] }
// Attempts of the task steps are normal attempts in data.log (keys chord:<type>:<root>, note:<pc>, build:<what>);
// a finished round of changes adds { t, kind: 'drill', key: 'change:C>G' | 'change:C>F>G>C', bpm, n, ok, ms, errs, dep? }
// (skills.js reads them: a direction entry is the window of its last 8 changes, see dirWindow).

import { CHORDS, chordNames, chordTitle, detectChord, intervalNote, isWhite, parseName, pcOf, LETTERS, LETTER_PC, SHARP, FLAT } from './theory.js';
import { bars, sliceNotes } from './song.js';

// Teaching order: the basics C F G Am, then G7 Dm Em (open after the basics and the changes between them).
export const H_CHORDS = [
  { id: 'C', type: 'major', root: 'C' }, { id: 'F', type: 'major', root: 'F' }, { id: 'G', type: 'major', root: 'G' },
  { id: 'Am', type: 'minor', root: 'A' }, { id: 'G7', type: 'dom7', root: 'G' }, { id: 'Dm', type: 'minor', root: 'D' },
  { id: 'Em', type: 'minor', root: 'E' },
];
export const H_BASICS = ['C', 'F', 'G', 'Am'];
export const H_STEPS = ['Tones', 'Shape and fingers', 'By name', 'Mixed', 'To the metronome', 'In a piece'];
export const H_STEP_PASS = ['Each tone, then the chord', '4 placements, 2 per hand', 'Every chord first try', '5 of 6 first try, each under 3 s', '7 of 8 on the beat at 60 bpm', 'A clean Learn run of the bars'];
// Pairs: both directions count apart. The basics always show; the later ones only once both chords are open.
export const H_PAIRS = [['C', 'F'], ['C', 'G'], ['F', 'G'], ['C', 'Am'], ['G', 'Am'], ['F', 'Am'], ['G7', 'C'], ['Dm', 'G'], ['Am', 'Dm'], ['Em', 'Am']];
export const H_CHAINS = [['C', 'F', 'G', 'C'], ['C', 'G', 'Am', 'F']];
export const H_BUILD = [
  { id: 'third', t: 'Third', what: 'Skip one white key: C (D) E', ex: [52, 55], exText: 'Third up from E: E and G' },
  { id: 'fifth', t: 'Fifth', what: 'Skip three white keys: C (D E F) G', ex: [50, 57], exText: 'Fifth up from D: D and A' },
  { id: 'octave', t: 'Octave', what: 'The next key with the same letter: C (D E F G A B) C', ex: [53, 65], exText: 'Octave up from F: F and the next F' },
  { id: 'thirds', t: 'Major or minor third', what: 'Major: 4 keys up, black keys count. Minor: 3 keys', ex: [50, 54], exText: 'Major third up from D: D and F♯' },
  { id: 'triad', t: 'Triad', what: 'Root, third, fifth from steps. Minor lowers the third', ex: [50, 53, 57], exText: 'Dm: D, F, A' },
];
// Thresholds (starting values from the mockup; tune on real data).
export const H_RULES = {
  byName: { need: 4 }, // step 3: 4 tasks; every chord among them first try (the single notes do not decide)
  mixed: { n: 6, need: 5, each: 3000 }, // step 4: 5 of 6 first try, each of them under 3 s
  // changes and step 5. A passed round goes straight to the goal tempo; half or more off the beat = `down` bpm slower.
  // bounce: a second strike of the same chord this soon after a landing is not a new landing (step 5).
  beat: { start: 40, goal: 60, down: 10, n: 8, need: 7, tolMs: 80, tolShare: 0.15, early: 0.6, bounce: 400 },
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
// A black key outside the chord is spelled as the chord tone next to it, moved: G B♭ D F (the third lowered), C E♭ G,
// not G A♯ D F. A tone one key above wins (a lowered tone is the usual slip), then one below; else sharp, or flat in a
// flat chord.
function spellKeys(id, keys, oct = false) {
  const lab = id ? nameIn(id) : {}, flat = Object.values(lab).some((n) => n.includes('♭'));
  const near = (pc) => { const up = lab[(pc + 1) % 12], dn = lab[(pc + 11) % 12]; return up && up.length === 1 ? up + '♭' : dn && dn.length === 1 ? dn + '♯' : null; };
  return [...keys].sort((a, b) => a - b).map((m) => (lab[pcOf(m)] || (!isWhite(m) && near(pcOf(m))) || (flat ? FLAT : SHARP)[pcOf(m)]) + (oct ? Math.floor(m / 12) - 1 : ''));
}
const nid = (m, n) => (n || SHARP[pcOf(m)]) + (Math.floor(m / 12) - 1);
// Keys that make a known chord are spelled as that chord (C E♭ G is Cm; it read "C D♯ G · that is Cm").
function spellPlayed(id, ks, d) {
  if (!d || d.inversion) return spellKeys(id, ks);
  const names = chordNames(parseName(d.root), d.type), lab = {};
  CHORDS[d.type].forEach(([, s], j) => { lab[pcOf(parseName(d.root).pc + s)] = names[j]; });
  return [...ks].sort((a, b) => a - b).map((m) => lab[pcOf(m)] || SHARP[pcOf(m)]);
}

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

// The last `RULES.window` changes of a direction: { on, n, ms (median), bpm (slowest in the window), fast (how many
// of them were played at the goal tempo) }.
export function dirWindow(h, a, b) {
  const w = (h.dirs[dirKey(a, b)] || []).slice(-H_RULES.window);
  const ms = w.filter((x) => x[0] && x[1] > 0).map((x) => x[1]);
  return { on: w.filter((x) => x[0]).length, n: w.length, ms: median(ms), bpm: w.length ? Math.min(...w.map((x) => x[2])) : 0, fast: w.filter((x) => x[2] >= H_RULES.beat.goal).length };
}
const winPracticed = (w) => w.n >= H_RULES.window && w.on >= H_RULES.beat.need && w.bpm >= H_RULES.beat.goal;
const winsPracticed = (h, a, b) => winPracticed(dirWindow(h, a, b)) && winPracticed(dirWindow(h, b, a));
// Practiced stays: once a pair got there (pairs[key].p holds the time), a slower or a bad round later does not take it
// back, and G7 / Dm / Em do not lock again (2026-12-11: one chain round at 40 bpm un-practiced three pairs).
export function pairPracticed(h, a, b) {
  const p = findPair(a, b), st = p && h.pairs[pairKey(p[0], p[1])];
  return !!(st && st.p) || winsPracticed(h, a, b);
}
// The tempo of the next round. A new pair or chain starts at 40 bpm, at the goal once any pair is Practiced (the learner
// has shown the speed); step 5 is one chord, so it starts at the goal and only goes down after a bad round.
const anyPracticed = (h) => Object.values(h.pairs).some((p) => p && p.p);
export const pairBpm = (h, key) => (h.pairs[key] && h.pairs[key].bpm) || (anyPracticed(h) ? H_RULES.beat.goal : H_RULES.beat.start);
export const chainBpm = (h, key) => (h.chains[key] && h.chains[key].bpm) || (anyPracticed(h) ? H_RULES.beat.goal : H_RULES.beat.start);
export const step5Bpm = (h, id) => (h.ch[id] && h.ch[id].bpm) || H_RULES.beat.goal;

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
// Other chords for step 4: only chords the learner already plays from memory (step 3 or later), at most three. None
// yet = the mix is made with single notes (stepTasks). Never a chord that was not taught (2026-12-11: C's first mixed
// round asked for F and G with the keys hidden while both were still at step 1).
export function mixMates(h, id) {
  return H_CHORDS.filter((c) => c.id !== id && !chordLock(h, c.id) && hChordNow(h, c.id) >= 3).map((c) => c.id).slice(0, 3);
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
    const piece = pieceFor(c.id, songs, (x) => !chordLock(h, x) && hChordNow(h, x) >= 3);
    return { id: c.id, minor: c.type === 'minor', seventh: c.type === 'dom7', now: hChordNow(h, c.id), state: chordState(h, c.id, skills), lock,
      res: r.res || [], bpm: step5Bpm(h, c.id), piece, pieceDone: !!(piece && pieceDone(prog, piece)), mates: mixMates(h, c.id), tones: hNotes(c.id).names };
  });
  const pairs = H_PAIRS.map(([a, b]) => {
    const lock = pairLock(h, a, b), extra = !H_BASICS.includes(a) || !H_BASICS.includes(b);
    if (lock && extra) return null; // a later pair shows once its chords are open
    const p = h.pairs[pairKey(a, b)] || {};
    return { a, b, key: pairKey(a, b), lock, bpm: pairBpm(h, pairKey(a, b)), ab: dirWindow(h, a, b), ba: dirWindow(h, b, a),
      state: pairPracticed(h, a, b) ? 'Practiced' : p.t || dirWindow(h, a, b).n || dirWindow(h, b, a).n ? 'Introduced' : 'New' };
  }).filter(Boolean);
  const chains = H_CHAINS.map((seq) => {
    const k = seq.join('>'), c = h.chains[k] || {};
    return { seq, key: k, lock: chainLock(h, seq), bpm: chainBpm(h, k), last: c.last || null, state: c.p ? 'Practiced' : c.t ? 'Introduced' : 'New',
      dirs: seq.slice(1).map((x, i) => ({ a: seq[i], b: x, ...dirWindow(h, seq[i], x) })) };
  });
  return { chords, pairs, chains, build: { now: h.build.now || 1, res: h.build.res || [] }, rules: H_RULES };
}

// ---------- step 6: a piece whose left hand plays the chord ----------
const EPS = 1e-6;
// known(otherId): is that chord taught (step 3 or later)? The bars of step 6 also hold other chords (Ode to Joy bars 1-4
// have G next to C): a phrase is taken only when every other chord in it is known, so "C in a piece" never asks for an
// untaught G (2026-12-11). No such phrase yet: the first phrase with the chord comes back with `need` (what is missing).
const hIdOf = (d) => { const pc = pcOf(parseName(d.root).pc), c = H_CHORDS.find((x) => x.type === d.type && pcOf(parseName(x.root).pc) === pc); return c ? c.id : chordTitle(d.root, d.type); };
export function pieceFor(id, songs = [], known = () => true) {
  const c = hChordDef(id);
  let first = null;
  for (const s of songs) {
    if (!s || s.warm || s.drill || !Array.isArray(s.notes)) continue;
    const bs = bars(s);
    const phrases = s.phrases && s.phrases.length ? s.phrases : [{ from: 0, to: bs.length }];
    for (let pi = 0; pi < phrases.length; pi++) {
      const p = phrases[pi], L = sliceNotes(s, p.from, p.to, 'L', bs);
      const on = [...new Set(L.map((x) => Math.round(x.t * 48)))].map((t) => L.filter((x) => Math.abs(x.t * 48 - t) < 0.5));
      const ds = on.filter((g) => g.length >= 3).map((g) => detectChord(g.map((x) => x.m))).filter(Boolean);
      if (!ds.some((d) => d.type === c.type && pcOf(parseName(d.root).pc) === parseName(c.root).pc && d.inversion === 0)) continue;
      const need = [...new Set(ds.map(hIdOf))].filter((x) => x !== id && !(hChordDef(x) && known(x)));
      const hit = { song: s.id, title: s.title, ph: pi, from: p.from, to: p.to };
      if (!need.length) return hit;
      if (!first) first = { ...hit, need };
    }
  }
  return first;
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
  // Steps 3 and 4 never mix in single notes (Viktor 2026-12-13: "только с и ф на репите и иногда воткнуты просто
  // ноты"). Between the asked chord come the other chords he plays by name (each once), then three keys built from a
  // root (build:triad, the basics G Am F C first): every task is a chord, and no chord comes more than twice.
  const mates = mixMates(h, id), list = ['hchord:' + id, 'hchord:' + id];
  // step 4 with two or more other chords: those only, in turn (6 chords by name, 5 of 6 decide)
  const fill = step === 4 && mates.length >= 2 ? [...mates, ...mates].map((c) => 'hchord:' + c) : [...mates.map((c) => 'hchord:' + c), ...mixBuilds(id, mates, rnd)];
  const n = step === 3 ? 4 : H_RULES.mixed.n;
  for (let i = 0; list.length < n && i < fill.length; i++) list.push(fill[i]);
  return { keys: spread(list, rnd), teach: false };
}

// Fillers of a chord round: white triads to build from their root, not the round's chord nor a mate; the basics first.
function mixBuilds(id, mates, rnd) {
  const left = WHITE_TRIADS.filter((c) => c !== id && !mates.includes(c));
  const basic = left.filter((c) => ['C', 'F', 'G', 'Am'].includes(c)), more = left.filter((c) => !basic.includes(c));
  return [...shuffle(basic, rnd), ...shuffle(more, rnd)].map((c) => 'build:triad@' + c);
}
// Build a chord step 1..5 -> 12 keys build:<what>@<root midi | chord id>; never the same root twice in a row.
//   first: keys missed in the round before (build.res[step - 1].miss): they open this round, as the summary promises
//   white: triads on white keys only (C Dm Em F G Am), for a learner who has not passed "Major or minor third" yet
//          (a session can run the triad step early; D, A and E need a black key)
const BUILD_TRIADS = ['C', 'Dm', 'Em', 'F', 'G', 'Am', 'D', 'A', 'E'];
const WHITE_TRIADS = BUILD_TRIADS.slice(0, 6);
export function buildTasks(step, rnd = Math.random, n = H_RULES.build.n, { first = [], white = false } = {}) {
  const id = H_BUILD[step - 1].id, whites = [];
  for (let m = 48; m <= 71; m++) if (isWhite(m)) whites.push(m);
  let pool;
  if (id === 'third') pool = whites.filter((m) => m <= 67).map((m) => 'build:third@' + m);
  else if (id === 'fifth') pool = whites.filter((m) => pcOf(m) !== 11 && m <= 64).map((m) => 'build:fifth@' + m);
  else if (id === 'octave') pool = whites.filter((m) => m <= 59).map((m) => 'build:octave@' + m);
  else if (id === 'thirds') pool = whites.filter((m) => m <= 67).flatMap((m) => ['build:third-major@' + m, 'build:third-minor@' + m]);
  else pool = (white ? WHITE_TRIADS : BUILD_TRIADS).map((c) => 'build:triad@' + c);
  const rootOf = (k) => k.split('@')[1], same = (a, b) => rootOf(a) === rootOf(b);
  const head = spread([...new Set(first)].filter((k) => pool.includes(k)).slice(0, Math.min(6, n)), rnd, same);
  const rest = [], other = pool.filter((k) => !head.includes(k));
  while (head.length + rest.length < n) rest.push(...shuffle([...(other.length >= 3 ? other : pool)], rnd));
  let tail = spread(rest.slice(0, n - head.length), rnd, same);
  for (let i = 0; i < 30 && head.length && tail.length && same(head[head.length - 1], tail[0]); i++) tail = spread(tail, rnd, same);
  return [...head, ...tail];
}

// ---------- tasks ----------
const LETTER_OF = (m) => LETTER_PC.indexOf(pcOf(m)); // white keys only
const whiteUp = (m, steps) => { let k = m, s = 0; while (s < steps) { k++; if (isWhite(k)) s++; } return k; };
const H2 = (rule) => [rule + ' This one won\'t count.', '', 'The keys are lit. This one won\'t count.'];

// Task for a harmony key, in the shape the matcher and the trainer screen use. null for other keys.
export function hTask(key) {
  const at = key.indexOf('@'), head = at < 0 ? key : key.slice(0, at), arg = at < 0 ? '' : key.slice(at + 1);
  if (head.startsWith('htone:')) {
    const id = head.slice(6), { midis, names } = hNotes(id), c = hChordDef(id), lab = Object.fromEntries(midis.map((m, i) => [m, names[i]]));
    const role = ['root', c.type === 'minor' ? 'minor 3rd' : 'third', 'fifth', 'seventh'];
    const steps = midis.map((m, i) => ({ ids: [m], exact: true, neutral: [], disp: [m], hintLab: lab, hv: 'tone', say: 'Play ' + nid(m, names[i]) + ' · ' + role[i], hints: H2(''), wrongOf: role[i] }));
    // the tones he kept down while adding the next one do not count for the chord: say so, or nothing seems to happen
    steps.push({ ids: midis, exact: true, neutral: [], disp: midis, hintLab: lab, hv: 'chord', name: id, say: 'Now lift, then ' + names.join(' ') + ' together', hints: H2('') });
    return { key: hChordKey(id), rep: key, kind: 'chord', h: 'tone', teach: true, show: true, hand: 'l', k: 'Tones of the chord', title: id, chord: id,
      sub: names.map((n, i) => role[i] + ' ' + n).join(' · '), chips: [...names, midis.length === 4 ? 'All four' : 'All three'], tones: names.join(' – '),
      rule: names.join(' ') + ': root, skip one, skip one.', steps };
  }
  if (head.startsWith('hshape:')) {
    const id = head.slice(7), i = +arg, { midis, names } = hNotes(id), four = midis.length === 4;
    const left = i < 2, shift = [0, -12, 12, 24][i] || 0, ms = midis.map((m) => m + shift);
    const fing = left ? (four ? FING.l4 : FING.l3) : four ? FING.r4 : FING.r3;
    // the root is named with its octave, on the key and in the line under the chord: the on-screen keyboard slides by
    // octaves, so the placements L1 and L2 looked the same and nothing said "one octave lower"
    const place = nid(ms[0], names[0]), lab = Object.fromEntries(ms.map((m, j) => [m, j ? names[j] : place]));
    return { key: hChordKey(id), rep: key, kind: 'chord', h: 'shape', teach: true, show: true, hand: left ? 'l' : 'r', k: 'Place the hand', title: id, chord: id, rep4: i,
      sub: 'from ' + place + (i === 1 ? ', one octave lower' : i === 3 ? ', one octave higher' : '') + ' · fingers ' + fing.join(' '), fingers: Object.fromEntries(ms.map((m, j) => [m, fing[j]])),
      how: 'All ' + (four ? 'four' : 'three') + ' keys at once. The fingers are a guide: the piano can\'t see them',
      tones: names.join(' – '), rule: 'Lift the hand and place it again, all ' + (four ? 'four' : 'three') + ' fingers at once.',
      steps: [{ ids: ms, exact: true, neutral: [], disp: ms, hintLab: lab, hv: 'chord', name: id, hints: H2('') }] };
  }
  if (head.startsWith('hchord:')) {
    const id = head.slice(7), { midis, names } = hNotes(id), lab = Object.fromEntries(midis.map((m, j) => [m, names[j]]));
    const rule = names.join(' ') + ': root, skip one, skip one.';
    return { key: hChordKey(id), rep: key, kind: 'chord', h: 'chord', teach: false, show: false, hand: null, k: 'Play the chord', title: id, chord: id,
      sub: (midis.length === 4 ? '4' : '3') + ' keys together · ' + names[0] + ' lowest · any octave', tones: names.join(' – '), rule,
      steps: [{ ids: midis.map(pcOf), exact: false, neutral: [], disp: midis, hintLab: lab, lab: nameIn(id), bass: pcOf(midis[0]), hv: 'chord', name: id, hints: H2(rule) }] };
  }
  if (head.startsWith('build:')) {
    const what = head.slice(6);
    if (what === 'triad') {
      const id = BUILD_TRIADS.includes(arg) ? arg : 'C', p = parseName(id.replace('m', '')), type = id.endsWith('m') ? 'minor' : 'major';
      const names = chordNames(p, type), root = 48 + p.pc, ms = CHORDS[type].map(([, s]) => root + s);
      const minor = type === 'minor', lab = Object.fromEntries(ms.map((m, j) => [m, names[j]]));
      const rule = id + ': ' + names.join(' ') + '. ' + (minor ? 'Minor: the middle key is 3 keys above the root.' : 'Major: the middle key is 4 keys above the root.');
      return { key: 'build:triad', rep: key, kind: 'build', h: 'build', what, k: 'Three keys together', title: id, root, sub: 'from ' + nid(root, names[0]) + ' · root, ' + (minor ? 'minor third' : 'major third') + ', fifth', how: 'Play three keys together: ' + nid(root, names[0]) + ', the ' + (minor ? 'minor' : 'major') + ' third and the fifth above it',
        gen: (minor ? 'Minor third: 3 keys up, black keys count.' : 'Major third: 4 keys up, black keys count.') + ' Fifth: skip three white keys from the root.',
        tones: names.join(' – '), rule, steps: [{ ids: ms, exact: true, neutral: [], disp: ms, hintLab: lab, hv: 'chord', name: id, hints: H2(rule) }] };
    }
    const r = +arg, rn = SHARP[pcOf(r)];
    let t, title, rule, gen, kk = 'build:' + what;
    const between = (a, b) => { const o = []; for (let k = a + 1; k < b; k++) if (isWhite(k)) o.push(SHARP[pcOf(k)]); return o.join(' '); };
    if (what === 'third') { t = whiteUp(r, 2); title = 'Third up'; gen = 'A third skips one white key.'; rule = 'A third skips one white key: ' + rn + ' (' + between(r, t) + ') ' + SHARP[pcOf(t)] + '.'; }
    else if (what === 'fifth') { t = whiteUp(r, 4); title = 'Fifth up'; gen = 'A fifth skips three white keys.'; rule = 'A fifth skips three white keys: ' + rn + ' (' + between(r, t) + ') ' + SHARP[pcOf(t)] + '. Thumb and little finger.'; }
    else if (what === 'octave') { t = r + 12; title = 'Octave up'; gen = 'An octave is the next key with the same letter.'; rule = 'An octave is the next key with the same letter: ' + rn + ' (' + between(r, t) + ') ' + rn + '.'; }
    else { const maj = what === 'third-major'; t = r + (maj ? 4 : 3); title = (maj ? 'Major' : 'Minor') + ' third'; gen = title + ': ' + (maj ? 4 : 3) + ' keys up, black keys count.'; rule = title + ': ' + (maj ? 4 : 3) + ' keys up from ' + rn + ', black keys count. ' + rn + ' – ' + spellThird(r, maj) + '.'; }
    const tn = what.startsWith('third-') ? spellThird(r, what === 'third-major') : SHARP[pcOf(t)];
    const lab = { [r]: rn, [t]: tn };
    return { key: kk, rep: key, kind: 'build', h: 'build', what, k: 'Two keys together', gen, title, root: r, sub: (what.startsWith('third-') ? 'up from ' : 'from ') + nid(r), how: 'Play two keys together: ' + nid(r) + ' and the ' + (what === 'octave' ? 'same letter an octave' : title.replace(/ up$/, '').toLowerCase()) + ' up from it', tones: rn + ' – ' + tn, rule,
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

// The asked keys, played in another octave: how many octaves too high (+) or too low (-); 0 = not that.
function octOff(want, ks) {
  if (!want.length || want.length !== ks.length) return 0;
  const a = [...want].sort((x, y) => x - y), d = ks[0] - a[0];
  return d && d % 12 === 0 && a.every((m, i) => ks[i] - m === d) ? d / 12 : 0;
}
const octWord = (n) => (n === 1 ? 'one octave' : n === 2 ? 'two octaves' : n + ' octaves');
// Counting names for two white keys (second, third, fourth ...): the white-key steps of Build a chord teach no
// major / minor yet, so "a minor sixth" would be a word the learner never met.
const STEP_WORD = ['a second', 'a third', 'a fourth', 'a fifth', 'a sixth', 'a seventh', 'an octave'];
const whiteSteps = (a, b) => { let n = 0; for (let k = a + 1; k <= b; k++) if (isWhite(k)) n++; return n; };

// What to say after a wrong answer. keys = the keys down when it was judged (sorted or not).
export function hWrongText(task, keys, stepIndex = 0, reason = 'note') {
  const ks = [...new Set(keys)].sort((a, b) => a - b);
  if (!task.h) { // a plain task inside a harmony round (the single notes of steps 3 and 4); the trainer has its own text
    const st = task.steps[Math.min(stepIndex, task.steps.length - 1)] || {};
    return 'You played ' + spellKeys(null, ks, !!st.exact).join(' ') + ' · that is not ' + (task.title || 'the note');
  }
  if (task.h === 'tone' && stepIndex < task.steps.length - 1) {
    const st = task.steps[stepIndex], want = st.ids[0], m = ks.find((k) => k !== want) ?? ks[0];
    return 'You played ' + nid(m) + ' · the ' + st.wrongOf + ' is ' + nid(want, st.hintLab[want]);
  }
  if (task.kind === 'build') {
    const r = task.root, other = ks.filter((k) => k !== r), ids = task.steps[0].ids, tones = task.tones.replace(/ – /g, ' ');
    const off = octOff(ids, ks), rn = SHARP[pcOf(r)];
    // the right keys from the same letter in another octave: say that, not "You played G B. Third up is G B"
    if (off) return 'Right keys, but ' + octWord(Math.abs(off)) + ' too ' + (off > 0 ? 'high' : 'low') + '. Start from the lit ' + nid(r);
    if (task.what === 'triad') {
      const d = ks.length >= 3 ? detectChord(ks) : null, known = d && !d.inversion && ['major', 'minor', 'dom7'].includes(d.type);
      const said = 'You played ' + spellPlayed(null, ks, known ? d : null).join(' ') + (known && chordTitle(d.root, d.type) !== task.title ? ': that is ' + chordTitle(d.root, d.type) : '');
      return said + '. ' + (ks.includes(r) ? '' : 'Start from the lit ' + nid(r) + ': ') + task.title + ' is ' + tones;
    }
    if (!ks.includes(r)) return 'You played ' + spellKeys(null, ks, true).join(' ') + '. The lit ' + nid(r) + ' is one of the two keys: ' + tones;
    if (other.length !== 1) return 'You played ' + spellKeys(null, ks).join(' ') + '. Two keys only: ' + tones;
    // the key he added is spelled from the given note, as the task spells its answer: C and E♭, not C and D♯
    const o = other[0], semis = o - r, on = semis >= 1 && semis <= 12 && isWhite(r) ? intervalNote(parseName(rn), semis) : SHARP[pcOf(o)], pair = rn + ' – ' + on;
    if (semis < 0) return 'You played ' + pair + ': ' + on + ' is below ' + rn + '. Build up, to the right of the lit key';
    if (task.what === 'octave') return 'You played ' + nid(o) + ' · the octave is the next ' + rn + ' up: ' + nid(r + 12);
    if (task.what === 'third' || task.what === 'fifth') {
      const rule = task.what === 'third' ? 'A third skips one white key' : 'A fifth skips three white keys';
      if (!isWhite(o)) return 'You played ' + pair + ': ' + on + ' is a black key. White keys only here. ' + rule;
      return 'You played ' + pair + ': that is ' + (STEP_WORD[whiteSteps(r, o) - 1] || 'more than an octave') + '. ' + rule;
    }
    const maj = task.what === 'third-major';
    if (semis === 3 || semis === 4) return 'You played ' + pair + ': that is ' + (semis === 4 ? 'a major' : 'a minor') + ' third. ' + (maj ? 'Major is one key higher' : 'Minor is one key lower');
    return 'You played ' + pair + ': that is ' + semis + ' keys up. A ' + (maj ? 'major' : 'minor') + ' third is ' + (maj ? 4 : 3) + ' keys up, black keys count';
  }
  const id = task.chord, want = hNotes(id).names.join(' ');
  const last = task.steps[task.steps.length - 1];
  if (last.exact) { // the chord itself, an octave off (placements of step 2, the chord of step 1)
    const off = octOff(last.ids, ks), lo = Math.min(...last.ids);
    if (off) return 'Right chord, but ' + octWord(Math.abs(off)) + ' too ' + (off > 0 ? 'high' : 'low') + '. This one starts on ' + nid(lo, hNotes(id).names[0]) + ', the lit keys';
  }
  if (reason === 'bass') {
    const names = spellKeys(id, ks);
    return 'You played ' + names.join(' ') + ': that is ' + id + ' with ' + names[0] + ' at the bottom. For now the root goes at the bottom: ' + want;
  }
  const d = ks.length >= 3 ? detectChord(ks) : null, known = d && ['major', 'minor', 'dom7'].includes(d.type) && !d.inversion;
  const other = known && chordTitle(d.root, d.type) !== id ? chordTitle(d.root, d.type) : null;
  return 'You played ' + (other ? spellPlayed(id, ks, d) : spellKeys(id, ks)).join(' ') + (other ? ' · that is ' + other + '. ' : ' · ') + id + ' is ' + want;
}

// ---------- results of a task round ----------
// results: [{ ok (first try), ms, dep: [...], teach, again, rep (the exact task) }]. Returns the summary and updates the state.
export function finishSteps(h, id, step, results, now = 0) {
  const r = (h.ch[id] = h.ch[id] || { now: 1, res: [] });
  r.res = r.res || [];
  // n = tasks of the round (a missed task that came back again is extra); only answers without help count as first try
  const tasks = results.filter((x) => !x.again), first = tasks.filter((x) => x.ok && !(x.dep && x.dep.length));
  const med = median(first.map((x) => x.ms));
  const teach = step <= 2;
  let pass;
  // Only the chords decide steps 3 and 4: the single notes between them are fillers (2026-12-11: Em played right in
  // three rounds failed "by name" three times on a slipped "find the A"). They still count in first / n.
  // (0.40.4: the fillers are chords built from a root, build:triad@<chord>; they do not decide either)
  const isNote = (x) => typeof x.rep === 'string' && (x.rep.startsWith('note:') || x.rep.startsWith('build:'));
  const ch = tasks.filter((x) => !isNote(x)), cfirst = first.filter((x) => !isNote(x));
  const fast = cfirst.filter((x) => x.ms < H_RULES.mixed.each).length; // step 4: first try and under 3 s
  const need = step === 3 ? ch.length : Math.ceil((ch.length * H_RULES.mixed.need) / H_RULES.mixed.n); // 5 of 6, all of 3 or 4
  if (teach) pass = results.length > 0;
  else pass = ch.length > 0 && cfirst.length >= need && (step === 3 || fast >= need);
  r.res[step - 1] = teach ? 'done' : { first: first.length, n: tasks.length, med };
  r.t = now;
  const was = r.now || 1;
  if (pass && step === was) r.now = step + 1;
  return { kind: 'chord', id, step, n: tasks.length, first: first.length, cn: ch.length, cfirst: cfirst.length, need, fast, notes: tasks.length - ch.length, med, teach, pass, practiced: pass && step === 4 && was === 4, dep: results.filter((x) => x.dep && x.dep.length && !x.teach) };
}
export function finishBuild(h, step, results, now = 0) {
  const tasks = results.filter((x) => !x.again), first = tasks.filter((x) => x.ok && !(x.dep && x.dep.length));
  const med = median(first.map((x) => x.ms));
  const pass = first.length >= H_RULES.build.need;
  // missed, skipped or hinted on the first try: these tasks open the next round of this step (buildTasks `first`)
  const miss = [...new Set(tasks.filter((x) => x.rep && (!x.ok || (x.dep || []).includes('hint'))).map((x) => x.rep))].slice(0, 6);
  h.build.res = h.build.res || [];
  h.build.res[step - 1] = { first: first.length, n: tasks.length, med, ...(miss.length ? { miss } : {}) };
  h.build.t = now;
  if (pass && step === (h.build.now || 1)) h.build.now = step + 1;
  return { kind: 'build', step, n: tasks.length, first: first.length, med, pass, miss, dep: results.filter((x) => x.dep && x.dep.length) };
}

// ---------- chords on the beat (Changes and chord step 5) ----------
// D = { type: 'pair'|'chain'|'step5', seq: [ids], key, bpm, every, hand, title, easy }
// easy: a chord every 4 beats, or the right hand alone, is a warm-up: the round is played and logged, but it does not
// feed the direction windows, Practiced or the tempo (the course is a chord every 2 beats in the left hand).
export function beatPlan(h, type, arg, { hand = 'l', every = 2 } = {}) {
  let seq, title, bpm, key;
  if (type === 'pair') {
    const [a, b] = arg, p = findPair(a, b) || [a, b];
    key = pairKey(p[0], p[1]); seq = []; for (let i = 0; i <= H_RULES.beat.n; i++) seq.push(i % 2 ? p[1] : p[0]);
    title = p[0] + ' ⇄ ' + p[1]; bpm = pairBpm(h, key);
  } else if (type === 'chain') {
    key = arg.join('>'); const loop = arg[arg.length - 1] === arg[0] ? arg.slice(0, -1) : arg;
    seq = []; for (let i = 0; i <= H_RULES.beat.n; i++) seq.push(loop[i % loop.length]);
    title = arg.join('–'); bpm = chainBpm(h, key);
  } else {
    key = arg; seq = Array(H_RULES.beat.n + 1).fill(arg); title = arg + ' · step 5 · To the metronome';
    bpm = step5Bpm(h, arg); every = 2;
  }
  return { type, key, seq, title, bpm, every, hand, easy: +every !== 2 || hand === 'r' };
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
// Keys played for chord id, spelled ({ byPc: Map(pc -> name), name: the chord they make when it is another known chord }).
export function beatPlayed(id, keys) {
  const ks = [...new Set(keys)].sort((a, b) => a - b);
  const d = ks.length >= 3 ? detectChord(ks) : null, known = d && !d.inversion && ['major', 'minor', 'dom7'].includes(d.type);
  const sp = ks.length ? spellPlayed(id, ks, known ? d : null) : [], byPc = new Map();
  ks.forEach((m, i) => { if (!byPc.has(pcOf(m))) byPc.set(pcOf(m), sp[i]); });
  return { byPc, name: known && chordTitle(d.root, d.type) !== id ? chordTitle(d.root, d.type) : null };
}
// Changes on the beat, a wrong chord (0.28.0): what was played, as a chord when it is one, and the tone that is off.
//   'You played C E♭ G (Cm, red) · C is C E G: E, not E♭'
export function beatPlayedText(id, keys) {
  const ks = [...new Set(keys)].sort((a, b) => a - b);
  if (!ks.length) return 'That was not ' + id + ' · ' + id + ' is ' + hTones(id);
  const { byPc, name } = beatPlayed(id, ks);
  const want = hNotes(id).names, wp = hPcs(id);
  const extra = [...byPc.keys()].filter((p) => !wp.includes(p)), missing = want.filter((n, i) => !byPc.has(wp[i]));
  const swap = extra.length === 1 && missing.length === 1 ? ': ' + missing[0] + ', not ' + byPc.get(extra[0]) : '';
  return 'You played ' + [...byPc.values()].join(' ') + ' (' + (name ? name + ', ' : '') + 'red) · ' + id + ' is ' + want.join(' ') + swap;
}
// Where a landing falls: 'ok' | 'early' | 'late' | null (far too early: not taken as this chord).
export function judgeOff(off, beatMs) {
  if (off < -H_RULES.beat.early * beatMs) return null;
  const tol = beatTol(beatMs);
  return Math.abs(off) <= tol ? 'ok' : off < 0 ? 'early' : 'late';
}

// After a round: marks[0] = start, marks[i] = { k: ok|early|late|wrong|miss, off, ms }. Updates the state, returns the
// summary and the log entries. hint: a Hint was shown (the round does not count). Partial rounds count nothing; an easy
// round (D.easy: a chord every 4 beats, or the right hand alone) is a warm-up and counts nothing either.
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
  const easy = !!D.easy, counts = full && !hint && !easy, pass = counts && on >= H_RULES.beat.need, R = H_RULES.beat;
  // A passed round goes straight to the goal tempo (2026-12-11: 5 bpm a round was four more rounds of the same C);
  // a round with half or more off the beat steps down, so a jump that was too high corrects itself.
  const up = !counts ? D.bpm : pass ? Math.max(D.bpm, R.goal) : on * 2 <= ch.length ? Math.max(Math.min(D.bpm, R.start), D.bpm - R.down) : D.bpm;
  // how far from the click the landings were (the change time means nothing for one chord)
  const off = median(ch.filter((m) => Number.isFinite(m.off) && m.k !== 'wrong').map((m) => Math.abs(m.off)));
  const out = { type: D.type, key: D.key, title: D.title, bpm: D.bpm, every: D.every, hand: D.hand, n: ch.length, on, ms, off, by, seq: D.seq, marks, full, hint, easy, counts, pass, next: up, practiced: false, entries: [] };
  if (!full) return out;
  const dep = hint ? { dep: ['hint'] } : easy ? { dep: ['easy'] } : {}, errs = ch.filter((m) => m.k === 'wrong').length;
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
  // Directions: every change of a counted round goes into its direction's window. A chain round that is slower than
  // what the window already holds stays out of it: a good chain at 40 bpm must not pull a pair at 60 down.
  const fed = new Set();
  if (counts) for (let i = 1; i < D.seq.length; i++) {
    const m = marks[i], k = dirKey(D.seq[i - 1], D.seq[i]);
    const held = (h.dirs[k] || []).slice(-H_RULES.window);
    if (D.type === 'chain' && !fed.has(k) && held.some((x) => x[2] > D.bpm)) continue;
    fed.add(k);
    (h.dirs[k] = h.dirs[k] || []).push([m && m.k === 'ok' ? 1 : 0, m && m.ms > 0 ? m.ms : 0, D.bpm]);
    h.dirs[k] = h.dirs[k].slice(-16);
  }
  const dirs = [...new Set(Object.values(by).map((b) => dirKey(b.a, b.b)))];
  for (const d of dirs) {
    const [a, b] = d.split('>');
    if (counts) { if (!fed.has(d)) continue; const w = dirWindow(h, a, b); out.entries.push({ t: now, kind: 'drill', key: 'change:' + d, bpm: w.bpm, n: w.n, ok: w.on, ms: w.ms, hand: D.hand, every: D.every, src: D.type }); }
    else { const x = Object.values(by).filter((y) => dirKey(y.a, y.b) === d); out.entries.push({ t: now, kind: 'drill', key: 'change:' + d, bpm: D.bpm, n: x.reduce((s, y) => s + y.n, 0), ok: x.reduce((s, y) => s + y.on, 0), hand: D.hand, every: D.every, src: D.type, ...dep }); }
  }
  // Practiced is kept from the moment both windows are there, for every pair this round fed (a chain feeds three)
  const became = [];
  for (const d of fed) {
    const [a, b] = d.split('>'), pr = findPair(a, b);
    if (!pr) continue;
    const key = pairKey(pr[0], pr[1]), st = h.pairs[key];
    if (!(st && st.p) && winsPracticed(h, pr[0], pr[1])) { (h.pairs[key] = st || {}).p = now; became.push(key); }
  }
  if (D.type === 'pair') {
    const p = (h.pairs[D.key] = h.pairs[D.key] || {}), [a, b] = D.key.split('-');
    if (counts) p.bpm = up;
    p.t = now;
    if (became.includes(D.key)) out.practiced = true;
    out.windows = { ab: dirWindow(h, a, b), ba: dirWindow(h, b, a) };
    out.isPracticed = !!p.p;
  } else {
    const c = (h.chains[D.key] = h.chains[D.key] || {});
    if (counts) { c.bpm = up; c.last = { on, n: ch.length }; if (pass && D.bpm >= R.goal && !c.p) { c.p = now; out.practiced = true; } }
    c.t = now;
    out.entries.unshift({ t: now, kind: 'drill', key: 'change:' + D.key, bpm: D.bpm, n: ch.length, ok: on, ms, errs, hand: D.hand, every: D.every, ...dep });
  }
  return out;
}

// Step 6: the bars of the piece had a clean Learn run -> all six steps are done. true when the state changed.
export function stepSixDone(h, id) {
  const r = h.ch[id];
  if (!r || (r.now || 1) !== 6) return false;
  r.now = 7; (r.res = r.res || [])[5] = 'done';
  return true;
}

function median(a) {
  if (!a.length) return 0;
  const b = [...a].sort((x, y) => x - y), m = b.length >> 1;
  return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
}
