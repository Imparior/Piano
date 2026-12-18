// js/app/rhythmmode.js: Songs Rhythm mode and the performance results.. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import * as LP from '../lpview.js';
import * as SV from '../songview.js';
import { $, S, cfg, saveCfg, saveProg } from './store.js';
import { PV, SC, armed, barAt, beatMsOf, finH, latGuess, latMs, metroWant, perBarOf, pidOf, running, sbars, scored, smode, songBpm, sview, tempoPct, timed, unitOf, winText } from './songcore.js';
import { afterRun, nm, runRes, startRun } from './songrun.js';
import { audio, stopListen } from './listen.js';
import { sesBlockDone, tzNow } from './today.js';
import { pm, pmGo, touch } from './hub.js';
import { ST } from './state.js';
import { appTimed } from './joinhands.js';
import { confText, curShown, learnModeOf, paintSong } from './songpaint.js';
import { wkMake } from './wrongkey.js';
import { lhResult } from './accomp.js';
import { ladBlock } from './ladder.js';

// The tempo control shows the tempo in force (after the app raised it: warm-ups, the Rhythm ladder).
export function tempoShow(s) {
  const tv = $('tpv'), ti = document.querySelector('[data-act=song-tempo]'), tb = $('tpb');
  if (tv) tv.textContent = Math.round(tempoPct(s)) + '%';
  if (ti) ti.value = Math.min(100, tempoPct(s));
  if (tb && document.activeElement !== tb) tb.value = Math.round(songBpm(s));
}


/* Rhythm and Performance start (Viktor 2026-12-10, start variant C; no count-in since 0.11.2): with the metronome on, the
   click runs from Start and he comes in on any click; the first note lands on the nearest click. With the metronome off
   the line waits on the first note and the first key of that note starts it (as 0.11.2). With Metronome on piano the
   piano clicks and the first note goes on its nearest estimated beat. */
export function rhythmStart() {
  const P = S.sp;
  P.fb = ''; P.fbc = ''; P.res = ''; P.nx = null;
  const was = P.pm;
  startRun(true);
  if (!P.notes.length) { if (was) { P.pm = false; pm.stop(); } return; }
  stopListen();
  try { audio(); latGuess(); } catch (_) { /* no sound: the line still moves */ }
  P.wt = Math.min(...P.notes.map((n) => n.t));
  P.rs = 'wait';
  P.first = smode() === 'perf' && !P.win ? E.firstTry(PV(P.song), P.song.id, P.from, P.to, P.hands, Date.now(), tzNow()) : null;
  // Metronome on piano: the piano clicks from Start, while the line waits; the first note then puts the line on the piano's beat
  const bpm = Math.round(songBpm(P.song)), u = unitOf(); // u: the click is a dotted quarter in 12/8 (songcore clickUnit)
  P.pm = metroWant() || bpm < 60 ? pmGo(Math.round(songBpm(P.song) / u), perBarOf()) : false;
  if (was && !P.pm) pm.stop();
  P.snap = null;
  P.lat = P.pm ? 0 : latMs().ms;
  if (!P.pm && metroWant() && ST.actx) {
    // variant C: the app clicks at once; accents every bar from Start
    const bm = beatMsOf(P.song) * u, t = performance.now() + 120;
    P.gr = { t, bm, k: 0, last: 0, per: perBarOf() };
    P.rs = 'click';
  }
}

