import test from 'node:test';
import assert from 'node:assert/strict';
import { staffStep, howFar, wrongGroups, pairExtras, noteInBar, worstBar, wrongCount, nearestNote } from '../js/engine/wrongkeys.js';
import { createTiming } from '../js/engine/timing.js';
import { noteLabel } from '../js/engine/song.js';
import { bars, sliceNotes, steps } from '../js/engine/song.js';
import { songLabel } from '../js/engine/accomp.js';
import { SHCHEDRYK } from './shchedryk-v1.js';

const L = (m) => songLabel(SHCHEDRYK, m); // Shchedryk is spelled with flats

test('staff step: letters and octaves, accidentals on the same step', () => {
  assert.equal(staffStep('C4'), 28);
  assert.equal(staffStep('B3'), 27);
  assert.equal(staffStep('B♭4'), staffStep('B4'));
  assert.equal(staffStep('F♯3'), staffStep('F3'));
  assert.equal(staffStep('x'), null);
});

test('how far: white keys = staff steps, octave words, same step other key', () => {
  assert.equal(howFar(81, 79, L).text, 'one white key too high. Go down one white key: G5'); // A5 for G5
  assert.equal(howFar(72, 74, L).short, 'one white key too low'); // C5 for D5
  assert.equal(howFar(84, 72, L).short, 'an octave too high');
  assert.equal(howFar(60, 84, L).short, 'two octaves too low');
  assert.equal(howFar(76, 72, L).text, '2 white keys too high. Go down 2 white keys: C5'); // E5 for C5
  assert.equal(howFar(71, 70, L).text, 'B♭4 is the black key just left'); // B4 for B♭4
  assert.equal(howFar(66, 67, (m) => noteLabel(m, true)).text, 'G4 is the white key just right'); // G♭4 for G4
  assert.equal(howFar(66, 67, (m) => noteLabel(m, false)).short, 'one white key too low'); // F♯4 for G4: another step
});

test('Learn / Recall groups: per note, keys in order, count, both hands by nearest pitch', () => {
  const st = [{ t: 0, notes: [{ m: 79, t: 0, h: 'R' }] }, { t: 1, notes: [{ m: 74, t: 1, h: 'R' }, { m: 50, t: 1, h: 'L' }] }];
  const keys = [[0, 81, 64, 100, 0, 0], [300, 81, 64, 100, 0, 0], [600, 79, 64, 100, 0, 1], [900, 48, 64, 100, 1, 0], [950, 72, 64, 100, 1, 0], [1000, 74, 64, 100, 1, 1], [1100, 99, 64, 100, null, 0]];
  const g = wrongGroups(keys, st);
  assert.equal(g.length, 3);
  assert.deepEqual(g.map((x) => [x.t, x.h, x.want, x.played, x.count]), [[0, 'R', 79, [81], 2], [1, 'R', 74, [72], 1], [1, 'L', 50, [48], 1]]);
  assert.equal(wrongCount(g), '4 wrong keys on 3 notes');
  assert.equal(wrongCount(g.slice(1, 2)), '1 wrong key on 1 note');
  assert.equal(nearestNote(st[1].notes, 60).m, 50);
});

test('Rhythm: a wrong pitch pairs with the missed note near it; a stray key stays extra', () => {
  const notes = [{ m: 72, t: 0, d: 1, h: 'R' }, { m: 74, t: 1, d: 1, h: 'R' }, { m: 76, t: 2, d: 1, h: 'R' }];
  const T = createTiming({ notes, beatMs: 500, t0: 1000 });
  const keys = [];
  const press = (m, t) => { const r = T.press(m, t); keys.push([t - 1000, m, 64, null, r.type === 'note' ? r.s.n.t : null, r.type === 'note' ? 1 : 0]); };
  press(72, 1000);
  press(76, 1500); // E5 for D5 at beat 1: an extra key, D5 missed
  press(76, 2000);
  press(90, 2400); // far from any missed note? beat 2.8: D5's onset is 1.8 beats back
  T.tick(5000);
  const r = pairExtras(T.states, keys, { t0: 1000, beatMs: 500 });
  assert.equal(r.groups.length, 1);
  assert.deepEqual([r.groups[0].want, r.groups[0].played, r.groups[0].count], [74, [76], 1]);
  assert.equal(r.extras.length, 1);
  assert.equal(r.extras[0].m, 90);
  assert.ok(Math.abs(r.extras[0].beat - 2.8) < 1e-6);
});

test('note in bar and the worst bar on Shchedryk', () => {
  const bs = bars(SHCHEDRYK), b = bs[16];
  const rh = SHCHEDRYK.notes.filter((n) => n.h === 'R' && n.t >= b.t && n.t < b.t + b.len).sort((a, c) => a.t - c.t);
  assert.equal(noteInBar(SHCHEDRYK.notes, bs, rh[0]), 1);
  assert.equal(noteInBar(SHCHEDRYK.notes, bs, rh[2]), 3);
  const barOf = (t) => bs.findIndex((x) => t >= x.t - 1e-6 && t < x.t + x.len - 1e-6);
  const g = [{ t: rh[2].t, count: 2 }, { t: bs[17].t, count: 1 }, { t: bs[18].t, count: 2 }];
  assert.equal(worstBar(g, barOf), 16);
  const ns = sliceNotes(SHCHEDRYK, 16, 20, 'R');
  assert.ok(steps(ns).length > 8);
});

test('Rhythm: the right key of a missed note played off its time is not a wrong key (0.40.3)', () => {
  const notes = [{ m: 70, t: 0, d: 1, h: 'R' }, { m: 67, t: 1, d: 1, h: 'R' }, { m: 69, t: 2, d: 1, h: 'R' }];
  const T = createTiming({ notes, beatMs: 500, t0: 1000 });
  const keys = [];
  const press = (m, t) => { const r = T.press(m, t); keys.push([t - 1000, m, 64, null, r.type === 'note' ? r.s.n.t : null, r.type === 'note' ? 1 : 0]); };
  press(70, 1000);
  press(67, 1700); // G4 0.4 beat late: past the judging window, G4 missed and the key extra
  press(70, 2050); // B♭4 for A4 (wrong pitch near the missed A4)
  T.tick(5000);
  const r = pairExtras(T.states, keys, { t0: 1000, beatMs: 500 });
  assert.equal(keys[1][5], 0, 'the late G4 is an extra key for the timing');
  assert.deepEqual(r.groups.map((g) => [g.want, g.played]), [[69, [70]]]);
  assert.equal(r.offTime.length, 1);
  assert.deepEqual([r.offTime[0].m, r.offTime[0].ms], [67, 200]);
  assert.equal(r.extras.length, 0);
});
