// Read notes (0.8.0): staff reading with letter buttons, no piano and no MIDI at all.
// Run: python3 -m http.server 8123 & node e2e/read.mjs   (SHOTS=dir saves screenshots; W, H, DSF set the size)
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const W = +(process.env.W || 380), H = +(process.env.H || 800);
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true });
await ctx.addInitScript(() => { Object.defineProperty(navigator, 'requestMIDIAccess', { value: undefined, configurable: true }); if (!localStorage.getItem('piano.settings')) localStorage.setItem('piano.settings', JSON.stringify({ round: 10, read: { len: 10, input: 'Buttons', c30: 1 } })); });
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const sleep = (ms) => page.waitForTimeout(ms);
await page.goto(URL);
await sleep(500);
const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${W}.png` }); };
const R = () => page.evaluate(() => { const r = window.__piano.state().read; return r && { key: r.task && r.task.key, letter: r.task && r.task.letter, clef: r.task && r.task.clef, errs: r.errs, show: r.show, skipped: r.skipped, done: r.done, n: r.results.length, finished: r.finished, total: r.total }; });
const text = (id) => page.evaluate((i) => document.getElementById(i).textContent.replace(/ /g, ' ').trim(), id);
const cls = () => page.evaluate(() => [...document.querySelectorAll('#rpad .lt')].map((b) => b.dataset.v + ':' + b.className.replace('lt', '').trim() + (b.disabled ? ':off' : '')).join(' '));
const press = async (l) => { await page.click(`#rpad [data-v="${l}"]`); await sleep(60); };
const item = (k) => page.evaluate((k) => window.__piano.data().items[k], k);
const other = (l, skip = []) => 'CDEFGAB'.split('').find((x) => x !== l && !skip.includes(x));

// ---- entry points without any piano
ok(!(await page.evaluate(() => !!navigator.requestMIDIAccess)), 'no Web MIDI in this browser (no piano)');
ok(/Read notes/.test(await page.textContent('.tile.wide')) && /no piano needed/.test(await page.textContent('.tile.wide')), 'Home has a Read notes tile, "no piano needed"');
await page.locator('.tile.wide').scrollIntoViewIfNeeded(); await sleep(150); await shot('01-home');
await page.locator('[data-go="practice"]:visible').first().click(); await sleep(200);
ok((await page.textContent('.seg')).startsWith('Read notes'), 'Practice has the Read notes tab first');
await page.click('[data-act="ptab"][data-v="read"]'); await sleep(150);
ok(/Clef/.test(await page.textContent('.blk.flush')) && /Buttons/.test(await page.textContent('.blk.flush')), 'Read notes tab: Clef, Round, Input = Buttons');
await shot('02-practice-read');
await page.click('[data-act="start"][data-kind="read"]'); await sleep(250);
ok(page.url().endsWith('#/read'), 'Start opens the read screen');

// ---- first screen
let r = await R();
ok(['staff:67', 'staff:60', 'staff:72'].includes(r.key), 'first notes are the landmarks: ' + r.key);
ok((await page.locator('#rpad .lt').count()) === 7 && (await page.locator('#rstaff svg.staff.one').count()) === 1, 'one staff, 7 letter buttons');
ok((await page.getAttribute('#rstaff svg', 'aria-label')) === 'Treble staff', 'treble staff');
ok(/New · Treble clef/.test(await text('rk')) && /Lines from the bottom: E G B D F/.test(await text('rs')), 'first note of a stage says how the lines are named');
const geo = await page.evaluate(() => { const b = [...document.querySelectorAll('#rpad .lt')].map((x) => x.getBoundingClientRect()); const s = document.querySelector('#rstaff svg').getBoundingClientRect(); return { minW: Math.min(...b.map((x) => x.width)), minH: Math.min(...b.map((x) => x.height)), right: Math.max(...b.map((x) => x.right)), bottom: Math.max(...b.map((x) => x.bottom)), staffH: s.height, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }; });
ok(geo.minW >= 40 && geo.minH >= 60, `buttons are thumb size: ${Math.round(geo.minW)}x${Math.round(geo.minH)}`);
ok(geo.right <= W && geo.bottom <= H && geo.sw <= geo.cw, `everything fits ${W}x${H} (pad bottom ${Math.round(geo.bottom)})`);
await shot('03-read-start');

// ---- wrong, wrong -> answer shown, then right
const first = r;
let w1 = other(r.letter);
await press(w1);
ok(new RegExp(`^Not ${w1}\\. Try again\\.$`).test(await text('rf')), 'first miss: "Not X. Try again."');
ok((await cls()).includes(w1 + ':bad:off'), 'the wrong letter turns red and is off');
await shot('04-read-wrong');
let w2 = other(r.letter, [w1]);
await press(w2);
r = await R();
ok(r.show && new RegExp(`It is ${r.letter}: the .*staff.*\\. Tap ${r.letter} to go on`).test(await text('rf')), 'second miss: the answer and where it sits: ' + await text('rf'));
ok((await cls()).includes(r.letter + ':tgt'), 'only the answer is orange');
await shot('05-read-answer-shown');
await press(r.letter);
await sleep(80);
ok(/^Correct/.test(await text('rf')) && !/first try/.test(await text('rf')), 'then the right letter counts as correct, not first try');
let it = await item(first.key);
ok(it && it.n === 1 && it.err === 2 && it.first === 0 && it.box === 0, 'stats: staff item has 1 attempt, 2 errors: ' + JSON.stringify({ n: it.n, err: it.err, box: it.box }));
await sleep(1100);
r = await R();
ok(r.n === 1 && !r.done && r.errs === 0, 'next note came by itself');

