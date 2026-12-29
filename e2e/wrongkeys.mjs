// Show the wrong key (0.28.0, mockup approved by Viktor 2026-12-11): every Songs mode names the key that was played,
// live and after the run (pills on the timeline, red heads on the staff, the Wrong keys card); the trainer keyboard keeps
// the wrong key red; Changes on the beat names the chord played.
// Fake Web MIDI piano. Run: python3 -m http.server 8123 & node e2e/wrongkeys.mjs   (W=412 phone, W=882 Fold open; SHOTS=dir)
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
    play: (list) => list.forEach((n) => { setTimeout(() => window.__fake.on(n.m), n.at - performance.now()); setTimeout(() => window.__fake.off(n.m), n.at + n.hold - performance.now()); }),
  };
};
// a wrong key one white key above m
const up1 = (m) => m + ([4, 11].includes(m % 12) ? 1 : [1, 3, 6, 8, 10].includes(m % 12) ? 1 : 2);

const browser = await chromium.launch();
for (const W of process.env.W ? [+process.env.W] : [412, 882]) {
  const H = W < 600 ? 915 : 1000;
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
  await ctx.addInitScript(fakeMidi);
  const page = framed(await ctx.newPage());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const sleep = (ms) => page.waitForTimeout(ms);
  const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${W}.png`, fullPage: true }); };
  const sp = () => page.evaluate(() => { const P = window.__piano.state().sp; return P && { idx: P.idx, n: P.steps.length, ids: P.steps[P.idx] && P.steps[P.idx].ids, fb: P.fb, rs: P.rs, rev: P.rev, lrev: P.lrev, live: P.live }; });
  const press = async (ids, hold = 40) => { await page.evaluate((a) => a.forEach((m) => __fake.on(m)), ids); await sleep(hold); await page.evaluate((a) => a.forEach((m) => __fake.off(m)), ids); await sleep(25); };
  const text = (sel) => page.$eval(sel, (e) => e.textContent).catch(() => '');
  const count = (sel) => page.$$eval(sel, (a) => a.length).catch(() => 0);
  const kbClass = (m) => page.evaluate((k) => { const e = document.querySelector(`#kbw [data-m="${k}"]`); return e ? e.getAttribute('class') : ''; }, m);
  const open = async (from, to, hands, mode, view) => {
    await page.evaluate(([f, t, h, m, v]) => { const c = window.__piano.cfg(); c.song.mode = m; Object.assign(c.song, v); c.song.tempo.shchedryk = 60; c.lat = { ms: 0 }; window.__piano.openSong('shchedryk', null, h, { from: f, to: t }); }, [from, to, hands, mode, view]);
    await sleep(350);
  };
  // play the run: wrong keys before the given steps ({ step index: [keys] }), the right keys otherwise
  const playRun = async (wrong) => {
    for (let k = 0; k < 200; k++) {
      const s = await sp();
      if (!s.live && s.idx >= s.n) break;
      if (wrong[s.idx] && !wrong[s.idx].done) { wrong[s.idx].done = true; for (const w of wrong[s.idx].keys) await press([w]); }
      await press(s.ids);
    }
  };
  await page.goto(URL + '#/songs');
  await sleep(400);
  console.log(`--- width ${W}`);

  // ---------- Learn, Timeline (Viktor's case: Shchedryk bars 21-24 (the high bells, out of the C position), right hand) ----------
  await open(20, 24, 'R', 'notes', { lview: 'tl' });
  ok((await count('#tl svg.tl')) === 1, 'Learn in the Timeline view');
  let s = await sp();
  const want0 = s.ids[0];
  await press([up1(want0)]);
  // 0.40.3 (Viktor 2026-12-13 "не дает дальше играть с ошибкой, убрать"): the wrong key counts and the run moves on
  ok(/^You played [A-G][♭♯]?\d \(red\) · (one white key|.* white keys|.*octave) too (high|low)\. Play on\.$/.test(await text('#sfb')), 'live line names the key played and how far, never the wanted or next note (0.44.0): ' + (await text('#sfb')));
  ok((await sp()).idx === 1, 'the run moved on to the next note');
  ok((await count('#tl .nb.bad')) === 1, 'the missed note stays red');
  ok((await count('#tl .wpill')) === 1, 'red pill with the key on the current note');
  ok(/\bbad\b/.test(await kbClass(up1(want0))), 'the key played stays red on the keyboard after release: ' + (await kbClass(up1(want0))));
  await shot('01-learn-live');
  const nextIds = (await sp()).ids;
  await press([want0]); // the lost note right after: a fix, neither right nor wrong (here the next note is the same key: it plays it)
  if (nextIds.includes(want0)) ok((await sp()).idx === 2, 'the same key is the next note: it counts for it');
  else { ok((await sp()).idx === 1, 'the lost note played right after does not count against the next note'); await press((await sp()).ids); }
  ok(!(await count('#tl .wpill')) && !/\bbad\b/.test(await kbClass(up1(want0))), 'the right key clears the pill and the red key');
  // finish the run with two more wrong keys
  const scr0 = await page.evaluate(() => { const e = document.querySelector('.songsc'); if (e) e.scrollTop = 60; return e ? e.scrollTop : -1; });
  await playRun({ 3: { keys: [up1((await page.evaluate(() => window.__piano.state().sp.steps[3].ids[0])))] }, 6: { keys: [up1((await page.evaluate(() => window.__piano.state().sp.steps[6].ids[0])))] } });
  await sleep(1800); // a run with wrong keys does not restart by itself any more
  ok((await page.evaluate(() => { const e = document.querySelector('.songsc'); return e ? e.scrollTop : -1; })) === scr0, 'the screen does not scroll when the try ends (was ' + scr0 + ', now ' + await page.evaluate(() => document.querySelector('.songsc').scrollTop) + ')');
  s = await sp();
  ok(s.lrev && s.idx >= s.n, 'the run with wrong keys stays on screen: ' + JSON.stringify(s));
  ok(/^3 wrong keys on 3 notes \(red\)\. The first note starts again\./.test(await text('#sfb')), 'after-run line: ' + (await text('#sfb')));
  ok(!(await count('#sres .wk .wkr')) && /Wrong keys · 3 on 3 notes/.test(await text('#sres .wk')), 'Wrong keys card is folded after a try (one line)');
  // 0.70.3 (Viktor 2026-12-19): the folded card alone never raises the result sheet over the staff; Results brings it
  if (await page.isVisible('#rsShow')) { ok(!(await page.isVisible('#rsheet')), 'only Wrong keys: the result sheet stays folded'); await shot('02b-wk-folded'); await page.click('#rsShow'); await sleep(200); }
  await page.click('#sres [data-x=wkopen][data-v="1"]').catch(() => {}); await sleep(100);
  ok((await count('#sres .wk .wkr')) === 3 && /Wrong keys · 3 on 3 notes/.test(await text('#sres .wk')), 'Wrong keys card: one row per note');
  ok(/Bar 21 · note \d/.test(await text('#sres .wkr')) && /you played/.test(await text('#sres .wkr')), 'row: bar, note number, key played: ' + (await text('#sres .wkr')));
  ok((await count('#tl .wpill')) === 3 && (await count('#tl .wpill.sel')) === 1 && (await count('#tl .nb.bad')) === 3, 'pills on every note with a wrong key, the first selected');
  ok(/Loop bar \d+/.test(await text('#sres .wk .btn')), 'Loop of the worst bar: ' + (await text('#sres .wk .btn')));
  await shot('02-learn-after-run');
  await page.click('#sres .wkr[data-v="1"]');
  await sleep(150);
  const g1 = await page.evaluate(() => { const g = window.__piano.state().sp.wk.groups[1]; return { want: g.want, played: g.played }; });
  ok(/\btgt\b/.test(await kbClass(g1.want)) && /\bbad\b/.test(await kbClass(g1.played[0])), 'tap a row: the right key marked, the key played red');
  ok((await count('#sres .wkr.on')) === 1 && (await page.$eval('#sres .wkr.on', (e) => e.dataset.v)) === '1', 'the tapped row is selected');
  // the first note starts the next run and the review goes
  await press([want0]);
  s = await sp();
  ok(s.live && s.idx === 1 && !(await count('#sres .wk')) && !(await count('#tl .wpill')), 'first note starts the next run, the card goes');
  await page.click('[data-act=song-restart]');
  await sleep(100);

  // ---------- Learn, Staff: red heads after the run ----------
  await open(20, 24, 'R', 'notes', { lview: 'staff' });
  await playRun({ 2: { keys: [up1((await page.evaluate(() => window.__piano.state().sp.steps[2].ids[0])))] } });
  await sleep(300);
  ok((await count('#tl .wrg')) === 1 && (await count('#tl .wrg.sel')) === 1 && (await count('#tl g.nt.bad')) === 1, 'staff after the run: red head of the key played, the missed note ringed: ' + [await count('#tl .wrg'), await count('#tl .wrg.sel'), await count('#tl g.nt.bad')]);
  await page.click('#sres [data-x=wkopen][data-v="1"]').catch(() => {}); await sleep(100);
  ok((await count('#sres .wk .wkr')) === 1, 'staff: the same card');
  await shot('03-learn-staff-after-run');

  // ---------- Recall: names the key live, nothing gives the note away; review with the card ----------
  await open(20, 24, 'R', 'recall', { cview: 'blank' });
  s = await sp();
  await press([s.ids[0]]);
  s = await sp();
  const wantR = s.ids[0];
  await press([up1(wantR)]);
  ok(/^You played [A-G][♭♯]?\d \(red\) · not that note\. Play on; the list after the try shows it\./.test(await text('#sfb')), 'Recall live: ' + (await text('#sfb')));
  ok(/\bbad\b/.test(await kbClass(up1(wantR))) && !(await count('#kbw .rh, #kbw .tgt')), 'Recall: the key played red, the right key not shown');
  await shot('04-recall-live');
  await playRun({});
  await sleep(200);
  ok(/^Try done · 1 wrong key on 1 note \(red\)\. Not clean yet, play it again/.test(await text('#sfb')), 'Recall review line: ' + (await text('#sfb')));
  await page.click('#sres [data-x=wkopen][data-v="1"]').catch(() => {}); await sleep(100);
  ok((await count('#sres .wk .wkr')) === 1 && (await count('#tl .wpill')) === 1, 'Recall review: card and pill');
  await shot('05-recall-review');

  // ---------- Rhythm: a wrong pitch is named, not only "missed + extra" ----------
  await open(20, 24, 'R', 'rhythm', { view: 'tl', metro: false });
  await page.click('#runBtn');
  await sleep(200);
  const wr = await page.evaluate(() => {
    const P = window.__piano.state().sp, bm = 60000 / (P.song.bpm * 0.6), bs = window.__piano.E.bars(P.song), b0 = bs[P.from].t, start = performance.now() + 200;
    const ns = P.notes.slice().sort((a, b) => a.t - b.t), bad = ns[4];
    const w = bad.m + 2;
    window.__fake.play(ns.map((n) => ({ m: n === bad ? w : n.m, at: start + (n.t - b0) * bm, hold: Math.max(60, n.d * bm * 0.8) })));
    return { want: bad.m, played: w };
  });
  for (let k = 0; k < 80 && (await sp()).rs !== 'done'; k++) await sleep(250);
  ok((await sp()).rs === 'done', 'Rhythm run done');
  ok(/you played .* for /.test(await page.evaluate(() => (window.__piano.state().sp.rtj || {}).say.join(' '))) && /Wrong keys/.test(await text('#sres .wk')), 'Rhythm names the key (0.68.0: wrong-key panel + Result sheet): ' + (await text('#sfb')) + ' | ' + (await text('#sres .wk')));
  await page.click('#sres [data-x=wkopen][data-v="1"]').catch(() => {}); await sleep(100);
  ok((await count('#sres .wk .wkr')) === 1 && (await count('#tl .wpill')) === 1, 'Rhythm: card and pill on the missed note');
  await shot('06-rhythm-result');

  // ---------- Performance: blank run, the card under the result ----------
  await open(20, 24, 'R', 'perf', {});
  await page.click('#runBtn');
  await sleep(200);
  await page.evaluate(() => {
    const P = window.__piano.state().sp, bm = 60000 / (P.song.bpm * 0.6), bs = window.__piano.E.bars(P.song), b0 = bs[P.from].t, start = performance.now() + 200;
    const ns = P.notes.slice().sort((a, b) => a.t - b.t);
    window.__fake.play(ns.map((n, i) => ({ m: i === 3 || i === 9 ? n.m + 2 : n.m, at: start + (n.t - b0) * bm, hold: Math.max(60, n.d * bm * 0.8) })));
  });
  for (let k = 0; k < 80 && (await sp()).rs !== 'done'; k++) await sleep(250);
  { const rows = await page.$$eval('#tl .phero .prow2 .meta', (a) => a.map((e) => e.textContent)); ok(rows.length === 2 && rows.every((x) => /a wrong key: [A-G]\S* for [A-G]/i.test(x)), 'Perform, Where: the two wrong keys with their notes: ' + rows.join(' | ')); }
  await page.click('#sres [data-x=wkopen][data-v="1"]').catch(() => {}); await sleep(100);
  ok((await count('#sres .wk .wkr')) === 2 && !(await count('#tl .wpill')), 'Performance: the card, no pills in the box');
  ok(!!(await page.$('#sres .wk [data-x=barloop]')), 'Performance card has Loop (the bar sheet Loop)');
  await shot('07-perf-result');

  // ---------- One slip does not break the run (0.71.0, big check F3): a note left out, then hands changed in the middle ----------
  await open(16, 20, 'B', 'notes', { lview: 'staff' });
  const omitAt = await page.evaluate(() => window.__piano.state().sp.steps.findIndex((s, i) => i > 2 && s.ids.length > 1));
  const steps = await page.evaluate(() => window.__piano.state().sp.steps.map((s) => s.ids.slice()));
  for (let i = 0; i < steps.length; i++) { await press(i === omitAt ? steps[i].slice(1) : steps[i], 120); await sleep(80); }
  await sleep(300);
  ok((await sp()).idx === steps.length, 'one note left out: the run still comes to its end');
  ok(/^1 note left out/.test(await text('#sfb')), 'the end line: ' + (await text('#sfb')));
  await page.click('#sres [data-x=wkopen][data-v="1"]').catch(() => {}); await sleep(100);
  ok((await count('#sres .wk .wkr')) === 1 && /left out/.test(await text('#sres .wk .wkr')), 'one row, left out: ' + (await text('#sres .wk .wkr')));
  ok((await count('.staff.song .nh.bad')) === 1, 'a red ring on that one note head: ' + (await count('.staff.song .nh.bad')));
  await shot('09-left-out');
  await open(16, 20, 'B', 'notes', { lview: 'staff' });
  for (let i = 0; i < 3; i++) await press(steps[i], 120);
  await page.click('[data-act="song-hands"][data-v="L"]'); await sleep(300);
  const off = await page.evaluate(() => { const P = window.__piano, a = P.prog().log.filter((x) => x.ab).pop(); return a && { hands: a.hands, end: a.end }; });
  ok(!!off && off.hands === 'B', 'the broken-off try is stored under both hands, not the new left: ' + JSON.stringify(off));

  // ---------- Going back after a slip (0.71.1, big check C1-1): left hand missed on 3 chords, then those chords again ----------
  await open(12, 16, 'B', 'notes', { lview: 'staff' });
  const hs = await page.evaluate(() => window.__piano.state().sp.steps.map((s) => ({ all: s.ids.slice(), r: s.notes.filter((n) => n.h === 'R').map((n) => n.m) })));
  for (let i = 0; i < 4; i++) { await press(hs[i].all, 120); await sleep(80); }
  for (let i = 4; i < 7; i++) { await press(hs[i].r, 120); await sleep(80); }
  for (let i = 4; i < hs.length; i++) { await press(hs[i].all, 120); await sleep(80); }
  await sleep(300);
  const gb = await page.evaluate(() => { const P = window.__piano, s = P.state().sp, e = P.prog().log.filter((x) => !x.ab).pop(); return { idx: s.idx, errs: e.errs, wrong: e.keys.filter((k) => k[5] === 0).length, lo: (e.lo || []).reduce((n, x) => n + x[2], 0), red: s.bad.size }; });
  ok(gb.idx === hs.length && gb.errs <= 3 && gb.errs === gb.wrong + gb.lo, 'went back 3 chords: the run ends with at most 3 mistakes, all in the stored run: ' + JSON.stringify(gb));
  await shot('10-went-back');

  // ---------- 0.72.0: a wrong first key after a try with a mistake ----------
  await open(16, 20, 'R', 'notes', { lview: 'staff' });
  const last = () => page.evaluate(() => { const e = window.__piano.prog().log.slice(-1)[0]; return { t: e.t, errs: e.errs, ab: !!e.ab }; });
  const all = await page.evaluate(() => window.__piano.state().sp.steps.map((s) => s.ids));
  const missAt = all.findIndex((ids, i) => i > 1 && !ids.some((m) => all[0].includes(m)));
  await playRun({ [missAt]: { keys: [up1(all[missAt][0])] } });
  const r1 = await last(), red = await page.evaluate(() => window.__piano.state().sp.missed[0]);
  const badFirst = [1, 2, 3].map((d) => all[0][0] - d).find((m) => m !== red && !all[0].includes(m));
  for (const m of [84, 86, 88]) { await press([m], 120); await sleep(300); } // the phrase goes on past the bars
  let q = await sp();
  ok(r1.errs === 1 && q.lrev && !q.live, 'keys played on past the end start nothing, the review stays: ' + JSON.stringify(q));
  await sleep(1500);
  await press([red]);
  q = await sp();
  ok(q.lrev && !q.live, 'the red note tried on its own starts nothing');
  await sleep(1500);
  await press([badFirst]);
  q = await sp();
  ok(q.live && !q.lrev && /played|not|^Wrong key/i.test(q.fb), 'after the pause a wrong first key starts the next try and is told: ' + q.fb);
  await press(all[0]);
  await playRun({});
  const r2 = await last();
  ok(r2.t !== r1.t && r2.errs === 1 && !r2.ab, 'that try is stored with 1 mistake, not as clean: ' + JSON.stringify(r2));

  // ---------- Trainer: the wrong key stays red ----------
  await page.evaluate(() => window.__piano.startRound('note'));
  await sleep(300);
  const t = await page.evaluate(() => { const R = window.__piano.state().round; return R.m.step.ids[0]; });
  const tw = 60 + ((t + 2) % 12);
  await press([tw]);
  ok(/\bbad\b/.test(await kbClass(tw)), 'trainer: the wrong key stays red after release: ' + (await kbClass(tw)));
  await shot('08-trainer');

  ok(!errors.length, 'no page errors: ' + errors.join(' | '));
  await ctx.close();
}
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
