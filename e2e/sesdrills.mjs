// Today sessions run every drill (0.22.0): Harmony chord steps and Changes, Rhythm patterns, Shifts and Read notes on
// the piano inside session blocks (the session strip stays, the block clock runs, results go to the block and the
// summary with their own unit); Practice › Warm-ups grouped by skill. Fake Web MIDI piano, synthetic data only.
// Run: python3 -m http.server 8123 & node e2e/sesdrills.mjs   (SHOTS=dir saves screenshots; W, H, DSF set the size)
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
    at: (t, ms, hold) => { setTimeout(() => ms.forEach((m) => window.__fake.on(m)), Math.max(0, t - performance.now())); setTimeout(() => ms.forEach((m) => window.__fake.off(m)), Math.max(0, t - performance.now()) + hold); },
  };
};
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true });
await ctx.addInitScript(fakeMidi);
// Shifts step 1 at 120 bpm so a round takes 16 s; C at chord step 3
await ctx.addInitScript(() => {
  if (!localStorage.getItem('piano.data.v1')) localStorage.setItem('piano.data.v1', JSON.stringify({ v: 2, items: {}, rounds: [], log: [], sessions: [], lessons: [], shift: { open: 1, steps: { 0: { bpm: 120, n: 2, hist: [] } } }, harmony: { ch: { C: { now: 3, res: [] }, G: { now: 3, res: [] } } } }));
});
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const sleep = (ms) => page.waitForTimeout(ms);
const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${W}.png` }); };
const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const screen = () => page.evaluate(() => window.__piano.state().screen);
const waitFor = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(40); } return false; };
const ses = () => page.evaluate(() => { const s = window.__piano.state().ses, b = s.blocks[s.block]; return { on: s.on, block: s.block, wait: s.wait, n: b.n, ok: b.ok, u: b.u, ms: b.ms, ri: b.ri, type: b.run && b.run.type, h: b.run && b.run.h, sheet: window.__piano.state().sheet }; });
const strip = async () => !!(await page.$('#lhead')) && /\d:\d\d|min left/.test(await page.textContent('#lhead'));
const tapKeys = async (ms, hold = 80) => { for (const m of ms) await page.evaluate((m) => __fake.on(m), m); await sleep(hold); for (const m of ms) await page.evaluate((m) => __fake.off(m), m); await sleep(40); };
const T = () => page.evaluate(() => { const R = window.__piano.state().round; return R && { key: R.task && R.task.key, rep: R.task && R.task.rep, step: R.task && R.m.step, si: R.task && R.m.stepIndex, done: R.done, fin: R.finished, h: R.h }; });
const answer = (s) => (s.step.exact ? s.step.ids : s.step.ids.map((pc) => 60 + ((pc - s.step.ids[0] + 12) % 12) + s.step.ids[0]));
async function answerRound(max = 40) {
  const start = await T();
  for (let k = 0; k < max; k++) {
    const s = await T();
    if ((await screen()) !== 'train' || !s || s.fin || s.h !== start.h && JSON.stringify(s.h) !== JSON.stringify(start.h)) return;
    if (s.done) { await sleep(60); continue; }
    await tapKeys(answer(s));
    await waitFor(async () => { const x = await T(); return !x || x.done || x.si !== s.si || x.rep !== s.rep || x.fin; }, 1500);
    await sleep(1100);
  }
}

await page.goto(URL);
await sleep(400);
await page.click('[data-go=connect]:visible');
await page.click('[data-act=midi-connect]');
await sleep(200);

// A session of five technique blocks, one per new drill kind (the generator's parts, as it makes them)
const parts = [
  { part: 'tech', min: 4, track: 'ha', skill: 'ha.name.major:C', title: 'C by name, no help', drill: { kind: 'steps', chord: 'C', stage: 'name' }, src: 'open', why: 'Started yesterday, not steady yet' },
  { part: 'tech', min: 4, track: 'ha', skill: 'ha.change.C-G', title: 'Chord change C ↔ G', drill: { kind: 'changes', seq: ['C', 'G'] }, src: 'new', why: 'Next skill: what it builds on is ready' },
  { part: 'tech', min: 4, track: 'rh', skill: 'rh.quarters', title: 'Quarter and half notes', drill: { kind: 'patterns', tags: ['quarters'] }, src: 'balance', why: 'Rhythm had the least time this week' },
  { part: 'tech', min: 4, track: 'kb', skill: 'kb.shifts', title: 'Shifts: positions C, F and G without looking', drill: { kind: 'shifts', id: 'pos' }, src: 'open', why: 'Started today' },
  { part: 'tech', min: 4, track: 'rd', skill: 'rd.phrases', title: 'Playing 2 to 4 note phrases from the staff', drill: { kind: 'readplay' }, src: 'new', why: 'Next skill: what it builds on is ready' },
];
await page.evaluate((parts) => {
  const P = window.__piano, S = P.state(), E = P.E, data = P.data(), songs = P.allSongs();
  P.sesStart();
  const rows = E.planRows({ parts }, { songs, data });
  S.ses.gen = { ...S.ses.gen, parts };
  S.ses.blocks = parts.map((p, i) => ({ ...rows[i], p, runs: E.partRuns(p, { data, songs }), ri: -1, run: null, ms: 0, n: 0, ok: 0, res: [], adj: '', bonus: 0, closed: '', steps: [] }));
  S.ses.replanned = true;
  P.sesGo(0);
}, parts);
await sleep(300);

// ---- 1. Harmony: C by name = chord step 3, then step 4 in the same block
let s = await ses();
ok((await screen()) === 'train' && s.h && s.h.kind === 'chord' && s.h.id === 'C' && s.h.step === 3, 'block 1 runs Harmony chord C step 3 ' + JSON.stringify(s.h));
ok(await strip(), 'lesson header on the Harmony round');
ok(/C · step 3 · By name|^Mixed in · build a chord from its root$/.test(await page.textContent('#tk')), 'the Harmony task header (a note task in the chord round says Mixed in): ' + (await page.textContent('#tk')));
await shot('s01-harmony-step3');
await answerRound();
await waitFor(async () => { const x = await ses(); return x.h && x.h.step === 4; }, 4000);
s = await ses();
ok((await screen()) === 'train' && s.h && s.h.step === 4, 'step 3 passed: the block goes on with step 4 (mixed) ' + JSON.stringify(s));
ok(s.n === 4 && s.ok === 4, 'block counts the 4 first tries of step 3: ' + s.ok + ' of ' + s.n);
ok((await page.evaluate(() => window.__piano.data().harmony.ch.C.now)) === 4, 'Harmony state: C now at step 4');
ok(await fits(), 'Harmony round with the strip fits the width');

// ---- 2. Changes C ⇄ G on the beat
await page.evaluate(() => window.__piano.sesBlockDone(true));
await sleep(200);
ok((await ses()).sheet === 'lesnext', 'Next block: the sheet between blocks');
await page.evaluate(() => window.__piano.sesGo(1));
await sleep(400);
s = await ses();
ok((await screen()) === 'beat' && s.type === 'beat', 'block 2 runs Changes on the beat');
ok(await strip(), 'lesson header on Changes');
await shot('s02-changes');
const plan = await page.evaluate(() => {
  const D = window.__piano.state().beat, C = [48, 52, 55], G = [43, 47, 50], first = D.t0 + Math.ceil((performance.now() + 300 - D.t0) / D.beatMs) * D.beatMs;
  for (let i = 0; i < 9; i++) window.__fake.at(first + i * 2 * D.beatMs + 15, i % 2 ? G : C, D.beatMs * 1.2);
  return { bm: D.beatMs };
});
await waitFor(async () => (await ses()).n > 0, plan.bm * 22);
s = await ses();
ok(s.n === 8 && s.ok >= 7 && s.u === 'beat', 'block: ' + s.ok + ' of ' + s.n + ' changes on the beat');
ok((await screen()) === 'beat' && s.ri === 1, 'time left: another Changes round starts in the block');
const dl = await page.evaluate(() => window.__piano.data().log.filter((e) => e.kind === 'drill').map((e) => e.key));
ok(dl.includes('change:C>G') && dl.includes('change:G>C'), 'log has change:C>G and change:G>C');
await waitFor(() => page.evaluate(() => window.__piano.held.size === 0), 4000);

// ---- 3. Rhythm patterns: quarters, click steady
await page.evaluate(() => window.__piano.sesBlockDone(true));
await sleep(200);
await page.evaluate(() => window.__piano.sesGo(2));
await sleep(400);
s = await ses();
const rr = await page.evaluate(() => { const D = window.__piano.state().rr; return { id: D.p.id, drop: D.drop, c: D.clickT0, beat: D.beat }; });
ok((await screen()) === 'rhy' && rr.id === 'quarters' && rr.drop === false, 'block 3 runs Rhythm patterns: quarters, click steady ' + JSON.stringify(rr));
ok(await strip(), 'lesson header on Rhythm');
const base = rr.c + 4 * rr.beat + 30;
for (let k = 0; k < 24; k++) {
  await page.evaluate(async ([at]) => { while (performance.now() < at) await new Promise((r) => setTimeout(r, 2)); window.__piano.rhyKey(-1, true, performance.now()); }, [base + k * rr.beat]);
  if (k === 6) await shot('s03-rhythm');
  await page.evaluate(async ([at]) => { while (performance.now() < at) await new Promise((r) => setTimeout(r, 2)); window.__piano.rhyKey(-1, false, performance.now()); }, [base + k * rr.beat + rr.beat * 0.8]);
}
await waitFor(async () => (await ses()).n > 0, 4000);
s = await ses();
ok(s.n === 1 && s.ok === 1 && s.u === 'pass', 'block: 1 of 1 run passed ' + JSON.stringify(s));
ok((await screen()) === 'rhy' && (await page.evaluate(() => window.__piano.state().rr.p.id)) === 'halves', 'quarters passed: the next run is the next pattern with the tag (halves)');
ok((await page.evaluate(() => window.__piano.data().log.filter((e) => e.key === 'pat:quarters').length)) === 1, 'run logged as pat:quarters');

// ---- 4. Shifts
await page.evaluate(() => window.__piano.sesBlockDone(true));
await sleep(200);
ok((await page.evaluate(() => window.__piano.state().rr.done)) === true, 'the rhythm run under way stopped at Next block');
await page.evaluate(() => window.__piano.sesGo(3));
await sleep(400);
ok((await screen()) === 'shift' && (await ses()).type === 'shift', 'block 4 runs Shifts');
ok(await strip(), 'lesson header on Shifts');
const SH = () => page.evaluate(() => { const D = window.__piano.state().sh; return D && { st: D.st, keys: D.cur && D.cur.keys, finished: D.finished, started: D.started }; });
await sleep(300);
await shot('s04-shifts');
for (let n = 0; n < 20; n++) {
  let f;
  const t0 = Date.now();
  while (Date.now() - t0 < 5000) { f = await SH(); if (!f || f.finished || f.st === 'wait') break; await sleep(20); }
  if (!f || f.finished || (await screen()) !== 'shift' || (await ses()).n > 0) break;
  await page.evaluate(([k]) => { const P = window.__piano, t = performance.now(); for (const m of k) P.note(m, true, 'midi', 70, t); }, [f.keys]);
  await sleep(120);
  await page.evaluate(([k]) => { const P = window.__piano, t = performance.now(); for (const m of k) P.note(m, false, 'midi', 0, t); }, [f.keys]);
}
await waitFor(async () => (await ses()).n > 0, 4000);
s = await ses();
ok(s.n === 16 && s.ok === 16 && s.u === 'moves', 'block: 16 of 16 moves clean ' + JSON.stringify(s));
// the round passed the skill's control series: the block may close early (0.22.4; it used to repeat until the clock ended)
ok(s.sheet === 'early' && /Series passed · Practiced/i.test(await page.textContent('#sheet')) && /16 of 16 moves clean/.test(await page.textContent('#sheet')), 'series passed: the early-close sheet says so: ' + (await page.textContent('#sheet')).replace(/\s+/g, ' ').slice(0, 120));
ok((await page.evaluate(() => window.__piano.data().log.filter((e) => e.key === 'shift:pos').length)) === 1, 'round logged as shift:pos');

// ---- 5. Read notes on the piano: 2-note phrases
await page.evaluate(() => window.__piano.sesBlockDone(true));
await sleep(200);
await page.evaluate(() => window.__piano.sesGo(4));
await sleep(400);
const RP = () => page.evaluate(() => { const R = window.__piano.state().rp2; return R && { step: R.step, notes: R.ph && R.ph.notes.map((n) => n.m), k: R.k, st: R.st, finished: R.finished }; });
let r = await RP();
ok((await screen()) === 'readp' && r.step === 1 && r.notes.length === 2, 'block 5 runs Read on the piano, step 2 notes ' + JSON.stringify(r));
ok(await strip(), 'lesson header on Read on the piano');
await shot('s05-readp');
const tap1 = (m) => page.evaluate((m) => { const P = window.__piano; P.note(m, true, 'midi', 70, performance.now()); P.note(m, false, 'midi', 0, performance.now() + 30); }, m);
let early = '';
for (let n = 0; n < 16; n++) {
  r = await RP();
  if (!r || r.finished || (await screen()) !== 'readp' || (await ses()).n > 0) break;
  // phrases are judged like tasks now: after the first right and fast ones the block may close early; "Stay" goes on
  if ((await ses()).sheet === 'early') { early = (await page.textContent('#sheet')).replace(/\s+/g, ' '); await page.click('[data-act=ses-keep]'); await sleep(300); continue; }
  if (r.st === 'done') { await sleep(1300); continue; }
  for (const m of r.notes.slice(r.k)) { await tap1(m); await sleep(40); }
  await sleep(1300);
}
await waitFor(async () => (await ses()).n > 0, 4000);
s = await ses();
ok(s.n === 10 && s.ok === 10, 'block: 10 of 10 phrases first try ' + JSON.stringify(s));
ok(/block closes early|Series passed/i.test(early) && /first try/.test(early), 'phrases right and fast: the early-close sheet came once, Stay went on with the next phrase: ' + early.slice(0, 110));
ok((await page.evaluate(() => window.__piano.data().log.filter((e) => e.mode === 'readplay' && /^phrase:/.test(e.key)).length)) >= 10, 'phrases logged');

// ---- summary: every block with its own unit
await page.evaluate(() => window.__piano.sesEnd(true));
await sleep(400);
ok((await screen()) === 'sesdone', 'session ends on its summary');
const txt = await page.textContent('.scroll');
ok(/4 of 4 first try/.test(txt), 'summary: Harmony first tries');
ok(/(7|8) of 8 changes on the beat/.test(txt), 'summary: changes on the beat');
ok(/1 of 1 try passed/.test(txt), 'summary: rhythm run passed');
ok(/16 of 16 moves clean/.test(txt), 'summary: shifts moves');
ok(/10 of 10 first try/.test(txt), 'summary: phrases');
ok(await fits(), 'summary fits the width');
await shot('s06-summary');
const rec = await page.evaluate(() => window.__piano.data().lessons.slice(-1)[0]);
ok(rec.course === 2 && rec.blocks.map((b) => b.u || '').join() === ',beat,pass,moves,', 'record keeps the units ' + rec.blocks.map((b) => b.u).join());

// ---- Practice › Warm-ups by skill
await page.evaluate(() => window.__piano.go('warmups'));
await sleep(300);
const caps = await page.$$eval('.scroll .blk .cap', (a) => a.map((x) => x.textContent));
ok(caps.slice(0, 4).join('|') === 'For your current skills|Scales|Left-hand patterns|Only in Drills', 'Warm-ups grouped (Scales since 0.24.1): ' + caps.join('|'));
ok((await page.$$eval('.wurow', (a) => a.length)) === 15 && (await page.$$eval('.wurow [data-act=preview]', (a) => a.length)) === 15 && (await page.$$eval('.wurow [data-act=song-open]', (a) => a.length)) === 15, 'every warm-up keeps Listen and Play (15 with the scales G, Am, F of 0.24.0)');
ok(/Waltz Step 4.*Offered with Waltz pattern/s.test(await page.textContent('.scroll')), 'Waltz row: step and the skill that offers it');
ok(await fits(), 'Warm-ups fit the width');
await shot('s07-warmups');
await page.evaluate(() => window.scrollTo(0, 0));

ok(!errors.length, 'no page errors ' + errors.join(' | '));
await browser.close();
console.log(fails ? fails + ' FAILED' : 'ALL PASS');
process.exit(fails ? 1 : 0);
