// Optional pedal practice on the song screen (0.90.0, stage 2) in a real browser with a MIDI piano: off by default and
// nothing of it is drawn; turning it on opens "How to change the pedal" with the signal test; the line under the notes; a
// bar edited by hand; a Flow pass with one change held too long and one gap; the sheets; a pass with no pedal; off again.
// Run: python3 -m http.server 8123 & node e2e/pedal.mjs      (SHOTS=dir saves pictures)
import { createRequire } from 'module';
import * as E from '../js/engine/index.js';
import { SHCHEDRYK as SONG } from '../js/songs/shchedryk.js';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const SHOTS = process.env.SHOTS || '';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };

const BARS = E.bars(SONG), BM = 750;
function part(from, to) {
  const W = E.writtenOnsets(E.sliceNotes(SONG, from, to, 'B'));
  return W.flatMap((w) => w.ns.map((n) => [Math.round((w.t - W[0].t) * BM), n.m, Math.round(Math.min(n.d * BM * 0.8, 0.4 * BM))]));
}
// bars 5-12 as written; `late` ms added to the lift per bar number (negative = lifted before the new note)
function feet(from, to, off = {}) {
  const out = [[150, 1]];
  for (let b = from + 1; b < to; b++) {
    const t = (BARS[b].t - BARS[from].t) * BM, d = off[b + 1] || 0;
    out.push([t + 60 + d, 0], [t + 200 + Math.max(0, d), 1]);
  }
  out.push([(BARS[to - 1].t - BARS[from].t) * BM + 2400, 0]);
  return out;
}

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
    // keys and pedal moves on one start time: [ms, 1 down | 0 up]
    both(keys, peds) { const t0 = performance.now() + 60; return Promise.all([...keys.flatMap(([t, m, hold, v = 80]) => [at(t0 + t, () => send([0x90, m, v], t0 + t)), at(t0 + t + hold, () => send([0x80, m, 0], t0 + t + hold))]), ...peds.map(([t, d]) => at(t0 + t, () => send([0xb0, 64, d ? 127 : 0], t0 + t)))]); },
    pedal(down) { send([0xb0, 64, down ? 127 : 0]); },
    // the keys carry their planned times, as a real piano's do: a busy test machine does not change the rhythm
    play(keys) { const t0 = performance.now() + 60; return Promise.all(keys.flatMap(([t, m, hold, v = 80]) => [at(t0 + t, () => send([0x90, m, v], t0 + t)), at(t0 + t + hold, () => send([0x80, m, 0], t0 + t + hold))])); },
    unplug() { input.state = 'disconnected'; access.inputs.delete('in1'); if (access.onstatechange) access.onstatechange({ port: input }); },
    hide(on) { Object.defineProperty(document, 'hidden', { configurable: true, get: () => on }); document.dispatchEvent(new Event('visibilitychange')); },
  };
  if (!localStorage.getItem('piano.settings')) localStorage.setItem('piano.settings', JSON.stringify({ song: { mode: o.mode, hands: 'B', kbOff: true, sv: 1, sv2: 1, shch2: 1 }, ...(o.cfg || {}) }));
};

const browser = await chromium.launch();
async function open({ w = 900, h = 800, cfg = null, mode = 'notes', flow = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
  await ctx.addInitScript(init, { mode, cfg });
  const page = framed(await ctx.newPage()), errors = [];
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL + '#/songs');
  await page.evaluate(() => window.__piano.arcReady);
  await page.click('[data-act=song-open][data-id=shchedryk]');
  await page.waitForSelector('[data-act=song-to]', { state: 'attached' }); // the screen comes a moment after the tap
  if (flow) await page.click('#axFlow');
  const set = (sel, v) => page.evaluate(([s, x]) => { const e = document.querySelector(s); e.value = x; e.dispatchEvent(new Event('change', { bubbles: true })); }, [sel, String(v)]);
  await set('[data-act=song-to]', BARS.length); await set('[data-act=song-from]', 4); await set('[data-act=song-to]', 12);
  await page.waitForTimeout(200);
  return {
    page, errors, sleep: (ms) => page.waitForTimeout(ms),
    n: (sel) => page.evaluate((s) => document.querySelectorAll(s).length, sel),
    text: (sel) => page.evaluate((s) => document.querySelector(s)?.textContent || '', sel),
    shot: async (name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); },
    log: () => page.evaluate(() => window.__piano.prog().log),
    done: (n) => page.waitForFunction((k) => window.__piano.prog().log.length >= k, n, { timeout: 20000 }),
    close: async () => { ok(!errors.length, 'no page errors: ' + errors.join(' | ')); await ctx.close(); },
  };
}
const setup = async (p) => { await p.page.click('#setupBtn'); await p.sleep(350); };

