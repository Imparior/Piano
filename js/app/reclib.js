// js/app/reclib.js: the Recordings library (audio stage 5): the screen with "One take a week", the filters and the rows,
// the sheets of one recording (more, rename, export for AI analysis), sharing and downloading, and the copy of every kept
// recording into the phone folder for the NAS. The recorder and the playback of sound stay in js/app/recording.js, which
// hands over `ctx`; the files are made in js/rec/audiofile.js, report.js, zip.js and folder.js; the HTML is js/recview.js.
import * as V from '../views.js';
import * as RV from '../recview.js';
import * as E from '../engine/index.js';
import { $, S, allSongs, cfg, findSong, songHistory } from './store.js';
import { paintSheet } from './screens.js';
import { lengthOf, playOld, stopOld, takePlaying } from './takes.js';
import { lenOf, offsetOf, timeOf, weekN } from '../rec/keep.js';
import { averageBpm, fileBase, keysRow, report } from '../rec/report.js';
import { recPath, recSig, recText } from '../rec/repotext.js';
import { cutSound, wav16 } from '../rec/audiofile.js';
import { zip } from '../rec/zip.js';
import { askFolder, canFolder, folderState, forgetFolder, pickFolder, savedFolder, writeFile } from '../rec/folder.js';

let ctx = null; // { rows(), all(), store(), say(), hush(), busy(), canPlay(), stopPlay(), playing(), used(), free(), ready(), mark(), paintSettings(), undo }
export function initLib(c) { ctx = c; }

/* ---------- what the list holds ---------- */
let hist = new Map(), histList = [], loading = null;
function loadHist() {
  if (!loading) {
    loading = (async () => {
      try {
        histList = await songHistory();
        hist = new Map(histList.map((e) => [E.attemptId(e), e]));
        repaintRecs();
      } catch (_) { /* the list goes on without tempo and old tries */ } finally { loading = null; }
    })();
  }
  return loading;
}
export const history = () => loadHist(); // the player and the comparison wait for it

const songOf = (id) => findSong(id);
// Finished long tries from before the first recording: the piano can play them (stage 0), there is no sound.
function keysOnly() {
  const have = new Set(), rows = ctx.rows();
  for (const r of rows) for (const x of r.tries || []) have.add(x.id);
  const first = rows.length ? Math.min(...rows.map((r) => r.t)) : Infinity, out = [];
  for (const s of allSongs()) {
    if (s.alias || s.warm || s.scale) continue;
    for (const e of E.fullTries(histList, s.id, E.bars(s).length)) {
      const id = E.attemptId(e);
      if (have.has(id) || e.t >= first) continue;
      have.add(id);
      out.push(keysRow({ ...e, id }, findSong(e.song) || findSong(s.id)));
    }
  }
  return out;
}
export const items = () => [...ctx.rows(), ...(ctx.ready() ? keysOnly() : [])].sort((a, b) => timeOf(b) - timeOf(a));
export const itemOf = (id) => items().find((r) => r.id === id) || null;

function lineOf(r) {
  const tries = r.tries || [], e = tries[0] && hist.get(tries[0].id);
  return {
    r,
    len: r.keysOnly ? lengthOf(hist.get(tries[0].id) || { keys: [] }) : lenOf(r),
    errs: tries.length ? tries.reduce((a, x) => a + (x.errs || 0), 0) : null,
    bpm: e && tries.length === 1 ? averageBpm(e) : null, // a session of several tries has no tempo of its own
    keys: r.keysOnly ? tries[0].n : (r.ev || []).filter((k) => k[1] >= 0 && k[2] > 0 && k[0] >= (r.from || 0)).length,
    full: !!r.full,
  };
}

// "One take a week": every week up to this one, and what comes next.
function weeks(list) {
  const cur = Math.max(1, weekN(Date.now())), out = [];
  const best = (l) => l.sort((a, b) => a.errs - b.errs || timeOf(b.r) - timeOf(a.r))[0];
  for (let n = 1; n <= cur; n++) {
    const w = list.find((x) => x.r.wk === n) || best(list.filter((x) => x.r.keysOnly && x.full && weekN(timeOf(x.r)) === n));
    out.push({ n, take: w || null, now: n === cur });
  }
  if (out[out.length - 1].take) out.push({ n: cur + 1, take: null, next: new Date(Date.UTC(2026, 11, 8 + cur * 7)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) });
  return out;
}

