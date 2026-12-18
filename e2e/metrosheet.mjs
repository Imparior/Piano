// Metronome sheet, Find my tempo and the timing hub (0.66.0, Rhythm Trainer plan stage W2-C). Fold 832x655 (landscape side
// sheet) and a phone 412x860 (bottom sheet). SHOTS=/tmp/dir keeps the screenshots.
// Run: python3 -m http.server 8123 & node e2e/metrosheet.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const SHOTS = process.env.SHOTS || '';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };

const fakeMidi = () => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: () => {} };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  navigator.permissions.query = async () => ({ state: 'granted' });
  window.__fake = {
    on: (m, v = 80, t) => input.onmidimessage && input.onmidimessage({ data: [0x90, m, v], timeStamp: t ?? performance.now() }),
    off: (m, t) => input.onmidimessage && input.onmidimessage({ data: [0x80, m, 0], timeStamp: t ?? performance.now() }),
  };
  window.__starts = [];
  const AC = window.AudioContext, mk = AC.prototype.createOscillator;
  AC.prototype.createOscillator = function () { const o = mk.call(this), st = o.start.bind(o); o.start = (t = 0) => { window.__starts.push({ t, f: o.frequency.value }); return st(t); }; return o; };
};

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
for (const [name, vp] of [['fold', { width: 832, height: 655 }], ['phone', { width: 412, height: 860 }]]) {
  console.log('--- ' + name);
  const ctx = await browser.newContext({ viewport: vp, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
  await ctx.addInitScript(fakeMidi);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const sleep = (ms) => page.waitForTimeout(ms);
  await page.addInitScript(() => { window.SB = () => { const P = window.__piano.state().sp, s = P.song; return (s.bpm * (window.__piano.cfg().song.tempo[s.base || s.id] || 60)) / 100; }; });
  const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${n}-${name}.png` }); };
  await page.goto(URL + '#/songs');
  await sleep(500);
  await page.evaluate(() => { const c = window.__piano.cfg(); c.song.mode = 'rhythm'; window.__piano.openSong('shchedryk', 0, 'B'); window.__piano.setRange(8, 12); });
  await sleep(300);

  // 1. the gear opens the sheet
  ok(await page.locator('.mtgear').first().isVisible(), 'a metronome settings button is on the song screen');
  await page.locator('.mtgear').first().click();
  await sleep(200);
  ok(await page.evaluate(() => window.__piano.state().sheet === 'metro'), 'the sheet opens');
  const t0 = await page.evaluate(() => ({ bpm: +document.getElementById('mtBpm').value, info: document.getElementById('mtInfo').textContent }));
  ok(t0.bpm > 20 && /of the written/.test(t0.info) && /quarter/.test(t0.info), 'real bpm and the percent together: ' + t0.info);
  await shot('01-metro');

  // 2. tempo: steps, typed number, tap tempo
  const q0 = await page.evaluate(() => SB());
  await page.click('[data-act=mt-step][data-v="5"]');
  await page.click('[data-act=mt-step][data-v="-1"]');
  ok(await page.evaluate((q) => Math.round(SB()) === Math.round(q) + 4, q0), '+5 then -1 moves the song tempo by 4 (to the whole bpm)');
  await page.fill('#mtBpm', '70');
  await page.dispatchEvent('#mtBpm', 'change');
  ok(await page.evaluate(() => Math.round(SB()) === 70), 'typed 70 bpm is the song tempo');
  ok(await page.evaluate(() => /70 bpm/.test(document.getElementById('mtInfo').textContent)), 'the info line follows');
  await page.evaluate(() => new Promise((res) => { let n = 0; const it = setInterval(() => { document.getElementById('mtTap').click(); if (++n >= 5) { clearInterval(it); res(); } }, 500); })); // 120 bpm
  const tp = await page.evaluate(() => ({ b: SB(), i: document.getElementById('mtTapInfo').textContent }));
  ok(Math.abs(tp.b - 120) <= 3, 'five taps 500 ms apart set about 120 bpm: ' + tp.b + ' / ' + tp.i);

  // 3. click settings are saved in cfg.metro
  await page.click('[data-act=mt-snd][data-v=wood]');
  await page.click('[data-act=mt-acc]');
  await page.click('[data-act=mt-sub][data-v="3"]');
  await page.click('[data-act=mt-cin][data-v="2"]');
  await page.click('[data-act=mt-adapt]');
  await page.evaluate(() => { const r = document.getElementById('mtv-click'); r.value = '0.4'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); });
  const cm = await page.evaluate(() => JSON.parse(JSON.stringify(window.__piano.cfg().metro)));
  ok(cm.sound === 'wood' && cm.accent === false && cm.sub === 3 && cm.cin === 2 && cm.adapt === false && cm.vol.click === 0.4, 'sound, accent, subdivision, count-in, adaptive, volume saved: ' + JSON.stringify(cm));
  ok(await page.evaluate(() => JSON.parse(localStorage.getItem('piano.settings') || '{}').metro?.sub === 3), 'and in storage');
  await shot('02-metro-set');

  // 4. hear it: clicks with the subdivision on the audio clock, then Stop
  await page.evaluate(() => { window.__starts.length = 0; });
  await page.click('[data-act=mt-hear]');
  await sleep(1500);
  const hs = await page.evaluate(() => window.__starts.length);
  ok(hs >= 6, 'Hear it plays clicks (' + hs + ' sounds in 1.5 s)');
  await page.click('[data-act=mt-hear]');
  await sleep(300);
  const hs2 = await page.evaluate(() => window.__starts.length);
  await sleep(600);
  ok(await page.evaluate((n) => window.__starts.length === n, hs2), 'Stop ends the clicks');
  // accent off: no first click at the bar accent pitch (beep 1600 / wood 1900)
  // 5. count-in setting: Rhythm run with 2 bars, then Off
  await page.click('[data-act=sheet][data-bg], [data-bg]', { position: { x: 4, y: 4 } }).catch(() => {});
  await sleep(200);
  await page.evaluate(() => { const c = window.__piano.cfg(); c.song.metro = true; c.metro.cin = 2; window.__piano.setRange(8, 10); window.__piano.rhythmStart(); window.__piano.paintSong(); });
  await sleep(80);
  const c2 = await page.evaluate(() => window.__piano.state().sp.job && window.__piano.state().sp.job.ci.bars);
  ok(c2 === 2, 'count-in 2 bars from the sheet setting (' + c2 + ')');
  await page.evaluate(() => { window.__piano.cfg().metro.cin = 0; window.__piano.rhythmStart(); window.__piano.paintSong(); });
  await sleep(120);
  const c0 = await page.evaluate(() => { const P = window.__piano.state().sp; return { bars: P.job ? P.job.ci.bars : -1, rs: P.rs }; });
  ok(c0.bars === 0 && c0.rs !== 'done', 'count-in Off: no count-in bars, the run still starts (' + JSON.stringify(c0) + ')');
  await page.evaluate(() => { window.__piano.cfg().metro.cin = 'auto'; });

  // 6. Find my tempo: play bars 9-12 free, with a stop and a wrong key
  await page.evaluate(() => { window.__piano.setRange(8, 11); });
  await sleep(200);
  await page.locator('[data-act=mt-fmt0]').first().click();
  await sleep(200);
  ok(await page.evaluate(() => window.__piano.state().sheet === 'fmt'), 'Find my tempo opens from the setup');
  await shot('03-fmt-intro');
  await page.click('[data-act=mt-fgo]');
  await sleep(200);
  ok(await page.evaluate(() => /Listening/.test(document.querySelector('.ms').textContent)), 'it listens');
  const own = 800;
  const sent = await page.evaluate((own) => {
    const P = window.__piano.state().sp;
    const by = new Map();
    for (const n of P.notes) { const k = Math.round(n.t * 48); if (!by.has(k)) by.set(k, { t: n.t, ms: [] }); by.get(k).ms.push(n.m); }
    const on = [...by.values()].sort((a, b) => a.t - b.t), b0 = on[0].t;
    on.forEach((o, i) => { const stop = o.t - b0 >= 4 ? 900 : 0; o.ms.forEach((m, j) => setTimeout(() => window.__fake.on(m, 80), 100 + (o.t - b0) * own + stop + j * 12)); if (i === 4) setTimeout(() => window.__fake.on(30, 80), 100 + (o.t - b0) * own + 150); });
    window.__fmtEnd = 100 + (on[on.length - 1].t - b0) * own + 900;
    return on.length;
  }, own);
  await sleep(await page.evaluate(() => window.__fmtEnd) + 900);
  const f = await page.evaluate(() => ({ txt: document.querySelector('.ms').textContent, st: document.querySelector('.ms').dataset.ms }));
  if (process.env.DEBUG) console.log(f.txt);
  ok(/Your tempo/.test(f.txt), 'the result shows Your tempo after the last note (' + sent + ' onsets)');
  const bpm = +(/(\d+) bpm/.exec(f.txt) || [])[1];
  ok(Math.abs(bpm - 60000 / own) < 4, 'his tempo read as about ' + (60000 / own).toFixed(0) + ': ' + bpm);
  ok(/stop/.test(f.txt), 'the stop is reported: ' + (/A stop[^.]*\./.exec(f.txt) || [''])[0]);
  ok(/Start the trainer at/.test(f.txt), 'a start tempo is offered');
  await shot('04-fmt-result');
  const use = await page.evaluate(() => +document.querySelector('[data-act=mt-fuse]').dataset.v);
  await page.click('[data-act=mt-fuse]');
  await sleep(200);
  ok(await page.evaluate((u) => Math.round(SB()) === u && window.__piano.state().sheet === null, use), 'Use sets the song tempo to ' + use + ' and closes');

  // 7. timing hub
  await page.locator('.mtgear').first().click();
  await sleep(150);
  await page.click('[data-act=mt-cal]');
  await sleep(150);
  ok(await page.evaluate(() => /Sound delay/.test(document.querySelector('.ms').textContent) && /Check/.test(document.querySelector('.ms').textContent)), 'the timing hub lists the three steps');
  await shot('05-hub');
  await page.click('.ms [data-act=sg][data-x=cal]');
  await sleep(300);
  ok(await page.evaluate(() => window.__piano.state().sheet === 'songcal'), 'Start opens the sound delay step');
  await page.evaluate(() => { document.querySelector('[data-act=sg][data-x=calstop]').click(); });
  await sleep(150);

  // 8. phone and the rest of the app: no errors
  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  await ctx.close();
}
await browser.close();
console.log(fails ? fails + ' FAILED' : 'all passed');
process.exit(fails ? 1 : 0);
