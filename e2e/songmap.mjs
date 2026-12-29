// Song screen space (0.36.0, Viktor 2026-12-13 "дох места занимает", "флажок сделай скрыть пианино виртуальное"):
// the bar map is folded to one line by default (where you are + learned counts + a thin one-row map), a tap opens the
// full strip, both remembered; the screen piano has Hide / Show (remembered) when a piano is connected, and stays
// without one (the screen keys are then the only way to play).
// Run: python3 -m http.server 8123 & node e2e/songmap.mjs   (W=412|840|1280, SHOTS=dir, URL)
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const fakeMidi = () => {
  if (localStorage.getItem('nomidi')) return;
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: () => {} };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  navigator.permissions.query = async () => ({ state: 'granted' });
};
const browser = await chromium.launch();
for (const W of process.env.W ? [+process.env.W] : [412, 840, 1280]) {
  const H = W < 600 ? 915 : W < 1000 ? 1000 : 900;
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true, colorScheme: 'dark' });
  await ctx.addInitScript(fakeMidi);
  const page = framed(await ctx.newPage());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const open = async () => {
    await page.goto(URL + '#/songs'); await page.reload(); await sleep(700);
    await page.evaluate(() => { const c = window.__piano.cfg(); c.song.mode = 'notes'; c.song.lview = 'staff'; window.__piano.openSong('shchedryk', null, 'B', { from: 16, to: 20 }); });
    await sleep(600);
  };
  const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${W}.png` }); };
  const box = (sel) => page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { h: Math.round(r.height), top: Math.round(r.top), w: Math.round(r.width) }; });
  await open();
  // 0.103.0: the map stands in the plate of the bars; the second row only names them
  if (!(await page.$('#stripw'))) { ok(false, 'song screen with the map did not open'); break; }
  ok(/^Bars 17–20$/.test((await page.textContent('#phBtn')).trim()), W + ': the second row names the bars: ' + (await page.textContent('#phBtn')).trim());
  ok((await page.$eval('#frange', (e) => getComputedStyle(e).visibility)) === 'hidden', W + ': the plate is shut by default');
  await shot('m1-shut');
  await page.click('#phBtn'); await sleep(350);
  const f = await box('#frange');
  ok(f.w <= 400 && f.w <= W && f.top === 0, W + ': the plate fits: ' + JSON.stringify(f));
  const t = await page.textContent('#stripw');
  ok(/Bars 17–20 of 69/.test(t) && /\d+ (notes learned|learning|connected|needs? attention)|not started/.test(t), W + ': the map says where and how much: ' + t.replace(/\s+/g, ' ').trim().slice(0, 120));
  ok((await page.$$('#stripw .mgrid button.mc')).length === 69 && (await page.$$('#stripw .mgrid .mc.in')).length === 4, W + ': a tappable cell per bar, 4 marked as open (0.40.0)');
  ok((await page.$$('#frange .phl .ribs i:not(.no)')).length === 69, W + ': the phrases carry a mark per bar');
  await shot('m2-open');
  await page.click('#frange .fshead .ib'); await sleep(350);
  ok((await page.$eval('#frange', (e) => getComputedStyle(e).visibility)) === 'hidden', W + ': × shuts it');
  const kb = () => page.$eval('#fsetup [data-x=kb]', (e) => e.getAttribute('aria-checked'));
  // screen piano
  ok(!(await page.$eval('#kbblk', (e) => e.hidden)) && (await kb()) === 'true', W + ': screen piano shown by default, its switch is on');
  await page.click('#fsetup [data-x=kb]'); await sleep(200);
  ok((await page.$eval('#kbblk', (e) => e.hidden)) && (await kb()) === 'false', W + ': the switch hides the screen piano');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('m3-nokb');
  await open();
  ok(await page.$eval('#kbblk', (e) => e.hidden), W + ': hidden piano remembered');
  for (const m of ['recall', 'rhythm', 'perf']) {
    await page.evaluate((m) => { window.__piano.cfg().song.mode = m; window.__piano.openSong('shchedryk', null, 'B', { from: 16, to: 20 }); }, m); await sleep(400);
    ok(await page.$eval('#kbblk', (e) => e.hidden), W + ': hidden in ' + m + ' too');
  }
  await page.evaluate(() => { window.__piano.cfg().song.mode = 'notes'; window.__piano.openSong('shchedryk', null, 'B', { from: 16, to: 20 }); }); await sleep(400);
  await page.click('#fsetup [data-x=kb]'); await sleep(300);
  ok(!(await page.$eval('#kbblk', (e) => e.hidden)) && (await page.$$('#kbw svg')).length === 1 && (await box('#kbw')).h > 60, W + ': Show brings the keyboard back, drawn: ' + (await box('#kbw')).h + ' px');
  await page.click('#fsetup [data-x=kb]'); await sleep(200);
  // no piano: the screen keys stay
  await page.evaluate(() => localStorage.setItem('nomidi', '1'));
  await open();
  ok(!(await page.$eval('#kbblk', (e) => e.hidden)) && (await page.$eval('#kbblk', (e) => e.getBoundingClientRect().height)) > 40, W + ': without a piano the screen keys stay');
  await page.evaluate(() => { localStorage.removeItem('nomidi'); const k = 'piano.settings', s = JSON.parse(localStorage.getItem(k)); s.song.kbOff = false; localStorage.setItem(k, JSON.stringify(s)); });
  ok(!errors.length, W + ': no page errors ' + errors.join(' | '));
  await ctx.close();
}
await browser.close();
console.log(fails ? fails + ' FAIL' : 'ALL PASS');
process.exit(fails ? 1 : 0);
