// 0.61.0 fix wave of the audit of 0.60.1 (Viktor 2026-12-16 "Я ж сказал доделать все"): bars where one hand rests reach
// Memorized, a fragment whose notes are learned goes on from memory first (the cold try), no Go on right after its own
// New material, new material waits while 3 fragments are in work, cold checks get rarer after passes, a seam step needs a
// crossing without a stop, the tempo block raises the tempo up to Performance ready.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SHCHEDRYK as SONG } from '../js/songs/shchedryk.js';
import { bars, sliceNotes, steps as songSteps } from '../js/engine/song.js';
import { songHash } from '../js/engine/attempts.js';
import { runCrossing } from '../js/engine/seams.js';
import { GUIDE, guideRhythm, guideContext, guideNext, guideCandidates, guideRecord, nextTempo } from '../js/engine/guide.js';
import { blockSteps } from '../js/engine/guiderun.js';
import { startPct } from '../js/engine/tempo.js';
import { barDetail, seamText } from '../js/engine/guidemap.js';
import { shownRank } from '../js/engine/facets.js';
import { guideMemory } from '../js/engine/guide.js';

guideMemory(true); // from memory planning is off since 0.100.0; these tests check the path itself

const BS = bars(SONG), ARR = songHash(SONG), H = 3600000, MIN = 60000, TZ = 300;
const T0 = Date.UTC(2026, 11, 10, 14, 0);
const beatMs = 60000 / 84;
let seq = 0;
function run(t, from, to, o = {}) {
  const hands = o.hands || 'B', mode = o.mode || 'notes';
  const st = songSteps(sliceNotes(SONG, from, to, hands, BS));
  const keys = [];
  let extra = 0;
  for (const [i, s] of st.entries()) {
    const bar = BS.findIndex((b) => s.t < b.t + b.len - 1e-6);
    const first = i > 0 && BS[bar].t === s.t;
    if (first && o.stopAt === bar) extra += 4000;
    const at = Math.round((s.t - BS[from].t) * beatMs) + 400 + extra;
    s.ids.forEach((m, j) => keys.push([at + j * 8, m, 60, 250, s.t, 1]));
  }
  const ms = (keys.length ? keys[keys.length - 1][0] : 0) + 300;
  return { id: 'f' + (++seq), t, song: SONG.id, range: from + '-' + to, hands, mode, tempo: o.tempo || 100, bpm: 84, ms, keys, errs: 0, src: 'free', arr: ARR, names: 'hold', hints: [], stage: o.stage || 'practice', ...(o.hint ? { hint: 1 } : {}) };
}
function perf(t, from, to, o = {}) {
  return { id: 'p' + (++seq), t, song: SONG.id, range: from + '-' + to, hands: 'B', mode: 'rhythm', tempo: o.tempo || 60, bpm: 84, ms: 20000, keys: [], errs: 0, rhythm: [], pass: true, src: 'free', arr: ARR, pf: { stab: 0.04 } };
}
const day = (d, h = 0, m = 0) => T0 + d * 24 * H + h * H + m * MIN;
const ctxAt = (log, t, guide = {}) => guideContext(SONG, log, { now: t, tz: TZ, guide });

// bars 1-4 (the left hand rests) learned with the notes on two days, the way Guided stores them: hands B
function notes14() {
  const log = [];
  for (let d = 0; d < 2; d++) for (let k = 0; k < 4; k++) log.push(run(day(d, 0, k * 3), 0, 4));
  return log;
}

test.afterEach(() => guideRhythm(false));
test('bars 1-4 (one hand): notes learned -> the next day opens from memory, before anything else, and that try is cold', () => {
  const log = notes14();
  const ctx = ctxAt(log, day(2, 0));
  const f = ctx.frags[0];
  assert.equal(f.f.shown, 'notes');
  const list = guideCandidates(ctx, { now: day(2, 0) }).list;
  assert.ok(!list.some((b) => b.kind === 'learn' && b.from === 0), 'learned notes: no Go on block, no with-notes step left');
  const c = list.find((b) => b.kind === 'cold' && b.from === 0);
  assert.ok(c && c.once, 'one try from memory for bars 1-4');
  const b = guideNext(ctx, { minutes: 20, type: 'normal', now: day(2, 0), start: day(2, 0), done: [] });
  assert.equal(b.kind, 'cold'); assert.equal(b.from, 0);
  assert.equal(blockSteps(b, SONG)[0].mode, 'recall');
  // two clean tries from memory that day, the first one cold: Memorized
  log.push(run(day(2, 0), 0, 4, { mode: 'recall' }), run(day(2, 0, 2), 0, 4, { mode: 'recall' }));
  assert.ok(shownRank(ctxAt(log, day(2, 1)).frags[0].f.shown) >= shownRank('memorized'), 'Memorized (or Connected: its inner seams were crossed on two days)');
});

