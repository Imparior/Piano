import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMatcher, ECHO_MS } from '../js/engine/matcher.js';
import { makeSong, sliceNotes, steps as songSteps, bars } from '../js/engine/song.js';
import { MASTERY, readAttempt, learnEvents, attemptKind, attemptShown, bucketKey, tempoBand, gapInfo, attemptFields, songHash, counted } from '../js/engine/attempts.js';
import { readSong, bucketStats, buckets, barStatus, songStatus, retention, trouble, sittings, practiceRange, classCounts } from '../js/engine/mastery.js';
import { emptyProgress, recordRun, logAbandoned, rangeKey } from '../js/engine/songprogress.js';

// 4 bars of 4/4 at 100 bpm: right hand C4 D4 E4 F4, left hand a C major chord held for the whole bar
const SONG = makeSong({ id: 't', title: 't', bpm: 100, rh: Array(4).fill('C4:1 D4:1 E4:1 F4:1').join(' | '), lh: Array(4).fill('C3+E3+G3:4').join(' | ') });
const BS = bars(SONG);
const H = 3600000;

// Plays key events through the real matcher like the song screen does and returns the logged key rows.
// evs = [[ms, midi, 'on'|'off', vel?]]. Returns { keys, errs, done }.
function play(evs, { from = 0, to = 1, hands = 'R', echoMs = ECHO_MS } = {}) {
  const st = songSteps(sliceNotes(SONG, from, to, hands));
  const m = createMatcher({ windowMs: 250, echoMs });
  m.startTask({ steps: st.map((x) => ({ ids: x.ids, exact: true })) }, []);
  const keys = [], down = new Map();
  let idx = 0, t0 = null, errs = 0;
  for (const [t, k, on, vel = 64] of evs) {
    const s = st[idx];
    const r = on === 'on' ? m.press(k, t, vel) : m.release(k, t);
    if (on === 'on') {
      if (t0 === null) t0 = t;
      down.set(k, keys.length);
      keys.push([t - t0, k, vel, null, s ? s.t : null, r.type === 'wrong' ? 0 : r.type === 'ghost' ? 2 : r.type === 'echo' ? 3 : 1]);
      if (r.type === 'wrong') errs++;
    } else if (down.has(k)) { const row = keys[down.get(k)]; row[3] = t - t0 - row[0]; down.delete(k); }
    if (r.type === 'step') idx = r.index + 1;
  }
  return { keys, errs, done: m.done };
}
// a clean note-by-note run of the given midis, one every `gap` ms, each held 200 ms
const clean = (ms, gap = 600) => ms.flatMap((k, i) => [[i * gap, k, 'on'], [i * gap + 200, k, 'off']]);
const RH = [60, 62, 64, 65];
const entry = (o) => ({ t: 0, song: 't', range: '0-1', hands: 'R', mode: 'notes', tempo: 100, bpm: 100, ms: 2000, errs: 0, keys: [], ...o });

// ---------- matcher echo ----------
test('echo: a chord struck again after it was accepted is no error (song matcher), wrong without the option', () => {
  const st = [{ ids: [48, 52, 55], exact: true }, { ids: [50], exact: true }];
  for (const echoMs of [ECHO_MS, 0]) {
    const m = createMatcher({ echoMs });
    m.startTask({ steps: st }, []);
    m.press(48, 0); m.press(52, 10); assert.equal(m.press(55, 20).type, 'step');
    m.release(48, 300); m.release(52, 300); m.release(55, 300);
    assert.equal(m.press(48, 400).type, 'wrong'); // one key: nothing tells yet
    const r = m.press(52, 410);
    if (echoMs) {
      assert.deepEqual([r.type, r.undo, r.errs], ['echo', 48, 0]); // the second key takes the first error back
      assert.equal(m.press(55, 420).type, 'echo');
      assert.deepEqual(m.view(), {});
      assert.equal(m.errs, 0);
      m.release(48, 500); m.release(52, 500); m.release(55, 500);
      assert.equal(m.press(50, 600).type, 'done');
    } else {
      assert.equal(r.type, 'wrong'); assert.equal(m.errs, 2); assert.deepEqual(m.view(), { 48: 'bad', 52: 'bad' });
    }
  }
});

