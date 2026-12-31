import test from 'node:test';
import assert from 'node:assert/strict';
import { SKILLS, DRILLS_NOW, MAX_OPEN_SKILLS, skillOf, skillState, isPracticed, syncSkills, seedSkills, fragmentSkills, coldDue, openSkills, knownSkills } from '../js/engine/skills.js';
import { SESSION_PARTS, buildSession, fallbackStep, pieceStep, adaptBlock, prereqOf, sessionRecord, sessionSummary, trackTime, drillFor, pickSong, barsText } from '../js/engine/generator.js';
import { bars } from '../js/engine/song.js';
import { nextStep as pieceNextStep } from '../js/engine/piece.js';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';
import { LESSON_SONGS, WARMUPS, DRILLS, CIRCLE } from '../js/songs/lessonsongs.js';

export const SONGS = [SHCHEDRYK, ...LESSON_SONGS, ...WARMUPS, ...CIRCLE, ...DRILLS];
// every drill kind of the finished redesign; DRILLS_NOW is what 0.14.0 can run
export const ALL = [...DRILLS_NOW, 'shifts', 'build', 'changes', 'patterns', 'readplay', 'recall', 'perf'];
const H = 3600000, D = 24 * H;
const T0 = Date.UTC(2027, 0, 4, 15);
const MODE = { notes: 'n', rhythm: 'r', recall: 'c', perf: 'p' };

// ---------- a simulated learner: writes the same records the app writes, never real data ----------
// ladder = false: the piece block of 0.19-0.25, one engine step after another (0.26.0 plans a lesson ladder, test/ladder.test.js)
export function makeSim({ drills = DRILLS_NOW, t = T0, song = null, nextStep = null, ladder = true } = {}) {
  const sim = { data: { v: 2, items: {}, rounds: [], log: [], sessions: [], lessons: [], skills: {} }, prog: { v: 2, songs: {}, log: [] }, t, drills, song, nextStep, ladder, sessions: [], steps: [] };
  const tick = (ms = 4000) => (sim.t += ms);
  const att = (key, o = {}) => sim.data.log.push({ t: tick(), kind: 'note', key, mode: 'session', ms: 1100, errs: o.first === 0 ? 1 : 0, hints: 0, again: 0, skip: 0, first: 1, wrong: [], keys: [], ...o });
  sim.run = (id, from, to, o = {}) => {
    const r = { t: tick(20000), song: id, range: from + '-' + to, hands: 'B', mode: 'notes', errs: 0, tempo: 80, ...o };
    sim.prog.log.push(r);
    const s = (sim.prog.songs[id] = sim.prog.songs[id] || { last: 0, ranges: {}, bars: {} });
    for (let b = from; b < to; b++) {
      const h = (s.bars[b] = s.bars[b] || {}), m = (h[r.hands] = h[r.hands] || {}), x = (m[MODE[r.mode]] = m[MODE[r.mode]] || { runs: 0, clean: 0, errs: 0, streak: 0, last: 0 });
      x.runs++; x.errs += r.errs; x.last = r.t;
      if (!r.errs && !r.hint) { x.clean++; x.streak++; } else x.streak = 0;
    }
  };
  const keysOf = (c) => (c.prefix ? ['a', 'b', 'c'].map((x) => c.keys[0] + x) : c.keys);
  // tries on one skill: `count` of them, good or with every second one wrong
  sim.tries = (skill, good, count) => {
    const c = skill.check;
    if (c.type === 'tasks') {
      for (let i = 0; i < (count || c.of); i++) { att('int:+12'); att(keysOf(c)[i % keysOf(c).length], { ...(good || i % 2 ? {} : { first: 0 }), ...(c.allow && !count ? { dep: ['teach'] } : {}) }); }
    } else if (c.type === 'feel') {
      for (let i = 0; i < 20; i++) sim.data.log.push({ t: tick(1000), kind: 'note', key: 'pitch:' + (60 + (i % 7)), mode: 'feel', bpm: 60, step: c.steps[0], ms: 700, first: good || i > 3 ? 1 : 0, again: 0 });
      tick(90000);
    } else if (c.type === 'drill') {
      for (const k of c.keys) sim.data.log.push({ t: tick(20000), kind: 'drill', key: k, bpm: 60, n: c.n, ok: good ? c.n : c.n - 3 });
    } else if (c.type === 'pattern') {
      for (let i = 0; i < (count || 2); i++) {
        if (sim.drills.includes('patterns')) sim.data.log.push({ t: tick(20000), kind: 'drill', key: 'pat:' + c.tags[0] + '-' + (sim.data.log.length % 5), bpm: 60, n: 20, ok: good ? 19 : 12, tags: c.tags });
        else sim.run(c.songs[0], 0, 4, { hands: 'R', mode: 'rhythm', errs: good ? 0 : 3, pass: good ? 1 : 0 });
      }
    } else if (c.type === 'runs') {
      for (let i = 0; i < (count || 2); i++) sim.run(c.songs[0], 0, 4, { hands: c.hands || 'R', errs: good ? 0 : 3 });
    } else {
      const total = bars(SONGS.find((s) => s.id === c.song)).length;
      const mode = c.type === 'recall' ? 'recall' : c.type === 'perf' ? 'perf' : 'rhythm';
      for (let i = 0; i < (count || 2); i++) sim.run(c.song, c.from || 0, c.to || total, { hands: c.hands, mode, errs: good ? 0 : 3, pass: !!good, notes: good ? 1 : 0.7, stops: 0 });
    }
  };
  const LOG = { n: 'notes', c: 'recall', r: 'rhythm', p: 'perf' };
  sim.step = (song, step, good, runs = step.mode === 'c' ? 2 : 1) => {
    for (let i = 0; i < runs; i++) sim.run(song.id, step.from, step.to, { hands: step.hands, mode: LOG[step.mode], errs: good ? 0 : 2, pass: !!good, notes: good ? 1 : 0.7, stops: 0, ...(step.tempo ? { tempo: step.tempo } : {}) });
  };
  sim.sync = () => syncSkills(sim.data, { prog: sim.prog, songs: SONGS, now: sim.t });
  sim.plan = (minutes = 20, o = {}) => buildSession({ data: sim.data, prog: sim.prog, songs: SONGS, song: sim.song, nextStep: sim.nextStep, minutes, now: sim.t, drills: sim.drills, ladder: sim.ladder, ...o });
  // one whole session. pass(skill) = does the technique block reach its series, cold(skill) = does the first try hold,
  // piece = does the piece step go clean, steps = piece steps played in the piece part
  sim.session = (minutes = 20, { pass = () => true, cold = () => true, piece = true, steps = 1 } = {}) => {
    let s = sim.plan(minutes);
    let before = JSON.parse(JSON.stringify(sim.data.skills)); // the states the technique blocks were planned on
    const changes = [], results = [];
    for (let i = 0; i < s.parts.length; i++) {
      const p = s.parts[i], t0 = sim.t;
      let n = 0, ok = 0;
      if (p.part === 'cold') {
        for (const it of p.items) { const g = !!cold(skillOf(it.skill)); sim.tries(skillOf(it.skill), g, it.n); n++; ok += g; }
        changes.push(...sim.sync());
        s = sim.plan(minutes, { cold: p }); // the technique is planned again once the cold part is known
        before = JSON.parse(JSON.stringify(sim.data.skills));
      } else if (p.part === 'check') { // first tries without help on what the lesson trained (0.34.0)
        for (const it of p.items) { const g = !!cold(skillOf(it.skill)); sim.tries(skillOf(it.skill), g, it.n); n++; ok += g; }
      } else if (p.part === 'tech') {
        const g = !!pass(skillOf(p.skill));
        sim.tries(skillOf(p.skill), g);
        n = 6; ok = g ? 6 : 3;
      } else if (p.part === 'piece') {
        const song = SONGS.find((x) => x.id === p.song);
        const recent = [];
        let st = p;
        for (let k = 0; k < steps; k++) {
          sim.step(song, st, piece, sim.runs); n++; ok += piece ? 1 : 0;
          recent.push({ mode: st.mode, from: st.from, to: st.to, hands: st.hands, ok: !!piece });
          sim.steps.push(st);
          st = pieceStep(song, sim.prog, { now: sim.t, drills: sim.drills, nextStep: sim.nextStep, recent });
        }
      } else {
        sim.run(p.song, p.from, p.to, { hands: p.hands, mode: LOG[p.mode], hide: true, errs: piece ? 0 : 2, pass: !!piece, notes: 1, stops: 0 });
        n = 1; ok = piece ? 1 : 0;
      }
      tick(p.min * 60000 - (sim.t - t0) > 0 ? p.min * 60000 - (sim.t - t0) : 1000);
      results.push({ ms: sim.t - t0, n, ok });
      changes.push(...sim.sync());
    }
    const rec = sessionRecord(s, results, sim.t);
    sim.data.lessons.push(rec);
    const out = { s, before, changes, results, rec };
    sim.sessions.push(out);
    return out;
  };
  sim.nextDay = (days = 1) => { sim.t = Math.floor(sim.t / D) * D + days * D + 15 * H; };
  return sim;
}
export const techOf = (x) => x.s.parts.filter((p) => p.part === 'tech');
export const partOf = (x, part) => x.s.parts.find((p) => p.part === part);
const mins = (s) => s.parts.reduce((a, p) => a + p.min, 0);

