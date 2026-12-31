// js/app/flowguide.js: Guided Flow at a fixed tempo (stage F6, brief §4). The click, the count, the app's soft piano guide
// and the lit beat run on the one clock (transport.js); his keys are collected by the same pass as Free Flow
// (engine/flowrun.js) and judged against the click (flow.js `grid`). The click never waits and never restarts: he loses a
// beat, it goes on, he comes in again anywhere.
//
// P.flow.g (while a guided run goes on) = { src 'phone' | 'piano', J (the transport job; null while the piano's click
//   waits for his first key), bpm, mpb (ms per quarter), lat, b0 (song beat of the first bar), total (beats of the range),
//   bar (beats of its first bar), loop, k (the loop pass being judged), kq (keys that already belong to the next pass),
//   first (the notes of the first onset), counts (the count of each bar), over (the clock reached its end) }
// With the piano's metronome (cfg.metro.src 'piano', Metronome on piano on) the piano clicks and the phone stays silent:
// no count-in, the grid is put on the piano's beat at his first key, as Rhythm does.
import * as E from '../engine/index.js';
import { $, S, cfg, held, saveCfg, songLog } from './store.js';
import { ST } from './state.js';
import { latGuess, pidOf, sbars, perBarOf, tid, unitOf } from './songcore.js';
import * as TR from './transport.js';
import { audio, metroDrop, stopListen } from './listen.js';
import { pianoClick, pm, pmGo } from './hub.js';
import { pianoOut, remember } from './replay.js';
import { guidedBegin, guidedDone } from './flowmode.js';
import { paintSong } from './songpaint.js';
import { clickStep, trainOn, trainTempo } from './flowtrain.js';

// Guided, or a step of the Transition Trainer that is played on a click (its own tempo and click, fixed)
export const guided = () => !(S.sp && S.sp.gflow) && (cfg.flow.mode === 'guided' || !!clickStep()); // Start Learning plays Flow free
export function guideCfg() {
  const G = { ...E.GUIDE_DEF, ...(cfg.flow.guide || {}) }, step = clickStep();
  return step ? { ...G, click: true, accent: step === 'metro' && G.accent, eighth: false, piano: false, cin: 1 } : G;
}
// the tempo behaviour (F7): adaptive unless he chose fixed; suggestions on, raising by itself off; how strict
export const tempoCfg = () => ({ mode: cfg.flow.tempoMode === 'fixed' || clickStep() ? 'fixed' : 'adaptive', suggest: cfg.flow.suggest !== false && !trainOn(), raise: !!cfg.flow.raise && !trainOn(), tol: E.FLOW_TOL[cfg.flow.tol] ? cfg.flow.tol : 'normal' });
export const clickPiano = () => cfg.metro.src === 'piano' && pianoClick();
export function guideSet(ch) { cfg.flow.guide = { ...guideCfg(), ...ch }; saveCfg(); }

/* ---------- the tempo ---------- */
let tc = { k: '' };
// { bpm (what the click will do), own (of his recent tries, 0 = none), start (the suggestion), saved }
export function tempoInfo(P) {
  if (clickStep()) return trainTempo(P);
  const id = tid(P.song), saved = (cfg.flow.bpm || {})[id] || 0, log = songLog();
  const k = [id, P.song.id, P.hands, P.from, P.to, saved, log.length, log.length && log[log.length - 1].t].join();
  if (tc.k === k) return tc.v;
  let learn = 0;
  try { const s = E.startPct(log, P.song, P.from, P.to, sbars()); if (s.own) learn = s.bpm; } catch (_) { /* no reading */ }
  tc = { k, v: { ...E.guideTempo({ log, song: P.song.id, hands: P.hands, written: P.song.bpm || 80, saved, learn }), saved } };
  return tc.v;
}
// bpm 0 = back to the suggestion
export function setGuideBpm(P, bpm) {
  const id = tid(P.song);
  cfg.flow.bpm = { ...(cfg.flow.bpm || {}) };
  if (bpm) cfg.flow.bpm[id] = E.clampBpm(bpm); else delete cfg.flow.bpm[id];
  saveCfg();
}

