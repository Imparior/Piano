// Offline cache. VERSION below must equal /VERSION and APP_VERSION in js/views.js (test/pwa.test.js checks it).
// A new version installs in the background and waits; the app shows "New version" and sends SKIP_WAITING on tap.
const VERSION = '0.60.0';
const CACHE = 'piano-' + VERSION;
const FILES = [
  'css/style.css',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'js/app.js',
  'js/engine/adaptive.js',
  'js/engine/index.js',
  'js/engine/matcher.js',
  'js/engine/midifile.js',
  'js/engine/rhythm.js',
  'js/engine/timing.js',
  'js/engine/perform.js',
  'js/engine/session.js',
  'js/engine/plan.js',
  'js/engine/read.js',
  'js/engine/feel.js',
  'js/engine/shifts.js',
  'js/engine/moves.js',
  'js/engine/chfeel.js',
  'js/engine/patterns.js',
  'js/engine/roland.js',
  'js/engine/lessons.js',
  'js/engine/song.js',
  'js/engine/fingering.js',
  'js/engine/fingers.js',
  'js/engine/songprogress.js',
  'js/engine/stats.js',
  'js/engine/store.js',
  'js/engine/tasks.js',
  'js/engine/theory.js',
  'js/engine/generator.js',
  'js/engine/harmony.js',
  'js/engine/piece.js',
  'js/engine/ladder.js',
  'js/engine/settled.js',
  'js/engine/transitions.js',
  'js/engine/skills.js',
  'js/engine/songmodes.js',
  'js/engine/today.js',
  'js/engine/accomp.js',
  'js/engine/wrongkeys.js',
  'js/engine/keycourse.js',
  'js/engine/rcourse.js',
  'js/engine/sread.js',
  'js/engine/attempts.js',
  'js/engine/mastery.js',
  'js/engine/archive.js',
  'js/engine/eyelog.js',
  'js/engine/joinhands.js',
  'js/engine/explain.js',
  'js/explainview.js',
  'js/engine/lhmap.js',
  'js/engine/memmodes.js',
  'js/engine/guidemap.js',
  'js/engine/history.js',
  'js/engine/drill.js',
  'js/engine/sync.js',
  'js/engine/seams.js',
  'js/engine/facets.js',
  'js/engine/needs.js',
  'js/engine/guide.js',
  'js/engine/breakwatch.js',
  'js/engine/guiderun.js',
  'js/keyboard.js',
  'js/lion.js',
  'js/lionstage.js',
  'js/midi.js',
  'js/pianometro.js',
  'js/songs/shchedryk.js',
  'js/songs/nuvole.js',
  'js/songs/lessonsongs.js',
  'js/songview.js',
  'js/guideview.js',
  'js/lpview.js',
  'js/staffview.js',
  'js/keysview.js',
  'js/glyphs.js',
  'js/sreadview.js',
  'js/harmonyview.js',
  'js/updatescreen.js',
  'js/backup.js',
  'js/views.js',
  'js/drillviews.js',
  'js/lhview.js',
  'js/rcview.js',
  'index.html',
  'manifest.webmanifest',
  './',
];
const url = (p) => new URL(p, self.registration.scope).href;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(FILES.map((f) => fetch(url(f), { cache: 'reload' }).then((r) => { if (!r.ok) throw new Error(f); return c.put(url(f), r); })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('piano-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin === location.origin) {
    if (u.pathname.endsWith('/VERSION')) return; // always from network, used for the update check
    e.respondWith(caches.open(CACHE).then((c) => c.match(r, { ignoreSearch: true }).then((hit) => hit || (r.mode === 'navigate' ? c.match(url('index.html')) : null) || fetch(r))));
  } else if (u.hostname.endsWith('googleapis.com') || u.hostname.endsWith('gstatic.com')) {
    e.respondWith(caches.open('piano-fonts').then((c) => c.match(r).then((hit) => hit || fetch(r).then((n) => { c.put(r, n.clone()); return n; }))));
  }
});
