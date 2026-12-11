// Read notes: reading the staff with no piano, answered with the letter buttons C D E F G A B.
// Item keys are the staff keys of the Notes trainer (staff:<midi>), so the stats of both feed the same weak-spot logic.
// Pure: no DOM, no clock.

import { noteName, pcOf, LETTERS, LETTER_PC } from './theory.js';

// Teaching order. Inside a stage the landmarks come first (the G of the treble clef, Middle C, the F of the bass clef),
// then their neighbours. The adaptive picker (activePool) opens the next note only when fewer than three are unsettled,
// so the bass clef starts once the treble notes are known: mastery decides, not a button.
export const READ_STAGES = [
  { id: 'treble', clef: 'treble', title: 'Treble clef', notes: [67, 60, 72, 64, 69, 65, 71, 62, 74, 76, 77, 79],
    intro: 'Treble clef. Lines from the bottom: E G B D F. Spaces: F A C E. Middle C sits on a short line below the staff.' },
  { id: 'tledger', clef: 'treble', title: 'Above the treble staff', notes: [81, 83, 84],
    intro: 'Short extra lines are ledger lines. A sits on the first one above the staff, C on the second.' },
  { id: 'bass', clef: 'bass', title: 'Bass clef', notes: [53, 48, 55, 57, 50, 52, 59, 43, 45, 47],
    intro: 'Bass clef. Lines from the bottom: G B D F A. Spaces: A C E G. The two dots surround the F line.' },
  { id: 'bledger', clef: 'bass', title: 'Below the bass staff', notes: [41, 40, 38, 36],
    intro: 'Below the bass staff: F is the space under the bottom line, E sits on the first ledger line, C on the second.' },
];

export const READ_CLEFS = ['Auto', 'Treble', 'Bass'];

export const clefOf = (m) => (m >= 60 ? 'treble' : 'bass');
export const stageOf = (m) => READ_STAGES.findIndex((s) => s.notes.includes(m));
const stagesFor = (clef) => READ_STAGES.filter((s) => clef === 'Treble' ? s.clef === 'treble' : clef === 'Bass' ? s.clef === 'bass' : true);

// Item keys in teaching order. clef: 'Auto' (everything in order), 'Treble' or 'Bass' (that clef only).
export const readPool = (clef = 'Auto') => stagesFor(clef).flatMap((s) => s.notes.map((m) => 'staff:' + m));
export const isReadKey = (key) => key.startsWith('staff:') && stageOf(+key.slice(6)) >= 0;

// Letter step of a white key on the staff: 0 = Middle C line, +1 per line or space going up.
export const staffStep = (m) => (Math.floor(m / 12) - 5) * 7 + LETTER_PC.indexOf(pcOf(m));

const ORD = ['1st', '2nd', '3rd', '4th'];
// Where the note sits, in words, for the clef it is shown in: "the bottom line of the treble staff".
export function whereText(m, clef = clefOf(m)) {
  const bottom = clef === 'treble' ? 2 : -10, rel = staffStep(m) - bottom, cn = clef + ' staff';
  if (rel >= 0 && rel <= 8) {
    if (rel % 2 === 0) { const n = rel / 2 + 1; return n === 1 ? `the bottom line of the ${cn}` : n === 5 ? `the top line of the ${cn}` : n === 3 ? `the middle line of the ${cn}` : `the ${ORD[n - 1]} line of the ${cn}`; }
    const n = (rel + 1) / 2;
    return `the ${ORD[n - 1]} space of the ${cn}, counted from the bottom`;
  }
  const below = rel < 0, d = below ? -rel : rel - 8, k = Math.ceil(d / 2), side = below ? 'below' : 'above';
  if (d % 2 === 0) return `the ${ORD[k - 1]} ledger line ${side} the ${cn}`;
  return k === 1 ? `the space just ${side} the ${cn}` : `the space ${side} the ${ORD[k - 2]} ledger line`;
}

// One task: the staff shows one note, the answer is its letter.
export function makeReadTask(key) {
  const m = +key.slice(6), name = noteName(m), clef = clefOf(m);
  return {
    key, kind: 'note', m, clef, letter: name[0], answer: name, where: whereText(m, clef),
    staff: [{ m, name }], stage: stageOf(m),
    steps: [{ ids: [m], exact: true, neutral: [], disp: [m] }], // the same shape as a Notes task, for the attempt log
  };
}

