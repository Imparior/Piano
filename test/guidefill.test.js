// 0.100.1 (Viktor 2026-12-28 "Я жал 10 мин а оно через 2 закончилось"): fast one-try blocks never end a sitting early.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SHCHEDRYK as SONG } from '../js/songs/shchedryk.js';
import { bars, sliceNotes, steps as songSteps } from '../js/engine/song.js';
import { songHash } from '../js/engine/attempts.js';
import { guideCandidates, guideContext, guideNext, fragments } from '../js/engine/guide.js';
import { blockSteps } from '../js/engine/guiderun.js';

const BS = bars(SONG), ARR = songHash(SONG), MIN = 60000, T0 = Date.UTC(2026, 11, 20, 14, 0);
// stops = { bar (0-based): ms of an extra pause before its first note }
const run = (t, from, to, stops = {}) => {
  const keys = [], late = (b) => Object.entries(stops).reduce((s, [bar, ms]) => s + (b >= BS[bar].t - 1e-6 ? ms : 0), 0);
  for (const s of songSteps(sliceNotes(SONG, from, to, 'B', BS))) s.ids.forEach((m, j) => keys.push([Math.round((s.t - BS[from].t) * 714 + late(s.t)) + 400 + j * 8, m, 60, 250, s.t, 1]));
  return { id: 'x' + t + from, t, song: SONG.id, range: from + '-' + to, hands: 'B', mode: 'notes', tempo: 100, bpm: 84, ms: keys[keys.length - 1][0] + 300, keys, errs: 0, src: 'free', arr: ARR, names: 'hold', hints: [], stage: 'practice' };
};
const log = fragments(SONG, BS).map((p, i) => run(T0 + i * MIN, p.from, p.to)); // every bar went clean once
const next = (log, minutes, done = []) => { const now = T0 + 5 * 24 * 60 * MIN; return guideNext(guideContext(SONG, log, { now, tz: 300, guide: {} }), { minutes, type: 'song', start: now, now, done }); };
const sitting = (secs, minutes) => {
  const start = T0 + 5 * 24 * 60 * MIN, done = [];
  let now = start;
  for (let k = 0; k < 80; k++) {
    const b = guideNext(guideContext(SONG, log, { now, tz: 300, guide: {} }), { minutes, type: 'song', start, now, done });
    if (!b) break;
    assert.ok(blockSteps(b, SONG, BS).length, 'a block has a step');
    now += secs * 1000;
    done.push({ ...b, end: 'done', ok: true, t: now, atMin: Math.round((now - start) / MIN) });
  }
  return { min: (now - start) / MIN, done };
};

test('a 10 minute sitting of quick clean tries goes on until its minutes are over', () => {
  const { min, done } = sitting(30, 10);
  assert.ok(min >= 8, 'ended after ' + min + ' min: ' + done.map((d) => d.kind + d.from).join(' '));
});
test('it never gives the same bars twice as Go on', () => {
  const { done } = sitting(30, 10), work = done.filter((d) => d.kind === 'learn').map((d) => d.from);
  assert.equal(new Set(work).size, work.length);
});

// His own data of 2026-12-24..28: every bar went clean once, whole runs lost half of their time in bars 21-29, the lessons
// asked 12 into 13 every day and never went back to 21-28. Bars that cost time now come first, the start of the piece never.
const whole = (d, stops) => run(T0 + d * 24 * 60 * MIN, 0, BS.length, stops);
test('the minutes left go to the bars where his last runs stood still', () => {
  const l = [...log, ...[1, 2, 3].map((d) => whole(d, { 12: 900, 24: 6000, 26: 3000, 56: 4000 }))];
  const done = [];
  const seen = [];
  for (let k = 0; k < 4; k++) { const b = next(l, 10, done); seen.push(b); done.push({ ...b, end: 'done', ok: true, t: T0 + 5 * 24 * 60 * MIN }); }
  assert.deepEqual(seen.filter((b) => b.kind === 'learn').slice(0, 2).map((b) => b.from), [24, 56], seen.map((b) => b.kind + b.from).join(' '));
  assert.ok(seen.filter((b) => b.review).length <= 1, 'one short review in 10 minutes, the rest is work');
  assert.match(seen.find((b) => b.from === 24 && b.kind === 'learn').why, /last whole run lost about \d+ s here/);
  assert.match(seen.find((b) => b.from === 56 && b.kind === 'learn').why, /cost you about \d+ s here/);
  assert.equal(next(l, 5).from, 24, 'a 5 minute sitting takes the worst bars, not one try of a join');
});
test('of the joins he stops at, the longest pause of now is asked first, not the first one in the piece', () => {
  const again = fragments(SONG, BS).map((p, i) => run(T0 + (24 * 60 + i) * MIN, p.from, p.to));
  const l = [...log, ...again, ...[2, 3, 4].map((d) => whole(d, { 12: 1500, 44: 4500 }))], now = T0 + 5 * 24 * 60 * MIN;
  const list = guideCandidates(guideContext(SONG, l, { now, tz: 300, guide: {} }), { minutes: 10, now, start: now, done: [] }).list.filter((c) => c.kind === 'seam');
  assert.deepEqual(list.sort((a, b) => b.score - a.score).slice(0, 2).map((c) => c.bar), [44, 12]);
});
test('with nothing that costs time the end of the piece comes before its start', () => {
  const l = [...log, whole(3, {})], b = next(l, 10, []);
  assert.ok(b.from >= 60, b.kind + ' ' + b.from);
});
