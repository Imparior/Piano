// Bar strips keep their own layout (0.27.1): the song bar strip (Songs list + song screen) is a grid with one row per
// hand under each other, and the Harmony Changes-on-the-beat chord strip (.cstrip) is a row of chord chips.
// In 0.18.0-0.27.0 the Harmony rules sat on .strip and turned the song strip into one wrapped line of tiny cells.
// Run: python3 -m http.server 8123 & node e2e/strips.mjs   (W=412|882, SHOTS=dir)
import { createRequire } from 'module';
import { framed, songMore } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const browser = await chromium.launch();
const W = +(process.env.W || 412), H = +(process.env.H || 915);
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true, colorScheme: 'dark' });
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const shot = async (n, el) => { if (shots) await (el ? page.locator(el).first().screenshot({ path: `${shots}/${n}-${W}.png` }) : page.screenshot({ path: `${shots}/${n}-${W}.png` })); };

// Layout of every song strip matching sel: display grid, rows stacked (each row below the one before), cells not tiny.
const songStrips = (sel) => page.$$eval(sel, (els) => els.map((s) => {
  const rows = [...s.querySelectorAll(':scope > .sr')].map((r) => r.getBoundingClientRect());
  const cells = [...s.querySelectorAll('.cells')].map((c) => c.getBoundingClientRect().width);
  const label = s.querySelector('.sl'), cell = s.querySelector('.c'), bn = s.querySelector('.bn span');
  return {
    display: getComputedStyle(s).display, rows: rows.length,
    stacked: rows.every((r, i) => !i || r.top >= rows[i - 1].bottom - 1),
    rowsFull: cells.every((w) => w >= s.getBoundingClientRect().width * 0.6),
    labelPad: label ? getComputedStyle(label).paddingLeft : '', cellW: cell ? cell.getBoundingClientRect().width : 0,
    bnPad: bn ? getComputedStyle(bn).paddingLeft : '',
  };
}));

await page.goto(URL + '#/songs');
await page.waitForTimeout(500);
// Songs (new look): a row of one-bar ticks per song, its own classes (.ribs), not the .strip the Harmony rules touched
const list = await page.$$eval('.sgrow .ribs', (els) => els.map((r) => { const c = [...r.children].map((i) => i.getBoundingClientRect()); return { display: getComputedStyle(r).display, n: c.length, w: r.getBoundingClientRect().width, row: r.closest('.sgrow').getBoundingClientRect().width, oneLine: c.every((x) => Math.abs(x.bottom - c[0].bottom) < 1) }; }));
ok(list.length >= 4, 'Songs list: a small strip on every song row: ' + list.length);
ok(list.every((s) => s.display === 'flex' && s.oneLine && s.w >= s.row * 0.8), 'Songs list: one line of ticks, the full width of the row: ' + JSON.stringify(list[0]));
await shot('s1-songs-card', '.sgrow .ribs');
await shot('s1-songs');

await songMore(page, 'shchedryk');
await page.click('#sheet [data-act=sg][data-x=go]');
await page.waitForTimeout(400);
await page.click('#phBtn'); // 0.103.0: the map stands in the plate of the bars
await page.waitForTimeout(200);
// 0.40.0: the song screen map is a grid of bars coloured by status (the pattern strip stays on the Songs list)
const big = await page.$eval('#stripw .mgrid', (g) => { const c = [...g.querySelectorAll('.mc')].map((e) => e.getBoundingClientRect()); return { display: getComputedStyle(g).display, n: c.length, minW: Math.min(...c.map((r) => r.width)), rowsOk: c.every((r, i) => !i || r.top >= c[i - 1].top - 1) }; }).catch(() => null);
ok(!!big && big.display === 'grid' && big.n >= 48 && big.rowsOk, 'song screen: one bar map grid, a cell per bar, in reading order: ' + JSON.stringify(big));
ok(!!big && big.minW >= 14, 'song screen: map cells at least 14 px wide: ' + (big && Math.round(big.minW)));
await shot('s2-song-strip', '#stripw');
await shot('s2-song');

// The Harmony chord strip: render the drill's own markup into the page and check it is a wrapped row of chips.
const chip = await page.evaluate(async () => {
  const d = document.createElement('div');
  d.className = 'blk'; d.id = 'cstripcheck';
  d.innerHTML = '<div class="cstrip"><span class="start">C<i>start</i></span><span class="ok">G<i>✓</i></span><span class="late cur">C<i>late</i></span><span class="">G<i>&nbsp;</i></span></div>';
  document.querySelector('.main').prepend(d);
  const s = d.firstChild, sp = s.querySelector('span');
  return { display: getComputedStyle(s).display, minW: getComputedStyle(sp).minWidth, pad: getComputedStyle(sp).paddingLeft, sub: getComputedStyle(s.querySelector('i')).display };
});
ok(chip.display === 'flex' && chip.minW === '38px' && chip.pad === '8px' && chip.sub === 'block', 'Harmony chord strip keeps its chips: ' + JSON.stringify(chip));
ok(!errors.length, 'no page errors ' + errors.join(' | '));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
