// 0.101.0 (Viktor 2026-12-28 "Все пять"): the five changes of the lesson tasks. 1 the app cuts a task itself after 3 fails,
// 2 joins are taught, 3 a lesson starts from what stopped him, 4 no empty steps, 5 Today without what he knows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SHCHEDRYK as SONG } from '../js/songs/shchedryk.js';
import { bars, sliceNotes, winNotes, steps as songSteps } from '../js/engine/song.js';
import { songHash } from '../js/engine/attempts.js';
import { GUIDE, guideCandidates, guideContext, guideNext, fragments, runPlaces, wholeRun } from '../js/engine/guide.js';
import { blockSteps, cutLine, cutOf, gBlockLine, leadOnly, stepAfter, tryTrouble, wholeAgain, withCut, withOffer } from '../js/engine/guiderun.js';
import { lhBars, lhJump } from '../js/engine/lhmap.js';
import { knownSkills, skillOf } from '../js/engine/skills.js';
import { buildSession } from '../js/engine/generator.js';
import { LESSON_SONGS, WARMUPS, DRILLS, CIRCLE } from '../js/songs/lessonsongs.js';

const BS = bars(SONG), ARR = songHash(SONG), MIN = 60000, DAY = 24 * 60 * MIN, T0 = Date.UTC(2026, 11, 20, 14, 0);
// stops = { bar (0-based): ms before its first note }, wrong = [bars with a wrong key before their first note]
const run = (t, from, to, { stops = {}, wrong = [], hands = 'B' } = {}) => {
  const keys = [], late = (b) => Object.entries(stops).reduce((s, [bar, ms]) => s + (b >= BS[bar].t - 1e-6 ? ms : 0), 0);
  for (const s of songSteps(sliceNotes(SONG, from, to, hands, BS))) {
    const at = Math.round((s.t - BS[from].t) * 714 + late(s.t)) + 400;
    if (wrong.some((b) => Math.abs(BS[b].t - s.t) < 1e-6)) keys.push([at - 200, 97, 60, 90, s.t, 0]);
    s.ids.forEach((m, j) => keys.push([at + j * 8, m, 60, 250, s.t, 1]));
  }
  return { id: 'x' + t + from, t, song: SONG.id, range: from + '-' + to, hands, mode: 'notes', tempo: 100, bpm: 84, ms: keys[keys.length - 1][0] + 300, keys, errs: wrong.length, src: 'free', arr: ARR, names: 'off', stage: 'practice' };
};
const learned = fragments(SONG, BS).map((p, i) => run(T0 + i * MIN, p.from, p.to));
const NOW = T0 + 5 * DAY;
const ctxOf = (log, blocks = []) => guideContext(SONG, log, { now: NOW, tz: 300, guide: { days: { 1: { blocks } } } });
const sit = (o = {}) => ({ minutes: 15, type: 'normal', start: NOW, now: NOW, done: [], ...o });
const tries = (...es) => es.map((e) => ({ ok: false, tr: tryTrouble(e, SONG, BS) }));
const whole57 = { id: 'B', hands: 'B', mode: 'notes', from: 56, to: 60, need: 1 };
const block = { kind: 'learn', from: 56, to: 60, hands: 'B', minutes: 6 };

test('1: three tries not clean, mostly at bar 60: bars 59-60, then the whole step again', () => {
  const t = tries(run(T0, 56, 60, { wrong: [59] }), run(T0, 56, 60, { wrong: [57, 59] }), run(T0, 56, 60, { stops: { 59: 2000 } }));
  assert.equal(stepAfter(block, whole57, t.slice(0, 2)).act, 'again');
  const r = stepAfter(block, whole57, t);
  assert.equal(r.act, 'cut');
  assert.deepEqual(r.cut, { from: 58, to: 60, bar: 59 });
  assert.equal(cutLine(r.cut), 'Bar 60 stops you, only bars 59–60 now');
  const w = withCut([whole57], 0, r.cut);
  assert.deepEqual(w.steps.map((s) => [s.from, s.to, s.need]), [[58, 60, 1], [56, 60, 1]]);
  assert.deepEqual(wholeAgain(w.steps, 0).steps.map((s) => [s.from, s.to]), [[56, 60]]);
  assert.equal(stepAfter(block, w.steps[0], [{ ok: true, tr: [] }]).act, 'pass', 'the cut passes on one clean try');
  assert.equal(stepAfter(block, w.steps[0], t).act, 'offer', 'a cut is never cut again');
});

test('1: never twice in a row for the same step', () => {
  const t = tries(...[1, 2, 3].map(() => run(T0, 56, 60, { wrong: [59] }))), again = { ...whole57, wasCut: true };
  assert.equal(stepAfter(block, again, t).act, 'offer', 'after a cut the next three bring the offer');
  assert.equal(stepAfter(block, again, [...t, ...t]).act, 'cut', 'and the three after them a cut again');
});

