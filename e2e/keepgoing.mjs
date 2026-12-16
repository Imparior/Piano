// Keep Going (W1 B, plan "Guided learning" part 6): Rhythm / Performance with the Keep going switch. Shchedryk bars 1-8,
// right hand: one beat behind from note 5 until bar 5, then in time again. The click never stops, the screen lights the
// bar to join, the run is one loss (not 27 issues + 12 extra keys), never a pass; the log keeps `kg`. Switch off = old judge.
// Fake Web MIDI piano. Run: python3 -m http.server 8123 & node e2e/keepgoing.mjs   (SHOTS=dir screenshots, W, H)
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const W = +(process.env.W || 412), H = +(process.env.H || 900);
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const fakeMidi = () => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map(), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  window.__fake = {
    on: (m, v = 80) => input.onmidimessage && input.onmidimessage({ data: [0x90, m, v], timeStamp: performance.now() }),
    off: (m) => input.onmidimessage && input.onmidimessage({ data: [0x80, m, 0], timeStamp: performance.now() }),
  };
};
const browser = await chromium.launch();
const errors = [];
const ctx = await browser.newContext({ viewport: { width: W, height: H }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block', deviceScaleFactor: shots ? 2 : 1 });
await ctx.addInitScript(fakeMidi);
await ctx.addInitScript(() => { if (!localStorage.getItem('piano.data.v1')) localStorage.setItem('piano.data.v1', JSON.stringify({ v: 2, items: {}, rounds: [], log: [], sessions: [], lessons: [] })); });
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(URL);
await page.waitForTimeout(400);
await page.evaluate(() => window.__piano.go('home'));
await page.click('.top .chip');
await page.click('[data-act=midi-connect]');
await page.waitForTimeout(200);
const sleep = (ms) => page.waitForTimeout(ms);
const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}-${W}.png` }); };
const last = () => page.evaluate(() => { const l = window.__piano.prog().log; const e = l[l.length - 1]; return e && { mode: e.mode, range: e.range, errs: e.errs, pass: e.pass, kg: e.kg, rh: (e.rhythm || []).length, lost: (e.rhythm || []).filter((i) => i.what === 'lost').map((i) => i.bar) }; });

// Starts a run and plays the notes on the click grid: lag(i, bar) beats behind. Returns when the run is over.
async function playRun(lag, watch) {
  await page.click('#runBtn');
  await page.waitForFunction(() => { const P = window.__piano.state().sp; return P.rs === 'click' && P.gr; });
  await page.evaluate((lagSrc) => {
    const A = window.__piano, P = A.state().sp, g = P.gr, bs = A.E.bars(P.song), lag = eval(lagSrc);
    const barOf = (t) => { let b = 0; for (const x of bs) if (x.t <= t + 1e-6) b = x.i; return b; };
    const ns = [...P.notes].sort((a, b) => a.t - b.t), n0 = ns[0].t, lat = P.lat || 0;
    const k0 = Math.ceil((performance.now() + 700 - g.t) / g.bm);
    ns.forEach((n, i) => {
      const l = lag(i, barOf(n.t)); if (l == null) return;
      const at = g.t + (k0 + n.t - n0 + l) * g.bm + lat;
      setTimeout(() => __fake.on(n.m), at - performance.now());
      setTimeout(() => __fake.off(n.m), at + n.d * g.bm * 0.8 - performance.now());
    });
  }, lag.toString());
  const seen = [];
  for (let k = 0; k < 400; k++) {
    await sleep(100);
    const st = await page.evaluate(() => { const P = window.__piano.state().sp, kw = document.getElementById('kgw'); return { rs: P.rs, kg: kw ? kw.textContent : '', col: !!document.querySelector('#tl rect.col'), k: P.T && P.T.kgNow ? P.T.kgNow() : null }; });
    if (watch) await watch(st, seen);
    if (st.rs === 'done') break;
  }
}
const behind = '(i, bar) => (bar >= 4 ? 0 : i >= 5 ? 1 : 0)';

// 1. the switch: in Rhythm and in Perform, off by default, saved
await page.evaluate(() => { window.__piano.cfg().song.metro = false; window.__piano.openSong('shchedryk', 0, 'R', { from: 0, to: 8 }); window.__piano.songMode('rhythm'); });
await sleep(400);
let sw = await page.evaluate(() => { const b = document.querySelector('[data-x=kg]'); return b && b.getAttribute('aria-checked'); });
ok(sw === 'false', 'Rhythm has a Keep going switch, off by default: ' + sw);
await page.click('[data-x=kg]');
await sleep(150);
sw = await page.evaluate(() => ({ a: document.querySelector('[data-x=kg]').getAttribute('aria-checked'), cfg: window.__piano.cfg().song.kg, line: document.getElementById('kgw').textContent }));
ok(sw.a === 'true' && sw.cfg === true, 'switch on, kept in settings: ' + JSON.stringify(sw));
ok(/Keep going is on: the click does not stop/.test(sw.line), 'line before the run says what it is: ' + sw.line);
await shot('kg-01-idle');

// 2. Rhythm, one beat behind from note 5 until bar 5: lost, lit bar, back in, one loss
let lostSeen = false, lit = false, backSeen = false, clicks = 0;
await playRun(behind, async (st) => {
  if (/Lost the place\. Come back in at bar/.test(st.kg)) { if (!lostSeen) await shot('kg-02-lost'); lostSeen = true; if (st.col) lit = true; }
  if (/Back in after/.test(st.kg)) { if (!backSeen) await shot('kg-03-back'); backSeen = true; }
});
ok(lostSeen, 'during the run the screen says "Lost the place. Come back in at bar N."');
ok(lit, 'the entry point is lit on the timeline while he is lost');
ok(backSeen, 'after joining it says "Back in after ... Keep going."');
let r = await last();
ok(r && r.mode === 'rhythm' && r.kg && r.kg.lost.length === 1 && r.kg.lost[0].bar === 1 && r.kg.lost[0].beats > 0, 'log keeps kg: one loss at bar 2: ' + JSON.stringify(r && r.kg));
ok(r.pass === false, 'a run with a loss is not a pass');
ok(r.errs <= 3, 'errors counted: one event, not 27 + 12: errs ' + r.errs);
ok(r.lost.length >= 2 && r.lost.every((b) => b >= 1 && b <= 3), 'lost bars carry one "lost" row each (per-bar records never clean): ' + JSON.stringify(r.lost));
const res = await page.evaluate(() => { const k = document.querySelector('#sres .kgres'); return { kg: k ? k.textContent : '', fb: document.getElementById('sfb').textContent, wk: document.querySelectorAll('#tl .pill, #tl .wkpill').length }; });
ok(/Lost the place1 time, at bar 2/.test(res.kg.replace(/\s+/g, ' ').replace(/place /, 'place')) || /1 time, at bar 2/.test(res.kg), 'result block: lost 1 time at bar 2: ' + res.kg);
ok(/Bars in time\s*\d+ of 8/.test(res.kg) && /not \d+/.test(res.kg), 'result block: bars in time, mistakes counted vs raw: ' + res.kg);
ok(/Lost the place once, at bar 2, back in after/.test(res.fb), 'feedback line names the loss: ' + res.fb);
await page.evaluate(() => document.getElementById('sres').scrollIntoView());
await shot('kg-04-result');

// 3. tempo gate: the ladder does not move after a loss
// 4. in time with Keep Going: clean, a pass, kg with no loss
await page.evaluate(() => window.__piano.songMode('rhythm'));
await sleep(200);
await playRun('() => 0');
r = await last();
ok(r.kg && r.kg.lost.length === 0 && r.kg.inTime === 8 && r.pass === true, 'in time with Keep going: pass, 8 of 8 bars in time: ' + JSON.stringify(r));
const lad = await page.evaluate(() => document.querySelector('#sres').textContent);
ok(/Pass 1 of 2/.test(lad), 'tempo gate: the run with a loss was not a pass, so this is pass 1 of 2: ' + (lad.match(/Pass \d of 2[^.]*\./) || [lad.slice(0, 120)])[0]);

// 5. switch off: the old judge, no kg field (metronome on, so the run starts on the click grid as above)
await page.click('[data-x=kg]');
await page.evaluate(() => { window.__piano.cfg().song.metro = true; });
await sleep(150);
await playRun(behind);
r = await last();
ok(!r.kg && r.errs >= 15, 'switch off: no kg, every note counted as before: errs ' + r.errs);
const line = await page.evaluate(() => document.getElementById('kgw') ? document.getElementById('kgw').textContent : null);
ok(line === '', 'switch off: no Keep Going line: ' + JSON.stringify(line));
await page.evaluate(() => document.getElementById('sres').scrollIntoView());
await shot('kg-00-old-result');

// 6. Perform has the switch too; a run with a loss there is not a pass
await page.evaluate(() => { window.__piano.songMode('perf'); });
await sleep(300);
sw = await page.evaluate(() => { const b = document.querySelector('[data-x=kg]'); return b && b.getAttribute('aria-checked'); });
ok(sw === 'false', 'Perform has the switch (same setting, now off): ' + sw);
await page.click('[data-x=kg]');
await sleep(150);
const pr = await page.evaluate(() => ({ from: window.__piano.state().sp.from, to: window.__piano.state().sp.to }));
let pLost = false;
await playRun('(i, bar) => (bar === 1 ? null : 0)', async (st) => { if (/Lost the place/.test(st.kg)) { if (!pLost) await shot('kg-05-perf-lost'); pLost = true; } });
r = await last();
ok(pLost, 'Perform shows the Keep Going line while lost: range ' + JSON.stringify(pr));
ok(r.mode === 'perf' && r.kg && r.kg.lost.length === 1 && r.kg.back === true && r.pass === false, 'Perform: one loss, back on the first lit bar, not a pass: ' + JSON.stringify(r));
await page.evaluate(() => document.getElementById('sres').scrollIntoView());
await shot('kg-06-perf-result');

// 7. Learn and Recall keep their own controls (no Keep going switch there)
for (const m of ['notes', 'recall']) {
  await page.evaluate((x) => window.__piano.songMode(x), m);
  await sleep(250);
  const c = await page.evaluate(() => ({ kg: !!document.querySelector('[data-x=kg]'), listen: !!document.querySelector('[data-act=song-listen]'), restart: !!document.querySelector('[data-act=song-restart]'), kgw: !!document.getElementById('kgw') }));
  ok(!c.kg && !c.kgw && c.listen && c.restart, m + ': own controls, no Keep going: ' + JSON.stringify(c));
}

ok(!errors.length, 'no page errors: ' + errors.join(' | '));
await browser.close();
console.log(fails ? fails + ' FAILED' : 'all passed');
process.exit(fails ? 1 : 0);