const state = (sim, id) => skillState(sim.data, id);
const stateIn = (skills, id) => (skills[id] || {}).s || '';
// a learner some days in: `days` daily sessions that all go well
function midSim(days = 6, o = {}) {
  const sim = makeSim({ drills: ALL, ...o });
  for (let i = 0; i < days; i++) { sim.session(20); sim.nextDay(); }
  return sim;
}
const everyBlockHasWhy = (s) => { for (const p of s.parts) { assert.ok(typeof p.why === 'string' && p.why.length > 5, p.part + ' has no why'); for (const it of p.items || []) assert.ok(it.why.length > 5); } };

// ================= the six scenarios =================

test('scenario 1: a beginner from zero', () => {
  const sim = makeSim();
  const first = sim.plan(20);
  assert.ok(!first.parts.some((p) => p.part === 'cold'), 'nothing to check yet');
  assert.equal(mins(first), 20, 'the cold minutes go to the first block');
  assert.deepEqual(first.parts.map((p) => p.part), ['tech', 'tech', 'check', 'piece', 'free'], 'keys, staff, the check, the piece');
  // (without the Staff course, 0.14.0 drills, the staff block is the first Reading skill those drills can run)
  for (const p of first.parts.filter((x) => x.part === 'tech' && x.track !== 'rd')) { assert.equal(skillOf(p.skill).step, 1); assert.ok(skillOf(p.skill).needs.every((n) => !drillFor(skillOf(n), DRILLS_NOW)), p.skill); } // a need the drills cannot train (the course's kb.grp) does not hold it
  const piece = first.parts.find((p) => p.part === 'piece');
  assert.deepEqual([piece.song, piece.mode, piece.from, piece.to], ['ode', 'n', 0, 4], 'the first piece of the map, its first line');
  everyBlockHasWhy(first);

  // two weeks, one 20-minute session a day; a block reaches its series the second time it comes
  const met = new Set();
  let firstR = -1;
  for (let day = 0; day < 14; day++) {
    const x = sim.session(20, { pass: (s) => (met.has(s.id) ? true : (met.add(s.id), false)) });
    const before = { skills: x.before };
    assert.equal(mins(x.s), 20, 'day ' + day);
    everyBlockHasWhy(x.s);
    assert.ok(partOf(x, 'piece'), 'the piece is in every session');
    for (const p of techOf(x)) {
      const s = skillOf(p.skill);
      assert.ok(s.core && DRILLS_NOW.includes(p.drill.kind), p.skill);
      // what the skill builds on is Practiced before it comes (a prerequisite the app cannot drill yet does not block)
      for (const n of s.needs) assert.ok(isPracticed(before, n) || knownSkills(sim.data).has(n) || !drillFor(skillOf(n), DRILLS_NOW), p.skill + ' came before ' + n + ' (' + p.src + ', day ' + day + ')');
      if (!stateIn(x.before, s.id) && p.src !== 'piece') assert.ok(openSkills(before, s.track).length < MAX_OPEN_SKILLS, 'a fourth open skill in ' + s.track);
      assert.ok(s.step <= 3, 'step ' + s.step + ' skill for a beginner: ' + s.id);
    }
    if (firstR < 0 && Object.values(sim.data.skills).some((r) => r.s === 'R')) firstR = day;
    sim.nextDay();
  }
  for (const id of ['kb.landmarks', 'kb.white', 'ha.step']) assert.ok(isPracticed(sim.data, id), id);
  assert.ok(!Object.keys(sim.data.skills).some((id) => id.startsWith('rh.')), 'no lesson plans a rhythm exercise (0.78.0)');
  assert.ok(firstR >= 5, 'Retained needs a next day and 4+ more days, got day ' + firstR);
  assert.ok('PR'.includes(state(sim, 'kb.landmarks')), 'known: one check a week (0.101.0), so Retained may take longer than two weeks');
  for (const id of ['ha.name.dom7:G', 'ha.circle', 'ha.close', 'kb.scale.C']) assert.equal(state(sim, id), '', id);
  assert.ok(sim.sessions.some((x) => partOf(x, 'piece').from > 0), 'the piece moved on');
  assert.equal(sim.data.lessons.length, 14);
});

