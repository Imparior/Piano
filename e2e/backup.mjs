// Backup to Piano-Data (track S1) in a real browser: connect with a key, the first sync writes this device's files,
// a restore into an empty browser brings everything back (drills, song progress, key history, imported songs, own
// fingering, settings), a try on the second device comes over to the first, offline keeps everything and syncs after,
// a wrong key is refused, the key is in no stored text, backup or export, the mark shows the state.
// Run: python3 -m http.server 8123 & node e2e/backup.mjs   (SHOTS=dir for screenshots)
// REAL=1: against the real Imparior/Piano-Data on a throwaway branch (created and deleted with `gh api`), through the
// container's proxy (it puts the credentials in; the key typed in the page is a dummy). Default: a repository in memory.
import { createRequire } from 'module';
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { buildHistory } from '../test/fixtures/songhistory.js';
import { ghMock } from '../test/fixtures/ghmock.js';
import * as E from '../js/engine/index.js';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const REAL = !!process.env.REAL;
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const KEY = 'github_pat_' + 'T3stKeyOnly'.padEnd(60, 'x');

// the repository: in memory, or a throwaway branch of the real one
const mock = ghMock({ token: KEY });
let branch = 'main';
if (REAL) {
  branch = 'sync-test-' + Date.now();
  const sha = execSync('gh api repos/Imparior/Piano-Data/git/ref/heads/main --jq .object.sha').toString().trim();
  execSync(`gh api -X POST repos/Imparior/Piano-Data/git/refs -f ref=refs/heads/${branch} -f sha=${sha}`);
  console.log('branch ' + branch);
}
const repoFiles = () => {
  if (!REAL) return mock.files();
  const head = execSync(`gh api repos/Imparior/Piano-Data/git/ref/heads/${branch} --jq .object.sha`).toString().trim();
  const tree = JSON.parse(execSync(`gh api "repos/Imparior/Piano-Data/git/trees/${head}?recursive=1"`, { maxBuffer: 1e8 }).toString());
  return new Map(tree.tree.filter((e) => e.type === 'blob').map((e) => [e.path, { sha: e.sha, text: () => execSync(`gh api repos/Imparior/Piano-Data/git/blobs/${e.sha} -H "Accept: application/vnd.github.raw+json"`, { maxBuffer: 1e8 }).toString() }]));
};
const fileText = (f) => (typeof f === 'string' ? f : f.text());

const fx = buildHistory();
const drills = (() => { const d = E.emptyData(); const t = Date.UTC(2026, 11, 15, 1); for (let i = 0; i < 40; i++) { const key = 'note:' + 'CDEFGAB'[i % 7]; d.items[key] = { n: (d.items[key] ? d.items[key].n : 0) + 1, ok: 1, last: t + i * 5000, avg: 900 }; d.log.push({ t: t + i * 5000, key, ok: 1, ms: 900, mode: 'notes' }); } return JSON.stringify(d); })();
const browser = await chromium.launch(REAL ? { proxy: { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } } : {});

async function open({ seed = null, w = 412, h = 915 } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block', acceptDownloads: true, ignoreHTTPSErrors: REAL });
  if (!REAL) {
    await ctx.route('https://api.github.com/**', async (route) => {
      const q = route.request(), hd = q.headers();
      let res;
      try { res = await mock.fetch(q.url(), { method: q.method(), headers: { Authorization: hd.authorization }, body: q.postData() || undefined }); } catch (_) { await route.abort('internetdisconnected'); return; }
      await route.fulfill({ status: res.status, body: await res.text(), headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } });
    });
  }
  await ctx.addInitScript(({ seed, branch }) => {
    window.__pianoSync = { branch };
    if (seed && !localStorage.getItem('piano.songs.v1')) for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
  }, { seed, branch });
  const page = framed(await ctx.newPage());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(m.text())) errors.push(m.text()); });
  await page.goto(URL + '#/settings');
  await page.evaluate(() => window.__piano.bkReady);
  await page.waitForTimeout(300);
  return { ctx, page, errors };
}
const connect = async (page, key = KEY) => {
  await page.fill('#bkToken', key);
  await page.click('[data-act="bk-connect"]');
  await page.waitForFunction(() => !window.__piano.bk.B.busy && window.__piano.bk.B.phase !== 'syncing', null, { timeout: 120000 });
  await page.waitForTimeout(400);
};
const stateOf = (page) => page.evaluate(async () => {
  const P = window.__piano, d = P.data(), p = P.prog(), arc = P.arc();
  return { items: Object.keys(d.items).length, log: d.log.length, runs: p.log.length, arc: arc ? await arc.count() : 0, lib: JSON.parse(localStorage.getItem('piano.songs.lib') || '[]').length, fingers: JSON.parse(localStorage.getItem('piano.fingers.v1') || '{"s":{}}').s, lesLen: P.cfg().lesLen, phase: P.bk.B.phase, dev: P.bk.st.dev };
});
const lib1 = [{ id: 'imp-test', title: 'My import', composer: '', bpm: 90, notes: [{ t: 0, d: 1, m: 60, h: 'R', f: 1 }, { t: 1, d: 1, m: 62, h: 'R', f: 2 }], phrases: [{ from: 0, to: 1 }], sigs: [{ t: 0, num: 4, den: 4 }] }];

