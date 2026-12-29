// Backup to Piano-Data, audit S2 in a real browser (repository in memory, fixtures/ghmock.js): the cases around the
// twelve scenarios that only the real screens can show. A repository that holds files the merge cannot take, the line
// dropping in the middle of a restore into a wiped browser, a pull that lands while a round is on the screen, a device
// that kept its id and lost its practice, a reload (the key and the device stay), and no try or answer written under
// two devices.
// Run: python3 -m http.server 8123 & node e2e/backupaudit.mjs
import { createRequire } from 'module';
import { buildHistory } from '../test/fixtures/songhistory.js';
import { ghMock } from '../test/fixtures/ghmock.js';
import * as E from '../js/engine/index.js';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const KEY = 'github_pat_' + 'T3stKeyOnly'.padEnd(60, 'x');
const mock = ghMock({ token: KEY });
const net = { dropBlobsAfter: -1, blobs: 0 }; // the line drops after this many file downloads
const fx = buildHistory();
const drills = (() => { const d = E.emptyData(); const t = Date.UTC(2026, 11, 15, 1); for (let i = 0; i < 40; i++) { const key = 'note:' + 'CDEFGAB'[i % 7]; d.items[key] = { n: (d.items[key] ? d.items[key].n : 0) + 1, ok: 1, last: t + i * 5000, avg: 900 }; d.log.push({ t: t + i * 5000, key, ok: 1, ms: 900 }); } return JSON.stringify(d); })();
const browser = await chromium.launch();

async function open({ seed = null, w = 412, h = 915 } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
  await ctx.route('https://api.github.com/**', async (route) => {
    const q = route.request(), hd = q.headers();
    if (q.method() === 'GET' && /\/git\/blobs\//.test(q.url()) && net.dropBlobsAfter >= 0 && net.blobs++ >= net.dropBlobsAfter) { await route.abort('internetdisconnected'); return; }
    let res;
    try { res = await mock.fetch(q.url(), { method: q.method(), headers: { Authorization: hd.authorization }, body: q.postData() || undefined }); } catch (_) { await route.abort('internetdisconnected'); return; }
    await route.fulfill({ status: res.status, body: await res.text(), headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } });
  });
  await ctx.addInitScript(({ seed }) => {
    if (seed && !localStorage.getItem('piano.sync')) for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
  }, { seed });
  const page = framed(await ctx.newPage());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(m.text())) errors.push(m.text()); });
  await page.goto(URL + '#/settings');
  await page.evaluate(() => window.__piano.bkReady);
  await page.waitForTimeout(300);
  return { ctx, page, errors };
}
const idle = (page) => page.waitForFunction(() => !window.__piano.bk.B.busy && window.__piano.bk.B.phase !== 'syncing', null, { timeout: 120000 });
const connect = async (page) => { await page.fill('#bkToken', KEY); await page.click('[data-act="bk-connect"]'); await idle(page); await page.waitForTimeout(400); };
const sync = async (page) => { await page.evaluate(() => window.__piano.bk.run('now')); await idle(page); await page.waitForTimeout(300); };
const stateOf = (page) => page.evaluate(async () => {
  const P = window.__piano, d = P.data(), p = P.prog(), arc = P.arc();
  return { items: Object.keys(d.items).sort(), log: d.log.length, runs: p.log.map((e) => P.E.attemptId(e)).sort(), arc: arc ? [...(await arc.ids())].sort() : [], lesLen: P.cfg().lesLen, phase: P.bk.B.phase, err: P.bk.st.errMsg || '', dev: P.bk.st.dev.id, token: !!P.bk.B.token };
});
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
// every try id / answer key of the repository -> the devices whose day files hold it
const owners = (kind) => {
  const m = new Map();
  for (const [p, text] of mock.files()) { const k = E.parsePath(p); if (!k || k.kind !== kind) continue; for (const e of E.parseJsonl(text)) { const id = kind === 'attempts' ? E.attemptId(e) : e.t + '|' + e.key; if (!m.has(id)) m.set(id, new Set()); m.get(id).add(k.dev); } }
  return m;
};
const noDouble = (msg) => { const a = [...owners('attempts').values()].filter((s) => s.size > 1).length, d = [...owners('drills').values()].filter((s) => s.size > 1).length; ok(a === 0 && d === 0, msg + ' (tries under two devices: ' + a + ', answers: ' + d + ')'); };

/* ---------- device A with history connects ---------- */
const A = await open({ seed: { 'piano.songs.v1': fx.text, 'piano.data.v1': drills, 'piano.settings': JSON.stringify({ lesLen: 45 }) } });
await connect(A.page);
A.s = await stateOf(A.page);
ok(A.s.phase === 'ok', 'A: connected and synced ' + A.s.err);

