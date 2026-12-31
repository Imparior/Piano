// The player of a recording and the comparison of two (audio stage 6): two recordings of the same bars made through the app
// with a fake microphone and piano, then the staff with the mistake and the long stop, the waves, speed, A-B, the jumps,
// "Sound and keys", a try without sound, and the comparison. Run: node e2e/recplayer.mjs (own server). SHOTS=dir.
import { createRequire } from 'module';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = new URL('..', import.meta.url).pathname;
const TYPES = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.wav': 'audio/wav' };
const srv = http.createServer((q, r) => {
  let f = decodeURIComponent(q.url.split(/[?#]/)[0]);
  if (f.endsWith('/')) f += 'index.html';
  fs.readFile(path.join(ROOT, path.normalize(f)), (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(e ? '' : d); });
}).listen(0);
const URL_ = `http://localhost:${srv.address().port}/`;
const shots = process.env.SHOTS || '', dir = fs.mkdtempSync(path.join(os.tmpdir(), 'piano-player-'));
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

const fakes = () => {
  window.__pianoFrame = true;
  const input = { id: 'i1', name: 'Fake FP-10', state: 'connected', type: 'input', onmidimessage: null };
  navigator.requestMIDIAccess = async () => ({ inputs: new Map([['i1', input]]), outputs: new Map(), onstatechange: null });
  const perm = { name: 'microphone', state: 'granted', onchange: null };
  const query = navigator.permissions.query.bind(navigator.permissions);
  navigator.permissions.query = async (d) => (d.name === 'midi' ? { state: 'granted' } : d.name === 'microphone' ? perm : query(d));
  navigator.mediaDevices.getUserMedia = async () => {
    const ac = new AudioContext({ sampleRate: 48000 });
    await ac.resume();
    const dest = ac.createMediaStreamDestination(), o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = 440; g.gain.value = 0.02; o.connect(g).connect(dest); o.start();
    window.__tone = { ac, g };
    const t = dest.stream.getAudioTracks()[0], stop = t.stop.bind(t);
    t.stop = () => { stop(); ac.close(); };
    return dest.stream;
  };
  // a key: heard as a burst of tone at the same moment, so the wave has strokes
  window.__press = (midi, hold = 140) => {
    input.onmidimessage({ data: [0x90, midi, 80], timeStamp: performance.now() });
    const T = window.__tone;
    if (T && T.ac.state === 'running') { const n = T.ac.currentTime; T.g.gain.setValueAtTime(0.6, n); T.g.gain.exponentialRampToValueAtTime(0.02, n + 0.25); }
    setTimeout(() => input.onmidimessage({ data: [0x80, midi, 0], timeStamp: performance.now() }), hold);
  };
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { const l = new EventTarget(); l.release = async () => l.dispatchEvent(new Event('release')); return l; } } });
};
const errors = [];
let ctx, page;
async function open(size) {
  ctx = await chromium.launchPersistentContext(dir, { viewport: size, hasTouch: true, args: ['--autoplay-policy=no-user-gesture-required'], serviceWorkers: 'block' });
  await ctx.addInitScript(fakes);
  page = ctx.pages()[0];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load resource/.test(m.text())) errors.push(m.text()); });
}
const shot = async (n) => { if (!shots) return; await page.waitForTimeout(400); await page.screenshot({ path: path.join(shots, n + '.png') }); };
const recs = () => page.evaluate(() => new Promise((res) => { const q = indexedDB.open('piano.audio'); q.onsuccess = () => { const r = q.result.transaction('recs').objectStore('recs').getAll(); r.onsuccess = () => res(r.result.sort((a, b) => a.t - b.t)); }; }));
const text = (s) => page.evaluate((s) => { const e = document.querySelector(s); return e ? e.textContent : null; }, s);
const secs = async () => { const m = /^(\d+):(\d\d)/.exec(await text('#plTm')); return m ? +m[1] * 60 + +m[2] : -1; };

await open({ width: 882, height: 790 });
await page.goto(URL_ + '#/songs');
await page.waitForFunction(() => window.__piano);
await page.evaluate(() => new Promise((res) => { localStorage.setItem('test.mic', 'granted'); res(); }));

// the onsets of bars 1-8, from the song itself
const BARS = 8;
const steps = await page.evaluate(async (bars) => {
  const E = await import('/js/engine/index.js');
  const { findSong } = await import('/js/app/store.js');
  const s = findSong('shchedryk'), bs = E.bars(s), end = bs[bars].t, by = new Map();
  for (const n of s.notes.filter((n) => n.t < end - 1e-3)) { const k = Math.round(n.t * 48); if (!by.has(k)) by.set(k, []); by.get(k).push(n.m); }
  return [...by.keys()].sort((a, b) => a - b).map((k) => ({ beat: k / 48, keys: by.get(k) }));
}, BARS);
ok(steps.length > 8, `${steps.length} onsets in bars 1-${BARS}`);

