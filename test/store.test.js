import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyData, validBackup, mergeData, toBackup, parseBackup, loadData, saveData, STORAGE_KEY,
} from '../js/engine/store.js';
import { recordAnswer } from '../js/engine/adaptive.js';
import * as E from '../js/engine/index.js';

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

/* ---------- schema 2 (0.16.0) ---------- */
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

// 0.22.5, check thread (code review 2026-12-11)
import { mergeData as merge2, loadData as load2, saveData as save2, emptyData as empty2, DATA_BAD_KEY, STORAGE_KEY as KEY2, parseBackup as parse2, logAttempt as log2 } from '../js/engine/store.js';
import { fullStats } from '../js/engine/stats.js';

test('restore merges the drills\' own state: ladders, pattern tempos, harmony steps, skill states', () => {
  const local = { ...empty2(), skills: {}, shift: { open: 1, steps: { 0: { bpm: 45, n: 2, hist: [900] } } }, pat: { quarters: { bpm: 60, n: 1, pass: 1, best: 60, last: { t: 5, pass: 1, on: 24, total: 24 } } },
    harmony: { ch: { C: { now: 3, res: [], bpm: 40, t: 50 } }, pairs: { 'C-G': { bpm: 50, t: 100 } }, chains: {}, dirs: { 'C>G': [[1, 400, 50]] }, build: { now: 2, res: [] } } };
  const inc = { ...empty2(), skills: { 'kb.white': { s: 'P', i: 10, t: 900 }, 'rh.pulse': { s: 'I', i: 20, t: 950 } },
    shift: { open: 3, steps: { 0: { bpm: 70, n: 5, hist: [800, 700] }, 1: { bpm: 50, n: 2, hist: [] } } }, readp: { open: 2, steps: { 0: { n: 2, best: 9, hist: [0.9] } } },
    pat: { quarters: { bpm: 73, n: 6, pass: 0, best: 66, last: { t: 9, pass: 1, on: 24, total: 24 } }, halves: { bpm: 60, n: 1, pass: 1, best: 60 } },
    harmony: { ch: { C: { now: 7, res: [], bpm: 60, t: 40 }, G: { now: 2, res: [], bpm: 40, t: 41 } }, pairs: { 'C-G': { bpm: 60, p: 80, t: 90 }, 'C-F': { bpm: 45, t: 95 } }, chains: { 'C>F>G>C': { bpm: 50, t: 99 } }, dirs: { 'C>G': [[1, 400, 50], [1, 380, 55]] }, build: { now: 5, res: [] } } };
  const d = merge2(local, inc).data;
  assert.deepEqual(Object.keys(d.skills).sort(), ['kb.white', 'rh.pulse'], 'an empty local skills object does not block the backup (a fresh device has one)');
  assert.equal(d.skills['kb.white'].s, 'P');
  assert.equal(d.shift.open, 3); assert.equal(d.shift.steps[0].n, 5); assert.equal(d.shift.steps[1].bpm, 50);
  assert.equal(d.readp.open, 2);
  assert.equal(d.pat.quarters.n, 6); assert.equal(d.pat.quarters.bpm, 73); assert.ok(d.pat.halves);
  assert.equal(d.harmony.ch.C.now, 7); assert.ok(d.harmony.ch.G);
  assert.equal(d.harmony.pairs['C-G'].t, 100, 'the pair played later wins'); assert.equal(d.harmony.pairs['C-G'].p, 80, 'its Practiced mark from the other device is kept');
  assert.ok(d.harmony.pairs['C-F']); assert.ok(d.harmony.chains['C>F>G>C']); assert.equal(d.harmony.dirs['C>G'].length, 2); assert.equal(d.harmony.build.now, 5);
  // the other way round nothing local is lost either
  const back = merge2(inc, local).data;
  assert.equal(back.shift.open, 3); assert.equal(back.pat.quarters.n, 6); assert.equal(back.harmony.ch.C.now, 7); assert.equal(back.skills['kb.white'].s, 'P');
  // per skill: a state reached on either device is kept (the further record wins, of two equally far the later one);
  // only a failed cold check after the other record's last evidence is a real step back
  const sk = (x, y) => merge2({ ...empty2(), skills: { a: x } }, { ...empty2(), skills: { a: y } }).data.skills.a;
  assert.equal(sk({ s: 'P', i: 1, t: 500 }, { s: 'I', i: 1, t: 300 }).s, 'P');
  assert.equal(sk({ s: 'I', i: 2, t: 100 }, { s: 'P', i: 2, t: 400 }).s, 'P');
  assert.equal(sk({ s: 'I', i: 2, t: 900 }, { s: 'P', i: 2, p: 350, t: 400 }).s, 'P', 'a little practice on the new device does not undo Practiced from the backup');
  assert.equal(sk({ s: 'R', i: 2, r: 300, t: 300 }, { s: 'I', i: 2, t: 900 }).s, 'R');
  assert.deepEqual(sk({ s: 'R', i: 2, r: 300, t: 300 }, { s: 'P', i: 2, ok: 0, fail: 700, t: 700 }), { s: 'P', i: 2, ok: 0, fail: 700, t: 700 }, 'a failed cold check after it is a real step back');
  assert.equal(sk({ s: 'R', i: 2, r: 800, t: 800 }, { s: 'P', i: 2, ok: 0, fail: 700, t: 700 }).s, 'R', 'Retained again after the fail');
  assert.equal(sk({ s: 'P', i: 2, t: 300, ok: 1 }, { s: 'P', i: 2, t: 600, ok: 0 }).t, 600, 'equally far: the later record');
  // a field of a newer version is still taken when this device has none
  assert.deepEqual(merge2(empty2(), { ...empty2(), later: { x: 1 } }).data.later, { x: 1 });
});

