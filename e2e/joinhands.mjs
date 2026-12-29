// Join hands (0.47.0, practice upgrade thread F): the app sounds one hand while the user plays the other (free tempo and in
// time), the six steps of the panel, pieces by beat / bar / two bars with 2 clean tries each, run field `join`, the app's
// notes never in the keys log. Fake Roland: the output records every note the app sends.
// Run: python3 -m http.server 8123 & node e2e/joinhands.mjs   (SHOTS=dir screenshots, W=width)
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
  window.__out = [];
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: (d) => { window.__out.push([performance.now(), d[0] & 0xf0, d[1]]); } };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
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
const sp = () => page.evaluate(() => { const P = window.__piano.state().sp; return P && { idx: P.idx, n: P.steps.length, ids: P.steps[P.idx] && P.steps[P.idx].ids, beats: P.steps.map((s) => s.t), from: P.from, to: P.to, win: P.win, hands: P.hands, join: P.join, jn: P.jn && { id: P.jn.id, i: P.jn.i, n: P.jn.seq.length, clean: P.jn.clean }, done: P.m && P.m.done, live: P.live, rs: P.rs, apn: P.ap ? P.ap.notes.map((n) => [n.t, n.m]) : null, keys: P.keys.map((k) => k[1]) }; });
const press = async (ids, gap = 40) => { await page.evaluate((a) => a.forEach((m) => __fake.on(m)), ids); await sleep(gap); await page.evaluate((a) => a.forEach((m) => __fake.off(m)), ids); await sleep(30); };
const playRun = async (gap = 160) => { await sleep(1500); for (let k = 0; k < 80; k++) { const s = await sp(); if (!s || !s.ids || s.done) break; await press(s.ids); await sleep(gap); } };
const sent = () => page.evaluate(() => window.__out.filter((x) => x[1] === 0x90).map((x) => [Math.round(x[0]), x[2]]));
const clearOut = () => page.evaluate(() => { window.__out.length = 0; });
const log = () => page.evaluate(() => window.__piano.prog().log.map((e) => ({ hands: e.hands, mode: e.mode, join: e.join, win: e.win, range: e.range, ab: e.ab || 0, errs: e.errs, keys: (e.keys || []).map((k) => k[1]) })));
const click = async (sel) => { await page.click(sel); await sleep(120); };

// 1. Shchedryk bars 21-24, Learn, both hands. The panel is there with 6 steps and the first one suggested.
await page.evaluate(() => window.__piano.openSong('shchedryk', 0, 'B', { mode: 'notes', from: 20, to: 24 }));
await sleep(500);
ok(await page.$('.jnbar [data-act=jn-open]') !== null, 'Join hands button on the song screen');
await click('[data-act=jn-open]');
const names = await page.$$eval('.jngrid .jnb .l', (b) => b.map((x) => x.textContent.trim()));
ok(names.length === 6 && /Suggested/.test(names[0]), 'six steps, the first suggested: ' + JSON.stringify(names));
if (shots) await page.screenshot({ path: shots + '/join-panel-' + W + '.png' });

// 2. You right + app left: hands R, join appL, the app has the left hand's notes
await click('[data-v=right]');
let s = await sp();
ok(s.hands === 'R' && s.join === 'appL' && s.jn && s.jn.id === 'right', 'step 1: hands R, join appL: ' + JSON.stringify([s.hands, s.join, s.jn]));
const lh = await page.evaluate(() => window.__piano.E.sliceNotes(window.__piano.state().sp.song, 20, 24, 'L').length);
ok(s.apn && s.apn.length === lh && lh > 0, 'the app holds all ' + lh + ' left-hand notes of bars 21-24: ' + (s.apn && s.apn.length));
const rhKeys = await page.evaluate(() => window.__piano.E.sliceNotes(window.__piano.state().sp.song, 20, 24, 'R').map((n) => n.m));
// the first step is the first RH onset: LH note with the same onset sounds with it
await clearOut();
const t0 = await page.evaluate(() => performance.now());
await playRun(160);
await sleep(900);
const out = await sent();
const lhM = await page.evaluate(() => window.__piano.E.sliceNotes(window.__piano.state().sp.song, 20, 24, 'L').map((n) => n.m));
ok(out.length > 0 && out.every(([, m]) => lhM.includes(m)), 'the app sounded only left-hand keys (' + out.length + ' notes)');
const L = await log();
const run1 = L.find((e) => e.mode === 'notes' && e.hands === 'R');
ok(run1 && run1.join === 'appL', 'the run is logged with join appL, hands R: ' + JSON.stringify(run1 && [run1.hands, run1.join, run1.errs]));
ok(run1 && run1.keys.every((m) => rhKeys.includes(m)), "the app's notes are not in the keys log");
ok(run1 && run1.errs === 0, 'the run was clean');
const st = await page.evaluate(() => { const b = document.getElementById('jnst'); return b && b.textContent; });
ok(/You right \+ app left/.test(st || '') && /app sounds the left hand/.test(st || ''), 'status line: ' + st);

// 3. two clean tries mark the step done; the panel suggests the next one
await sleep(1600);
await playRun(120);
await sleep(300);
await click('[data-act=jn-open]');
const names2 = await page.$$eval('.jngrid .jnb', (b) => b.map((x) => x.textContent.trim()));
ok(/Suggested/.test(names2[1]), 'after 2 clean tries the second step is suggested: ' + JSON.stringify(names2.map((x) => x.slice(0, 40))));

