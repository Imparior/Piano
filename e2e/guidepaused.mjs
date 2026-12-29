// A Start Learning sitting while a Today lesson is paused (Viktor 2026-12-29: "I have already played it clean 15 times"):
// every run was logged as off the lesson's block, so no step ever passed.
// Run: python3 -m http.server 8123 & node e2e/guidepaused.mjs
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 882, height: 800 }, hasTouch: true, serviceWorkers: 'block' });
await ctx.addInitScript(() => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  navigator.requestMIDIAccess = async () => ({ inputs: new Map([['in1', input]]), outputs: new Map(), onstatechange: null });
  const ev = (a, m, v) => input.onmidimessage && input.onmidimessage({ data: [a, m, v], timeStamp: performance.now() });
  window.__fake = { on: (m) => ev(0x90, m, 80), off: (m) => ev(0x80, m, 0) };
});
const page = framed(await ctx.newPage()), errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const sleep = (ms) => page.waitForTimeout(ms);
await page.goto(process.env.URL || 'http://localhost:8123/'); await sleep(400);
await page.click('[data-go=connect]:visible'); await page.click('[data-act=midi-connect]'); await sleep(200);
// a Today lesson, paused on its first step with the button he has
await page.evaluate(() => window.__piano.sesStart());
await sleep(800);
await page.click('[data-act=les][data-v=leave]:visible');
await sleep(400);
ok(await page.evaluate(() => { const s = window.__piano.state(); return s.ses.on && s.screen === 'home'; }), 'the Today lesson is paused');
await page.evaluate(async () => { const { gdStart } = await import('./js/app/guided.js'); window.__piano.gd; gdStart('shchedryk', { minutes: 15, type: 'normal' }); });
await sleep(900);
const step = () => page.evaluate(() => { const G = window.__piano.gd(), s = G.steps[G.si] || {}; return { n: G.n, si: G.si, mode: s.mode, title: s.title, win: s.win || null, tries: G.tries.length, done: G.done.length, pend: G.pend, off: window.__piano.state().sp.off, fb: window.__piano.state().sp.fb }; });
const skipTalk = async () => { for (let i = 0; i < 40; i++) { const s = await step(); if (!['listen', 'understand'].includes(s.mode) && !s.pend) return; if (s.mode === 'understand') await page.evaluate(async () => (await import('./js/app/guided.js')).gdAct('got')); await sleep(800); } };

const play = async (pauseAt = -1) => { // pauseAt = the step he stops before, 2.6 s: over a dotted half at 84 bpm (2.14 s), a shorter gap there is no stop
  await sleep(1000);
  const run0 = await page.evaluate(() => window.__piano.state().sp.rn);
  for (let k = 0; k < 60; k++) {
    const ids = await page.evaluate(() => { const P = window.__piano.state().sp; return P.steps[P.idx] ? P.steps[P.idx].ids : []; });
    if (await page.evaluate((n) => window.__piano.state().sp.rn > n, run0)) break; // the run is over
    if (k === pauseAt) await sleep(2600);
    await page.evaluate((a) => a.forEach((m) => __fake.on(m)), ids); await sleep(40);
    await page.evaluate((a) => a.forEach((m) => __fake.off(m)), ids); await sleep(130);
  }
  await sleep(700);
};
await skipTalk();
const before = await step();
await play();
const after = await step();
ok(before.mode === 'notes', 'a step to play: ' + JSON.stringify(before));
ok(after.tries === 1 || after.si !== before.si || after.done > before.done, 'one clean run is counted and the step moves on: ' + JSON.stringify(after));
ok(!errors.length, 'no page errors ' + errors.join(' | '));
await browser.close();
process.exit(fails ? 1 : 0);
