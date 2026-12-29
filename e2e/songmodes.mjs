// Songs modes (0.16.0): Learn, Recall, Rhythm (start variant C), Performance, Next card, bar sheet, delay calibration.
// Fake Web MIDI piano, Galaxy Z Fold open size. Run: python3 -m http.server 8123 & node e2e/songmodes.mjs   (SHOTS=dir)
import { pickSong, songMore } from './ui.mjs';
import { createRequire } from 'module';
import { counts, framed, stageOf, tempoSheet } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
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
    // play notes [{ m, at (performance.now ms), hold }] on time
    play: (list) => list.forEach((n) => { setTimeout(() => window.__fake.on(n.m), n.at - performance.now()); setTimeout(() => window.__fake.off(n.m), n.at + n.hold - performance.now()); }),
  };
};

const browser = await chromium.launch();
const W = +(process.env.W || 832), H = +(process.env.H || 655);
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true, colorScheme: 'dark' });
await ctx.addInitScript(fakeMidi);
await ctx.addInitScript(() => { const k = 'piano.settings', s = JSON.parse(localStorage.getItem(k) || '{}'); if (!s.song || !s.song.sv) { s.song = Object.assign(s.song || {}, { lview: 'tl', cview: 'blank', view: 'tl', sv: 1 }); localStorage.setItem(k, JSON.stringify(s)); } }); // 0.26.0: this test checks the timeline / blank views (staff: e2e/staff.mjs)
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(URL + '#/songs');
await page.waitForTimeout(400);
const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${W}.png` }); };
const sleep = (ms) => page.waitForTimeout(ms);
const sp = () => page.evaluate(() => { const P = window.__piano.state().sp; return P && { idx: P.idx, n: P.steps.length, ids: P.steps[P.idx] && P.steps[P.idx].ids, from: P.from, to: P.to, hands: P.hands, fb: P.fb, rs: P.rs, rev: P.rev, help: P.help, nx: P.nx && { mode: P.nx.mode, from: P.nx.from, to: P.nx.to, hands: P.nx.hands, kind: P.nx.kind }, mode: window.__piano.cfg().song.mode }; });
const press = async (ids, hold = 40) => {
  await page.evaluate((a) => a.forEach((m) => __fake.on(m)), ids);
  await sleep(hold);
  await page.evaluate((a) => a.forEach((m) => __fake.off(m)), ids);
  await sleep(15);
};
const playRun = async () => { for (let k = 0; k < 300; k++) { const s = await sp(); if (!s.ids || s.rev) break; await press(s.ids); } };
const lastLog = () => page.evaluate(() => { const l = window.__piano.prog().log; return l[l.length - 1]; });
const text = (sel) => page.$eval(sel, (e) => e.textContent).catch(() => '');

// ---------- Songs list ----------
await pickSong(page, 'shchedryk');
ok((await page.$$('.sgrow .ribs')).length >= 4, 'every song row has a small bar strip');
ok(/Right hand \(11 patterns in 69 bars\)/.test(await text('.sgsum')), 'Shchedryk: 11 right-hand patterns in 69 bars');
// 0.61.0 (audit P2-8): one advice on the screen, the block Start lesson plays first; Continue keeps the old next step
ok(/^Next/.test(await text('.cardnx')) && /^New: bars/.test(await text('.cardnx .t')), 'one advice on the screen: the lesson, new material: ' + (await text('.cardnx')));
ok(/Performed/.test(await text('.dpane')) && /Not tried yet/.test(await text('.dpane')), 'Performance line on the song');
await shot('01-songs');

// ---------- Continue: Learn bar 1, the pattern that repeats ----------
await songMore(page, 'shchedryk');
ok(/Bar 1/.test(await text('#sheet [data-act=sg][data-x=go]')), 'Continue keeps the old next step (Learn bar 1) in its title');
await page.click('#sheet [data-act=sg][data-x=go]');
await sleep(300);
let s = await sp();
ok(s.mode === 'notes' && s.from === 0 && s.to === 1, 'Continue opens Learn on bar 1: ' + JSON.stringify(s));
ok((await stageOf(page)) === 'Explore', 'mode switch shows Explore on a new bar (0.45.0)');
ok(!(await page.locator('#stripw .mc').count()), 'the map waits in the plate of the bars (0.103.0)');
await page.click('#phBtn');
await sleep(200);
ok((await page.$$('#stripw .mgrid button.mc')).length >= 48, 'bar map on the song screen with tappable bars (0.40.0)');
ok(/^(Not started|Learning)/.test(await text('#path')), 'status pill (0.40.0): ' + (await text('#path')));
await playRun();
await sleep(1500);
await playRun();
await sleep(400);
s = await sp();
ok(!!s.nx, 'after two clean runs the Next card offers another step: ' + JSON.stringify(s.nx));
ok(!!(await page.$('#snext .nextc')), 'Next card on screen');
await shot('02-learn-next');
const before = await sp();
await page.click('#snext .nextc .btn.pri');
await sleep(300);
s = await sp();
ok(s.from === before.nx.from && s.to === before.nx.to && s.hands === before.nx.hands, 'Next card button opens that step: ' + JSON.stringify(s));

// ---------- bar sheet ----------
// 0.40.0: a tap on a bar of the map says why with one button; Details opens the bar sheet
await page.click('#stripw .mgrid .mc[data-v="6"]');
await sleep(200);
ok(/Bar 7 · /.test(await text('#stripw .mline2')), 'map: a tap on bar 7 gives its line: ' + (await text('#stripw .mline2')));
await page.click('#stripw .mline2 [data-x=bar]');
await sleep(200);
ok(/Bar 7/.test(await text('.sheet .h2')) && /Same as bars/.test(await text('.sheet')), 'bar sheet: bar 7 with its pattern and the bars that share it');
await shot('03-bar-sheet');
await page.click('.sheet [data-x=barloop]');
await sleep(250);
s = await sp();
ok(s.from === 5 && s.to === 7, 'Loop from the bar sheet: bars 6-7: ' + JSON.stringify([s.from, s.to]));

// ---------- Recall ----------
await page.evaluate(() => { window.__piano.cfg().song.tempo.shchedryk = 100; window.__piano.openSong('shchedryk', 0, 'R'); });
await sleep(250);
await page.evaluate((m) => window.__piano.songMode(m), 'recall');
await sleep(250);
ok(!!(await page.$('#tl .blank')) && !(await page.$('#tl .nb')), 'Recall: no timeline, a blank panel');
ok(/From memory/.test(await text('#tl')), 'Recall panel says From memory');
s = await sp();
await press([s.ids[0] + 1]);
ok(/^You played [A-G][♭♯]?\d \(red\) · not that note\. Play on; the list after the try shows it\./.test(await text('#sfb')), 'wrong key in Recall names the key played, not the note (0.28.0): ' + (await text('#sfb')));
await page.click('#hintBtn');
await sleep(100);
// the wrong key moved the run on (0.40.3): Hint shows the note that comes now
const hn = await page.evaluate(() => { const P = window.__piano.state().sp; return { m: P.steps[P.idx].ids[0] }; });
ok(/^[A-G][♭♯]?\d/.test((await text('#tl .blank .big.hint')).trim()), 'Hint shows the next note big: ' + (await text('#tl .blank .big.hint')));
ok(await page.evaluate((m) => { const k = document.querySelector(`#kbw [data-m="${m}"]`); return !!k && /rh/.test(k.getAttribute('class') || ''); }, hn.m), 'Hint lights the key');
await shot('04-recall-hint');
await playRun();
await sleep(200);
let lg = await lastLog();
ok(lg.mode === 'recall' && lg.hint === 1, 'run with a Hint is logged with hint: 1');
ok(/not counted/.test(await text('#sfb')), 'message: not counted');
ok(!!(await page.$('#tl .nb')) && !!(await page.$('#tl .nb.bad')), 'after the run the timeline returns with the wrong note marked');
await shot('05-recall-review');
// next key starts a new run; play it clean
const first = await page.evaluate(() => window.__piano.state().sp.steps[0].ids);
await press(first);
s = await sp();
ok(!s.rev && s.idx === 1 && !s.help, 'the next key starts a new Recall run and counts as its first note');
await playRun();
await sleep(200);
lg = await lastLog();
ok(lg.mode === 'recall' && !lg.hint && lg.errs === 0, 'clean Recall run logged without hint');
ok(/Clean from memory · (1 of 2|next: bars)/.test(await text('#sfb')), 'Clean from memory · 1 of 2: ' + (await text('#sfb')));
const bc = await page.evaluate(() => window.__piano.prog().songs.shchedryk.bars[0].R.c);
ok(bc && bc.clean === 1 && bc.runs === 1, 'per-bar Recall stats count only the clean run: ' + JSON.stringify(bc));

