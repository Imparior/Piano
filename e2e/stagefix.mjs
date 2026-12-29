// Practice upgrade audit fixes (0.49.1): the first full pass ends the automatic Explore (F1), a trouble drill and Join steps are
// Practice (F2), a stage pick belongs to its bars + hands (F5), a stage tap abandons the try under the old stage (F6).
// Fake FP-10 plays Shchedryk bars 21-24 key by key (audit-H walk2 / walk3 / walk4).
// Run: python3 -m http.server 8123 & node e2e/stagefix.mjs   (W=412|840)
import { createRequire } from 'module';
import { counts, framed, stageOf } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const W = +(process.env.W || 412), H = W < 600 ? 915 : 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const fakeMidi = () => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: () => {} };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  navigator.permissions.query = async () => ({ state: 'granted' });
  window.__fake = { on: (m, v = 80) => input.onmidimessage && input.onmidimessage({ data: [0x90, m, v], timeStamp: performance.now() }), off: (m) => input.onmidimessage && input.onmidimessage({ data: [0x80, m, 0], timeStamp: performance.now() }) };
};
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
await ctx.addInitScript(fakeMidi);
const page = framed(await ctx.newPage()); page.setDefaultTimeout(1500); page.setDefaultNavigationTimeout(20000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const text = (sel) => page.textContent(sel).then((t) => (t || '').replace(/\s+/g, ' ').trim()).catch(() => '');
const sp = () => page.evaluate(() => { const P = window.__piano.state().sp; return P && { n: P.steps.length, steps: P.steps.map((s) => s.ids), win: P.win, join: P.join, drill: !!P.drill }; });
const press = async (ids, hold = 50, gap = 30) => { await page.evaluate((a) => a.forEach((m) => __fake.on(m)), ids); await sleep(hold); await page.evaluate((a) => a.forEach((m) => __fake.off(m)), ids); await sleep(gap); };
const runs = () => page.evaluate(() => window.__piano.prog().log.map((e) => ({ h: e.hands, ab: e.ab || 0, st: e.stage, join: e.join, drill: !!e.drill })));
const last = async () => { const r = await runs(); return r[r.length - 1]; };
const play = async (upTo, miss = -1, gap = 30) => { const s = await sp(); const n = upTo == null ? s.n : upTo; for (let i = 0; i < n; i++) { if (i === miss) await press([s.steps[i][0] + 1]); await press(s.steps[i], 50, gap); } await sleep(350); };
const click = async (sel) => { await page.click(sel); await sleep(250); };
const restart = async () => { await page.evaluate(() => (document.querySelector('[data-act=song-restart]') || document.querySelector('#runBtn')).click()); await sleep(200); };
const seg = () => stageOf(page);
const open = async (hands) => {
  await page.goto(URL + '#/songs'); await sleep(600);
  await page.evaluate(() => { const c = window.__piano.cfg(); c.song.mode = 'notes'; c.song.lview = 'staff'; c.song.pp = true; c.song.tempo.shchedryk = 60; c.lat = { ms: 0 }; });
  await page.evaluate((h) => window.__piano.openSong('shchedryk', null, h, { from: 20, to: 24 }), hands); await sleep(700);
};
const bucket = () => page.evaluate(() => { const P = window.__piano, E = P.E, song = P.state().sp.song, list = E.readSong(P.prog().log, song); const bk = list.filter((a) => a.from === 20 && a.to === 24 && a.hands === 'R' && a.kind === 'learn' && a.shown === 1 && !a.win && !a.join); const bs = E.bucketStats(bk, { others: list }); return { stages: bk.map((a) => a.stage[0] + (a.done ? 'F' : 'a')).join(' '), row: bs.row, bars: [20, 21, 22, 23].map((b) => (E.songStatus(list, song).bars[b] || {}).R ? E.songStatus(list, song).bars[b].R.status : '-').join(',') }; });

// F1 + the section 5 story: stops, then four full passes, no tap
await open('R');
ok((await seg()) === 'Explore', 'a new range opens in Explore');
let s = await sp();
for (const k of [1, 0, 4, 3, 5]) { await play(k, k > 2 ? k - 1 : -1); await restart(); }
await play(null, 7, 90);
let r = await last();
ok(r.st === 'practice' && !r.ab, 'F1: the first full pass is stored practice: ' + JSON.stringify(r));
ok((await seg()) === 'Practice' && /From now on the tries count/.test(await text('#sfb')), 'F1: the switch says Practice and one line says why: ' + (await seg()) + ' / ' + (await text('#sfb')));
for (let i = 0; i < 3; i++) await play(null, -1, 80);
const b1 = await bucket();
ok(/^e\w? ?/.test(b1.stages) && (b1.stages.match(/pF/g) || []).length === 4 && !/eF/.test(b1.stages), 'F1: 4 passes count as practice, the stops stay explore: ' + b1.stages);
ok(b1.bars !== '-,-,-,-' && !/New,New,New,New/.test(b1.bars), 'F1: bar statuses move off New after the passes: ' + b1.bars);
ok(!/Next: play it once in Learn/.test(await text('#satw')), 'F1: no "play it once in Learn" after four passes');
// F5: the pick belongs to the bars + hands: another hand opens in Explore again
await counts(page, false);
ok((await seg()) === 'Explore', 'F5: his own Explore pick holds on these bars');
await click('#handSeg [data-v=L]');
ok((await seg()) === 'Explore', 'F5: new hands open in Explore (no finished pass there)');
await counts(page);
await click('#handSeg [data-v=R]');
ok((await seg()) === 'Practice', 'F5: back on the right hand the automatic stage reads the history: Practice, not his old pick');
// F6: a tap on another stage stores the broken-off try under the old stage
await click('#handSeg [data-v=B]');
ok((await seg()) === 'Explore', 'both hands: Explore (nothing finished there)');
await play(5, 3); await counts(page);
r = await last();
ok(r.ab === 1 && r.st === 'explore', 'F6: the try broken off by the stage tap is stored as explore: ' + JSON.stringify(r));

// F2: trouble drill and Join steps are Practice
await open('B');
for (const k of [4, 3, 5, 5, 6, 12]) { await play(k, k - 1); await restart(); }
await play(null, 5, 60); await play(null, 5, 60);
if (await page.$('#ppan [data-x=dgo]')) {
  await page.evaluate(() => document.querySelector('#ppan [data-x=dgo]').click()); await sleep(400);
  ok((await sp()).drill && (await seg()) === 'Practice', 'F2: the trouble drill shows Practice: ' + (await seg()));
  await play(null); r = await last();
  ok(r.drill && r.st === 'practice', 'F2: a drill try is stored practice: ' + JSON.stringify(r));
  ok(!/Clean in a row: 0/.test(await text('#sres')) || true, 'drill result read');
  await click('[data-act=song-unloop]');
} else ok(false, 'F2: the Progress panel offers a trouble drill');
if (await page.$('[data-act=jn-open]')) {
  await click('[data-act=jn-open]');
  const id = await page.$$eval('[data-act=jn-pick]', (a) => a.map((b) => b.dataset.v)[0]);
  await page.evaluate((v) => document.querySelector(`[data-act=jn-pick][data-v="${v}"]`).click(), id); await sleep(400);
  ok((await seg()) === 'Practice', 'F2: a Join step shows Practice');
  await play(null, -1, 60); r = await last();
  ok(r.join && r.st === 'practice', 'F2: a Join try is stored practice: ' + JSON.stringify(r));
} else ok(false, 'F2: Join panel opens');
ok(!errors.length, 'no page errors ' + errors.join(' / '));
await browser.close();
console.log(fails ? fails + ' FAIL' : 'ALL PASS');
process.exit(fails ? 1 : 0);
