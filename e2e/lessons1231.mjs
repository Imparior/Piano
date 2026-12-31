// The lessons check of 0.107.2 (2026-12-31), the findings that need the screen: a paused lesson survives a restart of the
// app (Today's and Start Learning's), "Step N of M" counts what the list shows, the Today record names the bars played.
// Run: python3 -m http.server 8123 & node e2e/lessons1231.mjs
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
const P = (fn, arg) => page.evaluate(fn, arg);
await page.goto(process.env.URL || 'http://localhost:8123/'); await sleep(400);
const midi = async () => { await P(() => window.__piano.show('connect')); await page.click('[data-act=midi-connect]'); await sleep(200); await P(() => window.__piano.go('home')); await sleep(300); };
await midi();
const home = () => P(() => document.querySelector('#app, main, body').textContent);
const reload = async () => { await page.reload(); await sleep(600); await midi(); };

// --- Today's lesson, paused, then the app is closed
await P(() => window.__piano.sesStart()); await sleep(700);
await P(() => window.__piano.sesGo(window.__piano.state().ses.blocks.length - 1)); await sleep(700); // the piece block
const before = await P(() => { const s = window.__piano.state().ses; return { n: s.blocks.length, at: s.block, title: s.blocks[s.block].title, t0: s.t0 }; });
await page.click('[data-act=les][data-v=leave]:visible'); await sleep(400);
await reload();
const after = await P(() => { const s = window.__piano.state().ses; return s.on ? { n: s.blocks.length, at: s.block, title: s.blocks[s.block].title, t0: s.t0 } : null; });
ok(after && after.t0 === before.t0 && after.at === before.at && after.n === before.n, '3: the paused Today lesson is there after a restart: ' + JSON.stringify(after));
ok(/Lesson paused/.test(await home()), '3: Today says "Lesson paused"');
await page.click('[data-act=ses-resume]:visible'); await sleep(900);
ok(await P(() => window.__piano.state().screen !== 'home' && window.__piano.state().ses.on), '3: Continue goes back into it: ' + (await P(() => window.__piano.state().screen)));

// --- its record names the bars played, not the first plan
const played = await P(async () => {
  const { G } = await import('./js/app/guided.js'), s = window.__piano.state();
  const b = s.ses.blocks[s.ses.block];
  if (!b.gdr || !G) return { skip: b.title };
  G.blk = { ...G.blk, from: 23, to: 25 }; G.btries = [{ ok: true }]; b.n = 1; b.ok = 1;
  return { blk: true };
});
await P(() => window.__piano.sesEnd(false)); await sleep(500);
const rec = await P(() => { const l = window.__piano.data().lessons, r = l[l.length - 1]; return r ? { titles: r.titles, sum: r.sum } : null; });
if (played.blk) ok(rec && /bars 24–25/.test(rec.titles.join(' | ')), '4: the record names the bars played: ' + JSON.stringify(rec && rec.titles));
else console.log('SKIP 4: the piece block is not a planner sitting here: ' + played.skip);
await reload();
ok(!(await P(() => window.__piano.state().ses.on)) && !/Lesson paused/.test(await home()), '3: an ended lesson does not come back');

// --- Start Learning, paused, then the app is closed
await P(async () => (await import('./js/app/guided.js')).gdStart('shchedryk', { minutes: 15, type: 'normal' })); await sleep(900);
const count = await P(async () => { const g = await import('./js/app/guided.js'); return { of: g.G.of, rows: g.gdPlan().length, n: g.G.n }; });
ok(count.of === count.rows, '6: "Step N of M" counts the list under it: ' + JSON.stringify(count));
const g0 = await P(async () => { const { G } = await import('./js/app/guided.js'); return { id: G.id, n: G.n, si: G.si, kind: G.blk.kind, from: G.blk.from }; });
await P(() => window.__piano.go('home')); await sleep(400);
await reload();
const g1 = await P(async () => { const { G, gdOn } = await import('./js/app/guided.js'); return gdOn() ? { id: G.id, n: G.n, si: G.si, kind: G.blk && G.blk.kind, from: G.blk && G.blk.from } : null; });
ok(g1 && g1.id === g0.id && g1.n === g0.n && g1.kind === g0.kind && g1.from === g0.from, '3: the paused Start Learning sitting is there after a restart: ' + JSON.stringify(g1));
ok(/Lesson paused/.test(await home()), '3: Today says "Lesson paused" for it');
await page.click('[data-act=gd][data-x=resume]:visible'); await sleep(900);
ok(await P(() => ['song', 'guide'].includes(window.__piano.state().screen)), '3: Continue goes back into the sitting: ' + (await P(() => window.__piano.state().screen)));
await P(async () => (await import('./js/app/guided.js')).gdStop('choice'));
await sleep(500); await reload();
ok(!/Lesson paused/.test(await home()), '3: a finished sitting does not come back');

ok(!errors.length, 'no page errors ' + errors.join(' | '));
await browser.close();
process.exit(fails ? 1 : 0);
