// Keyboard without looking (0.24.0): Moves, Groups of four, Chords by feel. Order rules, judging, tempo, unlock, merge.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';

const seeded = (seed) => { let s = seed; return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }; };
const line = (step, n, rnd) => { const G = E.moveGen(step), out = []; for (let i = 0; i < n; i++) out.push(E.moveNext(G, rnd)); return out; };

test('moves: every note is a move of the step from the note before, inside the range, white keys only', () => {
  for (let step = 0; step < 4; step++) for (let seed = 1; seed < 40; seed++) {
    const s = E.MOVE_STEPS[step], q = line(step, 20, seeded(seed));
    assert.equal(q[0].from, null);
    for (let i = 1; i < q.length; i++) {
      assert.equal(q[i].from, q[i - 1].m, 'chain');
      assert.ok(s.sizes.includes(q[i].mv.s), 'size of the step');
      assert.equal(E.whiteIx(q[i].m) - E.whiteIx(q[i].from), q[i].mv.s * q[i].mv.d);
    }
    for (const x of q) { assert.ok(x.m >= s.lo && x.m <= s.hi, step + ' range ' + x.m); assert.ok([0, 2, 4, 5, 7, 9, 11].includes(x.m % 12)); }
  }
});

test('moves: from step 2 never A B A and never the same move three times; step 1 never A B A B', () => {
  for (let step = 0; step < 4; step++) for (let seed = 1; seed < 60; seed++) {
    const q = line(step, 30, seeded(seed)), m = q.map((x) => x.m);
    for (let i = 3; i < m.length; i++) assert.ok(!(m[i] === m[i - 2] && m[i - 1] === m[i - 3]), 'A B A B step ' + step + ': ' + m.join(' '));
    if (step === 0) continue;
    for (let i = 2; i < m.length; i++) assert.notEqual(m[i], m[i - 2], 'A B A step ' + step + ': ' + m.join(' '));
    for (let i = 3; i < q.length; i++) assert.ok(!(q[i].mv.s === q[i - 1].mv.s && q[i].mv.d === q[i - 1].mv.d && q[i].mv.s === q[i - 2].mv.s && q[i].mv.d === q[i - 2].mv.d), 'three times');
  }
});

test('moves: a round has every size and both directions about equally', () => {
  for (const step of [1, 2, 3]) for (let seed = 1; seed < 30; seed++) {
    const q = line(step, 20, seeded(seed)).slice(1), cnt = new Map();
    for (const x of q) cnt.set(x.mv.s * x.mv.d, (cnt.get(x.mv.s * x.mv.d) || 0) + 1);
    const want = E.MOVE_STEPS[step].sizes.length * 2;
    assert.ok(cnt.size >= want - (step >= 2 ? 1 : 0), `step ${step + 1}: ${cnt.size} of ${want} moves`);
    assert.ok(Math.max(...cnt.values()) <= Math.ceil(19 / want) + 3, `step ${step + 1}: one move ${Math.max(...cnt.values())} times`);
  }
});

test('moves: a missed move comes back at least two notes later, from wherever the hand is', () => {
  const G = E.moveGen(2), rnd = seeded(5);
  E.moveNext(G, rnd); const x = E.moveNext(G, rnd);
  E.moveMissed(G, x.mv);
  const a = E.moveNext(G, rnd), b = E.moveNext(G, rnd);
  assert.ok(!a.again, 'not right after');
  const later = [b, ...Array.from({ length: 6 }, () => E.moveNext(G, rnd))];
  assert.ok(later.some((y) => y.again && y.mv.s === x.mv.s && y.mv.d === x.mv.d), 'comes back');
});

test('groups: four notes, steps and thirds, never the same start twice; a missed group comes back after another one', () => {
  const G = E.moveGen(4), rnd = seeded(3), gs = [];
  for (let i = 0; i < 6; i++) gs.push(E.groupNext(G, rnd));
  for (const g of gs) { assert.equal(g.notes.length, 4); assert.equal(g.mvs[0], null); for (let k = 1; k < 4; k++) assert.ok([1, 2].includes(g.mvs[k].s)); }
  for (let i = 1; i < gs.length; i++) assert.notEqual(gs[i].notes.join(), gs[i - 1].notes.join());
  E.groupMissed(G, gs[5]);
  const n1 = E.groupNext(G, rnd), n2 = E.groupNext(G, rnd);
  assert.ok(!n1.again && n2.again && n2.notes.join() === gs[5].notes.join());
});

