// Rhythm course as lessons (0.41.0): themes, five steps (hear, which, echo, read, alone), the shifted window, the tempo
// rule, migration from the 0.32.0 ladder, Today runs and the skill map. Synthetic data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RC, RC_UNITS, rcUnit, rcSteps, rcPlan, rcWin, rcMatch, rcScore, rcTip, rcFinish, rcState, rcCurrent, rcReview, rcForSkill, rcStepNow, rcShown, rcMigrate, mergeRc, rcCourse,
  rcSongNotes, rcSkillToday, rcResolve, rcHeard, rcWhichAsk, rcWhichPick, rcLearned, rcDo } from '../js/engine/rcourse.js';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';

const at = (plan, i) => plan.exp[i].t * plan.beatMs;
const playAll = (plan, off = () => 0, m = () => 0, hold = 0.95) => plan.exp.map((e, i) => ({ t: at(plan, i) + off(i), m: m(e), up: at(plan, i) + off(i) + e.d * plan.beatMs * hold }));
const run = (plan, presses) => { const M = rcMatch(plan.exp, presses, { beatMs: plan.beatMs, win: plan.win, any: plan.anyKey, hold: plan.hold }); return { M, sc: rcScore(M, plan, presses) }; };
// a made-up theme from patterns (matching tests that need one kind of bar)
const unitOf = (read, sig = 4) => ({ id: 'x', sig, read, hear: read.slice(0, 2), echo: read.slice(0, 2), tags: [], old: [], tip: '' });
const play = (data, id, step, off = () => 0, o = {}) => {
  const p = rcPlan(id, { step, bpm: rcState(data, id).bpm, song: SHCHEDRYK });
  const ps = playAll(p, off, (e) => (p.anyKey ? 0 : e.m));
  const { M, sc } = run(p, ps);
  return rcFinish(data, p, sc, M, ps, { now: o.now || 1000, check: !!o.check });
};

test('themes in course order: quarters, halves, wholes, rests, 3/4, eighths, Shchedryk (motif, RH, LH, both), mixed', () => {
  assert.deepEqual(RC_UNITS.map((u) => u.id), ['quarters', 'halves', 'wholes', 'rests', 'w34', 'eighths', 'shch', 'sh-rh', 'sh-lh', 'sh-both', 'mixed']);
  assert.deepEqual(rcSteps(rcUnit('halves')), ['hear', 'which', 'echo', 'read', 'alone']);
  assert.deepEqual(rcSteps(rcUnit('quarters')), ['hear', 'echo', 'read', 'alone'], 'one pattern: nothing to tell apart');
  assert.deepEqual(rcSteps(rcUnit('sh-rh')), ['hear', 'echo', 'read', 'alone']);
  assert.equal(rcUnit('sh-motif').id, 'shch', 'old exercise ids map to their theme');
  assert.match(rcDo(rcUnit('halves'), 'hear'), /half note lasts 2 counts/);
});

test('echo plan: the app plays A, you A, the app B, you B; one count-in bar at 80 bpm', () => {
  const p = rcPlan('halves', { step: 'echo' });
  assert.deepEqual(p.roles, ['app', 'you', 'app', 'you']);
  assert.deepEqual(p.app.map((x) => x.bar), [0, 0, 2, 2, 2]);
  assert.deepEqual(p.exp.map((x) => x.bar), [1, 1, 3, 3, 3]);
  assert.equal(p.exp[0].t, 4);
  assert.equal(p.bpm, 80);
  assert.equal(p.count, 1);
  assert.equal(rcPlan('quarters', { step: 'read' }).count, 2, 'two count-in bars only in the first theme');
  assert.equal(p.lit, true);
  assert.equal(rcPlan('halves', { step: 'alone' }).lit, false);
  assert.equal(p.hold, true);
});

test('notation: rests are drawn and counted, never expected; staves carry every note', () => {
  const p = rcPlan('rests', { step: 'read' });
  assert.equal(p.nBars, 4);
  const bars = p.staves[0].bars;
  assert.deepEqual(bars[0].map((n) => [n.t, n.r]), [[0, false], [1, true], [2, false], [3, true]]);
  assert.equal(p.exp.length, 2 + 3 + 2 + 4);
  assert.equal(p.nNotes, 4 + 4 + 3 + 4);
  assert.ok(p.exp.every((e) => !bars[e.bar].find((n) => n.ni === e.ni).r));
});

