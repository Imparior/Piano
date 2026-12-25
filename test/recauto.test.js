// Auto recording of song tries (audio stage 4): the recorder with spare files, what is kept, how sound and keys are lined up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryAudio } from '../js/rec/audiostore.js';
import { COMMIT, createRecorder, HIDE_MAX, IDLE, PRE, ROLL, TAIL } from '../js/rec/recorder.js';
import { bytesOf, fullByHand, keepTry, lenOf, offsetOf, overLimit, syncField, weekBest, weekN } from '../js/rec/keep.js';
import { micButton, recsHtml, storageHtml, settingsHtml, sheetBody } from '../js/recview.js';

const flush = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
const RULE = { full: true, keep: 30 };

// A fake phone: its clock moves only by go(ms); every running recorder gives a piece each 2 s of its own.
function phone(t) {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const P = { now: 1000, tracks: [], locked: false, quota: 10e9, level: 0.3, recs: [], done: [], lost: [], late: [], store: memoryAudio(), writes: 0, z0: 0 };
  class MR extends EventTarget {
    static isTypeSupported(m) { return /webm/.test(m); }
    constructor(s, o) { super(); this.state = 'inactive'; this.mimeType = o.mimeType; P.recs.push(this); }
    give() { if (this.ondataavailable) this.ondataavailable({ data: new Blob([new Uint8Array(64000)]) }); }
    start() { this.state = 'recording'; this.from = P.now; }
    requestData() { this.give(); }
    stop() { this.state = 'inactive'; this.give(); queueMicrotask(() => { if (this.onstop) this.onstop(); this.dispatchEvent(new Event('stop')); }); }
  }
  const put = P.store.chunk;
  P.store.chunk = async (...a) => { P.writes++; if (P.broken) throw new Error('disk'); return put(...a); };
  const env = {
    media: { getUserMedia: async () => { const k = { label: 'mic', getSettings: () => ({ sampleRate: 48000 }), stop() { k.stopped = true; } }; P.tracks.push(k); return { getAudioTracks: () => [k], getTracks: () => [k] }; } },
    MediaRecorder: MR, now: () => P.now, wall: () => 1.7e12 + P.now, estimate: async () => ({ quota: P.quota, usage: 0 }),
    lock: async () => { if (P.locked) return null; P.locked = true; return () => { P.locked = false; }; },
    meter: async (s, set, cb) => { P.meter = cb; return { close() { P.meter = null; }, wake() {} }; },
  };
  P.R = createRecorder({ store: P.store, env, on: { done: (row, why, lost, o) => P.done.push({ row, why, lost, ...o }), lost: (why, live) => P.lost.push([why, live]), row: (r) => P.late.push(r) } });
  P.go = async (ms) => {
    for (let i = 0; i < ms; i += 50) {
      P.now += 50;
      for (const r of P.recs) if (r.state === 'recording' && (P.now - r.from) % 2000 === 0) r.give();
      if (P.meter) P.meter({ peakL: P.level, peakR: P.level, clip: 0 });
      t.mock.timers.tick(50);
      await flush();
    }
  };
  P.live = () => P.recs.filter((r) => r.state === 'recording').length;
  // a key, held 100 ms; the first one of a try starts it, as the app does
  P.press = async (m = 60, first = false) => { P.R.key(P.now, m, 80, 5); if (first) P.on(P.now); await P.go(100); P.R.key(P.now, m, 0); };
  P.on = (t0) => { P.z0 = P.now; P.R.tryOn(t0, { z0: P.z0, row: () => ({ name: 'Song, bars 1–4' }), keep: (x) => keepTry(x, RULE) }); };
  P.play = async (ms) => { await P.press(60, true); for (let k = 100; k < ms - 100; k += 500) { await P.go(400); await P.press(62); } };
  P.off = async (o = {}) => { P.R.tryOff({ id: 't' + P.now, z0: P.z0, z1: P.now, errs: 0, n: 10, ...o }); await flush(); };
  P.arm = async () => { const r = await P.R.arm({ mode: 'auto', quality: 'high' }); await flush(); return r; };
  return P;
}
const rows = async (P) => (await P.store.list()).filter((r) => !r.del);

