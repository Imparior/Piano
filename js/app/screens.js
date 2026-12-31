// js/app/screens.js: Screen router: show / go / unmount, sheets, the on-screen keyboard mount and free play.. Split out of js/app.js (0.60.1), no behaviour change.
import { closeX } from '../frameparts.js';
import { pedalLeave, pedalSheetHtml } from './pedalui.js';
import * as V from '../views.js';
import * as E from '../engine/index.js';
import { WARMUPS, CIRCLE } from '../songs/lessonsongs.js';
import * as GV from '../guideview.js';
import * as TV from '../todayview.js';
import * as DV from '../drillviews.js';
import * as RV from '../rcview.js';
import * as DSR from '../sreadview.js';
import * as KV from '../keysview.js';
import * as LV from '../lhview.js';
import * as SV from '../songview.js';
import * as HV from '../harmonyview.js';
import * as STF from '../staffview.js';
import { buildKeyboard, rangeForWidth, attachPointers } from '../keyboard.js';
import { $, S, allSongs, appEl, cfg, held, realSongs, saveCfg, th } from './store.js';
import { ST } from './state.js';
import { inSes, kindsInfo, mapInfo, prereqFor, skillInfo, stepOptions, todayInfo } from './today.js';
import { gdDoneInfo, gdInfo, gdOn, gdStartInfo, gdWhyInfo } from './guided.js';
import { lesFoot, lesHead, lesOn, planClosed, planHtml } from './lessonui.js';
import { drillInfo, rhyMount, rhyPause } from './drills.js';
import { lhTm, lhmModel, lhmMount } from './lhmemory.js';
import { cal, calSheetHtml, calStop, stageNow } from './songact.js';
import { rtInfo } from './rtrainer.js';
import { songWords } from './songpaint.js';
import { metroSheetFor, sheetLeave } from './metrosheet.js';
import { chordSheetHtml, lhBase, lhInfo, patStates } from './accomp.js';
import { SC, abandon, flowOff, flowOn, kbOff, memInfo, mountSong, nxSlot, scored, smode, sview, tempoPct } from './songcore.js';
import { note, pianoClick, pm, pmFree, releaseVirtual } from './hub.js';
import { ladInfo, paintSesTime, sesLine, stopPreview } from './ladder.js';
import { metro, stopListen } from './listen.js';
import { appStop } from './joinhands.js';
import { feelCount, feelPaint, feelPause } from './byfeel.js';
import { beatLoop, beatPaint, beatPaintKb, beatStop } from './harmony.js';
import { shCount, shPaint, shPause } from './shifts.js';
import { mvCount, mvPaint, mvPause } from './moves.js';
import { cfCount, cfPaint, cfPause } from './chfeel.js';
import { ckMount, ckStop } from './minutecheck.js';
import { eyeOff } from './eye.js';
import { rcMount } from './rhythmcourse.js';
import { paintRead, readNext } from './readnotes.js';
import { fitKb, nextTask, paintTrain } from './trainer.js';
import { rp2Kb, rp2Next, rp2Paint } from './readpiano.js';
import { srIntroPaint, srKbRange, srMountKb, srNextTask, srPaint } from './staffcourse.js';
import { kcKb, kcNextTask, kcPaint } from './keycourse.js';
import { whyClose, whyPaint } from './explain.js';
import { rtSheetHtml } from './rtstage.js';
import { takesSheetHtml, takesStop } from './takes.js';
import { recLine, recMount, recSheetHtml, recSheetLeave, recsBody, recsLeave } from './recording.js';
import { playMount, playScreen } from './recplayer.js';
import { compareMount, compareScreen } from './reccompare.js';
import * as SGV from '../songsview.js';
import { songSheetInfo, songsInfo } from './songscreen.js';
import * as PGV from '../progressview.js';
import { historyInfo, progressInfo } from './progressinfo.js';