test('a two-hand fragment with both-hands notes learned has no hands-apart step left', () => {
  const log = [];
  for (let d = 0; d < 2; d++) for (let k = 0; k < 4; k++) log.push(run(day(d, 0, k * 3), 4, 8));
  const ctx = ctxAt(log, day(2, 0));
  const list = guideCandidates(ctx, { now: day(2, 0) }).list;
  assert.ok(!list.some((b) => b.kind === 'learn' && b.from === 4));
  assert.ok(list.some((b) => b.kind === 'cold' && b.from === 4 && b.once));
});

test('no Go on right after its own New material; new material waits while 3 fragments are in work', () => {
  const t = day(0, 0);
  // no try went clean yet
  const log = [run(t, 0, 4, { stage: 'explore' }), run(t + MIN, 0, 4, { stage: 'explore' }), run(t + 2 * MIN, 0, 4, { mode: 'recall' })].map((e) => ({ ...e, keys: [], errs: 2 }));
  const done = [{ kind: 'new', from: 0, to: 4, end: 'done', ok: true, t: t + 3 * MIN, minutes: 8 }];
  const ctx = ctxAt(log, t + 4 * MIN);
  const nb = guideNext(ctx, { minutes: 30, type: 'normal', now: t + 4 * MIN, start: t, done });
  assert.ok(!(nb && nb.kind === 'learn' && nb.from === 0), 'not Go on bars 1-4 now: ' + JSON.stringify(nb && [nb.kind, nb.from]));
  // an hour later it may come back
  const later = guideCandidates(ctxAt(log, t + 70 * MIN), { now: t + 70 * MIN, done: [] }).list;
  assert.ok(later.some((b) => b.kind === 'learn' && b.from === 0));
  // three fragments started, none clean yet: nothing new
  const three = [0, 4, 8].map((f, i) => ({ ...run(t + i * MIN, f, f + 4), keys: [], errs: 3 }));
  const c3 = guideCandidates(ctxAt(three, day(1, 0)), { now: day(1, 0) }).list;
  assert.ok(!c3.some((b) => b.kind === 'new'), 'no new material with 3 in work');
});

test('cold checks get rarer after passes: 1, 2, 4, 7 days; a failed one starts again', () => {
  const log = notes14();
  log.push(run(day(2, 0), 0, 4, { mode: 'recall' }), run(day(2, 0, 2), 0, 4, { mode: 'recall' }));
  const coldOn = (d, guide) => guideCandidates(ctxAt(log, day(d, 0), guide), { now: day(d, 0) }).list.some((b) => b.kind === 'cold' && b.from === 0);
  assert.ok(coldOn(3, {}), 'the day after memorizing');
  let g = guideRecord({}, { kind: 'cold', from: 0, to: 4, hands: 'B', mode: 'memory' }, { end: 'done', ok: true }, day(3, 0), TZ);
  log.push(run(day(3, 0), 0, 4, { mode: 'recall' }));
  assert.ok(!coldOn(4, g), 'one pass: not the next day');
  assert.ok(coldOn(5, g), 'one pass: two days later');
  g = guideRecord(g, { kind: 'cold', from: 0, to: 4, hands: 'B', mode: 'memory' }, { end: 'done', ok: true }, day(5, 0), TZ);
  log.push(run(day(5, 0), 0, 4, { mode: 'recall' }));
  assert.ok(!coldOn(8, g) && coldOn(9, g), 'two passes: four days');
  const bad = guideRecord(g, { kind: 'cold', from: 0, to: 4, hands: 'B', mode: 'memory' }, { end: 'done', ok: false }, day(9, 0), TZ);
  log.push(run(day(9, 0), 0, 4, { mode: 'recall' }));
  assert.ok(coldOn(10, bad), 'after a failed check: the next day again');
});

