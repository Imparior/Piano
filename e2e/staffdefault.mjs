// 0.49.1: Learn opens on the staff for a player whose saved setting was the old Timeline (migrated once); his own toggle sticks after.
// Run: python3 -m http.server 8123 & node e2e/staffdefault.mjs
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 } });
const page = framed(await ctx.newPage());
await page.goto(URL);
await page.evaluate(() => localStorage.setItem('piano.settings', JSON.stringify({ song: { lview: 'tl', cview: 'blank', sv: 1 } })));
await page.reload(); await page.waitForTimeout(500);
await page.goto(URL + '#/songs'); await page.waitForTimeout(300);
let c = await page.evaluate(() => window.__piano.cfg().song);
ok(c.lview === 'staff' && c.cview === 'blank', 'old stored Learn Timeline becomes Staff, Recall Blank stays: ' + c.lview + '/' + c.cview);
await page.evaluate(() => { window.__piano.cfg().song.mode = 'notes'; window.__piano.openSong('shchedryk', null, 'R', { from: 0, to: 4 }); });
await page.waitForTimeout(400);
ok(await page.$$eval('#tl svg.staff.song', (a) => a.length) >= 1, 'Learn screen shows the staff');
await page.click('#viewSeg [data-v=tl]'); await page.waitForTimeout(300);
await page.reload(); await page.waitForTimeout(500);
c = await page.evaluate(() => window.__piano.cfg().song);
ok(c.lview === 'tl', 'his own Timeline pick sticks after reload: ' + c.lview);
await browser.close();
process.exit(fails ? 1 : 0);
