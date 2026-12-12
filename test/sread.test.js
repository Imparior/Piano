// Staff course (0.31.0): help stages per note, units, reading drills, the skill map and Today sessions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';

const seeded = (s) => () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
const DAY = 86400000, T0 = Date.UTC(2026, 11, 12, 15);
const day = (t) => E.dayOf(t, 0);

// A learner who answers each task right with probability p (1 = always): plays rounds of a unit like the app does.
function playRound(data, unit, { p = 1, now = T0, rnd = seeded(7), n = null, check = false } = {}) {
  const u = E.srUnit(unit), drill = E.SR_DRILLS.includes(u.kind);
  const R = { tasks: [], day: day(now), check, help: !check && drill && E.srDrillHelp(data, u.kind), helpLeft: 0, streak: 0 };
  const total = n || (drill ? E.SREAD.DRILL_N : check ? 3 : E.SREAD.ROUND), res = [];
  let t = now;
  const own = () => res.filter((r) => !(r.dep && r.dep.length)).length;
  while (drill && !check ? own() < total && res.length < E.SREAD.DRILL_MAX : res.length < total) {
    const task = E.srNext(data, unit, R, rnd);
    assert.ok(task && task.kind, 'a task every time: ' + unit);
    R.tasks.push(task);
    t += 3000;
    const ok = rnd() < p;
    const att = E.srAttempt({ t: task, now: t, ms: 1500, errs: ok ? 0 : 1, wrong: ok ? [] : [E.srKeys(task)[0] + 2] });
    E.logAttempt(data, att);
    E.srAnswer(data, task, { ok, day: day(t), now: t, R });
    res.push({ ok: ok && task.hl >= 3, dep: att.dep || [], task });
  }
  const f = E.srFinish(data, unit, res, t);
  if (f.entry) E.logAttempt(data, f.entry);
  return { res, t, f };
}
const sync = (data, now) => E.syncSkills(data, { now, tzMin: 0 });

test('every unit has a map row, the Staff course is its drill, and each unit gives tasks from nothing and from everything known', () => {
  for (const u of E.SR_UNITS) {
    const s = E.skillOf(u.skill);
    assert.ok(s && s.track === 'rd', u.id + ' ' + u.skill);
    assert.deepEqual(E.drillFor(s, E.DRILLS_ALL), { kind: 'sread', unit: u.id });
    for (const data of [E.emptyData(), (() => { const d = E.emptyData(), st = E.srState(d); for (const x of E.SR_UNITS) for (const m of x.notes || []) st.n[E.nkOf(x.clef, m)] = { lv: 6, row: 0, bad: [] }; return d; })()]) {
      const R = { tasks: [], day: 1 }, rnd = seeded(3);
      for (let i = 0; i < 30; i++) {
        const t = E.srNext(data, u.id, R, rnd);
        assert.ok(t && E.srKeys(t).length && E.srKey(t), u.id + ' task ' + i + ' ' + JSON.stringify(t));
        assert.match(E.srKey(t), /^[a-z][a-z0-9]*:\S{1,60}$/, 'log key fits the store');
        R.tasks.push(t);
      }
    }
  }
});

test('a new note: shown with its name and key, then the name only, then alone; one note with help at a time', () => {
  const data = E.emptyData(), R = { tasks: [], day: day(T0) }, rnd = seeded(1);
  const seen = [];
  for (let i = 0; i < 40; i++) {
    const t = E.srNext(data, 't1', R, rnd);
    R.tasks.push(t);
    seen.push(t.nk + ':' + t.hl);
    if (i === 0) assert.deepEqual([t.nk, t.hl, !!t.teach, !!t.intro], ['t60', 1, true, true], 'C4 first, taught');
    // no second new note while another one still needs help
    const helped = Object.entries(E.srState(data).n).filter(([, r]) => r.lv && r.lv < 3).length;
    assert.ok(helped <= 1, 'one note with help at a time: ' + JSON.stringify(E.srState(data).n));
    E.srAnswer(data, t, { ok: true, day: day(T0), now: T0 + i * 1000, R });
  }
  const st = E.srState(data);
  assert.ok(E.srLevel(st, 't60') >= 4 && E.srLevel(st, 't62') >= 3 && E.srLevel(st, 't64') >= 1, JSON.stringify(st.n));
  assert.ok(seen.indexOf('t62:1') > seen.lastIndexOf('t60:2', seen.indexOf('t62:1')), 'D4 comes after C4 stands on its own: ' + seen.join(' '));
  assert.ok(!seen.slice(20).some((x, i, a) => i && x === a[i - 1] && !x.startsWith('undefined')), 'no note twice in a row once the unit waits: ' + seen.join(' '));
  for (const [a, b] of seen.slice(1).map((x, i) => [seen[i], x])) if (a.startsWith('t62') && b.startsWith('t62')) assert.ok(false, 'D4 twice in a row: ' + seen.join(' '));
});

