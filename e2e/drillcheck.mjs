// Regression checks of the 0.22.5 check of the Rhythm and Keyboard drills (play-through of every drill with a simulated
// piano, plus the code review of 2026-12-11). One check per bug that was found; e2e/drills.mjs keeps the main flows.
// The page runs on Playwright's clock, paused: only run() moves the app's time, so rhythm checks are exact and fast.
// Run: python3 -m http.server 8123 & node e2e/drillcheck.mjs
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const browser = await chromium.launch();
const allErrors = [];

// A fake FP-10 with an input and an output: what the app sends to the piano is kept in __fake.sent.
const fakeMidi = () => {
  const sent = [];
  const input = { id: 'in1', name: 'FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const output = { id: 'out1', name: 'FP-10', type: 'output', state: 'connected', send: (d) => { sent.push([...d]); } };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  navigator.permissions.query = async () => ({ state: 'granted' });
  window.__fake = { sent, key: (m, on) => input.onmidimessage && input.onmidimessage({ data: [on ? 0x90 : 0x80, m, on ? 70 : 0], timeStamp: performance.now() }) };
  // count how often a sound context is closed (Listen being cut) and let a test hide the page
  window.__closed = 0;
  const A = window.AudioContext || window.webkitAudioContext;
  if (A) { const c = A.prototype.close; A.prototype.close = function () { window.__closed++; return c.call(this); }; }
  window.__hidden = false;
  Object.defineProperty(document, 'hidden', { get: () => window.__hidden, configurable: true });
};

async function open({ W = 412, H = 915, seed = null, settings = {} } = {}) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, hasTouch: true });
  await ctx.addInitScript(fakeMidi);
  await ctx.addInitScript(([s, d]) => {
    if (!localStorage.getItem('piano.settings')) localStorage.setItem('piano.settings', JSON.stringify(s));
    if (d && !localStorage.getItem('piano.data.v1')) localStorage.setItem('piano.data.v1', d);
  }, [settings, seed && JSON.stringify({ v: 2, items: {}, rounds: [], log: [], sessions: [], lessons: [], ...seed })]);
  await ctx.route('**/sw.js', (r) => r.fulfill({ status: 404, body: '' }));
  const page = framed(await ctx.newPage());
  await page.clock.install({ time: new Date('2026-12-11T15:00:00Z') });
  page.on('pageerror', (e) => allErrors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) allErrors.push(m.text()); });
  await page.goto(URL + '#/practice');
  await page.clock.runFor(600);
  await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 1000));
  const run = (ms) => page.clock.runFor(Math.max(0, Math.round(ms)));
  const key = (m, on) => page.evaluate(([m, on]) => window.__fake.key(m, on), [m, on]);
  const tap = async (m, hold = 60) => { await key(m, true); await run(hold); await key(m, false); };
  const st = (expr) => page.evaluate((e) => { const S = window.__piano.state(), data = window.__piano.data(), E = window.__piano.E; return eval(e); }, expr);
  const text = (sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, ' ').trim() : ''; }, sel);
  const screen = async (name) => { for (let k = 0; k < 80 && (await st('S.screen')) !== name; k++) await run(20); return (await st('S.screen')) === name; };
  const tab = async (t) => { await page.evaluate((t) => { const p = window.__piano; p.state().ptab = t; p.show('practice'); }, t); await run(150); };
  return { ctx, page, run, key, tap, st, text, screen, tab };
}