test('moves ladder: step 1 starts 20 below By feel step 1; tempo rule and unlock as By feel', () => {
  const data = { feel: { White: { open: 2, steps: { 0: { bpm: 70, n: 4, hist: [] } } } } };
  assert.equal(E.moveStep(E.moveLadder(data.feel), 0, data.feel).bpm, 50);
  assert.equal(E.moveStep(E.moveLadder({}), 0, {}).bpm, 30);
  const res = Array.from({ length: 20 }, () => ({ ok: true, ms: 400 }));
  const r = E.movesFinish(data, 0, 50, res);
  assert.equal(r.why, 'jump'); assert.ok(r.up > 60); assert.equal(r.unlock, 1);
  assert.equal(data.feel.Moves.open, 2);
  assert.equal(E.moveStep(data.feel.Moves, 1, data.feel).bpm, Math.min(60, Math.floor((r.up - 20) / 5) * 5));
  const bad = E.movesFinish(data, 0, r.up, Array.from({ length: 20 }, (_, i) => ({ ok: i > 5, ms: 900 })));
  assert.equal(bad.why, 'down');
  const e = E.movesEntry({ step: 4, bpm: 50, res: [{ ok: true, nms: [500, 600] }, { ok: false, nms: [], again: false }, { ok: true, nms: [400], again: true }], now: 1 });
  assert.deepEqual([e.key, e.n, e.ok, e.miss], ['moves:groups', 2, 1, 1]);
});

test('moves ladder survives backup and merge next to White and All', () => {
  const a = { White: { open: 3, steps: {} }, Moves: { open: 2, steps: { 0: { bpm: 60, n: 3, hist: [500] } } } };
  const b = { Moves: { open: 4, steps: { 0: { bpm: 70, n: 5, hist: [] }, 9: { bpm: 1 } } } };
  const m = E.mergeFeel(a, b);
  assert.equal(m.Moves.open, 4); assert.equal(m.Moves.steps[0].bpm, 70); assert.ok(!m.Moves.steps[9]); assert.equal(m.White.open, 3);
  assert.equal(E.cleanFeel({ Moves: { open: 9, steps: {} } }).Moves.open, 5);
});

const H = (ids, extra = {}) => ({ harmony: { ch: Object.fromEntries(ids.map((i) => [i, { now: 5 }])), pairs: {}, chains: {}, dirs: {}, build: { now: 1, res: [] }, ...extra } });

test('chords by feel: opens with three Practiced chords; only Practiced chords; step 4 waits for G7 Dm Em', () => {
  assert.equal(E.chfOpen(H(['C', 'G'])).open, false);
  assert.deepEqual(E.chfOpen(H(['C', 'G'])).need, ['F', 'Am']);
  assert.equal(E.chfOpen(H(['C', 'G', 'F'])).open, true);
  assert.deepEqual(E.chfChords(H(['C', 'G', 'F']), 0), ['C', 'F', 'G']);
  assert.equal(E.chfChords(H(['C', 'G', 'F', 'Am']), 3), null);
  assert.deepEqual(E.chfChords(H(['C', 'G', 'F', 'Am', 'Dm']), 3), ['C', 'F', 'G', 'Am', 'Dm']);
});

test('chords by feel: round never repeats a chord, never A B A B; four chords: all twelve changes', () => {
  for (let seed = 1; seed < 40; seed++) {
    const q = E.chfRound(H(['C', 'F', 'G', 'Am']), 0, seeded(seed)), ids = q.map((x) => x.id);
    for (let i = 1; i < ids.length; i++) assert.notEqual(ids[i], ids[i - 1]);
    for (let i = 3; i < ids.length; i++) assert.ok(!(ids[i] === ids[i - 2] && ids[i - 1] === ids[i - 3]), ids.join(' '));
    for (let i = 2; i < ids.length; i++) assert.notEqual(ids[i], ids[i - 2], 'four chords leave room for no A B A: ' + ids.join(' '));
    assert.equal(new Set(ids.slice(1).map((x, i) => ids[i] + '>' + x)).size, 12, ids.join(' '));
    assert.ok(q.every((x) => x.oct === 3 && x.hand === 'l' && x.keys[0] === x.root));
    const three = E.chfRound(H(['C', 'F', 'G']), 0, seeded(seed)).map((x) => x.id);
    assert.equal(new Set(three.slice(1).map((x, i) => three[i] + '>' + x)).size, 6, three.join(' '));
  }
  const two = E.chfRound(H(['C', 'F', 'G', 'Am']), 2, seeded(2));
  assert.ok(two.some((x) => x.oct === 2) && two.some((x) => x.oct === 3));
  assert.ok(E.chfRound(H(['C', 'F', 'G', 'Am']), 1, seeded(2)).every((x) => x.oct === 4 && x.hand === 'r'));
});

