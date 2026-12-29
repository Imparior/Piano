// Learn / Perform song screen (0.40.0, plan "Learn vs Perform" W2-E, mockup approved 2026-12-13 "Да да"):
// the two switches reach the four old modes, the bar map is coloured by status (dot = confirmed, ring = kept), a tap on a
// bar says why and offers one button, a Learn try ends with the short result block (this try, first / last, hardest spot,
// Again), a Perform try with nine separate numbers, the Progress panel folds and opens. Fake Web MIDI piano, a fixture
// history built with recordRun (e2e/lpfix.mjs).
// Run: python3 -m http.server 8123 & node e2e/lpscreen.mjs   (W=412|840|1280, SHOTS=dir, DSF=2)
import { createRequire } from 'module';
import { lpFixture } from './lpfix.mjs';
import { counts, framed, stageOf } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
    play: (list) => list.forEach((n) => { setTimeout(() => window.__fake.on(n.m), n.at - performance.now()); setTimeout(() => window.__fake.off(n.m), n.at + n.hold - performance.now()); }),
  };
};
const browser = await chromium.launch();
for (const W of process.env.W ? [+process.env.W] : [412, 840, 1280]) {
  const H = W < 600 ? 915 : W < 1000 ? 1000 : 900;
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
  await ctx.addInitScript(fakeMidi);
  const page = framed(await ctx.newPage());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = async (n, sel) => { if (!shots) return; if (sel) { const el = await page.$(sel); if (el) { await el.scrollIntoViewIfNeeded(); await sleep(150); } } await page.screenshot({ path: `${shots}/${n}-${W}.png` }); };
  const text = (sel) => page.textContent(sel).then((t) => (t || '').replace(/\s+/g, ' ').trim()).catch(() => '');
  const sp = () => page.evaluate(() => { const P = window.__piano.state().sp; return P && { mode: window.__piano.cfg().song.mode, from: P.from, to: P.to, hands: P.hands, idx: P.idx, n: P.steps.length, steps: P.steps.map((s) => s.ids), rs: P.rs, live: P.live, keys: P.keys.length }; });
  const press = async (ids, hold = 50) => { await page.evaluate((a) => a.forEach((m) => __fake.on(m)), ids); await sleep(hold); await page.evaluate((a) => a.forEach((m) => __fake.off(m)), ids); await sleep(30); };
  await page.goto(URL + '#/songs'); await sleep(600);
  ok((await page.evaluate(lpFixture, { now: Date.now() })) > 40, W + ': fixture history stored');
  await page.reload(); await sleep(700);
  await page.evaluate(() => { const c = window.__piano.cfg(); c.song.mode = 'notes'; c.song.lview = 'staff'; c.song.map = true; c.song.pp = false; c.song.tempo.shchedryk = 60; c.lat = { ms: 0 }; c.song.metro = true; window.__piano.openSong('shchedryk', null, 'B', { from: 16, to: 20 }); });
  await sleep(700);

  // ---------- the switches ----------
  ok((await stageOf(page)) === 'Practice' && (await text('#showSeg [aria-pressed=true]')) === 'Notes', W + ': opens in Practice + Notes (this range has finished tries)');
  ok((await page.$$eval('#modeSeg button', (a) => a.map((b) => b.textContent).join())) === 'Learn,Flow,Rhythm,Perform', W + ': the tabs Learn | Flow | Rhythm | Perform (0.103.0)');
  ok(/They wait for you/.test(await text('#sfb')), W + ': the line says that the notes wait: ' + (await text('#sfb')).slice(0, 60));
  const combos = [['#shMemory', 'recall', 'Practice', 'From memory'], ['#axPerform', 'perf', 'Perform', ''], ['#axRhythm', 'rhythm', 'Perform', ''], ['#axLearn', 'notes', 'Practice', 'Notes']];
  for (const [sel, mode, a, b] of combos) {
    await page.click(sel); await sleep(300);
    const s = await sp();
    ok(s.mode === mode && (await stageOf(page)) === a && ((await page.$('#showSeg [aria-pressed=true]')) ? await text('#showSeg [aria-pressed=true]') : '') === b, W + `: ${a} + ${b} = ${mode}`);
  }
  await page.evaluate(() => window.__piano.setRange(16, 20)); await sleep(300);

  // ---------- map ----------
  await page.click('#phBtn'); await sleep(300); // 0.103.0: the map stands in the plate of the bars
  const cells = await page.$$eval('#stripw .mgrid .mc', (a) => a.map((e) => ({ c: e.className, mark: e.querySelector('i') ? e.querySelector('i').className : '' })));
  ok(cells.length === 69, W + ': open map has a cell per bar: ' + cells.length);
  ok(cells[0].mark === 'ring' && cells[5].mark === 'dot', W + ': bars 1-4 kept after a break (ring), 5-8 confirmed (dot): ' + cells[0].mark + ' ' + cells[5].mark);
  ok(/\bw-notes\b/.test(cells[10].c) && /\bw-not-started\b/.test(cells[40].c) && /\bw-(learning|attention)\b/.test(cells[18].c), W + ': bar 11 notes learned, 41 not started, 19 learning or attention: ' + [cells[10].c, cells[40].c, cells[18].c].join(' | '));
  ok(/notes learned/.test(await text('#stripw .maph')) && /confirmed by Perform/.test(await text('#stripw .maph')), W + ': map summary: ' + (await text('#stripw .maph')));
  ok(/^\S/.test(await text('#path .spill')), W + ': status pill on the phrase: ' + (await text('#path .spill')));
  await shot('n1-learn-map');
  const att = cells.findIndex((c) => /\bw-attention\b/.test(c.c));
  const tap = att >= 0 ? att : 18;
  await page.click(`#stripw .mc[data-v="${tap}"]`); await sleep(250);
  ok(/Bar \d+ · /.test(await text('#stripw .mline2 .t')) && !!(await page.$('#stripw .mline2 [data-x=mgo]')), W + ': a tap on bar ' + (tap + 1) + ' says why with one button: ' + (await text('#stripw .mline2')));
  await shot('n2-tap-bar', '#stripw .mline2');
  if (att >= 0) {
    ok(/Practice bars/.test(await text('#stripw .mline2 [data-x=mgo]')), W + ': an attention bar is practised with the bar before it');
    await page.click('#stripw .mline2 [data-x=mgo]'); await sleep(400);
    const s = await sp();
    ok(s.from === att - 1 && s.to === att + 1 && s.mode === 'notes', W + ': opens the bar with the one before it in Learn: ' + JSON.stringify([s.from, s.to, s.mode]));
    await page.evaluate(() => window.__piano.setRange(16, 20)); await sleep(300);
  }
  // a confirmed bar offers a check in Perform
  await page.click('#stripw .mc[data-v="5"]'); await sleep(200);
  ok(/Check again/.test(await text('#stripw .mline2')) && /Passed in Perform/.test(await text('#stripw .mline2')), W + ': a confirmed bar: ' + (await text('#stripw .mline2')));
  await page.click('#stripw .mc[data-v="5"]'); await sleep(150);

  // ---------- a Learn try: result block ----------
  let s = await sp();
  for (let i = 0; i < s.n; i++) {
    if (i === 3) await press([s.steps[i][0] + 1]);
    await press(s.steps[i]);
  }
  await sleep(500);
  ok(!(await page.$('#lres')), W + ': no result card after a Learn try (Viktor 2026-12-18)');
  ok(!!(await page.$('#runBtn')), W + ': Restart stays in the controls');
  s = await sp();
  await press(s.steps[0]); await sleep(200);
  await page.click('#runBtn'); await sleep(200);

  // ---------- Progress panel ----------
  ok(/Progress/.test(await text('#ppan')) && !(await page.$('#ppan .ppb')), W + ': Progress panel folded: ' + (await text('#ppan')));
  await page.click('#ppan .pph'); await sleep(300);
  const pp = await text('#ppan');
  ok(/Status/.test(pp) && /Next:/.test(pp) && /Tries/.test(pp) && /Best 3 in a row/.test(pp) && /Confirmed tempo/.test(pp), W + ': panel: status, next rule, numbers');
  ok(/Where it goes wrong/.test(pp) && !!(await page.$('#ppan .pspot [data-x=dgo]')), W + ': trouble list with a practice button');
  ok(/After a break/.test(pp) && /first 3 \(after/.test(pp), W + ': after a break lines: ' + (pp.match(/After a break.{0,160}/) || [''])[0]);
  ok((await page.$$('#ppan .ptrend i')).length >= 6 && (await page.$$('#ppan .ptrend i.cold')).length >= 1, W + ': trend bars, a cold one lighter');
  ok(/By kind, last 5 tries: wrong notes/.test(pp), W + ': counts by kind');
  await shot('n4-panel', '#ppan');
  await page.click('#ppan .pph'); await sleep(200);

  // ---------- a Perform try (Perform + Notes = Rhythm) ----------
  await page.evaluate(() => { window.__piano.cfg().song.tempo.shchedryk = 90; window.__piano.setRange(16, 20); }); await sleep(200);
  await page.click('#axRhythm'); await sleep(300);
  ok((await sp()).mode === 'rhythm', W + ': the Rhythm tab');
  await page.click('#runBtn'); await sleep(300);
  await page.evaluate(() => {
    const P = window.__piano.state().sp, bm = P.bm, start = P.t0 + (P.lat || 0); // the first bar on the clock (count-in before it, 0.64.0)
    const bs = window.__piano.E.bars(P.song), b0 = bs[P.from].t;
    const list = P.notes.filter((n, i) => i !== 9).map((n) => ({ m: n.m, at: start + (n.t - b0) * bm + (n.h === 'L' ? 18 : 0), hold: Math.max(60, n.d * bm * 0.9) }));
    window.__fake.play(list);
  });
  for (let k = 0; k < 80 && (await sp()).rs !== 'done'; k++) await sleep(250);
  // 0.67.0 (Rhythm Trainer W2-E; Viktor 2026-12-17 no card after a try): Perform + Notes = the trainer's Guided stage: a short
  // line, the numbers in the Result sheet
  ok(!(await text('#sres')).trim() && /\d+ of \d+ (notes right|in time)/.test(await text('#sfb')), W + ': no card after the try, a short line: ' + (await text('#sfb')));
  await page.click('#sumBtns [data-act="rte"][data-x="res"]'); await sleep(250);
  const pr = await text('.rtres');
  ok(!!pr, W + ': Result sheet');
  for (const k of ['Notes', 'In time', 'Tempo', 'Hands together', 'Chord keys together', 'Held long enough', 'Stops', 'Slips']) ok(pr.includes(k), W + ': result tile ' + k);
  ok(/1 of 2 passes for Confirmed/.test(pr), W + ': passes for Confirmed: ' + (pr.match(/(Pass|Not yet).{0,60}/) || [''])[0]);
  ok(/1 missed/.test(pr) && !!(await page.$('.rtres svg.rttl')), W + ': the missed note in Notes, the timeline drawn');
  const lg = await page.evaluate(() => { const l = window.__piano.prog().log; return l[l.length - 1]; });
  ok(lg.mode === 'rhythm' && lg.pf && lg.pf.prob >= 1 && lg.pf.sync != null, W + ': the Rhythm try stores the Perform measures: ' + JSON.stringify(lg.pf));
  await shot('n5-perform-result', '.rtres');
  await page.evaluate(() => { window.__piano.state().sheet = null; });
  ok(!errors.length, W + ': no page errors ' + errors.join(' | '));
  await page.evaluate(() => { localStorage.clear(); });
  await ctx.close();
}
await browser.close();
console.log(fails ? fails + ' FAIL' : 'ALL PASS');
