// The text of one recording for the backup repository (0.97.0): what another AI reads there instead of the export ZIP.
// Summary, then per song try bar by bar what is written and what was played. No sound: that never leaves the phone this
// way. Pure: no DOM, no store. It is made from report() of report.js, so times and mistakes are those of the export.
import { report, mistakeText, mmss } from './report.js';
import { timeOf, lenOf } from './keep.js';

export const TEXT_V = 1; // raise it to have every recording written again
export const recDir = (dev) => 'recordings/' + dev;
export const recIndexPath = (dev) => recDir(dev) + '.md';

const p2 = (n) => String(n).padStart(2, '0');
const stamp = (t) => { const d = new Date(t); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}_${p2(d.getHours())}-${p2(d.getMinutes())}-${p2(d.getSeconds())}`; };
// The file name comes from the time alone, so a new name or a try added later rewrites the same file.
export const recPath = (dev, row) => `${recDir(dev)}/${stamp(timeOf(row))}.md`;

// Changes when the text would change: the row, and whether the tries it names are on this device yet (have = Set of ids).
export function recSig(row, have) {
  const s = JSON.stringify([TEXT_V, row.name, row.ms, row.from || 0, row.why || '', (row.sync && row.sync.off) ?? null, row.nudge || 0, !!row.full, (row.ev || []).length, row.tries || [], (row.tries || []).map((x) => have.has(x.id))]);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

const s2 = (x) => x.toFixed(2);
const num = (x) => String(Math.round(x * 100) / 100);
const held = (ms) => (ms == null ? '' : ` ${s2(ms / 1000)}s`);

function tryText(x, score, n) {
  const out = [`## Try ${n}: ${x.song}, bars ${x.bars[0]}-${x.bars[1]}, ${x.hands}, ${x.mode}, set ${x.target_bpm} bpm`, ''];
  if (x.details) return [...out, x.details, ''];
  if (x.arrangement_changed_since) out.push('The arrangement was changed after this try: the written notes are the new ones.', '');
  const starts = new Map(x.bar_starts.map((b) => [b.bar, b])), sb = new Map((score ? score.bars : []).map((b) => [b.bar, b]));
  const barOfTime = (t) => x.bar_starts.reduce((a, b) => (b.t <= t + 0.05 ? b.bar : a), x.bars[0]);
  const keys = new Map(), put = (m, bar, v) => { if (!m.has(bar)) m.set(bar, []); m.get(bar).push(v); };
  for (const k of x.keys) put(keys, k.bar ?? barOfTime(k.t), k);
  const mist = new Map(), pause = new Map();
  for (const m of x.mistakes) put(mist, m.bar ?? barOfTime(m.t || 0), m);
  for (const p of x.pauses) put(pause, p.bar, p);
  const last = Math.max(x.bars[0] - 1, ...x.bar_starts.map((b) => b.bar), ...keys.keys(), ...mist.keys());
  for (let bar = x.bars[0]; bar <= Math.min(last, x.bars[1]); bar++) {
    const at = starts.get(bar), info = sb.get(bar);
    out.push(`### Bar ${bar}${at ? `, at ${s2(at.t)} s${at.estimated ? ' (estimated)' : ''}` : ''}`);
    const written = score ? score.notes.filter((q) => q.bar === bar) : [];
    if (written.length) out.push('written: ' + written.map((q) => `${num(q.beat_in_bar)} ${q.hand} ${q.note} ${num(q.duration_beats)}`).join(' | '));
    const played = keys.get(bar) || [];
    out.push('played: ' + (played.length ? played.map((k) => `${s2(k.t)} ${k.note} v${k.velocity}${held(k.hold_ms)}${k.beat != null && info ? ` @${num(k.beat - info.start_beat + 1)}` : ''}${k.result === 'right' ? '' : ' ' + k.result.toUpperCase()}`).join(' | ') : 'nothing'));
    if (mist.has(bar)) out.push('mistakes: ' + mist.get(bar).map((m) => mistakeText(m)).join(' | '));
    if (pause.has(bar)) out.push('stopped: ' + pause.get(bar).map((p) => `${p.longer_by_s.toFixed(1)} s longer than the pace`).join(' | '));
    out.push('');
  }
  if (last < x.bars[1]) out.push(`Bars ${Math.max(x.bars[0], last + 1)}-${x.bars[1]} were not reached.`, '');
  return out;
}

