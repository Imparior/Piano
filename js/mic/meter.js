// AudioWorklet of the microphone probe: peaks, clipping and energy of the raw signal, about 20 messages a second.
class Meter extends AudioWorkletProcessor {
  constructor() { super(); this.reset(); }
  reset() { this.b = { ch: 0, n: 0, peakL: 0, peakR: 0, clip: 0, sqL: 0, sqR: 0, sqDiff: 0 }; }
  process(inputs) {
    const input = inputs[0];
    if (!input || !input.length) return true;
    const L = input[0], R = input[1] || input[0], b = this.b;
    b.ch = Math.max(b.ch, input.length);
    for (let i = 0; i < L.length; i++) {
      const l = L[i], r = R[i], al = Math.abs(l), ar = Math.abs(r);
      if (al > b.peakL) b.peakL = al;
      if (ar > b.peakR) b.peakR = ar;
      if (al >= 0.999 || ar >= 0.999) b.clip++;
      b.sqL += l * l; b.sqR += r * r; b.sqDiff += (l - r) * (l - r);
    }
    b.n += L.length;
    if (b.n >= sampleRate / 20) { this.port.postMessage({ ...b, at: currentTime }); this.reset(); }
    return true;
  }
}
registerProcessor('mic-meter', Meter);
