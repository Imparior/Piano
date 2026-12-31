// Guided Learning (0.52.0, thread E): Start Learning on the Songs list and Today, the start screen (map, length, type,
// plan), a sitting on the song screen (Listen, Understand, hands apart with a waiting wrong key, one clean run moves
// on, three failed ones bring an offer), the More sheet (+5, Finish now), the summary, data.guide and run fields g / src.
// Run: python3 -m http.server 8123 & node e2e/guided.mjs   (SHOTS=dir screenshots, W=width)
import { pickSong, songMore } from './ui.mjs';
import { createRequire } from 'module';
import { framed, onward } from './ui.mjs';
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
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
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
const sp = () => page.evaluate(() => { const P = window.__piano.state().sp; return P && { idx: P.idx, n: P.steps.length, ids: P.steps[P.idx] && P.steps[P.idx].ids, from: P.from, to: P.to, hands: P.hands, done: P.m && P.m.done, live: P.live, gd: P.gd, gstage: P.gstage, mode: window.__piano.cfg && (P.o ? P.o.mode : null) }; });
const gd = () => page.evaluate(() => { const G = window.__piano.gd(); return G && { si: G.si, steps: G.steps && G.steps.map((s) => s.id + ':' + s.mode + ':' + s.hands + ':' + s.from + '-' + s.to), kind: G.blk && G.blk.kind, offer: G.offer, minutes: G.minutes, over: G.over, done: G.done.map((d) => d.kind + ':' + d.end), tries: G.tries.length }; });
const press = async (ids, gap = 40) => { await page.evaluate((a) => a.forEach((m) => __fake.on(m)), ids); await sleep(gap); await page.evaluate((a) => a.forEach((m) => __fake.off(m)), ids); await sleep(30); };
const playRun = async ({ gap = 120, wrongAt = -1, stopAt = -1 } = {}) => {
  await sleep(300);
  for (let k = 0; k < 120; k++) {
    const s = await sp();
    if (k === 0 && s && s.done) { await page.click('#runBtn'); await sleep(300); continue; } // a run with wrong keys stays on screen until Restart
    if (!s || !s.ids || s.done) break;
    if (k === wrongAt) await press([s.ids[0] + 1 === 61 ? 63 : s.ids[0] + 1]);
    if (k === stopAt) await sleep(2000);
    await press(s.ids); await sleep(gap);
  }
  await sleep(700);
};
const click = async (sel) => { await page.click(sel); await sleep(150); };
const text = (sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);

// 1. Songs list: Start Learning on the piece opens the start screen
await page.evaluate(() => window.__piano.go('songs'));
await sleep(300);
await pickSong(page, 'shchedryk');
ok(!!(await page.$('[data-act=gd][data-x=start][data-v=shchedryk]')), 'Songs: Start lesson on Shchedryk');
await songMore(page, 'shchedryk');
const btn = await page.$('#sheet [data-act=gd][data-x=open][data-v=shchedryk]');
ok(!!btn, 'Songs: the lesson plan of Shchedryk in its ⋯');
await btn.click(); await sleep(300);
ok(await page.evaluate(() => window.__piano.state().screen) === 'guide', 'start screen opens');
const cells = await page.$$eval('.gmap i', (x) => x.length);
ok(cells === 69, 'bar map has 69 bars: ' + cells);
let rows = await page.$$eval('#gplan .row', (x) => x.map((r) => r.textContent.replace(/\s+/g, ' ').trim()));
ok(rows.length >= 1 && /^1 ?New: bars 1–4/.test(rows[0]), 'first plan on an empty history starts with new material: ' + JSON.stringify(rows));
ok(await page.$('[data-act=gd][data-x=len][aria-pressed=true][data-v="30"]') !== null, 'default length 30');
if (shots) await page.screenshot({ path: shots + '/guide-start-' + W + '.png' });
await click('[data-act=gd][data-x=len][data-v="5"]');
rows = await page.$$eval('#gplan .row', (x) => x.length);
ok(rows === 1, '5 min: one goal: ' + rows);
await click('[data-act=gd][data-x=type][data-v=light]');
const empty = await text('#gplan');
ok(/plays only what you know/.test(empty || ''), 'Easy on an empty history: nothing to plan, says why');
ok(await page.$('[data-act=gd][data-x=start][disabled]') !== null, 'Start is off when nothing is planned');
await click('[data-act=gd][data-x=type][data-v=normal]');
await click('[data-act=gd][data-x=len][data-v="10"]');
ok(await page.evaluate(() => JSON.stringify(window.__piano.cfg().guide)) === '{"len":10,"type":"normal"}', 'last choice kept in settings');

