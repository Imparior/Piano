import test from 'node:test';
import assert from 'node:assert/strict';
import { patterns, barStates, nextStep, candidates, struggling, failedInRow, freshLearn, rangeStreak, rhythmLadder, pieceCheck, PIECE_RULES } from '../js/engine/piece.js';
import { makeSong, bars, sliceNotes, steps } from '../js/engine/song.js';
import { recordRun, logAbandoned, emptyProgress, upgradeProgress, rangeKey, LEARN_SINCE, MAX_RUNS } from '../js/engine/songprogress.js';
import { SHCHEDRYK } from './shchedryk-v1.js';
import { LESSON_SONGS } from '../js/songs/lessonsongs.js';
import { withPattern } from '../js/engine/accomp.js';

// Synthetic progress (no real data), stored the way the app stores it: every run goes through songprogress
// recordRun / logAbandoned with raw keys, so piece.js is tested on what is really written (per-bar summaries, range
// counters, the log). `bad` = bars with a mistake in this run.
const DAY = 86400000;
const empty = () => emptyProgress();
const MODE = { n: 'notes', c: 'recall', r: 'rhythm', p: 'perf' };
function play(prog, song, step, { bad = [], t = 0, pass, hint = false, ab = false, tempo = 100 } = {}) {
  const bs = bars(song), sts = steps(sliceNotes(song, step.from, step.to, step.hands, bs));
  const barOf = (beat) => { const i = bs.findIndex((b) => beat < b.t + b.len - 1e-6); return i < 0 ? bs.length - 1 : i; };
  const mode = MODE[step.mode], timed = mode === 'rhythm' || mode === 'perf';
  const keys = [], hit = new Set();
  let ms = 0;
  for (const s of sts) {
    const b = barOf(s.t);
    if (!timed && bad.includes(b) && !hit.has(b)) { hit.add(b); keys.push([ms, s.ids[0] + 1, 70, 100, s.t, 0]); ms += 300; }
    for (const m of s.ids) keys.push([ms, m, 70, 200, s.t, 1]);
    ms += 400;
  }
  const issues = timed ? bad.map((b) => ({ bar: b, m: 60, h: 'R', what: 'late', ms: 200 })) : [];
  const res = { hands: step.hands, mode, hide: false, metro: false, loop: false, tempo, bpm: 60, keys, errs: timed ? issues.length : hit.size, ms, missed: [],
    ...(timed ? { rhythm: issues, dev: [], extra: 0, pass: pass !== undefined ? pass : !issues.length } : {}), ...(hint ? { hint: 1 } : {}) };
  if (ab) logAbandoned(prog, song.id, rangeKey(step.from, step.to), { ...res, bar: bad.length ? bad[0] : step.from, step: 1, steps: sts.length }, t, bs);
  else recordRun(prog, song.id, rangeKey(step.from, step.to), res, t, bs);
}

const pick = (s) => s && { mode: s.mode, from: s.from, to: s.to, hands: s.hands, kind: s.kind };
// Plays the step nextStep gives, clean, until `stop(step)` is true (the step is not played). Returns the steps played.
function walk(prog, song, stop, { t = 0, max = 400 } = {}) {
  const seen = [];
  for (let k = 0; k < max; k++) {
    const s = nextStep(song, prog, t);
    if (!s || stop(s)) return { seen, t, step: s };
    // the session generator spreads a step into its part record ({ part: 'piece', ...step }): a step field called
    // `part` would replace it (the first name of `chunk` did, and the session lost its piece block)
    assert.ok(!('part' in s) && !(s.alt && 'part' in s.alt), 'a step field called part: ' + JSON.stringify(s));
    seen.push(s);
    play(prog, song, s, { t: ++t, pass: s.mode === 'p' ? true : undefined, tempo: s.tempo || 100 });
  }
  throw new Error('walk did not stop');
}

// ---------- patterns ----------
test('Shchedryk: 7 right-hand patterns, the first motif in 15 bars; the held bass needs no drill', () => {
  const r = patterns(SHCHEDRYK, 'R');
  assert.equal(r.classes.length, 7);
  assert.equal(r.classes[0].bars.length, 15);
  assert.deepEqual(r.classes[0].bars.slice(0, 4), [0, 1, 2, 3]);
  assert.equal(r.bar[12], 1); // motif up
  assert.equal(r.classes[1].bars.length, 4);
  assert.equal(r.classes[r.bar[23]].onsets, 1); // final held G4
  const l = patterns(SHCHEDRYK, 'L');
  assert.ok(l.classes.every((c) => c.onsets === 1));
});

test('patterns ignore fingering, keep pitch, rhythm and hand apart; empty bars are -1', () => {
  const s = makeSong({ id: 'x', title: 'x', sig: [3, 4], rh: 'C4:1:1 D4:1:2 E4:1:3 | C4:1:2 D4:1:3 E4:1:4 | D4:1 E4:1 F4:1 | C4:2 D4:1 | r:3', lh: 'C3:3 | C3:3 | C3:3 | C3:3 | C3:3' });
  const r = patterns(s, 'R');
  assert.deepEqual(r.bar, [0, 0, 1, 2, -1]);
  const b = patterns(s, 'B');
  assert.deepEqual(b.bar.slice(0, 2), [0, 0]);
  assert.notEqual(b.bar[4], -1); // the bass still plays in bar 5
});

// ---------- the path from zero ----------
test('a new piece starts with its first new pattern, hands together when the bass only holds a note', () => {
  const st = nextStep(SHCHEDRYK, empty(), 0);
  assert.deepEqual(pick(st), { mode: 'n', from: 0, to: 1, hands: 'B', kind: 'pattern' });
  assert.match(st.why, /repeats in 15 bars/);
});

