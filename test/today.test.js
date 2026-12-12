// Today screen helpers (js/engine/today.js): runs per session part, plan rows, piece card, skill map, history.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';
import { SHCHEDRYK } from './shchedryk-v1.js';
import { LESSON_SONGS, WARMUPS, CIRCLE, DRILLS } from '../js/songs/lessonsongs.js';

const SONGS = [SHCHEDRYK, ...LESSON_SONGS, ...WARMUPS, ...CIRCLE, ...DRILLS];
const DAY = 864e5, NOW = Date.UTC(2026, 11, 11, 18), TZ = 300;
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const noRepeat = (keys) => keys.every((k, i) => !i || E.baseKey(k) !== E.baseKey(keys[i - 1]));

test('a one-item skill alternates with known items: never the same task twice in a row, three different items', () => {
  const s = E.skillOf('kb.black.3');
  const [r] = E.drillRuns(s, E.drillFor(s), { data: E.emptyData(), songs: SONGS, rnd });
  assert.equal(r.type, 'round');
  assert.ok(r.keys.length >= 6 && noRepeat(r.keys), r.keys.join());
  assert.equal(r.keys.filter((k) => k === 'note:3').length, Math.ceil(r.keys.length / 2));
  assert.ok(new Set(r.keys).size >= 3);
});

test('chord by name is mixed with two others; tones and shape is a taught round', () => {
  const name = E.skillOf('ha.name.minor:A');
  const [r] = E.drillRuns(name, E.drillFor(name), { data: E.emptyData(), songs: SONGS, rnd });
  assert.ok(r.keys.includes('chord:minor:A') && new Set(r.keys).size >= 3 && !r.teach && noRepeat(r.keys), r.keys.join());
  const shape = E.skillOf('ha.shape.minor:A');
  const [t] = E.drillRuns(shape, E.drillFor(shape), { data: E.emptyData(), songs: SONGS, rnd });
  assert.ok(t.teach && t.keys.every((k) => k === 'chord:minor:A'));
});

test('song drills: rhythm skills run in Rhythm with the click, warm-ups with their hands, checks stop after one run', () => {
  const rh = E.skillOf('rh.pulse');
  const [r] = E.drillRuns(rh, E.drillFor(rh), { songs: SONGS });
  assert.equal(r.type, 'song'); assert.equal(r.mode, 'rhythm'); assert.equal(r.metro, true);
  const co = E.skillOf('co.turns');
  const [c] = E.drillRuns(co, E.drillFor(co), { songs: SONGS, cold: true });
  assert.equal(c.hands, 'B'); assert.equal(c.max, 1);
});

test('cold part: task checks merge into one round of at least three different items, others follow', () => {
  const part = { part: 'cold', min: 2, items: [
    { skill: 'kb.black.3', drill: E.drillFor(E.skillOf('kb.black.3')), n: 2 },
    { skill: 'co.turns', drill: E.drillFor(E.skillOf('co.turns')), n: 1 },
  ] };
  const runs = E.partRuns(part, { data: E.emptyData(), songs: SONGS, rnd });
  assert.equal(runs[0].type, 'round');
  assert.ok(runs[0].check && new Set(runs[0].keys.map(E.baseKey)).size >= 3 && runs[0].keys.includes('note:3'), runs[0].keys.join());
  assert.equal(runs[1].type, 'song');
});

test('piece and free parts become song runs in the song screen modes; free is one run', () => {
  const [p] = E.partRuns({ part: 'piece', song: 'shchedryk', mode: 'c', from: 0, to: 4, hands: 'B' });
  assert.deepEqual([p.mode, p.from, p.to, p.hands, p.max], ['recall', 0, 4, 'B', undefined]);
  const [f] = E.partRuns({ part: 'free', song: 'shchedryk', mode: 'n', hide: true, from: 0, to: 8, hands: 'B' });
  assert.deepEqual([f.mode, f.hide, f.max], ['notes', true, 1]);
});

