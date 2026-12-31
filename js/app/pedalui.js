// Optional pedal practice on the song screen (0.90.0, stage 2): the lane under the notes, the foot indicator, the result
// card, the sheets (how to change, one bar, one change) and their sounds. Off (cfg.song.pedal) = none of it is drawn.
// Never graded: nothing here reaches a bar status, a clean run, a lesson or a trainer (engine/pedal.js).

import { inSes } from './today.js';
import * as E from '../engine/index.js';
import * as PV from '../pedalview.js';
import { $, S, cfg, saveCfg, savePe, toast } from './store.js';
import { ST } from './state.js';
import { SC, abandon, armed, barAt, finH, flowOn, running, sbars, setRange, smode, timed } from './songcore.js';
import { paintSong } from './songpaint.js';
import { paintSheet, platesShut, show } from './screens.js';
import { compareStop, takeStart } from './replay.js';

export const pedalWanted = () => !!cfg.song.pedal;
export const pedalView = () => (cfg.song.pedView === 'timing' ? 'timing' : 'pedal');

let cache = null;
// the places of this piece, his own edits on top
function model(P) {
  const k = E.pedalSongKey(P.song) + '|' + (ST.peRev || 0);
  if (!cache || cache.k !== k) cache = { k, segs: E.pedalSegs(P.song, ST.pe), kinds: E.pedalBars(P.song, ST.pe) };
  return cache;
}

// The lane and the verdicts belong to free practice: not to lessons, Start Learning or the Transition Trainer.
export function pedalShows(P) {
  if (!cfg.song.pedal || !P || S.screen !== 'song' || inSes(P) || P.gd || P.gflow) return false;
  if (flowOn() && cfg.flow.mode === 'trans') return false;
  return model(P).segs.length > 0;
}

const liveRun = (P) => (flowOn() ? !!(P.flow && (P.flow.pass || P.flow.g)) : timed() ? running(P) || armed(P) : !!(P.live && P.keys.length));

// the try whose result is on the screen now (null while playing, comparing, or after a run that waits for the right key)
function shownRow(P) {
  if (flowOn()) { const F = P.flow; return F && !F.pass && !F.g && F.show && F.res && !F.cmp ? F.res.row || null : null; }
  const r = P.pdRow;
  return timed() && P.rs === 'done' && r && r.range === E.rangeKey(P.from, P.to) && r.hands === P.hands && r.mode === smode() ? r : null;
}

let rowIds = 0, read = null;
const ids = new WeakMap();
const idOf = (row) => { if (!ids.has(row)) ids.set(row, ++rowIds); return ids.get(row); };

export function pedalResult(P) {
  if (!pedalShows(P)) return null;
  const row = shownRow(P);
  if (!row) return null;
  const k = idOf(row) + '|' + model(P).k;
  if (!read || read.k !== k) {
    let out = null;
    try {
      const res = E.pedalOfRow(row, P.song, ST.pe), f = res && res.items.length ? E.flowOfRow(row, P.song, sbars()) : null;
      // a foot that was down only between tries is no pedal in this one
      if (f) out = { ...res, used: res.used && !res.items.every((x) => x.kind === 'none'), row, id: idOf(row), evs: f.evs, ped: row.ped || [], r: f };
    } catch (_) { out = null; } // a fault here must never take the song screen with it
    read = { k, out };
  }
  return read.out;
}

// What the staff and the timeline draw: { draw(geometry), sig (redraw when it changes), marks (the result is on it) }
export function pedalLaneOpts(P) {
  if (!pedalShows(P)) return null;
  const m = model(P), res = pedalResult(P), marks = res && res.used && pedalView() === 'pedal' ? res : null;
  const edit = !liveRun(P) && !marks, ed = S.sheet === 'pededit' ? ST.pedBar : null, sel = S.sheet === 'peddet' ? ST.pedItem : null;
  const o = { segs: m.segs, kinds: m.kinds, edit, ed, res: marks, sel };
  return { draw: (g) => PV.pedalLane(g, o), sig: [m.k, edit, ed, sel, marks ? marks.id : ''].join(':'), marks: !!marks };
}

const leftToo = (P) => P.hands !== 'L' && P.notes.length > 0 && P.song.notes.some((n) => n.h === 'L');
const barNo = (beat) => barAt(beat) + 1;
export const pedalCardHtml = (P, res) => PV.resultCard(res, barNo, leftToo(P));

// Under a Rhythm / Performance result (Flow builds its own result, flowview.js)
export function pedalAfterRun(P) {
  const res = flowOn() ? null : pedalResult(P);
  return res ? (res.used ? PV.keyRow('pedal').replace(/<div class="seg pvseg".*?<\/div>/, '') : '') + pedalCardHtml(P, res) : '';
}

