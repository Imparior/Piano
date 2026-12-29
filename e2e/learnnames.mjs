// Note letters on the song screen (0.44.0): hidden after any block or mode switch, shown only by the eye. (0.22.2 had Learn
// bring the names back after a no-hints block; that switch is gone.) Run: python3 -m http.server 8123 & node e2e/learnnames.mjs
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 832, height: 655 }, hasTouch: true, colorScheme: 'dark' });
await ctx.addInitScript(() => { const k = 'piano.settings', s = JSON.parse(localStorage.getItem(k) || '{}'); if (!s.song || !s.song.sv) { s.song = Object.assign(s.song || {}, { lview: 'tl', cview: 'blank', view: 'tl', sv: 1 }); localStorage.setItem(k, JSON.stringify(s)); } }); // 0.26.0: this test checks the timeline's Names (staff: e2e/staff.mjs)
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const sleep = (ms) => page.waitForTimeout(ms);
// letters: drawn hidden; shown by the eye only (0.44.0). Before 0.44.0 this file checked that Learn brought the names back.
const shown = () => page.$$eval('#tl .nn.eyl', (a) => a.filter((e) => getComputedStyle(e).visibility === 'visible').length).catch(() => -1);
const drawn = () => page.$$eval('#tl .nn.eyl', (a) => a.length).catch(() => 0);
await page.goto(URL + '#/songs');
await sleep(400);
// like the session Play block: Performance, both hands, no hints
await page.evaluate(() => window.__piano.openSong('shchedryk', null, 'B', { from: 12, to: 16, mode: 'perf', hide: true, metro: false }));
await sleep(300);
await page.evaluate((m) => window.__piano.songMode(m), 'notes');
await sleep(300);
ok((await drawn()) > 0 && (await shown()) === 0, 'Learn after a no-hints block: letters hidden, ready for the eye: ' + (await drawn()));
ok(!(await page.$('[data-act=song-hide]')) && !!(await page.$('#letBtn')), 'no Names switch, the Letters button is there');
await page.evaluate(() => window.__piano.eyeHold());
await sleep(100);
ok((await shown()) > 0, 'the eye shows them');
await page.evaluate(() => window.__piano.eyeRelease());
await sleep(100);
ok((await shown()) === 0, 'and let go hides them');
await page.evaluate((m) => window.__piano.songMode(m), 'rhythm');
await sleep(200);
await page.evaluate((m) => window.__piano.songMode(m), 'notes');
await sleep(300);
ok((await shown()) === 0 && (await drawn()) > 0, 'Rhythm -> Learn: still hidden');
ok(!errors.length, 'no page errors: ' + errors.join(' | '));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
