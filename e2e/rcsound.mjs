// 0.35.1: the rhythm course never runs in silence. Android can stop the app's sound (Viktor 2026-12-12, "Нет метронома
// звука"): the lane used to move on with no click. Now a run stops, or does not start, and asks for one tap that turns the
// sound on. resume() is faked to hang, as on Android without a tap. Synthetic data only.
// Run: python3 -m http.server 8123 & node e2e/rcsound.mjs
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 840, height: 900 }, hasTouch: true });
await ctx.addInitScript(() => {
  Object.defineProperty(navigator, 'requestMIDIAccess', { value: undefined, configurable: true });
  window.__ctx = []; window.__osc = 0; const AC = window.AudioContext;
  window.AudioContext = function (...a) { const c = new AC(...a); window.__ctx.push(c); return c; };
  window.AudioContext.prototype = AC.prototype;
  const st = OscillatorNode.prototype.start; OscillatorNode.prototype.start = function (t) { window.__osc++; return st.call(this, t); };
  window.__block = false; const rs = AC.prototype.resume;
  AC.prototype.resume = function () { return window.__block ? new Promise(() => {}) : rs.call(this); };
});
const page = framed(await ctx.newPage());
page.on('pageerror', (e) => console.log('ERR', e.message));
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const sleep = (ms) => page.waitForTimeout(ms);
const st = () => page.evaluate(() => { const R = window.__piano.state().rc; return { st: R && R.st, ov: document.getElementById('rcover')?.textContent.trim().slice(0, 40), osc: window.__osc, ctx: window.__ctx.map((c) => c.state) }; });
await page.goto((process.env.URL || 'http://localhost:8123/') + '#/practice'); await sleep(800);
await page.click('[data-act="ptab"][data-v="rhythm"]'); await sleep(300);
await page.click('.rccourse .th.now'); await sleep(300); await page.click('[data-act="rc-go"]'); await sleep(1500);
let s = await st(); ok(s.st === 'run' && s.osc > 0, 'normal Listen clicks ' + JSON.stringify(s));
// 1) sound stopped mid-run (Android took it): the run stops and asks for a tap
await page.evaluate(async () => { window.__block = true; await window.__ctx[0].suspend(); });
await sleep(500); s = await st(); ok(s.st === 'nosound' && /No sound/.test(s.ov), 'mid-run stop -> No sound ' + JSON.stringify(s));
// 2) start while asleep (resume does nothing without a real tap): no silent run
await page.click('[data-act="rc-close"]'); await sleep(300);
await page.click('.rccourse .th.now'); await sleep(300); await page.click('[data-act="rc-go"]'); await sleep(1200);
s = await st(); ok(s.st === 'nosound', 'start while asleep -> No sound, not a silent run ' + JSON.stringify(s));
// 3) the tap turns it on and the run plays
await page.evaluate(() => { window.__block = false; });
const o0 = s.osc;
await page.click('[data-act="rc-sound"]'); await sleep(1500);
s = await st(); ok(s.st === 'run' && s.osc > o0 && s.ctx.at(-1) === 'running', 'tap -> sound on, clicks ' + JSON.stringify(s));
await browser.close(); process.exit(fails ? 1 : 0);