/* ---------- the count of the range on screen ---------- */
let cc = { k: '' };
export function countsOf(P) {
  const k = [P.song.id, P.from, P.to, P.hands, P.notes.length].join();
  if (cc.k !== k || cc.song !== P.song) cc = { k, song: P.song, v: E.countBars(sbars(), P.notes, P.from, P.to) };
  return cc.v;
}

/* ---------- start and stop ---------- */
export function guidedStart(P) {
  const F = P.flow;
  if (!F || F.g || F.pass || !P.steps.length) return;
  stopListen(); metroDrop();
  try { audio(); latGuess(); } catch (_) { /* no sound: the beat is still shown */ }
  const bs = sbars(), G = guideCfg(), u = unitOf();
  let bpm = tempoInfo(P).bpm, mpb = 60000 / bpm;
  const piano = G.click && clickPiano() && pmGo(Math.round(bpm / u), perBarOf());
  if (piano) mpb = 60000 / Math.round(bpm / u) / u; // the piano's tempo is whole clicks a minute
  if (!piano && !ST.actx) return;
  const lens = bs.slice(P.from, P.to).map((b) => b.len);
  const g = {
    src: piano ? 'piano' : 'phone', J: null, mpb, bpm: Math.round(60000 / mpb), lat: E.runLatency(cfg.lat, piano ? 'piano' : 'phone', S.latGuess),
    b0: bs[P.from].t, total: lens.reduce((a, b) => a + b, 0), bar: lens[0], loop: !!cfg.flow.loop || !!clickStep(), k: 0, kq: [],
    first: new Set(P.steps[0].ids), counts: countsOf(P), over: false, lost: false, shown: '',
    // the piano's click keeps its tempo: only the phone's can follow him
    adapt: !piano && tempoCfg().mode === 'adaptive', set: Math.round(60000 / mpb), start: Math.round(60000 / mpb), votes: [], had: 0, line: 0,
  };
  Object.assign(F, { g, wait: 'go', show: false, sel: null, hist: null, note: '', cmp: null });
  F.keyT = performance.now();
  P.fb = '';
  // the first run waits a moment for the counting voice, or its "one" is lost
  if (!piano) g.J = play(P, { cin: G.cin === 2 ? 2 : 1, lead: G.voice && !TR.voiceReady() ? 700 : 150 });
  ST.dirty = true;
}

function play(P, extra) {
  const F = P.flow, g = F.g, G = guideCfg(), bs = sbars();
  const spoken = E.spokenParts(g.counts), phone = g.src === 'phone';
  const comp = (e) => E.metreOf(bs[e.bar ?? P.from]).compound;
  const app = G.piano ? E.sliceNotes(P.song, P.from, P.to, G.hand) : [];
  return TR.play({
    bs, from: P.from, to: P.to, loop: g.loop, mpb: g.mpb, sub: G.eighth || G.voice ? 2 : 1,
    // the piano's metronome clicks: the phone stays silent (0.49.3)
    // the count-in is always heard: the click, or its beats alone when both the click and the voice are off
    click: (e) => phone && (G.click ? e.lvl < 3 || G.eighth : !!e.cin && !G.voice && e.lvl < 3),
    word: phone && G.voice ? (e) => (e.lvl === 3 && (e.cin || !spoken(e)) ? null : TR.countWord(e, comp(e))) : null,
    accent: G.accent, sound: cfg.metro.sound === 'wood' ? 'wood' : 'beep',
    notes: app, noteVol: () => G.vol, out: pianoOut() ? 'midi' : 'phone', sent: remember,
    alive: () => S.screen === 'song' && S.sp === P && P.flow === F && F.g === g,
    onEnd: () => { g.over = true; },
    // the sound stopped (screen off, a call): the click is no longer where he heard it
    onLost: () => { g.lost = true; guidedStop(P, 'left'); F.note = 'The sound was paused (screen off or another app), so the pass ended there.'; paintSong(); },
    ...extra,
  });
}

export function guidedStop(P, why = 'stopped', quiet = false) {
  const F = P.flow, g = F && F.g;
  if (!g) return;
  if (F.pass) guidedDone(P, why);
  kill(g);
  F.g = null;
  F.kqUp = null;
  F.wait = F.res ? 'after' : 'open';
  F.show = !!F.res;
  ST.dirty = true;
  if (!quiet) paintSong();
}
export function kill(g) {
  if (g.J) TR.stop(g.J);
  if (g.src === 'piano') pm.stop();
}

