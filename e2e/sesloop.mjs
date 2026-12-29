// A one-note technique block in a Today session (0.22.2): Viktor 2026-12-11 got B♭, C, B♭, D, B♭, C ... for the whole
// 4-min block. Every series now mixes in other known notes, never the same note twice in a row across series, the
// too-easy sheet comes also after an early miss, and "Keep going" goes on in the same block (0.26.0).
// Run: python3 -m http.server 8123 & node e2e/sesloop.mjs   (MISS=1: the first task gets a wrong key first)
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 832, height: 655 }, hasTouch: true });
await ctx.addInitScript(() => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map(), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  window.__fake = { on: (m) => input.onmidimessage && input.onmidimessage({ data: [0x90, m, 80], timeStamp: performance.now() }), off: (m) => input.onmidimessage && input.onmidimessage({ data: [0x80, m, 0], timeStamp: performance.now() }) };
  const it = (n) => ({ n, first: n, ind: { n, first: n, last: Date.now() - 864e5 }, box: 3, last: Date.now() - 864e5, up: Date.now() - 864e5, err: 0, hints: 0, ms: [900] });
  const items = {}; for (const p of [0, 2, 4, 5, 7, 9, 11]) items['note:' + p] = it(10);
  if (!localStorage.getItem('piano.data.v1')) localStorage.setItem('piano.data.v1', JSON.stringify({ v: 2, items, rounds: [], log: [], sessions: [], lessons: [] }));
});
const page = framed(await ctx.newPage());
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
const sleep = (ms) => page.waitForTimeout(ms);
await page.goto(process.env.URL || 'http://localhost:8123/'); await sleep(400);
await page.click('[data-go=connect]:visible'); await page.click('[data-act=midi-connect]'); await sleep(200);
const parts = [{ part: 'tech', min: 4, track: 'kb', skill: 'kb.black.10', title: 'B♭', drill: { kind: 'notes', pcs: [10] }, src: 'piece', why: 'Needed for bars 1–4 of Shchedryk' }, { part: 'piece', min: 4, song: 'ode', mode: 'n', from: 0, to: 2, hands: 'R', why: 'The next step of Ode to Joy' }];
await page.evaluate((parts) => {
  const P = window.__piano, S = P.state(), E = P.E, data = P.data(), songs = P.allSongs();
  P.sesStart();
  const rows = E.planRows({ parts }, { songs, data });
  S.ses.gen = { ...S.ses.gen, parts };
  S.ses.blocks = parts.map((p, i) => ({ ...rows[i], p, runs: E.partRuns(p, { data, songs }), ri: -1, run: null, ms: 0, n: 0, ok: 0, res: [], adj: '', bonus: 0, closed: '', steps: [] }));
  S.ses.replanned = true; P.sesGo(0);
}, parts);
await sleep(300);
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const served = []; const sheets = []; let stay = null;
for (let k = 0; k < +(process.env.N || 30); k++) {
  const st = await page.evaluate(() => { const S = window.__piano.state(), R = S.round; return { sheet: S.sheet, screen: S.screen, key: R && R.task && R.task.key, done: R && R.done, ids: R && R.task && R.m.step && R.m.step.ids, block: S.ses.block }; });
  if (st.sheet) { sheets.push(k + ':' + st.sheet); if (st.sheet === 'early') { const before = await page.evaluate(() => { const S = window.__piano.state().ses; return Math.round((S.bEnd - performance.now()) / 1000); }); await page.click('[data-act=ses-keep]'); await sleep(300); const after = await page.evaluate(() => { const S = window.__piano.state().ses; return [Math.round((S.bEnd - performance.now()) / 1000), Math.round((S.blocks[1].bonus || 0) / 1000)]; }); stay = { before, after }; continue; } break; }
  if (st.block !== 0 || st.screen !== 'train') break;
  if (st.done) { await sleep(100); continue; }
  served.push(st.key);
  const m = 60 + st.ids[0];
  if (process.env.MISS && k === 0) { await page.evaluate((m) => __fake.on(m), m + 1); await sleep(80); await page.evaluate((m) => __fake.off(m), m + 1); await sleep(300); }
  await page.evaluate((m) => __fake.on(m), m); await sleep(80); await page.evaluate((m) => __fake.off(m), m);
  await sleep(1300);
}
const distinct = new Set(served);
ok(served.length >= Math.min(25, +(process.env.N || 30) - 2), 'answered ' + served.length + ' tasks in the block');
ok(distinct.size >= 7, 'B♭ and at least six other notes: ' + [...distinct].join(' '));
ok(served.every((k, i) => !i || k !== served[i - 1]), 'never the same note twice in a row, also where a series ends');
ok(served.filter((k) => k === 'note:10').length >= served.length / 2 - 1, 'B♭ about every other task');
// (0.23.2: B♭ is not Practiced yet, so the block closes when its series passed, not on "too easy"; after an early miss
// it comes when B♭ has its five of six in the series, about every other task)
const at = sheets[0] && /^(\d+):early$/.exec(sheets[0]);
ok(at && +at[1] >= 5 && +at[1] <= 14 && /Series passed/.test(await page.evaluate(() => window.__piano.state().ses.blocks[0].earlyCap || '')), 'early sheet (series passed): ' + sheets.join(' '));
ok(stay && Math.abs(stay.after[0] - stay.before) <= 2 && stay.after[1] === 0, 'Keep going (0.26.0, was Stay 2 more min): the block keeps its planned minutes, nothing moves to the next block ' + JSON.stringify(stay));
ok(!errors.length, 'no page errors ' + errors.join(' | '));
await browser.close();
process.exit(fails ? 1 : 0);
