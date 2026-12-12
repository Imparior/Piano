import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHand, midiOf, makeSong, bars, sliceNotes, steps, keyRange, suggestPhrases, suggestHands, fromMidi, validSong, noteLabel } from '../js/engine/song.js';
import { parseMidi, writeMidi } from '../js/engine/midifile.js';
import { SHCHEDRYK, SHCHEDRYK_TEXT } from './shchedryk-v1.js';
import { emptyProgress, recordRun, logAbandoned, suggestNext, level, stage, finalHands, rangeKey, modeStat, MAX_RUNS, runBars, barSummary, migrateProgress, loadProgress, saveProgress, thinLog, upgradeProgress, SONG_KEY, SONG_BAK, SONG_UNREAD, SONG_BUDGET, PROG_UP, LEARN_SINCE } from '../js/engine/songprogress.js';

test('note names to midi', () => {
  assert.equal(midiOf('C4'), 60);
  assert.equal(midiOf('Bb4'), 70);
  assert.equal(midiOf('B♭4'), 70);
  assert.equal(midiOf('F#3'), 54);
  assert.equal(midiOf('A0'), 21);
  assert.equal(midiOf('Cb4'), 59);
  assert.equal(midiOf('B#3'), 60);
  assert.equal(noteLabel(70, true), 'B♭4');
  assert.equal(noteLabel(70), 'A♯4');
});

test('text format: durations, fingers, chords, rests', () => {
  const { notes, barLens } = parseHand('C4:1:1 r:1 E4+G4:2:3+5 | D4:4', 'R');
  assert.deepEqual(barLens, [4, 4]);
  assert.deepEqual(notes.map((n) => [n.m, n.t, n.d, n.f]), [[60, 0, 1, 1], [64, 2, 2, 3], [67, 2, 2, 5], [62, 4, 4, 0]]);
});

test('Shchedryk: every bar of both hands is exactly 3 beats, 24 bars', () => {
  for (const h of ['rh', 'lh']) {
    const { barLens } = parseHand(SHCHEDRYK_TEXT[h], 'R');
    assert.equal(barLens.length, 24, h);
    barLens.forEach((l, i) => assert.equal(l, 3, `${h} bar ${i + 1}`));
  }
  assert.equal(bars(SHCHEDRYK).length, 24);
  assert.ok(validSong(SHCHEDRYK));
});

test('Shchedryk: motif, rhythm, key and fingering', () => {
  const bar1 = sliceNotes(SHCHEDRYK, 0, 1, 'R');
  assert.deepEqual(bar1.map((n) => noteLabel(n.m, true)), ['B♭4', 'A4', 'B♭4', 'G4']);
  assert.deepEqual(bar1.map((n) => n.d), [1, 0.5, 0.5, 1]);
  assert.deepEqual(bar1.map((n) => n.f), [3, 2, 3, 1]);
  // only notes of G natural minor (G A Bb C D Eb F)
  const gMinor = new Set([7, 9, 10, 0, 2, 3, 5]);
  assert.ok(SHCHEDRYK.notes.every((n) => gMinor.has(n.m % 12)));
  // left hand stays in one five-finger position C3..G3, one dotted half per bar
  const lh = SHCHEDRYK.notes.filter((n) => n.h === 'L');
  assert.equal(lh.length, 24);
  const finger = { 48: 5, 50: 4, 51: 3, 53: 2, 55: 1 };
  assert.ok(lh.every((n) => n.d === 3 && finger[n.m] === n.f), 'left hand: C3=5 D3=4 E♭3=3 F3=2 G3=1');
  assert.deepEqual(sliceNotes(SHCHEDRYK, 4, 8, 'L').map((n) => noteLabel(n.m, true)), ['G3', 'F3', 'E♭3', 'D3']);
  // bells line
  assert.deepEqual(sliceNotes(SHCHEDRYK, 16, 17, 'R').map((n) => noteLabel(n.m, true)), ['G5', 'G5', 'G5', 'F5', 'E♭5']);
  // every downbeat: bass and melody form a consonance (unison/octave, 3rd, 5th, 6th),
  // plus the fourth of the passing B♭/F (walking bass G-F-E♭-D) and the seventh of Cm7 (bass C under B♭)
  const cons = new Set([0, 3, 4, 5, 7, 8, 9, 10]);
  for (const b of bars(SHCHEDRYK)) {
    const at = SHCHEDRYK.notes.filter((n) => n.t === b.t);
    const r = at.find((n) => n.h === 'R'), l = at.find((n) => n.h === 'L');
    assert.ok(cons.has((r.m - l.m) % 12), `bar ${b.i + 1}: ${noteLabel(l.m, true)} under ${noteLabel(r.m, true)}`);
  }
  assert.equal(SHCHEDRYK.phrases.length, 6);
});

