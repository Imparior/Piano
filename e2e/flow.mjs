// Free Flow (0.80.0, stage F3) in a real browser with a MIDI piano: the reference try gives its known numbers on the screen,
// slow playing, pauses, going back, a bar left out, a later start, the loop, Stop, the cable, the app put away, the eye from
// memory; the strict modes stay as they were. Every part has its own page, they run side by side.
// Run: python3 -m http.server 8123 & node e2e/flow.mjs
import { createRequire } from 'module';
import fs from 'fs';
import * as E from '../js/engine/index.js';
import { SHCHEDRYK as SONG } from '../js/songs/shchedryk.js';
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
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: () => {} };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  navigator.permissions.query = async () => ({ state: 'granted' });
  const send = (d, t) => input.onmidimessage && input.onmidimessage({ data: d, timeStamp: t ?? performance.now() });
  const at = (t, f) => new Promise((r) => setTimeout(() => { f(); r(); }, Math.max(0, t - performance.now())));
  window.__fake = {
    // the keys carry their planned times, as a real piano's do: a busy test machine does not change the rhythm
    play(keys) { const t0 = performance.now() + 60; return Promise.all(keys.flatMap(([t, m, hold]) => [at(t0 + t, () => send([0x90, m, 80], t0 + t)), at(t0 + t + hold, () => send([0x80, m, 0], t0 + t + hold))])); },
    unplug() { input.state = 'disconnected'; access.inputs.delete('in1'); if (access.onstatechange) access.onstatechange({ port: input }); },
    hide(on) { Object.defineProperty(document, 'hidden', { configurable: true, get: () => on }); document.dispatchEvent(new Event('visibilitychange')); },
  };
  if (!localStorage.getItem('piano.settings')) localStorage.setItem('piano.settings', JSON.stringify({ song: { mode: o.mode, hands: 'B', kbOff: true, sv: 1, sv2: 1, shch2: 1 } }));
};

