// Keep Going (W1 B, plan "Guided learning" part 6): lost state and re-entry in timing.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTiming, rhythmScore } from '../js/engine/timing.js';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';
import { bars, sliceNotes } from '../js/engine/index.js';

const BEAT = 1000, T0 = 1000;
const bs = bars(SHCHEDRYK);
const barOf = (n) => { let b = 0; for (const x of bs) if (x.t <= n.t + 1e-6) b = x.i; return b; };
const rh = sliceNotes(SHCHEDRYK, 0, 8, 'R', bs).sort((a, b) => a.t - b.t);
const both = sliceNotes(SHCHEDRYK, 0, 8, 'B', bs).sort((a, b) => a.t - b.t);

// Plays the notes; lag(n, i) = beats behind the written time (null = not played). Returns the judge.
function play(notes, lag, o = {}) {
  const T = createTiming({ notes, beatMs: BEAT, t0: T0, fromBeat: notes[0].t, barStarts: bs.map((b) => b.t), ...o });
  const ev = [];
  notes.forEach((n, i) => { const l = lag(n, i); if (l == null) return; const at = T0 + (n.t - notes[0].t + l) * BEAT; ev.push([at, 1, n.m], [at + n.d * BEAT * 0.8, 0, n.m]); });
  ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const seen = [];
  // the app ticks every frame: here every 50 ms between the keys
  let now = T0;
  for (const [t, on, m] of ev) {
    for (; now < t; now += 50) { T.tick(now); const k = T.kgNow(); if (k.lost) seen.push(k.entry); }
    T.tick(t); if (on) T.press(m, t); else T.release(m, t);
  }
  T.tick(T0 + 60 * BEAT);
  return { T, seen };
}

test('the plan case: one beat behind after note 5 = one loss, not 27 issues + 12 extra keys', () => {
  const old = play(rh, (n, i) => (i >= 5 ? 1 : 0)).T.summary(barOf);
  assert.equal(old.issues.length, 27);
  assert.equal(old.extra, 12);
  const { T } = play(rh, (n, i) => (i >= 5 ? 1 : 0), { kg: true });
  const s = T.summary(barOf);
  assert.equal(s.issues.length, 0);
  assert.equal(s.extra, 0);
  assert.equal(s.lost.length, 1);
  assert.equal(s.lost[0].bar, 1); // note 5 is in bar 2
  assert.equal(s.lost[0].back, null); // never came back
  assert.deepEqual(s.raw, { issues: 27, extra: 12 });
  assert.equal(s.clean, false);
  const sc = rhythmScore(T, { beatMs: BEAT });
  assert.equal(sc.pass, false);
  assert.equal(sc.lost, 1);
  assert.equal(sc.missed, 0);
});

test('back in at the lit bar: the loss ends, the bars after count again', () => {
  // behind from note 5 (bar 2) to the end of bar 4, then on time from bar 5
  const { T, seen } = play(rh, (n, i) => (barOf(n) >= 4 ? 0 : i >= 5 ? 1 : 0), { kg: true });
  const s = T.summary(barOf);
  assert.equal(s.lost.length, 1);
  assert.equal(s.lost[0].backBar, 4);
  assert.equal(s.lost[0].first, false); // bars 3 and 4 were lit and passed first
  assert.equal(s.issues.length, 0);
  assert.equal(s.extra, 0);
  assert.deepEqual(s.bars, { inTime: 5, total: 8 }); // bars 1, 5-8
  assert.ok(seen.length && seen.every((b) => bs.some((x) => Math.abs(x.t - b) < 1e-6) || rh.some((n) => n.t === b && n.d >= 2)));
});

test('back on the first entry point lit: first = true', () => {
  // skips bar 2 (lost there), joins at the bar lit first
  const r1 = play(rh, (n) => (barOf(n) === 1 ? null : 0), { kg: true });
  const s = r1.T.summary(barOf);
  assert.equal(s.lost.length, 1);
  assert.equal(s.lost[0].first, true);
  assert.equal(s.lost[0].backBar, 2);
  assert.deepEqual(s.bars, { inTime: 7, total: 8 });
  assert.equal(s.issues.length, 0);
});

test('one missed note or one wrong key is a normal mistake, not a loss', () => {
  const { T } = play(rh, (n, i) => (i === 6 ? null : 0), { kg: true });
  const s = T.summary(barOf);
  assert.equal(s.lost.length, 0);
  assert.equal(s.issues.length, 1);
  assert.equal(s.issues[0].what, 'miss');
  const sc = rhythmScore(T, { beatMs: BEAT });
  assert.equal(sc.pass, true); // one missed note still passes (Viktor 2026-12-11)
});

test('both hands: dropping the left hand alone is not a loss', () => {
  const { T } = play(both, (n) => (n.h === 'L' && barOf(n) === 2 ? null : 0), { kg: true });
  const s = T.summary(barOf);
  assert.equal(s.lost.length, 0);
  assert.ok(s.issues.every((i) => i.what === 'miss' && i.h === 'L'));
});

test('without kg the judge is unchanged', () => {
  const a = play(rh, (n, i) => (i >= 5 ? 1 : 0)).T, b = play(rh, (n, i) => (i >= 5 ? 1 : 0), { kg: false }).T;
  assert.deepEqual(a.summary(barOf), b.summary(barOf));
  assert.equal(a.summary(barOf).lost, undefined);
  assert.equal(a.kgNow().on, false);
  assert.equal(rhythmScore(a, { beatMs: BEAT }).lost, undefined);
});

test('in time with kg: clean, every bar in time, passes', () => {
  const { T } = play(both, () => 0, { kg: true });
  const s = T.summary(barOf);
  assert.equal(s.clean, true);
  assert.deepEqual(s.bars, { inTime: 8, total: 8 });
  assert.equal(rhythmScore(T, { beatMs: BEAT }).pass, true);
});

test('extra keys inside a loss are not counted; outside they are', () => {
  const T = createTiming({ notes: rh, beatMs: BEAT, t0: T0, fromBeat: rh[0].t, barStarts: bs.map((b) => b.t), kg: true });
  const at = (n) => T0 + (n.t - rh[0].t) * BEAT;
  // bar 1 on time plus one stray key at its end
  for (const n of rh.filter((x) => barOf(x) === 0)) { T.tick(at(n)); T.press(n.m, at(n)); }
  T.press(40, at(rh.find((x) => barOf(x) === 1)) - 450);
  // bar 2: nothing but wrong keys
  for (const n of rh.filter((x) => barOf(x) === 1)) { for (let t = at(n) - 450; t <= at(n); t += 50) T.tick(t); T.press(n.m + 1, at(n)); }
  // the rest on time
  for (const n of rh.filter((x) => barOf(x) >= 2)) { for (let t = at(n) - 450; t <= at(n); t += 50) T.tick(t); T.press(n.m, at(n)); }
  T.tick(T0 + 60 * BEAT);
  const s = T.summary(barOf);
  assert.equal(s.lost.length, 1);
  assert.equal(s.extra, 1);
  assert.ok(s.raw.extra >= 4);
  assert.equal(T.extra, 1);
  assert.equal(T.extraAll, s.raw.extra);
});
