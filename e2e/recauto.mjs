// Auto recording of song tries end to end (audio stage 4): a fake piano whose strokes sound in the fake microphone LAG ms
// later, so the cut (2 s before, 3 s after) and the lining up of sound and keys are checked on the real file.
// Run: node e2e/recauto.mjs (own server). SHOTS=dir.
import { createRequire } from 'module';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { framed } from './ui.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = new URL('..', import.meta.url).pathname;
const TYPES = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.wav': 'audio/wav' };
const srv = http.createServer((q, r) => {
  let f = decodeURIComponent(q.url.split(/[?#]/)[0]);
  if (f.endsWith('/')) f += 'index.html';
  fs.readFile(path.join(ROOT, path.normalize(f)), (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(e ? '' : d); });
}).listen(0);
const URL_ = `http://localhost:${srv.address().port}/`;
const shots = process.env.SHOTS || '', dir = fs.mkdtempSync(path.join(os.tmpdir(), 'piano-rec-'));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

const fakes = () => {
  window.__pianoFrame = true; // the Fold's play frame
  const input = { id: 'i1', name: 'Fake FP-10', state: 'connected', type: 'input', onmidimessage: null };
  const access = { inputs: new Map([['i1', input]]), outputs: new Map(), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  const perm = { name: 'microphone', state: localStorage.getItem('test.mic') || 'prompt', onchange: null };
  const query = navigator.permissions.query.bind(navigator.permissions);
  navigator.permissions.query = async (d) => (d.name === 'midi' ? { state: 'granted' } : d.name === 'microphone' ? perm : query(d));
  window.__mic = { open: 0, opened: 0, deny: false };
  navigator.mediaDevices.getUserMedia = async () => {
    if (window.__mic.deny) { perm.state = 'denied'; localStorage.setItem('test.mic', 'denied'); throw new DOMException('no', 'NotAllowedError'); }
    perm.state = 'granted'; localStorage.setItem('test.mic', 'granted');
    const ac = new AudioContext({ sampleRate: 48000 });
    await ac.resume();
    const dest = ac.createMediaStreamDestination(), out = ac.createGain(), nb = ac.createBuffer(1, 48000, 48000), d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() - 0.5) * 0.004;
    const room = ac.createBufferSource(); room.buffer = nb; room.loop = true; room.connect(out); out.connect(dest); room.start();
    window.__mic.open++; window.__mic.opened++; window.__mic.gain = out;
    window.__stroke = (m, v) => {
      const at = ac.currentTime + 0.085 - (performance.now() - window.__strokeT) / 1000, g = ac.createGain();
      g.connect(out); g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.25 * v / 127, at + 0.004); g.gain.setTargetAtTime(0, at + 0.01, 0.25);
      [1, 2, 3].forEach((k) => { const o = ac.createOscillator(), q = ac.createGain(); q.gain.value = 1 / k; o.frequency.value = 440 * 2 ** ((m - 69) / 12) * k; o.connect(q).connect(g); o.start(at); o.stop(at + 1.5); });
    };
    const t = dest.stream.getAudioTracks()[0], stop = t.stop.bind(t);
    window.__mic.track = t;
    t.stop = () => { if (t.readyState === 'live') window.__mic.open--; stop(); ac.close(); window.__stroke = null; };
    return dest.stream;
  };
  window.__press = (midi, v = 80) => { const t = performance.now(); input.onmidimessage({ data: [0x90, midi, v], timeStamp: t }); window.__strokeT = t; if (window.__stroke) window.__stroke(midi, v); setTimeout(() => input.onmidimessage({ data: [0x80, midi, 0], timeStamp: performance.now() }), 80); };
  window.__plug = (on) => { input.state = on ? 'connected' : 'disconnected'; access.inputs = new Map(on ? [['i1', input]] : []); if (access.onstatechange) access.onstatechange({ port: input }); };
  window.__hide = (hidden) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden }); document.dispatchEvent(new Event('visibilitychange')); };
  window.__wake = 0;
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { window.__wake++; const l = new EventTarget(); l.release = async () => { window.__wake--; l.dispatchEvent(new Event('release')); }; return l; } } });
};
const errors = [];
let ctx, page;
async function open(size = { width: 960, height: 830 }) {
  ctx = await chromium.launchPersistentContext(dir, { viewport: size, hasTouch: true, args: ['--autoplay-policy=no-user-gesture-required'], serviceWorkers: 'block' });
  await ctx.addInitScript(fakes);
  page = framed(ctx.pages()[0]);
  page.on('pageerror', (e) => errors.push(e.message));
}
const shot = async (n) => { if (!shots) return; await page.waitForTimeout(500); await page.screenshot({ path: path.join(shots, n + '.png') }); };
const said = () => page.evaluate(() => { const e = document.getElementById('recSay'); return e && !e.hidden ? e.textContent : ''; });
const waitSay = (re) => page.waitForFunction((s) => { const e = document.getElementById('recSay'); return e && !e.hidden && new RegExp(s).test(e.textContent); }, re.source, { timeout: 15000 });
const recs = () => page.evaluate(() => new Promise((res) => { const q = indexedDB.open('piano.audio'); q.onsuccess = () => { const db = q.result, r = db.transaction('recs').objectStore('recs').getAll(); r.onsuccess = () => { db.close(); res(r.result); }; }; }));
const song = async () => { await page.evaluate(() => window.__piano.openSong('shchedryk', 0, 'R')); await page.waitForSelector('.recb'); };

