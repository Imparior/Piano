// Keyboard course (0.32.0): picker never loops, levels fade and come back, a new user goes through every step, an
// uneven user is not taught what he knows, hinted or shown tries never make a skill Practiced.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';

const seeded = (s) => () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
const T0 = Date.UTC(2026, 11, 12, 15);
const midiFor = (key, rnd) => {
  if (key.startsWith('pitch:')) return +key.slice(6);
  const o = 12 * Math.floor(rnd() * 3);
  if (key === 'kgrp:2') return 49 + o + (rnd() < 0.5 ? 0 : 2);
  if (key === 'kgrp:3') return 54 + o + 2 * Math.floor(rnd() * 3);
  return 48 + 12 * Math.floor(rnd() * 3) + +key.slice(5);
};
// One round. learner(task) -> 'ok' | 'miss' | 'show'. Logs like the app does (kcEntry + recordAnswer).
function round(data, step, learner, { rnd = Math.random, t = T0, focus = null, check = false } = {}) {
  const R = E.kcRound(data, step, { focus, check });
  const rd = t, asked = [];
  for (let i = 0; i < R.total; i++) {
    const T = E.kcNext(data, R, rnd);
    if (!T) break;
    const same = R.hist[R.hist.length - 1] === T.key;
    R.hist.push(T.key); R.n++;
    asked.push(T);
    const how = learner(T);
    let m = midiFor(T.key, rnd);
    if (T.lv === 3 && T.oct !== null && T.oct !== undefined && !T.key.startsWith('pitch:')) { // another octave than last time
      while (E.octaveOf(m) === T.oct) m = midiFor(T.key, rnd);
    }
    assert.equal(E.kcJudge(T.key, m, { lv: T.lv, oct: T.oct }), 'ok', T.key + ' ' + m);
    const hint = how === 'show', errs = how === 'miss' ? 1 : 0, first = !errs && !hint;
    const dep = E.kcDep({ lv: check ? 4 : T.lv, hint, same });
    const now = t + i * 5000;
    E.kcAnswer(data, T.key, { first, hint, m, now });
    if (!T.key.startsWith('kgrp:')) E.recordAnswer(data.items, T.key, { ms: 1500, errs, hints: hint ? 1 : 0, dep: dep.length ? dep : null }, now);
    E.logAttempt(data, E.kcEntry({ key: T.key, lv: T.lv, spell: T.spell, rd, ms: 1500, errs, hint, wrong: errs ? [m + 1] : [], dep, m, now }));
  }
  return { R, asked };
}
const perfect = () => 'ok';

test('picker: never three in a row, no back-to-back when another can come, no A B A B with three to pick from', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const rnd = seeded(seed), data = E.emptyData();
    const learner = () => (rnd() < 0.25 ? 'miss' : 'ok');
    for (let step = 0; step < E.KC_STEPS.length; step++) {
      for (let k = 0; k < 6; k++) {
        const { asked } = round(data, Math.min(E.kcOpen(data), E.KC_STEPS.length - 1), learner, { rnd, t: T0 + (step * 10 + k) * 600000 }); // the path the app takes
        const keys = asked.map((x) => x.key);
        for (let i = 2; i < keys.length; i++) assert.ok(!(keys[i] === keys[i - 1] && keys[i] === keys[i - 2]), 'three in a row: ' + keys.join(' '));
        const distinct = new Set(keys).size;
        if (distinct >= 2) for (let i = 1; i < keys.length; i++) if (keys[i] === keys[i - 1]) {
          // only while the item is the single one that can come (the very first key of a beginner's step)
          assert.ok(asked[i].lv <= 2, 'back-to-back at level ' + asked[i].lv + ': ' + keys.join(' '));
        }
        if (distinct >= 3) for (let i = 3; i < keys.length; i++) { const w = keys.slice(i - 3, i + 1); assert.ok(!(w[0] === w[2] && w[1] === w[3] && w[0] !== w[1] && asked[i].lv >= 4), 'A B A B: ' + keys.join(' ')); }
      }
    }
  }
});

test('levels: two right first tries move up, a miss brings one level of help back, Show keeps the level', () => {
  const data = E.emptyData();
  const k = 'pitch:62';
  assert.deepEqual(E.kcAnswer(data, k, { first: true, m: 62, now: 1 }), { from: 1, to: 1 });
  assert.deepEqual(E.kcAnswer(data, k, { first: true, m: 62, now: 2 }), { from: 1, to: 2 });
  E.kcAnswer(data, k, { first: true, m: 62, now: 3 });
  assert.equal(E.kcAnswer(data, k, { first: true, m: 62, now: 4 }).to, 3);
  assert.equal(E.kcAnswer(data, k, { first: false, hint: true, m: 62, now: 5 }).to, 3, 'Show: no step back, no step up');
  assert.equal(E.kcAnswer(data, k, { first: false, m: 62, now: 6 }).to, 2, 'a miss: one level of help back');
  assert.deepEqual(E.kcDep({ lv: 1 }), ['teach']);
  assert.deepEqual(E.kcDep({ lv: 3, hint: true }), ['hint']);
  assert.deepEqual(E.kcDep({ lv: 4 }), []);
});

