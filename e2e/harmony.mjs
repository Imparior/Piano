// Harmony drills (0.17.0) with a fake Web MIDI piano: Chords › Steps (tones, shape, by name, mixed, metronome),
// Chords › Changes (a pair on the beat), Build a chord, the old trainers in Free and All intervals.
// Run: node e2e/harmony.mjs  (static server on :8123, playwright). SHOTS=dir saves screenshots (Fold 832x655 + phone 412x915).
import { createRequire } from 'module';
import { framed } from './ui.mjs';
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
const page = framed(await ctx.newPage());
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
// the white key `n` white keys above a white key (3 = a fourth by counting letters, whatever the root)
const whiteUp = (m, n) => { let k = m; while (n > 0) { k++; if ([0, 2, 4, 5, 7, 9, 11].includes(k % 12)) n--; } return k; };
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

await page.click('[data-go=connect]:visible');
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
// the natural way: keep each tone down and add the next. The chord is then down, but as held keys it does not count:
// the line says to lift (it said only "Now C E G together" and nothing happened)
for (const m of [48, 52, 55]) { await page.evaluate((m) => __fake.on(m), m); await sleep(60); }
ok((await page.textContent('#ts')) === 'Now lift, then C E G together', 'all three held: the line says to lift: ' + (await page.textContent('#ts')));
ok((await screen()) === 'train' && !(await st()).done, 'holding the tones does not finish the step by itself');
for (const m of [48, 52, 55]) await page.evaluate((m) => __fake.off(m), m);
await sleep(60);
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
ok((await page.textContent('#ts')) === 'from C3 · fingers 5 3 1', 'placement 1 names its place: ' + (await page.textContent('#ts')));
ok((await page.textContent('#pcount')) === '1 / 4', 'counter shows the task on the screen');
await tap([48, 52, 55]);
ok((await page.textContent('#pcount')) === '1 / 4', 'and stays on it after the answer (it jumped to 2 / 4): ' + (await page.textContent('#pcount')));
await sleep(1150);
ok((await page.textContent('#ts')) === 'from C2, one octave lower · fingers 5 3 1', 'placement 2 says one octave lower: ' + (await page.textContent('#ts')));
ok((await page.$$eval('#kbw text', (a) => a.map((x) => x.textContent))).includes('C2'), 'the lit root shows its octave (C2)');
await tap([48, 52, 55], 200);
await sleep(200);
ok(/^Right chord, but one octave too high\. This one starts on C2, the lit keys/.test(await page.textContent('#tf')), 'the right chord an octave off is named: ' + (await page.textContent('#tf')));
await answerRound();
await waitFor(async () => (await screen()) === 'hsum', 6000);
ok((await H()).ch.C.now === 3, 'C at step 3 after four placements');

// step 3: by name between chords to build (0.40.3: never single notes); not root position is named
await page.click('[data-act=h-cstart][data-v="3"]');
await sleep(250);
const l3 = await page.evaluate(() => [...window.__piano.state().round.list]);
ok(l3.length === 4 && !l3.some((k) => k.startsWith('note:')) && l3.filter((k) => k === 'hchord:C').length === 2 && l3.filter((k) => k.startsWith('build:triad@')).length === 2, 'step 3: C twice between two chords to build, no single notes: ' + l3.join(' '));
let s = await st();
for (let i = 0; i < 4 && !s.rep.startsWith('build:'); i++) { await tap(answer(s), 300); await sleep(1300); s = await st(); }
ok(s.rep.startsWith('build:triad@') && (await page.textContent('#tk')) === 'Mixed in · build a chord from its root' && /^[A-G]m?chord$/.test(await page.textContent('#tt')) && /^Play three keys together: [A-G]3, the (major|minor) third and the fifth above it\. (Major|Minor) third/.test(await page.textContent('#tf')), 'a chord to build in a chord round says so: ' + (await page.textContent('#tk')) + ' / ' + (await page.textContent('#tt')) + ' / ' + (await page.textContent('#tf')));
await shot('h03-mixed-build');
for (let i = 0; i < 4 && !(s.key === 'chord:major:C' && !s.done); i++) { await tap(answer(s), 300); await sleep(1300); s = await st(); }
ok(s.key === 'chord:major:C' && (await page.textContent('#ts')) === '3 keys together · C lowest · any octave' && (await page.textContent('#tt')) === 'Cchord', 'then the chord by name, keys hidden, marked as a chord');
await tap([64, 67, 72], 300);
await sleep(80);
ok(/You played E G C: that is C with E at the bottom. For now the root goes at the bottom: C E G/.test(await page.textContent('#tf')), 'not root position named: ' + (await page.textContent('#tf')));
await shot('h04-not-root-fold');
await sleep(200);
await tap([60, 64, 67], 300);
ok((await page.$$eval('#kbw rect.ok', (a) => a.length)) === 3, 'an any-octave answer: only the three keys he played are green (the same chord was lit a second time): ' + (await page.$$eval('#kbw rect.ok', (a) => a.length)));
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

