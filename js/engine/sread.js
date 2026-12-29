// Staff course (0.31.0): reading the staff from zero, played on the piano. Short interactive explanations first
// (lines, spaces, up = higher, ledger lines, clefs, Middle C, staff to keyboard), then the notes one by one in
// units (treble C4 D4 E4 ... F5, bass C4 B3 ... G2), then switching clefs, the grand staff, reading by direction
// (higher / lower / same, step / skip / repeat), short lines, notes at once, sharps / flats / naturals, key signatures.
// Pure: no DOM, no clock (callers pass `now`, the day number and `rnd`).
//
// Mastery stays on the skill map (skills.js): every srAnswer is logged as an attempt (staff:<midi> for single notes,
// phrase:<midis> for a line of notes) with `hl` = the hint level it was shown with and `dep` = why it does not count
// ('teach' for level 1, 'hint' for a name shown); only answers without help reach the control series. The course
// only keeps, per note, which help to show next (the six stages below) and which explanations were seen:
//   data.sread = { v: 1, n: { [nk]: { lv, row, bad: [0|1 ...], tmp, w, t } }, intro: { [id]: t }, k: { [kind]: { n, best, hist } } }
//   nk = clef letter + midi ('t60' = C4 on the treble staff, 'b60' = C4 on the bass staff)
//   lv 1  staff + name + lit key        (taught: dep teach)
//   lv 2  staff + name                  (dep hint)
//   lv 3  staff only, among the unit's notes
//   lv 4  among every note learned so far
//   lv 5  inside a short line of notes; two clean lines = waits for the next day (w = that day)
//   lv 6  checked on a later day without help (the delayed check passed)
// Help fades by itself (NEED right first tries in a row move a note up) and comes back by itself: a miss shows the
// name the next time (tmp), two misses in the last three at a level take the note one level down (never under 2).

import { noteName, pcOf, LETTER_PC } from './theory.js';

export const SREAD = { ROUND: 12, DRILL_N: 10, DRILL_MAX: 16, CHECKS: 2, NEED: { 1: 1, 2: 2, 3: 2, 4: 3, 5: 2 }, SEED_N: 4, SEED_SHARE: 0.8 };

// 0.41.3: the range of Shchedryk: treble up to A5 (G5 in the space above the staff, A5 on the first ledger line), bass up
// to F4 (D4 E4 F4 above the ledger line of C4) and down to E2 (F2 under the staff, E2 on the first ledger line).
const TREBLE = [60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79, 81];
const BASS = [65, 64, 62, 60, 59, 57, 55, 53, 52, 50, 48, 47, 45, 43, 41, 40];
export const nkOf = (clef, m) => (clef === 'bass' ? 'b' : 't') + m;
export const nkMidi = (nk) => +nk.slice(1);
// The attempt key of a note on a staff: the Read notes key staff:<midi>, except bass-clef notes above C4, which would
// share it with the same pitch in the treble clef (a different place on the staff): bstaff:<midi>.
export const staffKey = (clef, m) => (clef === 'bass' && m > 60 ? 'bstaff:' : 'staff:') + m;
export const nkClef = (nk) => (nk[0] === 'b' ? 'bass' : 'treble');

// Explanations, in the order a beginner meets them. `before` = the unit that shows it first.
export const SR_INTROS = [
  { id: 'staff', t: 'Five lines', text: 'Count the lines from the bottom' },
  { id: 'updown', t: 'Up = higher', text: 'Higher on the staff, higher on the piano' },
  { id: 'ledger', t: 'Ledger lines', text: 'Short lines for notes above or below the staff' },
  { id: 'treble', t: 'Treble clef', text: 'It curls around line 2: that line is G4' },
  { id: 'c4', t: 'Middle C', text: 'C4: one ledger line under the treble staff' },
  { id: 'tokb', t: 'Staff to keys', text: 'One step on the staff = the next white key' },
  { id: 'bass', t: 'Bass clef', text: 'Its two dots surround line 4: that line is F3' },
  { id: 'grand', t: 'Grand staff', text: 'Treble on top, bass below, C4 between them' },
  { id: 'acc', t: 'Sharps and flats', text: '♯ the next key up, ♭ the next key down, ♮ back to white' },
  { id: 'keysig', t: 'Key signature', text: 'Sharps or flats after the clef hold for every bar' },
  { id: 'ivl', t: 'Intervals by number', text: 'Count the first note as 1: a 3rd is two steps up, a 5th is four' },
  { id: 'keymin', t: 'Minor keys', text: 'B♭ and E♭ after the clef: G minor. B♭ alone: D minor' },
];

