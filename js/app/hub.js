// js/app/hub.js: MIDI, piano metronome link, log, practice sessions, the input hub (keys, visibility, storage events), audio tones and small helpers.. Split out of js/app.js (0.60.1), no behaviour change.
import { createPianoMetro } from '../pianometro.js';
import { createMidi } from '../midi.js';
import { createBreakWatch } from '../engine/breakwatch.js';
import * as V from '../views.js';
import * as E from '../engine/index.js';
import { QWERTY } from '../keyboard.js';
import { ST } from './state.js';
import { $, S, cfg, held, saveCfg, saveData, t0, toast } from './store.js';
import { paintPlay, show } from './screens.js';
import { SC, abandon, armed, running, timed } from './songcore.js';
import { metro, metroOn, metroPiano, metroTm } from './listen.js';
import { paintSong } from './songpaint.js';
import { songPedal } from './accomp.js';
import { pianoGone } from './rhythmmode.js';
import { flowBreak } from './flowmode.js';
import { compareStop, echoNote, echoPedal } from './replay.js';
import { whyKey } from './explain.js';
import { trainKey } from './trainer.js';
import { songKey, startRun } from './songrun.js';
import { feelKey, feelPause } from './byfeel.js';
import { beatKey } from './harmony.js';
import { rhyKey, rhyPause } from './drills.js';
import { rcAbort, rcKey } from './rhythmcourse.js';
import { cal, calKey } from './songact.js';
import { shKey, shPause } from './shifts.js';
import { mvKey, mvPause } from './moves.js';
import { kcKey } from './keycourse.js';
import { lhmKey } from './lhmemory.js';
import { cfKey, cfPause } from './chfeel.js';
import { ckKey } from './minutecheck.js';
import { rp2Key } from './readpiano.js';
import { srIntroKey, srKey } from './staffcourse.js';
import { readAnswer } from './readnotes.js';
import { BUSY } from './today.js';

/* ---------- MIDI ---------- */
// Metronome on piano (0.13.0, trial): a Roland piano's own metronome clicks instead of the app (Settings > Piano).
export const pm = createPianoMetro({
  send: (b) => midi.sendSysex(b),
  log: (text) => addLog(text),
  onChange: () => {
    if (S.screen === 'settings') show('settings');
    else if (S.screen === 'song' && S.sp) { // the Click source control next to the Metronome switch (0.23.0)
      if (!timed() && SC().metro && ((metroTm && pianoClick()) || (metroPiano && !pianoClick()))) metro(true);
      ST.dirty = true; paintSong();
    }
  },
});

ST.pmKey = '';

// (Re)asks the piano who it is when SysEx is on and the input or output changed; switches the link off with the option.
export function pmLink(m) {
  const key = cfg.pianoMetro && m.sysex && m.inputId && m.outputId ? m.inputId + '|' + m.outputId : '';
  if (key === ST.pmKey) return;
  ST.pmKey = key;
  if (key) pm.hello(); else pm.reset();
}

// 0.49.3 (Viktor 2026-12-14, "И в ритме метроном все ещё в телефоне"): Piano click means the piano clicks and the phone never
// does, in every timed screen (song, rhythm course, Rhythm patterns, Changes on the beat). Until 0.49.1 a piano that had not
// answered who it is (lost answer over Bluetooth, asked before the link was up) silently gave the click back to the phone,
// the rhythm course fell back to the phone after 2.5 s, and Rhythm patterns and Changes never used the piano at all.
// Piano click is on when it is chosen and a piano is connected with piano control (SysEx) and an output; the app clicks
// only without a piano.
export const pianoClick = () => !!(cfg.pianoMetro && S.midi && S.midi.sysex && S.midi.outputId && V.midiOk(S.midi));

export let pmBy = null; // the screen object whose beat the piano gives now (a rhythm run, a demo bar, a round of changes)

// Starts the piano's metronome for `by`: asks the piano again when it gave no answer, and sends the messages anyway.
export function pmGo(bpm, perBar, by = null) {
  if (!pianoClick()) return false;
  const st = pm.state();
  if (st.phase === 'none' && !st.mine) { ST.pmKey = ''; pmLink(midi.state()); }
  const ok = pm.start(bpm, perBar, true);
  pmBy = ok ? by : pmBy;
  return ok;
}

// Stops it if `by` (or anyone, without `by`) started it.
export function pmFree(by) { if (!pmBy || (by && pmBy !== by)) return; pmBy = null; pm.stop(); }

