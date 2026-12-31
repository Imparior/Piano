// js/app/drills.js: Rhythm and Keyboard drills (the Rhythm tab drill, piece patterns).. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import { SHCHEDRYK } from '../songs/shchedryk.js';
import * as DV from '../drillviews.js';
import { rcAct } from './rhythmcourse.js';
import { $, S, cfg, saveCfg, saveData, toast } from './store.js';
import { go, show } from './screens.js';
import { ST } from './state.js';
import { shBpm, shClose, shDone, shPause, shResume, shStart } from './shifts.js';
import { mvBpm, mvClose, mvDone, mvPause, mvResume, mvStart } from './moves.js';
import { kcClose, kcListen, kcShow, kcStart } from './keycourse.js';
import { cfBpm, cfClose, cfDone, cfPause, cfResume, cfStart } from './chfeel.js';
import { rp2Close, rp2Next, rp2Show, rp2Start } from './readpiano.js';
import { ckSkip, ckStart, ckStop } from './minutecheck.js';
import { courseInfo } from './staffcourse.js';
import { drillOf } from '../drillsview.js';
import { lhmSong } from './lhmemory.js';
import { latGuess, latMs } from './songcore.js';
import { audio, stopListen, tone } from './listen.js';
import { PM_NONE, PM_UNSURE, pm, pmFree, pmGo, pmGrid, touch } from './hub.js';
import { sesDrillDone, sesOwn } from './today.js';

