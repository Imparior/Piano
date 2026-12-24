// js/app/accomp.js: Left hand accompaniment patterns.. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import * as SV from '../songview.js';
import { S, allSongs, cfg, fpOn, held, saveCfg, songLog, toast } from './store.js';
import { PV, SC, abandon, armed, barAt, flowOff, hesc, openSong, perfRange, running, sbars, scored, setRange, smode, tempoPct, timed } from './songcore.js';
import { tzNow } from './today.js';
import { ST } from './state.js';
import { noteError } from './diary.js';
import { audio, stopListen, tone } from './listen.js';
import { paintSong } from './songpaint.js';

/* ---------- left hand: accompaniment patterns (0.20.0, redesign stage 6; mockup approved by Viktor 2026-12-10) ----------
   A piece keeps one melody and takes several left-hand patterns generated from its chord chart (accomp.js). The pick per
   piece is cfg.song.lh; Keys | Chord names is cfg.song.lhv; the Pedal switch cfg.song.pedal shows the pedal lane and the
   Pedal observation. A pattern ahead of the skill map is never locked: "Use anyway" keeps cfg.song.lhAhead[piece] =
   { pat, need: [skill ids], t } for the session plan to put a short drill of it first. */
export const lhBase = (s) => (s && (s.lhSrc || (E.hasPatterns(s) ? s : null))) || null;

const patVariant = (base, pid) => fpOn(E.withPattern(base, pid));

export const patLearned = (base) => (pid) => { const v = patVariant(base, pid); return E.pieceCheck(v, PV(v), Date.now(), tzNow()).learned; };

export const patStarted = (base) => (pid) => { const v = patVariant(base, pid); return songLog().some((e) => e.song === v.id && e.hands !== 'R' && !e.hint); };

export function patStates(s) {
  const base = lhBase(s);
  return base ? E.patternStates(base, ST.data, { cur: s.pat || base.lhp.pat0, learned: patLearned(base), started: patStarted(base) }) : [];
}

// The Left hand bar of the song screen, or null (no patterns, a warm-up, a drill)
export function lhInfo(s) {
  if (!s.base || !scored(s)) return null;
  const st = patStates(s).find((x) => x.id === s.pat);
  return st && { name: st.name, step: st.step, st: st.st, label: st.label, view: cfg.song.lhv === 'chords' ? 'chords' : 'keys', pedal: !!cfg.song.pedal };
}

// Songs list: the left-hand line, and when the piece is learned with its pattern, the next pattern on the ladder.
export function songLhLine(s) {
  const base = lhBase(s);
  if (!base || !s.base) return null;
  const sts = patStates(s), cur = sts.find((x) => x.id === s.pat);
  const done = sts.filter((x) => x.id !== s.pat && x.st === 'ok').map((x) => hesc(x.name) + ': learned');
  const line = 'Left hand: <b class="hi">' + hesc(cur.name) + '</b>' + (cur.label === 'New in this piece' ? ' (new)' : cur.st === 'ok' ? ' (learned)' : '') + (done.length ? ' · ' + done.join(' · ') : '') + ' · right hand kept for every left hand';
  let next = null;
  if (cur.st === 'ok') {
    const np = E.nextPattern(base, s.pat, patLearned(base));
    const x = np && sts.find((q) => q.id === np);
    if (x) {
      const ph = base.phrases[0];
      next = `<div class="cardnx"><span class="meta">Next · Learn · new left hand</span><span class="t">${hesc(x.name)} · ${hesc(SV.barsText(ph.from, ph.to).toLowerCase())}, left hand alone</span><span class="meta">With ${hesc(cur.name)} the piece passed Performance on two days, so it is learned. The right hand stays learned; the new left hand starts alone, then both hands.${x.st === 'ahead' ? ' It is ahead of your map: a short drill of it comes first.' : ''}</span><div class="btns" style="margin-top:8px"><button class="btn pri" data-act="sg" data-x="lhgo" data-id="${hesc(base.id)}" data-v="${x.id}">Learn ${hesc(x.name)}</button></div></div>`;
    }
  }
  return { line, next };
}

// Switch the open piece (or a piece on the list) to pattern pid; mode / bars / hands follow o.
export function usePattern(baseId, pid, o = {}) {
  const base = allSongs().find((x) => x.id === baseId);
  if (!base || !E.hasPatterns(base)) return;
  if (S.screen === 'song') abandon('switched'); // before the settings change: the run that was going is logged in its own mode
  (cfg.song.lh = cfg.song.lh || {})[baseId] = pid;
  const st = patStates(patVariant(base, pid)).find((x) => x.id === pid);
  if (st && st.st === 'ahead') { (cfg.song.lhAhead = cfg.song.lhAhead || {})[baseId] = { pat: pid, need: st.need, t: Date.now() }; } else if (cfg.song.lhAhead) delete cfg.song.lhAhead[baseId];
  const P = S.sp, v = patVariant(base, pid), inPlace = !(o.open || !P || S.screen !== 'song');
  // the mode goes to the settings in force: the open song's own (a session block keeps the player's Songs mode as it is)
  if (o.mode) { const c = inPlace ? SC() : cfg.song; c.mode = o.mode; if (c === cfg.song) flowOff(); if (o.mode === 'notes') c.hide = false; }
  saveCfg();
  if (!inPlace) { openSong(v.id, null, o.hands || (P ? P.hands : null), o.from != null ? { from: o.from, to: o.to } : {}); }
  else {
    const keep = { from: P.from, to: P.to, hands: o.hands || P.hands };
    Object.assign(P, { song: v, nx: null, res: '', fb: '', fbc: '', loop: null, pre: null, sec: null, stp: null });
    if (o.from != null) { keep.from = o.from; keep.to = o.to; }
    if (o.hands) SC().hands = o.hands;
    P.hands = keep.hands;
    if (smode() === 'perf') perfRange(P);
    setRange(keep.from, keep.to);
  }
  toast(st && st.st === 'ahead' ? `${st.name}: a 2-minute drill of it comes first in your next session` : `Left hand: ${E.patName(base, pid)}. Right hand stays learned.`);
}