async function main() {
  const p = await open();
  const { page } = p;
  ok((await p.n('#tl .pedal')) === 0 && (await p.n('#pfoot')) === 0 && (await p.n('.pedb')) === 0, 'off by default: no line, no foot, no dock button');
  await p.shot('01-off');
  await setup(p);
  ok((await p.n('#tl .pedal')) === 0, 'still off');
  ok((await page.getAttribute('[data-x=pedal]', 'aria-checked')) === 'false', 'Setup › View has the Pedal switch, off');
  await p.shot('02-setup');
  await page.click('[data-x=pedal]');
  await p.sleep(300);
  ok(/How to change the pedal/.test(await p.text('.sheet')) && /Press the pedal once/.test(await p.text('#psig')), 'first time on: the how-to sheet with the signal test');
  await page.evaluate(() => __fake.pedal(true));
  await p.sleep(200);
  ok(/The pedal works/.test(await p.text('#psig')), 'the signal test sees the pedal');
  await page.evaluate(() => __fake.pedal(false));
  await p.shot('03-how');
  await page.click('[data-v=clean]');
  await p.sleep(500);
  ok(/clean changes/.test(await p.text('.toast, #toast')), 'Hear it clean plays');
  await page.click('.sheet [data-act=sheet]');
  await p.sleep(200);
  ok((await p.n('#tl .pedal .pl')) >= 4 && (await p.n('.pedb')) === 1, 'the line under the notes and the dock button');
  await p.shot('04-on');
  ok(/Foot up with each new bass note/.test(await p.text('#sfb')), 'the words under the sheet: ' + await p.text('#sfb'));
  await page.click('[data-act=why]');
  await p.sleep(300);
  await page.click('.sheet [data-x=pedhow]');
  await p.sleep(200);
  ok(/How to change the pedal/.test(await p.text('.sheet')), 'under “?” too');
  await page.click('.sheet [data-act=sheet]');
  await p.sleep(150);

  // a bar by hand
  await page.click('#tl rect[data-x=pedbar][data-v="6"]');
  await p.sleep(200);
  ok(/Pedal in bar 7/.test(await p.text('.sheet')), 'a tap on a bar opens its sheet');
  await p.shot('05-edit');
  await page.click('[data-x=pedset][data-v="6:none"]');
  await p.sleep(200);
  const stored = await page.evaluate(() => localStorage.getItem('piano.pedal.v1'));
  ok(/"6":"none"/.test(stored) && /no pedal/.test(await p.text('#tl')), 'No pedal is stored and drawn: ' + stored);
  await page.click('[data-x=pedset][data-v="6:change"]');
  ok((await page.evaluate(() => localStorage.getItem('piano.pedal.v1'))) === '{"v":1,"s":{}}', 'back to the suggestion');
  await page.click('.sheet [data-act=sheet]');
  await p.sleep(150);

  // a pass: bar 8 held too long, the foot up early before bar 11
  const run = page.evaluate(([k, f]) => __fake.both(k, f), [part(4, 12), feet(4, 12, { 8: 400, 11: -450 })]);
  await p.sleep(2000);
  ok(/Pedal down/.test(await p.text('#pfoot')) && (await p.n('#tl .pseg-l.now')) === 1, 'while he plays: Pedal down and the lit stretch of the line');
  await p.shot('06-play');
  await run;
  await p.done(1);
  await p.sleep(500);
  const card = await p.text('#sres');
  ok(/Pedal: 5 of 7 changes clean/.test(card) && /Held too long into bar 8/.test(card) && /a gap before bar 11/.test(card) && /Not graded/.test(card), 'the pedal card: ' + card.slice(0, 160));
  const last = (await p.log()).at(-1);
  ok(last.pd && last.pd.n === 7 && last.pd.ok === 5 && last.ped.length > 10, 'the try keeps the verdict: ' + JSON.stringify(last.pd));
  ok((await p.n('#tl .pbad')) === 1 && (await p.n('#tl .pgap')) === 1 && (await p.n('#tl .own')) > 0 && (await p.n('#tl .rib')) === 0, 'marks on the line, no timing ribbon in the Pedal view');
  await p.shot('07-result');
  await page.click('#tl rect[data-x=peditem][data-v]:first-of-type').catch(() => {});
  await page.evaluate(() => document.querySelector('#tl .pbad').parentNode.querySelector('rect[data-x=peditem]').dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await p.sleep(250);
  const det = await p.text('.sheet');
  ok(/Pedal, bar 7 into 8/.test(det) && /after the new bass note/.test(det) && /Old bass/.test(det) && /Left hand \+ pedal/.test(det), 'the sheet of the red change: ' + det.slice(0, 120));
  ok(!/\b[A-G](♯|♭|#)?\d\b/.test(det), 'no note names in it');
  await p.shot('08-detail');
  await page.click('[data-x=pedsnd][data-v=mine]');
  await p.sleep(400);
  await page.click('[data-x=pedsnd][data-v=ok]');
  await p.sleep(400);
  await page.click('.sheet [data-act=sheet]');
  await page.click('[data-x=pedview][data-v=timing]');
  await p.sleep(300);
  ok((await p.n('#tl .rib')) > 0 && (await p.n('#tl .pbad')) === 0 && /5 of 7\s*pedal changes clean/.test(await p.text('#sres')) && /notes/.test(await p.text('#sres')), 'Timing: today’s result plus the count');
  await p.shot('09-timing');
  await page.click('[data-x=pedview][data-v=pedal]');

  // no pedal in a pass
  await page.click('#runBtn');
  const run2 = page.evaluate((k) => __fake.play(k), part(4, 12));
  await run2;
  await p.done(2);
  await p.sleep(600);
  ok(/No pedal in this pass/.test(await p.text('#sres')) && /Turn pedal off/.test(await p.text('#sres')) && (await p.log()).at(-1).pd === undefined, 'no signal: the calm card');
  await p.shot('10-none');

  // the card's button: the same bars with the left hand alone
  await page.click('[data-x=pedview][data-v=pedal]').catch(() => {});
  const run3 = page.evaluate(([k, f]) => __fake.both(k, f), [part(4, 12), feet(4, 12)]);
  await page.click('#runBtn');
  await run3;
  await p.done(3);
  await p.sleep(500);
  await page.click('#sres [data-x=pedleft]');
  await p.sleep(400);
  ok(/left hand/i.test(await p.text('#phMeta')) && (await p.n('#tl .pedal .pl')) > 0, 'Left hand + pedal: ' + await p.text('#phMeta'));

  // off again from the dock
  await page.click('.pedb');
  await p.sleep(300);
  ok((await p.n('#tl .pedal')) === 0 && (await p.n('#pfoot')) === 0 && !/pedal/i.test(await p.text('#sres')), 'off: nothing of the pedal is left');
  await p.close();

  // other layouts: the narrow scrolling screen, Rhythm on the timeline, and a lesson-free Learn with the eye
  const q = await open({ w: 412, h: 900, flow: false, cfg: { song: { mode: 'notes', hands: 'B', kbOff: true, sv: 1, sv2: 1, shch2: 1, pedal: true, pedalSeen: true } } });
  ok((await q.n('#tl .pedal .pl')) > 0, 'narrow phone: the line is there');
  await q.shot('11-narrow');
  await q.close();
  const r = await open({ w: 900, h: 800, flow: false, mode: 'rhythm', cfg: { song: { mode: 'rhythm', hands: 'B', kbOff: true, sv: 1, sv2: 1, shch2: 1, pedal: true, pedalSeen: true, view: { rhythm: 'tl' }, metro: false } } });
  ok((await r.n('#tl .pedal .pl')) > 0, 'Rhythm: the line under the notes or the timeline');
  // a Rhythm run keeps its own result, the pedal card sits under it
  const bm = await r.page.evaluate(() => 60000 / parseFloat(document.getElementById('tpb').textContent));
  await r.page.click('#runBtn');
  await r.sleep(300);
  const k = bm / BM;
  await r.page.evaluate(([a, b]) => __fake.both(a, b), [part(4, 12).map(([t, m, h]) => [Math.round(t * k), m, Math.round(h * k)]), feet(4, 12).map(([t, d]) => [Math.round(t * k), d])]);
  await r.done(1);
  await r.sleep(800);
  ok(/Pedal: \d of 7 changes clean/.test(await r.text('#sres')), 'Rhythm result: ' + (await r.text('#sres')).slice(-160));
  await r.shot('12-rhythm');
  await r.close();
}

await main();
await browser.close();
console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
process.exit(fails ? 1 : 0);
