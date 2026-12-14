// Progression engine (plan "Song practice upgrade", thread A): depth, stops, stages, eye holds, transitions, insights.
// The four scenarios of section 5 of Viktor's brief (2026-12-13) are the required cases: Shchedryk bars 21-24
// (range '20-24', 19 steps with the right hand or both hands, 16 with the left).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';
import { bars, sliceNotes, steps as songSteps } from '../js/engine/song.js';
import { readAttempt, bucketKey, MASTERY, songHash } from '../js/engine/attempts.js';
import { readSong, buckets, bucketStats, barStatus, trouble, transitions, insights, inferStages, afterSwitch } from '../js/engine/mastery.js';
import { emptyProgress, recordRun, logAbandoned } from '../js/engine/songprogress.js';

const SONG = SHCHEDRYK, BS = bars(SONG), RANGE = '20-24';
const T0 = Date.UTC(2026, 11, 13, 23, 0); // Dec 13, 6 PM Florida time
const MIN = 60000, H = 3600000;
const stepsOf = (hands) => songSteps(sliceNotes(SONG, 20, 24, hands, BS));

// One Learn run as the song screen logs it. o = { hands, reached (steps accepted; default all = finished), ms (total),
// wrongAt: [step] (a slip before the right key), prep: { [step]: ms } (the pause before that step), stopWrong (a wrong key
// right before the stop), hints: rows, names, stage, t }.
function run(o) {
  const hands = o.hands || 'R', st = stepsOf(hands), n = st.length;
  const reached = o.reached ?? n, done = reached >= n;
  const fixed = Object.entries(o.prep || {}).filter(([i]) => +i < reached).reduce((s, [, v]) => s + v, 0);
  const free = Math.max(1, reached - 1 - Object.keys(o.prep || {}).filter((i) => +i > 0 && +i < reached).length);
  const gap = o.ms != null ? Math.max(100, Math.round((o.ms - fixed - 300) / free)) : 500;
  const keys = [];
  let t = 0;
  for (let i = 0; i < reached; i++) {
    if (i > 0) t += (o.prep && o.prep[i] != null ? o.prep[i] : gap);
    const s = st[i];
    if ((o.wrongAt || []).includes(i)) { keys.push([t, s.ids[s.ids.length - 1] + 1, 60, 120, s.t, 0]); t += 200; }
    s.ids.forEach((m, j) => keys.push([t + j * 8, m, 60, 250, s.t, 1]));
  }
  if (!done && o.stopWrong) { t += 400; const s = st[reached]; keys.push([t, s.ids[s.ids.length - 1] + 2, 60, 120, s.t, 0]); }
  const errs = (o.wrongAt || []).filter((i) => i < reached).length + (!done && o.stopWrong ? 1 : 0);
  const e = { t: o.t, song: 'shchedryk', range: RANGE, hands, mode: 'notes', hide: false, metro: false, loop: false, tempo: 100, bpm: 84, ms: o.ms != null ? o.ms : t + 300, keys, errs, src: 'free', arr: songHash(SONG) };
  if (!done) Object.assign(e, { ab: 1, bar: BS.findIndex((b) => st[reached].t < b.t + b.len - 1e-6), step: reached, steps: n, end: o.end || 'stopped' });
  if (o.names) e.names = o.names;
  if (o.hints) e.hints = o.hints;
  if (o.stage) e.stage = o.stage;
  return e;
}
const at = (i) => T0 + i * MIN;
const statsOf = (log, hands, opts = {}) => {
  const list = readSong(log, SONG);
  const bk = [...buckets(list)].find(([k, xs]) => xs[0].hands === hands);
  return { list, bk: bk ? bk[1] : [], st: bk ? bucketStats(bk[1], { others: list, ...opts }) : null };
};

// Section 5, scenario 1: right hand, 6 stops, then 1 mistake 11.8 s, 0 / 10.4, 0 / 8.2, 0 / 8.6.
const RH_STOPS = [2, 5, 3, 7, 4, 9];
const rhLog = () => [
  ...RH_STOPS.map((r, i) => run({ hands: 'R', reached: r, stopWrong: true, t: at(i) })),
  run({ hands: 'R', ms: 11800, wrongAt: [8], t: at(7) }),
  run({ hands: 'R', ms: 10400, t: at(8) }),
  run({ hands: 'R', ms: 8200, t: at(9) }),
  run({ hands: 'R', ms: 8600, t: at(10) }),
];

