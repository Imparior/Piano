import { test } from 'node:test';
import assert from 'node:assert/strict';
import { poolFor, makeTask, itemLabel, kindOf, mixPools, RANGE } from '../js/engine/tasks.js';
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
      assert.deepEqual(t.steps.map((x) => x.ids), [[s.root], [target], [s.root, target]]);
    }
  }
  const t = makeTask('int:+3', {}, seq([0]));
  assert.equal(t.title, 'Minor 3rd up from C'); // named, not "+3 from C"
  assert.equal(t.answer, 'E♭');
  assert.equal(t.sub, '3 semitones');
  assert.deepEqual(t.steps.map((x) => x.say), ['play C first', 'now the note a 3rd higher', 'now both together']);
  assert.deepEqual(t.staff, [{ m: 60, name: 'C' }, { m: 63, name: 'E♭' }]);
  assert.equal(t.steps[0].hintLab[63], 'E♭');
  assert.deepEqual(t.steps[1].neutral, [60]);
  const o = makeTask('int:+12', {}, seq([0]));
  assert.deepEqual(o.steps[1].ids, [72]);
  assert.equal(o.title, 'Octave up from C');
  assert.equal(o.steps[1].say, 'now the note an octave higher');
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

test('staff tasks: landmarks first, exact key, the name is the answer', () => {
  const p = poolFor('note', { notes: { prompt: 'Staff' } });
  assert.deepEqual(p.slice(0, 3), ['staff:60', 'staff:67', 'staff:53']);
  const t = makeTask('staff:53');
  assert.equal(t.title, '');
  assert.equal(t.answer, 'Bass F · F3');
  assert.deepEqual(t.steps[0], { ids: [53], exact: true, neutral: [], disp: [53], hintLab: { 53: 'F' } });
  assert.equal(kindOf('staff:53'), 'note');
  assert.equal(itemLabel('staff:53'), 'F3 on the staff');
});

test('progression: I IV I V7 I, common tones may stay down', () => {
  const t = makeTask('prog:C');
  assert.deepEqual(t.prog, ['C', 'F', 'C', 'G7', 'C']);
  assert.deepEqual(t.steps.map((s) => s.ids), [[0, 4, 7], [5, 9, 0], [0, 4, 7], [7, 11, 2, 5], [0, 4, 7]]);
  assert.deepEqual(makeTask('prog:F').steps.map((s) => s.name), ['F major', 'B♭ major', 'F major', 'C7', 'F major']);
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
  assert.equal(t.title, 'E♭ major');
  assert.equal(t.sub, 'any octave, any order'); // the tones are the answer: not in the prompt
  assert.equal(t.tones, 'E♭ – G – B♭');
  assert.deepEqual(t.steps[0].ids.sort((a, b) => a - b), [3, 7, 10]);
  assert.deepEqual(t.steps[0].disp, [63, 67, 70]);
  assert.deepEqual(t.steps[0].hintLab, { 63: 'E♭', 67: 'G', 70: 'B♭' });
  assert.equal(makeTask('chord:dom7:G').title, 'G7');
});

test('chord task: inversion sets bass and stays in range', () => {
  const t = makeTask('chord:major:C:1');
  assert.equal(t.title, 'C major, 1st inversion');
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
  assert.equal(itemLabel('chord:minor:A'), 'A minor');
  assert.equal(itemLabel('chord:major:C:2'), 'C major · 2nd inv.');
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