/* ---------- a device whose files the merge cannot take ---------- */
{
  const gh = E.ghRepo({ token: KEY, fetch: mock.fetch }), head = await gh.head();
  const bad = {
    'devices/bad-zzzzzz.json': 'null',
    'state/bad-zzzzzz/data.json': '{"v":1,"items":"x","log":7,"skills":[1,2],"sessions":"no"}',
    'state/bad-zzzzzz/progress.json': '{"v":2,"songs":5,"log":"abc"}',
    'state/bad-zzzzzz/songs.json': '{"not":"a list"}',
    'state/bad-zzzzzz/fingers.json': '[1,2,3]',
    'state/bad-zzzzzz/settings.json': '"text"',
    'attempts/2026/12/bad-zzzzzz-14.jsonl': '{"t":1797260400000,"song":"ode","range":"0-4","hands":"R","keys":"zz","id":"x1"}\n{"t":"no"}\n[1,2]\nnull\n{"t":1797260400500,"song":"ode","range":7,"hands":null,"keys":[["a"]],"errs":"many"}\n{"cut',
    'state/half-yyyyyy/data.json': '{"v":1,"items":{"note:C":{"n":1,"ok":1,"la',
  };
  const entries = [];
  for (const [p, t] of Object.entries(bad)) entries.push([p, await gh.putBlob(t)]);
  await gh.moveTo(await gh.putCommit('broken device', await gh.putTree(head.tree, entries), head.commit));
  await sync(A.page);
  const s = await stateOf(A.page);
  ok(s.phase === 'ok', 'broken files: the sync still ends well (' + s.phase + ' ' + s.err + ')');
  ok(same(s.items, A.s.items) && s.log === A.s.log && A.s.runs.every((id) => s.runs.includes(id)), 'broken files: nothing of A changed or went missing');
  ok(!A.errors.length, 'broken files: no page errors ' + A.errors.join(' | ').slice(0, 300));
  // A is still backed up after them
  const t = Date.now();
  await A.page.evaluate((t) => { const P = window.__piano; P.prog().log.push({ t, song: 'ode', range: '0-2', hands: 'R', mode: 'notes', errs: 0, tempo: 100, keys: [[0, 64, 80, 300, 0, 1]], id: t + ':0-2:R' }); P.saveProg(); }, t);
  await A.page.waitForTimeout(300);
  await sync(A.page);
  ok(owners('attempts').has(t + ':0-2:R'), 'broken files: a new try of A still reaches the repository');
  await A.page.goto(URL + '#/home'); await A.page.waitForTimeout(300);
  await A.page.goto(URL + '#/progress'); await A.page.waitForTimeout(300);
  await A.page.evaluate(() => window.__piano.openSong('ode')); await A.page.waitForTimeout(500);
  await A.page.evaluate(() => window.__piano.go('settings')); await A.page.waitForTimeout(300);
  ok(!A.errors.length, 'broken files: Today, Progress and the song open after it ' + A.errors.join(' | ').slice(0, 300));
  A.s = await stateOf(A.page);
}

/* ---------- a wiped browser: the line drops in the middle of the restore, then it goes on ---------- */
const B = await open({ w: 1280, h: 900 });
{
  net.blobs = 0; net.dropBlobsAfter = 4;
  await connect(B.page);
  let s = await stateOf(B.page);
  ok(s.phase === 'offline' && s.token, 'wiped browser: the line dropped, the mark says offline, the key is kept (' + s.phase + ')');
  net.dropBlobsAfter = -1;
  await sync(B.page);
  s = await stateOf(B.page);
  ok(s.phase === 'ok', 'wiped browser: the next sync ends well ' + s.err);
  ok(same(s.items, A.s.items) && s.log === A.s.log, 'wiped browser: every drill item and answer is back (' + s.items.length + ' items, ' + s.log + ' answers)');
  ok(s.runs.length === Math.min(E.MAX_RUNS, A.s.arc.length) && A.s.arc.every((id) => s.arc.includes(id)), 'wiped browser: every song try is back, with its key history (' + s.runs.length + ' / ' + s.arc.length + ') missing runs ' + A.s.runs.filter((id) => !s.runs.includes(id)).length + ' of ' + A.s.runs.length + ', arc ' + A.s.arc.filter((id) => !s.arc.includes(id)).length + ' of ' + A.s.arc.length);
  ok(s.lesLen === 45, 'wiped browser: settings came along');
  ok(s.dev !== A.s.dev, 'wiped browser: it is a new device in the repository');
  noDouble('wiped browser: nothing of A is written again under the new device');
  ok(!B.errors.length, 'wiped browser: no page errors ' + B.errors.join(' | ').slice(0, 300));
  B.s = s;
}