// The piano's estimated beat, or null; t on performance.now(), bm ms per beat.
export const pmGrid = (bm) => { const g = pm.grid(); return g && Math.abs(g.bm - bm) < 0.5 ? g : null; };

export const PM_UNSURE = 'The piano did not confirm its metronome. No click? Check Settings › Piano';

export const PM_NONE = 'The piano did not start its metronome: count yourself, or check Settings › Piano';

S.pm = () => pm.state();

export const midi = createMidi({
  onNote: (n) => { if (n.on && echoNote(n.midi, n.t)) return; /* the piano sent back what the app played (F5) */ if (ST.recR) ST.recR.key(n.t, n.midi, n.on ? n.vel : 0, n.on ? n.lag : undefined); note(n.midi, n.on, 'midi', n.vel, n.t); if (n.on) E.sessionLag(ST.data.sessions[ST.data.sessions.length - 1], n.lag); },
  onLog: (text) => { addLog(text); if (S.screen === 'play') paintPlay(); },
  onSysex: (d, t) => pm.handle(d, t),
  onPedal: (down, t) => { if (echoPedal(down, t)) return; if (ST.recR) ST.recR.key(t, -64, down ? 1 : 0); songPedal(down, t); }, // CC64 (0.20.0): the Pedal observation in Rhythm and Performance
  onChange: (m) => {
    // the piano went away or another input took over: its keys that were down are let go (their note-off never
    // comes, and a key left "down" swallows its next press and blocks the right answer as a wrong key)
    const was = S.midi && S.midi.inputId, gone = was && (m.inputId !== was || !(m.inputs || []).some((x) => x.id === was && x.connected !== false));
    S.midi = m;
    if (gone) { [...held].filter(([, h]) => h.src === 'midi').forEach(([k]) => note(k, false, 'midi')); flowBreak('The piano disconnected, so the pass ended there. Connect it and play again.'); compareStop(); pianoGone(); }
    pmLink(m);
    if (['home', 'connect', 'settings'].includes(S.screen)) show(S.screen); else updateChips();
  },
  store: { get: (k) => cfg[k], set: (k, v) => { cfg[k] = v; saveCfg(); } },
});

S.midi = midi.state();


/* ---------- log ---------- */
const stamp = (t) => ((t - t0) / 1000).toFixed(3);

export function addLog(text, t = performance.now()) {
  S.log.unshift(stamp(t) + '  ' + text);
  if (S.log.length > 200) S.log.pop();
}


/* ---------- practice sessions (active time, device, MIDI delay) ---------- */
let sessTm = 0;

const osName = () => { const u = navigator.userAgent; return /Android/.test(u) ? 'android' : /iPad|iPhone|iPod/.test(u) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'ios' : /Windows/.test(u) ? 'windows' : /Mac/.test(u) ? 'mac' : 'other'; };

export function touch(kind) {
  E.touchSession(ST.data, Date.now(), kind, { dev: { w: window.innerWidth, h: window.innerHeight, land: window.innerWidth > window.innerHeight, os: osName(), app: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true }, in: S.midi && V.midiOk(S.midi) ? V.midiName(S.midi) : '' });
  if (kind !== 'key' && kind !== 'pkey' && kind !== 'tap') return;
  ST.sessDirty = true;
  clearTimeout(sessTm);
  sessTm = setTimeout(saveData, 20000); // free play and songs do not save data.* by themselves
}


// Any tap or click counts as presence in every mode (reading a hint, picking a lesson block, free play); a pause over 1 min between inputs is not counted (session.js ACTIVE_GAP).
document.addEventListener('pointerdown', () => touch('tap'), true);


