// The sound files that leave the app (audio stage 5). No DOM, no store.
//   cutSound(bytes, from, to)  the recorder's WebM, cut to the part from..to ms without encoding anything again:
//                              Opus goes into an Ogg file (.ogg, plays in music apps), lossless PCM into a float WAV.
//                              -> { data: [Uint8Array], ext, type } or null when the file is not one of these two
//   wav16(channels, rate)      decoded samples -> a 16 bit WAV, what opens anywhere
// Why not the recorder's own file: it starts up to half a minute before the first note (the spare of Auto), has no
// length written into it, and Android lists a .webm as a video.

/* ---------- reading the WebM of MediaRecorder ---------- */
const MASTER = new Set([0x18538067, 0x1f43b675, 0x1654ae6b, 0xae, 0xa0, 0xe1]); // entered, not skipped
function vint(b, at, keep) {
  const first = b[at];
  if (!first) return null;
  let len = 1;
  while (!(first & (0x80 >> (len - 1)))) len++;
  if (at + len > b.length) return null;
  let v = keep ? first : first & (0xff >> len), all = !keep && v === 0xff >> len;
  for (let i = 1; i < len; i++) { v = v * 256 + b[at + i]; if (b[at + i] !== 255) all = false; }
  return { v, len, unknown: all };
}

// -> { codec, priv, rate, ch, bits, blocks: [Uint8Array] } of the first track; a file cut by a crash ends where it ends
export function readWebm(b) {
  const out = { codec: '', priv: null, rate: 48000, ch: 1, bits: 32, blocks: [] };
  let at = 0;
  const uint = (s, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[s + i]; return v; };
  while (at < b.length) {
    const id = vint(b, at, true);
    if (!id) break;
    const size = vint(b, at + id.len, false);
    if (!size) break;
    const s = at + id.len + size.len;
    if (MASTER.has(id.v)) { at = s; continue; }
    if (size.unknown || s + size.v > b.length) break;
    const n = size.v;
    if (id.v === 0x86) out.codec = String.fromCharCode(...b.subarray(s, s + n));
    else if (id.v === 0x63a2) out.priv = b.slice(s, s + n);
    else if (id.v === 0xb5) out.rate = new DataView(b.buffer, b.byteOffset + s, n)[n === 4 ? 'getFloat32' : 'getFloat64'](0);
    else if (id.v === 0x9f) out.ch = uint(s, n);
    else if (id.v === 0x6264) out.bits = uint(s, n);
    else if (id.v === 0xa3 || id.v === 0xa1) {
      const tr = vint(b, s, false);
      if (!tr) break;
      if (b[s + tr.len + 2] & 0x06) throw new Error('lacing'); // MediaRecorder does not lace
      out.blocks.push(b.subarray(s + tr.len + 3, s + n));
    }
    at = s + n;
  }
  return out;
}

/* ---------- Opus in Ogg ---------- */
// samples at 48 kHz in one packet, from its first byte (RFC 6716, table 2)
export function opusSamples(p) {
  if (!p.length) return 0;
  const cfg = p[0] >> 3;
  const frame = cfg < 12 ? [480, 960, 1920, 2880][cfg & 3] : cfg < 16 ? [480, 960][cfg & 1] : [120, 240, 480, 960][cfg & 3];
  const c = p[0] & 3;
  return frame * (c === 0 ? 1 : c < 3 ? 2 : p[1] & 63);
}

const OGG = new Uint32Array(256).map((_, n) => {
  let c = n << 24;
  for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1;
  return c >>> 0;
});
export function oggCrc(b) {
  let c = 0;
  for (let i = 0; i < b.length; i++) c = ((c << 8) ^ OGG[((c >>> 24) ^ b[i]) & 255]) >>> 0;
  return c;
}
function page(packets, { granule, serial, seq, flags = 0 }) {
  const laces = [];
  for (const p of packets) { for (let n = p.length; n >= 255; n -= 255) laces.push(255); laces.push(p.length % 255); }
  const body = packets.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(27 + laces.length + body), v = new DataView(out.buffer);
  out.set([79, 103, 103, 83, 0, flags]); // "OggS"
  v.setUint32(6, granule % 4294967296, true);
  v.setUint32(10, Math.floor(granule / 4294967296), true);
  v.setUint32(14, serial, true);
  v.setUint32(18, seq, true);
  out[26] = laces.length;
  out.set(laces, 27);
  let at = 27 + laces.length;
  for (const p of packets) { out.set(p, at); at += p.length; }
  v.setUint32(22, oggCrc(out), true);
  return out;
}

