// Own pace (big check F6), in a real browser: Perform without the metronome is judged at the player's own tempo and ends
// on his last note; a piano that goes away mid-run ends the run without mistakes.
// Run: python3 -m http.server 8123 & node e2e/ownpace.mjs
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };

const fakeMidi = () => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: () => {} };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  navigator.permissions.query = async () => ({ state: 'granted' });
  const send = (d) => input.onmidimessage && input.onmidimessage({ data: d, timeStamp: performance.now() });
  window.__fake = {
    on: (m) => send([0x90, m, 80]),
    off: (m) => send([0x80, m, 0]),
    unplug: () => { input.state = output.state = 'disconnected'; access.inputs.clear(); access.outputs.clear(); if (access.onstatechange) access.onstatechange({ port: input }); },
  };
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 882, height: 690 }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
await ctx.addInitScript(fakeMidi);
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(URL);
await page.waitForFunction(() => window.__piano && window.__piano.prog);

const last = () => page.evaluate(() => { const l = window.__piano.prog().log; return l[l.length - 1] || null; });
const count = () => page.evaluate(() => window.__piano.prog().log.length);
const state = () => page.evaluate(() => { const P = window.__piano.state().sp; return { rs: P.rs, fb: P.fb, idle: P.keys.length }; });

// Perform, the right hand of bars 1-4 (the repeating figure), at `pace` times the set tempo; `keys` = how many notes
async function start(pace, keys = 1e9) {
  await page.evaluate(() => { const c = window.__piano.cfg(); c.song.mode = 'notes'; c.song.metro = false; window.__piano.openSong('shchedryk', 0, 'R'); window.__piano.setRange(0, 4); window.__piano.songMode('perf'); });
  await page.click('[data-act="song-start"]');
  return page.evaluate(([pace, keys]) => {
    const P = window.__piano.state().sp, t0 = P.notes[0].t, ns = P.notes.slice(0, keys), bm = 60000 / P.song.bpm; // 100 % tempo
    for (const n of ns) {
      const at = 400 + ((n.t - t0) * bm) / pace;
      setTimeout(() => window.__fake.on(n.m), at);
      setTimeout(() => window.__fake.off(n.m), at + (n.d * bm * 0.8) / pace);
    }
    window.__lastKey = performance.now() + 400 + ((ns[ns.length - 1].t - t0) * bm) / pace;
    return { notes: P.notes.length };
  }, [pace, keys]);
}
const done = () => page.waitForFunction(() => window.__piano.state().sp.rs === 'done', null, { timeout: 40000 }).then(() => page.evaluate(() => performance.now() - window.__lastKey));

for (const pace of [1.4, 0.7]) {
  const n = await count();
  const s = await start(pace);
  const after = await done();
  await page.waitForTimeout(400);
  const e = await last(), st = await state();
  ok((await count()) === n + 1 && e.pass === true && e.errs === 0 && e.keys.length === s.notes, `${pace} x the set tempo, all notes right: passed with every key: ` + JSON.stringify({ pass: e.pass, errs: e.errs, keys: e.keys.length, of: s.notes }));
  ok(e.keys.every((k) => k[5] === 1) && !/wrong/i.test(st.fb), 'no key is listed as wrong');
  ok(after > 200 && after < 2000, 'the run ended right after his last note: ' + Math.round(after) + ' ms');
}

// three of the four bars, then nothing: the repeating figure must not read as finished
let n = await count();
await start(1.4, 12);
const after = await done();
let e = await last();
ok(after > 2000 && e.pass === false, 'bars 1-3 only: not closed as finished, the run waits: ' + Math.round(after) + ' ms');

// the cable comes out in the middle
n = await count();
await start(1, 1e9);
await page.waitForTimeout(3000);
await page.evaluate(() => window.__fake.unplug());
await page.waitForTimeout(600);
e = await last();
const st = await state();
ok((await count()) === n + 1 && e.end === 'unjudged' && e.errs === 0 && e.pass === undefined && e.keys.length >= 3, 'cable out: the run ends there, keys kept, no mistakes: ' + JSON.stringify({ end: e.end, errs: e.errs, keys: e.keys.length }));
ok(st.rs !== 'run' && /piano disconnected/i.test(st.fb), 'the screen says the piano is gone: ' + st.fb);

ok(!errors.length, 'no page errors: ' + errors.join(' | '));
await browser.close();
process.exit(fails ? 1 : 0);