// step 4: mixed. F and G were never shown (step 1): they are not asked for; C comes between single notes
await go('practice');
ok(/^With chords you build from a root/.test(await page.textContent('#ccard .lstep.now .meta')), 'step 4 says what it mixes with: ' + (await page.textContent('#ccard .lstep.now .meta')));
await page.click('[data-act=h-cstart][data-v="4"]');
await sleep(250);
const mix0 = await page.evaluate(() => [...window.__piano.state().round.list]);
ok(mix0.length === 6 && mix0.every((k) => k === 'hchord:C' || k.startsWith('build:triad@')) && mix0.filter((k) => k === 'hchord:C').length === 2 && new Set(mix0).size === 5, 'mixed with nothing else known: C twice between four different chords to build, no F or G by name, no single notes: ' + mix0.join(' '));
// with F and G at step 3 they join
await page.evaluate(() => { const h = window.__piano.data().harmony; h.ch.G = { now: 3, res: [] }; h.ch.F = { now: 3, res: [] }; });
await go('practice');
ok(/With F and G/.test(await page.textContent('#ccard .lstep.now .meta')), 'with F and G known: ' + (await page.textContent('#ccard .lstep.now .meta')));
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
ok(/You played E G B \(Em, red\) · C is C E G/.test(await page.textContent('#chg')), 'wrong first chord: what was played is named (0.26.0): ' + (await page.textContent('#chg')));
ok(await page.evaluate(() => ['bad', 'ok', 'tgt'].every((c) => document.querySelector('#kbblk .' + c))), 'the keys played stay on the keyboard: wrong red, right green, missing marked');
const plan = await page.evaluate(() => {
  const D = window.__piano.state().beat, C = [48, 52, 55], G = [43, 47, 50], first = D.t0 + Math.ceil((performance.now() + 300 - D.t0) / D.beatMs) * D.beatMs;
  for (let i = 0; i < 9; i++) window.__fake.at(first + i * 2 * D.beatMs + (i === 5 ? 260 : 15), i % 2 ? G : C, D.beatMs * 1.5);
  return { bm: D.beatMs, first };
});
await sleep(plan.bm * 2 * 3.2);
await shot('h09-beat-run-fold');
await waitFor(async () => (await screen()) === 'bsum', plan.bm * 20);
ok((await screen()) === 'bsum', 'round ends with the summary');
ok(/7 of 8 on the beat/.test(await page.textContent('.banner')) && /40 → 60 bpm/.test(await page.textContent('.banner')), '7 of 8: the next round is at 60, not 45: ' + (await page.textContent('.banner')));
ok((await page.$$eval('.tline', (a) => a.length)) === 2, 'by change, each direction apart');
await shot('h10-beat-sum-fold');
const hh = await H();
ok(hh.pairs['C-G'].bpm === 60 && hh.dirs['C>G'].length === 4 && hh.dirs['G>C'].length === 4, 'pair state: tempo and both directions');
const dl = await page.evaluate(() => window.__piano.data().log.filter((e) => e.kind === 'drill'));
ok(dl.map((e) => e.key).join() === 'change:C>G,change:G>C' && dl.every((e) => e.n === 4), 'log: one entry per direction');