test('every part of generated sessions has runs, rows add up to the length and carry a why-line', () => {
  for (const minutes of E.SESSION_LENGTHS) {
    const data = E.emptyData();
    const ses = E.buildSession({ data, prog: E.emptyProgress(), songs: SONGS, minutes, now: NOW, tzMin: TZ });
    const rows = E.planRows(ses, { songs: SONGS, data });
    assert.equal(rows.reduce((a, r) => a + r.min, 0), minutes);
    for (const [i, p] of ses.parts.entries()) {
      assert.ok(E.partRuns(p, { data, songs: SONGS, rnd }).length > 0, p.part + ' ' + (p.skill || p.song));
      assert.ok(rows[i].title && rows[i].text && rows[i].why, JSON.stringify(rows[i]));
    }
  }
});

test('day kind: first day, normal, second session today, back after a break', () => {
  const d = E.emptyData();
  assert.equal(E.dayKind({ data: d, now: NOW, tzMin: TZ }).kind, 'first');
  d.log.push({ t: NOW - DAY, key: 'note:0', first: 1 });
  assert.equal(E.dayKind({ data: d, now: NOW, tzMin: TZ }).kind, 'normal');
  d.lessons.push({ t: NOW - 3600000, course: 2, n: 0, blocks: [{ id: 'tech', skill: 'kb.white', ms: 240000, n: 10, ok: 9 }] });
  const k = E.dayKind({ data: d, now: NOW, tzMin: TZ });
  assert.equal(k.kind, 'second'); assert.match(k.note, /All white keys by name/);
  const old = E.emptyData();
  old.log.push({ t: NOW - 10 * DAY, key: 'note:0', first: 1 });
  const b = E.dayKind({ data: old, now: NOW, tzMin: TZ });
  assert.equal(b.kind, 'brk'); assert.equal(b.gap, 10);
});

test('piece card: bar marks and the bars line', () => {
  const prog = E.emptyProgress(), bars = E.bars(SHCHEDRYK);
  for (let k = 0; k < 2; k++) E.recordRun(prog, 'shchedryk', '0-4', { hands: 'B', mode: 'notes', errs: 0, keys: [], tempo: 60 }, NOW - DAY + k, bars);
  const marks = E.barMarks(SHCHEDRYK, prog);
  assert.deepEqual(marks.slice(0, 5), ['l', 'l', 'l', 'l', '']);
  assert.equal(E.barLine(marks), 'Bars 1–4 with the timeline · 5–24 not started');
  assert.equal(E.barLine(['m', 'm', 'l', '']), 'Bars 1–2 from memory · 3 with the timeline · 4 not started');
});

test('skill map: six tracks, near steps by default, waits names what is missing, the ladder of a Practiced skill', () => {
  const d = E.emptyData();
  d.skills = { 'kb.landmarks': { s: 'P', i: NOW - 3 * DAY, p: NOW - 3 * DAY, ok: 0, c: NOW - 3 * DAY, d: E.dayOf(NOW - 3 * DAY, TZ) } };
  const map = E.skillMap(d, { songs: SONGS, now: NOW, tzMin: TZ });
  assert.equal(map.length, 6);
  const all = E.skillMap(d, { songs: SONGS, now: NOW, tzMin: TZ, all: true });
  assert.ok(all.flatMap((t) => t.steps).length > map.flatMap((t) => t.steps).length);
  const kb = map.find((t) => t.id === 'kb').steps.flatMap((s) => s.skills);
  assert.equal(kb.find((s) => s.id === 'kb.landmarks').code, 'p');
  assert.equal(kb.find((s) => s.id === 'kb.landmarks').x, 'Check due today');
  assert.equal(kb.find((s) => s.id === 'kb.c4g4').code, 'n'); // keyboard course 0.30.0: C4-G4 comes next, all white keys wait for C5
  assert.equal(kb.find((s) => s.id === 'kb.white').code, 'w');
  assert.match(kb.find((s) => s.id === 'kb.exact').x, /^Needs: All white keys by name/);
  const lad = E.skillLadder(d, E.skillOf('kb.landmarks'), { now: NOW, tzMin: TZ });
  assert.deepEqual(lad.map((l) => l.c), ['done', 'done', 'now']);
  assert.match(lad[2].m, /check due today/);
  assert.ok(E.opensOf(E.skillOf('kb.landmarks')).some((s) => s.id === 'kb.white'));
});

