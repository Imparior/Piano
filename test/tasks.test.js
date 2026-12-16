import { test } from 'node:test';
import assert from 'node:assert/strict';
import { poolFor, makeTask, itemLabel, kindOf, mixPools, RANGE, landmark, groupSize, article } from '../js/engine/tasks.js';
import { createMatcher } from '../js/engine/matcher.js';

const seq = (vals) => { let i = 0; return () => vals[i++ % vals.length]; };

test('note pools in teaching order', () => {
  assert.deepEqual(poolFor('note', { notes: { keys: 'White' } }), ['note:0', 'note:5', 'note:4', 'note:11', 'note:2', 'note:7', 'note:9']);
  assert.equal(poolFor('note', { notes: { keys: 'Black' } }).length, 5);
  assert.equal(poolFor('note', { notes: { keys: 'All' } }).length, 12);
  assert.equal(poolFor('note').length, 7); // defaults
});

test('interval pools', () => {
  assert.deepEqual(poolFor('interval', { intervals: { max: 3, dir: 'Up' } }), ['int:+1', 'int:+2', 'int:+3']);
  assert.deepEqual(poolFor('interval', { intervals: { max: 2, dir: 'Both' } }), ['int:+1', 'int:-1', 'int:+2', 'int:-2']);
  assert.equal(poolFor('interval', { intervals: { max: 12, dir: 'Down' } }).length, 12);
});

test('chord pools: default major and minor on 8 roots, spelled roots', () => {
  const p = poolFor('chord', { chords: { major: true, minor: true } });
  assert.equal(p.length, 16);
  // basics first: C, F, G, Am, (G7), Dm, Em, D, E, A; rarer chords such as Cm, Fm, E♭ after them
  assert.deepEqual(p.slice(0, 9), ['chord:major:C', 'chord:major:F', 'chord:major:G', 'chord:minor:A', 'chord:minor:D', 'chord:minor:E', 'chord:major:D', 'chord:major:E', 'chord:major:A']);
  assert.ok(p.indexOf('chord:minor:C') > 8 && p.indexOf('chord:minor:F') > 8 && p.indexOf('chord:major:E♭') > 8);
  assert.deepEqual(poolFor('chord', { chords: { major: true, minor: true, dom7: true } }).slice(0, 5), ['chord:major:C', 'chord:major:F', 'chord:major:G', 'chord:minor:A', 'chord:dom7:G']);
  assert.deepEqual(poolFor('chord', { chords: { major: true, mode: 'Progression' } }), ['prog:C', 'prog:G', 'prog:F']);
  assert.ok(p.includes('chord:major:E♭') && p.includes('chord:minor:B♭'));
  const d = poolFor('chord', { chords: { major: false, minor: false, diminished: true } });
  assert.ok(d.includes('chord:diminished:D♯')); // not E♭ G♭ B𝄫
  const inv = poolFor('chord', { chords: { major: true, minor: false, inversions: true } });
  assert.deepEqual(inv.slice(0, 5), ['chord:major:C', 'chord:major:F', 'chord:major:G', 'chord:major:D', 'chord:major:E']);
});

test('note task', () => {
  const t = makeTask('note:3', { blackNames: 'both' });
  assert.equal(t.kind, 'note');
  assert.equal(t.title, 'D♯ / E♭');
  assert.equal(t.sub, 'black key · any octave');
  assert.deepEqual(t.steps[0].ids, [3]);
  assert.equal(t.steps[0].exact, false);
  assert.deepEqual(t.steps[0].disp, [63]);
  assert.equal(makeTask('note:3', { blackNames: 'flat' }).title, 'E♭');
  assert.equal(makeTask('note:0').sub, 'white key · any octave');
  const ex = makeTask('note:0', { notes: { range: [48, 71] } }, seq([0.9]));
  assert.equal(ex.steps[0].exact, true);
  assert.deepEqual(ex.steps[0].ids, [60]);
  assert.equal(ex.sub, 'white key · octave 4');
});