// End early: nothing counted
await page.click('[data-act=h-bagain]');
await sleep(300);
ok((await page.textContent('.chip.acc')) === '60 bpm', 'another round at 60 bpm');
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
ok(/^Play two keys together: [A-G]\d and the third up from it\. A 3rd is 3 letters: count the first note as 1, then 2, 3\. Press the first and the last; the ones between are counted, not pressed\.$/.test(await page.textContent('#tf')), 'one line says what to play, with the rule while the step is new: ' + (await page.textContent('#tf')));
ok((await page.$$eval('#kbw rect.root', (a) => a.length)) === 1 && (await page.$$eval('#kbw rect.ok, #kbw rect.tgt, #kbw rect.held, #kbw rect.bad, #kbw rect.cnt', (a) => a.length)) === 0, 'a new task with no key down: only the given note is lit');
// his Fold kept the last answer's keys half green: a fill fade that stuck. Keys change colour with no fade at all.
ok((await page.$$eval('#kbw rect', (a) => a.every((r) => getComputedStyle(r).transitionDuration.split(',').every((d) => parseFloat(d) === 0)))), 'keyboard keys have no colour fade (no half-drawn green on the next task)');
const [r0] = s.step.ids, missed = s.rep;
await tap([r0, whiteUp(r0, 3)]);
await sleep(250);
ok(/: that is a fourth\. A 3rd is 3 letters: count the first note as 1, then 2, 3\./.test(await page.textContent('#tf')), 'a fourth named: ' + (await page.textContent('#tf')));
await shot('h12-build-wrong-fold');
await sleep(2700);
await answerRound();
await waitFor(async () => (await screen()) === 'hsum', 8000);
ok(/Step 2 is open: Fifth/.test(await page.textContent('.banner')), '11 of 12: step 2 open: ' + (await page.textContent('.banner')));
ok((await H()).build.now === 2, 'build at step 2');
// the missed task came back in the round (every task of the step has the same base key, so it never did) ...
const bl = await page.evaluate(() => window.__piano.data().log.filter((e) => e.key === 'build:third'));
ok(bl.length === 13 && bl.filter((e) => e.dep.includes('again')).length === 1, 'the missed task came back once, as a second try: ' + bl.length + ' attempts');
// ... and it opens the next round of the step, as the summary says
ok(JSON.stringify((await H()).build.res[0].miss) === JSON.stringify([missed]), 'the missed task is kept for the next round: ' + JSON.stringify((await H()).build.res[0].miss));
await go('practice');
await page.click('[data-act=ptab][data-v=build]');
await sleep(100);
ok((await page.textContent('.lstep.sel .t')) === 'Fifth' && !!(await page.$('[data-act=h-bdstart][data-v="2"]')), 'Practice shows the step that just opened, not the passed one');
await page.evaluate(() => window.__piano.harmony.hRound('build', null, 1));
await sleep(250);
ok((await st()).rep === missed, 'another round of step 1 starts with the missed task: ' + (await st()).rep);
// "Major or minor third": the tasks come in the order the engine spread them (the trainer swapped them into a strict
// major, minor, major, minor and put the same root twice in a row)
await page.evaluate(() => window.__piano.harmony.hRound('build', null, 4));
await sleep(250);
const eng = await page.evaluate(() => [...window.__piano.state().round.list]);
const served = [];
for (let k = 0; k < 14; k++) {
  if ((await screen()) !== 'train') break;
  const x = await st();
  if (!x || x.fin) break;
  if (x.done) { await sleep(60); k--; continue; }
  served.push(x.rep);
  await tap(answer(x));
  await sleep(1150);
}
await waitFor(async () => (await screen()) === 'hsum', 4000);
ok(served.join() === eng.join(), 'thirds are served as the engine listed them');
ok(served.every((k, i) => !i || k.split('@')[1] !== served[i - 1].split('@')[1]), 'never the same root twice in a row: ' + served.map((k) => k.slice(12)).join(' '));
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

