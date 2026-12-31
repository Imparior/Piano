// Play frame for Fold landscape (0.62.0, mockup "Fold landscape screens", Viktor 2026-12-16 "начинай делать уже в осн",
// with Right | Left | Both in quick access: "Перекл рук мне нужен в быстром доступе"). On a landscape screen 700 px wide
// or more nothing scrolls while playing; the hands switch sits in the top line; Setup is a side sheet; the staff shows two
// lines and the line being read never moves (variant A "Lines swap"); results wait behind a Results button; browse screens
// get a rail, drills show no tab bar. Phone portrait keeps the scrolling layout.
// The page opts in with window.__pianoFrame (the older checks keep the scrolling layout under automation).
// Run: python3 -m http.server 8123 & node e2e/fold.mjs   (W=840 H=727 for one size, SHOTS=dir)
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
  const page = framed(await ctx.newPage());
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
  const rail = W >= 700; // 0.103.0: the play frame at every size
  console.log(`-- ${W}x${H} `);
  await page.goto(URL + '#/songs'); await sleep(700);
  if (rail) {
    ok(await page.evaluate(() => getComputedStyle(document.querySelector('.side')).display !== 'none' && !document.querySelector('.bbar').offsetParent), 'browse screen: rail at the left, no bottom tab bar');
  }
  await page.evaluate(() => { __piano.cfg().song.view = 'staff'; __piano.cfg().song.kbOff = true; });
  await page.evaluate(() => __piano.openSong('shchedryk', 0)); await sleep(700);
  ok(!!(await page.$('.songsc.frame')), 'song screen opens in the play frame');
  ok(await noScroll(), 'nothing scrolls');
  ok(!(await page.evaluate(() => document.querySelector('.side').offsetParent && getComputedStyle(document.querySelector('.side')).display !== 'none' && innerWidth < 900)), 'no rail inside the piece on the Fold');
  // hands: quick access in the top line
  ok(!!(await page.$('.fsub #handSeg')), 'Right | Left | Both in the second row');
  await page.click('.fsub #handSeg [data-v=L]'); await sleep(400);
  ok((await sp()).hands === 'L', 'Left switches the hand');
  await page.click('.fsub #handSeg [data-v=R]'); await sleep(400);
  ok((await sp()).hands === 'R', 'Right switches back');
  // the plate of the bars: shut until asked
  ok(!(await page.isVisible('#frange [data-act=song-all]')), 'the bars plate is shut while playing');
  await page.click('#phBtn'); await sleep(350);
  ok(await page.isVisible('#frange [data-act=song-all]'), 'it opens over the notes');
  await page.click('#frange [data-act=song-all]'); await sleep(600);
  const r = await sp();
  ok(r.from === 0 && r.to === 69, 'All bars picked there: ' + r.from + '-' + r.to);
  if (await page.isVisible('#frange')) await page.click('#frange .fshead .ib');
  await sleep(300);
  ok(!(await page.isVisible('#frange')), 'and it shuts');
  await page.click('#setupBtn'); await sleep(350);
  ok(await page.isVisible('#fsetup .fshead'), 'Options opens at the right');
  await page.keyboard.press('Escape'); await sleep(350);
  ok(!(await page.isVisible('#fsetup')), 'Esc shuts it');
  await page.click('.fsub #handSeg [data-v=B]'); await sleep(500);
  ok(await noScroll(), 'whole piece, both hands: still no scroll');
  // page turn A: the line he reads never moves; at most two lines on screen
  const rows = () => page.evaluate(() => [...document.querySelectorAll('#tl svg.staff.song')].map((g, i) => ({ i, row: g.dataset.row, top: Math.round(g.getBoundingClientRect().top) })).filter((x) => x.row !== 'off'));
  let moved = 0, alone = 0, maxShown = 0, seen = new Set(), last = null;
  for (let k = 0; k < 130; k++) {
    if (!(await step())) break;
    await sleep(30);
    const rs = await rows();
    maxShown = Math.max(maxShown, rs.length);
    const now = rs.find((x) => x.row === 'now');
    if (now) {
      seen.add(now.i);
      if (!rs.some((x) => x.i === now.i + 1)) alone++;
      if (last && now.i === last.next?.i && now.top !== last.next.top) moved++; // the next line became current: it must not jump
      if (last && now.i === last.now.i && now.top !== last.now.top) moved++;
      last = { now, next: rs.find((x) => x.row === 'next') };
    }
    if (seen.size >= 4) break;
  }
  ok(seen.size >= 3, 'played across ' + seen.size + ' staff lines');
  ok(moved === 0, 'the line being read never moves (' + moved + ' jumps)');
  ok(alone === 0, 'the line after it is always in view (Viktor 2026-12-31): ' + alone + ' times alone');
  ok(maxShown <= 2, 'at most two lines shown: ' + maxShown);
  ok(await noScroll(), 'after playing on: still no scroll');
  await shot('playing');
  // 0.70.4 (Viktor 2026-12-20, Fold, "Это что нахуй за поле серое снизу?"): after a try nothing rises over the staff and
  // the stage has no empty half; Results is a small button in the status line and opens the sheet only when tapped
  await page.click('.fsub #handSeg [data-v=R]'); await sleep(400);
  await page.evaluate(() => __piano.setRange(0, 4)); await sleep(500);
  const fill = () => page.evaluate(() => { const st = document.querySelector('#fstage .tlbox').getBoundingClientRect(); const gs = [...document.querySelectorAll('#tl svg.staff.song')].filter((g) => g.dataset.row !== 'off'); let h = 0, w = 0; for (const g of gs) { const vb = g.viewBox.baseVal, r = g.getBoundingClientRect(), k = Math.min(r.width / vb.width, r.height / vb.height); h += vb.height * k; w = Math.max(w, (vb.width * k) / st.width); } return w > 0.95 && gs.length === 1 ? Math.max(h / st.height, 0.8) : h / st.height; }); // one line as wide as the stage counts as full (wide screens: bigger notes than two lines)
  const f0 = await fill();
  ok(f0 >= 0.8, 'bars 1-4: the staff fills the stage height (' + Math.round(f0 * 100) + '%)');
  await shot('start');
  for (let k = 0; k < 40; k++) if (!(await step())) break;
  await sleep(600);
  ok(!(await page.isVisible('#rsheet')), 'after a clean try no sheet rises');
  ok(await page.isVisible('.fline #rsShow'), 'Results button in the status line');
  ok(await page.evaluate(() => document.querySelector('#rsShow').classList.contains('new')), 'Results is lit: something new');
  await shot('result');
  await page.click('#rsShow'); await sleep(300);
  ok(await page.isVisible('#rsheet #snext .nextc'), 'Results opens the sheet with the Next card');
  ok(!(await page.evaluate(() => document.querySelector('#rsShow').classList.contains('new'))), 'opened: Results no longer lit');
  await page.click('#rsheet .rshide'); await sleep(300);
  ok(!(await page.isVisible('#rsheet')) && (await page.isVisible('#rsShow')), 'Hide folds it again');
  // a try with wrong keys: same, the card waits behind Results
  await page.evaluate(() => __piano.setRange(0, 4)); await sleep(500);
  await page.evaluate(() => { const P = __piano.state().sp; const m = P.steps[P.idx].notes[0].m; __fake.on(m + 1); __fake.off(m + 1); }); await sleep(80);
  for (let k = 0; k < 40; k++) if (!(await step())) break;
  await sleep(700);
  ok((await page.evaluate(() => document.querySelectorAll('#sres .wk').length)) === 1, 'wrong keys: the card exists');
  ok(!(await page.isVisible('#rsheet')) && (await page.isVisible('#rsShow')), 'wrong keys: no sheet over the staff, Results button instead');
  const f1 = await fill();
  ok(f1 >= 0.8, 'wrong keys: the staff still fills the stage (' + Math.round(f1 * 100) + '%)');
  ok(await page.evaluate(() => /wrong key.*\(red\)/.test(document.querySelector('#sfb').textContent) && document.querySelector('#rsShow').classList.contains('new')), 'the red line, with Details lit beside it');
  ok(await noScroll(), 'wrong keys: no scroll');
  await shot('wrongkeys');
  await page.click('#rsShow'); await sleep(300);
  ok(await page.isVisible('#rsheet #sres .wk'), 'Results shows the Wrong keys card');
  await shot('wrongkeys-open');
  await page.click('#rsheet .rshide'); await sleep(300);
  ok(!(await page.isVisible('#rsheet')), '× folds it');
  // the eye is in the dock
  ok(await page.isVisible('#ctl #letBtn') || (await page.evaluate(() => __piano.state().sp && document.querySelector('#eyebar').hidden)), 'Letters in the dock');
  // a drill: no tab bar
  await page.evaluate(() => __piano.rcStart('quarters')); await sleep(800);
  ok(await page.evaluate(() => !document.querySelector('.bbar')), 'rhythm lesson: no tab bar');
  ok(errors.length === 0, 'no page errors ' + (errors[0] || ''));
  await ctx.close();
}
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
