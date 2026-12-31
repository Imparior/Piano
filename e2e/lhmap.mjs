// Left hand memory (0.56.0, guided learning thread C): the position strip from the real notes of Shchedryk, the exercises
// Only the changes / What comes next / Start anywhere / Rebuild from memory answered on the (fake) piano, the three that call
// Learn and Join hands, the record data.lhm, and the way in from the song screen.
// Run: python3 -m http.server 8123 & node e2e/lhmap.mjs   (SHOTS=dir screenshots, W=width)
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const W = +(process.env.W || 412), H = +(process.env.H || 900);
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const fakeMidi = () => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: () => {} };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  window.__fake = {
    on: (m, v = 80) => input.onmidimessage && input.onmidimessage({ data: [0x90, m, v], timeStamp: performance.now() }),
    off: (m) => input.onmidimessage && input.onmidimessage({ data: [0x80, m, 0], timeStamp: performance.now() }),
  };
};
const browser = await chromium.launch();
const errors = [];
const ctx = await browser.newContext({ viewport: { width: W, height: H }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
await ctx.addInitScript(fakeMidi);
await ctx.addInitScript(() => { if (!localStorage.getItem('piano.data.v1')) localStorage.setItem('piano.data.v1', JSON.stringify({ v: 2, items: {}, rounds: [], log: [], sessions: [], lessons: [] })); });
const page = framed(await ctx.newPage());
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(URL);
await page.waitForTimeout(400);
await page.evaluate(() => window.__piano.go('home'));
await page.click('[data-go=connect]:visible');
await page.click('[data-act=midi-connect]');
await page.waitForTimeout(200);
const sleep = (ms) => page.waitForTimeout(ms);
const press = async (ids, gap = 30) => { await page.evaluate((a) => a.forEach((m) => __fake.on(m)), ids); await sleep(gap); await page.evaluate((a) => a.forEach((m) => __fake.off(m)), ids); await sleep(20); };
const L = () => page.evaluate(() => { const l = window.__piano.state().lh; if (!l) return null; const T = l.T; return { ex: l.ex, sel: l.sel, fr: l.fr, n: l.ch.length, T: T && { ex: T.ex, k: T.k, none: !!T.none, st: T.st, want: (T.want || []).map((w) => ({ bar: w.bar, keys: w.keys })), shown: T.shown && T.shown.keys, cur: T.cur && { st: T.cur.st, errs: T.cur.errs, hint: T.cur.hint, lit: T.cur.lit }, res: (T.res || []).length, learned: T.learned } }; });
const text = (id) => page.$eval('#' + id, (e) => e.textContent.trim());
const rec = () => page.evaluate(() => window.__piano.data().lhm);
const click = async (sel) => { await page.click(sel); await sleep(120); };
const wantNow = async () => { const s = await L(); return s.T.ex === 'next' ? s.T.want[0].keys : s.T.want[s.T.k].keys; };

// 1. the song screen has the button; Shchedryk bars 5-16 open the map
await page.evaluate(() => window.__piano.openSong('shchedryk', 0, 'L', { mode: 'notes', from: 4, to: 8 }));
await sleep(500);
ok(await page.$('.jnbar [data-act=lhm-open]') !== null, 'Left hand memory button on the song screen');
await click('[data-act=lhm-open]');
await sleep(300);
let s = await L();
ok(s && s.fr.from === 4 && s.fr.to === 16 && s.n === 12, 'block = bars 5-16, 12 changes: ' + JSON.stringify(s && [s.fr, s.n]));
const strip = await page.$$eval('.lhb', (b) => b.map((x) => [x.querySelector('.bn').textContent, x.querySelector('.ps').textContent, x.querySelector('.pt').textContent]));
ok(strip.length === 12 && strip[0][1] === 'G3' && strip[4][1] === 'E♭3 + G3' && strip[11][1] === 'G3 + D4' && /= bar 14/.test(strip[11][2]), 'strip shows the real positions and the repeat: ' + JSON.stringify([strip[0], strip[4], strip[11]]));
ok(/same bar through 5.16\. Only the left hand changes/.test(await page.$eval('.lhm .lhs + .meta', (e) => e.textContent)), 'the right hand note');
if (shots) await page.screenshot({ path: shots + '/lhm-next-' + W + '.png' });

// 2. What comes next on bar 13: E♭3 + C4 shown, bar 14 asked
await click('.lhb[data-v="12"]');
s = await L();
ok(s.ex === 'next' && s.T.shown.join() === '51,60' && s.T.want[0].keys.join() === '55,62' && s.T.want[0].bar === 13, 'next: bar 13 shown, bar 14 asked: ' + JSON.stringify(s.T));
ok(/Bar 13: E♭3 \+ C4/.test(await text('lhbig')) && /bar 14/.test(await text('lhs2')), 'prompt: ' + await text('lhbig') + ' / ' + await text('lhs2'));
await press([55]); // half of it: stays
s = await L();
ok(s.T.cur.st === 'wait' && s.T.cur.errs === 0, 'half a chord waits');
await press([57]); // a wrong key
s = await L();
ok(s.T.cur.errs === 1 && s.T.cur.lit && /A3 is not in it/.test(await text('lhfb')), 'a wrong key: red, answer lit, text: ' + await text('lhfb'));
if (shots) await page.screenshot({ path: shots + '/lhm-wrong-' + W + '.png' });
await page.evaluate(() => { window.__fake.on(55); window.__fake.on(62); });
await sleep(100);
await page.evaluate(() => { window.__fake.off(55); window.__fake.off(62); });
let r = await rec();
let b14 = r && r.s.shchedryk.bars['13'];
ok(b14 && b14.n === 1 && b14.ok === 0, 'not first try: asked 1, ok 0: ' + JSON.stringify(b14));
await sleep(1400);
s = await L();
ok(s.T.shown.join() !== '51,60' || s.T.want[0].bar !== 13, 'a new task came');

// 3. a clean first try counts
s = await L();
const w0 = s.T.want[0].keys;
await press(w0);
await sleep(100);
r = await rec();
const bw = r.s.shchedryk.bars[String(s.T.want[0].bar)];
ok(bw && bw.ok >= 1, 'first try right is counted: ' + JSON.stringify(bw));
await sleep(700);

// 4. Hint lights the answer and the try does not count
s = await L();
const askedBar = s.T.want[0].bar, before = (await rec()).s.shchedryk.bars[String(askedBar)] || { ok: 0, n: 0 };
await click('#lhhint');
s = await L();
ok(s.T.cur.hint && s.T.cur.lit, 'Hint: lit, counted as help');
await press(s.T.want[0].keys);
await sleep(100);
const after = (await rec()).s.shchedryk.bars[String(askedBar)];
ok(after.n === before.n + 1 && after.ok === before.ok && after.hint >= 1, 'after Hint: asked +1, ok same: ' + JSON.stringify([before, after]));
await sleep(1300);

// 5. Only the changes: the changes of bars 5-16 in order, the bar number only
await click('.lhx[data-v=chg]');
s = await L();
ok(s.T.ex === 'chg' && s.T.want.length === 12 && s.T.k === 8 && /Bar 13/.test(await text('lhbig')), 'chg starts at the bar tapped on the strip (13): ' + await text('lhbig'));
await click('.lhb[data-v="4"]');
s = await L();
ok(s.T.k === 0 && /Bar 5/.test(await text('lhbig')), 'a tap on bar 5 starts the pass there: ' + await text('lhbig'));
for (let i = 0; i < 3; i++) { await press(await wantNow()); await sleep(600); }
s = await L();
ok(s.T.k === 3 && /Bar 8/.test(await text('lhbig')), 'three right: bar 8: ' + await text('lhbig'));
await click('#lhnext');
s = await L();
ok(s.T.k === 4, 'Next skips without a record');
if (shots) await page.screenshot({ path: shots + '/lhm-chg-' + W + '.png' });

// 6. Start anywhere: four positions from a bar, nothing shown
await click('.lhx[data-v=rand]');
s = await L();
ok(s.T.ex === 'rand' && s.T.want.length === 4 && /Start at bar/.test(await text('lhbig')), 'rand: ' + await text('lhbig'));
for (let i = 0; i < 4; i++) { await press(await wantNow()); await sleep(i < 3 ? 600 : 100); }
await sleep(600);
s = await L();
ok(s.T.k === 0 && s.T.res === 0 && /Last pass: 4 of 4/.test(await text('lhfb')), 'a pass of 4 done, a new start: ' + await text('lhfb'));

// 7. Rebuild from memory: nothing shown, the result after the last position
await click('.lhx[data-v=seq]');
s = await L();
const want = s.T.want.map((w) => w.keys);
ok(s.T.ex === 'seq' && want.length >= 3 && want.length <= 6, 'seq: ' + want.length + ' positions');
for (let i = 0; i < want.length; i++) { await press(i === 1 ? [want[i][0] === 53 ? 54 : 53] : want[i]); await sleep(330); }
await sleep(400);
s = await L();
ok(s.T.st === 'result', 'the try ended after the last position');
const rows = await page.$$eval('.lhrr', (r) => r.map((x) => [x.className, x.textContent.replace(/\s+/g, ' ').trim()]));
ok(rows.length === want.length && /ok/.test(rows[0][0]) && /bad/.test(rows[1][0]) && /you played/.test(rows[1][1]), 'result: position 1 right, 2 wrong with what was played: ' + JSON.stringify(rows.slice(0, 2)));
if (shots) await page.screenshot({ path: shots + '/lhm-seq-' + W + '.png' });
await click('#lhhint'); // Again
s = await L();
ok(s.T.st === 'play', 'Again starts the same positions');
await click('#lhhint'); // Done with nothing played
s = await L();
ok(s.T.st === 'result' && s.T.res === 0, 'Done without a key ends the try, nothing played');

// 8. Whole left hand opens Learn with the left hand on the bars; Join hands steps
await click('.lhx[data-v=all]');
ok(await page.$('[data-act=lhm-open-ex]') !== null && (await page.$('#kbw')) === null, 'open exercise has no keyboard and an Open button');
await click('[data-act=lhm-open-ex]');
await sleep(500);
let P = await page.evaluate(() => { const P = window.__piano.state().sp; return { screen: window.__piano.state().screen, from: P.from, to: P.to, hands: P.hands, join: P.join || null }; });
ok(P.screen === 'song' && P.from === 4 && P.to === 16 && P.hands === 'L' && !P.join, 'Learn, left hand, bars 5-16: ' + JSON.stringify(P));
await click('[data-act=lhm-open]');
await click('.lhx[data-v=lr]');
await click('[data-act=lhm-open-ex]');
await sleep(500);
P = await page.evaluate(() => { const P = window.__piano.state().sp; return { screen: window.__piano.state().screen, hands: P.hands, join: P.join || null, jn: P.jn && P.jn.id }; });
ok(P.screen === 'song' && P.hands === 'L' && P.join === 'appR' && P.jn === 'left', 'With app right hand = Join hands step "You left + app right": ' + JSON.stringify(P));
await click('[data-act=lhm-open]');
await click('.lhx[data-v=rl]');
await click('[data-act=lhm-open-ex]');
await sleep(500);
P = await page.evaluate(() => { const P = window.__piano.state().sp; return { hands: P.hands, join: P.join || null, jn: P.jn && P.jn.id }; });
ok(P.hands === 'R' && P.join === 'appL' && P.jn === 'right', 'Right, app plays left = step "You right + app left": ' + JSON.stringify(P));

// 9. nothing about the notes moved: the record is only in data.lhm
const prog = await page.evaluate(() => window.__piano.prog().log.length);
ok(prog === 0, 'no song run was written by the helper exercises: ' + prog);
r = await rec();
ok(r.v === 1 && r.s.shchedryk.log.length >= 8 && r.s.shchedryk.ex.next && r.s.shchedryk.ex.rand && r.s.shchedryk.ex.seq, 'data.lhm has the log and per exercise counts');

ok(errors.length === 0, 'no page errors: ' + errors.slice(0, 3).join(' | '));
await browser.close();
console.log(fails ? fails + ' FAILED' : 'ALL PASS');
process.exit(fails ? 1 : 0);
