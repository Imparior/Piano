import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RC, RC_EX, RC_STEPS, RC_LEARNED, rcEx, rcPlan, rcMatch, rcScore, rcTip, rcFinish, rcState, rcCurrent, rcReview, rcForSkill, rcSeed, rcTolMs, rcStepNow, mergeRc, rcCourse, rcSongNotes, rcSkillToday } from '../js/engine/rcourse.js';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';

const beat = 1000; // 60 bpm
const at = (plan, i) => plan.exp[i].t * plan.beatMs;
const playAll = (plan, off = () => 0, m = () => 0) => plan.exp.map((e, i) => ({ t: at(plan, i) + off(i), m: m(e), up: null }));
const run = (plan, presses) => { const M = rcMatch(plan.exp, presses, { beatMs: plan.beatMs, tolMs: plan.tolMs, any: plan.anyKey, hold: plan.hold }); return { M, sc: rcScore(M, plan, presses) }; };

test('plan: quarters at 60 bpm, 4 bars, two count-in bars at the first steps', () => {
  const p = rcPlan(rcEx('q44'), { step: 1 });
  assert.equal(p.exp.length, 16);
  assert.equal(p.count, 2);
  assert.equal(p.tolMs, 150);
  assert.equal(p.mode, 'lane');
  assert.equal(rcPlan(rcEx('q44'), { step: 3 }).count, 1);
  assert.equal(rcPlan(rcEx('q44'), { step: 3 }).tolMs, 100);
});

test('tolerance shrinks with the gap between notes and the tempo', () => {
  assert.equal(rcTolMs(0, 1000, 0.5), 150); // eighths at 60 bpm: 500 ms gaps, ±150 stands
  assert.equal(rcTolMs(0, 60000 / 84, 0.5), 107); // eighths at 84 bpm
  assert.equal(rcTolMs(3, 1000, 1), 50);
});

test('echo: the app plays a bar, he plays it back in the next', () => {
  const p = rcPlan(rcEx('q44'), { step: 0 });
  assert.equal(p.mode, 'echo');
  assert.equal(p.nBars, 4);
  assert.deepEqual(p.app.map((x) => x.bar), [0, 0, 0, 0, 2, 2, 2, 2]);
  assert.deepEqual(p.exp.map((x) => x.bar), [1, 1, 1, 1, 3, 3, 3, 3]);
  assert.equal(p.exp[0].t, 4);
});

test('drop: six bars, bars 3 and 4 without click', () => {
  const p = rcPlan(rcEx('q44'), { step: 4 });
  assert.equal(p.exp.length, 24);
  assert.deepEqual(p.quiet, [2, 3]);
});

test('perfect run passes, every note on time', () => {
  const p = rcPlan(rcEx('q44'), { step: 2 });
  const { sc } = run(p, playAll(p, (i) => (i % 2 ? 20 : -20)));
  assert.equal(sc.hit, 16);
  assert.equal(sc.pass, true);
  assert.equal(sc.mad, 20);
  assert.equal(sc.bias, 0);
  assert.equal(sc.side, '');
});

test('late by 180 ms every time: matched as late (not missed + extra), systematic late, tip says so', () => {
  const p = rcPlan(rcEx('q44'), { step: 2 });
  const { sc } = run(p, playAll(p, () => 180));
  assert.equal(sc.hit, 0);
  assert.equal(sc.missed, 0);
  assert.equal(sc.extra, 0);
  assert.equal(sc.side, 'late');
  assert.equal(sc.pass, false);
  assert.match(rcTip(sc, p), /after the click/);
});

test('early by 100 ms: on time at ±150, systematic early noted', () => {
  const p = rcPlan(rcEx('q44'), { step: 2 });
  const { sc } = run(p, playAll(p, () => -100));
  assert.equal(sc.hit, 16);
  assert.equal(sc.side, 'early');
  assert.equal(sc.pass, true);
  assert.match(rcTip(sc, p), /before the click/);
});

