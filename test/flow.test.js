// Flow timing engine (stage F1): align.js (score following) and flow.js (timing analysis). The played tries here are built
// from the written Shchedryk with a seeded jitter; test/fixtures/flow-reference.json is one real try.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';
import { makeSong, bars, sliceNotes } from '../js/engine/song.js';
import { align, struck, writtenOnsets, createFollower } from '../js/engine/align.js';
import { analyse, flowTag, recommend } from '../js/engine/flow.js';

const BS = bars(SHCHEDRYK);
let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const noise = (ms) => ms * (rnd() + rnd() + rnd() - 1.5) * 1.15;

// A try at bpm. stac: share of the written length held; line: extra ms at every bar line; drift: share of speeding up over
// the range; lhLate: ms the left hand lags; mut(keys, beatMs) -> keys: what went wrong.
function play({ from = 16, to = 24, hands = 'B', bpm = 80, jit = 12, stac = 0.95, line = 0, drift = 0, lhLate = 0, mut, cut } = {}) {
  seed = 7;
  const notes = sliceNotes(SHCHEDRYK, from, to, hands), b0 = BS[from].t, bm = 60000 / bpm, at = new Map();
  let shift = 0, lastBar = from;
  for (const t of [...new Set(notes.map((n) => n.t))].sort((a, b) => a - b)) {
    const bar = BS.findIndex((b) => t < b.t + b.len - 1e-6);
    if (bar !== lastBar) { shift += line; lastBar = bar; }
    const x = t - b0;
    at.set(t, x * bm * (1 - (drift * x) / ((to - from) * 3)) + shift + noise(jit));
  }
  let keys = notes.map((n) => ({ t: Math.round(at.get(n.t) + (n.h === 'L' ? lhLate : 0) + noise(5)), m: n.m, hold: Math.round(n.d * bm * stac), n }));
  if (mut) keys = mut(keys, bm);
  return { notes, keys: keys.sort((a, b) => a.t - b.t), bars: BS, cut };
}
const run = (o) => analyse(play(o));
const kinds = (r) => r.gaps.reduce((a, g) => ((a[g.kind] = (a[g.kind] || 0) + 1), a), {});
const near = (x, v, d, what) => assert.ok(x != null && Math.abs(x - v) <= d, `${what || 'value'} ${x} is not ${v} ± ${d}`);
const clean = (r, bpm) => {
  near(r.bpm, bpm, Math.max(1, bpm * 0.015), 'tempo');
  assert.equal(r.n.notes, 1);
  assert.equal(r.n.rhythm, 1);
  assert.equal(r.n.cont, 1);
  assert.equal(r.n.pauses, 0);
  assert.equal(r.n.lines[0], r.n.lines[1]);
};

test('perfect playing scores full at any tempo, slow as well as fast', () => {
  for (const bpm of [25, 40, 60, 80, 120, 160]) {
    const r = run({ bpm });
    clean(r, bpm);
    assert.equal(r.conf, 'good');
    assert.equal(r.n.sync, 1);
  }
});

test('quarters and eighths are judged by their written length', () => {
  const r = run({ jit: 0 });
  const eighth = r.gaps.filter((g) => g.db === 0.5), quarter = r.gaps.filter((g) => g.db === 1);
  assert.ok(eighth.length && quarter.length);
  for (const g of eighth) near(g.exp, 375, 12, 'eighth');
  for (const g of quarter) near(g.exp, 750, 20, 'quarter');
});

test('hard rule: staccato in time is never a fault', () => {
  for (const stac of [0.1, 0.25, 0.5]) {
    const r = run({ stac });
    clean(r, 80);
    assert.ok(r.gaps.every((g) => g.kind === 'ok'));
  }
  assert.ok(run({ stac: 0.25 }).n.short > 0, 'the early releases are still reported');
});

test('keys held too long and legato do not change the rhythm, only the held count', () => {
  clean(run({ stac: 1 }), 80);
  const r = run({ stac: 1.3 });
  clean(r, 80);
  assert.ok(r.n.held > 0);
});

test('pauses at bar lines: found from 35 % of a beat and 200 ms, not below', () => {
  const small = run({ line: 200 });
  assert.equal(small.n.pauses, 0);
  assert.deepEqual(kinds(small), { ok: 27, late: 7 });
  for (const line of [300, 500]) {
    const r = run({ line });
    assert.equal(r.n.pauses, 7);
    assert.deepEqual(r.n.lines, [0, 7]);
    assert.equal(r.n.rhythm, 1, 'a pause is counted once, not against the rhythm too');
    assert.ok(r.n.cont < 0.95);
    near(r.bpm, 80, 1, 'pauses never slow the measured tempo');
    for (const g of r.gaps.filter((x) => x.kind === 'pause')) { assert.ok(g.line); near(g.ex, line, 40); }
  }
  const long = run({ line: 1500 });
  assert.equal(long.n.stops, 7);
});