/* ---------- Rhythm and Keyboard drills (redesign stage 5, mockup W1-F approved 2026-12-10) ---------- */
// Rhythm patterns, Shifts, Read notes on the piano, Notes one-minute check. Engines: patterns.js, shifts.js, read.js, feel.js.
// Screens: js/drillviews.js. Drill results go to data.log as { kind: 'drill', key: 'pat:<id>' | 'shift:<id>' } (skills.js reads them).
export function drillAct(a, v) {
  if (a && a.startsWith('rc-') && rcAct(a, v)) return true;
  switch (a) {
    case 'rp-pat': S.rpSel = S.rpSel || {}; S.rpSel[cfg.rhythm.src] = +v; show('practice'); return true;
    case 'rp-bpm': { const p = rpCur(); if (!p) return true; const pat = ST.data.pat || (ST.data.pat = {}); const s = pat[p.id] || (pat[p.id] = { bpm: E.PAT.START, n: 0, pass: 0, best: 0 }); s.bpm = Math.max(E.PAT.MIN, Math.min(E.PAT.MAX, (s.bpm || E.PAT.START) + +v)); s.pass = 0; saveData(); show('practice'); return true; }
    case 'rp-new': S.rpRnd = E.randomPattern(ST.data); show('practice'); return true;
    case 'rp-listen': { const p = rpCur(); if (p) rpListen(p, rpBpm(p)); return true; }
    case 'rp-start': { const p = rpCur(); if (p) rpStart(p); return true; }
    case 'rp-again': rpStart(S.rr ? S.rr.p : rpCur()); return true;
    case 'rp-nextpat': { const list = rpList(), i = list.findIndex((x) => x.id === S.rpSum.p.id); if (i >= 0 && list[i + 1]) { S.rpSel = S.rpSel || {}; S.rpSel[cfg.rhythm.src] = i + 1; rpStart(list[i + 1]); } else go('practice'); return true; }
    case 'rp-pause': rhyPause(); return true;
    case 'rp-close': rhyStop(); if (S.rr) S.rr.done = true; go('practice'); return true;
    case 'rp-back': S.ptab = 'rhythm'; go('practice'); return true;
    case 'sh-step': { const lad = E.shiftLadder(ST.data.shift); if (+v >= lad.open) toast('Opens after a round with at most 1 miss at ' + E.SHIFT.GOAL + ' bpm on step ' + lad.open); else { S.shiftSel = +v; show('practice'); } return true; }
    case 'sh-start': shStart(+v); return true;
    case 'sh-pause': shPause(); return true;
    case 'sh-bpm': shBpm(+v); return true;
    case 'sh-resume': shResume(); return true;
    case 'sh-end': if (S.sh.res.length) shDone(false); else shClose(); return true;
    case 'sh-close': shClose(); return true;
    case 'sh-back': S.ptab = 'notes'; go('practice'); return true;
    case 'mv-step': { const lad = E.moveLadder(ST.data.feel); if (+v >= lad.open) toast('Opens after a round with at most ' + E.MOVE.SLIP + ' miss at ' + E.MOVE.GOAL + ' bpm on step ' + lad.open); else { S.moveSel = +v; show('practice'); } return true; }
    case 'mv-start': mvStart(+v); return true;
    case 'mv-pause': mvPause(); return true;
    case 'mv-bpm': mvBpm(+v); return true;
    case 'mv-resume': mvResume(); return true;
    case 'mv-end': if (S.mv.res.length) mvDone(false); else mvClose(); return true;
    case 'mv-close': mvClose(); return true;
    case 'mv-back': S.ptab = 'notes'; go('practice'); return true;
    case 'kc-step': { const open = E.kcOpen(ST.data); if (!E.kcStepOpen(ST.data, +v)) toast('Opens when step ' + (open + 1) + ' is done'); else { S.kcSel = +v; show('practice'); } return true; }
    case 'kc-start': kcStart(+v); return true;
    case 'kc-show': kcShow(); return true;
    case 'kc-listen': kcListen(); return true;
    case 'kc-close': kcClose(); return true;
    case 'kc-back': S.ptab = 'notes'; S.kcSum = null; go('practice'); return true;
    case 'kc-feel': S.ptab = 'notes'; cfg.notes.mode = 'feel'; cfg.feel.kind = 'notes'; saveCfg(); go('practice'); return true;
    case 'cf-step': { const lad = E.chfLadder(ST.data); if (+v >= lad.open) toast(+v === E.CHF_STEPS.length - 1 && !E.chfChords(ST.data, +v) ? 'Opens when G7, Dm or Em is Practiced in Steps' : 'Opens after a round with at most ' + E.CHF.SLIP + ' miss at ' + E.CHF.GOAL + ' bpm on step ' + lad.open); else { S.chfSel = +v; show('practice'); } return true; }
    case 'cf-start': cfStart(+v); return true;
    case 'cf-pause': cfPause(); return true;
    case 'cf-bpm': cfBpm(+v); return true;
    case 'cf-resume': cfResume(); return true;
    case 'cf-end': if (S.cf.res.length) cfDone(false); else cfClose(); return true;
    case 'cf-close': cfClose(); return true;
    case 'cf-back': S.ptab = 'chords'; go('practice'); return true;
    case 'cf-steps': { const i = E.H_CHORDS.findIndex((c) => c.id === v); cfg.harmony.cmode = 'steps'; saveCfg(); if (i >= 0) S.hsel = i; show('practice'); return true; }
    case 'rp2-step': { const lad = E.readpLadder(ST.data.readp); if (+v >= lad.open) toast('Opens after a round with 9 of 10 right first try on step ' + lad.open); else { S.readpSel = +v; show('practice'); } return true; }
    case 'rp2-start': rp2Start(+v); return true;
    case 'rp2-again': rp2Start(S.rp2.step, S.rp2.res.filter((r) => !r.first).map((r) => r.ph)); return true;
    case 'rp2-show': rp2Show(); return true;
    case 'rp2-next': rp2Next(); return true;
    case 'rp2-close': rp2Close(); return true;
    case 'rp2-back': S.ptab = 'read'; go('practice'); return true;
    case 'ck-start': ckStart(); return true;
    case 'ck-skip': ckSkip(); return true;
    case 'ck-close': ckStop(); if (S.ck) S.ck.done = true; if (ST.sessDirty) saveData(); go('practice'); return true;
    case 'ck-back': S.ptab = 'notes'; go('practice'); return true;
  }
  return false;
}