/* ---------- device A: his phone with history, connects ---------- */
const A = await open({ seed: { 'piano.songs.v1': fx.text, 'piano.data.v1': drills, 'piano.songs.lib': JSON.stringify(lib1), 'piano.fingers.v1': JSON.stringify({ v: 1, s: { 'ode|R|abc': { 'R:0:64': 3 } } }), 'piano.settings': JSON.stringify({ lesLen: 45, midiIn: 'fold-midi' }) } });
{
  const { page, errors } = A;
  if (shots) { await page.evaluate(() => document.getElementById('bkBlock').scrollIntoView()); await page.screenshot({ path: shots + '/01-settings-off-412.png' }); }
  ok(await page.$('#bkToken') !== null, 'A: Settings shows the key field while not connected');
  // a wrong key: refused, nothing kept
  await page.fill('#bkToken', 'not-a-key');
  await page.click('[data-act="bk-connect"]');
  await page.waitForTimeout(200);
  ok(!(await page.evaluate(() => window.__piano.bk.B.token)), 'A: a text that is not a GitHub key is refused');
  if (!REAL) {
    await page.fill('#bkToken', 'github_pat_' + 'W'.repeat(60));
    await page.click('[data-act="bk-connect"]');
    await page.waitForTimeout(500);
    ok(!(await page.evaluate(() => window.__piano.bk.B.token)) && !(await page.evaluate(() => window.__piano.arc().getKV('piano.sync.token'))), 'A: a key GitHub does not accept is not kept');
  }
  const t0 = Date.now();
  await connect(page);
  const s = await stateOf(page);
  ok(s.phase === 'ok', 'A: connected and synced (' + s.phase + ', ' + (Date.now() - t0) + ' ms) ' + (await page.evaluate(() => window.__piano.bk.st.errMsg || '')));
  const files = repoFiles(), dev = s.dev.id;
  for (const f of ['data', 'progress', 'songs', 'fingers', 'settings']) ok(files.has('state/' + dev + '/' + f + '.json'), 'A: state/' + dev + '/' + f + '.json written');
  const att = [...files.keys()].filter((p) => p.startsWith('attempts/') && p.includes(dev));
  const nAtt = att.reduce((n, p) => n + E.parseJsonl(fileText(files.get(p))).length, 0);
  ok(nAtt === s.arc, 'A: every archived try is in the day files (' + nAtt + ' of ' + s.arc + ', ' + att.length + ' days)');
  const dr = [...files.keys()].filter((p) => p.startsWith('drills/') && p.includes(dev));
  ok(dr.reduce((n, p) => n + E.parseJsonl(fileText(files.get(p))).length, 0) === 40, 'A: the 40 drill answers are in the day files');
  ok([...files.keys()].some((p) => p.startsWith('snapshots/') && p.includes(dev)), 'A: a full copy (snapshot) was made');
  const ls = await page.evaluate(() => JSON.stringify(Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)]))));
  ok(!ls.includes('T3stKeyOnly'), 'A: the key is in no localStorage text');
  let leak = false;
  for (const [, f] of files) if (fileText(f).includes('T3stKeyOnly')) leak = true;
  ok(!leak, 'A: the key is in no file of the repository');
  const backupText = await page.evaluate(() => window.__piano.E.toBackup(window.__piano.data(), window.__piano.state().backupExtra()));
  ok(!backupText.includes('T3stKeyOnly'), 'A: the key is not in a backup text');
  const mark = await page.evaluate(() => { const el = document.querySelector('.bbar [data-smark]'); return el && el.title; });
  ok(mark === 'Synced', 'A: the Settings tab mark says Synced (' + mark + ')');
  if (shots) { await page.evaluate(() => document.getElementById('bkBlock').scrollIntoView()); await page.screenshot({ path: shots + '/02-settings-synced-412.png' }); }
  // DUMP=dir: the repository as device A left it, and what a restore must bring back (e2e/backup-real.mjs reads it)
  if (process.env.DUMP && !REAL) {
    for (const [p, text] of mock.files()) { const f = path.join(process.env.DUMP, p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); }
    fs.writeFileSync(path.join(process.env.DUMP, '..', 'expect.json'), JSON.stringify({ items: s.items, log: s.log, runs: s.runs, arc: s.arc, lesLen: s.lesLen }));
  }
  ok(!errors.length, 'A: no page errors ' + errors.join(' | '));
  A.s = s;
}