/* ---------- screens ---------- */
const BODY = {
  home: () => V.vHome(S, todayInfo()),
  sesdone: () => V.vSesDone(S, S.sesDone, E.recordRows(S.sesDone.rec, allSongs())),
  skills: () => PGV.vSkills(S, mapInfo()),
  history: () => PGV.vHistory(S, historyInfo()),
  path: () => V.vPath(S, E.pathState({ items: ST.data.items, prog: ST.prog, songs: realSongs().filter((s) => !s.songOnly), th: th() })),
  lessons: () => V.vLessons(S, todayInfo()),
  warmups: () => V.vWarmups(S, E.warmupGroups([...WARMUPS.slice(0, 4), E.circleNext(CIRCLE, ST.prog, th()), ...WARMUPS.slice(4)])),
  lesdone: () => V.vLessonDone(S, S.lesDone),
  guide: () => { const x = gdStartInfo(); return x ? GV.vGuideStart(x) : ''; },
  guidedone: () => { const x = gdDoneInfo(); return x ? V.vGuideDone(x) : ''; },
  connect: () => V.vConnect(S),
  train: () => V.vTrain(S, cfg),
  read: () => V.vRead(S, cfg),
  readdone: () => V.vReadDone(S, cfg, ST.data),
  summary: () => V.vSummary(S, cfg),
  practice: () => V.vPractice(S, cfg, ST.data, drillInfo()),
  feel: () => V.vFeel(S),
  feeldone: () => V.vFeelDone(S, cfg.blackNames),
  rhy: () => DV.vRhy(S),
  rhydone: () => DV.vRhyDone(S),
  rcx: () => RV.vRc(S, ST.data, window.innerWidth),
  rcxdone: () => RV.vRc(S, ST.data, window.innerWidth), // 0.41.0: the result is on the theme screen
  shift: () => DV.vShift(S),
  shiftdone: () => DV.vShiftDone(S),
  moves: () => DV.vMoves(S),
  movesdone: () => DV.vMovesDone(S),
  chfeel: () => DV.vChf(S),
  chfeeldone: () => DV.vChfDone(S),
  readp: () => DV.vReadP(S),
  sread: () => DSR.vSread(S),
  srintro: () => DSR.vSreadIntro(S),
  sreaddone: () => DSR.vSreadDone(S),
  readpdone: () => DV.vReadPDone(S),
  check: () => DV.vCheck(S),
  keys: () => KV.vKc(S),
  keysdone: () => KV.vKcDone(S),
  lhm: () => LV.vLhm(S, lhmModel()),
  checkdone: () => DV.vCheckDone(S),
  play: () => V.vPlay(S),
  progress: () => PGV.vProgress(S, progressInfo()),
  settings: () => V.vSettings(S, cfg),
  songs: () => SGV.vSongs(S, songsInfo()),
  song: () => { S.pianoClick = pianoClick(); const P = S.sp; return SV.vSong(S, { ...cfg, song: SC() }, { letters: !!cfg.song.letters, pedal: !P || inSes(P) || P.gd || P.gflow ? null : !!cfg.song.pedal, mode: smode(), stage: stageNow(P), flow: P.gflow ? true : scored(P.song) && !P.o && !P.gd && !inSes(P) ? flowOn() : undefined, sit: !!P.gflow, guided: !P.gflow && cfg.flow.mode === 'guided', trans: !P.gflow && cfg.flow.mode === 'trans', scored: scored(P.song), words: scored(P.song) ? songWords(P.song)[P.hands] : null, recLine: recLine(), lh: lhInfo(P.song), sec: P.sec, stp: P.stp, stpOn: !!P.stp && P.from === P.stp.from && P.to === P.stp.to, perfAll: P.perfAll, view: sview(), ladder: ladInfo(), guide: gdInfo(), les: lesOn('song'), gl: scored(P.song) && !P.song.warm && !inSes(P) && !gdOn(), kbCan: V.midiOk(S.midi), kbOff: kbOff(), mem: memInfo(P), nxp: nxSlot(P), rt: rtInfo(P), tempoPct: tempoPct(P.song) }); },
  hsum: () => HV.vHSum(S.hsum, E.H_BUILD),
  beat: () => HV.vBeat(S.beat, V.chip(S.midi)),
  recs: () => recsBody(),
  recplay: () => playScreen(),
  reccmp: () => compareScreen(),
  bsum: () => HV.vBeatSum(S.bsum, E.H_RULES.beat),
};

