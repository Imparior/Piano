// One musical clock (0.64.0, Rhythm Trainer plan stage W1-A): Rhythm / Performance count-in, clicks scheduled on the audio
// clock where the map says, a loop that runs on without a pause, Listen with the click, the Learn metronome's tempo change
// at a bar line, keys simulated at the right times (Shchedryk bars 1-4, right hand). Fold 832x655.
// Run: python3 -m http.server 8123 & node e2e/clock.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };

const fakeMidi = () => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const sent = [];
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: (d, t) => sent.push([[...d], t ?? performance.now(), performance.now()]) };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  navigator.permissions.query = async () => ({ state: 'granted' });
  window.__fake = {
    sent,
    on: (m, v = 80, t) => input.onmidimessage && input.onmidimessage({ data: [0x90, m, v], timeStamp: t ?? performance.now() }),
    off: (m, t) => input.onmidimessage && input.onmidimessage({ data: [0x80, m, 0], timeStamp: t ?? performance.now() }),
  };
  // every oscillator / buffer start time on the audio clock, with its frequency (clicks 1000-2600 Hz, notes lower)
  window.__starts = [];
  const AC = window.AudioContext;
  const mk = AC.prototype.createOscillator;
  AC.prototype.createOscillator = function () {
    const o = mk.call(this), st = o.start.bind(o);
    o.start = (t = 0) => { window.__starts.push({ t, f: o.frequency.value, ctx: this }); return st(t); };
    return o;
  };
  window.__closed = 0;
  const cl = AC.prototype.close;
  AC.prototype.close = function () { window.__closed++; return cl.call(this); };
};

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 832, height: 655 }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
await ctx.addInitScript(fakeMidi);
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(URL + '#/songs');
await page.waitForTimeout(500);
const sleep = (ms) => page.waitForTimeout(ms);

// 1. Rhythm, metronome on, phone click: count-in, then the run on the clock's grid
await page.evaluate(() => { const c = window.__piano.cfg(); c.song.mode = 'rhythm'; c.song.metro = true; c.metro.sub = 'off'; window.__piano.openSong('shchedryk', 0, 'R'); window.__piano.setRange(0, 4); });
await sleep(300);
await page.evaluate(() => { window.__starts.length = 0; window.__piano.rhythmStart(); window.__piano.paintSong(); });
await sleep(60);
let st = await page.evaluate(() => { const P = window.__piano.state().sp, J = P.job; return { rs: P.rs, job: !!J, cin: J && J.ci.bars, cinEnd: P.cinEnd, now: performance.now(), t0: P.t0, ovl: !!document.querySelector('.ovl.cin'), fb: document.getElementById('sfb').textContent, bm: P.bm }; });
ok(st.job && st.rs === 'run', 'Start with the click: the run is on the clock at once (' + st.rs + ')');
ok(st.cin >= 1 && st.cinEnd > st.now, 'count-in of ' + st.cin + ' bar(s) before bar 1');
ok(st.ovl, 'count-in overlay with the beats');
ok(/Count-in/.test(st.fb), 'line says Count-in: ' + st.fb);
// play every note of the run at its exact time (fake MIDI key time stamps), hold 80 % of its length
const plan = await page.evaluate(() => { const P = window.__piano.state().sp; return P.T.states.map((x) => ({ m: x.n.m, at: x.at, d: x.n.d * P.bm })); });
await page.evaluate((plan) => {
  for (const n of plan) {
    setTimeout(() => window.__fake.on(n.m, 80, n.at + (window.__piano.state().sp.lat || 0)), Math.max(0, n.at - performance.now() - 30));
    setTimeout(() => window.__fake.off(n.m, n.at + n.d * 0.8 + (window.__piano.state().sp.lat || 0)), Math.max(0, n.at + n.d * 0.8 - performance.now() - 30));
  }
}, plan);
const last = plan[plan.length - 1];
await sleep(Math.max(0, last.at + last.d - st.now) + 900);
st = await page.evaluate(() => { const P = window.__piano.state().sp, l = window.__piano.prog().log; return { rs: P.rs, last: l[l.length - 1], fb: P.fb }; });
ok(st.rs === 'done', 'run ended');
ok(st.last && st.last.mode === 'rhythm' && st.last.errs === 0, 'keys on the grid: no errors (' + (st.last && st.last.errs) + ', ' + st.fb + ')');
// the clicks were scheduled where the map says (beat clicks only: subdivision off), within 1 ms
const ck = await page.evaluate(() => {
  const ac = window.__piano.state().sp && window.__starts.filter((s) => s.f >= 900);
  return ac.map((s) => s.t * 1000);
});
const gaps = ck.slice(1).map((t, i) => t - ck[i]);
const bm = st.bm || plan[1] && 0;
ok(ck.length >= 3 + 12, 'clicks: count-in 3 + 12 beats (' + ck.length + ')');
const mpb = await page.evaluate(() => window.__piano.state().sp.bm);
ok(gaps.every((g) => Math.abs(g - mpb) < 1), 'every click exactly one beat apart (worst ' + Math.max(...gaps.map((g) => Math.abs(g - mpb))).toFixed(3) + ' ms)');

