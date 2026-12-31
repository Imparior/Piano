// 0.51.0 Guided learning, thread A (Viktor 2026-12-16 "Как советуешь"): seams, bar facets, the seven shown statuses,
// piece needs and the planner. Histories are built like his: Shchedryk, both hands, real key rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SHCHEDRYK as SONG } from '../js/songs/shchedryk.js';
import { bars, sliceNotes, steps as songSteps } from '../js/engine/song.js';
import { songHash, readAttempt } from '../js/engine/attempts.js';
import { readSong, songStatus, bucketStats } from '../js/engine/mastery.js';
import { seamRecords, seamOf, seamCoverage } from '../js/engine/seams.js';
import { barFacets, plainMeasures, advice, shownRank } from '../js/engine/facets.js';
import { pieceNeeds, understandLines } from '../js/engine/needs.js';
import { GUIDE, guideContext, guideCandidates, guideNext, guidePlan, blockStep, guideRecord, wrongKeyRule, fragments } from '../js/engine/guide.js';
import { guideMemory } from '../js/engine/guide.js';

guideMemory(true); // from memory planning is off since 0.100.0; these tests check the path itself

const BS = bars(SONG), ARR = songHash(SONG), H = 3600000, MIN = 60000, TZ = 300; // Florida time
const T0 = Date.UTC(2026, 11, 10, 14, 0); // 9 AM ET
const beatMs = 60000 / 84;
let seq = 0;

// One run of bars [from, to) with real key rows at the score's pace. o = { mode, hands, stopAt: bar (a long pause before
// its first step), wrongAt: bar (a wrong key on its first step), holdAt: bar (eye held over its first step), stage, end, ab, tempo }
function run(t, from, to, o = {}) {
  const hands = o.hands || 'B', mode = o.mode || 'notes';
  const st = songSteps(sliceNotes(SONG, from, to, hands, BS));
  const keys = [], hints = [];
  let extra = 0, stepsDone = 0;
  for (const [i, s] of st.entries()) {
    const bar = BS.findIndex((b) => s.t < b.t + b.len - 1e-6);
    const first = i > 0 && BS[bar].t === s.t;
    if (o.ab != null && bar >= o.ab) break;
    if (first && o.stopAt === bar) extra += 4000;
    const at = Math.round((s.t - BS[from].t) * beatMs) + 400 + extra;
    if (first && o.wrongAt === bar) keys.push([at - 120, s.ids[0] + 5, 60, 90, s.t, 0]);
    if (first && o.holdAt === bar) hints.push([at - 600, 700, bar, 1, i, s.ids, hands]);
    s.ids.forEach((m, j) => keys.push([at + j * 8, m, 60, 250, s.t, 1]));
    stepsDone++;
  }
  const ms = (keys.length ? keys[keys.length - 1][0] : 0) + 300;
  const e = { id: 'r' + (++seq), t, song: SONG.id, range: from + '-' + to, hands, mode, tempo: o.tempo || 100, bpm: 84, ms, keys, errs: keys.filter((k) => k[5] === 0).length, src: 'free', arr: ARR, names: 'hold', hints, stage: o.stage || 'practice' };
  if (o.ab != null) { e.ab = 1; e.bar = o.ab; e.step = stepsDone; e.end = o.end || 'stopped'; }
  return e;
}
// One Perform run (graded): pass, issues by bar, steady tempo unless o.stab
function perf(t, from, to, o = {}) {
  const issues = (o.badBars || []).map((bar) => ({ bar, what: 'late' }));
  return { id: 'p' + (++seq), t, song: SONG.id, range: from + '-' + to, hands: o.hands || 'B', mode: o.mode || 'perf', tempo: o.tempo || 95, bpm: 84, ms: 20000, keys: [], errs: issues.length, rhythm: issues, pass: !issues.length, src: 'free', arr: ARR, pf: { stab: o.stab ?? 0.04 }, ...(o.kg ? { kg: o.kg } : {}) };
}
const day = (d, h = 0, m = 0) => T0 + d * 24 * H + h * H + m * MIN;

