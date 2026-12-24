import test from 'node:test';
import assert from 'node:assert/strict';
import { SKILLS, TRACKS, SERIES, COLD_GAP, DRILLS_NOW, skillOf, allSkills, skillState, isPracticed, skillReady, waitsFor, coldDue, syncSkills, seedSkills, fragmentSkills, evidenceIndex, skillUnits, seriesPass } from '../js/engine/skills.js';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';
import { LESSON_SONGS, WARMUPS, DRILLS } from '../js/songs/lessonsongs.js';

const SONGS = [SHCHEDRYK, ...LESSON_SONGS, ...WARMUPS, ...DRILLS];
const H = 3600000, D = 24 * H;
const T0 = Date.UTC(2027, 0, 4, 15); // a Monday afternoon, UTC
const empty = () => ({ v: 2, items: {}, rounds: [], log: [], sessions: [], lessons: [] });
const eprog = () => ({ v: 2, songs: {}, log: [] });
// one task attempt, shaped like stats.js attemptEntry (schema 2: `dep` only when dependent)
const att = (t, key, o = {}) => ({ t, kind: 'note', key, mode: 'practice', ms: 1200, errs: o.first === 0 ? 1 : 0, hints: 0, again: 0, skip: 0, first: 1, wrong: [], keys: [], ...o });
// attempts on `keys` in turn with a neutral task in between, so none is "the same as the one before"
function series(data, t, keys, count, o = {}) {
  for (let i = 0; i < count; i++) {
    data.log.push(att(t + i * 8000, 'int:+12'));
    data.log.push(att(t + i * 8000 + 4000, keys[i % keys.length], typeof o === 'function' ? o(i) : o));
  }
  return t + count * 8000;
}
const feelRound = (data, t, step, bpm, miss = 0) => { for (let i = 0; i < 20; i++) data.log.push({ t: t + i * 1000, kind: 'note', key: 'pitch:' + (60 + (i % 7)), mode: 'feel', bpm, step, ms: 700, first: i < miss ? 0 : 1, again: 0 }); };
const drill = (data, t, key, o = {}) => data.log.push({ t, kind: 'drill', key, bpm: 60, n: 8, ok: 8, ...o });
const MODE = { notes: 'n', rhythm: 'r', recall: 'c', perf: 'p' };
// one song run: the raw log entry plus the per-bar summaries of the schema 2 contract
function run(prog, t, song, from, to, o = {}) {
  const r = { t, song, range: from + '-' + to, hands: 'B', mode: 'notes', errs: 0, tempo: 100, ...o };
  prog.log.push(r);
  const s = (prog.songs[song] = prog.songs[song] || { last: 0, ranges: {}, bars: {} });
  if (r.ab && !r.errs) return;
  for (let b = from; b < to; b++) {
    const m = (((s.bars[b] = s.bars[b] || {})[r.hands] = s.bars[b][r.hands] || {})[MODE[r.mode]] = s.bars[b][r.hands][MODE[r.mode]] || { runs: 0, clean: 0, errs: 0, streak: 0, last: 0 });
    m.runs++; m.errs += r.errs; m.last = t;
    if (!r.errs && !r.ab && !r.hint) { m.clean++; m.streak++; } else m.streak = 0;
  }
}
const sync = (data, now, o = {}) => syncSkills(data, { songs: SONGS, now, ...o });
const WHITE = [0, 2, 4, 5, 7, 9, 11].map((pc) => 'note:' + pc);

