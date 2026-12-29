// js/app/takes.js: "Old takes" (audio stage 0): the finished tries of a piece, each played again as it was recorded
// (keys, force, lengths, pedal; engine/replay.js mineTake) on the piano's speakers, or on this device without the piano.
// The list is the sheet 'takes' opened from the piece's card in Songs; what sounds is ST.listen with replay: true, so
// leaving the screen, hiding the app and a pulled cable end it the same way as Flow's "Hear it".
import * as E from '../engine/index.js';
import { ST } from './state.js';
import { $, S, findSong, songLog, toast } from './store.js';
import { pianoOut, remember } from './replay.js';
import * as TR from './transport.js';
import { audio, metroDrop, stopListen } from './listen.js';
import { paintSheet } from './screens.js';

export const takesOf = (song) => E.fullTries(songLog(), song.base || song.id, E.bars(song).length);
const takeOfRow = (row) => E.mineTake({ keys: row.keys.filter(Boolean), ped: row.ped || [] });
export const takePlaying = () => (ST.listen && ST.listen.take) || null;
export function takesStop() { if (takePlaying()) stopListen(); }

const clock = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const MODE = { perf: 'Perform', recall: 'From memory', rhythm: 'Rhythm' };
const HAND = { B: 'both hands', R: 'right hand', L: 'left hand' };
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function takesSheetHtml() {
  const song = findSong(S.takes);
  if (!song) return '';
  const all = E.bars(song).length, on = takePlaying(), id = (r) => E.attemptId(r);
  const rows = takesOf(song).map((r) => {
    const [, to] = r.range.split('-').map(Number), old = String(r.song).split('~')[0].endsWith('-v1');
    const bars = old ? `first arrangement, bars 1–${to}` : to >= all ? `whole piece, bars 1–${to}` : `bars 1–${to}`;
    const bits = [MODE[r.mode] || 'Learn', bars, HAND[r.hands] || r.hands, r.errs ? r.errs + (r.errs === 1 ? ' mistake' : ' mistakes') : 'no mistakes'];
    const len = clock(takeOfRow(r).ms), live = on === id(r);
    return `<div class="row take" data-take="${esc(id(r))}"><div class="g"><div class="t">${esc(new Date(r.t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))} · <span class="tklen" data-len="${len}">${len}</span></div><div class="meta">${esc(bits.join(' · '))}</div></div><button class="btn${live ? ' pri' : ''}" data-act="take" data-v="${esc(id(r))}">${live ? 'Stop' : 'Play'}</button></div>`;
  }).join('');
  const out = pianoOut() ? 'Plays on the piano, as you played it: the same keys, force and lengths.' : 'The piano is not connected: this plays on the device. Connect it to hear it on the piano.';
  return `<div class="h2">Old takes · ${esc(song.title)}</div><p class="meta" id="takeOut">${out} Closing the list stops it.</p>
    <div class="takes">${rows || '<p class="meta">No finished tries from bar 1 yet.</p>'}</div><button class="btn" data-act="sheet" data-v="">Close</button>`;
}

export function openTakes(songId) { S.takes = songId; S.sheet = 'takes'; paintSheet(); }

// The buttons and the running time change in place: a repaint would scroll the list back to its top.
function mark(id, at) {
  for (const row of document.querySelectorAll('#sheet .take')) {
    const live = row.dataset.take === id, btn = row.querySelector('button'), len = row.querySelector('.tklen');
    btn.textContent = live ? 'Stop' : 'Play';
    btn.classList.toggle('pri', live);
    const text = live ? clock(at) + ' / ' + len.dataset.len : len.dataset.len;
    if (len.textContent !== text) len.textContent = text;
  }
}

let lock = null; // the screen stays on while a take sounds: a full one runs for minutes without a touch
async function wake(job) {
  try {
    const l = await navigator.wakeLock.request('screen');
    if (ST.listen && ST.listen.job === job) lock = l; else l.release();
  } catch (_) { /* no wake lock here, or refused (battery saver) */ }
}
function unwake() { if (lock) { lock.release().catch(() => {}); lock = null; } }

// One stored try on the piano (or on the device without it). id marks what sounds; alive() false ends it; tick(ms) while it
// sounds, tick(null) when it is over.
export function playOld(row, id, alive, tick) {
  stopOld();
  try { audio(); } catch (_) { /* the clock is the sound context */ }
  if (!ST.actx) { toast('No sound output available'); return false; }
  metroDrop();
  const J = TR.playTake(takeOfRow(row), { out: pianoOut() ? 'midi' : 'phone', lead: 120, sent: remember, alive });
  ST.listen = { tms: [], raf: 0, job: J, replay: true, take: id };
  wake(J);
  tick(0);
  const timer = setInterval(() => {
    if (ST.listen && ST.listen.job === J && TR.running(J)) { tick(performance.now() - J.t0); return; }
    clearInterval(timer);
    if (ST.listen && ST.listen.job === J) stopListen();
    if (!takePlaying()) { unwake(); tick(null); }
  }, 250);
  return true;
}
export function stopOld() { stopListen(); unwake(); }
export const lengthOf = (row) => takeOfRow(row).ms;

// Play (or stop) one row of the open list
export function takesAct(id) {
  const same = takePlaying() === id;
  stopOld();
  mark(null);
  const song = findSong(S.takes), row = !same && song && takesOf(song).find((r) => E.attemptId(r) === id);
  if (!row) return;
  playOld(row, id, () => S.sheet === 'takes', (ms) => { if (ms != null) mark(id, ms); else if ($('sheet').querySelector('.take')) mark(null); });
}
