// The Recordings library and what leaves the app (audio stage 5): one take a week, the sheets of a recording, the export ZIP
// with its sound cut to what is heard, sharing, and the copy into a phone folder (here a folder of the browser's own storage).
// Run: node e2e/reclib.mjs (own server). SHOTS=dir.
import { createRequire } from 'module';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
const { chromium } = createRequire(import.meta.url)('playwright');
import { ghMock } from '../test/fixtures/ghmock.js';
const ROOT = new URL('..', import.meta.url).pathname;
const TYPES = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.wav': 'audio/wav' };
const srv = http.createServer((q, r) => {
  let f = decodeURIComponent(q.url.split(/[?#]/)[0]);
  if (f.endsWith('/')) f += 'index.html';
  fs.readFile(path.join(ROOT, path.normalize(f)), (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(e ? '' : d); });
}).listen(0);
const URL_ = `http://localhost:${srv.address().port}/`;
const shots = process.env.SHOTS || '', dir = fs.mkdtempSync(path.join(os.tmpdir(), 'piano-reclib-'));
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
// Piano-Data in memory, for the texts of the recordings
const KEY = 'github_pat_' + 'T3stKeyOnly'.padEnd(60, 'x'), repo = ghMock({ token: KEY });
let ctx, page;
async function open(size = { width: 960, height: 830 }) {
  ctx = await chromium.launchPersistentContext(dir, { viewport: size, hasTouch: true, args: ['--autoplay-policy=no-user-gesture-required'], serviceWorkers: 'block' });
  await ctx.addInitScript(fakes);
  await ctx.route('https://api.github.com/**', async (route) => {
    const q = route.request(), res = await repo.fetch(q.url(), { method: q.method(), headers: { Authorization: q.headers().authorization }, body: q.postData() || undefined });
    await route.fulfill({ status: res.status, body: await res.text(), headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } });
  });
  page = ctx.pages()[0];
  page.on('pageerror', (e) => errors.push(e.message));
}
const shot = async (n) => { if (!shots) return; await page.waitForTimeout(500); await page.screenshot({ path: path.join(shots, n + '.png') }); };
const said = () => page.evaluate(() => { const e = document.getElementById('recSay'); return e && !e.hidden ? e.textContent : ''; });
const waitSay = (re) => page.waitForFunction((s) => { const e = document.getElementById('recSay'); return e && !e.hidden && new RegExp(s).test(e.textContent); }, re.source, { timeout: 20000 });
const recs = () => page.evaluate(() => new Promise((res) => { const q = indexedDB.open('piano.audio'); q.onsuccess = () => { const db = q.result, r = db.transaction('recs').objectStore('recs').getAll(); r.onsuccess = () => { db.close(); res(r.result); }; }; }));
const sheetText = () => page.evaluate(() => document.getElementById('sheet').textContent);
const zipFiles = (file) => JSON.parse(spawnSync('python3', ['-I', '-c', 'import zipfile,json,sys,base64\nz=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None\nprint(json.dumps({n: base64.b64encode(z.read(n)).decode() for n in z.namelist()}))', file], { encoding: 'utf8', maxBuffer: 1 << 28 }).stdout);
const download = async (sel) => { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click(sel)]); const f = path.join(dir, 'dl-' + Date.now()); await d.saveAs(f); return { name: d.suggestedFilename(), file: f }; };
// decoded in the browser: how long, and where it sits in the recorder's own file (by the loudness envelope)
const decode = (b64) => page.evaluate(async (b64) => { const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); const a = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(bytes.buffer); return { ms: a.duration * 1000, peak: Math.max(...a.getChannelData(0).slice(0, 48000).map(Math.abs)) }; }, b64);