// Listen in the pattern picker: bars 1–4 with the melody and that left hand
export function listenPattern(base, pid) {
  stopListen();
  const v = patVariant(base, pid), bs = E.bars(v), to = Math.min(bs.length, 4), notes = E.sliceNotes(v, 0, to, 'B', bs);
  if (!notes.length) return;
  const spb = 60 / ((v.bpm * tempoPct(v)) / 100);
  try { const a0 = audio().currentTime + 0.08; for (const n of notes) tone(n.m, a0 + n.t * spb, n.d * spb * 0.95, n.h === 'R' ? 0.18 : 0.12); } catch (_) { toast('No sound output available'); return; }
  // kept as the playing Listen, so that closing the picker, another Listen or leaving the screen cuts it (0.22.1)
  const end = Math.max(...notes.map((n) => n.t + n.d)) * spb * 1000 + 300;
  ST.listen = { tms: [setTimeout(() => { ST.listen = null; }, end)], raf: 0, pat: pid };
}

export function chordSheetHtml(s) {
  const base = lhBase(s), seen = new Map();
  for (const c of E.harmSegs(base)) if (!seen.has(c.c)) { const ch = E.chordOf(c.c, base.lhp.onBass ? c.bass : null); if (ch) seen.set(c.c, { name: ch.name, keys: E.triad(ch) }); }
  const ch = [...seen.values()], move = base.lhp.onBass ? 'Every chord stands on the written bass note, so the hand follows the bass line ' + E.harmSegs(base).map((c) => c.c).filter((c, i, a) => i === 0 || a[i - 1] !== c).slice(0, 6).join(' ') + ' …'
    : ch.length > 1 ? `${ch[0].name} → ${ch[1].name}: the left hand moves from ${E.noteLabel(ch[0].keys[0])} to ${E.noteLabel(ch[1].keys[0])}, the shape stays the same. That move is the Shifts drill in Practice › Notes.` : '';
  return SV.chordSheet(base, ch, move);
}

// Learn: a left-hand chord step that is only partly held gets a nudge after a moment (no nudge while the chord is rolled).
export function chordNudgeSong(P) {
  clearTimeout(P.cnt);
  const idx = P.idx;
  P.cnt = setTimeout(() => {
    if (S.sp !== P || P.idx !== idx || P.m.done || timed() || smode() !== 'notes') return;
    const st = P.steps[P.idx], f = st && E.chordFeedback(st.notes, [...held.keys()], E.segAt(E.harmSegs(P.song), st.t), P.song.flats, E.spellOf(P.song));
    if (f && f.kind === 'partial') { P.fb = f.text; P.fbc = 'warn'; paintSong(); }
  }, 450);
}

// Rhythm / Performance: chord changes on time, Balance and Pedal for the result block.
export function lhResult(P) {
  const s = P.song;
  if (!s.base) return { chg: null, html: '' };
  const segs = E.harmSegs(s), bs = sbars(), from = bs[P.from].t, to = P.to >= bs.length ? bs[bs.length - 1].t + bs[bs.length - 1].len : bs[P.to].t;
  const chg = P.hands === 'R' ? null : E.chordChanges(P.T.states, segs, from, to);
  let html = '';
  const bal = P.hands === 'B' ? E.balance(P.keys, P.notes, barAt) : null;
  if (bal) html += SV.balanceBlock(bal, P.from, P.to - P.from);
  if (cfg.song.pedal) { P.pedRes = E.pedalCheck(P.ped || [], segs, P.t0, P.bm, from, to); html += SV.pedalBlock(P.pedRes); } else P.pedRes = null;
  return { chg: chg && chg.total ? chg : null, html };
}

// The pedal (CC64) from the piano: kept for the run that is going, on the run's clock. Rhythm / Performance while the run
// is armed or running; Learn and Recall (0.79.0) from the start of the try (before its first key) until it ends.
let pedalDown = false;
export function songPedal(down, t) {
  pedalDown = down;
  const P = S.sp;
  if (S.screen !== 'song' || !P || !(timed() ? running(P) || armed(P) : P.live || !P.t0)) return;
  (P.ped = P.ped || []).push({ t: t - (P.lat || 0), down });
}
// A Learn / Recall try that begins with the pedal already down says so.
export const pedalSeed = (P) => { if (pedalDown) P.ped = [{ t: performance.now(), down: true }]; };
// The stored field of such a try: [ms from its first key (negative = before it), 1 down | 0 up].
export const pedalRows = (P) => (P.t0 && P.ped && P.ped.length ? { ped: P.ped.map((e) => [Math.round(e.t - P.t0), e.down ? 1 : 0]) } : {});
// 0.89.0: the pedal verdict kept on a try that did not wait for the right key, only with pedal practice on (pedal.js).
// Nothing counts it, and a fault in it must never stop the try from being saved.
export function pedalPd(P, row) {
  if (!cfg.song.pedal || !row.ped) return {};
  try { const pd = E.pedalSummary(E.pedalOfRow(row, P.song, ST.pe)); return pd ? { pd } : {}; } catch (err) { noteError(err); return {}; }
}
