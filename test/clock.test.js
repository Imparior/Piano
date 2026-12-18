// Stage W1-A: one musical clock (js/engine/clock.js). Metres, count-in, tempo map, loop wrap, no drift under a jittery timer.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';

const bar = (num, den, t = 0) => ({ t, len: (num * 4) / den, num, den });
const bars = (sig, n) => Array.from({ length: n }, (_, i) => ({ i, ...bar(sig[0], sig[1], (i * sig[0] * 4) / sig[1]) }));
const beatsOf = (list) => list.map((c) => c.b);

test('metres: beat unit and clicks per bar for every metre in use', () => {
  const want = { '2/4': [1, 2], '3/4': [1, 3], '4/4': [1, 4], '2/2': [2, 2], '3/8': [0.5, 3], '6/8': [1.5, 2], '9/8': [1.5, 3], '12/8': [1.5, 4], '5/8': [0.5, 5], '7/8': [0.5, 7] };
  for (const [sig, [unit, n]] of Object.entries(want)) {
    const [num, den] = sig.split('/').map(Number);
    const m = E.metreOf(bar(num, den));
    assert.equal(m.unit, unit, sig + ' unit');
    assert.equal(m.beats, n, sig + ' beats');
    const cl = E.barClicks(bar(num, den));
    assert.equal(cl.length, n, sig + ' clicks');
    assert.equal(cl[0].lvl, 0, sig + ' accent on 1');
    assert.ok(cl.slice(1).every((c) => c.lvl >= 1), sig + ' one accent only');
    // even spacing (3/8 clicked 0 and 1 quarter before 0.64.0)
    for (let i = 1; i < cl.length; i++) assert.ok(Math.abs(cl[i].b - cl[i - 1].b - unit) < 1e-9, sig + ' even');
  }
  // groups: 5/8 = 3+2, 7/8 = 2+2+3
  assert.deepEqual(E.barClicks(bar(5, 8)).map((c) => c.lvl), [0, 2, 2, 1, 2]);
  assert.deepEqual(E.barClicks(bar(7, 8)).map((c) => c.lvl), [0, 2, 1, 2, 1, 2, 2]);
  // the click list of a run keeps quarters in 3/4 and 4/4 as before
  assert.deepEqual(beatsOf(E.clickList(bars([3, 4], 2), 0, 6)), [0, 1, 2, 3, 4, 5]);
  assert.equal(E.clickUnit(bar(2, 2)), 2);
  assert.equal(E.clickUnit(bar(3, 8)), 0.5);
  assert.equal(E.clickUnit(bar(12, 8)), 1.5);
});

test('subdivisions: eighths, triplets, sixteenths; compound beats split in three', () => {
  const c = E.barClicks(bar(3, 4), 2);
  assert.deepEqual(c.map((x) => [x.b, x.lvl]), [[0, 0], [0.5, 3], [1, 2], [1.5, 3], [2, 2], [2.5, 3]]);
  assert.equal(E.barClicks(bar(4, 4), 3).length, 12);
  assert.equal(E.barClicks(bar(4, 4), 4).length, 16);
  assert.deepEqual(E.barClicks(bar(6, 8), 2).map((x) => x.b), [0, 0.5, 1, 1.5, 2, 2.5]);
  // a short bar (metre change in the middle) keeps its own length
  assert.deepEqual(E.barClicks({ t: 0, len: 2, num: 4, den: 4 }).map((x) => x.b), [0, 1]);
});

test('count-in: one bar, two below 70 a minute or under 3 clicks in the bar', () => {
  const ci = E.countIn(bar(3, 4), 60000 / 84);
  assert.equal(ci.bars, 1);
  assert.deepEqual(ci.clicks.map((c) => c.b), [-3, -2, -1]);
  assert.equal(ci.clicks[0].lvl, 0);
  assert.equal(E.countIn(bar(3, 4), 60000 / 60).bars, 2);
  assert.equal(E.countIn(bar(6, 8), 60000 / 120).bars, 2); // two dotted-quarter clicks a bar
  assert.equal(E.countIn(bar(2, 2), 60000 / 120).bars, 2);
  assert.equal(E.countIn(bar(4, 4), 60000 / 100).bars, 1);
  assert.deepEqual(E.countIn(bar(4, 4), 500).clicks.map((c) => c.b), [-4, -3, -2, -1]);
});