/* ---------- his keys ---------- */
const beatNow = (g, t) => TR.beatAt(g.J, t - g.lat); // the beat he heard at `t`, from the first bar (loops count on)
// the click of the pass that goes on, as align.js reads it: song beat -> ms on the keys' clock
const clickOf = (g) => ({ at: (b) => g.J.perf(g.J.map.timeOf(g.k * g.total + b - g.b0)) + g.lat, beat: () => g.mpb });

function press(P, m, t, vel, up = null) {
  const F = P.flow, g = F.g;
  if (!F.pass) guidedBegin(P, t, g.mpb);
  const r = F.pass.press(m, t, vel);
  if (r.end === 'again' && g.loop) { g.kq.push({ m, t, vel, up }); return; } // the last bar was done: this is the next pass
  if (r.end) return;
  P.idx = Math.min(P.steps.length, r.at + 1);
  if (up != null) F.pass.release(m, up);
}

export function guidedKey(P, m, t, vel) {
  const F = P.flow, g = F.g;
  if (!g.J) { // the piano's click: the first key puts the written beat on the piano's beat
    press(P, m, t, vel);
    place(P, t);
    return;
  }
  const beat = beatNow(g, t);
  if (beat < -0.5) return; // in the count-in: he tries a key, the pass has not begun
  const end = (g.k + 1) * g.total;
  const p = F.pass, near = !p || p.done || p.reach >= p.W.length - E.GUIDE_END.near;
  // his last chord is still on its way: one more key of the chord he is striking, or he is behind the click with notes left
  const kl = p && p.keys[p.keys.length - 1], mine = !!kl && !g.kq.length && (t - kl.t <= Math.max(E.FLOW.groupMin, E.FLOW.group * g.mpb)
    || (!p.done && beatNow(g, kl.t) - g.k * g.total - (p.W[Math.max(0, p.at)].t - g.b0) > E.GUIDE_END.behind));
  if (g.loop && near && !mine && beat >= end - E.GUIDE_END.early && g.first.has(m)) { g.kq.push({ m, t, vel, up: null }); return; }
  press(P, m, t, vel);
}
// a key of the next pass let go before that pass began
export function guidedUp(g, m, t) {
  const k = g.kq.findLast((q) => q.m === m && q.up == null);
  if (k) k.up = t;
}

function place(P, t) {
  const F = P.flow, g = F.g, W = F.pass.W, beat = W[Math.max(0, F.pass.at)].t;
  const u = unitOf(), cm = g.mpb * u, grid = pm.grid();
  const heard = t - g.lat;
  let at = heard;
  if (grid && Math.abs(grid.bm - cm) < 0.5) at = E.gridSnap(heard, grid.t, cm, ((((beat - g.b0) / u) % 1) + 1) % 1);
  // the piano's beat is an estimate: a first note far off it is not trusted, the grid starts on the note (as Rhythm)
  if (Math.abs(at - heard) > Math.max(E.TIMING_DEFAULTS.okMinMs, E.TIMING_DEFAULTS.ok * g.mpb)) at = heard;
  g.J = play(P, { cin: 0, t0Perf: at - (beat - g.b0) * g.mpb, skipTo: beat - g.b0 + 1e-6 });
  ST.dirty = true;
}