// Units in teaching order; `skill` = the map row the unit trains (skills.js, track Reading). kind:
//   notes   new notes one at a time with the six stages      mix  notes learned so far, mixed, plus short lines
//   dir     higher / lower / same (buttons or the piano)       move  step, skip or repeat from a lit key: play it
//   line    short lines of 3-4 notes, left to right            clefs  treble and bass in turns
//   grand   one note on the grand staff                        chord  two or three notes at once
//   acc     sharps, flats, naturals                             keysig  notes in G major (F♯) and F major (B♭)
export const SR_UNITS = [
  { id: 't1', skill: 'rd.tr.c4', kind: 'notes', clef: 'treble', notes: [60, 62, 64], intro: ['staff', 'updown', 'ledger', 'treble', 'c4', 'tokb'], t: 'Treble clef: C4, D4, E4' },
  { id: 't2', skill: 'rd.tr.fg', kind: 'notes', clef: 'treble', notes: [65, 67], t: 'Treble clef: F4 and G4' },
  { id: 't3', skill: 'rd.tr.five', kind: 'mix', clef: 'treble', notes: [60, 62, 64, 65, 67], t: 'C4 to G4 mixed' },
  { id: 'r1', skill: 'rd.dir', kind: 'dir', clef: 'treble', t: 'Higher, lower or the same' },
  { id: 't4', skill: 'rd.tr.c5', kind: 'notes', clef: 'treble', notes: [69, 71, 72], t: 'Treble clef: A4, B4, C5' },
  { id: 'r2', skill: 'rd.move', kind: 'move', clef: 'treble', t: 'Step, skip or repeat' },
  { id: 't5', skill: 'rd.steps', kind: 'notes', clef: 'treble', notes: [74, 76, 77], t: 'Treble clef up to F5' },
  { id: 't6', skill: 'rd.tr.hi', kind: 'notes', clef: 'treble', notes: [79, 81], t: 'Treble clef: G5 and A5' },
  { id: 'ln', skill: 'rd.phrases', kind: 'line', clef: 'treble', t: 'Short lines of notes' },
  { id: 'b1', skill: 'rd.bs.f3', kind: 'notes', clef: 'bass', notes: [60, 59, 57, 55, 53], intro: ['bass'], t: 'Bass clef: C4 down to F3' },
  { id: 'b2', skill: 'rd.bs.c3', kind: 'notes', clef: 'bass', notes: [52, 50, 48], t: 'Bass clef down to C3' },
  { id: 'cl', skill: 'rd.landmarks', kind: 'clefs', t: 'Treble and bass in turns' },
  { id: 'b3', skill: 'rd.bass', kind: 'notes', clef: 'bass', notes: [47, 45, 43], t: 'Bass clef down to G2' },
  { id: 'b4', skill: 'rd.bs.up', kind: 'notes', clef: 'bass', notes: [62, 64, 65], t: 'Bass clef up to F4' },
  { id: 'b5', skill: 'rd.bs.lo', kind: 'notes', clef: 'bass', notes: [41, 40], t: 'Bass clef down to E2' },
  { id: 'iv', skill: 'rd.ivl', kind: 'move', dk: 'ivl', clef: 'treble', clefs: ['treble', 'bass'], span: [2, 5], intro: ['ivl'], t: 'Intervals: 2nd to 5th' },
  { id: 'iw', skill: 'rd.ivl.w', kind: 'move', dk: 'ivlw', clef: 'treble', clefs: ['treble', 'bass'], span: [6, 8], t: 'Intervals: 6th to octave' },
  { id: 'gs', skill: 'rd.grand', kind: 'grand', intro: ['grand'], t: 'The grand staff' },
  { id: 'oc', skill: 'rd.oct', kind: 'octs', dk: 'oct', t: 'The same note in other octaves' },
  { id: 'tw', skill: 'rd.two', kind: 'two', dk: 'two', t: 'One note in each clef, at once' },
  { id: 'ch', skill: 'rd.chords', kind: 'chord', clef: 'treble', t: 'Two and three notes at once' },
  { id: 'ac', skill: 'rd.acc', kind: 'acc', clef: 'treble', intro: ['acc'], t: 'Sharps, flats and naturals' },
  { id: 'ks', skill: 'rd.keysig', kind: 'keysig', clef: 'treble', intro: ['keysig'], t: 'Key signatures: G and F major' },
  { id: 'km', skill: 'rd.keymin', kind: 'keysig', dk: 'keymin', clef: 'treble', keys: ['Gm', 'Dm'], intro: ['keymin'], t: 'Key signatures: G minor and D minor' },
];
// 0.45.0 (practice upgrade C2): "Notes from your piece" is no step of the course and no skill: it takes the notes of the
// piece in work that were missed, hinted or slow (srPiecePool) and gives them one by one and in new short lines.
export const SR_PIECE = { id: 'pc', skill: null, kind: 'piece', dk: 'piece', t: 'Notes from your piece' };
export const SR_TEXT = {
  octs: 'One note name in two or three octaves, on both staves',
  two: 'A treble note and a bass note together, one for each hand',
  piece: 'The notes of your piece that stopped you, one by one and in new short lines',
  notes: 'New notes on the staff, played on the piano; the help fades as you get them',
  mix: 'The notes you know, mixed, and short lines',
  dir: 'Is the next note higher, lower or the same?',
  move: 'From a lit key: a step, a skip or the same key',
  line: 'Lines of 3 or 4 notes, left to right',
  clefs: 'Treble and bass clef in turns',
  grand: 'One note on the grand staff, either clef',
  chord: 'Two or three notes at once',
  acc: 'Sharps, flats and naturals',
  keysig: 'Notes in G major (F♯) and F major (B♭)',
};
// Text of a unit when the kind's text does not fit (the minor keys, the intervals by number).
export const srText = (u) => SR_UNIT_TEXT[u.id] || SR_TEXT[u.kind] || '';
export const SR_UNIT_TEXT = { km: 'Notes in G minor (B♭, E♭) and D minor (B♭)', iv: 'A 2nd, 3rd, 4th or 5th from a lit key, up or down, both clefs', iw: 'A 6th, 7th or an octave from a lit key, up or down, both clefs' };
// Key signatures: the accidental every listed note gets (d), the notes written as they are (plain), a line of help.
export const SR_KEYS = {
  G: { alt: [65, 77], d: 1, plain: [60, 62, 64, 67, 69, 72], help: 'Key of G: every F is F♯' },
  F: { alt: [71], d: -1, plain: [60, 62, 64, 67, 69, 72], help: 'Key of F: every B is B♭' },
  Gm: { alt: [71, 64, 76], d: -1, plain: [60, 62, 65, 67, 69, 72, 74], help: 'Key of G minor: every B is B♭ and every E is E♭' },
  Dm: { alt: [71], d: -1, plain: [60, 62, 64, 65, 67, 69, 72, 74], help: 'Key of D minor: every B is B♭' },
};
export const srDK = (u) => u.dk || u.kind; // the history / skill key of a drill unit
export const srClefOf = (u, i = 0) => (u.clefs ? u.clefs[i % u.clefs.length] : u.clef || 'treble');
export const srUnit = (id) => SR_UNITS.find((u) => u.id === id) || (id === SR_PIECE.id ? SR_PIECE : null);
export const srUnitOf = (skill) => SR_UNITS.find((u) => u.skill === skill) || null;
export const SR_DRILLS = ['dir', 'move', 'grand', 'chord', 'acc', 'keysig', 'octs', 'two', 'piece'];
// Explanations a unit needs before it starts: its own and those of the units before it (a later unit picked first
// still starts with the staff explained).
export function srIntrosFor(unitId) {
  const i = SR_UNITS.findIndex((u) => u.id === unitId), out = [];
  for (const u of SR_UNITS.slice(0, i + 1)) for (const x of u.intro || []) if (!out.includes(x)) out.push(x);
  return SR_INTROS.map((x) => x.id).filter((x) => out.includes(x));
}
export const srIntrosDue = (st, unitId) => srIntrosFor(unitId).filter((id) => !(st.intro || {})[id]);