test('steps group simultaneous notes; keyboard range covers the phrase', () => {
  const st = steps(sliceNotes(SHCHEDRYK, 0, 1, 'B'));
  assert.deepEqual(st.map((s) => s.ids), [[55, 70], [69], [70], [67]]);
  assert.deepEqual(st.map((s) => s.t), [0, 1, 1.5, 2]);
  const [lo, hi] = keyRange(sliceNotes(SHCHEDRYK, 0, 4, 'B'));
  assert.ok(lo <= 55 && hi >= 70 && lo % 12 === 0 && hi % 12 === 11);
  assert.deepEqual(keyRange([{ m: 60 }]), [48, 71]);
});

test('bars follow time signature changes', () => {
  const s = makeSong({ id: 'x', title: 'x', rh: 'C4:4 | C4:4 | C4:3 | C4:3', sigs: [{ t: 0, num: 4, den: 4 }, { t: 8, num: 3, den: 4 }] });
  assert.deepEqual(bars(s).map((b) => [b.t, b.len]), [[0, 4], [4, 4], [8, 3], [11, 3]]);
  const six8 = makeSong({ id: 'y', title: 'y', rh: 'C4:3 | C4:3', sig: [6, 8] });
  assert.equal(bars(six8)[0].len, 3);
});

test('phrase suggestion: up to 4 bars, breaks after a held note, no single-bar tail', () => {
  const nine = makeSong({ id: 'a', title: 'a', rh: Array(9).fill('C4:1 D4:1 E4:1 F4:1').join(' | ') });
  assert.deepEqual(suggestPhrases(nine).map((p) => [p.from, p.to]), [[0, 4], [4, 9]]);
  const breath = makeSong({ id: 'b', title: 'b', rh: 'C4:1 D4:1 E4:1 F4:1 | G4:4 | C4:1 D4:1 E4:1 F4:1 | C4:1 D4:1 E4:1 F4:1 | G4:4 | E4:4' });
  assert.deepEqual(suggestPhrases(breath).map((p) => [p.from, p.to]), [[0, 2], [2, 6]]);
});

test('MIDI import: two tracks become two hands, ticks become beats', () => {
  const ppq = 480;
  const bytes = writeMidi({
    ppq,
    tempos: [{ tick: 0, us: 500000 }],
    timeSigs: [{ tick: 0, num: 3, den: 4 }],
    tracks: [
      { name: 'Piano', notes: [{ m: 55, tick: 0, dur: 3 * ppq }, { m: 53, tick: 3 * ppq, dur: 3 * ppq }] },
      { name: 'Piano', notes: [{ m: 70, tick: 0, dur: ppq }, { m: 69, tick: ppq, dur: ppq / 2 }, { m: 70, tick: 1.5 * ppq, dur: ppq / 2 }, { m: 67, tick: 2 * ppq, dur: ppq }] },
    ],
  });
  const mid = parseMidi(bytes);
  const hands = suggestHands(mid);
  assert.deepEqual(hands, { 0: '-', 1: 'L', 2: 'R' });
  const s = fromMidi(mid, hands, { title: 'Test' });
  assert.ok(validSong(s));
  assert.equal(s.bpm, 120);
  assert.equal(bars(s).length, 2);
  assert.deepEqual(s.notes.filter((n) => n.h === 'R').map((n) => [n.m, n.t, n.d]), [[70, 0, 1], [69, 1, 0.5], [70, 1.5, 0.5], [67, 2, 1]]);
  assert.deepEqual(steps(sliceNotes(s, 0, 1)).map((x) => x.ids), [[55, 70], [69], [70], [67]]);
  // one track only: split at middle C
  const one = parseMidi(writeMidi({ tracks: [{ notes: [{ m: 48, tick: 0, dur: 480 }, { m: 72, tick: 0, dur: 480 }] }] }));
  const h1 = suggestHands(one);
  assert.equal(h1[1], 'S');
  assert.deepEqual(fromMidi(one, h1).notes.map((n) => n.h), ['L', 'R']);
});

