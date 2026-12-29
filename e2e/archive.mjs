// Attempt archive (0.39.0, plan "Learn vs Perform" W2-D) in a real browser: a history shaped like Viktor's (test/fixtures
// songhistory.js) is archived in IndexedDB at the first start, the stored text is kept, every run gets the schema 3
// fields, thinning past the budget keeps the raw keys in the archive, the export (Everything / 90 days) and the backup
// file carry them, Restore on a fresh device brings them over and Undo takes them back, no IndexedDB = as before.
// Run: python3 -m http.server 8123 & node e2e/archive.mjs   (SHOTS=dir for screenshots)
import { createRequire } from 'module';
import fs from 'fs';
import { buildHistory } from '../test/fixtures/songhistory.js';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const fx = buildHistory();
const browser = await chromium.launch();

async function open({ w = 412, h = 915, seed = fx.text, noIdb = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block', acceptDownloads: true });
  await ctx.addInitScript(({ seed, noIdb }) => {
    if (noIdb) Object.defineProperty(window, 'indexedDB', { value: undefined, configurable: true });
    if (seed && !localStorage.getItem('piano.songs.v1')) localStorage.setItem('piano.songs.v1', seed);
  }, { seed, noIdb });
  const page = framed(await ctx.newPage());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL + '#/settings');
  await page.evaluate(() => window.__piano.arcReady);
  await page.waitForTimeout(200);
  return { ctx, page, errors };
}
const download = async (page, sel) => { const [dl] = await Promise.all([page.waitForEvent('download'), page.click(sel)]); return { name: dl.suggestedFilename(), o: JSON.parse(fs.readFileSync(await dl.path(), 'utf8')) }; };