/* ---------- the tempo while it goes (F7) ---------- */
// what the gaps of the pass being played say about his tempo (flow.js, on the click it hears)
function passVotes(P) {
  const F = P.flow, g = F.g, p = F.pass;
  if (!p || p.keys.length < 4) return [];
  const rec = guideRecord(P, p.t0);
  if (!rec || !rec.grid) return [];
  const bs = sbars(), r = E.analyse({ notes: P.notes, keys: p.keys.map((k) => ({ t: k.t - p.t0, m: k.m, hold: k.hold })), bars: bs, setBm: g.mpb, cut: true, grid: rec.grid });
  return E.tempoVotes(r.gaps, (q) => g.k * (P.to - P.from) + q.bar - P.from);
}
// Just before a bar line is scheduled: the click of the bar that begins there
function follow(P, t) {
  const F = P.flow, g = F.g, J = g.J, ahead = TR.AHEAD + TR.TICK;
  const line = E.nextBarLine(J.lens, TR.beatAt(J, t + ahead + 10), g.loop);
  if (!isFinite(line) || line <= 0 || line === g.line || (!g.loop && line >= g.total - 1e-6)) return;
  if (J.map.timeOf(line) - J.audio(t) > ahead + 150) return;
  g.line = line;
  const res = E.adaptTempo({ votes: [...g.votes, ...passVotes(P)], had: g.had, bpm: 60000 / g.mpb, start: g.start });
  g.had = res.had;
  if (res.why === 'follow') retime(P, 60000 / res.bpm);
}
function retime(P, mpb) {
  const g = P.flow.g;
  TR.setTempo(mpb, g.J);
  g.mpb = mpb;
  g.bpm = Math.round(60000 / mpb);
  P.flow.bm = mpb;
}
// a tempo he took (or let the app raise) while the click goes on: from the next bar line, the new start of the limits
export function guidedRetune(P, bpm) {
  setGuideBpm(P, bpm);
  const g = P.flow && P.flow.g;
  if (!g || !g.J || g.src !== 'phone') return;
  g.set = g.start = E.clampBpm(bpm);
  retime(P, 60000 / g.set);
}

/* ---------- with the frames ---------- */
const SILENT = 30000; // a loop nobody plays stops by itself (30 s, or two passes when they are longer)

export function guidedTick(P, t) {
  const F = P.flow, g = F.g;
  if (!g.J) return;
  if (!g.over && !TR.running(g.J)) { guidedStop(P, 'switched'); return; } // another sound took the clock
  if (g.adapt) follow(P, t);
  const beat = beatNow(g, t), over = beat - (g.k + 1) * g.total;
  if (g.loop && t - F.keyT > Math.max(SILENT, 2 * g.total * g.mpb) && !held.size) { guidedStop(P, 'left'); return; }
  if (!F.pass) {
    if (over >= 0 && g.loop) nextPass(P);
    else if (over >= E.GUIDE_END.over) guidedStop(P, 'left');
    return;
  }
  if (over < 0) return;
  // the click has passed the end: is he at the end too (he may have sat out two bars), or still on his way (he pauses
  // before the bars)? The whole pass, matched with the click, knows both
  const p = F.pass, n = p.W.length;
  if (!g.at || g.at.p !== p || g.at.k !== p.keys.length) g.at = { p, k: p.keys.length, ...E.guidedPlace(p.W, p.keys, sbars(), clickOf(g)) };
  const how = E.guidedPassEnd({ over, done: p.done || g.at.i === n - 1, reach: Math.max(g.at.i, p.done ? n - 1 : 0), n, idle: (t - F.keyT) / g.mpb, held: held.size, bar: g.bar, next: g.kq.length > 0, behind: g.at.behind, rest: g.at.rest, max: g.total });
  if (!how) return;
  if (!g.loop) { guidedStop(P, how === 'left' ? 'left' : null); return; }
  if (g.adapt) g.votes = [...g.votes, ...passVotes(P)];
  guidedDone(P, how === 'left' ? 'left' : null);
  nextPass(P);
  paintSong();
}
function nextPass(P) {
  const g = P.flow.g;
  g.k = Math.max(g.k + 1, Math.floor(beatNow(g, performance.now()) / g.total + 1e-6)); // a late player may end a whole pass after the click
  P.idx = 0;
  for (const q of g.kq.splice(0)) press(P, q.m, q.t, q.vel, q.up);
  ST.dirty = true;
}