export const drillInfo = () => {
  const d = drillOf(S, cfg);
  const X = { h: ST.data.harmony || d === 'build' || d === 'steps' || d === 'chg' ? S.hmodel() : null }; // the chords' state is made when a chord drill is opened, as before
  if (d === 'lhm') { const s = lhmSong(); X.lhm = s ? s.title : 'Add a piece with a left hand first'; }
  if (d === 'read') X.course = courseInfo();
  else if (d === 'rc') { if (E.rcMigrate(ST.data, Date.now())) saveData(); X.rc = { course: E.rcCourse(ST.data), sel: S.rcSel, lat: latMs(), song: SHCHEDRYK }; }
  else if (d === 'basics' || d === 'piece' || d === 'random') { const list = rpList(), sel = rpSelIx(list), p = list[sel]; X.rhy = { list, sel, bpm: p ? rpBpm(p) : E.PAT.START }; }
  return X;
};


/* Rhythm patterns: one key, the click from Start, the first key sets bar 1 on the nearest click (start rule C). */
let rhyRaf = 0;

const piecePats = () => S.piecePats || (S.piecePats = E.piecePatterns(SHCHEDRYK));

export function rpList() {
  const src = cfg.rhythm.src;
  const note = (p) => { const s = ST.data.pat && ST.data.pat[p.id]; return s && s.last ? (s.last.pass ? 'last try passed' : 'not yet · ' + Math.round((s.last.on / Math.max(1, s.last.total)) * 100) + ' % on the beat') : 'not tried'; };
  const best = (p) => (ST.data.pat && ST.data.pat[p.id] && ST.data.pat[p.id].best) || 0;
  if (src === 'piece') { let first = true; return piecePats().map((p) => { const ok = E.patPassed(ST.data, p.id), st = ok ? 'pass' : first ? ((first = false), 'now') : 'open'; return { ...p, st, best: best(p), note: note(p) }; }); }
  if (src === 'random') { if (!S.rpRnd) S.rpRnd = E.randomPattern(ST.data); return S.rpRnd ? [{ ...S.rpRnd, st: 'open', best: best(S.rpRnd), note: note(S.rpRnd) }] : []; }
  const st = E.basicsState(ST.data);
  return E.BASICS.map((p, i) => ({ ...p, ...st[i], best: best(p), note: note(p) }));
}

function rpSelIx(list) {
  const k = cfg.rhythm.src;
  let i = S.rpSel && S.rpSel[k];
  if (i == null || i >= list.length) { i = list.findIndex((x) => x.st === 'now'); if (i < 0) i = list.findIndex((x) => x.st === 'open'); if (i < 0) i = 0; }
  return i;
}

const rpCur = () => { const list = rpList(); return list[rpSelIx(list)] || null; };

const rpBpm = (p) => E.patBpm(ST.data, p.id);

function blip(at, f, dur, vol) {
  const a = audio(), o = a.createOscillator(), g = a.createGain();
  o.frequency.value = f;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(a.destination);
  o.start(at); o.stop(at + dur + 0.02);
}

const beepAt = (at, one) => blip(at, one ? 1600 : 1000, 0.05, one ? 0.35 : 0.2);

// Listen is kept as the playing Listen (as in Songs): a second tap, Start, another pattern or leaving the screen stops
// it (stopListen closes the audio context, which cuts what is still scheduled). Until 0.22.4 nothing could stop it:
// Listen then Start gave two click tracks, two taps two demos.
const rpListenBtn = () => { const b = document.querySelector('[data-act="rp-listen"]'); if (b) b.textContent = ST.listen && ST.listen.rp ? 'Stop' : 'Listen'; };

function rpListen(p, bpm) {
  const was = ST.listen && ST.listen.rp;
  stopListen();
  if (was) { rpListenBtn(); return; }
  let a;
  try { a = audio(); } catch (_) { toast('No sound output available'); return; }
  const beat = 60 / bpm, bars = E.patRunBars(p, Math.max(2, p.bars.length));
  const mine = (ST.listen = { tms: [], raf: 0, rp: 1 });
  const play = (t, clicks) => {
    bars.forEach((b, bi) => {
      if (clicks) for (let k = 0; k < p.sig; k++) beepAt(t + (bi * p.sig + k) * beat, k === 0);
      for (const [st, ln] of b) tone(72, t + (bi * p.sig + st) * beat, ln * beat * 0.9, 0.16);
    });
    mine.tms.push(setTimeout(() => { if (ST.listen === mine) { if (mine.pm) pmFree(mine); ST.listen = null; rpListenBtn(); } }, ((t - a.currentTime) + bars.length * p.sig * beat + 0.4) * 1000));
  };
  rpListenBtn();
  // Piano click (0.49.3): the piano clicks one bar in, the app plays the pattern from the piano's next bar
  if (!(Number.isInteger(bpm) && pmGo(bpm, p.sig, mine))) return play(a.currentTime + 0.15, true);
  mine.pm = true;
  const since = performance.now(), bm = beat * 1000;
  const wait = () => {
    if (ST.listen !== mine) return;
    const g = pmGrid(bm);
    if (!g) { if (performance.now() - since > 2500) play(a.currentTime + 0.15, false); else mine.tms.push(setTimeout(wait, 40)); return; }
    const bar = p.sig * bm, k = Math.max(0, Math.ceil((performance.now() + 150 - g.t) / bar));
    play(a.currentTime + (g.t + k * bar - performance.now()) / 1000, false);
  };
  wait();
}

