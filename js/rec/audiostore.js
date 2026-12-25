// Sound recordings on this device (audio stage 3): their own IndexedDB database, apart from the attempt archive, the
// backups, the exports and the GitHub sync: none of them reads it, so sound never leaves the phone by itself.
//
// Database piano.audio v1:
//   recs    one row per recording, key id: { id, t, state, name, mode, mime, kbps, set, ms, bytes, n, why, ev, ... }
//           state 'rec' = being recorded now, or cut off by a crash; 'ok' = closed
//   chunks  the pieces of the file, key [id, seq]: { id, seq, t, buf, ev }
//           t = ms from the start of the file to the end of the piece; ev = the piano keys played meanwhile
//
// Every piece is on the disk (durability strict) before the next one comes, so a crash costs only the last seconds.
//   openAudio(indexedDB) -> store | null        memoryAudio() -> the same over Maps (tests)
//   begin(row)  chunk(id, seq, { t, buf, ev })  seal(id, fields) -> the closed row, or null when no sound was stored
//   list()  get(id)  patch(id, fields)  del(id)  blob(id, until) -> Blob | null (until = only the pieces up to this ms: the start of a file decodes alone)

export const AUDIO_DB = 'piano.audio';

// The closed row from its pieces. The length never claims more than what is really stored.
export function sealed(row, sum, fields = {}) {
  const ms = Math.max(0, Math.round(Math.min(fields.ms ?? Infinity, sum.t)));
  return { ...row, ...fields, state: 'ok', ms, fileMs: Math.round(sum.t), n: sum.n, bytes: sum.bytes, ev: sum.ev.filter((e) => e[0] <= ms) };
}
const add = (sum, c) => { sum.n++; sum.bytes += c.buf.byteLength; sum.t = Math.max(sum.t, c.t); for (const e of c.ev || []) sum.ev.push(e); return sum; };
const none = () => ({ n: 0, bytes: 0, t: 0, ev: [] });

const req = (q) => new Promise((ok, no) => { q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });

export function openAudio(idb = globalThis.indexedDB) {
  if (!idb) return Promise.resolve(null);
  return new Promise((res) => {
    let q;
    try { q = idb.open(AUDIO_DB, 1); } catch (_) { res(null); return; }
    q.onupgradeneeded = () => { q.result.createObjectStore('recs', { keyPath: 'id' }); q.result.createObjectStore('chunks', { keyPath: ['id', 'seq'] }); };
    q.onerror = () => res(null);
    q.onsuccess = () => {
      const db = q.result;
      db.onversionchange = () => db.close();
      // f gets the two stores; what it returns is the answer, given only when the transaction is on the disk
      const tx = (mode, f) => new Promise((ok, no) => {
        const x = db.transaction(['recs', 'chunks'], mode, { durability: mode === 'readwrite' ? 'strict' : 'default' });
        let out;
        x.oncomplete = () => ok(out);
        x.onabort = () => no(x.error || new Error('aborted'));
        Promise.resolve(f(x.objectStore('recs'), x.objectStore('chunks'))).then((v) => { out = v; }, (e) => { try { x.abort(); } catch (_) { /* over already */ } no(e); });
      });
      const range = (id) => IDBKeyRange.bound([id, 0], [id, Infinity]);
      const each = (store, id, f) => new Promise((ok, no) => {
        const c = store.openCursor(range(id));
        c.onerror = () => no(c.error);
        c.onsuccess = () => { if (!c.result) { ok(); return; } f(c.result.value); c.result.continue(); };
      });
      res({
        begin: (row) => tx('readwrite', (r) => req(r.put(row))),
        chunk: (id, seq, c) => tx('readwrite', (r, k) => req(k.put({ id, seq, ...c }))),
        seal: (id, fields) => tx('readwrite', async (r, k) => {
          const row = await req(r.get(id));
          if (!row) return null;
          const sum = none();
          await each(k, id, (c) => add(sum, c));
          if (!sum.n) { await req(r.delete(id)); return null; }
          const out = sealed(row, sum, fields);
          await req(r.put(out));
          return out;
        }),
        list: () => tx('readonly', (r) => req(r.getAll())),
        get: (id) => tx('readonly', (r) => req(r.get(id))),
        patch: (id, fields) => tx('readwrite', async (r) => { const row = await req(r.get(id)); if (row) await req(r.put({ ...row, ...fields })); return row ? { ...row, ...fields } : null; }),
        del: (id) => tx('readwrite', async (r, k) => { await req(k.delete(range(id))); await req(r.delete(id)); }),
        blob: async (id, until = Infinity) => {
          const parts = [];
          const row = await tx('readonly', async (r, k) => { const x = await req(r.get(id)); await each(k, id, (c) => { if (c.t <= until || !parts.length) parts.push(c.buf); }); return x; });
          return row && parts.length ? new Blob(parts, { type: row.mime }) : null;
        },
      });
    };
  });
}

export function memoryAudio() {
  const recs = new Map(), chunks = new Map();
  const of = (id) => [...(chunks.get(id) || new Map()).entries()].sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  return {
    async begin(row) { recs.set(row.id, { ...row }); },
    async chunk(id, seq, c) { if (!chunks.has(id)) chunks.set(id, new Map()); chunks.get(id).set(seq, c); },
    async seal(id, fields) {
      const row = recs.get(id), list = of(id);
      if (!row) return null;
      if (!list.length) { recs.delete(id); return null; }
      const out = sealed(row, list.reduce(add, none()), fields);
      recs.set(id, out);
      return out;
    },
    async list() { return [...recs.values()]; },
    async get(id) { return recs.get(id); },
    async patch(id, fields) { const r = recs.get(id); if (r) recs.set(id, { ...r, ...fields }); return r ? recs.get(id) : null; },
    async del(id) { recs.delete(id); chunks.delete(id); },
    async blob(id, until = Infinity) { const r = recs.get(id), l = of(id).filter((c, i) => !i || c.t <= until); return r && l.length ? new Blob(l.map((c) => c.buf), { type: r.mime }) : null; },
  };
}