// the model Flow's result takes: which line is showing, the card and the count for the numbers row
export function pedalFlow(P) {
  const res = pedalResult(P);
  return res ? { view: pedalView(), used: res.used, keys: PV.keyRow('pedal'), seg: PV.viewSeg(pedalView()), card: pedalCardHtml(P, res), count: res.used && res.n ? [`${res.ok} of ${res.n}`, 'pedal changes clean'] : null } : null;
}

// The line of words before a try, with the line under the notes on: what the foot does here (null = the screen's own).
export function pedalHint(P) {
  if (!pedalShows(P) || liveRun(P) || pedalResult(P)) return null;
  const kinds = model(P).kinds.slice(P.from, P.to);
  if (kinds.length && kinds.every((k) => k.kind === 'none')) return `<b class="hi">No pedal in ${P.to - P.from === 1 ? 'bar ' + (P.from + 1) : `bars ${P.from + 1}–${P.to}`}.</b> Your fingers hold these notes. Tap a bar to change that.`;
  return '<b class="hi">Start when you want.</b> Foot up with each new bass note, then down again. Tap the line to change a place.';
}

/* ---------- while he plays ---------- */

let footDown = false;
export function pedalSignal(down) {
  footDown = down;
  if (down && !S.pedSeen) { S.pedSeen = true; if (S.sheet === 'pedhow') paintSheet(); }
  if (cfg.song.pedal && S.screen === 'song' && S.sp) pedalLive(S.sp);
}

// the foot in the status line and the lit stretch of the line: classes only, the staff is not drawn again
export function pedalLive(P) {
  const el = $('pfoot'), live = liveRun(P), show_ = pedalShows(P) && (live || footDown);
  if (el) {
    if (el.hidden === show_) el.hidden = !show_;
    if (el.classList.contains('dn') !== footDown) el.classList.toggle('dn', footDown);
    const t = footDown ? 'Pedal down' : 'Pedal up';
    if (el.lastChild.textContent !== t) el.lastChild.textContent = t;
  }
  const at = ST.pedAt;
  for (const g of document.querySelectorAll('#tl .pseg-l')) g.classList.toggle('now', footDown && live && at != null && at >= +g.dataset.a - 1e-6 && at < +g.dataset.b - 1e-6);
}

/* ---------- the sheets ---------- */

let playing_ = null; // the take these sheets started
export function pedalLeave() {
  if (playing_ && ST.listen && ST.listen.job === playing_) compareStop();
  playing_ = null;
}

export function pedalSheetHtml(P) {
  if (S.sheet === 'pedhow') return PV.howHtml({ seen: !!S.pedSeen, source: P.song.cc64 && P.song.cc64.length && !P.song.pedalBars ? 'file' : 'app' });
  if (S.sheet === 'pededit') { const k = model(P).kinds[ST.pedBar]; return k ? PV.editHtml(ST.pedBar, k) : null; }
  if (S.sheet === 'peddet') { const d = detail(P); return d ? PV.detailHtml(d) : null; }
  return null;
}

// up = the foot comes up after `k` was let go: the piano keeps it sounding until then
const ringsTo = (k, ped) => { const up = k[0] + (k[3] ?? 500); let down = false; for (const [t, d] of ped) { if (t <= up) down = !!d; else if (down && !d) return t; } return up; };

function detail(P) {
  const res = pedalResult(P), it = res && res.items[ST.pedItem];
  const ev = it && res.evs.find((e) => Math.abs(e.t - it.beat) < 1e-6);
  if (!ev) return null;
  const t = ev.at, keys = res.row.keys.filter(Boolean), ped = res.ped, bass = keys.filter((k) => k[1] < 60);
  let old = keys.filter((k) => k[0] < t - 80 && (it.old ? it.old.includes(k[1]) : k[1] < 60));
  if (old.length) { const last = old[old.length - 1][0]; old = old.filter((k) => k[0] >= last - 80); }
  const near = keys.filter((k) => Math.abs(k[0] - t) < 80).sort((a, b) => a[1] - b[1]), neu = near.filter((k) => bass.includes(k));
  const foot = [];
  let dn = null;
  for (const [ms, d] of ped) { if (d) { if (dn == null) dn = ms; } else if (dn != null) { foot.push([dn, ms]); dn = null; } }
  if (dn != null) foot.push([dn, t + 5000]);
  const up = ped.find(([ms, d]) => !d && Math.abs(ms - t) < 700), bm = res.r.bm || 60000 / (res.row.bpm || P.song.bpm || 80);
  const span = (k) => [k[0], ringsTo(k, ped)];
  return { bar: barNo(it.beat), kind: it.kind, ms: it.ms || 0, t, old: old.slice(0, 1).map(span), neu: (neu.length ? neu : near).slice(0, 1).map(span), foot, up: up ? up[0] - t : null, late: Math.round(Math.min(E.PEDAL.lateMs, E.PEDAL.lateBeat * bm)), left: leftToo(P) };
}

