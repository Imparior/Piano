// Today sessions run every drill (0.22.0): Harmony chord steps, Build a chord, Changes, Rhythm patterns, Shifts,
// Read notes on the piano; the left-hand pattern picked ahead of the map; units of the block results; Warm-ups by skill.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';
import { SHCHEDRYK } from './shchedryk-v1.js';
import { LESSON_SONGS, WARMUPS, CIRCLE, DRILLS } from '../js/songs/lessonsongs.js';

const SONGS = [SHCHEDRYK, ...LESSON_SONGS, ...WARMUPS, ...CIRCLE, ...DRILLS];
const NOW = Date.UTC(2026, 11, 11, 18), TZ = 300;
const runsOf = (id, data = E.emptyData(), o = {}) => { const s = E.skillOf(id); return E.drillRuns(s, E.drillFor(s, o.list || E.DRILLS_ALL), { data, songs: SONGS, ...o }); };
// the Rhythm patterns drill as before the rhythm course (0.32.0 lists the course first for the rows it trains)
const PAT_DRILLS = E.DRILLS_ALL.filter((k) => k !== 'rcourse');
const practiced = (data, ids) => { data.skills = data.skills || {}; for (const id of ids) data.skills[id] = { s: 'P', i: NOW - 9e8, p: NOW - 9e8, t: NOW - 9e8 }; };

test('every skill the app can drill has runs, as practice and as a cold check', () => {
  for (const s of E.SKILLS) {
    const d = E.drillFor(s, E.DRILLS_ALL);
    if (!d) continue;
    assert.ok(E.drillRuns(s, d, { data: E.emptyData(), songs: SONGS }).length > 0, s.id + ' ' + d.kind);
    assert.ok(E.drillRuns(s, d, { data: E.emptyData(), songs: SONGS, cold: true, n: 2 }).length > 0, s.id + ' cold ' + d.kind);
  }
});

test('more skills are runnable than with the old drills; rhythm tags without a Basics pattern are not', () => {
  const can = (list) => E.SKILLS.filter((s) => E.drillFor(s, list)).length;
  assert.ok(can(E.DRILLS_ALL) > can(E.DRILLS_NOW));
  assert.equal(E.drillFor(E.skillOf('rh.accomp8'), E.DRILLS_ALL), null); // lh-eighths: no pattern yet
  assert.equal(E.drillFor(E.skillOf('rh.eighths'), E.DRILLS_ALL).kind, 'rcourse'); // 0.32.0: the rhythm course first
  assert.equal(E.drillFor(E.skillOf('rh.eighths'), PAT_DRILLS).kind, 'patterns');
  assert.equal(E.drillFor(E.skillOf('rh.fade'), PAT_DRILLS).kind, 'patterns');
  assert.equal(E.drillFor(E.skillOf('rh.dotquarter'), E.DRILLS_ALL).kind, 'patterns'); // not in the course
  assert.equal(E.drillFor(E.skillOf('ha.waltz'), E.DRILLS_ALL).song, 'wu-waltz');
  assert.equal(E.drillFor(E.skillOf('ha.step'), E.DRILLS_ALL).kind, 'intervals'); // Build a chord has no "step"
});

test('Harmony: tones and shape are taught chord steps 1-2, by name is step 3 then mixed step 4', () => {
  const data = E.emptyData();
  assert.deepEqual(runsOf('ha.shape.major:F', data).map((r) => [r.h.step, !!r.teach]), [[1, true], [2, true]]);
  data.harmony = { ch: { F: { now: 2 } } };
  assert.deepEqual(runsOf('ha.shape.major:F', data).map((r) => r.h.step), [2]);
  const [n3] = runsOf('ha.name.major:F', data);
  assert.deepEqual(n3.h, { kind: 'chord', id: 'F', step: 3 });
  data.harmony.ch.F.now = 4;
  assert.equal(runsOf('ha.name.major:F', data)[0].h.step, 4);
  assert.equal(runsOf('ha.name.dom7:G', data)[0].h.id, 'G7');
  // a chord outside the six steps (D major from free Practice) keeps the old chord trainer
  assert.equal(E.drillFor(E.skillOf('ha.name.major:D'), E.DRILLS_ALL).kind, 'chords');
});

