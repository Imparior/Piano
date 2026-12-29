// Rhythm Trainer stage W2-D (0.67.0): the stage chips, the rhythm lane under the staff, Listen / See / Tap. Shchedryk bars 9-12,
// both hands, fake MIDI keys with exact time stamps. Fold landscape 840x727 in the play frame (SHOTS=dir saves screens).
// Run: python3 -m http.server 8123 & node e2e/rtlane.mjs
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const W = +(process.env.W || 840), H = +(process.env.H || 727), SHOTS = process.env.SHOTS || '';
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };

const fakeMidi = () => {
  window.__pianoFrame = true;
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map(), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  navigator.permissions.query = async () => ({ state: 'granted' });
  window.__fake = {
    on: (m, v = 80, t) => input.onmidimessage && input.onmidimessage({ data: [0x90, m, v], timeStamp: t ?? performance.now() }),
    off: (m, t) => input.onmidimessage && input.onmidimessage({ data: [0x80, m, 0], timeStamp: t ?? performance.now() }),
  };
  window.__starts = [];
  const AC = window.AudioContext, mk = AC.prototype.createOscillator;
  AC.prototype.createOscillator = function () { const o = mk.call(this), st = o.start.bind(o); o.start = (t = 0) => { window.__starts.push({ t, f: o.frequency.value }); return st(t); }; return o; };
};

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
await ctx.addInitScript(fakeMidi);
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(URL + '#/songs');
await page.waitForTimeout(600);
const sleep = (ms) => page.waitForTimeout(ms);
const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${n}-${W}.png` }); };
const ev = (f, a) => page.evaluate(f, a);

// open bars 9-12 both hands in Rhythm at 120 bpm (a bar of 3/4 = 1.5 s)
await ev(() => { const c = window.__piano.cfg(); c.song.mode = 'rhythm'; c.song.rst = {}; c.metro.sub = 'auto'; window.__piano.openSong('shchedryk', 0, 'B'); window.__piano.setRange(8, 12); });
await sleep(200);
await ev(() => { const P = window.__piano.state().sp; P.song.bpm && (window.__piano.cfg().song.tempo[P.song.base || P.song.id] = (120 * 100) / P.song.bpm); window.__piano.rt.setRst('guided'); });
await sleep(300);

// 1. chips: six, Guided on by default, a dot on Listen (nothing heard yet), the lane under the staff
let st = await ev(() => ({ chips: [...document.querySelectorAll('#rtchips .rtc')].map((b) => b.textContent.replace(/^\d/, '')), on: document.querySelector('#rtchips .rtc.on')?.dataset.v, sug: document.querySelector('#rtchips .rtc.sug')?.dataset.v, lane: !!document.querySelector('#tl svg.staff .lanes') && document.getElementById('rtlane').hidden, start: document.getElementById('runBtn').dataset.act }));
ok(st.chips.join() === 'Listen,See,Tap,Along,With click,Alone', 'six stage chips: ' + st.chips.join(' '));
ok(st.on === 'guided' && st.start === 'song-start', 'Guided is the default and its Start is the old Rhythm run');
ok(st.sug === 'listen', 'the dot suggests Listen first (' + st.sug + ')');
ok(st.lane, 'the one lane is in the staff in With click (0.105.0)');
const inStaff = () => ev(() => { const q = [...document.querySelectorAll('#tl .lb')]; return { n: q.length, cur: q.filter((g) => g.classList.contains('cur')).length, ok: q.filter((g) => g.classList.contains('ok')).length, miss: q.filter((g) => g.classList.contains('miss')).length, slip: q.filter((g) => g.classList.contains('slip')).map((g) => g.textContent).join(), counts: [...document.querySelectorAll('#tl .lct')].map((t) => t.textContent), now: [...document.querySelectorAll('#tl .lct.now')].map((t) => t.textContent), col: [...document.querySelectorAll('#tl .fcur')].filter((c) => c.getAttribute('visibility') === 'visible').length }; });
st = await inStaff();
ok(st.n === 16, 'one block per onset of both hands: ' + st.n);
ok(st.cur === 1 && st.col === 1, 'the first block and its column are copper before the start');
ok(st.counts.filter((t) => t === '1').length === 4 && st.counts.slice(0, 4).join(' ') === '1 2 and 3', 'the count under the notes: ' + st.counts.join(' '));
// the Timeline view keeps the lane with both hands below it
await page.click('#viewSeg [data-v=tl]');
await sleep(250);
st = await ev(() => { const svg = document.querySelector('#rtlane svg.lane'); return { bars: svg.querySelectorAll('.lbn').length, rh: svg.querySelectorAll('.lnb.rh').length, lh: svg.querySelectorAll('.lnb.lh').length, counts: [...svg.querySelectorAll('.lc')].slice(0, 6).map((t) => t.textContent).join(' ') }; });
ok(st.bars === 4, '4 bars on the lane');
ok(st.rh === 16 && st.lh >= 7, 'note bars: 16 right-hand, ' + st.lh + ' left-hand');
ok(st.counts === '1 & 2 & 3 &', 'count under the bar: ' + st.counts);
await page.click('#viewSeg [data-v=staff]');
await sleep(250);
await shot('d0-guided');

// 2. Listen: the app plays with the click and the count-in, round and round; the lane lights the notes, the count moves
await page.click('#rtchips .rtc[data-v=listen]');
await sleep(250);
st = await ev(() => ({ on: document.querySelector('#rtchips .rtc.on')?.dataset.v, saved: JSON.stringify(window.__piano.cfg().song.rst), btn: document.getElementById('runBtn').textContent, line: document.getElementById('sfb').textContent, more: document.getElementById('rtline').textContent }));
ok(st.on === 'listen' && /listen/.test(st.saved), 'Listen chip on and remembered for these bars ' + st.saved);
ok(st.btn === 'Listen' && /Listen once/.test(st.line) && /with the click and the count/.test(st.more), 'dock: Listen; line: ' + st.line.slice(0, 50));
// the trainer's dock keeps the metronome sheet (stage C); Volumes opens the same sheet
ok(await page.isVisible('.dock #tpb[data-act=mt-open]'), 'the tempo of the Listen dock opens the metronome sheet');
await page.click('#rtline [data-x=mix]');
await sleep(250);
st = await ev(() => ({ sheet: window.__piano.state().sheet, vols: document.querySelectorAll('#sheet [data-act=mt-vol]').length }));
ok(st.sheet === 'metro' && st.vols === 5, 'Volumes opens the metronome sheet with its 5 volume sliders (' + st.sheet + ', ' + st.vols + ')');
await ev(() => document.querySelector('#sheet .sheetbg').click());
await sleep(200);
ok(!(await ev(() => window.__piano.state().sheet)), 'the sheet closes');
await ev(() => { window.__starts.length = 0; });
await page.click('#runBtn');
await sleep(400);
st = await ev(() => { const P = window.__piano.state().sp; return { kind: P.rtJob && P.rtJob.kind, ub: P.rtJob && P.rtJob.ub, now: document.querySelectorAll('#tl .lct.now').length, btn: document.getElementById('runBtn').textContent, cin: P.rtJob && P.rtJob.J.ci.bars }; });
ok(st.kind === 'listen' && st.btn === 'Stop', 'Listen runs, the button says Stop');
ok(st.ub < 0 && !st.now && st.cin >= 1, 'count-in first, no count is lit yet: ' + st.ub);
await sleep(1900);
st = await ev(() => { const P = window.__piano.state().sp; return { playT: P.playT, cur: [...document.querySelectorAll('#tl .fcur')].filter((c) => c.getAttribute('visibility') === 'visible').length, lit: document.querySelectorAll('#tl .lb.cur').length, notes1: document.querySelectorAll('#tl .nt.lcur').length, cnt: [...document.querySelectorAll('#tl .lct.now')].map((t) => t.textContent).join(), clicks: window.__starts.filter((s) => s.f >= 1000).length, notes: window.__starts.filter((s) => s.f < 1000).length }; });
ok(st.playT != null && st.cur === 1, 'the cursor moves on the lane (beat ' + (st.playT && st.playT.toFixed(2)) + ')');
ok(st.lit === 1 && st.notes1 >= 1, 'the block and the notes that sound are copper: ' + st.lit + ', ' + st.notes1);
ok(/^(\d|and)$/.test(st.cnt), 'the count lights the beat sounding: ' + st.cnt);
ok(st.clicks >= 4 && st.notes >= 3, `clicks (${st.clicks}) and notes (${st.notes}) scheduled on the audio clock`);
await shot('d1-listen');
await sleep(6200); // past the end of the four bars: it goes round
st = await ev(() => { const P = window.__piano.state().sp; return { kind: P.rtJob && P.rtJob.kind, pass: P.rtJob && P.rtJob.J.seq.pass() }; });
ok(st.kind === 'listen' && st.pass >= 1, 'Listen loops (pass ' + st.pass + ')');
await page.click('#runBtn');
await sleep(150);
st = await ev(() => { const P = window.__piano.state().sp; return { job: !!P.rtJob, playT: P.playT, btn: document.getElementById('runBtn').textContent, run: window.__tr.current() }; });
ok(!st.job && st.playT == null && st.btn === 'Listen' && !st.run, 'Stop ends it: no job on the clock');
// right hand only: no left-hand notes are scheduled
await page.click('#rtline [data-x=lh][data-v=R]');
await sleep(150);
await ev(() => { window.__starts.length = 0; });
await page.click('#runBtn');
await sleep(2600);
st = await ev(() => ({ lows: window.__starts.filter((s) => s.f < 300).length, highs: window.__starts.filter((s) => s.f >= 300 && s.f < 1000).length, lh: window.__piano.state().sp.rtJob.lh }));
ok(st.lh === 'R' && st.lows === 0 && st.highs > 0, `Listen right hand: ${st.highs} right-hand notes, ${st.lows} left-hand`);
await page.click('#runBtn');
await page.click('#rtline [data-x=lh][data-v=B]');
await sleep(100);

// 3. See: the lane large, the staff away; a beat column plays one beat; a note bar plays that note; drag moves the cursor
await page.click('#rtchips .rtc[data-v=see]');
await sleep(300);
st = await ev(() => ({ big: document.getElementById('rtlane').classList.contains('big'), tl: getComputedStyle(document.getElementById('tl')).display, kb: getComputedStyle(document.getElementById('kbblk')).display, btn: document.getElementById('runBtn').textContent, h: document.querySelector('#rtlane svg.lane').getBoundingClientRect().height }));
ok(st.big && st.tl === 'none' && st.kb === 'none', 'See: the lane alone, no staff, no screen piano');
ok(st.btn === 'Play', 'See dock: Play');
ok(st.h > 200, 'See lane fills the stage (' + Math.round(st.h) + ' px)');
await shot('d2-see');
// a beat: bar 10, beat 2, tapped on the count strip under the lane (a tap on a note bar plays that note)
const geo = await ev(() => { const svg = document.querySelector('#rtlane svg.lane'), r = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal; const k = r.width / vb.width; const lnb = svg.querySelector('.lnb.rh[data-ln]'); const nr = lnb.getBoundingClientRect(); return { x: r.left, y: r.top, k, bw: 0, note: { x: nr.left + nr.width / 2, y: nr.top + nr.height / 2 } }; });
const pt = await ev(() => { const P = window.__piano.state().sp; const svg = document.querySelector('#rtlane svg.lane'); const r = svg.getBoundingClientRect(), k = r.width / svg.viewBox.baseVal.width; const lbn = [...svg.querySelectorAll('.lbn')]; const x10 = +lbn[1].getAttribute('x') - 3, x11 = +lbn[2].getAttribute('x') - 3; const bg = svg.querySelector('.lbeat').getBoundingClientRect(); return { x: r.left + (x10 + (x11 - x10) * 0.45) * k, y: bg.top + bg.height / 2, P: !!P }; });
await ev(() => { window.__starts.length = 0; });
await page.mouse.click(pt.x, pt.y);
await sleep(120);
st = await ev(() => { const P = window.__piano.state().sp; return { kind: P.rtJob && P.rtJob.kind, seek: P.rtSeek, until: P.rtJob && P.rtJob.until }; });
ok(st.kind === 'beat', 'tap a beat column: that beat plays (' + st.kind + ')');
ok(st.seek != null && Math.abs(st.seek - 28) < 1e-6, 'the cursor goes to that beat: bar 10 beat 2 (song beat ' + (st.seek && st.seek.toFixed(2)) + ')');
await sleep(900);
st = await ev(() => ({ job: !!window.__piano.state().sp.rtJob, clicks: window.__starts.filter((s) => s.f >= 1000).length, notes: window.__starts.filter((s) => s.f < 1000).length }));
ok(!st.job, 'one beat only: it stops by itself');
ok(st.clicks >= 1 && st.notes >= 1, `that beat: ${st.clicks} click(s), ${st.notes} note(s)`);
// a note bar: that note for its length
await ev(() => { window.__starts.length = 0; });
await page.mouse.click(geo.note.x, geo.note.y);
await sleep(120);
st = await ev(() => { const P = window.__piano.state().sp; return { kind: P.rtJob && P.rtJob.kind, only: P.rtJob && P.rtJob.only && P.rtJob.only.m, notes: window.__starts.filter((s) => s.f < 1000).length, clicks: window.__starts.filter((s) => s.f >= 1000).length }; });
ok(st.kind === 'note' && st.only && st.notes === 1 && st.clicks === 0, 'tap a note bar: only that note sounds (midi ' + st.only + ')');
await sleep(700);
// drag across the lane: the cursor follows
const seek0 = await ev(() => window.__piano.state().sp.rtSeek);
await page.mouse.move(pt.x, pt.y);
await page.mouse.down();
await page.mouse.move(pt.x + 60, pt.y, { steps: 4 });
await page.mouse.move(pt.x + 140, pt.y, { steps: 4 });
await page.mouse.up();
await sleep(100);
st = await ev(() => { const P = window.__piano.state().sp; return { seek: P.rtSeek, job: !!P.rtJob, cur: [...document.querySelectorAll('#rtlane .lcur')].filter((c) => c.getAttribute('visibility') === 'visible').length }; });
ok(st.seek > seek0 + 0.3 && !st.job && st.cur === 1, `drag moves the cursor (${seek0.toFixed(2)} → ${st.seek.toFixed(2)}), nothing plays`);
// Play from the cursor, Pause keeps where it was
await page.click('#runBtn');
await sleep(800);
st = await ev(() => { const P = window.__piano.state().sp; return { kind: P.rtJob && P.rtJob.kind, btn: document.getElementById('runBtn').textContent, b: P.rtJob && P.rtJob.beat }; });
ok(st.kind === 'see' && st.btn === 'Pause' && st.b > seek0, 'Play from the cursor (beat ' + (st.b && st.b.toFixed(2)) + '), button Pause');
await page.click('#runBtn');
await sleep(100);
st = await ev(() => { const P = window.__piano.state().sp; return { job: !!P.rtJob, seek: P.rtSeek, btn: document.getElementById('runBtn').textContent }; });
ok(!st.job && st.seek > seek0 && st.btn === 'Play', 'Pause stops and keeps the cursor (' + st.seek.toFixed(2) + ')');

// 4. Tap: any one key in the rhythm of both hands. Exact taps → all on time, judged by rjudge (pitch ignored)
await page.click('#rtchips .rtc[data-v=tap]');
await sleep(250);
st = await ev(() => ({ pad: !!document.getElementById('rtpad'), modes: [...document.querySelectorAll('#rtline [data-x=tm]')].map((b) => b.textContent).join(','), on: document.querySelector('#rtline [data-x=tm][aria-pressed=true]')?.dataset.v, kb: getComputedStyle(document.getElementById('kbblk')).display }));
ok(st.pad && st.modes === 'Beats,Right rhythm,Left rhythm,Both' && st.on === 'both', 'Tap: pad and modes ' + st.modes + ' (on ' + st.on + ')');
await shot('d3-tap');
// (functions cannot cross into the page: the shifts are given as arrays)
const tapPlan = async (shifts, extra = []) => {
  await page.click('#runBtn');
  await sleep(80);
  const plan = await ev(() => { const P = window.__piano.state().sp, R = P.rtJob; return { at: R.targets.map((t) => R.J.perf(R.J.map.timeOf(t - R.b0)) + R.lat), n: R.targets.length, end: R.J.perf(R.J.map.timeOf(R.end - R.b0)) }; });
  await ev(({ at, shifts, extra }) => {
    at.forEach((t, i) => {
      const s = shifts[i];
      if (s === null || s === undefined) return;
      const when = t + s, pitch = 40 + (i % 30);
      setTimeout(() => { window.__fake.on(pitch, 80, when); window.__fake.off(pitch, when + 120); }, Math.max(0, when - performance.now() + 2));
      if (extra.includes(i)) setTimeout(() => window.__fake.on(70, 80, when + 250), Math.max(0, when + 250 - performance.now() + 2));
    });
  }, { at: plan.at, shifts, extra });
  await sleep(Math.max(0, plan.end - (await ev(() => performance.now()))) + 1100);
  return plan;
};
let plan = await tapPlan(Array(40).fill(0));
st = await ev(() => { const P = window.__piano.state().sp, r = P.rtTap && P.rtTap.res; return { job: !!P.rtJob, n: r && r.numbers.rhy.total, on: r && r.numbers.rhy.on, pass: r && r.passRhythm, fb: document.getElementById('sfb').textContent, marks: document.querySelectorAll('#tl .lb.ok').length, nxt: document.getElementById('nxd').textContent, run: document.getElementById('runBtn').textContent}; });
ok(!st.job && st.n === plan.n && plan.n === 16, 'Both: ' + plan.n + ' onsets to tap in bars 9-12 (chords are one)');
ok(st.on === st.n && st.pass, `exact taps with changing keys: ${st.on}/${st.n} on time, pass`);
ok(/16 of 16 in time/.test(st.fb) && /right on the click/.test(st.fb) && st.nxt === 'Next: Along' && st.run === 'Again', 'result line: ' + st.fb + ' [' + st.nxt + ', ' + st.run + ']');
ok(st.marks === 16, st.marks + ' green blocks');
st = await ev(() => { const s = document.querySelector('#rtchips .rtc.sug'); return s && s.dataset.v; });
ok(st === 'along', 'after a clean Tap run the dot moves to Along (' + st + ')');
await shot('d4-tap-done');
// one late move: from onset 9 on everything 300 ms late = ONE slip, not 8 late taps
const sh = Array(16).fill(0).map((_, i) => (i >= 9 ? 300 : 0));
plan = await tapPlan(sh);
st = await ev(() => { const P = window.__piano.state().sp, r = P.rtTap.res; return { hitches: r.numbers.hitches, on: r.numbers.rhy.on, fb: document.getElementById('sfb').textContent, slip: [...document.querySelectorAll('#tl .lb.slip')].map((t) => t.dataset.b + ' ' + t.getAttribute('aria-label')).join() }; });
ok(st.hitches === 1, 'a late move counts once: ' + st.hitches + ' slip, ' + st.on + ' on time');
ok(/one slip/.test(st.fb) && /^9 \+0\.3 s$/.test(st.slip), 'line and lane name the slip: ' + st.slip + ' · ' + st.fb.slice(0, 150));
// two not tapped, one extra key
const sh2 = Array(16).fill(0); sh2[4] = null; sh2[11] = null;
plan = await tapPlan(sh2, [0]);
st = await ev(() => { const P = window.__piano.state().sp, r = P.rtTap.res; return { miss: r.numbers.rhy.total - r.numbers.rhy.played, extra: r.extraN, fb: document.getElementById('sfb').textContent, x: document.querySelectorAll('#tl .lb.miss').length }; });
ok(st.miss === 2 && st.x === 2, `2 onsets not tapped, 2 red blocks (${st.miss}, ${st.x})`);
ok(st.extra === 1 && /2 not tapped, 1 extra/.test(st.fb), 'extra key counted: ' + st.fb.slice(0, 80));
// Beats mode: every click of the four bars of 3/4
await page.click('#rtline [data-x=tm][data-v=beats]');
await sleep(150);
plan = await tapPlan(Array(40).fill(-20));
st = await ev(() => { const P = window.__piano.state().sp, r = P.rtTap.res; return { n: r.numbers.rhy.total, on: r.numbers.rhy.on, d: r.dMed, fb: document.getElementById('sfb').textContent }; });
ok(st.n === 12 && st.on === 12, 'Beats: 12 clicks to tap, ' + st.on + ' on time');
ok(st.d < -10 && /ms early/.test(st.fb), 'tendency against the click: ' + st.d + ' ms, ' + st.fb.slice(0, 70));
await page.click('#rtline [data-x=tm][data-v=both]');
// the pad (no piano): a tap on the pad while no run starts one
await page.tap('#rtpad');
await sleep(100);
st = await ev(() => { const P = window.__piano.state().sp; return P.rtJob && P.rtJob.kind; });
ok(st === 'tap', 'the pad starts a Tap run');
await page.click('#runBtn');
await sleep(150);
const dataKeys = await ev(() => { try { const all = Object.keys(localStorage); const k = all.find((x) => /data/.test(x) && (localStorage.getItem(x) || '').includes('"rtap"')); const d = JSON.parse(localStorage.getItem(k)); return { k, n: d.rtap.length, rt: Object.keys(d.rt) }; } catch (e) { return { err: e.message }; } });
ok(dataKeys.n >= 4 && dataKeys.rt.some((k) => /:8-12:B$/.test(k)), 'Tap runs are kept (' + JSON.stringify(dataKeys) + ')');

// 5. Guided: the old Rhythm run, the lane cursor follows its line
await page.click('#rtchips .rtc[data-v=guided]');
await sleep(250);
await ev(() => { window.__piano.cfg().song.metro = true; });
await page.click('#runBtn');
await sleep(1900);
st = await ev(() => { const P = window.__piano.state().sp; return { rs: P.rs, cur: [...document.querySelectorAll('#tl .fcur')].filter((c) => c.getAttribute('visibility') === 'visible').length, act: document.getElementById('runBtn').dataset.act }; });
ok(st.rs === 'run' && st.act === 'song-start', 'Guided Start is the Rhythm run (' + st.rs + ')');
ok(st.cur === 1, 'the copper column follows the run');
await page.click('#runBtn');
await sleep(150);

// 6. a lesson block opens on Guided whatever was chosen for those bars
await ev(() => { window.__piano.cfg().song.rst['shchedryk:8-12'] = 'tap'; window.__piano.openSong('shchedryk', 0, 'B', { mode: 'rhythm', from: 8, to: 12 }); });
await sleep(300);
st = await ev(() => document.querySelector('#rtchips .rtc.on')?.dataset.v);
ok(st === 'guided', 'a lesson block opens the trainer on Guided (' + st + ')');
await ev(() => { window.__piano.openSong('shchedryk', 0, 'B'); window.__piano.setRange(8, 12); });
await sleep(300);
st = await ev(() => document.querySelector('#rtchips .rtc.on')?.dataset.v);
ok(st === 'tap', 'free practice comes back to the stage remembered for the bars (' + st + ')');

// 7. other modes have no chips
await ev(() => { window.__piano.cfg().song.mode = 'notes'; window.__piano.openSong('shchedryk', 0, 'B'); });
await sleep(300);
st = await ev(() => ({ chips: !!document.getElementById('rtchips'), lane: !!document.getElementById('rtlane') }));
ok(!st.chips && !st.lane, 'Learn has no chips and no lane');

ok(!errors.length, 'no page errors ' + JSON.stringify(errors.slice(0, 3)));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
