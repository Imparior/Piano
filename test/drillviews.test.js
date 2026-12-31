// Words and marks of the Rhythm and Keyboard drill screens (0.22.5, check thread). The views are pure string builders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';
import * as DV from '../js/drillviews.js';

test('tempo words: the slowest tempo is not shown as a step down', () => {
  const w = DV.tempoWords({ why: 'down', miss: 6, bpm: 30, up: 30, med: 1500 }, 2000);
  assert.match(w.head, /6 missed\. Tempo stays at 30 bpm, the slowest/);
  assert.doesNotMatch(w.head, /30 → 30/);
  assert.equal(w.cap, 'stays');
  assert.match(DV.tempoWords({ why: 'down', miss: 5, bpm: 60, up: 55, med: 800 }, 1000).head, /5 missed: 60 → 55 bpm/);
});

test('tempo words: a good round after a step back says what it waits for', () => {
  const w = DV.tempoWords({ why: 'steady', miss: 0, bpm: 65, up: 65, to: 70, med: 650 }, 923);
  assert.match(w.head, /Clean\. One more round like this and the tempo goes up to 70 bpm/);
  assert.match(w.why, /two good rounds in a row/);
  assert.equal(w.cap, 'stays');
});

test('the tempo bar shows the jump zone that the rule table names', () => {
  const h = DV.beatShare(2000, 600);
  assert.match(h, /class="z0" style="width:40%"><b>up to \+30<\/b>/);
  const widths = [...h.matchAll(/class="z\d" style="width:([\d.]+)%"/g)].map((m) => +m[1]);
  assert.equal(Math.round(widths.reduce((a, b) => a + b, 0)), 100);
});

test('Shifts card: the octave is small and "position" has its own line (G4 position did not fit the ring)', () => {
  const q = E.shiftRound(0);
  const h = DV.shiftCard({ step: 0, st: 'wait', cur: q[0], q, i: 1, bpm: 30, frac: 0, pressed: [], res: [] });
  assert.match(h, /<div class="pos [^>]*>[CG]<sub>[45]<\/sub><\/div><div class="posw">position<\/div>/);
  const b = E.shiftRound(2);
  assert.doesNotMatch(DV.shiftCard({ step: 2, st: 'wait', cur: b[0], q: b, i: 1, bpm: 30, frac: 0, pressed: [], res: [] }), /posw/);
});

test('Shifts result: missed moves are marked missed, the slowest landed move slowest', () => {
  const res = [{ ok: false, ms: 0, move: 'C4 → G4 · up a fifth', why: 'narrow' }, { ok: true, ms: 900, move: 'C4 → G4 · up a fifth' }, { ok: true, ms: 2600, move: 'G4 → C5 · up a fourth' }, { ok: true, ms: 1200, move: 'C5 → C4 · down an octave' }];
  const data = {}, r = E.shiftFinish(data, 0, 30, res);
  const h = DV.vShiftDone({ shSum: { ...r, step: 0, n: res.length, open: 1 } });
  const rows = h.split('class="prow2"').slice(1).filter((x) => /Landed/.test(x));
  assert.match(rows[0], /C4 → G4[\s\S]*the hand was too narrow/);
  assert.match(rows[0], /class="no noc"/); // the ✗ mark
  assert.match(rows.find((x) => /G4 → C5/.test(x)), />slowest, /);
  assert.equal(rows.filter((x) => />slowest, /.test(x)).length, 1);
});