test('tempo: his own start tempo first (not 60 %), +4 bpm after two passes in time, 90 % again for the second day, never above 100', () => {
  guideRhythm(true); // rhythm work in lessons is off since 0.70.1; this checks the path itself
  // without a reading of his tempo and without the piece's bpm: the old rule (60 %, +10)
  assert.equal(nextTempo(null), 60);
  assert.equal(nextTempo(60), 70);
  assert.equal(nextTempo(80), 90);
  // with his start tempo and the piece's bpm (84): start, then +4 bpm (Rhythm Trainer plan, W1 B)
  assert.equal(nextTempo(null, 85.71, 84), 85.71);
  assert.equal(nextTempo(50, 85.71, 84), 85.71, 'a pass below his start tempo starts at his tempo');
  assert.equal(nextTempo(85.71, 85.71, 84), 90.48); // 72 -> 76 bpm
  assert.equal(nextTempo(90), 90);
  assert.equal(nextTempo(100), 100);
  assert.equal(nextTempo(133.33), 100);
  const log = notes14();
  log.push(run(day(2, 0), 0, 4, { mode: 'recall' }), run(day(2, 0, 2), 0, 4, { mode: 'recall' }));
  const sp = startPct(log, SONG, 0, 4, bars(SONG), { now: day(2, 2) });
  assert.ok(sp.own && sp.pct > 60, 'his Learn / Recall runs give his own tempo: ' + JSON.stringify(sp));
  // 0.70.0: never with the click yet, its first tempo work is a Rhythm block (Listen, Tap, Guided) at his own start tempo
  let c = guideCandidates(ctxAt(log, day(2, 2)), { now: day(2, 2) }).list.find((b) => b.kind === 'rhythm');
  assert.ok(c, 'a memorized fragment gets a Rhythm block first');
  assert.equal(c.tempo, sp.pct);
  assert.equal(c.bpm, Math.round((84 * sp.pct) / 100));
  assert.match(c.why, /with the click at \d+ bpm/);
  const st = blockSteps(c, SONG);
  assert.ok(st.every((x) => x.mode === 'rhythm' && x.tempo === sp.pct), JSON.stringify(st));
  log.push(perf(day(2, 3), 0, 4, { tempo: sp.pct }), perf(day(2, 3, 2), 0, 4, { tempo: sp.pct }));
  c = guideCandidates(ctxAt(log, day(3, 3)), { now: day(3, 3) }).list.find((b) => b.kind === 'tempo');
  assert.equal(c.tempo, nextTempo(sp.pct, sp.pct, 84));
  assert.ok(c.bpm - Math.round((84 * sp.pct) / 100) <= 5 && c.bpm > Math.round((84 * sp.pct) / 100), 'up 4-5 bpm, not 10 %');
  // done clean today: not again today
  const g = guideRecord({}, c, { end: 'done', ok: true }, day(3, 4), TZ);
  assert.ok(!guideCandidates(ctxAt(log, day(3, 5), g), { now: day(3, 5) }).list.some((b) => b.kind === 'tempo' && b.from === 0));
});

test('a stop at the seam: the run is clean, the crossing is not', () => {
  const bad = run(day(0, 0), 3, 5, { stopAt: 4 }), good = run(day(0, 0, 1), 3, 5);
  assert.equal(runCrossing(bad, SONG, 4).ok, false);
  assert.equal(runCrossing(bad, SONG, 4).stop, true);
  assert.equal(runCrossing(good, SONG, 4).ok, true);
  assert.equal(runCrossing(good, SONG, 9), null, 'a seam the run never reached');
  const seam = blockSteps({ kind: 'seam', bar: 4, from: 3, to: 5, hands: 'B', ladder: [{ win: true, from: 3, to: 5 }, { from: 3, to: 5 }] }, SONG);
  assert.ok(seam.every((s) => s.seam === 4));
});

test('words: a Hint-only bar is Learning, memory without a break says so, seams are "joined", hours not 1202 min', () => {
  const log = [run(day(0, 0), 0, 4, { mode: 'recall', hint: true })];
  assert.equal(ctxAt(log, day(0, 1)).F.bars[0].B.shown, 'learning');
  const two = [run(day(0, 0), 0, 4), run(day(0, 0, 3), 0, 4), run(day(0, 0, 6), 0, 4, { mode: 'recall' }), run(day(0, 0, 8), 0, 4, { mode: 'recall' })];
  const d = barDetail(ctxAt(two, day(0, 1)), 0);
  assert.match(d.rows.find((r) => r.k === 'memory').text, /not yet after a break/);
  assert.equal(seamText('connected'), 'joined');
  const log2 = notes14();
  log2.push(run(day(2, 1), 0, 4, { mode: 'recall' }));
  const r = guideCandidates(ctxAt(log2, day(2, 21)), { now: day(2, 21) }).list.find((b) => b.kind === 'recheck');
  if (r) assert.match(r.why, / h ago|min ago/), assert.doesNotMatch(r.why, /\d{3,} min/);
});
