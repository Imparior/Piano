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
  assert.deepEqual(s.summary.note, { attempts: 2, accuracy: 1, medianMs: 400, medianFirstMs: 400, errsPerAttempt: 0, independent: 2, indAccuracy: 1 });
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
  assert.equal(saveData(tight, data), 'cut', 'saved, but not silently');
  assert.ok(calls > 1 && data.log.length < MAX_LOG && data.log.length > 0);
  assert.equal(data.cut.n, MAX_LOG - data.log.length, 'the data says how many entries were dropped');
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
  // sessions: a pause over 2 min starts a new one; only his input (keys, taps) moves the clock (0.35.0)
  const d = emptyData();
  const dev = { w: 882, h: 690, land: true, os: 'android', app: true };
  touchSession(d, 1000, 'key', { dev, in: 'Roland FP-10' });
  touchSession(d, 41000, 'tap');
  touchSession(d, 61000, 'task');
  const s = touchSession(d, 61000 + SESSION_GAP, 'run'); // recorded by a drill on its own: counted, no time, no new session
  assert.deepEqual([s.ms, s.keys, s.tasks, s.runs, s.in, s.b], [40000, 1, 1, 1, 'Roland FP-10', 41000]);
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
  assert.deepEqual(f.days, [{ day: '1970-01-01', ms: 40000, sessions: 2, keys: 2, tasks: 1, runs: 1, n: null, ok: null, lessons: 0, estMs: 0, pianoMs: 0, splitMs: 40000 }]);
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
  const { SHCHEDRYK } = await import('./shchedryk-v1.js');
  const songs = [SHCHEDRYK], prog = E.emptyProgress(), DAY = 86400000;
  let p = E.pathState({ items: {}, prog, songs });
  assert.equal(p.cur, 0);
  assert.deepEqual(p.stages.map((s) => s.state), ['now', 'later', 'later', 'later', 'later', 'later']);
  const items = {};
  for (const pc of [0, 2, 4, 5, 7, 9, 11]) items['note:' + pc] = { n: 5, first: 5, err: 0, hints: 0, streak: 5, avg: 1500, last: 1, box: 2, conf: {}, ind: { n: 5, first: 5, last: 1 } };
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

test('0.9.0 practice report: total time, days with answers and lessons, week, streak, summer-time offset', async () => {
  const { practiceReport, dayOf, dayLabel } = await import('../js/engine/index.js');
  const H = 3600000, DAY = 86400000;
  const base = DAY * 20; // 20 days after 1970-01-01, midnight UTC
  const data = {
    sessions: [
      { a: base + 2 * H, b: base + 3 * H, ms: 40 * 60000, keys: 100, tasks: 30, runs: 1 },
      { a: base + 5 * H, b: base + 5 * H, ms: 5 * 60000, keys: 10, tasks: 0, runs: 2 },
      { a: base - DAY + 9 * H, b: base - DAY + 10 * H, ms: 20 * 60000, keys: 50, tasks: 10, runs: 0 },
      { a: base - 9 * DAY + 9 * H, b: base - 9 * DAY + 10 * H, ms: 15 * 60000, keys: 5, tasks: 5, runs: 0 },
    ],
    rounds: [{ t: base + 2.5 * H, n: 20, ok: 15 }, { t: base + 2.7 * H, n: 10, ok: 10 }, { t: base - 9 * DAY + 9.5 * H, n: 5, ok: 4 }],
    lessons: [{ t: base + 2.9 * H }],
  };
  const r = practiceReport(data, base + 6 * H, 0);
  assert.equal(r.totalMs, 80 * 60000);
  assert.equal(r.sessions, 4);
  assert.equal(r.activeDays, 3);
  assert.equal(r.since, dayLabel(20 - 9));
  assert.equal(r.weekMs, 65 * 60000); // today + yesterday; the day 9 days ago is out
  assert.equal(r.streak, 2); assert.equal(r.today, true);
  assert.deepEqual(r.days.map((d) => d.day), [dayLabel(20), dayLabel(19), dayLabel(11)]); // newest first
  assert.deepEqual(r.days[0], { day: dayLabel(20), ms: 45 * 60000, sessions: 2, keys: 110, tasks: 30, runs: 3, n: 30, ok: 25, lessons: 1, estMs: 0, pianoMs: 45 * 60000, splitMs: 45 * 60000 }); // sessions without pms count as piano (Viktor 2026-12-12)
  assert.equal(r.days[1].n, null); assert.equal(r.days[1].ok, null);
  // nothing yet
  const e = practiceReport({ sessions: [], rounds: [], lessons: [] }, base, 0);
  assert.deepEqual([e.totalMs, e.since, e.activeDays, e.streak, e.days.length], [0, null, 0, 0, 0]);
  // a round on a day without a session still gets its own day; time stays 0
  const only = practiceReport({ sessions: [], rounds: [{ t: base + H, n: 4, ok: 3 }] }, base + 2 * H, 0);
  assert.equal(only.days[0].ms, 0); assert.equal(only.days[0].n, 4);
  // local time: 11:30 PM New York (UTC-5 in winter) belongs to that evening's date; offset may be a function
  const t = Date.UTC(2026, 11, 9, 4, 30); // 2026-12-09 04:30 UTC = Dec 8, 11:30 PM EST
  assert.equal(dayLabel(dayOf(t, 300)), '2026-12-08');
  assert.equal(dayLabel(dayOf(t, () => 300)), '2026-12-08');
  const sum = Date.UTC(2026, 6, 10, 3, 30); // summer: UTC-4, 11:30 PM Jul 9
  assert.equal(dayLabel(dayOf(sum, (x) => (x < Date.UTC(2026, 10, 1) ? 240 : 300))), '2026-07-09');
});