test('map: six tracks, five steps, ids and prerequisites are sound', () => {
  assert.equal(TRACKS.length, 6);
  assert.ok(SKILLS.length >= 80 && SKILLS.length <= 125, 'about 80-125 skills (0.24.1: + Moves, Chords by feel; 0.31.0: + the Staff course rows; 0.41.3: + the Shchedryk range rows), got ' + SKILLS.length);
  const ids = new Set(SKILLS.map((s) => s.id));
  assert.equal(ids.size, SKILLS.length);
  for (const s of SKILLS) {
    assert.ok(TRACKS.some((t) => t.id === s.track), s.id);
    assert.ok(s.step >= 1 && s.step <= 5, s.id);
    assert.ok(s.title && s.check && s.check.type, s.id);
    for (const n of s.needs) {
      assert.ok(ids.has(n), s.id + ' needs unknown ' + n);
      assert.ok(skillOf(n).step <= s.step, s.id + ' needs a later step: ' + n);
    }
  }
  for (const t of TRACKS) for (let step = 1; step <= 5; step++) assert.ok(SKILLS.some((s) => s.track === t.id && s.step === step), t.id + ' step ' + step);
  // no cycles
  const depth = (id, seen = []) => { assert.ok(!seen.includes(id), 'cycle at ' + id); return 1 + Math.max(0, ...skillOf(id).needs.map((n) => depth(n, [...seen, id]))); };
  for (const s of SKILLS) depth(s.id);
});

test('map: Reading blocks nothing, steps do not gate each other, the old course order is fixed', () => {
  for (const s of SKILLS) if (s.track !== 'rd') for (const n of s.needs) assert.notEqual(skillOf(n).track, 'rd', s.id + ' waits for Reading');
  const step = (id) => skillOf(id).step;
  // eighths, 3/4, B♭ and E♭ come at step 2, with Shchedryk bars 1-16, not in lessons 11 and 21
  for (const id of ['rh.eighths', 'rh.34', 'kb.black.10', 'kb.black.3', 're.shch.1-12']) assert.equal(step(id), 2, id);
  // G7 after C, F, G, Am and the changes between them; the first chain is C-F-G-C, without G7
  assert.equal(step('ha.name.dom7:G'), 4);
  assert.ok(!skillOf('ha.chain.CFGC').needs.includes('ha.name.dom7:G'));
  for (const c of ['major:C', 'major:F', 'major:G', 'minor:A']) { assert.equal(step('ha.shape.' + c), 2); assert.equal(step('ha.name.' + c), 3); assert.ok(skillOf('ha.name.dom7:G').needs.includes('ha.name.' + c)); }
  assert.equal(step('ha.circle'), 4);
  assert.ok(skillOf('ha.circle').needs.includes('ha.name.minor:D'));
  assert.equal(step('ha.close'), 5); // inversions last, and nothing trains them yet
  assert.equal(skillOf('ha.close').check.type, 'later');
  // the dependencies named in the plan
  assert.deepEqual(skillOf('co.longbass').needs, ['kb.cpos']); // no rhythm row is a prerequisite (0.78.0)
  assert.ok(skillOf('ha.triad').needs.includes('ha.skip'));
  for (const n of ['kb.shifts.bass', 'ha.name.major:C', 'ha.name.major:G']) assert.ok(skillOf('ha.change.C-G').needs.includes(n), n);
  assert.ok(skillOf('co.chord1').needs.includes('co.longbass') && skillOf('co.chord1').needs.some((n) => n.startsWith('ha.change.')));
  assert.ok(!skillOf('ha.broken').needs.includes('rh.eighths'));
  // a step 2 skill can open while step 1 skills of the same track are not done: only its own prerequisites count
  const data = { skills: { 'kb.landmarks': { s: 'P' }, 'kb.white': { s: 'P' } } };
  assert.ok(skillReady(data, skillOf('kb.black.10')));
  assert.ok(!isPracticed(data, 'kb.cpos'));
  assert.deepEqual(waitsFor(data, skillOf('kb.feel.r4')).map((s) => s.id), ['kb.cpos']);
});

test('map: every skill the app can train today has a drill of a known kind', () => {
  const now = SKILLS.filter((s) => s.drills.some((d) => DRILLS_NOW.includes(d.kind)));
  assert.ok(now.length >= 30, 'drillable in 0.14.0: ' + now.length);
  for (const s of SKILLS) for (const d of s.drills) if (d.kind === 'song') assert.ok(SONGS.some((x) => x.id === d.song) || d.song.startsWith('wu-circle'), s.id + ' drill song ' + d.song);
});