test('rule 3: pattern, the phrase in Learn, Recall two bars first, then the phrase; rule 5: the next phrase opens', () => {
  const p = empty();
  let t = 0;
  const step = () => nextStep(SHCHEDRYK, p, t);
  play(p, SHCHEDRYK, step(), { t: ++t });
  play(p, SHCHEDRYK, step(), { t: ++t });
  assert.deepEqual(pick(step()), { mode: 'n', from: 0, to: 4, hands: 'B', kind: 'learn' });
  assert.match(step().why, /Two clean tries and it goes to memory/);
  play(p, SHCHEDRYK, step(), { t: ++t });
  assert.match(step().why, /One clean try and it goes to memory/);
  play(p, SHCHEDRYK, step(), { t: ++t });
  // from memory it starts with two bars (Viktor, 2026-12-11)
  assert.deepEqual(pick(step()), { mode: 'c', from: 0, to: 2, hands: 'B', kind: 'recall' });
  assert.equal(step().chunk, true);
  assert.match(step().why, /two bars at a time: bars 1-2\. One clean try, then the whole phrase/);
  play(p, SHCHEDRYK, step(), { t: ++t });
  // bars 3-4 are the same motif over the same bass: no second pair, the whole phrase
  assert.deepEqual(pick(step()), { mode: 'c', from: 0, to: 4, hands: 'B', kind: 'recall' });
  assert.match(step().why, /Two clean tries in a row open the next phrase/);
  play(p, SHCHEDRYK, step(), { t: ++t });
  assert.match(step().why, /One clean try opens the next phrase/);
  play(p, SHCHEDRYK, step(), { t: ++t });
  // phrase 2 has no new busy pattern (motif known, bass holds): straight to Learn
  assert.deepEqual(pick(step()), { mode: 'n', from: 4, to: 8, hands: 'B', kind: 'learn' });
  // no tempo gate: Rhythm of phrase 1 is offered next to it, not before it
  assert.equal(step().alt.mode, 'r');
  assert.equal(step().alt.from, 0);
});

test('Recall in pairs: every pair with a bar not yet clean from memory, a failed pair again, then the phrase once', () => {
  const p = empty();
  let { t } = walk(p, SHCHEDRYK, (s) => s.phrase === 1 && s.mode === 'c');
  // Walking bass: the bass moves in bars 6, 7, 8, so both pairs are asked
  let st = nextStep(SHCHEDRYK, p, t);
  assert.deepEqual([st.from, st.to, st.chunk], [4, 6, true]);
  assert.match(st.why, /bars 5-6\. One clean try, then bars 7-8/);
  play(p, SHCHEDRYK, st, { t: ++t, bad: [5] });
  assert.deepEqual([nextStep(SHCHEDRYK, p, t).from, nextStep(SHCHEDRYK, p, t).to], [4, 6]); // not clean: the same pair
  play(p, SHCHEDRYK, st, { t: ++t });
  st = nextStep(SHCHEDRYK, p, t);
  assert.deepEqual([st.from, st.to, st.chunk], [6, 8, true]);
  assert.match(st.why, /then the whole phrase/);
  play(p, SHCHEDRYK, st, { t: ++t });
  st = nextStep(SHCHEDRYK, p, t);
  assert.deepEqual([st.from, st.to, st.chunk], [4, 8, undefined]);
  // every bar was clean once from memory in its pair: one clean run of the whole phrase is the second in a row
  assert.match(st.why, /bars 5-8 in one go\. One clean try opens the next phrase/);
  play(p, SHCHEDRYK, st, { t: ++t, bad: [6] });
  // a slip in the phrase run: that bar needs two clean runs in a row again
  assert.match(nextStep(SHCHEDRYK, p, t).why, /bars 5-8 in one go\. Two clean tries in a row open the next phrase/);
  play(p, SHCHEDRYK, st, { t: ++t });
  assert.match(nextStep(SHCHEDRYK, p, t).why, /One clean try opens the next phrase/);
  play(p, SHCHEDRYK, st, { t: ++t });
  assert.equal(nextStep(SHCHEDRYK, p, t).kind, 'joint');
});

test('Recall in pairs: a phrase of three bars takes its last two bars as the second pair; two bars need no pair', () => {
  const saints = withPattern(LESSON_SONGS.find((s) => s.id === 'saints'), 'bass'); // Line 4 = bars 13-15
  const p = empty();
  let { t, step } = walk(p, saints, (s) => s.phrase === 3 && s.mode === 'c');
  assert.deepEqual([step.from, step.to, step.chunk], [12, 14, true]);
  play(p, saints, step, { t: ++t });
  step = nextStep(saints, p, t);
  assert.deepEqual([step.from, step.to, step.chunk], [13, 15, true]);
  play(p, saints, step, { t: ++t });
  assert.deepEqual(pick(nextStep(saints, p, t)), { mode: 'c', from: 12, to: 15, hands: 'B', kind: 'recall' });
  const two = makeSong({ id: 'two', title: 'two', sig: [3, 4], rh: 'C4:1 D4:1 E4:1 | F4:1 E4:1 D4:1', phrases: [{ name: 'All', from: 0, to: 2 }] });
  const q = empty();
  const w = walk(q, two, (s) => s.mode === 'c');
  assert.deepEqual([w.step.from, w.step.to, w.step.chunk], [0, 2, undefined]);
});

test('rule 3: bars drilled one by one are still played once as a phrase in Learn before Recall (Bells)', () => {
  const p = empty();
  const { seen, step } = walk(p, SHCHEDRYK, (s) => s.phrase === 4 && s.mode === 'c');
  const bells = seen.filter((s) => s.phrase === 4);
  assert.deepEqual(bells.filter((s) => s.kind === 'pattern').map((s) => s.from), [16, 16, 17, 17, 18, 18, 19, 19]);
  const learn = bells.filter((s) => s.kind === 'learn');
  assert.equal(learn.length, 1); // every bar is clean twice already: once in one piece
  assert.match(learn[0].why, /bars 17-20\. One clean try and it goes to memory/);
  assert.deepEqual([step.from, step.to], [16, 18]);
});

test('rule 7: two ready phrases: the joint, then both together, from memory', () => {
  const p = empty();
  let { t, step } = walk(p, SHCHEDRYK, (s) => s.kind === 'joint');
  assert.deepEqual(pick(step), { mode: 'c', from: 3, to: 5, hands: 'B', kind: 'joint' });
  play(p, SHCHEDRYK, step, { t: ++t });
  play(p, SHCHEDRYK, step, { t: ++t });
  assert.deepEqual(pick(nextStep(SHCHEDRYK, p, t)), { mode: 'c', from: 0, to: 8, hands: 'B', kind: 'pair' });
});

test('rule 7: a joint that passed twice stays passed when a later, longer run has a slip', () => {
  const p = empty();
  let { t, step } = walk(p, SHCHEDRYK, (s) => s.kind === 'pair');
  // the pair with a slip in bar 1, then in bar 7: the path stays on the pair (no walk back to the joint)
  play(p, SHCHEDRYK, step, { t: ++t, bad: [0] });
  assert.equal(nextStep(SHCHEDRYK, p, t).kind, 'pair');
  play(p, SHCHEDRYK, step, { t: ++t, bad: [6] });
  assert.equal(nextStep(SHCHEDRYK, p, t).kind, 'pair');
  play(p, SHCHEDRYK, step, { t: ++t });
  play(p, SHCHEDRYK, step, { t: ++t });
  assert.deepEqual(pick(nextStep(SHCHEDRYK, p, t)), { mode: 'n', from: 8, to: 12, hands: 'B', kind: 'learn' });
});

