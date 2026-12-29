// Keyboard without looking (0.24.0): Moves, Groups of four, Chords by feel, Changes without keys, scales.
// Played end to end with a simulated piano and simulated learners (slow, average like Viktor, fast, sloppy), on a fake
// clock. Checks what a learner meets: the order rules, tempo steps, unlocks, texts, layout, no errors.
// 0.24.1: the same drills as blocks of a Today session (ONLY=session): skill rows, runs, block results, log.
// Run: python3 -m http.server 8123 & node e2e/blind.mjs   (W, H set the size; SHOTS=dir saves screenshots; ONLY=moves,groups,chords,changes,scales,session)
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const W = +(process.env.W || 832), H = +(process.env.H || 655);
const ONLY = (process.env.ONLY || 'moves,groups,chords,changes,scales,session').split(',');
const VERB = !!process.env.VERB;
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const browser = await chromium.launch();

// a learner: med = median answer ms, err = share of wrong keys, late = share of notes he does not find in time
const PERSONAS = { slow: { med: 2600, err: 0.08, late: 0.05 }, viktor: { med: 1100, err: 0.04, late: 0 }, fast: { med: 450, err: 0.01, late: 0 }, sloppy: { med: 900, err: 0.2, late: 0.05 } };

const H5 = (ids) => Object.fromEntries(ids.map((i) => [i, { now: 5, res: [] }]));
const BASE = (extra = {}) => ({ v: 2, items: {}, rounds: [], log: [], sessions: [], lessons: [], feel: { White: { open: 2, steps: { 0: { bpm: 70, n: 6, hist: [900, 800] } } } }, harmony: { ch: H5(['C', 'F', 'G', 'Am']), pairs: { 'C-G': { bpm: 60, p: 1, t: 1 } }, chains: {}, dirs: {}, build: { now: 1, res: [] } }, ...extra });