// step 5 is one chord: it starts at 60 bpm and one good round passes it (it crawled 40, 45, 50, 55, 60)
const beatSt = () => page.evaluate(() => { const D = window.__piano.state().beat; return D && { bpm: D.bpm, started: D.started, i: D.i, marks: D.marks.map((m) => m && { k: m.k, off: m.off, far: m.far }), last: D.last && D.last.k, easy: D.easy, hand: D.hand, every: D.every, lat: D.lat }; });
const firstClick = (lead = 300) => page.evaluate((lead) => { const D = window.__piano.state().beat; return D.t0 + Math.ceil((performance.now() + lead - D.t0) / D.beatMs) * D.beatMs; }, lead);
await page.click('[data-act=h-bagain]');
await sleep(300);
ok((await beatSt()).bpm === 60 && (await page.textContent('.chip.acc')) === '60 bpm', 'step 5 runs at 60 bpm from the first round');
// the calibrated delay is taken off every key, as in Songs Rhythm: with 300 ms set, keys that arrive 300 ms after the click are on the beat
await page.evaluate(() => { window.__piano.state().beat.lat = 300; });
const f5 = await firstClick();
await page.evaluate((f) => { const D = window.__piano.state().beat; for (let i = 0; i < 9; i++) window.__fake.at(f + i * 2 * D.beatMs + 300, [48, 52, 55], D.beatMs); }, f5);
await waitFor(async () => (await screen()) === 'bsum', 30000);
ok(/Step 5 passed: 8 of 8 on the beat at 60 bpm/.test(await page.textContent('.banner')), 'one round at 60 passes step 5, keys 300 ms after the click with a 300 ms delay set are on the beat: ' + (await page.textContent('.banner')));
ok((await H()).ch.C.now === 6, 'C at step 6');
const k5 = await page.$$eval('.blk .kpi.num', (a) => a.map((x) => x.textContent + ' ' + x.nextElementSibling.textContent));
ok(/^\d+ ms median distance from the click$/.test(k5[1]), 'the step 5 summary gives the distance from the click in ms (it showed "0,0 s" as a change time): ' + k5[1]);
// step 6 opens the piece with whole chords in the left hand, whatever pattern is picked for it in Songs
await page.evaluate(() => { const c = window.__piano.cfg(); c.song.lh = { ...(c.song.lh || {}), jingle: 'bass' }; });
await go('practice');
ok(/bars \d+–\d+ · left hand/.test(await page.textContent('#ccard .lstep.now .meta')), 'step 6 names the piece: ' + (await page.textContent('#ccard .lstep.now .meta')));
const piece6 = await page.evaluate(() => window.__piano.state().hmodel().chords[0].piece);
ok(piece6 && /~chord1$/.test(piece6.song), 'the piece is taken with whole chords: ' + (piece6 && piece6.song));
await page.click('[data-act=h-cstart][data-v="6"]');
await sleep(300);
const sp6 = await page.evaluate(() => { const P = window.__piano.state().sp; return P && { id: P.song.id, hands: P.hands, from: P.from, to: P.to }; });
ok((await screen()) === 'song' && sp6.id === piece6.song && sp6.hands === 'L', 'Open in Songs: the chord pattern, left hand, although Bass note is picked: ' + JSON.stringify(sp6));
// a clean Learn run of those bars closes the sixth step (nothing ever did): write the bars as the player stores them
await go('practice');
await page.evaluate((p) => { const pr = window.__piano.prog(); const sg = (pr.songs[p.song] = pr.songs[p.song] || { ranges: {}, bars: {} }); sg.bars = sg.bars || {}; for (let b = p.from; b < p.to; b++) sg.bars[b] = { ...(sg.bars[b] || {}), L: { n: { runs: 1, clean: 1, errs: 0, streak: 1, last: Date.now(), rec: [1] } } }; }, piece6);
await go('practice');
ok((await H()).ch.C.now === 7 && /All six steps done/.test(await page.textContent('.crow.sel .meta')), 'step 6 done after the clean run: ' + (await page.textContent('.crow.sel .meta')));

// ---- Changes: the right chord far before its beat is called early (it was dropped, then shown as missed or late)
await waitFor(() => page.evaluate(() => window.__piano.held.size === 0), 5000);
await page.evaluate(() => window.__piano.harmony.beatStart('pair', ['C', 'G']));
await sleep(300);
const fe = await firstClick();
await page.evaluate((f) => { const D = window.__piano.state().beat, slot = 2 * D.beatMs; window.__fake.at(f + 10, [48, 52, 55], slot * 0.2); window.__fake.at(f + slot * 0.45, [43, 47, 50], slot * 0.2); }, fe);
await waitFor(async () => { const b = await beatSt(); return b && b.i >= 2; }, 6000);
let bs = await beatSt();
ok(bs.marks[1] && bs.marks[1].k === 'early' && bs.marks[1].far === 1, 'G landed more than half a slot early: marked early at once: ' + JSON.stringify(bs.marks[1]));
ok(/C → G far too early · wait for the click/.test(await page.textContent('#chg')), 'and the screen says so: ' + (await page.textContent('#chg .fl')));
// ---- the app goes to the background in the middle of a round: the round starts over, nothing is counted
const dirs0 = JSON.stringify((await H()).dirs);
await page.evaluate(() => { const real = performance.now.bind(performance); let add = 0; performance.now = () => real() + add; window.__jump = (ms) => { add += ms; }; });
await page.evaluate(() => window.__jump(60000));
await sleep(400);
bs = await beatSt();
ok((await screen()) === 'beat' && !bs.started && bs.marks.length === 0 && bs.last === 'paused', 'a minute in the background: the round starts over instead of eight misses: ' + JSON.stringify({ started: bs.started, marks: bs.marks.length, last: bs.last }));
ok(/The app was in the background: this round starts over/.test(await page.textContent('#chg')), 'and says so: ' + (await page.textContent('#chg .fl')));
ok(JSON.stringify((await H()).dirs) === dirs0, 'the direction windows are untouched');
await page.click('[data-act=h-close]');
await sleep(150);
// ---- warm-up rounds: a chord every 4 beats is not counted, and the setup says so
await page.evaluate(() => { window.__piano.cfg().harmony.cmode = 'changes'; window.__piano.cfg().harmony.every = 4; });
await go('practice');
ok(/A warm-up: not counted/.test(await page.textContent('.scroll')) && /the round is not counted and the tempo stays/.test(await page.textContent('.scroll')), 'a chord every 4 beats: the setup says it is a warm-up');
await page.evaluate(() => window.__piano.harmony.beatStart('pair', ['C', 'G']));
await sleep(250);
ok((await beatSt()).easy === true && /this round is not counted/.test(await page.textContent('.side2')), 'the round screen says it is not counted');
await page.click('[data-act=h-close]');
await page.evaluate(() => { window.__piano.cfg().harmony.every = 2; });
await go('practice');
ok(/A round with 7 of 8 on the beat goes straight to 60 bpm/.test(await page.textContent('.scroll')), 'the tempo rule on the setup screen: ' + ((await page.textContent('.scroll')).match(/A round with[^.]*\./) || [''])[0]);

