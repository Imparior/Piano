// Progress: practice time (0.9.0). Total time, last 7 days, days in a row, 14-day bars and a row per day, from data.sessions.
// Run: python3 -m http.server 8123 & node e2e/progress.mjs   (SHOTS=dir saves screenshots; W, H, DSF set the size)
import { progMore } from './ui.mjs';
import { createRequire } from 'module';
import { framed } from './ui.mjs';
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
  const legacy = seed === 'legacy';
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true, timezoneId: 'America/New_York' });
  await ctx.addInitScript(fakeMidi);
  await ctx.addInitScript(() => { if (!localStorage.getItem('piano.settings')) localStorage.setItem('piano.settings', JSON.stringify({ theme: 'graphite', round: 10 })); });
  if (legacy) await ctx.addInitScript(() => { // data from before sessions were measured: answers, rounds and song runs only
    if (localStorage.getItem('piano.data.v1')) return;
    const MIN = 60000, now = Date.now(), t0 = new Date(now - 86400000); t0.setHours(20, 30, 0, 0);
    const log = [], rounds = [], runs = [];
    for (let i = 0; i < 300; i++) log.push({ t: t0.getTime() + i * 20000, kind: 'note', key: 'note:' + (i % 12), mode: 'practice', exp: [[0]], exact: 0, ms: 2500, errs: 0, hints: 0, listens: 0, again: 0, t1: 900, skip: 0, first: i % 5 ? 1 : 0, wrong: [], keys: [] });
    rounds.push({ t: t0.getTime() + 20 * MIN, kind: 'note', n: 20, ok: 17, med: 2300 }, { t: t0.getTime() + 40 * MIN, kind: 'note', n: 20, ok: 18, med: 2100 });
    for (let i = 0; i < 6; i++) runs.push({ t: t0.getTime() + 100 * MIN + i * 90000, song: 'shchedryk', range: '0-4', hands: 'R', mode: 'notes', tempo: 100, bpm: 120, ms: 60000, keys: [] });
    localStorage.setItem('piano.data.v1', JSON.stringify({ v: 1, items: {}, rounds, log, sessions: [], lessons: [] }));
    localStorage.setItem('piano.songs.v1', JSON.stringify({ v: 1, songs: {}, log: runs }));
  });
  if (seed === true) await ctx.addInitScript(() => {
    if (localStorage.getItem('piano.data.v1')) return;
    const MIN = 60000, DAY = 86400000, now = Date.now(), at = (d, h) => { const t = new Date(now - d * DAY); t.setHours(h, 0, 0, 0); return t.getTime(); };
    const sessions = [], rounds = [], lessons = [];
    // 24 days back, a few days skipped; today, yesterday and the day before are played; 2 sessions on some days
    const mins = [95, 40, 62, 0, 30, 75, 0, 50, 20, 45, 0, 65, 35, 80, 0, 25, 55, 70, 33, 48, 60, 28, 90, 41];
    for (let d = 23; d >= 0; d--) {
      const m = mins[23 - d]; if (!m && d > 2) continue;
      const a = at(d, 19), ms = Math.max(m, 12) * MIN;
      // the last 3 days measure piano time (0.25.0): about 60 % at the piano; older sessions are not split
      sessions.push({ a, b: a + ms + 30000, ms, keys: m * 8, tasks: Math.round(m * 1.4), runs: m % 3, dev: null, in: 'Roland FP-10', lag: { n: 0, sum: 0, max: 0 }, ...(d <= 2 ? { pk: m * 8, pms: Math.round(ms * 0.6) } : {}) });
      if (d === 0) sessions.push({ a: a + ms + 10 * MIN, b: a + ms + 25 * MIN, ms: 15 * MIN, keys: 0, tasks: 30, runs: 0, dev: null, in: '', lag: { n: 0, sum: 0, max: 0 }, pk: 0, pms: 0 }); // Read notes with letter buttons
      rounds.push({ t: a + 5 * MIN, kind: 'note', n: 20, ok: 14 + (d % 6), med: 1800 });
      if (m > 50) lessons.push({ t: a + 30 * MIN, n: 24 - d, blocks: [], min: 20 });
    }
    localStorage.setItem('piano.data.v1', JSON.stringify({ v: 1, items: {}, rounds, log: [], sessions, lessons }));
  });
  const page = framed(await ctx.newPage());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL);
  await page.waitForTimeout(500);
  return { ctx, page, errors };
};
const shot = async (page, n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${W}.png` }); };

// Piano / app time: in the sheet Your data (the ⋯ of Progress)
const splitOf = async (page) => { await page.click('[data-act=sheet][data-v=progmore]'); const t = await page.textContent('.ptsplit'); await page.click('#sheet .ms-h .ib'); return t; };
// A. new user: nothing counted, then two key presses 1.5 s apart count as played time
{
  const { ctx, page, errors } = await mk(false);
  await page.click('[data-go=progress]:visible');
  await page.waitForSelector('.tnote'); ok((await page.textContent('.scroll')).includes('Play something'), 'empty Progress explains where the time comes from');
  await shot(page, 'p0-empty');
  await page.click('[data-go=play]:visible');
  await page.evaluate(() => __fake.on(60)); await page.waitForTimeout(120); await page.evaluate(() => __fake.off(60));
  await page.waitForTimeout(1500);
  await page.evaluate(() => __fake.on(62)); await page.waitForTimeout(120); await page.evaluate(() => __fake.off(62));
  await page.click('[data-go=progress]:visible');
  ok((await page.textContent('#ptTotal')).trim() === '<1 min', 'two key presses 1.6 s apart: total is "<1 min"');
  ok((await page.textContent('.scroll')).includes('Today ·'), 'today is listed');
  ok((await page.$$eval('.dbars .db', (a) => a.length)) === 14, 'bar chart has 14 days');
  let s = await page.evaluate(() => __piano.data().sessions);
  ok(s.length === 1 && s[0].ms >= 1500 && s[0].keys === 2, 'one session with 2 keys and about 1.6 s of active time');
  ok(s[0].pk === 2 && s[0].pms >= 1500 && s[0].pms <= s[0].ms, 'piano keys: 2, piano time ' + s[0].pms + ' ms');
  // on-screen keys and taps add app time, never piano time
  const pms0 = s[0].pms;
  await page.click('[data-go=play]:visible');
  const key = await page.waitForSelector('#kbw rect.wk[data-m]', { timeout: 3000 }).catch(() => null);
  const k0 = (await page.evaluate(() => __piano.data().sessions[0].keys));
  if (key) { const bx = await key.boundingBox(); await page.mouse.click(bx.x + bx.width / 2, bx.y + bx.height - 8); }
  await page.waitForTimeout(1200);
  await page.click('[data-go=progress]:visible');
  s = await page.evaluate(() => __piano.data().sessions);
  ok(s[0].pms === pms0 && s[0].pk === 2 && (!key || s[0].keys > k0) && s[0].ms > pms0 + 1000, 'taps and on-screen keys: app time grows, piano time stays (' + s[0].pms + ' of ' + s[0].ms + ' ms)' + (key ? '' : ' [no on-screen key found, taps only]'));
  ok(/Piano .* app only/.test(await splitOf(page)), 'Your data splits piano and app time');
  // the app goes to the background: the time until his next input is not counted (0.35.0)
  const away = async (h) => page.evaluate((h) => { Object.defineProperty(document, 'hidden', { value: h, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, h);
  await away(true);
  ok(await page.evaluate(() => { const l = __piano.data().sessions; return l[l.length - 1].w === 1; }), 'background marks the session: the gap is not counted');
  const ms1 = await page.evaluate(() => { const l = __piano.data().sessions; return l[l.length - 1].ms; });
  await page.waitForTimeout(1500);
  await away(false);
  await page.evaluate(() => __fake.on(64)); await page.waitForTimeout(80); await page.evaluate(() => __fake.off(64));
  const l2 = await page.evaluate(() => { const l = __piano.data().sessions; return l[l.length - 1]; });
  ok(l2.ms === ms1 && !l2.w, 'back from the background: the 1.5 s away added nothing (' + ms1 + ' -> ' + l2.ms + ')');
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
  ok(/^since .+\. \d+ days? in a row.*, .+ a day this week\.$/.test((await page.textContent('.ptweek')).trim()), 'one line: since, days in a row, a day this week: ' + await page.textContent('.ptweek'));
  const rows = await page.$$eval('.pdays .dayrow .t', (a) => a.map((x) => x.textContent.trim()));
  ok(rows[0].startsWith('Today ·') && rows[1].startsWith('Yesterday ·'), 'newest day first: ' + rows.slice(0, 3).join(' | '));
  const dayRows = (await page.$$('.pdays .dayrow')).length;
  ok(dayRows === 14, 'days list shows 14 days first (' + dayRows + ')');
  ok((await page.textContent('[data-act=days-all]')).startsWith('Show all'), 'button offers all days');
  const meta = await page.textContent('.pdays .dayrow .meta');
  ok(/\d+ tasks? · \d+%/.test(meta), 'day row has tasks and accuracy: ' + meta);
  const pt = await splitOf(page);
  ok(exp.pianoMs > 0 && exp.splitMs > exp.pianoMs && exp.totalMs === exp.splitMs && exp.oldMs > 0, 'report: piano ' + exp.pianoMs + ' (old ' + exp.oldMs + '), split ' + exp.splitMs + ', total ' + exp.totalMs);
  ok(pt.includes('Piano') && pt.includes('app only') && !pt.includes('not split'), 'Your data: piano, app only; old unsplit time counts as piano (0.35.0)');
  ok((await page.$$('.dbars .sp')).length >= 10 && (await page.$$('.dbars .su')).length === 0 && (await page.$$('.dbars .sa')).length >= 3, 'bars show piano and app parts, no not-split part');
  ok(await page.$$eval('.dbars .db:not(.now) .sp', (a) => new Set(a.map((x) => getComputedStyle(x).backgroundColor)).size === 1) && await page.$eval('.dbars .db.now .sp', (x) => getComputedStyle(x).backgroundColor !== getComputedStyle(document.querySelector('.dbars .db:not(.now) .sp')).backgroundColor), 'bars: grey, copper only today');
  ok(/piano \d+ min · app \d+ min/.test(meta), 'today row has piano and app time: ' + meta);
  await shot(page, 'p1-progress-top');
  await page.click('[data-act=days-all]');
  const all = (await page.$$('.pdays .dayrow')).length;
  ok(all === exp.days.length && all > 14, 'show all: ' + all + ' days');
  ok((await page.textContent('[data-act=days-all]')).startsWith('Show last 14'), 'button toggles back');
  await shot(page, 'p2-progress-all');
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'no sideways scroll');
  // the older blocks of Progress are still there, in its menu under Answers and rounds
  await progMore(page, 'progans');
  const txt = await page.textContent('#sheet');
  ok(['First try on your own · 7 days', 'Median time', 'Rounds', 'Notes · mastery', 'Coverage', 'Weak points', 'History'].every((x) => txt.includes(x)), 'earlier Progress blocks unchanged');
  // export carries the same days with answers and lessons
  const ex = await page.evaluate(() => JSON.parse(__piano.E.fullStatsJSON(__piano.data(), { tzMin: (t) => new Date(t).getTimezoneOffset() })));
  ok(ex.days.length === exp.days.length && ex.days[0].day < ex.days[ex.days.length - 1].day && 'n' in ex.days[0] && 'lessons' in ex.days[0], 'export days: same list, oldest first, with n, ok, lessons');
    ok(ex.time && ex.time.pianoMs === exp.pianoMs && ex.time.splitMs >= exp.splitMs && 'pianoMs' in ex.days[0] && ex.fields.time, 'export: time block and per-day piano time');
  ok(errors.length === 0, 'no page errors (B) ' + errors.join('|'));
  await ctx.close();
}
// C. old data with no sessions: yesterday's time is estimated from saved answers and song runs, once
{
  const { ctx, page, errors } = await mk('legacy');
  await page.click('[data-go=progress]:visible');
  await page.waitForSelector('.pdays .dayrow', { timeout: 5000 });
  const rows = await page.$$eval('.pdays', (a) => [...a[0].querySelectorAll('.dayrow')].map((r) => [r.querySelector('.t').textContent.trim(), r.querySelector('.meta').textContent.trim(), r.querySelector('.dtime').textContent.trim()]));
  const y = rows.find((r) => r[0].startsWith('Yesterday'));
  ok(y && y[2].startsWith('~') && /\d+ h|\d+ min/.test(y[2]), 'yesterday has an estimated time: ' + JSON.stringify(y));
  ok(y && /300 tasks/.test(y[1]) && /%/.test(y[1]) && /6 finished song tries/.test(y[1]) && !/Keys only/.test(y[1]), 'yesterday row shows tasks, accuracy and song runs: ' + (y && y[1]));
  await shot(page, 'p3-legacy-estimate');
  const leg = await splitOf(page);
  ok(leg.includes('estimate'), 'Your data says part of it is an estimate');
  ok(leg.includes('~ = before time was measured'), 'the ~ is explained');
  const st = await page.evaluate(() => { const d = __piano.data(); return { est: d.est, n: d.sessions.filter((s) => s.est).length, saved: JSON.parse(localStorage.getItem('piano.data.v1')).est }; });
  ok(st.est === 1 && st.n >= 1 && st.saved === 1, 'estimated sessions are stored once: ' + JSON.stringify(st));
  await page.reload(); await page.waitForTimeout(400);
  const n2 = await page.evaluate(() => __piano.data().sessions.filter((s) => s.est).length);
  ok(n2 === st.n, 'a reload does not add them again');
  ok(errors.length === 0, 'no page errors (C) ' + errors.join('|'));
  await ctx.close();
}
// D. taps count in any mode: moving through screens, no key and no answer
{
  const { ctx, page, errors } = await mk(false);
  await page.click('[data-go=songs]:visible'); await page.waitForTimeout(1500);
  await page.click('[data-go=practice]:visible'); await page.waitForTimeout(1500);
  await page.click('[data-go=progress]:visible');
  ok((await page.textContent('#ptTotal')).trim() === '<1 min', 'taps alone count as time');
  ok((await page.textContent('.scroll')).includes('No exercises'), 'a day with taps only says so, not "Keys only"');
  ok(errors.length === 0, 'no page errors (D) ' + errors.join('|'));
  await ctx.close();
}
// E. schema 2 (0.16.0): version 1 data is copied once to piano.data.v1.pre2, migrated, and Progress shows the first-try share on your own
{
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true, timezoneId: 'America/New_York' });
  await ctx.addInitScript(fakeMidi);
  await ctx.addInitScript(() => {
    if (localStorage.getItem('piano.data.v1')) return;
    localStorage.setItem('piano.settings', JSON.stringify({ theme: 'graphite', round: 10 }));
    // synthetic, same shape as a 0.12.0 export: E♭ answered 8 times, 6 of them a retry or a repeat of the task before
    const now = Date.now() - 3600000, log = [], e = (i, o) => ({ t: now + i * 4000, kind: 'chord', key: 'chord:major:E♭', mode: 'practice', exp: [[3, 7, 10]], exact: 0, ms: 3000, errs: 0, hints: 0, listens: 0, again: 0, t1: 900, skip: 0, first: 1, wrong: [], keys: [], ...o });
    log.push(e(0, { errs: 1, first: 0 }), e(1, { key: 'chord:major:C' }), e(2, { key: 'chord:major:F' }), e(3, { again: 1 }), e(4, {}), e(5, { errs: 2, first: 0 }), e(6, { key: 'chord:major:G' }), e(7, { again: 1 }), e(8, {}), e(9, { key: 'chord:minor:A' }), e(10, { errs: 1, first: 0 }), e(11, {}));
    const items = {};
    for (const a of log) { const s = items[a.key] || (items[a.key] = { n: 0, first: 0, err: 0, hints: 0, streak: 0, avg: 3000, last: 0, box: 1, conf: {} }); s.n++; s.first += a.first; s.err += a.errs; s.last = a.t; }
    const raw = JSON.stringify({ v: 1, items, rounds: [{ t: now + 60000, kind: 'chord', n: 10, ok: 8, med: 3000 }], log, sessions: [], lessons: [{ t: now + 70000, n: 2, min: 20, extra: true, passed: false, done: true, ms: 600000, blocks: [] }], est: 1 });
    localStorage.setItem('piano.data.v1', raw);
  });
  const page = framed(await ctx.newPage());
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL);
  await page.waitForTimeout(500);
  const st = await page.evaluate(() => ({ cur: JSON.parse(localStorage.getItem('piano.data.v1')), bak: localStorage.getItem('piano.data.v1.pre2') }));
  const bk = JSON.parse(st.bak || 'null');
  ok(st.cur.v === 2 && bk && bk.v === 1 && bk.log.length === 12 && !bk.log.some((a) => a.dep) && !bk.items['chord:major:E♭'].ind, 'version 1 text copied untouched to the backup key, data stored as version 2');
  const eb = st.cur.items['chord:major:E♭'];
  ok(eb.n === 8 && eb.first === 5 && eb.ind.n === 2 && eb.ind.first === 0, 'E♭: legacy 5 of 8 kept, on your own 0 of 2: ' + JSON.stringify(eb.ind));
  ok(st.cur.lessons[0].course === 1 && st.cur.lessons[0].extra === true, 'old lesson record: course 1, extra kept');
  await page.click('[data-go=progress]:visible');
  await page.waitForTimeout(200);
  await progMore(page, 'progans');
  const kpi = (await page.textContent('#indAcc')).trim(), txt = await page.textContent('#sheet');
  ok(kpi === '67%' && /4 of 6 tasks · 6 retries, repeats and hinted tasks not counted/.test(txt), 'Progress: first try on your own ' + kpi + ' (all answers would say 75 %)');
  ok(/0 of 2 first try on your own/.test(txt), 'weak points show the share on your own');
  await shot(page, 'p4-schema2');
  await page.reload(); await page.waitForTimeout(400);
  const again = await page.evaluate(() => localStorage.getItem('piano.data.v1'));
  ok(JSON.parse(again).mig.length === 1, 'a reload does not migrate again');
  ok(!errors.length, 'no page errors: ' + errors.join(' | '));
  await ctx.close();
}
await browser.close();
console.log(fails ? fails + ' FAILED' : 'ALL PASS');
process.exit(fails ? 1 : 0);
