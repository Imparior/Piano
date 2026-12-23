// F1 (big check z09, z14): the app does not forget. One history (archive + log) and the tries taken back after a crash.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_RUNS, attemptId, dayStats, emptyProgress, liveHistory, lostTries, recordRun, recoverTime, restoreTries, thinLog } from '../js/engine/index.js';

const T = Date.parse('2026-12-20T19:00:00Z');
const run = (i, o = {}) => ({ t: T + i * 60000, id: 'r' + i, song: 'ode', range: '0-4', hands: 'R', mode: 'notes', ms: 20000, errs: 0, keys: [[0, 64, 1, 0]], ...o });

test('history: tries the log lost or thinned are read from the archive', () => {
  const h = liveHistory(), all = [run(0), run(1), run(2)];
  h.load(all);
  const log = [run(2)];
  const prog = { log };
  assert.equal(h.read(log).length, 3, 'rows 0 and 1 left the log');
  thinLog(prog, 0);
  h.touch();
  assert.equal(log[0].keys.length, 0);
  assert.deepEqual(h.read(log).map((e) => e.keys.length), [1, 1, 1]);
  assert.equal(log[0].keys.length, 0, 'the log itself is not changed');
});

test('history: a new try shows up, an undone one goes, the same list is reused until a change', () => {
  const h = liveHistory(), log = [run(1)];
  assert.equal(h.read(log), log, 'empty archive: the log itself');
  h.load([run(0)]);
  const a = h.read(log);
  assert.equal(h.read(log), a);
  log.push(run(2));
  assert.deepEqual(h.read(log).map((e) => e.id), ['r0', 'r1', 'r2']);
  h.drop(['r0']);
  assert.deepEqual(h.read(log).map((e) => e.id), ['r1', 'r2']);
});

test('history: a full log that trims keeps the key of the cache moving', () => {
  const h = liveHistory();
  h.load([run(0)]);
  const log = Array.from({ length: MAX_RUNS }, (_, i) => run(i + 1));
  const n = h.read(log).length;
  log.push(run(MAX_RUNS + 1)); log.shift();
  h.add([log[log.length - 1]]);
  assert.equal(log.length, MAX_RUNS);
  assert.equal(h.read(log).length, n, 'one in, one out of the log: the archive-only row stays');
  assert.equal(h.read(log).at(-1).id, 'r' + (MAX_RUNS + 1));
});

test('lost tries: newer than the newest own try, not another device, not already there', () => {
  const log = [run(1), run(5, { id: 'other' })], arc = [run(0), run(1), run(2), run(3, { id: 'far' }), run(4)];
  assert.deepEqual(lostTries(arc, log, new Set(['other', 'far'])).map((e) => e.id), ['r2', 'r4']);
  assert.deepEqual(lostTries(arc, [...log, run(2), run(4)], new Set(['other', 'far'])), []);
});

test('restored tries count as when they were played', () => {
  const live = emptyProgress(), back = emptyProgress();
  const res = (t) => ({ hands: 'R', mode: 'notes', errs: 0, ms: 20000, tempo: 60, keys: [[0, 64, 1, 0]], t });
  for (let i = 0; i < 3; i++) recordRun(live, 'ode', '0-4', res(), T + i * 60000);
  const tries = live.log.map((e, i) => ({ ...e, id: 'k' + i }));
  assert.equal(restoreTries(back, tries), 3);
  assert.deepEqual(back.songs, live.songs);
  assert.deepEqual(back.log.map(attemptId), ['k0', 'k1', 'k2']);
});

test('practice time: only what the saved sessions do not cover is added', () => {
  const s = { a: T, b: T + 60000, ms: 60000, keys: 10, tasks: 0, runs: 1 };
  const data = { sessions: [{ ...s }] };
  const covered = run(0, { t: T + 30000 }), near = run(0, { id: 'n', t: T + 100000, ms: 20000 }), far = run(0, { id: 'f', t: T + 3600000, ms: 30000 });
  assert.equal(recoverTime(data, [covered, near, far]), 40000 + 30000);
  assert.equal(data.sessions.length, 2);
  assert.equal(data.sessions[0].b, T + 100000);
  assert.equal(data.sessions[0].ms, 100000);
  assert.equal(recoverTime(data, [covered, near, far]), 0, 'a second time adds nothing');
  assert.equal(dayStats(data.sessions, 0).reduce((n, d) => n + d.ms, 0), 130000);
});
