// 0.8.0: same note with both hands, play the note from the staff on the piano, runs of one kind in mixed rounds.
// Run: python3 -m http.server 8123 & node e2e/hands.mjs   (SHOTS=dir saves screenshots; W, H, DSF set the size)
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const W = +(process.env.W || 882), H = +(process.env.H || 795);
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const fakeMidi = () => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: () => {} };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  navigator.permissions.query = async () => ({ state: 'granted' });
  window.__fake = {
    on: (m, v = 80) => input.onmidimessage && input.onmidimessage({ data: [0x90, m, v], timeStamp: performance.now() }),
    off: (m) => input.onmidimessage && input.onmidimessage({ data: [0x80, m, 0], timeStamp: performance.now() }),
  };
};
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true });
await ctx.addInitScript(fakeMidi);
await ctx.addInitScript(() => { if (!localStorage.getItem('piano.settings')) localStorage.setItem('piano.settings', JSON.stringify({ round: 20, autoNext: false })); });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const sleep = (ms) => page.waitForTimeout(ms);
await page.goto(URL);
await sleep(500);
const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${W}.png` }); };
const on = (ms) => page.evaluate((a) => [].concat(a).forEach((m) => __fake.on(m)), ms);
const off = (ms) => page.evaluate((a) => [].concat(a).forEach((m) => __fake.off(m)), ms);
const tap = async (ms, hold = 60) => { await on(ms); await sleep(hold); await off(ms); await sleep(40); };
const text = (id) => page.evaluate((i) => document.getElementById(i).textContent.replace(/ /g, ' ').trim(), id);
const keys = () => page.evaluate(() => { const o = {}; document.querySelectorAll('#kbw rect[data-m]').forEach((r) => { const c = r.getAttribute('class').split(' ')[1]; if (c) o[r.dataset.m] = c; }); return o; });
const task = () => page.evaluate(() => { const R = window.__piano.state().round; return { key: R.task.key, k: R.task.k, title: R.task.title, step: R.task.steps[0], hs: R.hs, errs: R.errs, done: R.done, clef: R.task.clef }; });
const kbRange = () => page.evaluate(() => [window.__piano.kb().lo, window.__piano.kb().hi]);
const hint = async () => { await page.click('#hintBtn'); await sleep(120); };
const setCfg = (f) => page.evaluate(f);
const go = async (hash) => { await page.evaluate((h) => window.__piano.go(h), hash); await sleep(250); };

// ---------- both hands
await setCfg(() => { const c = window.__piano.cfg(); c.notes.hands = 'Both'; c.notes.prompt = 'Letter'; });
await go('practice');
await page.click('[data-act="ptab"][data-v="notes"]'); await sleep(150);
ok(/Hands/.test(await page.textContent('.blk.flush')) && /left hand the lower/.test(await page.textContent('.blk.flush')), 'Notes tab has Hands: One / Both');
await shot('h1-practice-hands');
await page.evaluate(() => window.__piano.startRound('note')); await sleep(250);
let t = await task();
ok(t.key === 'hands:0' || /^hands:/.test(t.key), 'round of hands: items: ' + t.key);
// force G for a stable test
await page.evaluate(() => { const P = window.__piano, R = P.state().round; const tk = P.E.makeTask('hands:7', P.cfg()); R.task = tk; R.m.startTask(tk, []); R.hs = 0; R.hint = 0; R.errs = 0; R.fb = ''; R.fbc = ''; R.done = false; P.fitKb(tk); P.paintTrain(); }); await sleep(150);
t = await task();
ok(t.k === 'Find the note with both hands' && (await text('tt')) === 'G' && /left hand the lower one, right hand the higher one/.test(await text('ts')), 'title: G, "left hand the lower one, right hand the higher one"');
const [lo, hi] = await kbRange();
ok(lo <= 55 && hi >= 67, `the on-screen keyboard shows both G3 and G4 (${lo}-${hi})`);
await shot('h2-hands-task');
await hint(); ok(/^Hint 1 · G sits between the 1st and 2nd of the three black keys\. Find it in two octaves\./.test(await text('tf')), 'hint 1: ' + await text('tf'));
let k = await keys(); ok(Object.values(k).every((c) => c === 'grp'), 'hint 1 outlines black keys only, no answer: ' + JSON.stringify(k).slice(0, 80));
await hint(); ok(/Find G twice: the left hand takes the lower one/.test(await text('tf')), 'hint 2: ' + await text('tf'));
await hint(); k = await keys();
ok(/Left hand G3, right hand G4/.test(await text('tf')) && Object.entries(k).filter(([, c]) => c === 'tgt').map(([m]) => +m).sort().join() === '55,67', 'hint 3 lights exactly G3 and G4 (orange)');
await shot('h3-hands-hint3');
// one key only
await on(67); await sleep(1300);
ok(/^One G is down\. Keep it down and play a G in another octave with your other hand\.$/.test(await text('tf')), 'one key held: ' + await text('tf'));
await shot('h4-hands-one-key');
await on(60); await sleep(80);
ok(/C is not|That is C|C is/.test(await text('tf')) || (await task()).errs >= 1, 'a wrong key is an error: ' + await text('tf'));
await off(60); await sleep(60);
await on(43); await sleep(100);
ok(/^Correct/.test(await text('tf')), 'G2 + G4 (two octaves apart) is accepted: ' + await text('tf'));
await off([67, 43]); await sleep(100);
await shot('h5-hands-correct');
ok((await page.evaluate(() => window.__piano.data().items['hands:7'].n)) === 1, 'stats stored under hands:7');
// both at once, G3 + G4
await page.click('#nextBtn'); await sleep(200);
await page.evaluate(() => { const P = window.__piano, R = P.state().round; const tk = P.E.makeTask('hands:7', P.cfg()); R.task = tk; R.m.startTask(tk, []); R.errs = 0; R.hs = 0; R.hint = 0; R.fb = ''; R.fbc = ''; R.done = false; P.fitKb(tk); P.paintTrain(); }); await sleep(100);
await on([55, 67]); await sleep(100);
ok(/^Correct/.test(await text('tf')), 'G3 + G4 pressed together: ' + await text('tf'));
await off([55, 67]);
// the same key twice does not count
await page.click('#nextBtn'); await sleep(200);
await page.evaluate(() => { const P = window.__piano, R = P.state().round; const tk = P.E.makeTask('hands:7', P.cfg()); R.task = tk; R.m.startTask(tk, []); R.errs = 0; R.hs = 0; R.hint = 0; R.fb = ''; R.fbc = ''; R.done = false; P.paintTrain(); }); await sleep(100);
await tap(67); await tap(67, 40); await sleep(100);
ok(!/^Correct/.test(await text('tf')), 'one G pressed twice is not both hands');
await setCfg(() => { window.__piano.cfg().notes.hands = 'One'; });

// ---------- play the note from the staff on the piano
await go('practice');
await page.click('[data-act="ptab"][data-v="read"]'); await sleep(150);
await page.click('[data-act="cfg"][data-p="read.input"][data-v="Piano"]'); await sleep(150);
ok(/Play the key on the piano/.test(await page.textContent('.blk.flush')), 'Read notes tab: Answer with Buttons / Piano');
await shot('s1-read-tab-piano');
await page.click('[data-act="start"][data-kind="staff"]'); await sleep(300);
t = await task();
ok(t.key === 'staff:67' || t.key === 'staff:60' || t.key === 'staff:72', 'first notes are the Read notes landmarks: ' + t.key);
ok((await page.locator('#tstaff svg.staff.one').count()) === 1 && t.clef === 'treble' && /Play the note on the staff/.test(await text('tk')), 'one treble staff, "Play the note on the staff"');
await shot('s2-staff-play');
const m = +t.key.slice(6);
await tap(m + 12); await sleep(60);
ok(/wrong octave/i.test(await text('tf')), 'right letter, wrong octave says so: ' + await text('tf'));
await tap(m); await sleep(80);
ok(/^Correct/.test(await text('tf')), 'exact key: Correct');
ok((await page.evaluate((k) => window.__piano.data().items[k].n, t.key)) === 1, 'the same item key as Read notes: ' + t.key);
await shot('s3-staff-correct');
// bass note on a bass staff
await page.evaluate(() => { const P = window.__piano, R = P.state().round; const tk = P.E.makeTask('staff:53', P.cfg()); R.task = tk; R.m.startTask(tk, []); R.errs = 0; R.hs = 0; R.hint = 0; R.fb = ''; R.fbc = ''; R.done = false; P.fitKb(tk); P.paintTrain(); }); await sleep(150);
ok((await page.getAttribute('#tstaff svg', 'aria-label')) === 'Bass staff', 'bass note on a bass staff');
await shot('s4-staff-bass');
// Notes tab, prompt Staff: same pool as Read notes
await setCfg(() => { const c = window.__piano.cfg(); c.notes.prompt = 'Staff'; c.read.input = 'Buttons'; });
await go('practice'); await page.click('[data-act="ptab"][data-v="notes"]'); await sleep(150);
ok(/Clef/.test(await page.textContent('.blk.flush')) && /same notes as Read notes/i.test(await page.textContent('.blk.flush')), 'Notes tab, Prompt Staff: same notes and Clef as Read notes');
ok((await page.evaluate(() => window.__piano.E.poolFor('note', window.__piano.cfg())[0])) === 'staff:67', 'Staff pool starts with the treble G');
await setCfg(() => { window.__piano.cfg().notes.prompt = 'Letter'; });

// ---------- runs: one kind at a time
const seq = () => page.evaluate(() => { const R = window.__piano.state().round; return R.results.map((r) => window.__piano.E.groupOf(r.key)); });
const runs = (a) => { const o = []; for (const g of a) { if (o.length && o[o.length - 1][0] === g) o[o.length - 1][1]++; else o.push([g, 1]); } return o; };
await setCfg(() => { const c = window.__piano.cfg(); c.round = 20; c.autoNext = false; c.notes.hands = 'Both'; });
await page.evaluate(() => window.__piano.startRound('mix')); await sleep(250);
const labels = [];
for (let i = 0; i < 30; i++) {
  const done = await page.evaluate(() => window.__piano.state().round.finished || window.__piano.state().screen !== 'train'); if (done) break;
  labels.push(await text('tk'));
  await page.evaluate(() => window.__piano.skip()); await page.evaluate(() => window.__piano.nextTask()); await sleep(20);
}
const rs = runs(labels.filter(Boolean).map((l) => l.replace(/^Again · /, '')));
console.log('     mixed round runs: ' + rs.map(([g, n]) => g.replace('Now: ', '') + ' x' + n).join(' | '));
ok(rs.length >= 3 && rs.slice(0, -1).every(([, n]) => n >= 5 && n <= 8) && rs.every(([g]) => /^Now: /.test(g)), 'mixed round: every run is 5-8 tasks with a "Now: ..." header, the last may be shorter');
ok(rs.some(([g]) => /same note, both hands/.test(g)), 'the both-hands task is one of the runs');
ok(rs.every((r, i) => i === 0 || r[0] !== rs[i - 1][0]), 'no two runs of the same kind in a row');
await setCfg(() => { window.__piano.cfg().notes.hands = 'One'; });

// weak round: items of several kinds are grouped
await page.evaluate(() => {
  const d = window.__piano.data().items, now = Date.now();
  const bad = () => ({ n: 6, first: 1, err: 9, hints: 2, streak: 0, avg: 5000, last: now, box: 0, conf: {} });
  ['note:0', 'note:5', 'note:7', 'chord:major:C', 'chord:minor:A', 'chord:major:F', 'hands:7', 'hands:0', 'int:+4', 'int:+7'].forEach((k) => { d[k] = bad(); });
});
await page.evaluate(() => window.__piano.startRound('weak')); await sleep(250);
const wl = [];
for (let i = 0; i < 12; i++) {
  const done = await page.evaluate(() => window.__piano.state().round.finished || window.__piano.state().screen !== 'train'); if (done) break;
  wl.push(await page.evaluate(() => window.__piano.E.groupOf(window.__piano.state().round.task.key)));
  await page.evaluate(() => window.__piano.skip()); await page.evaluate(() => window.__piano.nextTask()); await sleep(20);
}
const wr = runs(wl);
console.log('     weak round runs: ' + wr.map(([g, n]) => g + ' x' + n).join(' | '));
ok(wr.length <= 4 && new Set(wr.map((r) => r[0])).size === wr.length, 'weak round: each kind comes once as a block (' + wr.length + ' blocks)');
// a list (lesson Review / Weak spot blocks)
await page.evaluate(() => window.__piano.startRound('again', ['note:0', 'chord:major:C', 'note:5', 'hands:4', 'chord:minor:A', 'note:2'])); await sleep(250);
const ll = [];
for (let i = 0; i < 6; i++) { ll.push(await page.evaluate(() => window.__piano.E.groupOf(window.__piano.state().round.task.key))); await page.evaluate(() => window.__piano.skip()); await page.evaluate(() => window.__piano.nextTask()); await sleep(20); }
ok(runs(ll).length === 3 && ll.join() === 'note,note,note,chord,chord,hands', 'a list of tasks is grouped by kind: ' + ll.join());
await page.evaluate(() => window.__piano.startRound('again', ['note:0', 'chord:major:C', 'note:5'])); await sleep(250);
ok(/^Now: find the note$/.test(await text('tk')), 'header "Now: find the note": ' + await text('tk'));
await shot('g1-now-header');
// a single kind has no header
await page.evaluate(() => window.__piano.startRound('note')); await sleep(250);
ok(!/^Now:/.test(await text('tk')), 'a round of one kind has no "Now:" header');

ok(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