test('interval task: spelled target, root neutral, in range', () => {
  for (let i = 0; i < 50; i++) {
    for (const key of ['int:+3', 'int:-5', 'int:+12', 'int:-12', 'int:+11']) {
      const t = makeTask(key, {}, Math.random);
      const s = t.steps[1];
      const target = s.disp[0];
      assert.ok(target >= RANGE[0] && target <= RANGE[1], key + ' ' + target);
      assert.ok(s.root >= RANGE[0] && s.root <= RANGE[1]);
      assert.equal(Math.abs(target - s.root), +key.slice(5));
      assert.deepEqual(t.steps.map((x) => x.ids), [[s.root % 12], [target], [s.root, target]]);
    }
  }
  const t = makeTask('int:+3', {}, seq([0]));
  assert.equal(t.title, 'Minor 3rd up from C'); // named, not "+3 from C"
  assert.equal(t.answer, 'E♭');
  assert.equal(t.sub, '3 semitones');
  assert.deepEqual(t.steps.map((x) => x.say), ['Start on any C · then 3 semitones up (count black keys too)', 'You played C4 · now 3 semitones up', 'Now both together: C4 + E♭4']);
  assert.deepEqual(t.staff, [{ m: 60, name: 'C' }, { m: 63, name: 'E♭' }]);
  assert.equal(t.steps[1].hintLab[63], 'E♭4');
  assert.deepEqual(t.steps[1].neutral, [60]);
  const o = makeTask('int:+12', {}, seq([0]));
  assert.deepEqual(o.steps[1].ids, [72]);
  assert.equal(o.title, 'Octave up from C');
  assert.equal(o.steps[1].say, 'You played C4 · now 12 semitones up');
  const d = makeTask('int:-1', {}, seq([0]));
  assert.equal(d.title, 'Minor 2nd down from D');
  assert.equal(d.sub, '1 semitone');
});

test('interval answer: one after the other, and holding the first note while adding the second finishes it', () => {
  const t = makeTask('int:+7', {}, seq([0]));
  const m = createMatcher();
  m.startTask(t, []);
  assert.equal(m.press(60, 0).type, 'step');
  assert.equal(m.press(67, 400).type, 'done'); // both are down: the third step is already met
  const m2 = createMatcher();
  m2.startTask(t, []);
  m2.press(60, 0); m2.release(60, 100);
  assert.equal(m2.press(67, 400).type, 'step');
  m2.release(67, 500);
  assert.equal(m2.press(60, 900).type, 'ok');
  assert.equal(m2.press(67, 950).type, 'done');
});

test('staff tasks: the Read notes stages (treble, ledger lines, bass), exact key, the name is the answer', () => {
  const p = poolFor('note', { notes: { prompt: 'Staff' } });
  assert.deepEqual(p.slice(0, 3), ['staff:67', 'staff:60', 'staff:72']);
  assert.deepEqual(p, poolFor('note', { notes: { prompt: 'Staff' }, read: { clef: 'Auto' } }));
  assert.ok(poolFor('note', { notes: { prompt: 'Staff' }, read: { clef: 'Bass' } }).every((k) => +k.slice(6) < 60));
  const t = makeTask('staff:53');
  assert.equal(t.title, '');
  assert.equal(t.answer, 'Bass F · F3');
  assert.deepEqual({ ...t.steps[0], hints: undefined }, { ids: [53], exact: true, neutral: [], disp: [53], hintLab: { 53: 'F' }, hv: 'land', hints: undefined });
  assert.equal(t.clef, 'bass');
  assert.equal(makeTask('staff:67').clef, 'treble');
  assert.match(t.steps[0].hints[0], /F sits left of the three black keys\. You need octave 3/);
  assert.equal(kindOf('staff:53'), 'note');
  assert.equal(itemLabel('staff:53'), 'F3 on the staff');
});

