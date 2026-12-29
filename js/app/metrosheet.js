// js/app/metrosheet.js: the metronome sheet, Find my tempo and the timing calibration hub (0.66.0, Rhythm Trainer plan
// stage W2-C). The settings are cfg.metro (read live by transport.js); the song's tempo stays cfg.song.tempo[id]. Views: js/metroview.js.
import * as E from '../engine/index.js';
import * as MV from '../metroview.js';
import * as TR from './transport.js';
import { ST } from './state.js';
import { S, cfg, saveCfg, toast } from './store.js';
import { SC, armed, beatMsOf, flowOn, latMs, running, sbars, setBpm, smode, songBpm, tempoPct, timed, unitOf } from './songcore.js';
import { metro, metroSrcInfo, metroSource, audio, stopListen } from './listen.js';
import { pianoClick } from './hub.js';
import { paintSheet } from './screens.js';
import { rtOwns } from './rtrainer.js';
import { tempoChanged } from './events.js';
import { startRun } from './songrun.js';

export const METRO_DEFAULTS = { sound: 'beep', accent: true, sub: 'auto', cin: 'auto', src: 'phone', adapt: true, vol: { click: 1, sub: 0.6, voice: 1, rh: 1, lh: 1 } };
const cm = () => cfg.metro || (cfg.metro = {});
export const metroCfg = () => ({ ...METRO_DEFAULTS, ...cm(), vol: { ...METRO_DEFAULTS.vol, ...(cm().vol || {}) } });

let taps = [], hear = null, hearOn = false, fmt = null, fmtFrom = 'metro', paused = false;
const UNIT = { 0.5: 'eighth', 1: 'quarter', 1.5: 'dotted quarter', 2: 'half' };
const SUBN = { 2: 'eighths', 3: 'triplets', 4: 'sixteenths' };

const song = () => S.sp && S.sp.song;
const clickBpm = () => Math.round(songBpm(song()) / unitOf());

// ---------- the metronome sheet ----------
export function metroSheetHtml() {
  const P = S.sp, has = !!P && S.screen === 'song', c = metroCfg();
  const u = has ? unitOf() : 1;
  let subHelp = 'quieter than the beats · Rhythm and Listen';
  if (has && c.sub === 'auto') {
    const sb = TR.subOf(P.notes || [], sbars()[P.from], beatMsOf(P.song));
    subHelp = sb > 1 ? `Auto: ${SUBN[sb]} here` : 'Auto: none here';
  } else if (c.sub === 'off') subHelp = 'No subdivision clicks';
  const info = has ? metroSrcInfo() : { show: false, piano: false, note: '' };
  return MV.metroSheet({
    hasSong: has, metro: !has || (smode() === 'rhythm' && rtOwns(P)) || smode() === 'recall' || flowOn() ? null : !!SC().metro,
    bpm: has ? clickBpm() : 0, unitName: UNIT[u] || 'beat', quarter: has && u !== 1 ? Math.round(songBpm(P.song)) : null,
    pct: has ? Math.round(tempoPct(P.song)) : 0, written: has ? Math.round(P.song.bpm / u) : 0,
    taps: E.tapBpm(taps), sound: c.sound, accent: c.accent !== false, sub: String(c.sub === 1 ? 'off' : c.sub), subHelp,
    cin: String(c.cin), src: info.piano ? 'piano' : 'phone', srcShow: info.show,
    srcHelp: info.note || (info.piano ? 'The FP-10 clicks the beats, timed by the piano click calibration. Subdivisions and voice stay off.' : 'Phone: exact timing, subdivisions and voice'),
    vol: c.vol, adapt: c.adapt !== false, hear: !!hear, lat: cfg.lat && cfg.lat.ms != null ? cfg.lat.ms : null, latPm: cfg.lat && cfg.lat.pm != null ? cfg.lat.pm : null,
  });
}

// set the click tempo (bpm of the click unit); the song keeps it as its own tempo
function setClickBpm(b) {
  const P = S.sp;
  if (!P || !Number.isFinite(b)) return;
  setBpm(P.song, Math.round(b * unitOf()));
  tempoChanged();
  refresh();
}

// the numbers of the sheet without drawing it again (a tap or a typed number keeps its focus)
function refresh() {
  if (S.sheet !== 'metro') return;
  const el = document.querySelector('[data-ms=metro]');
  if (!el) return;
  const m = document.createElement('div');
  m.innerHTML = metroSheetHtml();
  for (const id of ['mtInfo', 'mtTapInfo']) { const a = el.querySelector('#' + id), b = m.querySelector('#' + id); if (a && b) a.textContent = b.textContent; }
  srcSync(el, m);
  const a = el.querySelector('#mtBpm'), b = m.querySelector('#mtBpm');
  if (a && b && document.activeElement !== a) a.value = b.value;
}