test('help comes back after misses and fades again', () => {
  const data = E.emptyData(), st = E.srState(data);
  for (const m of [60, 62, 64]) st.n['t' + m] = { lv: 4, row: 0, bad: [] };
  const t = { kind: 'note', nk: 't64', m: 64, clef: 'treble', hl: 3 };
  E.srAnswer(data, t, { ok: false, day: 1 });
  assert.equal(st.n.t64.tmp, 2, 'a miss shows the name next time');
  const R = { tasks: [], day: 1 };
  let shown = null;
  for (let i = 0; i < 20 && !shown; i++) { const x = E.srNext(data, 't1', R, seeded(i + 2)); R.tasks.push(x); if (x.nk === 't64') shown = x; }
  assert.equal(shown && shown.hl, 2, 'E4 asked again with its name');
  E.srAnswer(data, t, { ok: false, day: 1 });
  assert.equal(st.n.t64.lv, 3, 'two misses of the last three: one stage back');
  E.srAnswer(data, { ...t, hl: 2 }, { ok: true, day: 1 });
  assert.equal(st.n.t64.tmp, undefined, 'one right answer with the name takes the name away again');
  assert.equal(st.n.t64.row, 0, 'but a helped answer does not count toward the next stage');
  E.srAnswer(data, t, { ok: true, day: 1 }); E.srAnswer(data, t, { ok: true, day: 1 });
  assert.equal(st.n.t64.lv, 4, 'two right on its own: among the others again');
  // never below level 2 from misses
  st.n.t65 = { lv: 2, row: 0, bad: [] };
  for (let i = 0; i < 6; i++) E.srAnswer(data, { kind: 'note', nk: 't65', m: 65, clef: 'treble', hl: 2 }, { ok: false, day: 1 });
  assert.equal(st.n.t65.lv, 2);
});

test('lines, then a check on a later day: level 6, or back to level 3', () => {
  const data = E.emptyData(), st = E.srState(data);
  for (const m of [60, 62, 64]) st.n['t' + m] = { lv: 4, row: 0, bad: [] };
  st.n.t62.lv = 5;
  const R = { tasks: [], day: 10 };
  let line = null;
  for (let i = 0; i < 30 && !line; i++) { const t = E.srNext(data, 't1', R, seeded(i + 1)); R.tasks.push(t); if (t.kind === 'line') line = t; }
  assert.ok(line && line.focus === 't62' && line.notes.some((x) => x.m === 62), 'a level-5 note comes inside a line');
  E.srAnswer(data, line, { ok: true, day: 10 }); E.srAnswer(data, line, { ok: true, day: 10 });
  assert.equal(st.n.t62.w, 10, 'two clean lines: waits for another day');
  const same = { tasks: [], day: 10 };
  for (let i = 0; i < 12; i++) { const t = E.srNext(data, 't1', same, seeded(i + 9)); same.tasks.push(t); assert.ok(!t.check, 'no check on the same day'); }
  const next = { tasks: [], day: 11 }, c = E.srNext(data, 't1', next, seeded(4));
  assert.deepEqual([c.nk, c.check, c.hl], ['t62', true, 3], 'the next day starts with the check, no help');
  E.srAnswer(data, c, { ok: true, day: 11 });
  assert.equal(st.n.t62.lv, 6);
  st.n.t64 = { lv: 5, row: 0, bad: [], w: 10 };
  E.srAnswer(data, { kind: 'note', nk: 't64', m: 64, clef: 'treble', hl: 3, check: true }, { ok: false, day: 11 });
  assert.equal(st.n.t64.lv, 3, 'a missed check: back on its own, with lines and a check again');
});

