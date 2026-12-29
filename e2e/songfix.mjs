// Song screen fixes of 0.23.0 (thread "Finish Songs fixes"): regression checks for the code review lines 201, 203/259,
// 204, 205, 258, 263, 264, 265, 266, 267, 269/281, plus the back-to-memory and tempo rules found by playing.
// Fake Web MIDI piano, Galaxy Z Fold open size, dark. Run: python3 -m http.server 8123 & node e2e/songfix.mjs
import { createRequire } from 'module';
import { framed, tempoSheet } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };

const fakeMidi = () => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map(), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  navigator.permissions.query = async () => ({ state: 'granted' });
  window.__fake = {
    on: (m, v = 80) => input.onmidimessage && input.onmidimessage({ data: [0x90, m, v], timeStamp: performance.now() }),
    off: (m) => input.onmidimessage && input.onmidimessage({ data: [0x80, m, 0], timeStamp: performance.now() }),
  };
  // count the clicks the app schedules and the ones it stops
  window.__osc = { made: 0, stopped: 0 };
  const AC = window.AudioContext;
  if (AC) {
    const mk = AC.prototype.createOscillator;
    AC.prototype.createOscillator = function () { window.__osc.made++; const o = mk.call(this); const st = o.stop.bind(o); let n = 0; o.stop = (...a) => { if (++n > 1) window.__osc.stopped++; return st(...a); }; return o; };
  }
};

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 832, height: 655 }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
await ctx.addInitScript(fakeMidi);
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(URL + '#/songs');
await page.waitForTimeout(400);
const sleep = (ms) => page.waitForTimeout(ms);
const sp = () => page.evaluate(() => { const A = window.__piano, P = A.state().sp; return P && { idx: P.idx, n: P.steps.length, ids: P.steps[P.idx] && P.steps[P.idx].ids, first: P.steps[0] && P.steps[0].ids, from: P.from, to: P.to, hands: P.hands, rs: P.rs, rn: P.rn, rev: P.rev, help: P.help, done: P.m && P.m.done, live: P.live, fb: P.fb, loop: P.loop, nx: P.nx && { mode: P.nx.mode, from: P.nx.from, to: P.nx.to, hands: P.nx.hands, kind: P.nx.kind }, mode: (P.o || A.cfg().song).mode, sec: P.sec }; });
const press = async (ids, hold = 40) => { await page.evaluate((a) => a.forEach((m) => __fake.on(m)), ids); await sleep(hold); await page.evaluate((a) => a.forEach((m) => __fake.off(m)), ids); await sleep(15); };
const playRun = async () => { for (let k = 0; k < 300; k++) { const s = await sp(); if (!s.ids || s.done) break; await press(s.ids); } };
const logs = () => page.evaluate(() => window.__piano.prog().log.length);
const lastLog = () => page.evaluate(() => { const l = window.__piano.prog().log; return l[l.length - 1]; });
const text = (sel) => page.$eval(sel, (e) => e.textContent).catch(() => '');
const click = (sel) => page.evaluate((s) => document.querySelector(s).click(), sel);
const fresh = async () => { await page.evaluate(() => { localStorage.clear(); }); await page.reload(); await sleep(400); };

// ---------- 203 / 259: the first note right after a clean Learn run starts the next run and counts ----------
await page.evaluate(() => { window.__piano.cfg().song.mode = 'notes'; window.__piano.openSong('ode', 0, 'R'); });
await sleep(250);
await playRun();
let s = await sp();
ok(s.done && /^Clean, no stops\. /.test(s.fb), 'Learn run clean: ' + s.fb);
let n0 = await logs();
await press(s.first); // at once, well before the 1.3 s restart
s = await sp();
ok(s.idx === 1 && !s.done, 'the first note right after the run starts the next run at once (idx 1): ' + JSON.stringify([s.idx, s.done]));
ok(/^Clean, no stops\. /.test(await text('#sfb')), 'the line about the run that just ended stays a moment: ' + (await text('#sfb')));
await playRun();
s = await sp();
ok(/^Clean, no stops, 2 in a row\. /.test(s.fb), 'the second run, started by that key, is clean (no wrong keys against note 1): ' + s.fb);
ok((await logs()) === n0 + 1, 'the second run is logged once');
// a key that is not the first note does not start a run
await press([s.first[0] + 1]);
s = await sp();
ok(s.done, 'another key after the run does not start a run');
await sleep(1500);
s = await sp();
ok(!s.done && s.idx === 0, 'the run restarts by itself after a moment');

