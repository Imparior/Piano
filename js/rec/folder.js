// The phone folder (audio stage 5): a folder he picks once; every kept recording is written into it, and a sync app on
// the phone takes it to the NAS. The app only writes there, it never reads or deletes what is in the folder.
// The handle is kept in its own small database, so the recordings database stays as it was.

const DB = 'piano.folder';
export const canFolder = () => typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';

const kv = (mode, f) => new Promise((ok, no) => {
  const q = indexedDB.open(DB, 1);
  q.onupgradeneeded = () => q.result.createObjectStore('kv');
  q.onerror = () => no(q.error);
  q.onsuccess = () => {
    const db = q.result, x = db.transaction('kv', mode), r = f(x.objectStore('kv'));
    x.oncomplete = () => { db.close(); ok(r.result); };
    x.onerror = x.onabort = () => { db.close(); no(x.error); };
  };
});

// -> { handle, id } | null. id changes with every pick: what was copied into an earlier folder is copied again.
export const savedFolder = () => kv('readonly', (s) => s.get('dir')).then((v) => v || null, () => null);
export const forgetFolder = () => kv('readwrite', (s) => s.delete('dir'));

// Needs a tap. -> { handle, id } | null when he closes the picker
export async function pickFolder() {
  let handle;
  try { handle = await window.showDirectoryPicker({ id: 'piano-rec', mode: 'readwrite', startIn: 'music' }); } catch (e) { if (e.name === 'AbortError') return null; throw e; }
  const v = { handle, id: Math.random().toString(36).slice(2, 8) };
  await kv('readwrite', (s) => s.put(v, 'dir')).catch(() => {}); // a handle that cannot be kept still serves until the app closes
  return v;
}

// 'granted' | 'prompt' | 'denied'
export const folderState = async (h) => (h.queryPermission ? h.queryPermission({ mode: 'readwrite' }) : 'granted');
export const askFolder = async (h) => (h.requestPermission ? h.requestPermission({ mode: 'readwrite' }) : 'granted'); // needs a tap

const has = async (dir, name) => {
  try { await dir.getFileHandle(name); return true; } catch (e) { if (e.name === 'NotFoundError') return false; return true; }
};
// Writes one file, never over another: name.ext, name_2.ext, ... -> the name used
export async function writeFile(dir, base, ext, blob) {
  let name = `${base}.${ext}`;
  for (let i = 2; i < 100 && (await has(dir, name)); i++) name = `${base}_${i}.${ext}`;
  const file = await dir.getFileHandle(name, { create: true });
  const w = await file.createWritable();
  try { await w.write(blob); await w.close(); } catch (e) {
    await w.abort().catch(() => {});
    await dir.removeEntry(name).catch(() => {}); // the empty file this call made
    throw e;
  }
  return name;
}
