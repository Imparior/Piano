// Free Flow (0.80.0, stage F3) in a real browser with a MIDI piano: the reference try gives its known numbers on the screen,
// slow playing, pauses, going back, a bar left out, a later start, the loop, Stop, the cable, the app put away, the eye from
// memory; the strict modes stay as they were. Guided (0.83.0, stage F6): the click on the audio clock, two bars sat out, the
// loop, the count-in, the piano's own click, the soft piano guide, Stop and the app put away. Every part has its own page,
// they run side by side.
// Run: python3 -m http.server 8123 & node e2e/flow.mjs
import { createRequire } from 'module';
import fs from 'fs';
import * as E from '../js/engine/index.js';
import { SHCHEDRYK as SONG } from '../js/songs/shchedryk.js';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const F = JSON.parse(fs.readFileSync(new globalThis.URL('../test/fixtures/flow-reference.json', import.meta.url)));

// bars [from, to) (0-based) as keys at a tempo; pause = { bar: ms more before it }
const BARS = E.bars(SONG);
function part(from, to, bpm, { hands = 'B', pause = {}, at = 0 } = {}) {
  const bm = 60000 / bpm, W = E.writtenOnsets(E.sliceNotes(SONG, from, to, hands)), keys = [];
  let add = at;
  for (const w of W) {
    const b = BARS.findIndex((x) => Math.abs(x.t - w.t) < 1e-6);
    if (b > from && pause[b]) add += pause[b];
    for (const n of w.ns) keys.push([Math.round((w.t - W[0].t) * bm + add), n.m, Math.round(Math.min(n.d * bm * 0.8, 0.4 * bm))]);
  }
  return keys;
}
const end = (keys) => Math.max(...keys.map((k) => k[0]));

const init = (o) => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  // what the app sends to the piano: [bytes, ms it is due]; with __echo the piano sends it back, as some do
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: (d, t) => { const due = t ?? performance.now(); window.__sent.push([Array.from(d), due]); if (d[0] === 0xf0) setTimeout(() => sysex([...d]), 20); if (window.__echo) setTimeout(() => send(Array.from(d), due + 40), Math.max(0, due + 40 - performance.now())); } };
  // the piano's metronome (only the messages the app uses, as e2e/pmall.mjs)
  const P = { on: false, bpm: 0 };
  const sum = (b) => (0x80 - (b.reduce((a, x) => a + x, 0) % 0x80)) & 0x7f;
  const dt1 = (addr, data) => [0xf0, 0x41, 0x10, 0, 0, 0, 0x28, 0x12, ...addr, ...data, sum([...addr, ...data]), 0xf7];
  const sysex = (d) => {
    if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return send([0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x19, 0x03, 0x00, 0x00, 0x10, 0x01, 0x00, 0x00, 0xf7]);
    if (d[1] !== 0x41 || d[6] !== 0x28) return;
    const a = d.slice(8, 12).map((x) => x.toString(16).padStart(2, '0')).join(''), data = d.slice(12, -2);
    if (d[7] === 0x12) { if (a === '01000509') { P.on = !P.on; send(dt1([1, 0, 1, 0x0f], [P.on ? 1 : 0])); } if (a === '01000309') P.bpm = data[0] * 128 + data[1]; }
    if (d[7] === 0x11 && a === '01000100') { const b = new Array(0x40).fill(0); b[0x0f] = P.on ? 1 : 0; b[0x08] = P.bpm >> 7; b[0x09] = P.bpm & 0x7f; send(dt1([1, 0, 1, 0], b)); }
  };
  window.__pm = P;
  // every sound the app starts on the audio clock: [time (s), 'click' | 'word', Hz]
  window.__snd = [];
  for (const [C, kind] of [[OscillatorNode, 'click'], [AudioBufferSourceNode, 'word']]) { const st = C.prototype.start; C.prototype.start = function (t) { window.__snd.push([t, kind, this.frequency ? this.frequency.value : 0]); return st.call(this, t); }; }
  window.__sent = [];
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  navigator.permissions.query = async () => ({ state: 'granted' });
  const send = (d, t) => input.onmidimessage && input.onmidimessage({ data: d, timeStamp: t ?? performance.now() });
  // never before t: a timer may fire 1 ms early, and the app clamps a key time that lies ahead to now (midi.js when())
  const at = (t, f) => new Promise((r) => { const go = () => { if (performance.now() < t) return void setTimeout(go, 1); f(); r(); }; setTimeout(go, Math.max(0, t - performance.now())); });
  window.__fake = {
    // the keys carry their planned times, as a real piano's do: a busy test machine does not change the rhythm
    play(keys) { const t0 = performance.now() + 60; return Promise.all(keys.flatMap(([t, m, hold, v = 80]) => [at(t0 + t, () => send([0x90, m, v], t0 + t)), at(t0 + t + hold, () => send([0x80, m, 0], t0 + t + hold))])); },
    unplug() { input.state = 'disconnected'; access.inputs.delete('in1'); if (access.onstatechange) access.onstatechange({ port: input }); },
    hide(on) { Object.defineProperty(document, 'hidden', { configurable: true, get: () => on }); document.dispatchEvent(new Event('visibilitychange')); },
  };
  if (!localStorage.getItem('piano.settings')) localStorage.setItem('piano.settings', JSON.stringify({ song: { mode: o.mode, hands: 'B', kbOff: true, sv: 1, sv2: 1, shch2: 1 }, ...(o.cfg || {}) }));
};