// ---------- state ----------
export function srState(data) {
  const s = data.sread && typeof data.sread === 'object' ? data.sread : (data.sread = {});
  s.v = 1; s.n = s.n || {}; s.intro = s.intro || {}; s.k = s.k || {};
  return s;
}
export const srNote = (st, nk) => st.n[nk] || { lv: 0, row: 0, bad: [] };
export const srLevel = (st, nk) => srNote(st, nk).lv || 0;
export const SR_LEVELS = ['New', 'Name and key shown', 'Name shown', 'On its own', 'Among the others', 'In a line', 'Checked a day later'];

// Notes a unit counts as known: on the staff of `clef`, learned to `lv` or more.
const pool = (clef) => (clef === 'bass' ? BASS : TREBLE).map((m) => nkOf(clef, m));
export const srKnown = (st, clef, lv = 3) => pool(clef).filter((nk) => srLevel(st, nk) >= lv);

// First placement from what the log already shows: a note with at least SEED_N answers on the piano without help,
// SEED_SHARE of them right first try, starts at level 4 (no names, no lit key). A unit whose skill is already
// Practiced on the map starts its notes at level 6: the map's own day checks keep an eye on it.
// Repeatable: notes that were already met keep their level. Returns the notes it placed.
export function srSeed(data, { practiced = () => false } = {}) {
  const st = srState(data), by = new Map();
  for (const e of data.log || []) {
    if (!e || typeof e.key !== 'string' || !(e.key.startsWith('staff:') || e.key.startsWith('bstaff:')) || e.mode === 'read' || e.kind === 'drill') continue;
    if (e.dep && e.dep.length) continue;
    if (!e.dep && (e.hints || e.again)) continue;
    const a = by.get(e.key) || []; a.push(e.first === 1); by.set(e.key, a);
  }
  const out = [];
  for (const u of SR_UNITS) {
    if (u.kind !== 'notes') continue;
    const done = practiced(u.skill);
    for (const m of u.notes) {
      const nk = nkOf(u.clef, m);
      if (st.n[nk]) continue;
      const a = (by.get(staffKey(u.clef, m)) || []).slice(-6);
      const good = a.length >= SREAD.SEED_N && a.filter(Boolean).length / a.length >= SREAD.SEED_SHARE - 1e-9;
      if (done) { st.n[nk] = { lv: 6, row: 0, bad: [], seed: 1 }; out.push(nk); } else if (good) { st.n[nk] = { lv: 4, row: 0, bad: [], seed: 1 }; out.push(nk); }
    }
  }
  return out;
}

// ---------- tasks ----------
const pick = (a, rnd) => a[Math.floor(rnd() * a.length) % a.length];
const step = (m) => (Math.floor(m / 12) - 5) * 7 + LETTER_PC.indexOf(pcOf(m)); // white keys only: 0 = C4
const fromStep = (s) => { const o = Math.floor(s / 7), l = ((s % 7) + 7) % 7; return (o + 5) * 12 + LETTER_PC[l]; };
export const srSteps = (a, b) => step(b) - step(a);

// A delayed check is due: the note waited since an earlier day (lv 5 with w < today).
const checkDue = (r, day) => r.lv === 5 && r.w != null && r.w < day;
// What a note task shows: 1 name + key, 2 name, 3 nothing. tmp = help that came back after a miss.
const shownLevel = (r) => Math.min(Math.max(1, r.lv || 1), r.tmp || 3, 3);

// The notes a unit works on now and the notes it may mix in.
function unitPools(st, u) {
  if (u.kind === 'notes') {
    const focus = [];
    for (const m of u.notes) {
      const nk = nkOf(u.clef, m), r = srNote(st, nk);
      focus.push(nk);
      if (r.lv < 3) break; // one note with help at a time: the next new note waits until this one stands on its own
    }
    const own = new Set(u.notes.map((m) => nkOf(u.clef, m)));
    const review = srKnown(st, u.clef, 4).filter((nk) => !own.has(nk));
    return { focus, review };
  }
  if (u.kind === 'mix' || u.kind === 'line') return { focus: [], review: (u.notes || TREBLE).map((m) => nkOf(u.clef, m)).filter((nk) => srLevel(st, nk) >= 3) };
  if (u.kind === 'clefs' || u.kind === 'grand') return { focus: [], review: [...srKnown(st, 'treble', 3), ...srKnown(st, 'bass', 3)] };
  return { focus: [], review: srKnown(st, u.clef || 'treble', 3) };
}

