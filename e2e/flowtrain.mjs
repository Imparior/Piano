// The Transition Trainer (stage F8) in a real browser with a MIDI piano: the list from his stored tries, one connection cut
// out and repeated, three good tries suggest the next step, a slip keeps it, skip, the click steps, the step kept after a
// reload, a connection over a line break and at the end of the song, context from a later Flow pass, entry from a result.
// Run: python3 -m http.server 8123 & node e2e/flowtrain.mjs      (SHOTS=dir saves screenshots)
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
  const at = (t, f) => new Promise((r) => setTimeout(() => { f(); r(); }, Math.max(0, t - performance.now())));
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
  await page.waitForSelector('[data-act=song-to]', { state: 'attached' });
  await p.bars(from, to);
  return p;
}
const last = (l) => l[l.length - 1] || {};

/* ---------- the trainer ---------- */
const SHOTS = process.env.SHOTS || '';
const shot = async (p, name) => { if (SHOTS) await p.page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const data = (p) => p.page.evaluate(() => (window.__piano.data().flow || {}).s || {});
const rec = async (p, id = '|B|16>17') => Object.entries(await data(p)).find(([k]) => k.endsWith(id))?.[1] || null;
const tr = (p, v) => p.page.click(`[data-act=flow][data-v="tr:${v}"]`);
const BM = 750, B = (i) => BARS[i].t;
// the notes of beats [a, z) at `bpm`; pause = ms more before beat `at`
function win(a, z, { bpm = 80, more = 0, at = 0, wrong = false, delay = 0 } = {}) {
  const bm = 60000 / bpm, W = E.writtenOnsets(E.sliceNotes(SONG, 0, BARS.length, 'B')).filter((w) => w.t >= a - 1e-6 && w.t < z - 1e-6);
  return W.flatMap((w) => w.ns.map((n, i) => [Math.round((w.t - W[0].t) * bm + (w.t >= at - 1e-6 ? more : 0) + delay), n.m + (wrong && !i && Math.abs(w.t - at) < 1e-6 ? 1 : 0), Math.round(Math.min(n.d * bm * 0.8, 0.4 * bm))]));
}
const S16 = B(16), one = (o = {}) => win(S16 - 2, S16 + 2, { at: S16, ...o });
const settle = (p) => p.sleep(1500); // the pass ends a beat after its last note
const head = (p) => p.text('fltrh');

async function steps() {
  const p = await open(14, 18);
  // a few passes with a pause before bar 17 put it on the list
  for (let i = 0; i < 4; i++) { await p.play(part(14, 18, 110, { pause: { 16: 700 } })); await p.done(i + 1); await p.sleep(1500); }
  await p.page.click('[data-v="mode:trans"]');
  await p.page.waitForSelector('#fltr .fltri', { timeout: 15000 });
  ok(/Bar 16 into 17/.test(await p.text('fltr')) && /A wait of about 0\.[6-8] s, in 4 of your last 4/.test(await p.text('fltr')), 'the list names the connection: ' + (await p.page.locator('#fltr .fltri').first().textContent()));
  await shot(p, 'list');
  await p.page.evaluate(() => window.__piano.songMode('recall')); await p.sleep(200); // from memory: the trainer still shows the notes
  await tr(p, 'open:16>17'); await p.sleep(300);
  ok((await p.page.locator('#tl .nt:not(.off):not(.gh)').count()) > 6, 'from memory the notes of the connection are on the sheet');
  ok(/1\. Listen/.test(await head(p)) && /Last 2 beats of bar 16, first 2 beats of bar 17/.test(await head(p)), 'it opens at Listen: ' + (await head(p)));
  ok((await p.page.locator('#tl .nt.off').count()) > 0, 'the notes outside the window are dimmed');
  await p.page.click('#trListen'); await p.sleep(500);
  ok((await p.text('trListen')) === 'Stop' && (await p.page.evaluate(() => window.__sent.length)) > 0, 'Listen plays it on the piano');
  await p.page.waitForFunction(() => document.getElementById('trNext'), null, { timeout: 12000 });
  ok(/Heard it/.test(await p.text('sfb')) && (await p.page.locator('#trNext').count()) === 1, 'after Listen the next step is offered');
  // playing moves past Listen; three good tries suggest, played one after another without a tap
  const n0 = (await p.log()).length;
  await p.play(one()); await p.done(n0 + 1); await settle(p);
  ok((await rec(p)).step === 2 && /Play freely/.test(await head(p)), 'playing takes him to Play freely');
  const row = last(await p.log());
  ok(row.fl.c === 'trainer' && (row.mode || 'notes') === 'notes' && Array.isArray(row.win) && row.range === '15-17' && !row.errs, 'the try is stored with its beat window: ' + [row.fl.c, row.range, row.win]);
  await p.play([...one(), ...one({ delay: 4000 })]); await p.done(n0 + 3); await settle(p);
  ok((await p.page.locator('#trNext').count()) === 1 && /right notes/.test(await p.text('sfb')), 'three tries with the right notes suggest the next step');
  await tr(p, 'next'); await p.sleep(300);
  ok((await rec(p)).step === 3 && !(await rec(p)).w.length, 'Next step: without the pause');
  await p.play([[0, 41, 200]]); await p.sleep(1500);
  ok((await p.log()).length === n0 + 3, 'a key tried before the first note is not a try');
  await p.play(one({ more: 700 })); await p.done(n0 + 4); await settle(p);
  ok(/You waited 0\.[6-8] s before bar 17/.test(await p.text('sfb')) && (await rec(p)).w.at(-1) === 0, 'a pause is told and not counted as good: ' + (await p.text('sfb')));
  await p.play([...one(), ...one({ delay: 4000 })]); await p.done(n0 + 6); await settle(p);
  await p.play(one({ wrong: true })); await p.done(n0 + 7); await settle(p);
  ok((await rec(p)).step === 3 && /missed or wrong/.test(await p.text('sfb')), 'a slip keeps the step');
  for (let i = 0; i < 3; i++) { await p.play(one()); await p.done(n0 + 8 + i); await settle(p); }
  ok((await p.page.locator('#trNext').count()) === 1 && /without a wait/.test(await p.text('sfb')) && (await rec(p)).ok.length === 1, 'three in a row without a pause');
  await shot(p, 'train');
  await tr(p, 'skip'); await p.sleep(200);
  ok((await rec(p)).step === 4 && (await p.text('runBtn')) === 'Start' && /bpm/.test(await p.text('trBpm')), 'Skip step: the pulse, with its own tempo and Start');
  const bpm = parseInt(await p.text('trBpmN'), 10);
  await p.page.click('#trBpm [data-v="tr:bpm:4"]');
  ok(parseInt(await p.text('trBpmN'), 10) === bpm + 4 && (await rec(p)).bpm === bpm + 4, 'the click tempo is his to set');
  await shot(p, 'pulse');
  // a click step: count-in, play the bright notes on the beat, the click goes round
  const n1 = (await p.log()).length;
  await p.page.evaluate(() => { window.__snd = []; });
  await p.page.click('#runBtn');
  await p.page.waitForFunction(() => window.__snd.length > 3, null, { timeout: 5000 });
  await p.page.evaluate(([keys, b]) => new Promise((done) => {
    const job = () => window.__piano.state().sp.flow.g.J, t0 = job().perf(job().map.timeOf(0)); // beat 0 = the first bar after the count-in
    const bm = 60000 / window.__piano.state().sp.flow.g.bpm, lat = window.__piano.state().sp.flow.g.lat, start = t0 + b * bm + lat - performance.now();
    setTimeout(() => __fake.play(keys.map(([t, m, h]) => [t * (bm / 750), m, h])).then(done), start - 60);
  }), [win(S16 - 2, S16 + 2), S16 - 2 - B(15)]);
  await p.done(n1 + 1);
  await p.page.click('#runBtn'); await p.sleep(300);
  const c = (await p.log())[n1];
  ok(c.fl.c === 'trainer' && c.metro && c.clk && c.win && !c.errs && (await rec(p)).w.at(-1) === 1, 'a try on the click is judged against it and counted: ' + [c.errs, c.fl.co, (await rec(p)).w]);
  ok((await p.page.evaluate(() => window.__piano.state().sp.flow.g)) === null && (await p.text('runBtn')) === 'Start', 'Stop stops the click');
  // the step is kept: reload, open it again
  await p.page.reload(); await p.page.evaluate(() => window.__piano.arcReady);
  await p.page.click('[data-act=song-open][data-id=shchedryk]');
  await p.page.waitForSelector('#fltr .fltri', { timeout: 15000 });
  await tr(p, 'open:16>17'); await p.sleep(300);
  ok(/4\. With the pulse/.test(await head(p)) && parseInt(await p.text('trBpmN'), 10) === bpm + 4, 'after a reload: the same step and tempo');
  // the longer steps play whole bars
  await tr(p, 'step:7'); await p.sleep(300);
  ok(/Bars 15–18/.test(await head(p)) && (await p.page.locator('#tl .nt.off').count()) === 0, 'inside the piece: four whole bars');
  const n2 = (await p.log()).length;
  await p.play(part(14, 18, 90)); await p.done(n2 + 1); await settle(p);
  ok((await rec(p)).w.at(-1) === 1 && (await rec(p)).ctx.at(-1) === 1, 'no pause inside four bars counts, and marks the context');
  // the list shows how it goes in the piece; Free Flow comes back with the bars he had
  await p.page.click('#trList'); await p.page.waitForSelector('#fltr .fltri', { timeout: 15000 });
  ok(/In the piece: 1 of 1 without a wait/.test(await p.text('fltr')), 'the list: how it went in the piece');
  await p.bars(14, 18); // after the reload the song opened on its first bars
  await p.page.click('[data-v="mode:free"]'); await p.sleep(300);
  ok((await p.page.evaluate(() => { const s = window.__piano.state().sp; return [s.from, s.to, s.win].join(); })) === '14,18,', 'Free Flow has his bars again, no window');
  // a later Flow pass with a pause marks the context too
  const n3 = (await p.log()).length;
  await p.play(part(14, 18, 110, { pause: { 16: 700 } })); await p.done(n3 + 1); await settle(p);
  ok((await rec(p)).ctx.at(-1) === 0, 'a pause in a later Flow pass is marked: ' + (await rec(p)).ctx);
  // from a result straight to the trainer, and back to it
  await p.page.click('#nxd [data-act=flow][data-v=rec]'); await p.sleep(400);
  ok(/Bar 16 into 17/.test(await p.text('phName')) && (await p.page.locator('#trBack:not([hidden])').count()) === 1, 'a result opens the trainer on its pause');
  await p.page.click('#trBack'); await p.sleep(400);
  ok((await p.page.locator('#sres .stat').count()) === 1, 'and Back shows that result again');
  // Learn has the whole bars, not the window
  await p.page.click('[data-v="mode:trans"]'); await p.page.waitForSelector('#fltr .fltri'); await tr(p, 'open:16>17'); await tr(p, 'step:2'); await p.sleep(300);
  await p.page.click('#axLearn'); await p.sleep(400);
  const st = await p.page.evaluate(() => { const s = window.__piano.state().sp; return [s.from, s.to, s.win, !!s.trn].join(); });
  ok(st === '14,18,,false', 'Practice after the trainer: the bars he had, no window: ' + st);
  await p.close();
}

// the last connection of the song, a pick of any two bars, sizes, and a connection over a line break
async function sizes() {
  for (const [w, h] of [[412, 915], [882, 740], [740, 882], [1600, 800]]) {
    const p = await open(0, 4, { w, h, flow: false, cfg: { flow: { on: true, mode: 'trans' } } });
    await p.page.waitForSelector('#fltr .fltrpick', { timeout: 15000 });
    for (let i = 0; i < 80; i++) await tr(p, 'pick:1');
    ok(new RegExp(`Bar ${BARS.length - 1} into ${BARS.length}`).test(await p.text('fltr')), 'pick goes to the last connection');
    await shot(p, `pick-${w}`);
    await tr(p, 'picked'); await p.sleep(300);
    await tr(p, 'step:2'); await p.sleep(300);
    await p.play(win(B(BARS.length - 1) - 2, B(BARS.length - 1) + 2, {})); await p.done(1); await settle(p);
    const row = last(await p.log());
    ok(!row.errs && row.range === `${BARS.length - 2}-${BARS.length}`, `the connection at the end of the song: ${row.range} errs ${row.errs}`);
    await tr(p, 'step:7'); await p.sleep(400);
    ok((await p.page.locator('#tl svg.staff.song').count()) >= 1, 'four bars are drawn');
    await shot(p, `piece-${w}`);
    await tr(p, 'step:3'); await p.sleep(300);
    await shot(p, `step3-${w}`);
    const out = await p.page.evaluate(() => { const bad = []; if (document.documentElement.scrollWidth > innerWidth + 1) bad.push('page wider'); for (const e of document.querySelectorAll('.fltop button, #ctl button, #fltrh button')) { const r = e.getBoundingClientRect(); if (r.width && (r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.left < -1)) bad.push(e.textContent || e.id); } return bad; });
    ok(!out.length, `${w}x${h}: every button is on the screen ${out}`);
    await p.close();
  }
}

const PARTS = { steps, sizes }, pick = (process.env.ONLY || '').split(',').filter(Boolean);
await Promise.all(Object.keys(PARTS).filter((k) => !pick.length || pick.includes(k)).map((k) => PARTS[k]().catch((e) => ok(false, k + ': ' + e.message.split('\n').slice(0, 3).join(' | ')))));
await browser.close();
console.log(fails ? fails + ' FAILED' : 'all passed');
process.exit(fails ? 1 : 0);
