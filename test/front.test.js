// 0.30.0: the piece lesson starts at the part he has not learned, reviews what he passed and joins groups of bars that
// were learned apart (Viktor 2026-12-12). Synthetic progress only, stored through songprogress recordRun as the app does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pieceLesson, ladderRun, ladderAfter, ladderStart, startRange, ladderLine, frontBar, FRONT } from '../js/engine/ladder.js';
import { pieceFacts } from '../js/engine/piece.js';
import { stopsAt, runStops, STOP } from '../js/engine/transitions.js';
import { piecePatterns } from '../js/engine/patterns.js';
import { bars, sliceNotes, steps } from '../js/engine/song.js';
import { recordRun, emptyProgress, rangeKey, retireOldShchedryk } from '../js/engine/songprogress.js';
import { buildSession } from '../js/engine/generator.js';
import { SHCHEDRYK as S } from '../js/songs/shchedryk.js';
import { LESSON_SONGS } from '../js/songs/lessonsongs.js';

const MODE = { n: 'notes', c: 'recall', r: 'rhythm', p: 'perf' };
const T0 = Date.UTC(2026, 11, 12, 15);
// One run. pauseAt = { [bar]: ms } a stop before the first note of that bar; beatMs = his pace.
function play(prog, song, step, { bad = [], t = 0, pauseAt = {}, beatMs = 500, song: id = null } = {}) {
  const bs = bars(song), sts = steps(sliceNotes(song, step.from, step.to, step.hands, bs));
  const barOf = (beat) => { const i = bs.findIndex((b) => beat < b.t + b.len - 1e-6); return i < 0 ? bs.length - 1 : i; };
  const keys = [];
  let ms = 0, prev = null;
  for (const s of sts) {
    if (prev != null) ms += (s.t - prev) * beatMs;
    const b = barOf(s.t);
    if (pauseAt[b] && barOf(prev ?? -1) !== b) ms += pauseAt[b];
    for (const m of s.ids) keys.push([Math.round(ms), m, 70, 200, s.t, 1]);
    prev = s.t;
  }
  const timed = step.mode === 'r' || step.mode === 'p';
  recordRun(prog, id || song.id, rangeKey(step.from, step.to), { hands: step.hands, mode: MODE[step.mode], tempo: step.tempo || 100, bpm: 60, keys, errs: bad.length, ms, missed: [],
    ...(timed ? { pass: !bad.length, rhythm: [] } : {}) }, t, bs);
}
// Viktor on 2026-12-12 (his screenshots): bars 1–12 learned with the notes in one range, 13–16 apart, 17–20 started.
function viktor() {
  const prog = emptyProgress();
  let t = T0;
  for (let k = 0; k < 3; k++) play(prog, S, { from: 0, to: 12, hands: 'B', mode: 'n' }, { t: t++ });
  for (let k = 0; k < 2; k++) play(prog, S, { from: 12, to: 16, hands: 'B', mode: 'n' }, { t: t++ });
  play(prog, S, { from: 16, to: 20, hands: 'B', mode: 'n' }, { t: t++, bad: [1] });
  return prog;
}
// Plays a whole lesson clean; a one-key rhythm part passes in data.pat.
function runLesson(prog, L, pat, t) {
  let st = ladderStart();
  const runs = [];
  for (let n = 0; !st.end && n < 80; n++) {
    let r = ladderRun(L, st);
    if (r.step === 'start') r = { ...r, ...startRange(S, prog, L) };
    runs.push(r);
    if (r.mode === 'key') pat[r.pat.id] = { bpm: 60, best: 60 };
    else if (r.mode !== 'listen') play(prog, S, r, { t: t + n });
    st = ladderAfter(L, st, { ok: true }, pieceFacts(S, prog)).st;
  }
  return runs;
}