test('0.10.1 backfill: old answers, rounds and song runs become estimated sessions; real sessions stay; merge does not double', async () => {
  const { estimateSessions, backfillSessions, practiceReport, mergeData, emptyData, loadData, saveData, SESSION_GAP } = await import('../js/engine/index.js');
  const MIN = 60000, H = 3600000, D = 86400000, base = D * 30;
  const ans = (t, ms = 4000) => ({ t, ms, key: 'note:0' });
  const d = emptyData();
  // evening 1: answers every ~10 s for 10 minutes, then 5 min pause, then a song run of 3 min (ms) and a round
  for (let i = 0; i <= 60; i++) d.log.push(ans(base + 20 * H + i * 10000));
  const runEnd = base + 20 * H + 10 * MIN + 5 * MIN + 3 * MIN;
  const runs = [{ t: runEnd, ms: 3 * MIN }, { t: runEnd + 20000, ms: 15000, ab: 1 }];
  d.rounds.push({ t: base + 20 * H + 10 * MIN, n: 60, ok: 50 });
  // a real session on the next day, plus an answer inside it: must not be estimated again
  d.sessions.push({ a: base + D + 19 * H, b: base + D + 19.5 * H, ms: 30 * MIN, keys: 50, tasks: 5, runs: 0 });
  d.log.push(ans(base + D + 19.2 * H));
  const est = estimateSessions(d, runs);
  assert.equal(est.length, 2);
  assert.ok(est.every((s) => s.est === 1));
  assert.equal(est[0].a, base + 20 * H - 4000);                // first answer began 4 s before it was logged
  assert.equal(est[0].b, base + 20 * H + 10 * MIN);            // last answer of the first stretch
  assert.equal(est[0].ms, 10 * MIN + 4000);
  assert.equal(est[0].tasks, 61);
  assert.equal(est[1].runs, 1);                                // the abandoned run is activity but not a finished run
  assert.equal(est[1].ms, 3 * MIN + 20000);                    // 3 min run, then 20 s later the abandoned run (end of stretch)
  assert.equal(backfillSessions(d, runs), 2);
  assert.equal(d.est, 1);
  assert.equal(backfillSessions(d, runs), 0);                  // once only
  assert.equal(d.sessions.length, 3);
  // survives save and load; the report marks it as an estimate
  const store = { v: null, getItem() { return this.v; }, setItem(k, v) { this.v = v; } };
  saveData(store, d);
  const back = loadData(store);
  assert.equal(back.est, 1); assert.equal(back.sessions.filter((s) => s.est).length, 2);
  const r = practiceReport(back, base + 2 * D, 0);
  assert.equal(r.estimatedMs, est[0].ms + est[1].ms);
  assert.equal(r.totalMs, est[0].ms + est[1].ms + 30 * MIN);
  const day1 = r.days.find((x) => x.day === '1970-01-31');
  assert.ok(day1.estMs > 0 && day1.n === 60 && day1.tasks === 61);
  // merging the same data again, or a device that estimated the same days, adds nothing; an estimate under a real session goes
  assert.equal(mergeData(back, back).data.sessions.length, 3);
  const other = JSON.parse(JSON.stringify(back)); other.sessions[0].a += 5000; other.sessions[0].b += 5000;
  assert.equal(mergeData(back, other).data.sessions.filter((s) => s.est).length, 2);
  assert.equal(mergeData(emptyData(), back).data.est, undefined); // the flag follows the local data, not the backup
  const loc = emptyData(); loc.est = 1; loc.sessions.push({ a: est[0].a + MIN, b: est[0].a + 2 * MIN, ms: MIN, keys: 3, tasks: 0, runs: 0 });
  const mg = mergeData(loc, back).data;
  assert.equal(mg.sessions.filter((s) => s.est).length, 1);   // the estimate that the real session covers is not added
  // nothing saved -> nothing estimated, flag still set
  const none = emptyData(); assert.equal(backfillSessions(none, []), 0); assert.equal(none.est, 1);
});

