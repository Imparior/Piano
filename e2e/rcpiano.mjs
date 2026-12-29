// Rhythm course with the piano's metronome (0.41.2): Viktor 2026-12-14, "метроном все ещё не работает в пианино, только в телефоне".
// With Piano click on, the course starts the piano's metronome at the step tempo, makes no clicks of its own, ends the count-in
// on the piano's estimated beat, and switches it off at the end. With it off the app clicks as before. Fake FP-10 (as pianometro.mjs).
// Run: python3 -m http.server 8123 & node e2e/rcpiano.mjs
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
// Fake piano. LAT ms from the app to the piano and back. The metronome clicks from the moment the toggle arrives.
const fakeRoland = ({ refuse = false } = {}) => {
  const LAT = 30;
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const P = { on: false, bpm: 120, beat: 3, clickAt: null, asks: [], sysexAsked: [], log: [], oscs: 0 };
  const now = () => performance.now();
  const toApp = (d) => setTimeout(() => input.onmidimessage && input.onmidimessage({ data: new Uint8Array(d), timeStamp: now() }), LAT);
  const sum = (b) => (0x80 - (b.reduce((a, x) => a + x, 0) % 0x80)) & 0x7f;
  const dt1 = (addr, data) => { const body = [...addr, ...data]; return [0xf0, 0x41, 0x10, 0, 0, 0, 0x28, 0x12, ...body, sum(body), 0xf7]; };
  const onMsg = (d) => {
    const t = now();
    P.log.push([t, d.map((x) => x.toString(16).padStart(2, '0')).join(' ')]);
    if (d[0] !== 0xf0) return;
    if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return toApp([0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x19, 0x03, 0x00, 0x00, 0x10, 0x01, 0x00, 0x00, 0xf7]);
    if (d[1] !== 0x41 || d[6] !== 0x28) return;
    const a = d.slice(8, 12).map((x) => x.toString(16).padStart(2, '0')).join(''), data = d.slice(12, -2);
    if (d[7] === 0x12) {
      if (a === '01000509') { P.on = !P.on; P.clickAt = P.on ? t : null; toApp(dt1([1, 0, 1, 0x0f], [P.on ? 1 : 0])); } // reports the change, like the app's notification mode
      if (a === '01000309') P.bpm = data[0] * 128 + data[1];
      if (a === '0100021f') P.beat = data[0];
    }
    if (d[7] === 0x11 && a === '01000100') {
      const b = new Array(0x40).fill(0);
      b[0x0f] = P.on ? 1 : 0; b[0x08] = P.bpm >> 7; b[0x09] = P.bpm & 0x7f;
      toApp(dt1([1, 0, 1, 0], b));
    }
  };
  // the piano's message arrives LAT later
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: (d) => { const a = [...d]; if (a[0] === 0xf0 && !access.sysex) throw new DOMException('no sysex', 'InvalidAccessError'); setTimeout(() => onMsg(a), LAT); } };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null, sysex: false };
  navigator.requestMIDIAccess = async (o = {}) => {
    P.sysexAsked.push(!!o.sysex);
    if (o.sysex && refuse) throw new DOMException('denied', 'NotAllowedError');
    access.sysex = !!o.sysex;
    return access;
  };
  navigator.permissions.query = async (q) => ({ state: q.sysex && refuse ? 'prompt' : 'granted' });
  const Osc = window.AudioContext && AudioContext.prototype.createOscillator;
  if (Osc) AudioContext.prototype.createOscillator = function () { P.oscs++; return Osc.call(this); };
  window.__fake = {
    P,
    // the metronome button on the piano: flips it and reports the change
    button: () => onMsg([0xf0, 0x41, 0x10, 0, 0, 0, 0x28, 0x12, 1, 0, 5, 9, 0, 0x71, 0xf7]),
    // a key played on the piano at piano time t: its note-on reaches the app LAT later
    playAt: (m, t, hold) => {
      setTimeout(() => input.onmidimessage({ data: new Uint8Array([0x90, m, 80]), timeStamp: now() }), t + LAT - now());
      setTimeout(() => input.onmidimessage({ data: new Uint8Array([0x80, m, 0]), timeStamp: now() }), t + hold + LAT - now());
    },
  };
};