test('keep the count: six bars, bars 3 and 4 without click', () => {
  const p = rcPlan('halves', { step: 'keep' });
  assert.equal(p.nBars, 6);
  assert.deepEqual(p.quiet, [2, 3]);
  assert.equal(p.lit, false);
});

test('window −150 … +90 ms, narrower where notes are close', () => {
  assert.deepEqual(rcWin(750, 1), { e: 150, l: 90 }); // quarters at 80 bpm
  assert.deepEqual(rcWin(60000 / 90, 0.5), { e: 125, l: 75 }); // eighths at 90 bpm
  const p = rcPlan('quarters', { step: 'read' });
  const { M } = run(p, playAll(p, (i) => [-140, 85, -160, 100][i % 4]));
  assert.deepEqual(M.notes.slice(0, 4).map((x) => x.kind), ['ok', 'ok', 'early', 'late']);
});

test('a novice lead of 50 ms is on time and no "rushing" tip; 120 ms late is', () => {
  const p = rcPlan('quarters', { step: 'read' });
  const lead = run(p, playAll(p, () => -50)).sc;
  assert.equal(lead.pass, true);
  assert.equal(lead.side, '');
  assert.match(rcTip(lead, p), /Clean/);
  const late = run(p, playAll(p, () => 120)).sc;
  assert.equal(late.hit, 0);
  assert.equal(late.missed, 0, 'late presses match their notes, never missed + extra');
  assert.equal(late.side, 'late');
  assert.match(rcTip(late, p), /after the click/);
});

test('hold: a half note let go after one beat is short; one short may pass, two do not', () => {
  const p = rcPlan('halves', { step: 'read' });
  const ps = playAll(p).map((x, i) => ({ ...x, up: x.t + (i === 0 ? p.beatMs : p.beatMs * 1.9 * p.exp[i].d / 2) }));
  const { M, sc } = run(p, ps);
  assert.equal(M.notes[0].short, true);
  assert.equal(sc.short, 1);
  assert.equal(sc.pass, true);
  ps[1].up = ps[1].t + p.beatMs * 0.8;
  const two = run(p, ps).sc;
  assert.equal(two.pass, false);
  assert.match(rcTip(two, p), /let go early/);
});

test('neighbouring presses: a double tap gives one note and one extra, never two notes', () => {
  const p = rcPlan(unitOf(['e8', 'e8', 'e8', 'e8']), { step: 'read' });
  const ps = playAll(p);
  ps.splice(3, 0, { t: at(p, 2) + 60, m: 0, up: null });
  const { M, sc } = run(p, ps);
  assert.equal(sc.extra, 1);
  assert.equal(M.notes[2].dev, 0);
  assert.equal(M.notes[3].dev, 0);
  assert.equal(sc.hit, 32);
});

test('a press on a rest is extra; missed notes are missed and the rest is still judged', () => {
  const p = rcPlan(unitOf(['r24', 'r24', 'r24', 'r24']), { step: 'read' });
  const ps = [...playAll(p), { t: 1 * p.beatMs + 10, m: 0, up: null }, { t: 3 * p.beatMs + 10, m: 0, up: null }].sort((a, b) => a.t - b.t);
  const r = run(p, ps).sc;
  assert.equal(r.hit, 8);
  assert.equal(r.extra, 2);
  assert.equal(r.pass, false);
  const q = rcPlan('quarters', { step: 'read' });
  const m = run(q, playAll(q).filter((_, i) => i !== 5 && i !== 9)).sc;
  assert.equal(m.missed, 2);
  assert.equal(m.hit, 14);
  assert.equal(m.pass, false);
  assert.match(rcTip(m, q), /missed/);
});

