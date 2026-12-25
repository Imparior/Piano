// js/app/recplayer.js: the player screen of one recording (audio stage 6): the staff with its mistakes and long pauses,
// the whole wave and the wave of the bars on the staff line, the lit keys, speed, A-B, the jumps, the manual "Sound and
// keys" slider and the list of what it can be compared with. The HTML and drawing are js/playview.js, the numbers
// js/rec/playmodel.js, the sound js/app/recsound.js; js/app/recording.js hands over `ctx`.
import * as E from '../engine/index.js';
import * as PV from '../playview.js';
import * as STF from '../staffview.js';
import * as M from '../rec/playmodel.js';
import { starred, lenOf, timeOf } from '../rec/keep.js';
import { $, S, cfg } from './store.js';
import { go, paintSheet } from './screens.js';
import { openSound } from './recsound.js';
import { about, itemOf, items, soundOf, history } from './reclib.js';

let ctx = null; // { ready(), say(), hush(), mark(), awake(on), canPlay(), rows() }
export function initPlayer(c) { ctx = c; }
export const env = () => ctx;

let P = null; // the player that is open
let rate = 1;
export const PLAY_SHEETS = ['recpick', 'recsync'];

// The recordings are read at the start of the app, the tries from the archive: both may still be on their way.
export async function loaded() {
  for (let i = 0; i < 200 && !(ctx && ctx.ready()); i++) await new Promise((r) => setTimeout(r, 50));
  await history();
}
export const modelOf = (row) => M.playModel(row, about(row));

export function openPlayer(id) {
  if (ctx) ctx.hush();
  S.recPl = id;
  go('recplay');
}
export const playerOpen = () => !!P;
export function closePlayer() {
  if (!P) return;
  pause();
  if (P.snd) P.snd.destroy();
  P = null;
}

export const playScreen = () => `<div class="top ftop pltop" id="plTop"><button class="btn sq" data-go="recs" aria-label="Back">‹</button><h1>Recording</h1></div><div class="pl" id="plBox"><p class="meta recp">Opening…</p></div>`;

export async function playMount() {
  const id = S.recPl;
  if (P && P.id === id) { if (P.model) paintAll(); return; }
  closePlayer();
  const me = (P = { id, t: 0, loop: null, sel: null, on: false });
  await loaded();
  if (P !== me || S.screen !== 'recplay') return;
  const row = itemOf(id);
  if (!row) { P = null; go('recs'); return; }
  me.row = row;
  me.model = modelOf(row);
  paintAll();
  await loadSound(me);
}

const broken = () => ctx.say('<b>This recording does not play</b><span class="meta">The file could not be read</span>', [], true);
async function loadSound(me) {
  try {
    const snd = await openSound(me.row, me.model, soundOf);
    if (P !== me) { snd.destroy(); return; }
    me.snd = snd;
    snd.bad = () => { pause(); broken(); };
    if (me.t) snd.seek(me.t);
    frame();
    await snd.load().catch(() => { /* the wave is drawn from the keys */ });
    if (P === me) frame();
  } catch (_) { if (P === me) broken(); }
}

/* ---------- painting ---------- */
const songBars = (pass) => E.bars(pass.song);
function head() {
  const r = P.row, m = P.model, errs = m.passes.reduce((a, p) => a + p.mistakes.length, 0), stops = m.passes.reduce((a, p) => a + p.pauses.length, 0);
  const meta = [`${PV.whenShort(timeOf(r))} · day ${PV.dayN(timeOf(r))}`, PV.clock(m.len), m.passes.length ? `${errs} mistake${errs === 1 ? '' : 's'}` : '', m.passes.length ? `${stops} long pause${stops === 1 ? '' : 's'}` : '', r.keysOnly ? 'keys only' : ''].filter(Boolean).join(' · ');
  return { id: r.id, name: r.name, meta, star: r.keysOnly ? null : starred(r), canCompare: m.passes.length > 0 };
}
export function paintPlayTop() {
  if (!P || !P.model || S.screen !== 'recplay') return;
  const row = itemOf(P.id), el = $('plTop');
  if (!row || !el) return;
  P.row = row;
  el.innerHTML = PV.playTop(head());
}
function paintAll() {
  const box = $('plBox');
  if (!box) return;
  paintPlayTop();
  box.innerHTML = PV.playBody({ staff: P.model.passes.length > 0, rate, loop: P.loop });
  P.sysKey = P.layKey = ''; P.lit = null; P.said = null;
  const notes = P.model.notes.map((n) => n.m);
  $('plKb').innerHTML = PV.keyboard(Math.min(41, ...notes), Math.max(84, ...notes));
  wireWaves();
  button();
  const staff = $('plStaff');
  if (staff) staff.onclick = staffTap;
  frame();
}