test('progress: ladder Notes > Rhythm > fast without hints > next day, and what to practice next', () => {
  const p = emptyProgress();
  const k = rangeKey(0, 4);
  const T0 = Date.UTC(2026, 11, 9, 20), H = 3600000;
  const run = (hands, o, t) => recordRun(p, 'shchedryk', k, { hands, errs: 0, ms: 6000, tempo: 60, ...o }, t);
  assert.deepEqual(suggestNext(SHCHEDRYK, p, undefined, T0), { phrase: 0, hands: 'R', stage: 0 });
  run('R', { errs: 1, missed: [69] }, T0);
  for (let i = 0; i < 3; i++) run('R', {}, T0);
  const m = modeStat(p, 'shchedryk', k, 'R');
  assert.equal(m.runs, 4);
  assert.equal(m.clean, 3);
  assert.equal(m.missed[69], 1);
  assert.equal(stage(m, undefined, false), 1); // notes done, rhythm next
  assert.equal(level(m, undefined, false), 1);
  assert.equal(stage(m, { solidStreak: 5 }, false), 0); // thresholds are configurable
  for (let i = 0; i < 3; i++) run('R', { mode: 'rhythm' }, T0);
  assert.equal(level(m, undefined, false), 2); // a single hand is solid after Rhythm, the same day
  assert.deepEqual(suggestNext(SHCHEDRYK, p, undefined, T0), { phrase: 0, hands: 'L', stage: 0 });
  for (const mode of ['notes', 'rhythm']) for (let i = 0; i < 3; i++) run('L', { mode }, T0);
  // both hands: the full ladder
  for (const mode of ['notes', 'rhythm']) for (let i = 0; i < 3; i++) run('B', { mode }, T0);
  const b = modeStat(p, 'shchedryk', k, 'B');
  assert.equal(stage(b), 2); // 60 % with hints is not enough
  for (let i = 0; i < 3; i++) run('B', { mode: 'rhythm', tempo: 80, hide: false }, T0);
  assert.equal(stage(b), 2);
  for (let i = 0; i < 3; i++) run('B', { mode: 'rhythm', tempo: 80, hide: true }, T0 + H);
  assert.equal(stage(b), 3);
  assert.equal(level(b), 1); // not solid the same day
  // while it waits for tomorrow the next phrase is suggested
  assert.deepEqual(suggestNext(SHCHEDRYK, p, undefined, T0 + 2 * H), { phrase: 1, hands: 'R', stage: 0 });
  run('B', { mode: 'rhythm', tempo: 80, hide: true }, T0 + 3 * H); // same evening: does not confirm
  assert.equal(stage(b), 3);
  // next day the check comes first; a run with mistakes keeps it waiting, a clean one confirms
  assert.deepEqual(suggestNext(SHCHEDRYK, p, undefined, T0 + 20 * H), { phrase: 0, hands: 'B', stage: 3, due: true });
  run('B', { mode: 'rhythm', tempo: 80, hide: true, errs: 1 }, T0 + 20 * H);
  assert.equal(stage(b), 3);
  run('B', { mode: 'rhythm', tempo: 85, hide: true }, T0 + 20 * H);
  assert.equal(stage(b), 4);
  assert.equal(level(b), 2);
  assert.deepEqual(suggestNext(SHCHEDRYK, p, undefined, T0 + 20 * H), { phrase: 1, hands: 'R', stage: 0 });
});

test('progress: phrases that were solid under the old rule stay solid', () => {
  const old = { runs: 3, clean: 3, streak: 3, best: 3, errs: 0, avgMs: 6000, bestTempo: 60, last: 1, missed: {} };
  assert.equal(level(old), 2);
  const p = emptyProgress();
  p.songs.shchedryk = { last: 1, ranges: { '0-4': { last: 1, modes: { B: old } } } };
  recordRun(p, 'shchedryk', '0-4', { hands: 'B', errs: 2, ms: 1, tempo: 60 }, 5);
  assert.equal(level(modeStat(p, 'shchedryk', '0-4', 'B')), 2);
  assert.equal(finalHands(SHCHEDRYK), 'B');
});

test('progress: raw run log keeps every key with velocity, newest runs only', () => {
  const p = emptyProgress();
  const keys = [[0, 70, 96, 410, 0, 1], [520, 57, 31, 90, 1, 0], [700, 69, 64, 200, 1, 1]];
  recordRun(p, 'shchedryk', '0-4', { hands: 'R', errs: 1, ms: 3000, tempo: 60, bpm: 72, keys }, 1000);
  assert.equal(p.log.length, 1);
  assert.deepEqual(p.log[0], { t: 1000, song: 'shchedryk', range: '0-4', hands: 'R', mode: 'notes', hide: false, metro: false, loop: false, tempo: 60, bpm: 72, ms: 3000, keys, errs: 1, rhythm: [] });
  // an abandoned run is logged with the bar where it stopped and changes no run counter (it is a failed attempt: see below)
  logAbandoned(p, 'shchedryk', '0-4', { hands: 'R', mode: 'rhythm', metro: true, tempo: 60, bar: 2, step: 7, steps: 16, errs: 1, keys }, 1500);
  assert.deepEqual([p.log[1].ab, p.log[1].bar, p.log[1].step, p.log[1].steps, p.log[1].mode, p.log[1].metro], [1, 2, 7, 16, 'rhythm', true]);
  assert.equal(p.songs.shchedryk.ranges['0-4'].modes.R.runs, 1);
  p.log.pop();
  for (let i = 0; i < MAX_RUNS + 5; i++) recordRun(p, 'shchedryk', '0-4', { hands: 'R', errs: 0, ms: 1, keys: [[0, 70, 80, 100, 0, 1]] }, 2000 + i);
  assert.equal(p.log.length, MAX_RUNS);
  assert.equal(p.log[p.log.length - 1].t, 2000 + MAX_RUNS + 4);
});

