// 0.29.2: a right answer in the blind drills moves on at once (OK_NEXT, 150 ms), not at the end of the beat.
// Viktor 2026-12-12: "я нажал правильно, и все равно жду загрузки". By feel, Moves, Groups of four, Chords by feel, Shifts.
// Run: python3 -m http.server 8123 & node e2e/feelnext.mjs
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const browser = await chromium.launch();
const H5 = (ids) => Object.fromEntries(ids.map((i) => [i, { now: 5, res: [] }]));
const DATA = { v: 2, items: {}, rounds: [], log: [], sessions: [], lessons: [], feel: { White: { open: 1, steps: { 0: { bpm: 30, n: 1, hist: [] } } } }, harmony: { ch: H5(['C', 'F', 'G', 'Am']), pairs: {}, chains: {}, dirs: {}, build: { now: 1, res: [] } } };

const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, serviceWorkers: 'block' });
await ctx.addInitScript((d) => {
  Object.defineProperty(navigator, 'requestMIDIAccess', { value: undefined, configurable: true });
  if (!localStorage.getItem('piano.data.v1')) localStorage.setItem('piano.data.v1', JSON.stringify(d));
}, DATA);
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.clock.install();
await page.goto(URL + '#/practice');
await page.clock.runFor(500);

// key: state key in S; start: handle call; want: the keys of the current item
const DR = [
  { name: 'By feel', key: 'feel', start: 'feelStart(0, true)', beat: (D) => 60000 / D.bpm },
  { name: 'Moves', key: 'mv', start: 'mvStart(0, true)', beat: (D) => 60000 / D.bpm },
  { name: 'Groups of four', key: 'mv', start: 'mvStart(4, true)', beat: (D) => 60000 / D.bpm, group: true },
  { name: 'Chords by feel', key: 'cf', start: 'cfStart(0, true)', beat: (D) => window.__piano.E.chordMs(D.bpm) },
  { name: 'Shifts', key: 'sh', start: 'shStart(0, true)', beat: (D) => window.__piano.E.moveMs(D.bpm) },
];
for (const d of DR) {
  await page.evaluate((s) => new Function('P', 'return P.' + s)(window.__piano), d.start);
  let st;
  for (let t = 0; t < 60; t++) { await page.clock.runFor(100); st = await page.evaluate((k) => window.__piano.state()[k].st, d.key); if (st === 'wait') break; }
  ok(st === 'wait', `${d.name}: first item waits for a key`);
  for (let n = 0; n < 3; n++) {
    const info = await page.evaluate(([k, beat, group]) => {
      const P = window.__piano, D = P.state()[k], cur = D.cur;
      const keys = group ? cur.notes : cur.keys || [cur.m];
      const t = performance.now();
      if (group) keys.forEach((m, i) => { P.note(m, true, 'midi', 70, t + i); P.note(m, false, 'midi', 0, t + i); });
      else { keys.forEach((m) => P.note(m, true, 'midi', 70, t)); keys.forEach((m) => P.note(m, false, 'midi', 0, t)); }
      return { st: D.st, beat: new Function('D', 'window', 'return (' + beat + ')(D)')(D, window), served: D.i ?? D.served };
    }, [d.key, d.beat.toString(), !!d.group]);
    ok(info.st === 'ok', `${d.name} ${n + 1}: right key is clean`);
    await page.clock.runFor(250);
    const after = await page.evaluate((k) => { const D = window.__piano.state()[k]; return { st: D.st, served: D.i ?? D.served }; }, d.key);
    ok(after.st === 'wait' && after.served === info.served + 1, `${d.name} ${n + 1}: next item 250 ms after the right key (beat ${Math.round(info.beat)} ms)`);
  }
}
ok(!errors.length, 'no page errors ' + errors.join(' / '));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