/* ---------- Rhythm patterns ---------- */
{
  const A = await open({ settings: { rhythm: { src: 'piece', drop: 'steady' }, lat: { ms: 200 } } });
  const { page, run, key, st, text, screen, tab } = A;
  await tab('rhythm');
  const mini = await page.evaluate(() => Math.round(document.querySelector('.plist .pmini').getBoundingClientRect().height));
  ok(mini <= 20, 'pattern list: the small preview is small (was 66 px high for one-bar patterns): ' + mini + ' px');
  await page.click('[data-p="rhythm.src"][data-v="basics"]'); await run(150);
  // Listen can be stopped and never stacks
  await page.click('[data-act="rp-listen"]'); await run(200);
  ok((await text('[data-act="rp-listen"]')) === 'Stop', 'Listen: the button turns into Stop');
  await page.click('[data-act="rp-listen"]'); await run(100);
  ok((await text('[data-act="rp-listen"]')) === 'Listen' && (await page.evaluate(() => window.__closed)) === 1, 'a second tap stops the demo');
  await page.click('[data-act="rp-listen"]'); await run(300);
  await page.click('[data-act="rp-start"]');
  ok(await screen('rhy'), 'Start opens the run');
  ok((await page.evaluate(() => window.__closed)) === 2, 'Start cuts a Listen that still plays (no second click track)');
  await run(300);
  ok((await st('S.rr.paused')) === false, 'the run is live');
  // Pause, then Start again (0.22.0 to 0.22.4: the new run came up "Stopped · Nothing was played yet" for good)
  const beat = await st('S.rr.beat');
  await run(4 * beat);
  await key(60, true); await run(300); await key(60, false);
  await page.click('[data-act="rp-pause"]'); await run(100);
  ok(/Stopped/.test(await text('#rpause')), 'Pause shows the Stopped sheet');
  await page.click('[data-act="rp-again"]'); await run(400);
  ok((await st('S.rr.paused')) === false && (await text('#rpause')) === '', 'Start again starts a new run: ' + JSON.stringify(await text('#rpause')));
  await run(1500);
  ok(/click/i.test(await text('#rfl')) && (await st('S.rr.t0')) === null, 'the click runs and waits for the first key: ' + (await text('#rfl')));
  // a run started while the run screen is open (the second run of a session block)
  await page.evaluate(() => { const P = window.__piano; P.rpStart(P.state().rr.p); }); await run(400);
  ok((await st('S.rr.paused')) === false && (await st('S.rr.started')) === true, 'a run started from the run screen is not paused at once');
  // every note 200 ms after its click, with a calibrated delay of 200 ms: on the beat (was "a little late", never a pass)
  const D = await st('({ c: S.rr.clickT0, beat: S.rr.beat, now: performance.now(), lat: S.rr.lat })');
  ok(D.lat === 200, 'the run takes the calibrated delay: ' + D.lat);
  let now = D.now;
  const at = async (t) => { if (t > now) { await run(t - now); now += Math.round(t - now); } };
  const t0 = D.c + Math.ceil((D.now - D.c) / D.beat / 4 + 1) * 4 * D.beat;
  for (let k = 0; k < 24; k++) { await at(t0 + k * D.beat + 200); await key(60, true); await at(t0 + k * D.beat + 200 + D.beat * 0.8); await key(60, false); }
  for (let k = 0; k < 100 && (await st('S.screen')) === 'rhy'; k++) await run(100);
  const sum = await st('S.rpSum && ({ pass: S.rpSum.sc.pass, on: S.rpSum.sc.onBeat, total: S.rpSum.sc.total })');
  ok(sum && sum.pass && sum.on === 24, 'played with the click as heard: 24 of 24 on the beat ' + JSON.stringify(sum));
  ok((await st('data.log.filter((e) => e.kind === "drill").pop().lat')) === 200, 'the log entry keeps the delay used');
  await A.ctx.close();
}

/* ---------- Read notes on the piano ---------- */
{
  const A = await open({ seed: { readp: { open: 4, steps: {} } }, settings: { read: { clef: 'Treble', len: 20, input: 'Piano', plen: 10 } } });
  const { page, run, key, tap, st, text, screen } = A;
  await page.evaluate(() => window.__piano.drillAct('rp2-start', 1));
  ok(await screen('readp'), 'Read on the piano opens');
  await run(200);
  const ids = [];
  for (let g = 0; g < 60 && (await st('S.screen')) === 'readp'; g++) {
    const R = await st('({ st: S.rp2.st, k: S.rp2.k, id: S.rp2.ph.id, notes: S.rp2.ph.notes.map((n) => n.m), n: S.rp2.res.length })');
    if (R.st === 'done') { await run(1300); continue; }
    if (R.k === 0) ids.push(R.id);
    await run(300); await tap(R.notes[R.k]); await run(60);
  }
  ok(ids.length === 10 && new Set(ids).size === 10, 'a round of 2-note phrases shows ten different phrases: ' + new Set(ids).size + ' of ' + ids.length);
  ok((await page.evaluate(() => window.__fake.sent.length)) === 0, 'keys played on the piano are not sent back to the piano (every note was struck twice)');
  // a key of the on-screen keyboard still sounds (through the piano when one is connected)
  await page.evaluate(() => window.__piano.drillAct('rp2-start', 3));
  await screen('readp'); await run(200);
  await page.evaluate(() => { const P = window.__piano; P.note(P.state().rp2.ph.notes[0].m, true, 'screen', 70, performance.now()); });
  ok((await page.evaluate(() => window.__fake.sent.length)) > 0, 'a key tapped on the screen still sounds');
  const mel = await st('({ total: S.rp2.total, lines: S.rp2.mel.map((c) => c.notes.map((n) => n.m).join("-")) })');
  ok(mel.total === 10 && new Set(mel.lines).size === mel.lines.length, 'Melodies you know: every chunk is a different line of notes (' + mel.lines.length + ' chunks, round of ' + mel.total + ')');
  await A.ctx.close();
  // on the Fold (open, 832 x 655) "Don't know" is on the screen
  const F = await open({ W: 832, H: 655, seed: { readp: { open: 4, steps: {} } }, settings: { read: { clef: 'Auto', len: 20, input: 'Piano', plen: 10 } } });
  for (const step of [1, 3]) {
    await F.page.evaluate((s) => window.__piano.drillAct('rp2-start', s), step);
    await F.screen('readp'); await F.run(200);
    const b = await F.page.evaluate(() => Math.round(document.querySelector('#rshow').getBoundingClientRect().bottom));
    ok(b <= 655, `Fold: step ${step + 1} keeps "Don't know" on the screen (bottom ${b} of 655)`);
  }
  await F.ctx.close();
}

