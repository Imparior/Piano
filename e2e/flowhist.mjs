// Flow history (0.79.0) in a real browser: 600 stored tries without Flow fields are read in a worker, the main thread is
// never held for a frame, the records stay in the archive (second start computes nothing), a new Learn run stores fl,
// ctx and ped, and the export carries the summary. Old rows stay as they were.
// Run: python3 -m http.server 8123 & node e2e/flowhist.mjs
import { createRequire } from 'module';
import fs from 'fs';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };

const F = JSON.parse(fs.readFileSync(new globalThis.URL('../test/fixtures/flow-reference.json', import.meta.url)));
const N = 600, T0 = Date.UTC(2026, 11, 20);
const keys = F.keys.map(([t, m, hold]) => [t, m, 60, hold, null, 1]);
const log = Array.from({ length: N }, (_, i) => ({ t: T0 + i * 60000, id: 'old' + i, kind: 'learn', shown: 0, song: 'shchedryk', range: F.from + '-' + F.to, hands: F.hands, mode: 'recall', bpm: 80, tempo: 100, ms: 14000, errs: 0, hide: false, metro: false, loop: false, keys, rhythm: [] }));
const seed = JSON.stringify({ v: 2, sch: 3, up: 9, songs: {}, log });

const fakeMidi = () => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: () => {} };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  navigator.permissions.query = async () => ({ state: 'granted' });
  const send = (d) => input.onmidimessage && input.onmidimessage({ data: d, timeStamp: performance.now() });
  window.__fake = { on: (m) => send([0x90, m, 80]), off: (m) => send([0x80, m, 0]), pedal: (v) => send([0xb0, 64, v]) };
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 882, height: 740 }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block', acceptDownloads: true });
await ctx.addInitScript(fakeMidi);
await ctx.addInitScript((seed) => {
  if (!localStorage.getItem('piano.songs.v1')) localStorage.setItem('piano.songs.v1', seed);
  const k = 'piano.settings', s = JSON.parse(localStorage.getItem(k) || '{}');
  if (!s.song || !s.song.sv) { s.song = Object.assign(s.song || {}, { lview: 'tl', cview: 'blank', view: 'tl', sv: 1, sv2: 1 }); localStorage.setItem(k, JSON.stringify(s)); }
}, seed);
const page = framed(await ctx.newPage()), errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const sleep = (ms) => page.waitForTimeout(ms);
await page.goto(URL + '#/songs');
await page.evaluate(() => window.__piano.arcReady);
const info = () => page.evaluate(() => ({ ...window.__piano.flow.info }));

/* ---------- old tries: read once, in a worker ---------- */
await page.waitForFunction((n) => window.__piano.flow.info.computed >= n && window.__piano.flow.info.state === 'idle', N, { timeout: 60000 });
let i = await info();
ok(i.computed >= N && i.worker === true, 'all ' + N + ' stored tries are read, in a worker: ' + JSON.stringify(i));
ok(i.maxMain < 16, 'the main thread is never held for a frame by the history job: ' + i.maxMain.toFixed(1) + ' ms');
const rec = await page.evaluate(async () => { const r = await window.__piano.flow.records(); return { n: r.length, x: r[0].x.length, bpm: r[0].bpm }; });
ok(rec.n === N && rec.bpm === 85.2 && rec.x === 3, 'each record has the numbers of the reference try: ' + JSON.stringify(rec));
const same = await page.evaluate(() => JSON.parse(localStorage.getItem('piano.songs.v1')).log.filter((e) => e.id.startsWith('old') && (e.fl || e.ctx)).length);
ok(same === 0, 'old rows are not rewritten');

/* ---------- second start: from the archive ---------- */
await page.reload();
await page.evaluate(() => window.__piano.arcReady);
await sleep(2500);
i = await info();
ok(i.computed === 0 && (await page.evaluate(async () => (await window.__piano.flow.records()).length)) === N, 'a second start computes nothing: ' + JSON.stringify(i));

/* ---------- a new Learn run stores fl, ctx and ped ---------- */
await page.goto(URL + '#/songs');
await sleep(300);
await page.click('[data-act=song-open][data-ph="0"]');
await sleep(300);
await page.click('#axLearn');
await sleep(200);
const sp = () => page.evaluate(() => { const P = window.__piano.state().sp; return P && { ids: P.steps[P.idx] && P.steps[P.idx].ids, live: P.live }; });
await page.evaluate(() => __fake.pedal(127));
for (let k = 0; k < 40; k++) {
  const s = await sp();
  if (!s || !s.ids) break;
  await page.evaluate((a) => a.forEach((m) => __fake.on(m)), s.ids);
  await sleep(120);
  await page.evaluate((a) => a.forEach((m) => __fake.off(m)), s.ids);
  if (k === 3) await page.evaluate(() => __fake.pedal(0));
  await sleep(120);
}
await sleep(300);
const last = await page.evaluate(() => { const l = window.__piano.prog().log; return l[l.length - 1]; });
ok(last && last.ctx === 'on' && last.fl && last.fl.v === 1 && last.fl.c === 'bg' && last.fl.bpm > 0, 'the run stores its Flow tag and ctx: ' + JSON.stringify(last && { ctx: last.ctx, fl: last.fl }));
ok(last && last.ped && last.ped.length === 2 && last.ped[0][1] === 1 && last.ped[1][1] === 0 && last.ped[0][0] < 0 && last.ped[1][0] > 0, 'the pedal is stored from before the first key: ' + JSON.stringify(last && last.ped));
await page.waitForFunction((n) => window.__piano.flow.info.computed >= 1 && window.__piano.flow.info.state === 'idle', N, { timeout: 30000 });
ok(true, 'the new run got its record');

/* ---------- export ---------- */
await page.goto(URL + '#/settings');
await sleep(300);
await page.click('[data-act="export-stats"]');
await sleep(200);
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.sheet [data-act="export-stats"][data-v="all"]')]);
const o = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
const fl = o.songs.flow;
const line = fl && fl.lines.find((x) => x.to === 18 && x.hands === 'B' && x.mem === 1);
ok(!!line && line.weak && line.tries === N, 'the export has the Flow summary, the bar line into 18 is weak: ' + JSON.stringify(line));
ok(o.songs.attempts.some((a) => a.fl && a.ctx === 'on') && !o.flow, 'new attempts keep fl and ctx in the export; no root field a Restore would read as progress');
ok(!errors.length, 'no page errors: ' + errors.join(' | '));
await browser.close();
console.log(fails ? fails + ' FAILED' : 'all passed');
process.exit(fails ? 1 : 0);