test('real notes: per pitch, the wrong key is extra; both hands = two staves, held bass', () => {
  const p = rcPlan('sh-rh', { step: 'read', song: SHCHEDRYK });
  assert.equal(p.anyKey, false);
  assert.deepEqual(p.exp.slice(0, 4).map((x) => x.m), [70, 69, 70, 67]);
  assert.equal(p.staves.length, 1);
  const ps = playAll(p, () => 0, (e) => e.m);
  ps[1] = { ...ps[1], m: 71 };
  const { sc } = run(p, ps);
  assert.equal(sc.wrong, 1);
  assert.equal(sc.missed, 1);
  const b = rcPlan('sh-both', { step: 'read', song: SHCHEDRYK });
  assert.deepEqual(b.staves.map((s) => s.h), ['R', 'L']);
  assert.ok(rcSongNotes(rcUnit('sh-both'), SHCHEDRYK).some((n) => n.h === 'L' && n.d === 3 && n.m === 55));
  assert.deepEqual(b.staves[1].bars[0].map((n) => n.d), [3]);
  const ok = run(b, b.exp.map((e) => ({ t: e.t * b.beatMs + 15, m: e.m, up: (e.t + e.d * 0.95) * b.beatMs }))).sc;
  assert.equal(ok.pass, true);
  assert.equal(ok.short, 0);
  const e = rcPlan('sh-rh', { step: 'echo', song: SHCHEDRYK });
  assert.deepEqual(e.roles, ['app', 'you', 'app', 'you']);
  assert.deepEqual(e.exp.map((x) => x.m), e.app.map((x) => x.m));
});

test('steps: hear → which (3 right in a row) → echo → read → alone = learned; the next theme opens', () => {
  const data = { rc: { v: 2 } };
  assert.equal(rcCurrent(data), 'quarters');
  rcHeard(data, 'quarters');
  assert.equal(rcStepNow(data, 'quarters'), 'echo');
  for (const s of ['echo', 'read', 'alone']) assert.equal(play(data, 'quarters', s).pass, true, s);
  assert.equal(rcLearned(data, 'quarters'), true);
  assert.equal(rcCurrent(data), 'halves');
  assert.equal(rcStepNow(data, 'halves'), 'hear');
  rcHeard(data, 'halves');
  assert.equal(rcStepNow(data, 'halves'), 'which');
  rcWhichPick(data, 'halves', true); rcWhichPick(data, 'halves', false); // a wrong pick starts the row again
  rcWhichPick(data, 'halves', true); rcWhichPick(data, 'halves', true);
  assert.equal(rcStepNow(data, 'halves'), 'which');
  assert.equal(rcWhichPick(data, 'halves', true).done, true);
  assert.equal(rcStepNow(data, 'halves'), 'echo');
  const q = rcWhichAsk('halves', 1, () => 0.9);
  assert.deepEqual(q, { k: 1, pair: ['hqq', 'qqh'], ans: 1 });
});

test('two failed runs in a row = one step back, never below echo', () => {
  const data = { rc: { v: 2, u: { halves: { at: 4, bpm: 80 } } } };
  assert.equal(rcStepNow(data, 'halves'), 'alone');
  play(data, 'halves', 'alone', () => 200);
  assert.equal(rcStepNow(data, 'halves'), 'alone');
  assert.equal(play(data, 'halves', 'alone', () => 200).back, true);
  assert.equal(rcStepNow(data, 'halves'), 'read');
  play(data, 'halves', 'read', () => 200); play(data, 'halves', 'read', () => 200);
  assert.equal(rcStepNow(data, 'halves'), 'echo');
  play(data, 'halves', 'echo', () => 200); play(data, 'halves', 'echo', () => 200); play(data, 'halves', 'echo', () => 200);
  assert.equal(rcStepNow(data, 'halves'), 'echo');
  assert.equal(play(data, 'halves', 'echo').to, 'read');
});

test('tempo: +10 after 2 clean alone runs up to the target; a learned theme slows 10 after 2 fails, floor 70', () => {
  const data = { rc: { v: 2 } };
  rcHeard(data, 'quarters');
  for (const s of ['echo', 'read']) play(data, 'quarters', s);
  assert.equal(play(data, 'quarters', 'alone').learned, true);
  assert.equal(rcState(data, 'quarters').bpm, 80);
  assert.equal(play(data, 'quarters', 'alone').up, true);
  assert.equal(rcState(data, 'quarters').bpm, 90);
  for (let i = 0; i < 6; i++) play(data, 'quarters', 'alone');
  assert.equal(rcState(data, 'quarters').bpm, 100, 'target 100');
  for (let i = 0; i < 6; i++) play(data, 'quarters', 'alone', () => 250);
  assert.equal(rcState(data, 'quarters').bpm, 70, 'floor 70');
  assert.equal(rcStepNow(data, 'quarters'), 'alone');
  play(data, 'quarters', 'alone', () => 250); play(data, 'quarters', 'alone', () => 250);
  assert.equal(rcStepNow(data, 'quarters'), 'read', 'at the floor the lit count comes back');
  assert.equal(rcLearned(data, 'quarters'), true, 'still learned');
  const d2 = { rc: { v: 2, u: { eighths: { at: 5, bpm: 80, learned: 1 }, shch: { at: 5, bpm: 80, learned: 1 } } } };
  for (let i = 0; i < 8; i++) { play(d2, 'eighths', 'alone'); play(d2, 'shch', 'alone'); }
  assert.equal(rcState(d2, 'eighths').bpm, 90);
  assert.equal(rcState(d2, 'shch').bpm, 84);
});