test('echo ends with the first other key of the new step and after 1.5 s; one key of the chord again stays wrong', () => {
  const st = [{ ids: [48, 52], exact: true }, { ids: [50, 53], exact: true }, { ids: [64], exact: true }];
  const m = createMatcher({ echoMs: ECHO_MS });
  m.startTask({ steps: st }, []);
  m.press(48, 0); assert.equal(m.press(52, 5).type, 'step');
  m.release(48, 100); m.release(52, 100);
  assert.equal(m.press(48, 200).type, 'wrong');
  assert.equal(m.press(52, 700).type, 'wrong'); // over 250 ms apart: two slips, not the chord again
  assert.equal(m.errs, 2);
  m.release(48, 800); m.release(52, 800);
  m.press(50, 900); assert.equal(m.press(53, 905).type, 'step');
  m.release(50, 950); m.release(53, 950);
  m.press(50, 951 + ECHO_MS); assert.equal(m.press(53, 952 + ECHO_MS).type, 'wrong'); // too late
  const m2 = createMatcher({ echoMs: ECHO_MS });
  m2.startTask({ steps: st }, []);
  m2.press(48, 0); m2.press(52, 5); m2.release(48, 50); m2.release(52, 50);
  assert.equal(m2.press(67, 100).type, 'wrong'); // another key ends the window
  assert.equal(m2.press(48, 200).type, 'wrong');
  assert.equal(m2.press(52, 210).type, 'wrong');
});

// ---------- events and classes ----------
test('held notes, repeated notes and different hand rhythms give no problem event', () => {
  // both hands, bar 1: LH chord held for the whole bar while RH plays four notes
  const ev = [[0, 48, 'on'], [5, 52, 'on'], [10, 55, 'on'], [12, 60, 'on'], [200, 60, 'off'], [600, 62, 'on'], [800, 62, 'off'], [1200, 64, 'on'], [1400, 64, 'off'], [1800, 65, 'on'], [2000, 65, 'off'], [2300, 48, 'off'], [2300, 52, 'off'], [2300, 55, 'off']];
  const r = play(ev, { hands: 'B' });
  assert.equal(r.errs, 0); assert.ok(r.done);
  const A = readAttempt(entry({ hands: 'B', keys: r.keys }), { song: SONG });
  assert.equal(A.problem, 0); assert.equal(A.wrong, 0); assert.equal(A.retries, 0); assert.ok(A.clean);
  // repeated note: a song of the same key four times
  const rep = makeSong({ id: 'r', title: 'r', bpm: 100, rh: 'C4:1 C4:1 C4:1 C4:1' });
  const st = songSteps(rep.notes);
  const m = createMatcher({ echoMs: ECHO_MS });
  m.startTask({ steps: st.map((x) => ({ ids: x.ids, exact: true })) }, []);
  const keys = [];
  let idx = 0;
  for (let i = 0; i < 4; i++) {
    const r1 = m.press(60, i * 500);
    keys.push([i * 500, 60, 64, 200, st[idx].t, r1.type === 'wrong' ? 0 : r1.type === 'echo' ? 3 : 1]);
    if (r1.type === 'step') idx = r1.index + 1;
    m.release(60, i * 500 + 200);
  }
  assert.ok(m.done); assert.equal(m.errs, 0);
  assert.equal(readAttempt(entry({ song: 'r', keys }), { song: rep }).problem, 0);
});

test('a fumbled chord is one problem event with its wrong presses and retries apart', () => {
  // LH chord C3 E3 G3: five wrong tries (F3, A3 ...) before the right one; then RH notes
  const ev = [[0, 53, 'on'], [100, 53, 'off'], [300, 57, 'on'], [400, 57, 'off'], [600, 53, 'on'], [700, 53, 'off'], [900, 59, 'on'], [1000, 59, 'off'], [1200, 41, 'on'], [1300, 41, 'off'],
    [1500, 48, 'on'], [1505, 52, 'on'], [1510, 55, 'on'], [1520, 60, 'on'], [1700, 60, 'off'], [2100, 62, 'on'], [2300, 62, 'off'], [2700, 64, 'on'], [2900, 64, 'off'], [3300, 65, 'on'], [3500, 65, 'off']];
  const r = play(ev, { hands: 'B' });
  assert.equal(r.errs, 5);
  const A = readAttempt(entry({ hands: 'B', keys: r.keys, errs: 5 }), { song: SONG });
  assert.equal(A.problem, 1);
  assert.equal(A.wrong, 5);
  assert.equal(A.retries, 1); // wrong presses one after another are one try; the right chord after them is the retry
  assert.equal(A.events[0].wrong, 5);
  assert.ok(!A.clean);
});