test('the pause limit grows with the beat: very slow playing is not punished', () => {
  assert.equal(run({ bpm: 40, line: 500 }).n.pauses, 0);
  assert.equal(run({ bpm: 40, line: 900 }).n.pauses, 7);
});

test('gradual speeding up and slowing down are never mistakes', () => {
  for (const drift of [0.2, -0.2]) {
    const r = run({ drift });
    assert.equal(r.n.pauses, 0);
    assert.equal(r.n.rhythm, 1);
    assert.equal(Math.sign(r.n.drift), Math.sign(drift));
  }
});

test('hands: a late left hand is measured apart from the rhythm', () => {
  const near40 = run({ lhLate: 40 });
  assert.equal(near40.n.sync, 1);
  near(near40.n.syncMs, 40, 10);
  for (const lhLate of [110, 180]) {
    const r = run({ lhLate });
    assert.equal(r.n.sync, 0);
    near(r.n.syncMs, lhLate, 10);
    assert.equal(r.n.rhythm, 1);
    assert.equal(r.n.pauses, 0);
  }
  assert.equal(run({ from: 0, to: 8, hands: 'R' }).n.sync, null);
});

test('a chord rolled in three parts is one chord', () => {
  const notes = [0, 1, 2, 3].flatMap((t) => [48 + t, 60 + t, 64 + t].map((m, k) => ({ m, t, d: 1, h: k ? 'R' : 'L' })));
  const keys = notes.map((n, x) => ({ t: n.t * 750 + (x % 3) * 100, m: n.m, hold: 500 }));
  const r = analyse({ notes, keys });
  assert.equal(r.n.notes, 1);
  assert.equal(r.n.extra, 0);
  assert.equal(r.evs.length, 4);
  assert.ok(r.n.looseChords > 0);
});

test('jitter: small is in time, large is early or late, never a pause', () => {
  assert.equal(run({ jit: 40 }).n.rhythm, 1);
  const r = run({ jit: 80 });
  assert.equal(r.n.pauses, 0);
  assert.ok(r.n.rhythm < 1 && r.n.rhythm > 0.75);
});

test('wrong, missing, extra and repeated notes cost notes, not rhythm, and the place is not lost', () => {
  const cases = {
    wrong: (K) => K.map((k, i) => (i % 7 === 3 ? { ...k, m: k.m + 2 } : k)),
    missing: (K) => K.filter((_, i) => i % 6 !== 3),
    extra: (K) => K.concat(K.filter((_, i) => i % 9 === 4).map((k) => ({ ...k, t: k.t + 150, m: k.m + 1, hold: 60 }))),
    repeated: (K) => K.concat(K.filter((_, i) => i % 11 === 4).map((k) => ({ ...k, t: k.t + 170, hold: 80 }))),
  };
  for (const [name, mut] of Object.entries(cases)) {
    const r = run({ mut });
    assert.ok(r.n.notes > 0.8 && r.n.notes < 0.95, `${name} notes ${r.n.notes}`);
    assert.equal(r.n.pauses, 0, name);
    assert.equal(r.n.rhythm, 1, name);
    assert.equal(r.reach, Math.max(...play().notes.map((n) => n.t)), name);
  }
});

test('the marks and the missed list say which key and which note', () => {
  const p = play({ mut: (K) => K.map((k, i) => (i === 10 ? { ...k, m: k.m + 2 } : k)).filter((_, i) => i !== 20) });
  const r = analyse(p);
  assert.equal(r.marks.length, p.keys.length);
  assert.equal(r.marks.filter((m) => m.kind === 0).length, 1);
  assert.equal(r.missed.reduce((a, x) => a + x.ms.length, 0), 2);
  assert.equal(r.n.total - r.n.right, 2);
  assert.equal(r.n.extra, 0);
});

test('a missing note-off makes the release unknown and is never guessed', () => {
  const r = run({ mut: (K) => K.map((k, i) => (i % 5 ? k : { ...k, hold: null })) });
  clean(r, 80);
  assert.ok(r.gaps.some((g) => g.gap === null));
  assert.ok(run({ mut: (K) => K.map((k) => ({ ...k, hold: null })) }).gaps.every((g) => g.gap === null && !g.unmoved && !g.short));
});