// The next task of a round. R = the round so far: { tasks: [task], day }. Returns a task:
//   { kind: 'note', nk, m, clef, hl, teach?, check?, intro? }   play the note
//   { kind: 'line', notes: [{ m, nk }], clef, focus }           play the notes left to right
//   { kind: 'dir', a, b, clef, ans: 'up' | 'down' | 'same' }   srAnswer with the buttons (or play the second note)
//   { kind: 'move', a, b, clef, what: 'repeat' | 'step' | 'skip', up }   the first key is lit: play the second
//   { kind: 'chord', ms, clef }                                 all at once
//   { kind: 'grand', m, clef }                                  one note on the grand staff
//   { kind: 'acc', ms, names, clef }                            one note with ♯ / ♭, or a sharp then its natural
//   { kind: 'keysig', key: 'G' | 'F', m, shown, name, clef }    the note as written, played in the key
// Drill tasks carry hl 2 while the drill's help is on (R.help), else 3.
export function srNext(data, unitId, R, rnd = Math.random) {
  const st = srState(data), u = srUnit(unitId), day = R.day || 0;
  const last = R.tasks[R.tasks.length - 1], prev = R.tasks[R.tasks.length - 2];
  const id = (t) => (t ? t.nk || (t.notes || []).map((x) => x.m).join('-') || [t.a && t.a.m, t.b && t.b.m, t.m, ...(t.ms || [])].join(',') : '');
  if (u.kind === 'piece') return pieceTask(R, rnd, last);
  if (R.check) return checkTask(st, u, R, rnd);
  if (SR_DRILLS.includes(u.kind)) return drillTask(st, u, R, rnd, last);
  const { focus, review } = unitPools(st, u);
  // delayed checks first: notes of this staff that waited since an earlier day, at most SREAD.CHECKS a round
  const checked = R.tasks.filter((t) => t.check).length;
  if (checked < SREAD.CHECKS) {
    const due = Object.keys(st.n).filter((nk) => checkDue(st.n[nk], day) && !R.tasks.some((t) => t.nk === nk) && (!u.clef || nkClef(nk) === u.clef));
    if (due.length) { const nk = pick(due, rnd); return { kind: 'note', nk, m: nkMidi(nk), clef: nkClef(nk), hl: 3, check: true }; }
  }
  // a new note is shown first with its name and its key
  const fresh = focus.find((nk) => !srLevel(st, nk));
  if (fresh && !R.tasks.some((t) => t.intro && t.nk === fresh)) return { kind: 'note', nk: fresh, m: nkMidi(fresh), clef: nkClef(fresh), hl: 1, teach: true, intro: true };
  const active = focus.filter((nk) => { const r = srNote(st, nk); return r.lv >= 1 && r.lv <= 5 && r.w == null; });
  const cands = [];
  for (const nk of active) cands.push([nk, srLevel(st, nk) <= 2 ? 4 : 3]);
  const share = active.some((nk) => srLevel(st, nk) >= 4) || !active.length ? 1 : 0.4;
  for (const nk of review) cands.push([nk, share]);
  if (u.kind === 'line') return lineTask(st, u.clef, null, review, rnd, last);
  // every note of the unit waits for tomorrow or is checked: the round goes on with all he knows on this staff, and lines
  if (!active.length && u.kind === 'notes') {
    const all = srKnown(st, u.clef, 3);
    for (const nk of all) if (!cands.some(([k]) => k === nk)) cands.push([nk, 1]);
    if (all.length >= 3 && R.tasks.length % 3 === 2) return lineTask(st, u.clef, null, all, rnd, last);
  }
  let list = cands.filter(([nk]) => nk !== id(last) && !(cands.length > 2 && nk === id(prev)));
  if (!list.length) list = cands;
  if (!list.length) { const nk = nkOf(u.clef || 'treble', 60); return { kind: 'note', nk, m: 60, clef: u.clef || 'treble', hl: Math.max(1, Math.min(3, srLevel(st, nk) || 1)) }; }
  // the mixed unit plays a short line every fourth task
  if (u.kind === 'mix' && R.tasks.length % 4 === 3 && review.length >= 3) return lineTask(st, u.clef, null, review, rnd, last);
  const total = list.reduce((a, [, w]) => a + w, 0);
  let x = rnd() * total, nk = list[0][0];
  for (const [k, w] of list) { x -= w; if (x <= 0) { nk = k; break; } }
  const r = srNote(st, nk);
  if (u.kind === 'clefs') {
    // in turns: two notes of one staff, then two of the other
    const want = Math.floor(R.tasks.length / 2) % 2 ? 'bass' : 'treble', own = list.filter(([k]) => nkClef(k) === want);
    if (own.length) nk = pick(own, rnd)[0];
  }
  if (r.lv === 5 && r.w == null) {
    const t = lineTask(st, nkClef(nk), nk, [...focus, ...review].filter((k) => srLevel(st, k) >= 3), rnd, last);
    if (t) return t;
  }
  return { kind: 'note', nk, m: nkMidi(nk), clef: nkClef(nk), hl: focus.includes(nk) || srNote(st, nk).tmp ? shownLevel(srNote(st, nk)) : 3 };
}

// A line of 3 or 4 notes by steps and skips through notes he knows (with `focus` inside when given).
function lineTask(st, clef, focus, known, rnd, last) {
  const ks = [...new Set(known.filter((nk) => nkClef(nk) === clef).map(nkMidi))].sort((a, b) => a - b);
  if (ks.length < 3) return focus ? null : { kind: 'note', nk: nkOf(clef, ks[0] || 60), m: ks[0] || 60, clef, hl: 3 };
  for (let tries = 0; tries < 30; tries++) {
    const n = 3 + (rnd() < 0.4 ? 1 : 0);
    let i = focus ? ks.indexOf(nkMidi(focus)) : Math.floor(rnd() * ks.length);
    if (i < 0) i = 0;
    const out = [ks[i]];
    while (out.length < n) {
      const d = pick([-2, -1, 1, 2, 1, -1, 0], rnd), j = i + d;
      if (j < 0 || j >= ks.length || (d === 0 && out.length > 1 && out[out.length - 1] === out[out.length - 2])) continue;
      i = j; out.push(ks[i]);
    }
    if (focus && !out.includes(nkMidi(focus))) continue;
    const t = { kind: 'line', clef, notes: out.map((m) => ({ m, nk: nkOf(clef, m) })), focus: focus || null, hl: 3 };
    if (last && last.kind === 'line' && last.notes.map((x) => x.m).join() === out.join()) continue;
    return t;
  }
  return { kind: 'line', clef, notes: ks.slice(0, 3).map((m) => ({ m, nk: nkOf(clef, m) })), focus: focus || null, hl: 3 };
}

