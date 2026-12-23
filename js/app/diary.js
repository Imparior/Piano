// The error diary on this device (engine/errlog.js): every error the app does not handle, and the ones it catches to
// keep a run. It goes to the backup with the rest (errors/<device>.json).
import * as E from '../engine/index.js';
import * as V from '../views.js';
import { S, read } from './store.js';

let last = { msg: '', t: 0 };
export function noteError(err) {
  try {
    const msg = E.errText(err), t = Date.now();
    if (msg === last.msg && t - last.t < 5000) return; // a loop that throws every frame writes once in 5 s
    last = { msg, t };
    localStorage.setItem(E.ERR_KEY, JSON.stringify(E.addError(read(E.ERR_KEY, []), { t, v: V.APP_VERSION, scr: S.screen || '', msg })));
  } catch (_) { /* the diary must never break the app */ }
}

export function watchErrors() {
  window.addEventListener('error', (e) => noteError(e.error || e.message));
  window.addEventListener('unhandledrejection', (e) => noteError(e.reason));
}
