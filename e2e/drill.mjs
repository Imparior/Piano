// Trouble spot drill (0.46.0, practice upgrade thread E): Shchedryk bars 17-24, right hand. A spot from the Progress panel opens the
// smallest window, 3 clean tries grow it, a miss resets the row, the last level is bars 17-24, Back restores range, hands, tempo.
// Run: python3 -m http.server 8123 & node e2e/drill.mjs   (SHOTS=dir screenshots, W=width)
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
  const access = { inputs: new Map([['in1', input]]), outputs: new Map(), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  window.__fake = {
    on: (m, v = 80) => input.onmidimessage && input.onmidimessage({ data: [0x90, m, v], timeStamp: performance.now() }),
    off: (m) => input.onmidimessage && input.onmidimessage({ data: [0x80, m, 0], timeStamp: performance.now() }),
  };
};
const browser = await chromium.launch();
const errors = [];
const ctx = await browser.newContext({ viewport: { width: W, height: H }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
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
const sp = () => page.evaluate(() => { const P = window.__piano.state().sp; return P && { idx: P.idx, n: P.steps.length, ids: P.steps[P.idx] && P.steps[P.idx].ids, from: P.from, to: P.to, win: P.win, loop: P.loop && { from: P.loop.from, to: P.loop.to, hands: P.loop.hands, drill: P.loop.drill }, drill: P.drill && { lv: P.drill.lv, row: P.drill.row, levels: P.drill.levels.length }, nx: P.nx && P.nx.kind, done: P.m && P.m.done, hands: P.hands, fb: P.fb }; });
const press = async (ids) => { await page.evaluate((a) => a.forEach((m) => __fake.on(m)), ids); await sleep(40); await page.evaluate((a) => a.forEach((m) => __fake.off(m)), ids); await sleep(30); };
const playRun = async (wrongAt = -1) => { for (let k = 0; k < 80; k++) { const s = await sp(); if (!s || !s.ids || s.done) break; if (k === wrongAt) await press([30]); await press(s.ids); } };
const log = () => page.evaluate(() => window.__piano.prog().log.map((e) => ({ range: e.range, win: e.win, drill: e.drill, errs: e.errs, ab: e.ab || 0 })));

// 1. bars 17-24, right hand, Learn; two tries with the same wrong key make a trouble note
await page.evaluate(() => window.__piano.openSong('shchedryk', 0, 'R', { mode: 'notes', from: 16, to: 24 }));
await sleep(400);
for (let i = 0; i < 3; i++) { await playRun(5); await sleep(300); await page.evaluate(() => { const P = window.__piano.state().sp; clearTimeout(P.tm); window.__piano.state().sp.lrev = false; }); await page.click('[data-act=song-restart]').catch(() => {}); await sleep(200); }
await page.evaluate(() => { window.__piano.cfg().song.pp = true; window.__piano.paintSong(); });
await sleep(300);
let n = await page.evaluate(() => document.querySelectorAll('.pspot [data-x=dgo]').length);
ok(n >= 1, 'Progress panel offers Practice this spot: ' + n);
if (shots) await page.screenshot({ path: shots + '/drill-panel-' + W + '.png' });
if (n < 1) { await page.evaluate(() => { const A = window.__piano, P = A.state().sp; A.state().dsp = [{ key: 'x', kind: 'note', bar: 19, beat: 2, at: A.E.bars(P.song)[19].t + 1, title: 'Bar 20, beat 2', why: 'test spot' }]; }); await page.evaluate(() => { const b = document.createElement('button'); b.dataset.act = 'sg'; b.dataset.x = 'dgo'; b.dataset.v = '0'; b.id = 'tdgo'; document.body.appendChild(b); }); }

// 2. start the drill: smallest window, the way back, panel
const tempoNow = () => page.evaluate(() => JSON.stringify(window.__piano.cfg().song.tempo ?? null));
const tempo0 = await tempoNow();
await page.click(n >= 1 ? '.pspot [data-x=dgo]' : '#tdgo');
await sleep(400);
let s = await sp();
ok(s.drill && s.drill.lv === 0 && s.drill.row === 0 && s.win && s.loop && s.loop.drill && s.loop.from === 16 && s.loop.to === 24 && s.loop.hands === 'R', 'drill starts in a beat window, loop remembers bars 17-24 R: ' + JSON.stringify(s));
ok(await page.evaluate(() => /Trouble spot/.test(document.getElementById('drillbox').textContent) && /Now: 0 of 3/.test(document.getElementById('drillbox').textContent)), 'panel shows the spot and 0 of 3');
if (shots) await page.screenshot({ path: shots + '/drill-start-' + W + '.png' });

// 3. clean, clean, miss (row resets), then 3 clean grow
const clean = async () => { await playRun(); await sleep(250); await page.evaluate(() => { const P = window.__piano.state().sp; if (P.rs !== 'done' && P.tm) { /* restarts by itself */ } }); await sleep(1450); };
await clean(); await clean();
s = await sp(); ok(s.drill.row === 2 && s.drill.lv === 0, 'two clean: 2 of 3: ' + JSON.stringify(s.drill));
await press([30]); await page.click('[data-act=song-restart]'); await sleep(200);
s = await sp(); ok(s.drill.row === 0 && s.drill.lv === 0, 'a try broken off after a mistake resets the row: ' + JSON.stringify(s.drill));
await playRun(); await sleep(250);
s = await sp(); ok(s.drill.row === 1, 'the next clean try is 1 of 3: ' + JSON.stringify(s.drill));
await sleep(1450);
await clean(); await clean();
s = await sp();
ok(s.drill && s.drill.lv === 1 && s.drill.row === 0, 'three clean grow to level 1: ' + JSON.stringify(s.drill));
ok(await page.evaluate(() => /Grew to/.test(document.getElementById('drillbox').textContent)), 'the panel says what grew and why');
if (shots) await page.screenshot({ path: shots + '/drill-grew-' + W + '.png' });
const L = await log();
ok(L.some((e) => e.drill && e.win) && L.every((e) => !e.drill || e.drill.bar === L.find((x) => x.drill).drill.bar), 'drill tries logged with drill + win: ' + JSON.stringify(L.slice(0, 2)));

// 4. Back restores the range, hands, tempo
await page.click('[data-act=song-unloop]');
await sleep(400);
s = await sp();
ok(s.from === 16 && s.to === 24 && !s.win && s.hands === 'R' && !s.drill && !s.loop, 'Back: bars 17-24, right hand, no window, no drill: ' + JSON.stringify([s.from, s.to, s.win, s.hands, s.drill]));
ok((await tempoNow()) === tempo0, 'tempo unchanged');
ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
await browser.close();
console.log(fails ? fails + ' FAILED' : 'ALL PASS');
process.exit(fails ? 1 : 0);
