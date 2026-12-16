import test from 'node:test';
import assert from 'node:assert/strict';
import {
  H_CHORDS, H_RULES, hState, hModel, hNotes, hTask, hWrongText, stepTasks, buildTasks, finishSteps, finishBuild, beatPlan, beatTol, lateLimit,
  landCheck, judgeOff, finishBeat, dirWindow, chordLock, pairLock, chainLock, mixMates, pieceFor, pieceDone, pairPracticed, stepSixDone,
} from '../js/engine/harmony.js';
import { withPattern, hasPatterns } from '../js/engine/accomp.js';
import { makeTask, kindOf, itemLabel, baseKey } from '../js/engine/tasks.js';
import { createMatcher } from '../js/engine/matcher.js';
import { SKILLS, evidenceIndex, skillUnits, seriesPass } from '../js/engine/skills.js';
import { LESSON_SONGS } from '../js/songs/lessonsongs.js';
import { SHCHEDRYK } from './shchedryk-v1.js';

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
  assert.ok(!s3.keys.some((k) => k.startsWith('note:')), 'no single notes in a chord round (Viktor 2026-12-13): ' + s3.keys.join());
  assert.equal(s3.keys.filter((k) => k === 'hchord:F').length, 2);
  assert.ok(s3.keys.every((k, j) => !j || k !== s3.keys[j - 1]), s3.keys.join());
  assert.ok(!s3.keys.includes('build:triad@F'), 'never the chord itself as a build task');
  at(h, 'F', 4); at(h, 'G', 4);
  for (let i = 0; i < 20; i++) {
    const s4 = stepTasks(h, 'C', 4).keys;
    assert.equal(s4.length, 6);
    assert.ok(s4.every((k, j) => !j || k !== s4[j - 1]), s4.join());
    assert.equal(s4.filter((k) => k === 'hchord:C').length, 2);
    assert.ok(new Set(s4).size >= 3 && s4.every((k) => k.startsWith('hchord:')), s4.join());
  }
  assert.deepEqual(mixMates(h, 'C'), ['F', 'G']);
  assert.deepEqual(mixMates(fresh(), 'Am'), [], 'nothing at step 3 yet: no chord is mixed in');
});