/* ---------- Notes Classic: one-minute check ---------- */
{
  const A = await open({ settings: { notes: { keys: 'All', octave: 'Exact', span: 'wide', prompt: 'Letter', hands: 'One', mode: 'classic', len: '1min', zone: 'new' } } });
  const { page, run, tap, st, text, screen, tab } = A;
  await tab('notes');
  await page.click('[data-act="ck-start"]');
  ok(await screen('check'), 'the check opens');
  const asked = [];
  let skipped = null;
  for (let i = 0; i < 26; i++) {
    for (let k = 0; k < 40 && (await st('S.ck.st')) !== 'wait'; k++) await run(100);
    const T = await st('({ key: S.ck.task.key, m: S.ck.task.m })');
    asked.push(T.key);
    await run(500);
    if (i === 2) { await page.click('#ckskip'); await run(50); skipped = T.key; ok(/It does not come back in this check/.test(await text('#tf')), 'Skip says so: ' + (await text('#tf'))); continue; }
    await tap(T.m);
  }
  ok(new Set(asked).size === asked.length, 'a check asks no key twice (a skipped key was back two notes later): ' + new Set(asked).size + ' of ' + asked.length);
  // the minute is practice time: it stands while the app is hidden
  for (let k = 0; k < 40 && (await st('S.ck.st')) !== 'wait'; k++) await run(100);
  const left = async () => st('Math.round(60000 - (performance.now() - S.ck.start))');
  const before = await left();
  await page.evaluate(() => { window.__hidden = true; });
  await run(30000);
  await page.evaluate(() => { window.__hidden = false; });
  await run(600);
  const after = await left();
  ok((await st('S.screen')) === 'check' && before - after < 2000, `30 s away do not use up the minute (left ${before} ms, then ${after} ms)`);
  await page.evaluate(() => window.__piano.ckFinish()); await run(300);
  ok(await screen('checkdone'), 'the check ends on its result');
  await A.ctx.close();
}

/* ---------- By feel ---------- */
{
  const A = await open({ seed: { feel: { White: { open: 1, steps: { 0: { bpm: 120, n: 2, hist: [400] } } } } }, settings: { notes: { mode: 'feel' }, feel: { keys: 'White' } } });
  const { page, run, tap, st, text, screen } = A;
  await page.evaluate(() => window.__piano.feelStart(0));
  ok(await screen('feel'), 'By feel opens');
  let late = null, n = 0;
  for (let g = 0; g < 4000 && (await st('S.screen')) === 'feel'; g++) {
    const f = await st('({ st: S.feel.st, m: S.feel.cur && S.feel.cur.m, again: !!(S.feel.cur && S.feel.cur.again), i: S.feel.i })');
    if (f.st !== 'wait') { await run(40); continue; }
    n++;
    if (n === 5 && late === null) { late = f.m; await run(560); continue; } // let this one run out: late, no wrong key
    await run(150); await tap(f.m); await run(30);
  }
  ok(await screen('feeldone'), 'the round ends on its result');
  const r = await st('data.rounds[data.rounds.length - 1]');
  ok(r.kind === 'feel' && r.n === 21 && r.ni === 20 && r.oki === 19, 'the round stores the first-try numbers without the note that came back: ' + JSON.stringify(r));
  const item = await st(`data.items['pitch:${late}']`);
  ok(item && item.err === 0, 'a note that only ran out of time is not an error of that key: ' + JSON.stringify(item && { n: item.n, err: item.err }));
  ok(new RegExp('late').test(await text('.chips')), 'Missed or slow lists the late note: ' + (await text('.chips')));
  // the next step starts near this tempo, not at 30 bpm again
  const sum = await st('({ unlock: S.feelSum.unlock, up: S.feelSum.up })');
  await page.evaluate(() => window.__piano.feelStart(1));
  await screen('feel'); await run(100);
  ok(sum.unlock === 1 && (await st('S.feel.step')) === 1 && (await st('S.feel.bpm')) === 60, `step 2 opens and starts at 60 bpm (step 1 goes on at ${sum.up}): ` + (await st('S.feel.bpm')));
  await A.ctx.close();
}