// one take by hand: gap(i) = ms before onset i, wrongAt = the onset with one wrong key before it
async function take(gap, wrongAt) {
  await page.evaluate((to) => window.__piano.openSong('shchedryk', 0, 'B', { from: 0, to, mode: 'notes', metro: false }), BARS);
  await page.waitForSelector('.recb');
  await page.click('.recb');
  if (await page.locator('#sheet [data-x="mode"][data-v="man"]').count()) { await page.click('#sheet [data-x="mode"][data-v="man"]'); await page.click('#sheet [aria-label="Close"]'); await page.click('.recb'); }
  await page.waitForSelector('.recb.on');
  await page.waitForTimeout(700);
  for (const [i, s] of steps.entries()) {
    await page.waitForTimeout(gap(i));
    if (i === wrongAt) { await page.evaluate((m) => window.__press(m), s.keys[0] + 1); await page.waitForTimeout(180); }
    await page.evaluate((keys) => keys.forEach((m) => window.__press(m)), s.keys);
  }
  await page.waitForTimeout(900);
  await page.click('.recb.on');
  await page.waitForFunction(() => { const e = document.getElementById('recSay'); return e && /Saved/.test(e.textContent); }, null, { timeout: 20000 });
}
const half = Math.floor(steps.length / 2);
await take((i) => (i === half ? 2600 : 420), 3);
await take(() => 330, -1);
let rows = await recs();
ok(rows.length === 2 && rows.every((r) => (r.tries || []).length === 1), 'two recordings, each with its try: ' + JSON.stringify(rows.map((r) => ({ tries: (r.tries || []).length, ms: r.ms, errs: (r.tries || []).map((x) => x.errs) }))));
const [first, second] = rows;

/* ---------- the player ---------- */
await page.evaluate(() => window.__piano.go('recs'));
await page.click(`.recrow[data-rec="${first.id}"] .recopen`);
await page.waitForFunction(() => window.__piano.state().screen === 'recplay' && document.querySelector('.pstaff svg.staff .rmk [data-mk]'), null, { timeout: 15000 });
await page.waitForTimeout(1500);
ok(/mistake/.test(await text('#plTop')) && /long pause/.test(await text('#plTop')), 'top line: ' + await text('#plTop .fst'));
ok(await page.locator('.pstaff svg.staff').count() >= 1 && await page.locator('.pstaff .rmk text.e').count() === 1, 'the mistake is on the staff');
ok(await page.locator('#plKb rect[data-k]').count() > 30 && await page.locator('#sheet .sheet').count() === 0, 'keyboard drawn');
ok(await page.locator('.recb').count() === 0, 'no microphone button on the player');
const ink = (sel) => page.evaluate((sel) => { const c = document.querySelector(sel), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n; }, sel);
ok(await ink('#plOv') > 500 && await ink('#plDt') > 500, 'both waves are drawn');
await shot('1-player');
const pageFits = () => page.evaluate(() => { const b = document.getElementById('plBox'); return b.scrollHeight <= b.clientHeight + 1 && document.querySelector('.pdock').getBoundingClientRect().bottom <= innerHeight + 1; });
ok(await pageFits(), 'fits the screen without scrolling (882x790)');

await page.click('[data-x="pl-mk"][data-v="1"]');
ok(/Bar \d+.*played/.test(await text('#plSay')), 'jump to the mistake: ' + await text('#plSay'));
await shot('2-mistake');
await page.click('[data-x="pl-mk"][data-v="1"]');
ok(/stopped for/.test(await text('#plSay')), 'jump to the long stop: ' + await text('#plSay'));
await shot('3-pause');
await page.click('[data-x="pl-mk"][data-v="-1"]');
ok(/played/.test(await text('#plSay')), 'back to the mistake');

await page.click('#plPp');
await page.waitForTimeout(1600);
const a = await secs();
await page.waitForTimeout(1600);
const b = await secs();
ok(b > a && (await page.getAttribute('#plPp', 'aria-label')) === 'Pause', `it sounds and the time runs: ${a} -> ${b} s`);
await page.waitForFunction(() => [...document.querySelectorAll('#plKb rect[data-k]')].some((r) => r.style.fill), null, { timeout: 8000 });
ok(true, 'keys light up while it plays');
await page.click('[data-x="pl-rate"][data-v="0.5"]');
const c = await secs();
await page.waitForTimeout(2200);
const d = await secs();
ok(d - c >= 0 && d - c <= 2, `half speed: ${d - c} s of music in 2.2 s`);
await page.click('[data-x="pl-rate"][data-v="1"]');
await page.click('#plPp');
ok((await page.getAttribute('#plPp', 'aria-label')) === 'Play', 'pause');

