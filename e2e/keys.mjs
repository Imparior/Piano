// Keyboard course (0.32.0): Practice › Notes › Learn and the Keyboard block of a Today session, played with a simulated
// piano. A new user (every key shown first, the help fades, a wrong key shows both keys), an uneven user (what he knows
// is skipped), a Today session that starts the course by itself; layout and page errors.
// Run: python3 -m http.server 8123 & node e2e/keys.mjs   (W, H set the size; SHOTS=dir saves screenshots)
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
const EMPTY = { v: 2, items: {}, rounds: [], log: [], sessions: [], lessons: [] };

async function open(data, hash = '#/practice', cfg = null) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: shots ? 2 : 1, hasTouch: true, serviceWorkers: 'block' });
  await ctx.addInitScript(({ d, c }) => {
    Object.defineProperty(navigator, 'requestMIDIAccess', { value: undefined, configurable: true });
    if (!localStorage.getItem('piano.data.v1')) localStorage.setItem('piano.data.v1', JSON.stringify(d));
    if (c && !localStorage.getItem('piano.settings')) localStorage.setItem('piano.settings', JSON.stringify(c));
  }, { d: data, c: cfg });
  const page = framed(await ctx.newPage());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL + hash);
  await page.waitForTimeout(400);
  return { ctx, page, errors };
}
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const shot = async (page, n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${W}.png` }); };
const task = (page) => page.evaluate(() => { const R = window.__piano.state().kc; return R && R.task ? { key: R.task.key, lv: R.task.lv, st: R.task.st, intro: R.task.intro, oct: R.task.oct, step: R.step, n: R.n } : null; });
// a key that answers the task (another octave than last time at level 3)
const right = (T) => {
  if (T.key.startsWith('pitch:')) return +T.key.slice(6);
  const pc = T.key === 'kgrp:2' ? 1 : T.key === 'kgrp:3' ? 6 : +T.key.slice(5);
  const o = T.lv === 3 && T.oct === 4 ? 3 : 4;
  return (o + 1) * 12 + pc;
};
const play = (page, m) => page.evaluate((m) => { const P = window.__piano; P.note(m, true, 'midi', 70, performance.now()); P.note(m, false, 'midi', 0, performance.now()); }, m);
async function answer(page, wrong = false) {
  let T = await task(page);
  for (let i = 0; i < 10 && T && T.st !== 'wait'; i++) { await page.waitForTimeout(200); T = await task(page); }
  if (!T || T.st !== 'wait') return null;
  if (wrong) await play(page, right(T) + (T.key.startsWith('kgrp') ? 1 : 2));
  await play(page, right(T));
  await page.waitForTimeout(wrong ? 1250 : 520);
  return T;
}

// ---- A: a new user, Practice › Notes › Learn ----
{
  const { ctx, page, errors } = await open(EMPTY, '#/practice', null);
  await page.evaluate(() => { const P = window.__piano; P.state().ptab = 'notes'; P.state().det = true; P.cfg().notes.mode = 'course'; P.show('practice'); });
  await page.waitForTimeout(200);
  const txt = await page.textContent('.scroll');
  ok(/Black key groups/.test(txt) && /C4 D4 E4 F4 G4/.test(txt) && /Without looking/.test(txt), 'setup lists the steps in his order');
  ok(await fits(page), 'setup fits');
  await shot(page, 'k01-setup-new');
  await page.click('[data-act="kc-start"]');
  await page.waitForTimeout(300);
  let T = await task(page);
  ok(T && T.key === 'kgrp:2' && T.lv === 1 && T.intro, 'first task: the group of two, shown');
  const lit = await page.evaluate(() => [...document.querySelectorAll('#kbw .tgt')].length);
  ok(lit === 2, 'two keys lit (' + lit + ')');
  ok(/groups of two and three/.test(await page.textContent('#tx')), 'explained in one line');
  await shot(page, 'k02-first-key');
  // a wrong key: both shown, one line why
  await play(page, 64);
  await page.waitForTimeout(100);
  const bad = await page.evaluate(() => ({ red: document.querySelectorAll('#kbw .bad').length, tgt: document.querySelectorAll('#kbw .tgt').length, fb: document.getElementById('tf').textContent }));
  ok(bad.red === 1 && bad.tgt >= 1 && /You played E4/.test(bad.fb), 'wrong key: red key, lit key, why: ' + bad.fb);
  await shot(page, 'k03-wrong');
  await play(page, 61);
  await page.waitForTimeout(1250);
  // play the step through: levels must rise, no key three times in a row
  const seen = [];
  for (let i = 0; i < 40; i++) { const t = await answer(page); if (!t) break; seen.push(t.key + '@' + t.lv); if (await page.evaluate(() => location.hash) !== '#/keys') break; }
  const keys = seen.map((s) => s.split('@')[0]);
  ok(!keys.some((k, i) => i >= 2 && k === keys[i - 1] && k === keys[i - 2]), 'never three in a row: ' + seen.join(' '));
  ok(seen.some((s) => s.endsWith('@3')) || seen.some((s) => s.endsWith('@4')), 'help faded to level 3+');
  await page.waitForTimeout(300);
  ok((await page.evaluate(() => location.hash)) === '#/keysdone', 'round summary');
  await shot(page, 'k04-summary');
  const lv = await page.evaluate(() => window.__piano.data().kc.it);
  ok(lv['kgrp:2'].lv >= 3 && lv['kgrp:3'].lv >= 2, 'levels stored: ' + JSON.stringify(lv));
  const log = await page.evaluate(() => window.__piano.data().log.filter((e) => e.mode === 'keys'));
  ok(log.length >= 12 && log.every((e) => Array.isArray(e.dep) && Number.isFinite(e.lv) && e.rd), 'every try logged with level, dep, round');
  ok(log.filter((e) => e.lv === 1).every((e) => e.dep.includes('teach')), 'shown tries are teaching, never independent');
  // Show at a later level = hint, not counted
  await page.click('[data-act="kc-start"]');
  await page.waitForTimeout(300);
  T = await task(page);
  for (let i = 0; i < 20 && T && T.lv < 2; i++) { await answer(page); T = await task(page); }
  if (T && T.lv >= 2 && T.st === 'wait') {
    await page.click('#kcshow');
    await page.waitForTimeout(80);
    await play(page, right(T));
    await page.waitForTimeout(120);
    const e = await page.evaluate(() => window.__piano.data().log.slice(-1)[0]);
    ok(e.dep.includes('hint') && e.first === 0 && e.hints === 1, 'Show: logged as hint, not a first try');
  } else ok(false, 'could not reach level 2 to test Show');
  ok(await fits(page), 'task screen fits');
  ok(!errors.length, 'no page errors (new user): ' + errors.join(' | '));
  await ctx.close();
}

// ---- B: an uneven user (C to C5 known, all white keys Practiced, B♭ seen once): the course starts at octaves 3 and 5 ----
{
  const it = {};
  const good = (k) => (it[k] = { n: 8, first: 8, err: 0, hints: 0, streak: 8, avg: 1300, last: Date.now() - 86400000, box: 3, conf: {}, ind: { n: 8, first: 8, last: Date.now() - 86400000 } });
  [0, 2, 4, 5, 7, 9, 11].forEach((pc) => good('note:' + pc));
  [60, 62, 64, 65, 67, 69, 71, 72].forEach((m) => good('pitch:' + m));
  it['note:10'] = { n: 2, first: 1, err: 1, hints: 0, streak: 1, avg: 2500, last: Date.now() - 86400000, box: 1, conf: {}, ind: { n: 2, first: 1, last: Date.now() - 86400000 } };
  const d = { ...EMPTY, items: it, skills: { 'kb.landmarks': { s: 'P', i: 1, p: Date.now() - 3 * 86400000, ok: 0, c: Date.now(), d: 0 }, 'kb.white': { s: 'P', i: 1, p: Date.now() - 2 * 86400000, ok: 0, c: Date.now(), d: 0 } } };
  const { ctx, page, errors } = await open(d, '#/practice', null);
  await page.evaluate(() => { const P = window.__piano; P.syncSk && P.syncSk(true); P.state().ptab = 'notes'; P.state().det = true; P.cfg().notes.mode = 'course'; P.show('practice'); });
  await page.waitForTimeout(200);
  const st = await page.evaluate(() => [...document.querySelectorAll('.lstep')].map((b) => b.className.replace('lstep ', '').split(' ')[0]));
  ok(st.slice(0, 5).every((x) => x === 'done') && st[5] === 'now', 'steps 1-5 done from his stats, step 6 now: ' + st.join(','));
  const sk = await page.evaluate(() => window.__piano.data().skills['kb.grp']);
  ok(sk && sk.s === 'P' && sk.by === 'place', 'black key groups placed on the map');
  await shot(page, 'k05-setup-uneven');
  await page.click('[data-act="kc-start"]');
  await page.waitForTimeout(300);
  const T = await task(page);
  ok(T && T.step === 5 && T.key === 'pitch:48' && T.lv === 1, 'starts with C3, shown: ' + JSON.stringify(T));
  // level 3 with a piano: no keys on the screen
  await page.evaluate(() => { const P = window.__piano, S = P.state(); S.midi = { ...S.midi, access: true, inputId: 'x', inputs: [{ id: 'x', name: 'FP-10', connected: true }] }; const R = S.kc; R.task.lv = 3; R.task.lit = false; P.show('keys'); });
  await page.waitForTimeout(150);
  ok(await page.evaluate(() => document.getElementById('kbblk').classList.contains('kbhide')), 'level 3 on the piano: keys hidden');
  await shot(page, 'k06-level3-hidden');
  ok(!errors.length, 'no page errors (uneven user): ' + errors.join(' | '));
  await ctx.close();
}

// ---- C: a new user's Today session runs the course in its Keyboard block ----
{
  const { ctx, page, errors } = await open(EMPTY, '#/home', { sesLen: 30, lesLen: 30 });
  const plan = await page.evaluate(() => window.__piano.todayPlan2().parts.map((p) => p.part + ':' + (p.skill || p.song || '') + ':' + ((p.drill || {}).kind || '')));
  ok(plan.some((p) => p === 'tech:kb.grp:keys'), 'the plan has the course block: ' + plan.join(' '));
  await page.evaluate(() => window.__piano.sesStart());
  await page.waitForTimeout(300);
  for (let i = 0; i < 4 && (await page.evaluate(() => location.hash)) !== '#/keys'; i++) { await page.evaluate(() => { const S = window.__piano.state(); if (S.ses.on) window.__piano.sesGo(S.ses.block + 1); }); await page.waitForTimeout(300); }
  ok((await page.evaluate(() => location.hash)) === '#/keys', 'a block opens the course screen');
  for (let i = 0; i < 6; i++) await answer(page);
  const tally = await page.evaluate(() => { const S = window.__piano.state(), b = S.ses.blocks[S.ses.block]; return { type: b.run && b.run.type, ms: b.ms, n: b.n }; });
  ok(tally.type === 'keys', 'the block run is the course');
  ok(tally.ms > 1000, 'the block clock runs on the course screen (' + Math.round(tally.ms) + ' ms)');
  ok(await page.evaluate(() => !!document.querySelector('#lhead')), 'the lesson header shown');
  await shot(page, 'k07-session');
  ok(!errors.length, 'no page errors (session): ' + errors.join(' | '));
  await ctx.close();
}

await browser.close();
console.log(fails ? fails + ' FAILED' : 'ALL PASS');
process.exit(fails ? 1 : 0);
