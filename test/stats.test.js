import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createMatcher, makeTask, recordAnswer, emptyData, logAttempt, attemptEntry, fullStats, fullStatsJSON,
  parseBackup, mergeData, saveData, MAX_LOG,
} from '../js/engine/index.js';

// Play one task the way the UI does and log it.
function play(data, key, presses, shownAt, now) {
  const task = makeTask(key, {}, () => 0);
  const m = createMatcher();
  m.startTask(task, []);
  const wrong = [];
  let r;
  for (const [t, midi, on] of presses) {
    r = on ? m.press(midi, t, 80) : m.release(midi, t);
    if (r.type === 'wrong') wrong.push(r.id);
  }
  const res = { ms: presses[presses.length - 1][0] - shownAt, errs: m.errs, hints: 0, wrong };
  recordAnswer(data.items, key, res, now);
  logAttempt(data, attemptEntry({ task, res, trace: m.trace, shownAt, now, mode: 'practice' }));
  return r;
}

test('matcher trace records every key event with velocity and result', () => {
  const m = createMatcher();
  m.start({ ids: [4], exact: false, neutral: [] }, [60]);
  m.release(60, 5);
  m.press(65, 10, 90);
  m.release(65, 20);
  m.press(64, 30, 70);
  assert.deepEqual(m.trace, [[5, 60, 0, 'ghost'], [10, 65, 90, 'wrong'], [20, 65, 0, 'release'], [30, 64, 70, 'done']]);
});

test('attempt entry: what was expected, played, wrong, timing', () => {
  const data = emptyData();
  const r = play(data, 'note:5', [[1100, 64, 1], [1200, 64, 0], [1900, 65, 1]], 1000, 5000);
  assert.equal(r.type, 'done');
  assert.equal(data.log.length, 1);
  assert.deepEqual(data.log[0], {
    t: 5000, kind: 'note', key: 'note:5', mode: 'practice', exp: [[5]], exact: 0, ms: 900, errs: 1, hints: 0,
    skip: 0, first: 0, wrong: [4], keys: [[100, 64, 80, 'wrong'], [200, 64, 0, 'release'], [900, 65, 80, 'done']],
  });
});

test('full stats: fields described, engine rules, summary, items enriched', () => {
  const data = emptyData();
  play(data, 'note:0', [[1500, 60, 1]], 1000, 10);
  play(data, 'note:0', [[1300, 60, 1]], 1000, 20);
  play(data, 'chord:major:C', [[2000, 60, 1], [2010, 64, 1], [2020, 67, 1]], 1000, 30);
  data.rounds.push({ t: 40, kind: 'note', n: 2, ok: 2, med: 400 });
  const s = fullStats(data, { settings: { blackNames: 'both' }, version: '0.1.0', now: 50 });
  assert.equal(s.format, 'piano-full-stats');
  for (const k of ['about', 'engine', 'items', 'rounds', 'log', 'summary']) assert.ok(s.fields[k]);
  assert.equal(s.engine.fastMs.note, 3000);
  assert.equal(s.engine.chordWindowMs, 250);
  assert.deepEqual(s.settings, { blackNames: 'both' });
  assert.deepEqual(s.summary.note, { attempts: 2, accuracy: 1, medianMs: 400, medianFirstMs: 400, errsPerAttempt: 0 });
  assert.equal(s.summary.chord.attempts, 1);
  assert.equal(s.items['note:0'].label, 'C');
  assert.equal(s.items['note:0'].accuracy, 1);
  assert.equal(typeof s.items['chord:major:C'].weight, 'number');
  assert.equal(s.log.length, 3);
  assert.equal(JSON.parse(fullStatsJSON(data, { now: 50 })).log.length, 3);
});

test('full stats file also restores as a backup, log included', () => {
  const data = emptyData();
  play(data, 'note:0', [[1500, 60, 1]], 1000, 10);
  const back = parseBackup(fullStatsJSON(data, { now: 50 }));
  assert.deepEqual(back.items, data.items);
  assert.deepEqual(back.log, data.log);
  const merged = mergeData(emptyData(), back).data;
  assert.equal(merged.log.length, 1);
  assert.equal(mergeData(merged, back).data.log.length, 1); // no duplicates
});

test('log is capped, and a full storage drops old log entries before giving up', () => {
  const data = emptyData();
  for (let i = 0; i < MAX_LOG + 10; i++) logAttempt(data, { t: i, key: 'note:0', kind: 'note' });
  assert.equal(data.log.length, MAX_LOG);
  assert.equal(data.log[0].t, 10);
  let calls = 0;
  const tight = { setItem: (k, v) => { calls++; if (v.length > 50000) throw new Error('quota'); } };
  assert.equal(saveData(tight, data), true);
  assert.ok(calls > 1 && data.log.length < MAX_LOG && data.log.length > 0);
  assert.equal(data.log[data.log.length - 1].t, MAX_LOG + 9); // newest kept
});