// --- schema 2: honest song counters (1b) and per-bar summaries (1d) ---
const BL = bars(SHCHEDRYK); // 24 bars of 3 beats
const SID = SHCHEDRYK.id;
// a Notes run over bars 0-4, right hand: one key per beat, wrong keys at the given beats
const notesKeys = (wrongBeats = []) => {
  const k = [];
  for (let b = 0; b < 12; b++) { if (wrongBeats.includes(b)) k.push([b * 500, 40, 60, 100, b, 0]); k.push([b * 500 + 50, 70, 60, 100, b, 1]); }
  return k;
};

test('abandoned run after a mistake is a failed attempt: streaks reset; without a mistake it is ignored', () => {
  const p = emptyProgress();
  const run = (o) => recordRun(p, SID, '0-4', { hands: 'R', errs: 0, ms: 1, tempo: 60, mode: 'notes', ...o }, 10);
  run(); run();
  const m = modeStat(p, SID, '0-4', 'R');
  assert.equal(m.streak, 2); assert.equal(m.n.streak, 2);
  logAbandoned(p, SID, '0-4', { hands: 'R', mode: 'notes', bar: 1, step: 4, steps: 12, errs: 0 }, 20);
  assert.equal(m.streak, 2, 'no mistake: nothing changes');
  assert.equal(m.ab, undefined);
  logAbandoned(p, SID, '0-4', { hands: 'R', mode: 'notes', bar: 1, step: 4, steps: 12, errs: 1 }, 30);
  assert.equal(m.streak, 0); assert.equal(m.n.streak, 0); assert.equal(m.ab, 1);
  assert.equal(m.runs, 2, 'runs stays the count of finished runs');
  assert.equal(m.n.best, 2, 'the longest streak is history, kept');
  // "3 clean in a row" can no longer have a failure in between
  run(); run(); logAbandoned(p, SID, '0-4', { hands: 'R', mode: 'notes', bar: 0, errs: 2 }, 40); run();
  assert.equal(stage(m), 0);
  // Rhythm: the Rhythm streak and the fast streak reset, Notes is left alone
  for (let i = 0; i < 2; i++) run({ mode: 'rhythm', tempo: 80, hide: true });
  const nBefore = m.n.streak;
  logAbandoned(p, SID, '0-4', { hands: 'R', mode: 'rhythm', bar: 2, errs: 1 }, 50);
  assert.equal(m.r.streak, 0); assert.equal(m.r.fast, 0); assert.equal(m.n.streak, nBefore); assert.equal(m.ab, 3);
  // the first thing ever played in a range is an abandoned run with a mistake: a stat with no finished run, stage 0
  logAbandoned(p, SID, '4-8', { hands: 'L', mode: 'notes', bar: 4, errs: 1 }, 60);
  assert.equal(modeStat(p, SID, '4-8', 'L').ab, 1);
  assert.equal(stage(modeStat(p, SID, '4-8', 'L')), 0);
});

test('tempo: the achieved tempo is Rhythm only; bestTempo stays the set tempo of any clean run', () => {
  const p = emptyProgress();
  recordRun(p, SID, '0-4', { hands: 'R', errs: 0, ms: 1, tempo: 100, mode: 'notes' }, 1);
  recordRun(p, SID, '0-4', { hands: 'R', errs: 0, ms: 1, tempo: 70, mode: 'rhythm' }, 2);
  recordRun(p, SID, '0-4', { hands: 'R', errs: 1, ms: 1, tempo: 90, mode: 'rhythm' }, 3);
  const m = modeStat(p, SID, '0-4', 'R');
  assert.equal(m.bestTempo, 100);
  assert.equal(m.r.bestTempo, 70);
});