// ---------- 258: Listen during the Recall review makes the next run help ----------
await page.evaluate((m) => window.__piano.songMode(m), 'recall');
await sleep(250);
await playRun();
s = await sp();
ok(s.rev && s.done, 'Recall run done, its review on screen');
await click('[data-act=song-listen]');
await sleep(150);
ok(/next try is kept but does not count/.test(await text('#sfb')), 'Listen during the review says the next run does not count: ' + (await text('#sfb')));
await click('[data-act=song-listen]'); // stop it
await sleep(100);
await press(s.first);
s = await sp();
ok(s.help && s.idx === 1, 'the next run is help: ' + JSON.stringify([s.help, s.idx]));
await playRun();
let lg = await lastLog();
ok(lg.mode === 'recall' && lg.hint === 1, 'that run is logged with hint: 1');
await press((await sp()).first);
s = await sp();
ok(!s.help, 'the run after it counts again');

// ---------- 264: a key under the "what next" sheet of a session does not reach the closed run ----------
await page.evaluate(() => { const S = window.__piano.state(); S.ses.on = true; S.ses.wait = true; S.sheet = 'lesnext'; });
const before = await sp();
n0 = await logs();
await press(before.ids || before.first);
s = await sp();
ok(s.idx === before.idx && (await logs()) === n0, 'key under the lesnext sheet ignored');
await page.evaluate(() => { const S = window.__piano.state(); S.ses.on = false; S.ses.wait = false; S.sheet = null; });

// ---------- 201: Performance opened with bars (a session block, Continue) keeps them and their hands ----------
await page.evaluate(() => window.__piano.openSong('shchedryk', null, 'B', { from: 0, to: 8, mode: 'perf' }));
await sleep(250);
s = await sp();
ok(s.mode === 'perf' && s.from === 0 && s.to === 8 && s.hands === 'B' && s.sec && s.sec.from === 0 && s.sec.to === 8, 'Performance keeps the bars it was opened with (1-8, both hands): ' + JSON.stringify([s.from, s.to, s.hands, s.sec]));
await page.evaluate(() => window.__piano.openSong('shchedryk', null, 'R', { from: 4, to: 8, mode: 'perf' }));
await sleep(200);
s = await sp();
ok(s.from === 4 && s.to === 8 && s.hands === 'R', 'and one hand when the step is one hand: ' + JSON.stringify([s.from, s.to, s.hands]));

// ---------- 204: the Timeline / Blank switch of a block's own settings is the one drawn ----------
await page.evaluate(() => { const c = window.__piano.cfg(); c.song.view = 'tl'; window.__piano.openSong('ode', null, 'R', { from: 0, to: 4, mode: 'rhythm' }); });
await sleep(250);
await click('[data-act=sg][data-x=view][data-v=blank]');
await sleep(200);
const vw = await page.evaluate(() => { const P = window.__piano.state().sp; return { o: P.o && P.o.view, cfg: window.__piano.cfg().song.view, pressed: (document.querySelector('[data-x=view][aria-pressed=true]') || {}).dataset }; });
ok(vw.o === 'blank' && vw.cfg === 'tl' && vw.pressed && vw.pressed.v === 'blank', 'Blank switch writes the open settings and shows pressed: ' + JSON.stringify(vw));