/* ---------- input hub ---------- */
export function note(m, on, src = 'screen', vel = 64, t = performance.now()) {
  if (on) {
    // a second note-on from the piano for a key that is still down means its note-off was lost: let it go first
    if (held.has(m)) { if (src !== 'midi' || held.get(m).src !== 'midi') return; note(m, false, 'midi', 0, t); }
    held.set(m, { t, vel, src });
    touch(src === 'midi' ? 'pkey' : 'key'); // only keys of the real piano count as piano time (0.25.0)
    addLog(`ON   ${E.noteName(m)} ${m} v${vel}${src === 'midi' ? '' : ' (' + src + ')'}`, t);
  } else {
    const h = held.get(m);
    if (!h) return;
    held.delete(m);
    addLog(`OFF  ${E.noteName(m)} ${m} held ${Math.round(t - h.t)} ms`, t);
  }
  if (S.sheet === 'why' && S.why) whyKey(m, on, src); // the explanation is open: the task waits, the keys answer its "Your turn"
  else if (S.screen === 'train') trainKey(m, on, t, vel);
  else if (S.screen === 'play') paintPlay();
  else if (S.screen === 'song') songKey(m, on, t, vel);
  else if (S.screen === 'feel') feelKey(m, on, t);
  else if (S.screen === 'beat') beatKey(m, on, t);
  else if (S.screen === 'rhy') rhyKey(m, on, t);
  else if (S.screen === 'rcx') rcKey(m, on, t);
  else if (cal && cal.st === 'tap' && S.screen !== 'song') { if (on) calKey(t); } // the delay calibration opened outside Songs (rhythm course)
  else if (S.screen === 'shift') shKey(m, on, t);
  else if (S.screen === 'moves') mvKey(m, on, t);
  else if (S.screen === 'keys') kcKey(m, on, t, src);
  else if (S.screen === 'lhm') lhmKey(m, on, t, src);
  else if (S.screen === 'chfeel') cfKey(m, on, t);
  else if (S.screen === 'readp') { rp2Key(m, on, t); if (on && m >= 0 && src !== 'midi') tones([m]); } // the piano sounds by itself: sent back to it, every note struck twice and was cut after 0.6 s
  else if (S.screen === 'check') ckKey(m, on, t);
  else if (S.screen === 'sread' || S.screen === 'srintro') { if (S.screen === 'sread') srKey(m, on, t); else srIntroKey(m, on); if (on && m >= 0 && src !== 'midi') tones([m]); }
}


document.addEventListener('keydown', (e) => { // Read notes: the keys C D E F G A B answer too (desktop)
  if (S.sheet === 'why' || S.screen !== 'read' || e.repeat || e.metaKey || e.ctrlKey || e.altKey || /^(TEXTAREA|INPUT|SELECT)$/.test(e.target.tagName) || !/^[a-gA-G]$/.test(e.key)) return;
  readAnswer(e.key.toUpperCase());
});

document.addEventListener('keydown', (e) => { // Rhythm patterns: Space stands in for a piano key
  if (S.sheet === 'why' || (S.screen !== 'rhy' && S.screen !== 'rcx') || e.code !== 'Space' || /^(TEXTAREA|INPUT|SELECT|BUTTON)$/.test(e.target.tagName)) return;
  e.preventDefault();
  if (!e.repeat) (S.screen === 'rcx' ? rcKey : rhyKey)(-1, true, performance.now());
});

document.addEventListener('keyup', (e) => { if (S.screen === 'rhy' && e.code === 'Space') rhyKey(-1, false, performance.now()); if (S.screen === 'rcx' && e.code === 'Space') rcKey(-1, false, performance.now()); });

export const qDown = new Set();

document.addEventListener('keydown', (e) => {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || /^(TEXTAREA|INPUT|SELECT)$/.test(e.target.tagName)) return;
  const m = QWERTY[e.code];
  if (m === undefined || qDown.has(m)) return;
  e.preventDefault();
  qDown.add(m);
  note(m, true, 'keyboard');
});

document.addEventListener('keyup', (e) => {
  const m = QWERTY[e.code];
  if (m !== undefined && qDown.has(m)) { qDown.delete(m); note(m, false, 'keyboard'); }
});

export const releaseVirtual = () => { qDown.forEach((m) => note(m, false, 'keyboard')); qDown.clear(); if (ST.kbInput) ST.kbInput.releaseAll(); };

window.addEventListener('blur', releaseVirtual);

// The app goes to the background (phone locked, another app) and comes back. Everything that runs on a clock stops
// while it is away: timers and frames are throttled or halted there, and what they would do on return (a burst of
// clicks, chords marked as missed, a minute that ran out) is not his playing. One handler for all drills.
const away = { metro: false, t: 0 };

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    releaseVirtual();
    away.t = performance.now();
    if (S.screen === 'feel') feelPause();
    if (S.screen === 'shift') shPause();
    if (S.screen === 'moves') mvPause();
    if (S.screen === 'chfeel') cfPause();
    if (S.screen === 'rhy') rhyPause();
  if (S.screen === 'rcx') rcAbort();
    if (S.screen === 'rcx') rcAbort();
    // Changes on the beat: no pause here, beatLoop starts the round over after a frame gap (BEAT_GAP)
    flowBreak('You left the app, so the pass ended there.');
    compareStop();
    if (S.screen === 'song' && S.sp && (running(S.sp) || armed(S.sp))) { startRun(); paintSong(); }
    away.metro = S.screen === 'song' && metroOn();
    if (away.metro) metro(false); // the app's own click too, not only the piano's
    pm.stop();
    E.sessionAway(ST.data); // the time away is not practice, even a short look at another app (kept in memory; saved with the next save)
    flushSession();
    return;
  }
  const gone = away.t ? performance.now() - away.t : 0;
  away.t = 0;
  if (ST.stale) { staleReload(); return; }
  if (away.metro && S.screen === 'song' && S.sp) metro(true);
  away.metro = false;
  // (the one-minute check keeps its own clock: ckSync)
});

