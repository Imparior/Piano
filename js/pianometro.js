// Metronome on piano (0.13.0, trial): the Roland piano's own metronome instead of the app's click.
// Asks the piano who it is, then switches its metronome on and off and sets tempo and beat over SysEx (js/engine/roland.js).
// The piano sends no MIDI clock, so the app estimates when it clicks: the moment the on-message left plus the measured round
// trip to the piano (a read and its answer), see grid(). Not checked on a real FP-10: the protocol was read from an FP-30.

import * as E from './engine/index.js';

const GAP = 20; // ms between two messages: a Bluetooth MIDI link may drop a burst
const QUIET = 400; // ms after our own on/off: the piano's change reports in this time are about it, not about its buttons
const ASK_TRIES = 3, ASK_MS = 1000;
const TOGGLE_MSG = E.metroToggle();

export function createPianoMetro({ send, onChange, log = () => {} }) {
  // phase: off (option off or no SysEx), ask (asked who the piano is), ready (a Roland piano answered), none (no Roland answer)
  const st = { phase: 'off', name: '', on: null, bpm: null, beat: null, tOn: null, gridBpm: null, rtt: [], read: null };
  let q = [], qTm = 0, last = -1e9, idTm = 0, tries = 0, asked = 0, quiet = 0, vTm = 0, want = null, fixes = 0, lastToggle = 0, blind = false;
  const now = () => performance.now();
  const emit = () => onChange && onChange(state());

  function push(msg, cb) { q.push([msg, cb]); if (!qTm) pump(); }
  function pump() {
    qTm = 0;
    const wait = last + GAP - now();
    if (wait > 0) { qTm = setTimeout(pump, wait); return; }
    const it = q.shift();
    if (!it) return;
    last = now();
    const ok = send(it[0]);
    if (it[1]) it[1](last, ok);
    if (q.length) qTm = setTimeout(pump, GAP);
  }
  const rtt = () => { const a = [...st.rtt].sort((x, y) => x - y); return a.length ? Math.round(a[(a.length - 1) >> 1]) : 40; };

  function reset() {
    clearTimeout(idTm); clearTimeout(vTm); clearTimeout(qTm);
    q = []; qTm = 0; asked = 0; want = null; fixes = 0; blind = false;
    Object.assign(st, { phase: 'off', name: '', on: null, bpm: null, beat: null, tOn: null, gridBpm: null, read: null });
  }
  function hello() {
    reset();
    st.phase = 'ask';
    tries = 0;
    ask();
    emit();
  }
  function ask() {
    push(E.IDENTITY_REQUEST);
    tries++;
    idTm = setTimeout(() => {
      if (st.phase !== 'ask') return;
      if (tries < ASK_TRIES) return ask();
      st.phase = 'none';
      log('Piano metronome: no answer to the identity request');
      emit();
    }, ASK_MS);
  }
  function read() { push(E.readStatus(), (t) => { asked = t; }); }
  // flips the piano's metronome; on = what it is after this message
  function toggle(on) {
    quiet = now() + QUIET + GAP * (q.length + 1);
    push(TOGGLE_MSG, (t) => { quiet = t + QUIET; lastToggle = t; if (on && want) st.tOn = t; });
    st.on = on;
    if (!on) st.tOn = null;
  }
  function verify() { clearTimeout(vTm); vTm = setTimeout(read, 350 + GAP * q.length); }

  function handle(data, t) {
    const p = E.parseSysex(data);
    if (!p) return;
    if (p.type === 'id') {
      if (st.phase !== 'ask' && st.phase !== 'none') return;
      clearTimeout(idTm);
      if (!p.roland) { st.phase = 'none'; log('Piano metronome: not a Roland instrument'); emit(); return; }
      st.phase = 'ready';
      st.name = p.name;
      log('Piano metronome: ' + p.name + ' answered');
      E.rolandHello().forEach((m) => push(m));
      read();
      emit();
      return;
    }
    const f = E.metroFields(p);
    if (f.on === undefined) return;
    if (st.phase === 'ask' || st.phase === 'none') { // 0.49.3: its identity answer was lost, but it answers as a Roland piano
      clearTimeout(idTm);
      st.phase = 'ready'; st.name = st.name || 'Roland piano';
      log('Piano metronome: a Roland piano answered a metronome message');
    }
    const fromRead = asked && p.addr === E.RADDR.STATUS;
    if (fromRead) {
      st.rtt.push(t - asked);
      if (st.rtt.length > 7) st.rtt.shift();
      const stale = asked < lastToggle || q.some((it) => it[0] === TOGGLE_MSG); // a toggle left after this read: the answer is old
      asked = 0;
      st.read = f.on;
      if (stale) { verify(); return; }
      if (want !== null && f.on !== want && fixes < 2) { fixes++; toggle(want); verify(); emit(); return; } // a message was lost, or the state was not what we thought
      if (f.on !== st.on) { st.on = f.on; st.tOn = null; }
      emit();
      return;
    }
    if (t < quiet) return; // the piano reporting our own change
    if (f.on !== st.on) { st.on = f.on; st.tOn = null; want = null; log('Piano metronome switched ' + (f.on ? 'on' : 'off') + ' on the piano'); emit(); }
  }

  // Metronome on at this tempo and beats per bar. Already on at the same tempo from our own start: keeps going, so its beat stays known.
  // force (0.49.3): also while the piano has not answered who it is (still asking, or no answer): Piano click was chosen and a
  // piano is the MIDI output, so the messages go out anyway (a piano over Bluetooth may take them and lose its answers).
  function start(bpm, perBar, force = false) {
    if (st.phase !== 'ready' && !(force && (st.phase === 'ask' || st.phase === 'none'))) return false;
    if (st.phase !== 'ready' && !blind) { blind = true; E.rolandHello().forEach((m) => push(m)); }
    bpm = Math.max(10, Math.min(500, Math.round(bpm)));
    const beat = E.beatData(perBar)[0];
    const same = want === true && st.on === true && st.gridBpm === bpm;
    if (beat !== st.beat) { push(E.dt1(E.RADDR.BEAT, [beat])); st.beat = beat; }
    if (bpm !== st.bpm) { push(E.dt1(E.RADDR.TEMPO, E.tempoData(bpm))); st.bpm = bpm; }
    if (same) return true;
    want = true; fixes = 0;
    if (st.on) toggle(false); // on with an unknown beat or another tempo: restart it, so the first click is known
    st.gridBpm = bpm;
    toggle(true);
    verify();
    emit();
    return true;
  }
  // Off, but only if the app switched it on: a metronome started on the piano is left alone.
  function stop() {
    if (want !== true) return;
    want = false; fixes = 0;
    if (st.on !== false) toggle(false);
    verify();
    emit();
  }
  // When the piano's clicks are heard, on the clock of the notes it sends: { t: first click, bm: ms per beat }, or null.
  function grid() {
    if (!(want === true && st.on && st.tOn != null && st.gridBpm)) return null;
    return { t: st.tOn + rtt(), bm: 60000 / st.gridBpm };
  }
  function state() { return { phase: st.phase, ready: st.phase === 'ready', name: st.name, on: st.on, read: st.read, mine: want === true, rtt: st.rtt.length ? rtt() : null, est: rtt() }; }

  return { hello, reset, handle, start, stop, grid, state };
}