test('section 5, right hand: 4 finished in a row after 6 stops, last 3 clean, 11.8 s to 8.6 s', () => {
  const { bk, st } = statsOf(rhLog(), 'R');
  assert.equal(bk.length, 10);
  assert.deepEqual(bk.map((a) => a.stage), [...Array(6).fill('explore'), ...Array(4).fill('practice')], 'stops before the first finished run are the first look');
  assert.ok(bk.every((a) => a.stageInferred));
  assert.deepEqual(bk.slice(0, 6).map((a) => [a.reached, a.stopErr, a.empty]), RH_STOPS.map((r) => [r, true, false]));
  assert.deepEqual(st.row, { done: 4, stopsBefore: 6, clean: 3 });
  assert.deepEqual([st.time.first, st.time.last, st.time.pct], [11800, 8600, -27]);
  assert.equal(st.completed, 4, 'level counts the 4 finished practice runs');
  assert.equal(st.abandoned, 6, 'the stops stay in the history');
  assert.deepEqual(st.gates.level, { need: 5, have: 4, ok: false });
  assert.deepEqual(st.gates.time, { need: 3, have: 4, ok: true });
  assert.equal(st.streak, 3);
  assert.equal(st.window.length, 10);
  assert.deepEqual(st.window.map((w) => w.done), [...Array(6).fill(false), ...Array(4).fill(true)]);
  assert.deepEqual(st.snapshots.first, { n: 3, done: 0, problem: null, ms: null, depth: Math.round(((2 + 5 + 3) / 3 / 19) * 100) / 100 });
  const lines = insights(st, transitions(bk, SONG), null);
  assert.equal(lines[0].code, 'row');
  assert.equal(lines[0].text, '4 finished in a row after 6 stops, last 3 clean, 11.8 s to 8.6 s');
  // the first look stays in the history: the stop spots are where the runs ended
  const tr = trouble(readSong(rhLog(), SONG), SONG, { hands: 'R' });
  assert.equal(tr.restartSpots.reduce((s, x) => s + x.n, 0), 6);
  assert.ok(tr.restartSpots.every((x) => x.err === x.n));
});

// Section 5, scenario 2: after the other hand, the right hand again: a stop with a mistake, 1 mistake 9.7 s, 0 / 8.3 s.
test('section 5, after a hand switch: back to the earlier level in 2 finished tries', () => {
  const log = [
    ...rhLog(),
    run({ hands: 'L', ms: 9000, wrongAt: [3], t: at(12) }),
    run({ hands: 'L', ms: 8000, t: at(13) }),
    run({ hands: 'R', reached: 4, stopWrong: true, t: at(15) }),
    run({ hands: 'R', ms: 9700, wrongAt: [11], t: at(16) }),
    run({ hands: 'R', ms: 8300, t: at(17) }),
  ];
  const { st, list, bk } = statsOf(log, 'R');
  assert.equal(stepsOf('L').length, 16);
  assert.deepEqual(st.afterSwitch.level, { problem: 0, ms: Math.round((10400 + 8200 + 8600) / 3) });
  assert.equal(st.afterSwitch.n, 2);
  assert.equal(st.afterSwitch.of, 2);
  assert.ok(st.afterSwitch.other.includes('|L|'));
  assert.deepEqual(afterSwitch(bk, list), st.afterSwitch);
  const lines = insights(st, [], null).map((x) => x.text);
  assert.ok(lines.includes('Back to the earlier level 2 tries after other hands'), lines.join(' / '));
  // the first difficulties are still there: the first 3 attempts were stops
  assert.equal(st.snapshots.first.done, 0);
  assert.equal(st.attempts, 13);
});

// Section 5, scenario 3: both hands, steps reached of 19: 1, 0, 4, 3, 5, 5, 6, 12 (no finished run);
// scenario 4: the pause before bar 22 fell from 19.2 s to 7.9 s.
const bothLog = () => [1, 0, 4, 3, 5, 5, 6, 12].map((r, i) => run({
  hands: 'B', reached: r, stopWrong: r !== 0, t: at(30 + i * 2), ms: r === 0 ? 900 : undefined,
  prep: r === 6 ? { 5: 19200 } : r === 12 ? { 5: 7900 } : undefined,
}));

