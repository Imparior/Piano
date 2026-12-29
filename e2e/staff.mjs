// Songs on the staff (0.26.0): Learn, Recall and Rhythm open on the grand staff (Timeline / Blank one tap away),
// red wrong key at its pitch, Names / Guides switches, How to read sheet, Performance unchanged.
// Fake Web MIDI piano. Run: python3 -m http.server 8123 & node e2e/staff.mjs   (W=412 phone, W=882 Fold open; SHOTS=dir)
import { createRequire } from 'module';
import { framed } from './ui.mjs';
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
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true, colorScheme: 'dark' });
  await ctx.addInitScript(fakeMidi);
  const page = framed(await ctx.newPage());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const sleep = (ms) => page.waitForTimeout(ms);
  const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${W}.png` }); };
  const sp = () => page.evaluate(() => { const P = window.__piano.state().sp; return P && { idx: P.idx, n: P.steps.length, ids: P.steps[P.idx] && P.steps[P.idx].ids, fb: P.fb, rs: P.rs, rev: P.rev }; });
  const press = async (ids, hold = 40) => { await page.evaluate((a) => a.forEach((m) => __fake.on(m)), ids); await sleep(hold); await page.evaluate((a) => a.forEach((m) => __fake.off(m)), ids); await sleep(20); };
  const text = (sel) => page.$eval(sel, (e) => e.textContent).catch(() => '');
  const count = (sel) => page.$$eval(sel, (a) => a.length).catch(() => 0);
  const open = async (from, to, hands, mode = 'notes') => {
    await page.evaluate(([f, t, h, m]) => { window.__piano.cfg().song.mode = m; window.__piano.openSong('shchedryk', null, h, { from: f, to: t }); }, [from, to, hands, mode]);
    await sleep(350);
  };
  await page.goto(URL + '#/songs');
  await sleep(400);
  console.log(`--- width ${W}`);

  // ---------- Learn: the staff is the default ----------
  await open(0, 4, 'R');
  ok((await count('#tl svg.staff.song')) >= 1 && !(await count('#tl svg.tl')), 'Learn opens on the grand staff (no timeline)');
  ok((await text('#viewSeg [aria-pressed=true]')) === 'Staff', 'View switch: Staff pressed');
  ok(!!(await page.$('#howBtn')), 'How to read button in the header');
  ok((await count('#tl svg.staff.song')) === (W < 600 ? 2 : 1), 'bars 1-4 on ' + (W < 600 ? '2 lines (2 bars a line)' : '1 line (4 bars)') + ': ' + (await count('#tl svg.staff.song')));
  ok(/^Start with the copper note\. It waits for you\.$/.test((await text('#sfb')).trim()) && !/[A-G][♭♯]?\d/.test(await text('#sfb')), 'first line points at the copper note, no letter (0.44.0, words of 0.103.0): ' + (await text('#sfb')));
  ok((await count('#tl .gdt')) > 0 && /G4/.test(await text('#tl svg.staff.song')), 'Guides on by default (G4 / F3 lines, C4)');
  ok(!(await count('#tl .nml')) && !(await page.$('[data-x=snames]')), 'no letter row and no Names switch on the staff (0.44.0: the eye shows letters)');
  ok((await count('#tl .col')) === 1, 'current step = one column');
  ok((await count('#tl .nt.r')) > 0 && !(await count('#tl .nt.l')) && (await count('#tl .rest')) > 0, 'right hand in its colour; bars 1-4 have no left hand: rests on the bass staff');
  // four notes right, then a wrong key a step above
  for (let i = 0; i < 4; i++) { const s = await sp(); await press(s.ids); }
  ok((await count('#tl g.nt.past')) >= 4, 'played notes fade: ' + (await count('#tl .nt.past')));
  let s = await sp();
  const want = s.ids[0];
  await press([want + (want % 12 === 10 ? 2 : 2)]);
  const wn = await text('#tl .wrg .wl');
  ok((await count('#tl .wrg')) === 1 && /^[A-G]/.test(wn), 'wrong key drawn red at its pitch, named: ' + wn);
  ok(/^Wrong key, (one|\d+) steps? too high\. Play on, the copper note is next\./.test(await text('#sfb')), 'wrong-key line (0.40.3: the run moved on; 0.44.0 no wanted note named): ' + (await text('#sfb')));
  await shot('01-learn-wrong');
  await press((await sp()).ids); // the next note
  ok(!(await count('#tl .wrg')), 'right key clears the red note');
  // Guides (letters come from the eye button: e2e/eye.mjs)
  await page.click('[data-act=sg][data-x=guides]');
  await sleep(150);
  ok(!(await count('#tl .gdl')), 'Guides off: no G4 / F3 lines');
  await page.click('[data-act=sg][data-x=guides]');
  await sleep(150);
  // Timeline one tap away
  await page.click('#viewSeg [data-v=tl]');
  await sleep(250);
  ok((await count('#tl svg.tl')) === 1 && !(await count('#tl svg.staff.song')) && !(await page.$('[data-act=song-hide]')), 'Timeline: the old timeline (no Names switch since 0.44.0)');
  ok(!(await page.$('#howBtn')), 'no How to read on the timeline');
  await page.click('#viewSeg [data-v=staff]');
  await sleep(250);
  ok((await count('#tl svg.staff.song')) >= 1, 'back to Staff');
  // How to read
  await page.click('#howBtn');
  await sleep(250);
  ok((await count('.sheet .howto svg.staff.song')) === 4 && (await count('#hkb svg')) === 1, 'How to read sheet: 4 staves and a keyboard');
  await shot('02-howto');
  await page.click('.sheet [data-act=sheet]');
  await sleep(200);
  ok(!(await count('.sheet .howto')), 'sheet closes');

  // ---------- both hands, bars 5-8, fingers ----------
  await open(4, 8, 'B');
  await sleep(150);
  ok((await count('#tl .nt.l:not(.off)')) > 0 && !(await count('#tl .chn2')), 'both hands: bass staff in hand colour; Shchedryk has no chord chart, no chord names');
  ok((await count('#tl .fgr')) > 0, 'fingers above / below the staves');
  await shot('03-both');

  // ---------- all bars: the box scrolls inside ----------
  await open(0, 24, 'B');
  const many = await page.$eval('#tl .stbox', (e) => ({ many: e.classList.contains('many'), sh: e.scrollHeight, ch: e.clientHeight })).catch(() => null);
  ok(many && many.many && many.sh <= many.ch + 1 && (await page.$$eval('#tl svg.staff.song', (a) => a.filter((e) => e.checkVisibility({ opacityProperty: true })).length)) <= 2, 'All bars: two lines on the screen, they swap, nothing scrolls (0.103.0 at every size): ' + JSON.stringify(many));
  ok(!(await page.$eval('#tl', (e) => e.scrollWidth > e.clientWidth + 2)), 'no sideways scroll on the staff');

  // ---------- Recall on the staff ----------
  await open(0, 4, 'R', 'recall');
  ok((await text('#viewSeg [aria-pressed=true]')) === 'Staff' && (await count('#tl svg.staff.song')) >= 1, 'Recall opens on the staff');
  ok(!(await count('#tl g.nt')) && !(await count('#tl .col')), 'Recall: clefs, key and bars only, no notes, no column');
  for (let i = 0; i < 3; i++) { s = await sp(); await press(s.ids); }
  ok((await count('#tl g.nt')) === 3, 'each note appears as it is played: ' + (await count('#tl g.nt')));
  await page.click('[data-act=sg][data-x=hint]');
  await sleep(150);
  ok((await count('#tl g.nt.hint')) === 1 && /^[A-G]/.test(await text('#tl .hl')), 'Hint = the next note in accent with its name: ' + (await text('#tl .hl')));
  s = await sp();
  await press([s.ids[0] - 1 === 69 ? 68 : s.ids[0] - 1]);
  ok((await count('#tl .wrg')) === 1, 'Recall wrong key: red head');
  await shot('04-recall-hint-wrong');
  for (let k = 0; k < 80; k++) { s = await sp(); if (s.rev || !s.ids) break; await press(s.ids); }
  s = await sp();
  ok(s.rev && (await count('#tl g.nt')) > 10 && (await count('#tl g.nt.bad')) >= 1, 'after the run all notes show, the one with a wrong key red: ' + (await count('#tl g.nt.bad')));
  await page.click('#viewSeg [data-v=blank]');
  await sleep(250);
  ok(!(await count('#tl svg.staff.song')), 'Recall Blank one tap away');
  await page.click('#viewSeg [data-v=staff]');
  await sleep(200);

  // ---------- Rhythm on the staff ----------
  await open(0, 2, 'R', 'rhythm');
  ok((await text('#viewSeg [aria-pressed=true]')) === 'Staff' && (await count('#viewSeg button')) === 3, 'Rhythm: Timeline | Staff | Blank, Staff pressed');
  ok(!(await page.$('[data-x=snames]')) && !!(await page.$('[data-x=guides]')), 'Rhythm staff: the Guides switch, no Names switch');
  await page.evaluate(() => { window.__piano.cfg().song.metro = false; window.__piano.cfg().song.rt = { err: { guided: 'perf' } }; }); // 0.67.0: Learning would stop after two missed notes
  await page.click('#runBtn');
  await sleep(200);
  s = await sp();
  await press(s.ids, 200);
  await sleep(600);
  const ph = await page.$$eval('#tl svg.staff.song .ph', (a) => a.filter((l) => l.getAttribute('visibility') === 'visible').length);
  ok(ph === 1, 'the line runs on the staff: ' + ph);
  await shot('05-rhythm-run');
  for (let k = 0; k < 40; k++) { s = await sp(); if (s.rs === 'done') break; await sleep(250); }
  ok((await sp()).rs === 'done' && (await count('#tl .lb.miss')) > 0 && (await count('#tl .nt.j-miss')) > 0, 'after the run: red blocks under the staff, missed notes outlined red');
  await shot('06-rhythm-marks');

  // ---------- Performance unchanged ----------
  await page.evaluate((m) => window.__piano.songMode(m), 'perf');
  await sleep(300);
  ok(!(await count('#tl svg.staff.song')) && !(await page.$('#viewSeg')) && /No notes on the screen/.test(await text('#tl')), 'Performance: blank as before, no View switch');

  // ---------- 0.29.1: the staff follows the current note (Viktor: "Это не двигается за актуальной нотой") ----------
  // bars 1-12 both hands = 3+ lines in a box that scrolls inside; before, it stayed on the first line (svg has no offsetTop)
  {
    const inView = () => page.evaluate(() => { const c = document.querySelector('#tl .col'), sb = document.querySelector('#tl .stbox'), sc = document.querySelector('.scroll'); if (!c || !sb) return null;
      const r = c.getBoundingClientRect(), b = sb.getBoundingClientRect(), v = sc.getBoundingClientRect(); return r.top >= Math.max(b.top, v.top) - 2 && r.bottom <= Math.min(b.bottom, v.bottom) + 2; });
    await open(0, 12, 'B');
    ok(await page.$eval('#tl .stbox', (e) => e.classList.contains('many')), 'bars 1-12 both hands: more lines than the screen shows');
    let seen = 0, out = 0, lastTop = 0;
    for (let i = 0; i < 60; i++) { const q = await sp(); if (!q.ids || q.idx >= q.n) break; await press(q.ids); await sleep(120); const v = await inView(); if (v !== null) seen++; if (v === false) out++; }
    lastTop = await page.$eval('#tl .stbox', (e) => e.scrollTop).catch(() => 0);
    ok(seen > 30 && !out && lastTop === 0, `Learn: the current note stays in view through bars 1-12 (${seen} steps, ${out} out of view, box at ${lastTop})`);
    await shot('09-follow-learn');
  }

  // ---------- warm-up (not scored) also on the staff ----------
  await page.evaluate(() => { window.__piano.cfg().song.mode = 'notes'; const w = window.__piano.allSongs().find((x) => x.warm && x.scale); window.__piano.openSong(w.id, 0); });
  await sleep(300);
  ok((await count('#tl svg.staff.song')) >= 1, 'a scale warm-up opens on the staff');

  ok(!errors.length, 'no page errors: ' + errors.join(' | '));
  await ctx.close();
}
await browser.close();
console.log(fails ? fails + ' FAILED' : 'ALL PASS');
process.exit(fails ? 1 : 0);
