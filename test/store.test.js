import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyData, validBackup, mergeData, toBackup, parseBackup, loadData, saveData, STORAGE_KEY,
} from '../js/engine/store.js';
import { recordAnswer } from '../js/engine/adaptive.js';

const memStorage = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m };
};

test('empty data and validation', () => {
  assert.deepEqual(emptyData(), { v: 1, items: {}, rounds: [], log: [], sessions: [], lessons: [] });
  assert.ok(validBackup(emptyData()));
  assert.ok(!validBackup(null));
  assert.ok(!validBackup({ v: 2, items: {}, rounds: [] }));
  assert.ok(!validBackup({ v: 1, items: [], rounds: [] }));
  assert.ok(!validBackup({ v: 1, items: {}, rounds: {} }));
});

test('backup round trip', () => {
  const d = emptyData();
  recordAnswer(d.items, 'note:5', { ms: 1500, errs: 1, wrong: [4] }, 1000);
  d.rounds.push({ t: 1000, kind: 'note', n: 20, ok: 18, med: 1400 });
  assert.deepEqual(parseBackup(toBackup(d)), d);
});

test('parseBackup rejects junk and strips unknown keys', () => {
  assert.equal(parseBackup('not json'), null);
  assert.equal(parseBackup('{"v":1}'), null);
  assert.equal(parseBackup(''), null);
  const d = parseBackup('{"v":1,"items":{"__proto__":{"n":1},"evil":{"n":1},"note:3":{"n":"x","box":9,"conf":{"4":2,"x":1}}},"rounds":[{"t":5},{"x":1}]}');
  assert.deepEqual(Object.keys(d.items), ['note:3']);
  assert.equal(d.items['note:3'].n, 0);
  assert.equal(d.items['note:3'].box, 4);
  assert.deepEqual(d.items['note:3'].conf, { 4: 2 });
  assert.deepEqual(d.rounds, [{ t: 5 }]);
  assert.equal({}.n, undefined); // no prototype pollution
});

test('merge: newer record wins per item, nothing local is lost', () => {
  const local = emptyData();
  recordAnswer(local.items, 'note:0', { ms: 1000 }, 100);
  recordAnswer(local.items, 'note:5', { ms: 1000 }, 500);
  local.rounds.push({ t: 1, kind: 'note', n: 20, ok: 20, med: 1000 });
  const other = emptyData();
  recordAnswer(other.items, 'note:0', { ms: 2000 }, 200); // newer
  recordAnswer(other.items, 'note:5', { ms: 2000 }, 300); // older
  recordAnswer(other.items, 'chord:major:C', { ms: 2000 }, 300); // new
  other.rounds.push({ t: 1, kind: 'note', n: 20, ok: 20, med: 1000 }, { t: 2, kind: 'chord', n: 20, ok: 10, med: 3000 });
  const { data, added, updated, kept } = mergeData(local, other);
  assert.deepEqual([added, updated, kept], [1, 1, 1]);
  assert.equal(data.items['note:0'].avg, 2000);
  assert.equal(data.items['note:5'].avg, 1000);
  assert.ok(data.items['chord:major:C']);
  assert.deepEqual(data.rounds.map((r) => r.t), [1, 2]);
  assert.equal(local.items['note:0'].avg, 1000); // local not mutated
});

test('load and save through a Storage', () => {
  const st = memStorage();
  assert.deepEqual(loadData(st), emptyData());
  const d = emptyData();
  recordAnswer(d.items, 'int:+4', { ms: 3000 }, 9);
  assert.equal(saveData(st, d), true);
  assert.ok(st.m.has(STORAGE_KEY));
  assert.deepEqual(loadData(st), d);
  st.setItem(STORAGE_KEY, '{broken');
  assert.deepEqual(loadData(st), emptyData());
  const full = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } };
  assert.equal(saveData(full, d), false);
  assert.deepEqual(loadData({ getItem: () => { throw new Error('denied'); } }), emptyData());
});
