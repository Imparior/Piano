// Song mode end-to-end check with a fake Web MIDI piano, Galaxy Z Fold landscape size.
// Run: python3 -m http.server 8123 & node e2e/song.mjs   (SHOTS=dir saves screenshots)
import { createRequire } from 'module';
import { writeMidi } from '../js/engine/midifile.js';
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
const page = await ctx.newPage();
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

ok((await page.textContent('.blk .h2')).includes('Shchedryk'), 'song list shows Shchedryk');
ok((await page.textContent('[data-act=song-open].pri')).includes('phrase 1, right hand'), 'continue suggests phrase 1, right hand');
await shot('01-songs');

await page.click('[data-act=song-open].pri');
await sleep(250);
// the older checks below tap notes for 40 ms: switch the rhythm check off for them, test it at the end
ok((await page.textContent('[data-act=song-rhythm]')) === 'Rhythm: on', 'Rhythm check is on by default');
await page.click('[data-act=song-rhythm]');
ok((await page.textContent('[data-act=song-rhythm]')) === 'Rhythm: off', 'Rhythm button switches it off');
let s = await sp();
ok(s && s.from === 0 && s.to === 4 && s.hands === 'R' && s.n === 16, 'phrase 1 right hand: 16 steps');
ok((await page.$$eval('#tl .nb', (a) => a.length)) === 20, 'timeline shows 20 note blocks (16 RH + 4 LH)');
ok((await page.$$eval('#tl .barl', (a) => a.length)) === 4, 'timeline has 4 bar lines');
const tgt = await page.evaluate(() => { const r = document.querySelector('#kbw rect[data-m="70"]'); return r.getAttribute('class'); });
ok(tgt.includes('rh'), 'next key B♭4 is highlighted green on the keyboard');
const fing = await page.evaluate(() => [...document.querySelectorAll('#kbw text')].map((t) => t.textContent).filter((x) => x === '3').length);
ok(fing === 1, 'finger number 3 is shown on the next key');
const tlW = await page.evaluate(() => [document.querySelector('#tl svg').getBoundingClientRect().width, document.querySelector('#tl').clientWidth]);
ok(tlW[0] <= tlW[1] + 1, 'whole phrase fits without scrolling (' + tlW.join(' / ') + ')');
await shot('02-phrase1-rh');

// wrong key: feedback, no interruption
await press([69 - 12]);
s = await sp();
ok(s.errs === 1 && s.idx === 0 && /That is A3/.test(s.fb), 'wrong key: counted, named, position kept');
await page.evaluate(() => __fake.on(69 - 12));
await sleep(30);
await shot('03-wrong-key');
await page.evaluate(() => __fake.off(69 - 12));
await playRun();
await sleep(100);
s = await sp();
ok(s.runs === 1 && /wrong key/.test(s.fb), 'run with an error is recorded, not clean');
await sleep(1400);
for (let i = 0; i < 3; i++) { await playRun(); await sleep(1400); }
s = await sp();
ok(s.runs === 4, 'four runs done (' + s.runs + ')');
ok(s.next && s.next.phrase === 0 && s.next.hands === 'L', 'after 3 clean runs: next suggestion is phrase 1, left hand');
const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('piano.songs.v1')));
const m = stored.songs.shchedryk.ranges['0-4'].modes.R;
ok(m.runs === 4 && m.clean === 3 && m.best === 3 && m.missed['70'] === 1, 'progress saved: 4 runs, 3 clean, missed B♭4 once');
const lg = stored.log;
ok(lg.length === 4 && lg[0].keys.length === 18 && lg[0].keys.every((k) => k[2] === 80), 'run log: every key with velocity 80 (first run 16 right + 2 wrong)');
ok(lg[0].keys.filter((k) => k[5] === 0).length === 2 && lg[1].keys.every((k) => Number.isFinite(k[3]) && k[3] >= 30), 'run log: wrong key marked, hold times recorded');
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

