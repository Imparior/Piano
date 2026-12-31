// js/app/reccompare.js: two recordings of the same passage (audio stage 6): only the bars both reached, both waves on one
// bar axis, the tempo of every bar, and listening to either one with the bar kept on a switch.
import * as PV from '../playview.js';
import * as M from '../rec/playmodel.js';
import { timeOf } from '../rec/keep.js';
import { $, S } from './store.js';
import { go } from './screens.js';
import { openSound } from './recsound.js';
import { itemOf, soundOf } from './reclib.js';
import { closePlayer, env, loaded, modelOf, openPick, pickBase } from './recplayer.js';

let C = null; // { ids, takes: [{ row, model, pass, snd }], from, to, pos, hear, on, raf }

// The recording picked in "Compare with": the older one of the two goes first.
export function compareWith(id) {
  const base = pickBase(), a = base && itemOf(base), b = itemOf(id);
  if (!a || !b) return;
  const ids = [a, b].sort((p, q) => timeOf(p) - timeOf(q)).map((r) => r.id);
  closeCompare();
  closePlayer();
  S.recCmp = ids;
  go('reccmp');
}
export function closeCompare() {
  if (!C) return;
  pause();
  for (const t of C.takes || []) if (t.snd) t.snd.destroy();
  C = null;
}
export const compareScreen = () => `<div class="top ftop pltop" id="cmTop">${PV.compareTop('')}</div><div class="pl" id="cmBox"><p class="meta recp">Opening…</p></div>`;

export async function compareMount() {
  const ids = S.recCmp;
  if (C && C.ids === ids) { if (C.takes) paintAll(); return; }
  closeCompare();
  const me = (C = { ids, hear: 1, on: false });
  await loaded();
  if (C !== me || S.screen !== 'reccmp') return;
  const rows = (ids || []).map(itemOf);
  if (rows.length !== 2 || !rows[0] || !rows[1]) { C = null; go('recs'); return; }
  const models = rows.map(modelOf), pair = M.pairOf(models[0], models[1]);
  if (!pair) { C = null; env().say('<b>No bars in common</b><span class="meta">These two recordings cannot be compared</span>', [], true); go('recs'); return; }
  me.takes = [pair.a, pair.b].map((pass, i) => ({ row: rows[i], model: models[i], pass, snd: null }));
  me.from = pair.from; me.to = pair.to; me.pos = pair.from;
  paintAll();
  await Promise.all(me.takes.map(async (t) => {
    try {
      const snd = await openSound(t.row, t.model, soundOf);
      if (C !== me) { snd.destroy(); return; }
      t.snd = snd;
      await snd.load().catch(() => {});
      if (C === me) frame();
    } catch (_) { if (C === me) env().say('<b>A recording does not play</b><span class="meta">The file could not be read</span>', [], true); }
  }));
}

