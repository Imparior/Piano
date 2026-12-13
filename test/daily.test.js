// Daily lessons from all courses (0.34.0, Viktor 2026-12-12, sections 5, 6 and 9 of "teach from absolute zero"):
// lengths 15 / 20 / 30 / 45 / 60 (10 kept), sections in his order, staff and rhythm in every lesson, a check without
// help, the piece lesson as the music; skills judged apart; no dead ends; old records still read. Synthetic learners only.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';
import { LESSON_SONGS, WARMUPS, DRILLS, CIRCLE } from '../js/songs/lessonsongs.js';

const SONGS = [SHCHEDRYK, ...LESSON_SONGS, ...WARMUPS, ...CIRCLE, ...DRILLS];
const H = 3600000, D = 24 * H;
const T0 = Date.UTC(2027, 0, 4, 15);
const LENGTHS = [15, 20, 30, 45, 60];
const ALL = E.DRILLS_ALL;
const MODE = { notes: 'n', rhythm: 'r', recall: 'c', perf: 'p' };
const sum = (s) => s.parts.reduce((a, p) => a + p.min, 0);
const plan = (data, prog, minutes, o = {}) => E.buildSession({ data, prog, songs: SONGS, minutes, now: o.now || T0, drills: ALL, ...o });
const sec = (s, k) => s.parts.find((p) => p.part === 'tech' && p.sec === k);
const seeded = (n) => () => ((n = (n * 16807) % 2147483647) / 2147483647);

// a song run as the app records it (progress schema 2: per-bar summaries + the log)
function run(prog, id, from, to, { hands = 'B', mode = 'notes', errs = 0, t }) {
  prog.log.push({ t, song: id, range: from + '-' + to, hands, mode, errs, tempo: 80 });
  const s = (prog.songs[id] = prog.songs[id] || { last: 0, ranges: {}, bars: {} });
  for (let b = from; b < to; b++) {
    const h = (s.bars[b] = s.bars[b] || {}), m = (h[hands] = h[hands] || {}), x = (m[MODE[mode]] = m[MODE[mode]] || { runs: 0, clean: 0, errs: 0, streak: 0, last: 0 });
    x.runs++; x.errs += errs; x.last = t;
    if (!errs) { x.clean++; x.streak++; } else x.streak = 0;
  }
}
// Viktor-like (synthetic, never his data): finds the white keys by name and in octave 4, plays Shchedryk bars 1-12 with
// both hands from memory and bars 13-16 with the notes, cannot read the staff and has no rhythm on record.
function uneven({ more = true } = {}) {
  const data = E.emptyData(), prog = E.emptyProgress();
  let t = T0 - 3 * D;
  const ans = (key, ok = true) => { t += 5000; data.log.push({ t, kind: E.kindOf(key), key, mode: 'practice', ms: 1300, errs: ok ? 0 : 1, hints: 0, again: 0, skip: 0, first: ok ? 1 : 0, wrong: [], keys: [] }); E.recordAnswer(data.items, key, { first: ok, ms: 1300, errs: ok ? 0 : 1, hints: 0, dep: [] }, t); };
  for (let i = 0; i < 30; i++) ans('note:' + [0, 2, 4, 5, 7, 9, 11][i % 7]);
  for (let i = 0; i < 20; i++) ans('pitch:' + [60, 62, 64, 65, 67, 69, 71, 72][i % 8]);
  for (let k = 0; k < 6; k++) run(prog, 'shchedryk', 0, 12, { mode: 'notes', errs: k < 2 ? 2 : 0, t: (t += 60000) });
  for (let k = 0; k < 4; k++) run(prog, 'shchedryk', 0, 12, { mode: 'recall', t: (t += 60000) });
  if (more) for (let k = 0; k < 3; k++) run(prog, 'shchedryk', 12, 16, { mode: 'notes', errs: k ? 0 : 1, t: (t += 60000) });
  E.seedSkills(data, { prog, songs: SONGS, now: t });
  return { data, prog, t };
}

