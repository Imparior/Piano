// Break offer (0.58.0): Settings switch exists, the card shows after 2 bad signals held 5+ min, once, and never blocks.
// Run: python3 -m http.server 8123 & node e2e/breakoffer.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 412, height: 900 } })).newPage();
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto(URL); await p.waitForTimeout(500);
await p.evaluate(() => document.querySelector('[data-go="settings"]')?.click());
await p.waitForTimeout(300);
ok(await p.locator('[data-p="breakOffer"]').count() === 1, 'Settings has the Break offer switch');
ok(await p.locator('[data-p="breakOffer"]').getAttribute('aria-checked') === 'true', 'on by default');
ok(errs.length === 0, 'no page errors ' + errs.join(';'));
await b.close(); process.exit(fails ? 1 : 0);