/* ---------- a pull lands while a round is on the screen ---------- */
{
  const t = Date.now();
  await A.page.evaluate((t) => { const P = window.__piano, d = P.data(); d.items['note:F#'] = { n: 1, ok: 1, last: t }; d.log.push({ t, key: 'note:F#', ok: 1, ms: 700 }); localStorage.setItem('piano.data.v1', JSON.stringify(d)); P.prog().log.push({ t, song: 'ode', range: '2-4', hands: 'R', mode: 'notes', errs: 0, tempo: 100, keys: [[0, 64, 80, 300, 0, 1]], id: t + ':2-4:R' }); P.saveProg(); }, t);
  await A.page.waitForTimeout(300);
  await sync(A.page);
  await B.page.evaluate(() => window.__piano.startRound('notes'));
  await B.page.waitForTimeout(300);
  const before = await B.page.evaluate(() => { const S = window.__piano.state(); S.round.auditMark = 1; document.querySelector('.main').dataset.audit = '1'; return { screen: S.screen, task: '1' }; });
  await sync(B.page);
  const after = await B.page.evaluate(() => { const S = window.__piano.state(), P = window.__piano; return { screen: S.screen, task: String(S.round.auditMark) + (document.querySelector('.main').dataset.audit === '1' ? '' : ' repainted'), has: !!P.data().items['note:F#'], run: P.prog().log.some((e) => e.range === '2-4') }; });
  ok(before.screen === 'train' && after.screen === 'train' && after.task === before.task, 'pull during a round: the round stays on the screen and is not painted again (' + after.screen + ' ' + after.task + ')');
  ok(after.has && after.run, 'pull during a round: the other device\'s answer and try came in');
  await B.page.evaluate(() => window.__piano.go('home'));
  await B.page.waitForTimeout(300);
  ok(!B.errors.length, 'pull during a round: no page errors ' + B.errors.join(' | ').slice(0, 300));
  noDouble('pull during a round: nothing written twice');
}

/* ---------- reload: the device and the key stay; then the device loses its practice but keeps its id ---------- */
{
  await sync(A.page);
  A.s = await stateOf(A.page);
  await A.page.reload(); await A.page.evaluate(() => window.__piano.bkReady); await A.page.waitForTimeout(2500); await idle(A.page);
  let s = await stateOf(A.page);
  ok(s.dev === A.s.dev && s.token && s.phase === 'ok', 'reload: same device, the key is still there, synced at start (' + s.phase + ')');
  const size = (p) => (mock.files().get(p) || '').length;
  const dataBefore = size('state/' + s.dev + '/data.json'), progBefore = size('state/' + s.dev + '/progress.json');
  const attBefore = [...owners('attempts').values()].filter((o) => o.has(s.dev)).length;
  await A.page.evaluate(async () => { for (const k of ['piano.data.v1', 'piano.songs.v1', 'piano.settings']) localStorage.removeItem(k); const arc = window.__piano.arc(); await arc.del([...(await arc.ids())]); });
  await A.page.reload(); await A.page.evaluate(() => window.__piano.bkReady);
  const lost = await stateOf(A.page);
  await A.page.waitForTimeout(2500); await idle(A.page); await A.page.waitForTimeout(500);
  s = await stateOf(A.page);
  ok(lost.items.length === 0 && s.dev === A.s.dev, 'lost practice: the device opened empty with its old id');
  ok(s.phase === 'ok' && same(s.items, A.s.items) && s.log === A.s.log, 'lost practice: drills are back from its own files (' + s.items.length + ' items, ' + s.log + ' answers) ' + s.err);
  ok(A.s.runs.every((id) => s.runs.includes(id)) && A.s.arc.every((id) => s.arc.includes(id)), 'lost practice: song tries and key history are back (' + s.runs.length + ' / ' + s.arc.length + ') missing runs ' + A.s.runs.filter((id) => !s.runs.includes(id)).length + ' of ' + A.s.runs.length + ', arc ' + A.s.arc.filter((id) => !s.arc.includes(id)).length + ' of ' + A.s.arc.length);
  ok(s.lesLen === 45, 'lost practice: its settings are back');
  await sync(A.page);
  ok(size('state/' + s.dev + '/data.json') >= dataBefore * 0.9 && size('state/' + s.dev + '/progress.json') >= progBefore * 0.9, 'lost practice: its files in the repository were not replaced by empty ones');
  ok([...owners('attempts').values()].filter((o) => o.has(s.dev)).length === attBefore, 'lost practice: its day files hold every try as before (' + attBefore + ')');
  noDouble('lost practice: nothing written twice');
  ok(!A.errors.length, 'lost practice: no page errors ' + A.errors.join(' | ').slice(0, 300));
}

await browser.close();
console.log(fails ? fails + ' FAILED' : 'all passed');
process.exit(fails ? 1 : 0);