// a tap on a bar of the staff jumps there
const before = await text('#plSay');
await page.locator('.pstaff svg.staff:not(.nxt) .barhit[data-bar="0"]').first().click({ position: { x: 4, y: 4 }, force: true }).catch(() => {});
ok(await secs() <= 1, 'a tap on bar 1 goes to its start: ' + before + ' -> ' + await text('#plSay'));
// a tap on the whole wave
const box = await page.locator('#plOv').boundingBox();
await page.mouse.click(box.x + box.width * 0.75, box.y + box.height / 2);
const end = await secs(), total = Math.round((first.ms - (first.from || 0)) / 1000);
ok(Math.abs(end - total * 0.75) <= 2, `a tap on the wave seeks: ${end} of ${total} s`);

// A-B: the loop holds, its end snaps to a bar line when dragged
await page.mouse.click(box.x + 3, box.y + box.height / 2);
await page.click('#plAb');
ok((await page.getAttribute('#plAb', 'aria-pressed')) === 'true', 'A-B on');
await shot('4-loop');
const dt = await page.locator('#plDt').boundingBox();
await page.click('#plPp');
let top = 0, back = false;
for (let i = 0; i < 90 && !back; i++) { await page.waitForTimeout(250); const s = await secs(); if (s < top - 1) back = true; top = Math.max(top, s); }
ok(back && top < total - 1, `the loop goes back to A (reached ${top} of ${total} s)`);
await page.click('#plPp');
await page.click('#plAb');

// Sound and keys by hand: kept on the row and used by the export
await page.click('#plTop [data-x="more"]');
await page.click('#sheet [data-x="sync"]');
await page.waitForSelector('#plOff');
await page.fill('#plOff', '60');
ok(/^60 ms by hand/.test(await text('#plOffv')) && (await recs())[0].nudge === 60, 'the slider moves the keys and it is stored');
await shot('5-sync');
await page.click('#sheet [data-x="pl-off0"]');
ok((await recs())[0].nudge === 0, 'back to 0');
await page.click('#sheet [aria-label="Close"]');

/* ---------- compare ---------- */
await page.click('#plTop [data-x="cmpw"]');
await page.waitForSelector('#sheet [data-x="cm-pick"]', { timeout: 10000 });
ok(await page.locator('#sheet [data-x="cm-pick"]').count() === 1, 'one other recording has these bars: ' + await text('#sheet [data-x="cm-pick"]'));
await shot('6-pick');
await page.click('#sheet [data-x="cm-pick"]');
await page.waitForFunction(() => window.__piano.state().screen === 'reccmp' && document.querySelector('#cm2'), null, { timeout: 15000 });
await page.waitForTimeout(1800);
ok(/bars 1–8/.test(await text('#cmTop')), 'the common bars: ' + await text('#cmTop .fst'));
const tiles = await page.$$eval('.ct > div', (l) => l.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
ok(tiles.length === 4 && /Mistakes\s*1 → 0/.test(tiles[1]) && /1 → 0/.test(tiles[2]), 'the numbers: ' + tiles.join(' | '));
ok(await ink('#cm0') > 500 && await ink('#cm1') > 500 && await ink('#cm2') > 300, 'both takes and the tempo are drawn');
ok(await page.evaluate(() => { const b = document.getElementById('cmBox'); return b.scrollHeight <= b.clientHeight + 1; }), 'compare fits (882x790)');
await shot('7-compare');
await page.click('#cmPp');
await page.waitForTimeout(2500);
const t1 = await text('#cmTm');
await page.click('[data-x="cm-hear"][data-v="0"]');
await page.waitForTimeout(900);
const t2 = await text('#cmTm'), bar = (s) => +/Bar (\d+)/.exec(s)[1];
ok(bar(t1) > 1 && bar(t2) >= bar(t1) && bar(t2) <= bar(t1) + 1 && (await page.getAttribute('#cmPp', 'aria-label')) === 'Pause', `the other take goes on from the same bar: ${t1} -> ${t2}`);
await page.click('#cmPp');
const cv = await page.locator('#cm1').boundingBox();
await page.mouse.click(cv.x + cv.width * 0.7, cv.y + cv.height / 2);
ok(bar(await text('#cmTm')) === 6, 'a tap on a bar moves there: ' + await text('#cmTm'));
await page.click('.cw[data-w="1"] [data-x="cm-chg"]');
await page.waitForSelector('#sheet [data-x="cm-pick"]');
await page.click('#sheet [data-x="cm-pick"]');
await page.waitForFunction(() => !document.querySelector('#sheet .sheet') && document.querySelector('#cm2'), null, { timeout: 10000 });
ok(/bars 1–8/.test(await text('#cmTop')), 'Change picks a take again');
await page.click('.cw[data-w="0"] [data-x="popen"]');
await page.waitForFunction((n) => window.__piano.state().screen === 'recplay' && document.querySelector('#plTop h1') && document.querySelector('.pstaff svg.staff') && n, true);
ok(true, 'Open shows the take in the player');

// Delete from the player goes back to the list; Bring back keeps it
await page.click('#plTop [data-x="more"]');
await page.click('#sheet [data-x="del"]');
await page.waitForFunction(() => window.__piano.state().screen === 'recs', null, { timeout: 5000 }).catch(() => {});
ok((await page.evaluate(() => window.__piano.state().screen)) === 'recs', 'Delete leaves the player');
await page.click('#recSay [data-x="back"]');
await page.waitForFunction(() => document.querySelectorAll('.recrow').length >= 2);
// the browser is closed next: the stored row must say it is back first
for (let i = 0; i < 50 && (await recs()).some((r) => r.del); i++) await page.waitForTimeout(100);
ok((await recs()).length === 2 && !(await recs()).some((r) => r.del), 'Bring back keeps both');

/* ---------- other screens ---------- */
await ctx.close();
for (const [w, h, n] of [[412, 915, 'phone'], [968, 780, 'fold-wide']]) {
  await open({ width: w, height: h });
  await page.goto(URL_ + '#/recs');
  await page.waitForFunction(() => window.__piano && document.querySelectorAll('.recrow').length >= 2, null, { timeout: 15000 });
  await page.click(`.recrow[data-rec="${first.id}"] .recopen`);
  await page.waitForSelector('.pstaff svg.staff .rmk [data-mk]', { timeout: 15000 });
  await page.waitForTimeout(1500);
  ok(await pageFits() && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `player fits ${n} ${w}x${h}`);
  await shot(`8-player-${n}`);
  await page.click('#plTop [data-x="more"]');
  await page.click('#sheet [data-x="cmpw"]');
  await page.click('#sheet [data-x="cm-pick"]');
  await page.waitForSelector('#cm2', { timeout: 15000 });
  await page.waitForTimeout(1500);
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `compare fits the width ${n}`);
  await shot(`9-compare-${n}`);
  await ctx.close();
}