test('classes after the fact: echo (old runs), ahead, graze, slip, other, stalled chord', () => {
  const L = (keys, hands = 'R') => learnEvents(entry({ hands, keys }), { song: SONG });
  // echo stored as wrong by an older version: both hands, the chord C3 E3 G3 + C4 accepted, C3 + E3 struck again 300 ms later
  let x = L([[0, 48, 64, 100, 0, 1], [2, 52, 64, 100, 0, 1], [4, 55, 64, 100, 0, 1], [6, 60, 64, 100, 0, 1], [300, 48, 64, 100, 1, 0], [310, 52, 64, 100, 1, 0], [600, 62, 64, 100, 1, 1], [1200, 64, 64, 100, 2, 1], [1800, 65, 64, 100, 3, 1]], 'B');
  assert.equal(x.events[1].echo, 2); assert.equal(x.events[1].wrong, 0); assert.ok(!x.events[1].problem);
  // one key of it again is a slip (the melody note before instead of the next one)
  x = L([[0, 48, 64, 100, 0, 1], [2, 52, 64, 100, 0, 1], [4, 55, 64, 100, 0, 1], [6, 60, 64, 100, 0, 1], [300, 60, 64, 100, 1, 0], [600, 62, 64, 100, 1, 1], [1200, 64, 64, 100, 2, 1], [1800, 65, 64, 100, 3, 1]], 'B');
  assert.equal(x.events[1].echo, 0); assert.equal(x.events[1].wrong, 1);
  // ahead: right hand plays D4 (the next step) while the chord of beat 0 is still expected, both hands
  x = L([[0, 62, 64, 100, 0, 0], [100, 48, 64, 2000, 0, 1], [105, 52, 64, 2000, 0, 1], [110, 55, 64, 2000, 0, 1], [115, 60, 64, 100, 0, 1], [600, 62, 64, 100, 1, 1]], 'B');
  assert.equal(x.events[0].ahead, 1); assert.equal(x.events[0].wrong, 0); assert.ok(x.events[0].problem);
  // graze: C#4 brushed for 30 ms with the right C4 10 ms before; slip: D#4 for E4; other: A5 for F4
  x = L([[0, 60, 64, 300, 0, 1], [10, 61, 30, 30, 0, 0], [600, 62, 64, 100, 1, 1], [1200, 63, 64, 100, 2, 0], [1400, 64, 64, 100, 2, 1], [2000, 81, 64, 100, 3, 0], [2300, 65, 64, 100, 3, 1]]);
  assert.equal(x.events[0].graze, 1); assert.ok(!x.events[0].problem);
  assert.equal(x.events[2].slip, 1); assert.equal(x.events[2].wrong, 1);
  assert.equal(x.events[3].other, 1);
  // stalled chord: C3 E3 G3 pressed one by one, each lifted before the next (over 250 ms apart), then together
  const r = play([[0, 48, 'on'], [100, 48, 'off'], [400, 52, 'on'], [500, 52, 'off'], [800, 55, 'on'], [900, 55, 'off'], [1300, 48, 'on'], [1305, 52, 'on'], [1310, 55, 'on']], { hands: 'L' });
  assert.equal(r.errs, 0);
  x = L(r.keys, 'L');
  assert.equal(x.events[0].wrong, 0);
  assert.ok(x.events[0].retries >= 1); // a stall is a retry, not an error
  assert.ok(!x.events[0].problem, 'and no mistake: the lesson calls such a run clean, so does the bar map (lessons check of 0.107.2)');
});

test('hesitation: a gap shorter than the written note is not a stop, however fast the other keys came', () => {
  // left hand, whole-bar chords at 100 bpm (2.4 s written): the first held 0.9 s, the rest tapped; then the same with 2.6 s
  const lh = (first) => readAttempt(entry({ hands: 'L', range: '0-4', ms: first + 300, keys: [0, first, first + 100, first + 200].flatMap((ms, i) => [48, 52, 55].map((m) => [ms, m, 64, 60, i * 4, 1])) }), { song: SONG });
  assert.equal(lh(900).hes, 0);
  assert.equal(lh(2600).hes, 1);
});

