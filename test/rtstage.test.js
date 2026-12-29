// Rhythm Trainer stages Along / Guided / Alone (W2-E): Along hands and levels, Alone helps and offers, the Learning watch,
// the bar a stop counts in from, the timeline rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';

test('Along: his hands, the app hands, the fade and help', () => {
  assert.equal(E.alongUser('appL'), 'R');
  assert.equal(E.alongUser('appR'), 'L');
  assert.equal(E.alongUser('appB'), 'B');
  assert.equal(E.alongApp('appL'), 'L');
  assert.equal(E.alongApp('quiet'), 'B');
  assert.deepEqual([0, 1, 2, 3, 9].map((k) => E.alongLevel('appL', k)), [1, 0.6, 0.3, 0, 0]);
  assert.equal(E.alongLevel('quiet', 0), E.QUIET);
  assert.equal(E.alongFor('R', 'appB'), 'appL');
  assert.equal(E.alongFor('B', 'appL'), 'appB');
  assert.equal(E.alongFor('B', 'quiet'), 'quiet');
  assert.equal(E.appOwnPart('along', 'appB', {}, 0), true);
  assert.equal(E.appOwnPart('along', 'appB', {}, 3), false, 'faded out: his own playing');
  assert.equal(E.appOwnPart('along', 'appL', {}, 0), false, 'the other hand is not his part');
  assert.equal(E.appOwnPart('alone', 'appL', { ref: true }, 0), true);
  assert.equal(E.appOwnPart('guided', 'appB', { ref: true }, 0), false);
});

test('defaults: Learning in Along and Guided, Performance in Alone; helps on except the reference', () => {
  const c = E.rtDefaults({});
  assert.deepEqual(c.err, { along: 'learn', guided: 'learn', alone: 'perf' });
  assert.equal(c.along, 'appL');
  assert.equal(c.fade, true);
  assert.deepEqual(E.helpsOff(c.helps), ['ref']);
  assert.equal(E.rtDefaults({ along: 'nope' }).along, 'appL');
});

test('Alone: the next help after 2 clean runs with the same helps', () => {
  const h = { ...E.HELPS_ON };
  assert.equal(E.helpNext(h), 'sub');
  const hk = E.helpsOff(h).join();
  assert.equal(E.helpOffer([{ clean: true, hk }], h), null);
  assert.deepEqual(E.helpOffer([{ clean: true, hk }, { clean: true, hk }], h), { k: 'sub', label: 'Subdivision clicks' });
  assert.equal(E.helpOffer([{ clean: true, hk }, { clean: false, hk }], h), null);
  assert.equal(E.helpOffer([{ clean: true, hk: 'x' }, { clean: true, hk }], h), null, 'a run with other helps does not count');
  const all = Object.fromEntries(E.HELPS.map(([k]) => [k, false]));
  assert.equal(E.helpNext(all), null);
  assert.equal(E.helpOffer([{ clean: true, hk: E.helpsOff(all).join() }, { clean: true, hk: E.helpsOff(all).join() }], all), null);
});

// 3/4, quarter = 600 ms: bar 1 = beats 0-3, bar 2 = 3-6
const notes = [
  { t: 0, d: 1, m: 70, h: 'R' }, { t: 1, d: 0.5, m: 69, h: 'R' }, { t: 1.5, d: 0.5, m: 70, h: 'R' }, { t: 2, d: 1, m: 67, h: 'R' },
  { t: 3, d: 1, m: 70, h: 'R' }, { t: 3, d: 3, m: 43, h: 'L' }, { t: 3, d: 3, m: 50, h: 'L' }, { t: 4, d: 1, m: 69, h: 'R' }, { t: 5, d: 1, m: 67, h: 'R' },
];
const bm = 600;
const at = (t, ms = 0) => 1000 + t * bm + ms;

test('Learning watch: on time and a steady late phase never stop', () => {
  const W = E.learnWatch({ notes, beatMs: bm, t0: 1000, fromBeat: 0 });
  const keys = [];
  for (const n of notes) keys.push({ t: at(n.t, 120), m: n.m }); // 120 ms late all the way (his phase)
  assert.equal(W.step(keys, at(7)), null);
  assert.equal(W.settled(), 7);
});

test('Learning watch: two onsets in a row not played stop at the first of them', () => {
  const W = E.learnWatch({ notes, beatMs: bm, t0: 1000, fromBeat: 0 });
  const keys = [{ t: at(0), m: 70 }, { t: at(1), m: 69 }];
  assert.equal(W.step(keys, at(1.5) + 100), null, 'one onset missed is not a stop yet');
  const r = W.step(keys, at(2) + 400);
  assert.equal(r && r.why, 'miss');
  assert.equal(r.t, 1.5);
});