test('1: the cut is always less than the step', () => {
  for (const [from, to] of [[56, 58], [56, 57], [56, 60]]) for (let b = from; b < to; b++) {
    const c = cutOf({ mode: 'notes', from, to }, [{ ok: false, tr: [{ bar: b, beat: 0, wrong: true, ms: 0 }] }]);
    if (to - from === 1) assert.equal(c, null);
    else assert.ok(c.to - c.from < to - from && c.from <= b && c.to > b && c.from >= from && c.to <= to, `${from}-${to} bar ${b}: ${JSON.stringify(c)}`);
  }
  assert.equal(cutOf({ mode: 'rhythm', from: 56, to: 60 }, []), null);
});

test('2: a join: the left hand over the bar line when it changes, then both hands, up to 3 tries', () => {
  const b = { kind: 'seam', bar: 32, from: 31, to: 33, hands: 'B', minutes: 2, tries: 3, lhFirst: true, wrongKey: 'move' };
  const st = blockSteps(b, SONG, BS);
  assert.deepEqual(st.map((s) => [s.hands, s.max]), [['L', 3], ['B', 3]]);
  const ns = winNotes(sliceNotes(SONG, st[0].from, st[0].to, 'L', BS), st[0].win), J = lhJump(SONG, 32, BS);
  assert.deepEqual([...new Set(ns.map((n) => n.t))].length, 2, 'two sounds: the last one before the bar line, the first one after');
  assert.deepEqual(ns.map((n) => n.m).sort((x, y) => x - y), J.keys.flat().sort((x, y) => x - y));
  const no = { ok: false, tr: [] }, yes = { ok: true, tr: [] };
  assert.equal(stepAfter(b, st[0], [no, no]).act, 'again');
  assert.equal(stepAfter(b, st[0], [no, no, no]).act, 'next', 'the left hand step ends after three, the lesson goes on');
  assert.equal(stepAfter(b, st[0], [no, yes]).act, 'pass');
  assert.deepEqual(stepAfter(b, st[1], [no, no, no]), { act: 'end', ok: false, why: 'tries' });
  assert.equal(stepAfter(b, st[1], [no, yes]).act, 'pass');
  assert.equal(gBlockLine(b).title, 'Join bars 32 and 33');
  assert.match(gBlockLine(b).sub, /left hand first, up to 3 tries/i);
  // where the left hand stays there is no step for it alone
  const map = lhBars(SONG, BS), stay = BS.findIndex((_, i) => i > 0 && map[i].groups.length && map[i - 1].groups.length && !lhJump(SONG, i, BS, map));
  assert.ok(stay > 0);
  assert.deepEqual(blockSteps({ ...b, bar: stay, from: stay - 1, to: stay + 1 }, SONG, BS).map((s) => s.hands), ['B']);
});

test('3: a whole run since the last lesson: the lesson starts with what cost him most there, before any review', () => {
  const whole = run(NOW - 60 * MIN, 0, BS.length, { stops: { 12: 900, 24: 5000, 26: 3000, 56: 4000 }, wrong: [21] });
  const log = [...learned, whole], c = ctxOf(log);
  assert.equal(wholeRun(c).t, whole.t);
  assert.deepEqual(runPlaces(c).slice(0, 2).map((x) => x.p.from), [24, 56]);
  const b = guideNext(c, sit());
  assert.deepEqual([b.kind, b.from, b.to, b.run], ['learn', 24, 28, true]);
  assert.match(b.why, /your last whole run lost about \d+ s here/);
  // a lesson after that run: it starts as usual
  const later = guideNext(ctxOf(log, [{ kind: 'seam', from: 11, to: 13, end: 'done', t: whole.t + MIN }]), sit());
  assert.ok(!later.run);
  // his button under the run's result asks for three places, one after another
  const done = [];
  for (let k = 0; k < 3; k++) { const x = guideNext(c, sit({ work: 3, done })); assert.ok(x.run, 'place ' + k); done.push({ ...x, end: 'done', ok: true, t: NOW }); }
  assert.equal(new Set(done.map((x) => x.from)).size, 3);
  assert.ok(!(guideNext(c, sit({ work: 3, done })) || {}).run);
  // played clean on its own since: not a place that stops him any more
  assert.notEqual(runPlaces(ctxOf([...log, run(NOW - 30 * MIN, 24, 28)]))[0].p.from, 24);
  // Light stays "play what you know"
  assert.ok(!(guideNext(c, sit({ type: 'light' })) || {}).run);
});

