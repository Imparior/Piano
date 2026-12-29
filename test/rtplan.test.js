// 0.69.0 Rhythm Trainer stage W3-F (Viktor 2026-12-18, section 8): Rhythm blocks in Guided Practice on memorized bars, picked from
// his own judged Rhythm runs; start tempo 85 % of his own for a piece with no tempo of its own; data.rt / data.rtap merge.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SHCHEDRYK as SONG } from '../js/songs/shchedryk.js';
import { bars, sliceNotes, steps as songSteps } from '../js/engine/song.js';
import { songHash } from '../js/engine/attempts.js';
import { GUIDE, guideRhythm, guideContext, guideCandidates, guideNext, guidePlan, guideRecord } from '../js/engine/guide.js';
import { blockSteps, easierOffers, gBlockLine, stepAfter, withOffer } from '../js/engine/guiderun.js';
import { RTP, rtMinutes, rhythmRuns, rhythmNeed, rtBlockSteps, rtKey, mergeRt, mergeRtap } from '../js/engine/rtplan.js';
import { mergeData, emptyData } from '../js/engine/store.js';

const BS = bars(SONG), ARR = songHash(SONG), H = 3600000, MIN = 60000, TZ = 300;
const T0 = Date.UTC(2026, 11, 10, 14, 0);
const beatMs = 60000 / 84;
let seq = 0;
const day = (d, h = 0, m = 0) => T0 + d * 24 * H + h * H + m * MIN;
function run(t, from, to, o = {}) {
  const hands = o.hands || 'B', mode = o.mode || 'notes';
  const st = songSteps(sliceNotes(SONG, from, to, hands, BS));
  const keys = [];
  for (const s of st) {
    const at = Math.round((s.t - BS[from].t) * beatMs) + 400;
    s.ids.forEach((m, j) => keys.push([at + j * 8, m, 60, 250, s.t, 1]));
  }
  const ms = (keys.length ? keys[keys.length - 1][0] : 0) + 300;
  return { id: 'f' + (++seq), t, song: SONG.id, range: from + '-' + to, hands, mode, tempo: o.tempo || 100, bpm: 84, ms, keys, errs: 0, src: 'free', arr: ARR, names: 'hold', hints: [], stage: 'practice' };
}
// A judged Rhythm run (run field rt.j as rhythmmode.js rtOf writes it): on / pl on-time share, hit and stop events [bar index, beat, ms]
function rr(t, from, to, o = {}) {
  const pl = o.pl || 40;
  return { id: 'rr' + (++seq), t, song: SONG.id, range: from + '-' + to, hands: 'B', mode: 'rhythm', tempo: 80, bpm: 70, ms: 20000, keys: [], errs: 0, src: 'free', arr: ARR, pass: !!o.pass,
    rt: { v: 1, j: { clk: 1, own: 0, on: Math.round(pl * (o.on ?? 0.95)), pl, n: pl, hit: o.hit || [], st: o.st || [], stab: 0.05, pace: 1, bpm: 70 } } };
}
const midBar = (bar) => [bar, BS[bar].t + 2, 300]; // a slip on the third beat of a bar
const moveInto = (bar) => [bar, BS[bar].t, 300]; // a slip on the first beat of a bar
// bars 1-4 learned with the notes on two days, then from memory twice on a third (a memorized fragment, as guidefix.test.js)
function memorized() {
  const log = [];
  for (let d = 0; d < 2; d++) for (let k = 0; k < 4; k++) log.push(run(day(d, 0, k * 3), 0, 4));
  log.push(run(day(2, 0), 0, 4, { mode: 'recall' }), run(day(2, 0, 2), 0, 4, { mode: 'recall' }));
  return log;
}
const ctxAt = (log, t, guide = {}, rt = {}) => guideContext(SONG, log, { now: t, tz: TZ, guide, rt });
const NOW = day(3, 1);

test.afterEach(() => guideRhythm(false));
test('rtMinutes: 1 minute in a sitting of 5, 2 for 10, 3 for 20, 4 for 30, 5 for 60, 3 with no limit', () => {
  assert.deepEqual([5, 10, 15, 20, 30, 45, 60].map(rtMinutes), [1, 2, 2, 3, 4, 5, 5]);
  assert.equal(rtMinutes(null), 3);
  assert.equal(rtMinutes(120), 5);
});

