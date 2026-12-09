// Lesson check (0.6.0) with a fake Web MIDI piano: Today card, a whole lesson block by block (warm-up, review, new,
// weak spot, song, play), block clock and soft end, summary, next lesson, extra lesson, lessons list, warm-up library.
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


const sp = () => page.evaluate(() => { const S = window.__piano.state(), P = S.sp, c = window.__piano.cfg().song; return P && { screen: S.screen, id: P.song.id, from: P.from, to: P.to, hands: P.hands, mode: c.mode, metro: c.metro, hide: c.hide, fb: P.fb, steps: P.steps.map((x) => x.ids), runs: P.runs, cleans: P.cleans || 0 }; });
const ses = () => page.evaluate(() => { const s = window.__piano.state().ses; return { on: s.on, block: s.block, ids: s.blocks.map((b) => b.id), wait: !!s.wait, res: s.res }; });
const playSong = async (gap) => { const p = await sp(); for (const ids of p.steps) { await tap(ids, 40); await sleep(gap); } };
const nextBlock = async () => { await page.click('[data-act=ses-next]'); await sleep(200); };
const cont = async () => { await page.click('[data-act=ses-cont]'); await sleep(350); };

await page.goto(URL);
await sleep(400);
// ---- Today
ok((await page.textContent('#lesTitle')) === 'C position: finger numbers, left hand', 'Today shows lesson 1 and what is new');
let rows = await page.$$eval('.blk:first-child .rows .row', (a) => a.map((x) => x.textContent));
ok(rows.length === 6 && /^Warm-up.*Five-finger walk.*3 min$/.test(rows[0]) && /^New/.test(rows[2]) && /Chord together: C major/.test(rows[3]) && /Shchedryk/.test(rows[4]), 'six blocks with minutes: ' + rows.map((r) => r.slice(0, 14)).join(' | '));
await shot('01-today');
await page.click('[data-p=lesLen][data-v="10"]');
await sleep(150);
rows = await page.$$eval('.blk:first-child .rows .row .t', (a) => a.map((x) => x.textContent));
ok(rows.join('|') === 'Warm-up|Weak spot|Song|Play' && /no new material/.test(await page.textContent('.blk')), '10 minutes: four blocks, no new material');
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
// ---- block 2: review
await cont();
let t = await st();
ok(t.screen === 'train' && t.total === 9 && (await ses()).block === 1, 'block 2: review, 9 mixed tasks');
const kinds = new Set();
for (let i = 0; i < 4; i++) { t = await st(); kinds.add(t.key.split(':')[0]); await answer(); await nextReady(t.n + 1); }
ok(kinds.size >= 2, 'review mixes task kinds: ' + [...kinds].join(', '));
await shot('04-review');
// the block clock: when the time is up the lesson moves on between two tasks
await page.evaluate(() => { window.__piano.state().ses.bEnd = performance.now() - 1; });
ok(await waitFor(async () => /Review done/.test(await page.textContent('#sheet')), 4000), 'time is up: the next block is offered');
s = await ses();
ok(s.res[1] && s.res[1].n === 4 && s.res[1].ok === 4, 'review result kept: ' + JSON.stringify(s.res[1]));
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
ok(t.screen === 'train' && t.key === 'chord:major:C' && t.total === 10, 'block 4: weak spot Chord together, C major, ten times');
await tap([60, 64, 67], 80);
await sleep(150);
ok(/^Together · \d+ ms/.test(await page.textContent('#tf')), 'chord in one move: ' + (await page.textContent('#tf')));
await shot('06-weak-spot');
await nextReady(2);
await page.evaluate(() => __fake.on(60)); await sleep(200); await page.evaluate(() => __fake.on(64)); await sleep(200); await page.evaluate(() => __fake.on(67)); await sleep(80);
await page.evaluate(() => [60, 64, 67].forEach((m) => __fake.off(m)));
await sleep(100);
ok(/^Key by key · \d+ ms/.test(await page.textContent('#tf')), 'chord key by key: ' + (await page.textContent('#tf')));
await nextBlock();
s = await ses();
ok(s.res[3].n === 2 && s.res[3].together === 1, 'weak spot result counts chords pressed together: ' + JSON.stringify(s.res[3]));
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
ok(t.screen === 'lesdone' && rec.length === 1 && rec[0].n === 1 && rec[0].passed === true && rec[0].blocks.length === 6, 'lesson stored and passed: ' + JSON.stringify(rec[0] && { n: rec[0].n, passed: rec[0].passed, done: rec[0].done }));
const sum = await page.$$eval('.sumrow', (a) => a.map((x) => x.textContent));
ok(sum.length === 3 && /^Tomorrow.*Lesson 2: C chord/.test(sum[2]), 'summary: better, still weak, tomorrow: ' + sum[2]);
await shot('08-summary');
// ---- after the lesson
await page.click('.scroll [data-go=home]');
await sleep(250);
rows = await page.$$eval('.blk:first-child .rows .row', (a) => a.map((x) => x.textContent));
ok(/^Extra lesson/.test(await page.textContent('.blk .cap')) && !rows.some((r) => /^New/.test(r)) && /Circle: Am – Dm – G – C/.test(rows[0]), 'second lesson of the day: no new material, Circle progression as the warm-up');
await shot('09-today-extra');
await page.click('.scroll [data-go=lessons]');
await sleep(200);
ok((await page.$$eval('.lcard', (a) => a.length)) === 24 && (await page.$$eval('.lcard.done', (a) => a.length)) === 1 && (await page.textContent('.lcard.now b')) === 'C chord: three keys at once', 'lessons list: 24, one done, lesson 2 is next');
await shot('10-lessons');
await page.click('.top [data-go=warmups]');
await sleep(200);
ok((await page.$$eval('.wrow', (a) => a.length)) === 11, 'warm-up library: ten warm-ups and the Circle progression');
await page.click('.wrow [data-act=preview]');
await sleep(200);
ok((await page.textContent('.wrow [data-act=preview]')) === 'Stop', 'Listen plays a warm-up');
await shot('11-warm-ups');
await page.click('.wrow [data-act=preview]');
await sleep(150);
await page.click('.wrow:nth-child(5) [data-act=song-open]');
await sleep(350);
p = await sp();
ok(p.id === 'wu-circle-0' && p.hands === 'B' && p.hide === true && /Am – Dm – G – C/.test(await page.textContent('.top h1')), 'Circle progression opens with hints hidden and the chord names in the title');
await shot('12-circle');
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
