import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ENTRIES, TERMS, typeOf, screenType, EXPLAIN_SCREENS, termsFor, unseenTerms, markSeen, mergeExplain, emptyExplain, nextHelp,
  lessonFor, termLesson, turnView, ivlRule, causeOf, ivlParams,
} from '../js/engine/explain.js';
import { makeTask, poolFor } from '../js/engine/tasks.js';
import { hTask } from '../js/engine/harmony.js';
import { SKILLS } from '../js/engine/skills.js';
import { depReasons } from '../js/engine/adaptive.js';
import { INTERVALS } from '../js/engine/theory.js';


// The audit of every task type: whatever the app can ask has an entry with both languages and a lesson.
test('audit: every task the app can ask has an explain entry in both languages and a lesson', () => {
  const keys = new Set();
  for (const k of ['note', 'interval', 'chord']) for (const x of poolFor(k, {})) keys.add(x);
  for (const sk of SKILLS) for (const x of (sk.task && sk.task.keys) || []) keys.add(x);
  for (const x of ['build:third@60', 'build:fifth@60', 'build:octave@60', 'build:third-major@60', 'build:third-minor@60', 'build:triad@C', 'build:triad@Am', 'staff:64', 'hands:0', 'pitch:60', 'prog:C', 'htone:C', 'hshape:C@0', 'hchord:C']) keys.add(x);
  let n = 0, types = new Set();
  for (const key of keys) {
    let task;
    try { task = makeTask(key, {}, () => 0.3); } catch (e) { assert.fail('makeTask threw for ' + key + ': ' + e.message); }
    const id = typeOf(task);
    assert.ok(id && ENTRIES[id], 'no explain entry for ' + key + ' (type ' + id + ', task key ' + task.key + ')');
    for (const lang of ['ru', 'en']) {
      const L = lessonFor(id, task, lang);
      assert.ok(L && L.steps.length >= 2 && L.h, 'lesson for ' + key + ' ' + lang);
      for (const st of L.steps) assert.ok(st.title && st.text, 'step text ' + key + ' ' + lang);
    }
    types.add(id); n++;
  }
  assert.ok(n > 40, 'a real number of tasks was checked: ' + n);
  for (const t of ['note', 'pitch', 'staff', 'hands', 'interval', 'chord', 'prog', 'bthird', 'bfifth', 'boctave', 'bthirds', 'btriad']) assert.ok(types.has(t), 'type seen: ' + t);
});

test('audit: every entry has ru and en [title, what, what for]; every term it names exists; screens map to entries', () => {
  for (const [id, e] of Object.entries(ENTRIES)) {
    for (const lang of ['ru', 'en']) { assert.equal(e[lang].length, 3, id + ' ' + lang); for (const x of e[lang]) assert.ok(x.length > 3, id + ' ' + lang + ' text'); assert.ok(e[lang][1].length > 30 && e[lang][2].length > 20, id + ' ' + lang + ' says what and what for'); }
    for (const t of e.terms) assert.ok(TERMS[t], id + ' names term ' + t);
  }
  for (const [id, T] of Object.entries(TERMS)) for (const lang of ['ru', 'en']) assert.ok(T[lang][0] && T[lang][1].length > 20, 'term ' + id);
  for (const sc of EXPLAIN_SCREENS) if (sc !== 'train') assert.ok(ENTRIES[screenType(sc)], 'screen ' + sc);
  assert.deepEqual(Object.keys(TERMS).sort(), ['bar', 'beat', 'clef', 'interval', 'major', 'minor', 'octave', 'rest', 'root', 'semitone', 'third', 'triad']);
});

