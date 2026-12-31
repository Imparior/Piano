// js/app/wire.js: Document and window listeners of the eye, Listen and the click dispatch. Nothing imports this file, so it loads after the input hub and registers its listeners after the hub's, as in the single-file app.. Split out of js/app.js (0.60.1), no behaviour change.
import { openTakes, takesAct } from './takes.js';
import { recAct, recStop } from './recording.js';
import { paintProg, progAct, progPick } from './flowprog.js';
import * as E from '../engine/index.js';
import { eye, eyeAlive, eyeOff, eyeOn, eyeUp } from './eye.js';
import { importSong, metro, metroOn, pickMidiFile, pmSet, startListen, stopListen, wakeAudio } from './listen.js';
import { go, paintPlay, paintSheet, plateSet, platesShut, show } from './screens.js';
import { $, LIB_KEY, S, allSongs, arc, arcIds, cfg, fpOn, getPath, held, replaceCfg, saveCfg, saveData, saveFp, savePe, saveProg, setPath, toast, write } from './store.js';
import { setCfg, tempoChanged } from './events.js';
import { feelBpm, feelClose, feelDone, feelPause, feelResume, feelStart } from './byfeel.js';
import { listenTask, nextTask, paintTrain, skip, startRound } from './trainer.js';
import { readAnswer, readSkip, readStart } from './readnotes.js';
import { prereqGo, sesBlockDone, sesGo, sesMore, sesStart, stepBack, stepOptions, tzNow } from './today.js';
import { ladAct, pieceGo, preview, sesEarlyNext, sesEnd, sesResume, sesResumeGo, sesSkip, skillGo } from './ladder.js';
import { ST } from './state.js';
import { gdAct, gdOn } from './guided.js';
import { lesAct } from './lessonui.js';
import { hAct, hintTask } from './harmony.js';
import { whyClick, whyClose, whyExample, whyLang, whyPlay, whyStep } from './explain.js';
import { addLog, copyText, midi, pm, pmGo, qDown } from './hub.js';
import { flowAct } from './flowmode.js';
import { SC, abandon, armed, finH, openSong, running, sbars, setBpm, setRange, setTempo, smode, songBpm, tempoPct, timed, unloop } from './songcore.js';
import { listenHelp, setStage, songAct, songMode, songTab } from './songact.js';
import { joinMove, joinPick } from './joinhands.js';
import { metroMark, rhythmStart } from './rhythmmode.js';
import { rtAct } from './rtrainer.js';
import { paintSong } from './songpaint.js';
import { lhmAct, lhmDrill } from './lhmemory.js';
import { PICK } from '../drillsview.js';
import { startRun } from './songrun.js';
import { backupFile, exportStats, merge, pickRestoreFile } from './datafile.js';
import { applyUpdate, checkUpdate, installApp } from './update.js';
import { srAct } from './staffcourse.js';
import { drillAct } from './drills.js';
import { playedClean } from './wrongkey.js';
import { mtAct, mtInput } from './metrosheet.js';
import { rteAct } from './rtstage.js';

// The press, anywhere on the eye button; one pointer holds it, a second finger does nothing
document.addEventListener('pointerdown', (e) => {
  const b = e.target.closest && e.target.closest('[data-eye]');
  if (!b || eye.on || (e.pointerType === 'mouse' && e.button !== 0)) return;
  try { b.setPointerCapture(e.pointerId); } catch (_) { /* a synthetic pointer has nothing to capture */ }
  eye.pid = e.pointerId;
  eyeOn('ptr');
  if (!eye.on) eye.pid = null;
});

document.addEventListener('pointerup', eyeUp);

document.addEventListener('pointercancel', eyeUp);

document.addEventListener('lostpointercapture', eyeUp);

document.addEventListener('contextmenu', (e) => { if (e.target.closest && e.target.closest('[data-eye]')) e.preventDefault(); });

// Desktop: hold the ` key (its own key, not in the piano map; Space and the letters stay as they were)
document.addEventListener('keydown', (e) => {
  if (e.code !== 'Backquote' || e.repeat || e.metaKey || e.ctrlKey || e.altKey || /^(TEXTAREA|INPUT|SELECT)$/.test(e.target.tagName)) return;
  if (eyeAlive()) { e.preventDefault(); eyeOn('key'); }
});

