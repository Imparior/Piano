// The function check of 0.107.2 (2026-12-31): a paused Today lesson must not switch anything off in his own playing,
// "Practice" after Perform opens Learn with notes, Join hands stands beside the notes, "Your fingering" names the
// right bar, Free play survives a replug, Android back to Today leaves Flow.
// Run: python3 -m http.server 8123 & node e2e/funcs1231.mjs
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 882, height: 800 }, hasTouch: true, serviceWorkers: 'block' });
await ctx.addInitScript(() => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map(), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  const ev = (a, m, v) => input.onmidimessage && input.onmidimessage({ data: [a, m, v], timeStamp: performance.now() });
  const plug = (on) => { input.state = on ? 'connected' : 'disconnected'; if (on) access.inputs.set('in1', input); else access.inputs.delete('in1'); access.onstatechange && access.onstatechange({ port: input }); };
  window.__fake = { on: (m) => ev(0x90, m, 80), off: (m) => ev(0x80, m, 0), plug };
});
const page = framed(await ctx.newPage()), errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const sleep = (ms) => page.waitForTimeout(ms);
const url = process.env.URL || 'http://localhost:8123/';
await page.goto(url); await sleep(400);
await page.click('[data-go=connect]:visible'); await page.click('[data-act=midi-connect]'); await sleep(200);
const P = (fn, arg) => page.evaluate(fn, arg);
const back = () => P(() => history.back());
const openSong = async ({ mode, ...o }) => { await P(([mode, o]) => { window.__piano.cfg().song.mode = mode; window.__piano.openSong('shchedryk', null, null, o); }, [mode, o]); await sleep(500); }; // no overrides: his own screen
const tabs = () => P(() => [...document.querySelectorAll('#modeSeg button')].map((b) => b.textContent.trim()));
const text = (sel) => P((s) => (document.querySelector(s) || {}).textContent || '', sel);
const options = () => P(async () => { const { plateSet } = await import('./js/app/screens.js'); plateSet('fsetup', true); window.__piano.paintSong(); });
const closeOptions = () => P(async () => (await import('./js/app/screens.js')).plateSet('fsetup', false));
const free = () => P(async () => {
  const s = window.__piano.state().sp, m = (f) => import('./js/app/' + f);
  return { rt: (await m('rtstage.js')).rtOn(s), pedal: (await m('pedalui.js')).pedalShows(s), lhm: (await m('lhmemory.js')).lhmOk(),
    auto: (await m('recording.js')).autoPlay(), join: !!(await m('joinhands.js')).joinInfo() };
});
const lessonPause = async () => {
  await P(() => window.__piano.show('home')); await sleep(200);
  await P(() => window.__piano.sesStart()); await sleep(800);
  await page.click('[data-act=les][data-v=leave]:visible'); await sleep(400);
};
const playSteps = async (wrong = []) => { // plays the run on screen; step numbers in `wrong` get a wrong key first
  await sleep(600);
  for (let k = 0; k < 120; k++) {
    const q = await P(() => { const s = window.__piano.state().sp; return { rs: s.rs, idx: s.idx, ids: s.steps[s.idx] ? s.steps[s.idx].ids : [] }; });
    if (!q.ids.length || q.rs === 'done') break;
    if (wrong.includes(k)) { await P(() => __fake.on(61)); await sleep(30); await P(() => __fake.off(61)); await sleep(60); }
    await P((a) => a.forEach((m) => __fake.on(m)), q.ids); await sleep(40);
    await P((a) => a.forEach((m) => __fake.off(m)), q.ids); await sleep(130);
  }
  await sleep(900);
};

// --- 1. his own playing with no lesson, then the same with a paused one
const look = async () => {
  await openSong({ mode: 'notes', from: 16, to: 18 }); const learn = { tabs: await tabs(), ...(await free()) };
  await openSong({ mode: 'rhythm', from: 16, to: 18 }); const rhythm = await free();
  await openSong({ mode: 'perf', from: 16, to: 18 }); const perf = await free();
  return { flow: learn.tabs.includes('Flow'), join: learn.join, lhm: learn.lhm, along: rhythm.rt, auto: perf.auto };
};
await P(() => { window.__piano.cfg().song.pedal = true; });
const alone = await look();
await lessonPause();
ok(await P(() => { const s = window.__piano.state(); return s.ses.on && s.screen === 'home'; }), '1: the Today lesson is paused');
const paused = await look();
ok(alone.flow && alone.join && alone.lhm && alone.along, '1: without a lesson Flow, Join hands, LH memory and the Rhythm stages are on ' + JSON.stringify(alone));
for (const k of ['flow', 'join', 'lhm', 'along', 'auto']) ok(paused[k] === alone[k], `1: paused lesson keeps ${k} as without it (${alone[k]} → ${paused[k]})`);
await openSong({ mode: 'notes', from: 16, to: 18 });
await options();
ok(/Join hands/.test(await text('#joinw')), '1: Options offers Join hands during a paused lesson');
await closeOptions();
ok((await free()).pedal, '1: pedal marks are drawn during a paused lesson');
const last = () => P(() => { const l = window.__piano.prog().log; return l[l.length - 1] || {}; });
await openSong({ mode: 'notes', from: 16, to: 18 }); await playSteps();
ok((await last()).src !== 'lesson', '1: his own run is not logged as a lesson run: ' + (await last()).src);
await page.reload(); await sleep(600); // the paused lesson ends here
await page.click('[data-go=connect]:visible').catch(() => {});
await P(() => window.__piano.show('connect')); await page.click('[data-act=midi-connect]').catch(() => {}); await sleep(300);
await P(() => window.__piano.sesEnd(false)); await P(() => window.__piano.show('home'));

