// Learn shows note names (0.22.2): a session block or warm-up that opened the song with names off (hide) must not
// keep them off when the player taps Learn. Run: python3 -m http.server 8123 & node e2e/learnnames.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 832, height: 655 }, hasTouch: true, colorScheme: 'dark' });
await ctx.addInitScript(() => { const k = 'piano.settings', s = JSON.parse(localStorage.getItem(k) || '{}'); if (!s.song || !s.song.sv) { s.song = Object.assign(s.song || {}, { lview: 'tl', cview: 'blank', view: 'tl', sv: 1 }); localStorage.setItem(k, JSON.stringify(s)); } }); // 0.26.0: this test checks the timeline's Names (staff: e2e/staff.mjs)
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const sleep = (ms) => page.waitForTimeout(ms);
const names = () => page.$$eval('#tl .nn', (a) => a.length).catch(() => 0);
await page.goto(URL + '#/songs');
await sleep(400);
// like the session Play block: Performance, both hands, no hints
await page.evaluate(() => window.__piano.openSong('shchedryk', null, 'B', { from: 12, to: 16, mode: 'perf', hide: true, metro: false }));
await sleep(300);
await page.evaluate((m) => window.__piano.songMode(m), 'notes');
await sleep(300);
const n = await names();
ok(n > 0, 'Learn after a no-hints block shows note names on the timeline: ' + n);
ok(await page.$eval('[data-act=song-hide]', (e) => e.getAttribute('aria-checked') === 'true').catch(() => false), 'Names switch is on');
// the switch still turns them off, and Rhythm -> Learn brings them back
await page.click('[data-act=song-hide]');
await sleep(200);
ok((await names()) === 0, 'Names switch off hides them');
await page.evaluate((m) => window.__piano.songMode(m), 'rhythm');
await sleep(200);
await page.evaluate((m) => window.__piano.songMode(m), 'notes');
await sleep(300);
ok((await names()) > 0, 'tapping Learn again shows them');
ok(!errors.length, 'no page errors: ' + errors.join(' | '));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