// lessons check of 0.107.2, finding 8: a short join passed as clean with a 2.6 s stop right on the join
test('hesitation: a fragment of 2 or 3 steps is held against the written time', () => {
  const at = (...ms) => readAttempt(entry({ win: [0, ms.length], keys: ms.map((t, i) => [t, RH[i], 64, 200, i, 1]), ms: ms[ms.length - 1] }), { song: SONG });
  assert.equal(at(0, 3300, 4000).hes, 1, 'the stop before the second step');
  assert.equal(at(0, 700, 3300).hes, 1, 'the stop before the third step');
  assert.equal(at(0, 2600).hes, 1, 'two steps, one gap');
  assert.equal(at(0, 700, 1400).hes, 0, 'at tempo');
  assert.equal(at(0, 1500, 3000).hes, 0, 'evenly at half tempo is no stop');
});

test('hesitation: a long gap before an event against the run\'s own pace', () => {
  const rows = [0, 600, 1200, 1800, 2400, 3000, 3600, 4200, 6800, 7400, 8000, 8600].map((ms, i) => [ms, RH[i % 4], 64, 200, i, 1]);
  const A = readAttempt(entry({ range: '0-3', keys: rows, ms: 8600 }), { song: SONG });
  assert.equal(A.hes, 1);
  assert.equal(A.events[8].bar, 2);
  assert.ok(A.events[8].hes > 1500);
  assert.equal(A.bars[2].ok, false); assert.equal(A.bars[0].ok, true);
  assert.ok(!A.clean);
  // pace: 11 beats in 8.6 s at 100 bpm written = 6.6 s
  assert.ok(Math.abs(A.pace - 6600 / 8600) < 0.01);
});

test('an abandoned attempt keeps only the bars it played', () => {
  const rows = [[0, 60, 64, 100, 0, 1], [600, 62, 64, 100, 1, 1], [1200, 64, 64, 100, 2, 1], [1800, 65, 64, 100, 3, 1], [2400, 60, 64, 100, 4, 1], [3000, 61, 64, 100, 5, 0]];
  const A = readAttempt(entry({ range: '0-4', keys: rows, ab: 1, bar: 1, errs: 1 }), { song: SONG });
  assert.equal(A.done, false); assert.deepEqual(Object.keys(A.bars).map(Number), [0, 1]);
  assert.equal(A.bars[1].p, 1);
  const B = readAttempt(entry({ range: '0-4', keys: rows.slice(0, 5), ab: 1, bar: 1 }), { song: SONG });
  assert.deepEqual(Object.keys(B.bars).map(Number), [0]);
});

// ---------- kinds and buckets ----------
test('kinds, shown, bands and buckets never mix', () => {
  assert.equal(attemptKind({ mode: 'notes' }), 'learn');
  assert.equal(attemptKind({ mode: 'notes', lg: 1 }), 'legacy');
  assert.equal(attemptKind({ mode: 'recall' }), 'learn');
  assert.equal(attemptKind({ mode: 'rhythm', pass: true }), 'perform');
  assert.equal(attemptKind({ mode: 'rhythm' }), 'legacy');
  assert.equal(attemptKind({}), 'legacy');
  assert.equal(attemptShown({ mode: 'perf' }), 0); assert.equal(attemptShown({ mode: 'rhythm' }), 1);
  assert.deepEqual([69, 70, 89, 90, 133].map(tempoBand), ['lo', 'mid', 'mid', 'full', 'full']);
  const base = entry({});
  const keys = new Set([base, { ...base, range: '0-2' }, { ...base, hands: 'B' }, { ...base, mode: 'recall' }, { ...base, mode: 'rhythm', pass: true }, { ...base, mode: 'rhythm', pass: true, tempo: 60 }, { ...base, arr: 'zzz' }].map((e) => bucketKey(e, e.arr || 'a')));
  assert.equal(keys.size, 7);
  assert.equal(bucketKey(base, 'a'), bucketKey({ ...base, tempo: 40 }, 'a')); // Learn has no tempo band
  assert.equal(counted({ ...base, hint: 1 }), false);
  assert.equal(counted({ ...base, src: 'teach' }), false);
});

