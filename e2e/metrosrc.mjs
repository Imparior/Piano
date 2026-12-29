// App click | Piano click next to the Metronome switch of a song (0.23.0): where the metronome clicks, with a fake
// Roland FP-10 that answers SysEx like the FP-30 protocol (copied from e2e/pianometro.mjs). Fold 832x655 and phone 412.
// Run: python3 -m http.server 8123 & node e2e/metrosrc.mjs   (SHOTS=dir saves screenshots)
import { createRequire } from 'module';
import { framed, tempoSheet } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };

const fakeRoland = ({ refuse = false, silent = false } = {}) => {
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
    if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return silent ? null : toApp([0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x19, 0x03, 0x00, 0x00, 0x10, 0x01, 0x00, 0x00, 0xf7]);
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
const run = async (W, H, opt) => {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block', deviceScaleFactor: shots ? 2 : 1 });
  await ctx.addInitScript(fakeRoland, opt);
  const page = framed(await ctx.newPage());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL + '#/songs');
  await page.waitForTimeout(500);
  const sleep = (ms) => page.waitForTimeout(ms);
  const tag = W + (opt.silent ? '-silent' : opt.refuse ? '-refuse' : '');
  const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${tag}.png` }); };
  const src = () => page.evaluate(() => { const e = [...document.querySelectorAll('[data-ms=metro] .ms-r')].find((r) => r.querySelector('[data-act=mt-src]')); const p = e && e.querySelector('[aria-pressed=true]'); return { html: e ? e.textContent.trim() : null, on: p ? p.dataset.v : '', piano: !!window.__piano.cfg().pianoMetro, pm: window.__piano.state().pm().phase }; });
  await page.evaluate(() => { const c = window.__piano.cfg(); c.song.mode = 'notes'; c.song.metro = false; window.__piano.openSong('ode', 0, 'R'); });
  await sleep(400);
  await tempoSheet(page); // 0.103.0: where the click comes from stands in Tempo and click
  let s = await src();
  ok(/Comes from/.test(s.html) && /Piano/.test(s.html) && /Phone/.test(s.html) && s.on === 'phone', tag + ': the control shows next to Metronome with App click on: ' + JSON.stringify(s));
  const box = await page.evaluate(() => { const r = document.querySelector('[data-act=mt-src][data-v=phone]').getBoundingClientRect(); return { r: [r.left, r.top, r.right, r.bottom], vw: innerWidth }; });
  ok(box.r[2] <= box.vw + 0.5, tag + ': the control fits the screen width: ' + JSON.stringify(box));
  await shot('ms1-app');
  await tempoSheet(page); await page.click('[data-act=mt-src][data-v=piano]');
  await sleep(opt.silent ? 3600 : 900); // the app asks three times, 1 s each
  s = await src();
  if (opt.refuse) {
    ok(!s.piano && s.on === 'phone', tag + ': SysEx refused: the option stays off, App click: ' + JSON.stringify(s));
  } else if (opt.silent) {
    ok(s.piano && s.on === 'piano' && /did not answer: it is sent the metronome anyway, the phone does not click/.test(s.html), tag + ': no answer: says the phone does not click: ' + JSON.stringify(s));
    await page.evaluate(() => { window.__fake.P.oscs = 0; });
    await tempoSheet(page, false); await page.click('#clkBtn');
    await sleep(1500);
    // 0.49.3 (Viktor 2026-12-14): Piano click never gives the click back to the phone; the piano is sent the metronome anyway
    const o = await page.evaluate(() => ({ oscs: window.__fake.P.oscs, on: window.__fake.P.on }));
    ok(o.oscs === 0 && o.on, tag + ': Metronome on: the piano clicks, the phone does not ' + JSON.stringify(o));
    await shot('ms3-noanswer');
    await tempoSheet(page, false); await page.click('#clkBtn');
  } else {
    ok(s.piano && s.on === 'piano' && s.pm === 'ready' && !/answered|Waiting|Asking/.test(s.html), tag + ': Piano click: the piano answered: ' + JSON.stringify(s));
    await page.evaluate(() => { window.__fake.P.oscs = 0; });
    await tempoSheet(page, false); await page.click('#clkBtn');
    await sleep(1200);
    let P = await page.evaluate(() => ({ on: window.__fake.P.on, oscs: window.__fake.P.oscs, bpm: window.__fake.P.bpm }));
    ok(P.on && P.oscs === 0, tag + ': Metronome on: the piano clicks, the app does not: ' + JSON.stringify(P));
    await shot('ms2-piano');
    await tempoSheet(page); await page.click('[data-act=mt-src][data-v=phone]');
    await sleep(900);
    P = await page.evaluate(() => ({ on: window.__fake.P.on, oscs: window.__fake.P.oscs }));
    s = await src();
    ok(!P.on && P.oscs >= 1 && !s.piano && s.on === 'phone', tag + ': App click while running: the piano stops, the app clicks: ' + JSON.stringify({ ...P, ...s }));
    await tempoSheet(page, false); await page.click('#clkBtn');
    // the option is the one of Settings › Piano
    await tempoSheet(page); await page.click('[data-act=mt-src][data-v=piano]');
    await sleep(800);
    await page.evaluate(() => window.__piano.go('settings'));
    await sleep(300);
    const set = await page.evaluate(() => { const b = document.querySelector('[data-act=pm-tog][data-v=piano]'); return b && b.getAttribute('aria-pressed'); });
    ok(set === 'true', tag + ': Settings › Piano shows the click comes from Piano');
  }
  ok(!errors.length, tag + ': no page errors ' + errors.join(' | '));
  await ctx.close();
};
await run(832, 655, {});
await run(412, 915, {});
await run(832, 655, { silent: true });
await run(832, 655, { refuse: true });
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
