// Personal fingering (0.37.0, W1-C of the Learn / Perform plan): tap a finger number or a note on the staff in Learn,
// pick 1-5 per key (a chord: each key), Original, back to the original for a bar or the whole piece. Your finger is
// tinted, used on the timeline and the screen piano too, kept after a reload, never written into the songs, and it
// changes no progress. Fingers switch off = no picker.
// Run: python3 -m http.server 8123 & node e2e/fingers.mjs   (W=412|840|1280, SHOTS=dir, URL)
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const browser = await chromium.launch();
for (const W of process.env.W ? [+process.env.W] : [412, 840, 1280]) {
  const H = W < 600 ? 915 : W < 1000 ? 1000 : 900;
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true, colorScheme: 'dark' });
  const page = framed(await ctx.newPage());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const open = async (view = 'staff') => {
    await page.goto(URL + '#/songs'); await page.reload(); await sleep(700);
    await page.evaluate((v) => { const c = window.__piano.cfg(); c.song.mode = 'notes'; c.song.lview = v; c.song.fingers = true; window.__piano.openSong('shchedryk', null, 'B', { from: 16, to: 20 }); }, view);
    await sleep(600);
  };
  const shot = async (n) => { if (shots) { const el = await page.$('.tlw'); await (el || page).screenshot({ path: `${shots}/${n}-${W}.png` }); } };
  await page.goto(URL); await page.evaluate(() => localStorage.clear());
  await open();
  const runs0 = await page.evaluate(() => (window.__piano.prog().log || []).length);
  const taps = await page.$$('#tl .ftap');
  ok(taps.length > 10, W + ': staff has finger tap targets (' + taps.length + ')');
  await shot('f1-staff');
  // first right-hand column of bar 17
  const tap = await page.$('#tl .ftap[data-v^="0:R:"]');
  const tb = await tap.boundingBox();
  ok(tb.width >= 14 && tb.height >= 30, W + ': tap target ' + Math.round(tb.width) + 'x' + Math.round(tb.height) + ' px');
  await tap.click();
  await sleep(200);
  ok(!!(await page.$('#fpan .fpan')), W + ': picker opens');
  const title = await page.$eval('#fpan .fph b', (e) => e.textContent);
  ok(/bar 17/.test(title), W + ': picker title "' + title + '"');
  const orig = await page.$eval('#fpan .fpo', (e) => e.textContent);
  const origF = +orig.replace(/\D/g, '');
  const pick = origF === 1 ? 2 : 1;
  await shot('f2-picker');
  const rowsN = (await page.$$('#fpan .fprow')).length;
  await page.click(`#fpan .fpb[data-v="0:${pick}"]`);
  await sleep(200);
  ok(rowsN > 1 ? !!(await page.$('#fpan .fpan')) : !(await page.$('#fpan .fpan')), W + ': picker ' + (rowsN > 1 ? 'stays open (chord)' : 'closes after a pick for one note'));
  if (rowsN > 1) await page.click('#fpan [data-x="fpx"]');
  const mine = await page.$$eval('#tl .fgr tspan.mine', (a) => a.map((e) => e.textContent));
  ok(mine.length === 1 && +mine[0] === pick, W + ': staff shows your finger tinted (' + mine.join(',') + ')');
  ok(await page.evaluate(() => !(localStorage.getItem('piano.songs.lib') || '').includes('pf')) && await page.evaluate(() => !!JSON.parse(localStorage.getItem('piano.fingers.v1')).s), W + ': stored in piano.fingers.v1 only');
  // the screen piano shows it at the first step
  await page.evaluate(() => window.__piano.eyeHold()); // the screen piano shows the next key only while the eye is held (0.44.0)
  await sleep(80);
  const kbF = await page.evaluate(() => [...document.querySelectorAll('#kbw text, #kbw .fn, #kbw [class*="fing"]')].map((e) => e.textContent).join(','));
  await page.evaluate(() => window.__piano.eyeRelease());
  ok(kbF.includes(String(pick)), W + ': screen piano finger (' + kbF + ')');
  await shot('f3-mine');
  // a chord column: one row per key
  // reload keeps it; timeline shows it
  await open('tl');
  const tlMine = await page.$$eval('#tl .fg.mine', (a) => a.length);
  ok(tlMine >= 1, W + ': timeline shows your finger tinted (' + tlMine + ')');
  await open();
  ok((await page.$$('#tl .fgr tspan.mine')).length === 1, W + ': kept after reload');
  // chord: find a column with two or more keys in either hand
  const cv = await page.evaluate(() => { for (const r of document.querySelectorAll('#tl .ftap')) { r.dispatchEvent(new MouseEvent('click', { bubbles: true })); const n = document.querySelectorAll('#fpan .fprow').length; if (n > 1) return n; document.querySelector('#fpan [data-x="fpx"]') && document.querySelector('#fpan [data-x="fpx"]').click(); } return 0; });
  ok(cv > 1, W + ': a chord column gives one row per key (' + cv + ')');
  if (cv > 1) {
    await page.click('#fpan .fprow:nth-child(3) .fpb[data-v="1:3"]').catch(() => {});
    await sleep(150);
    ok(!!(await page.$('#fpan .fpan')), W + ': chord picker stays open for its other keys');
    await shot('f4-chord');
    await page.click('#fpan [data-x="fpx"]');
  }
  // reset the piece
  await (await page.$('#tl .ftap[data-v^="0:R:"]')).click(); await sleep(150);
  const all = await page.$eval('#fpan [data-x="fpall"]', (e) => e.textContent);
  ok(/Whole piece \(\d+\)/.test(all), W + ': whole piece reset shows the count (' + all + ')');
  await page.click('#fpan [data-x="fpall"]'); await sleep(150);
  ok((await page.$$('#tl .fgr tspan.mine')).length === 0, W + ': whole piece back to the original');
  // fingers off: no picker
  await page.evaluate(() => { window.__piano.cfg().song.fingers = false; window.__piano.paintSong(); });
  await sleep(150);
  ok((await page.$$('#tl .ftap')).length === 0 && !(await page.$('#fpan .fpan')), W + ': Fingers off = no targets, no picker');
  const runs1 = await page.evaluate(() => (window.__piano.prog().log || []).length);
  ok(runs0 === runs1, W + ': no run logged or reset by editing (' + runs0 + ' -> ' + runs1 + ')');
  ok(!errors.length, W + ': no page errors ' + errors.join(' | '));
  await ctx.close();
}
await browser.close();
console.log(fails ? fails + ' FAILED' : 'all passed');
process.exit(fails ? 1 : 0);
