// 0.101.0, the five changes of the lesson tasks on the song screen: a whole run ends with one button for the places that
// cost him most, the lesson it starts opens there; three tries not clean = the app cuts to the bars that stop him (Whole
// again takes it back); a join has the left hand first and ends after three tries; a slip in the lead-in bar counts.
// Run: python3 -m http.server 8123 & node e2e/lessonfive.mjs   (SHOTS=dir screenshots, W H = size, DSF, STATE=dir of data.json + progress.json)
import { createRequire } from 'module';
import fs from 'fs';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const shots = process.env.SHOTS || '', W = +(process.env.W || 882), H = +(process.env.H || 800);
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
const seed = process.env.STATE ? { data: fs.readFileSync(process.env.STATE + '/data.json', 'utf8'), prog: fs.readFileSync(process.env.STATE + '/progress.json', 'utf8') } : null;
await ctx.addInitScript((x) => {
  if (x && !localStorage.getItem('piano.data.v1')) { localStorage.setItem('piano.data.v1', x.data); localStorage.setItem('piano.songs.v1', x.prog); }
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  navigator.requestMIDIAccess = async () => ({ inputs: new Map([['in1', input]]), outputs: new Map(), onstatechange: null });
  const ev = (a, m, v) => input.onmidimessage && input.onmidimessage({ data: [a, m, v], timeStamp: performance.now() });
  window.__fake = { on: (m) => ev(0x90, m, 80), off: (m) => ev(0x80, m, 0) };
  const nap = (ms) => new Promise((r) => setTimeout(r, ms));
  // one run of the open bars: stops = bars (0-based) he waits before, wrong = bars he plays a wrong key in first
  window.__play = async ({ stops = [], wrong = [], gap = 45, wait = 1500 } = {}) => {
    const P = window.__piano.state().sp, n0 = P.rn, bs = window.__piano.E.bars(P.song), barAt = (t) => { let b = 0; while (b + 1 < bs.length && bs[b + 1].t <= t + 1e-6) b++; return b; };
    const left = { s: new Set(stops), w: new Set(wrong) };
    for (let k = 0; k < 400; k++) {
      const Q = window.__piano.state().sp;
      if (Q !== P || P.rn > n0) break;
      const s = P.steps[P.idx] || P.steps[0], b = barAt(s.t);
      if (left.s.delete(b)) await nap(wait);
      if (left.w.delete(b)) { window.__fake.on(97); await nap(20); window.__fake.off(97); await nap(20); }
      s.ids.forEach((m) => window.__fake.on(m)); await nap(gap / 2); s.ids.forEach((m) => window.__fake.off(m)); await nap(gap / 2);
    }
    await nap(700);
  };
}, seed);
const page = framed(await ctx.newPage()), errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const sleep = (ms) => page.waitForTimeout(ms);
await page.goto(process.env.URL || 'http://localhost:8123/'); await sleep(500);
await page.evaluate(() => window.__piano.go('home'));
await page.click('[data-go=connect]:visible'); await page.click('[data-act=midi-connect]'); await sleep(200);
const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}.png` }); };
const gd = () => page.evaluate(() => { const G = window.__piano.gd(); return G && { over: G.over, kind: G.blk && G.blk.kind, run: !!(G.blk && G.blk.run), from: G.blk && G.blk.from, to: G.blk && G.blk.to, si: G.si, steps: (G.steps || []).map((s) => [s.from + 1, s.to, s.hands, s.cut ? 'cut' : ''].join(' ')), tries: G.tries.length, msg: G.msg, done: G.done.map((d) => [d.kind, d.from + 1, d.to, d.ok].join(' ')) }; });
const text = (sel) => page.evaluate((s) => { const e = document.querySelector(s); return e && e.offsetParent ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
const play = (o = {}) => page.evaluate((x) => window.__play(x), o);
// the line of the last try stays on screen for 3 s, then the next step opens
const setup = () => page.evaluate(() => (document.getElementById('fsetup') || {}).textContent || '');
const idle = async () => { await sleep(400); await page.waitForFunction(() => { const G = window.__piano.gd(); return !G || G.over || !G.pend; }, null, { timeout: 8000 }); await sleep(500); };

// 3: the whole piece in Learn, long stops before bars 25 and 57
await page.evaluate(async () => { const { openSong } = await import('./js/app/songcore.js'); openSong('shchedryk', null, 'B', { from: 0, to: 69, mode: 'notes' }); });
await sleep(700);
await play({ stops: [24, 26, 56], wrong: [21], wait: 2500 });
ok(/^Work on bars 25.28$/.test(await text('#workBtn') || ''), 'after a whole run one button names the worst bars: ' + await text('#workBtn') + ' | ' + await page.evaluate(() => document.querySelector('#nxWork').textContent));
ok(await page.evaluate(() => { const b = document.querySelector('#workBtn'), f = document.querySelector('#sfb').getBoundingClientRect(), r = b.getBoundingClientRect(); return document.querySelectorAll('[data-x=work]').length === 1 && r.width > 0 && Math.abs(r.top - f.top) < 60; }), 'one button, beside the result line');
await shot('work');
if (process.env.ONLY === 'work') { await browser.close(); process.exit(0); }
await page.click('#workBtn'); await sleep(1500);
let g = await gd();
ok(g && g.run && g.from === 24 && g.to === 28, 'its lesson opens on them: ' + JSON.stringify(g));

// 1: three tries not clean, wrong at bar 28
for (let k = 0; k < 3; k++) { await play({ wrong: [27] }); if (k < 2) { await page.evaluate(() => { const b = document.querySelector('#runBtn'); if (b && b.offsetParent) b.click(); }); await sleep(300); } }
await sleep(500);
ok(/Bar 28 stops you, only bars 27–28 now/.test(await text('#sfb') || ''), 'and says why: ' + await text('#sfb'));
await idle();
g = await gd();
ok(g.steps.join() === '27 28 B cut,25 28 B ' && g.si === 0, 'after three the app takes bars 27-28 itself: ' + JSON.stringify(g.steps));
ok(await page.evaluate(() => { const P = window.__piano.state().sp; return P.from === 26 && P.to === 28; }), 'the staff shows them');
await shot('cut');
await play(); await idle();
g = await gd();
ok(g.si === 1 && g.tries === 0, 'one clean try and the whole step is back: ' + JSON.stringify(g));
await page.click('#setupBtn'); await sleep(300);
ok(/Fewer bars/.test(await setup()) && /Hands apart/.test(await setup()), 'the easier ways stay under ⋯: ' + await setup());
await shot('more');
await page.evaluate(() => document.querySelector('#lhead [data-act=les][data-v=leave]').click()); await sleep(500);
await page.evaluate(() => document.querySelector('[data-act=gd][data-x=resume]').click()); await sleep(900);
await play(); await idle();
g = await gd();
ok(g.done[0] === 'learn 25 28 true', 'the block ends clean: ' + JSON.stringify(g.done));
ok(g.run, 'and the next place of the run follows: ' + JSON.stringify([g.from + 1, g.to]));

// Whole again: the cut goes at his tap
const open = (blk) => page.evaluate(async (b) => { const { gdAct } = await import('./js/app/guided.js'), P = window.__piano, G = P.gd(); clearTimeout(G.moveTm); G.blk = b; G.steps = P.E.blockSteps(b, P.state().sp.song); G.si = 0; G.tries = []; G.btries = []; G.bms = 0; G.pend = false; gdAct('resume'); }, blk);
await open({ kind: 'learn', from: 56, to: 60, hands: 'B', mode: 'learn', minutes: 6, why: 'x', wrongKey: 'move', steps: [{ id: 'B' }] }); await sleep(900);
for (let k = 0; k < 3; k++) { await play({ wrong: [59] }); if (k < 2) { await page.evaluate(() => { const b = document.querySelector('#runBtn'); if (b && b.offsetParent) b.click(); }); await sleep(300); } }
await sleep(500);
ok(/Bar 60 stops you, only bars 59–60 now/.test(await text('#sfb') || ''), 'bars 57-60, wrong at 60: ' + await text('#sfb'));
await idle();
await page.click('#gdWhole'); await sleep(700);
g = await gd();
ok(g.steps.length === 1 && await page.evaluate(() => { const P = window.__piano.state().sp; return P.from === 56 && P.to === 60; }), 'Whole again opens bars 57-60: ' + JSON.stringify(g.steps));

// 2: a join, left hand first, three tries a step
const n0 = g.done.length;
await open({ kind: 'seam', bar: 32, from: 31, to: 33, hands: 'B', mode: 'learn', minutes: 2, tries: 3, lhFirst: true, review: true, once: false, why: 'Join bar 32 to bar 33: a stop before bar 33 in 3 of the last 3 runs.', wrongKey: 'move' }); await sleep(900);
g = await gd();
ok(g.steps.join() === '32 33 L ,32 33 B ' && await page.evaluate(() => window.__piano.state().sp.steps.length === 2), 'the left hand alone: its two sounds over the bar line: ' + JSON.stringify(g.steps));
ok(/[Tt]ry 1 of 3/.test(await text('.main') || ''), 'it says how many tries: ' + await text('#lhead') + ' | ' + await text('.fline'));
await shot('join');
await play(); await idle();
g = await gd();
ok(g.si === 1, 'clean once: both hands over the join');
// a slip in the bar that leads in counts, a stop at the join does not
await play({ stops: [32], wait: 2600 }); g = await gd();
ok(g.tries === 1 && g.done.length === n0, 'a stop at the bar line is a try not clean: ' + g.msg);
await idle();
await play({ wrong: [31] }); await sleep(100); g = await gd();
ok(g.done.length === n0 + 1 && /true$/.test(g.done[n0]), 'a slip in bar 32 only: the join counts: ' + JSON.stringify(g.done));
await sleep(1500);
await open({ kind: 'seam', bar: 32, from: 31, to: 33, hands: 'B', mode: 'learn', minutes: 2, tries: 3, lhFirst: true, review: true, once: false, why: 'x', wrongKey: 'move' }); await sleep(900);
for (let k = 0; k < 6; k++) { await play({ wrong: [32] }); await page.evaluate(() => { const b = document.querySelector('#runBtn'), G = window.__piano.gd(); if (!G.pend && b && b.offsetParent) b.click(); }); await (k === 2 ? idle() : sleep(300)); }
g = await gd();
ok(g.done.length === n0 + 2 && /false$/.test(g.done[n0 + 1]), 'three and three not clean: Not yet, the lesson goes on: ' + JSON.stringify(g.done));
ok(!errors.length, 'no page errors ' + errors.join(' | '));
await browser.close();
process.exit(fails ? 1 : 0);
