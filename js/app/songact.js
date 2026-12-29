// js/app/songact.js: Song screen actions: calibration, fingering, stages and modes.. Split out of js/app.js (0.60.1), no behaviour change.
import { pedalAct } from './pedalui.js';
import * as TR from './transport.js';
import * as E from '../engine/index.js';
import * as SV from '../songview.js';
import * as LP from '../lpview.js';
import { $, S, allSongs, cfg, findSong, saveCfg, saveFp, songLog, toast } from './store.js';
import { PV, SC, abandon, armed, finH, flowOff, flowOn, goStep, latGuess, latMs, mountSong, openSong, perfRange, running, sbars, scored, setRange, setTempo, smode, sview, tempoPct } from './songcore.js';
import { paintSheet, show } from './screens.js';
import { memSync, startRun } from './songrun.js';
import { curShown, drillGo, mst, paintSong } from './songpaint.js';
import { audio } from './listen.js';
import { ladInfo } from './ladder.js';
import { eyeTap } from './eye.js';
import { clickSrc } from './rhythmmode.js';
import { PM_NONE, pianoClick, pmFree, pmGo, pmGrid } from './hub.js';
import { inSes, tzNow } from './today.js';
import { ST } from './state.js';
import { beatStart } from './harmony.js';
import { flowEnter } from './flowmode.js';
import { lhBase, listenPattern, patStarted, usePattern } from './accomp.js';
import { lhmPiece } from './lhmemory.js';

/* Delay calibration (0.16.0; three steps since 0.64.0, plan "Rhythm Trainer" stage W1-A):
   sound: 8 clicks at 100 bpm from this device on the one clock; any key with each click. The median of key − click is
          the delay, kept per device in cfg.lat.ms; Rhythm and Performance with the phone's click shift every key by it.
   pm:    the same with the piano's own metronome (Piano click): its beat is only estimated (start message + round trip),
          so this measures the estimate's offset plus the MIDI delay together; kept in cfg.lat.pm (runs with Piano click
          shifted by it; before 0.64.0 they used 0).
   check: 8 clicks of the source in use; the mean offset of the taps before and after the correction. */
export let cal = null;

export function calStart(kind = 'sound') {
  calStop();
  const P = S.sp;
  if (P && (running(P) || armed(P))) { startRun(); paintSong(); } // keys are taps now: a run that was going is closed
  let a;
  try { a = audio(); latGuess(); } catch (_) { toast('No sound output available'); return; }
  const piano = kind === 'pm' || (kind === 'check' && clickSrc() === 'piano' && pianoClick());
  if (kind === 'pm' && !pianoClick()) { toast('Piano click needs the piano connected with piano control'); return; }
  const bm = E.CALIBRATION.beatMs;
  cal = { st: 'tap', kind, piano, taps: [], clicks: [], nodes: [], bm, tm: 0, job: null };
  if (piano) {
    // the piano clicks; the clicks to tap are its estimated beats from the first one after 0.5 s
    if (!pmGo(Math.round(60000 / bm), 4, cal)) { toast('The piano did not start its metronome'); cal = null; return; }
    const me = cal, t0 = performance.now();
    const wait = () => {
      if (cal !== me) return;
      const g = pmGrid(bm);
      if (!g) { if (performance.now() - t0 > 3000) { calStop(); toast(PM_NONE); return; } me.tm = setTimeout(wait, 100); return; }
      const from = performance.now() + 500, k0 = Math.ceil((from - g.t) / g.bm);
      for (let i = 0; i < E.CALIBRATION.clicks; i++) me.clicks.push(g.t + (k0 + i) * g.bm);
      me.tm = setTimeout(calDone, me.clicks[me.clicks.length - 1] - performance.now() + 700);
      paintSheet();
    };
    wait();
  } else {
    const bs = [{ i: 0, t: 0, len: 4, num: 4, den: 4 }];
    const J = TR.play({ bs, from: 0, to: 1, loop: true, passes: E.CALIBRATION.clicks / 4, mpb: bm, lead: 600, metroOnly: true });
    cal.job = J;
    for (let i = 0; i < E.CALIBRATION.clicks; i++) cal.clicks.push(J.perf(J.map.timeOf(i)));
    cal.tm = setTimeout(calDone, 600 + E.CALIBRATION.clicks * bm + 500);
  }
  S.sheet = 'songcal';
  paintSheet();
  if (a.state !== 'running') a.resume();
}

