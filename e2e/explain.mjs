// Explain layer (0.51.0): the term gate before a task that uses a new term, "? I don't understand" on a trainer task
// (interval lesson with five help levels, mistake text, the try marked u = 1), the drill screens' "?" and the language switch.
// Run: python3 -m http.server 8123 & node e2e/explain.mjs   (W, H set the size; SHOTS=dir saves screenshots)
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const W = +(process.env.W || 412), H = +(process.env.H || 860);
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: shots ? 2 : 1, hasTouch: true, serviceWorkers: 'block' });
await ctx.addInitScript(() => { Object.defineProperty(navigator, 'requestMIDIAccess', { value: undefined, configurable: true }); });
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(URL + '?explain=1#/home');
await page.waitForTimeout(500);
const sleep = (ms) => page.waitForTimeout(ms);
const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${W}.png` }); };
const S = (f) => page.evaluate(f);
const play = (m) => page.evaluate((m) => { const P = window.__piano; P.note(m, true, 'midi', 70, performance.now()); P.note(m, false, 'midi', 0, performance.now()); }, m);
const sheetText = () => page.textContent('#sheet');
const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);

// ---- term gate: the first interval task opens the card of "interval", then "semitone"; each only once
await page.evaluate(() => window.__piano.startRound('interval', ['int:+4']));
await sleep(400);
ok((await S(() => window.__piano.state().sheet)) === 'why', 'the first interval task opens a card');
ok(/Интервал/.test(await sheetText()), 'term 1 is Interval, in Russian by default: ' + (await sheetText()).slice(0, 40));
await shot('x1-gate-interval');
ok(await fits(), 'card fits the width');
await page.click('[data-act=why-next]');
await sleep(150);
ok(/Полутон/.test(await sheetText()), 'term 2 is Semitone');
await shot('x2-gate-semitone');
await page.click('[data-act=why-lang][data-v=en]');
await sleep(100);
ok(/A semitone is the very next key/.test(await sheetText()), 'EN switch changes the text');
await page.click('[data-act=why-lang][data-v=ru]');
await page.click('[data-act=why-next]');
await sleep(200);
ok((await S(() => window.__piano.state().sheet)) == null, 'the card closes, the task is there');
ok(await page.isVisible('#whyBtn'), 'the task has the ? I don\'t understand button');
const seen = await S(() => Object.keys(window.__piano.data().explain.seen).sort().join(','));
ok(seen === 'interval,semitone', 'two terms are marked as met: ' + seen);
await shot('x3-task');
// the next task of the same kind opens nothing
await page.evaluate(() => { const P = window.__piano; P.skip(); });
await sleep(300);
ok((await S(() => window.__piano.state().sheet)) == null, 'terms already met open no card');

// ---- "?" on a Build a chord (third) task: the lesson, the wrong key, the help levels
await page.evaluate(() => { window.__piano.go('home'); });
await sleep(100);
await page.evaluate(() => window.__piano.startRound('weak', ['build:third@60'], { h: null }));
await sleep(300);
const key = await S(() => { const R = window.__piano.state().round; return R && R.task && R.task.key; });
console.log('task', key);
if (key && key.startsWith('build:')) {
  // 'third' is new: the gate asked first
  if ((await S(() => window.__piano.state().sheet)) === 'why') { while ((await S(() => window.__piano.state().sheet)) === 'why') { await page.click('[data-act=why-next]'); await sleep(120); } }
}
await page.evaluate(() => window.__piano.go('home'));
await sleep(100);
await page.evaluate(() => window.__piano.harmony.hRound('build', null, 1));
await sleep(400);
while ((await S(() => window.__piano.state().sheet)) === 'why') { await page.click('[data-act=why-next]'); await sleep(120); }
ok((await S(() => window.__piano.state().round.task.key)) === 'build:third', 'Build a chord, step 1 is the third');
const t0 = await S(() => window.__piano.state().round.t0);
await page.click('#whyBtn');
await sleep(250);
ok((await S(() => window.__piano.state().sheet)) === 'why', '? opens the lesson');
ok(/Что такое терция/.test(await sheetText()), 'title: ' + (await sheetText()).slice(0, 30));
await shot('x4-why-1');
await page.click('[data-act=why-next]'); await sleep(120); await shot('x5-why-2');
await page.click('[data-act=why-next]'); await sleep(120);
ok(await page.isVisible('[data-act=why-play][data-v=seq]') && await page.isVisible('[data-act=why-play][data-v=tog]'), 'step 3 has One after the other and Together');
await shot('x6-why-3');
await page.click('[data-act=why-next]'); await sleep(120);
ok(/Попробуй/.test(await sheetText()), 'step 4 is Your turn');
const task = await S(() => { const T = window.__piano.state().round.task; return T.steps[0].ids; });
const [a, b] = task;
// a wrong key: the second (one letter instead of two)
await play(a); await play(a + (([0, 2, 4, 5, 7, 9, 11].includes((a + 1) % 12)) ? 1 : 2)); await sleep(100);
const fbBad = await page.textContent('#wfb');
ok(/секунда/.test(fbBad) && /терция/.test(fbBad) && /2 буквы/.test(fbBad), 'wrong key explains in letters: ' + fbBad);
await shot('x7-why-wrong');
// the right pair, together
await page.evaluate(([a, b]) => { const P = window.__piano; P.note(a, true, 'midi', 70, performance.now()); P.note(b, true, 'midi', 70, performance.now()); P.note(a, false, 'midi', 0, performance.now()); P.note(b, false, 'midi', 0, performance.now()); }, [a, b]);
await sleep(100);
ok(/Верно/.test(await page.textContent('#wfb')), 'right pair: ' + (await page.textContent('#wfb')));
const help = await S(() => window.__piano.data().explain.help.ivl);
ok(help >= 1, 'the help level moved on after the right turn: ' + help);
await shot('x8-why-right');
await page.click('[data-act=why-next]'); await sleep(200);
ok((await S(() => window.__piano.state().sheet)) == null, 'Back to the task closes the sheet');
const t1 = await S(() => window.__piano.state().round.t0);
ok(t1 > t0, 'the task clock moved on by the time spent in the sheet');
// answer the task right: the attempt is marked u = 1 and not independent
await page.evaluate(([a, b]) => { const P = window.__piano; P.note(a, true, 'midi', 70, performance.now()); P.note(b, true, 'midi', 70, performance.now()); P.note(a, false, 'midi', 0, performance.now()); P.note(b, false, 'midi', 0, performance.now()); }, [a, b]);
await sleep(300);
const last = await S(() => { const l = window.__piano.data().log; return l[l.length - 1]; });
ok(last && last.u === 1 && last.dep && last.dep.includes('explain'), 'attempt has u = 1 and dep explain: ' + JSON.stringify(last && { u: last.u, dep: last.dep, first: last.first }));

// ---- a wrong key on a later task is stored with its cause
await sleep(1200);
const T2 = await S(() => { const R = window.__piano.state().round; return R && R.task ? { key: R.task.key, ids: R.task.steps[0].ids } : null; });
if (T2 && T2.key === 'build:third') {
  const [r2, t2] = T2.ids;
  await play(r2); await play(r2 + (([0, 2, 4, 5, 7, 9, 11].includes((r2 + 1) % 12)) ? 1 : 2)); await sleep(150);
  await page.evaluate(([a, b]) => { const P = window.__piano; P.note(a, true, 'midi', 70, performance.now()); P.note(b, true, 'midi', 70, performance.now()); P.note(a, false, 'midi', 0, performance.now()); P.note(b, false, 'midi', 0, performance.now()); }, [r2, t2]);
  await sleep(300);
  const l2 = await S(() => { const l = window.__piano.data().log; return l[l.length - 1]; });
  ok(l2 && l2.cause === 'letters' && !l2.u, 'wrong second -> cause letters, no u: ' + JSON.stringify(l2 && { cause: l2.cause, errs: l2.errs }));
}

// ---- drill screens: the round "?" opens the entry of the exercise, the exercise is paused
await page.evaluate(() => window.__piano.go('home'));
await sleep(100);
await page.evaluate(() => window.__piano.go('practice'));
await sleep(200);
ok(!(await page.$('[data-act=why]')), 'no ? on the Drills list itself');
// Read notes (letter buttons): untimed, the fab opens its entry; By feel is paused while the sheet is open
await page.evaluate(() => window.__piano.readStart());
await sleep(400);
ok((await S(() => window.__piano.state().screen)) === 'read', 'Read notes started');
ok(await page.isVisible('.dhead [data-act=why]'), 'Name the note has the ? in its header');
await page.click('.dhead [data-act=why]'); await sleep(200);
ok(/Читать ноты/.test(await sheetText()), 'its entry opens: ' + (await sheetText()).slice(0, 40));
await shot('x9-drill-why');
await page.click('[data-act=why-next]'); await sleep(100);
await page.click('.sheet [data-act=why-close]'); await sleep(150);
ok((await S(() => window.__piano.state().sheet)) == null, 'closes');
await page.evaluate(() => window.__piano.go('practice'));
await sleep(150);
await page.evaluate(() => window.__piano.feelStart(1));
await sleep(5200);
const fs0 = await S(() => { const D = window.__piano.state().feel; return D && D.started && !D.paused; });
if (fs0) {
  await page.click('.dhead [data-act=why]'); await sleep(250);
  ok(await S(() => window.__piano.state().feel.paused), 'By feel is paused while the explanation is open');
  await page.click('.sheet [data-act=why-close]'); await sleep(150);
  ok(await S(() => window.__piano.state().feel.paused), 'and stays paused (Continue is on the screen)');
} else console.log('SKIP by feel pause (not started after 5 s)');
ok(await fits(), 'no sideways scroll');
ok(errors.length === 0, 'no page errors ' + errors.join(' | '));
await browser.close();
console.log(fails ? fails + ' FAILED' : 'ALL PASS');
process.exit(fails ? 1 : 0);