test('Shchedryk from the first motif to learned, playing every step clean (scenario)', () => {
  const p = empty();
  let t = 1000;
  const seen = [];
  for (let k = 0; k < 300; k++) {
    let s = nextStep(SHCHEDRYK, p, t);
    for (let d = 0; d < 10 && !s && !pieceCheck(SHCHEDRYK, p, t).learned; d++) { t += DAY; s = nextStep(SHCHEDRYK, p, t); } // wait for the next check day
    if (!s) break;
    seen.push(s.kind + ':' + s.from + '-' + s.to);
    play(p, SHCHEDRYK, s, { t: ++t, pass: s.mode === 'p' ? true : undefined, tempo: s.tempo || 100 });
  }
  assert.equal(nextStep(SHCHEDRYK, p, t), null);
  const kinds = new Set(seen.map((x) => x.split(':')[0]));
  for (const k of ['pattern', 'learn', 'recall', 'joint', 'pair', 'section', 'piece', 'check']) assert.ok(kinds.has(k), k);
  // patterns drilled: motif, motif up, four bells bars = 6 (the final held G4 is not a drill)
  assert.equal(new Set(seen.filter((x) => x.startsWith('pattern'))).size, 6);
  // rule 5, no tempo gate: Performance of a section does not hold the next phrase back; sections come once every
  // phrase is ready, then the whole piece
  assert.ok(seen.indexOf('section:0-12') > seen.lastIndexOf('pair:16-24'));
  assert.ok(seen.indexOf('section:0-12') < seen.indexOf('section:12-24') && seen.indexOf('section:12-24') < seen.indexOf('piece:0-24'));
  assert.ok(pieceCheck(SHCHEDRYK, p, t).learned);
  // perfect play: Learn 23 runs, from memory 38, Performance 6 and the two day checks; Rhythm climbs 60 to 100 % per
  // phrase on its own ladder
  assert.equal(seen.filter((x) => !x.startsWith('rhythm')).length, 69);
  assert.equal(seen.filter((x) => x.startsWith('rhythm')).length, 60);
});

// ---------- loops and hands (rules 4 and 6) ----------
function readyPhrase1() {
  const p = empty();
  const { t } = walk(p, SHCHEDRYK, (s) => s.phrase === 1);
  return { p, t };
}

test('rule 6: errors in one bar in 2 of the last 3 runs give a loop from the bar before; two clean end it', () => {
  const p = empty();
  let t = 0;
  play(p, SHCHEDRYK, nextStep(SHCHEDRYK, p, t), { t: ++t });
  play(p, SHCHEDRYK, nextStep(SHCHEDRYK, p, t), { t: ++t });
  const learn = nextStep(SHCHEDRYK, p, t);
  play(p, SHCHEDRYK, learn, { t: ++t, bad: [2] });
  assert.equal(nextStep(SHCHEDRYK, p, t).kind, 'learn'); // one error is not a loop yet
  play(p, SHCHEDRYK, learn, { t: ++t, bad: [2] });
  const loop = nextStep(SHCHEDRYK, p, t);
  assert.deepEqual(pick(loop), { mode: 'n', from: 1, to: 3, hands: 'B', kind: 'loop' });
  assert.equal(loop.bar, 2);
  assert.match(loop.why, /bar 3.*entering from bar 2/i);
  play(p, SHCHEDRYK, loop, { t: ++t, bad: [2] });
  assert.equal(nextStep(SHCHEDRYK, p, t).hands, 'B'); // the loop failed once together
  play(p, SHCHEDRYK, loop, { t: ++t, bad: [2] });
  // the loop together failed twice: right hand alone (rule 4), the hand with more notes
  const alone = nextStep(SHCHEDRYK, p, t);
  assert.equal(alone.hands, 'R');
  assert.equal(alone.kind, 'loop');
  play(p, SHCHEDRYK, alone, { t: ++t });
  play(p, SHCHEDRYK, alone, { t: ++t });
  const back = nextStep(SHCHEDRYK, p, t);
  assert.deepEqual(pick(back), { mode: 'n', from: 1, to: 3, hands: 'B', kind: 'loop' });
  assert.equal(back.slow, true);
  play(p, SHCHEDRYK, back, { t: ++t });
  play(p, SHCHEDRYK, back, { t: ++t });
  // back to the phrase: every bar has two clean Learn runs now (per-bar progress), but the phrase was never clean
  // in one piece: once more, then Recall
  const again = nextStep(SHCHEDRYK, p, t);
  assert.equal(again.kind, 'learn');
  assert.match(again.why, /One clean try and it goes to memory/);
  play(p, SHCHEDRYK, again, { t: ++t });
  assert.equal(nextStep(SHCHEDRYK, p, t).kind, 'recall');
});

test('rule 6: a loop of two neighbouring bars; bar 1 has no bar before', () => {
  const p = empty();
  let t = 0;
  play(p, SHCHEDRYK, nextStep(SHCHEDRYK, p, t), { t: ++t });
  play(p, SHCHEDRYK, nextStep(SHCHEDRYK, p, t), { t: ++t });
  const learn = nextStep(SHCHEDRYK, p, t);
  play(p, SHCHEDRYK, learn, { t: ++t, bad: [0, 1] });
  play(p, SHCHEDRYK, learn, { t: ++t, bad: [0, 1] });
  assert.deepEqual(pick(nextStep(SHCHEDRYK, p, t)), { mode: 'n', from: 0, to: 2, hands: 'B', kind: 'loop' });
});

