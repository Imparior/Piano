// Today, the generated session, the summary, the skill map and history (redesign stage 3, 0.19.0) with a fake Web
// MIDI piano and a synthetic learner (same shape as an export, never real data).
// Run: python3 -m http.server 8123 & node e2e/today.mjs   (SHOTS=dir saves screenshots; W, H set the size)
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const W = +(process.env.W || 832), H = +(process.env.H || 655);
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
// A synthetic learner: white keys Practiced two days ago, chords C F G with one miss, Shchedryk bars 1-4 clean twice
// with the timeline yesterday, one lesson of the old course; the white keys are due their first check today.
const fixture = () => {
  window.__fixture = () => {
    const P = window.__piano, E = P.E, now = Date.now(), DAY = 864e5, tz = new Date().getTimezoneOffset();
    const d = E.emptyData(), prog = E.emptyProgress();
    const ans = (t, key, ok, ms = 1200) => { d.log.push({ t, kind: E.kindOf(key), key, mode: 'practice', exp: [], exact: 0, ms, errs: ok ? 0 : 1, hints: 0, listens: 0, again: 0, skip: 0, first: ok ? 1 : 0, wrong: [], keys: [] }); E.recordAnswer(d.items, key, { first: ok, ms, errs: ok ? 0 : 1, hints: 0, dep: [] }, t); };
    const white = [0, 2, 4, 5, 7, 9, 11];
    let t = now - 2 * DAY;
    for (let i = 0; i < 14; i++) ans((t += 9000), 'note:' + white[i % 7], true, 1100);
    for (let i = 0; i < 12; i++) ans((t += 9000), ['chord:major:C', 'chord:major:F', 'chord:major:G'][i % 3], i !== 4, 2200);
    const song = P.allSongs().find((s) => s.id === 'shchedryk'), bars = E.bars(song);
    for (let k = 0; k < 3; k++) E.recordRun(prog, 'shchedryk', '0-4', { hands: 'B', mode: 'notes', hide: false, metro: false, loop: false, tempo: 60, bpm: 72, solidStreak: 3, keys: [], errs: k ? 0 : 2, ms: 20000, missed: [] }, now - DAY + 3600000 + k * 60000, bars);
    d.lessons.push({ t: now - 3 * DAY, n: 1, course: 1, min: 20, passed: true, done: true, ms: 1200000, blocks: [{ id: 'warm', title: 'Five-finger walk', text: 'Warm-up', res: { runs: 2, clean: 2 } }, { id: 'new', title: 'Black keys', text: 'New', res: { n: 10, ok: 9, rate: 0.9 } }] });
    E.seedSkills(d, { prog, songs: P.allSongs(), now: now - 2 * DAY + 400000, tzMin: tz });
    d.skills['kb.white'] = { s: 'P', i: now - 2 * DAY, p: now - 2 * DAY + 100000, ok: 0, c: now - 2 * DAY + 100000, d: E.dayOf(now - 2 * DAY, tz), t: now - 2 * DAY + 100000 };
    // the app's own objects take the same contents, so a save when the page unloads writes the fixture too
    const md = P.data(), mp = P.prog();
    for (const k of Object.keys(md)) delete md[k];
    for (const k of Object.keys(mp)) delete mp[k];
    Object.assign(md, d); Object.assign(mp, prog);
    E.saveData(localStorage, d);
    E.saveProgress(localStorage, prog);
  };
};
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true });
await ctx.addInitScript(fakeMidi);
await ctx.addInitScript(fixture);
await ctx.addInitScript(() => { if (!localStorage.getItem('piano.settings')) localStorage.setItem('piano.settings', JSON.stringify({ round: 10 })); });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const sleep = (ms) => page.waitForTimeout(ms);
const over = [];
const shot = async (n) => {
  const o = await page.evaluate(() => [...document.querySelectorAll('.main *, #sheet *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1 && !e.closest('.tlbox,.seg,.code,.path,.stripw'); }).length);
  if (o) over.push(n + ':' + o);
  if (shots) await page.screenshot({ path: `${shots}/${n}-${W}.png` });
};
const text = (sel) => page.evaluate((s) => (document.querySelector(s) || { innerText: '' }).innerText, sel);
const st = () => page.evaluate(() => { const S = window.__piano.state(), R = S.round; return { screen: S.screen, key: R && R.task && R.task.key, si: R && R.m.stepIndex, steps: R && R.task && R.task.steps, done: R && R.done, show: R && !!R.show, n: R && R.results.length, finished: R && R.finished }; });
const ses = () => page.evaluate(() => { const s = window.__piano.state().ses; return { on: s.on, block: s.block, wait: !!s.wait, parts: s.blocks.map((b) => b.part), run: s.blocks[s.block] && s.blocks[s.block].run && s.blocks[s.block].run.type, sheet: window.__piano.state().sheet, n: s.blocks.map((b) => b.n), ok: s.blocks.map((b) => b.ok) }; });
const tap = async (ms, hold = 50) => { await page.evaluate((a) => a.forEach((m) => __fake.on(m)), ms); await sleep(hold); await page.evaluate((a) => a.forEach((m) => __fake.off(m)), ms); await sleep(20); };
const waitFor = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(40); } return false; };
const midis = (s) => (s.exact ? s.ids : s.ids.map((pc) => 60 + pc));
const answer = async () => { const s = await st(); for (let i = s.si; i < s.steps.length; i++) { await tap(midis(s.steps[i])); await sleep(30); if ((await st()).done) break; } };
const wrong = async () => { const s = await st(); const want = new Set(midis(s.steps[s.si]).map((m) => m % 12)); const m = [61, 63, 66, 68, 70, 60, 62].find((x) => !want.has(x % 12)); await tap([m]); await sleep(40); await tap([m + 12 * 0 === m ? m : m]); };
const sp = () => page.evaluate(() => { const S = window.__piano.state(), P = S.sp, c = (P && P.o) || window.__piano.cfg().song; return P && { screen: S.screen, id: P.song.id, from: P.from, to: P.to, hands: P.hands, mode: c.mode, hide: c.hide, steps: P.steps.map((x) => x.ids), runs: P.runs, cleans: P.cleans || 0, live: P.live }; });
const playSong = async (gap, bad = false) => { const p = await sp(); let first = true; for (const ids of p.steps) { if (bad && first) { await tap([ids[0] + 1], 30); first = false; } await tap(ids, 40); await sleep(gap); } };
const go = async (name) => { await page.evaluate((n) => (location.hash = '#/' + n), name); await sleep(200); };

// ---------- first day: nothing stored yet
await page.goto(URL);
await sleep(500);
ok((await text('.top h1')) === 'Today' && (await text('#planTitle')) === 'First sounds', 'first day: Today with the plan "First sounds"');
ok(/First session · ≈20 min/i.test(await text('.blk .cap')) && /No data yet/.test(await text('.note')), 'caption and the first-day note');
let rows = await page.$$eval('#planRows .prow', (a) => a.map((x) => x.innerText.replace(/\s+/g, ' ')));
ok(rows.length >= 3 && rows.every((r) => / min$/.test(r)) && rows.some((r) => /^Piece lesson/i.test(r)) && !rows.some((r) => /^Play through/i.test(r)) && rows.every((r) => !/^Piece lesson/i.test(r) || /≈\d+ min$/.test(r)), 'plan rows (0.26.0: a piece lesson, no separate play-through): part tag, title, text, why, minutes: ' + rows.map((r) => r.slice(0, 30)).join(' | '));
ok(await page.$$eval('#planRows .wy', (a) => a.every((x) => x.textContent.length > 3)), 'every block has its why-line');
for (const n of [10, 30, 20]) {
  await page.click(`[data-p=lesLen][data-v="${n}"]`);
  await sleep(150);
  const sum = await page.$$eval('#planRows .min', (a) => a.reduce((s, x) => s + parseInt(x.textContent.replace(/[^\d]/g, '')), 0));
  ok(sum === n, n + ' min: the blocks add up to ' + sum);
}
ok(/Last session[\s\S]*Nothing yet/i.test(await text('.main')), 'Last session says nothing yet');
ok((await page.$$('.trow')).length === 6, 'Skills card: the next skill of each of the six tracks');
await shot('t01-first-day');
await page.click('.trow[data-v=rd]');
await sleep(300);
ok((await text('.top h1')) === 'Skills' && (await page.$$('.mapgrid > .blk')).length === 6, 'a track row opens the skill map with six tracks');
await shot('t02-map-first-day');

// ---------- a learner after a few days
await page.evaluate(() => window.__fixture());
await page.goto(URL + '#/home');
await page.reload();
await sleep(600);
ok(/Built from your last/i.test(await text('.blk .cap')), 'normal day: "Built from your last N days": ' + (await text('.blk .cap')));
rows = await page.$$eval('#planRows .prow', (a) => a.map((x) => x.innerText.replace(/\s+/g, ' ')));
ok(/^Review/i.test(rows[0]) && /first tries, no hints/.test(rows[0]), 'the first block is the review (first tries): ' + rows[0]);
ok(rows.some((r) => /^Check/i.test(r) && /no hints/.test(r)), 'a check without help comes before the piece (0.34.0): ' + rows.join(' / '));
ok(rows.some((r) => /^Piece lesson Shchedryk, bars 1–2/i.test(r) && /Listen, from memory/.test(r)), 'the piece block is a Shchedryk lesson: ' + rows.find((r) => /^Piece/.test(r)));
ok(/Minutes are a guide/.test(await text('.main')) && /10\s*15\s*20\s*30\s*45\s*60 min/.test(await text('.lesgo')), 'lengths 10 15 20 30 45 60, a guide: ' + (await text('.lesgo')));
const card = await text('#pieceCard');
ok(/Shchedryk/.test(card) && /Next lesson: bars 1–2 from memory/.test(card) && /Lesson: Shchedryk/.test(card) && /Bars 1–4 with the timeline · 5–69 not started/.test(card), 'piece card: next step and the bars line: ' + card.replace(/\s+/g, ' ').slice(0, 160));
ok((await page.$$('#pieceCard .bstrip i')).length === 69 && (await page.$$('#pieceCard .bstrip i.l')).length === 4 && (await page.$$('#pieceCard .bstrip i.now')).length === 1, 'bar strip: 69 bars, 4 clean with the timeline, the next one marked');
await shot('t03-today');
// Lesson: Shchedryk (0.26.0, replaces Continue the piece): the piece alone in a session of its own, Listen first
await page.click('[data-act=piece-lesson]');
await sleep(500);
let p = await sp();
let s0 = await page.evaluate(() => { const S = window.__piano.state().ses; return { on: S.on, kind: S.gen.kind, n: S.blocks.length, prep: S.blocks.length === 2 && S.blocks[0].p.part === 'tech' && S.blocks[0].p.src === 'piece', tag: /Piece lesson · ≈10 min/i.test(document.querySelector('.ses2 .tag2').textContent) }; });
ok(s0.on && s0.kind === 'piece' && (s0.n === 1 || s0.prep) && s0.tag, 'Lesson: a piece lesson of about 10 min (a 2-min prep block only when a skill of these bars is missing): ' + JSON.stringify(s0));
if (s0.prep) { await page.click('.ses2 [data-act=ses-next]'); await sleep(400); if (await page.$('#sheet [data-act=ses-cont]')) await page.click('#sheet [data-act=ses-cont]'); await sleep(900); }
p = await sp();
s0 = await page.evaluate(() => { const S = window.__piano.state().ses; return { run: S.blocks[S.block].run, lad: !!S.blocks[S.block].lad }; });
ok(s0.lad && s0.run && s0.run.listen && p.screen === 'song' && p.from === 0 && p.to === 2 && /Piece lesson · ≈10 min/i.test(await text('.ses2 .tag2')), 'its first step is Listen to bars 1–2: ' + (await text('.ses2 .tag2')) + ' ' + JSON.stringify({ screen: p.screen, from: p.from, to: p.to }));
ok(/1 · Listen: bars 1–2/.test(await text('#ladc')) && /Play again/.test(await text('#ladc')) && /I remember/.test(await text('#ladc')), 'the ladder card: steps, Listen with Play again / I remember: ' + (await text('#ladc')).replace(/\s+/g, ' ').slice(0, 120));
await shot('t03b-lesson-listen');
await page.click('.ses2 [data-act=ses-end]');
await sleep(500);
ok((await ses()).on === false, 'End before anything was played: no record, back to Today');
await go('home');

// ---------- the session
await page.click('[data-act=ses-start]');
await sleep(500);
let s = await ses();
ok(s.on && s.parts[0] === 'cold' && s.run === 'round', 'Start: block 1 is the check, a round of first tries');
ok(/^Session · ≈20 min/i.test(await text('.ses2 .tag2')) && /^\d:\d\d$/.test(await text('#sesT')) && !(await page.$('.bbar')), 'strip: session length, clock, no bottom bar');
ok(/Review|First tries/.test(await text('.ses2 .one')) && /First try of the day|first try of the day/i.test(await text('.ses2 .r2')), 'strip names the block and its why: ' + (await text('.ses2 .r2')));
await shot('t04-check');
let t = await st();
while (t.screen === 'train' && !t.finished) { await answer(); await waitFor(async () => { const x = await st(); return x.finished || x.screen !== 'train' || (x.n > t.n && !x.done); }, 3000); t = await st(); }
ok(await waitFor(async () => { const x = await ses(); return x.block > 0 || x.sheet === 'lesnext' || x.run === 'song'; }, 5000), 'the check round ends and the session moves on');
s = await ses();
if (s.run === 'song' && s.block === 0) { // a check run of a song: one run
  await playSong(60);
  await waitFor(async () => (await ses()).sheet === 'lesnext', 5000);
  s = await ses();
}
ok(s.sheet === 'lesnext' && s.n[0] > 0 && s.ok[0] === s.n[0], 'between blocks: the check counted ' + s.ok[0] + ' of ' + s.n[0] + ' first try');
let sheet = await text('#sheet');
ok(/done/i.test(sheet) && /first try|clean/.test(sheet) && /Next: /.test(sheet) && /Keep going/.test(sheet) && !/\+2 min/.test(sheet) && /End session/.test(sheet), 'sheet: result, next block with why, Keep going (no +2 / +5), End session: ' + sheet.replace(/\s+/g, ' ').slice(0, 140));
await shot('t05-between');
await page.click('[data-act=ses-cont]');
await sleep(500);
s = await ses();
ok(s.block === 1 && s.parts[1] === 'tech', 'block 2: technique');
// right and fast answers close the block early: a skill not Practiced yet when its series passed ("Series passed ·
// Practiced", 0.23.2: "Too easy" after five answers left it Introduced), a Practiced one when too easy
if (s.run === 'round') {
  for (let i = 0; i < 12 && (await ses()).sheet !== 'early'; i++) { t = await st(); if (t.screen !== 'train') break; await answer(); await waitFor(async () => { const x = await st(); return (await ses()).sheet === 'early' || (x.n > t.n && !x.done && !x.show); }, 3000); }
  ok(await waitFor(async () => (await ses()).sheet === 'early', 3000), 'series passed or too easy: the block closes early');
  sheet = await text('#sheet');
  ok(/Too easy|Series passed/i.test(sheet) && /min left go to the next block/.test(sheet) && /Keep going/.test(sheet), 'early sheet: ' + sheet.replace(/\s+/g, ' ').slice(0, 140));
  await shot('t06-early');
  const before = await page.evaluate(() => window.__piano.state().ses.blocks[2].min);
  await page.click('[data-act=ses-early]');
  await sleep(500);
  s = await ses();
  const bonus = await page.evaluate(() => window.__piano.state().ses.blocks[2].bonus);
  ok(s.block === 2 && bonus > 30000, 'Next: the next block starts and gets the minutes left: +' + Math.round(bonus / 1000) + ' s (block of ' + before + ' min)');
}
// a keyboard course block (0.33.0: black keys and the course steps open the Keys screen): a few right keys, then Next
if (s.run === 'keys') {
  ok((await st()).screen === 'keys' || (await page.evaluate(() => window.__piano.state().screen)) === 'keys', 'the keyboard block opens the course screen');
  const kt = () => page.evaluate(() => { const R = window.__piano.state().kc; return R && R.task ? { key: R.task.key, st: R.task.st, lv: R.task.lv, oct: R.task.oct } : null; });
  for (let i = 0; i < 4; i++) {
    let T = await kt();
    for (let j = 0; j < 15 && T && T.st !== 'wait'; j++) { await sleep(150); T = await kt(); }
    if (!T || T.st !== 'wait') break;
    const pc = T.key === 'kgrp:2' ? 1 : T.key === 'kgrp:3' ? 6 : T.key.startsWith('pitch:') ? null : +T.key.slice(5);
    const m = pc === null ? +T.key.slice(6) : ((T.lv === 3 && T.oct === 4 ? 3 : 4) + 1) * 12 + pc;
    await tap([m]); await sleep(1300);
  }
  ok(await page.evaluate(() => window.__piano.state().kc.res.length) >= 3, 'the keyboard block takes the answers');
}
// the daily Reading block (0.31.0): the staff course inside the session; a few answers count in the block
if (s.run === 'sread') {
  ok(['sread', 'srintro'].includes((await st()).screen), 'block 2 runs the staff course');
  for (let g = 0; g < 60 && (await st()).screen === 'srintro'; g++) { // the first explanation cards: taps and keys as asked
    const step = await page.evaluate(() => window.__piano.state().sri.step);
    if (step.seq) for (const v of step.seq) { await page.click(`[data-act="sr-tap"][data-v="${v}"]`, { force: true }); await sleep(50); }
    else if (step.tap) await page.click(`[data-act="sr-tap"][data-v="${step.tap}"]`, { force: true });
    else if (step.keys) for (const m of step.keys) { await page.evaluate((m) => { const P = window.__piano; P.note(m, true, 'midi', 70, performance.now()); P.note(m, false, 'midi', 0, performance.now() + 30); }, m); await sleep(50); }
    await sleep(1100);
  }
  for (let i = 0; i < 4; i++) {
    const t = await page.evaluate(() => { const S = window.__piano.state(); return S.screen === 'sread' && S.sr.t && S.sr.t.m; });
    if (!t) break;
    await page.evaluate((m) => { const P = window.__piano; P.note(m, true, 'midi', 70, performance.now()); P.note(m, false, 'midi', 0, performance.now() + 30); }, t);
    await sleep(1500);
  }
  const did = await page.evaluate(() => { const S = window.__piano.state(); return S.sr ? S.sr.res.length : 0; });
  ok(did >= 3 && (await ses()).n[1] === 0, 'the Reading block runs the course: ' + did + ' answers, helped ones not counted as first tries');
}
// the piece lesson (0.26.0): Listen first, then from memory; misses bring one run with the notes, never a sheet
while ((await ses()).parts[(await ses()).block] !== 'piece' && (await ses()).block < (await ses()).parts.length - 1) { await page.click('[data-act=ses-next]'); await sleep(300); if ((await ses()).sheet === 'lesnext') { await page.click('[data-act=ses-cont]'); await sleep(500); } }
s = await ses();
p = await sp();
ok(s.parts[s.block] === 'piece' && p.screen === 'song' && p.id === 'shchedryk' && p.from === 0 && p.to === 2 && p.mode === 'notes' && await page.evaluate(() => { const S = window.__piano.state().ses; return !!S.blocks[S.block].run.listen; }), 'piece lesson opens with Listen to bars 1–2 (never from memory first)');
ok(/Shchedryk lesson/.test(await text('.ses2 .one')) && /Today: bars 1–2 from memory/.test(await text('#ladc .lgoal')) && !(await page.$('.ses2 .r2')), 'strip names the lesson, its goal is on the lesson card (0.40.1): ' + (await text('.ses2 .one')) + ' / ' + (await text('#ladc .lgoal')));
await shot('t07-piece-listen');
await page.click('[data-act=lad][data-v=skip]');
ok(await waitFor(async () => { const x = await sp(); return x.mode === 'recall' && x.from === 0 && x.to === 2; }, 4000), 'I remember · skip: bars 1–2 from memory');
// time is up: nothing stops, the clock counts over and Next lights up; the step plays to its end
await page.evaluate(() => { window.__piano.state().ses.bEnd = performance.now() - 5000; });
ok(await waitFor(async () => /^\+0:0\d$/.test(await text('#sesT')), 3000) && (await ses()).sheet === null && await page.evaluate(() => document.getElementById('sesNext').classList.contains('ring')), 'time is up: +0:0x on the clock, Next lit, no sheet: ' + (await text('#sesT')));
ok(/Planned time is up: this step finishes, then From the start/.test(await text('#ladc .lwarn')) && !(await page.$('.ses2 .r2')), 'the lesson card says what finishes, once (0.40.1): ' + (await text('#ladc .lwarn')));
await shot('t07b-over');
await playSong(40, true);
await sleep(900);
await playSong(40, true);
ok(await waitFor(async () => { const x = await sp(); return x.mode === 'notes' && x.from === 0 && x.to === 2; }, 4000) && (await ses()).sheet === null, 'two misses from memory: one run with the notes, same bars, no sheet');
ok(/once with the notes/.test(await text('#ladc')) && /Two misses in a row from memory/.test(await text('#ladc')), 'the card says why: ' + (await text('#ladc')).replace(/\s+/g, ' ').slice(0, 160));
await shot('t08-notes-run');
// leave to Today: the session waits there with Resume
await go('home');
ok(/Session in progress/i.test(await text('.blk .cap')) && (await page.$('[data-act=ses-resume]')) && (await page.$('#planRows .prow.now')), 'Today during a session: in progress, Resume, the current block marked');
await shot('t09-today-in-session');
await page.click('[data-act=ses-resume]');
await sleep(400);
ok((await sp()).screen === 'song', 'Resume goes back to the block');
await page.click('.ses2 [data-act=ses-end]');
await sleep(600);
ok((await text('.top h1')).startsWith('Session · ended early'), 'End: the summary of a session ended early');
const sum = await text('.main');
ok(/Worked/i.test(sum) && /Not yet/i.test(sum) && /Next time/i.test(sum) && /Blocks/i.test(sum) && /Skills that moved/i.test(sum), 'summary: three lines, blocks, skills that moved');
ok(/not reached/.test(sum) && /first try/.test(sum), 'blocks show results and what was not reached');
await shot('t10-summary');
const rec = await page.evaluate(() => { const h = window.__piano.data().lessons; return h[h.length - 1]; });
ok(rec.course === 2 && rec.n === 0 && rec.blocks.length >= 4 && rec.blocks[0].id === 'cold' && rec.sum && rec.blocks.some((b) => b.track), 'stored: course 2 with blocks, tracks and the three lines');
await page.click('.btns [data-go=home]');
await sleep(300);
ok(/Last session · today/i.test(await text('.main')) && /Second session today/i.test(await text('.blk .cap')), 'Today after it: last session lines, second session of the day');
ok(/Done today: /.test(await text('.note')), 'second session note lists what is done today');
await shot('t11-second');

// ---------- history
await page.click('[data-go=history]');
await sleep(300);
const hist = await text('.main');
ok(/min session/.test(hist) && /Lesson 1/.test(hist) && /Old course/.test(hist), 'History: the session and the old lesson marked Old course');
await shot('t12-history');
await page.click('[data-act=hist-old]');
await sleep(250);
ok(/Old course/i.test(await text('#sheet')) && /Five-finger walk/.test(await text('#sheet')), 'old lesson opens as it was recorded');
await page.click('#sheet [data-act=sheet]');
await sleep(150);
await page.click('[data-act=hist-ses]');
await sleep(300);
ok((await text('.top h1')).startsWith('Session ·') && !(await page.$('[data-act=ses-again]')), 'a past session opens its summary (no "Another 10 min")');

// ---------- skill map
await go('skills');
ok((await page.$$('.mapgrid > .blk')).length === 6 && /step \d of 5/i.test(await text('.mapgrid .cap')), 'map: six tracks with their step');
const near = (await page.$$('.srow2')).length;
await page.click('[data-act=map-all]');
await sleep(250);
ok((await page.$$('.srow2')).length > near, 'All steps shows more: ' + near + ' → ' + (await page.$$('.srow2')).length);
await shot('t13-map-all');
await page.click('.srow2[data-v="kb.white"]');
await sleep(250);
sheet = await text('#sheet');
ok(/All white keys by name/.test(sheet) && /Introduced/.test(sheet) && /Practiced/.test(sheet) && /Retained/.test(sheet) && /Practiced when:/.test(sheet), 'skill sheet: the ladder and the control series: ' + sheet.replace(/\s+/g, ' ').slice(0, 160));
await shot('t14-skill');
await page.click('#sheet [data-act=skill-go]');
await sleep(400);
t = await st();
ok(t.screen === 'keys' && await page.evaluate(() => window.__piano.state().kc.step === 4), 'Practice now starts the drill of the skill: the keyboard course, white keys step');

ok(!over.length, 'nothing sticks out sideways' + (over.length ? ': ' + over.join(', ') : ''));
ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
