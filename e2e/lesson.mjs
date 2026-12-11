// Lesson check (0.6.0) with a fake Web MIDI piano: Today card, a whole lesson block by block (warm-up, review, new,
// weak spot, song, play), block clock and soft end, summary, next lesson, second lesson the same day (no Extra since 0.16.0), lessons list, warm-up library.
// Run: python3 -m http.server 8123 & node e2e/lesson.mjs   (SHOTS=dir saves screenshots; W, H set the size)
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


const sp = () => page.evaluate(() => { const S = window.__piano.state(), P = S.sp, c = (P && P.o) || window.__piano.cfg().song; return P && { screen: S.screen, id: P.song.id, from: P.from, to: P.to, hands: P.hands, mode: c.mode, metro: c.metro, hide: c.hide, fb: P.fb, steps: P.steps.map((x) => x.ids), runs: P.runs, cleans: P.cleans || 0 }; });
const ses = () => page.evaluate(() => { const s = window.__piano.state().ses; return { on: s.on, block: s.block, ids: s.blocks.map((b) => b.id), wait: !!s.wait, res: s.res }; });
const playSong = async (gap) => { const p = await sp(); for (const ids of p.steps) { await tap(ids, 40); await sleep(gap); } };
const nextBlock = async () => { await page.click('[data-act=ses-next]'); await sleep(200); };
const cont = async () => { await page.click('[data-act=ses-cont]'); await sleep(350); };

await page.goto(URL);
await sleep(400);
// ---- Today
ok((await page.textContent('#lesTitle')) === 'C position: finger numbers, left hand', 'Today shows lesson 1 and what is new');
let rows = await page.$$eval('.blk:first-child .rows .row', (a) => a.map((x) => x.textContent));
ok(rows.length === 6 && /^Warm-up.*Five-finger walk.*3 min$/.test(rows[0]) && /^New/.test(rows[2]) && /Find the notes C to G/.test(rows[3]) && /Shchedryk/.test(rows[4]), 'six blocks with minutes: ' + rows.map((r) => r.slice(0, 14)).join(' | '));
await shot('01-today');
await page.click('[data-p=lesLen][data-v="10"]');
await sleep(150);
rows = await page.$$eval('.blk:first-child .rows .row .t', (a) => a.map((x) => x.textContent));
ok(rows.join('|') === 'Warm-up|New|Weak spot|Song' && !/no new material/.test(await page.textContent('.blk')), '10 minutes (0.14.0): four blocks with New: ' + rows.join('|'));
await page.click('[data-p=lesLen][data-v="30"]');
await sleep(150);
ok((await page.$$eval('.blk:first-child .rows .row .num', (a) => a.reduce((n, x) => n + parseInt(x.textContent), 0))) === 30, '30 minutes add up to 30');
await page.click('[data-p=lesLen][data-v="20"]');
await sleep(150);
ok((await page.$$('[data-p=theme]')).length === 0, 'no theme switch: dark only');