test('Learning watch: one missed onset then back on is no stop; a key far off its beat is not on it', () => {
  const W = E.learnWatch({ notes, beatMs: bm, t0: 1000, fromBeat: 0 });
  const keys = [{ t: at(0), m: 70 }, { t: at(1.5), m: 70 }, { t: at(2), m: 67 }];
  assert.equal(W.step(keys, at(2.6)), null);
  const W2 = E.learnWatch({ notes, beatMs: bm, t0: 1000, fromBeat: 0 });
  const far = [{ t: at(0), m: 70 }, { t: at(1) + 350, m: 69 }]; // more than half a beat late, then nothing
  assert.equal(W2.step(far, at(2.6)), null, 'the late A is taken as a wrong key on the next onset (on time there)');
  const r = W2.step(far, at(3) + 400);
  assert.equal(r && r.why, 'miss');
  assert.equal(r.t, 2);
});

test('Learning watch: wrong keys for a chord stop; one wrong key on time does not', () => {
  const W = E.learnWatch({ notes, beatMs: bm, t0: 1000, fromBeat: 0 });
  const keys = [{ t: at(0), m: 71 }, { t: at(1), m: 69 }, { t: at(1.5), m: 70 }, { t: at(2), m: 67 }, { t: at(3), m: 72 }, { t: at(3), m: 45 }, { t: at(3), m: 52 }];
  const r = W.step(keys, at(3.6));
  assert.equal(r && r.why, 'wrong');
  assert.equal(r.t, 3);
});

test('Learning watch: eighths a touch early keep their own keys, so the stop is at the note he missed', () => {
  const line = [{ t: 0, d: 0.5, m: 70, h: 'R' }, { t: 0.5, d: 0.5, m: 69, h: 'R' }, { t: 1, d: 1, m: 67, h: 'R' }, { t: 2, d: 1, m: 65, h: 'R' }];
  const W = E.learnWatch({ notes: line, beatMs: bm, t0: 1000, fromBeat: 0 });
  const keys = [{ t: at(0, -10), m: 70 }, { t: at(0.5, -10), m: 69 }]; // then he stops playing
  assert.equal(W.step(keys, at(1.5) + 10), null, 'one onset missed is not a stop yet');
  const r = W.step(keys, at(2.6));
  assert.equal(r && r.why, 'miss');
  assert.equal(r.t, 1, 'the first note he did not play, not an eighth he did');
  const again = [{ t: 0, d: 0.5, m: 70, h: 'R' }, { t: 0.5, d: 0.5, m: 70, h: 'R' }, { t: 1, d: 1, m: 67, h: 'R' }]; // the same key twice
  const W2 = E.learnWatch({ notes: again, beatMs: bm, t0: 1000, fromBeat: 0 });
  assert.equal(W2.step([{ t: at(0, -10), m: 70 }, { t: at(0.5, -10), m: 70 }, { t: at(1, -10), m: 67 }], at(1.6)), null);
  assert.equal(W2.settled(), 3);
});

test('restart bar: the bar of the slip, or the bar before for the move into a bar; never before the range', () => {
  const bars = [{ t: 0, len: 3 }, { t: 3, len: 3 }, { t: 6, len: 3 }];
  assert.equal(E.restartBar(bars, 4, 0), 1);
  assert.equal(E.restartBar(bars, 3, 0), 0, 'the move into bar 2: count in from bar 1');
  assert.equal(E.restartBar(bars, 3, 1), 1, 'not before the range');
  assert.equal(E.restartBar(bars, 0, 0), 0);
});

test('timeline rows: hands of each onset, played beat, misses', () => {
  const keys = notes.filter((n) => n.t !== 4).map((n) => ({ t: at(n.t, n.t === 3 ? 90 : 0), m: n.m, hold: n.d * bm }));
  const J = E.judgeRun({ notes, keys, beatMs: bm, t0: 1000, fromBeat: 0, clock: true, bars: [{ t: 0, len: 3, beats: 3 }, { t: 3, len: 3, beats: 3 }] });
  const rows = E.tlRows(J, notes, bm);
  assert.equal(rows.length, 7);
  const r3 = rows.find((r) => r.t === 3);
  assert.deepEqual(r3.hs, ['R', 'L']);
  assert.ok(Math.abs(r3.at - (3 + 90 / bm)) < 0.02);
  assert.equal(rows.find((r) => r.t === 4).miss, true);
  assert.equal(rows.find((r) => r.t === 0).v, 'ok');
});

test('Learning watch: coming in one click early (on the last count-in click) is an early entry, not "not played" (0.70.0)', () => {
  const W = E.learnWatch({ notes, beatMs: bm, t0: 1000, fromBeat: 0 });
  const keys = notes.filter((n) => n.t > 0).map((n) => ({ t: at(n.t, -bm), m: n.m })); // the whole line one beat early
  const pre = [{ t: at(0, -bm), m: 70 }]; // the first note, left out of the run's keys as a count-in key
  const r = W.step(keys, at(0.6), pre);
  assert.equal(r && r.why, 'early');
  assert.equal(r.t, 0);
  assert.ok(Math.abs(r.ms + bm) < 2, 'ms ' + r.ms);
  const W2 = E.learnWatch({ notes, beatMs: bm, t0: 1000, fromBeat: 0 });
  const onTime = notes.map((n) => ({ t: at(n.t, 40), m: n.m }));
  assert.equal(W2.step(onTime, at(7), [{ t: at(0, -bm), m: 70 }]), null, 'a key tried in the count-in then the first note on time: no stop');
});