test('rule 6: three misses in a row from memory step back to Learn for that bar, and Learn gives Recall back', () => {
  const { p, t: t0 } = readyPhrase1();
  let { t } = walk(p, SHCHEDRYK, (s) => s.mode === 'c' && s.from === 6, { t: t0 });
  // the pair of bars 7-8 fails at bar 7 twice, the loop once more: three misses in a row
  const pair = nextStep(SHCHEDRYK, p, t);
  assert.deepEqual([pair.from, pair.to, pair.chunk], [6, 8, true]);
  play(p, SHCHEDRYK, pair, { t: ++t, bad: [6] });
  play(p, SHCHEDRYK, pair, { t: ++t, bad: [6] });
  const loop = nextStep(SHCHEDRYK, p, t);
  assert.deepEqual(pick(loop), { mode: 'c', from: 5, to: 7, hands: 'B', kind: 'loop' });
  play(p, SHCHEDRYK, loop, { t: ++t, bad: [6] });
  const back = nextStep(SHCHEDRYK, p, t);
  assert.deepEqual(pick(back), { mode: 'n', from: 5, to: 7, hands: 'B', kind: 'loop' });
  assert.match(back.why, /failed 3 times in a row from memory: back to Learn/);
  // a clean Learn run ends the fallback (0.22.3: it never ended): the loop from memory again, with three new tries
  play(p, SHCHEDRYK, back, { t: ++t });
  const again = nextStep(SHCHEDRYK, p, t);
  assert.deepEqual(pick(again), { mode: 'c', from: 5, to: 7, hands: 'B', kind: 'loop' });
  assert.match(again.why, /clean in Learn again: now from memory/);
  play(p, SHCHEDRYK, again, { t: ++t, bad: [6] });
  assert.equal(nextStep(SHCHEDRYK, p, t).mode, 'c'); // one miss after Learn is not three
  play(p, SHCHEDRYK, again, { t: ++t });
  play(p, SHCHEDRYK, again, { t: ++t });
  // two clean in a row: the loop is over, bars 7-8 were both clean from memory once, so the whole phrase
  assert.deepEqual(pick(nextStep(SHCHEDRYK, p, t)), { mode: 'c', from: 4, to: 8, hands: 'B', kind: 'recall' });
});

test('rule 6: a learner who never gets a bar from memory alternates Learn and Recall, no step repeats without end', () => {
  const { p, t: t0 } = readyPhrase1();
  let t = t0, run = 0, prev = '';
  const modes = [];
  for (let k = 0; k < 60; k++) {
    const s = nextStep(SHCHEDRYK, p, t);
    const key = [s.mode, s.from, s.to, s.hands].join();
    run = key === prev ? run + 1 : 1; prev = key;
    assert.ok(run <= 3, 'the same step ' + run + ' times in a row: ' + key);
    modes.push(s.mode + s.hands);
    play(p, SHCHEDRYK, s, { t: ++t, bad: s.mode === 'c' && s.from <= 6 && s.to > 6 ? [6] : [] });
  }
  // together failed twice, so the right hand alone: three misses from memory, one run in Learn, three new tries
  // (0.22.3 and the first version of this rule kept one step for good: Learn, then the right hand from memory)
  assert.ok('cRcRcRnR'.repeat(3).includes(modes.slice(-8).join('')), modes.slice(-8).join(' '));
});

test('rule 4: both hands busy in a bar: each hand alone first, then together', () => {
  const s = makeSong({ id: 'busy', title: 'busy', sig: [3, 4], rh: 'E4:1 F4:1 G4:1 | E4:3', lh: 'C3:1 G3:1 C3:1 | C3:3' });
  const p = empty();
  let st = nextStep(s, p, 0);
  assert.deepEqual(pick(st), { mode: 'n', from: 0, to: 1, hands: 'R', kind: 'pattern' });
  assert.match(st.why, /both hands are busy/);
  play(p, s, st, { t: 1 }); play(p, s, st, { t: 2 });
  st = nextStep(s, p, 2);
  assert.deepEqual(pick(st), { mode: 'n', from: 0, to: 1, hands: 'L', kind: 'pattern' });
  play(p, s, st, { t: 3 }); play(p, s, st, { t: 4 });
  assert.deepEqual(pick(nextStep(s, p, 4)), { mode: 'n', from: 0, to: 2, hands: 'B', kind: 'learn' });
});

test('rule 4: from memory a busy bar is looped hands together first; apart only after it failed twice together', () => {
  const s = makeSong({ id: 'busy2', title: 'busy2', sig: [3, 4], rh: 'E4:1 F4:1 G4:1 | E4:1 D4:1 C4:1 | G4:1 F4:1 E4:1 | D4:1 E4:1 C4:1',
    lh: 'C3:1 G3:1 C3:1 | G3:1 C3:1 G3:1 | C3:1 E3:1 G3:1 | G3:1 E3:1 C3:1', phrases: [{ name: 'All', from: 0, to: 4 }] });
  const p = empty();
  let { t, step } = walk(p, s, (x) => x.mode === 'c' && x.from === 2);
  assert.deepEqual([step.from, step.to, step.chunk], [2, 4, true]);
  play(p, s, step, { t: ++t, bad: [2] });
  play(p, s, step, { t: ++t, bad: [2] });
  // both hands are busy in bar 3, but they were learned: the loop from memory is together
  const loop = nextStep(s, p, t);
  assert.deepEqual(pick(loop), { mode: 'c', from: 1, to: 3, hands: 'B', kind: 'loop' });
  play(p, s, loop, { t: ++t, bad: [2] });
  const back = nextStep(s, p, t); // three misses in a row: Learn, together (each hand alone is clean there)
  assert.deepEqual(pick(back), { mode: 'n', from: 1, to: 3, hands: 'B', kind: 'loop' });
  play(p, s, back, { t: ++t });
  const again = nextStep(s, p, t);
  assert.deepEqual(pick(again), { mode: 'c', from: 1, to: 3, hands: 'B', kind: 'loop' });
  play(p, s, again, { t: ++t, bad: [2] });
  // this loop failed twice in a row together: one hand from memory, the other, then together again, slower
  const one = nextStep(s, p, t);
  assert.deepEqual(pick(one), { mode: 'c', from: 1, to: 3, hands: 'R', kind: 'loop' });
  assert.match(one.why, /Right hand alone first: together failed twice/);
  play(p, s, one, { t: ++t }); play(p, s, one, { t: ++t });
  const other = nextStep(s, p, t);
  assert.equal(other.hands, 'L');
  play(p, s, other, { t: ++t }); play(p, s, other, { t: ++t });
  const both = nextStep(s, p, t);
  assert.deepEqual([both.mode, both.hands, both.slow], ['c', 'B', true]);
  play(p, s, both, { t: ++t }); play(p, s, both, { t: ++t });
  assert.equal(nextStep(s, p, t).kind, 'recall'); // two clean in a row: the loop is over
});

