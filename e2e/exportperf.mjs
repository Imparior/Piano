// Speed on a six-month history (about 20 000 attempts in the archive): app start, song screen open, stats export.
// Thread G of the practice upgrade. Run: python3 -m http.server 8123 & node e2e/exportperf.mjs   (THROTTLE=4 for a slower CPU)
import { createRequire } from 'module';
import { buildHistory } from '../test/fixtures/songhistory.js';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const N = +process.env.N || 20000, TH = +process.env.THROTTLE || 4;
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const fx = buildHistory();
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block', acceptDownloads: true });
await ctx.addInitScript((seed) => { if (!localStorage.getItem('piano.songs.v1')) localStorage.setItem('piano.songs.v1', seed); }, fx.text);
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(URL + '#/settings');
await page.evaluate(() => window.__piano.arcReady);
// fill the archive up to N attempts: runs of Shchedryk bars 21-24 and Ode, with keys, over six months
await page.evaluate(async (N) => {
  const P = window.__piano, E = P.E, arc = P.arc();
  const song = P.allSongs().find((s) => s.id === 'shchedryk');
  const bl = E.bars(song), st = E.steps(E.sliceNotes(song, 20, 24, 'R', bl));
  let ms = 0;
  const keys = st.flatMap((s, k) => { ms += 600 + (k % 5) * 40; return s.ids.map((m, j) => [ms + j * 5, m, 60, 250, s.t, 1]); });
  const now = Date.now(), out = [];
  for (let i = 0; i < N; i++) out.push({ id: 'perf-' + i, t: now - (N - i) * 780000, song: 'shchedryk', range: '20-24', hands: 'R', mode: 'notes', tempo: 100, bpm: 84, ms, keys, errs: i % 3 ? 0 : 1, kind: 'learn', shown: 1, end: i % 7 ? 'done' : 'stopped', ...(i % 7 ? {} : { ab: 1, step: 5, steps: st.length, bar: 21 }) });
  for (let i = 0; i < out.length; i += 2000) await arc.put(out.slice(i, i + 2000));
}, N);
const cdp = await ctx.newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: TH });
// app start (cold, archive of N attempts)
let t0 = Date.now();
await page.goto(URL + '#/today');
await page.evaluate(() => window.__piano.arcReady);
const start = Date.now() - t0;
// song screen
const song = await page.evaluate(async () => {
  const P = window.__piano, t0 = performance.now();
  P.openSong('shchedryk');
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const open = performance.now() - t0;
  const t1 = performance.now();
  const h = await P.songHistory();
  return { open: Math.round(open), hist: Math.round(performance.now() - t1), n: h.length };
});
// export
const t3 = Date.now();
const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.evaluate(() => { window.__piano.exportStats('all'); })]);
const tS = Date.now();
const size = (await (await import('fs')).promises.stat(await dl.path())).size;
const exp = await page.evaluate(() => performance.now());
console.log(JSON.stringify({ N, throttle: TH, startMs: start, songOpenMs: song.open, historyReadMs: song.hist, attempts: song.n, exportMB: Math.round(size / 1e5) / 10, exportMs: Date.now() - t3 }));
ok(song.n >= N, 'archive holds ' + song.n + ' attempts');
ok(song.open < 1000, 'song screen opens in ' + song.open + ' ms (under 1 s)');
ok(errors.length === 0, 'no page errors ' + errors.join('|'));
await browser.close();
process.exit(fails ? 1 : 0);
