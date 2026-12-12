import test from 'node:test';
import assert from 'node:assert/strict';
import { pieceLesson, ladderRun, ladderAfter, ladderStart, ladderToStart, ladderLine, ladderCount, startRange, LESSON } from '../js/engine/ladder.js';
import { pieceFacts } from '../js/engine/piece.js';
import { bars, sliceNotes, steps } from '../js/engine/song.js';
import { recordRun, emptyProgress, rangeKey } from '../js/engine/songprogress.js';
import { SHCHEDRYK } from './shchedryk-v1.js';
import { SHCHEDRYK as SHCH } from '../js/songs/shchedryk.js'; // the app's piece: Viktor's MIDI arrangement, 69 bars
import { LESSON_SONGS } from '../js/songs/lessonsongs.js';

// Synthetic progress only, stored through songprogress recordRun as the app stores it (as test/piece.test.js).
const MODE = { n: 'notes', c: 'recall', r: 'rhythm', p: 'perf' };
function play(prog, song, step, { bad = [], t = 0 } = {}) {
  const bs = bars(song), sts = steps(sliceNotes(song, step.from, step.to, step.hands, bs));
  const barOf = (beat) => { const i = bs.findIndex((b) => beat < b.t + b.len - 1e-6); return i < 0 ? bs.length - 1 : i; };
  const timed = step.mode === 'r' || step.mode === 'p';
  const keys = [], hit = new Set();
  let ms = 0;
  for (const s of sts) {
    const b = barOf(s.t);
    if (!timed && bad.includes(b) && !hit.has(b)) { hit.add(b); keys.push([ms, s.ids[0] + 1, 70, 100, s.t, 0]); ms += 300; }
    for (const m of s.ids) keys.push([ms, m, 70, 200, s.t, 1]);
    ms += 400;
  }
  const res = { hands: step.hands, mode: MODE[step.mode], hide: false, metro: false, loop: false, tempo: 100, bpm: 60, keys, errs: timed ? bad.length : hit.size, ms, missed: [],
    ...(timed ? { rhythm: bad.map((b) => ({ bar: b, m: 60, h: 'R', what: 'late', ms: 200 })), dev: [], extra: 0, pass: !bad.length } : {}) };
  recordRun(prog, song.id, rangeKey(step.from, step.to), res, t, bs);
}
// Plays whole lessons clean (or as `res(run)` says), as the session does: returns the runs per lesson.
function lessonRuns(prog, song, L, { t = 1, res = () => true } = {}) {
  let st = ladderStart();
  const runs = [];
  for (let n = 0; !st.end && n < 60; n++) {
    let r = ladderRun(L, st);
    if (r.step === 'start') r = { ...r, ...startRange(song, prog, L) };
    const ok = res(r, runs.length);
    runs.push({ ...r, ok });
    if (r.mode !== 'listen') play(prog, song, r, { t: t + n, bad: ok ? [] : [r.from] });
    st = ladderAfter(L, st, { ok }, pieceFacts(song, prog)).st;
  }
  return { runs, st };
}
function teach(prog, song, lessons) {
  const out = [];
  for (let k = 0; k < lessons; k++) { const L = pieceLesson(song, prog, { now: 1000 * k }); out.push(L); lessonRuns(prog, song, L, { t: 1000 * k + 1 }); }
  return out;
}

test('first lesson of a new piece: listen, the first two bars with notes, then from memory (From the start would be the same bars); never from memory first', () => {
  const prog = emptyProgress();
  const L = pieceLesson(SHCHEDRYK, prog);
  assert.deepEqual(L.steps.map((s) => s.id), ['listen', 'new', 'memory']);
  assert.deepEqual([L.steps[1].from, L.steps[1].to, L.steps[1].mode], [0, 2, 'n']);
  assert.equal(L.goal, 'Today: bars 1–2 from memory');
  const { runs } = lessonRuns(prog, SHCHEDRYK, L);
  assert.equal(runs[0].mode, 'listen');
  assert.deepEqual(runs.map((r) => r.mode), ['listen', 'n', 'n', 'c']);
});

