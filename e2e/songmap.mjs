// Song screen space (0.36.0, Viktor 2026-12-13 "дох места занимает", "флажок сделай скрыть пианино виртуальное"):
// the bar map is folded to one line by default (where you are + learned counts + a thin one-row map), a tap opens the
// full strip, both remembered; the screen piano has Hide / Show (remembered) when a piano is connected, and stays
// without one (the screen keys are then the only way to play).
// Run: python3 -m http.server 8123 & node e2e/songmap.mjs   (W=412|840|1280, SHOTS=dir, URL)
import { createRequire } from 'module';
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
  const page = await ctx.newPage();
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
  if (fails === 0 && !(await page.$('#stripw'))) { ok(false, 'song screen with the map did not open'); break; }
  ok(!!(await page.$('#stripw .mapfold')) && !(await page.$('#stripw .mgrid')), W + ': map folded by default');
  const f = await box('#stripw');
  ok(f.h <= 64, W + ': folded map is one line + thin map: ' + f.h + ' px');
  const t = await page.textContent('#stripw');
  ok(/Bars 17–20 of 69/.test(t) && /\d+ (notes learned|learning|connected|needs? attention)|not started/.test(t), W + ': folded map says where and how much: ' + t.replace(/\s+/g, ' ').trim());
  ok((await box('#stripw .smap')).w >= f.w - 40, W + ': thin map spans the block');
  ok((await page.$$('#stripw .smap i')).length === 69 && (await page.$$('#stripw .smap i.in')).length === 4, W + ': thin map has 69 bars, 4 marked as open');
  await shot('m1-folded');
  await page.click('#stripw .mapfold'); await sleep(200);
  ok((await page.$$('#stripw .mgrid button.mc')).length === 69, W + ': tap opens the bar map with a tappable cell per bar (0.40.0)');
  await shot('m2-open');
  await open();
  ok(!!(await page.$('#stripw .mgrid')), W + ': open map remembered');
  await page.click('#stripw [data-x=map]'); await sleep(200);
  ok(!!(await page.$('#stripw .mapfold')), W + ': Hide map folds it again');
  // screen piano
  ok(!(await page.$eval('#kbblk', (e) => e.hidden)) && (await page.$eval('#kbShow', (e) => e.hidden)), W + ': screen piano shown by default, no Show button');
  ok(!(await page.$eval('#kbTop', (e) => e.hidden)), W + ': Hide button with a piano connected');
  await page.click('#kbTop [data-x=kb]'); await sleep(200);
  ok((await page.$eval('#kbblk', (e) => e.hidden)) && !(await page.$eval('#kbShow', (e) => e.hidden)), W + ': Hide hides the screen piano, Show button left');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('m3-nokb');
  await open();
  ok(await page.$eval('#kbblk', (e) => e.hidden), W + ': hidden piano remembered');
  for (const m of ['recall', 'rhythm', 'perf']) {
    await page.evaluate((m) => { window.__piano.cfg().song.mode = m; window.__piano.openSong('shchedryk', null, 'B', { from: 16, to: 20 }); }, m); await sleep(400);
    ok(await page.$eval('#kbblk', (e) => e.hidden), W + ': hidden in ' + m + ' too');
  }
  await page.evaluate(() => { window.__piano.cfg().song.mode = 'notes'; window.__piano.openSong('shchedryk', null, 'B', { from: 16, to: 20 }); }); await sleep(400);
  await page.click('#kbShow'); await sleep(300);
  ok(!(await page.$eval('#kbblk', (e) => e.hidden)) && (await page.$$('#kbw svg')).length === 1 && (await box('#kbw')).h > 60, W + ': Show brings the keyboard back, drawn: ' + (await box('#kbw')).h + ' px');
  await page.click('#kbTop [data-x=kb]'); await sleep(200);
  // no piano: the screen keys stay
  await page.evaluate(() => localStorage.setItem('nomidi', '1'));
  await open();
  ok(!(await page.$eval('#kbblk', (e) => e.hidden)) && (await page.$eval('#kbTop', (e) => e.hidden)) && (await page.$eval('#kbShow', (e) => e.hidden)), W + ': without a piano the screen keys stay, no Hide');
  await page.evaluate(() => { localStorage.removeItem('nomidi'); const k = 'piano.settings', s = JSON.parse(localStorage.getItem(k)); s.song.kbOff = false; localStorage.setItem(k, JSON.stringify(s)); });
  ok(!errors.length, W + ': no page errors ' + errors.join(' | '));
  await ctx.close();
}
await browser.close();
console.log(fails ? fails + ' FAIL' : 'ALL PASS');
process.exit(fails ? 1 : 0);
