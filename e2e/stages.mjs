// (thread D, 0.45.0: stages) Learn / Perform song screen (0.40.0, plan "Learn vs Perform" W2-E, mockup approved 2026-12-13 "Да да"):
// the two switches reach the four old modes, the bar map is coloured by status (dot = confirmed, ring = kept), a tap on a
// bar says why and offers one button, a Learn try ends with the short result block (this try, first / last, hardest spot,
// Again), a Perform try with nine separate numbers, the Progress panel folds and opens. Fake Web MIDI piano, a fixture
// history built with recordRun (e2e/lpfix.mjs).
// Run: python3 -m http.server 8123 & node e2e/lpscreen.mjs   (W=412|840|1280, SHOTS=dir, DSF=2)
import { createRequire } from 'module';
import { lpFixture } from './lpfix.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const fakeMidi = () => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: () => {} };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  navigator.permissions.query = async () => ({ state: 'granted' });
  window.__fake = {
    on: (m, v = 80) => input.onmidimessage && input.onmidimessage({ data: [0x90, m, v], timeStamp: performance.now() }),
    off: (m) => input.onmidimessage && input.onmidimessage({ data: [0x80, m, 0], timeStamp: performance.now() }),
    play: (list) => list.forEach((n) => { setTimeout(() => window.__fake.on(n.m), n.at - performance.now()); setTimeout(() => window.__fake.off(n.m), n.at + n.hold - performance.now()); }),
  };
};
const browser = await chromium.launch();
for (const W of process.env.W ? [+process.env.W] : [412, 840, 1280]) {
  const H = W < 600 ? 915 : W < 1000 ? 1000 : 900;
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
  await ctx.addInitScript(fakeMidi);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = async (n, sel) => { if (!shots) return; if (sel) { const el = await page.$(sel); if (el) { await el.scrollIntoViewIfNeeded(); await sleep(150); } } await page.screenshot({ path: `${shots}/${n}-${W}.png` }); };
  const text = (sel) => page.textContent(sel).then((t) => (t || '').replace(/\s+/g, ' ').trim()).catch(() => '');
  const sp = () => page.evaluate(() => { const P = window.__piano.state().sp; return P && { mode: window.__piano.cfg().song.mode, from: P.from, to: P.to, hands: P.hands, n: P.steps.length, steps: P.steps.map((s) => s.ids), stage: P.stagePick || P.stageAuto }; });
  const press = async (ids, hold = 50) => { await page.evaluate((a) => a.forEach((m) => __fake.on(m)), ids); await sleep(hold); await page.evaluate((a) => a.forEach((m) => __fake.off(m)), ids); await sleep(30); };
  const lastRun = () => page.evaluate(() => { const l = window.__piano.prog().log; return l[l.length - 1]; });
  const playAll = async (miss) => { const s = await sp(); for (let i = 0; i < s.n; i++) { if (i === miss) await press([s.steps[i][0] + 1]); await press(s.steps[i]); } await sleep(500); };
  await page.goto(URL + '#/songs'); await sleep(600);
  await page.evaluate(() => { const c = window.__piano.cfg(); c.song.mode = 'notes'; c.song.lview = 'staff'; c.song.pp = true; c.song.tempo.shchedryk = 60; c.lat = { ms: 0 }; });
  await page.evaluate(() => window.__piano.openSong('shchedryk', null, 'R', { from: 20, to: 22 })); await sleep(700);

  // a range with no finished try opens in Explore
  ok((await text('#modeSeg [aria-pressed=true]')) === 'Explore' && (await page.$$('#modeSeg button')).length === 3, W + ': a new range opens in Explore');
  ok(!(await page.$('#showSeg')) && /Explore: find the notes/.test(await text('.mline')), W + ': Explore shows no From memory, says what it is: ' + (await text('.mline')).slice(0, 50));
  ok(!(await page.$('#atry .atb')), W + ': no strip before the first try');
  await shot('s1-explore');
  // a stopped try, then a full pass with one wrong key
  let s = await sp();
  for (let i = 0; i < 4; i++) await press(s.steps[i]);
  await page.click('#runBtn'); await sleep(200);
  ok((await lastRun()).stage === 'explore' && (await lastRun()).ab, W + ': the stopped try is stored as stage explore');
  ok(/1 try, oldest first/.test(await text('#atry')) && (await page.$$('#atry .atb.s')).length === 1, W + ': the stopped try shows in the strip: ' + (await text('#atry .atrh')));
  await playAll(5);
  const r1 = await lastRun();
  ok(r1.stage === 'explore' && !r1.ab, W + ': the full pass is stored as explore');
  ok(!!(await page.$('#atry')) && (await page.$$('#atry .atb')).length === 2 && !!(await page.$('#atry .atb.y')), W + ': strip: 2 tries, one stopped, one with mistakes');
  ok(/Full pass done/.test(await text('#atry .atoffer')) && (await text('#modeSeg [aria-pressed=true]')) === 'Explore', W + ': one line offers Practice, nothing switches by itself: ' + (await text('#atry .atoffer')));
  await page.click('#atry .atb:last-child'); await sleep(200);
  ok(/Try 2 \(Explore, not counted for the level\): full pass, \d+ mistakes?/.test(await text('#atry .atsel')), W + ': a tap on a try says what happened: ' + (await text('#atry .atsel')));
  await shot('s2-after-try', '#atry');
  // explore tries are history only
  const lv = await page.evaluate(() => { const E = window.__piano.E, P = window.__piano.state().sp, c = E.readSong(window.__piano.prog().log, P.song, { id: P.song.id }); return c.map((a) => [a.stage, a.lvl]); });
  ok(lv.length === 2 && lv.every((x) => x[0] === 'explore' && !x[1]), W + ': engine reads both as explore, no level: ' + JSON.stringify(lv));
  // Practice on his word
  await page.click('#atry .atoffer .btn'); await sleep(300);
  ok((await text('#modeSeg [aria-pressed=true]')) === 'Practice' && !!(await page.$('#showSeg')) && (await sp()).mode === 'notes', W + ': Practice button: Practice + Notes');
  ok((await page.$$('#atry .atb')).length === 2 && !(await page.$('#atry .atoffer')), W + ': the strip stays, the offer is gone');
  await playAll(-1);
  const r2 = await lastRun();
  ok(r2.stage === 'practice', W + ': next full pass is stage practice');
  ok((await page.$$('#atry .atb.g')).length === 1 && (await page.$$('#atry .atb')).length === 3, W + ': strip: 3 tries, one clean');
  // nothing while a run is live
  s = await sp();
  await press(s.steps[0]); await sleep(150);
  ok(!(await text('#satw')), W + ': nothing in the attempts block while a run is live');
  await page.click('#runBtn'); await sleep(200);
  ok(!!(await page.$('#atry')), W + ': back after a restart');
  // a pick sticks for the visit
  await page.click('#axExplore'); await sleep(300);
  ok((await text('#modeSeg [aria-pressed=true]')) === 'Explore', W + ': his own Explore pick holds');
  await page.evaluate(() => window.__piano.setRange(20, 22)); await sleep(300);
  ok((await text('#modeSeg [aria-pressed=true]')) === 'Explore', W + ': and holds through a range change in the visit');
  // recall forces practice
  await page.click('#axLearn'); await sleep(200);
  await page.click('#shMemory'); await sleep(300);
  ok((await text('#modeSeg [aria-pressed=true]')) === 'Practice' && (await sp()).mode === 'recall', W + ': From memory is Practice');
  // Perform stage
  await page.click('#axPerform'); await sleep(300);
  ok((await text('#modeSeg [aria-pressed=true]')) === 'Perform' && (await sp()).mode === 'perf', W + ': Perform keeps From memory (perf)');
  // progress panel with the new numbers
  await page.click('#axLearn'); await sleep(300); await page.click('#shNotes'); await sleep(300);
  if (!(await page.$('#ppan .ppb'))) await page.click('#ppan .pph');
  await sleep(300);
  const pp = await text('#ppan');
  ok(/This fragment, in numbers/.test(pp) && /First tries/.test(pp) && /Deepest/.test(pp) && /Finished/.test(pp) && /Without letters/.test(pp), W + ': panel has the new numbers: ' + (pp.match(/This fragment.{0,260}/) || [''])[0]);
  ok(/Not enough tries yet \(\d+ of \d+\)/.test(pp), W + ': a number under its gate says how many tries are missing');
  await shot('s3-panel', '#ppan');
  ok(errors.length === 0, W + ': no page errors ' + errors.join(' | '));
  await ctx.close();
}
await browser.close();
console.log(fails ? fails + ' FAIL' : 'ALL PASS');
process.exit(fails ? 1 : 0);