// The system of the staff with the bar he is in, and the next one under it when there is height for two.
function paintStaff(pi, bar) {
  const box = $('plStaff');
  if (!box) return null;
  const pass = P.model.passes[pi], w = box.clientWidth || 360, bs = songBars(pass);
  const layKey = [pi, w, cfg.song.guides !== false].join('|');
  if (P.layKey !== layKey) {
    const from = pass.bars[0].bar, to = pass.bars[pass.bars.length - 1].bar + 1;
    P.lay = STF.songStaff({ song: pass.song, bars: bs, label: (m) => E.songLabel(pass.song, m), from, to, hands: pass.hands, widthPx: w, names: false, fingers: false, guides: cfg.song.guides !== false, mode: 'learn', show: 'all', past: new Set(), cursor: true }).systems;
    P.layKey = layKey; P.sysKey = '';
  }
  const found = P.lay.findIndex((s) => bar >= s.first && bar <= s.last), n = Math.max(0, found), sys = P.lay[n];
  const two = P.lay.length > 1 && !!sys && box.clientHeight >= ((box.clientWidth * sys.box.h) / sys.box.w) * 1.6 && (n % 2 ? true : !!P.lay[n + 1]);
  const key = layKey + ':' + n + ':' + two;
  if (P.sysKey !== key) {
    P.sysKey = key;
    const show = !two ? [n] : n % 2 ? (P.lay[n + 1] ? [n + 1, n] : [n - 1, n]) : [n, n + 1];
    box.innerHTML = show.map((i) => P.lay[i].html.replace('<svg ', `<svg data-n="${i}" preserveAspectRatio="xMidYMid meet" `)).join('');
    box.classList.toggle('dbl', two);
    const marks = P.model.marks.map((m, i) => ({ ...m, i })).filter((m) => m.pass === pi);
    const beatOfBar = (b) => (bs[b] ? bs[b].t : 0);
    for (const i of show) {
      const svg = box.querySelector(`svg[data-n="${i}"]`);
      svg.removeAttribute('style');
      svg.classList.toggle('nxt', i !== n);
      svg.insertAdjacentHTML('beforeend', PV.staffMarks(P.lay[i], marks, beatOfBar));
    }
  }
  const cur = box.querySelector(`svg[data-n="${n}"] .fcur`);
  if (cur) {
    const c = sys.colAt(M.beatAt(pass, P.t));
    cur.setAttribute('x', c.x); cur.setAttribute('width', c.w); cur.setAttribute('visibility', 'visible');
  }
  return sys;
}

function frame() {
  if (!P || !P.model || S.screen !== 'recplay' || !$('plDt')) return;
  const m = P.model;
  if (P.on && P.snd) {
    P.t = Math.min(m.len, P.snd.time());
    if (P.loop && P.t >= P.loop[1] - 30) { P.t = P.loop[0]; restart(); }
    else if (!P.snd.playing() || P.t >= m.len) {
      if (P.loop) { P.t = P.loop[0]; restart(); }
      else { if (P.t > m.len - 300) P.t = m.len; stopped(); }
    }
  }
  let win, bars = [], passLine = '';
  if (m.passes.length) {
    const pi = M.passAt(m, P.t), pass = m.passes[pi], bar = M.barAt(pass, P.t).bar, sys = paintStaff(pi, bar);
    const on = pass.bars.filter((b) => !sys || (b.bar >= sys.first && b.bar <= sys.last));
    bars = on.length ? on : pass.bars;
    win = [bars[0].t0, Math.max(bars[0].t0 + 500, bars[bars.length - 1].t1)];
    passLine = `Bar ${bar + 1}${m.passes.length > 1 ? ` · try ${pi + 1} of ${m.passes.length}` : ''}`;
  } else {
    const a = Math.max(0, Math.min(m.len - 12000, Math.floor(P.t / 10000) * 10000));
    win = [a, Math.max(a + 1000, Math.min(m.len, a + 12000))];
    passLine = P.row.keysOnly ? '' : 'No song in this recording: the sound and the keys';
  }
  P.win = win;
  const mi = P.sel != null ? P.sel : M.markAt(m, P.t), said = PV.sayHtml(mi >= 0 ? m.marks[mi] : null, passLine);
  if (said !== P.said) { $('plSay').innerHTML = said; P.said = said; }
  $('plTm').textContent = PV.clock(P.t) + ' / ' + PV.clock(m.len);
  light();
  const src = { peaks: P.snd && P.snd.peaks, notes: m.notes };
  PV.drawOverview($('plOv'), { src, len: Math.max(1, m.len), t: P.t, win, marks: m.marks, loop: P.loop });
  PV.drawDetail($('plDt'), { src, t: P.t, win, bars, marks: m.marks, loop: P.loop });
}
function light() {
  const on = new Map();
  for (const n of M.litAt(P.model.notes, P.t)) on.set(n.m, PV.keyColour(n));
  const key = [...on].join();
  if (key === P.lit) return;
  P.lit = key;
  for (const el of $('plKb').querySelectorAll('rect[data-k]')) el.style.fill = on.get(+el.dataset.k) || '';
}