test('every length adds up and has the lesson\'s parts: review, keys, staff, rhythm, check, the piece', () => {
  const learners = { 'brand new': { data: E.emptyData(), prog: E.emptyProgress() }, uneven: uneven() };
  for (const [who, L] of Object.entries(learners)) for (const m of [10, ...LENGTHS]) {
    const s = plan(L.data, L.prog, m, { now: T0 + 2 * H });
    const what = who + ' ' + m + ' min: ' + JSON.stringify(s.parts.map((p) => [p.part, p.sec, p.skill, p.min]));
    assert.equal(s.min, m, what);
    assert.equal(sum(s), m, what);
    assert.ok(s.parts.every((p) => p.min >= 1), what);
    assert.ok(sec(s, 'read') && sec(s, 'read').track === 'rd', 'staff in every lesson: ' + what);
    assert.ok(sec(s, 'rhythm') && sec(s, 'rhythm').track === 'rh', 'rhythm in every lesson: ' + what);
    assert.ok(sec(s, 'notes'), 'the keys block: ' + what);
    if (m >= 15) assert.ok(s.parts.some((p) => p.part === 'check' && p.items.length), 'a check without help: ' + what);
    const last = s.parts[s.parts.length - 1];
    assert.ok(last.part === 'piece' && last.ladder && last.ladder.steps.length, 'the piece lesson is the music: ' + what);
    // one button: every block can run (runs from its part), nothing to pick
    for (const p of s.parts) assert.ok(E.partRuns(p, { data: L.data, songs: SONGS, prog: L.prog }).length > 0, 'no runs for ' + p.part + ' ' + (p.skill || '') + ': ' + what);
    // the order of his example: review, keys, staff, rhythm, hands, check, piece
    const RANK = ['cold', 'notes', 'read', 'rhythm', 'hands', 'check', 'piece'];
    const order = s.parts.map((p) => (p.part === 'tech' ? p.sec : p.part));
    assert.deepEqual(order, [...order].sort((a, b) => RANK.indexOf(a) - RANK.indexOf(b)), what);
    // longer lessons give every part more time, never less
    if (m > 15) { const shorter = plan(L.data, L.prog, LENGTHS[LENGTHS.indexOf(m) - 1], { now: T0 + 2 * H }); assert.ok(last.min >= shorter.parts[shorter.parts.length - 1].min, 'piece minutes grow: ' + what); }
  }
  // Viktor's 30-minute example: 3 warm-up, 5 notes (4 + the 1-minute check), 5 staff, 5 rhythm, 3 hands, 9 the piece
  assert.deepEqual(E.SESSION_PARTS[30], { warm: 3, notes: 4, read: 5, rhythm: 5, hands: 3, check: 1, piece: 9 });
  for (const m of LENGTHS) assert.ok(E.SESSION_LENGTHS.includes(m));
  assert.ok(E.SESSION_LENGTHS.includes(10), 'the quick 10 min of earlier versions still works');
});

test('a brand-new learner: keys from the black key groups, the staff from C4, rhythm from the pulse, the first line of a piece', () => {
  const s = plan(E.emptyData(), E.emptyProgress(), 20);
  assert.ok(!s.parts.some((p) => p.part === 'cold'), 'nothing to review yet');
  assert.equal(sec(s, 'notes').skill, 'kb.grp');
  assert.equal(sec(s, 'read').skill, 'rd.tr.c4');
  assert.equal(sec(s, 'rhythm').skill, 'rh.pulse');
  assert.equal(sec(s, 'read').drill.kind, 'sread', 'the Staff course explains first (intro cards, then help that fades)');
  assert.equal(sec(s, 'rhythm').drill.kind, 'rcourse', 'the rhythm course starts with listening and repeating');
  assert.equal(sec(s, 'notes').drill.kind, 'keys', 'the keyboard course shows each key first');
  // new material comes with its explanation: these blocks are marked New on Today
  const rows = E.planRows(s, { songs: SONGS, data: {} });
  assert.deepEqual(rows.filter((r) => r.part === 'tech').map((r) => r.role), ['New', 'New', 'New']);
  assert.equal(rows.find((r) => r.part === 'check').tag, 'Check');
  // the warm-up minutes go to the keys block when there is nothing to review: the lesson starts on the keyboard
  assert.equal(sec(s, 'notes').min, E.SESSION_PARTS[20].notes + E.SESSION_PARTS[20].warm);
});

