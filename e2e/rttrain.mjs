// Rhythm Trainer Along / Guided / Alone + result (0.67.0, plan 2026-12-18 stage W2-E). Fake MIDI keys at known times on
// Shchedryk: Guided pass -> one short line + Result sheet (numbers apart, timeline); Learning stop after two missed onsets,
// any key -> one bar counted in from that bar, the rest played -> window run; Performance never stops; Along: the app's
// hand on the clock, the fade after a clean pass, App both = help (hint); Alone without the click: no clicks, judged at his
// own tempo; Alone without the staff = blank; two clean runs offer the next help. Fold 832x655 (W, H to change).
// Run: python3 -m http.server 8123 & node e2e/rttrain.mjs
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const W = +(process.env.W || 832), H = +(process.env.H || 655);
let fails = 0;
let st, rec;
const RUN = (k) => !process.env.ONLY || process.env.ONLY.split(',').includes(String(k));
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };

const fakeMidi = () => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const sent = [];
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: (d, t) => sent.push([[...d], t ?? performance.now()]) };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  navigator.permissions.query = async () => ({ state: 'granted' });
  window.__fake = {
    sent,
    on: (m, v = 80, t) => input.onmidimessage && input.onmidimessage({ data: [0x90, m, v], timeStamp: t ?? performance.now() }),
    off: (m, t) => input.onmidimessage && input.onmidimessage({ data: [0x80, m, 0], timeStamp: t ?? performance.now() }),
  };
  window.__starts = [];
  const AC = window.AudioContext, mk = AC.prototype.createOscillator;
  AC.prototype.createOscillator = function () { const o = mk.call(this), st = o.start.bind(o); o.start = (t = 0) => { window.__starts.push({ t, f: o.frequency.value }); return st(t); }; return o; };
};

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
await ctx.addInitScript(fakeMidi);
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.stack.split('\n').slice(0,4).join(' ')));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(URL + '#/songs');
await page.waitForTimeout(500);
const sleep = (ms) => page.waitForTimeout(ms);

// plays every note of the run whose onset index is not in `skip`, at its time (x `pace`: 1.1 = 10 % faster), held 80 %
const playRun = (skip = [], pace = 1, from = 0) => page.evaluate(([skip, pace, from]) => new Promise((done) => {
  const P = window.__piano.state().sp, F = window.__fake;
  const ts = [...new Set(P.notes.map((n) => Math.round(n.t * 48)))].sort((a, b) => a - b);
  const t0 = P.t0 + (P.tFirst - P.t0) * (1 - 1 / pace);
  let last = 0;
  for (const n of P.notes) {
    const k = ts.indexOf(Math.round(n.t * 48));
    if (skip.includes(k) || k < from) continue;
    const at = P.t0 + ((n.t - window.__piano.state().sp.notes[0].t) * P.bm) / pace + (P.tFirst - P.t0), dur = n.d * P.bm * 0.8 / pace;
    const dl = Math.max(0, at - performance.now());
    setTimeout(() => F.on(n.m, 80, at), dl);
    setTimeout(() => F.off(n.m, at + dur), dl + dur);
    last = Math.max(last, dl + dur);
  }
  setTimeout(done, last + 300);
}), [skip, pace, from]);
const waitCin = () => page.waitForFunction(() => { const P = window.__piano.state().sp; return P.rs === 'run' && (!P.cinEnd || performance.now() > P.cinEnd - 400); }, null, { timeout: 8000 });
const waitDone = () => page.waitForFunction(() => window.__piano.state().sp.rs === 'done', null, { timeout: 20000 });
const setup = (o) => page.evaluate((o) => {
  const c = window.__piano.cfg(); c.song.mode = 'rhythm'; c.song.metro = true; c.metro.sub = 'off'; c.song.rt = o.rt || {};
  window.__piano.openSong('shchedryk', 0, o.hands || 'R'); window.__piano.setRange(o.from ?? 0, o.to ?? 4);
  window.__piano.paintSong(); const P = window.__piano.state().sp; P.rst = o.st; P.rtLv = 0; P.rtHist = [];
}, o);
const start = () => page.evaluate(() => { window.__piano.rhythmStart(); window.__piano.paintSong(); });

