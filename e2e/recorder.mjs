// The sound recorder end to end (audio stage 3): a fake piano and a fake microphone in a real browser, whose profile lives on
// the disk, so the browser can be killed in the middle of a recording. Run: node e2e/recorder.mjs (own server). SHOTS=dir.
import { createRequire } from 'module';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { framed, shut } from './ui.mjs';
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
  window.__mic = { open: 0, vol: 0.4, deny: false };
  navigator.mediaDevices.getUserMedia = async () => {
    if (window.__mic.deny) { perm.state = 'denied'; localStorage.setItem('test.mic', 'denied'); throw new DOMException('no', 'NotAllowedError'); }
    perm.state = 'granted'; localStorage.setItem('test.mic', 'granted');
    const ac = new AudioContext({ sampleRate: 48000 });
    await ac.resume();
    const dest = ac.createMediaStreamDestination(), o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = 440; g.gain.value = window.__mic.vol; o.connect(g).connect(dest); o.start();
    window.__mic.gain = g; window.__mic.open++;
    const t = dest.stream.getAudioTracks()[0], stop = t.stop.bind(t);
    window.__mic.track = t;
    t.stop = () => { if (t.readyState === 'live') window.__mic.open--; stop(); ac.close(); };
    return dest.stream;
  };
  window.__press = (midi) => { input.onmidimessage({ data: [0x90, midi, 80], timeStamp: performance.now() }); setTimeout(() => input.onmidimessage({ data: [0x80, midi, 0], timeStamp: performance.now() }), 80); };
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
const song = async () => { await page.evaluate(() => window.__piano.openSong('shchedryk', 0, 'R')); await page.waitForSelector('.recb', { state: 'attached' }); };
// on a phone the microphone stands in Options (Record this try); while it records it is in the header (0.103.0)
const mic = async () => { if (await page.locator('.recb').isVisible()) await page.click('.recb'); else { await page.click('#recRow'); await page.waitForTimeout(200); await shut(page); } };

await open();
await page.goto(URL_ + '#/songs');
await page.waitForSelector('.recb');
await shot('1-songs');
await song();
await mic();
await page.waitForSelector('#recSheet');
ok(await page.evaluate(() => window.__mic.open) === 0, 'Off by default: the first tap opens the sheet, the microphone stays closed');
await page.click('[data-x="mode"][data-v="man"]');
await page.click('[data-x="allow"]');
await page.waitForSelector('#recMeter');
await page.waitForFunction(() => !/inset\(0(px)? 100%/.test(document.querySelector('#recMeter i').style.clipPath || 'inset(0 100%'));
await page.click('[data-x="test"]');
await page.waitForFunction(() => /Good: loudest point −8 dB/.test(document.getElementById('recNote').textContent), null, { timeout: 9000 });
ok(true, 'the test says the level');
await shot('2-sheet');
await page.click('#sheet [aria-label="Close"]');
await page.waitForFunction(() => window.__mic.open === 0);
ok(true, 'closing the sheet lets the microphone go');

await page.click('.recb');
await page.waitForSelector('.recb.on');
await page.waitForTimeout(700);
for (const m of [70, 69, 70]) { await page.evaluate((m) => window.__press(m), m); await page.waitForTimeout(200); }
ok(await page.evaluate(() => window.__wake) === 1, 'the screen is kept on');
ok(await page.evaluate(() => window.__piano.state().sp.keys.length > 0 || window.__piano.state().log.length > 2), 'the song still gets the keys');
await page.waitForTimeout(1500);
await shot('3-recording');
await page.evaluate(() => window.__piano.go('practice'));
await page.waitForFunction(() => window.__piano.state().screen === 'practice' && document.querySelector('.recb.on'));
await page.evaluate(() => window.__piano.go('home'));
await page.waitForFunction(() => window.__piano.state().screen === 'home' && document.querySelector('.recb.on'));
ok(true, 'the recording runs on through other screens, its button is on each');
await page.click('.recb.on');
await waitSay(/Saved/);
await shot('4-saved');
let l = await recs();
ok(l.length === 1 && l[0].state === 'ok' && l[0].ms > 2500 && l[0].ms < 9000 && l[0].bytes > 20000, 'saved: ' + JSON.stringify({ ms: l[0].ms, bytes: l[0].bytes, n: l[0].n }));
ok(/^Shchedryk/.test(l[0].name) && l[0].ev.filter((e) => e[2] > 0).length === 3, 'it has its name and the keys: ' + l[0].name);
ok(await page.evaluate(() => window.__mic.open === 0 && window.__wake === 0), 'microphone and screen are let go');
const dur = await page.evaluate(async (id) => { const { openAudio } = await import('/js/rec/audiostore.js'); const b = await (await openAudio()).blob(id); return (await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await b.arrayBuffer())).duration * 1000; }, l[0].id);
ok(Math.abs(dur - l[0].ms) < 250, `the file decodes, its length is the clock's: ${Math.round(dur)} / ${l[0].ms}`);

