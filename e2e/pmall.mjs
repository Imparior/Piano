// Piano click everywhere (0.49.3): Viktor 2026-12-14, "И в ритме метроном все ещё в телефоне".
// With Piano click chosen and a piano connected, the phone never clicks in any timed screen: rhythm course (run, Which one
// bars), Rhythm patterns (run, Listen), Changes on the beat, song Rhythm. The piano's metronome is switched on at the
// screen's tempo and off afterwards. MUTE=1: a piano that takes every message but never answers (no identity, no status):
// the messages still go out and the screen says the piano did not confirm. Without MUTE it answers like the FP-10.
// Run: python3 -m http.server 8123 & node e2e/pmall.mjs && MUTE=1 node e2e/pmall.mjs
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const MUTE = !!process.env.MUTE;
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };

const fake = ({ mute }) => {
  const LAT = 30;
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const P = { on: false, bpm: 120, beat: 3, flips: 0 };
  const now = () => performance.now();
  const toApp = (d) => { if (!mute) setTimeout(() => input.onmidimessage && input.onmidimessage({ data: new Uint8Array(d), timeStamp: now() }), LAT); };
  const sum = (b) => (0x80 - (b.reduce((a, x) => a + x, 0) % 0x80)) & 0x7f;
  const dt1 = (addr, data) => { const body = [...addr, ...data]; return [0xf0, 0x41, 0x10, 0, 0, 0, 0x28, 0x12, ...body, sum(body), 0xf7]; };
  const onMsg = (d) => {
    if (d[0] !== 0xf0) return;
    if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return toApp([0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x19, 0x03, 0x00, 0x00, 0x10, 0x01, 0x00, 0x00, 0xf7]);
    if (d[1] !== 0x41 || d[6] !== 0x28) return;
    const a = d.slice(8, 12).map((x) => x.toString(16).padStart(2, '0')).join(''), data = d.slice(12, -2);
    if (d[7] === 0x12) {
      if (a === '01000509') { P.on = !P.on; P.flips++; toApp(dt1([1, 0, 1, 0x0f], [P.on ? 1 : 0])); }
      if (a === '01000309') P.bpm = data[0] * 128 + data[1];
      if (a === '0100021f') P.beat = data[0];
    }
    if (d[7] === 0x11 && a === '01000100') {
      const b = new Array(0x40).fill(0);
      b[0x0f] = P.on ? 1 : 0; b[0x08] = P.bpm >> 7; b[0x09] = P.bpm & 0x7f;
      toApp(dt1([1, 0, 1, 0], b));
    }
  };
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: (d) => { const a = [...d]; if (a[0] === 0xf0 && !access.sysex) throw new DOMException('no sysex', 'InvalidAccessError'); setTimeout(() => onMsg(a), LAT); } };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null, sysex: false };
  navigator.requestMIDIAccess = async (o = {}) => { access.sysex = !!o.sysex; return access; };
  navigator.permissions.query = async () => ({ state: 'granted' });
  // phone clicks: every click sound of the app (rhythm course 1250/900/760, the others 1600/1000)
  window.__clicks = 0;
  const st = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (t) { if ([1250, 900, 760, 1600, 1000].includes(this.frequency.value)) window.__clicks++; return st.call(this, t); };
  window.__fake = { P };
};

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 840, height: 900 }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
await ctx.addInitScript(fake, { mute: MUTE });
await ctx.addInitScript(() => {
  if (!localStorage.getItem('piano.data.v1')) localStorage.setItem('piano.data.v1', JSON.stringify({ v: 2, items: {}, rounds: [], log: [], sessions: [], lessons: [],
    rc: { seeded: 1, ex: {}, u: { halves: { at: 0, bpm: 90 }, quarters: { at: 0, bpm: 90 } } } }));
});
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const sleep = (ms) => page.waitForTimeout(ms);
const tag = MUTE ? 'mute piano' : 'answering piano';
const F = () => page.evaluate(() => ({ on: __fake.P.on, bpm: __fake.P.bpm, flips: __fake.P.flips, clicks: window.__clicks }));
const zero = () => page.evaluate(() => { window.__clicks = 0; });

await page.goto(URL + '#/settings');
await sleep(400);
await page.click('[data-act=pm-tog]');
await sleep(MUTE ? 3800 : 800); // a mute piano: the app asks 3 times, 1 s each
const ph = await page.evaluate(() => window.__piano.state().pm().phase);
ok(MUTE ? ph === 'none' : ph === 'ready', tag + ': piano phase ' + ph);

// 1. Rhythm course run
await page.evaluate(() => window.__piano.go('practice')); await sleep(300);
await page.evaluate(() => window.__piano.rcStart('halves', { step: 'echo' })); await sleep(300);
await zero();
await page.click('[data-act="rc-go"]');
await sleep(1500);
let f = await F();
ok(f.on && f.bpm === 90 && f.clicks === 0, tag + ': course run: piano on at 90, no phone click ' + JSON.stringify(f));
const fb = await page.evaluate(() => document.getElementById('rcfb') && document.getElementById('rcfb').textContent);
ok(MUTE ? /did not confirm/.test(fb) : !/did not/.test(fb), tag + ': course note: ' + fb);
await page.waitForFunction(() => window.__piano.state().rc.st !== 'run', null, { timeout: 40000 });
await sleep(600);
f = await F();
ok(!f.on && f.clicks === 0, tag + ': course run over: piano off, no phone click ' + JSON.stringify(f));

