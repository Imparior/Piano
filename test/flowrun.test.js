// One Free Flow pass (stage F3, js/engine/flowrun.js): the live place, how a pass ends, and the run row made of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';
import { bars, sliceNotes, steps } from '../js/engine/song.js';
import { createPass, FLOW_RUN } from '../js/engine/flowrun.js';
import { flowTag } from '../js/engine/flow.js';
import { flowOfRow } from '../js/engine/flowstats.js';
import { recordRun, logAbandoned, emptyProgress, rangeKey } from '../js/engine/songprogress.js';
import { readAttempt } from '../js/engine/attempts.js';

const BS = bars(SHCHEDRYK), REF = JSON.parse(fs.readFileSync(new URL('./fixtures/flow-reference.json', import.meta.url)));
const pass = (from = 16, to = 20, hands = 'B', bm = 750) => createPass({ notes: sliceNotes(SHCHEDRYK, from, to, hands), bars: BS, from, to, bm });
// written notes as keys: [{ t, m, up }]; o.skip / o.wrong / o.pause by beat
function script(from, to, hands, bm, o = {}) {
  const b0 = BS[from].t;
  let add = 0;
  return steps(sliceNotes(SHCHEDRYK, from, to, hands)).flatMap((s) => {
    if (o.pause && o.pause[s.t]) add += o.pause[s.t];
    if (o.skip && o.skip(s.t)) return [];
    const t = 1000 + (s.t - b0) * bm + add;
    return s.notes.map((n, k) => ({ t: t + k * 6, m: o.wrong && o.wrong(s.t, n, k) ? n.m + 1 : n.m, up: t + k * 6 + n.d * bm * 0.8 }));
  });
}
// plays the keys into the pass with a tick every 20 ms -> { end, at (ms), used (keys taken), place: [onset per key] }
function play(p, keys, tail = 25000) {
  const ev = keys.flatMap((k) => [{ t: k.t, on: 1, m: k.m }, ...(k.up == null ? [] : [{ t: k.up, on: 0, m: k.m }])]).sort((a, b) => a.t - b.t || a.on - b.on);
  let now = ev[0].t, held = 0, used = 0;
  const place = [];
  for (const e of ev) {
    for (; now < e.t; now += 20) { const x = p.tick(now, held); if (x) return { end: x, at: now, used, place }; }
    if (e.on) { const r = p.press(e.m, e.t); if (r.end) return { end: r.end, at: e.t, used, place }; used++; held++; place.push(r.at); } else { p.release(e.m, e.t); held--; }
  }
  for (const to = now + tail; now < to; now += 20) { const x = p.tick(now, held); if (x) return { end: x, at: now, used, place }; }
  return { end: null, used, place };
}
const errOf = (x) => x.rows.filter((k) => k[5] === 0).length + x.lo.reduce((a, l) => a + l[2], 0);

test('the reference try gives the numbers of the plan and ends by itself', () => {
  const p = pass();
  const g = play(p, REF.keys.map(([t, m, h]) => ({ t: t + 500, m, up: h == null ? null : t + 500 + h })));
  assert.equal(g.end, 'done');
  const x = p.result(), n = x.r.n;
  assert.equal(x.errs, 0);
  assert.deepEqual([x.from, x.to, x.rows.length], [16, 20, REF.keys.length]);
  assert.equal(Math.round(x.r.bpm), 85);
  assert.deepEqual([Math.round(n.notes * 100), Math.round(n.rhythm * 100), Math.round(n.cont * 100), n.lines, Math.round(n.sync * 100)], [100, 92, 81, [0, 3], 100]);
});

test('25 bpm and 160 bpm: every note is followed, nothing is a mistake', () => {
  for (const bpm of [25, 160]) {
    const p = pass(16, 20, 'B', 750), g = play(p, script(16, 20, 'B', 60000 / bpm));
    assert.equal(g.end, 'done', bpm + ' bpm');
    const x = p.result();
    assert.equal(x.errs, 0);
    assert.equal(x.r.n.pauses, 0);
    assert.equal(p.reach, p.W.length - 1);
  }
});

test('a wrong key, a missed note, an extra key: the pass goes on and each is counted once', () => {
  const b18 = BS[17].t, b19 = BS[18].t;
  const p = pass();
  const keys = script(16, 20, 'B', 750, { wrong: (t, n, k) => t === b18 && k === 0, skip: (t) => t === b19 + 1 });
  const at = keys.find((k) => k.t > 1000 + (b19 - BS[16].t + 2) * 750 - 20).t;
  keys.push({ t: at - 180, m: 90, up: at - 100 });
  assert.equal(play(p, keys).end, 'done');
  const x = p.result(), miss = steps(sliceNotes(SHCHEDRYK, 16, 20, 'B')).find((s) => s.t === b19 + 1).ids.length;
  assert.equal(x.errs, 1 + miss + 1);
  assert.equal(errOf(x), x.errs, 'the rows and `lo` add up to errs');
  assert.deepEqual(x.lo.map((l) => l[0]), [b19 + 1]);
});

// bars 21-24 differ from each other (17-20 do not: a bar left out there cannot be told from a wrong left hand)
test('going back a bar: what is played again counts, the first time does not', () => {
  const a = script(20, 22, 'B', 750), d = a[a.length - 1].t + 1500;
  const again = script(21, 24, 'B', 750).map((k) => ({ t: k.t - 1000 + d, m: k.m, up: k.up - 1000 + d }));
  a.find((k) => k.t >= 1000 + 4 * 750).m += 1; // a slip in bar 22 the first time
  const p = pass(20, 24);
  assert.equal(play(p, [...a, ...again]).end, 'done');
  const x = p.result();
  assert.equal(x.r.n.backs, 1);
  assert.equal(x.errs, 0);
  assert.ok(x.rows.some((k) => k[5] === 2) && !x.rows.some((k) => k[5] === 0));
});

