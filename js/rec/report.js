// What goes into "Export for AI analysis" (audio stage 5): performance.json, score.json, summary.txt, performance.mid and
// the names of the files. Pure: no DOM, no store. Every time is in seconds from the start of the exported sound.
//   row    a row of piano.audio, or a try from before the microphone (keysRow)
//   o      { tries: Map(attempt id -> archived attempt), songOf(id) -> song | null, offset: { ms, from } }
import { bars, noteLabel, winNotes } from '../engine/song.js';
import { songHash } from '../engine/attempts.js';
import { writeMidi } from '../engine/midifile.js';
import { dayN, lenOf, timeOf } from './keep.js';

const MODES = { notes: 'Learn', recall: 'From memory', rhythm: 'Rhythm', perf: 'Perform' };
export const HANDS = { B: 'both hands', R: 'right hand', L: 'left hand' };
const RESULT = ['wrong', 'right', 'extra', 'echo'];
const TIMING = { early: 'early', late: 'late', short: 'let go too soon' }; // mistakes of Rhythm and Perform besides wrong and missed keys
// What a mistake says after its bar: "played C5, written B♭4", "missed, written G3", "A4 late by 275 ms".
export function mistakeText(m, b = (x) => x) {
  const w = b(m.written.join(' '));
  if (m.played) return `played ${b(m.played)}${m.written.length ? `, written ${w}` : ''}`;
  if (m.kind && m.kind !== 'missed note') return `${w} ${m.kind}${(m.kind === 'late' || m.kind === 'early') && m.off_by_ms ? ` by ${Math.abs(m.off_by_ms)} ms` : ''}`;
  return `missed${m.written.length ? `, written ${w}` : ''}`;
}
const PPQ = 480;
const EPS = 1e-3;

