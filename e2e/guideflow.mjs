// Flow in Start Learning (stage F10) in a real browser with a MIDI piano: the Flow sitting type (plan, a known part, a
// connection that passes after one try without a pause, listen and play, Skip, stop in the middle keeps the try, the
// summary), his own Flow settings untouched, and the connection block's words. History: passes of bars 9-24 with a stop
// before bar 17. Run: python3 -m http.server 8123 & node e2e/guideflow.mjs   (SHOTS=dir screenshots, W= H=)
import { createRequire } from 'module';
import * as E from '../js/engine/index.js';
import { SHCHEDRYK as SONG } from '../js/songs/shchedryk.js';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const W = +(process.env.W || 882), H = +(process.env.H || 740);
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };

// his history: six passes of bars 9-16 and 13-20, a stop of 0.9 s before bar 17 in the last five
const BARS = E.bars(SONG);
function history() {
  const prog = E.emptyProgress(), now = Date.now() - 3 * 86400000;
  const run = (from, to, i, pauseBar) => {
    const notes = E.sliceNotes(SONG, from, to, 'B'), W2 = E.writtenOnsets(notes), keys = [];
    let add = 0;
    for (const w of W2) {
      if (pauseBar != null && Math.abs(w.t - BARS[pauseBar].t) < 1e-6) add += 900;
      for (const n of w.ns) keys.push([Math.round((w.t - W2[0].t) * 700 + add), n.m, 62, 250, w.t, 1]);
    }
    E.recordRun(prog, 'shchedryk', from + '-' + to, { hands: 'B', mode: 'notes', src: 'free', stage: 'practice', tempo: 100, bpm: 84, errs: 0, missed: [], ms: keys.at(-1)[0] + 500, keys }, now + i * 60000, BARS, { song: SONG });
  };
  for (let i = 0; i < 6; i++) { run(8, 16, i * 2, null); run(12, 20, i * 2 + 1, i ? 16 : null); }
  return prog;
}

