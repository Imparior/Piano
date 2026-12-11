import test from 'node:test';
import assert from 'node:assert/strict';
import { patterns, barStates, nextStep, candidates, struggling, failedInRow, rangeStreak, rhythmLadder, pieceCheck, PIECE_RULES } from '../js/engine/piece.js';
import { makeSong } from '../js/engine/song.js';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';

// Synthetic progress in the schema-2 shape (no real data): per-bar summaries plus the run log, written the way
// songprogress is meant to write them. `bad` = bars with an error in this run; `rec` keeps the last 6 results.
const DAY = 86400000;
const empty = () => ({ v: 2, songs: {}, log: [] });
function play(prog, song, step, { bad = [], t = 0, pass, hint = false, ab = false, tempo = 100, rec = true } = {}) {
  const s = (prog.songs[song.id] = prog.songs[song.id] || { last: 0, ranges: {}, bars: {} });
  const has = (b, h) => song.notes.some((n) => n.h === h || h === 'B') && song.notes.some((n) => (h === 'B' || n.h === h) && barOfNote(song, n) === b);
  if (!hint) {
    for (let b = step.from; b < step.to; b++) {
      if (!has(b, step.hands)) continue;
      const bb = (s.bars[b] = s.bars[b] || {});
      const hh = (bb[step.hands] = bb[step.hands] || {});
      const m = (hh[step.mode] = hh[step.mode] || { runs: 0, clean: 0, errs: 0, streak: 0, last: 0, ...(rec ? { rec: '' } : {}) });
      const ok = !bad.includes(b);
      m.runs++; m.last = t;
      if (ok) { m.clean++; m.streak++; } else { m.errs++; m.streak = 0; }
      if (rec) m.rec = (m.rec + (ok ? '1' : '0')).slice(-6);
    }
  }
  const MODE = { n: 'notes', c: 'recall', r: 'rhythm', p: 'perf' };
  prog.log.push({ t, song: song.id, range: step.from + '-' + step.to, hands: step.hands, mode: MODE[step.mode], errs: bad.length, tempo,
    ...(pass !== undefined ? { pass } : {}), ...(hint ? { hint: 1 } : {}), ...(ab ? { ab: 1 } : {}) });
}
const barOfNote = (song, n) => Math.floor(n.t / 3 + 1e-9); // 3/4 songs only in these tests

const pick = (s) => s && { mode: s.mode, from: s.from, to: s.to, hands: s.hands, kind: s.kind };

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

test('rule 3: pattern known, then the phrase in Learn, then Recall; rule 5: two clean Recall runs open the next phrase', () => {
  const p = empty();
  let t = 0;
  const step = () => nextStep(SHCHEDRYK, p, t);
  play(p, SHCHEDRYK, step(), { t: ++t });
  play(p, SHCHEDRYK, step(), { t: ++t });
  assert.deepEqual(pick(step()), { mode: 'n', from: 0, to: 4, hands: 'B', kind: 'learn' });
  play(p, SHCHEDRYK, step(), { t: ++t });
  play(p, SHCHEDRYK, step(), { t: ++t });
  assert.deepEqual(pick(step()), { mode: 'c', from: 0, to: 4, hands: 'B', kind: 'recall' });
  play(p, SHCHEDRYK, step(), { t: ++t });
  assert.equal(step().kind, 'recall');
  play(p, SHCHEDRYK, step(), { t: ++t });
  // phrase 2 has no new busy pattern (motif known, bass holds): straight to Learn
  assert.deepEqual(pick(step()), { mode: 'n', from: 4, to: 8, hands: 'B', kind: 'learn' });
  // no tempo gate: Rhythm of phrase 1 is offered next to it, not before it
  assert.equal(step().alt.mode, 'r');
  assert.equal(step().alt.from, 0);
});

test('rule 7: two ready phrases: the joint, then both together, from memory', () => {
  const p = empty();
  let t = 0;
  for (let k = 0; k < 12; k++) {
    const s = nextStep(SHCHEDRYK, p, t);
    if (s.kind === 'joint') break;
    play(p, SHCHEDRYK, s, { t: ++t });
  }
  assert.deepEqual(pick(nextStep(SHCHEDRYK, p, t)), { mode: 'c', from: 3, to: 5, hands: 'B', kind: 'joint' });
  play(p, SHCHEDRYK, nextStep(SHCHEDRYK, p, t), { t: ++t });
  play(p, SHCHEDRYK, nextStep(SHCHEDRYK, p, t), { t: ++t });
  assert.deepEqual(pick(nextStep(SHCHEDRYK, p, t)), { mode: 'c', from: 0, to: 8, hands: 'B', kind: 'pair' });
});

