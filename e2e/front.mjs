// 0.30.0, Viktor 2026-12-12: "когда щедрика учу в уроках то оно начинало именно с невыученной части и предлагало повторить
// пройденное, совместить группы тактов если это ещё не сделано". His state (screenshots of 2026-12-12): Shchedryk bars
// 1–12 learned with the notes in one range, 13–16 apart, 17–20 started, nothing from memory. Lesson: Shchedryk must open
// on bars 17–20 (Listen 15–20), review bars 1–2, join 11–14, new bars right / left / together, join 15–20, then the
// rhythm of bars 1–4 on one key (a Rhythm patterns run inside the lesson), and end.
// Fake Web MIDI piano. Run: python3 -m http.server 8123 & node e2e/front.mjs   (SHOTS=dir screenshots, W/H viewport)
import { createRequire } from 'module';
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
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(URL);
await page.waitForTimeout(400);
await page.evaluate(() => window.__piano.go('home'));
await page.click('.top .chip');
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
ok(/Next lesson: go on, bars 1-4, the next steps/.test(card), 'Today\'s piece card names what Start Learning opens (F7): ' + card.slice(0, 140));
await shot('f01-today');
await page.evaluate(() => window.__piano.sesStart('piece')); // 0.54.0: no Lesson button (Start Learning); the ladder lesson is started by hand here
await sleep(600);
const lad = () => page.evaluate(() => { const S = window.__piano.state().ses, b = S.blocks[S.block]; return b && b.lad ? { kind: b.lad.L.kind, goal: b.lad.L.goal, i: b.lad.st.i, end: b.lad.st.end, step: b.lad.L.steps[b.lad.st.i] && b.lad.L.steps[b.lad.st.i].id, hi: b.lad.st.hi, run: b.run && { type: b.run.type, mode: b.run.mode, from: b.run.from, to: b.run.to, hands: b.run.hands, listen: !!b.run.listen, pat: b.run.pat } , part: b.p.part } : { part: b && b.p.part }; });
// a 2-minute prep block may come first (a skill of bars 17–20 not met yet)
for (let k = 0; k < 3 && (await lad()).part === 'tech'; k++) { await page.click('.ses2 [data-act=ses-next]'); await sleep(400); if (await page.$('#sheet [data-act=ses-cont]')) await page.click('#sheet [data-act=ses-cont]'); await sleep(900); }
let L = await lad();
ok(L.kind === 'front' && L.goal === 'Today: bars 17–20 with notes, joined to 15–16', 'the lesson starts at the unlearned part: ' + L.goal);
ok(L.run && L.run.listen && L.run.from === 14 && L.run.to === 20, 'first: Listen to bars 15–20 (two known bars lead in): ' + JSON.stringify(L.run));
const ladc = () => page.$eval('#ladc', (e) => e.innerText.replace(/\s+/g, ' ')).catch(() => '');
ok(/Review/.test(await ladc()) && /Join/.test(await ladc()) && /New bars/.test(await ladc()) && /Rhythm on one key/.test(await ladc()), 'the ladder card lists review, join, new bars, rhythm: ' + (await ladc()).slice(0, 220));
await shot('f02-listen');
await page.click('[data-act=lad][data-v=skip]');
await sleep(1800);

// ---- 0.40.3 (Viktor 2026-12-13 "Оно само должно перекл или я?"): the screen goes to other bars (a Loop, the map) while
// a step is on: the card says so with Back to step n, and after one run of those bars the lesson goes back by itself
{
  const st0 = await lad();
  await page.evaluate(() => window.__piano.setRange(18, 20));
  await sleep(300);
  ok(/On screen: bars 19–20 with notes, not this step/.test(await ladc()) && !!(await page.$('#ladc [data-act=lad][data-v=back]')), 'off the step: the card says so and offers Back: ' + (await ladc()).slice(-160));
  await page.click('#ladc [data-act=lad][data-v=back]');
  await sleep(400);
  let s = await sp();
  ok(s.from === st0.run.from && s.to === st0.run.to && !/On screen/.test(await ladc()), 'Back to step: the step\'s bars again: ' + JSON.stringify(s));
  await page.evaluate(() => window.__piano.setRange(18, 20));
  await sleep(300);
  await playRun();
  await sleep(400);
  ok(/back to step 2/.test(await page.$eval('#sfb', (e) => e.textContent).catch(() => '')), 'after a run of other bars the line says the lesson goes back');
  ok(await waitFor(async () => { const x = await sp(); return x.from === st0.run.from && x.to === st0.run.to; }, 5000), 'the lesson went back to its step by itself');
  const st1 = await lad();
  ok(st1.i === st0.i, 'the run of other bars did not move the lesson');
}