test('scenario 2: a fast learner gets new material in every session, on the same day', () => {
  const sim = makeSim({ drills: ALL });
  const done = [];
  for (let i = 0; i < 6; i++) {
    const x = sim.session(30);
    assert.equal(mins(x.s), 30);
    assert.ok(!partOf(x, 'cold'), 'no cold check on the day the skill was practiced');
    assert.ok(techOf(x).some((p) => !stateIn(x.before, p.skill)), 'session ' + i + ' opened nothing new');
    // (the staff block of every lesson goes on where its course stopped: it may come again, src daily)
    for (const p of techOf(x).filter((y) => y.src !== 'daily')) { assert.ok(!done.includes(p.skill), p.skill + ' came twice in one day'); done.push(p.skill); }
  }
  const got = SKILLS.filter((s) => state(sim, s.id) === 'P');
  assert.ok(got.length >= 12, 'Practiced after one day: ' + got.length); // 0.34.0: at most NEW_MAX new skills a lesson
  assert.ok(got.some((s) => s.step === 2) && got.some((s) => s.track === 'ha') && !got.some((s) => s.track === 'rh'), 'no calendar limit');
  assert.ok(Object.values(sim.data.skills).every((r) => r.s !== 'R'), 'nothing is Retained on the first day');
  // too easy closes a block early, so the time goes to the next skill
  assert.equal(adaptBlock(Array(5).fill({ ok: true, fast: true })).act, 'close');
  // the next day the first tries are checked; Retained comes only 4+ days after that
  sim.nextDay();
  const x = sim.session(30);
  assert.ok(partOf(x, 'cold').items.length >= 3);
  assert.ok(Object.values(sim.data.skills).every((r) => r.s !== 'R'));
  assert.ok(partOf(x, 'cold').items.every((it) => sim.data.skills[it.skill].ok === 1));
  sim.nextDay(3);
  sim.session(30);
  assert.ok(Object.values(sim.data.skills).every((r) => r.s !== 'R'), 'three days after the first check is too early');
  sim.nextDay(1);
  sim.session(30);
  assert.ok(Object.values(sim.data.skills).some((r) => r.s === 'R'));
});

test('scenario 3: three sessions in one day', () => {
  const sim = midSim(5);
  const cold = [], tech = [];
  for (const m of [10, 20, 30]) {
    const x = sim.session(m);
    assert.equal(mins(x.s), m);
    assert.ok(techOf(x).length >= 2 && techOf(x).length <= 4, 'keys, staff, hands: ' + techOf(x).length);
    assert.ok(partOf(x, 'piece') && partOf(x, 'piece').ladder && !partOf(x, 'free'), 'a piece lesson, its From the start step is the play-through');
    for (const it of (partOf(x, 'cold') || { items: [] }).items) { assert.ok(!cold.includes(it.skill), 'a second cold check of ' + it.skill + ' on one day'); cold.push(it.skill); }
    for (const p of techOf(x).filter((y) => y.src !== 'daily')) { assert.ok(!tech.includes(p.skill), p.skill + ' came back the same day'); tech.push(p.skill); }
    if (m >= 20) assert.ok(techOf(x).some((p) => !stateIn(x.before, p.skill)), 'new material in every longer session'); // the quick 10 may be the piece and reviews
    sim.t += H; // a break between the sessions
  }
  assert.ok(cold.length >= 3 && tech.length >= 6, cold.length + ' ' + tech.length);
  // a skill practiced today is not due a cold check today, whatever the hour
  for (const id of tech) assert.ok(!coldDue(sim.data.skills[id], Math.floor(sim.t / D) * D + D - 1));
});

test('scenario 4: Shchedryk from the first motif to Performance, led by the piece engine', () => {
  const sim = makeSim({ drills: ALL, song: 'shchedryk', ladder: false });
  sim.runs = 2; // two clean runs of every step
  const first = sim.plan(20);
  const p0 = first.parts.find((p) => p.part === 'piece');
  assert.deepEqual([p0.song, p0.mode, p0.from, p0.to, p0.hands, p0.kind], ['shchedryk', 'n', 0, 1, 'R', 'pattern'], 'the first motif, at once, with nothing Practiced (bars 1-4: right hand alone)');
  assert.ok(first.parts.filter((p) => p.part === 'tech' && p.track !== 'rd').every((p) => p.src === 'piece' && p.why === 'Needed for bars 1–4 of Shchedryk'));
  let at17 = -1, whenP = -1, whenR = -1, checked = 0, shifts = -1, joined = -1;
  for (let day = 0; day < 60 && whenR < 0; day++) {
    const n0 = sim.steps.length;
    const x = sim.session(20, { steps: 2 });
    if (shifts < 0 && techOf(x).some((p) => p.skill === 'kb.shifts' && p.src === 'piece')) shifts = day;
    if (joined < 0 && sim.steps.slice(n0).some((p) => p.kind === 'pair' && p.to === 24)) joined = day;
    const piece = partOf(x, 'piece'), tech = techOf(x);
    assert.ok(piece && piece.song === 'shchedryk' && piece.why.length > 5, 'the piece is never blocked');
    // 0.34.0: the blocks keep the lesson's order (keys, staff, rhythm, hands), whatever prepares the piece
    const SEC = ['notes', 'read', 'rhythm', 'hands'];
    assert.deepEqual(tech.map((p) => SEC.indexOf(p.sec)), tech.map((p) => SEC.indexOf(p.sec)).sort((a, b) => a - b), 'day ' + day);
    if (piece.from >= 20 && piece.to <= 24 && at17 < 0) { // bars 21-24, the high bells: the first bars out of the hand position
      at17 = day;
      // (0.34.0: the keys block follows the Keyboard track every lesson, so Shifts may come on its own way; never pulled early)
      assert.ok(!sim.sessions.slice(0, -1).some((y) => techOf(y).some((p) => p.skill === 'kb.shifts' && p.src === 'piece')), 'Shifts waited for the bars that need it');
      const last = tech.find((p) => p.track === 'kb' && p.src === 'piece');
      if (!isPracticed(x.before ? { skills: x.before } : sim.data, 'kb.shifts')) {
        assert.ok(last, 'a keyboard block prepares bars 21-24');
        assert.ok(['kb.shifts', 'kb.feel.r4'].includes(last.skill), 'on the way to Shifts: ' + last.skill);
        assert.equal(last.why, 'Needed for bars 21–24 of Shchedryk');
      }
    }
    checked += x.changes.filter((c) => c.id === 're.shch.all' && c.cold === true).length;
    if (whenP < 0 && isPracticed(sim.data, 're.shch.all')) whenP = day;
    if (state(sim, 're.shch.all') === 'R') whenR = day;
    sim.nextDay();
  }
  // B♭ and E♭ are pulled forward by the first phrases; eighths and 3/4 are left to him (0.78.0)
  const early = sim.sessions.slice(0, 6).flatMap((x) => techOf(x).filter((p) => p.src === 'piece').map((p) => p.skill));
  for (const id of ['kb.black.10', 'kb.black.3']) assert.ok(early.includes(id), id + ' not pulled: ' + early);
  assert.ok(!sim.sessions.some((x) => techOf(x).some((p) => p.track === 'rh')), 'no rhythm exercise on the whole way');
  // the way through the piece is the piece engine's: patterns, Learn, Recall, joints, two phrases, a section, the piece
  const kinds = sim.steps.map((p) => p.kind);
  for (const k of ['pattern', 'learn', 'recall', 'joint', 'pair', 'section', 'piece', 'check']) assert.ok(kinds.includes(k), k + ' never came: ' + [...new Set(kinds)]);
  assert.ok(kinds.indexOf('learn') < kinds.indexOf('recall') && kinds.indexOf('recall') < kinds.indexOf('section') && kinds.indexOf('section') < kinds.indexOf('piece'));
  assert.ok(sim.steps.some((p) => p.mode === 'p' && p.from === 0 && p.to === 69));
  // Shifts: pulled by bars 21-24 when they begin, or learned before on the Keyboard track's own way (0.34.0)
  const shiftsP = sim.sessions.findIndex((x) => isPracticed({ skills: x.before }, 'kb.shifts'));
  assert.ok(at17 > 0 && ((shifts >= at17 && shifts <= at17 + 2) || (shiftsP >= 0 && shiftsP <= at17 + 1)), 'Shifts when bars 21-24 begin: ' + at17 + ' ' + shifts + ' ' + shiftsP);
  assert.ok(joined > Math.min(...[shifts, shiftsP].filter((v) => v >= 0)), 'Shifts came before bars 21-24 were joined to the rest');
  assert.ok(isPracticed(sim.data, 're.shch.1-12') && isPracticed(sim.data, 're.shch.13-36'));
  assert.ok(whenP >= 10 && checked === 2, 'Performance passed, then its first try of the day held twice: ' + whenP + ' ' + checked);
  assert.ok(whenR - whenP >= 5, 'learned = the first try passes the next day and 4+ days later');
  assert.equal(sim.plan(20).song, 'shchedryk', 'a piece asked for by name stays');
  assert.equal(sim.plan(20, { song: null }).song, 'ode', 'left to the map, a Retained piece makes room for the next one');
  // the same piece with what 0.14.0 can run: Learn only, phrase by phrase, never stuck
  const old = makeSim({ song: 'shchedryk' });
  const seen = [];
  for (let day = 0; day < 14; day++) { const x = old.session(20); const p = partOf(x, 'piece'); assert.equal(p.mode, 'n'); seen.push(p.from); old.nextDay(); }
  assert.deepEqual([...new Set(seen)], [...new Set(seen)].map((_, i) => i * 4), 'phrase by phrase, in order: ' + [...new Set(seen)]);
  assert.ok(new Set(seen).size >= 6);
  assert.ok(pieceNextStep && pieceStep(SHCHEDRYK, old.prog, { now: old.t, drills: ALL }).kind, 'with Recall in the app the piece engine takes over');
});

