// Beat windows (0.42.0, practice upgrade thread R): a run on some beats of its bars. Shchedryk, the seam into bar 21
// (bar 20 beat 3 + bar 21 beat 1, both hands): steps, staff dimming, run, restart, loop and back, Rhythm, Listen, log `win`.
// Fake Web MIDI piano. Run: python3 -m http.server 8123 & node e2e/winrange.mjs   (SHOTS=dir screenshots, W=width)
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
const sp = () => page.evaluate(() => { const P = window.__piano.state().sp; return P && { idx: P.idx, n: P.steps.length, beats: P.steps.map((s) => s.t), ids: P.steps[P.idx] && P.steps[P.idx].ids, from: P.from, to: P.to, win: P.win, loop: P.loop, nx: P.nx && { kind: P.nx.kind, from: P.nx.from, to: P.nx.to, win: P.nx.win }, done: P.m && P.m.done, live: P.live, fb: P.fb, playT: P.playT, rs: P.rs }; });
const press = async (ids) => { await page.evaluate((a) => a.forEach((m) => __fake.on(m)), ids); await sleep(40); await page.evaluate((a) => a.forEach((m) => __fake.off(m)), ids); await sleep(30); };
const playRun = async () => { for (let k = 0; k < 50; k++) { const s = await sp(); if (!s || !s.ids || s.done) break; await press(s.ids); } };
const log = () => page.evaluate(() => window.__piano.prog().log.map((e) => ({ rh: e.rhythm, keys: e.mode === 'rhythm' ? e.keys : undefined, range: e.range, hands: e.hands, mode: e.mode, win: e.win, ab: e.ab || 0, errs: e.errs, pass: e.pass, kind: e.kind, steps: e.steps })));
const summaries = () => page.evaluate(() => { const s = window.__piano.prog().songs.shchedryk; return s ? { ranges: Object.keys(s.ranges || {}), bars: Object.keys(s.bars || {}) } : null; });

// 1. Learn, both hands, the seam window into bar 21 (as E / F will open it: seamWindow + goStep)
await page.evaluate(() => { const A = window.__piano; A.openSong('shchedryk', 0, 'B', { mode: 'notes', from: 16, to: 24 }); });
await sleep(400);
await page.evaluate(() => { const A = window.__piano, s = A.allSongs().find((x) => x.id === 'shchedryk'), w = A.E.seamWindow(s, 20, 0); A.goStep({ mode: 'n', ...w, hands: 'B', kind: 'loop' }); });
await sleep(400);
let s = await sp();
ok(s.from === 19 && s.to === 21 && JSON.stringify(s.win) === '[59,61]', 'window opens on bars 20-21, beats 59-61: ' + JSON.stringify([s.from, s.to, s.win]));
ok(s.n === 2 && JSON.stringify(s.beats) === '[59,60]', 'two steps, one each side of the bar line: ' + JSON.stringify(s.beats));
ok(s.loop && s.loop.from === 16 && s.loop.to === 24, 'a loop remembers bars 17-24: ' + JSON.stringify(s.loop));
const head = await page.evaluate(() => document.getElementById('phName').textContent);
ok(/bar 20 beat 3 – bar 21 beat 1/.test(head), 'header names the beats: ' + head);
const dim = await page.evaluate(() => { const g = [...document.querySelectorAll('.staff.song g.nt')]; return { all: g.length, off: g.filter((x) => x.classList.contains('off')).length, on: g.filter((x) => !x.classList.contains('off')).map((x) => +x.dataset.t) }; });
ok(dim.all > 4 && dim.off > 0 && dim.on.every((t) => t >= 59 && t < 61), 'staff draws both bars, outside the window dimmed: ' + JSON.stringify(dim));
const before = await summaries();
if (shots) await page.screenshot({ path: shots + '/win-learn-' + W + '.png' });

// 2. a clean run: logged with win, no bars or range counters touched, the next run starts by itself
await playRun();
await sleep(200);
let L = await log();
ok(L.length === 1 && JSON.stringify(L[0].win) === '[59,61]' && L[0].range === '19-21' && !L[0].ab && L[0].errs === 0 && L[0].kind === 'learn', 'clean run logged with win: ' + JSON.stringify(L[0]));
ok(JSON.stringify(await summaries()) === JSON.stringify(before), 'per-bar summaries and range counters unchanged: ' + JSON.stringify(await summaries()));
await sleep(1600);
s = await sp();
ok(s.idx === 0 && !s.done && s.n === 2 && JSON.stringify(s.win) === '[59,61]', 'the loop restarts on the same window: ' + JSON.stringify([s.idx, s.n, s.win]));

// 3. a wrong key, then Restart: an abandoned run with win
await press([30]);
await page.click('[data-act=song-restart]');
await sleep(200);
L = await log();
ok(L.length === 2 && L[1].ab === 1 && L[1].errs === 1 && JSON.stringify(L[1].win) === '[59,61]', 'Restart after a mistake logs a stopped run with win: ' + JSON.stringify(L[1]));
s = await sp();
ok(s.idx === 0 && s.n === 2 && JSON.stringify(s.win) === '[59,61]', 'Restart keeps the window: ' + JSON.stringify([s.idx, s.n, s.win]));

