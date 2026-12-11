import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';

const B = 1000; // 60 bpm
// Plays a run: offs[k] = offset in beats of note k (null = not played), len = held share of the written length
function play(p, { offs = () => 0, len = () => 0.9, t0 = 10000, extra = [], quietDrift = 0 } = {}) {
  const J = E.runJudge(p, t0, B);
  const ns = E.runNotes(p);
  const ev = [];
  ns.forEach((n, k) => {
    const o = offs(k, n); if (o === null) return;
    const drift = n.bar >= 2 && n.bar <= 3 ? quietDrift * (n.t - 2 * p.sig) : n.bar >= 4 ? quietDrift * 2 * p.sig : 0;
    const at = t0 + (n.t + o + drift) * B;
    ev.push([at, 'on'], [at + len(k, n) * n.d * B, 'off']);
  });
  for (const x of extra) ev.push([t0 + x * B, 'on'], [t0 + x * B + 100, 'off']);
  ev.sort((a, b) => a[0] - b[0] || (a[1] === 'off' ? -1 : 1));
  J.presses = [];
  for (const [t, k] of ev) { if (k === 'on') { J.press(0, t); J.presses.push(t); } else J.release(0, t); J.tick(t); }
  J.tick(t0 + 100 * B);
  return J;
}

test('basics: teaching order, two open at a time, a locked one names what it waits for', () => {
  const data = E.emptyData();
  let st = E.basicsState(data);
  assert.deepEqual(st.map((x) => x.st), ['now', 'open', 'lock', 'lock', 'lock', 'lock', 'lock']);
  assert.equal(st[2].why, 'Opens after Quarters passes');
  data.pat = { quarters: { best: 72 }, halves: { best: 66 }, rests: { best: 60 } };
  st = E.basicsState(data);
  assert.deepEqual(st.map((x) => x.st), ['pass', 'pass', 'pass', 'now', 'open', 'lock', 'lock']);
  assert.equal(st[5].why, 'Opens after Eighths in pairs passes');
});

test('patterns of Shchedryk: one per bar rhythm, both hands, identical rhythms once', () => {
  const ps = E.piecePatterns(SHCHEDRYK);
  const motif = ps.find((p) => p.name === 'Quarter, 2 eighths, quarter');
  assert.ok(motif); assert.equal(motif.sig, 3); assert.deepEqual(motif.bars[0], [[0, 1], [1, 0.5], [1.5, 0.5], [2, 1]]);
  assert.match(motif.where, /^Right hand, bars 1–16, 20–23 · 20 times$/);
  assert.ok(motif.tags.includes('eighths') && motif.tags.includes('3/4'));
  const bells = ps.find((p) => p.name === 'Quarter, 4 eighths'); assert.ok(bells); assert.match(bells.where, /bars 17–19/);
  const long = ps.find((p) => p.name === 'Dotted half'); assert.ok(long); assert.match(long.where, /Left hand every bar/); assert.match(long.where, /Right hand, bar 24/);
  assert.ok(long.tags.includes('long'));
  assert.equal(new Set(ps.map((p) => p.id)).size, ps.length);
  for (const p of ps) assert.match('pat:' + p.id, /^[a-z][a-z0-9]*:\S{1,60}$/);
});

test('random pattern only from what passed', () => {
  const data = E.emptyData();
  assert.equal(E.randomPattern(data), null);
  data.pat = { quarters: { best: 60 }, eighths: { best: 60 } };
  for (let i = 0; i < 30; i++) {
    const p = E.randomPattern(data);
    assert.equal(p.bars.length, 2);
    assert.match('pat:' + p.id, /^[a-z][a-z0-9]*:\S{1,60}$/, 'log key fits the store');
    for (const b of p.bars) { assert.equal(b[0][0], 0, 'beat 1 has a note'); assert.ok(b.every(([, ln]) => ln === 1 || ln === 0.5)); assert.equal(b.reduce((a, [, l]) => a + l, 0), 4); }
  }
});

test('start rule C: the first key snaps bar 1 to the nearest click', () => {
  const p = E.BASICS[0];
  assert.equal(E.snapStart(p, 5420, 1000, 1000), 5000);
  assert.equal(E.snapStart(p, 5600, 1000, 1000), 6000);
});

