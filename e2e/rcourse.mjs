// Rhythm course as lessons (0.41.0): Practice › Rhythm › Course lists the themes; a theme walks hear → which → echo →
// read → alone with presses sent at real times on the audio clock (window.__piano.rcOff), one early release, one extra
// press; the notes on screen get their colours, the lit count jumps, the result says Pass / Not yet; the theme is learned
// and the next one opens; a Today session block plays the course. Synthetic data only.
// Run: python3 -m http.server 8123 & node e2e/rcourse.mjs   (SHOTS=dir saves screenshots; W, H, DSF set the size)
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const W = +(process.env.W || 412), H = +(process.env.H || 915);
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true });
await ctx.addInitScript(() => {
  Object.defineProperty(navigator, 'requestMIDIAccess', { value: undefined, configurable: true });
  // fast tempos so a run takes seconds; the old ladder records show the move (quarters learned with the picture)
  if (!localStorage.getItem('piano.data.v1')) localStorage.setItem('piano.data.v1', JSON.stringify({ v: 2, items: {}, rounds: [], log: [], sessions: [], lessons: [],
    rc: { seeded: 1, ex: { pulse: { step: 3, learned: 5, best: 2, n: 3 }, q44: { step: 3, learned: 6, best: 2, n: 3 }, halves: { step: 3, learned: 7, best: 2, seed: 'halves', n: 0 } },
      u: { halves: { at: 0, bpm: 160 }, wholes: { at: 0, bpm: 160 } } } }));
});
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const sleep = (ms) => page.waitForTimeout(ms);
const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${W}.png` }); };
const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const rc = () => page.evaluate(() => { const R = window.__piano.state().rc; return R && { st: R.st, step: R.step, u: R.u, res: R.res && R.res.sc ? { pass: R.res.sc.pass, hit: R.res.sc.hit, total: R.res.sc.total, short: R.res.sc.short, extra: R.res.sc.extra } : R.res }; });
const waitFor = async (fn, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(60); } return false; };
const log = () => page.evaluate(() => window.__piano.data().log.filter((e) => e.key && e.key.startsWith('pat:rc.')));
const state = (id) => page.evaluate((id) => window.__piano.E.rcState(window.__piano.data(), id), id);

// Plays the run on screen: every expected note at its time + off(i) ms (plus the delay the app takes off), held hold(i)
// of its length; extra = beats where one more press goes.
async function play(off = () => 0, hold = () => 0.9, extra = [], shotAt = -1, shotName = '') {
  await waitFor(() => page.evaluate(() => { const R = window.__piano.state().rc; return R && R.st === 'run' && R.t0 != null; }), 5000);
  const R = await page.evaluate(() => { const R = window.__piano.state().rc; return { exp: R.plan.exp, beatMs: R.plan.beatMs, t0: R.t0, lat: R.lat, any: R.plan.anyKey }; });
  const evs = R.exp.map((e, i) => ({ t: e.t, d: e.d, m: e.m, off: off(i), hold: hold(i), i })).concat(extra.map((t) => ({ t, d: 0.2, m: 60, off: 0, hold: 0.5, i: -1 }))).sort((a, b) => a.t - b.t);
  for (const e of evs) {
    await page.evaluate(async ([e, R]) => {
      const P = window.__piano, at = () => P.rcOff() + R.t0 * 1000 + e.t * R.beatMs + R.lat + e.off;
      while (performance.now() < at()) await new Promise((r) => setTimeout(r, 1));
      const m = R.any ? 60 : e.m;
      P.rcKey(m, true, performance.now());
      const up = at() + e.d * R.beatMs * e.hold;
      setTimeout(() => P.rcKey(m, false, up), Math.max(0, up - performance.now()));
    }, [e, R]);
    if (e.i === shotAt) { await sleep(Math.round(R.beatMs * 0.7)); await shot(shotName); }
  }
  await waitFor(async () => { const s = await rc(); return s && (s.st === 'res' || s.st === 'done' || s.st === 'idle'); }, 20000);
}

await page.goto(URL + '#/practice');
await sleep(400);
await page.click('[data-act="ptab"][data-v="rhythm"]'); await sleep(250);
let txt = await page.textContent('.scroll');
ok(/Beat and quarter notes/.test(txt) && /Half notes/.test(txt) && /Shchedryk motif/.test(txt) && /Read rhythms/.test(txt), 'Course lists the themes');
ok((await page.getAttribute('[data-p="rhythm.src"][data-v="course"]', 'aria-pressed')) === 'true', 'Rhythm opens on Course');
ok(/Delay/.test(txt), 'Delay row kept');
const rows = await page.$$eval('.rccourse .th', (b) => b.map((x) => x.className.replace('th ', '')));
ok(rows[0] === 'done' && rows[1] === 'now' && rows[2] === 'lock', 'quarters learned (moved from the old ladder), halves now, the rest locked ' + rows.slice(0, 3));
ok(await fits(), 'course fits the width');
await shot('rc-01-course');

// ---- Half notes: hear (the halves were only moved up from Basics before: shown now from the start)
await page.click('.rccourse .th.now'); await sleep(300);
let s = await rc();
ok(s.u === 'halves' && s.step === 'hear', 'Continue opens Half notes at Hear ' + JSON.stringify(s));
ok(await page.$$eval('.rcsteps button', (b) => b.map((x) => x.textContent.slice(x.querySelector('i').textContent.length).trim()).join(',')) === 'Hear,Which,Repeat,Read,Alone', 'five step chips');
ok(await page.$$eval('#rcstaff svg.rcst', (x) => x.length) === 1 && (await page.$$eval('#rcstaff ellipse', (x) => x.length)) === 5, 'two bars of real notes on one row (5 note heads)');
txt = await page.textContent('#rcstaff');
ok(/LISTEN/.test(txt) && /–/.test(txt) && /LISTEN[\s\S]*1[\s\S]*2/.test(txt), 'counts under the notes: 1 – 2 3 – 4, app bars marked Listen');
await page.click('[data-act="rc-go"]');
await waitFor(async () => (await rc()).st === 'run', 3000);
await waitFor(() => page.evaluate(() => window.__piano.rcPos() > 1.2), 8000);
const lit1 = await page.$$eval('#rcstaff rect.lit', (x) => x.length);
const big1 = await page.textContent('#rcbig .n');
await shot('rc-02-hear-run');
await sleep(380);
const big2 = await page.textContent('#rcbig .n');
ok(lit1 === 1 && big1 !== big2, 'lit count: one digit lit, it jumps with the click (' + big1 + ' → ' + big2 + ')');
ok(await page.$$eval('#rcstaff line', (x) => x.every((l) => l.getAttribute('class') !== 'now')), 'no running line');
await waitFor(async () => (await rc()).st === 'idle' && !!(await rc()).res, 12000);
txt = await page.textContent('.rcrun');
ok(/That was two half notes, then half, quarter, quarter/.test(txt) && /Next: Which/.test(txt), 'after hearing: what it was + Next: Which');
ok((await state('halves')).done.hear > 0, 'hear done stored');

// ---- Which one: tap the right picture 3 times in a row (one wrong first)
await page.click('[data-act="rc-step"][data-v="which"]'); await sleep(500);
let W2 = await page.evaluate(() => window.__piano.state().rc.which);
ok(W2 && W2.pair.length === 2 && (await page.$$eval('.rcwhich button', (x) => x.length)) === 2, 'two pictures to choose from');
await page.click(`[data-act="rc-pick"][data-v="${1 - W2.ans}"]`); await sleep(150);
txt = await page.textContent('.rcrun');
ok(/Not this one/.test(txt) && /Play both/.test(txt), 'wrong pick: Play both offered');
await shot('rc-03-which-wrong');
for (let k = 0; k < 3; k++) {
  await page.click('[data-act="rc-wnext"]'); await sleep(200);
  W2 = await page.evaluate(() => window.__piano.state().rc.which);
  await page.click(`[data-act="rc-pick"][data-v="${W2.ans}"]`); await sleep(150);
}
ok(/Next: Repeat/.test(await page.textContent('.rcrun')) && (await state('halves')).done.which > 0, '3 right in a row: which done, Next: Repeat');

// ---- Echo: the app plays A, you A, the app B, you B
await page.click('[data-act="rc-step"][data-v="echo"]'); await sleep(200);
await page.click('[data-act="rc-go"]');
await play((i) => (i === 1 ? -40 : 15), () => 0.9, [], 1, 'rc-04-echo-run');
s = await rc();
ok(s.st === 'res' && s.res.pass && s.res.total === 5, 'echo passes ' + JSON.stringify(s));
ok(await page.$$eval('#rcstaff ellipse[fill="var(--pos)"], #rcstaff ellipse[stroke="var(--pos)"]', (x) => x.length) >= 5, 'your notes turn green');
await shot('rc-05-echo-result');

// ---- Read: one half note let go early, one extra press -> still a pass (1 short, 1 extra allowed); then alone
await page.click('[data-act="rc-step"][data-v="read"]'); await sleep(200);
await page.click('[data-act="rc-go"]');
await play(() => 0, (i) => (i === 0 ? 0.4 : 0.9), [2.5], 2, 'rc-06-read-run');
s = await rc();
ok(s.res && s.res.short === 1 && s.res.extra === 1 && s.res.pass, 'read: one early release, one extra press, still a pass ' + JSON.stringify(s));
txt = await page.textContent('.rcrun');
ok(/1 long note let go early/.test(txt) && /Details/.test(txt), 'result says it in words, ms under Details');
ok(await page.$$eval('#rcstaff .xt', (x) => x.length) === 1, 'the extra press is a red tick');
await shot('rc-07-read-result');

await page.click('[data-act="rc-step"][data-v="alone"]'); await sleep(200);
ok((await page.textContent('#rcbig .n')) === '♪' && /no lit count/.test(await page.textContent('.rchead')), 'alone: no lit count');
await page.click('[data-act="rc-go"]');
await waitFor(() => page.evaluate(() => window.__piano.rcPos() > 0.5), 8000);
ok(await page.$$eval('#rcstaff rect.lit', (x) => x.length) === 0, 'alone: no digit lights during the run');
await play(() => -30);
s = await rc();
ok(s.res && s.res.pass, 'alone passes');
ok(/Theme learned/.test(await page.textContent('.rcrun')) && (await state('halves')).learned > 0, 'theme learned, next theme opens');
await shot('rc-08-learned');
const L = await log();
ok(L.length === 3 && L.map((e) => e.step).join() === 'echo,read,alone' && L[0].dep[0] === 'teach' && L[1].dep[0] === 'hint' && !L[2].dep, 'log: echo teach, read hint, alone independent');
ok(L[1].tol === 90 || L[1].tol < 90, 'window late side ' + L[1].tol + ', early ' + L[1].tolE);

// ---- a failed alone run twice = back to read
await page.click('[data-act="rc-unit"]'); await sleep(300);
s = await rc();
ok(s.u === 'wholes' && s.step === 'hear', 'Next theme: Whole notes at Hear');
await page.click('[data-act="rc-step"][data-v="alone"]'); await sleep(150);
for (let k = 0; k < 2; k++) { await page.click('[data-act="rc-go"]'); await play(() => 260); }
s = await rc();
ok(s.res && !s.res.pass && /Not yet/.test(await page.textContent('.rcrun')), 'late runs: Not yet');
ok((await page.evaluate(() => window.__piano.E.rcStepNow(window.__piano.data(), 'wholes'))) === 'hear', 'a failed later step never moves a theme that is still at Hear');

await page.setViewportSize({ width: 884, height: 1000 }); await sleep(200);
await page.click('[data-act="rc-step"][data-v="read"]'); await sleep(250);
ok(await fits(), 'Fold width fits');
await shot('rc-09-fold');

// ---- Today: no lesson plans a rhythm block (0.78.0, the separate rhythm exercises are optional)
await page.evaluate(() => { const P = window.__piano; P.rcAct('rc-close'); });
await sleep(200);
const ses = await page.evaluate(() => { const P = window.__piano; P.sesStart(10); return P.state().ses.blocks.some((x) => x.runs && x.runs.some((r) => r.type === 'rc')); });
ok(!ses, 'a 10 min lesson has no rhythm course block');
ok(errors.length === 0, 'no page errors ' + errors.slice(0, 3).join(' | '));
await browser.close();
process.exit(fails ? 1 : 0);