const browser = await chromium.launch();
async function open(from, to, { mode = 'notes', w = 882, h = 740, flow = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
  await ctx.addInitScript(init, { mode });
  const page = await ctx.newPage(), errors = [];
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
  ok(/Start when you want/.test(await p.text('sfb')) && (await p.text('runBtn')) === 'Play', 'the screen opens ready, no countdown');
  ok(await p.page.evaluate(() => { const g = [...document.querySelectorAll('#tl g.nt')]; return g.length > 10 && g.every((e) => getComputedStyle(e).visibility === 'hidden'); }), 'from memory the notes are hidden before he plays');
  const run = p.play(F.keys.map(([t, m, h]) => [t, m, h ?? 300]));
  await p.sleep(3500);
  const seen = await p.page.evaluate(() => { const g = [...document.querySelectorAll('#tl g.nt')], v = g.filter((e) => getComputedStyle(e).visibility !== 'hidden'); return [v.length, g.length]; });
  ok(seen[0] > 2 && seen[0] < seen[1] && (await p.text('runBtn')) === 'Stop' && !(await p.red()), 'notes come out as his hands reach them, nothing is red: ' + seen);
  await run; await p.done(1);
  const res = await p.text('sres'), e = last(await p.log());
  for (const s of ['100% notes', '92% rhythm', '81% no stopping', '0 of 3 bar lines smooth', '100% hands together', '85 bpm']) ok(res.includes(s), 'the result says ' + s);
  ok(/You pause before every new bar/.test(res), 'and names the pauses: ' + res.slice(0, 120));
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
  const e = last(await p.log()), res = await p.text('sres');
  ok(Math.abs(e.fl.bpm - 25) < 1.5 && e.fl.co === 1 && !/pause/.test(res.replace('No pauses', '')), '25 bpm is no pause: ' + JSON.stringify(e.fl) + ' ' + res.slice(0, 60));
  ok(e.errs === 1 && e.keys.filter((k) => k[5] === 0).length === 1 && /1 extra key/.test(res), 'the wrong key is in the result');
  await p.close();
}

/* ---------- going back a bar, a bar left out, a later start, a pause ---------- */
async function places() {
  const p = await open(20, 24), a = part(20, 22, 110), b = part(21, 24, 110, { at: end(a) + 1500 });
  await p.play([...a, ...b]); await p.done(1);
  let e = last(await p.log()), res = await p.text('sres');
  ok(e.range === '20-24' && !e.ab && e.errs === 0 && /went back once/.test(res), 'going back a bar is no mistake: ' + JSON.stringify([e.range, e.errs]) + ' ' + res.slice(0, 160));
  const c = part(20, 21, 110), d = part(22, 24, 110, { at: end(c) + 545 });
  await p.play([...c, ...d]); await p.done(2);
  e = last(await p.log());
  ok(e.range === '20-24' && !e.ab && e.errs > 0 && e.lo.length > 0, 'a bar left out: the pass goes on to the end, its notes are missed: ' + e.errs);
  await p.play([[0, 61, 90], [300, 63, 90], [600, 66, 90]]); await p.sleep(300);
  ok((await p.log()).length === 2 && /press Play again/.test(await p.text('sfb')), 'after a result other notes do not start a pass, the line says how');
  await p.page.click('#runBtn');
  ok(/at any bar/.test(await p.text('sfb')) && (await p.text('runBtn')) === 'Stop', 'Play arms it');
  await p.play(part(21, 24, 110, { pause: { 23: 700 } })); await p.done(3);
  e = last(await p.log()); res = await p.text('sres');
  ok(e.range === '21-24' && e.errs === 0 && /1 pause: before bar 24/.test(res), 'a start at bar 22 is a try of bars 22-24: ' + e.range + ' ' + res.slice(0, 60));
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
  ok((await p.text('sres')) === '' && /The next pass starts when you play/.test(await p.text('sfb')), 'the result does not stand in the way');
  await p.page.click('#flRes');
  ok(/100% notes/.test(await p.text('sres')), 'and opens with one tap');
  const x0 = await p.cursor();
  await p.play(one.slice(0, 8)); await p.sleep(100);
  const x1 = await p.cursor();
  ok(x1 && (!x0 || x1.x > x0.x), 'the cursor is where his hands are');
  await p.page.click('#runBtn'); await p.sleep(100);
  const e = last(await p.log());
  ok(e.ab === 1 && e.end === 'stopped' && e.step > 0 && e.step < e.steps && /You stopped in bar/.test(await p.text('sres')), 'Stop keeps what was played: ' + JSON.stringify([e.end, e.step, e.steps]));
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
  await p.play(some); await p.page.click('.fltop [data-go=songs]'); await p.sleep(200);
  l = await p.log();
  ok(l.length === 2 && l[1].end === 'left', 'leaving the screen keeps the pass');
  await p.page.click('[data-act=song-open][data-id=shchedryk]'); await p.page.waitForSelector('#flLoop'); await p.bars(16, 20);
  ok(await p.page.$('#flLoop'), 'the piece opens in Flow again');
  await p.play(some); await p.page.evaluate(() => __fake.unplug()); await p.sleep(200);
  l = await p.log();
  ok(l.length === 3 && l[2].end === 'left' && /The piano disconnected/.test(await p.text('sfb')), 'the cable out: the pass is kept, the line says it: ' + (await p.text('sfb')));
  await p.close();
}

/* ---------- from memory with the eye held; the strict modes ---------- */
async function eyeAndStrict() {
  const p = await open(16, 18, { mode: 'recall', w: 412, h: 915 }), keys = part(16, 18, 60);
  const fit = await p.page.evaluate(() => { const m = document.querySelector('.fltop'); return [document.documentElement.scrollWidth, innerWidth, document.querySelector('#runBtn').getBoundingClientRect().right, innerWidth - 8, m.scrollWidth, m.clientWidth]; });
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

const PARTS = { reference, slow, places, loop, broken, eyeAndStrict }, pick = (process.env.ONLY || '').split(',').filter(Boolean); // ONLY=slow,loop runs those parts
await Promise.all(Object.keys(PARTS).filter((k) => !pick.length || pick.includes(k)).map((k) => PARTS[k]().catch((e) => ok(false, k + ': ' + e.message.split('\n')[0]))));
await browser.close();
console.log(fails ? fails + ' FAILED' : 'all passed');
process.exit(fails ? 1 : 0);
