// Clarity check (0.6.2) with a fake Web MIDI piano: wrong-key messages and hints of interval tasks, the Circle warm-up chord line.
// Run: python3 -m http.server 8123 & SHOTS=dir node e2e/clarity.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const W = +(process.env.W || 882), H = +(process.env.H || 690), PAL = process.env.PAL || 'graphite';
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
  };
};
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true });
await ctx.addInitScript(fakeMidi);
await ctx.addInitScript((pal) => { if (!localStorage.getItem('piano.settings')) localStorage.setItem('piano.settings', JSON.stringify({ theme: pal, round: 10 })); }, PAL);
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const sleep = (ms) => page.waitForTimeout(ms);
const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}.png` }); };
const on = async (ms, hold = 60) => { await page.evaluate((a) => a.forEach((m) => __fake.on(m)), ms); await sleep(hold); };
const off = async (ms) => { await page.evaluate((a) => a.forEach((m) => __fake.off(m)), ms); await sleep(30); };
const tap = async (ms, hold = 60) => { await on(ms, hold); await off(ms); };
const R = () => page.evaluate(() => { const r = window.__piano.state().round; return { steps: r.task.steps.map((s) => ({ ids: s.ids, exact: s.exact })), si: r.m.stepIndex, fb: r.fb, hint: r.hint }; });

await page.goto(URL);
await sleep(400);
await page.evaluate(() => (location.hash = '#/practice'));
await sleep(150);
await page.click('[data-act=ptab][data-v=intervals]');
await sleep(100);
// find a "Major 2nd down" task by restarting rounds
let t = '';
for (let i = 0; i < 40 && !/Major 2nd down from G/.test(t); i++) {
  await page.click('[data-act=start]'); await sleep(150);
  t = await page.textContent('#tt');
  if (!/Major 2nd down from G/.test(t)) { await page.click('.top [data-act=back], #closeBtn, [data-act=close]').catch(() => {}); await page.evaluate(() => (location.hash = '#/practice')); await sleep(100); }
}
ok(/Major 2nd down from G/.test(t), 'got the task: ' + t);
let r = await R();
// step 1: wrong key far away
await on([53]);
let fb = await page.textContent('#tf');
ok(/^That is F3\. Play G4 /.test(fb) || /Play G4/.test(fb), 'step 1 wrong key names the key to play: ' + fb);
ok(!/keys higher/.test(fb), 'no "N keys higher"');
await shot('1-step1-wrong');
await off([53]);
await page.click('#hintBtn'); await sleep(60);
let nb = await page.$$eval('#kbw .bk.grp, #kbw .bk.need', (a) => a.length);
ok(nb === 0, 'hint 1 paints no black keys');
ok((await page.$$eval('#kbw text', (a) => a.filter((x) => x.textContent).length)) > 10, 'hint 1 puts letters on the white keys');
await shot('2-hint1');
await page.click('#hintBtn'); await sleep(60);
await shot('3-hint2');
await page.click('#hintBtn'); await sleep(60);
ok((await page.$$eval('#kbw .tgt', (a) => a.length)) === 1, 'hint 3 lights exactly the answer key');
await shot('4-hint3');
// step 2: G4 played, then the same note in a wrong octave
await tap([67]); await sleep(80);
await on([53]);
fb = await page.textContent('#tf');
ok(/F is the right note in the wrong octave\. Play F4 \(2 semitones below G4\)/.test(fb) || /wrong octave\. Play F4/.test(fb), 'step 2 wrong octave: ' + fb);
await shot('5-step2-wrong-octave');
await off([53]);
// step 3: both together
await tap([65]); await sleep(120);
r = await R();
ok(r.si === 2, 'now on step 3');
await on([52, 55]);
fb = await page.textContent('#tf');
ok(/Press F4 and G4 together/.test(fb), 'step 3 names both keys: ' + fb);
await shot('6-step3-wrong');
await off([52, 55]);
ok(errors.length === 0, 'no console errors ' + errors.join('|'));
await browser.close();
console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
process.exit(fails ? 1 : 0);
