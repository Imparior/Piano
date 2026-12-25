// The microphone recorder (audio stage 3): one recording at a time, no DOM. js/app/recording.js draws it.
//
//   const R = createRecorder({ store, env, on })
//   await R.start(row)   -> { ok: true } | { err }   row = what the caller knows (name, mode, quality)
//   await R.stop()       -> the closed row (null: nothing was stored)
//   R.key(e)             a piano event, called from the MIDI path: one push into a list, nothing else
//   R.hide() / R.back()  the app left the screen / came back
//   await R.recover()    -> rows a crash or a closed app left open, closed now
//
// The file goes to the store in pieces of 2 s, so a crash costs at most the last piece. The recording ends by itself, and
// says why, whenever the sound stops being real:
//   'mic'     the phone took the microphone (a call, another app): the track is muted or ended
//   'silent'  3 s of digital zero: Android can cut the sound without telling the page
//   'hidden'  the app was away and the sound was cut there, or it was away for over 30 s
//   'full'    no room;  'store' the pieces could not be written;  'stall' / 'self' the phone's recorder gave up
// The end of the usable part (ms) is then the moment the sound was lost, not the moment it was noticed.
//
// Times: file time 0 = the call of MediaRecorder.start() (measured on the probe, the start event comes 50-110 ms later);
// ev rows are [ms, midi, velocity, delay of the event] (velocity 0 = let go) and [ms, -64, 1|0] for the pedal.

export const STEP = 2000;
export const HIDE_MAX = 30000;
export const ZERO = 1e-4;
const MB = 1048576;
export const ROOM_MIN = 20 * MB, ROOM_STOP = 5 * MB, ROOM_WARN_MIN = 6;

export const CONSTRAINTS = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, sampleRate: { ideal: 48000 }, channelCount: { ideal: 2 } };
const RAW = 'audio/webm;codecs=pcm';
const MIMES = ['audio/webm;codecs=opus', 'audio/mp4;codecs=opus', 'audio/webm', 'audio/mp4'];
export const KBPS = 256;
export const canRaw = (MR) => !!MR && MR.isTypeSupported(RAW);
export const pickMime = (MR, quality) => (quality === 'raw' && canRaw(MR) ? RAW : MIMES.find((m) => MR.isTypeSupported(m)) || '');

const ERR = { NotAllowedError: 'denied', SecurityError: 'denied', NotFoundError: 'nomic', NotReadableError: 'busy', AbortError: 'busy' };

// The microphone with the phone's voice processing off; a browser that refuses the wishes gets a plain request.
export async function openMic(media) {
  try { return await media.getUserMedia({ audio: CONSTRAINTS }); } catch (e) {
    if (e.name !== 'OverconstrainedError' && e.name !== 'TypeError') throw e;
    return media.getUserMedia({ audio: true });
  }
}
export const micError = (e) => ERR[e && e.name] || 'failed';

