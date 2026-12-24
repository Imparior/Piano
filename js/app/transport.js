// js/app/transport.js: the one musical clock of the app (Rhythm Trainer plan, stage W1-A, 0.64.0).
//
// The audio clock (AudioContext.currentTime) is the master. A 25 ms timer in a Web Worker (it does not stall when a frame
// is slow) asks the sequencer (engine/clock.js) for everything due in the next 200 ms and schedules it on the audio clock:
// beat clicks, subdivision clicks, the voice count, the app's notes. Notes for the piano go out through MIDI with their
// send time stamp. requestAnimationFrame only draws: it asks this file where the beat is and never schedules sound.
// Keys stay on performance.now() (MIDI event time stamps); `link` maps one clock to the other (median of reads).
//
// One job at a time: the Learn metronome, a Rhythm / Performance run, Listen. play() replaces the job that runs.
import * as E from '../engine/index.js';
import { ST } from './state.js';
import { S, cfg } from './store.js';
import { audio } from './listen.js';
import { midi } from './hub.js';

export const TICK = 25, AHEAD = 200;
const link = E.clockLink(9);
let worker = null, tm = 0, lastSync = -1e9, linkCtx = null;
let job = null;

// ---------- the timer ----------
function timerOn() {
  if (worker || tm) return;
  try {
    const src = 'let id=0;onmessage=(e)=>{clearInterval(id);id=0;if(e.data>0)id=setInterval(()=>postMessage(0),e.data);};';
    worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    worker.onmessage = pump;
    worker.postMessage(TICK);
  } catch (_) { worker = null; tm = setInterval(pump, TICK); } // no Worker: a page timer, still on the audio clock
}
function timerOff() {
  if (worker) { try { worker.postMessage(0); worker.terminate(); } catch (_) { /* gone */ } worker = null; }
  clearInterval(tm); tm = 0;
}

// ---------- clocks ----------
const ctxMs = () => (ST.actx ? ST.actx.currentTime * 1000 : 0);
// reads the link again (each second, more often while it has few reads, and always when the context is new).
// 0.70.0 (P0 of the stage G check): a clock that is not running is never read: Android and iOS stop the sound (screen off,
// another app, a call) and leave currentTime frozen while performance.now() runs on, so a read then is seconds off. After
// such a stop, or when a read jumps more than JUMP ms off the median (the context was stopped while the page was away), the
// old reads are dropped and the link starts again.
export const JUMP = 45;
let linkStale = true;
function sync(force = false) {
  const a = ST.actx;
  if (!a) return;
  if (linkCtx !== a) { linkCtx = a; force = true; link.reset(); linkStale = true; }
  if (a.state !== 'running') { linkStale = true; return; }
  const now = performance.now(), am = a.currentTime * 1000;
  if (linkStale || (link.ok() && Math.abs(now - am - link.off()) > JUMP)) { link.reset(); linkStale = false; force = true; }
  if (!force && now - lastSync < (linkN < 5 ? 150 : 1000)) return;
  if (force && link.ok() && now - lastSync < 20) return;
  lastSync = now;
  link.add(now, am);
  linkN = link.ok() ? linkN + 1 : 0;
}
let linkN = 0;
const linkReset = link.reset;
link.reset = () => { linkN = 0; return linkReset(); };
// performance.now() of an audio-clock ms, and back
export const perfOf = (aMs) => { sync(); return link.perf(aMs); };
export const audioOf = (pMs) => { sync(); return link.audio(pMs); };
// The browser's guess of the output delay (ms), for the record (rt clk.est) and the uncalibrated latency.
export const outGuess = () => (ST.actx ? Math.round(((ST.actx.outputLatency || 0) + (ST.actx.baseLatency || 0)) * 1000) : 0);

