// HTML of the sound recorder (audio stage 3): the button in the top line, the Recording sheet, the Recordings screen and
// the Settings cards. Strings only; js/app/recording.js holds the state and paints. Look: the approved mockup of 2026-12-25.
import { db, quantile } from './mic/analyze.js';

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></svg>';
const PLAY = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.2v11.6a.6.6 0 0 0 .9.5l9.300-5.800a.6.6 0 0 0 0-1L4.900 1.700A.6.6 0 0 0 4 2.200z"/></svg>';
const STOP = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.500" y="3.500" width="9" height="9" rx="1.500"/></svg>';
const BIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4.500h4V7M7 7l1 12.500h8L17 7M10.500 11v5M13.500 11v5"/></svg>';

export function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), p = (n) => String(n).padStart(2, '0');
  return h ? h + ':' + p(Math.floor(s / 60) % 60) + ':' + p(s % 60) : Math.floor(s / 60) + ':' + p(s % 60);
}
export const size = (b) => (b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : b >= 104857600 ? Math.round(b / 1048576) + ' MB' : (b ? Math.max(0.1, b / 1048576).toFixed(1) : 0) + ' MB');
const DAY1 = Date.UTC(2026, 11, 8); // his first day at the piano
export const dayN = (t) => { const d = new Date(t); return Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - DAY1) / 86400000) + 1; };
export function when(t, now = Date.now()) {
  const d = new Date(t), same = d.toDateString() === new Date(now).toDateString();
  return (same ? 'Today' : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })) + ', ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

// The place of a level on the meter, 0..100: 60 dB from left to right.
export const width = (peak) => Math.max(0, Math.min(100, ((db(peak) + 60) / 60) * 100));

// v: { st: idle | opening | rec | saving, mode, perm, ms }
export function micButton(v) {
  if (v.st === 'rec' || v.st === 'saving') {
    return `<button class="recb on${v.st === 'saving' ? ' tail' : ''}" data-act="rec" data-x="mic" aria-label="Stop recording" title="Stop recording"><span class="rd"></span><span class="rct" id="recTm">${clock(v.ms)}</span><span class="lv" id="recLv"><i></i><i></i><i></i><i></i></span><span class="st"><i></i></span></button>`;
  }
  const lab = v.mode === 'man' ? 'Start recording' : 'Recording is off';
  return `<button class="recb ${v.mode === 'man' ? 'man' : 'off'}${v.perm === 'denied' ? ' bad' : ''}${v.st === 'opening' ? ' wait' : ''}" data-act="rec" data-x="mic" aria-label="${lab}" title="${lab}">${MIC}</button>`;
}

const seg = (x, cur, l) => `<div class="seg recseg">${l.map(([v, n]) => `<button aria-pressed="${v === cur}" data-act="rec" data-x="${x}" data-v="${v}">${n}</button>`).join('')}</div>`;
export const MODES = [['off', 'Off'], ['man', 'Manual']];
export const MODE_TEXT = { off: 'Nothing is recorded and the phone lets the microphone go.', man: 'Tap the microphone to start, tap again to stop. One recording can run through many tries and screens.' };
export const HOW_ALLOW = 'Chrome › site settings of Piano › Microphone › Allow. Then come back here.';

function permLine(v) {
  if (v.perm === 'granted') return `<div class="recl"><span class="dot"></span><div class="g">Microphone allowed</div><span class="meta">${esc(v.mic || 'Phone microphone')}</span></div>`;
  if (v.perm === 'denied') return `<div class="recl"><span class="dot off"></span><div class="g">Microphone is blocked<div class="meta">${HOW_ALLOW}</div></div><button class="btn" data-act="rec" data-x="allow">Check again</button></div>`;
  return '<div class="recl"><span class="dot warn"></span><div class="g">Microphone not allowed yet<div class="meta">The phone will ask once</div></div><button class="btn pri" data-act="rec" data-x="allow">Allow</button></div>';
}