test('judge and texts: groups accept any black key of the group, level 3 asks another octave, wrong key says where', () => {
  assert.equal(E.kcJudge('kgrp:2', 49), 'ok');
  assert.equal(E.kcJudge('kgrp:2', 54), 'bad');
  assert.equal(E.kcJudge('kgrp:3', 82), 'ok');
  assert.equal(E.kcJudge('note:2', 62, { lv: 3, oct: 4 }), 'place');
  assert.equal(E.kcJudge('note:2', 50, { lv: 3, oct: 4 }), 'ok');
  assert.equal(E.kcJudge('pitch:64', 76), 'bad');
  assert.match(E.kcWrongText('pitch:64', 76), /right note, one octave too high/);
  assert.match(E.kcWrongText('pitch:62', 64), /You played E4\. D4 is one white key down/);
  assert.match(E.kcWrongText('pitch:61', 64), /3 keys down/);
  assert.equal(E.kcName('note:10', 'b'), 'B♭');
  assert.equal(E.kcName('note:10'), 'A♯ / B♭');
  assert.match(E.kcExplain('pitch:60'), /middle C/);
  for (const s of E.KC_STEPS) for (const k of s.items) assert.ok(E.kcExplain(k).length > 20, k);
});

test('a new user goes through every step in order, every key shown first, no dead end', () => {
  const data = E.emptyData(), rnd = seeded(7);
  let t = T0, rounds = 0;
  const firstLv = {};
  while (E.kcOpen(data) < E.KC_STEPS.length) {
    const step = E.kcOpen(data);
    const { asked } = round(data, step, perfect, { rnd, t });
    for (const x of asked) if (!(x.key in firstLv)) firstLv[x.key] = x;
    t += 15 * 60000;
    assert.ok(++rounds < 80, 'stuck at step ' + step);
  }
  for (const s of E.KC_STEPS) for (const k of s.items) {
    assert.ok(firstLv[k], k + ' never asked');
    assert.equal(firstLv[k].lv, 1, k + ' first seen without the key lit');
    assert.ok(firstLv[k].intro, k + ' not introduced');
    assert.equal(E.kcLevel(data, k), 4);
  }
  // the map: course skills are Practiced only from independent tries over two rounds or more; a step learned in one
  // round gets its second in a later session (the generator keeps the skill until it is Practiced)
  E.syncSkills(data, { now: t, tzMin: 0 });
  for (let i = 0; i < E.KC_STEPS.length; i++) if (!E.isPracticed(data, E.KC_STEPS[i].skill)) { round(data, i, perfect, { rnd, t }); t += 15 * 60000; }
  E.syncSkills(data, { now: t, tzMin: 0 });
  for (const id of ['kb.grp', 'kb.c4g4', 'kb.c5', 'kb.black']) assert.ok(E.isPracticed(data, id), id);
});

test('shown keys and tries after Show never make a skill Practiced', () => {
  const data = E.emptyData(), rnd = seeded(3);
  for (let k = 0; k < 12; k++) round(data, 2, () => 'show', { rnd, t: T0 + k * 900000 });
  E.syncSkills(data, { now: T0 + 20 * 900000, tzMin: 0 });
  assert.ok(!E.isPracticed(data, 'kb.c4g4'));
  assert.ok(E.KC_STEPS[2].items.every((k) => E.kcLevel(data, k) <= 1), 'Show keeps the help where it is');
  // and one round of first tries is not enough: the series needs two rounds
  const d2 = E.emptyData();
  for (const k of E.KC_STEPS[2].items) d2.kc = { it: { ...((d2.kc || {}).it || {}), [k]: { lv: 4, run: 0, n: 4, ok: 4, t: 0 } }, v: 1 };
  round(d2, 2, perfect, { rnd, t: T0 });
  E.syncSkills(d2, { now: T0 + 3600000, tzMin: 0 });
  assert.ok(!E.isPracticed(d2, 'kb.c4g4'), 'one round only');
  round(d2, 2, perfect, { rnd, t: T0 + 7200000 });
  E.syncSkills(d2, { now: T0 + 9000000, tzMin: 0 });
  assert.ok(E.isPracticed(d2, 'kb.c4g4'), 'two rounds of first tries');
});