// where the click comes from: the piano answers (or not) while the sheet is open, so the row follows it (paintSong)
let srcKey = '';
function srcSync(el, m) {
  const row = (x) => { const b = x.querySelector('[data-act=mt-src]'); return b && b.closest('.ms-r'); }, a = row(el), b = row(m);
  if (a && b && a.innerHTML !== b.innerHTML) a.innerHTML = b.innerHTML;
}
export function metroSheetSync() {
  if (S.sheet !== 'metro') { srcKey = ''; return; }
  const i = metroSrcInfo(), k = [i.show, i.piano, i.note].join('|');
  if (srcKey === k) return;
  srcKey = k; refresh();
}

function hearStart() {
  const P = S.sp;
  if (!P) return;
  try { audio(); } catch (_) { toast('No sound output available'); return; }
  if (ST.listen) stopListen();
  if (P && (running(P) || armed(P))) startRun();
  metro(false);
  const bs = sbars(), mpb = beatMsOf(P.song), c = metroCfg();
  const to = Math.min(bs.length, P.from + 2);
  if (c.sound === 'voice') TR.loadVoice();
  hearOn = true; // set before the job starts: its first pump asks alive()
  hear = TR.play({ bs, from: P.from, to, loop: true, mpb, cin: 0, lead: 120, metroOnly: true, sub: TR.subOf(P.notes || [], bs[P.from], mpb), alive: () => hearOn });
}

export function hearStop() {
  if (!hear) return;
  const h = hear;
  hear = null;
  hearOn = false;
  TR.stop(h);
  if (S.sp && S.screen === 'song' && !timed() && SC().metro) metro(true); // the switch was on: the free metronome goes on
}

// ---------- Find my tempo ----------
const barOfBeat = (bs, b) => { let i = 0; while (i + 1 < bs.length && bs[i + 1].t <= b + 1e-6) i++; return i; };

function fmtNew() {
  const P = S.sp, bs = sbars();
  fmt = { st: 0, keys: [], from: P.from, to: P.to, hands: P.hands, notes: E.sliceNotes(P.song, P.from, P.to, P.hands, bs), m: null, res: null };
  fmt.total = E.onsetsOf(fmt.notes).length;
}

export function fmtSheetHtml() {
  if (!fmt) fmtNew();
  const P = S.sp, bs = sbars(), f = fmt;
  const bars = f.from + 1 === f.to ? String(f.to) : `${f.from + 1}–${f.to}`;
  const known = E.tempoFromLog(ST.prog.log || [], P.song, f.from, f.to, bs);
  const m = f.m || { matched: 0, pts: [] };
  const o = { st: f.st, bars, known: known && known.conf !== 'low' ? known : null, got: m.matched, total: f.total, res: f.res, written: Math.round(P.song.bpm), start: null, chart: '', say: [] };
  if (f.st === 2 && f.res) {
    const r = f.res, gaps = E.tempoGaps(m.pts);
    o.chart = r.off ? '' : MV.gapChart(gaps, r.msPerBeat, r.bpm);
    if (r.off) o.say.push(r.even ? 'Eighths took as long as quarters: these are key presses, not the written rhythm. Play the rhythm as written and try again.' : 'The long and short notes are not in the written proportion, so this is not a tempo yet. Play the rhythm as written and try again.');
    else if (r.ratio != null) o.say.push(`Eighths take ${r.ratio} of a quarter: you play the rhythm, so this is a musical tempo, not key speed.`);
    for (const s of r.stops.slice(0, 2)) {
      const g = gaps.find((x) => Math.abs(x.b - s.beat) < 1e-6), bi = barOfBeat(bs, g ? g.to : s.beat), at = g && Math.abs(bs[bi].t - g.to) < 1e-6;
      o.say.push(`A stop of ${(Math.max(0, s.ms) / 1000).toFixed(1)} s ${at ? 'before' : 'in'} bar ${bi + 1} was left out.`);
    }
    if (r.conf === 'low' && !r.off) o.say.push('Too few steady gaps to be sure. Play the bars once more, all the way through.');
    if (m.matched < f.total) o.say.push(`${f.total - m.matched} of ${f.total} notes were not played in the written order and are left out.`);
    o.start = r.conf !== 'low' && !r.off ? Math.round(E.startTempo(r.bpm, P.song.bpm)) : null;
  }
  return MV.fmtSheet(o);
}

function fmtOpen(from) {
  const P = S.sp;
  if (!P || S.screen !== 'song') return;
  fmtFrom = from;
  fmtNew();
  S.sheet = 'fmt';
  paintSheet();
}

function fmtGo() {
  const P = S.sp;
  if (!P) return;
  if (ST.listen) stopListen();
  hearStop();
  metro(false);
  paused = true;
  if (running(P) || armed(P)) startRun(); // keys are notes of this reading now
  fmtNew();
  fmt.st = 1;
  paintSheet();
}

export const fmtOn = () => !!fmt && fmt.st === 1 && S.sheet === 'fmt';

