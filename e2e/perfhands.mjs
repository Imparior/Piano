// Performance with one hand (0.25.4, Viktor 2026-12-11 "Хуль нельзя одну руку выбрать") and Piano click starting the line on
// the first note (a piano whose first click comes 600 ms after the app's estimate failed every note of a right run).
// Fake FP-10 from e2e/metrosrc.mjs; its real click phase is PHASE ms after the toggle. Fold 832x750 and phone 412.
// Run: python3 -m http.server 8123 & node e2e/perfhands.mjs
import { createRequire } from 'module';
import { framed, tempoSheet } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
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
const run = async (W, H) => {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
  await ctx.addInitScript(fakeRoland, {});
  const page = framed(await ctx.newPage());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL + '#/songs');
  await page.waitForTimeout(500);
  const sleep = (ms) => page.waitForTimeout(ms);
  const sp = () => page.evaluate(() => { const P = window.__piano.state().sp; return { from: P.from, to: P.to, hands: P.hands, rs: P.rs, mode: window.__piano.cfg().song.mode, cfgHands: window.__piano.cfg().song.hands }; });
  const pressed = () => page.evaluate(() => { const b = document.querySelector('#handSeg [aria-pressed=true]'); return b ? b.dataset.v : null; });
  // plays the run on the piano's real clicks (toggle arrival + PHASE), from two beats on
  const playRun = async (hands, PHASE) => {
    await page.click('#runBtn');
    await sleep(700);
    await page.evaluate(({ hands, PHASE }) => {
      const P = window.__piano.state().sp, F = window.__fake.P, bm = 60000 / F.bpm, bs = window.__piano.E.bars(P.song), b0 = bs[P.from].t;
      const c0 = F.clickAt + PHASE, start = c0 + Math.ceil((performance.now() + 300 - c0) / bm) * bm;
      P.notes.filter((n) => hands === 'B' || n.h === hands).forEach((n) => window.__fake.playAt(n.m, start + (n.t - b0) * bm + 10, Math.max(80, n.d * bm * 0.9)));
    }, { hands, PHASE });
    for (let k = 0; k < 80 && (await sp()).rs !== 'done'; k++) await sleep(250);
    return page.evaluate(() => { const P = window.__piano.state().sp, l = window.__piano.prog().log, lg = l[l.length - 1]; return { marks: P.T.states.map((s) => s.j).join(' '), hands: lg.hands, mode: lg.mode, pass: lg.pass, notes: lg.notes, res: document.getElementById('sres').textContent.replace(/\s+/g, ' ') }; });
  };
  await page.evaluate(() => { const c = window.__piano.cfg(); c.song.mode = 'notes'; c.song.metro = true; c.song.hands = 'B'; c.song.tempo.shchedryk = 50; window.__piano.openSong('shchedryk', 0, 'B'); });
  await sleep(400);
  await tempoSheet(page); await page.click('[data-act=mt-src][data-v=piano]'); await tempoSheet(page, false);
  await sleep(900);
  await page.evaluate((m) => window.__piano.songMode(m), 'perf');
  await sleep(300);
  ok((await page.$$('#handSeg button')).length === 3 && (await pressed()) === 'B', W + ': Performance shows Right / Left / Both, Both on');
  const box = await page.evaluate(() => { const r = document.getElementById('handSeg').getBoundingClientRect(); return r.right <= innerWidth + 0.5 && r.height > 20; });
  ok(box, W + ': the hand control fits the screen');
  await page.click('#handSeg [data-v=R]');
  await sleep(300);
  let s = await sp();
  ok(s.hands === 'R' && s.mode === 'perf' && s.cfgHands === 'B' && (await pressed()) === 'R', W + ': Right picked: Performance of the right hand, Learn hands kept: ' + JSON.stringify(s));
  ok(/right hand/i.test(await page.$eval('#tl .blank', (e) => e.textContent)), W + ': idle panel names the right hand');
  let r = await playRun('R', 600);
  ok(r.mode === 'perf' && r.hands === 'R' && r.pass === true && !/miss|early|late/.test(r.marks), W + ': right hand on piano clicks 600 ms off the estimate: every note on time, pass: ' + JSON.stringify({ ...r, res: undefined }));
  ok(/with the right hand: passed/.test(r.res) && /Performance step is both hands/.test(r.res), W + ': result says one hand is practice for the piece');
  const both = await page.evaluate(() => { const P = window.__piano.state().sp; return window.__piano.E.rangeChips(P.song, window.__piano.prog(), 0, 4, 'B').perf.runs; });
  ok(both === 0, W + ': the right-hand run is not a both-hands Performance run (' + both + ')');
  await page.evaluate((m) => window.__piano.songMode(m), 'notes');
  await sleep(300);
  s = await sp();
  ok(s.hands === 'B', W + ': Learn opens with the hands it had: ' + s.hands);
  await page.evaluate((m) => window.__piano.songMode(m), 'perf');
  await sleep(300);
  ok((await sp()).hands === 'R', W + ': back in Performance the right hand stays picked on this visit');
  await page.click('#handSeg [data-v=B]');
  await sleep(300);
  r = await playRun('B', 600);
  ok(r.hands === 'B' && r.pass === true && !/miss|early|late/.test(r.marks), W + ': both hands on piano clicks 600 ms off: every note on time: ' + JSON.stringify({ ...r, res: undefined }));
  ok(!errors.length, W + ': no page errors ' + errors.join(' | '));
  await ctx.close();
};
await run(832, 750);
await run(412, 915);
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