test('a full stats file restores without its song block; a stored one is dropped on load', () => {
  const d = empty2();
  const file = JSON.parse(JSON.stringify({ ...fullStats(d, { version: 't' }), songs: { about: 'x', library: [], progress: { v: 2, songs: {}, log: [{ t: 1 }] } } }));
  assert.equal(parse2(JSON.stringify(file)).songs, undefined);
  assert.equal(merge2(empty2(), file).data.songs, undefined);
  const st = memStorage();
  st.setItem(KEY2, JSON.stringify({ ...empty2(), songs: { progress: { big: 'x'.repeat(1000) } }, skills: { a: { s: 'I' } } }));
  const back = load2(st);
  assert.equal(back.songs, undefined); assert.deepEqual(back.skills, { a: { s: 'I' } });
});

test('stored text that cannot be read is copied aside before an empty start can overwrite it', () => {
  for (const raw of ['{"v":2,"items":{"note:0":{"n":3', JSON.stringify({ v: 3, items: {}, future: 1 }), JSON.stringify({ v: 2, items: [] })]) {
    const st = memStorage();
    st.setItem(KEY2, raw);
    assert.deepEqual(load2(st), empty2());
    assert.equal(st.getItem(DATA_BAD_KEY), raw, 'the unreadable text is kept');
    save2(st, empty2()); // what the app does right after the load
    assert.equal(st.getItem(DATA_BAD_KEY), raw);
  }
  const st = memStorage();
  assert.deepEqual(load2(st), empty2());
  assert.equal(st.getItem(DATA_BAD_KEY), null, 'a first start writes no copy');
  const ok = memStorage(); ok.setItem(KEY2, JSON.stringify(empty2())); load2(ok);
  assert.equal(ok.getItem(DATA_BAD_KEY), null, 'readable data writes no copy');
});

test('a save that fails for good leaves the log in memory whole', () => {
  const d = empty2();
  for (let i = 0; i < 400; i++) log2(d, { t: i + 1, key: 'note:0', kind: 'note' });
  const full = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } };
  assert.equal(save2(full, d), false);
  assert.equal(d.log.length, 400, 'nothing was stored, so nothing is cut');
  assert.equal(d.cut, undefined);
  // a storage that takes the data once half the log is gone still cuts, and says so
  let n = 0; const tight = { getItem: () => null, setItem: (k, v) => { if (JSON.parse(v).log.length > 200) throw new Error('QuotaExceededError'); n++; } };
  assert.equal(save2(tight, d), 'cut'); assert.equal(d.log.length, 200); assert.equal(d.cut.n, 200); assert.equal(n, 1);
});

test('backup carries song progress, imported songs and settings; Restore merges them without losing newer data (0.23.1)', () => {
  const data = { v: 2, items: {}, rounds: [], log: [], sessions: [], lessons: [] };
  const progB = { v: 2, songs: { ode: { ranges: { '0-4': { modes: { R: { runs: 6, clean: 4, last: 200 } } } }, bars: { 0: { R: { n: { runs: 6 } } } } }, sh: { ranges: { '0-2': { modes: { R: { runs: 1, last: 50 } } } }, bars: {} } }, log: [{ t: 100, song: 'ode' }, { t: 200, song: 'ode' }, { t: 50, song: 'sh' }] };
  const text = E.toBackup(data, { songs: { progress: progB, lib: [{ id: 'my1', title: 'Mine' }] }, settings: { round: 40, midiIn: 'x', lat: { ms: 90 }, notes: { keys: 'All' } } });
  assert.ok(E.parseBackup(text), 'still a valid backup');
  const ex = E.backupExtras(text);
  assert.equal(ex.lib.length, 1); assert.equal(ex.settings.round, 40);
  // this device played Shchedryk more and has one Ode run of its own
  const progA = { v: 2, songs: { sh: { ranges: { '0-2': { modes: { R: { runs: 9, last: 300 } } } }, bars: {} } }, log: [{ t: 300, song: 'sh' }, { t: 100, song: 'ode' }] };
  const m = E.mergeSongProgress(progA, ex.progress);
  assert.equal(m.prog.songs.ode.ranges['0-4'].modes.R.runs, 6, 'Ode comes from the backup');
  assert.equal(m.prog.songs.sh.ranges['0-2'].modes.R.runs, 9, 'Shchedryk played more here stays');
  assert.deepEqual(m.prog.log.map((e) => e.t), [50, 100, 200, 300], 'runs: union, one copy of the same run');
  assert.equal(m.songs, 1); assert.equal(m.runs, 2);
  const L = E.mergeLib([{ id: 'my1', title: 'Here' }], [{ id: 'my1', title: 'Mine' }, { id: 'my2' }]);
  assert.deepEqual(L.lib.map((x) => x.title || x.id), ['Here', 'my2']);
  const c = E.mergeSettings({ round: 20, midiIn: 'fp10', notes: { keys: 'White', octave: 'Any' } }, ex.settings);
  assert.equal(c.round, 40); assert.equal(c.notes.keys, 'All'); assert.equal(c.notes.octave, 'Any');
  assert.equal(c.midiIn, 'fp10', 'the MIDI port of this device stays'); assert.equal(c.lat, undefined, 'no delay from another device');
  assert.equal(E.backupExtras(E.toBackup(data)).progress, null, 'an old backup has no songs');
});