/* ---------- Shifts ---------- */
{
  const A = await open({ seed: { shift: { open: 2, steps: { 0: { bpm: 120, n: 2, hist: [500] } } } }, settings: { notes: { mode: 'shift' } } });
  const { page, run, key, st, text, screen } = A;
  await page.evaluate(() => window.__piano.drillAct('sh-start', 0));
  ok(await screen('shift'), 'Shifts opens');
  for (let k = 0; k < 200 && (await st('S.sh.st')) !== 'wait'; k++) await run(50);
  const fit = await page.evaluate(() => { const r = document.querySelector('#ring').getBoundingClientRect(), box = document.querySelector('.shift .pos').parentElement.getBoundingClientRect(); return { in: box.left >= r.left && box.right <= r.right, w: Math.round(box.width), ring: Math.round(r.width), posw: !!document.querySelector('.shift .posw') }; });
  ok(fit.in && fit.posw, 'the place name fits the ring, "position" on its own line: ' + JSON.stringify(fit));
  // the whole hand in the position is a landing (was a miss that said "one key too high")
  const T = await st('({ thumb: S.sh.cur.thumb, pinky: S.sh.cur.pinky })');
  for (const m of [T.thumb, T.thumb + 2, T.thumb + 4, T.thumb + 5, T.pinky]) await key(m, true);
  await run(300);
  ok((await st('S.sh.res[0].ok')) === true, 'thumb and pinky right with the fingers between them down too: landed');
  for (const m of [T.thumb, T.thumb + 2, T.thumb + 4, T.thumb + 5, T.pinky]) await key(m, false);
  // two places never come strictly in turn
  const ids = await st('S.sh.q.map((x) => x.id)');
  let abab = 0;
  for (let i = 3; i < ids.length; i++) if (ids[i] === ids[i - 2] && ids[i - 1] === ids[i - 3]) abab++;
  ok(abab === 0 && new Set(ids).size === 3, 'the round goes over all three places, never two of them in turn: ' + ids.join(' '));
  await page.evaluate(() => window.__piano.drillAct('sh-close')); await run(200);
  await page.evaluate(() => window.__piano.drillAct('sh-start', 1));
  await screen('shift'); await run(100);
  ok((await st('S.sh.bpm')) === 60, 'a step never played starts near the tempo of the step below (60, not 30): ' + (await st('S.sh.bpm')));
  await A.ctx.close();
}

/* ---------- A round that nobody plays waits (By feel and Shifts) ---------- */
{
  const A = await open({ settings: { notes: { mode: 'feel' }, feel: { keys: 'White' } } });
  const { page, run, tap, st, text, screen } = A;
  await page.evaluate(() => window.__piano.feelStart(0));
  await screen('feel');
  // two notes played, then nobody at the piano
  for (let n = 0, g = 0; n < 2 && g < 400; g++) { const f = await st('({ st: S.feel.st, m: S.feel.cur && S.feel.cur.m })'); if (f.st !== 'wait') { await run(40); continue; } await run(300); await tap(f.m); await run(30); n++; }
  await run(60000);
  const f1 = await st('({ paused: S.feel.paused, away: S.feel.away, n: S.feel.res.length, late: S.feel.res.filter((x) => x.late).length, screen: S.screen })');
  ok(f1.screen === 'feel' && f1.paused && f1.away && f1.late >= 3 && f1.n === f1.late + 2, // 3 idle notes AND 8 s without a key (IDLE_N, IDLE_MS): fast rounds take a 4th
   'By feel: after 3 notes without a key the round waits (it ran to its end and stored 20 misses): ' + JSON.stringify(f1));
  ok(/No key for 3 notes/.test(await text('.pausebg')), 'the pause sheet says why: ' + (await text('.pausebg')));
  await page.click('[data-act="feel-resume"]'); await run(100);
  ok(!(await st('S.feel.paused')) && !(await st('S.feel.away')), 'Resume goes on');
  // a learner who is slow but there is not stopped: every note runs out, the shown key is pressed after it
  let lates = 0;
  for (let g = 0; g < 3000 && lates < 5 && (await st('S.screen')) === 'feel' && !(await st('S.feel.paused')); g++) {
    const f = await st('({ st: S.feel.st, m: S.feel.cur && S.feel.cur.m })');
    if (f.st === 'late') { lates++; await tap(f.m); await run(4100); continue; }
    await run(100);
  }
  ok(lates === 5 && !(await st('S.feel.paused')), 'five notes too late, but a key after each: the round goes on (' + lates + ')');
  await A.ctx.close();

  const B = await open({ settings: { notes: { mode: 'shift' } } });
  await B.page.evaluate(() => window.__piano.shStart(0));
  await B.screen('shift');
  await B.run(120000);
  const s1 = await B.st('({ paused: S.sh.paused, away: S.sh.away, n: S.sh.res.length, screen: S.screen })');
  ok(s1.screen === 'shift' && s1.paused && s1.away && s1.n === 3, 'Shifts: after 3 moves without a key the round waits: ' + JSON.stringify(s1));
  ok(/No key for 3 moves/.test(await B.text('.pausebg')), 'its pause sheet says why');
  const ses = await B.st('data.sessions.reduce((a, x) => a + x.ms, 0)');
  ok(ses < 30000, 'and the time away is not practice time (' + Math.round(ses / 1000) + ' s counted of 120 s)');
  await B.page.click('[data-act="sh-end"]'); await B.screen('shiftdone');
  const s2 = await B.st('({ screen: S.screen, why: S.shSum && S.shSum.why, bpm: (data.shift && data.shift.steps[0] || {}).bpm })');
  ok(s2.screen === 'shiftdone' && s2.why === 'short', 'End round: stored as ended early, the tempo stays: ' + JSON.stringify(s2));
  await B.ctx.close();
}