/* ---------- play, pause, jump ---------- */
function loop() {
  cancelAnimationFrame(P.raf);
  const step = () => { if (!P || !P.on) return; frame(); if (P && P.on) P.raf = requestAnimationFrame(step); };
  P.raf = requestAnimationFrame(step);
  clearInterval(P.timer);
  P.timer = setInterval(() => { if (document.hidden) frame(); }, 250); // with the screen off the sound goes on and A-B still holds
}
function button() { const b = $('plPp'); if (b) { b.innerHTML = PV.ppIcon(!!(P && P.on)); b.setAttribute('aria-label', P && P.on ? 'Pause' : 'Play'); } }
function stopped() {
  if (!P) return;
  P.on = false;
  cancelAnimationFrame(P.raf);
  clearInterval(P.timer);
  if (ctx) ctx.awake(false);
  button();
}
function pause() {
  if (!P || !P.on) return;
  if (P.snd) { P.t = Math.min(P.model.len, P.snd.time()); P.snd.pause(); }
  stopped();
}
export const pausePlayer = () => { pause(); };
async function restart() {
  const me = P;
  try { await me.snd.play(me.t, rate); } catch (_) { if (P === me) { stopped(); broken(); } }
}
async function play() {
  const me = P;
  if (!me.snd) return;
  if (!(await ctx.canPlay()) || P !== me) return;
  if (me.t >= me.model.len - 300) me.t = me.loop ? me.loop[0] : 0;
  me.sel = null;
  me.on = true;
  ctx.awake(true);
  button();
  await restart();
  if (P === me && me.on) loop();
}
function seek(t, sel = null) {
  if (!P || !P.model) return;
  P.sel = sel;
  P.t = Math.max(0, Math.min(P.model.len, t));
  if (P.loop && (P.t < P.loop[0] - 1 || P.t > P.loop[1])) setLoop(null);
  if (P.snd) P.snd.seek(P.t);
  frame();
}
const goMark = (i) => { const x = P.model.marks[i]; if (x) seek(x.at - M.LEAD, i); };
function setLoop(l) {
  P.loop = l;
  const b = $('plAb');
  if (b) b.setAttribute('aria-pressed', String(!!l));
}

function staffTap(e) {
  const mk = e.target.closest('[data-mk]');
  if (mk) { goMark(+mk.dataset.mk); return; }
  const hit = e.target.closest('[data-bar]');
  if (!hit) return;
  const pass = P.model.passes[M.passAt(P.model, P.t)], b = pass.bars.find((q) => q.bar === +hit.dataset.bar);
  if (b) seek(b.t0);
}
function wireWaves() {
  for (const el of [$('plOv'), $('plDt')]) {
    let drag = null; // 0 = A, 1 = B, 'seek'
    const at = (e) => {
      const r = el.getBoundingClientRect(), f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      return el.id === 'plOv' ? f * P.model.len : P.win[0] + f * (P.win[1] - P.win[0]);
    };
    el.onpointerdown = (e) => {
      if (!P || !P.win) return;
      drag = 'seek';
      if (el.id === 'plDt' && P.loop) {
        const r = el.getBoundingClientRect(), px = (t) => r.left + ((t - P.win[0]) / (P.win[1] - P.win[0])) * r.width;
        const d = P.loop.map((t) => Math.abs(px(t) - e.clientX)), i = d[0] <= d[1] ? 0 : 1;
        if (d[i] <= 22) drag = i;
      }
      try { el.setPointerCapture(e.pointerId); } catch (_) { /* no capture: the drag ends at the edge */ }
      if (drag === 'seek') seek(at(e));
    };
    el.onpointermove = (e) => {
      if (drag == null || !P) return;
      if (drag === 'seek') { seek(at(e)); return; }
      setLoop(M.moveEnd(P.loop, drag, at(e), M.barLines(P.model), P.model.len));
      frame();
    };
    el.onpointerup = el.onpointercancel = () => {
      // a moved end: the sound goes on inside the loop
      if (typeof drag === 'number' && P && P.loop && (P.t < P.loop[0] || P.t > P.loop[1])) seek(P.loop[0]);
      drag = null;
    };
  }
}
window.addEventListener('resize', () => { if (P && P.model && S.screen === 'recplay') { P.layKey = ''; frame(); } });

