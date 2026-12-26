// Backup to a private GitHub repository (plan "Guided learning", track S1; Viktor 2026-12-16 "Как советуешь": a token
// for the one private repository Imparior/Piano-Data, typed once per device, no server).
//
// The device stays the source of truth and saves at once, as before. GitHub is a copy, never a live database: a sync
// reads what other devices wrote, merges it in by id with the merge code a Restore uses, then writes this device's own
// files in one commit. Every device writes only its own files, so two devices never write the same path; a commit that
// lost the race (the branch moved) is simply made again on top.
//
// Layout of the repository (append only per device; <dev> = device id, days in the device's local time):
//   devices/<dev>.json                        name, app version, first and last sync, counts
//   state/<dev>/data.json                     notes, drills, skills, sittings, lessons (localStorage piano.data.v1)
//   state/<dev>/progress.json                 song progress (piano.songs.v1)
//   state/<dev>/songs.json                    imported songs (piano.songs.lib)
//   state/<dev>/fingers.json                  own fingering (piano.fingers.v1)
//   state/<dev>/pedal.json                    own pedal places per bar (piano.pedal.v1)
//   state/<dev>/settings.json                 settings (piano.settings)
//   errors/<dev>.json                         the error diary (piano.errors); written only, never merged
//   attempts/YYYY/MM/<dev>-DD.jsonl           song tries played on this device, raw keys, one JSON per line
//   drills/YYYY/MM/<dev>-DD.jsonl             drill and lesson answers given on this device, one JSON per line
//   snapshots/YYYY/MM/YYYY-MM-DD-<dev>.json   full copy in the backup file format (Restore reads it), weekly
//   recordings/<dev>.md, recordings/<dev>/*.md  a text of each sound recording (rec/repotext.js), no sound; written
//                                             only, never merged
//
//   gitBlobSha(text)             -> Promise<sha>   the sha GitHub gives the same text (so unchanged files are not sent)
//   ghRepo({ token, repo, branch, fetch })        the few REST calls a sync needs (Git Data API: one commit per sync)
//   syncOnce(ctx)                -> Promise<result>  pull + merge, then push; see ctx below
//   SyncError.kind               auth | access | offline | conflict | limit | server | bad

import { attemptId } from './attempts.js';
import { recDir, recIndex, recIndexPath } from '../rec/repotext.js';

export const SYNC_REPO = 'Imparior/Piano-Data';
export const SYNC_BRANCH = 'main';
export const SYNC_STATE_KEY = 'piano.sync'; // localStorage: device, seen shas, last results (no secret in it)
export const SYNC_TOKEN_KV = 'piano.sync.token'; // IndexedDB kv of the archive: the key, on this device only
export const SYNC_FOREIGN_KV = 'piano.sync.fatt'; // IndexedDB kv: ids of song tries pulled from other devices
export const SYNC_PUSHED_KV = 'piano.sync.patt'; // IndexedDB kv: ids of song tries this device has written to its day files
export const SYNC_FDRILL_KV = 'piano.sync.fdrills'; // IndexedDB kv: drill answers (t|key) pulled from other devices
export const SNAPSHOT_DAYS = 7;
export const STATE_FILES = ['data', 'progress', 'songs', 'fingers', 'pedal', 'settings'];
// A link that opens GitHub's form for a new fine-grained token with the name, owner, a year and Contents read/write
// filled in (GitHub template URLs, 2025); the repository is picked there: Only select repositories > Piano-Data.
export const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new?name=Piano%20backup&description=Piano%20app%20backup%20to%20Piano-Data&target_name=Imparior&expires_in=365&contents=write';

export class SyncError extends Error {
  constructor(kind, msg, status = 0) { super(msg); this.kind = kind; this.status = status; }
}