// ---------- 266 + loop tempo: the ladder raises the slider and the label; going back from a loop restores the tempo ----------
await fresh();
await page.evaluate(() => { const c = window.__piano.cfg(); c.song.mode = 'rhythm'; c.song.metro = false; c.lat = { ms: 0 }; c.song.tempo.ode = 60; window.__piano.openSong('ode', 0, 'R'); window.__piano.setRange(0, 2); });
await sleep(250);
// play bars 1-2 on time twice at 60 %: the ladder goes to 70 %
const rhythmRun = async (skip = -1) => {
  await click('#runBtn');
  await sleep(150);
  await page.evaluate((skip) => {
    const A = window.__piano, P = A.state().sp, s = P.song, bm = 60000 / ((s.bpm * A.cfg().song.tempo[s.id]) / 100), t0 = performance.now() + 200;
    P.notes.forEach((n, i) => { if (i === skip) return; const at = t0 + (n.t - P.wt) * bm; setTimeout(() => __fake.on(n.m), at - performance.now()); setTimeout(() => __fake.off(n.m), at + Math.max(60, n.d * bm * 0.9) - performance.now()); });
  }, skip);
  for (let k = 0; k < 300 && (await sp()).rs !== 'done'; k++) await sleep(100);
  await sleep(150);
};
await rhythmRun();
await rhythmRun();
const tp = await page.evaluate(() => ({ set: window.__piano.cfg().song.tempo.ode, label: document.getElementById('tpb').textContent }));
// Rhythm Trainer plan W1 B (F11): the tempo is never raised behind his back; after 3 clean runs a tempo offer asks (+4 bpm)
ok(tp.set === 60 && tp.label === '60', 'two passes at 60 %: the tempo stays (no silent +10 %): ' + JSON.stringify(tp));
await rhythmRun();
const offer = await page.$('#sumBtns [data-act=song-tempo-to]'); // 0.67.0: the offer is a button on the short line, its why in the Result sheet
ok(!!offer && /Try 64 bpm/.test(await offer.textContent()) && /3 clean tries in a row at 60 bpm/.test(await page.evaluate(() => window.__piano.state().sp.rtj.offer.why)), 'three clean runs: an offer "Try 64 bpm": ' + (offer ? await offer.textContent() : 'none'));
if (offer) await offer.click();
await sleep(200);
const tp2 = await page.evaluate(() => ({ set: window.__piano.cfg().song.tempo.ode, label: document.getElementById('tpb').textContent }));
ok(tp2.set === 64 && tp2.label === '64', 'one tap takes the offer: ' + JSON.stringify(tp2));
// one missed note still passes (Viktor 2026-12-11)
await rhythmRun(3);
{ const m = (await text('#sfb')).match(/^(\d+) of (\d+) notes right\./); ok(!!m && +m[1] === +m[2] - 1 && (await page.evaluate(() => window.__piano.state().sp.rtj.pass)), 'a run with one missed note passes: ' + (await text('#sfb'))); }
// a loop raises its own ladder; Back restores the tempo the bars were played at
await page.evaluate(() => window.__piano.setRange(1, 2, { from: 0, to: 2, hands: 'R', tempo: 70 }));
await page.evaluate(() => { window.__piano.cfg().song.tempo.ode = 90; });
await page.evaluate(() => { const b = document.createElement('button'); b.dataset.act = 'song-unloop'; b.id = 'tmpUnloop'; document.body.appendChild(b); b.click(); b.remove(); });
await sleep(200);
s = await sp();
ok(s.from === 0 && s.to === 2 && (await page.evaluate(() => window.__piano.cfg().song.tempo.ode)) === 70, 'Back from the loop: bars 1-2 at the tempo they were played at (70 %)');