/* ---------- "Compare with" and "Sound and keys" ---------- */
// The recordings that share bars with this one: the same song and hands, four bars at least (all of a shorter piece).
function candidates(id) {
  const base = itemOf(id);
  if (!base) return [];
  const o = (r) => about(r);
  const mine = (base.tries || []).map((x) => ({ x, g: M.reached(x, o(base)) })).filter((q) => q.g);
  const out = [];
  for (const r of items()) {
    if (r.id === id) continue;
    let best = null;
    for (const x of r.tries || []) {
      const g = M.reached(x, o(r));
      if (!g) continue;
      for (const q of mine) {
        if (q.x.song !== x.song || q.x.hands !== x.hands || (q.x.pid || '') !== (x.pid || '')) continue;
        const from = Math.max(q.g.from, g.from), to = Math.min(q.g.to, g.to);
        if (to - from >= Math.min(4, g.bars) && (!best || to - from > best.to - best.from)) best = { from, to };
      }
    }
    if (!best) continue;
    const errs = r.tries.reduce((a, x) => a + (x.errs || 0), 0), ms = r.keysOnly ? r.ms : lenOf(r);
    out.push({ id: r.id, name: r.name, meta: [`${PV.whenShort(timeOf(r))} · day ${PV.dayN(timeOf(r))}`, PV.clock(ms), `${errs} mistake${errs === 1 ? '' : 's'}`, r.keysOnly ? 'keys only' : ''].filter(Boolean).join(' · '), bars: `bars ${best.from + 1}–${best.to}` });
  }
  return out;
}
let picking = null; // { base, list | null while it loads }
export async function openPick(id) {
  if (ctx) ctx.hush();
  pause();
  const me = (picking = { base: id, list: null });
  S.sheet = 'recpick';
  paintSheet();
  await loaded();
  if (picking !== me || S.sheet !== 'recpick') return;
  me.list = candidates(id);
  paintSheet();
}
export const pickBase = () => picking && picking.base;

function syncNote(r) {
  const y = r.sync;
  if (y && y.off != null) return `<span class="dot"></span> Lined up by itself${y.dev != null ? `, about ${Math.max(1, y.dev)} ms apart` : ''}`;
  return about(r).offset.from === 'usual' ? 'Not found in this sound: the usual delay of this phone is used' : 'Not lined up: no sure answer in this sound';
}
export function playSheetHtml() {
  if (S.sheet === 'recpick') return PV.pickHtml((picking && picking.list) || [], !picking || !picking.list);
  const r = itemOf(S.recId);
  return r ? PV.syncHtml({ nudge: r.nudge || 0, note: syncNote(r) }) : PV.pickHtml([], false);
}
export function openSync(id) {
  if (ctx) ctx.hush();
  pause();
  S.recId = id;
  S.sheet = 'recsync';
  paintSheet();
}
function setNudge(v) {
  const row = ctx.rows().find((q) => q.id === S.recId);
  if (!row) return;
  ctx.mark(row, { nudge: v });
  const el = $('plOffv');
  if (el) el.textContent = v + ' ms by hand';
  if (P && P.id === row.id && P.model) {
    P.row = row;
    P.model = modelOf(row);
    P.sysKey = '';
    frame();
  }
}
document.addEventListener('input', (e) => { if (e.target.id === 'plOff' && ctx) setNudge(+e.target.value); });

/* ---------- taps ---------- */
export function playAct(x, v) {
  switch (x) {
    case 'sync': openSync(v); return true;
    case 'pl-off0': { setNudge(0); const el = $('plOff'); if (el) el.value = 0; return true; }
    default:
  }
  if (!x.startsWith('pl-')) return false; // not 'play', which is the list's
  if (!P || !P.model) return true;
  if (x === 'pl-pp') { if (P.on) { pause(); frame(); } else play(); }
  else if (x === 'pl-rate') { rate = +v; for (const b of document.querySelectorAll('[data-x="pl-rate"]')) b.setAttribute('aria-pressed', String(+b.dataset.v === rate)); if (P.on) P.snd.rate(rate); }
  else if (x === 'pl-mk') { const i = M.stepMark(P.model, P.t, P.sel, +v); if (i >= 0) goMark(i); }
  else if (x === 'pl-ab') {
    if (P.loop) setLoop(null);
    else { setLoop(M.loopFrom(P.model, P.t)); if (P.t < P.loop[0] || P.t > P.loop[1]) seek(P.loop[0]); }
    frame();
  }
  return true;
}
