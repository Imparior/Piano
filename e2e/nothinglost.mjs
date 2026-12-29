// Nothing played is lost (big check F2), in a real browser: a Perform run whose judging breaks stays in the history
// with its keys, the screen is not stuck, the error is in the diary; a run cut off before judging ended comes back at
// the next start; leaving the app with the song screen open sends the run to the backup.
// Run: python3 -m http.server 8123 & node e2e/nothinglost.mjs
import { createRequire } from 'module';
import fs from 'node:fs';
import { ghMock } from '../test/fixtures/ghmock.js';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const KEY = 'github_pat_' + 'T3stKeyOnly'.padEnd(60, 'x');
const mock = ghMock({ token: KEY });

const fakeMidi = () => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: () => {} };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  navigator.permissions.query = async () => ({ state: 'granted' });
  const send = (d) => input.onmidimessage && input.onmidimessage({ data: d, timeStamp: performance.now() });
  window.__fake = { on: (m) => send([0x90, m, 80]), off: (m) => send([0x80, m, 0]) };
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 882, height: 690 }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
await ctx.addInitScript(fakeMidi);
await ctx.route('https://api.github.com/**', async (route) => {
  const q = route.request();
  const res = await mock.fetch(q.url(), { method: q.method(), headers: { Authorization: q.headers().authorization }, body: q.postData() || undefined });
  await route.fulfill({ status: res.status, body: await res.text(), headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } });
});
// the judge can be told to break
const judge = fs.readFileSync(new globalThis.URL('../js/engine/rjudge.js', import.meta.url), 'utf8').replace(/export function judgeRun\([^)]*\) \{/, (m) => m + "\n  if (globalThis.__breakJudge) throw new TypeError('judge broke on purpose');");
await ctx.route('**/js/engine/rjudge.js*', (route) => route.fulfill({ body: judge, headers: { 'content-type': 'text/javascript' } }));

const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(URL + '#/settings');
await page.evaluate(() => window.__piano.bkReady);
await page.fill('#bkToken', KEY);
await page.click('[data-act="bk-connect"]');
await page.waitForFunction(() => !window.__piano.bk.B.busy && window.__piano.bk.B.phase === 'ok', null, { timeout: 30000 });

const sent = () => [...mock.files()].filter(([p]) => p.startsWith('attempts/')).flatMap(([, f]) => (typeof f === 'string' ? f : f.text()).split('\n').filter(Boolean).map((l) => JSON.parse(l)));
const last = () => page.evaluate(() => { const l = window.__piano.prog().log; return l[l.length - 1] || null; });
const count = () => page.evaluate(() => window.__piano.prog().log.length);
const ls = (k) => page.evaluate((x) => localStorage.getItem(x), k);
// Perform, the right hand of the first two bars, every note on time
async function playRun() {
  await page.evaluate(() => { const c = window.__piano.cfg(); c.song.mode = 'notes'; c.song.metro = false; window.__piano.openSong('shchedryk', 0, 'R'); window.__piano.setRange(0, 2); window.__piano.songMode('perf'); });
  await page.click('[data-act="song-start"]');
  await page.evaluate(() => {
    const P = window.__piano.state().sp, t0 = P.notes[0].t;
    for (const n of P.notes) {
      const at = 400 + (n.t - t0) * P.bm;
      setTimeout(() => window.__fake.on(n.m), at);
      setTimeout(() => window.__fake.off(n.m), at + n.d * P.bm * 0.85);
    }
  });
  await page.waitForFunction(() => window.__piano.state().sp.rs === 'done', null, { timeout: 30000 });
  await page.waitForTimeout(500);
}

const n0 = await count();
await playRun();
let e = await last();
ok((await count()) === n0 + 1 && e.mode === 'perf' && e.end !== 'unjudged' && typeof e.pass === 'boolean', 'a Perform run is judged and saved: ' + JSON.stringify({ end: e.end, pass: e.pass, keys: e.keys.length }));
ok((await ls('piano.rawrun')) === null, 'the copy kept before judging is gone once the run is saved');

await page.evaluate(() => { window.__breakJudge = true; });
await playRun();
e = await last();
ok((await count()) === n0 + 2 && e.end === 'unjudged' && e.keys.length >= 4 && e.pass === undefined, 'the judge broke: the run is in the history with its keys, without a result: ' + JSON.stringify({ end: e.end, keys: (e.keys || []).length }));
ok((await page.textContent('body')).includes('The app could not judge this try. Your keys are saved.'), 'the screen says so and is not stuck');
ok((await ls('piano.rawrun')) === null, 'no copy is left over');
const diary = JSON.parse((await ls('piano.errors')) || '[]');
ok(diary.length === 1 && /judge broke on purpose/.test(diary[0].msg) && diary[0].scr === 'song' && /^\d+\.\d+/.test(diary[0].v) && diary[0].t > 0, 'the error is in the diary with version, screen and time: ' + JSON.stringify(diary));

// leaving the app with the song screen open
const before = sent().length;
await page.evaluate(() => { for (const [k, v] of [['hidden', true], ['visibilityState', 'hidden']]) Object.defineProperty(document, k, { value: v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
for (let i = 0; i < 40 && !(sent().length >= before + 2 && [...mock.files().keys()].some((p) => p.startsWith('errors/'))); i++) await page.waitForTimeout(250);
ok(sent().length >= before + 2, `leaving from the song screen sends the runs (${before} -> ${sent().length})`);
ok([...mock.files().keys()].some((p) => p.startsWith('errors/')), 'the error diary goes with the backup');
ok((await page.evaluate(() => window.__piano.state().screen)) === 'song', 'still on the song screen');

// the page died while judging: the copy is picked up at the next start, once
const copy = { t: Date.now() - 1000, song: 'shchedryk', key: '0-2', res: { hands: 'R', mode: 'perf', end: 'unjudged', bar: 0, step: 0, steps: 8, errs: 0, ms: 4000, keys: [[0, 70, 80, 300, null, 1]] } };
await page.evaluate((c) => localStorage.setItem('piano.rawrun', JSON.stringify(c)), copy);
const n1 = await count();
await page.reload();
await page.waitForFunction(() => window.__piano && window.__piano.prog);
e = await last();
ok((await count()) === n1 + 1 && e.t === copy.t && e.keys.length === 1 && e.end === 'unjudged' && (await ls('piano.rawrun')) === null, 'a run cut off before it was saved comes back at the next start');

ok(!errors.length, 'no page errors: ' + errors.join(' | '));
await browser.close();
console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
process.exit(fails ? 1 : 0);
