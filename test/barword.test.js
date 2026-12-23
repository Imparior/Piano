// 0.73.0 big check F8 (claim z02): one set of status words for a bar. The word is the facet's shown name; a bar that needs
// attention says so whatever rung it is on; a range takes its weakest bar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SHOWN, WORDS, WORD_NAME, wordOf, rangeWord, wordMark, wordSummary, sameTask, rangeMark } from '../js/engine/index.js';

test('words: the facet ladder plus Needs attention, each with a name', () => {
  assert.deepEqual(WORDS.filter((w) => w !== 'attention'), SHOWN);
  assert.ok(WORDS.every((w) => WORD_NAME[w]));
  assert.equal(wordOf({ shown: 'connected', attention: false }), 'connected');
  assert.equal(wordOf({ shown: 'connected', attention: true }), 'attention');
  assert.equal(wordOf(undefined), null);
});

test('a range: one bar = its own word; more bars = the fragment, attention if any bar has it', () => {
  const bar = (shown, attention = false) => ({ B: { shown, attention } });
  const F = { bars: [bar('connected'), bar('notes', true)], fragment: () => ({ shown: 'notes', attention: true, weakest: 1 }) };
  assert.equal(rangeWord(F, 0, 1, 'B'), 'connected');
  assert.equal(rangeWord(F, 1, 2, 'B'), 'attention');
  assert.equal(rangeWord(F, 0, 2, 'B'), 'attention');
  assert.equal(rangeWord(F, 0, 1, 'L'), null);
});

test('a bar only one hand plays: Both and that hand share one word, attention first, else the higher rung', () => {
  const F = { bars: [
    { B: { shown: 'notes' }, R: { shown: 'not-started' } },
    { B: { shown: 'learning' }, R: { shown: 'connected' } },
    { B: { shown: 'connected', attention: false }, L: { shown: 'notes', attention: true } },
    { B: { shown: 'learning' }, R: { shown: 'notes' }, L: { shown: 'notes' } },
  ] };
  sameTask(F);
  assert.deepEqual(F.bars.map((o) => [wordOf(o.B), wordOf(o.R || o.L)]), [['notes', 'notes'], ['connected', 'connected'], ['attention', 'attention'], ['learning', 'notes']]);
});

test('marks and counts', () => {
  const bar = (engine, attention = false) => ({ B: { engine, attention } });
  const F = { bars: [bar('verified'), bar('retained'), bar('verified', true)] };
  assert.deepEqual([0, 1, 2].map((b) => wordMark(F, b, 'B')), ['dot', 'ring', '']);
  assert.deepEqual([rangeMark(F, 0, 2, 'B'), rangeMark(F, 1, 2, 'B'), rangeMark(F, 0, 3, 'B')], ['dot', 'ring', '']);
  assert.equal(wordSummary(['not-started', null, 'notes', 'attention', 'notes', 'learning']), '1 needs attention · 1 learning · 2 notes learned');
});