// o.drop (a session's choice) overrides the Metronome setting; Again keeps a session run in its session.
// lat: the calibrated delay between the click you hear and the key the app gets (Settings, as in Songs › Rhythm): key
// times are shifted back by it, so a note played with the click is on the beat also over Bluetooth (0.22.5).
export function rpStart(p, o = {}) {
  if (!p) return;
  stopListen();
  try { audio(); latGuess(); } catch (_) { toast('No sound output available'); }
  rhyStop();
  if (S.rr) pmFree(S.rr);
  const keep = S.rr && S.rr.sesRun && S.rr.p.id === p.id && S.ses.on ? S.rr.sesRun : null;
  const bpm = rpBpm(p), drop = o.drop !== undefined ? !!o.drop : keep ? S.rr.drop : cfg.rhythm.drop !== 'steady';
  S.rr = { sesRun: keep, p, bpm, beat: 60000 / bpm, drop, quiet: E.quietBars(drop), lat: latMs().ms || 0, clickT0: performance.now() + 700, next: 0, t0: null, J: null, presses: [], extraAt: [], down: new Map(), fb: null, started: false, paused: false, done: false, now: 0 };
  // 0.49.3: Piano click: the piano's metronome clicks (never the phone); the click grid is its estimated beat, its delay is the notes' delay
  const D = S.rr;
  D.pm = Number.isInteger(bpm) && pmGo(bpm, p.sig, D) ? { since: performance.now(), on: 0, off: 0 } : null;
  if (D.pm) D.lat = 0;
  if (S.screen === 'rhy') show('rhy'); else go('rhy');
}

export function rhyStop() { cancelAnimationFrame(rhyRaf); rhyRaf = 0; }

export function rhyMount() {
  const tap = $('tap');
  if (tap) {
    tap.addEventListener('pointerdown', (e) => { e.preventDefault(); tap.classList.add('dn'); rhyKey(-1, true, performance.now()); });
    const up = () => { if (!tap.classList.contains('dn')) return; tap.classList.remove('dn'); rhyKey(-1, false, performance.now()); };
    tap.addEventListener('pointerup', up); tap.addEventListener('pointercancel', up); tap.addEventListener('pointerleave', up);
  }
  S.rr.started = true;
  rhyPaint();
  if (!S.rr.paused && !S.rr.done) rhyLoop();
}

function rhyLoop() {
  rhyStop();
  const f = () => {
    const D = S.rr;
    if (!D || D.done || D.paused || S.screen !== 'rhy') return;
    const now = performance.now(), sig = D.p.sig, total = E.PAT.RUN_BARS * sig;
    D.now = now;
    if (D.pm) rhyPiano(D, now);
    // clicks, scheduled ahead on the audio clock: accent on beat 1; none in the quiet bars; none after the last bar
    if (ST.actx && !D.pm) while (D.clickT0 + D.next * D.beat < now + 150) {
      const tc = D.clickT0 + D.next * D.beat, k = D.next++;
      let one = k % sig === 0, quiet = false, after = false;
      if (D.t0 != null) { const b = Math.round((tc - D.t0) / D.beat), bi = Math.floor(b / sig); one = ((b % sig) + sig) % sig === 0; quiet = D.quiet.includes(bi); after = b >= total; }
      if (!quiet && !after) beepAt(ST.actx.currentTime + Math.max(0, (tc - now) / 1000), one);
    }
    if (D.t0 == null && now - D.clickT0 > 60000) { rhyPause(); return; } // a minute of clicks and no key: stop
    if (D.J) { D.J.tick(now - D.lat); if ((now - D.t0) / D.beat > total + 0.6) return rhyFinish(); }
    rhyPaint();
    rhyRaf = requestAnimationFrame(f);
  };
  rhyRaf = requestAnimationFrame(f);
}

