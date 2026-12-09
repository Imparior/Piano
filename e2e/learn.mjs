// Learning flow check (0.5.0) with a fake Web MIDI piano: Today session by blocks, Path, trainer behaviour
// (direction in the error, Skip shows the answer, Listen is a hint, missed task comes back, staff, progression, mixed).
// Run: python3 -m http.server 8123 & node e2e/learn.mjs   (SHOTS=dir saves screenshots; W, H, PAL set size and theme)
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const W = +(process.env.W || 882), H = +(process.env.H || 690), PAL = process.env.PAL || 'graphite';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const fakeMidi = () => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: () => {} };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  navigator.permissions.query = async () => ({ state: 'granted' });
  window.__fake = {
    on: (m, v = 80) => input.onmidimessage && input.onmidimessage({ data: [0x90, m, v], timeStamp: performance.now() }),
    off: (m) => input.onmidimessage && input.onmidimessage({ data: [0x80, m, 0], timeStamp: performance.now() }),
  };
};
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true });
await ctx.addInitScript(fakeMidi);
await ctx.addInitScript((pal) => { if (!localStorage.getItem('piano.settings')) localStorage.setItem('piano.settings', JSON.stringify({ theme: pal, round: 10 })); }, PAL);
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const sleep = (ms) => page.waitForTimeout(ms);
let over = [];
const shot = async (n) => {
  // nothing may stick out of the screen sideways
  const o = await page.evaluate(() => [...document.querySelectorAll('.main *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1 && !e.closest('.tlbox,.seg,.code'); }).length);
  if (o) over.push(n + ':' + o);
  if (shots) await page.screenshot({ path: `${shots}/${n}-${W}-${PAL}.png` });
};
const st = () => page.evaluate(() => { const S = window.__piano.state(), R = S.round; return { screen: S.screen, ses: S.ses.on ? S.ses.block : -1, key: R && R.task && R.task.key, step: R && R.task && R.m.step, si: R && R.m.stepIndex, steps: R && R.task && R.task.steps, done: R && R.done, show: R && !!R.show, again: R && R.again, n: R && R.results.length, fb: R && R.fb, total: R && R.total, kind: R && R.kind }; });
const tap = async (ms, hold = 50) => { await page.evaluate((a) => a.forEach((m) => __fake.on(m)), ms); await sleep(hold); await page.evaluate((a) => a.forEach((m) => __fake.off(m)), ms); await sleep(20); };
const waitFor = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(40); } return false; };
const midis = (s) => (s.exact ? s.ids : s.ids.map((pc) => 60 + pc));
// answer the current task correctly, step by step
const answer = async () => { const s = await st(); for (let i = s.si; i < s.steps.length; i++) { await tap(midis(s.steps[i])); await sleep(30); if ((await st()).done) break; } };
const go = async (name) => { await page.evaluate((n) => (location.hash = '#/' + n), name); await sleep(120); };
const nextReady = (n) => waitFor(async () => { const x = await st(); return x.screen !== 'train' || (x.n === n && !x.done && !x.show); }, 4000);

await page.goto(URL);
await sleep(400);
// ---- Today and Path
ok((await page.textContent('.top h1')) === 'Today', 'home is the Today screen');
const rows = await page.$$eval('.rows .row .t', (a) => a.map((x) => x.textContent));
ok(rows.join('|') === '1 · Drills|2 · Song|3 · Finish', 'first day: session of three blocks (nothing to check from yesterday): ' + rows.join('|'));
ok((await page.textContent('.blk .h2')) === 'First session' && (await page.textContent('[data-act=ses-start]')) === 'Start session', 'one Start session button');
ok(/Stage 1 of 6 · Keyboard/.test(await page.textContent('.main')), 'Your path shows stage 1 of 6');
await shot('01-today');
await page.click('[data-go=path]');
await sleep(150);
ok((await page.$$eval('.row', (a) => a.length)) === 6 && (await page.textContent('.lvchip.lv1')).startsWith('Now'), 'Path lists six stages, the first is Now');
await shot('02-path');
await page.goBack();
await sleep(150);

// ---- Notes: direction in the error, third miss shows the key, Skip shows the answer, the task comes back
await go('practice');
await sleep(100);
await shot('03-practice');
await page.click('[data-act=start]');
await sleep(200);
let s = await st();
let pc = s.step.ids[0];
await page.evaluate((m) => __fake.on(m), 60 + ((pc + 2) % 12 === 1 || (pc + 2) % 12 === 3 || (pc + 2) % 12 === 6 || (pc + 2) % 12 === 8 || (pc + 2) % 12 === 10 ? pc + 1 : pc + 2));
await sleep(60);
let fb = await page.textContent('#tf');
ok(/^That is .+\. .+ is (\d keys? )?(lower|higher)$/.test(fb), 'wrong note: says which way to look: ' + fb);
await shot('04-note-wrong');
await page.evaluate(() => { for (let m = 48; m < 84; m++) __fake.off(m); });
const firstKey = s.key;
await answer();
await nextReady(1);
s = await st();
ok(s.n === 1, 'answered after the mistake');
await page.click('[data-act=listen]');
await sleep(50);
ok(/counts as a hint/.test(await page.textContent('#tf')), 'Listen says it counts as a hint');
await page.click('[data-act=skip]');
await sleep(80);
s = await st();
ok(s.show && /^Answer: /.test(s.fb) && (await page.$$eval('#kbw .tgt', (a) => a.length)) === 1, 'Skip shows the answer on the keys: ' + s.fb);
await shot('05-skip-answer');
await nextReady(2);
await answer();
await nextReady(3);
s = await st();
ok(s.again && s.key === firstKey && (await page.textContent('#tk')).startsWith('Again · '), 'the missed task comes back two tasks later, marked Again');
await answer();
await nextReady(4);
const lg = await page.evaluate(() => window.__piano.data().log);
ok(lg[1].skip === 1 && lg[1].listens === 1 && lg[1].hints === 1 && lg[3].again === 1 && Number.isFinite(lg[0].t1), 'log: Listen counted as a hint, skip, again flag, time to first right key');
// finish the round wrong-free; the two Again tasks do not count towards the 10
for (let i = 0; i < 40; i++) { s = await st(); if (s.screen !== 'train') break; await answer(); await nextReady(s.n + 1); }
s = await st();
ok(s.screen === 'summary', 'round ends on the summary');
ok((await page.textContent('[data-act=start-again]')) === 'Practice these now', 'summary offers Practice these now');
await shot('06-summary');
await page.click('[data-act=start-again]');
await sleep(200);
s = await st();
ok(s.kind === 'again' && s.total === 2, 'Practice these now: a round of the 2 missed items');
await page.click('.top .btn.sq');
await sleep(100);

// ---- Staff prompt
await go('practice');
await page.click('[data-act=cfg][data-p="notes.prompt"][data-v=Staff]');
await page.click('[data-act=start]');
await sleep(200);
s = await st();
ok(s.key === 'staff:60' || s.key === 'staff:67' || s.key === 'staff:53', 'staff: starts with a landmark: ' + s.key);
ok((await page.$('#tstaff svg.staff .nh')) && (await page.textContent('#tt')) === '', 'staff: the note is drawn, its name is not shown');
await shot('07-staff');
await answer();
await sleep(60);
ok(/[A-G]\d/.test(await page.textContent('#tt')), 'staff: the name appears after the answer: ' + (await page.textContent('#tt')));
await page.click('.top .btn.sq');
await go('practice');
await page.click('[data-act=cfg][data-p="notes.prompt"][data-v=Letter]');

// ---- Intervals: named, staff option
await page.click('[data-act=ptab][data-v=intervals]');
await page.click('[data-act=cfg][data-p="intervals.prompt"][data-v=Staff]');
await page.click('[data-act=start]');
await sleep(200);
ok((await page.$$eval('#tstaff .nh', (a) => a.length)) === 2 && / (up|down) from [A-G]/.test(await page.textContent('#tt')), 'interval: name in the prompt, both notes on the staff: ' + (await page.textContent('#tt')));
ok(/semitones? · play [A-G] first/.test(await page.textContent('#ts')), 'interval: first step is the first note: ' + (await page.textContent('#ts')));
await shot('08-interval');
await page.click('.top .btn.sq');

// ---- Chords: tones hidden until a hint, error names what does not belong, C F G7 first
await go('practice');
await page.click('[data-act=ptab][data-v=chords]');
await page.click('[data-act=start]');
await sleep(200);
s = await st();
ok(['chord:major:C', 'chord:major:F', 'chord:major:G'].includes(s.key), 'chords start with the basics C, F, G: ' + s.key);
ok((await page.textContent('#ts')) === 'any octave, any order', 'chord tones are not printed under the name');
const bad = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].filter((p) => !s.step.ids.includes(p));
await tap([60 + s.step.ids[0], 60 + bad[0]]);
ok(/ is not in /.test(await page.textContent('#tf')), 'chord: the error names the key that does not belong: ' + (await page.textContent('#tf')));
await tap([60 + bad[1]]);
ok(/Missing: /.test(await page.textContent('#tf')), 'chord: from the second miss it also says what is missing: ' + (await page.textContent('#tf')));
await page.click('#hintBtn');
ok(/ – .* · any octave/.test(await page.textContent('#ts')), 'chord tones appear with a hint: ' + (await page.textContent('#ts')));
await shot('09-chord');
// built key by key (0.7 s apart inside the hold): accepted, with the tip
const cm = midis(s.step);
for (const m of cm) { await page.evaluate((m) => __fake.on(m), m); await sleep(900); }
await sleep(60);
ok(/one move/.test((await st()).fb), 'chord built key by key is accepted with a tip: ' + (await st()).fb);
await page.evaluate((a) => a.forEach((m) => __fake.off(m)), cm);
const cl = await page.evaluate(() => window.__piano.data().log.slice(-1)[0]);
ok(cl.gaps && cl.gaps.length === cm.length - 1 && cl.gaps[0] > 700, 'log: gaps between the chord tones: ' + JSON.stringify(cl.gaps));
await page.click('.top .btn.sq');