const p2 = (n) => String(n).padStart(2, '0');
const r3 = (x) => Math.round(x * 1000) / 1000;
export const mmss = (s) => { const n = Math.max(0, Math.floor(s + 0.05)); return Math.floor(n / 60) + ':' + p2(n % 60); };
const titleOf = (song) => String(song.title).split(' (')[0];
const median = (l) => { if (!l.length) return null; const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const songFor = (x, o) => (x && (o.songOf(x.pid || x.song) || o.songOf(x.song))) || null;

// A try stored before there was sound, shaped like a recording: t = when its first key row's zero was, ms = its length.
export function keysRow(e, song) {
  const [from, to] = String(e.range).split('-').map(Number), keys = (e.keys || []).filter(Boolean);
  const ms = Math.max(e.ms || 0, ...keys.map((k) => k[0] + (k[3] || 0)));
  const full = !e.ab && !e.win && from === 0 && !!song && to >= bars(song).length;
  const x = { id: e.id, song: e.song.split('~')[0], ...(song && e.song !== song.id ? { pid: e.song } : {}), arr: e.arr, from, to, hands: e.hands, mode: e.mode, bpm: e.bpm, tempo: e.tempo, errs: e.errs || 0, n: keys.length, full, a: 0 };
  const name = song ? (from === 0 && to >= bars(song).length ? titleOf(song) : `${titleOf(song)}, bars ${from + 1}–${to}`) : 'Old try';
  return { id: 'try:' + e.id, keysOnly: true, t: e.t - ms, ms, from: 0, name, mode: 'auto', full, tries: [x], bytes: 0 };
}

// Shchedryk_2026-12-24_22-45_M1-69. A name he gave wins over the song's; bars only when one song was played.
export function fileBase(row, o) {
  const tries = row.tries || [], song = songFor(tries[0], o), one = !!song && tries.every((x) => x.song === tries[0].song);
  const word = row.renamed ? row.name : one ? titleOf(song) : 'Drills';
  const slug = word.normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'Recording';
  const d = new Date(timeOf(row));
  const range = one ? `_M${Math.min(...tries.map((x) => x.from)) + 1}-${Math.max(...tries.map((x) => x.to))}` : '';
  return `${slug}_${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}_${p2(d.getHours())}-${p2(d.getMinutes())}${range}`;
}

// Every key and pedal event of the row in file time [ms, midi, velocity (0 = let go)] | [ms, -64, down].
function eventsOf(row, o) {
  if (row.ev && row.ev.length) return row.ev;
  const out = [];
  for (const x of row.tries || []) {
    const e = o.tries.get(x.id);
    if (!e) continue;
    for (const k of (e.keys || []).filter(Boolean)) out.push([x.a + k[0], k[1], k[2] || 80], [x.a + k[0] + (k[3] || 300), k[1], 0]);
    for (const [ms, down] of e.ped || []) out.push([x.a + ms, -64, down ? 1 : 0]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

// Notes (with their lengths) and pedal moves in export time.
function played(row, o) {
  const zero = row.from || 0, off = o.offset.ms, len = lenOf(row) / 1000, at = (ms) => (ms + off - zero) / 1000;
  const notes = [], pedal = [], down = new Map();
  const close = (m, t) => { const n = down.get(m); if (n) { n.duration_s = r3(Math.max(0.001, t - n.t_on)); n.t_off = r3(t); down.delete(m); } };
  for (const [ms, m, v] of eventsOf(row, o)) {
    const t = at(ms);
    if (t < -0.05 || t > len + 0.05) { if (m >= 0 && !v) close(m, Math.min(t, len)); continue; }
    if (m === -64) pedal.push({ t: r3(Math.max(0, t)), down: !!v });
    else if (m < 0) continue;
    else if (v > 0) { close(m, t); const n = { t_on: r3(Math.max(0, t)), midi: m, note: noteLabel(m), velocity: v }; notes.push(n); down.set(m, n); } else close(m, t);
  }
  for (const [m, n] of [...down]) { close(m, Math.min(len, n.t_on + 1)); n.still_held_at_end = true; }
  return { notes, pedal };
}

// The written beats he played right, each once: { b: beat, t: when }.
function onsets(rows, at = (t) => t) {
  const on = [], seen = new Set();
  for (const k of rows) { if (k[5] !== 1 || k[4] == null) continue; const q = Math.round(k[4] / EPS); if (!seen.has(q)) { seen.add(q); on.push({ b: k[4], t: at(k[0]) }); } }
  return on;
}
const perBeat = (on) => on.slice(1).map((q, i) => ({ a: on[i], b: q, db: q.b - on[i].b, dt: q.t - on[i].t })).filter((p) => p.db > EPS && p.dt > 0);
// Quarter notes a minute from his first right key to the last one, stops included: the number of the list, the player's
// comparison and the summary. The usual time between two notes says how fast he plays when he does not stop (`pace_bpm`).
const meanBeat = (on) => { const a = on[0], z = on.reduce((m, q) => (q.b > m.b ? q : m), a || { b: 0 }); return a && z.b > a.b && z.t > a.t ? (z.t - a.t) / (z.b - a.b) : null; };
export function averageBpm(e) {
  const ms = meanBeat(onsets(((e && e.keys) || []).filter(Boolean).sort((a, b) => a[0] - b[0])));
  return ms ? Math.round(60000 / ms) : null;
}

const barAt = (bs, beat) => { let i = 0; while (i + 1 < bs.length && bs[i + 1].t <= beat + EPS) i++; return i; };
const changed = (x, song) => !!(x.arr && song && songHash(song) !== x.arr);

// The keys of a finished Rhythm or Perform try as its judge heard them (rjudge.js). It is fairer than the marks of the run,
// which call a key wrong when it only came off the line: such a key gets its written note back. What stays wrong belongs
// to an issue, or to no note at all. issues[].k = the place of the note in the try.
function asJudged(rows, written, issues, extra) {
  const out = rows.map((k) => k.slice()), lost = new Set(issues.filter((i) => i.what === 'miss' || i.what === 'wrong').map((i) => i.k)), used = new Set();
  for (const i of issues) {
    if (i.what !== 'wrong' || !written[i.k]) continue;
    const near = out.filter((k) => k[1] === i.got && k[5] !== 1 && !used.has(k)), n = written[i.k];
    const at = (k) => { const r = out.filter((q) => q[5] === 1).sort((a, b) => Math.abs(a[0] - k[0]) - Math.abs(b[0] - k[0]))[0]; return r ? Math.abs(r[4] - n.t) : 0; };
    const k = near.sort((a, b) => at(a) - at(b))[0];
    if (k) { used.add(k); k[4] = n.t; k[5] = 0; }
  }
  for (const m of new Set(written.map((n) => n.m))) {
    const mine = out.filter((k) => k[1] === m && !used.has(k)), has = (n) => mine.find((k) => k[5] === 1 && k[4] != null && Math.abs(k[4] - n.t) < EPS);
    const notes = written.map((n, k) => ({ n, k })).filter((q) => q.n.m === m && !lost.has(q.k)).map((q) => ({ n: q.n, row: has(q.n) }));
    if (mine.length === notes.length) { notes.forEach((q, i) => { mine[i][4] = q.n.t; mine[i][5] = 1; }); continue; } // every one of them was played, in their order
    let from = -Infinity;
    notes.forEach((q, i) => {
      if (!q.row) {
        const next = notes.slice(i + 1).find((p) => p.row);
        q.row = mine.find((k) => k[5] !== 1 && k[0] > from && (!next || k[0] < next.row[0]));
        if (q.row) { q.row[4] = q.n.t; q.row[5] = 1; }
      }
      if (q.row) from = q.row[0];
    });
  }
  for (const k of out) if (k[5] === 0 && !used.has(k) && extra-- <= 0) k[5] = 2; // more than the judge counted: not a mistake
  return out;
}

// One try against what the notes ask for: its keys, mistakes, where the bars begin and where he stopped to think.
function tryReport(row, x, o) {
  const e = o.tries.get(x.id), song = songFor(x, o);
  const head = { attempt_id: x.id, song: song ? titleOf(song) : x.song, song_id: x.song, arrangement_id: x.arr || null, variant: x.pid || null, bars: [x.from + 1, x.to], hands: HANDS[x.hands] || x.hands, mode: MODES[x.mode] || MODES.notes, target_bpm: x.bpm || (song && song.bpm) || null, tempo_percent: x.tempo || null, mistakes_counted: x.errs || 0, end: x.end || (e && e.end) || 'done', full_piece: !!x.full };
  if (!e || !song) return { ...head, details: 'The keys of this try are not on this device any more' };
  const bs = bars(song), flats = !!song.flats, off = o.offset.ms, zero = row.from || 0, at = (ms) => (x.a + ms + off - zero) / 1000;
  const name = (m) => noteLabel(m, flats);
  let written = song.notes.filter((n) => (x.hands === 'B' || n.h === x.hands) && barAt(bs, n.t) >= x.from && barAt(bs, n.t) < x.to);
  written = winNotes(written, e.win);
  const timed = x.mode === 'perf' || x.mode === 'rhythm', judged = timed && e.extra != null && Array.isArray(e.rhythm);
  let rows = (e.keys || []).filter(Boolean).sort((a, b) => a[0] - b[0]);
  if (judged) rows = asJudged(rows, written, e.rhythm, e.extra);
  const keys = rows.map((k) => ({ t: r3(at(k[0])), midi: k[1], note: name(k[1]), velocity: k[2], hold_ms: k[3] == null ? null : Math.round(k[3]), beat: k[4] == null ? null : r3(k[4]), bar: k[4] == null ? null : barAt(bs, k[4]) + 1, result: RESULT[k[5]] || 'right' }));
  // the first right key of every written beat: what the times of bars and pauses come from
  const on = onsets(rows, at), pairs = perBeat(on);
  const beat = median(pairs.map((p) => p.dt / p.db)) || 60 / (head.target_bpm || 100), mean = meanBeat(on);
  // beat -> time: exact where a key was played there, else between its neighbours, else at his own pace
  const timeAt = (b) => {
    const hit = on.find((q) => Math.abs(q.b - b) < EPS);
    if (hit) return { t: hit.t, estimated: false };
    let lo = null, hi = null;
    for (const q of on) { if (q.b < b && (!lo || q.b > lo.b)) lo = q; if (q.b > b && (!hi || q.b < hi.b)) hi = q; }
    const t = lo && hi ? lo.t + ((b - lo.b) / (hi.b - lo.b)) * (hi.t - lo.t) : lo ? lo.t + (b - lo.b) * beat : hi ? hi.t - (hi.b - b) * beat : null;
    return t == null ? null : { t, estimated: true };
  };
  const reached = on.length ? Math.max(...on.map((q) => q.b)) : -1;
  const boundaries = [];
  for (let i = x.from; i < Math.min(x.to, bs.length) && bs[i].t <= reached + EPS; i++) { const w = timeAt(bs[i].t); if (w) boundaries.push({ bar: i + 1, t: r3(w.t), estimated: w.estimated }); }
  const expected = (b) => written.filter((n) => Math.abs(n.t - b) < EPS).map((n) => name(n.m));
  const mistakes = keys.filter((k) => k.result === 'wrong').map((k) => ({ t: k.t, bar: k.bar, beat: k.beat, kind: 'wrong key', played: k.note, written: k.beat == null ? [] : expected(k.beat) }));
  const missed = (b, names, kind = 'missed note', more = {}) => { const w = timeAt(b); mistakes.push({ t: w ? r3(w.t) : null, bar: barAt(bs, b) + 1, beat: r3(b), kind, played: null, written: names, ...more }); };
  if (judged) {
    // one mistake per issue of the judge, and the keys that belong nowhere
    mistakes.splice(0, mistakes.length, ...mistakes.filter((m) => m.beat == null));
    for (const i of e.rhythm) {
      const n = written[i.k];
      if (!n) continue;
      if (i.what === 'wrong' || i.what === 'miss') missed(n.t, [name(n.m)], i.what === 'wrong' ? 'wrong key' : 'missed note', i.what === 'wrong' ? { played: name(i.got) } : {});
      else missed(n.t, [name(n.m)], TIMING[i.what] || i.what, { off_by_ms: Math.round(i.ms || 0) });
    }
  } else if (timed) {
    for (const n of written) {
      if (n.t > reached + EPS || rows.some((k) => k[5] !== 0 && k[1] === n.m && k[4] != null && Math.abs(k[4] - n.t) < EPS)) continue;
      missed(n.t, [name(n.m)]);
    }
  } else {
    // Learn, Recall: the run went on past notes he left out (`lo` = [beat, keys, counted]); steps left in one go are one mistake
    let last = null;
    for (const [b, ids, n] of e.lo || []) {
      if (!n) continue; // a wrong key was counted for them
      if (last && !rows.some((k) => k[5] === 1 && k[4] > last.b + EPS && k[4] <= b + EPS)) last.m.written.push(...ids.map(name));
      else { missed(b, ids.map(name)); last = { m: mistakes[mistakes.length - 1] }; }
      last.b = b;
    }
  }
  mistakes.sort((a, b) => (a.t ?? 0) - (b.t ?? 0));
  const pauses = pairs.map((p) => ({ t: r3(p.a.t), until: r3(p.b.t), beat: r3(p.b.b), bar: barAt(bs, p.b.b) + 1, longer_by_s: r3(p.dt - p.db * beat) })).filter((p) => p.longer_by_s >= 1);
  return { ...head, ...(changed(x, song) ? { arrangement_changed_since: true } : {}), starts_at_s: r3(at(0)), actual_bpm: mean ? Math.round(60 / mean) : null, pace_bpm: pairs.length ? Math.round(60 / beat) : null, keys, mistakes, bar_starts: boundaries, pauses };
}

function scoreOf(x, o) {
  const song = songFor(x, o);
  if (!song) return null;
  const bs = bars(song), bpm = x.bpm || song.bpm, start = bs[x.from] ? bs[x.from].t : 0, e = o.tries.get(x.id);
  const notes = winNotes(song.notes.filter((n) => (x.hands === 'B' || n.h === x.hands) && barAt(bs, n.t) >= x.from && barAt(bs, n.t) < x.to), e && e.win);
  return {
    attempt_id: x.id, song: titleOf(song), key: song.keyName || null, hands: HANDS[x.hands] || x.hands, set_bpm: bpm, ...(changed(x, song) ? { arrangement_changed_since: true } : {}),
    bars: bs.slice(x.from, x.to).map((b) => ({ bar: b.i + 1, start_beat: r3(b.t), time_signature: `${b.num}/${b.den}` })),
    notes: notes.map((n) => { const b = barAt(bs, n.t); return { bar: b + 1, beat_in_bar: r3(n.t - bs[b].t + 1), beat: r3(n.t), time_at_set_tempo_s: r3(((n.t - start) * 60) / bpm), midi: n.m, note: noteLabel(n.m, !!song.flats), duration_beats: r3(n.d), hand: n.h }; }),
  };
}

// "69 bpm on average with the stops, 109 between them, set 80"
const speed = (x) => `about ${x.actual_bpm} bpm on average${x.pace_bpm > x.actual_bpm + 2 ? ` with the stops, ${x.pace_bpm} between them` : ''}, set ${x.target_bpm}`;
const many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

function summaryOf(row, tries, o, files) {
  const d = new Date(timeOf(row)), len = lenOf(row) / 1000, head = tries[0];
  const date = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) + ', ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const one = head && tries.every((x) => x.song_id === head.song_id);
  const mistakes = tries.flatMap((x) => x.mistakes || []), pauses = tries.flatMap((x) => x.pauses || []).sort((a, b) => b.longer_by_s - a.longer_by_s);
  const counted = tries.reduce((a, x) => a + (x.mistakes_counted || 0), 0);
  const out = [
    one ? `${head.song}, bars ${Math.min(...tries.map((x) => x.bars[0]))}-${Math.max(...tries.map((x) => x.bars[1]))}, ${head.hands}` : row.name,
    `${date}, day ${dayN(timeOf(row))} of playing`,
    `Length ${mmss(len)}${tries.length === 1 && head.actual_bpm ? `, ${speed(head)}` : tries.length > 1 ? `, ${tries.length} tries` : ''}`,
    tries.length ? `${many(counted, 'mistake')}, ${many(pauses.length, 'pause')} over 1 s longer than the pace` : 'No song tries: free playing or exercises, keys only as they were played',
    '',
  ];
  tries.forEach((x, i) => {
    if (tries.length > 1) out.push(`Try ${i + 1}: ${x.song}, bars ${x.bars[0]}-${x.bars[1]}, ${x.hands}, ${x.mode}, from ${mmss(x.starts_at_s || 0)}${x.actual_bpm ? `, ${speed(x)}` : ''}, ${many(x.mistakes_counted || 0, 'mistake')}`);
  });
  if (tries.length > 1) out.push('');
  out.push('Mistakes', ...(mistakes.length ? mistakes.map((m) => `${m.t == null ? '    ' : mmss(m.t)}  bar ${m.bar ?? '?'}  ${mistakeText(m)}`) : ['none']), '');
  out.push('Longest pauses', ...(pauses.length ? pauses.slice(0, 5).map((p) => `${mmss(p.t)}  bar ${p.bar}  ${p.longer_by_s.toFixed(1)} s`) : ['none']), '');
  out.push('Files', ...files.map(([n, what]) => `${n}  ${what}`), '');
  const off = o.offset;
  out.push('Times are from the start of the sound file. Piano: Roland FP-10, keys over Bluetooth MIDI. Sound: the microphone of the phone, so the room and any metronome click are in it.');
  out.push(row.keysOnly ? 'There is no sound: this try was played before the app recorded sound.'
    : off.from === 'none' && !off.hand ? 'Sound and keys were not lined up: the key times can be off from the sound by some tens of milliseconds or more.'
      : `Key times were moved by ${off.ms} ms to fit the sound (${off.from === 'own' ? 'measured on this recording' : off.from === 'none' ? 'not measured' : 'the usual value on this phone'}${off.hand ? `, ${off.hand} ms of it set by hand` : ''}). Not verified to sample accuracy.`);
  return out.join('\n') + '\n';
}

function midiOf(notes, pedal, bpm, sig) {
  const tick = (s) => Math.round(((s * bpm) / 60) * PPQ);
  return writeMidi({
    ppq: PPQ, tempos: [{ tick: 0, us: Math.round(60000000 / bpm) }], timeSigs: [{ tick: 0, num: sig.num, den: sig.den }],
    tracks: [{ name: 'Played', notes: notes.map((n) => ({ m: n.midi, tick: tick(n.t_on), dur: Math.max(1, tick(n.duration_s)), vel: Math.min(127, n.velocity) })), cc: pedal.map((p) => ({ tick: tick(p.t), c: 64, v: p.down ? 127 : 0 })) }],
  });
}

// sound: { file, format, lead (s of sound before time 0) } | null
export function report(row, o, sound = null) {
  const { notes, pedal } = played(row, o);
  const xs = row.tries || [], tries = xs.map((x) => tryReport(row, x, o)), first = songFor(xs[0], o);
  const files = [...(sound ? [[sound.file, 'the sound']] : []), ['performance.mid', 'every key and the pedal as played'], ['performance.json', 'keys, force, pedal, mistakes, bar starts, sync'], ['score.json', 'what the notes ask for'], ['summary.txt', 'this text']];
  const set = row.set || null;
  const json = {
    app: 'Piano', recording: {
      id: row.id, name: row.name, started: new Date(timeOf(row)).toISOString(), local_time: new Date(timeOf(row)).toString(), day_of_playing: dayN(timeOf(row)), duration_s: r3(lenOf(row) / 1000),
      recorded: row.keysOnly ? 'keys only' : row.mode === 'auto' ? 'by itself, one song try' : 'by hand', ...(row.why && row.why !== 'ok' ? { ended_early: row.why } : {}),
    },
    audio: sound ? { file: sound.file, format: sound.format, ...(sound.lead ? { time_zero_is_at_s: r3(sound.lead) } : {}), recorder: row.mime, kbps: row.kbps || null, clipped_samples: row.clip || 0 } : null,
    device: { browser: o.browser || null, ...(set ? { sample_rate: set.rate, channels: set.ch, echo_cancellation: set.ec, noise_suppression: set.ns, auto_gain: set.agc, microphone: set.mic || null } : {}) },
    sync: row.keysOnly ? null : { keys_moved_by_ms: o.offset.ms, from: o.offset.from, measured: row.sync || null, note: 'Not verified to sample accuracy' },
    first_key_at_s: notes.length ? notes[0].t_on : null,
    keys: notes, pedal, tries,
  };
  const score = { app: 'Piano', tries: xs.map((x) => scoreOf(x, o)).filter(Boolean) };
  const sig = (first && first.sigs && first.sigs[0]) || { num: 4, den: 4 };
  const bpm = (xs[0] && xs[0].bpm) || (first && first.bpm) || 120;
  return { base: fileBase(row, o), files, json, score, summary: summaryOf(row, tries, o, files), midi: midiOf(notes, pedal, bpm, sig) };
}