async function open(data) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, hasTouch: true, serviceWorkers: 'block' });
  await ctx.addInitScript((d) => {
    Object.defineProperty(navigator, 'requestMIDIAccess', { value: undefined, configurable: true });
    if (!localStorage.getItem('piano.data.v1')) localStorage.setItem('piano.data.v1', JSON.stringify(d));
  }, data);
  const page = framed(await ctx.newPage());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.install();
  await page.goto(URL + '#/practice');
  await page.clock.runFor(600);
  await page.clock.pauseAt(Date.now() + 1000); // the clock runs only when told (runFor)
  return { ctx, page, errors };
}
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const shot = async (page, n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${W}.png` }); };

// The bot lives in the page and uses the page's (fake) timers. kind: moves | chords
async function bot(page, kind, p, seed) {
  await page.evaluate(({ kind, p, seed }) => {
    let s = seed;
    const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
    const gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
    const delay = () => Math.max(150, p.med * Math.exp(0.35 * gauss()));
    const P = window.__piano, tap = (m, at) => { P.note(m, true, 'midi', 70, at); setTimeout(() => P.note(m, false, 'midi', 0, performance.now()), 120); };
    let seen = null, k = -1;
    clearInterval(window.__botT);
    window.__botT = setInterval(() => {
      const S = P.state();
      if (kind === 'moves') {
        const D = S.mv;
        if (!D || D.finished || D.paused || D.st !== 'wait') return;
        if (D.grp) {
          if (seen === D.cur && k === D.k) return;
          seen = D.cur; k = D.k;
          const want = D.cur.notes[D.k];
          if (rnd() < p.late / 4) return;
          setTimeout(() => { const d = P.state().mv; if (d !== D || d.st !== 'wait' || d.k !== k || d.cur !== seen) return; tap(rnd() < p.err / 2 ? want + (rnd() < 0.5 ? 2 : -1) : want, performance.now()); }, delay() * (k ? 0.8 : 1));
          return;
        }
        if (seen === D.cur) return;
        seen = D.cur;
        if (rnd() < p.late) return;
        const want = D.cur.m, wrong = rnd() < p.err;
        setTimeout(() => { const d = P.state().mv; if (d !== D || d.cur !== seen) return; tap(wrong ? want + (D.cur.mv && D.cur.mv.d > 0 ? -1 : 2) : want, performance.now()); }, delay());
      } else {
        const D = S.cf;
        if (!D || D.finished || D.paused || D.st !== 'wait' || seen === D.cur) return;
        seen = D.cur;
        if (rnd() < p.late) return;
        const r = rnd(), keys = r < p.err / 2 ? D.cur.keys.map((x) => x + 12) : r < p.err ? D.cur.keys.slice(0, 2) : D.cur.keys;
        setTimeout(() => { const d = P.state().cf; if (d !== D || d.cur !== seen) return; keys.forEach((m, i) => setTimeout(() => tap(m, performance.now()), i * 15)); }, delay() * 1.3);
      }
    }, 20);
  }, { kind, p, seed });
}
// run the clock until the round is over (or ms ran out)
async function play(page, which, ms = 120000) {
  for (let t = 0; t < ms; t += 250) {
    await page.clock.runFor(250);
    const done = await page.evaluate((w) => { const S = window.__piano.state(); return location.hash === '#/' + w + 'done' || (S[w === 'moves' ? 'mv' : 'cf'] || {}).paused; }, which);
    if (done) return true;
  }
  return false;
}

// ---------------- Moves ----------------
async function movesFor(name, steps, rounds) {
  const { ctx, page, errors } = await open(BASE());
  await page.click('[data-act="ptab"][data-v="notes"]'); await page.clock.runFor(100);
  await page.click('[data-p="notes.mode"][data-v="feel"]'); await page.clock.runFor(100);
  await page.click('[data-p="feel.kind"][data-v="moves"]'); await page.clock.runFor(100);
  ok((await page.locator('.lstep').count()) === 5, `${name}: Moves ladder has 5 steps`);
  ok(/50 bpm now/.test(await page.textContent('.lstep.now')), `${name}: step 1 starts 20 below By feel step 1 (70 → 50)`);
  ok(await fits(page), `${name}: setup fits ${W}px`);
  await shot(page, 'mv-setup-' + name);
  await bot(page, 'moves', PERSONAS[name], 7 + name.length);
  const out = [];
  for (const step of steps) {
    for (let r = 0; r < rounds; r++) {
      await page.evaluate((st) => window.__piano.mvStart(st, true), step);
      await page.clock.runFor(100);
      if (r === 0 && step === steps[0]) await shot(page, 'mv-count-' + name);
      const done = await play(page, 'moves', 200000);
      const D = await page.evaluate(() => { const S = window.__piano.state(), D = S.mv; return { res: D.res, grp: D.grp, sum: S.mvSum ? { bpm: S.mvSum.bpm, up: S.mvSum.up, why: S.mvSum.why, unlock: S.mvSum.unlock, okAll: S.mvSum.okAll, rounds: S.mvSum.rounds, med: S.mvSum.med } : null, paused: D.paused }; });
      ok(done && D.sum, `${name} step ${step + 1} round ${r + 1} ends with a result`);
      if (!D.sum) break;
      const seq = D.grp ? null : D.res.map((x) => x.m);
      if (!D.grp) {
        // the served notes (asked notes are a chain: each move from the asked note before)
        let aba = 0, three = 0, chainOk = true;
        for (let i = 1; i < D.res.length; i++) if (D.res[i].from !== D.res[i - 1].m) chainOk = false;
        for (let i = 2; i < seq.length; i++) if (seq[i] === seq[i - 2]) aba++;
        for (let i = 3; i < D.res.length; i++) { const a = D.res[i].mv, b = D.res[i - 1].mv, c = D.res[i - 2].mv; if (a && b && c && a.s === b.s && b.s === c.s && a.d === b.d && b.d === c.d) three++; }
        let abab = 0; for (let i = 3; i < seq.length; i++) if (seq[i] === seq[i - 2] && seq[i - 1] === seq[i - 3]) abab++;
        ok(chainOk, `${name} step ${step + 1}: every move counts from the note asked before (also after a miss)`);
        ok(abab === 0, `${name} step ${step + 1}: never A B A B`);
        if (step > 0) ok(aba === 0 && three === 0, `${name} step ${step + 1}: no A B A (${aba}), no move three times in a row (${three})`);
        const sizes = new Set(D.res.filter((x) => x.mv).map((x) => x.mv.s * x.mv.d));
        if (step >= 2) ok(sizes.size >= 6, `${name} step ${step + 1}: ${sizes.size} of 8 moves in the round`);
      } else {
        const starts = D.res.map((x) => x.notes[0]);
        let same = 0; for (let i = 1; i < D.res.length; i++) if (D.res[i].notes.join() === D.res[i - 1].notes.join()) same++;
        ok(same === 0, `${name} groups: never the same group twice in a row`);
        ok(D.res.every((x) => x.notes.length === 4), `${name} groups: four notes each`);
      }
      out.push(`${step + 1}:${D.sum.bpm}→${D.sum.up} ${D.sum.okAll}/${D.sum.rounds} med ${Math.round(D.sum.med)} ${D.sum.why}${D.sum.unlock != null ? ' OPEN ' + (D.sum.unlock + 1) : ''}`);
      if (r === 0 && step === steps[0]) { await shot(page, 'mv-done-' + name); ok(await fits(page), `${name}: result fits ${W}px`); }
    }
  }
  console.log(`  ${name}: ` + out.join(' | '));
  ok(!errors.length, `${name}: no page errors ${errors.slice(0, 2).join(' / ')}`);
  await ctx.close();
  return out;
}

if (ONLY.includes('moves')) {
  console.log('--- Moves');
  // a fast learner must not crawl: within three rounds of step 2 the tempo is far over the start
  const f = await movesFor('fast', [1], 3);
  const last = +(f[f.length - 1].match(/→(\d+)/) || [])[1];
  ok(last >= 75, 'fast learner: step 2 tempo jumps to where his 0,45 s answers are about 60 % of the beat (after 3 rounds ' + last + ' bpm)');
  await movesFor('viktor', [0, 1, 2, 3], 2);
  const sl = await movesFor('slow', [0, 1], 3);
  ok(sl.every((x) => !/→(\d+)/.test(x) || +x.match(/→(\d+)/)[1] >= 20), 'slow learner: never under 20 bpm');
  await movesFor('sloppy', [2], 2);
}

// ---------------- moves: a frozen look at the screens ----------------
async function moveScreens() {
  const { ctx, page, errors } = await open(BASE());
  await page.evaluate(() => window.__piano.mvStart(1, true));
  await page.clock.runFor(200);
  for (let t = 0; t < 120; t++) { await page.clock.runFor(200); if (await page.evaluate(() => window.__piano.state().mv.st === 'wait' && window.__piano.state().mv.served > 1)) break; }
  // first note done by hand, then the second: look at the chip
  let st = await page.evaluate(() => { const D = window.__piano.state().mv; return { m: D.cur.m, mv: D.cur.mv, from: D.cur.from }; });
  const txt = await page.textContent('#feel');
  ok(/from [A-G]\d/.test(txt) && /[↑↓] (step|third)/.test(txt), 'move screen: "↑ third from E4"-like line ' + txt.slice(0, 60));
  ok((await page.locator('#kbw').count()) === 0 && (await page.locator('.reveal').count()) === 0, 'move screen: no keyboard while waiting');
  await shot(page, 'mv-wait');
  await page.evaluate((m) => { const P = window.__piano; P.note(m, true, 'midi', 70, performance.now()); P.note(m, false, 'midi', 0, performance.now() + 50); }, st.m + 4 > 79 ? st.m - 5 : st.m + 4);
  await page.clock.runFor(150);
  const bad = await page.textContent('#feel');
  ok(/You played [A-G][♭♯]?\d · [A-G]\d is a (step|third) (up|down) from [A-G]\d/.test(bad) && !/comes back/.test(bad), 'wrong key: one line what was played and what the move is: ' + bad.match(/You played[^.]*\./));
  ok((await page.locator('.reveal').count()) === 0, 'wrong key: first miss is quiet, no keyboard');
  await shot(page, 'mv-wrong');
  ok(await fits(page), 'move screen fits');
  // groups
  await page.evaluate(() => window.__piano.mvStart(4, true));
  for (let t = 0; t < 30; t++) { await page.clock.runFor(200); if (await page.evaluate(() => window.__piano.state().mv.st === 'wait')) break; }
  ok((await page.locator('.grp4 > div').count()) === 4, 'groups: four names on the screen');
  ok(/start/.test(await page.textContent('.grp4')) && /[↑↓]/.test(await page.textContent('.grp4')), 'groups: arrows under the names before the skill is Practiced');
  await shot(page, 'grp-wait');
  const g = await page.evaluate(() => window.__piano.state().mv.cur.notes);
  // reading ahead: two notes in the first beat count
  await page.evaluate((g) => { const P = window.__piano; P.note(g[0], true, 'midi', 70, performance.now()); P.note(g[0], false, 'midi', 0, performance.now()); P.note(g[1], true, 'midi', 70, performance.now() + 300); P.note(g[1], false, 'midi', 0, performance.now() + 310); }, g);
  await page.clock.runFor(400);
  const k = await page.evaluate(() => window.__piano.state().mv.k);
  ok(k === 2, 'groups: the next note may be played early (reading ahead)');
  await page.evaluate((m) => { const P = window.__piano; P.note(m, true, 'midi', 70, performance.now()); P.note(m, false, 'midi', 0, performance.now() + 50); }, g[2] === 60 ? 62 : g[2] - 1 === 61 || g[2] - 1 === 63 || g[2] - 1 === 66 || g[2] - 1 === 68 || g[2] - 1 === 70 ? g[2] - 2 : g[2] - 1);
  await page.clock.runFor(200);
  ok(/This group comes back later/.test(await page.textContent('#feel')), 'groups: a wrong key ends the group, it comes back');
  await shot(page, 'grp-wrong');
  ok(!errors.length, 'move screens: no page errors ' + errors.join(' / '));
  await ctx.close();
}
if (ONLY.includes('groups')) { console.log('--- Move and group screens'); await moveScreens(); await movesFor('viktor', [4], 2); }

// ---------------- Chords by feel ----------------
async function chords() {
  // not open: two chords Practiced
  let { ctx, page, errors } = await open(BASE({ harmony: { ch: H5(['C', 'G']), pairs: {}, chains: {}, dirs: {}, build: { now: 1, res: [] } } }));
  await page.click('[data-act="ptab"][data-v="chords"]'); await page.clock.runFor(100);
  await page.click('[data-p="harmony.cmode"][data-v="feel"]'); await page.clock.runFor(100);
  const t0 = await page.textContent('.scroll');
  ok(/Opens when 3 chords are Practiced/.test(t0) && /F/.test(t0) && /Chords › Steps · F/.test(t0), 'Chords › By feel locked: names what is missing and opens Steps of F');
  await shot(page, 'cf-locked');
  await page.click('[data-act="cf-steps"]'); await page.clock.runFor(150);
  ok((await page.getAttribute('[data-p="harmony.cmode"][data-v="steps"]', 'aria-pressed')) === 'true', 'the button opens Chords › Steps');
  await ctx.close();
  for (const name of (process.env.PERS || 'viktor,fast,slow,sloppy').split(',')) {
    ({ ctx, page, errors } = await open(BASE()));
    await page.click('[data-act="ptab"][data-v="chords"]'); await page.clock.runFor(100);
    await page.click('[data-p="harmony.cmode"][data-v="feel"]'); await page.clock.runFor(100);
    if (name === 'viktor') { ok((await page.locator('.lstep').count()) === 4 && /40 bpm now/.test(await page.textContent('.lstep.now')), 'Chords by feel: 4 steps, starts at 40 (Changes 60 − 20)'); ok(await fits(page), 'chords setup fits'); await shot(page, 'cf-setup'); }
    await bot(page, 'chords', PERSONAS[name], 3 + name.length);
    const out = [];
    for (let r = 0; r < 3; r++) {
      await page.evaluate(() => window.__piano.cfStart(0, true)); await page.clock.runFor(100);
      if (name === 'viktor' && r === 0) { for (let t = 0; t < 30; t++) { await page.clock.runFor(200); if (await page.evaluate(() => window.__piano.state().cf.st === 'wait')) break; } ok(/Next: [A-G]/.test(await page.textContent('#feel')) && (await page.locator('.reveal').count()) === 0, 'chord screen: name, next chord, no keys'); await shot(page, 'cf-wait'); }
      const done = await play(page, 'chfeel', 200000);
      const D = await page.evaluate(() => { const S = window.__piano.state(); return { dbg: { st: S.cf.st, i: S.cf.i, q: S.cf.q.length, paused: S.cf.paused, hash: location.hash }, plan: S.cf.q.filter((x) => !x.again).map((x) => x.id), ids: S.cf.res.map((x) => x.to), sum: S.cfSum && { bpm: S.cfSum.bpm, up: S.cfSum.up, why: S.cfSum.why, unlock: S.cfSum.unlock, hits: S.cfSum.hits, n: S.cfSum.rounds } }; });
      ok(done && D.sum, `${name} chords round ${r + 1} ends with a result ${D.sum ? '' : JSON.stringify(D.dbg)}`);
      if (!D.sum) break;
      let rep = 0, abab = 0; for (let i = 1; i < D.ids.length; i++) if (D.ids[i] === D.ids[i - 1]) rep++;
      for (let i = 3; i < D.ids.length; i++) if (D.ids[i] === D.ids[i - 2] && D.ids[i - 1] === D.ids[i - 3]) abab++;
      const pairs = new Set(D.plan.slice(1).map((x, i) => D.plan[i] + '>' + x));
      ok(rep === 0 && abab === 0, `${name} chords: never the same chord twice in a row, never A B A B (${D.ids.join(' ')})`);
      if (r === 0) ok(pairs.size >= 11, `${name} chords: ${pairs.size} of 12 changes in the round`);
      out.push(`${D.sum.bpm}→${D.sum.up} ${D.sum.hits}/${D.sum.n} ${D.sum.why}${D.sum.unlock != null ? ' OPEN ' + (D.sum.unlock + 1) : ''}`);
      if (r === 0 && name === 'viktor') { await shot(page, 'cf-done'); ok(await fits(page), 'chords result fits'); }
    }
    console.log(`  ${name}: ` + out.join(' | '));
    ok(!errors.length, `${name} chords: no page errors ${errors.join(' / ')}`);
    await ctx.close();
  }
  // a wrong octave and two keys only: one line each
  ({ ctx, page, errors } = await open(BASE()));
  await page.evaluate(() => window.__piano.cfStart(0, true));
  for (let t = 0; t < 30; t++) { await page.clock.runFor(200); if (await page.evaluate(() => window.__piano.state().cf.st === 'wait')) break; }
  const keys = await page.evaluate(() => window.__piano.state().cf.cur.keys);
  await page.evaluate((ks) => { const P = window.__piano; ks.forEach((m) => P.note(m + 12, true, 'midi', 70, performance.now())); ks.forEach((m) => P.note(m + 12, false, 'midi', 0, performance.now())); }, keys);
  for (let t = 0; t < 40; t++) { await page.clock.runFor(20); if (await page.evaluate(() => window.__piano.state().cf.st !== 'wait')) break; }
  ok(/one octave higher · the root is [A-G]3/.test(await page.textContent('#feel')) && (await page.locator('.reveal').count()) === 0, 'wrong octave: says so, no keyboard on a first miss');
  await shot(page, 'cf-octave');
  for (let t = 0; t < 30; t++) { await page.clock.runFor(200); if (await page.evaluate(() => window.__piano.state().cf.st === 'wait')) break; }
  const k2 = await page.evaluate(() => window.__piano.state().cf.cur.keys);
  await page.evaluate((ks) => { const P = window.__piano; ks.slice(0, 2).forEach((m) => P.note(m, true, 'midi', 70, performance.now())); ks.slice(0, 2).forEach((m) => P.note(m, false, 'midi', 0, performance.now())); }, k2);
  for (let t = 0; t < 40; t++) { await page.clock.runFor(20); if (await page.evaluate(() => window.__piano.state().cf.st !== 'wait')) break; }
  ok(/down, [A-G]\d is missing/.test(await page.textContent('#feel')), 'two keys only: names the missing key');
  ok(!errors.length, 'chord screens: no page errors ' + errors.join(' / '));
  await ctx.close();
}
if (ONLY.includes('chords')) { console.log('--- Chords by feel'); await chords(); }

// ---------------- Changes: no keys during the run ----------------
async function changes() {
  const { ctx, page, errors } = await open(BASE());
  await page.evaluate(() => window.__piano.harmony.beatStart('pair', ['C', 'G']));
  await page.clock.runFor(800);
  const hid = () => page.evaluate(() => document.getElementById('kbblk').classList.contains('kbhide'));
  ok(await hid(), 'Changes: no keyboard while the click runs');
  await shot(page, 'chg-wait');
  // a wrong first chord shows the keys for two beats
  await page.evaluate(() => { const P = window.__piano; [53, 57, 60].forEach((m) => P.note(m, true, 'midi', 70, performance.now())); });
  await page.clock.runFor(100);
  ok(!(await hid()), 'Changes: a wrong chord shows the keys');
  await shot(page, 'chg-wrong');
  await page.evaluate(() => { const P = window.__piano; [53, 57, 60].forEach((m) => P.note(m, false, 'midi', 0, performance.now())); });
  await page.clock.runFor(2200);
  ok(await hid(), 'Changes: the keys hide again after two beats');
  await page.click('#bhint'); await page.clock.runFor(100);
  ok(!(await hid()), 'Changes: Hint shows the keys');
  await page.clock.runFor(2200);
  ok(await hid(), 'Changes: and hides them after two beats');
  ok(await fits(page), 'Changes fits');
  ok(!errors.length, 'Changes: no page errors ' + errors.join(' / '));
  await ctx.close();
}
if (ONLY.includes('changes')) { console.log('--- Changes'); await changes(); }

// ---------------- scales ----------------
async function scales() {
  const { ctx, page, errors } = await open(BASE());
  await page.goto(URL + '#/warmups'); await page.clock.runFor(300);
  const t = await page.textContent('.scroll');
  ok(/C major scale/.test(t) && /G major scale/.test(t) && /A minor scale/.test(t) && /F major scale/.test(t), 'Warm-ups list the four scales');
  await shot(page, 'wu-list');
  await page.click('[data-act="song-open"][data-id="wu-scale-G"]'); await page.clock.runFor(300);
  const body = await page.textContent('.scroll');
  ok(/G major scale/.test((await page.textContent('body'))), 'G scale opens in the song screen');
  ok((await page.locator('#axPerform').count()) > 0 && (await page.locator('#shMemory').count()) > 0, 'scale has Perform and From memory (0.40.0 switches): ' + (await page.$eval('.srow', (e) => e.innerHTML.slice(0, 400)).catch(() => 'no .srow')));
  await shot(page, 'scale-learn');
  // play the right hand clean in Learn twice
  const notes = await page.evaluate(() => window.__piano.state().sp.song.notes.filter((n) => n.h === 'R').map((n) => n.m));
  ok(notes.includes(78), 'G scale has F♯5');
  for (let run = 0; run < 2; run++) {
    for (const m of notes) { await page.evaluate((m) => { const P = window.__piano; P.note(m, true, 'midi', 70, performance.now()); }, m); await page.clock.runFor(150); await page.evaluate((m) => window.__piano.note(m, false, 'midi', 0, performance.now()), m); await page.clock.runFor(150); }
    await page.clock.runFor(2500);
  }
  const fb = await page.evaluate(() => { const P = window.__piano.state().sp; return { fb: P.fb, nx: P.nx, fin: P.song.fin, cleans: P.cleans }; });
  ok(fb.cleans >= 2 && fb.fin === 'R', 'two clean Learn runs of the right hand count, the scale is one hand (' + JSON.stringify(fb).slice(0, 160) + ')');
  // 0.40.0: the path chips are a status pill now; the ladder of the scale is read from the engine
  const lad = await page.evaluate(() => { const P = window.__piano, sp = P.state().sp, s = sp.song; return P.E.rhythmLadder(P.prog(), s.id, sp.from, sp.to, 'R', P.E.ladderRules(s)); });
  ok(lad && lad.tempo === 80 && lad.passes === 0, 'a scale\'s Rhythm step is two passes at 80 % (not the 60-100 % ladder): ' + JSON.stringify(lad));
  ok(!errors.length, 'scales: no page errors ' + errors.join(' / '));
  await ctx.close();
}
if (ONLY.includes('scales')) { console.log('--- Scales'); await scales(); }

// ---------------- Today session blocks (0.24.1) ----------------
// Moves step 1, Chords by feel step 1 and the G scale as technique blocks, as the generator makes them. The chords are
// at Harmony step 3 only, but the map has them Practiced by name: the session takes the map's chords.
async function session() {
  const p = PERSONAS.viktor;
  const names = Object.fromEntries(['major:C', 'major:F', 'major:G', 'minor:A'].map((k) => ['ha.name.' + k, { s: 'P', i: 1, p: 1 }]));
  const H3 = Object.fromEntries(['C', 'F', 'G', 'Am'].map((i) => [i, { now: 3, res: [] }]));
  const data = BASE({ skills: names, harmony: { ch: H3, pairs: {}, chains: {}, dirs: {}, build: { now: 1, res: [] }, feel: { open: 1, steps: { 0: { bpm: 60, n: 2, hist: [] } } } } });
  data.feel.Moves = { open: 1, steps: { 0: { bpm: 60, n: 2, hist: [] } } };
  const { ctx, page, errors } = await open(data);
  const parts = [
    { part: 'tech', min: 4, track: 'kb', skill: 'kb.moves.step', title: 'Moves: a step from the last key, no looking', drill: { kind: 'moves', step: 0 }, src: 'new', why: 'Next skill: what it builds on is ready' },
    { part: 'tech', min: 4, track: 'ha', skill: 'ha.feel.basic', title: 'C F G Am by feel, left hand', drill: { kind: 'chfeel', step: 0 }, src: 'new', why: 'Next skill: what it builds on is ready' },
    { part: 'tech', min: 4, track: 'kb', skill: 'kb.scale.G', title: 'G major scale, one octave', drill: { kind: 'scale', song: 'wu-scale-G' }, src: 'new', why: 'Next skill: what it builds on is ready' },
  ];
  const rows = await page.evaluate((parts) => {
    const P = window.__piano, S = P.state(), E = P.E, data = P.data(), songs = P.allSongs();
    P.sesStart();
    const rows = E.planRows({ parts }, { songs, data });
    return rows.map((r) => r.title || r.what || '');
  }, parts);
  await page.clock.runFor(300);
  await page.evaluate((parts) => {
    const P = window.__piano, S = P.state(), E = P.E, data = P.data(), songs = P.allSongs();
    const rows = E.planRows({ parts }, { songs, data });
    S.ses.gen = { ...S.ses.gen, parts };
    S.ses.blocks = parts.map((p, i) => ({ ...rows[i], p, runs: E.partRuns(p, { data, songs, prog: P.prog() }), ri: -1, run: null, ms: 0, n: 0, ok: 0, res: [], adj: '', bonus: 0, closed: '', steps: [] }));
    S.ses.replanned = true;
    P.sesGo(0);
  }, parts);
  await page.clock.runFor(300);
  const ses = () => page.evaluate(() => { const S = window.__piano.state(), s = S.ses, b = s.blocks[s.block]; return { screen: S.screen, block: s.block, n: b.n, ok: b.ok, u: b.u, type: b.run && b.run.type, run: b.run && { step: b.run.step, also: b.run.also, mode: b.run.mode, hands: b.run.hands, song: b.run.song }, sheet: S.sheet }; });
  const strip = async () => !!(await page.$('#lhead')) && /\d:\d\d|min left/.test(await page.textContent('#lhead'));
  // 1. Moves
  let s = await ses();
  ok(s.screen === 'moves' && s.type === 'moves' && s.run.step === 0, 'block 1 runs Moves step 1 ' + JSON.stringify(s));
  ok(await strip(), 'lesson header on Moves');
  await shot(page, 'ses-moves');
  await bot(page, 'moves', p, 11);
  for (let t = 0; t < 120000 && (await ses()).n === 0; t += 500) await page.clock.runFor(500);
  s = await ses();
  ok(s.n >= 20 && s.u === 'found', 'Moves block counts the notes found on the beat ' + JSON.stringify(s));
  const mlog = await page.evaluate(() => window.__piano.data().log.filter((e) => e.key === 'moves:step'));
  ok(mlog.length === 1 && mlog[0].bpm === 60, 'Moves round logged once as moves:step at 60 bpm');
  const st = await page.evaluate(() => { window.__piano.syncSk(); return (window.__piano.data().skills['kb.moves.step'] || {}).s; });
  ok(['I', 'P'].includes(st), 'kb.moves.step on the map: ' + st + (mlog[0] ? ' (' + mlog[0].ok + ' of ' + mlog[0].n + ')' : ''));
  // 2. Chords by feel
  await page.evaluate(() => { window.__piano.sesBlockDone(true); });
  await page.clock.runFor(200);
  await page.evaluate(() => window.__piano.sesGo(1));
  await page.clock.runFor(400);
  s = await ses();
  ok(s.screen === 'chfeel' && s.type === 'chfeel' && JSON.stringify(s.run.also) === '["C","F","G","Am"]', 'block 2 runs Chords by feel with the map chords ' + JSON.stringify(s));
  ok(await strip(), 'lesson header on Chords by feel');
  const q = await page.evaluate(() => window.__piano.state().cf.q.filter((x) => !x.again).map((x) => x.id));
  ok(new Set(q).size === 4 && q.length >= 12, 'the round has C F G Am ' + q.join(' '));
  await shot(page, 'ses-chfeel');
  await bot(page, 'chords', p, 12);
  for (let t = 0; t < 120000 && (await ses()).n === 0; t += 500) await page.clock.runFor(500);
  s = await ses();
  ok(s.n >= 12 && s.u === 'landed', 'Chords by feel block counts chords landed ' + JSON.stringify(s));
  ok((await page.evaluate(() => window.__piano.data().log.filter((e) => e.key === 'chfeel:0').length)) === 1, 'round logged as chfeel:0');
  // 3. G scale: right hand, Learn
  await page.evaluate(() => { clearInterval(window.__botT); window.__piano.sesBlockDone(true); });
  await page.clock.runFor(200);
  await page.evaluate(() => window.__piano.sesGo(2));
  await page.clock.runFor(400);
  s = await ses();
  ok(s.screen === 'song' && s.type === 'song' && s.run.song === 'wu-scale-G' && s.run.hands === 'R' && s.run.mode === 'notes', 'block 3 opens the G scale, right hand, Learn ' + JSON.stringify(s));
  ok(await strip(), 'lesson header on the scale');
  await shot(page, 'ses-scale');
  const notes = await page.evaluate(() => window.__piano.state().sp.song.notes.filter((n) => n.h === 'R').map((n) => n.m));
  for (const m of notes) { await page.evaluate((m) => window.__piano.note(m, true, 'midi', 70, performance.now()), m); await page.clock.runFor(150); await page.evaluate((m) => window.__piano.note(m, false, 'midi', 0, performance.now()), m); await page.clock.runFor(150); }
  await page.clock.runFor(2500);
  s = await ses();
  const sp = await page.evaluate(() => { const P = window.__piano.state().sp; return { runs: P.runs, cleans: P.cleans, rs: P.rs, from: P.from, to: P.to, hands: P.hands, mode: P.mode, fb: P.fb, errs: P.errs, idx: P.i }; });
  const live = await page.evaluate(() => { const S = window.__piano.state(), r = S.ses.blocks[S.ses.block].run; return { n: S.sp.runs - r.r0, ok: S.sp.cleans - r.c0 }; });
  ok(live.n === 1 && live.ok === 1 && sp.hands === 'R' && sp.to === 5, 'scale block: one clean right-hand run of the whole scale counts for the block ' + JSON.stringify(live) + ' ' + JSON.stringify(sp));
  ok(!errors.length, 'session: no page errors ' + errors.join(' / '));
  await ctx.close();
}
if (ONLY.includes('session')) { console.log('--- Today session'); await session(); }

await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
