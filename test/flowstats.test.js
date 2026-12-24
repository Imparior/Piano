// Flow history (stage F2): a stored try read again, what a new try stores, numbers per bar line, merge of two devices.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';
import { bars } from '../js/engine/song.js';
import { emptyProgress, rangeKey, recordRun, logAbandoned, restoreTries, thinLog } from '../js/engine/songprogress.js';
import { flowOfRow, flowRec, flowTransitions, weakList, flowSong, flowDays, flowSig, waited, MOVE_ON_SINCE } from '../js/engine/flowstats.js';
import { emptyData, mergeData, mergeFlow } from '../js/engine/store.js';
import { memoryArchive } from '../js/engine/archive.js';

const BS = bars(SHCHEDRYK);
const F = JSON.parse(fs.readFileSync(new URL('./fixtures/flow-reference.json', import.meta.url)));
const KEYS = F.keys.map(([t, m, hold]) => [t, m, 60, hold, null, 1]);
const row = (more = {}) => ({ t: Date.UTC(2026, 11, 24, 4), id: 'r1', song: 'shchedryk', range: rangeKey(F.from, F.to), hands: F.hands, mode: 'recall', bpm: 80, keys: KEYS, ...more });
const RES = { hands: F.hands, mode: 'recall', errs: 0, ms: 12000, tempo: 100, bpm: 84, keys: KEYS, ctx: 'on', src: 'free' };

test('a stored try read again gives the numbers of the reference try', () => {
  const r = flowOfRow(row(), SHCHEDRYK);
  assert.equal(r.bpm, 85.2);
  const rec = flowRec(row(), SHCHEDRYK);
  assert.deepEqual(rec.x.map((x) => [x[0] + 1, x[1] + 1, x[3] > 0]), [[17, 18, true], [18, 19, true], [19, 20, true]], 'all three bar lines pause');
  assert.equal(rec.mem, 1);
  assert.ok(rec.b.length >= 4);
});

test('another arrangement, no keys and an empty range are skipped, never guessed', () => {
  assert.equal(flowOfRow(row({ arr: 'zzzz' }), SHCHEDRYK), null);
  assert.equal(flowRec(row({ keys: [] }), SHCHEDRYK).skip, 1);
  assert.equal(flowOfRow(row({ range: '900-904' }), SHCHEDRYK), null);
});

test('the app waited: the stored field, else the date of 0.40.3 and Guided blocks', () => {
  assert.equal(waited({ ctx: 'wait', mode: 'notes', t: MOVE_ON_SINCE + 1 }), true);
  assert.equal(waited({ ctx: 'on', mode: 'notes', t: 0 }), false);
  assert.equal(waited({ mode: 'recall', t: MOVE_ON_SINCE - 1 }), true);
  assert.equal(waited({ mode: 'notes', t: MOVE_ON_SINCE + 1, src: 'free' }), false);
  assert.equal(waited({ mode: 'notes', t: MOVE_ON_SINCE + 1, src: 'guide' }), true);
  assert.equal(waited({ mode: 'perf', t: 0 }), false);
});

test('a new try stores fl, ctx and ped; a broken-off one too', () => {
  const p = emptyProgress(), ctx = { song: SHCHEDRYK };
  recordRun(p, 'shchedryk', row().range, { ...RES, ped: [[-20, 1], [400, 0]] }, row().t, BS, ctx);
  const e = p.log[0];
  assert.equal(e.ctx, 'on');
  assert.deepEqual(e.ped, [[-20, 1], [400, 0]]);
  assert.equal(e.fl.v, 1);
  assert.equal(e.fl.c, 'bg');
  assert.equal(e.fl.bpm, 85.2);
  assert.deepEqual(e.fl.ln, [0, 3]);
  logAbandoned(p, 'shchedryk', row().range, { ...RES, keys: KEYS.slice(0, 20), end: 'left', bar: 17, step: 3, steps: 9, errs: 0 }, row().t + 1000, BS, ctx);
  assert.ok(p.log[1].fl && p.log[1].ab);
});

test('old rows stay as they are: put back by restoreTries byte for byte', () => {
  const old = row({ mode: 'notes', errs: 0 });
  delete old.id;
  const text = JSON.stringify(old), p = emptyProgress();
  restoreTries(p, [JSON.parse(text)], () => BS);
  assert.equal(JSON.stringify(p.log[0]), text);
});

test('thinning drops fl only of tries the archive holds', () => {
  const p = emptyProgress();
  recordRun(p, 'shchedryk', row().range, RES, row().t, BS, { song: SHCHEDRYK });
  recordRun(p, 'shchedryk', row().range, RES, row().t + 5, BS, { song: SHCHEDRYK });
  thinLog(p, 100, JSON.stringify(p).length, (e) => e === p.log[0]);
  assert.equal(p.log[0].fl, undefined);
  assert.ok(p.log[1].fl);
});

// synthetic records: x = [[from, to, extra, kind, share of a beat]]
const rec = (day, ex, o = {}) => ({ v: 1, id: 'i' + day + '-' + (o.n || 0), t: Date.UTC(2026, 11, day, 12, o.n || 0), song: 's', arr: 'a', hands: 'B', mem: 0, cf: 2, span: 4, bpm: 80, pct: 95, rh: 0.95, co: 1, pauses: ex > 200 ? 1 : 0, long: 4, b: [], x: [[15, 16, ex, ex > 200 ? 1 : 0, ex / 750]], ...o });