test('scenario 5: back after a 10-day break', () => {
  const sim = midSim(8);
  const R0 = Object.keys(sim.data.skills).filter((id) => state(sim, id) === 'R');
  assert.ok(R0.length >= 3);
  sim.nextDay(10);
  const snap = JSON.stringify(sim.data);
  const plan = sim.plan(10);
  assert.equal(JSON.stringify(sim.data), snap, 'time alone changes no state, planning writes nothing');
  const cold = plan.parts[0];
  assert.equal(cold.part, 'cold');
  const due = SKILLS.filter((s) => coldDue(sim.data.skills[s.id], sim.t));
  assert.ok(cold.items.every((it) => due.some((s) => s.id === it.skill)));
  assert.ok(due.length > cold.items.length, 'a 1-minute check cannot hold all ' + due.length + ' due skills');
  assert.ok(cold.items.reduce((a, it) => a + it.sec, 0) <= 60 || cold.items.length === 1);
  const frag = fragmentSkills(SONGS.find((s) => s.id === plan.song), plan.parts.find((p) => p.part === 'piece').from, plan.parts.find((p) => p.part === 'piece').to, 'B');
  const inFrag = cold.items.map((it) => frag.includes(it.skill));
  assert.ok(inFrag.lastIndexOf(true) < (inFrag.indexOf(false) < 0 ? 99 : inFrag.indexOf(false)), 'what today\'s bars need is checked first');
  // checks that passed twice wait 14 days: a skill checked 10 days ago for the second time is not asked again
  for (const id of R0) if (sim.data.skills[id].ok === 2 && sim.t - sim.data.skills[id].cold < 14 * D) assert.ok(!cold.items.some((it) => it.skill === id), id);

  // one skill does not hold: it returns to Practiced and goes into this very session
  const lost = cold.items.find((it) => skillOf(it.skill).track !== 're').skill;
  const was = state(sim, lost), okBefore = Object.fromEntries(cold.items.map((it) => [it.skill, sim.data.skills[it.skill].ok || 0]));
  const x = sim.session(10, { cold: (s) => s.id !== lost });
  assert.equal(state(sim, lost) === 'P' || state(sim, lost) === 'R', true);
  assert.ok(x.changes.some((c) => c.id === lost && c.cold === false));
  if (was === 'R') assert.ok(x.changes.some((c) => c.id === lost && c.from === 'R' && c.to === 'P'));
  const block = techOf(x).find((p) => p.skill === lost);
  assert.ok(block && block.src === 'failed' && block.why === 'Missed in the check today', JSON.stringify(techOf(x)));
  assert.equal(sim.data.skills[lost].fail, undefined, 'its series passed again in the block');
  assert.equal(sim.data.skills[lost].ok, 0);
  for (const it of cold.items) if (it.skill !== lost) assert.equal(sim.data.skills[it.skill].ok, okBefore[it.skill] + 1, it.skill);
  // the rest of the due skills come in the next session; nothing checked today is asked twice
  sim.t += H;
  const again = sim.plan(20).parts.find((p) => p.part === 'cold');
  assert.ok(again && again.items.length);
  for (const it of again.items) assert.ok(!cold.items.some((y) => y.skill === it.skill), it.skill);
  // a second check 4+ days after the first one gives Retained
  const sim3 = midSim(3);
  const one = SKILLS.find((k) => (sim3.data.skills[k.id] || {}).ok === 1 && k.check.type === 'tasks');
  sim3.nextDay(10);
  assert.ok(coldDue(sim3.data.skills[one.id], sim3.t));
  sim3.tries(one, true, one.check.cold);
  assert.ok(sim3.sync().some((c) => c.id === one.id && c.to === 'R'));
  // a failed skill that nobody practiced stays first in line for the next session
  const sim2 = midSim(8);
  sim2.nextDay(10);
  const c2 = sim2.plan(10).parts[0];
  const lost2 = c2.items.find((it) => skillOf(it.skill).track !== 're').skill;
  for (const it of c2.items) sim2.tries(skillOf(it.skill), it.skill !== lost2, it.n);
  sim2.sync();
  sim2.nextDay();
  const t2 = sim2.plan(20).parts.filter((p) => p.part === 'tech');
  assert.ok(t2.some((p) => p.skill === lost2 && p.src === 'failed' && p.why === 'Missed in the check yesterday'));
});

