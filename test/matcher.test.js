import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMatcher } from '../js/engine/matcher.js';

const note = (pc) => ({ ids: [pc], exact: false, neutral: [] });
const chord = (pcs, extra = {}) => ({ ids: pcs, exact: false, neutral: [], ...extra });

test('single note: any octave, wrong then right', () => {
  const m = createMatcher();
  m.start(note(4)); // E
  assert.equal(m.press(65, 0).type, 'wrong'); // F
  assert.deepEqual(m.view(), { 65: 'bad' });
  assert.equal(m.press(52, 10).type, 'ok'); // E3 while F still held: blocked
  assert.equal(m.done, false);
  const r = m.release(65, 20); // releasing the wrong key completes
  assert.equal(r.type, 'done');
  assert.equal(r.errs, 1);
});

test('single note: correct on first try', () => {
  const m = createMatcher();
  m.start(note(0));
  const r = m.press(84, 0);
  assert.deepEqual(r, { type: 'done', errs: 0 });
  assert.equal(m.press(60, 5).type, 'ignored');
});

test('wrong result carries the pressed id for confusion stats', () => {
  const m = createMatcher();
  m.start(note(5));
  const r = m.press(64, 0);
  assert.equal(r.type, 'wrong');
  assert.equal(r.id, 4);
  assert.equal(r.midi, 64);
  assert.equal(r.reason, 'note');
});

test('exact mode needs the exact key', () => {
  const m = createMatcher();
  m.start({ ids: [72], exact: true, neutral: [60] });
  assert.equal(m.press(60, 0).type, 'neutral');
  assert.equal(m.press(84, 5).type, 'wrong');
  m.release(84, 6);
  assert.equal(m.press(72, 10).type, 'done');
});

test('ghost keys from the previous task are ignored until released', () => {
  const m = createMatcher();
  m.start(note(0), [62]); // D still held from before
  assert.equal(m.press(62, 0).type, 'ghost'); // repeated note-on of a ghost
  assert.equal(m.release(62, 5).type, 'ghost');
  assert.equal(m.press(62, 10).type, 'wrong'); // now it counts
  m.release(62, 11);
  assert.equal(m.press(60, 20).type, 'done');
});

test('a held correct key of the next task still has to be pressed again', () => {
  const m = createMatcher();
  m.start(note(0), [60]); // C held from the last task, and the new task is C again
  assert.equal(m.done, false);
  assert.equal(m.release(60, 0).type, 'ghost');
  assert.equal(m.press(60, 10).type, 'done');
});

test('chord: all notes pressed together, any octave and order', () => {
  const m = createMatcher();
  m.start(chord([3, 7, 10])); // E♭ major
  assert.equal(m.press(70, 0).type, 'ok');
  assert.equal(m.press(51, 15).type, 'ok');
  assert.equal(m.press(67, 30).type, 'done');
});

test('chord: doubled chord tones are fine, a foreign note blocks', () => {
  const m = createMatcher();
  m.start(chord([0, 4, 7]));
  m.press(48, 0);
  m.press(60, 0);
  m.press(64, 5);
  assert.equal(m.press(69, 6).type, 'wrong'); // A is extra
  assert.equal(m.press(67, 10).type, 'ok'); // complete, but A is held
  assert.equal(m.release(69, 40).type, 'done');
  assert.equal(m.errs, 1);
});

test('chord: rolled within the window counts even if a finger lifted', () => {
  const m = createMatcher({ windowMs: 250 });
  m.start(chord([0, 4, 7]));
  m.press(60, 0);
  m.release(60, 80);
  m.press(64, 120);
  assert.equal(m.press(67, 200).type, 'done');
});

test('chord: a note released longer than the window ago does not count', () => {
  const m = createMatcher({ windowMs: 250 });
  m.start(chord([0, 4, 7]));
  m.press(60, 0);
  m.release(60, 50);
  m.press(64, 400);
  assert.equal(m.press(67, 420).type, 'ok');
  assert.equal(m.press(60, 500).type, 'done'); // add C again while E and G are held
});