test('he learns bars 17–20 with the notes while bars 1–2 are not from memory yet: the lesson starts at bar 17, not at bar 1', () => {
  const prog = viktor();
  assert.equal(frontBar(S, prog), 16);
  const L = pieceLesson(S, prog, { now: T0 + 100, pat: {} });
  assert.equal(L.kind, 'front');
  assert.deepEqual([L.focus.from, L.focus.to], [16, 20]);
  assert.equal(L.goal, 'Today: bars 17–20 with notes, joined to 15–16');
  assert.equal(ladderLine(L), 'Listen, review 1–2, join 11–14, new bars with notes, join 15–20, rhythm on one key');
  const [listen, review, join, nw, through, rhythm] = L.steps;
  assert.deepEqual([listen.mode, listen.from, listen.to], ['listen', 14, 20]);
  // review: what he passed, once with the notes, then from memory (the engine's memory step)
  assert.deepEqual([review.id, review.title, review.mode, review.warm, review.from, review.to, review.need], ['remind', 'Review', 'c', true, 0, 2, 1]);
  // join: bars 1–12 and 13–16 were learned apart, never in one run
  assert.deepEqual([join.mode, join.from, join.to, join.need, join.row], ['n', 10, 14, 2, true]);
  assert.match(join.why, /Bars 12 and 13 were learned apart/);
  // the new bars untimed: right hand, left hand, then together
  assert.deepEqual(nw.seq, ['R', 'L', 'B']);
  assert.deepEqual([nw.mode, nw.from, nw.to], ['n', 16, 20]);
  assert.deepEqual([through.id, through.mode, through.from, through.to, !!through.hide], ['through', 'n', 14, 20, true]);
  // rhythm: the first phrase he knows (bars 1–4, right hand alone) on one key first
  assert.deepEqual([rhythm.mode, rhythm.from, rhythm.to, rhythm.hands, rhythm.max], ['key', 0, 4, 'R', FRONT.rhythmMax]);
  assert.equal(rhythm.pat.name, 'Quarter, 2 eighths, quarter');
  // no step of it is from memory before a run with the notes
  const runs = runLesson(prog, L, {}, T0 + 1000);
  assert.deepEqual(runs.slice(0, 3).map((r) => r.mode + (r.sub || '')), ['listen', 'nwarm', 'c']);
  assert.deepEqual(runs.filter((r) => r.step === 'new').map((r) => r.hands), ['R', 'R', 'L', 'L', 'B', 'B']);
});

test('the rhythm part goes key, right hand in rhythm, left hand in rhythm (where it moves), both hands slowly; a clean Learn run is no proof of rhythm', () => {
  const prog = viktor();
  const p14 = piecePatterns(S).find((p) => (p.at['Right hand'] || []).includes(0));
  const pat = { [p14.id]: { bpm: 60, best: 60 } };
  let L = pieceLesson(S, prog, { now: T0 + 100, pat });
  let r = L.steps.find((s) => s.id === 'rhythm');
  assert.deepEqual([r.mode, r.from, r.to, r.hands, r.tempo], ['r', 0, 4, 'R', 60]); // bars 1–4: right hand only plays
  play(prog, S, { from: 0, to: 4, hands: 'R', mode: 'r', tempo: 60 }, { t: T0 + 200 });
  L = pieceLesson(S, prog, { now: T0 + 300, pat });
  r = L.steps.find((s) => s.id === 'rhythm');
  // bars 5–8: the right hand's rhythm passed already (the same motif); the walking left hand's rhythm on one key first
  assert.deepEqual([r.mode, r.from, r.to, r.hands], ['key', 4, 8, 'L']);
  for (const p of piecePatterns(S)) pat[p.id] = { bpm: 60, best: 60 };
  L = pieceLesson(S, prog, { now: T0 + 400, pat });
  r = L.steps.find((s) => s.id === 'rhythm');
  assert.deepEqual([r.mode, r.hands, r.title], ['r', 'R', 'Right hand in rhythm']);
  play(prog, S, { from: 4, to: 8, hands: 'R', mode: 'r', tempo: 60 }, { t: T0 + 500 });
  // the left hand holds one note a bar there: no left-hand part alone, both hands slowly
  r = pieceLesson(S, prog, { now: T0 + 600, pat }).steps.find((s) => s.id === 'rhythm');
  assert.deepEqual([r.mode, r.hands, r.tempo, r.title], ['r', 'B', 60, 'Both hands in rhythm, slowly']);
  play(prog, S, { from: 4, to: 8, hands: 'B', mode: 'r', tempo: 60 }, { t: T0 + 700 });
  // the next phrase he knows: bars 9–12
  r = pieceLesson(S, prog, { now: T0 + 800, pat }).steps.find((s) => s.id === 'rhythm');
  assert.deepEqual([r.mode, r.from, r.hands], ['r', 8, 'R']);
});

test('the rhythm part has its own limit: four tries without a pass end it for today, the lesson is not sent to From the start', () => {
  const prog = viktor();
  const L = pieceLesson(S, prog, { now: T0 + 100, pat: {} });
  const i = L.steps.findIndex((s) => s.id === 'rhythm');
  let st = { ...ladderStart(), i };
  for (let k = 0; k < FRONT.rhythmMax - 1; k++) { st = ladderAfter(L, st, { ok: false }).st; assert.equal(st.i, i); }
  const out = ladderAfter(L, st, { ok: false });
  assert.ok(out.st.end && out.st.many && out.st.skipped.includes(i));
});