// Reading drills. Help (hl 2) shows the srAnswer's words; it fades after three right in a row and comes back for two
// tasks after a miss (R.help, kept by srAnswer()).
const CHORDS = [[60, 64], [60, 67], [62, 65], [64, 67], [65, 69], [67, 71], [60, 64, 67], [62, 65, 69], [64, 67, 71], [65, 69, 72], [67, 71, 74], [69, 72, 76]];
const OCT_ALL = [...new Set([...TREBLE, ...BASS])].sort((a, b) => a - b); // the white keys a staff can show here
const ACC = [[66, 'F♯4'], [61, 'C♯4'], [70, 'B♭4'], [63, 'E♭4'], [68, 'G♯4'], [70, 'A♯4'], [61, 'D♭4']];
function drillTask(st, u, R, rnd, last) {
  const hl = R.help ? 2 : 3, clef = srClefOf(u, R.tasks.length);
  const known = srKnown(st, clef, 3).map(nkMidi);
  const ks = known.length >= 3 ? known : clef === 'bass' ? [53, 55, 57, 59, 60] : [60, 62, 64, 65, 67];
  const lo = Math.min(55, ...ks), hi = Math.max(79, ...ks);
  if (u.kind === 'dir' || u.kind === 'move') {
    for (let tries = 0; tries < 40; tries++) {
      const a = pick(ks, rnd);
      let d;
      if (u.span) d = (rnd() < 0.5 ? -1 : 1) * (u.span[0] - 1 + Math.floor(rnd() * (u.span[1] - u.span[0] + 1)));
      else if (u.kind === 'dir') d = pick([-4, -3, -2, -1, 0, 1, 2, 3, 4, 1, -1, 2, -2], rnd);
      else d = pick([0, 1, -1, 2, -2, 1, -1, 2, -2], rnd);
      const b = fromStep(step(a) + d);
      if (b < lo || b > hi) continue;
      if (u.kind === 'move' && !ks.includes(b) && Math.abs(step(b)) > 11) continue;
      if (last && last.a && last.a.m === a && last.b.m === b) continue;
      const t = { kind: u.kind, clef, a: { m: a }, b: { m: b }, hl };
      if (u.kind === 'dir') t.ans = d > 0 ? 'up' : d < 0 ? 'down' : 'same';
      else if (u.span) { t.what = 'interval'; t.n = Math.abs(d) + 1; t.up = d > 0; } else { t.what = d === 0 ? 'repeat' : Math.abs(d) === 1 ? 'step' : 'skip'; t.up = d > 0; }
      return t;
    }
  }
  if (u.kind === 'octs') {
    // one note name in 2 octaves (3 once the first tasks went right), left to right, up or down; the notes he knows first
    const all = [...srKnown(st, 'treble', 3), ...srKnown(st, 'bass', 3)].map(nkMidi);
    const base = all.length >= 4 ? all : [60, 62, 64, 65, 67, 53, 55, 57, 59];
    const wide = R.tasks.length >= 3 && !R.help;
    for (let tries = 0; tries < 40; tries++) {
      const pc = pcOf(pick(base, rnd)), have = OCT_ALL.filter((m) => pcOf(m) === pc);
      if (have.length < 2) continue;
      const n = wide && have.length >= 3 && rnd() < 0.5 ? 3 : 2, at = Math.floor(rnd() * (have.length - n + 1)), ms = have.slice(at, at + n);
      if (rnd() < 0.5) ms.reverse();
      if (last && last.ms && last.ms.join() === ms.join()) continue;
      return { kind: 'octs', ms, hl };
    }
    return { kind: 'octs', ms: [60, 72], hl };
  }
  if (u.kind === 'two') {
    // a treble note and a bass note struck together (never the same key twice)
    const tr = srKnown(st, 'treble', 3).map(nkMidi), bs = srKnown(st, 'bass', 3).map(nkMidi);
    const T = tr.length >= 3 ? tr : [60, 62, 64, 65, 67, 69], B = bs.length >= 3 ? bs : [48, 50, 52, 53, 55, 57, 59];
    for (let tries = 0; tries < 40; tries++) {
      const a = pick(T, rnd), b = pick(B, rnd);
      if (a === b || (last && last.ms && last.ms.join() === [b, a].sort((x, y) => x - y).join())) continue;
      return { kind: 'two', ms: [a, b].sort((x, y) => x - y), parts: [{ m: b, clef: 'bass' }, { m: a, clef: 'treble' }], hl };
    }
    return { kind: 'two', ms: [48, 64], parts: [{ m: 48, clef: 'bass' }, { m: 64, clef: 'treble' }], hl };
  }
  if (u.kind === 'chord') {
    const can = CHORDS.filter((c) => c.every((m) => ks.includes(m) || m <= 72));
    let c = pick(can.length ? can : CHORDS, rnd);
    if (last && last.ms && last.ms.join() === c.join()) c = pick(CHORDS, rnd);
    return { kind: 'chord', ms: c, clef, hl };
  }
  if (u.kind === 'grand') {
    const all = [...srKnown(st, 'treble', 3), ...srKnown(st, 'bass', 3)];
    const list = (all.length >= 4 ? all : ['t60', 't62', 't64', 't67', 'b59', 'b57', 'b55', 'b53']).filter((nk) => !last || nk !== last.nk);
    const nk = pick(list, rnd);
    return { kind: 'grand', nk, m: nkMidi(nk), clef: nkClef(nk), hl };
  }
  if (u.kind === 'acc') {
    // one in four: a sharp, then the same note with a natural in the same bar
    if (rnd() < 0.25) { const [m, name] = pick(ACC.filter(([, n]) => /♯/.test(n)), rnd); return { kind: 'acc', ms: [m, m - 1], names: [name, name[0] + '♮' + name.slice(-1)], clef, hl }; }
    let [m, name] = pick(ACC, rnd);
    if (last && last.names && last.names[0] === name) [m, name] = pick(ACC, rnd);
    return { kind: 'acc', ms: [m], names: [name], clef, hl };
  }
  // key signature: G major (F♯), F major (B♭), G minor (B♭ E♭) or D minor (B♭); half of the tasks are a note the
  // signature changes
  const key = pick(u.keys || ['G', 'F'], rnd), K = SR_KEYS[key], alt = K.alt, plain = K.plain.filter((m) => !alt.includes(m));
  const shown = rnd() < 0.5 ? pick(alt, rnd) : pick(plain, rnd), m = alt.includes(shown) ? shown + K.d : shown;
  return { kind: 'keysig', key, shown, m, name: noteName(m, K.d < 0 ? 'flat' : 'sharp'), clef, hl };
}