document.addEventListener('keyup', (e) => { if (e.code === 'Backquote' && eye.src === 'key') eyeOff(); });

window.addEventListener('blur', () => eyeOff());

document.addEventListener('visibilitychange', () => { if (document.hidden) eyeOff(); });

// Esc closes the plate of a drill
document.addEventListener('keydown', (e) => { const p = e.key === 'Escape' && $('dplate'); if (p) p.classList.remove('open'); });

document.addEventListener('pointerdown', wakeAudio, true);

document.addEventListener('keydown', wakeAudio, true);


document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-act],[data-go]');
  if (!t) return;
  if (t.dataset.bg !== undefined && e.target !== t) return; // clicks inside the sheet do not close it
  if (t.dataset.go) { if (t.dataset.go === 'practice' && t.classList.contains('nav')) S.det = false; go(t.dataset.go); return; } // the Drills tab opens the list
  const a = t.dataset.act, v = t.dataset.v;
  switch (a) {
    case 'cfg': if (t.dataset.p === 'lesLen') S.lenOnce = 0; setCfg(t.dataset.p, v); break;
    case 'tog': {
      setPath(cfg, t.dataset.p, !getPath(cfg, t.dataset.p));
      saveCfg();
      if (S.screen === 'train') { document.querySelectorAll('[data-p="autoNext"]').forEach((s) => s.setAttribute('aria-checked', cfg.autoNext)); paintTrain(); }
      else show(S.screen);
      break;
    }
    case 'drill': { const [tab, set] = PICK[v]; S.ptab = tab; for (const [path, val] of Object.entries(set)) setPath(cfg, path, val); saveCfg(); S.det = true; show('practice'); break; }
    case 'drill-back': S.det = false; show('practice'); break;
    case 'dplate': { const p = $('dplate'); if (p) p.classList.toggle('open'); break; }
    case 'lhm-piece': lhmDrill(); break;
    case 'feel-step': { const lad = E.feelLadder(ST.data.feel, cfg.feel.keys); if (+v >= lad.open) toast('Opens after a round with at most ' + E.FEEL.SLIP + ' miss at ' + E.FEEL.GOAL + ' bpm on step ' + lad.open); else { S.feelSel = +v; show('practice'); } break; }
    case 'feel-start': feelStart(+v); break;
    case 'feel-pause': feelPause(); break;
    case 'feel-bpm': feelBpm(+v); break;
    case 'feel-resume': feelResume(); break;
    case 'feel-end': if (S.feel.res.length) feelDone(false); else feelClose(); break;
    case 'feel-close': feelClose(); break;
    case 'feel-back': go('practice'); break;
    case 'start': startRound(t.dataset.kind); break;
    case 'read-ans': readAnswer(v); break;
    case 'read-skip': readSkip(); break;
    case 'read-again': readStart([...new Set(S.read.results.filter((r) => !r.first).map((r) => r.key))]); break;
    case 'start-again': startRound('again', [...new Set(S.round.results.filter((r) => !r.first).map((r) => r.key))]); break;
    case 'ses-start': sesStart(); break;
    case 'ses-resume': sesResumeGo(); break;
    case 'ses-next': if (S.sheet === 'lesplan') { S.sheet = null; paintSheet(); } sesBlockDone(true); break;
    case 'les': lesAct(v); break; // the lesson's header and plan (0.104.0)
    case 'ses-more': sesMore(); break;
    case 'lad': ladAct(v); break;
    case 'ses-finish': sesEnd(true); break;
    case 'ses-cont': sesGo(S.ses.block + 1); break;
    case 'ses-end': sesEnd(false); break;
    case 'ses-early': sesEarlyNext(); break;
    case 'ses-keep': sesResume(); break;
    case 'ses-pick': { // the button takes the picked option (it kept the first one before)
      S.pick = +v;
      document.querySelectorAll('#opts .opt').forEach((o, i) => o.setAttribute('aria-checked', String(i === S.pick)));
      const so = stepOptions(S.ses.blocks[S.ses.block])[S.pick], sg = $('stepGo');
      if (so && sg) sg.dataset.v = so.id;
      break;
    }
    case 'ses-step': stepBack(v); break;
    case 'ses-prereq': prereqGo(); break;
    case 'ses-skip': sesSkip(); break;
    case 'ses-again': S.lenOnce = 10; S.lenDay = E.dayOf(Date.now(), tzNow()); ST.planCache = null; go('home'); break; // one more short session: the length he picked on Today stays
    case 'piece-go': pieceGo(); break;
    case 'gd': gdAct(t.dataset.x, v); break; // Guided Learning (0.52.0)
    case 'piece-lesson': if (S.ses.on) sesEnd(false); S.lenOnce = 0; sesStart('piece'); break; // Today's "Lesson: <piece>" (0.26.0)
    case 'map': if (v) S.skTab = v; go('skills'); break;
    case 'map-all': S.mapAll = !S.mapAll; show('skills'); break;
    case 'sktab': S.skTab = v; show('skills'); break;
    case 'skill': S.skillSel = v; S.sheet = 'skill'; paintSheet(); break;
    case 'skill-go': skillGo(v); break;
    case 'hist-ses': { const rec = (ST.data.lessons || [])[+v]; if (rec) { S.sesDone = { rec, fresh: false }; go('sesdone'); } break; }
    case 'hist-old': S.oldSel = +v; S.sheet = 'oldrec'; paintSheet(); break;
    case 'preview': preview(t.dataset.id); break;
    case 'hint': hintTask(); break;
    case 'fsetup': // Options: the results' Progress button opens it at the progress
      plateSet('fsetup', !S.fsetup || v === 'progress'); if (S.fsetup) plateSet('frange', false);
      if (S.fsetup && S.sp) { paintSong(); paintProg(S.sp); }
      if (S.fsetup && v === 'progress') { const pp = $('satw'); if (pp && pp.scrollIntoView) pp.scrollIntoView({ block: 'start' }); }
      break;
    case 'frange': if (document.querySelector('.songsc.inles:not(.ctlon)')) break; // a lesson's bars are its own
      plateSet('frange', !S.frange); if (S.frange) { plateSet('fsetup', false); paintSong(); } break;
    case 'fclose': platesShut(); break;
    case 'song-tab': songTab(v); break;
    case 'song-trouble': { const [a, z] = v.split('-').map(Number); S.frange = false; setRange(a, z); break; }
    case 'song-exact': { const P = S.sp; if (t.dataset.x === 'song-from') { const a = P.from + +v; setRange(a, Math.max(P.to, a + 1)); } else setRange(P.from, P.to + +v); break; }
    case 'rshide': { const r = $('rsheet'), b = $('rsShow'); if (r) { const min = r.classList.toggle('min'); if (b) { b.classList.remove('new'); b.setAttribute('aria-expanded', String(!min)); } } break; } // the result sheet folds to a small Results button
    case 'why': if (S.screen === 'song' && S.sp && S.sp.gdId && gdOn()) gdAct('why'); else whyClick(); break; // a lesson step explains itself (Listen, Understand, Break)
    case 'why-close': whyClose(); break;
    case 'why-next': whyStep(1); break;
    case 'why-prev': whyStep(-1); break;
    case 'why-lang': whyLang(v); break;
    case 'why-play': whyPlay(v); break;
    case 'why-example': whyExample(); break;
    case 'listen': listenTask(); break;
    case 'skip': skip(); break;
    case 'next': nextTask(); break;
    case 'midi-connect': midi.connect(); break;
    case 'pm-tog': await pmSet(v ? v === 'piano' : !cfg.pianoMetro); show('settings'); break;
    case 'pm-test': if (pmGo(80, 4)) { toast('The piano clicks 8 beats at 80 bpm'); setTimeout(() => { if (!metroOn() && !(S.sp && S.sp.pm)) pm.stop(); }, 6000); } break;
    case 'midi-scan': midi.refresh(); toast('Scanned'); break;
    case 'midi-test': if (!midi.sendNote(60)) toast('No MIDI output selected'); break;
    case 'clear': held.clear(); qDown.clear(); addLog('Cleared held notes'); paintPlay(); break;
    case 'copylog': toast((await copyText(S.log.slice().reverse().join('\n'))) ? 'Log copied' : 'Copy failed'); break;
    case 'sheet': S.sheet = v || null; paintSheet(); break;
    case 'takes': openTakes(t.dataset.id); break;
    case 'take': takesAct(v); break;
    case 'rec': recAct(t.dataset.x, v); break; // the sound recorder
    case 'song-open': if (t.dataset.warm) { const w = allSongs().find((x) => x.id === t.dataset.id); openSong(w.id, 0, t.dataset.hands, { from: 0, to: E.bars(w).length, mode: 'notes', hide: !!w.hide && playedClean(w.id, 0, E.bars(w).length, t.dataset.hands), metro: true }); } else openSong(t.dataset.id, +t.dataset.ph || 0, t.dataset.hands); break;
    case 'song-ph': { S.frange = false; const p = S.sp.song.phrases[+v]; setRange(p.from, p.to); break; }
    case 'song-mode': songMode(v); break;
    case 'song-stage': setStage(v); break;
    case 'flow': flowAct(v); break; // Free Flow (F3): Play / Stop, Loop, Result
    case 'sg': songAct(t.dataset.x, v, t); break;
    case 'fp': progAct(v); break; // Progress: the pause hint and its bar line (stage F9)
    case 'rt': rtAct(t.dataset.x, v, t); break; // Rhythm Trainer chips, Listen / See / Tap (0.67.0)
    case 'rte': rteAct(t.dataset.x, v, (go) => { if (go) rhythmStart(); else if (running(S.sp) || armed(S.sp)) startRun(); }); paintSong(); paintSheet(); break; // Rhythm Trainer Along / Guided / Alone (W2-E)
    case 'song-start': joinMove(S.sp); if (running(S.sp) || armed(S.sp)) { S.sp.fb = ''; S.sp.fbc = ''; startRun(); } else rhythmStart(); paintSong(); break;
    case 'song-loop': setRange(+v, +v + 1, S.sp.loop || { from: S.sp.from, to: S.sp.to, win: S.sp.win || null, tempo: tempoPct(S.sp.song) }); rhythmStart(); paintSong(); break;
    case 'song-unloop': unloop(); break;
    case 'song-nowin': setRange(S.sp.from, S.sp.to, S.sp.loop); break;
    case 'song-bpm': if (S.sp) { setBpm(S.sp.song, Math.round(songBpm(S.sp.song) / 5) * 5 + +v); tempoChanged(); } break;
    case 'song-tempo-to': if (S.sp && +v > 0) { setBpm(S.sp.song, +v); S.sp.offer = null; tempoChanged(); } break; // a tempo offer after a run (tempo.js), taken by one tap
    case 'song-tempo-up': setTempo(S.sp.song, Math.min(100, Math.round(tempoPct(S.sp.song)) + 10)); saveCfg(); S.sp.rclean = 0; S.sp.fb = ''; S.sp.fbc = ''; show('song'); break;
    case 'song-all': S.frange = false; setRange(0, sbars().length); break;
    case 'song-hands': abandon('switched'); // the broken-off try is stored under the hands it was played with (before they change)
      // in Performance (0.25.4) the pick holds for Performance on this visit; leaving it brings back the hands that were open
      if (smode() === 'perf' && !S.sp.song.scale) { S.sp.perfH = v === finH(S.sp.song) ? null : v; S.sp.hands = v; setRange(S.sp.from, S.sp.to); break; }
      SC().hands = S.sp.hands = v; if (S.sp.song.scale) S.sp.song.fin = v; saveCfg(); setRange(S.sp.from, S.sp.to); break;
    case 'song-listen': if (ST.listen) stopListen(); else { if (running(S.sp) || armed(S.sp)) startRun(); listenHelp(); startListen(); } paintSong(); break;
    case 'jn-open': S.sp.jopen = !S.sp.jopen; paintSong(); break;
    case 'lhm-open': case 'lhm-back': case 'lhm-bar': case 'lhm-ex': case 'lhm-block': case 'lhm-hint': case 'lhm-listen': case 'lhm-next': case 'lhm-open-ex': lhmAct(a, v); break;
    case 'jn-pick': joinPick(v); break;
    case 'song-restart': joinMove(S.sp); S.sp.fb = ''; S.sp.fbc = ''; startRun(); paintSong(); break;
    case 'song-metro': SC().metro = !SC().metro; saveCfg(); metroMark(); if (!timed()) metro(SC().metro); else if (armed(S.sp)) { rhythmStart(); paintSong(); } break;
    case 'song-next': { abandon('switched'); const n = S.sp.next, p = S.sp.song.phrases[n.phrase]; SC().hands = S.sp.hands = n.hands; saveCfg(); setRange(p.from, p.to); break; }
    case 'song-import': pickMidiFile(); break;
    case 'imp-hand': S.imp.title = $('impTitle').value; S.imp.assign[t.dataset.t] = v; paintSheet(); break;
    case 'imp-max': S.imp.title = $('impTitle').value; S.imp.max = +v; paintSheet(); break;
    case 'imp-go': importSong(); break;
    case 'days-all': S.daysAll = !S.daysAll; show('progress'); break;
    case 'export-stats': if (v) { S.sheet = null; paintSheet(); exportStats(v); } else { S.sheet = 'xstats'; paintSheet(); } break;
    case 'backup-file': backupFile(); break;
    case 'bk-connect': { const el = $('bkToken'); const tok = el ? el.value : ''; if (el) el.value = ''; if (await S.bk.connect(tok)) { toast('Backup connected'); S.bkSnaps = null; } show(S.screen); break; }
    case 'bk-sync': { const p = S.bk.run('now'); show(S.screen); const r = await p; if (r) toast(r.pushed.commit ? 'Backed up' : 'Backup is up to date'); show(S.screen); break; }
    case 'bk-off': await S.bk.disconnect(); S.bkSnaps = null; toast('The key was taken off this device. Practice stays here.'); show(S.screen); break;
    case 'bk-snaps': S.bkSnaps = 'loading'; show(S.screen); try { S.bkSnaps = (await S.bk.snapshots()).list; } catch (e) { S.bkSnaps = null; toast((e && e.message) || 'GitHub could not be read'); } show(S.screen); break;
    case 'bk-restore': try { toast('Reading the full copy…'); await merge(await S.bk.snapshotText(v)); } catch (e) { toast((e && e.message) || 'That copy could not be read'); } break;
    case 'restore-file': pickRestoreFile(); break;
    case 'copyjson': { const el = $('sheetText'); toast((await copyText(el ? el.value : E.toBackup(ST.data, S.backupExtra()))) ? 'Copied ' + Object.keys(ST.data.items).length + ' items, songs and settings' : 'Copy failed'); break; } // 0.39.0: the text shown (it copied the task data only)
    case 'merge': merge(); break;
    case 'undo-merge': if (S.undo) { const u = S.undo; if (arc && u.arcAdded && u.arcAdded.length) { arc.del(u.arcAdded).catch(() => {}); u.arcAdded.forEach((id) => arcIds.delete(id)); } ST.data = u.data; ST.prog = u.prog; ST.lib = u.lib; if (u.fp) { ST.fp = u.fp; saveFp(); ST.fpRev++; allSongs().forEach(fpOn); if (S.sp) fpOn(S.sp.song); } if (u.pe) { ST.pe = u.pe; savePe(); } replaceCfg(u.cfg); S.undo = null; saveData(); saveProg(); write(LIB_KEY, ST.lib); saveCfg(); S.sheet = null; toast('Undone: merge'); show(S.screen); } break;
    case 'reload': applyUpdate(); break;
    case 'check-update': checkUpdate(true); break;
    case 'mictest': await recStop(); location.href = 'mic.html'; break;
    case 'install': installApp(); break;
    default: if (a && a.startsWith('mt-')) mtAct(a, v); else if (a && a.startsWith('h-')) hAct(a, v, t); else if (a && a.startsWith('sr-')) srAct(a, v); else drillAct(a, v);
  }
});

document.addEventListener('change', (e) => {
  const a = e.target.dataset && e.target.dataset.act;
  if (a === 'midi-in') midi.selectInput(e.target.value);
  if (a === 'midi-out') midi.selectOutput(e.target.value || null);
  if (a === 'song-from') setRange(+e.target.value, Math.max(S.sp.to, +e.target.value + 1));
  if (a === 'song-to') setRange(S.sp.from, +e.target.value);
  if (a === 'fp-line') progPick(e.target.value);
  mtInput(e);
});

document.addEventListener('input', (e) => {
  if (mtInput(e)) return;
});
