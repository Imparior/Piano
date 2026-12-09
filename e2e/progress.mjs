// Progress: practice time (0.9.0). Total time, last 7 days, days in a row, 14-day bars and a row per day, from data.sessions.
// Run: python3 -m http.server 8123 & node e2e/progress.mjs   (SHOTS=dir saves screenshots; W, H, DSF set the size)
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const W = +(process.env.W || 412), H = +(process.env.H || 915);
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
const mk = async (seed) => {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true, timezoneId: 'America/New_York' });
  await ctx.addInitScript(fakeMidi);
  await ctx.addInitScript(() => { if (!localStorage.getItem('piano.settings')) localStorage.setItem('piano.settings', JSON.stringify({ theme: 'graphite', round: 10 })); });
  if (seed) await ctx.addInitScript(() => {
    if (localStorage.getItem('piano.data.v1')) return;
    const MIN = 60000, DAY = 86400000, now = Date.now(), at = (d, h) => { const t = new Date(now - d * DAY); t.setHours(h, 0, 0, 0); return t.getTime(); };
    const sessions = [], rounds = [], lessons = [];
    // 24 days back, a few days skipped; today, yesterday and the day before are played; 2 sessions on some days
    const mins = [95, 40, 62, 0, 30, 75, 0, 50, 20, 45, 0, 65, 35, 80, 0, 25, 55, 70, 33, 48, 60, 28, 90, 41];
    for (let d = 23; d >= 0; d--) {
      const m = mins[23 - d]; if (!m && d > 2) continue;
      const a = at(d, 19), ms = Math.max(m, 12) * MIN;
      sessions.push({ a, b: a + ms + 30000, ms, keys: m * 8, tasks: Math.round(m * 1.4), runs: m % 3, dev: null, in: 'Roland FP-10', lag: { n: 0, sum: 0, max: 0 } });
      rounds.push({ t: a + 5 * MIN, kind: 'note', n: 20, ok: 14 + (d % 6), med: 1800 });
      if (m > 50) lessons.push({ t: a + 30 * MIN, n: 24 - d, blocks: [], min: 20 });
    }
    localStorage.setItem('piano.data.v1', JSON.stringify({ v: 1, items: {}, rounds, log: [], sessions, lessons }));
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL);
  await page.waitForTimeout(500);
  return { ctx, page, errors };
};
const shot = async (page, n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${W}.png` }); };

// A. new user: nothing counted, then two key presses 1.5 s apart count as played time
{
  const { ctx, page, errors } = await mk(false);
  await page.click('[data-go=progress]:visible');
  await page.waitForSelector('.empty'); ok((await page.textContent('.scroll')).includes('Play something'), 'empty Progress explains where the time comes from');
  await shot(page, 'p0-empty');
  await page.click('[data-go=play]:visible');
  await page.evaluate(() => __fake.on(60)); await page.waitForTimeout(120); await page.evaluate(() => __fake.off(60));
  await page.waitForTimeout(1500);
  await page.evaluate(() => __fake.on(62)); await page.waitForTimeout(120); await page.evaluate(() => __fake.off(62));
  await page.click('[data-go=progress]:visible');
  ok((await page.textContent('#ptTotal')).trim() === '<1 min', 'two key presses 1.6 s apart: total is "<1 min"');
  ok((await page.textContent('.scroll')).includes('Today ·'), 'today is listed');
  ok((await page.$$eval('.dbars .db', (a) => a.length)) === 14, 'bar chart has 14 days');
  const s = await page.evaluate(() => __piano.data().sessions);
  ok(s.length === 1 && s[0].ms >= 1500 && s[0].keys === 2, 'one session with 2 keys and about 1.6 s of active time');
  ok(errors.length === 0, 'no page errors (A) ' + errors.join('|'));
  await ctx.close();
}

// B. 24 days of history
{
  const { ctx, page, errors } = await mk(true);
  await page.click('[data-go=progress]:visible');
  const exp = await page.evaluate(() => __piano.E.practiceReport(__piano.data(), Date.now(), (t) => new Date(t).getTimezoneOffset()));
  const total = await page.textContent('#ptTotal');
  ok(/^\d+ h \d\d min$/.test(total.trim()) && exp.totalMs > 3600000, 'total is shown as h min: ' + total.trim());
  ok(exp.activeDays >= 14 && exp.streak >= 3, 'seed: ' + exp.activeDays + ' days, streak ' + exp.streak);
  ok((await page.$$eval('.ptime .kpi', (a) => a.map((x) => x.textContent.trim()))).length === 3, 'three tiles: total, 7 days, days in a row');
  const rows = await page.$$eval('.blk.flush .row .t', (a) => a.map((x) => x.textContent.trim()));
  ok(rows[0].startsWith('Today ·') && rows[1].startsWith('Yesterday ·'), 'newest day first: ' + rows.slice(0, 3).join(' | '));
  const dayRows = (await page.$$eval('.blk.flush', (a) => a.find((b) => b.textContent.includes('By day')).querySelectorAll('.row').length));
  ok(dayRows === 14, 'by-day list shows 14 days first (' + dayRows + ')');
  ok((await page.textContent('[data-act=days-all]')).startsWith('Show all'), 'button offers all days');
  const meta = await page.$$eval('.blk.flush', (a) => a.find((b) => b.textContent.includes('By day')).querySelector('.row .meta').textContent);
  ok(/\d+ tasks? · \d+%/.test(meta), 'day row has tasks and accuracy: ' + meta);
  await shot(page, 'p1-progress-top');
  await page.click('[data-act=days-all]');
  const all = (await page.$$eval('.blk.flush', (a) => a.find((b) => b.textContent.includes('By day')).querySelectorAll('.row').length));
  ok(all === exp.days.length && all > 14, 'show all: ' + all + ' days');
  ok((await page.textContent('[data-act=days-all]')).startsWith('Show last 14'), 'button toggles back');
  await shot(page, 'p2-progress-all');
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'no sideways scroll');
  // the older blocks of Progress are still there
  const txt = await page.textContent('.scroll');
  ok(['Accuracy · 7 days', 'Median time', 'Rounds', 'Notes · mastery', 'Coverage', 'Weak points', 'History'].every((x) => txt.includes(x)), 'earlier Progress blocks unchanged');
  // export carries the same days with answers and lessons
  const ex = await page.evaluate(() => JSON.parse(__piano.E.fullStatsJSON(__piano.data(), { tzMin: (t) => new Date(t).getTimezoneOffset() })));
  ok(ex.days.length === exp.days.length && ex.days[0].day < ex.days[ex.days.length - 1].day && 'n' in ex.days[0] && 'lessons' in ex.days[0], 'export days: same list, oldest first, with n, ok, lessons');
  ok(errors.length === 0, 'no page errors (B) ' + errors.join('|'));
  await ctx.close();
}
await browser.close();
console.log(fails ? fails + ' FAILED' : 'ALL PASS');
process.exit(fails ? 1 : 0);