test('progression: I IV I V7 I, common tones may stay down', () => {
  const t = makeTask('prog:C');
  assert.deepEqual(t.prog, ['C', 'F', 'C', 'G7', 'C']);
  assert.deepEqual(t.steps.map((s) => s.ids), [[0, 4, 7], [5, 9, 0], [0, 4, 7], [7, 11, 2, 5], [0, 4, 7]]);
  // root position, no inversions (it showed F as C F A and G7 as B D F G): C E G, F A C, G B D F, all inside C4-B5
  assert.deepEqual(t.steps.map((s) => s.disp), [[60, 64, 67], [65, 69, 72], [60, 64, 67], [67, 71, 74, 77], [60, 64, 67]]);
  assert.equal(t.steps[1].tones, 'F – A – C');
  assert.equal(t.steps[0].hints[0], 'C E G → F A C → C E G → G B D F → C E G · every chord from its root');
  for (const k of ['prog:C', 'prog:G', 'prog:F']) {
    for (const st of makeTask(k).steps) {
      assert.ok(st.disp.every((m) => m >= 60 && m <= 83), k + ' ' + st.name + ' fits the two-octave phone keyboard');
      assert.equal(st.disp[0] % 12, st.ids[0], k + ' ' + st.name + ': the root is the lowest key');
      assert.deepEqual([...st.disp].sort((a, b) => a - b), st.disp, 'keys go up from the root');
    }
  }
  assert.deepEqual(makeTask('prog:F').steps.map((s) => s.name), ['F', 'B♭', 'F', 'C7', 'F']);
  const m = createMatcher();
  m.startTask(t, []);
  m.press(60, 0); m.press(64, 10);
  assert.equal(m.press(67, 20).type, 'step');
  m.release(64, 300); m.release(67, 310); // C stays down
  m.press(65, 400);
  assert.equal(m.press(69, 410).type, 'step'); // F A + the held C = F major
  assert.equal(itemLabel('prog:C'), 'I – IV – I – V7 – I in C');
  assert.equal(mixPools({}).length, 3);
});

test('chord task: E♭ major, any octave', () => {
  const t = makeTask('chord:major:E♭');
  assert.equal(t.title, 'E♭');
  assert.equal(t.sub, 'any octave, any order'); // the tones are the answer: not in the prompt
  assert.equal(t.tones, 'E♭ – G – B♭');
  assert.deepEqual(t.steps[0].ids.sort((a, b) => a - b), [3, 7, 10]);
  assert.deepEqual(t.steps[0].disp, [63, 67, 70]);
  assert.deepEqual(t.steps[0].hintLab, { 63: 'E♭', 67: 'G', 70: 'B♭' });
  assert.equal(makeTask('chord:dom7:G').title, 'G7');
});

test('chord task: inversion sets bass and stays in range', () => {
  const t = makeTask('chord:major:C:1');
  assert.equal(t.title, 'C/E');
  assert.equal(t.sub, 'E lowest');
  assert.equal(t.tones, 'E – G – C');
  assert.equal(t.steps[0].bass, 4);
  for (const key of ['chord:maj7:B:3', 'chord:major:B♭:2', 'chord:minor:E:1', 'chord:dom7:A:3']) {
    const d = makeTask(key).steps[0].disp;
    assert.ok(d[0] >= RANGE[0] && d[d.length - 1] <= RANGE[1], key + ' ' + d);
  }
});