// ---------- Rhythm, start variant C ----------
await page.evaluate(() => { const c = window.__piano.cfg(); c.song.metro = true; c.lat = { ms: 0 }; c.song.tempo.shchedryk = 60; });
await page.evaluate((m) => window.__piano.songMode(m), 'rhythm');
await sleep(250);
ok(/Play with the click\. A big slip stops it/.test(await text('#sfb')), 'Rhythm idle text: ' + (await text('#sfb')));
await page.click('#runBtn');
await sleep(300);
s = await sp();
ok(s.rs === 'run' && !!(await page.$('#tl .ovl.cin .bts')), 'Start: count-in on the clock (0.64.0), overlay with beats');
await shot('06-rhythm-click');
// after the count-in: the first note 60 ms late (still on the beat), the rest exactly on the clock's grid
await page.evaluate(() => {
  const P = window.__piano.state().sp, bm = P.bm, lat = P.lat || 0;
  const list = P.T.states.map((x, i) => ({ m: x.n.m, at: x.at + lat + (i === 0 ? 60 : 0), hold: Math.max(60, x.n.d * bm * 0.9) }));
  window.__fake.play(list);
});
ok(/Count-in/.test(await text('#sfb')), 'count-in line: ' + (await text('#sfb')));
for (let k = 0; k < 160 && (await sp()).rs !== 'done'; k++) await sleep(250);
lg = await lastLog();
ok(lg.mode === 'rhythm' && lg.pass === true && lg.sc && lg.sc.on === 16 && lg.sc.total === 16, 'graded Rhythm pass logged: ' + JSON.stringify(lg.sc));
// 0.67.0 (Rhythm Trainer W2-E, Viktor 2026-12-17 no card after a try): one short line + Result sheet
ok(/^16 of 16 in time\./.test(await text('#sfb')) && (await page.evaluate(() => window.__piano.state().sp.rtj.pass)) && !(await text('#sres')).trim(), 'short line, no card: ' + (await text('#sfb')));
ok(/data-x="res"/.test(await page.evaluate(() => document.getElementById('sumBtns').innerHTML)), 'Result button on the line (no silent tempo jump: the bpm stays)');
await shot('07-rhythm-pass');

