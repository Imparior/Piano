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
// different questions never alternate one by one. GROUP_LABEL completes "Now: ...".
export const groupOf = (key) => key.startsWith('hands:') ? 'hands' : key.startsWith('staff:') ? 'staff' : key.startsWith('pitch:') ? 'pitch' : key.startsWith('note:') ? 'note' : key.startsWith('int:') ? 'interval' : key.startsWith('prog:') ? 'prog' : 'chord';
export const GROUP_LABEL = { note: 'find the note', pitch: 'find the note in its octave', staff: 'play the note from the staff', hands: 'same note, both hands', interval: 'intervals', chord: 'chords', prog: 'chord progression' };
export const runLength = (total, groups) => Math.max(5, Math.min(8, Math.ceil(total / Math.max(1, groups))));
// Keys of a list grouped by kind, in order of first appearance; the order inside a group stays.
export function groupKeys(keys) {
  const order = [];
  for (const k of keys) { const g = groupOf(k); if (!order.includes(g)) order.push(g); }
  return order.flatMap((g) => keys.filter((k) => groupOf(k) === g));
}
