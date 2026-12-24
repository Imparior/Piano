// The Transition Trainer (stage F8, js/engine/flowtrans.js): spots, what each step plays and judges, the record.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';
import { SHCHEDRYK as SONG } from '../js/songs/shchedryk.js';

const BS = E.bars(SONG), ALL = E.sliceNotes(SONG, 0, BS.length, 'B'), BM = 750;
const spot = (bar) => E.spotOfBar(BS, ALL, bar); // 0-based: 16 = the move into bar 17

test('a spot at a bar line, and its key', () => {
  const s = spot(16);
  assert.deepEqual([s.fromBar, s.bar, s.line], [15, 16, true]);
  assert.equal(E.spotId(BS, s), '16>17');
  assert.equal(E.spotKey(BS, 'sh', 'B', s), 'sh|B|16>17');
  assert.deepEqual(E.spotOfId(BS, ALL, '16>17'), s);
  const inside = E.spotAt(BS, ALL, BS[16].t + 1);
  assert.equal(inside.line, false);
  assert.equal(E.spotId(BS, inside), '17@2');
  assert.equal(E.spotOfId(BS, ALL, '17@2').at, inside.at);
  assert.equal(E.spotOfId(BS, ALL, '99>100'), null);
});

test('the piece ends and starts: no spot into the first bar, one into the last', () => {
  assert.equal(spot(0), null);
  const s = spot(BS.length - 1), r = E.trainRange(BS, s, 2);
  assert.equal(r.to, BS.length);
  assert.ok(E.sliceNotes(SONG, r.from, r.to, 'B').length);
  const p = E.trainRange(BS, s, 7);
  assert.deepEqual([p.from, p.to], [BS.length - 4, BS.length]);
});

test('what each step plays', () => {
  const s = spot(16);
  assert.deepEqual(E.trainRange(BS, s, 2), { from: 15, to: 17, win: [BS[16].t - 2, BS[16].t + 2] });
  assert.deepEqual(E.trainRange(BS, s, 2, { beats: 1 }).win, [BS[16].t - 1, BS[16].t + 1]);
  assert.deepEqual(E.trainRange(BS, s, 2, { lead: 1 }).win, [BS[15].t, BS[16].t + 2]); // from the bar line
  assert.equal(E.trainRange(BS, s, 2, { lead: 2 }).from, 14);
  assert.deepEqual(E.trainRange(BS, s, 6), { from: 15, to: 17, win: null }); // the two bars whole
  assert.deepEqual(E.trainRange(BS, s, 7), { from: 14, to: 18, win: null }); // four bars round them
});

test('a long note before the line: the window still starts with it, or there is no move to practise', () => {
  const s = spot(20); // bar 20 is one chord on beat 1
  const r = E.trainRange(BS, s, 2);
  assert.ok(r.win[0] <= s.prev + 1e-6 && s.prev < s.at);
  assert.ok(E.winNotes(E.sliceNotes(SONG, r.from, r.to, 'B'), r.win).some((n) => n.t < s.at - 1e-6));
});

// the keys of a range of the song played at BM, `more` ms before the note at `at`, `wrong` = one wrong key there
function pass(step, s, { more = 0, wrong = false, ref = BM, tune = 1, click = false, beats = 2 } = {}) {
  const r = E.trainRange(BS, s, step, { beats }), notes = E.winNotes(E.sliceNotes(SONG, r.from, r.to, 'B'), r.win), W = E.writtenOnsets(notes), keys = [];
  for (const w of W) w.ns.forEach((n, i) => keys.push({ t: (w.t - W[0].t) * BM * tune + (w.t >= s.at - 1e-6 ? more : 0), m: wrong && !i && Math.abs(w.t - s.at) < 1e-6 ? n.m + 1 : n.m, hold: 200 }));
  const res = E.analyse({ notes, keys, bars: BS, setBm: BM, rules: { gapsMin: 1 } });
  return E.judgeTry(step, { r: res, errs: res.n.extra + res.n.total - res.n.right, missed: res.missed.map((x) => x.ms).flat() }, s, { ref, click });
}

test('a smooth try is good, a pause at the line is not, at any speed', () => {
  const s = spot(16);
  assert.equal(pass(3, s).good, true);
  assert.equal(pass(3, s, { tune: 2 }).good, true); // half the speed: still smooth
  const p = pass(3, s, { more: 600 });
  assert.equal(p.good, false);
  assert.equal(p.why, 'pause');
  assert.ok(Math.abs(p.ex - 600) < 60, String(p.ex));
});