// Bars 1-8 learned with the notes on two days, then from memory twice (one of them cold), seams crossed in 8-bar runs.
function learned18({ stopAt = null } = {}) {
  const log = [];
  for (let d = 0; d < 2; d++) for (let k = 0; k < 4; k++) log.push(run(day(d, 0, k * 3), 0, 8, { stopAt: k >= 1 ? stopAt : null }));
  log.push(run(day(2, 0), 0, 8, { mode: 'recall', stopAt }), run(day(2, 0, 3), 0, 8, { mode: 'recall', stopAt }));
  return log;
}

test('a stop before bar 5 in 2 of the last 3 runs opens that seam; the bar is never Connected', () => {
  const log = learned18({ stopAt: 4 });
  const list = readSong(log, SONG);
  const S = seamRecords(list, SONG, { hands: ['B'], log });
  const r = seamOf(S, 4, 'B');
  assert.equal(r.state, 'open');
  assert.ok(r.stops >= 2);
  assert.notEqual(seamOf(S, 3, 'B').state, 'open', 'bar 4 has no stop');
  const F = barFacets(list, SONG, { log, tz: TZ });
  assert.ok(shownRank(F.bars[4].B.shown) < shownRank('connected'));
  assert.ok(shownRank(F.bars[3].B.shown) < shownRank('connected'), 'bar 4 goes out through the open seam');
  const frag = F.fragment(0, 8, 'B');
  assert.deepEqual(frag.open, [4]);
});

test('clean crossings in long runs on two sittings settle a seam; memorized + settled seams = Connected', () => {
  const log = learned18();
  const list = readSong(log, SONG);
  const S = seamRecords(list, SONG, { hands: ['B'], log });
  assert.equal(seamOf(S, 4, 'B').state, 'settled');
  const F = barFacets(list, SONG, { log, tz: TZ });
  const b2 = F.bars[1].B;
  assert.equal(b2.flags.memory, true, 'two clean from memory, the first after a night');
  assert.equal(b2.shown, 'connected');
  assert.equal(F.bars[7].B.shown, 'memorized', 'bar 8 goes out into bar 9, never crossed');
  assert.equal(F.fragment(0, 8, 'B').shown, 'connected', 'a fragment needs only its inner seams');
});

test('no false mastery: a bar alone 20 times, eye holds, explore runs, one lucky run', () => {
  // bar 5 alone, clean, 20 times over two days: notes learned at most, never Connected
  const alone = [];
  for (let k = 0; k < 20; k++) alone.push(run(day(k < 16 ? 0 : 1, 0, k * 2), 4, 5));
  let F = barFacets(readSong(alone, SONG), SONG, { log: alone, tz: TZ });
  assert.equal(F.bars[4].B.shown, 'notes');
  // from memory with the eye held on every try: never Memorized
  const held = [...alone, run(day(2, 0), 4, 5, { mode: 'recall', holdAt: 4 }), run(day(3, 0), 4, 5, { mode: 'recall', holdAt: 4 })];
  held[held.length - 1].hints = held[held.length - 2].hints = [[100, 900, 4, 1, 0, [67], 'B']];
  F = barFacets(readSong(held, SONG), SONG, { log: held, tz: TZ });
  assert.equal(F.bars[4].B.flags.memory, false);
  // explore runs: history, never a level
  const ex = [0, 1, 2, 3, 4].map((k) => run(day(0, 0, k), 8, 12, { stage: 'explore' }));
  F = barFacets(readSong(ex, SONG), SONG, { log: ex, tz: TZ });
  assert.equal(F.bars[8].B.shown, 'learning');
  assert.equal(F.bars[8].B.notes, null, 'not enough tries yet');
  // one lucky clean run after many bad ones does not make Notes learned
  const bad = [0, 1, 2, 3, 4, 5].map((k) => run(day(0, 0, k * 2), 8, 12, { wrongAt: 9 }));
  bad.push(run(day(1, 0), 8, 12));
  F = barFacets(readSong(bad, SONG), SONG, { log: bad, tz: TZ });
  assert.equal(F.bars[9].B.shown, 'learning');
});