test('neighbouring presses: a double tap gives one note and one extra, never two notes', () => {
  const p = rcPlan(rcEx('eighths'), { step: 2 });
  const ps = playAll(p);
  ps.splice(3, 0, { t: at(p, 2) + 60, m: 0, up: null }); // second tap 60 ms after note 2
  const { M, sc } = run(p, ps);
  assert.equal(sc.extra, 1);
  assert.equal(M.notes[2].dev, 0);
  assert.equal(M.notes[3].dev, 0);
  assert.equal(sc.hit, 32);
});

test('one press between two eighths goes to the nearer note only; the other is missed', () => {
  const p = rcPlan(rcEx('eighths'), { step: 2 });
  const ps = playAll(p).filter((_, i) => i !== 4 && i !== 5);
  ps.push({ t: at(p, 4) + 200, m: 0, up: null }); // 200 ms after note 4, 300 before note 5
  ps.sort((a, b) => a.t - b.t);
  const { M, sc } = run(p, ps);
  assert.equal(M.notes[4].kind, 'late');
  assert.equal(M.notes[5].kind, 'miss');
  assert.equal(sc.missed, 1);
  assert.equal(sc.extra, 0);
});

test('a press far from every note is an extra key', () => {
  const p = rcPlan(rcEx('rests'), { step: 2 }); // notes on 1 and 3 only
  const ps = playAll(p);
  ps.push({ t: 1 * beat, m: 0, up: null }); // on beat 2: a rest
  ps.sort((a, b) => a.t - b.t);
  const { sc } = run(p, ps);
  assert.equal(sc.extra, 1, 'beat 2 is a full beat from 1 and 3: outside both windows (half a beat)');
  assert.equal(sc.hit, 8);
});

test('rest press right on the rest beat with notes already taken = extra', () => {
  const p = rcPlan(rcEx('rests'), { step: 2 });
  const ps = [...playAll(p), { t: 1 * beat + 10, m: 0, up: null }, { t: 3 * beat + 10, m: 0, up: null }].sort((a, b) => a.t - b.t);
  const { sc } = run(p, ps);
  assert.equal(sc.hit, 8);
  assert.equal(sc.extra, 2);
  assert.equal(sc.pass, false);
});

test('missed notes: not pressed = missed, and the run still judges the rest', () => {
  const p = rcPlan(rcEx('q44'), { step: 2 });
  const ps = playAll(p).filter((_, i) => i !== 5 && i !== 9);
  const { sc } = run(p, ps);
  assert.equal(sc.missed, 2);
  assert.equal(sc.hit, 14);
  assert.equal(sc.pass, false);
});

test('hold: a half note let go after one beat is short', () => {
  const p = rcPlan(rcEx('halves'), { step: 2 });
  const ps = playAll(p).map((x, i) => ({ ...x, up: x.t + (i === 0 ? 1000 : 1900) }));
  const { M, sc } = run(p, ps);
  assert.equal(M.notes[0].short, true);
  assert.equal(M.notes[1].short, false);
  assert.equal(sc.short, 1);
  assert.equal(sc.pass, true, 'one short note may pass');
});

test('interval stability: uneven gaps give a big sd, even ones a small sd', () => {
  const p = rcPlan(rcEx('q44'), { step: 2 });
  const even = run(p, playAll(p, () => 40)).sc;
  const uneven = run(p, playAll(p, (i) => (i % 2 ? 120 : -120))).sc;
  assert.equal(even.sd, 0);
  assert.ok(uneven.sd > 200);
});

test('drop-out: the quiet bars are scored apart', () => {
  const p = rcPlan(rcEx('q44'), { step: 4 });
  const { sc } = run(p, playAll(p, (i) => (p.exp[i].bar === 2 || p.exp[i].bar === 3 ? 200 : 0)));
  assert.equal(sc.quiet.total, 8);
  assert.equal(sc.quiet.hit, 0);
  assert.equal(sc.quiet.bias, 200);
});