const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 840, height: 900 }, hasTouch: true, colorScheme: 'dark' });
await ctx.addInitScript(fakeRoland, {});
await ctx.addInitScript(() => {
  if (!localStorage.getItem('piano.data.v1')) localStorage.setItem('piano.data.v1', JSON.stringify({ v: 2, items: {}, rounds: [], log: [], sessions: [], lessons: [],
    rc: { seeded: 1, ex: { pulse: { step: 3, learned: 5, best: 2, n: 3 }, q44: { step: 3, learned: 6, best: 2, n: 3 }, halves: { step: 3, learned: 7, best: 2, seed: 'halves', n: 0 } }, u: { halves: { at: 0, bpm: 150 }, wholes: { at: 0, bpm: 150 } } } }));
  window.__clicks = 0; const st = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (t) { const f = this.frequency.value; if (f === 1250 || f === 900) window.__clicks++; return st.call(this, t); };
});
const page = framed(await ctx.newPage());
page.on('pageerror', (e) => errors.push(e.message));
const sleep = (ms) => page.waitForTimeout(ms);
const F = () => page.evaluate(() => ({ on: __fake.P.on, bpm: __fake.P.bpm, beat: __fake.P.beat, clickAt: __fake.P.clickAt, clicks: window.__clicks }));
await page.goto(URL + '#/settings');
await sleep(400);
await page.click('[data-act=pm-tog]');
await sleep(800);
ok((await page.evaluate(() => window.__piano.cfg().pianoMetro)) && (await page.evaluate(() => window.__piano.state().midi && 1)), 'Piano click on and the fake piano answered');

async function run(label, expectPiano) {
  await page.goto(URL + '#/practice'); await sleep(500);
  await page.evaluate(() => window.__piano.rcStart('halves', { step: 'hear' })); await sleep(400);
  const c0 = (await F()).clicks;
  await page.click('[data-act="rc-go"]');
  await sleep(1200);
  const f = await F(), R = await page.evaluate(() => { const R = window.__piano.state().rc; return { st: R.st, t0: R.t0, beatMs: R.plan.beatMs, sig: R.plan.sig, count: R.plan.count, off: window.__piano.rcOff(), pm: !!R.pm }; });
  if (expectPiano) {
    ok(f.on && f.bpm === 150 && f.beat === (R.sig === 4 ? 3 : 2), label + ': piano metronome on at 150 bpm: ' + JSON.stringify(f));
    ok(R.st === 'run' && R.t0 != null, label + ': run started, t0 set from the piano grid');
    const expect = f.clickAt + Math.max(R.count, 1) * R.sig * R.beatMs, got = R.t0 * 1000 + R.off;
    ok(Math.abs(got - expect) < 120, label + ': count-in ends on the piano beat (diff ' + Math.round(got - expect) + ' ms)');
    await sleep(2500);
    ok((await F()).clicks - c0 === 0, label + ': no app clicks while the piano clicks');
    await page.waitForFunction(() => { const R = window.__piano.state().rc; return R.st !== 'run'; }, null, { timeout: 30000 });
    await sleep(500);
    ok(!(await F()).on, label + ': piano metronome off after the run');
  } else {
    ok(!f.on && (f.clicks - c0) > 0, label + ': app clicks, piano silent: ' + JSON.stringify(f));
    await page.click('[data-act="rc-stop"]').catch(() => {});
  }
}
await run('piano click', true);
await page.goto(URL + '#/settings'); await sleep(400);
await page.evaluate(() => { const c = window.__piano.cfg(); c.pianoMetro = false; });
await run('app click', false);
ok(!errors.length, 'no page errors ' + errors.join('|'));
await browser.close();
process.exit(fails ? 1 : 0);
