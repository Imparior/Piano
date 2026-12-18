// 0.62.4 ("Ещё приложение виснит", Viktor 2026-12-17, Galaxy Fold landscape): a key on the song staff puts in again only
// the lines that changed, not every line of the range. The whole piece with both hands is 69 bars and 5000+ nodes; the
// old full rebuild took 0.1-0.6 s per key on the phone. Checks: at most two lines are replaced per key, and after many
// keys the staff is exactly what a full rebuild draws.
// Run: python3 -m http.server 8123 & node e2e/staffpatch.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const fakeMidi = () => {
  window.__pianoFrame = true;
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: () => {} };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  navigator.permissions.query = async () => ({ state: 'granted' });
  window.__fake = {
    on: (m, v = 80) => input.onmidimessage && input.onmidimessage({ data: [0x90, m, v], timeStamp: performance.now() }),
    off: (m) => input.onmidimessage && input.onmidimessage({ data: [0x80, m, 0], timeStamp: performance.now() }),
  };
};
const browser = await chromium.launch();
for (const [W, H, frame] of [[840, 727, true], [412, 915, false]]) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
  await ctx.addInitScript(fakeMidi);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  console.log(`-- ${W}x${H}`);
  await page.goto(URL + '#/songs'); await sleep(700);
  await page.evaluate(() => { __piano.cfg().song.view = 'staff'; __piano.cfg().song.kbOff = true; });
  await page.evaluate(() => __piano.openSong('shchedryk', 0)); await sleep(700);
  if (frame) {
    await page.click('#setupBtn'); await sleep(350);
    await page.click('#fsetup [data-act=song-all]'); await sleep(600);
    const open = await page.evaluate(() => document.querySelector('#fsetup').classList.contains('open'));
    if (open) await page.click('.fshead [data-act=fsetup]');
    await page.click('.ftop #handSeg [data-v=B]'); await sleep(500);
  } else {
    await page.evaluate(() => { const b = document.querySelector('[data-act=song-all]'); if (b) b.click(); }); await sleep(600);
  }
  const lines = await page.evaluate(() => document.querySelectorAll('#tl svg.staff.song').length);
  ok(lines >= 6, 'the whole piece is on the staff: ' + lines + ' lines');
  // count the lines put in per key
  await page.evaluate(() => {
    window.__rep = [];
    new MutationObserver((ms) => { let n = 0; for (const m of ms) for (const x of m.addedNodes) if (x.nodeName === 'svg' || (x.querySelectorAll && x.querySelectorAll('svg.staff.song').length)) n += x.nodeName === 'svg' ? 1 : x.querySelectorAll('svg.staff.song').length; window.__rep.push(n); }).observe(document.getElementById('tl'), { childList: true, subtree: true });
  });
  let keys = 0, maxRep = 0, ms = 0;
  for (let k = 0; k < 60; k++) {
    const s = await page.evaluate(() => { const P = __piano.state().sp; const x = P.steps[P.idx]; return x ? x.notes.map((n) => n.m) : null; });
    if (!s) break;
    await page.evaluate(() => { window.__rep.length = 0; });
    ms += await page.evaluate((a) => { const t0 = performance.now(); a.forEach((m) => __fake.on(m)); return performance.now() - t0; }, s);
    await sleep(30);
    await page.evaluate((a) => a.forEach((m) => __fake.off(m)), s);
    await sleep(30);
    const rep = await page.evaluate(() => window.__rep.reduce((a, b) => a + b, 0));
    const P = await page.evaluate(() => { const P = __piano.state().sp; return { idx: P.idx, rs: P.rs }; });
    if (P.idx > 0) maxRep = Math.max(maxRep, rep); // the first key and a run end may rebuild
    keys++;
  }
  ok(keys >= 40, keys + ' keys played');
  ok(maxRep <= 2, 'at most 2 lines put in again per key (max ' + maxRep + ' of ' + lines + ')');
  console.log('     avg key handling ' + (ms / keys).toFixed(1) + ' ms (no throttling)');
  // the patched staff = a full rebuild
  const norm = (h) => h.replace(/ (data-row|data-slot|preserveAspectRatio)="[^"]*"/g, '');
  const a = norm(await page.evaluate(() => document.querySelector('#tl .stbox').innerHTML));
  await page.evaluate(() => { const b = document.getElementById('tl'); b._stf = null; b.dataset.sk = ''; __piano.paintSong(); });
  const b = norm(await page.evaluate(() => document.querySelector('#tl .stbox').innerHTML));
  ok(a === b, 'after ' + keys + ' keys the staff is what a full rebuild draws');
  if (frame) ok(await page.evaluate(() => [...document.querySelectorAll('#tl svg.staff.song')].every((g) => g.dataset.row)), 'play frame: every line keeps its row');
  ok(errors.length === 0, 'no page errors ' + (errors[0] || ''));
  await ctx.close();
}
await browser.close();
console.log(fails ? fails + ' FAILED' : 'ALL PASS');
process.exit(fails ? 1 : 0);
