import test from 'node:test';
import assert from 'node:assert/strict';
import {
  H_CHORDS, H_RULES, hState, hModel, hNotes, hTask, hWrongText, stepTasks, buildTasks, finishSteps, finishBuild, beatPlan, beatTol, lateLimit,
  landCheck, judgeOff, finishBeat, dirWindow, chordLock, pairLock, chainLock, mixMates, pieceFor, pieceDone, pairPracticed,
} from '../js/engine/harmony.js';
import { makeTask, kindOf, itemLabel, baseKey } from '../js/engine/tasks.js';
import { createMatcher } from '../js/engine/matcher.js';
import { SKILLS, evidenceIndex, skillUnits, seriesPass } from '../js/engine/skills.js';
import { LESSON_SONGS } from '../js/songs/lessonsongs.js';
import { SHCHEDRYK } from '../js/songs/shchedryk.js';

const seq = (vals) => { let i = 0; return () => vals[i++ % vals.length]; };
const fresh = () => hState({});
const at = (h, id, now) => { h.ch[id] = { now, res: [] }; };
const res = (n, o = {}) => Array.from({ length: n }, () => ({ ok: true, ms: 1500, dep: [], ...o }));

test('chords: root position, root of the left hand in octave 3, lead-sheet names', () => {
  assert.deepEqual(hNotes('C').midis, [48, 52, 55]);
  assert.deepEqual(hNotes('Am').names, ['A', 'C', 'E']);
  assert.deepEqual(hNotes('G7').midis, [55, 59, 62, 65]);
  assert.deepEqual(H_CHORDS.map((c) => c.id), ['C', 'F', 'G', 'Am', 'G7', 'Dm', 'Em']);
});

test('step tasks: tones (4 steps, teaching), four placements with fingers, by name between notes, mixed never twice in a row', () => {
  const h = fresh();
  const t1 = makeTask('htone:C', {});
  assert.equal(t1.key, 'chord:major:C');
  assert.equal(t1.steps.length, 4);
  assert.ok(t1.teach && t1.show);
  assert.deepEqual(t1.steps[3].ids, [48, 52, 55]);
  assert.deepEqual(t1.chips, ['C', 'E', 'G', 'All three']);
  const s2 = stepTasks(h, 'C', 2);
  assert.ok(s2.teach);
  const shapes = s2.keys.map((k) => makeTask(k, {}));
  assert.deepEqual(shapes.map((x) => x.hand), ['l', 'l', 'r', 'r']);
  assert.deepEqual(shapes[0].fingers, { 48: 5, 52: 3, 55: 1 });
  assert.deepEqual(shapes[2].fingers, { 60: 1, 64: 3, 67: 5 });
  assert.deepEqual(makeTask('hshape:G7@0', {}).fingers, { 55: 5, 59: 3, 62: 2, 65: 1 });
  const s3 = stepTasks(h, 'F', 3, seq([0.1, 0.5, 0.9, 0.3]));
  assert.equal(s3.keys.length, 4);
  assert.ok(s3.keys[0].startsWith('note:') && s3.keys[2].startsWith('note:'));
  assert.deepEqual([s3.keys[1], s3.keys[3]], ['hchord:F', 'hchord:F']);
  assert.notEqual(s3.keys[0], 'note:5'); // never the chord's own root
  at(h, 'F', 4); at(h, 'G', 4);
  for (let i = 0; i < 20; i++) {
    const s4 = stepTasks(h, 'C', 4).keys;
    assert.equal(s4.length, 6);
    assert.ok(s4.every((k, j) => !j || k !== s4[j - 1]), s4.join());
    assert.equal(s4.filter((k) => k === 'hchord:C').length, 2);
    assert.ok(new Set(s4).size >= 3);
  }
  assert.deepEqual(mixMates(h, 'C'), ['F', 'G']);
  assert.deepEqual(mixMates(fresh(), 'Am'), ['C', 'F']); // nothing at step 3 yet: the basics
});

