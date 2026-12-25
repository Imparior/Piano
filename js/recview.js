// HTML of the sound recorder (audio stage 3): the button in the top line, the Recording sheet, the Recordings screen and
// the Settings cards. Strings only; js/app/recording.js holds the state and paints. Look: the approved mockup of 2026-12-25.
import { db, quantile } from './mic/analyze.js';
import { dayN, lenOf, timeOf } from './rec/keep.js';

export { dayN };

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></svg>';
const PLAY = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.2v11.6a.6.6 0 0 0 .9.5l9.300-5.800a.6.6 0 0 0 0-1L4.900 1.700A.6.6 0 0 0 4 2.200z"/></svg>';
const STOP = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.500" y="3.500" width="9" height="9" rx="1.500"/></svg>';
const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.600l2.600 5.300 5.800.8-4.200 4.100 1 5.800-5.200-2.700-5.200 2.700 1-5.800-4.200-4.100 5.800-.8z"/></svg>';
const BIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4.500h4V7M7 7l1 12.500h8L17 7M10.500 11v5M13.500 11v5"/></svg>';

export function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), p = (n) => String(n).padStart(2, '0');
  return h ? h + ':' + p(Math.floor(s / 60) % 60) + ':' + p(s % 60) : Math.floor(s / 60) + ':' + p(s % 60);
}
export const size = (b) => (b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : b >= 104857600 ? Math.round(b / 1048576) + ' MB' : (b ? Math.max(0.1, b / 1048576).toFixed(1) : 0) + ' MB');
export function when(t, now = Date.now()) {
  const d = new Date(t), same = d.toDateString() === new Date(now).toDateString();
  return (same ? 'Today' : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })) + ', ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

// The place of a level on the meter, 0..100: 60 dB from left to right.
export const width = (peak) => Math.max(0, Math.min(100, ((db(peak) + 60) / 60) * 100));

// v: { st: the recorder's state(), mode, perm, ms }
export function micButton(v) {
  if (v.st === 'rec' || v.st === 'saving' || v.st === 'tail') {
    return `<button class="recb on${v.st === 'rec' ? '' : ' tail'}" data-act="rec" data-x="mic" aria-label="Stop recording" title="Stop recording"><span class="rd"></span><span class="rct" id="recTm">${clock(v.ms)}</span><span class="lv" id="recLv"><i></i><i></i><i></i><i></i></span><span class="st"><i></i></span></button>`;
  }
  const lab = { man: 'Start recording', auto: v.st === 'armed' ? 'Recording: automatic' : 'Recording: automatic, waiting' }[v.mode] || 'Recording is off';
  return `<button class="recb ${v.mode}${v.st === 'armed' ? ' armed' : ''}${v.perm === 'denied' ? ' bad' : ''}${v.st === 'opening' ? ' wait' : ''}" data-act="rec" data-x="mic" aria-label="${lab}" title="${lab}">${MIC}</button>`;
}

const seg = (x, cur, l) => `<div class="seg recseg">${l.map(([v, n]) => `<button aria-pressed="${v === cur}" data-act="rec" data-x="${x}" data-v="${v}">${n}</button>`).join('')}</div>`;
export const MODES = [['off', 'Off'], ['man', 'Manual'], ['auto', 'Auto']];
export const keepText = (c) => [c.full && 'full pieces', c.keep && `tries over ${c.keep} s`].filter(Boolean).join(' and ') || 'nothing, choose it in Settings';
const autoText = (c) => `Every song try is recorded, from 2 s before the first note to 3 s after the last. Kept: ${keepText(c)}. The microphone is open while a song is open.`;
export const modeText = (mode, c) => (mode === 'auto' ? autoText(c) : MODE_TEXT[mode] || '');
const MODE_TEXT = { off: 'Nothing is recorded and the phone lets the microphone go.', man: 'Tap the microphone to start, tap again to stop. One recording can run through many tries and screens.' };
export const HOW_ALLOW = 'Chrome › site settings of Piano › Microphone › Allow. Then come back here.';