/* ---------- the sounds ---------- */

// The written notes of beats [t0, t1) as a take: with the pedal changed as the line says, or (blur) pressed once and never lifted.
function written(P, hands, t0, t1, bm, blur) {
  const notes = P.song.notes.filter((n) => n.t >= t0 - 1e-6 && n.t < t1 - 1e-6 && (hands === 'B' || n.h === hands));
  const keys = notes.map((n) => [Math.round((n.t - t0) * bm), n.m, n.h === 'L' ? 62 : 74, Math.round(n.d * bm * 0.92), n.t, 1]).sort((a, b) => a[0] - b[0]);
  const ped = [];
  if (blur) ped.push([150, 1]);
  else for (const s of model(P).segs) {
    if (s.to <= t0 + 1e-6 || s.from >= t1 - 1e-6) continue;
    ped.push([Math.round((Math.max(s.from, t0) - t0) * bm) + 150, 1], [Math.round((Math.min(s.to, t1) - t0) * bm) + 40, 0]);
  }
  return E.mineTake({ keys, ped, written: notes });
}

function pedalTake(P, what) {
  const bs = sbars(), bm = 750;
  if (what === 'clean' || what === 'blur') {
    const segs = model(P).segs, s = segs.find((x) => x.from >= bs[P.from].t - 1e-6) || segs[0];
    const i = barAt(s.from), z = bs[Math.min(bs.length - 1, i + 3)], hands = P.song.notes.some((n) => n.h === 'L') ? 'L' : 'B';
    return written(P, hands, s.from, z.t + z.len, bm, what === 'blur');
  }
  const res = pedalResult(P), it = res && res.items[ST.pedItem], ev = it && res.evs.find((e) => Math.abs(e.t - it.beat) < 1e-6);
  if (!ev) return null;
  if (what === 'mine') return E.mineTake({ keys: res.row.keys.filter(Boolean), ped: res.ped, written: P.song.notes, fromMs: ev.at - 2250, toMs: ev.at + 2250 });
  const i = barAt(it.beat), z = bs[i];
  return written(P, P.hands, bs[Math.max(0, i - 1)].t, z.t + z.len, res.r.bm || 60000 / (res.row.bpm || P.song.bpm || 80), false);
}

function sound(P, what) {
  const t = pedalTake(P, what);
  if (!t) return;
  compareStop();
  playing_ = takeStart(P, t, { onFrame: () => {} }) && ST.listen ? ST.listen.job : null;
  if (playing_) toast({ clean: 'Left hand, clean changes.', blur: 'Left hand, the foot never lifts.', mine: 'Your playing, exactly as recorded.', ok: 'Correct, at your tempo.' }[what]);
}

/* ---------- taps ---------- */

const redraw = () => { ST.dirty = true; paintSong(); };
function openSheet(name) { S.sheet = name; paintSheet(); redraw(); }

export function pedalAct(x, v) {
  const P = S.sp;
  if (!P) return;
  if (x === 'pedal') {
    cfg.song.pedal = !cfg.song.pedal;
    const first = cfg.song.pedal && !cfg.song.pedalSeen;
    if (first) { cfg.song.pedalSeen = true; platesShut(); }
    saveCfg();
    S.sheet = null;
    paintSheet();
    show('song');
    if (first) openSheet('pedhow');
    return;
  }
  if (x === 'pedview') { cfg.song.pedView = v === 'timing' ? 'timing' : 'pedal'; saveCfg(); redraw(); return; }
  if (x === 'pedhow') { openSheet('pedhow'); return; }
  if (x === 'pedsnd') { sound(P, v); return; }
  if (x === 'pedbar') { if (liveRun(P)) return; ST.pedBar = +v; openSheet('pededit'); return; }
  if (x === 'peditem') { ST.pedItem = +v; openSheet('peddet'); return; }
  if (x === 'pedset') {
    const [bar, kind] = String(v).split(':');
    E.setPedalBar(ST.pe, P.song, +bar, kind);
    savePe();
    paintSheet();
    redraw();
    return;
  }
  if (x === 'pedleft') { // the same bars with the left hand alone
    S.sheet = null;
    paintSheet();
    abandon('switched');
    if (smode() === 'perf' && !P.song.scale) { P.perfH = finH(P.song) === 'L' ? null : 'L'; P.hands = 'L'; } else { SC().hands = P.hands = 'L'; if (P.song.scale) P.song.fin = 'L'; saveCfg(); }
    setRange(P.from, P.to);
  }
}