test('an uneven learner like Viktor: Shchedryk from memory opens nothing on the staff or in rhythm', () => {
  const { data, prog, t } = uneven();
  E.syncSkills(data, { prog, songs: SONGS, now: t });
  // the piece and the keys count where they belong
  assert.ok(E.isPracticed(data, 'kb.white'), 'white keys by name');
  assert.ok(['I', 'P'].includes(E.skillState(data, 're.shch.1-12')), 'Shchedryk bars 1-12');
  // nothing on the staff or in rhythm moved: success in one skill never stands for another
  for (const k of E.SKILLS.filter((x) => x.track === 'rd' || x.track === 'rh')) assert.ok(!E.isPracticed(data, k.id), k.id + ' ' + E.skillState(data, k.id));
  const areas = Object.fromEntries(E.areaReport(data).map((a) => [a.id, a]));
  for (const a of ['treble', 'bass', 'intervals', 'pulse', 'duration', 'timing']) assert.equal(areas[a].P + areas[a].R, 0, a);
  assert.ok(areas.names.P >= 1);
  for (const m of LENGTHS) {
    const s = plan(data, prog, m, { now: t + D });
    const what = m + ' min: ' + JSON.stringify(s.parts.map((p) => [p.part, p.sec, p.skill, p.min]));
    // the staff and rhythm start at the start, and get more time than the keys he already finds
    assert.equal(sec(s, 'read').skill, 'rd.tr.c4', what);
    assert.equal(sec(s, 'rhythm').skill, 'rh.pulse', what);
    const keys = sec(s, 'notes') ? sec(s, 'notes').min : 0;
    assert.ok(sec(s, 'read').min + sec(s, 'rhythm').min > keys, what);
    if (m >= 20) assert.ok(sec(s, 'read').min >= E.SESSION_PARTS[m].read && Math.max(sec(s, 'read').min, sec(s, 'rhythm').min) > E.SESSION_PARTS[m].rhythm - 1, what);
    // the piece goes on where he is: the lesson's new bars start after what he plays from memory
    const piece = s.parts[s.parts.length - 1];
    assert.equal(piece.song, 'shchedryk', what);
    assert.ok(piece.from >= 12 || piece.ladder.kind === 'front', 'not from bar 1 again: ' + piece.from + ' ' + piece.ladder.kind);
  }
});

test('success in one track never opens hard tasks in another: prerequisites stay inside the track (or point to basics)', () => {
  for (const s of E.SKILLS) for (const id of s.needs) {
    const n = E.skillOf(id);
    // reading needs reading only; rhythm up to step 3 rhythm only; nothing needs a piece
    if (s.track === 'rd' || (s.track === 'rh' && s.step <= 3)) assert.equal(n.track, s.track, s.id + ' needs ' + id);
    if (s.track === 'kb') assert.ok(n.track === 'kb' || (n.track === 'ha' && n.step <= 1), s.id + ' needs ' + id);
    if (s.track !== 're') assert.ok(n.track !== 're', s.id + ' needs a piece');
  }
  // every row is in at most one of the twelve areas, and every area is on the map
  const seen = new Map();
  for (const a of E.SKILL_AREAS) for (const id of a.ids) { assert.ok(E.skillOf(id), id); assert.ok(!seen.has(id), id + ' in ' + seen.get(id) + ' and ' + a.id); seen.set(id, a.id); }
  assert.equal(E.SKILL_AREAS.length, 12);
  // everything Practiced except Reading and Rhythm: the session still starts both at their first step
  const data = { skills: Object.fromEntries(E.SKILLS.filter((k) => k.track !== 'rd' && k.track !== 'rh').map((k) => [k.id, { s: 'P', p: T0 - D, ok: 0, d: E.dayOf(T0 - D, 0), t: T0 - D }])) };
  const s = plan(data, E.emptyProgress(), 30);
  assert.equal(sec(s, 'read').skill, 'rd.tr.c4');
  assert.equal(sec(s, 'rhythm').skill, 'rh.pulse');
});