test('new chunk of a phrase: listen 5–8, remind 5–6 (notes, then memory), new 7–8 with notes, memory, join 5–8, from the start 1–8 (the mockup)', () => {
  const prog = emptyProgress();
  const ls = teach(prog, SHCHEDRYK, 3);
  assert.equal(ls[2].goal, 'Today: bars 5–6 from memory, joined to 3–4');
  const L = pieceLesson(SHCHEDRYK, prog);
  assert.equal(L.goal, 'Today: bars 7–8 from memory, joined to 5–6');
  assert.equal(ladderLine(L), 'Listen, remind 5–6, new bars with notes, from memory, join 5–8, from the start');
  assert.deepEqual(L.steps.map((s) => [s.id, s.mode, s.from, s.to]), [['listen', 'listen', 4, 8], ['remind', 'c', 4, 6], ['new', 'n', 6, 8], ['memory', 'c', 6, 8], ['join', 'c', 4, 8], ['start', 'c', 0, 8]]);
  const { runs } = lessonRuns(prog, SHCHEDRYK, L);
  // remind: one run with the notes first, then from memory
  assert.deepEqual(runs.slice(0, 3).map((r) => r.mode + (r.sub || '')), ['listen', 'nwarm', 'c']);
  const start = runs[runs.length - 1];
  assert.deepEqual([start.step, start.from, start.to], ['start', 0, 8]);
});

test('the first phrase of a piece starts the ladder at bar 1 with nothing to remind; the next phrase joins the last two bars of the one before', () => {
  const prog = emptyProgress();
  const [a, b, c] = teach(prog, SHCHEDRYK, 3);
  assert.ok(!a.steps.some((s) => s.id === 'remind'));
  assert.equal(c.phrase, 1);
  const rem = c.steps.find((s) => s.id === 'remind');
  assert.deepEqual([rem.from, rem.to], [2, 4]);
  assert.ok(b.steps.some((s) => s.id === 'join'));
});

test('a ready phrase: the engine step (joint / pair) comes with listen and a reminder with the notes first', () => {
  const prog = emptyProgress();
  teach(prog, SHCHEDRYK, 4);
  const L = pieceLesson(SHCHEDRYK, prog);
  const st = L.steps.find((s) => s.id === 'step');
  assert.ok(st && ['joint', 'pair'].includes(st.kind), JSON.stringify(L.steps));
  assert.equal(L.steps[0].id, 'listen');
  assert.deepEqual([L.steps[1].id, L.steps[1].mode], ['remind', 'n']);
});

test('a rhythm step: listen, the bars with notes, then Rhythm at its tempo; a check has no listen and no reminder', () => {
  const prog = emptyProgress();
  const L = pieceLesson(SHCHEDRYK, prog, { step: { mode: 'r', kind: 'rhythm', from: 0, to: 4, hands: 'B', tempo: 60, why: 'x' } });
  assert.deepEqual(L.steps.map((s) => s.id), ['listen', 'remind', 'step']);
  assert.equal(ladderRun(L, { ...ladderStart(), i: 2 }).tempo, 60);
  const C = pieceLesson(SHCHEDRYK, prog, { step: { mode: 'p', kind: 'check', from: 0, to: 24, hands: 'B' } });
  assert.deepEqual(C.steps.map((s) => s.id), ['step']);
});

test('no lesson opens with a run from memory unless listen or a run with the notes came first', () => {
  const prog = emptyProgress();
  for (let k = 0; k < 10; k++) {
    const L = pieceLesson(SHCHEDRYK, prog, { now: 1000 * k });
    const r0 = ladderRun(L, ladderStart());
    if (r0.mode === 'c' || r0.mode === 'p') assert.equal(L.steps[0].kind, 'check');
    lessonRuns(prog, SHCHEDRYK, L, { t: 1000 * k + 1 });
  }
});

test('in a step: two misses from memory = one run with the notes, then from memory again; never other bars', () => {
  const prog = emptyProgress();
  teach(prog, SHCHEDRYK, 3);
  const L = pieceLesson(SHCHEDRYK, prog), X = pieceFacts(SHCHEDRYK, prog);
  const i = L.steps.findIndex((s) => s.id === 'memory');
  let st = { ...ladderStart(), i };
  let o = ladderAfter(L, st, { ok: false }, X); st = o.st;
  assert.equal(ladderRun(L, st).mode, 'c');
  o = ladderAfter(L, st, { ok: false }, X); st = o.st;
  assert.equal(o.sub, 'notes');
  const r = ladderRun(L, st);
  assert.deepEqual([r.mode, r.from, r.to, r.sub], ['n', 6, 8, 'notes']);
  o = ladderAfter(L, st, { ok: true }, X); st = o.st;
  const back = ladderRun(L, st);
  assert.deepEqual([back.mode, back.from, back.to], ['c', 6, 8]);
  assert.equal(ladderCount(L, st), 'From memory 0 of 1');
});

