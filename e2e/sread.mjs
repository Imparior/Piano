// Staff course (0.31.0): Practice › Read notes › Course (intro cards, one new note at a time, wrong key shown on the
// staff and the keyboard, help fades), and the daily Reading block of a Today session runs the course with the
// session strip. Fake Web MIDI piano, synthetic data only.
// Run: python3 -m http.server 8123 & node e2e/sread.mjs   (SHOTS=dir saves screenshots; W, H set the size)
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const W = +(process.env.W || 412), H = +(process.env.H || 915);
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true });
await ctx.addInitScript(() => { Object.defineProperty(navigator, 'requestMIDIAccess', { value: undefined, configurable: true }); });
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const sleep = (ms) => page.waitForTimeout(ms);
const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${W}.png` }); };
const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const tap = (m) => page.evaluate((m) => { const P = window.__piano; P.note(m, true, 'midi', 70, performance.now()); P.note(m, false, 'midi', 0, performance.now() + 30); }, m);
const st = () => page.evaluate(() => { const S = window.__piano.state(); return { scr: S.screen, sri: S.sri && { id: S.sri.ids[S.sri.k], si: S.sri.si, step: S.sri.step }, sr: S.sr && { t: S.sr.t, st: S.sr.st, n: S.sr.res.length, unit: S.sr.unit } }; });
const keysOf = (t) => (t.kind === 'line' ? t.notes.map((x) => x.m) : t.kind === 'acc' ? t.ms : t.kind === 'move' ? [t.b.m] : [t.m]);

// Run the intro cards: taps on the staff and keys as each step asks
async function intros(wrongAt) {
  for (let g = 0; g < 60; g++) {
    const s = await st();
    if (s.scr !== 'srintro') return;
    const step = s.sri.step;
    if (step.seq) for (const v of step.seq) { await page.click(`[data-act="sr-tap"][data-v="${v}"]`, { force: true }); await sleep(50); }
    else if (step.tap) await page.click(`[data-act="sr-tap"][data-v="${step.tap}"]`, { force: true });
    else if (step.keys) {
      if (wrongAt && s.sri.id === wrongAt) {
        await tap(step.keys[0] + 2); await sleep(120);
        ok(await page.$('#ist .bad, #ist [class*=bad]') !== null || /not|played/i.test(await page.textContent('#if')), 'intro: a wrong key is shown (' + (await page.textContent('#if')).trim() + ')');
        await shot('sr-intro-wrong'); wrongAt = '';
      }
      for (const m of step.keys) { await tap(m); await sleep(50); }
    } else { const b = await page.$('[data-act="sr-inext"]'); if (b) await b.click(); }
    await sleep(1100);
  }
}

// ---- 1. Practice › Read notes opens the Course for a new learner
await page.goto(URL + '#/practice');
await sleep(400);
await page.click('[data-act="ptab"][data-v="read"]');
await sleep(250);
ok(!!(await page.$('[data-act="sr-start"]')), 'Read notes tab shows the staff course with Start');
ok(/C4/.test(await page.textContent('body')), 'course ladder names the first notes');
ok(await fits(), 'course setup fits the width');
await shot('sr-setup');
await page.click('[data-act="sr-start"]');
await sleep(400);
let s = await st();
ok(s.scr === 'srintro' && s.sri.id === 'staff', 'a new learner starts with the intro card "staff": ' + JSON.stringify(s.sri && s.sri.id));
ok(!!(await page.$('#ist svg')), 'intro card draws a staff');
await shot('sr-intro');
await intros('tokb');
s = await st();
ok(s.scr === 'sread' && s.sr.unit === 't1', 'after the intros the course round starts at C4 D4 E4');
const seen = await page.evaluate(() => window.__piano.data().sread.intro);
ok(['staff', 'updown', 'ledger', 'treble', 'c4', 'tokb'].every((k) => seen[k]), 'all six first intro cards are marked seen');

// ---- 2. Course round: the first note comes with its name and key, help fades with right answers
const kinds = [];
let wrongShown = false;
for (let i = 0; i < 40; i++) {
  s = await st();
  if (s.scr !== 'sread') break;
  const t = s.sr.t;
  kinds.push((t.nk || t.kind) + ':' + t.hl);
  if (i === 0) {
    ok(t.nk === 't60' && t.hl === 1, 'first task: C4 with name and key shown ' + JSON.stringify({ nk: t.nk, hl: t.hl }));
    ok(!!(await page.$('#sst svg')), 'task staff is drawn');
    await shot('sr-c4-first');
  }
  if (i === 6 && t.kind === 'note') {
    await tap(keysOf(t)[0] + 2); await sleep(150);
    const f = (await page.textContent('#sf')).trim();
    wrongShown = /too high|You played/.test(f);
    ok(wrongShown, 'wrong key: the course says what was played and what the note is: ' + f);
    await shot('sr-wrong');
  }
  for (const m of keysOf(t)) { await tap(m); await sleep(40); }
  await sleep(1500);
}
ok(kinds.length >= 10, 'round ran ' + kinds.length + ' tasks: ' + kinds.join(' '));
ok(kinds.some((k) => k.startsWith('t60:') && +k.split(':')[1] >= 3), 'C4 help faded to the staff only: ' + kinds.filter((k) => k.startsWith('t60')).join(' '));
ok(kinds.some((k) => k.startsWith('t62')), 'D4 came in after C4');
s = await st();
ok(s.scr === 'sreaddone', 'round ends on the result screen: ' + s.scr);
await shot('sr-done');
const att = await page.evaluate(() => window.__piano.data().log.filter((e) => e.mode === 'sread'));
ok(att.length >= 10 && att.every((e) => typeof e.hl === 'number'), 'every attempt is logged with its help level (' + att.length + ')');
ok(att.filter((e) => e.hl < 3).every((e) => e.dep), 'attempts with help are marked dependent (never mastery)');

// ---- 3. Today: the daily Reading block runs the course inside the session
await page.goto(URL + '#/home');
await sleep(400);
const blk = await page.evaluate(() => {
  const P = window.__piano, S = P.state();
  P.sesStart();
  const i = S.ses.blocks.findIndex((b) => b.p && b.p.track === 'rd');
  return { i, all: S.ses.blocks.map((b) => b.p && (b.p.track + ':' + (b.p.drill && b.p.drill.kind) + ':' + b.p.min)) };
});
ok(blk.i >= 0, 'a Today session has a Reading block: ' + blk.all.join(' '));
if (blk.i >= 0) {
  await page.evaluate((i) => window.__piano.sesGo(i), blk.i);
  await sleep(500);
  s = await st();
  ok(s.scr === 'sread' || s.scr === 'srintro', 'the Reading block opens the staff course: ' + s.scr);
  ok(!!(await page.$('#lhead')) && /\d:\d\d|min left/.test(await page.textContent('#lhead')), 'the lesson header with its time on the course screen');
  ok(await fits(), 'course with the strip fits the width');
  await shot('sr-session');
  await intros();
  for (let i = 0; i < 40; i++) {
    s = await st();
    if (s.scr !== 'sread') break;
    for (const m of keysOf(s.sr.t)) { await tap(m); await sleep(40); }
    await sleep(1400);
  }
  const b = await page.evaluate((i) => { const x = window.__piano.state().ses.blocks[i]; return { n: x.n, ok: x.ok, u: x.u }; }, blk.i);
  ok(b.n > 0, 'the block counts the course answers: ' + JSON.stringify(b));
  await shot('sr-session-after');
}
// ---- 5. The range of Shchedryk (0.41.3): one pass per new unit, the staff draws G5 A5, D4 E4 F4, F2 E2, minor keys
for (const unit of ['t6', 'b4', 'b5', 'iv', 'iw', 'km']) {
  await page.evaluate((unit) => {
    const P = window.__piano, d = P.data(), E = P.E, st = E.srState(d);
    for (const x of E.SR_UNITS) { for (const m of x.notes || []) st.n[E.nkOf(x.clef, m)] = { lv: 6, row: 0, bad: [] }; for (const i of x.intro || []) st.intro[i] = 1; }
    for (const i of E.SR_INTROS) st.intro[i.id] = 1;
    P.srStart(unit);
  }, unit);
  await sleep(400);
  let n = 0, kinds = new Set(), svg = true;
  for (let i = 0; i < 40; i++) {
    s = await st();
    if (s.scr !== 'sread') break;
    const t = s.sr.t;
    kinds.add(t.kind + (t.key ? ':' + t.key : '') + (t.what ? ':' + t.what : ''));
    svg = svg && !!(await page.$('#sst svg'));
    if (n === 0) await shot('sr-new-' + unit);
    for (const m of keysOf(t)) { await tap(m); await sleep(40); }
    n++;
    await sleep(1400);
  }
  s = await st();
  ok(n >= 5 && s.scr === 'sreaddone', unit + ': a round runs to its result (' + n + ' tasks, ' + [...kinds].join(' ') + ') ' + s.scr);
  ok(svg && await fits(), unit + ': every task draws its staff and fits the width');
}
// ---- 6. Reading from the piece (0.45.0): Octaves, Two staves, Notes from your piece; the staff draws both staves
const keysAll = (t) => (t.kind === 'line' ? t.notes.map((x) => x.m) : t.kind === 'octs' || t.kind === 'two' ? t.ms : [t.m]);
for (const [unit, pool] of [['oc'], ['tw'], ['pc', [{ m: 65, clef: 'treble', w: 3 }, { m: 67, clef: 'treble', w: 2 }, { m: 69, clef: 'treble', w: 1 }, { m: 48, clef: 'bass', w: 2 }]]]) {
  await page.evaluate(([unit, pool]) => {
    const P = window.__piano, d = P.data(), E = P.E, st = E.srState(d);
    for (const x of E.SR_UNITS) { for (const m of x.notes || []) st.n[E.nkOf(x.clef, m)] = { lv: 6, row: 0, bad: [] }; for (const i of x.intro || []) st.intro[i] = 1; }
    for (const i of E.SR_INTROS) st.intro[i.id] = 1;
    P.srStart(unit, pool ? { pool } : {});
  }, [unit, pool || null]);
  await sleep(400);
  let n = 0, kinds = new Set(), svg = true, wrongShown = false;
  for (let i = 0; i < 40; i++) {
    s = await st();
    if (s.scr !== 'sread') break;
    const t = s.sr.t;
    kinds.add(t.kind + (t.piece ? ':piece' : ''));
    svg = svg && !!(await page.$('#sst svg'));
    if (n === 0) await shot('sr-c2-' + unit);
    if (n === 1) { const want = keysAll(t)[0]; await tap(want + 2); await sleep(120); wrongShown = /played/i.test(await page.textContent('#sf')) && !!(await page.$('#sst .bad, #sst [class*=bad]')); }
    for (const m of keysAll(t)) { await tap(m); await sleep(40); }
    n++;
    await sleep(1400);
  }
  s = await st();
  ok(n >= 5 && s.scr === 'sreaddone', unit + ': a round runs to its result (' + n + ' tasks, ' + [...kinds].join(' ') + ') ' + s.scr);
  ok(svg && await fits(), unit + ': every task draws its staff and fits the width');
  ok(wrongShown, unit + ': a wrong key shows on the staff');
  if (unit === 'pc') ok(kinds.has('line:piece') && kinds.has('grand:piece'), 'the piece round has single notes and new lines');
}
const c2 = await page.evaluate(() => window.__piano.data().log.filter((e) => e.mode === 'sread' && e.kind === 'drill').map((e) => e.key));
ok(['sread:oct', 'sread:two', 'sread:piece'].every((k) => c2.includes(k)), 'drill rounds kept: ' + c2.join(' '));
const newKeys = await page.evaluate(() => [...new Set(window.__piano.data().log.filter((e) => e.mode === 'sread').map((e) => e.key.replace(/\d+.*/, '')))]);
ok(['bstaff:', 'staff:', 'skey:', 'smove:'].every((p) => newKeys.some((k) => k.startsWith(p))), 'attempt keys of the new units: ' + newKeys.join(' '));
const drillKeys = await page.evaluate(() => window.__piano.data().log.filter((e) => e.kind === 'drill' && e.mode === 'sread').map((e) => e.key));
ok(['sread:ivl', 'sread:ivlw', 'sread:keymin'].every((k) => drillKeys.includes(k)), 'drill rounds are kept per unit: ' + drillKeys.join(' '));
ok(errors.length === 0, 'no page errors ' + errors.join(' | '));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
