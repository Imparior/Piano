// F1 (big check z09, z14): the app does not forget. The map is read from the archive + the phone log, so tries that left
// the log (newest 2000) or lost their keys still count; tries the stored text lost in a crash come back from the archive.
// Run: python3 -m http.server 8123 & node e2e/forget.mjs
import { createRequire } from 'module';
import { buildHistory } from '../test/fixtures/songhistory.js';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const fx = buildHistory();
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
await ctx.addInitScript((seed) => { if (!localStorage.getItem('piano.songs.v1')) localStorage.setItem('piano.songs.v1', seed); }, fx.text);
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const load = async () => { await page.goto(URL + '#/settings'); await page.reload(); await page.evaluate(() => window.__piano.arcReady); await page.waitForTimeout(200); };
// the bar map of the song screen and the Guided start screen, as he sees them
const look = async () => {
  const map = await page.evaluate(async () => { window.__piano.cfg().song.map = true; window.__piano.openSong('shchedryk', null, 'B', { from: 0, to: 4 }); await new Promise((r) => setTimeout(r, 400)); if (!document.getElementById('stripw').innerHTML) { document.getElementById('phBtn').click(); await new Promise((r) => setTimeout(r, 300)); } return document.getElementById('stripw').innerHTML; }); // the map stands in "Which bars" (0.103.0)
  const bars = await page.evaluate(() => window.__piano.history().filter((e) => e.song === 'shchedryk').length);
  return { map, bars };
};

await load();
const full = await look();
ok(/class=/.test(full.map) && full.bars > 20, 'the map is drawn from ' + full.bars + ' tries of Shchedryk');

// the log keeps only its newest tries, and none of them keeps its keys
const left = await page.evaluate(() => {
  const P = JSON.parse(localStorage.getItem('piano.songs.v1'));
  P.log = P.log.slice(-20).map((e) => ({ ...e, keys: [], thin: 1, ak: 1 }));
  localStorage.setItem('piano.songs.v1', JSON.stringify(P));
  return P.log.length;
});
await load();
const after = await look();
ok(after.bars === full.bars, `log cut to ${left} tries: the history still has ${after.bars} of ${full.bars}`);
ok(after.map === full.map, 'the bar map is the same as with the whole log');
ok(await page.evaluate(() => JSON.parse(localStorage.getItem('piano.songs.v1')).log.length === 20), 'nothing is written back into the log');

// a crash: the archive holds two tries the stored text does not; one more came from another device
const before = await page.evaluate(async () => {
  const P = window.__piano, arc = P.arc(), prog = P.prog(), last = [...prog.log].reverse().find((e) => e.song === 'shchedryk' && !e.ab && !e.win && (e.mode || 'notes') === 'notes' && !e.hint);
  const t = Math.max(...prog.log.map((e) => e.t));
  const mk = (i, o) => ({ ...last, id: 'lost' + i, t: t + i * 60000, ms: 20000, keys: [[0, 64, 100, 0]], ...o });
  await arc.put([mk(1, {}), mk(2, {}), mk(3, { id: 'far' })]);
  await arc.setKV('piano.sync.fatt', ['far']);
  const m = (prog.songs[last.song].ranges[last.range].modes[last.hands]) || { runs: 0 };
  return { runs: m.runs, key: [last.song, last.range, last.hands], time: (P.data().sessions || []).reduce((n, s) => n + s.ms, 0), log: prog.log.length };
});
const back = async () => page.evaluate(([song, range, hands]) => { const P = window.__piano, prog = P.prog(); return { ids: prog.log.map((e) => e.id).filter((i) => /^(lost|far)/.test(i)), runs: prog.songs[song].ranges[range].modes[hands].runs, time: (P.data().sessions || []).reduce((n, s) => n + s.ms, 0), log: prog.log.length }; }, before.key);
await load();
const one = await back();
ok(one.ids.join() === 'lost1,lost2' && one.log === before.log + 2, 'the two lost tries are back in the log, not the one of the other device: ' + one.ids);
ok(one.runs === before.runs + 2, `their runs are counted: ${before.runs} -> ${one.runs}`);
ok(one.time > before.time, `their practice time is added: ${before.time} -> ${one.time} ms`);
await load();
const two = await back();
ok(two.log === one.log && two.runs === one.runs && two.time === one.time, 'a second start adds nothing');

ok(!errors.length, 'no errors: ' + errors.join(' | '));
await browser.close();
process.exit(fails ? 1 : 0);