test('4: a hand with one chord in the bars gets no step alone', () => {
  const p = fragments(SONG, BS).find((x) => x.from === 64);
  assert.ok(sliceNotes(SONG, p.from, p.to, 'L', BS).length <= GUIDE.fewNotes);
  const log = learned.filter((e) => e.range !== '64-69');
  const b = guideCandidates(ctxOf(log), sit()).list.find((x) => x.kind === 'new' && x.from === 64);
  assert.ok(b, 'bars 65-69 are new here');
  assert.ok(!b.steps.some((s) => s.id === 'L') && b.steps.some((s) => s.id === 'R'), b.steps.map((s) => s.id).join());
  const s = { id: 'B', hands: 'B', mode: 'notes', from: 64, to: 69, need: 1 };
  assert.deepEqual(withOffer([s], 0, 'hands', SONG).steps.map((x) => x.hands), ['R', 'B']);
});

test('4: a slip in the bar that only leads in does not fail Connect', () => {
  const st = blockSteps({ kind: 'learn', from: 52, to: 56, hands: 'B', minutes: 6, steps: [{ id: 'connect', bar: 52, from: 51, to: 56 }] }, SONG, BS)[0];
  assert.equal(st.lead, 52);
  assert.ok(leadOnly(st, tryTrouble(run(T0, 51, 56, { wrong: [51] }), SONG, BS)), 'bar 52 leads in');
  assert.ok(!leadOnly(st, tryTrouble(run(T0, 51, 56, { wrong: [51, 53] }), SONG, BS)));
  assert.ok(!leadOnly(st, tryTrouble(run(T0, 51, 56, { stops: { 52: 2000 } }), SONG, BS)), 'a stop at the join itself counts');
  assert.ok(!leadOnly(st, []), 'no slip found: the usual rule');
  assert.match(st.sub, /Bar 52 only leads in/);
});

const SONGS = [SONG, ...LESSON_SONGS, ...WARMUPS, ...CIRCLE, ...DRILLS];
const ask = (key, t, first = 1, dep = []) => ({ t, kind: key.split(':')[0], key, mode: 'session', ms: 1200, errs: first ? 0 : 1, first, dep });
test('5: 9 of the last 10 first tries right = known; staff lines never', () => {
  const log = (n, bad, key) => Array.from({ length: n }, (_, i) => ask(key, T0 + i * MIN, i < bad ? 0 : 1));
  const has = (l, id) => knownSkills({ log: l, skills: {} }).has(id);
  assert.ok(has(log(10, 1, 'note:6'), 'kb.black.6'));
  assert.ok(!has(log(10, 2, 'note:6'), 'kb.black.6'), '8 of 10');
  assert.ok(!has(log(9, 0, 'note:6'), 'kb.black.6'), 'nine tries are not ten');
  assert.ok(!has(log(10, 0, 'note:6').map((e) => ({ ...e, dep: ['hint'] })), 'kb.black.6'), 'with a Hint');
  assert.ok(!has(Array.from({ length: 12 }, (_, i) => ask('staff:' + [60, 62, 64][i % 3], T0 + i * MIN)), 'rd.tr.c4'));
});

test('5: Today does not train what he knows, and checks it once a week, one at a time', () => {
  const log = [];
  for (const [k, key] of ['note:10', 'note:3', 'note:6'].entries()) for (let i = 0; i < 10; i++) log.push(ask(key, T0 + (k * 10 + i) * MIN));
  const P = (id) => ({ s: 'P', i: T0, p: T0, t: T0 + 30 * MIN, ok: 0, c: T0, d: 1 });
  const data = { v: 2, items: {}, rounds: [], sessions: [], lessons: [], log, skills: { 'kb.black.10': P(), 'kb.black.3': P(), 'kb.black.6': { ...P(), fail: T0 + DAY } } };
  const plan = (now, minutes) => buildSession({ data, songs: SONGS, song: SONG, minutes, now, tzMin: 300 });
  const ids = (s) => s.parts.flatMap((p) => (p.part === 'tech' ? [p.skill] : []));
  const cold = (s) => s.parts.filter((p) => p.part === 'cold').flatMap((p) => p.items.map((x) => x.skill)).filter((id) => id.startsWith('kb.black'));
  for (const min of [10, 15, 30]) {
    const s = plan(T0 + 2 * DAY, min);
    assert.ok(!ids(s).some((id) => knownSkills(data).has(id)), min + ' min: ' + ids(s).join());
    assert.deepEqual(cold(s), [], 'two days later: no check');
    assert.equal(s.parts.reduce((a, p) => a + p.min, 0), min, 'every minute has a block');
  }
  assert.equal(cold(plan(T0 + 8 * DAY, 30)).length, 1, 'a week later: one of them');
});
