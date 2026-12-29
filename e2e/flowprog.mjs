// Flow outside Flow (stage F9) in a real browser with a MIDI piano: after ordinary Learn tries the pause hint in Setup,
// Practice (opens the Transition Trainer), Not now (quiet 7 days, also after a reload), the "Without stopping" block of the
// Progress panel, no numbers without data, nothing new on the screen after a Learn try, and the mark "held inside the
// piece" from a later Learn try. Run: python3 -m http.server 8123 & node e2e/flowprog.mjs   (SHOTS=dir saves screenshots)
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
  await ctx.addInitScript(() => { window.__pianoFrame = true; }); // the layout he gets: the play frame on a wide screen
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

const SHOTS = process.env.SHOTS || '';
const shot = async (p, name) => { if (SHOTS) await p.page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const flow = (p) => p.page.evaluate(() => window.__piano.data().flow || {});
// the Setup sheet of the play frame; the scrolling layout has no sheet, its hint and Progress are on the page
const setup = async (p) => {
  const open = await p.page.evaluate(() => !!document.querySelector('#fsetup.open'));
  if (open) await p.page.click('#fsetup .fshead .ib'); else if (await p.page.locator('#setupBtn').count()) await p.page.click('#setupBtn');
  await p.sleep(200);
};
const HINT = /You pause between bars 16 and 17\. ?Fix 16 into 17/;
const hint = async (p) => (await p.page.locator('#fhint .fhint').count()) ? p.text('fhint') : '';
const waitHint = (p) => p.page.waitForSelector('#fhint .fhint', { timeout: 15000 });
// Learn passes of bars 15-18 with a stop of 0.7 s before bar 17
async function pauses(p, n, from = 0) {
  for (let i = from; i < from + n; i++) { await p.play(part(14, 18, 110, { pause: { 16: 700 } })); await p.done(i + 1); await p.sleep(1200); }
}

async function hintAndPanel() {
  const p = await open(14, 18, { flow: false });
  await setup(p);
  ok(!(await hint(p)), 'no tries: no hint');
  await p.page.click('#ppan .pph');
  await p.page.waitForSelector('#fprog .fprog', { timeout: 15000 });
  await p.page.waitForFunction(() => !/reading/.test(document.getElementById('fprog').textContent));
  const empty = await p.text('fprog');
  ok(/Not measured yet/.test(empty) && !/\d/.test(empty), 'no data shows no number: ' + empty);
  await shot(p, 'empty');
  await setup(p);
  await pauses(p, 4);
  await setup(p);
  await p.page.waitForSelector('#fprog .fpline', { timeout: 15000 });
  ok(!(await hint(p)), 'four tries: not yet "consistently", no hint');
  await setup(p);
  await pauses(p, 1, 4);
  const after = await p.page.evaluate(() => ({ res: !document.getElementById('sres').textContent.trim(), setup: document.getElementById('fsetup').classList.contains('open') }));
  ok(after.res && !after.setup, 'nothing new on the screen after a Learn try');
  await setup(p);
  await waitHint(p);
  ok(HINT.test(await hint(p)), 'the hint: ' + (await hint(p)));
  await p.page.waitForSelector('#fprog .fpline', { timeout: 15000 });
  const t = await p.text('fprog');
  ok(/Usual pause 0\.[6-8] s/.test(t) && /never without a pause yet/.test(t), 'the bar line: ' + t.slice(0, 400));
  ok(/You often stop here\. 5 tries, 1 day\./.test(t) && /Practice: stopped 5 of 5/.test(t), 'state and the way of playing');
  ok((await p.page.locator('#fprog .fpday').count()) === 1, 'one day, one row');
  ok(/Measured from [A-Z][a-z]{2} \d+\./.test(t), 'since when there is data');
  ok(!/Fastest steady tempo/.test(t), 'no steady tempo without 3 runs without a pause');
  const opts = await p.page.locator('#fprog select option').allTextContents();
  ok(opts.some((x) => /^15 into 16$/.test(x)) && opts.some((x) => /^16 into 17 · 0\.\d s$/.test(x)), 'the bar lines: ' + opts.join(', '));
  await p.page.locator('#fprog .fpline').scrollIntoViewIfNeeded();
  await shot(p, 'panel');
  await p.page.selectOption('#fprog select', '15>16');
  await p.sleep(200);
  ok(/Smooth/.test(await p.text('fprog')) && (await p.page.locator('#fprog [data-v="go:15>16"]').count()) === 1, 'another bar line can be picked');
  await p.page.selectOption('#fprog select', '16>17');
  await p.page.locator('#fhint').scrollIntoViewIfNeeded();
  await shot(p, 'hint');
  await p.page.click('#fhint [data-v="go:hint"]');
  await p.page.waitForSelector('#fltrh:not([hidden])');
  await p.sleep(300);
  const head = await p.page.evaluate(() => document.body.innerText.slice(0, 200).replace(/\n/g, ' '));
  ok(/Bar 16 into 17/.test(head) && /first 2 beats of bar 17/.test(await p.text('fltrh')), 'Practice opens the trainer on that connection: ' + head.slice(0, 90));
  await shot(p, 'from-hint');
  await p.close();
}

async function notNow() {
  const p = await open(14, 18, { flow: false });
  await pauses(p, 5);
  await setup(p);
  await waitHint(p);
  await p.page.click('#fhint [data-v="not"]');
  await p.sleep(200);
  const off = (await flow(p)).off || {}, days = (off.shchedryk - Date.now()) / 86400000;
  ok(!(await hint(p)) && days > 6.9 && days <= 7, `Not now: quiet for ${days.toFixed(2)} days`);
  await p.page.reload();
  await p.page.evaluate(() => window.__piano.arcReady);
  await p.page.click('[data-act=song-open][data-id=shchedryk]').catch(async () => { await p.page.goto(URL + '#/songs'); await p.page.click('[data-act=song-open][data-id=shchedryk]'); });
  await p.page.waitForSelector('[data-act=song-to]', { state: 'attached' });
  await p.bars(14, 18);
  await setup(p);
  await p.sleep(2500);
  ok(!(await hint(p)), 'still quiet after a reload');
  // eight days later the same pause is named again
  await p.page.evaluate(() => { const real = Date.now; Date.now = () => real() + 8 * 86400000; });
  await setup(p); await setup(p);
  await waitHint(p);
  ok(HINT.test(await hint(p)), 'back after 7 days');
  await p.close();
}

async function inPiece() {
  const p = await open(14, 18, { flow: false });
  await pauses(p, 5);
  await setup(p);
  await waitHint(p);
  await p.page.click('#fhint [data-v="go:hint"]');
  await p.page.waitForSelector('#fltrh:not([hidden])');
  await p.page.click('[data-act=flow][data-v="tr:step:3"]');
  await p.sleep(300);
  const S16 = BARS[16].t, W = E.writtenOnsets(E.sliceNotes(SONG, 0, BARS.length, 'B')).filter((w) => w.t >= S16 - 2 - 1e-6 && w.t < S16 + 2 - 1e-6);
  await p.play(W.flatMap((w) => w.ns.map((n) => [Math.round((w.t - W[0].t) * 750), n.m, 300])));
  await p.done(6);
  await p.sleep(1800);
  const key = 'shchedryk|B|16>17', ctx0 = ((await flow(p)).s[key] || {}).ctx || [];
  await p.page.click('[data-v="mode:free"]'); // out of the trainer: its screen has no Setup button
  await p.sleep(300);
  await setup(p); // the stage switch of the Flow screen is in Setup
  await p.page.click('#axLearn');
  await p.sleep(300);
  if (await p.page.locator('#fsetup.open').count()) await setup(p);
  await p.bars(14, 18);
  await p.play(part(14, 18, 110));
  await p.done(7);
  await p.page.waitForFunction(([k, n]) => (((window.__piano.data().flow || {}).s || {})[k]?.ctx || []).length > n, [key, ctx0.length], { timeout: 5000 }).catch(() => {});
  const ctx1 = (await flow(p)).s[key].ctx || [];
  ok(ctx1.length === ctx0.length + 1 && ctx1[ctx1.length - 1] === 1, `a Learn try over 4 bars says it held: ${JSON.stringify(ctx0)} -> ${JSON.stringify(ctx1)}`);
  await p.close();
}

async function sizes() {
  for (const [w, h] of [[882, 740], [740, 882], [412, 915], [1600, 800]]) {
    const p = await open(14, 18, { flow: false, w, h });
    await pauses(p, 5);
    await setup(p);
    await waitHint(p);
    await shot(p, `hint-${w}`);
    await p.page.click('#ppan .pph');
    await p.page.waitForSelector('#fprog .fpline', { timeout: 15000 });
    await p.page.locator('#fprog .fpline .btn').scrollIntoViewIfNeeded();
    await shot(p, `panel-${w}`);
    const bad = await p.page.evaluate(() => {
      const out = [], plate = document.getElementById('fsetup');
      if (document.documentElement.scrollWidth > innerWidth + 1) out.push('page wider');
      for (const e of document.querySelectorAll('#fhint *, #fprog *')) { const r = e.getBoundingClientRect(), sheet = (plate && plate.contains(e) ? plate : document.body).getBoundingClientRect(); if (r.width && (r.right > sheet.right + 1 || r.left < sheet.left - 1)) out.push(e.tagName + '.' + e.className); }
      return out;
    });
    ok(!bad.length, `${w}x${h}: the hint and the block fit their boxes ${bad.slice(0, 3)}`);
    await p.close();
  }
}

const PARTS = { hintAndPanel, notNow, inPiece, sizes }, pick = (process.env.ONLY || '').split(',').filter(Boolean);
await Promise.all(Object.keys(PARTS).filter((k) => !pick.length || pick.includes(k)).map((k) => PARTS[k]().catch((e) => ok(false, k + ': ' + e.message.split('\n').slice(0, 3).join(' | ')))));
await browser.close();
console.log(fails ? fails + ' FAILED' : 'all passed');
process.exit(fails ? 1 : 0);