test('a skipped bar is missed notes and a gray gap, not a pause', () => {
  const r = run({ mut: (K, bm) => K.filter((k) => k.n.t < BS[19].t || k.n.t >= BS[20].t).map((k) => (k.n.t >= BS[20].t ? { ...k, t: k.t - 3 * bm } : k)) });
  assert.ok(r.n.notes < 0.9);
  assert.equal(r.n.pauses, 0);
  assert.equal(kinds(r).gray, 1);
});

test('going back to play a bar again is followed and costs continuity once', () => {
  const r = run({
    mut: (K, bm) => {
      const cut = BS[20].t, wait = 3 * bm + 600;
      return K.filter((k) => k.n.t < cut)
        .concat(K.filter((k) => k.n.t >= BS[19].t && k.n.t < cut).map((k) => ({ ...k, t: k.t + wait })))
        .concat(K.filter((k) => k.n.t >= cut).map((k) => ({ ...k, t: k.t + wait })));
    },
  });
  assert.equal(r.n.backs, 1);
  assert.equal(r.n.notes, 1);
  assert.equal(r.n.pauses, 0);
  assert.ok(r.n.cont < 1 && r.n.cont > 0.85);
});

test('one 3 s stop, and a late note after which the tempo is kept', () => {
  const stop = run({ mut: (K) => K.map((k) => (k.n.t >= BS[20].t + 1 ? { ...k, t: k.t + 3000 } : k)) });
  assert.equal(stop.n.stops, 1);
  assert.equal(stop.n.pauses, 1);
  const moved = run({ mut: (K) => K.map((k) => (Math.abs(k.n.t - BS[20].t - 1) < 0.01 ? { ...k, t: k.t + 160 } : k)) });
  assert.deepEqual(kinds(moved), { ok: 33, late: 1 });
});

test('a broken off try counts only as far as it got; a try left without `cut` misses the rest', () => {
  const r = run({ cut: true, mut: (K) => K.slice(0, 28) });
  assert.ok(r.n.total < 40 && r.n.notes > 0.95);
  assert.equal(r.n.pauses, 0);
  assert.equal(r.conf, 'fair');
  assert.ok(run({ mut: (K) => K.slice(0, 28) }).n.notes < 0.5);
});

test('he may start at a later bar: what is before is not played, not missed', () => {
  const r = run({ mut: (K, bm) => K.filter((k) => k.n.t >= BS[18].t).map((k) => ({ ...k, t: k.t - 6 * bm })) });
  assert.equal(r.n.notes, 1);
  assert.equal(r.from, BS[18].t);
  assert.equal(r.gaps[0].from, BS[18].t);
  assert.equal(r.missed.length, 0);
  // but a first chord left out of a bar he did start is missed
  const late = run({ mut: (K) => K.filter((k) => k.n.t > BS[16].t) });
  assert.ok(late.n.notes < 1);
  assert.equal(late.from, BS[16].t);
});

test('a repeat further on does not pull the place away', () => {
  const song = makeSong({ id: 'rep', title: 'rep', bpm: 80, sig: [4, 4], rh: ['C4:1 D4:1 E4:1 F4:1', 'G4:1 A4:1 G4:2', 'C4:1 D4:1 E4:1 F4:1', 'G4:1 A4:1 G4:2'].join(' | ') });
  const notes = sliceNotes(song, 0, 4, 'R');
  const keys = notes.filter((n) => n.t < 4).map((n) => ({ t: n.t * 750, m: n.m, hold: 600 }));
  const r = analyse({ notes, keys, bars: bars(song), cut: true });
  assert.equal(r.from, 0);
  assert.equal(r.reach, 3);
});

test('written rests and ties are time, not pauses', () => {
  const song = makeSong({ id: 'rest', title: 'rest', bpm: 80, sig: [4, 4], rh: ['C4:1 r:1 D4:1 r:1', 'r:2 E4:2', 'F4:4', 'G4:1 A4:1 B4:1 C5:1'].join(' | '), lh: ['C3:8', 'F3:4', 'G3:4'].join(' | ') });
  const notes = sliceNotes(song, 0, 4, 'B');
  const r = analyse({ notes, keys: notes.map((n) => ({ t: n.t * 750, m: n.m, hold: n.d * 700 })), bars: bars(song) });
  clean(r, 80);
  const rh = sliceNotes(song, 0, 4, 'R');
  const one = analyse({ notes: rh, keys: rh.map((n) => ({ t: n.t * 750, m: n.m, hold: n.d * 700 })), bars: bars(song) });
  clean(one, 80);
  assert.ok(one.gaps.some((g) => g.rest === 1), 'the written rest is known');
  assert.ok(r.gaps.every((g) => !g.unmoved), 'a held bass under a moving right hand is not held too long');
});