test('"Performance ready" from Learn runs alone is shown as Notes learned', () => {
  const log = [];
  for (let d = 0; d < 2; d++) for (let k = 0; k < 4; k++) log.push(run(day(d, 0, k * 3), 0, 4));
  const list = readSong(log, SONG);
  const st = songStatus(list, SONG);
  assert.equal(st.bars[1].B.status, 'ready');
  const F = barFacets(list, SONG, { log, tz: TZ, status: st });
  assert.equal(F.bars[1].B.shown, 'notes');
  assert.equal(F.bars[1].B.name, 'Notes learned');
});

test('Rhythm stable and Performance ready need steady passes in long runs, no loss, 90 % on two days', () => {
  const log = learned18();
  log.push(perf(day(3, 0), 0, 8), perf(day(3, 0, 5), 0, 8));
  let F = barFacets(readSong(log, SONG), SONG, { log, tz: TZ });
  // two passes of one sitting are not Rhythm stable: a second day is needed (Viktor 2026-12-16, audit P1-2)
  assert.equal(F.bars[1].B.shown, 'connected');
  assert.match(F.bars[1].B.next, /one more day/);
  // at a slow tempo the second day gives Rhythm stable, not Performance ready
  const slow = [...learned18(), perf(day(3, 0), 0, 8, { tempo: 60 }), perf(day(3, 0, 5), 0, 8, { tempo: 60 }), perf(day(4, 0), 0, 8, { tempo: 70 })];
  F = barFacets(readSong(slow, SONG), SONG, { log: slow, tz: TZ });
  assert.equal(F.bars[1].B.shown, 'rhythm');
  log.push(perf(day(4, 0), 0, 8));
  F = barFacets(readSong(log, SONG), SONG, { log, tz: TZ });
  assert.equal(F.bars[1].B.shown, 'ready');
  // an unsteady run or a Keep Going loss in the bar is no pass
  const shaky = [...learned18(), perf(day(3, 0), 0, 8, { stab: 0.3 }), perf(day(3, 0, 5), 0, 8, { kg: { lost: [{ bar: 1, beats: 3 }] } })];
  F = barFacets(readSong(shaky, SONG), SONG, { log: shaky, tz: TZ });
  assert.equal(F.bars[1].B.flags.rhythm, false);
  const m = plainMeasures(F.bars[1].B);
  assert.deepEqual(Object.keys(m), ['notes', 'steadiness', 'rhythm', 'memory']);
  assert.match(advice(F.fragment(0, 8, 'B'), 'bars 1-8'), /bars 1-8/);
});

test('a written rest or a long note before a seam is never a stop', () => {
  // 4/4: bar 1 four quarters, bar 2 one quarter then a 3-beat rest, bar 3 four quarters, bar 4 four quarters
  const S = { id: 'rest', bpm: 60, sigs: [{ t: 0, num: 4, den: 4 }], phrases: [{ name: 'All', from: 0, to: 4 }], notes: [
    ...[0, 1, 2, 3].map((t) => ({ m: 60 + t, t, d: 1, h: 'R' })), { m: 65, t: 4, d: 1, h: 'R' },
    ...[8, 9, 10, 11, 12, 13, 14, 15].map((t, i) => ({ m: 60 + (i % 5), t, d: 1, h: 'R' })) ] };
  const bs = bars(S), arr = songHash(S);
  const mk = (t) => {
    const st = songSteps(sliceNotes(S, 0, 4, 'R', bs));
    const keys = [];
    st.forEach((s) => keys.push([Math.round(s.t * 1000) + 300, s.ids[0], 60, 400, s.t, 1]));
    return { id: 'x' + (++seq), t, song: 'rest', range: '0-4', hands: 'R', mode: 'notes', tempo: 100, bpm: 60, ms: 17000, keys, errs: 0, arr, src: 'free' };
  };
  const log = [mk(T0), mk(T0 + 5 * MIN), mk(T0 + 10 * MIN)];
  const r = seamOf(seamRecords(readSong(log, S), S, { log }), 2, 'R');
  assert.equal(r.stops, 0);
  assert.equal(r.clean, 3);
});

