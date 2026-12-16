// Backup to Piano-Data (engine/sync.js, track S1): the twelve scenarios of the plan on a repository in memory
// (fixtures/ghmock.js), with the real merge code of a Restore (mergeData, mergeSongProgress, mergeLib, mergeFingers).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine/index.js';
import { ghMock } from './fixtures/ghmock.js';

const DAY = 86400000;
const T0 = Date.UTC(2026, 11, 14, 15, 0, 0);

// One device of the app: its stored state, its archive, and the hooks the app gives the sync.
function device(name, gh, { token = 'tok' } = {}) {
  const d = { name, id: name.toLowerCase() + '-abc123', data: E.emptyData(), prog: E.emptyProgress(), lib: [], fp: E.emptyFingers(), cfg: { lesLen: 20 }, arc: E.memoryArchive(), state: {}, merged: [], pre: 0 };
  d.gh = E.ghRepo({ token, fetch: gh.fetch });
  d.ctx = (now, extra = {}) => ({
    gh: d.gh, dev: { id: d.id, name: d.name }, app: '0.51.0', now, tzMin: 0, state: d.state, arc: d.arc,
    local: () => ({ data: JSON.stringify(d.data), progress: JSON.stringify(d.prog), songs: d.lib.length ? JSON.stringify(d.lib) : null, fingers: JSON.stringify(d.fp), settings: JSON.stringify(d.cfg) }),
    isEmpty: () => !Object.keys(d.data.items).length && !d.prog.log.length,
    mergeIn: async (p) => {
      d.merged.push(p);
      let items = 0, runs = 0;
      if (p.data) { const r = E.mergeData(d.data, p.data); d.data = r.data; items = r.added + r.updated; }
      if (p.progress) { const r = E.mergeSongProgress(d.prog, p.progress); d.prog = r.prog; runs = r.runs; const ids = await d.arc.ids(); await d.arc.put(E.pendingFor(d.prog.log, ids)); }
      if (p.lib) d.lib = E.mergeLib(d.lib, p.lib).lib;
      if (p.fingers) d.fp = E.mergeFingers(d.fp, p.fingers).store;
      if (p.settings) d.cfg = E.mergeSettings(d.cfg, p.settings);
      return { items, runs };
    },
    mergeAttempts: async (list) => (await d.arc.put(list)).added,
    preCopy: async () => { d.pre++; await d.arc.setKV(E.SYNC_PRE_KV, JSON.stringify(d.data)); },
    snapshot: () => E.toBackup(d.data, { songs: { progress: d.prog, lib: d.lib, fingers: d.fp }, settings: d.cfg }),
    ...extra,
  });
  // a song try (logged and archived, as saveProg does) and a drill answer
  d.play = async (t, song = 'ode', range = '0-4') => { const e = { t, song, range, hands: 'R', mode: 'notes', errs: 0, keys: [[0, 60, 80, 300, 0, 1]], id: t + ':' + range + ':R' }; d.prog.log.push(e); await d.arc.put([e]); return e; };
  d.answer = (t, key = 'note:C') => { d.data.items[key] = { n: 1, ok: 1, last: t }; d.data.log.push({ t, key, ok: 1, ms: 900 }); };
  d.sync = (now, extra) => E.syncOnce(d.ctx(now, extra));
  return d;
}
const files = (gh, re) => [...gh.files().keys()].filter((p) => re.test(p)).sort();