// ---------- sounds ----------
// Click levels: 0 bar accent, 1 group (5/8, 7/8), 2 beat, 3 subdivision. Sound: beep (the app's click since 0.11), wood, voice.
const LVL_VOL = [0.35, 0.27, 0.2, 0.09];
const BEEP_HZ = [1600, 1300, 1000, 1400];
const VOX = {};
let voxLoading = null, voxReady = false;
export const voiceReady = () => voxReady;
const WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'and', 'e', 'a', 'trip', 'let'];
export function loadVoice() {
  if (voxLoading) return voxLoading;
  const a = audio();
  voxLoading = Promise.all(WORDS.map(async (w) => {
    try { const r = await fetch('sounds/c-' + w + '.wav'), buf = await r.arrayBuffer(); VOX[w] = await new Promise((ok, no) => a.decodeAudioData(buf, ok, no)); } catch (_) { /* that word is a click */ }
  })).then(() => { voxReady = true; });
  return voxLoading;
}
// the word for a click: beat k (0-based) of the bar, or its subdivision part p of `parts`
export function countWord(e, compound = false) {
  if (e.lvl < 3) return WORDS[Math.min(6, e.k)];
  const parts = e.parts || 2;
  if (parts === 2) return 'and';
  if (parts === 4) return ['', 'e', 'and', 'a'][e.part];
  if (parts === 3) return compound ? ['', 'and', 'a'][e.part] : ['', 'trip', 'let'][e.part];
  return 'and';
}

function bus() {
  const a = ST.actx;
  if (!job.bus || job.busCtx !== a) { job.bus = a.createGain(); job.bus.connect(a.destination); job.busCtx = a; }
  return job.bus;
}

function click(at, e, o) {
  const a = ST.actx, m = cfg.metro || {}, vol = m.vol || {};
  let lv = Math.max(0, Math.min(3, e.lvl | 0));
  if (lv === 0 && (o.accent ?? m.accent) === false) lv = 2; // the metronome sheet's Accent switch: beat 1 sounds like any beat
  const gain = LVL_VOL[lv] * (lv === 3 ? vol.sub ?? 0.6 : vol.click ?? 1);
  if (gain <= 0) return;
  const t = at / 1000, out = bus();
  const sound = o.sound || m.sound || 'beep';
  const w = sound === 'voice' ? VOX[countWord(e, o.compound)] : null;
  if (w) {
    const src = a.createBufferSource(), g = a.createGain();
    src.buffer = w; g.gain.value = Math.min(1.5, (lv === 3 ? 0.5 : lv === 0 ? 1 : 0.8) * (vol.voice ?? 1) * (lv === 3 ? vol.sub ?? 0.6 : 1) * 1.6);
    src.connect(g).connect(out); src.start(t);
    job.nodes.push(src);
    return;
  }
  const osc = a.createOscillator(), g = a.createGain();
  if (sound === 'wood') {
    // a short, dry knock: a sine that drops in pitch, 25 ms
    osc.type = 'sine';
    osc.frequency.setValueAtTime(lv === 0 ? 1900 : lv === 3 ? 2600 : 1400, t);
    osc.frequency.exponentialRampToValueAtTime(lv === 0 ? 900 : 700, t + 0.025);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain * 1.6, t + 0.001); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
  } else {
    osc.frequency.value = BEEP_HZ[lv];
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
  }
  osc.connect(g).connect(out); osc.start(t); osc.stop(t + 0.06);
  job.nodes.push(osc);
}

// A counted word on its own, beside the click (Guided Flow: o.word(e) names it or gives null)
function say(at, w) {
  const a = ST.actx, buf = VOX[w];
  if (!buf) return;
  const src = a.createBufferSource(), g = a.createGain();
  src.buffer = buf; g.gain.value = Math.min(1.5, ((cfg.metro && cfg.metro.vol) || {}).voice ?? 1) * (w === 'and' || w === 'a' ? 0.9 : 1.4);
  src.connect(g).connect(bus()); src.start(at / 1000);
  job.nodes.push(src);
}