test('seams at the repeat and at the last bar; coverage of runs with key times', () => {
  const log = [run(day(0, 0), 36, 40), run(day(0, 0, 3), 64, 69)];
  const S = seamRecords(readSong(log, SONG), SONG, { log });
  assert.ok(seamOf(S, 37, 'B'));
  assert.ok(seamOf(S, 68, 'B'), 'into the last bar');
  assert.equal(seamOf(S, 69, 'B'), null);
  const thin = { ...run(day(0, 1), 0, 4), keys: [] };
  assert.deepEqual(seamCoverage(readSong([...log, thin], SONG)), { runs: 3, keys: 2, share: 0.667 });
});

test('Understand lines and piece needs of bars 13-16 come from the real score', () => {
  assert.deepEqual(understandLines(SONG, 12, 16), [
    'Right hand: the same bar as before.',
    'Left hand: a new position in every bar, each played 4 times: E♭3 + C4, G3 + D4, C4 + E♭4, G3 + D4.',
  ]);
  assert.deepEqual(understandLines(SONG, 36, 40), ['These bars are the same as bars 5-8.']);
  const n = pieceNeeds(SONG, 12, 16);
  assert.deepEqual(n.intervals.inside.map((x) => x.names.join(' + ') + ' ' + x.name), ['E♭3 + C4 major 6th', 'G3 + D4 perfect 5th', 'C4 + E♭4 minor 3rd']);
  assert.equal(n.range.R.loName, 'G4');
  assert.equal(n.staff.L, 'both');
  assert.deepEqual(n.repeats.filter((r) => r.hand === 'L').map((r) => r.n), [4, 4, 4, 4], 'the chord 4 times in each bar');
  assert.ok(n.terms.includes('interval'));
});

const sit = (o = {}) => ({ minutes: 30, type: 'normal', start: day(5, 10), now: day(5, 10), done: [], ...o });

test('planner, empty history: the first block is new material, bars 1-4, with Listen and Understand', () => {
  const ctx = guideContext(SONG, [], { now: day(5, 10), tz: TZ });
  const b = guideNext(ctx, sit());
  assert.equal(b.kind, 'new');
  assert.deepEqual([b.from, b.to], [0, 4]);
  assert.deepEqual(b.steps.slice(0, 2).map((s) => s.id), ['listen', 'understand']);
  assert.equal(b.wrongKey, 'wait', 'first passes of a new fragment wait');
  assert.equal(wrongKeyRule({ kind: 'learn', stage: 'practice' }), 'move', 'after the first full pass: moves on');
  assert.equal(wrongKeyRule({ mode: 'perf' }), 'strict');
  assert.ok(b.understand.length);
});

test('planner: a fragment memorized on an earlier day comes first as a cold check', () => {
  const log = learned18();
  const ctx = guideContext(SONG, log, { now: day(5, 10), tz: TZ });
  const b = guideNext(ctx, sit());
  assert.equal(b.kind, 'cold');
  assert.equal(b.mode, 'memory');
  assert.equal(b.once, true);
  assert.equal(b.wrongKey, 'wait');
});

test('planner: a seam stop between learned bars becomes a seam block with 3 tries (0.101.0)', () => {
  // bars 1-4 and 5-8 learned apart, then 1-8 with a stop before bar 5 ("learned 1-4 and 5-8, cannot join them")
  const log = [];
  for (let d = 0; d < 2; d++) for (let k = 0; k < 4; k++) log.push(run(day(d, 0, k * 3), 0, 4), run(day(d, 0, k * 3 + 1), 4, 8));
  log.push(run(day(2, 0), 0, 8, { stopAt: 4 }), run(day(2, 0, 3), 0, 8, { stopAt: 4 }), run(day(2, 0, 6), 0, 8, { stopAt: 4 }));
  const ctx = guideContext(SONG, log, { now: day(2, 1), tz: TZ });
  const plan = guidePlan(ctx, sit({ start: day(2, 1), now: day(2, 1) }));
  const s = plan.blocks.find((b) => b.kind === 'seam');
  assert.ok(s, plan.blocks.map((b) => b.kind).join());
  assert.equal(s.bar, 4);
  assert.equal(s.tries, 3);
  assert.ok(!s.once && s.review);
  assert.match(s.why, /stop before bar 5/);
});