const browser = await chromium.launch();
async function open(from, to, { mode = 'notes', w = 882, h = 740, flow = true, cfg = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
  await ctx.addInitScript(init, { mode, cfg });
  const page = framed(await ctx.newPage()), errors = [];
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL + '#/songs');
  await page.evaluate(() => window.__piano.arcReady);
  await page.click('[data-act=song-open][data-id=shchedryk]');
  if (flow) await page.click('#axFlow');
  const p = {
    page, errors,
    sleep: (ms) => page.waitForTimeout(ms),
    play: (keys) => page.evaluate((k) => __fake.play(k), keys),
    log: () => page.evaluate(() => window.__piano.prog().log),
    text: (id) => page.evaluate((i) => document.getElementById(i).textContent, id),
    // the whole result (0.105.0): the line under the notes, the copper button, the numbers, and Details behind them
    async res() {
      const main = await page.evaluate(() => [document.getElementById('sfb').textContent, document.getElementById('nxd').textContent, ...[...document.querySelectorAll('#sres .stat > div')].map((d) => [...d.children].map((e) => e.textContent).join(' '))].join(' | '));
      if (!(await page.$('#sres [data-v=more]'))) return main;
      await page.click('#sres [data-v=more]');
      const more = await page.evaluate(() => [...document.querySelectorAll('#flsheet p, #flsheet .prow2, #flsheet dt')].map((e) => (e.tagName === 'DT' ? e.textContent + ' ' + e.nextElementSibling.textContent : e.classList.contains('prow2') ? [...e.querySelectorAll('.t, .meta, .num')].map((x) => x.textContent).join(' ') : e.textContent)).join(' | '));
      await page.click('#flsheet [data-v=close]');
      return main + ' || ' + more;
    },
    nums: () => page.evaluate(() => document.querySelectorAll('#sres .stat > div').length),
    async compare() { await page.click('#sres [data-v=more]'); await page.click('#flCmp'); },
    red: () => page.evaluate(() => document.querySelectorAll('#tl .bad, #tl .wrg, #tl .past').length),
    cursor: () => page.evaluate(() => { const c = document.querySelector('#tl .fcur[visibility=visible]'); return c ? { x: +c.getAttribute('x'), sys: c.closest('svg').dataset.sys } : null; }),
    done: (n) => page.waitForFunction((k) => window.__piano.prog().log.length >= k, n, { timeout: 12000 }),
    async bars(f, t) {
      const set = (sel, v) => page.evaluate(([s, x]) => { const e = document.querySelector(s); e.value = x; e.dispatchEvent(new Event('change', { bubbles: true })); }, [sel, String(v)]);
      await set('[data-act=song-to]', BARS.length); await set('[data-act=song-from]', f); await set('[data-act=song-to]', t);
      await page.waitForTimeout(150);
    },
    async close() { ok(!errors.length, 'no page errors: ' + errors.join(' | ')); await ctx.close(); },
  };
  await p.bars(from, to);
  return p;
}
const last = (l) => l[l.length - 1] || {};

/* ---------- the reference try: the numbers of the hand-off on the screen ---------- */
async function reference() {
  const p = await open(F.from, F.to, { mode: 'recall' });
  ok(/Play when you want/.test(await p.text('sfb')) && (await p.text('runBtn')) === 'Play', 'the screen opens ready, no countdown');
  ok(await p.page.evaluate(() => { const g = [...document.querySelectorAll('#tl g.nt')]; return g.length > 10 && g.every((e) => getComputedStyle(e).visibility === 'hidden'); }), 'from memory the notes are hidden before he plays');
  const run = p.play(F.keys.map(([t, m, h]) => [t, m, h ?? 300]));
  await p.sleep(3500);
  const seen = await p.page.evaluate(() => { const g = [...document.querySelectorAll('#tl g.nt')], v = g.filter((e) => getComputedStyle(e).visibility !== 'hidden'); return [v.length, g.length]; });
  ok(seen[0] > 2 && seen[0] < seen[1] && (await p.text('runBtn')) === 'Stop' && !(await p.red()), 'notes come out as his hands reach them, nothing is red: ' + seen);
  await run; await p.done(1);
  const res = await p.res(), e = last(await p.log());
  for (const s of ['100 % right notes', '92 % in time', 'No stopping 81 %', '0 of 3 bar lines without a wait', '85 your bpm', 'All notes are right']) ok(res.includes(s), 'the result says ' + s);
  ok(/Hands together [^|]*100 %/.test(res), 'the result says how the hands land together');
  ok(/You wait before every new bar/.test(res), 'and names the pauses: ' + res.slice(0, 120));
  ok(e.mode === 'recall' && e.range === '16-20' && e.errs === 0 && !e.hint && !e.ab && e.metro === false && e.stage === 'practice' && e.fl.c === 'free' && Math.abs(e.fl.bpm - 85.2) < 0.25 && e.fl.rh === 0.92 && e.fl.co === 0.81, 'stored as a Recall try with its Flow numbers: ' + JSON.stringify(e.fl));
  ok(e.keys.length === F.keys.length && e.keys.every((k) => k[5] === 1 && k[3] != null), 'every key is stored right, with its hold time');
  const streak = await p.page.evaluate(() => { const x = window.__piano.prog().songs.shchedryk.ranges['16-20']; return x && x.modes.B.c; });
  ok(streak && streak.streak === 1, 'a clean pass counts as a clean run: ' + JSON.stringify(streak));
  await p.close();
}

/* ---------- 25 bpm, and a wrong key on the way ---------- */
async function slow() {
  const p = await open(16, 18), keys = part(16, 18, 25);
  const wrong = [keys[4][0] + 500, 61, 200]; // C♯ between two notes
  const run = p.play([...keys, wrong].sort((a, b) => a[0] - b[0]));
  await p.sleep(wrong[0] + 250);
  ok(!(await p.red()) && /Playing/.test(await p.text('sfb')), 'a wrong key: nothing turns red, nothing stops');
  await run; await p.done(1);
  const e = last(await p.log()), res = await p.res();
  ok(Math.abs(e.fl.bpm - 25) < 1.5 && e.fl.co === 1 && /Waits none/.test(res) && !/You wait/.test(res), '25 bpm is no pause: ' + JSON.stringify(e.fl) + ' ' + res.slice(0, 60));
  ok(e.errs === 1 && e.keys.filter((k) => k[5] === 0).length === 1 && /1 extra key/.test(res), 'the wrong key is in the result');
  ok(!/% in time|No stopping \d/.test(res), 'a short pass shows no percentages but the notes: ' + res);
  await p.close();
}

