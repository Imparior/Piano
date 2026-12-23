// "Left behind" (0.71.0, big check z17, z04): one slip does not break a Learn or Recall run. Matcher, run field `lo` and its readers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatcher, ECHO_MS } from '../js/engine/matcher.js';
import { bars, sliceNotes, steps as songSteps } from '../js/engine/song.js';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';
import { wrongGroups, wrongCount, worstBar } from '../js/engine/wrongkeys.js';
import { emptyProgress, recordRun, runBars } from '../js/engine/songprogress.js';
import { readAttempt } from '../js/engine/attempts.js';
import { runStops } from '../js/engine/transitions.js';

const BS = bars(SHCHEDRYK);
const ST = (from, to, hands) => songSteps(sliceNotes(SHCHEDRYK, from, to, hands));

// chords = [[midi, ..], ..] one per beat of `dt` ms, keys 15 ms apart, held 60 % of the beat
function run(steps, chords, { dt = 375, moveOn = true } = {}) {
  const M = createMatcher({ windowMs: 250, echoMs: ECHO_MS, moveOn });
  M.startTask({ steps: steps.map((ids) => ({ ids, exact: true })) });
  const ev = [], left = [], types = [], moved = [];
  chords.forEach((c, i) => c.forEach((k, j) => ev.push([i * dt + j * 15, 1, k], [i * dt + j * 15 + dt * 0.6, 0, k])));
  ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  for (const [t, on, k] of ev) {
    if (!on) { M.release(k, t); continue; }
    const r = M.press(k, t);
    types.push(r.type);
    if (r.left) left.push(r.left);
    if (r.moved) moved.push(r.moved);
  }
  return { errs: M.errs, done: M.done, step: M.stepIndex, left, types, moved };
}

// the same bars played evenly at `bpm`, with one change to the chord at `beat`
function bars4(from, to, hands, beat, change, bpm = 80) {
  const st = ST(from, to, hands), M = createMatcher({ windowMs: 250, echoMs: ECHO_MS, moveOn: true }), ev = [];
  M.startTask({ steps: st.map((s) => ({ ids: s.ids, exact: true })) });
  let hit = 0;
  for (const s of st) {
    const ids = Math.abs(s.t - beat) < 1e-6 ? (hit++, change(s.ids)) : s.ids;
    ids.forEach((k, j) => { const t = (s.t * 60000) / bpm + j * 12; ev.push([t, 1, k], [t + 250, 0, k]); });
  }
  assert.equal(hit, 1);
  ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  for (const [t, on, k] of ev) if (on) M.press(k, t); else M.release(k, t);
  return { errs: M.errs, done: M.done };
}

test('S2-2 a: bars 17-20, B♭4 for A4 at beat 49: one mistake, the run ends (was 17, stuck)', () => {
  assert.deepEqual(bars4(16, 20, 'B', 49, (ids) => ids.map((k) => (k === 69 ? 70 : k))), { errs: 1, done: true });
});

test('S2-2 b: bars 19-20, D4 left out at beat 56: one mistake, the run ends (was 8, stuck)', () => {
  assert.deepEqual(bars4(18, 20, 'B', 56, (ids) => ids.filter((k) => k !== 62)), { errs: 1, done: true });
});

test('one slip anywhere in bars 1-32: at most 2 mistakes and never lost, both hands', () => {
  for (let from = 0; from < 32; from += 4) {
    const st = ST(from, from + 4, 'B');
    for (let i = 1; i < st.length - 2; i++) {
      const ids = st[i].ids;
      const wrong = bars4(from, from + 4, 'B', st[i].t, (l) => l.map((k, j) => (j === l.length - 1 && !l.includes(k + 1) ? k + 1 : k)));
      assert.ok(wrong.done && wrong.errs <= 2, `wrong key, bars ${from + 1}.., step ${i}: ${JSON.stringify(wrong)}`);
      if (ids.length < 2) continue;
      const out = bars4(from, from + 4, 'B', st[i].t, (l) => l.slice(1));
      assert.ok(out.done && out.errs === 1, `left out, bars ${from + 1}.., step ${i}: ${JSON.stringify(out)}`);
    }
  }
});

test('a chord is left when the next one is played: what is open is one mistake, however many notes', () => {
  const r = run([[55, 62, 70], [69, 72], [74]], [[70], [69, 72], [74]]);
  assert.deepEqual([r.errs, r.done], [1, true]);
  assert.deepEqual(r.left, [{ from: 0, to: 1, miss: [{ index: 0, ids: [55, 62] }], errs: 1 }]);
});

test('a key both chords share belongs to the chord that waits; struck again with the next chord it counts there', () => {
  const r = run([[70, 74], [70, 72], [67], [65]], [[70], [70, 72], [67], [65]]);
  assert.deepEqual([r.errs, r.done], [1, true]);
  assert.deepEqual(r.left[0].miss, [{ index: 0, ids: [74] }]);
});

