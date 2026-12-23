// Big check F4 (0.72.0): an honest word per bar. 3 of the last 5 times through a bar with a stop or a wrong key: not
// Consistent or better, broken-off tries and first tries on a new range included; an eye hold counts in its own bars only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeSong, bars } from '../js/engine/song.js';
import { MASTERY, freeIn, readAttempt, songHash } from '../js/engine/attempts.js';
import { readSong, barStatus } from '../js/engine/mastery.js';
import { barFacets } from '../js/engine/facets.js';
import { settledBars } from '../js/engine/settled.js';

const SONG = makeSong({ id: 't', title: 't', bpm: 100, rh: Array(4).fill('C4:1 D4:1 E4:1 F4:1').join(' | ') });
const BS = bars(SONG), DAY = 24 * 3600e3, T0 = Date.UTC(2026, 11, 1, 15), NOTES = [60, 62, 64, 65];

// One Learn try of bars [from, to) at the original tempo. o.bad = beats with a wrong key first, o.stop = the beat he broke off
// before, o.pause = beats with 2.5 s before them, o.eye = [from beat, to beat] the eye was held, o.end, o.stage, o.mode.
function run(t, from, to, o = {}) {
  const keys = [], ms = 600;
  let at = 0, eye0 = 0, eye1 = 0;
  for (let b = from * 4; b < to * 4 && !(o.stop != null && b >= o.stop); b++) {
    if (b > from * 4) at += (o.pause || []).includes(b) ? 2500 : ms;
    if (o.eye && b === o.eye[0]) eye0 = at;
    if (o.eye && b === o.eye[1]) eye1 = at + 50;
    if ((o.bad || []).includes(b)) { keys.push([at, NOTES[b % 4] + 6, 60, 120, b, 0]); at += 150; }
    keys.push([at, NOTES[b % 4], 60, 250, b, 1]);
  }
  const e = { t, id: 'r' + t, song: 't', arr: songHash(SONG), range: from + '-' + to, hands: 'R', mode: o.mode || 'notes', tempo: 100, bpm: 100, ms: at + 300, keys, errs: (o.bad || []).length, src: 'free', stage: o.stage || 'practice', names: 'hold', hints: o.eye ? [[eye0, eye1 - eye0, Math.floor(o.eye[0] / 4), 1, 0, [60], 'R']] : [] };
  if (o.stop != null) Object.assign(e, { ab: 1, bar: Math.floor(o.stop / 4), end: o.end || 'restarted' });
  return e;
}
// 8 clean tries of the whole song over two days: every bar is Ready
const base = () => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => run(T0 + (i < 4 ? 0 : DAY) + i * 60e3, 0, 4));
const later = (i) => T0 + DAY + 3600e3 / 2 + i * 60e3;
const st = (log, bar) => barStatus(readSong(log, SONG), bar, 'R');

test('three of the last five times through a bar broken off with a stop in it: no longer ready, and not settled', () => {
  assert.equal(st(base(), 2).status, 'ready');
  const two = [...base(), run(later(0), 0, 4, { pause: [8], stop: 13 }), run(later(1), 0, 4, { pause: [8], stop: 13 })];
  assert.equal(st(two, 2).status, 'ready', 'two of five: still ready');
  const three = [...two, run(later(2), 0, 4, { bad: [9], stop: 13 })], s = st(three, 2);
  assert.deepEqual([s.status, s.attention, s.reasons.includes('trips'), s.at], ['improving', true, true, null]);
  assert.match(s.why, /^3 of the last 5 times/);
  assert.equal(st(three, 1).status, 'ready', 'the bars before it keep their word');
  assert.ok(settledBars({ ...SONG }, { log: base(), hrev: 'a' }).has(2) && !settledBars({ ...SONG }, { log: three, hrev: 'b' }).has(2));
  // three clean ones later the word is back
  assert.equal(st([...three, ...[3, 4, 5].map((i) => run(later(i), 0, 4))], 2).status, 'ready');
});

test('the bar he broke off in counts only with a mistake: Restart alone is no failed try', () => {
  const clean = [...base(), ...[0, 1, 2, 3, 4].map((i) => run(later(i), 0, 4, { stop: 10 }))];
  assert.equal(st(clean, 2).status, 'ready');
  const bad = [...base(), ...[0, 1, 2].map((i) => run(later(i), 0, 4, { bad: [9], stop: 10 }))];
  assert.equal(st(bad, 2).status, 'improving');
});

test('first tries on a new range (explore) count for the honest word, never for a better one', () => {
  const ex = [...base(), ...[0, 1, 2].map((i) => run(later(i), 1, 4, { bad: [9], stage: 'explore' }))];
  assert.equal(st(ex, 2).status, 'improving');
  assert.equal(st([0, 1, 2, 3, 4].map((i) => run(T0 + i * DAY, 0, 4, { stage: 'explore' })), 2).status, 'new');
});

test('a Perform pass is a good time through the bar; a verified bar with three bad ones is not verified', () => {
  const perf = (t) => ({ t, id: 'p' + t, song: 't', arr: songHash(SONG), range: '0-4', hands: 'R', mode: 'perf', tempo: 100, bpm: 100, ms: 9600, keys: [], errs: 0, rhythm: [], pass: true, src: 'free', stage: 'perform' });
  const v = [...base(), perf(later(0)), perf(later(1))];
  assert.equal(st(v, 2).status, 'verified');
  const bad = [2, 3, 4].map((i) => run(later(i), 0, 4, { bad: [9], stop: 13 }));
  assert.equal(st([...v, ...bad], 2).status, 'improving');
  assert.equal(st([...v, ...bad, perf(later(5)), perf(later(6)), perf(later(7))], 2).status, 'verified');
});

test('an eye hold counts in the bars it was open in, not in the whole run', () => {
  const A = readAttempt(run(T0, 0, 4, { eye: [9, 13] }), { song: SONG });
  assert.deepEqual([0, 1, 2, 3].map((b) => freeIn(A, b)), [true, true, false, false], 'held from bar 3 into bar 4');
  assert.equal(A.free, false);
  const log = [...base(), ...[0, 1, 2, 3, 4].map((i) => run(later(i), 0, 4, { eye: [9, 10] }))];
  assert.equal(st(log, 0).status, 'ready');
  assert.equal(st(log, 2).status, 'learning', 'the bar with the letters open is not clean without them');
  // from memory (Guided): the same, bar by bar
  const mem = [0, 1, 2].map((i) => run(T0 + i * DAY, 0, 4, { mode: 'recall', eye: [9, 10] })), F = barFacets(readSong(mem, SONG), SONG, { barList: BS, log: mem, hands: ['R'] });
  assert.deepEqual([F.bars[0].R.flags.memory, F.bars[2].R.flags.memory], [true, false]);
});

test('rule numbers', () => assert.deepEqual(MASTERY.trips, { of: 5, bad: 3 }));