const learnRun = (t, o = {}) => entry({ t, keys: clean(RH).filter((x) => x[2] === 'on').map(([ms, k], i) => [ms, k, 64, 200, i, 1]), ...o });
// n problem events: a far wrong key before the right key of the first n events (keys rows given in o.keys stay as they are)
const badRun = (t, n = 1, o = {}) => { const e = learnRun(t, o); if (o.keys) { e.errs = n; return e; } const rows = []; e.keys.forEach((r, i) => { if (i < n) rows.push([r[0] - 50, 80 + i, 64, 30, r[4], 0]); rows.push(r); }); e.keys = rows; e.errs = n; return e; };

test('not enough data, first 3 / last 3, first 5 / last 5 (12 errors down to 2)', () => {
  const log = [];
  for (let i = 0; i < 5; i++) log.push(learnRun(i * 60000));
  let s = bucketStats(readSong(log, SONG));
  assert.equal(s.enough, false); assert.equal(s.cmp, 0); assert.equal(s.have, 5); assert.equal(s.first, null);
  log.length = 0;
  for (let i = 0; i < 7; i++) log.push(i < 3 ? badRun(i * 60000, 3) : learnRun(i * 60000));
  s = bucketStats(readSong(log, SONG));
  assert.equal(s.cmp, 3); assert.equal(s.first.problem, 3); assert.equal(s.last.problem, 0);
  // the brief's example: problem events are per event, wrong presses per key: first 5 with 12 wrong keys each, last 5 with 2
  log.length = 0;
  const many = (t, n) => { const e = learnRun(t); const rows = []; e.keys.forEach((r, i) => { const w = Math.floor(n / 4) + (i < n % 4 ? 1 : 0); for (let k = 0; k < w; k++) rows.push([r[0] - 40 + k, 80 + k, 64, 10, r[4], 0]); rows.push(r); }); e.keys = rows; e.errs = n; return e; };
  for (let i = 0; i < 12; i++) log.push(many(i * 60000, i < 5 ? 12 : i >= 7 ? 2 : 4));
  const list = readSong(log, SONG);
  s = bucketStats(list);
  assert.equal(s.cmp, 5); assert.equal(s.first.wrong, 12); assert.equal(s.last.wrong, 2);
  assert.ok(s.last.problem < s.first.problem);
  assert.equal(s.trend.problem.length, 12);
  assert.equal(s.attempts, 12); assert.equal(s.completed, 12);
});

test('streaks, best 3 in a row, abandoned attempts, days and confirmed tempo', () => {
  const log = [badRun(0), learnRun(1e5), learnRun(2e5), { ...badRun(3e5), ab: 1, bar: 0 }, learnRun(4e5), learnRun(5e5 + 24 * H)];
  const s = bucketStats(readSong(log, SONG));
  assert.equal(s.streak, 2); assert.equal(s.bestStreak, 2);
  assert.equal(s.abandoned, 1); assert.equal(s.completed, 5);
  assert.equal(s.best3.problem, 0); assert.equal(s.best3.at, 1);
  assert.equal(s.days, 2);
  const perf = [90, 100, 100, 110].map((tempo, i) => entry({ t: i * 1e5, mode: 'rhythm', pass: tempo !== 110 || false, tempo, rhythm: [] }));
  const ps = bucketStats(readSong(perf, SONG));
  assert.equal(ps.tempo, 100); assert.equal(ps.tempoConfirmed, 100);
});

// ---------- statuses ----------
const st = (log, bar = 0, hands = 'R') => barStatus(readSong(log, SONG), bar, hands);

test('statuses up: new, exploring, learning, improving, consistent over two sittings, ready', () => {
  assert.equal(st([]).status, 'new');
  const log = [badRun(0, 3), badRun(6e4, 3)];
  assert.equal(st(log).status, 'exploring');
  log.push(badRun(12e4, 3));
  assert.equal(st(log).status, 'learning');
  log.push(badRun(18e4, 2), badRun(24e4, 1), badRun(30e4, 1));
  assert.equal(st(log).status, 'improving'); // 3 problem events against 3 in the first three: 1+1+... see below
  // four clean of the last five, all in one sitting: still not consistent
  log.push(learnRun(36e4), learnRun(42e4), learnRun(48e4), learnRun(54e4));
  assert.notEqual(st(log).status, 'consistent');
  // a second sitting a day later: consistent; at 600 ms a quarter of a 100 bpm piece the pace is 100 %: ready
  log.push(learnRun(54e4 + 24 * H), learnRun(60e4 + 24 * H), learnRun(66e4 + 24 * H));
  assert.equal(st(log).status, 'ready');
});