/* ---------- a try without sound ---------- */
await open({ width: 882, height: 790 });
await page.goto(URL_ + '#/recs');
await page.waitForFunction(() => window.__piano && document.querySelectorAll('.recrow').length >= 2);
// the first try as if it had been played before there was a microphone
await page.evaluate(() => new Promise((res) => {
  const q = indexedDB.open('piano.archive');
  q.onsuccess = () => {
    const x = q.result.transaction('attempts', 'readwrite'), s = x.objectStore('attempts'), g = s.getAll();
    g.onsuccess = () => { const e = g.result.filter((r) => r.keys && r.keys.length > 8)[0]; const { id, key, ...rest } = e; s.add({ ...e, ...(id !== undefined ? { id: id + '-old' } : {}), ...(key !== undefined ? { key: key + '-old' } : {}), t: e.t - 4 * 86400000, range: '0-69' }).onerror = () => {}; };
    x.oncomplete = res;
  };
}));
await page.reload();
await page.waitForFunction(() => window.__piano && /keys only/.test((document.querySelector('.reclist') || {}).textContent), null, { timeout: 15000 }).catch(() => {});
const old = await page.evaluate(() => { const r = document.querySelector('.recrow[data-rec^="try:"]'); return r && r.dataset.rec; });
ok(!!old, 'a try without sound is in the list');
if (old) {
  await page.click(`.recrow[data-rec="${old}"] .recopen`);
  await page.waitForSelector('.pstaff svg.staff', { timeout: 15000 });
  await page.waitForTimeout(800);
  ok(/keys only/.test(await text('#plTop')), 'keys only: ' + await text('#plTop .fst'));
  await page.click('#plPp');
  await page.waitForTimeout(3200);
  const s1 = await secs();
  ok(s1 >= 2 && (await page.getAttribute('#plPp', 'aria-label')) === 'Pause', `its keys play and the time runs: ${s1} s`);
  await page.click('[data-x="pl-mk"][data-v="1"]');
  await page.waitForTimeout(600);
  ok((await page.getAttribute('#plPp', 'aria-label')) === 'Pause', 'a jump while the keys play keeps playing');
  await page.click('#plPp');
  await shot('10-keys-only');
  await page.click('#plTop [data-x="cmpw"]');
  await page.waitForSelector('#sheet [data-x="cm-pick"]');
  ok(await page.locator('#sheet [data-x="cm-pick"]').count() >= 1, 'it can be compared with a recording');
}
await ctx.close();
ok(!errors.length, 'no page errors: ' + errors.slice(0, 5).join(' | '));
srv.close();
fs.rmSync(dir, { recursive: true, force: true });
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
