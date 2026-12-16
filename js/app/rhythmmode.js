// js/app/rhythmmode.js: Songs Rhythm mode and the performance results.. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import * as LP from '../lpview.js';
import * as SV from '../songview.js';
import { $, S, saveCfg, saveProg } from './store.js';
import { PV, SC, armed, barAt, beatMsOf, finH, kgOn, latGuess, latMs, metroWant, perBarOf, pidOf, running, sbars, scored, setTempo, smode, songBpm, sview, tempoPct, timed, winText } from './songcore.js';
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
  const bpm = Math.round(songBpm(P.song));
  P.pm = metroWant() || bpm < 60 ? pmGo(bpm, perBarOf()) : false;
  if (was && !P.pm) pm.stop();
  P.snap = null;
  P.lat = P.pm ? 0 : latMs().ms;
  if (!P.pm && metroWant() && ST.actx) {
    // variant C: the app clicks at once; accents every bar from Start
    const bm = beatMsOf(P.song), t = performance.now() + 120;
    P.gr = { t, bm, k: 0, last: 0, per: perBarOf() };
    P.rs = 'click';
  }
}

// The first key that belongs to the first note sets the clock. With a click running it lands on the nearest click.
function rhythmGo(t) {
  const P = S.sp;
  const bm = P.pm ? 60000 / Math.round(songBpm(P.song)) : beatMsOf(P.song), bs = sbars(), b0 = bs[P.from]; // the piano's tempo is whole bpm
  const end = P.win ? Math.max(P.win[1], ...P.notes.map((n) => n.t + n.d)) : P.to >= bs.length ? bs[bs.length - 1].t + bs[bs.length - 1].len : bs[P.to].t;
  // With the piano's metronome the line goes on the piano's nearest beat, not on the key: the first note is judged like the others.
  // The beat is estimated (on-message sent + measured round trip); the piano sends no clock.
  const g = P.pm ? pm.grid() : P.gr;
  const frac = (((P.wt - b0.t) % 1) + 1) % 1;
  let at = t;
  if (g && Math.abs(g.bm - bm) < 0.5) { at = E.gridSnap(t, g.t, bm, frac); P.snap = Math.round(at - t); if (P.pm) P.pmRtt = pm.state().rtt; }
  // 0.25.4: the piano's beat is only an estimate (toggle send time + round trip; the FP-10 does not say when it clicks).
  // When the first note is not on that estimated beat (outside the on-time window) the estimate is not trusted: the line
  // starts on the first note itself. Viktor's FP-10, 2026-12-11: the first note snapped up to half a beat off and every
  // note of a right run came out missed.
  if (P.pm && Math.abs(at - t) > Math.max(E.TIMING_DEFAULTS.okMinMs, E.TIMING_DEFAULTS.ok * bm)) { at = t; P.snap = null; }
  P.t0 = at - (P.wt - b0.t) * bm;
  P.bm = bm;
  P.kg = kgOn(P);
  P.T = E.createTiming({ notes: P.notes, beatMs: bm, t0: P.t0, fromBeat: b0.t, loop: !!P.loop, ...(P.kg ? { kg: true, barStarts: bs.map((b) => b.t) } : {}) });
  P.st = new Map(P.T.states.map((x) => [x.n, x]));
  // clicks from the next beat after the first note (the piano already sounds that one); below 60 bpm the click stays on even with the switch off.
  // With the switch off the first bar after the first note still clicks (0.14.0): without a count-in it is the only way to hear the tempo.
  let first = Math.floor(P.wt - b0.t + 1e-6) + 1;
  if (P.gr) while (P.t0 + first * bm < P.gr.last + bm / 4) first++; // the running click already sounded these
  P.click = { next: first, end: end - b0.t, perBar: Math.round(b0.len), always: 60000 / bm < 60 || P.kg, lead: first + Math.max(2, Math.round(b0.len)) };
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

function perfRes(P, r) {
  const sb = sbars(), sh = curShown();
  return LP.performResult({ from: P.from, to: P.to, hands: P.hands, tempo: tempoPct(P.song), ps: r.ps, pass: r.pass, chip: r.chip, conf: confText(P), line: r.line, where: r.where || '', chg: P.chg, tempoLine: perfTempo(P, r.sc), barT: (b) => sb[b].t, loop: r.worst, loopMode: learnModeOf(sh), extra: r.extra });
}

// Keep Going result of a finished run (timing.js summary with o.kg): what the result block says and what the run stores.
function kgRes(P, sum) {
  const bs = sbars(), lost = sum.lost || [];
  const back = lost.length > 0 && lost.every((L) => L.first);
  const bars = (n) => n + (n === 1 ? ' bar' : ' bars');
  const say = !lost.length ? '' : lost.every((L) => L.back != null) ? (lost.length === 1 ? 'Lost the place once, at bar ' + (lost[0].bar + 1) + ', back in after ' + bars(Math.max(1, lost[0].backBar - lost[0].bar)) + '.' : 'Lost the place ' + lost.length + ' times, back in every time.') : 'Lost the place at bar ' + (lost[lost.length - 1].bar + 1) + ' and did not come back in.';
  return {
    lost, back, say, inTime: sum.bars.inTime, total: sum.bars.total, counted: sum.issues.length + sum.extra + lost.length, raw: sum.raw.issues + sum.raw.extra,
    backText: lost.map((L) => (L.back == null ? 'not back' : bars(Math.max(1, L.backBar - L.bar)))).join(', '),
    rec: { lost: lost.map((L) => ({ bar: L.bar, beats: L.beats })), back, inTime: sum.bars.inTime, bars: sum.bars.total },
    barLen: bs[P.from] ? bs[P.from].len : 4,
  };
}

// One 'lost' row per bar with notes inside a loss, so the per-bar records (runBars) never call such a bar clean.
function kgIssues(P) {
  const seen = new Set(), out = [];
  P.T.states.forEach((x, k) => { if (x.kgx === undefined) return; const b = barAt(x.n.t); if (seen.has(b)) return; seen.add(b); out.push({ bar: b, m: x.n.m, h: x.n.h, what: 'lost', ms: 0, k }); });
  return out;
}

// Keep Going line on the song screen: before a run what it is, during a run where he is (bar row, lit entry point).
// Keep Going: the note states as the screen shows them; notes inside a loss carry no mark (one event, not a row of ✕)
export const kgView = (P) => (P.kg && P.T && P.T.states.some((x) => x.kgx !== undefined) ? new Map([...P.st].map(([n, x]) => [n, x.kgx !== undefined ? { ...x, j: null, press: null, rel: null, short: false } : x])) : P.st);

// The onset to join on while he is lost (lit like the next note in Learn), else null.
export const kgEntry = (P) => { if (!P.kg || !P.T || !running(P)) return null; const k = P.T.kgNow(); return k.lost ? k.entry : null; };

export function kgHtml(P) {
  if (!kgOn(P) || (P.rs === 'done' && P.kg)) return '';
  const run = running(P) && P.kg && P.T;
  const lit = smode() === 'rhythm' && sview() !== 'blank'; // notes on screen: the entry point is lit there
  if (!run) return SV.kgLive({ say: 'Keep going is on: the click does not stop.', sub: lit ? 'If you slip, do not stop. Wait for the lit notes at the next bar and join.' : 'If you slip, do not stop. Wait for the next bar and join on its first beat.' });
  const k = P.T.kgNow(), now = performance.now() - (P.lat || 0), cb = Math.max(P.from, Math.min(P.to - 1, barAt(P.T.beatAt(now))));
  const lostBars = new Set();
  for (const x of P.T.states) if (x.kgx !== undefined && x.at <= now) lostBars.add(barAt(x.n.t));
  const eb = k.lost && k.entry != null ? barAt(k.entry) : null;
  const n = P.to - P.from, w = Math.min(n, 12), a = Math.max(P.from, Math.min(P.to - w, cb - 3));
  const cells = [];
  for (let b = a; b < a + w; b++) cells.push({ b, k: b === eb ? 'entry' : lostBars.has(b) && b <= cb ? 'lost' : b < cb ? 'past' : b === cb ? 'play' : '' });
  const bs = sbars(), mid = eb != null && bs[eb] && Math.abs(bs[eb].t - k.entry) > 1e-6;
  let say, sub;
  if (k.lost && eb != null) { say = 'Lost the place. Come back in at bar ' + (eb + 1) + '.'; sub = (!lit ? 'Join on ' + (mid ? 'the long note in bar ' + (eb + 1) : 'the first beat of bar ' + (eb + 1)) : mid ? 'Join on the lit note in bar ' + (eb + 1) : 'Bar ' + (eb + 1) + ' starts on the lit notes') + '. Nothing is counted until you are back.'; }
  else if (k.lost) { say = 'Lost the place. Play on to the end.'; sub = 'No bar is left to join; the click goes on.'; }
  else if (k.back != null) { const nb = Math.max(1, barAt(k.back) - barAt(k.from)); say = 'Back in after ' + nb + (nb === 1 ? ' bar' : ' bars') + '. Keep going.'; sub = 'One slip is one event, not a row of mistakes.'; }
  else { say = 'Play on. The click does not stop.'; sub = 'If you slip, do not stop: wait for the next bar and join.'; }
  return SV.kgLive({ say, sub, cells });
}

export function rhythmEnd(t) {
  const P = S.sp, s = P.song, perf = smode() === 'perf';
  const sum = P.T.summary((n) => barAt(n.t));
  P.rs = 'done';
  P.live = false;
  const wk = wkMake(P), wkWhere = wk.groups.slice(0, 2).map((g) => `Bar ${barAt(g.t) + 1}, note ${E.noteInBar(s.notes, sbars(), g.n)}: you played ${g.played.map(nm).join(', ')} for ${nm(g.want)}.`).join(' ');
  const key = E.rangeKey(P.from, P.to);
  const LR = E.ladderRules(s), L0 = perf || !scored(s) || P.win ? null : E.rhythmLadder(PV(s), s.id, P.from, P.to, P.hands, LR);
  const sc = E.rhythmScore(P.T, { beatMs: P.bm });
  // the Perform measures for Rhythm too (0.40.0: Rhythm = Perform with the notes shown); Rhythm keeps its own pass rule
  const ps = E.perfScore(P.T, { beatMs: P.bm, presses: P.keys.map((k) => k[0] + P.t0), end: t - (P.lat || 0), barOf: (n) => barAt(n.t), ped: P.ped || [] });
  const kg = P.kg ? kgRes(P, sum) : null; // Keep Going: a loss = one event; a run with a loss never passes (tempo gate)
  const pass = perf ? ps.pass && !(kg && kg.lost.length) : sc.pass;
  const lhr = lhResult(P); // left hand (0.20.0): chord changes on time, Balance, Pedal
  P.chg = lhr.chg;
  const scs = { on: sc.onBeat, total: sc.total, missed: sc.missed, extra: sc.extra, long: sc.lengths.total, short: sc.lengths.short, tempo: sc.tempo, pace: sc.pace };
  const ms = E.recordRun(ST.prog, pidOf(P), key, { ...runRes(P), errs: sum.issues.length + sum.extra + (kg ? kg.lost.length : 0), extra: sum.extra, rhythm: kg ? sum.issues.concat(kgIssues(P)) : sum.issues, ...(kg ? { kg: kg.rec } : {}), dev: P.T.states.map((x) => (x.j && x.j !== 'miss' ? x.d : null)), ms: Math.round(t - P.t0), missed: [...new Set(sum.issues.map((i) => i.m))], pass, sc: scs, ...(perf ? { stops: ps.stops.length, notes: ps.notes } : {}), pf: ps.fields, ...(P.ped && P.ped.length ? { ped: P.ped.map((e) => [Math.round(e.t - P.t0), e.down ? 1 : 0]) } : {}) }, Date.now(), sbars(), { song: P.song });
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
    const bad = new Map();
    for (const i of sum.issues) bad.set(i.bar, (bad.get(i.bar) || 0) + 1);
    const worst = [...bad.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([b, k]) => (b + 1) + ' (' + k + ')');
    P.res = perfRes(P, { ps, sc, pass, chip: !P.first ? ['mut', 'Practice run'] : pass ? ['ok', 'Passed'] : ['no', 'Not yet'], line, where: (worst.length ? 'Most notes off in bar ' + worst.join(', bar ') + '.' : '') + (wkWhere ? ' ' + wkWhere : ''), worst: worst.length ? [...bad.entries()].sort((a, b) => b[1] - a[1])[0][0] : null, extra: lhr.html });
    P.fb = wk.groups.length ? (pass ? 'Passed' : 'Not yet') + ': ' + E.wrongCount(wk.groups) + ' (list below).' : ''; P.fbc = pass ? 'ok' : 'warn';
    if (kg) { P.res = SV.kgResult(kg) + P.res; if (kg.lost.length) { P.fb = kg.say; P.fbc = 'warn'; } }
    if (pass && !P.off) P.cleans = (P.cleans || 0) + 1; // a passed Performance run is a clean run of a session block
    return;
  }
  if (kg) P.res = SV.kgResult(kg);
  if (!scored(s)) { // warm-ups and drills keep the 0.11 wording
    if (sum.clean) { P.rclean++; P.fb = 'Clean and on time · ' + ((ms.r && ms.r.streak) || 1) + ' in a row'; P.fbc = 'ok'; if (!P.off) P.cleans = (P.cleans || 0) + 1; return; }
    P.rclean = 0;
    const rt = rhythmText(P, sum);
    P.fb = kg && kg.lost.length ? kg.say + (sum.issues.length + sum.extra ? ' ' + rt.text : '') : rt.text; P.fbc = sum.extra || sum.issues.some((i) => i.what === 'miss') ? 'bad' : 'warn'; P.sumBar = rt.bar;
    return;
  }
  // graded result and the tempo ladder of this range: two passes in a row at the ladder tempo raise it 10 %
  const L1 = P.win ? null : E.rhythmLadder(PV(s), s.id, P.from, P.to, P.hands, LR), tp = tempoPct(s);
  let lad;
  if (P.win) lad = (pass ? 'Passed' : 'Not yet') + ' at ' + Math.round(tp) + ' %. A beat window is practice: the tempo ladder of these bars stays as it was.';
  else if (tp < L0.tempo - 0.5) lad = `At ${Math.round(tp)} %: below this range's ladder tempo (${L0.tempo} %), so it does not count there.`;
  else if (L1.done) lad = `Passed twice at ${LR.rhythmMax} %: the ladder is done.`;
  else if (L1.tempo > L0.tempo) { lad = pass && L0.passes >= 1 ? `Pass 2 of 2 at ${L0.tempo} %. Next run at ${L1.tempo} %.` : `Clean at ${tp} %: this range's ladder ${tp >= L1.tempo ? 'is now at' : 'moves to'} ${L1.tempo} %.`; if (tp < L1.tempo) { setTempo(s, L1.tempo); saveCfg(); tempoShow(s); } }
  else if (pass) lad = `Pass ${L1.passes} of 2 at ${L1.tempo} %. ` + (L1.tempo >= LR.rhythmMax ? 'One more pass and the ladder is done.' : `One more pass raises the tempo to ${Math.min(LR.rhythmMax, L1.tempo + LR.rhythmStep)} %.`);
  else lad = `Not yet at ${tp} %. Passes so far: ${L1.passes} of 2.`;
  { const bad = new Map(); for (const i of sum.issues) bad.set(i.bar, (bad.get(i.bar) || 0) + 1); const wb = [...bad.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    P.res = (kg ? SV.kgResult(kg) : '') + perfRes(P, { ps, sc, pass, chip: pass ? ['ok', 'Passed'] : ['no', 'Not yet'], line: lad, where: wkWhere, worst: wb ? wb[0] : null, extra: lhr.html }); }
  if (pass) P.rclean++; else P.rclean = 0;
  if (sum.clean) { P.fb = 'Clean and on time · ' + ((ms.r && ms.r.streak) || 1) + ' in a row'; P.fbc = 'ok'; if (!P.off) P.cleans = (P.cleans || 0) + 1; return; }
  const rt = rhythmText(P, sum);
  P.fb = kg && kg.lost.length ? kg.say + (sum.issues.length + sum.extra ? ' ' + rt.text : '') : rt.text;
  P.fbc = pass ? 'ok' : sum.extra || sum.issues.some((i) => i.what === 'miss') ? 'bad' : 'warn';
  P.sumBar = rt.bar;
  if (pass && !P.off) P.cleans = (P.cleans || 0) + 1; // a pass with one missed note or one extra key counts for a block as well
}
