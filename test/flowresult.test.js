// The result on the sheet (js/flowview.js, stage F4): the pieces under the notes, their names, the one recommendation.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';
import { flowArcs, flowRibbon, flowNext, gapName, joinArc } from '../js/flowview.js';
import { SHCHEDRYK as SONG } from '../js/songs/shchedryk.js';

const BARS = E.bars(SONG);
// bars 17-20 at 80 bpm, `more` ms before bar 19
function play(more = 0, from = 16, to = 20) {
  const notes = E.sliceNotes(SONG, from, to, 'B'), W = E.writtenOnsets(notes), keys = [];
  for (const w of W) for (const n of w.ns) keys.push({ t: (w.t - W[0].t) * 750 + (w.t >= BARS[18].t - 1e-6 ? more : 0), m: n.m, hold: 200 });
  return E.analyse({ notes, keys, bars: BARS, setBm: 750 });
}

test('a piece per move, a pause named and put on top', () => {
  const r = play(600), rib = flowRibbon(r);
  assert.equal(rib.length, r.gaps.length);
  const last = rib[rib.length - 1];
  assert.equal(last.kind, 'pause');
  assert.equal(last.label, '+0.6 s');
  assert.equal(rib.filter((q) => q.kind !== 'ok').length, 1);
  assert.equal(gapName(r.gaps[last.i], BARS), 'Bar 18 into 19');
});

test('the arc over a bar line: red with its time where he waited, green where he went on, copper before the first try', () => {
  const r = play(600), arcs = flowArcs(r), stop = arcs.filter((a) => a.s === 'stop');
  assert.deepEqual(arcs.map((a) => a.to), [17, 18, 19].map((b) => BARS[b].t).filter((t) => arcs.some((a) => a.to === t)));
  assert.equal(stop.length, 1);
  assert.equal(stop[0].to, BARS[18].t);
  assert.equal(stop[0].t, '0.6 s');
  assert.ok(arcs.length > 1 && arcs.every((a) => a === stop[0] || (a.s === 'ok' && a.t === '')));
  const spot = { at: BARS[18].t, prev: BARS[18].t - 1 };
  assert.deepEqual(joinArc(spot), [{ from: spot.prev, to: spot.at, s: 'want', t: '' }]);
  assert.equal(joinArc(spot, r)[0].s, 'stop');
  assert.equal(joinArc(spot, play())[0].s, 'ok');
});

test('a short try shows its pauses only', () => {
  const r = { ...play(600), conf: 'low' };
  assert.deepEqual([...new Set(flowRibbon(r).map((q) => q.kind))].sort(), ['gray', 'pause']);
});

test('one recommendation, with the bars to practise', () => {
  const res = (r) => ({ r, from: 16, to: 20 });
  assert.deepEqual(flowNext(res(play(600)), { nBars: BARS.length }).go, { from: 17, to: 19, at: BARS[18].t }); // at: the trainer opens on that note (F8)
  const even = flowNext(res(play()), { nBars: BARS.length });
  assert.equal(even.k, 'longer');
  assert.deepEqual(even.go, { from: 16, to: 24 });
  assert.equal(flowNext(res(play()), { nBars: BARS.length, goodRuns: 3 }).k, 'tempo');
  // a longer part never runs into bars he has not learned; with none after it, it is joined to the known bars before it
  const { from, to } = res(play()), go = (known) => flowNext(res(play()), { nBars: BARS.length, known }).go;
  assert.deepEqual(go((b) => b < to + 1), { from, to: to + 1 });
  assert.deepEqual(go((b) => b < to && b >= from - 2), { from: from - 2, to });
  assert.equal(go((b) => b >= from && b < to), undefined);
});