/* ---------- Progress, full stats export, Restore on another device ---------- */
{
  const T = Date.parse('2026-12-11T15:00:00Z'), H = 3600000;
  const item = (n, first, last) => ({ n, first, err: n - first, hints: 0, streak: first, avg: 1100, last, box: 2, conf: {}, ind: { n, first, last } });
  // synthetic data in the shapes the drills write
  const seed = {
    items: { 'pitch:60': item(6, 6, T - H), 'pitch:62': item(5, 4, T - H) },
    rounds: [{ t: T - 2 * H, kind: 'note', n: 10, ok: 8, med: 2100, ni: 8, oki: 7 }, { t: T - H, kind: 'feel', n: 22, ok: 20, med: 900, bpm: 40, step: 0, ni: 20, oki: 18 }],
    log: [
      { t: T - 2 * H, kind: 'note', key: 'note:0', first: true, ms: 2000, errs: 0, hints: 0, dep: [] },
      { t: T - 2 * H + 1, kind: 'note', key: 'note:5', first: false, ms: 3000, errs: 1, hints: 0, dep: [] },
      { t: T - 2 * H + 2, kind: 'note', key: 'note:5', first: true, ms: 1500, errs: 0, hints: 0, dep: ['again'] },
      { t: T - H, kind: 'drill', key: 'pat:quarters', mode: 'pattern', bpm: 60, n: 24, ok: 24, tags: ['pulse'], pass: 1, miss: 0, extra: 0 },
      { t: T - H + 1, kind: 'drill', key: 'pat:halves', mode: 'pattern', bpm: 60, n: 18, ok: 12, tags: ['quarters'], pass: 0, miss: 2, extra: 0 },
      { t: T - H + 2, kind: 'drill', key: 'shift:pos', mode: 'shift', step: 0, bpm: 55, n: 16, ok: 15, miss: 1, med: 1200 },
    ],
    feel: { White: { open: 2, steps: { 0: { bpm: 55, n: 4, hist: [950, 900], fell: { bpm: 60, ok: 1 } } } } },
    shift: { open: 3, steps: { 0: { bpm: 70, n: 5, hist: [1300, 1200] }, 1: { bpm: 50, n: 2, hist: [1250] } } },
    readp: { open: 2, steps: { 0: { n: 3, best: 10, hist: [0.8, 1] } } },
    pat: { quarters: { bpm: 66, n: 3, pass: 0, best: 60, last: { t: T - H, pass: 1, on: 24, total: 24 } } },
    skills: { 'kb.shifts': { s: 'P', i: T - 30 * H, p: T - 20 * H, ok: 0, c: T - 20 * H, t: T - H } },
    harmony: { ch: { C: { now: 4, res: {}, bpm: 40, t: T - 5 * H } }, pairs: { 'C-G': { bpm: 50, p: T - 4 * H, t: T - 4 * H } }, chains: {}, dirs: { 'C>G': [[1, 400, 50]] }, build: { now: 3, res: {} } },
  };
  const A = await open({ W: 832, H: 655, seed });
  const { page, run, st, text } = A;
  await page.evaluate(() => { location.hash = '#/progress'; }); await run(400);
  const hist = await text('.scroll');
  ok(/Notes by feel[^%]*2 not on your own 90 ?%/.test(hist), 'Progress history: a By feel round shows its own first tries (18 of 20), not 20 of 22: ' + (hist.match(/Notes by feel.{0,60}/) || [''])[0]);
  ok(/^50 ?%$/.test(await text('#indAcc')) && /1 of 2 tasks · 1 retries/.test(hist), 'First try on your own counts the two independent tasks only: ' + (await text('#indAcc')) + ' · ' + (hist.match(/\d+ of \d+ tasks[^.]{0,60}/) || [''])[0]);
  // full stats export: drill runs have their own summary
  await page.click('[data-act="export-stats"]'); await run(100);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.sheet [data-act="export-stats"][data-v="90"]')]);
  const file = JSON.parse(require('fs').readFileSync(await dl.path(), 'utf8'));
  ok(file.summary.drill && file.summary.drill.runs === 3 && file.summary.drill.units === 58 && file.summary.drill.ok === 51 && file.summary.drill.passed === 1 && file.summary.drill.share === 0.879, 'export: drill runs are summed as runs / units / on the beat or landed: ' + JSON.stringify(file.summary.drill));
  ok(file.summary.note.attempts === 3 && file.summary.note.independent === 2, 'export: note tasks keep their summary: ' + JSON.stringify({ a: file.summary.note.attempts, i: file.summary.note.independent }));
  ok(file.shift && file.shift.open === 3 && file.pat && file.readp && file.harmony && file.skills && file.feel.White.steps[0].fell, 'export: the drills\' own state is in the file');
  // the backup text of this device
  await page.click('[data-act="sheet"][data-v="export"]'); await run(200);
  const backup = await page.inputValue('#sheetText');
  await A.ctx.close();

  // another device: fresh, with a little practice of its own, then Restore
  for (const [what, textIn] of [['backup', backup], ['full stats file', JSON.stringify(file)]]) {
    const B = await open({ W: 832, H: 655, seed: { shift: { open: 1, steps: { 0: { bpm: 35, n: 1, hist: [2000] } } }, skills: { 'kb.shifts': { s: 'I', i: T - 100, t: T - 50 } } } });
    await B.page.evaluate(() => { location.hash = '#/progress'; }); await B.run(400);
    await B.page.click('[data-act="sheet"][data-v="import"]'); await B.run(200);
    await B.page.fill('#sheetText', textIn);
    await B.page.click('[data-act="merge"]'); await B.run(400);
    const d = await B.st('({ shift: data.shift, readp: data.readp, pat: data.pat, sk: data.skills["kb.shifts"], h: data.harmony, feel: data.feel, songs: data.songs, rounds: data.rounds.length })');
    ok(d.shift && d.shift.open === 3 && d.shift.steps[0].n === 5 && d.shift.steps[0].bpm === 70 && d.shift.steps[1], `Restore of a ${what}: the Shifts ladder comes over (was: kept only when this device had none)`);
    ok(d.readp && d.readp.open === 2 && d.pat && d.pat.quarters && d.pat.quarters.bpm === 66, `Restore of a ${what}: Read on the piano and the pattern tempos come over`);
    ok(d.sk && d.sk.s === 'P', `Restore of a ${what}: a Practiced skill stays Practiced: ` + JSON.stringify(d.sk && d.sk.s));
    ok(d.h && d.h.ch && d.h.ch.C.now === 4 && d.h.pairs['C-G'].p && d.h.build.now === 3, `Restore of a ${what}: chord steps, pairs and Build a chord come over`);
    ok(d.feel && d.feel.White.open === 2 && d.feel.White.steps[0].fell && d.feel.White.steps[0].fell.bpm === 60, `Restore of a ${what}: By feel comes over with its tempo memory`);
    ok(d.songs === undefined && d.rounds === 2, `Restore of a ${what}: rounds are there, no song block is stored in the task data`);
    const stored = await B.page.evaluate(() => JSON.parse(localStorage.getItem('piano.data.v1')));
    ok(stored.shift && stored.shift.open === 3 && stored.songs === undefined, `Restore of a ${what}: saved on the device`);
    await B.ctx.close();
  }
}