// 2. a loop runs on at the bar line: no 2 s pause, no count-in again
await page.evaluate(() => { const P = window.__piano.state().sp; P.loop = { from: 0, to: 2, hands: 'R' }; window.__piano.setRange(0, 2, { from: 0, to: 2, hands: 'R' }); });
await sleep(200);
// 0.67.0: the trainer's Learning would stop when nothing is played; Performance never stops
await page.evaluate(() => { window.__piano.cfg().song.rt = { err: { guided: 'perf' } }; window.__starts.length = 0; const P = window.__piano.state().sp; P.loop = P.loop || { from: 0, to: 2, hands: 'R' }; window.__piano.rhythmStart(); });
// 0.70.0: during the count-in the run takes the better clock reads (transport relink), so its t0 is read once beat 1 is near
await page.waitForFunction(() => { const P = window.__piano.state().sp; return P.cinEnd && performance.now() > P.cinEnd - 100; }, null, { timeout: 10000 }).catch(() => {});
const L0 = await page.evaluate(() => { const P = window.__piano.state().sp; return { t0: P.t0, bm: P.bm, loop: !!P.loop, len: P.job && P.job.total }; });
ok(L0.loop, 'loop on');
// he plays nothing: two passes go by
await sleep(Math.max(0, L0.t0 - (await page.evaluate(() => performance.now()))) + 2 * L0.len * L0.bm + 500);
const L1 = await page.evaluate(() => { const P = window.__piano.state().sp; return { pass: P.pass, t0: P.t0, rs: P.rs, job: !!P.job }; });
ok(L1.pass >= 2, 'loop: pass ' + L1.pass + ' started without a pause');
ok(Math.abs(L1.t0 - (L0.t0 + L1.pass * L0.len * L0.bm)) < 2, 'loop: the pass starts exactly at the bar line (' + (L1.t0 - L0.t0 - L1.pass * L0.len * L0.bm).toFixed(2) + ' ms)');
const lc = await page.evaluate(() => window.__starts.filter((s) => s.f >= 900).map((s) => s.t * 1000));
const lg = lc.slice(1).map((t, i) => t - lc[i]);
ok(lg.every((g) => Math.abs(g - L0.bm) < 1), 'loop: clicks even across the seam (' + lc.length + ' clicks)');
await page.evaluate(() => { const P = window.__piano.state().sp; P.loop = null; window.__piano.unloop && window.__piano.unloop(); });
await page.evaluate(() => document.querySelector('[data-act=song-start]') && window.__piano.state().sp.rs === 'run' && document.querySelector('[data-act=song-start]').click());
await sleep(200);
const after = await page.evaluate(() => { const n = window.__starts.length; return new Promise((r) => setTimeout(() => r(window.__starts.length - n), 600)); });
ok(after === 0, 'Stop: no click after the run stopped (' + after + ')');