// hints off: no target keys painted
await page.click('[data-act=song-hide]');
await sleep(50);
ok(!(await page.evaluate(() => [...document.querySelectorAll('#kbw rect')].some((r) => /\b(rh|lh)\b/.test(r.getAttribute('class'))))), 'Hide hints: keyboard shows no target keys');
ok((await page.textContent('[data-act=song-hide]')) === 'Show hints', 'button now says Show hints');
await shot('07-hints-hidden');
await page.click('[data-act=song-hide]');
ok(await page.evaluate(() => [...document.querySelectorAll('#kbw rect')].some((r) => /\b(rh|lh)\b/.test(r.getAttribute('class')))), 'Show hints: target keys are back');

// custom range across phrases, tempo, listen through MIDI out
await page.selectOption('[data-act=song-from]', { value: '2' });
await sleep(150);
await page.selectOption('[data-act=song-to]', { value: '6' });
await sleep(150);
s = await sp();
ok(s.from === 2 && s.to === 6, 'custom bar range 3–6 (transition between phrases): ' + s.from + '-' + s.to);
await page.$eval('[data-act=song-tempo]', (el) => { el.value = '40'; el.dispatchEvent(new Event('input', { bubbles: true })); });
ok((await page.textContent('#phMeta')).includes('48 bpm'), 'tempo 40 % = 48 bpm');
await page.click('.top .chip');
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
ok((await page.textContent('#phMeta')).includes('bars 1–4'), 'phrases suggested from bars');
await page.goto(URL + '#/songs');
await sleep(200);
ok((await page.$$eval('.blk .h2', (a) => a.map((x) => x.textContent))).includes('Test tune'), 'imported song stays in the list');

// rhythm check: left hand, phrase 1 = one dotted half per bar (3 beats, 72 bpm at 60 % -> 70 % of 2.5 s = 1.75 s)
await page.goto(URL + '#/songs');
await sleep(200);
await page.click('[data-act=song-open].pri');
await sleep(250);
await page.click('[data-act=song-rhythm]');
await page.click('[data-act=song-hands][data-v=L]');
await sleep(200);
await page.$eval('[data-act=song-tempo]', (el) => { el.value = '60'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.click('[data-act=song-restart]');
await sleep(100);
s = await sp();
ok(s.hands === 'L' && s.n === 4, 'rhythm: left hand phrase 1 has 4 long notes');
await press(s.ids, 300);
s = await sp();
ok(s.errs === 0 && /let go too early/.test(await page.textContent('#sfb')), 'rhythm: dotted half held 0.3 s is flagged: ' + (await page.textContent('#sfb')));
await page.evaluate((m) => __fake.on(m), s.ids[0]);
await sleep(600);
ok(await page.isVisible('#hb'), 'rhythm: "hold" bar is shown while the note is down');
await shot('08-hold-bar');
await sleep(1400);
ok((await page.textContent('#hb b')).includes('Long enough'), 'rhythm: bar says Long enough after 70 %');
await page.evaluate((m) => __fake.off(m), s.ids[0]);
await sleep(30);
for (let k = 0; k < 2; k++) { s = await sp(); await press(s.ids, 1900); }
await sleep(150);
s = await sp();
ok(s.runs === 1 && /rhythm mistake/.test(s.fb), 'rhythm: run with a short hold is not clean: ' + s.fb);
await sleep(1500);
for (let k = 0; k < 4; k++) { s = await sp(); await press(s.ids, 1900); }
await sleep(100);
s = await sp();
ok(s.runs === 2 && /^Clean/.test(s.fb), 'rhythm: all notes held long enough = clean run: ' + s.fb);
const lg2 = await page.evaluate(() => JSON.parse(localStorage.getItem('piano.songs.v1')).log);
ok(lg2.some((r) => r.rhythm && r.rhythm.length && r.rhythm[0].type === 'hold'), 'rhythm: mistakes saved in the run log');
// last note of a run: the run waits until it has been held long enough
await sleep(1500);
for (let k = 0; k < 3; k++) { s = await sp(); await press(s.ids, 1900); }
s = await sp();
await page.evaluate((m) => __fake.on(m), s.ids[0]);
await sleep(300);
ok((await sp()).runs === 2, 'rhythm: run does not finish while the last note is still too short');
await sleep(1700);
ok((await sp()).runs === 3, 'rhythm: run finishes when the last note has been held long enough');
await page.evaluate((m) => __fake.off(m), s.ids[0]);

ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
