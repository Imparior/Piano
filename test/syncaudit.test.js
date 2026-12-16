// Backup to Piano-Data, audit S2 (2026-12-16): what the twelve scenarios of sync.test.js did not replay. A sync that
// breaks half way, a race with drill answers, a file that cannot be merged, a device that lost its own data.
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
    preCopy: async () => { d.pre++; await d.arc.setKV('pre', JSON.stringify(d.data)); },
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

const ids = (gh, path) => E.parseJsonl(gh.files().get(path) || '').map((e) => e.id || e.t + '|' + e.key);

test('A1. the branch moved during a sync: answers of the other device are not written as this device\'s own', async () => {
  const gh = ghMock(), a = device('Fold', gh), b = device('iPad', gh);
  a.answer(T0 + 1000); a.answer(T0 + 2000, 'note:D'); await a.sync(T0 + 3000);
  b.answer(T0 + 5000, 'note:E');
  gh.failMove = 1; gh.onRace = async () => { gh.onRace = null; await a.play(T0 + 6000); await a.sync(T0 + 6500); };
  await b.sync(T0 + 7000);
  assert.deepEqual(ids(gh, 'drills/2026/12/ipad-abc123-14.jsonl'), [T0 + 5000 + '|note:E']);
});

test('A2. the connection drops in the middle of a pull: what was taken in is not pushed as this device\'s own later', async () => {
  const gh = ghMock(), a = device('Fold', gh), c = device('Mac', gh), b = device('iPad', gh);
  const ea = await a.play(T0); a.answer(T0 + 100); await a.sync(T0 + 1000);
  await c.play(T0 + 2000); c.answer(T0 + 2100, 'note:D'); await c.sync(T0 + 3000);
  await a.play(T0 + 3500); a.answer(T0 + 3600, 'note:G'); await a.sync(T0 + 3700); // the Mac has not seen these two
  await b.play(T0 + 4000); b.answer(T0 + 4100, 'note:E');
  // the pull reads one device, merges it, then the line drops while the next device is read
  const real = gh.fetch; let merged = 0;
  const ctx = b.ctx(T0 + 5000), mi = ctx.mergeIn;
  ctx.mergeIn = async (p) => { const r = await mi(p); merged++; return r; };
  ctx.gh = E.ghRepo({ token: 'tok', fetch: async (u, o) => { if (merged >= 1 && /\/git\/blobs\//.test(u)) throw new TypeError('Failed to fetch'); return real(u, o); } });
  await assert.rejects(E.syncOnce(ctx), (e) => e.kind === 'offline');
  assert.ok(merged >= 1);
  await b.sync(T0 + 6000);
  assert.deepEqual(ids(gh, 'attempts/2026/12/ipad-abc123-14.jsonl'), [T0 + 4000 + ':0-4:R']);
  assert.deepEqual(ids(gh, 'drills/2026/12/ipad-abc123-14.jsonl'), [T0 + 4100 + '|note:E']);
  assert.equal(b.prog.log.length, 4, 'and everything of the other two came in');
  assert.ok((await b.arc.ids()).has(ea.id));
});

test('A3. a file of another device that the merge cannot take: skipped, the sync still pulls the rest and pushes', async () => {
  const gh = ghMock(), a = device('Fold', gh), c = device('Mac', gh), b = device('iPad', gh);
  await a.play(T0); await a.sync(T0 + 1000);
  await c.play(T0 + 2000); await c.sync(T0 + 3000);
  await b.play(T0 + 4000);
  const bad = (p) => { if (p.dev === 'fold-abc123') throw new TypeError('x is not iterable'); };
  const ctx = b.ctx(T0 + 5000), mi = ctx.mergeIn;
  ctx.mergeIn = async (p) => { bad(p); return mi(p); };
  const r = await E.syncOnce(ctx);
  assert.ok(r.pushed.commit, 'this device is still backed up');
  assert.ok(gh.files().has('attempts/2026/12/ipad-abc123-14.jsonl'));
  assert.equal(b.prog.log.filter((e) => e.t === T0 + 2000).length, 1, 'the Mac came in');
  assert.equal(r.pulled.skipped, 1);
  gh.calls.length = 0;
  await b.sync(T0 + 6000);
  assert.equal(gh.calls.filter((x) => x.includes('/git/blobs/')).length, 0, 'the unreadable file is not downloaded again until it changes');
});

test('A4. a day file only grows: tries the archive no longer holds stay in the repository', async () => {
  const gh = ghMock(), a = device('Fold', gh), b = device('iPad', gh);
  await b.play(T0 - 5000); await b.sync(T0 - 1000);
  await a.play(T0); await a.play(T0 + 60000); await a.sync(T0 + 100000);
  a.arc = E.memoryArchive(); // the browser dropped IndexedDB; localStorage (device id, sync state) stayed
  await a.play(T0 + 200000);
  await a.sync(T0 + 300000);
  assert.equal(ids(gh, 'attempts/2026/12/fold-abc123-14.jsonl').length, 3);
  assert.equal((await a.arc.ids()).size, 4, 'and the key history comes back into the archive: its own tries and the iPad\'s');
  assert.equal(ids(gh, 'attempts/2026/12/ipad-abc123-14.jsonl').length, 1);
  gh.calls.length = 0;
  await a.sync(T0 + 400000);
  assert.equal(gh.calls.filter((x) => x.includes('/git/blobs/')).length, 0, 'read again once, not at every sync');
});

test('A5. a device that lost its data but kept its id: takes its own files back, never writes the empty state over them', async () => {
  const gh = ghMock(), a = device('Fold', gh);
  await a.play(T0); a.answer(T0 + 1000); a.cfg.lesLen = 45; await a.sync(T0 + 2000);
  const before = gh.files().get('state/fold-abc123/data.json');
  a.data = E.emptyData(); a.prog = E.emptyProgress(); a.arc = E.memoryArchive(); a.cfg = { lesLen: 20 };
  const r = await a.sync(T0 + 5000);
  assert.equal(Object.keys(a.data.items).length, 1, 'the notes came back');
  assert.equal(a.prog.log.length, 1);
  assert.equal((await a.arc.ids()).size, 1, 'the key history too');
  assert.equal(a.cfg.lesLen, 45, 'and its settings');
  assert.equal(Object.keys(JSON.parse(gh.files().get('state/fold-abc123/data.json')).items).length, Object.keys(JSON.parse(before).items).length);
  assert.equal(ids(gh, 'attempts/2026/12/fold-abc123-14.jsonl').length, 1);
  assert.equal(ids(gh, 'drills/2026/12/fold-abc123-14.jsonl').length, 1);
  assert.ok(r.pulled.files > 0);
});

test('A6. two devices that already hold the same history (a Restore from a file before the backup existed): written once', async () => {
  const gh = ghMock(), a = device('Fold', gh), b = device('iPad', gh);
  const e = await a.play(T0); a.answer(T0 + 1000);
  b.prog.log.push({ ...e }); await b.arc.put([{ ...e }]); b.data.items['note:C'] = { n: 1, ok: 1, last: T0 + 1000 }; b.data.log.push({ t: T0 + 1000, key: 'note:C', ok: 1, ms: 900 });
  await a.sync(T0 + 2000); await b.sync(T0 + 3000); await a.sync(T0 + 4000);
  assert.equal(gh.files().has('attempts/2026/12/ipad-abc123-14.jsonl'), false);
  assert.equal(gh.files().has('drills/2026/12/ipad-abc123-14.jsonl'), false);
  assert.equal(a.prog.log.length, 1); assert.equal(b.prog.log.length, 1); assert.equal(a.data.log.length, 1);
});

test('A7. an empty new device never changes a file of another device', async () => {
  const gh = ghMock(), a = device('Fold', gh), n = device('New', gh);
  await a.play(T0); a.answer(T0 + 1000); await a.sync(T0 + 2000);
  const before = new Map([...gh.files()].filter(([p]) => p.includes('fold-abc123')));
  gh.down = true; await assert.rejects(n.sync(T0 + 3000)); gh.down = false;
  await n.sync(T0 + 4000, { pullOnly: false });
  for (const [p, t] of before) assert.equal(gh.files().get(p), t, p);
  assert.equal(n.prog.log.length, 1);
});