function note(at, e, o) {
  const n = e.n, mpb = job.map.mpb(e.ub), dur = Math.max(60, n.d * mpb * 0.95);
  const vol = (cfg.metro && cfg.metro.vol) || {}, hv = n.h === 'L' ? vol.lh ?? 1 : vol.rh ?? 1;
  const v = (o.noteVol ? o.noteVol(n) : 1) * hv;
  if (v <= 0) return;
  if (o.out === 'midi') {
    // 0.70.0 (stage G P1 4): the phone's click is heard the sound delay after its audio time; the piano sounds its MIDI
    // out delay after the send. So a note goes out at perf(at) + sound delay - piano delay, and sits on the click he hears.
    const on = sendTime(at, job);
    if (midi.sendAt(n.m, on, on + dur, Math.max(1, Math.min(127, Math.round(70 * v))))) { job.held.push([n.m, on + dur]); if (o.sent) o.sent({ m: n.m, at: on }); return; }
  }
  const a = ST.actx, t = at / 1000, d = dur / 1000, osc = a.createOscillator(), g = a.createGain();
  osc.type = 'triangle';
  osc.frequency.value = 440 * Math.pow(2, (n.m - 69) / 12);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.18 * Math.min(1.5, v), t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.15, d));
  osc.connect(g).connect(bus()); osc.start(t); osc.stop(t + Math.max(0.15, d) + 0.05);
  job.nodes.push(osc);
}

// ms to add to the send time of a note for the piano: sound delay (calibrated, else the browser's guess) minus the piano's
// own delay (cfg.lat.mo, the calibration sheet's "Piano notes" line; 0 until set)
export function midiShift(guess = outGuess()) {
  const l = cfg.lat || {}, snd = l.ms != null ? l.ms : guess;
  return Math.max(0, Math.min(400, snd - (l.mo || 0)));
}

// ---------- a take played as it is (0.82.0, Flow "Hear it": engine/replay.js) ----------
// ms this note or pedal event goes out to the piano: the audio time of the job, on the clock of the page, plus midiShift().
// The browser's guess is read once a job, at its first send: it changes under a running job (Chrome says 0 for a new sound
// context, then 32 ms), and the notes after the change would come out that much late against the ones before.
function sendTime(at, J) { J.guess ??= outGuess(); return Math.max(performance.now(), J.perf(at) + midiShift(J.guess)); }

// His velocities and lengths as they are: a plain tone that holds its level while the key is down (the app's own note
// dies away, which would hide how long he held it). ring = how long the ear hears it (the pedal).
function takeTone(at, n) {
  const a = ST.actx, t = at / 1000, d = Math.max(0.05, n.ring / 1000), osc = a.createOscillator(), g = a.createGain();
  const peak = (n.soft ? 0.09 : 0.2) * Math.max(0.15, Math.min(1.5, n.vel / 80));
  osc.type = n.soft ? 'sine' : 'triangle';
  osc.frequency.value = 440 * Math.pow(2, (n.m - 69) / 12);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.012);
  g.gain.exponentialRampToValueAtTime(peak * 0.55, t + Math.max(0.02, Math.min(d, 0.6)));
  g.gain.setValueAtTime(peak * 0.55, t + Math.max(0.02, d));
  g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.06);
  osc.connect(g).connect(bus()); osc.start(t); osc.stop(t + d + 0.08);
  job.nodes.push(osc);
}

function takeEvent(at, ev, J) {
  if (ev.down != null) { // the pedal (the phone's tones carry it in their ring)
    const on = sendTime(at, J);
    if (J.o.out === 'midi' && midi.sendCC(64, ev.down ? 127 : 0, on)) { J.pedal = true; J.lastOn = Math.max(J.lastOn, on); if (J.o.sent) J.o.sent({ pedal: ev.down, at: on }); }
    return;
  }
  if (J.o.out === 'midi' && !ev.phone) {
    const on = sendTime(at, J), v = Math.max(1, Math.min(127, Math.round(ev.vel)));
    if (midi.sendAt(ev.m, on, on + ev.dur, v)) { J.held.push([ev.m, on + ev.dur]); J.lastOn = Math.max(J.lastOn, on); if (J.o.sent) J.o.sent({ m: ev.m, at: on }); return; }
  }
  takeTone(at, ev);
}