test('no right key in the chord yet: a key of the next chord is a wrong key, as before', () => {
  const M = createMatcher({ moveOn: true });
  M.startTask({ steps: [[60, 64], [62], [65]].map((ids) => ({ ids, exact: true })) });
  const r = M.press(62, 0);
  assert.equal(r.type, 'wrong');
  assert.equal(r.left, undefined);
  assert.equal(M.stepIndex, 0);
});

test('a slip inside the chord onto a key of the next chord stays a slip: the next chord is still to come', () => {
  const r = run([[60, 64], [65], [67]], [[60, 65], [65], [67]]);
  assert.deepEqual([r.errs, r.done, r.left.length], [1, true, 0]);
});

test('a whole step skipped: one mistake, the run finds its place again', () => {
  const r = run([[70], [69], [70], [67], [70], [69], [70], [67]], [[70], [], [70], [67], [70], [69], [70], [67]]);
  assert.deepEqual([r.errs, r.done], [1, true]);
});

test('a note left out among equal chords is counted when the chords change', () => {
  const r = run([[51, 60], [51, 60], [51, 60], [55, 62], [55, 62]], [[51, 60], [51], [51, 60], [55, 62], [55, 62]]);
  assert.deepEqual([r.errs, r.done], [1, true]);
  assert.deepEqual(r.left[0].miss, [{ index: 1, ids: [60] }]);
});

test('the chord with a mistake played again is no new mistake; single notes keep the short window', () => {
  const r = run([[69, 72], [70, 74], [67, 70], [65]], [[69, 73], [], [], [], [], [69, 72], [70, 74], [67, 70], [65]]);
  assert.deepEqual([r.errs, r.done], [1, true]);
});

test('a wrong key stands for the note that is really missing once its neighbour is played', () => {
  const r = run([[69, 72], [74]], [[71, 72], [74]]);
  assert.deepEqual([r.errs, r.done], [1, true]);
  assert.deepEqual(r.moved, [{ midi: 71, from: 72, to: 69 }]);
});

test('waiting steps (moveOn off) do not go on: the chord holds until it is right (W-1215-7)', () => {
  const r = run([[60, 64], [65], [67]], [[60], [65], [67]], { moveOn: false });
  assert.deepEqual([r.done, r.step, r.left.length], [false, 0, 0]);
});

test('Results: the row names the note he missed, not the one he played right (S2-5); a left-out note has a row', () => {
  const st = [{ t: 49, notes: [{ m: 69, t: 49, h: 'R' }, { m: 72, t: 49, h: 'R' }] }, { t: 50, notes: [{ m: 70, t: 50, h: 'R' }, { m: 74, t: 50, h: 'R' }] }];
  const g = wrongGroups([[0, 72, 64, 90, 49, 1], [40, 71, 64, 90, 49, 0], [400, 70, 64, 90, 50, 1]], st, [[50, [74], 1]]);
  assert.deepEqual(g.map((x) => [x.want, x.played, x.count, !!x.left]), [[69, [71], 1, false], [74, [], 0, true]]);
  assert.equal(wrongCount(g), '1 wrong key on 1 note, 1 note left out');
  assert.equal(wrongCount(g.slice(1)), '1 note left out');
  assert.equal(worstBar(g.slice(1), () => 3), 3);
});

test('the run field lo: stored, counted in its bar, a problem of its step', () => {
  const prog = emptyProgress(), st = ST(18, 20, 'B'), at = st.findIndex((s) => Math.abs(s.t - 56) < 1e-6);
  const keys = st.flatMap((s, i) => s.ids.filter((k) => !(i === at && k === 62)).map((k, j) => [i * 600 + j * 10, k, 64, 300, s.t, 1]));
  const base = { hands: 'B', ms: 5000, mode: 'notes', bpm: 80, tempo: 95, keys };
  recordRun(prog, 'shchedryk', '18-20', { ...base, errs: 1, lo: [[56, [62], 1]] }, 1e12, BS, { song: SHCHEDRYK });
  recordRun(prog, 'shchedryk', '18-20', { ...base, errs: 0, lo: [] }, 1e12 + 1e5, BS, { song: SHCHEDRYK });
  const [e, clean] = prog.log;
  assert.deepEqual(e.lo, [[56, [62], 1]]);
  assert.equal('lo' in clean, false);
  const bar = BS.findIndex((b) => 56 < b.t + b.len - 1e-6);
  assert.deepEqual(runBars(e, BS).errs, { [bar]: 1 });
  const A = readAttempt(e, { song: SHCHEDRYK, barList: BS });
  assert.equal(A.clean, false);
  assert.equal(A.wrong, 0);
  const x = A.events.filter((q) => q.problem);
  assert.deepEqual(x.map((q) => [q.beat, q.miss]), [[56, [62]]]);
  assert.ok(runStops(e, BS));
});

