import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryAudio } from '../js/rec/audiostore.js';
import { createRecorder, HIDE_MAX, pickMime } from '../js/rec/recorder.js';
import { clock, dayN, micButton, recsHtml } from '../js/recview.js';

// A fake phone: its clock moves only by go(ms); the recorder gives a piece every 2 s of that clock.
function phone(t, o = {}) {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const P = { now: 1000, tracks: [], locked: false, quota: 10e9, usage: 0, level: 0.3, recs: [], log: [], meterOn: true };
  class MR extends EventTarget {
    static isTypeSupported(m) { return /webm/.test(m); }
    constructor(stream, opt) { super(); this.state = 'inactive'; this.mimeType = opt.mimeType; P.recs.push(this); }
    give() { if (this.ondataavailable) this.ondataavailable({ data: new Blob([new Uint8Array(P.piece || 64000)]) }); }
    start() { this.state = 'recording'; this.from = P.now; }
    requestData() { this.give(); }
    stop() { this.state = 'inactive'; this.give(); queueMicrotask(() => { if (this.onstop) this.onstop(); this.dispatchEvent(new Event('stop')); }); }
  }
  const store = o.store || memoryAudio();
  const track = () => { const k = { stopped: false, label: 'mic', getSettings: () => ({ sampleRate: 48000, channelCount: 1, echoCancellation: false }), stop() { k.stopped = true; } }; P.tracks.push(k); return k; };
  const env = {
    media: { getUserMedia: async () => { if (P.deny) throw Object.assign(new Error('x'), { name: P.deny }); const k = track(); return { getAudioTracks: () => [k], getTracks: () => [k] }; } },
    MediaRecorder: MR, now: () => P.now, wall: () => 1.7e12 + P.now, estimate: async () => ({ quota: P.quota, usage: P.usage }),
    lock: async () => { if (P.locked) return null; P.locked = true; return () => { P.locked = false; }; },
    meter: async (s, set, cb) => { P.meter = cb; return { close() { P.meter = null; }, wake() {} }; },
  };
  P.store = store;
  P.R = createRecorder({ store, env, on: { done: (row, why, lost) => P.log.push({ row, why, lost }), warn: (k, n) => P.log.push({ warn: k, n }) } });
  P.go = async (ms) => {
    for (let i = 0; i < ms; i += 50) {
      P.now += 50;
      const rec = P.recs[P.recs.length - 1];
      if (rec && rec.state === 'recording' && !P.stuck && (P.now - rec.from) % 2000 === 0) rec.give();
      if (P.meter && P.meterOn) P.meter({ peakL: P.level, peakR: P.level, clip: 0 });
      t.mock.timers.tick(50);
      await flush();
    }
  };
  return P;
}
const flush = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };

test('a recording is stored in pieces with the keys, and stops clean', async (t) => {
  const P = phone(t);
  assert.deepEqual(await P.R.start({ name: 'Shchedryk', mode: 'man' }), { ok: true, meter: true });
  await P.go(3000);
  P.R.key(P.now, 60, 80, 12.4);
  P.R.key(P.now + 100, 60, 0);
  await P.go(2500);
  assert.equal(P.R.state(), 'rec');
  assert.equal((await P.store.list())[0].state, 'rec', 'open while it runs');
  const row = await P.R.stop();
  assert.equal(row.state, 'ok');
  assert.equal(row.ms, 5500);
  assert.equal(row.n, 3);
  assert.deepEqual(row.ev, [[3000, 60, 80, 12], [3100, 60, 0]]);
  assert.equal(row.set.ec, false);
  assert.equal((await P.store.blob(row.id)).size, 3 * 64000);
  assert.ok(P.tracks[0].stopped && !P.locked, 'the microphone and the lock are let go');
  assert.equal(P.R.state(), 'idle');
  assert.equal(P.log.length, 1);
});

test('a crash keeps everything up to the last piece, and only another start closes it', async (t) => {
  const P = phone(t);
  await P.R.start({ name: 'x' });
  await P.go(7000); // pieces at 2, 4, 6 s; the page dies here
  const Q = phone2(P);
  assert.deepEqual(await Q.recover(), [], 'another window that still records is not touched');
  P.locked = false;
  const [row] = await Q.recover();
  assert.equal(row.ms, 6000);
  assert.equal(row.why, 'cut');
  assert.equal(row.state, 'ok');
  assert.deepEqual(await Q.recover(), []);
});
const phone2 = (P) => createRecorder({ store: P.store, env: { lock: async () => (P.locked ? null : () => {}) } });

test('a crash before the first piece leaves nothing behind', async (t) => {
  const P = phone(t);
  await P.R.start({});
  await P.go(1000);
  P.locked = false;
  assert.deepEqual(await phone2(P).recover(), []);
  assert.equal((await P.store.list()).length, 0);
});