// a key of the piano while Find my tempo listens: kept in order; the last written onset ends it
export function fmtKey(m, on, t) {
  if (!fmtOn() || !on || m < 0) return;
  fmt.keys.push({ ms: t, m });
  fmt.m = E.matchKeys(fmt.notes, fmt.keys);
  paintSheet();
  if (fmt.m.done) { const f = fmt; setTimeout(() => { if (fmt === f && f.st === 1) fmtFinish(); }, 350); }
}

function fmtFinish() {
  if (!fmt) return;
  const f = fmt;
  f.m = f.m || E.matchKeys(f.notes, f.keys);
  f.res = f.m.pts.length >= 5 ? E.tempoOf([f.m.pts]) : null;
  f.st = 2;
  paintSheet();
}

// ---------- the timing hub ----------
export function calHubHtml() {
  const l = latMs();
  return MV.calHub({ lat: cfg.lat && cfg.lat.ms != null ? cfg.lat.ms : null, guess: l.guess ? l.ms : 0, latPm: cfg.lat && cfg.lat.pm != null ? cfg.lat.pm : null, chk: cfg.lat && cfg.lat.chk ? cfg.lat.chk : null, canPm: pianoClick(), mo: cfg.lat && cfg.lat.mo ? -cfg.lat.mo : 0 });
}

// ---------- sheets in paintSheet ----------
// -> html or null when the sheet is not one of these
export function metroSheetFor(name) {
  if (name === 'metro') return metroSheetHtml();
  if (name === 'fmt') return fmtSheetHtml();
  if (name === 'calhub') return calHubHtml();
  return null;
}

// paintSheet calls this first: what the open sheet left running stops with it
export function sheetLeave() {
  if (S.sheet !== 'metro') hearStop();
  if (S.sheet !== 'fmt') { fmt = null; if (paused) { paused = false; if (S.sp && S.screen === 'song' && !timed() && SC().metro) metro(true); } }
}

export function openMetro() {
  if (!S.sp || S.screen !== 'song') return;
  taps = [];
  S.sheet = 'metro';
  paintSheet();
}

// ---------- taps ----------
export function mtAct(a, v) {
  const c = () => { cm(); return cfg.metro; };
  switch (a) {
    case 'mt-open': openMetro(); return;
    case 'mt-step': { const cur = clickBpm(), u = unitOf(), want = Math.round((cur + +v) * u); const q = Math.round(songBpm(song())); setClickBpm((want === q ? q + Math.sign(+v) : want) / u); return; }
    case 'mt-tap': {
      taps.push(performance.now());
      taps = taps.slice(-12);
      const r = E.tapBpm(taps);
      if (r.ready && r.bpm) setClickBpm(r.bpm); else refresh();
      return;
    }
    case 'mt-snd': if (!['wood', 'beep', 'voice'].includes(v)) return; c().sound = v; saveCfg(); if (v === 'voice') TR.loadVoice(); if (hear) { hearStop(); hearStart(); } paintSheet(); return;
    case 'mt-acc': c().accent = c().accent === false; saveCfg(); if (hear) { hearStop(); hearStart(); } paintSheet(); return;
    case 'mt-sub': c().sub = v === 'auto' || v === 'off' ? v : +v; saveCfg(); if (hear) { hearStop(); hearStart(); } paintSheet(); return;
    case 'mt-cin': c().cin = v === 'auto' ? 'auto' : +v; saveCfg(); paintSheet(); return;
    case 'mt-src': metroSource(v === 'piano').then(paintSheet); return;
    case 'mt-adapt': c().adapt = c().adapt === false; saveCfg(); paintSheet(); return;
    case 'mt-hear': if (hear) hearStop(); else hearStart(); paintSheet(); return;
    case 'mt-fmt': fmtOpen('metro'); return;
    case 'mt-fmt0': fmtOpen('setup'); return;
    case 'mt-fgo': fmtGo(); return;
    case 'mt-fstop': fmtNew(); paintSheet(); return;
    case 'mt-fdone': fmtFinish(); return;
    case 'mt-fuse': { const P = S.sp; if (!P || !(+v > 0)) return; setBpm(P.song, +v * 1); S.sp.offer = null; S.sheet = null; tempoChanged(); paintSheet(); toast('Start tempo ' + Math.round(+v) + ' bpm'); return; }
    case 'mt-back': if (S.sheet === 'fmt' && fmtFrom === 'metro') openMetro(); else { S.sheet = null; paintSheet(); } return;
    case 'mt-cal': S.sheet = 'calhub'; paintSheet(); return;
  }
}

// the typed bpm and the sliders
export function mtInput(e) {
  const a = e.target.dataset.act;
  if (a === 'mt-vol') { const k = e.target.dataset.v; cm(); cfg.metro.vol = { ...METRO_DEFAULTS.vol, ...(cfg.metro.vol || {}), [k]: +e.target.value }; if (e.type === 'change') saveCfg(); return true; }
  if (a === 'mt-bpm' && e.type === 'change') { const b = +e.target.value; if (Number.isFinite(b) && b > 0) setClickBpm(b); else refresh(); e.target.blur(); return true; }
  return false;
}
