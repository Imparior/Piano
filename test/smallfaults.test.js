// Big check F7: the small screen faults that live in the engine (history outside lessons, the Home card of a practice day).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';

const H = 3600000, D = 86400000, t0 = Date.parse('2026-12-20T15:00:00Z');
const songs = [{ id: 'shchedryk', title: 'Shchedryk (Carol of the Bells)' }];
const lesson = { course: 2, t: t0 - D, ms: 600000, end: t0 - D + 600000, min: 10, sum: { good: 'x', bad: '', next: '' } };
const log = [
  { t: t0 - D + 60000, song: 'shchedryk', range: '0-4' }, // inside the lesson: its row is already there
  { t: t0, song: 'shchedryk', range: '0-12' },
  { t: t0 + 60000, song: 'shchedryk~alberti', range: '4-16' },
];
const guide = { shchedryk: { days: { 1: { blocks: [
  { kind: 'cold', from: 4, to: 8, t: t0 + 120000, ok: true },
  { kind: 'learn', from: 12, to: 16, t: t0 + 180000, ok: false },
  { kind: 'break', from: 0, to: 4, t: t0 + 200000, ok: true },
] } } } };
const sessions = [{ a: t0 - D, b: t0 - D + 600000, ms: 600000 }, { a: t0, b: t0 + H, ms: 1500000 }];

test('practice outside lessons: Start Learning and Songs make a day of History, what a lesson did does not', () => {
  const days = E.practiceOutside({ lessons: [lesson], sessions, guide, log }, { songs, tzMin: 0 });
  assert.equal(days.length, 1);
  const p = days[0];
  assert.equal(p.runs, 2);
  assert.equal(p.blocks, 2);
  assert.equal(p.ms, 1500000);
  assert.equal(p.songs, 'Shchedryk, bars 1–16');
  assert.deepEqual(p.clean, ['First try of bars 5–8']);
  assert.deepEqual(p.bad, ['Bars 13–16: keep going']);
  const H2 = E.historyDays([lesson], { now: t0 + H, tzMin: 0, practice: days });
  assert.deepEqual(H2.map((d) => d.day), ['Today · Dec 20', 'Yesterday · Dec 19']);
  assert.equal(H2[0].rows[0].plain, true);
  assert.equal(H2[0].rows[0].m, '25 min · 2 Start Learning steps · 2 tries');
  assert.equal(H2[1].rows.length, 1, 'the lesson day keeps only the lesson');
  const s = E.practiceSum(p);
  assert.equal(s.min, 25);
  assert.deepEqual(s.lines.map((l) => l[0]), ['Played', 'Done', 'Clean', 'Not yet']);
});

test('drills with no song run still make a day', () => {
  const days = E.practiceOutside({ lessons: [], sessions: [{ a: t0, b: t0 + H, ms: 300000 }] }, { songs, tzMin: 0 });
  assert.equal(days.length, 1);
  assert.equal(E.historyDays([], { now: t0, tzMin: 0, practice: days })[0].rows[0].t, 'Drills and free play');
});