test('notes are named by letters only, never solfège', () => {
  const bad = /(^|[^А-Яа-я])(ре|ми|фа|соль|ля|си)([^А-Яа-я]|$)|до-?(диез|бемоль|мажор)|(ре|ми|фа|соль|ля|си)-?(диез|бемоль|мажор|минор)/i;
  const all = [];
  for (const e of Object.values(ENTRIES)) all.push(...e.ru, ...e.en);
  for (const t of Object.values(TERMS)) all.push(...t.ru, ...t.en);
  for (const x of all) assert.ok(!bad.test(x.replace(/\bи\b/g, 'AND')), x.slice(0, 50));
  for (const s of INTERVALS.slice(1)) for (const lang of ['ru', 'en']) {
    const task = { key: 'int:+' + s.semis, kind: 'interval', staff: [{ m: 60 }, { m: 60 + s.semis }] };
    for (const st of lessonFor('interval', task, lang).steps) assert.ok(!bad.test(st.text.replace(/\bи\b/g, 'AND')), st.text);
  }
});

test('one wording of the interval rule: letters first, semitones second, the answer never named without a root', () => {
  assert.equal(ivlRule(3), 'A 3rd is 3 letters: count the first note as 1, then 2, 3. Press the first and the last; the ones between are counted, not pressed.');
  assert.equal(ivlRule(3, 'C'), 'A 3rd is 3 letters: count the first note as 1, C 1 · D 2 · E 3. Press C and E. D is counted, not pressed.');
  assert.match(ivlRule(8, 'F'), /^An octave is 8 letters: .* F 8\. Press F and the next F up\./);
  assert.match(ivlRule(5, 'E', false), /^A 5th is 5 letters down: .*E 1 · D 2 · C 3 · B 4 · A 5/);
  assert.match(ivlRule(4, null, true, 'second'), /Press only the last one/);
  assert.ok(!/[A-G] \d ·/.test(ivlRule(5)), 'no letters without a root');
});

test('interval lesson: four steps, real keys, five help levels, a mistake line that counts letters', () => {
  const task = makeTask('build:third@60', {});
  const L = lessonFor('bthird', task, 'ru');
  assert.deepEqual(L.steps.map((x) => x.title), ['Считаем буквы', 'Считаем полутона', 'Как это звучит', 'Попробуй']);
  assert.deepEqual(L.ids, [60, 64]);
  assert.deepEqual(L.steps[0].nums, { 60: 1, 62: 2, 64: 3 }, 'C4 = 1, D4 = 2, E4 = 3');
  assert.deepEqual(L.steps[1].nums, { 61: 1, 62: 2, 63: 3, 64: 4 }, 'four semitones');
  assert.match(L.steps[1].text, /4 полутона.*большая терция/);
  assert.deepEqual(L.steps[2].play.map((p) => p.id), ['seq', 'tog']);
  assert.match(L.bad([60, 62]), /большая секунда.*2 буквы.*Нужна терция: 3 буквы/);
  assert.match(L.bad([60, 61]), /чёрная клавиша/);
  assert.match(L.bad([60, 59]), /ниже/);
  assert.equal(L.good, 'Верно: C4 + E4, большая терция.');
  const En = lessonFor('bthird', task, 'en');
  assert.match(En.bad([60, 62]), /^You pressed C4 and D4: that is a major 2nd: 2 letters\. We need a 3rd: 3 letters\.$/);
  const turn = L.steps[3].turn;
  const lit = (h) => Object.keys(turnView(turn, h).marks).map(Number);
  assert.deepEqual(lit(0), [60, 64]); assert.deepEqual(lit(1), [60, 64]); assert.deepEqual(lit(2), [60]); assert.deepEqual(lit(3), []); assert.deepEqual(lit(4), []);
  assert.deepEqual(turnView(turn, 3).labels, { 60: 'C4' }, 'find the second: only the first key is named');
  assert.deepEqual(turnView(turn, 4).labels, {});
  assert.equal(turnView(turn, 4, [60, 64]).marks[64], 'ok'); assert.equal(turnView(turn, 4, [62]).marks[62], 'bad');
});

test('interval lesson for the trainer task (int:) and every interval up and down', () => {
  for (const s of INTERVALS.slice(1)) for (const sign of ['+', '-']) {
    const task = makeTask('int:' + sign + s.semis, {}, () => 0.4);
    const p = ivlParams(task);
    assert.equal(p.s, s.semis); assert.equal(p.n, s.steps + 1); assert.equal(p.up, sign === '+');
    const L = lessonFor('interval', task, 'en');
    assert.equal(L.steps.length, 4);
    assert.ok(L.ids[0] < L.ids[1] && L.ids[1] - L.ids[0] === s.semis);
    assert.ok(L.lo >= 21 && L.hi <= 108);
  }
});

