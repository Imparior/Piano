// Web MIDI input/output. No DOM. Calls back on notes and on state changes.
// Works on Chrome/Edge (Android, Windows) and on iPad MIDI browsers (MIDIWeb Browser). Safari/Chrome on iOS have no Web MIDI.

export function createMidi({ onNote, onChange, onLog, store }) {
  const state = {
    supported: typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function',
    access: false,
    error: '',
    inputs: [],
    outputs: [],
    inputId: store.get('midiIn'),
    outputId: store.get('midiOut'),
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
    const [st, a, b] = e.data;
    const cmd = st & 0xf0;
    // lag: how long the event took to reach the page (receive time - the event's own time stamp); raw, for the stats
    if (cmd === 0x90 && b > 0) onNote({ midi: a, on: true, vel: b, t: when(e), src: 'midi', lag: performance.now() - e.timeStamp });
    else if (cmd === 0x80 || (cmd === 0x90 && b === 0)) onNote({ midi: a, on: false, vel: b, t: when(e), src: 'midi' });
    else if (cmd === 0xb0 && a === 64) onLog('Pedal ' + (b >= 64 ? 'down' : 'up'));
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
  function connect() {
    if (!state.supported) return Promise.resolve();
    if (!connecting) connecting = doConnect().finally(() => { connecting = null; });
    return connecting;
  }
  async function doConnect() {
    for (let i = 0; i < 4; i++) {
      try {
        if (typeof document !== 'undefined' && document.hidden) await new Promise((r) => document.addEventListener('visibilitychange', r, { once: true }));
        acc = await navigator.requestMIDIAccess({ sysex: false });
        state.access = true;
        state.error = '';
        acc.onstatechange = (e) => {
          const p = e.port;
          onLog((p.state === 'connected' ? 'Connected: ' : 'Disconnected: ') + p.name + ' (' + p.type + ')');
          refresh();
        };
        refresh();
        return;
      } catch (err) {
        state.error = (err && err.name) || 'Error';
        if (state.error !== 'InvalidStateError' || i === 3) break;
        await sleep(600 * (i + 1));
      }
    }
    emit();
  }

  // If the site already has MIDI permission, connect without a tap.
  async function autoConnect() {
    if (!state.supported) return emit();
    try {
      const p = await navigator.permissions.query({ name: 'midi' });
      if (p.state === 'granted') return connect();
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
