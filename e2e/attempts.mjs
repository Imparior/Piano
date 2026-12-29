// Attempt engine (0.38.0, plan "Learn vs Perform" W1-A): a chord struck again right after it was accepted is no error
// (echo), one key of it again stays wrong; every logged run carries the schema 3 attempt fields.
// Fake Web MIDI piano. Run: python3 -m http.server 8123 & node e2e/attempts.mjs
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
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
    play: (list) => list.forEach((n) => { setTimeout(() => window.__fake.on(n.m), n.at - performance.now()); setTimeout(() => window.__fake.off(n.m), n.at + n.hold - performance.now()); }),
  };
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
await ctx.addInitScript(fakeMidi);
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const sleep = (ms) => page.waitForTimeout(ms);
const sp = () => page.evaluate(() => { const P = window.__piano.state().sp; return P && { idx: P.idx, n: P.steps.length, steps: P.steps.map((s) => s.ids), errs: P.errs, live: P.live, fbc: P.fbc, keys: P.keys }; });
const down = (ids) => page.evaluate((a) => a.forEach((m) => __fake.on(m)), ids);
const up = (ids) => page.evaluate((a) => a.forEach((m) => __fake.off(m)), ids);
const press = async (ids, hold = 60) => { await down(ids); await sleep(hold); await up(ids); await sleep(40); };
await page.goto(URL + '#/songs');
await sleep(400);
// a both-hands Learn run on Shchedryk; find a chord step (2+ keys) followed by a step that shares none of its keys
const bar = await page.evaluate(() => {
  const P = window.__piano, E = P.E, song = P.allSongs().find((x) => x.id === 'shchedryk'), bs = E.bars(song);
  for (let b = 0; b + 2 <= bs.length; b++) { const st = E.steps(E.sliceNotes(song, b, b + 2, 'B')); if (st.some((x, i) => i > 0 && x.ids.length > 1 && st[i + 1] && !st[i + 1].ids.some((k) => x.ids.includes(k)))) return b; }
  return -1;
});
await page.evaluate((b) => { const c = window.__piano.cfg(); c.song.mode = 'notes'; c.song.lview = 'tl'; window.__piano.openSong('shchedryk', null, 'B', { from: b, to: b + 2 }); window.__piano.state().sp.stagePick = 'practice'; }, bar); // Practice: these runs count for the level (a new range opens in Explore since 0.45.0)
await sleep(400);
let s = await sp();
const ci = s.steps.findIndex((ids, i) => i > 0 && ids.length > 1 && s.steps[i + 1] && !s.steps[i + 1].some((k) => ids.includes(k)));
ok(ci > 0, 'a chord step to strike again: step ' + ci + ' ' + JSON.stringify(s.steps[ci]));
for (let i = 0; i <= ci; i++) await press(s.steps[i]);
s = await sp();
ok(s.idx === ci + 1 && s.errs === 0, 'played up to the chord, no error: ' + JSON.stringify({ idx: s.idx, errs: s.errs }));
// the whole chord again within 1.5 s: no error, the rows are echo (3)
const chord = s.steps[ci];
await press(chord);
s = await sp();
ok(s.errs === 0 && s.fbc !== 'bad', 'the chord struck again is no error: ' + JSON.stringify({ errs: s.errs, fbc: s.fbc }));
ok(s.keys.slice(-chord.length).every((k) => k[5] === 3), 'its keys are logged as echo: ' + JSON.stringify(s.keys.slice(-chord.length)));
// finish the run: it is clean, the echo keys counted apart
const finish = async () => { for (let k = 0; k < 200; k++) { s = await sp(); if (!s.live && s.idx >= s.n) break; await press(s.steps[s.idx]); } await sleep(300); };
const last = () => page.evaluate(() => { const l = window.__piano.prog().log; return l[l.length - 1]; });
await finish();
let e = await last();
ok(e && e.kind === 'learn' && e.shown === 1 && e.end === 'done' && e.src === 'free' && /^[0-9a-z]+-[0-9a-z]{3}$/.test(e.id) && e.arr, 'the run carries the attempt fields: ' + JSON.stringify(e && { id: e.id, kind: e.kind, shown: e.shown, arr: e.arr, end: e.end, src: e.src }));
ok(e && e.errs === 0 && e.es && e.es.p === 0 && e.es.e >= 2, 'clean run, the echo keys counted apart: ' + JSON.stringify(e && e.es));
// a second run: one key of the chord again is a real slip and stays wrong
await sleep(1500);
s = await sp();
for (let i = 0; i <= ci; i++) await press(s.steps[i]);
await press([chord[0]]);
s = await sp();
ok(s.errs === 1 && s.fbc === 'bad', 'one key of the chord again is a wrong key: ' + JSON.stringify({ errs: s.errs, fbc: s.fbc }));
await finish();
e = await last();
ok(e && e.errs === 1 && e.es && e.es.w === 1 && e.es.p === 1 && !e.es.e && e.gapH < 0.1, 'one problem event, one wrong key, gap to the run before in hours: ' + JSON.stringify(e && { es: e.es, gapH: e.gapH }));
const A = await page.evaluate(() => { const P = window.__piano, E = P.E, song = P.allSongs().find((x) => x.id === 'shchedryk'); const list = E.readSong(P.prog().log, song); const st = E.songStatus(list, song); return { n: list.length, b0: st.bars[window.__piano.state().sp.from].B.status, frag: st.fragment(0, 69, 'B').status }; });
ok(A.n >= 2 && A.b0 === 'exploring', 'the engine reads the run in the app: ' + JSON.stringify(A));
// 0.43.0: a broken-off run keeps why it ended (Restart = restarted, other bars = switched) and reads with its depth
await sleep(1500);
s = await sp();
for (let i = 0; i < 3; i++) await press(s.steps[i]);
await page.click('#runBtn');
await sleep(200);
e = await last();
ok(e && e.ab === 1 && e.end === 'restarted' && e.step === 3, 'Restart logs the stop as restarted: ' + JSON.stringify(e && { ab: e.ab, end: e.end, step: e.step, steps: e.steps }));
s = await sp();
for (let i = 0; i < 2; i++) await press(s.steps[i]);
await page.evaluate((b) => window.__piano.setRange(b + 1, b + 3), bar);
await sleep(300);
e = await last();
ok(e && e.ab === 1 && e.end === 'switched' && e.step === 2, 'other bars log the stop as switched: ' + JSON.stringify(e && { ab: e.ab, end: e.end, step: e.step }));
const D = await page.evaluate(() => { const P = window.__piano, E = P.E, song = P.allSongs().find((x) => x.id === 'shchedryk'); const list = E.readSong(P.prog().log, song); const r = list.filter((a) => a.end === 'restarted')[0]; const bk = list.filter((a) => a.bucket === r.bucket); const st = E.bucketStats(bk, { others: list }); return { depth: r.depth, reached: r.reached, stage: r.stage, win: st.window.length, max: st.depth.max, done: st.completion.done }; });
ok(D.reached === 3 && D.depth > 0 && D.depth < 1 && D.stage === 'practice' && D.win === 4 && D.max === 8 && D.done === 2, 'the engine reads the stop with its depth: ' + JSON.stringify(D));
ok(!errors.length, 'no page errors: ' + errors.join(' | '));
await browser.close();
console.log(fails ? fails + ' FAILED' : 'ALL PASS');
process.exit(fails ? 1 : 0);