// ---------- 205: a stop in Performance loops from memory, then goes back to Performance ----------
await fresh();
await page.evaluate(() => { const c = window.__piano.cfg(); c.song.metro = false; c.lat = { ms: 0 }; c.song.tempo.ode = 100; window.__piano.openSong('ode', null, 'R', { from: 0, to: 4, mode: 'perf' }); });
await sleep(250);
await click('#runBtn');
await sleep(150);
// play bars 1-2, stop for 3 beats in bar 3, then go on
await page.evaluate(() => {
  const A = window.__piano, P = A.state().sp, s = P.song, bm = 60000 / s.bpm, t0 = performance.now() + 200;
  P.notes.forEach((n) => { const late = n.t - P.wt >= 8 && n.t - P.wt < 11; if (late) return; const at = t0 + (n.t - P.wt) * bm; setTimeout(() => __fake.on(n.m), at - performance.now()); setTimeout(() => __fake.off(n.m), at + Math.max(60, n.d * bm * 0.9) - performance.now()); });
});
for (let k = 0; k < 150 && (await sp()).rs !== 'done'; k++) await sleep(100);
await sleep(200);
s = await sp();
ok(s.nx && s.nx.kind === 'loop' && s.nx.mode === 'c', 'a stop in Performance: the Next card loops it from memory: ' + JSON.stringify(s.nx));
if (s.nx) {
  await click('#snext .btn.pri');
  await sleep(250);
  s = await sp();
  ok(s.mode === 'recall' && s.loop && s.loop.mode === 'perf', 'the loop is played from memory and remembers Performance: ' + JSON.stringify([s.mode, s.loop]));
  for (let r = 0; r < 2; r++) { await press((await sp()).first); await playRun(); await sleep(100); }
  s = await sp();
  ok(s.nx && s.nx.kind === 'back' && /back to Performance/.test(await text('#snext')), 'two clean: back to Performance: ' + (await text('#snext')).slice(0, 90));
  await click('#snext .btn.pri');
  await sleep(250);
  s = await sp();
  ok(s.mode === 'perf' && s.from === 0 && s.to === 4, 'back in Performance, bars 1-4: ' + JSON.stringify([s.mode, s.from, s.to]));
}

// ---------- a loop from memory that misses three times in a row goes to Learn, then from memory again ----------
await fresh();
await page.evaluate(() => { window.__piano.cfg().song.mode = 'recall'; window.__piano.openSong('ode', 0, 'R'); window.__piano.setRange(0, 2, { from: 0, to: 4, hands: 'R' }); });
await sleep(250);
for (let r = 0; r < 3; r++) {
  const q = await sp();
  if (q.done) await press(q.first);
  const w = await sp();
  await press([w.ids[0] + 1]);
  await playRun();
  await sleep(80);
}
s = await sp();
ok(s.nx && s.nx.mode === 'n' && s.nx.from === 0 && s.nx.to === 2 && /Three misses in a row from memory/.test(await text('#snext')), 'three misses in the loop: Learn for its bars: ' + (await text('#snext')).slice(0, 100));
await click('#snext .btn.pri');
await sleep(250);
s = await sp();
ok(s.mode === 'notes' && s.from === 0 && s.to === 2 && s.loop && s.loop.from === 0 && s.loop.to === 4, 'Learn bars 1-2, the way back to bars 1-4 kept: ' + JSON.stringify([s.mode, s.loop]));
await playRun();
await sleep(100);
s = await sp();
ok(s.nx && s.nx.mode === 'c' && /from memory again/.test(await text('#snext')), 'one clean Learn run: from memory again: ' + (await text('#snext')).slice(0, 100));
await click('#snext .btn.pri');
await sleep(250);
s = await sp();
ok(s.mode === 'recall' && s.from === 0 && s.to === 2 && s.loop && s.loop.to === 4 && !s.loop.relearn, 'back in the loop from memory: ' + JSON.stringify([s.mode, s.loop]));
for (let r = 0; r < 2; r++) { await press((await sp()).first); await playRun(); await sleep(80); }
ok(/Back to bars 1–4/.test(await text('#snext')), 'two clean: back to bars 1-4');

