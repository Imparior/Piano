// 0.61.1: the Rhythm step of Guided Learning has a visible Skip rhythm button.
// Run: python3 -m http.server 8123 & node e2e/guided.mjs   (SHOTS=dir screenshots, W=width)
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const W = +(process.env.W || 412), H = +(process.env.H || 900);
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const fakeMidi = () => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: () => {} };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  window.__fake = {
    on: (m, v = 80) => input.onmidimessage && input.onmidimessage({ data: [0x90, m, v], timeStamp: performance.now() }),
    off: (m) => input.onmidimessage && input.onmidimessage({ data: [0x80, m, 0], timeStamp: performance.now() }),
  };
};
const browser = await chromium.launch();
const errors = [];
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
await ctx.addInitScript(fakeMidi);
await ctx.addInitScript(() => { if (!localStorage.getItem('piano.data.v1')) localStorage.setItem('piano.data.v1', JSON.stringify({ v: 2, items: {}, rounds: [], log: [], sessions: [], lessons: [] })); });
const page = framed(await ctx.newPage());
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(URL);
await page.waitForTimeout(400);
await page.evaluate(() => window.__piano.go('home'));
await page.click('[data-go=connect]:visible');
await page.click('[data-act=midi-connect]');
await page.waitForTimeout(200);
const sleep = (ms) => page.waitForTimeout(ms);
await page.evaluate(() => window.__piano.guideRhythm(true)); // rhythm work in lessons is off since 0.70.1
await page.evaluate(() => window.__piano.go('songs'));
await sleep(300);
await (await page.$('[data-act=gd][data-x=open][data-v=shchedryk]')).click(); await sleep(300);
await page.click('[data-act=gd][data-x=start]'); await sleep(500);
const mode = () => page.evaluate(() => { const G = window.__piano.gd(); return G && G.steps[G.si] && G.steps[G.si].mode; });
let guard = 0;
while ((await mode()) !== 'rhythm' && guard++ < 12) { await page.evaluate(() => window.__piano.gdAct('harder')); await sleep(300); }
ok((await mode()) === 'rhythm', 'reached the Rhythm step');
ok(await page.$('#nxd [data-x=skiprhythm]') !== null, 'Skip rhythm button on the Rhythm step');
const before = await page.evaluate(() => { const G = window.__piano.gd(); return { si: G.si, tries: G.tries.length }; });
if (shots) await page.screenshot({ path: shots + '/skiprhythm-' + W + '.png' });
await page.click('#nxd [data-x=skiprhythm]'); await sleep(600);
const after = await page.evaluate(() => { const G = window.__piano.gd(); return G && { si: G.si, tries: G.tries.length, mode: G.steps[G.si] && G.steps[G.si].mode, done: G.done.length }; });
ok(after && (after.si === before.si + 1 || after.done > 0 || after.mode !== 'rhythm'), 'skip moves on: ' + JSON.stringify(after));
ok(after && after.tries === before.tries, 'no try counted');
ok(errors.length === 0, 'no errors ' + errors.join('|'));
await browser.close();
process.exit(fails ? 1 : 0);
