// Rhythm block of Guided Practice + start tempo (0.69.0, Rhythm Trainer stage W3-F). Shchedryk bars 1-4 memorized, two weak
// judged Rhythm runs in his log -> Start Learning plans a Rhythm block: Listen (once through, by itself), Tap (2 clean taps on
// any key, the tap runs count), then the Rhythm run with the click at his start tempo (2 clean) -> data.guide has the block,
// data.rt the counters. And a piece with no tempo of its own opens at 85 % of the tempo he plays it at (not 60 %).
// Run: python3 -m http.server 8123 & node e2e/rhythmblock.mjs   (W, H to change; ONLY=1,2 to pick parts)
import { createRequire } from 'module';
import { SHCHEDRYK as SONG } from '../js/songs/shchedryk.js';
import { bars, sliceNotes, steps as songSteps } from '../js/engine/song.js';
import { songHash } from '../js/engine/attempts.js';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const W = +(process.env.W || 832), H = +(process.env.H || 655);
const RUN = (k) => !process.env.ONLY || process.env.ONLY.split(',').includes(String(k));
const SHOTS = process.env.SHOTS || '';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };

// ---- his log, built like his: real key rows at the score's pace ----
const BS = bars(SONG), ARR = songHash(SONG), DAY = 86400000;
let seq = 0;
function run(t, from, to, o = {}) {
  const hands = o.hands || 'B', mode = o.mode || 'notes', bpm = o.bpm || 72, beatMs = 60000 / bpm;
  const keys = [];
  for (const s of songSteps(sliceNotes(SONG, from, to, hands, BS))) {
    const at = Math.round((s.t - BS[from].t) * beatMs) + 400;
    s.ids.forEach((m, j) => keys.push([at + j * 8, m, 60, 250, s.t, 1]));
  }
  return { id: 'e' + (++seq), t, song: SONG.id, range: from + '-' + to, hands, mode, tempo: 100, bpm: 84, ms: keys[keys.length - 1][0] + 300, keys, errs: 0, src: 'free', arr: ARR, names: 'hold', hints: [], stage: 'practice' };
}
function rr(t, from, to, hit) {
  return { id: 'r' + (++seq), t, song: SONG.id, range: from + '-' + to, hands: 'B', mode: 'rhythm', tempo: 80, bpm: 70, ms: 20000, keys: [], errs: 0, src: 'free', arr: ARR, pass: false,
    rt: { v: 1, j: { clk: 1, own: 0, on: 20, pl: 40, n: 40, hit, st: [], stab: 0.05, pace: 1, bpm: 70 } } };
}
const NOW = Date.now();
const memorized = () => {
  const log = [];
  for (let d = 5; d >= 4; d--) for (let k = 0; k < 4; k++) log.push(run(NOW - d * DAY + k * 180000, 0, 4));
  log.push(run(NOW - 3 * DAY, 0, 4, { mode: 'recall' }), run(NOW - 3 * DAY + 120000, 0, 4, { mode: 'recall' }));
  return log;
};
const weak = () => [rr(NOW - 1 * DAY, 0, 4, [[1, BS[1].t + 2, 300], [2, BS[2].t + 2, 300]]), rr(NOW - 1 * DAY + 300000, 0, 4, [[1, BS[1].t + 2, 300], [3, BS[3].t + 2, 300]])];

const fakeMidi = () => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: () => {} };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  navigator.permissions.query = async () => ({ state: 'granted' });
  window.__fake = {
    on: (m, v = 80, t) => input.onmidimessage && input.onmidimessage({ data: [0x90, m, v], timeStamp: t ?? performance.now() }),
    off: (m, t) => input.onmidimessage && input.onmidimessage({ data: [0x80, m, 0], timeStamp: t ?? performance.now() }),
  };
};
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const errors = [];
async function fresh(log) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
  await ctx.addInitScript(fakeMidi);
  const page = framed(await ctx.newPage());
  page.on('pageerror', (e) => errors.push(e.stack.split('\n').slice(0, 4).join(' ')));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL + '#/songs');
  await page.waitForTimeout(500);
  await page.evaluate((log) => { const p = window.__piano.prog(); p.log.push(...log); window.__piano.saveProg(); }, log);
  return page;
}
const shot = (page, n) => (SHOTS ? page.screenshot({ path: `${SHOTS}/${n}-${W}.png` }) : null);
const gd = (page) => page.evaluate(() => { const G = window.__piano.gd(); const P = window.__piano.state().sp; return G && { kind: G.blk && G.blk.kind, si: G.si, steps: G.steps && G.steps.map((s) => s.id), tempo: G.blk && G.blk.tempo, bpm: G.blk && G.blk.bpm, minutes: G.blk && G.blk.minutes, rtst: P && P.o && P.o.rtst, rst: P && P.rst, mode: P && P.o && P.o.mode, tries: G.tries.length, over: G.over, n: G.n }; });