// A tapped letter against the task. id = the key a pupil with a piano would have pressed for that letter: the one
// nearest to the answer, so a mix-up with a neighbour line shows in the same confusion stats as the Notes trainer.
export function answerRead(task, letter) {
  const l = LETTERS.indexOf(letter);
  if (l < 0) return { ok: false, id: undefined };
  if (letter === task.letter) return { ok: true, id: task.m };
  let best = null;
  for (let o = -1; o <= 1; o++) { const m = (Math.floor(task.m / 12) + o) * 12 + LETTER_PC[l]; if (best === null || Math.abs(m - task.m) < Math.abs(best - task.m)) best = m; }
  return { ok: false, id: best };
}

// Introduction line of a stage the pupil meets for the first time (no note of it answered yet), else ''.
export function stageIntro(items, key) {
  const si = stageOf(+key.slice(6));
  if (si < 0) return '';
  const seen = READ_STAGES[si].notes.some((m) => items['staff:' + m] && items['staff:' + m].n > 0);
  return seen ? '' : READ_STAGES[si].intro;
}

// Where the pupil is: the first stage with notes that are not yet settled (box >= 2). got/of count that stage.
export function readProgress(items, clef = 'Auto') {
  const st = stagesFor(clef), known = (m) => { const s = items['staff:' + m]; return !!s && s.box >= 2; };
  for (const s of st) {
    const got = s.notes.filter(known).length;
    if (got < s.notes.length) return { id: s.id, title: s.title, got, of: s.notes.length, done: false, total: st.reduce((a, x) => a + x.notes.filter(known).length, 0), all: st.reduce((a, x) => a + x.notes.length, 0) };
  }
  const all = st.reduce((a, x) => a + x.notes.length, 0);
  return { id: 'done', title: 'All notes', got: all, of: all, done: true, total: all, all };
}

// Task groups for runs. A round that mixes kinds serves one group for about 5-8 tasks, then the next group, so two
// different questions never alternate one by one. GROUP_LABEL completes "Now: ...". Build a chord tasks (two or three
// keys from a given note) are their own kind: a Weak spot round said "Now: chords" over "Third up" (2026-12-11).
export const groupOf = (key) => key.startsWith('hands:') ? 'hands' : key.startsWith('staff:') ? 'staff' : key.startsWith('pitch:') ? 'pitch' : key.startsWith('note:') ? 'note' : key.startsWith('int:') ? 'interval' : key.startsWith('prog:') ? 'prog' : key.startsWith('build:') ? 'build' : 'chord';
export const GROUP_LABEL = { note: 'find the note', pitch: 'find the note in its octave', staff: 'play the note from the staff', hands: 'same note, both hands', interval: 'intervals', chord: 'chords', prog: 'chord progression', build: 'build a chord' };
export const runLength = (total, groups) => Math.max(5, Math.min(8, Math.ceil(total / Math.max(1, groups))));
// Keys of a list grouped by kind, in order of first appearance; the order inside a group stays.
export function groupKeys(keys) {
  const order = [];
  for (const k of keys) { const g = groupOf(k); if (!order.includes(g)) order.push(g); }
  return order.flatMap((g) => keys.filter((k) => groupOf(k) === g));
}

// ---------- Read notes answered on the piano (redesign stage 5, mockup W1-F approved 2026-12-10) ----------
// Four steps: landmarks (one note), phrases of 2 notes, phrases of 3 and 4 notes, melodies of known pieces (2 bars at a time).
// A phrase is played left to right in the exact octave; a wrong key waits for the right one (the phrase is then not first try).
// A round of READ_PLAY.ROUND phrases with at least NEED right first try opens the next step. No rhythm, no clock.
//   data.readp = { open: steps open (1..4), steps: { [i]: { n: rounds, best: most first-try phrases of a round (of 10), hist: [first-try share] } } }
//   log: a one-note task is an attempt `staff:<midi>` (mode readplay); a phrase is one attempt `phrase:<midis>` (kind phrase,
//   mode readplay, exp = the notes in order); melodies `phrase:<song>:<bar>`. Each first-try note also updates staff:<midi> item stats.
export const READ_PLAY = { ROUND: 10, NEED: 0.9, HIST: 8 };
export const READP_STEPS = [
  { t: 'Landmarks · one note', text: 'G4, C4, C5, F3, then their neighbours', len: [1, 1] },
  { t: 'Phrases · 2 notes', text: 'Steps and skips around the landmarks', len: [2, 2] },
  { t: 'Phrases · 3 and 4 notes', text: 'Short lines you play left to right', len: [3, 4] },
  { t: 'Melodies you know', text: 'Ode to Joy, Shchedryk: 2 bars at a time', len: [0, 0], melody: true },
];
const LAND = { treble: [67, 60, 72], bass: [53, 48, 60] };
const LAND_ONE = [67, 60, 72, 53, 65, 69, 62, 71, 74, 52, 55, 50, 57]; // landmarks first, then their neighbours
const RANGE = { treble: [60, 79], bass: [41, 60] }; // C4-G5, F2-C4
const WHITES = (lo, hi) => { const o = []; for (let m = lo; m <= hi; m++) if (LETTER_PC.includes(pcOf(m))) o.push(m); return o; };
const clefFor = (clef) => (clef === 'Bass' ? 'bass' : 'treble');

