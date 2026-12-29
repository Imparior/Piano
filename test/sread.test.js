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
  const R = { tasks: [], day: day(now), check, help: !check && drill && E.srDrillHelp(data, E.srDK(u)), helpLeft: 0, streak: 0 };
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
  assert.equal(E.srWrongText(61, 62, 'D♭4'), 'You played D4. The note is D♭4'); // as the staff writes it, not C♯4
});

// ---------- 0.41.3: the range of Shchedryk ----------
test('Shchedryk range: G5 A5 in the treble clef, D4 E4 F4 and F2 E2 in the bass clef, each its own unit and map row', () => {
  const by = (id) => E.srUnit(id);
  assert.deepEqual(by('t6').notes, [79, 81]); assert.equal(by('t6').clef, 'treble');
  assert.deepEqual(by('b4').notes, [62, 64, 65]); assert.equal(by('b4').clef, 'bass');
  assert.deepEqual(by('b5').notes, [41, 40]); assert.equal(by('b5').clef, 'bass');
  const order = E.SR_UNITS.map((u) => u.id);
  assert.ok(order.indexOf('t6') > order.indexOf('t5') && order.indexOf('b4') > order.indexOf('b3') && order.indexOf('b5') > order.indexOf('b4') && order.indexOf('km') > order.indexOf('ks'));
  // a new note is taught first, with its name and its key, like every note before it
  const data = E.emptyData(), R = { tasks: [], day: 1 };
  const t = E.srNext(data, 'b4', R, seeded(2));
  assert.deepEqual([t.nk, t.hl, !!t.teach, t.clef], ['b62', 1, true, 'bass']);
  // the five notes of the treble clef above F5 and the bass-clef notes are known to the course
  for (const m of [79, 81]) assert.equal(E.srKnown({ n: { ['t' + m]: { lv: 3 } } }, 'treble', 3).length, 1);
  for (const m of [62, 64, 65, 41, 40]) assert.equal(E.srKnown({ n: { ['b' + m]: { lv: 3 } } }, 'bass', 3).length, 1);
});

test('bass-clef notes above middle C have their own attempt key, so the treble clef cannot pass the bass row', () => {
  assert.equal(E.staffKey('bass', 62), 'bstaff:62'); assert.equal(E.staffKey('treble', 62), 'staff:62');
  assert.equal(E.staffKey('bass', 60), 'staff:60', 'middle C keeps the shared key (b1 and the landmarks)');
  assert.equal(E.staffKey('bass', 41), 'staff:41');
  assert.deepEqual(E.skillOf('rd.bs.up').check.keys, ['bstaff:62', 'bstaff:64', 'bstaff:65']);
  const t = E.srNext(E.emptyData(), 'b4', { tasks: [], day: 1 }, seeded(2));
  assert.equal(E.srKey(t), 'bstaff:62');
  // treble answers on D4 never reach the bass row
  const data = E.emptyData(); let now = T0;
  for (let i = 0; i < 12; i++) for (const m of [62, 64, 65]) E.logAttempt(data, { t: (now += 4000), kind: 'note', key: 'staff:' + m, mode: 'sread', hl: 3, first: 1, ms: 900, errs: 0, exp: [[m]], keys: [] });
  sync(data, now);
  assert.notEqual(E.skillState(data, 'rd.bs.up'), 'P');
  // a seeded learner reaches Practiced by playing the unit
  const d2 = E.emptyData(); now = T0;
  for (let r = 0; r < 14; r++) { now = playRound(d2, 'b4', { now: now + DAY * (r % 2), rnd: seeded(r + 1) }).t; }
  sync(d2, now);
  const st = E.srState(d2);
  assert.ok([62, 64, 65].every((m) => (st.n['b' + m] || {}).lv >= 3), 'all three notes stand on their own');
});

test('Staff course: a learner plays every new unit through; each gives tasks inside the staff and the keyboard', () => {
  for (const id of ['t6', 'b4', 'b5', 'iv', 'iw', 'km']) {
    const data = E.emptyData(); let now = T0;
    for (const x of E.SR_UNITS) for (const m of x.notes || []) E.srState(data).n[E.nkOf(x.clef, m)] = { lv: 6, row: 0, bad: [] };
    for (let r = 0; r < 3; r++) now = playRound(data, id, { now, rnd: seeded(r + 4) }).t;
    sync(data, now);
    assert.ok(E.skillState(data, E.srUnit(id).skill) !== '', id + ' introduced at least');
  }
});