await page.click('#recSay [data-x="open"]');
await page.waitForFunction(() => window.__piano.state().screen === 'recs' && /0:0[1-9] \/ /.test((document.querySelector('.recrow .len') || {}).textContent || ''));
ok(true, 'Play opens Recordings and it sounds');
await shot('5-recordings');
await page.waitForFunction(() => !document.querySelector('.recpl.on'), null, { timeout: 15000 });
ok(true, 'it ends by itself');
await page.click('.recrow .recdots');
await page.click('#sheet [data-x="del"]');
ok(await page.locator('.recrow').count() === 0 && (await recs()).length === 1, 'deleted from the list, still there for Bring back');
await page.click('[data-x="back"]');
ok(await page.locator('.recrow').count() === 1, 'Bring back');

// the phone cuts in
await song();
await mic(); await page.waitForSelector('.recb.on'); await page.waitForTimeout(2300);
await page.evaluate(() => window.__mic.track.onended());
await waitSay(/The phone took the microphone at 0:02/);
await shot('6-call');
await page.click('#recSay [data-x="again"]');
await page.waitForSelector('.recb.on'); await page.waitForTimeout(2300);
await page.evaluate(() => window.__hide(true)); await page.waitForTimeout(400);
await page.evaluate(() => window.__hide(false)); await page.waitForTimeout(500);
ok(await page.locator('.recb.on').count() === 1, 'a short look at another app does not end it');
await page.evaluate(() => { window.__mic.gain.gain.value = 0; });
await waitSay(/The phone cut the sound at 0:03/);
ok(true, 'silence from the phone ends it and says so');

// the update reload waits for the file
await page.click('.recb'); await page.waitForSelector('.recb.on'); await page.waitForTimeout(1500);
await page.evaluate(() => { const b = document.createElement('button'); b.dataset.act = 'mictest'; b.id = 'leave'; document.body.appendChild(b); b.click(); });
await page.waitForURL(/mic\.html/);
await page.goto(URL_ + '#/recs');
await page.waitForFunction(() => document.querySelectorAll('.recrow').length === 4);
ok(!(await said()) && (await recs()).every((r) => r.state === 'ok'), 'leaving for the microphone test closes the recording first');

// the crash: the browser is killed while it records
await song();
await mic(); await page.waitForSelector('.recb.on'); await page.evaluate(() => window.__press(60)); await page.waitForTimeout(5200);
spawnSync('pkill', ['-9', '-f', '--', '--user-data-dir=' + dir]);
await ctx.close().catch(() => {});
await open({ width: 412, height: 915 });
await page.goto(URL_ + '#/songs');
await waitSay(/Found a recording that was cut off/);
l = (await recs()).sort((a, b) => b.t - a.t);
ok(l.length === 5 && l[0].why === 'cut' && l[0].ms >= 3900 && l[0].ms < 5500 && l[0].ev.length === 2, 'killed after 5.2 s, came back: ' + l[0].ms + ' ms, keys ' + l[0].ev.length);
await shot('7-after-crash');
await page.click('#recSay [data-x="ok"]');
await page.click('[data-go="recs"]');
await page.waitForSelector('.recrow');
await page.click('.recpl');
await page.waitForFunction(() => /0:01 \/ /.test(document.querySelector('.recrow .len').textContent));
ok(true, 'the recovered recording plays');
await shot('8-recordings-phone');
await song();
await mic(); await page.waitForSelector('.recb.on'); await page.waitForTimeout(1300); await shot('9-phone-recording');
await page.click('.recb.on'); await waitSay(/Saved/);

// the backup never carries the sound
const id = (await recs())[0].id;
ok(await page.evaluate((id) => { const t = window.__piano.E.toBackup(window.__piano.data(), window.__piano.state().backupExtra()); return t.length > 500 && !t.includes(id); }, id), 'nothing of it in the backup');

// blocked
await page.evaluate(() => { localStorage.setItem('test.mic', 'denied'); });
await page.reload();
await page.waitForSelector('.recb.bad');
await page.click('.recb');
await page.waitForFunction(() => /Microphone is blocked/.test(document.getElementById('recSheet').textContent));
ok(true, 'a blocked microphone opens the sheet with the way out');
await shot('10-blocked');
await page.click('#sheet [aria-label="Close"]');
await page.evaluate(() => window.__piano.go('settings'));
await page.waitForSelector('#recSet');
await page.click('[data-x="diag"]');
ok(/48000 Hz, \d channels?/.test(await page.textContent('#recSet')), 'Settings show what the phone gave');
await page.evaluate(() => document.getElementById('recSet').scrollIntoView());
await shot('11-settings');
ok(!errors.length, 'no page errors ' + errors.join('; '));
await ctx.close();
srv.close();
fs.rmSync(dir, { recursive: true, force: true });
process.exit(fails ? 1 : 0);
