// W2-D storage and export (plan "Learn vs Perform"): schema 3 migration of a history shaped like Viktor's, the attempt
// archive (raw keys never lost to thinning), restore of an old backup, merge by id, no IndexedDB, and an export whose
// numbers recompute from its own raw keys.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildHistory, songOf, memStorage, ET } from './fixtures/songhistory.js';
import { loadProgress, saveProgress, migrateAttempts, thinLog, recordRun, rangeKey, SONG_KEY, SONG_BUDGET, MAX_RUNS, PROG_SCH } from '../js/engine/songprogress.js';
import { mergeSongProgress, backupExtras, toBackup, emptyData } from '../js/engine/store.js';
import { memoryArchive, openArchive, historyOf, mergeArc, pendingFor } from '../js/engine/archive.js';
import { songExport, recompute, RULES, HIST_DAYS } from '../js/engine/history.js';
import { attemptId, MASTERY } from '../js/engine/attempts.js';
import { bars } from '../js/engine/song.js';

const fx = buildHistory();
const barsOf = (id) => { const s = songOf(id); return s ? bars(s) : null; };
const fresh = () => loadProgress(memStorage({ [SONG_KEY]: fx.text }), barsOf);
const strip = (e) => { const x = { ...e }; for (const k of ['id', 'kind', 'shown', 'end', 'gapH', 'cold', 'pace', 'ev', 'es']) delete x[k]; return x; };

test('fixture is shaped like his data: trimmed log, thinned raw keys, legacy runs, retired old Shchedryk', () => {
  const p = JSON.parse(fx.text);
  assert.equal(p.v, 2);
  assert.equal(p.log.length, MAX_RUNS);
  assert.ok(fx.runs > MAX_RUNS);
  assert.ok(p.log.some((e) => e.thin) && fx.text.length <= SONG_BUDGET);
  assert.ok(p.log.some((e) => e.lg) && p.log.some((e) => !e.mode) && p.log.some((e) => e.song === 'shchedryk-v1'));
  assert.ok(p.log.some((e) => e.mode === 'rhythm' && typeof e.pass !== 'boolean'), 'timed runs without a graded pass');
  assert.ok(p.log.some((e) => e.kind), 'the newest runs already carry schema 3 fields (0.38.0)');
});

test('migration: every run gets id, kind, shown, end; events from raw keys; nothing removed or changed', () => {
  const before = fresh(), p = fresh();
  migrateAttempts(p, songOf, ET(13, 2));
  assert.equal(p.v, 2, 'v stays 2: older app versions in another window still read it');
  assert.equal(p.sch, PROG_SCH);
  assert.equal(p.log.length, before.log.length);
  assert.deepEqual(p.songs, before.songs, 'summaries untouched');
  for (const k of ['up', 'ret']) assert.deepEqual(p[k], before[k]);
  for (let i = 0; i < p.log.length; i++) {
    const a = p.log[i], b = before.log[i];
    assert.ok(a.id && a.kind && (a.shown === 0 || a.shown === 1) && a.end, 'fields on run ' + i);
    if (!b.kind) assert.deepEqual(strip(a), strip(b), 'old fields of run ' + i + ' unchanged');
    else assert.deepEqual(a, b, 'a 0.38.0 run is left as it is');
  }
  // legacy: old Notes screen (lg) and timed runs without a graded pass; never perform
  for (const e of p.log) {
    if (e.lg || !e.mode) assert.equal(e.kind, 'legacy');
    if ((e.mode === 'rhythm' || e.mode === 'perf') && typeof e.pass !== 'boolean') assert.equal(e.kind, 'legacy');
    if (e.thin) assert.equal(e.ev, undefined, 'a thinned run keeps only its totals');
  }
  assert.ok(p.log.filter((e) => e.kind === 'perform').every((e) => typeof e.pass === 'boolean'));
  assert.ok(p.m3.ev > 1000 && p.m3.thin > 0 && p.m3.legacy > 0, JSON.stringify(p.m3));
  // old ids are the merge key restore always used: time:range:hands
  const old = p.log.find((e) => e.lg);
  assert.equal(old.id, old.t + ':' + old.range + ':' + old.hands);
  // an old wrong key became a problem event with its class
  const withErr = p.log.find((e) => e.kind === 'learn' && e.errs > 0 && e.keys.length && !before.log.find((b) => b.t === e.t).kind);
  assert.ok(withErr && withErr.es.w >= 1 && withErr.ev.length >= 1, 'problem events computed');
});

