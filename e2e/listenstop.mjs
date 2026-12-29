// Listen stops when its place closes (0.22.1): the left-hand pattern picker (Close, Keep, backdrop, Use, another Listen),
// the song Listen when the screen changes, the warm-up Listen when the screen changes.
// Counts browser notes still due (oscillators of open audio contexts that stop in the future) and piano notes sent.
// Run: python3 -m http.server 8123 & node e2e/listenstop.mjs
import { songMore } from './ui.mjs';
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };

const init = () => {
  const AC = window.AudioContext;
  const all = [];
  window.AudioContext = class extends AC { constructor(...a) { super(...a); this.__stops = []; all.push(this); } };
  window.webkitAudioContext = window.AudioContext;
  const stop = OscillatorNode.prototype.stop;
  OscillatorNode.prototype.stop = function (when) { this.context.__stops && this.context.__stops.push(when || 0); return stop.call(this, when); };
  window.__due = () => all.filter((c) => c.state !== 'closed').reduce((n, c) => n + c.__stops.filter((w) => w > c.currentTime).length, 0);
  window.__sent = 0;
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: (d) => { if ((d[0] & 0xf0) === 0x90 && d[2]) window.__sent++; } };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
  window.__midiOn = false;
  navigator.requestMIDIAccess = async () => { if (!window.__midiOn) throw new Error('no midi'); return access; };
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 832, height: 655 }, hasTouch: true, colorScheme: 'dark' });
await ctx.addInitScript(init);
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const sleep = (ms) => page.waitForTimeout(ms);
const due = () => page.evaluate(() => window.__due());
await page.goto(URL + '#/songs');
await sleep(400);

const openPicker = async () => { if (await page.$('[data-x=pats]')) await page.click('[data-x=pats]'); else { await songMore(page, 'ode'); await page.click('#sheet [data-x=lhlist][data-id=ode]'); } await sleep(300); };
const listen = async (pid) => { await page.click(`.sheet [data-x=plisten][data-v=${pid}]`); await sleep(250); };

// ---------- pattern picker ----------
await openPicker();
await listen('bass');
ok((await due()) > 0, 'picker Listen plays: ' + (await due()) + ' notes due');
await page.click('.sheet .btns [data-act=sheet]'); // Close
await sleep(150);
ok(!(await page.$('.sheet .prow')), 'picker closed');
ok((await due()) === 0, 'Close stops the picker Listen: ' + (await due()) + ' notes still due');

await openPicker();
await listen('bass');
await page.mouse.click(10, 640); // backdrop
await sleep(150);
ok(!(await page.$('.sheet .prow')) && (await due()) === 0, 'backdrop stops it: ' + (await due()));

await openPicker();
await listen('bass');
await page.click('.sheet .btns [data-act=sheet]'); // Keep (the row in use is selected: Keep is the second button)
await sleep(150);
ok((await due()) === 0, 'Keep stops it: ' + (await due()));

await openPicker();
await listen('bass');
const one = await due();
await listen('chord1');
const two = await due();
ok(two > 0 && two <= one + 40 && (await page.evaluate(() => document.querySelectorAll('.sheet .prow').length)) === 6, `a second Listen replaces the first (${one} then ${two} due, not both)`);
await page.click('.sheet .prow[data-v=chord1]');
await sleep(100);
await page.click('.sheet [data-x=puse]');
await sleep(300);
ok((await due()) === 0, 'Use stops it: ' + (await due()));

await page.click('[data-x=pats]').catch(() => {});
await sleep(250);
if (await page.$('.sheet .prow')) {
  await listen('bass');
  await page.evaluate(() => window.__piano.go('home'));
  await sleep(200);
  ok((await due()) === 0, 'leaving the song stops the picker Listen: ' + (await due()));
} else ok(false, 'Left hand button on the song screen');

// ---------- song Listen ----------
await page.evaluate(() => window.__piano.openSong('ode', 0));
await sleep(300);
await page.click('#lsBtn');
await sleep(250);
ok((await due()) > 0, 'song Listen plays');
await page.evaluate(() => window.__piano.go('songs'));
await sleep(150);
ok((await due()) === 0 || (await page.evaluate(() => !window.__tr.current() && !window.__piano.state().sp.playT)), 'leaving the song stops the song Listen (0.64.0: its sound bus is cut, the context stays): ' + (await due()));

// ---------- warm-up Listen ----------
await page.evaluate(() => window.__piano.go('warmups'));
await sleep(300);
await page.click('[data-act=preview]');
await sleep(250);
ok((await due()) > 0, 'warm-up Listen plays');
await page.evaluate(() => window.__piano.go('home'));
await sleep(150);
ok((await due()) === 0, 'leaving Warm-ups stops the warm-up Listen: ' + (await due()));

// warm-up Listen through the piano (MIDI out): no more notes after leaving
await page.evaluate(() => { window.__midiOn = true; });
await page.reload();
await sleep(600);
await page.evaluate(() => window.__piano.go('warmups'));
await sleep(300);
const hasOut = await page.evaluate(() => !!window.__piano.state().midi.outputId);
if (hasOut) {
  await page.click('[data-act=preview]');
  await sleep(600);
  const a = await page.evaluate(() => window.__sent);
  await page.evaluate(() => window.__piano.go('home'));
  await sleep(1500);
  const b = await page.evaluate(() => window.__sent);
  ok(a > 0 && b === a, `piano warm-up Listen stops on leaving (${a} sent, then ${b})`);
} else console.log('SKIP piano warm-up Listen: no MIDI output picked by default');

ok(!errors.length, 'no page errors: ' + errors.join(' | '));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