/* ---------- going back a bar, a bar left out, a later start, a pause ---------- */
async function places() {
  const p = await open(20, 24), a = part(20, 22, 110), b = part(21, 24, 110, { at: end(a) + 1500 });
  await p.play([...a, ...b]); await p.done(1);
  let e = last(await p.log()), res = await p.res();
  ok(e.range === '20-24' && !e.ab && e.errs === 0 && /ou went back once/.test(res), 'going back a bar is no mistake: ' + JSON.stringify([e.range, e.errs]) + ' ' + res.slice(0, 160));
  const c = part(20, 21, 110), d = part(22, 24, 110, { at: end(c) + 545 });
  await p.play([...c, ...d]); await p.done(2);
  e = last(await p.log());
  ok(e.range === '20-24' && !e.ab && e.errs > 0 && e.lo.length > 0, 'a bar left out: the pass goes on to the end, its notes are missed: ' + e.errs);
  await p.play([[0, 61, 90], [300, 63, 90], [600, 66, 90]]); await p.sleep(300);
  ok((await p.log()).length === 2 && /press Play again/.test(await p.text('sfb')), 'after a result other notes do not start a pass, the line says how');
  await p.page.click('#runBtn');
  ok(/at any bar/.test(await p.text('sfb')) && (await p.text('runBtn')) === 'Stop', 'Play arms it');
  await p.play(part(21, 24, 110, { pause: { 23: 700 } })); await p.done(3);
  e = last(await p.log()); res = await p.res();
  ok(e.range === '21-24' && e.errs === 0 && /You wait before bar 24/.test(res), 'a start at bar 22 is a try of bars 22-24: ' + e.range + ' ' + res.slice(0, 60));
  await p.close();
}

/* ---------- the loop: three passes without touching the screen; Stop ---------- */
async function loop() {
  const p = await open(16, 18), one = part(16, 18, 120), L = end(one) + 500;
  await p.page.click('#flLoop');
  ok((await p.page.getAttribute('#flLoop', 'aria-pressed')) === 'true', 'the loop is on');
  await p.play([0, 1, 2].flatMap((i) => part(16, 18, 120, { at: i * L }))); await p.done(3);
  const l = await p.log();
  ok(l.length === 3 && l.every((e) => e.errs === 0 && !e.ab && e.range === '16-18' && e.keys.length === one.length), 'three passes in a row are three tries');
  ok((await p.nums()) === 0 && !(await p.text('nxd')) && /The next pass starts when you play/.test(await p.text('sfb')), 'the result does not stand in the way');
  await p.page.click('#flRes');
  ok(/100 % right notes/.test(await p.res()), 'and opens with one tap');
  const x0 = await p.cursor();
  await p.play(one.slice(0, 8)); await p.sleep(100);
  const x1 = await p.cursor();
  ok(x1 && (!x0 || x1.x > x0.x), 'the cursor is where his hands are');
  await p.page.click('#runBtn'); await p.sleep(100);
  const e = last(await p.log());
  ok(e.ab === 1 && e.end === 'stopped' && e.step > 0 && e.step < e.steps && /You stopped in bar/.test(await p.text('sfb')), 'Stop keeps what was played: ' + JSON.stringify([e.end, e.step, e.steps]));
  await p.close();
}

/* ---------- the cable, the app put away, another screen, a brushed key ---------- */
async function broken() {
  const p = await open(16, 20), some = part(16, 20, 120).slice(0, 14);
  await p.play(some);
  await p.page.evaluate(() => __fake.hide(true)); await p.page.evaluate(() => __fake.hide(false));
  await p.sleep(100);
  let l = await p.log();
  ok(l.length === 1 && l[0].ab === 1 && l[0].end === 'left' && l[0].keys.length === some.length, 'the app put away: the pass ends there and is kept');
  await p.page.evaluate(() => __fake.play([[0, 74, 80]])); await p.sleep(100);
  await p.page.click('#runBtn'); await p.sleep(100);
  ok((await p.log()).length === 1, 'one brushed key is no try');
  await p.play(some); await p.page.click('.ftop [data-go=songs]'); await p.sleep(200);
  l = await p.log();
  ok(l.length === 2 && l[1].end === 'left', 'leaving the screen keeps the pass');
  await p.page.click('[data-act=song-open][data-id=shchedryk]'); await p.page.waitForSelector('#axFlow');
  ok(!(await p.page.$('#flLoop')), '‹ turned Flow off: the piece opens in Learn (0.103.0)');
  await p.page.click('#axFlow'); await p.page.waitForSelector('#flLoop'); await p.bars(16, 20);
  await p.play(some); await p.page.evaluate(() => __fake.unplug()); await p.sleep(200);
  l = await p.log();
  ok(l.length === 3 && l[2].end === 'left' && /The piano disconnected/.test(await p.text('sfb')), 'the cable out: the pass is kept, the line says it: ' + (await p.text('sfb')));
  await p.close();
}

/* ---------- from memory with the eye held; the strict modes ---------- */
async function eyeAndStrict() {
  const p = await open(16, 18, { mode: 'recall', w: 412, h: 915 }), keys = part(16, 18, 60);
  const fit = await p.page.evaluate(() => { const m = document.querySelector('.ftop'); return [document.documentElement.scrollWidth, innerWidth, document.querySelector('#runBtn').getBoundingClientRect().right, innerWidth - 8, m.scrollWidth, m.clientWidth]; });
  ok(fit[0] <= fit[1] && fit[2] <= fit[3] && fit[4] <= fit[5], 'the phone screen fits: ' + fit);
  const run = p.play(keys);
  await p.sleep(1300);
  await p.page.keyboard.down('Backquote'); await p.sleep(700);
  ok(await p.page.evaluate(() => [...document.querySelectorAll('#tl g.nt')].every((e) => getComputedStyle(e).visibility !== 'hidden')), 'the eye held shows the notes ahead');
  await p.page.keyboard.up('Backquote'); await run; await p.done(1);
  let e = last(await p.log());
  ok(e.hint === 1 && e.hints.length === 1 && e.hints[0][1] > 400 && e.errs === 0, 'the hold is stored and the pass does not count as from memory: ' + JSON.stringify(e.hints));
  await p.page.evaluate(() => document.getElementById('axLearn').click()); await p.sleep(200);
  ok(!(await p.page.$('#flLoop')) && await p.page.$('#hintBtn'), 'Practice is Recall as before');
  await p.page.click('#shNotes'); await p.sleep(200);
  await p.play([[0, 61, 100]]); await p.sleep(80);
  ok((await p.red()) > 0, 'Learn marks a wrong key red as before');
  await p.page.click('#axPerform'); await p.sleep(200);
  ok((await p.text('runBtn')) === 'Start', 'Perform has its Start');
  await p.page.click('#axFlow'); await p.sleep(200);
  ok(await p.page.$('#flLoop') && /notes on the sheet/.test(await p.text('phMeta')), 'and Flow opens from Perform with the notes');
  await p.close();
}

