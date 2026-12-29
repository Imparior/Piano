// Song mode end-to-end check with a fake Web MIDI piano, Galaxy Z Fold landscape size.
// Run: python3 -m http.server 8123 & node e2e/song.mjs   (SHOTS=dir saves screenshots)
import { createRequire } from 'module';
import { writeMidi } from '../js/engine/midifile.js';
import { counts, framed, openSong, pickSong, stageOf, typeBpm } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };

const fakeMidi = () => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const sent = [];
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: (d) => sent.push([...d]) };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  navigator.permissions.query = async () => ({ state: 'granted' });
  window.__fake = {
    sent,
    on: (m, v = 80) => input.onmidimessage && input.onmidimessage({ data: [0x90, m, v], timeStamp: performance.now() }),
    off: (m) => input.onmidimessage && input.onmidimessage({ data: [0x80, m, 0], timeStamp: performance.now() }),
  };
};

const browser = await chromium.launch();
const W = +(process.env.W || 882), H = +(process.env.H || 690);
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true, colorScheme: 'dark' });
await ctx.addInitScript(fakeMidi);
await ctx.addInitScript(() => { const k = 'piano.settings', s = JSON.parse(localStorage.getItem(k) || '{}'); if (!s.song || !s.song.sv) { s.song = Object.assign(s.song || {}, { lview: 'tl', cview: 'blank', view: 'tl', sv: 1, sv2: 1 }); localStorage.setItem(k, JSON.stringify(s)); } }); // 0.26.0: this test checks the timeline / blank views (staff: e2e/staff.mjs)
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(URL + '#/songs');
await page.waitForTimeout(300);
const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}.png` }); };
const sleep = (ms) => page.waitForTimeout(ms);
const sp = () => page.evaluate(() => { const P = window.__piano.state().sp; return P && { idx: P.idx, n: P.steps.length, ids: P.steps[P.idx] && P.steps[P.idx].ids, runs: P.runs, errs: P.errs, fb: P.fb, hands: P.hands, from: P.from, to: P.to, next: P.next }; });
const press = async (ids, hold = 40) => {
  await page.evaluate((a) => a.forEach((m) => __fake.on(m)), ids);
  await sleep(hold);
  await page.evaluate((a) => a.forEach((m) => __fake.off(m)), ids);
  await sleep(15);
};
const playRun = async () => { for (let k = 0; k < 200; k++) { const s = await sp(); if (!s.ids) break; await press(s.ids); } };

await pickSong(page, 'shchedryk');
ok((await page.textContent('.dpane h2')).includes('Shchedryk'), 'song list shows Shchedryk');
ok((await page.textContent('[data-act=song-open][data-ph="0"]')) === 'Play it myself', 'each song has Play it myself (Continue for its next step is in the menu)');
await shot('01-songs');

await openSong(page, 'shchedryk');
await sleep(250);
// Notes mode is the default: it waits and checks keys only, so the 40 ms taps below are fine
ok((await stageOf(page)) === 'Explore', 'a new range opens in Explore (0.45.0), Learn with notes');
await counts(page); await sleep(200); // Practice: the runs below count for the level
ok((await stageOf(page)) === 'Practice', 'Practice on his pick');
ok(!(await page.$('#hb')) && !(await page.$('[data-act=song-rhythm]')), 'no separate hold bar row and no Rhythm on/off button');
ok((await page.textContent('#path')) === 'Not started', 'status pill shows Not started before any try (0.73.0 words): ' + (await page.textContent('#path')));
let s = await sp();
ok(s && s.from === 0 && s.to === 4 && s.hands === 'R' && s.n === 16, 'phrase 1 right hand: 16 steps');
ok((await page.$$eval('#tl .nb', (a) => a.length)) === 16, 'timeline shows 16 note blocks (bars 1-4: right hand alone)');
ok((await page.$$eval('#tl .barl', (a) => a.length)) === 4, 'timeline has 4 bar lines');
const litNow = () => page.evaluate(() => [...document.querySelectorAll('#kbw rect')].filter((r) => /\b(rh|lh)\b/.test(r.getAttribute('class') || '')).length);
ok((await litNow()) === 0, 'the next key is not lit without the eye (0.44.0)');
await page.evaluate(() => __piano.eyeHold()); // the eye button, held (e2e/eye.mjs drives the real button)
await sleep(60);
const tgt = await page.evaluate(() => { const r = document.querySelector('#kbw rect[data-m="70"]'); return r.getAttribute('class'); });
ok(tgt.includes('rh'), 'next key B♭4 is highlighted green on the keyboard while the eye is held');
const fing = await page.evaluate(() => [...document.querySelectorAll('#kbw text')].map((t) => t.textContent).filter((x) => x === '3').length);
ok(fing === 1, 'finger number 3 is shown on the next key while the eye is held');
await page.evaluate(() => __piano.eyeRelease());
const tlW = await page.evaluate(() => [document.querySelector('#tl svg').getBoundingClientRect().width, document.querySelector('#tl').clientWidth]);
ok(tlW[0] <= tlW[1] + 1, 'whole phrase fits without scrolling (' + tlW.join(' / ') + ')');
await shot('02-phrase1-rh');

// wrong key: feedback, no interruption
await press([69 - 12]);
s = await sp();
// 0.40.3 (Viktor 2026-12-13): the wrong key counts for the note it missed and the run moves on
ok(s.errs === 1 && s.idx === 1 && /^You played A3 \(red\)/.test(s.fb), 'wrong key: counted, named, the run moves on');
await shot('03-wrong-key');
await playRun();
await sleep(100);
s = await sp();
ok(s.runs === 1 && /wrong key/.test(s.fb), 'run with an error is recorded, not clean');
await sleep(1400);
// 0.28.0: a run with wrong keys stays on screen with the Wrong keys card until the first note or Restart
ok(!!(await page.$('#sres .wk')) && (await sp()).idx === 16, 'the run with a wrong key stays on screen with the Wrong keys card');
await page.click('[data-act=song-restart]');
await sleep(100);
for (let i = 0; i < 3; i++) { await playRun(); await sleep(1400); }
s = await sp();
ok(s.runs === 4, 'four runs done (' + s.runs + ')');
ok(/Exploring|Learning/.test(await page.textContent('#path')), 'status pill after four Learn runs in one sitting: ' + (await page.textContent('#path')));
const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('piano.songs.v1')));
const m = stored.songs.shchedryk.ranges['0-4'].modes.R;
ok(m.runs === 4 && m.clean === 3 && m.best === 3 && m.n.best === 3 && m.missed['70'] === 1, 'progress saved: 4 runs, 3 clean, missed B♭4 once');
const b0 = stored.songs.shchedryk.bars;
ok(stored.v === 2 && b0[0].R.n.runs === 4 && b0[0].R.n.clean === 3 && b0[0].R.n.rec === '0111' && b0[1].R.n.rec === '1111' && !b0[4], 'per-bar summaries: bar 1 had the mistake (0111), bar 2 clean (1111): ' + JSON.stringify(b0[0]));
ok(stored.log.every((r) => r.mode === 'notes' && r.metro === false && r.hide === false && r.loop === false), 'run log has mode, metronome, hints and loop flags');
const lg = stored.log;
ok(lg.length === 4 && lg[0].keys.length === 16 && lg[0].keys.every((k) => k[2] === 80), 'run log: every key with velocity 80 (first run 15 right + 1 wrong)');
ok(lg[0].keys.filter((k) => k[5] === 0).length === 1 && lg[1].keys.every((k) => Number.isFinite(k[3]) && k[3] >= 30), 'run log: wrong key marked, hold times recorded');
ok(JSON.stringify(lg[1].keys.slice(0, 4).map((k) => [k[1], k[4]])) === '[[70,0],[69,1],[70,1.5],[67,2]]', 'run log: keys tied to the beat of the expected step');

// both hands, phrase 2: G3 + B♭4 together, LH sustained while RH continues
await page.click('[data-act=song-ph][data-v="1"]');
await page.click('[data-act=song-hands][data-v=B]');
await sleep(200);
s = await sp();
ok(s.from === 4 && s.to === 8 && s.hands === 'B' && JSON.stringify(s.ids) === '[55,70]', 'phrase 2 both hands starts with G3 + B♭4');
// hold LH, play RH notes of the bar, release LH at the bar line
await page.evaluate(() => { __fake.on(55); __fake.on(70); });
await sleep(30);
await page.evaluate(() => __fake.off(70));
for (const x of [69, 70, 67]) await press([x]);
s = await sp();
ok(s.idx === 4 && JSON.stringify(s.ids) === '[53,70]', 'held left-hand note does not block the right hand; bar 2 is F3 + B♭4');
await page.evaluate(() => __fake.on(53));
await sleep(20);
await shot('04-phrase2-both');
await page.evaluate(() => { __fake.off(55); __fake.off(53); });

// No letters on the timeline by default (0.44.0): they are drawn hidden and show only while the eye is held.
// A new range opens in Explore, which always shows them (2026-12-15), so pick Practice first
await counts(page); await sleep(200);
ok((await stageOf(page)) === 'Practice', 'Practice on the new range');
ok((await page.$$eval('#tl .nn.eyl', (a) => a.length)) > 0 && (await page.$eval('#tl .nn.eyl', (e) => getComputedStyle(e).visibility)) === 'hidden', 'no note names on the timeline without the eye');
ok(!(await page.$('[data-act=song-hide]')), 'no Names switch any more');
await page.evaluate(() => __piano.eyeHold());
await sleep(50);
ok((await page.$eval('#tl .nn.eyl', (e) => getComputedStyle(e).visibility)) === 'visible' && (await litNow()) >= 1, 'eye held: note names show and the next keys are lit');
await shot('07-hints-hidden');
await page.evaluate(() => __piano.eyeRelease());
await sleep(40);
ok((await page.$eval('#tl .nn.eyl', (e) => getComputedStyle(e).visibility)) === 'hidden', 'eye released: names gone');

// custom range across phrases, tempo, listen through MIDI out
await page.selectOption('[data-act=song-from]', { value: '2' });
await sleep(150);
await page.selectOption('[data-act=song-to]', { value: '6' });
await sleep(150);
s = await sp();
ok(s.from === 2 && s.to === 6, 'custom bar range 3–6 (transition between phrases): ' + s.from + '-' + s.to);
await typeBpm(page, 46); // 55 % of the written 84
ok((await page.textContent('#tpb')) === '46' && /46 bpm \(55 %\)/.test(await page.textContent('#phMeta')), 'tempo 55 % (46 bpm)');
await page.evaluate(() => window.__piano.go('connect')); // the song screen shows Connect only without a piano (0.103.0)
await page.waitForTimeout(150);
await page.goBack();
await sleep(200);
await page.click('[data-act=song-listen]');
await sleep(1600);
const sent = await page.evaluate(() => __fake.sent.filter((d) => d[0] === 0x90).map((d) => d[1]));
ok(sent.length >= 2 && sent.includes(70), 'Listen plays the bars on the piano over MIDI out (' + sent.slice(0, 6).join(',') + ')');
await shot('05-listen');
await page.click('[data-act=song-listen]');
await page.click('[data-act=song-metro]');
await sleep(300);
await page.click('[data-act=song-metro]');

// import a MIDI file: two tracks, hands suggested, phrases suggested
const ppq = 96;
const bytes = writeMidi({ ppq, tempos: [{ tick: 0, us: 600000 }], timeSigs: [{ tick: 0, num: 4, den: 4 }], tracks: [
  { name: 'Upper', notes: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map((i) => ({ m: [60, 62, 64, 65][i % 4], tick: i * ppq, dur: ppq })) },
  { name: 'Lower', notes: [0, 1, 2, 3].map((i) => ({ m: 48, tick: i * 4 * ppq, dur: 4 * ppq })) },
] });
await page.goto(URL + '#/songs');
await sleep(200);
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-act=song-import]')]);
await chooser.setFiles({ name: 'Test tune.mid', mimeType: 'audio/midi', buffer: Buffer.from(bytes) });
await sleep(200);
ok((await page.textContent('.sheet')).includes('Upper'), 'import sheet lists the tracks');
const pressed = await page.$$eval('.sheet [data-act=imp-hand][aria-pressed=true]', (a) => a.map((b) => b.textContent));
ok(JSON.stringify(pressed) === '["Right","Left"]', 'higher track suggested as right hand, lower as left');
await shot('06-import');
await page.click('[data-act=imp-go]');
await sleep(300);
s = await sp();
ok(s && s.n === 16 && (await page.textContent('.top h1')) === 'Test tune', 'imported song opens for practice');
ok(/Bars 1–4/.test(await page.textContent('#frange .phl')), 'phrases suggested from bars');
await page.goto(URL + '#/songs');
await sleep(200);
ok((await page.$$eval('.sgrow .t', (a) => a.map((x) => x.textContent))).some((t) => t.startsWith('Test tune')), 'imported song stays in the list');

// note fill: in Notes mode the note block itself fills while the key is held; a short note is not a mistake
await page.goto(URL + '#/songs');
await sleep(200);
await page.evaluate(() => window.__piano.openSong('shchedryk', null, 'B', { from: 4, to: 8 })); // phrase 2, bars 5-8
await sleep(250);
await page.click('[data-act=song-hands][data-v=L]');
await sleep(200);
await typeBpm(page, 120); // quarter 120: the timings below
s = await sp();
ok(s.hands === 'L' && s.n === 4 && s.from === 4, 'left hand phrase 2 (bars 5-8) has 4 long notes');
const fillW = () => page.evaluate(() => Math.max(...[...document.querySelectorAll('#tl .nb.lh .fill')].map((r) => +r.getAttribute('width'))));
await page.evaluate((m) => __fake.on(m), s.ids[0]);
await sleep(300);
const w1 = await fillW();
await sleep(500);
const w2 = await fillW();
ok(w1 > 5 && w2 > w1 + 20, `the note block fills while the key is held (${Math.round(w1)} -> ${Math.round(w2)} px)`);
await shot('08-note-fill');
await page.evaluate((m) => __fake.off(m), s.ids[0]);
await sleep(60);
s = await sp();
ok(s.idx === 1 && s.errs === 0 && !/too early|rest/.test(await page.textContent('#sfb')), 'Notes mode: a dotted half let go after 0.8 s is not a mistake, the next note is up');
for (let k = 0; k < 3; k++) { s = await sp(); await press(s.ids, 60); }
await sleep(100);
ok(/^Clean/.test((await sp()).fb), 'Notes mode: short taps on the right keys make a clean run: ' + (await sp()).fb);

// Rhythm mode: starts on the first note (no count-in), moving line, verdict per note, the trainer's short line and Result
// sheet (0.65.0+), a two-bar loop, abandoned runs. Four notes are too few for a rhythm number (the judge needs 8).
await page.evaluate((m) => window.__piano.songMode(m), 'rhythm');
await sleep(200);
ok((await page.textContent('#runBtn')) === 'Start' && /Play the first note: the count starts with it/.test(await page.textContent('#sfb')), 'Rhythm mode waits for Start');
ok((await page.$$eval('.legend.tlg span', (a) => a.length)) === 5, 'legend explains the five marks');
const rs = () => page.evaluate(() => { const P = window.__piano.state().sp; return { rs: P.rs, wait: P.t0 - performance.now(), bm: P.bm, fb: P.fb, fbc: P.fbc, from: P.from, to: P.to, loop: !!P.loop, runs: P.runs }; });
// plan = [[bar, offset ms, hold ms]]: one left-hand note per bar (3 beats of 500 ms at 100 %)
const LH = [55, 53, 51, 50]; // phrase 2: G3 F3 E♭3 D3, one per bar
const playRhythm = async (plan) => {
  await page.click('[data-act=song-start]');
  await sleep(60);
  const r = { ...(await rs()), wait: 300 }; // the line waits for the first key; the plan starts 300 ms later
  await page.evaluate(({ plan, LH, wait }) => {
    const t0 = performance.now() + wait;
    for (const [bar, off, hold] of plan) {
      setTimeout(() => __fake.on(LH[bar]), t0 + bar * 1500 + off - performance.now());
      setTimeout(() => __fake.off(LH[bar]), t0 + bar * 1500 + off + hold - performance.now());
    }
  }, { plan, LH, wait: r.wait });
  return r;
};
// count the app's clicks (1000 / 1600 Hz oscillators)
await page.evaluate(() => { window.__clicks = 0; const st = OscillatorNode.prototype.start; OscillatorNode.prototype.start = function (...a) { if ([1000, 1600].includes(this.frequency.value)) window.__clicks++; return st.apply(this, a); }; });
let r = await playRhythm([[0, 0, 1350], [1, 0, 1350], [2, 0, 1350], [3, 0, 1350]]);
ok(r.rs === 'wait' && !(await page.$('#tl .count')) && (await page.$('#tl .ph')) && (await page.textContent('#runBtn')) === 'Stop', 'Start: no count-in, the line stands on the first note and waits, the button says Stop');
ok(/Play the first note/.test(await page.textContent('#sfb')), 'the screen says the first note starts the line: ' + (await page.textContent('#sfb')));
await shot('09-wait-first-note');
await sleep(r.wait + 2200);
r = await rs();
ok(r.rs === 'run' && Math.abs(r.bm - 500) < 0.5 && (await page.$('#tl .ph')) && (await page.textContent('#runBtn')) === 'Stop', 'the first key starts the line at the tempo (120 bpm), the button says Stop: ' + r.bm);
await shot('10-rhythm-run');
ok((await page.evaluate(() => window.__clicks)) === 3, 'metronome off: the first bar after the first note clicks (3 beats), then quiet: ' + (await page.evaluate(() => window.__clicks)));
await sleep(4600);
r = await rs();
const FEW = '4 of 4 notes right. Too few notes to judge the rhythm.', passed = () => page.evaluate(() => window.__piano.state().sp.rtj.pass);
ok(r.rs === 'done' && r.fbc === 'ok' && r.fb === FEW && (await passed()), 'four notes on time and held: passed: ' + r.fb);
ok((await page.$$eval('#tl .mk.ok', (a) => a.length)) === 4, 'every note carries a ✓ mark');
// second run: bar 2 late by 110 ms, bar 3 released after 0.4 s of 1.5 s
r = await playRhythm([[0, 0, 1350], [1, 110, 1250], [2, 0, 400], [3, 0, 1350]]);
await sleep(r.wait + 6500);
r = await rs();
ok(r.rs === 'done' && r.fbc === 'warn' && !(await passed()) && r.fb === FEW + ' Not yet: 75 % on time (85 % passes).', 'a late note: not passed, the line says why: ' + r.fb);
ok((await page.$$eval('#tl .mk.late', (a) => a.length)) === 1 && (await page.$$eval('#tl .mk.short', (a) => a.length)) === 1, 'marks → late and ⇤ released early are on the notes');
await shot('11-rhythm-summary');
ok((await page.textContent('#nxd')) === 'Loop 5–6', 'offers to loop the two bars of the slip');
await page.click('[data-act=rte][data-x=res]');
await sleep(150);
ok((await page.textContent('.sheet')).includes('Practise the move: bars 5–6'), 'the Result sheet names the bars to practise');
await page.click('.sheet .rtx[data-act=sheet]');
await sleep(150);
await page.click('#nxd [data-act=rte][data-x=loop2]');
await sleep(150);
r = await rs();
ok(r.from === 4 && r.to === 6 && r.loop && r.rs === 'wait', 'Loop 5–6: two bars, armed at once, waits for the first note');
await sleep(1500);
ok((await rs()).rs === 'wait', 'nothing played: the loop keeps waiting, no empty runs');
// a looped pass is judged and the next one starts on the clock at once; a pass with nothing played stops the loop
await page.evaluate(() => { const t = performance.now(); for (const [m, at] of [[55, 0], [53, 1500]]) { setTimeout(() => __fake.on(m), t + at - performance.now()); setTimeout(() => __fake.off(m), t + at + 1350 - performance.now()); } });
await sleep(3600);
r = await rs();
ok(r.rs === 'run' && r.loop && r.runs === 1 && r.fbc === 'ok', 'loop pass passed, the next pass runs without an Again press: ' + r.fb);
await sleep(4500);
ok((await rs()).rs === 'idle' && (await page.textContent('#runBtn')) === 'Start', 'nothing played for a pass: the loop stops');
await page.click('[data-act=song-start]');
await sleep(80);
await page.evaluate(() => __fake.on(55));
await sleep(300);
ok((await rs()).rs === 'run', 'the first note starts the pass');
await page.evaluate(() => __fake.off(55));
await page.click('[data-act=song-start]'); // Stop
await sleep(80);
await page.click('[data-act=song-unloop]');
await sleep(200);
r = await rs();
ok(r.from === 4 && r.to === 8 && !r.loop, 'Back to bars 5–8 restores the range');
const lg2 = await page.evaluate(() => window.__piano.prog().log);
const rr = lg2.filter((x) => x.mode === 'rhythm' && !x.ab);
ok(rr.length === 3 && rr[0].errs === 0 && rr[1].errs === 2 && rr[1].rhythm.map((i) => i.what).join() === 'late,short' && rr[1].rhythm[0].m === 53 && rr[1].rhythm[0].bar === 5 && rr[1].dev.length === 4 && rr[2].loop && rr[2].errs === 0, 'run log: Rhythm runs with issues (bar, note, what) and the offset of every note');
const ab = lg2.filter((x) => x.ab && x.mode === 'rhythm');
const abl = ab[ab.length - 1];
ok(abl && abl.bar === 4 && abl.loop === true, 'stopped run is logged as abandoned with its bar: ' + JSON.stringify(ab.map((x) => [x.bar, x.mode, x.step, x.steps])));
// three clean runs in a row: Rhythm stage passes for the left hand (hands apart are solid after Rhythm)
for (let k = 0; k < 3; k++) { r = await playRhythm([[0, 0, 1350], [1, 0, 1350], [2, 0, 1350], [3, 0, 1350]]); await sleep(r.wait + 6500); }
r = await rs();
ok(r.fbc === 'ok' && r.fb === FEW && (await passed()), 'three passed Rhythm runs in a row: ' + r.fb);
ok(/confirmed by Perform|kept after a break/.test(await page.textContent('#path')), 'left hand: Rhythm passes at 100 % confirm bars 5-8 (status pill): ' + (await page.textContent('#path')));
ok(!/Tempo|Try \d/.test((await page.textContent('#sumBtns')) + (await page.textContent('#nxd'))), 'no faster tempo is offered at 100 %');
await shot('12-rhythm-solid');
const ses = await page.evaluate(() => window.__piano.data().sessions);
ok(ses.length >= 1 && ses[0].keys > 20 && ses[0].runs >= 5 && ses[0].in === 'Roland FP-10' && ses[0].dev.w === W && ses[0].lag.n > 20, 'session log: keys, runs, device, MIDI input and delay: ' + JSON.stringify(ses[0]));

// Lesson block (1b): its settings live in the song screen only; only runs of the block's bars, hands and mode count;
// a run broken off after a mistake is a failed attempt
const cfgBefore = await page.evaluate(() => JSON.stringify(window.__piano.cfg().song));
await page.evaluate(async () => {
  const S = window.__piano.state();
  const run = { type: 'song', song: 'shchedryk', from: 4, to: 8, hands: 'R', mode: 'notes', hide: false, metro: false };
  S.ses = { on: true, wait: false, over: false, block: 0, n: 3, plan: { extra: false }, res: [], bEnd: performance.now() + 600000,
    blocks: [{ id: 'song', title: 'Song', text: 'Shchedryk · bars 5–8 · right hand', min: 10, p: { part: 'piece' }, run, runs: [run] }] };
  (await import('./js/app/today.js')).runStart(run); // as the lesson opens it: the screen is tagged as the lesson's
});
await sleep(300);
const blk = () => page.evaluate(() => { const P = window.__piano.state().sp; return { runs: P.runs, cleans: P.cleans || 0, rn: P.rn, off: !!P.off, hands: P.hands }; });
ok((await stageOf(page)) === 'Practice' && (await blk()).off === false, 'block opens the song in its mode; runs count');
await playRun(); await sleep(1400);
let bk = await blk();
ok(bk.runs === 1 && bk.cleans === 1, 'block run counted: ' + JSON.stringify(bk));
await page.click('[data-act=song-hands][data-v=L]');
await sleep(200);
ok((await blk()).off === true, 'other hand than the block: off');
await playRun(); await sleep(1400);
bk = await blk();
let lastRun = await page.evaluate(() => window.__piano.prog().log.slice(-1)[0]);
ok(bk.runs === 1 && bk.rn === 1 && lastRun.off === 1 && lastRun.hands === 'L', 'left-hand run is logged with off: 1 and not counted: ' + JSON.stringify(bk));
await page.click('[data-act=song-hands][data-v=R]');
await sleep(200);
bk = await blk();
ok(bk.runs === 1 && bk.cleans === 1 && !bk.off, 'back to the block hand: its count is kept');
ok((await page.evaluate(() => JSON.stringify(window.__piano.cfg().song))) === cfgBefore, 'the block changed none of the player\'s own song settings (hands, mode, hints, metronome)');
await press([40]);
await page.click('[data-act=song-restart]');
await sleep(200);
bk = await blk();
const mR = await page.evaluate(() => window.__piano.prog().songs.shchedryk.ranges['4-8'].modes.R);
lastRun = await page.evaluate(() => window.__piano.prog().log.slice(-1)[0]);
ok(lastRun.ab === 1 && lastRun.errs === 1 && mR.streak === 0 && mR.n.streak === 0 && mR.ab === 1 && bk.runs === 2 && bk.cleans === 1, 'restart after a wrong key = failed attempt: streak 0, ab 1, block 1 clean of 2: ' + JSON.stringify({ streak: mR.streak, ab: mR.ab, bk }));
await page.evaluate(() => { window.__piano.state().ses.on = false; window.__piano.show('songs'); });
await sleep(200);
await openSong(page, 'shchedryk');
await sleep(200);
ok((await page.evaluate(() => window.__piano.cfg().song.mode)) === (JSON.parse(cfgBefore).mode || 'notes') && (await stageOf(page)) === (/rhythm|perf/.test(JSON.parse(cfgBefore).mode) ? 'Perform' : 'Learn') && (await blk()).hands === JSON.parse(cfgBefore).hands, 'after the lesson the song opens with the player\'s own settings');

// Schema 1 store from an older version: migrated on load, the raw string kept once as a backup
{
  const c2 = await browser.newContext({ viewport: { width: W, height: H }, colorScheme: 'dark' });
  const keys = [[0, 70, 60, 100, 0, 1], [300, 40, 60, 100, 3, 0], [400, 67, 60, 100, 3, 1]];
  const v1 = JSON.stringify({ v: 1, songs: { shchedryk: { last: 5, ranges: { '0-2': { last: 5, modes: { R: { runs: 1, clean: 0, streak: 0, best: 0, errs: 1, avgMs: 1, bestTempo: 0, last: 5, missed: {} } } } } } }, log: [{ t: 5, song: 'shchedryk', range: '0-2', hands: 'R', mode: 'notes', tempo: 60, bpm: 72, ms: 1, keys, errs: 1, rhythm: [] }] });
  await c2.addInitScript((v) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('piano.songs.v1', v); sessionStorage.setItem('seeded', '1'); } }, v1);
  const p2 = await c2.newPage();
  const e2 = [];
  p2.on('pageerror', (e) => e2.push(e.message));
  await p2.goto(URL + '#/songs');
  await p2.waitForTimeout(400);
  const st = await p2.evaluate(() => ({ cur: JSON.parse(localStorage.getItem('piano.songs.v1')), bak: localStorage.getItem('piano.songs.v1.bak1') }));
  const old = st.cur.songs['shchedryk-v1'] || { ranges: {} }, bb = old.bars || {}; // the old arrangement's runs, moved aside (0.29.0)
  ok(!st.cur.songs.shchedryk && st.cur.log[0].song === 'shchedryk-v1', 'Shchedryk runs of the old arrangement are kept under shchedryk-v1');
  ok(st.cur.v === 2 && st.bak === v1 && old.ranges['0-2'].modes.R.lg === 1 && bb[0].R.n.rec === '1' && bb[1].R.n.rec === '0' && st.cur.log.length === 1 && !e2.length, 'v1 progress migrated on load: backup kept, bars from the log (bar 2 had the mistake), log kept' + (e2.length ? ' ' + e2.join(' | ') : ''));
  await c2.close();
}

ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
