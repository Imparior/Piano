// Harmony drills (0.17.0) with a fake Web MIDI piano: Chords › Steps (tones, shape, by name, mixed, metronome),
// Chords › Changes (a pair on the beat), Build a chord, the old trainers in Free and All intervals.
// Run: node e2e/harmony.mjs  (static server on :8123, playwright). SHOTS=dir saves screenshots (Fold 832x655 + phone 412x915).
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };

const fakeMidi = () => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map(), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  window.__fake = {
    on: (m, v = 80) => input.onmidimessage && input.onmidimessage({ data: [0x90, m, v], timeStamp: performance.now() }),
    off: (m) => input.onmidimessage && input.onmidimessage({ data: [0x80, m, 0], timeStamp: performance.now() }),
    // play a chord at a performance.now() time, hold it, let go
    at: (t, ms, hold) => { setTimeout(() => ms.forEach((m) => window.__fake.on(m)), Math.max(0, t - performance.now())); setTimeout(() => ms.forEach((m) => window.__fake.off(m)), Math.max(0, t - performance.now()) + hold); },
  };
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 832, height: 655 }, deviceScaleFactor: 1, hasTouch: true });
await ctx.addInitScript(fakeMidi);
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(URL);
const sleep = (ms) => page.waitForTimeout(ms);
const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}.png` }); };
const go = async (s) => { await page.evaluate((s) => window.__piano.go(s), s); await sleep(150); };
const st = () => page.evaluate(() => { const R = window.__piano.state().round; return R && { key: R.task && R.task.key, rep: R.task && R.task.rep, step: R.task && R.m.step, si: R.task && R.m.stepIndex, done: R.done, n: R.results.length, fb: R.fb, fin: R.finished }; });
const tap = async (ms, hold = 80) => { for (const m of ms) await page.evaluate((m) => __fake.on(m), m); await sleep(hold); for (const m of ms) await page.evaluate((m) => __fake.off(m), m); await sleep(40); };
const waitFor = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(40); } return false; };
const screen = () => page.evaluate(() => window.__piano.state().screen);
const H = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__piano.data().harmony || {})));
// the right keys for the current task: exact keys as they are; any-octave chords in octave 4 (root lowest)
const answer = (s) => (s.step.exact ? s.step.ids : s.step.ids.map((pc) => 60 + ((pc - s.step.ids[0] + 12) % 12) + s.step.ids[0]));
async function answerRound() {
  for (let k = 0; k < 40; k++) {
    if ((await screen()) !== 'train') return;
    const s = await st();
    if (!s || s.fin) return;
    if (s.done) { await sleep(60); continue; }
    await tap(answer(s));
    await waitFor(async () => { const x = await st(); return !x || x.done || x.si !== s.si || x.rep !== s.rep || x.fin; }, 1500);
    await sleep(1100); // auto-next after 1 s
  }
}

await page.click('.top .chip');
await page.click('[data-act=midi-connect]');
await sleep(200);

// ---- Practice › Chords › Steps
await go('practice');
await page.click('[data-act=ptab][data-v=chords]');
await sleep(100);
ok(await page.$('[data-act=cfg][data-p="harmony.cmode"][data-v=steps][aria-pressed=true]'), 'Chords opens in Steps');
ok((await page.$$eval('.crow .cname', (a) => a.map((x) => x.textContent).join(' '))) === 'C F G Am G7 Dm Em', 'chord list: basics first, then G7 Dm Em');
ok((await page.$$eval('.crow.lock', (a) => a.length)) === 3, 'G7, Dm, Em locked');
ok((await page.textContent('#ccard .bigc')) === 'C' && (await page.$$eval('#ccard .lstep', (a) => a.length)) === 6, 'C card with six steps');
await shot('h01-steps-fold');

// step 1: tones one by one, then together
await page.click('[data-act=h-cstart][data-v="1"]');
await sleep(250);
ok((await screen()) === 'train' && /C · step 1 · Tones/.test(await page.textContent('#tk')), 'step 1 opens: ' + (await page.textContent('#tk')));
ok((await page.textContent('#ts')) === 'Play C3 · root', 'step 1 asks for the root: ' + (await page.textContent('#ts')));
ok((await page.$$eval('#tp span', (a) => a.map((x) => x.textContent).join(' '))) === 'C E G All three', 'tone chips');
await shot('h02-tones-fold');
await tap([53]);
ok(/You played F3 · the root is C3/.test(await page.textContent('#tf')), 'wrong tone named: ' + (await page.textContent('#tf')));
await tap([48]); await tap([52]); await tap([55]);
ok((await page.textContent('#ts')) === 'Now C E G together', 'then together');
await tap([48, 52, 55]);
await waitFor(async () => (await screen()) === 'hsum', 3000);
ok((await screen()) === 'hsum' && /Tones: done/.test(await page.textContent('.banner')), 'step 1 summary: ' + (await page.textContent('.banner')));
ok((await H()).ch.C.now === 2, 'C at step 2');
const l1 = await page.evaluate(() => window.__piano.data().log.slice(-1)[0]);
ok(l1.key === 'chord:major:C' && l1.dep.includes('teach') && l1.mode === 'harmony', 'teaching attempt logged as dep teach');

// step 2: four placements with fingers
await page.click('[data-act=h-cstart][data-v="2"]');
await sleep(250);
ok(/5 3 1/.test(await page.textContent('#ts')) && (await page.$$eval('#kbw .fc[visibility=visible]', (a) => a.length)) === 3, 'step 2 shows left-hand fingers 5 3 1');
await shot('h03-shape-fold');
await answerRound();
await waitFor(async () => (await screen()) === 'hsum', 6000);
ok((await H()).ch.C.now === 3, 'C at step 3 after four placements');

// step 3: by name between note tasks; not root position is named
await page.click('[data-act=h-cstart][data-v="3"]');
await sleep(250);
let s = await st();
ok(s.key.startsWith('note:'), 'step 3 starts with a note task');
await tap(answer(s));
await sleep(1200);
s = await st();
ok(s.key === 'chord:major:C' && (await page.textContent('#ts')) === 'any octave · keys hidden', 'then the chord by name, keys hidden');
await tap([64, 67, 72], 300);
await sleep(80);
ok(/You played E G C: that is C with E at the bottom. For now the root goes at the bottom: C E G/.test(await page.textContent('#tf')), 'not root position named: ' + (await page.textContent('#tf')));
await shot('h04-not-root-fold');
await sleep(200);
await tap([60, 64, 67]);
await sleep(1200);
await answerRound();
await waitFor(async () => (await screen()) === 'hsum', 6000);
ok(/Not yet: 3 of 3/.test(await page.textContent('.banner')) || /Not yet/.test(await page.textContent('.banner')), 'one miss: step 3 not passed: ' + (await page.textContent('.banner')));
ok((await H()).ch.C.now === 3, 'C stays at step 3');
await page.click('[data-act=h-again]');
await sleep(250);
await answerRound();
await waitFor(async () => (await screen()) === 'hsum', 6000);
ok(/Step 4 is open/.test(await page.textContent('.banner')), 'clean round: step 4 open');

// step 4: mixed, hint is not counted
await page.click('[data-act=h-cstart][data-v="4"]');
await sleep(250);
await page.click('#hintBtn');
ok(/root, skip one, skip one. This one won't count./.test(await page.textContent('#tf')), 'hint 1 = the rule: ' + (await page.textContent('#tf')));
await page.click('#hintBtn');
ok((await page.textContent('#hintBtn')) === 'Hint 2/2' && (await page.$$eval('#kbw .tgt', (a) => a.length)) === 3, 'hint 2 lights the keys');
await shot('h05-mixed-hint-fold');
await answerRound();
await waitFor(async () => (await screen()) === 'hsum', 8000);
ok(/C is Practiced. 5 of 6 first try/.test(await page.textContent('.banner')), 'step 4: 5 of 6 first try passes, the hinted one is not first try: ' + (await page.textContent('.banner')));
ok(/after a hint/.test(await page.textContent('.chips')), 'summary lists it as not counted');
await shot('h06-mixed-sum-fold');
const lg = await page.evaluate(() => window.__piano.data().log.slice(-6));
ok(lg.every((e) => Array.isArray(e.dep) && e.mode === 'harmony'), 'harmony attempts always carry dep');

// ---- Changes: a pair on the beat (C and G brought to step 3 directly)
await page.evaluate(() => { const h = window.__piano.data().harmony; h.ch.G = { now: 3, res: [] }; h.ch.F = { now: 3, res: [] }; });
await go('practice');
await page.click('[data-act=cfg][data-p="harmony.cmode"][data-v=changes]');
await sleep(100);
ok((await page.$$eval('.crow:not(.lock) .cname', (a) => a.map((x) => x.textContent).join(','))).includes('C ⇄ G'), 'pair C ⇄ G open');
const ci = await page.$$eval('.crow', (a) => a.findIndex((x) => x.textContent.startsWith('C ⇄ G')));
await page.click(`.crow[data-v="${ci}"]`);
await shot('h07-changes-fold');
await page.click('[data-act=h-beat]');
await sleep(300);
ok((await screen()) === 'beat' && /The click is running/.test(await page.textContent('#chg')), 'click runs, waiting for the first chord');
await shot('h08-beat-wait-fold');
// a wrong first chord, then C on a click, then every change on its beat (one late)
await tap([52, 55, 59]);
ok(/That is not C/.test(await page.textContent('#chg')), 'wrong first chord named');
const plan = await page.evaluate(() => {
  const D = window.__piano.state().beat, C = [48, 52, 55], G = [43, 47, 50], first = D.t0 + Math.ceil((performance.now() + 300 - D.t0) / D.beatMs) * D.beatMs;
  for (let i = 0; i < 9; i++) window.__fake.at(first + i * 2 * D.beatMs + (i === 5 ? 260 : 15), i % 2 ? G : C, D.beatMs * 1.5);
  return { bm: D.beatMs, first };
});
await sleep(plan.bm * 2 * 3.2);
await shot('h09-beat-run-fold');
await waitFor(async () => (await screen()) === 'bsum', plan.bm * 20);
ok((await screen()) === 'bsum', 'round ends with the summary');
ok(/7 of 8 on the beat/.test(await page.textContent('.banner')) && /40 → 45 bpm/.test(await page.textContent('.banner')), '7 of 8: next round faster: ' + (await page.textContent('.banner')));
ok((await page.$$eval('.tline', (a) => a.length)) === 2, 'by change, each direction apart');
await shot('h10-beat-sum-fold');
const hh = await H();
ok(hh.pairs['C-G'].bpm === 45 && hh.dirs['C>G'].length === 4 && hh.dirs['G>C'].length === 4, 'pair state: tempo and both directions');
const dl = await page.evaluate(() => window.__piano.data().log.filter((e) => e.kind === 'drill'));
ok(dl.map((e) => e.key).join() === 'change:C>G,change:G>C' && dl.every((e) => e.n === 4), 'log: one entry per direction');

// End early: nothing counted
await page.click('[data-act=h-bagain]');
await sleep(300);
ok((await page.textContent('.chip.acc')) === '45 bpm', 'another round at 45 bpm');
await page.click('[data-act=h-bend]');
await sleep(150);
ok((await screen()) === 'practice', 'End before the first chord goes back');

// ---- Build a chord
// the last chord of the Changes round is held 1.5 beats (2.25 s at 40 bpm) and can still be down here: keys held when a
// task starts are ghosts, so a root among them would not count and the wrong-key text would name other keys (the old flake)
await waitFor(() => page.evaluate(() => window.__piano.held.size === 0), 5000);
await go('practice');
await page.click('[data-act=ptab][data-v=build]');
await sleep(100);
ok((await page.$$eval('.lstep', (a) => a.length)) === 5 && (await page.$$eval('.lstep.lock', (a) => a.length)) === 4, 'five steps, four locked');
await shot('h11-build-fold');
await page.click('[data-act=h-bdstart]');
await sleep(250);
s = await st();
ok(s.key === 'build:third' && /^from [A-G]\d$/.test(await page.textContent('#ts')), 'third up from a note: ' + (await page.textContent('#ts')));
ok(/^Play two keys together: [A-G]\d and the third up from it$/.test(await page.textContent('#tf')), 'one line says what to play: ' + (await page.textContent('#tf')));
const [r0] = s.step.ids;
await tap([r0, r0 + 5]);
await sleep(250);
ok(/: that is a fourth. A third skips one white key/.test(await page.textContent('#tf')), 'a fourth named: ' + (await page.textContent('#tf')));
await shot('h12-build-wrong-fold');
await sleep(2700);
await answerRound();
await waitFor(async () => (await screen()) === 'hsum', 8000);
ok(/Step 2 is open: Fifth/.test(await page.textContent('.banner')), '11 of 12: step 2 open: ' + (await page.textContent('.banner')));
ok((await H()).build.now === 2, 'build at step 2');
ok((await page.evaluate(() => window.__piano.data().items['build:third'].n)) >= 12, 'stats on build:third');

// ---- the old trainers: Free and All intervals
await go('practice');
await page.click('[data-act=cfg][data-p="harmony.bmode"][data-v=int]');
await page.click('[data-act=start][data-kind=interval]');
await sleep(250);
ok((await st()).key.startsWith('int:'), 'All intervals = the old Intervals drill');
await page.click('.top .btn.sq');
await go('practice');
await page.click('[data-act=ptab][data-v=chords]');
await page.click('[data-act=cfg][data-p="harmony.cmode"][data-v=free]');
await page.click('[data-act=start][data-kind=chord]');
await sleep(250);
ok((await st()).key.startsWith('chord:') && (await page.textContent('#ts')) === 'any octave, any order', 'Free = the old chord trainer');
await page.click('.top .btn.sq');

// ---- step 5 on the beat (C at step 5)
await page.evaluate(() => { window.__piano.data().harmony.ch.C.now = 5; });
await go('practice');
await page.click('[data-act=cfg][data-p="harmony.cmode"][data-v=steps]');
await page.click('[data-act=h-csel][data-v="0"]');
await page.click('[data-act=h-cstart][data-v="5"]');
await sleep(300);
ok((await screen()) === 'beat' && /C · step 5/.test(await page.textContent('#chg')), 'step 5 opens on the beat');
const p5 = await page.evaluate(() => {
  const D = window.__piano.state().beat, first = D.t0 + Math.ceil((performance.now() + 300 - D.t0) / D.beatMs) * D.beatMs;
  for (let i = 0; i < 9; i++) window.__fake.at(first + i * 2 * D.beatMs + 10, [48, 52, 55], D.beatMs);
  return D.beatMs;
});
await sleep(p5 * 2 * 2.5);
await page.click('#bhint');
await shot('h13-step5-hint-fold');
await waitFor(async () => (await screen()) === 'bsum', p5 * 20);
ok(/with a hint/.test(await page.textContent('.banner')), 'a hinted round is not counted: ' + (await page.textContent('.banner')));
ok(!(await H()).ch.C.bpm, 'tempo unchanged');

// phone width: the setup screens fit
await page.setViewportSize({ width: 412, height: 915 });
await go('practice');
await page.click('[data-act=ptab][data-v=chords]');
await shot('h14-steps-phone');
const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
ok(!over, 'no sideways scroll at 412 px');

ok(!errors.length, 'no page errors: ' + errors.join(' | '));
await browser.close();
console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
process.exit(fails ? 1 : 0);
