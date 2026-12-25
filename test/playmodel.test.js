// The numbers behind the player and the comparison (audio stage 6).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSong } from '../js/engine/song.js';
import { songHash } from '../js/engine/attempts.js';
import { offsetOf } from '../js/rec/keep.js';
import * as M from '../js/rec/playmodel.js';

// three bars of 4/4 at 60 bpm: one beat a second
const song = { ...makeSong({ id: 'tune', title: 'Tune (test)', bpm: 60, rh: 'C4:1 D4:1 E4:1 F4:1 | G4:1 A4:1 B4:1 C5:1 | D5:1 E5:1 F5:1 G5:1', lh: '' }) };
const M4 = [60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77, 79];
// key rows [ms, midi, velocity, hold, beat, result]; a stop of 2 s before beat 6, a wrong key at beat 3
const rows = (gap = 2000) => [...M4.flatMap((m, b) => [[b * 1000 + (b >= 6 ? gap : 0), m, 70, 500, b, 1]]), [2600, 66, 40, 100, 3, 0]].sort((a, b) => a[0] - b[0]);
const tryOf = (id, gap, range = '0-3') => ({ id, t: 0, song: 'tune', range, hands: 'R', mode: 'notes', bpm: 60, tempo: 100, errs: 1, keys: rows(gap), ped: [], arr: songHash(song) });
const songOf = (id) => (id === 'tune' ? song : null);
const x = (id) => ({ id, song: 'tune', from: 0, to: 3, hands: 'R', mode: 'notes', bpm: 60, errs: 1, n: 13, a: 3000 });
const row = (id) => ({ id: 'r-' + id, t: 0, name: 'Tune', mode: 'auto', mime: 'audio/webm', from: 1000, ms: 20000, ev: [], tries: [x(id)] });
const about = (e, ms = 0) => ({ tries: new Map(e.map((a) => [a.id, a])), songOf, offset: { ms, from: 'own' } });
const model = (id = 'e1', gap = 2000, ms = 0) => { const e = tryOf(id, gap), r = row(id); r.ev = e.keys.flatMap((k) => [[3000 + k[0], k[1], k[2]], [3000 + k[0] + k[3], k[1], 0]]).sort((a, b) => a[0] - b[0]); return M.playModel(r, about([e], ms)); };

test('bars, mistakes and long pauses sit on the time of the sound', () => {
  const m = model();
  assert.equal(m.len, 19000);
  assert.equal(m.passes.length, 1);
  const p = m.passes[0];
  assert.deepEqual(p.bars.map((b) => [b.bar, b.t0, b.t1]), [[0, 2000, 6000], [1, 6000, 12000], [2, 12000, 16000]]);
  assert.equal(p.hands, 'R');
  assert.deepEqual(m.marks.map((k) => [k.k, k.at, k.bar]), [['e', 4600, 0], ['p', 7000, 1]]);
  assert.equal(m.marks[1].to, 10000);
  assert.equal(m.marks[1].ex, 2000);
  assert.equal(m.notes.filter((n) => n.wrong).length, 1);
  assert.equal(m.notes[0].h, 'R');
});
test('the keys move with the delay of the sound, and by hand', () => {
  assert.equal(model('e1', 2000, 100).passes[0].bars[1].t0, 6100);
  assert.deepEqual(offsetOf({ sync: { off: 40 }, nudge: -15 }), { ms: 25, from: 'own', hand: -15 });
  assert.deepEqual(offsetOf({ nudge: 20 }, [{ sync: { off: 40 } }]), { ms: 60, from: 'usual', hand: 20 });
  assert.deepEqual(offsetOf({}), { ms: 0, from: 'none' });
});
test('where the playhead is, and the jumps between marks', () => {
  const m = model(), p = m.passes[0];
  assert.equal(M.barAt(p, 6500).bar, 1);
  assert.equal(M.beatAt(p, 6000), 4);
  assert.equal(M.markAt(m, 4600), 0);
  assert.equal(M.markAt(m, 3000), -1);
  assert.equal(M.stepMark(m, 0, null, 1), 0);
  assert.equal(M.stepMark(m, 5000, null, 1), 1);
  assert.equal(M.stepMark(m, 5000, null, -1), 0);
  assert.equal(M.stepMark(m, 0, 1, 1), 0);
});
test('A-B is two bars from here and its ends snap to bar lines', () => {
  const m = model(), lines = M.barLines(m);
  assert.deepEqual(lines, [2000, 6000, 12000, 16000]);
  assert.deepEqual(M.loopFrom(m, 6500), [6000, 16000]);
  assert.deepEqual(M.loopFrom(m, 15000), [6000, 16000]);
  assert.deepEqual(M.moveEnd([2000, 12000], 0, 7000, lines, m.len), [6000, 12000]);
  assert.deepEqual(M.moveEnd([2000, 12000], 0, 15000, lines, m.len), [6000, 12000]);
  assert.deepEqual(M.moveEnd([2000, 12000], 1, 100, lines, m.len), [2000, 6000]);
  const free = { passes: [], len: 30000 };
  assert.deepEqual(M.loopFrom(free, 29000), [24000, 30000]);
});
test('two recordings: the common bars, their numbers and the place on the bar axis', () => {
  const a = model('e1', 2000), b = model('e2', 0), pair = M.pairOf(a, b);
  assert.deepEqual([pair.from, pair.to], [0, 3]);
  const s = M.rangeStats(pair.a, 0, 3), q = M.rangeStats(pair.b, 0, 3);
  assert.deepEqual([s.ms, s.errs, s.pauses, s.bpm], [14000, 1, 1, 51]);
  assert.deepEqual([q.ms, q.pauses, q.bpm], [12000, 0, 60]);
  assert.equal(M.rangeStats(pair.a, 1, 2).pauses, 1);
  assert.equal(M.barBpm(pair.a.bars[1]), 40);
  assert.equal(M.timeOfPos(pair.a, 1.5), 9000);
  assert.equal(M.posOfTime(pair.a, 9000), 1.5);
  assert.equal(M.pairOf(a, { passes: [{ ...b.passes[0], hands: 'L' }] }), null);
});
test('how far a stored try got', () => {
  const e = { ...tryOf('e3', 0), keys: rows(0).slice(0, 7) };
  assert.deepEqual(M.reached(x('e3'), about([e])), { from: 0, to: 2, bars: 3 });
});
test('the peaks of the sound', () => {
  const data = new Float32Array(1600);
  data[10] = 0.5;
  data[170] = -0.25;
  const p = M.peaksOf(data, 8000);
  assert.equal(p.length, 10);
  assert.deepEqual([p[0], p[1], p[2]], [1, 0.5, 0]);
});