test('mixed (step 4) never asks for a chord that was not taught (2026-12-11: C got F and G with the keys hidden)', () => {
  for (let i = 0; i < 30; i++) {
    const h = fresh();
    at(h, 'C', 4);
    const alone = stepTasks(h, 'C', 4).keys; // F, G, Am are still at step 1
    assert.equal(alone.length, 6);
    assert.equal(alone.filter((k) => k === 'hchord:C').length, 2, alone.join());
    assert.equal(alone.filter((k) => k.startsWith('build:triad@')).length, 4, alone.join());
    assert.equal(new Set(alone).size, 5, 'four different chords to build: ' + alone.join());
    assert.ok(alone.every((k, j) => !j || k !== alone[j - 1]), 'never the same task twice in a row: ' + alone.join());
    assert.ok(!alone.some((k) => k.startsWith('note:')) && !alone.includes('build:triad@C'), 'no single notes, not C itself');
    assert.deepEqual(alone.filter((k) => k.startsWith('build:')).map((k) => k.split('@')[1]).filter((c) => ['F', 'G', 'Am'].includes(c)).length, 3, 'the basics F G Am come first: ' + alone.join());
    at(h, 'F', 2);
    assert.ok(stepTasks(h, 'C', 4).keys.every((k) => k === 'hchord:C' || k.startsWith('build:')), 'F at step 2 is not known by name yet');
    at(h, 'F', 3);
    const one = stepTasks(h, 'C', 4).keys;
    assert.deepEqual([...new Set(one.filter((k) => k.startsWith('hchord:')))].sort(), ['hchord:C', 'hchord:F']);
    assert.equal(one.filter((k) => k === 'hchord:C').length, 2);
    assert.equal(one.filter((k) => k === 'hchord:F').length, 1, 'F once: ' + one.join());
    assert.equal(one.filter((k) => k.startsWith('build:triad@')).length, 3);
    assert.ok(one.every((k, j) => !j || k !== one[j - 1]), one.join());
  }
  // every key a step can serve makes a task, and a wrong key on it gets a text (the single notes threw)
  const h = fresh();
  for (const c of H_CHORDS) for (const step of [1, 2, 3, 4]) for (const k of stepTasks(h, c.id, step).keys) {
    const t = makeTask(k, {});
    assert.ok(t && t.steps.length, k);
    for (let si = 0; si < t.steps.length; si++) assert.equal(typeof hWrongText(t, [61], si), 'string', k);
    assert.ok(hWrongText(t, [61, 66, 70], t.steps.length - 1).length > 5, k);
  }
  assert.equal(hWrongText(makeTask('note:4', {}), [62]), 'You played D · that is not E');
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

test('wrong answers: the right keys in another octave, black keys in the white-key steps, no untaught interval names', () => {
  const W = (k, keys, si = 0) => hWrongText(makeTask(k, {}), keys, si);
  assert.equal(W('build:third@55', [67, 71]), 'Right keys, but one octave too high. Start from the lit G3', 'it said: You played G B. Third up is G B');
  assert.equal(W('build:octave@52', [40, 52]), 'Right keys, but one octave too low. Start from the lit E3');
  assert.equal(W('build:triad@A', [69, 73, 76]), 'Right keys, but one octave too high. Start from the lit A3');
  assert.equal(W('hshape:C@1', [48, 52, 55]), 'Right chord, but one octave too high. This one starts on C2, the lit keys', 'it said: You played C E G · C is C E G');
  assert.equal(W('hshape:C@3', [48, 52, 55]), 'Right chord, but two octaves too low. This one starts on C5, the lit keys');
  assert.equal(W('htone:C', [60, 64, 67], 3), 'Right chord, but one octave too high. This one starts on C3, the lit keys');
  assert.equal(W('build:third@52', [52, 56]), 'You played E – G♯: G♯ is a black key. White keys only here. A 3rd is 3 letters: count the first note as 1, then 2, 3. Press the first and the last; the ones between are counted, not pressed.', 'major / minor is taught two steps later');
  // the added key is spelled from the given note, as the task spells its answer (it said C – D♯ and F – A♯)
  assert.equal(W('build:third-major@48', [48, 51]), 'You played C – E♭: that is a minor third. Major is one key higher');
  assert.equal(W('build:third@53', [53, 58]), 'You played F – B♭: B♭ is a black key. White keys only here. A 3rd is 3 letters: count the first note as 1, then 2, 3. Press the first and the last; the ones between are counted, not pressed.');
  assert.equal(W('build:fifth@52', [52, 60]), 'You played E – C: that is a sixth. A 5th is 5 letters: count the first note as 1, then 2, 3 … 5. Press the first and the last; the ones between are counted, not pressed.', 'not "a minor sixth"');
  assert.equal(W('build:third-major@52', [52, 59]), 'You played E – B: that is 7 keys up. A major third is 4 keys up, black keys count');
  assert.equal(W('build:third@52', [55]), 'You played G3. The lit E3 is one of the two keys: E G');
  assert.equal(W('build:third@52', [50, 52]), 'You played E – D: D is below E. Build up, to the right of the lit key');
  assert.equal(W('build:octave@53', [53, 64]), 'You played E4 · the octave is the next F up: F4');
  assert.equal(W('build:triad@Dm', [53, 57, 62]), 'You played F A D. Start from the lit D3: Dm is D F A');
});

test('task screens say where and what: placements name their octave, Build a chord carries its rule, the last tone step says lift', () => {
  const sh = [0, 1, 2, 3].map((i) => makeTask('hshape:C@' + i, {}));
  assert.deepEqual(sh.map((t) => t.sub), ['from C3 · fingers 5 3 1', 'from C2, one octave lower · fingers 5 3 1', 'from C4 · fingers 1 3 5', 'from C5, one octave higher · fingers 1 3 5']);
  assert.deepEqual(sh.map((t) => t.steps[0].hintLab[t.steps[0].ids[0]]), ['C3', 'C2', 'C4', 'C5'], 'the lit root shows its octave: L1 and L2 looked the same');
  assert.ok(sh.every((t) => /can't see/.test(t.how)));
  assert.equal(makeTask('htone:C', {}).steps[3].say, 'Now lift, then C E G together');
  assert.equal(makeTask('build:third@59', {}).gen, 'A 3rd is 3 letters: count the first note as 1, then 2, 3. Press the first and the last; the ones between are counted, not pressed.');
  assert.equal(makeTask('build:third-minor@53', {}).gen, 'Minor third: 3 keys up, black keys count.');
  assert.equal(makeTask('build:triad@Dm', {}).gen, 'Minor third: 3 keys up, black keys count. Fifth: skip three white keys from the root.');
  assert.equal(makeTask('build:octave@53', {}).steps[0].hints[0], 'An octave is 8 letters: count the first note as 1, F 1 · G 2 · A 3 · … · F 8. Press F and the next F up. The letters between are counted, not pressed. This one won\'t count.');
  for (const k of ['build:third@59', 'build:fifth@52', 'build:octave@53', 'build:third-major@52']) { const t = makeTask(k, {}); assert.ok(!t.gen.includes(t.tones.split(' – ')[1]), 'the rule on the screen does not give the answer: ' + k); }
});

test('build tasks: the missed ones open the next round; white-key triads until major / minor thirds are passed', () => {
  const h = fresh();
  const R = [{ ok: true, ms: 900, dep: [], rep: 'build:third@48' }, { ok: false, ms: 0, dep: [], rep: 'build:third@59' }, { ok: true, ms: 900, dep: ['hint'], rep: 'build:third@52' },
    { ok: true, ms: 900, dep: ['again'], again: true, rep: 'build:third@59' }, { ok: true, ms: 900, dep: ['same'], rep: 'build:third@50' }];
  const r = finishBuild(h, 1, R, 5);
  assert.deepEqual(r.miss, ['build:third@59', 'build:third@52'], 'missed and hinted on the first try; "same" and "again" are not misses');
  assert.deepEqual(h.build.res[0].miss, ['build:third@59', 'build:third@52']);
  for (let i = 0; i < 30; i++) {
    const ks = buildTasks(1, Math.random, 12, { first: h.build.res[0].miss });
    assert.deepEqual(ks.slice(0, 2).sort(), ['build:third@52', 'build:third@59']);
    assert.equal(ks.length, 12);
    assert.ok(ks.every((k, j) => !j || k.split('@')[1] !== ks[j - 1].split('@')[1]), ks.join());
    const oct = buildTasks(3, Math.random, 12, { first: ['build:octave@48', 'build:octave@50', 'build:octave@52', 'build:octave@53', 'build:octave@55', 'build:octave@57'] });
    assert.equal(oct.length, 12);
    assert.ok(oct.every((k, j) => !j || k !== oct[j - 1]), 'a small pool still never repeats a root in a row: ' + oct.join());
    const tri = buildTasks(5, Math.random, 12, { white: true });
    assert.ok(tri.every((k) => ['C', 'Dm', 'Em', 'F', 'G', 'Am'].includes(k.split('@')[1])), tri.join());
  }
  assert.ok(buildTasks(5).some((k) => ['D', 'A', 'E'].includes(k.split('@')[1])) || buildTasks(5).some((k) => ['D', 'A', 'E'].includes(k.split('@')[1])), 'after the thirds step the black-key triads are in');
  assert.deepEqual(finishBuild(h, 1, [{ ok: true, ms: 1, dep: [], rep: 'build:third@48' }], 6).miss, []);
  assert.equal(h.build.res[0].miss, undefined, 'a clean round clears the list');
});

test('wrong answers say what was played and what is right', () => {
  assert.equal(hWrongText(makeTask('build:third@52', {}), [52, 57]), 'You played E – A: that is a fourth. A 3rd is 3 letters: count the first note as 1, then 2, 3. Press the first and the last; the ones between are counted, not pressed.');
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
test('pair rounds: a passed round goes straight to 60; directions apart; Practiced when both directions have 7 of their last 8 at 60', () => {
  const h = fresh();
  let D = beatPlan(h, 'pair', ['G', 'C'], {});
  assert.equal(D.key, 'C-G');
  assert.deepEqual(D.seq, ['C', 'G', 'C', 'G', 'C', 'G', 'C', 'G', 'C']);
  assert.equal(D.bpm, 40);
  let r = finishBeat(h, D, marks(['ok', 'ok', 'ok', 'late', 'ok', 'ok', 'ok', 'ok']), { now: 1 });
  assert.ok(r.pass);
  assert.equal(r.next, 60, '7 of 8: straight to the goal tempo, not 5 bpm a round (2026-12-11: 40, 45, 50, 55, 60 on the same task)');
  assert.equal(h.pairs['C-G'].bpm, 60);
  assert.deepEqual(Object.keys(r.by), ['C → G', 'G → C']);
  assert.equal(r.by['G → C'].on, 3);
  assert.deepEqual(r.entries.map((e) => e.key), ['change:C>G', 'change:G>C']);
  assert.equal(r.entries[1].ok, 3);
  r = finishBeat(h, beatPlan(h, 'pair', ['C', 'G']), marks(['ok', 'ok', 'late', 'late', 'ok', 'ok', 'ok', 'ok']), { now: 2 });
  assert.ok(!r.pass);
  assert.equal(h.pairs['C-G'].bpm, 60, '6 of 8, not yet: the tempo stays');
  r = finishBeat(h, beatPlan(h, 'pair', ['C', 'G']), marks(['ok', 'late', 'late', 'late', 'ok', 'late', 'ok', 'ok']), { now: 2 });
  assert.equal(r.next, 50, 'half off the beat: 10 bpm slower, so a jump that was too high corrects itself');
  assert.equal(h.pairs['C-G'].bpm, 50);
  { const g = fresh(); assert.equal(finishBeat(g, beatPlan(g, 'pair', ['C', 'G']), marks(['ok', 'late', 'late', 'late', 'late', 'late', 'late', 'late']), { now: 1 }).next, 40, 'never below the start tempo'); }
  // a hinted or unfinished round moves nothing
  const before = JSON.stringify(h);
  r = finishBeat(h, beatPlan(h, 'pair', ['C', 'G']), marks(Array(8).fill('ok')), { now: 3, hint: true });
  assert.ok(!r.counts && !r.pass);
  assert.equal(r.entries[0].dep[0], 'hint');
  r = finishBeat(h, beatPlan(h, 'pair', ['C', 'G']), marks(['ok', 'ok', 'ok']), { now: 4 });
  assert.ok(!r.full && !r.entries.length);
  assert.equal(JSON.stringify({ ...h, pairs: {} }), JSON.stringify({ ...JSON.parse(before), pairs: {} }));
  r = finishBeat(h, beatPlan(h, 'pair', ['C', 'G']), marks(Array(8).fill('ok')), { now: 5 });
  assert.equal(r.next, 60, 'a passed round at 50: back to 60');
  r = finishBeat(h, beatPlan(h, 'pair', ['C', 'G']), marks(Array(8).fill('ok')), { now: 5 });
  assert.ok(r.pass && !r.practiced, 'one round at 60 is 4 changes per direction: not yet');
  assert.equal(r.next, 60);
  assert.equal(r.windows.ab.fast, 4, 'the summary can say "one more round like this"');
  r = finishBeat(h, beatPlan(h, 'pair', ['C', 'G']), marks(['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'late']), { now: 6 });
  assert.ok(r.practiced && r.isPracticed);
  assert.ok(pairPracticed(h, 'C', 'G'));
  assert.deepEqual(dirWindow(h, 'C', 'G'), { on: 8, n: 8, ms: 630, bpm: 60, fast: 8 });
  assert.deepEqual(r.entries.map((e) => [e.key, e.bpm, e.n, e.ok]), [['change:C>G', 60, 8, 8], ['change:G>C', 60, 8, 7]]);
  // Practiced stays: a bad round later does not take it back
  r = finishBeat(h, beatPlan(h, 'pair', ['C', 'G']), marks(Array(8).fill('late')), { now: 7 });
  assert.ok(!r.practiced && r.isPracticed);
  assert.ok(pairPracticed(h, 'C', 'G'), 'still Practiced after a bad round');
  assert.equal(h.pairs['C-G'].p, 6);
});

test('Practiced stays and a slow chain does not pull the pairs down (2026-12-11: one chain round at 40 bpm re-locked G7, Dm, Em)', () => {
  const h = fresh();
  for (const c of ['C', 'F', 'G', 'Am']) at(h, c, 5);
  const BASIC = [['C', 'F'], ['C', 'G'], ['F', 'G'], ['C', 'Am'], ['G', 'Am'], ['F', 'Am']];
  for (const [a, b] of BASIC) {
    h.pairs[a + '-' + b] = { bpm: 60 };
    for (let i = 0; i < 2; i++) finishBeat(h, beatPlan(h, 'pair', [a, b]), marks(Array(8).fill('ok')), { now: 10 + i });
    assert.ok(h.pairs[a + '-' + b].p, a + ' ⇄ ' + b + ' Practiced after two rounds at 60');
  }
  assert.equal(chordLock(h, 'G7'), null);
  assert.equal(beatPlan(h, 'chain', ['C', 'F', 'G', 'C']).bpm, 60, 'a new chain starts at the goal once a pair is Practiced');
  assert.equal(beatPlan(h, 'pair', ['G7', 'C']).bpm, 60, 'and so does a new pair');
  h.chains['C>F>G>C'] = { bpm: 40 }; // an old chain tempo
  const win = JSON.stringify(h.dirs);
  let r = finishBeat(h, beatPlan(h, 'chain', ['C', 'F', 'G', 'C']), marks(Array(8).fill('ok')), { now: 20 });
  assert.equal(JSON.stringify(h.dirs), win, 'a chain round slower than the pairs stays out of their windows');
  assert.deepEqual(r.entries.map((e) => e.key), ['change:C>F>G>C'], 'and writes no direction entry at 40 bpm');
  for (const [a, b] of BASIC) assert.ok(pairPracticed(h, a, b));
  assert.equal(chordLock(h, 'G7'), null);
  assert.equal(hModel({ harmony: h }).chords.find((c) => c.id === 'G7').lock, null);
  r = finishBeat(h, beatPlan(h, 'chain', ['C', 'F', 'G', 'C']), marks(Array(8).fill('ok')), { now: 21 });
  assert.equal(r.bpm, 60);
  assert.deepEqual(r.entries.map((e) => e.key), ['change:C>F>G>C', 'change:C>F', 'change:F>G', 'change:G>C'], 'at the pair tempo the chain counts for its directions');
  // even with the windows spoiled by hand, Practiced is kept by the time stamp
  h.dirs['C>F'] = Array(8).fill([0, 0, 40]);
  assert.ok(pairPracticed(h, 'C', 'F'));
  assert.equal(chordLock(h, 'G7'), null);
  assert.equal(hModel({ harmony: h }).pairs.find((p) => p.key === 'C-F').state, 'Practiced');
});

test('warm-up rounds (a chord every 4 beats, or the right hand alone) are played and logged but count nothing', () => {
  for (const o of [{ every: 4 }, { hand: 'r' }]) {
    const h = fresh();
    const D = beatPlan(h, 'pair', ['C', 'G'], o);
    assert.ok(D.easy);
    const r = finishBeat(h, D, marks(Array(8).fill('ok')), { now: 1 });
    assert.ok(r.easy && !r.counts && !r.pass);
    assert.equal(r.next, 40);
    assert.deepEqual(h.dirs, {});
    assert.equal(h.pairs['C-G'].bpm, undefined);
    assert.ok(r.entries.length && r.entries.every((e) => e.dep && e.dep[0] === 'easy'), 'logged as dependent');
  }
  assert.ok(!beatPlan(fresh(), 'pair', ['C', 'G'], { hand: 'b', every: 2 }).easy, 'both hands count');
  assert.ok(!beatPlan(fresh(), 'step5', 'C', { every: 4 }).easy, 'step 5 is always a chord every 2 beats');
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

test('step 5: starts at 60 bpm, 7 of 8 there passes the step; a bad round steps down; an old slower tempo jumps to 60', () => {
  const h = fresh();
  at(h, 'C', 5);
  let D = beatPlan(h, 'step5', 'C');
  assert.equal(D.every, 2);
  assert.equal(D.seq.length, 9);
  assert.equal(D.bpm, 60, 'one chord: the first round is at the goal tempo (Viktor 2026-12-11: the same C at 45, 50, 55, 60)');
  assert.equal(hModel({ harmony: h }).chords[0].bpm, 60, 'the Practice screen shows the same tempo');
  let r = finishBeat(h, D, marks([...Array(7).fill('ok'), 'late']), { now: 2 });
  assert.ok(r.done, 'one good round passes the step');
  assert.equal(h.ch.C.now, 6);
  assert.deepEqual(h.ch.C.res[4], { on: 7, n: 8, bpm: 60 });
  assert.equal(r.entries[0].key, 'land:major:C');
  assert.equal(r.off, 20, 'median distance from the click, for the screen');
  // a state from before: 45 bpm. A pass goes straight to 60; the pass itself is a round at 60
  const h2 = fresh();
  h2.ch.C = { now: 5, res: [], bpm: 45 };
  r = finishBeat(h2, beatPlan(h2, 'step5', 'C'), marks([...Array(7).fill('ok'), 'late']), { now: 1 });
  assert.equal(h2.ch.C.bpm, 60);
  assert.ok(!r.done);
  // half or more off the beat: 10 bpm slower, never below 40; 5 or 6 of 8 keeps the tempo
  const h3 = fresh();
  at(h3, 'C', 5);
  r = finishBeat(h3, beatPlan(h3, 'step5', 'C'), marks(['ok', 'ok', 'ok', 'late', 'late', 'late', 'late', 'late']), { now: 1 });
  assert.ok(!r.pass);
  assert.equal(h3.ch.C.bpm, 50);
  r = finishBeat(h3, beatPlan(h3, 'step5', 'C'), marks(['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'late', 'late']), { now: 2 });
  assert.equal(h3.ch.C.bpm, 50, '6 of 8: stays');
  r = finishBeat(h3, beatPlan(h3, 'step5', 'C'), marks(Array(8).fill('ok')), { now: 3 });
  assert.equal(h3.ch.C.bpm, 60);
  assert.ok(!r.done && h3.ch.C.now === 5);
  h3.ch.C.bpm = 40;
  finishBeat(h3, beatPlan(h3, 'step5', 'C'), marks(Array(8).fill('miss')), { now: 4 });
  assert.equal(h3.ch.C.bpm, 40);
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
  // A piece with left-hand patterns is taken with whole chords, and its left-hand runs are stored under that
  // variant's id (jingle~chord1): pieceDone read prog.songs.jingle and stayed false for good.
  const vars = [SHCHEDRYK, ...LESSON_SONGS.filter((s) => !s.alias)].map((s) => (hasPatterns(s) && s.lhp.pats.includes('chord1') ? withPattern(s, 'chord1') : s));
  const pc = pieceFor('C', vars);
  assert.ok(pc && /~chord1$/.test(pc.song), 'C is found in a chord variant: ' + (pc && pc.song));
  const pr2 = { songs: { [pc.song]: { bars: {} } } };
  for (let b = pc.from; b < pc.to; b++) pr2.songs[pc.song].bars[b] = { L: { n: { runs: 1, clean: 1, errs: 0, streak: 1, last: 1 } } };
  assert.ok(pieceDone(pr2, pc));
  // the bars of step 6 hold other chords too: with only C taught, "C in a piece" waits for them (no untaught G asked)
  const alone = hModel({ harmony: { ch: { C: { now: 6, res: [] } } } }, { songs: vars }).chords[0].piece;
  assert.ok(alone && !alone.need && alone.song !== pc.song, 'C alone: a phrase with C only (not Ode to Joy 1-4 with its G): ' + JSON.stringify(alone));
  const ode = pieceFor('C', vars.filter((x) => x.id === pc.song), (x) => x === 'F');
  assert.deepEqual(ode && ode.need, ['G'], 'only Ode to Joy: it says that G is still needed: ' + JSON.stringify(ode));
  const data = { harmony: { ch: { C: { now: 6, res: [] }, F: { now: 3, res: [] }, G: { now: 3, res: [] }, Am: { now: 3, res: [] } } } };
  const M = hModel(data, { songs: vars, prog: pr2 });
  assert.ok(!M.chords[0].piece.need, 'with F, G and Am taught the piece opens: ' + JSON.stringify(M.chords[0].piece));
  assert.ok(M.chords[0].pieceDone);
  assert.ok(stepSixDone(hState(data), 'C'), 'the sixth step closes');
  assert.equal(data.harmony.ch.C.now, 7);
  assert.equal(data.harmony.ch.C.res[5], 'done');
  assert.ok(!stepSixDone(hState(data), 'C') && !stepSixDone(hState(data), 'F'), 'only from step 6, once');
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

test('recheck 2026-12-11: a wrong chord that is another known chord is spelled as that chord', () => {
  assert.equal(hWrongText(hTask('hchord:C'), [48, 51, 55]), 'You played C E♭ G · that is Cm. C is C E G');
  assert.equal(hWrongText(hTask('build:triad@F'), [53, 56, 60]), 'You played F A♭ C: that is Fm. F is F A C');
  assert.equal(hWrongText(hTask('hchord:Am'), [45, 49, 52]), 'You played A C♯ E · that is A. Am is A C E');
  assert.equal(hWrongText(hTask('hchord:F'), [53, 58, 60]), 'You played F A♯ C · F is F A C', 'no chord: a moved tone keeps its letter');
  assert.equal(hWrongText(hTask('hchord:G7'), [55, 58, 62, 65]), 'You played G B♭ D F · G7 is G B D F', 'a lowered third is spelled flat');
});

test('recheck 2026-12-11: step 4 reports how many first tries were under 3 s', () => {
  const h = hState({});
  h.ch.C = { now: 4, res: [] };
  const r = (ms) => ({ ok: true, ms, dep: [], teach: false, again: false });
  const M = finishSteps(h, 'C', 4, [r(3300), r(2000), r(3600), r(2500), r(3100), r(2200)]);
  assert.equal(M.first, 6); assert.equal(M.fast, 3); assert.equal(M.pass, false);
  assert.equal(h.ch.C.now, 4);
  const M2 = finishSteps(h, 'C', 4, [r(1000), r(2000), r(2900), r(2500), r(3100), r(2200)]);
  assert.equal(M2.fast, 5); assert.equal(M2.pass, true);
});

test('recheck 2026-12-11: single notes between the chords do not decide steps 3 and 4', () => {
  const h = hState({});
  h.ch.Em = { now: 3, res: [] };
  const t = (rep, ok, ms = 1500) => ({ ok, ms, dep: [], teach: false, again: false, rep });
  let M = finishSteps(h, 'Em', 3, [t('note:9', false), t('hchord:Em', true), t('note:7', true), t('hchord:Em', true)]);
  assert.ok(M.pass, 'Em right twice, a slipped A: step 3 passes');
  assert.equal(M.first, 3); assert.equal(M.n, 4); assert.equal(M.cfirst, 2); assert.equal(M.cn, 2);
  assert.equal(h.ch.Em.now, 4);
  M = finishSteps(h, 'Em', 3, [t('note:9', true), t('hchord:Em', false), t('note:7', true), t('hchord:Em', true)]);
  assert.ok(!M.pass, 'a missed Em fails it');
  // step 4 with nothing else known: C three times between notes, all three first try and under 3 s
  h.ch.C = { now: 4, res: [] };
  M = finishSteps(h, 'C', 4, [t('hchord:C', true), t('note:2', false), t('hchord:C', true), t('note:5', false), t('hchord:C', true), t('note:9', true)]);
  assert.ok(M.pass && M.need === 3, 'all three C right: passes although two notes slipped');
  h.ch.C = { now: 4, res: [] };
  M = finishSteps(h, 'C', 4, [t('hchord:C', true), t('note:2', true), t('hchord:C', true, 3400), t('note:5', true), t('hchord:C', true), t('note:9', true)]);
  assert.ok(!M.pass && M.fast === 2, 'one C over 3 s fails a round of three');
});
