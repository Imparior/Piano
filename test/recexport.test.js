// The export of a recording (audio stage 5): the cut sound files, the ZIP, the MIDI and the words for another AI.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cutSound, opusSamples, oggCrc, readWebm, wav16 } from '../js/rec/audiofile.js';
import { crc32, zip } from '../js/rec/zip.js';
import { averageBpm, fileBase, keysRow, mistakeText, report } from '../js/rec/report.js';
import { makeSong } from '../js/engine/song.js';
import { songHash } from '../js/engine/attempts.js';
import { parseMidi } from '../js/engine/midifile.js';

/* a WebM the way MediaRecorder writes it: segment and clusters of unknown size, one unlaced block at a time */
const el = (id, data) => [...id, 0x01, 0, 0, 0, 0, (data.length >> 16) & 255, (data.length >> 8) & 255, data.length & 255, ...data];
const open = (id) => [...id, 0x01, 255, 255, 255, 255, 255, 255, 255];
const str = (s) => [...s].map((c) => c.charCodeAt(0));
function webm(codec, priv, blocks, extra = []) {
  const track = el([0xae], [...el([0x86], str(codec)), ...(priv ? el([0x63, 0xa2], priv) : []), ...extra]);
  return new Uint8Array([...el([0x1a, 0x45, 0xdf, 0xa3], str('webm')), ...open([0x18, 0x53, 0x80, 0x67]), ...el([0x16, 0x54, 0xae, 0x6b], track),
    ...open([0x1f, 0x43, 0xb6, 0x75]), ...el([0xe7], [0]), ...blocks.flatMap((b, i) => el([0xa3], [0x81, 0, i & 127, 0x80, ...b]))]);
}
const HEAD = [...str('OpusHead'), 1, 1, 0x38, 0x01, 0x80, 0xbb, 0, 0, 0, 0, 0]; // mono, pre-skip 312, 48 kHz
const packet = (n) => [0x78 | 0, ...Array(100 + (n % 5)).fill(n & 255)]; // config 15: a 20 ms hybrid frame

function oggPages(bytes) {
  const out = [];
  for (let at = 0; at < bytes.length;) {
    const v = new DataView(bytes.buffer, bytes.byteOffset + at), n = bytes[at + 26], laces = bytes.subarray(at + 27, at + 27 + n);
    const body = laces.reduce((a, x) => a + x, 0), page = bytes.slice(at, at + 27 + n + body), crc = v.getUint32(22, true);
    page.fill(0, 22, 26);
    assert.equal(oggCrc(page), crc, 'page checksum');
    out.push({ flags: bytes[at + 5], granule: v.getUint32(6, true), packets: laces.filter((x) => x < 255).length, body: bytes.subarray(at + 27 + n, at + 27 + n + body) });
    at += 27 + n + body;
  }
  return out;
}
const join = (l) => new Uint8Array(l.flatMap((x) => [...x]));

test('Opus is cut into Ogg without encoding again: pre-skip and the last position say where', () => {
  assert.equal(opusSamples(new Uint8Array(packet(0))), 960);
  assert.equal(opusSamples(new Uint8Array([0x0b, 3])), 960 * 3);
  const w = webm('A_OPUS', HEAD, Array.from({ length: 500 }, (_, i) => packet(i))); // 10 s
  assert.equal(readWebm(w).blocks.length, 500);
  const cut = cutSound(w, 4000, 7000);
  assert.equal(cut.ext, 'ogg');
  const p = oggPages(join(cut.data));
  assert.equal(p[0].flags, 2);
  assert.equal(p[p.length - 1].flags, 4);
  const skip = p[0].body[10] | (p[0].body[11] << 8);
  assert.ok(skip >= 3840 && skip < 3840 + 960 + 312, 'at least 80 ms for the decoder to settle');
  assert.equal(p[p.length - 1].granule - skip, 3 * 48000, 'three seconds are heard');
  const whole = oggPages(join(cutSound(w).data));
  assert.equal(whole[0].body[10] | (whole[0].body[11] << 8), 312);
  assert.equal(whole.slice(2).reduce((a, x) => a + x.packets, 0), 500);
});

test('a file a crash cut, lossless sound and what is neither', () => {
  const w = webm('A_OPUS', HEAD, Array.from({ length: 50 }, (_, i) => packet(i)));
  assert.equal(readWebm(w.subarray(0, w.length - 40)).blocks.length, 49);
  const f = (a) => [...new Uint8Array(new Float32Array(a).buffer)];
  const rate = [...new Uint8Array(new Float32Array([48000]).buffer)].reverse();
  const pcm = webm('A_PCM/FLOAT/IEEE', null, [f(Array(480).fill(0.25)), f(Array(480).fill(-0.5))], el([0xe1], [...el([0xb5], rate), ...el([0x9f], [1])]));
  const cut = cutSound(pcm, 5, 15), bytes = join(cut.data), v = new DataView(bytes.buffer);
  assert.equal(cut.ext, 'wav');
  assert.equal(v.getUint16(20, true), 3, 'float, nothing is rounded');
  assert.equal(v.getUint32(40, true), 480 * 4);
  assert.equal(v.getFloat32(44, true), 0.25);
  assert.equal(v.getFloat32(bytes.length - 4, true), -0.5);
  assert.equal(cutSound(new Uint8Array([1, 2, 3, 4])), null);
});

