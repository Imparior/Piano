// Keyboard without looking on the skill map and in Today sessions (0.24.1): Moves, Groups of four, Chords by feel and
// the scales as skill rows, the runs a session starts for them, the scale path per hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';
import { LESSON_SONGS, WARMUPS, DRILLS } from '../js/songs/lessonsongs.js';

const SONGS = [...LESSON_SONGS, ...WARMUPS, ...DRILLS];
const T0 = Date.UTC(2027, 0, 4, 15);
const empty = () => ({ v: 2, items: {}, rounds: [], log: [], sessions: [], lessons: [], skills: {} });
const units = (id, data, prog = null) => { const s = E.skillOf(id), ix = E.evidenceIndex(data, prog, SONGS); return { s, ix, us: E.skillUnits(s, ix) }; };
const passed = (id, data, prog = null) => { const { s, ix, us } = units(id, data, prog); return E.seriesPass(s, us, ix) > 0; };
// a Moves round as the app logs it (moves.js movesEntry): 20 asked, `miss` of them missed
const movesRound = (data, t, step, bpm, miss = 0) => { const res = Array.from({ length: 20 }, (_, i) => ({ ok: i >= miss, ms: 800, mv: { s: 1, d: 1 } })); data.log.push(E.movesEntry({ step, bpm, res, now: t })); };

test('map rows: Moves, Groups of four, Chords by feel and the scales exist with sound places', () => {
  for (const id of ['kb.moves.step', 'kb.moves.skip', 'kb.moves.wide', 'kb.groups', 'ha.feel.basic', 'ha.feel.right', 'ha.feel.two', 'ha.feel.more', 'kb.scale.C', 'kb.scale.G', 'kb.scale.Am', 'kb.scale.F']) assert.ok(E.skillOf(id), id);
  assert.equal(E.skillOf('kb.scale.C').step, 2);
  assert.deepEqual(E.skillOf('kb.scale.C').needs, ['kb.cpos']);
  assert.ok(E.skillOf('kb.scale.F').needs.includes('kb.black.10'));
  for (const k of ['moves', 'chfeel', 'scale']) assert.ok(E.DRILLS_ALL.includes(k), k);
  assert.equal(E.drillFor(E.skillOf('kb.moves.skip'), E.DRILLS_ALL).kind, 'moves');
  assert.equal(E.drillFor(E.skillOf('ha.feel.basic'), E.DRILLS_ALL).kind, 'chfeel');
  assert.equal(E.drillFor(E.skillOf('kb.scale.G'), E.DRILLS_ALL).kind, 'scale');
});

test('Moves rounds pass the series at 60 bpm with at most one miss, the app own log entry', () => {
  const d = empty();
  movesRound(d, T0, 0, 50, 0);
  assert.equal(passed('kb.moves.step', d), false, 'too slow');
  movesRound(d, T0 + 60000, 0, 60, 2);
  assert.equal(passed('kb.moves.step', d), false, 'two misses');
  movesRound(d, T0 + 120000, 0, 60, 1);
  assert.equal(passed('kb.moves.step', d), true);
  // up to a fifth = both hands (steps 3 and 4 log wide / wideL)
  movesRound(d, T0 + 180000, 2, 60, 0);
  assert.equal(passed('kb.moves.wide', d), false, 'right hand only');
  movesRound(d, T0 + 240000, 3, 60, 0);
  assert.equal(passed('kb.moves.wide', d), true);
  // Groups of four: 5 groups
  const res = Array.from({ length: 5 }, (_, i) => ({ ok: i > 0, nms: [700, 700, 700, 700] }));
  d.log.push(E.movesEntry({ step: 4, bpm: 60, res, now: T0 + 300000 }));
  assert.equal(passed('kb.groups', d), true);
});

test('a Moves round is not a By feel round on the map', () => {
  const d = empty();
  movesRound(d, T0, 0, 60, 0);
  assert.equal(units('kb.feel.r4', d).us.length, 0);
});

test('Chords by feel: the app entry passes at 60 bpm; a session takes chords the map has Practiced by name', () => {
  const d = empty();
  const res = (miss) => Array.from({ length: 12 }, (_, i) => ({ ok: i >= miss, ms: 900, from: i ? 'C' : null, to: 'F' }));
  d.log.push(E.chfEntry({ step: 0, bpm: 60, res: res(2), now: T0 }));
  assert.equal(passed('ha.feel.basic', d), false);
  d.log.push(E.chfEntry({ step: 0, bpm: 60, res: res(1), now: T0 + 60000 }));
  assert.equal(passed('ha.feel.basic', d), true);
  // no chord Practiced in Steps: the round has nothing, with the map's chords it has them
  const m = empty();
  assert.ok(E.chfRound(m, 0).length < 2);
  for (const k of ['major:C', 'major:F', 'major:G', 'minor:A']) m.skills['ha.name.' + k] = { s: 'P' };
  assert.deepEqual(E.mapChords(m), ['C', 'F', 'G', 'Am']);
  const q = E.chfRound(m, 0, Math.random, E.mapChords(m));
  assert.ok(q.length >= 12 && new Set(q.map((x) => x.id)).size === 4);
  const r = E.drillRuns(E.skillOf('ha.feel.basic'), E.drillFor(E.skillOf('ha.feel.basic'), E.DRILLS_ALL), { data: m, songs: SONGS });
  assert.deepEqual(r, [{ type: 'chfeel', step: 0, also: ['C', 'F', 'G', 'Am'] }]);
});

