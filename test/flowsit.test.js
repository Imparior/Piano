// Flow in Start Learning (stage F10): the Flow sitting type, the one short connection in Normal and Song, and the
// in-block rule of a connection.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';
import { SHCHEDRYK as SONG } from '../js/songs/shchedryk.js';
import { guideMemory } from '../js/engine/guide.js';

guideMemory(true); // from memory planning is off since 0.100.0; these tests check the path itself

const BARS = E.bars(SONG), TZ = 0, T0 = Date.parse('2026-12-24T18:00:00Z'), MIN = 60000, DAY = 86400000;

// clean passes of bars 9-24 (1-based) with a stop of 0.9 s before bars 17 and 21
function history() {
  const prog = E.emptyProgress();
  const run = (from, to, i, stops) => {
    const W = E.writtenOnsets(E.sliceNotes(SONG, from, to, 'B')), keys = [];
    let add = 0;
    for (const w of W) {
      if (stops.some((b) => Math.abs(w.t - BARS[b].t) < 1e-6)) add += 900;
      for (const n of w.ns) keys.push([Math.round((w.t - W[0].t) * 700 + add), n.m, 62, 250, w.t, 1]);
    }
    E.recordRun(prog, 'shchedryk', from + '-' + to, { hands: 'B', mode: 'notes', src: 'free', stage: 'practice', tempo: 100, bpm: 84, errs: 0, missed: [], ms: keys.at(-1)[0] + 500, keys }, T0 - 3 * DAY + i * MIN, BARS, { song: SONG });
  };
  for (let i = 0; i < 6; i++) { run(8, 16, i * 3, []); run(12, 20, i * 3 + 1, [16]); run(16, 24, i * 3 + 2, [20]); }
  return prog;
}
const LOG = history().log;
const RECS = LOG.map((e) => E.flowRec(e, SONG));
const context = (o = {}) => E.guideContext(SONG, o.log || LOG, { now: o.now || T0, tz: TZ, guide: o.guide || {}, flow: { recs: RECS, saved: o.saved || {}, off: o.off || 0 } });

// a sitting with every block done at once
function sitting(o) {
  let guide = o.guide || {}, now = o.now || T0;
  const done = [], start = now;
  for (let i = 0; i < 60; i++) {
    const ctx = context({ ...o, guide, now });
    const b = E.guideNext(ctx, { minutes: o.minutes, type: o.type, start, now, done });
    if (!b) break;
    done.push({ ...b, end: 'done', ok: true, t: now, atMin: Math.round((now - start) / MIN) });
    guide = E.guideRecord(guide, b, { end: 'done', ok: true }, now, TZ);
    now += b.minutes * MIN;
  }
  return { done, guide, now };
}
const kinds = (s) => s.done.map((b) => b.kind);
const spots = (s) => s.done.filter((b) => b.kind === 'flow').map((b) => b.spot.id);

test('Flow sitting of 15 minutes: known part, two connections, listen and play, longer part, play freely', () => {
  const s = sitting({ type: 'flow', minutes: 15 });
  assert.deepEqual(kinds(s).slice(0, 5), ['flowknown', 'flow', 'flow', 'flowlisten', 'flowlong']);
  assert.equal(kinds(s).at(-1), 'flowplay');
  assert.deepEqual(spots(s).slice(0, 2).sort(), ['16>17', '20>21']);
  // no part comes back inside bars already played in one go, just to fill the time
  const parts = s.done.filter((b) => ['flowknown', 'flowlisten', 'flowlong'].includes(b.kind));
  parts.forEach((b, i) => { if (b.kind !== 'flowlong') assert.ok(!parts.slice(0, i).some((a) => a.from <= b.from && a.to >= b.to), `bars ${b.from + 1}-${b.to} again`); });
});

test('every length from 5 to 60 and no limit: ends, only Flow blocks, only known bars, no connection twice', () => {
  for (const minutes of [...E.GUIDE.lengths]) {
    const s = sitting({ type: 'flow', minutes }), ctx = context();
    assert.ok(s.done.length >= 2 && s.done.length < 60, `${minutes}: ${s.done.length} blocks`);
    assert.equal(new Set(spots(s)).size, spots(s).length, `${minutes}: a connection twice`);
    for (const b of s.done.filter((x) => x.kind !== 'break')) {
      assert.ok(E.FLOW_KINDS.includes(b.kind), b.kind);
      for (let i = b.from; i < b.to; i++) assert.ok(ctx.known(i), `${minutes}: bar ${i + 1} is not known (${b.kind})`);
    }
    const past = (s.now - T0) / MIN;
    if (minutes != null) assert.ok(past <= minutes + 0.1, `${minutes}: ${past}`);
  }
  assert.deepEqual(kinds(sitting({ type: 'flow', minutes: 5 })), ['flow', 'flowplay']);
  assert.deepEqual(kinds(sitting({ type: 'flow', minutes: 10 })), ['flowknown', 'flow', 'flow', 'flowplay']);
});