// 0.22.5, check thread: drill entries have no first / errs / ms, the summary read them as 0 % right with NaN errors
test('full stats: drill runs are summed by their own numbers', async () => {
  const { fullStats, emptyData } = await import('../js/engine/index.js');
  const d = emptyData();
  d.log.push({ t: 1, kind: 'drill', key: 'pat:quarters', mode: 'pattern', bpm: 60, n: 24, ok: 23, pass: 1 }, { t: 2, kind: 'drill', key: 'shift:pos', mode: 'shift', bpm: 40, n: 16, ok: 12 },
    { t: 3, kind: 'note', key: 'note:0', ms: 900, errs: 0, first: 1 });
  const warm = JSON.parse(JSON.stringify(fullStats({ ...emptyData(), log: [...d.log, { t: 4, kind: 'drill', key: 'change:C>G', n: 8, ok: 8, dep: ['easy'] }] }, { version: 't' }))).summary.drill;
  assert.equal(warm.runs, 3); assert.equal(warm.counted, 2, 'a warm-up round of the chord changes (dep easy, 0.22.4) is a run, not a counted one');
  const s = JSON.parse(JSON.stringify(fullStats(d, { version: 't' }))).summary;
  assert.deepEqual(s.drill, { runs: 2, counted: 2, units: 40, ok: 35, share: 0.875, passed: 1 });
  assert.equal(s.note.accuracy, 1);
});

