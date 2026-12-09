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
    listens: 0, again: 0, t1: 900, skip: 0, first: 0, wrong: [4], keys: [[100, 64, 80, 'wrong'], [200, 64, 0, 'release'], [900, 65, 80, 'done']],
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

test('0.5.0 stats: Listen is a hint, chord gaps, sessions, MIDI delay, days', async () => {
  const { answerTiming, touchSession, sessionLag, dayStats, dayStreak, SESSION_GAP, loadData, CHORD_SPAN_MS } = await import('../js/engine/index.js');
  // chord built key by key: gaps are logged and the item does not move up
  const task = makeTask('chord:major:C', {}, () => 0);
  const m = createMatcher({ windowMs: 250 });
  m.startTask(task, []);
  m.press(60, 2000); m.press(64, 3500); const r = m.press(67, 5200);
  assert.equal(r.type, 'done');
  const tm = answerTiming(m.trace, 1000, 3);
  assert.deepEqual(tm, { t1: 1000, gaps: [1500, 1700], span: 3200 });
  const e = attemptEntry({ task, res: { ms: 4200, errs: 0, hints: 1, listens: 1 }, trace: m.trace, shownAt: 1000, now: 9 });
  assert.deepEqual([e.listens, e.hints, e.first, e.t1, e.gaps], [1, 1, 0, 1000, [1500, 1700]]);
  const items = {};
  assert.ok(tm.span > CHORD_SPAN_MS);
  assert.equal(recordAnswer(items, 'chord:major:C', { ms: 4200, errs: 0, span: tm.span }, 10).box, 0); // still searching
  assert.equal(recordAnswer(items, 'chord:major:C', { ms: 2500, errs: 0, span: 600 }, 20).box, 1); // quick arpeggio counts
  // sessions: a pause over 2 min starts a new one; shorter pauses are active time
  const d = emptyData();
  const dev = { w: 882, h: 690, land: true, os: 'android', app: true };
  touchSession(d, 1000, 'key', { dev, in: 'Roland FP-10' });
  touchSession(d, 61000, 'task');
  const s = touchSession(d, 61000 + SESSION_GAP, 'run');
  assert.deepEqual([s.ms, s.keys, s.tasks, s.runs, s.in], [60000 + SESSION_GAP, 1, 1, 1, 'Roland FP-10']);
  touchSession(d, s.b + SESSION_GAP + 1, 'key');
  assert.equal(d.sessions.length, 2);
  sessionLag(s, 12.4); sessionLag(s, 30); sessionLag(s, 99999); sessionLag(s, NaN);
  assert.deepEqual(s.lag, { n: 2, sum: 42.4, max: 30, off: 1 });
  // sessions survive save, load and merge; the export has them and the day totals
  const store = { v: null, getItem() { return this.v; }, setItem(k, v) { this.v = v; } };
  saveData(store, d);
  assert.equal(loadData(store).sessions.length, 2);
  assert.equal(mergeData(emptyData(), d).data.sessions.length, 2);
  assert.equal(mergeData(d, d).data.sessions.length, 2);
  const f = fullStats(d, { tzMin: 0 });
  assert.equal(f.sessions.length, 2);
  assert.deepEqual(f.days, [{ day: '1970-01-01', ms: 60000 + SESSION_GAP, sessions: 2, keys: 2, tasks: 1, runs: 1 }]);
  assert.ok(f.fields.sessions && f.fields.days && f.engine.promoteGapMs && f.engine.chordSpanMs);
  assert.deepEqual(dayStats([{ a: 5 * 3600000, ms: 10 }], 300), [{ day: '1970-01-01', ms: 10, sessions: 1, keys: 0, tasks: 0, runs: 0 }]);
  const DAY = 86400000;
  assert.deepEqual(dayStreak([DAY * 10 + 5, DAY * 11 + 5, DAY * 12 + 5], DAY * 12 + 9), { days: 3, streak: 3, today: true });
  assert.deepEqual(dayStreak([DAY * 10 + 5, DAY * 11 + 5], DAY * 12 + 9), { days: 2, streak: 2, today: false });
  assert.deepEqual(dayStreak([DAY * 8], DAY * 12), { days: 1, streak: 0, today: false });
});

test('exact-octave, staff and progression items survive a reload (pitch: was dropped before 0.5.0)', async () => {
  const { loadData } = await import('../js/engine/index.js');
  const d = emptyData();
  for (const k of ['pitch:60', 'staff:67', 'prog:C', 'note:0']) recordAnswer(d.items, k, { ms: 900, errs: 0 });
  const store = { v: null, getItem() { return this.v; }, setItem(k, v) { this.v = v; } };
  saveData(store, d);
  assert.deepEqual(Object.keys(loadData(store).items).sort(), ['note:0', 'pitch:60', 'prog:C', 'staff:67']);
});

test('path and session plan', async () => {
  const E = await import('../js/engine/index.js');
  const { SHCHEDRYK } = await import('../js/songs/shchedryk.js');
  const songs = [SHCHEDRYK], prog = E.emptyProgress(), DAY = 86400000;
  let p = E.pathState({ items: {}, prog, songs });
  assert.equal(p.cur, 0);
  assert.deepEqual(p.stages.map((s) => s.state), ['now', 'later', 'later', 'later', 'later', 'later']);
  const items = {};
  for (const pc of [0, 2, 4, 5, 7, 9, 11]) items['note:' + pc] = { n: 5, first: 5, err: 0, hints: 0, streak: 5, avg: 1500, last: 1, box: 2, conf: {} };
  p = E.pathState({ items, prog, songs });
  assert.deepEqual([p.cur, p.stages[0].state, p.stages[0].got], [1, 'done', 7]);
  // first day: no check block; drills, song (Notes first), finish
  let plan = E.planSession({ items, prog, songs, now: DAY * 100 });
  assert.deepEqual(plan.map((b) => b.id), ['drills', 'song', 'finish']);
  assert.deepEqual([plan[1].from, plan[1].to, plan[1].hands, plan[1].mode, plan[2].mode, plan[2].metro], [0, 4, 'R', 'notes', 'rhythm', true]);
  // a run yesterday: today starts with a check of that phrase without hints
  E.recordRun(prog, SHCHEDRYK.id, '0-4', { hands: 'R', errs: 0, ms: 1, mode: 'notes', keys: [] }, DAY * 100 + 5);
  plan = E.planSession({ items, prog, songs, now: DAY * 101 + 5 });
  assert.deepEqual(plan.map((b) => b.id), ['check', 'drills', 'song', 'finish']);
  assert.deepEqual([plan[0].hands, plan[0].mode, plan[0].hide], ['R', 'notes', true]);
  assert.equal(E.planSession({ items, prog, songs, now: DAY * 100 + 9 })[0].id, 'drills'); // same day: nothing to check yet
});