test('rule 6: a hand drilled alone from memory that misses three times goes to Learn with that hand, then back', () => {
  const s = makeSong({ id: 'busy3', title: 'busy3', sig: [3, 4], rh: 'E4:1 F4:1 G4:1 | E4:1 D4:1 C4:1 | G4:1 F4:1 E4:1 | D4:1 E4:1 C4:1',
    lh: 'C3:1 G3:1 C3:1 | G3:1 C3:1 G3:1 | C3:1 E3:1 G3:1 | G3:1 E3:1 C3:1', phrases: [{ name: 'All', from: 0, to: 4 }] });
  const p = empty();
  let { t, step } = walk(p, s, (x) => x.mode === 'c' && x.from === 2);
  for (let k = 0; k < 2; k++) play(p, s, step, { t: ++t, bad: [2] });
  play(p, s, nextStep(s, p, t), { t: ++t, bad: [2] }); // the loop together: third miss
  play(p, s, nextStep(s, p, t), { t: ++t }); // Learn
  play(p, s, nextStep(s, p, t), { t: ++t, bad: [2] }); // from memory together: failed twice in this loop
  const one = nextStep(s, p, t);
  assert.deepEqual([one.mode, one.hands], ['c', 'R']);
  for (let k = 0; k < 3; k++) { assert.deepEqual([nextStep(s, p, t).mode, nextStep(s, p, t).hands], ['c', 'R']); play(p, s, one, { t: ++t, bad: [2] }); }
  const back = nextStep(s, p, t);
  assert.deepEqual(pick(back), { mode: 'n', from: 1, to: 3, hands: 'R', kind: 'loop' });
  assert.match(back.why, /failed 3 times in a row from memory, right hand alone: back to Learn for it, entering from bar 2\. One clean try there/);
  play(p, s, back, { t: ++t, bad: [2] });
  assert.equal(nextStep(s, p, t).mode, 'n'); // a Learn run with a mistake does not give Recall back
  play(p, s, back, { t: ++t });
  const again = nextStep(s, p, t);
  assert.deepEqual([again.mode, again.hands], ['c', 'R']);
  assert.match(again.why, /clean in Learn again: now from memory/);
});

test('one-hand song: steps use that hand', () => {
  const s = makeSong({ id: 'one', title: 'one', sig: [3, 4], rh: 'C4:1 D4:1 E4:1 | F4:3' });
  assert.equal(nextStep(s, empty(), 0).hands, 'R');
});

test('a two-hand piece with bars where one hand rests: runs with both hands count for those bars', () => {
  // bar 2: the left hand rests; bar 3: the right hand rests (every imported MIDI piece has such bars)
  const s = makeSong({ id: 'rests', title: 'rests', sig: [3, 4], rh: 'E4:1 F4:1 G4:1 | E4:1 D4:1 C4:1 | r:3 | C4:3', lh: 'C3:3 | r:3 | C3:1 E3:1 G3:1 | C3:3', phrases: [{ name: 'All', from: 0, to: 4 }] });
  const p = empty();
  const { seen, step } = walk(p, s, (x) => x.kind === 'piece' || x.kind === 'rhythm', { max: 60 });
  assert.ok(step, 'the path reaches the end of the phrase work');
  // the phrase in Learn takes two clean runs, not forever (0.22.3: bars 2 and 3 never became learned)
  assert.ok(seen.filter((x) => x.kind === 'learn').length <= 2);
  assert.ok(seen.some((x) => x.mode === 'c' && x.from === 0 && x.to === 4));
  const st = barStates(s, p);
  assert.deepEqual(st.map((x) => x.state), ['recalled', 'recalled', 'recalled', 'recalled']);
  // a loop on a one-hand bar is played with the piece's hands when the bar before has both
  const q = empty();
  let w = walk(q, s, (x) => x.kind === 'learn');
  play(q, s, w.step, { t: ++w.t, bad: [1] });
  play(q, s, w.step, { t: ++w.t, bad: [1] });
  assert.deepEqual(pick(nextStep(s, q, w.t)), { mode: 'n', from: 0, to: 2, hands: 'B', kind: 'loop' });
  // in a one-hand bar a run of that hand alone and a run of the piece's hands are the same task: one history
  const r = empty();
  const whole = { mode: 'n', from: 0, to: 4, hands: 'B' }, bar2 = { mode: 'n', from: 1, to: 2, hands: 'R' };
  play(r, s, whole, { t: 1 }); play(r, s, whole, { t: 2 });
  assert.equal(barStates(s, r)[1].open, true);
  play(r, s, bar2, { t: 3, bad: [1] }); // one slip with the right hand alone after two clean runs: still open
  assert.equal(barStates(s, r)[1].open, true);
  play(r, s, bar2, { t: 4, bad: [1] }); // two in three: the bar struggles, whichever hands were used
  assert.equal(barStates(s, r)[1].open, false);
  assert.equal(nextStep(s, r, 4).kind, 'loop');
});

// ---------- runs of the old Notes screen ----------
test('Learn runs made before the Learn mode do not open Recall; they stay on the strip and keep patterns known', () => {
  const p = empty();
  delete p.up;
  p.ret = { shchedryk: { to: 'shchedryk-v1', t: 0, songs: 0, runs: 0 } }; // pass 1 alone: the fixture is not data to retire
  let t = LEARN_SINCE - 2 * DAY;
  // the old Notes screen: the motif and phrase 1, many clean runs, also from memory tries forced by the app later
  for (let k = 0; k < 3; k++) play(p, SHCHEDRYK, { mode: 'n', from: 0, to: 1, hands: 'B' }, { t: (t += 1000) });
  for (let k = 0; k < 6; k++) play(p, SHCHEDRYK, { mode: 'n', from: 0, to: 4, hands: 'B' }, { t: (t += 1000) });
  t = LEARN_SINCE + 2 * 3600000;
  play(p, SHCHEDRYK, { mode: 'c', from: 0, to: 4, hands: 'B' }, { t: (t += 1000), bad: [1] });
  play(p, SHCHEDRYK, { mode: 'c', from: 0, to: 4, hands: 'B' }, { t: (t += 1000), bad: [1, 2] });
  const before = JSON.parse(JSON.stringify(p.songs.shchedryk));
  upgradeProgress(p, () => bars(SHCHEDRYK));
  assert.equal(p.up, 3); // 0.63.0: pass 3 (old Nuvole Bianche) as well
  // additive: the counters are what they were, the bar summaries only got the mark
  const n0 = p.songs.shchedryk.bars[0].B.n;
  assert.deepEqual({ ...n0, lg: undefined }, { ...before.bars[0].B.n, lg: undefined });
  assert.equal(n0.lg, 9);
  assert.equal(p.songs.shchedryk.bars[3].B.n.lg, 6);
  assert.equal(p.log.filter((e) => e.lg).length, 9);
  assert.equal(freshLearn(n0), null);
  // the strip still shows the notes as known, the pattern is not drilled again
  assert.equal(barStates(SHCHEDRYK, p)[1].learn, true);
  assert.equal(barStates(SHCHEDRYK, p)[1].open, false);
  let st = nextStep(SHCHEDRYK, p, t);
  assert.deepEqual(pick(st), { mode: 'n', from: 0, to: 4, hands: 'B', kind: 'learn' });
  assert.match(st.why, /Two clean tries and it goes to memory\. Tries from before the Learn mode do not count for this/);
  assert.equal(rangeStreak(p, 'shchedryk', 0, 4, 'n', 'B'), 0); // the Learn chip of the range starts at 0 of 2
  play(p, SHCHEDRYK, st, { t: (t += 1000) });
  assert.deepEqual(freshLearn(p.songs.shchedryk.bars[0].B.n).rec, '1');
  assert.equal(nextStep(SHCHEDRYK, p, t).kind, 'learn');
  play(p, SHCHEDRYK, st, { t: (t += 1000) });
  // Recall opens now; bar 2 failed twice from memory that evening: its two bars come first
  st = nextStep(SHCHEDRYK, p, t);
  assert.equal(st.mode, 'c');
  assert.ok(st.to - st.from <= 2);
  // a second upgrade pass changes nothing
  const snap = JSON.stringify(p);
  upgradeProgress(p, () => bars(SHCHEDRYK));
  assert.equal(JSON.stringify(p), snap);
});