test('rhythmNeed: nothing to say from fewer than 2 judged runs, ok when they were on the beat, weak when 2 of the last 3 were not', () => {
  const log = memorized();
  assert.equal(rhythmNeed(log, SONG, 0, 4, BS, { now: NOW }).state, 'none');
  log.push(rr(day(3, 0), 0, 4, { on: 0.5, hit: [midBar(1), midBar(2)] }));
  assert.equal(rhythmNeed(log, SONG, 0, 4, BS, { now: NOW }).state, 'none', 'one run is not enough');
  log.push(rr(day(3, 0, 5), 0, 4, { on: 0.6, hit: [midBar(1), midBar(3)] }));
  const w = rhythmNeed(log, SONG, 0, 4, BS, { now: NOW });
  assert.equal(w.state, 'weak');
  assert.match(w.why, /2 of your last 2 tries/);
  const ok = memorized().concat(rr(day(3, 0), 0, 4, { on: 0.95 }), rr(day(3, 0, 5), 0, 4, { on: 0.9 }));
  assert.equal(rhythmNeed(ok, SONG, 0, 4, BS, { now: NOW }).state, 'ok');
  // one bad run among good ones is not weak
  assert.equal(rhythmNeed(ok.concat(rr(day(3, 0, 9), 0, 4, { on: 0.4 })), SONG, 0, 4, BS, { now: NOW }).state, 'ok');
});

test('rhythmNeed ignores runs that are not judged Rhythm runs on these bars: broken off, a beat window, another range, too old', () => {
  const log = memorized();
  const bad = (o) => rr(day(3, 0), 0, 4, { on: 0.3, hit: [midBar(1), midBar(2)], ...o });
  const ab = bad(); ab.ab = 1;
  const win = bad(); win.win = [0, 2];
  const far = bad(); far.range = '8-12';
  const old = bad(); old.t = day(-40);
  const notes = bad(); notes.mode = 'notes';
  log.push(ab, win, far, old, notes, ab, win, far, old, notes);
  assert.equal(rhythmRuns(log, SONG, 0, 4, { now: NOW }).length, 0);
  assert.equal(rhythmNeed(log, SONG, 0, 4, BS, { now: NOW }).state, 'none');
});

test('rhythmNeed: slips at the first beat of a bar are the moves (a Transition), slips inside a bar are the rhythm', () => {
  const base = memorized();
  const moves = base.concat(rr(day(3, 0), 0, 4, { on: 0.7, hit: [moveInto(2)] }), rr(day(3, 0, 5), 0, 4, { on: 0.7, hit: [moveInto(2), moveInto(3)] }));
  const m = rhythmNeed(moves, SONG, 0, 4, BS, { now: NOW });
  assert.equal(m.state, 'moves');
  assert.deepEqual(m.moves, { bar: 2, n: 2, of: 3 });
  assert.match(m.why, /bar 3/);
  const inside = base.concat(rr(day(3, 0), 0, 4, { on: 0.7, hit: [midBar(1)] }), rr(day(3, 0, 5), 0, 4, { on: 0.7, hit: [midBar(1), midBar(2)] }));
  assert.equal(rhythmNeed(inside, SONG, 0, 4, BS, { now: NOW }).state, 'weak');
});

test('rtBlockSteps: Listen until the bars were heard, Tap until it was clean twice, Guided always', () => {
  assert.deepEqual(rtBlockSteps(null).map((s) => [s.id, s.need]), [['rtlisten', 1], ['rttap', 2], ['rtguided', 2]]);
  assert.deepEqual(rtBlockSteps({ l: 1, t: 1, tok: 1 }).map((s) => [s.id, s.need]), [['rttap', 1], ['rtguided', 2]]);
  assert.deepEqual(rtBlockSteps({ l: 3, t: 4, tok: 2 }).map((s) => [s.id, s.need]), [['rtguided', 2]]);
  assert.equal(rtKey(SONG, 0, 4, 'B'), SONG.id + ':0-4:B', 'the key rtrainer.js rtKeyOf writes');
});