let filt = 'all';
const FILTER = { all: () => true, full: (x) => x.full, star: (x) => !!(x.r.star || x.r.wk), ses: (x) => x.r.mode === 'man' };
function view() {
  const list = items().map(lineOf);
  return { rows: list.filter(FILTER[filt]), weeks: weeks(list), filt, play: ctx.playing() || takePlaying(), used: ctx.used(), free: ctx.free(), lim: cfg.rec.lim, ready: ctx.ready(), folder: folderView() };
}
export const recsBody = () => { loadHist(); return RV.vRecs(V.chip(S.midi), view()); };
export function repaintRecs() {
  const el = $('recsBox');
  if (ctx && S.screen === 'recs' && el) { const v = view(), t = $('recFilt'); el.innerHTML = RV.recsHtml(v); if (t) t.outerHTML = RV.recsTabs(v.filt); }
  if (ctx && S.screen === 'recplay') ctx.paintPlayer(); // a star or a new name shows in its top line
}

// A try without sound plays on the piano.
async function playKeys(id) {
  const same = takePlaying() === id;
  if (same) { stopOld(); repaintRecs(); return; }
  if (!(await ctx.canPlay())) { repaintRecs(); return; } // a recording runs: the microphone would hear the piano play
  const r = itemOf(id), e = r && r.keysOnly && hist.get(r.tries[0].id);
  if (!e) { repaintRecs(); return; }
  playOld(e, id, () => S.screen === 'recs', (ms) => {
    if (ms == null) { repaintRecs(); return; }
    const el = document.querySelector(`[data-rec="${CSS.escape(id)}"] .prg`);
    if (el) el.style.transform = `scaleX(${Math.min(1, ms / (lengthOf(e) || 1))})`;
  });
  repaintRecs();
}

/* ---------- the files of one recording ---------- */
const WAV_MAX = 20 * 60000; // decoded sound of a longer one does not fit the phone's memory well
export const about = (r) => ({ tries: hist, songOf, offset: r.keysOnly ? { ms: 0, from: 'none' } : offsetOf(r, ctx.rows()), browser: navigator.userAgent });
const baseOf = (r) => fileBase(r, about(r));

// The sound as it was recorded, cut to what is heard: { blob, ext, type, lead (s of sound left before time 0) }
export async function soundOf(r) {
  const blob = await ctx.store().blob(r.id);
  if (!blob) throw new Error('no sound');
  const cut = cutSound(new Uint8Array(await blob.arrayBuffer()), r.from || 0, r.ms);
  if (cut) return { blob: new Blob(cut.data, { type: cut.type }), ext: cut.ext, type: cut.type, lead: 0 };
  const type = String(r.mime || blob.type).split(';')[0] || 'audio/webm';
  return { blob, ext: type.includes('mp4') ? 'm4a' : 'webm', type, lead: (r.from || 0) / 1000 };
}

// 16 bit WAV of the same part
async function wavOf(r) {
  const s = await soundOf(r), bytes = await s.blob.arrayBuffer();
  let rate = 48000;
  if (s.ext === 'wav') rate = new DataView(bytes).getUint32(24, true);
  const a = await new OfflineAudioContext(1, 1, rate).decodeAudioData(bytes);
  const from = Math.round(s.lead * a.sampleRate), to = s.lead ? Math.round((r.ms / 1000) * a.sampleRate) : a.length;
  const channels = [...Array(a.numberOfChannels)].map((_, i) => a.getChannelData(i).subarray(from, to));
  return { blob: new Blob(wav16(channels, a.sampleRate), { type: 'audio/wav' }), ext: 'wav', type: 'audio/wav', lead: 0 };
}

async function zipOf(r, kind) {
  const sound = r.keysOnly ? null : kind === 'wav' ? await wavOf(r) : await soundOf(r);
  const meta = sound && { file: 'performance.' + sound.ext, format: sound.ext === 'wav' ? 'WAV' : sound.ext === 'ogg' ? 'Opus in Ogg' : sound.type, lead: sound.lead };
  const rep = report(r, about(r), meta);
  const blob = await zip([
    ...(sound ? [{ name: meta.file, data: sound.blob }] : []),
    { name: 'performance.mid', data: rep.midi },
    { name: 'performance.json', data: JSON.stringify(rep.json, null, 1) },
    { name: 'score.json', data: JSON.stringify(rep.score, null, 1) },
    { name: 'summary.txt', data: rep.summary },
  ], new Date(timeOf(r)));
  return { blob, name: rep.base + '.zip' };
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  ctx.say(`<b>Saved to Downloads</b><span class="meta">${RV.esc(name)}</span>`);
}