test('hinted answers never make a skill Practiced; answers without help do', () => {
  const data = E.emptyData();
  // ten taught and named answers on C4 D4 E4
  let t = T0;
  for (let i = 0; i < 12; i++) {
    const m = [60, 62, 64][i % 3];
    t += 4000;
    E.logAttempt(data, E.srAttempt({ t: { kind: 'note', nk: 't' + m, m, clef: 'treble', hl: 1 + (i % 2) }, now: t, ms: 900 }));
  }
  sync(data, t);
  assert.equal(E.skillState(data, 'rd.tr.c4'), 'I', 'introduced, not Practiced');
  for (let i = 0; i < 6; i++) { const m = [60, 62, 64][i % 3]; t += 4000; E.logAttempt(data, E.srAttempt({ t: { kind: 'note', nk: 't' + m, m, clef: 'treble', hl: 3 }, now: t, ms: 1800 })); }
  sync(data, t);
  assert.equal(E.skillState(data, 'rd.tr.c4'), 'P');
  const entry = data.log[data.log.length - 1];
  assert.equal(entry.mode, 'sread'); assert.equal(entry.hl, 3); assert.equal(entry.dep, undefined);
  assert.deepEqual(data.log[0].dep, ['teach']); assert.deepEqual(data.log[1].dep, ['hint']);
});

test('a new user goes through the treble units in order, no dead ends; Practiced on the map, checked a day later', () => {
  const data = E.emptyData();
  let now = T0;
  const order = [];
  for (let d = 0; d < 12; d++) {
    for (let r = 0; r < 4; r++) {
      sync(data, now);
      const ready = (id) => E.skillReady(data, E.skillOf(id));
      const unit = E.srCurrent(data, { skillState: (id) => E.skillState(data, id), ready });
      if (!order.includes(unit)) order.push(unit);
      ({ t: now } = playRound(data, unit, { now, rnd: seeded(d * 10 + r + 1) }));
    }
    now += DAY;
  }
  sync(data, now);
  for (const id of ['rd.tr.c4', 'rd.tr.fg', 'rd.tr.five', 'rd.dir', 'rd.tr.c5', 'rd.move', 'rd.steps']) assert.ok(E.isPracticed(data, id), id + ' ' + order.join(' '));
  assert.deepEqual(order.slice(0, 2), ['t1', 't2'], 'treble first, in order: ' + order.join(' '));
  // C4 to G4 mixed is Practiced from the answers of the first two units: never taught again
  for (const [a, b] of [['t1', 't4'], ['t2', 't4'], ['t4', 't5'], ['t5', 'b1']]) assert.ok(order.indexOf(a) < order.indexOf(b), a + ' before ' + b + ': ' + order.join(' '));
  const st = E.srState(data);
  assert.ok(Object.values(st.n).some((r) => r.lv === 6), 'some notes passed their check a day later');
  assert.ok(order.includes('b1'), 'the bass clef came after the treble: ' + order.join(' '));
});

test('an uneven learner (60 % right) keeps getting tasks, help comes back, and nothing becomes Practiced by luck', () => {
  const data = E.emptyData();
  let now = T0, helped = 0, total = 0;
  for (let d = 0; d < 5; d++) {
    for (let r = 0; r < 3; r++) {
      const { res, t } = playRound(data, 't1', { p: 0.6, now, rnd: seeded(d * 7 + r + 3) });
      now = t; total += res.length; helped += res.filter((x) => x.dep.length).length;
    }
    now += DAY;
  }
  sync(data, now);
  assert.ok(helped / total > 0.2, 'help keeps coming back: ' + helped + ' of ' + total);
  const st = E.srState(data);
  assert.ok(Object.values(st.n).every((r) => r.lv >= 1 && r.lv <= 6), JSON.stringify(st.n));
  // 9 of 10 without help is far from a 60 % learner
  assert.ok(!E.isPracticed(data, 'rd.tr.five'));
});

