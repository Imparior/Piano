// Microphone probe screen (mic.html): records about two minutes on the real phone and says what the phone can do.
// Nothing leaves the device: the audio lives in memory until the page is closed, only the text result is kept.
import { createMidi } from '../midi.js';
import { APP_VERSION } from '../views.js';
import { addBlock, db, fmtDb, flux, levels, quantile, silentRuns, stereoWord, sync } from './analyze.js';

const KEY = 'piano.micprobe';
const MAX_S = 300;
const root = document.getElementById('probe');
const $ = (id) => document.getElementById(id);
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (_) { return {}; } };
const save = (patch) => { try { localStorage.setItem(KEY, JSON.stringify({ ...read(), ...patch })); } catch (_) { /* full or blocked: the result stays on screen */ } };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mb = (b) => (b / 1048576).toFixed(1) + ' MB';

let run = null; // the test in progress
let audioUrl = '';
let audioBlob = null;
const before = []; // MIDI delay of notes played before the microphone was opened
let noteCount = 0;
let micState = 'unknown';

// The input picked in the app's settings: with two pianos listed the first one can be the silent one.
const chosen = () => { try { return (JSON.parse(localStorage.getItem('piano.settings')) || {}).midiIn || null; } catch (_) { return null; } };

const midi = createMidi({
  onNote: (n) => {
    if (!n.on) return;
    noteCount++;
    if (run) { if (run.t0) { run.notes.push((n.t - run.t0) / 1000); run.lag.push(n.lag); } } else before.push(n.lag);
    paintMidi();
  },
  onChange: () => paintMidi(),
  onLog: () => {},
  store: { get: (k) => (k === 'midiIn' ? chosen() : null), set: () => {} },
});

const piano = () => { const m = midi.state(), d = m.inputs.find((x) => x.id === m.inputId); return d ? d.name : ''; };

function paintMidi() {
  if ($('count')) $('count').textContent = run ? run.notes.length + ' notes' : '';
  const el = $('midiState');
  if (!el) return;
  const m = midi.state();
  el.textContent = !m.supported ? 'This browser has no Web MIDI' : piano() ? `${piano()} · ${noteCount} note${noteCount === 1 ? '' : 's'} heard` : 'Not connected';
  if ($('connect')) $('connect').hidden = !m.supported || !!piano();
}

async function watchPermission() {
  try {
    const p = await navigator.permissions.query({ name: 'microphone' });
    const set = () => { micState = p.state; if ($('micState')) $('micState').textContent = { granted: 'Allowed', denied: 'Blocked', prompt: 'Not asked yet' }[p.state] || p.state; };
    p.onchange = set; set();
  } catch (_) { if ($('micState')) $('micState').textContent = 'Unknown until you tap Start'; }
}

// ---- screens ----

function shell(body) {
  root.innerHTML = `<div class="top"><h1>Microphone test</h1><a class="btn" href="./#/settings">Back to Piano</a></div>${body}`;
}

function home(error) {
  const last = read();
  shell(`${error ? `<div class="blk"><p class="warn" style="margin:0">${esc(error)}</p></div>` : ''}
  ${resultBlock()}
  <div class="blk"><div class="h2">What to do</div><ol>
    <li>FP-10 on, sound through its own speakers, connected as usual. Metronome off.</li>
    <li>Before Start, play a few notes. This checks the piano without the microphone.</li>
    <li>Tap Start, allow the microphone, and follow the big line. About 2 minutes.</li>
    <li>Tap Copy result and paste it to Claude.</li></ol>
    <div class="btns"><button class="btn pri lg" id="start">Start</button><button class="btn lg" id="connect" hidden>Connect piano</button></div></div>
  <div class="blk flush"><div class="row"><div class="g"><div class="t">Piano</div><div class="meta" id="midiState"></div></div></div>
    <div class="row"><div class="g"><div class="t">Microphone permission</div><div class="meta" id="micState"></div></div></div></div>
  ${last.running ? '<div class="blk"><p class="warn" style="margin:0">The last test was cut off: the page was closed or reloaded while recording. Please tell Claude, and run it again.</p></div>' : ''}
  <p class="meta" style="margin:0">The recording stays on this phone and is gone when you leave this page. Nothing is uploaded.</p>`);
  $('start').onclick = start;
  $('connect').onclick = () => midi.connect(false);
  wireResult();
  paintMidi();
  watchPermission();
}