// ---- Notes from your piece (0.45.0) ----
// The notes of a piece that the attempt engine flags: wrong keys in 2+ of the last attempts (trouble().notes), a hint
// asked (hintSpots), a long pause before them (hesBeats). T = trouble() merged over the hands, bs = bars(song).
// Only white keys that sit on the staff of their hand (RH treble, LH bass; C4 either) can be read, the rest is left out.
// Returns { song, notes: [{ m, clef, w }] } with w = how many times the spots named the note, most first.
export function srPiecePool(song, T, bs) {
  const w = new Map(), eps = 1e-3;
  const add = (m, h, n) => {
    const clef = h === 'L' ? 'bass' : h === 'R' ? 'treble' : m >= 60 ? 'treble' : 'bass';
    if (!(clef === 'bass' ? BASS : TREBLE).includes(m)) return;
    const k = clef[0] + m;
    w.set(k, (w.get(k) || 0) + (n || 1));
  };
  const at = (t, n) => { for (const x of song.notes) if (Math.abs(x.t - t) < eps) add(x.m, x.h, n); };
  for (const x of (T && T.notes) || []) { const hit = song.notes.find((y) => y.m === x.midi && Math.abs(y.t - x.at) < eps); add(x.midi, hit && hit.h, x.n); }
  for (const x of (T && T.hesBeats) || []) at(x.at, x.n);
  for (const x of (T && T.hintSpots) || []) {
    const b = bs[x.bar];
    if (!b) continue;
    for (const y of song.notes) if (y.t >= b.t - eps && y.t < b.t + b.len - eps && Math.floor(y.t - b.t + eps) + 1 === x.beat) add(y.m, y.h, x.n);
  }
  const notes = [...w].map(([k, n]) => ({ m: +k.slice(1), clef: k[0] === 'b' ? 'bass' : 'treble', w: n })).sort((a, b) => b.w - a.w || a.m - b.m);
  return { song: song.id, notes };
}
// The notes of the fragment in work (thread G): white keys that sit on the staff of their hand, each at the weight the
// attempt engine's pool gives a single flagged note (so trouble spots still come first when the two are merged).
// Returns [{ m, clef, w }], the keys of the bars [from, to) with w = times played / 4 (min 0.25).
export function srFragPool(song, from, to, bs) {
  const w = new Map(), eps = 1e-3;
  const a = bs[Math.min(from, bs.length - 1)], z = bs[Math.min(to, bs.length) - 1];
  if (!a || !z) return [];
  for (const x of song.notes) {
    if (x.t < a.t - eps || x.t >= z.t + z.len - eps) continue;
    const clef = x.h === 'L' ? 'bass' : x.h === 'R' ? 'treble' : x.m >= 60 ? 'treble' : 'bass';
    if (!(clef === 'bass' ? BASS : TREBLE).includes(x.m)) continue;
    const k = clef[0] + x.m;
    w.set(k, (w.get(k) || 0) + 1);
  }
  return [...w].map(([k, n]) => ({ m: +k.slice(1), clef: k[0] === 'b' ? 'bass' : 'treble', w: Math.max(0.25, n / 4) })).sort((p, q) => q.w - p.w || p.m - q.m);
}
// Tasks of the piece unit: single notes on the grand staff, every fourth task a new short line of 3 or 4 notes that is
// never in the piece's order (no run up or down the staff, shuffled). R.pool = [{ m, clef, w }]. A line takes notes of one
// staff; with fewer than 3 flagged notes there the neighbours on the staff fill it up.
function pieceTask(R, rnd, last) {
  const pool = (R.pool && R.pool.length ? R.pool : [{ m: 60, clef: 'treble', w: 1 }]), hl = R.help ? 2 : 3, i = R.tasks.length;
  const draw = (list) => { let x = rnd() * list.reduce((a, o) => a + o.w, 0); for (const o of list) { x -= o.w; if (x <= 0) return o; } return list[0]; };
  if (i % 4 === 3) {
    const clefs = ['treble', 'bass'].filter((c) => pool.some((o) => o.clef === c)).sort((a, b) => pool.filter((o) => o.clef === b).length - pool.filter((o) => o.clef === a).length), clef = clefs[0];
    const own = [...new Set(pool.filter((o) => o.clef === clef).map((o) => o.m))], range = clef === 'bass' ? BASS : TREBLE;
    const near = [];
    for (const m of own) for (const d of [-1, 1, -2, 2]) { const x = fromStep(step(m) + d); if (range.includes(x) && !own.includes(x) && !near.includes(x)) near.push(x); }
    const ms = [...own, ...near.slice(0, Math.max(0, 4 - own.length))];
    if (ms.length >= 3) {
      const n = ms.length >= 4 && rnd() < 0.5 ? 4 : 3;
      for (let tries = 0; tries < 40; tries++) {
        const pickd = [...ms].sort(() => rnd() - 0.5).slice(0, n);
        const up = pickd.every((m, j) => !j || m > pickd[j - 1]), down = pickd.every((m, j) => !j || m < pickd[j - 1]);
        if (up || down) continue;
        if (last && last.kind === 'line' && last.notes.map((x) => x.m).join() === pickd.join()) continue;
        return { kind: 'line', clef, notes: pickd.map((m) => ({ m, nk: nkOf(clef, m) })), focus: null, hl: 3, piece: true };
      }
    }
  }
  const list = pool.filter((o) => pool.length < 2 || !last || last.m !== o.m || last.clef !== o.clef);
  const o = draw(list.length ? list : pool);
  return { kind: 'grand', nk: nkOf(o.clef, o.m), m: o.m, clef: o.clef, hl, piece: true };
}

