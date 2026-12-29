// Accompaniment (0.20.0, redesign stage 6): left-hand patterns per piece, root position chords, chord feedback in Learn,
// Chord names view, Chords sheet, pedal lane, Rhythm with chord changes on time + Balance + Pedal, progress per pattern.
// Fake Web MIDI piano, Galaxy Z Fold open size. Run: python3 -m http.server 8123 & node e2e/accomp.mjs   (SHOTS=dir)
import { pickSong, songMore } from './ui.mjs';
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
  const send = (data) => input.onmidimessage && input.onmidimessage({ data, timeStamp: performance.now() });
  window.__fake = {
    on: (m, v = 80) => send([0x90, m, v]),
    off: (m) => send([0x80, m, 0]),
    pedal: (down) => send([0xb0, 64, down ? 127 : 0]),
    play: (list) => list.forEach((n) => { setTimeout(() => window.__fake.on(n.m, n.v || 80), n.at - performance.now()); setTimeout(() => window.__fake.off(n.m), n.at + n.hold - performance.now()); }),
  };
};

const browser = await chromium.launch();
const W = +(process.env.W || 832), H = +(process.env.H || 655);
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true, colorScheme: 'dark' });
await ctx.addInitScript(fakeMidi);
await ctx.addInitScript(() => { const k = 'piano.settings', s = JSON.parse(localStorage.getItem(k) || '{}'); if (!s.song || !s.song.sv) { s.song = Object.assign(s.song || {}, { lview: 'tl', cview: 'blank', view: 'tl', sv: 1 }); localStorage.setItem(k, JSON.stringify(s)); } }); // 0.26.0: this test checks the timeline / blank views (staff: e2e/staff.mjs)
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(URL + '#/songs');
await page.waitForTimeout(400);
const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${W}.png` }); };
const sleep = (ms) => page.waitForTimeout(ms);
const sp = () => page.evaluate(() => { const P = window.__piano.state().sp; return P && { id: P.song.id, pat: P.song.pat, idx: P.idx, n: P.steps.length, ids: P.steps[P.idx] && P.steps[P.idx].ids, from: P.from, to: P.to, hands: P.hands, rs: P.rs, fb: P.fb }; });
const press = async (ids, hold = 40) => { await page.evaluate((a) => a.forEach((m) => __fake.on(m)), ids); await sleep(hold); await page.evaluate((a) => a.forEach((m) => __fake.off(m)), ids); await sleep(15); };
const playRun = async () => { for (let k = 0; k < 300; k++) { const s = await sp(); if (!s.ids || s.idx >= s.n) break; await press(s.ids); } };
const text = (sel) => page.$eval(sel, (e) => e.textContent).catch(() => '');
const lastLog = () => page.evaluate(() => { const l = window.__piano.prog().log; return l[l.length - 1]; });

// ---------- Songs list ----------
await pickSong(page, 'ode');
ok(/Left hand: Bass note/.test(await text('.dpane')), 'Ode: Left hand: Bass note');
ok(!(await page.$('.sgrow:has-text("Ode to Joy · chords")')), 'the old "Ode to Joy · chords" is not a separate song any more');
await songMore(page, 'ode');
ok(!!(await page.$('#sheet [data-x=lhlist][data-id=ode]')), 'Left hand pattern in the ⋯ of Ode');
await shot('01-songs');

// ---------- Pattern picker from the list ----------
await page.click('#sheet [data-x=lhlist][data-id=ode]');
await sleep(300);
ok((await page.$$('.sheet .prow')).length === 6, 'pattern sheet: 6 left-hand patterns for Ode');
ok(/Bass note/.test(await text('.sheet .prow.cur')), 'Bass note is in use');
await page.click('.sheet .prow[data-v=chord1]');
await sleep(150);
ok(/Chord on beat 1 on C/.test(await text('.sheet .pdet')) && /C3 \(5\) · E3 \(3\) · G3 \(1\)/.test(await text('.sheet .pdet')), 'detail: C = C3 E3 G3, fingers 5 3 1: ' + (await text('.sheet .pdet b')));
await page.click('.sheet .prow[data-v=broken]');
await sleep(150);
ok(/Ahead of your map/.test(await text('.sheet .prow[data-v=broken]')) && /Use anyway/.test(await text('.sheet .btns')), 'Broken chord is ahead of the map: Use anyway');
await shot('02-pick-pattern');
await page.click('.sheet .prow[data-v=chord1]');
await sleep(100);
await page.click('.sheet [data-x=puse]');
await sleep(400);
let s = await sp();
ok(s.id === 'ode~chord1' && s.hands === 'L' && s.from === 0 && s.to === 4, 'Use: Ode with Chord on beat 1, Learn bars 1–4 left hand: ' + JSON.stringify(s));
ok(JSON.stringify(s.ids.slice().sort()) === JSON.stringify([48, 52, 55]), 'first step is C in root position C3 E3 G3: ' + s.ids);
ok(/Chord on beat 1/.test(await text('.lhbar .lhpick')) && /New in this piece/.test(await text('.lhbar')), 'Left hand bar: Chord on beat 1, New in this piece');
ok((await page.$$('#tl .chn')).length >= 4, 'chord lane on the timeline');

// ---------- Chord feedback in Learn ----------
await page.evaluate(() => { __fake.on(48); __fake.on(55); });
await sleep(700);
ok(/C: you hold C3 and G3\. Missing: E3/.test(await text('#sfb')), 'partial chord: ' + (await text('#sfb')));
await shot('03-partial');
await page.evaluate(() => { __fake.off(48); __fake.off(55); });
await sleep(50);
await page.evaluate(() => { __fake.on(55); __fake.on(60); __fake.on(52); });
await sleep(100);
ok(/E3 is the lowest key\. Root position: C3 at the bottom/.test(await text('#sfb')), 'not root position: ' + (await text('#sfb')));
await page.evaluate(() => { [55, 60, 52].forEach((m) => __fake.off(m)); });
await sleep(50);
await page.click('[data-act=song-restart]'); // 0.40.3: the wrong chord moved the run on; back to the C chord
await sleep(200);
await page.evaluate(() => { __fake.on(60); __fake.on(64); __fake.on(67); });
await sleep(100);
ok(/one octave high \(C4 E4 G4\)/.test(await text('#sfb')), 'octave too high: ' + (await text('#sfb')));
await page.evaluate(() => { [60, 64, 67].forEach((m) => __fake.off(m)); });
await sleep(50);
await page.click('[data-act=song-restart]');
await sleep(200);
await playRun();
await sleep(200);
let lg = await lastLog();
ok(lg.song === 'ode~chord1' && lg.hands === 'L' && !lg.errs, 'left-hand run stored under the pattern: ' + lg.song + ' ' + lg.hands);

// right hand goes to the piece (shared by all patterns)
await page.click('[data-act=song-hands][data-v=R]');
await sleep(200);
await playRun();
await sleep(200);
lg = await lastLog();
ok(lg.song === 'ode' && lg.hands === 'R', 'right-hand run stored under the piece: ' + lg.song);
ok(await page.evaluate(() => { const P = window.__piano.state().sp; const v = window.__piano.E.patProg(window.__piano.prog(), P.song); return !!v.songs[P.song.id].bars[0].R && !!v.songs[P.song.id].bars[0].L; }), 'the pattern view sees the right hand of the piece and its own left hand');

// ---------- Chord names view ----------
await page.click('[data-act=song-hands][data-v=B]');
await sleep(150);
await page.click('[data-x=lhview][data-v=chords]');
await sleep(300);
ok((await page.$$('#tl .chblk')).length >= 4, 'Chord names view: left hand as chord blocks');
ok(!(await page.$('#kbw .lh')), 'Chord names view: no left-hand key lit on the keyboard');
await shot('04-chord-names');
await page.evaluate(() => { __fake.on(43); __fake.on(48); __fake.on(50); });
await sleep(100);
ok(/Not C: you played G2 C3 D3\. C = C E G/.test(await text('#sfb')), 'wrong chord by name: ' + (await text('#sfb')));
await page.evaluate(() => { [43, 48, 50].forEach((m) => __fake.off(m)); });
await page.click('[data-x=lhview][data-v=keys]');
await sleep(200);

// ---------- Chords sheet ----------
await page.click('[data-x=chords]');
await sleep(200);
ok((await page.$$('.sheet .chc')).length === 2 && /G2 B2 D3/.test(await text('.sheet .chgrid')), 'Chords sheet: C and G in root position');
await shot('05-chords');
await page.click('.sheet [data-act=sheet]');
await sleep(150);

// ---------- Rhythm both hands: one late chord change, left hand loud, pedal held through ----------
await page.click('[data-x=pedal]');
await sleep(150);
ok((await page.$$('#tl .pedal .pl')).length >= 1, 'Pedal switch: the pedal line under the notes');
await page.evaluate(() => { const c = window.__piano.cfg(); c.song.metro = false; c.lat = { ms: 0 }; c.song.tempo.ode = 60; });
await page.evaluate((m) => window.__piano.songMode(m), 'rhythm');
await sleep(250);
await page.click('#runBtn');
await sleep(200);
await page.evaluate(() => {
  const P = window.__piano.state().sp, bm = 1000, b0 = 0, first = performance.now() + 300;
  window.__fake.pedal(true);
  const list = P.notes.map((n) => ({ m: n.m, v: n.h === 'L' ? 100 : 60, at: first + (n.t - b0) * bm + (n.h === 'L' && Math.abs(n.t - 4) < 0.01 ? 260 : n.h === 'L' && Math.abs(n.t - 14) < 0.01 ? 200 : 0), hold: Math.max(60, n.d * bm * 0.9) }));
  window.__fake.play(list);
});
for (let k = 0; k < 80 && (await sp()).rs !== 'done'; k++) await sleep(250);
lg = await lastLog();
ok(lg.song === 'ode~chord1' && lg.mode === 'rhythm' && lg.hands === 'B', 'Rhythm run stored under the pattern');
ok(/chord changes on time/i.test(await text('#sres')) && /Chord changes on time\s*(3 of 5|1 of 3|2 of 4|3 of 4|1 of 2)/.test(await text('#sres .nrow')), 'result: chord changes on time KPI: ' + (await text('#sres .nrow')));
ok(!!(await page.$('#tl .late')), 'late label in the chord lane');
ok(/Balance/.test(await text('#sres')) && /left hand was louder/.test(await text('#sres')), 'Balance observation: left hand louder');
ok(/No pedal in this pass|Pedal: /.test(await text('#sres')), 'the pedal card under the Rhythm result');
ok(/reached G late/.test(await text('#snext')) && /Drill C → G/.test(await text('#snext')) && /Start the loop/.test(await text('#snext')), 'Next: drill C → G or loop around the late change: ' + (await text('#snext .why')));
await shot('06-rhythm-late-balance-pedal');
await page.evaluate(() => window.__fake.pedal(false));
await page.click('[data-x=hpair]');
await sleep(400);
ok(await page.evaluate(() => window.__piano.state().screen === 'beat' && /C ⇄ G/.test(window.__piano.state().beat.title)), 'Drill C → G opens Harmony chord changes on the beat');
await page.click('[data-act=h-close]').catch(() => {});
await sleep(200);

// ---------- Shchedryk (0.29.0): Viktor's arrangement has its own written left hand, no generated patterns ----------
await page.evaluate(() => window.__piano.openSong('shchedryk~waltz', 0, 'L', { from: 4, to: 8 })); // an old link to a pattern
await sleep(300);
await page.evaluate((m) => window.__piano.songMode(m), 'notes').catch(() => {});
await sleep(200);
s = await sp();
ok(s.id === 'shchedryk' && s.ids.length === 1 && s.ids[0] === 55, 'Shchedryk: an old pattern id opens the piece itself, bar 5 starts on G3: ' + s.id + ' ' + JSON.stringify(s.ids));
ok(!(await page.$('.lhpick')), 'Shchedryk: no left-hand pattern picker');

ok(!errors.length, 'no console errors: ' + errors.join(' | '));
await browser.close();
console.log(fails ? fails + ' FAILED' : 'ALL PASS');
process.exit(fails ? 1 : 0);
