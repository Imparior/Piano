// js/app.js: entry. The app code lives in js/app/*.js (one file per area, see docs/CODEMAP.md); this file starts it.
import './app/store.js';
import './app/hub.js';
import './app/screens.js';
import './app/trainer.js';
import './app/harmony.js';
import './app/readnotes.js';
import './app/byfeel.js';
import './app/moves.js';
import './app/keycourse.js';
import './app/lhmemory.js';
import './app/chfeel.js';
import './app/drills.js';
import './app/rhythmcourse.js';
import './app/shifts.js';
import './app/readpiano.js';
import './app/staffcourse.js';
import './app/minutecheck.js';
import './app/today.js';
import './app/ladder.js';
import './app/songcore.js';
import './app/guided.js';
import './app/eye.js';
import './app/songrun.js';
import './app/wrongkey.js';
import './app/rhythmmode.js';
import './app/songpaint.js';
import './app/songact.js';
import './app/accomp.js';
import './app/joinhands.js';
import './app/listen.js';
import './app/transport.js';
import './app/events.js';
import './app/explain.js';
import './app/datafile.js';
import './app/update.js';
import './app/recording.js';
import { repoPending, repoRecs } from './app/reclib.js';
import './app/wire.js';
import * as E from './engine/index.js';
import * as BK from './backup.js';
import * as V from './views.js';
import { G, gdAct, gdInfo, gdStart, gdTick } from './app/guided.js';
import { joinInfo, joinPick } from './app/joinhands.js';
import { lhmAct, lhmInit, lhmOpen } from './app/lhmemory.js';
import { srStart } from './app/staffcourse.js';
import { fitKb, hRound, listenTask, nextTask, paintTrain, skip, startRound } from './app/trainer.js';
import { beatEnd, beatStart, hAct, hStep, hintTask } from './app/harmony.js';
import { kcNextTask, kcStart } from './app/keycourse.js';
import { rcAct, rcKey, rcOff, rcPos, rcStart } from './app/rhythmcourse.js';
import { mvStart } from './app/moves.js';
import { cfStart } from './app/chfeel.js';
import { BUSY, planProg, sesBlockDone, sesGo, sesMore, sesRunDone, sesStart, sesTick, stepBack, syncSk, todayPlan } from './app/today.js';
import { ladAct, ladInfo, ladMove, sesEnd } from './app/ladder.js';
import { feelNext, feelStart } from './app/byfeel.js';
import { drillAct, rhyKey, rpList, rpStart } from './app/drills.js';
import { shNext, shStart } from './app/shifts.js';
import { rp2Start } from './app/readpiano.js';
import { ckFinish, ckStart } from './app/minutecheck.js';
import { armed, goStep, openSong, running, setRange, unloop } from './app/songcore.js';
import { midi, note } from './app/hub.js';
import { $, LIB_KEY, S, SKEY, allSongs, appEl, arc, arcBoot, arcIds, arcInfo, cfg, findSong, held, hist, histReady, songLog, saveProg, snapshot, songHistory, toast } from './app/store.js';
import { go, show } from './app/screens.js';
import { paintRead, readAnswer, readNext, readStart } from './app/readnotes.js';
import { checkUpdate, initSW, repaint, swReg } from './app/update.js';
import { paintSong } from './app/songpaint.js';
import { rhythmStart } from './app/rhythmmode.js';
import * as RT from './app/rtrainer.js';
import { cal, songMode } from './app/songact.js';
import { exportStats, merge, mergeText } from './app/datafile.js';
import { flowInfo, flowRecords } from './app/flowhist.js';
import { ST } from './app/state.js';
import { eyeOff, eyeOn } from './app/eye.js';
import { watchErrors } from './app/diary.js';
import { logRaw } from './app/rawrun.js';

watchErrors(); // the error diary (big check F2)

window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ST.installEv = e; if (S.screen === 'settings') show('settings'); });

window.addEventListener('appinstalled', () => { ST.installEv = null; toast('Installed'); if (S.screen === 'settings') show('settings'); });

document.addEventListener('visibilitychange', () => { if (!document.hidden && swReg) swReg.update().catch(() => {}); });


window.__piano = { history: songLog, flow: { records: flowRecords, info: flowInfo }, rt: RT, gd: () => G, guideRhythm: (on) => E.guideRhythm(on), gdStart, gdAct, gdInfo, gdTick, joinInfo, joinPick, lhmOpen, lhmInit, lhmAct, eyeHold: () => eyeOn('test'), eyeRelease: () => eyeOff(), srStart, harmony: { hRound, hStep, beatStart, beatEnd, hAct }, kcStart, kcNextTask, rcStart, rcKey, rcAct, rcPos: () => (S.rc ? rcPos(S.rc) : null), rcOff, mvStart, cfStart, sesTick, sesRunDone, sesEnd, syncSk, todayPlan, feelStart, feelNext, rpStart, rpList, rhyKey, shStart, shNext, rp2Start, ckStart, ckFinish, drillAct, state: () => S, goStep, unloop, note, held, prog: () => ST.prog, data: () => ST.data, cfg: () => cfg, E, startRound, nextTask, show, go, openSong, readStart, readNext, readAnswer, paintRead, sesStart, sesGo, sesBlockDone, sesMore, ladMove, ladAct, ladInfo, hintTask, repaint, planProg, stepBack, todayPlan2: () => todayPlan(), skip, listenTask, paintTrain, paintSong, fitKb, setRange, rhythmStart, allSongs, kb: () => ST.kb, cal: () => cal, songMode, arc: () => arc, arcIds, songHistory, exportStats, merge, saveProg }; // handles for the e2e checks