test('Introduced on the first try, Practiced only by the control series', () => {
  const data = empty();
  data.log.push(att(T0, 'note:0', { hints: 1, first: 0, dep: ['hint'] }));
  assert.deepEqual(sync(data, T0 + 1000).map((c) => [c.id, c.to]), [['kb.landmarks', 'I'], ['kb.white', 'I']]);
  // one success is not mastery
  data.log.push(att(T0 + 5000, 'note:5'));
  sync(data, T0 + 6000);
  assert.equal(skillState(data, 'kb.white'), 'I');
  // 9 of 10 first try, median under 2 s
  const end = series(data, T0 + 10000, WHITE, 10, (i) => (i === 3 ? { first: 0 } : {}));
  const ch = sync(data, end);
  assert.ok(ch.some((c) => c.id === 'kb.white' && c.from === 'I' && c.to === 'P'));
  assert.equal(data.skills['kb.white'].p, data.log[data.log.length - 1].t);
});

test('note series: 8 of 10 or a slow median do not pass', () => {
  let data = empty();
  series(data, T0, WHITE, 10, (i) => (i === 3 || i === 6 ? { first: 0 } : {}));
  sync(data, T0 + D);
  assert.equal(skillState(data, 'kb.white'), 'I');
  data = empty();
  series(data, T0, WHITE, 10, { ms: 2600 }); // right but slow: accuracy counts, speed does not
  sync(data, T0 + D);
  assert.equal(skillState(data, 'kb.white'), 'I');
  series(data, T0 + H, WHITE, 10, { ms: 1500 });
  sync(data, T0 + D);
  assert.equal(skillState(data, 'kb.white'), 'P');
});

test('dependent attempts never count: retry, same task, hint, teaching repeats', () => {
  for (const dep of ['again', 'same', 'hint', 'teach']) {
    const data = empty();
    series(data, T0, WHITE, 10, { dep: [dep] });
    sync(data, T0 + D);
    assert.equal(skillState(data, 'kb.white'), 'I', dep);
  }
  // entries from before schema 2 carry no `dep`: the old flags and "same key as the one before" stand in
  const data = empty();
  for (let i = 0; i < 12; i++) data.log.push(att(T0 + i * 3000, 'chord:major:C', { kind: 'chord' })); // C twelve times in a row
  sync(data, T0 + D);
  assert.equal(skillState(data, 'ha.name.major:C'), 'I');
  const d2 = empty();
  series(d2, T0, ['chord:major:C'], 6, { again: 1 });
  series(d2, T0 + H, ['chord:major:C'], 6, { hints: 1 });
  series(d2, T0 + 2 * H, ['chord:major:C'], 6, { listens: 1 });
  sync(d2, T0 + D);
  assert.equal(skillState(d2, 'ha.name.major:C'), 'I');
});

test('chord by name: 5 of 6 mixed, each under 3 s; tones and shape: three right in a row, repeats allowed', () => {
  const data = empty();
  series(data, T0, ['chord:major:C'], 3, { dep: ['teach'] });
  sync(data, T0 + H);
  assert.equal(skillState(data, 'ha.shape.major:C'), 'P');
  assert.equal(skillState(data, 'ha.name.major:C'), 'I');
  series(data, T0 + H, ['chord:major:C'], 6, (i) => (i === 5 ? { ms: 3400 } : { ms: 1800 })); // one of the right ones took 3.4 s
  sync(data, T0 + 2 * H);
  assert.equal(skillState(data, 'ha.name.major:C'), 'I');
  series(data, T0 + 2 * H, ['chord:major:C@3', 'chord:major:C@4'], 6, (i) => (i === 0 ? { first: 0 } : { ms: 1800 })); // exact-octave reps feed the same chord
  sync(data, T0 + 3 * H);
  assert.equal(skillState(data, 'ha.name.major:C'), 'P');
});