function permLine(v) {
  if (v.perm === 'granted') return `<div class="recl"><span class="dot"></span><div class="g">Microphone allowed</div><span class="meta">${esc(v.mic || 'Phone microphone')}</span></div>`;
  if (v.perm === 'denied') return `<div class="recl"><span class="dot off"></span><div class="g">Microphone is blocked<div class="meta">${HOW_ALLOW}</div></div><button class="btn" data-act="rec" data-x="allow">Check again</button></div>`;
  return '<div class="recl"><span class="dot warn"></span><div class="g">Microphone not allowed yet<div class="meta">The phone will ask once</div></div><button class="btn pri" data-act="rec" data-x="allow">Allow</button></div>';
}

// v adds: can (this browser records), c (cfg.rec), wait (why Auto does not listen now), metro (the song's metronome is on), n (recordings), note (line under the meter), err
export function sheetBody(v) {
  if (!v.can) return '<div class="recbox w"><div class="g">This browser cannot record sound<div class="meta">Open Piano in Chrome on the phone. Playing and progress work here as before.</div></div></div>';
  const live = ['rec', 'saving', 'tail'].includes(v.st), meter = v.perm === 'granted' || live;
  return `${seg('mode', v.mode, MODES)}<p class="meta recp">${modeText(v.mode, v.c)}</p>
   ${v.mode === 'auto' && v.wait ? `<div class="recbox"><div class="g">${v.wait}</div></div>` : ''}
   ${live ? '<div class="recbox"><div class="recl"><span class="recdot"></span><div class="g">Recording now</div><button class="btn pri" data-act="rec" data-x="stop">Stop</button></div></div>' : ''}
   <div class="recbox">${permLine(v)}${meter ? `<div class="recm" id="recMeter"><i></i><b></b></div><div class="recl"><div class="g meta" id="recNote">${esc(v.note)}</div>${live ? '' : '<button class="btn" data-act="rec" data-x="test">Test 5 s</button>'}</div>` : ''}${v.err ? `<div class="meta recerr">${esc(v.err)}</div>` : ''}</div>
   ${v.metro ? '<div class="recbox w"><div class="recl"><div class="g">The metronome is on<div class="meta">The microphone will hear its click</div></div><button class="btn" data-act="rec" data-x="metro">Turn off</button></div></div>' : '<p class="meta recp">The microphone hears everything in the room: the metronome, Listen, taps on the screen.</p>'}
   <div><button class="row" data-go="recs"><div class="g"><div class="t">Recordings</div><div class="meta">${v.n} on this phone</div></div><span class="meta">›</span></button><button class="row" data-act="rec" data-x="settings"><div class="g"><div class="t">What to keep, quality, storage</div><div class="meta">In Settings</div></div><span class="meta">›</span></button></div>`;
}
export const sheetHtml = (v) => `<div class="ms rs" role="dialog" aria-label="Recording"><div class="ms-h"><div class="h2">Recording</div><span class="sp"></span><button class="btn sq ghost" data-act="sheet" data-v="" aria-label="Close">×</button></div><div class="recsheet" id="recSheet">${sheetBody(v)}</div></div>`;

const CUT = { mic: 'the phone took the microphone', silent: 'the phone cut the sound', hidden: 'the app was left', full: 'no room was left', store: 'it could not be saved further', stall: 'the phone stopped recording', self: 'the phone stopped recording', cut: 'the app was closed' };

