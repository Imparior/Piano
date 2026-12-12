// Three session rules (coordinator's call 2026-12-11, thread "Finish Today session fixes", 0.23.3): a piece played with
// another left-hand pattern counts for the piece's own skills; rh.pulse passes after two good Quarters runs, a miss
// between them costs one run; (the auto step back after the first yes is checked in e2e/sesfix.mjs, section autoback).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';
import { evidenceIndex, skillUnits, seriesPass } from '../js/engine/skills.js';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';
import { LESSON_SONGS, WARMUPS, CIRCLE, DRILLS } from '../js/songs/lessonsongs.js';

const SONGS = [SHCHEDRYK, ...LESSON_SONGS, ...WARMUPS, ...CIRCLE, ...DRILLS];
const T0 = Date.UTC(2026, 11, 11, 15);
const prog = () => ({ v: 2, songs: {}, log: [] });
const pass = (id, p) => { const sk = E.skillOf(id), ix = evidenceIndex(E.emptyData(), p, SONGS); return seriesPass(sk, skillUnits(sk, ix), ix) > 0; };
const ode = SONGS.find((s) => s.id === 'ode'), odeBars = E.bars(ode).length;
const perf = (p, song, t, o = {}) => p.log.push({ t, song, range: '0-' + odeBars, hands: 'B', mode: 'perf', errs: 0, tempo: 100, pass: true, notes: 1, stops: 0, ...o });

test('Ode played in Performance with another left-hand pattern counts for the piece (re.ode)', () => {
  const p = prog();
  perf(p, 'ode~fifth', T0, { mode: 'recall' });
  perf(p, 'ode~fifth', T0 + 60000, { mode: 'recall' });
  assert.ok(pass('re.ode', p), 'two clean Recall runs of the whole Ode with the fifth pattern');
});
test('an arrangement filed under its old id (ode2 = Ode with chords) counts for the piece too', () => {
  const p = prog();
  perf(p, 'ode2', T0, { mode: 'recall' });
  perf(p, 'ode2', T0 + 60000, { mode: 'recall' });
  assert.ok(pass('re.ode', p));
});
test('the arrangement skill still counts only its own runs', () => {
  const p = prog();
  perf(p, 'ode~fifth', T0);
  assert.equal(pass('re.ode2', p), false, 'Ode with chords is not passed by Ode with fifths');
  const q = prog();
  perf(q, 'ode2', T0);
  assert.ok(pass('re.ode2', q), 'its own Performance run passes it');
});
test('Shchedryk in Performance with the waltz left hand passes re.shch', () => {
  const p = prog(), n = E.bars(SHCHEDRYK).length;
  p.log.push({ t: T0, song: 'shchedryk~waltz', range: '0-' + n, hands: 'B', mode: 'perf', errs: 0, tempo: 90, pass: true, notes: 1, stops: 0 });
  assert.ok(pass('re.shch.all', p));
  const q = prog();
  q.log.push({ t: T0, song: 'shchedryk~waltz', range: '0-8', hands: 'B', mode: 'perf', errs: 0, tempo: 90, pass: true, notes: 1, stops: 0 });
  assert.equal(pass('re.shch.all', q), false, 'a part of the piece is not the whole');
});
test('another piece whose id starts the same is not counted', () => {
  const p = prog();
  perf(p, 'odeX~fifth', T0, { mode: 'recall' });
  perf(p, 'odeX~fifth', T0 + 60000, { mode: 'recall' });
  assert.equal(pass('re.ode', p), false);
});

// rh.pulse: Quarters runs, pass / fail as the Rhythm screen said
function pulse(seq) {
  const data = E.emptyData(), q = E.BASICS.find((x) => x.id === 'quarters');
  let now = T0, at = 0;
  seq.forEach((ok, i) => {
    now += 30000;
    const total = E.runNotes(q).length, on = ok ? total : total - 5;
    const sc = { pass: ok, total, onBeat: on, missed: total - on, extra: 0, lengths: { total, short: 0 } };
    E.logAttempt(data, E.patFinish(data, q, sc, { bpm: E.patBpm(data, q.id), now }).entry);
    E.syncSkills(data, { prog: E.skillProg(E.emptyProgress(), SONGS), songs: SONGS, now, tzMin: 300 });
    if (!at && E.isPracticed(data, 'rh.pulse')) at = i + 1;
  });
  return at;
}
test('rh.pulse: two clean Quarters runs pass it', () => assert.equal(pulse([1, 1]), 2));
test('rh.pulse: a miss between two good runs costs one run, not six', () => {
  assert.equal(pulse([1, 0, 1]), 3);
  assert.equal(pulse([0, 1, 0, 1]), 4);
});
test('rh.pulse: one good run, or a good run after two misses, is not enough', () => {
  assert.equal(pulse([1]), 0);
  assert.equal(pulse([1, 0, 0, 1]), 0);
  assert.equal(pulse([0, 0, 1, 0]), 0);
  assert.equal(pulse([1, 0, 0, 1, 1]), 5);
});