/* ---------- small helpers ---------- */
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export async function gitBlobSha(text) {
  const body = enc.encode(text), head = enc.encode('blob ' + body.length + '\0');
  const all = new Uint8Array(head.length + body.length);
  all.set(head, 0); all.set(body, head.length);
  return hex(await globalThis.crypto.subtle.digest('SHA-1', all));
}
const pad = (n) => String(n).padStart(2, '0');
// The device's local calendar day of a time: '2026-12-16'
export const syncDay = (t, tzMin = null) => {
  const d = new Date(t - (tzMin == null ? 0 : tzMin) * 60000);
  return tzMin == null ? d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) : d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
};
// The first moment of a day as syncDay names it (local time; a DST day may be an hour off, so callers read an hour more)
export const dayStart = (day, tzMin = null) => {
  const [y, m, d] = day.split('-').map(Number);
  return tzMin == null ? new Date(y, m - 1, d).getTime() : Date.UTC(y, m - 1, d) + tzMin * 60000;
};
export const statePath = (dev, f) => 'state/' + dev + '/' + f + '.json';
export const devicePath = (dev) => 'devices/' + dev + '.json';
export const errorsPath = (dev) => 'errors/' + dev + '.json';
export const dayPath = (kind, dev, day) => kind + '/' + day.slice(0, 4) + '/' + day.slice(5, 7) + '/' + dev + '-' + day.slice(8, 10) + '.jsonl';
export const snapPath = (dev, day) => 'snapshots/' + day.slice(0, 4) + '/' + day.slice(5, 7) + '/' + day + '-' + dev + '.json';
// What a path is: { kind: state|device|attempts|drills|snapshot, dev, file?, day? } or null
export function parsePath(p) {
  let m = /^state\/([\w-]+)\/(\w+)\.json$/.exec(p);
  if (m) return { kind: 'state', dev: m[1], file: m[2] };
  m = /^devices\/([\w-]+)\.json$/.exec(p);
  if (m) return { kind: 'device', dev: m[1] };
  m = /^(attempts|drills)\/(\d{4})\/(\d{2})\/([\w-]+)-(\d{2})\.jsonl$/.exec(p);
  if (m) return { kind: m[1], dev: m[4], day: m[2] + '-' + m[3] + '-' + m[5] };
  m = /^snapshots\/\d{4}\/\d{2}\/(\d{4}-\d{2}-\d{2})-([\w-]+)\.json$/.exec(p);
  if (m) return { kind: 'snapshot', dev: m[2], day: m[1] };
  return null;
}
export const jsonl = (list) => list.map((x) => JSON.stringify(x)).join('\n') + (list.length ? '\n' : '');
export function parseJsonl(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) { if (!line.trim()) continue; try { out.push(JSON.parse(line)); } catch (_) { /* a cut line: skipped */ } }
  return out;
}
const drillKey = (a) => a.t + '|' + a.key;
// A device id: short, readable in the repository, unique enough for one person's devices. 'fold-k3x9q2'
export function newDeviceId(name, rnd = Math.random) {
  const slug = String(name || 'device').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 16) || 'device';
  let s = '';
  for (let i = 0; i < 6; i++) s += 'abcdefghijkmnpqrstuvwxyz23456789'[Math.floor(rnd() * 32)];
  return slug + '-' + s;
}
// A name for this device from the browser: Android phones say their model in the user agent.
export function deviceName(ua = '', maxTouch = 0, platform = '') {
  if (/iPad/.test(ua) || (platform === 'MacIntel' && maxTouch > 1)) return 'iPad';
  if (/iPhone/.test(ua)) return 'iPhone';
  const a = /Android [\d.]+; (?:[^;)]*; )?([^;)]+?)(?: Build|\))/.exec(ua);
  if (a) { const m = a[1].trim(); return /^SM-F9/.test(m) ? 'Galaxy Fold' : m === 'K' ? 'Android' : m; }
  if (/Android/.test(ua)) return 'Android';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows';
  if (/Linux/.test(ua)) return 'Linux';
  return 'Device';
}