test('freshLearn: the newest runs are the new ones; without a mark the summary is returned as it is', () => {
  assert.equal(freshLearn(null), null);
  const s = { runs: 4, clean: 4, streak: 4, last: 9, rec: '1111' };
  assert.equal(freshLearn(s), s);
  assert.deepEqual(freshLearn({ runs: 8, clean: 6, streak: 2, last: 9, rec: '010011', lg: 6 }), { runs: 2, clean: 2, streak: 2, last: 9, rec: '11', lg: 6 });
  assert.deepEqual(freshLearn({ runs: 7, clean: 6, streak: 0, last: 9, rec: '111110', lg: 6 }).rec, '0');
  assert.equal(struggling(freshLearn({ runs: 3, clean: 1, streak: 1, last: 9, rec: '001', lg: 2 })), false);
});

// ---------- fallbacks and the run log ----------
test('without rec: struggling and failedInRow fall back to streak and failures', () => {
  assert.equal(struggling({ runs: 3, clean: 1, streak: 0 }), true);
  assert.equal(struggling({ runs: 3, clean: 2, streak: 0 }), false);
  assert.equal(struggling({ runs: 4, clean: 2, streak: 1 }), false);
  assert.equal(struggling({ runs: 3, clean: 1, streak: 0, rec: '101' }), false);
  assert.equal(struggling({ runs: 3, clean: 1, streak: 0, rec: '010' }), true);
  assert.equal(failedInRow({ runs: 5, clean: 2, streak: 0, rec: '11000' }, 3), true);
  assert.equal(failedInRow({ runs: 5, clean: 2, streak: 0, rec: '11100' }, 3), false);
  assert.equal(failedInRow({ runs: 3, clean: 0, streak: 0 }, 3), true);
});

test('a ready phrase survives one slip in a later longer run, not two in three', () => {
  const { p, t: t0 } = readyPhrase1();
  let t = t0;
  const bar2 = () => barStates(SHCHEDRYK, p)[2];
  assert.equal(bar2().recall, true);
  play(p, SHCHEDRYK, { mode: 'c', from: 0, to: 4, hands: 'B' }, { t: ++t, bad: [2] });
  assert.equal(bar2().recall, true);
  play(p, SHCHEDRYK, { mode: 'c', from: 0, to: 4, hands: 'B' }, { t: ++t, bad: [2] });
  assert.equal(bar2().recall, false);
  assert.equal(nextStep(SHCHEDRYK, p, t).kind, 'loop');
});

test('run log: hint runs do not count, abandoned after an error fails, abandoned clean is ignored, a longer run covers', () => {
  const p = empty();
  const st = { mode: 'c', from: 3, to: 5, hands: 'B' };
  play(p, SHCHEDRYK, st, { t: 1 });
  play(p, SHCHEDRYK, st, { t: 2, hint: true });
  play(p, SHCHEDRYK, { ...st, from: 0, to: 8 }, { t: 3 });
  assert.equal(rangeStreak(p, 'shchedryk', 3, 5, 'c', 'B'), 2);
  p.log.push({ t: 4, song: 'shchedryk', range: '3-5', hands: 'B', mode: 'recall', ab: 1, errs: 0 });
  assert.equal(rangeStreak(p, 'shchedryk', 3, 5, 'c', 'B'), 2);
  p.log.push({ t: 5, song: 'shchedryk', range: '3-5', hands: 'B', mode: 'recall', ab: 1, errs: 2 });
  assert.equal(rangeStreak(p, 'shchedryk', 3, 5, 'c', 'B'), 0);
  assert.equal(rangeStreak(p, 'shchedryk', 3, 5, 'c', 'R'), 0); // other hands do not count
  // a run with a Hint is nowhere in the bar summaries either
  assert.equal(p.songs.shchedryk.bars[3].B.c.runs, 2);
});

test('rule 8: Rhythm ladder starts at 60 %, two passes raise it 10 %, a failed run takes no pass away, slower runs do not count', () => {
  const p = empty();
  const r = { mode: 'r', from: 0, to: 4, hands: 'B' };
  assert.deepEqual(rhythmLadder(p, 'shchedryk', 0, 4, 'B'), { tempo: 60, passes: 0, done: false });
  play(p, SHCHEDRYK, r, { t: 1, tempo: 60, pass: true, bad: [1] }); // a pass is not a clean run: one note late
  play(p, SHCHEDRYK, r, { t: 2, tempo: 60, pass: false, bad: [1] });
  assert.deepEqual(rhythmLadder(p, 'shchedryk', 0, 4, 'B'), { tempo: 60, passes: 1, done: false }); // as the approved mockup: "Passes so far: 1 of 2"
  play(p, SHCHEDRYK, r, { t: 3, tempo: 60, pass: true, bad: [1] });
  assert.deepEqual(rhythmLadder(p, 'shchedryk', 0, 4, 'B'), { tempo: 70, passes: 0, done: false });
  play(p, SHCHEDRYK, r, { t: 5, tempo: 50, pass: true, bad: [1] });
  assert.deepEqual(rhythmLadder(p, 'shchedryk', 0, 4, 'B'), { tempo: 70, passes: 0, done: false });
  // a run of a longer range covers this one; two passes well above the ladder carry it up to their tempo
  play(p, SHCHEDRYK, { ...r, to: 8 }, { t: 6, tempo: 90, pass: true, bad: [1] });
  assert.deepEqual(rhythmLadder(p, 'shchedryk', 0, 4, 'B'), { tempo: 70, passes: 1, done: false });
  play(p, SHCHEDRYK, { ...r, to: 8 }, { t: 7, tempo: 90, pass: true, bad: [1] });
  assert.deepEqual(rhythmLadder(p, 'shchedryk', 0, 4, 'B'), { tempo: 100, passes: 0, done: false });
  assert.equal(rhythmLadder(p, 'shchedryk', 4, 8, 'B').tempo, 100);
  play(p, SHCHEDRYK, r, { t: 8, tempo: 100, pass: true, bad: [1] });
  play(p, SHCHEDRYK, r, { t: 9, tempo: 100, pass: true, bad: [1] });
  assert.deepEqual(rhythmLadder(p, 'shchedryk', 0, 4, 'B'), { tempo: 100, passes: 2, done: true });
  // an old clean Rhythm run at 84 % on a covering range is a floor (80)
  const q = empty();
  q.songs.shchedryk = { last: 0, ranges: { '0-8': { last: 0, modes: { B: { r: { bestTempo: 84 } } } } }, bars: {} };
  assert.equal(rhythmLadder(q, 'shchedryk', 0, 4, 'B').tempo, 80);
});