// 2. Rhythm course, Which one: the bar is played over the piano's click
await page.evaluate(() => window.__piano.rcStart('halves', { step: 'which' })); await sleep(200);
await zero();
await sleep(1200);
f = await F();
ok(f.on && f.clicks === 0, tag + ': Which one bar: piano clicks, phone does not ' + JSON.stringify(f));
await sleep(6500);
f = await F();
ok(!f.on && f.clicks === 0, tag + ': Which one bar over: piano off ' + JSON.stringify(f));

// 3. Rhythm patterns: Listen, then a run with no keys (stopped)
await page.evaluate(() => { const c = window.__piano.cfg(); c.rhythm.src = 'basics'; window.__piano.state().ptab = 'rhythm'; window.__piano.state().det = true; window.__piano.go('practice'); window.__piano.show('practice'); }); await sleep(300);
const p0 = await page.evaluate(() => { const l = window.__piano.rpList(); return l[0] && l[0].id; });
await zero();
const lis = await page.$('[data-act="rp-listen"]');
if (lis) {
  await lis.click();
  await sleep(1500);
  f = await F();
  ok(f.on && f.clicks === 0, tag + ': patterns Listen: piano clicks, phone does not ' + JSON.stringify(f));
  await lis.click().catch(() => {}); // Stop
  await sleep(500);
  ok(!(await F()).on, tag + ': patterns Listen stopped: piano off');
} else ok(false, tag + ': no Listen button on Rhythm › Basics (' + p0 + ')');
await zero();
await page.evaluate(() => { const l = window.__piano.rpList(); window.__piano.rpStart(l[0]); });
await sleep(2000);
f = await F();
const rr = await page.evaluate(() => { const D = window.__piano.state().rr; return { pm: !!D.pm, lat: D.lat, fl: document.getElementById('rfl').textContent }; });
ok(f.on && f.clicks === 0 && rr.pm && rr.lat === 0, tag + ': patterns run: piano clicks, phone does not ' + JSON.stringify({ ...f, ...rr }));
await page.click('[data-act="rp-pause"]').catch(() => page.evaluate(() => window.__piano.go('practice')));
await sleep(500);
ok(!(await F()).on, tag + ': patterns run stopped: piano off');

// 4. Changes on the beat
await zero();
await page.evaluate(() => window.__piano.harmony.beatStart('pair', ['C', 'F']));
await sleep(2000);
f = await F();
const bt = await page.evaluate(() => { const D = window.__piano.state().beat; return { pm: !!D.pm, bpm: D.bpm }; });
ok(f.on && f.clicks === 0 && bt.pm && f.bpm === bt.bpm, tag + ': Changes on the beat: piano clicks at ' + bt.bpm + ', phone does not ' + JSON.stringify(f));
await page.evaluate(() => window.__piano.go('practice'));
await sleep(500);
ok(!(await F()).on, tag + ': Changes left: piano off');

// 5. Song Rhythm with Metronome on. 0.64.0 (Rhythm Trainer plan, coordinator 2026-12-18): the trainer clicks from the phone
// by default (count-in, exact grid); with its source set to the piano the piano clicks and the phone does not.
await zero();
await page.evaluate(() => { const c = window.__piano.cfg(); c.metro.src = 'phone'; c.song.mode = 'rhythm'; c.song.metro = true; window.__piano.openSong('ode', 0, 'R'); });
await sleep(500);
await page.evaluate(() => window.__piano.rhythmStart());
await sleep(1500);
f = await F();
ok(!f.on && f.clicks > 0, tag + ': song Rhythm, trainer source phone: the phone counts in, the piano stays off ' + JSON.stringify(f));
await page.evaluate(() => window.__piano.go('songs'));
await sleep(400);
await zero();
await page.evaluate(() => { const c = window.__piano.cfg(); c.metro.src = 'piano'; c.song.mode = 'rhythm'; c.song.metro = true; window.__piano.openSong('ode', 0, 'R'); });
await sleep(500);
await page.evaluate(() => window.__piano.rhythmStart());
await sleep(1500);
f = await F();
ok(f.on && f.clicks === 0, tag + ': song Rhythm: piano clicks, phone does not ' + JSON.stringify(f));
await page.evaluate(() => window.__piano.go('songs'));
await sleep(600);
ok(!(await F()).on, tag + ': song left: piano off');

// 6. Piano click off: the phone clicks again (course)
await page.evaluate(() => { window.__piano.cfg().pianoMetro = false; window.__piano.go('practice'); }); await sleep(300);
await page.evaluate(() => window.__piano.rcStart('halves', { step: 'echo' })); await sleep(300);
await zero();
await page.click('[data-act="rc-go"]');
await sleep(1500);
f = await F();
ok(!f.on && f.clicks > 0, tag + ': Piano click off: phone clicks, piano silent ' + JSON.stringify(f));
await page.click('[data-act="rc-stop"]').catch(() => {});

ok(!errors.length, tag + ': no page errors ' + errors.join(' | '));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