test('Harmony: Build a chord steps by what; cold checks use the plain trainer of the same skill', () => {
  assert.deepEqual(runsOf('ha.skip')[0].h, { kind: 'build', id: null, step: 1 });
  assert.equal(runsOf('ha.thirds')[0].h.step, 4);
  assert.equal(runsOf('ha.triad')[0].h.step, 5);
  const cold = runsOf('ha.skip', E.emptyData(), { cold: true, n: 2 });
  assert.ok(cold[0].type === 'round' && !cold[0].h && cold[0].keys.every((k) => k.startsWith('int:')), JSON.stringify(cold));
  const name = runsOf('ha.name.minor:A', E.emptyData(), { cold: true, n: 1 });
  assert.deepEqual(name[0].keys, ['chord:minor:A']);
});

test('Harmony: Changes run a pair or a chain on the beat', () => {
  assert.deepEqual(runsOf('ha.change.C-G')[0], { type: 'beat', bt: 'pair', arg: ['C', 'G'] });
  assert.deepEqual(runsOf('ha.chain.CGAmF')[0], { type: 'beat', bt: 'chain', arg: ['C', 'G', 'Am', 'F'] });
});

test('Rhythm patterns: the first Basics pattern with the tag not passed yet; fade drops the click on a passed one', () => {
  const data = E.emptyData();
  const list = PAT_DRILLS;
  assert.deepEqual(runsOf('rh.quarters', data, { list })[0], { type: 'pattern', pat: 'quarters', drop: false });
  data.pat = { quarters: { bpm: 66, best: 60 } };
  assert.equal(runsOf('rh.quarters', data, { list })[0].pat, 'halves');
  assert.deepEqual(runsOf('rh.fade', data, { list })[0], { type: 'pattern', pat: 'quarters', drop: true });
  assert.equal(runsOf('rh.fade', E.emptyData(), { list })[0].pat, 'quarters'); // nothing passed yet: the first pattern
  assert.equal(runsOf('rh.34', data, { list })[0].pat, 'three');
});

test('Shifts and Read on the piano: the step that logs the skill, phrases of 2 to 4 notes', () => {
  const data = E.emptyData();
  assert.equal(runsOf('kb.shifts', data)[0].step, 0);
  data.shift = { open: 3, steps: {} };
  assert.equal(runsOf('kb.shifts', data)[0].step, 1);
  assert.equal(runsOf('kb.shifts.bass', data)[0].step, 2);
  data.shift.open = 5;
  assert.equal(runsOf('kb.shifts.bass', data)[0].step, 3);
  // 0.31.0: the Staff course comes first for Reading; Read on the piano stays the drill of an app without it
  assert.deepEqual(runsOf('rd.phrases', E.emptyData())[0], { type: 'sread', unit: 'ln' });
  assert.deepEqual(runsOf('rd.phrases', E.emptyData(), { cold: true, n: 2 })[0], { type: 'sread', unit: 'ln', check: true, n: 2 });
  const rp = (id, data = E.emptyData(), o = {}) => { const s = E.skillOf(id); return E.drillRuns(s, E.drillFor(s, E.DRILLS_ALL.filter((k) => k !== 'sread')), { data, songs: SONGS, ...o }); };
  assert.deepEqual(rp('rd.phrases', E.emptyData())[0], { type: 'readp', step: 1 });
  assert.equal(rp('rd.phrases', { ...E.emptyData(), readp: { open: 4, steps: {} } })[0].step, 2);
  assert.deepEqual(rp('rd.phrases', E.emptyData(), { cold: true, n: 2 })[0], { type: 'readp', step: 1, n: 2, check: true });
});