// rows: newest first; play = id that sounds now; used, free in bytes (free null = not known)
export function recsHtml({ rows, play, used, free, ready }) {
  const list = rows.map((r) => {
    const on = play === r.id, keys = (r.ev || []).filter((e) => e[1] >= 0 && e[2] > 0 && e[0] >= (r.from || 0)).length, st = !!(r.star || r.wk);
    const bits = [`${when(timeOf(r))} · day ${dayN(timeOf(r))}`, keys ? `${keys} key${keys === 1 ? '' : 's'}` : 'sound only'];
    return `<div class="recrow" data-rec="${esc(r.id)}"><button class="recpl${on ? ' on' : ''}" data-act="rec" data-x="play" data-v="${esc(r.id)}" aria-label="${on ? 'Stop' : 'Play'} ${esc(r.name)}">${on ? STOP : PLAY}</button><div class="g"><div class="nm">${esc(r.name)}</div><div class="meta">${r.wk ? `<span class="recwk">Week ${r.wk}</span>` : ''}${esc(bits.join(' · '))}</div>${CUT[r.why] ? `<div class="meta recwhy">Ended early: ${CUT[r.why]}</div>` : ''}</div><span class="v"><span class="len">${clock(lenOf(r))}</span><span class="meta">${size(r.bytes)}</span></span><button class="recib${st ? ' st1' : ''}" data-act="rec" data-x="star" data-v="${esc(r.id)}" aria-pressed="${st}" aria-label="${st ? 'Remove the star from' : 'Star'} ${esc(r.name)}">${STAR}</button><button class="recib" data-act="rec" data-x="del" data-v="${esc(r.id)}" aria-label="Delete ${esc(r.name)}">${BIN}</button><i class="prg"></i></div>`;
  }).join('');
  const empty = ready ? 'Nothing recorded yet. On a song or an exercise tap the microphone in the top line and choose Manual or Auto.' : 'Opening…';
  return `<div class="blk flush">${list || `<div class="row"><div class="g meta">${empty}</div></div>`}</div>
   <div class="blk"><div class="t" style="font-size:15px">${size(used)} of recordings</div><div class="meta">Only on this phone${free ? `, room for about ${Math.max(1, Math.round(free / 1920000 / 60))} more hours` : ''}. The sound is not sent to GitHub and is not in the backup file.</div></div>`;
}
export const vRecs = (chip, v) => `<div class="top"><button class="btn sq" data-go="songs" aria-label="Back">‹</button><h1>Recordings</h1>${chip}</div><div class="scroll" id="recsBox">${recsHtml(v)}</div>`;