test('by name: any octave, root at the bottom (matcher)', () => {
  const t = makeTask('hchord:F', {}), m = createMatcher();
  m.startTask(t, []);
  m.press(77, 0); m.press(81, 5);
  assert.equal(m.press(84, 10).type, 'done'); // F5 A5 C6
  m.startTask(t, []);
  m.press(57, 0); m.press(60, 5);
  const r = m.press(65, 10); // A C F: F at the top
  assert.equal(r.type, 'wrong');
  assert.equal(r.reason, 'bass');
});

test('build tasks: 12, never the same root twice in a row; keys and stats', () => {
  for (let s = 1; s <= 5; s++) {
    const ks = buildTasks(s);
    assert.equal(ks.length, 12);
    assert.ok(ks.every((k, i) => !i || k.split('@')[1] !== ks[i - 1].split('@')[1]), ks.join());
  }
  const t = makeTask('build:third@52', {});
  assert.equal(t.key, 'build:third');
  assert.deepEqual(t.steps[0].ids, [52, 55]);
  assert.equal(t.title + ' ' + t.sub, 'Third up from E3');
  assert.equal(t.how, 'Play two keys together: E3 and the third up from it', 'one line says what to play (2026-12-11)');
  assert.deepEqual(makeTask('build:fifth@50', {}).steps[0].ids, [50, 57]);
  assert.deepEqual(makeTask('build:octave@53', {}).steps[0].ids, [53, 65]);
  assert.deepEqual(makeTask('build:third-major@50', {}).steps[0].ids, [50, 54]);
  assert.equal(makeTask('build:third-major@50', {}).tones, 'D – F♯');
  assert.equal(makeTask('build:third-minor@50', {}).key, 'build:third-minor');
  const tri = makeTask('build:triad@Dm', {});
  assert.deepEqual(tri.steps[0].ids, [50, 53, 57]);
  assert.equal(tri.key, 'build:triad');
  assert.ok(buildTasks(2).every((k) => +k.split('@')[1] % 12 !== 11)); // no fifth from B (B–F is not a perfect fifth)
  assert.equal(kindOf('build:third'), 'build');
  assert.equal(itemLabel('build:third-major'), 'Major third');
  assert.equal(baseKey('build:third@52'), 'build:third');
  assert.ok(makeTask('build:triad', {}).steps[0].ids.length === 3); // weak rounds use the bare item key
});

test('wrong answers say what was played and what is right', () => {
  assert.equal(hWrongText(makeTask('build:third@52', {}), [52, 57]), 'You played E – A: that is a fourth. A third skips one white key');
  assert.equal(hWrongText(makeTask('build:third-major@50', {}), [50, 53]), 'You played D – F: that is a minor third. Major is one key higher');
  assert.equal(hWrongText(makeTask('hchord:F', {}), [57, 60, 65], 0, 'bass'), 'You played A C F: that is F with A at the bottom. For now the root goes at the bottom: F A C');
  assert.equal(hWrongText(makeTask('hchord:F', {}), [53, 57, 61]), 'You played F A C♯ · F is F A C');
  assert.equal(hWrongText(makeTask('hchord:F', {}), [57, 60, 64]), 'You played A C E · that is Am. F is F A C');
  assert.equal(hWrongText(makeTask('htone:C', {}), [53], 1), 'You played F3 · the third is E3');
  assert.equal(hWrongText(makeTask('build:triad@Dm', {}), [50, 54, 57]), 'You played D F♯ A: that is D. Dm is D F A');
});