test('WAV of decoded sound is 16 bit', () => {
  const b = join(wav16([new Float32Array([0, 1, -1, 2])], 48000)), v = new DataView(b.buffer);
  assert.equal(v.getUint32(24, true), 48000);
  assert.equal(v.getUint16(34, true), 16);
  assert.deepEqual([0, 1, 2, 3].map((i) => v.getInt16(44 + i * 2, true)), [0, 32767, -32767, 32767]);
});

test('the ZIP is a real one', async () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const z = new Uint8Array(await (await zip([{ name: 'a.txt', data: 'hello' }, { name: 'b.bin', data: new Uint8Array([1, 2, 3]) }])).arrayBuffer());
  const v = new DataView(z.buffer), end = z.length - 22;
  assert.equal(v.getUint32(end, true), 0x06054b50);
  assert.equal(v.getUint16(end + 10, true), 2);
  const dir = v.getUint32(end + 16, true);
  assert.equal(v.getUint32(dir, true), 0x02014b50);
  assert.equal(new TextDecoder().decode(z.subarray(30, 35)), 'a.txt');
  assert.equal(new TextDecoder().decode(z.subarray(35, 40)), 'hello');
});

/* one try of two bars, one wrong key, a stop of 2 s before the last bar */
const song = { ...makeSong({ id: 'tune', title: 'Tune (test)', bpm: 60, rh: 'C4:1 D4:1 E4:1 F4:1 | G4:1 A4:1 B4:1 C5:1 | D5:1 E5:1 F5:1 G5:1', lh: '' }) };
const keys = [[0, 60, 70, 500, 0, 1], [1000, 62, 71, 500, 1, 1], [2000, 64, 72, 500, 2, 1], [2500, 66, 40, 100, 3, 0], [3000, 65, 73, 500, 3, 1], [4000, 67, 74, 500, 4, 1], [5000, 69, 75, 500, 5, 1], [8000, 71, 76, 500, 6, 1], [9000, 72, 77, 500, 7, 1]];
const attempt = { id: 'e1', t: new Date(2026, 11, 24, 22, 45, 30).getTime(), song: 'tune', range: '0-2', hands: 'R', mode: 'notes', bpm: 60, tempo: 100, errs: 1, ms: 9500, keys, ped: [[500, 1], [1500, 0]], arr: songHash(song) };
const songOf = (id) => (id === 'tune' ? song : null);
const row = { id: 'r1', t: new Date(2026, 11, 24, 22, 45).getTime(), name: 'Tune', mode: 'auto', mime: 'audio/webm;codecs=opus', ms: 20000, from: 3000, kbps: 256, set: { rate: 48000, ch: 1 }, full: false,
  tries: [{ id: 'e1', song: 'tune', arr: songHash(song), from: 0, to: 2, hands: 'R', mode: 'notes', bpm: 60, tempo: 100, errs: 1, n: 9, a: 5000 }],
  ev: keys.flatMap((k) => [[5000 + k[0], k[1], k[2], 20], [5000 + k[0] + k[3], k[1], 0, 20]]).concat([[5500, -64, 1], [6500, -64, 0]]).sort((a, b) => a[0] - b[0]) };
const about = { tries: new Map([['e1', attempt]]), songOf, offset: { ms: 40, from: 'own' }, browser: 'test' };

test('the export: times from the start of the sound, shifted by the offset', () => {
  const r = report(row, about, { file: 'performance.wav', format: 'WAV', lead: 0 });
  assert.equal(r.base, 'Tune_2026-12-24_22-45_M1-2');
  const j = r.json, t = j.tries[0];
  assert.equal(j.recording.duration_s, 17);
  assert.equal('ended_early' in report({ ...row, why: 'ok' }, about).json.recording, false);
  assert.equal(report({ ...row, why: 'mic' }, about).json.recording.ended_early, 'mic');
  assert.equal(j.keys.length, 9);
  assert.deepEqual([j.keys[0].t_on, j.keys[0].note, j.keys[0].velocity, j.keys[0].duration_s], [2.04, 'C4', 70, 0.5]);
  assert.equal(j.first_key_at_s, 2.04);
  assert.deepEqual(j.pedal.map((p) => [p.t, p.down]), [[2.54, true], [3.54, false]]);
  assert.deepEqual([t.actual_bpm, t.pace_bpm], [47, 60]); // with the stop, and between the notes
  assert.match(r.summary, /about 47 bpm on average with the stops, 60 between them, set 60/);
  assert.deepEqual(t.mistakes.map((m) => [m.bar, m.played, m.written]), [[1, 'F♯4', ['F4']]]);
  assert.deepEqual(t.bar_starts.map((b) => [b.bar, b.t, b.estimated]), [[1, 2.04, false], [2, 6.04, false]]);
  assert.deepEqual(t.pauses, [{ t: 7.04, until: 10.04, beat: 6, bar: 2, longer_by_s: 2 }]);
  assert.equal(r.score.tries[0].notes.length, 8, 'the bars played, not the third one');
  assert.equal(r.score.tries[0].notes[4].time_at_set_tempo_s, 4);
  assert.match(r.summary, /Tune, bars 1-2, right hand/);
  assert.match(r.summary, /Thu, Dec 24, 2026, 10:45 PM, day 17/);
  assert.match(r.summary, /1 mistake, 1 pause over 1 s/);
  assert.match(r.summary, /bar 1 {2}played F♯4, written F4/);
  assert.match(r.summary, /moved by 40 ms/);
  const m = parseMidi(r.midi);
  assert.equal(m.tracks.flatMap((x) => x.notes).length, 9);
});