test('one good attempt never gives a high status; slow clean runs stop at consistent', () => {
  assert.equal(st([learnRun(0)]).status, 'exploring');
  assert.equal(st([entry({ t: 0, mode: 'rhythm', pass: true, rhythm: [] })]).status, 'exploring');
  const slow = (t) => learnRun(t, { keys: [0, 2000, 4000, 6000].map((ms, i) => [ms, RH[i], 64, 200, i, 1]), ms: 6000 });
  const log = [];
  for (let i = 0; i < 4; i++) log.push(slow(i * 6e4));
  for (let i = 0; i < 4; i++) log.push(slow(i * 6e4 + 24 * H));
  assert.equal(st(log).status, 'consistent');
  assert.match(st(log).next, /70 %/);
});

test('verified after 2 Perform passes at 90 %+, at 70 below that, from memory is a mark; retained after a cold pass 20 h later', () => {
  const pf = (t, o = {}) => entry({ t, mode: 'rhythm', pass: true, rhythm: [], tempo: 100, ...o });
  let x = st([pf(0), pf(6e4)]);
  assert.equal(x.status, 'verified'); assert.equal(x.at, 90); assert.equal(x.mem, false);
  x = st([pf(0, { tempo: 75 }), pf(6e4, { tempo: 80 })]);
  assert.equal(x.status, 'verified'); assert.equal(x.at, 70);
  x = st([pf(0, { tempo: 60 }), pf(6e4, { tempo: 60 })]);
  assert.notEqual(x.status, 'verified');
  x = st([pf(0), pf(6e4, { mode: 'perf' })]);
  assert.equal(x.mem, true);
  // a cold pass 22 h after verification (no attempt in between): retained
  x = st([pf(0), pf(6e4), pf(6e4 + 22 * H)]);
  assert.equal(x.status, 'retained'); assert.equal(x.retH, 22);
  // a pass 22 h later but warm (an attempt 30 min before it): only verified
  x = st([pf(0), pf(6e4), learnRun(6e4 + 21.5 * H), pf(6e4 + 22 * H)]);
  assert.equal(x.status, 'verified');
  // a pass in the bar while another bar had the mistake counts for this bar
  x = st([pf(0, { range: '0-2', pass: false, rhythm: [{ bar: 1, m: 62, h: 'R', what: 'miss' }] }), pf(6e4, { range: '0-2' })], 0);
  assert.equal(x.status, 'verified');
});

test('statuses down: two failed Perform attempts in a row, or a failed cold one; attention set', () => {
  const pf = (t, ok = true) => entry({ t, mode: 'rhythm', pass: ok, tempo: 100, rhythm: ok ? [] : [{ bar: 0, m: 60, h: 'R', what: 'miss' }] });
  let x = st([pf(0), pf(6e4), pf(12e4, false)]);
  assert.equal(x.status, 'verified');
  x = st([pf(0), pf(6e4), pf(12e4, false), pf(18e4, false)]);
  assert.equal(x.status, 'consistent'); assert.ok(x.attention); assert.ok(x.reasons.includes('slipped'));
  x = st([pf(0), pf(6e4), pf(6e4 + 30 * H, false)]);
  assert.equal(x.status, 'consistent'); assert.ok(x.reasons.includes('cold'));
  // and back up with two new passes
  x = st([pf(0), pf(6e4), pf(12e4, false), pf(18e4, false), pf(24e4), pf(30e4)]);
  assert.equal(x.status, 'verified'); assert.ok(!x.reasons.includes('slipped'));
});

