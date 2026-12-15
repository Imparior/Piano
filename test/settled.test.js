// 0.49.4: a bar the song screen calls Ready is settled for the lesson plan (Viktor 2026-12-14, bars 1-8 again and again).
import test from 'node:test';
import assert from 'node:assert/strict';
import { SHCHEDRYK as SONG } from '../js/songs/shchedryk.js';
import { bars, sliceNotes, steps as songSteps } from '../js/engine/song.js';
import { songHash } from '../js/engine/attempts.js';
import { readSong, songStatus } from '../js/engine/mastery.js';
import { emptyProgress } from '../js/engine/songprogress.js';
import { pieceLesson } from '../js/engine/ladder.js';
import { settleProg, settledBars } from '../js/engine/settled.js';

const BS = bars(SONG), T0 = Date.UTC(2026, 11, 13, 20, 0), H = 3600000;
// One finished Learn run of bars 1-8, both hands, played at the score's own pace (tempo 100 %), no mistakes.
function learnRun(t) {
  const st = songSteps(sliceNotes(SONG, 0, 8, 'B', BS)), keys = [];
  const beatMs = 60000 / 84;
  for (const s of st) s.ids.forEach((m, j) => keys.push([Math.round(s.t * beatMs) + 400 + j * 8, m, 60, 250, s.t, 1]));
  const ms = keys[keys.length - 1][0] + 300;
  return { t, song: 'shchedryk', range: '0-8', hands: 'B', mode: 'notes', hide: false, metro: false, loop: false, tempo: 100, bpm: 84, ms, keys, errs: 0, src: 'free', arr: songHash(SONG), stage: 'practice' };
}
const readyLog = () => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => learnRun(T0 + (i < 4 ? i * 2 : 40 + i * 2) * 60000 + (i < 4 ? 0 : 5 * H)));
const progOf = (log) => ({ ...emptyProgress(), log });

test('bars 1-8 played clean in Learn on two days are Ready on the song screen', () => {
  const list = readSong(readyLog(), SONG);
  const ss = songStatus(list, SONG);
  assert.ok(['ready', 'consistent'].includes(ss.bars[0].B.status), ss.bars[0].B.status);
});

test('a Ready bar is settled: the lesson does not ask for bars 1-8 again', () => {
  const prog = progOf(readyLog()), o = { now: T0 + 30 * H, tzMin: -300 };
  assert.deepEqual([...settledBars(SONG, prog)], [0, 1, 2, 3, 4, 5, 6, 7]);
  const before = pieceLesson(SONG, prog, o);
  assert.deepEqual(before.focus, { from: 0, to: 2 }, 'without the overlay: bars 1-2 from memory (the bug)');
  const after = pieceLesson(SONG, settleProg(SONG, prog), o);
  assert.deepEqual(after.focus, { from: 8, to: 10 }, 'with it: the next bars, joined to 7-8');
  assert.ok(after.steps.every((s) => s.id === 'start' || s.from >= 6), 'a short look back at bars 7-8, one run from the start at the end');
});

test('settleProg leaves the stored progress alone and does nothing without a Ready bar', () => {
  const prog = progOf(readyLog().slice(0, 2)), snap = JSON.stringify(prog);
  assert.equal(settleProg(SONG, prog), prog);
  const full = progOf(readyLog()), snap2 = JSON.stringify(full);
  settleProg(SONG, full);
  assert.equal(JSON.stringify(full), snap2);
  assert.equal(JSON.stringify(prog), snap);
});