test('per-bar summaries: mistakes go to their bar; Rhythm issues and extra keys too; rec keeps the last 6', () => {
  const p = emptyProgress();
  recordRun(p, SID, '0-4', { hands: 'R', errs: 1, ms: 1, tempo: 60, mode: 'notes', keys: notesKeys([4]) }, 100, BL);
  assert.deepEqual(barSummary(p, SID, 0, 'R'), { runs: 1, clean: 1, errs: 0, streak: 1, last: 100, rec: '1' });
  assert.deepEqual(barSummary(p, SID, 1, 'R'), { runs: 1, clean: 0, errs: 1, streak: 0, last: 100, rec: '0' });
  assert.equal(barSummary(p, SID, 3, 'R').clean, 1);
  assert.equal(barSummary(p, SID, 4, 'R'), null, 'bars outside the range: nothing');
  assert.equal(barSummary(p, SID, 0, 'R', 'r'), null, 'Notes and Rhythm apart');
  // Rhythm: an issue in bar 2, an extra key at 1.5 beats after the start of bar 3 (bpm 120: 500 ms a beat)
  const keys = [[0, 70, 60, 100, 0, 1], [4750, 40, 60, 50, null, 0]];
  recordRun(p, SID, '0-4', { hands: 'R', errs: 2, extra: 1, ms: 1, tempo: 100, bpm: 120, mode: 'rhythm', rhythm: [{ bar: 2, m: 70, h: 'R', what: 'late', ms: 90 }], dev: [], keys }, 200, BL);
  assert.deepEqual([0, 1, 2, 3].map((b) => barSummary(p, SID, b, 'R', 'r').errs), [0, 0, 1, 1]);
  // abandoned in bar 2 after a mistake in bar 1: bars 0 and 1 count, bar 2 (half played, clean) does not
  logAbandoned(p, SID, '0-4', { hands: 'R', mode: 'notes', bar: 2, step: 7, steps: 12, errs: 1, keys: notesKeys([3]).slice(0, 8) }, 300, BL);
  assert.deepEqual([0, 1, 2, 3].map((b) => barSummary(p, SID, b, 'R').runs), [2, 2, 1, 1]);
  assert.equal(barSummary(p, SID, 1, 'R').rec, '00');
  // abandoned without a mistake: nothing
  logAbandoned(p, SID, '0-4', { hands: 'R', mode: 'notes', bar: 3, errs: 0, keys: notesKeys().slice(0, 10) }, 400, BL);
  assert.equal(barSummary(p, SID, 0, 'R').runs, 2);
  // rec: the newest 6 only
  for (let i = 0; i < 7; i++) recordRun(p, SID, '0-1', { hands: 'R', errs: i === 6 ? 1 : 0, ms: 1, mode: 'notes', keys: notesKeys(i === 6 ? [0] : []).slice(0, 3) }, 500 + i, BL);
  const b0 = barSummary(p, SID, 0, 'R');
  assert.equal(b0.rec, '111110'); assert.equal(b0.streak, 0); assert.equal(b0.runs, 9);
  // a run whose keys were thinned: its mistakes go to the last bar played
  assert.deepEqual(runBars({ range: '0-2', mode: 'notes', errs: 2, keys: [] }, BL), { bars: [0, 1], errs: { 1: 2 } });
  assert.equal(runBars({ range: '20-30', errs: 0 }, BL), null, 'a range outside the song');
});

test('migration v1 -> v2: backup copy, per-bar summaries from the log, legacy marks, idempotent, nothing lost', () => {
  // a v1 store shaped like his export: counters, a log with finished and abandoned runs, a 0.4.0 run without flags, an unknown song
  const v1 = { v: 1, ret: { shchedryk: { to: 'shchedryk-v1', t: 0, songs: 0, runs: 0 } }, songs: { [SID]: { last: 9, ranges: { '0-4': { last: 9, modes: { R: { runs: 3, clean: 2, streak: 2, best: 2, errs: 1, avgMs: 1, bestTempo: 90, last: 9, missed: { 70: 1 }, v: 2, n: { streak: 2, best: 2 } } } } } }, gone: { last: 1, ranges: {} } },
    log: [
      { t: 3, song: SID, range: '0-4', hands: 'R', mode: 'notes', hide: false, metro: false, loop: false, tempo: 90, bpm: 108, ms: 1, keys: notesKeys(), errs: 0, rhythm: [] },
      { t: 1, song: SID, range: '0-4', hands: 'R', tempo: 60, bpm: 72, ms: 1, keys: notesKeys([5]), errs: 1, rhythm: [] }, // 0.4.0: no mode / hide / metro
      { t: 4, song: SID, range: '0-4', hands: 'R', mode: 'notes', tempo: 90, ms: 1, keys: notesKeys([1]).slice(0, 4), ab: 1, bar: 0, step: 2, steps: 12, errs: 1 },
      { t: 2, song: SID, range: '0-4', hands: 'R', mode: 'notes', tempo: 90, ms: 1, keys: notesKeys(), errs: 0, rhythm: [] },
      { t: 5, song: 'gone', range: '0-2', hands: 'R', mode: 'notes', ms: 1, keys: [], errs: 0 },
    ] };
  const raw = JSON.stringify(v1);
  const store = new Map([[SONG_KEY, raw]]);
  const storage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  const barsOf = (id) => (id === SID ? BL : null);
  const p = loadProgress(storage, barsOf, 1000);
  assert.equal(p.v, 2);
  assert.equal(store.get(SONG_BAK), raw, 'the raw v1 string is kept once');
  assert.equal(JSON.parse(store.get(SONG_KEY)).v, 2, 'saved as v2');
  const m = modeStat(p, SID, '0-4', 'R');
  assert.deepEqual([m.runs, m.clean, m.streak, m.best, m.bestTempo, m.n.best], [3, 2, 2, 2, 90, 2], 'old counters untouched');
  assert.equal(m.lg, 1); assert.equal(m.ab, 1);
  assert.equal(p.log.length, 5, 'the log is kept as it was');
  assert.deepEqual(p.log.map((e) => e.t), [3, 1, 4, 2, 5]);
  // replayed in time order: bar 1 = mistake (t1), clean (t2), clean (t3); the abandoned run (t4) stopped in bar 0 with its mistake there
  // lg (0.23.0): all of these runs were made on the old Notes screen, before the Learn mode
  assert.deepEqual(barSummary(p, SID, 1, 'R'), { runs: 3, clean: 2, errs: 1, streak: 2, last: 3, rec: '011', lg: 3 });
  assert.deepEqual(barSummary(p, SID, 0, 'R'), { runs: 4, clean: 3, errs: 1, streak: 0, last: 4, rec: '1110', lg: 4 });
  assert.deepEqual(p.mig, { from: 1, t: 1000, runs: 4, skipped: 1 });
  assert.equal(p.up, PROG_UP);
  assert.ok(p.log.every((e) => e.lg === 1), 'every old Notes run is marked in the log');
  assert.equal(m.n.cl, undefined, 'no clean run in the Learn mode yet');
  // twice = no change
  const once = JSON.stringify(p);
  migrateProgress(p, barsOf, 2000);
  assert.equal(JSON.stringify(p), once);
  const again = loadProgress(storage, barsOf, 3000);
  assert.equal(JSON.stringify(again), once);
  assert.equal(store.get(SONG_BAK), raw, 'the backup is not overwritten');
  // an existing backup copy is not replaced by a later v1 string
  store.set(SONG_KEY, JSON.stringify({ ...v1, log: [] }));
  loadProgress(storage, barsOf, 4000);
  assert.equal(store.get(SONG_BAK), raw);
});