test('every pool item makes a task the matcher can solve with its own disp keys', () => {
  const opts = {
    notes: { keys: 'All' }, intervals: { max: 12, dir: 'Both' },
    chords: { major: true, minor: true, diminished: true, augmented: true, sus2: true, sus4: true, dom7: true, maj7: true, min7: true, inversions: true },
  };
  const prog = { chords: { mode: 'Progression' } }, stf = { notes: { prompt: 'Staff' } };
  for (const [kind, o] of [['note', opts], ['interval', opts], ['chord', opts], ['chord', prog], ['note', stf]]) {
    for (const key of poolFor(kind, o)) {
      assert.equal(kindOf(key), kind);
      const t = makeTask(key, opts);
      assert.ok((t.title || t.answer) && t.sub && !/\?|undefined|NaN/.test(t.title + t.sub + (t.answer || '')), key + ': ' + t.title + ' / ' + t.sub);
      assert.ok(itemLabel(key) && !/undefined|NaN/.test(itemLabel(key)));
      const m = createMatcher();
      m.startTask(t);
      let r, now = 0;
      // every step in turn, keys lifted in between (a new step ignores keys still held unless it says keep)
      for (const s of t.steps) { for (const midi of s.disp) r = m.press(midi, now); now += 1000; for (const midi of s.disp) m.release(midi, now); now += 1000; }
      assert.equal(r.type, 'done', key);
      assert.equal(r.errs, 0, key);
    }
  }
});

test('itemLabel', () => {
  assert.equal(itemLabel('note:10', 'both'), 'A♯ / B♭');
  assert.equal(itemLabel('note:10', 'flat'), 'B♭');
  assert.equal(itemLabel('int:+6'), 'Tritone up');
  assert.equal(itemLabel('int:-2'), 'Major 2nd down');
  assert.equal(itemLabel('chord:minor:A'), 'Am');
  assert.equal(itemLabel('chord:major:C:2'), 'C/G');
});

import { poolFor as _pool, makeTask as _make, itemLabel as _label, kindOf as _kind, SPANS as _SPANS } from '../js/engine/index.js';
import { test as _t } from 'node:test';
import _assert from 'node:assert/strict';

_t('exact octave: pool starts at middle C and stays inside the span', () => {
  const pool = _pool('note', { notes: { keys: 'White', octave: 'Exact', span: 'wide' } });
  _assert.equal(pool[0], 'pitch:60');

  const [lo, hi] = _SPANS.wide;
  _assert.ok(pool.every((k) => { const m = +k.slice(6); return m >= lo && m <= hi && [0, 2, 4, 5, 7, 9, 11].includes(m % 12); }));
  _assert.equal(new Set(pool).size, pool.length);
});

_t('exact octave: the first items already spread over several octaves of the chosen range', () => {
  const pool = _pool('note', { notes: { keys: 'White', octave: 'Exact', span: 'full' } });
  _assert.deepEqual(pool.slice(0, 10).map((k) => _label(k)), ['C4', 'F4', 'C3', 'E4', 'F3', 'C5', 'B4', 'E3', 'F5', 'C2']);
  _assert.equal(new Set(pool.slice(0, 10).map((k) => _label(k).slice(-1))).size, 4);
});

_t('exact octave: full span covers A0..C8 with all keys', () => {
    const pool = _pool('note', { notes: { keys: 'All', octave: 'Exact', span: 'full' } });
    _assert.equal(pool.length, 88);
  });

_t('exact octave: task needs the exact key, label has octave', () => {
  const t = _make('pitch:60', { notes: { octave: 'Exact' } });
  _assert.equal(t.title, 'C4');
  _assert.deepEqual(t.steps[0].ids, [60]);
  _assert.equal(t.steps[0].exact, true);
  _assert.equal(_kind('pitch:60'), 'note');
  _assert.equal(_label('pitch:95'), 'B6');
  _assert.equal(_label('pitch:63', 'flat'), 'E♭4');
  _assert.equal(_make('pitch:61').title, 'C♯4 / D♭4');
});

_t('any octave pool is unchanged', () => {
  _assert.equal(_pool('note', { notes: { keys: 'White' } })[0], 'note:0');
});

