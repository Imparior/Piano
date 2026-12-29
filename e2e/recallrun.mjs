// Viktor 2026-12-11 "Прошел 2 раза а оно ниче": a piece block from memory, two bars at a time (Shchedryk bars 5-6, both
// hands, Bass line). Clean runs must move the block on as the line says, and the line must say one rule.
// Fake Web MIDI piano. Run: python3 -m http.server 8123 & node e2e/recallrun.mjs   (SHOTS=dir screenshots)
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const W = +(process.env.W || 832), H = +(process.env.H || 655);
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const fakeMidi = () => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map(), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  window.__fake = {
    on: (m, v = 80) => input.onmidimessage && input.onmidimessage({ data: [0x90, m, v], timeStamp: performance.now() }),
    off: (m) => input.onmidimessage && input.onmidimessage({ data: [0x80, m, 0], timeStamp: performance.now() }),
  };
};
const browser = await chromium.launch();
const errors = [];
const ctx = await browser.newContext({ viewport: { width: W, height: H }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
await ctx.addInitScript(fakeMidi);
await ctx.addInitScript(() => { if (!localStorage.getItem('piano.data.v1')) localStorage.setItem('piano.data.v1', JSON.stringify({ v: 2, items: {}, rounds: [], log: [], sessions: [], lessons: [] })); });
await ctx.addInitScript(() => { const k = 'piano.settings', s = JSON.parse(localStorage.getItem(k) || '{}'); if (!s.song || !s.song.sv) { s.song = Object.assign(s.song || {}, { lview: 'tl', cview: 'blank', view: 'tl', sv: 1 }); localStorage.setItem(k, JSON.stringify(s)); } }); // 0.26.0: this test checks the timeline / blank views (staff: e2e/staff.mjs)
const page = framed(await ctx.newPage());
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(URL);
await page.waitForTimeout(400);
await page.evaluate(() => window.__piano.go('home'));
await page.click('[data-go=connect]:visible');
await page.click('[data-act=midi-connect]');
await page.waitForTimeout(200);
const sleep = (ms) => page.waitForTimeout(ms);
const sp = () => page.evaluate(() => { const P = window.__piano.state().sp; return P && { idx: P.idx, ids: P.steps[P.idx] && P.steps[P.idx].ids, from: P.from, to: P.to, hands: P.hands, done: P.m && P.m.done, live: P.live, fb: P.fb, help: P.help, rev: P.rev, runs: P.runs, cleans: P.cleans, mode: (P.o || window.__piano.cfg().song).mode }; });
const press = async (ids) => { await page.evaluate((a) => a.forEach((m) => __fake.on(m)), ids); await sleep(40); await page.evaluate((a) => a.forEach((m) => __fake.off(m)), ids); await sleep(20); };
const playRun = async () => { for (let k = 0; k < 300; k++) { const s = await sp(); if (!s || !s.ids || s.done) break; await press(s.ids); } };
const blk = () => page.evaluate(() => { const S = window.__piano.state(), b = S.ses.blocks[S.ses.block]; return { res: b.res.map((x) => x.ok ? 1 : 0).join(''), adj: b.adj, why: b.why, run: b.run && { from: b.run.from, to: b.run.to, mode: b.run.mode, hands: b.run.hands }, sheet: S.sheet, head: (document.querySelector('.ses .r2, .sesbar .r2, .r2') || {}).textContent }; });
// Shchedryk progress, played as a learner: phrases 1 and 2 (bars 1-8) clean in Learn with both hands, nothing from memory
const step = () => page.evaluate(() => { const A = window.__piano, st = A.E.pieceStep(A.allSongs().find((s) => s.id === 'shchedryk'), A.planProg(), { now: Date.now(), tzMin: 0, drills: A.E.DRILLS_ALL }); return st && { chunk: st.chunk, mode: st.mode, from: st.from, to: st.to, hands: st.hands, kind: st.kind, why: st.why }; });
for (let k = 0; k < 30; k++) {
  const st = await step();
  if (st.mode === 'c' && st.chunk && st.from >= 4) break;
  await page.evaluate((st) => window.__piano.openSong('shchedryk', 0, st.hands, { mode: st.mode === 'c' ? 'recall' : 'notes', from: st.from, to: st.to }), st);
  await sleep(200);
  await playRun();
  await sleep(1500);
}
const st0 = await step();
ok(st0.mode === 'c' && st0.chunk && st0.from === 4 && st0.to === 6, 'seeded: the engine asks bars 5-6 from memory, two bars at a time: ' + JSON.stringify(st0));
// the Today session: one piece block on that step (as genSession builds it), then the play-through
await page.evaluate(() => window.__piano.go('home'));
await page.evaluate(() => window.__piano.sesStart()); await sleep(300);
await page.evaluate((st) => {
  const P = window.__piano, S = P.state(), E = P.E, data = P.data(), songs = P.allSongs();
  const parts = [{ part: 'piece', min: 4, track: 're', song: 'shchedryk', mode: st.mode, from: st.from, to: st.to, hands: st.hands, chunk: true, why: st.why }, { part: 'free', min: 2, track: 're', song: 'shchedryk', mode: 'n', from: 0, to: 4, hands: 'B', hide: true, why: '' }];
  const rows = E.planRows({ parts }, { songs, data });
  S.ses.gen = { ...S.ses.gen, parts };
  S.ses.blocks = parts.map((p, i) => ({ ...rows[i], p, runs: E.partRuns(p, { data, songs }), ri: -1, run: null, ms: 0, n: 0, ok: 0, res: [], adj: '', bonus: 0, closed: '', steps: [] }));
  S.ses.replanned = true;
  P.sesGo(0);
}, st0);
await sleep(400);
let s = await sp(), b = await blk();
ok(s.mode === 'recall' && s.from === 4 && s.to === 6 && s.hands === 'B', 'the block opens bars 5-6 from memory, both hands');
const tlText = () => page.$eval('#tl', (e) => e.textContent).catch(() => '');
// during the run nothing of the notes is shown (only "From memory")
await press(s.ids); await sleep(60);
ok(/From memory/.test(await tlText()) && !/B♭4|A4|G3/.test(await tlText()), 'during a run from memory the bars show no notes: ' + (await tlText()).slice(0, 60));
if (shots) await page.screenshot({ path: shots + '/a-during-' + W + '.png' });
// run 1 (Viktor's likely case): one wrong key -> the line says at once that it was not clean and why
s = await sp();
await press([s.ids[0] + 1]);
await playRun(); await sleep(700);
s = await sp(); b = await blk();
ok(/1 wrong key .* Not clean yet/.test(s.fb), 'a run with a wrong key says so at once: ' + s.fb);
ok(s.from === 4 && s.to === 6, 'not clean: the block stays on bars 5-6');
ok(/B♭4/.test(await tlText()) && (await page.$$('#tl .bad, #tl [class*=bad]')).length > 0, 'after the run the review shows the bars, the wrong key marked: ' + (await page.$$('#tl [class*=bad]')).length);
if (shots) await page.screenshot({ path: shots + '/b-wrong-' + W + '.png' });
// run 2: clean -> one clean run is the step's rule: bars 7-8 open
await press(await page.evaluate(() => window.__piano.state().sp.steps[0].ids));
await playRun(); await sleep(700);
s = await sp(); b = await blk();
ok(/Clean from memory · next: bars 7–8/.test(s.fb), 'the clean run says what comes next: ' + s.fb);
ok(b.run.from === 6 && b.run.to === 8 && b.run.mode === 'recall', 'one clean run of bars 5-6 moves the block to bars 7-8 (as the line says): ' + JSON.stringify(b.run));
ok(/Bars 7–8, from memory · Bass walks down from memory, two bars at a time: bars 7-8\. One clean try, then the whole phrase\.$/.test(b.head.trim()), 'the strip says one thing, the step it is on: ' + b.head);
ok(!/bars 5-6/.test(b.head), 'no line about the step before stays: ' + b.head);
if (shots) await page.screenshot({ path: shots + '/c-clean-' + W + '.png' });
await sleep(1600);
s = await sp();
ok(s.from === 6 && s.to === 8 && !s.done, 'bars 7-8 open from memory, ready: ' + JSON.stringify({ from: s.from, to: s.to, done: s.done }));
// bars 7-8 clean once -> the whole phrase (bars 5-8) from memory
await playRun(); await sleep(700);
b = await blk();
ok(b.run.from === 4 && b.run.to === 8, 'one clean run of bars 7-8 opens the whole phrase from memory: ' + JSON.stringify(b.run));
// the whole phrase from memory: one clean run, as its line says, and the block follows the engine (the join of phrases 1-2)
await sleep(1600);
const want = await step();
await playRun(); await sleep(700);
s = await sp(); b = await blk();
const eng = await step();
ok(b.run.from === eng.from && b.run.to === eng.to && /next:/.test(s.fb), 'after the whole phrase the block is on the engine\'s next step: ' + JSON.stringify({ was: want.why, run: b.run, eng: eng.why, fb: s.fb }));
if (shots) await page.screenshot({ path: shots + '/d-joint-' + W + '.png' });
console.log(errors.length ? 'ERRORS ' + errors.join(' | ') : 'no page errors');

await browser.close();
if (errors.length) fails++;
console.log(fails ? fails + ' FAILED' : 'all passed');
process.exit(fails ? 1 : 0);