test('a bar line is weak after 3 pauses in the last 5, smooth after 3 clean crossings, stable on 2 days', () => {
  const bad = [1, 2, 3].map((d) => rec(d, 500));
  let [g] = flowTransitions([...bad, rec(4, 10)]);
  assert.equal(g.key, '16>17');
  assert.equal(g.weak, true);
  assert.equal(g.tries, 4);
  assert.equal(weakList([...bad]).length, 1);
  [g] = flowTransitions([...bad, rec(4, 10), rec(4, 20, { n: 1 }), rec(4, 0, { n: 2 })]);
  assert.equal(g.weak, false);
  assert.equal(g.smooth, true);
  assert.equal(g.context, true);
  assert.equal(g.stable, false, 'one day only');
  [g] = flowTransitions([...bad, rec(4, 10), rec(4, 20, { n: 1 }), rec(4, 0, { n: 2 }), rec(5, 0)]);
  assert.equal(g.stable, true);
  assert.equal(g.lastClean, Date.UTC(2026, 11, 5, 12, 0));
});

test('Explore tries, low confidence and skipped records are not counted', () => {
  assert.equal(flowTransitions([rec(1, 500, { stage: 'explore' }), rec(2, 500, { cf: 0 }), { skip: 1 }]).length, 0);
});

test('the piece: longest part, stable tempo, retention after a day', () => {
  const rs = [rec(1, 0, { n: 0 }), rec(1, 0, { n: 1 }), rec(1, 0, { n: 2 }), rec(3, 0)];
  const [s] = flowSong(rs);
  assert.equal(s.longest, 4);
  assert.equal(s.stableTempo, 80);
  assert.equal(s.cleanRow, 4);
  assert.equal(s.retention.length, 1);
});

test('two devices merge their flow records: the later time wins, good days of both stay', () => {
  const a = { s: { 'p|B|16>17': { step: 2, t: 5, ok: [1] } }, off: { x: 3 } };
  const b = { s: { 'p|B|16>17': { step: 1, t: 9, ok: [2] }, 'p|B|17>18': { step: 1, t: 1 } }, off: { x: 7 } };
  const m = mergeFlow(a, b);
  assert.equal(m.s['p|B|16>17'].step, 1);
  assert.deepEqual(m.s['p|B|16>17'].ok, [1, 2]);
  assert.ok(m.s['p|B|17>18']);
  assert.equal(m.off.x, 7);
  const local = { ...emptyData(), flow: a };
  assert.equal(mergeData(local, { ...emptyData(), flow: b }).data.flow.off.x, 7);
  assert.deepEqual(mergeData(local, emptyData()).data.flow, a, 'an old backup has none and takes nothing away');
});

test('the archive keeps flow records apart from other kv', async () => {
  const a = memoryArchive();
  await a.setKVs([['flow:1:x', { id: 'x' }], ['piano.other', 1]]);
  assert.deepEqual((await a.scanKV('flow:1:')).map(([k]) => k), ['flow:1:x']);
});

test('the app waited on a wrong key: that time is searching, never a pause at the bar line', () => {
  // a wrong key in the silence before bar 18: 300 ms before its first key
  const at = KEYS.findIndex((k, i) => i && k[4 - 4] - KEYS[i - 1][0] > 900), keys = [...KEYS];
  keys.splice(at, 0, [KEYS[at][0] - 300, 61, 60, 100, null, 0]);
  const moved = flowRec(row({ keys, ctx: 'on' }), SHCHEDRYK), held = flowRec(row({ keys, ctx: 'wait' }), SHCHEDRYK);
  assert.equal(moved.x.length, 3);
  assert.equal(moved.x[0][3], 3, 'without waiting it is a pause with a wrong key');
  assert.deepEqual(held.x.map((x) => x[1]), moved.x.slice(1).map((x) => x[1]), 'the waited bar line is not judged');
});

test('one bar line by day and by the way he played it', () => {
  const rs = [rec(1, 900), rec(1, 500, { n: 1 }), rec(1, 700, { n: 2 }), rec(2, 0, { n: 0 }), rec(2, 400, { n: 1 }), rec(2, 500, { stage: 'explore', n: 2 }), rec(3, 0)];
  rs[0].mode = 'notes'; rs[1].mode = 'notes'; rs[2].mode = 'recall'; rs[3].mode = 'perf'; rs[4].c = 'guided';
  const d = flowDays(rs, '16>17', { tzMin: 0 });
  assert.equal(d.days.length, 3);
  assert.deepEqual([d.days[0].n, d.days[0].usual, d.days[0].first, d.days[0].halts], [3, 700, 900, 3]);
  assert.deepEqual([d.days[1].n, d.days[1].usual, d.days[1].halts], [2, 200, 1], 'the Explore try is left out');
  assert.equal(d.modes.recall.n, 1);
  assert.equal(d.modes.perf.halts, 0);
  assert.deepEqual(d.modes.flow, { n: 1, halts: 1 });
  assert.deepEqual(flowDays(rs, '1>2', {}), { days: [], modes: {} });
});

test('the fastest steady tempo says where it was played; none under 3 runs', () => {
  const at = (n, bpm, from) => ({ ...rec(1, 0, { n }), bpm, from, to: from + 4 });
  assert.deepEqual([flowSong([at(0, 90, 0), at(1, 100, 4)])[0].stableTempo, flowSong([at(0, 90, 0)])[0].stableBars], [null, null]);
  const [s] = flowSong([at(0, 90, 0), at(1, 100, 4), at(2, 70, 8), at(3, 60, 12)]);
  assert.deepEqual([s.stableTempo, s.stableBars], [70, [9, 12]]);
});

test('a Flow pass is told apart in its record, and only its cache is read again', () => {
  assert.equal(flowSig(row({ fl: { c: 'bg' } })), flowSig(row()));
  assert.equal(flowRec(row({ fl: { c: 'free' } }), SHCHEDRYK).c, 'free');
  assert.equal(flowRec(row({ fl: { c: 'bg' } }), SHCHEDRYK).c, undefined);
});