export const banner = () => (S.newVersion ? '<div class="banner" style="margin-top:8px"><div class="g">New version · tap to update</div><button class="btn" data-act="reload">Update</button></div>' : '');

function unmount() {
  releaseVirtual();
  if (S.round) clearTimeout(S.round.tm);
  if (S.read) clearTimeout(S.read.tm);
  if (S.screen === 'song') abandon('left');
  cancelAnimationFrame(ST.songRaf);
  stopListen();
  appStop(S.sp);
  metro(false);
  if (S.sp) { clearTimeout(S.sp.tm); if (S.screen === 'song' && S.sp.pm) { S.sp.pm = false; pm.stop(); } }
  if (S.screen === 'feel') feelPause();
  if (S.screen === 'beat') beatStop();
  if (S.screen === 'rhy') rhyPause();
  if (S.screen === 'shift') shPause();
  if (S.screen === 'moves') mvPause();
  if (S.screen === 'chfeel') cfPause();
  if (S.screen === 'check') ckStop();
  if (S.screen === 'lhm') clearTimeout(lhTm);
  if (S.rp2) clearTimeout(S.rp2.tm);
  if (S.sr) clearTimeout(S.sr.tm);
  ST.kb = null; ST.kbInput = null;
}

export function show(name) {
  if (!BODY[name]) name = 'home';
  if (name === 'song' && !S.sp) name = 'songs';
  if (name === 'lesdone' && !S.lesDone) name = 'home';
  if (name === 'sesdone' && !S.sesDone) name = 'home';
  if ((name === 'read' && (!S.read || S.read.finished)) || (name === 'readdone' && !(S.read && S.read.finished))) name = 'home';
  if ((name === 'feel' && (!S.feel || S.feel.finished)) || (name === 'feeldone' && !S.feelSum)) name = 'practice';
  if ((name === 'rhy' && (!S.rr || S.rr.done)) || (name === 'rhydone' && !S.rpSum)) name = 'practice';
  if (name === 'rcxdone') name = 'rcx';
  if (name === 'rcx' && !S.rc) name = 'practice';
  if ((name === 'shift' && (!S.sh || S.sh.finished)) || (name === 'shiftdone' && !S.shSum)) name = 'practice';
  if ((name === 'moves' && (!S.mv || S.mv.finished)) || (name === 'movesdone' && !S.mvSum)) name = 'practice';
  if ((name === 'chfeel' && (!S.cf || S.cf.finished)) || (name === 'chfeeldone' && !S.cfSum)) name = 'practice';
  if ((name === 'readp' && (!S.rp2 || S.rp2.finished)) || (name === 'readpdone' && !S.rpdSum)) name = 'practice';
  if ((name === 'sread' && (!S.sr || S.sr.finished)) || (name === 'srintro' && (!S.sri || S.sri.finished)) || (name === 'sreaddone' && !S.srSum)) name = 'practice';
  if ((name === 'check' && (!S.ck || S.ck.done)) || (name === 'checkdone' && !S.ckSum)) name = 'practice';
  if ((name === 'recplay' && !S.recPl) || (name === 'reccmp' && !S.recCmp)) name = 'recs';
  if (name === 'lhm' && !S.lh) name = S.sp ? 'song' : 'songs';
  if ((name === 'keys' && (!S.kc || S.kc.finished)) || (name === 'keysdone' && !S.kcSum)) name = 'practice';
  if ((name === 'train' && (!S.round || S.round.finished)) || (name === 'summary' && !(S.round && S.round.finished))) name = 'home';
  if ((name === 'hsum' && !S.hsum) || (name === 'bsum' && !S.bsum) || (name === 'beat' && (!S.beat || S.beat.done))) name = 'practice';
  if (S.screen === 'beat' && name !== 'beat' && S.beat) { S.beat.done = true; pmFree(S.beat); } // leaving a round of changes ends it, nothing is counted
  const sc = appEl.querySelector('.scroll'), dl = appEl.querySelector('.dlist');
  const keep = sc && S.screen === name ? sc.scrollTop : 0, keepList = dl && S.screen === name ? dl.scrollTop : 0;
  eyeOff(true); // the eye never stays on across a screen
  unmount();
  if (name !== 'warmups') stopPreview();
  recsLeave(name);
  if (name !== 'song') S.fsetup = S.frange = false; // the plates open closed on the next piece
  if (S.screen === 'song' && ['songs', 'home', 'progress', 'practice'].includes(name) && S.sp && !S.sp.gflow && flowOn()) { flowOff(); saveCfg(); } // ‹ and back leave in one tap: the piece opens in Learn next time
  if (S.screen === 'song' && name === 'songs' && S.sp) S.sgSel = S.sp.song.base || S.sp.song.id; // back on the list: the song just left is picked
  if (name === 'songs' && !['songs', 'song', 'guide', 'lhm', 'recs'].includes(S.screen)) S.sgDet = false; // from another screen a phone shows the list
  S.screen = name;
  document.title = 'Piano';
  appEl.innerHTML = V.shell(name, BODY[name](), banner(), lesOn(name) ? { head: lesHead(name), foot: lesFoot(name) } : null);
  paintSesTime();
  const sc2 = appEl.querySelector('.scroll'), dl2 = appEl.querySelector('.dlist');
  if (sc2 && keep) sc2.scrollTop = keep;
  if (dl2 && keepList) dl2.scrollTop = keepList;
  // in a lesson the lesson's own header stands, and its Skip joins the drill's dock
  const ld = $('ldock'), dk = appEl.querySelector('.ddock');
  if (ld && dk) dk.append(ld);
  paintSheet();
  if (name === 'song') mountSong();
  if (name === 'read') { if (!S.read.task) readNext(); else paintRead(); }
  if (name === 'train') { mountKb(); if (!S.round.task) nextTask(); else { fitKb(S.round.task); paintTrain(); } }
  if (name === 'play') { mountKb(); paintPlay(); }
  if (name === 'feel') { if (S.feel.started) feelPaint(); else feelCount(); }
  if (name === 'beat') { mountKb(); beatPaint(); beatLoop(); }
  if (name === 'rhy') rhyMount();
  if (name === 'rcx') rcMount();
  if (name === 'shift') { if (S.sh.started) shPaint(); else shCount(); }
  if (name === 'moves') { if (S.mv.started) mvPaint(); else mvCount(); }
  if (name === 'chfeel') { if (S.cf.started) cfPaint(); else cfCount(); }
  if (name === 'readp') { if (!S.rp2.ph) rp2Next(); else { rp2Kb(); rp2Paint(); } }
  if (name === 'sread') { if (!S.sr.t) srNextTask(); else { srMountKb(srKbRange(E.srUnit(S.sr.unit))); srPaint(); } }
  if (name === 'srintro') { ST.kb = null; srIntroPaint(); }
  if (name === 'check') ckMount();
  if (name === 'keys') { mountKb(); if (!S.kc.task) kcNextTask(); else { kcKb(); kcPaint(); } }
  if (name === 'lhm') lhmMount();
  if (name === 'recplay') playMount();
  if (name === 'reccmp') compareMount();
  recMount(); // the microphone button (audio stage 3)
  if (S.bk) S.bk.screen(); // backup (S1): a sitting or run that just ended syncs a few seconds later
}

