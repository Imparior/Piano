// Roland pianos over MIDI SysEx (0.13.0, trial): messages to switch the piano's own metronome on and off and set its tempo and beat.
// Pure: builds and reads byte arrays, no MIDI ports, no clock.
//
// Facts and sources:
// - Roland's FP-10 MIDI implementation (LX_HP_KF-10_GP_DP_RP102_FP-10_MIDI_Imple_eng04_W.pdf) marks System Real Time Clock and
//   Commands as not transmitted and not recognized: the piano has no MIDI clock, so the app cannot follow its metronome by MIDI.
//   The same document gives the Identity Reply of the FP-10: F0 7E 10 06 02 41 19 03 00 00 10 01 00 00 F7.
// - The metronome messages are not in Roland's documents. They are the Roland Piano App protocol as read from its traffic with an
//   FP-30 by github.com/bluebrother/fp30remote (tested on the FP-30 only; the FP-10 uses the same app). Format: DT1 (12H) write,
//   RQ1 (11H) read, device 10H, 4-byte model ID 00 00 00 28H, 4-byte addresses, Roland checksum. Not checked on an FP-10.
//   01000306 = 01        remote control on (the piano accepts DT1 from the app)
//   01000300 = 00 01     the piano reports its own changes as DT1
//   0100010F (read)      metronome status, 0 off / 1 on (inside the block 01000100, 40H bytes, as the app reads it)
//   01000108 (read)      metronome tempo now, 2 bytes of 7 bits
//   01000309 (write)     metronome tempo, 2 bytes of 7 bits, 10-500
//   01000509 = 00        metronome on/off toggle: every write flips it, whatever the value
//   0100021F (rw)        beat: 0 = 0/4 (no accent), 1 = 2/4, 2 = 3/4, 3 = 4/4, 4 = 5/4, 5 = 6/4

export const RADDR = {
  REMOTE: 0x01000306,
  NOTIFY: 0x01000300,
  STATUS: 0x01000100, // block read at start; metronome status and tempo are inside
  METRO_ON: 0x0100010f,
  METRO_BPM: 0x01000108,
  TEMPO: 0x01000309,
  TOGGLE: 0x01000509,
  BEAT: 0x0100021f,
};
export const STATUS_SIZE = 0x40;
const HEAD = [0xf0, 0x41, 0x10, 0x00, 0x00, 0x00, 0x28];
export const IDENTITY_REQUEST = [0xf0, 0x7e, 0x10, 0x06, 0x01, 0xf7];

// Roland checksum over address + data: the low 7 bits of address + data + checksum add up to 0.
export const rolandSum = (bytes) => (0x80 - (bytes.reduce((a, b) => a + b, 0) % 0x80)) & 0x7f;
// Addresses are written as 0xAABBCCDD, one 7-bit value per byte. lin/unlin convert to a plain number so offsets carry correctly.
const lin = (a) => ((a >>> 24) & 0x7f) * 0x200000 + ((a >>> 16) & 0x7f) * 0x4000 + ((a >>> 8) & 0x7f) * 0x80 + (a & 0x7f);
const bytes4 = (n) => [Math.floor(n / 0x200000) & 0x7f, Math.floor(n / 0x4000) & 0x7f, Math.floor(n / 0x80) & 0x7f, n & 0x7f];
const addr4 = (a) => bytes4(lin(a));
const fromBytes = (b) => ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;

export function dt1(addr, data) {
  const body = [...addr4(addr), ...data.map((x) => x & 0x7f)];
  return [...HEAD, 0x12, ...body, rolandSum(body), 0xf7];
}
export function rq1(addr, size) {
  const body = [...addr4(addr), ...bytes4(size)];
  return [...HEAD, 0x11, ...body, rolandSum(body), 0xf7];
}

export const tempoData = (bpm) => { const v = Math.max(10, Math.min(500, Math.round(bpm))); return [(v >> 7) & 0x7f, v & 0x7f]; };
// beats per bar -> the piano's beat setting; anything it does not have plays without an accent (0/4)
export const beatData = (perBar) => [{ 2: 1, 3: 2, 4: 3, 5: 4, 6: 5 }[perBar] || 0];
export const metroToggle = () => dt1(RADDR.TOGGLE, [0]); // flips on/off: the caller tracks the state
export const rolandHello = () => [dt1(RADDR.REMOTE, [1]), dt1(RADDR.NOTIFY, [0, 1])];
export const readStatus = () => rq1(RADDR.STATUS, STATUS_SIZE);

// Models of the LX / HP family (device family 19 03), by the byte after the family number in the Identity Reply.
const FAMILY_1903 = { 0x00: 'LX-17', 0x01: 'LX-7', 0x02: 'HP605', 0x03: 'HP603', 0x08: 'KF-10', 0x09: 'GP607', 0x0a: 'DP603', 0x0c: 'RP102', 0x0d: 'HP601', 0x10: 'FP-10' };

// Reads one incoming SysEx message.
//   { type: 'id', roland, name }                Identity Reply
//   { type: 'dt1', addr, data, ok }             Roland data set (ok = checksum right)
//   null                                        anything else
export function parseSysex(msg) {
  const d = Array.from(msg || []);
  if (d.length < 6 || d[0] !== 0xf0 || d[d.length - 1] !== 0xf7) return null;
  if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x02) {
    const roland = d[5] === 0x41;
    const name = !roland ? '' : d[6] === 0x19 && d[7] === 0x03 ? FAMILY_1903[d[10]] || 'Roland piano' : d[6] === 0x42 && d[7] === 0x00 ? 'FP-30' : 'Roland piano';
    return { type: 'id', roland, name };
  }
  if (d.length >= 14 && HEAD.every((x, i) => d[i] === x) && d[7] === 0x12) {
    const addr = fromBytes(d.slice(8, 12)), data = d.slice(12, -2);
    return { type: 'dt1', addr, data, ok: rolandSum(d.slice(8, -2)) === d[d.length - 2] };
  }
  return null;
}

// What a DT1 says about the metronome: { on?: boolean, bpm?: number }. A block that does not cover an address leaves it out.
export function metroFields(p) {
  const out = {};
  if (!p || p.type !== 'dt1' || !p.ok) return out;
  const at = (a) => { const i = lin(a) - lin(p.addr); return i >= 0 && i < p.data.length ? i : -1; };
  const on = at(RADDR.METRO_ON);
  if (on >= 0) out.on = p.data[on] !== 0;
  const b = at(RADDR.METRO_BPM);
  if (b >= 0 && b + 1 < p.data.length) out.bpm = p.data[b] * 128 + p.data[b + 1];
  return out;
}

// The beat of the piano's metronome nearest to t, for a note that sits `frac` of a beat after a beat (0 = on the beat).
// g0 = when the first click is heard, on the same clock as the notes the piano sends; bm = ms per beat.
export function gridSnap(t, g0, bm, frac = 0) {
  const k = Math.round((t - g0) / bm - frac);
  return g0 + (k + frac) * bm;
}