const OLD = Date.now() - 3 * 86400000;
await open({ width: 882, height: 790 });
await page.goto(URL_ + '#/songs');
await page.waitForFunction(() => window.__piano);
// a full try from before there was a microphone, in the archive
await page.evaluate((t) => new Promise((res) => { const q = indexedDB.open('piano.archive'); q.onsuccess = () => { const db = q.result, x = db.transaction('attempts', 'readwrite'); const keys = [...Array(40)].map((_, i) => [i * 500, 60 + (i % 5), 70, 300, i, i === 7 ? 0 : 1]); x.objectStore('attempts').put({ id: 'old1', t, song: 'shchedryk', range: '0-24', hands: 'B', mode: 'notes', bpm: 84, tempo: 100, errs: 1, ms: 20000, keys, ped: [] }); x.oncomplete = () => { db.close(); res(); }; }; }), OLD);
await page.reload();
await page.waitForFunction(() => window.__piano);
// one recording by hand on the song screen
await page.evaluate(() => window.__piano.openSong('shchedryk', 0, 'B', { from: 0, to: 4, mode: 'notes', metro: false }));
await page.waitForSelector('.recb');
await page.evaluate(() => localStorage.setItem('test.mic', 'granted'));
await page.click('.recb');
await page.click('#sheet [data-x="mode"][data-v="man"]').catch(() => {});
if (await page.locator('#sheet [data-x="allow"]').count()) await page.click('#sheet [data-x="allow"]');
if (await page.locator('#sheet [aria-label="Close"]').count()) await page.click('#sheet [aria-label="Close"]');
await page.click('.recb');
await page.waitForSelector('.recb.on');
for (const m of [76, 75, 76, 72]) { await page.waitForTimeout(600); await page.evaluate((m) => window.__press(m), m); }
await page.waitForTimeout(800);
await page.click('.recb.on');
await waitSay(/Saved/);
ok(await page.locator('#recSay [data-x="share"]').count() === 1, 'Share on the Saved line');
await shot('0-saved');
let l = await recs();
const r = l[0];
await page.evaluate(() => window.__piano.go('recs'));
await page.waitForFunction(() => document.querySelectorAll('.recrow').length === 2, null, { timeout: 10000 });
ok(await page.locator('.recrow .rectag').count() === 1, 'the try from before the microphone shows as Keys only');
ok((await page.locator('.reccard').count()) >= 2 && /Week \d/.test(await page.textContent('.recweeks')), 'one take a week on top');
await shot('1-library');
await page.click('[data-x="filt"][data-v="ses"]');
ok(await page.locator('.recrow').count() === 1, 'By hand: only the recording');
await page.click('[data-x="filt"][data-v="star"]');
ok(await page.locator('.recrow').count() === 0, 'Starred: none yet');
await page.click('[data-x="filt"][data-v="all"]');

// rename
await page.click(`.recrow[data-rec="${r.id}"] .recdots`);
await shot('2-more');
await page.click('#sheet [data-x="ren"]');
await page.fill('#recName', 'First evening');
await page.click('#sheet [data-x="rensave"]');
ok(/First evening/.test(await page.textContent('.recrow')) && (await recs())[0].name === 'First evening', 'renamed');

// export: WAV in the ZIP
await page.click(`.recrow[data-rec="${r.id}"] .recdots`);
await page.click('#sheet [data-x="exp"]');
ok(/performance\.wav/.test(await sheetText()) && /performance\.mid/.test(await sheetText()), 'the sheet lists the files');
await shot('3-export');
let d = await download('#sheet [data-x="zip"]');
ok(/^First_evening_\d{4}-\d\d-\d\d_\d\d-\d\d.*\.zip$/.test(d.name), 'descriptive name: ' + d.name);
let z = zipFiles(d.file);
ok(['performance.wav', 'performance.mid', 'performance.json', 'score.json', 'summary.txt'].every((n) => n in z), 'the five files: ' + Object.keys(z));
let a = await decode(z['performance.wav']);
ok(Math.abs(a.ms - r.ms) < 150 && a.peak > 0.05, `the WAV has the sound, ${Math.round(a.ms)} ms of ${r.ms}`);
let j = JSON.parse(Buffer.from(z['performance.json'], 'base64'));
ok(j.keys.length === 4 && j.audio.file === 'performance.wav' && j.keys[0].t_on > 0.4, 'keys with their times: ' + j.keys.length + ' from ' + j.keys[0].t_on);
ok(Buffer.from(z['performance.mid'], 'base64').subarray(0, 4).toString() === 'MThd', 'a MIDI file');