test('attention: worse, stuck, seam stops, hands together', () => {
  const log = [];
  for (let i = 0; i < 5; i++) log.push(learnRun(i * 6e4));
  for (let i = 5; i < 10; i++) log.push(badRun(i * 6e4, 2));
  assert.ok(st(log).reasons.includes('worse'));
  const stuck = [];
  for (let i = 0; i < 15; i++) stuck.push(badRun(i * 6e4, 1));
  assert.ok(st(stuck).reasons.includes('stuck'));
  // seam: a long stop before bar 2 in 2 of the last 3 runs over bars 1-3
  const seam = (t, stop) => entry({ t, range: '0-3', keys: [0, 600, 1200, 1800, 2400, 3000, 3600, 4200, stop ? 7000 : 4800, 7600, 8200, 8800].map((ms, i) => [stop ? ms : i * 600, RH[i % 4], 64, 200, i, 1]) });
  assert.ok(st([seam(0, true), seam(6e4, false), seam(12e4, true)], 2).reasons.includes('seam'));
  assert.ok(!st([seam(0, true), seam(6e4, false), seam(12e4, false)], 2).reasons.includes('seam'));
  // hands: each hand alone consistent, both hands only exploring
  const lh = (t) => entry({ t, hands: 'L', keys: [[0, 48, 64, 2000, 0, 1], [3, 52, 64, 2000, 0, 1], [6, 55, 64, 2000, 0, 1]] });
  const both = [];
  for (const d of [0, 24 * H]) for (let i = 0; i < 3; i++) both.push(learnRun(d + i * 6e4), lh(d + i * 6e4 + 1000));
  both.push(badRun(50 * H, 2, { hands: 'B', keys: [[0, 60, 64, 200, 0, 1]] }));
  const S = songStatus(readSong(both, SONG), SONG);
  assert.ok(['consistent', 'ready'].includes(S.bars[0].R.status));
  assert.equal(S.bars[0].B.status, 'exploring');
  assert.ok(S.bars[0].B.reasons.includes('hands'));
  assert.ok(S.fragment(0, 2, 'B').attention);
  assert.equal(S.fragment(0, 4, 'R').status, 'new'); // bars 2-4 never played: the lowest bar
});

// ---------- retention and gaps ----------
test('cold sets by real hours across midnight, not by dates', () => {
  // 11:30 PM and 12:30 AM the next day: one hour, warm-ish break, not cold
  const a = entry({ t: Date.UTC(2026, 11, 13, 4, 30) }), b = entry({ t: Date.UTC(2026, 11, 13, 5, 30) });
  assert.deepEqual(gapInfo([a], b), { gapH: 1 });
  // 13 hours later: cold set 1, 2, 3, then nothing
  const log = [a];
  const t1 = a.t + 13 * H;
  const outs = [];
  for (let i = 0; i < 4; i++) { const e = entry({ t: t1 + i * 6e4 }); Object.assign(e, gapInfo(log, e)); outs.push(e.cold); log.push(e); }
  assert.deepEqual(outs, [1, 2, 3, undefined]);
  // an abandoned attempt gets no number and does not use one
  const log2 = [a], o2 = [];
  for (const ab of [0, 1, 0]) { const e = entry({ t: t1 + log2.length * 6e4, ...(ab ? { ab: 1 } : {}) }); Object.assign(e, gapInfo(log2, e)); o2.push(e.cold); log2.push(e); }
  assert.deepEqual(o2, [1, undefined, 2]);
  // other hands or bars do not count as the attempt before
  assert.deepEqual(gapInfo([entry({ t: 0, hands: 'L' }), entry({ t: 0, range: '2-4' })], entry({ t: 5 * H })), {});
});

test('retention: last sitting against today, cold set, recovery', () => {
  const log = [];
  for (let i = 0; i < 6; i++) log.push(i < 3 ? badRun(i * 6e4, 3) : badRun(i * 6e4, i === 5 ? 0 : 1));
  const day2 = 20 * H;
  [3, 2, 1, 1, 0, 0, 0, 0].forEach((n, i) => log.push(n ? badRun(day2 + i * 6e4, n) : learnRun(day2 + i * 6e4)));
  const r = retention(readSong(log, SONG));
  assert.equal(r.cls, 'cold'); assert.ok(r.gapH > 19 && r.gapH < 20);
  assert.equal(r.before.n, 5); assert.equal(r.coldSet.n, 3);
  assert.ok(r.coldSet.problem > r.now.problem);
  assert.equal(r.recovery, 3); // the first attempt at the level of the sitting before (0.8 problem events)
  assert.equal(retention(readSong(log.slice(0, 6), SONG)), null); // one sitting: nothing to compare
  assert.deepEqual(sittings([{ t: 0, ms: 0 }, { t: 59 * 60000, ms: 0 }, { t: 121 * 60000, ms: 0 }]), [0, 0, 1]);
});