test('section 5, both hands: depth rises 1 0 4 3 5 5 6 12 of 19, max 12 after 6, the 0-step start is empty', () => {
  const { bk, st } = statsOf(bothLog(), 'B');
  assert.equal(stepsOf('B').length, 19);
  assert.deepEqual(bk.map((a) => a.reached), [1, 0, 4, 3, 5, 5, 6, 12]);
  assert.deepEqual(bk.map((a) => a.empty), [false, true, false, false, false, false, false, false]);
  assert.equal(st.depth.steps, 19);
  assert.deepEqual(st.depth.series, [1, 4, 3, 5, 5, 6, 12]);
  assert.equal(st.depth.dir, 'up');
  assert.deepEqual([st.depth.max, st.depth.prevMax, st.depth.newMax], [12, 6, true]);
  assert.deepEqual(st.completion, { done: 0, tries: 7, share: 0, empty: 1 });
  assert.equal(st.completed, 0);
  assert.equal(st.row.done, 0);
  assert.deepEqual(st.gates.depth, { need: 4, have: 7, ok: true });
  assert.equal(st.window[1].empty, true);
  const tr = transitions(bk, SONG);
  const seam = tr.find((x) => x.hands === 'B' && x.bar === 21 && x.seam);
  assert.ok(seam, 'the step into bar 22 is a transition');
  assert.deepEqual([seam.n, seam.first, seam.latest, seam.pct], [2, 19200, 7900, -59]);
  const lines = insights(st, tr, null).map((x) => x.text);
  assert.deepEqual(lines, ['12 of 19 steps, best before 6; no full run yet', 'Pause before bar 22: 19.2 s to 7.9 s (59 % shorter)']);
});

test('an empty start is neither a try nor a fail; a stop with a wrong key just before it is marked', () => {
  const st = stepsOf('R');
  const empty = readAttempt(run({ hands: 'R', reached: 0, ms: 800, t: T0 }), { song: SONG });
  assert.deepEqual([empty.reached, empty.depth, empty.empty, empty.stopErr, empty.end], [0, 0, true, false, 'stopped']);
  const one = readAttempt(run({ hands: 'R', reached: 1, ms: 1500, t: T0 }), { song: SONG });
  assert.equal(one.empty, true, '1 step, no wrong key, under 3 s');
  const slow = readAttempt(run({ hands: 'R', reached: 1, ms: 4000, t: T0 }), { song: SONG });
  assert.equal(slow.empty, false);
  const bad = readAttempt(run({ hands: 'R', reached: 1, stopWrong: true, t: T0 }), { song: SONG });
  assert.deepEqual([bad.empty, bad.stopErr], [false, true]);
  const fe = readAttempt(run({ hands: 'R', wrongAt: [7], t: T0 }), { song: SONG });
  assert.deepEqual([fe.firstErr, fe.depth, fe.reached, fe.steps], [7, 1, st.length, st.length]);
  const rs = readAttempt({ ...run({ hands: 'R', reached: 3, stopWrong: true, t: T0 }), end: 'restarted' }, { song: SONG });
  assert.equal(rs.end, 'restarted');
});

test('prep and chord spread are apart: 8 s before a chord pressed 20 ms apart is a long prep, not a spread chord', () => {
  const e = run({ hands: 'B', prep: { 5: 8000 }, t: T0 });
  const ks = e.keys.filter((k) => k[4] === 63); // step 5: G3 D4 + D5, three keys
  ks.forEach((k, j) => { k[0] = ks[0][0] + j * 10; });
  const A = readAttempt(e, { song: SONG });
  const ev = A.events.find((x) => x.beat === 63);
  assert.equal(ev.prep, 8000);
  assert.equal(ev.spread, 20);
  assert.equal(ev.db, 0.5);
  const one = A.events.find((x) => x.beat === 62.5);
  assert.equal(one.spread, null, 'one key: no spread');
  const spreadRun = (i) => { const r = run({ hands: 'B', t: T0 + i * MIN }); const k = r.keys.filter((x) => x[4] === 63); k[2][0] = k[0][0] + 200; return r; };
  const tr = trouble(readSong([spreadRun(1), spreadRun(2)], SONG), SONG, { hands: 'B' });
  assert.deepEqual(tr.chords.map((c) => [c.bar, c.beat, c.n, c.spread]), [[21, 1, 2, 200]]);
});

test('notes with wrong keys in 2 of the last 5 attempts that reached them; hesitation beats', () => {
  const log = [0, 1, 2, 3, 4].map((i) => run({ hands: 'R', wrongAt: i % 2 ? [9] : [], t: at(i) }));
  const tr = trouble(readSong(log, SONG), SONG, { hands: 'R' });
  const st = stepsOf('R');
  assert.deepEqual(tr.notes.map((x) => [x.midi, x.at, x.n, x.of]), [[st[9].ids[0], st[9].t, 2, 5]]);
  assert.deepEqual([tr.notes[0].bar, tr.notes[0].beat], [21, 3.5]);
  const slow = [0, 1, 2].map((i) => run({ hands: 'R', prep: i ? { 9: 5000 } : {}, t: at(i) }));
  const tr2 = trouble(readSong(slow, SONG), SONG, { hands: 'R' });
  assert.deepEqual(tr2.hesBeats.map((x) => [x.bar, x.beat, x.n]), [[21, 3.5, 2]]);
});

