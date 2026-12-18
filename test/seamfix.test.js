// 0.70.1 (Viktor 2026-12-18 "Чего меня заебывает этими элементарными тактами? ... Непонятно что оно и так выходит?"):
// two Perform runs with timing slips (early, late, lost beat, right keys played off their time) marked every seam of
// bars 1-8 "open" after dozens of clean crossings, and Guided Practice drilled bars 1, 5, 7 with the full seam ladder.
// Now: only a wrong or missing key is a seam problem in a Perform / Rhythm run, a lost beat is timing, a seam joined in
// 2+ sittings is not undone by one bad run, a seam crossed clean twice lately gets no block, a clean first try passes a
// seam step and two clean first tries end the Transition block. Rhythm work is off in lessons ("убери его из обязательных").
import test from 'node:test';
import assert from 'node:assert/strict';
import { SHCHEDRYK as SONG } from '../js/songs/shchedryk.js';
import { bars, sliceNotes, steps as songSteps } from '../js/engine/song.js';
import { songHash } from '../js/engine/attempts.js';
import { runCrossing, SEAM_OK } from '../js/engine/seams.js';
import { GUIDE, guideContext, guideCandidates, guidePlan } from '../js/engine/guide.js';
import { stepAfter, blockSteps } from '../js/engine/guiderun.js';

const BS = bars(SONG), ARR = songHash(SONG), H = 3600000, MIN = 60000, TZ = 300;
const T0 = Date.UTC(2026, 11, 10, 14, 0);
const beatMs = 60000 / 84;
const day = (d, h = 0, m = 0) => T0 + d * 24 * H + h * H + m * MIN;
let seq = 0;

// a clean Learn run with the notes (key times as the song screen stores them)
function run(t, from, to) {
  const st = songSteps(sliceNotes(SONG, from, to, 'B', BS));
  const keys = [];
  for (const s of st) {
    const at = Math.round((s.t - BS[from].t) * beatMs) + 400;
    s.ids.forEach((m, j) => keys.push([at + j * 8, m, 60, 250, s.t, 1]));
  }
  const ms = keys[keys.length - 1][0] + 300;
  return { id: 'f' + (++seq), t, song: SONG.id, range: from + '-' + to, hands: 'B', mode: 'notes', tempo: 100, bpm: 84, ms, keys, errs: 0, src: 'free', arr: ARR, names: 'hold', hints: [], stage: 'practice' };
}

// a Perform run of bars from..to at 84 bpm: every note played, timing slips in every bar from bar 2 on (as his runs of
// 2026-12-17 10:52 PM ET): early / late / lost issues, and some right keys outside the time window (stored as extra
// keys with a written pitch, the note itself as 'miss'). o.wrong = bar with a key whose pitch is nowhere near.
function perf(t, from, to, o = {}) {
  const notes = sliceNotes(SONG, from, to, 'B', BS);
  const keys = [], rhythm = [];
  for (const n of notes) {
    const bar = BS.findIndex((b) => n.t < b.t + b.len - 1e-6);
    const at = Math.round((n.t - BS[from].t) * beatMs);
    if (bar >= 2 && BS[bar].t === n.t) {
      // the first note of the bar: played 300 ms late, outside the window: an extra key + a miss of the same pitch
      keys.push([at + 300, n.m, 60, 250, null, 0]);
      rhythm.push({ bar, m: n.m, h: n.h, what: 'miss', ms: 0 });
      rhythm.push({ bar, m: n.m, h: n.h, what: 'lost', ms: 0 });
    } else {
      keys.push([at, n.m, 60, 250, n.t, 1]);
      if (bar >= 2) rhythm.push({ bar, m: n.m, h: n.h, what: 'early', ms: -150 });
    }
  }
  if (o.wrong != null) {
    const at = Math.round((BS[o.wrong].t - BS[from].t) * beatMs) + 5;
    keys.push([at, 30, 60, 250, null, 0]); // F#1: no such note anywhere in Shchedryk
  }
  keys.sort((a, b) => a[0] - b[0]);
  return {
    id: 'p' + (++seq), t, song: SONG.id, range: from + '-' + to, hands: 'B', mode: 'perf', tempo: 100, bpm: 84, ms: keys[keys.length - 1][0] + 500, keys, errs: rhythm.length, rhythm,
    pass: false, src: 'free', arr: ARR, kg: { lost: [{ bar: 2, beats: 7.5 }, { bar: 5, beats: null }], back: false, inTime: 2, bars: to - from },
  };
}

// bars 1-8 played clean many times over three days, in runs of 4-8 bars (seams of bars 1-8 joined)
function learned18() {
  const log = [];
  for (let d = 0; d < 3; d++) for (let k = 0; k < 3; k++) { log.push(run(day(d, 0, k * 4), 0, 8)); log.push(run(day(d, 0, k * 4 + 2), 4, 8)); }
  return log;
}
const ctxAt = (log, t) => guideContext(SONG, log, { now: t, tz: TZ, guide: {} });

