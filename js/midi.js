// Web MIDI input/output. No DOM. Calls back on notes and on state changes.
// Works on Chrome/Edge (Android, Windows) and on iPad MIDI browsers (MIDIWeb Browser). Safari/Chrome on iOS have no Web MIDI.

// SysEx (0.13.0) is asked for only when Metronome on piano is on (store 'pianoMetro'); if the browser refuses it, plain MIDI goes on.
export function createMidi({ onNote, onChange, onLog, onSysex, onPedal, store }) {
  const state = {
    supported: typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function',
    access: false,
    error: '',
    inputs: [],
    outputs: [],
    inputId: store.get('midiIn'),
    outputId: store.get('midiOut'),
    sysex: false, // this access can send and receive SysEx
    sysexErr: '', // why SysEx was refused (NotAllowedError, SecurityError), '' = not refused
  };
  let acc = null;
  let attached = null;

  const list = (map) => [...map.values()].map((p) => ({ id: p.id, name: p.name || 'MIDI device', connected: p.state === 'connected' }));
  const emit = () => onChange({ ...state });

  // One clock for everything: hold times are compared with performance.now() (hold bar, end of run).
  // Bluetooth MIDI event times on Android can be on another base or far off; use them only when they are plausible.
  function when(e) {
    const now = performance.now(), ts = e.timeStamp;
    return Number.isFinite(ts) && ts <= now + 5 && ts >= now - 300 ? Math.min(ts, now) : now;
  }

  function handle(e) {
    if (e.data[0] === 0xf0) { if (onSysex) onSysex(e.data, when(e)); return; }
    const [st, a, b] = e.data;
    const cmd = st & 0xf0;
    // lag: how long the event took to reach the page (receive time - the event's own time stamp); raw, for the stats
    if (cmd === 0x90 && b > 0) onNote({ midi: a, on: true, vel: b, t: when(e), src: 'midi', lag: performance.now() - e.timeStamp });
    else if (cmd === 0x80 || (cmd === 0x90 && b === 0)) onNote({ midi: a, on: false, vel: b, t: when(e), src: 'midi' });
    else if (cmd === 0xb0 && a === 64) { onLog('Pedal ' + (b >= 64 ? 'down' : 'up')); if (onPedal) onPedal(b >= 64, when(e)); }
  }

  function refresh() {
    if (!acc) return;
    state.inputs = list(acc.inputs);
    state.outputs = list(acc.outputs);
    const ok = (arr, id) => arr.find((x) => x.id === id && x.connected);
    if (!ok(state.inputs, state.inputId)) state.inputId = (state.inputs.find((x) => x.connected) || {}).id || null;
    if (!ok(state.outputs, state.outputId)) {
      const sameName = state.inputs.find((x) => x.id === state.inputId);
      const byName = sameName && state.outputs.find((o) => o.connected && o.name === sameName.name);
      state.outputId = (byName || state.outputs.find((x) => x.connected) || {}).id || null;
    }
    if (attached) attached.onmidimessage = null;
    attached = state.inputId ? acc.inputs.get(state.inputId) : null;
    if (attached) attached.onmidimessage = handle;
    emit();
  }

  let connecting = null;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // Chrome Android sometimes throws InvalidStateError while its MIDI service is starting or a BLE-MIDI
  // device is mid-connect; it is transient, so retry a few times. One request at a time.
  // sysex: ask for SysEx too (Metronome on piano). A refusal falls back to plain MIDI, or keeps the plain access already open.
  async function connect(sysex = !!store.get('pianoMetro')) {
    if (!state.supported) return;
    while (connecting) await connecting;
    if (state.access && acc && (state.sysex || !sysex)) return refresh(); // a SysEx access also does plain MIDI
    connecting = doConnect(sysex).finally(() => { connecting = null; });
    return connecting;
  }
  async function doConnect(sysex) {
    for (let i = 0; i < 4; i++) {
      try {
        if (typeof document !== 'undefined' && document.hidden) await new Promise((r) => document.addEventListener('visibilitychange', r, { once: true }));
        const a = await navigator.requestMIDIAccess({ sysex });
        if (acc && acc !== a) { acc.onstatechange = null; if (attached) attached.onmidimessage = null; attached = null; }
        acc = a;
        state.access = true;
        state.error = '';
        state.sysex = sysex;
        if (sysex) state.sysexErr = '';
        acc.onstatechange = (e) => {
          const p = e.port;
          onLog((p.state === 'connected' ? 'Connected: ' : 'Disconnected: ') + p.name + ' (' + p.type + ')');
          refresh();
        };
        refresh();
        return;
      } catch (err) {
        const name = (err && err.name) || 'Error';
        if (sysex && name !== 'InvalidStateError') {
          state.sysexErr = name;
          if (acc) return emit(); // plain MIDI stays as it was
          sysex = false; i--; continue; // no access yet: try plain MIDI
        }
        state.error = name;
        if (state.error !== 'InvalidStateError' || i === 3) break;
        await sleep(600 * (i + 1));
      }
    }
    emit();
  }

  // If the site already has MIDI permission, connect without a tap.
  async function autoConnect() {
    if (!state.supported) return emit();
    if (store.get('pianoMetro')) {
      try {
        const p = await navigator.permissions.query({ name: 'midi', sysex: true });
        if (p.state === 'granted') return connect(true);
      } catch (_) { /* fall back to plain MIDI */ }
    }
    try {
      const p = await navigator.permissions.query({ name: 'midi' });
      if (p.state === 'granted') return connect(false);
    } catch (_) { /* permissions API for midi is not available everywhere */ }
    emit();
  }

  return {
    state: () => ({ ...state }),
    connect,
    autoConnect,
    refresh,
    selectInput(id) { state.inputId = id; store.set('midiIn', id); refresh(); },
    selectOutput(id) { state.outputId = id; store.set('midiOut', id); emit(); },
    ready: () => !!state.inputId,
    // SysEx out to the selected output (Metronome on piano). False when there is no output or no SysEx access.
    sendSysex(bytes) {
      const out = acc && state.sysex && state.outputId && acc.outputs.get(state.outputId);
      if (!out) return false;
      try { out.send(bytes); return true; } catch (_) { return false; }
    },
    // Note off now (a held note of the app's hand cut short, Join hands). Returns false when there is no output.
    sendOff(m) {
      const out = acc && state.outputId && acc.outputs.get(state.outputId);
      if (!out) return false;
      out.send([0x80, m, 0]);
      return true;
    },
    // Note on and off at given performance.now() times (the one clock, 0.64.0): the browser sends each message at its
    // time stamp, so a note the app plays on the piano is not late when the page is busy. False when there is no output.
    sendAt(m, on, off, vel = 70) {
      const out = acc && state.outputId && acc.outputs.get(state.outputId);
      if (!out) return false;
      try { out.send([0x90, m, vel], on); out.send([0x80, m, 0], off); return true; } catch (_) { return false; }
    },
    // A control change at a performance.now() time (CC64, the sustain pedal of a take played back). False when there is no output.
    sendCC(cc, value, at) {
      const out = acc && state.outputId && acc.outputs.get(state.outputId);
      if (!out) return false;
      try { out.send([0xb0, cc, value], at); return true; } catch (_) { return false; }
    },
    // Short note out (test sound, Listen). Returns false when there is no output.
    sendNote(m, ms = 500, vel = 90) {
      const out = acc && state.outputId && acc.outputs.get(state.outputId);
      if (!out) return false;
      out.send([0x90, m, vel]);
      setTimeout(() => out.send([0x80, m, 0]), ms);
      return true;
    },
  };
}