/* ---------- device B: an empty browser, the real restore ---------- */
const B = await open({ w: 1280, h: 900 });
{
  const { page, errors } = B;
  const before = await stateOf(page);
  ok(before.items === 0 && before.runs === 0 && before.arc === 0, 'B: starts empty');
  await connect(page);
  await page.waitForTimeout(800);
  const s = await stateOf(page);
  ok(s.items === A.s.items, 'B: drill items restored (' + s.items + ' of ' + A.s.items + ')');
  ok(s.log === A.s.log, 'B: drill answers restored (' + s.log + ' of ' + A.s.log + ')');
  ok(s.runs === A.s.runs, 'B: song runs restored (' + s.runs + ' of ' + A.s.runs + ')');
  ok(s.arc === A.s.arc, 'B: the key history (archive) restored (' + s.arc + ' of ' + A.s.arc + ')');
  ok(s.lib === 1, 'B: imported song restored');
  ok(s.fingers['ode|R|abc'] && s.fingers['ode|R|abc']['R:0:64'] === 3, 'B: own fingering restored');
  ok(s.lesLen === 45, 'B: settings restored (lesson length 45)');
  const same = await page.evaluate(async (A) => { const P = window.__piano; const h = await P.songHistory(); return h.length; });
  ok(same >= A.s.arc, 'B: the full song history reads ' + same + ' tries');
  const files = repoFiles();
  ok(![...files.keys()].some((p) => p.startsWith('attempts/') && p.includes(s.dev.id)), 'B: the restored tries are not written again as B\'s');
  if (shots) await page.screenshot({ path: shots + '/03-restored-1280.png' });
  await page.goto(URL + '#/progress'); await page.waitForTimeout(500);
  if (shots) await page.screenshot({ path: shots + '/04-restored-progress-1280.png' });
  ok(!errors.length, 'B: no page errors ' + errors.join(' | '));
  B.s = s;
}