test('intervals by number: 2nd to 5th, then 6th to octave, up and down, both clefs, never outside the keyboard', () => {
  const data = E.emptyData(); for (const x of E.SR_UNITS) for (const m of x.notes || []) E.srState(data).n[E.nkOf(x.clef, m)] = { lv: 6, row: 0, bad: [] };
  const R = { tasks: [], day: 1 }, rnd = seeded(11), seen = { 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0 }, dirs = new Set(), clefs = new Set();
  for (const [unit, lo, hi] of [['iv', 2, 5], ['iw', 6, 8]]) {
    R.tasks = [];
    for (let i = 0; i < 80; i++) {
      const t = E.srNext(data, unit, R, rnd);
      assert.equal(t.kind, 'move'); assert.equal(t.what, 'interval');
      assert.ok(t.n >= lo && t.n <= hi, unit + ' ' + t.n);
      assert.equal(Math.abs(t.b.m - t.a.m) > 0, true);
      assert.equal(Math.abs(E.srSteps(t.a.m, t.b.m)), t.n - 1, 'white keys apart = number - 1');
      assert.ok(t.b.m >= 36 && t.b.m <= 83 && t.a.m >= 36 && t.a.m <= 83);
      seen[t.n]++; dirs.add(t.up); clefs.add(t.clef); R.tasks.push(t);
    }
  }
  for (const n of [2, 3, 4, 5, 6, 7, 8]) assert.ok(seen[n] > 0, 'interval ' + n + ' comes');
  assert.deepEqual([...dirs].sort(), [false, true]); assert.deepEqual([...clefs].sort(), ['bass', 'treble']);
  // their rounds count for their own rows, not for Step, skip or repeat
  const d2 = E.emptyData(); const f = playRound(d2, 'iv', { rnd: seeded(5) }).f;
  assert.equal(f.entry.key, 'sread:ivl'); assert.equal(E.srDrillHelp(d2, 'move'), true);
  assert.deepEqual(E.skillOf('rd.ivl').check.keys, ['sread:ivl']); assert.deepEqual(E.skillOf('rd.ivl.w').check.keys, ['sread:ivlw']);
});

test('minor key signatures: G minor (B♭, E♭) and D minor (B♭), the written note and the key played', () => {
  const data = E.emptyData(), R = { tasks: [], day: 1 }, rnd = seeded(8), keys = new Set(), names = new Set();
  for (let i = 0; i < 80; i++) {
    const t = E.srNext(data, 'km', R, rnd); R.tasks.push(t);
    assert.equal(t.kind, 'keysig'); keys.add(t.key);
    const K = E.SR_KEYS[t.key];
    if (t.shown !== t.m) { assert.ok(K.alt.includes(t.shown)); assert.equal(t.m, t.shown - 1); names.add(t.name.replace(/\d/, '')); } else assert.ok(!K.alt.includes(t.shown));
    assert.ok(E.srKey(t).startsWith('skey:' + t.key));
  }
  assert.deepEqual([...keys].sort(), ['Dm', 'Gm']);
  assert.deepEqual([...names].sort(), ['B♭', 'E♭']);
  assert.equal(E.SR_KEYS.Dm.alt.length, 1);
  // the major keys of the old unit are unchanged
  const R2 = { tasks: [], day: 1 }, k2 = new Set();
  for (let i = 0; i < 40; i++) { const t = E.srNext(data, 'ks', R2, rnd); R2.tasks.push(t); k2.add(t.key); }
  assert.deepEqual([...k2].sort(), ['F', 'G']);
  const f = playRound(E.emptyData(), 'km', { rnd: seeded(2) }).f; assert.equal(f.entry.key, 'sread:keymin');
});

test('Octaves and Two staves: the same note name in 2-3 octaves, a treble and a bass note at once; own rows and series', () => {
  const data = E.emptyData(), rnd = seeded(11), R = { tasks: [], day: 1 }, counts = new Set(), clefs = new Set();
  for (let i = 0; i < 60; i++) {
    const t = E.srNext(data, 'oc', R, rnd); R.tasks.push(t);
    assert.equal(t.kind, 'octs'); assert.ok(t.ms.length >= 2 && t.ms.length <= 3);
    assert.ok(t.ms.every((m) => (m - t.ms[0]) % 12 === 0 && m >= 40 && m <= 81), 'one note name, white keys in range ' + t.ms);
    assert.equal(new Set(t.ms).size, t.ms.length); counts.add(t.ms.length);
    assert.deepEqual(E.srKeys(t), t.ms); assert.match(E.srKey(t), /^soct:/);
  }
  assert.deepEqual([...counts].sort(), [2, 3]);
  const R2 = { tasks: [], day: 1 };
  for (let i = 0; i < 40; i++) {
    const t = E.srNext(data, 'tw', R2, rnd); R2.tasks.push(t);
    assert.equal(t.kind, 'two'); assert.equal(t.parts.length, 2);
    const tr = t.parts.find((p) => p.clef === 'treble'), bs = t.parts.find((p) => p.clef === 'bass');
    assert.ok(tr && bs && tr.m !== bs.m); assert.ok(E.srKeys(t).length === 2 && E.srKey(t).startsWith('stwo:')); clefs.add(tr.m > bs.m);
    const a = E.srAttempt({ t, now: 1, ms: 900 }); assert.equal(a.kind, 'chord'); assert.deepEqual(a.exp, [t.ms]);
  }
  assert.deepEqual([...clefs], [true]);
  assert.equal(playRound(E.emptyData(), 'oc').f.entry.key, 'sread:oct'); assert.equal(playRound(E.emptyData(), 'tw').f.entry.key, 'sread:two');
  assert.deepEqual(E.skillOf('rd.oct').check.keys, ['sread:oct']); assert.deepEqual(E.skillOf('rd.two').check.keys, ['sread:two']);
  assert.deepEqual(E.skillOf('rd.oct').needs, ['rd.grand']);
});