let ready = null; // a file made and not yet shared: Android wants a fresh tap when making it took long
async function send(file) {
  try {
    if (!navigator.canShare || !navigator.canShare({ files: [file] })) { download(file, file.name); return; }
    await navigator.share({ files: [file] });
    ready = null;
  } catch (e) {
    if (e.name === 'AbortError') return; // he closed the share sheet
    if (e.name === 'NotAllowedError' && ready !== file) { ready = file; ctx.say(`<b>The sound is ready</b><span class="meta">${RV.esc(file.name)}</span>`, [['sharego', '', 'Share']], false, 30000); return; }
    ready = null;
    download(file, file.name);
    ctx.say(`<b>Sharing did not work, saved to Downloads</b><span class="meta">${RV.esc(file.name)}</span>`, [], true);
  }
}

const FAILED = (what, e) => ctx.say(`<b>${what}</b><span class="meta">${RV.esc(e && e.message === 'no sound' ? 'The sound of this recording could not be read' : 'The phone could not make the file. Free some memory and try again.')}</span>`, [], true, 0);

let working = false;
async function job(what, f) {
  if (working) return;
  working = true;
  ctx.say(`<b>Preparing…</b><span class="meta">${what}</span>`, [], false, 0);
  try { await f(); } catch (e) { FAILED(what + ' did not work', e); } finally { working = false; }
}
function share(id) {
  const r = itemOf(id);
  if (r && !r.keysOnly) job('Sharing the sound', async () => { const s = await soundOf(r), f = new File([s.blob], `${baseOf(r)}.${s.ext}`, { type: s.type }); ctx.hush(); ready = null; await send(f); });
}
function save(id) {
  const r = itemOf(id);
  if (r && !r.keysOnly) job('Downloading the sound', async () => { const s = await soundOf(r); download(s.blob, `${baseOf(r)}.${s.ext}`); });
}
function exportZip(id) {
  const r = itemOf(id);
  if (r) job('Making the ZIP', async () => { const z = await zipOf(r, kindOf(r)); download(z.blob, z.name); });
}

/* ---------- the texts for the backup repository ---------- */
const PER_SYNC = 25;
const changedRows = (sent, have) => (ctx && ctx.ready() ? ctx.rows() : []).map((r) => ({ r, sig: recSig(r, have) })).filter((x) => sent[x.r.id] !== x.sig);
export const repoPending = (sent, have) => changedRows(sent, have).length;
// have = ids of the tries in the archive (the same set for both, so what is counted as waiting is what gets sent)
export async function repoRecs(dev, sent, have) {
  if (!ctx || !ctx.ready() || !ctx.rows().length) return [];
  await history();
  const out = [];
  for (const { r, sig } of changedRows(sent, have)) {
    try { out.push({ id: r.id, sig, path: recPath(dev, r), ...recText(r, about(r)) }); } catch (_) { /* this one waits; the rest goes */ }
    if (out.length >= PER_SYNC) break;
  }
  return out;
}

/* ---------- the sheets of one recording ---------- */
let exKind = 'wav';
const kindOf = (r) => (lenOf(r) > WAV_MAX ? 'orig' : exKind);
function open(sheet, id) { ctx.hush(); S.recId = id; S.sheet = sheet; paintSheet(); }
const close = () => { S.sheet = null; paintSheet(); };

export const LIB_SHEETS = ['recmore', 'recren', 'recexp'];
export function libSheetHtml() {
  const r = itemOf(S.recId);
  if (!r) return RV.gonePanel();
  const x = lineOf(r);
  if (S.sheet === 'recren') return RV.renameHtml(r);
  if (S.sheet === 'recmore') return RV.moreHtml(x);
  const rep = report(r, about(r), r.keysOnly ? null : { file: 'the sound', format: '' }), kind = kindOf(r);
  const orig = !r.keysOnly && /opus/.test(r.mime || 'opus') ? 'ogg' : 'wav';
  const sound = r.keysOnly ? [] : [kind === 'wav' ? ['performance.wav', 'the sound', RV.size((lenOf(r) / 1000) * 96000)] : [`performance.${orig}`, 'the sound', RV.size((r.bytes || 0) * (lenOf(r) / Math.max(1, r.fileMs || r.ms)))]];
  const files = [...sound, ['performance.mid', 'keys as played', RV.size(rep.midi.length, true)], ['performance.json', 'keys, force, pedal, mistakes, sync', RV.size(JSON.stringify(rep.json, null, 1).length, true)], ['score.json', 'what the notes ask for', RV.size(JSON.stringify(rep.score, null, 1).length, true)], ['summary.txt', 'the text below', RV.size(rep.summary.length, true)]];
  return RV.exportHtml({ id: r.id, snd: !r.keysOnly, kind, wavOk: lenOf(r) <= WAV_MAX, orig, name: rep.base + '.zip', files, summary: rep.summary.replace(/\nFiles\n[\s\S]*?\n\n/, '\n') });
}