// ---------- 265: switching the left hand during a Recall run logs that run in Recall first ----------
await fresh();
await page.evaluate(() => { window.__piano.cfg().song.mode = 'recall'; window.__piano.openSong('ode', 0, 'B'); });
await sleep(250);
s = await sp();
await press(s.ids);
await press([s.ids[0] + 1]); // a wrong key: the run is a failed attempt
n0 = await logs();
await page.evaluate(() => { const b = document.createElement('button'); b.dataset.act = 'sg'; b.dataset.x = 'puse'; b.dataset.v = 'fifth'; document.body.appendChild(b); b.click(); b.remove(); });
await sleep(250);
lg = await page.evaluate((n) => window.__piano.prog().log[n], n0);
ok(lg && lg.mode === 'recall' && lg.ab === 1 && lg.song === 'ode', 'the run is logged as broken off in Recall, under the old pattern: ' + JSON.stringify(lg && [lg.mode, lg.ab, lg.song]));
s = await sp();
ok(s.mode === 'notes' && s.hands === 'L' && (await page.evaluate(() => window.__piano.state().sp.song.id)) === 'ode~fifth', 'a new left hand opens in Learn, left hand alone: ' + JSON.stringify([s.mode, s.hands]));

// ---------- 267: hold time of a key in Rhythm is measured on the same clock as the press ----------
await fresh();
await page.evaluate(() => { const c = window.__piano.cfg(); c.song.mode = 'rhythm'; c.song.metro = false; c.lat = { ms: 120, t: Date.now() }; c.song.tempo.ode = 60; window.__piano.openSong('ode', 0, 'R'); });
await sleep(250);
await click('#runBtn');
await sleep(150);
const f = await page.evaluate(() => window.__piano.state().sp.notes[0].m);
await page.evaluate((m) => __fake.on(m), f);
await sleep(400);
await page.evaluate((m) => __fake.off(m), f);
await sleep(50);
const hold = await page.evaluate(() => window.__piano.state().sp.keys[0][3]);
ok(hold >= 370 && hold <= 470, 'a key held 400 ms is stored as about 400 ms with a 120 ms delay set: ' + hold);
await click('#runBtn'); // stop

// ---------- 263: closing the delay calibration silences the clicks still to come ----------
await page.evaluate(() => { window.__osc.made = 0; window.__osc.stopped = 0; });
await tempoSheet(page); await page.click('[data-act=mt-cal]'); await sleep(200); await page.click('[data-act=sg][data-x=cal]');
await sleep(1500);
const made = await page.evaluate(() => window.__osc.made);
await click('[data-act=sg][data-x=calstop]');
await sleep(1500);
const st2 = await page.evaluate(() => window.__osc);
// 0.64.0: the clicks come from the clock 200 ms ahead; Cancel stops the clock, nothing more is made
ok(made >= 1 && st2.made === made && (await page.evaluate(() => !window.__tr.current())), 'Cancel stops the calibration clicks still to come: ' + JSON.stringify({ made, ...st2 }));

// ---------- 269 / 281: the Learn metronome schedules nothing while the app is hidden, and clicks again on return ----------
await page.evaluate(() => { const c = window.__piano.cfg(); c.song.mode = 'notes'; c.song.metro = true; window.__piano.openSong('ode', 0, 'R'); });
await sleep(400);
await page.evaluate(() => { window.__osc.made = 0; Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); });
await sleep(1500);
const hid = await page.evaluate(() => window.__osc.made);
await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); window.__osc.made = 0; });
await sleep(1500);
const back = await page.evaluate(() => window.__osc.made);
ok(hid === 0 && back >= 2, 'metronome while hidden: ' + hid + ' clicks; back: ' + back + ' clicks');

ok(!errors.length, 'no page errors: ' + errors.join(' | '));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
