// js/app/paused.js: an open lesson survives the app being closed (lessons check of 0.107.2: Android closes it in the
// background and the paused lesson was gone, both Today's and Start Learning's). Written while a lesson is open, read once
// at start; yesterday's is dropped. The results themselves are saved run by run, this is only where he was.
import * as V from '../views.js';
import { ST } from './state.js';
import { gdRestore, gdSave } from './guided.js';
import { sesRestore, sesSave } from './today.js';

const KEY = 'piano.paused.v1';

export function savePaused() {
  try {
    const ses = sesSave(), gd = gdSave();
    if (ses || gd) localStorage.setItem(KEY, JSON.stringify({ v: V.APP_VERSION, t: Date.now(), ses, gd }));
    else localStorage.removeItem(KEY);
  } catch (_) { /* no room: the lesson then lives as long as the app, as before */ }
}

export function initPaused() {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (x && new Date(x.t).toDateString() === new Date().toDateString()) {
      if (x.ses) sesRestore(x.ses);
      if (x.gd) gdRestore(x.gd);
    }
  } catch (_) { /* unreadable: a plain start */ }
  ST.savePaused = savePaused;
  savePaused();
  setInterval(savePaused, 3000);
  addEventListener('pagehide', savePaused);
  document.addEventListener('visibilitychange', () => { if (document.hidden) savePaused(); });
}