test('a try gets 2 s before its first note and 3 s after its last, whatever the wait before it', async (t) => {
  for (const wait of [5000, 29000, 31000, 33000, 95000]) {
    const P = phone(t);
    assert.deepEqual(await P.arm(), { ok: true, meter: true });
    assert.equal(P.R.state(), 'armed');
    await P.go(wait);
    assert.ok(P.live() <= 2);
    assert.equal(P.writes, 0, 'waiting writes nothing');
    const at = P.now;
    await P.play(40000);
    assert.equal(P.R.state(), 'rec');
    const end = P.now;
    await P.off();
    assert.equal(P.R.state(), 'tail');
    await P.go(TAIL + 500);
    assert.equal(P.R.state(), 'armed');
    const [r] = await rows(P);
    assert.equal(r.on - r.from, PRE, 'pre-roll after ' + wait);
    assert.equal(r.t + r.on, 1.7e12 + at);
    assert.ok(r.from <= ROLL + 3000, 'idle lead stays short: ' + r.from);
    assert.equal(r.ms - r.on, end - at + TAIL);
    assert.equal(r.tries.length, 1);
    assert.equal(r.tries[0].a, r.on, 'the zero of its key rows');
    assert.equal(r.ev.find((e) => e[0] >= r.on)[1], 60);
    assert.equal(P.done.length, 1);
    assert.ok(P.done[0].keep && P.done[0].auto && !P.done[0].lost);
    await P.R.off();
    assert.ok(P.tracks.every((k) => k.stopped) && !P.locked);
    assert.equal(P.live(), 0);
    t.mock.timers.reset();
  }
});

test('the first note right after the song opens: the file starts where the microphone did', async (t) => {
  const P = phone(t);
  await P.arm();
  await P.go(300);
  await P.play(31000);
  await P.off(); await P.go(4000);
  const [r] = await rows(P);
  assert.equal(r.from, 0);
  assert.equal(r.on, 300);
});

test('short tries leave nothing, not even a write; one of 10 s and more can be kept by hand', async (t) => {
  const P = phone(t);
  await P.arm();
  await P.go(3000);
  for (let i = 0; i < 20; i++) { await P.play(3000); await P.off(i % 2 ? { end: 'restarted' } : {}); await P.go(200); }
  await P.go(5000);
  assert.equal(P.writes, 0);
  assert.equal((await P.store.list()).length, 0);
  assert.equal(P.done.length, 0);
  await P.play(12000);
  await P.off({ end: 'restarted' });
  assert.equal(P.done.length, 1, 'said at once: he broke it off');
  assert.equal(P.done[0].keep, false);
  assert.ok(Math.abs(P.done[0].len - 12000) < 600);
  const [r] = await P.store.list();
  assert.ok(r.del && r.state === 'ok', 'hidden, waits for Keep it');
  assert.ok((await P.store.blob(r.id)).size > 64000 * 5);
});

test('a full piece is kept however short; bars of it are not', async (t) => {
  const P = phone(t);
  await P.arm(); await P.go(3000);
  await P.play(8000); await P.off({ full: true }); await P.go(4000);
  await P.play(8000); await P.off(); await P.go(4000);
  const l = await rows(P);
  assert.equal(l.length, 1);
  assert.equal(l[0].full, 1);
});

test('restart: the next try begins at once, each file has its own notes and the first is cut at the new first note', async (t) => {
  const P = phone(t);
  await P.arm(); await P.go(4000);
  await P.play(35000); await P.off(); // played to the end
  await P.go(700);
  const second = P.now;
  await P.play(33000); await P.off(); await P.go(4000);
  const [a, b] = (await rows(P)).sort((x, y) => x.t + x.on - y.t - y.on);
  assert.equal(a.t + a.ms, 1.7e12 + second, 'the tail ends where the next try starts');
  assert.equal(b.t + b.on, 1.7e12 + second);
  assert.equal(b.on - b.from, PRE, 'the spare file ran during the first try');
  assert.equal(a.tries.length, 1); assert.equal(b.tries.length, 1);
});

