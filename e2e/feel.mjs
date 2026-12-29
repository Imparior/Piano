// By feel (0.12.0): Practice > Notes > Mode By feel. Steps, the drill on a beat, pause, misses, summary, unlock.
// Run: python3 -m http.server 8123 & node e2e/feel.mjs   (SHOTS=dir saves screenshots; W, H, DSF set the size)
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const W = +(process.env.W || 412), H = +(process.env.H || 915);
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true });
// step 1 already at 40 bpm, so one clean round opens step 2
await ctx.addInitScript(() => {
  Object.defineProperty(navigator, 'requestMIDIAccess', { value: undefined, configurable: true });
  if (!localStorage.getItem('piano.data.v1')) localStorage.setItem('piano.data.v1', JSON.stringify({ v: 1, items: {}, rounds: [], log: [], sessions: [], lessons: [], feel: { White: { open: 1, steps: { 0: { bpm: 40, n: 3, hist: [1900, 1500, 1250] } } } } }));
});
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const sleep = (ms) => page.waitForTimeout(ms);
const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${W}.png` }); };
const F = () => page.evaluate(() => { const d = window.__piano.state().feel; return d && { st: d.st, m: d.cur && d.cur.m, hand: d.cur && d.cur.hand, i: d.i, total: d.total, res: d.res.length, paused: d.paused, bpm: d.bpm, step: d.step, finished: d.finished, count: d.count }; });
const press = (m) => page.evaluate((m) => { const P = window.__piano; P.note(m, true, 'midi', 70, performance.now()); P.note(m, false, 'midi', 0, performance.now() + 50); }, m);
const waitSt = async (want, ms = 5000) => { const t = Date.now(); let f; while (Date.now() - t < ms) { f = await F(); if (f && want.includes(f.st)) return f; await sleep(25); } return f; };
const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

await page.goto(URL + '#/practice');
await sleep(400);
await page.click('[data-act="ptab"][data-v="notes"]'); await sleep(150);
ok(/Mode/.test(await page.textContent('.blk.flush')) && (await page.getAttribute('[data-p="notes.mode"][data-v="classic"]', 'aria-pressed')) === 'true', 'Notes tab: Mode row on top, Classic by default');
ok(/Octave/.test(await page.textContent('.blk.flush')) || /Hands/.test(await page.textContent('.blk.flush')), 'Classic keeps its rows');
await page.click('[data-p="notes.mode"][data-v="feel"]'); await sleep(150);
ok((await page.locator('.lstep').count()) === 7, '7 steps');
ok(/40 bpm now/.test(await page.textContent('.lstep.now')), 'step 1 is now, 40 bpm now');
ok((await page.locator('.lstep.lock').count()) === 6, '6 steps locked');
ok((await page.getAttribute('[data-p="feel.keys"][data-v="White"]', 'aria-pressed')) === 'true', 'Keys White by default');
ok(await fits(), 'setup fits the width');
await shot('01-setup');
await page.click('.lstep[data-v="3"]'); await sleep(100);
ok(/Opens after a round with at most 1 miss at 40 bpm on step 1/.test(await page.textContent('#toast')), 'locked step: toast');
await shot('02-locked-toast');

// ---- drill
await page.click('[data-act="feel-start"]'); await sleep(200);
ok(page.url().endsWith('#/feel'), 'Start opens the drill');
let f = await F();
ok(f.st === 'count' && f.bpm === 40, 'count-in at 40 bpm');
ok((await page.locator('#kbw').count()) === 0 && (await page.locator('.bbar').count()) === 0, 'no on-screen keyboard, no bottom bar');
await shot('03-count');
f = await waitSt(['wait']);
ok(f.st === 'wait' && f.hand === 'r' && f.m >= 60 && f.m <= 71, 'first note: random white key of octave 4, right hand');
ok(/4/.test(await page.textContent('.nname')) && /Right hand/.test(await page.textContent('.hand')), 'shows name, octave and hand');
ok((await page.locator('.reveal').count()) === 0, 'no keyboard while waiting');
await sleep(500); await shot('04-wait');
// wrong key
const W4 = [60, 62, 64, 65, 67, 69, 71]; await press(W4[(W4.indexOf(f.m) + 1) % 7]); await sleep(200); // another white key of octave 4
f = await F();
ok(f.st === 'bad' && f.total === 21, 'wrong key: miss, note comes back (21 notes)');
ok((await page.locator('.reveal').count()) === 0 && !/comes back/.test(await page.textContent('.fl')), 'first miss is quiet: no keyboard, one short line');
ok(/You played .*\d/.test(await page.textContent('.fl')), 'says which key was played');
await shot('05-wrong');
// late
f = await waitSt(['wait']);
const lateM = f.m;
f = await waitSt(['late'], 3000);
ok(f.st === 'late', 'no key: too late');
ok(/Too late/.test(await page.textContent('.fl')), 'Too late text');
await shot('06-late');
// brushed neighbour forgiven
f = await waitSt(['wait']);
await page.evaluate((m) => { const P = window.__piano, t = performance.now(); P.note(m + 1, true, 'midi', 30, t); P.note(m, true, 'midi', 70, t + 20); P.note(m + 1, false, 'midi', 0, t + 60); P.note(m, false, 'midi', 0, t + 80); }, f.m);
await sleep(150);
f = await F();
ok(f.st === 'ok', 'a brushed neighbour key right before the right key is forgiven');
await shot('07-right');
// a right answer moves on at once (0.29.2; until then the next note waited for the end of the beat)
const i0 = f.i; await sleep(400); ok((await F()).i === i0 + 1, 'next note comes right after a right key, not on the beat');
// pause
f = await waitSt(['wait']);
await page.click('#pauseBtn'); await sleep(150);
f = await F();
ok(f.paused && (await page.locator('.pausebg').count()) === 1, 'Pause shows the sheet');
await sleep(1800);
ok((await F()).st === 'wait', 'paused: no miss while paused');
await shot('08-paused');
await page.click('[data-act="feel-resume"]'); await sleep(100);
f = await F();
await press(f.m); await sleep(80);
ok((await F()).st === 'ok', 'resume and answer');
// play the rest clean
for (let n = 0; n < 40; n++) {
  f = await waitSt(['wait'], 4000);
  if (!f || f.finished || !page.url().endsWith('#/feel')) break;
  await sleep(150);
  await press(f.m);
}
await sleep(1700);
ok(page.url().endsWith('#/feeldone'), 'round ends on the summary');
const sum = await page.evaluate(() => window.__piano.state().feelSum);
ok(sum && !sum.clean && sum.up === 40, 'misses: not clean, tempo stays 40');
ok(/missed\./.test(await page.textContent('.banner')) && /Tempo stays at 40 bpm/.test(await page.textContent('.banner')), 'verdict: missed, tempo stays');
ok(/late/.test(await page.textContent('.chips')) && /wrong key/.test(await page.textContent('.chips')), 'missed list: late and wrong key');
ok((await page.locator('.trend .db').count()) === 4, 'median trend: 3 earlier rounds + now');
const lg = await page.evaluate(() => window.__piano.data().log.filter((a) => a.mode === 'feel'));
ok(lg.length >= 22 && lg.every((a) => a.bpm === 40 && a.step === 0) && lg.some((a) => a.late) && lg.some((a) => a.wrong.length), 'attempts logged with mode feel, bpm, step, late, wrong');
ok((await page.evaluate(() => window.__piano.data().rounds.slice(-1)[0].kind)) === 'feel', 'round stored as feel');
ok(await fits(), 'summary fits the width');
await page.evaluate(() => window.scrollTo(0, 0)); await shot('09-summary-miss');

// ---- clean round opens step 2
await page.click('[data-act="feel-start"]'); await sleep(200);
for (let n = 0; n < 30; n++) {
  f = await waitSt(['wait'], 5000);
  if (!f || !page.url().endsWith('#/feel')) break;
  await sleep(120);
  await press(f.m);
}
await sleep(1700);
const s2 = await page.evaluate(() => window.__piano.state().feelSum);
ok(s2 && s2.clean && s2.unlock === 1 && s2.up > 50 && s2.why === 'jump', 'clean fast round at 40 bpm opens step 2, the tempo jumps to his speed (0.22.3) ' + JSON.stringify(s2 && { clean: s2.clean, unlock: s2.unlock, up: s2.up, why: s2.why, miss: s2.miss }));
ok(/Step 2 is open/.test(await page.textContent('.banner')), 'verdict: Step 2 is open');
await shot('10-summary-unlock');
await page.click('[data-act="feel-back"]'); await sleep(200);
ok(/✓/.test(await page.textContent('.lstep[data-v="0"]')) && new RegExp(s2.up + ' bpm').test(await page.textContent('.lstep[data-v="0"]')), 'step 1 done, at the new tempo');
ok(await page.locator('.lstep.now[data-v="1"]').count() === 1 && (await page.locator('.lstep.sel[data-v="1"]').count()) === 1, 'step 2 now and picked');
await shot('11-setup-step2');
// step 2 drill is left hand, octave 3
await page.click('[data-act="feel-start"]'); await sleep(200);
f = await waitSt(['wait'], 9000);
ok(f.step === 1 && f.hand === 'l' && f.m >= 48 && f.m <= 59, 'step 2: octave 3, left hand ' + JSON.stringify(f));
await sleep(300); await shot('12-wait-lh');
await page.click('[data-act="feel-close"]'); await sleep(200);
ok(page.url().endsWith('#/practice'), 'Close goes back to Practice');
// Classic mode still works
await page.click('[data-p="notes.mode"][data-v="classic"]'); await sleep(150);
await page.click('[data-act="start"][data-kind="note"]'); await sleep(300);
ok(page.url().endsWith('#/train') && (await page.locator('#kbw svg').count()) === 1, 'Classic round still opens with the keyboard');
ok(!errors.length, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