test('migration: no room for the backup copy still migrates; junk and empty storage give an empty v2', () => {
  const store = new Map([[SONG_KEY, JSON.stringify({ v: 1, songs: {}, log: [] })]]);
  const storage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { if (k === SONG_BAK) throw new Error('QuotaExceededError'); store.set(k, v); } };
  assert.equal(loadProgress(storage, () => BL).v, 2);
  assert.equal(JSON.parse(store.get(SONG_KEY)).v, 2);
  assert.deepEqual(loadProgress({ getItem: () => null }), emptyProgress());
  assert.deepEqual(loadProgress({ getItem: () => '{"v":7,"songs":{}}' }), emptyProgress());
});

test('storage budget: oldest runs lose their raw keys first, never the summaries; a quota error is reported', () => {
  const p = emptyProgress();
  const keys = Array.from({ length: 60 }, (_, i) => [i * 100, 60 + (i % 12), 64, 90, i, 1]);
  for (let i = 0; i < 50; i++) recordRun(p, SID, '0-4', { hands: 'R', errs: 0, ms: 1, mode: 'notes', keys: keys.map((k) => [...k]) }, i, BL);
  const sums = JSON.stringify(p.songs);
  const full = JSON.stringify(p).length;
  const n = thinLog(p, Math.floor(full * 0.6));
  assert.ok(n > 0 && JSON.stringify(p).length <= full * 0.6);
  assert.ok(p.log[0].thin === 1 && p.log[0].keys.length === 0 && p.log[0].nk === 60, 'oldest thinned, key count kept');
  assert.equal(p.log[49].thin, undefined, 'newest keep their keys');
  assert.equal(p.log.length, 50, 'no run entry dropped');
  assert.equal(JSON.stringify(p.songs), sums, 'summaries untouched');
  // quota: the first write fails, the second (after thinning to half) fits
  let tries = 0, saved = '';
  const tight = { setItem: (k, v) => { tries++; if (v.length > full * 0.4) throw new Error('QuotaExceededError'); saved = v; } };
  assert.equal(saveProgress(tight, p), true);
  assert.equal(tries, 2);
  assert.ok(saved.length <= full * 0.4);
  assert.equal(saveProgress({ setItem: () => { throw new Error('QuotaExceededError'); } }, p), false, 'still full: false, the app says so');
  assert.ok(SONG_BUDGET >= 1000000 && MAX_RUNS >= 2000);
});

// --- 0.23.0: runs of the old Notes screen, facts that outlive the log, unreadable storage ---
// Progress as 0.22.3 stored it: the same runs, without the fields 0.23.0 writes.
// pass 1 alone: SID is the 24-bar test fixture here, not stored runs of the old arrangement for pass 2 to retire
const FIXTURE_RET = { shchedryk: { to: 'shchedryk-v1', t: 0, songs: 0, runs: 0 } };
const asStoredBefore = (p) => {
  delete p.up;
  p.ret = FIXTURE_RET;
  for (const s of Object.values(p.songs)) for (const r of Object.values(s.ranges)) for (const m of Object.values(r.modes)) {
    if (m.n) delete m.n.cl;
    if (m.r) delete m.r.pt;
    if (m.p) delete m.p.h;
  }
  return p;
};

