import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';

test('read pool: treble first, ledger lines, then bass; clef filters', () => {
  const all = E.readPool('Auto').map((k) => +k.slice(6));
  assert.equal(all.length, 12 + 3 + 10 + 4);
  assert.equal(new Set(all).size, all.length);
  assert.deepEqual(all.slice(0, 3), [67, 60, 72]); // treble G, Middle C, treble C first
  assert.ok(all.slice(0, 12).every((m) => m >= 60 && m <= 79)); // treble C4-G5
  assert.deepEqual(all.slice(12, 15), [81, 83, 84]); // ledger lines above
  assert.ok(all.slice(15).every((m) => m < 60)); // bass clef last
  assert.ok(E.readPool('Treble').every((k) => E.clefOf(+k.slice(6)) === 'treble'));
  assert.ok(E.readPool('Bass').every((k) => E.clefOf(+k.slice(6)) === 'bass'));
  assert.ok(E.readPool().every((k) => E.isReadKey(k) && E.kindOf(k) === 'note'));
});

test('read pool: only white keys, every key is a valid stored item key', () => {
  for (const k of E.readPool()) { assert.ok(E.isWhite(+k.slice(6))); assert.match(k, /^staff:\d+$/); }
});

test('bass notes open only after the treble notes have settled', () => {
  const pool = E.readPool('Auto'), items = {};
  const active = () => E.activePool(pool, items).map((k) => +k.slice(6));
  assert.deepEqual(active(), [67, 60, 72]);
  for (const k of pool.slice(0, 15)) items[k] = { n: 5, first: 5, err: 0, hints: 0, streak: 5, avg: 1500, last: 1, box: 3, conf: {} };
  assert.ok(active().includes(55) === false || active().filter((m) => m < 60).length <= 3); // at most 3 new bass notes at once
  assert.ok(active().some((m) => m < 60)); // and the bass clef is in rotation now
});

test('where the note sits, in words', () => {
  assert.equal(E.whereText(64), 'the bottom line of the treble staff');
  assert.equal(E.whereText(67), 'the 2nd line of the treble staff');
  assert.equal(E.whereText(71), 'the middle line of the treble staff');
  assert.equal(E.whereText(77), 'the top line of the treble staff');
  assert.equal(E.whereText(65), 'the 1st space of the treble staff, counted from the bottom');
  assert.equal(E.whereText(60), 'the 1st ledger line below the treble staff');
  assert.equal(E.whereText(62), 'the space just below the treble staff');
  assert.equal(E.whereText(79), 'the space just above the treble staff');
  assert.equal(E.whereText(81), 'the 1st ledger line above the treble staff');
  assert.equal(E.whereText(84), 'the 2nd ledger line above the treble staff');
  assert.equal(E.whereText(43), 'the bottom line of the bass staff');
  assert.equal(E.whereText(53), 'the 4th line of the bass staff');
  assert.equal(E.whereText(57), 'the top line of the bass staff');
  assert.equal(E.whereText(41), 'the space just below the bass staff');
  assert.equal(E.whereText(40), 'the 1st ledger line below the bass staff');
  assert.equal(E.whereText(36), 'the 2nd ledger line below the bass staff');
});

test('read task and answer check', () => {
  const t = E.makeReadTask('staff:64');
  assert.equal(t.letter, 'E'); assert.equal(t.clef, 'treble'); assert.equal(t.key, 'staff:64');
  assert.equal(t.steps[0].ids[0], 64);
  assert.deepEqual(E.answerRead(t, 'E'), { ok: true, id: 64 });
  assert.deepEqual(E.answerRead(t, 'F'), { ok: false, id: 65 }); // nearest F to E4
  assert.deepEqual(E.answerRead(t, 'D'), { ok: false, id: 62 });
  assert.deepEqual(E.answerRead(E.makeReadTask('staff:60'), 'B'), { ok: false, id: 59 }); // B below, not B above
  assert.equal(E.makeReadTask('staff:43').clef, 'bass');
});

test('the same item key as the Notes staff trainer (shared stats)', () => {
  const a = E.makeReadTask('staff:67'), b = E.makeTask('staff:67', {});
  assert.equal(a.key, b.key); assert.equal(a.kind, b.kind);
  assert.deepEqual(a.steps[0].ids, b.steps[0].ids);
  const items = {};
  E.recordAnswer(items, 'staff:67', { ms: 1500, errs: 0, hints: 0 });
  assert.equal(items['staff:67'].box, 1);
});

test('stage intro once, progress counts settled notes', () => {
  const items = {};
  assert.match(E.stageIntro(items, 'staff:67'), /^Treble clef/);
  items['staff:60'] = { n: 1, box: 0 };
  assert.equal(E.stageIntro(items, 'staff:67'), ''); // a note of the stage was already answered
  assert.match(E.stageIntro(items, 'staff:55'), /^Bass clef/);
  let p = E.readProgress(items);
  assert.equal(p.id, 'treble'); assert.equal(p.got, 0); assert.equal(p.of, 12);
  for (const k of E.readPool().slice(0, 12)) items[k] = { n: 3, box: 2 };
  p = E.readProgress(items);
  assert.equal(p.id, 'tledger'); assert.equal(p.total, 12);
  for (const k of E.readPool()) items[k] = { n: 3, box: 2 };
  assert.equal(E.readProgress(items).done, true);
  assert.equal(E.readProgress({}, 'Bass').id, 'bass');
});

test('attempt log entry of a read answer', () => {
  const t = E.makeReadTask('staff:64');
  const e = E.attemptEntry({ task: t, res: { ms: 1200, errs: 1, hints: 0, wrong: [65] }, now: 5, shownAt: 0, mode: 'read' });
  assert.equal(e.key, 'staff:64'); assert.equal(e.mode, 'read'); assert.deepEqual(e.wrong, [65]); assert.equal(e.first, 0);
  const data = E.emptyData();
  E.logAttempt(data, e);
  assert.equal(data.log.length, 1);
});