// o = what report() takes. -> { text, line (its line in the index) }
export function recText(row, o) {
  const { json, score, summary } = report(row, o, null);
  // the export's words about the sound file and how it was lined up say nothing without the sound
  const [title, ...rest] = summary.replace(/\nFiles\n[\s\S]*?\n\n/, '\n').replace(/\nTimes are from [\s\S]*$/, '\nPiano: Roland FP-10, keys over Bluetooth MIDI.').trimEnd().split('\n');
  const out = [`# ${row.renamed ? row.name + ': ' : ''}${title}`, '', ...rest, '',
    'How to read: the sound stays on the phone, this text is all that is here. All times are seconds from the start of the recording. "written" = beat in the bar, hand (R right, L left), note, length in beats. "played" = time, note, force 1-127, how long held, @beat in the bar it was taken for; WRONG, EXTRA or ECHO after a key that was not the written one.', ''];
  json.tries.forEach((x, i) => out.push(...tryText(x, score.tries.find((s) => s.attempt_id === x.attempt_id), i + 1)));
  // keys that belong to no song try: free playing, exercises, what was played between two tries
  const inTry = json.tries.flatMap((x) => x.keys || []);
  const other = json.keys.filter((k) => !inTry.some((q) => q.midi === k.midi && Math.abs(q.t - k.t_on) < 0.06));
  if (other.length) {
    out.push(json.tries.length ? '## Keys outside the song tries' : '## Keys as played', '', 'time, note, force, how long held; one line per 5 s', '');
    const lines = new Map();
    for (const k of other) { const g = Math.floor(k.t_on / 5); if (!lines.has(g)) lines.set(g, []); lines.get(g).push(`${s2(k.t_on)} ${k.note} v${k.velocity}${held(k.duration_s * 1000)}`); }
    for (const l of lines.values()) out.push(l.join(' | '));
    out.push('');
  }
  if (json.pedal.length) out.push('## Pedal', '', json.pedal.map((p) => `${s2(p.t)} ${p.down ? 'down' : 'up'}`).join(' | '), '');
  const n = json.tries.reduce((a, x) => a + (x.mistakes_counted || 0), 0), errs = json.tries.length ? `, ${n} mistake${n === 1 ? '' : 's'}` : '';
  const file = recPath('', row).split('/').pop();
  const d = stamp(timeOf(row));
  return { text: out.join('\n'), file, line: `${d.slice(0, 10)} ${d.slice(11, 16).replace('-', ':')} · ${String(row.renamed ? row.name : title).replace(/[[\]\n]/g, ' ')} · ${mmss(lenOf(row) / 1000)}${errs}` };
}

// The list of one device's recordings, newest first. It only grows: a line of the repository's copy stays when the
// phone no longer has that recording. lines = [{ file, line }] written now; old = the text in the repository or ''.
export function recIndex(dev, old, lines) {
  const all = new Map();
  for (const l of String(old || '').split('\n')) { const m = /^- \[(.*)\]\([^)]*\/([\w-]+\.md)\)$/.exec(l); if (m) all.set(m[2], m[1]); }
  for (const l of lines) all.set(l.file, l.line);
  return ['# Piano recordings', '', 'One text file per recording made on this device, newest first: summary, the written notes and what was played, bar by bar. The sound itself is only on the phone.', '',
    ...[...all].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([file, line]) => `- [${line}](${dev}/${file})`), ''].join('\n');
}