test('hinted work is never mastery: keys, staff and rhythm course entries with help count for nothing', () => {
  const mk = (dep) => {
    const data = E.emptyData();
    let t = T0;
    // keyboard course: C D E F G in octave 4, rounds of 5, right first try every time
    for (let r = 0; r < 4; r++) for (const m of [60, 62, 64, 65, 67, 60, 62, 64, 65, 67]) data.log.push({ t: (t += 4000), kind: 'note', key: 'pitch:' + m, mode: 'keys', lv: dep.length ? 1 : 4, rd: T0 + r * 600000, ms: 1200, errs: 0, hints: 0, again: 0, skip: 0, first: 1, wrong: [], keys: [m], dep });
    // staff course: C4 D4 E4 on the staff, played on the piano
    for (let r = 0; r < 4; r++) for (const m of [60, 62, 64, 62, 60, 64]) data.log.push({ t: (t += 4000), kind: 'staff', key: 'staff:' + m, mode: 'sread', hl: dep.length ? 1 : 3, ms: 1500, errs: 0, hints: 0, again: 0, skip: 0, first: 1, wrong: [], keys: [m], dep });
    E.syncSkills(data, { prog: E.emptyProgress(), songs: SONGS, now: t });
    return data;
  };
  for (const dep of [['teach'], ['hint']]) {
    const data = mk(dep);
    for (const id of ['kb.c4g4', 'rd.tr.c4']) assert.ok(!E.isPracticed(data, id), id + ' Practiced from ' + dep + ' answers');
  }
  const own = mk([]);
  assert.ok(E.isPracticed(own, 'kb.c4g4'), 'the same answers without help: Practiced');
  assert.ok(E.isPracticed(own, 'rd.tr.c4'));
});

test('never new bars, new keys and a new rhythm at once: a lesson with new bars repeats learned rhythms', () => {
  // rhythm course: the pulse is learned, quarters are next (a new exercise)
  const base = uneven({ more: false }); // bars 13-16 not played yet: today's lesson brings them
  const data = base.data;
  data.rc = { seeded: 1, ex: { pulse: { step: 3, bpm: 60, n: 4, pass: 4, fail: 0, learned: T0 - 2 * D, t: T0 - 2 * D } }, intro: {} };
  const s = plan(data, base.prog, 30, { now: base.t + D });
  const piece = s.parts[s.parts.length - 1];
  assert.ok(piece.ladder.steps.some((x) => x.id === 'new'), 'the piece lesson has new bars: ' + piece.ladder.steps.map((x) => x.id));
  const rh = sec(s, 'rhythm');
  if (rh.src !== 'piece') {
    assert.ok(rh.calm, 'the rhythm block is calm');
    const runs = E.partRuns(rh, { data, songs: SONGS, prog: base.prog });
    assert.ok(runs.every((r) => r.type !== 'rc' || r.pick === 'review' || r.check), JSON.stringify(runs));
  }
  // new keys, chords or hand skills (not started) never come more than NEW_MAX a lesson, the new bars counted
  for (const m of LENGTHS) for (const L of [{ data: E.emptyData(), prog: E.emptyProgress() }, base]) {
    const x = plan(L.data, L.prog, m, { now: base.t + D });
    const nb = x.parts[x.parts.length - 1].ladder.steps.some((y) => y.id === 'new') ? 1 : 0;
    const fresh = x.parts.filter((p) => p.part === 'tech' && (p.sec === 'notes' || p.sec === 'hands') && p.src !== 'piece' && !E.skillState(L.data, p.skill)).length;
    assert.ok(fresh + nb <= Math.max(E.NEW_MAX[m], nb), m + ' min: ' + fresh + ' new + ' + nb);
  }
});