test('log entry: real errors kept, echo is teach, read is hint, alone independent', () => {
  const data = { rc: { v: 2 } };
  const e = play(data, 'halves', 'echo', (i) => (i === 1 ? 120 : -30)).entry;
  assert.equal(e.key, 'pat:rc.halves');
  assert.equal(e.mode, 'rcourse');
  assert.deepEqual(e.dep, ['teach']);
  assert.equal(e.md, 'e');
  assert.equal(e.dev[1], 120);
  assert.equal(e.tol, 90);
  assert.equal(e.tolE, 150);
  assert.deepEqual(play(data, 'halves', 'read').entry.dep, ['hint']);
  assert.equal(play(data, 'halves', 'alone').entry.dep, undefined);
  const k = play({ rc: { v: 2, u: { halves: { at: 5, learned: 1 } } } }, 'halves', 'keep').entry;
  assert.ok(k.tags.includes('fade'));
});

test('migration: themes whose old exercises were all learned with the picture count; the current theme starts at echo', () => {
  const data = { rc: { seeded: 1, ex: { pulse: { step: 3, learned: 5, best: 2, n: 4 }, q44: { step: 4, learned: 6, best: 3, n: 5, seen: 6 },
    halves: { step: 3, learned: 7, best: 2, seed: 'halves', n: 0 }, halfq: { step: 3, learned: 7, best: 2, seed: 'halves', n: 0 } } } };
  const r = rcMigrate(data, 100);
  assert.deepEqual(r.learned, ['quarters']);
  assert.equal(r.at, 'halves', 'halves were only moved up from Basics, never shown');
  assert.equal(rcStepNow(data, 'halves'), 'echo');
  assert.equal(rcCurrent(data), 'halves');
  assert.equal(rcStepNow(data, 'quarters'), 'alone');
  assert.equal(rcMigrate(data, 200), null, 'once');
  const fresh = {};
  rcMigrate(fresh, 1);
  assert.equal(rcStepNow(fresh, 'quarters'), 'hear');
});

test('Today runs: drop = Keep the count of a learned theme; a check is alone, never an unshown theme', () => {
  const data = { rc: { v: 2, u: { quarters: { at: 4, learned: 1 }, halves: { at: 1 } } } };
  assert.deepEqual(rcResolve(data, { ex: 'quarters', mode: 'drop' }), { id: 'quarters', unit: 'quarters', step: 'keep', mode: 'keep' });
  assert.equal(rcResolve(data, { ex: 'halves', check: true }).step, 'which');
  assert.equal(rcShown(data, 'halves'), false);
  assert.equal(rcResolve(data, { ex: 'sh-motif' }).id, 'shch');
  assert.equal(rcResolve(data, { tags: ['quarters'], pick: 'skill' }).id, 'halves');
  assert.equal(rcResolve(data, { tags: ['pulse'], pick: 'review' }).id, 'quarters');
  assert.equal(rcReview(data, { avoid: 'quarters' }), null);
  assert.equal(rcForSkill(data, ['shch']), 'halves', 'the way to Shchedryk goes through the course');
  assert.equal(rcSkillToday(data), 'rh.quarters');
});

test('merge on restore: the record with more runs wins, per theme and per old exercise', () => {
  const a = { v: 2, u: { halves: { at: 2, n: 3 } }, ex: { q44: { n: 1 } } }, b = { u: { halves: { at: 4, n: 6 }, quarters: { at: 4, n: 2 } }, ex: { q44: { n: 5 } } };
  const m = mergeRc(a, b);
  assert.equal(m.u.halves.n, 6);
  assert.equal(m.u.quarters.n, 2);
  assert.equal(m.ex.q44.n, 5);
  assert.equal(m.v, 2);
});

test('course list: first theme now, the rest locked; learned ones done', () => {
  const c = rcCourse({ rc: { v: 2, u: { quarters: { at: 4, learned: 1 } } } });
  assert.deepEqual(c.slice(0, 3).map((x) => x.st), ['done', 'now', 'lock']);
  assert.equal(c[1].step, 'hear');
  assert.equal(c[0].max, 100);
  assert.equal(c.find((x) => x.id === 'eighths').max, 90);
});