test('stats he already has: good independent piano answers start a note at level 4; a Practiced unit at level 6', () => {
  const data = E.emptyData();
  let t = T0;
  for (let i = 0; i < 6; i++) for (const m of [60, 62]) { t += 3000; E.logAttempt(data, E.phraseAttempt({ id: 'staff:' + m, notes: [m], res: { ms: 1500, errs: 0, per: [1500] }, step: 0, now: t })); }
  for (let i = 0; i < 6; i++) { t += 3000; E.logAttempt(data, { t, kind: 'note', key: 'staff:64', mode: 'read', first: 1, ms: 900 }); } // letter buttons: not on the piano
  const placed = E.srSeed(data, { practiced: (id) => id === 'rd.bs.f3' });
  const st = E.srState(data);
  assert.equal(E.srLevel(st, 't60'), 4); assert.equal(E.srLevel(st, 't62'), 4);
  assert.equal(E.srLevel(st, 't64'), 0, 'letter buttons do not skip the piano');
  assert.equal(E.srLevel(st, 'b55'), 6, 'a Practiced unit is not taught again');
  assert.ok(placed.length >= 3);
  // the course does not introduce the placed notes again
  const R = { tasks: [], day: day(t) }, t1 = E.srNext(data, 't1', R, seeded(2));
  assert.deepEqual([t1.nk, t1.hl], ['t64', 1], 'E4 is the first new note');
  assert.deepEqual(E.srSeed(data, {}), [], 'seeding again changes nothing');
});

test('reading drills: higher / lower, step / skip / repeat, chords, accidentals, key signatures; help fades; series on the map', () => {
  const data = E.emptyData(), st = E.srState(data);
  for (const m of [60, 62, 64, 65, 67, 69, 71, 72]) st.n['t' + m] = { lv: 4, row: 0, bad: [] };
  const R = { tasks: [], day: 1, help: true, helpLeft: 0, streak: 0 }, rnd = seeded(5);
  const ans = new Set(), what = new Set();
  for (let i = 0; i < 60; i++) { const t = E.srNext(data, 'r1', R, rnd); R.tasks.push(t); ans.add(t.ans); assert.equal(t.ans, E.srSteps(t.a.m, t.b.m) > 0 ? 'up' : E.srSteps(t.a.m, t.b.m) < 0 ? 'down' : 'same'); }
  assert.deepEqual([...ans].sort(), ['down', 'same', 'up']);
  const M = { tasks: [], day: 1 };
  for (let i = 0; i < 60; i++) { const t = E.srNext(data, 'r2', M, rnd); M.tasks.push(t); what.add(t.what); assert.ok(Math.abs(E.srSteps(t.a.m, t.b.m)) <= 2); }
  assert.deepEqual([...what].sort(), ['repeat', 'skip', 'step']);
  // help: on at first, off after three right, back after a miss
  const H = { tasks: [], day: 1, help: true, helpLeft: 0, streak: 0 };
  const t = E.srNext(data, 'r1', H, rnd);
  assert.equal(t.hl, 2);
  for (let i = 0; i < 3; i++) E.srAnswer(data, t, { ok: true, R: H });
  assert.equal(H.help, false);
  E.srAnswer(data, t, { ok: false, R: H });
  assert.equal(H.help, true);
  E.srAnswer(data, t, { ok: true, R: H }); E.srAnswer(data, t, { ok: true, R: H });
  assert.equal(H.help, false, 'two right after the miss');
  const ks = E.srNext(data, 'ks', { tasks: [], day: 1 }, seeded(9));
  assert.ok(ks.key === 'G' ? [60, 62, 64, 66, 67, 69, 72, 78].includes(ks.m) : [60, 62, 64, 67, 69, 70, 72].includes(ks.m), JSON.stringify(ks));
  for (let i = 0; i < 30; i++) { const a = E.srNext(data, 'ac', { tasks: [], day: 1 }, seeded(i + 1)); assert.ok(a.ms.length && a.names.length === a.ms.length); }
  // a drill round of 10 right without help: the map row is Practiced
  const d2 = E.emptyData(), s2 = E.srState(d2);
  for (const m of [60, 62, 64, 65, 67]) s2.n['t' + m] = { lv: 4, row: 0, bad: [] };
  s2.k.dir = { n: 1, best: 1, hist: [1] }; // a round already went well: no help at the start
  const { f } = playRound(d2, 'r1', { now: T0 });
  assert.deepEqual([f.entry.key, f.entry.n, f.entry.ok], ['sread:dir', 10, 10]);
  for (const id of ['rd.tr.c4', 'rd.tr.fg']) d2.skills = { ...(d2.skills || {}), [id]: { s: 'P', i: T0, p: T0, t: T0 } };
  sync(d2, T0 + 60000);
  assert.equal(E.skillState(d2, 'rd.dir'), 'P');
});