// The first key that belongs to the first note sets the clock. With a click running it lands on the nearest click.
function rhythmGo(t) {
  const P = S.sp;
  const u = unitOf(); // quarters per click: 1, a dotted quarter (1.5) in 6/8 and 12/8
  const bm = P.pm ? 60000 / Math.round(songBpm(P.song) / u) / u : beatMsOf(P.song), bs = sbars(), b0 = bs[P.from]; // the piano's tempo is whole bpm (of its clicks)
  const cm = bm * u; // ms per click
  const end = P.win ? Math.max(P.win[1], ...P.notes.map((n) => n.t + n.d)) : P.to >= bs.length ? bs[bs.length - 1].t + bs[bs.length - 1].len : bs[P.to].t;
  // With the piano's metronome the line goes on the piano's nearest beat, not on the key: the first note is judged like the others.
  // The beat is estimated (on-message sent + measured round trip); the piano sends no clock.
  const g = P.pm ? pm.grid() : P.gr;
  const frac = ((((P.wt - b0.t) / u) % 1) + 1) % 1;
  let at = t;
  if (g && Math.abs(g.bm - cm) < 0.5) { at = E.gridSnap(t, g.t, cm, frac); P.snap = Math.round(at - t); if (P.pm) P.pmRtt = pm.state().rtt; }
  // 0.25.4: the piano's beat is only an estimate (toggle send time + round trip; the FP-10 does not say when it clicks).
  // When the first note is not on that estimated beat (outside the on-time window) the estimate is not trusted: the line
  // starts on the first note itself. Viktor's FP-10, 2026-12-11: the first note snapped up to half a beat off and every
  // note of a right run came out missed.
  if (P.pm && Math.abs(at - t) > Math.max(E.TIMING_DEFAULTS.okMinMs, E.TIMING_DEFAULTS.ok * bm)) { at = t; P.snap = null; }
  P.t0 = at - (P.wt - b0.t) * bm;
  P.bm = bm;
  P.T = E.createTiming({ notes: P.notes, beatMs: bm, t0: P.t0, fromBeat: b0.t, loop: !!P.loop });
  P.st = new Map(P.T.states.map((x) => [x.n, x]));
  // clicks from the next beat after the first note (the piano already sounds that one); below 60 bpm the click stays on even with the switch off.
  // With the switch off the first bar after the first note still clicks (0.14.0): without a count-in it is the only way to hear the tempo.
  // 0.63.0: the clicks are the beats of each bar (clickList), so a range over a change of metre (Nuvole Bianche 4/4 to 12/8)
  // clicks quarters, then dotted quarters, the accent on each bar's first beat
  const list = E.clickList(bs, P.from, end);
  let first = list.findIndex((c) => c.b > P.wt - b0.t + 1e-6);
  if (first < 0) first = list.length;
  if (P.gr) while (first < list.length && P.t0 + list[first].b * bm < P.gr.last + cm / 4) first++; // the running click already sounded these
  P.click = { list, next: first, always: 60000 / bm < 60, lead: first + Math.max(2, Math.round(b0.len / E.clickUnit(b0))) };
  P.gr = null;
  P.rs = 'run';
  P.live = true;
  appTimed(P, b0);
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

// Key in Rhythm / Performance. Times are shifted back by the calibrated delay when the app clicks (P.lat).
export function rhythmKey(m, on, t, vel) {
  const P = S.sp;
  t -= P.lat || 0;
  if (!on) { P.extra.delete(m); if (P.T) P.T.release(m, t); return; }
  if (armed(P)) {
    if (!P.notes.some((n) => n.m === m && n.t < P.wt + 1e-6)) return; // only the first note starts the line
    rhythmGo(t);
  }
  if (!running(P)) return;
  const r = P.T.press(m, t);
  if (r.type === 'ignored') return;
  P.down.set(m, P.keys.length);
  P.keys.push([Math.round(t - P.t0), m, vel, null, r.type === 'note' ? r.s.n.t : null, r.type === 'note' ? 1 : 0]);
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
  return LP.performResult({ from: P.from, to: P.to, hands: P.hands, tempo: tempoPct(P.song), bpm: Math.round(songBpm(P.song)), ps: r.ps, pass: r.pass, chip: r.chip, conf: confText(P), line: r.line, where: r.where || '', chg: P.chg, tempoLine: r.j ? judgeTempo(P, r.j) : perfTempo(P, r.sc), barT: (b) => sb[b].t, loop: r.worst, loopMode: learnModeOf(sh), extra: r.extra, j: r.j || null, offer: r.offer || null });
}

// The fair judge of a finished run (rjudge.js, W1 B of the Rhythm Trainer plan): one slip is one event, a wrong key on time
// is a wrong note (not missed + extra), Performance without a click is read at his own tempo. Rhythm mode always has a clock
// (the moving line); Performance has one only when something clicks (app, piano, or the click under 60 bpm).
export function judgeOf(P) {
  const bs = sbars(), b0 = bs[P.from];
  const clock = smode() !== 'perf' || !!(P.pm || metroWant() || (P.click && P.click.always));
  return E.judgeRun({ notes: P.notes, keys: P.keys.map((k) => ({ t: k[0] + P.t0, m: k[1], hold: k[3] })), beatMs: P.bm, t0: P.t0, fromBeat: b0.t, clock, bars: bs });
}

// The judge's numbers as stored in the run (field rt, plan "Data"): small, enough to rebuild the result later
export const rtOf = (J) => {
  const N = J.numbers;
  return { v: 1, j: { clk: J.clock ? 1 : 0, own: N.rhy.own ? 1 : 0, on: N.rhy.on, pl: N.rhy.played, n: N.rhy.total, ...(N.notes ? { w: N.notes.wrong, m: N.notes.missed, x: N.notes.extra } : {}), hit: J.hitches.map((h) => [h.bar, h.beat, h.ms]), st: J.stops.map((x) => [x.bar, x.beat, x.ms]), stab: N.stab, pace: N.pace, bpm: N.bpm, sync: N.sync ? N.sync.ms : null, late: N.tend.late, behind: N.behind, ...(J.ignoredClick ? { ign: 1 } : {}) } };
};

// A tempo offer from the last judged runs of these bars, hands and mode (tempo.js; between runs only, one tap takes it)
function offerOf(P) {
  if (cfg.metro && cfg.metro.adapt === false) return null; // the switch comes with the metronome sheet (W2 C)
  const key = E.rangeKey(P.from, P.to), id = pidOf(P), mode = smode();
  const runs = (ST.prog.log || []).filter((e) => e && e.song === id && e.range === key && e.hands === P.hands && e.mode === mode && !e.ab && !e.win && e.rt && e.rt.j).slice(-5)
    .map((e) => { const j = e.rt.j; return { bpm: e.bpm, onTime: j.pl ? j.on / j.pl : 0, stops: j.st.length, hitches: j.hit.length, stab: j.stab, late: j.late, pace: j.clk && !j.own ? j.pace : null }; });
  return E.tempoOffer(runs, Math.round(songBpm(P.song) * 10) / 10, P.song.bpm);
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
  const P = S.sp, s = P.song, perf = smode() === 'perf';
  if (!P.live) { P.rs = 'done'; return; } // a run broken off (switched, stopped) is already logged: never twice (audit F10, 17 Dec 22:42)
  const sum = P.T.summary((n) => barAt(n.t));
  const J = judgeOf(P), N = J.numbers;
  P.rs = 'done';
  P.live = false;
  const wk = wkMake(P), wkWhere = wk.groups.slice(0, 2).map((g) => `Bar ${barAt(g.t) + 1}, note ${E.noteInBar(s.notes, sbars(), g.n)}: you played ${g.played.map(nm).join(', ')} for ${nm(g.want)}.`).join(' ');
  const key = E.rangeKey(P.from, P.to);
  const LR = E.ladderRules(s), L0 = perf || !scored(s) || P.win ? null : E.rhythmLadder(PV(s), s.id, P.from, P.to, P.hands, LR);
  const sc = E.rhythmScore(P.T, { beatMs: P.bm });
  // the Perform measures for Rhythm too (0.40.0: Rhythm = Perform with the notes shown); Rhythm keeps its own pass rule
  const ps = E.perfScore(P.T, { beatMs: P.bm, presses: P.keys.map((k) => k[0] + P.t0), end: t - (P.lat || 0), barOf: (n) => barAt(n.t), ped: P.ped || [] });
  const pass = perf ? J.passPerf : J.passRhythm;
  const lhr = lhResult(P); // left hand (0.20.0): chord changes on time, Balance, Pedal
  P.chg = lhr.chg;
  // sc (0.40.0 fields) now from the judge: on / total are onsets (a chord is one), missed / extra are notes
  const nx = N.notes ? N.notes.extra : J.extra.length, nmiss = N.notes ? N.notes.missed + N.notes.wrong : 0;
  const pace = N.pace, tw = pace == null || N.rhy.own ? sc.tempo : pace > 1.05 ? 'rushing' : pace < 0.95 ? 'dragging' : 'steady';
  const scs = { on: N.rhy.on, total: N.rhy.total, missed: nmiss, extra: nx, long: N.hold.judged, short: N.hold.short, tempo: tw, pace: pace ?? sc.pace, u: 'onset' };
  const ms = E.recordRun(ST.prog, pidOf(P), key, { ...runRes(P), errs: J.issues.length + nx, extra: nx, rhythm: J.issues, dev: P.T.states.map((x) => (x.j && x.j !== 'miss' ? x.d : null)), ms: Math.round(t - P.t0), missed: [...new Set(J.issues.filter((i) => i.what === 'miss' || i.what === 'wrong').map((i) => i.m))], pass, sc: scs, ...(perf ? { stops: J.stops.length, notes: N.notes ? N.notes.share : 1 } : {}), pf: ps.fields, rt: rtOf(J), ...(P.ped && P.ped.length ? { ped: P.ped.map((e) => [Math.round(e.t - P.t0), e.down ? 1 : 0]) } : {}) }, Date.now(), sbars(), { song: P.song });
  saveProg();
  touch('run');
  if (P.pm && !P.loop) { P.pm = false; pm.stop(); } // a bar loop keeps the piano clicking into the next pass
  P.rn++;
  if (!P.off) { P.runs++; (P.rlog || (P.rlog = [])).push({ help: false, e: ST.prog.log[ST.prog.log.length - 1] }); }
  P.sumBar = null;
  P.lastStops = perf ? ps.stops : null;
  afterRun(P, pass);
  // a loop restarts by itself: the result marks stay about 2 s, then the run starts again. Stop / leaving the screen / changing the range clears P.tm.
  if (P.loop && !P.nx && !(S.ses.on && S.ses.over)) {
    P.tm = setTimeout(() => {
      if (S.sp !== P || S.screen !== 'song' || !timed() || P.rs !== 'done' || !P.loop) return;
      rhythmStart(); paintSong();
    }, 2000);
  }
  if (S.ses.on && S.ses.over && !ladBlock()) setTimeout(() => { if (S.sp === P && S.screen === 'song') sesBlockDone(); }, 1500);
  if (perf) {
    const n = sbars().length, whole = P.from === 0 && P.to === n, one = P.hands !== finH(s) ? SV.HAND_LABEL[P.hands] : '';
    const One = one ? one[0].toUpperCase() + one.slice(1) : '';
    let line;
    if (P.win) line = 'Beats ' + winText(P.win) + ': practice for these beats. It does not count toward the bars or the piece.';
    else if (one) line = (P.first ? 'First try today with the ' + one + ': ' + (pass ? 'passed.' : 'not yet.') : 'Practice run with the ' + one + '.') + ' ' + One + ' alone is practice for the piece: its Performance step is both hands.';
    else if (!P.first) line = 'Only the first try of the day counts toward learned. This one is kept as practice.';
    else if (!pass) line = 'First try today: counts as not yet.';
    else if (whole) { const pc = E.pieceCheck(s, PV(s), Date.now(), tzNow()); line = pc.learned ? 'First try today: counts. The piece is learned.' : pc.passed ? 'First try today: counts. Learned check ' + pc.days.length + ' of 2.' : 'First try today: counts. Two passes in a row, then checks on later days.'; }
    else line = 'First try today: counts. Next: more bars, then the whole piece.';
    const bad = badBars(J);
    P.res = perfRes(P, { ps: psOf(ps, J, pass), sc, pass, j: J, chip: !P.first ? ['mut', 'Practice run'] : pass ? ['ok', 'Passed'] : ['no', 'Not yet'], line, where: J.text.join(' ') + (wkWhere ? ' ' + wkWhere : ''), worst: bad.length ? bad[0][0] : null, extra: lhr.html });
    P.fb = wk.groups.length ? (pass ? 'Passed' : 'Not yet') + ': ' + E.wrongCount(wk.groups) + ' (list below).' : ''; P.fbc = pass ? 'ok' : 'warn';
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
  else lad = (pass ? `Pass at ${bpmT} bpm` : `Not yet at ${bpmT} bpm`) + (L0 && !L0.done ? ` · this range: ${Math.min(2, (E.rhythmLadder(PV(s), s.id, P.from, P.to, P.hands, LR).passes || 0))} of 2 passes at ${L0.tempo} %` : '') + '.';
  if (P.offer) lad += ' ' + P.offer.why;
  { const bad = badBars(J);
    P.res = perfRes(P, { ps: psOf(ps, J, pass), sc, pass, j: J, chip: pass ? ['ok', 'Passed'] : ['no', 'Not yet'], line: lad, where: J.text.join(' ') + (wkWhere ? ' ' + wkWhere : ''), worst: bad.length ? bad[0][0] : null, extra: lhr.html, offer: P.offer }); }
  if (pass) P.rclean++; else P.rclean = 0;
  const cleanRun = pass && !J.hitches.length && N.rhy.on === N.rhy.total && !J.issues.length && !nx;
  if (cleanRun) { P.fb = 'Clean and on time · ' + ((ms.r && ms.r.streak) || 1) + ' in a row'; P.fbc = 'ok'; if (!P.off) P.cleans = (P.cleans || 0) + 1; return; }
  P.fb = J.text.join(' ');
  P.fbc = pass ? 'ok' : nx || nmiss ? 'bad' : 'warn';
  { const bad = badBars(J); P.sumBar = bad.length ? bad[0][0] : null; }
  if (pass && !P.off) P.cleans = (P.cleans || 0) + 1; // a pass with one missed note or one extra key counts for a block as well
}