test('a bar left out is missed; the place does not run away', () => {
  const b = BS[21], p = pass(20, 24), g = play(p, script(20, 24, 'B', 750, { skip: (t) => t >= b.t && t < b.t + b.len }));
  assert.equal(g.end, 'done');
  const x = p.result();
  assert.equal(x.errs, sliceNotes(SHCHEDRYK, 21, 22, 'B').length);
  assert.equal(errOf(x), x.errs);
  const q = pass(20, 24, 'R');
  assert.equal(play(q, script(20, 24, 'R', 750, { skip: (t) => t >= b.t && t < b.t + b.len })).end, 'done');
  assert.equal(q.result().errs, 5);
});

test('starting at a later bar: the row covers only the bars he played', () => {
  // bars 30-33 differ from each other at the start; the second bar is where he comes in
  let done = 0;
  for (let f = 0; f + 4 <= BS.length && done < 8; f++) {
    const p = pass(f, f + 4), g = play(p, script(f + 1, f + 4, 'B', 750));
    if (g.end !== 'done') continue;
    const x = p.result();
    if (x.from !== f + 1) continue; // the first bar looks the same: the start of the range wins
    done++;
    assert.equal(x.errs, 0);
    assert.deepEqual([x.to, x.steps], [f + 4, steps(sliceNotes(SHCHEDRYK, f + 1, f + 4, 'B')).length]);
  }
  assert.equal(done, 8);
});

test('the first notes again right after the last ones open the next pass, the key is not lost', () => {
  const a = script(16, 20, 'B', 750), len = (BS[20].t - BS[16].t) * 750;
  const p = pass(), g = play(p, [...a.map((k) => ({ ...k, up: k.up + 300 })), ...a.map((k) => ({ t: k.t + len, m: k.m, up: k.up + len }))]);
  assert.equal(g.end, 'again');
  assert.equal(g.used, a.length);
  assert.equal(p.result().errs, 0);
});

test('playing on past the end of the passage is no mistake of the passage', () => {
  const a = script(16, 21, 'B', 750), n = sliceNotes(SHCHEDRYK, 16, 20, 'B').length;
  const p = pass(), g = play(p, a.map((k) => ({ ...k, up: k.up + 400 })));
  assert.ok(['past', 'again', 'done'].includes(g.end), g.end);
  assert.equal(g.used, n);
  assert.equal(p.result().errs, 0);
});

test('the last notes wrong: two beats of silence end the pass; no key for 20 s = left', () => {
  const last = steps(sliceNotes(SHCHEDRYK, 16, 20, 'B')).pop().t;
  const p = pass(), g = play(p, script(16, 20, 'B', 750, { wrong: (t) => t === last }));
  assert.equal(g.end, 'done');
  assert.ok(p.result().errs > 0);
  const q = pass(), h = play(q, script(16, 18, 'B', 750));
  assert.equal(h.end, 'left');
  const x = q.result({ cut: true });
  assert.equal(x.errs, 0);
  assert.deepEqual([x.bar, x.step], [17, steps(sliceNotes(SHCHEDRYK, 16, 18, 'B')).length]);
  assert.ok(h.at - q.keys[q.keys.length - 1].t >= FLOW_RUN.idle);
});

test('brushed keys are no pass', () => {
  const p = pass();
  p.press(99, 1000); p.release(99, 1100);
  const x = p.result({ cut: true });
  assert.ok(!x || x.onsets < FLOW_RUN.minOnsets);
});

test('the stored row reads the same later, counts as a clean run, a broken off one does not count', () => {
  const p = pass();
  play(p, REF.keys.map(([t, m, h]) => ({ t: t + 500, m, up: h == null ? null : t + 500 + h })));
  const x = p.result(), prog = emptyProgress(), tag = flowTag(x.r, 'free');
  const res = { hands: 'B', mode: 'recall', keys: x.rows, lo: x.lo, errs: x.errs, ms: x.ms, tempo: 100, bpm: 84, ctx: 'on', stage: 'practice', names: 'hold', hints: [] };
  recordRun(prog, 'shchedryk', rangeKey(x.from, x.to), res, Date.UTC(2026, 11, 24), BS, { song: SHCHEDRYK, fl: tag });
  const e = prog.log[0];
  assert.deepEqual(e.fl, tag);
  assert.equal(e.fl.c, 'free');
  assert.deepEqual(flowTag(flowOfRow(e, SHCHEDRYK), 'free'), tag, 'computed again from the keys: the same');
  const A = readAttempt(e, { song: SHCHEDRYK });
  assert.ok(A.done && A.clean, 'a clean Learn attempt from memory');
  assert.equal(prog.songs.shchedryk.bars[17].B.c.clean, 1);
  logAbandoned(prog, 'shchedryk', rangeKey(16, 20), { ...res, end: 'left', bar: 17, step: 5, steps: 18, errs: 0 }, Date.UTC(2026, 11, 24, 1), BS, { song: SHCHEDRYK, fl: tag });
  assert.equal(prog.songs.shchedryk.bars[17].B.c.runs, 1);
});