// ---- Progression
await go('practice');
await page.click('[data-act=ptab][data-v=chords]');
await page.click('[data-act=cfg][data-p="chords.mode"][data-v=Progression]');
await page.click('[data-act=start]');
await sleep(200);
ok((await page.$$eval('#tp span', (a) => a.map((x) => x.textContent).join(' '))) === 'C F C G7 C', 'progression: five chord chips C F C G7 C');
await tap([60, 64, 67]);
await sleep(60);
ok((await page.textContent('#tt')) === 'F major' && (await page.$$eval('#tp .done', (a) => a.length)) === 1, 'progression moves to F major after C');
await shot('10-progression');
await page.click('.top .btn.sq');
await go('practice');
await page.click('[data-act=ptab][data-v=chords]');
await page.click('[data-act=cfg][data-p="chords.mode"][data-v=Single]');

// ---- Session: blocks in order, strip with Next block, finish
await go('home');
await sleep(150);
await page.click('[data-act=ses-start]');
await sleep(250);
s = await st();
ok(s.screen === 'train' && s.kind === 'mix' && s.total === 12 && s.ses === 0, 'session block 1: mixed drills, 12 tasks');
ok((await page.textContent('.ses .path .cur')) === '1 Drills' && /left$/.test(await page.textContent('#sesT')), 'session strip shows the block and the time left');
const kinds = new Set();
for (let i = 0; i < 6; i++) { s = await st(); kinds.add(s.key.split(':')[0]); await answer(); await nextReady(s.n + 1); }
ok(kinds.size >= 3, 'mixed round takes notes, intervals and chords in turn: ' + [...kinds].join(', '));
await shot('11-session-drills');
await page.click('[data-act=ses-next]');
await sleep(300);
let sp = await page.evaluate(() => { const S = window.__piano.state(); return { screen: S.screen, from: S.sp.from, to: S.sp.to, hands: S.sp.hands, mode: window.__piano.cfg().song.mode }; });
ok(sp.screen === 'song' && sp.from === 0 && sp.to === 4 && sp.hands === 'R' && sp.mode === 'notes', 'session block 2: song phrase 1, right hand, Notes');
await shot('12-session-song');
await page.click('[data-act=ses-next]');
await sleep(300);
sp = await page.evaluate(() => ({ mode: window.__piano.cfg().song.mode, metro: window.__piano.cfg().song.metro, btn: document.querySelector('.ses [data-act=ses-next]').textContent }));
ok(sp.mode === 'rhythm' && sp.metro === true && sp.btn === 'Finish', 'session block 3: Rhythm with the metronome, button says Finish');
await shot('13-session-finish');
await page.click('[data-act=ses-next]');
await sleep(300);
ok((await st()).screen === 'home' && /Done today/.test(await page.textContent('.banner.pos')) && (await page.textContent('[data-act=ses-start]')) === 'One more session', 'after Finish: Today says Done today');
await shot('14-today-done');
const full = await page.evaluate(() => window.__piano.data().sessions.length);
ok(full >= 1, 'practice session recorded');
ok(!over.length, 'nothing sticks out of the screen' + (over.length ? ': ' + over.join(', ') : ''));
ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