test('Moves up to a fifth runs the hand that has not passed, then the one played longest ago', () => {
  const d = empty();
  assert.equal(E.movesStepOf([2, 3], d), 2);
  movesRound(d, T0, 2, 60, 0);
  assert.equal(E.movesStepOf([2, 3], d), 3, 'left hand never played');
  movesRound(d, T0 + 1000, 3, 50, 0);
  assert.equal(E.movesStepOf([2, 3], d), 3, 'left hand not passed');
  movesRound(d, T0 + 2000, 3, 60, 0);
  assert.equal(E.movesStepOf([2, 3], d), 2, 'both passed: the older');
  const s = E.skillOf('kb.moves.wide');
  assert.deepEqual(E.drillRuns(s, E.drillFor(s, E.DRILLS_ALL), { data: d, songs: SONGS }), [{ type: 'moves', step: 2 }]);
});

test('a scale: the song path per hand (Learn 2 clean, Rhythm 2 passes at 80 %, Performance 2 passes), right hand then left', () => {
  const G = SONGS.find((s) => s.id === 'wu-scale-G'), n = E.bars(G).length, prog = { v: 2, songs: {}, log: [] }, bl = E.bars(G);
  let t = T0;
  // stored as the song screen stores a run (songprogress.recordRun)
  const runOf = (hands, mode, o = {}) => E.recordRun(prog, G.id, '0-' + n, { hands, mode, tempo: 100, errs: 0, keys: [[0, 60, 80, 100, 0, 1]], ...o }, (t += 60000), bl);
  const at = () => { const x = E.scaleRun(G, prog); return x.hands + ' ' + x.mode; };
  assert.equal(at(), 'R notes');
  runOf('R', 'notes'); assert.equal(at(), 'R notes');
  runOf('R', 'notes', { errs: 1 }); runOf('R', 'notes'); assert.equal(at(), 'R notes', 'a miss breaks the row');
  runOf('R', 'notes'); assert.equal(at(), 'R rhythm');
  runOf('R', 'rhythm', { pass: false }); assert.equal(at(), 'R rhythm');
  // a scale's Rhythm ladder is two passes at 80 % (piece.js SCALE_RHYTHM), not 60 to 100 %
  assert.deepEqual(E.rangeChips(G, prog, 0, n, 'R').rhythm, { tempo: 80, passes: 0, done: false });
  assert.equal(E.scaleRun(G, prog).tempo, 80, 'the session run is set to 80 %');
  runOf('R', 'rhythm', { pass: true, tempo: 60 }); assert.equal(at(), 'R rhythm', 'a pass at 60 % does not count');
  runOf('R', 'rhythm', { pass: true, tempo: 80 }); assert.equal(at(), 'R rhythm', 'one pass');
  runOf('R', 'rhythm', { pass: true, tempo: 80 }); assert.equal(at(), 'R perf', 'two passes at 80 %: on to Performance');
  assert.equal(E.rangeChips(G, prog, 0, n, 'R').rhythm.done, true);
  // a piece keeps its ladder 60 to 100 %
  assert.equal(E.rhythmLadder({ v: 2, songs: {}, log: [] }, 'ode', 0, 4, 'R').tempo, 60);
  assert.equal(E.ladderRules({ id: 'ode' }).rhythmMax, 100);
  runOf('R', 'perf', { pass: true, notes: 1, stops: 0 }); assert.equal(at(), 'R perf');
  runOf('R', 'perf', { pass: true, notes: 1, stops: 0 }); assert.equal(at(), 'L notes');
  assert.equal(passed('kb.scale.G', empty(), prog), false, 'left hand not yet');
  // the session run: Performance hides the keys, a cold check is one Performance run
  const s = E.skillOf('kb.scale.G'), d = E.drillFor(s, E.DRILLS_ALL);
  assert.deepEqual(E.drillRuns(s, d, { data: empty(), songs: SONGS, prog })[0], { type: 'song', song: G.id, from: 0, to: n, hands: 'L', mode: 'notes', hide: false, metro: false });
  assert.equal(E.drillRuns(s, d, { data: empty(), songs: SONGS, prog, cold: true })[0].mode, 'perf');
  runOf('L', 'notes'); runOf('L', 'notes'); runOf('L', 'rhythm', { pass: true }); runOf('L', 'rhythm', { pass: true });
  assert.equal(E.drillRuns(s, d, { data: empty(), songs: SONGS, prog })[0].tempo, 80, 'Performance run at 80 % at least');
  assert.equal(at(), 'L perf');
  runOf('L', 'perf', { pass: true, notes: 1, stops: 0 });
  runOf('L', 'perf', { pass: true, notes: 0.8, stops: 0 });
  assert.equal(passed('kb.scale.G', empty(), prog), false, '80 % of the notes is not clean');
  runOf('L', 'perf', { pass: true, notes: 1, stops: 0 });
  runOf('L', 'perf', { pass: false, notes: 1, stops: 1 });
  assert.equal(passed('kb.scale.G', empty(), prog), false, 'a stop');
  runOf('L', 'perf', { pass: true, notes: 1, stops: 0 });
  runOf('L', 'perf', { pass: true, notes: 1, stops: 0 });
  assert.equal(passed('kb.scale.G', empty(), prog), true);
  assert.equal(E.scaleRun(G, prog).done, true);
});