const st = () => page.evaluate(() => { const b = document.querySelector('.recb'); return b ? b.className : ''; });
const until = (cls, ms = 8000) => page.waitForFunction((c) => { const b = document.querySelector('.recb'); return b && c.split(' ').every((k) => (k[0] === '!' ? !b.classList.contains(k.slice(1)) : b.classList.contains(k))); }, cls, { timeout: ms });
const state = (f) => page.evaluate(f);
// plays the open bars as written, one step each gap ms; n = only so many steps
const play = (gap, n = 999) => page.evaluate(async ([gap, n]) => {
  const steps = window.__piano.state().sp.steps.map((x) => x.ids.slice()).slice(0, n);
  for (let i = 0; i < steps.length; i++) { steps[i].forEach((m) => window.__press(m, 60 + (i * 17) % 50)); if (i < steps.length - 1) await new Promise((r) => setTimeout(r, gap + (i * 37) % 60)); }
  return steps.length;
}, [gap, n]);

await open();
await page.goto(URL_ + '#/settings');
await page.waitForSelector('#recSet');
await page.click('[data-x="mode"][data-v="auto"]');
await page.click('[data-x="keep"][data-v="15"]');
ok(/Kept: full pieces and tries over 15 s/.test(await page.textContent('#recSet')), 'Settings: Auto, tries over 15 s');
await state(() => { window.__piano.go('songs'); window.__piano.openSong('shchedryk', 0, 'R'); });
await until('auto !armed');
ok(await state(() => window.__mic.opened) === 0, 'not allowed yet: the microphone stays closed');
await page.click('.recb');
await page.click('[data-x="allow"]');
await page.click('#sheet [aria-label="Close"]');

// Learn (0.99.0): Auto does not record, says nothing over the notes, and the sheet still records by hand
await page.waitForTimeout(2600);
await play(200, 5);
await page.evaluate(() => window.__piano.openSong('shchedryk', 0, 'R'));
await page.waitForTimeout(1500);
ok(/ auto(?!.*armed)/.test(await st()) && await state(() => window.__mic.open) === 0 && !(await said()) && !(await recs()).length, 'Learn: nothing is recorded, no line over the notes');
await page.click('.recb');
ok(/Auto does not record here/.test(await page.textContent('#recSheet')), 'the sheet says why');
await page.click('#recNow');
await until('on');
await shot('0-learn-by-hand');
await page.click('#sheet [aria-label="Close"]');
await play(300, 4);
await page.click('.recb');
await waitSay(/Saved/);
ok((await recs()).length === 1 && (await recs())[0].mode === 'man', 'Record now records by hand in Learn');
await page.click('#recSay [data-x="undo"]');
await page.waitForTimeout(14500);
ok(!(await recs()).filter((r) => !r.del).length, 'and Undo takes it back');

// Flow is a piece played: from here Auto records
await page.evaluate(() => document.getElementById('axFlow').click());
await until('armed');
await page.click('.recb');
await until('armed');
await page.waitForFunction(() => document.getElementById('recMeter') && /Test 5 s/.test(document.getElementById('recSheet').textContent));
ok(await state(() => window.__mic.open) === 1, 'allowed: it listens, the sheet shows its level');
await shot('1-sheet-auto');
await page.click('#sheet [aria-label="Close"]');
await page.waitForTimeout(2600);
await shot('2-armed');

