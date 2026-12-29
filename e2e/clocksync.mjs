// The judge hears the clock he hears (0.70.0, P0 of the stage G check 2026-12-18). Keys are played at the AUDIBLE time of
// each note (audio map time + the true perf-audio offset read after the start), not at P.t0 as the other suites do, so a
// wrong perf<->audio link shows. Cases: 1 normal; 2 the sound was suspended before Start (Android after the screen was off)
// and resume() takes 300 ms; 3 a fresh AudioContext made by the Start tap; 4 the sound stops in the middle of a run: the run
// is dropped with a line, nothing logged, no Learning stop; 5 Listen goes on after a pause with its cursor on the sound.
// Run: python3 -m http.server 8123 & node e2e/clocksync.mjs
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const fake = () => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const sent = [];
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: (d, t) => sent.push([[...d], t ?? performance.now()]) };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map(window.__noOut ? [] : [['out1', output]]), onstatechange: null };
  window.__sent = sent;
  navigator.requestMIDIAccess = async () => access;
  navigator.permissions.query = async () => ({ state: 'granted' });
  window.__fake = { on: (m, v, t) => input.onmidimessage && input.onmidimessage({ data: [0x90, m, v], timeStamp: t }), off: (m, t) => input.onmidimessage && input.onmidimessage({ data: [0x80, m, 0], timeStamp: t }) };
  const AC = window.AudioContext;
  window.__acs = [];
  window.AudioContext = function (...a) { const c = new AC(...a); window.__acs.push(c); const r = c.resume.bind(c); c.resume = () => (window.__slowResume ? new Promise((ok) => setTimeout(() => r().then(ok), window.__slowResume)) : r()); return c; };
  window.AudioContext.prototype = AC.prototype;
};
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 832, height: 655 }, colorScheme: 'dark', serviceWorkers: 'block' });
await ctx.addInitScript(fake);
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(URL + '#/songs');
await page.waitForTimeout(600);
const setup = () => page.evaluate(() => {
  const c = window.__piano.cfg(); c.song.mode = 'rhythm'; c.song.metro = true; c.metro.sub = 'off'; c.song.rt = {};
  window.__piano.openSong('shchedryk', 0, 'R'); window.__piano.setRange(0, 4); window.__piano.paintSong();
  window.__piano.state().sp.rst = 'guided';
});
const trueOff = () => page.evaluate(() => { const a = window.__acs[window.__acs.length - 1]; const xs = []; for (let i = 0; i < 15; i++) xs.push(performance.now() - a.currentTime * 1000); xs.sort((x, y) => x - y); return xs[7]; });
// plays every note at its audible time, held 80 %; `cut` (ms after the start): the sound is suspended then for 1.5 s
const playTrue = (off, cut = 0) => page.evaluate(([off, cut]) => new Promise((done) => {
  const P = window.__piano.state().sp, J = P.job, b0 = window.__piano.E.bars(P.song)[P.rb ?? P.from].t;
  let last = 0;
  for (const n of P.notes) {
    const at = J.map.timeOf(n.t - b0) + off, dur = n.d * P.bm * 0.8, dl = Math.max(0, at - performance.now());
    setTimeout(() => window.__fake.on(n.m, 80, at), dl); setTimeout(() => window.__fake.off(n.m, at + dur), dl + dur); last = Math.max(last, dl + dur);
  }
  if (cut) setTimeout(async () => { const a = window.__acs[window.__acs.length - 1]; await a.suspend(); setTimeout(() => a.resume(), 1500); }, cut);
  setTimeout(done, last + 600);
}), [off, cut]);
const result = () => page.evaluate(() => { const P = window.__piano.state().sp, j = P.rtj && P.rtj.J; return { rs: P.rs, stop: P.rtStop, fb: P.fb, pass: j && j.passRhythm, on: j && j.numbers.rhy.on, tot: j && j.numbers.rhy.total, d: j && j.onsets.map((o) => o.d) }; });
const nLog = () => page.evaluate(() => { const p = window.__piano.prog(); return (p.log || []).length + (p.wlog || []).length; }).catch(() => -1);
async function runCase(name, prep, cut = 0) {
  await setup();
  await page.waitForTimeout(300);
  if (prep) await prep();
  await page.evaluate(() => { window.__piano.rhythmStart(); window.__piano.paintSong(); });
  await page.waitForFunction(() => window.__piano.state().sp.rs === 'run', null, { timeout: 8000 });
  await page.waitForFunction(() => { const a = window.__acs[window.__acs.length - 1]; return a && a.state === 'running' && a.currentTime > 0.05; }, null, { timeout: 8000 });
  await page.waitForTimeout(200);
  const off = await trueOff();
  const jo = await page.evaluate(() => window.__piano.state().sp.job.off);
  await playTrue(off, cut);
  await page.waitForFunction(() => window.__piano.state().sp.rs === 'done' || window.__piano.state().sp.rs === 'idle', null, { timeout: 20000 }).catch(() => {});
  const r = await result();
  console.log(`  ${name}: link off by ${Math.round(jo - off)} ms | rs=${r.rs} | ${r.fb} | offsets ${JSON.stringify(r.d)}`);
  return { ...r, link: jo - off };
}
let r = await runCase('1 normal');
ok(Math.abs(r.link) <= 30 && r.pass && r.on === r.tot, '1 normal start: link within 30 ms, every onset on the click');
r = await runCase('2 suspended 3 s before Start', async () => {
  await page.evaluate(async () => { const a = window.__acs[window.__acs.length - 1]; await a.suspend(); window.__slowResume = 300; });
  await page.waitForTimeout(3000);
});
ok(Math.abs(r.link) <= 30 && r.pass && r.on === r.tot && !r.stop, '2 sound asleep before Start: link within 30 ms, pass, no Learning stop');
await page.evaluate(() => { window.__slowResume = 0; });
r = await runCase('3 fresh context', async () => {
  await page.evaluate(async () => { const a = window.__acs[window.__acs.length - 1]; await a.close(); window.__slowResume = 300; });
});
ok(Math.abs(r.link) <= 30 && r.pass && r.on === r.tot, '3 fresh sound clock made by the Start tap: link within 30 ms, pass');
await page.evaluate(() => { window.__slowResume = 0; });
const before = await nLog();
r = await runCase('4 sound paused in the middle', null, 4500);
const after = await nLog();
ok(r.rs === 'idle' && !r.stop && /sound was paused/i.test(r.fb || ''), '4 sound paused mid-run: the run is dropped with the "sound was paused" line, no Learning stop');
ok(before === after, `4 nothing logged for the dropped run (${before} -> ${after})`);
// 5 Listen (trainer): a pause, then the cursor still sits on the sound
await page.evaluate(() => { window.__piano.rt.setRst('listen'); });
const L = await page.evaluate(async () => {
  const P = window.__piano.state().sp;
  window.__piano.rt.rtAct('go');
  await new Promise((ok) => setTimeout(ok, 1500));
  const a = window.__acs[window.__acs.length - 1];
  await a.suspend(); await new Promise((ok) => setTimeout(ok, 1200)); await a.resume();
  await new Promise((ok) => setTimeout(ok, 800));
  const J = P.rtJob && P.rtJob.J; if (!J) return { none: true };
  const xs = []; for (let i = 0; i < 15; i++) xs.push(performance.now() - a.currentTime * 1000); xs.sort((x, y) => x - y);
  return { d: J.off - xs[7] };
}).catch((e) => ({ err: String(e) }));
console.log('  5 Listen after a pause:', JSON.stringify(L));
ok(L.d != null && Math.abs(L.d) <= 30, '5 Listen after a pause: its clock link follows the sound (within 30 ms)');
// 6 Listen through the piano: each note goes out the sound delay (100 ms) minus the piano's delay (20 ms) after its audio time
const M = await page.evaluate(async () => {
  window.__piano.rt.rtStop(true);
  const P = window.__piano.state().sp, S = window.__piano.state();
  if (!S.midi.outputId) return { noOut: S.midi.outputs.length };
  const c = window.__piano.cfg(); c.lat = { ...(c.lat || {}), ms: 100, mo: 20 };
  window.__sent.length = 0;
  window.__piano.rt.rtAct('go');
  for (let k = 0; k < 60 && window.__sent.filter((x) => (x[0][0] & 0xf0) === 0x90).length < 4; k++) await new Promise((ok) => setTimeout(ok, 250)); // a slow tempo counts in 2 bars
  const J = P.rtJob && P.rtJob.J;
  if (!J) return { noJob: P.rtFb, st: P.rst };
  const ons = window.__sent.filter((x) => (x[0][0] & 0xf0) === 0x90 && x[0][2] > 0);
  const b0 = window.__piano.E.bars(P.song)[P.from].t;
  const notes = window.__piano.E.sliceNotes(P.song, P.from, P.to, 'R');
  const ds = ons.slice(0, 4).map((x) => { const n = notes.find((y) => y.m === x[0][1] && Math.abs(J.perf(J.map.timeOf(y.t - b0)) + 80 - x[1]) < 60); return n ? Math.round(x[1] - J.perf(J.map.timeOf(n.t - b0))) : null; });
  window.__piano.rt.rtStop(true);
  return { n: ons.length, ds };
});
console.log('  6 piano notes vs audio time:', JSON.stringify(M));
ok(M.ds && M.ds.length >= 2 && M.ds.every((d) => d != null && Math.abs(d - 80) <= 8), '6 Listen on the piano: notes go out 100 − 20 = 80 ms after their audio time, on the click he hears');
ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
