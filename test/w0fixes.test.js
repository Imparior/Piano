import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';
import { bars, sliceNotes, steps as songSteps } from '../js/engine/song.js';
import { songHash } from '../js/engine/attempts.js';
import { readSong, barStatus } from '../js/engine/mastery.js';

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
const day = (d, i) => T0 + d * 24 * H + i * MIN;
const stat = (log) => barStatus(readSong(log, SONG), 20, 'R');

test('W0: 20 clean tries in one sitting are not Stuck (one sitting is not enough for Consistent, so the bar waits)', () => {
  const log = Array.from({ length: 20 }, (_, i) => run({ hands: 'R', t: at(i) }));
  const s = stat(log);
  assert.equal(s.status, 'learning');
  assert.ok(!s.reasons.includes('stuck'), s.reasons.join());
});

test('W0: 10 clean tries today and 10 clean tomorrow are two sittings: Consistent', () => {
  const log = [...Array.from({ length: 10 }, (_, i) => run({ hands: 'R', t: day(0, i) })), ...Array.from({ length: 10 }, (_, i) => run({ hands: 'R', t: day(1, i) }))];
  const s = stat(log);
  assert.ok(['consistent', 'ready'].includes(s.status), s.status);
  assert.ok(!s.reasons.includes('stuck'));
});

test('W0: 15 tries with trouble and no trend are still Stuck', () => {
  const log = Array.from({ length: 16 }, (_, i) => run({ hands: 'R', ms: 9000, wrongAt: [3, 8], t: at(i) }));
  const s = stat(log);
  assert.ok(s.reasons.includes('stuck'), s.reasons.join());
});

test('W0: Improving and Worse are never shown together', () => {
  // 3 bad tries, 7 clean ones, 3 with trouble again: last 3 vs first 3 would say Improving, last 5 vs the 5 before says Worse
  const w = (k) => Array.from({ length: k }, (_, i) => i + 1);
  const plan = [6, 6, 6, 0, 0, 0, 0, 0, 0, 0, 2, 2, 2];
  const log = plan.map((k, i) => run({ hands: 'R', ms: 9000, wrongAt: w(k), t: at(i) }));
  const s = stat(log);
  assert.ok(s.reasons.includes('worse'), s.reasons.join());
  assert.notEqual(s.status, 'improving');
});