test('a call: the muted track ends the recording at the moment it was muted; a blink does not', async (t) => {
  const P = phone(t);
  await P.R.start({});
  await P.go(5000);
  P.tracks[0].onmute(); await P.go(500); P.tracks[0].onunmute(); await P.go(3000);
  assert.equal(P.R.state(), 'rec');
  P.tracks[0].onmute();
  await P.go(2500);
  assert.equal(P.R.state(), 'idle');
  assert.equal(P.log[0].why, 'mic');
  assert.equal(P.log[0].row.ms, 8500);
});

test('the phone gives digital silence without a word: it ends where the sound ended', async (t) => {
  const P = phone(t);
  await P.R.start({});
  await P.go(6000);
  P.level = 0;
  await P.go(4000);
  assert.equal(P.log[0].why, 'silent');
  assert.ok(Math.abs(P.log[0].row.ms - 6050) <= 50, P.log[0].row.ms);
});

test('leaving the app: a short look elsewhere goes on, silence there or 30 s away ends it', async (t) => {
  const P = phone(t);
  await P.R.start({});
  await P.go(4000);
  P.R.hide(); await P.go(1000); P.R.back();
  await P.go(3000);
  assert.equal(P.R.state(), 'rec', 'sound went on');
  P.R.hide(); await P.go(500); P.level = 0; await P.go(2000); P.level = 0.3; P.R.back();
  await P.go(100);
  assert.equal(P.log[0].why, 'hidden');
  assert.ok(Math.abs(P.log[0].row.ms - 8550) <= 50, P.log[0].row.ms);

  await P.R.start({});
  await P.go(4000);
  P.R.hide(); await P.go(HIDE_MAX + 1000);
  assert.equal(P.log[1].why, 'hidden');
  assert.equal(P.log[1].row.ms, 4000);
});

test('the page slept in the background: no timer ran, coming back still ends it at the right place', async (t) => {
  const P = phone(t);
  await P.R.start({});
  await P.go(4000);
  P.R.hide();
  P.now += 600000;
  P.R.back();
  await flush();
  assert.equal(P.log[0].why, 'hidden');
  assert.equal(P.log[0].row.ms, 4000);
});

test('a full disk in the middle keeps what is stored; little room is said before, none refuses the start', async (t) => {
  const store = memoryAudio(), put = store.chunk;
  let left = 3;
  store.chunk = async (...a) => { if (!left) throw Object.assign(new Error('q'), { name: 'QuotaExceededError' }); left--; return put(...a); };
  const P = phone(t, { store });
  await P.R.start({});
  P.quota = 15e6;
  await P.go(5500);
  assert.equal(P.log[0].warn, 'room');
  await P.go(4000);
  const d = P.log[1];
  assert.equal(d.why, 'full');
  assert.equal(d.row.ms, 6000);
  P.quota = 1e6;
  assert.equal((await P.R.start({})).err, 'full');
});

test('what can refuse the start: permission, a busy microphone, another window; a stop while it opens', async (t) => {
  const P = phone(t);
  P.deny = 'NotAllowedError'; assert.equal((await P.R.start({})).err, 'denied');
  P.deny = 'NotReadableError'; assert.equal((await P.R.start({})).err, 'busy');
  P.deny = ''; P.locked = true; assert.equal((await P.R.start({})).err, 'window');
  P.locked = false;
  const s = P.R.start({});
  assert.equal(P.R.state(), 'opening');
  await P.R.stop();
  assert.equal((await s).err, 'quit');
  assert.ok(P.tracks.every((k) => k.stopped) && !P.locked);
  assert.equal((await P.store.list()).length, 0);
});

test('the phone recorder that stops delivering is noticed', async (t) => {
  const P = phone(t);
  await P.R.start({});
  await P.go(4000);
  P.stuck = true;
  await P.go(10000);
  assert.equal(P.log[0].why, 'stall');
  assert.equal(P.log[0].row.ms, 4000);
});

test('format and words', () => {
  const MR = (l) => ({ isTypeSupported: (m) => l.includes(m) });
  assert.equal(pickMime(MR(['audio/webm;codecs=opus', 'audio/webm;codecs=pcm']), 'raw'), 'audio/webm;codecs=pcm');
  assert.equal(pickMime(MR(['audio/mp4']), 'raw'), 'audio/mp4', 'no lossless here: the best there is');
  assert.equal(clock(65400), '1:05');
  assert.equal(clock(3665000), '1:01:05');
  assert.equal(dayN(new Date(2026, 11, 24, 23, 5).getTime()), 17);
  assert.match(micButton({ st: 'rec', ms: 1000 }), /Stop recording/);
  assert.match(recsHtml({ rows: [{ r: { id: 'a', t: 1, name: '<b>', ms: 1, bytes: 1 }, len: 1, errs: null, bpm: null, keys: 0 }], weeks: [], filt: 'all', folder: {}, used: 1, ready: true }), /&lt;b&gt;/);
});