// the original sound: Ogg Opus, not encoded again
await page.click(`.recrow[data-rec="${r.id}"] .recdots`);
await page.click('#sheet [data-x="exp"]');
await page.click('#sheet [data-x="exkind"][data-v="orig"]');
d = await download('#sheet [data-x="zip"]');
z = zipFiles(d.file);
ok('performance.ogg' in z, 'original: ' + Object.keys(z)[0]);
a = await decode(z['performance.ogg']);
ok(Math.abs(a.ms - r.ms) < 150 && a.peak > 0.05, `the Ogg decodes to the same length, ${Math.round(a.ms)} ms of ${r.ms}`);
// the old try exports without sound
await page.click('.recrow[data-rec="try:old1"] .recdots');
await page.click('#sheet [data-x="exp"]');
d = await download('#sheet [data-x="zip"]');
z = zipFiles(d.file);
j = JSON.parse(Buffer.from(z['performance.json'], 'base64'));
ok(!Object.keys(z).some((n) => /\.(wav|ogg)$/.test(n)) && j.keys.length === 40 && j.tries[0].mistakes.length === 1 && j.tries[0].bar_starts.length > 3, `keys only: ${d.name}, ${j.keys.length} keys, ${j.tries[0].bar_starts.length} bar starts`);
ok(/There is no sound/.test(Buffer.from(z['summary.txt'], 'base64').toString()), 'its summary says so');
// it plays on the piano
await page.click('.recrow[data-rec="try:old1"] .recpl');
ok(await page.locator('.recrow[data-rec="try:old1"] .recpl.on').count() === 1, 'the old try plays');
await page.click('.recrow[data-rec="try:old1"] .recpl');
ok(await page.locator('.recpl.on').count() === 0, 'and stops');
// a recording runs: the piano must not play an old try into the microphone
await page.click('.recb');
if (await page.locator('#sheet [data-x="mode"][data-v="man"]').count()) { await page.click('#sheet [data-x="mode"][data-v="man"]'); await page.click('#sheet [aria-label="Close"]'); await page.click('.recb'); }
await page.waitForSelector('.recb.on');
await page.click('.recrow[data-rec="try:old1"] .recpl');
await page.waitForFunction(() => /Recording is on/.test((document.getElementById('recSay') || {}).textContent || ''), null, { timeout: 5000 });
ok(await page.locator('.recpl.on').count() === 0, 'an old try does not play into a recording');
await page.click('.recb.on');
await page.waitForSelector('#recSay [data-x="undo"]');
await page.click('#recSay [data-x="undo"]');

// download and share of the sound alone
await page.click(`.recrow[data-rec="${r.id}"] .recdots`);
d = await download('#sheet [data-x="down"]');
ok(/\.ogg$/.test(d.name), 'download: ' + d.name);
await page.evaluate(() => { window.__shared = []; navigator.canShare = () => true; navigator.share = async ({ files }) => { window.__shared.push({ name: files[0].name, type: files[0].type, size: files[0].size }); }; });
await page.click(`.recrow[data-rec="${r.id}"] .recdots`);
await page.click('#sheet [data-x="share"]');
await page.waitForFunction(() => window.__shared.length === 1);
const sh = await page.evaluate(() => window.__shared[0]);
ok(sh.type === 'audio/ogg' && sh.size > 10000, 'share: ' + JSON.stringify(sh));
// one tap on the row itself; a row with no sound has no such button
await page.click(`.recrow[data-rec="${r.id}"] .recshare`);
await page.waitForFunction(() => window.__shared.length === 2);
ok(await page.locator('.recrow[data-rec="try:old1"] .recshare').count() === 0, 'Keys only: nothing to share');

