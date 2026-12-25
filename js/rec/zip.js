// A ZIP without compression (the sound is compressed already): what Android, the NAS and any computer open. No DOM.
//   zip([{ name, data: Uint8Array | Blob | string }], date) -> Promise<Blob>

const TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(bytes, crc = 0) {
  let c = (crc ^ 0xffffffff) >>> 0;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const bytesOf = async (d) => (typeof d === 'string' ? new TextEncoder().encode(d) : d instanceof Uint8Array ? d : new Uint8Array(await d.arrayBuffer()));

function record(size, fill) {
  const b = new Uint8Array(size), v = new DataView(b.buffer);
  let at = 0;
  fill({ u16: (x) => { v.setUint16(at, x, true); at += 2; }, u32: (x) => { v.setUint32(at, x >>> 0, true); at += 4; }, raw: (x) => { b.set(x, at); at += x.length; } });
  return b;
}

export async function zip(files, date = new Date()) {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const out = [], dir = [];
  let at = 0;
  for (const f of files) {
    const data = await bytesOf(f.data), name = new TextEncoder().encode(f.name), crc = crc32(data);
    // version 2.0, flag 0x800 = names are UTF-8, method 0 = stored
    const common = (w) => { w.u16(20); w.u16(0x800); w.u16(0); w.u16(time); w.u16(day); w.u32(crc); w.u32(data.length); w.u32(data.length); w.u16(name.length); };
    const head = record(30 + name.length, (w) => { w.u32(0x04034b50); common(w); w.u16(0); w.raw(name); });
    dir.push(record(46 + name.length, (w) => { w.u32(0x02014b50); w.u16(20); common(w); w.u16(0); w.u16(0); w.u16(0); w.u16(0); w.u32(0); w.u32(at); w.raw(name); }));
    out.push(head, data);
    at += head.length + data.length;
  }
  const size = dir.reduce((a, d) => a + d.length, 0);
  const end = record(22, (w) => { w.u32(0x06054b50); w.u16(0); w.u16(0); w.u16(files.length); w.u16(files.length); w.u32(size); w.u32(at); w.u16(0); });
  return new Blob([...out, ...dir, end], { type: 'application/zip' });
}
