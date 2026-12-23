// "Own pace" (0.74.0, big check F6, claim z26): a timed run without a click is judged at the player's own tempo, rows and all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSong, bars, sliceNotes } from '../js/engine/song.js';
import { judgeRun } from '../js/engine/rjudge.js';
import { ownTiming, atOwnPace, noClickRun } from '../js/engine/ownpace.js';
import { createTiming } from '../js/engine/timing.js';
import { pairExtras } from '../js/engine/wrongkeys.js';
import { readAttempt, songHash } from '../js/engine/attempts.js';

// a repeating figure, as Shchedryk's: four bars alike, then one that is not
const SONG = makeSong({ id: 'own', title: 'own', bpm: 84, sig: [3, 4], rh: [...Array(4).fill('B♭4:1.5 A4:0.5 B♭4:1'), 'G4:1 F4:1 D4:1'].join(' | ') });
const BS = bars(SONG);
const NOTES = sliceNotes(SONG, 0, 5, 'R', BS);
const BM = 60000 / 84;

// every note played at `pace` times the set tempo, held 80 %
const play = (notes, pace, extra = []) => [...notes.map((n) => ({ t: (n.t * BM) / pace, m: n.m, hold: (n.d * BM * 0.8) / pace })), ...extra].sort((a, b) => a.t - b.t).map((k, i) => ({ ...k, i }));
const judged = (notes, keys, o = {}) => {
  const J = judgeRun({ notes, keys, beatMs: BM, t0: 0, fromBeat: 0, clock: false, bars: BS });
  return { J, own: ownTiming(J, { notes, keys, t0: 0, fromBeat: 0, ...o }) };
};
const rowsOf = (keys, own) => keys.map((k) => [k.t, k.m, 80, k.hold, ...own.rows.get(k.i)]);

test('all notes right at 1.4 x or 0.6 x the set tempo: every key is its note, none listed as wrong', () => {
  for (const pace of [0.6, 0.9, 1.4]) {
    const keys = play(NOTES, pace), { J, own } = judged(NOTES, keys);
    assert.equal(J.passPerf, true, 'pace ' + pace);
    const rows = rowsOf(keys, own);
    assert.equal(rows.filter((r) => r[5] === 0).length, 0, 'pace ' + pace);
    assert.deepEqual(rows.map((r) => r[4]), NOTES.map((n) => n.t));
    assert.ok(own.T.states.every((s) => s.j === 'ok' && !s.short));
    assert.deepEqual(pairExtras(own.T.states, rows, { t0: 0, beatMs: own.bm }).groups, []);
    // held to the set tempo the same keys used to come out wrong
    if (pace !== 1) {
      const T = createTiming({ notes: NOTES, beatMs: BM, t0: 0 });
      assert.ok(keys.filter((k) => T.press(k.m, k.t).type === 'extra').length > 0, 'pace ' + pace);
    }
  }
});

test('a wrong key and a left out note stay what they are', () => {
  const keys = play(NOTES, 1.4);
  keys[4] = { ...keys[4], m: keys[4].m + 1 };
  keys.splice(8, 1);
  keys.forEach((k, i) => { k.i = i; });
  const { J, own } = judged(NOTES, keys);
  assert.deepEqual(J.issues.map((x) => x.what).sort(), ['miss', 'wrong']);
  const g = pairExtras(own.T.states, rowsOf(keys, own), { t0: 0, beatMs: own.bm }).groups;
  assert.equal(g.length, 1);
  assert.equal(g[0].n, NOTES[4]);
  assert.equal(own.T.states.filter((s) => s.j === 'miss').length, 2);
});

test('a part of a repeating figure reads from its start, so it does not look finished', () => {
  const part = NOTES.filter((n) => n.t < 9); // bars 1-3 of 5
  const { J } = judged(NOTES, play(part, 0.8));
  assert.deepEqual(J.onsets.map((o) => o.at != null), NOTES.map((n) => n.t < 9));
});

test('a run broken off judges only up to where he got', () => {
  const part = NOTES.filter((n) => n.t < 6);
  const { own } = judged(NOTES, play(part, 1.3), { cut: true });
  assert.equal(own.issues.length, 0);
  assert.equal(own.T.states.filter((s) => s.j === 'miss').length, 0);
  assert.equal(own.T.states.filter((s) => s.j === null).length, NOTES.length - part.length);
  assert.equal(own.reached, part[part.length - 1].t);
});

// an old row: the key rows held to the set tempo, as 0.72.0 stored them
function oldRun(pace, over = {}) {
  const T = createTiming({ notes: NOTES, beatMs: BM, t0: 0 });
  const keys = play(NOTES, pace).map((k) => { const r = T.press(k.m, k.t); return [Math.round(k.t), k.m, 80, Math.round(k.hold), r.type === 'note' ? r.s.n.t : null, r.type === 'note' ? 1 : 0]; });
  T.tick(1e9);
  const sum = T.summary(() => 0);
  return { t: 1, song: 'own', range: '0-5', hands: 'R', mode: 'perf', metro: false, tempo: 100, bpm: 84, ms: 20000, pass: false, arr: songHash(SONG), rhythm: sum.issues, errs: sum.issues.length + sum.extra, extra: sum.extra, keys, ...over };
}

test('an old run without the click is judged again as it is read; the stored row stays', () => {
  const e = oldRun(1.4), before = JSON.stringify(e);
  assert.ok(e.errs > 0 && e.keys.some((k) => k[5] === 0), 'the old row holds the false wrong keys');
  const r = atOwnPace(e, SONG);
  assert.equal(r.errs, 0);
  assert.equal(r.pass, true);
  assert.equal(r.keys.filter((k) => k[5] === 0).length, 0);
  assert.equal(JSON.stringify(e), before);
  assert.equal(atOwnPace(e, SONG), r, 'judged once per row');
  const A = readAttempt(e, { song: SONG });
  assert.equal(A.problem, 0);
  assert.equal(A.pass, true);
  assert.ok(Object.values(A.bars).every((b) => b.ok && !b.bad));
});

test('runs with a click, and rows of another arrangement, are read as stored', () => {
  for (const e of [oldRun(1.4, { metro: true }), oldRun(1.4, { pm: { rtt: 40 } }), oldRun(1.4, { mode: 'rhythm' }), oldRun(1.4, { rt: { v: 1, j: { clk: 1 } } }), oldRun(1.4, { arr: 'other' }), oldRun(1.4, { own: 1 }), oldRun(1.4, { end: 'unjudged' })]) assert.equal(atOwnPace(e, SONG), e);
  assert.equal(noClickRun({ mode: 'rhythm', rt: { j: { clk: 0 } } }), true); // Alone without the click
  assert.equal(noClickRun({ mode: 'perf', metro: false, bpm: 50 }), false); // under 60 bpm the click stays on
});

test('a wrong key in a finished Perform run makes the bar bad; timing alone does not', () => {
  const base = { t: 1, song: 'own', range: '0-2', hands: 'R', mode: 'perf', metro: true, tempo: 100, bpm: 84, pass: false, keys: [] };
  const A = readAttempt({ ...base, errs: 2, rhythm: [{ bar: 0, what: 'late', m: 70 }, { bar: 1, what: 'wrong', m: 70 }] }, { song: SONG });
  assert.equal(!!A.bars[0].bad, false);
  assert.equal(A.bars[1].bad, true);
});
