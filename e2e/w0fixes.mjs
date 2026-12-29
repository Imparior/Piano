// W0 fixes (0.50.3) in a real browser: the automatic copy (last 5, archive), the stale window merging before it saves,
// a failed save being said. Run: python3 -m http.server 8123 & node e2e/w0fixes.mjs
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
const SEED = { v: 2, sch: 3, songs: { ode: { runs: 4, last: 1, bars: {} } }, log: [] };
await ctx.addInitScript((seed) => { if (!localStorage.getItem('piano.songs.v1')) localStorage.setItem('piano.songs.v1', JSON.stringify(seed)); }, SEED);
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(URL + '#/settings');
await page.evaluate(() => window.__piano.arcReady);
await page.waitForTimeout(200);

// 1. automatic copy before the first start of this version
const s0 = await page.evaluate(async () => { const a = window.__piano.arc(); const c = await a.getKV('piano.snap.0'); return { c, ver: await a.getKV('piano.snap.ver'), next: await a.getKV('piano.snap.next') }; });
ok(s0.c && /first start/.test(s0.c.why) && s0.c.raw['piano.songs.v1'] && JSON.parse(s0.c.raw['piano.songs.v1']).songs.ode.runs === 4, 'a copy of the stored texts is taken at the first start of a version');
ok(s0.next === 1 && typeof s0.ver === 'string', 'slot counter moves on, version remembered');

// 2. a Restore takes a copy first; after 7 copies only the last 5 slots remain
const back = await page.evaluate(() => window.__piano.E.toBackup(window.__piano.data(), null));
for (let i = 0; i < 7; i++) await page.evaluate((t) => window.__piano.merge(t), back);
const s1 = await page.evaluate(async () => { const a = window.__piano.arc(), o = []; for (let i = 0; i < 8; i++) o.push(await a.getKV('piano.snap.' + i)); return { o, next: await a.getKV('piano.snap.next') }; });
ok(s1.o.slice(0, 5).every(Boolean) && s1.o.slice(5).every((x) => !x), 'five slots, never more');
ok(s1.o.some((x) => x && x.why === 'before Restore'), 'the copy before Restore is there');

// 3. stale window: another window stored a song this one does not know; saving here must not wipe it
await page.evaluate(() => {
  const o = JSON.parse(localStorage.getItem('piano.songs.v1'));
  o.songs.jingle = { runs: 9, last: 5, bars: {} };
  localStorage.setItem('piano.songs.v1', JSON.stringify(o));
  window.dispatchEvent(new StorageEvent('storage', { storageArea: localStorage, key: 'piano.songs.v1', oldValue: 'a', newValue: 'b' }));
});
await page.evaluate(() => window.__piano.saveProg());
const st = await page.evaluate(() => { const o = JSON.parse(localStorage.getItem('piano.songs.v1')); return { songs: Object.keys(o.songs), mem: Object.keys(window.__piano.prog().songs) }; });
ok(st.songs.includes('jingle') && st.songs.includes('ode'), 'stale window merged the other copy before saving: ' + st.songs.join());
ok(st.mem.includes('jingle'), 'and holds it in memory');

// 4. unreadable other copy: nothing is saved over it, a message says so
await page.evaluate(() => {
  localStorage.setItem('piano.songs.v1', '{broken');
  window.dispatchEvent(new StorageEvent('storage', { storageArea: localStorage, key: 'piano.songs.v1', oldValue: 'a', newValue: 'b' }));
  window.__piano.saveProg();
});
const raw = await page.evaluate(() => localStorage.getItem('piano.songs.v1'));
const toast = await page.evaluate(() => document.getElementById('toast').textContent);
ok(raw === '{broken', 'an unreadable other copy is left as it is');
ok(/could not be read/.test(toast), 'the message says it: ' + toast);

// 5. a failed save of settings is said
await page.evaluate(() => { localStorage.setItem('piano.songs.v1', JSON.stringify({ v: 2, sch: 3, songs: {}, log: [] })); document.getElementById('toast').hidden = true; document.getElementById('toast').textContent = ''; window.__f = Storage.prototype.setItem; Storage.prototype.setItem = function () { throw new Error('quota'); }; });
const said = await page.evaluate(async () => {
  const b = document.querySelector('[data-act="cfg"]');
  if (!b) return 'NO BUTTON';
  b.click();
  await new Promise((r) => setTimeout(r, 100));
  return document.getElementById('toast').textContent;
});
await page.evaluate(() => { Storage.prototype.setItem = window.__f; });
ok(/not saved/.test(said), 'a failed settings save says so: ' + said);
ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
await browser.close();
process.exit(fails ? 1 : 0);
