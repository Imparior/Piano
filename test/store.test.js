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
  assert.deepEqual(emptyData(), { v: 2, items: {}, rounds: [], log: [], sessions: [], lessons: [] });
  assert.ok(validBackup(emptyData()));
  assert.ok(!validBackup(null));
  assert.ok(validBackup({ v: 1, items: {}, rounds: [] }), 'version 1 backups still restore');
  assert.ok(!validBackup({ v: 3, items: {}, rounds: [] }), 'a newer schema is refused');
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

/* ---------- schema 2 (0.15.0) ---------- */
import { migrateData, replayDeps, DATA_BACKUP_KEY, SCHEMA } from '../js/engine/store.js';
import { fullStatsJSON } from '../js/engine/stats.js';

const M = 60000;
// Synthetic version 1 data in the shape of a real export (never real data): a practice round with a retry, a hinted answer,
// a weak round on two chords, a lesson, a session, By feel entries.
function v1(shape = '0.12.0') {
  const T = Date.UTC(2026, 11, 8, 3);
  const a = (i, key, o = {}) => ({ t: T + i * 5000, kind: key.startsWith('chord') ? 'chord' : 'note', key, mode: 'practice', exp: [[0]], exact: 0, ms: 1500, errs: 0, hints: 0, listens: 0, again: 0, t1: 900, skip: 0, first: 1, wrong: [], keys: [], ...o });
  const log = [
    a(0, 'note:0'), a(1, 'note:2', { errs: 1, first: 0, wrong: [4] }), a(2, 'note:4'), a(3, 'note:2', { again: 1 }),
    a(4, 'note:7', { hints: 1, first: 0 }), // hint, no wrong key: dependent
    a(5, 'note:9', { hints: 3, errs: 3, first: 0 }), // wrong keys first, the app gave the hints after: an independent miss
    a(6, 'note:11'), a(7, 'note:11'), // same item twice in a row
    a(8, 'note:5', { listens: 1, hints: 1, first: 0 }),
  ];
  // 20 minutes later a weak round on C and G only, five answers (teach: fewer than 3 different items)
  for (let i = 0; i < 5; i++) log.push(a(240 + i * 3, i % 2 ? 'chord:major:G' : 'chord:major:C', { mode: 'weak' }));
  // By feel never fed the item stats
  log.push(a(400, 'pitch:60', { mode: 'feel', kind: 'note' }));
  const items = {};
  for (const e of log) {
    if (e.mode === 'feel') continue;
    const s = items[e.key] || (items[e.key] = { n: 0, first: 0, err: 0, hints: 0, streak: 0, avg: 1500, last: 0, box: 1, conf: {} });
    s.n++; s.first += e.first; s.err += e.errs; s.hints += e.hints; s.last = e.t;
  }
  const d = { v: 1, items, rounds: [{ t: T + 50000, kind: 'note', n: 8, ok: 5, med: 1500 }], log };
  if (shape === '0.4.0') return d;
  d.sessions = [{ a: T, b: T + 30 * M, ms: 20 * M, keys: 300, tasks: 14, runs: 2 }];
  d.lessons = [{ t: T + 40 * M, n: 2, min: 20, extra: true, passed: false, done: true, ms: 18 * M, blocks: [{ id: 'warm', res: { runs: 2, clean: 1 } }] }];
  if (shape === '0.6.0') return d;
  d.est = 1;
  if (shape === '0.10.0') return d;
  d.feel = { White: { open: 1, steps: [{ bpm: 35, n: 2, hist: [1200, 1100] }] } };
  return d;
}

test('schema 2: replay marks retries, repeats, early hints and teaching rounds as dependent', () => {
  const log = v1().log;
  const dep = replayDeps(log);
  const at = (i) => dep[i] && [...dep[i]].sort().join(',');
  assert.equal(dep[0], null);
  assert.equal(dep[1], null, 'a miss on its own is independent');
  assert.equal(at(3), 'again');
  assert.equal(at(4), 'hint');
  assert.equal(dep[5], null, 'hints after wrong keys: the miss stays independent');
  assert.equal(dep[6], null);
  assert.equal(at(7), 'same');
  assert.equal(at(8), 'hint', 'Listen counts as a hint');
  for (let i = 9; i < 14; i++) assert.equal(at(i), 'teach', 'a round of C and G only');
  assert.equal(dep[14], null);
});

test('schema 2: migration is additive, fills ind, marks lessons, and running it twice changes nothing', () => {
  const old = v1();
  const before = JSON.parse(JSON.stringify(old));
  const d = migrateData(JSON.parse(JSON.stringify(old)), 777);
  assert.equal(d.v, SCHEMA);
  // every old field keeps its value
  for (const [k, s] of Object.entries(before.items)) for (const f of Object.keys(s)) assert.deepEqual(d.items[k][f], s[f], k + '.' + f);
  for (let i = 0; i < before.log.length; i++) for (const f of Object.keys(before.log[i])) assert.deepEqual(d.log[i][f], before.log[i][f]);
  assert.deepEqual(d.rounds, before.rounds);
  assert.deepEqual(d.sessions, before.sessions);
  assert.equal(d.lessons[0].extra, true);
  assert.equal(d.lessons[0].course, 1);
  // ind from independent entries only
  assert.deepEqual(d.items['note:9'].ind, { n: 1, first: 0, last: before.log[5].t }, 'the miss counts');
  assert.deepEqual(d.items['note:11'].ind, { n: 1, first: 1, last: before.log[6].t }, 'the repeat right after does not count');
  assert.deepEqual(d.items['note:2'].ind, { n: 1, first: 0, last: before.log[1].t }, 'the retry after the miss does not count');
  assert.deepEqual(d.items['note:7'].ind, { n: 0, first: 0, last: 0 });
  assert.deepEqual(d.items['chord:major:C'].ind, { n: 0, first: 0, last: 0 }, 'teaching round');
  assert.ok(!d.items['pitch:60'], 'By feel does not create items');
  assert.ok(d.log.every((e) => e.mig === 1));
  assert.deepEqual(d.mig, [{ from: 1, to: 2, t: 777, log: 15, items: 5, bak: 0 }]);
  const again = JSON.stringify(d);
  assert.equal(JSON.stringify(migrateData(d, 999)), again, 'second run: nothing changes');
  assert.equal(JSON.stringify(migrateData(JSON.parse(JSON.stringify(old)), 777)), again, 'same input, same result');
});

