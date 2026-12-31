// End-to-end check with a fake Web MIDI piano. Run: node e2e/round.mjs  (needs a static server on :8123 and playwright)
import { createRequire } from 'module';
import { framed, drill } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };

const fakeMidi = () => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const sent = [];
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: (d) => sent.push([...d]) };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  window.__fake = {
    sent,
    on: (m, v = 80) => input.onmidimessage && input.onmidimessage({ data: [0x90, m, v], timeStamp: performance.now() }),
    off: (m) => input.onmidimessage && input.onmidimessage({ data: [0x80, m, 0], timeStamp: performance.now() }),
    unplug: () => { input.state = 'disconnected'; access.onstatechange && access.onstatechange({ port: input }); },
  };
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1, hasTouch: true });
await ctx.addInitScript(fakeMidi);
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(URL);
const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}.png` }); };
const sleep = (ms) => page.waitForTimeout(ms);
const st = () => page.evaluate(() => { const S = window.__piano.state(); const R = S.round; return { screen: S.screen, task: R && R.task && { title: R.task.title, step: R.m.step, key: R.task.key }, done: R && R.done, n: R && R.results.length, fb: R && R.fb }; });
const tap = async (pcs, { gap = 0, hold = 60, base = 60 } = {}) => {
  for (const m of pcs) { await page.evaluate((m) => window.__fake.on(m), m); if (gap) await sleep(gap); }
  await sleep(hold);
  for (const m of pcs) await page.evaluate((m) => window.__fake.off(m), m);
};
const answerMidis = (step) => step.exact ? step.ids : step.ids.map((pc) => 48 + pc); // another octave on purpose
const waitFor = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(50); } return false; };

// 1. connect through the UI
await shot('01-home-nopiano');
ok((await page.textContent('.banner')).includes('Piano not connected'), 'home shows "not connected" before MIDI');
await page.click('[data-go=connect]:visible');
await page.click('[data-act=midi-connect]');
await sleep(200);
ok((await page.textContent('.blk .h2')).includes('Roland FP-10'), 'connect screen shows the device');
await shot('02-connect');

// 2. diagnostics: events, velocity, held list, chord detect
await page.click('.bbar [data-go=play]');
await sleep(100);
await page.click('[data-v=freeconn]'); // the log is in the Connection sheet
await sleep(100);
await page.evaluate(() => { __fake.on(60, 71); __fake.on(64, 80); __fake.on(67, 90); });
await sleep(50);
let log = await page.textContent('#pl');
ok(/ON\s+C4 60 v71/.test(log) && /G4 67 v90/.test(log), 'diagnostics logs Note On with velocity');
ok((await page.textContent('#pc')).startsWith('C'), 'free play detects C major');
ok((await page.$$eval('#ph .chip', (a) => a.length)) === 3, 'held list shows 3 keys');
await shot('03-play-chord');
await page.evaluate(() => { __fake.off(60); __fake.off(64); __fake.off(67); });
log = await page.textContent('#pl');
ok(/OFF\s+C4 60 held \d+ ms/.test(log), 'diagnostics logs Note Off with duration');
ok((await page.textContent('#pc')) === 'Play any keys', 'chord cleared after release');
await page.click('#sheet [aria-label=Close]');

// 3. note round: 20 correct answers in another octave, auto-next, label never stale
await page.click('.bbar [data-go=practice]');
await drill(page, 'find');
await page.click('[data-act=start]');
await sleep(200);
await shot('04-train-note');
await page.evaluate(() => (window.__svg = document.querySelector('#kbw svg')));
let staleLabels = 0;
for (let i = 0; i < 20; i++) {
  const s = await st();
  const domTitle = await page.textContent('#tt');
  if (domTitle !== s.task.title) staleLabels++;
  await tap(answerMidis(s.task.step));
  await waitFor(async () => (await st()).n === i + 1);
  if (i === 10) ok(await page.evaluate(() => window.__svg === document.querySelector('#kbw svg')), 'keyboard svg is not re-created between tasks');
  if (i < 19) await waitFor(async () => { const x = await st(); return !x.done && x.n === i + 1; }, 2500);
}
ok(staleLabels === 0, 'task label always matches the task (no stale label after auto-next)');
await waitFor(async () => (await st()).screen === 'summary', 3000);
ok((await st()).screen === 'summary', 'round of 20 ends on the summary screen');
ok((await page.evaluate(() => document.querySelector('.edone .efacts .num').textContent)) === '100%', 'summary: 100% first try');
await shot('05-summary');
let stored = await page.evaluate(() => JSON.parse(localStorage.getItem('piano.data.v1')));
ok(stored.rounds.length === 1 && stored.rounds[0].n === 20 && stored.rounds[0].ok === 20, 'round saved to localStorage (20/20)');
ok(Array.isArray(stored.log) && stored.log.length === 20 && stored.log[0].keys.length >= 1 && stored.log[0].first === 1, 'attempt log has 20 entries with key events');
ok(Object.keys(stored.items).length >= 3 && Object.values(stored.items).every((i) => i.n >= 1), 'item stats saved');

// 4. wrong key, held key from previous task (ghost), then correct
await page.click('[data-act=start]');
await sleep(150);
let s = await st();
const pc = s.task.step.ids[0];
const wrong = 60 + ((pc + 1) % 12);
await page.evaluate((m) => __fake.on(m), wrong);
await sleep(80);
ok((await page.textContent('#tf')).startsWith('That is'), 'wrong key gives instant feedback');
ok(await page.evaluate((m) => document.querySelector(`#kbw rect[data-m="${m}"]`).getAttribute('class').includes('bad'), wrong), 'wrong key is painted red');
await tap([48 + pc]);
await sleep(100);
ok(!(await st()).done, 'correct key while wrong key is held does not finish');
await page.evaluate((m) => __fake.off(m), wrong);
await waitFor(async () => (await st()).done, 1000);
ok((await st()).done, 'finishes when the wrong key is released');