let goHash = ''; // the hash go() asked for last: any other hash change is Back / Forward

export function go(name) {
  S.sheet = null; S.why = null; // a help card left open would block every later ?
  if (location.hash === '#/' + name) show(name); else { goHash = '#/' + name; location.hash = goHash; }
}

// Back (browser, Android) changes the hash without go(). With something lying on the screen (a sheet, the Results
// panel, Setup) it closes that only: the screen he was on stays as it was (history.forward returns to its entry; a
// pushed one would be skipped by the next Back). The session's own sheets are not closed: they wait for an answer.
let stay = ''; // the hash Back is being undone to

// Under this width the Drills list and the picked drill are two pages (css .dpage)
export const PHONE_Q = '(max-width:599px)';

// The two plates over the notes (bars at the left, Options at the right) open and close in place: the run is not touched
export function plateSet(id, on) {
  const key = id === 'frange' ? 'frange' : 'fsetup', el = $(id), b = $(id === 'frange' ? 'phBtn' : 'setupBtn');
  S[key] = on;
  if (el) el.classList.toggle('open', on);
  if (b) b.setAttribute('aria-expanded', String(on));
  if (on) ST.dirty = true; // what is in it is painted now
}
export function platesShut() {
  if (!S.fsetup && !S.frange) return false;
  plateSet('fsetup', false); plateSet('frange', false);
  return true;
}