// ---- right first time: fast loop
const t0 = Date.now();
let k2 = r.key;
await press(r.letter);
ok(/^Correct · .* · first try$/.test(await text('rf')), 'right: "Correct · 1,0 s · first try"');
await shot('06-read-correct');
await sleep(600);
r = await R();
ok(r.n === 2 && r.key !== k2 && !r.done, 'next note after < 0.6 s');
it = await item(k2);
ok(it.n === 1 && it.first === 1, 'clean answer stored');
ok((await page.evaluate(() => window.__piano.data().log.slice(-1)[0].mode)) === 'read', 'attempt log mode = read');
ok(/Accuracy 100%|Accuracy 50%|Accuracy 67%/.test(await text('rAcc')) && /Median/.test(await text('rMed')), 'round stats under the buttons');

// ---- Don't know
const k3 = r.key, n3 = ((await item(k3)) || { n: 0 }).n;
await page.click('#rskip'); await sleep(80);
r = await R();
ok(r.skipped && r.show && /^It is [A-G]: the /.test(await text('rf')), "Don't know shows the answer: " + await text('rf'));
it = await item(k3);
ok(it.n === n3 + 1 && it.last > 0, "Don't know is stored once");
await press(other(r.letter)); ok((await R()).key === k3, 'a wrong letter after the answer does nothing');
await press(r.letter); await sleep(80);
r = await R();
ok(r.key !== k3 && (await item(k3)).n === n3 + 1, 'tap on the answer goes on, nothing stored twice: ' + JSON.stringify([r.key, k3, (await item(k3)).n, n3]));

// ---- finish the round with desktop keys
while (!(await R()).finished) { const x = await R(); if (x.done) { await sleep(100); continue; } await page.keyboard.press(x.letter.toLowerCase()); await sleep(520); }
await sleep(300);
ok(page.url().endsWith('#/readdone'), 'round ends on the summary');
ok(/Round done/.test(await page.textContent('.top')) && /Where you are/.test(await page.textContent('.scroll')), 'summary: result and where you are');
ok((await page.evaluate(() => { const d = window.__piano.data(); return d.rounds[d.rounds.length - 1].kind + ':' + d.rounds[d.rounds.length - 1].n; })) === 'read:10', 'round stored as kind read, 10 notes: ' + await page.evaluate(() => { const d = window.__piano.data(); return d.rounds[d.rounds.length - 1].kind + ':' + d.rounds[d.rounds.length - 1].n; }));
await shot('07-read-summary');
ok(/Practice these now/.test(await page.textContent('.btns')), 'missed notes can be repeated');
await page.click('[data-act="read-again"]'); await sleep(300);
r = await R();
ok(page.url().endsWith('#/read') && r.total >= 1 && !r.finished, 'Practice these now: a read round of the missed notes');

// ---- clef setting
await page.evaluate(() => { const c = window.__piano.cfg(); c.read.clef = 'Bass'; window.__piano.readStart(); });
await sleep(250);
r = await R();
ok(r.clef === 'bass' && (await page.getAttribute('#rstaff svg', 'aria-label')) === 'Bass staff', 'clef Bass: bass staff and bass notes only: ' + r.key);
ok(/New · Bass clef/.test(await text('rk')), 'bass stage introduced');
await shot('08-read-bass');
// ledger line note
await page.evaluate(() => { const S = window.__piano.state(); const R = S.read; const E = window.__piano.E; R.task = E.makeReadTask('staff:84'); R.intro = E.stageIntro({}, 'staff:84'); R.served++; window.__piano.paintRead(); });
await sleep(100);
await shot('09-read-ledger-C6');
ok((await page.locator('#rstaff line.sl').count()) === 5 + 2 + 2, 'C6 has two ledger lines');
await page.evaluate(() => { const S = window.__piano.state(); const R = S.read; const E = window.__piano.E; R.task = E.makeReadTask('staff:36'); R.intro = E.stageIntro({}, 'staff:36'); R.served++; window.__piano.paintRead(); });
await sleep(100);
await shot('10-read-ledger-C2');
await page.evaluate(() => { window.__piano.cfg().read.clef = 'Auto'; });

// ---- the piano trainer is untouched
await page.evaluate(() => window.__piano.go('practice')); await sleep(200);
await page.click('[data-act="ptab"][data-v="notes"]'); await sleep(100);
ok(/Prompt/.test(await page.textContent('.blk.flush')), 'Notes tab still has its Prompt Letter/Staff setting');

ok(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
