// Metronome on piano (0.13.0, trial) with a fake Roland FP-10 that answers SysEx like the FP-30 protocol, 30 ms each way.
// Run: python3 -m http.server 8123 & node e2e/pianometro.mjs   (SHOTS=dir saves screenshots)
import { createRequire } from 'module';
import { framed, tempoSheet } from './ui.mjs';
const sheetText = async (page) => { await tempoSheet(page); const t = await page.textContent('[data-ms=metro]'); await tempoSheet(page, false); return t; }; // 0.103.0: who clicks stands in Tempo and click
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };

// Fake piano. LAT ms from the app to the piano and back. The metronome clicks from the moment the toggle arrives.
const fakeRoland = ({ refuse = false } = {}) => {
  const LAT = 30;
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const P = { on: false, bpm: 120, beat: 3, clickAt: null, asks: [], sysexAsked: [], log: [], oscs: 0 };
  const now = () => performance.now();
  const toApp = (d) => setTimeout(() => input.onmidimessage && input.onmidimessage({ data: new Uint8Array(d), timeStamp: now() }), LAT);
  const sum = (b) => (0x80 - (b.reduce((a, x) => a + x, 0) % 0x80)) & 0x7f;
  const dt1 = (addr, data) => { const body = [...addr, ...data]; return [0xf0, 0x41, 0x10, 0, 0, 0, 0x28, 0x12, ...body, sum(body), 0xf7]; };
  const onMsg = (d) => {
    const t = now();
    P.log.push([t, d.map((x) => x.toString(16).padStart(2, '0')).join(' ')]);
    if (d[0] !== 0xf0) return;
    if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return toApp([0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x19, 0x03, 0x00, 0x00, 0x10, 0x01, 0x00, 0x00, 0xf7]);
    if (d[1] !== 0x41 || d[6] !== 0x28) return;
    const a = d.slice(8, 12).map((x) => x.toString(16).padStart(2, '0')).join(''), data = d.slice(12, -2);
    if (d[7] === 0x12) {
      if (a === '01000509') { P.on = !P.on; P.clickAt = P.on ? t : null; toApp(dt1([1, 0, 1, 0x0f], [P.on ? 1 : 0])); } // reports the change, like the app's notification mode
      if (a === '01000309') P.bpm = data[0] * 128 + data[1];
      if (a === '0100021f') P.beat = data[0];
    }
    if (d[7] === 0x11 && a === '01000100') {
      const b = new Array(0x40).fill(0);
      b[0x0f] = P.on ? 1 : 0; b[0x08] = P.bpm >> 7; b[0x09] = P.bpm & 0x7f;
      toApp(dt1([1, 0, 1, 0], b));
    }
  };
  // the piano's message arrives LAT later
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: (d) => { const a = [...d]; if (a[0] === 0xf0 && !access.sysex) throw new DOMException('no sysex', 'InvalidAccessError'); setTimeout(() => onMsg(a), LAT); } };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null, sysex: false };
  navigator.requestMIDIAccess = async (o = {}) => {
    P.sysexAsked.push(!!o.sysex);
    if (o.sysex && refuse) throw new DOMException('denied', 'NotAllowedError');
    access.sysex = !!o.sysex;
    return access;
  };
  navigator.permissions.query = async (q) => ({ state: q.sysex && refuse ? 'prompt' : 'granted' });
  const Osc = window.AudioContext && AudioContext.prototype.createOscillator;
  if (Osc) AudioContext.prototype.createOscillator = function () { P.oscs++; return Osc.call(this); };
  window.__fake = {
    P,
    // the metronome button on the piano: flips it and reports the change
    button: () => onMsg([0xf0, 0x41, 0x10, 0, 0, 0, 0x28, 0x12, 1, 0, 5, 9, 0, 0x71, 0xf7]),
    // a key played on the piano at piano time t: its note-on reaches the app LAT later
    playAt: (m, t, hold) => {
      setTimeout(() => input.onmidimessage({ data: new Uint8Array([0x90, m, 80]), timeStamp: now() }), t + LAT - now());
      setTimeout(() => input.onmidimessage({ data: new Uint8Array([0x80, m, 0]), timeStamp: now() }), t + hold + LAT - now());
    },
  };
};