test('Today: a Reading block every day with the Staff course, minutes taken from the piece', () => {
  const songs = [{ id: 'ode', title: 'Ode to Joy', bpm: 100, ts: [4, 4], notes: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ m: 64 + (i % 3), t: i, d: 1, h: 'R' })), phrases: [{ from: 0, to: 2 }] }];
  for (const min of [10, 20, 30]) {
    const data = E.emptyData();
    const ses = E.buildSession({ data, prog: E.emptyProgress(), songs, minutes: min, now: T0, tzMin: 0, drills: E.DRILLS_ALL });
    const rd = ses.parts.filter((p) => p.track === 'rd');
    assert.equal(rd.length, 1, min + ' min: one Reading block ' + JSON.stringify(ses.parts.map((p) => p.part + ':' + (p.skill || p.song))));
    assert.deepEqual(rd[0].drill, { kind: 'sread', unit: 't1' });
    assert.equal(ses.parts.reduce((a, p) => a + p.min, 0), min, 'the minutes add up');
    const runs = E.partRuns(rd[0], { data, songs });
    assert.deepEqual(runs[0], { type: 'sread', unit: 't1' });
  }
  // a Reading skill Practiced today already: the course moves on to the next unit
  const data = E.emptyData();
  data.skills = { 'rd.tr.c4': { s: 'P', i: T0 - DAY, p: T0 - DAY, t: T0 - DAY, d: day(T0) } };
  const ses = E.buildSession({ data, prog: E.emptyProgress(), songs, minutes: 20, now: T0, tzMin: 0, drills: E.DRILLS_ALL });
  assert.equal(ses.parts.find((p) => p.track === 'rd' && p.part === 'tech').skill, 'rd.tr.fg');
});

test('backup and restore keep the course: the higher stage per note wins, explanations kept', () => {
  const a = { v: 1, n: { t60: { lv: 3, row: 1, bad: [] }, t62: { lv: 5, row: 0, bad: [], w: 4 } }, intro: { staff: 10 }, k: { dir: { n: 2, best: 0.8, hist: [] } } };
  const b = { v: 1, n: { t60: { lv: 4, row: 0, bad: [] }, x: { lv: 6 } }, intro: { staff: 5, bass: 9 }, k: {} };
  const m = E.mergeSread(a, b);
  assert.equal(m.n.t60.lv, 4); assert.equal(m.n.t62.w, 4); assert.equal(m.n.x, undefined);
  assert.deepEqual(m.intro, { staff: 5, bass: 9 }); assert.equal(m.k.dir.n, 2);
  const local = E.emptyData(); local.sread = a;
  const inc = E.emptyData(); inc.sread = b;
  const r = E.mergeData(local, inc);
  assert.equal(r.data.sread.n.t60.lv, 4, 'Restore merges the course');
});

test('wrong key words: steps on the staff, octave, black keys', () => {
  assert.equal(E.srWrongText(62, 64), 'One step too high: you played E4, the note is D4');
  assert.equal(E.srWrongText(64, 60), '2 steps too low: you played C4, the note is E4');
  assert.equal(E.srWrongText(60, 72), 'An octave too high: you played C5, the note is C4');
  assert.match(E.srWrongText(65, 66), /You played F♯4\. The note is F4/);
});
