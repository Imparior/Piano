// Memory modes and transitions (0.57.0, guided learning thread F): the Help levels of Recall (Notes, Heads, First notes, None),
// Fade by itself, a start in the middle (random bar, the app plays the bar before), and the next left-hand position above
// the staff. Run: python3 -m http.server 8123 & node e2e/memmodes.mjs   (SHOTS=dir screenshots, W=width)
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
  navigator.permissions.query = async () => ({ state: 'granted' });
  window.__fake = {
    on: (m, v = 80) => input.onmidimessage && input.onmidimessage({ data: [0x90, m, v], timeStamp: performance.now() }),
    off: (m) => input.onmidimessage && input.onmidimessage({ data: [0x80, m, 0], timeStamp: performance.now() }),
  };
};
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: W, height: H }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
await ctx.addInitScript(fakeMidi);
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(URL + '#/songs');
await page.waitForTimeout(400);
const sleep = (ms) => page.waitForTimeout(ms);
const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${W}.png` }); };
const press = async (ids, hold = 40) => { await page.evaluate((a) => a.forEach((m) => __fake.on(m)), ids); await sleep(hold); await page.evaluate((a) => a.forEach((m) => __fake.off(m)), ids); await sleep(15); };
const sp = () => page.evaluate(() => { const P = window.__piano.state().sp; return P && { idx: P.idx, n: P.steps.length, ids: P.steps[P.idx] && P.steps[P.idx].ids, t0: P.steps[0] && P.steps[0].t, from: P.from, to: P.to, rev: P.rev, help: P.help, hinted: P.hinted, fh: P.fh, fb: P.fb, win: P.win, mst: P.mst && { k: P.mst.k, bar: P.mst.bar }, lead: !!P.leadRun }; });
const cfgSong = () => page.evaluate(() => window.__piano.cfg().song);
const lastLog = () => page.evaluate(() => { const l = window.__piano.prog().log; return l[l.length - 1]; });
const heads = () => page.$$eval('#tl .nh', (e) => e.length);
const playRun = async () => { for (let k = 0; k < 400; k++) { const s = await sp(); if (!s.ids || s.rev) break; await press(s.ids); } await sleep(150); };
const open = async (hands, from, to, mode) => {
  await page.evaluate(([h, f, t, m]) => { window.__piano.openSong('shchedryk', null, h, { from: f, to: t }); window.__piano.songMode(m); }, [hands, from, to, mode]);
  await sleep(500);
};
const click = async (sel) => { await page.click(sel); await sleep(250); };

// 1. Recall: the Help and Start controls; default is today's Recall (nothing on the staff)
await page.evaluate(() => { const c = window.__piano.cfg(); c.song.lview = 'staff'; c.song.cview = 'staff'; c.song.view = 'staff'; c.song.sv = 1; });
await open('B', 4, 8, 'recall');
ok(await page.$('#memrow') !== null && (await page.$$('#fadeSeg button')).length === 4 && (await page.$$('#startSeg button')).length === 3, 'Help (4 levels) and Start (3) controls in Recall');
ok(await page.$eval('#fadeSeg button[data-v=off]', (b) => b.getAttribute('aria-pressed')) === 'true', 'default help = None (Recall as before)');
ok(await heads() === 0, 'None: no note heads on the staff before playing');
await shot('mem-01-none');

// 2. Notes / Heads / First notes: what the staff shows; the try is practice
await click('#fadeSeg [data-v=full]');
const nFull = await heads();
ok(nFull > 8, 'Notes: the notes of bars 5-8 are on the staff (' + nFull + ' heads)');
ok(await page.$('#viewSeg[hidden]') !== null, 'the Blank | Staff switch is hidden while a help level picks the screen');
await shot('mem-02-notes');
await click('#fadeSeg [data-v=heads]');
ok(await heads() === nFull, 'Heads: the same note heads, no fingers');
await click('#fadeSeg [data-v=first]');
const nFirst = await heads();
ok(nFirst > 0 && nFirst < nFull, 'First notes: only the first note of each bar (' + nFirst + ' of ' + nFull + ' heads)');
await shot('mem-03-first');
await click('#fadeSeg [data-v=full]');
let s = await sp();
ok(s.fh === true && s.help === true && s.hinted === false, 'a try with notes on the screen is help, not a Hint');
await playRun();
let lg = await lastLog();
ok(lg.mode === 'recall' && lg.hint === 1 && lg.mem && lg.mem.fade === 'full' && lg.errs === 0, 'logged with hint 1 and mem.fade: ' + JSON.stringify(lg.mem));
ok(/practice, not counted as from memory/.test((await sp()).fb), 'the line says so: ' + (await sp()).fb);

// 3. Fade by itself: clean tries move the help down, a failed one back up
await click('[data-act=sg][data-x=fadeauto]');
ok((await cfgSong()).fadeAuto === true, 'Fade by itself on');
await click('[data-act=song-restart]');
await playRun();
ok((await cfgSong()).fade === 'heads', 'a clean try: Notes -> Heads');
ok(await page.$eval('#fadeSeg button[data-v=heads]', (b) => b.getAttribute('aria-pressed')) === 'true', 'the control moved with it');
await click('[data-act=song-restart]');
await playRun();
await click('[data-act=song-restart]');
await playRun();
ok((await cfgSong()).fade === 'off', 'First notes -> None after two more clean tries: ' + (await cfgSong()).fade);
// a try with a wrong key at None goes one level back (the wrong key is moved on from, the try is not clean)
await click('[data-act=song-restart]');
s = await sp();
const wrong = (s.ids[0] + 1) % 128 || 60;
await press([wrong === s.ids[0] ? s.ids[0] + 2 : wrong]);
await playRun();
lg = await lastLog();
ok(lg.errs > 0 && !lg.hint && !lg.mem, 'a None try is logged as Recall: no hint, no mem (errs ' + lg.errs + ')');
ok((await cfgSong()).fade === 'first', 'a failed try moves the help back one level: ' + (await cfgSong()).fade);
await click('[data-act=sg][data-x=fadeauto]');

// 4. Start in the middle: a random bar (window run), the app plays the bar before
await click('#fadeSeg [data-v=off]');
await click('#startSeg [data-v=random]');
s = await sp();
ok(s.mst && s.mst.k === 'random' && s.mst.bar > 4 && s.mst.bar < 8 && s.win && s.t0 >= s.win[0] - 1e-6, 'random start: a bar after the first, the run is a window: ' + JSON.stringify([s.mst, s.win]));
ok(/Start from bar \d/.test(s.fb), 'the line names the bar: ' + s.fb);
await shot('mem-04-random');
await playRun();
lg = await lastLog();
ok(lg.win && lg.mem && lg.mem.start === 'random' && lg.mem.bar === s.mst.bar, 'the window run is logged with mem.start: ' + JSON.stringify([lg.win, lg.mem]));
await click('[data-act=song-restart]');
s = await sp();
ok(s.mst && s.mst.k === 'random' && s.mst.bar !== lg.mem.bar, 'Restart picks another bar');
await click('#startSeg [data-v=lead]');
s = await sp();
ok(s.mst && s.mst.k === 'lead' && s.lead === true, 'lead-in: the app plays the bar before first');
ok(await page.$eval('#lsBtn', (b) => b.textContent) === 'Stop', 'the Listen button shows Stop while it plays');
const runWin = s.mst && s.win;
await sleep(7500);
s = await sp();
ok(s.lead === false && s.win && s.win[0] >= (runWin ? runWin[0] : 0) - 1e-6 && s.t0 >= s.win[0] - 1e-6, 'after the lead-in the window is the run\'s again: ' + JSON.stringify(s.win));
await click('#startSeg [data-v=start]');
s = await sp();
ok(!s.mst && !s.win && s.from === 4, 'First bar: the whole range again');

// 5. The next left-hand position above the staff (Learn, staff, left hand in play), in a fresh browser: no seam is joined yet
await ctx.close();
const ctx2 = await browser.newContext({ viewport: { width: W, height: H }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
await ctx2.addInitScript(fakeMidi);
const pg = framed(await ctx2.newPage());
pg.on('pageerror', (e) => errors.push(e.message));
await pg.goto(URL + '#/songs');
await pg.waitForTimeout(400);
const q5 = () => pg.evaluate(() => { const P = window.__piano.state().sp; return { ids: P.steps[P.idx] && P.steps[P.idx].ids, rev: P.rev, nxp: !!document.querySelector('#nxp'), vis: document.querySelector('#nxp .nxn') ? getComputedStyle(document.querySelector('#nxp .nxn')).visibility : '' }; });
const press5 = async (ids) => { await pg.evaluate((a) => a.forEach((m) => __fake.on(m)), ids); await pg.waitForTimeout(40); await pg.evaluate((a) => a.forEach((m) => __fake.off(m)), ids); await pg.waitForTimeout(140); };
await pg.evaluate(() => window.__piano.openSong('shchedryk', null, 'B', { from: 4, to: 8 }));
await pg.evaluate(() => window.__piano.songMode('notes'));
await pg.waitForTimeout(500);
ok(await pg.$('#nxslot') !== null, 'the slot is there in Learn on the staff with the left hand');
let saw = false, hid = false, seen = [];
for (let k = 0; k < 60; k++) {
  const q = await q5();
  if (!q.ids || q.rev) break;
  if (q.nxp) { saw = true; seen.push(k); if (q.vis === 'hidden') hid = true; if (shots && seen.length === 1) await pg.screenshot({ path: `${shots}/mem-05-next-position-${W}.png` }); }
  await press5(q.ids);
}
ok(saw, 'the next left-hand position shows before the seam into the next bar (steps ' + seen.join(',') + ')');
ok(hid, 'its letters are hidden until the eye is held');
ok(seen.length === 3, 'one place per seam inside bars 5-8: 3 seams');
await pg.evaluate(() => window.__piano.openSong('shchedryk', null, 'B', { from: 4, to: 8 }));
await pg.waitForTimeout(300);
let again = 0;
for (let k = 0; k < 60; k++) { const q = await q5(); if (!q.ids || q.rev) break; if (q.nxp) again++; await press5(q.ids); }
ok(again === 0, 'after one clean crossing the preview fades out (' + again + ' left)');
// 6. Bars not joined yet: bars 9-10 played together once (2 bars = "alone"), then bars 9-12: the seam into bar 10 is offered
await pg.evaluate(() => { window.__piano.openSong('shchedryk', null, 'B', { from: 8, to: 10 }); });
await pg.waitForTimeout(300);
for (let r = 0; r < 1; r++) { for (let k = 0; k < 40; k++) { const q = await q5(); if (!q.ids || q.rev) break; await press5(q.ids); } await pg.click('[data-act=song-restart]'); await pg.waitForTimeout(200); }
await pg.evaluate(() => { window.__piano.openSong('shchedryk', null, 'B', { from: 8, to: 12 }); });
await pg.waitForTimeout(500);
const row = await pg.$$eval('.seamrow button', (b) => b.map((x) => x.textContent));
ok(row.length >= 1 && /Into bar 10/.test(row[0]), 'the seam row offers the bars not joined yet: ' + JSON.stringify(row));
if (shots) await pg.screenshot({ path: `${shots}/mem-06-seam-row-${W}.png` });
await pg.click('.seamrow button');
await pg.waitForTimeout(400);
const dr = await pg.evaluate(() => { const P = window.__piano.state().sp; return P && { drill: !!P.drill, spot: P.drill && P.drill.spot.kind, from: P.from, to: P.to, win: P.win, fb: P.fb, hands: P.hands, mode: window.__piano.cfg().song.mode }; });
ok(dr && dr.drill && dr.spot === 'seam' && dr.win, 'the button starts the ladder in the smallest window: ' + JSON.stringify([dr && dr.win, dr && dr.fb]));
ok(await pg.$('.seamrow') === null, 'while the drill runs the row is gone');
if (shots) await pg.screenshot({ path: `${shots}/mem-07-seam-drill-${W}.png` });
await pg.evaluate(() => window.__piano.openSong('shchedryk', null, 'R', { from: 4, to: 8 }));
await pg.waitForTimeout(300);
ok(await pg.$('#nxslot') === null, 'right hand alone: no slot');

ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
await browser.close();
console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
process.exit(fails ? 1 : 0);