test('upgrade: Learn runs made before the Learn mode get a legacy mark, newer ones do not; nothing is recounted', () => {
  const p = emptyProgress();
  const T = LEARN_SINCE;
  const learn = (t, wrong = []) => recordRun(p, SID, '0-4', { hands: 'R', errs: wrong.length, ms: 1, tempo: 100, mode: 'notes', keys: notesKeys(wrong) }, t, BL);
  learn(T - 3000); learn(T - 2000, [4]); learn(T - 1000); // the old Notes screen: three runs, bar 1 failed once
  learn(T + 1000); learn(T + 2000, [0]); // the Learn mode: two runs, bar 0 failed once
  logAbandoned(p, SID, '0-4', { hands: 'R', mode: 'notes', bar: 1, step: 5, steps: 12, errs: 1, keys: notesKeys([3]).slice(0, 6) }, T + 3000, BL); // bars 0 and 1
  recordRun(p, SID, '0-4', { hands: 'R', errs: 0, ms: 1, tempo: 100, mode: 'recall', keys: notesKeys() }, T - 500, BL);
  // Rhythm: a graded pass with two small issues at 60 %, a failed run at 60 %, a pass at 70 %
  const rhythm = (t, tempo, pass, errs) => recordRun(p, SID, '0-4', { hands: 'R', errs, ms: 1, tempo, bpm: 60, mode: 'rhythm', pass, rhythm: [], dev: [], keys: notesKeys() }, t, BL);
  rhythm(T - 400, 60, true, 2); rhythm(T + 4000, 60, false, 5); rhythm(T + 5000, 70, true, 0);
  // Performance: the whole piece twice (failed, passed), a section once
  const perf = (t, key, pass) => recordRun(p, SID, key, { hands: 'B', errs: pass ? 0 : 3, ms: 1, tempo: 100, bpm: 60, mode: 'perf', pass, rhythm: [], dev: [], keys: [] }, t, BL);
  perf(T + 6000, '0-24', false); perf(T + 7000, '0-24', true); perf(T + 8000, '0-8', true);
  const fresh = JSON.parse(JSON.stringify(p)); // what 0.23.0 wrote run by run
  const sums = (q) => JSON.stringify(Object.values(q.songs[SID].bars).map((b) => Object.values(b).map((h) => Object.values(h).map((x) => [x.runs, x.clean, x.errs, x.streak, x.last, x.rec]))));
  const before = sums(p);
  upgradeProgress(asStoredBefore(p), (id) => (id === SID ? BL : null));
  assert.equal(p.up, PROG_UP);
  assert.equal(sums(p), before, 'runs, clean, errs, streak, last, rec: untouched');
  // the log: only the three old Learn runs are marked (the old Recall and Rhythm runs are not Learn)
  assert.deepEqual(p.log.filter((e) => e.lg).map((e) => [e.mode, e.t - T]), [['notes', -3000], ['notes', -2000], ['notes', -1000]]);
  // per bar: bars 0 and 1 have 6 Learn runs (3 old, 2 new, the abandoned one), bars 2 and 3 have 5 (3 old, 2 new)
  assert.deepEqual([0, 1, 2, 3].map((b) => [barSummary(p, SID, b, 'R').runs, barSummary(p, SID, b, 'R').lg]), [[6, 3], [6, 3], [5, 3], [5, 3]]);
  assert.equal(barSummary(p, SID, 0, 'R', 'c').lg, undefined, 'only Learn summaries carry the mark');
  // facts copied from the log to the counters: the same values 0.23.0 writes run by run
  const m = modeStat(p, SID, '0-4', 'R'), f = modeStat(fresh, SID, '0-4', 'R');
  assert.equal(m.n.cl, 1, 'one clean run in the Learn mode (the three old runs are not in it)');
  assert.deepEqual(m.r.pt, { 60: 1, 70: 1 });
  assert.deepEqual(m.r.pt, f.r.pt);
  assert.deepEqual(modeStat(p, SID, '0-24', 'B').p.h, [[T + 6000, 0], [T + 7000, 1]]);
  assert.deepEqual(modeStat(p, SID, '0-24', 'B').p.h, modeStat(fresh, SID, '0-24', 'B').p.h);
  assert.equal(modeStat(p, SID, '0-8', 'B').p.h, undefined, 'a section keeps no history');
  // run by run 0.23.0 counts every clean Learn run made from now on (the old ones were stored before it)
  assert.equal(f.n.cl, 3);
  // twice = no change; progress written by 0.23.0 is left alone
  const once = JSON.stringify(p);
  upgradeProgress(p, () => BL);
  assert.equal(JSON.stringify(p), once);
  const mine = JSON.stringify(fresh);
  upgradeProgress(fresh, () => BL);
  assert.equal(JSON.stringify(fresh), mine);
});