/* ---------- 0.23.1: backup with songs and settings, Rhythm pass with one missed note, Progress numbers, By feel under 30 ---------- */
{
  const T = Date.parse('2026-12-11T15:00:00Z');
  // device A: some song progress, an imported song, own settings
  const A = await open({ W: 832, H: 655, settings: { round: 40, notes: { keys: 'All' }, midiIn: 'in-A', lat: { ms: 120, t: T } } });
  await A.page.evaluate((T) => {
    localStorage.setItem('piano.songs.v1', JSON.stringify({ v: 2, songs: { ode: { ranges: { '0-4': { modes: { R: { runs: 5, clean: 3, streak: 2, best: 2, errs: 3, avgMs: 9000, bestTempo: 80, missed: {}, last: T } } } }, bars: {} } }, log: [{ t: T - 5000, song: 'ode', range: '0-4', hands: 'R', mode: 'notes', errs: 0 }] }));
    localStorage.setItem('piano.songs.lib', JSON.stringify([{ id: 'imp1', title: 'My tune', bpm: 90, notes: [{ m: 60, t: 0, d: 1, h: 'R' }], phrases: [], sigs: [{ t: 0, n: 4, d: 4 }] }]));
  }, T);
  await A.page.reload(); await A.run(600);
  await A.page.evaluate(() => { location.hash = '#/progress'; }); await A.run(400);
  await A.page.click('[data-act="sheet"][data-v="export"]'); await A.run(200);
  const backup = await A.page.inputValue('#sheetText');
  const bo = JSON.parse(backup);
  ok(bo.songs && bo.songs.progress && bo.songs.progress.songs.ode && bo.settings && bo.settings.round === 40, 'backup: song progress and settings are in the text (were not until 0.22.5)');
  await A.ctx.close();
  // device B: its own MIDI port and delay, a song it played more, then Restore
  const B = await open({ W: 832, H: 655, settings: { midiIn: 'in-B', lat: { ms: 60, t: T } } });
  await B.page.evaluate((T) => localStorage.setItem('piano.songs.v1', JSON.stringify({ v: 2, up: 2, songs: { shchedryk: { ranges: { '0-2': { modes: { B: { runs: 9, last: T } } } }, bars: {} } }, log: [{ t: T - 1000, song: 'shchedryk', range: '0-2' }] })), T);
  await B.page.reload(); await B.run(600);
  await B.page.evaluate(() => { location.hash = '#/progress'; }); await B.run(400);
  await B.page.click('[data-act="sheet"][data-v="import"]'); await B.run(200);
  await B.page.fill('#sheetText', backup);
  await B.page.click('[data-act="merge"]'); await B.run(400);
  const b = await B.page.evaluate(() => ({ prog: JSON.parse(localStorage.getItem('piano.songs.v1')), lib: JSON.parse(localStorage.getItem('piano.songs.lib') || '[]'), cfg: JSON.parse(localStorage.getItem('piano.settings')), msg: document.querySelector('.sheet') && document.querySelector('.sheet').innerText }));
  ok(b.prog.songs.ode && b.prog.songs.ode.ranges['0-4'].modes.R.runs === 5 && b.prog.songs.shchedryk.ranges['0-2'].modes.B.runs === 9 && b.prog.log.length === 2, 'Restore: song progress merged, this device\'s own song kept');
  ok(b.lib.some((x) => x.id === 'imp1'), 'Restore: the imported song comes over');
  ok(b.cfg.round === 40 && b.cfg.notes.keys === 'All' && b.cfg.midiIn === 'in-B' && b.cfg.lat.ms === 60, 'Restore: settings come over, MIDI port and delay of this device stay');
  ok(/songs updated/.test(b.msg) && /settings restored/.test(b.msg), 'Restore: the sheet says what came over: ' + b.msg.replace(/\s+/g, ' '));
  await B.page.click('[data-act="undo-merge"]'); await B.run(300);
  const u = await B.page.evaluate(() => ({ prog: JSON.parse(localStorage.getItem('piano.songs.v1')), cfg: JSON.parse(localStorage.getItem('piano.settings')) }));
  ok(!u.prog.songs.ode && u.cfg.round !== 40, 'Undo puts song progress and settings back too');
  await B.ctx.close();
}
{
  // Rhythm: one missed note in a run passes, two do not, and Not yet says why
  const A = await open({ settings: { rhythm: { src: 'basics', drop: 'steady', rc0: 1 } } });
  const { page, run, key, st, text, screen, tab } = A;
  for (const [skip, want] of [[[5], true], [[5, 14], false]]) {
    await tab('rhythm');
    await page.click('[data-act=rp-start]'); await screen('rhy');
    const D = await st('({ p: S.rr.p, beat: S.rr.beat, clickT0: S.rr.clickT0, bars: E.patRunBars(S.rr.p), now: performance.now() })');
    const t0 = D.clickT0 + D.p.sig * D.beat, ev = [];
    let k = 0;
    D.bars.forEach((bar, bi) => { for (const [s0, ln] of bar) { if (!skip.includes(k++)) { const x = t0 + (bi * D.p.sig + s0) * D.beat; ev.push([x, 1], [x + ln * D.beat * 0.9, 0]); } } });
    ev.sort((x, y) => x[0] - y[0]);
    let now = D.now;
    for (const [x, d] of ev) { if (x > now) { await run(x - now); now += Math.round(x - now); } await key(60, !!d); }
    for (let g = 0; g < 200 && (await st('S.screen')) === 'rhy'; g++) await run(50);
    const r = await st('({ pass: S.rpSum.sc.pass, missed: S.rpSum.sc.missed })');
    ok(r.pass === want && r.missed === skip.length, `Rhythm: ${skip.length} missed note(s) = ${want ? 'pass' : 'not yet'} (one missed note failed a run until 0.22.5)`);
    if (!want) ok(/2 missed notes \(at most 1\)/.test(await text('.banner')), 'Rhythm: Not yet says why: ' + (await text('.banner')));
  }
  await A.ctx.close();
}
{
  // Progress: an item at 100 % is no weak point; Median time is not mixed with By feel
  const T = Date.parse('2026-12-11T15:00:00Z');
  const it = (n, first, avg) => ({ n, first, err: n - first, hints: 0, streak: first, avg, last: T - 60000, box: 1, conf: {}, ind: { n, first, last: T - 60000 } });
  const A = await open({ W: 832, H: 655, seed: { items: { 'note:0': it(1, 1, 1200), 'note:4': it(1, 1, 1300), 'note:7': it(3, 1, 1500) }, rounds: [{ t: T - 60000, kind: 'note', n: 3, ok: 2, med: 1800, ni: 3, oki: 2 }, { t: T - 30000, kind: 'feel', n: 20, ok: 20, med: 600, ni: 20, oki: 20 }, { t: T - 20000, kind: 'feel', n: 20, ok: 20, med: 600, ni: 20, oki: 20 }] } });
  await A.page.evaluate(() => { location.hash = '#/progress'; }); await A.run(400);
  const all = await A.text('.scroll');
  const weak = all.slice(all.search(/weak points/i), all.search(/history/i));
  ok(/G/.test(weak) && !/1 of 1 first try/.test(weak), 'Progress: Weak points lists G (1 of 3), not C and E at 1 of 1: ' + weak);
  ok(/median time · 7 days 1,8 s/i.test(all), 'Progress: Median time is the task rounds\' 1,8 s, not mixed with By feel 0,6 s');
  await A.ctx.close();
}
{
  // By feel: a learner too slow for 30 bpm gets 25 (was: stuck at 30 for good)
  const A = await open({ settings: { notes: { mode: 'feel' }, feel: { keys: 'White' } } });
  const { page, run, st, screen } = A;
  await page.evaluate(() => window.__piano.feelStart(0)); await screen('feel');
  for (let g = 0; g < 3000 && (await st('S.screen')) === 'feel'; g++) {
    const f = await st('({ st: S.feel.st, m: S.feel.cur && S.feel.cur.m, i: S.feel.i })');
    if (f.st !== 'wait') { await run(40); continue; }
    if (f.i % 2) { await run(2100); await A.tap(f.m); } else { await run(1500); await A.tap(f.m); } // every other note too late
  }
  await screen('feeldone');
  const r = await st('({ up: S.feelSum.up, miss: S.feelSum.miss })');
  ok(r.miss >= 4 && r.up === 25, 'By feel: 4+ misses at 30 bpm step back to 25: ' + JSON.stringify(r));
  await A.ctx.close();
}

