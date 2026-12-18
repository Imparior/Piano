// Rhythm Trainer stage W2-D (0.66.0): the rhythm lane's geometry, the onsets to tap, the count labels and the Tap result
// words (js/rtview.js). Shchedryk is his arrangement (bars 9-12: motif over held left-hand thirds, 3/4).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';
import * as RV from '../js/rtview.js';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';

const S = SHCHEDRYK, bs = E.bars(S);

test('chips: six stages in the plan order, the dot never on the stage that is on', () => {
  assert.deepEqual(RV.RT_IDS, ['listen', 'see', 'tap', 'along', 'guided', 'alone']);
  const h = RV.rtChips('tap', 'tap');
  assert.equal((h.match(/class="rtc[ "]/g) || []).length, 6);
  assert.ok(!/sug/.test(h), 'no dot on the chip that is on');
  assert.ok(/class="rtc sug"[^>]*data-v="guided"/.test(RV.rtChips('tap', 'guided')));
});

test('lane rows: 4 bars in one row on the Fold, 2 a row on a phone; x grows with the beat and beatAt is its inverse', () => {
  const fold = RV.laneModel({ song: S, bs, from: 8, to: 12, hands: 'B', sub: 2, width: 800 });
  assert.equal(fold.per, 4); assert.equal(fold.rows, 1);
  const ph = RV.laneModel({ song: S, bs, from: 8, to: 12, hands: 'B', sub: 2, width: 392 });
  assert.equal(ph.per, 2); assert.equal(ph.rows, 2);
  for (const M of [fold, ph]) {
    let last = { x: -1, row: 0 };
    for (let b = bs[8].t; b < bs[12].t; b += 0.25) {
      const p = M.xy(b);
      assert.ok(p.row > last.row || p.x > last.x, 'monotone at beat ' + b);
      const back = M.beatAt(p.x + 0.01, M.laneTop(p.row) + 5);
      assert.ok(Math.abs(back - b) < 0.02, `beatAt(xy(${b})) = ${back}`);
      last = p;
    }
  }
});

test('note bars: 16 right-hand eighths and quarters, left-hand chords stacked in their lane, lengths as written', () => {
  const M = RV.laneModel({ song: S, bs, from: 8, to: 12, hands: 'B', sub: 2, width: 800 });
  const rh = M.segs.filter((g) => g.h === 'R'), lh = M.segs.filter((g) => g.h === 'L');
  assert.equal(rh.length, 16);
  assert.ok(lh.length >= 7);
  // a quarter is twice as wide as an eighth (minus the 2 px gap)
  const q = rh[0], e = rh[1];
  assert.ok(Math.abs((q.w + 2) / (e.w + 2) - 2) < 0.05, `quarter ${q.w}, eighth ${e.w}`);
  // two left-hand notes held together: same x, one above the other, inside the left lane (below the right one)
  const pair = lh.filter((g) => g.a === lh[0].a);
  assert.equal(pair.length, 2);
  assert.equal(pair[0].x, pair[1].x);
  assert.ok(pair[0].y < pair[1].y && pair[0].y > q.y);
  // the left hand's bar is held over the whole bar: as wide as the bar
  assert.ok(Math.abs(pair[0].w + 2 - M.bw) < 1.5, 'held a whole bar: ' + pair[0].w + ' of ' + M.bw);
});

test('a note held across a row break is cut in two pieces, the second marked as going on', () => {
  const song = E.makeSong({ id: 'x', title: 'x', bpm: 80, sig: [4, 4], rh: 'C4:4 | C4:2 D4:6 | E4:4 | F4:4' });
  const b2 = E.bars(song);
  const M = RV.laneModel({ song, bs: b2, from: 0, to: 4, hands: 'R', sub: 1, width: 392 });
  assert.equal(M.per, 2);
  const d = M.notes.findIndex((n) => n.m === E.midiOf('D4'));
  const parts = M.segs.filter((g) => g.i === d);
  assert.equal(parts.length, 2);
  assert.ok(parts[0].first && !parts[1].first);
  assert.ok(/lnb rh cont/.test(M.html));
});

test('count labels: 3/4 eighths "1 & 2 & 3 &", 4/4 sixteenths "1 e & a", 6/8 "1 & a 2 & a"', () => {
  const lab = (bar, sub) => E.barClicks(bar, sub).map(RV.countLabel).filter(Boolean).join(' ');
  assert.equal(lab({ t: 0, len: 3, num: 3, den: 4 }, 2), '1 & 2 & 3 &');
  assert.equal(lab({ t: 0, len: 4, num: 4, den: 4 }, 4), '1 e & a 2 e & a 3 e & a 4 e & a');
  assert.equal(lab({ t: 0, len: 3, num: 6, den: 8 }, 3), '1 & a 2 & a');
});