/* ---------- GitHub ---------- */
const API = 'https://api.github.com';
export const CALL_MS = 30000; // one GitHub request at most 30 s
export function ghRepo({ token, repo = SYNC_REPO, branch = SYNC_BRANCH, fetch: f = globalThis.fetch, api = API }) {
  const call = async (method, path, body = null, raw = false) => {
    let res;
    // a request that never answers (Android drops the network in the background) must not hold "Syncing…" forever
    const ac = typeof AbortController === 'function' ? new AbortController() : null;
    const tm = ac ? setTimeout(() => ac.abort(), CALL_MS) : null;
    try {
      res = await f(api + '/repos/' + repo + path, {
        method,
        headers: { Authorization: 'Bearer ' + token, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
        ...(ac ? { signal: ac.signal } : {}),
      });
      if (res.ok) return await (raw ? res.text() : res.json());
    } catch (e) { throw new SyncError('offline', 'No connection to GitHub'); } finally { if (tm) clearTimeout(tm); }
    let msg = '';
    try { msg = (await res.json()).message || ''; } catch (_) { /* no body */ }
    const s = res.status;
    if (s === 401) throw new SyncError('auth', 'GitHub did not accept the key', s);
    if (s === 403 && /rate limit/i.test(msg)) throw new SyncError('limit', 'GitHub asks to wait (rate limit)', s);
    if (s === 403 || s === 404) throw new SyncError('access', 'The key cannot reach ' + repo + (msg ? ' (' + msg + ')' : ''), s);
    if (s === 409) throw new SyncError('bad', repo + ' is empty: it needs one first commit', s);
    if (s === 422 && /fast.forward|Reference update failed|not a fast/i.test(msg)) throw new SyncError('conflict', 'The backup moved on meanwhile', s);
    if (s >= 500) throw new SyncError('server', 'GitHub had a problem (' + s + ')', s);
    throw new SyncError('bad', 'GitHub answered ' + s + (msg ? ': ' + msg : ''), s);
  };
  return {
    repo, branch,
    head: async () => { const r = await call('GET', '/git/ref/heads/' + branch); const c = await call('GET', '/git/commits/' + r.object.sha); return { commit: r.object.sha, tree: c.tree.sha }; },
    tree: async (sha) => { const t = await call('GET', '/git/trees/' + sha + '?recursive=1'); return { truncated: !!t.truncated, files: new Map((t.tree || []).filter((e) => e.type === 'blob').map((e) => [e.path, e.sha])) }; },
    blob: (sha) => call('GET', '/git/blobs/' + sha, null, true),
    putBlob: async (text) => (await call('POST', '/git/blobs', { content: text, encoding: 'utf-8' })).sha,
    putTree: async (base, entries) => (await call('POST', '/git/trees', { base_tree: base, tree: entries.map(([path, sha]) => ({ path, mode: '100644', type: 'blob', sha })) })).sha,
    putCommit: async (message, tree, parent) => (await call('POST', '/git/commits', { message, tree, parents: [parent] })).sha,
    moveTo: (sha) => call('PATCH', '/git/refs/heads/' + branch, { sha, force: false }),
  };
}

/* ---------- one sync ---------- */
// ctx = {
//   gh: ghRepo(...), dev: { id, name }, app: version, now, tzMin (minutes, Date#getTimezoneOffset; null = local),
//   state: the stored sync state (mutated: seen, drillT, lastSnap, first), arc: archive (ids, all, getKV, setKV),
//   local(): { data, progress, songs, fingers, settings, errors }  raw stored texts (null where there is none),
//   isEmpty(): true when this device has no practice at all (it then takes settings too, and pushes no copy first),
//   mergeIn({ dev, data, progress, lib, fingers, settings }): merges another device's state like a Restore (objects;
//     null where unchanged) -> { items, runs } counts,
//   mergeAttempts(list): Promise<number added to the archive>,
//   preCopy(): Promise   the full local copy before the first pull of a device that has history,
//   snapshot(): text of a full copy in the backup file format,
//   pullOnly: true = do not push (a device restoring into an empty browser still pushes after; this is for tests),
//   recordings(dev id, sent): optional; Promise<[{ id, sig, path, text, file, line }] | null>: the texts of the sound
//     recordings that are new or changed against sent = { id: sig } (a few at a time);
//   pushOnly: true = send this device's files and merge nothing (leaving the app while a screen is open: nothing
//     may change under it). Does nothing ({ skipped }) on a device that must read first: new, empty or dropped.
// }
// Returns { pulled: { devices, files, items, runs, attempts }, pushed: { files, attempts, answers, commit } }.
export async function syncOnce(ctx, tries = 3) {
  for (let i = 0; ; i++) {
    try { return await syncTry(ctx); } catch (e) {
      if (!(e instanceof SyncError) || e.kind !== 'conflict' || i >= tries - 1) throw e;
    }
  }
}

async function syncTry(ctx) {
  const { gh, dev, state, arc } = ctx;
  const now = ctx.now || Date.now();
  state.seen = state.seen || {};
  const head = await gh.head();
  const tree = await gh.tree(head.tree);
  const files = tree.files;
  const pulled = { devices: 0, files: 0, items: 0, runs: 0, attempts: 0 };

  /* pull: what other devices wrote and this one has not taken in yet */
  const fKV = await arc.getKV(SYNC_FOREIGN_KV), pKV = await arc.getKV(SYNC_PUSHED_KV);
  const foreign = new Set(fKV || []);
  const pushedIds = new Set(pKV || []);
  // this device has synced before, yet the archive knows nothing of it: the browser dropped IndexedDB (the key history
  // went with it). Every day file is read again, this device's own too (audit S2)
  const lost = !!state.first && fKV == null && pKV == null;
  const fdr = new Set((await arc.getKV(SYNC_FDRILL_KV)) || []);
  const empty = !!ctx.isEmpty();
  if (ctx.pushOnly && (!state.first || empty || lost)) return { pulled, pushed: { files: 0, attempts: 0, answers: 0, commit: null }, skipped: true };
  if (!state.first && !empty && ctx.preCopy) await ctx.preCopy();
  const byDev = new Map();
  for (const [p, sha] of ctx.pushOnly ? [] : files) {
    const k = parsePath(p);
    if (!k) continue;
    // this device's own files are only written, never read; but a device that kept its id and lost its practice (the
    // browser dropped the stored data, not the sync state) takes them back first instead of writing its empty state
    // over them (audit S2)
    if (k.dev === dev.id) { if ((empty && k.kind === 'state') || ((empty || lost) && k.kind === 'attempts')) { if (!byDev.has(k.dev)) byDev.set(k.dev, []); byDev.get(k.dev).push([p, sha, k]); } continue; }
    if (state.seen[p] === sha && !empty && !(lost && k.kind === 'attempts')) continue; // an empty device reads everything again
    if (k.kind === 'state' && k.file === 'settings') continue; // settings stay per device (below: an empty device takes them once)
    if (k.kind === 'state' || k.kind === 'attempts' || k.kind === 'device') { if (!byDev.has(k.dev)) byDev.set(k.dev, []); byDev.get(k.dev).push([p, sha, k]); }
  }
  // settings go along only into an empty device (a restore into a new browser), from the device that synced last
  let setFrom = null;
  if (empty && !state.first) {
    let best = -1;
    for (const [p, sha] of files) {
      const k = parsePath(p);
      if (!k || k.kind !== 'device' || k.dev === dev.id) continue;
      try { const d = JSON.parse(await gh.blob(sha)); if ((d.last || 0) > best) { best = d.last || 0; setFrom = k.dev; } } catch (_) { /* unreadable: skipped */ }
    }
    if (setFrom && files.has(statePath(setFrom, 'settings'))) {
      const p = statePath(setFrom, 'settings');
      const list = byDev.get(setFrom) || [];
      if (!list.some((x) => x[0] === p)) list.push([p, files.get(p), parsePath(p)]);
      byDev.set(setFrom, list);
    }
  }
  for (const [other, list] of byDev) {
    const self = other === dev.id;
    const part = { dev: other, data: null, progress: null, lib: null, fingers: null, pedal: null, settings: null };
    const done = [];
    const att = [];
    for (const [p, sha, k] of list) {
      if (k.kind === 'device') { try { const d = JSON.parse(await gh.blob(sha)); (state.devices || (state.devices = {}))[other] = { name: String(d.name || other).slice(0, 40), last: +d.last || 0, app: String(d.app || '').slice(0, 20) }; } catch (_) { /* unreadable */ } done.push([p, sha]); continue; }
      const text = await gh.blob(sha);
      pulled.files++;
      if (k.kind === 'attempts') { att.push(...parseJsonl(text).filter((e) => e && Number.isFinite(e.t) && typeof e.song === 'string' && typeof e.range === 'string' && (e.keys == null || Array.isArray(e.keys)))); done.push([p, sha]); continue; }
      let o = null;
      try { o = JSON.parse(text); } catch (_) { done.push([p, sha]); continue; } // a broken file is not read again until it changes
      if (k.file === 'data') part.data = o;
      else if (k.file === 'progress') part.progress = o;
      else if (k.file === 'songs') part.lib = o;
      else if (k.file === 'fingers') part.fingers = o;
      else if (k.file === 'pedal') part.pedal = o;
      else if (k.file === 'settings') part.settings = o;
      done.push([p, sha]);
    }
    if (part.data || part.progress || part.lib || part.fingers || part.pedal || part.settings) {
      // a state file the merge cannot take (valid JSON of a wrong shape) must not stop the backup of this device:
      // it is skipped like a broken file, until the other device writes it again
      let r = null;
      try { r = (await ctx.mergeIn(part)) || {}; } catch (e) { if (e instanceof SyncError) throw e; pulled.skipped = (pulled.skipped || 0) + 1; }
      if (r) {
        pulled.items += r.items || 0; pulled.runs += r.runs || 0;
        if (!self && part.progress && Array.isArray(part.progress.log)) for (const e of part.progress.log) if (e && Number.isFinite(e.t)) foreign.add(attemptId(e));
        if (!self && part.data && Array.isArray(part.data.log)) for (const a of part.data.log) if (a && Number.isFinite(a.t)) fdr.add(drillKey(a));
      }
    }
    if (att.length) {
      att.forEach((e) => (self ? pushedIds : foreign).add(attemptId(e)));
      pulled.attempts += (await ctx.mergeAttempts(att)) || 0;
    }
    if (done.some((x) => !x[0].startsWith('devices/'))) pulled.devices++;
    // whose tries and answers these are is stored before the files count as seen: a sync that breaks after this
    // (the line drops, the branch moved) must not write them as this device's own the next time
    await arc.setKV(SYNC_FOREIGN_KV, [...foreign]);
    await arc.setKV(SYNC_FDRILL_KV, [...fdr]);
    if (self) await arc.setKV(SYNC_PUSHED_KV, [...pushedIds]);
    else for (const [p, sha] of done) state.seen[p] = sha;
  }

  /* push: this device's own files, the ones that differ from what the repository holds */
  const pushed = { files: 0, attempts: 0, answers: 0, commit: null };
  if (ctx.pullOnly) { state.first = state.first || now; return { pulled, pushed }; }
  const out = new Map(); // path -> text
  const loc = ctx.local();
  for (const f of STATE_FILES) if (typeof loc[f] === 'string' && loc[f].length) out.set(statePath(dev.id, f), loc[f]);
  if (typeof loc.errors === 'string' && loc.errors.length) out.set(errorsPath(dev.id), loc.errors);
  // song tries played here: archived ids no other device sent and not written yet; their whole days are written again
  // (a day file holds every try of that day played here, so a later try of the same day rewrites that one file)
  const ids = await arc.ids();
  const fresh = [...ids].filter((id) => !foreign.has(id) && !pushedIds.has(id));
  if (fresh.length) {
    const days = new Set((await arc.getMany(fresh)).map((e) => syncDay(e.t || 0, ctx.tzMin)));
    for (const d of days) {
      const a = dayStart(d, ctx.tzMin);
      let list = (await arc.all({ since: a, until: a + 86400000 + 3600000 })).filter((e) => e && e.id && !foreign.has(e.id) && syncDay(e.t || 0, ctx.tzMin) === d);
      const p = dayPath('attempts', dev.id, d);
      // a day file only grows: tries it holds that the archive here no longer has (IndexedDB dropped by the browser,
      // a Restore taken back) stay in it
      if (files.has(p)) {
        const have = new Set(list.map((e) => e.id));
        list = [...parseJsonl(await gh.blob(files.get(p))).filter((e) => e && Number.isFinite(e.t) && !have.has(attemptId(e))), ...list];
      }
      out.set(p, jsonl(list.sort((x, y) => x.t - y.t)));
    }
  }
  // drill and lesson answers given here: newer than the last push and not pulled from another device
  let dlog = [];
  try { dlog = (JSON.parse(loc.data || 'null') || {}).log || []; } catch (_) { dlog = []; }
  const drillT = state.drillT || 0;
  const own = dlog.filter((a) => a && Number.isFinite(a.t) && !fdr.has(drillKey(a)));
  const newAns = own.filter((a) => a.t > drillT);
  if (newAns.length) {
    const oldest = dlog.length ? dlog[0].t : 0;
    const days = new Set(newAns.map((a) => syncDay(a.t, ctx.tzMin)));
    for (const d of days) {
      let list = own.filter((a) => syncDay(a.t, ctx.tzMin) === d);
      const p = dayPath('drills', dev.id, d);
      // the day began before the oldest answer the log still holds: keep what the file already has
      if (files.has(p) && syncDay(oldest, ctx.tzMin) >= d) {
        const have = parseJsonl(await gh.blob(files.get(p)));
        const ks = new Set(list.map(drillKey));
        list = [...have.filter((a) => !ks.has(drillKey(a))), ...list].sort((a, b) => a.t - b.t);
      }
      out.set(p, jsonl(list));
    }
  }
  // a full copy once a week (and the first time)
  const today = syncDay(now, ctx.tzMin);
  if (ctx.snapshot && (!state.lastSnap || now - state.lastSnap >= SNAPSHOT_DAYS * 86400000)) out.set(snapPath(dev.id, today), ctx.snapshot());
  // texts of the sound recordings; one that cannot be made never stops the backup
  let recs = [];
  if (ctx.recordings) { try { recs = (await ctx.recordings(dev.id, state.recs || {})) || []; } catch (_) { recs = []; } }
  if (recs.length) {
    for (const r of recs) out.set(r.path, r.text);
    const p = recIndexPath(dev.id);
    out.set(p, recIndex(dev.id, files.has(p) ? await gh.blob(files.get(p)) : '', recs));
  }
  // what changed against the repository
  const changed = [];
  for (const [p, text] of out) { const sha = await gitBlobSha(text); if (files.get(p) !== sha) changed.push([p, text, sha]); }
  const counts = { attempts: changed.some((c) => c[0].startsWith('attempts/')) ? fresh.length : 0, answers: changed.some((c) => c[0].startsWith('drills/')) ? newAns.length : 0, recordings: changed.filter((c) => c[0].startsWith(recDir(dev.id) + '/')).length };
  if (changed.length || !files.has(devicePath(dev.id))) {
    const info = { id: dev.id, name: dev.name, app: ctx.app || '', first: (state.first || now), last: now, ua: ctx.ua || '' };
    changed.push([devicePath(dev.id), JSON.stringify(info, null, 1) + '\n', null]);
    const entries = [];
    for (const [p, text] of changed) entries.push([p, await gh.putBlob(text)]);
    const t = await gh.putTree(head.tree, entries);
    const msg = dev.name + ': ' + [counts.attempts ? counts.attempts + ' song tries' : '', counts.answers ? counts.answers + ' answers' : '', counts.recordings ? counts.recordings + ' recordings' : '', changed.length - 1 + ' files'].filter(Boolean).join(', ');
    const c = await gh.putCommit(msg, t, head.commit);
    await gh.moveTo(c); // not a fast-forward (another device committed meanwhile): SyncError conflict, the sync is made again
    pushed.commit = c; pushed.files = changed.length; pushed.attempts = counts.attempts; pushed.answers = counts.answers; pushed.recordings = counts.recordings;
    if (changed.some((x) => x[0].startsWith('snapshots/'))) state.lastSnap = now;
  }
  if (recs.length) state.recs = { ...state.recs, ...Object.fromEntries(recs.map((r) => [r.id, r.sig])) };
  fresh.forEach((id) => pushedIds.add(id));
  await arc.setKV(SYNC_PUSHED_KV, [...pushedIds]);
  if (newAns.length) state.drillT = Math.max(drillT, ...newAns.map((a) => a.t));
  // keep the pulled drill keys only as far back as the log reaches
  const lo = dlog.length ? dlog[0].t : 0;
  await arc.setKV(SYNC_FDRILL_KV, [...fdr].filter((k) => +k.split('|')[0] >= lo));
  state.first = state.first || now;
  return { pulled, pushed };
}