// the phone folder
await page.evaluate(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Piano', { create: true }); });
const inFolder = () => page.evaluate(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('Piano', { create: true }), out = []; for await (const [n, h] of d.entries()) out.push({ n, size: (await h.getFile()).size }); return out; });
await page.evaluate(() => window.__piano.go('settings'));
await page.waitForSelector('#recSet2');
await page.click('#recSet2 [data-x="fold"][data-v="pick"]');
await page.waitForTimeout(500);
await page.evaluate(() => document.getElementById('recSet2').scrollIntoView({ block: 'center' }));
await shot('4-settings');
for (let i = 0; i < 40 && !(await inFolder()).some((x) => x.size > 10000); i++) await page.waitForTimeout(1000);
let f = await inFolder();
await page.waitForTimeout(1000);
ok(f.length === 1 && /^First_evening_.*\.ogg$/.test(f[0].n), 'the recording is copied: ' + JSON.stringify(f));
ok((await recs())[0].copied, 'and marked as copied');
await page.reload();
await page.waitForFunction(() => window.__piano);
await page.waitForTimeout(11000);
ok((await inFolder()).length === 1, 'not copied a second time after a restart');
ok(/Piano/.test(await page.textContent('#recSet2')), 'the folder is remembered');

// the backup on: a text of the recording goes to Piano-Data by itself, the sound never does
await page.evaluate(() => window.__piano.go('settings'));
await page.waitForSelector('#bkToken');
await page.fill('#bkToken', KEY);
await page.click('[data-act="bk-connect"]');
await page.waitForFunction(() => window.__piano.bk.B.phase === 'ok' && !window.__piano.bk.B.busy, null, { timeout: 20000 });
const recFiles = () => [...repo.files()].filter(([p]) => p.startsWith('recordings/'));
let rf = recFiles();
const doc = () => (rf.find(([p]) => /^recordings\/[\w-]+\/\d{4}-/.test(p)) || [])[1] || '';
ok(rf.length === 2 && /^# First evening: /.test(doc()) && /## Try 1: |## Keys as played/.test(doc()) && /E5 v80|D♯5 v80/.test(doc()), 'the text is in the repository: ' + rf.map((x) => x[0]).join(', '));
ok(/\[\d{4}-\d\d-\d\d \d\d:\d\d · First evening · /.test((rf.find(([p]) => /^recordings\/[\w-]+\.md$/.test(p)) || [])[1] || ''), 'and in the list');
ok(![...repo.files().keys()].some((p) => /\.(ogg|wav|webm|mid)$/.test(p)), 'no sound and no binary file');
ok(await page.evaluate(() => window.__piano.bk.B.pend.rec) === 0, 'nothing waits');
if (shots) { await page.evaluate(() => document.getElementById('recSet2').scrollIntoView({ block: 'center' })); await shot('4b-settings-backup'); }
if (shots) fs.writeFileSync(path.join(shots, 'example-recording.md'), doc());

// the phone screen
await page.setViewportSize({ width: 412, height: 915 });
await page.evaluate(() => window.__piano.go('recs'));
await page.waitForFunction(() => document.querySelectorAll('.recrow').length === 2);
await shot('5-library-phone');
ok(await page.evaluate(() => document.getElementById('recsBox').scrollWidth <= document.getElementById('recsBox').clientWidth + 1), 'nothing wider than the phone');
// delete from the sheet, and bring back
await page.click(`.recrow[data-rec="${r.id}"] .recdots`);
await page.click('#sheet [data-x="del"]');
ok(await page.locator(`.recrow[data-rec="${r.id}"]`).count() === 0, 'deleted');
await page.click('#recSay [data-x="back"]');
ok(await page.locator(`.recrow[data-rec="${r.id}"]`).count() === 1, 'brought back');
ok(!errors.length, 'no page errors ' + errors.join('; '));
await ctx.close();
srv.close();
fs.rmSync(dir, { recursive: true, force: true });
process.exit(fails ? 1 : 0);