// v adds: can (this browser records), metro (the song's metronome is on), n (recordings), note (line under the meter), err
export function sheetBody(v) {
  if (!v.can) return '<div class="recbox w"><div class="g">This browser cannot record sound<div class="meta">Open Piano in Chrome on the phone. Playing and progress work here as before.</div></div></div>';
  const live = v.st === 'rec' || v.st === 'saving', meter = v.perm === 'granted' || live;
  return `${seg('mode', v.mode, MODES)}<p class="meta recp">${MODE_TEXT[v.mode] || ''}</p>
   ${live ? '<div class="recbox"><div class="recl"><span class="recdot"></span><div class="g">Recording now</div><button class="btn pri" data-act="rec" data-x="stop">Stop</button></div></div>' : ''}
   <div class="recbox">${permLine(v)}${meter ? `<div class="recm" id="recMeter"><i></i><b></b></div><div class="recl"><div class="g meta" id="recNote">${esc(v.note)}</div>${live ? '' : '<button class="btn" data-act="rec" data-x="test">Test 5 s</button>'}</div>` : ''}${v.err ? `<div class="meta recerr">${esc(v.err)}</div>` : ''}</div>
   ${v.metro ? '<div class="recbox w"><div class="recl"><div class="g">The metronome is on<div class="meta">The microphone will hear its click</div></div><button class="btn" data-act="rec" data-x="metro">Turn off</button></div></div>' : '<p class="meta recp">The microphone hears everything in the room: the metronome, Listen, taps on the screen.</p>'}
   <div><button class="row" data-go="recs"><div class="g"><div class="t">Recordings</div><div class="meta">${v.n} on this phone</div></div><span class="meta">›</span></button><button class="row" data-act="rec" data-x="settings"><div class="g"><div class="t">Quality, microphone</div><div class="meta">In Settings</div></div><span class="meta">›</span></button></div>`;
}
export const sheetHtml = (v) => `<div class="ms rs" role="dialog" aria-label="Recording"><div class="ms-h"><div class="h2">Recording</div><span class="sp"></span><button class="btn sq ghost" data-act="sheet" data-v="" aria-label="Close">×</button></div><div class="recsheet" id="recSheet">${sheetBody(v)}</div></div>`;

const CUT = { mic: 'the phone took the microphone', silent: 'the phone cut the sound', hidden: 'the app was left', full: 'no room was left', store: 'it could not be saved further', stall: 'the phone stopped recording', self: 'the phone stopped recording', cut: 'the app was closed' };

// rows: newest first; play = id that sounds now; used, free in bytes (free null = not known)
export function recsHtml({ rows, play, used, free, ready }) {
  const list = rows.map((r) => {
    const on = play === r.id, keys = (r.ev || []).filter((e) => e[1] >= 0 && e[2] > 0).length;
    const bits = [`${when(r.t)} · day ${dayN(r.t)}`, keys ? `${keys} key${keys === 1 ? '' : 's'}` : 'sound only'];
    return `<div class="recrow" data-rec="${esc(r.id)}"><button class="recpl${on ? ' on' : ''}" data-act="rec" data-x="play" data-v="${esc(r.id)}" aria-label="${on ? 'Stop' : 'Play'} ${esc(r.name)}">${on ? STOP : PLAY}</button><div class="g"><div class="nm">${esc(r.name)}</div><div class="meta">${esc(bits.join(' · '))}</div>${CUT[r.why] ? `<div class="meta recwhy">Ended early: ${CUT[r.why]}</div>` : ''}</div><span class="v"><span class="len">${clock(r.ms)}</span><span class="meta">${size(r.bytes)}</span></span><button class="recib" data-act="rec" data-x="del" data-v="${esc(r.id)}" aria-label="Delete ${esc(r.name)}">${BIN}</button><i class="prg"></i></div>`;
  }).join('');
  const empty = ready ? 'Nothing recorded yet. On a song or an exercise tap the microphone in the top line and choose Manual.' : 'Opening…';
  return `<div class="blk flush">${list || `<div class="row"><div class="g meta">${empty}</div></div>`}</div>
   <div class="blk"><div class="t" style="font-size:15px">${size(used)} of recordings</div><div class="meta">Only on this phone${free ? `, room for about ${Math.max(1, Math.round(free / 1920000 / 60))} more hours` : ''}. The sound is not sent to GitHub and is not in the backup file.</div></div>`;
}
export const vRecs = (chip, v) => `<div class="top"><button class="btn sq" data-go="songs" aria-label="Back">‹</button><h1>Recordings</h1>${chip}</div><div class="scroll" id="recsBox">${recsHtml(v)}</div>`;