test('eye holds: counted per attempt, steps played while open, first key after, share without letters', () => {
  const e = run({ hands: 'R', names: 'hold', t: T0 });
  const t3 = e.keys.find((k) => k[4] === stepsOf('R')[3].t)[0];
  e.hints = [[t3 - 100, 600, 20, 3, 3, [77], 'R']]; // open from just before step 3 for 600 ms
  const A = readAttempt(e, { song: SONG });
  assert.deepEqual([A.names, A.hintN, A.hintMs, A.hintSteps, A.free], ['hold', 1, 600, 2, false]); // steps 3 and 4 (500 ms gap)
  assert.equal(A.hintAfter.length, 1);
  assert.equal(A.hintAfter[0].right, true);
  assert.equal(A.noHintShare, Math.round((17 / 19) * 1000) / 1000);
  assert.equal(A.clean, true, 'a hold is no mistake');
  const none = readAttempt(run({ hands: 'R', names: 'hold', hints: [], t: T0 }), { song: SONG });
  assert.deepEqual([none.hintN, none.noHintShare, none.free], [0, 1, true]);
  const old = readAttempt(run({ hands: 'R', t: T0 }), { song: SONG });
  assert.deepEqual([old.names, old.hints, old.noHintShare, old.free], ['unknown', null, null, true]);
  const tr = trouble(readSong([e], SONG), SONG, { hands: 'R' });
  assert.deepEqual(tr.hintSpots, [{ bar: 20, beat: 3, n: 1 }]);
  const st = bucketStats([A, none, old]);
  assert.deepEqual([st.hints.known, st.hints.unknown, st.hints.perTry], [2, 1, 0.5]);
});

test('Consistent needs clean runs without the eye; explore runs never count for a status', () => {
  const day = (d, i) => T0 + d * 24 * H + i * MIN;
  const clean5 = (o) => [0, 1, 2, 3, 4].map((i) => run({ hands: 'R', t: day(i < 2 ? 0 : 1, i), ...o }));
  const ok = barStatus(readSong(clean5({}), SONG), 20, 'R');
  assert.ok(['consistent', 'ready'].includes(ok.status), ok.status);
  const hold = (i) => [[0, 500, 20, 1, 0, [79], 'R']];
  const withEye = clean5({ names: 'hold' }).map((e, i) => (i >= 1 ? { ...e, hints: hold(i) } : { ...e, hints: [] }));
  assert.equal(barStatus(readSong(withEye, SONG), 20, 'R').status, 'learning', 'clean with letters held: accurate, not Consistent');
  const explore = clean5({ stage: 'explore' });
  const ex = readSong(explore, SONG);
  assert.ok(ex.every((a) => a.stage === 'explore' && !a.stageInferred && !a.lvl));
  assert.equal(barStatus(ex, 20, 'R').status, 'new');
  const st = bucketStats(ex);
  assert.deepEqual([st.completed, st.attempts, st.streak, st.completion.done], [0, 5, 0, 5]);
  assert.equal(trouble(ex, SONG, { hands: 'R' }).restartSpots.length, 0);
});

test('stage inference per bucket: stored stages win, timed runs are perform', () => {
  const list = inferStages([
    { bucket: 'a', kind: 'learn', done: false, counted: true, stage: 'practice', stageInferred: true },
    { bucket: 'b', kind: 'learn', done: true, counted: true, stage: 'practice', stageInferred: true },
    { bucket: 'a', kind: 'learn', done: true, counted: true, stage: 'practice', stageInferred: true },
    { bucket: 'a', kind: 'learn', done: false, counted: true, stage: 'practice', stageInferred: true },
    { bucket: 'c', kind: 'perform', done: false, counted: true, stage: 'perform', stageInferred: true },
    { bucket: 'd', kind: 'learn', done: true, counted: true, stage: 'explore', stageInferred: false },
  ]);
  assert.deepEqual(list.map((a) => a.stage), ['explore', 'practice', 'practice', 'practice', 'perform', 'explore']);
  assert.deepEqual(list.map((a) => a.lvl), [false, true, true, true, true, false]);
});

test('bucket key: win and join are appended only when set; old keys unchanged', () => {
  const e = { song: 's', arr: 'x', range: '20-24', hands: 'B', mode: 'notes' };
  assert.equal(bucketKey(e), 's|x|20-24|B|learn|1|-');
  assert.equal(bucketKey({ ...e, win: [62, 63.5] }), 's|x|20-24|B|learn|1|-|62-63.5');
  assert.equal(bucketKey({ ...e, hands: 'R', join: 'appL' }), 's|x|20-24|R|learn|1|-|appL');
});