function fullReport() {
  const s = read();
  return s.report ? s.report + (s.folder ? '\n' + s.folder : '') : '';
}

function resultBlock() {
  const text = fullReport();
  if (!text) return '';
  const canPick = typeof window.showDirectoryPicker === 'function';
  return `<div class="blk"><div class="h2">Result</div>
    <div class="btns"><button class="btn pri" id="copy">Copy result</button><button class="btn" id="share">Share result</button></div>
    ${audioUrl ? `<p class="meta" style="margin:12px 0 0">Listen to what the phone recorded:</p><audio controls src="${audioUrl}"></audio>` : ''}
    <pre id="report">${esc(text)}</pre></div>
  <div class="blk"><div class="h2">Folder check, for copies to your NAS</div>
    <p class="meta" style="margin:4px 0 0">${canPick ? 'Make a new folder, for example Piano, and pick it. Then close the app completely, open it and this page again: the page says whether the folder is still allowed.' : 'This browser cannot pick a folder.'}</p>
    <p id="folderState" style="margin:8px 0 0"></p>
    ${canPick ? '<div class="btns"><button class="btn" id="pick">Pick a folder</button><button class="btn" id="allow" hidden>Allow the folder again</button></div>' : ''}</div>`;
}

function wireResult() {
  if ($('copy')) $('copy').onclick = async () => {
    try { await navigator.clipboard.writeText(fullReport()); $('copy').textContent = 'Copied'; } catch (_) { getSelection().selectAllChildren($('report')); $('copy').textContent = 'Select and copy below'; }
  };
  if ($('share')) $('share').onclick = async () => {
    if (!navigator.share) { $('share').textContent = 'No sharing here, use Copy'; return; }
    try { await navigator.share({ title: 'Piano microphone test', text: fullReport() }); } catch (_) { /* closed */ }
  };
  if ($('pick')) { $('pick').onclick = pickFolder; folderCheck(); }
}

// ---- folder ----