// A backup shaped like the exports of 0.4.0 to 0.12.0: schema 1, no `dep`, no skills, song progress per range.
function oldBackup() {
  const data = { v: 1, items: {}, rounds: [], log: [], sessions: [], lessons: [] }, prog = { v: 1, songs: {}, log: [] };
  let t = T0;
  const a = (key, o = {}) => { const e = { t: (t += 5000), kind: key.startsWith('chord') ? 'chord' : 'note', key, mode: 'practice', exp: [[0]], exact: 0, ms: 1700, errs: 0, hints: 0, listens: 0, again: 0, t1: 900, skip: 0, first: 1, wrong: [], keys: [], ...o }; data.log.push(e); const s = (data.items[key] = data.items[key] || { n: 0, first: 0, err: 0, hints: 0, streak: 0, avg: 0, last: 0, box: 0, conf: {} }); s.n++; s.first += e.first; s.last = e.t; };
  const W = [0, 5, 4, 11, 2, 7, 9];
  for (let day = 0; day < 3; day++) {
    t = T0 + day * D;
    for (let i = 0; i < 40; i++) a('note:' + W[i % 7], i % 13 === 5 ? { first: 0, errs: 1, wrong: [5] } : {});
    // F and C in turn, quick and right
    for (let i = 0; i < 8; i++) { a('chord:major:F', { ms: 900 }); a('chord:major:C', { ms: 2200 }); }
    // E♭: wrong, asked again, asked again: mostly dependent repeats
    for (let i = 0; i < 6; i++) { a('chord:major:E♭', { first: 0, errs: 2, ms: 9000 }); a('note:0'); a('chord:major:E♭', { again: 1, ms: 4000 }); a('chord:major:E♭', { ms: 2500 }); }
    for (let i = 0; i < 4; i++) { a('chord:minor:F', i % 2 ? {} : { first: 0, errs: 3 }); a('chord:major:D', { hints: 1, first: 0 }); }
    for (let i = 0; i < 20; i++) data.log.push({ t: (t += 2000), kind: 'note', key: 'pitch:' + (60 + W[i % 7]), mode: 'feel', bpm: 30, step: 0, exp: [[60]], exact: 1, ms: 1150, errs: 0, hints: 0, listens: 0, again: 0, t1: 1150, skip: 0, first: 1, late: 0, wrong: [], keys: [] });
    for (const m of [60, 67, 53, 60, 67, 53]) { a('note:2'); a('staff:' + m, { mode: 'read' }); }
    prog.log.push({ t: (t += 30000), song: 'shchedryk', range: '4-8', hands: 'B', mode: 'notes', tempo: 60, ms: 4000, keys: [], ab: 1, bar: 5, step: 3, steps: 16, errs: 1 });
    for (let i = 0; i < 6; i++) prog.log.push({ t: (t += 30000), song: 'shchedryk', range: '4-8', hands: 'B', ...(day ? { mode: 'notes', hide: false, metro: false } : {}), loop: false, tempo: 100, bpm: 120, ms: 9000, keys: [], errs: i < 2 ? 3 : 0, rhythm: [] });
    data.lessons.push({ t: T0 + day * D, n: day ? 2 : 1, min: 20, passed: !day, ...(day ? { extra: true } : {}), ms: 1200000, blocks: [{ id: 'warm', ms: 180000 }, { id: 'weak', key: 'chord:major:E♭', ms: 240000 }] });
  }
  prog.songs.shchedryk = { last: t, ranges: { '4-8': { last: t, modes: { B: { runs: 18, clean: 12, streak: 4, best: 4, errs: 18, avgMs: 9000, bestTempo: 100, last: t, missed: {} } } } } };
  data.sessions.push({ a: T0, b: T0 + H, ms: H, keys: 900, tasks: 100, runs: 6 });
  return { data, prog };
}

test('scenario 6: an old backup is placed on the map, and nothing else in it changes', () => {
  const { data, prog } = oldBackup();
  const d0 = JSON.stringify(data), p0 = JSON.stringify(prog);
  const now = T0 + 3 * D;
  const changes = seedSkills(data, { prog, songs: SONGS, now });
  const { skills, ...rest } = data;
  assert.equal(JSON.stringify(rest), d0, 'items, log, lessons and sessions are as they were');
  assert.equal(JSON.stringify(prog), p0);
  assert.ok(changes.length > 5);
  // what the log already proves is Practiced, the rest Introduced, nothing Retained
  assert.equal(skillState(data, 'kb.white'), 'P');
  assert.equal(skillState(data, 'kb.landmarks'), 'P');
  assert.equal(skillState(data, 'ha.name.major:F'), 'P');
  assert.equal(skillState(data, 'ha.name.major:E♭'), 'I', 'right only when asked again: not Practiced');
  assert.equal(skillState(data, 'ha.name.minor:F'), 'I');
  assert.equal(skillState(data, 'ha.name.major:D'), 'I');
  assert.equal(skillState(data, 'kb.feel.r4'), 'I', 'By feel at 30 bpm is a start, not the series');
  assert.equal(skillState(data, 'rd.landmarks'), 'I', 'letter buttons, no piano');
  assert.equal(skillState(data, 're.shch.1-12'), 'I', 'clean on the timeline, never from memory');
  assert.equal(skillState(data, 'co.longbass'), 'P', 'both hands over a held bass, clean in a row');
  assert.ok(Object.values(skills).every((r) => r.s === 'I' || r.s === 'P'), 'three days of first tries in the log make nothing Retained');
  // twice changes nothing
  const snap = JSON.stringify(data);
  assert.deepEqual(seedSkills(data, { prog, songs: SONGS, now }), []);
  assert.deepEqual(syncSkills(data, { prog, songs: SONGS, now }), []);
  assert.equal(JSON.stringify(data), snap);

  // the first session after the import
  const s = buildSession({ data, prog, songs: SONGS, minutes: 20, now });
  assert.equal(s.song, 'shchedryk', 'goes on with the piece he played last');
  assert.equal(mins(s), 20);
  everyBlockHasWhy(s);
  for (const p of s.parts.filter((x) => x.part === 'tech')) assert.ok(!/E♭|minor:F|major:D/.test(p.skill), 'free-Practice chords stay out of the mandatory blocks: ' + p.skill);
  const cold = s.parts.find((p) => p.part === 'cold');
  assert.ok(cold && cold.items.every((it) => skillState(data, it.skill) === 'P' && skillOf(it.skill).core), 'the first tries after the import are the first cold checks');
  assert.deepEqual(trackTime(data.lessons, now), { kb: 0, rh: 0, ha: 0, co: 0, re: 0, rd: 0 }, 'old numbered lessons are not map sessions');
  // the map session sits in the same history as the old lessons, marked course 2
  const rec = sessionRecord(s, s.parts.map(() => ({ ms: 60000, n: 4, ok: 3 })), now + 1200000);
  data.lessons.push(rec);
  assert.ok(rec.course === 2 && rec.n === 0 && Number.isFinite(rec.t) && Array.isArray(rec.blocks));
  assert.equal(data.lessons.filter((l) => l.course !== 2).length, 3);
  // from the next day on, first tries count
  let t = now + D;
  for (const pc of [0, 4, 9]) { data.log.push({ t: (t += 4000), kind: 'note', key: 'int:+12', first: 1, ms: 1000 }); data.log.push({ t: (t += 4000), kind: 'note', key: 'note:' + pc, mode: 'session', first: 1, ms: 1300 }); }
  syncSkills(data, { prog, songs: SONGS, now: t });
  assert.equal(data.skills['kb.white'].ok, 1);
});

// ================= rules of the generator =================