// Closing the sheet also silences the clicks that are still to come (0.23.0: they went on for some seconds).
export function calStop() {
  if (cal) {
    clearTimeout(cal.tm);
    if (cal.job) TR.stop(cal.job);
    if (cal.piano) pmFree(cal);
    for (const o of cal.nodes || []) { try { if (o) { o.onended = null; o.stop(); o.disconnect(); } } catch (_) { /* already over */ } }
  }
  cal = null;
}

export function calKey(t) {
  if (!cal || cal.st !== 'tap' || !cal.clicks.length) return;
  cal.taps.push(t);
  if (cal.taps.length >= E.CALIBRATION.clicks && t > cal.clicks[cal.clicks.length - 1] - cal.bm / 2) { clearTimeout(cal.tm); calDone(); return; }
  paintSheet();
}

function calDone() {
  if (!cal) return;
  if (cal.piano) pmFree(cal);
  if (cal.job) { TR.stop(cal.job); cal.job = null; }
  if (cal.kind === 'check') {
    const lat = E.runLatency(cfg.lat, cal.piano ? 'piano' : 'phone', S.latGuess);
    const r = E.calCheck(cal.taps, cal.clicks, lat);
    Object.assign(cal, { st: r ? 'chk' : 'bad', n: r ? r.n : cal.taps.length, chk: r, lat, old: lat });
    if (r) { cfg.lat = { ...(cfg.lat || {}), chk: { after: r.after, before: r.before, n: r.n, piano: !!cal.piano, t: Date.now() } }; saveCfg(); } // the hub shows the last check
    paintSheet();
    return;
  }
  const r = E.calibrate(cal.taps, cal.clicks);
  cal.old = cal.kind === 'pm' ? (cfg.lat && cfg.lat.pm != null ? cfg.lat.pm : 0) : latMs().ms;
  Object.assign(cal, r, { st: r.ok ? 'ok' : 'bad' });
  if (r.ok && cal.kind === 'pm') { cfg.lat = { ...(cfg.lat || {}), pm: r.ms, pmT: Date.now(), pmSpread: r.spread }; cal.ms = r.ms; saveCfg(); }
  else if (r.ok) { cfg.lat = { ...(cfg.lat || {}), ms: Math.max(0, r.ms), t: Date.now(), spread: r.spread }; cal.ms = cfg.lat.ms; saveCfg(); const lm = $('latMeta'); if (lm) lm.textContent = cfg.lat.ms + ' ms, measured'; const b = $('calBtn'); if (b) b.textContent = 'Delay ' + cfg.lat.ms + ' ms'; }
  paintSheet();
}

export const calSheetHtml = () => SV.calSheet({ st: cal.st, kind: cal.kind, piano: cal.piano, ready: cal.clicks.length > 0, taps: cal.taps.length, ms: cal.ms, spread: cal.spread, n: cal.n || 0, old: cal.old ?? latMs().ms, chk: cal.chk, canPm: pianoClick() });


// Songs list: one line about Performance (the last section or piece run, and whether the piece is learned).
export function songPerfLine(s) {
  const n = E.bars(s).length, fin = finH(s), pc = E.pieceCheck(s, PV(s), Date.now(), tzNow());
  if (pc.learned) return 'Performance: the whole piece is learned.';
  const whole = pc.passed ? 'whole piece passed twice in a row, learned check ' + pc.days.length + ' of 2' : 'whole piece not yet';
  const last = (PV(s).log || []).filter((e) => e.song === s.id && (e.mode === 'perf') && !e.hint && !(e.ab && !e.errs)).pop();
  if (!last) return 'Performance: not tried yet · ' + whole;
  const [f, t] = String(last.range).split('-').map(Number);
  const days = Math.max(0, E.dayOf(Date.now(), tzNow()) - E.dayOf(last.t, tzNow()));
  const when = days === 0 ? 'today' : days === 1 ? 'yesterday' : days + ' days ago';
  return 'Performance: ' + (f === 0 && t === n ? 'whole piece' : 'bars ' + (f + 1) + '–' + t) + (last.hands !== fin ? ' (' + SV.HAND_LABEL[last.hands] + ')' : '') + ' ' + (last.pass ? 'passed' : 'not yet') + ' ' + when + (f === 0 && t === n ? '' : ' · ' + whole);
}