test('interval: the first note is accepted in any octave, the next ones are counted from the key pressed', () => {
  const t = makeTask('int:-2', {}, seq([0.9])); // root nominal A5
  const m = createMatcher();
  m.startTask(t, []);
  assert.equal(m.press(57, 0).type, 'step'); // A3, another octave than the one shown
  assert.equal(m.step.say, 'You played A3 · now 2 semitones down');
  assert.deepEqual(m.step.disp, [55]);
  assert.deepEqual(m.step.count.map((c) => [c.m, c.n]), [[56, 1], [55, 2]]);
  assert.equal(m.press(81 - 2, 400).type, 'wrong'); // the note counted from the shown A would be wrong now
  m.release(79, 450); m.release(57, 480);
  assert.equal(m.press(55, 600).type, 'step');
  assert.equal(m.step.say, 'Now both together: A3 + G3');
  assert.deepEqual(m.step.ids, [57, 55]);
  assert.equal(m.press(57, 700).type, 'done');
  // a letter that is not the root is wrong in the first step
  const m2 = createMatcher();
  m2.startTask(makeTask('int:+4', {}, seq([0])), []);
  assert.equal(m2.press(61, 0).type, 'wrong');
});

test('every task step carries three hints; only the last one gives the key away', () => {
  for (const key of ['note:7', 'note:1', 'pitch:55', 'staff:67', 'int:+3', 'int:-7', 'chord:major:E♭', 'chord:dom7:G', 'prog:C']) {
    const t = makeTask(key, {}, seq([0.3]));
    for (const st of t.steps) {
      assert.equal(st.hints.length, 3, key);
      assert.ok(st.hv, key);
    }
  }
  const g = makeTask('note:7').steps[0].hints;
  assert.deepEqual(g, ['G sits between the 1st and 2nd of the three black keys.', 'Letters are on the white keys. Any G counts.', 'Here is a G. Any G on the keyboard counts.']);
  assert.equal(makeTask('note:1', { blackNames: 'sharp' }).steps[0].hints[0], 'C♯ is the 1st of the two black keys.');
  assert.equal(makeTask('chord:minor:A').steps[0].hints[0], 'A – C – E: press them all together, any octave.');
});

test('landmarks of the twelve notes and the interval rules', () => {
  const L = [0, 2, 4, 5, 7, 9, 11].map((pc) => landmark(pc));
  assert.deepEqual(L, ['C sits left of the two black keys.', 'D sits between the two black keys.', 'E sits right of the two black keys.', 'F sits left of the three black keys.', 'G sits between the 1st and 2nd of the three black keys.', 'A sits between the 2nd and 3rd of the three black keys.', 'B sits right of the three black keys.']);
  assert.equal(landmark(3, 'D♯ / E♭'), 'D♯ / E♭ is the 2nd of the two black keys.');
  assert.equal(groupSize(7), 3); assert.equal(groupSize(2), 2); assert.equal(groupSize(1), 2);
  assert.equal(article('G'), 'a G'); assert.equal(article('A'), 'an A');
  const rule = (k) => makeTask(k, {}, seq([0.3])).steps[1].hints[0];
  assert.equal(rule('int:+1').slice(0, 24), 'The very next key to the');
  assert.match(rule('int:+2'), /^A 2nd is 2 letters: count the first note as 1, \w 1 · \w 2\. Press \w and \w \(the very next letter\)\. Major 2nd = 2 semitones\.$/);
  assert.match(rule('int:+3'), /^A 3rd is 3 letters: count the first note as 1, \w 1 · \w 2 · \w 3\. Press \w and \w\. \w is counted, not pressed\. Minor 3rd = 3 semitones\.$/);
  assert.match(rule('int:+7'), /^A 5th is 5 letters: count the first note as 1, (\w \d · ){4}\w 5\. Press \w and \w\. The letters between are counted, not pressed\. Perfect 5th = 7 semitones\.$/);
  assert.match(rule('int:-5'), /^A 4th is 4 letters down: /);
  assert.match(rule('int:+6'), /halfway to the octave/);
  assert.match(rule('int:+12'), /^The same letter, 12 semitones away/);
});