test('a second sitting of the day asks none of the same connections; the next day they are asked again', () => {
  const a = sitting({ type: 'flow', minutes: 15 }), b = sitting({ type: 'flow', minutes: 15, guide: a.guide, now: a.now + 60 * MIN });
  assert.equal(spots(b).filter((id) => spots(a).includes(id)).length, 0);
  const c = sitting({ type: 'flow', minutes: 15, guide: b.guide, now: T0 + DAY });
  assert.ok(spots(c).length > 0);
});

test('a connection flowed today in the trainer is not asked', () => {
  const day = new Date(T0).toISOString().slice(0, 10);
  const s = sitting({ type: 'flow', minutes: 15, saved: { 'shchedryk|B|16>17': { step: 3, t: T0, w: [1], ok: [day], ctx: [] } } });
  assert.ok(!spots(s).includes('16>17'));
});

test('nothing known: a Flow sitting is empty', () => {
  assert.equal(E.guideNext(E.guideContext(SONG, [], { now: T0, tz: TZ, flow: { recs: [] } }), { minutes: 15, type: 'flow', now: T0, start: T0, done: [] }), null);
});

test('Normal and Song: at most one connection per started 15 minutes, after the new block; Light none; Not now keeps it away', () => {
  for (const type of ['normal', 'song']) for (const minutes of E.GUIDE.lengths) {
    const s = sitting({ type, minutes }), n = spots(s).length;
    assert.ok(n <= (minutes == null ? 2 : Math.ceil(minutes / 15)), `${type} ${minutes}: ${n}`);
    const i = kinds(s).indexOf('flow'), j = kinds(s).indexOf('new');
    if (i >= 0 && j >= 0) assert.ok(j < i, `${type} ${minutes}: connection before new material: ${kinds(s)}`);
    assert.ok(!kinds(s).some((k) => k === 'rhythm' || k === 'tempo'));
  }
  assert.ok(spots(sitting({ type: 'normal', minutes: 60 })).length > 0, 'a long Normal sitting has one');
  assert.equal(spots(sitting({ type: 'light', minutes: 60 })).length, 0);
  assert.equal(spots(sitting({ type: 'normal', minutes: 60, off: T0 + 7 * DAY })).length, 0);
});

test('new bars per Normal sitting are the same with and without the connection', () => {
  for (const minutes of [10, 15, 20, 30, 45, 60]) {
    const bars = (s) => s.done.filter((b) => b.kind === 'new').reduce((a, b) => a + b.to - b.from, 0);
    assert.equal(bars(sitting({ type: 'normal', minutes })), bars(sitting({ type: 'normal', minutes, off: T0 + DAY })), String(minutes));
  }
});

test('a connection block: one good try passes, a bad one is played again, six bad ones end it', () => {
  const block = E.guideNext(context(), { minutes: 5, type: 'flow', now: T0, start: T0, done: [] });
  const [step] = E.blockSteps(block, SONG);
  assert.equal(step.mode, 'flow');
  assert.ok(step.win && step.spot.id === block.spot.id);
  assert.deepEqual(E.easierOffers(step), []);
  const bad = (n) => Array.from({ length: n }, () => ({ ok: false }));
  assert.equal(E.stepAfter(block, step, [{ ok: true }], { elapsedMin: 0 }).act, 'end');
  assert.equal(E.stepAfter(block, step, bad(1), { elapsedMin: 0 }).act, 'again');
  assert.deepEqual(E.stepAfter(block, step, bad(6), { elapsedMin: 0 }), { act: 'end', ok: false, why: 'enough' });
  assert.equal(E.stepAfter(block, step, bad(2), { elapsedMin: 30 }).ok, false);
});

test('a Flow block left unfinished is not carried over, and the summary shows what the pass showed', () => {
  const guide = E.guideRecord({}, { kind: 'flowknown', from: 8, to: 12, hands: 'B', mode: 'learn', minutes: 2 }, { end: 'choice' }, T0, TZ);
  const b = E.guideNext(context({ guide }), { minutes: 15, type: 'normal', now: T0 + MIN, start: T0 + MIN, done: [] });
  assert.ok(!b.unfinished);
  assert.equal(E.sitLine({ kind: 'flow', end: 'done', ok: false, note: 'Still a pause or a slip' }), 'Still a pause or a slip');
});