function idb() {
  return new Promise((res, rej) => {
    const q = indexedDB.open('piano-micprobe', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('kv');
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
}
const kv = async (mode, fn) => {
  const db_ = await idb();
  return new Promise((res, rej) => {
    const tx = db_.transaction('kv', mode), req = fn(tx.objectStore('kv'));
    tx.oncomplete = () => { db_.close(); res(req.result); };
    tx.onerror = () => { db_.close(); rej(tx.error); };
  });
};

function folderLine(text, line) {
  if ($('folderState')) $('folderState').textContent = text;
  if (line) { save({ folder: line }); if ($('report')) $('report').textContent = fullReport(); }
}

async function writeTest(dir) {
  const f = await dir.getFileHandle('piano-mic-test.txt', { create: true });
  const w = await f.createWritable();
  await w.write(fullReport());
  await w.close();
}

const SAME = 'piano.micpick'; // lives as long as the app stays open

async function folderCheck() {
  let v = null;
  try { v = await kv('readonly', (s) => s.get('dir')); } catch (_) { return; }
  if (!v) return;
  if (sessionStorage.getItem(SAME)) return folderLine(`Folder "${v.dir.name}" picked. Close the app completely, then open this page again.`);
  try {
    const p = await v.dir.queryPermission({ mode: 'readwrite' });
    if (p === 'granted') {
      await writeTest(v.dir);
      folderLine(`Folder "${v.dir.name}" is still allowed after reopening, and a file was written.`, 'folder after reopen: still allowed, write ok');
    } else {
      folderLine(`Folder "${v.dir.name}": the phone asks again after reopening.`, `folder after reopen: ${p} (asks again)`);
      $('allow').hidden = false;
      $('allow').onclick = async () => {
        const r = await v.dir.requestPermission({ mode: 'readwrite' });
        if (r === 'granted') { await writeTest(v.dir); folderLine('Allowed again, file written.', 'folder after reopen: asked again, then allowed'); $('allow').hidden = true; }
      };
    }
  } catch (e) {
    folderLine('The saved folder cannot be used: ' + e.name, 'folder after reopen: ' + e.name);
  }
}

async function pickFolder() {
  try {
    const dir = await window.showDirectoryPicker({ id: 'piano-rec', mode: 'readwrite' });
    await writeTest(dir);
    await kv('readwrite', (s) => s.put({ dir }, 'dir'));
    sessionStorage.setItem(SAME, '1');
    folderLine(`Wrote piano-mic-test.txt into "${dir.name}". Now close the app completely and open this page again.`, `folder: picked "${dir.name}", write ok`);
  } catch (e) {
    if (e.name !== 'AbortError') folderLine('Could not use the folder: ' + e.name, 'folder: ' + e.name);
  }
}

// ---- the test ----

const MIMES = ['audio/webm;codecs=opus', 'audio/mp4;codecs=opus', 'audio/webm', 'audio/mp4'];
const WHY = {
  NotAllowedError: 'The microphone is blocked. Tap the lock or settings icon for this site, Permissions, allow Microphone, then Start again. In the installed app: hold its icon, App info, Permissions.',
  NotFoundError: 'No microphone found.',
  NotReadableError: 'The microphone is busy (a call or another app). Close it and Start again.',
};

const clock = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
const now = () => (performance.now() - run.from) / 1000;
function event(text) { if (run) run.events.push(`${now().toFixed(1)} s ${text}`); }

async function lock() {
  if (!navigator.wakeLock) return;
  try { const l = await navigator.wakeLock.request('screen'); if (!run) return l.release(); run.wake = l; run.woke = true; } catch (e) { event('wake lock refused: ' + e.name); }
}

async function start() {
  if (run) return;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder || !window.AudioContext) return home('This browser cannot record audio.');
  $('start').disabled = true;
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, sampleRate: { ideal: 48000 }, channelCount: { ideal: 2 } } });
  } catch (e) {
    return home(WHY[e.name] || 'The microphone did not open: ' + e.name);
  }
  const track = stream.getAudioTracks()[0];
  run = { stream, track, from: performance.now(), t0: 0, notes: [], lag: [], events: [], chunks: [], pcm: [], lv: levels(), hidden: false, wake: null, woke: false, lastChunk: 0, maxGap: 0, clipShown: 0, over: false };
  save({ running: true, report: '', folder: '' });
  try {
    const set = track.getSettings();
    run.set = set;
    run.caps = track.getCapabilities ? track.getCapabilities() : {};
    try { run.ctx = new AudioContext(set.sampleRate ? { sampleRate: set.sampleRate } : {}); } catch (_) { run.ctx = new AudioContext(); }
    await run.ctx.resume();
    try {
      await run.ctx.audioWorklet.addModule('js/mic/meter.js');
      const node = new AudioWorkletNode(run.ctx, 'mic-meter', { numberOfOutputs: 0 });
      run.ctx.createMediaStreamSource(stream).connect(node);
      node.port.onmessage = (e) => meter(e.data);
      run.node = node;
    } catch (e) { event('level meter failed: ' + e.name); }
    const mime = MIMES.find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 256000 });
    run.rec = rec;
    rec.onstart = () => { if (run) run.startLag = performance.now() - run.t0; };
    rec.ondataavailable = (e) => {
      if (!run || !e.data.size) return;
      const t = performance.now();
      if (run.lastChunk) run.maxGap = Math.max(run.maxGap, (t - run.lastChunk) / 1000);
      run.lastChunk = t;
      run.chunks.push(e.data);
    };
    rec.onerror = (e) => event('recorder error: ' + ((e.error && e.error.name) || 'unknown'));
    rec.onstop = () => { if (run && !run.over) { event('recorder stopped by itself'); finish(); } };
    run.t0 = performance.now(); // the file begins at this call; the start event comes later
    rec.start(1000);
    // Lossless sample: 5 s only, to learn whether this phone can do it.
    if (MediaRecorder.isTypeSupported('audio/webm;codecs=pcm')) {
      try {
        const p = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=pcm' });
        p.ondataavailable = (e) => run && e.data.size && run.pcm.push(e.data);
        p.start();
        run.pcmRec = p;
        setTimeout(() => { if (p.state !== 'inactive') p.stop(); }, 5000);
      } catch (e) { run.pcmError = e.name; }
    }
  } catch (e) {
    release();
    save({ running: false });
    return home('Recording did not start: ' + e.name);
  }
  track.onmute = () => event('microphone muted by the phone');
  track.onunmute = () => event('microphone back');
  track.onended = () => { event('microphone taken away'); finish(); };
  run.ctx.onstatechange = () => run && event('audio engine ' + run.ctx.state);
  lock();
  recording();
  run.timer = setInterval(tick, 200);
  tick();
}