test('By feel: a round of 20 with at most one miss at 60 bpm', () => {
  const data = empty();
  feelRound(data, T0, 0, 40, 0);
  feelRound(data, T0 + H, 0, 60, 2);
  sync(data, T0 + 2 * H);
  assert.equal(skillState(data, 'kb.feel.r4'), 'I');
  feelRound(data, T0 + 2 * H, 0, 60, 1);
  sync(data, T0 + 3 * H);
  assert.equal(skillState(data, 'kb.feel.r4'), 'P');
  assert.equal(skillState(data, 'kb.feel.l3'), ''); // another step of the ladder
  assert.equal(skillState(data, 'kb.exact'), ''); // By feel attempts are not Notes Classic attempts
});

test('chord change: 7 of 8 on the beat at 60 bpm, each direction on its own', () => {
  const data = empty();
  drill(data, T0, 'change:C>G', { ok: 7 });
  sync(data, T0 + H);
  assert.equal(skillState(data, 'ha.change.C-G'), 'I');
  drill(data, T0 + H, 'change:G>C', { ok: 6 });
  sync(data, T0 + 2 * H);
  assert.equal(skillState(data, 'ha.change.C-G'), 'I');
  drill(data, T0 + 2 * H, 'change:G>C', { ok: 8, bpm: 50 }); // too slow
  sync(data, T0 + 3 * H);
  assert.equal(skillState(data, 'ha.change.C-G'), 'I');
  drill(data, T0 + 3 * H, 'change:G>C', { ok: 7 });
  sync(data, T0 + 4 * H);
  assert.equal(skillState(data, 'ha.change.C-G'), 'P');
});

test('rhythm pattern: two different patterns in a row at 85 % on the beat', () => {
  const data = empty();
  const p = (t, id, ok) => drill(data, t, 'pat:' + id, { n: 20, ok, tags: ['eighths'] });
  p(T0, 'a', 18); p(T0 + 1000, 'a', 19);
  sync(data, T0 + H);
  assert.equal(skillState(data, 'rh.eighths'), 'I', 'the same pattern twice');
  p(T0 + H, 'b', 16); // 80 %
  sync(data, T0 + 2 * H);
  assert.equal(skillState(data, 'rh.eighths'), 'I');
  p(T0 + 2 * H, 'c', 17); p(T0 + 2 * H + 1000, 'a', 17);
  sync(data, T0 + 3 * H);
  assert.equal(skillState(data, 'rh.eighths'), 'P');
  // until Rhythm patterns exists, two Rhythm passes of the drill song in a row stand in
  const d2 = empty(), prog = eprog();
  run(prog, T0, 'dr-eighths', 0, 4, { hands: 'R', mode: 'rhythm', pass: 1, errs: 2 });
  run(prog, T0 + 1000, 'dr-eighths', 0, 4, { hands: 'R', mode: 'rhythm', pass: 1, errs: 1 });
  sync(d2, T0 + H, { prog });
  assert.equal(skillState(d2, 'rh.eighths'), 'P');
});

test('fragment from memory: two clean Recall runs in a row without Hint, read per bar', () => {
  const data = empty(), prog = eprog();
  for (let i = 0; i < 5; i++) run(prog, T0 + i * 60000, 'shchedryk', 0, 12); // clean on the timeline is not "from memory"
  sync(data, T0 + H, { prog });
  assert.equal(skillState(data, 're.shch.1-12'), 'I');
  for (const [a, b] of [[0, 6], [6, 12]]) { run(prog, T0 + H + a * 1000, 'shchedryk', a, b, { mode: 'recall' }); run(prog, T0 + H + a * 1000 + 500, 'shchedryk', a, b, { mode: 'recall', hint: 1 }); }
  sync(data, T0 + 2 * H, { prog });
  assert.equal(skillState(data, 're.shch.1-12'), 'I', 'a run with a Hint breaks the row');
  for (const [a, b] of [[0, 6], [6, 12]]) for (let i = 0; i < 2; i++) run(prog, T0 + 2 * H + a * 1000 + i, 'shchedryk', a, b, { mode: 'recall' });
  sync(data, T0 + 3 * H, { prog });
  assert.equal(skillState(data, 're.shch.1-12'), 'P', 'two halves, two clean each: every bar has its row');
});