test('three misses with the notes: the worst bar or one hand until two clean, then the step again', () => {
  const prog = emptyProgress();
  teach(prog, SHCHEDRYK, 3);
  const L = pieceLesson(SHCHEDRYK, prog), X = pieceFacts(SHCHEDRYK, prog);
  const i = L.steps.findIndex((s) => s.id === 'new');
  let st = { ...ladderStart(), i };
  for (let k = 0; k < 2; k++) st = ladderAfter(L, st, { ok: false }, X).st;
  const o = ladderAfter(L, st, { ok: false }, X);
  st = o.st;
  assert.ok(o.sub === 'hard' || o.sub === 'notes');
  const r = ladderRun(L, st);
  assert.ok(r.from >= 6 && r.to <= 8 && (r.hands !== 'B' || r.to - r.from < 2) || r.sub === 'notes', JSON.stringify(r));
  if (o.sub === 'hard') {
    st = ladderAfter(L, st, { ok: true }, X).st;
    st = ladderAfter(L, st, { ok: true }, X).st;
    const b = ladderRun(L, st);
    assert.deepEqual([b.mode, b.from, b.to, b.hands, b.sub], ['n', 6, 8, 'B', undefined]);
  }
});

test('a run with a Hint counts neither way; 8 runs of a step without passing go to From the start', () => {
  const prog = emptyProgress();
  teach(prog, SHCHEDRYK, 3);
  const L = pieceLesson(SHCHEDRYK, prog), X = pieceFacts(SHCHEDRYK, prog);
  const i = L.steps.findIndex((s) => s.id === 'join');
  let st = { ...ladderStart(), i };
  st = ladderAfter(L, st, { ok: true }, X).st;
  st = ladderAfter(L, st, { ok: false, help: true }, X).st;
  assert.equal(st.row, 1);
  st = { ...ladderStart(), i };
  for (let k = 0; k < LESSON.maxRuns; k++) st = ladderAfter(L, st, { ok: false, help: true }, X).st;
  assert.equal(L.steps[st.i].id, 'start');
  assert.ok(st.many);
});

test('time is up: the lesson goes to From the start and skips the steps between; From the start never asks from memory bars that were not clean from memory', () => {
  const prog = emptyProgress();
  teach(prog, SHCHEDRYK, 3);
  const L = pieceLesson(SHCHEDRYK, prog);
  const st = ladderToStart(L, { ...ladderStart(), i: 1, passed: [0] });
  assert.equal(L.steps[st.i].id, 'start');
  assert.deepEqual(st.skipped, [1, 2, 3, 4]);
  // bars 7-8 were never played: the run is bars 1-6 from memory (clean before), not 1-8
  assert.deepEqual(startRange(SHCHEDRYK, prog, L), { from: 0, to: 6, mode: 'c', hide: true });
  // nothing clean from memory at all: today's bars once with the notes, names hidden
  const fresh = emptyProgress(), F = { ...pieceLesson(SHCHEDRYK, fresh), steps: [{ id: 'start', from: 0, to: 2 }] };
  assert.deepEqual(startRange(SHCHEDRYK, fresh, F), { from: 0, to: 2, mode: 'n', hide: true });
});

test('a busy bar in both hands: one hand alone, then the other, then together (each two clean in a row)', () => {
  const song = LESSON_SONGS.find((s) => s.notes.some((n) => n.h === 'L') && pieceFacts(s, emptyProgress()).F.bs.some((_, b) => pieceFacts(s, emptyProgress()).F.busy(b, 'R') && pieceFacts(s, emptyProgress()).F.busy(b, 'L')));
  if (!song) return; // no such lesson song: nothing to check here
  const prog = emptyProgress();
  const L = pieceLesson(song, prog);
  const nw = L.steps.find((s) => s.id === 'new');
  if (!nw || nw.seq.length < 2) return;
  assert.equal(nw.seq[nw.seq.length - 1], 'B');
  let st = { ...ladderStart(), i: L.steps.indexOf(nw) };
  const X = pieceFacts(song, prog);
  assert.equal(ladderRun(L, st).hands, nw.seq[0]);
  st = ladderAfter(L, st, { ok: true }, X).st;
  st = ladderAfter(L, st, { ok: true }, X).st;
  assert.equal(ladderRun(L, st).hands, nw.seq[1]);
});