// One phrase for step 0..2: [midi]. Step 0 picks from the landmark list (only notes of the clef setting), steps 1 and 2 walk
// by steps and skips (one or two letters) from a landmark, inside the range of the clef. avoid = the previous phrase id.
// served = notes already shown this round: step 1 opens with the four landmarks and adds one neighbour per note served.
// seen = ids of the phrases this round already showed: what the round had least comes first, so a round of 10 does not
// show one phrase three times while others never come (2026-12-11; step 2 has only 10 different phrases per clef).
export function makePhrase(step, { clef = 'Auto', rnd = Math.random, avoid = null, served = null, seen = [] } = {}) {
  const pick = (a) => a[Math.floor(rnd() * a.length) % a.length];
  const had = (ms) => { const id = phraseId(ms); return seen.reduce((a, x) => a + (x === id ? 1 : 0), 0); };
  const rarest = (list) => { const ok = list.filter((ms) => phraseId(ms) !== avoid), pool = ok.length ? ok : list, lo = Math.min(...pool.map(had)); return pick(pool.filter((ms) => had(ms) === lo)); };
  if (step === 0) {
    const pool = LAND_ONE.filter((m) => (clef === 'Treble' ? m >= 60 : clef === 'Bass' ? m <= 60 : true));
    return rarest(pool.slice(0, Math.min(pool.length, served == null ? 3 + Math.floor(rnd() * pool.length) : 4 + served)).map((m) => [m]));
  }
  const cl = clefFor(clef), w = WHITES(...RANGE[cl]);
  if (step === 1) return rarest(LAND[cl].flatMap((m) => [-2, -1, 1, 2].map((d) => [w.indexOf(m), w.indexOf(m) + d]).filter(([, j]) => j >= 0 && j < w.length).map(([i, j]) => [w[i], w[j]])));
  let best = null;
  for (let t = 0; t < 40; t++) {
    const n = 3 + Math.floor(rnd() * 2);
    let i = w.indexOf(pick(LAND[cl]));
    const ms = [w[i]];
    while (ms.length < n) {
      const d = pick([-2, -1, 1, 2]), j = i + d;
      if (j < 0 || j >= w.length) continue;
      i = j; ms.push(w[i]);
    }
    if (phraseId(ms) === avoid) continue;
    if (!had(ms)) return ms;
    best = best || ms;
  }
  return best || [60];
}
export const phraseId = (ms) => (ms.length === 1 ? 'staff:' + ms[0] : 'phrase:' + ms.join('-'));
// Melody chunks of a song's right hand, two bars each: [{ id, title, notes: [{ m, name }], bars: [index of the first note of bar 2] }].
// notes = [{ m, t }] of the right hand, sorted; barLen in beats; name spells the note the way the song does (flats).
export function melodyChunks(song, notes, barLen, flats = false) {
  const out = [], last = notes.reduce((a, n) => Math.max(a, n.t), 0), nb = Math.floor(last / barLen) + 1;
  for (let b = 0; b < nb; b += 2) {
    const ns = notes.filter((n) => n.t >= b * barLen - 1e-6 && n.t < (b + 2) * barLen - 1e-6);
    if (ns.length < 2) continue;
    const split = ns.findIndex((n) => n.t >= (b + 1) * barLen - 1e-6);
    // the same notes again (Shchedryk: 8 of its 12 two-bar chunks are one motif) are one chunk: same = how many more
    const was = out.find((c) => c.notes.length === ns.length && c.notes.every((x, i) => x.m === ns[i].m));
    if (was) { was.same = (was.same || 0) + 1; continue; }
    out.push({ id: 'phrase:' + song + ':' + (b + 1), title: 'bars ' + (b + 1) + '–' + Math.min(b + 2, nb), from: b, notes: ns.map((n) => ({ m: n.m, name: noteName(n.m, flats ? 'flat' : 'sharp') })), barAt: split > 0 ? [split - 1] : [] });
  }
  return out;
}

