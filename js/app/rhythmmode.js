// js/app/rhythmmode.js: Songs Rhythm mode and the performance results.. Split out of js/app.js (0.60.1), no behaviour change.
import { tryOff, tryOn } from './tries.js';
import * as E from '../engine/index.js';
import * as LP from '../lpview.js';
import * as SV from '../songview.js';
import { $, S, cfg, saveCfg, saveProg } from './store.js';
import * as TR from './transport.js';
import { PV, SC, armed, barAt, beatMsOf, finH, latGuess, latMs, metroWant, perBarOf, pidOf, running, sbars, scored, smode, songBpm, sview, tempoPct, timed, unitOf, winText } from './songcore.js';
import { afterRun, nm, runRes, startRun } from './songrun.js';
import { audio, stopListen } from './listen.js';
import { inSes, sesBlockDone, tzNow } from './today.js';
import { pianoClick, pm, pmGo, touch } from './hub.js';
import { ST } from './state.js';
import { appTimed } from './joinhands.js';
import { confText, curShown, learnModeOf, paintSong } from './songpaint.js';
import { wkMake } from './wrongkey.js';
import { lhResult } from './accomp.js';
import { ladBlock } from './ladder.js';
import { noteError } from './diary.js';
import { dropRaw, keepRaw, logRaw } from './rawrun.js';
import { placeAt, rtAfter, rtArm, rtBar, rtCin, rtClick, rtGoFrom, rtKeyMark, rtPlay, rtPrep, rtTag, runClock } from './rtstage.js';

// Every switch of the click (the dock's button, the sheet's switch) shows whether it is on
export function metroMark() {
  const on = String(!!SC().metro);
  document.querySelectorAll('[data-act="song-metro"]').forEach((b) => b.setAttribute(b.classList.contains('sw') ? 'aria-checked' : 'aria-pressed', on));
}

// The tempo control shows the tempo in force (after the app raised it: warm-ups, the Rhythm ladder).
export function tempoShow(s) {
  const tb = $('tpb');
  if (tb) tb.textContent = Math.round(songBpm(s));
}


/* Rhythm and Performance start. 0.64.0 (stage W1-A, one clock): with the app's click on, a count-in (one bar; two below 70
   clicks a minute or with 2 clicks a bar) and then the bars, all on the audio clock; the grid is the clicks he hears, never
   moved to his first key, and a loop runs on into its next pass at the bar line. With the metronome off the line waits on
   the first note and the first key of that note starts it (as 0.11.2); the clicks after it are on the same clock. With
   Metronome on piano the piano clicks and the first note goes on its nearest estimated beat (unchanged).
   Where it clicks: Rhythm (the trainer) clicks from the phone unless the trainer's source is the piano (cfg.metro.src);
   Performance keeps Piano click as chosen in Settings (coordinator 2026-12-18, plan question 1, recommended option). */
export const clickSrc = () => (smode() === 'rhythm' ? (cfg.metro && cfg.metro.src === 'piano' && pianoClick() ? 'piano' : 'phone') : pianoClick() ? 'piano' : 'phone');

const runEnd = (P, bs) => (P.win ? Math.max(P.win[1], ...P.notes.map((n) => n.t + n.d)) : P.to >= bs.length ? bs[bs.length - 1].t + bs[bs.length - 1].len : bs[P.to].t);
// a loop runs on at the bar line only with a beat; without the click the next pass waits for his first note
const seamless = (P) => !!P.loop && !P.win && runClock(P);

export function rhythmStart() {
  const P = S.sp;
  P.fb = ''; P.fbc = ''; P.res = ''; P.nx = null; P.rtStop = null; P.cinKeys = [];
  const was = P.pm;
  rtPrep(P); // Rhythm Trainer (W2-E): Along takes the hand he plays, Alone hides what its helps took off
  startRun(true);
  if (!P.notes.length) { if (was) { P.pm = false; pm.stop(); } return; }
  stopListen();
  try { audio(); latGuess(); } catch (_) { /* no sound: the line still moves */ }
  P.wt = Math.min(...P.notes.map((n) => n.t));
  P.rs = 'wait';
  P.first = smode() === 'perf' && !P.win ? E.firstTry(PV(P.song), P.song.id, P.from, P.to, P.hands, Date.now(), tzNow()) : null;
  P.pass = 0;
  // Metronome on piano: the piano clicks from Start, while the line waits; the first note then puts the line on the piano's beat
  const bpm = Math.round(songBpm(P.song)), u = unitOf(); // u: the click is a dotted quarter in 12/8 (songcore clickUnit)
  const cw = rtClick(P) ?? metroWant(); // the Metronome switch, or none in Alone without its help 6 (W2-E)
  P.pm = clickSrc() === 'piano' && (cw || (bpm < 60 && rtClick(P) !== false)) ? pmGo(Math.round(songBpm(P.song) / u), perBarOf()) : false;
  if (was && !P.pm) pm.stop();
  P.snap = null;
  P.lat = E.runLatency(cfg.lat, P.pm ? 'piano' : 'phone', S.latGuess);
  if (!P.pm && cw && ST.actx) countIn(P);
}