test('Shchedryk from the first motif to learned, playing every step clean (scenario)', () => {
  const p = empty();
  let t = 1000;
  const seen = [];
  for (let k = 0; k < 200; k++) {
    let s = nextStep(SHCHEDRYK, p, t);
    for (let d = 0; d < 10 && !s && !pieceCheck(SHCHEDRYK, p, t).learned; d++) { t += DAY; s = nextStep(SHCHEDRYK, p, t); } // wait for the next check day
    if (!s) break;
    seen.push(s.kind + ':' + s.from + '-' + s.to);
    play(p, SHCHEDRYK, s, { t: ++t, pass: s.mode === 'p' ? true : undefined });
  }
  assert.equal(nextStep(SHCHEDRYK, p, t), null);
  const kinds = new Set(seen.map((x) => x.split(':')[0]));
  for (const k of ['pattern', 'learn', 'recall', 'joint', 'pair', 'section', 'piece', 'check']) assert.ok(kinds.has(k), k);
  // patterns drilled: motif, motif up, four bells bars = 6 (the final held G4 is not a drill)
  assert.equal(new Set(seen.filter((x) => x.startsWith('pattern'))).size, 6);
  // the section of phrases 1-3 is played in Performance before phrase 4 starts
  assert.ok(seen.indexOf('section:0-12') < seen.findIndex((x) => x.endsWith(':12-13') || x.endsWith(':12-16')));
  assert.ok(seen.includes('section:12-24') && seen.includes('piece:0-24'));
  assert.ok(pieceCheck(SHCHEDRYK, p, t).learned);
  // perfect play: every step twice; Rhythm climbs 60 to 100 % per phrase on its own ladder
  assert.equal(seen.filter((x) => !x.startsWith('rhythm')).length, 62);
  assert.equal(seen.filter((x) => x.startsWith('rhythm')).length, 60);
});

// ---------- loops and hands (rules 4 and 6) ----------
function readyPhrase1() {
  const p = empty();
  let t = 0;
  for (let k = 0; k < 6; k++) play(p, SHCHEDRYK, nextStep(SHCHEDRYK, p, t), { t: ++t });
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
  // back to the phrase: every bar of it has two clean Learn runs now (per-bar progress), so it goes to Recall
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

test('rule 6: three misses in a row from memory step back to Learn for that bar', () => {
  const { p, t: t0 } = readyPhrase1();
  let t = t0;
  // phrase 2 learnt, then Recall fails at bar 6 three times
  play(p, SHCHEDRYK, nextStep(SHCHEDRYK, p, t), { t: ++t });
  play(p, SHCHEDRYK, nextStep(SHCHEDRYK, p, t), { t: ++t });
  const rc = nextStep(SHCHEDRYK, p, t);
  assert.equal(rc.kind, 'recall');
  play(p, SHCHEDRYK, rc, { t: ++t, bad: [6] });
  play(p, SHCHEDRYK, rc, { t: ++t, bad: [6] });
  const loop = nextStep(SHCHEDRYK, p, t);
  assert.deepEqual(pick(loop), { mode: 'c', from: 5, to: 7, hands: 'B', kind: 'loop' });
  play(p, SHCHEDRYK, loop, { t: ++t, bad: [6] });
  const back = nextStep(SHCHEDRYK, p, t);
  assert.equal(back.mode, 'n');
  assert.match(back.why, /back to Learn/);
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

test('one-hand song: steps use that hand', () => {
  const s = makeSong({ id: 'one', title: 'one', sig: [3, 4], rh: 'C4:1 D4:1 E4:1 | F4:3' });
  assert.equal(nextStep(s, empty(), 0).hands, 'R');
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
});

test('rule 8: Rhythm ladder starts at 60 %, two passes raise it 10 %, a failure resets the pair, slower runs do not count', () => {
  const p = empty();
  const r = { mode: 'r', from: 0, to: 4, hands: 'B' };
  assert.deepEqual(rhythmLadder(p, 'shchedryk', 0, 4, 'B'), { tempo: 60, passes: 0, done: false });
  play(p, SHCHEDRYK, r, { t: 1, tempo: 60, pass: true });
  play(p, SHCHEDRYK, r, { t: 2, tempo: 60, pass: false });
  play(p, SHCHEDRYK, r, { t: 3, tempo: 60, pass: true });
  assert.equal(rhythmLadder(p, 'shchedryk', 0, 4, 'B').tempo, 60);
  play(p, SHCHEDRYK, r, { t: 4, tempo: 60, pass: true });
  assert.equal(rhythmLadder(p, 'shchedryk', 0, 4, 'B').tempo, 70);
  play(p, SHCHEDRYK, r, { t: 5, tempo: 50, pass: true });
  assert.deepEqual(rhythmLadder(p, 'shchedryk', 0, 4, 'B'), { tempo: 70, passes: 0, done: false });
  // an old clean Rhythm run at 84 % on a covering range is a floor (80)
  p.songs.shchedryk.ranges['0-8'] = { modes: { B: { r: { bestTempo: 84 } } } };
  assert.equal(rhythmLadder(p, 'shchedryk', 0, 4, 'B').tempo, 80);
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
  const rc = { mode: 'c', from: 0, to: 4, hands: 'B' };
  const p2 = empty();
  for (let k = 0; k < 4; k++) play(p2, SHCHEDRYK, k < 2 ? { ...rc, from: 0, to: 1, mode: 'n' } : { ...rc, mode: 'n' }, { t: k + 1 });
  assert.equal(nextStep(SHCHEDRYK, p2, 9).kind, 'recall');
  assert.equal(nextStep(SHCHEDRYK, p2, 9, { recent: Array(3).fill({ ...rc, ok: false }) }).mode, 'n');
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
  assert.equal(PIECE_RULES.maxRepeats, 6);
});