test('snapshots, next-day first try and back to the best level', () => {
  const d1 = [12000, 10000, 9000, 9100, 9200].map((ms, i) => run({ hands: 'R', ms, wrongAt: i < 1 ? [4] : [], t: at(i) }));
  const d2 = [
    run({ hands: 'R', ms: 11000, wrongAt: [6], t: at(0) + 20 * H }),
    run({ hands: 'R', ms: 10500, t: at(1) + 20 * H }),
    run({ hands: 'R', ms: 9300, t: at(2) + 20 * H }),
  ];
  const { st } = statsOf([...d1, ...d2], 'R');
  assert.equal(st.nextDayFirst.gapH >= 19, true);
  assert.equal(st.nextDayFirst.a.problem, 1);
  assert.deepEqual(st.nextDayFirst.before, { n: 3, done: 3, problem: 0, ms: 9100, depth: 1 });
  assert.equal(st.snapshots.sessionStart.n, 3);
  assert.deepEqual(st.snapshots.betweenSessions.after, { n: 1, done: 1, problem: 1, ms: 11000, depth: 1 });
  assert.deepEqual(st.backToBest, { level: { problem: 0, ms: 9100 }, n: 3, of: 3 }); // best 3 = 9.0, 9.1, 9.2 s; 9.3 s is within 10 %
  const lines = insights(st, [], null).map((x) => x.code);
  assert.ok(lines.includes('nextday') && lines.includes('best'), lines.join(','));
});

test('the abandon reason and schema 3 fields reach a logged run through the app path', () => {
  const prog = emptyProgress();
  const e = run({ hands: 'R', reached: 3, stopWrong: true, t: T0 });
  logAbandoned(prog, 'shchedryk', RANGE, { hands: 'R', mode: 'notes', keys: e.keys, ms: e.ms, bar: e.bar, step: 3, steps: 19, errs: 1, end: 'restarted', tempo: 100, bpm: 84 }, T0, BS, { song: SONG });
  recordRun(prog, 'shchedryk', RANGE, { hands: 'R', mode: 'notes', keys: run({ hands: 'R', t: T0 }).keys, ms: 9000, errs: 0, tempo: 100, bpm: 84 }, T0 + MIN, BS, { song: SONG });
  const list = readSong(prog.log, SONG);
  assert.deepEqual(list.map((a) => [a.end, a.stage, a.reached, a.depth]), [['restarted', 'explore', 3, Math.round((3 / 19) * 1000) / 1000], ['done', 'practice', 19, 1]]);
});

test('speed: 20 000 attempts read and every bucket stat in under 1.5 s', () => {
  const ranges = [[20, 24], [0, 4], [4, 8], [24, 28], [44, 48]];
  const proto = {};
  for (const [f, t] of ranges) for (const h of ['R', 'L', 'B']) {
    const st = songSteps(sliceNotes(SONG, f, t, h, BS));
    let ms = 0;
    proto[f + '-' + t + h] = st.flatMap((s, i) => { ms += 600; return s.ids.map((m, j) => [ms + j * 5, m, 60, 250, s.t, i % 11 === 5 && j === 0 ? 0 : 1]); });
  }
  const log = [];
  for (let i = 0; i < 20000; i++) {
    const [f, t] = ranges[i % ranges.length], h = ['R', 'L', 'B'][Math.floor(i / 5) % 3];
    log.push({ t: T0 + i * 40000, song: 'shchedryk', range: f + '-' + t, hands: h, mode: i % 9 ? 'notes' : 'rhythm', tempo: 100, bpm: 84, ms: 9000 + (i % 7) * 300, keys: proto[f + '-' + t + h], errs: 0, ...(i % 9 ? {} : { pass: i % 2 === 0, rhythm: [] }), ...(i % 6 === 3 ? { ab: 1, step: 4, steps: 19, bar: f } : {}) });
  }
  const t0 = performance.now();
  const list = readSong(log, SONG);
  let n = 0;
  for (const [, xs] of buckets(list)) { bucketStats(xs, { others: list }); n++; }
  const ms = performance.now() - t0;
  assert.equal(list.length, 20000);
  assert.ok(n >= 15);
  assert.ok(ms < 1500, `took ${Math.round(ms)} ms`);
  console.log(`# speed: 20 000 attempts, ${n} buckets, ${Math.round(ms)} ms`);
});