// A check run of a session (first tries, no help): notes of the unit that stand on their own, else its drill.
function checkTask(st, u, R, rnd) {
  if (SR_DRILLS.includes(u.kind)) return drillTask(st, u, { ...R, help: false }, rnd, R.tasks[R.tasks.length - 1]);
  const own = u.kind === 'notes' ? u.notes.map((m) => nkOf(u.clef, m)) : unitPools(st, u).review;
  const left = own.filter((nk) => !R.tasks.some((t) => t.nk === nk));
  const nk = pick(left.length ? left : own.length ? own : [nkOf(u.clef || 'treble', 60)], rnd);
  return { kind: 'note', nk, m: nkMidi(nk), clef: nkClef(nk), hl: 3, cold: true };
}

// The keys a task wants, in order (a line: one after the other; a chord: together; dir: none, buttons srAnswer).
export function srKeys(t) {
  if (t.kind === 'line') return t.notes.map((x) => x.m);
  if (t.kind === 'chord' || t.kind === 'two' || t.kind === 'octs') return [...t.ms];
  if (t.kind === 'acc') return [...t.ms];
  if (t.kind === 'move' || t.kind === 'dir') return [t.b.m];
  return [t.m];
}
// Dependence of an srAnswer for the attempt log (skills.js reads it): taught, name shown, drill help, second try.
export function srDep(t, again = false) {
  const d = [];
  if (again) d.push('again');
  if (t.hl === 1) d.push('teach'); else if (t.hl === 2) d.push('hint');
  return d;
}
// The attempt key: single staff notes share the Read notes keys (staff:<midi>), a line is a phrase.
export function srKey(t) {
  if (t.kind === 'note' || t.kind === 'grand') return staffKey(t.clef, t.m);
  if (t.kind === 'line') return 'phrase:' + t.notes.map((x) => x.m).join('-');
  if (t.kind === 'chord') return 'schord:' + t.ms.join('-');
  if (t.kind === 'two') return 'stwo:' + t.ms.join('-');
  if (t.kind === 'octs') return 'soct:' + t.ms.join('-');
  if (t.kind === 'acc') return 'sacc:' + t.ms.join('-');
  if (t.kind === 'keysig') return 'skey:' + t.key + t.m;
  return 's' + t.kind + ':' + t.a.m + '-' + t.b.m;
}

// Stores an srAnswer. ok = right first try (no wrong key, no help asked). Updates the note's stage and the drill help.
// Returns { up, down, lv } for the note the task was about (null for drills) so the screen can say it.
export function srAnswer(data, t, { ok, day = 0, now = 0, R = null } = {}) {
  const st = srState(data);
  if (SR_DRILLS.includes(t.kind)) {
    if (R) {
      R.streak = ok ? (R.streak || 0) + 1 : 0;
      if (!ok) R.helpLeft = 2; else if (R.helpLeft) R.helpLeft--;
      if (R.streak >= 3) R.faded = true;
      R.help = R.helpLeft > 0 || (!R.faded && !!R.help);
    }
    return null;
  }
  const nk = t.kind === 'line' ? t.focus : t.nk;
  if (!nk) return null;
  const r = { ...srNote(st, nk) };
  r.bad = [...(r.bad || [])];
  r.t = now;
  let up = false, down = false;
  if (t.check) {
    // the delayed check: right without help on a later day = level 6, a miss = back to level 3
    if (ok) { r.lv = 6; up = true; } else { r.lv = 3; down = true; }
    r.row = 0; r.bad = []; delete r.w; delete r.tmp;
  } else if (t.cold) {
    if (!ok) { r.tmp = 2; if (r.lv >= 4) { r.lv = 3; down = true; } }
  } else if (t.kind === 'line' && r.lv === 5) {
    if (ok) { r.row = (r.row || 0) + 1; if (r.row >= SREAD.NEED[5]) { r.w = day; r.row = 0; up = true; } } else { r.row = 0; r.bad.push(1); if (r.bad.slice(-3).filter(Boolean).length >= 2) { r.lv = 4; r.bad = []; down = true; } }
  } else if (t.kind === 'line') {
    return null; // a line of notes he knows: logged, no stage changes
  } else {
    const lv = r.lv || 1;
    if (!r.lv) r.lv = 1;
    if (ok) {
      r.bad.push(0);
      delete r.tmp; // help that came back is gone again after one right srAnswer
      if (lv >= 5 || r.w != null) { /* in lines, waiting or checked: a single note does not move it */ } else if (t.hl >= Math.min(lv, 3) || lv === 1) {
        r.row = (r.row || 0) + 1;
        if (r.row >= SREAD.NEED[lv]) { r.lv = lv + 1; r.row = 0; r.bad = []; up = true; }
      }
    } else {
      r.row = 0; r.bad.push(1);
      r.tmp = lv >= 3 ? 2 : 1; // the next time it shows the name (or the key) again
      if (lv >= 6) { r.lv = 4; r.bad = []; down = true; } else if (r.w != null) { delete r.w; r.lv = 4; r.bad = []; down = true; } else if (lv >= 2 && r.bad.slice(-3).filter(Boolean).length >= 2) { r.lv = Math.max(2, lv - 1); r.bad = []; down = lv > 2; }
    }
  }
  r.bad = r.bad.slice(-6);
  st.n[nk] = r;
  return { nk, up, down, lv: r.lv };
}

