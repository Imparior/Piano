// 0.59.0 Guided learning, thread H: piece map detail (four plain measures, seams, one sentence), what a sitting changed,
// the stats-file map and the Restore merge of data.guide. Histories are built like test/guide.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SHCHEDRYK as SONG } from '../js/songs/shchedryk.js';
import { bars, sliceNotes, steps as songSteps } from '../js/engine/song.js';
import { songHash } from '../js/engine/attempts.js';
import { guideContext } from '../js/engine/guide.js';
import { MEASURES, measureRows, barDetail, defaultBar, sittingChanges, mapExport, seamText } from '../js/engine/guidemap.js';
import { mergeGuide, mergeData, emptyData } from '../js/engine/store.js';
import { songExport } from '../js/engine/history.js';
import { readSong } from '../js/engine/mastery.js';

const BS = bars(SONG), ARR = songHash(SONG), H = 3600000, MIN = 60000, TZ = 300;
const T0 = Date.UTC(2026, 11, 10, 14, 0);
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
const day = (d, h = 0, m = 0) => T0 + d * 24 * H + h * H + m * MIN;
const ctxOf = (log, now = day(3)) => guideContext(SONG, log, { now, tz: TZ });
function learned18() {
  const log = [];
  for (let d = 0; d < 2; d++) for (let k = 0; k < 4; k++) log.push(run(day(d, 0, k * 3), 0, 8));
  log.push(run(day(2, 0), 0, 8, { mode: 'recall' }), run(day(2, 0, 3), 0, 8, { mode: 'recall' }));
  return log;
}

test('a bar shows its name, four plain measures, its seams and one sentence', () => {
  const c = ctxOf(learned18());
  const d = barDetail(c, 1);
  assert.equal(d.title, 'Bar 2');
  assert.equal(d.name, 'Connected');
  assert.deepEqual(d.rows.map((r) => r.k), MEASURES.map((m) => m[0]));
  assert.equal(d.rows.find((r) => r.k === 'notes').pct, 100);
  assert.equal(d.rows.find((r) => r.k === 'rhythm').text, 'too few tries', 'no Perform run yet: no number, not zero');
  assert.deepEqual(d.seams.map((s) => s.k), ['in', 'out']);
  assert.equal(d.seams[0].label, 'Bar 1 into bar 2');
  assert.equal(typeof d.advice, 'string');
  assert.ok(/[.]$/.test(d.advice) && !/\n/.test(d.advice), 'one sentence');
  assert.equal(barDetail(c, 999), null);
});

test('an untouched bar has no numbers; the map opens on the weakest started bar', () => {
  const c = ctxOf(learned18());
  const d = barDetail(c, 40);
  assert.equal(d.name, 'Not started');
  assert.ok(d.rows.every((r) => r.pct === null && r.level === 'none'));
  const b = defaultBar(c);
  assert.ok(b >= 0 && b < 8, 'a bar of the played part');
  assert.equal(defaultBar(ctxOf([])), BS.findIndex((_, i) => ctxOf([]).F.bars[i] && ctxOf([]).F.bars[i][ctxOf([]).fin]));
});

test('what a sitting changed: names that went up, a seam connected, what still stops him', () => {
  const log = learned18();
  const before = ctxOf(log.slice(0, 8), day(2, 0));
  const after = ctxOf(log);
  const ch = sittingChanges(before, after, { ranges: [[0, 8]] });
  assert.ok(ch.length >= 1 && ch.length <= 4);
  assert.ok(ch.every((r) => r.title && r.sub && (r.mark === 'ok' || r.mark === 'warn')));
  assert.ok(ch.some((r) => r.mark === 'ok'));
  assert.ok(ch.some((r) => /Connected|Memorized|connected/.test(r.title)), ch.map((r) => r.title).join(' | '));
  assert.deepEqual(sittingChanges(after, after, { ranges: [[0, 8]] }).filter((r) => r.mark === 'ok'), [], 'nothing changed');
  // a stop he still makes
  const stop = [...log.slice(0, 8), run(day(2, 0), 0, 8, { mode: 'recall', stopAt: 4 }), run(day(2, 0, 3), 0, 8, { mode: 'recall', stopAt: 4 })];
  const w = sittingChanges(ctxOf(log.slice(0, 8), day(2, 0)), ctxOf(stop), { ranges: [[0, 8]] });
  assert.ok(w.some((r) => r.mark === 'warn' && /Bar 4 into 5/.test(r.title)), w.map((r) => r.title).join(' | '));
  // the last crossing clean: no "you still stop here" and no "Bar 5 still needs attention" beside the block's own "Clean"
  const c = sittingChanges(ctxOf(log.slice(0, 8), day(2, 0)), ctxOf([...stop, run(day(2, 0, 6), 0, 8, { mode: 'recall' })]), { ranges: [[0, 8]] });
  assert.ok(!c.some((r) => r.mark === 'warn' && /Bar 4 into 5|Bar 5 /.test(r.title)), c.map((r) => r.title).join(' | '));
});

test('stats file: the map block has every bar with hands and the phrases with advice', () => {
  const log = learned18();
  const list = readSong(log, SONG);
  const m = mapExport(list, SONG, { log, tz: TZ, arr: ARR });
  assert.equal(m.arr, ARR);
  assert.ok(m.bars.some((b) => b.bar === 1 && b.hands === 'B' && b.shown === 'connected' && b.notes === 1));
  assert.ok(m.phrases.length >= 1 && m.phrases.every((p) => typeof p.advice === 'string'));
  const x = songExport(log, (id) => (id === SONG.id ? SONG : null), { now: day(3), tz: TZ });
  assert.ok(x.map[SONG.id] && x.map[SONG.id].bars.length > 0);
  assert.ok(JSON.stringify(x).length > 0);
});

test('Restore merges data.guide: blocks of both devices once per day, nothing lost', () => {
  const blk = (t, kind = 'learn', from = 0, to = 4) => ({ kind, from, to, hands: 'B', mode: 'notes', t, end: 'done', ok: true, tries: 3, minutes: 4 });
  const a = { shchedryk: { days: { 100: { blocks: [blk(1), blk(2)] } }, last: 2, keep: 1 } };
  const b = { shchedryk: { days: { 100: { blocks: [blk(2), blk(3)] }, 101: { blocks: [blk(9)] } }, last: 9 }, other: { days: {}, last: 5 }, __proto__: { x: 1 } };
  const m = mergeGuide(a, b);
  assert.deepEqual(m.shchedryk.days[100].blocks.map((q) => q.t), [1, 2, 3]);
  assert.equal(m.shchedryk.days[101].blocks.length, 1);
  assert.equal(m.shchedryk.last, 9);
  assert.equal(m.shchedryk.keep, 1);
  assert.ok(m.other && !m.x);
  assert.equal(mergeGuide(null, null), null);
  assert.deepEqual(mergeGuide(a, null), a);
  // through mergeData
  const L = { ...emptyData(), guide: a }, I = { ...emptyData(), guide: b };
  const r = mergeData(L, I);
  assert.equal(r.data.guide.shchedryk.days[100].blocks.length, 3);
  assert.equal(mergeData(emptyData(), I).data.guide.other.last, 5, 'a fresh device takes it');
});

test('seam words are plain', () => {
  assert.equal(seamText('open'), 'you stop here');
  assert.equal(seamText(null), '');
  assert.equal(measureRows(null).length, 4);
});