// The phone's click with a count-in: the run's grid is the clock's, set before he plays.
function countIn(P) {
  const rb = rtBar(P), bs = sbars(), b0 = bs[rb], bm = beatMsOf(P.song); // rb: the bar a Learning stop counts in from (W2-E)
  const always = 60000 / (bm * unitOf()) < 60, cw = rtClick(P) ?? metroWant();
  const J = TR.play({ bs, from: rb, to: P.to, end: runEnd(P, bs), loop: seamless(P), mpb: bm, cin: rtCin(P), sub: smode() === 'rhythm' ? TR.subOf(P.notes, b0, bm) : 1, click: (e) => e.pass < 0 || cw || always, lead: 150, alive: () => S.sp === P && S.screen === 'song' && timed() && (running(P) || armed(P) || P.rs === 'done'), ...rtPlay(P), ...clockHooks(P) });
  P.job = J;
  P.cinEnd = J.t0;
  P.click = null;
  goOn(P, J.t0, bm, b0);
}

// 0.70.0 (P0): the sound clock. If the phone's sound was asleep when Start was pressed, the job is placed again once it
// runs: a count-in run takes the new beat 0 (nothing was played yet). If the sound stops while he plays (screen off, another
// app, a call), the keys so far were judged on the old clock: the run is dropped (not logged, not his mistake) with a line.
function clockHooks(P) {
  return {
    onShift: (J) => { if (S.sp !== P || P.job !== J || P.rs !== 'run' || J.o.t0Perf != null) return; P.cinEnd = J.t0; goOn(P, J.t0, P.bm, sbars()[rtBar(P)]); },
    onLost: (J) => {
      if (S.sp !== P || P.job !== J) return;
      P.live = false; // not logged: the app lost its clock, he did nothing wrong
      tryOff(P);
      startRun();
      P.fb = 'The sound was paused (screen off or another app), so this try is not counted. Press Start to play again.';
      P.fbc = 'warn';
      ST.dirty = true;
    },
  };
}

// The run's judge from the grid: t0 = performance.now() of the first bar's beat 1.
function goOn(P, t0, bm, b0) {
  P.t0 = t0;
  P.bm = bm;
  P.tFirst = P.t0 + (P.wt - b0.t) * bm;
  P.T = E.createTiming({ notes: P.notes, beatMs: bm, t0: P.t0, fromBeat: b0.t, loop: !!P.loop });
  P.st = new Map(P.T.states.map((x) => [x.n, x]));
  P.rs = 'run';
  P.live = true;
  P.rb = b0.i ?? P.from; // the run's first bar (the judge's fromBeat)
  appTimed(P, b0);
  rtArm(P, b0.t); // Learning: the watch for a stop (W2-E)
  tryOn(P, P.tFirst - bm / 2); // a key of the count-in, or the last one of the pass before, is not its first note
}

// A loop with the phone's click runs on: the next pass starts at the region's bar line on the same clock, no pause, no
// count-in. Keys of its first notes that came while the last pass was closing are given to the new pass.
function nextPass(P) {
  const bs = sbars(), b0 = bs[rtBar(P)];
  P.pass = (P.pass || 0) + 1;
  Object.assign(P, { ped: [], chg: null, eN: 0, eIdx: -1, keys: [], down: new Map(), extra: new Set(), wk: null, wkSel: 0, snap: null });
  TR.relink(P.job, true); // small drift of the sound clock is taken at the pass line (P2 13)
  goOn(P, P.job.at(P.pass), P.bm, b0);
  const from = P.tFirst - Math.max(E.TIMING_DEFAULTS.okMinMs, E.TIMING_DEFAULTS.ok * P.bm) * 2;
  for (const k of (P.kq || []).filter((q) => q[2] >= from)) keyIn(P, k[0], k[1], k[2], k[3]);
}

// The first key that belongs to the first note sets the clock (no count-in: the metronome off, or the piano clicks).
// With the piano clicking it lands on the piano's nearest estimated beat.
function rhythmGo(t) {
  const P = S.sp;
  const u = unitOf(); // quarters per click: 1, a dotted quarter (1.5) in 6/8 and 12/8
  const rb = rtBar(P), bm = P.pm ? 60000 / Math.round(songBpm(P.song) / u) / u : beatMsOf(P.song), bs = sbars(), b0 = bs[rb]; // the piano's tempo is whole bpm (of its clicks)
  const cm = bm * u; // ms per click
  const end = runEnd(P, bs);
  // With the piano's metronome the line goes on the piano's nearest beat, not on the key: the first note is judged like the others.
  // The beat is estimated (on-message sent + measured round trip); the piano sends no clock.
  const g = P.pm ? pm.grid() : null;
  const frac = ((((P.wt - b0.t) / u) % 1) + 1) % 1;
  let at = t;
  if (g && Math.abs(g.bm - cm) < 0.5) { at = E.gridSnap(t, g.t, cm, frac); P.snap = Math.round(at - t); P.pmRtt = pm.state().rtt; }
  // 0.25.4: the piano's beat is only an estimate (toggle send time + round trip; the FP-10 does not say when it clicks).
  // When the first note is not on that estimated beat (outside the on-time window) the estimate is not trusted: the line
  // starts on the first note itself. Viktor's FP-10, 2026-12-11: the first note snapped up to half a beat off and every
  // note of a right run came out missed.
  if (P.pm && Math.abs(at - t) > Math.max(E.TIMING_DEFAULTS.okMinMs, E.TIMING_DEFAULTS.ok * bm)) { at = t; P.snap = null; }
  goOn(P, at - (P.wt - b0.t) * bm, bm, b0);
  if (P.pm) return;
  // the phone's clicks from the next beat after the first note; below 60 bpm the click stays on even with the switch off.
  // With the switch off the first bar after the first note still clicks (0.14.0): it is how he hears the tempo.
  const wb = P.wt - b0.t, lead = wb + b0.len + 1e-6;
  const always = 60000 / bm < 60, cw = rtClick(P); // Alone without the click (W2-E): nothing clicks, he plays at his own tempo
  try { audio(); } catch (_) { return; }
  P.job = TR.play({ bs, from: rb, to: P.to, end, loop: seamless(P), mpb: bm, t0Perf: P.t0, skipTo: wb + 1e-6, click: (e) => (cw === false ? false : cw || metroWant() || always || (e.pass === 0 && e.ub < lead)), alive: () => S.sp === P && S.screen === 'song' && timed() && (running(P) || armed(P) || P.rs === 'done'), ...rtPlay(P), ...clockHooks(P) });
  P.job.lateStart = true;
}

