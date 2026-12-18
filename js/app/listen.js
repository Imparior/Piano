// js/app/listen.js: Listen audio, the metronome and importing songs.. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import * as V from '../views.js';
import { ST } from './state.js';
import { $, LIB_KEY, S, cfg, read, saveCfg, toast, write } from './store.js';
import { SC, armed, openSong, perBarOf, songBpm, tempoPct, timed, unitOf, winA } from './songcore.js';
import { midi, pm, pmFree, pmGo, pmLink } from './hub.js';
import { paintSong } from './songpaint.js';
import { rhythmStart } from './rhythmmode.js';
import { paintSheet } from './screens.js';

ST.listen = null;

export function audio() {
  if (ST.actx && ST.actx.state === 'closed') ST.actx = null;
  ST.actx = ST.actx || new (window.AudioContext || window.webkitAudioContext)();
  if (ST.actx.state !== 'running') wakeAudio();
  return ST.actx;
}

// 0.35.1: Android (and iOS) can stop the app's sound (the page in the background, another app took the audio, a call)
// and leave it 'suspended' or 'interrupted'; only resume() inside a tap is sure to start it again. Every tap wakes it.
export function wakeAudio() {
  if (!ST.actx || ST.actx.state === 'running' || ST.actx.state === 'closed') return;
  try { const r = ST.actx.resume(); if (r && r.catch) r.catch(() => {}); } catch (_) { /* silent until the next tap */ }
}

export function tone(m, at, dur, vol = 0.18) {
  const a = audio(), o = a.createOscillator(), g = a.createGain();
  o.type = 'triangle';
  o.frequency.value = 440 * Math.pow(2, (m - 69) / 12);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(0.15, dur));
  o.connect(g).connect(a.destination);
  o.start(at);
  o.stop(at + Math.max(0.15, dur) + 0.05);
}

export function startListen(onEnd) {
  stopListen();
  const P = S.sp, s = P.song;
  const notes = E.winNotes(E.sliceNotes(s, P.from, P.to, P.join ? 'B' : P.hands), P.win); // Join hands: Listen plays both hands
  if (!notes.length) return;
  const spb = 60 / ((s.bpm * tempoPct(s)) / 100); // seconds per beat
  const t0 = winA(P);
  const end = Math.max(...notes.map((n) => n.t + n.d));
  const viaMidi = !!(S.midi.outputId && S.midi.outputs.find((x) => x.id === S.midi.outputId && x.connected));
  const tms = [];
  let a0 = 0;
  try { a0 = audio().currentTime + 0.08; } catch (_) { if (!viaMidi) { toast('No sound output available'); return; } }
  for (const n of notes) {
    const at = (n.t - t0) * spb, dur = n.d * spb * 0.95;
    if (viaMidi) tms.push(setTimeout(() => midi.sendNote(n.m, dur * 1000, 70), at * 1000 + 80));
    else tone(n.m, a0 + at, dur);
  }
  const start = performance.now() + 80;
  ST.listen = { tms, raf: 0 };
  const frame = () => {
    const b = t0 + ((performance.now() - start) / 1000) / spb;
    if (b >= end) { stopListen(); paintSong(); if (onEnd) onEnd(); return; }
    P.playT = Math.max(t0, b);
    paintSong();
    ST.listen.raf = requestAnimationFrame(frame);
  };
  ST.listen.raf = requestAnimationFrame(frame);
  const btn = $('lsBtn');
  if (btn) btn.textContent = 'Stop';
}

export function stopListen() {
  if (!ST.listen) return;
  if (ST.listen.pm) pmFree(ST.listen);
  ST.listen.tms.forEach(clearTimeout);
  cancelAnimationFrame(ST.listen.raf);
  ST.listen = null;
  if (ST.actx && ST.actx.state === 'running') { ST.actx.close(); ST.actx = null; } // cuts notes still scheduled
  if (S.sp) S.sp.playT = null;
  if (S.sp && S.sp.leadRun) { S.sp.win = S.sp.leadRun; S.sp.leadRun = null; ST.dirty = true; } // the lead-in is over: the window is the run's again
  const btn = $('lsBtn');
  if (btn) btn.textContent = 'Listen';
}


// Metronome on piano on or off: the switch in Settings › Piano and the Click source control of a song.
export async function pmSet(on) {
  cfg.pianoMetro = !!on;
  saveCfg();
  if (cfg.pianoMetro) {
    await midi.connect(true); // asks the browser for SysEx; a refusal keeps plain MIDI
    const m = midi.state();
    if (m.access && !m.sysex) { cfg.pianoMetro = false; saveCfg(); toast('Piano control not allowed: plain MIDI still works'); }
  } else pm.stop();
  S.midi = midi.state();
  pmLink(S.midi);
}