export function closeOnTop() {
  const dp = $('dplate');
  if (dp && dp.classList.contains('open')) { dp.classList.remove('open'); return true; }
  if (S.screen === 'practice' && S.det && !S.sheet && matchMedia(PHONE_Q).matches) { S.det = false; show('practice'); return true; }
  if (S.screen === 'songs' && S.sgDet && !S.sheet && matchMedia(PHONE_Q).matches) { S.sgDet = false; show('songs'); return true; }
  if (S.sheet) {
    if (['lesnext', 'early', 'stepback', 'prereq'].includes(S.sheet)) return false;
    if (S.why) whyClose(); else { S.sheet = null; paintSheet(); }
    return true;
  }
  if (S.screen !== 'song') return false;
  const r = $('rsheet');
  if (r && !r.classList.contains('min')) { r.classList.add('min'); const b = $('rsShow'); if (b) b.setAttribute('aria-expanded', 'false'); return true; }
  return platesShut();
}

window.addEventListener('hashchange', () => {
  if (stay) { const h = stay; stay = ''; if (location.hash === h) return; }
  if (location.hash !== goHash && closeOnTop()) {
    stay = goHash = '#/' + S.screen;
    history.forward();
    return;
  }
  show(location.hash.replace('#/', '') || 'home');
});