export function clickAt(tPerf, accent) {
  if (!ST.actx) return null;
  const at = Math.max(ST.actx.currentTime, ST.actx.currentTime + (tPerf - performance.now()) / 1000);
  const o = ST.actx.createOscillator(), g = ST.actx.createGain();
  o.frequency.value = accent ? 1600 : 1000;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(accent ? 0.35 : 0.2, at + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
  o.connect(g).connect(ST.actx.destination);
  o.start(at);
  o.stop(at + 0.06);
  return o;
}

// Key in Rhythm / Performance. Times are shifted back by the calibrated delay (P.lat).
export function rhythmKey(m, on, t, vel) {
  const P = S.sp;
  // Learning stop (W2-E): any key counts in again from the bar it stopped in
  if (on && P.rtStop && !running(P) && !armed(P)) { if (rtGoFrom(P)) rhythmStart(); return; }
  t -= P.lat || 0;
  if (P.job && P.loop) { (P.kq || (P.kq = [])).push([m, on, t, vel]); while (P.kq.length && P.kq[0][2] < t - 3000) P.kq.shift(); }
  keyIn(P, m, on, t, vel);
}

function keyIn(P, m, on, t, vel) {
  if (!on) { P.extra.delete(m); if (P.T) P.T.release(m, t); return; }
  if (armed(P)) {
    if (!P.notes.some((n) => n.m === m && n.t < P.wt + 1e-6)) return; // only the first note starts the line
    rhythmGo(t);
  }
  if (!running(P)) return;
  // the count-in: a key before the first note's window is not part of the run (he tries a key, counts along)
  if (P.cinEnd && t < P.tFirst - E.TIMING_DEFAULTS.near * P.bm) { (P.cinKeys || (P.cinKeys = [])).push({ t, m }); return; } // kept for the early-entry check (0.70.0)
  const r = P.T.press(m, t);
  if (r.type === 'ignored') return;
  P.down.set(m, P.keys.length);
  P.keys.push([Math.round(t - P.t0), m, vel, null, r.type === 'note' ? r.s.n.t : null, r.type === 'note' ? 1 : 0]);
  if (r.type === 'note') rtKeyMark(P, r.s.n, t); // the trainer's lane: early / late as he plays (W2-E)
  if (r.type === 'extra') P.extra.add(m);
}

// Result of a Rhythm run in words: per bar, which notes (numbered inside the bar) were early, late, missed or let go too soon.
function rhythmText(P, sum) {
  const seen = new Map(), num = new Map();
  P.T.states.forEach((x, k) => { const key = barAt(x.n.t) + (P.hands === 'B' ? x.n.h : ''); seen.set(key, (seen.get(key) || 0) + 1); num.set(k, seen.get(key)); });
  const list = (items) => {
    const ns = items.map((i) => num.get(i.k)).sort((a, b) => a - b), last = ns[ns.length - 1];
    const run = ns.every((x, i) => !i || x === ns[i - 1] + 1);
    const nums = ns.length === 1 ? 'note ' + ns[0] : 'notes ' + (run ? (ns.length === 2 ? ns[0] + ' and ' + last : ns[0] + '–' + last) : ns.slice(0, -1).join(', ') + ' and ' + last);
    const names = [...new Set(items.map((i) => nm(i.m)))];
    return (P.hands === 'B' ? (items[0].h === 'L' ? 'LH ' : 'RH ') : '') + nums + (names.length <= 3 ? ' (' + names.join(', ') + ')' : '');
  };
  // 0.28.0: a missed note that got a wrong key instead says which key ("note 1 (C5): you played D5")
  const wkOf = new Map((P.wk ? P.wk.groups : []).map((g) => [g.n, g]));
  const isW = (i) => { const x = P.T.states[i.k]; return !!(x && wkOf.has(x.n)); };
  // 0.40.3: the right key, too far off the beat to count, is said as such, never as a wrong key
  const offOf = new Set((P.wk && P.wk.offTime ? P.wk.offTime : []).map((o) => o.n));
  const isOff = (i) => { const x = P.T.states[i.k]; return !!(x && offOf.has(x.n)) && !isW(i); };
  const KINDS = [['short', 'let go too early', (n) => (n > 1 ? ' Hold each one until the next.' : ' Hold it until the next one.'), (w) => /short/.test(w)], ['wrong', null, () => '', (w, i) => w === 'miss' && isW(i)], ['far', 'right key, too far off the beat to count', () => '', (w, i) => w === 'miss' && isOff(i)], ['miss', 'missed', () => '', (w, i) => w === 'miss' && !isW(i) && !isOff(i)], ['early', 'came early', () => '', (w) => /^early/.test(w)], ['late', 'came late', () => '', (w) => /^late/.test(w)]];
  const by = new Map();
  for (const i of sum.issues) by.set(i.bar, (by.get(i.bar) || []).concat(i));
  // one bar to fix: the one with most mistakes (the Loop button takes you there)
  const [wb, is] = [...by.entries()].sort((x, y) => y[1].length - x[1].length || x[0] - y[0])[0] || [null, []];
  const total = P.T.states.length, misses = sum.issues.filter((i) => i.what === 'miss').length;
  const sent = [];
  for (const [, word, tip, test] of KINDS) {
    for (const h of P.hands === 'B' ? ['L', 'R'] : [null]) {
      const g = is.filter((i) => test(i.what, i) && (h === null || i.h === h));
      if (g.length && !word) for (const i of g) sent.push(list([i]) + ': you played ' + wkOf.get(P.T.states[i.k].n).played.map(nm).join(', ') + '.');
      else if (g.length) sent.push(list(g) + ' ' + word + '.' + tip(g.length));
    }
  }
  const verdict = sum.issues.length + ' of ' + total + ' notes off' + (sum.extra ? ', ' + sum.extra + (sum.extra === 1 ? ' extra key' : ' extra keys') : '') + '.';
  const detail = wb === null ? '' : ' Fix bar ' + (wb + 1) + ': ' + sent.map((x, i) => (i && !/^[LR]H /.test(x) ? x[0].toUpperCase() + x.slice(1) : x)).join(' ');
  // one tip: the line does not wait; Learn first; the beat
  const learnt = E.rangeStreak(PV(P.song), P.song.id, P.from, P.to, 'n', P.hands) > 0 || E.rangeRuns(PV(P.song), P.song.id, P.from, P.to, 'n', P.hands).some((x) => x.ok);
  const tipText = misses + sum.extra >= total / 2 ? ' The line does not wait: press each note when the line reaches it, not before.' : !learnt ? ' Learn the notes first: in Learn the next note waits for you.' : !SC().metro && !(P.click && P.click.always) ? ' Turn the metronome on to hear the beat.' : '';
  return { text: verdict + detail + tipText, bar: wb };
}

const tempoWords = (P, sc) => {
  const set = Math.round(60000 / P.bm);
  if (!sc.pace) return (sc.paceWhy === 'off' ? 'too many notes missed or extra to tell' : 'too few notes to tell') + ' · set ' + set + ' bpm';
  const played = Math.round(set * sc.pace);
  return sc.tempo === 'steady' ? played + ' bpm (set ' + set + ')' : (sc.tempo === 'rushing' ? 'faster' : 'slower') + ', about ' + played + ' bpm (set ' + set + ')';
};

// Result of a Perform try (Rhythm or Performance, 0.40.0): nine separate numbers, the passes still needed for Confirmed,
// Again and one button for the worst bar (in Learn, with the bar before it).
const perfTempo = (P, sc) => { const set = Math.round(60000 / P.bm); if (!sc.pace) return 'not clear · set ' + set + ' bpm'; const b = Math.round(set * sc.pace); return sc.tempo === 'steady' ? 'Steady · ' + b + ' bpm' : (sc.tempo === 'rushing' ? 'Rushing' : 'Dragging') + ' · about ' + b + ' bpm'; };

// Tempo line from the judge: no click = his own tempo (never judged against the set one); with a click = steady or off it
function judgeTempo(P, J) {
  const N = J.numbers, set = Math.round(60000 / P.bm);
  if (N.bpm == null) return 'not clear · set ' + set + ' bpm';
  const b = Math.round(N.bpm), st = N.stab != null ? ' · ±' + Math.round(N.stab * 100) + ' %' : '';
  if (!J.clock) return 'Your own · ' + b + ' bpm' + st;
  if (J.ignoredClick) return 'Not with the click · ' + b + ' bpm (click ' + set + ')';
  const p = N.pace;
  return (p > 1.05 ? 'Rushing · about ' : p < 0.95 ? 'Dragging · about ' : 'Steady · ') + b + ' bpm' + st;
}

function perfRes(P, r) {
  const sb = sbars(), sh = curShown();
  return LP.performResult({ from: P.from, to: P.to, hands: P.hands, tempo: tempoPct(P.song), bpm: Math.round(songBpm(P.song)), ps: r.ps, pass: r.pass, chip: r.chip, conf: confText(P), line: r.line, where: r.where || '', chg: P.chg, tempoLine: r.j ? judgeTempo(P, r.j) : perfTempo(P, r.sc), barT: (b) => sb[b].t, loop: r.worst, loopMode: learnModeOf(smode()), extra: r.extra, j: r.j || null, offer: r.offer || null });
}

// The fair judge of a finished run (rjudge.js, W1 B of the Rhythm Trainer plan): one slip is one event, a wrong key on time
// is a wrong note (not missed + extra), Performance without a click is read at his own tempo. Rhythm mode always has a clock
// (the moving line); Performance has one only when something clicks (app, piano, or the click under 60 bpm).
export function judgeOf(P) {
  const bs = sbars(), b0 = bs[P.rb ?? P.from];
  return E.judgeRun({ notes: P.notes, keys: judgeKeys(P), beatMs: P.bm, t0: P.t0, fromBeat: b0.t, clock: runClock(P), bars: bs });
}
const judgeKeys = (P) => P.keys.map((k, i) => ({ t: k[0] + P.t0, m: k[1], hold: k[3], i })).filter((k) => P.keys[k.i][5] !== 2);

// No click (0.74.0, big check F6): the key rows, the marks on the notes and the wrong-key list are the judge's, at his own
// pace; what timing.js held to the set tempo is replaced. cut: the run was broken off. null = there was a click.
export function ownPace(P, J, cut = false) {
  if (J.clock || !J.numbers) return null;
  const own = E.ownTiming(J, { notes: P.notes, keys: judgeKeys(P), t0: P.t0, fromBeat: sbars()[P.rb ?? P.from].t, cut });
  P.T = own.T;
  P.st = new Map(own.T.states.map((x) => [x.n, x]));
  own.rows.forEach(([beat, ok], i) => { P.keys[i][4] = beat; P.keys[i][5] = ok; });
  P.extra = new Set();
  return own;
}

// A run broken off without a click: judged the same way. A judge that breaks leaves the run as timing.js saw it.
export function ownPaceCut(P) {
  try { return ownPace(P, judgeOf(P), true); } catch (err) { noteError(err); return null; }
}

// The judge's numbers as stored in the run (field rt, plan "Data"): small, enough to rebuild the result later
export const rtOf = (J, ck = null) => {
  const N = J.numbers;
  return { v: 1, ...(ck ? { ck: { bpm: ck.bpm, sub: ck.sub, cin: ck.cin } } : {}), j: { clk: J.clock ? 1 : 0, own: N.rhy.own ? 1 : 0, on: N.rhy.on, pl: N.rhy.played, n: N.rhy.total, ...(N.notes ? { w: N.notes.wrong, m: N.notes.missed, x: N.notes.extra } : {}), hit: J.hitches.map((h) => [h.bar, h.beat, h.ms]), ...(N.kept ? { kp: N.kept } : {}), st: J.stops.map((x) => [x.bar, x.beat, x.ms]), stab: N.stab, pace: N.pace, bpm: N.bpm, sync: N.sync ? N.sync.ms : null, late: N.tend.late, behind: N.behind, ...(J.ignoredClick ? { ign: 1 } : {}) } };
};

// A tempo offer from the last judged runs of these bars, hands and mode (tempo.js; between runs only, one tap takes it)
function offerOf(P) {
  if (cfg.metro && cfg.metro.adapt === false) return null; // the switch comes with the metronome sheet (W2 C)
  const key = E.rangeKey(P.from, P.to), id = pidOf(P), mode = smode();
  const runs = (ST.prog.log || []).filter((e) => e && e.song === id && e.range === key && e.hands === P.hands && e.mode === mode && !e.ab && !e.win && e.rt && e.rt.j).slice(-5)
    .map((e) => { const j = e.rt.j; return { bpm: e.bpm, onTime: j.pl ? j.on / j.pl : 0, stops: j.st.length, hitches: j.hit.length, stab: j.stab, late: j.late, pace: j.clk && !j.own ? j.pace : null }; });
  return E.tempoOffer(runs, Math.round(songBpm(P.song) * 10) / 10, P.song.bpm);
}

// Perform's rows "Where": the stops and slips first, then the wrong and missed notes, in the order of the piece
function perfRows(P, J) {
  const by = new Map(), at = (t) => { const k = Math.round(t * 48); if (!by.has(k)) by.set(k, { t, w: 0, d: [] }); return by.get(k); };
  const s1 = (ms) => (Math.max(100, Math.abs(ms)) / 1000).toFixed(1) + ' s';
  for (const x of J.stops) { const q = at(x.beat); q.w += 1000 + x.ms; q.cut = 1; q.d.push('stopped for ' + s1(x.ms)); }
  for (const x of J.hitches) { const q = at(x.beat); q.w += 500 + Math.abs(x.ms); q.cut = 1; q.d.push((x.ms > 0 ? 'a slip of ' : 'rushed by ') + s1(x.ms)); }
  for (const o of J.onsets) {
    if (o.wrong && o.wrong.length) { const q = at(o.t); q.w += 100; q.d.push(o.wrong.length === 1 ? `a wrong key: ${nm(o.wrong[0].got)} for ${nm(o.wrong[0].want)}` : o.wrong.length + ' wrong keys'); }
    if (o.missed && o.missed.length) { const q = at(o.t); q.w += 50; q.d.push(o.missed.length === 1 ? nm(o.missed[0]) + ' missed' : o.missed.length + ' notes missed'); }
  }
  // notes without a stop: one row a bar
  const bs = sbars(), bars = new Map();
  for (const [k, q] of [...by]) { if (q.cut) continue; const b = barAt(q.t); bars.set(b, [...(bars.get(b) || []), k]); }
  for (const [b, ks] of bars) {
    if (ks.length < 2) continue;
    const os = J.onsets.filter((o) => ks.includes(Math.round(o.t * 48))), w = os.reduce((n, o) => n + o.wrong.length, 0), m = os.reduce((n, o) => n + o.missed.length, 0);
    const d = [w ? w + (w === 1 ? ' wrong key' : ' wrong keys') : '', m ? m + (m === 1 ? ' note missed' : ' notes missed') : ''].filter(Boolean).join(', ');
    const first = by.get(ks[0]);
    ks.slice(1).forEach((k) => by.delete(k));
    Object.assign(first, { w: 100 * w + 50 * m, d: [d], bar: b });
  }
  const all = [...by.values()].sort((a, b) => b.w - a.w), top = all.slice(0, 5).sort((a, b) => a.t - b.t);
  const rows = top.map((q) => {
    const b = barAt(q.t), line = q.cut && b > P.from && P.notes.every((n) => n.t < bs[b].t - 1e-6 || n.t >= q.t - 1e-6), d = q.d.join(', then ');
    const from = Math.max(0, b - 1);
    return { t: q.bar != null ? `Bar ${b + 1}` : line ? `Bar ${b} into ${b + 1}` : placeAt(q.t).replace(/^b/, 'B'), d: d[0].toUpperCase() + d.slice(1), act: line ? `data-act="fp" data-v="go:at:${q.t}"` : `data-act="sg" data-x="mgo" data-v="${learnModeOf(smode())}:${from}:${b + 1}"` };
  });
  return { rows, more: all.length - top.length };
}

// bars by events of the judge (a hitch or a wrong note is one), most first: [[bar, n]]
function badBars(J) {
  const bad = new Map();
  for (const i of J.issues) bad.set(i.bar, (bad.get(i.bar) || 0) + 1);
  for (const e of J.extra) { const o = e.in != null ? J.onsets[e.in] : null; if (o) bad.set(o.bar, (bad.get(o.bar) || 0) + 1); }
  return [...bad.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
}

// perfScore's result with the judge's notes, on-time share, stops and pass (the Perform measures m / fields stay)
function psOf(ps, J, pass) {
  const N = J.numbers, nt = N.notes;
  return { ...ps, total: nt ? nt.total : ps.total, right: nt ? nt.right : ps.right, wrong: nt ? nt.wrong : 0, missed: nt ? nt.missed : ps.missed, extra: nt ? nt.extra : J.extra.length, notes: nt ? nt.share : ps.notes, onBeatShare: N.rhy.share, stops: J.stops.map((x) => ({ bar: x.bar, ms: x.ms })), pass };
}

export function rhythmEnd(t) {
  const P = S.sp;
  endPass(t);
  if (P.goNext && S.sp === P) { P.goNext = false; nextPass(P); }
}

function endPass(t) {
  const P = S.sp, s = P.song, perf = smode() === 'perf';
  if (!P.live) { P.rs = 'done'; return; } // a run broken off (switched, stopped) is already logged: never twice (audit F10, 17 Dec 22:42)
  const sum = P.T.summary((n) => barAt(n.t));
  P.rs = 'done';
  P.live = false;
  // the keys are stored before anything reads them: a judge that breaks must not take the run with it
  const res = runRes(P), key = E.rangeKey(P.from, P.to);
  const raw = keepRaw(pidOf(P), key, { ...res, end: 'unjudged', bar: P.from, step: 0, steps: P.notes.length, errs: 0, ms: Math.round(t - P.t0) });
  let saved = false;
  try { passDone(t, sum, res, key, raw.t, () => { saved = true; dropRaw(); }); } catch (err) {
    noteError(err);
    if (!saved) passLost(raw);
    else P.fb = 'This try is saved, but its result could not be shown.';
    if (P.job) { TR.stop(P.job); P.job = null; }
    if (P.pm) { P.pm = false; pm.stop(); }
  }
  tryOff(P);
}

// The piano went away in the middle of a timed run (cable out, Bluetooth lost): the run ends here. It counts toward
// nothing: the notes he could not send are not his mistakes. His keys are kept.
export function pianoGone() {
  const P = S.sp;
  if (S.screen !== 'song' || !P || !P.live || !timed()) return;
  P.live = false;
  const kept = P.keys.length ? logRaw(keepRaw(pidOf(P), E.rangeKey(P.from, P.to), { ...runRes(P), end: 'unjudged', bar: P.from, step: 0, steps: P.notes.length, errs: 0, ms: Math.round(Math.max(0, performance.now() - P.t0)) })) : false;
  tryOff(P);
  if (P.job) { TR.stop(P.job); P.job = null; }
  if (P.pm) { P.pm = false; pm.stop(); }
  startRun();
  P.fb = 'The piano disconnected, so this try stops here and is not judged.' + (kept ? ' Your keys are saved.' : '') + ' Connect it and press Start.';
  P.fbc = 'warn';
  paintSong();
}

// Judging broke: the run stays in the history without a result
function passLost(raw) {
  const P = S.sp;
  const kept = logRaw(raw);
  P.res = '';
  P.fb = kept ? 'The app could not judge this try. Your keys are saved.' : 'The app could not judge this try. Your keys are kept and saved at the next start.';
  P.fbc = 'warn';
}

function passDone(t, sum, runNow, key, at, saved) {
  const P = S.sp, s = P.song, perf = smode() === 'perf';
  const J = judgeOf(P), N = J.numbers;
  const own = ownPace(P, J), bm = own ? own.bm : P.bm; // the measures below read note lengths and timing at the same pace
  const wk = wkMake(P), wkWhere = wk.groups.slice(0, 2).map((g) => `Bar ${barAt(g.t) + 1}, note ${E.noteInBar(s.notes, sbars(), g.n)}: you played ${g.played.map(nm).join(', ')} for ${nm(g.want)}.`).join(' ');
  const tag = rtTag(P); // the trainer's stage, Learning / Performance, Along level, Alone helps (W2-E); before the fade moves
  const sc = E.rhythmScore(P.T, { beatMs: bm });
  // the Perform measures for Rhythm too (0.40.0: Rhythm = Perform with the notes shown); Rhythm keeps its own pass rule
  const ps = E.perfScore(P.T, { beatMs: bm, presses: P.keys.map((k) => k[0] + P.t0), end: t - (P.lat || 0), barOf: (n) => barAt(n.t), ped: P.ped || [] });
  const pass = perf ? J.passPerf : J.passRhythm;
  const lhr = lhResult(P); // left hand (0.20.0): chord changes on time, Balance
  P.chg = lhr.chg;
  // sc (0.40.0 fields) now from the judge: on / total are onsets (a chord is one), missed / extra are notes
  const nx = N.notes ? N.notes.extra : J.extra.length, nmiss = N.notes ? N.notes.missed + N.notes.wrong : 0;
  const pace = N.pace, tw = pace == null || N.rhy.own ? sc.tempo : pace > 1.05 ? 'rushing' : pace < 0.95 ? 'dragging' : 'steady';
  const scs = { on: N.rhy.on, total: N.rhy.total, missed: nmiss, extra: nx, long: N.hold.judged, short: N.hold.short, tempo: tw, pace: pace ?? sc.pace, u: 'onset' };
  const ms = E.recordRun(ST.prog, pidOf(P), key, { ...runNow, errs: J.issues.length + nx, extra: nx, rhythm: J.issues, dev: P.T.states.map((x) => (x.j && x.j !== 'miss' ? x.d : null)), ms: Math.round(t - P.t0), missed: [...new Set(J.issues.filter((i) => i.what === 'miss' || i.what === 'wrong').map((i) => i.m))], pass, sc: scs, ...(perf ? { stops: J.stops.length, notes: N.notes ? N.notes.share : 1 } : {}), pf: ps.fields, ...(own ? { own: 1 } : {}), rt: { ...rtOf(J, P.job ? TR.clockInfo(P.job) : null), ...(tag.ts ? { st: tag.ts.s, err: tag.ts.e } : {}) }, ...(P.ped && P.ped.length ? { ped: P.ped.map((e) => [Math.round(e.t - P.t0), e.down ? 1 : 0]) } : {}) }, at, sbars(), { song: P.song });
  P.pdRow = ST.prog.log[ST.prog.log.length - 1]; // the stored try the pedal card reads (0.90.0)
  saveProg();
  saved();
  touch('run');
  if (P.pm && !P.loop) { P.pm = false; pm.stop(); } // a bar loop keeps the piano clicking into the next pass
  if (P.job && !seamless(P)) { TR.stop(P.job); P.job = null; }
  P.rn++;
  if (!P.off) { P.runs++; (P.rlog || (P.rlog = [])).push({ help: false, hands: P.hands, mode: smode(), e: ST.prog.log[ST.prog.log.length - 1] }); }
  P.sumBar = null;
  P.lastStops = perf ? ps.stops : null;
  afterRun(P, pass);
  // a loop restarts by itself: the result marks stay about 2 s, then the run starts again. Stop / leaving the screen / changing the range clears P.tm.
  if (P.loop && !P.nx && !(inSes(P) && S.ses.over) && P.job && TR.running(P.job) && seamless(P)) P.goNext = true; // on the clock: no pause (after this pass's result)
  else if (P.loop && !P.nx && !(inSes(P) && S.ses.over)) {
    if (P.job) { TR.stop(P.job); P.job = null; }
    P.tm = setTimeout(() => {
      if (S.sp !== P || S.screen !== 'song' || !timed() || P.rs !== 'done' || !P.loop) return;
      rhythmStart(); paintSong();
    }, 2000);
  }
  if (inSes(P) && S.ses.over && !ladBlock()) setTimeout(() => { if (S.sp === P && S.screen === 'song') sesBlockDone(); }, 1500);
  if (perf) {
    const n = sbars().length, whole = P.from === 0 && P.to === n, one = P.hands !== finH(s) ? SV.HAND_LABEL[P.hands] : '';
    const One = one ? one[0].toUpperCase() + one.slice(1) : '';
    let line;
    if (P.win) line = 'Beats ' + winText(P.win) + ': practice for these beats. It does not count toward the bars or the piece.';
    else if (one) line = (P.first ? 'First try today with the ' + one + ': ' + (pass ? 'passed.' : 'not yet.') : 'Practice try with the ' + one + '.') + ' ' + One + ' alone is practice for the piece: its Performance step is both hands.';
    else if (!P.first) line = 'Only the first try of the day counts toward learned. This one is kept as practice.';
    else if (!pass) line = 'First try today: counts as not yet.';
    else if (whole) { const pc = E.pieceCheck(s, PV(s), Date.now(), tzNow()); line = pc.learned ? 'First try today: counts. The piece is learned.' : pc.passed ? 'First try today: counts. Learned check ' + pc.days.length + ' of 2.' : 'First try today: counts. Two passes in a row, then checks on later days.'; }
    else line = 'First try today: counts. Next: more bars, then the whole piece.';
    if (!pass && J.why(true)) line = 'Not passed: ' + J.why(true) + '. ' + line;
    const bad = badBars(J);
    P.res = perfRes(P, { ps: psOf(ps, J, pass), sc, pass, j: J, chip: !P.first ? ['mut', 'Practice try'] : pass ? ['ok', 'Passed'] : ['no', 'Not yet'], line, where: J.text.join(' ') + (wkWhere ? ' ' + wkWhere : ''), worst: bad.length ? bad[0][0] : null, extra: lhr.html });
    P.pr = { res: P.res, pass, J, why: pass ? '' : J.why(true), ...perfRows(P, J) };
    const pc = pass && whole && !one && P.first && !P.win ? E.pieceCheck(s, PV(s), Date.now(), tzNow()) : null;
    P.fb = P.win ? 'Practice for these beats: it does not count for the piece.' : one ? 'One hand is practice for the piece: its try is both hands.' : !P.first ? 'Practice: only the first try of the day counts.' : !pass ? 'First try of the day: not yet.' : 'First try of the day: this one counts for the piece.' + (pc ? pc.learned ? ' The piece is learned.' : pc.passed ? ' Learned check ' + pc.days.length + ' of 2.' : '' : '');
    P.fbc = 'mut';
    if (pass && !P.off) P.cleans = (P.cleans || 0) + 1; // a passed Performance run is a clean run of a session block
    return;
  }
  if (!scored(s)) { // warm-ups and drills keep the 0.11 wording
    if (sum.clean) { P.rclean++; P.fb = 'Clean and on time · ' + ((ms.r && ms.r.streak) || 1) + ' in a row'; P.fbc = 'ok'; if (!P.off) P.cleans = (P.cleans || 0) + 1; return; }
    P.rclean = 0;
    const rt = rhythmText(P, sum);
    P.fb = rt.text; P.fbc = sum.extra || sum.issues.some((i) => i.what === 'miss') ? 'bad' : 'warn'; P.sumBar = rt.bar;
    return;
  }
  // graded result. The tempo is never raised behind his back any more (plan F11: the +10 % ladder jump); the ladder still
  // records passes (piece.js reads them from the runs), and a tempo offer (tempo.js) asks between runs: one tap takes it.
  const bpmNow = Math.round(songBpm(s) * 10) / 10, bpmT = Math.round(bpmNow);
  P.offer = P.win ? null : offerOf(P);
  let lad;
  if (P.win) lad = (pass ? 'Passed' : 'Not yet') + ' at ' + bpmT + ' bpm. A beat window is practice: the tempo ladder of these bars stays as it was.';
  else lad = pass ? `Pass at ${bpmT} bpm.` : `Not yet at ${bpmT} bpm${J.why(false) ? ': ' + J.why(false) : ''}.`;
  if (P.offer) lad += ' ' + P.offer.why;
  { const bad = badBars(J);
    P.res = perfRes(P, { ps: psOf(ps, J, pass), sc, pass, j: J, chip: pass ? ['ok', 'Passed'] : ['no', 'Not yet'], line: lad, where: J.text.join(' ') + (wkWhere ? ' ' + wkWhere : ''), worst: bad.length ? bad[0][0] : null, extra: lhr.html, offer: P.offer }); }
  if (pass) P.rclean++; else P.rclean = 0;
  if (pass && !P.off && P.o && P.o.rtst) P.cleans = (P.cleans || 0) + 1; // the trainer's Guided step of a Rhythm block counts its passes (0.70.0)
  // the trainer (W2-E): one short line and the Result sheet, no card after a try (Viktor 2026-12-17)
  if (rtAfter(P, { J, pass, perf: false, tempoLine: judgeTempo(P, J), say: J.text.concat(wkWhere ? [wkWhere] : []), lad, conf: confText(P), spread: ps.m ? ps.m.spread : null })) return;
  const cleanRun = pass && !J.hitches.length && N.rhy.on === N.rhy.total && !J.issues.length && !nx;
  if (cleanRun) { P.fb = 'Clean and on time · ' + ((ms.r && ms.r.streak) || 1) + ' in a row'; P.fbc = 'ok'; if (!P.off) P.cleans = (P.cleans || 0) + 1; return; }
  P.fb = J.text.join(' ');
  P.fbc = pass ? 'ok' : nx || nmiss ? 'bad' : 'warn';
  { const bad = badBars(J); P.sumBar = bad.length ? bad[0][0] : null; }
  if (pass && !P.off) P.cleans = (P.cleans || 0) + 1; // a pass with one missed note or one extra key counts for a block as well
}
