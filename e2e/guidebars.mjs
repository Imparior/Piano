// Guided sitting keeps its bars (0.62.3, Viktor 2026-12-18: card said Bars 1-3, the screen showed bars 10-12 and 13-15): the ladder lesson's Bars · hands choice (cfg.song.lesCtl) no longer opens the Bars controls in a Guided sitting, runs of other bars do not count for the step, Nuvole Bianche has no silent phrase.
// plan), a sitting on the song screen (Listen, Understand, hands apart with a waiting wrong key, three clean runs move
// on, three failed ones bring an offer), the More sheet (+5, Finish now), the summary, data.guide and run fields g / src.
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
await ctx.addInitScript(() => { window.__pianoFrame = true; localStorage.setItem('piano.settings', JSON.stringify({ song: { lesCtl: true } })); });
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
const sp = () => page.evaluate(() => { const P = window.__piano.state().sp; return P && { idx: P.idx, n: P.steps.length, ids: P.steps[P.idx] && P.steps[P.idx].ids, from: P.from, to: P.to, hands: P.hands, done: P.m && P.m.done, live: P.live, gd: P.gd, gstage: P.gstage, mode: window.__piano.cfg && (P.o ? P.o.mode : null) }; });
const gd = () => page.evaluate(() => { const G = window.__piano.gd(); return G && { si: G.si, steps: G.steps && G.steps.map((s) => s.id + ':' + s.mode + ':' + s.hands + ':' + s.from + '-' + s.to), kind: G.blk && G.blk.kind, offer: G.offer, minutes: G.minutes, over: G.over, done: G.done.map((d) => d.kind + ':' + d.end), tries: G.tries.length }; });
const press = async (ids, gap = 40) => { await page.evaluate((a) => a.forEach((m) => __fake.on(m)), ids); await sleep(gap); await page.evaluate((a) => a.forEach((m) => __fake.off(m)), ids); await sleep(30); };
const playRun = async ({ gap = 120, wrongAt = -1 } = {}) => {
  await sleep(300);
  for (let k = 0; k < 120; k++) {
    const s = await sp();
    if (k === 0 && s && s.done) { await page.click('#runBtn'); await sleep(300); continue; } // a run with wrong keys stays on screen until Restart
    if (!s || !s.ids || s.done) break;
    if (k === wrongAt) await press([s.ids[0] + 1 === 61 ? 63 : s.ids[0] + 1]);
    await press(s.ids); await sleep(gap);
  }
  await sleep(700);
};
const click = async (sel) => { await page.click(sel); await sleep(150); };
const text = (sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);

// 1. Songs list: Start Learning on the piece opens the start screen
const vis = (sel) => page.evaluate((q) => { const e = document.querySelector(q); return !!e && getComputedStyle(e).display !== 'none' && e.offsetParent !== null && e.checkVisibility({ visibilityProperty: true }); }, sel);
await page.evaluate(() => window.__piano.go('songs'));
await sleep(300);
await (await page.$('[data-act=gd][data-x=open][data-v=nuvole-bianche]')).click(); await sleep(300);
await click('[data-act=gd][data-x=start]');
await sleep(500);
let g = await gd();
ok(g && /^listen/.test(g.steps[0]), 'sitting starts on Nuvole Bianche: ' + (g && g.steps[0]));
await click('#gdc [data-x=got]'); await sleep(1500);
g = await gd();
if (/^understand/.test(g.steps[g.si])) { await click('#gdc [data-x=got]'); await sleep(1500); g = await gd(); }
const cls = await page.evaluate(() => document.querySelector('.songsc').className);
ok(/inles/.test(cls) && !/ctlon/.test(cls), 'Guided sitting with lesCtl on: controls stay folded: ' + cls);
ok(!(await vis('select[data-act=song-from]')), 'Bars selects are not on screen');
const step = g.steps[g.si].split(':');
const s0 = await sp();
ok(s0.from + '-' + s0.to === step[3], 'screen bars are the step bars: ' + s0.from + '-' + s0.to + ' / ' + step[3]);
// bars moved by hand (a way that still exists): runs there do not count for the step
await page.evaluate(() => { const P = window.__piano.state().sp; const b = document.querySelector('[data-act=song-ph][data-v="3"]'); if (b) b.click(); });
await sleep(300);
const s1 = await sp();
await playRun(); await playRun();
const g1 = await gd();
ok(g1.tries === 0 && g1.si === g.si, 'two clean runs of other bars: no try counted, same step (' + s1.from + '-' + s1.to + '): ' + JSON.stringify({ tries: g1.tries, si: g1.si }));
// Nuvole: no phrase of only silence, no chip of a phrase the open hand does not play
const nv = await page.evaluate(async () => { const m = await import('./js/songs/nuvole.js'); const S = await import('./js/engine/song.js'); return m.NUVOLE.phrases.every((p) => S.phraseOnsets(m.NUVOLE, p, 'R') > 0 && S.phraseOnsets(m.NUVOLE, p, 'L') > 0) && m.NUVOLE.phrases[0].from === 0 && m.NUVOLE.phrases[0].to === 4; });
ok(nv, 'Nuvole Bianche (0.63.0, his MIDI): every phrase has notes in both hands; bars 1-4 are the opening phrase');
ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
await browser.close();
if (fails) { console.log(fails + ' FAILED'); process.exit(1); }
console.log('all passed');