test('Rhythm and Performance on request; Rhythm blocks nothing', () => {
  const { p, t } = readyPhrase1();
  const r = nextStep(SHCHEDRYK, p, t, { mode: 'r' });
  assert.deepEqual(pick(r), { mode: 'r', from: 0, to: 4, hands: 'B', kind: 'rhythm' });
  assert.equal(r.tempo, 60);
  assert.deepEqual(pick(nextStep(SHCHEDRYK, p, t, { mode: 'p' })), { mode: 'p', from: 0, to: 4, hands: 'B', kind: 'section' });
  assert.equal(nextStep(SHCHEDRYK, empty(), 0, { mode: 'p' }), null);
  assert.ok(candidates(SHCHEDRYK, p, t).some((s) => s.mode === 'r'));
});

test('rule 9: a Performance section does not hold the next phrase back; it is offered on request and after the last phrase', () => {
  const p = empty();
  // phrases 1-3 ready with their joints and pairs: phrase 4 is next, not "bars 1-12 without stopping"
  let { t, step } = walk(p, SHCHEDRYK, (s) => s.phrase === 3);
  assert.deepEqual(pick(step), { mode: 'n', from: 12, to: 13, hands: 'B', kind: 'pattern' });
  assert.deepEqual(pick(nextStep(SHCHEDRYK, p, t, { mode: 'p' })), { mode: 'p', from: 0, to: 12, hands: 'B', kind: 'section' });
  // a learner who cannot pass Performance yet still gets every phrase
  for (let k = 0; k < 3; k++) play(p, SHCHEDRYK, { mode: 'p', from: 0, to: 12, hands: 'B' }, { t: ++t, pass: false, bad: [3] });
  assert.equal(nextStep(SHCHEDRYK, p, t).phrase, 3);
  ({ t, step } = walk(p, SHCHEDRYK, (s) => s.mode === 'p', { t }));
  assert.deepEqual(pick(step), { mode: 'p', from: 0, to: 12, hands: 'B', kind: 'section' });
  // three failed tries in a row: a loop from memory of the worst bar, never a Performance of one or two bars
  const fail = { mode: 'p', from: 0, to: 12, hands: 'B', ok: false };
  const ch = nextStep(SHCHEDRYK, p, t, { recent: [fail, fail, fail] });
  assert.equal(ch.changed, 'failed');
  assert.deepEqual([ch.mode, ch.kind, ch.from, ch.to, ch.bar], ['c', 'loop', 2, 4, 3]);
  assert.match(ch.why, /loop bar 4 from memory, entering from bar 3, then the Performance again/);
});

// ---------- session repeats ----------
test('three failures in a row of the same step change it; six runs of the same step move on', () => {
  const { p, t } = readyPhrase1();
  const s = nextStep(SHCHEDRYK, p, t);
  const rec = (n, ok) => Array(n).fill({ mode: s.mode, from: s.from, to: s.to, hands: s.hands, ok });
  assert.equal(nextStep(SHCHEDRYK, p, t, { recent: rec(2, false) }).changed, undefined);
  const ch = nextStep(SHCHEDRYK, p, t, { recent: rec(3, false) });
  assert.equal(ch.changed, 'failed');
  assert.ok(ch.to - ch.from <= 2 || ch.hands !== s.hands || ch.mode !== s.mode || ch.slow);
  const mv = nextStep(SHCHEDRYK, p, t, { recent: rec(6, true) });
  assert.equal(mv.changed, 'repeats');
  assert.notDeepEqual(pick(mv), pick(s));
  // a Recall step that failed three times goes to Learn
  const p2 = empty();
  const w = walk(p2, SHCHEDRYK, (x) => x.mode === 'c');
  const rc = { mode: 'c', from: w.step.from, to: w.step.to, hands: 'B' };
  assert.equal(nextStep(SHCHEDRYK, p2, w.t, { recent: Array(3).fill({ ...rc, ok: false }) }).mode, 'n');
  // 0.23.0: a Learn run with mistakes after that keeps Learn; a clean one goes back to memory; three more misses in
  // Learn make the Learn step easier in turn
  const fails = Array(3).fill({ ...rc, ok: false }), ln = { ...rc, mode: 'n' };
  const again = nextStep(SHCHEDRYK, p2, w.t, { recent: [...fails, { ...ln, ok: false }] });
  assert.deepEqual([again.mode, again.from, again.to], ['n', rc.from, rc.to]);
  assert.match(again.why, /Not clean in Learn yet/);
  assert.equal(nextStep(SHCHEDRYK, p2, w.t, { recent: [...fails, { ...ln, ok: false }, { ...ln, ok: true }] }).mode, 'c');
  const easier = nextStep(SHCHEDRYK, p2, w.t, { recent: [...fails, ...Array(3).fill({ ...ln, ok: false })] });
  assert.equal(easier.mode, 'n');
  assert.ok(easier.to - easier.from < rc.to - rc.from || easier.hands !== 'B', JSON.stringify(easier));
});

test('a Rhythm step whose tempo went up is not a repeat; six runs at one tempo are', () => {
  const p = empty();
  let { t } = walk(p, SHCHEDRYK, (s) => s.kind === 'rhythm' && !s.alt); // the piece passed twice: only Rhythm is left
  const recent = [];
  for (let k = 0; k < 8; k++) {
    const s = nextStep(SHCHEDRYK, p, t, { recent });
    assert.equal(s.changed, undefined, 'run ' + k + ' at ' + s.tempo + ' %');
    play(p, SHCHEDRYK, s, { t: ++t, tempo: s.tempo, pass: true });
    recent.push({ mode: 'r', from: s.from, to: s.to, hands: s.hands, ok: true, tempo: s.tempo });
  }
  const s = nextStep(SHCHEDRYK, p, t);
  const six = Array(6).fill({ mode: 'r', from: s.from, to: s.to, hands: s.hands, ok: false, tempo: s.tempo });
  assert.equal(nextStep(SHCHEDRYK, p, t, { recent: six }).changed, 'repeats');
});

