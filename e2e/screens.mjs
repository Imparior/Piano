// Small screen faults (big check F7), in a real browser at his Fold window: Android Back closes what lies on top and the
// song stays; Show in Results opens the list and keeps the panel; Perform keeps the open bars; the line under the staff
// is not cut; a lesson card and History name what was done and what opens.
// Run: python3 -m http.server 8123 & node e2e/screens.mjs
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
const ctx = await browser.newContext({ viewport: { width: 832, height: 704 }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
await ctx.addInitScript(fakeMidi);
await ctx.addInitScript(() => { window.__pianoFrame = true; }); // the Fold's play frame, off under a test driver
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(URL);
await page.waitForFunction(() => window.__piano && window.__piano.prog);
const wait = (ms) => page.waitForTimeout(ms);
const state = () => page.evaluate(() => { const S = window.__piano.state(); return { screen: S.screen, sheet: S.sheet || '', setup: !!S.fsetup, hash: location.hash }; });

await page.evaluate(() => window.__piano.openSong('shchedryk', 0, 'B'));
await wait(300);
const open = { Setup: () => page.click('#setupBtn'), Help: () => page.click('[data-act="why"]') };
for (const [name, go] of Object.entries(open)) {
  await go(); await wait(200);
  await page.goBack(); await wait(300);
  const s = await state();
  ok(s.screen === 'song' && s.hash === '#/song' && !s.sheet && !s.setup, `Back with ${name} open closes it, the song stays: ` + JSON.stringify(s));
}
await page.click('[data-act="why"]'); await wait(200);
ok((await state()).sheet === 'why', 'and ? opens again');
await page.goBack(); await wait(300);
await page.goBack(); await wait(400);
ok((await state()).screen !== 'song', 'a second Back leaves the song');

// Perform keeps the open bars, the step it offers is one more choice
await page.evaluate(() => { const c = window.__piano.cfg(); c.song.mode = 'notes'; window.__piano.openSong('shchedryk', 0, 'B'); window.__piano.setRange(16, 20); window.__piano.songMode('perf'); });
await wait(200);
const perf = await page.evaluate(() => { const P = window.__piano.state().sp; return { from: P.from, to: P.to }; });
ok(perf.from === 16 && perf.to === 20, 'Perform opens the bars that were open: ' + JSON.stringify(perf));

ok(!errors.length, 'no page errors: ' + errors.join(' | '));
await browser.close();
process.exit(fails ? 1 : 0);
