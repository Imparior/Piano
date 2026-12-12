// Regression checks for the Today session fixes (thread "Finish Today session fixes", 0.23.2): each runnable skill
// is played through its drill's own finish (the evidence the app writes) and syncSkills until Practiced; series
// coverage; cold checks; history rules. Review INDEX lines 196 = 223, 197, 198, 238, 244, 247 (handoff.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';
import { SHCHEDRYK } from './shchedryk-v1.js';
import { LESSON_SONGS, WARMUPS, CIRCLE, DRILLS } from '../js/songs/lessonsongs.js';

const SONGS = [SHCHEDRYK, ...LESSON_SONGS, ...WARMUPS, ...CIRCLE, ...DRILLS];
const T0 = Date.UTC(2026, 11, 11, 15), TZ = 300;
const seeded = (n) => { let a = n >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const sync = (data, now) => E.syncSkills(data, { prog: E.skillProg(E.emptyProgress(), SONGS), songs: SONGS, now, tzMin: TZ });

// Rhythm: a learner who passes every run (24 of 24 on the beat) makes every runnable rhythm skill Practiced.
const RHYTHM = ['rh.pulse', 'rh.quarters', 'rh.44', 'rh.eighths', 'rh.34', 'rh.whole', 'rh.rests', 'rh.dotquarter', 'rh.fade', 'rh.sync'];
function rhythmWalk(share) {
  const data = E.emptyData(), out = {};
  let now = T0;
  for (const id of RHYTHM) {
    const skill = E.skillOf(id), drill = E.drillFor(skill, E.DRILLS_ALL.filter((k) => k !== 'rcourse')); // the patterns drill (the course: rcourse.test.js)
    let runs = 0;
    for (; runs < 30 && !E.isPracticed(data, id); runs++) {
      const [r] = E.drillRuns(skill, drill, { data, songs: SONGS, rnd: seeded(runs + 1) });
      if (!r) break;
      const p = r.p || E.BASICS.find((x) => x.id === r.pat);
      now += 30000;
      const total = E.runNotes(p).length, on = Math.round(total * share(runs));
      const sc = { pass: on === total, total, onBeat: on, missed: total - on, extra: 0, lengths: { total, short: 0 } };
      E.logAttempt(data, E.patFinish(data, p, sc, { bpm: E.patBpm(data, p.id), drop: !!r.drop, now }).entry);
      sync(data, now);
    }
    out[id] = { practiced: E.isPracticed(data, id), runs };
  }
  return out;
}
test('every runnable rhythm skill becomes Practiced from the runs the session gives it (P0 196 = 223)', () => {
  const w = rhythmWalk(() => 1);
  for (const id of RHYTHM) assert.ok(w[id].practiced && w[id].runs <= 8, id + ' ' + JSON.stringify(w[id]));
});
test('a failed run in between delays a rhythm skill but does not block it', () => {
  const w = rhythmWalk((i) => (i % 3 === 1 ? 0.6 : 1));
  for (const id of RHYTHM) assert.ok(w[id].practiced, id + ' ' + JSON.stringify(w[id]));
});
test('runs that never pass make no rhythm skill Practiced', () => {
  const w = rhythmWalk(() => 0.9);
  for (const id of RHYTHM) assert.equal(w[id].practiced, false, id);
});

// Reading: the three reading skills are played on the piano one note at a time (Read on the piano, log mode readplay).
// 0.31.0: the Staff course drills them first (test/sread.test.js); Read on the piano stays their drill without it.
const NO_SREAD = E.DRILLS_ALL.filter((k) => k !== 'sread' && k !== 'keys'); // the two courses run their own rounds
for (const id of ['rd.landmarks', 'rd.steps', 'rd.bass']) {
  test(id + ' becomes Practiced from notes played on the piano (P0 197)', () => {
    const data = E.emptyData(), skill = E.skillOf(id), drill = E.drillFor(skill, NO_SREAD);
    assert.equal(drill.kind, 'readplay');
    const [r] = E.drillRuns(skill, drill, { data, songs: SONGS, rnd: seeded(5) });
    assert.equal(r.type, 'readp');
    assert.ok(r.keys.every((k) => skill.check.keys.includes(k)), r.keys.join());
    let now = T0;
    for (const key of r.keys) {
      const m = +key.slice(6);
      now += 3000;
      E.logAttempt(data, E.phraseAttempt({ id: key, notes: [m], res: { ms: 1500, errs: 0, per: [1500], t1: 1500 }, step: 0, now }));
    }
    sync(data, now);
    assert.ok(E.isPracticed(data, id), id + ' ' + JSON.stringify((data.skills || {})[id]));
  });
}

// Series: no task twice in a row, every target asked, over many series (review 198).
for (const id of ['kb.landmarks', 'kb.white', 'kb.exact', 'kb.black.10', 'rd.landmarks', 'rd.steps', 'rd.bass']) {
  test(id + ': 100 series without back-to-back repeats, every target asked', () => {
    const skill = E.skillOf(id), data = E.emptyData(), drill = E.drillFor(skill, NO_SREAD), rnd = seeded(3), seen = new Set();
    for (let i = 0; i < 100; i++) {
      const [r] = E.drillRuns(skill, drill, { data, songs: SONGS, rnd });
      r.keys.forEach((k, j) => { seen.add(k); assert.ok(!j || E.baseKey(r.keys[j - 1]) !== E.baseKey(k), id + ': ' + r.keys.join(' ')); });
    }
    const targets = skill.check.keys.filter((k) => !k.endsWith(':'));
    if (id !== 'kb.exact') for (const k of targets) assert.ok(seen.has(k), id + ' never asked ' + k);
  });
}

// Cold checks: one round of first tries, no item twice, at least three items, flagged as a check (review 244).
test('a cold check never asks an item twice and carries the check flag', () => {
  for (let s = 1; s <= 200; s++) {
    const part = { part: 'cold', min: 2, items: [{ skill: 'kb.landmarks', title: 'C and F', drill: { kind: 'notes', pcs: [0, 5] }, n: 2 }, { skill: 'kb.white', title: 'White keys', drill: { kind: 'notes', pcs: [0, 2, 4, 5, 7, 9, 11] }, n: 3 }] };
    const runs = E.partRuns(part, { data: E.emptyData(), songs: SONGS, rnd: seeded(s) });
    const round = runs.find((r) => r.type === 'round');
    assert.ok(round && round.check, 'check flag');
    const base = round.keys.map(E.baseKey);
    assert.equal(new Set(base).size, base.length, 'no double: ' + round.keys.join());
    assert.ok(base.length >= 3);
  }
});

// History: a block counts as played only when it was reached and something happened in it (review 238).
test('blockPlayed: unreached and empty blocks do not count as done today', () => {
  const rec = { reached: 2, blocks: [{ n: 5 }, { n: 0, ms: 30000 }, { n: 4 }] };
  assert.equal(E.blockPlayed(rec, 0), true);
  assert.equal(E.blockPlayed(rec, 1), true);
  assert.equal(E.blockPlayed(rec, 2), false, 'not reached');
  assert.equal(E.blockPlayed({ blocks: [{ n: 0, ms: 5000 }] }, 0), false, 'opened, nothing played');
});

// The piece: a session that checked another piece still plans the piece it was learning (review 236).
test('pickSong skips runs played inside a session block of another piece', () => {
  const data = E.emptyData(), prog = E.emptyProgress();
  const learn = SONGS.find((s) => s.id === 'ode'), other = SONGS.find((s) => s.id !== 'ode' && !s.warm && !s.drill && !s.alias && s.id !== 'shchedryk');
  prog.log.push({ t: T0, song: 'ode', mode: 'notes' });
  data.lessons.push({ t: T0 + 60000, course: 2, end: T0 + 600000, blocks: [{ id: 'cold', skills: [] }, { id: 'piece', song: 'ode' }] });
  prog.log.push({ t: T0 + 120000, song: other.id, mode: 'recall' }); // a check of another piece inside that session
  assert.equal(E.pickSong({ data, prog, songs: SONGS }).id, learn.id);
  prog.log.push({ t: T0 + 700000, song: other.id + '~arp', mode: 'notes' }); // after the session, with a picked pattern
  assert.equal(E.pickSong({ data, prog, songs: SONGS }).id, other.id, 'a picked left-hand pattern counts for its piece');
});