const freshP = () => ({ open: 1, steps: {} });
export const readpLadder = (o) => (o && o.open ? o : freshP());
export const readpStep = (lad, i) => lad.steps[i] || { n: 0, best: 0, hist: [] };
export const readpStatus = (lad, i) => (i < lad.open - 1 ? 'done' : i === lad.open - 1 ? 'now' : 'lock');
// Store a finished round: res = [{ id, first, again, skipped }]. Counted = phrases that were not a second try.
// Returns { n, first, share, unlock, need }.
export function readpFinish(data, step, res, complete = true) {
  const lad = data.readp && data.readp.open ? data.readp : (data.readp = freshP());
  const own = res.filter((r) => !r.again), first = own.filter((r) => r.first).length, share = own.length ? first / own.length : 0;
  const st = { ...readpStep(lad, step) };
  st.n++; st.best = Math.max(st.best || 0, Math.round(share * 10)); st.hist = [...(st.hist || []), Math.round(share * 100) / 100].slice(-READ_PLAY.HIST);
  lad.steps[step] = st;
  let unlock = null;
  if (complete && own.length >= READ_PLAY.ROUND && share >= READ_PLAY.NEED - 1e-9 && step === lad.open - 1 && lad.open < READP_STEPS.length) { lad.open++; unlock = step + 1; }
  return { n: own.length, first, share, unlock, need: Math.ceil(READ_PLAY.NEED * Math.max(READ_PLAY.ROUND, own.length)) };
}
// Backup and restore: numbers only; the higher open step wins, per step the one with more rounds.
export function cleanReadp(o) {
  if (!o || typeof o !== 'object') return null;
  const lad = { open: Math.max(1, Math.min(READP_STEPS.length, Math.floor(+o.open) || 1)), steps: {} };
  for (const [i, s] of Object.entries(o.steps || {})) {
    if (!/^\d$/.test(i) || +i >= READP_STEPS.length || !s || typeof s !== 'object') continue;
    lad.steps[i] = { n: Math.max(0, Math.floor(+s.n) || 0), best: Math.max(0, Math.min(10, Math.round(+s.best) || 0)), hist: (Array.isArray(s.hist) ? s.hist : []).filter((x) => Number.isFinite(x) && x >= 0 && x <= 1).slice(-READ_PLAY.HIST) };
  }
  return lad;
}
export function mergeReadp(a, b) {
  const x = cleanReadp(a), y = cleanReadp(b);
  if (!x || !y) return x || y;
  const steps = {};
  for (const i of new Set([...Object.keys(x.steps), ...Object.keys(y.steps)])) { const p = x.steps[i], q = y.steps[i]; steps[i] = !p ? q : !q ? p : q.n > p.n ? { ...q, best: Math.max(p.best, q.best) } : { ...p, best: Math.max(p.best, q.best) }; }
  return { open: Math.max(x.open, y.open), steps };
}
// The attempt for data.log: one phrase (or one note at step 0).
export function phraseAttempt({ id, ms, notes, res, step, now }) {
  return { t: now, kind: notes.length === 1 ? 'note' : 'phrase', key: id, mode: 'readplay', step, exp: notes.map((m) => [m]), exact: 1, ms: Math.round(res.ms || 0), errs: res.errs || 0, hints: res.shown ? 1 : 0, listens: 0,
    again: res.again ? 1 : 0, ...(res.dep && res.dep.length ? { dep: res.dep } : {}), t1: res.t1 == null ? null : Math.round(res.t1), skip: res.skipped ? 1 : 0, first: !res.errs && !res.shown && !res.skipped ? 1 : 0, wrong: res.wrong || [],
    per: (res.per || []).map((x) => Math.round(x)), keys: [] };
}
// Mix-ups of a round, most often first: [{ m, as, n }] (m shown, as = played instead).
export function mixUps(res) {
  const c = new Map();
  for (const r of res) for (const [m, as] of r.mix || []) { const k = m + '>' + as; c.set(k, (c.get(k) || 0) + 1); }
  return [...c.entries()].map(([k, n]) => { const [m, as] = k.split('>').map(Number); return { m, as, n }; }).sort((a, b) => b.n - a.n);
}
