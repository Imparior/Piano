// Song tempo in bpm by hand (0.25.1, Viktor 2026-12-11 "сделай чтобы я мог и руками бпм указать"): next to the % slider
// a bpm field (type it, or − / + by 5), above 100 % too (160 on Shchedryk, quarter 84), the slider still works, the Rhythm click and
// the log take the typed tempo. Fold 832x655 and phone 412 (W=412 H=915). Run: python3 -m http.server 8123 & node e2e/songbpm.mjs
import { createRequire } from 'module';
import { framed, tempoSheet, typeBpm as type } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const fakeMidi = () => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: () => {} };
  navigator.requestMIDIAccess = async () => ({ inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null });
  navigator.permissions.query = async () => ({ state: 'granted' });
};

const browser = await chromium.launch();
for (const [W, H] of process.env.W ? [[+process.env.W, +(process.env.H || 915)]] : [[832, 655], [412, 915]]) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true, colorScheme: 'dark' });
  await ctx.addInitScript(fakeMidi);
  const page = framed(await ctx.newPage());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL + '#/songs');
  await page.waitForTimeout(400);
  const sleep = (ms) => page.waitForTimeout(ms);
  const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${W}.png` }); };
  const st = () => page.evaluate(() => ({ pct: window.__piano.cfg().song.tempo.shchedryk, bpm: +document.getElementById('tpb').textContent, meta: (document.getElementById('phMeta') || {}).textContent || '' }));
  const open = (mode) => page.evaluate((m) => { const c = window.__piano.cfg(); c.song.mode = m; c.song.metro = false; window.__piano.openSong('shchedryk', null, 'R', { from: 0, to: 4 }); }, mode);
  const typeBpm = (v) => type(page, v); // 0.103.0: the number opens Tempo and click, there it is typed

  await open('notes');
  await sleep(300);
  let s = await st();
  ok(s.bpm === 50 && (s.pct == null || s.pct === 60) && /50 bpm \(60 %\)/.test(s.meta), `${W}: Learn shows 60 % = 50 bpm (Shchedryk: quarter 84 = 100 %) : ${JSON.stringify(s)}`);
  const box = await page.$eval('#tpb', (e) => { const r = e.getBoundingClientRect(); return { r: r.right, w: r.width, vw: innerWidth }; });
  ok(box.w >= 44 && box.r <= box.vw, `${W}: bpm field fits on screen ${JSON.stringify(box)}`);

  await typeBpm(160);
  s = await st();
  ok(s.bpm === 160 && s.pct === 190.48 && /\(190 %\)/.test(s.meta), `${W}: typed 160 bpm -> 190.48 %: ${JSON.stringify(s)}`);
  await shot('01-learn-160');
  await page.click('[data-act=song-bpm][data-v="5"]');
  await sleep(150);
  s = await st();
  ok(s.bpm === 165, `${W}: + adds 5 bpm: ${s.bpm}`);
  await page.click('[data-act=song-bpm][data-v="-5"]');
  await page.click('[data-act=song-bpm][data-v="-5"]');
  await sleep(150);
  s = await st();
  ok(s.bpm === 155, `${W}: − twice takes 10 off: ${s.bpm}`);
  await typeBpm(73);
  await page.click('[data-act=song-bpm][data-v="5"]');
  await sleep(150);
  ok((await st()).bpm === 80, `${W}: + from 73 goes to the next 5 (80 = 75 + 5 from the nearest 5)`);
  await typeBpm(999);
  ok((await st()).bpm === 240, `${W}: 999 is capped at 240`);
  await typeBpm(5);
  ok((await st()).bpm === 20, `${W}: 5 is raised to 20`);
  await typeBpm('');
  ok((await st()).bpm === 20, `${W}: an empty field keeps the tempo`);

  // the sheet: −5 −1 +1 +5 and what part of the written tempo it is
  await typeBpm(62);
  await page.click('#tpb'); await sleep(200);
  await page.click('[data-act=mt-step][data-v="1"]'); await sleep(150);
  s = await st();
  const info = await page.textContent('#mtInfo');
  ok(s.bpm === 63 && s.pct === 75 && /75 % of the written 84 bpm/.test(info), `${W}: +1 in the sheet -> 63 bpm = 75 %: ${JSON.stringify(s)} ${info}`);
  await page.click('[data-act=mt-step][data-v="-5"]'); await sleep(150);
  ok((await st()).bpm === 58, `${W}: −5 in the sheet -> 58`);
  await tempoSheet(page, false);

  // Rhythm: the typed tempo is the tempo of the run (beat length) and stays after reopening
  await typeBpm(160);
  await open('rhythm');
  await sleep(300);
  s = await st();
  ok(s.bpm === 160 && /160 bpm \(190 %\)/.test(s.meta), `${W}: Rhythm keeps 160 bpm, header says it: ${JSON.stringify(s)}`);
  await shot('02-rhythm-160');
  const beat = await page.evaluate(() => 60000 / ((window.__piano.state().sp.song.bpm * window.__piano.cfg().song.tempo.shchedryk) / 100));
  ok(Math.abs(beat - 375) < 1, `${W}: beat at 160 bpm = 375 ms (${beat.toFixed(1)})`);
  ok(errors.length === 0, `${W}: no page errors ${errors.join(' | ')}`);
  await ctx.close();
}
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