test('score: on the beat, lengths, pass rule, metronome drop-out', () => {
  const p = E.BASICS[3]; // eighths in pairs, 36 notes in 6 bars
  let J = play(p), sc = E.scoreRun(p, J, { bpm: 60, quiet: [2, 3], presses: J.presses });
  assert.equal(sc.total, 36); assert.equal(sc.onBeat, 36); assert.equal(sc.pass, true); assert.equal(sc.lengthsHeld, 36);
  assert.equal(sc.qTempo, 60); assert.equal(sc.backOff, 0);
  assert.ok(sc.per.every((b) => b.on === b.n)); assert.deepEqual(sc.per.map((b) => b.q), [false, false, true, true, false, false]);
  sc = E.scoreRun(p, play(p, { len: (k, n) => (n.d === 0.5 && k % 6 === 1 ? 0.3 : 0.9) }), { bpm: 60 });
  assert.equal(sc.lengthsHeld, 30, 'eighths released at 30 % are short');
  sc = E.scoreRun(p, play(p, { offs: (k) => (k === 7 ? null : 0) }), { bpm: 60 });
  assert.equal(sc.missed, 1); assert.equal(sc.pass, true, 'one missed note of 36 passes (Viktor 2026-12-11)'); assert.equal(E.patWhy(sc), '');
  sc = E.scoreRun(p, play(p, { offs: (k) => (k === 7 || k === 20 ? null : 0) }), { bpm: 60 });
  assert.equal(sc.missed, 2); assert.equal(sc.pass, false, 'two missed notes fail');
  assert.equal(E.patWhy(sc), '2 missed notes (at most 1)');
  sc = E.scoreRun(p, play(p, { extra: [0.25, 4.25] }), { bpm: 60 });
  assert.equal(sc.extra, 2); assert.equal(sc.pass, false, 'two extra keys fail');
  sc = E.scoreRun(p, play(p, { offs: (k) => (k % 6 === 0 ? 0.2 : 0) }), { bpm: 60 });
  assert.equal(sc.onBeat, 30); assert.equal(sc.pass, false, '30 of 36 is under 85 %');
  assert.equal(E.patWhy(sc), '83 % on the beat (85 % passes)');
  // rushing without the click: each beat 10 % short in bars 3-4, back early
  J = play(p, { quietDrift: -0.1 }); sc = E.scoreRun(p, J, { bpm: 60, quiet: [2, 3], presses: J.presses });
  assert.ok(sc.qTempo >= 66 && sc.qTempo <= 67, 'played about 67 bpm: ' + sc.qTempo);
  assert.ok(sc.backOff < -0.4, 'came back early: ' + sc.backOff);
  assert.equal(E.tempoHeld(61, 60), true); assert.equal(E.tempoHeld(67, 60), false);
});

test('finish: two passes in a row raise the tempo 10 %, log entry with tags, practiced after two different patterns', () => {
  const data = E.emptyData(), p = E.BASICS[0], q = E.BASICS[1];
  const good = E.scoreRun(p, play(p), { bpm: 60 });
  let r = E.patFinish(data, p, good, { bpm: 60, drop: true, now: 100 });
  assert.equal(r.pass, true); assert.equal(r.second, false); assert.equal(r.up, 60); assert.equal(r.practiced, null);
  assert.deepEqual(r.entry.tags, ['pulse', 'quarters', '4/4', 'fade']); assert.equal(r.entry.key, 'pat:quarters'); assert.equal(r.entry.n, 24); assert.equal(r.entry.ok, 24);
  data.log.push(r.entry);
  r = E.patFinish(data, p, good, { bpm: 60, now: 200 });
  assert.equal(r.second, true); assert.equal(r.up, 66); assert.equal(E.patBpm(data, 'quarters'), 66); assert.equal(r.practiced, null, 'the same pattern twice');
  data.log.push(r.entry);
  const gq = E.scoreRun(q, play(q), { bpm: 60 });
  r = E.patFinish(data, q, gq, { bpm: 60, now: 300 });
  assert.equal(r.practiced, 'quarters', 'two different patterns passed in a row, shared tag');
  const bad = E.scoreRun(p, play(p, { offs: () => null }), { bpm: 66 });
  r = E.patFinish(data, p, bad, { bpm: 66, now: 400 });
  assert.equal(r.pass, false); assert.equal(data.pat.quarters.pass, 0); assert.equal(data.pat.quarters.best, 60);
});