// take: { notes: [{ at, m, dur, ring, vel, soft?, phone? }], pedal: [{ at, down }], ms } (ms from its start).
// o: out ('phone' | 'midi'), lead (ms before it starts), alive(), sent({ m | pedal, at }) after each message to the piano,
// onEnd. One job like any other: it replaces the one that runs, stop() cuts it. J.t0 = performance.now() of its start.
export function playTake(take, o) {
  stop();
  const a = audio();
  sync(true);
  const map = E.tempoMap(a.currentTime * 1000 + (o.lead ?? 120), 1000, 0); // one "beat" = one second
  const events = [...take.pedal.map((p) => ({ b: p.at / 1000, ev: p, ord: 0 })), ...take.notes.map((n) => ({ b: n.at / 1000, ev: n, ord: 1 }))].map((e) => ({ ...e, kind: 'take' }));
  const total = (take.ms + midiShift() + 300) / 1000; // the piano's messages go out later than the clock, and the tail
  const seq = E.createSeq({ map, region: { lens: [total], loop: false, passes: 1 }, gen: (pass) => (pass < 0 ? [] : events) });
  job = { o, map, seq, ci: { beats: 0 }, lens: [total], total, b0: 0, nodes: [], held: [], bus: null, busCtx: null, last: null, endAt: map.timeOf(total), sub: 1, compound: false, lastOn: 0, pedal: false };
  const J = job;
  J.off = link.off() ?? 0;
  J.perf = (aMs) => aMs + J.off;
  J.audio = (pMs) => pMs - J.off;
  J.at = () => J.perf(map.timeOf(0));
  place(J);
  timerOn();
  pump();
  return J;
}

// ---------- the pump (each Worker tick) ----------
function pump() {
  const J = job;
  if (!J) { timerOff(); return; }
  const a = ST.actx;
  if (!a || a.state === 'closed' || (J.o.alive && !J.o.alive())) { stop(); return; }
  const away = typeof document !== 'undefined' && document.hidden && !J.o.bg;
  if (a.state !== 'running') {
    linkStale = true;
    if (J.last && !J.paused) { J.paused = true; if (J.o.onLost) { J.o.onLost(J, 'paused'); if (job !== J) return; } }
    if (!away) { try { const r = a.resume(); if (r && r.catch) r.catch(() => {}); } catch (_) { /* next tap */ } }
    return;
  }
  // away (screen locked, another app): nothing is scheduled; back, the late beats are dropped and it goes on in time
  if (away) return;
  sync();
  relink(J);
  if (job !== J) return;
  // a long loop that judges nothing (Listen, the metronome) takes the small drift of the sound clock at each pass (P2 13)
  const ps = J.seq.pass();
  if (ps !== J.ps) { if (J.ps != null && !J.o.onLost) relink(J, true); J.ps = ps; }
  const now = ctxMs();
  for (const e of J.seq.step(now, AHEAD)) {
    if (e.kind === 'take') takeEvent(e.at, e.ev, J);
    else if (e.kind === 'note') note(e.at, e, J.o);
    else {
      if (!J.o.click || J.o.click(e)) click(e.at, e, J.o);
      const w = J.o.word && J.o.word(e);
      if (w) say(e.at, w);
    }
    J.last = e;
    if (J.first == null) J.first = e.at;
  }
  if (J.nodes.length > 400) J.nodes.splice(0, 200); // old nodes have stopped by themselves
  if (J.seq.over() && now > J.endAt) { const f = J.o.onEnd; stop(); if (f) f(); }
}