const sw = (k, on, l) => `<button class="sw" role="switch" aria-checked="${!!on}" data-act="rec" data-x="tog" data-v="${k}" aria-label="${l}"></button>`;
const GB4 = 1073741824 / 7.7e6; // takes of 4 minutes in a GB
// a choice under its words, over the whole width: three or four answers do not fit beside them
const rows2 = (t, m, c) => `<div class="row recstk"><div><div class="t">${t}</div><div class="meta">${m}</div></div>${c}</div>`;
const row = (t, m, c = '') => `<div class="row"><div class="g"><div class="t">${t}</div><div class="meta">${m}</div></div>${c}</div>`;
export function settingsHtml(v) {
  if (!v.can) return `<div class="blk flush" id="recSet"><p class="cap" style="padding-top:10px">Recording · microphone</p>${row('Record', 'This browser cannot record sound. Open Piano in Chrome on the phone.')}</div>`;
  const got = v.got, c = v.c;
  return `<div class="blk flush" id="recSet"><p class="cap" style="padding-top:10px">Recording · microphone</p>${rows2('Record', modeText(v.mode, c), seg('mode', v.mode, MODES))}
   ${row('Keep full pieces', 'Auto: every take from the first bar to the last', sw('full', c.full, 'Keep full pieces'))}
   ${rows2('Keep other tries longer than', 'Shorter ones are dropped. From 10 s on you can still keep one by hand', seg('keep', String(c.keep), [['15', '15 s'], ['30', '30 s'], ['60', '60 s'], ['0', 'None']]))}
   ${row('One take a week', 'The best full take of the week gets a star and stays for good', sw('weekly', c.weekly, 'One take a week'))}
   ${v.raw ? rows2('Quality', v.q === 'raw' ? 'No compression, about 44 MB for 4 minutes' : 'Opus 256 kbps, 7.7 MB for 4 minutes', seg('q', v.q, [['high', 'High'], ['raw', 'Lossless']])) : row('Quality', '256 kbps, 7.7 MB for 4 minutes')}
   ${row('Microphone', { granted: 'Allowed', denied: 'Blocked. ' + HOW_ALLOW }[v.perm] || 'Not asked yet', '<button class="btn" data-act="rec" data-x="sheet">Test</button>')}
   <button class="row" data-act="rec" data-x="diag" aria-expanded="${!!v.diag}"><div class="g"><div class="t">What the phone gives</div><div class="meta">${v.diag ? (got ? diag(got) : 'Record once, then the numbers of that recording are here.') : 'Sample rate, channels, processing'}</div></div><span class="meta">${v.diag ? '▴' : '▾'}</span></button>
   <button class="row" data-go="recs"><div class="g"><div class="t">Recordings</div><div class="meta">${v.n} on this phone, ${size(v.used)}. Not sent to GitHub, not in the backup file.</div></div><span class="meta">›</span></button>
   ${rows2('Limit', c.lim ? `About ${(Math.round((c.lim * GB4) / 100) * 100).toLocaleString('en-US')} takes of 4 minutes` : 'Until the phone is full', seg('lim', String(c.lim), [['2', '2 GB'], ['10', '10 GB'], ['30', '30 GB'], ['0', 'None']]))}
   ${rows2('At the limit', 'Starred and manual recordings are never deleted by themselves', seg('when', c.when, [['ask', 'Ask me'], ['old', 'Delete the oldest']]))}</div>`;
}
const flag = (x) => (x === true ? 'on' : x === false ? 'off' : 'not said');
const lagOf = (r) => { const l = (r.ev || []).filter((e) => e[3] >= 0 && e[3] < 300).map((e) => e[3]); return l.length ? `, they reach the app in ${Math.round(quantile(l, 0.5))} ms` : ''; };
export const diag = (r) => [`${r.set.rate || '?'} Hz, ${r.set.ch || '?'} channel${r.set.ch === 1 ? '' : 's'}${r.set.mic ? ', ' + esc(r.set.mic) : ''}`, `Echo cancellation ${flag(r.set.ec)}, noise suppression ${flag(r.set.ns)}, automatic gain ${flag(r.set.agc)}`, `${esc(r.mime)}, ${r.fileMs ? Math.round((r.bytes * 8) / r.fileMs) : '?'} kbps in fact`, `Loudest point ${r.peak > 0 ? db(r.peak).toFixed(1) + ' dB' : 'not measured'}, clipped samples ${r.clip || 0}`, `Keys heard ${(r.ev || []).filter((e) => e[1] >= 0 && e[2] > 0).length}${lagOf(r)}`, syncText(r)].join('<br>');
// How well sound and keys were lined up: measured on this recording, no promise for another one
function syncText(r) {
  const y = r.sync;
  if (!y) return 'Sound and keys: not lined up yet';
  if (y.off != null) return `Sound ${Math.abs(y.off)} ms ${y.off < 0 ? 'before' : 'after'} the keys, found from ${y.got} of ${y.n} strokes, half of them within ${y.dev} ms${y.first != null ? `; start ${y.first}, end ${y.last}` : ''}`;
  return y.why === 'few' ? `Sound and keys: too few strokes to line up (${y.n})` : y.why === 'unsure' ? `Sound and keys: no sure answer (${y.got} of ${y.n} strokes heard)` : 'Sound and keys: could not be lined up';
}

// The limit is reached and he wants to be asked: l = what would go
export const limitHtml = ({ lim, list, bytes }) => `<div class="ms rs" role="dialog" aria-label="${lim} GB is reached"><div class="ms-h"><div class="h2">${lim} GB is reached</div><span class="sp"></span><button class="btn sq ghost" data-act="sheet" data-v="" aria-label="Close">×</button></div><div class="recsheet">
  ${list.length ? `<p class="meta recp">These are the oldest ones without a star that were recorded by themselves. Starred and manual recordings are not on the list.</p>
  <div class="reclim">${list.map((r) => `<div class="row"><div class="g"><div class="t">${esc(r.name)}</div><div class="meta">${when(timeOf(r))} · ${clock(lenOf(r))}</div></div><span class="meta">${size(r.bytes)}</span></div>`).join('')}</div>
  <button class="btn del" data-act="rec" data-x="limgo">Delete these ${list.length}, ${size(bytes)}</button>` : '<p class="meta recp">Everything left has a star or was recorded by hand, so nothing goes by itself. Delete some in Recordings or raise the limit.</p>'}
  <button class="btn" data-act="rec" data-x="settings">Raise the limit</button><button class="btn ghost" data-act="sheet" data-v="">Not now</button></div></div>`;