test('both hands: the same note in two octaves', () => {
  const p = poolFor('note', { notes: { hands: 'Both' } });
  assert.deepEqual(p.slice(0, 3), ['hands:0', 'hands:5', 'hands:4']);
  assert.ok(poolFor('note', { notes: { hands: 'Both', keys: 'All' } }).length === 12);
  assert.deepEqual(poolFor('note', { notes: { hands: 'Both', prompt: 'Staff' } })[0], 'staff:67'); // the staff prompt wins
  const t = makeTask('hands:7');
  assert.equal(t.kind, 'note'); assert.equal(kindOf('hands:7'), 'note');
  assert.equal(t.title, 'G'); assert.equal(t.k, 'Find the note with both hands');
  const s = t.steps[0];
  assert.deepEqual([s.ids, s.exact, s.pair, s.disp], [[7], false, true, [55, 67]]);
  assert.equal(s.hints.length, 3);
  assert.match(s.hints[2], /Left hand G3, right hand G4/);
  assert.equal(itemLabel('hands:7'), 'G with both hands');
  assert.equal(itemLabel('hands:1', 'flat'), 'D♭ with both hands');
});

test('groups: a list is grouped by kind, runs are 5-8 tasks', async () => {
  const R = await import('../js/engine/read.js');
  assert.deepEqual(['note:0', 'hands:0', 'staff:60', 'pitch:60', 'int:+4', 'chord:major:C', 'prog:C', 'build:third', 'build:triad@C'].map(R.groupOf), ['note', 'hands', 'staff', 'pitch', 'interval', 'chord', 'prog', 'build', 'build']);
  assert.deepEqual(R.groupKeys(['note:0', 'chord:major:C', 'note:5', 'hands:4', 'chord:minor:A', 'note:2']), ['note:0', 'note:5', 'note:2', 'chord:major:C', 'chord:minor:A', 'hands:4']);
  assert.equal(R.runLength(20, 3), 7); assert.equal(R.runLength(10, 3), 5); assert.equal(R.runLength(40, 3), 8); assert.equal(R.runLength(20, 4), 5);
  for (const g of Object.keys(R.GROUP_LABEL)) assert.ok(R.GROUP_LABEL[g].length);
});

test('chord rep with an exact octave: exact keys, stats stay on the base chord', async () => {
  const { createMatcher } = await import('../js/engine/matcher.js');
  const t = makeTask('chord:major:E♭:1@3');
  assert.equal(t.key, 'chord:major:E♭');
  assert.equal(t.rep, 'chord:major:E♭:1@3');
  assert.deepEqual(t.steps[0].ids, [55, 58, 63]);
  assert.equal(t.title, 'E♭/G');
  assert.equal(t.sub, 'from G3');
  assert.equal(t.tones, 'G3 – B♭3 – E♭4');
  const m = createMatcher();
  m.startTask(t);
  assert.equal(m.press(67, 0).type, 'wrong', 'right letter, other octave');
  m.release(67, 10);
  m.press(55, 100); m.press(58, 110);
  assert.equal(m.press(63, 120).type, 'done');
  assert.equal(makeTask('chord:minor:A@5').steps[0].ids[0], 81);
  assert.equal(makeTask('chord:major:C@4').sub, 'from C4');
});

test('interval: the second note is always a real key (MIDI 21-108), whatever octave the first note was played in', () => {
  for (const [key, edge] of [['int:+7', 108], ['int:+12', 100], ['int:-7', 21], ['int:-12', 24], ['int:+1', 107], ['int:-5', 23]]) {
    const t = makeTask(key, {}, seq([0]));
    let first = edge; while (first % 12 !== t.steps[0].ids[0]) first += edge > 60 ? -1 : 1; // the key of the task's letter nearest the edge
    const m = createMatcher();
    m.startTask(t, []);
    assert.equal(m.press(first, 0).type, 'step', key);
    const ids = t.steps[1].ids; // the matcher puts the resolved step in the task
    assert.ok(ids.every((x) => x >= 21 && x <= 108), key + ' ' + ids);
    const other = ids[0];
    const semis = Math.abs(+key.slice(4)), diff = key[4] === '+' ? other - first : first - other;
    assert.equal(((diff % 12) + 12) % 12, semis % 12, key + ' still the named interval modulo the octave');
  }
});