// ---- walk the lesson: every song run played clean; the rhythm part on one key played on the clicks
const seen = [];
const playPattern = async () => {
  // every onset of the run at its time on the click grid (bar 1 on the second click), key held 60 % of its length
  await page.evaluate(() => {
    const A = window.__piano, D = A.state().rr, ns = A.E.runNotes(D.p);
    const t0 = D.clickT0 + D.beat, lat = D.lat || 0;
    for (const n of ns) {
      const on = t0 + n.t * D.beat + lat, off = on + n.d * D.beat * 0.8;
      setTimeout(() => __fake.on(60), Math.max(0, on - performance.now()));
      setTimeout(() => __fake.off(60), Math.max(0, off - performance.now()));
    }
  });
};
for (let k = 0; k < 40; k++) {
  L = await lad();
  if (!L.run || L.end || L.part !== 'piece') break;
  const tag = L.step + ':' + L.run.mode + ':' + (L.run.from + 1) + '-' + L.run.to + L.run.hands;
  seen.push(tag);
  if (L.run.type === 'pattern') {
    ok(await waitFor(async () => (await page.evaluate(() => window.__piano.state().screen)) === 'rhy', 4000), 'the rhythm part opens Rhythm patterns: ' + L.run.pat);
    await sleep(300);
    await shot('f05-rhythm-key');
    await playPattern();
    const t = await page.evaluate(() => { const D = window.__piano.state().rr; return 60000 / D.bpm * (window.__piano.E.PAT.RUN_BARS * D.p.sig + 3); });
    await sleep(t);
    await waitFor(async () => { const x = await lad(); return x.end || x.part !== 'piece' || (x.run && x.run.type !== 'pattern'); }, 8000);
    break;
  }
  await waitFor(async () => { const s = await sp(); return s && s.screen === 'song' && s.from === L.run.from && s.to === L.run.to; }, 4000);
  if (L.step === 'new' && L.hi === 0 && !seen.some((x) => x.startsWith('new:') && x !== tag)) await shot('f03-new-right');
  if (L.step === 'join') await shot('f04-join');
  await playRun();
  await sleep(1900);
}
console.log('steps: ' + seen.join(' '));
ok(seen[0] === 'remind:notes:1-2B' && seen[1] === 'remind:recall:1-2B', 'review: bars 1–2 once with the notes, then from memory');
ok(seen.includes('join:notes:11-14B'), 'join: bars 11–14 with the notes (1–12 and 13–16 were learned apart)');
const nw = seen.filter((x) => x.startsWith('new:'));
ok(nw.join(' ') === 'new:notes:17-20R new:notes:17-20R new:notes:17-20L new:notes:17-20L new:notes:17-20B new:notes:17-20B', 'new bars 17–20: right hand, left hand, together, two clean each: ' + nw.join(' '));
ok(seen.includes('through:notes:15-20B'), 'the new bars joined to 15–16 in one run');
ok(seen.some((x) => x.startsWith('rhythm:key:1-4R')), 'the rhythm of bars 1–4 on one key, inside the lesson');
const pat = await page.evaluate(() => { const d = window.__piano.data(); return Object.entries(d.pat || {}).map(([k, v]) => k + ':' + v.best); });
ok(pat.some((x) => /^shchedryk:/.test(x) && !/:0$/.test(x)), 'the rhythm run on the clicks passed and counts in Rhythm patterns: ' + pat.join(', '));
L = await lad();
ok(L.end || L.part !== 'piece', 'the lesson ended after its last step: ' + JSON.stringify(L).slice(0, 160));
await sleep(600);
await shot('f06-after');
const after = await page.evaluate(() => { const A = window.__piano; return A.E.frontBar(A.allSongs().find((s) => s.id === 'shchedryk'), A.planProg()); });
ok(after === 20, 'bars 17–20 are learned now; the next lesson starts at bar 21: ' + (after + 1));
// free practice in Songs is never held back by the lesson: any bars, any mode
await page.evaluate(() => { const A = window.__piano; if (A.state().ses.on) A.sesEnd(false); });
await sleep(400);
await page.evaluate(() => { const A = window.__piano; A.go('home'); A.openSong('shchedryk', 0, 'B', { mode: 'recall', from: 40, to: 48 }); });
await sleep(400);
const fp = await sp();
ok(fp && fp.screen === 'song' && fp.from === 40 && fp.to === 48 && fp.mode === 'recall', 'Songs: bars 41–48 from memory open freely: ' + JSON.stringify(fp));
ok(!errors.length, 'no page errors: ' + errors.join(' | '));
await browser.close();
console.log(fails ? fails + ' FAILED' : 'ALL PASS');
process.exit(fails ? 1 : 0);