test('planner: weak left-hand order in bars 13-16 brings a left hand block', () => {
  const log = [];
  for (let d = 0; d < 2; d++) for (let k = 0; k < 4; k++) log.push(run(day(d, 0, k * 3), 12, 16, { hands: 'R' }), run(day(d, 1, k * 3), 12, 16, { hands: 'B', wrongAt: 14 }));
  log.push(run(day(1, 2), 12, 16)); // once clean with both hands: old bars now, so the left hand drill is a review
  const ctx = guideContext(SONG, log, { now: day(2, 10), tz: TZ });
  const lh = guideCandidates(ctx, sit({ start: day(2, 10), now: day(2, 10), minutes: 45 })).list.find((b) => b.kind === 'lh');
  assert.ok(lh);
  assert.equal(lh.hands, 'L');
  assert.ok(lh.once && lh.review, 'a review: one try');
  assert.deepEqual([lh.from, lh.to], [12, 16]);
});

// lessons check of 0.107.2, finding 1: "Go on, 4 min" ended after one clean run with the same button again
test('a short sitting goes on with the next goal while 2 minutes or more are left', () => {
  const log = learned18({ stopAt: 4 });
  const ctx = guideContext(SONG, log, { now: day(2, 1), tz: TZ });
  const at = (sec, done) => sit({ minutes: 4, start: day(2, 1), now: day(2, 1) + sec * 1000, done });
  const first = guideNext(ctx, at(0, []));
  assert.equal(first.minutes, 4);
  const done = [{ ...first, t: day(2, 1) + 7000, end: 'done', ok: true, tries: 1 }];
  const next = guideNext(ctx, at(7, done));
  assert.ok(next, 'a second goal after a 7 s clean run');
  assert.ok(next.minutes <= 3.9 && next.minutes >= 2, 'it takes the time that is left: ' + next.minutes);
  assert.ok(!(next.kind === first.kind && next.from === first.from && next.to === first.to), 'not the goal just played');
  assert.equal(guideNext(ctx, at(150, done)), null, '1.5 min left: over');
});

test('lengths: 5 min one goal, no control try at the end, a longer sitting brings more new bars', () => {
  const log = learned18({ stopAt: 4 });
  const ctx = guideContext(SONG, log, { now: day(2, 1), tz: TZ });
  const p5 = guidePlan(ctx, sit({ minutes: 5, start: day(2, 1), now: day(2, 1) }));
  assert.equal(p5.blocks.length, 1);
  assert.equal(p5.blocks[0].minutes, 5);
  const p10 = guidePlan(ctx, sit({ minutes: 10, start: day(2, 1), now: day(2, 1) }));
  assert.ok(!p10.blocks.some((b) => b.kind === 'control' || b.kind === 'recheck'));
  assert.ok(p10.total <= 10);
  const p60 = guidePlan(guideContext(SONG, [], { now: day(5, 10), tz: TZ }), sit({ minutes: 60 }));
  const p30 = guidePlan(guideContext(SONG, [], { now: day(5, 10), tz: TZ }), sit({ minutes: 30 }));
  const newMin = (p) => p.blocks.filter((b) => b.kind === 'new').reduce((s, b) => s + b.minutes, 0);
  assert.ok(newMin(p60) > newMin(p30) && newMin(p30) >= 24, newMin(p60) + ' / ' + newMin(p30));
  const pAll = guidePlan(ctx, sit({ minutes: 60, start: day(2, 1), now: day(2, 1) }));
  assert.ok(pAll.total <= 60);
  const pNone = guidePlan(ctx, sit({ minutes: null, start: day(2, 1), now: day(2, 1) }));
  assert.equal(pNone.forecast, true);
  assert.ok(pNone.blocks.length >= 1);
});

test('types: Light brings nothing new; Song only allows no general blocks', () => {
  const ctx = guideContext(SONG, learned18({ stopAt: 4 }), { now: day(2, 1), tz: TZ });
  const light = guidePlan(ctx, sit({ type: 'light', start: day(2, 1), now: day(2, 1) }));
  assert.ok(!light.blocks.some((b) => b.kind === 'new'));
  assert.equal(guidePlan(ctx, sit({ type: 'song' })).general, 0);
  assert.equal(guidePlan(ctx, sit()).general, 2);
});