function recording() {
  shell(`<div class="blk"><div class="reclamp"><span class="recdot"></span><b id="time">0:00</b><span class="meta" id="count"></span></div>
    <div class="prompt" id="prompt"></div>
    <div class="meta">Level left and right</div><div class="bar" id="barL"><i></i></div><div class="bar" id="barR"><i></i></div>
    <p class="warn" id="clip" hidden>Too loud: the microphone is clipping.</p>
    <div class="btns"><button class="btn pri lg" id="stop">Stop</button></div></div>`);
  $('stop').onclick = finish;
}

function meter(b) {
  if (!run) return;
  addBlock(run.lv, b, now());
  const width = (p) => Math.max(0, Math.min(100, (db(p) + 60) / 60 * 100)) + '%';
  if (b.clip) run.clipShown = performance.now() + 3000;
  for (const [id, p] of [['barL', b.peakL], ['barR', b.peakR]]) {
    const el = $(id);
    if (el) { el.firstChild.style.width = width(p); el.classList.toggle('hot', p >= 0.9); }
  }
}

function tick() {
  if (!run) return;
  const t = now();
  if (t >= MAX_S) return finish();
  const text = t < 6 ? 'Stay quiet: measuring the room'
    : t < 60 ? 'Play as you usually do (Shchedryk is good)'
    : t < 80 ? 'Now play as loud as you can'
    : !run.hidden ? 'Lock the screen for 10 seconds (side button), then unlock'
    : t < 120 ? 'Good. Keep playing'
    : 'Enough. Tap Stop';
  $('prompt').textContent = text;
  $('time').textContent = clock(t);
  $('clip').hidden = performance.now() > run.clipShown;
  paintMidi();
}

function release() {
  if (!run) return;
  clearInterval(run.timer);
  run.stream.getTracks().forEach((t) => { t.onended = t.onmute = t.onunmute = null; t.stop(); });
  if (run.ctx) { run.ctx.onstatechange = null; run.ctx.close().catch(() => {}); }
  if (run.wake) run.wake.release().catch(() => {});
  run = null;
}

const stopped = (rec) => new Promise((res) => {
  if (!rec || rec.state === 'inactive') return res();
  rec.addEventListener('stop', res, { once: true });
  rec.stop();
  setTimeout(res, 3000);
});