const browser = await chromium.launch();
const errors = [];
async function open(opts) {
  const ctx = await browser.newContext({ viewport: { width: +(process.env.W || 882), height: +(process.env.H || 690) }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true, colorScheme: 'dark' });
  await ctx.addInitScript(fakeRoland, opts);
  const page = framed(await ctx.newPage());
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL + '#/settings');
  await page.waitForTimeout(300);
  return page;
}
const page = await open({});
const sleep = (ms) => page.waitForTimeout(ms);
const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}.png` }); };
const P = () => page.evaluate(() => ({ ...__fake.P, log: __fake.P.log.map((x) => x[1]) }));
const sysex = async () => (await P()).log.filter((x) => x.startsWith('f0'));

// 1. Settings: off by default, no SysEx asked
ok((await page.textContent('body')).includes('Click comes from'), 'Settings › Piano has Click comes from Piano / Phone');
ok((await page.getAttribute('[data-act=pm-tog][data-v=piano]', 'aria-pressed')) === 'false', 'it is off by default');
let f = await P();
ok(f.sysexAsked.every((x) => !x) && !(await sysex()).length, 'off: MIDI opened without SysEx, nothing sent to the piano');
await shot('01-settings-off');

// 2. Switch on: SysEx is asked, the piano is asked who it is, the app turns remote control on and reads the status
await page.click('[data-act=pm-tog]');
await sleep(700);
f = await P();
ok(f.sysexAsked[f.sysexAsked.length - 1] === true, 'switching on asks the browser for SysEx');
let sx = await sysex();
ok(sx[0] === 'f0 7e 10 06 01 f7', 'identity request first: ' + sx[0]);
ok(sx.includes('f0 41 10 00 00 00 28 12 01 00 03 06 01 75 f7') && sx.includes('f0 41 10 00 00 00 28 12 01 00 03 00 00 01 7b f7'), 'remote control and change reports switched on');
ok(sx.includes('f0 41 10 00 00 00 28 11 01 00 01 00 00 00 00 40 3e f7'), 'status block read');
let meta = await page.textContent('[data-act=pm-tog]', { strict: false }).catch(() => '');
const pmRow = async () => page.evaluate(() => document.querySelector('[data-act=pm-tog]').closest('.row').textContent);
ok(/FP-10 answered · round trip \d+ ms · its metronome reads off/.test(await pmRow()), 'status: ' + (await pmRow()));
const rtt = await page.evaluate(() => window.__piano.state().pm().rtt);
ok(rtt >= 55 && rtt <= 110, 'round trip measured about 60 ms: ' + rtt);
ok(await page.$('[data-act=pm-test]'), 'Test piano metronome row shows once the piano answered');
await shot('02-settings-on');

// 3. Test button: on at 80 bpm, off again after 8 clicks
await page.click('[data-act=pm-test]');
await sleep(500);
f = await P();
ok(f.on && f.bpm === 80 && f.beat === 3, 'Test: piano metronome on at 80 bpm, 4/4: ' + JSON.stringify({ on: f.on, bpm: f.bpm, beat: f.beat, log: f.log.slice(-4) }));
await sleep(6200);
ok(!(await P()).on, 'Test: off again after 8 clicks');

// 4. Rhythm run with the piano's metronome: tempo and beat sent at Start, no app clicks, the line on the piano's beat
await page.evaluate(() => { const c = window.__piano.cfg(); c.metro.src = 'piano'; c.song.tempo.shchedryk = 100; c.song.metro = true; window.__piano.openSong('shchedryk', 0, 'L', { from: 0, to: 4, mode: 'rhythm' }); });
await sleep(300);
ok(/The FP-10 clicks the beats/.test(await sheetText(page)), 'song screen: Tempo and click says that the piano clicks');
const oscBefore = (await P()).oscs;
await page.click('[data-act=song-start]');
await sleep(400);
f = await P();
ok(f.on && f.bpm === 120 && f.beat === 2, 'Start: piano metronome on at 120 bpm, 3/4: ' + JSON.stringify({ on: f.on, bpm: f.bpm, beat: f.beat }));
ok(/The piano is clicking/.test(await page.textContent('#sfb')), 'wait text: ' + (await page.textContent('#sfb')));
await shot('03-rhythm-wait-piano');
// play G3 per bar on the piano's clicks, starting 3 clicks in
await page.evaluate(() => { const p = __fake.P, bm = 500; for (let bar = 0; bar < 4; bar++) __fake.playAt(55, p.clickAt + (3 + bar * 3) * bm, 1350); });
await sleep(3 * 500 + 4 * 1500 + 900);
const run = await page.evaluate(() => { const P = window.__piano.state().sp; const l = window.__piano.prog().log.filter((x) => x.mode === 'rhythm' && !x.ab).pop(); return { rs: P.rs, fb: P.fb, l }; });
ok(run.rs === 'done' && /^Clean and on time/.test(run.fb), 'played on the piano clicks = clean: ' + run.fb);
ok(run.l && run.l.pm && Math.abs(run.l.pm.snap) <= 15 && run.l.dev.every((d) => Math.abs(d) <= 15), 'line on the piano beat: snap ' + (run.l && JSON.stringify(run.l.pm)) + ', dev ' + (run.l && run.l.dev));
ok((await P()).oscs === oscBefore, 'no app clicks while the piano clicks');
await sleep(300);
ok(!(await P()).on, 'run over: piano metronome off');

// 5. first note 60 ms after a piano click (inside the on-time window, 80 ms at 120 bpm): the line stays on the piano's beat
await page.click('[data-act=song-start]');
await sleep(400);
await page.evaluate(() => { const p = __fake.P, bm = 500; for (let bar = 0; bar < 4; bar++) __fake.playAt(55, p.clickAt + (3 + bar * 3) * bm + (bar === 0 ? 60 : 0), 1350); });
await sleep(3 * 500 + 4 * 1500 + 900);
const run2 = await page.evaluate(() => { const P = window.__piano.state().sp; const l = window.__piano.prog().log.filter((x) => x.mode === 'rhythm' && !x.ab).pop(); return { fb: P.fb, l }; });
ok(run2.l.dev[0] >= 45 && run2.l.dev.slice(1).every((d) => Math.abs(d) <= 15), 'first note 60 ms after the click is judged late by it, the rest on time: dev ' + run2.l.dev + ' · ' + run2.fb);
// 5b (0.25.4). the piano's real clicks 200 ms after the estimate (its first click is not where the app thinks): the first
// note is off the estimated beat, so the line starts on it and a run on the real clicks is on time
await page.click('[data-act=song-start]');
await sleep(400);
await page.evaluate(() => { const p = __fake.P, bm = 500; for (let bar = 0; bar < 4; bar++) __fake.playAt(55, p.clickAt + 200 + (3 + bar * 3) * bm, 1350); });
await sleep(3 * 500 + 4 * 1500 + 1100);
const run3 = await page.evaluate(() => { const P = window.__piano.state().sp; const l = window.__piano.prog().log.filter((x) => x.mode === 'rhythm' && !x.ab).pop(); return { fb: P.fb, l }; });
ok(run3.l.pm && run3.l.pm.snap === null && run3.l.dev.every((d) => Math.abs(d) <= 15), 'piano clicks 200 ms off the estimate: the line starts on the first note, all on time: ' + JSON.stringify(run3.l.pm) + ', dev ' + run3.l.dev + ' · ' + run3.fb);

// 6. Stop while the piano clicks and waits: off
await page.click('[data-act=song-start]');
await sleep(300);
ok((await P()).on, 'Start again: piano on');
await page.click('[data-act=song-start]'); // Stop
await sleep(300);
ok(!(await P()).on, 'Stop: piano off');

// 7. Notes mode: the metronome switch drives the piano; leaving the song turns it off
await page.evaluate((m) => window.__piano.songMode(m), 'notes');
await sleep(400);
ok((await P()).on, 'Notes mode with the metronome on: piano clicks');
await page.click('[data-act=song-metro]');
await sleep(300);
ok(!(await P()).on, 'metronome switch off: piano off');
await page.click('[data-act=song-metro]');
await sleep(300);
f = await P();
ok(f.on, 'switch on again: piano on' + (f.on ? '' : ' ' + JSON.stringify(f.log.slice(-6)) + ' ' + JSON.stringify(await page.evaluate(() => ({ pm: window.__piano.state().pm(), metro: window.__piano.cfg().song.metro, mode: window.__piano.cfg().song.mode })))));
await page.click('.top [data-go=songs]');
await sleep(300);
ok(!(await P()).on, 'leaving the song: piano off');

// 8. a metronome started on the piano itself is left alone
const toggles = async () => (await sysex()).filter((x) => x.includes('01 00 05 09')).length;
await sleep(600);
await page.evaluate(() => __fake.button());
await sleep(200);
const tg0 = await toggles();
ok(await page.evaluate(() => { const p = window.__piano.state().pm(); return p.on === true && !p.mine; }), 'metronome button on the piano: the app sees it on, not its own');
await page.evaluate(() => window.__piano.show('settings'));
await sleep(200);
await page.evaluate(() => window.__piano.show('home'));
await sleep(300);
ok((await toggles()) === tg0 && (await P()).on, 'screens change: no toggle sent for a metronome the app did not start');

// 9. option off: app clicks again, no SysEx in songs
await page.evaluate(() => { __fake.button(); window.__piano.show('settings'); });
await sleep(200);
await page.click('[data-act=pm-tog][data-v=phone]');
await sleep(200);
const n0 = (await sysex()).length, o0 = (await P()).oscs;
await page.evaluate(() => window.__piano.openSong('shchedryk', 0, 'L', { from: 0, to: 4, mode: 'notes' }));
await sleep(600);
ok((await sysex()).length === n0 && (await P()).oscs > o0, 'option off: the app clicks, nothing goes to the piano');
ok(!/The FP-10 clicks/.test(await sheetText(page)), 'option off: no piano note on the switch');

// 10. SysEx refused: switch goes back off, plain MIDI keeps working
const p2 = await open({ refuse: true });
await p2.click('[data-act=pm-tog]');
await p2.waitForTimeout(400);
const st2 = await p2.evaluate(() => ({ on: window.__piano.cfg().pianoMetro, m: window.__piano.state().midi }));
ok(!st2.on && st2.m.access && st2.m.inputId === 'in1' && st2.m.sysexErr === 'NotAllowedError', 'SysEx refused: option back off, MIDI still connected');
ok((await p2.evaluate(() => document.querySelector('[data-act=pm-tog]').closest('.row').textContent)).includes('not allowed'), 'Settings says piano control was not allowed');
if (shots) await p2.screenshot({ path: `${shots}/04-refused.png` });

ok(!errors.length, 'no page errors: ' + errors.join(' | '));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