test('lane subdivision: the notes decide (eighths in Shchedryk) whatever the tempo; the metronome setting wins', () => {
  const ns = E.sliceNotes(S, 8, 12, 'B', bs);
  assert.equal(RV.laneSub(ns, bs[8], 'auto'), 2);
  assert.equal(RV.laneSub(ns, bs[8], 'off'), 1);
  assert.equal(RV.laneSub(ns, bs[8], 3), 3);
  const quarters = E.makeSong({ id: 'q', title: 'q', bpm: 80, sig: [4, 4], rh: 'C4:1 D4:1 E4:1 F4:1' });
  assert.equal(RV.laneSub(quarters.notes, E.bars(quarters)[0], 'auto'), 1);
});

test('onsets to tap: Beats = every click, Both = one per onset (a chord is one), Right / Left their own', () => {
  assert.equal(RV.tapTargets(S, bs, 8, 12, null, 'B', 'beats').length, 12);
  const both = RV.tapTargets(S, bs, 8, 12, null, 'B', 'both');
  assert.equal(both.length, 16);
  assert.equal(new Set(both).size, both.length);
  assert.equal(RV.tapTargets(S, bs, 8, 12, null, 'B', 'R').length, 16);
  const L = RV.tapTargets(S, bs, 8, 12, null, 'B', 'L');
  assert.ok(L.length >= 4 && L.every((t) => Math.abs(t - Math.round(t / 3) * 3) < 1e-6), 'left hand on beat 1 of each bar: ' + L.join(','));
  // a beat window: only its onsets
  const w = [bs[9].t + 1, bs[10].t];
  assert.ok(RV.tapTargets(S, bs, 9, 10, w, 'B', 'both').every((t) => t >= w[0] && t < w[1]));
  // 6/8 beats: two dotted-quarter clicks a bar
  const c = E.makeSong({ id: 'c', title: 'c', bpm: 60, sig: [6, 8], rh: 'C4:1.5 D4:1.5 | E4:3' });
  assert.equal(RV.tapTargets(c, E.bars(c), 0, 2, null, 'R', 'beats').length, 4);
});

test('Tap result: judged by rjudge with pitch ignored; a slip is one event; tendency against the click', () => {
  const targets = RV.tapTargets(S, bs, 8, 12, null, 'B', 'both'), bm = 500, b0 = bs[8].t;
  const at = (t) => (t - b0) * bm;
  const run = (shift) => {
    const j = E.judgeRun({ notes: targets.map((t) => ({ t, d: 0.25, m: 60, h: 'R' })), keys: targets.map((t, i) => (shift(i) == null ? null : { t: at(t) + shift(i), m: 40 + i })).filter(Boolean), beatMs: bm, fromBeat: b0, t0: 0, tap: true, clock: true, bars: bs });
    const ds = j.onsets.filter((o) => o.v !== 'miss' && o.v !== 'hitch').map((o) => o.d).sort((a, b) => a - b);
    j.dMed = ds[Math.floor(ds.length / 2)];
    return j;
  };
  const clean = run(() => 0);
  assert.equal(clean.numbers.rhy.on, 16);
  assert.ok(clean.passRhythm);
  assert.match(RV.tapResult(clean), /^16 of 16 on time\. On average right on the click\./);
  const slip = run((i) => (i >= 9 ? 300 : 0));
  assert.equal(slip.hitches.length, 1);
  assert.match(RV.tapResult(slip), /one slip/);
  const early = run(() => -40);
  assert.match(RV.tapResult(early), /40 ms early/);
  const miss = run((i) => (i === 3 || i === 7 ? null : 0));
  assert.match(RV.tapResult(miss), /2 not tapped/);
});

test('markSvg: early to the left of its onset line, late to the right, a missed onset a ring', () => {
  const M = RV.laneModel({ song: S, bs, from: 8, to: 12, hands: 'B', sub: 2, width: 800 });
  const t = bs[9].t + 1, x0 = M.xy(t).x;
  const xOf = (h) => +h.match(/class="lmd [a-z]+" cx="([-\d.]+)"/)[1];
  assert.ok(xOf(RV.markSvg(M, t, -100, 500, false)) < x0);
  assert.ok(xOf(RV.markSvg(M, t, 100, 500, false)) > x0);
  assert.match(RV.markSvg(M, t, 0, 500, false, { miss: true }), /class="lmx miss"/);
});