/* ---------- the phone folder ---------- */
let dir = null, dirState = 'granted', waiting = 0, copying = false, copyTm = 0, folderSaid = false;
export const folderView = () => ({ can: canFolder(), name: dir ? dir.handle.name : '', state: dirState, waiting });
export function copySoon(ms = 1500) { clearTimeout(copyTm); copyTm = setTimeout(copyPending, ms); }
const painted = () => { repaintRecs(); ctx.paintSettings(); };

async function copyPending() {
  if (!dir || !ctx.ready() || !ctx.store()) return;
  if (copying || ctx.busy()) { copySoon(5000); return; }
  // one that can still be taken back with Undo waits
  const fresh = (r) => Date.now() - (r.t + r.ms) < ctx.undo + 1000;
  const todo = ctx.rows().filter((r) => r.copied !== dir.id);
  const due = todo.filter((r) => !fresh(r));
  if (todo.length > due.length) copySoon(ctx.undo);
  if (!due.length) { if (waiting) { waiting = 0; painted(); } return; }
  copying = true;
  const at = dir;
  try {
    dirState = await folderState(at.handle);
    if (dirState !== 'granted') {
      waiting = due.length;
      painted();
      if (!folderSaid) { folderSaid = true; ctx.say(`<b>${waiting} recording${waiting === 1 ? ' waits' : 's wait'} for the phone folder</b><span class="meta">Android asks to allow the folder again</span>`, [['fold', 'allow', 'Allow']], true, 0); }
      return;
    }
    for (const r of due) {
      if (dir !== at) return;
      if (ctx.busy()) { copySoon(5000); return; }
      if (r.del) continue;
      const s = await soundOf(r).catch((e) => (e.message === 'no sound' ? null : Promise.reject(e)));
      if (s) await writeFile(at.handle, baseOf(r), s.ext, s.blob);
      ctx.mark(r, { copied: at.id }); // one without sound is not tried for ever
    }
    waiting = 0;
    folderSaid = false;
    painted();
  } catch (e) {
    waiting = due.filter((r) => r.copied !== at.id).length;
    painted();
    if (!folderSaid) { folderSaid = true; ctx.say(`<b>Not copied to the phone folder</b><span class="meta">${e && e.name === 'NotFoundError' ? 'The folder is gone. Choose it again in Settings.' : 'The folder could not be written. Choose it again in Settings or free some space.'}</span>`, [['settings', 'store', 'Settings']], true, 0); }
  } finally { copying = false; }
}

async function choose() {
  let v = null;
  try { v = await pickFolder(); } catch (_) { ctx.say('<b>This folder cannot be used</b><span class="meta">Choose a folder of your own, for example Music/Piano</span>', [], true); return; }
  if (!v) return;
  dir = v; dirState = 'granted'; folderSaid = false;
  ctx.say(`<b>Folder chosen</b><span class="meta">${RV.esc(v.handle.name)}</span>`);
  painted();
  copySoon();
}
async function allowFolder() {
  if (!dir) { choose(); return; }
  try { dirState = await askFolder(dir.handle); } catch (_) { dirState = 'denied'; }
  folderSaid = false;
  ctx.hush();
  painted();
  if (dirState === 'granted') copySoon(0);
}
export async function libBoot() {
  if (!canFolder()) return;
  dir = await savedFolder();
  if (dir) { dirState = await folderState(dir.handle).catch(() => 'prompt'); copySoon(9000); }
  painted();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && ctx) copySoon(3000); });

/* ---------- taps ---------- */
export function libAct(x, v) {
  switch (x) {
    case 'filt': filt = v; repaintRecs(); return true;
    case 'keys': playKeys(v); return true;
    case 'more': open('recmore', v); return true;
    case 'ren': open('recren', v); return true;
    case 'rensave': {
      const r = ctx.all().find((q) => q.id === v), name = String(($('recName') || {}).value || '').trim().slice(0, 80);
      if (r && name && name !== r.name) ctx.mark(r, { name, renamed: 1 });
      close(); repaintRecs();
      return true;
    }
    case 'exp': ctx.stopPlay(); open('recexp', v); return true;
    case 'exkind': exKind = v; paintSheet(); return true;
    case 'zip': close(); exportZip(v); return true;
    case 'share': if (LIB_SHEETS.includes(S.sheet)) close(); share(v); return true; // the sheet, the row and the "Saved" line
    case 'down': close(); save(v); return true;
    case 'sharego': ctx.hush(); if (ready) send(ready); return true;
    case 'fold':
      if (v === 'pick') choose();
      else if (v === 'allow') allowFolder();
      else { dir = null; waiting = 0; forgetFolder().catch(() => {}); painted(); }
      return true;
    default: return false;
  }
}