// a short try, broken off: nothing stays
await play(300, 5);
await until('on');
await page.evaluate(() => window.__piano.openSong('shchedryk', 0, 'R'));
await until('armed');
ok((await recs()).length === 0, 'a short try leaves nothing');

// a try played to the end
await page.waitForTimeout(2500);
let n = await state(() => window.__piano.state().sp.steps.length);
const gap = Math.max(300, 17000 / n);
await play(gap, 6); await page.waitForTimeout(200); await shot('3-recording');
await page.evaluate(() => window.__piano.openSong('shchedryk', 0, 'R')); await page.waitForTimeout(2500);
await play(gap);
await until('on tail');
ok(/Last notes fade out/.test(await said()), 'the end rings out');
await shot('4-tail');
await waitSay(/Saved/);
await until('armed');
await shot('5-saved');
let l = (await recs()).filter((r) => !r.del);
const log = await state(() => { const l = window.__piano.history(), e = l[l.length - 1]; return { id: e.id, keys: e.keys.map((k) => [k[0], k[1]]), range: e.range }; });
ok(l.length === 1 && l[0].mode === 'auto' && /^Shchedryk/.test(l[0].name), 'one recording: ' + JSON.stringify(l.map((r) => [r.name, r.from, r.on, r.ms])));
let r = l[0];
ok(r.on - r.from === 2000, 'it starts 2 s before the first note');
const lastOff = r.ev.filter((e) => e[2] === 0).at(-1)[0];
ok(Math.abs(r.ms - lastOff - 3000) < 60, 'and ends 3 s after the last: ' + (r.ms - lastOff));
ok(r.tries.length === 1 && r.tries[0].id === log.id && r.tries[0].from + '-' + r.tries[0].to === log.range && r.tries[0].errs === 0, 'it knows its try: ' + JSON.stringify(r.tries[0]));
const on = r.ev.filter((e) => e[2] > 0 && e[0] >= r.on);
ok(log.keys.length === on.length && log.keys.every((k, i) => Math.abs(k[0] + r.tries[0].a - on[i][0]) <= 2 && k[1] === on[i][1]), 'the key rows of the try sit on the keys of the file');
for (let i = 0; i < 60 && !(await recs()).find((x) => x.id === r.id).sync; i++) await page.waitForTimeout(500);
r = (await recs()).find((x) => x.id === r.id);
// the truth: when the first stroke is heard in the decoded file (nothing sounds before it)
const heard = await page.evaluate(async ([id, on]) => {
  const { openAudio } = await import('/js/rec/audiostore.js'), b = await (await openAudio()).blob(id);
  const a = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await b.arrayBuffer()), d = a.getChannelData(0);
  let i = Math.round((on - 200) * 48); while (i < d.length && Math.abs(d[i]) < 0.012) i++;
  return i / 48 - on;
}, [r.id, r.on]);
ok(heard > 70 && heard < 160 && r.sync && r.sync.off != null && Math.abs(r.sync.off - heard) <= 10, `sound and keys lined up: heard ${heard.toFixed(1)} ms after its key, found ` + JSON.stringify(r.sync));

// broken off after 10 s: said, and Keep it brings it back
await page.waitForTimeout(500);
await play(gap, Math.ceil(11500 / gap));
await page.evaluate(() => window.__piano.openSong('shchedryk', 0, 'R'));
await waitSay(/Not kept · 0:1[0-3](Restarted|Stopped) before 15 s/);
await shot('6-not-kept');
await page.click('#recSay [data-x="keepit"]');
await waitSay(/Kept · 0:1/);
ok((await recs()).filter((x) => !x.del).length === 2, 'Keep it keeps it');

// the first note of the next try takes the line away
await play(gap, 2);
await until('on !tail');
await page.waitForFunction(() => document.getElementById('recSay').hidden === true);
ok(true, 'the next try clears the line');
// leaving the song lets the microphone go
await page.evaluate(() => window.__piano.go('songs'));
await page.waitForFunction(() => window.__mic.open === 0, null, { timeout: 8000 });
ok(await state(() => window.__wake) === 0, 'leaving the song: microphone and screen are let go');