test('no dead ends: random states of the map always give a lesson that runs, with staff and rhythm', () => {
  const rnd = seeded(7);
  for (let k = 0; k < 120; k++) {
    const data = { ...E.emptyData(), skills: {} };
    for (const s of E.SKILLS) { const r = rnd(); if (r < 0.35) data.skills[s.id] = { s: 'P', i: T0 - 9 * D, p: T0 - 8 * D, ok: 0, d: E.dayOf(T0 - 8 * D, 0), t: T0 - 8 * D }; else if (r < 0.5) data.skills[s.id] = { s: 'I', i: T0 - 3 * D, t: T0 - 3 * D }; }
    const m = LENGTHS[k % LENGTHS.length];
    const s = plan(data, E.emptyProgress(), m);
    const what = 'state ' + k + ', ' + m + ' min: ' + JSON.stringify(s.parts.map((p) => [p.part, p.sec, p.skill, p.min]));
    assert.equal(sum(s), m, what);
    assert.ok(sec(s, 'read') && sec(s, 'rhythm'), what);
    assert.ok(s.parts.some((p) => p.part === 'piece'), what);
    for (const p of s.parts) assert.ok(p.min >= 1 && E.partRuns(p, { data, songs: SONGS, prog: E.emptyProgress() }).length > 0, what);
  }
  // staff notes shared by several rows open rows far ahead (C4 is in C4-E4, in C4 to F5 and in the clefs in turns):
  // those wait for their prerequisites and no longer close the track (0.34.0, they did with three of them)
  const data = { skills: { 'rd.tr.c4': { s: 'P', p: T0 - D, ok: 0, d: E.dayOf(T0 - D, 0), t: T0 - D }, 'rd.tr.five': { s: 'I', i: T0 - D }, 'rd.steps': { s: 'I', i: T0 - D }, 'rd.landmarks': { s: 'I', i: T0 - D } } };
  assert.equal(sec(plan(data, E.emptyProgress(), 20), 'read').skill, 'rd.tr.fg');
});

test('three lessons a day: the staff and rhythm courses go on, other technique never twice', () => {
  const L = uneven();
  const hist = [];
  let now = L.t + D;
  const seen = new Set();
  for (const m of [20, 30, 15]) {
    const s = plan({ ...L.data, lessons: hist }, L.prog, m, { now, history: hist });
    assert.ok(sec(s, 'read') && sec(s, 'rhythm'), m + ': ' + JSON.stringify(s.parts.map((p) => [p.sec, p.skill])));
    for (const p of s.parts.filter((x) => x.part === 'tech' && x.src !== 'daily' && x.src !== 'rhythm' && x.src !== 'piece')) { assert.ok(!seen.has(p.skill), p.skill + ' twice today'); seen.add(p.skill); }
    hist.push(E.sessionRecord(s, s.parts.map((p) => ({ ms: p.min * 60000, n: 4, ok: 3 })), now + 30 * 60000));
    now += 2 * H;
  }
});