async function finish() {
  if (!run || run.over) return;
  run.over = true;
  const r = run, wall = (performance.now() - (r.t0 || r.from)) / 1000;
  clearInterval(r.timer);
  $('stop').disabled = true;
  $('prompt').textContent = 'Analyzing the recording…';
  await Promise.all([stopped(r.rec), stopped(r.pcmRec)]);
  const info = { mime: r.rec.mimeType, asked: 256000, got: r.rec.audioBitsPerSecond, inputs: [], ctxRate: r.ctx.sampleRate };
  try { info.inputs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput'); } catch (_) { /* list is optional */ }
  const blob = new Blob(r.chunks, { type: info.mime });
  const decoder = new OfflineAudioContext(1, 1, 48000);
  release(); // the microphone is free before the slow part
  await new Promise((res) => setTimeout(res, 50));
  let report;
  try { report = await build(r, info, blob, decoder, wall); } catch (e) { report = `Piano mic test ${APP_VERSION}\nThe report failed: ${e.name} ${e.message}`; }
  audioBlob = blob;
  if (audioUrl) URL.revokeObjectURL(audioUrl);
  audioUrl = URL.createObjectURL(audioBlob);
  save({ running: false, report, folder: '' });
  home();
  scrollTo(0, 0);
}

async function build(r, info, blob, decoder, wall) {
  const out = [`Piano mic test ${APP_VERSION}`, `when: ${new Date().toLocaleString('en-US', { timeZone: 'America/New_York' })} ET`];
  const uad = navigator.userAgentData;
  let device = navigator.userAgent;
  if (uad) try { const h = await uad.getHighEntropyValues(['model', 'platformVersion', 'uaFullVersion']); device = `${h.model || uad.platform}, ${uad.platform} ${h.platformVersion}, Chrome ${h.uaFullVersion}`; } catch (_) { /* keep the long string */ }
  out.push(`device: ${device}`, `installed app: ${matchMedia('(display-mode: standalone)').matches ? 'yes' : 'no'}`);
  const s = r.set, c = r.caps;
  out.push(`microphone: ${r.track.label || 'unnamed'} (${info.inputs.length} input${info.inputs.length === 1 ? '' : 's'}: ${info.inputs.map((d) => d.label).join(' | ')})`);
  out.push(`track: ${s.sampleRate || '?'} Hz, ${s.channelCount || '?'} ch, echo cancel ${s.echoCancellation}, noise suppression ${s.noiseSuppression}, auto gain ${s.autoGainControl}${s.voiceIsolation !== undefined ? ', voice isolation ' + s.voiceIsolation : ''}`);
  out.push(`phone allows: up to ${(c.channelCount && c.channelCount.max) || '?'} ch, ${c.sampleRate ? c.sampleRate.min + '-' + c.sampleRate.max + ' Hz' : 'rate unknown'}; audio engine ${info.ctxRate} Hz`);
  const l = r.lv;
  if (l.n) {
    out.push(`stereo: ${stereoWord(l, s.channelCount || 1)}`);
    out.push(`levels: peak L ${fmtDb(db(l.peak[0]))} dB, R ${fmtDb(db(l.peak[1]))} dB, clipped samples ${l.clip}, loudest moment ${fmtDb(db(l.loud))} dB, quiet room ${l.quiet.n ? fmtDb(db(Math.sqrt(l.quiet.s / l.quiet.n))) : '?'} dB`);
  } else out.push('levels: not measured');

  let fileLine = `recorder: ${info.mime}, start event after ${Math.round(r.startLag || 0)} ms, asked 256 kbps, says ${Math.round((info.got || 0) / 1000)} kbps, ${mb(blob.size)}, ${r.chunks.length} pieces, longest gap ${r.maxGap.toFixed(1)} s`;
  let syncLine = 'sync: not measured';
  let silent = [];
  try {
    const a = await decoder.decodeAudioData(await blob.arrayBuffer());
    const mono = a.getChannelData(0).slice();
    for (let ch = 1; ch < a.numberOfChannels; ch++) { const d = a.getChannelData(ch); for (let i = 0; i < mono.length; i++) mono[i] += d[i]; }
    if (a.numberOfChannels > 1) for (let i = 0; i < mono.length; i++) mono[i] /= a.numberOfChannels;
    fileLine += `; real ${Math.round(blob.size * 8 / a.duration / 1000)} kbps; file ${a.duration.toFixed(1)} s, clock ${wall.toFixed(1)} s, ${a.numberOfChannels} ch`;
    silent = silentRuns(mono, a.sampleRate);
    const y = sync(flux(mono, a.sampleRate), r.notes);
    const ms = (v) => Math.round(v * 1000);
    if (y.offset === null) syncLine = `sync: too few notes (${y.total})`;
    else syncLine = `sync: sound ${ms(y.offset)} ms after the piano's note time; spread median ${y.matched ? ms(y.dev) : '?'} ms, 90% under ${y.matched ? ms(y.dev90) : '?'} ms; matched ${y.matched}/${y.total}; guess risk ${y.ratio.toFixed(2)}${y.first !== undefined ? `; first third ${ms(y.first)} ms, last third ${ms(y.last)} ms` : ''}`;
  } catch (e) { fileLine += `; the file did not decode: ${e.name}`; }
  out.push(fileLine);

  let pcm = 'not supported';
  if (r.pcm.length) {
    const p = new Blob(r.pcm);
    try { const a = await decoder.decodeAudioData(await p.arrayBuffer()); pcm = `works, ${mb(p.size / a.duration * 60)} per minute`; } catch (e) { pcm = 'records but does not decode: ' + e.name; }
  } else if (r.pcmRec || r.pcmError) pcm = 'failed ' + (r.pcmError || 'no data');
  out.push(`lossless (webm/pcm): ${pcm}`);

  const delay = (a) => {
    const good = a.filter((x) => Number.isFinite(x) && x >= 0 && x < 300);
    return a.length ? `${a.length} notes, median ${good.length ? quantile(good, 0.5).toFixed(0) : '?'} ms, 95% under ${good.length ? quantile(good, 0.95).toFixed(0) : '?'} ms${good.length < a.length ? `, ${a.length - good.length} with a strange time` : ''}` : 'no notes';
  };
  out.push(`piano: ${piano() || 'not connected'}${midi.state().inputs.length > 1 ? ` (one of ${midi.state().inputs.length} inputs: ${midi.state().inputs.map((x) => x.name + (x.connected ? '' : ' off')).join(' | ')})` : ''}`, `piano delay before recording: ${delay(before)}`, `piano delay while recording: ${delay(r.lag)}`, syncLine);
  out.push(`screen locked or app left: ${r.hidden ? 'yes' : 'no'}; silent stretches in the file: ${silent.length ? silent.map(([a, b]) => `${a.toFixed(0)}-${b.toFixed(0)} s`).join(', ') : 'none'}`);
  out.push(`events: ${r.events.length ? '\n  ' + r.events.slice(0, 40).join('\n  ') : 'none'}`);
  out.push(`keep screen on: ${r.woke ? 'works' : navigator.wakeLock ? 'refused' : 'not supported'}`);
  if (navigator.storage && navigator.storage.estimate) {
    const e = await navigator.storage.estimate(), kept = navigator.storage.persisted ? await navigator.storage.persisted() : false;
    out.push(`storage: ${mb(e.usage || 0)} used of ${((e.quota || 0) / 1073741824).toFixed(1)} GB, protected from cleanup ${kept ? 'yes' : 'no'}`);
  }
  let enc = 'no';
  try { if (window.AudioEncoder && (await window.AudioEncoder.isConfigSupported({ codec: 'opus', sampleRate: 48000, numberOfChannels: 2, bitrate: 256000 })).supported) enc = 'yes'; } catch (_) { /* no */ }
  let share = 'no';
  try { if (navigator.canShare && navigator.canShare({ files: [new File([blob], 'piano.webm', { type: blob.type.split(';')[0] })] })) share = 'yes'; } catch (_) { /* no */ }
  out.push(`opus encoder for pre-roll: ${enc}; audio file sharing: ${share}; folder picker: ${typeof window.showDirectoryPicker === 'function' ? 'yes' : 'no'}`);
  return out.join('\n');
}

document.addEventListener('visibilitychange', () => {
  if (!run) return;
  if (document.hidden) { run.hidden = true; event('screen off or app left'); } else {
    event('back on screen');
    if (run.ctx && run.ctx.state !== 'running') run.ctx.resume().catch(() => {});
    lock();
  }
});
addEventListener('beforeunload', (e) => { if (run) e.preventDefault(); });

home();
midi.autoConnect();