test('a stop before a bar in 2 of the last 3 runs (real key times against the score) is the seam to join, before a seam never played', () => {
  const prog = viktor();
  let t = T0 + 50;
  // bars 1–12 again: a 1.5 s stop before bar 9 twice; written rests and held notes are no stop
  play(prog, S, { from: 0, to: 12, hands: 'B', mode: 'n' }, { t: t++, pauseAt: { 8: 1500 } });
  play(prog, S, { from: 0, to: 12, hands: 'B', mode: 'n' }, { t: t++ });
  play(prog, S, { from: 0, to: 12, hands: 'B', mode: 'n' }, { t: t++, pauseAt: { 8: 1600 } });
  const st = stopsAt(S, prog);
  assert.deepEqual(st.map((x) => [x.bar, x.stops, x.runs]), [[8, 2, 3]]);
  assert.ok(st[0].ms >= 1400 && st[0].ms <= 1700, String(st[0].ms));
  const L = pieceLesson(S, prog, { now: t + 10, pat: {} });
  const j = L.steps.find((s) => s.id === 'join');
  assert.deepEqual([j.from, j.to], [6, 10]);
  assert.match(j.why, /You stop before bar 9/);
  // two runs without the stop: it is gone (one of the last three is not enough)
  play(prog, S, { from: 0, to: 12, hands: 'B', mode: 'n' }, { t: t + 20 });
  play(prog, S, { from: 0, to: 12, hands: 'B', mode: 'n' }, { t: t + 21 });
  assert.deepEqual(stopsAt(S, prog), []);
});

test('a steady run has no stops: long notes, rests and his own slow pace are read against the score', () => {
  const prog = emptyProgress();
  play(prog, S, { from: 24, to: 36, hands: 'B', mode: 'n' }, { t: T0, beatMs: 1400 }); // bar 29: the held G in the bass
  const e = prog.log[prog.log.length - 1];
  assert.deepEqual(runStops(e, bars(S)).stops, []);
  assert.equal(STOP.need, 2);
});

test('progress of the old arrangement (shchedryk-v1) does not move the lesson of his MIDI arrangement', () => {
  const prog = emptyProgress();
  let t = T0;
  for (let k = 0; k < 3; k++) play(prog, S, { from: 0, to: 16, hands: 'B', mode: 'n' }, { t: t++ });
  for (let k = 0; k < 3; k++) play(prog, S, { from: 0, to: 4, hands: 'B', mode: 'c' }, { t: t++ });
  // stored as the old piece: retired to shchedryk-v1 by the 0.29.0 upgrade
  prog.up = 1;
  retireOldShchedryk(prog, t);
  assert.ok(prog.songs['shchedryk-v1'] && !prog.songs.shchedryk);
  assert.equal(frontBar(S, prog), 0);
  const L = pieceLesson(S, prog, { now: t + 1, pat: {} });
  assert.equal(L.kind, 'phrase');
  assert.deepEqual([L.focus.from, L.focus.to], [0, 2]);
});

test('lesson after lesson from his state: the new bars move on, repeats (bars 37–64) are not taught again, then memory goes on; nothing starts from memory cold', () => {
  const prog = viktor(), pat = {};
  const seen = [];
  for (let k = 0; k < 14; k++) {
    const L = pieceLesson(S, prog, { now: T0 + 10000 * k, pat });
    seen.push(L.kind + ':' + L.focus.from + '-' + L.focus.to);
    const runs = runLesson(prog, L, pat, T0 + 10000 * k + 1);
    const firstPlay = runs.find((r) => r.mode !== 'listen');
    assert.ok(firstPlay.mode === 'n' || firstPlay.mode === 'key', 'lesson ' + k + ' opens with ' + firstPlay.mode);
  }
  assert.deepEqual(seen.slice(0, 7), ['front:16-20', 'front:20-24', 'front:24-28', 'front:28-32', 'front:32-36', 'front:64-68', 'front:68-69']);
  assert.equal(frontBar(S, prog), -1);
  assert.ok(seen.slice(7).every((x) => !x.startsWith('front')), seen.join(' '));
});

test('the session plans the front lesson and reads what its bars need from them (not from bars 1–2)', () => {
  const prog = viktor();
  const DR = ['notes', 'chords', 'intervals', 'read', 'feel', 'song', 'recall', 'perf', 'patterns'];
  const s = buildSession({ data: {}, prog, songs: [S, ...LESSON_SONGS], song: 'shchedryk', minutes: 20, now: T0 + 100, drills: DR });
  const p = s.parts.find((x) => x.part === 'piece');
  assert.equal(p.ladder.kind, 'front');
  assert.deepEqual([p.from, p.to], [16, 20]);
  const only = buildSession({ data: {}, prog, songs: [S, ...LESSON_SONGS], song: 'shchedryk', minutes: 10, now: T0 + 100, drills: DR, only: 'piece' });
  const op = only.parts.find((x) => x.part === 'piece');
  assert.equal(op.ladder.kind, 'front');
  for (const x of only.parts.filter((y) => y.part === 'tech')) assert.match(x.why, /bars 17–20/);
});