if (RUN(1)) {
  const page = await fresh([...memorized(), ...weak()]);
  const sleep = (ms) => page.waitForTimeout(ms);
  // Start Learning (song only, 20 minutes): skip what comes before the Rhythm block (a cold check of bars 1-4)
  await page.evaluate(() => window.__piano.guideRhythm(true)); // rhythm work in lessons is off since 0.70.1; this checks the path itself
  await page.evaluate(() => window.__piano.gdStart('shchedryk', { minutes: 20, type: 'song' }));
  await sleep(500);
  let g = await gd(page);
  for (let k = 0; k < 6 && g && g.kind !== 'rhythm'; k++) { await page.evaluate(() => window.__piano.gdAct('skip')); await sleep(1700); g = await gd(page); }
  ok(g && g.kind === 'rhythm', 'Start Learning plans a Rhythm block for the memorized bars with weak rhythm (kind ' + (g && g.kind) + ')');
  ok(g && g.steps.join() === 'rtlisten,rttap,rtguided', 'steps Listen, Tap, Guided: ' + (g && g.steps.join()));
  ok(g && g.minutes === 3 && g.tempo > 60 && g.bpm > 50, `3 minutes in a sitting of 20, his start tempo ${g && g.bpm} bpm (${g && g.tempo} %)`);
  // Listen: the trainer's own stage, plays through once by itself, then the step is done
  ok(g.rtst === 'listen' && g.rst === 'listen' && g.mode === 'rhythm', 'step 1 opens the trainer on Listen (' + g.rtst + '/' + g.rst + ')');
  await page.waitForFunction(() => { const P = window.__piano.state().sp; return !!(P && P.rtJob && P.rtJob.kind === 'listen'); }, null, { timeout: 4000 }).catch(() => {});
  let st = await page.evaluate(() => { const P = window.__piano.state().sp; return { job: !!(P.rtJob && P.rtJob.kind === 'listen'), once: P.rtOnce, card: (document.getElementById('lhead') || {}).textContent + ' | ' + ((document.querySelector('.fline') || {}).textContent || '') }; });
  ok(st.job && st.once, 'Listen started by itself, once through (loop off)');
  ok(/Listen once, with the click and the count/.test(st.card || ''), 'the header says what Listen does: ' + st.card);
  await sleep(1500); await shot(page, 'now-1-listen');
  await page.waitForFunction(() => { const G = window.__piano.gd(); return G.si >= 1; }, null, { timeout: 40000 }).catch(() => {});
  g = await gd(page);
  ok(g.si === 1 && g.steps[1] === 'rttap', 'the Listen played through: next step Tap (' + g.si + ')');
  await sleep(1800);
  g = await gd(page);
  ok(g.rtst === 'tap' && g.rst === 'tap', 'step 2 opens the trainer on Tap (' + g.rst + ')');
  // Tap: any key in the rhythm of the notes; 2 clean runs
  const tapPlan = async () => {
    await page.click('#runBtn');
    await sleep(120);
    const plan = await page.evaluate(() => { const P = window.__piano.state().sp, R = P.rtJob; return R && { at: R.targets.map((t) => R.J.perf(R.J.map.timeOf(t - R.b0)) + R.lat), end: R.J.perf(R.J.map.timeOf(R.end - R.b0)) }; });
    if (!plan) return null;
    await page.evaluate(({ at }) => at.forEach((t, i) => { setTimeout(() => { window.__fake.on(40 + (i % 30), 80, t); window.__fake.off(40 + (i % 30), t + 120); }, Math.max(0, t - performance.now() + 2)); }), plan);
    await sleep(Math.max(0, plan.end - (await page.evaluate(() => performance.now()))) + 1200);
    return plan;
  };
  await shot(page, 'now-2-tap');
  const p1 = await tapPlan();
  g = await gd(page);
  ok(p1 && g.tries === 1 && g.si === 1, 'one clean Tap run is one try, the step needs two (' + (g && g.tries) + ' tries, step ' + (g && g.si) + ')');
  const p2 = await tapPlan();
  await sleep(1800);
  g = await gd(page);
  ok(g.si === 2 && g.steps[2] === 'rtguided', 'two clean Tap runs: next step Guided (' + g.si + ')');
  st = await page.evaluate(() => { const d = window.__piano.data().rt || {}; return { rt: d['shchedryk:0-4:B'] || null, tap: (window.__piano.data().rtap || []).length }; });
  ok(st.rt && st.rt.l >= 1 && st.rt.t >= 2 && st.rt.tok >= 2 && st.tap >= 2, 'data.rt counts the trainer work: ' + JSON.stringify(st));
  await page.waitForFunction(() => !window.__piano.gd().pend, null, { timeout: 8000 }); await sleep(600); // the next step opens 3 s after a clean try
  // Guided: the Rhythm run with the click at the block's tempo, 2 clean
  st = await page.evaluate(() => { const P = window.__piano.state().sp, c = window.__piano.cfg().song; return { mode: P.o.mode, pct: c.tempo.shchedryk, rst: P.rst, metro: P.o.metro }; });
  const G0 = await gd(page);
  await shot(page, 'now-3-guided');
  ok(st.mode === 'rhythm' && Math.abs(st.pct - G0.tempo) < 0.02 && st.metro, 'step 3 is the Rhythm run with the click at the block tempo (' + st.pct + ' %)');
  const playRun = () => page.evaluate(() => new Promise((done) => {
    const P = window.__piano.state().sp, F = window.__fake;
    const ts = [...new Set(P.notes.map((n) => Math.round(n.t * 48)))].sort((a, b) => a - b);
    let last = 0;
    for (const n of P.notes) {
      const at = P.t0 + (n.t - P.notes[0].t) * P.bm + (P.tFirst - P.t0), dur = n.d * P.bm * 0.8;
      const dl = Math.max(0, at - performance.now());
      setTimeout(() => F.on(n.m, 80, at), dl);
      setTimeout(() => F.off(n.m, at + dur), dl + dur);
      last = Math.max(last, dl + dur);
    }
    setTimeout(done, last + 300);
  }));
  for (let i = 0; i < 2; i++) {
    await page.evaluate(() => { window.__piano.rhythmStart(); window.__piano.paintSong(); });
    await page.waitForFunction(() => { const P = window.__piano.state().sp; return P.rs === 'run' && (!P.cinEnd || performance.now() > P.cinEnd - 400); }, null, { timeout: 9000 }).catch(() => {});
    await playRun();
    await page.waitForFunction(() => { const G = window.__piano.gd(); return !G || G.blk == null || G.blk.kind !== 'rhythm' || G.over; }, null, { timeout: 6000 }).catch(() => {});
    await sleep(300);
  }
  await sleep(2200);
  const rec = await page.evaluate(() => { const g = window.__piano.data().guide.shchedryk; const d = Object.values(g.days)[0]; return d.blocks.filter((b) => b.kind === 'rhythm'); });
  ok(rec.length === 1 && rec[0].end === 'done' && rec[0].bpm > 50 && rec[0].tempo > 60, 'data.guide keeps the Rhythm block with its tempo: ' + JSON.stringify(rec[0]));
  const last = await page.evaluate(() => { const l = window.__piano.prog().log; return l.filter((e) => e.mode === 'rhythm' && e.rt && e.t > Date.now() - 120000).length; });
  ok(last >= 2, 'the two Rhythm runs are logged with the judge numbers (rt.j): ' + last);
  g = await gd(page);
  ok(!g || g.kind !== 'rhythm' || g.over, 'the block is over: the sitting goes on (' + (g && g.kind) + ')');
  await page.context().close();
}