// 4. Both hands, beat by beat: a one-beat window, 2 clean tries move to the next beat
await click('[data-v=beat]');
s = await sp();
ok(s.hands === 'B' && s.join === null && s.jn.id === 'beat' && s.jn.n > 4 && s.win && s.win[1] - s.win[0] <= 1.0001, 'beat step: window of one beat, ' + s.jn.n + ' pieces: ' + JSON.stringify([s.hands, s.win, s.jn]));
const w0 = s.win;
await playRun(100);
await sleep(1600);
s = await sp();
ok(s.jn && s.jn.i === 0 && s.jn.clean === 1, 'one clean try: still the same beat: ' + JSON.stringify(s.jn));
await playRun(100);
await sleep(1500);
s = await sp();
ok(s.jn && s.jn.i === 1 && JSON.stringify(s.win) !== JSON.stringify(w0), 'two clean tries: next beat ' + JSON.stringify(s.win));
// a wrong key resets the count: first step right, then a wrong key, then the rest
await sleep(1500);
await press((await sp()).ids);
await page.evaluate(() => { __fake.on(40); }); await sleep(60); await page.evaluate(() => { __fake.off(40); });
for (let k = 0; k < 40; k++) { const q = await sp(); if (!q.ids || q.done) break; await press(q.ids); await sleep(100); }
await sleep(300);
s = await sp();
ok(s.jn && s.jn.clean === 0 && s.jn.i === 1, 'a wrong key: the clean count starts again: ' + JSON.stringify(s.jn));

// 5. Bar by bar and two bars: ordinary both-hands ranges, no window
await click('[data-act=jn-open]');
await click('[data-v=two]');
s = await sp();
ok(s.hands === 'B' && !s.win && s.to - s.from === 2 && s.jn.n === 3, 'two bars: bars ' + (s.from + 1) + '-' + s.to + ', 3 pieces');
await click('[data-act=jn-open]');
await click('[data-v=whole]');
s = await sp();
ok(!s.win && s.from === 20 && s.to === 24 && s.jn.n === 1, 'whole fragment: bars 21-24');

// 6. Other bars end the step: the app plays nothing
await click('[data-act=jn-open]');
await click('[data-v=left]');
s = await sp();
ok(s.hands === 'L' && s.join === 'appR', 'step 2: you left + app right');
await page.evaluate(() => window.__piano.setRange(22, 24));
await sleep(200);
s = await sp();
ok(s.join === null && s.jn === null, 'another range ends the join step');

// 7. In time: Rhythm with the app's left hand sounding on the click clock
await page.evaluate(() => window.__piano.openSong('shchedryk', 0, 'B', { mode: 'rhythm', from: 20, to: 22 }));
await sleep(500);
await click('[data-act=jn-open]');
await click('[data-v=right]');
await page.evaluate(() => { const A = window.__piano; A.state().sp; });
const beatMs = await page.evaluate(() => window.__piano.E.beatLen ? 0 : 0) || 0;
await clearOut();
await page.evaluate(() => window.__piano.rhythmStart());
await sleep(100);
s = await sp();
const first = await page.evaluate(() => window.__piano.state().sp.notes.filter((n) => n.t === window.__piano.state().sp.wt || n.t <= window.__piano.state().sp.wt).map((n) => n.m));
await page.evaluate((m) => m.forEach((x) => __fake.on(x)), first);
const tKey = await page.evaluate(() => performance.now());
await sleep(40);
await page.evaluate((m) => m.forEach((x) => __fake.off(x)), first);
const bm = await page.evaluate(() => window.__piano.state().sp.bm);
await sleep(Math.round(bm * 6) + 200);
const out2 = await sent();
const apn = await page.evaluate(() => window.__piano.state().sp.ap.notes.map((n) => [n.t, n.m]));
const wt = await page.evaluate(() => window.__piano.state().sp.wt);
const want = apn.filter(([t]) => t >= wt - 1e-6);
ok(out2.length >= 3, 'in time: the app sounded ' + out2.length + ' notes on the clock');
if (out2.length >= 3 && want.length >= 3) {
  const a = out2[2][0] - out2[0][0], b = (want[2][0] - want[0][0]) * bm;
  ok(Math.abs(a - b) < 60, 'spacing of the app notes follows the click: ' + a + ' ms vs ' + Math.round(b) + ' ms');
}
ok(out2.length && Math.abs(out2[0][0] - tKey) < 150, 'the app starts with the first user note: ' + Math.round(out2[0] ? out2[0][0] - tKey : -1) + ' ms');

// 8. Listen plays both hands in a join step
await page.evaluate(() => window.__piano.openSong('shchedryk', 0, 'B', { mode: 'notes', from: 20, to: 22 }));
await sleep(400);
await click('[data-act=jn-open]');
await click('[data-v=right]');
await clearOut();
await click('#lsBtn');
await sleep(1500);
const ls = await sent();
const bothM = await page.evaluate(() => window.__piano.E.sliceNotes(window.__piano.state().sp.song, 20, 22, 'B').map((n) => n.m));
const lhs2 = await page.evaluate(() => window.__piano.E.sliceNotes(window.__piano.state().sp.song, 20, 22, 'L').map((n) => n.m));
ok(ls.some(([, m]) => !lhs2.includes(m)) && ls.length > 0, 'Listen plays the right hand as well');
if (shots) await page.screenshot({ path: shots + '/join-step-' + W + '.png' });
ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
await browser.close();
console.log(fails ? fails + ' FAILED' : 'all passed');
process.exit(fails ? 1 : 0);