test('chords by feel: judging', () => {
  const t = E.chfTarget('C', 3, 'l');
  assert.deepEqual(t.keys, [48, 52, 55]);
  assert.equal(E.chfJudge(t, [55, 48, 52]).ok, true);
  assert.equal(E.chfJudge(t, [48, 52]).why, 'partial');
  assert.match(E.chfJudge(t, [48, 52]).text, /C3 and E3 down, G3 is missing/);
  assert.equal(E.chfJudge(t, [60, 64, 67]).why, 'octave');
  assert.match(E.chfJudge(t, [60, 64, 67]).text, /one octave higher · the root is C3/);
  assert.equal(E.chfJudge(t, [52, 55, 60]).why, 'bass');
  assert.equal(E.chfJudge(t, [48, 52, 55, 59]).why, 'extra');
  assert.match(E.chfJudge(t, [53, 57, 60]).text, /that is F · C is C3 E3 G3/);
});

test('chords by feel: start 20 below the Changes tempo, at least 40; tempo, unlock, log, merge', () => {
  const d = H(['C', 'F', 'G', 'Am'], { pairs: { 'C-G': { bpm: 75, p: 1 } } });
  assert.equal(E.chfStep(E.chfLadder(d), 0, d).bpm, 55);
  const d2 = H(['C', 'F', 'G', 'Am']);
  assert.equal(E.chfStep(E.chfLadder(d2), 0, d2).bpm, 40);
  const res = Array.from({ length: 13 }, (_, i) => ({ ok: true, ms: 1000, from: i ? 'C' : '', to: 'G' }));
  const r = E.chfFinish(d2, 0, 40, res);
  assert.equal(r.unlock, 1); assert.equal(d2.harmony.feel.open, 2); assert.ok(r.up > 40);
  // step 3 done: step 4 does not open without G7 / Dm / Em
  d2.harmony.feel.open = 3;
  assert.equal(E.chfFinish(d2, 2, 60, res).unlock, null);
  assert.equal(E.chfEntry({ step: 0, bpm: 40, res, now: 1 }).key, 'chfeel:0');
  const m = E.mergeHarmony({ ch: {}, feel: { open: 2, steps: { 0: { bpm: 50, n: 2, hist: [] } } } }, { ch: {}, feel: { open: 1, steps: { 0: { bpm: 60, n: 5, hist: [] } } } });
  assert.equal(m.feel.open, 2); assert.equal(m.feel.steps[0].bpm, 60);
  assert.ok(E.CHF.MIN <= 20, 'a slow learner can step back under 30 bpm');
});

test('chords by feel: a missed chord comes back later, never next to itself', () => {
  const q = E.chfRound(H(['C', 'F', 'G', 'Am']), 0, seeded(4));
  const r = E.chfRequeue(q, 2);
  assert.equal(r.length, q.length + 1);
  const p = r.findIndex((x, i) => i > 2 && x.again);
  assert.ok(p >= 5);
  assert.notEqual(r[p - 1].id, r[p].id); assert.notEqual(r[p + 1] && r[p + 1].id, r[p].id);
});

test('a lost round (more misses than right answers) steps back 10, a bad one 5', () => {
  const lost = { feel: {} }, bad = { feel: {} };
  const res = (ok, n) => Array.from({ length: n }, (_, i) => ({ ok: i < ok, ms: 900, mv: { s: 1, d: 1 } }));
  assert.equal(E.movesFinish(lost, 0, 50, res(5, 30)).up, 40);
  assert.equal(E.movesFinish(bad, 0, 50, res(20, 26)).up, 45);
  const low = { feel: { Moves: { open: 1, steps: { 0: { bpm: 25, n: 3, hist: [] } } } } };
  assert.equal(E.movesFinish(low, 0, 25, res(0, 30)).up, E.MOVE.MIN);
});
