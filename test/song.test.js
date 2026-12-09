import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHand, midiOf, makeSong, bars, sliceNotes, steps, keyRange, suggestPhrases, suggestHands, fromMidi, validSong, noteLabel } from '../js/engine/song.js';
import { parseMidi, writeMidi } from '../js/engine/midifile.js';
import { SHCHEDRYK, SHCHEDRYK_TEXT } from '../js/songs/shchedryk.js';
import { emptyProgress, recordRun, logAbandoned, suggestNext, level, stage, finalHands, rangeKey, modeStat, MAX_RUNS } from '../js/engine/songprogress.js';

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
  // an abandoned run is logged with the bar where it stopped and changes no counter
  logAbandoned(p, 'shchedryk', '0-4', { hands: 'R', mode: 'rhythm', metro: true, tempo: 60, bar: 2, step: 7, steps: 16, errs: 1, keys }, 1500);
  assert.deepEqual([p.log[1].ab, p.log[1].bar, p.log[1].step, p.log[1].steps, p.log[1].mode, p.log[1].metro], [1, 2, 7, 16, 'rhythm', true]);
  assert.equal(p.songs.shchedryk.ranges['0-4'].modes.R.runs, 1);
  p.log.pop();
  for (let i = 0; i < MAX_RUNS + 5; i++) recordRun(p, 'shchedryk', '0-4', { hands: 'R', errs: 0, ms: 1, keys: [[0, 70, 80, 100, 0, 1]] }, 2000 + i);
  assert.equal(p.log.length, MAX_RUNS);
  assert.equal(p.log[p.log.length - 1].t, 2000 + MAX_RUNS + 4);
});