// 2. Start: the song screen with the sitting card, step Listen
await click('[data-act=gd][data-x=start]');
await sleep(400);
let g = await gd();
ok(g && g.kind === 'new' && /^listen/.test(g.steps[0]), 'sitting starts with the new fragment, Listen first: ' + JSON.stringify(g && g.steps));
ok(await page.$('#lhead') !== null && /^New: bars 1–4/.test(await text('#lesTitle')) && await page.$('.fhead, .fsub') === null, 'one header on the song screen, it names the task: ' + await text('#lesTitle'));
ok(await page.$('.songsc.inles') !== null, 'mode / bars / hands row folded during the sitting');
ok(await page.$('.top .gltop') === null, 'no Start Learning button during a sitting');
await click('#nxd [data-x=got]');
await sleep(1500);
g = await gd();
if (/^understand/.test(g.steps[g.si])) {
  const und = await text('#lund');
  ok(und && /hand/i.test(und), 'Understand card shows what the hands do: ' + und);
  if (shots) await page.screenshot({ path: shots + '/guide-understand-' + W + '.png' });
  await click('#nxd [data-x=got]');
  await sleep(1500);
  g = await gd();
}
ok(/^B:notes:B:0-4/.test(g.steps[g.si]) && !g.steps.some((x) => /^[RL]:/.test(x)), 'bars 1-4 (left hand rests): one step with the notes, stored as both hands: ' + g.steps[g.si]);
ok(/^Right hand/i.test(await text('#lesGoal') || ''), 'the header says Right hand: ' + await text('#lesGoal'));
ok(await page.$('.top .gltop') === null, 'still no Start Learning button in the top bar');
let s = await sp();
ok(s.gd === 'new' && s.gstage === 'explore', 'run in Explore, guided kind new: ' + JSON.stringify([s.gd, s.gstage]));
// a wrong key waits on a new fragment's first passes
await sleep(300);
s = await sp();
await press([s.ids[0] + 2]);
await sleep(200);
const s2 = await sp();
ok(s2.idx === s.idx, 'a wrong key holds the note (wait): idx ' + s.idx + ' -> ' + s2.idx);
// finish this run (with the error) and two more failing ones: an offer
const dbg = () => page.evaluate(() => { const P = window.__piano.state().sp, G = window.__piano.gd(); return JSON.stringify({ runs: P.runs, cleans: P.cleans, rlog: P.rlog, idx: P.idx, live: P.live, r0: G.r0, seen: G.seen, tries: G.tries }); });
await playRun();
if (process.env.DBG) console.log(await dbg());
await playRun({ wrongAt: 2 });
if (process.env.DBG) console.log(await dbg());
await playRun({ wrongAt: 2 });
if (process.env.DBG) console.log(await dbg());
// 0.101.0: after three the app itself cuts to the 1-2 bars that stop him; back on the whole step, three more bring the offer
ok(await page.$('#gdNext .run') !== null && /stops you, only bars? \d/.test(await text('#sfb')), 'it says which bars stop him, the button fills: ' + await text('#sfb'));
await sleep(3400); // goes on by itself
g = await gd(); s = await sp();
ok(!g.offer && s.to - s.from <= 2 && await page.$('#gdWhole') !== null, 'three failed runs: the app cuts to 1-2 bars itself: ' + JSON.stringify([s.from, s.to, g.offer]));
await click('#gdWhole'); await sleep(700);
s = await sp();
ok(s.from === 0 && s.to === 4, 'Whole again: bars 1-4: ' + JSON.stringify([s.from, s.to]));
for (let i = 0; i < 3; i++) await playRun({ wrongAt: 2 });
g = await gd();
ok(g.offer && g.offer.includes('smaller') && !g.offer.includes('hands'), 'three more failed runs: no second cut, one offer line: ' + JSON.stringify(g.offer) + ' tries ' + g.tries);
ok(await page.$('#lesBtns [data-x=offer][data-v=smaller]') !== null && /Make it easier\?/.test(await text('#sfb')), 'the line under the notes offers an easier step: ' + await text('#sfb'));
if (shots) { await page.evaluate(() => document.querySelectorAll('.scroll').forEach((e) => e.scrollTo(0, 0))); await page.screenshot({ path: shots + '/guide-offer-' + W + '.png' }); }
await click('#lesBtns [data-x=offer][data-v=smaller]');
await sleep(500);
g = await gd();
s = await sp();
ok(s.from === 0 && s.to === 2, 'smaller piece: bars 1-2 now: ' + JSON.stringify([s.from, s.to]));
// one clean run passes a step (0.76.0): bars 1-2, bars 3-4, then the whole step, then memory
await playRun();
await onward(page);
g = await gd();
s = await sp();
ok(s.from === 2 && s.to === 4, 'then bars 3-4: ' + JSON.stringify([s.from, s.to, g.steps[g.si]]));
await playRun();
await onward(page);
s = await sp();
ok(s.from === 0 && s.to === 4 && s.hands === 'B', 'then the whole step again: ' + JSON.stringify([s.from, s.to, s.hands]));
ok(/One clean try without stops/.test(await text('#lesGoal') || ''), 'the header says one clean run without stops is enough');
ok(await page.$('#gdMem') === null, 'no From memory button before these bars were played');
// 0.100.0: a run with a stop does not pass; the card says why
await playRun({ stopAt: 3 });
g = await gd();
ok(/^B:notes:B:0-4/.test(g.steps[g.si]) && g.kind === 'new', 'a run with a stop keeps the step: ' + g.steps[g.si]);
ok(/stop/i.test(await text('#sfb') || ''), 'and says why: ' + await text('#sfb'));
await playRun();
await onward(page);
g = await gd(); s = await sp();
// 0.100.0: from memory never opens by itself, the lesson goes on to new bars
ok(g.kind === 'new' && !g.steps.some((x) => /^memory/.test(x)) && /:4-8/.test(g.steps[g.si]), 'even clean run: on to new bars, no Memory step: ' + JSON.stringify(g.steps));
ok(/From memory, bars 1–4/.test(await text('#gdMem') || ''), '⋯ This step offers From memory for the bars just played');
for (let k = 0; k < 3 && /^(listen|understand)/.test((await gd()).steps[(await gd()).si]); k++) { await click('#nxd [data-x=got]'); await sleep(1600); }
g = await gd();
ok(/^R:notes:R:4-8/.test(g.steps[g.si]), 'bars 5-8: right hand step: ' + g.steps[g.si]);
// his case of Dec 26: the step asks one hand, he picks another at the top and plays clean
await page.evaluate(() => document.querySelector('#handSeg button.hB').click()); // folded on a phone during a sitting, in the header on the wide Fold
await sleep(400);
await playRun();
await onward(page);
g = await gd();
ok(/^R:notes:R:4-8/.test(g.steps[g.si]), 'a run with other hands does not pass the step: ' + g.steps[g.si]);
ok(/Played with both hands, this step is right hand: not counted/.test(await text('#sfb') || ''), 'and says so: ' + await text('#sfb'));
if (shots) await page.screenshot({ path: shots + '/guide-hands-' + W + '.png' });
await page.evaluate(() => document.querySelector('#handSeg button.hR').click());
await sleep(400);
await playRun();
await onward(page);
g = await gd();
ok(/^L:/.test(g.steps[g.si]), 'the right hand alone passes it, left hand next: ' + g.steps[g.si]);
// From memory on his own tap
const at = g.si, was = g.steps[g.si];
await click('#gdMem');
await sleep(500);
g = await gd(); s = await sp();
ok(g.si === at && /^memory:recall:B:0-4/.test(g.steps[at]) && s.from === 0 && s.to === 4, 'From memory: one Memory step on bars 1-4: ' + g.steps[g.si]);
if (shots) await page.screenshot({ path: shots + '/guide-mem-' + W + '.png' });
await click('#gdUnmem');
await sleep(500);
g = await gd();
ok(g.steps[g.si] === was, 'Back to notes: the lesson is where it was: ' + g.steps[g.si]);
await click('#gdMem');
await sleep(500);
await playRun();
await onward(page);
g = await gd(); s = await sp();
ok(g.steps[g.si] === was && s.from === 4 && s.to === 8, 'a clean Memory run goes back to the step: ' + g.steps[g.si]);
ok(await page.$('#gdMem') === null, 'and the button is gone until new bars are played');
if (shots) { await page.evaluate(() => document.querySelectorAll('.scroll').forEach((e) => e.scrollTo(0, 0))); await page.screenshot({ path: shots + '/guide-step-' + W + '.png' }); }