test('play freely judges the notes only, and tells the pause', () => {
  const s = spot(16), p = pass(2, s, { more: 900 });
  assert.equal(p.good, true);
  assert.equal(p.why, 'pause');
  assert.equal(pass(2, s, { wrong: true }).why, 'notes');
  assert.equal(pass(3, s, { wrong: true }).good, false);
});

test('a window of one beat each side still finds the pause (his tempo as the measure)', () => {
  const s = spot(16);
  assert.equal(pass(3, s, { beats: 1 }).good, true);
  const p = pass(3, s, { beats: 1, more: 700 });
  assert.equal(p.good, false);
  assert.equal(p.why, 'pause');
});

test('listen is never counted', () => {
  assert.equal(pass(1, spot(16)).good, null);
});

test('three good tries suggest, a slip keeps the step, skipping clears the tries', () => {
  let rec = E.toStep(null, 3, 1);
  rec = E.addTry(rec, true, 2, '2026-12-24');
  rec = E.addTry(rec, true, 3, '2026-12-24');
  assert.equal(E.ready(rec), false);
  rec = E.addTry(rec, false, 4, '2026-12-24');
  assert.equal(rec.step, 3);
  for (const t of [5, 6, 7]) rec = E.addTry(rec, true, t, '2026-12-25');
  assert.equal(E.ready(rec), true);
  assert.deepEqual(rec.ok, ['2026-12-24', '2026-12-25']);
  assert.equal(rec.w.length, 5);
  assert.deepEqual(E.addTry(rec, null, 9, '2026-12-26').w, rec.w);
  const next = E.toStep(rec, 4, 10);
  assert.deepEqual([next.step, next.w, next.ok.length], [4, [], 2]);
});

test('the record survives the next day and merges between two devices', () => {
  const a = { s: { 'sh|B|16>17': { step: 4, t: 20, w: [1], ok: ['2026-12-24'], ctx: [0] } } };
  const b = { s: { 'sh|B|16>17': { step: 3, t: 10, w: [1, 1], ok: ['2026-12-23'], ctx: [] } } };
  const m = E.mergeFlow(a, b);
  assert.equal(m.s['sh|B|16>17'].step, 4);
  assert.deepEqual(m.s['sh|B|16>17'].ok, ['2026-12-23', '2026-12-24']);
});

test('context: a longer pass that crosses the line marks it, a short one does not', () => {
  const s = spot(16), key = E.spotKey(BS, 'sh', 'B', s), table = { [key]: E.newRec(1), 'sh|R|16>17': E.newRec(1) };
  const notes = E.sliceNotes(SONG, 14, 20, 'B'), W = E.writtenOnsets(notes);
  const keys = (more) => W.flatMap((w) => w.ns.map((n) => ({ t: (w.t - W[0].t) * BM + (w.t >= s.at - 1e-6 ? more : 0), m: n.m, hold: 200 })));
  const mark = (more, span) => E.contextMarks(table, { bs: BS, notes: ALL, pid: 'sh', hands: 'B', r: E.analyse({ notes, keys: keys(more), bars: BS, setBm: BM }), span, t: 5 });
  assert.deepEqual(mark(0, 6)[key].ctx, [1]);
  assert.deepEqual(mark(700, 6)[key].ctx, [0]);
  assert.equal(mark(0, 2), null);
  assert.equal(Object.keys(mark(0, 6)).length, 1); // the other hands' record is not touched
});

test('pauses inside a bar come from the stored tries', () => {
  const at = BS[16].t + 1, row = (halt) => ({ range: '15-18', fl: { h: halt ? [[at, 800, 1]] : [] } });
  assert.deepEqual(E.insideSpots([row(1), row(1), row(0), row(1), row(0)], BS), [{ at, halts: 3, of: 5, extra: 800 }]);
  assert.deepEqual(E.insideSpots([row(1), row(1), row(0), row(0), row(0)], BS), []);
  assert.deepEqual(E.insideSpots([row(1), row(1), row(1)].map((r) => ({ ...r, win: [at - 2, at + 2] })), BS), []); // trainer windows are left out
});

test('the click for the pulse and the metronome', () => {
  assert.equal(E.clickBpm(4, null, { own: 100, written: 84 }), 80);
  assert.equal(E.clickBpm(5, null, { own: 100, written: 84 }), 100);
  assert.equal(E.clickBpm(5, null, { own: 0, written: 80 }), 48);
  assert.equal(E.clickBpm(4, { bpm: 66 }, { own: 100 }), 66);
});