export function paintSheet() {
  if (S.sheet !== 'lesplan') planClosed();
  if (S.sheet !== 'songcal' && cal) calStop(); // the delay calibration ends with its sheet
  recSheetLeave(); // the Recording sheet's microphone is let go with it
  sheetLeave(); // the metronome sheet's own sound and Find my tempo's listening end with it
  if (!/^ped/.test(S.sheet || '')) pedalLeave(); // the pedal sheets' sound ends with them
  const msh = metroSheetFor(S.sheet); // metronome, Find my tempo, timing hub (0.66.0)
  if (msh) { $('sheet').innerHTML = `<div class="sheetbg" data-act="sheet" data-v="" data-bg><div class="sheet">${msh}</div></div>`; return; }
  if (S.sheet !== 'songpat' && ST.listen && ST.listen.pat) stopListen(); // the picker's Listen ends with its sheet
  if (S.sheet !== 'takes') takesStop(); // so does an old take
  const bg = (h) => `<div class="sheetbg" data-act="sheet" data-v="" data-bg><div class="sheet">${closeX(h)}</div></div>`;
  if (S.sheet === 'why' && S.why) { whyPaint(); return; }
  if (/^ped/.test(S.sheet || '') && S.screen === 'song' && S.sp) { const h = pedalSheetHtml(S.sp); if (h) { $('sheet').innerHTML = bg(h); return; } S.sheet = null; }
  if (S.sheet === 'songbar' && S.sp && S.barInfo) { $('sheet').innerHTML = bg(SV.barSheet(S.sp.song, S.barInfo, songWords(S.sp.song))); return; }
  if (S.sheet === 'lesplan') { const h = planHtml(); if (h) { $('sheet').innerHTML = `<div class="sheetbg left" data-act="sheet" data-v="" data-bg><div class="sheet">${h}</div></div>`; return; } S.sheet = null; }
  if (S.sheet === 'leskind') { $('sheet').innerHTML = `<div class="sheetbg left" data-act="sheet" data-v="" data-bg><div class="sheet">${TV.vKinds(kindsInfo())}</div></div>`; return; }
  if (S.sheet === 'gdwhy' && gdOn()) { $('sheet').innerHTML = bg(GV.whySheet(gdWhyInfo())); return; }
  if (S.sheet === 'songcal' && cal) { $('sheet').innerHTML = bg(calSheetHtml()); return; }
  if (S.sheet === 'rtres' && S.sp && S.sp.rtj) { $('sheet').innerHTML = bg(rtSheetHtml(S.sp)); return; } // Rhythm Trainer result (W2-E)
  if (['rec', 'reclim', 'recmore', 'recren', 'recexp', 'recpick', 'recsync'].includes(S.sheet)) { $('sheet').innerHTML = bg(recSheetHtml()); return; } // the microphone (audio stage 3)
  if (S.sheet === 'takes') { $('sheet').innerHTML = bg(takesSheetHtml()); return; } // old tries of a piece (stage 0 of recordings)
  if (S.sheet === 'songmore' || S.sheet === 'songfing') { const x = songSheetInfo(); if (x) { $('sheet').innerHTML = bg(S.sheet === 'songmore' ? SGV.moreSheet(x) : SGV.fingersSheet(x)); return; } S.sheet = null; }
  if (S.sheet === 'progmore') { $('sheet').innerHTML = bg(PGV.moreSheet(progressInfo().rep)); return; }
  if (S.sheet === 'freeconn') { $('sheet').innerHTML = bg(V.connSheet()); paintPlay(); return; }
  if (S.sheet === 'progans') { $('sheet').innerHTML = bg(PGV.answersSheet(ST.data, cfg)); return; }
  if (S.sheet === 'songsabout') { $('sheet').innerHTML = bg(SGV.aboutSheet()); return; }
  if (S.sheet === 'songhow') { $('sheet').innerHTML = bg(STF.howToHtml()); const K = STF.HOWTO_KEYS, h = $('hkb'); if (h) buildKeyboard(h, K.lo, K.hi, 110).paint(K.states, K.labels, {}); return; }
  if (S.sheet === 'songpat' && S.sp && S.sp.song.base) { $('sheet').innerHTML = bg(SV.patSheet(lhBase(S.sp.song), patStates(S.sp.song), S.sp.song.pat, S.patSel || S.sp.song.pat)); return; }
  if (S.sheet === 'songchords' && S.sp && S.sp.song.base) { $('sheet').innerHTML = bg(chordSheetHtml(S.sp.song)); return; }
  const ss = sesSheet();
  $('sheet').innerHTML = ss ? `<div class="sheetbg"${ss.bg ? ' data-act="sheet" data-v="" data-bg' : ''}><div class="sheet">${closeX(ss.html)}</div></div>` : S.sheet === 'songimp' && S.imp ? `<div class="sheetbg" data-act="sheet" data-v="" data-bg><div class="sheet">${SV.vImportSheet(S)}</div></div>` : closeX(V.vSheet(S, ST.data));
}

