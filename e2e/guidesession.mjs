// The piece block of a Today session (0.100.1, Viktor 2026-12-28: bars 12-13 played 14 times, "One try" never ended): a
// finished run counts and the sitting moves on, for a one-try connection and for the steps after it.
// Run: python3 -m http.server 8123 & node e2e/guidesession.mjs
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
await page.evaluate(() => {
  const P = window.__piano, S = P.state(), E = P.E, data = P.data(), songs = P.allSongs();
  const parts = [{ part: 'piece', min: 8, song: 'shchedryk', mode: 'n', from: 0, to: 4, hands: 'B', why: 'test' }];
  P.sesStart();
  const rows = E.planRows({ parts }, { songs, data });
  S.ses.gen = { ...S.ses.gen, parts };
  S.ses.blocks = parts.map((p, i) => ({ ...rows[i], p, runs: [{ type: 'guide', song: p.song, min: p.min }], gdr: true, ri: -1, run: null, ms: 0, n: 0, ok: 0, res: [], adj: '', bonus: 0, closed: '', steps: [] }));
  S.ses.replanned = true; P.sesGo(0);
});
await sleep(600);
ok(await page.evaluate(() => { const s = window.__piano.state(); return s.ses.on && s.ses.blocks[0].run.type === 'guide' && !!window.__piano.gd(); }), 'the piece block of the session is a Guided sitting');
// the block Viktor had: bar 12 into 13, one try
await page.evaluate(async () => {
  const { gdAct } = await import('./js/app/guided.js'), P = window.__piano, G = P.gd();
  G.blk = { kind: 'seam', bar: 12, from: 11, to: 13, hands: 'B', mode: 'learn', minutes: 3, once: true, review: true, why: 'x', wrongKey: 'move', ladder: [{ win: true, from: 11, to: 13 }, { from: 11, to: 13 }] };
  G.steps = P.E.blockSteps(G.blk, P.state().sp.song); G.si = 0; G.tries = []; G.btries = []; G.bms = 0; gdAct('resume');
});
const play = async (pauseAt = -1) => { // pauseAt = the step he stops before, 2.6 s: over a dotted half at 84 bpm (2.14 s), a shorter gap there is no stop
  await sleep(1000);
  const run0 = await page.evaluate(() => window.__piano.state().sp.rn), n0 = await page.evaluate(() => window.__piano.gd().sesRun.tally.n);
  for (let k = 0; k < 60; k++) {
    const ids = await page.evaluate(() => { const P = window.__piano.state().sp; return P.steps[P.idx] ? P.steps[P.idx].ids : []; });
    if (await page.evaluate(([n, t]) => window.__piano.state().sp.rn > n || window.__piano.gd().sesRun.tally.n > t, [run0, n0])) break; // the run is over: one run only, also on a step of four chords
    if (k === pauseAt) await sleep(2600);
    await page.evaluate((a) => a.forEach((m) => __fake.on(m)), ids); await sleep(40);
    await page.evaluate((a) => a.forEach((m) => __fake.off(m)), ids); await sleep(130);
  }
  await sleep(700);
};
const at = () => page.evaluate(() => { const G = window.__piano.gd(), P = window.__piano.state().sp; return { done: G.done.length, last: G.done.length ? G.done[G.done.length - 1].kind : '', ok: G.done.length ? G.done[G.done.length - 1].ok : null, tries: G.tries.length, runs: P.runs, tally: G.sesRun.tally }; });
await play();
let a = await at();
ok(a.last === 'seam' && a.ok === true && a.tally.n === 1, 'one clean try ends the connection: ' + JSON.stringify(a));
await sleep(1500);
for (let i = 0; i < 4; i++) { // Listen / Understand of the next block
  const md = await page.evaluate(() => { const G = window.__piano.gd(); return G.steps[G.si].mode; });
  if (!['listen', 'understand'].includes(md)) break;
  await page.click('#gdc [data-x=got]'); await sleep(1500);
}
await play();
a = await at();
ok(a.tally.n === 2 && a.tally.ok === 2, 'a run of the next block counts too: ' + JSON.stringify(a));
// right notes with a pause are not called Clean, and the step waits for a run without one
await page.waitForFunction(() => { const G = window.__piano.gd(); return !G.tries.length; }, null, { timeout: 10000 }).catch(() => ok(false, 'the next step comes by itself after a clean one')); // a key during the change of steps would be a wrong key
await sleep(500);
await play(3);
const b = await page.evaluate(() => { const G = window.__piano.gd(), P = window.__piano.state().sp; return { fb: P.fb, msg: G.msg, passed: G.tries.some((t) => t.ok), n: G.tries.length }; });
ok(/^You stopped for \d\.\d s (before|in) bar \d+\. Play it again\.$/.test(b.fb) && !b.passed && b.n === 1, 'a pause is named with its place and does not pass: ' + JSON.stringify(b));
ok(!errors.length, 'no page errors ' + errors.join(' | '));
await browser.close();
process.exit(fails ? 1 : 0);