// 5. ghost keys: hold a key, auto-next starts a task with that key as target, must not count
await waitFor(async () => (await st()).n === 1 && !(await st()).done, 3000);
s = await st();
const gm = 48 + s.task.step.ids[0];
await page.evaluate((m) => __fake.on(m), gm);   // held across the next task boundary
await waitFor(async () => (await st()).done, 500);
await page.evaluate((m) => __fake.off(m), gm);
// leave round via close
await page.click('.dhead .dclose');

// 6. chord round: sequential presses with 100 ms gaps (inside the 250 ms window) and a staccato chord
await page.click('.bbar [data-go=practice]');
await drill(page, 'free'); // 0.17.0: the old trainer is Chords › Free
await page.click('[data-act=start]');
await sleep(200);
await shot('06-train-chord');
for (let i = 0; i < 6; i++) {
  s = await st();
  if (i % 2) { // staccato: each note released before the next one
    for (const m of answerMidis(s.task.step)) { await page.evaluate((m) => __fake.on(m), m); await sleep(25); await page.evaluate((m) => __fake.off(m), m); await sleep(25); }
  } else await tap(answerMidis(s.task.step), { gap: 100 });
  const good = await waitFor(async () => (await st()).n === i + 1, 1500);
  ok(good, `chord ${s.task.title} accepted (${i % 2 ? 'staccato' : 'rolled'})`);
  await waitFor(async () => !(await st()).done && (await st()).n === i + 1 && (await st()).screen === 'train', 2500);
}
// extra note blocks a chord
s = await st();
const cm = answerMidis(s.task.step);
const extra = 60 + ((s.task.step.ids[0] + 6) % 12);
await page.evaluate(([a, b, x]) => { __fake.on(a); __fake.on(x); __fake.on(b); }, [cm[0], cm[1], extra]);
await sleep(80);
await page.evaluate((rest) => rest.forEach((m) => __fake.on(m)), cm.slice(2));
await sleep(80);
ok(!(await st()).done, 'chord with an extra note held is not accepted');
await page.evaluate((m) => __fake.off(m), extra);
ok(await waitFor(async () => (await st()).done, 500), 'chord completes once the extra note is released');
await page.evaluate((arr) => arr.forEach((x) => __fake.off(x)), cm);
await page.click('.dhead .dclose');

// 7. interval round with the reference note pressed first (neutral)
await page.click('.bbar [data-go=practice]');
await drill(page, 'ivl'); // 0.17.0: Intervals = Build a chord › All intervals
await page.click('[data-act=start]');
await sleep(200);
for (let i = 0; i < 4; i++) {
  s = await st();
  const root = s.task.step.root;
  ok(/^(Minor|Major|Perfect|Tritone|Octave)/.test(s.task.title) && !/[+−]\d/.test(s.task.title), `interval is named, not counted in semitones: ${s.task.title}`);
  if (i % 2) { // legato: hold the first note and add the second
    await page.evaluate((r) => __fake.on(r), root);
    await sleep(60);
    const tgt = (await st()).task.step.ids[0];
    await tap([tgt]);
    await page.evaluate((r) => __fake.off(r), root);
  } else { // one after the other, then both together
    await tap([root]);
    await sleep(40);
    const tgt = (await st()).task.step.ids[0];
    await tap([tgt]);
    await sleep(40);
    ok((await page.textContent('#ts')).includes('Now both together'), 'interval: third step asks for both notes together');
    await tap([root, tgt]);
  }
  ok(await waitFor(async () => (await st()).n === i + 1, 1500), `interval ${s.task.title} accepted (${i % 2 ? 'second note added to the held first' : 'first, second, both'})`);
  await waitFor(async () => !(await st()).done && (await st()).screen === 'train', 2500);
}
await shot('07-train-interval');

