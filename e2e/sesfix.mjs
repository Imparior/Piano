// Regression checks for the Today session fixes of 0.23.2 (thread "Finish Today session fixes"): every fix of the
// session check (review INDEX lines of "Check Today sessions for dumb tasks" and "no owner") gets one check here.
// Fake Web MIDI piano, synthetic data only.
// Run: python3 -m http.server 8123 & node e2e/sesfix.mjs   (ONLY=a,b runs some sections; SHOTS=dir screenshots)
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const W = +(process.env.W || 832), H = +(process.env.H || 655);
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const fakeMidi = () => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map(), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  window.__fake = {
    input, access,
    on: (m, v = 80) => input.onmidimessage && input.onmidimessage({ data: [0x90, m, v], timeStamp: performance.now() }),
    off: (m) => input.onmidimessage && input.onmidimessage({ data: [0x80, m, 0], timeStamp: performance.now() }),
    at: (t, ms, hold) => { setTimeout(() => ms.forEach((m) => window.__fake.on(m)), Math.max(0, t - performance.now())); setTimeout(() => ms.forEach((m) => window.__fake.off(m)), Math.max(0, t - performance.now()) + hold); },
  };
};
const browser = await chromium.launch();
const errors = [];
const run = (name) => !ONLY.length || ONLY.includes(name);
// a fresh page per section: own storage (fixture), fake piano connected
async function open(fixture, w = W, h = H) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true });
  await ctx.addInitScript(fakeMidi);
  await ctx.addInitScript((fx) => { if (fx && !localStorage.getItem('piano.data.v1')) for (const k of Object.keys(fx)) localStorage.setItem(k, typeof fx[k] === 'string' ? fx[k] : JSON.stringify(fx[k])); }, fixture || null);
  const page = framed(await ctx.newPage());
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL);
  await page.waitForTimeout(400);
  await page.evaluate(() => window.__piano.go('home'));
  await page.click('[data-go=connect]:visible');
  await page.click('[data-act=midi-connect]');
  await page.waitForTimeout(200);
  return { ctx, page };
}
const empty = { 'piano.data.v1': { v: 2, items: {}, rounds: [], log: [], sessions: [], lessons: [] } };
const H_ = (page) => ({
  sleep: (ms) => page.waitForTimeout(ms),
  screen: () => page.evaluate(() => window.__piano.state().screen),
  ses: () => page.evaluate(() => { const S = window.__piano.state(), s = S.ses, b = s.blocks[s.block]; return { on: s.on, block: s.block, wait: s.wait, over: s.over, n: b && b.n, ok: b && b.ok, u: b && b.u, ms: b && b.ms, ri: b && b.ri, type: b && b.run && b.run.type, sheet: S.sheet, early: b && b.earlyCap, closed: b && b.closed }; }),
  waitFor: async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await page.waitForTimeout(40); } return false; },
  tap: async (ms, hold = 80) => { for (const m of ms) await page.evaluate((m) => __fake.on(m), m); await page.waitForTimeout(hold); for (const m of ms) await page.evaluate((m) => __fake.off(m), m); await page.waitForTimeout(40); },
  // a session made of the given generator parts (as sesdrills does)
  // (sesStart starts its own first block: wait for its screen before the given blocks replace it, or the pending
  // hash change of that first go() would show the new screen a second time)
  start: async (parts) => { await page.evaluate(() => window.__piano.sesStart()); await page.waitForTimeout(300); return page.evaluate((parts) => {
    const P = window.__piano, S = P.state(), E = P.E, data = P.data(), songs = P.allSongs();
    const rows = E.planRows({ parts }, { songs, data });
    S.ses.gen = { ...S.ses.gen, parts };
    S.ses.blocks = parts.map((p, i) => ({ ...rows[i], p, runs: E.partRuns(p, { data, songs }), ri: -1, run: null, ms: 0, n: 0, ok: 0, res: [], adj: '', bonus: 0, closed: '', steps: [] }));
    S.ses.replanned = true;
    P.sesGo(0);
  }, parts); },
});
const shot = async (page, n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${W}.png` }); };

// ---- A. Reading skills are played on the piano one note at a time and become Practiced (review P0 197)
const READS = [['rd.landmarks', { kind: 'readplay', notes: [60, 67, 53] }, /^staff:(60|67|53)$/, 6], ['rd.steps', { kind: 'readplay', stage: 'treble' }, /^staff:(6\d|7\d)$/, 10], ['rd.bass', { kind: 'readplay', stage: 'bass' }, /^staff:(4\d|5\d)$/, 10]];
for (const [skill, drill, keyRe, need] of READS) if (run('read')) {
  const { ctx, page } = await open(empty);
  const h = H_(page);
  console.log('-- ' + skill);
  await h.start([{ part: 'tech', min: 8, track: 'rd', skill, title: skill, drill, src: 'new', why: 'Next skill' }]);
  await h.sleep(300);
  const r0 = await page.evaluate(() => { const R = window.__piano.state().rp2; return R && { step: R.step, n: R.ph && R.ph.notes.length, list: R.list && R.list.map((p) => p.id) }; });
  ok((await h.screen()) === 'readp' && r0 && r0.n === 1, skill + ' block opens Read on the piano, one note at a time ' + JSON.stringify(r0));
  ok(r0 && r0.list.every((id) => keyRe.test(id)) && new Set(r0.list).size >= 3, 'its notes are the skill\'s notes ' + r0.list.join(' '));
  await shot(page, 'a1-' + skill);
  let sheet = null;
  for (let k = 0; k < 60 && !sheet; k++) {
    const st = await page.evaluate(() => { const R = window.__piano.state().rp2; return R && { m: R.ph && R.ph.notes[R.k] && R.ph.notes[R.k].m, st: R.st, fin: R.finished }; });
    if (st && st.st !== 'done' && st.m != null) { await h.sleep(600); await h.tap([st.m]); }
    await h.sleep(1300);
    sheet = (await h.ses()).sheet;
  }
  const s = await h.ses();
  ok(sheet === 'early' && /Series passed/.test(s.early || ''), 'played right: the early sheet says Series passed · Practiced (' + sheet + ', ' + s.early + ')');
  const sk = await page.evaluate((id) => (window.__piano.data().skills || {})[id], skill);
  ok(sk && 'PR'.includes(sk.s), skill + ' is Practiced on the map ' + JSON.stringify(sk));
  const lg = await page.evaluate(() => window.__piano.data().log.filter((e) => e.mode === 'readplay').map((e) => e.key));
  // (since 0.31.0 rd.steps also needs D5 E5 F5 right once, `must`: more than its 10 answers when they come late)
  ok(lg.length >= need && lg.every((k) => keyRe.test(k)), 'log: ' + lg.length + ' readplay answers with staff keys');
  await shot(page, 'a2-' + skill + '-passed');
  await page.click('[data-act=ses-early]');
  await h.sleep(300);
  const rec = await page.evaluate(() => (window.__piano.data().lessons || []).filter((x) => x.course === 2).pop());
  const r1 = rec && rec.blocks && rec.blocks[0];
  ok(r1 && r1.n === lg.length && r1.ok === lg.length && rec.done, 'session record: the block counted every first try ' + JSON.stringify(r1));
  await ctx.close();
}

// ---- B. A check is a check: no Hint, no Listen, a missed item does not come back (review 244)
if (run('check')) {
  const { ctx, page } = await open(empty);
  const h = H_(page);
  await h.start([{ part: 'cold', min: 2, items: [{ skill: 'kb.landmarks', title: 'C and F', drill: { kind: 'notes', pcs: [0, 5] }, n: 2 }, { skill: 'kb.white', title: 'White keys', drill: { kind: 'notes', pcs: [0, 2, 4, 5, 7, 9, 11] }, n: 3 }] }, { part: 'tech', min: 4, track: 'kb', skill: 'kb.landmarks', title: 'C and F', drill: { kind: 'notes', pcs: [0, 5] }, src: 'open', why: '' }]);
  await h.sleep(300);
  const R = () => page.evaluate(() => { const R = window.__piano.state().round; return R && { key: R.task && R.task.key, ids: R.task && R.m.step.ids, done: R.done, fin: R.finished, total: R.total, check: R.check, n: R.results.length, again: R.results.filter((x) => x.again).length, q: R.queue.length }; });
  let r = await R();
  ok((await h.screen()) === 'train' && r.check && r.total === 5, 'the check round: 5 tasks, check flag on ' + JSON.stringify(r));
  const vis = () => page.evaluate(() => ({ hint: !document.getElementById('hintBtn').hidden, listen: !document.getElementById('listenBtn').hidden }));
  const v = await vis();
  ok(!v.hint && !v.listen, 'no Hint and no Listen button in the check ' + JSON.stringify(v));
  await page.evaluate(() => window.__piano.hintTask());
  ok((await page.evaluate(() => window.__piano.state().round.hint)) === 0, 'hintTask does nothing in a check');
  await shot(page, 'b1-check');
  // first task: a wrong key, then the right one; the rest right
  for (let k = 0; k < 12; k++) {
    r = await R();
    if (!r || r.fin || (await h.screen()) !== 'train') break;
    if (r.done) { await h.sleep(200); continue; }
    if (k === 0) await h.tap([60 + ((r.ids[0] + 1) % 12)]);
    await h.tap([60 + r.ids[0]]);
    await h.sleep(1200);
  }
  const s = await h.ses();
  const res = await page.evaluate(() => window.__piano.state().ses.blocks[0]);
  ok(res.n === 5 && res.ok === 4, 'the check counted 5 tries, 4 first try: ' + res.ok + ' of ' + res.n);
  const lg = await page.evaluate(() => window.__piano.data().log.filter((e) => e.kind !== 'drill').length);
  ok(lg === 5, 'five answers logged, the missed one did not come back: ' + lg);
  ok(s.block === 1 || s.sheet === 'lesnext', 'after the check the session goes on ' + JSON.stringify(s));
  // outside a check (the technique block) the Hint button is back
  if (s.sheet === 'lesnext') { await page.click('[data-act=ses-cont]'); await h.sleep(300); }
  ok((await vis()).hint, 'Hint button back in the technique block');
  await ctx.close();
}

// ---- C. A Rhythm run failed only by one missed note over what passes (two missed: one passes since 0.23.1) is no reason to play slower; the toast says why (hand-off 3/4 a)
if (run('near')) {
  const { ctx, page } = await open(empty);
  const h = H_(page);
  await h.start([{ part: 'tech', min: 8, track: 'rh', skill: 'rh.quarters', title: 'Quarter and half notes', drill: { kind: 'patterns', tags: ['quarters'] }, src: 'new', why: '' }]);
  await h.sleep(400);
  const toasts = [];
  for (let runN = 0; runN < 2; runN++) {
    const rr = await page.evaluate(() => { const D = window.__piano.state().rr; return { id: D.p.id, c: D.clickT0, beat: D.beat, n: D.p.notes ? D.p.notes.length : 0 }; });
    if (runN === 0) ok((await h.screen()) === 'rhy' && rr.id === 'quarters', 'block runs the quarters pattern ' + JSON.stringify(rr));
    const base = rr.c + 4 * rr.beat + 30;
    const press = async (at) => {
      await page.evaluate(async ([at]) => { while (performance.now() < at) await new Promise((r) => setTimeout(r, 2)); window.__piano.rhyKey(-1, true, performance.now()); }, [at]);
      await page.evaluate(async ([at]) => { while (performance.now() < at) await new Promise((r) => setTimeout(r, 2)); window.__piano.rhyKey(-1, false, performance.now()); }, [at + rr.beat * 0.8]);
    };
    await press(base);
    const notes = await page.evaluate(() => { const D = window.__piano.state().rr; return D.J.states.map((s) => s.n.t); });
    for (let k = 1; k < notes.length; k++) {
      if (k === 5 || k === 9) continue; // two notes missed: one over what passes
      await press(base + (notes[k] - notes[0]) * rr.beat);
    }
    await h.waitFor(async () => (await page.evaluate(() => window.__piano.state().ses.blocks[0].res.length)) > runN, 6000);
    toasts.push(await page.evaluate(() => (document.getElementById('toast') || {}).textContent || ''));
    await h.sleep(300);
  }
  const b = await page.evaluate(() => { const b = window.__piano.state().ses.blocks[0]; return { res: b.res, sheet: window.__piano.state().sheet }; });
  ok(b.res.length === 2 && b.res.every((x) => !x.ok && x.near), 'two runs failed by one missed note too many, both near ' + JSON.stringify(b.res));
  ok(b.sheet !== 'stepback', 'no "Slower" sheet after two near misses (sheet: ' + b.sheet + ')');
  ok(toasts.some((t) => /2 missed notes/.test(t)), 'the toast says why: ' + toasts.join(' | '));
  ok((await h.screen()) === 'rhy', 'the block goes on with the next run');
  await ctx.close();
}

// ---- D. The sheet before the play-through names the bars it will open (hand-off 3/4 c); E. the play-through run is
// never cut in the middle by the block clock (hand-off 3/4 b)
if (run('free')) {
  const { ctx, page } = await open(empty);
  const h = H_(page);
  await h.start([{ part: 'piece', min: 6, track: 're', song: 'ode', mode: 'n', from: 0, to: 4, hands: 'R', why: '' }, { part: 'free', min: 2, track: 're', song: 'ode', mode: 'n', from: 0, to: 4, hands: 'R', hide: true, why: '' }]);
  await h.sleep(400);
  ok((await h.screen()) === 'song', 'the piece block opens the song');
  // the piece block moved on today: bars 1-4 and 5-8 clean (as pieceMove records them)
  await page.evaluate(() => { const b = window.__piano.state().ses.blocks[0]; b.steps.push({ mode: 'n', from: 0, to: 4, hands: 'R', ok: true }, { mode: 'n', from: 4, to: 8, hands: 'R', ok: true }); });
  await page.evaluate(() => window.__piano.sesBlockDone(true));
  await h.sleep(300);
  const nx = await page.evaluate(() => { const b = window.__piano.state().ses.blocks[1]; return { from: b.p.from, to: b.p.to, title: b.title, sheet: window.__piano.state().sheet, txt: (document.querySelector('.sheet') || document.body).textContent }; });
  ok(nx.sheet === 'lesnext' && nx.from === 0 && nx.to === 8, 'the sheet already plans the play-through on bars 1-8 ' + JSON.stringify({ from: nx.from, to: nx.to, title: nx.title }));
  ok(/1–8/.test(nx.txt), 'the sheet text names bars 1–8');
  await page.click('[data-act=ses-cont]');
  await h.sleep(400);
  const run1 = await page.evaluate(() => { const S = window.__piano.state(); return { block: S.ses.block, from: S.sp && S.sp.from, to: S.sp && S.sp.to }; });
  ok(run1.block === 1 && run1.from === 0 && run1.to === 8, 'the play-through opens bars 1-8 ' + JSON.stringify(run1));
  // the clock ran out 60 s ago while a run is under way: it goes on (the old 30 s limit cut it)
  const t1 = await page.evaluate(() => { const S = window.__piano.state(); S.sp.live = true; S.ses.bEnd = performance.now() - 60000; window.__piano.sesTick(); return { wait: S.ses.wait, over: S.ses.over }; });
  ok(!t1.wait && t1.over, 'a run under way 60 s past the block clock is not cut ' + JSON.stringify(t1));
  // 0.26.0: block time is a guide, no grace limit either: 200 s over, the run still goes on (the block ends when the run does)
  const t2 = await page.evaluate(() => { const S = window.__piano.state(); S.ses.bEnd = performance.now() - 200000; window.__piano.sesTick(); return { wait: S.ses.wait, clock: document.getElementById('sesT') && document.getElementById('sesT').textContent }; });
  ok(!t2.wait && /^(Time is up|\d+ min left)$/.test(t2.clock), 'over 3 min past the clock the run still goes on, the header says so ' + JSON.stringify(t2));
  await ctx.close();
}

// ---- F. No owner: keys held when the piano goes away are let go (270); the update banner never redraws a live drill
// (202); the block clock stands while the app is away (232)
if (run('core')) {
  const { ctx, page } = await open(empty);
  const h = H_(page);
  await page.evaluate(() => window.__fake.on(60));
  ok(await page.evaluate(() => window.__piano.held.has(60)), 'C4 held from the piano');
  await page.evaluate(() => { const F = window.__fake; F.input.state = 'disconnected'; F.access.inputs.delete('in1'); F.access.onstatechange && F.access.onstatechange({ port: { ...F.input, state: 'disconnected' } }); });
  await h.sleep(200);
  ok(!(await page.evaluate(() => window.__piano.held.has(60))), 'the piano went away: C4 is let go');
  await page.evaluate(() => { const F = window.__fake; F.input.state = 'connected'; F.access.inputs.set('in1', F.input); F.access.onstatechange && F.access.onstatechange({ port: F.input }); });
  await h.sleep(200);
  await h.start([{ part: 'tech', min: 4, track: 'kb', skill: 'kb.landmarks', title: 'C and F', drill: { kind: 'notes', pcs: [0, 5] }, src: 'open', why: '' }]);
  await h.sleep(300);
  const before = await page.evaluate(() => { document.querySelector('#tt').dataset.mark = 'x'; const R = window.__piano.state().round; return R.task.key + R.served; });
  await page.evaluate(() => { const S = window.__piano.state(); S.newVersion = true; window.__piano.repaint(); });
  const after = await page.evaluate(() => { const R = window.__piano.state().round; return { k: R.task.key + R.served, mark: document.querySelector('#tt').dataset.mark, banner: !!document.querySelector('.banner') }; });
  ok(after.k === before && after.mark === 'x', 'a new version while a round runs: the round is not redrawn ' + JSON.stringify(after));
  ok(after.banner, 'the update banner is shown anyway');
  // away for 3 s: the block clock does not count it
  const ms0 = (await h.ses()).ms;
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await h.sleep(3000);
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
  await h.sleep(1200);
  const ms1 = (await h.ses()).ms;
  ok(ms1 - ms0 < 2000, 'block clock while away: +' + Math.round(ms1 - ms0) + ' ms for 4.2 s (3 s of it away)');
  await ctx.close();
}

// ---- G. Two windows on one device: a window busy with a drill that saves after the other one saved keeps both (229)
if (run('windows')) {
  const { ctx, page: A } = await open(empty);
  const B = framed(await ctx.newPage());
  B.on('pageerror', (e) => errors.push(e.message));
  await B.goto(URL);
  await B.waitForTimeout(400);
  // B: a Notes round, answers its first task
  await B.evaluate(() => window.__piano.startRound('again', ['note:0', 'note:5', 'note:7']));
  await B.waitForTimeout(300);
  const ans = (P) => P.evaluate(() => { const R = window.__piano.state().round, m = 60 + R.task && 60 + R.m.step.ids[0]; window.__piano.note(m, true, 'keyboard'); window.__piano.note(m, false, 'keyboard'); return R.task.key; });
  await ans(B);
  await B.waitForTimeout(200);
  // A: a round of its own, one answer saved
  await A.evaluate(() => window.__piano.startRound('again', ['note:2', 'note:4', 'note:9']));
  await A.waitForTimeout(300);
  const ka = await ans(A);
  await A.waitForTimeout(300);
  // B answers again (it is stale now and busy: it must not wipe A's answer)
  await B.evaluate(() => window.__piano.nextTask());
  await B.waitForTimeout(200);
  await ans(B);
  await B.waitForTimeout(300);
  const stored = await A.evaluate(() => JSON.parse(localStorage.getItem('piano.data.v1')).log.map((e) => e.key));
  ok(stored.includes(ka) && stored.length >= 3, 'storage keeps the answers of both windows: ' + stored.join(' '));
  await ctx.close();
}

// ---- H. "Keep going" (0.26.0, was +2 min) counts nothing twice; a reload in the middle keeps the session record (279)
if (run('extend')) {
  const { ctx, page } = await open(empty);
  const h = H_(page);
  await h.start([{ part: 'tech', min: 4, track: 'kb', skill: 'kb.white', title: 'White keys', drill: { kind: 'notes', pcs: [0, 2, 4, 5, 7, 9, 11] }, src: 'open', why: '' }, { part: 'tech', min: 4, track: 'kb', skill: 'kb.landmarks', title: 'C and F', drill: { kind: 'notes', pcs: [0, 5] }, src: 'open', why: '' }]);
  await h.sleep(300);
  const answer = async (n) => { for (let k = 0; k < n; k++) { const m = await page.evaluate(() => { const R = window.__piano.state().round; return R && !R.done && R.task ? 60 + R.m.step.ids[0] : null; }); if (m != null) { await h.sleep(500); await h.tap([m]); } await h.sleep(1150); } };
  await answer(3);
  // the block's time is up between two tasks: 0.26.0 nothing stops, the round goes on; its end brings the sheet
  await page.evaluate(() => { const S = window.__piano.state(); S.ses.bEnd = performance.now() - 1000; });
  await h.sleep(1500);
  ok((await h.ses()).sheet == null, 'time up between two tasks: no sheet, the round goes on');
  await page.evaluate(() => window.__piano.sesBlockDone(false, 'time'));
  await h.waitFor(async () => (await h.ses()).sheet === 'lesnext', 4000);
  const s1 = await h.ses();
  ok(s1.sheet === 'lesnext' && s1.n === 3, 'time up: the sheet, block counted 3 ' + JSON.stringify(s1));
  ok(/3 answers|3 of|min/.test(await page.textContent('#sheet')) && /Keep going/.test(await page.textContent('#sheet')) && !/\+2 min/.test(await page.textContent('#sheet')), 'the sheet: what was played, Keep going, no +2 min: ' + (await page.textContent('#sheet')));
  await page.click('[data-act=ses-more]');
  await h.sleep(300);
  await answer(1); // the last task of the round: its end is the next natural end, the sheet comes again
  await h.waitFor(async () => (await h.ses()).sheet === 'lesnext', 4000);
  const s2 = await h.ses();
  const logN = await page.evaluate(() => window.__piano.data().log.filter((e) => e.mode === 'session').length);
  ok(s2.sheet === 'lesnext' && s2.n === logN && s2.n === 4, 'Keep going: the round plays to its end, then the sheet again; the block counts ' + s2.n + ', answers logged ' + logN);
  await page.reload();
  await h.sleep(600);
  const rec = await page.evaluate(() => (window.__piano.data().lessons || []).filter((x) => x.course === 2).pop());
  ok(rec && rec.done === false && rec.blocks[0].n === 4, 'after a reload the half-played session is in the history ' + JSON.stringify(rec && { done: rec.done, n: rec.blocks[0].n, reached: rec.reached }));
  await ctx.close();
}

// ---- I. Two misses in a row: the step back sheet once; "Learn it again with help" lights the keys and is not judged
// (no sheet inside it, review 199); the series comes back after it and is judged from there on
if (run('stepback')) {
  const { ctx, page } = await open(empty);
  const h = H_(page);
  await h.start([{ part: 'tech', min: 8, track: 'kb', skill: 'kb.white', title: 'White keys', drill: { kind: 'notes', pcs: [0, 2, 4, 5, 7, 9, 11] }, src: 'open', why: '' }]);
  await h.sleep(300);
  const T = () => page.evaluate(() => { const R = window.__piano.state().round; return R && R.task && { m: 60 + R.m.step.ids[0], done: R.done, teach: R.teach, keys: R.keys, hs: R.hs, n: R.results.length }; });
  const miss = async () => { const t = await T(); await h.tap([t.m + 1]); await h.tap([t.m + 1]); await h.tap([t.m]); await h.sleep(1200); };
  await miss(); await miss();
  let s = await h.ses();
  ok(s.sheet === 'stepback', 'two misses in a row: the step back sheet ' + s.sheet);
  const opts = await page.evaluate(() => [...document.querySelectorAll('#opts .opt')].map((x) => x.textContent));
  ok(/Learn it again with help/.test(opts[0] || ''), 'first option: ' + opts.join(' | '));
  await shot(page, 'i1-stepback');
  await page.click('#stepGo');
  await h.sleep(400);
  let t = await T();
  ok(t && t.teach && t.keys && t.hs === 3, 'the teaching run lights the key ' + JSON.stringify(t));
  const lit = await page.evaluate(() => { const R = window.__piano.state().round, m = 60 + R.m.step.ids[0]; const el = document.querySelector('#kbw [data-m="' + m + '"]'); return el ? el.getAttribute('class') : 'none'; });
  ok(!/^none$/.test(lit), 'key element of the answer: ' + lit);
  await shot(page, 'i2-teach-keys-lit');
  // misses inside the teaching run bring no sheet
  await miss(); await miss(); await miss();
  s = await h.ses();
  ok(s.sheet !== 'stepback' && s.sheet !== 'prereq', 'misses inside the teaching run: no new sheet (' + s.sheet + ')');
  for (let k = 0; k < 8; k++) { t = await T(); if (!t || !t.teach) break; if (!t.done) { await h.tap([t.m]); } await h.sleep(1200); }
  t = await T();
  ok(t && !t.teach && !t.keys && t.hs === 0, 'after the teaching run the series is back, keys not lit ' + JSON.stringify(t));
  // after his first yes the next two misses step back by themselves: no sheet, a one-line notice (0.23.3)
  await miss(); await miss();
  s = await h.ses();
  const note = await page.evaluate(() => { const el = document.getElementById('toast'); return el && !el.hidden ? el.textContent : ''; });
  t = await T();
  ok(s.sheet !== 'stepback', 'second time two misses: no sheet (' + s.sheet + ')');
  ok(/Two misses in a row · Learn it again with help/.test(note), 'the notice says what happens: ' + note);
  ok(t && t.teach && t.keys, 'the teaching run started by itself, keys lit ' + JSON.stringify(t));
  const strip = await page.evaluate(() => window.__piano.state().ses.blocks[0].adj);
  ok(strip === 'With help again', 'the strip names the step back: ' + strip);
  await shot(page, 'i3-autoback');
  await ctx.close();
}

// ---- I2. "Keep as is" is no yes: the next two misses bring the sheet again (0.23.3)
if (run('keep')) {
  const { ctx, page } = await open(empty);
  const h = H_(page);
  await h.start([{ part: 'tech', min: 8, track: 'kb', skill: 'kb.white', title: 'White keys', drill: { kind: 'notes', pcs: [0, 2, 4, 5, 7, 9, 11] }, src: 'open', why: '' }]);
  await h.sleep(300);
  const T = () => page.evaluate(() => { const R = window.__piano.state().round; return R && R.task && { m: 60 + R.m.step.ids[0], done: R.done, teach: R.teach }; });
  const miss = async () => { const t = await T(); await h.tap([t.m + 1]); await h.tap([t.m + 1]); await h.tap([t.m]); await h.sleep(1200); };
  await miss(); await miss();
  ok((await h.ses()).sheet === 'stepback', 'two misses: the sheet');
  await page.click('[data-act=ses-keep]');
  await h.sleep(1300);
  // the repeat of the missed note ("Again") is no independent try: it is answered right, the new ones missed
  let s = null;
  for (let k = 0; k < 8; k++) {
    const again = await page.evaluate(() => !!window.__piano.state().round.again);
    if (again) { const t = await T(); await h.tap([t.m]); await h.sleep(1200); } else await miss(); // the repeat right, the new ones missed
    s = await h.ses(); if (s.sheet) break;
  }
  const dbg = await page.evaluate(() => { const b = window.__piano.state().ses.blocks[0]; return { mark: b.mark, res: b.res.map((x) => (x.ok ? 1 : 0) + (x.dep && x.dep.length ? x.dep.join('') : '')).join(' '), auto: b.autoBack || null }; });
  ok(s.sheet === 'stepback', 'after Keep as is, two more misses ask again (' + s.sheet + ') ' + JSON.stringify(dbg));
  await ctx.close();
}

// ---- J. A piece learned with a picked left-hand pattern: the plan reads that pattern's runs (review 213 = 237 = 261)
if (run('pattern')) {
  const { ctx, page } = await open(empty);
  const r = await page.evaluate(() => {
    const P = window.__piano, E = P.E, cfg = P.cfg(), prog = P.prog(), ode = P.allSongs().find((s) => s.id === 'ode');
    const alt = ode.lhp.pats.find((x) => x !== ode.lhp.pat0);
    cfg.song.lh = { ...(cfg.song.lh || {}), ode: alt };
    const v = E.withPattern(ode, alt), bl = E.bars(v);
    const before = JSON.stringify(((P.planProg().songs.ode || {}).ranges || {})['0-4'] || null);
    for (let i = 0; i < 2; i++) E.recordRun(prog, E.progId(v, 'L'), '0-4', { hands: 'L', mode: 'notes', hide: false, metro: false, loop: false, errs: 0, ms: 9000, missed: [] }, Date.now() + i * 1000, bl);
    const after = (((P.planProg().songs.ode || {}).ranges || {})['0-4'] || {}).modes || {};
    return { alt, before, L: after.L || null };
  });
  ok(r.before === 'null', 'nothing played yet with ' + r.alt);
  ok(r.L && r.L.clean === 2, 'two clean left-hand runs with the picked pattern are in the plan progress of the piece ' + JSON.stringify(r.L));
  await ctx.close();
}

// ---- K. "Slower" for a piece holds for that session only; "Another 10 min" leaves the saved length (243 = 277 = 278);
// a drill of his own while a session waits is not taken over by the session (245)
if (run('slower')) {
  const { ctx, page } = await open(empty);
  const h = H_(page);
  const t0 = await page.evaluate(() => { const c = window.__piano.cfg(); c.song.tempo.ode = 80; return c.lesLen; });
  await h.start([{ part: 'piece', min: 6, track: 're', song: 'ode', mode: 'n', from: 0, to: 4, hands: 'R', why: '' }, { part: 'tech', min: 4, track: 'kb', skill: 'kb.landmarks', title: 'C and F', drill: { kind: 'notes', pcs: [0, 5] }, src: 'open', why: '' }]);
  await h.sleep(300);
  await page.evaluate(() => window.__piano.stepBack('slower'));
  await h.sleep(200);
  ok((await page.evaluate(() => window.__piano.cfg().song.tempo.ode)) === 70, 'Slower in the session: Ode at 70 %');
  // he leaves the session for a drill of his own; the block's time runs out meanwhile
  await page.evaluate(() => { const P = window.__piano; P.startRound('again', ['note:2', 'note:4', 'note:9']); P.state().ses.bEnd = performance.now() - 1000; });
  await h.sleep(300);
  for (let k = 0; k < 3; k++) { const m = await page.evaluate(() => { const R = window.__piano.state().round; return R && R.task && !R.done ? 60 + R.m.step.ids[0] : null; }); if (m != null) await h.tap([m]); await h.sleep(1150); }
  const own = await page.evaluate(() => { const S = window.__piano.state(); return { screen: S.screen, sheet: S.sheet, strip: !!document.querySelector('#lhead'), wait: S.ses.wait, n: S.round.results.length, log: window.__piano.data().log.slice(-1)[0].mode }; });
  ok(['train', 'summary'].includes(own.screen) && !own.sheet && !own.strip && !own.wait, 'his own round runs on: no session sheet, no strip ' + JSON.stringify(own));
  ok(own.log !== 'session', 'his own answers are not logged as session answers (' + own.log + ')');
  await page.evaluate(() => { const S = window.__piano.state(); S.ses.blocks[0].n = 2; S.ses.blocks[0].ok = 1; window.__piano.sesEnd(true); }); // (two runs of the piece were played)
  await h.sleep(300);
  ok((await page.evaluate(() => window.__piano.cfg().song.tempo.ode)) === 80, 'the session ended: Ode back at 80 %');
  ok((await h.screen()) === 'sesdone', 'the session summary is on screen: ' + (await h.screen()));
  await page.click('[data-act=ses-again]');
  await h.sleep(300);
  const len = await page.evaluate(() => ({ saved: window.__piano.cfg().lesLen, plan: window.__piano.todayPlan2().min }));
  ok(len.saved === t0 && len.plan === 10, 'Another 10 min: the next plan is 10 min, the saved length stays ' + JSON.stringify(len) + ' was ' + t0);
  await ctx.close();
}

ok(!errors.length, 'no page errors ' + errors.slice(0, 3).join(' | '));
await browser.close();
console.log(fails ? fails + ' FAILED' : 'ALL PASS');
process.exit(fails ? 1 : 0);