// Where the metronome of a song clicks, for the control next to the Metronome switch (0.23.0). Shown when a piano is
// connected: he switched the metronome on in a song, the phone clicked, and the piano's own metronome was only in Settings.
export function metroSrcInfo() {
  const m = S.midi, p = pm.state(), ok = V.midiOk(m);
  let note = '';
  if (cfg.pianoMetro && !p.ready) note = !m.access || !ok ? 'Connect the piano first.' : !m.sysex ? 'Waiting for piano control permission.' : !m.outputId ? 'Choose the piano as output in Settings › Piano.' : p.phase === 'ask' ? 'Asking the piano…' : p.phase === 'none' ? 'The piano did not answer: it is sent the metronome anyway, the phone does not click.' : 'Waiting for the piano.';
  return { show: ok || !!cfg.pianoMetro, piano: !!cfg.pianoMetro, note };
}

export async function metroSource(piano) {
  const P = S.sp;
  if (piano && cfg.pianoMetro) { if (!pm.state().ready) { ST.pmKey = ''; pmLink(midi.state()); } } // no answer last time: ask again
  else if (piano !== !!cfg.pianoMetro) {
    // off: the piano's metronome is stopped first, and its message leaves before the link is closed
    if (!piano) { metro(false); if (P && P.pm) { P.pm = false; pm.stop(); } await new Promise((r) => setTimeout(r, 120)); }
    await pmSet(piano);
  }
  if (S.screen !== 'song' || !P || S.sp !== P) return;
  if (!timed()) metro(!!SC().metro);
  else if (armed(P)) rhythmStart(); // the click before the first note moves to the other source
  ST.dirty = true; paintSong();
}


/* metronome: Web Audio clicks scheduled ahead, accent on the first beat of a bar; with Metronome on piano the piano clicks */
export let metroTm = 0, metroPiano = false;

export const metroOn = () => !!metroTm || metroPiano;

export function metro(on) {
  clearInterval(metroTm);
  metroTm = 0;
  if (!on || !S.sp) { if (metroPiano) pm.stop(); metroPiano = false; return; }
  const u = unitOf(); // a dotted quarter in 12/8: the piano clicks those (its tempo in clicks a minute)
  if (pmGo(songBpm(S.sp.song) / u, perBarOf())) { metroPiano = true; return; }
  if (metroPiano) { metroPiano = false; pm.stop(); }
  let a;
  try { a = audio(); } catch (_) { toast('No sound output available'); return; }
  const s = S.sp.song;
  const perBar = perBarOf();
  let beat = 0, next = a.currentTime + 0.1;
  metroTm = setInterval(() => {
    if (!ST.actx) { metroTm && metro(true); return; }
    // Away (screen locked, another app) timers come in bursts, so nothing is scheduled there; the piano's metronome is
    // stopped there as well. Back, the sound may have been put to sleep: it is woken, and the click starts on a first beat.
    if (document.hidden) return;
    if (ST.actx.state !== 'running') { try { const r = ST.actx.resume(); if (r && r.catch) r.catch(() => {}); } catch (_) { /* silent until the next tap */ } return; }
    if (next < ST.actx.currentTime - 0.05) { next = ST.actx.currentTime + 0.08; beat = 0; }
    const spb = (60 / ((s.bpm * tempoPct(s)) / 100)) * u;
    while (next < ST.actx.currentTime + 0.15) {
      const o = ST.actx.createOscillator(), g = ST.actx.createGain();
      o.frequency.value = beat % perBar === 0 ? 1600 : 1000;
      g.gain.setValueAtTime(0.0001, next);
      g.gain.exponentialRampToValueAtTime(beat % perBar === 0 ? 0.35 : 0.2, next + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, next + 0.05);
      o.connect(g).connect(ST.actx.destination);
      o.start(next);
      o.stop(next + 0.06);
      next += spb;
      beat++;
    }
  }, 25);
}


/* MIDI file import */
export function pickMidiFile() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.mid,.midi,.kar,audio/midi,audio/x-midi';
  inp.onchange = async () => {
    const f = inp.files && inp.files[0];
    if (!f) return;
    try {
      const mid = E.parseMidi(new Uint8Array(await f.arrayBuffer()));
      if (!mid.tracks.some((t) => t.notes.length)) throw new Error('no notes in it');
      S.imp = { mid, assign: E.suggestHands(mid), title: f.name.replace(/\.(mid|midi|kar)$/i, ''), max: 4 };
      S.sheet = 'songimp';
      paintSheet();
    } catch (e) { toast('Could not read this file: ' + (e.message || 'unknown error')); }
  };
  inp.click();
}

export function importSong() {
  const I = S.imp;
  const title = ($('impTitle').value || '').trim() || I.title;
  const song = E.fromMidi(I.mid, I.assign, { title });
  if (!song.notes.length) { toast('No notes in the chosen tracks. Pick Right or Left for one.'); return; }
  if (I.max !== 4) song.phrases = E.suggestPhrases(song, I.max).filter((p) => E.sliceNotes(song, p.from, p.to).length);
  ST.lib = ST.lib.filter((x) => x.id !== song.id).concat(song);
  write(LIB_KEY, ST.lib);
  if (!read(LIB_KEY, []).some((x) => x.id === song.id)) toast('Storage is full: the song works now but is not saved');
  S.sheet = null; S.imp = null;
  paintSheet();
  openSong(song.id, 0);
}
