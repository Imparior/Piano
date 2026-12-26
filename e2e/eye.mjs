// The eye button (0.44.0, plan "Practice upgrade" thread B): note letters on the song screen only while the eye is held.
// Mouse, touch, pointercancel, window blur, tab hidden, the ` key, no layout shift, the screen piano lights the next key
// only while held, the hint rows in the run record. Fake Web MIDI piano.
// Run: python3 -m http.server 8123 & node e2e/eye.mjs   (W=412 phone, W=882 Fold open; SHOTS=dir)
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };

const fakeMidi = () => {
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
for (const W of process.env.W ? [+process.env.W] : [412, 882]) {
  const H = W < 600 ? 915 : 1000;
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, hasTouch: true, colorScheme: 'dark' });
  await ctx.addInitScript(fakeMidi);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const sleep = (ms) => page.waitForTimeout(ms);
  const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${W}.png` }); };
  const sp = () => page.evaluate(() => { const P = window.__piano.state().sp; return P && { idx: P.idx, n: P.steps.length, ids: P.steps[P.idx] && P.steps[P.idx].ids, rs: P.rs, rev: P.rev }; });
  const press = async (ids, hold = 40) => { await page.evaluate((a) => a.forEach((m) => __fake.on(m)), ids); await sleep(hold); await page.evaluate((a) => a.forEach((m) => __fake.off(m)), ids); await sleep(20); };
  const count = (sel) => page.$$eval(sel, (a) => a.length).catch(() => 0);
  const open = async (from, to, hands, mode = 'notes', view = 'staff', opts = {}) => {
    await page.evaluate(([f, t, h, m, v]) => { const c = window.__piano.cfg().song; c.mode = m; c.lview = v; c.cview = v === 'blank' ? 'blank' : 'staff'; c.view = 'staff'; window.__piano.openSong('shchedryk', null, h, { from: f, to: t }); }, [from, to, hands, mode, view]);
    await sleep(350);
    if (!opts.explore && mode === 'notes') { await page.evaluate(() => { const b = document.getElementById('axLearn'); if (b) b.click(); }); await sleep(200); } // Explore always shows letters (0.50.1); the eye lives in Practice
  };
  const eyeOn = () => page.evaluate(() => document.getElementById('tl').classList.contains('eye'));
  // are the letters on screen? (visibility of the first one)
  const letters = (sel) => page.evaluate((q) => { const e = document.querySelector(q); return e ? getComputedStyle(e).visibility : 'none'; }, sel);
  const lit = () => page.evaluate(() => [...document.querySelectorAll('#kbw rect')].filter((r) => /\b(rh|lh)\b/.test(r.getAttribute('class') || '')).length);
  // where every note, the staff box and the scroll positions are: nothing may move while the letters show
  const geo = () => page.evaluate(() => {
    const r = (e) => { const b = e.getBoundingClientRect(); return [Math.round(b.x * 10) / 10, Math.round(b.y * 10) / 10, Math.round(b.width * 10) / 10, Math.round(b.height * 10) / 10]; };
    const sb = document.querySelector('#tl .stbox'), sc = document.querySelector('.scroll');
    return JSON.stringify({ notes: [...document.querySelectorAll('#tl .nh, #tl .nb .edge')].map(r), box: r(document.getElementById('tl')), svgs: [...document.querySelectorAll('#tl svg')].map(r), st: sb ? sb.scrollTop : 0, sl: document.getElementById('tl').scrollLeft, sc: sc ? sc.scrollTop : 0, eb: r(document.getElementById('eyebar')) });
  });
  const center = async () => { const h = await page.$('#eyeBtn'); await h.scrollIntoViewIfNeeded(); const b = await h.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const lastRun = () => page.evaluate(() => { const l = window.__piano.prog().log; return l[l.length - 1]; });
  await page.goto(URL + '#/songs');
  await sleep(400);
  console.log(`--- width ${W}`);

  // ---------- Explore: letters always shown (0.50.1) ----------
  await open(0, 4, 'R', 'notes', 'staff', { explore: true });
  ok(await eyeOn(), 'Explore: letters shown without holding the eye');
  ok((await letters('.staff.song .eyt')) === 'visible', 'Explore: staff letters visible');

  // ---------- Learn on the staff ----------
  await open(0, 4, 'R');
  ok(!!(await page.$('#eyeBtn')) && !(await page.$('[data-x=snames]')) && !(await page.$('[data-act=song-hide]')), 'eye button there, no Names switch');
  ok((await page.getAttribute('#eyeBtn', 'title')).includes('`'), 'the hotkey is in the button title: ' + (await page.getAttribute('#eyeBtn', 'title')));
  ok((await count('#tl .eyt')) > 0 && (await letters('#tl .eyt')) === 'hidden', 'letters are drawn but hidden (' + (await count('#tl .eyt')) + ')');
  ok((await count('#tl .nml')) === 0, 'no letter row on the staff');
  ok(!/[A-G][♭♯]?\d/.test(await page.$eval('#sfb', (e) => e.textContent)), 'first line does not name the note: ' + (await page.$eval('#sfb', (e) => e.textContent)));
  ok((await lit()) === 0, 'screen piano: the next key is not lit without the eye');
  await shot('01-hidden');
  const g0 = await geo();

  // mouse: hold = letters + lit key; release = gone
  let c = await center();
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await sleep(120);
  ok((await eyeOn()) && (await letters('#tl .eyt')) === 'visible', 'mouse hold: letters shown');
  ok((await lit()) >= 1, 'mouse hold: the next key lights on the screen piano: ' + (await lit()));
  const tx = await page.$$eval('#tl .eyt', (a) => a.slice(0, 3).map((e) => e.textContent));
  ok(tx.every((t) => /^[A-G][♭♯]?\d$/.test(t)), 'letters carry the octave: ' + tx.join(' '));
  ok((await geo()) === g0, 'no layout shift while the letters show (notes, boxes, scroll)');
  await shot('02-held');
  await page.mouse.up();
  await sleep(80);
  ok(!(await eyeOn()) && (await letters('#tl .eyt')) === 'hidden' && (await lit()) === 0, 'mouse release: letters and lit key gone at once');

  // touch (CDP): hold, release; cancel
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  c = await center();
  await touch('touchStart', [{ x: c.x, y: c.y, id: 1 }]);
  await sleep(120);
  ok(await eyeOn(), 'touch hold: letters shown');
  await touch('touchEnd', []);
  await sleep(80);
  ok(!(await eyeOn()), 'touch release: gone');
  await touch('touchStart', [{ x: c.x, y: c.y, id: 1 }]);
  await sleep(100);
  await touch('touchCancel', []);
  await sleep(80);
  ok(!(await eyeOn()), 'touch cancel: gone');

  // synthetic pointercancel, blur, tab hidden
  const down = () => page.evaluate(() => { const b = document.getElementById('eyeBtn'); b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 77, pointerType: 'touch', isPrimary: true })); });
  await down(); await sleep(60);
  ok(await eyeOn(), 'pointerdown: letters shown');
  await page.evaluate(() => document.getElementById('eyeBtn').dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 77, pointerType: 'touch' })));
  await sleep(60);
  ok(!(await eyeOn()), 'pointercancel: gone');
  await down(); await sleep(60);
  await page.evaluate(() => document.getElementById('eyeBtn').dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true, pointerId: 77, pointerType: 'touch' })));
  await sleep(60);
  ok(!(await eyeOn()), 'lost pointer capture: gone');
  await down(); await sleep(60);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await sleep(60);
  ok(!(await eyeOn()), 'window blur: gone');
  await down(); await sleep(60);
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await sleep(60);
  ok(!(await eyeOn()), 'tab hidden: gone');
  await page.evaluate(() => { delete document.hidden; });
  // a second pointer does not release the first
  await down(); await sleep(40);
  await page.evaluate(() => document.getElementById('eyeBtn').dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 5, pointerType: 'touch' })));
  await sleep(40);
  ok(await eyeOn(), 'another finger lifting does not release the hold');
  await page.evaluate(() => document.getElementById('eyeBtn').dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 77, pointerType: 'touch' })));
  await sleep(40);
  ok(!(await eyeOn()), 'the holding finger lifting releases it');

  // the ` key, and the piano keys of the keyboard are not touched by it
  await page.keyboard.down('Backquote');
  await sleep(80);
  ok(await eyeOn(), 'hotkey ` held: letters shown');
  await page.keyboard.up('Backquote');
  await sleep(60);
  ok(!(await eyeOn()), 'hotkey released: gone');

  // leaving the screen with the eye held
  await down(); await sleep(60);
  await page.evaluate(() => window.__piano.go('songs'));
  await sleep(250);
  await page.evaluate(() => window.__piano.state().sp && window.__piano.openSong('shchedryk', null, 'R', { from: 0, to: 4 }));
  await sleep(300);
  await page.evaluate(() => { const b = document.getElementById('axLearn'); if (b) b.click(); }); await sleep(200);
  ok(!(await eyeOn()), 'another screen: the eye is off when you come back');
  ok(JSON.stringify(await page.evaluate(() => window.__piano.cfg().song)).indexOf('eye') < 0, 'nothing about the eye is saved in the settings');

  // ---------- the wrong-key line never names the wanted note ----------
  await open(0, 4, 'R');
  let s = await sp();
  const want = s.ids[0];
  await press([want + 2]);
  const line = await page.$eval('#sfb', (e) => e.textContent);
  ok(/step(s)? higher on the staff \(red\) than the written note/.test(line) && !new RegExp('(^|[^A-G])' + 'x').test('') && !/it was|Next:/.test(line), 'staff wrong-key line: ' + line);
  await open(0, 4, 'R', 'notes', 'tl');
  s = await sp();
  await press([s.ids[0] + 2]);
  const l2 = await page.$eval('#sfb', (e) => e.textContent);
  ok(/too high/.test(l2) && !/it was|Next:|Go (down|up)/.test(l2), 'timeline wrong-key line: ' + l2);
  ok(!/[A-G][♭♯]?\d/.test(await page.$eval('#sfb', (e) => e.textContent.replace(/You played [A-G][♭♯]?\d/, ''))), 'timeline wrong-key line names no other note');

  // ---------- Timeline view: letters in the boxes, same behaviour ----------
  await open(0, 4, 'R', 'notes', 'tl');
  ok((await count('#tl svg.tl .nn.eyl')) > 0 && (await letters('#tl .nn.eyl')) === 'hidden', 'timeline: letters drawn, hidden');
  const gt = await geo();
  c = await center();
  await page.mouse.move(c.x, c.y); await page.mouse.down(); await sleep(120);
  ok((await letters('#tl .nn.eyl')) === 'visible' && (await lit()) >= 1, 'timeline hold: letters shown and the key lit');
  ok((await geo()) === gt, 'timeline: no layout shift');
  await page.mouse.up(); await sleep(60);
  ok((await letters('#tl .nn.eyl')) === 'hidden', 'timeline release: gone');

  // ---------- Recall: only notes already on screen get letters; Hint still lights its key; Performance has no eye ----------
  await open(0, 4, 'R', 'recall');
  ok(!!(await page.$('#eyebar')) && !(await page.$eval('#eyebar', (e) => e.hidden)), 'Recall on the staff: the eye is there');
  ok((await count('#tl .eyt')) === 0, 'Recall: nothing is shown before it is played (no letters of hidden notes)');
  await page.evaluate(() => { const P = window.__piano.state().sp; const s = P.steps[0]; window.__fake.on(s.ids[0]); window.__fake.off(s.ids[0]); });
  await sleep(150);
  ok((await count('#tl .eyt')) === 1, 'Recall: the played note has a letter');
  await open(0, 4, 'R', 'recall', 'blank');
  ok(await page.$eval('#eyebar', (e) => e.hidden), 'Recall blank panel: no eye (nothing to name)');
  await open(0, 4, 'R', 'perf');
  ok(await page.$eval('#eyebar', (e) => e.hidden), 'Performance: no eye');
  await page.keyboard.down('Backquote'); await sleep(60);
  ok(!(await eyeOn()), 'Performance: the hotkey does nothing');
  await page.keyboard.up('Backquote');

  // ---------- the run record ----------
  await open(0, 4, 'R');
  s = await sp();
  const exp0 = await page.evaluate(() => window.__piano.state().sp.steps[0].notes.map((n) => n.m).sort((a, b) => a - b));
  // a hold before the first key, then the first note
  c = await center();
  await page.mouse.move(c.x, c.y); await page.mouse.down(); await sleep(260); await page.mouse.up(); await sleep(60);
  await press((await sp()).ids);
  await press((await sp()).ids);
  // a hold at step 2
  await page.mouse.move(c.x, c.y); await page.mouse.down(); await sleep(200); await page.mouse.up(); await sleep(60);
  const exp2 = await page.evaluate(() => window.__piano.state().sp.steps[2].notes.map((n) => n.m).sort((a, b) => a - b));
  let guard = 0;
  while (!(await sp()).rev && (await sp()).idx < (await sp()).n && guard++ < 80) await press((await sp()).ids);
  await sleep(300);
  let r = await lastRun();
  ok(r && r.names === 'hold' && Array.isArray(r.hints) && r.hints.length === 2, 'finished run: names hold, two rows: ' + JSON.stringify(r && r.hints));
  const [h1, h2] = r.hints;
  ok(h1[0] <= 0 && h1[1] >= 200 && h1[2] === 0 && h1[3] === 1 && h1[4] === 0 && JSON.stringify(h1[5]) === JSON.stringify(exp0) && h1[6] === 'R', 'row 1: before the first key, bar 0, beat 1, step 0, expected notes, hand: ' + JSON.stringify(h1));
  ok(h2[0] > h1[0] && h2[1] >= 150 && h2[4] === 2 && JSON.stringify(h2[5]) === JSON.stringify(exp2) && Number.isInteger(h2[2]) && h2[3] >= 1, 'row 2: step 2, its expected notes: ' + JSON.stringify(h2));
  ok(r.hint === undefined && r.errs === 0, 'a hold is no hint and no error');
  // a run without a hold: names hold, hints []
  await sleep(1500);
  guard = 0;
  while ((await sp()).idx < (await sp()).n && guard++ < 80) await press((await sp()).ids);
  await sleep(300);
  r = await lastRun();
  ok(r.names === 'hold' && Array.isArray(r.hints) && r.hints.length === 0, 'run without a hold: hints []: ' + JSON.stringify(r.hints));
  // a broken-off run keeps its holds too
  await page.evaluate(() => window.__piano.songMode && 0);
  await open(0, 4, 'R');
  c = await center(); // Practice (a range with finished tries) has the Notes | From memory switch: the eye sits lower
  await press((await sp()).ids);
  await page.mouse.move(c.x, c.y); await page.mouse.down(); await sleep(150); await page.mouse.up(); await sleep(50);
  await page.evaluate(() => document.querySelector('[data-act=song-restart]').click());
  await sleep(300);
  const ab = await page.evaluate(() => window.__piano.prog().log.filter((e) => e.ab).pop());
  ok(ab && ab.names === 'hold' && ab.hints.length === 1 && ab.hints[0][4] === 1, 'broken-off run: its hold is in the record: ' + JSON.stringify(ab && ab.hints));
  // a hold that is still down when the run ends is closed and the letters go
  await open(0, 4, 'R');
  await press((await sp()).ids);
  await page.mouse.move(c.x, c.y); await page.mouse.down(); await sleep(100);
  guard = 0;
  while ((await sp()).idx < (await sp()).n && guard++ < 80) await press((await sp()).ids);
  await sleep(300);
  ok(!(await eyeOn()), 'run end: the eye is off even with the finger still down');
  await page.mouse.up(); await sleep(80);
  r = await lastRun();
  ok(r.hints.length === 1 && r.hints[0][1] >= 80, 'the hold open at the run end is in the record: ' + JSON.stringify(r.hints));

  // ---------- Rhythm: the key lights only while held ----------
  await open(0, 4, 'R', 'rhythm');
  ok((await lit()) === 0, 'Rhythm: no lit key without the eye');
  c = await center();
  await page.mouse.move(c.x, c.y); await page.mouse.down(); await sleep(120);
  ok((await lit()) >= 1 && (await eyeOn()), 'Rhythm: the key lights while held');
  await page.mouse.up(); await sleep(60);

  // ---------- Letters that stay on (0.99.0) ----------
  await open(0, 4, 'R');
  await page.click('#letBtn'); await sleep(120);
  ok((await page.getAttribute('#letBtn', 'aria-pressed')) === 'true' && (await letters('#tl .eyt')) === 'visible', 'Letters on: shown without holding');
  ok((await lit()) === 0, 'Letters on: the screen piano still waits for the eye');
  await shot('10-letters-on');
  guard = 0;
  while ((await sp()).idx < (await sp()).n && guard++ < 80) await press((await sp()).ids);
  await sleep(300);
  r = await lastRun();
  ok(r.names === 'on' && r.hints.length === 0, 'the run says the letters were on: ' + r.names);
  ok((await letters('#tl .eyt')) === 'visible', 'the end of a run does not switch them off');
  await page.reload(); await sleep(500);
  await open(4, 8, 'R');
  ok((await page.getAttribute('#letBtn', 'aria-pressed')) === 'true' && (await letters('#tl .eyt')) === 'visible', 'still on after a restart of the app, on other bars');
  await page.click('#letBtn'); await sleep(120);
  ok((await letters('#tl .eyt')) === 'hidden', 'tapped again: off');

  ok(errors.length === 0, 'no page errors: ' + errors.slice(0, 3).join(' | '));
  await ctx.close();
}
await browser.close();
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
