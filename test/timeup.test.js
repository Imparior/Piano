// 0.72.1 big check F5: a block whose time ran out is not "Clean" and comes back; a control try is from memory only on
// learned notes; every started piece gets a turn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SHCHEDRYK as SONG } from '../js/songs/shchedryk.js';
import { bars, sliceNotes, steps as songSteps } from '../js/engine/song.js';
import { songHash } from '../js/engine/attempts.js';
import { GUIDE, guideContext, guideNext, guidePlan, guideRecord, fragments } from '../js/engine/guide.js';
import { stepAfter, blockSteps, sitLine, sitRows } from '../js/engine/guiderun.js';
import { guideMemory } from '../js/engine/guide.js';

guideMemory(true); // from memory planning is off since 0.100.0; these tests check the path itself

const BS = bars(SONG), ARR = songHash(SONG), MIN = 60000, TZ = 300;
const NOW = Date.UTC(2026, 11, 20, 18, 0);
let seq = 0;
// one clean run of bars [from, to) with real key rows at the score's pace
function run(t, from, to, o = {}) {
  const hands = o.hands || 'B', keys = [];
  for (const s of songSteps(sliceNotes(SONG, from, to, hands, BS))) {
    const at = Math.round(((s.t - BS[from].t) * 60000) / 84) + 400;
    s.ids.forEach((m, j) => keys.push([at + j * 8, m, 60, 250, s.t, 1]));
  }
  if (o.wrong) keys.unshift([keys[0][0] - 120, keys[0][1] + 5, 60, 90, keys[0][4], 0]); // a wrong key: this run is not clean
  return { id: 'r' + ++seq, t, song: SONG.id, range: from + '-' + to, hands, mode: o.mode || 'notes', tempo: 100, bpm: 84, ms: keys[keys.length - 1][0] + 300, keys, errs: o.wrong ? 1 : 0, src: 'free', arr: ARR, names: 'hold', hints: [], stage: 'practice' };
}
const FR = fragments(SONG);
// one with-notes run today on each of the first n fragments, with a wrong key: started, never clean yet
const started = (n) => FR.slice(0, n).map((p, i) => run(NOW - 3 * 60 * MIN + i * MIN, p.from, p.to, { wrong: true }));
const ctxOf = (log, blocks = []) => {
  let guide = {};
  for (const [b, res, t] of blocks) guide = guideRecord(guide, b, res, t, TZ);
  return guideContext(SONG, log, { now: NOW, tz: TZ, guide });
};
const sit = (o = {}) => ({ minutes: 60, type: 'normal', now: NOW, start: NOW, done: [], ...o });
const block = (kind, p) => ({ kind, from: p.from, to: p.to, hands: 'B', mode: 'learn', minutes: 6 });

test('time up on a step that is not passed is not a clean block', () => {
  const blk = block('learn', FR[0]), step = { id: 'R', need: 3, hands: 'R', mode: 'notes', from: FR[0].from, to: FR[0].to };
  const r = stepAfter(blk, step, [{ ok: true }], { elapsedMin: 7 });
  assert.deepEqual(r, { act: 'end', ok: null, why: 'time' });
  assert.equal(sitLine({ end: 'time', ok: null, tries: 1 }), 'Time is up');
  const [row] = sitRows([{ ...blk, end: 'time', tries: 1, left: ['Right hand', 'Memory'] }]);
  assert.match(row.sub, /still to do: right hand, memory$/i);
  assert.equal(row.res, 'Time is up');
});

test('a time-up block comes first in a later sitting of the day, with its steps, and a later done block closes it', () => {
  const log = started(1), p = FR[0];
  const rec = [block('new', p), { end: 'time', tries: 1 }, NOW - 60 * MIN];
  const b = guideNext(ctxOf(log, [rec]), sit());
  assert.equal(b.unfinished, true);
  assert.equal(b.kind, 'learn'); // the bars are started now: not Explore runs again
  assert.deepEqual([b.from, b.to], [p.from, p.to]);
  assert.match(b.why, /time was up/);
  const ids = blockSteps(b, SONG).map((s) => s.id);
  assert.ok(!ids.includes('listen') && ids.includes('memory'), ids.join(','));
  const closed = guideNext(ctxOf(log, [rec, [block('learn', p), { end: 'done', ok: true, tries: 3 }, NOW - 30 * MIN]]), sit());
  assert.ok(!closed || !closed.unfinished);
  const skipped = guideNext(ctxOf(log, [rec, [block('learn', p), { end: 'skip', tries: 0 }, NOW - 30 * MIN]]), sit());
  assert.ok(!skipped || !skipped.unfinished);
});

test('in the same sitting a time-up block does not come back at once', () => {
  const p = FR[0];
  const plan = guideNext(ctxOf(started(1)), sit({ done: [{ ...block('learn', p), end: 'time', ok: null, tries: 1, t: NOW - MIN }] }));
  assert.ok(!plan || !(plan.kind === 'learn' && plan.from === p.from));
});

test('a time-up seam the planner no longer asks for is dropped', () => {
  const b = guideNext(ctxOf(started(1), [[{ kind: 'seam', from: 3, to: 5, hands: 'B', mode: 'learn', minutes: 5 }, { end: 'time', tries: 2 }, NOW - 60 * MIN]]), sit());
  assert.ok(!b || !(b.kind === 'seam' && b.from === 3));
});

test('the control try (off since 0.76.0) is with the notes while the notes are not learned', (t) => {
  GUIDE.control = true;
  t.after(() => { GUIDE.control = false; });
  const p = FR[0], done = [{ ...block('learn', p), end: 'done', ok: true, tries: 3, t: NOW - MIN, minutes: 60 }];
  const c = guideNext(ctxOf(started(1)), sit({ minutes: 15, start: NOW - 13 * MIN, done }));
  assert.equal(c.kind, 'control');
  assert.equal(c.mode, 'learn');
  assert.match(c.why, /with the notes/);
  const steps = blockSteps(c, SONG);
  assert.deepEqual(steps.map((s) => [s.mode, s.once]), [['notes', true]]);
  // learned on two days: from memory
  const log = [];
  for (let d = 3; d > 0; d--) for (let k = 0; k < 4; k++) log.push(run(NOW - d * 24 * 60 * MIN + k * 3 * MIN, p.from, p.to));
  const m = guideNext(ctxOf(log), sit({ minutes: 15, start: NOW - 13 * MIN, done }));
  assert.equal(m.mode, 'memory');
  assert.equal(blockSteps(m, SONG)[0].mode, 'recall');
});

test('every started fragment gets a turn after the first ones while there is time', () => {
  const n = GUIDE.learnMax + 2;
  const plan = guidePlan(ctxOf(started(n)), sit({ minutes: null })).blocks;
  const long = guidePlan(ctxOf(started(n)), sit({ minutes: 60 })).blocks;
  const learned = long.filter((b) => b.kind === 'learn').map((b) => b.from);
  assert.deepEqual(learned, FR.slice(0, n).map((p) => p.from));
  assert.ok(!long.some((b) => b.kind === 'new'), 'new bars stay closed');
  assert.ok(plan.length);
});