test('migration is idempotent and survives save + load', () => {
  const p = fresh();
  migrateAttempts(p, songOf, 1);
  const once = JSON.stringify(p);
  migrateAttempts(p, songOf, 2);
  assert.equal(JSON.stringify({ ...p, m3: null }), JSON.stringify({ ...JSON.parse(once), m3: null }));
  const st = memStorage();
  assert.ok(saveProgress(st, p));
  const back = loadProgress(st, barsOf);
  assert.equal(back.sch, PROG_SCH);
  assert.equal(back.log.length, p.log.length);
});

test('archive: put by id, a thinned copy never drops raw keys, history gives them back', async () => {
  const arc = memoryArchive(), p = fresh();
  migrateAttempts(p, songOf);
  const r1 = await arc.put(p.log);
  assert.equal(r1.added, p.log.filter((e) => !e.thin || true).length);
  const withKeys = p.log.filter((e) => e.keys && e.keys.length).length;
  // thin everything the archive holds, as saveProgress would past the budget
  const have = await arc.ids();
  const n = thinLog(p, 0, JSON.stringify(p).length, (e) => have.has(attemptId(e)));
  assert.ok(n >= withKeys - 5 && p.log.filter((e) => e.ak).length === n, 'archived runs thinned first, marked ak');
  const r2 = await arc.put(p.log);
  assert.equal(r2.added, 0);
  const all = await arc.all();
  assert.equal(all.filter((e) => e.keys && e.keys.length).length, withKeys, 'every raw key the archive got is still there');
  assert.ok(all.every((e) => !e.ak && !(e.keys.length && e.thin)), 'no thinning marks in the archive');
  const hist = historyOf(all, p.log);
  assert.equal(hist.length, p.log.length);
  assert.equal(hist.filter((e) => e.keys && e.keys.length).length, withKeys);
  assert.deepEqual(pendingFor(p.log, await arc.ids()), []);
  // a run changed later (more fields) updates the archived copy, keys kept
  const e = { ...p.log.find((q) => q.ak), note: 1 };
  const r3 = await arc.put([e]);
  assert.equal(r3.updated, 1);
  const x = (await arc.all()).find((a) => a.id === e.id);
  assert.ok(x.note === 1 && x.keys.length > 0);
});

test('archive: put copies the entries, so thinning right after cannot reach the archived copy', async () => {
  const arc = memoryArchive(), e = { t: 5, song: 'ode', range: '0-4', hands: 'R', mode: 'notes', keys: [[0, 64, 40, 100, 0, 1]] };
  const pr = arc.put([e]);
  e.keys = []; e.thin = 1;
  await pr;
  assert.equal((await arc.all())[0].keys.length, 1);
});

test('mergeArc keeps per-note offsets of a thinned copy and the newest fields', () => {
  const x = mergeArc({ id: 'a', keys: [[1]], dev: [3], errs: 1 }, { id: 'a', keys: [], thin: 1, nk: 1, ak: 1, errs: 1, ev: [] });
  assert.deepEqual(x, { id: 'a', keys: [[1]], dev: [3], errs: 1, ev: [] });
});

test('trimmed runs (past MAX_RUNS) stay in the archive: the history is longer than the log', async () => {
  const arc = memoryArchive(), p = fresh();
  migrateAttempts(p, songOf);
  await arc.put(p.log);
  const t0 = p.log[p.log.length - 1].t;
  for (let i = 0; i < 50; i++) recordRun(p, 'ode', rangeKey(0, 4), { hands: 'R', mode: 'notes', errs: 0, ms: 4000, tempo: 80, bpm: 80, keys: [[0, 64, 40, 200, 0, 1]] }, t0 + (i + 1) * 60000, bars(songOf('ode')), { song: songOf('ode') });
  await arc.put(pendingFor(p.log, await arc.ids()));
  assert.equal(p.log.length, MAX_RUNS);
  const hist = historyOf(await arc.all(), p.log);
  assert.equal(hist.length, MAX_RUNS + 50);
});