// ---- Going back after a slip (0.71.1, big check C1-1) ----
// plan = [[step index, right hand only], ..]
function played(from, to, plan, { low = false, dt = 600 } = {}) {
  const st = ST(from, to, 'B'), M = createMatcher({ windowMs: 250, echoMs: ECHO_MS, moveOn: true });
  M.startTask({ steps: st.map((s) => ({ ids: s.ids, exact: true })) });
  let mirror = 0, idx = 0; // what the song screen keeps from the results alone
  const take = (r) => {
    if (r.left) { mirror += r.left.errs; idx = r.left.to; }
    if (r.type === 'wrong') { mirror++; if (r.adv && r.adv.type === 'step') idx = r.adv.index + 1; }
    if (r.type === 'step') idx = r.index + 1;
    if (r.type === 'echo' && r.undo != null) mirror--;
    if (r.type === 'fix' && r.undo) mirror -= r.undo.filter((u) => u.wrong).length;
    assert.equal(mirror, M.errs);
    assert.ok(M.errs >= 0);
    if (!M.done) assert.equal(idx, M.stepIndex);
  };
  plan.forEach(([i, rightOnly], q) => {
    const keys = st[i].notes.filter((n) => !rightOnly || n.h === 'R').map((n) => n.m).sort((a, b) => (low ? a - b : b - a));
    keys.forEach((k, j) => take(M.press(k, q * dt + j * 10)));
    keys.forEach((k) => take(M.release(k, q * dt + 400)));
  });
  return { errs: M.errs, done: M.done };
}
const seq = (a, b, rightOnly = false) => Array.from({ length: Math.max(0, b - a) }, (_, i) => [a + i, rightOnly]);

test('C1-1: left hand missed on 2 or 3 chords, then played again from there: no more mistakes than chords missed (was 9)', () => {
  for (const [miss, back] of [[2, 2], [3, 3], [3, 2]]) {
    const n = ST(10, 14, 'B').length, plan = [...seq(0, 8), ...seq(8, 8 + miss, true), ...seq(8 + miss - back, n)];
    for (const low of [true, false]) {
      const r = played(10, 14, plan, { low });
      assert.ok(r.done && r.errs <= miss, `miss ${miss}, back ${back}: ${JSON.stringify(r)}`);
    }
  }
});

test('C1-1 anywhere in bars 9-28: going back up to two chords before the slip never costs a row of mistakes, the run ends', () => {
  for (const [from, to] of [[8, 12], [12, 16], [16, 20], [20, 24], [24, 28]]) {
    const st = ST(from, to, 'B'), both = (i) => new Set(st[i].notes.map((x) => x.h)).size === 2;
    for (let miss = 1; miss <= 3; miss++) for (let at = 1; at + miss <= st.length; at++) {
      if (!seq(at, at + miss).every(([i]) => both(i))) continue;
      for (let back = miss; back <= miss + 2 && back <= at + miss; back++) for (const low of [true, false]) {
        const r = played(from, to, [...seq(0, at), ...seq(at, at + miss, true), ...seq(at + miss - back, st.length)], { low });
        assert.ok(r.done && r.errs <= miss + 3, `bars ${from + 1}-${to}, step ${at}, miss ${miss}, back ${back}: ${JSON.stringify(r)}`);
      }
    }
  }
});

test('going back: the keys judged wrong before it was clear are taken back, the way back is neither right nor wrong', () => {
  const r = run([[48, 70], [50, 69], [52, 70], [53, 67], [55, 65]], [[70], [69], [48, 70], [50, 69], [52, 70], [53, 67], [55, 65]]);
  assert.deepEqual([r.errs <= 2, r.done], [true, true]);
  assert.ok(r.types.includes('fix'));
});

test('no going back: a second real slip after the first stays counted', () => {
  const st = [[48, 72], [50, 71], [52, 72], [53, 67], [55, 72], [57, 71], [59, 72], [60, 67]];
  const r = run(st, [[48, 72], [71], [52, 72], [53, 67], [55, 72], [57, 72], [59, 72], [60, 67]]); // left out at 1, C for B at 5
  assert.deepEqual([r.errs, r.done], [2, true]);
});

test('one chord of the way back with a single wrong key stays a mistake: it can as well be a slip', () => {
  const r = run([[48, 72], [48, 71], [48, 72], [48, 67], [50, 65]], [[48, 72], [71], [48, 72], [48, 72], [50, 65]]);
  assert.deepEqual([r.errs, r.done], [2, true]);
});