// ---------- learned and the checks (rule 9) ----------
test('learned: whole piece passes twice, then first try of the day passes next day and 4+ days later', () => {
  const s = makeSong({ id: 'tiny', title: 'tiny', sig: [3, 4], rh: 'C4:3 | D4:3', phrases: [{ name: 'All', from: 0, to: 2 }] });
  const p = empty();
  const whole = { mode: 'p', from: 0, to: 2, hands: 'R' };
  const D0 = 100 * DAY;
  play(p, s, whole, { t: D0 + 1, pass: true });
  assert.equal(pieceCheck(s, p, D0 + 2).passed, false);
  play(p, s, whole, { t: D0 + 2, pass: true });
  let c = pieceCheck(s, p, D0 + 3);
  assert.deepEqual([c.passed, c.due, c.nextDay], [true, false, 101]);
  c = pieceCheck(s, p, D0 + DAY);
  assert.equal(c.due, true);
  play(p, s, whole, { t: D0 + DAY + 5, pass: true });
  play(p, s, whole, { t: D0 + DAY + 9, pass: false }); // only the first try of a day counts
  c = pieceCheck(s, p, D0 + 3 * DAY);
  assert.deepEqual([c.days.length, c.due, c.nextDay], [1, false, 105]);
  // first try on day 105 fails: the 4-day check starts again from the next day
  play(p, s, whole, { t: D0 + 5 * DAY, pass: false });
  play(p, s, whole, { t: D0 + 5 * DAY + 9, pass: true });
  c = pieceCheck(s, p, D0 + 6 * DAY);
  assert.deepEqual([c.days.length, c.due, c.learned], [0, true, false]);
  play(p, s, whole, { t: D0 + 6 * DAY, pass: true });
  play(p, s, whole, { t: D0 + 10 * DAY, pass: true });
  assert.equal(pieceCheck(s, p, D0 + 10 * DAY).learned, true);
});

test('what was reached outlives the log: after 2000 other runs the piece is still learned, nothing is asked again', () => {
  const p = empty();
  let t = 1000;
  for (let k = 0; k < 300; k++) {
    let s = nextStep(SHCHEDRYK, p, t);
    for (let d = 0; d < 10 && !s && !pieceCheck(SHCHEDRYK, p, t).learned; d++) { t += DAY; s = nextStep(SHCHEDRYK, p, t); }
    if (!s) break;
    play(p, SHCHEDRYK, s, { t: ++t, pass: s.mode === 'p' ? true : undefined, tempo: s.tempo || 100 });
  }
  assert.equal(pieceCheck(SHCHEDRYK, p, t).learned, true);
  // two weeks of other practice push every Shchedryk run out of the log
  const ode = withPattern(LESSON_SONGS.find((s) => s.id === 'ode'), 'bass');
  for (let k = 0; k < MAX_RUNS; k++) play(p, ode, { mode: 'n', from: 0, to: 1, hands: 'R' }, { t: ++t });
  assert.equal(p.log.length, MAX_RUNS);
  assert.equal(p.log.some((e) => e.song === 'shchedryk'), false);
  assert.equal(nextStep(SHCHEDRYK, p, t), null);
  assert.equal(pieceCheck(SHCHEDRYK, p, t).learned, true);
  assert.deepEqual(rhythmLadder(p, 'shchedryk', 0, 4, 'B'), { tempo: 100, passes: 2, done: true });
  assert.ok(barStates(SHCHEDRYK, p).every((b) => b.state === 'performed' || b.state === 'recalled'));
});

test('a learner who slips now and then reaches the end of every piece and left-hand pattern; no step without end', () => {
  // mistakes in 12 % of the Learn runs and 20 % of the runs from memory, anywhere in the range
  const byId = (id) => LESSON_SONGS.find((s) => s.id === id);
  const pieces = [SHCHEDRYK, withPattern(SHCHEDRYK, 'waltz'), withPattern(byId('ode'), 'bass'), withPattern(byId('ode'), 'broken'), withPattern(byId('jingle'), 'chord1'), withPattern(byId('saints'), 'fifth')];
  for (const song of pieces) {
    let seed = 4242;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    const p = empty();
    let t = 1000, run = 0, prev = '', runs = 0, done = false;
    const recent = [];
    for (; runs < 900; runs++) {
      let s = nextStep(song, p, t, { recent });
      for (let d = 0; d < 10 && !s && !pieceCheck(song, p, t).learned; d++) { t += DAY; recent.length = 0; s = nextStep(song, p, t, { recent }); }
      if (!s) { done = true; break; }
      const key = [s.mode, s.from, s.to, s.hands, s.tempo || ''].join();
      run = key === prev ? run + 1 : 1; prev = key;
      assert.ok(run <= 12, song.id + ': the same step ' + run + ' times in a row: ' + key);
      const slip = rnd() < (s.mode === 'n' ? 0.12 : 0.2);
      const bad = slip ? [s.from + Math.floor(rnd() * (s.to - s.from))] : [];
      play(p, song, s, { t: ++t, bad, tempo: s.tempo || 100 });
      recent.push({ mode: s.mode, from: s.from, to: s.to, hands: s.hands, ok: !bad.length, tempo: s.tempo });
    }
    assert.ok(done, song.id + ': learned after ' + runs + ' runs');
    assert.ok(pieceCheck(song, p, t).learned, song.id);
  }
});

// ---------- per-bar states ----------
test('per-bar states: identical bars show as known once the pattern is learned elsewhere', () => {
  const p = empty();
  play(p, SHCHEDRYK, { mode: 'n', from: 0, to: 1, hands: 'B' }, { t: 1 });
  play(p, SHCHEDRYK, { mode: 'n', from: 0, to: 1, hands: 'B' }, { t: 2 });
  const b = barStates(SHCHEDRYK, p);
  assert.equal(b.length, 24);
  assert.equal(b[0].state, 'learned');
  assert.equal(b[5].state, 'known');
  assert.equal(b[5].shared.R, 15);
  assert.equal(b[12].state, 'new');
  assert.equal(b[23].state, 'known'); // a held note needs no drill
  assert.equal(b[0].phrase, 0);
  assert.equal(b[16].phrase, 4);
});

test('rules are plain numbers to tune', () => {
  assert.equal(PIECE_RULES.recallStreak, 2);
  assert.equal(PIECE_RULES.recallChunk, 2);
  assert.equal(PIECE_RULES.maxRepeats, 6);
});