// env: media, MediaRecorder, now(), wall(), estimate(), lock() -> release | null, meter(stream, settings, onBlock) -> { close, wake }
export function createRecorder({ store, env, on = {} }) {
  let r = null; // the recording
  let opening = null;
  const say = (k, ...a) => { if (on[k]) on[k](...a); };
  const at = () => env.now() - r.t0;

  async function room() {
    try { const e = await env.estimate(); return e && e.quota ? e.quota - (e.usage || 0) : Infinity; } catch (_) { return Infinity; }
  }

  function start(row = {}) {
    if (r || opening) return Promise.resolve({ err: 'running' });
    const job = { quit: false };
    opening = job;
    say('change');
    return open(row, job).catch((e) => ({ err: micError(e), name: e && e.name })).then((res) => { if (opening === job) opening = null; say('change'); return res; });
  }

  async function open(row, job) {
    if (!env.media || !env.media.getUserMedia || !env.MediaRecorder) return { err: 'unsupported' };
    if (!store) return { err: 'store' };
    const free = await env.lock();
    if (!free) return { err: 'window' };
    let stream = null;
    const drop = (res) => { if (stream) stream.getTracks().forEach((t) => t.stop()); free(); return res; };
    try {
      if (await room() < ROOM_MIN) return drop({ err: 'full' });
      stream = await openMic(env.media);
      if (job.quit) return drop({ err: 'quit' });
      const track = stream.getAudioTracks()[0], set = track.getSettings ? track.getSettings() : {};
      const mime = pickMime(env.MediaRecorder, row.quality);
      const rec = new env.MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: KBPS * 1000 });
      const x = { id: 'r' + Math.round(env.wall()).toString(36) + Math.random().toString(36).slice(2, 6), stream, track, rec, free, t0: 0, seq: 0, stored: 0, bytes: 0, chain: Promise.resolve(), ev: [], peak: 0, clip: 0, quiet: null, muted: null, hid: null, hidCut: null, last: 0, fail: null, over: null };
      const info = { rate: set.sampleRate, ch: set.channelCount, ec: set.echoCancellation, ns: set.noiseSuppression, agc: set.autoGainControl, mic: track.label || '' };
      try { await store.begin({ ...row, id: x.id, t: env.wall(), state: 'rec', mime: rec.mimeType || mime, kbps: mime === RAW ? 0 : KBPS, set: info }); } catch (_) { return drop({ err: 'store' }); }
      if (job.quit) { await store.del(x.id).catch(() => {}); return drop({ err: 'quit' }); }
      rec.ondataavailable = (e) => { if (e.data && e.data.size) piece(x, e.data); };
      rec.onerror = () => { if (r === x) finish('self'); };
      rec.onstop = () => { if (r === x && !x.over) finish('self'); };
      track.onmute = () => { if (r !== x) return; x.muted = at(); if (x.hid != null) { x.hidCut ??= x.muted; return; } setTimeout(() => { if (r === x && x.muted != null && x.hid == null) finish('mic', x.muted); }, 1500); };
      track.onunmute = () => { x.muted = null; };
      track.onended = () => { if (r === x) finish('mic'); };
      x.t0 = env.now();
      rec.start(STEP);
      r = x;
      say('change');
      try { x.meter = await env.meter(stream, set, (b) => { if (r === x) level(x, b); }); } catch (_) { x.meter = null; }
      if (r !== x) { if (x.meter) x.meter.close(); return { ok: true }; } // it ended while the meter was loading
      x.tick = setInterval(() => watch(x), 1000);
      return { ok: true, meter: !!x.meter };
    } catch (e) { drop(); throw e; }
  }

  // One piece of the file: written in order, tried twice; the second failure ends the recording with what is stored.
  function piece(x, data) {
    const seq = x.seq++, t = env.now() - x.t0, ev = x.ev;
    x.ev = [];
    x.last = t;
    x.bytes += data.size;
    x.chain = x.chain.then(async () => {
      if (x.fail) return;
      const buf = await data.arrayBuffer();
      for (let i = 0; ; i++) {
        try { await store.chunk(x.id, seq, { t, buf, ev }); x.stored = t; return; } catch (e) {
          if (i) { x.fail = e && e.name === 'QuotaExceededError' ? 'full' : 'store'; if (r === x) finish(x.fail, x.stored); return; }
          await new Promise((ok) => setTimeout(ok, 200));
        }
      }
    });
  }

  function level(x, b) {
    const t = at(), p = Math.max(b.peakL, b.peakR);
    x.peak = Math.max(x.peak, p);
    x.clip += b.clip;
    if (p < ZERO) {
      x.quiet ??= t;
      if (x.hid != null) { if (t - x.quiet >= 1000) x.hidCut ??= x.quiet; } else if (t - x.quiet >= 3000) { finish('silent', x.quiet); return; }
    } else x.quiet = null;
    say('level', b);
  }

  // Once a second: the phone's recorder still delivers, and there is room for more.
  async function watch(x) {
    if (r !== x || x.over) return;
    if (x.hid == null && at() - x.last > 8000) { finish('stall', x.last); return; }
    x.n = (x.n || 0) + 1;
    if (x.n % 15 !== 5) return;
    const left = await room();
    if (r !== x || x.over) return;
    if (left < ROOM_STOP) { finish('full'); return; }
    const min = Math.floor((left - ROOM_STOP) / (x.bytes / Math.max(1, x.last)) / 60000);
    if (min <= ROOM_WARN_MIN && !x.warned) { x.warned = true; say('warn', 'room', min); }
  }

  // Ends the recording. end = the last moment (file time) with real sound, when that is earlier than now.
  function finish(why, end) {
    const x = r;
    if (!x) return Promise.resolve(null);
    if (x.over) return x.over;
    const ms = Math.min(end ?? Infinity, at());
    clearInterval(x.tick);
    clearTimeout(x.hideTm);
    x.over = (async () => {
      say('change');
      await new Promise((ok) => {
        if (x.rec.state === 'inactive') { ok(); return; }
        x.rec.addEventListener('stop', ok, { once: true });
        setTimeout(ok, 3000);
        try { x.rec.stop(); } catch (_) { ok(); }
      });
      x.track.onmute = x.track.onunmute = x.track.onended = null;
      x.stream.getTracks().forEach((t) => t.stop());
      if (x.meter) x.meter.close();
      await x.chain;
      let row = null, lost = false;
      try { row = await store.seal(x.id, { ms, why, peak: +x.peak.toFixed(4), clip: x.clip }); } catch (_) { lost = true; } // stays open in the store: recover() closes it at the next start
      r = null;
      x.free();
      say('change');
      say('done', row, x.fail || why, lost);
      return row;
    })();
    return x.over;
  }

  return {
    start,
    stop() { if (opening && !r) { opening.quit = true; return Promise.resolve(null); } return finish('ok'); },
    state: () => (r ? (r.over ? 'saving' : 'rec') : opening ? 'opening' : 'idle'),
    ms: () => (r ? Math.max(0, at()) : 0),
    key(t, m, v, lag) { if (r) r.ev.push(lag === undefined ? [Math.round(t - r.t0), m, v] : [Math.round(t - r.t0), m, v, Math.round(lag)]); },
    hide() {
      const x = r;
      if (!x || x.over) return;
      try { x.rec.requestData(); } catch (_) { /* just ended */ }
      if (x.hid != null) return;
      x.hid = at();
      x.hidCut = null;
      x.hideTm = setTimeout(() => { if (r === x && x.hid != null) finish('hidden', x.hidCut ?? x.hid); }, HIDE_MAX);
    },
    back() {
      const x = r;
      if (!x || x.over || x.hid == null) return;
      clearTimeout(x.hideTm);
      const hid = x.hid, gone = at() - hid;
      x.hid = null;
      if (x.meter) x.meter.wake();
      if (x.hidCut != null || gone > HIDE_MAX) { finish('hidden', x.hidCut ?? hid); return; }
      x.last = at(); // the page slept: the pieces come again from here
      if (x.muted != null) finish('mic', x.muted);
    },
    // The recordings a crash left open. Only when no window records now.
    async recover() {
      if (!store || r || opening) return [];
      const free = await env.lock();
      if (!free) return [];
      const out = [];
      try {
        for (const row of (await store.list()).filter((q) => q.state === 'rec')) { const s = await store.seal(row.id, { why: 'cut' }); if (s) out.push(s); }
      } finally { free(); }
      return out;
    },
  };
}