// ---- block 1: warm-up
await page.click('[data-act=ses-start]');
await sleep(400);
let p = await sp(), s = await ses();
ok(p.screen === 'song' && p.id === 'wu-walk' && p.hands === 'R' && p.mode === 'notes' && p.metro === true && s.block === 0, 'block 1: warm-up Five-finger walk, right hand, Notes with the metronome');
ok((await page.textContent('.ses .path .cur')) === 'Warm-up' && /^\d:\d\d$/.test(await page.textContent('#sesT')), 'strip shows the block and its clock: ' + (await page.textContent('#sesT')));
await playSong(60);
p = await sp();
ok(/ahead of the click/.test(p.fb), 'a rushed clean round is not an error, it says: ' + p.fb);
await shot('02-warm-up');
await page.evaluate(() => { window.__piano.cfg().song.tempo['wu-walk'] = 100; });
await sleep(1900);
await playSong(560);
p = await sp();
ok(/^Even · 100 bpm/.test(p.fb), 'a round on the beat: ' + p.fb);
await nextBlock();
ok(/Warm-up done/.test(await page.textContent('#sheet')) && /Next: Review · 3 min/.test(await page.textContent('#sheet')), 'between blocks: what is done and what is next');
await shot('03-next-block');
{ // a song block can be extended too: the same bars again, runs and clean runs are kept
  const before = await sp();
  await page.click('[data-act=ses-extend][data-v="5"]');
  await sleep(350);
  const after = await sp(), left = await page.evaluate(() => window.__piano.state().ses.bEnd - performance.now());
  ok(after.screen === 'song' && after.id === 'wu-walk' && after.runs === before.runs && (await ses()).block === 0 && left > 295000, 'warm-up: +5 min goes on with the same song and keeps its runs: ' + before.runs + ' → ' + after.runs);
  await playSong(560);
  ok((await sp()).runs === before.runs + 1, 'and one more run counts');
  await nextBlock();
}
// ---- block 2: review
await cont();
let t = await st();
ok(t.screen === 'train' && t.total === 9 && (await ses()).block === 1, 'block 2: review, 9 mixed tasks');
const kinds = new Set();
for (let i = 0; i < 4; i++) { t = await st(); kinds.add(t.key.split(':')[0]); await answer(); await nextReady(t.n + 1); }
ok([...kinds].join() === 'note', 'review asks only what lesson 1 teaches (notes C to G, no intervals, no chords): ' + [...kinds].join(', '));
await shot('04-review');
// the block clock: when the time is up the lesson moves on between two tasks
await page.evaluate(() => { window.__piano.state().ses.bEnd = performance.now() - 1; });
ok(await waitFor(async () => /Time is up · Review/.test(await page.textContent('#sheet')), 4000), 'time is up: the next block is offered');
s = await ses();
ok(s.res[1] && s.res[1].n === 4 && s.res[1].ok === 4, 'review result kept: ' + JSON.stringify(s.res[1]));
{ // +2 min on the sheet: the same block goes on, the clock restarts
  const sheet = await page.textContent('#sheet');
  ok(/\+2 min/.test(sheet) && /\+5 min/.test(sheet) && /Next: New/.test(sheet) && /End lesson/.test(sheet) && /Review: notes you have learned · 4 of 4 first try/.test(sheet), 'sheet at the end of a block: +2 min, +5 min, Next, End lesson: ' + sheet.replace(/\s+/g, ' ').slice(0, 160));
  await shot('03b-time-is-up');
  await page.click('[data-act=ses-extend][data-v="2"]');
  await sleep(300);
  s = await ses();
  const left = await page.evaluate(() => window.__piano.state().ses.bEnd - performance.now());
  t = await st();
  ok(s.block === 1 && !s.wait && (await page.textContent('#sheet')).trim() === '' && left > 115000 && left <= 120000 && t.screen === 'train', 'the sheet closes, block 2 goes on with a clock of +2 min: ' + Math.round(left / 1000) + ' s');
  await answer(); await nextReady(5);
  await page.evaluate(() => { window.__piano.state().ses.bEnd = performance.now() - 1; });
  ok(await waitFor(async () => /Time is up · Review/.test(await page.textContent('#sheet')), 4000), 'time is up again');
  s = await ses();
  ok(s.res[1] && s.res[1].n === 5, 'the extended block counts one more task: ' + JSON.stringify(s.res[1]));
}
// ---- block 3: new
await cont();
p = await sp();
ok(p.screen === 'song' && p.id === 'wu-walk' && p.hands === 'L' && (await page.textContent('.ses .path .cur')) === 'New', 'block 3: the new thing of lesson 1, left hand in C position');
await playSong(60);
await shot('05-new');
await nextBlock();
// ---- block 4: weak spot
await cont();
t = await st();
ok(t.screen === 'train' && /^note:/.test(t.key) && t.total === 10, 'block 4: no statistics yet, so a round of the notes C to G, ten times: ' + t.key);
ok(/Find the notes C to G · no weak spots yet/.test(await page.textContent('.ses .sest')), 'the strip says why: ' + (await page.textContent('.ses .sest')));
await answer();
await shot('06-weak-spot');
await nextReady(1);
await answer();
await nextBlock();
s = await ses();
ok(s.res[3].n === 2 && s.res[3].ok === 2, 'weak spot result kept: ' + JSON.stringify(s.res[3]));
// ---- block 5: song, block 6: play
await cont();
p = await sp();
ok(p.id === 'shchedryk' && p.from === 0 && p.to === 4 && p.hands === 'R' && p.mode === 'notes', 'block 5: the lesson song, phrase 1, right hand, Notes');
await playSong(50);
await shot('07-song');
await nextBlock();
await cont();
p = await sp();
ok(p.id === 'wu-walk' && p.hands === 'B' && (await page.textContent('.ses [data-act=ses-next]')) === 'Finish', 'block 6: play, button says Finish');
await playSong(50);
await nextBlock();
await sleep(300);
// ---- summary
t = await st();
const rec = await page.evaluate(() => window.__piano.data().lessons);
ok(t.screen === 'lesdone' && rec.length === 1 && rec[0].n === 1 && rec[0].passed === true && rec[0].blocks.length === 6 && rec[0].course === 1 && !('extra' in rec[0]), 'lesson stored and passed, course 1, no extra field: ' + JSON.stringify(rec[0] && { n: rec[0].n, passed: rec[0].passed, done: rec[0].done }));
const sum = await page.$$eval('.sumrow', (a) => a.map((x) => x.textContent));
ok(sum.length === 3 && /^Tomorrow.*Lesson 2: C chord/.test(sum[2]), 'summary: better, still weak, tomorrow: ' + sum[2]);
await shot('08-summary');
// ---- after the lesson
await page.click('.scroll [data-go=home]');
await sleep(250);
rows = await page.$$eval('.blk:first-child .rows .row', (a) => a.map((x) => x.textContent));
ok(/^Lesson 2 of 24/.test(await page.textContent('.blk .cap')) && rows.some((r) => /^New/.test(r)) && !/Circle/.test(rows[0]) && !/Extra/.test(await page.textContent('.main')), 'second lesson of the day (0.16.0): the next lesson with its New block, no Circle warm-up, no Extra: ' + rows[0]);
await shot('09-today-second');
await page.click('.scroll [data-go=lessons]');
await sleep(200);
ok((await page.$$eval('.lcard', (a) => a.length)) === 24 && (await page.$$eval('.lcard.done', (a) => a.length)) === 1 && (await page.textContent('.lcard.now b')) === 'C chord: three keys at once', 'lessons list: 24, one done, lesson 2 is next');
await shot('10-lessons');
await page.click('.top [data-go=warmups]');
await sleep(200);
ok((await page.$$eval('.wrow', (a) => a.length)) === 12, 'warm-up library: eleven warm-ups (Waltz since 0.18.0) and the Circle progression');
await page.click('.wrow [data-act=preview]');
await sleep(200);
ok((await page.textContent('.wrow [data-act=preview]')) === 'Stop', 'Listen plays a warm-up');
await shot('11-warm-ups');
await page.click('.wrow [data-act=preview]');
await sleep(150);
await page.click('.wrow:nth-child(5) [data-act=song-open]');
await sleep(350);
p = await sp();
ok(p.id === 'wu-circle-0' && p.hands === 'B' && p.hide === false && /Am – Dm – G – C/.test(await page.textContent('.top h1')), 'Circle progression opens with hints on until it was played clean twice');
ok((await page.textContent('#phName')) === 'Chord: Am', 'the chord is named short: ' + (await page.textContent('#phName')));
ok((await page.textContent('#chln')) === 'Am = A · C · E — left hand holds A2, right hand plays C4 and E4 in turn, 8 times', 'one line says what each hand plays: ' + (await page.textContent('#chln')));
ok(!(await page.$('#path .done, #path .cur')), 'a warm-up has no ladder');
await tap([52]);
await sleep(100);
ok(/^That is E3\. Now A2 \(left hand\) \+ C4 \(right hand\)\.$/.test(await page.textContent('#sfb')), 'a wrong key in a warm-up names the keys, the hand and the finger: ' + (await page.textContent('#sfb')));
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
await page.click('.ses [data-act=ses-end]');
await sleep(300);
ok((await st()).screen === 'home' && (await page.evaluate(() => window.__piano.data().lessons.length)) === 1, 'ending a lesson before playing stores nothing');
ok(!over.length, 'nothing sticks out of the screen' + (over.length ? ': ' + over.join(', ') : ''));
ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