test('real notes: per pitch; the wrong key is extra, the right key late still matches', () => {
  const ex = rcEx('sh-rh');
  const p = rcPlan(ex, { step: 2, song: SHCHEDRYK });
  assert.equal(p.anyKey, false);
  assert.deepEqual(p.exp.slice(0, 4).map((x) => x.m), [70, 69, 70, 67]);
  const ps = playAll(p, () => 0, (e) => e.m);
  ps[1] = { ...ps[1], m: 71 }; // B instead of A
  const { sc } = run(p, ps);
  assert.equal(sc.wrong, 1);
  assert.equal(sc.extra, 1);
  assert.equal(sc.missed, 1);
});

test('both hands bars 5-8: chords and held bass notes', () => {
  const notes = rcSongNotes(rcEx('sh-both'), SHCHEDRYK);
  assert.ok(notes.some((n) => n.h === 'L' && n.d === 3 && n.m === 55));
  assert.ok(notes.some((n) => n.h === 'R' && n.m === 70));
  const p = rcPlan(rcEx('sh-both'), { step: 2, song: SHCHEDRYK });
  const ps = p.exp.map((e) => ({ t: e.t * p.beatMs + 15, m: e.m, up: e.t * p.beatMs + e.d * p.beatMs * 0.95 }));
  const { sc } = run(p, ps);
  assert.equal(sc.pass, true);
  assert.equal(sc.short, 0);
});

test('ladder: a pass moves up, two fails move down, step 3 = learned and opens the next exercise', () => {
  const data = {};
  assert.equal(rcCurrent(data), 'pulse');
  const go = (pass) => {
    const step = rcStepNow(data, 'pulse'), p = rcPlan(rcEx('pulse'), { step });
    const ps = pass ? playAll(p) : [];
    const { M, sc } = run(p, ps);
    return rcFinish(data, p, sc, M, ps, { now: 1000 + (data.rc ? data.rc.ex.pulse.n : 0) });
  };
  assert.equal(go(true).to, 1);
  assert.equal(go(true).to, 2);
  const r = go(true);
  assert.equal(r.to, 3);
  assert.equal(r.learned, true);
  assert.equal(rcCurrent(data), 'q44');
  assert.equal(go(false).to, 3);
  assert.equal(go(false).to, 2);
  assert.equal(rcState(data, 'pulse').learned > 0, true, 'learned stays learned after a step back');
  assert.equal(rcCurrent(data), 'q44');
});

test('log entry: real errors kept, echo is teach, lane is hint', () => {
  const data = {};
  const p = rcPlan(rcEx('q44'), { step: 1 });
  const ps = playAll(p, () => 30);
  const { M, sc } = run(p, ps);
  const r = rcFinish(data, p, sc, M, ps, { now: 5, lat: 42 });
  assert.equal(r.entry.key, 'pat:rc.q44');
  assert.deepEqual(r.entry.dep, ['hint']);
  assert.equal(r.entry.dev.length, 16);
  assert.equal(r.entry.dev[0], 30);
  assert.equal(r.entry.lat, 42);
  assert.equal(r.entry.md, 'v');
  const p0 = rcPlan(rcEx('q44'), { step: 0 });
  const r0 = rcFinish({}, p0, run(p0, []).sc, run(p0, []).M, [], { now: 6 });
  assert.deepEqual(r0.entry.dep, ['teach']);
});

