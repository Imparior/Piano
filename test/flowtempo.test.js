// Guided Flow's adaptive tempo, tempo steps and strictness (0.84.0, stage F7). The player below is closed-loop, as the app
// is: at every bar line the gaps played so far are judged against the click that was heard, and the click of the next bar
// is set from them.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';
import { SHCHEDRYK as SONG } from '../js/songs/shchedryk.js';

const BARS = E.bars(SONG), START = 70;

// msq(bar, step) = his ms per quarter; line = extra ms before each new bar. -> { bpm: [click after each bar line], why, gaps }
function play({ from = 16, to = 24, start = START, msq, line = 0, jit = () => 0 }) {
  const notes = E.sliceNotes(SONG, from, to, 'R'), W = E.writtenOnsets(notes), b0 = BARS[from].t;
  const map = E.tempoMap(0, 60000 / start), keys = [], bpm = [], why = [];
  let t = 0, i = 0, had = 0;
  for (let bar = from; bar < to - 1; bar++) {
    const next = BARS[bar + 1].t;
    for (; i < W.length && W[i].t < next; i++) {
      const n = bar - from;
      if (i) t += (W[i].t - W[i - 1].t) * msq(n) + jit(i) + (W[i - 1].t < BARS[bar].t ? line : 0);
      for (const x of W[i].ns) keys.push({ t: Math.round(t), m: x.m, hold: 120 });
    }
    const beats = map.segs.map((s) => s[0]).filter((b) => b > 0), pts = [0, ...beats, next - b0 + 1].map((b) => [b0 + b, map.timeOf(b)]);
    const r = E.analyse({ notes, keys, bars: BARS, setBm: 60000 / start, cut: true, grid: { points: pts } });
    const now = 60000 / map.mpb(next - b0);
    const res = E.adaptTempo({ votes: E.tempoVotes(r.gaps, (g) => g.bar - from), had, bpm: now, start });
    had = res.had;
    if (res.why === 'follow') map.change(next - b0, 60000 / res.bpm);
    bpm.push(res.bpm); why.push(res.why);
  }
  return { bpm, why };
}
const at = (bpm) => () => 60000 / bpm;
const stepsOk = (bpm, start = START) => bpm.every((b, k) => Math.abs(b / (k ? bpm[k - 1] : start) - 1) <= 0.04 + 1e-9);

test('on the click: the tempo stays', () => {
  const r = play({ msq: at(START) });
  assert.deepEqual([...new Set(r.bpm)], [START]);
});

test('a 500 ms pause at every bar line never slows the click', () => {
  const r = play({ msq: at(START), line: 500 });
  assert.deepEqual([...new Set(r.bpm)], [START], r.why.join());
});

test('pauses at bar lines with slower playing between them: still held, the connection is the thing to work on', () => {
  const r = play({ msq: at(START * 0.85), line: 600 });
  assert.deepEqual([...new Set(r.bpm)], [START], r.why.join());
  assert.ok(r.why.includes('pauses'));
});

test('a gradual 10 % faster over 6 bars is followed, at most 4 % a bar', () => {
  const r = play({ from: 12, to: 24, msq: (n) => 60000 / (START * (1 + 0.1 * Math.min(1, n / 5))) });
  const end = r.bpm[r.bpm.length - 1];
  assert.ok(end >= START * 1.06 && end <= START * 1.11, r.bpm.map((x) => x.toFixed(1)).join());
  assert.ok(stepsOk(r.bpm));
});

test('slowing down gradually is followed too', () => {
  const r = play({ from: 12, to: 24, msq: (n) => 60000 / (START * (1 - 0.1 * Math.min(1, n / 5))) });
  const end = r.bpm[r.bpm.length - 1];
  assert.ok(end <= START * 0.94 && end >= START * 0.89, r.bpm.map((x) => x.toFixed(1)).join());
});

test('random jitter leaves the click alone', () => {
  let s = 7, moved = 0;
  const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647 - 0.5) * 2; // -1 .. 1, the same every time
  for (let k = 0; k < 20; k++) {
    const r = play({ from: 12, to: 24, msq: at(START), jit: () => rnd() * 60 }); // about 7 % of a quarter, either way
    assert.ok(r.bpm.every((b) => Math.abs(b / START - 1) <= 0.045), `run ${k}: ${r.bpm.map((x) => x.toFixed(1)).join()}`);
    if (r.bpm.some((b) => Math.abs(b - START) > 0.1)) moved++;
  }
  assert.ok(moved <= 4, moved + ' of 20 uneven runs moved the click');
});

test('limits: 4 % a bar, 20 % from the start tempo', () => {
  const fast = play({ from: 0, to: 24, msq: at(START * 1.5) }), slow = play({ from: 0, to: 24, msq: at(START * 0.77) }); // more than that and each note is a pause, which never slows it
  assert.ok(stepsOk(fast.bpm) && stepsOk(slow.bpm));
  assert.ok(Math.max(...fast.bpm) <= START * 1.2 + 1e-9 && Math.max(...fast.bpm) > START * 1.15, fast.bpm.map((x) => x.toFixed(1)).join());
  assert.ok(Math.min(...slow.bpm) >= START * 0.8 - 1e-9 && Math.min(...slow.bpm) < START * 0.85, slow.bpm.map((x) => x.toFixed(1)).join());
});