const PREROLL = 3840; // 80 ms: what a decoder needs to settle before the first sample that is kept
const PAGE_SAMPLES = 48000; // one page a second

// head: the OpusHead of the recording; packets: all of them; from, to in ms of the heard (decoded) sound
export function oggOpus(head, packets, from = 0, to = Infinity, serial = 0x50494e4f) {
  const skip0 = head[10] | (head[11] << 8), lens = packets.map(opusSamples), total = lens.reduce((a, n) => a + n, 0);
  const a = Math.min(Math.round(from * 48) + skip0, total), z = Math.min(Number.isFinite(to) ? Math.round(to * 48) + skip0 : total, total);
  let i = 0, start = 0; // first packet written and the samples before it
  while (i < packets.length - 1 && start + lens[i] <= a - PREROLL) start += lens[i++];
  const id = head.slice();
  new DataView(id.buffer).setUint16(10, Math.max(0, a - start), true);
  const vendor = new TextEncoder().encode('Piano'), tags = new Uint8Array(8 + 4 + vendor.length + 4);
  tags.set(new TextEncoder().encode('OpusTags'));
  new DataView(tags.buffer).setUint32(8, vendor.length, true);
  tags.set(vendor, 12);
  const out = [page([id], { granule: 0, serial, seq: 0, flags: 2 }), page([tags], { granule: 0, serial, seq: 1 })];
  let seq = 2, held = [], laces = 0, done = 0, onPage = 0;
  const flush = (last) => { out.push(page(held, { granule: last ? Math.max(0, z - start) : done, serial, seq: seq++, flags: last ? 4 : 0 })); held = []; laces = 0; onPage = 0; };
  for (let k = i, pos = start; k < packets.length && pos < z; pos += lens[k], k++) {
    const n = Math.floor(packets[k].length / 255) + 1;
    if (held.length && (laces + n > 255 || onPage >= PAGE_SAMPLES)) flush(false);
    held.push(packets[k]); laces += n; done += lens[k]; onPage += lens[k];
  }
  flush(true);
  return out;
}

/* ---------- WAV ---------- */
export function wavHead(bytes, { rate, ch, bits, float = false }) {
  const b = new Uint8Array(44), v = new DataView(b.buffer), text = (at, t) => [...t].forEach((c, i) => { b[at + i] = c.charCodeAt(0); });
  text(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); text(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, float ? 3 : 1, true); v.setUint16(22, ch, true); v.setUint32(24, rate, true);
  v.setUint32(28, (rate * ch * bits) / 8, true); v.setUint16(32, (ch * bits) / 8, true); v.setUint16(34, bits, true);
  text(36, 'data'); v.setUint32(40, bytes, true);
  return b;
}

export function wav16(channels, rate) {
  const ch = channels.length, n = channels[0].length, pcm = new Int16Array(n * ch);
  for (let c = 0; c < ch; c++) {
    const x = channels[c];
    for (let i = 0; i < n; i++) { const s = x[i] < -1 ? -1 : x[i] > 1 ? 1 : x[i]; pcm[i * ch + c] = Math.round(s * 32767); }
  }
  const body = new Uint8Array(pcm.buffer);
  return [wavHead(body.length, { rate, ch, bits: 16 }), body];
}

export function cutSound(bytes, from = 0, to = Infinity) {
  let w;
  try { w = readWebm(bytes); } catch (_) { return null; }
  if (!w.blocks.length) return null;
  if (w.codec === 'A_OPUS' && w.priv && w.priv.length >= 19) return { data: oggOpus(w.priv, w.blocks, from, to), ext: 'ogg', type: 'audio/ogg' };
  const bits = w.bits || 32, frame = (w.ch * bits) / 8;
  if (w.codec.startsWith('A_PCM/FLOAT') && bits === 32) {
    let pos = 0;
    const a = Math.round((from / 1000) * w.rate) * frame, z = Number.isFinite(to) ? Math.round((to / 1000) * w.rate) * frame : Infinity, data = [];
    for (const p of w.blocks) {
      const s = Math.max(0, a - pos), e = Math.min(p.length, z - pos);
      if (e > s) data.push(p.subarray(s, e));
      pos += p.length;
    }
    const size = data.reduce((n, p) => n + p.length, 0);
    return size ? { data: [wavHead(size, { rate: w.rate, ch: w.ch, bits: 32, float: true }), ...data], ext: 'wav', type: 'audio/wav' } : null;
  }
  return null;
}