test('tempo goes up after the last step, up to the max of the exercise', () => {
  const data = { rc: { ex: { 'sh-motif': { step: 6, bpm: 80, n: 3 } } } };
  const p = rcPlan(rcEx('sh-motif'), { step: 6, bpm: 80 });
  const ps = playAll(p);
  const { M, sc } = run(p, ps);
  const r = rcFinish(data, p, sc, M, ps, { now: 9 });
  assert.equal(r.up, false, '90 is over the max 84');
  const d2 = { rc: { ex: { q44: { step: 6, bpm: 60, n: 3 } } } };
  const p2 = rcPlan(rcEx('q44'), { step: 6 });
  const ps2 = playAll(p2);
  const x = run(p2, ps2);
  const r2 = rcFinish(d2, p2, x.sc, x.M, ps2, { now: 9 });
  assert.equal(r2.up, true);
  assert.equal(d2.rc.ex.q44.bpm, 70);
  assert.equal(d2.rc.ex.q44.step, 3);
});

test('seed: Basics passed in Rhythm patterns are not taught again', () => {
  const data = { pat: { quarters: { best: 60 }, three: { best: 60 } } };
  const got = rcSeed(data, 7);
  assert.deepEqual(got.sort(), ['pulse', 'q44', 'w34', 'w34h'].sort());
  assert.equal(rcCurrent(data), 'halves');
  assert.deepEqual(rcSeed(data, 8), [], 'once');
});

test('session pick: the way to a skill goes through the course; review avoids the last one', () => {
  const data = {};
  assert.equal(rcForSkill(data, ['eighths']), 'pulse');
  rcSeed({ ...data });
  const d = { rc: { ex: Object.fromEntries(RC_EX.slice(0, 6).map((x, i) => [x.id, { step: 3, learned: 1, t: i }])) } };
  assert.equal(rcCurrent(d), 'qe');
  assert.equal(rcForSkill(d, ['pulse']), 'pulse');
  assert.equal(rcReview(d, { avoid: 'pulse' }), 'q44');
  assert.equal(rcForSkill(d, ['fade']), 'pulse');
  assert.equal(rcSkillToday(d), 'rh.eighths');
});

test('real-notes exercises have no drop-out step', () => {
  const data = { rc: { ex: { 'sh-rh': { step: 4 } } } };
  assert.equal(rcStepNow(data, 'sh-rh'), 5);
  assert.equal(RC_STEPS[4].mode, 'drop');
});

test('merge on restore: the record with more runs wins', () => {
  const m = mergeRc({ ex: { q44: { n: 3, step: 2 } }, seeded: 1 }, { ex: { q44: { n: 5, step: 4 }, pulse: { n: 1 } } });
  assert.equal(m.ex.q44.step, 4);
  assert.equal(m.ex.pulse.n, 1);
});

test('course list: stages in order, first exercise now, the rest locked', () => {
  const c = rcCourse({});
  assert.equal(c.length, 7);
  assert.equal(c[0].ex[0].st, 'now');
  assert.equal(c[1].ex[0].st, 'lock');
  assert.equal(RC_LEARNED, 3);
  assert.equal(RC.TOL.join(), '150,100,75,50');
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
    for (let blk = 0; blk < 40 && !E.isPracticed(data, id); blk++) {
      for (const r of E.drillRuns(skill, drill, { data, songs: SONGS })) {
        const x = E.rcResolve(data, r, { last });
        last = x.id;
        const ex = E.rcEx(x.id), st = E.rcState(data, x.id);
        const plan = E.rcPlan(ex, { step: x.step, mode: x.mode, bpm: st.bpm, song: SHCHEDRYK });
        const ps = plan.exp.map((e, i) => ({ t: e.t * plan.beatMs + off(i, runs), m: plan.anyKey ? 0 : e.m, up: e.t * plan.beatMs + e.d * plan.beatMs * 0.95 }));
        const M = E.rcMatch(plan.exp, ps, { beatMs: plan.beatMs, tolMs: plan.tolMs, any: plan.anyKey, hold: plan.hold });
        const sc = E.rcScore(M, plan, ps);
        now += 40000; runs++;
        E.logAttempt(data, E.rcFinish(data, plan, sc, M, ps, { now }).entry);
        E.syncSkills(data, { prog: E.skillProg(E.emptyProgress(), SONGS), songs: SONGS, now, tzMin: 300 });
      }
    }
    out[id] = { practiced: E.isPracticed(data, id), runs };
  }
  return out;
}
test('every rhythm skill of the course becomes Practiced from the runs Today gives it', () => {
  const w = walk((i) => ((i * 7) % 5) * 10 - 20);
  for (const id of RH) assert.ok(w[id].practiced, id + ' ' + JSON.stringify(w[id]));
});
test('always 180 ms late (reacting to the click): no rhythm skill becomes Practiced', () => {
  const w = walk(() => 180);
  for (const id of RH) assert.equal(w[id].practiced, false, id);
});
test('a session always has a Rhythm block, also when the map has other needs', () => {
  for (const min of [10, 20, 30]) {
    const s = E.buildSession({ data: E.emptyData(), prog: E.emptyProgress(), songs: SONGS.filter((x) => !x.warm && !x.drill), minutes: min, now: T0, drills: E.DRILLS_ALL });
    const rh = s.parts.filter((p) => p.part === 'tech' && p.track === 'rh');
    assert.ok(rh.length >= 1, min + ' ' + JSON.stringify(s.parts.map((p) => [p.part, p.skill, p.min])));
    assert.equal(rh[0].drill.kind, 'rcourse');
    assert.equal(s.parts.reduce((a, p) => a + p.min, 0), min);
  }
});