// The job's own perf<->audio offset follows the link (0.70.0, P0): before anything was scheduled (the context was asleep at
// play()) the job is placed again: a job whose beat 0 is a key (t0Perf) keeps it and moves its audio map; a count-in job keeps
// its audio map and moves its perf times (o.onShift lets the run take the new t0). After sounds were scheduled a jump of
// more than SHIFT ms (the sound stopped and came back) calls o.onLost (a judged run stops: its keys so far were on the old
// clock); a job without it (Listen, the metronome) just goes on, its cursor on the new link. Small drift (P2 13) is taken
// at each pass of a loop by jobs that judge nothing, and by the runs at their pass line (relink(J, true)).
export const SHIFT = 30;
export function relink(J = job, soft = false) {
  if (!J) return;
  const off = link.off();
  if (off == null) return;
  const d = off - J.off;
  // nothing heard yet: a count-in job's sounds are on its audio map, so only its perf side moves; a t0Perf job moves its
  // map, so it must not have scheduled anything
  // A count-in job stays fresh until beat 0 is near: its first reads after a start are few, it takes the better ones.
  const fresh = J.o.t0Perf != null ? !J.last : !J.last || ctxMs() < Math.max(J.first, J.map.timeOf(0) - 150);
  if (Math.abs(d) < (soft ? 8 : fresh ? 3 : SHIFT)) return; // soft: real drift, not the few ms of read noise
  if (!fresh && !soft && J.o.onLost) { J.off = off; place(J); J.o.onLost(J, 'shift'); return; }
  if (fresh && J.o.t0Perf != null) J.map.shift(-d); // beat 0 stays where his key put it
  J.off = off;
  place(J);
  if (fresh && J.o.onShift) J.o.onShift(J, d);
}
function place(J) {
  J.t0 = J.perf(J.map.timeOf(0));
  J.cinStart = J.perf(J.map.timeOf(-J.ci.beats));
}

// ---------- public ----------
// Subdivision clicks for a run (metronome setting cfg.metro.sub: 'auto' | 'off' | 2 | 3 | 4): Auto = the shortest common
// value in the notes, none from 100 clicks a minute (clock.js autoSub).
export function subOf(notes, bar, mpb) {
  const v = cfg.metro && cfg.metro.sub;
  if (v === 'off' || v === 1) return 1;
  if (v === 2 || v === 3 || v === 4) return v;
  return E.autoSub(notes, bar, mpb);
}

// o: { bs, from, to, start (song beat heard first; a window inside a bar), end (song beat where the clicks stop, a beat window), loop, passes, mpb (ms per quarter), cin (count-in bars, 0 none, 'auto'), sub (parts per beat),
//      click(e) → bool (a beat or count-in click sounds), notes [{ t, d, m, h }], out ('phone' | 'midi'),
//      noteVol(n) → 0..1.5, sound, lead (ms before the first event), t0Perf (performance.now() of beat 0 when it is already
//      placed), skipTo (unwrapped beat of the first event), alive() → false stops the job, bg (schedule while hidden), onEnd }.
// Returns the job: map (unwrapped beats → audio ms, beat 0 = bar `from`), cin, t0 (perf ms of beat 0), at(pass).
export function play(o) {
  stop();
  const a = audio();
  sync(true);
  const bs = o.bs, from = o.from, to = Math.min(o.to ?? from + 1, bs.length);
  const lens = bs.slice(from, to).map((b) => b.len), total = lens.reduce((x, y) => x + y, 0);
  const b0 = bs[from].t, endBeat = o.end != null ? Math.min(o.end, b0 + total) : b0 + total;
  const sub = Math.max(1, o.sub | 0 || 1);
  // the count-in of the metronome sheet (cfg.metro.cin: auto | 0 | 1 | 2 bars) answers every caller that asked for 'auto'
  const cinSet = cfg.metro && cfg.metro.cin != null && cfg.metro.cin !== 'auto' ? +cfg.metro.cin : 'auto', cinWant = o.cin === 'auto' ? cinSet : o.cin;
  const ci = cinWant ? E.countIn(bs[from], o.mpb, { bars: cinWant === 'auto' ? 0 : cinWant, sub }) : { bars: 0, beats: 0, clicks: [] };
  const lead = o.lead ?? 120;
  // t0Perf: beat 0 is already placed (the first key started the line); else beat 0 comes after the lead and the count-in
  const at0 = o.t0Perf != null ? audioOf(o.t0Perf) : a.currentTime * 1000 + lead;
  // a start inside the first bar (a beat window): that beat sounds first, the events before it are skipped
  const sb = o.start != null ? Math.max(0, o.start - b0) : 0;
  const map = o.t0Perf != null ? E.tempoMap(at0, o.mpb, 0) : E.tempoMap(at0, o.mpb, sb > 1e-6 ? sb : -ci.beats);
  const notes = (o.notes || []).map((n, i) => ({ b: n.t - b0, kind: 'note', n, ord: i + 1 }));
  const clicks = E.grid(bs, from, endBeat, sub).map((c) => ({ ...c, kind: 'click', ord: 0 }));
  const gen = (pass) => (pass < 0 ? ci.clicks.map((c) => ({ ...c, kind: 'click', ord: 0 })) : o.metroOnly ? clicks : clicks.concat(notes));
  const seq = E.createSeq({ map, region: { lens, loop: !!o.loop, passes: o.passes ?? (o.loop ? Infinity : 1) }, gen });
  if (sb > 1e-6) seq.seek(sb);
  if (o.skipTo != null) seq.seek(o.skipTo);
  const lastNote = (o.notes || []).reduce((x, n) => Math.max(x, n.t + n.d - b0), 0);
  job = { o, map, seq, ci, lens, total, b0, nodes: [], held: [], bus: null, busCtx: null, last: null, endAt: Infinity, sub,
    compound: E.metreOf(bs[from]).compound };
  job.o.compound = job.compound;
  job.endAt = o.loop ? Infinity : map.timeOf(Math.max(total, lastNote)) + 50;
  if ((o.sound || (cfg.metro && cfg.metro.sound)) === 'voice' || o.word) loadVoice();
  const J = job;
  // the job keeps the link it started with: its judge and its drawing stay on one mapping (a new read moves by a few ms)
  J.off = link.off() ?? 0;
  J.perf = (aMs) => aMs + J.off;
  J.audio = (pMs) => pMs - J.off;
  J.at = (pass = 0) => J.perf(map.timeOf(pass * total)); // perf ms of the start of a pass (loops)
  place(J);
  timerOn();
  pump();
  return J;
}