// ---- the course inside Today sessions: drillRuns -> rcResolve -> a played run -> rcFinish -> skill map ----
import * as E from '../js/engine/index.js';
import { LESSON_SONGS, WARMUPS, CIRCLE, DRILLS } from '../js/songs/lessonsongs.js';
const SONGS = [SHCHEDRYK, ...LESSON_SONGS, ...WARMUPS, ...CIRCLE, ...DRILLS];
const T0 = Date.UTC(2026, 11, 12, 15);
const RH = ['rh.pulse', 'rh.quarters', 'rh.44', 'rh.whole', 'rh.eighths', 'rh.rests', 'rh.34', 'rh.shch', 'rh.fade'];
function walk(off) {
  const data = E.emptyData(), out = {};
  let now = T0, last = null;
  for (const id of RH) {
    const skill = E.skillOf(id), drill = E.drillFor(skill, E.DRILLS_ALL);
    assert.equal(drill.kind, 'rcourse', id);
    let runs = 0;
    for (let blk = 0; blk < 60 && !E.isPracticed(data, id); blk++) {
      for (const r of E.drillRuns(skill, drill, { data, songs: SONGS })) {
        const x = E.rcResolve(data, r, { last });
        last = x.id;
        now += 40000; runs++;
        if (x.step === 'hear') { E.rcHeard(data, x.id, now); continue; }
        if (x.step === 'which') { for (let i = 0; i < 3; i++) E.rcWhichPick(data, x.id, true, now); continue; }
        const plan = E.rcPlan(x.id, { step: x.step, bpm: E.rcState(data, x.id).bpm, song: SHCHEDRYK });
        const ps = plan.exp.map((e, i) => ({ t: e.t * plan.beatMs + off(i, runs), m: plan.anyKey ? 0 : e.m, up: e.t * plan.beatMs + e.d * plan.beatMs * 0.95 }));
        const M = E.rcMatch(plan.exp, ps, { beatMs: plan.beatMs, win: plan.win, any: plan.anyKey, hold: plan.hold });
        const sc = E.rcScore(M, plan, ps);
        E.logAttempt(data, E.rcFinish(data, plan, sc, M, ps, { now, check: !!r.check }).entry);
        E.syncSkills(data, { prog: E.skillProg(E.emptyProgress(), SONGS), songs: SONGS, now, tzMin: 300 });
      }
    }
    out[id] = { practiced: E.isPracticed(data, id), runs };
  }
  return out;
}
test('every rhythm skill of the course becomes Practiced from the runs Today gives it', () => {
  const w = walk((i) => ((i * 7) % 5) * 10 - 40);
  for (const id of RH) assert.ok(w[id].practiced, id + ' ' + JSON.stringify(w[id]));
});
test('always 180 ms late (reacting to the click): no rhythm skill becomes Practiced', () => {
  const w = walk(() => 180);
  for (const id of RH) assert.equal(w[id].practiced, false, id);
});
test('no session plans a rhythm exercise (0.78.0, Viktor 2026-12-24: they are optional), also for a new learner', () => {
  for (const min of E.SESSION_LENGTHS) {
    const s = E.buildSession({ data: E.emptyData(), prog: E.emptyProgress(), songs: SONGS.filter((x) => !x.warm && !x.drill), minutes: min, now: T0, drills: E.DRILLS_ALL });
    assert.ok(!s.parts.some((p) => p.track === 'rh' || (p.items || []).some((x) => x.skill.startsWith('rh.'))), min + ' ' + JSON.stringify(s.parts.map((p) => [p.part, p.skill, p.min])));
    assert.equal(s.parts.reduce((a, p) => a + p.min, 0), min);
  }
  // Today's card points at no rhythm row either; the skill map keeps the track
  assert.ok(!E.nextPerTrack(E.emptyData(), { songs: SONGS, now: T0 }).some((t) => t.id === 'rh'));
  assert.ok(E.skillMap(E.emptyData(), { songs: SONGS, now: T0, all: true }).some((t) => t.id === 'rh'));
  // and no other row of the map waits for one
  for (const k of E.SKILLS) if (k.track !== 'rh') for (const n of k.needs) assert.ok(!E.isOptional(E.skillOf(n)), k.id + ' needs ' + n);
});