test('uneven user: what the stats show is skipped, the black keys and octaves 3 and 5 are taught', () => {
  const data = E.emptyData();
  const good = (k, n = 8) => { data.items[k] = { n, first: n, err: 0, hints: 0, streak: n, avg: 1500, last: T0 - 86400000, box: 3, conf: {}, ind: { n, first: n, last: T0 - 86400000 } }; };
  for (const pc of [0, 2, 4, 5, 7, 9, 11]) good('note:' + pc);
  for (const m of [60, 62, 64, 65, 67, 69, 71, 72]) good('pitch:' + m);
  good('note:10', 1); // B♭ once
  data.skills = { 'kb.white': { s: 'P', i: T0 - 3 * 86400000, p: T0 - 2 * 86400000, ok: 0, c: T0 - 2 * 86400000, d: 0 }, 'kb.landmarks': { s: 'P', i: T0 - 3 * 86400000, p: T0 - 3 * 86400000, ok: 0, c: 0, d: 0 } };
  const ch = E.kcPlace(data, { now: T0, tzMin: 0 });
  assert.ok(ch.length > 10);
  for (let i = 0; i <= 4; i++) assert.ok(E.kcStepDone(data, i), 'step ' + (i + 1));
  assert.equal(E.kcOpen(data), 5, 'octaves 3 and 5 next');
  assert.equal(E.kcLevel(data, 'note:10'), 2, 'B♭ seen right once: no light, name only');
  assert.equal(E.kcLevel(data, 'note:6'), 0, 'F♯ new');
  assert.equal(data.skills['kb.grp'].s, 'P', 'groups placed on the map by C and F');
  assert.equal(data.skills['kb.grp'].by, 'place');
  // placement only raises
  data.kc.it['pitch:48'] = { lv: 3, run: 1, n: 5, ok: 4, t: T0 };
  E.kcPlace(data, { now: T0, tzMin: 0 });
  assert.equal(E.kcLevel(data, 'pitch:48'), 3);
  // the next round starts at the first octave-3 key not learned, mixed with the known octave-4 keys
  const { asked } = round(data, 5, perfect, { rnd: seeded(5), t: T0 });
  assert.ok(asked.some((x) => x.key === 'pitch:48'));
  assert.ok(asked.some((x) => [60, 62, 64, 65, 67, 69, 71, 72].map((m) => 'pitch:' + m).includes(x.key)), 'known keys mixed in');
});

test('sessions: a new user gets the course in a Keyboard block; the cold check of the groups is a course check', () => {
  const s = E.buildSession({ data: E.emptyData(), songs: [], minutes: 30, now: T0, drills: E.DRILLS_ALL });
  const kb = s.parts.find((p) => p.part === 'tech' && p.track === 'kb');
  assert.ok(kb, JSON.stringify(s.parts.map((p) => p.skill)));
  assert.equal(kb.skill, 'kb.grp');
  assert.equal(kb.drill.kind, 'keys');
  const [run] = E.drillRuns(E.skillOf('kb.grp'), kb.drill, { data: E.emptyData() });
  assert.deepEqual(run, { type: 'keys', step: 0 });
  const [cold] = E.drillRuns(E.skillOf('kb.grp'), kb.drill, { data: E.emptyData(), cold: true, n: 2 });
  assert.equal(cold.type, 'keys'); assert.ok(cold.check);
  // note skills: the cold check stays a first try of the plain trainer (merged round)
  const [c2] = E.drillRuns(E.skillOf('kb.landmarks'), E.drillFor(E.skillOf('kb.landmarks'), E.DRILLS_ALL), { data: E.emptyData(), cold: true, n: 2 });
  assert.equal(c2.type, 'round'); assert.ok(c2.check);
  // a black key a piece needs is taught on the course screen, focused on that key
  const [b] = E.drillRuns(E.skillOf('kb.black.6'), E.drillFor(E.skillOf('kb.black.6'), E.DRILLS_ALL), { data: E.emptyData() });
  assert.deepEqual(b, { type: 'keys', step: 6, keys: ['note:6'] });
});

test('a focused round on one black key mixes known white keys and never repeats it back to back once learned', () => {
  const data = E.emptyData(), rnd = seeded(11);
  for (const pc of [0, 2, 4, 5, 7, 9, 11]) data.items['note:' + pc] = { n: 5, first: 5, ind: { n: 5, first: 5, last: 1 } };
  for (let k = 0; k < 5; k++) {
    const { asked } = round(data, 6, perfect, { rnd, focus: ['note:6'], t: T0 + k * 600000 });
    assert.ok(asked.some((x) => x.key !== 'note:6'), 'fillers');
    const keys = asked.map((x) => x.key);
    for (let i = 1; i < keys.length; i++) assert.ok(!(keys[i] === 'note:6' && keys[i - 1] === 'note:6'), keys.join(' '));
  }
  assert.equal(E.kcLevel(data, 'note:6'), 4);
});

test('restore merges course levels per key: more answers win', () => {
  const a = { it: { 'pitch:60': { lv: 2, n: 3, t: 5 }, 'note:0': { lv: 4, n: 9, t: 1 } }, v: 1 };
  const b = { it: { 'pitch:60': { lv: 4, n: 8, t: 2 }, 'kgrp:2': { lv: 3, n: 4, t: 3 } }, v: 1 };
  const m = E.mergeKc(a, b);
  assert.equal(m.it['pitch:60'].lv, 4);
  assert.equal(m.it['note:0'].lv, 4);
  assert.equal(m.it['kgrp:2'].lv, 3);
  const local = E.emptyData(); local.kc = a;
  const inc = { ...E.emptyData(), kc: b };
  assert.equal(E.mergeData(local, inc).data.kc.it['kgrp:2'].lv, 3);
});
