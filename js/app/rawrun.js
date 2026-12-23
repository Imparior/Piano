// Nothing played is lost (big check F2): the keys of a finished timed run are stored BEFORE the judge reads them.
// The stored copy goes away once the judged run is saved; when judging breaks, or the page dies in the middle of it,
// the run goes into the history unjudged: its keys are kept, it counts toward nothing.
import * as E from '../engine/index.js';
import { findSong, read, saveProg, write } from './store.js';
import { ST } from './state.js';

const RAW_KEY = 'piano.rawrun';

export function keepRaw(song, key, res, now = Date.now()) {
  const raw = { t: now, song, key, res };
  write(RAW_KEY, raw);
  return raw;
}

export function dropRaw() {
  try { localStorage.removeItem(RAW_KEY); } catch (_) { /* */ }
}

// true when the run is in the history (now or already); false when it could not be put there, and the copy stays
export function logRaw(raw = read(RAW_KEY, null)) {
  if (!raw || !raw.res || !raw.song) return false;
  try {
    const { t, song, key, res } = raw;
    if (!ST.prog.log.some((e) => e && (e.t === t || e.keys === res.keys) && e.song === song && e.range === key && e.hands === res.hands)) {
      const s = findSong(song);
      // the attempt fields are a comfort: what broke the judge may break them too, the keys go in without them
      try { E.logAbandoned(ST.prog, song, key, res, t, s ? E.bars(s) : null, s ? { song: s } : null); } catch (_) { E.logAbandoned(ST.prog, song, key, res, t); }
    }
    saveProg();
    dropRaw();
    return true;
  } catch (_) { return false; }
}