test('chord: slow search while holding keys still completes', () => {
  const m = createMatcher();
  m.start(chord([9, 0, 4]));
  m.press(57, 0);
  m.press(60, 2000);
  assert.equal(m.press(64, 5000).type, 'done');
});

test('chord inversion: wrong bass counts one error per attempt', () => {
  const m = createMatcher();
  m.start(chord([0, 4, 7], { bass: 4 })); // C major, E in the bass
  m.press(60, 0);
  m.press(64, 0);
  const r = m.press(67, 5);
  assert.equal(r.type, 'wrong');
  assert.equal(r.reason, 'bass');
  assert.equal(m.release(67, 100).type, 'release');
  assert.equal(m.press(67, 110).type, 'ok'); // same wrong voicing: no second error
  assert.equal(m.errs, 1);
  for (const k of [60, 64, 67]) m.release(k, 300);
  m.press(64, 1000);
  m.press(67, 1000);
  assert.equal(m.press(72, 1010).type, 'done');
  assert.equal(m.errs, 1);
});

test('sequence: steps in order, legato keys become ghosts', () => {
  const m = createMatcher();
  m.startTask({ steps: [note(0), note(4), note(7)] });
  assert.deepEqual(m.press(60, 0), { type: 'step', index: 0, errs: 0 });
  assert.equal(m.stepIndex, 1);
  assert.equal(m.release(60, 50).type, 'ghost'); // C was held into step 2
  assert.equal(m.press(62, 100).type, 'wrong');
  m.release(62, 120);
  assert.equal(m.press(64, 200).type, 'step');
  const r = m.press(67, 300);
  assert.deepEqual(r, { type: 'done', errs: 1 });
});

test('sequence of exact chords (progression)', () => {
  const m = createMatcher();
  m.startTask({ steps: [chord([0, 4, 7]), chord([5, 9, 0])] });
  m.press(60, 0); m.press(64, 0);
  assert.equal(m.press(67, 0).type, 'step');
  // C is common to both chords: it must be pressed again for the second chord
  m.release(64, 100); m.release(67, 100);
  m.press(65, 150); m.press(69, 150);
  assert.equal(m.done, false);
  m.release(60, 160);
  assert.equal(m.press(60, 170).type, 'done');
});

test('start resets errors and state', () => {
  const m = createMatcher();
  m.start(note(0));
  m.press(61, 0);
  m.start(note(2), [61]);
  assert.equal(m.errs, 0);
  assert.deepEqual(m.view(), {});
  assert.equal(m.press(62, 10).type, 'done');
});

test('pair: the same note twice, two octaves, either order', () => {
  const m = createMatcher();
  const step = { ids: [7], exact: false, pair: true, neutral: [] };
  m.start(step);
  assert.equal(m.press(55, 0).type, 'ok'); // G3 alone is not enough
  assert.equal(m.release(55, 40).type, 'release');
  assert.equal(m.press(55, 3000).type, 'ok');
  assert.equal(m.press(55, 3010).type, 'ok'); // the same key again adds nothing
  const r = m.press(67, 3100);
  assert.equal(r.type, 'done');
});

test('pair: a wrong key still counts, the two keys may be an octave or more apart', () => {
  const m = createMatcher();
  m.start({ ids: [7], exact: false, pair: true, neutral: [] });
  assert.equal(m.press(67, 0).type, 'ok');
  assert.equal(m.press(60, 50).type, 'wrong');
  assert.equal(m.release(60, 100).type !== 'done', true);
  assert.equal(m.press(43, 150).type, 'done'); // G2 + G4: two octaves apart
});