test('minutes: every length adds up, sections in the lesson order, the staff in every one', () => {
  for (const m of [10, 15, 20, 30, 45, 60]) {
    const sim = midSim(4);
    const s = sim.plan(m);
    assert.equal(s.min, m);
    assert.equal(mins(s), m, m + ' min: ' + JSON.stringify(s.parts.map((p) => [p.part, p.sec, p.min])));
    // review (first tries), the technique sections in order, the check, the piece lesson last
    const order = s.parts.map((p) => (p.part === 'tech' ? p.sec : p.part));
    const RANK = ['cold', 'notes', 'read', 'hands', 'check', 'piece'];
    assert.deepEqual(order, [...order].sort((a, b) => RANK.indexOf(a) - RANK.indexOf(b)), m + ': ' + order);
    assert.ok(s.parts.at(-1).part === 'piece' && s.parts.at(-1).ladder, 'the piece lesson ends it');
    for (const p of s.parts) assert.ok(p.min >= 1, m + ' ' + p.part + ' ' + p.min);
    if (m >= 15) assert.ok(s.parts.some((p) => p.part === 'check'), m + ': a check without help');
    const old = sim.plan(m, { ladder: false });
    assert.equal(mins(old), m);
    assert.deepEqual(old.parts.slice(-2).map((p) => p.part), ['piece', 'free']);
    everyBlockHasWhy(s);
  }
  // Viktor's example: 3 / 5 / 5 / 3 (the check is one of the five notes minutes), his 5 rhythm minutes go to the piece
  assert.deepEqual(SESSION_PARTS[30], { warm: 3, notes: 4, read: 5, hands: 3, check: 1, piece: 14 });
  for (const [m, p] of Object.entries(SESSION_PARTS)) assert.equal(Object.values(p).reduce((a, b) => a + b, 0), +m);
  assert.equal(midSim(1).plan(25).min, 20, 'an unknown length falls back to 20');
});

test('planning is pure and schedules only drills the app can run', () => {
  const sim = midSim(6, { drills: DRILLS_NOW });
  const snap = JSON.stringify([sim.data, sim.prog]);
  const s = sim.plan(30);
  assert.equal(JSON.stringify([sim.data, sim.prog]), snap);
  for (const p of s.parts.filter((x) => x.part === 'tech')) assert.ok(DRILLS_NOW.includes(p.drill.kind), p.skill + ' ' + p.drill.kind);
  for (const it of s.parts[0].items || []) assert.ok(DRILLS_NOW.includes(it.drill.kind));
  assert.ok(s.parts.filter((p) => p.part === 'piece' || p.part === 'free').every((p) => p.mode === 'n'), 'Recall and Performance come with their thread');
  assert.equal(drillFor(skillOf('ha.change.C-F'), DRILLS_NOW), null);
  assert.equal(drillFor(skillOf('ha.change.C-F'), ALL).kind, 'changes');
  assert.equal(drillFor(skillOf('rh.eighths'), DRILLS_NOW).song, 'dr-eighths');
  assert.equal(drillFor(skillOf('rh.eighths'), ALL).kind, 'patterns');
  assert.equal(drillFor(skillOf('ha.close'), ALL), null, 'inversions: nothing to schedule');
});

test('content order: today\'s bars, failed check, least time this week, then new', () => {
  const sim = midSim(6);
  // give Harmony time this week, Rhythm none: Rhythm is never offered, however long ago
  for (const l of sim.data.lessons) for (const b of l.blocks) if (b.track === 'rh') b.track = 'ha';
  const tt = trackTime(sim.data.lessons, sim.t);
  assert.ok(tt.rh === 0 && tt.ha > 0);
  sim.data.skills['ha.step'].fail = sim.t - D;
  sim.data.log.filter((e) => /^int:[+-][12]$/.test(e.key)).slice(-3).forEach((e) => { e.first = 0; }); // it slipped: not one of those he knows (0.101.0)
  const s = sim.plan(30);
  const tech = s.parts.filter((p) => p.part === 'tech');
  const src = tech.map((p) => p.src);
  assert.ok(src.includes('failed') && tech.find((p) => p.src === 'failed').skill === 'ha.step');
  assert.ok(tech.every((p) => p.track !== 'rh'));
  assert.ok(src.indexOf('piece') < 0 || src.indexOf('piece') === src.lastIndexOf('piece') || src.slice(src.indexOf('piece')).every((x) => x === 'piece'));
  // sessions older than a week do not count
  assert.deepEqual(trackTime(sim.data.lessons, sim.t + 30 * D), { kb: 0, rh: 0, ha: 0, co: 0, re: 0, rd: 0 });
});

test('a new skill opens only while its track has fewer than three open ones', () => {
  const data = { skills: {}, log: [], lessons: [] };
  for (const s of SKILLS.filter((x) => x.step === 1)) data.skills[s.id] = { s: 'P', p: T0, ok: 0, d: Math.floor(T0 / D) };
  const open = ['kb.exact', 'kb.black', 'kb.feel.r4'];
  for (const id of open) data.skills[id] = { s: 'I', i: T0 };
  const s = buildSession({ data, songs: [], minutes: 30, now: T0 + H, drills: ALL });
  const kb = s.parts.filter((p) => p.part === 'tech' && p.track === 'kb');
  assert.ok(kb.length >= 1 && kb.every((p) => open.includes(p.skill)), 'open skills first, no fourth one: ' + kb.map((p) => p.skill));
  // with them Practiced the next new Keyboard skill may come
  for (const id of open) data.skills[id] = { s: 'P', p: T0, ok: 0, d: Math.floor(T0 / D) };
  const s2 = buildSession({ data, songs: [], minutes: 30, now: T0 + H, drills: ALL });
  assert.ok(s2.parts.some((p) => p.part === 'tech' && !data.skills[p.skill]), 'something new opens');
});

test('the piece: the step comes from nextStep, a missing answer falls back, the song can be chosen', () => {
  const sim = midSim(2);
  const step = { mode: 'r', from: 4, to: 6, hands: 'R', why: 'Bar 5 failed in 2 of the last 3 runs', kind: 'loop', bar: 4 };
  const s = sim.plan(20, { nextStep: () => step, song: 'shchedryk', ladder: false });
  const p = s.parts.find((x) => x.part === 'piece');
  assert.deepEqual([p.song, p.mode, p.from, p.to, p.hands, p.why, p.kind, p.bar], ['shchedryk', 'r', 4, 6, 'R', step.why, 'loop', 4]);
  assert.equal(s.parts.find((x) => x.part === 'free').hands, 'R');
  const f = sim.plan(20, { nextStep: () => null, song: 'jingle', ladder: false }).parts.find((x) => x.part === 'piece');
  assert.deepEqual([f.song, f.mode, f.from, f.to], ['jingle', 'n', 0, 4]);
  assert.equal(pickSong({ data: {}, prog: null, songs: SONGS }).id, 'ode');
  assert.equal(pickSong({ data: {}, prog: { log: [{ song: 'wu-walk' }, { song: 'saints' }, { song: 'dr-count' }] }, songs: SONGS }).id, 'saints', 'warm-ups and drills are not the piece');
  // no songs at all: technique only, still the asked minutes
  const none = buildSession({ data: sim.data, songs: [], minutes: 10, now: sim.t, drills: ALL });
  assert.ok(!none.parts.some((x) => x.part === 'piece'));
  assert.equal(mins(none), 10);
  assert.equal(barsText(16, 20), 'bars 17–20');
  assert.equal(barsText(4, 5), 'bar 5');
});

