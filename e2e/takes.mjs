// Old takes (audio stage 0): the Songs card lists a piece's finished long tries and Play sends one to the piano exactly
// as recorded; Stop, Close and leaving cut it with no key left down.
// Run: python3 -m http.server 8123 & node e2e/takes.mjs   (SHOTS=dir for screenshots)
import { pickSong } from './ui.mjs';
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const fakeMidi = () => {
  window.__pianoFrame = true;
  window.__sent = [];
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: (d, at) => window.__sent.push([...d, at || performance.now()]) };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  navigator.permissions.query = async () => ({ state: 'granted' });
};
// three keys 500 ms apart; the last one is held 400 ms
const keys = [[0, 60, 90, 300, 0, 1], [500, 64, 50, 300, 1, 1], [1000, 67, 70, 400, 2, 1]];
const t = Date.UTC(2026, 11, 25, 3, 5);
const row = (dt, range, extra = {}) => ({ t: t + dt, song: 'shchedryk', range, hands: 'B', mode: 'notes', errs: 2, tempo: 100, bpm: 84, ms: 1400, keys, ...extra });
const browser = await chromium.launch();
for (const [W, H] of process.env.W ? [[+process.env.W, +(process.env.H || 727)]] : [[840, 727], [412, 915]]) {
  console.log(`-- ${W}x${H}`);
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
  await ctx.addInitScript(fakeMidi);
  const page = framed(await ctx.newPage());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL + '#/songs'); await sleep(900);
  ok(!(await page.$('[data-act=takes]')), 'no long tries yet: no button');
  await page.addInitScript((log) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('piano.songs.v1', JSON.stringify({ v: 2, up: 3, songs: {}, log })); } }, [row(-86400000, '0-24'), row(-1000, '0-8'), row(0, '0-69')]);
  await page.reload(); await sleep(1200);
  await pickSong(page, 'shchedryk');
  const btn = '[data-act=takes][data-id=shchedryk]';
  ok(/^Old takes\s*2 takes$/.test(await page.textContent(btn).catch(() => '')), 'the song counts the two long tries');
  await page.click(btn); await sleep(300);
  const rows = () => page.$$eval('#sheet .take', (l) => l.map((r) => r.textContent));
  const list = await rows();
  ok(list.length === 2 && /whole piece, bars 1–69/.test(list[0]) && /2 mistakes/.test(list[0]) && /bars 1–24/.test(list[1]), 'newest first, with bars and mistakes: ' + list.join(' | '));
  if (shots) await page.screenshot({ path: `${shots}/takes-${W}.png` });
  const sent = () => page.evaluate(() => window.__sent.filter((m) => m[0] === 0x90 && m[2] > 0).map((m) => [m[1], m[2], m[3]]));
  const stuck = () => page.evaluate(() => { const on = new Map(); for (const [s, m, v, at] of [...window.__sent].sort((a, b) => a[3] - b[3])) { if (s === 0x90 && v > 0) on.set(m, at); else if (s === 0x80 || s === 0x90) on.delete(m); } return [...on.keys()]; });
  await page.click('#sheet .take:nth-child(1) button'); await sleep(700);
  ok((await page.textContent('#sheet .take:nth-child(1) button')) === 'Stop', 'the row shows Stop while it sounds');
  ok(/0:0\d \/ 0:01/.test(await page.textContent('#sheet .take:nth-child(1) .tklen')), 'and the time');
  await sleep(1800);
  const s = await sent();
  ok(s.length === 3 && s.map((x) => x[0] + ':' + x[1]).join() === '60:90,64:50,67:70', 'the piano got his keys with his force: ' + JSON.stringify(s.map((x) => x.slice(0, 2))));
  ok(s.length === 3 && Math.abs(s[1][2] - s[0][2] - 500) < 5 && Math.abs(s[2][2] - s[1][2] - 500) < 5, 'and his timing');
  ok((await page.textContent('#sheet .take:nth-child(1) button')) === 'Play' && (await stuck()).length === 0, 'at the end: Play again, no key left down');
  // Stop, the other row, Close
  for (const [how, act] of [['Stop', () => page.click('#sheet .take:nth-child(1) button')], ['Close', () => page.click('#sheet button:has-text("Close")')]]) {
    await page.evaluate(() => { window.__sent.length = 0; });
    await page.click('#sheet .take:nth-child(1) button'); await sleep(300);
    await act(); await sleep(1500);
    ok((await sent()).length === 1 && (await stuck()).length === 0, how + ' cuts it, no key left down: ' + (await sent()).length);
  }
  ok(!(await page.$('#sheet .take')), 'the list is closed');
  ok(errors.length === 0, 'no page errors ' + (errors[0] || ''));
  await ctx.close();
}
await browser.close();
process.exit(fails ? 1 : 0);