test('a Perform run with timing slips only is not a seam problem; a wrong key is', () => {
  const p = perf(day(3), 0, 8);
  for (let b = 3; b < 8; b++) {
    const c = runCrossing(p, SONG, b, BS);
    assert.ok(c, 'crossed bar ' + b);
    assert.equal(c.err, false, 'no wrong key at bar ' + (b + 1));
    assert.equal(c.ok, true, 'timing only: clean crossing into bar ' + (b + 1));
  }
  const w = perf(day(3), 0, 8, { wrong: 4 });
  assert.equal(runCrossing(w, SONG, 4, BS).err, true, 'a wrong pitch in the bar entered');
  assert.equal(runCrossing(w, SONG, 5, BS).errBefore, true, 'and before the next seam');
  assert.equal(runCrossing(w, SONG, 6, BS).ok, true, 'other seams stay clean');
});

test('his case: two Perform runs with timing slips do not reopen bars 1-8, no Transition block there', () => {
  const log = [...learned18(), perf(day(3, 0, 50), 0, 8), perf(day(3, 0, 51), 0, 8)];
  const ctx = ctxAt(log, day(3, 15));
  for (let b = 1; b < 8; b++) {
    const r = ctx.F.seams.get('B|' + b);
    if (!r) continue;
    assert.ok(SEAM_OK.includes(r.state), `seam into bar ${b + 1}: ${r.state}`);
  }
  const seams = guideCandidates(ctx, { minutes: 20, now: day(3, 15) }).list.filter((c) => c.kind === 'seam' && c.bar < 8);
  assert.deepEqual(seams, []);
});

test('real wrong keys at a seam in 2 of the last 3 runs still open it', () => {
  const log = [...learned18(), perf(day(3, 0, 50), 0, 8, { wrong: 5 }), perf(day(3, 0, 51), 0, 8, { wrong: 5 })];
  const r = ctxAt(log, day(3, 15)).F.seams.get('B|5');
  assert.equal(r.state, 'open');
});

test('one bad long run does not undo a seam joined in 2+ sittings', () => {
  const log = [...learned18(), perf(day(3, 0, 50), 0, 8, { wrong: 5 })];
  const r = ctxAt(log, day(3, 15)).F.seams.get('B|5');
  assert.ok(SEAM_OK.includes(r.state), r.state);
});

test('a seam step passes on a clean first try; two clean first tries end the Transition block', () => {
  const block = { kind: 'seam', bar: 7, from: 6, to: 8, hands: 'B', lhFirst: true, minutes: 5, wrongKey: 'move', ladder: [{ win: true, from: 6, to: 8 }, { from: 6, to: 8 }, { from: 5, to: 9 }, { from: 4, to: 12 }] };
  const steps = blockSteps(block, SONG, BS);
  assert.ok(steps.length >= 4);
  assert.deepEqual(stepAfter(block, steps[0], [{ ok: true }], { btries: [{ ok: true }] }), { act: 'pass', why: 'first' });
  assert.deepEqual(stepAfter(block, steps[1], [{ ok: true }], { btries: [{ ok: true }, { ok: true }] }), { act: 'end', ok: true, why: 'clean' });
  // a miss first: the ladder as before (2 clean in a row)
  assert.equal(stepAfter(block, steps[1], [{ ok: true }], { btries: [{ ok: false }, { ok: true }, { ok: true }] }).act, 'pass');
  assert.equal(stepAfter(block, steps[1], [{ ok: false }, { ok: true }], { btries: [{ ok: false }, { ok: true }] }).act, 'again');
  assert.equal(stepAfter(block, steps[1], [{ ok: false }, { ok: true }, { ok: true }], {}).act, 'pass');
});

test('no rhythm work in lessons: no Rhythm or Tempo block, no rhythm step in Go on', () => {
  assert.equal(GUIDE.rhythm, false);
  const log = [...learned18(), perf(day(3, 0, 50), 0, 8), perf(day(3, 0, 51), 0, 8)];
  for (let k = 0; k < 3; k++) log.push(run(day(3, 1, k * 3), 8, 12));
  const ctx = ctxAt(log, day(4, 15));
  const list = guideCandidates(ctx, { minutes: 30, now: day(4, 15) }).list;
  assert.equal(list.filter((c) => c.kind === 'rhythm' || c.kind === 'tempo').length, 0);
  for (const c of list) for (const s of c.steps || []) assert.notEqual(s.id, 'rhythm', c.kind + ' ' + c.from);
  for (const m of [10, 20, 30, 60, null]) for (const b of guidePlan(ctx, { minutes: m, now: day(4, 15) }).blocks) assert.ok(!['rhythm', 'tempo'].includes(b.kind), m + ': ' + b.kind);
});