{
  // 1 min check with the screen on and nobody playing: the minute waits (it ran out and stored a check of 2 notes)
  const A = await open({ settings: { notes: { keys: 'White', octave: 'Any', mode: 'classic', len: '1min', zone: 'all' } } });
  const { page, run, st, text, screen, tab } = A;
  await tab('notes');
  await page.click('[data-act=ck-start]'); await screen('check'); await run(300);
  const answer = async () => { const T = await st('({ pc: S.ck.task.pc })'); await run(800); await A.tap(60 + T.pc); await run(700); };
  await answer(); await answer();
  for (let i = 0; i < 90; i++) await run(1000); // 90 s away from the piano
  ok((await st('S.screen')) === 'check', 'check: 90 s without a key, the check still waits');
  ok(/the minute waits/.test(await text('#tf')), 'check: the screen says the minute waits: ' + (await text('#tf')));
  for (let i = 0; i < 80 && (await st('S.screen')) === 'check'; i++) await answer();
  const r = await st('S.ckSum && S.ckSum.n');
  ok((await st('S.screen')) === 'checkdone' && r >= 25, 'check: after coming back the minute runs on; answers in it: ' + r);
  await A.ctx.close();
}
ok(!allErrors.length, 'no page errors' + (allErrors.length ? ': ' + allErrors.join(' | ') : ''));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