test('schema 2: load copies the version 1 text once, migrates and saves; a reload changes nothing', () => {
  const st = memStorage();
  const raw = JSON.stringify(v1());
  st.setItem(STORAGE_KEY, raw);
  const d = loadData(st, 1234);
  assert.equal(d.v, 2);
  assert.equal(st.getItem(DATA_BACKUP_KEY), raw, 'the old text, untouched');
  assert.equal(JSON.parse(st.getItem(STORAGE_KEY)).v, 2, 'written back as version 2');
  assert.equal(d.mig[0].bak, 1);
  const saved = st.getItem(STORAGE_KEY);
  const d2 = loadData(st, 5678);
  assert.deepEqual(d2, d);
  assert.equal(st.getItem(STORAGE_KEY), saved);
  assert.equal(st.getItem(DATA_BACKUP_KEY), raw);
  // the backup is never overwritten by a later migration of other text
  st.setItem(STORAGE_KEY, JSON.stringify({ ...v1('0.4.0'), log: [] }));
  loadData(st);
  assert.equal(st.getItem(DATA_BACKUP_KEY), raw);
  // no room for the copy: still migrated in memory, nothing lost (version 2 only adds)
  const tight = { m: new Map([[STORAGE_KEY, raw]]), getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }, setItem() { throw new Error('quota'); } };
  const d3 = loadData(tight, 1);
  assert.equal(d3.v, 2);
  assert.equal(d3.mig[0].bak, 0);
  assert.equal(tight.getItem(STORAGE_KEY), raw);
});

test('schema 2: old backups of 0.4.0, 0.6.0, 0.10.0 and 0.12.0 restore and merge through the same migration', () => {
  for (const shape of ['0.4.0', '0.6.0', '0.10.0', '0.12.0']) {
    const old = v1(shape);
    const d = parseBackup(JSON.stringify(old), 5);
    assert.ok(d, shape);
    assert.equal(d.v, 2, shape);
    assert.deepEqual(d.items['note:11'].ind, { n: 1, first: 1, last: old.log[6].t }, shape);
    assert.equal(d.log.length, old.log.length, shape);
    if (old.lessons) assert.equal(d.lessons[0].course, 1);
    if (old.feel) assert.deepEqual(d.feel.White.steps[0].bpm, 35);
    // merge into empty version 2 data on another device
    const m = mergeData(emptyData(), JSON.parse(JSON.stringify(old))).data;
    assert.equal(m.v, 2);
    assert.deepEqual(m.items['note:11'].ind, d.items['note:11'].ind, shape);
    assert.ok(m.log.some((e) => e.dep), shape);
    assert.equal(mergeData(m, JSON.parse(JSON.stringify(old))).data.log.length, old.log.length, 'no duplicates ' + shape);
  }
});

test('schema 2: fields this version does not know are kept, prototype-like keys are not, export-only fields are not stored', () => {
  const text = '{"v":2,"items":{"note:3":{"n":2,"first":1,"ind":{"n":1,"first":1,"last":9},"future":{"x":[1,2]},"__proto__":{"polluted":1}},"skill:pulse":{"n":1},"evil":{"n":1}},' +
    '"rounds":[],"log":[{"t":1,"key":"note:3","dep":["same"],"extra2":5}],"skills":{"pulse":{"state":"introduced"}},"constructor":{"x":1}}';
  const d = parseBackup(text);
  assert.deepEqual(d.items['note:3'].future, { x: [1, 2] });
  assert.deepEqual(d.items['note:3'].ind, { n: 1, first: 1, last: 9 });
  assert.ok(d.items['skill:pulse'], 'an item kind of a later version');
  assert.ok(!d.items.evil);
  assert.deepEqual(d.log[0].dep, ['same']);
  assert.equal(d.log[0].extra2, 5);
  assert.deepEqual(d.skills, { pulse: { state: 'introduced' } });
  assert.ok(!Object.prototype.hasOwnProperty.call(d, 'constructor'));
  assert.equal({}.polluted, undefined);
  assert.equal(Object.getPrototypeOf(d.items['note:3']), Object.prototype);
  const st = memStorage();
  saveData(st, d);
  assert.deepEqual(loadData(st).skills, d.skills, 'kept through save and load');
  // a full stats export restores without its derived fields
  const back = parseBackup(fullStatsJSON(d, { now: 50 }));
  assert.ok(!('label' in back.items['note:3']) && !('weight' in back.items['note:3']) && !('indAccuracy' in back.items['note:3']));
  for (const k of ['format', 'fields', 'engine', 'summary', 'days', 'settings']) assert.ok(!(k in back), k);
  assert.deepEqual(back.skills, d.skills);
});