test('a piece ahead of the map pulls its missing skills forward and is not blocked', () => {
  const jingle2 = SONGS.find((s) => s.id === 'jingle2');
  const need = fragmentSkills(jingle2, 0, 4, 'B');
  assert.ok(need.includes('co.pattern') && need.includes('ha.broken'));
  const s = buildSession({ data: {}, songs: SONGS, song: 'jingle2', minutes: 30, now: T0, drills: ALL });
  assert.deepEqual([s.song, s.parts.find((p) => p.part === 'piece').from], ['jingle2', 0]);
  const tech = s.parts.filter((p) => p.part === 'tech');
  assert.deepEqual(tech.filter((p) => p.src === 'piece').map((p) => p.skill), ['kb.landmarks', 'rd.tr.c4'], 'the way to what the bars need starts at the roots (in the lesson order: keys, staff); 0.55.0: the staff comes from pieceNeeds (both hands: a note in each clef)');
  assert.ok(tech.length >= 2 && tech.every((p) => skillOf(p.skill).needs.every((n) => !drillFor(skillOf(n), ALL))), tech.map((p) => p.skill).join());
  // a chord from outside the table that a piece plays is pulled like any other skill
  const data = { skills: Object.fromEntries(SKILLS.map((k) => [k.id, { s: 'P', p: T0, ok: 0, d: Math.floor(T0 / D) }])) };
  const song = { id: 'x', title: 'Test piece', notes: [{ m: 72, t: 0, d: 4, h: 'R', f: 0 }, ...[51, 55, 58].map((m) => ({ m, t: 0, d: 4, h: 'L', f: 0 }))], sigs: [{ t: 0, num: 4, den: 4 }], phrases: [{ name: 'All', from: 0, to: 1 }] };
  const s2 = buildSession({ data, songs: [song], minutes: 10, now: T0 + H, drills: ALL });
  assert.deepEqual(s2.parts.filter((p) => p.part === 'tech' && p.src !== 'review').map((p) => [p.skill, p.title, p.src]), [['ha.name.major:E♭', 'E♭ by name, no help', 'piece']]);
  assert.ok(s2.parts.filter((p) => p.part === 'tech' && p.src === 'review').every((p) => p.why.startsWith('Review')), 'everything else is a review of what is Practiced');
});

test('inside a block: too easy closes, two failures step back, a third goes to the prerequisite', () => {
  const ok = { ok: true, fast: true }, slow = { ok: true, fast: false }, no = { ok: false };
  assert.equal(adaptBlock([ok, ok, ok, ok]).act, 'go');
  assert.equal(adaptBlock([ok, ok, ok, ok, ok]).act, 'close');
  assert.equal(adaptBlock([ok, ok, slow, ok, ok]).act, 'go', 'right but slow is not too easy');
  assert.equal(adaptBlock([ok, { ...ok, dep: ['same'] }, ok, ok, ok]).act, 'go', 'only independent tasks are counted');
  assert.equal(adaptBlock([{ ok: true }], { kind: 'runs' }).act, 'close', 'the first run clean');
  assert.equal(adaptBlock([no, { ok: true }], { kind: 'runs' }).act, 'go');
  assert.deepEqual(adaptBlock([ok, no], { kind: 'runs' }).act, 'go');
  const b1 = adaptBlock([ok, no, no], { kind: 'runs' });
  assert.deepEqual([b1.act, b1.how], ['back', 'slower']);
  assert.equal(adaptBlock([ok, no, no, no], { kind: 'runs' }).act, 'prereq');
  const b2 = adaptBlock([no, no, ok, no, no], { kind: 'runs' });
  assert.deepEqual([b2.act, b2.how], ['back', 'one hand'], 'the second step back is a different one');
  assert.equal(adaptBlock([no, no, ok, no, no], { kind: 'runs', can: ['shorter'] }).how, 'shorter');
  assert.equal(adaptBlock([ok, no, no]).how, 'hint');
  // never more than six repeats of the same thing in a row
  const rep = (n) => Array.from({ length: n }, (_, i) => ({ ok: i % 2 === 0, id: 'bars 1-4' }));
  assert.equal(adaptBlock(rep(5), { kind: 'runs' }).act, 'go');
  assert.equal(adaptBlock([...rep(5), { ok: true, id: 'bars 1-4' }], { kind: 'runs' }).act, 'change');
  // target 80 to 90 %
  assert.equal(adaptBlock([slow, no, slow, slow, no, slow, no, slow, slow, slow].map((r, i) => ({ ...r, id: i }))).act, 'go', '70 %');
  assert.equal(adaptBlock([no, slow, no, slow, slow, no, slow, no, slow, slow].map((r, i) => ({ ...r, id: i }))).act, 'easier', '60 %');
  assert.equal(adaptBlock([no, ...Array(9).fill(slow)].map((r, i) => ({ ...r, id: i }))).act, 'go', '90 %');
  assert.equal(adaptBlock([no, ...Array(10).fill(slow)].map((r, i) => ({ ...r, id: i }))).act, 'harder', 'the last ten all right');
  assert.equal(prereqOf({ skills: { 'kb.cpos': { s: 'P' } } }, skillOf('co.longbass')).id, 'kb.cpos');
  assert.equal(prereqOf({}, skillOf('rh.quarters')).id, 'rh.pulse');
  assert.equal(prereqOf({}, skillOf('rh.pulse')), null);
});

test('summary: three lines, and the record for the history', () => {
  const sim = midSim(3);
  const x = sim.session(20, { pass: (s) => s.track !== 'ha', piece: false });
  const sum = sessionSummary(x.s, x.results, { changes: x.changes, next: sim.plan(20), songs: SONGS });
  assert.deepEqual(Object.keys(sum).filter((k) => k !== 'fresh'), ['good', 'bad', 'next']); // + fresh (0.34.0): what was new
  assert.match(sum.good, /\d+ of \d+/);
  assert.match(sum.bad, /\d+ of \d+/);
  assert.match(sum.next, /^Next time: /);
  for (const line of Object.values(sum)) assert.ok(line.length > 8 && line.length < 110 && !line.includes('undefined'), line);
  const fine = sessionSummary(x.s, x.results.map((r) => ({ ...r, ok: r.n })), {});
  assert.equal(fine.bad, 'Nothing fell behind today');
  assert.equal(fine.next, 'Next time: pick a piece in Songs');
  // the record
  const rec = x.rec;
  assert.deepEqual([rec.course, rec.n, rec.min], [2, 0, 20]);
  assert.equal(rec.blocks.length, x.s.parts.length);
  assert.equal(rec.ms, x.results.reduce((a, r) => a + r.ms, 0));
  const tb = rec.blocks.find((b) => b.id === 'tech');
  assert.ok(tb.skill && tb.track && tb.text && tb.ms > 0);
  assert.ok(rec.blocks.find((b) => b.id === 'piece').range.includes('-'));
  assert.ok(Array.isArray(rec.blocks.find((b) => b.id === 'cold').skills));
  const tt = trackTime([rec], sim.t);
  assert.ok(tt.re > 0 && tt[tb.track] > 0);
});