test('0.35.2 big count says press / hold / let go where holding counts, nothing extra elsewhere', async () => {
  const { bigCount } = await import('../js/rcview.js');
  const P = E.rcPlan(E.rcEx('halfq'), { step: 1, bpm: 60 });
  assert.deepEqual([0, 0.6, 1.2, 2, 2.6].map((p) => bigCount(P, p).w), ['press · hold 2', 'hold', 'hold · let go on 3', 'press', '']);
  const Q = E.rcPlan(E.rcEx('pulse'), { step: 1, bpm: 60 });
  assert.equal(bigCount(Q, 0).w, '');
});

// 0.40.1 (Viktor 2026-12-13): never by ear before the pattern was shown and passed with the picture
test('a seeded exercise is first played with the lane, then goes back to its step', async () => {
  const { rcShown, rcSay, rcResolve } = await import('../js/engine/rcourse.js');
  const data = { pat: { halves: { best: 1 } } };
  rcSeed(data, 5);
  assert.equal(rcState(data, 'halves').step, 3);
  assert.equal(rcShown(data, 'halves'), false);
  assert.equal(rcStepNow(data, 'halves'), 1);
  assert.equal(rcResolve(data, { ex: 'halves', check: true }).step, 1); // no cold check of an unseen pattern
  const p = rcPlan(rcEx('halves'), { step: rcStepNow(data, 'halves') });
  assert.equal(p.mode, 'lane');
  const presses = p.exp.map((n) => ({ t: n.t * p.beatMs, m: 0, up: (n.t + n.d * 0.95) * p.beatMs }));
  const M = rcMatch(p.exp, presses, { beatMs: p.beatMs, tolMs: p.tolMs, hold: true });
  const r = rcFinish(data, p, rcScore(M, p, presses), M, presses, { now: 9 });
  assert.equal(r.pass, true);
  assert.equal(r.to, 3); // not down to step 2
  assert.equal(rcShown(data, 'halves'), true);
  assert.equal(rcStepNow(data, 'halves'), 3);
  assert.match(rcSay(rcEx('halves')), /press on 1 and hold 2 beats, press on 3 and hold 2 beats/);
});

test('an exercise reached on the ladder counts as shown; a fresh one starts at step 0', async () => {
  const { rcShown } = await import('../js/engine/rcourse.js');
  assert.equal(rcShown({ rc: { ex: { q44: { step: 2, best: 1 } } } }, 'q44'), true);
  assert.equal(rcStepNow({}, 'q44'), 0);
});
