// Rhythm course (0.32.0): Practice › Rhythm › Course, the stage card, a run on the audio clock judged against the
// lane (echo, lane, click only), the result with its numbers and tip, the ladder step up and down, the log entry with
// the real errors, and a Today session block that plays the course. Presses are sent at exact times on the audio clock
// (window.__piano.rcOff), with a fake Web MIDI piano. Synthetic data only.
// Run: python3 -m http.server 8123 & node e2e/rcourse.mjs   (SHOTS=dir saves screenshots; W, H, DSF set the size)
import { createRequire } from 'module';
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
  // the first exercises at 120 bpm so a run takes seconds, not half a minute
  if (!localStorage.getItem('piano.data.v1')) localStorage.setItem('piano.data.v1', JSON.stringify({ v: 2, items: {}, rounds: [], log: [], sessions: [], lessons: [], rc: { seeded: 1, ex: { pulse: { step: 0, bpm: 120, n: 0 }, q44: { step: 0, bpm: 120, n: 0 } } } }));
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const sleep = (ms) => page.waitForTimeout(ms);
const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${W}.png` }); };
const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const screen = () => page.evaluate(() => window.__piano.state().screen);
const waitFor = async (fn, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(60); } return false; };
const log = () => page.evaluate(() => window.__piano.data().log.filter((e) => e.key && e.key.startsWith('pat:rc.')));

// Plays the run on screen: every expected note at its time + off(i) ms (minus the delay the app takes off), held hold * length.
async function play(off = () => 0, hold = 0.6, shotAt = -1) {
  await waitFor(() => page.evaluate(() => { const R = window.__piano.state().rc; return R && R.st === 'run' && R.t0 != null; }), 5000);
  const R = await page.evaluate(() => { const R = window.__piano.state().rc; return { exp: R.plan.exp, beatMs: R.plan.beatMs, t0: R.t0, lat: R.lat, any: R.plan.anyKey }; });
  for (let i = 0; i < R.exp.length; i++) {
    const e = R.exp[i], d = off(i);
    await page.evaluate(async ([e, d, R, hold]) => {
      const P = window.__piano, at = () => P.rcOff() + R.t0 * 1000 + e.t * R.beatMs + R.lat + d;
      while (performance.now() < at()) await new Promise((r) => setTimeout(r, 1));
      P.rcKey(R.any ? 60 : e.m, true, performance.now());
      const up = at() + e.d * R.beatMs * hold;
      setTimeout(() => P.rcKey(R.any ? 60 : e.m, false, up), Math.max(0, up - performance.now()));
    }, [e, d, R, hold]);
    if (i === shotAt) await shot('rc-03-run');
  }
  await waitFor(async () => (await screen()) === 'rcxdone', 15000);
}

await page.goto(URL + '#/practice');
await sleep(400);
await page.click('[data-act="ptab"][data-v="rhythm"]'); await sleep(200);
const txt = await page.textContent('.scroll');
ok(/Feel the pulse/.test(txt) && /3\/4 time/.test(txt) && /The rhythm of Shchedryk/.test(txt), 'Course lists the seven stages');
ok((await page.getAttribute('[data-p="rhythm.src"][data-v="course"]', 'aria-pressed')) === 'true', 'Rhythm opens on Course');
ok(/Delay/.test(txt), 'Delay row with Measure');
ok(await fits(), 'course fits the width');
await shot('rc-01-course');

// ---- pulse: the stage card, then repeat after the app
await page.click('[data-act="rc-start"]'); await sleep(300);
ok((await screen()) === 'rcx' && /Feel the pulse/.test(await page.textContent('#rcover')), 'Start shows the stage card first');
ok(/60 bpm = one click every second/.test(await page.textContent('#rcover')), 'stage card explains BPM');
await shot('rc-02-intro');
await page.click('[data-act="rc-go"]');
await play((i) => (i % 2 ? 25 : -25), 0.6, 2);
let L = await log();
ok(L.length === 1 && L[0].md === 'e' && L[0].pass === 1 && L[0].dep && L[0].dep[0] === 'teach', 'echo run logged, teaching ' + JSON.stringify(L[0] || null));
ok(L[0] && L[0].dev.length === 8 && L[0].dev.every((x) => x !== null && Math.abs(x) <= 60), 'real errors per note kept: ' + JSON.stringify(L[0] && L[0].dev));
ok(/Pass/.test(await page.textContent('.banner')), 'result: Pass');
const rt = await page.textContent('.scroll');
ok(/on time/.test(rt) && /average off the click/.test(rt) && /evenness/.test(rt) && /missed/.test(rt) && /extra/.test(rt), 'result shows hit rate, mean off, lean, evenness, missed, extra');
ok(/Next: With the lane/.test(await page.textContent('[data-act="rc-next"]')), 'next step offered: With the lane');
ok(await fits(), 'result fits');
await shot('rc-04-result');

// ---- lane, 180 ms late every time (answering the click): not yet, the tip says why
await page.click('[data-act="rc-next"]'); await sleep(300);
ok(await page.evaluate(() => window.__piano.state().rc.plan.mode === 'lane'), 'lane run');
await play(() => 180);
L = await log();
ok(L[1] && L[1].pass === 0 && L[1].ok === 0 && L[1].miss === 0 && L[1].extra === 0, 'late presses judged late, not missed + extra ' + JSON.stringify(L[1] && { ok: L[1].ok, miss: L[1].miss, extra: L[1].extra, bias: L[1].bias }));
ok(/after the click/.test(await page.textContent('.scroll')), 'tip: you land after the click');
await shot('rc-05-late');
// a second failed run: one step back (more help)
await page.click('[data-act="rc-next"]'); await sleep(300);
await play(() => 200);
ok(/Back to: Repeat after the app/.test(await page.textContent('.banner')), 'two failed runs: one step back');
ok(await page.evaluate(() => window.__piano.E.rcState(window.__piano.data(), 'pulse').step === 0), 'ladder at step 0 again');

// ---- click only: nothing ahead on the lane
await page.evaluate(() => { const d = window.__piano.data(); d.rc.ex.pulse.step = 2; });
await page.click('[data-act="rc-back"]'); await sleep(200);
await page.click('[data-act="rc-start"]'); await sleep(300);
// 0.40.1 (Viktor 2026-12-13): never a blank lane and "play": a card with the pattern and Listen comes first
ok(await page.evaluate(() => window.__piano.state().rc.st === 'show') && !!(await page.$('#rcover .rcpat')) && /press on 1 2 3 4/.test(await page.textContent('#rcover')), 'click only: the pattern card comes first');
await shot('rc-05a-show');
await page.click('[data-act="rc-hear"]'); await sleep(200);
ok(await page.evaluate(() => window.__piano.state().rc.listen), 'Listen first plays the pattern');
await waitFor(() => page.evaluate(() => window.__piano.state().rc.st === 'heard'), 20000);
ok(/click only/.test(await page.textContent('#rcover')), 'after listening: your turn, click only');
await page.click('[data-act="rc-go"]'); await sleep(200);
ok(await page.evaluate(() => window.__piano.state().rc.plan.mode === 'sound') && /Nothing moves/.test(await page.textContent('.rcrun')) && /Play this:.*press on 1 2 3 4/.test(await page.textContent('#rcsay')), 'click only: the pattern stays on screen with what to press');
const lit = await page.evaluate(() => { const c = document.getElementById('rclane'), g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n; });
ok(lit > 500, 'click only: the lane is not blank (' + lit + ' px drawn)');
await play(() => -20, 0.6, 2);
ok(/Learned/.test(await page.textContent('.banner')) && /Next exercise/.test(await page.textContent('[data-act="rc-next"]')), 'pass at click only = learned, next exercise');
await shot('rc-06-learned');

// ---- Today: a session always has a Rhythm block that runs the course
const plan = await page.evaluate(() => window.__piano.todayPlan2());
const rh = plan.parts.filter((p) => p.part === 'tech' && p.track === 'rh');
ok(rh.length >= 1 && rh[0].drill.kind === 'rcourse', 'Today plan has a Rhythm course block ' + JSON.stringify(plan.parts.map((p) => [p.part, p.skill, p.min])));
await page.evaluate(() => {
  const P = window.__piano, S = P.state(), E = P.E, data = P.data(), songs = P.allSongs();
  const parts = [{ part: 'tech', min: 4, track: 'rh', skill: 'rh.quarters', title: 'Quarter and half notes', drill: { kind: 'rcourse', tags: ['quarters'] }, src: 'rhythm', why: 'Rhythm comes in every session' }];
  P.sesStart();
  const rows = E.planRows({ parts }, { songs, data });
  S.ses.gen = { ...S.ses.gen, parts };
  S.ses.blocks = parts.map((p, i) => ({ ...rows[i], p, runs: E.partRuns(p, { data, songs }), ri: -1, run: null, ms: 0, n: 0, ok: 0, res: [], adj: '', bonus: 0, closed: '', steps: [] }));
  S.ses.replanned = true;
  P.sesGo(0);
});
await sleep(400);
ok((await screen()) === 'rcx' && await page.evaluate(() => window.__piano.state().rc.plan.ex === 'q44'), 'session block starts the next exercise of the course (q44)');
ok(!!(await page.$('.ses2')), 'session strip on the trainer');
if (await page.evaluate(() => window.__piano.state().rc.st === 'intro')) { await shot('rc-07-ses-intro'); await page.click('[data-act="rc-go"]'); }
await play(() => 10);
ok((await screen()) === 'rcxdone' && /Continue/.test(await page.textContent('[data-act="rc-next"]')), 'session run ends on the result with Continue');
await page.click('[data-act="rc-next"]'); await sleep(500);
const b = await page.evaluate(() => { const s = window.__piano.state().ses, b = s.blocks[0]; return { n: b.n, ok: b.ok, ri: b.ri, type: b.run && b.run.type, scr: window.__piano.state().screen }; });
ok(b.n === 1 && b.ok === 1 && b.ri === 1 && b.type === 'rc' && b.scr === 'rcx', 'Continue counts the run and starts the next one ' + JSON.stringify(b));
await shot('rc-08-ses-next');

// ---- Viktor's case: halves moved up from Basics (seeded) in a Today block: first the lane, never by ear
await page.evaluate(() => { const d = window.__piano.data(); d.rc.ex.halves = { step: 3, bpm: 120, n: 0, pass: 0, fail: 0, best: 2, learned: 1, t: 0, seed: 'halves' }; });
await page.evaluate(() => window.__piano.rcStart('halves', {}));
await sleep(300);
if (await page.evaluate(() => window.__piano.state().rc.st === 'intro')) await page.click('[data-act="rc-go"]');
await sleep(200);
ok(await page.evaluate(() => { const R = window.__piano.state().rc; return R.plan.mode === 'lane' && R.st === 'run'; }), 'seeded halves: first run is with the lane, not by ear');
await shot('rc-09-halves-lane');
await play(() => 0, 0.95);
ok(await page.evaluate(() => { const s = window.__piano.E.rcState(window.__piano.data(), 'halves'); return s.step === 3 && !!s.seen; }), 'passed with the picture: back to its step, now shown');
await page.evaluate(() => window.__piano.rcStart('halves', {}));
await sleep(300);
ok(await page.evaluate(() => { const R = window.__piano.state().rc; return R.plan.mode === 'sound' && R.st === 'show'; }) && /hold 2/.test(await page.textContent('#rcover')) && /press on 1 and hold 2 beats/.test(await page.textContent('#rcover')), 'then click only, after the card with press and hold shapes');
await shot('rc-10-halves-show');

ok(!errors.length, 'no page errors ' + errors.join(' | '));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