// Personal fingering (0.37.0): tap a finger number or a note on the staff (Learn) -> picker under the staff (fingerPanel).
// P.fsel = { ns: the notes of the column (high to low), k }. Picking a finger for a single note closes the picker; a chord
// keeps it open for its other keys. Nothing here touches a run or progress.
function fingAct(x, v) {
  const P = S.sp;
  if (!P) return;
  const s = P.song;
  if (x === 'fing') {
    const [si, h, i] = String(v).split(':'), sys = ST.stfC && ST.stfC.r.systems[+si], ns = sys && sys.taps && sys.taps[h] && sys.taps[h][+i];
    if (!ns || !ns.length) return;
    const k = si + ':' + h + ':' + ns.map((n) => s.notes.indexOf(n)).join('.');
    P.fsel = P.fsel && P.fsel.k === k ? null : { ns: ns.slice(), k };
    if (P.fsel) { paintSong(); const el = $('fpan'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; }
  } else if (x === 'fpx') P.fsel = null;
  else if (!P.fsel) return;
  else if (x === 'fpk' || x === 'fpo') {
    const [i, f] = String(v).split(':').map(Number), n = P.fsel.ns[i];
    if (!n) return;
    E.setFinger(ST.fp, s, n, x === 'fpo' ? null : f);
    saveFp(); ST.fpRev++;
    if (x === 'fpk' && P.fsel.ns.length === 1) P.fsel = null;
  } else if (x === 'fpbar') { E.resetFingers(ST.fp, s, fpBarNotes(s, P.fsel.ns[0])); saveFp(); ST.fpRev++; }
  else if (x === 'fpall') { E.resetFingers(ST.fp, s); saveFp(); ST.fpRev++; }
  paintSong();
}

const fpBarOf = (s, n) => { const bs = E.bars(s); let b = 0; for (let i = 0; i < bs.length; i++) if (n.t >= bs[i].t - 1e-6) b = i; return b; };

const fpBarNotes = (s, n) => { const b = fpBarOf(s, n); return E.sliceNotes(s, b, b + 1, 'B'); };

export function paintFp() {
  const el = $('fpan');
  if (!el) return;
  const P = S.sp, s = P && P.song;
  let k = '', html = '';
  if (P && P.fsel && smode() === 'notes' && sview() === 'staff' && SC().fingers !== false && (() => { const inR = new Set(E.sliceNotes(s, P.from, P.to, 'B')); return P.fsel.ns.every((n) => inR.has(n)); })()) {
    const ns = P.fsel.ns, b = fpBarOf(s, ns[0]);
    k = P.fsel.k + '|' + ST.fpRev;
    const nm2 = (n) => E.songLabel(s, n.m);
    const title = ns.length > 1 ? 'Fingers for ' + ns.map(nm2).join(' ') + ', bar ' + (b + 1) : 'Finger for ' + nm2(ns[0]) + ', bar ' + (b + 1);
    html = SV.fingerPanel({ title, rows: ns.map((n) => ({ lbl: nm2(n), f: E.fOf(n), orig: n.f || 0, mine: !!n.pf })), bar: b + 1, barMine: E.countMine(s, fpBarNotes(s, ns[0])), allMine: E.countMine(s) });
  } else if (P && P.fsel) P.fsel = null;
  if (el.dataset.k !== k) { el.dataset.k = k; el.innerHTML = html; }
}

// Song actions of 0.16.0 (data-act="sg" data-x=...): one entry in the actions switch.
export function songAct(x, v, t) {
  const P = S.sp;
  if (/^f(ing|pk|po|pbar|pall|px)$/.test(x)) { fingAct(x, v); return; }
  switch (x) {
    // Songs screen (new look, stage 6): pick a song or a bar, its hands, the ⋯ rows
    case 'pick': S.sgSel = v; S.sgDet = true; S.sgBar = null; S.sgHands = ''; show('songs'); return;
    case 'sgback': S.sgDet = false; show('songs'); return;
    case 'sgbar': S.sgBar = +v; show('songs'); return;
    case 'sghands': S.sgHands = v; show('songs'); return;
    case 'sgfing': S.sheet = 'songfing'; paintSheet(); return;
    case 'sghow': S.sheet = 'songsabout'; paintSheet(); return;
    case 'sglhm': S.sheet = null; lhmPiece(t.dataset.id); return;
    case 'go': { // Continue on the Songs list: open the piece at its next step (a loop goes back to its phrase)
      const song = findSong(t.dataset.id), from = +t.dataset.from, to = +t.dataset.to, h = t.dataset.hands;
      if (!song) return;
      cfg.song.mode = { n: 'notes', c: 'recall', r: 'rhythm', p: 'perf' }[t.dataset.mode] || 'notes';
      if (S.screen === 'song') abandon('switched');
      flowOff();
      saveCfg();
      // a loop goes back to its phrase with the piece's hands (a loop of one hand alone went back with that hand: 0.23.0)
      const ph = t.dataset.loop ? song.phrases.find((p) => p.from <= from && p.to >= to) : null;
      if (t.dataset.tempo && cfg.song.mode === 'rhythm') setTempo(song, +t.dataset.tempo);
      openSong(song.id, null, h, { from, to, ...(ph ? { loop: { from: ph.from, to: ph.to, hands: finH(song), tempo: tempoPct(song) } } : {}) });
      return;
    }
    case 'next': if (P && P.nx) goStep(P.nx, P.nx.relearn || P.nx.reloop ? { ...P.loop, relearn: !!P.nx.relearn } : undefined); return;
    case 'alt': if (P && P.nx && P.nx.alt) goStep(P.nx.alt); return;
    case 'hint':
      if (!P || P.rev || !P.steps.length) return;
      P.hint = Math.min(P.idx, P.steps.length - 1); P.help = true; P.hinted = true; P.wrongT = null; P.wrongM = null;
      P.fb = 'Hint used: this try is kept but does not count.'; P.fbc = 'warn';
      paintSong(); return;
    // letters that stay on: one choice for every song, lessons too (never a block's own setting)
    // On the first tries of new bars and in a lesson the letters are on by themselves: his tap turns them off for these bars
    case 'letters': {
      if (!eyeTap()) return;
      const sure = P && lettersSure(P), on = lettersShown(P);
      if (sure) P.letOff = on ? P.from + '-' + P.to : '';
      if (on) cfg.song.letters = false; else if (!sure) cfg.song.letters = true;
      saveCfg(); if (P && cfg.song.letters) P.sawLetters = true; ST.dirty = true; paintSong(); return; }
    case 'fingers': { const c = SC(); c.fingers = c.fingers === false; saveCfg(); t.setAttribute('aria-checked', c.fingers !== false); paintSong(); return; }
    // View per mode (0.26.0): Learn lview, Recall cview, Rhythm view (a block's own settings in a session, like Fingers)
    case 'view': { const k = { notes: 'lview', recall: 'cview', rhythm: 'view' }[smode()]; if (!k) return; SC()[k] = v; saveCfg(); show('song'); return; }
    case 'main': { // the main piece: tap again to go back to the piece played last
      const id = t.dataset.id || (P && P.song && (P.song.base || P.song.id));
      if (!id) return;
      cfg.mainSong = cfg.mainSong === id ? '' : id;
      saveCfg(); ST.planCache = null;
      toast(cfg.mainSong ? 'Main piece: lessons follow it' : 'Lessons follow the piece played last');
      show(S.screen);
      return;
    }
    case 'fade': if (!E.FADE_IDS.includes(v)) return; SC().fade = v; saveCfg(); show('song'); return; // Recall help (thread F)
    case 'fadeauto': { const on = !SC().fadeAuto; SC().fadeAuto = on; saveCfg(); t.setAttribute('aria-checked', on); memSync(); return; }
    case 'rstart': SC().rstart = v; saveCfg(); show('song'); return;
    case 'guides': { const k = x, on = SC().guides === false; SC()[k] = on; saveCfg(); t.setAttribute('aria-checked', on); ST.dirty = true; paintSong(); return; }
    case 'howto': S.sheet = 'songhow'; paintSheet(); return;
    case 'scope': { const n = sbars().length; P.perfAll = v === 'all'; const r = P.perfAll ? { from: 0, to: n } : (v === 'step' ? P.stp : P.sec) || { from: P.from, to: P.to }; setRange(r.from, r.to); return; }
    case 'kb': { cfg.song.kbOff = !cfg.song.kbOff; saveCfg(); t.setAttribute('aria-checked', !cfg.song.kbOff); const was = $('kbblk').hidden; paintSong(); if (was && !$('kbblk').hidden) mountSong(true); return; }
    case 'tri': if (P) { P.triSel = P.triSel === +v ? null : +v; paintSong(); } return; // a try of the strip: what happened in it (0.45.0)
    case 'mbar': if (P) { P.mapSel = P.mapSel === +v ? null : +v; paintSong(); } return; // a bar of the map: one line why, one button (0.40.0)
    case 'dgo': drillGo(+v); return; // trouble spot drill (0.45.0)
    case 'mgo': { // practise a spot: mode:from:to[:hands] (map, result block, Progress panel)
      if (!P) return;
      const [m, f, to, h] = String(v).split(':');
      goStep({ mode: m, from: +f, to: +to, hands: h || P.hands });
      return;
    }
    case 'pp': cfg.song.pp = !cfg.song.pp; saveCfg(); paintSong(); return; // the Progress panel, folded by default
    case 'bar': { S.barInfo = E.barInfo(P.song, PV(P.song), +v); S.sheet = 'songbar'; paintSheet(); return; }
    case 'wkopen': if (P && P.wk) { P.wkOpen = v === '1'; if (!P.wkOpen) P.wkSel = 0; paintSong(); } return;
    case 'wk': if (P && P.wk) { P.wkSel = +v; paintSong(); } return; // a row of the Wrong keys card: both keys on the keyboard (0.28.0)
    case 'barloop': { S.sheet = null; paintSheet(); abandon('switched'); const loop = { from: P.from, to: P.to, hands: P.hands }; if (smode() === 'perf') { Object.assign(loop, { mode: 'perf', pre: P.pre }); SC().mode = 'recall'; saveCfg(); } setRange(+t.dataset.from, +t.dataset.to, loop); return; }
    case 'cal': calStart(); return;
    case 'calpm': calStart('pm'); return;
    case 'calchk': calStart('check'); return;
    // piano notes vs the click (0.70.0): + sends them later (piano behind = shown +, kept as a negative piano delay)
    case 'mo': { const l = cfg.lat || {}; cfg.lat = { ...l, mo: Math.max(-200, Math.min(200, (l.mo || 0) - +v)) }; saveCfg(); paintSheet(); return; }
    case 'calstop': calStop(); S.sheet = null; paintSheet(); return;
    // left hand (0.20.0)
    case 'pats': if (P && P.song.base) { S.patSel = P.song.pat; S.sheet = 'songpat'; paintSheet(); } return;
    case 'lhlist': { const v = findSong(t.dataset.id); if (!v || !v.base) return; openSong(v.id, 0); S.patSel = v.pat; S.sheet = 'songpat'; paintSheet(); return; }
    case 'psel': S.patSel = v; paintSheet(); return;
    case 'plisten': { const b = lhBase(P && P.song); if (b) { listenPattern(b, v); toast('Bars 1–4 with ' + E.patName(b, v)); } return; }
    case 'puse': { S.sheet = null; paintSheet(); const b = lhBase(P.song); if (!b) return; const fresh = !patStarted(b)(v); usePattern(b.id, v, fresh && v !== b.lhp.keep ? { mode: 'notes', from: b.phrases[0].from, to: b.phrases[0].to, hands: 'L' } : {}); return; }
    case 'lhgo': { const b = allSongs().find((x) => x.id === t.dataset.id); if (!b) return; usePattern(b.id, v, { open: true, mode: 'notes', from: b.phrases[0].from, to: b.phrases[0].to, hands: 'L' }); return; }
    case 'chords': if (P && P.song.base) { S.sheet = 'songchords'; paintSheet(); } return;
    case 'hpair': beatStart('pair', v.split('>')); return; // Harmony › Chord changes with the pair of a late change
    case 'lhview': cfg.song.lhv = v; saveCfg(); if (P) { P.fb = ''; P.fbc = ''; } show('song'); return;
    case 'pedal': case 'pedview': case 'pedhow': case 'pedsnd': case 'pedbar': case 'peditem': case 'pedset': case 'pedleft': pedalAct(x, v); return; // optional pedal practice
  }
}


// Mode switch: Performance plays a section or the whole piece with the final hands; leaving it brings back the bars that were open.
export function songMode(v) {
  const P = S.sp;
  if (!P || smode() === v) return;
  abandon('switched');
  const was = smode();
  if (was === 'notes' || was === 'recall') P.learnAs = was;
  if (v === 'recall') stagePickSet(P, 'practice'); // Explore shows the notes
  SC().mode = v;
  if (v === 'notes') SC().hide = false; // Learn shows the notes: names come back even when a block or Rhythm had them off (0.22.2)
  saveCfg();
  Object.assign(P, { fb: '', fbc: '', nx: null, res: '', lres: '', loop: null, heard: false, resKeep: 0 });
  if (v === 'perf') perfRange(P);
  else if (was === 'perf' && P.pre) { Object.assign(P, { from: P.pre.from, to: P.pre.to, hands: P.pre.hands }); P.pre = null; }
  show('song');
}

// Stage of the song screen (0.45.0, practice upgrade thread D): Explore | Practice | Perform. Perform = the two timed modes,
// Explore = Learn with notes whose tries never count for the level, Practice = Learn. A range with no finished try opens in
// Explore (decided once per range and hands, so the first full pass does not flip it under the player); his own pick
// (P.stagePick) wins for the visit. A lesson never auto-explores and writes no stage (the engine infers it as before).
// His pick belongs to the bars + hands it was made on (audit F5); moving to other bars or hands goes back to the automatic stage.
const stagePickKey = (P) => P.from + '-' + P.to + '-' + P.hands;

export const stagePickOf = (P) => (P.stagePick && P.stagePickK === stagePickKey(P) ? P.stagePick : null);

const stagePickSet = (P, v) => { P.stagePick = v; P.stagePickK = stagePickKey(P); };

// Letters by themselves: Explore and the notes steps of a lesson (Viktor 2026-12-15: "В эксплор я хочу видеть ноты
// названия", "в лесонс подписи нот"); otherwise only his Letters button
export const lettersSure = (P) => { const v = sview(); return v !== 'perf' && v !== 'blank' && (stageNow(P) === 'explore' || (!!ladInfo() && curShown())); };
export const lettersShown = (P) => !!cfg.song.letters || (lettersSure(P) && P.letOff !== P.from + '-' + P.to);

export function stageNow(P) {
  if (!P || !scored(P.song)) return null;
  const m = smode();
  if (m === 'rhythm' || m === 'perf') return 'perform';
  if (flowOn()) return 'practice';
  if (P.gstage && m === 'notes') return P.gstage; // a Guided Learning step: Explore on the first passes of a new fragment (0.52.0)
  if (m === 'recall' || inSes(S.sp)) return 'practice';
  if (P.drill || P.join) return 'practice'; // a trouble drill and Join steps are practice, whatever their own bars have (audit F2)
  const pick = stagePickOf(P);
  if (pick) return pick === 'explore' ? 'explore' : 'practice';
  const k = P.from + '-' + P.to + '-' + P.hands + '-' + (P.win ? P.win.join() : '');
  if (P.stageK !== k) { P.stageK = k; P.stageAuto = P.song.scale ? 'practice' : mst(P.song).list.some((a) => a.from === P.from && a.to === P.to && a.hands === P.hands && a.kind === 'learn' && a.done && !a.win) ? 'practice' : 'explore'; }
  return P.stageAuto;
}

// The tabs Learn | Flow | Rhythm | Perform (0.103.0). Learn always opens with the notes on (From memory is his own tap in it).
export function songTab(v) {
  const P = S.sp;
  if (!P) return;
  if (v === 'flow') { flowEnter(); return; }
  if (flowOn()) {
    abandon('switched'); flowOff(); saveCfg();
    if (v === 'learn') {
      stagePickSet(P, 'practice');
      if (smode() === 'notes' || smode() === 'recall') {
        Object.assign(P, { fb: '', fbc: '', nx: null, res: '', lres: '', loop: null, heard: false, resKeep: 0, triSel: null });
        show('song'); return;
      }
    }
  }
  if (v === 'learn' && smode() === 'recall') return;
  songMode({ learn: 'notes', rhythm: 'rhythm', perform: 'perf' }[v]);
}

export function setStage(v) {
  const P = S.sp;
  if (v === 'flow') { flowEnter(); return; }
  if (!P || !scored(P.song) || !['explore', 'practice', 'perform'].includes(v)) return;
  const flow = flowOn();
  if (flow) { abandon('switched'); flowOff(); saveCfg(); stagePickSet(P, v === 'explore' ? 'explore' : 'practice'); }
  const shown = curShown(), was = flow ? '' : stageNow(P);
  const to = v === 'perform' ? (shown ? 'rhythm' : 'perf') : v === 'explore' ? 'notes' : shown ? 'notes' : 'recall';
  if (to !== smode() || was !== v) abandon('switched'); // the broken-off try is stored under the stage it was played in (audit F6)
  if (v !== 'perform') stagePickSet(P, v);
  if (to !== smode()) { songMode(to); return; }
  if (was === v) return;
  Object.assign(P, { fb: '', fbc: '', nx: null, res: '', lres: '', loop: null, heard: false, resKeep: 0, triSel: null });
  show('song');
}

// The attempts block under the result: strip of the last 10 tries of this bucket, up to 3 lines of fact, the next stage
export function triHtml(P) {
  const s = P.song, c = mst(s), mode = smode(), [kind, shown] = LP.AXIS[mode] || LP.AXIS.notes, band = E.tempoBand(tempoPct(s));
  const bk = c.list.filter((a) => a.from === P.from && a.to === P.to && a.hands === P.hands && a.kind === kind && a.shown === shown && !a.win && !a.join && (kind === 'learn' || a.band === band));
  if (!bk.length) return '';
  const bs = E.bucketStats(bk, { tz: tzNow(), others: c.list });
  const ins = E.insights(bs, E.transitions(bk, s, { hands: P.hands, barList: sbars() }), null);
  const st = stageNow(P);
  let offer = null;
  if (!inSes(P) && kind === 'learn') {
    const fr = c.status.fragment(P.from, P.to, P.hands);
    if (st === 'explore' && bk.some((a) => a.done)) offer = { text: 'Full pass done. Practice counts every try for your level; nothing is locked.', btn: 'Go to Practice', stage: 'practice' };
    else if (st === 'practice' && fr && (fr.status === 'consistent' || fr.status === 'ready')) offer = { text: 'Clean in Practice. Perform is worth a try; nothing is locked.', btn: 'Try Perform', stage: 'perform' };
  }
  // the tapped try can be laid on the notes (Flow result, F4) when its keys are stored
  const pick = P.triSel != null && !inSes(P) && !P.o && !P.gd ? bs.window[P.triSel] : null;
  const row = pick && !pick.empty ? songLog().find((e) => e && E.attemptId(e) === pick.id) : null;
  const look = row && row.keys && E.flowOfRow(row, s) ? pick.id : null;
  return LP.attemptsBlock({ win: bs.window, sel: P.triSel ?? null, insights: ins, offer, hands: P.hands, look });
}

// Listen in Recall is help: the run is kept but does not count.
export function listenHelp() {
  const P = S.sp;
  if (!P || smode() !== 'recall') return;
  // while the review of the last run is up the next run has not started: it is marked when it starts (startRun)
  if (P.rev) { P.heard = true; P.fb = 'Listen counts as help: the next try is kept but does not count.'; P.fbc = 'warn'; return; }
  P.help = true;
  P.fb = 'Listen counts as help: this try is kept but does not count.';
  P.fbc = 'warn';
}