test('history: newest first, old lessons marked, sessions with their first line; summary rows and moved skills', () => {
  const hist = [
    { t: NOW - 2 * DAY, n: 2, course: 1, passed: false, done: true, ms: 600000, blocks: [] },
    { t: NOW - 3600000, n: 0, course: 2, min: 20, ms: 1200000, sum: { good: 'Am: 5 of 5 first try', bad: 'Nothing fell behind today', next: 'Next time: x' }, blocks: [] },
  ];
  const days = E.historyDays(hist, { now: NOW, tzMin: TZ });
  assert.match(days[0].day, /^Today · /);
  assert.equal(days[0].rows[0].t, '20 min session');
  assert.match(days[0].rows[0].m, /Am: 5 of 5 first try$/);
  assert.ok(days[1].rows[0].old && /^Lesson 2/.test(days[1].rows[0].t) && /not passed/.test(days[1].rows[0].m));
  const rec = { reached: 2, titles: ['First tries', 'E♭', 'Shchedryk'], moved: [{ id: 'kb.black.3', text: 'Practiced' }], blocks: [
    { id: 'cold', min: 2, n: 3, ok: 3, ms: 60000 }, { id: 'tech', track: 'kb', skill: 'kb.black.3', min: 4, n: 5, ok: 5, ms: 90000, closed: 'early' }, { id: 'piece', song: 'shchedryk', min: 8, n: 0, ok: 0, ms: 0 }] };
  const rows = E.recordRows(rec, SONGS);
  assert.deepEqual(rows.map((r) => r.res), ['3 of 3 first try', '5 of 5 first try · closed early', 'not reached']);
  assert.equal(rows[1].sub, 'Keyboard · 4 min');
  assert.deepEqual(E.movedOf(rec), [{ title: 'E♭', track: 'Keyboard', text: 'Practiced' }]);
  assert.deepEqual(E.movedLines([{ id: 'kb.white', cold: true }, { id: 'kb.black.3', from: 'I', to: 'P' }]).map((x) => x.text), ['Cold check passed', 'Practiced']);
});

// Viktor 2026-12-11: a 4-min B♭ block served B♭, C, B♭, D, B♭, C ... for minutes (the same two fillers every series).
test('one-item series: every known item takes part, the fillers change from series to series', () => {
  const s = E.skillOf('kb.black.10'), data = E.emptyData();
  for (const p of [0, 2, 4, 5, 7, 9, 11]) data.items['note:' + p] = { n: 10, first: 10, ind: { n: 10, first: 10, last: 0 } };
  const series = [1, 2, 3, 4].map((t) => {
    const keys = E.drillRuns(s, E.drillFor(s), { data, songs: SONGS, rnd })[0].keys;
    for (const k of keys) data.items[k] && (data.items[k].last = t); // answered: practiced just now
    return keys;
  });
  for (const keys of series) {
    assert.ok(noRepeat(keys), keys.join());
    assert.equal(keys.filter((k) => k === 'note:10').length, keys.length / 2, keys.join());
    const fill = keys.filter((k) => k !== 'note:10');
    assert.equal(new Set(fill).size, fill.length, 'no filler twice in one series: ' + keys.join());
  }
  const used = new Set(series.flat().filter((k) => k !== 'note:10'));
  assert.ok(used.size >= 6, 'fillers over four series: ' + [...used].join());
  assert.ok(series.some((k, i) => i && k.join() !== series[i - 1].join()), 'series differ');
});

test('chord series: the mates are drawn from all known chords, not always the first two', () => {
  const s = E.skillOf('ha.name.minor:A'), data = E.emptyData();
  for (const k of ['major:C', 'major:F', 'major:G']) data.items['chord:' + k] = { n: 5, first: 5, ind: { n: 5, first: 5, last: 0 } };
  const used = new Set();
  for (let i = 0; i < 8; i++) for (const k of E.drillRuns(s, E.drillFor(s), { data, songs: SONGS, rnd })[0].keys) used.add(k);
  assert.equal(used.size, 4, [...used].join());
});