test('a chord held at the end rings on, but not for ever', async (t) => {
  const P = phone(t);
  await P.arm(); await P.go(3000);
  await P.play(31000);
  P.R.key(P.now, 48, 80);
  const end = P.now;
  await P.off();
  await P.go(4000);
  assert.equal(P.R.state(), 'tail');
  P.R.key(P.now, 48, 0);
  const up = P.now;
  await P.go(3500);
  assert.equal((await rows(P))[0].t + (await rows(P))[0].ms, 1.7e12 + up + TAIL);
  await P.play(31000); P.R.key(P.now, 48, 80);
  const e2 = P.now; await P.off(); await P.go(9000);
  const r = (await rows(P)).at(-1);
  assert.ok(r.t + r.ms - 1.7e12 - e2 <= 8300 && end < e2);
});

test('he leaves the song: the last notes ring out, then the microphone is let go; back at once keeps it open', async (t) => {
  const P = phone(t);
  await P.arm(); await P.go(3000);
  await P.play(31000); await P.off({ end: 'left' });
  P.R.disarm();
  assert.equal(P.R.state(), 'tail');
  await P.go(1000);
  assert.ok(!P.tracks[0].stopped);
  await P.go(2500);
  assert.equal(P.R.state(), 'idle');
  assert.ok(P.tracks[0].stopped && !P.locked);
  assert.equal((await rows(P)).length, 1);
  await P.arm(); await P.go(3000); await P.play(31000); await P.off();
  P.R.disarm(); await P.go(500); await P.arm(); await P.go(4000);
  assert.equal(P.R.state(), 'armed');
  assert.equal(P.tracks.length, 2, 'the same microphone');
  P.R.disarm();
  assert.equal(P.R.state(), 'idle');
});

test('a long silence inside a try does not fill the phone; the rest of the try goes into a second file', async (t) => {
  const P = phone(t);
  await P.arm(); await P.go(3000);
  await P.play(32000);
  await P.go(IDLE * 3);
  assert.equal(P.R.state(), 'armed');
  const [a] = await rows(P);
  assert.ok(lenOf(a) < 32000 + PRE + TAIL + 1000, 'the silence is cut off: ' + lenOf(a));
  for (let i = 0; i < 70; i++) { await P.press(64); await P.go(400); }
  await P.off({ full: true }); await P.go(4000);
  const l = await rows(P);
  assert.equal(l.length, 2);
  assert.ok(l.every((r) => r.tries.length === 1 && r.tries[0].part && !r.full), 'both know the try, neither is the full piece');
  assert.equal(P.late.length, 1);
});

test('the phone takes the microphone in the middle: what was played is there, the try is linked when it ends', async (t) => {
  const P = phone(t);
  await P.arm(); await P.go(3000);
  await P.play(40000);
  P.tracks[0].onended(); await flush();
  assert.deepEqual(P.lost, [['mic', true]]);
  assert.equal(P.R.state(), 'idle');
  await P.go(5000);
  await P.off({ full: true });
  const [r] = await rows(P);
  assert.equal(r.why, 'mic');
  assert.equal(r.tries[0].part, 1);
  assert.ok(!r.full);
  await P.arm(); await P.go(3000);
  P.level = 0; await P.go(3500);
  assert.deepEqual(P.lost[1], ['silent', false], 'silence while waiting is said too');
});

