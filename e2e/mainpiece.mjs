// Main piece (0.55.0, thread G): chosen in Songs and on Today (cfg.mainSong), lessons follow it, a Songs only piece can be
// chosen, tapping it again goes back to the piece played last; the lesson with a main piece is lean.
// Run: python3 -m http.server 8123 & node e2e/mainpiece.mjs   (SHOTS=dir saves screenshots; W, H set the size)
import { songMore } from './ui.mjs';
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const W = +(process.env.W || 832), H = +(process.env.H || 900);
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true });
await ctx.addInitScript(() => { navigator.requestMIDIAccess = undefined; });
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const sleep = (ms) => page.waitForTimeout(ms);
const text = (sel) => page.evaluate((s) => (document.querySelector(s) || { innerText: '' }).innerText, sel);
const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${W}.png` }); };
const cfgMain = () => page.evaluate(() => window.__piano.cfg().mainSong);

await page.goto(URL);
await sleep(600);
// default: no main piece, the card says "Your piece" or nothing yet
ok((await cfgMain()) === '' || (await cfgMain()) === undefined, 'default: no main piece');
// Songs: every piece has a "Main song" switch in its ⋯
await page.evaluate(() => (location.hash = '#/songs'));
await sleep(400);
const ids = await page.$$eval('[data-x=pick]', (a) => a.map((x) => x.dataset.v));
const closeSheet = () => page.click('#sheet [aria-label=Close]');
const mainOn = async (id) => { await songMore(page, id); const v = await page.getAttribute('#sheet .mainbtn', 'aria-checked'); await closeSheet(); return v; };
const mainCount = async () => { let n = 0; for (const id of ids) if ((await mainOn(id)) === 'true') n++; return n; };
const toggleMain = async (id) => { await songMore(page, id); await page.click('#sheet .mainbtn'); await sleep(300); if (await page.$('#sheet [aria-label=Close]')) await closeSheet(); };
const sws = [];
for (const id of ids) { await songMore(page, id); sws.push(await page.getAttribute('#sheet .mainbtn', 'aria-label')); await closeSheet(); }
ok(ids.length >= 2 && sws.every((t) => t === 'Main song'), 'Songs: every piece has a "Main song" switch: ' + sws.join(' | '));
await shot('m01-songs');
// Shchedryk becomes the main piece
await toggleMain('shchedryk');
ok((await cfgMain()) === 'shchedryk', 'the switch stores cfg.mainSong');
ok((await mainCount()) === 1, 'exactly one piece is the main piece');
await shot('m02-songs-main');
await page.evaluate(() => (location.hash = '#/home'));
await sleep(500);
const songPane = () => page.$eval('.pn:nth-child(2)', (e) => e.innerText); // Your song: Main song, Change, the bars
const card = await songPane();
ok(/Shchedryk/.test(card) && /★ Main song/.test(card), 'Today: the piece card says Main piece: ' + card.replace(/\s+/g, ' ').slice(0, 80));
await shot('m03-today-main');
// Nuvole Bianche is "Songs only": it can be chosen, and Today follows it
await page.evaluate(() => (location.hash = '#/songs'));
await sleep(300);
await toggleMain('nuvole-bianche');
ok((await cfgMain()) === 'nuvole-bianche', 'a Songs only piece can be the main piece');
await page.evaluate(() => (location.hash = '#/home'));
await sleep(600);
const card2 = await songPane();
ok(/Nuvole/.test(card2) && /★ Main song/.test(card2), 'Today follows it: ' + card2.replace(/\s+/g, ' ').slice(0, 80));
await shot('m04-today-nuvole');
let rows = await page.$$eval('#planRows .prow2', (a) => a.map((x) => x.innerText.replace(/\s+/g, ' ')));
ok(rows.length >= 1 && rows.length <= 4, 'a lean lesson: at most 4 sections: ' + rows.length);
// tap again on Today's card: back to the piece played last
await page.click('.sech .mainbtn');
await sleep(400);
ok((await cfgMain()) === '', 'tapping the main piece again clears it');
ok(!/Nuvole/.test(await text('#pieceCard')), 'Today no longer follows Nuvole');
// a start of the lean lesson works
await page.click('.sech .mainbtn');
await sleep(300);
const tag = await page.$('[data-act=ses-start]');
ok(!!tag, 'Start is there');
// "?" on the song screen (one entry per mode) and in the rhythm course, between runs only
await page.evaluate(() => window.__piano.openSong('shchedryk', null, 'R', {}));
await sleep(600);
ok(!!(await page.$('.top [data-act=why]')), 'song screen: a ? button in the top bar');
await page.click('.top [data-act=why]');
await sleep(300);
ok(/Learn|Учить/.test(await text('#sheet')) && /notes|ноты/i.test(await text('#sheet')), 'the ? sheet explains the mode on screen: ' + (await text('#sheet')).replace(/\s+/g, ' ').slice(0, 90));
await shot('m05-song-why');
await page.evaluate(() => document.querySelector('#sheet [data-act=why-close]').click());
await sleep(300);
ok(!(await page.$('#sheet .sheet')), 'the sheet closes');
await page.evaluate(() => (location.hash = '#/home'));
ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
await browser.close();
console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
process.exit(fails ? 1 : 0);