test('trouble spots: bars, beats, seams, solved; practice range takes the bar before', () => {
  const rows = (wrongAt) => [0, 600, 1200, 1800, 2400, 3000, 3600, 4200].flatMap((ms, i) => [...(i === wrongAt ? [[ms - 50, 70, 64, 50, i, 0]] : []), [ms, RH[i % 4], 64, 200, i, 1]]);
  const log = [];
  for (let i = 0; i < 4; i++) log.push(entry({ t: i * 6e4, range: '0-2', keys: rows(6), errs: 1 }));
  const T = trouble(readSong(log, SONG), SONG, { hands: 'R' });
  assert.equal(T.bars[0].bar, 1); assert.equal(T.bars[0].problems, 4);
  assert.deepEqual(T.beats[0], { bar: 1, beat: 3, n: 4 });
  assert.deepEqual(practiceRange(1, 4), { from: 0, to: 2 });
  assert.deepEqual(practiceRange(0, 4), { from: 0, to: 1 });
  const c = classCounts(readSong(log, SONG));
  assert.equal(c.wrong, 4); assert.equal(c.problem, 4);
});

// ---------- record fields ----------
test('recordRun with the song adds schema 3 fields; without it the entry is as before', () => {
  const prog = emptyProgress();
  const keys = clean(RH).filter((x) => x[2] === 'on').map(([ms, k], i) => [ms, k, 64, 200, i, 1]);
  recordRun(prog, 't', rangeKey(0, 1), { hands: 'R', mode: 'notes', errs: 0, ms: 1800, tempo: 100, bpm: 100, keys }, 1000, BS);
  assert.equal(prog.log[0].kind, undefined);
  recordRun(prog, 't', rangeKey(0, 1), { hands: 'R', mode: 'notes', errs: 0, ms: 1800, tempo: 100, bpm: 100, keys, src: 'free' }, 2000, BS, { song: SONG });
  const e = prog.log[1];
  assert.equal(e.kind, 'learn'); assert.equal(e.shown, 1); assert.equal(e.arr, songHash(SONG)); assert.equal(e.end, 'done'); assert.equal(e.src, 'free');
  assert.ok(/^[0-9a-z]+-[0-9a-z]{3}$/.test(e.id));
  assert.equal(e.es.p, 0); assert.ok(e.pace > 0.9);
  assert.equal(e.gapH, 0); // 1 s after the run before
  logAbandoned(prog, 't', rangeKey(0, 1), { hands: 'R', mode: 'notes', errs: 1, ms: 500, tempo: 100, keys: [[0, 61, 64, 100, 0, 0]], bar: 0 }, 3000, BS, { song: SONG });
  assert.equal(prog.log[2].end, 'stopped'); assert.equal(prog.log[2].es.w, 1); assert.equal(prog.log[2].ev.length, 1);
  // a different arrangement is left out of readSong
  const other = makeSong({ id: 't', title: 't', bpm: 100, rh: 'D4:4 | D4:4 | D4:4 | D4:4' });
  assert.equal(readSong(prog.log, other).length, 1); // only the run stored without a hash
  assert.equal(readSong(prog.log, SONG).length, 3);
  assert.equal(buckets(readSong(prog.log, SONG)).size, 1);
  assert.ok(attemptFields([], entry({ t: 5 }), {}).id);
});

test('MASTERY holds the rule numbers of the plan', () => {
  assert.equal(MASTERY.enough, 6); assert.equal(MASTERY.verify.passes, 2); assert.equal(MASTERY.gap.coldH, 12); assert.equal(MASTERY.retainH, 20);
  assert.equal(MASTERY.hes.ratio, 2.5); assert.equal(MASTERY.hes.minMs, 700); assert.equal(MASTERY.ready.pace, 0.7);
});

test('Perform attempts read the W1-B measures (pf) and the graded result', () => {
  const A = readAttempt(entry({ mode: 'perf', pass: false, tempo: 95, extra: 2, rhythm: [{ bar: 0, m: 60, h: 'R', what: 'miss' }, { bar: 0, m: 62, h: 'R', what: 'late' }, { bar: 0, m: 64, h: 'R', what: 'early+short' }], sc: { pace: 0.98 }, stops: 1, pf: { sync: 35, spread: 22, syncOut: 2 } }), { song: SONG });
  assert.deepEqual([A.kind, A.shown, A.band, A.missed, A.timing, A.short, A.extra, A.problem, A.stops, A.coord, A.sync, A.spread, A.clean], ['perform', 0, 'full', 1, 2, 1, 2, 3, 1, 2, 35, 22, false]);
  assert.equal(A.pace, 0.931);
  assert.equal(A.bars[0].p, 3);
});