const HANDS = { B: 'both hands', R: 'right hand', L: 'left hand' };
function paintAll() {
  const box = $('cmBox');
  if (!box) return;
  const [a, b] = C.takes, song = a.pass.song, days = C.takes.map((t) => PV.dayN(timeOf(t.row)));
  $('cmTop').innerHTML = PV.compareTop(`${String(song.title).split(' (')[0]}, ${HANDS[a.pass.hands] || a.pass.hands}, counted in bars ${C.from + 1}–${C.to}`);
  box.innerHTML = PV.compareHtml({
    stats: [M.rangeStats(a.pass, C.from, C.to), M.rangeStats(b.pass, C.from, C.to)],
    takes: C.takes.map((t, i) => ({ id: t.row.id, day: days[i], when: PV.whenShort(timeOf(t.row)), keysOnly: !!t.row.keysOnly })),
    hear: C.hear,
    labels: days[0] === days[1] ? ['First', 'Second'] : days.map((d) => 'Day ' + d),
    playing: C.on,
  });
  for (const id of ['cm0', 'cm1', 'cm2']) wire($(id));
  frame();
}
function frame() {
  if (!C || !C.takes || S.screen !== 'reccmp' || !$('cm2')) return;
  const t = C.takes[C.hear];
  if (C.on && t.snd) {
    const ms = t.snd.time(), end = M.rangeStats(t.pass, C.from, C.to).t1;
    if (ms >= end - 30 || !t.snd.playing()) { const done = ms >= end - 300; pause(); if (done) C.pos = C.from; }
    else C.pos = Math.max(C.from, Math.min(C.to - 0.001, M.posOfTime(t.pass, ms)));
  }
  C.takes.forEach((q, i) => PV.drawTake($('cm' + i), { src: { peaks: q.snd && q.snd.peaks, notes: q.model.notes }, pass: q.pass, from: C.from, to: C.to, pos: C.pos, colour: PV.CK[i], on: C.hear === i }));
  PV.drawTempo($('cm2'), { passes: C.takes.map((q) => q.pass), from: C.from, to: C.to, pos: C.pos, written: Math.round(t.pass.written || t.pass.target) });
  const bar = Math.min(C.to - 1, Math.floor(C.pos)), bpm = C.takes.map((q) => { const b = q.pass.bars.find((x) => x.bar === bar); return b ? Math.round(M.barBpm(b)) : null; });
  const days = C.takes.map((q) => PV.dayN(timeOf(q.row)));
  $('cmBt').textContent = `bar ${bar + 1}: ` + bpm.map((v, i) => `${days[0] === days[1] ? ['first', 'second'][i] : 'day ' + days[i]} ${v == null ? '—' : v + ' bpm'}`).join(', ');
  $('cmTm').textContent = `Bar ${bar + 1} · ${PV.clock(PV.barTime(t.pass, C.from, C.pos))}`;
}
function button() { const b = $('cmPp'); if (b) { b.innerHTML = PV.ppIcon(!!(C && C.on)); b.setAttribute('aria-label', C && C.on ? 'Pause' : 'Play'); } }
function pause() {
  if (!C || !C.on) return;
  C.on = false;
  cancelAnimationFrame(C.raf);
  clearInterval(C.timer);
  const t = C.takes[C.hear];
  if (t.snd) t.snd.pause();
  env().awake(false);
  button();
}
export const pauseCompare = () => { pause(); };
async function play() {
  const me = C, t = me && me.takes && me.takes[me.hear];
  if (!t || !t.snd) return;
  if (!(await env().canPlay()) || C !== me) return;
  if (me.pos >= me.to - 0.05) me.pos = me.from;
  me.on = true;
  env().awake(true);
  button();
  try { await t.snd.play(M.timeOfPos(t.pass, me.pos), 1); } catch (_) { if (C === me) { pause(); env().say('<b>This recording does not play</b>', [], true); } return; }
  if (C !== me || !me.on) return;
  cancelAnimationFrame(me.raf);
  const step = () => { if (C !== me || !me.on) return; frame(); if (me.on) me.raf = requestAnimationFrame(step); };
  me.raf = requestAnimationFrame(step);
  clearInterval(me.timer);
  me.timer = setInterval(() => { if (document.hidden) frame(); }, 250);
}
function seekPos(pos) {
  C.pos = Math.max(C.from, Math.min(C.to - 0.001, pos));
  const t = C.takes[C.hear];
  if (t.snd) t.snd.seek(M.timeOfPos(t.pass, C.pos));
  frame();
}
function wire(el) {
  let down = false;
  const at = (e) => { const r = el.getBoundingClientRect(); return C.from + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (C.to - C.from); };
  el.onpointerdown = (e) => { down = true; try { el.setPointerCapture(e.pointerId); } catch (_) { /* no capture */ } seekPos(at(e)); };
  el.onpointermove = (e) => { if (down && C) seekPos(at(e)); };
  el.onpointerup = el.onpointercancel = () => { down = false; };
}
window.addEventListener('resize', () => { if (C && C.takes && S.screen === 'reccmp') frame(); });

export function compareAct(x, v) {
  if (x === 'cm-pick') { compareWith(v); return true; }
  if (!x.startsWith('cm-')) return false;
  if (!C || !C.takes) return true;
  if (x === 'cm-pp') { if (C.on) { pause(); frame(); } else play(); }
  else if (x === 'cm-hear' && +v !== C.hear) {
    const on = C.on;
    pause();
    C.hear = +v;
    for (const b of document.querySelectorAll('[data-x="cm-hear"]')) b.setAttribute('aria-pressed', String(+b.dataset.v === C.hear));
    for (const el of document.querySelectorAll('.cw[data-w]')) el.classList.toggle('hear', +el.dataset.w === C.hear);
    if (on) play(); else frame();
  } else if (x === 'cm-chg') openPick(C.takes[1 - +v].row.id); // the other one stays
  return true;
}