// A small piece: RH E4 F4 G4 A4 on beats 1-4 of bar 1; LH C3 G2 in bar 2.
const mini = () => ({ id: 'mini', title: 'Mini', bpm: 90, sigs: [{ t: 0, num: 4, den: 4 }], phrases: [], notes: [64, 65, 67, 69].map((m, i) => ({ m, t: i, d: 1, h: 'R', f: 0 })).concat([{ m: 48, t: 4, d: 2, h: 'L', f: 0 }, { m: 43, t: 6, d: 2, h: 'L', f: 0 }, { m: 61, t: 7, d: 1, h: 'R', f: 0 }]) });

test('Notes from your piece: the pool takes missed, hinted and slow notes of the right staff, never black keys', () => {
  const s = mini(), bs = E.bars(s);
  const T = { notes: [{ at: 1, midi: 65, n: 3, of: 5 }, { at: 4, midi: 48, n: 2, of: 5 }], hesBeats: [{ at: 2, bar: 0, beat: 3, n: 2 }, { at: 7, bar: 1, beat: 4, n: 4 }], hintSpots: [{ bar: 0, beat: 4, n: 1 }, { bar: 1, beat: 3, n: 5 }] };
  const p = E.srPiecePool(s, T, bs);
  const by = Object.fromEntries(p.notes.map((o) => [o.clef[0] + o.m, o.w]));
  assert.deepEqual(by, { t65: 3, b48: 2, t67: 2, t69: 1, b43: 5 }); // C#4 (61) is a black key: left out
  assert.equal(p.notes[0].m, 43); assert.equal(p.song, 'mini');
  assert.deepEqual(E.srPiecePool(s, null, bs).notes, []);
});

test('Notes from your piece: single notes and new short lines, never in the piece\'s order, results are drill answers', () => {
  const data = E.emptyData(), pool = [{ m: 65, clef: 'treble', w: 3 }, { m: 67, clef: 'treble', w: 2 }, { m: 69, clef: 'treble', w: 1 }, { m: 48, clef: 'bass', w: 1 }];
  const u = E.srUnit('pc'); assert.equal(u.kind, 'piece'); assert.ok(!E.SR_UNITS.includes(u));
  const R = { tasks: [], day: 1, pool }, rnd = seeded(5), lines = [], singles = [];
  for (let i = 0; i < 40; i++) {
    const t = E.srNext(data, 'pc', R, rnd); R.tasks.push(t);
    assert.ok(E.srKeys(t).length && E.srKey(t));
    if (t.kind === 'line') { assert.equal(i % 4, 3); lines.push(t); } else { assert.equal(t.kind, 'grand'); singles.push(t); assert.ok(pool.some((o) => o.m === t.m && o.clef === t.clef)); }
  }
  assert.ok(lines.length >= 8 && singles.length > lines.length);
  for (const l of lines) {
    const ms = l.notes.map((x) => x.m);
    assert.ok(ms.length >= 3 && ms.length <= 4 && new Set(ms).size === ms.length && l.clef === 'treble');
    assert.ok(!ms.every((m, j) => !j || m > ms[j - 1]) && !ms.every((m, j) => !j || m < ms[j - 1]), 'not a run up or down: ' + ms);
  }
  assert.ok(new Set(lines.map((l) => l.notes.map((x) => x.m).join())).size > 3, 'lines vary');
  // a round logs a drill entry of its own and moves no note stage
  const f = playRound(data, 'pc', { rnd: seeded(2), n: 6 });
  assert.equal(f.f.entry.key, 'sread:piece');
});

test('Today: the Reading block ends with the notes of the piece, only when it has some', () => {
  const song = mini(), mk = (poolOf) => E.buildSession({ data: E.emptyData(), songs: [song], song, minutes: 20, now: T0, tzMin: 0, drills: E.DRILLS_ALL, ...(poolOf ? { poolOf } : {}) });
  const none = mk(null).parts.find((p) => p.sec === 'read'), has = mk(() => ({ song: 'mini', notes: [{ m: 65, clef: 'treble', w: 2 }] })).parts.find((p) => p.sec === 'read');
  assert.ok(none && has && !none.pool && has.pool.length === 1);
  const runs = E.partRuns(has, { data: E.emptyData(), songs: [song] }), last = runs[runs.length - 1];
  assert.deepEqual([last.type, last.unit, last.pool.length], ['sread', 'pc', 1]);
  assert.ok(runs.length > 1 && runs[0].unit !== 'pc');
  assert.ok(!E.partRuns(none, { data: E.emptyData(), songs: [song] }).some((r) => r.unit === 'pc'));
});