// 4. two clean in a row: back to bars 17-24, whole bars again
await playRun(); await sleep(1600); await playRun(); await sleep(300);
s = await sp();
ok(s.nx && s.nx.kind === 'back' && s.nx.from === 16 && s.nx.to === 24, 'two clean: Next = back to bars 17-24: ' + JSON.stringify(s.nx));
const backBtn = await page.evaluate(() => [...document.querySelectorAll('[data-act=song-unloop]')].map((b) => b.textContent));
ok(backBtn.some((t) => /bars 17–24/.test(t)), 'Back button names the bars: ' + JSON.stringify(backBtn));
await page.click('[data-act=song-unloop] >> nth=0');
await sleep(300);
s = await sp();
ok(s.from === 16 && s.to === 24 && s.win === null && !s.loop, 'back on whole bars 17-24, no window: ' + JSON.stringify([s.from, s.to, s.win]));

// 5. Rhythm on a window (no loop): count from the window, notes of the window only, logged with win, ladder untouched
await page.evaluate(() => { const A = window.__piano, s = A.allSongs().find((x) => x.id === 'shchedryk'); A.goStep({ mode: 'n', ...A.E.seamWindow(s, 20, 0), hands: 'R' }); });
await sleep(300);
const wb = await page.evaluate(() => [...document.querySelectorAll('[data-act=song-nowin]')].map((b) => b.textContent));
ok(wb.length === 1 && /Whole bars 20–21/.test(wb[0]), 'a window outside a loop offers the whole bars: ' + JSON.stringify(wb));
await page.evaluate(() => { window.__piano.cfg().song.metro = false; window.__piano.songMode('rhythm'); });
await sleep(300);
s = await sp();
ok(JSON.stringify(s.win) === '[59,61]' && s.n === 2, 'Rhythm keeps the window: ' + JSON.stringify([s.win, s.beats]));
const tempo0 = await page.evaluate(() => window.__piano.cfg().song.tempo && window.__piano.cfg().song.tempo.shchedryk);
await page.click('#runBtn');
await sleep(200);
// play the window's notes on time, scheduled inside the page (first note starts the clock)
await page.evaluate(() => new Promise((res) => {
  const P = window.__piano.state().sp, first = P.notes.filter((n) => n.t === P.notes[0].t);
  first.forEach((n) => __fake.on(n.m));
  setTimeout(() => { // the first key set the clock (P.t0, P.bm): the rest on their beats, each held 90 % of its length
    const at = (b) => P.t0 + (b - P.T.beatAt(P.t0)) * P.bm - performance.now();
    for (const n of P.notes) { if (!first.includes(n)) setTimeout(() => __fake.on(n.m), at(n.t)); setTimeout(() => __fake.off(n.m), at(n.t + n.d * 0.9)); }
    setTimeout(res, at(Math.max(...P.notes.map((n) => n.t + n.d))) + 900);
  }, 30);
}));
await sleep(600);
L = await log();
const r = L[L.length - 1];
ok(r.mode === 'rhythm' && JSON.stringify(r.win) === '[59,61]' && r.range === '19-21' && r.pass === true, 'Rhythm run on the window logged and passed: ' + JSON.stringify(r));
const res = await page.evaluate(() => (document.getElementById('sres') || document.body).textContent);
ok(/tempo ladder of these bars stays/.test(res), 'Rhythm result says the ladder is not touched');
ok((await page.evaluate(() => window.__piano.cfg().song.tempo && window.__piano.cfg().song.tempo.shchedryk)) === tempo0, 'tempo not raised by a window run');
ok(JSON.stringify(await summaries()) === JSON.stringify(before), 'still no per-bar summaries from window runs');

// 6. Listen plays the window only
await page.evaluate(() => window.__piano.songMode('notes'));
await sleep(300);
await page.click('#lsBtn');
await sleep(150);
s = await sp();
ok(s.playT != null && s.playT >= 59 && s.playT < 61, 'Listen starts at the window: ' + s.playT);
await page.click('#lsBtn');
await sleep(100);

// 7. Whole bars leaves the window
await page.click('[data-act=song-nowin]');
await sleep(300);
s = await sp();
ok(s.win === null && s.from === 19 && s.to === 21 && s.n > 2, 'Whole bars: no window, all steps of bars 20-21 (' + s.n + ')');
if (shots) { await page.evaluate(() => { const A = window.__piano, s = A.allSongs().find((x) => x.id === 'shchedryk'); A.goStep({ mode: 'n', ...A.E.seamWindow(s, 20, 0), hands: 'B' }); }); await sleep(400); await page.screenshot({ path: shots + '/win-nowin-' + W + '.png' }); }

ok(!errors.length, 'no page errors: ' + errors.join(' | '));
await browser.close();
console.log(fails ? fails + ' FAILED' : 'ALL PASS');
process.exit(fails ? 1 : 0);
