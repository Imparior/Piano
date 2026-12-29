// 0.100.1: words that said something else than what happened (Viktor's evening of 2026-12-28).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';
import { barStatus } from '../js/engine/mastery.js';

const H = 3600000, T0 = Date.UTC(2026, 11, 14, 20);
const learn = (h, ok = true) => ({ t: T0 + h * H, id: 'l' + h, kind: 'learn', hands: 'B', counted: true, done: true, stage: 'practice', from: 0, to: 4, pace: 1, shown: 1, names: 'hold', hints: [], free: true, bars: { 0: { p: ok ? 0 : 1, h: 0, ok } } });
const perf = (h, ok) => ({ t: T0 + h * H, id: 'p' + h, kind: 'perform', hands: 'B', counted: true, done: true, stage: 'perform', from: 0, to: 4, tempo: 95, shown: 1, names: 'hold', hints: [], free: true, bars: { 0: { p: ok ? 0 : 1, h: 0, ok } } });

test('an old failed Perform pass stops marking a bar that went clean the last 5 times', () => {
  const old = [learn(0), learn(1), learn(2), perf(3, true), perf(4, true), perf(40, false)];
  assert.ok(barStatus(old, 0, 'B').reasons.includes('cold'), 'right after it the mark stands');
  assert.ok(barStatus([...old, ...[60, 61, 62, 63].map((h) => learn(h))], 0, 'B').attention, 'four clean ones are not enough');
  const now = barStatus([...old, ...[60, 61, 62, 63, 64].map((h) => learn(h))], 0, 'B');
  assert.deepEqual([now.attention, now.reasons], [false, []]);
  assert.ok(barStatus([...old, ...[60, 61, 62, 63].map((h) => learn(h)), learn(64, false)], 0, 'B').attention, 'a slip among them keeps it');
});

test('the lesson summary names the check and the bars the planner opens next', () => {
  const session = { t: T0, min: 15, parts: [{ part: 'check', min: 1, items: [{ skill: 'kb.black.6' }], why: '' }] };
  const lad = { song: 'shchedryk', goal: 'Today: bar 28 with notes, joined to 26-27', steps: [] };
  const next = { parts: [{ part: 'piece', song: 'shchedryk', ladder: lad, from: 26, to: 28 }] };
  const s = E.sessionSummary(session, [{ ms: 1, n: 3, ok: 3 }], { next, songs: [{ id: 'shchedryk', title: 'Shchedryk (Carol of the Bells)' }], opens: 'bars 25-28' });
  assert.equal(s.good, 'Check without help: 3 of 3 first try');
  assert.match(s.next, /^Next time: Shchedryk.*, bars 25-28$/);
});

test('a check asks as many tries as its line says', () => {
  assert.equal(E.srCheckLen('ac', 2), E.SREAD.DRILL_N);
  const part = { part: 'check', min: 1, items: [{ skill: 'rd.acc', title: 'Sharps, flats and naturals', drill: { kind: 'sread', unit: 'ac' }, sec: 60, n: 2 }], why: '' };
  assert.equal(E.partRuns(part, {}).reduce((a, r) => a + (r.keys ? r.keys.length : r.n), 0), E.SREAD.DRILL_N);
  assert.match(E.planRows({ parts: [part] }, {})[0].text, /^10 first tries, only the first try counts$/);
});