// ---- Weak spot with harmony items: a Build a chord task has its note lit and says what to play; one weak note is not asked in a row
await page.evaluate(() => {
  const P = window.__piano, d = P.data();
  for (const k of Object.keys(d.items)) delete d.items[k];
  for (const k of ['build:third', 'chord:major:C', 'note:4']) for (let i = 0; i < 2; i++) P.E.recordAnswer(d.items, k, { errs: 2, hints: 0, ms: 4000, skipped: false, wrong: [] });
  P.cfg().round = 10;
  P.startRound('weak');
});
await sleep(300);
const wk = await page.evaluate(() => { const R = window.__piano.state().round; return { total: R.total, multi: R.multi }; });
ok(wk.total === 9, 'three weak items: a round of 9, not 10 of the same: ' + wk.total);
const wkeys = [];
let sawBuild = false;
for (let k = 0; k < 30; k++) {
  if ((await screen()) !== 'train') break;
  const x = await st();
  if (!x || x.fin) break;
  if (x.done) { await sleep(60); continue; }
  wkeys.push(x.key);
  if (x.key === 'build:third' && !sawBuild) {
    sawBuild = true;
    ok((await page.$$eval('#kbw rect.root', (a) => a.length)) === 1, 'Weak spot, Build a chord: the given note is lit');
    ok(/^Play two keys together: [A-G]\d and the third up from it\. A 3rd is 3 letters: count the first note as 1, then 2, 3\. Press the first and the last; the ones between are counted, not pressed\.$/.test(await page.textContent('#tf')), 'and one line says what to play: ' + (await page.textContent('#tf')));
    await tap([x.step.ids[0], whiteUp(x.step.ids[0], 3)], 200);
    await sleep(250);
    ok(/: that is a fourth\. A 3rd is 3 letters: count the first note as 1, then 2, 3\. Press the first and the last; the ones between are counted, not pressed\.$/.test(await page.textContent('#tf')), 'a wrong answer names what was played (it said "The note is 8 keys to the left"): ' + (await page.textContent('#tf')));
    await sleep(100);
  }
  await tap(answer(x));
  await sleep(1150);
}
ok(sawBuild, 'the weak round served a Build a chord task');
ok(wkeys.every((k, i) => !i || k !== wkeys[i - 1]), 'no item twice in a row in the weak round: ' + wkeys.map((k) => k.split(':').slice(0, 2).join(':')).join(' '));
if ((await screen()) === 'train') await page.click('.top .btn.sq');
// a black-key answer keeps the spelling of the task: a minor third up from F is A♭ (it was labelled G♯3)
await page.evaluate(() => window.__piano.startRound('again', ['build:third-minor@53', 'build:third-minor@53']));
await sleep(300);
const bt = await st();
ok(bt.rep === 'build:third-minor@53' && JSON.stringify(bt.step.ids) === '[53,56]', 'a minor third up from F3 as a plain round task: ' + bt.rep);
await tap([53, 56], 300);
const labs = await page.$$eval('#kbw text', (a) => a.map((x) => x.textContent).filter(Boolean));
ok(labs.includes('A♭') && !labs.some((x) => /G♯/.test(x)), 'the answer is labelled F and A♭, not G♯: ' + labs.join(' '));
await sleep(200);
if ((await screen()) === 'train') await page.click('.top .btn.sq');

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