const row = (t, m, c = '') => `<div class="row"><div class="g"><div class="t">${t}</div><div class="meta">${m}</div></div>${c}</div>`;
export function settingsHtml(v) {
  if (!v.can) return `<div class="blk flush" id="recSet"><p class="cap" style="padding-top:10px">Recording · microphone</p>${row('Record', 'This browser cannot record sound. Open Piano in Chrome on the phone.')}</div>`;
  const got = v.got;
  return `<div class="blk flush" id="recSet"><p class="cap" style="padding-top:10px">Recording · microphone</p>${row('Record', MODE_TEXT[v.mode] || '', seg('mode', v.mode, MODES))}
   ${v.raw ? row('Quality', v.q === 'raw' ? 'No compression, about 44 MB for 4 minutes' : 'Opus 256 kbps, 7.7 MB for 4 minutes', seg('q', v.q, [['high', 'High'], ['raw', 'Lossless']])) : row('Quality', '256 kbps, 7.7 MB for 4 minutes')}
   ${row('Microphone', { granted: 'Allowed', denied: 'Blocked. ' + HOW_ALLOW }[v.perm] || 'Not asked yet', '<button class="btn" data-act="rec" data-x="sheet">Test</button>')}
   <button class="row" data-act="rec" data-x="diag" aria-expanded="${!!v.diag}"><div class="g"><div class="t">What the phone gives</div><div class="meta">${v.diag ? (got ? diag(got) : 'Record once, then the numbers of that recording are here.') : 'Sample rate, channels, processing'}</div></div><span class="meta">${v.diag ? '▴' : '▾'}</span></button>
   <button class="row" data-go="recs"><div class="g"><div class="t">Recordings</div><div class="meta">${v.n} on this phone, ${size(v.used)}. Not sent to GitHub, not in the backup file.</div></div><span class="meta">›</span></button></div>`;
}
const flag = (x) => (x === true ? 'on' : x === false ? 'off' : 'not said');
const lagOf = (r) => { const l = (r.ev || []).filter((e) => e[3] >= 0 && e[3] < 300).map((e) => e[3]); return l.length ? `, they reach the app in ${Math.round(quantile(l, 0.5))} ms` : ''; };
export const diag = (r) => [`${r.set.rate || '?'} Hz, ${r.set.ch || '?'} channel${r.set.ch === 1 ? '' : 's'}${r.set.mic ? ', ' + esc(r.set.mic) : ''}`, `Echo cancellation ${flag(r.set.ec)}, noise suppression ${flag(r.set.ns)}, automatic gain ${flag(r.set.agc)}`, `${esc(r.mime)}, ${r.fileMs ? Math.round((r.bytes * 8) / r.fileMs) : '?'} kbps in fact`, `Loudest point ${r.peak > 0 ? db(r.peak).toFixed(1) + ' dB' : 'not measured'}, clipped samples ${r.clip || 0}`, `Keys heard ${(r.ev || []).filter((e) => e[1] >= 0 && e[2] > 0).length}${lagOf(r)}`].join('<br>');