test('the pedal: keys let go under it are not short, keys down under it are not held', () => {
  const p = play({ stac: 0.2 });
  const ped = [{ t: -100, down: true }];
  assert.equal(analyse({ ...p, ped }).n.short, 0);
  assert.ok(analyse(p).n.short > 0);
  assert.ok(analyse({ ...p, ped }).gaps.some((g) => g.pedal));
  assert.equal(analyse({ ...play({ stac: 1.6 }), ped }).n.held, 0);
});

test('a waiting run and a shown note are not judged as rhythm', () => {
  const p = play({ mut: (K, bm) => { const at = K.find((k) => k.n.t >= BS[18].t).t; return K.map((k) => (k.t >= at - 30 ? { ...k, t: k.t + 900 } : k)).concat([{ t: at + 100, m: 30, hold: 80 }]); } });
  const free = analyse(p);
  assert.equal(free.n.pauses, 1);
  assert.ok(free.gaps.find((g) => g.kind === 'stop').search);
  assert.equal(flowTag(free).h[0][2], 3);
  assert.equal(analyse({ ...p, wait: true }).n.pauses, 0);
  const at = free.gaps.find((g) => g.kind === 'stop').at;
  assert.equal(analyse({ ...p, eye: [[at - 600, at - 300]] }).n.pauses, 0);
});

test('with a click: the click says how long, a constant lag is no fault, one hitch is one fault', () => {
  const grid = { points: [[BS[16].t, 0], [BS[24].t, 24 * 750]] };
  const on = analyse({ ...play(), grid });
  clean(on, 80);
  near(on.n.beatOff, 0, 15);
  const lag = analyse({ ...play({ mut: (K) => K.map((k) => ({ ...k, t: k.t + 120 })) }), grid });
  clean(lag, 80);
  near(lag.n.beatOff, 120, 15);
  near(analyse({ ...play({ mut: (K) => K.map((k) => ({ ...k, t: k.t + 120 })) }), grid: { ...grid, lat: 120 } }).n.beatOff, 0, 15);
  const hitch = analyse({ ...play({ mut: (K, bm) => K.map((k) => (k.n.t >= BS[20].t ? { ...k, t: k.t + bm } : k)) }), grid });
  assert.equal(hitch.n.pauses, 1);
  // a slower player against the click is late on every note; without it he is even
  assert.ok(analyse({ ...play({ bpm: 60 }), grid }).n.rhythm < 0.8);
  clean(run({ bpm: 60 }), 60);
});

test('too little to judge: notes are reported, rhythm is not', () => {
  const song = makeSong({ id: 'short', title: 'short', bpm: 80, sig: [4, 4], rh: 'C4:2 D4:2' });
  const notes = sliceNotes(song, 0, 1, 'R');
  const r = analyse({ notes, keys: notes.map((n) => ({ t: n.t * 750, m: n.m, hold: 500 })), bars: bars(song) });
  assert.equal(r.n.notes, 1);
  assert.equal(r.n.rhythm, null);
  assert.equal(r.n.cont, null);
  assert.equal(r.conf, 'low');
  const none = analyse({ notes, keys: [], bars: bars(song) });
  assert.equal(none.bpm, null);
  assert.equal(none.n.notes, 0);
  assert.equal(recommend(none), null);
  assert.equal(analyse({ notes: [], keys: [], bars: bars(song) }).n.notes, null);
});

test('the real try: bars 17-20 from memory, in time inside the bars, a pause at every bar line', () => {
  const f = JSON.parse(fs.readFileSync(new URL('./fixtures/flow-reference.json', import.meta.url)));
  const notes = sliceNotes(SHCHEDRYK, f.from, f.to, f.hands);
  const r = analyse({ notes, keys: f.keys.map(([t, m, hold]) => ({ t, m, hold })), bars: BS });
  assert.equal(r.bpm, 85.2);
  assert.equal(r.n.notes, 1);
  assert.equal(Math.round(r.n.rhythm * 100), 92);
  assert.equal(Math.round(r.n.cont * 100), 81);
  assert.deepEqual(r.n.lines, [0, 3]);
  assert.equal(r.n.sync, 1);
  assert.equal(r.n.syncMs, 3);
  assert.deepEqual(r.gaps.map((g) => g.dt), [859, 329, 338, 1228, 812, 324, 352, 1334, 676, 318, 385, 1238, 714, 318, 366]);
  const lines = r.gaps.filter((g) => g.line);
  assert.deepEqual(lines.map((g) => [g.fromBar + 1, g.bar + 1, g.kind, Math.round(g.ex), g.gap]), [[17, 18, 'pause', 524, 461], [18, 19, 'pause', 658, 598], [19, 20, 'pause', 562, 531]]);
  assert.deepEqual(r.gaps.filter((g) => !g.line && g.kind !== 'ok').map((g) => [g.bar + 1, g.kind, Math.round(g.ex)]), [[17, 'late', 183], [18, 'late', 136]]);
  const tag = flowTag(r);
  assert.deepEqual([tag.v, tag.c, tag.bpm, tag.no, tag.rh, tag.co, tag.sy, tag.sm, tag.cf, tag.ln], [1, 'free', 85.2, 1, 0.92, 0.81, 1, 3, 1, [0, 3]]);
  assert.deepEqual(tag.h.map((x) => [x[1], x[2]]), [[658, 1], [562, 1], [524, 1]]);
  assert.deepEqual(recommend(r), { k: 'pause', from: 17, to: 18, line: true, beat: tag.h[0][0], extra: 658 });
  assert.equal(recommend(r, { habitual: new Set([tag.h[2][0]]) }).extra, 524);
});