test('away from the app: waiting lets the microphone go, a try goes on if the sound is real', async (t) => {
  const P = phone(t);
  await P.arm(); await P.go(3000);
  P.R.hide(); await flush();
  assert.equal(P.R.state(), 'idle');
  assert.equal(P.lost.length, 0);
  await P.arm(); await P.go(3000); await P.play(20000);
  P.R.hide(); await P.go(1000); P.R.back();
  assert.equal(P.R.state(), 'rec');
  await P.play(15000);
  P.R.hide(); await P.off({ end: 'restarted' }); await flush();
  assert.equal(P.R.state(), 'idle');
  await P.arm(); await P.go(3000); await P.play(35000);
  P.R.hide(); await P.go(HIDE_MAX + 500);
  assert.deepEqual(P.lost, [['hidden', true]]);
});

test('Stop on the pill ends this try only; the disk that fails is said', async (t) => {
  const P = phone(t);
  await P.arm(); await P.go(3000); await P.play(5000);
  await P.R.stop();
  assert.ok(P.done[0].user && !P.done[0].keep, 'even a short one is answered');
  assert.equal(P.R.state(), 'armed');
  await P.off();
  await P.play(COMMIT + 4000);
  P.broken = true; await P.go(5000);
  assert.equal(P.lost[0][0], 'store');
  assert.equal(P.R.state(), 'idle');
  assert.ok(!P.locked);
});

test('a crash in the middle of a try leaves its file with the place of the first note', async (t) => {
  const P = phone(t);
  await P.arm(); await P.go(5000); await P.play(20000);
  P.locked = false;
  const [r] = await createRecorder({ store: P.store, env: { lock: async () => () => {} } }).recover();
  assert.equal(r.why, 'cut');
  assert.equal(r.on - r.from, PRE);
  assert.ok(r.ms - r.on > 16000);
});

test('by hand: every try inside the recording is listed with its place', async (t) => {
  const P = phone(t);
  await P.R.start({ mode: 'man' }); await P.go(2000);
  for (let i = 0; i < 3; i++) { await P.press(60, true); await P.go(900); await P.off(); await P.go(500); }
  await P.press(60, true); await P.go(900);
  const row = await P.R.stop();
  assert.deepEqual(row.tries.map((x) => x.a), [2000, 3500, 5000]);
  await P.go(300); await P.off(); await flush();
  assert.equal((await P.store.get(row.id)).tries.length, 4, 'the one that ended after Stop too');
});

/* ---------- rules ---------- */
const D = (n, h = 20) => new Date(2026, 11, 7 + n, h).getTime();
const take = (id, t, o = {}, r = {}) => ({ id, t, mode: 'auto', ms: 200000, bytes: 6e6, full: 1, tries: [{ id, song: 'shchedryk', hands: 'B', errs: 5, n: 500, full: true, ...o }], ...r });

test('what is kept', () => {
  const c = { full: true, keep: 30 };
  assert.ok(keepTry({ ms: 30000 }, c) && !keepTry({ ms: 29000 }, c) && keepTry({ ms: 9000, full: true }, c));
  assert.ok(!keepTry({ ms: 9e5 }, { full: true, keep: 0 }) && !keepTry({ ms: 9000, full: true }, { full: false, keep: 15 }));
});

test('by hand: a whole piece is a full take, a long session with one in it is not', () => {
  const r = { mode: 'man', ms: 200000, tries: [{ full: true, a: 4000, z: 190000 }] };
  assert.ok(fullByHand(r));
  assert.ok(!fullByHand({ ...r, ms: 900000 }) && !fullByHand({ ...r, full: 1 }) && !fullByHand({ ...r, mode: 'auto' }) && !fullByHand({ mode: 'man', ms: 5000 }));
  assert.ok(!fullByHand({ ...r, tries: [{ full: true, part: 1, a: 4000, z: 190000 }] }), 'only a part of it is in the file');
});