// 8. on-screen keys by pointer, while task changes
await page.click('.dhead .dclose');
await page.click('.bbar [data-go=practice]');
await drill(page, 'find');
await page.click('[data-act=start]');
await sleep(200);
s = await st();
const target = 60 + s.task.step.ids[0];
const box = await page.evaluate((m) => { const svg = document.querySelector('#kbw svg'); const lo = +svg.dataset.lo; const r = svg.getBoundingClientRect(); const W = 24, sc = r.width / svg.viewBox.baseVal.width; const wh = []; for (let x = lo; x <= +svg.dataset.hi; x++) if ([0,2,4,5,7,9,11].includes(x % 12)) wh.push(x); const i = wh.indexOf(m); return i >= 0 ? { x: r.left + (i * W + W / 2) * sc, y: r.top + r.height * 0.85 } : null; }, target);
if (box) {
  await page.mouse.move(box.x, box.y); await page.mouse.down(); await sleep(60); await page.mouse.up();
  ok(await waitFor(async () => (await st()).done, 1000), 'tap on an on-screen white key is accepted');
  await waitFor(async () => !(await st()).done, 2500);
}
await page.click('.dhead .dclose');

// 9. hint ladder
await page.click('.bbar [data-go=practice]'); await drill(page, 'find'); await page.click('[data-act=start]'); await sleep(200);
await page.click('#hintBtn'); await page.click('#hintBtn'); await page.click('#hintBtn');
ok((await page.textContent('#hintBtn')).includes('3/3'), 'hint ladder reaches step 3');
ok((await page.$$eval('#kbw .tgt', (a) => a.length)) >= 1, 'hint 3 lights the target key');
await shot('08-hint3');
await page.click('[data-act=skip]');
await page.click('.dhead .dclose');

// 10. progress + backup/merge + undo
await page.click('.bbar [data-go=progress]'); await sleep(100);
await shot('09-progress');
ok(/^(<1 min|\d+ min)$/.test((await page.textContent('#ptTotal')).trim()), 'progress shows total practice time');
const more = async (v) => { await page.click('[data-v=progmore]'); await page.click(`#sheet [data-act=sheet][data-v=${v}]`); };
await more('progans');
ok((await page.textContent('#indAcc')).includes('%'), 'progress shows the first try accuracy');
await page.click('#sheet [aria-label=Close]');
await more('export');
const json = await page.inputValue('#sheetText');
ok(JSON.parse(json).v === 2, 'export gives valid JSON, schema 2');
await page.click('.sheet [data-v=""]');
await page.evaluate(() => { window.dispatchEvent(new Event('pagehide')); localStorage.setItem('piano.data.v1', JSON.stringify({ v: 1, items: {}, rounds: [] })); }); // taps mark data as unsaved, so flush first or the reload writes it back
await page.reload(); await page.click('.bbar [data-go=progress]');
await more('import');
await page.fill('#sheetText', json);
await page.click('[data-act=merge]');
await sleep(100);
ok((await page.textContent('.sheet')).includes('items added'), 'import merges the backup');
stored = await page.evaluate(() => JSON.parse(localStorage.getItem('piano.data.v1')));
ok(Object.keys(stored.items).length > 0, 'merged items are stored');
await page.click('[data-act=undo-merge]');
stored = await page.evaluate(() => JSON.parse(localStorage.getItem('piano.data.v1')));
ok(Object.keys(stored.items).length === 0, 'undo restores the previous data');

// 10b. full stats export
await page.click('.bbar [data-go=settings]');
await page.click('[data-act=export-stats]');
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.sheet [data-act=export-stats][data-v="90"]')]);
const full = JSON.parse(require('fs').readFileSync(await dl.path(), 'utf8'));
ok(full.v === 2 && full.log && full.items && full.rounds !== undefined && /^piano-stats-\d{4}-\d\d-\d\d\.json$/.test(dl.suggestedFilename()), 'full stats export downloads valid JSON');

// 11. unplug
await page.click('.bbar [data-go=home]');
await page.evaluate(() => __fake.unplug());
await sleep(150);
ok((await page.textContent('.banner')).includes('not connected'), 'unplugging shows the banner');

ok(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