test('1. first sync writes this device\'s files in one commit; nothing changed = no commit', async () => {
  const gh = ghMock(), a = device('Fold', gh);
  await a.play(T0); await a.play(T0 + 60000); a.answer(T0 + 1000); a.answer(T0 + 2000, 'note:D');
  a.lib.push({ id: 'imp1', title: 'Mine', notes: [] });
  const r = await a.sync(T0 + DAY / 4);
  assert.equal(gh.log().length, 2, 'one commit on top of the first');
  assert.equal(r.pushed.attempts, 2); assert.equal(r.pushed.answers, 2);
  assert.deepEqual(files(gh, /^state\//), ['state/fold-abc123/data.json', 'state/fold-abc123/fingers.json', 'state/fold-abc123/progress.json', 'state/fold-abc123/settings.json', 'state/fold-abc123/songs.json']);
  assert.deepEqual(files(gh, /^(attempts|drills)\//), ['attempts/2026/12/fold-abc123-14.jsonl', 'drills/2026/12/fold-abc123-14.jsonl']);
  assert.equal(E.parseJsonl(gh.files().get('attempts/2026/12/fold-abc123-14.jsonl')).length, 2);
  assert.equal(files(gh, /^snapshots\//).length, 1);
  assert.ok(gh.files().has('devices/fold-abc123.json'));
  assert.equal(a.pre, 1, 'a full local copy before the first pull');
  const again = await a.sync(T0 + DAY / 4 + 600000);
  assert.equal(again.pushed.commit, null, 'no change, no commit');
  assert.equal(gh.log().length, 2);
});

test('2. restore into an empty browser: everything comes back, settings too, the key history in the archive', async () => {
  const gh = ghMock(), a = device('Fold', gh);
  for (let i = 0; i < 5; i++) await a.play(T0 + i * 60000);
  a.answer(T0 + 1000); a.cfg = { lesLen: 45, midiIn: 'fold-port' };
  a.fp.s['ode|R|x'] = { 'R:0:60': 2 };
  a.lib.push({ id: 'imp1', title: 'Mine', notes: [] });
  await a.sync(T0 + 3600000);
  const b = device('Browser', gh);
  b.cfg = { lesLen: 20, midiIn: 'new-port' };
  const r = await b.sync(T0 + 7200000);
  assert.equal(b.pre, 0, 'an empty device makes no copy first');
  assert.equal(Object.keys(b.data.items).length, 1);
  assert.equal(b.prog.log.length, 5);
  assert.equal((await b.arc.count()), 5);
  assert.equal(b.lib.length, 1);
  assert.deepEqual(b.fp.s['ode|R|x'], { 'R:0:60': 2 });
  assert.equal(b.cfg.lesLen, 45, 'settings of the device that synced last');
  assert.equal(b.cfg.midiIn, 'new-port', 'MIDI port stays this device\'s');
  assert.equal(r.pulled.attempts, 0, 'tries already came with the song progress');
  assert.equal(files(gh, /^attempts\/.*browser/).length, 0, 'the restored tries are not written again as this device\'s');
});

test('3. two devices: each writes only its own tries; the other one takes them in; settings stay per device', async () => {
  const gh = ghMock(), a = device('Fold', gh), b = device('iPad', gh);
  await a.play(T0); await a.sync(T0 + 1000);
  await b.sync(T0 + 2000); // empty: takes A's settings once
  b.cfg = { lesLen: 60 };
  await b.play(T0 + DAY); b.answer(T0 + DAY + 5);
  await b.sync(T0 + DAY + 1000);
  assert.deepEqual(files(gh, /^attempts\//), ['attempts/2026/12/fold-abc123-14.jsonl', 'attempts/2026/12/ipad-abc123-15.jsonl']);
  assert.equal(E.parseJsonl(gh.files().get('attempts/2026/12/ipad-abc123-15.jsonl')).length, 1, 'only the try played on the iPad');
  await a.play(T0 + DAY + 3000);
  const r = await a.sync(T0 + DAY + 4000);
  assert.equal(a.prog.log.length, 3); assert.equal(r.pulled.devices, 1);
  assert.equal(a.cfg.lesLen, 20, 'the iPad\'s settings do not move to the Fold');
  assert.deepEqual(files(gh, /^attempts\//).length, 3);
  assert.equal(E.parseJsonl(gh.files().get('attempts/2026/12/fold-abc123-15.jsonl')).length, 1, 'the Fold writes its own try of the 15th, not the iPad\'s');
  assert.equal(files(gh, /^drills\/.*fold/).length, 0, 'the iPad\'s answer is not written as the Fold\'s');
});

test('4. pulling twice merges nothing twice; seen files are not downloaded again', async () => {
  const gh = ghMock(), a = device('Fold', gh), b = device('iPad', gh);
  await a.play(T0); a.answer(T0 + 1); await a.sync(T0 + 1000);
  b.answer(T0 + 2); await b.sync(T0 + 2000);
  const n = b.merged.length;
  gh.calls.length = 0;
  await b.sync(T0 + 3000);
  assert.equal(b.merged.length, n, 'nothing merged again');
  assert.equal(gh.calls.filter((c) => c.includes('/git/blobs/')).length, 0, 'no download of a file already taken in');
  assert.equal(b.prog.log.length, 1); assert.equal(b.data.log.length, 2);
});

test('5. the branch moved meanwhile (another device committed): the sync is made again on top, nothing lost', async () => {
  const gh = ghMock(), a = device('Fold', gh), b = device('iPad', gh);
  await a.play(T0); await a.sync(T0 + 1000);
  await b.play(T0 + 5000); b.answer(T0 + 5001);
  gh.failMove = 1; gh.onRace = async () => { gh.onRace = null; await a.play(T0 + 6000); await a.sync(T0 + 6500); };
  await b.sync(T0 + 7000);
  assert.ok(gh.files().has('attempts/2026/12/ipad-abc123-14.jsonl'));
  assert.equal(E.parseJsonl(gh.files().get('attempts/2026/12/fold-abc123-14.jsonl')).length, 2, 'the Fold\'s commit made meanwhile is still there');
});

test('6. offline: an error of kind offline, nothing stored as pushed; next time it goes', async () => {
  const gh = ghMock(), a = device('Fold', gh);
  await a.play(T0);
  gh.down = true;
  await assert.rejects(a.sync(T0 + 1000), (e) => e instanceof E.SyncError && e.kind === 'offline');
  gh.down = false;
  const r = await a.sync(T0 + 2000);
  assert.equal(r.pushed.attempts, 1);
});

test('7. a wrong or revoked key: kind auth; a key for another repository: kind access', async () => {
  const gh = ghMock(), a = device('Fold', gh, { token: 'wrong' });
  await assert.rejects(a.sync(T0), (e) => e.kind === 'auth');
  const b = device('Fold', gh);
  b.gh = E.ghRepo({ token: 'tok', repo: 'Imparior/Other', fetch: gh.fetch });
  await assert.rejects(b.sync(T0), (e) => e.kind === 'access');
});

test('8. a later try on the same day rewrites only that day\'s file; older days stay as they were', async () => {
  const gh = ghMock(), a = device('Fold', gh);
  await a.play(T0); await a.play(T0 + DAY); await a.sync(T0 + DAY + 1000);
  const before = gh.files().get('attempts/2026/12/fold-abc123-14.jsonl');
  await a.play(T0 + DAY + 2000);
  gh.calls.length = 0;
  const r = await a.sync(T0 + DAY + 3000);
  assert.equal(r.pushed.attempts, 1);
  assert.equal(E.parseJsonl(gh.files().get('attempts/2026/12/fold-abc123-15.jsonl')).length, 2);
  assert.equal(gh.files().get('attempts/2026/12/fold-abc123-14.jsonl'), before);
  assert.ok(r.pushed.files <= 4, 'progress, data, the day file and the device file: ' + r.pushed.files);
});

test('9. answers past the local log (3000 newest) stay in the day file: the file only grows', async () => {
  const gh = ghMock(), a = device('Fold', gh);
  for (let i = 0; i < 5; i++) a.answer(T0 + i);
  await a.sync(T0 + 1000);
  a.data.log = a.data.log.slice(3); // the oldest two dropped by the local cap
  a.answer(T0 + 2000);
  await a.sync(T0 + 3000);
  assert.equal(E.parseJsonl(gh.files().get('drills/2026/12/fold-abc123-14.jsonl')).length, 6);
});

test('10. the key is in no file of the repository and in no stored state', async () => {
  const gh = ghMock({ token: 'github_pat_SECRET123' }), a = device('Fold', gh, { token: 'github_pat_SECRET123' });
  await a.play(T0); a.answer(T0 + 1); await a.sync(T0 + 1000);
  for (const [p, text] of gh.files()) assert.ok(!text.includes('SECRET123'), p);
  assert.ok(!JSON.stringify(a.state).includes('SECRET123'));
});

test('11. a full copy once a week, in the backup format a Restore reads', async () => {
  const gh = ghMock(), a = device('Fold', gh);
  await a.play(T0); await a.sync(T0);
  a.answer(T0 + DAY); await a.sync(T0 + DAY);
  assert.equal(files(gh, /^snapshots\//).length, 1);
  a.answer(T0 + 7 * DAY); await a.sync(T0 + 7 * DAY);
  const snaps = files(gh, /^snapshots\//);
  assert.equal(snaps.length, 2);
  const text = gh.files().get(snaps[1]);
  assert.ok(E.parseBackup(text), 'Restore reads it');
  assert.equal(E.backupExtras(text).progress.log.length, 1);
});

test('12. a broken file of another device is skipped, the rest still comes in', async () => {
  const gh = ghMock(), a = device('Fold', gh), b = device('iPad', gh);
  await a.play(T0); a.answer(T0 + 1); await a.sync(T0 + 1000);
  // cut the Fold's data file in the repository (a half-written file)
  const c = gh.commits.get(gh.ref), t = new Map(gh.trees.get(c.tree));
  const bad = '{"v":2,"items":{'; const sha = await E.gitBlobSha(bad); gh.blobs.set(sha, bad); t.set('state/fold-abc123/data.json', sha);
  gh.trees.set('tbad', t); gh.commits.set('cbad', { tree: 'tbad', parents: [gh.ref], message: 'cut' }); gh.ref = 'cbad';
  await b.sync(T0 + 2000);
  assert.equal(b.prog.log.length, 1, 'song progress still came');
  assert.equal(Object.keys(b.data.items).length, 0);
});

test('paths, ids and names', () => {
  assert.deepEqual(E.parsePath('attempts/2026/12/fold-k3x9q2-16.jsonl'), { kind: 'attempts', dev: 'fold-k3x9q2', day: '2026-12-16' });
  assert.deepEqual(E.parsePath('state/ipad-aaaaaa/progress.json'), { kind: 'state', dev: 'ipad-aaaaaa', file: 'progress' });
  assert.equal(E.parsePath('README.md'), null);
  assert.match(E.newDeviceId('Galaxy Fold'), /^galaxy-fold-[a-z2-9]{6}$/);
  assert.equal(E.deviceName('Mozilla/5.0 (Linux; Android 14; SM-F946B) AppleWebKit'), 'Galaxy Fold');
  assert.equal(E.deviceName('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit'), 'Android');
  assert.equal(E.deviceName('Mozilla/5.0 (Macintosh; Intel Mac OS X)', 5, 'MacIntel'), 'iPad');
  assert.equal(E.syncDay(Date.UTC(2026, 11, 16, 3, 0), 300), '2026-12-15', 'Florida evening is still the 15th');
});