test('planner: a memorized fragment with weak judged runs gets a Rhythm block (Listen, Tap, Guided at his start tempo), not a tempo block', () => {
  guideRhythm(true); // rhythm work in lessons is off since 0.70.1; this checks the path itself
  const log = memorized().concat(rr(day(3, 0), 0, 4, { on: 0.5, hit: [midBar(1), midBar(2)] }), rr(day(3, 0, 5), 0, 4, { on: 0.6, hit: [midBar(1), midBar(3)] }));
  const L = guideCandidates(ctxAt(log, NOW), { now: NOW, minutes: 20 }).list;
  const c = L.find((b) => b.kind === 'rhythm' && b.from === 0);
  assert.ok(c, 'a Rhythm block: ' + L.map((b) => b.kind).join());
  assert.equal(c.mode, 'rhythm');
  assert.equal(c.minutes, 3, '3 minutes in a sitting of 20');
  assert.ok(c.tempo > 60 && c.bpm === Math.round((84 * c.tempo) / 100), 'his start tempo, not 60 %: ' + c.tempo);
  assert.deepEqual(c.steps.map((s) => s.id), ['rtlisten', 'rttap', 'rtguided']);
  assert.match(c.why, /you know the notes, the rhythm is not steady yet/);
  assert.ok(!L.some((b) => b.kind === 'tempo' && b.from === 0), 'the Rhythm block works on these bars now');
  // the trainer's own counters take the steps already done off
  const c2 = guideCandidates(ctxAt(log, NOW, {}, { [rtKey(SONG, 0, 4, 'B')]: { l: 2, t: 3, tok: 2 } }), { now: NOW }).list.find((b) => b.kind === 'rhythm');
  assert.deepEqual(c2.steps.map((s) => s.id), ['rtguided']);
  // a sitting of 5 minutes: the block is 1 minute, 60 minutes: 5
  assert.equal(guideCandidates(ctxAt(log, NOW), { now: NOW, minutes: 5 }).list.find((b) => b.kind === 'rhythm').minutes, 1);
  assert.equal(guideCandidates(ctxAt(log, NOW), { now: NOW, minutes: 60 }).list.find((b) => b.kind === 'rhythm').minutes, 5);
});

test('planner: never with the click yet -> a Rhythm block first (0.70.0, stage G P1 5); none when rhythm is fine, or once done today', () => {
  guideRhythm(true); // rhythm work in lessons is off since 0.70.1; this checks the path itself
  const none = memorized();
  let L = guideCandidates(ctxAt(none, NOW), { now: NOW }).list;
  const first = L.find((b) => b.kind === 'rhythm' && b.from === 0);
  assert.ok(first && !L.some((b) => b.kind === 'tempo' && b.from === 0), 'never judged: Listen, Tap, Guided, not a bare click run');
  assert.match(first.why, /with the click for the first time/);
  const fine = none.concat(rr(day(3, 0), 0, 4, { on: 0.95 }), rr(day(3, 0, 5), 0, 4, { on: 0.9 }));
  L = guideCandidates(ctxAt(fine, NOW), { now: NOW }).list;
  assert.ok(!L.some((b) => b.kind === 'rhythm') && L.some((b) => b.kind === 'tempo'));
  const weak = none.concat(rr(day(3, 0), 0, 4, { on: 0.5, hit: [midBar(1), midBar(2)] }), rr(day(3, 0, 5), 0, 4, { on: 0.6, hit: [midBar(1), midBar(3)] }));
  const c = guideCandidates(ctxAt(weak, NOW), { now: NOW }).list.find((b) => b.kind === 'rhythm');
  const g = guideRecord({}, c, { end: 'done', ok: true, tries: 4, minutes: 3 }, NOW + 5 * MIN, TZ);
  assert.equal(g.days[Object.keys(g.days)[0]].blocks[0].bpm, c.bpm, 'the record keeps the tempo of the block');
  L = guideCandidates(ctxAt(weak, NOW + 10 * MIN, g), { now: NOW + 10 * MIN }).list;
  assert.ok(!L.some((b) => b.kind === 'rhythm' && b.from === 0), 'once a day');
  assert.ok(!L.some((b) => b.kind === 'tempo' && b.from === 0), 'and no tempo block on top of it the same day');
});