// Sheets of Today, the session, the skill map and history.
function sesSheet() {
  const k = S.sheet, ses = S.ses;
  if (ses.on && ['lesnext', 'early', 'stepback', 'prereq'].includes(k)) {
    const b = ses.blocks[ses.block], nx = ses.blocks[ses.block + 1];
    if (k === 'lesnext') return { html: V.vSesNext(ses, sesLine(b), ses.auto || 0, Math.round(performance.now() - (ses.autoAt || 0))) };
    if (k === 'early') return { html: V.vSesEarly(ses, b.early || sesLine(b), Math.max(1, Math.round((ses.bEnd - (ses.sheetAt || performance.now())) / 60000)), nx && nx.p.part !== 'free' ? nx : null, b.earlyCap, nx) };
    if (k === 'stepback') return { html: V.vSesStep(stepOptions(b), S.pick || 0) };
    if (k === 'prereq') { const p = prereqFor(b); return p ? { html: V.vSesPrereq(p) } : null; }
  }
  if (k === 'skill' && S.skillSel) { const x = skillInfo(S.skillSel); return x ? { html: V.vSkillSheet(x), bg: true } : null; }
  if (k === 'oldrec') { const rec = (ST.data.lessons || [])[S.oldSel]; return rec ? { html: V.vOldSheet(rec, (E.LESSONS.find((l) => l.n === rec.n) || {}).title || ''), bg: true } : null; }
  return null;
}

export function mountKb(range, plain) {
  const host = $('kbw');
  const [lo, hi] = range || rangeForWidth(host.clientWidth || 360);
  // song keyboard: keep it about 150 px tall whatever the range
  const whites = [...Array(hi - lo + 1)].filter((_, i) => [0, 2, 4, 5, 7, 9, 11].includes((lo + i) % 12)).length;
  const px = Math.max(110, Math.min(170, window.innerHeight * 0.26));
  ST.kb = buildKeyboard(host, lo, hi, range && !plain ? Math.round((px * whites * 24) / (host.clientWidth || 600)) : 130);
  ST.kbInput = attachPointers(host, () => ST.kb && ST.kb.svg, (m, on) => note(m, on, 'screen'));
}

let rz = 0;

window.addEventListener('resize', () => {
  clearTimeout(rz);
  rz = setTimeout(() => {
    if (S.screen === 'song') { if (!ST.kbInput || !ST.kbInput.busy()) mountSong(true); return; }
    if (!ST.kb || ST.kbInput.busy()) return;
    const [lo, hi] = rangeForWidth($('kbw').clientWidth);
    if (lo !== ST.kb.lo || hi !== ST.kb.hi) { mountKb(); if (S.screen === 'train' && S.round && S.round.task) fitKb(S.round.task); S.screen === 'train' ? paintTrain() : S.screen === 'beat' ? beatPaintKb() : paintPlay(); }
  }, 150);
});

/* ---------- free play ---------- */
export function paintPlay() {
  if (!ST.kb) return;
  const o = {};
  held.forEach((_, m) => (o[m] = 'held'));
  const labels = {};
  // the notes are named the way the found chord is written: E♭ G B♭, not D♯ G A♯
  const c = E.detectChord([...held.keys()]);
  const sp = c ? Object.fromEntries(E.chordNames(c.root, c.type).map((n) => [E.parseName(n).pc, n])) : {};
  const nameOf = (m) => sp[m % 12] || E.SHARP[m % 12];
  held.forEach((_, m) => (labels[m] = nameOf(m)));
  ST.kb.paint(o, labels);
  const keys = [...held.keys()].sort((a, b) => a - b);
  const names = keys.map((m) => `<span class="chip">${nameOf(m)}${E.octaveOf(m)}</span>`).join('');
  $('pc').textContent = keys.length ? E.chordLabel(c) || keys.map(nameOf).join(' ') : 'Play any keys';
  $('ph').innerHTML = names || '<span class="meta">The name of the note or chord appears here.</span>';
  $('pconn').textContent = 'Connection: ' + (V.midiOk(S.midi) ? V.midiName(S.midi) : 'No piano');
  if ($('pl')) {
    $('pl').textContent = S.log.slice(0, 12).join('\n') || 'Waiting for events…';
    $('pstat').textContent = V.playStatus(S.midi);
  }
}