test('step results: teaching steps pass when done; by name 4 of 4; mixed 5 of 6 each under 3 s; dependent answers do not count', () => {
  const h = fresh();
  assert.ok(finishSteps(h, 'C', 1, res(1, { teach: true, dep: ['teach'] })).pass);
  assert.equal(h.ch.C.now, 2);
  finishSteps(h, 'C', 2, res(4, { teach: true, dep: ['teach'] }));
  assert.equal(h.ch.C.now, 3);
  let r = finishSteps(h, 'C', 3, [...res(3), { ok: false, ms: 0, dep: [] }, { ok: true, ms: 900, dep: ['again'], again: true }]);
  assert.ok(!r.pass);
  assert.equal(h.ch.C.now, 3);
  r = finishSteps(h, 'C', 3, [...res(3), { ok: true, ms: 1500, dep: ['hint'] }]);
  assert.ok(!r.pass, 'a hinted answer is not counted, so 3 counted is not 4 of 4');
  r = finishSteps(h, 'C', 3, res(4));
  assert.ok(r.pass);
  assert.equal(h.ch.C.now, 4);
  r = finishSteps(h, 'C', 4, [...res(4), { ok: true, ms: 3200, dep: [] }, { ok: false, ms: 0, dep: [] }]);
  assert.ok(!r.pass, 'one slow, one wrong');
  r = finishSteps(h, 'C', 4, [...res(5), { ok: false, ms: 0, dep: [] }]);
  assert.ok(r.pass && r.practiced);
  assert.equal(h.ch.C.now, 5);
  assert.deepEqual(h.ch.C.res[3], { first: 5, n: 6, med: 1500 });
  // repeating an earlier step never moves the chord back or forward
  finishSteps(h, 'C', 3, res(4));
  assert.equal(h.ch.C.now, 5);
});

test('build results: 10 of 12 first try opens the next step', () => {
  const h = fresh();
  assert.ok(!finishBuild(h, 1, [...res(9), ...res(3, { ok: false })]).pass);
  assert.equal(h.build.now, 1);
  assert.ok(finishBuild(h, 1, [...res(10), ...res(2, { ok: false })]).pass);
  assert.equal(h.build.now, 2);
});

test('locks: G7 Dm Em after the basics and their changes; pairs and chains need step 3', () => {
  const h = fresh();
  assert.equal(chordLock(h, 'C'), null);
  assert.ok(chordLock(h, 'G7').need.length > 4);
  assert.equal(pairLock(h, 'C', 'Am'), 'Opens when C and Am reach step 3');
  at(h, 'C', 3);
  assert.equal(pairLock(h, 'C', 'Am'), 'Opens when Am reaches step 3');
  assert.equal(chainLock(h, ['C', 'F', 'G', 'C']), 'Needs F and G at step 3');
  for (const c of ['C', 'F', 'G', 'Am']) at(h, c, 5);
  assert.equal(pairLock(h, 'C', 'Am'), null);
  assert.ok(chordLock(h, 'G7').need.every((x) => x.includes('⇄')));
  for (const [a, b] of [['C', 'F'], ['C', 'G'], ['F', 'G'], ['C', 'Am'], ['G', 'Am'], ['F', 'Am']]) {
    h.dirs[a + '>' + b] = Array(8).fill([1, 600, 60]);
    h.dirs[b + '>' + a] = Array(8).fill([1, 600, 60]);
  }
  assert.equal(chordLock(h, 'G7'), null);
});

test('landing a chord: all keys, root lowest, both hands = two octaves', () => {
  assert.equal(landCheck('C', [48, 52, 55]), 'ok');
  assert.equal(landCheck('C', [60, 64, 67]), 'ok');
  assert.deepEqual(landCheck('C', [52, 55, 60]), { wrong: 'bass' });
  assert.equal(landCheck('C', [48, 52]), null);
  assert.deepEqual(landCheck('C', [48, 52, 56]), { wrong: 'chord' });
  assert.equal(landCheck('C', [48, 56]), null); // a stray key alone: wait for the rest
  assert.equal(landCheck('C', [48, 52, 55], 'b'), null);
  assert.equal(landCheck('C', [48, 52, 55, 60, 64, 67], 'b'), 'ok');
  const b = 1000; // 60 bpm
  assert.equal(beatTol(b), 150);
  assert.equal(beatTol(250), 80);
  assert.equal(judgeOff(-100, b), 'ok');
  assert.equal(judgeOff(200, b), 'late');
  assert.equal(judgeOff(-300, b), 'early');
  assert.equal(judgeOff(-700, b), null);
  assert.equal(lateLimit(b, 2), 1000);
  assert.equal(lateLimit(b, 4), 1000);
});

