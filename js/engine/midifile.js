// Standard MIDI File (SMF) reader. Small and dependency free: formats 0 and 1, PPQ timing, running status.
// parseMidi(bytes) -> {
//   format, ppq, endTick,
//   tracks:   [{ index, name, channels: [ch..], notes: [{ m, ch, tick, dur, vel }] }]   notes sorted by tick
//   tempos:   [{ tick, us }]          microseconds per quarter note, sorted; default 500000 (120 bpm) when absent
//   timeSigs: [{ tick, num, den }]    sorted; default 4/4 when absent
// }
// Throws Error('...') with a short reason when the file is not a usable MIDI file.

export function parseMidi(input) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  let p = 0;
  const need = (n) => { if (p + n > b.length) throw new Error('File ends too early'); };
  const u8 = () => { need(1); return b[p++]; };
  const u16 = () => { need(2); const v = (b[p] << 8) | b[p + 1]; p += 2; return v; };
  const u32 = () => { need(4); const v = ((b[p] << 24) >>> 0) + (b[p + 1] << 16) + (b[p + 2] << 8) + b[p + 3]; p += 4; return v; };
  const str = (n) => { need(n); let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(b[p + i]); p += n; return s; };
  const vlq = () => { let v = 0; for (let i = 0; i < 4; i++) { const c = u8(); v = (v << 7) | (c & 0x7f); if (!(c & 0x80)) return v; } throw new Error('Bad length value'); };

  // Some files carry a RIFF (RMID) wrapper; skip to MThd.
  if (str(4) !== 'MThd') {
    p = 0;
    let i = -1;
    for (let k = 0; k + 4 <= Math.min(b.length, 4096); k++) if (b[k] === 0x4d && b[k + 1] === 0x54 && b[k + 2] === 0x68 && b[k + 3] === 0x64) { i = k; break; }
    if (i < 0) throw new Error('Not a MIDI file');
    p = i + 4;
  }
  const hlen = u32();
  const hstart = p;
  const format = u16();
  const ntrks = u16();
  const div = u16();
  p = hstart + hlen;
  if (div & 0x8000) throw new Error('SMPTE timing is not supported');
  if (format > 1) throw new Error('MIDI format 2 is not supported');
  const ppq = div || 480;

  const tracks = [];
  const tempos = [];
  const timeSigs = [];
  const pedal = []; // sustain pedal (CC64) of every track: { tick, down }
  let endTick = 0;

  for (let ti = 0; ti < ntrks && p + 8 <= b.length; ti++) {
    const id = str(4);
    const len = u32();
    const end = Math.min(b.length, p + len);
    if (id !== 'MTrk') { p = end; ti--; continue; }
    let tick = 0, status = 0, name = '';
    const open = new Map(); // ch*128+m -> [{tick, vel}]
    const notes = [];
    const chans = new Set();
    const close = (key, t) => {
      const q = open.get(key);
      if (!q || !q.length) return;
      const o = q.shift();
      notes.push({ m: key & 127, ch: key >> 7, tick: o.tick, dur: Math.max(1, t - o.tick), vel: o.vel });
    };
    while (p < end) {
      tick += vlq();
      let st = b[p];
      if (st & 0x80) { p++; if (st < 0xf0) status = st; } else { if (!status) throw new Error('Bad running status'); st = status; }
      if (st === 0xff) {
        const type = u8();
        const l = vlq();
        const d = p;
        if (type === 0x03 && !name) name = str(l).replace(/\0/g, '').trim(); else p += l;
        if (type === 0x51 && l >= 3) tempos.push({ tick, us: (b[d] << 16) | (b[d + 1] << 8) | b[d + 2] });
        if (type === 0x58 && l >= 2) timeSigs.push({ tick, num: b[d], den: 2 ** b[d + 1] });
        p = d + l;
        if (type === 0x2f) break;
        continue;
      }
      if (st === 0xf0 || st === 0xf7) { p += vlq(); continue; }
      const cmd = st & 0xf0, ch = st & 0x0f;
      const a = u8();
      const v = cmd === 0xc0 || cmd === 0xd0 ? 0 : u8();
      if (cmd === 0xb0 && a === 64) pedal.push({ tick, down: v >= 64 });
      if (cmd === 0x90 && v > 0) {
        const key = ch * 128 + a;
        if (!open.has(key)) open.set(key, []);
        open.get(key).push({ tick, vel: v });
        chans.add(ch);
      } else if (cmd === 0x80 || (cmd === 0x90 && v === 0)) {
        close(ch * 128 + a, tick);
      }
    }
    p = end;
    for (const key of open.keys()) while (open.get(key).length) close(key, tick);
    notes.sort((x, y) => x.tick - y.tick || x.m - y.m);
    endTick = notes.reduce((a, n) => Math.max(a, n.tick + n.dur), Math.max(endTick, tick));
    tracks.push({ index: tracks.length, name, channels: [...chans].sort((x, y) => x - y), notes });
  }
  if (!tracks.length) throw new Error('No tracks found');
  const byTick = (x, y) => x.tick - y.tick;
  if (!tempos.length || tempos[0].tick > 0) tempos.unshift({ tick: 0, us: 500000 });
  if (!timeSigs.length || timeSigs[0].tick > 0) timeSigs.unshift({ tick: 0, num: 4, den: 4 });
  tempos.sort(byTick);
  timeSigs.sort(byTick);
  pedal.sort((a, b) => a.tick - b.tick || a.down - b.down); // a lift and a press on one tick: the lift first
  return { format, ppq, endTick, tracks, tempos: dedupe(tempos), timeSigs: dedupe(timeSigs), pedal };
}

