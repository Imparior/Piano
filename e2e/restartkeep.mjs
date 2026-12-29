// 0.41.1, Viktor 2026-12-14: a mistake, then Restart, must not count as a lesson result: the ladder keeps its step, bars and
// mode (a Restart used to count as a miss: after three the lesson switched to other bars by itself, and the warm-up
// run with the notes counted as done).
// 0.30.0, Viktor 2026-12-12: "когда щедрика учу в уроках то оно начинало именно с невыученной части и предлагало повторить
// пройденное, совместить группы тактов если это ещё не сделано". His state (screenshots of 2026-12-12): Shchedryk bars
// 1–12 learned with the notes in one range, 13–16 apart, 17–20 started, nothing from memory. Lesson: Shchedryk must open
// on bars 17–20 (Listen 15–20), review bars 1–2, join 11–14, new bars right / left / together, join 15–20, then the
// rhythm of bars 1–4 on one key (a Rhythm patterns run inside the lesson), and end.
// Fake Web MIDI piano. Run: python3 -m http.server 8123 & node e2e/front.mjs   (SHOTS=dir screenshots, W/H viewport)
import { createRequire } from 'module';
import { framed, planText } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const W = +(process.env.W || 840), H = +(process.env.H || 900);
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
const shot = async (n) => { if (shots) await page.screenshot({ path: shots + '/' + n + '-' + W + '.png' }); };
const sp = () => page.evaluate(() => { const S = window.__piano.state(), P = S.sp; return P && { screen: S.screen, idx: P.idx, ids: P.steps[P.idx] && P.steps[P.idx].ids, from: P.from, to: P.to, hands: P.hands, done: P.m && P.m.done, mode: (P.o || window.__piano.cfg().song).mode }; });
const press = async (ids) => { await page.evaluate((a) => a.forEach((m) => __fake.on(m)), ids); await sleep(30); await page.evaluate((a) => a.forEach((m) => __fake.off(m)), ids); await sleep(15); };
const playRun = async () => { for (let k = 0; k < 400; k++) { const s = await sp(); if (!s || s.screen !== 'song' || !s.ids || s.done) break; await press(s.ids); } };
const waitFor = async (f, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await sleep(100); } return false; };

// ---- seed his state through the app: Learn runs, both hands
const learn = async (from, to, n) => {
  for (let k = 0; k < n; k++) {
    await page.evaluate(([f, t]) => window.__piano.openSong('shchedryk', 0, 'B', { mode: 'notes', from: f, to: t }), [from, to]);
    await sleep(250);
    await playRun();
    await sleep(900);
  }
};
await learn(0, 12, 3);
await learn(12, 16, 2);
const front = await page.evaluate(() => { const A = window.__piano; return A.E.frontBar(A.allSongs().find((s) => s.id === 'shchedryk'), A.planProg()); });
ok(front === 16, 'seeded: bars 1–16 learned with the notes, the first bar not learned is 17: ' + (front + 1));

// ---- Lesson: Shchedryk
await page.evaluate(() => window.__piano.go('home'));
await sleep(400);
const card = await page.$eval('#pieceCard', (e) => e.innerText.replace(/\s+/g, ' ')).catch(() => '');
const inIt = await page.$eval('#planRows', (e) => e.innerText.replace(/\s+/g, ' ')).catch(() => '');
ok(/Shchedryk/.test(card) && /bars 17–20/.test(inIt), 'Today names the unlearned bars: ' + inIt.slice(-90));
await shot('f01-today');
await page.evaluate(() => window.__piano.sesStart('piece')); // 0.54.0: no Lesson button (Start Learning)
await sleep(600);
const lad = () => page.evaluate(() => { const S = window.__piano.state().ses, b = S.blocks[S.block]; return b && b.lad ? { kind: b.lad.L.kind, goal: b.lad.L.goal, i: b.lad.st.i, end: b.lad.st.end, step: b.lad.L.steps[b.lad.st.i] && b.lad.L.steps[b.lad.st.i].id, hi: b.lad.st.hi, run: b.run && { type: b.run.type, mode: b.run.mode, from: b.run.from, to: b.run.to, hands: b.run.hands, listen: !!b.run.listen, pat: b.run.pat } , part: b.p.part } : { part: b && b.p.part }; });
// a 2-minute prep block may come first (a skill of bars 17–20 not met yet)
for (let k = 0; k < 3 && (await lad()).part === 'tech'; k++) { await page.click('#sesNext'); await sleep(400); if (await page.$('#sheet [data-act=ses-cont]')) await page.click('#sheet [data-act=ses-cont]'); await sleep(900); }
let L = await lad();
ok(L.kind === 'front' && L.goal === 'Today: bars 17–20 with notes, joined to 15–16', 'the lesson starts at the unlearned part: ' + L.goal);
ok(L.run && L.run.listen && L.run.from === 14 && L.run.to === 20, 'first: Listen to bars 15–20 (two known bars lead in): ' + JSON.stringify(L.run));
const ladc = () => planText(page); // the steps of the lesson: the plan behind its title (0.104.0)
const line = () => page.$eval('.fline', (e) => e.innerText.replace(/\s+/g, ' ')).catch(() => ''); // under the notes
ok(/Review/.test(await ladc()) && /Join/.test(await ladc()) && /New bars/.test(await ladc()) && /Right hand in rhythm/.test(await ladc()), 'the ladder card lists review, join, new bars, rhythm: ' + (await ladc()).slice(0, 220));
await shot('f02-listen');
await page.click('[data-act=lad][data-v=skip]');
await sleep(1800);


const R = () => page.evaluate(() => { const P = window.__piano.state().sp, S = window.__piano.state().ses, b = S.blocks[S.block]; return { from: P.from, to: P.to, idx: P.idx, run: b && b.run && [b.run.from, b.run.to, b.run.mode, b.run.sub || ''].join(), i: b && b.lad && b.lad.st.i, sub: b && b.lad && (b.lad.st.sub || ''), warm: !!(b && b.lad && b.lad.st.warm), nmiss: b && b.lad && b.lad.st.nmiss }; });
const before = await R();
for (let k = 0; k < 4; k++) {
  const ids = await page.evaluate(() => window.__piano.state().sp.steps.map((s) => s.ids));
  await press(ids[0]); await press(ids[1]); await press([21]); await sleep(250);
  await page.click('#runBtn'); await sleep(450);
}
await sleep(2500);
const after = await R();
ok(after.from === before.from && after.to === before.to, 'Restart keeps the bars: ' + JSON.stringify(after));
ok(after.run === before.run && after.sub === '' && !after.warm && after.nmiss === 0 && after.i === before.i, 'four restarts after a mistake change nothing in the ladder: ' + JSON.stringify(after));
await browser.close(); process.exit(fails ? 1 : 0);