// --- 2. "Practice" next to a mistake after Perform
await openSong({ mode: 'perf', from: 16, to: 20 });
await page.locator('[data-act=song-start]:visible').first().click();
await playSteps([2, 3, 9]);
await page.waitForFunction(() => window.__piano.state().sp.rs !== 'run', null, { timeout: 30000 }).catch(() => {});
await sleep(500);
const mgo = page.locator('[data-act=sg][data-x=mgo]');
ok(await mgo.count() > 0, '2: the Perform result lists a mistake with Practice: ' + (await P(() => window.__piano.state().sp.rs)));
if (await mgo.count()) await mgo.first().evaluate((b) => b.click());
await sleep(600);
const m = await P(() => ({ mode: window.__piano.cfg().song.mode, from: window.__piano.state().sp.from }));
ok(m.mode === 'notes', '2: Practice after Perform opens Learn with notes, not From memory: ' + JSON.stringify(m));

// --- 3. Join hands: the step and the count beside the notes, the plate closes on the pick
await openSong({ mode: 'notes', from: 16, to: 18 });
await options();
await page.locator('[data-act=jn-open]:visible').first().click(); await sleep(200);
await page.locator('[data-act=jn-pick]:visible').first().click(); await sleep(500);
const jn = await P(() => ({ plate: !!document.querySelector('#fsetup.open'), bar: (document.querySelector('#drillbox') || {}).textContent || '' }));
ok(!jn.plate, '3: picking a Join hands step closes Options');
ok(/clean 0 of 2/.test(jn.bar), '3: the count stands above the notes: ' + jn.bar.trim().slice(0, 90));
await playSteps();
ok(/clean 1 of 2/.test(await text('#drillbox')), '3: the count there moves with a clean try: ' + (await text('#drillbox')).trim().slice(0, 90));

// --- 4. "Your fingering" names the bar the finger was changed in
const rows = await P(async () => {
  const E = window.__piano.E, s = window.__piano.allSongs().find((x) => x.id === 'shchedryk'), bs = E.bars(s);
  const pick = (i) => s.notes.find((n) => n.t >= bs[i].t - 1e-6);
  for (const i of [16, 40]) pick(i).pf = 3;
  const { vSong } = {}; // the list is built by the song screen
  const { fingerRows } = await import('./js/app/songscreen.js');
  const r = fingerRows(s).map((x) => x.title.split(',')[0] + '/' + x.bar);
  for (const i of [16, 40]) delete pick(i).pf;
  return r;
});
ok(rows.join() === 'Bar 17/16,Bar 41/40', '4: the fingering list names bars 17 and 41: ' + rows.join());

// --- 5. Free play through a replug
const before = errors.length;
await P(() => window.__piano.show('play')); await sleep(300);
await P(() => __fake.plug(false)); await sleep(300);
const off = await text('#pconn');
await P(() => __fake.plug(true)); await sleep(300);
ok(errors.length === before, '5: no error on unplug and plug in: ' + errors.slice(before).join(' | '));
ok(/No piano/.test(off) && /FP-10/.test(await text('#pconn')), `5: Connection follows the piano: "${off}" then "${await text('#pconn')}"`);

// --- 6. Android back from Flow to Today
await P(() => window.__piano.go('home')); await sleep(400);
await openSong({ mode: 'notes', from: 0, to: 4 });
await page.locator('#modeSeg button:has-text("Flow")').click(); await sleep(400);
ok(await P(() => window.__piano.cfg().flow.on === true), '6: Flow is on');
await back(); await sleep(600);
ok(await P(() => window.__piano.state().screen !== 'song' && window.__piano.cfg().flow.on !== true), '6: back to Today turns Flow off: ' + (await P(() => window.__piano.state().screen + ' ' + window.__piano.cfg().flow.on)));

ok(!errors.length, 'no page errors ' + errors.join(' | '));
await browser.close();
process.exit(fails ? 1 : 0);