test('fragment in rhythm: two passes at 70 % tempo; piece: Performance without stops', () => {
  const data = empty(), prog = eprog();
  run(prog, T0, 'shchedryk', 0, 12, { mode: 'rhythm', pass: 1, tempo: 60 });
  run(prog, T0 + 1000, 'shchedryk', 0, 12, { mode: 'rhythm', pass: 1, tempo: 70 });
  sync(data, T0 + H, { prog });
  assert.equal(skillState(data, 're.shch.rhythm12'), 'I');
  run(prog, T0 + H, 'shchedryk', 0, 12, { mode: 'rhythm', pass: 1, tempo: 80 });
  sync(data, T0 + 2 * H, { prog });
  assert.equal(skillState(data, 're.shch.rhythm12'), 'P');
  const perf = (t, o) => run(prog, t, 'shchedryk', 0, 69, { mode: 'perf', pass: 1, tempo: 80, notes: 0.95, stops: 0, errs: 3, ...o });
  perf(T0 + 2 * H, { stops: 1 }); sync(data, T0 + 3 * H, { prog });
  assert.equal(skillState(data, 're.shch.all'), 'I');
  perf(T0 + 3 * H, { notes: 0.85 }); sync(data, T0 + 4 * H, { prog });
  assert.equal(skillState(data, 're.shch.all'), 'I');
  perf(T0 + 4 * H, { tempo: 70 }); sync(data, T0 + 5 * H, { prog });
  assert.equal(skillState(data, 're.shch.all'), 'I');
  perf(T0 + 5 * H, {}); sync(data, T0 + 6 * H, { prog });
  assert.equal(skillState(data, 're.shch.all'), 'P');
});

test('coordination is read from the piece: two clean both-hands runs of bars with a long bass', () => {
  const data = empty(), prog = eprog();
  run(prog, T0, 'shchedryk', 4, 5, { hands: 'R' });
  run(prog, T0 + 1000, 'shchedryk', 4, 5);
  sync(data, T0 + H, { prog });
  assert.equal(skillState(data, 'co.longbass'), 'I');
  run(prog, T0 + H, 'shchedryk', 4, 5);
  sync(data, T0 + 2 * H, { prog });
  assert.equal(skillState(data, 'co.longbass'), 'P');
  assert.equal(skillState(data, 'co.bassbar'), '', 'bar 5 holds one bass note');
});

const practiced = (data, t) => { const end = series(data, t, WHITE, 10); sync(data, end); return end; };