test('planner: never new notes and a new rhythm together: only memorized bars get a Rhythm block', () => {
  // bars 1-4: notes learned on two days but never from memory: not memorized, whatever his rhythm runs say
  const log = [];
  for (let d = 0; d < 2; d++) for (let k = 0; k < 4; k++) log.push(run(day(d, 0, k * 3), 0, 4));
  log.push(rr(day(2, 0), 0, 4, { on: 0.4, hit: [midBar(1), midBar(2)] }), rr(day(2, 0, 5), 0, 4, { on: 0.4, hit: [midBar(1), midBar(3)] }));
  const L = guideCandidates(ctxAt(log, day(2, 1)), { now: day(2, 1) }).list;
  assert.ok(!L.some((b) => b.kind === 'rhythm'), L.map((b) => b.kind).join());
  // bars 9-12 never played: nothing
  assert.ok(!guideCandidates(ctxAt([], NOW), { now: NOW }).list.some((b) => b.kind === 'rhythm'));
});

test('planner: when the slips are the moves between bars the sitting gets a Transition block, not a Rhythm block', () => {
  guideRhythm(true); // rhythm work in lessons is off since 0.70.1; this checks the path itself
  const log = memorized().concat(rr(day(3, 0), 0, 4, { on: 0.7, hit: [moveInto(2)] }), rr(day(3, 0, 5), 0, 4, { on: 0.7, hit: [moveInto(2), moveInto(3)] }));
  const L = guideCandidates(ctxAt(log, NOW), { now: NOW }).list;
  assert.ok(!L.some((b) => b.kind === 'rhythm'));
  const s = L.find((b) => b.kind === 'seam' && b.bar === 2);
  assert.ok(s, 'the seam into bar 3: ' + L.map((b) => b.kind + (b.bar ?? '')).join());
  assert.match(s.why, /the click loses you/);
});

test('guideNext / guidePlan carry the Rhythm block with its minutes, in any sitting length', () => {
  guideRhythm(true); // rhythm work in lessons is off since 0.70.1; this checks the path itself
  const log = memorized().concat(rr(day(3, 0), 0, 4, { on: 0.5, hit: [midBar(1), midBar(2)] }), rr(day(3, 0, 5), 0, 4, { on: 0.6, hit: [midBar(1), midBar(3)] }));
  for (const [len, want] of [[10, 2], [20, 3], [30, 4], [60, 5]]) {
    const p = guidePlan(ctxAt(log, NOW), { minutes: len, type: 'song', now: NOW });
    const b = p.blocks.find((x) => x.kind === 'rhythm');
    assert.ok(b, `a ${len} minute sitting plans a Rhythm block: ` + p.blocks.map((x) => x.kind).join());
    assert.equal(b.minutes, want);
  }
  // the 5 minute sitting takes one goal: when nothing else is due it is the Rhythm block, 1 minute
  const b5 = guideNext(ctxAt(log, NOW), { minutes: 5, type: 'song', now: NOW, start: NOW, done: [] });
  assert.ok(b5 && b5.minutes >= 1);
  // light type keeps known material only: the block is allowed
  assert.ok(GUIDE.weights.light.rhythm > 0 && GUIDE.weights.normal.rhythm > 0 && GUIDE.weights.song.rhythm > 0);
});

test('block steps: Listen and Tap carry rt, all three play at the block tempo on the block bars; offers; Tap needs 2 clean', () => {
  const blk = { kind: 'rhythm', from: 0, to: 4, hands: 'B', mode: 'rhythm', tempo: 85.71, bpm: 72, minutes: 3, steps: rtBlockSteps(null) };
  const st = blockSteps(blk, SONG);
  assert.deepEqual(st.map((s) => [s.id, s.rt || null, s.need]), [['rtlisten', 'listen', 1], ['rttap', 'tap', 2], ['rtguided', 'guided', 2]]); // 0.70.0: the click step is the trainer's Guided stage
  assert.ok(st.every((s) => s.mode === 'rhythm' && s.tempo === 85.71 && s.from === 0 && s.to === 4 && s.hands === 'B' && !s.wait));
  assert.deepEqual(st.map((s) => s.title), ['Listen', 'Tap', 'Play with the click']);
  assert.match(gBlockLine(blk).sub, /listen, tap the rhythm, then play it with the click at 72 bpm/);
  assert.deepEqual(easierOffers(st[1]), ['smaller'], 'Tap: only a smaller piece is easier');
  assert.ok(easierOffers(st[2]).includes('smaller') && easierOffers(st[2]).includes('hands'));
  const w = withOffer(st, 1, 'smaller');
  assert.equal(w.steps[1].rt, 'tap'); assert.equal(w.steps[1].to, 2); assert.equal(w.steps[2].from, 2);
  // two clean taps pass the step, one does not; three failed ones offer a smaller piece
  assert.equal(stepAfter(blk, st[1], [{ ok: true }]).act, 'again');
  assert.equal(stepAfter(blk, st[1], [{ ok: true }, { ok: true }]).act, 'pass');
  const r = stepAfter(blk, st[1], [{ ok: false }, { ok: false }, { ok: false }]);
  assert.equal(r.act, 'offer'); assert.deepEqual(r.offers, ['smaller']);
});