// End of a round: the kind's history (help-free share), and for a drill unit the log entry the skill map reads
// ({ kind: 'drill', key: 'sread:<kind>', n, ok }). res = [{ ok, dep: [...] }].
export function srFinish(data, unitId, res, now = 0) {
  const st = srState(data), u = srUnit(unitId), own = res.filter((r) => !(r.dep && r.dep.length));
  const ok = own.filter((r) => r.ok).length, share = own.length ? ok / own.length : 0;
  const dk = srDK(u), k = st.k[dk] || { n: 0, best: 0, hist: [] };
  st.k[dk] = { n: k.n + 1, best: Math.max(k.best || 0, Math.round(share * 100) / 100), hist: [...(k.hist || []), Math.round(share * 100) / 100].slice(-8) };
  const entry = SR_DRILLS.includes(u.kind) ? { t: now, kind: 'drill', key: 'sread:' + dk, n: own.length, ok, bpm: 0, mode: 'sread' } : null;
  return { n: own.length, ok, share, entry };
}
// Tries of a check round (0.100.1): a drill unit is judged by a whole round of 10, a note unit by n first tries.
export const srCheckLen = (unitId, n = 3) => { const u = srUnit(unitId); return u && SR_DRILLS.includes(u.kind) ? SREAD.DRILL_N : Math.max(2, n || 3); };
// Help at the start of a drill round: on until a round of this kind went at least 80 % without help.
export const srDrillHelp = (data, kind) => !((srState(data).k[kind] || {}).best >= 0.8);

// The attempt for data.log.
export function srAttempt({ t, now, ms = 0, errs = 0, wrong = [], again = false, skipped = false }) {
  const dep = srDep(t, again), keys = srKeys(t);
  return { t: now, kind: t.kind === 'line' || t.kind === 'octs' ? 'phrase' : t.kind === 'chord' || t.kind === 'two' ? 'chord' : 'note', key: srKey(t), mode: 'sread', hl: t.check || t.cold ? 6 : t.kind === 'line' ? 5 : t.hl, exp: t.kind === 'chord' || t.kind === 'two' ? [keys] : keys.map((m) => [m]), exact: 1,
    ms: Math.round(ms), errs, hints: t.hl <= 2 ? 1 : 0, listens: 0, again: again ? 1 : 0, ...(dep.length ? { dep } : {}), skip: skipped ? 1 : 0, first: !errs && !skipped && t.hl >= 3 ? 1 : 0, wrong, keys: [] };
}

// Where the course is: per unit { id, t, skill, state: 'done' | 'now' | 'open' | 'lock', got, of }.
// skillState(id) = the map state ('', I, P, R); ready(skill) = prerequisites Practiced.
export function srCourse(data, { skillState = () => '', ready = () => true } = {}) {
  const st = srState(data);
  let now = null;
  return SR_UNITS.map((u) => {
    const s = skillState(u.skill), done = s === 'P' || s === 'R', open = ready(u.skill);
    const notes = u.kind === 'notes' ? u.notes.map((m) => nkOf(u.clef, m)) : [];
    const got = notes.filter((nk) => srLevel(st, nk) >= 4).length;
    let state = done ? 'done' : open ? 'open' : 'lock';
    if (state === 'open' && !now) { now = u.id; state = 'now'; }
    return { id: u.id, t: u.t, skill: u.skill, kind: u.kind, state, got, of: notes.length, notes: notes.map((nk) => ({ nk, name: noteName(nkMidi(nk)), lv: srLevel(st, nk) })) };
  });
}
// The unit to start: the first open one that is not Practiced, else the last one.
export function srCurrent(data, opts) {
  const v = srCourse(data, opts);
  return (v.find((x) => x.state === 'now') || v.find((x) => x.state !== 'done') || v[v.length - 1]).id;
}

// Backup and Restore: per note the higher level wins (a waiting note keeps its day), explanations: the earliest time.
export function mergeSread(a, b) {
  const ok = (o) => o && typeof o === 'object' && !Array.isArray(o);
  if (!ok(a) || !ok(b)) return ok(a) ? a : ok(b) ? b : null;
  const n = {};
  for (const k of new Set([...Object.keys(a.n || {}), ...Object.keys(b.n || {})])) {
    if (!/^[tb]\d{2,3}$/.test(k)) continue;
    const x = (a.n || {})[k], y = (b.n || {})[k];
    n[k] = !x ? y : !y ? x : (y.lv || 0) > (x.lv || 0) || ((y.lv || 0) === (x.lv || 0) && (y.t || 0) > (x.t || 0)) ? y : x;
  }
  const intro = { ...(b.intro || {}) };
  for (const [k, t] of Object.entries(a.intro || {})) intro[k] = intro[k] ? Math.min(intro[k], t) : t;
  const k = { ...(b.k || {}) };
  for (const [kk, x] of Object.entries(a.k || {})) if (!k[kk] || (x.n || 0) > (k[kk].n || 0)) k[kk] = x;
  return { v: 1, n, intro, k };
}

// Words for a wrong key on the staff: "One step too high: you played E4, the note is D4".
// wantName = the name the staff shows (0.100.1: a written D♭4 was called C♯4 here and D♭4 right after).
export function srWrongText(want, got, wantName = noteName(want)) {
  const a = step(want), b = step(got);
  const blackGot = !LETTER_PC.includes(pcOf(got)), blackWant = !LETTER_PC.includes(pcOf(want));
  if (blackGot || blackWant) return `You played ${noteName(got)}. The note is ${wantName}`;
  const d = b - a, k = Math.abs(d);
  const words = k === 7 ? 'An octave' : k === 1 ? 'One step' : k + ' steps';
  return `${words} too ${d > 0 ? 'high' : 'low'}: you played ${noteName(got)}, the note is ${wantName}`;
}