test('terms: the gate asks once per term, the union is kept on Restore, help levels move like the keyboard course', () => {
  assert.deepEqual(termsFor('bthird'), ['interval', 'third']);
  const X = emptyExplain();
  assert.deepEqual(unseenTerms(X, 'interval'), ['interval', 'semitone']);
  markSeen(X, 'interval', 5);
  assert.deepEqual(unseenTerms(X, 'interval'), ['semitone']);
  markSeen(X, ['interval', 'semitone'], 9);
  assert.equal(X.seen.interval, 5, 'the first time stays');
  assert.deepEqual(unseenTerms(X, 'interval'), []);
  const m = mergeExplain({ seen: { interval: 7 }, lang: 'en', help: { ivl: 1 } }, { seen: { interval: 3, third: 4, junk: 1 }, lang: 'ru', help: { ivl: 3 } });
  assert.deepEqual(m.seen, { interval: 3, third: 4 }); assert.equal(m.lang, 'en'); assert.equal(m.help.ivl, 3);
  assert.equal(mergeExplain(null, null), null);
  assert.equal(nextHelp(0, true), 1); assert.equal(nextHelp(4, true), 4); assert.equal(nextHelp(2, false, 1), 2); assert.equal(nextHelp(2, false, 2), 1); assert.equal(nextHelp(0, false, 5), 0);
  const T = termLesson('third', 'en');
  assert.equal(T.steps.length, 1); assert.deepEqual(T.ids, [60, 64]);
  assert.equal(termLesson('beat', 'ru').steps[0].kb, false, 'beat has no keyboard');
});

test('cause of a wrong key: letters, sign, direction, black, other', () => {
  const third = makeTask('build:third@60', {});
  assert.equal(causeOf(third, [62]), 'letters');
  assert.equal(causeOf(third, [65]), 'letters');
  assert.equal(causeOf(third, [61]), 'black');
  assert.equal(causeOf(third, [59]), 'direction');
  const maj = makeTask('build:third-major@60', {}); // C4 + E4; E♭4 is the sign
  assert.equal(causeOf(maj, [63]), 'sign');
  const iv = makeTask('int:+4', {}, () => 0.2);
  const [r, t] = [iv.staff[0].m, iv.staff[1].m];
  assert.equal(causeOf(iv, [t - 1]), 'sign');
  assert.equal(causeOf(iv, [r - 1]), 'direction');
  assert.equal(causeOf(null, [1]), null); assert.equal(causeOf(third, []), null);
  assert.equal(causeOf(makeTask('chord:major:C', {}), [61]), 'chord');
});

test('the explain reason makes an answer dependent; build:step is gone', () => {
  assert.deepEqual(depReasons({ explain: true }), ['explain']);
  assert.deepEqual(depReasons({ hint: true, explain: true }), ['hint', 'explain']);
  assert.equal(depReasons({}), null);
  assert.equal(hTask('build:step'), null, 'no task, no "Minor third" by accident');
  for (const sk of SKILLS) for (const k of (sk.task && sk.task.keys) || []) assert.ok(k !== 'build:step', sk.id);
  assert.ok(hTask('build:third@60') && hTask('build:triad@Am') && hTask('build:third-minor@62'));
});

test('0.55.0: the song screen has one entry per mode, the rhythm course and the song screen open it', () => {
  assert.deepEqual(['notes', 'recall', 'rhythm', 'perf'].map((m) => screenType('song', m)), ['songn', 'songc', 'songr', 'songp']);
  assert.equal(screenType('song'), 'songn');
  assert.equal(screenType('rcx'), 'rcx');
  for (const id of ['songn', 'songc', 'songr', 'songp']) for (const lang of ['ru', 'en']) { const L = lessonFor(id, null, lang); assert.ok(L && L.steps.length >= 2, id + ' ' + lang); }
});