// Viktor 2026-12-11: every bar of Shchedryk played with the notes shown (Learn, and Rhythm at 30 %), nothing from
// memory yet. The session asked for bars 1-4 from memory (the plan's next step) and then bars 1-16 without stops and
// without hints, which he had never played without the notes.
test('the play-through at the end only has bars passed from memory; before that, today\'s bars in Learn', () => {
  const sim = makeSim({ drills: ALL });
  for (let k = 0; k < 3; k++) sim.run('shchedryk', 0, 16, { mode: 'notes' });
  sim.run('shchedryk', 12, 16, { mode: 'rhythm', tempo: 30 });
  const s = buildSession({ data: sim.data, prog: sim.prog, songs: SONGS, song: SHCHEDRYK, minutes: 10, now: sim.t, drills: ALL, nextStep: pieceNextStep, ladder: false });
  const piece = s.parts.find((p) => p.part === 'piece'), free = s.parts.find((p) => p.part === 'free');
  // 0.23.0 (Viktor, 2026-12-11): the first step from memory is two bars of the phrase, not the whole phrase
  assert.deepEqual([piece.mode, piece.from, piece.to], ['c', 0, 2], piece.why);
  assert.deepEqual([free.mode, free.from, free.to], ['n', 0, 2], 'nothing passed from memory: Learn of today\'s bars, not Performance of ' + barsText(free.from, free.to));
  sim.run('shchedryk', 0, 4, { mode: 'recall' }); sim.run('shchedryk', 0, 4, { mode: 'recall' });
  const f2 = buildSession({ data: sim.data, prog: sim.prog, songs: SONGS, song: SHCHEDRYK, minutes: 10, now: sim.t, drills: ALL, nextStep: pieceNextStep, ladder: false }).parts.find((p) => p.part === 'free');
  assert.deepEqual([f2.mode, f2.from, f2.to], ['p', 0, 4], 'bars 1-4 passed from memory: those without stops');
});

// ---- 0.55.0 (thread G): the main piece, pieceNeeds in the sections, the lean lesson ----
import { SHCHEDRYK as SHCH } from '../js/songs/shchedryk.js';
import { pickSong as pickS } from '../js/engine/generator.js';
import { needSkills } from '../js/engine/needs.js';
import { pieceNeeds } from '../js/engine/needs.js';

test('main piece: chosen piece comes before the piece played last; unknown id falls back; Songs only can be chosen', () => {
  const ode = SONGS.find((s) => s.id === 'ode') || SONGS.find((s) => !s.warm && !s.drill && s.id !== 'shchedryk');
  const other = SONGS.find((s) => !s.warm && !s.drill && s.id !== ode.id);
  const prog = { log: [{ t: T0 - H, song: other.id }] };
  assert.equal(pickS({ data: {}, prog, songs: SONGS }).id, other.id, 'default: the piece played last');
  assert.equal(pickS({ data: {}, prog, songs: SONGS, main: ode.id }).id, ode.id, 'his choice');
  assert.equal(pickS({ data: {}, prog, songs: SONGS, main: 'no-such' }).id, other.id, 'not found: as before');
  assert.equal(pickS({ data: {}, prog, songs: SONGS, main: ode.id, song: other.id }).id, other.id, 'a piece asked for outright wins');
  const only = { ...ode, id: 'solo', songOnly: true };
  assert.equal(pickS({ data: {}, prog, songs: SONGS, main: only }).id, 'solo', 'a Songs only piece given as an object');
});

test('pieceNeeds feeds the sections: reading and keys get the skills the bars need, with an example from the piece', () => {
  const ns = needSkills(pieceNeeds(SHCH, 12, 16), SHCH);
  const ids = ns.map((x) => x.id);
  for (const id of ['rd.acc', 'rd.oct', 'rd.two', 'rd.ivl', 'rd.ivl.w', 'rd.chords', 'kb.shifts.bass']) assert.ok(ids.includes(id), id);
  assert.match(ns.find((x) => x.id === 'rd.ivl.w').eg, /E♭3 \+ C4 is a major 6th/);
  assert.match(ns.find((x) => x.id === 'rd.ivl').eg, /G3 \+ D4 is a perfect 5th/);
  const s = buildSession({ data: {}, songs: [SHCH], song: 'shchedryk', minutes: 30, now: T0, drills: ALL });
  const read = s.parts.find((p) => p.part === 'tech' && p.sec === 'read');
  assert.equal(read.src, 'piece');
  assert.match(read.why, /^Needed for .* of /);
});

test('lean lesson: a piece he chose has the piece and at most three more sections, one new idea', () => {
  const data = { skills: Object.fromEntries(SKILLS.filter((k) => k.step <= 1).map((k) => [k.id, { s: 'P', p: T0 - 2 * D, ok: 0, d: Math.floor(T0 / D) - 2 }])) };
  const base = { data, songs: SONGS, minutes: 45, now: T0, drills: ALL };
  const plain = buildSession({ ...base });
  const lean = buildSession({ ...base, main: plain.song });
  const sections = (x) => x.parts.filter((p) => p.part !== 'piece').length;
  assert.ok(sections(lean) <= 3, 'the piece and three more: ' + lean.parts.map((p) => p.part + ':' + (p.sec || '')).join());
  assert.ok(sections(plain) > sections(lean), 'the usual lesson has more sections: ' + sections(plain));
  assert.equal(lean.parts.filter((p) => p.part === 'piece').length, 1);
  const total = (x) => x.parts.reduce((a, p) => a + p.min, 0);
  assert.equal(total(lean), total(plain), 'the minutes of the dropped sections go to the piece');
  const fresh = lean.parts.filter((p) => p.part === 'tech' && p.src === 'new').length;
  assert.ok(fresh <= 1, 'one new idea');
  // without his choice nothing changes: same as before
  assert.deepEqual(buildSession({ ...base, main: null }).parts.map((p) => p.part), plain.parts.map((p) => p.part));
});

// lessons check of 0.107.2, finding 4: the Today end screen named the first plan's bars, not the ones played
test('the session record and its summary name the bars that were really played', async () => {
  const { playedText, sessionSummary, sessionRecord } = await import('../js/engine/generator.js');
  assert.equal(playedText([[56, 60], [23, 25]]), 'bars 24–25, 57–60');
  assert.equal(playedText([[24, 25], [24, 25]]), 'bar 25');
  assert.equal(playedText([[0, 4], [2, 8]]), 'bars 1–8');
  const session = { t: 1, min: 10, parts: [{ part: 'piece', song: 's', mode: 'n', from: 56, to: 60, hands: 'B', min: 6, played: playedText([[56, 60], [23, 25]]) }] };
  const results = [{ ms: 60000, n: 3, ok: 3 }];
  assert.match(sessionSummary(session, results, { songs: [{ id: 's', title: 'Shchedryk (arr.)' }] }).good, /Shchedryk, bars 24–25, 57–60: 3 of 3 tries clean/);
  assert.equal(sessionRecord(session, results, 2).blocks[0].played, 'bars 24–25, 57–60');
});
