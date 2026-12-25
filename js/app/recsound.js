// What sounds in the player and in the comparison (audio stage 6). A recording with sound: its cut file in an <audio>
// element (speed without a change of pitch) and its peaks for the wave. A try from before the microphone: the FP-10 (or
// the phone) plays its keys through the one clock (transport.js). Both answer time() in ms of the recording.
import { ST } from './state.js';
import * as TR from './transport.js';
import { audio, metroDrop, stopListen } from './listen.js';
import { pianoOut, remember } from './replay.js';
import { peaksOf } from '../rec/playmodel.js';

const PEAKS_MAX = 30 * 60000; // the decoded sound of a longer one does not fit the phone's memory well: its keys are drawn
const RATE = 8000;

// The sound of one recording. soundOf(row) -> { blob, lead }. Without it (keys only, or unreadable) the keys play.
export async function openSound(row, model, soundOf) {
  if (!row.keysOnly) {
    const s = await soundOf(row);
    const url = URL.createObjectURL(s.blob), el = new Audio(url), lead = s.lead || 0;
    el.preload = 'auto';
    el.preservesPitch = true;
    const snd = {
      keys: false, peaks: null, bad: null,
      playing: () => !el.paused && !el.ended,
      time: () => Math.max(0, (el.currentTime - lead) * 1000),
      seek(t) { el.currentTime = lead + t / 1000; },
      async play(t, rate) { el.playbackRate = rate; if (Math.abs(snd.time() - t) > 30 || el.ended) el.currentTime = lead + t / 1000; await el.play(); },
      pause() { el.pause(); },
      rate(r) { el.playbackRate = r; },
      destroy() { el.onerror = null; el.pause(); el.removeAttribute('src'); URL.revokeObjectURL(url); },
      // asked for after the screen is there: a long one takes a moment
      async load() {
        if (model.len > PEAKS_MAX) return;
        const a = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await s.blob.arrayBuffer());
        const from = Math.round(lead * a.sampleRate);
        snd.peaks = peaksOf(a.getChannelData(0).subarray(from, from + Math.ceil((model.len / 1000) * a.sampleRate)), a.sampleRate);
      },
    };
    el.onerror = () => { if (snd.bad) snd.bad(); };
    return snd;
  }
  return keySound(model);
}

// The keys of a model, from any place and at any speed.
function takeFrom(model, from, rate) {
  const notes = model.notes.filter((n) => n.t >= from - 1).map((n) => { const dur = Math.max(30, n.dur / rate); return { at: Math.max(0, (n.t - from) / rate), m: n.m, dur, ring: dur, vel: n.vel }; });
  const before = model.pedal.filter((p) => p.t < from).pop();
  const pedal = [...(before && before.down ? [{ at: 0, down: true }] : []), ...model.pedal.filter((p) => p.t >= from).map((p) => ({ at: (p.t - from) / rate, down: p.down }))];
  const ms = Math.max(0, (model.len - from) / rate);
  if (pedal.length && pedal[pedal.length - 1].down) pedal.push({ at: ms, down: false });
  return { notes, pedal, ms };
}
function keySound(model) {
  let job = null, turn = 0, from = 0, speed = 1, at = 0;
  const mine = () => job && ST.listen && ST.listen.job === job && TR.running(job);
  const now = () => (mine() ? Math.min(model.len, from + Math.max(0, performance.now() - job.t0) * speed) : at);
  const snd = {
    keys: true, peaks: null, bad: null,
    playing: () => !!mine() && now() < model.len,
    time: now,
    seek(t) { const on = snd.playing(); snd.pause(); at = t; if (on) snd.play(t, speed); },
    async play(t, rate) {
      snd.pause();
      try { audio(); } catch (_) { /* the clock is the sound context */ }
      if (!ST.actx) throw new Error('no sound output');
      metroDrop();
      from = t; speed = rate; at = t;
      const me = ++turn; // the pump asks alive() already inside playTake
      job = TR.playTake(takeFrom(model, t, rate), { out: pianoOut() ? 'midi' : 'phone', lead: 120, sent: remember, alive: () => me === turn });
      ST.listen = { tms: [], raf: 0, job, replay: true, take: 'player' };
    },
    pause() { at = now(); turn++; if (job && ST.listen && ST.listen.job === job) stopListen(); job = null; },
    rate(r) { if (snd.playing()) snd.play(now(), r); else speed = r; },
    destroy() { snd.pause(); },
    async load() {},
  };
  return snd;
}