test('Retained: the first try of a later day, twice: the next day and 4+ days after that', () => {
  const data = empty();
  practiced(data, T0);
  assert.equal(skillState(data, 'kb.white'), 'P');
  series(data, T0 + 2 * H, WHITE, 3); // more right answers the same day prove nothing
  sync(data, T0 + 3 * H);
  assert.equal(data.skills['kb.white'].ok, 0);
  assert.ok(!coldDue(data.skills['kb.white'], T0 + 3 * H));
  assert.ok(coldDue(data.skills['kb.white'], T0 + D));
  series(data, T0 + D, WHITE, 3);
  let ch = sync(data, T0 + D + H);
  assert.deepEqual(ch.filter((c) => c.id === 'kb.white').map((c) => c.cold), [true]);
  assert.equal(skillState(data, 'kb.white'), 'P');
  assert.ok(!coldDue(data.skills['kb.white'], T0 + D + 2 * H), 'one cold check per skill per day');
  series(data, T0 + 3 * D, WHITE, 3); // two days later: too early for the second check
  sync(data, T0 + 3 * D + H);
  assert.equal(data.skills['kb.white'].ok, 1);
  assert.ok(!coldDue(data.skills['kb.white'], T0 + 4 * D));
  assert.ok(coldDue(data.skills['kb.white'], T0 + 5 * D));
  series(data, T0 + 6 * D, WHITE, 3);
  ch = sync(data, T0 + 6 * D + H);
  assert.ok(ch.some((c) => c.id === 'kb.white' && c.to === 'R'));
  assert.equal(skillState(data, 'kb.white'), 'R');
  // then the checks thin out: 14 days, then 30
  assert.ok(!coldDue(data.skills['kb.white'], T0 + 19 * D));
  assert.ok(coldDue(data.skills['kb.white'], T0 + 20 * D));
  series(data, T0 + 21 * D, WHITE, 3);
  sync(data, T0 + 21 * D + H);
  assert.equal(data.skills['kb.white'].ok, 3);
  assert.ok(!coldDue(data.skills['kb.white'], T0 + 50 * D));
  assert.ok(coldDue(data.skills['kb.white'], T0 + 51 * D));
  assert.deepEqual(COLD_GAP, [1, 4, 14, 30]);
});

test('a failed cold check returns the skill to Practiced and asks for the series again', () => {
  const data = empty();
  practiced(data, T0);
  series(data, T0 + D, WHITE, 3);
  series(data, T0 + 5 * D, WHITE, 3);
  sync(data, T0 + 5 * D + H);
  assert.equal(skillState(data, 'kb.white'), 'R');
  // 14 days later the first try of the day is wrong; the right answers after it do not repair the check
  let t = T0 + 19 * D;
  data.log.push(att(t, 'note:9', { first: 0 }));
  data.log.push(att(t + 4000, 'note:9', { dep: ['again'] }));
  series(data, t + 8000, WHITE, 3);
  let ch = sync(data, t + H);
  assert.ok(ch.some((c) => c.id === 'kb.white' && c.cold === false));
  assert.ok(ch.some((c) => c.id === 'kb.white' && c.from === 'R' && c.to === 'P'));
  assert.equal(skillState(data, 'kb.white'), 'P');
  assert.equal(data.skills['kb.white'].fail, t);
  assert.ok(isPracticed(data, 'kb.white'), 'what it opened stays open');
  assert.ok(!coldDue(data.skills['kb.white'], t + D), 'no cold check while it waits for its series');
  // the series again clears the mark; cold checks start over on a later day
  t = series(data, t + 2 * H, WHITE, 10);
  sync(data, t);
  assert.equal(data.skills['kb.white'].fail, undefined);
  assert.equal(data.skills['kb.white'].ok, 0);
  assert.ok(coldDue(data.skills['kb.white'], t + D));
});

test('sync is repeatable and seeding from history gives Practiced at most', () => {
  const data = empty();
  for (let d = 0; d < 8; d++) series(data, T0 + d * D, WHITE, 10); // eight days of clean first tries
  const before = JSON.stringify(data.log);
  seedSkills(data, { songs: SONGS, now: T0 + 8 * D });
  assert.equal(skillState(data, 'kb.white'), 'P');
  assert.equal(data.skills['kb.white'].ok, 0);
  assert.ok(Object.values(data.skills).every((r) => r.s !== 'R'));
  const snap = JSON.stringify(data.skills);
  assert.deepEqual(seedSkills(data, { songs: SONGS, now: T0 + 8 * D }), []);
  assert.deepEqual(sync(data, T0 + 8 * D + H), []);
  assert.equal(JSON.stringify(data.skills), snap);
  assert.equal(JSON.stringify(data.log), before);
  // from now on cold checks count
  series(data, T0 + 9 * D, WHITE, 3);
  sync(data, T0 + 9 * D + H);
  assert.equal(data.skills['kb.white'].ok, 1);
});