// Stops the job: scheduled sounds are cut (their bus is disconnected; the AudioContext stays), the piano gets note offs.
export function stop(which = null) {
  if (!job || (which && job !== which)) return;
  const J = job;
  job = null;
  timerOff();
  if (J.bus) { try { J.bus.disconnect(); } catch (_) { /* gone */ } }
  for (const n of J.nodes) { try { n.onended = null; n.stop(); } catch (_) { /* not started or over */ } }
  const now = performance.now();
  const ms = new Set(J.held.filter(([, off]) => off > now - 5).map(([m]) => m));
  const pedal = () => { if (J.pedal) midi.sendCC(64, 0); };
  pedal();
  for (const m of ms) midi.sendOff(m); // the timed note off may still be pending; this one goes now
  // and after the pending note ons (a take's may lie the sound delay further ahead)
  if (ms.size || J.pedal) setTimeout(() => { for (const m of ms) midi.sendOff(m); pedal(); }, Math.max(AHEAD, (J.lastOn || 0) - now) + 60);
}

export const current = () => job;
export const running = (J) => !!J && J === job;

// The unwrapped beat heard at performance.now() `t` (beat 0 = the first bar; negative in the count-in).
export function beatAt(J, t = performance.now()) { return J.map.beatOf(J.audio ? J.audio(t) : audioOf(t)); }
// The song beat of `t` for drawing (wraps in a loop); null before the first bar.
export function songBeatAt(J, t = performance.now()) {
  const b = beatAt(J, t);
  if (b < 0) return null;
  return J.b0 + (J.o.loop && J.total > 0 ? b % J.total : b);
}

// A new tempo (ms per quarter) from the next bar line (never inside a bar).
export function setTempo(mpb, J = job) {
  if (!J || !J.map) return;
  const ub = E.nextBarLine(J.lens, J.map.beatOf(ctxMs() + AHEAD + TICK), !!J.o.loop);
  if (!isFinite(ub)) return;
  J.map.change(ub, mpb);
}

// What the record of a run keeps about the click it heard (rt clk; the field itself is written by stage F).
export function clockInfo(J = job) {
  if (!J) return null;
  return { bpm: Math.round(60000 / J.map.mpb(0)), sub: J.sub, cin: J.ci.bars, segs: J.map.segs.map(([b, at, m]) => [Math.round(b * 1000) / 1000, Math.round(J.perf(at)), Math.round(m * 100) / 100]), est: outGuess() };
}

// test hook (e2e): the job's map and the link
if (typeof window !== 'undefined') window.__tr = { current, beatAt, songBeatAt, perfOf, audioOf, link };