// Piano click in Rhythm patterns: the clicks wait on the piano's first estimated beat; its metronome goes off for the quiet
// bars and on again (toggle one round trip early) for the bars after them, and off after the last bar.
function rhyPiano(D, now) {
  const M = D.pm, sig = D.p.sig, bar = sig * D.beat, total = E.PAT.RUN_BARS * sig;
  if (!M.on) {
    const g = pmGrid(D.beat);
    if (g) { if (D.t0 == null) D.clickT0 = g.t; M.on = 1; }
    else if (now - M.since > 2500) { M.on = 2; if (D.t0 == null) D.clickT0 = now + 300; D.fb = ['m', PM_NONE]; }
    else if (D.t0 == null) D.clickT0 = Math.max(D.clickT0, now + 300);
  }
  if (D.t0 == null) return;
  if (D.quiet.length) {
    const q0 = D.t0 + Math.min(...D.quiet) * bar, q1 = D.t0 + (Math.max(...D.quiet) + 1) * bar;
    if (!M.off && now >= q0 - 30) { M.off = 1; pmFree(D); }
    if (M.off === 1 && q1 < D.t0 + total * D.beat && now >= q1 - pm.state().est - 20) { M.off = 2; pmGo(D.bpm, sig, D); }
  }
  if (now >= D.t0 + total * D.beat - 30) pmFree(D);
}

const lenWords = (d) => (d === 0.5 ? 'half a beat' : d === 1 ? '1 beat' : String(d) + ' beats');

export function rhyKey(m, on, t) {
  const D = S.rr;
  if (!D || D.done || D.paused || S.screen !== 'rhy') return;
  t -= D.lat || 0;
  if (on) {
    if (m < 0) tone(72, audio().currentTime, 0.2, 0.12); // the tap pad has no sound of its own
    if (D.t0 == null) { D.t0 = E.snapStart(D.p, t, D.clickT0, D.beat); D.J = E.runJudge(D.p, D.t0, D.beat); }
    D.presses.push(t);
    const r = D.J.press(0, t);
    D.down.set(m, r.type === 'note');
    if (r.type === 'extra') { D.extraAt.push((t - D.t0) / D.beat); D.fb = ['bad', 'Extra note']; }
    else if (r.type === 'note') D.fb = r.s.j === 'ok' ? ['ok', 'On the beat'] : r.s.j === 'early' ? ['warn', 'A little early'] : ['warn', 'A little late'];
  } else {
    const was = D.down.get(m);
    D.down.delete(m);
    if (!was || !D.J) return;
    const s = D.J.release(0, t);
    if (s && s.short && s.j !== 'miss') D.fb = ['warn', 'Too short: hold for ' + lenWords(s.n.d)];
  }
}