test('old data keeps working: records of 0.19-0.33, a stored 10-minute length, the new record and its summary', () => {
  const L = uneven();
  // a record of the old shape (cold, tech blocks of 4 min, piece, free) and one of the numbered course
  const old = { t: L.t - D, course: 2, n: 0, min: 20, ms: 1100000, end: L.t - D + 1200000, blocks: [{ id: 'cold', skills: ['kb.white'], text: 'x', min: 2, ms: 100000, n: 3, ok: 3 }, { id: 'tech', track: 'ha', skill: 'ha.step', src: 'new', text: 'x', min: 4, ms: 240000, n: 6, ok: 5 }, { id: 'piece', track: 're', song: 'shchedryk', mode: 'n', range: '0-4', hands: 'B', text: 'x', min: 8, ms: 480000, n: 3, ok: 2 }, { id: 'free', track: 're', song: 'shchedryk', mode: 'n', range: '0-4', hands: 'B', text: 'x', min: 2, ms: 100000, n: 1, ok: 1 }] };
  const data = { ...L.data, lessons: [{ t: L.t - 5 * D, n: 1, course: 1, min: 20, passed: true, done: true, ms: 1200000, blocks: [] }, old] };
  assert.deepEqual(E.recordRows(old, SONGS).map((r) => r.title), ['First tries', 'Step: the next key', 'Shchedryk', 'Shchedryk']);
  const s10 = plan(data, L.prog, 10, { now: L.t + D });
  assert.equal(sum(s10), 10);
  // a new record keeps the section and the check; the history reads it
  const s = plan(data, L.prog, 30, { now: L.t + D });
  const rec = E.sessionRecord(s, s.parts.map((p) => ({ ms: p.min * 60000, n: 5, ok: 4 })), L.t + D + 1800000);
  assert.ok(rec.blocks.some((b) => b.id === 'check' && b.skills.length));
  assert.ok(rec.blocks.filter((b) => b.id === 'tech').every((b) => ['notes', 'read', 'rhythm', 'hands'].includes(b.sec)));
  const rows = E.recordRows(rec, SONGS);
  assert.ok(rows.some((r) => r.title === 'Check without help'));
  const days = E.historyDays([...data.lessons, rec], { now: L.t + D + 2 * H });
  assert.ok(days.length >= 2);
  // the summary names what was new
  const sm = E.sessionSummary(s, [], { changes: [{ id: 'rd.tr.c4', from: '', to: 'I', t: 1 }, { id: 'rh.pulse', from: '', to: 'I', t: 2 }], songs: SONGS });
  assert.match(sm.fresh, /Treble clef: C4, D4, E4 · A steady pulse/);
  // the export carries every field of the data (new skills and courses included) and works as a backup
  const full = E.fullStats({ ...data, kc: { it: {} }, sread: { v: 1, n: {} }, rc: { ex: {} } }, { now: L.t });
  for (const k of ['skills', 'kc', 'sread', 'rc', 'lessons', 'log', 'items']) assert.ok(full[k] !== undefined, k);
});

test('a chord by name waits while the next basic chord is not introduced (Viktor 2026-12-13: only C and F again and again)', () => {
  const data = { log: [], items: {}, rounds: [], skills: {} };
  for (const s of E.SKILLS) if (s.track !== 'ha' && s.track !== 'co' && s.track !== 're') data.skills[s.id] = { s: 'P', t: T0 - D };
  for (const s of E.SKILLS) if (s.track === 'co' && !s.needs.some((n) => n.startsWith('ha.'))) data.skills[s.id] = { s: 'P', t: T0 - D };
  for (const id of ['ha.step', 'ha.skip', 'ha.triad', 'ha.thirds', 'ha.shape.major:C', 'ha.shape.major:F']) data.skills[id] = { s: 'P', t: T0 - D };
  data.skills['ha.name.major:C'] = { s: 'I', i: T0 - 2 * D, t: T0 - D };
  const hands = (d) => { const s = E.buildSession({ data: d, prog: { songs: {} }, songs: SONGS, minutes: 30, now: T0, drills: ALL }); return sec(s, 'hands'); };
  const h1 = hands(data);
  assert.equal(h1 && h1.skill, 'ha.shape.major:G', 'G tones and shape come before more C by name: ' + JSON.stringify(h1 && h1.skill));
  data.skills['ha.shape.major:G'] = { s: 'P', t: T0 - D };
  data.skills['ha.shape.minor:A'] = { s: 'P', t: T0 - D };
  const h2 = hands(data);
  assert.ok(h2 && !h2.skill.startsWith('ha.shape.'), 'all four basics introduced: back to the chord by name: ' + (h2 && h2.skill));
});