test('a pattern picked ahead of the map puts a 2-minute drill of what it needs right before the piece', () => {
  const data = E.emptyData();
  practiced(data, E.SKILLS.filter((s) => s.id !== 'ha.waltz' && s.id !== 'co.poly').map((s) => s.id));
  const ahead = { ode: { pat: 'waltz', need: ['ha.waltz'], t: NOW } };
  const mk = (o = {}) => E.buildSession({ data, prog: E.emptyProgress(), songs: SONGS, song: 'ode', minutes: 20, now: NOW, tzMin: TZ, drills: E.DRILLS_ALL, ...o });
  const before = (ses) => ses.parts[ses.parts.findIndex((p) => p.part === 'piece') - 1];
  // a technique block already drills it: it moves right before the piece and says why
  let ses = mk({ ahead });
  assert.equal(before(ses).skill, 'ha.waltz');
  assert.equal(before(ses).src, 'ahead');
  assert.match(before(ses).why, /left-hand pattern for Ode to Joy/);
  // drilled in a session earlier today, so no technique block takes it: the 2-minute drill is added
  const history = [{ t: NOW - 3600e3, course: 2, n: 0, blocks: [{ id: 'tech', track: 'ha', skill: 'ha.waltz', ms: 240000 }] }];
  const base = mk({ history });
  ses = mk({ history, ahead });
  const prep = before(ses);
  assert.equal(prep.src, 'ahead');
  assert.equal(prep.min, E.AHEAD_MIN);
  assert.equal(prep.skill, 'ha.waltz');
  assert.equal(prep.drill.song, 'wu-waltz');
  assert.equal(ses.parts.reduce((a, p) => a + p.min, 0), 20);
  assert.equal(ses.parts.find((p) => p.part === 'piece').min, base.parts.find((p) => p.part === 'piece').min - E.AHEAD_MIN);
  // once it is Practiced there is nothing to drill first; another piece gets no drill for Ode's pattern
  practiced(data, ['ha.waltz', 'co.poly']);
  assert.ok(!mk({ ahead }).parts.some((p) => p.src === 'ahead'));
  const other = E.buildSession({ data: E.emptyData(), prog: E.emptyProgress(), songs: SONGS, song: 'shchedryk', minutes: 20, now: NOW, tzMin: TZ, drills: E.DRILLS_ALL, ahead });
  assert.ok(!other.parts.some((p) => p.src === 'ahead'));
});

test('block results keep their unit in the record, the summary and the history rows', () => {
  const ses = { t: NOW, min: 10, parts: [{ part: 'tech', min: 4, track: 'rh', skill: 'rh.quarters', title: 'Quarter and half notes', why: 'x' }, { part: 'tech', min: 4, track: 'ha', skill: 'ha.change.C-G', title: 'Chord change C ↔ G', why: 'y' }] };
  const rec = E.sessionRecord(ses, [{ ms: 200000, n: 3, ok: 1, u: 'pass' }, { ms: 200000, n: 8, ok: 7, u: 'beat' }], NOW);
  assert.equal(rec.blocks[0].u, 'pass');
  const rows = E.recordRows(rec, SONGS);
  assert.equal(rows[0].res, '1 of 3 runs passed');
  assert.equal(rows[1].res, '7 of 8 changes on the beat');
  const sum = E.sessionSummary(ses, [{ ms: 1, n: 3, ok: 1, u: 'pass' }, { ms: 1, n: 8, ok: 7, u: 'beat' }], { songs: SONGS });
  assert.match(sum.good, /7 of 8 changes on the beat/);
  assert.match(sum.bad, /1 of 3 runs passed/);
  assert.equal(E.unitText(undefined, 2), 'first try');
});

test('Warm-ups by skill: groups as in the mockup (+ Scales, 0.24.1), every warm-up listed once, the skill that offers it', () => {
  const circle = { ...CIRCLE[0], circle: 0, chords: ['Am', 'Dm', 'G', 'C'] };
  const list = [...WARMUPS.slice(0, 4), circle, ...WARMUPS.slice(4)];
  const g = E.warmupGroups(list);
  assert.deepEqual(g.map((x) => x.title), ['For your current skills', 'Scales', 'Left-hand patterns', 'Free Practice only']);
  assert.deepEqual(g[1].rows.map((r) => r.w.id + ' ' + r.tag), ['wu-scale Step 2', 'wu-scale-G Step 3', 'wu-scale-Am Step 3', 'wu-scale-F Step 3']);
  assert.equal(g.reduce((a, x) => a + x.rows.length, 0), list.length);
  const row = (id) => g.flatMap((x) => x.rows).find((r) => r.w.id === id);
  assert.deepEqual(row('wu-waltz'), { w: row('wu-waltz').w, tag: 'Step 4', line: 'Offered with Waltz pattern' });
  assert.equal(row('wu-walk').tag, 'Step 1');
  assert.equal(row('wu-hanon').line, 'Never offered in a session');
  assert.equal(g[2].rows.find((r) => r.w === circle).tag, 'Step 4');
});
