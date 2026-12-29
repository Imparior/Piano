// Microphone test screen end to end: fake piano, and a fake microphone that "hears" every fake key 40 ms late.
// Run: node e2e/micprobe.mjs (starts its own server; playwright needed). SHOTS=dir saves screenshots.
import { createRequire } from 'module';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = new URL('..', import.meta.url).pathname;
const TYPES = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.wav': 'audio/wav' };
const srv = http.createServer((q, r) => {
  let f = decodeURIComponent(q.url.split(/[?#]/)[0]);
  if (f.endsWith('/')) f += 'index.html';
  fs.readFile(path.join(ROOT, path.normalize(f)), (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(e ? '' : d); });
}).listen(0);
const URL_ = `http://localhost:${srv.address().port}/`;
const shots = process.env.SHOTS || '';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

const fakes = () => {
  if (!localStorage.getItem('piano.settings')) localStorage.setItem('piano.settings', JSON.stringify({ midiIn: 'i1' })); // two inputs of one name: the first is silent, the app's choice is the second
  const input = { id: 'i1', name: 'Fake FP-10', state: 'connected', type: 'input', onmidimessage: null };
  const access = { inputs: new Map([['i0', { id: 'i0', name: 'Fake FP-10', state: 'connected', type: 'input', onmidimessage: null }], ['i1', input]]), outputs: new Map(), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  const query = navigator.permissions.query.bind(navigator.permissions);
  navigator.permissions.query = async (d) => (d.name === 'midi' ? { state: 'granted' } : query(d));
  let ac, dest;
  navigator.mediaDevices.getUserMedia = async () => {
    ac = new AudioContext({ sampleRate: 48000 });
    await ac.resume();
    dest = ac.createMediaStreamDestination();
    const hum = ac.createOscillator(), g = ac.createGain();
    g.gain.value = 0.001; hum.connect(g).connect(dest); hum.start();
    return dest.stream;
  };
  window.__press = (midi) => {
    input.onmidimessage({ data: [0x90, midi, 80], timeStamp: performance.now() });
    if (ac && ac.state === 'running') {
      const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + 0.04;
      o.frequency.value = 440 * 2 ** ((midi - 69) / 12);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.5, t + 0.004); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      o.connect(g).connect(dest); o.start(t); o.stop(t + 0.32);
    }
    setTimeout(() => input.onmidimessage({ data: [0x80, midi, 0], timeStamp: performance.now() }), 100);
  };
  window.__hide = (hidden) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden }); document.dispatchEvent(new Event('visibilitychange')); };
  window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Piano', { create: true });
};

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true });
await ctx.addInitScript(fakes);
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const shot = async (n) => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png'), fullPage: true }); };

await page.goto(URL_ + '#/settings');
await page.click('[data-act="mictest"]');
await page.waitForSelector('#start');
ok(page.url().endsWith('mic.html'), 'Settings row opens the test');
await page.waitForFunction(() => document.getElementById('midiState').textContent.includes('Fake FP-10'));
for (let i = 0; i < 5; i++) await page.evaluate((i) => window.__press(60 + i), i);
await shot('1-start');
await page.click('#start');
await page.waitForSelector('#stop');
await page.waitForTimeout(1200);
await page.evaluate(() => window.__press(60));
await page.waitForTimeout(400);
ok((await page.textContent('#count')) === '1 notes', 'notes are counted on screen');
ok((await page.textContent('#prompt')).includes('Stay quiet'), 'first step asks for quiet');
for (let i = 0; i < 23; i++) { await page.evaluate((i) => window.__press(55 + (i * 5) % 19), i); await page.waitForTimeout([310, 520, 410, 690][i % 4]); }
await shot('2-recording');
await page.evaluate(() => window.__hide(true));
await page.waitForTimeout(800);
await page.evaluate(() => window.__hide(false));
await page.click('#stop');
await page.waitForSelector('#report', { timeout: 30000 });
const report = await page.textContent('#report');
console.log(report);
ok(/track: \d+ Hz/.test(report), 'track settings are listed');
ok(/real \d+ kbps; file [\d.]+ s/.test(report), 'the recording decodes');
ok(/lossless \(webm\/pcm\): works/.test(report), 'lossless sample works');
const m = report.match(/sync: sound (-?\d+) ms after.*matched (\d+)\/(\d+)/);
ok(m && Math.abs(+m[1] - 40) <= 45 && +m[2] >= +m[3] * 0.9, 'sync finds the 40 ms delay of the fake microphone: ' + (m && m[1]));
ok(/before recording: 5 notes/.test(report) && /while recording: 24 notes/.test(report), 'notes before and during are counted');
ok(/piano: Fake FP-10 \(one of 2 inputs/.test(report), 'a second piano input is named');
ok(/screen locked or app left: yes/.test(report) && /screen off or app left/.test(report), 'the screen lock is noted');
ok(await page.locator('audio').count() === 1, 'the recording can be played');
await page.click('#pick');
await page.waitForFunction(() => document.getElementById('report').textContent.includes('folder: picked'));
await shot('3-result');
await page.reload();
await page.waitForFunction(() => document.getElementById('folderState').textContent.includes('Close the app completely'));
ok(!(await page.textContent('#report')).includes('after reopen'), 'a reload inside the open app is not counted as a restart');
ok(await page.locator('audio').count() === 0, 'the audio is gone after leaving the page');
const again = framed(await ctx.newPage()); // a new tab has a new session, as a restarted app does
again.on('pageerror', (e) => errors.push(e.message));
await again.goto(URL_ + 'mic.html');
await again.waitForFunction(() => document.getElementById('report') && document.getElementById('report').textContent.includes('still allowed'));
ok(true, 'after a restart the result stays and the folder is checked again');
await again.setViewportSize({ width: 960, height: 860 });
if (shots) await again.screenshot({ path: path.join(shots, '4-result-wide.png') });
await again.click('text=Back to Piano');
await again.waitForSelector('[data-act="mictest"]');
ok(true, 'Back returns to Settings');
ok(!errors.length, 'no page errors ' + errors.join('; '));
await browser.close();
srv.close();
process.exit(fails ? 1 : 0);