if (RUN(2)) {
  // a piece with no tempo of its own opens at 85 % of the tempo he plays it at: 72 bpm of 84 -> 61 bpm (2 bpm steps) = 72 %
  const log = [];
  for (let k = 0; k < 6; k++) log.push(run(NOW - 2 * DAY + k * 200000, 0, 4, { bpm: 72 }), run(NOW - 2 * DAY + k * 200000 + 100000, 4, 8, { bpm: 72 }));
  let page = await fresh(log);
  const bpmShown = async (p) => { await p.evaluate(() => { const c = window.__piano.cfg().song; c.mode = 'rhythm'; window.__piano.openSong('shchedryk', 0, 'B'); window.__piano.paintSong(); }); await p.waitForTimeout(300); return p.evaluate(() => ({ bpm: +document.getElementById('tpb').textContent, own: window.__piano.cfg().song.tempo.shchedryk })); };
  let st = await bpmShown(page);
  ok(st.own === undefined && st.bpm >= 60 && st.bpm <= 64, `with his Learn runs at 72 bpm the piece opens at ${st.bpm} bpm (85 % of his tempo), not 50`);
  await page.evaluate(() => { const c = window.__piano.cfg().song; c.tempo.shchedryk = 70; window.__piano.paintSong(); });
  st = await bpmShown(page);
  ok(st.bpm === 59, 'a tempo he set himself stays as it is (70 % = ' + st.bpm + ' bpm)');
  await page.context().close();
  page = await fresh([]);
  st = await bpmShown(page);
  ok(st.bpm === 50, 'nothing to read: 60 % of the written tempo as before (' + st.bpm + ' bpm)');
  await page.context().close();
}

ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
await browser.close();
console.log(fails ? fails + ' FAIL' : 'ALL PASS');
process.exit(fails ? 1 : 0);
