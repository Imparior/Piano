// Play frame for Fold landscape (0.62.0, mockup "Fold landscape screens", Viktor 2026-12-16 "начинай делать уже в осн",
// with Right | Left | Both in quick access: "Перекл рук мне нужен в быстром доступе"). On a landscape screen 700 px wide
// or more nothing scrolls while playing; the hands switch sits in the top line; Setup is a side sheet; the staff shows two
// lines and the line being read never moves (variant A "Lines swap"); results rise in a sheet after a run; browse screens
// get a rail, drills show no tab bar. Phone portrait keeps the scrolling layout.
// The page opts in with window.__pianoFrame (the older checks keep the scrolling layout under automation).
// Run: python3 -m http.server 8123 & node e2e/fold.mjs   (W=840 H=727 for one size, SHOTS=dir)
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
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
const sizes = process.env.W ? [[+process.env.W, +(process.env.H || 727)]] : [[840, 727], [1280, 800], [412, 915]];
const browser = await chromium.launch();
for (const [W, H] of sizes) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
  await ctx.addInitScript(fakeMidi);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/fold-${n}-${W}.png` }); };
  const sp = () => page.evaluate(() => { const P = window.__piano.state().sp; return { from: P.from, to: P.to, hands: P.hands, idx: P.idx, n: P.steps.length }; });
  const step = async () => {
    const s = await page.evaluate(() => { const P = __piano.state().sp; const x = P.steps[P.idx]; return x ? x.notes.map((n) => n.m) : null; });
    if (!s) return false;
    await page.evaluate((a) => a.forEach((m) => __fake.on(m)), s); await sleep(40);
    await page.evaluate((a) => a.forEach((m) => __fake.off(m)), s); await sleep(40);
    return true;
  };
  const noScroll = () => page.evaluate(() => { const s = document.querySelector('.scroll'); return s.scrollHeight <= s.clientHeight + 1 && document.documentElement.scrollHeight <= innerHeight + 1; });
  const frame = W >= 700 && W > H;
  console.log(`-- ${W}x${H} (${frame ? 'frame' : 'scrolling layout'})`);
  await page.goto(URL + '#/songs'); await sleep(700);
  if (frame) {
    ok(await page.evaluate(() => getComputedStyle(document.querySelector('.side')).display !== 'none' && !document.querySelector('.bbar').offsetParent), 'browse screen: rail at the left, no bottom tab bar');
  }
  await page.evaluate(() => { __piano.cfg().song.view = 'staff'; __piano.cfg().song.kbOff = true; });
  await page.evaluate(() => __piano.openSong('shchedryk', 0)); await sleep(700);
  if (!frame) {
    ok(!(await page.$('.songsc.frame')), 'phone portrait: the scrolling layout stays');
    ok(errors.length === 0, 'no page errors ' + (errors[0] || ''));
    await ctx.close();
    continue;
  }
  ok(!!(await page.$('.songsc.frame')), 'song screen opens in the play frame');
  ok(await noScroll(), 'nothing scrolls');
  ok(!(await page.evaluate(() => document.querySelector('.side').offsetParent && getComputedStyle(document.querySelector('.side')).display !== 'none' && innerWidth < 900)), 'no rail inside the piece on the Fold');
  // hands: quick access in the top line
  ok(!!(await page.$('.ftop #handSeg')), 'Right | Left | Both in the top line');
  await page.click('.ftop #handSeg [data-v=L]'); await sleep(400);
  ok((await sp()).hands === 'L', 'top line Left switches the hand');
  await page.click('.ftop #handSeg [data-v=R]'); await sleep(400);
  ok((await sp()).hands === 'R', 'top line Right switches back');
  // Setup side sheet: hidden until asked, then bars can be picked there
  ok(!(await page.isVisible('#fsetup [data-act=song-all]')), 'Setup is closed while playing');
  await page.click('#setupBtn'); await sleep(350);
  ok(await page.isVisible('#fsetup [data-act=song-all]'), 'Setup opens at the right');
  await page.click('#fsetup [data-act=song-all]'); await sleep(600);
  const r = await sp();
  ok(r.from === 0 && r.to === 69, 'All bars picked in Setup: ' + r.from + '-' + r.to);
  if (await page.isVisible('#setupBtn')) { const open = await page.evaluate(() => document.querySelector('#fsetup').classList.contains('open')); if (open) await page.click('.fshead [data-act=fsetup]'); }
  await sleep(300);
  ok(await page.evaluate(() => !document.querySelector('#fsetup').classList.contains('open')), 'Setup closes');
  await page.click('.ftop #handSeg [data-v=B]'); await sleep(500);
  ok(await noScroll(), 'whole piece, both hands: still no scroll');
  // page turn A: the line he reads never moves; at most two lines on screen
  const rows = () => page.evaluate(() => [...document.querySelectorAll('#tl svg.staff.song')].map((g, i) => ({ i, row: g.dataset.row, top: Math.round(g.getBoundingClientRect().top) })).filter((x) => x.row !== 'off'));
  let moved = 0, maxShown = 0, seen = new Set(), last = null;
  for (let k = 0; k < 130; k++) {
    if (!(await step())) break;
    await sleep(30);
    const rs = await rows();
    maxShown = Math.max(maxShown, rs.length);
    const now = rs.find((x) => x.row === 'now');
    if (now) {
      seen.add(now.i);
      if (last && now.i === last.next?.i && now.top !== last.next.top) moved++; // the next line became current: it must not jump
      if (last && now.i === last.now.i && now.top !== last.now.top) moved++;
      last = { now, next: rs.find((x) => x.row === 'next') };
    }
    if (seen.size >= 4) break;
  }
  ok(seen.size >= 3, 'played across ' + seen.size + ' staff lines');
  ok(moved === 0, 'the line being read never moves (' + moved + ' jumps)');
  ok(maxShown <= 2, 'at most two lines shown: ' + maxShown);
  ok(await noScroll(), 'after playing on: still no scroll');
  await shot('playing');
  // a finished Learn try: the result sheet rises; Hide folds it
  await page.click('.ftop #handSeg [data-v=R]'); await sleep(400);
  await page.evaluate(() => __piano.setRange(0, 4)); await sleep(500);
  for (let k = 0; k < 40; k++) if (!(await step())) break;
  await sleep(600);
  ok(await page.isVisible('#rsheet'), 'after the try the result sheet shows');
  await shot('result');
  await page.click('#rsheet .rshide'); await sleep(300);
  ok(!(await page.isVisible('#rsheet')) && (await page.isVisible('#rsShow')), 'Hide folds it to a Results button');
  await page.click('#rsShow'); await sleep(300);
  ok(await page.isVisible('#rsheet'), 'Results opens it again');
  // 0.70.3 (Viktor 2026-12-19, Fold): a try with wrong keys must not raise the result sheet over the staff; Results has the card
  await page.evaluate(() => __piano.setRange(0, 4)); await sleep(500);
  await page.evaluate(() => { const P = __piano.state().sp; const m = P.steps[P.idx].notes[0].m; __fake.on(m + 1); __fake.off(m + 1); }); await sleep(80);
  for (let k = 0; k < 40; k++) if (!(await step())) break;
  await sleep(700);
  ok((await page.evaluate(() => document.querySelectorAll('#sres .wk').length)) === 1, 'wrong keys: the card exists');
  ok(!(await page.isVisible('#rsheet')) && (await page.isVisible('#rsShow')), 'wrong keys only: no sheet over the staff, Results button instead');
  await shot('wrongkeys');
  await page.click('#rsShow'); await sleep(300);
  ok(await page.isVisible('#rsheet #sres .wk'), 'Results shows the Wrong keys card');
  // the eye is in the dock
  ok(await page.isVisible('#ctl #eyeBtn') || (await page.evaluate(() => __piano.state().sp && document.querySelector('#eyebar').hidden)), 'eye button in the dock');
  // a drill: no tab bar
  await page.evaluate(() => __piano.rcStart('quarters')); await sleep(800);
  ok(await page.evaluate(() => !document.querySelector('.bbar')), 'rhythm lesson: no tab bar');
  ok(errors.length === 0, 'no page errors ' + (errors[0] || ''));
  await ctx.close();
}
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
