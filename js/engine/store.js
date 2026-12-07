// Progress data: schema, localStorage, backup (JSON text) and merge. Pure except load/save, which take a Storage.
// data = { v: 1, items: { [itemKey]: stat }, rounds: [{ t, kind, n, ok, med }] }   (stat: see adaptive.js)
// Each browser (MIDI browser on iPad, Chrome on Fold) keeps its own copy; backup + merge moves progress across.

export const SCHEMA = 1;
export const STORAGE_KEY = 'piano.data.v1';
const KEY_RE = /^(note|int|chord):[^:]+(:[^:]+){0,2}$/;
const MAX_ROUNDS = 300;

export function emptyData() {
  return { v: SCHEMA, items: {}, rounds: [] };
}

export function validBackup(o) {
  return !!o && o.v === SCHEMA && typeof o.items === 'object' && o.items !== null && !Array.isArray(o.items) &&
    (o.rounds === undefined || Array.isArray(o.rounds));
}

const num = (x) => (Number.isFinite(x) ? x : 0);
// Keep only known keys and numeric fields; drops junk and anything like "__proto__".
function clean(o) {
  const data = emptyData();
  for (const [k, s] of Object.entries(o.items)) {
    if (!KEY_RE.test(k) || !s || typeof s !== 'object') continue;
    const conf = {};
    for (const [c, n] of Object.entries(s.conf || {})) if (/^\d+$/.test(c) && num(n) > 0) conf[c] = num(n);
    data.items[k] = {
      n: num(s.n), first: num(s.first), err: num(s.err), hints: num(s.hints), streak: num(s.streak),
      avg: num(s.avg), last: num(s.last), box: Math.max(0, Math.min(4, num(s.box))), conf,
    };
  }
  for (const r of o.rounds || []) if (r && Number.isFinite(r.t)) data.rounds.push(r);
  return data;
}

// Merge a backup into local data. Per item the record with the later `last` wins; rounds are united by timestamp.
// Never deletes anything from `local`. Returns { data, added, updated, kept }.
export function mergeData(local, incoming) {
  const inc = clean(incoming);
  const data = { v: SCHEMA, items: { ...local.items }, rounds: [...(local.rounds || [])] };
  let added = 0, updated = 0, kept = 0;
  for (const [k, s] of Object.entries(inc.items)) {
    const cur = data.items[k];
    if (!cur) { data.items[k] = s; added++; }
    else if ((s.last || 0) > (cur.last || 0)) { data.items[k] = s; updated++; }
    else kept++;
  }
  const have = new Set(data.rounds.map((r) => r.t));
  for (const r of inc.rounds) if (!have.has(r.t)) data.rounds.push(r);
  data.rounds.sort((a, b) => a.t - b.t);
  data.rounds = data.rounds.slice(-MAX_ROUNDS);
  return { data, added, updated, kept };
}

// Backup text for "Copy JSON".
export const toBackup = (data) => JSON.stringify(data);

// Pasted text -> clean data, or null if it is not a backup.
export function parseBackup(text) {
  try {
    const o = JSON.parse(text);
    return validBackup(o) ? clean(o) : null;
  } catch {
    return null;
  }
}

// storage = window.localStorage (or any object with getItem/setItem). Never throws.
export function loadData(storage) {
  try {
    return parseBackup(storage.getItem(STORAGE_KEY)) || emptyData();
  } catch {
    return emptyData();
  }
}

export function saveData(storage, data) {
  try {
    if (data.rounds.length > MAX_ROUNDS) data.rounds = data.rounds.slice(-MAX_ROUNDS);
    storage.setItem(STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false; // quota or private mode: the session still works, progress is not kept
  }
}