test('auto subdivision: eighths in Shchedryk-like bars, none from 100 bpm, triplets when the notes are triplets', () => {
  const sh = [0, 0.5, 1, 2, 3, 3.5, 4, 5].map((t) => ({ t }));
  assert.equal(E.autoSub(sh, bar(3, 4), 60000 / 76), 2);
  assert.equal(E.autoSub(sh, bar(3, 4), 60000 / 110), 1);
  assert.equal(E.autoSub([0, 1, 2, 3].map((t) => ({ t })), bar(4, 4), 750), 1);
  assert.equal(E.autoSub([0, 1 / 3, 2 / 3, 1, 4 / 3, 5 / 3].map((t) => ({ t })), bar(4, 4), 750), 3);
  assert.equal(E.autoSub([0, 0.25, 0.5, 0.75, 1, 1.25].map((t) => ({ t })), bar(4, 4), 750), 4);
  assert.equal(E.autoSub([0, 0.5, 1].map((t) => ({ t })), bar(6, 8), 750), 3);
});

test('tempo map: beats to time and back, change at a bar line, restart opens a segment', () => {
  const M = E.tempoMap(1000, 500);
  assert.equal(M.timeOf(4), 3000);
  assert.equal(M.beatOf(3000), 4);
  M.change(6, 400); // from bar line 6 on
  assert.equal(M.timeOf(6), 4000);
  assert.equal(M.timeOf(8), 4800);
  assert.equal(M.beatOf(4800), 8);
  assert.equal(M.timeOf(5), 3500); // before the change: old tempo
  M.restart(10, 9000, 400);
  assert.equal(M.timeOf(10), 9000);
  assert.equal(M.timeOf(11), 9400);
  assert.equal(M.segs.length, 3);
});

test('next bar line in a looped region', () => {
  assert.equal(E.nextBarLine([3, 3, 3], 0.2), 3);
  assert.equal(E.nextBarLine([3, 3, 3], 3), 3);
  assert.equal(E.nextBarLine([3, 3, 3], 8.5), 9);
  assert.equal(E.nextBarLine([3, 3, 3], 9.5, true), 12);
  assert.equal(E.nextBarLine([3, 3, 3], 9.5, false), Infinity);
});