function rhyPaint() {
  const D = S.rr, el = $('rbars');
  if (!D || !el || S.screen !== 'rhy') return;
  const now = D.now || performance.now(), sig = D.p.sig, pos = D.t0 == null ? -1 : (now - D.t0) / D.beat, bi = D.t0 == null ? -1 : Math.floor(pos / sig), quietNow = D.quiet.includes(bi);
  el.innerHTML = DV.rhyBarsHtml(D, pos);
  const mst = $('mst');
  if (D.t0 == null || !D.quiet.length || bi < Math.min(...D.quiet)) { mst.className = 'mstate on'; mst.textContent = 'Click on'; }
  else if (quietNow) { mst.className = 'mstate off'; mst.textContent = 'No click · keep the tempo'; }
  else { mst.className = 'mstate back'; mst.textContent = 'Click is back'; }
  const bpos = D.t0 == null ? (now - D.clickT0) / D.beat : pos, beatIdx = Math.floor(bpos), inBeat = bpos - beatIdx;
  const bt = $('rbeats');
  bt.className = 'rbeats' + (quietNow ? ' quiet' : '');
  [...bt.children].forEach((x, k) => { const on = !quietNow && bpos >= 0 && ((beatIdx % sig) + sig) % sig === k && inBeat < 0.35; x.className = (on ? 'on' : '') + (k === 0 ? ' one' : ''); });
  const fl = $('rfl');
  if (D.t0 == null && D.pm && D.pm.on === 2) { fl.className = 'fl warn'; fl.textContent = PM_NONE; }
  else if (D.t0 == null) { fl.className = 'fl m'; fl.textContent = bpos < 0 ? 'Get ready: the click starts now' : D.pm && !pm.state().ready ? PM_UNSURE : 'Listen to the click. Come in on beat 1 of any bar'; }
  else if (quietNow) { fl.className = 'fl warn'; fl.textContent = 'No click: count in your head, keep going'; }
  else if (D.fb) { fl.className = 'fl ' + D.fb[0]; fl.textContent = D.fb[1]; }
  const st = D.J ? D.J.states.filter((s) => s.j) : [], on = st.filter((s) => s.j === 'ok').length, held = st.filter((s) => s.j !== 'miss' && s.rel !== null && !s.short).length;
  $('rk1').textContent = st.length ? `${on} of ${st.length}` : '—';
  $('rk2').textContent = st.length ? `${held} of ${st.length}` : '—';
  $('rprog').style.width = (D.t0 == null ? 0 : Math.min(100, (pos / (E.PAT.RUN_BARS * sig)) * 100)) + '%';
  $('rcount').textContent = D.t0 == null ? 'waiting' : `bar ${Math.min(E.PAT.RUN_BARS, Math.max(1, bi + 1))} of ${E.PAT.RUN_BARS}`;
  $('rpause').innerHTML = DV.rhyPauseHtml(D);
}

// Pause stops the run: a run that was stopped is not stored (only finished runs count).
// A run that is not on screen yet is not paused: Start again and the next run of a session block make the new run
// while the old screen is still open, and leaving that screen (unmount) paused the NEW run at once: "Stopped ·
// Nothing was played yet" for good (0.22.0 to 0.22.4).
export function rhyPause() {
  const D = S.rr;
  if (!D || D.done || !D.started) return;
  rhyStop();
  pmFree(D);
  D.paused = true;
  if (ST.sessDirty) saveData();
  rhyPaint();
}

function rhyFinish() {
  const D = S.rr;
  rhyStop();
  pmFree(D);
  D.done = true;
  D.J.tick(performance.now() + 1e7);
  const sc = E.scoreRun(D.p, D.J, { bpm: D.bpm, quiet: D.quiet, presses: D.presses });
  const r = E.patFinish(ST.data, D.p, sc, { bpm: D.bpm, drop: D.drop, now: Date.now() });
  if (D.lat) r.entry.lat = Math.round(D.lat);
  E.logAttempt(ST.data, r.entry);
  touch('task');
  saveData();
  const list = rpList(), i = list.findIndex((x) => x.id === D.p.id);
  S.rpSum = { p: D.p, sc, r, bpm: D.bpm, drop: D.drop, hasNext: i >= 0 && i < list.length - 1 && list[i + 1].st !== 'lock' };
  if (sesOwn(D)) {
    // near: on the beat enough, failed only by one missed note or one extra key over what passes; no "Slower" for it
    const over = Math.max(0, sc.missed - E.RHYTHM_PASS.maxMiss) + Math.max(0, sc.extra - E.RHYTHM_PASS.maxExtra);
    const near = !sc.pass && sc.total > 0 && sc.onBeat >= E.RHYTHM_PASS.onBeatPass * sc.total - 1e-9 && over <= 1;
    D.sesRun.res = { pass: !!sc.pass, near };
    return sesDrillDone(D.p.name + ': ' + (sc.pass ? 'pass · ' + sc.onBeat + ' of ' + sc.total + ' on the beat' : 'not yet · ' + E.patWhy(sc)));
  }
  go('rhydone');
}