// Same tick twice: the later event wins.
function dedupe(arr) {
  const out = [];
  for (const e of arr) { if (out.length && out[out.length - 1].tick === e.tick) out[out.length - 1] = e; else out.push(e); }
  return out;
}

// Minimal writer (format 1, one track per entry), used by tests and to export a song as .mid.
// tracks: [{ name, ch, notes: [{ m, tick, dur, vel }] }]; tempos/timeSigs as in parseMidi, put in the first track.
export function writeMidi({ ppq = 480, tracks, tempos = [{ tick: 0, us: 500000 }], timeSigs = [{ tick: 0, num: 4, den: 4 }] }) {
  const out = [];
  const push32 = (a, v) => a.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  const vlq = (a, v) => { const s = [v & 127]; while ((v >>= 7)) s.unshift((v & 127) | 128); a.push(...s); };
  const chunk = (id, data) => { for (const c of id) out.push(c.charCodeAt(0)); push32(out, data.length); out.push(...data); };
  const hdr = [0, 1, (tracks.length + 1) >> 8, (tracks.length + 1) & 255, ppq >> 8, ppq & 255];
  chunk('MThd', hdr);
  const track = (events) => {
    events.sort((x, y) => x.tick - y.tick || x.o - y.o);
    const d = [];
    let last = 0;
    for (const e of events) { vlq(d, e.tick - last); last = e.tick; d.push(...e.bytes); }
    vlq(d, 0); d.push(0xff, 0x2f, 0);
    return d;
  };
  const meta = [];
  for (const t of tempos) meta.push({ tick: t.tick, o: 0, bytes: [0xff, 0x51, 3, (t.us >> 16) & 255, (t.us >> 8) & 255, t.us & 255] });
  for (const s of timeSigs) meta.push({ tick: s.tick, o: 0, bytes: [0xff, 0x58, 4, s.num, Math.log2(s.den), 24, 8] });
  chunk('MTrk', track(meta));
  for (const t of tracks) {
    const ev = [];
    const nm = [...(t.name || '')].map((c) => c.charCodeAt(0) & 127);
    if (nm.length) ev.push({ tick: 0, o: 0, bytes: [0xff, 0x03, nm.length, ...nm] });
    const ch = t.ch || 0;
    for (const n of t.notes) {
      ev.push({ tick: n.tick, o: 2, bytes: [0x90 | ch, n.m, n.vel || 80] });
      ev.push({ tick: n.tick + n.dur, o: 1, bytes: [0x80 | ch, n.m, 0] });
    }
    for (const c of t.cc || []) ev.push({ tick: c.tick, o: 1.5, bytes: [0xb0 | ch, c.c, c.v] }); // controllers (64 = sustain pedal)
    chunk('MTrk', track(ev));
  }
  return new Uint8Array(out);
}