test('random histories never give an empty or a repeated plan', () => {
  let r = 7;
  const rnd = () => ((r = (r * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let k = 0; k < 25; k++) {
    const log = [];
    const n = 5 + Math.floor(rnd() * 30);
    for (let i = 0; i < n; i++) {
      const from = 4 * Math.floor(rnd() * 5), to = from + (rnd() < 0.5 ? 4 : 8);
      const t = day(Math.floor(i / 6), 0, (i % 6) * 4);
      log.push(rnd() < 0.15 ? perf(t, from, to, { badBars: rnd() < 0.5 ? [from + 1] : [] }) : run(t, from, to, { mode: rnd() < 0.3 ? 'recall' : 'notes', stopAt: rnd() < 0.3 ? from + 1 : null, wrongAt: rnd() < 0.3 ? from + 2 : null, hands: rnd() < 0.2 ? 'R' : 'B' }));
    }
    const ctx = guideContext(SONG, log, { now: day(9, 10), tz: TZ });
    for (const minutes of GUIDE.lengths) {
      const p = guidePlan(ctx, sit({ minutes, start: day(9, 10), now: day(9, 10) }));
      assert.ok(p.blocks.length >= 1, `history ${k}, ${minutes} min: empty plan`);
      const keys = p.blocks.filter((b) => b.kind !== 'break').map((b) => b.kind + b.from + '-' + b.to);
      assert.equal(new Set(keys).size, keys.length, `history ${k}, ${minutes} min: ${keys.join(' ')}`);
      if (minutes != null) assert.ok(p.total <= minutes + 1e-9, `history ${k}: ${p.total} of ${minutes}`);
    }
  }
});

test('in a block: one clean run moves on, 3 failed bring one offer, a check is one try', () => {
  const b = { kind: 'new', from: 0, to: 4, hands: 'B', mode: 'learn', minutes: 8 };
  assert.deepEqual(blockStep(b, [{ ok: false }, { ok: true }]), { act: 'next', why: 'clean' });
  assert.deepEqual(blockStep(b, [{ ok: true }, { ok: false }, { ok: false }, { ok: false }]), { act: 'offer', offers: ['smaller', 'hands'] });
  assert.deepEqual(blockStep(b, [{ ok: false }, { ok: false }, { ok: false }, { ok: false }]), { act: 'again' });
  assert.equal(blockStep({ ...b, kind: 'cold', mode: 'memory' }, [{ ok: false }]).act, 'next');
  assert.deepEqual(blockStep(b, [{ ok: true }], { elapsedMin: 9 }), { act: 'next', why: 'clean' });
  assert.deepEqual(blockStep(b, [{ ok: false }], { elapsedMin: 9 }), { act: 'again', timeUp: true });
});

test('day memory: an unfinished block comes first; a sitting ended by choice is no failed try', () => {
  const ctx0 = guideContext(SONG, learned18({ stopAt: 4 }), { now: day(2, 1), tz: TZ });
  const first = guideNext(ctx0, sit({ start: day(2, 1), now: day(2, 1) }));
  let g = guideRecord({}, first, { end: 'choice', ok: false, tries: 2 }, day(2, 1, 4), TZ);
  assert.equal(g.days[Object.keys(g.days)[0]].blocks[0].end, 'choice');
  const ctx = guideContext(SONG, learned18({ stopAt: 4 }), { now: day(2, 8), tz: TZ, guide: g });
  const b = guideNext(ctx, sit({ start: day(2, 8), now: day(2, 8) }));
  assert.equal(b.unfinished, true);
  assert.deepEqual([b.kind, b.from, b.to], [first.kind, first.from, first.to]);
  // old days drop out after 14 days
  g = guideRecord(g, first, { end: 'done', ok: true }, day(20, 1), TZ);
  assert.equal(Object.keys(g.days).length, 1);
  // a run ended by choice: empty, never a stop or a broken streak
  const e = run(day(0, 0), 0, 4, { ab: 2, end: 'choice', wrongAt: 1 });
  const A = readAttempt(e, { song: SONG });
  assert.equal(A.empty, true);
  const clean = [0, 1, 2].map((k) => run(day(0, 1, k), 0, 4));
  const list = readSong([...clean.slice(0, 2), e, clean[2]], SONG);
  assert.equal(bucketStats(list.filter((a) => a.bucket === list[0].bucket)).streak, 3);
});

test('day memory: memorized in the morning is not asked again in the evening; a seam clean within the hour is not asked', () => {
  const log = learned18();
  log.push(run(day(5, 0), 8, 12, { mode: 'recall' })); // bars 9-12 from memory, clean, at 9 AM
  const ctx = guideContext(SONG, log, { now: day(5, 9), tz: TZ });
  const plan = guidePlan(ctx, sit({ start: day(5, 9), now: day(5, 9) }));
  assert.ok(!plan.blocks.some((b) => b.from === 8 && b.to === 12), plan.blocks.map((b) => b.kind + b.from).join());
  const stop = learned18({ stopAt: 4 });
  stop.push(run(day(2, 1), 0, 8)); // clean across bar 5 at 10 AM
  const c2 = guideContext(SONG, stop, { now: day(2, 1, 30), tz: TZ });
  assert.ok(!guidePlan(c2, sit({ start: day(2, 1, 30), now: day(2, 1, 30) })).blocks.some((b) => b.kind === 'seam' && b.bar === 4));
});

test('fragments are the phrases of the piece; reading a long history stays fast', () => {
  assert.equal(fragments(SONG).length, 17);
  const log = [];
  for (let i = 0; i < 600; i++) log.push(run(day(Math.floor(i / 40), 0, i % 40), 4 * (i % 8), 4 * (i % 8) + 8, { mode: i % 3 ? 'notes' : 'recall', stopAt: i % 5 ? null : 4 * (i % 8) + 4 }));
  const t = Date.now();
  const ctx = guideContext(SONG, log, { now: day(20, 10), tz: TZ });
  guidePlan(ctx, sit({ start: day(20, 10), now: day(20, 10), minutes: 60 }));
  assert.ok(Date.now() - t < 4000, Date.now() - t + ' ms');
});

// 0.76.0 (Viktor 2026-12-23 11:33 PM ET: not 3 times in every mode, go on learning): bars that went clean once are not
// asked for again, never hold new material, and get at most a short review.
test('bars played clean once are done: the sitting goes to new bars, old ones get one try per 15 minutes', () => {
  const log = [];
  for (let f = 0; f < 32; f += 4) log.push(run(day(0, 0, f), f, f + 4)); // bars 1-32, one clean try each, nothing from memory
  const ctx = guideContext(SONG, log, { now: day(1, 10), tz: TZ });
  assert.ok(ctx.frags.slice(0, 8).every((p) => p.done));
  for (const [minutes, cap] of [[5, 0], [15, 1], [30, 2]]) {
    const blocks = guidePlan(ctx, sit({ minutes, start: day(1, 10), now: day(1, 10) })).blocks;
    const old = blocks.filter((b) => b.from < 32);
    assert.ok(old.length <= cap, `${minutes} min: ${old.map((b) => b.kind + b.from)}`);
    assert.ok(old.every((b) => b.once), 'one try each');
    const fresh = blocks.filter((b) => b.kind === 'new');
    assert.equal(fresh[0].from, 32, `${minutes} min: the next new bars`);
    assert.deepEqual(fresh.map((b) => b.from), fresh.map((_, i) => 32 + 4 * i), 'new bars in piece order, none twice');
  }
  // a wrong key on the old bars never takes the place of new material
  const bad = guideRecord({}, { kind: 'cold', from: 0, to: 4, hands: 'B', mode: 'memory' }, { end: 'done', ok: false }, day(1, 9), TZ);
  const after = guidePlan(guideContext(SONG, log, { now: day(1, 10), tz: TZ, guide: bad }), sit({ minutes: 15, start: day(1, 10), now: day(1, 10) })).blocks;
  assert.ok(after.some((b) => b.kind === 'new' && b.from === 32));
});