// Two windows of the app on one device (the installed app and a browser tab) each hold their own copy of the progress
// and save all of it: the stale one would wipe what the other recorded. A window that learns the other one saved
// loads again as soon as nothing runs in it; while a drill runs here it goes on and reloads when the drill is left.
export const busyNow = () => BUSY.includes(S.screen) || S.ses.on || !!(ST.recR && ST.recR.state() !== 'idle'); // a sound recording runs through every screen

function staleReload() { if (!ST.stale || busyNow()) return false; flushSession = () => {}; location.reload(); return true; }

window.addEventListener('storage', (e) => {
  if (e.storageArea !== localStorage || (e.key !== E.STORAGE_KEY && e.key !== E.SONG_KEY) || e.newValue === e.oldValue) return;
  ST.stale = true;
  if (document.hidden) staleReload(); // in the background: at once; in view: with his next tap, or when it comes back
});

document.addEventListener('pointerdown', (e) => { if (ST.stale && !busyNow()) { e.preventDefault(); e.stopPropagation(); staleReload(); } }, true);

window.addEventListener('pagehide', () => { if (S.screen === 'song') abandon('left'); pm.stop(); flushSession(); });

export let flushSession = () => { if (ST.sessDirty) saveData(); };


/* ---------- audio (Listen) ---------- */
ST.actx = null;

export function tones(midis, gap = 0) {
  if (gap) { midis.forEach((m, i) => setTimeout(() => tones([m]), i * gap)); return; } // one after the other
  const mapped = midis.every((m) => midi.sendNote(m, 600));
  if (mapped && midis.length) return;
  try {
    ST.actx = ST.actx || new (window.AudioContext || window.webkitAudioContext)();
    const now = ST.actx.currentTime;
    midis.forEach((m) => {
      const o = ST.actx.createOscillator(), g = ST.actx.createGain();
      o.type = 'triangle';
      o.frequency.value = 440 * Math.pow(2, (m - 69) / 12);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.25 / midis.length + 0.05, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
      o.connect(g).connect(ST.actx.destination);
      o.start(now);
      o.stop(now + 1);
    });
  } catch (_) { toast('No sound output available'); }
}


/* ---------- helpers ---------- */
// Soft break offer (W3 K): a small card that never blocks; Settings › Training switches it off.
const bw = createBreakWatch();

export function breakFeed(r) {
  if (!cfg.breakOffer) return;
  if (bw.feed(r, Date.now())) {
    let el = $('breakOffer');
    if (!el) { el = document.createElement('div'); el.id = 'breakOffer'; document.body.appendChild(el); }
    el.innerHTML = '<span>Your playing got a bit worse. A short break may help.</span><button type="button" data-bo="1">OK</button>';
    el.hidden = false;
    el.querySelector('button').onclick = () => { el.hidden = true; };
    setTimeout(() => { el.hidden = true; }, 20000);
  }
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (_) { /* fall through */ }
  const ta = $('sheetText');
  if (ta) { ta.removeAttribute('readonly'); ta.select(); const ok = document.execCommand && document.execCommand('copy'); ta.setAttribute('readonly', ''); return !!ok; }
  return false;
}

function updateChips() {
  document.querySelectorAll('[data-chip]').forEach((c) => {
    const ok = V.midiOk(S.midi);
    c.firstElementChild.className = 'dot' + (ok ? '' : ' off');
    c.lastElementChild.textContent = ok ? V.midiName(S.midi) : 'No piano';
  });
  { const n = $('noPiano'); if (n) n.hidden = V.midiOk(S.midi); } // the song screen says it only when the piano is lost
  document.querySelectorAll('[data-rail]').forEach((c) => {
    const ok = V.midiOk(S.midi), full = ok ? V.midiName(S.midi) : 'No piano';
    c.firstElementChild.className = 'dot' + (ok ? '' : ' off');
    c.lastElementChild.textContent = V.railName(S.midi);
    c.title = full; c.setAttribute('aria-label', 'Piano: ' + full);
  });
  if (S.screen === 'play') paintPlay(); // the line on the page, and the sheet when it is open
}
