// js/app/listen.js: Listen audio, the metronome and importing songs.. Split out of js/app.js (0.60.1), no behaviour change.
import * as E from '../engine/index.js';
import * as V from '../views.js';
import { ST } from './state.js';
import { $, LIB_KEY, S, cfg, read, saveCfg, toast, write } from './store.js';
import { SC, armed, beatMsOf, flowOn, latMs, openSong, perBarOf, sbars, smode, songBpm, timed, unitOf, winA } from './songcore.js';
import * as TR from './transport.js';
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

// Listen (0.64.0: on the one clock): the app plays the bars with the right lengths; with the Metronome switch on it
// clicks with them (the beats and the auto subdivision) after a one-bar count-in, so he hears how the melody sits on the
// clicks. Notes go to the piano through MIDI with time stamps when a piano output is chosen, else to the phone.
export function startListen(onEnd) {
  stopListen();
  const P = S.sp, s = P.song;
  const notes = E.winNotes(E.sliceNotes(s, P.from, P.to, P.join ? 'B' : P.hands), P.win); // Join hands: Listen plays both hands
  if (!notes.length) return;
  const viaMidi = !!(S.midi.outputId && S.midi.outputs.find((x) => x.id === S.midi.outputId && x.connected));
  try { audio(); } catch (_) { if (!viaMidi) { toast('No sound output available'); return; } }
  if (!ST.actx) return;
  const bs = sbars(), mpb = beatMsOf(s), t0 = winA(P);
  const end = Math.max(...notes.map((n) => n.t + n.d));
  const clk = !!SC().metro; // the Metronome switch of this mode
  const mid = t0 > bs[P.from].t + 1e-6; // a beat window that starts inside a bar: no count-in, from its first beat
  const J = TR.play({ bs, from: P.from, to: P.to, end, mpb, notes, out: viaMidi ? 'midi' : 'phone', start: t0, cin: clk && !mid ? 'auto' : 0, sub: clk ? TR.subOf(notes, bs[P.from], mpb) : 1, click: () => !!SC().metro, lead: 80 });
  if (metroTm) metroTm = null; // the Listen job took the clock; the metronome comes back after it
  ST.listen = { tms: [], raf: 0, job: J, end };
  const frame = () => {
    if (!ST.listen || ST.listen.job !== J) return;
    const b = TR.songBeatAt(J, performance.now() - latMs().ms);
    if (!TR.running(J) || (b != null && b >= end)) { stopListen(); paintSong(); if (onEnd) onEnd(); return; }
    P.playT = b == null ? null : Math.max(t0, b);
    P.cinBeat = b == null ? TR.beatAt(J, performance.now() - latMs().ms) : null; // the count-in, for the beat dots
    paintSong();
    ST.listen.raf = requestAnimationFrame(frame);
  };
  ST.listen.raf = requestAnimationFrame(frame);
  const btn = $('lsBtn');
  if (btn) btn.textContent = 'Stop';
}

// The clock went to another job (a take played back): the free metronome's handle is dead.
export const metroDrop = () => { metroTm = null; };

export function stopListen() {
  if (!ST.listen) return;
  const L = ST.listen;
  if (L.pm) pmFree(L);
  L.tms.forEach(clearTimeout);
  cancelAnimationFrame(L.raf);
  ST.listen = null;
  if (L.job) TR.stop(L.job); // its sounds are cut; the AudioContext stays
  else if (ST.actx && ST.actx.state === 'running') { ST.actx.close(); ST.actx = null; } // other screens' tones: cuts notes still scheduled
  if (L.replay) ST.dirty = true; // Flow's Compare bar shows Play again
  if (S.sp) { S.sp.playT = null; S.sp.cinBeat = null; }
  if (S.sp && S.sp.leadRun) { S.sp.win = S.sp.leadRun; S.sp.leadRun = null; ST.dirty = true; } // the lead-in is over: the window is the run's again
  const btn = $('lsBtn');
  if (btn) btn.textContent = 'Listen';
  if (L.job && S.screen === 'song' && S.sp && !timed() && SC().metro && !metroTm && !flowOn()) metro(true); // Learn: the metronome goes on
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
  // Rhythm (the trainer, 0.64.0) has its own source, the phone by default: exact clicks, a count-in, the "and" clicks
  if (S.screen === 'song' && smode() === 'rhythm' && !(cfg.metro && cfg.metro.src === 'piano')) return { show: ok || !!cfg.pianoMetro, piano: false, note: '' };
  return { show: ok || !!cfg.pianoMetro, piano: !!cfg.pianoMetro, note };
}

export async function metroSource(piano) {
  const P = S.sp;
  if (S.screen === 'song' && smode() === 'rhythm') {
    cfg.metro = { ...(cfg.metro || {}), src: piano ? 'piano' : 'phone' };
    saveCfg();
    if (!piano) { if (P && P.pm) { P.pm = false; pm.stop(); } if (P && armed(P)) rhythmStart(); ST.dirty = true; paintSong(); return; }
  }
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


/* metronome (Learn, Recall): the one clock (transport.js), accent on the first beat of each bar of the range, the bars'
   own metres; with Metronome on piano the piano clicks. A new tempo starts at the next bar line (0.64.0). */
export let metroTm = null, metroPiano = false;

// Listen with the switch on clicks itself (its job), so the metronome counts as on and waits for Listen to end
export const metroOn = () => !!metroTm || metroPiano || !!(ST.listen && ST.listen.job && SC().metro);

export function metro(on) {
  const P = S.sp;
  if (!on || !P) { if (metroTm) TR.stop(metroTm); metroTm = null; if (metroPiano) pm.stop(); metroPiano = false; return; }
  if (ST.listen && ST.listen.job && TR.running(ST.listen.job)) { if (ST.listen.job.o.notes) TR.setTempo(beatMsOf(P.song), ST.listen.job); return; } // Listen has the clock
  const u = unitOf(); // a dotted quarter in 12/8: the piano clicks those (its tempo in clicks a minute)
  if (pmGo(songBpm(P.song) / u, perBarOf())) { if (metroTm) TR.stop(metroTm); metroTm = null; metroPiano = true; return; }
  if (metroPiano) { metroPiano = false; pm.stop(); }
  const mpb = beatMsOf(P.song), key = P.song.id + '|' + P.from + '|' + P.to;
  // already clicking this range: only the tempo changes, at the next bar line
  if (metroTm && TR.running(metroTm) && metroTm.key === key) { if (Math.abs(metroTm.map.mpb(Infinity) - mpb) > 1e-6) TR.setTempo(mpb, metroTm); return; }
  try { audio(); } catch (_) { toast('No sound output available'); return; }
  metroTm = TR.play({ bs: sbars(), from: P.from, to: P.to, loop: true, mpb, lead: 100, metroOnly: true });
  metroTm.key = key;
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