/* ---------- device A: first start on 0.39.0 ---------- */
{
  const { ctx, page, errors } = await open();
  const st = await page.evaluate(async () => {
    const P = window.__piano, prog = P.prog(), arc = P.arc();
    return { sch: prog.sch, v: prog.v, m3: prog.m3, n: prog.log.length, ids: prog.log.every((e) => e.id && e.kind), count: await arc.count(), bak: await arc.getKV('piano.songs.v2.bak'), lsBak: localStorage.getItem('piano.songs.v2.bak'), stored: JSON.parse(localStorage.getItem('piano.songs.v1')).sch };
  });
  ok(st.sch === 3 && st.v === 2 && st.stored === 3 && st.ids, 'first start: every run has the attempt fields, saved, v stays 2: ' + JSON.stringify(st.m3));
  ok(st.count === st.n, 'every run of the log is in the archive: ' + st.count + ' of ' + st.n);
  ok(st.bak === fx.text && st.lsBak === null, 'the untouched stored text is kept once in the archive (not in the full localStorage)');
  const set = await page.textContent('.scroll');
  ok(/Key history/.test(set) && new RegExp(st.n + ' song attempts kept with every key').test(set), 'Settings › Data says where the history is kept');
  if (shots) await page.screenshot({ path: shots + '/settings-412.png', fullPage: false });
  // play on: 300 runs with keys -> past the budget; the archived ones are thinned, their keys stay in the archive
  const t = await page.evaluate(async () => {
    const P = window.__piano, E = P.E, prog = P.prog(), song = P.allSongs().find((s) => s.id === 'ode');
    const t0 = Date.now() - 3600000;
    const keys = Array.from({ length: 60 }, (_, i) => [i * 400, 60 + (i % 8), 50, 200, i, 1]);
    for (let i = 0; i < 300; i++) E.recordRun(prog, 'ode', E.rangeKey(0, 4), { hands: 'R', mode: 'notes', errs: 0, ms: 24000, tempo: 80, bpm: 80, keys }, t0 + i * 10000, E.bars(song), { song });
    P.saveProg();
    await new Promise((r) => setTimeout(r, 400));
    const arc = P.arc(), all = await arc.all(), by = new Map(all.map((e) => [e.id, e]));
    const ak = prog.log.filter((e) => e.ak);
    const stored = JSON.parse(localStorage.getItem('piano.songs.v1'));
    return { ak: ak.length, akKeys: ak.every((e) => by.get(e.id) && by.get(e.id).keys.length > 0), count: all.length, len: localStorage.getItem('piano.songs.v1').length, storedAk: stored.log.filter((e) => e.ak).length, hist: (await P.songHistory()).length, log: prog.log.length };
  });
  ok(t.ak > 0 && t.akKeys && t.storedAk === t.ak, 'past the budget: archived runs are thinned first (ak), their raw keys stay in the archive: ' + t.ak);
  ok(t.len <= 1200000 && t.count === fx.prog.log.length + 300 && t.hist === t.count && t.log === 2000, 'localStorage stays under the budget, the history keeps the trimmed runs: ' + JSON.stringify(t));
  // export: the sheet, then Everything
  await page.click('[data-act="export-stats"]');
  await page.waitForTimeout(150);
  const sheet = await page.textContent('.sheet');
  ok(/Everything/.test(sheet) && /Last 90 days/.test(sheet), 'Export full stats asks Everything or Last 90 days');
  if (shots) await page.screenshot({ path: shots + '/export-sheet-412.png' });
  const all = await download(page, '.sheet [data-act="export-stats"][data-v="all"]');
  const S = all.o.songs;
  ok(/^piano-stats-\d{4}-\d\d-\d\d-all\.json$/.test(all.name) && S.attempts.length === t.count && S.attemptsAbout.window === 'everything', 'Everything: every archived attempt: ' + S.attempts.length);
  const thinIds = new Set(all.o.songs.progress.log.filter((e) => e.ak).map((e) => e.id));
  ok(S.attempts.filter((e) => thinIds.has(e.id)).every((e) => e.keys.length > 0), 'the file has the raw keys localStorage thinned');
  ok(S.rules && S.rules.mastery && S.rules.fields.buckets && S.buckets.ode && S.mastery.ode && S.classes.ode && S.archive.on && S.progress.sch === 3, 'blocks: buckets, mastery, classes, rules, archive state');
  ok(all.o.items !== undefined && all.o.settings && S.fingers, 'everything the file had before is still there');
  // recompute one bucket from the file alone
  const rc = await page.evaluate((o) => { const E = window.__piano.E; const r = E.recompute(o.songs.attempts, (id) => window.__piano.allSongs().find((s) => s.id === id) || null, { tz: (t) => new Date(t).getTimezoneOffset() }); const k = Object.keys(o.songs.buckets.ode)[0]; const { ids, ...want } = o.songs.buckets.ode[k]; return JSON.stringify(r.ode[k]) === JSON.stringify(want); }, all.o);
  ok(rc, 'a bucket recomputes from the file\'s own raw keys');
  await page.click('[data-act="export-stats"]');
  const d90 = await download(page, '.sheet [data-act="export-stats"][data-v="90"]');
  ok(d90.o.songs.attemptsAbout.window === 'last 90 days' && d90.o.songs.attempts.length === t.count, 'Last 90 days (his history is younger than that)');
  // backup: Copy JSON copies what is shown (it copied the task data only before), Save as file carries the attempts
  await page.click('[data-act="sheet"][data-v="export"]');
  await page.waitForTimeout(150);
  if (shots) await page.screenshot({ path: shots + '/backup-sheet-412.png' });
  const bak = await download(page, '[data-act="backup-file"]');
  ok(/^piano-backup-/.test(bak.name) && bak.o.songs.attempts.length === t.count && bak.o.songs.progress && bak.o.settings, 'Save as file: backup with every archived attempt');
  await page.evaluate(() => { navigator.clipboard.writeText = async (x) => { window.__copied = x; }; });
  await page.click('[data-act="copyjson"]');
  await page.waitForTimeout(100);
  const copied = await page.evaluate(() => window.__copied || '');
  ok(copied.includes('"songs"') && copied.includes('"settings"'), 'Copy JSON copies songs and settings too');
  fs.writeFileSync('/tmp/archive-backup.json', JSON.stringify(bak.o));
  ok(errors.length === 0, 'device A: no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  if (shots) { await page.setViewportSize({ width: 840, height: 1000 }); await page.click('[data-act="sheet"][data-v=""]').catch(() => {}); await page.click('[data-act="export-stats"]'); await page.waitForTimeout(150); await page.screenshot({ path: shots + '/export-sheet-840.png' }); }
  await ctx.close();
}

/* ---------- device B: fresh, Restore of the backup file, Undo ---------- */
{
  const { ctx, page, errors } = await open({ seed: null });
  const text = fs.readFileSync('/tmp/archive-backup.json', 'utf8');
  const n = JSON.parse(text).songs.attempts.length;
  await page.evaluate((t) => window.__piano.merge(t), text);
  await page.waitForTimeout(1500);
  const r = await page.evaluate(async () => ({ count: await window.__piano.arc().count(), info: window.__piano.state().mergeInfo, log: window.__piano.prog().log.length }));
  ok(r.count === n && r.log === 2000 && new RegExp(n - 2000 + ' song attempts added to the key history').test(r.info), 'Restore on a fresh device: the archive gets the whole history: ' + r.info);
  if (shots) await page.screenshot({ path: shots + '/restore-done-412.png' });
  await page.click('[data-act="undo-merge"]');
  await page.waitForTimeout(500);
  const u = await page.evaluate(async () => ({ count: await window.__piano.arc().count(), log: window.__piano.prog().log.length }));
  ok(u.count === 0 && u.log === 0, 'Undo takes the restored attempts out of the archive too: ' + JSON.stringify(u));
  ok(errors.length === 0, 'device B: no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await ctx.close();
}

/* ---------- device C: no IndexedDB ---------- */
{
  const { ctx, page, errors } = await open({ noIdb: true });
  const set = await page.textContent('.scroll');
  ok(/This browser keeps no archive: only the newest 2000 tries are kept/.test(set), 'no IndexedDB: Settings says so');
  const p = await page.evaluate(() => { const prog = window.__piano.prog(); return { sch: prog.sch || null, n: prog.log.length }; });
  ok(p.sch === null && p.n === 2000, 'no IndexedDB: progress loads as before, no pass without a place for its copy');
  await page.click('[data-act="export-stats"]');
  const all = await download(page, '.sheet [data-act="export-stats"][data-v="all"]');
  ok(all.o.songs.attempts.length === 2000 && all.o.songs.archive.state === 'none' && all.o.songs.buckets.ode, 'no IndexedDB: the export still has the log\'s attempts and the computed blocks');
  ok(errors.length === 0, 'device C: no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await ctx.close();
}

await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