test('upgrade: a device that moved to schema 2 after the Learn mode went live: its runs until then are old ones too', () => {
  const T = LEARN_SINCE;
  const p = emptyProgress();
  recordRun(p, SID, '0-4', { hands: 'R', errs: 0, ms: 1, mode: 'notes', keys: notesKeys() }, T + 1000, BL); // still on the old version
  recordRun(p, SID, '0-4', { hands: 'R', errs: 0, ms: 1, mode: 'notes', keys: notesKeys() }, T + 9000, BL);
  asStoredBefore(p).mig = { from: 1, t: T + 5000, runs: 1, skipped: 0 };
  upgradeProgress(p, () => BL);
  assert.deepEqual(p.log.map((e) => e.lg || 0), [1, 0]);
  assert.equal(barSummary(p, SID, 0, 'R').lg, 1);
  assert.equal(modeStat(p, SID, '0-4', 'R').n.cl, 1);
});

test('load: stored progress from before 0.23.0 is upgraded and saved once; a song that left the library keeps its runs', () => {
  const p = emptyProgress();
  recordRun(p, SID, '0-4', { hands: 'R', errs: 0, ms: 1, mode: 'notes', keys: notesKeys() }, LEARN_SINCE - 1000, BL);
  recordRun(p, 'gone', '0-2', { hands: 'R', errs: 0, ms: 1, mode: 'notes', keys: [[0, 60, 64, 90, 0, 1]] }, LEARN_SINCE - 900, null);
  const store = new Map([[SONG_KEY, JSON.stringify(asStoredBefore(p))]]);
  let writes = 0;
  const storage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { writes++; store.set(k, String(v)); } };
  const q = loadProgress(storage, (id) => (id === SID ? BL : null));
  assert.equal(q.up, PROG_UP);
  assert.equal(barSummary(q, SID, 0, 'R').lg, 1);
  assert.equal(q.log.length, 2);
  assert.equal(q.log[1].lg, 1, 'the run of the unknown song is an old Notes run as well');
  assert.equal(writes, 1);
  assert.equal(JSON.parse(store.get(SONG_KEY)).up, PROG_UP);
  assert.equal(store.has(SONG_BAK), false, 'no v1 backup for a v2 store');
  loadProgress(storage, (id) => (id === SID ? BL : null));
  assert.equal(writes, 1, 'the second load writes nothing');
});

test('load: a stored string this version cannot read is copied aside before empty progress replaces it', () => {
  for (const raw of ['{"v":7,"songs":{"x":{}},"log":[]}', '{"v":2,"songs":', 'null']) {
    const store = new Map([[SONG_KEY, raw]]);
    const storage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
    assert.deepEqual(loadProgress(storage, () => BL), emptyProgress());
    assert.equal(store.get(SONG_UNREAD), raw, 'kept: ' + raw);
    assert.equal(store.get(SONG_KEY), raw, 'loading alone overwrites nothing');
    // a later unreadable string does not replace the first copy
    store.set(SONG_KEY, '{"v":9}');
    loadProgress(storage, () => BL);
    assert.equal(store.get(SONG_UNREAD), raw);
  }
  // nothing stored, or an empty string: no copy
  const store = new Map();
  loadProgress({ getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v) }, () => BL);
  assert.equal(store.size, 0);
  // no room for the copy: still empty progress, no throw
  assert.deepEqual(loadProgress({ getItem: (k) => (k === SONG_KEY ? '{"v":7}' : null), setItem: () => { throw new Error('QuotaExceededError'); } }, () => BL), emptyProgress());
});

test('save: when the smaller copy does not fit either, the raw keys in memory are kept', () => {
  const p = emptyProgress();
  const keys = Array.from({ length: 60 }, (_, i) => [i * 100, 60 + (i % 12), 64, 90, i, 1]);
  for (let i = 0; i < 20; i++) recordRun(p, SID, '0-4', { hands: 'R', errs: 0, ms: 1, mode: 'notes', keys: keys.map((k) => [...k]) }, i, BL);
  const before = JSON.stringify(p);
  assert.equal(saveProgress({ setItem: () => { throw new Error('QuotaExceededError'); } }, p), false);
  assert.equal(JSON.stringify(p), before, 'nothing was dropped for a save that did not happen');
  // the second write fits: memory is thinned the same way as the stored copy
  let saved = '';
  const tight = { setItem: (k, v) => { if (v.length > before.length * 0.6) throw new Error('QuotaExceededError'); saved = v; } };
  assert.equal(saveProgress(tight, p), true);
  assert.equal(JSON.stringify(p), saved);
  assert.ok(p.log[0].thin === 1 && p.log[19].thin === undefined);
});