test('0.25.0 piano time apart from app time: only real piano keys, gaps up to 1 min; old sessions count as piano (0.35.0)', async () => {
  const { touchSession, practiceReport, PIANO_GAP, SESSION_GAP, fullStats, emptyData, parseBackup } = await import('../js/engine/index.js');
  const d = { sessions: [] };
  const t0 = 1e12;
  touchSession(d, t0, 'tap'); // browsing: app time
  touchSession(d, t0 + 30000, 'pkey'); // first piano key: nothing before it is piano time
  touchSession(d, t0 + 40000, 'pkey'); // +10 s piano
  touchSession(d, t0 + 50000, 'key'); // on-screen key: no piano time, does not break the piano stretch
  touchSession(d, t0 + 60000, 'pkey'); // +20 s piano
  touchSession(d, t0 + 100000, 'tap'); touchSession(d, t0 + 140000, 'task'); // letter buttons; the answer itself adds no time
  touchSession(d, t0 + 180000, 'pkey'); // 80 s after his last input > ACTIVE_GAP: no time at all; 120 s after the last piano key: not piano time
  touchSession(d, t0 + 180000 + PIANO_GAP, 'pkey'); // exactly the limit counts
  const s = d.sessions[0];
  assert.equal(d.sessions.length, 1);
  assert.equal(s.ms, 100000 + PIANO_GAP);
  assert.equal(s.pms, 30000 + PIANO_GAP);
  assert.equal(s.pk, 5); assert.equal(s.keys, 6);
  // an old session (no pms) that goes on after the update stays unsplit
  const old = { sessions: [{ a: t0, b: t0, ms: 0, keys: 0, tasks: 0, runs: 0 }] };
  touchSession(old, t0 + 1000, 'pkey'); touchSession(old, t0 + 2000, 'pkey');
  assert.equal(old.sessions[0].pms, undefined);
  // report: sessions without the split (before 0.25.0, estimated) count as piano time (Viktor 2026-12-12)
  const H = 3600000, DAY = 86400000, base = DAY * 30;
  const data = { sessions: [
    { a: base + H, b: base + 2 * H, ms: 40 * 60000, keys: 1, tasks: 0, runs: 0, pk: 1, pms: 25 * 60000 },
    { a: base + 3 * H, b: base + 3 * H, ms: 10 * 60000, keys: 0, tasks: 5, runs: 0, pk: 0, pms: 0 }, // Read notes with buttons only
    { a: base + 0.5 * H, b: base + 0.6 * H, ms: 5 * 60000, keys: 9, tasks: 0, runs: 0 }, // before 0.25.0 the same day
    { a: base - 10 * DAY, b: base - 10 * DAY, ms: 20 * 60000, keys: 0, tasks: 3, runs: 0, est: 1, pms: 0 },
  ], rounds: [], lessons: [] };
  const r = practiceReport(data, base + 5 * H, 0);
  assert.deepEqual([r.totalMs, r.pianoMs, r.splitMs, r.oldMs, r.weekMs, r.weekPianoMs, r.weekSplitMs], [75, 50, 75, 25, 55, 30, 55].map((m) => m * 60000));
  assert.deepEqual([r.days[0].ms, r.days[0].pianoMs, r.days[0].splitMs], [55, 30, 55].map((m) => m * 60000));
  assert.deepEqual([r.days[1].pianoMs, r.days[1].splitMs], [20 * 60000, 20 * 60000]);
  const x = fullStats({ ...emptyData(), sessions: data.sessions }, { now: base + 5 * H, tzMin: 0 });
  assert.deepEqual([x.time.pianoMs, x.time.splitMs, x.time.oldMs], [50 * 60000, 75 * 60000, 25 * 60000]);
  assert.equal(x.days[x.days.length - 1].pianoMs, 30 * 60000);
  assert.equal(data.sessions[2].pms, undefined, 'stored sessions are not rewritten');
  // the export restores without its time block
  const back = parseBackup(JSON.stringify(x));
  assert.equal(back.time, undefined); assert.equal(back.sessions[0].pms, data.sessions[0].pms);
  assert.ok(SESSION_GAP > PIANO_GAP);
});

test('0.35.0 active time: idle app, drills on a timer and the background add no time', async () => {
  const { touchSession, sessionAway, ACTIVE_GAP, SESSION_GAP, PIANO_GAP, practiceReport } = await import('../js/engine/index.js');
  const t0 = 1e12, d = { sessions: [] };
  touchSession(d, t0, 'tap');
  touchSession(d, t0 + 20000, 'pkey');
  // open and distracted: a drill keeps recording misses on its timer for 10 min, nothing he does
  for (let t = 30000; t <= 600000; t += 5000) touchSession(d, t0 + t, 'task');
  const s = d.sessions[0];
  assert.equal(s.ms, 20000); assert.equal(s.b, t0 + 20000); assert.equal(d.sessions.length, 1);
  // back after 10 min: a new session, the time away is not counted
  touchSession(d, t0 + 620000, 'pkey');
  assert.equal(d.sessions.length, 2); assert.equal(d.sessions[1].ms, 0);
  // a pause just over ACTIVE_GAP (but under SESSION_GAP) counts nothing; one at the limit counts in full
  const e = { sessions: [] };
  touchSession(e, t0, 'key'); touchSession(e, t0 + ACTIVE_GAP + 1, 'tap'); touchSession(e, t0 + 2 * ACTIVE_GAP + 1, 'key');
  assert.equal(e.sessions.length, 1); assert.equal(e.sessions[0].ms, ACTIVE_GAP);
  assert.ok(ACTIVE_GAP < SESSION_GAP && ACTIVE_GAP >= PIANO_GAP);
  // background: the stretch to his next input is not counted, piano time too; then counting goes on
  const g = { sessions: [] };
  touchSession(g, t0, 'pkey'); touchSession(g, t0 + 10000, 'pkey');
  sessionAway(g);
  touchSession(g, t0 + 40000, 'pkey'); touchSession(g, t0 + 45000, 'pkey');
  assert.deepEqual([g.sessions[0].ms, g.sessions[0].pms, g.sessions[0].w], [15000, 15000, undefined]);
  // a lone tap is still not practice; an idle 'task' with no session opens one with no time
  const h = { sessions: [] };
  touchSession(h, t0, 'task');
  assert.equal(practiceReport(h, t0, 0).totalMs, 0);
});
