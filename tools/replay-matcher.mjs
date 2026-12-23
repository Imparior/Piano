// Replays the raw keys of stored Learn tries through two copies of the engine (old and new createMatcher) and lists
// every try that ends differently. The stored right/wrong marks cannot show a matcher change, this does.
//
//   node tools/replay-matcher.mjs [--old <dir|git ref>] [--new <dir>] [--data <dir>] [--out <file.json>] [--show N]
//
//   --old   default origin/main     --new  default this repo     --data  default $PIANO_DATA, else ../piano-data
//   --show  how many changed tries to print (default 20); --out keeps all of them
//
// Only the engine is replayed (matcher, song, steps). A change in the caller (js/app/songrun.js) is not seen here: it
// needs a browser test. Rhythm and Performance tries are timed and do not go through createMatcher: left out.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, def) => { const i = process.argv.indexOf('--' + name); return i < 0 ? def : process.argv[i + 1]; };
const oldArg = arg('old', 'origin/main'), newDir = path.resolve(arg('new', REPO));
const dataDir = path.resolve(arg('data', process.env.PIANO_DATA || path.join(REPO, '..', 'piano-data')));
const outFile = arg('out', ''), show = +arg('show', 20);

function fromRef(ref) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'piano-old-'));
  const tar = execFileSync('git', ['-C', REPO, 'archive', ref, 'js', 'package.json'], { maxBuffer: 1 << 27 });
  execFileSync('tar', ['-x', '-C', dir], { input: tar });
  process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function load(dir) {
  const m = (f) => import(pathToFileURL(path.join(dir, f)).href);
  const E = await m('js/engine/index.js');
  const L = await m('js/songs/lessonsongs.js');
  const all = [(await m('js/songs/shchedryk.js')).SHCHEDRYK, (await m('js/songs/nuvole.js')).NUVOLE, ...L.LESSON_SONGS, ...L.WARMUPS, ...L.CIRCLE, ...L.DRILLS];
  const find = (id) => { // as findSong in js/app/store.js
    const [b, p] = String(id).split('~'), s = all.find((x) => x.id === b);
    if (!s) return null;
    if (s.alias) { const base = all.find((x) => x.id === s.alias.base); return base ? E.withPattern(base, s.alias.pat) : s; }
    return E.hasPatterns(s) ? E.withPattern(s, p || s.lhp.pat0) : s;
  };
  return { E, find };
}

// One try through one engine, the way js/app/songrun.js drives the matcher.
function play({ E, find }, row, moveOn, windowMs) {
  const song = find(row.song);
  if (!song) return null;
  const [from, to] = row.range.split('-').map(Number);
  if (!(to > from) || from >= E.bars(song).length) return null;
  const steps = E.steps(E.winNotes(E.sliceNotes(song, from, to, row.hands), row.win));
  if (!steps.length) return null;
  const M = E.createMatcher({ windowMs, echoMs: E.ECHO_MS, moveOn });
  M.startTask({ steps: steps.map((x) => ({ ids: x.ids, exact: true })) }, []);
  const ev = [];
  row.keys.forEach((k, i) => { ev.push([k[0], 1, i]); if (k[3] != null) ev.push([k[0] + k[3], 0, i]); });
  const end = Math.max(...row.keys.map((k) => k[0]));
  row.keys.forEach((k, i) => { if (k[3] == null) ev.push([end + 300, 0, i]); }); // keys still down when the run was stored: they came up after it
  ev.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]); // at the same ms the release goes first
  const kinds = [], at = [], missed = [], down = new Map();
  for (const [t, on, i] of ev) {
    if (M.done) break;
    const [, midi, vel] = row.keys[i];
    if (!on) { if (down.get(midi) === i) { M.release(midi, t); down.delete(midi); } continue; }
    down.set(midi, i);
    const step = M.stepIndex;
    const r = M.press(midi, t, vel);
    at[i] = step;
    kinds[i] = r.type === 'wrong' ? 0 : r.type === 'ghost' || r.type === 'fix' || r.late ? 2 : r.type === 'echo' ? 3 : 1;
    if (r.type === 'wrong') missed.push(r.fill ?? null);
    if (r.type === 'fix' && r.undo) for (const u of r.undo) for (let j = i - 1; j >= 0; j--) if (row.keys[j][1] === u.midi && kinds[j] === (u.wrong ? 0 : 1)) { kinds[j] = 2; if (u.wrong) missed.pop(); break; } // 0.71.1: went back after a slip
    if (r.type === 'echo' && r.undo != null) { for (let j = i - 1; j >= 0; j--) if (row.keys[j][1] === r.undo && kinds[j] === 0) { kinds[j] = 3; break; } missed.pop(); }
  }
  return { song, steps, kinds, at, missed, errs: M.errs, done: M.done, step: M.stepIndex };
}