/* ---------- the result on the sheet (F4): the line under the notes, the tapped move, Practice, an old try ---------- */
const ribbon = (p) => p.page.evaluate(() => [...document.querySelectorAll('#tl svg.song')].map((svg) => {
  const heads = [...svg.querySelectorAll('g.nt ellipse.nh, g.nt path.nh')].map((e) => (e.hasAttribute('cx') ? +e.getAttribute('cx') : +/translate\(([-\d.]+)/.exec(e.getAttribute('transform'))[1] + 5.9));
  const pieces = [...svg.querySelectorAll('.rib')].map((g) => ({ k: g.getAttribute('class'), x: +g.querySelector('.rb').getAttribute('x') }));
  // a piece that starts left of the first head is the lead of a move from the line before
  return { n: pieces.length, first: pieces.length ? [...pieces].sort((a, b) => a.x - b.x)[0] : null, off: pieces.filter((q) => q.x > heads[0] - 8 && !heads.some((h) => Math.abs(h - 7 - q.x) <= 1.2)).length };
}));
const reachable = (p) => p.page.evaluate(() => { const r = document.querySelector('#tl .rib.k-pause .rbhit').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });

async function sizes() {
  const keys = F.keys.map(([t, m, h]) => [t, m, h ?? 300]);
  for (const [w, h] of [[882, 740], [740, 882], [412, 915], [1600, 800]]) {
    const p = await open(F.from, F.to, { mode: 'recall', w, h });
    await p.play(keys); await p.done(1); await p.sleep(500);
    const sys = await ribbon(p), hit = await reachable(p);
    ok(sys.reduce((a, q) => a + q.n, 0) === 15 && sys.every((q) => !q.off), w + 'x' + h + ': a piece per move, on the x of its note head: ' + JSON.stringify(sys.map((q) => [q.n, q.off])));
    ok(hit[0] >= 40 && hit[1] >= 44, w + 'x' + h + ': a pause can be tapped: ' + hit);
    if (sys.length > 1) ok(/k-pause/.test(sys[1].first.k), w + 'x' + h + ': the pause over the line break stands on the new line: ' + JSON.stringify(sys[1].first));
    await p.close();
  }
}

async function tapped() {
  const p = await open(F.from, F.to, { mode: 'recall' }), keys = F.keys.map(([t, m, h]) => [t, m, h ?? 300]);
  await p.play(keys); await p.done(1);
  await p.page.click('#runBtn'); await p.play(keys); await p.done(2); await p.sleep(200);
  await p.page.click('#tl .rib.k-pause .rbhit');
  await p.page.waitForFunction(() => /Your last/.test(document.getElementById('flsheet').textContent), null, { timeout: 8000 });
  let t = await p.text('flsheet');
  ok(/Bar 17 into 18/.test(t) && /You waited about 0\.5 s/.test(t) && /Your last 2 tries: 2 with a wait here/.test(t) && /Expected at your tempo704 ms/.test(t) && /Played1228 ms/.test(t), 'a tapped pause says what happened: ' + t.slice(0, 420));
  ok(await p.page.evaluate(() => document.querySelectorAll('#tl .rib.sel').length === 1), 'and is marked under the notes');
  await p.page.click('#flsheet [data-v=close]');
  ok(!(await p.page.isVisible('#flsheet')), 'the panel closes');
  await p.page.click('#sres [data-v=more]');
  t = await p.text('flsheet');
  ok(/Your tempo[^|]*85 bpm/.test(t) && /Waits3, 1\.7 s in total/.test(t) && /Longest part without a wait1 bar/.test(t), 'Details: ' + t.slice(0, 160));
  await p.page.click('#flsheet [data-v=close]');
  ok((await p.text('nxd')) === 'Fix 18 into 19', 'the one recommendation is the longest pause');
  await p.page.click('#nxd [data-v=rec]'); await p.sleep(200);
  ok((await p.text('phName')) === 'Bar 18 into 19' && /1\. Listen/.test(await p.text('fltrh')), 'Practice opens the Transition Trainer on that pause (F8): ' + (await p.text('phName')));
  await p.page.click('#trBack'); await p.sleep(300);
  ok((await p.text('phName')) === 'Bars 17–20' && (await p.page.isVisible('#sres .stat')), 'and Back returns to the result');
  // an old try, from Progress: in the Flow screen's Setup, and on the strict screen under the staff
  for (const where of ['flow', 'strict']) {
    if (where === 'flow') await p.page.click('#setupBtn');
    else { await p.page.evaluate(() => document.getElementById('axLearn').click()); await p.sleep(200); ok(!(await p.page.$('#flLoop')), 'Practice is the strict screen'); }
    await p.page.locator('#satw .atb').first().click(); await p.sleep(200);
    await p.page.locator('#satw [data-v^="show:"]').click(); await p.sleep(400);
    ok(await p.page.$('#tl .rib.k-pause') && /A try of /.test(await p.text('sfb')) && /You wait before every new bar/.test(await p.text('sfb')) && (await p.nums()) >= 4, 'an old try is shown on the notes (' + where + '): ' + (await p.text('sfb')));
  }
  await p.close();
}

/* ---------- hear it (F5) ---------- */
async function hear() {
  const p = await open(F.from, F.to, { mode: 'recall' });
  await p.play(F.keys.map(([t, m, h], i) => [t, m, h ?? 300, 40 + (i % 5) * 12])); await p.done(1); await p.sleep(400);
  const e = last(await p.log());
  const line = () => p.text('sfb'), run = () => p.text('runBtn');
  const reset = () => p.page.evaluate(() => { window.__sent.length = 0; });
  const ons = () => p.page.evaluate(() => window.__sent.filter(([d]) => d[0] === 0x90 && d[2] > 0).map(([d, t]) => [t, d[1], d[2]]));
  const offs = () => p.page.evaluate(() => window.__sent.filter(([d]) => d[0] === 0x80).map(([d, t]) => [t, d[1]]));
  const stopped = () => p.page.waitForFunction(() => document.getElementById('runBtn').textContent === 'Play', null, { timeout: 30000 });
  await p.compare(); await p.sleep(200);
  ok(/My playing/.test(await line()) && (await run()) === 'Play' && (await p.page.$('#flLoop:visible')) == null && (await ons()).length === 0, 'Compare opens on Mine, nothing sounds by itself');
  await reset(); await p.page.evaluate(() => { window.__echo = true; });
  // the browser's guess of its sound delay moves while this plays (Chrome: 0 at first, then 32 ms): the piano must not feel it
  await p.page.evaluate(() => { window.__lat = 0; Object.defineProperty(AudioContext.prototype, 'outputLatency', { configurable: true, get: () => window.__lat }); });
  await p.page.click('.flcmpbar [data-v="what:mine"]'); await p.sleep(1500);
  await p.page.evaluate(() => { window.__lat = 0.032; });
  const c1 = await p.cursor(); await p.sleep(2500);
  const c2 = await p.cursor();
  ok(c1 && c2 && (c1.x !== c2.x || c1.sys !== c2.sys) && (await run()) === 'Stop', 'the cursor follows his playing: ' + JSON.stringify([c1, c2]));
  await stopped(); await p.sleep(500);
  const mine = await ons(), k = e.keys;
  const off = Math.max(...mine.map(([t], i) => Math.abs((t - mine[0][0]) - (k[i][0] - k[0][0]))));
  ok(mine.length === k.length && mine.every(([, m, v], i) => m === k[i][1] && v === k[i][2]) && off < 1, `mine: ${mine.length}/${k.length} keys, his velocities, ${off.toFixed(2)} ms off the stored times`);
  const up = await offs();
  const hold = Math.max(...mine.map(([t, m], i) => { const q = up.find(([u, x]) => x === m && u >= t); return q ? Math.abs(q[0] - t - k[i][3]) : 1e9; }));
  ok(hold < 2, 'and held as long as he held them (' + hold.toFixed(2) + ' ms)');
  ok((await p.log()).length === 1 && /bpm|Mine|My playing/.test(await line()), 'what the piano sends back starts no pass');
  await p.page.evaluate(() => { window.__echo = false; });
  // the written notes: at the target tempo, then both in turn
  await reset(); await p.page.click('.flcmpbar [data-v="what:tgt"]'); await stopped(); await p.sleep(300);
  const t = await ons(), W = E.writtenOnsets(E.sliceNotes(SONG, F.from, F.to, 'B')), span = t[t.length - 1][0] - t[0][0], want = (W[W.length - 1].t - W[0].t) * (60000 / SONG.bpm);
  ok(t.length === E.sliceNotes(SONG, F.from, F.to, 'B').length && Math.abs(span - want) < 1, `correct at ${SONG.bpm} bpm: ${t.length} notes over ${Math.round(span)} ms`);
  await reset(); await p.page.click('.flcmpbar [data-v="what:both"]'); await p.sleep(400);
  ok(/Now: yours/.test(await line()), 'both in turn says whose turn it is');
  await p.page.waitForFunction(() => /Now: correct/.test(document.getElementById('sfb').textContent), null, { timeout: 20000 });
  ok(true, 'then the correct one');
  // Stop: at once, nothing left sounding
  await p.page.click('#runBtn'); const at = await p.page.evaluate(() => performance.now()); await p.sleep(900);
  const after = (await ons()).filter(([x]) => x > at + 650), left = await p.page.evaluate(() => { const on = new Map(); for (const [d, t] of [...window.__sent].sort((a, b) => a[1] - b[1])) { if (d[0] === 0x90) on.set(d[1], t); else if (d[0] === 0x80) on.delete(d[1]); } return on.size; });
  ok((await run()) === 'Play' && !after.length && !left, 'Stop ends it, no note left down: ' + after.length + ' / ' + left);
  // a key of his stops it
  await p.page.click('#runBtn'); await p.sleep(500);
  await p.play([[0, 30, 100]]); await p.sleep(200);
  ok((await run()) === 'Play' && (await p.log()).length === 1 && await p.page.$('.flcmpbar'), 'a key of his stops it; Compare stays');
  // Together under More, and the phone instead of the piano
  await p.page.click('#flMore'); await p.page.click('.flcmpmore [data-v="out:phone"]');
  await reset(); await p.page.click('.flcmpmore [data-v="what:over"]'); await p.sleep(1200);
  ok(/Together/.test(await line()) && (await run()) === 'Stop' && !(await ons()).length, 'Together, on the phone: nothing goes to the piano');
  await p.page.click('#flBack'); await p.sleep(200);
  ok(!(await p.page.$('.flcmpbar')) && (await run()) === 'Play again' && /You wait/.test(await p.text('sfb')) && (await p.nums()) >= 4, 'Back returns to the result: ' + [await run(), await p.text('sfb'), await p.nums()]);
  // one connection, from the card of a pause
  await p.page.locator('#tl .rib.k-pause').nth(1).click(); await p.sleep(200);
  await p.page.click('#flsheet [data-v=compare]'); await p.sleep(300);
  ok(/Bar 18 into 19: Now: yours/.test(await line()) && (await run()) === 'Stop', 'Compare on a pause plays that connection: ' + await line());
  await p.page.click('#runBtn'); await reset();
  await p.page.click('.flcmpmore [data-v="out:piano"]').catch(async () => { await p.page.click('#flMore'); await p.page.click('.flcmpmore [data-v="out:piano"]'); });
  await p.page.click('.flcmpbar [data-v="what:mine"]'); await stopped(); await p.sleep(300);
  const seam = await ons();
  ok(seam.length >= 3 && seam.length < k.length / 2, 'mine of the connection alone: ' + seam.length + ' keys');
  await p.page.click('.flcmpbar [data-v=whole]'); await p.sleep(200);
  ok(!(await p.page.$('.flcmpbar [data-v=whole]')) && !/Bar 18/.test(await line()), 'Whole pass widens it');
  // his first notes leave Compare and start a new pass
  await p.page.click('#runBtn'); await p.sleep(300);
  await p.play(part(F.from, F.to, 90)); await p.done(2);
  ok((await p.log()).length === 2 && !(await p.page.$('.flcmpbar')), 'the first notes start a new pass');
  await p.close();
}

async function long() {
  const p = await open(8, 24), keys = part(8, 24, 110, { pause: { 20: 900 } });
  await p.play(keys); await p.done(1); await p.sleep(600);
  const view = await p.page.evaluate(() => { const b = document.querySelector('#tl .stbox'), r = b.getBoundingClientRect(), q = document.querySelector('#tl .rib.k-stop .rb').getBoundingClientRect(); return [b.scrollHeight > b.clientHeight, q.top >= r.top - 1 && q.bottom <= r.bottom + 1, document.querySelectorAll('#tl svg.song').length]; });
  ok(view[0] && view[1] && view[2] > 2, 'a long range scrolls, the line of the pause in view: ' + view);
  await p.close();
}

/* ---------- Guided, fixed tempo (F6) ---------- */
// keys [[ms after beat 0 of the click, midi, hold]] played on the click of the job that runs
const onClick = (p, keys) => p.page.evaluate((k) => { const t0 = window.__tr.current().t0 - performance.now() - 60; return __fake.play(k.map(([t, m, h]) => [t0 + t, m, h])); }, keys);
const job = (p) => p.page.evaluate(() => { const J = window.__tr.current(); return J && { t0: J.t0, at0: J.map.timeOf(0), mpb: J.map.mpb(0), cin: J.ci.bars, sub: J.sub }; });
const FIXED = { flow: { on: false, mode: 'free', loop: false, tempoMode: 'fixed' } };
async function guidedOpen(o = {}, from = 16, to = 20) {
  const p = await open(from, to, { cfg: FIXED, ...o });
  await p.page.click('[data-v="mode:guided"]');
  await p.sleep(200);
  return p;
}
const BPM = { flow: { ...FIXED.flow, bpm: { shchedryk: 90 } } };

// He pauses before every bar (his real habit): he falls behind the click, and the pass waits for his last notes instead of
// calling them missed (0.88.0). Then the same in a loop: each pass is whole.
async function glate() {
  const p = await guidedOpen({ cfg: BPM }, 16, 24), pause = Object.fromEntries(BARS.slice(17, 24).map((_, i) => [17 + i, 500])), keys = part(16, 24, 90, { pause });
  await p.page.click('#runBtn'); await job(p);
  const run = onClick(p, keys);
  await run; await p.done(1); await p.sleep(200);
  let e = last(await p.log());
  ok(!e.ab && e.errs === 0 && e.keys.length === keys.length && e.fl.no === 1 && e.fl.ln[0] === 0, 'pausing before every bar on the click: no note is lost: ' + JSON.stringify([e.ab, e.errs, e.keys.length, keys.length, e.fl.ln]) + (await p.text('sfb')).slice(0, 160));
  ok(/You wait before every new bar/.test(await p.text('sfb')) && /^Fix \d+ into \d+$/.test(await p.text('nxd')), 'and the result speaks of the pauses, not of missed notes');
  await p.bars(16, 18); await p.page.click('#flLoop'); await p.page.click('#runBtn'); await job(p);
  const one = part(16, 18, 90, { pause: { 17: 600 } }), step = end(one) + 550;
  await onClick(p, [0, 1].flatMap((i) => one.map(([t, m, h]) => [t + i * step, m, h]))); await p.done(3); await p.sleep(100);
  const l = (await p.log()).slice(1, 3);
  ok(l.every((x) => !x.ab && x.errs === 0 && x.range === '16-18'), 'the loop: both late passes are whole: ' + JSON.stringify(l.map((x) => [x.ab, x.errs, x.keys.length])));
  await p.close();
}

async function guided() {
  const p = await guidedOpen();
  ok(/One bar of clicks, then you\. The click never waits\./.test(await p.text('sfb')) && (await p.text('flTempo')) === '64 bpm' && (await p.text('flcount')) === 'ONETWO-andTHREE', 'Guided opens with the tempo and the count of bar 17: ' + await p.text('flcount'));
  ok(await p.page.evaluate(() => [...document.querySelectorAll('#tl .bt')].slice(0, 4).map((e) => e.textContent).join(' ') === '1 2 and 3'), 'the count stands under the notes');
  await p.page.click('#flTempo'); await p.page.click('#flsheet [data-v="bpm:5"]'); await p.page.click('#flsheet [data-v="bpm:5"]'); await p.page.click('#flsheet [data-v="bpm:1"]');
  ok((await p.text('flBpm')) === '75' && (await p.page.evaluate(() => JSON.parse(localStorage.getItem('piano.settings')).flow.bpm.shchedryk)) === 75, 'the tempo is set and kept: 75');
  await p.page.click('#flGuide');
  const sw = await p.page.evaluate(() => [...document.querySelectorAll('#flsheet .sw')].map((e) => e.getAttribute('aria-label') + ':' + e.getAttribute('aria-checked')));
  ok(sw.slice(0, 5).join() === 'Click:true,Accent on ONE:true,Eighth notes:true,Count aloud:true,Soft piano guide:false', 'the guide: ' + sw);
  await p.page.click('#flsheet [data-v=close]');
  await p.page.evaluate(() => { window.__snd.length = 0; });
  await p.page.click('#runBtn');
  const J = await job(p), mpb = 60000 / 75;
  ok(J && J.cin === 1 && Math.abs(J.mpb - mpb) < 0.01 && J.sub === 2, 'one bar of count-in, then the click at 75: ' + JSON.stringify(J));
  ok(/Count-in/.test(await p.text('sfb')) && (await p.text('runBtn')) === 'Stop' && !(await p.page.$('#flTempo:visible')), 'while it runs only Stop and the eye');
  await p.play([[0, 67, 100]]); // a key in the count-in is not the start of the pass
  // bar 17 on the click, two bars sat out, bar 20 on the click
  const bm = mpb, all = part(16, 20, 75), b = (i) => (BARS[i].t - BARS[16].t) * bm;
  const keys = all.filter(([t]) => t < b(17) - 1 || t >= b(19) - 1);
  const run = onClick(p, keys);
  await p.sleep(Math.max(0, J.t0 - (await p.page.evaluate(() => performance.now()))) + 5 * bm);
  ok((await job(p)) && (await job(p)).at0 === J.at0 && (await p.page.evaluate(() => [...document.querySelectorAll('#flcount .on')].length)) === 1, 'in the silence the click goes on, the same one, and the beat is lit');
  await run; await p.done(1); await p.sleep(400);
  const l = await p.log(), e = last(l), missed = E.sliceNotes(SONG, 17, 19, 'B').length;
  ok(l.length === 1 && e.range === '16-20' && !e.ab && e.errs === missed && e.metro === true && e.bpm === 75 && e.fl.c === 'guided' && e.clk && e.clk.points.length === 2, 'one try of all four bars, the sat out notes missed: ' + JSON.stringify([e.errs, e.ab, e.bpm, e.fl]));
  ok(e.keys.every((k) => k[5] === 1) && e.keys.some((k) => k[4] >= BARS[19].t), 'his return is read at bar 20');
  const res = await p.res();
  ok(/the click was 75 bpm/.test(res) && /75 bpm, the click/.test(res) && !/behind|ahead of/.test(res), 'the result names the click: ' + res.slice(40, 200));
  ok((await job(p)) === null && (await p.text('runBtn')) === 'Play again', 'at the end of the bars the click stops');
  // every click on the audio clock, to the millisecond: 3 count-in beats + eighths, then 4 bars of them
  const snd = await p.page.evaluate(() => window.__snd.filter((x) => x[1] === 'click').map((x) => x[0]));
  const off = Math.max(...snd.map((t) => { const u = (t * 1000 - J.at0) / (mpb / 2); return Math.abs(u - Math.round(u)) * (mpb / 2); }));
  ok(snd.length === 30 && off < 1, `${snd.length} clicks, ${off.toFixed(3)} ms off the grid`);
  const words = await p.page.evaluate(() => window.__snd.filter((x) => x[1] === 'word').length);
  ok(words === 3 + 4 * 4, 'the count says "and" only where a note is: ' + words + ' words');
  // Listen: the correct one at the click's tempo
  await p.compare(); await p.page.click('.flcmpbar [data-v="what:own"]');
  ok(/the click’s tempo, 75 bpm/.test(await p.text('sfb')), 'Correct plays at the click’s tempo: ' + await p.text('sfb'));
  await p.page.click('#runBtn'); await p.page.click('#flBack');
  // back to Free Flow: as it was
  await p.page.click('[data-v="mode:free"]'); await p.sleep(200);
  ok(!(await p.page.$('#flTempo')) && !(await p.page.$('#flcount')) && (await p.page.$('#flMode')), 'Free Flow has no tempo and no count');
  await p.close();
}

async function gloop() {
  const p = await guidedOpen({ cfg: { flow: { ...BPM.flow, loop: true } } });
  await p.page.click('#runBtn');
  const J = await job(p), mpb = J.mpb, len = 12 * mpb;
  const one = part(16, 20, 90), two = one.map(([t, m, h]) => [t + len - (t === 0 ? 40 : 0), m, h]); // the next pass's first chord a touch early
  await onClick(p, [...one, ...two]);
  await p.done(2); await p.sleep(300);
  const l = await p.log();
  ok(l.length === 2 && l.every((e) => e.range === '16-20' && e.errs === 0 && !e.ab && e.loop === true), 'two passes without a gap, both clean: ' + JSON.stringify(l.map((e) => [e.range, e.errs, e.ab])));
  ok((await job(p)).at0 === J.at0, 'the same click all along');
  const t = Math.abs(l[1].clk.points[0][1]);
  ok(t < 80, 'the second pass is counted from its own first beat: ' + t);
  await p.page.click('#runBtn'); await p.sleep(200);
  ok((await job(p)) === null && (await p.log()).length === 2 && /Play/.test(await p.text('runBtn')), 'Stop: the click stops, no empty pass is stored');
  await p.close();
}

async function gpiano() {
  const p = await guidedOpen({ cfg: { pianoMetro: true, metro: { src: 'piano' }, ...BPM } });
  await p.sleep(500);
  await p.page.evaluate(() => { window.__snd.length = 0; });
  await p.page.click('#runBtn'); await p.sleep(900);
  ok((await p.page.evaluate(() => __pm.on && __pm.bpm === 90)) && /piano is clicking/.test(await p.text('sfb')) && (await job(p)) === null, 'the piano clicks at 90 and the app waits for his key');
  await p.play(part(16, 20, 90)); await p.done(1); await p.sleep(400);
  const e = last(await p.log());
  ok(e.range === '16-20' && e.errs === 0 && !e.ab && e.fl.c === 'guided' && e.fl.co === 1 && e.clk.points.length === 2, 'his pass on the piano’s click: ' + JSON.stringify([e.errs, e.fl]));
  ok((await p.page.evaluate(() => window.__snd.length)) === 0 && !(await p.page.evaluate(() => __pm.on)), 'the phone never clicked; the piano stopped with the pass');
  await p.close();
}

async function gguide() {
  const p = await guidedOpen({ cfg: { flow: { ...BPM.flow, guide: { piano: true, hand: 'L', click: false, voice: false } } } });
  await p.page.evaluate(() => { window.__echo = true; window.__sent.length = 0; window.__snd.length = 0; });
  await p.page.click('#runBtn');
  const J = await job(p), R = part(16, 20, 90, { hands: 'R' });
  await onClick(p, R); await p.sleep(2500);
  const ons = await p.page.evaluate(() => window.__sent.filter(([d]) => d[0] === 0x90 && d[2] > 0).map(([d]) => [d[1], d[2]]));
  const left = E.sliceNotes(SONG, 16, 20, 'L');
  ok(ons.length === left.length && ons.every(([m, v]) => left.some((n) => n.m === m) && v < 45), `the piano plays the left hand softly: ${ons.length} of ${left.length}`);
  const snd = await p.page.evaluate(() => window.__snd.length);
  ok(snd === 3 && J.cin === 1, 'click off: only the count-in clicks: ' + snd);
  const e = last(await p.log());
  ok(e && e.keys.length === R.length, 'what the piano sends back is not his playing: ' + (e && e.keys.length) + ' / ' + R.length);
  await p.close();
}

/* ---------- adaptive tempo and tempo steps (F7) ---------- */
// keys over the range at `bpm`, each bar `ms(n)` per quarter, `line` ms of waiting before every new bar
function drift(from, to, msq, line = 0) {
  const W = E.writtenOnsets(E.sliceNotes(SONG, from, to, 'B')), keys = [];
  let t = 0;
  W.forEach((w, i) => {
    const bar = BARS.findLastIndex((b) => b.t <= w.t + 1e-6);
    if (i) t += (w.t - W[i - 1].t) * msq(bar - from) + (W[i - 1].t < BARS[bar].t - 1e-6 ? line : 0);
    for (const n of w.ns) keys.push([Math.round(t), n.m, 150]);
  });
  return keys;
}
const ADAPT = { flow: { on: false, mode: 'free', loop: false, bpm: { shchedryk: 70 } } };

async function adapt() {
  const p = await guidedOpen({ cfg: ADAPT }, 16, 24);
  ok(/The click follows a gradual change, not your pauses/.test(await p.text('sfb')), 'adaptive is the way Guided opens: ' + await p.text('sfb'));
  await p.page.click('#flTempo');
  ok(await p.page.evaluate(() => document.querySelector('#flsheet [data-v="tm:adaptive"]').getAttribute('aria-pressed') === 'true'), 'the Tempo sheet shows Adaptive');
  await p.page.click('#flsheet [data-v=close]');
  await p.page.click('#runBtn');
  await onClick(p, drift(16, 24, (n) => 60000 / (70 * (1 + 0.1 * Math.min(1, n / 4)))));
  await p.done(1); await p.sleep(400);
  let e = last(await p.log()), res = await p.res();
  ok(e.errs === 0 && !e.ab && e.clk.points.length > 2 && e.clk.set === 70 && e.bpm > 71, 'he speeds up by a tenth: the click follows, one point per change: ' + JSON.stringify([e.errs, e.ab, e.bpm, e.clk.set, e.clk.points.length]));
  const moved = /the click went from 70 to (\d+) bpm/.exec(res);
  ok(moved && +moved[1] >= 73 && +moved[1] <= 80 && e.fl.co === 1, 'the result says so: ' + (moved && moved[0]) + ' ' + JSON.stringify(e.fl));
  // half a second lost before every bar: the click does not slow down
  await p.page.click('#runBtn');
  await onClick(p, drift(16, 24, () => 60000 / 70, 500));
  await p.done(2); await p.sleep(400);
  e = last(await p.log()); res = await p.res();
  ok(e.clk.points.length === 2 && e.bpm === 70 && /the click was 70 bpm/.test(res) && /You wait/.test(res), 'pauses never slow the click: ' + JSON.stringify([e.bpm, e.clk.points.length]) + ' ' + res.slice(0, 120));
  await p.close();
}

async function steps() {
  const p = await guidedOpen({ cfg: { flow: { ...ADAPT.flow, tempoMode: 'fixed' } } });
  for (let k = 1; k <= 3; k++) {
    await p.page.click('#runBtn');
    await onClick(p, part(16, 20, 70));
    await p.done(k); await p.sleep(400);
    if (k < 3) ok(!/Try \d+ bpm/.test(await p.text('nxd')), 'no step after ' + k + ' run(s)');
  }
  const res = await p.res(), saved = () => p.page.evaluate(() => JSON.parse(localStorage.getItem('piano.settings')).flow.bpm.shchedryk);
  ok((await p.text('nxd')) === 'Try 74 bpm' && (await saved()) === 70, 'three clean runs: a faster click is suggested, not set: ' + res.slice(0, 200));
  await p.page.click('#nxd [data-v=rec]'); await p.sleep(200);
  ok((await saved()) === 74 && /now 74 bpm/.test(await p.text('sfb')) && (await p.text('flTempo')) === '74 bpm', 'taken with one tap');
  // the sheet: suggestions on, raising off, three ways to be strict
  await p.page.click('#flTempo'); await p.page.click('#flsheet summary');
  const sw = await p.page.evaluate(() => [...document.querySelectorAll('#flsheet .sw')].map((x) => x.getAttribute('aria-label') + ':' + x.getAttribute('aria-checked')));
  ok(sw.join() === 'Suggest a new tempo:true,Raise it without asking:false', 'More: ' + sw);
  await p.page.click('#flsheet [data-v="raise"]'); await p.page.click('#flsheet [data-v="tol:easy"]');
  ok(await p.page.evaluate(() => !!document.querySelector('#flsheet details[open]') && JSON.parse(localStorage.getItem('piano.settings')).flow.raise === true && JSON.parse(localStorage.getItem('piano.settings')).flow.tol === 'easy'), 'kept, More stays open');
  await p.close();
}

async function raised() { // raising on, in a loop: after three clean passes the click goes up by itself
  const p = await guidedOpen({ cfg: { flow: { ...ADAPT.flow, tempoMode: 'fixed', raise: true, loop: true } } });
  await p.page.click('#runBtn');
  const J = await job(p), len = 12 * J.mpb, one = part(16, 20, 70);
  await onClick(p, [0, 1, 2].flatMap((k) => one.map(([t, m, h]) => [t + k * len, m, h])));
  await p.done(3); await p.sleep(1500);
  const now = await p.page.evaluate(() => { const J2 = window.__tr.current(); return J2 && J2.map.segs.map((s) => Math.round(60000 / s[2])); });
  ok(now && now[now.length - 1] === 74 && (await p.page.evaluate(() => JSON.parse(localStorage.getItem('piano.settings')).flow.bpm.shchedryk)) === 74, 'the click went up to 74 while it played: ' + now);
  await p.page.click('#runBtn');
  await p.close();
}

async function gstop() {
  const p = await guidedOpen({ cfg: BPM });
  await p.page.click('#runBtn'); await p.sleep(400);
  await p.page.click('#runBtn'); await p.sleep(200);
  ok((await job(p)) === null && (await p.log()).length === 0 && (await p.text('runBtn')) === 'Start', 'Stop in the count-in stores nothing');
  await p.page.click('#runBtn');
  const run = onClick(p, part(16, 18, 90)); await run; await p.page.click('#runBtn'); await p.sleep(200);
  let e = last(await p.log());
  ok(e && e.ab === 1 && e.end === 'stopped' && e.errs === 0 && e.clk, 'Stop half way: kept as left there, nothing missed: ' + JSON.stringify([e.ab, e.end, e.errs]));
  await p.page.click('#runBtn');
  await onClick(p, part(16, 18, 90)); await p.page.evaluate(() => __fake.hide(true)); await p.sleep(200);
  e = last(await p.log());
  ok((await p.log()).length === 2 && e.end === 'left' && (await job(p)) === null, 'the app put away: the click stops, the pass is kept');
  await p.page.evaluate(() => __fake.hide(false));
  await p.page.click('#runBtn'); await p.sleep(300);
  await p.page.click('.ftop [data-go=songs]'); await p.sleep(400);
  ok((await job(p)) === null, 'leaving the song stops the click');
  await p.close();
}

const PARTS = { reference, slow, places, loop, broken, eyeAndStrict, sizes, tapped, hear, long, guided, glate, gloop, gpiano, gguide, gstop, adapt, steps, raised }, pick = (process.env.ONLY || '').split(',').filter(Boolean); // ONLY=slow,loop runs those parts
// six pages at a time: eighteen at once on a busy machine miss their own clicks
const todo = Object.keys(PARTS).filter((k) => !pick.length || pick.includes(k));
await Promise.all(Array.from({ length: 6 }, async () => { for (let k; (k = todo.shift());) await PARTS[k]().catch((e) => ok(false, k + ': ' + e.message.split('\n').slice(0, 3).join(' | '))); }));
await browser.close();
console.log(fails ? fails + ' FAILED' : 'all passed');
process.exit(fails ? 1 : 0);