/* ---------- the record of a pass ---------- */
// What flow.js and the stored row get from the click of the pass that is ending (t0 = its first key): null when the
// clock cannot be trusted.
export function guideRecord(P, t0) {
  const g = P.flow && P.flow.g;
  if (!g) return null;
  const row = { metro: true, loop: g.loop, bpm: g.bpm, tempo: Math.round((100 * g.bpm) / (P.song.bpm || 80)) };
  const guide = { bpm: g.bpm, set: g.set, from: g.bpm, to: g.bpm };
  if (!g.J || g.lost) return { grid: null, row, bpm: g.bpm, guide };
  const map = g.J.map, base = g.k * g.total;
  const at = (b) => Math.round(g.J.perf(map.timeOf(base + b)) - t0);
  // two points are one steady tempo; an adaptive click adds one at every change and at both ends of the pass
  const cuts = map.segs.map((s) => s[0] - base).filter((b) => b > 1e-6 && b < g.total - 1e-6);
  const moved = map.segs.length > 1;
  const pts = moved ? [0, ...cuts, g.total, g.total + 1] : [0, 1];
  const clk = { points: pts.map((b) => [g.b0 + b, at(b)]), lat: g.lat, set: g.set };
  if (moved) {
    const bpm = Math.round((60000 * g.total) / (map.timeOf(base + g.total) - map.timeOf(base))); // the average of the pass
    Object.assign(row, { bpm, tempo: Math.round((100 * bpm) / (P.song.bpm || 80)) });
    Object.assign(guide, { bpm, from: Math.round(60000 / map.mpb(base + 1e-3)), to: Math.round(60000 / map.mpb(base + g.total - 1e-3)) });
  }
  return { grid: clk, row: { ...row, clk }, bpm: row.bpm, guide };
}

/* ---------- what moves on the screen ---------- */
// The beat the guide is on: { sb (song beat, null in the count-in), bar, k (beat of the bar, 0-based), t (of the label) }
export function guideAt(P, now = performance.now()) {
  const g = P.flow && P.flow.g;
  if (!g || !g.J) return null;
  const beat = beatNow(g, now), bs = sbars();
  if (beat < 0) {
    const M = E.metreOf(bs[P.from]), len = bs[P.from].len, x = ((beat % len) + len) % len;
    return { cin: true, sb: null, bar: P.from, k: Math.floor(x / M.unit + 1e-6), t: null };
  }
  const b = g.loop ? beat % g.total : Math.min(beat, g.total - 1e-3), sb = g.b0 + b;
  let bar = P.from;
  while (bar + 1 < P.to && bs[bar + 1].t <= sb + 1e-6) bar++;
  const c = g.counts[bar - P.from], it = c && c.items.filter((x) => x.t <= sb + 1e-6).pop();
  return { cin: false, sb, bar, k: it ? it.k : 0, t: it ? it.t : null };
}

// Each frame of a run: the count above the sheet, the beat lit under the notes, the line across the staff. Only classes
// and two attributes change; the whole screen is painted again when the bar does.
export function guideFrame(P) {
  const g = P.flow && P.flow.g;
  if (!g) return;
  const at = guideAt(P);
  const key = at ? [at.cin, at.bar, g.k].join() : 'wait';
  if (key !== g.shown) { g.shown = key; paintSong(); }
  countPaint(P, at);
  const box = $('tl');
  if (!box || !ST.stfC) return;
  const t = at && at.t != null ? String(Math.round(at.t * 48)) : '';
  for (const e of box.querySelectorAll('.bt')) e.classList.toggle('on', e.dataset.t === t);
  const svgs = box.querySelectorAll('svg.staff.song');
  ST.stfC.r.systems.forEach((q, i) => {
    const ln = svgs[i] && svgs[i].querySelector('.ph');
    if (!ln) return;
    if (at && at.sb != null && at.sb >= q.tFrom - 1e-3 && at.sb < q.tTo - 1e-3) { const x = q.xAt(at.sb).toFixed(1); ln.setAttribute('x1', x); ln.setAttribute('x2', x); ln.setAttribute('visibility', 'visible'); } else ln.setAttribute('visibility', 'hidden');
  });
}
// The count row: the words of the bar that sounds (of the first bar before a run), the current one lit
export function countPaint(P, at = null) {
  const el = $('flcount');
  if (!el) return;
  const c = countsOf(P)[(at ? at.bar : P.from) - P.from];
  if (!c) return;
  const k = c.words.join(' ');
  el.style.visibility = at ? '' : 'hidden'; // before a run the count stands under the notes only
  if (el.dataset.k !== k) { el.dataset.k = k; el.innerHTML = c.words.map((w) => `<span>${w}</span>`).join(''); }
  [...el.children].forEach((e, i) => { const on = !!at && i === at.k; if (e.classList.contains('on') !== on) e.classList.toggle('on', on); });
}