test('one take a week: main piece, both hands, fewest mistakes, then the later one', () => {
  assert.equal(weekN(D(1)), 1); assert.equal(weekN(D(7)), 1); assert.equal(weekN(D(8)), 2); assert.equal(weekN(D(18)), 3);
  const l = [take('a', D(15)), take('b', D(16), { errs: 2 }), take('c', D(17), { errs: 2 }), take('d', D(17), { errs: 0, song: 'ode' }), take('e', D(18), { errs: 0, hands: 'R' }), take('f', D(8), { errs: 0 }), take('g', D(18), { errs: 0 }, { full: 0 })];
  assert.equal(weekBest(l, 3, 'shchedryk').id, 'c');
  assert.equal(weekBest(l.map((r) => (r.id === 'c' ? { ...r, off: 1 } : r)), 3, 'shchedryk').id, 'b');
  assert.equal(weekBest(l, 4), null);
  assert.equal(weekBest([take('x', D(15), { n: 535, errs: 18 }), take('y', D(16), { n: 84, errs: 0, song: 'ode' })], 3).id, 'x', 'no main piece: the bigger one');
});

test('the limit takes the oldest automatic ones without a star, never the rest', () => {
  const G = 1073741824, l = [take('man', 1, {}, { mode: 'man', bytes: G }), take('star', 2, {}, { star: 1, bytes: G }), take('wk', 3, {}, { wk: 1, bytes: G }), take('a', 4, {}, { bytes: G / 2 }), take('b', 5, {}, { bytes: G / 2 }), take('c', 6, {}, { bytes: G / 2 })];
  assert.equal(bytesOf(l), 4.5 * G);
  assert.deepEqual(overLimit(l, 10), []);
  assert.deepEqual(overLimit(l, 0), []);
  assert.deepEqual(overLimit(l, 4.4).map((r) => r.id), ['a', 'b'], 'down to a tenth under the limit');
  assert.deepEqual(overLimit(l, 2).map((r) => r.id), ['a', 'b', 'c']);
});

test('sound and keys: only a sure offset counts, else the usual one of the phone', () => {
  const y = { total: 100, offset: 0.0842, ratio: 0.5, matched: 92, dev: 0.004, dev90: 0.011, first: 0.083, last: 0.085 };
  assert.equal(syncField(y, 1000).off, 84);
  assert.equal(syncField({ ...y, matched: 40 }, 1000).off, null);
  assert.equal(syncField({ ...y, ratio: 0.97 }, 1000).why, 'unsure');
  assert.equal(syncField({ total: 3, offset: null }, 1000).why, 'few');
  const l = [80, 84, 200].map((off) => ({ sync: { off } }));
  assert.deepEqual(offsetOf({ sync: { off: 12 } }, l), { ms: 12, from: 'own' });
  assert.deepEqual(offsetOf({}, l), { ms: 84, from: 'usual' });
  assert.deepEqual(offsetOf({}, []), { ms: 0, from: 'none' });
});

test('words on the screens', () => {
  assert.match(micButton({ st: 'armed', mode: 'auto', perm: 'granted' }), /recb auto armed.*Recording: automatic/);
  assert.match(micButton({ st: 'tail', mode: 'auto', ms: 65000 }), /on tail.*1:05/);
  const c = { mode: 'auto', q: 'high', full: true, keep: 30, weekly: true, lim: 10, when: 'ask' };
  assert.match(sheetBody({ can: true, st: 'idle', mode: 'auto', perm: 'granted', c, n: 0, note: '' }), /Kept: full pieces and tries over 30 s/);
  assert.match(settingsHtml({ can: true, mode: 'auto', c, perm: 'granted', n: 1, used: 1 }), /Keep other tries longer than/);
  assert.match(storageHtml({ can: true, c, n: 1, used: 1, folder: { can: true, name: '' } }), /Limit[\s\S]*Copy to a phone folder[\s\S]*Choose/);
  const h = recsHtml({ rows: [{ r: take('a', D(17), {}, { from: 20000, ms: 90000, name: 'x', wk: 3 }), len: 70000, errs: 2, bpm: 71, keys: 0 }], weeks: [], filt: 'all', folder: {}, used: 1, ready: true });
  assert.match(h, /1:10/);
  assert.match(h, /Week 3/);
});
