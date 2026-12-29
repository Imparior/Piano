// Restore into an empty browser from the REAL Imparior/Piano-Data (track S1): a branch holding the files that device A
// wrote in e2e/backup.mjs (DUMP=...), pushed with git; an empty browser connects and must get everything back. Reads
// only: this container's proxy lets no API write through (the push after the pull fails here, which is expected).
// Run: python3 -m http.server 8123 & BRANCH=sync-test-x EXPECT=/tmp/x/expect.json node e2e/backup-real.mjs
import { createRequire } from 'module';
import fs from 'fs';
import { execFileSync } from 'child_process';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const want = JSON.parse(fs.readFileSync(process.env.EXPECT, 'utf8'));
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, colorScheme: 'dark', serviceWorkers: 'block' });
// The page's GitHub calls go out with curl: this container's proxy puts the credentials into curl's requests, not into
// Chromium's. Method, path, Accept and body are the page's own; the answers are GitHub's own.
let calls = 0;
await ctx.route('https://api.github.com/**', async (route) => {
  const q = route.request(), h = q.headers();
  const args = ['-s', '-X', q.method(), '-H', 'Accept: ' + (h.accept || 'application/vnd.github+json'), '-H', 'Authorization: Bearer dummy', '-w', '\n%{http_code}'];
  if (q.postData()) args.push('-H', 'Content-Type: application/json', '--data-binary', '@-');
  const out = execFileSync('curl', [...args, q.url()], { input: q.postData() || '', maxBuffer: 1e9 }).toString();
  const i = out.lastIndexOf('\n');
  calls++;
  await route.fulfill({ status: +out.slice(i + 1), body: out.slice(0, i), headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } });
});
await ctx.addInitScript((branch) => { window.__pianoSync = { branch }; }, process.env.BRANCH);
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(URL + '#/settings');
await page.evaluate(() => window.__piano.bkReady);
const st = () => page.evaluate(async () => { const P = window.__piano; return { items: Object.keys(P.data().items).length, log: P.data().log.length, runs: P.prog().log.length, arc: await P.arc().count(), lesLen: P.cfg().lesLen, phase: P.bk.B.phase, err: P.bk.st.errMsg, pulled: P.bk.st.lastRes }; });
ok((await st()).runs === 0, 'empty browser');
const t0 = Date.now();
await page.fill('#bkToken', 'github_pat_' + 'D'.repeat(60)); // a dummy: the proxy puts the real credentials in
await page.click('[data-act="bk-connect"]');
await page.waitForFunction(() => !window.__piano.bk.B.busy && window.__piano.bk.B.phase !== 'syncing', null, { timeout: 300000 });
await page.waitForTimeout(1500);
const s = await st();
console.log('took ' + (Date.now() - t0) + ' ms, ' + calls + ' GitHub calls; phase ' + s.phase + ' (' + s.err + ')');
for (const k of ['items', 'log', 'runs', 'arc', 'lesLen']) ok(s[k] === want[k], k + ': ' + s[k] + ' of ' + want[k]);
ok(!errors.length, 'no page errors ' + errors.join(' | '));
await page.evaluate(() => document.getElementById('bkBlock') && document.getElementById('bkBlock').scrollIntoView());
if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/real-restore-412.png' });
await browser.close();
console.log(fails ? fails + ' FAILED' : 'all passed');
process.exit(fails ? 1 : 0);