const fakeMidi = () => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: () => {} };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  navigator.permissions.query = async () => ({ state: 'granted' });
  const send = (d, t) => input.onmidimessage && input.onmidimessage({ data: d, timeStamp: t });
  const at = (t, f) => new Promise((r) => setTimeout(() => { f(); r(); }, Math.max(0, t - performance.now())));
  window.__fake = { play(keys) { const t0 = performance.now() + 60; return Promise.all(keys.flatMap(([t, m, hold]) => [at(t0 + t, () => send([0x90, m, 80], t0 + t)), at(t0 + t + hold, () => send([0x80, m, 0], t0 + t + hold))])); } };
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
await ctx.addInitScript(fakeMidi);
await ctx.addInitScript(([prog]) => {
  window.__pianoFrame = true;
  if (localStorage.getItem('piano.songs.v1')) return;
  localStorage.setItem('piano.songs.v1', prog);
  localStorage.setItem('piano.data.v1', JSON.stringify({ v: 2, items: {}, rounds: [], log: [], sessions: [], lessons: [] }));
  localStorage.setItem('piano.settings', JSON.stringify({ song: { kbOff: true, sv: 1, sv2: 1, shch2: 1 }, flow: { on: false, mode: 'guided', loop: true } }));
}, [JSON.stringify(history())]);
const page = framed(await ctx.newPage()), errors = [];
page.setDefaultTimeout(9000);
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(URL + '#/songs');
await page.evaluate(() => window.__piano.arcReady);
const sleep = (ms) => page.waitForTimeout(ms);
const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}-${W}.png` }); };
const text = (sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; }, sel);
const gd = () => page.evaluate(() => { const G = window.__piano.gd(); return G && { kind: G.blk && G.blk.kind, spot: G.blk && G.blk.spot && G.blk.spot.id, si: G.si, step: G.steps && G.steps[G.si] && G.steps[G.si].mode, over: G.over, pend: G.pend, msg: G.msg, done: G.done.map((d) => [d.kind, d.end, d.ok, d.note || '']) }; });
const log = () => page.evaluate(() => window.__piano.prog().log);
// the written notes of the step on screen, evenly; stopAt = the bar line (bar index) before which he stops; upTo = only so many onsets
const play = async ({ stopAt = -1, upTo = 1000 } = {}) => {
  await sleep(300);
  const keys = await page.evaluate(([bars, stop, n]) => {
    const P = window.__piano.state().sp, ts = [...new Set(P.notes.map((x) => x.t))].sort((a, b) => a - b).slice(0, n), out = [];
    let add = 0;
    for (const t of ts) {
      if (stop >= 0 && Math.abs(t - bars[stop]) < 1e-6) add += 900;
      for (const x of P.notes.filter((q) => q.t === t)) out.push([Math.round((t - ts[0]) * 600 + add), x.m, 220]);
    }
    return out;
  }, [BARS.map((b) => b.t), stopAt, upTo]);
  await page.evaluate((k) => __fake.play(k), keys);
};
const settle = () => page.waitForFunction(() => { const G = window.__piano.gd(); return G && (G.msg || G.over); }, null, { timeout: 20000 });
const next = async () => { await page.click('[data-act=gd][data-x=fnext]'); await sleep(600); };

// connect the piano (the Home chip), then the start screen
await page.evaluate(() => window.__piano.go('home'));
await page.click('[data-go=connect]:visible');
if (await page.$('[data-act=midi-connect]')) await page.click('[data-act=midi-connect]');
await sleep(300);
await page.evaluate(() => window.__piano.go('songs'));
await sleep(300);
await page.click('[data-act=gd][data-x=open][data-v=shchedryk]');
await page.click('[data-act=gd][data-x=type][data-v=flow]');
await page.click('[data-act=gd][data-x=len][data-v="15"]');
await page.waitForFunction(() => /without a pause/.test(document.getElementById('gplan').textContent), null, { timeout: 20000 });
const rows = await page.$$eval('#gplan .row', (x) => x.map((r) => r.textContent.replace(/\s+/g, ' ').trim()));
ok(/^Bars \d+–\d+ once through/.test(rows[0]) && /^Bar 16 into 17 without a pause/.test(rows[1]), 'Flow plan: a known part, then the connection he pauses at: ' + JSON.stringify(rows));
ok(!rows.some((r) => /Rhythm|bpm|New:/.test(r)), 'no rhythm, tempo or new material in a Flow sitting');
await shot('flow-start');

await page.click('[data-act=gd][data-x=start]');
await sleep(600);
let g = await gd();
ok(g.kind === 'flowknown' && g.step === 'flow', 'starts with the known part on Flow: ' + JSON.stringify(g));
ok(await page.$('#flMode') === null && await page.$('#fsetup #flLoop') === null && await page.$('#flLoop') === null, 'no mode switch or Loop in a sitting');
ok(/once through/.test(await text('#lesTitle')) && await page.$('#letBtn') !== null, 'the task in the header, and Letters: ' + await text('#lhead'));
await shot('flow-known');
const n0 = (await log()).length;
await play();
await settle();
g = await gd();
let l = (await log()).at(-1);
ok((await log()).length === n0 + 1 && l.src === 'guide' && l.g === 'flowknown' && l.fl && l.fl.c === 'free' && !l.ab, 'the pass is a stored Flow try: ' + JSON.stringify([l.src, l.g, l.fl && l.fl.c, l.range, l.errs]));
ok(await page.$('#tl .rib g, #tl g.rib, #tl .rib') !== null, 'the ribbon shows under the notes');
ok((await text('#sfb')).length > 3, 'one line says what the pass showed: ' + await text('#sfb'));
await shot('flow-known-result');
await next();

g = await gd();
ok(g.kind === 'flow' && g.spot === '16>17' && g.step === 'flow', 'then the connection 16 to 17: ' + JSON.stringify(g));
ok(/Bar 16 into 17/.test(await text('#lesTitle')), 'the header names it: ' + await text('#lesTitle'));
await play({ stopAt: 16 });
await settle();
g = await gd();
ok(!g.pend && g.kind === 'flow' && /A pause of \+0\.\d s at the connection/.test(g.msg), 'a stop there: not passed, it says how long: ' + g.msg);
await shot('flow-pause');
await sleep(1500);
await play();
await page.waitForFunction(() => /Across/.test(window.__piano.gd().msg), null, { timeout: 20000 });
g = await gd();
l = (await log()).at(-1);
ok(g.pend && l.fl.c === 'trainer' && !!l.win, 'one try without a pause passes it (a window try, logged only)');
const rec = await page.evaluate(() => Object.entries((window.__piano.data().flow || {}).s || {}));
ok(rec.length === 1 && /\|B\|16>17$/.test(rec[0][0]) && rec[0][1].w.at(-1) === 1 && rec[0][1].ok.length === 1, 'the trainer record knows it: ' + JSON.stringify(rec));
await next();

g = await gd();
ok(g.done.some((d) => d[0] === 'flow' && d[1] === 'done' && d[2] === true && d[3] === 'No pause'), 'the connection block is done: ' + JSON.stringify(g.done));
ok(g.kind === 'flowlisten' && g.step === 'listen', 'then listen and play (one connection was weak): ' + JSON.stringify(g));
await page.click('[data-act=gd][data-x=got]');
await page.waitForFunction(() => { const G = window.__piano.gd(); return G.steps[G.si].mode === 'flow' && !G.pend; }, null, { timeout: 9000 });
await sleep(400);
await play({ upTo: 4 }); // half way, then Finish now: what he played is kept
const n1 = (await log()).length;
await page.click('#lhead .ltt'); await sleep(350);
await page.click('.sheet [data-act=les][data-v=finish]');
await sleep(800);
l = (await log()).at(-1);
ok((await log()).length === n1 + 1 && l.ab && l.end === 'choice' && l.keys.length >= 4, 'stopped in the middle: the try is kept: ' + JSON.stringify([l.end, l.keys.length]));
ok(await page.evaluate(() => window.__piano.state().screen) === 'guidedone', 'summary');
const sum = await text('.scroll');
ok(/once through/.test(sum) && /Bar 16 into 17/.test(sum) && /No pause/.test(sum), 'the summary says what each part showed: ' + sum);
await shot('flow-done');
const flow = await page.evaluate(() => window.__piano.cfg().flow);
ok(flow.on === false && flow.mode === 'guided' && flow.loop === true, 'his own Flow settings are as before: ' + JSON.stringify(flow));

// the same day again: the connection is not asked a second time
await page.click('[data-act=gd][data-x=ten]');
await sleep(1000);
const spots = await page.evaluate(() => { const out = []; const G = window.__piano.gd(); out.push(G.blk.spot && G.blk.spot.id); return out; });
await page.evaluate(() => window.__piano.go('guide'));
await sleep(300);
ok(!spots.includes('16>17'), 'the same connection is not asked twice on one day: ' + JSON.stringify(spots));
// leave: the song opens as usual afterwards
await page.click('[data-act=gd][data-x=finish]');
await sleep(400);
await page.evaluate(() => window.__piano.go('songs'));
await page.click('[data-act=song-open][data-id=shchedryk]');
await sleep(300);
ok(await page.$('#lhead') === null && await page.$('#axFlow') !== null, 'afterwards the song opens as usual');
ok(!errors.length, 'no page errors: ' + errors.join(' | '));
await browser.close();
process.exit(fails ? 1 : 0);