if (RUN(1)) {
// 1. Guided (the old Rhythm run), Learning, phone click: a clean run -> one short line, Result, sheet with numbers + timeline
await setup({ st: 'guided' });
await sleep(200);
await start();
await waitCin();
await playRun();
await waitDone();
st = await page.evaluate(() => { const P = window.__piano.state().sp; return { res: P.res, fb: document.getElementById('sfb').textContent, btns: document.getElementById('sumBtns').innerHTML, sres: document.getElementById('sres').innerHTML, rtj: !!P.rtj, pass: P.rtj && P.rtj.pass }; });
ok(st.rtj && st.res === '' && st.sres.trim() === '', 'Guided: no card after the try (P.res empty, #sres empty)');
ok(st.pass && /^\d+ of \d+ in time\./.test(st.fb), 'short line: ' + st.fb);
ok(/data-x="res"/.test(st.btns), 'Result button on the line');
await page.click('[data-act="rte"][data-x="res"]');
await sleep(150);
st = await page.evaluate(() => ({ tiles: [...document.querySelectorAll('.rtm .k')].map((x) => x.firstChild.textContent), svg: !!document.querySelector('svg.rttl'), rings: document.querySelectorAll('svg.rttl circle').length, h: [...document.querySelectorAll('.rtres>.h2, .rtres>.meta')].map((e) => e.textContent).join(' ') }));
ok(st.tiles.includes('Notes') && st.tiles.includes('In time') && st.tiles.includes('Tempo') && st.tiles.includes('Held long enough') && st.tiles.includes('Stops'), 'sheet: numbers apart: ' + st.tiles.join(', '));
ok(st.svg && st.rings > 8, 'sheet: timeline of written and played onsets (' + st.rings + ' marks)');
ok(/^This try Bars 1–4 · right hand · \d+ bpm/.test(st.h || ''), 'sheet title: ' + st.h);
if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT + '/res-' + W + '.png' });
await page.evaluate(() => { window.__piano.state().sheet = null; });
await page.click('[data-act="sheet"][data-v=""]').catch(() => {});

}
if (RUN(2)) {
// 2. Learning stop: onsets 3 and 4 not played -> the clock stops, any key counts in one bar from that bar
await setup({ st: 'guided' });
await sleep(200);
await start();
await waitCin();
const stopP = playRun([7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
await page.waitForFunction(() => !!window.__piano.state().sp.rtStop, null, { timeout: 12000 }).catch(() => {});
st = await page.evaluate(() => { const P = window.__piano.state().sp; return { stop: P.rtStop, rs: P.rs, job: !!P.job, live: P.live, fb: document.getElementById('sfb').textContent, go: document.getElementById('nxd').textContent }; });
ok(!!st.stop && st.rs === 'idle' && !st.job && !st.live, 'Learning: two missed onsets stop the clock (' + JSON.stringify(st.stop) + ')');
ok(/^Stopped in bar \d/.test(st.fb) && /^Go from bar \d/.test(st.go), 'the line says where, the copper button goes on from there: ' + st.fb + ' [' + st.go + ']');
await stopP;
const stopBar = st.stop ? st.stop.from : 0;
await page.evaluate(() => window.__fake.on(60, 80));
await sleep(60);
st = await page.evaluate(() => { const P = window.__piano.state().sp; return { rs: P.rs, cin: P.job && P.job.ci.bars, rb: P.rb, rtw: P.rtw, win: P.win }; });
ok(st.rs === 'run' && st.cin === 1 && st.rb === stopBar, 'any key: one bar counted in from bar ' + (stopBar + 1) + ' (' + JSON.stringify(st) + ')');
await page.evaluate(() => window.__fake.off(60));
await waitCin();
await playRun();
await waitDone();
st = await page.evaluate(() => { const P = window.__piano.state().sp; return { fb: P.fb, pass: P.rtj && P.rtj.pass, j: P.rtj && P.rtj.J.numbers.rhy, rb: P.rtj && P.rtj.rb }; });
ok(st.rb === stopBar && st.pass, 'after the count-in the rest is judged from bar ' + (stopBar + 1) + ': ' + st.fb);
const recs = await page.evaluate(() => window.__piano.prog().log.slice(-2));
ok(recs[0] && recs[0].end === 'rtstop' && recs[1] && Array.isArray(recs[1].win) && recs[1].ts && recs[1].ts.s === 'guided' && recs[1].ts.e === 'l', 'logged: the stopped run (end rtstop), then the rest as a window run with ts guided/Learning');
const logs = await page.evaluate(() => { const l = window.__piano.state().sp && window.__piano.progLog ? window.__piano.prog().log : null; return l; });
// 2b. the next Start plays the whole range again
await start();
st = await page.evaluate(() => { const P = window.__piano.state().sp; return { win: P.win, rb: P.rb, cin: P.job && P.job.ci.bars }; });
ok(!st.win && st.rb === 0, 'Start again: the whole range, no window (' + JSON.stringify(st) + ')');
await page.evaluate(() => { const P = window.__piano.state().sp; P.rs = 'idle'; window.__piano.setRange(0, 4); });

}
if (RUN(3)) {
// 3. Performance error mode: the same misses never stop
await setup({ st: 'guided', rt: { err: { guided: 'perf' } } });
await sleep(200);
await start();
await waitCin();
await playRun([3, 4, 5]);
await waitDone();
st = await page.evaluate(() => { const P = window.__piano.state().sp; return { stop: P.rtStop, fb: P.fb, pass: P.rtj && P.rtj.pass }; });
ok(!st.stop && st.pass === false && /missed/.test(st.fb), 'Performance: nothing stops, the run is judged to the end: ' + st.fb);

}
if (RUN(4)) {
// 4. Along, App left · you right: the app's left hand on the clock; a clean pass fades it; the run is his hand only
await setup({ st: 'along', hands: 'R', from: 8, to: 12, rt: { along: 'appL' } });
await sleep(200);
await start();
st = await page.evaluate(() => { const P = window.__piano.state().sp, o = P.job && P.job.o; return { hands: P.hands, n: o && o.notes ? o.notes.length : 0, allL: o && o.notes && o.notes.every((n) => n.h === 'L'), vol: o && o.noteVol ? o.noteVol({}) : null }; });
ok(st.hands === 'R' && st.n > 0 && st.allL && st.vol === 1, 'Along: the app plays the left hand at 100 % (' + JSON.stringify(st) + ')');
await waitCin();
await playRun();
await waitDone();
st = await page.evaluate(() => { const P = window.__piano.state().sp; return { lv: P.rtLv, fb: P.fb, pass: P.rtj && P.rtj.pass, line: (document.getElementById('rtline') || {}).innerHTML || '' }; });
ok(st.lv === 1 && st.pass, 'Along: clean pass -> the app drops to 60 % (' + st.lv + ')');
rec = await page.evaluate(() => { const l = window.__piano.prog().log; return l[l.length - 1]; });
ok(rec && rec.ts && rec.ts.s === 'along' && rec.ts.a === 'appL' && !rec.hint && rec.hands === 'R', 'Along run logged with ts ' + JSON.stringify(rec && rec.ts) + ', hands R, not help');
// App both = the app plays his part: logged as help
await setup({ st: 'along', hands: 'B', from: 8, to: 12, rt: { along: 'appB' } });
await sleep(200);
await start();
await waitCin();
await playRun();
await waitDone();
rec = await page.evaluate(() => { const l = window.__piano.prog().log; return l[l.length - 1]; });
ok(rec && rec.hint === 1 && rec.ts && rec.ts.a === 'appB', 'App both · you both: logged as help (hint 1)');

}
if (RUN(5)) {
// 5. Alone without the click: no count-in, no clicks; he plays 12 % faster -> read at his own tempo, still passes
await setup({ st: 'alone', rt: { helps: { click: false, staff: false } } });
await sleep(200);
await page.evaluate(() => { window.__starts.length = 0; });
await start();
st = await page.evaluate(() => ({ rs: window.__piano.state().sp.rs, view: !document.querySelector('#tl .stbox') && document.querySelectorAll('#tl rect').length < 6 ? 'blank' : 'other' }));
ok(st.rs === 'wait', 'Alone without the click: the line waits for his first note (' + st.rs + ')');
ok(st.view === 'blank', 'Alone without the staff: no staff, no notes on the board');
await page.evaluate(() => new Promise((done) => {
  const P = window.__piano.state().sp, F = window.__fake, c = window.__piano.cfg().song, pct = c.tempo[P.song.base || P.song.id] || 60, bm = 60000 / ((P.song.bpm * pct) / 100) / 1.12, t1 = performance.now() + 200;
  let last = 0;
  for (const n of P.notes) { const at = t1 + (n.t - P.notes[0].t) * bm, dl = at - performance.now(); setTimeout(() => F.on(n.m, 80, at), dl); setTimeout(() => F.off(n.m, at + n.d * bm * 0.8), dl + n.d * bm * 0.8); last = Math.max(last, dl + n.d * bm); }
  setTimeout(done, last + 300);
}));
await page.waitForFunction(() => window.__piano.state().sp.rs === 'done', null, { timeout: 8000 }).catch(() => {});
st = await page.evaluate(() => { const P = window.__piano.state().sp; return { keys: P.keys.map((k) => k[0]).join(' '), t0: Math.round(P.t0), now: Math.round(performance.now()), n: P.notes.length, rs: P.rs, clock: P.rtj && P.rtj.J.clock, own: P.rtj && P.rtj.J.numbers.rhy.own, bpm: P.rtj && P.rtj.J.numbers.bpm, set: P.rtj && P.rtj.J.numbers.set, clicks: window.__starts.filter((s) => s.f >= 900).length, fb: P.fb }; });
ok(st.rs === 'done' && st.clock === false && st.own && st.bpm > st.set * 1.05, 'Alone without the click: judged at his own tempo (' + st.bpm + ' bpm, set ' + st.set + ') ' + JSON.stringify(st));
ok(st.clicks === 0, 'no click sounded (' + st.clicks + ')');

}
if (RUN(6)) {
// 6. Alone: two clean runs with the same helps offer the next help
await setup({ st: 'alone', rt: {} });
for (let i = 0; i < 2; i++) { await sleep(150); await start(); await waitCin(); await playRun(); await waitDone(); }
st = await page.evaluate(() => { const P = window.__piano.state().sp; return { help: P.rtj && P.rtj.help, btns: document.getElementById('nxd').innerHTML }; });
ok(st.help && st.help.k === 'sub' && /Turn off: Subdivision clicks/.test(st.btns), 'Alone: 2 clean runs -> offer "Turn off: Subdivision clicks"');
await page.click('[data-act="rte"][data-x="helpoff"]');
st = await page.evaluate(() => window.__piano.cfg().song.rt.helps);
ok(st && st.sub === false, 'the offer takes the help off');

}
ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
await browser.close();
console.log(fails ? fails + ' FAIL' : 'ALL PASS');
process.exit(fails ? 1 : 0);