const marks = (ks) => [{ k: 'start' }, ...ks.map((k, i) => ({ k, off: k === 'ok' ? 20 : 220, ms: 600 + i * 10 }))];
test('pair rounds: 7 of 8 adds 5 bpm; directions apart; Practiced when both directions have 7 of their last 8 at 60', () => {
  const h = fresh();
  let D = beatPlan(h, 'pair', ['G', 'C'], {});
  assert.equal(D.key, 'C-G');
  assert.deepEqual(D.seq, ['C', 'G', 'C', 'G', 'C', 'G', 'C', 'G', 'C']);
  assert.equal(D.bpm, 40);
  let r = finishBeat(h, D, marks(['ok', 'ok', 'ok', 'late', 'ok', 'ok', 'ok', 'ok']), { now: 1 });
  assert.ok(r.pass);
  assert.equal(r.next, 45);
  assert.equal(h.pairs['C-G'].bpm, 45);
  assert.deepEqual(Object.keys(r.by), ['C → G', 'G → C']);
  assert.equal(r.by['G → C'].on, 3);
  assert.deepEqual(r.entries.map((e) => e.key), ['change:C>G', 'change:G>C']);
  assert.equal(r.entries[1].ok, 3);
  r = finishBeat(h, beatPlan(h, 'pair', ['C', 'G']), marks(['ok', 'ok', 'late', 'late', 'ok', 'ok', 'ok', 'ok']), { now: 2 });
  assert.ok(!r.pass);
  assert.equal(h.pairs['C-G'].bpm, 45, 'not yet: the tempo stays');
  // a hinted or unfinished round moves nothing
  const before = JSON.stringify(h);
  r = finishBeat(h, beatPlan(h, 'pair', ['C', 'G']), marks(Array(8).fill('ok')), { now: 3, hint: true });
  assert.ok(!r.counts && !r.pass);
  assert.equal(r.entries[0].dep[0], 'hint');
  r = finishBeat(h, beatPlan(h, 'pair', ['C', 'G']), marks(['ok', 'ok', 'ok']), { now: 4 });
  assert.ok(!r.full && !r.entries.length);
  assert.equal(JSON.stringify({ ...h, pairs: {} }), JSON.stringify({ ...JSON.parse(before), pairs: {} }));
  const h2 = JSON.parse(JSON.stringify(h));
  assert.equal(finishBeat(h2, beatPlan(h2, 'pair', ['C', 'G']), marks(Array(8).fill('ok')), { now: 5 }).next, 60, 'every change on the beat at 45: straight to 60, not 50 (2026-12-11)');
  assert.equal(h2.pairs['C-G'].bpm, 60);
  h.pairs['C-G'].bpm = 60;
  r = finishBeat(h, beatPlan(h, 'pair', ['C', 'G']), marks(Array(8).fill('ok')), { now: 5 });
  assert.ok(r.pass && !r.practiced, 'one round at 60 is 4 changes per direction: not yet');
  assert.equal(r.next, 60);
  r = finishBeat(h, beatPlan(h, 'pair', ['C', 'G']), marks(['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'late']), { now: 6 });
  assert.ok(r.practiced);
  assert.ok(pairPracticed(h, 'C', 'G'));
  assert.deepEqual(dirWindow(h, 'C', 'G'), { on: 8, n: 8, ms: 630, bpm: 60 });
  assert.deepEqual(r.entries.map((e) => [e.key, e.bpm, e.n, e.ok]), [['change:C>G', 60, 8, 8], ['change:G>C', 60, 8, 7]]);
});

test('the skill map reads the change entries: C ⇄ G Practiced after both directions pass at 60 bpm', () => {
  const h = fresh(), data = { v: 2, items: {}, log: [], skills: {} };
  h.pairs['C-G'] = { bpm: 60 };
  for (let i = 0; i < 2; i++) data.log.push(...finishBeat(h, beatPlan(h, 'pair', ['C', 'G']), marks(Array(8).fill('ok')), { now: 1000 + i }).entries);
  const sk = SKILLS.find((s) => s.id === 'ha.change.C-G'), ix = evidenceIndex(data, null, []);
  assert.ok(seriesPass(sk, skillUnits(sk, ix), ix) > 0);
  const h2 = fresh(), d2 = { v: 2, items: {}, log: [] };
  h2.pairs['C-G'] = { bpm: 60 };
  d2.log.push(...finishBeat(h2, beatPlan(h2, 'pair', ['C', 'G']), marks(Array(8).fill('ok')), { now: 1 }).entries);
  const ix2 = evidenceIndex(d2, null, []);
  assert.equal(seriesPass(sk, skillUnits(sk, ix2), ix2), 0, 'one round = 4 changes a direction: not a series yet');
});

test('chains: the chain entry plus each direction; Practiced on a 7 of 8 round at 60', () => {
  const h = fresh();
  let D = beatPlan(h, 'chain', ['C', 'F', 'G', 'C']);
  assert.deepEqual(D.seq, ['C', 'F', 'G', 'C', 'F', 'G', 'C', 'F', 'G']);
  let r = finishBeat(h, D, marks(Array(8).fill('ok')), { now: 1 });
  assert.deepEqual(r.entries.map((e) => e.key), ['change:C>F>G>C', 'change:C>F', 'change:F>G', 'change:G>C']);
  assert.equal(h.chains['C>F>G>C'].bpm, 60, 'all on the beat: straight to 60');
  h.chains['C>F>G>C'].bpm = 60;
  r = finishBeat(h, beatPlan(h, 'chain', ['C', 'F', 'G', 'C']), marks([...Array(7).fill('ok'), 'miss']), { now: 2 });
  assert.ok(r.practiced);
  assert.ok(h.chains['C>F>G>C'].p);
});

test('step 5: 7 of 8 adds 5 bpm; at 60 bpm the step passes and the chord goes to step 6', () => {
  const h = fresh();
  at(h, 'C', 5);
  let D = beatPlan(h, 'step5', 'C');
  assert.equal(D.every, 2);
  assert.equal(D.seq.length, 9);
  let r = finishBeat(h, D, marks([...Array(7).fill('ok'), 'late']), { now: 1 });
  assert.equal(h.ch.C.bpm, 45, '7 of 8: +5');
  assert.ok(!r.done);
  r = finishBeat(h, beatPlan(h, 'step5', 'C'), marks(Array(8).fill('ok')), { now: 1 });
  assert.equal(h.ch.C.bpm, 60, '8 of 8: straight to 60 (Viktor 2026-12-11: the same C at 45, 50, 55, 60)');
  assert.ok(!r.done, 'the pass itself is a round at 60');
  assert.equal(r.entries[0].key, 'land:major:C');
  h.ch.C.bpm = 60;
  r = finishBeat(h, beatPlan(h, 'step5', 'C'), marks([...Array(7).fill('ok'), 'late']), { now: 2 });
  assert.ok(r.done);
  assert.equal(h.ch.C.now, 6);
  assert.deepEqual(h.ch.C.res[4], { on: 7, n: 8, bpm: 60 });
});

test('step 6: finds a piece whose left hand plays the chord, done after a clean Learn run of its bars', () => {
  const songs = [SHCHEDRYK, ...LESSON_SONGS];
  const p = pieceFor('C', songs);
  assert.ok(p, 'some lesson song has C in the left hand');
  assert.ok(p.to > p.from);
  assert.equal(pieceFor('Em', songs.filter((s) => s.id === 'saints')), null);
  const prog = { songs: { [p.song]: { bars: {} } } };
  assert.ok(!pieceDone(prog, p));
  for (let b = p.from; b < p.to; b++) prog.songs[p.song].bars[b] = { L: { n: { runs: 1, clean: 1, errs: 0, streak: 1, last: 1 } } };
  assert.ok(pieceDone(prog, p));
});

test('model: what the Practice screen lists', () => {
  const data = {};
  const M = hModel(data, { songs: LESSON_SONGS });
  assert.ok(data.harmony, 'state made on first use');
  assert.deepEqual(M.chords.map((c) => c.state), ['New', 'New', 'New', 'New', 'New', 'New', 'New']);
  assert.ok(M.chords.slice(4).every((c) => c.lock));
  assert.equal(M.pairs.length, 6, 'later pairs hidden while their chords are locked');
  assert.ok(M.pairs.every((p) => p.lock));
  assert.equal(M.build.now, 1);
  data.skills = { 'ha.name.major:C': { s: 'R' } };
  hState(data).ch.C = { now: 5 };
  assert.equal(hModel(data).chords[0].state, 'Retained');
  assert.equal(H_RULES.beat.goal, 60);
});
