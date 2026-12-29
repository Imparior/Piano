// Warm-ups and drills with a fake Web MIDI piano: warm-up library with Listen, Circle progression, exact-octave chord
// drill, a session ended before playing stores nothing. (The 24-lesson flow was replaced by the session in 0.19.0.)
// Run: python3 -m http.server 8123 & node e2e/lesson.mjs   (SHOTS=dir saves screenshots; W, H set the size)
import { createRequire } from 'module';
import { framed } from './ui.mjs';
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
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const sleep = (ms) => page.waitForTimeout(ms);
let over = [];
const shot = async (n) => {
  // nothing may stick out of the screen sideways
  const o = await page.evaluate(() => [...document.querySelectorAll('.main *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && e.checkVisibility({ visibilityProperty: true }) && r.right > innerWidth + 1 && !e.closest('.tlbox,.seg,.code'); }).length);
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


const sp = () => page.evaluate(() => { const S = window.__piano.state(), P = S.sp, c = (P && P.o) || window.__piano.cfg().song; return P && { screen: S.screen, id: P.song.id, from: P.from, to: P.to, hands: P.hands, mode: c.mode, metro: c.metro, hide: c.hide, fb: P.fb, steps: P.steps.map((x) => x.ids), runs: P.runs, cleans: P.cleans || 0 }; });
const ses = () => page.evaluate(() => { const s = window.__piano.state().ses; return { on: s.on, block: s.block, ids: s.blocks.map((b) => b.id), wait: !!s.wait, res: s.res }; });
const playSong = async (gap) => { const p = await sp(); for (const ids of p.steps) { await tap(ids, 40); await sleep(gap); } };
const nextBlock = async () => { await page.click('[data-act=ses-next]'); await sleep(200); };
const cont = async () => { await page.click('[data-act=ses-cont]'); await sleep(350); };

await page.goto(URL);
await sleep(400);
// The numbered lessons no longer run from Today (0.19.0: the generated session, e2e/today.mjs). Kept here: the
// warm-up library, the Circle progression, the exact-octave chord drill, and a session ended before playing.
await go('warmups');
await sleep(200);
let p;
// 0.22.0 grouped the warm-ups by skill (rows are .wurow inside one block per group); this check still looked for the old flat .wrow list
// 0.24.0: scales G, Am and F joined the C scale as warm-ups (15 rows)
ok((await page.$$eval('.wurow', (a) => a.length)) === 15, 'warm-up library: fourteen warm-ups (scales G, Am, F since 0.24.0) and the Circle progression: ' + (await page.$$eval('.wurow', (a) => a.length)));
await page.click('.wurow [data-act=preview]');
await sleep(200);
ok((await page.textContent('.wurow [data-act=preview]')) === 'Stop', 'Listen plays a warm-up');
await shot('11-warm-ups');
await page.click('.wurow [data-act=preview]');
await sleep(150);
await page.click('.wurow [data-act=song-open][data-id^="wu-circle"]');
await sleep(350);
p = await sp();
ok(p.id === 'wu-circle-0' && p.hands === 'B' && p.hide === false && /Am – Dm – G – C/.test(await page.textContent('.top h1')), 'Circle progression opens with hints on until it was played clean twice');
ok((await page.textContent('#phName')) === 'Chord: Am', 'the chord is named short: ' + (await page.textContent('#phName')));
ok((await page.textContent('#chln')) === 'Am = A · C · E — left hand holds A2, right hand plays C4 and E4 in turn, 8 times', 'one line says what each hand plays: ' + (await page.textContent('#chln')));
ok(!(await page.$('#path .done, #path .cur')), 'a warm-up has no ladder');
await tap([52]);
await sleep(100);
ok(/^You played E3 \(red\) · 4 white keys too high\. Now A2 \(left hand\) \+ C4 \(right hand\)\.$/.test(await page.textContent('#sfb')), 'a wrong key in a warm-up names the keys, the hand and the finger: ' + (await page.textContent('#sfb')));
await shot('12-circle');
// Weak spot chord drill: exact octave, name only, stats on the base chord
await page.evaluate(() => { const P = window.__piano; P.startRound('again', ['chord:major:E♭@3', 'chord:major:D@4']); });
await sleep(300);
ok((await page.textContent('#ts')) === 'from E♭3', 'chord rep: the lowest note, no other notes shown: ' + (await page.textContent('#ts')));
await shot('13-chord-drill');
await tap([63, 67, 70], 80);
await sleep(150);
ok(/^Right note, wrong octave\./.test(await page.textContent('#tf')), 'right letters, wrong octave: ' + (await page.textContent('#tf')));
await shot('14-chord-wrong-octave');
await page.click('button:has-text("Hint")');
await sleep(200);
ok(/E♭3 – G3 – B♭3/.test(await page.textContent('#ts')), 'after Hint the notes are named: ' + (await page.textContent('#ts')));
await shot('14b-chord-hint');
await sleep(1200);
await tap([51, 55, 58], 80);
await sleep(150);
await shot('15-chord-right');
ok(/^Correct/.test(await page.textContent('#tf')), 'exact keys E♭3 G3 B♭3 accepted: ' + (await page.textContent('#tf')));
let its = await page.evaluate(() => Object.keys(window.__piano.data().items).filter((k) => k.startsWith('chord:')));
ok(its.join() === 'chord:major:E♭', 'stats stay on the base chord: ' + its);
await sleep(1300);
ok((await st()).key === 'chord:major:D' && (await page.textContent('#ts')) === 'from D4', 'next rep: other hand');
await go('home');
// an ended lesson with nothing played stores nothing
await go('home');
await page.click('[data-act=ses-start]');
await sleep(300);
await page.click('#lhead .ltt'); await sleep(350);
await page.click('.sheet [data-act=les][data-v=finish]');
await sleep(300);
ok((await st()).screen === 'home' && (await page.evaluate(() => window.__piano.data().lessons.length)) === 0, 'ending a session before playing stores nothing');
ok(!over.length, 'nothing sticks out of the screen' + (over.length ? ': ' + over.join(', ') : ''));
ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