// A region of bars run by the sequencer with a count-in; returns every event emitted with a timer that ticks every
// 25 ms ± jitter, sometimes 120 ms late (a slow frame), 200 ms look-ahead.
function run({ bs, from, to, mpb, loop = false, passes = 3, sub = 1, minutes = 0, seed = 7, jitter = 10, slow = 0.02, change = null }) {
  let r = seed;
  const rnd = () => ((r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const lens = bs.slice(from, to).map((b) => b.len);
  const total = lens.reduce((a, x) => a + x, 0);
  const at0 = 500;
  const map = E.tempoMap(at0, mpb);
  const ci = E.countIn(bs[from], mpb, { sub });
  const end = bs[from].t + total;
  const seq = E.createSeq({ map, region: { lens, loop, passes: minutes ? Infinity : passes }, gen: (pass) => (pass < 0 ? ci.clicks.map((c) => ({ ...c, kind: 'click' })) : E.grid(bs, from, end, sub).map((c) => ({ ...c, kind: 'click' }))) });
  // the map starts at the count-in: beat 0 is the first bar; count-in clicks are at negative beats
  map.restart(-ci.beats, at0, mpb);
  const out = [];
  let now = 0, changed = false;
  const stop = minutes ? minutes * 60000 : Infinity;
  while (now < stop && !seq.over()) {
    now += 25 + (rnd() - 0.5) * jitter + (rnd() < slow ? 120 : 0);
    if (change && !changed && now > change.at) { changed = true; const b = E.nextBarLine(lens, map.beatOf(now + 200), loop); map.change(b, change.mpb); }
    for (const e of seq.step(now, 200)) out.push({ ...e, heard: Math.max(e.at, now) });
  }
  return { out, map, seq, ci, total };
}

test('sequencer: 10 simulated minutes, jittery timer and slow frames: no click more than 1 ms off its beat, no drift', () => {
  const bs = bars([3, 4], 4);
  const mpb = 60000 / 76;
  const { out, seq, ci } = run({ bs, from: 0, to: 4, mpb, loop: true, minutes: 10, sub: 2 });
  assert.equal(seq.dropped, 0);
  let worst = 0;
  for (const e of out) worst = Math.max(worst, Math.abs(e.heard - (500 + (e.ub + ci.beats) * mpb)));
  assert.ok(worst <= 1, 'worst ' + worst);
  // every beat of 10 minutes, in order, none twice
  const ubs = out.map((e) => e.ub);
  for (let i = 1; i < ubs.length; i++) assert.ok(ubs[i] > ubs[i - 1]);
  const last = out[out.length - 1];
  assert.ok(Math.abs(last.at - (500 + (last.ub + ci.beats) * mpb)) < 1e-6, 'the last click is exactly on its beat after 10 minutes');
  assert.ok(out.length > 10 * 76 * 2 - 10);
});

test('sequencer: a loop wraps at its bar line with no gap and no double click', () => {
  const bs = bars([3, 4], 4);
  const mpb = 500;
  const { out, total } = run({ bs, from: 1, to: 3, mpb, loop: true, passes: 3 });
  const main = out.filter((e) => e.pass >= 0);
  assert.equal(main.length, 3 * 6);
  for (let i = 1; i < main.length; i++) assert.ok(Math.abs(main[i].at - main[i - 1].at - mpb) < 1e-6, 'even across the seam');
  assert.equal(main[6].ub, total); // pass 2 starts at the region length
  assert.equal(main[6].lvl, 0); // accented
});

test('sequencer: count-in then the first bar; a tempo change lands on a bar line', () => {
  const bs = bars([4, 4], 4);
  const { out, map } = run({ bs, from: 0, to: 4, mpb: 600, passes: 1, change: { at: 3000, mpb: 500 } });
  const cin = out.filter((e) => e.pass === -1);
  assert.equal(cin.length, 4);
  assert.equal(cin[0].lvl, 0);
  const main = out.filter((e) => e.pass === 0);
  assert.equal(main.length, 16);
  const seg = map.segs[map.segs.length - 1];
  assert.equal(seg[2], 500);
  assert.equal(seg[0] % 4, 0, 'the new tempo starts on a bar line');
  // before the change 600 apart, after it 500 apart, never inside a bar
  const gaps = main.slice(1).map((e, i) => Math.round(e.at - main[i].at));
  assert.ok(gaps.every((g) => g === 600 || g === 500));
  const k = gaps.indexOf(500);
  assert.equal(k % 4, 0); // the first gap at the new tempo starts on a bar line
});

test('sequencer: events far in the past are dropped, not played late; seek jumps ahead', () => {
  const map = E.tempoMap(0, 100);
  const seq = E.createSeq({ map, region: { lens: [4], loop: true, passes: 10 }, gen: () => [0, 1, 2, 3].map((b) => ({ b })) });
  const a = seq.step(1000, 200); // the timer stalled for a second: 10 beats are 30+ ms late
  assert.ok(a.every((e) => e.at >= 1000 - 30));
  assert.ok(seq.dropped >= 9);
  seq.seek(20);
  const b = seq.step(2000, 200);
  assert.equal(b[0].ub, 20);
});

test('clock link: median offset, one late read does not move it', () => {
  const L = E.clockLink(5);
  for (let i = 0; i < 5; i++) L.add(1000 + i * 1000 + 3, i * 1000);
  assert.equal(L.off(), 1003);
  L.add(9000 + 120, 5000); // a slow read
  assert.equal(L.off(), 1003);
  assert.equal(L.perf(2000), 3003);
  assert.equal(L.audio(3003), 2000);
});

test('calibration check and run latency', () => {
  const clicks = [0, 600, 1200, 1800, 2400, 3000, 3600, 4200];
  const taps = clicks.map((c, i) => c + 80 + (i % 2 ? 10 : -10));
  const r = E.calCheck(taps, clicks, 80);
  assert.equal(r.before, 80);
  assert.equal(r.after, 0);
  assert.equal(E.calCheck([1, 2], clicks, 0), null);
  assert.equal(E.runLatency({ ms: 90, pm: 40 }, 'phone', 20), 90);
  assert.equal(E.runLatency({ ms: 90, pm: 40 }, 'piano', 20), 40);
  assert.equal(E.runLatency(null, 'piano', 20), 0);
  assert.equal(E.runLatency(null, 'phone', 20), 20);
});
