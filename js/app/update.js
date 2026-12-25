// js/app/update.js: Service worker, update banner and install.. Split out of js/app.js (0.60.1), no behaviour change.
import * as UPD from '../updatescreen.js';
import * as V from '../views.js';
import { ST } from './state.js';
import { S, appEl } from './store.js';
import { BUSY } from './today.js';
import { banner, show } from './screens.js';
import { busyNow } from './hub.js';
import { recStop } from './recording.js';

/* ---------- boot ---------- */
export let swReg = null;

ST.installEv = null;

const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const installInfo = () => ({ standalone: standalone(), ios: isIOS(), canInstall: !!ST.installEv, checking: S.checking });

S.install = installInfo;


// Paints again after something changed behind the screen (a new version arrived, the install prompt closed). Never
// on a screen where something runs: show() would throw a song run back to note 1 and log it as failed, pause a drill,
// end a round of changes. There only the "New version" banner is put in; the next screen he opens shows the rest.
export function repaint() {
  if (!BUSY.includes(S.screen) && S.sheet !== 'takes') { show(S.screen); return; } // an old take sounding is something running too
  const main = appEl.querySelector('.main');
  if (S.newVersion && main && !main.querySelector('.banner')) main.insertAdjacentHTML('afterbegin', banner());
}

function watchWaiting(reg) {
  const flag = () => { if (reg.waiting && navigator.serviceWorker.controller) { S.newVersion = true; repaint(); } };
  flag();
  reg.addEventListener('updatefound', () => {
    const w = reg.installing;
    if (w) w.addEventListener('statechange', () => { if (w.state === 'installed') flag(); });
  });
}

export async function initSW() {
  if (!('serviceWorker' in navigator)) return;
  let reloading = false, had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    // the first worker of a new device takes the page over a few seconds after it opened: nothing to update, no reload
    if (!had) { had = true; return; }
    // another window asked for the update while something runs here: the banner, not a reload under his hands
    if (!UPD.isOn() && busyNow()) { S.newVersion = true; repaint(); return; }
    reloading = true;
    if (UPD.isOn()) UPD.set('Reloading…', 'The new version is in');
    UPD.readyToReload().then(() => location.reload());
  });
  try { swReg = await navigator.serviceWorker.register('sw.js'); watchWaiting(swReg); } catch (_) { /* http or blocked */ }
}

async function remoteVersion() {
  try {
    const r = await fetch('VERSION', { cache: 'no-store' });
    const v = (await r.text()).trim();
    return r.ok && /^\d+\.\d+\.\d+$/.test(v) ? v : null;
  } catch (_) { return null; }
}

/* resolves true once a new worker waits (downloaded), false after `ms` */
function waitForWaiting(ms) {
  return new Promise((ok) => {
    if (!swReg) return ok(false);
    if (swReg.waiting) return ok(true);
    const tm = setTimeout(() => ok(!!swReg.waiting), ms);
    const watch = (w) => w.addEventListener('statechange', () => { if (w.state === 'installed') { clearTimeout(tm); ok(true); } });
    if (swReg.installing) watch(swReg.installing);
    swReg.addEventListener('updatefound', () => swReg.installing && watch(swReg.installing), { once: true });
  });
}

/* Last resort when a worker will not take over (stuck waiting, failed install): drop the worker and the piano-* caches
   (never his data), then load from the network. One tap always ends on the new version. */
async function hardUpdate() {
  await recStop(); // a sound recording is closed before the page goes
  UPD.set('Reloading…', 'Cleaning the old copy');
  try {
    for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    for (const k of await caches.keys()) if (k.startsWith('piano-')) await caches.delete(k);
  } catch (_) { /* nothing to clean */ }
  await UPD.readyToReload();
  location.replace(location.pathname + '?fresh=' + Date.now());
}

/* tell the waiting worker to take over; the controllerchange handler reloads. No takeover in 3 s: hard update. */
async function activateWaiting() {
  await recStop();
  UPD.set('Reloading…', 'The new version is in');
  const w = swReg.waiting;
  w.postMessage('SKIP_WAITING');
  setTimeout(() => { if (w.state !== 'activated' && w.state !== 'activating') hardUpdate(); else UPD.readyToReload().then(() => location.reload()); }, 3000);
}

export async function applyUpdate() {
  UPD.show('Updating…', 'Applying the new version');
  if (swReg && swReg.waiting) return activateWaiting();
  if (swReg) {
    UPD.set('Checking for updates…');
    try { await swReg.update(); } catch (_) { /* offline */ }
    if (!swReg.waiting && swReg.installing) { UPD.set('Downloading the new version…', 'Keep the app open'); await waitForWaiting(20000); }
    if (swReg.waiting) return activateWaiting();
  }
  // no worker came out of it: if the server has a newer version than this page, do not reload the same old copy
  const v = await remoteVersion();
  if (v && v !== V.APP_VERSION) return hardUpdate();
  UPD.set('Reloading…');
  await recStop();
  await UPD.readyToReload();
  location.reload();
}

export async function checkUpdate(manual) {
  const t0 = performance.now();
  if (manual) { S.checking = true; show(S.screen); UPD.show('Checking for updates…', 'Version ' + V.APP_VERSION); }
  let v = null;
  try { if (swReg) await swReg.update(); } catch (_) { /* offline */ }
  v = await remoteVersion();
  S.checking = false;
  if (manual) await new Promise((r) => setTimeout(r, Math.max(0, 1000 - (performance.now() - t0)))); // "Checking" stays readable
  const waiting = !!(swReg && (swReg.waiting || swReg.installing));
  const found = (v && v !== V.APP_VERSION) || waiting;
  if (found) {
    S.newVersion = true;
    if (manual) {
      UPD.set('Downloading version ' + (v || 'update') + '…', 'Keep the app open');
      const ready = await waitForWaiting(20000);
      if (ready) { UPD.set('Update downloaded', v ? 'Version ' + v : ''); await new Promise((r) => setTimeout(r, 700)); return activateWaiting(); }
      UPD.result('Still downloading', 'The update will be ready soon. Tap Update then.', 2600);
    }
  } else if (manual) {
    if (v) UPD.result('Up to date', 'Version ' + V.APP_VERSION, 1800);
    else UPD.result('Could not check', 'No connection? Try again online.', 2600);
  }
  repaint();
}

export async function installApp() {
  if (!ST.installEv) return;
  ST.installEv.prompt();
  await ST.installEv.userChoice.catch(() => {});
  ST.installEv = null;
  repaint();
}