const rows = [];
(function read(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) read(p);
    else if (f.name.endsWith('.jsonl')) for (const l of fs.readFileSync(p, 'utf8').split('\n')) if (l.trim()) rows.push(JSON.parse(l));
  }
})(path.join(dataDir, 'attempts'));
rows.sort((a, b) => a.t - b.t);

let windowMs = 250;
try { const d = path.join(dataDir, 'state'), dev = fs.readdirSync(d)[0]; windowMs = JSON.parse(fs.readFileSync(path.join(d, dev, 'settings.json'), 'utf8')).window || 250; } catch { /* the app's default */ }

const A = await load(/[/\\]/.test(oldArg) && fs.existsSync(oldArg) ? path.resolve(oldArg) : fromRef(oldArg)), B = await load(newDir);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sig = (x) => [x.kinds, x.at, x.missed, x.errs, x.done, x.step];
const marks = (row, x) => row.keys.reduce((n, k, i) => n + (x.kinds[i] != null && x.kinds[i] !== k[5] ? 1 : 0), 0);
const S = { tries: rows.length, timed: 0, noSong: 0, replayed: 0, asStored: 0, changed: 0, changedAsStored: 0, errsOld: 0, errsNew: 0, moreErrs: 0, lostDone: 0, gainedDone: 0 };
const changed = [];
for (const row of rows) {
  if (row.mode === 'rhythm' || row.mode === 'perf') { S.timed++; continue; }
  // A waiting step (memory, first pass of new bars) has moveOn off and the row does not say so: take the setting that
  // gives the stored marks back best.
  const on = play(A, row, true, windowMs);
  if (!on) { S.noSong++; continue; }
  const off = play(A, row, false, windowMs);
  const moveOn = marks(row, on) <= marks(row, off);
  const o = moveOn ? on : off, n = play(B, row, moveOn, windowMs);
  if (!n) { S.noSong++; continue; }
  S.replayed++;
  const stored = marks(row, o) === 0;
  if (stored) S.asStored++;
  S.errsOld += o.errs; S.errsNew += n.errs;
  if (same(sig(o), sig(n))) continue;
  S.changed++;
  if (stored) S.changedAsStored++;
  if (n.errs > o.errs) S.moreErrs++;
  if (o.done && !n.done) S.lostDone++;
  if (!o.done && n.done) S.gainedDone++;
  const i = row.keys.findIndex((k, j) => o.kinds[j] !== n.kinds[j] || o.at[j] !== n.at[j]);
  const bars = A.E.bars(o.song), st = i >= 0 ? o.steps[o.at[i] ?? n.at[i]] : null;
  const barOf = (t) => { let b = 0; while (b + 1 < bars.length && bars[b + 1].t <= t + 1e-6) b++; return b + 1; };
  changed.push({ t: row.t, id: row.id, song: row.song, range: row.range, hands: row.hands, mode: row.mode || 'notes', moveOn, asStored: stored,
    old: { errs: o.errs, done: o.done, step: o.step }, new: { errs: n.errs, done: n.done, step: n.step },
    first: i < 0 ? null : { key: i, midi: row.keys[i][1], ms: row.keys[i][0], bar: st ? barOf(st.t) : null, expected: st ? st.ids : null, old: o.kinds[i] ?? null, new: n.kinds[i] ?? null } });
}

console.log(`${S.tries} tries: ${S.replayed} replayed, ${S.timed} timed (left out), ${S.noSong} without a song or notes now`);
console.log(`old engine gives the stored marks back in ${S.asStored} of ${S.replayed}`);
console.log(`old -> new: ${S.changed} tries differ (${S.changedAsStored} of them among the stored-mark ones); wrong keys ${S.errsOld} -> ${S.errsNew}; tries with MORE wrong keys ${S.moreErrs}; finished -> not finished ${S.lostDone}; not finished -> finished ${S.gainedDone}`);
for (const c of changed.slice(0, show)) console.log(`${new Date(c.t).toISOString().slice(0, 16)}Z ${c.song} ${c.range} ${c.hands} ${c.mode}: errs ${c.old.errs} -> ${c.new.errs}, done ${c.old.done} -> ${c.new.done}` + (c.first ? `, first at key ${c.first.key} (midi ${c.first.midi}, bar ${c.first.bar}, expected ${JSON.stringify(c.first.expected)}, mark ${c.first.old} -> ${c.first.new})` : ''));
if (outFile) fs.writeFileSync(outFile, JSON.stringify({ summary: S, changed }, null, 1));
