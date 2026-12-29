// Rhythm and Keyboard drills (0.21.0): Rhythm patterns tab, Shifts (Notes mode), Read notes answered on the piano, Notes Classic 1 min check.
// Run: python3 -m http.server 8123 & node e2e/drills.mjs   (SHOTS=dir saves screenshots; W, H, DSF set the size)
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
// Shifts step 1 already at 120 bpm (a move every second) so a whole round takes 16 s
await ctx.addInitScript(() => {
  Object.defineProperty(navigator, 'requestMIDIAccess', { value: undefined, configurable: true });
  if (!localStorage.getItem('piano.data.v1')) localStorage.setItem('piano.data.v1', JSON.stringify({ v: 2, items: {}, rounds: [], log: [], sessions: [], lessons: [], shift: { open: 1, steps: { 0: { bpm: 120, n: 2, hist: [] } } } }));
});
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const sleep = (ms) => page.waitForTimeout(ms);
const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${W}.png` }); };
const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const tap = (m) => page.evaluate((m) => { const P = window.__piano; P.note(m, true, 'midi', 70, performance.now()); P.note(m, false, 'midi', 0, performance.now() + 30); }, m);
const log = () => page.evaluate(() => window.__piano.data().log);
const KEY_RE = /^[a-z][a-z0-9]*:\S{1,60}$/;

await page.goto(URL + '#/practice');
await sleep(400);

// ---- Rhythm patterns
await page.click('[data-act="ptab"][data-v="rhythm"]'); await sleep(150);
await page.click('[data-p="rhythm.src"][data-v="basics"]'); await sleep(150); // 0.32.0: the tab opens on Course (e2e/rcourse.mjs)
ok(/Patterns/.test(await page.textContent('.scroll')) && /Metronome/.test(await page.textContent('.scroll')), 'Rhythm tab: Patterns and Metronome rows');
ok((await page.getAttribute('[data-p="rhythm.drop"][data-v="drop"]', 'aria-pressed')) === 'true', 'metronome drops out by default');
ok((await page.locator('.lstep.lock').count()) >= 4, 'later basics are locked');
ok(await fits(), 'Rhythm setup fits the width');
await shot('01-rhythm');
await page.click('[data-p="rhythm.src"][data-v="piece"]'); await sleep(150);
ok(/Quarter, 2 eighths, quarter/.test(await page.textContent('.scroll')), 'Shchedryk patterns listed by rhythm');
await shot('02-rhythm-piece');
await page.click('[data-p="rhythm.src"][data-v="basics"]'); await sleep(100);
await page.click('[data-act="rp-start"]'); await sleep(200);
ok(page.url().endsWith('#/rhy'), 'Start opens the run');
// quarters, 6 bars, played on the clicks (bar 1 = the first key, snapped to the nearest click)
const s = await page.evaluate(() => { const D = window.__piano.state().rr; return { c: D.clickT0, beat: D.beat }; });
const base = s.c + 4 * s.beat + 30;
for (let k = 0; k < 24; k++) {
  await page.evaluate(async ([at]) => { while (performance.now() < at) await new Promise((r) => setTimeout(r, 2)); window.__piano.rhyKey(-1, true, performance.now()); }, [base + k * s.beat]);
  if (k === 10) { ok((await page.locator('.rbar.quiet, .rbar.q, [class*="quiet"]').count()) > 0, 'bars 3 and 4 shown quiet'); await shot('03-rhythm-quiet'); }
  await page.evaluate(async ([at]) => { while (performance.now() < at) await new Promise((r) => setTimeout(r, 2)); window.__piano.rhyKey(-1, false, performance.now()); }, [base + k * s.beat + s.beat * 0.8]);
}
await sleep(2500);
ok(page.url().endsWith('#/rhydone'), 'run ends on the result');
const pe = (await log()).filter((e) => e.kind === 'drill' && e.key === 'pat:quarters');
ok(pe.length === 1 && pe[0].pass === 1 && pe[0].n === 24 && pe[0].ok === 24 && pe[0].drop === 1, 'pass logged as drill pat:quarters ' + JSON.stringify(pe[0] || null));
ok(/Pass/.test(await page.textContent('.banner')), 'result says Pass');
ok(/Without the click/.test(await page.textContent('.scroll')), 'drop-out block');
ok(await fits(), 'result fits the width');
await shot('04-rhythm-pass');

// ---- Shifts
await page.goto(URL + '#/practice'); await sleep(300);
await page.click('[data-act="ptab"][data-v="notes"]'); await sleep(100);
await page.click('[data-p="notes.mode"][data-v="shift"]'); await sleep(150);
ok((await page.locator('.lstep').count()) === 5 && /120 bpm now/.test(await page.textContent('.lstep.now')), 'Shifts: 5 steps, step 1 at 120 bpm');
ok(/\+10 bpm/.test(await page.textContent('.scroll')), 'tempo rule shown');
await shot('05-shift-setup');
await page.click('[data-act="sh-start"]'); await sleep(200);
ok(page.url().endsWith('#/shift'), 'Start opens Shifts');
const SH = () => page.evaluate(() => { const D = window.__piano.state().sh; return D && { st: D.st, keys: D.cur && D.cur.keys, n: D.res.length, total: D.q.length, finished: D.finished, last: D.res[D.res.length - 1] }; });
const waitSh = async (want, ms = 6000) => { const t = Date.now(); let f; while (Date.now() - t < ms) { f = await SH(); if (!f || f.finished || want.includes(f.st)) return f; await sleep(20); } return f; };
let f = await waitSh(['wait']);
ok(f && f.st === 'wait' && f.keys.length === 2, 'first move: two keys (thumb and pinky)');
ok(/Next:/.test(await page.textContent('#feel')), 'shows what comes next');
// one key too narrow
await page.evaluate(([k]) => { const P = window.__piano, t = performance.now(); P.note(k[0], true, 'midi', 70, t); P.note(k[1] - 1, true, 'midi', 70, t + 10); P.note(k[0], false, 'midi', 0, t + 400); P.note(k[1] - 1, false, 'midi', 0, t + 400); }, [f.keys]);
await sleep(450);
f = await SH(); // the bad card is short since 0.29.2 (the next move follows): read the stored result
ok(f.last && !f.last.ok && f.last.why === 'narrow', 'partial landing is a miss: one key too narrow');
await shot('06-shift-bad');
for (let n = 0; n < 20; n++) {
  f = await waitSh(['wait'], 4000);
  if (!f || f.finished || !page.url().endsWith('#/shift')) break;
  await page.evaluate(([k]) => { const P = window.__piano, t = performance.now(); for (const m of k) P.note(m, true, 'midi', 70, t); }, [f.keys]);
  await sleep(120);
  await page.evaluate(([k]) => { const P = window.__piano, t = performance.now(); for (const m of k) P.note(m, false, 'midi', 0, t); }, [f.keys]);
}
await sleep(1500);
ok(page.url().endsWith('#/shiftdone'), 'round ends on the result');
const sh = await page.evaluate(() => window.__piano.state().shSum);
ok(sh && sh.miss === 1 && sh.n === 16, 'result: 16 moves, 1 miss ' + JSON.stringify(sh && { miss: sh.miss, n: sh.n, up: sh.up, why: sh.why }));
const se = (await log()).filter((e) => e.kind === 'drill' && /^shift:/.test(e.key));
ok(se.length === 1 && se[0].bpm === 120 && se[0].n === 16 && KEY_RE.test(se[0].key), 'drill logged as shift:<step> ' + JSON.stringify(se[0] || null));
ok(await fits(), 'Shifts result fits the width');
await shot('07-shift-done');

// ---- Read notes on the piano
await page.goto(URL + '#/practice'); await sleep(300);
await page.click('[data-act="ptab"][data-v="read"]'); await sleep(150);
ok((await page.getAttribute('[data-p="read.input"][data-v="Course"]', 'aria-pressed')) === 'true', 'Read notes: the staff course by default (0.31.0)');
await page.click('[data-p="read.input"][data-v="Piano"]'); await sleep(150);
ok((await page.getAttribute('[data-p="read.input"][data-v="Piano"]', 'aria-pressed')) === 'true', 'Read notes: Piano one tap away');
ok((await page.locator('.lstep').count()) === 4, '4 steps');
await shot('08-read-setup');
await page.click('[data-act="rp2-start"]'); await sleep(300);
ok(page.url().endsWith('#/readp'), 'Start opens Read on the piano');
const RP = () => page.evaluate(() => { const R = window.__piano.state().rp2; return R && { notes: R.ph && R.ph.notes.map((n) => n.m), k: R.k, st: R.st, n: R.res.length, total: R.total, finished: R.finished }; });
let r = await RP();
ok(r.notes.length === 1 && (await page.locator('#rstaff svg.staff').count()) === 1, 'step 1: one note on one staff');
ok((await page.locator('#kbw svg').count()) === 1, 'keyboard on screen');
await tap(r.notes[0] + 2); await sleep(150);
ok(/You played/.test(await page.textContent('#rf')) && (await page.locator('#rstaff .nh.wr').count()) === 1, 'wrong key: red ghost note and it waits');
ok((await RP()).k === 0, 'wrong key does not move on');
await shot('09-read-wrong');
for (let n = 0; n < 15; n++) {
  r = await RP();
  if (!r || r.finished || !page.url().endsWith('#/readp')) break;
  if (r.st === 'done') { await sleep(1300); continue; }
  for (const m of r.notes.slice(r.k)) { await tap(m); await sleep(40); }
  await sleep(1300);
}
await sleep(600);
ok(page.url().endsWith('#/readpdone'), 'round ends on the result');
const rs = await page.evaluate(() => window.__piano.state().rpdSum);
ok(rs && rs.n === 10 && rs.first === 9, 'result: 9 of 10 first try ' + JSON.stringify(rs && { n: rs.n, first: rs.first, unlock: rs.unlock }));
ok(rs.unlock === 1 && /Step 2 is open/.test(await page.textContent('.banner')), '9 of 10 opens step 2');
ok(/played as/.test(await page.textContent('.scroll')), 'Mixed up chip');
ok((await page.evaluate(() => window.__piano.data().rounds.slice(-1)[0].kind)) === 'readp', 'round stored as readp');
await shot('10-read-done');
// step 2: phrases of two notes
await page.click('[data-act="rp2-start"][data-v="1"]'); await sleep(300);
r = await RP();
ok(r.notes.length === 2, 'step 2: two-note phrase');
await tap(r.notes[0]); await sleep(120);
ok((await page.locator('#rstaff .nh.done').count()) === 1 && (await RP()).k === 1, 'played note turns green, caret moves on');
await shot('11-read-phrase');
const pl = (await log()).filter((e) => typeof e.key === 'string' && /^(staff|phrase):/.test(e.key) && e.mode === 'readplay');
ok(pl.length >= 10 && pl.every((e) => KEY_RE.test(e.key)), 'phrase attempts logged with valid keys: ' + pl.length);
await page.click('[data-act="rp2-close"]'); await sleep(200);

// ---- Notes Classic: 1 minute check
await page.goto(URL + '#/practice'); await sleep(300);
await page.click('[data-act="ptab"][data-v="notes"]'); await sleep(100);
await page.click('[data-p="notes.mode"][data-v="classic"]'); await sleep(100);
await page.click('[data-p="notes.zone"][data-v="new"]'); await sleep(100);
await page.click('[data-p="notes.len"][data-v="1min"]'); await sleep(100);
ok(/Black keys, octaves 2 and 6/.test(await page.textContent('.scroll')), 'check card: new zones');
await shot('12-check-setup');
await page.click('[data-act="ck-start"]'); await sleep(300);
ok(page.url().endsWith('#/check') && (await page.locator('[data-act="hint"], [data-act="listen"]').count()) === 0, 'check: no Hint, no Listen');
let t = await page.evaluate(() => window.__piano.state().ck.task);
await tap(t.m - 1); await sleep(1700);
for (let i = 0; i < 4; i++) { t = await page.evaluate(() => window.__piano.state().ck.task); await tap(t.m); await sleep(450); }
await page.evaluate(() => window.__piano.ckFinish()); await sleep(300);
ok(page.url().endsWith('#/checkdone'), 'check ends on the result');
const ck = await page.evaluate(() => window.__piano.state().ckSum);
ok(ck && ck.n === 5 && ck.ok === 4, 'result: 4 of 5 first try ' + JSON.stringify(ck && { n: ck.n, ok: ck.ok }));
ok(/By zone/i.test(await page.textContent('.scroll')), 'result by zone');
ok((await page.evaluate(() => window.__piano.data().rounds.slice(-1)[0].kind)) === 'check', 'round stored as check');
await shot('13-check-done');

// ---- Export carries the new ladders
const ex = await page.evaluate(() => { const d = window.__piano.data(); return { pat: !!d.pat, shift: !!d.shift, readp: !!d.readp }; });
ok(ex.pat && ex.shift && ex.readp, 'data keeps pat, shift and readp');
ok(!errors.length, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