const votes = (list) => list.map(([bar, r, halt = false]) => ({ bar, msq: r == null ? null : r * (60000 / 80), halt }));
test('the rule itself: 6 votes, both of the last 2 bars on the same side, 4 % off, not uneven', () => {
  const ask = (list, had = 0) => E.adaptTempo({ votes: votes(list), had, bpm: 80, start: 80 });
  const two = (a, b) => [[0, a], [0, a], [0, a], [1, b], [1, b], [1, b]];
  assert.equal(ask(two(0.92, 0.92)).why, 'follow');
  assert.ok(Math.abs(ask(two(0.92, 0.92)).bpm - 80 * 1.04) < 1e-9, 'half of 8.7 %, capped at 4 %');
  assert.ok(Math.abs(ask(two(0.95, 0.95)).bpm - 80 * (1 + (1 / 0.95 - 1) / 2)) < 1e-9);
  assert.equal(ask(two(0.97, 0.97)).why, 'steady');
  assert.equal(ask(two(0.92, 0.92).slice(1)).why, 'few');
  assert.equal(ask(two(0.9, 1.02)).why, 'uneven');
  assert.equal(ask([...two(0.9, 0.9).slice(0, 5), [1, 0.9], [2, 1.0]]).why, 'unsure');
  assert.equal(ask(two(0.92, 0.92), 6).why, 'few', 'nothing new since the last bar line: he stopped');
  assert.equal(ask([...two(0.92, 0.92), [0, null, true], [1, null, true]]).why, 'pauses');
});

test('votes: a pause, a stop, an unmeasured gap and the gap after each do not vote', () => {
  const g = (kind, extra = {}) => ({ kind, dt: 500, db: 1, bar: 0, ...extra });
  const v = E.tempoVotes([g('gray'), g('ok'), g('ok'), g('pause'), g('ok'), g('late'), g('stop'), g('ok'), g('ok', { search: true }), g('early')], (x) => x.bar);
  assert.deepEqual(v.map((x) => x.msq != null), [false, false, true, false, false, true, false, false, false, true]);
  assert.equal(v.filter((x) => x.halt).length, 2);
});

test('tempo steps: faster after 3 clean even runs, slower after 2 broken ones, only as a suggestion', () => {
  const clean = { set: 60, rh: 0.95, no: 1, co: 1, cf: 2, halts: false, done: true };
  const broke = { ...clean, rh: 0.7, co: 0.6, halts: true };
  const ask = (rows, set = 60) => E.flowTempoOffer(rows, { set, written: 120 });
  assert.equal(ask([clean, clean]), null);
  assert.deepEqual(ask([clean, clean, clean]), { kind: 'up', to: 64 });
  assert.equal(ask([clean, clean, { ...clean, co: 0.95, halts: true }]), null);
  assert.equal(ask([clean, clean, { ...clean, done: false }]), null);
  assert.deepEqual(ask([broke, broke]), { kind: 'down', to: 55 });
  assert.deepEqual(ask([clean, broke, broke]), { kind: 'down', to: 55 });
  assert.equal(ask([broke, clean]), null);
  assert.equal(ask([clean, clean, clean], 64), null, 'runs at another tempo do not count');
  assert.equal(E.flowTempoOffer([clean, clean, clean].map((r) => ({ ...r, set: 120 })), { set: 120, written: 120 }), null, 'never past the song');
  assert.equal(ask([{ ...broke, cf: 0 }, broke]), null, 'too short to judge');
});

test('how strict: late and early move, pauses do not', () => {
  assert.equal(E.tolRules('normal'), null);
  const notes = E.sliceNotes(SONG, 16, 18, 'R'), W = E.writtenOnsets(notes);
  const keys = [];
  W.forEach((w, i) => { const t = (w.t - W[0].t) * 750 + (i === 3 ? 100 : 0) + (i >= 6 ? 400 : 0); for (const n of w.ns) keys.push({ t, m: n.m, hold: 120 }); });
  const run = (tol) => E.analyse({ notes, keys, bars: BARS, rules: E.tolRules(tol) }).gaps.map((g) => g.kind);
  const n = run('normal'), s = run('strict'), easy = run('easy'), count = (a, k) => a.filter((x) => x === k).length;
  assert.equal(count(s, 'pause'), count(n, 'pause'));
  assert.equal(count(easy, 'pause'), count(n, 'pause'));
  assert.equal(count(n, 'pause'), 1);
  assert.ok(count(s, 'ok') < count(n, 'ok'), JSON.stringify([n, s]));
  assert.ok(count(easy, 'ok') >= count(n, 'ok'));
});

test('the start tempo after a Guided try is that click again, not a bit under it', () => {
  const t = (c, bpm, set) => ({ song: SONG.id, hands: 'B', bpm: set || bpm, fl: { c, bpm, cf: 2 }, ...(set ? { clk: { set } } : {}) });
  const ask = (log) => E.guideTempo({ log, song: SONG.id, hands: 'B', written: 120 }).start;
  assert.equal(ask([t('guided', 71, 70)]), 70);
  assert.equal(ask([t('guided', 71, 70), t('guided', 70, 70), t('guided', 70, 70)]), 70);
  assert.equal(ask([t('guided', 70, 70), t('free', 80)]), E.guideTempo({ log: [t('free', 75)], song: SONG.id, hands: 'B', written: 120 }).start);
});