// 3. Listen with the metronome: count-in, the notes and clicks on the clock; Stop keeps the AudioContext
await page.evaluate(() => { const c = window.__piano.cfg(); c.song.mode = 'notes'; c.metro.sub = 'auto'; c.song.tempo.shchedryk = 100; window.__piano.openSong('shchedryk', 0, 'R'); window.__piano.setRange(0, 2); window.__piano.state().midi.outputId = null; });
await sleep(300);
await page.evaluate(() => { window.__starts.length = 0; window.__closed = 0; document.querySelector('[data-act=song-listen]').click(); });
await sleep(2600);
const ls = await page.evaluate(() => { const s = window.__starts; return { clicks: s.filter((x) => x.f >= 900).length, notes: s.filter((x) => x.f < 900).length, sub: s.filter((x) => x.f === 1400).length, playT: window.__piano.state().sp.playT }; });
ok(ls.clicks > 3 && ls.notes > 0, 'Listen: clicks and notes scheduled together (' + ls.clicks + ' clicks, ' + ls.notes + ' notes)');
ok(ls.sub > 0, 'Listen: the "and" clicks (auto subdivision for Shchedryk)');
await sleep(600);
const lp = await page.evaluate(() => window.__piano.state().sp.playT);
ok(lp != null && lp > 0, 'Listen: the playhead moves on the clock (' + lp + ')');
await page.evaluate(() => document.querySelector('[data-act=song-listen]').click());
await sleep(100);
ok(await page.evaluate(() => window.__closed === 0 && !!window.__piano.state().sp && window.__piano.state().sp.playT == null), 'Stop Listen: sound cut, the AudioContext stays open');

// 4. Listen through the piano: notes go out with time stamps ahead of now
await page.evaluate(() => { const S = window.__piano.state(); S.midi.outputId = 'out1'; window.__fake.sent.length = 0; document.querySelector('[data-act=song-listen]').click(); });
await sleep(3400);
const sent = await page.evaluate(() => window.__fake.sent.filter((x) => x[0][0] === 0x90).map((x) => x[1] - x[2]));
ok(sent.length > 0 && sent.some((d) => d > 0), 'Listen on the piano: note-ons sent with future time stamps (' + sent.length + ')');
await page.evaluate(() => document.querySelector('[data-act=song-listen]').click());

// 5. Learn metronome: on the clock; a new tempo starts at the next bar line
await page.evaluate(() => { const S = window.__piano.state(); S.midi.outputId = null; const c = window.__piano.cfg(); c.song.metro = false; });
await page.evaluate(() => document.querySelector('[data-act=song-metro]').click());
await sleep(300);
const m1 = await page.evaluate(() => { const J = window.__tr.current(); return J && { segs: J.map.segs.length, loop: J.o.loop }; });
ok(m1 && m1.loop, 'Learn metronome runs on the clock');
await page.evaluate(() => { const s = window.__piano.state().sp.song, c = window.__piano.cfg(); c.song.tempo[s.id] = 80; window.__piano.paintSong(); });
await page.evaluate(() => { const b = document.getElementById('tpb'); if (b) { b.value = String(Math.round(b.value) + 10); b.dispatchEvent(new Event('change', { bubbles: true })); } });
await sleep(200);
const m2 = await page.evaluate(() => { const J = window.__tr.current(); const sg = J.map.segs[J.map.segs.length - 1]; return { n: J.map.segs.length, beat: sg[0], lens: J.lens }; });
ok(m2.n >= 2 && m2.lens.reduce((a, x, i) => a.concat((a[a.length - 1] || 0) + x), [0]).some((b) => Math.abs((m2.beat % m2.lens.reduce((a, x) => a + x, 0)) - b) < 1e-6), 'new tempo at a bar line (segment at beat ' + m2.beat + ')');
await page.evaluate(() => document.querySelector('[data-act=song-metro]').click());
await sleep(150);
ok(await page.evaluate(() => !window.__tr.current()), 'metronome off: the clock stops');

ok(!errors.length, 'no page errors ' + errors.slice(0, 3).join(' | '));
await browser.close();
console.log(fails ? fails + ' FAIL' : 'all PASS');
process.exit(fails ? 1 : 0);