test('a try from before the microphone: the same files without sound', () => {
  const k = keysRow(attempt, song);
  assert.equal(k.ms, 9500);
  assert.equal(k.t, attempt.t - 9500);
  assert.equal(k.name, 'Tune, bars 1–2');
  const r = report(k, { ...about, offset: { ms: 0, from: 'none' } });
  assert.equal(r.json.audio, null);
  assert.equal(r.json.keys.length, 9);
  assert.equal(r.json.keys[1].t_on, 1);
  assert.match(r.summary, /There is no sound/);
  assert.equal(averageBpm(attempt), 47);
});

const reportOf = (e, mode = 'notes') => report({ ...row, tries: [{ ...row.tries[0], mode, errs: e.errs }] }, { ...about, tries: new Map([['e1', { ...attempt, mode, ...e }]]) });

test('notes left out in Learn are mistakes: as many as the app counted', () => {
  // bars 1-2 without beats 2, 3 (one leave), 5 (a leave of its own) and 6 (paid for by the wrong key)
  const e = { errs: 3, keys: [[0, 60, 70, 500, 0, 1], [1000, 62, 71, 500, 1, 1], [4000, 67, 74, 500, 4, 1], [6000, 66, 40, 100, 6, 0], [7000, 72, 77, 500, 7, 1]], lo: [[2, [64], 1], [3, [65], 1], [5, [69], 1], [6, [71], 0]] };
  const r = reportOf(e), t = r.json.tries[0];
  assert.equal(t.mistakes.length, e.errs);
  assert.deepEqual(t.mistakes.map((m) => [m.kind, m.beat, m.played, m.written]), [['missed note', 2, null, ['E4', 'F4']], ['missed note', 5, null, ['A4']], ['wrong key', 6, 'F♯4', ['B4']]]);
  assert.match(r.summary, /bar 1 {2}missed, written E4 F4/);
});

test('Perform: the mistakes are those of its judge, not the marks of the run', () => {
  // he dragged: the run called the last keys wrong, the judge heard one late note, one wrong key and one missed note
  const e = { errs: 4, extra: 1, rhythm: [{ bar: 0, n: 3, m: 64, what: 'late', ms: 275, k: 2 }, { bar: 1, n: 2, m: 69, what: 'wrong', got: 70, ms: 0, k: 5 }, { bar: 1, n: 3, m: 71, what: 'miss', ms: 0, k: 6 }],
    keys: [[0, 60, 70, 500, 0, 1], [1000, 62, 71, 500, 1, 1], [2300, 64, 72, 500, 2, 1], [3300, 65, 73, 500, null, 0], [4300, 67, 74, 500, null, 0], [5300, 70, 75, 500, null, 0], [6100, 48, 75, 500, null, 0], [7300, 72, 77, 500, null, 0]] };
  const r = reportOf(e, 'perf'), t = r.json.tries[0];
  assert.equal(t.mistakes.length, e.errs);
  assert.deepEqual(t.mistakes.filter((m) => m.beat != null).map((m) => [m.kind, m.beat, m.played, m.written[0]]), [['late', 2, null, 'E4'], ['wrong key', 5, 'A♯4', 'A4'], ['missed note', 6, null, 'B4']]);
  assert.deepEqual(t.keys.map((k) => [k.beat, k.result]), [[0, 'right'], [1, 'right'], [2, 'right'], [3, 'right'], [4, 'right'], [5, 'wrong'], [null, 'wrong'], [7, 'right']]);
  assert.deepEqual(t.mistakes.map((m) => mistakeText(m)).slice(0, 2), ['E4 late by 275 ms', 'played A♯4, written A4']);
  assert.match(r.summary, /bar 1 {2}E4 late by 275 ms/);
});

test('names: his own name wins, several songs have no bars', () => {
  assert.equal(fileBase({ ...row, renamed: 1, name: 'First full one / take 2' }, about), 'First_full_one_take_2_2026-12-24_22-45_M1-2');
  assert.equal(fileBase({ t: row.t, ms: 1000, name: 'Practice, By feel' }, about), 'Practice_2026-12-24_22-45');
});
