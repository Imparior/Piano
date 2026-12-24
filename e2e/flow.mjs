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
  // what the app sends to the piano: [bytes, ms it is due]; with __echo the piano sends it back, as some do
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: (d, t) => { const due = t ?? performance.now(); window.__sent.push([Array.from(d), due]); if (window.__echo) setTimeout(() => send(Array.from(d), due + 40), Math.max(0, due + 40 - performance.now())); } };
  window.__sent = [];
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  navigator.permissions.query = async () => ({ state: 'granted' });
  const send = (d, t) => input.onmidimessage && input.onmidimessage({ data: d, timeStamp: t ?? performance.now() });
  const at = (t, f) => new Promise((r) => setTimeout(() => { f(); r(); }, Math.max(0, t - performance.now())));
  window.__fake = {
    // the keys carry their planned times, as a real piano's do: a busy test machine does not change the rhythm
    play(keys) { const t0 = performance.now() + 60; return Promise.all(keys.flatMap(([t, m, hold, v = 80]) => [at(t0 + t, () => send([0x90, m, v], t0 + t)), at(t0 + t + hold, () => send([0x80, m, 0], t0 + t + hold))])); },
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
  ok(!/% rhythm|% no stopping/.test(res), 'a short pass shows no percentages but the notes');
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

/* ---------- the result on the sheet (F4): the line under the notes, the tapped move, Practice, an old try ---------- */
const ribbon = (p) => p.page.evaluate(() => [...document.querySelectorAll('#tl svg.song')].map((svg) => {
  const heads = [...svg.querySelectorAll('g.nt ellipse.nh')].map((e) => +e.getAttribute('cx'));
  const pieces = [...svg.querySelectorAll('.rib')].map((g) => ({ k: g.getAttribute('class'), x: +g.querySelector('.rb').getAttribute('x') }));
  // a piece that starts left of the first head is the lead of a move from the line before
  return { n: pieces.length, first: pieces.length ? [...pieces].sort((a, b) => a.x - b.x)[0] : null, off: pieces.filter((q) => q.x > heads[0] - 8 && !heads.some((h) => Math.abs(h - 7 - q.x) <= 1)).length };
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
  ok(/Bar 17 → 18/.test(t) && /You waited about 0\.5 s/.test(t) && /Your last 2 tries: 2 with a pause here/.test(t) && /Expected at your tempo704 ms/.test(t) && /Played1228 ms/.test(t), 'a tapped pause says what happened: ' + t.slice(0, 120));
  ok(await p.page.evaluate(() => document.querySelectorAll('#tl .rib.sel').length === 1), 'and is marked under the notes');
  await p.page.click('#flsheet [data-v=close]');
  ok(!(await p.page.isVisible('#flsheet')), 'the panel closes');
  await p.page.click('#sres [data-v=more]');
  t = await p.text('flsheet');
  ok(/Your tempo85 bpm/.test(t) && /Pauses3, 1\.7 s in total/.test(t) && /Longest part without a pause1 bar/.test(t), 'Details: ' + t.slice(0, 160));
  await p.page.click('#flsheet [data-v=close]');
  ok((await p.text('sres')).includes('Practice 18 → 19'), 'the one recommendation is the longest pause');
  await p.page.click('#sres [data-v=rec]'); await p.sleep(200);
  ok((await p.text('phName')) === 'Bars 18–19' && await p.page.$('#flLoop') && /Start when you want/.test(await p.text('sfb')), 'Practice takes the two bars, still in Flow: ' + (await p.text('phName')));
  await p.page.click('[data-act=flow][data-v=back]'); await p.sleep(200);
  ok((await p.text('phName')) === 'Bars 17–20' && !(await p.page.$('[data-act=flow][data-v=back]')), 'and Back returns');
  // an old try, from Progress: in the Flow screen's Setup, and on the strict screen under the staff
  for (const where of ['flow', 'strict']) {
    if (where === 'flow') await p.page.click('#setupBtn');
    else { await p.page.evaluate(() => document.getElementById('axLearn').click()); await p.sleep(200); ok(!(await p.page.$('#flLoop')), 'Practice is the strict screen'); }
    await p.page.locator('#satw .atb').first().click(); await p.sleep(200);
    await p.page.locator('#satw [data-v^="show:"]').click(); await p.sleep(400);
    ok(await p.page.$('#tl .rib.k-pause') && /A try of /.test(await p.text('sfb')) && /You pause before every new bar/.test(await p.text('sres')), 'an old try is shown on the notes (' + where + '): ' + (await p.text('sfb')));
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
  await p.page.click('#flCmp'); await p.sleep(200);
  ok(/My playing/.test(await line()) && (await run()) === 'Play' && (await p.page.$('#flLoop:visible')) == null && (await ons()).length === 0, 'Compare opens on Mine, nothing sounds by itself');
  await reset(); await p.page.evaluate(() => { window.__echo = true; });
  await p.page.click('.flcmpbar [data-v="what:mine"]'); await p.sleep(1500);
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
  ok(!(await p.page.$('.flcmpbar')) && (await run()) === 'Play again' && /You pause/.test(await p.text('sres')), 'Back returns to the result');
  // one connection, from the card of a pause
  await p.page.locator('#tl .rib.k-pause').nth(1).click(); await p.sleep(200);
  await p.page.click('#flsheet [data-v=compare]'); await p.sleep(300);
  ok(/Bar 18 → 19 · Now: yours/.test(await line()) && (await run()) === 'Stop', 'Compare on a pause plays that connection: ' + await line());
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

const PARTS = { reference, slow, places, loop, broken, eyeAndStrict, sizes, tapped, hear, long }, pick = (process.env.ONLY || '').split(',').filter(Boolean); // ONLY=slow,loop runs those parts
await Promise.all(Object.keys(PARTS).filter((k) => !pick.length || pick.includes(k)).map((k) => PARTS[k]().catch((e) => ok(false, k + ': ' + e.message.split('\n')[0]))));
await browser.close();
console.log(fails ? fails + ' FAILED' : 'all passed');
process.exit(fails ? 1 : 0);