// 0.40.3, Viktor 2026-12-13: on the song screen a wrong key no longer holds the run
const ex = (...ids) => ({ ids, exact: true });
// lessons check of 0.107.2, finding 5: three keys struck at once ran a three-note join to its end and used up a try
test('moveOn: one wrong chord takes one note, not the whole fragment', () => {
  const m = createMatcher({ moveOn: true });
  m.startTask({ steps: [ex(62), ex(60), ex(64)] });
  m.press(70, 0); m.press(72, 10); m.press(74, 20);
  assert.equal(m.stepIndex, 1);
  assert.equal(m.errs, 3);
  m.release(70); m.release(72); m.release(74);
  assert.equal(m.press(60, 600).type, 'step');
  assert.equal(m.press(64, 900).type, 'done');
  // two wrong keys one after another are still two notes passed
  m.startTask({ steps: [ex(62), ex(60), ex(64)] });
  m.press(70, 0); m.release(70); m.press(72, 400);
  assert.equal(m.stepIndex, 2);
});

test('moveOn: a wrong key on a one-note step counts and moves on', () => {
  const m = createMatcher({ moveOn: true });
  m.startTask({ steps: [ex(62), ex(60), ex(62)] });
  const r = m.press(63, 0);
  assert.equal(r.type, 'wrong');
  assert.equal(r.fill, 62);
  assert.equal(r.adv.type, 'step');
  assert.equal(m.stepIndex, 1);
  assert.equal(m.press(60, 300).type, 'step'); // the held wrong key does not block the next note
  assert.equal(m.press(62, 600).type, 'done');
  assert.equal(m.errs, 1);
});
test('moveOn: B4 for B♭4 in a chord with D5: counted, the run goes on', () => {
  const m = createMatcher({ moveOn: true });
  m.startTask({ steps: [ex(74, 70), ex(70, 67), ex(74)] });
  assert.equal(m.press(74, 0).type, 'ok');
  const r = m.press(71, 20);
  assert.equal(r.type, 'wrong');
  assert.equal(r.fill, 70);
  assert.equal(r.adv.type, 'step');
  assert.equal(m.press(70, 400).type, 'ok');
  assert.equal(m.press(67, 420).type, 'step');
  assert.equal(m.errs, 1);
});
test('moveOn: the missed key played right after is a fix, not a new error', () => {
  const m = createMatcher({ moveOn: true });
  m.startTask({ steps: [ex(70), ex(67), ex(69)] });
  assert.equal(m.press(71, 0).adv.type, 'step');
  assert.equal(m.press(70, 300).type, 'fix');
  assert.equal(m.press(67, 600).type, 'step');
  assert.equal(m.errs, 1);
  // only right after: a later key of the lost note is judged as usual
  const k = createMatcher({ moveOn: true });
  k.startTask({ steps: [ex(70), ex(67), ex(69)] });
  k.press(71, 0);
  assert.equal(k.press(70, 2000).type, 'wrong');
});
test('moveOn: a wrong key on the last step ends the run', () => {
  const m = createMatcher({ moveOn: true });
  m.startTask({ steps: [ex(60), ex(62)] });
  m.press(60, 0);
  const r = m.press(64, 300);
  assert.equal(r.type, 'wrong');
  assert.equal(r.adv.type, 'done');
  assert.equal(m.done, true);
});
test('without moveOn a wrong key still holds the step (trainers)', () => {
  const m = createMatcher();
  m.startTask({ steps: [ex(60), ex(62)] });
  const r = m.press(61, 0);
  assert.equal(r.type, 'wrong');
  assert.equal(r.adv, undefined);
  assert.equal(m.stepIndex, 0);
});
test('moveOn + echo: a chord struck again is still taken back, it fills nothing', () => {
  const m = createMatcher({ moveOn: true, echoMs: 1500 });
  m.startTask({ steps: [ex(60, 64, 67), ex(62)] });
  m.press(60, 0); m.press(64, 5); assert.equal(m.press(67, 10).type, 'step');
  m.release(60, 100); m.release(64, 100); m.release(67, 100);
  const a = m.press(60, 300);
  assert.equal(a.type, 'wrong');
  assert.equal(a.adv, undefined);
  assert.equal(m.press(64, 310).type, 'echo');
  assert.equal(m.errs, 0);
  assert.equal(m.press(62, 600).type, 'done');
});
