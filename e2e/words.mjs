// 0.73.0 big check F8 (claim z02): one set of status words and colours. The same bar (both hands) carries the same word on
// the Songs card, the song screen (bar map, pill, bar sheet) and the Start Learning map, and one colour means one word.
// Run: python3 -m http.server 8123 & node e2e/words.mjs   (W=832, SHOTS=dir, DSF=2)
import { createRequire } from 'module';
import { lpFixture } from './lpfix.mjs';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const W = +(process.env.W || 832), H = +(process.env.H || (W < 600 ? 915 : 900));
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const shot = async (n, sel) => { if (!shots) return; if (sel) await page.locator(sel).first().screenshot({ path: `${shots}/${n}-${W}.png` }); else await page.screenshot({ path: `${shots}/${n}-${W}.png` }); };
const word = (cls) => (/\bw-([a-z-]+)/.exec(cls) || [])[1] || '';

await page.goto(URL + '#/songs'); await sleep(600);
ok((await page.evaluate(lpFixture, { now: Date.now() })) > 40, 'fixture history stored');
await page.reload(); await sleep(900);

// Songs card: the Both row of the first piece, and its counts
const card = await page.$$eval('.strip.sm', (s) => [...s[0].querySelectorAll(':scope > .sr')].filter((r) => r.querySelector('.sl').textContent === 'Both')[0] && [...[...s[0].querySelectorAll(':scope > .sr')].pop().querySelectorAll('.c')].map((c) => ({ cls: c.className, bg: getComputedStyle(c).backgroundColor })));
ok(!!card && card.length === 69, 'Songs card: a Both row with 69 bars');
await shot('songs-card', '.blk:has(.strip.sm)');

// Start Learning map
await page.click('[data-act=gd][data-x=open]'); await sleep(500);
const guide = await page.$$eval('.gmap i', (a) => a.map((i) => ({ cls: i.className, title: i.title.replace(/^Bar \d+: /, ''), bg: getComputedStyle(i).backgroundColor })));
ok(guide.length === 69, 'Start Learning map: 69 bars');
await shot('start-learning');

// Song screen: map, pill, bar sheet
await page.click('[data-act=gd][data-x=free]'); await sleep(500);
await page.click('#handSeg [data-v=B]').catch(() => {}); await sleep(200);
await page.click('#phBtn'); await sleep(300); // 0.103.0: the map stands in the plate of the bars
await page.evaluate(() => window.__piano.setRange(0, 1)); await sleep(300);
const map = await page.$$eval('#stripw .mgrid .mc', (a) => a.map((e) => ({ cls: e.className, label: e.getAttribute('aria-label').replace(/^Bar \d+, /, ''), bg: getComputedStyle(e).backgroundColor })));
ok(map.length === 69, 'song screen map: 69 bars');
await shot('song-map', '#stripw');

const split = [];
for (let b = 0; b < 69; b++) if (!(word(card[b].cls) && word(card[b].cls) === word(guide[b].cls) && word(guide[b].cls) === word(map[b].cls) && guide[b].title === map[b].label)) split.push([b + 1, word(card[b].cls), word(guide[b].cls), word(map[b].cls)]);
ok(!split.length, 'every bar: the same word on the Songs card, Start Learning and the song map ' + JSON.stringify(split.slice(0, 5)));
const colours = {};
for (const x of [...card, ...guide, ...map]) (colours[word(x.cls)] = colours[word(x.cls)] || new Set()).add(x.bg);
const bg = Object.values(colours).map((s) => [...s].join());
ok(Object.values(colours).every((s) => s.size === 1) && new Set(bg).size === bg.length, 'one colour per word, one word per colour: ' + JSON.stringify(Object.fromEntries(Object.entries(colours).map(([k, s]) => [k, [...s]]))));
ok(Object.keys(colours).length >= 3, 'the fixture shows several words: ' + Object.keys(colours).join(', '));

// pill and bar sheet of one bar of each word
const seen = new Set();
for (let b = 0; b < 69; b++) {
  const w = word(map[b].cls);
  if (!w || seen.has(w)) continue;
  seen.add(w);
  await page.evaluate((i) => window.__piano.setRange(i, i + 1), b); await sleep(200);
  const pill = await page.textContent('#path .spill').catch(() => '');
  ok(pill.split(' · ')[0] === map[b].label, `bar ${b + 1}: pill "${pill}" = map "${map[b].label}"`);
  await page.click(`#stripw .mc[data-v="${b}"]`); await sleep(150);
  await page.click(`#stripw .mline2 [data-x=bar]`); await sleep(250);
  // the sheet has a row per hand; a bar only one hand plays has no Both row, its one row is checked against the Songs card
  // the sheet has a row per hand; a bar only one hand plays has no Both row, and its one row carries the map's word
  const chips = await page.$$eval('#sheet .row', (a) => a.map((r) => ({ h: ((r.querySelector('.hand') || {}).className || '').split(' ')[1], t: (r.querySelector('.lvchip') || {}).textContent })).filter((x) => x.t));
  const both = chips.find((x) => x.h === 'b');
  for (const x of both ? [both] : chips) ok(x.t === map[b].label, `bar ${b + 1}: bar sheet ${x.h} "${x.t}" = map "${map[b].label}"`);
  await page.click('#sheet [data-act=sheet][data-v=""]'); await sleep(150);
}
ok(!errors.length, 'no page errors: ' + errors.join(' | '));
await browser.close();
process.exit(fails ? 1 : 0);
