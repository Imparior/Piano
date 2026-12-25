// The microphone recorder (audio stages 3 and 4), no DOM. js/app/recording.js draws it.
//
// By hand: one recording from Start to Stop.
//   const R = createRecorder({ store, env, on })
//   await R.start(row)   -> { ok: true } | { err }   row = what the caller knows (name, mode, quality)
//   await R.stop()       -> the closed row (null: nothing was stored)
//   R.key(e)             a piano event, called from the MIDI path: one push into a list, nothing else
//   R.hide() / R.back()  the app left the screen / came back
//   await R.recover()    -> rows a crash or a closed app left open, closed now
//
// Auto: the microphone is open while a song is open, every try becomes its own file.
//   await R.arm(row)     the microphone opens; "spare" files run in memory, so the seconds before a first note exist already
//   R.tryOn(t0, info)    a try begins, its first note is the first key at t0 or later. info: { z0, row(), keep({ ms, full }) }
//   R.tryOff(T)          it ended. T (see link()) is what the attempt log says about it, null when nothing was logged
//   R.disarm()           the song is left: the last try rings out, then the microphone is let go
//   R.off()              everything is closed now (another mode, the page goes)
// A try takes the youngest spare that is at least PRE older than its first note; its file goes on to the store after COMMIT,
// so a dropped short try never touches the disk. It ends TAIL after the last key, or at the first note of the next try.
//
// Every recording lists the tries heard in it (row.tries, link()), also one stopped before the try ended.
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
export const PRE = 2000, TAIL = 3000, TAIL_MAX = 8000; // ms before the first note, after the last; a chord still held at the end
export const ROLL = 30000, WARM = 2500; // a new spare file every ROLL; the older one goes when the new one is WARM old
export const COMMIT = 10000; // a try as long as this goes to the store, and is worth a word when it is not kept
export const IDLE = 60000; // no key for so long inside a try: the file ends there, the next key goes into a new one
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
// on: change(), level(b), warn('room', min), done(row, why, lost, { auto, keep, user }), lost(why, live), row(row) = its tries came late
export function createRecorder({ store, env, on = {} }) {
  // The open microphone: { auto, x } by hand; { auto, tr: { t0, info, first, x }, spares, tails } in Auto.
  let s = null;
  let opening = null;
  const past = []; // the last closed files, for a try that ends after its recording
  const say = (k, ...a) => { if (on[k]) on[k](...a); };

  async function room() {
    try { const e = await env.estimate(); return e && e.quota ? e.quota - (e.usage || 0) : Infinity; } catch (_) { return Infinity; }
  }

  function begin(base, auto) {
    if (s || opening) return Promise.resolve({ err: 'running' });
    const job = { quit: false, auto };
    opening = job;
    say('change');
    return open(base, job).catch((e) => ({ err: micError(e), name: e && e.name })).then((res) => { if (opening === job) opening = null; say('change'); return res; });
  }

  async function open(base, job) {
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
      const info = { rate: set.sampleRate, ch: set.channelCount, ec: set.echoCancellation, ns: set.noiseSuppression, agc: set.autoGainControl, mic: track.label || '' };
      const q = { auto: job.auto, base, stream, track, free, info, mime: pickMime(env.MediaRecorder, base.quality), x: null, tr: null, spares: [], tails: [], down: new Set(), ons: [], lastEv: 0, closing: new Set(), quiet: null, muted: null, hid: null, hidCut: null, over: null };
      if (!q.auto) {
        q.x = file(q, base, false);
        try { await store.begin({ ...q.x.row, t: env.wall() }); } catch (_) { return drop({ err: 'store' }); }
        if (job.quit) { await store.del(q.x.id).catch(() => {}); return drop({ err: 'quit' }); }
      }
      track.onmute = () => { if (s !== q) return; q.muted = env.now(); if (q.hid != null) { q.hidCut ??= q.muted; return; } setTimeout(() => { if (s === q && q.muted != null && q.hid == null) finish('mic', q.muted); }, 1500); };
      track.onunmute = () => { q.muted = null; };
      track.onended = () => { if (s === q) finish('mic'); };
      if (q.auto) spare(q); else run(q.x);
      s = q;
      say('change');
      try { q.meter = await env.meter(stream, set, (b) => { if (s === q) level(q, b); }); } catch (_) { q.meter = null; }
      if (s !== q) { if (q.meter) q.meter.close(); return { ok: true }; } // it ended while the meter was loading
      q.tick = setInterval(() => watch(q), 1000);
      return { ok: true, meter: !!q.meter };
    } catch (e) { drop(); throw e; }
  }

  /* ---------- one file ---------- */
  // mem: its pieces wait in memory (a spare, a try that may turn out too short), commit() sends them to the store
  function file(q, base, mem) {
    const rec = new env.MediaRecorder(q.stream, { ...(q.mime ? { mimeType: q.mime } : {}), audioBitsPerSecond: KBPS * 1000 });
    const id = 'r' + Math.round(env.wall()).toString(36) + Math.random().toString(36).slice(2, 6);
    const row = { ...base, id, t: 0, state: 'rec', mime: rec.mimeType || q.mime, kbps: q.mime === RAW ? 0 : KBPS, set: q.info };
    const x = { id, q, rec, row, t0: 0, seq: 0, stored: 0, bytes: 0, last: 0, chain: Promise.resolve(), ev: [], mem: mem ? [] : null, tries: [], z0: null, first: null, peak: 0, clip: 0, fail: null, over: null };
    rec.ondataavailable = (e) => { if (e.data && e.data.size) piece(x, e.data); };
    rec.onerror = rec.onstop = () => { if (s === q && !q.over && !x.over) finish('self'); };
    return x;
  }
  function run(x) { x.t0 = env.now(); x.row.t = env.wall(); x.rec.start(STEP); return x; }
  function spare(q) { q.spares.push(run(file(q, q.base, true))); }

  // One piece of the file: written in order, tried twice; the second failure ends the recording with what is stored.
  function piece(x, data) {
    const p = { seq: x.seq++, t: env.now() - x.t0, ev: x.ev, data };
    x.ev = [];
    x.last = p.t;
    x.bytes += data.size;
    if (x.mem) x.mem.push(p); else put(x, p);
  }
  function put(x, { seq, t, ev, data }) {
    x.chain = x.chain.then(async () => {
      if (x.fail) return;
      const buf = await data.arrayBuffer();
      for (let i = 0; ; i++) {
        try { await store.chunk(x.id, seq, { t, buf, ev }); x.stored = t; return; } catch (e) {
          if (i) { broke(x, e); return; }
          await new Promise((ok) => setTimeout(ok, 200));
        }
      }
    });
  }
  function broke(x, e) {
    x.fail = e && e.name === 'QuotaExceededError' ? 'full' : 'store';
    const q = x.q;
    if (s === q && !x.over && (x === q.x || (q.tr && q.tr.x === x))) finish(x.fail, x.t0 + x.stored);
  }
  function commit(x) {
    if (!x.mem) return;
    const list = x.mem, row = { ...x.row, ...(x.tries.length ? { tries: x.tries } : {}) };
    x.mem = null;
    x.chain = x.chain.then(() => store.begin(row)).catch((e) => broke(x, e));
    for (const p of list) put(x, p);
  }
  // A spare, or a try that is not worth a file: nothing of it stays.
  function discard(x) {
    if (x.over) return;
    x.over = Promise.resolve(null);
    x.rec.ondataavailable = null;
    try { x.rec.stop(); } catch (_) { /* ended already */ }
    if (!x.mem) x.chain = x.chain.then(() => store.del(x.id)).catch(() => {});
    x.mem = null;
  }
  // The file ends; end = the last moment that belongs to it. Gives { row, lost }.
  function close(x, why, end, extra = {}) {
    if (x.over) return x.over;
    const at = Math.min(end ?? Infinity, env.now());
    past.push(Object.assign(x, { end: at }));
    if (past.length > 4) past.shift();
    clearTimeout(x.tm);
    x.over = (async () => {
      await new Promise((ok) => {
        if (x.rec.state === 'inactive') { ok(); return; }
        x.rec.addEventListener('stop', ok, { once: true });
        setTimeout(ok, 3000);
        try { x.rec.stop(); } catch (_) { ok(); }
      });
      commit(x);
      await x.chain;
      let row = null, lost = false;
      try { row = await store.seal(x.id, { ms: Math.max(0, at - x.t0), why, peak: +x.peak.toFixed(4), clip: x.clip, ...(x.tries.length ? { tries: x.tries } : {}), ...extra }); } catch (_) { lost = true; } // stays open in the store: recover() closes it at the next start
      return { row, lost };
    })();
    return x.over;
  }

  /* ---------- the microphone, whatever records ---------- */
  function level(q, b) {
    const t = env.now(), p = Math.max(b.peakL, b.peakR);
    for (const x of [q.x, q.tr && q.tr.x, ...q.tails]) if (x) { x.peak = Math.max(x.peak, p); x.clip += b.clip; }
    if (p < ZERO) {
      q.quiet ??= t;
      if (q.hid != null) { if (t - q.quiet >= 1000) q.hidCut ??= q.quiet; } else if (t - q.quiet >= 3000) { finish('silent', q.quiet); return; }
    } else q.quiet = null;
    say('level', b);
  }

  // Once a second: the phone's recorder still delivers, and there is room for more.
  async function watch(q) {
    if (s !== q || q.over) return;
    if (q.hid == null) for (const x of [q.x, q.tr && q.tr.x, ...q.spares]) if (x && env.now() - x.t0 - x.last > 8000) { finish('stall', x.t0 + x.last); return; }
    if (q.auto) roll(q);
    q.n = (q.n || 0) + 1;
    if (q.n % 15 !== 5) return;
    const left = await room();
    if (s !== q || q.over) return;
    if (left < ROOM_STOP) { finish('full'); return; }
    const x = q.x || (q.tr && q.tr.x) || q.spares[0];
    if (!x) return;
    const min = Math.floor((left - ROOM_STOP) / (x.bytes / Math.max(1, x.last)) / 60000);
    if (min <= ROOM_WARN_MIN && !q.warned) { q.warned = true; say('warn', 'room', min); }
  }

  // Ends whatever runs and lets the microphone go. end = the last moment with real sound, when that is earlier than now.
  function finish(why, end) {
    const q = s;
    if (!q) return Promise.resolve(null);
    if (q.over) return q.over;
    clearInterval(q.tick);
    clearTimeout(q.hideTm);
    const at = Math.min(end ?? Infinity, env.now());
    q.over = (async () => {
      say('change');
      if (q.auto) {
        const live = !!(q.tr && q.tr.x);
        const jobs = q.tails.slice().map((x) => endTail(x, at));
        const l = endTry(q, null, { why, at });
        q.spares.splice(0).forEach(discard);
        await Promise.all([...jobs, l, ...q.closing]);
        shut(q);
        say('change');
        if (why !== 'ok') say('lost', why, live);
        return null;
      }
      const x = q.x, { row, lost } = await close(x, why, at);
      shut(q);
      say('change');
      say('done', row, x.fail || why, lost, { auto: false, keep: true });
      return row;
    })();
    return q.over;
  }
  function shut(q) {
    clearInterval(q.tick);
    q.track.onmute = q.track.onunmute = q.track.onended = null;
    q.stream.getTracks().forEach((t) => t.stop());
    if (q.meter) q.meter.close();
    if (s === q) s = null;
    q.free();
  }

  /* ---------- Auto ---------- */
  const lastSpares = (q, i) => { q.spares.splice(0, i).forEach(discard); };
  function roll(q) {
    const now = env.now(), tr = q.tr, y = q.spares[q.spares.length - 1];
    pick(q);
    if (tr && tr.x) {
      if (now - tr.first >= COMMIT) commit(tr.x);
      // he went away in the middle: the file ends, his next key opens another one for the same try
      if (now - Math.max(q.lastEv, tr.first) > IDLE && !q.down.size) { endTry(q, null, {}); q.tr = { t0: now, info: tr.info, first: null, x: null, part: true }; }
    }
    if (q.leaving) return;
    if (!y || now - y.t0 >= ROLL) spare(q); else if (q.spares.length > 1 && now - y.t0 >= WARM) lastSpares(q, q.spares.length - 1);
  }

  // The try's first note is known: it gets its file.
  function pick(q) {
    const tr = q.tr;
    if (!tr || tr.first == null || tr.x || !q.spares.length || q.over) return;
    for (const x of q.tails.slice()) endTail(x, tr.first);
    let i = q.spares.length - 1;
    while (i > 0 && q.spares[i].t0 > tr.first - PRE) i--;
    lastSpares(q, i);
    const x = (tr.x = q.spares.shift());
    x.first = tr.first;
    x.z0 = tr.info.z0;
    x.part = !!tr.part;
    x.peak = x.clip = 0;
    Object.assign(x.row, tr.info.row(), { from: Math.max(0, Math.round(tr.first - PRE - x.t0)), on: Math.max(0, Math.round(tr.first - x.t0)) });
    if (!q.spares.length) spare(q);
    say('change');
  }
  const soon = (q) => setTimeout(() => { if (s === q) pick(q); }, 0); // never on the path of a key

  // The try is over: T = its log entry or null. o: { user } = he pressed Stop, { why, at } = the microphone is lost.
  function endTry(q, T, o) {
    const tr = q.tr, now = env.now();
    if (!o.why) pick(q);
    q.tr = null;
    const x = tr && tr.x;
    if (!x) return Promise.resolve(null);
    if (T) x.tries.push(rel(T, x));
    const end = Math.min(o.at ?? now, Math.max(q.lastEv, tr.first)), ms = end - tr.first, full = !!(T && T.full && !x.part);
    x.keep = !!tr.info.keep({ ms, full });
    x.len = ms;
    x.user = !!o.user;
    if (full) x.full = 1;
    if (!x.keep && !o.user && ms < COMMIT) { discard(x); say('change'); return Promise.resolve(null); }
    if (o.why) return shutTry(x, o.why, Math.min(o.at, end + TAIL));
    if (o.user || q.hid != null || (!x.keep && !(T && !T.end))) return shutTry(x, 'ok', Math.min(now, end + TAIL));
    x.endAt = now;
    q.tails.push(x);
    if (x.keep) commit(x);
    ring(x);
    say('change');
    return Promise.resolve(null);
  }
  // Rings out: TAIL after the last key was let go, a chord held on longer gets up to TAIL_MAX.
  function ring(x) {
    const q = x.q, now = env.now(), held = q.down.size > 0 && now < x.endAt + TAIL_MAX;
    const left = Math.min(Math.max(q.lastEv, x.first) + TAIL, x.endAt + TAIL_MAX) - now;
    if (!held && left <= 0) { endTail(x, now + left); return; }
    x.tm = setTimeout(() => { if (!x.over) ring(x); }, held ? 250 : left);
  }
  function endTail(x, at) {
    const q = x.q, i = q.tails.indexOf(x);
    if (i >= 0) q.tails.splice(i, 1);
    return shutTry(x, 'ok', at);
  }
  async function shutTry(x, why, at) {
    const q = x.q, job = close(x, why, at, { ...(x.full ? { full: 1 } : {}), ...(x.keep ? {} : { del: Math.round(env.wall()) }) });
    q.closing.add(job);
    const { row, lost } = await job;
    q.closing.delete(job);
    say('done', row, x.fail || why, lost, { auto: true, keep: x.keep, user: x.user, len: x.len });
    left(q);
    if (s === q) say('change');
    return row;
  }
  // The song was left and nothing rings any more
  function left(q) { if (q.leaving && !q.over && !q.tr && !q.tails.length && !q.closing.size && s === q) { q.over = Promise.resolve(null); shut(q); } }

  /* ---------- which tries are heard in which file ---------- */
  // T: { id, z0, z1, ... } z0 = env time of the zero of its key rows, z1 = its end. In the row: a, z = those in file time.
  function rel(T, x) { const { z0, z1, ...o } = T; return { ...o, a: Math.round(z0 - x.t0), z: Math.round(z1 - x.t0), ...(x.part ? { part: 1 } : {}) }; }
  function link(T) {
    if (s && !s.auto && !s.over && T.z1 > s.x.t0) {
      const x = s.x;
      x.tries.push(rel(T, x));
      const tries = x.tries.slice();
      x.chain = x.chain.then(() => store.patch(x.id, { tries })).catch(() => {});
    }
    for (const x of past) {
      if (x.q.auto ? x.z0 !== T.z0 : !(T.z0 < x.end && T.z1 > x.t0)) continue;
      if (x.tries.some((o) => o.id === T.id)) continue;
      x.tries.push({ ...rel(T, x), part: 1 });
      const tries = x.tries.slice();
      x.over.then(() => store.patch(x.id, { tries })).then((row) => { if (row) say('row', row); }, () => {});
    }
  }

  return {
    start: (row = {}) => begin(row, false),
    arm(row = {}) {
      if (s && s.auto && !s.over) { if (s.leaving) { s.leaving = false; if (!s.spares.length) spare(s); say('change'); } return Promise.resolve({ ok: true }); }
      return begin(row, true);
    },
    disarm() {
      if (opening && opening.auto) opening.quit = true;
      const q = s;
      if (!q || !q.auto || q.over || q.leaving) return;
      q.leaving = true;
      endTry(q, null, {});
      lastSpares(q, q.spares.length);
      left(q);
      say('change');
    },
    tryOn(t0, info) {
      const q = s;
      if (!q || !q.auto || q.over || q.leaving) return;
      if (q.tr) endTry(q, null, {});
      const k = q.ons.find((t) => t >= t0 - 1);
      q.tr = { t0, info, first: k ?? null, x: null };
      if (k != null) soon(q);
    },
    tryOff(T) {
      const q = s;
      if (q && q.auto && !q.over && q.tr) { endTry(q, T, {}); if (q.hid != null) finish('ok'); }
      if (T) link(T);
    },
    // by hand: the closed row. In Auto the pill's Stop ends this try's recording; the microphone waits for the next one.
    stop() {
      if (opening && !s) { opening.quit = true; return Promise.resolve(null); }
      if (s && s.auto && !s.over) { if (s.tr && s.tr.x) return endTry(s, null, { user: true }); s.tails.slice().forEach((x) => endTail(x, env.now())); return Promise.resolve(null); }
      return finish('ok');
    },
    off() { if (opening && !s) { opening.quit = true; return Promise.resolve(null); } return finish('ok'); },
    auto: () => !!(s ? s.auto : opening && opening.auto),
    keeps: () => !!(s && s.tails.some((x) => x.keep)), // the file that rings out now will be kept
    // idle | opening | rec | saving, and in Auto: armed | rec (a try) | tail (its last notes)
    state() {
      if (!s) return opening ? 'opening' : 'idle';
      if (s.over) return 'saving';
      return !s.auto || (s.tr && s.tr.x) ? 'rec' : s.tails.length ? 'tail' : 'armed';
    },
    ms() {
      if (!s) return 0;
      if (!s.auto) return Math.max(0, env.now() - s.x.t0);
      return s.tr && s.tr.x ? Math.max(0, env.now() - s.tr.first) : s.tails.length ? s.tails[s.tails.length - 1].len : 0;
    },
    key(t, m, v, lag) {
      const q = s;
      if (!q) return;
      for (const l of [q.x ? [q.x] : [], q.tr && q.tr.x ? [q.tr.x] : [], q.tails, q.spares]) for (const x of l) if (t >= x.t0 || !q.auto) x.ev.push(lag === undefined ? [Math.round(t - x.t0), m, v] : [Math.round(t - x.t0), m, v, Math.round(lag)]);
      if (!q.auto || m < 0) return;
      if (!v) { q.down.delete(m); if (q.tr || q.tails.length) q.lastEv = t; return; }
      q.down.add(m);
      q.ons.push(t);
      if (q.ons.length > 20) q.ons.shift();
      if (!q.tr) return;
      q.lastEv = t;
      if (q.tr.first == null && t >= q.tr.t0 - 1) { q.tr.first = t; soon(q); }
    },
    hide() {
      const q = s;
      if (!q || q.over) return;
      if (q.auto && !(q.tr && q.tr.x)) { finish('ok'); return; } // Auto listens only while he can play
      for (const x of [q.x, q.tr && q.tr.x]) if (x) try { x.rec.requestData(); } catch (_) { /* just ended */ }
      if (q.hid != null) return;
      q.hid = env.now();
      q.hidCut = null;
      q.hideTm = setTimeout(() => { if (s === q && q.hid != null) finish('hidden', q.hidCut ?? q.hid); }, HIDE_MAX);
    },
    back() {
      const q = s;
      if (!q || q.over || q.hid == null) return;
      clearTimeout(q.hideTm);
      const hid = q.hid, gone = env.now() - hid;
      q.hid = null;
      if (q.meter) q.meter.wake();
      if (q.hidCut != null || gone > HIDE_MAX) { finish('hidden', q.hidCut ?? hid); return; }
      for (const x of [q.x, q.tr && q.tr.x, ...q.spares]) if (x) x.last = env.now() - x.t0; // the page slept: the pieces come again from here
      if (q.muted != null) finish('mic', q.muted);
    },
    // The recordings a crash left open. Only when no window records now.
    async recover() {
      if (!store || s || opening) return [];
      const free = await env.lock();
      if (!free) return [];
      const out = [];
      try {
        for (const row of (await store.list()).filter((r) => r.state === 'rec')) { const c = await store.seal(row.id, { why: 'cut' }); if (c) out.push(c); }
      } finally { free(); }
      return out;
    },
  };
}