test('chords from free Practice get a skill of their own, outside the mandatory map', () => {
  const data = empty();
  series(data, T0, ['chord:major:E♭', 'chord:minor:F', 'chord:major:D'], 18, { kind: 'chord', ms: 2000 });
  sync(data, T0 + H);
  for (const k of ['major:E♭', 'minor:F', 'major:D']) {
    const s = allSkills(data, SONGS).find((x) => x.id === 'ha.name.' + k);
    assert.ok(s && s.core === false, k);
    assert.equal(skillState(data, s.id), 'P');
  }
  assert.equal(skillOf('ha.name.major:E♭').title, 'E♭ by name, no help');
  assert.equal(skillOf('ha.name.minor:F').title, 'Fm by name, no help');
  assert.ok(SKILLS.every((s) => s.core));
  assert.equal(skillOf('nope'), null);
});

test('what a fragment needs is read from its notes', () => {
  // Shchedryk (Viktor's arrangement): bars 1-4 right hand alone, the bass walks down in bars 5-8, the run up in 25-28
  assert.deepEqual(fragmentSkills(SHCHEDRYK, 0, 4, 'B'), ['kb.black.10', 'rh.34', 'rh.shch', 'rh.quarters', 'rh.eighths']);
  assert.deepEqual(fragmentSkills(SHCHEDRYK, 4, 8, 'B'), ['kb.black.3', 'kb.black.10', 'rh.34', 'rh.shch', 'rh.quarters', 'rh.eighths', 'rh.whole', 'co.longbass', 'co.bassbar']);
  assert.ok(fragmentSkills(SHCHEDRYK, 20, 24, 'B').includes('kb.shifts'), 'bars 21-24 leave the hand position');
  assert.ok(fragmentSkills(SHCHEDRYK, 24, 28, 'B').includes('kb.black.6'), 'F♯ in the run up');
  assert.ok(!fragmentSkills(SHCHEDRYK, 0, 12, 'B').includes('kb.shifts'));
  assert.deepEqual(fragmentSkills(SHCHEDRYK, 0, 4, 'R'), ['kb.black.10', 'rh.34', 'rh.shch', 'rh.quarters', 'rh.eighths']);
  const ode2 = LESSON_SONGS.find((s) => s.id === 'ode2'), jingle2 = LESSON_SONGS.find((s) => s.id === 'jingle2');
  const o = fragmentSkills(ode2, 0, 4, 'B');
  assert.ok(o.includes('co.chord1') && o.includes('ha.name.major:C'));
  assert.ok(fragmentSkills(jingle2, 0, 4, 'B').includes('co.pattern'));
  assert.ok(fragmentSkills(DRILLS.find((s) => s.id === 'dr-rests'), 0, 4, 'R').includes('rh.rests'));
  for (const s of SONGS) for (const id of fragmentSkills(s, 0, 4, 'B')) assert.ok(skillOf(id), s.id + ': ' + id);
});

test('evidence units: schema 2 flags are read as written', () => {
  const data = empty();
  data.log.push(att(T0, 'note:0'), att(T0 + 1000, 'note:0', { dep: ['same'] }), att(T0 + 2000, 'staff:60', { mode: 'read' }));
  const ix = evidenceIndex(data, null, SONGS);
  assert.deepEqual(skillUnits(skillOf('kb.landmarks'), ix).map((u) => u.dep), [[], ['same']]);
  assert.deepEqual(skillUnits(skillOf('rd.landmarks'), ix).map((u) => u.dep), [['hint']], 'letter buttons without the piano introduce, they do not prove');
  assert.equal(seriesPass(skillOf('kb.landmarks'), skillUnits(skillOf('kb.landmarks'), ix), ix), 0);
  assert.equal(SERIES.name.of, 10);
});