/* ---------- B plays, A takes it in ---------- */
{
  const t = Date.now();
  await B.page.evaluate((t) => {
    const P = window.__piano, p = P.prog();
    p.log.push({ t, song: 'ode', range: '0-2', hands: 'R', mode: 'notes', errs: 0, tempo: 100, keys: [[0, 64, 80, 300, 0, 1]], id: t + ':0-2:R' });
    P.saveProg();
    const d = P.data(); d.items['note:F#'] = { n: 1, ok: 1, last: t }; d.log.push({ t, key: 'note:F#', ok: 1, ms: 700 });
    localStorage.setItem('piano.data.v1', JSON.stringify(d));
  }, t);
  await B.page.waitForTimeout(300);
  await B.page.goto(URL + '#/settings'); await B.page.waitForTimeout(200);
  await B.page.click('[data-act="bk-sync"]');
  await B.page.waitForFunction(() => !window.__piano.bk.B.busy, null, { timeout: 120000 });
  const files = repoFiles();
  const bAtt = [...files.keys()].filter((p) => p.startsWith('attempts/') && p.includes(B.s.dev.id));
  ok(bAtt.length === 1 && E.parseJsonl(fileText(files.get(bAtt[0]))).length === 1, 'B: only the try played on B is in B\'s day file');
  await A.page.goto(URL + '#/settings'); await A.page.waitForTimeout(200);
  await A.page.click('[data-act="bk-sync"]');
  await A.page.waitForFunction(() => !window.__piano.bk.B.busy, null, { timeout: 120000 });
  const s = await stateOf(A.page);
  ok(s.runs === A.s.runs + 1 || s.runs === 2000, 'A: B\'s try came over (' + A.s.runs + ' -> ' + s.runs + ')');
  ok(s.items === A.s.items + 1, 'A: B\'s answer came over (items ' + A.s.items + ' -> ' + s.items + ')');
  ok(s.lesLen === 45 && (await A.page.evaluate(() => window.__piano.cfg().midiIn)) === 'fold-midi', 'A: settings stay A\'s');
  const files2 = repoFiles();
  ok(![...files2.keys()].some((p) => p.startsWith('drills/') && p.includes(A.s.dev.id) && fileText(files2.get(p)).includes('note:F#')), 'A: B\'s answer is not written as A\'s');
  const others = await A.page.evaluate(() => Object.values(window.__piano.bk.st.devices || {}).map((d) => d.name));
  ok(others.length === 1, 'A: Settings knows the other device (' + others.join(', ') + ')');
}

/* ---------- offline, then back ---------- */
{
  const { ctx, page } = A;
  await ctx.setOffline(true); mock.down = true; // a routed request does not see the browser's offline mode
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.click('[data-act="bk-sync"]');
  await page.waitForFunction(() => !window.__piano.bk.B.busy, null, { timeout: 60000 });
  const ph = await page.evaluate(() => window.__piano.bk.B.phase);
  ok(ph === 'offline', 'A: offline shows "Offline · saved locally" (' + ph + ')');
  if (shots) await page.screenshot({ path: shots + '/05-offline-412.png' });
  await ctx.setOffline(false); mock.down = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForFunction(() => window.__piano.bk.B.phase === 'ok', null, { timeout: 60000 }).catch(() => {});
  ok((await page.evaluate(() => window.__piano.bk.B.phase)) === 'ok', 'A: back online, it syncs by itself');
}

/* ---------- backup history: a full copy restores through the Restore sheet ---------- */
{
  const { page } = B;
  await page.goto(URL + '#/settings'); await page.waitForTimeout(200);
  await page.click('[data-act="bk-snaps"]');
  await page.waitForSelector('[data-act="bk-restore"]', { timeout: 60000 });
  if (shots) await page.screenshot({ path: shots + '/06-history-1280.png' });
  await page.click('[data-act="bk-restore"]');
  await page.waitForFunction(() => window.__piano.state().sheet === 'done', null, { timeout: 60000 }).catch(() => {});
  const info = await page.evaluate(() => window.__piano.state().mergeInfo);
  ok(/kept as newer/.test(info), 'B: Restore of a full copy goes through the Restore sheet (' + info.slice(0, 80) + ')');
}

/* ---------- Disconnect: the key goes, practice stays ---------- */
{
  const { page } = A;
  await page.goto(URL + '#/settings'); await page.waitForTimeout(200);
  const before = await stateOf(page);
  await page.click('[data-act="bk-off"]');
  await page.waitForTimeout(300);
  const after = await stateOf(page);
  ok(after.phase === 'off' && !(await page.evaluate(() => window.__piano.arc().getKV('piano.sync.token'))), 'A: Disconnect takes the key off');
  ok(after.items === before.items && after.runs === before.runs && after.arc === before.arc, 'A: Disconnect keeps all practice');
}

await browser.close();
if (REAL) { try { execSync(`gh api -X DELETE repos/Imparior/Piano-Data/git/refs/heads/${branch}`); console.log('branch deleted'); } catch (e) { console.log('could not delete ' + branch); } }
console.log(fails ? fails + ' FAILED' : 'all passed');
process.exit(fails ? 1 : 0);