test('lesson after lesson, every run clean: the whole of Shchedryk is learned phrase by phrase, never stuck on one lesson', () => {
  const prog = emptyProgress();
  const seen = [];
  for (let k = 0; k < 60; k++) {
    const L = pieceLesson(SHCHEDRYK, prog, { now: 1000 * k });
    seen.push(L.kind + ':' + L.focus.from + '-' + L.focus.to);
    if (L.kind === 'piece' || L.kind === 'check') break;
    const { runs } = lessonRuns(prog, SHCHEDRYK, L, { t: 1000 * k + 1 });
    assert.ok(runs.length <= 16, 'a clean lesson is short: ' + runs.length);
  }
  assert.ok(seen.some((x) => x.startsWith('phrase:') && x.endsWith('-24')), 'reached the last phrase: ' + seen.join(' '));
  assert.ok(seen.includes('piece:0-24'), 'then the whole piece: ' + seen.join(' '));
  assert.ok(seen.some((x) => x.startsWith('section') || x.startsWith('pair')), seen.join(' '));
  assert.ok(new Set(seen).size === seen.length, 'no lesson repeats after a clean run: ' + seen.join(' '));
});

test('Viktor\'s Shchedryk (69 bars, bars 37-64 repeat 5-32): lesson after lesson, every run clean, to the whole piece', () => {
  const prog = emptyProgress();
  const seen = [];
  for (let k = 0; k < 120; k++) {
    const L = pieceLesson(SHCH, prog, { now: 1000 * k });
    seen.push(L.kind + ':' + L.focus.from + '-' + L.focus.to);
    if (L.kind === 'piece' || L.kind === 'check') break;
    const { runs } = lessonRuns(prog, SHCH, L, { t: 1000 * k + 1 });
    assert.ok(runs.length <= 16, 'a clean lesson is short: ' + runs.length + ' ' + seen[seen.length - 1]);
  }
  if (process.env.SHOW) console.log(seen.join(' '));
  assert.ok(seen.some((x) => x.startsWith('phrase:') && x.endsWith('-69')), 'reached the ending: ' + seen.join(' '));
  assert.ok(seen.includes('piece:0-69'), 'then the whole piece: ' + seen.join(' '));
  assert.ok(new Set(seen).size === seen.length, 'no lesson repeats after a clean run: ' + seen.join(' '));
});

test('the session plans a piece lesson; Today\'s Lesson button plans the piece alone', async () => {
  const { buildSession, sessionRecord } = await import('../js/engine/generator.js');
  const { partRuns, planRows, pieceCard } = await import('../js/engine/today.js');
  const SONGS = [SHCHEDRYK, ...LESSON_SONGS];
  const DR = ['notes', 'chords', 'intervals', 'read', 'feel', 'song', 'recall', 'perf'];
  const prog = emptyProgress();
  teach(prog, SHCHEDRYK, 3);
  const s = buildSession({ data: {}, prog, songs: SONGS, song: 'shchedryk', minutes: 10, now: 5000, drills: DR });
  const p = s.parts.find((x) => x.part === 'piece');
  assert.ok(p.ladder && !s.parts.some((x) => x.part === 'free'));
  assert.deepEqual([p.from, p.to], [6, 8]);
  assert.equal(p.why, 'Walking bass: 5–6 from memory, 7–8 next');
  const r = partRuns(p, { songs: SONGS, prog });
  assert.equal(r[0].listen, true);
  const row = planRows({ parts: [p] }, { songs: SONGS })[0];
  assert.equal(row.title, 'Shchedryk, bars 7–8');
  // 0.30.0: the session gives the Rhythm patterns progress (data.pat), so the lesson adds the rhythm part of the bars
  // known with the notes (bars 1–4: their rhythm on one key first)
  assert.equal(row.text, 'Listen, remind 5–6, new bars with notes, from memory, join 5–8, rhythm on one key, from the start');
  assert.equal(pieceCard(s, { songs: SONGS, prog }).step, 'Next lesson: bars 7–8 from memory, joined to 5–6');
  const only = buildSession({ data: {}, prog, songs: SONGS, song: 'shchedryk', minutes: 10, now: 5000, drills: DR, only: 'piece' });
  assert.equal(only.kind, 'piece');
  assert.ok(only.parts.every((x) => x.part === 'piece' || (x.part === 'tech' && x.src === 'piece' && x.min === 2)));
  assert.equal(only.parts.reduce((a, x) => a + x.min, 0), 10);
  assert.equal(sessionRecord(only, [], 6000).kind, 'piece');
});