// 3. ⋯ This step, the plan with +5 min, ?, Finish lesson
await click('#setupBtn'); await sleep(300);
ok(await page.$('#fsetup.open [data-act=les][data-v=finish]') !== null && await page.$('#fsetup.open [data-x=easier]') !== null && await page.$('#fsetup.open #handSeg') !== null, '⋯ This step: Easier, Harder, Practice this more, hands, Finish lesson');
if (shots) await page.screenshot({ path: shots + '/guide-more-' + W + '.png' });
await click('#lhead .ltt').catch(() => {}); await sleep(350);
ok(/Lesson: 10 min/.test(await text('.sheet') || '') && await page.$('#lesPlan .prow2.n') !== null, 'a tap on the title: the plan with this step marked');
await click('.sheet [data-act=les][data-v="add:5"]');
g = await gd();
ok(g.minutes === 15, '+5 min: 15 now');
await click('.sheet [aria-label=Close]'); await sleep(350);
await click('#lhead [data-act=why]');
const why = await text('.sheet');
ok(why && why.length > 40 && await page.evaluate(() => !!window.__piano.state().why), "I don't understand: the explain sheet of this step (thread D): " + (why || '').slice(0, 80));
await click('.sheet button[data-act=why-close]');
await sleep(300);
// start a run, then Finish now in the middle of it
s = await sp();
await press(s.ids); await sleep(150);
await click('#lhead .ltt'); await sleep(350);
await click('.sheet [data-act=les][data-v=finish]');
await sleep(500);
ok(await page.evaluate(() => window.__piano.state().screen) === 'guidedone', 'Finish now: summary screen');
const sum = await text('.scroll');
ok(/of 15 min/.test(sum || '') && /Not finished/.test(sum || '') && /New: bars 5–8/.test(sum || '') && /Not played to the end/.test(sum || '') && !/Not yet/.test(sum || ''), 'summary: ended by choice, never a failure');
if (shots) await page.screenshot({ path: shots + '/guide-done-' + W + '.png' });
// 0.59.0 piece map on the summary: tap a bar, see its name, four plain measures and one sentence
ok(!!(await page.$('.gmap')) && (await page.$$('.gmap i')).length >= 60, 'summary: the piece map, one cell per bar');
ok(/New: bars 1–4/.test(sum || '') && /Go on, \d+ min/.test(sum || ''), 'summary: what is clean, and Go on with the minutes left');
await click('.gmap i[data-v="2"]');
const bb = await text('#gbar');
ok(/Bar 3 ·/.test(bb || '') && /Right notes/.test(bb || '') && /No stops/.test(bb || '') && /In time/.test(bb || '') && /From memory/.test(bb || '') && /Next for/.test(bb || ''), 'map: tap a bar shows the four measures and one sentence: ' + (bb || '').slice(0, 160));
ok((await page.$$('#gbar .gm')).length === 4, 'map: exactly four measures');
if (shots) await page.screenshot({ path: shots + '/guide-map-' + W + '.png' });
const d = await page.evaluate(() => { const D = window.__piano.data(), g = (D.guide || {}).shchedryk; const days = g && Object.values(g.days); return days && days[0].blocks.map((b) => b.kind + ':' + b.end + ':' + b.tries); });
ok(d && d.length === 2 && /^new:done:/.test(d[0]) && /^new:choice:/.test(d[1]), 'data.guide holds the passed block and the one ended by choice: ' + JSON.stringify(d));
const L = await page.evaluate(() => window.__piano.prog().log.map((e) => ({ mode: e.mode, g: e.g, src: e.src, hands: e.hands, range: e.range, end: e.end || null, ab: e.ab || 0, stage: e.stage })));
ok(L.length >= 7 && L.every((e) => e.g === 'new' && e.src === 'guide'), 'runs carry g = new, src = guide: ' + L.length + ' ' + JSON.stringify(L.filter((e) => e.g !== 'new' || e.src !== 'guide')));
ok(L.filter((e) => e.hands === 'B' && e.range === '0-4' && e.mode === 'notes').every((e) => e.stage === 'explore'), 'first passes stored as Explore');
ok(L.filter((e) => e.hands === 'B' && e.range === '0-4' && e.mode === 'notes' && !e.ab).length >= 4, 'runs of bars 1-4 stored under both hands, the piece\'s own: ' + JSON.stringify(L.map((e) => [e.hands, e.range, e.mode, e.ab])));
const last = L[L.length - 1];
ok(last.end === 'choice' && last.ab === 1, 'the try broken off by Finish now is stored as end choice: ' + JSON.stringify(last));

// 4. Second sitting today: the start screen says so; Today's piece card has Start Learning, no Lesson button
await page.evaluate(() => window.__piano.go('guide'));
await sleep(300);
ok(/Another lesson today/.test(await text('.gprev') || ''), 'start screen: another lesson today');
ok(!!(await page.$('#gbar')) && /Next for/.test(await text('#gbar') || ''), 'start screen: bar detail under the map');

await page.evaluate(() => window.__piano.go('home'));
await sleep(400);
const pc = await text('#pieceCard');
ok(/Shchedryk/.test(pc || '') && /of 69 bars go well/.test(pc || ''), "Today's song: " + (pc || 'no card').slice(0, 100));

ok(!errors.length, 'no page errors: ' + errors.join(' | '));
await browser.close();
console.log(fails ? fails + ' FAILED' : 'ALL PASS');
process.exit(fails ? 1 : 0);