logRaw(); // a run whose judging was cut off last time: its keys go into the history
show(location.hash.replace('#/', '') || 'home');
// play frame (0.62.0): turning the Fold (or resizing a window) across landscape / portrait redraws the screen in the other
// layout; a run that is going on is never cut: the redraw waits for the next screen
document.documentElement.classList.toggle('fr', V.frameOn()); // CSS of the frame layout (rail, compact strip) hangs on this class
if (typeof matchMedia === 'function') matchMedia(V.FRAME_Q).addEventListener('change', () => { document.documentElement.classList.toggle('fr', V.frameOn()); if (S.screen === 'song' && S.sp && (running(S.sp) || armed(S.sp) || (S.sp.live && S.sp.keys && S.sp.keys.length))) return; show(S.screen); });

// the history is read after the first screen is up: show what it knows, and again when tries were taken back after a crash
const showHistory = () => { if (hist.size && !BUSY.includes(S.screen) && !S.sheet) show(S.screen); };
histReady.then(showHistory);
window.__piano.arcReady = arcBoot().then(() => { if (S.screen === 'settings') repaint(); else if (arcInfo.back) showHistory(); });

/* ---------- backup to Piano-Data (track S1, backup.js + engine/sync.js) ---------- */
// The stored texts go as they are; another device's state comes in through the Restore merge (never deletes).
const BK_KEYS = { data: E.STORAGE_KEY, progress: E.SONG_KEY, songs: LIB_KEY, fingers: E.FINGERS_KEY, pedal: E.PEDAL_KEY, settings: SKEY, errors: E.ERR_KEY };

S.bk = BK.createBackup({
  arc: () => arc, arcIds, version: V.APP_VERSION, storage: localStorage, toast,
  repo: (window.__pianoSync && window.__pianoSync.repo) || undefined, branch: (window.__pianoSync && window.__pianoSync.branch) || undefined, // tests only
  fetch: (...a) => fetch(...a),
  local: () => { const o = {}; for (const [k, key] of Object.entries(BK_KEYS)) { try { o[k] = localStorage.getItem(key); } catch (_) { o[k] = null; } } return o; },
  isEmpty: () => !Object.keys(ST.data.items).length && !ST.prog.log.length && !arcIds.size && !(ST.data.log || []).length,
  dataLog: () => ST.data.log,
  busy: () => BUSY.includes(S.screen),
  recordings: (dev, sent) => repoRecs(dev, sent, arcIds),
  recPending: (sent) => repoPending(sent, arcIds),
  snapshot: () => E.toBackup(ST.data, S.backupExtra()),
  preCopy: () => snapshot('before the first backup sync'),
  mergeIn: async (p) => {
    const text = JSON.stringify({ ...(p.data && typeof p.data === 'object' ? p.data : E.emptyData()), songs: { progress: p.progress, lib: p.lib, fingers: p.fingers, pedal: p.pedal }, settings: p.settings });
    const m = mergeText(text, null, { settings: !!p.settings });
    return m ? { items: m.r.added + m.r.updated, runs: m.runs } : {};
  },
  mergeAttempts: async (list) => {
    if (!arc || !list.length) return 0;
    const inA = list.map((e) => ({ ...e }));
    E.migrateAttempts({ log: inA }, findSong);
    const res = await arc.put(inA);
    res.addedIds.forEach((id) => arcIds.add(id));
    arcInfo.n = await arc.count();
    return res.addedIds.length;
  },
  pulled: () => { if (!BUSY.includes(S.screen) && !S.sheet) show(S.screen); },
  onChange: () => { if (S.screen === 'settings' && !BUSY.includes(S.screen) && !(document.activeElement && document.activeElement.id === 'bkToken')) { const sc = appEl.querySelector('.scroll'); const y = sc ? sc.scrollTop : 0; const b = $('bkBlock'); if (b) { b.outerHTML = BK.blockHtml(S.bk, S); } if (sc) sc.scrollTop = y; } },
});

V.setMark((wide) => BK.markHtml(S.bk, wide));
V.setRail(() => S.midi);

window.__piano.bkReady = window.__piano.arcReady.then(() => S.bk.boot()).then(() => { if (S.screen === 'settings') repaint(); });

window.__piano.bk = S.bk;

midi.autoConnect();

initSW().then(() => checkUpdate(false));

// Esc closes a sheet that a tap outside closes (design: sheets are side plates).
addEventListener('keydown', (e) => { if (e.key !== 'Escape' || e.defaultPrevented) return; const bg = document.querySelector('#sheet .sheetbg[data-bg]'); if (bg) { e.preventDefault(); bg.click(); } });
// A sheet with no control that closes it gets an × in its corner: on a phone it fills the screen and has no outside.
const sheetRoot = document.getElementById('sheet');
new MutationObserver(() => {
  const s = sheetRoot.querySelector('.sheetbg[data-bg]>.sheet');
  if (s && !s.querySelector('[data-act="sheet"][data-v=""],[data-act$="-close"],[data-v="close"],[aria-label="Close"]')) s.insertAdjacentHTML('afterbegin', '<button class="sclose" data-act="sheet" data-v="" aria-label="Close">×</button>');
}).observe(sheetRoot, { childList: true, subtree: true });