test('restore of an old backup: union by id, the same pass gives the merged runs their fields', async () => {
  const local = fresh();
  migrateAttempts(local, songOf);
  // another device: the same history plus runs this one has not seen, saved by 0.38.0 (no sch)
  const other = fresh();
  const t0 = other.log[other.log.length - 1].t;
  for (let i = 0; i < 5; i++) recordRun(other, 'ode', rangeKey(0, 4), { hands: 'R', mode: 'notes', errs: 1, ms: 4000, tempo: 80, bpm: 80, keys: [[0, 65, 40, 200, 0, 0], [500, 64, 40, 200, 0, 1]] }, t0 + 1000 + i, bars(songOf('ode')));
  const text = toBackup(emptyData(), { songs: { progress: other } });
  const ex = backupExtras(text);
  const m = mergeSongProgress(local, ex.progress, MAX_RUNS);
  assert.equal(m.runs, 5);
  migrateAttempts(m.prog, songOf);
  const added = m.prog.log.slice(-5);
  assert.ok(added.every((e) => e.id === attemptId(e) && e.kind === 'learn' && e.es && e.es.w === 1));
  // the archive merges by id: putting both logs gives each run once
  const arc = memoryArchive();
  await arc.put(local.log);
  const r = await arc.put(m.prog.log);
  assert.equal(r.added, 5);
});

test('backup / stats file: songs.attempts come back on restore, validated', () => {
  const text = toBackup(emptyData(), { songs: { attempts: [{ id: 'x', t: 1, song: 'ode', range: '0-4', hands: 'R', keys: [] }, { bad: 1 }, { t: 'x', song: 'ode', range: '0-4' }] } });
  const ex = backupExtras(text);
  assert.equal(ex.attempts.length, 1);
  assert.equal(backupExtras(toBackup(emptyData())).attempts, null);
});

test('no IndexedDB: openArchive resolves null, saving works as before (archive-free thinning)', async () => {
  assert.equal(await openArchive(null), null);
  assert.equal(await openArchive({ open: () => { throw new Error('blocked'); } }), null);
  const p = fresh(), st = memStorage();
  assert.ok(saveProgress(st, p));
  const q = JSON.parse(st.getItem(SONG_KEY));
  assert.ok(q.log.every((e) => !e.ak), 'nothing marked as archived');
});

test('export: blocks per piece, rules, window; its numbers recompute from its own raw keys', async () => {
  const p = fresh();
  migrateAttempts(p, songOf);
  const arc = memoryArchive();
  await arc.put(p.log);
  const hist = historyOf(await arc.all(), p.log);
  const now = ET(13, 3);
  const x = songExport(hist, songOf, { since: 0, now, tz: 300 });
  assert.equal(x.attempts.length, hist.length);
  assert.equal(x.attemptsAbout.window, 'everything');
  assert.ok(x.buckets.ode && x.buckets.shchedryk && x.mastery.shchedryk.bars.length && x.classes.ode.learn.wrong > 0);
  assert.ok(Object.values(x.buckets.ode).some((b) => b.cmp === 5 && b.first.problem > b.last.problem), 'first 5 worse than last 5 on Ode');
  assert.equal(x.rules.mastery, MASTERY);
  for (const k of ['attempts[]', 'events', 'buckets', 'mastery', 'trouble', 'retention', 'classes', 'archive']) assert.ok(RULES.fields[k].length > 80, 'rules text for ' + k);
  const bar0 = x.mastery.shchedryk.bars.find((b) => b.B);
  assert.ok(bar0.B.status && bar0.B.decided.learn.length > 0);
  // an outside reader: only the file, the pieces, the rules
  const file = JSON.parse(JSON.stringify(x));
  const again = recompute(file.attempts, songOf, { tz: 300 });
  for (const id of Object.keys(file.buckets)) for (const [k, b] of Object.entries(file.buckets[id])) {
    const { ids, ...want } = b;
    assert.deepEqual(JSON.parse(JSON.stringify(again[id][k])), want, 'bucket ' + k);
  }
  // the default window: last 90 days of raw attempts, computed blocks over everything
  const w = songExport(hist, songOf, { since: now - 2 * 86400000, now, tz: 300 });
  assert.ok(w.attempts.length < hist.length && w.attempts.every((e) => e.t >= now - 2 * 86400000));
  assert.deepEqual(w.buckets, x.buckets);
  assert.equal(HIST_DAYS, 90);
});