test('a block with the steps already done goes straight to the Rhythm run', () => {
  const blk = { kind: 'rhythm', from: 0, to: 4, hands: 'B', mode: 'rhythm', tempo: 80, minutes: 2, steps: rtBlockSteps({ l: 2, tok: 3 }) };
  const st = blockSteps(blk, SONG);
  assert.equal(st.length, 1);
  assert.equal(st[0].id, 'rtguided');
});

test('data.rt and data.rtap merge on Restore: the higher counter, the Tap runs of both, nothing dropped', () => {
  const a = { 'x:0-4:B': { l: 2, s: 0, t: 3, tok: 1, last: 100 } };
  const b = { 'x:0-4:B': { l: 1, s: 4, t: 5, tok: 2, last: 200 }, 'x:4-8:B': { l: 1, last: 50 } };
  assert.deepEqual(mergeRt(a, b), { 'x:0-4:B': { l: 2, s: 4, t: 5, tok: 2, last: 200 }, 'x:4-8:B': { l: 1, last: 50 } });
  assert.deepEqual(mergeRt(null, b), b);
  assert.deepEqual(mergeRt(a, null), a);
  assert.equal(mergeRt(null, null), null);
  const t1 = { at: 1, song: 's', from: 0, to: 4, hands: 'B', pass: true }, t2 = { at: 2, song: 's', from: 0, to: 4, hands: 'B', pass: false }, t3 = { at: 3, song: 's', from: 4, to: 8, hands: 'B' };
  assert.deepEqual(mergeRtap([t1, t2], [t2, t3]).map((x) => x.at), [1, 2, 3]);
  const many = Array.from({ length: 70 }, (_, i) => ({ at: i + 1, song: 's', from: 0, to: 4, hands: 'B' }));
  assert.equal(mergeRtap(many, []).length, 60, 'an empty other side: the last 60');
  assert.equal(mergeRtap(many.slice(0, 40), many.slice(30)).length, 60, 'the last 60');
  // through mergeData (Restore and sync)
  const L = { ...emptyData(), rt: a, rtap: [t1] }, I = { ...emptyData(), rt: b, rtap: [t2, t3] };
  const m = mergeData(L, I).data;
  assert.equal(m.rt['x:0-4:B'].tok, 2); assert.ok(m.rt['x:4-8:B']);
  assert.deepEqual(m.rtap.map((x) => x.at), [1, 2, 3]);
});

test('his old Rhythm runs (before 0.65.0, no rt.j) are judged from their own keys (0.70.0, stage G P1 5)', async () => {
  const fs = await import('node:fs');
  const { SHCHEDRYK } = await import('../js/songs/shchedryk.js');
  const { rhythmRuns, rhythmNeed } = await import('../js/engine/rtplan.js');
  const { bars } = await import('../js/engine/song.js');
  const FX = JSON.parse(fs.readFileSync(new URL('./fixtures/viktor-rhythm-1216.json', import.meta.url), 'utf8')).runs;
  const log = FX.filter((r) => r.mode === 'rhythm').map((r) => ({ ...r, song: 'shchedryk' }));
  assert.ok(log.every((r) => !r.rt), 'the fixture runs carry no rt.j');
  const runs = rhythmRuns(log, SHCHEDRYK, 8, 12, {});
  assert.ok(runs.length >= 2, 'judged: ' + runs.length);
  assert.ok(runs.every((r) => r.onTime >= 0 && r.onTime <= 1));
  const need = rhythmNeed(log, SHCHEDRYK, 8, 12, bars(SHCHEDRYK), {});
  assert.notEqual(need.state, 'none', 'his runs say something now: ' + need.state);
});