// the list: length without the lead, star, playing starts at the first note
await page.evaluate(() => window.__piano.go('recs'));
await page.waitForSelector('.recrow');
await page.click('.recrow:last-child [data-x="star"]');
ok((await recs()).find((x) => x.id === r.id).star === 1, 'a star');
await page.click('.recrow:last-child .recpl');
const tp = Date.now();
await page.waitForFunction(() => /0:0[12] \/ 0:2/.test(document.querySelector('.recrow:last-child .len').textContent));
const pos = await state(() => document.querySelector('.recrow:last-child .len').textContent);
ok(Date.now() - tp < 3000, `it plays from its own start (the file has ${r.from} ms before it): ` + pos);
await shot('7-recordings');
await page.click('.recrow:last-child .recpl');

// timed modes and Flow go through the same door
const modes = {};
await page.evaluate(() => { window.__piano.go('settings'); }); await page.waitForSelector('#recSet');
await page.click('[data-x="keep"][data-v="0"]');
for (const m of ['rhythm', 'perf', 'flow']) {
  await page.evaluate((m) => { window.__piano.openSong('ode', 0, 'R', m === 'flow' ? undefined : { from: 0, to: 2, mode: m, metro: false }); }, m).catch((e) => console.log(e.message));
  if (m === 'flow') await page.evaluate(() => { const b = document.getElementById('axFlow'); if (b) b.click(); });
  await until('armed'); await page.waitForTimeout(400);
  const b = await page.$('[data-act="song-start"]'); if (m !== 'flow' && b) await b.click();
  await play(400, 4);
  modes[m] = await until('on', 3000).then(() => true, () => false);
  await page.evaluate(() => window.__piano.go('songs'));
  await page.waitForFunction(() => window.__mic.open === 0, null, { timeout: 12000 });
}
ok(modes.rhythm && modes.perf && modes.flow, 'recorded in Rhythm, Performance and Flow: ' + JSON.stringify(modes));

// a whole piece, however short: kept, and the take of the week
await page.evaluate(() => window.__piano.openSong('ode', 0, 'R'));
await page.evaluate(() => document.getElementById('axFlow').click()); await page.waitForTimeout(200); // ‹ from Flow opens the next piece in Learn (0.103.0)
await page.evaluate(() => document.querySelector('[data-act="song-all"]').click());
await until('armed'); await page.waitForTimeout(2200);
await play(120);
await waitSay(/Saved.*Best full take of week \d+ so far/);
await shot('8-week');
const full = (await recs()).find((x) => x.full);
ok(full && full.wk > 0 && full.tries[0].full && (await recs()).filter((x) => x.wk).length === 1, 'a full piece is kept and gets the star of the week');

// the phone takes it in the middle; Auto comes back by itself
await page.evaluate(() => window.__piano.openSong('shchedryk', 0, 'R')); await until('armed'); await page.waitForTimeout(500);
await play(400, 4);
await page.evaluate(() => window.__mic.track.onended());
await waitSay(/The phone took the microphone/);
await shot('8-call');
await until('armed', 12000);
await page.waitForFunction(() => document.getElementById('recSay').hidden);
ok(true, 'after a call Auto listens again, its line goes');
await page.evaluate(() => window.__hide(true));
await page.waitForFunction(() => window.__mic.open === 0);
await page.evaluate(() => window.__hide(false));
await until('armed');
ok(true, 'the app in the background: the microphone is let go, back in the app it listens');
await page.evaluate(() => window.__plug(false));
await until('!armed', 6000);
ok(await state(() => window.__mic.open) === 0, 'no piano: it does not listen');
await page.click('.recb');
ok(/Auto waits for the piano/.test(await page.textContent('#recSheet')), 'and the sheet says why');
await page.click('[data-x="mode"][data-v="off"]');
await page.click('#sheet [aria-label="Close"]');
await page.evaluate(() => window.__plug(true)); await page.waitForTimeout(2500);
ok(await state(() => window.__mic.open) === 0 && / off/.test(await st()), 'Off is off');

// the limit asks
await page.evaluate(() => { window.__piano.go('settings'); }); await page.waitForSelector('#recSet');
await page.evaluate(() => document.getElementById('recSet').scrollIntoView());
await shot('9-settings');
await page.setViewportSize({ width: 412, height: 915 });
await page.evaluate(() => document.getElementById('recSet').scrollIntoView());
await shot('10-settings-phone');
ok(await state(() => document.documentElement.scrollWidth <= innerWidth), 'nothing sticks out on the phone');
ok(!errors.length, 'no page errors ' + errors.join('; '));
await ctx.close();
srv.close();
fs.rmSync(dir, { recursive: true, force: true });
process.exit(fails ? 1 : 0);