test('one recommendation: notes first, then pauses, rhythm, hands, and the next step', () => {
  assert.equal(recommend(run({ mut: (K) => K.filter((_, i) => i % 6 !== 3), line: 500 })).k, 'notes');
  assert.equal(recommend(run({ line: 500, lhLate: 180 })).k, 'pause');
  const line = Array.from({ length: 19 }, (_, t) => ({ m: 60 + (t % 5), t, d: 1, h: 'R' }));
  let ms = 0;
  const uneven = line.map((n, x) => ({ t: (ms += x ? [750, 890, 610][(x - 1) % 3] : 0), m: n.m, hold: 500 }));
  assert.equal(recommend(analyse({ notes: line, keys: uneven })).k, 'rhythm');
  assert.equal(recommend(run({ lhLate: 180 })).k, 'hands');
  assert.equal(recommend(run()).k, 'longer');
  assert.equal(recommend(run(), { goodRuns: 3 }).k, 'tempo');
});

test('the live follower stays with the whole-run alignment', () => {
  const tries = [
    play(), play({ bpm: 40, line: 900 }), play({ lhLate: 110 }), play({ jit: 80 }),
    play({ mut: (K) => K.map((k, i) => (i % 7 === 3 ? { ...k, m: k.m + 2 } : k)) }),
    play({ mut: (K) => K.filter((_, i) => i % 6 !== 3) }),
    play({ mut: (K, bm) => K.filter((k) => k.n.t >= BS[18].t).map((k) => ({ ...k, t: k.t - 6 * bm })) }),
    play({ from: 0, to: 69 }),
  ];
  let same = 0, close = 0, all = 0;
  for (const p of tries) {
    const r = analyse(p), W = writtenOnsets(p.notes), F = createFollower(p.notes, { bm: 700, bars: BS });
    const want = new Map();
    for (const e of r.evs) for (const k of e.ks) want.set(k, e.i);
    for (const k of p.keys) {
      const got = F.press(k.m, k.t);
      assert.ok(got.i >= 0 && got.i < W.length);
      if (!want.has(k)) continue;
      all++;
      if (got.i === want.get(k)) same++;
      if (Math.abs(got.i - want.get(k)) <= 1) close++;
    }
  }
  assert.ok(same / all >= 0.97, `same place ${same}/${all}`);
  assert.ok(close / all >= 0.98, `within one ${close}/${all}`);
});

test('the follower finds a start at bar 18, sees the end, and keeps his tempo', () => {
  const p = play({ from: 16, to: 24, mut: (K) => K.filter((k) => k.n.t >= BS[18].t) });
  const F = createFollower(p.notes, { bars: BS });
  const W = writtenOnsets(p.notes);
  let at;
  p.keys.forEach((k, x) => {
    at = F.press(k.m, k.t);
    if (x > 4) assert.ok(Math.abs(at.t - k.n.t) <= 1.01, `key ${x} at ${at.t}, written ${k.n.t}`);
  });
  assert.equal(at.done, true);
  assert.equal(at.i, W.length - 1);
  near(at.beat, 750, 40);
});

test('struck groups and alignment on their own', () => {
  const W = writtenOnsets([{ m: 60, t: 0 }, { m: 48, t: 0 }, { m: 62, t: 1 }]);
  const K = struck([{ t: 0, m: 60 }, { t: 30, m: 48 }, { t: 700, m: 62 }], 700);
  assert.equal(K.length, 2);
  assert.deepEqual(align(W, K, 700), [[0, 0], [1, 1]]);
  assert.deepEqual(align(W, [], 700), []);
});