// ---------- Performance ----------
await page.evaluate(() => { window.__piano.cfg().song.tempo.shchedryk = 100; window.__piano.openSong('shchedryk', 0, 'B'); });
await sleep(250);
await page.evaluate((m) => window.__piano.songMode(m), 'perf');
await sleep(250);
s = await sp();
ok(s.from === 0 && s.to === 4 && s.hands === 'B', 'Performance takes the open bars with both hands: ' + JSON.stringify([s.from, s.to, s.hands]));
ok(/first try of the day is the one that counts/.test(await text('#sfb')), 'Performance idle panel says the next run is the first try today');
await page.click('#runBtn');
await sleep(300);
const playPerf = (skipBar) => page.evaluate((skip) => {
  const P = window.__piano.state().sp, bm = P.bm, start = P.t0 + (P.lat || 0); // the first bar on the clock (count-in before it)
  const bs = window.__piano.E.bars(P.song), b0 = bs[P.from].t;
  const list = P.notes.filter((n) => !(skip != null && n.t >= bs[skip].t - 1e-6 && n.t < bs[skip].t + bs[skip].len - 1e-6)).map((n) => ({ m: n.m, at: start + (n.t - b0) * bm + 5, hold: Math.max(60, n.d * bm * 0.9) }));
  window.__fake.play(list);
}, skipBar);
await playPerf(1);
await sleep(1500);
ok(!!(await page.$('#tl .blank .pips')) && (await page.$eval('#kbblk', (e) => e.hidden)), 'Performance running: Bar N of M with pips, no keyboard');
await shot('08-perf-running');
for (let k = 0; k < 120 && (await sp()).rs !== 'done'; k++) await sleep(250);
lg = await lastLog();
ok(lg.mode === 'perf' && lg.pass === false && lg.stops === 1, 'Performance with a silent bar: one stop, not passed: ' + JSON.stringify({ pass: lg.pass, stops: lg.stops, notes: lg.notes }));
ok(/Not yet/.test(await text('#sres .verdict')) && /First try today: counts as not yet/.test(await text('#sres')), 'result: Not yet, first try counts');
await shot('09-perf-stop');
await page.click('#runBtn');
await sleep(300);
await playPerf(null);
for (let k = 0; k < 120 && (await sp()).rs !== 'done'; k++) await sleep(250);
lg = await lastLog();
ok(lg.mode === 'perf' && lg.pass === true && lg.stops === 0 && lg.notes === 1, 'clean Performance passes: ' + JSON.stringify({ pass: lg.pass, stops: lg.stops, notes: lg.notes }));
ok(/Practice try/.test(await text('#sres .verdict')), 'a later try today is a practice run');
await shot('10-perf-practice');
await page.evaluate((m) => window.__piano.songMode(m), 'notes');
await sleep(200);
s = await sp();
ok(s.from === 0 && s.to === 4 && s.hands === 'B', 'leaving Performance brings back the bars that were open');

// ---------- Delay calibration ----------
await page.evaluate((m) => window.__piano.songMode(m), 'rhythm');
await sleep(200);
await tempoSheet(page); await page.click('[data-act=mt-cal]'); await sleep(200); await page.click('[data-act=sg][data-x=cal]');
await sleep(200);
ok(/0 of 8/.test(await text('.sheet .cal')), 'calibration sheet counts taps');
await page.evaluate(() => { const c = window.__piano.cal(); window.__fake.play(c.clicks.map((t, i) => ({ m: 60, at: t + 40 + (i % 2 ? 6 : -6), hold: 80 }))); });
await sleep(6500);
ok(/(3[8-9]|4[0-2]) ms/.test(await text('.sheet .cal')) && Math.abs((await page.evaluate(() => window.__piano.cfg().lat.ms)) - 40) <= 2, 'calibration: 40 ms saved for the device: ' + (await text('.sheet .cal')));
await shot('11-calibration');
await page.click('.sheet [data-act=sheet]');
await sleep(150);
await tempoSheet(page);
ok(/Phone (3[8-9]|4[0-2]) ms/.test(await text('.ms-r:has([data-act=mt-cal])')), 'Tempo and click shows the new delay: ' + (await text('.ms-r:has([data-act=mt-cal])')));
await tempoSheet(page, false);

ok(errors.length === 0, 'no page errors: ' + errors.join(' | '));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
