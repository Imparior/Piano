// Offline cache. VERSION below must equal /VERSION and APP_VERSION in js/views.js (test/pwa.test.js checks it).
// A new version installs in the background and waits; the app shows "New version" and sends SKIP_WAITING on tap.
const VERSION = '0.93.0';
const CACHE = 'piano-' + VERSION;
const FILES = [
  'css/style.css',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'js/app.js',
  'js/app/accomp.js',
  'js/app/byfeel.js',
  'js/app/chfeel.js',
  'js/app/datafile.js',
  'js/app/drills.js',
  'js/app/events.js',
  'js/app/explain.js',
  'js/app/eye.js',
  'js/app/guided.js',
  'js/app/harmony.js',
  'js/app/hub.js',
  'js/app/joinhands.js',
  'js/app/keycourse.js',
  'js/app/ladder.js',
  'js/app/lhmemory.js',
  'js/app/listen.js',
  'js/app/transport.js',
  'js/app/rtrainer.js',
  'js/app/metrosheet.js',
  'js/app/minutecheck.js',
  'js/app/moves.js',
  'js/app/readnotes.js',
  'js/app/readpiano.js',
  'js/app/rhythmcourse.js',
  'js/app/rhythmmode.js',
  'js/app/diary.js',
  'js/app/rawrun.js',
  'js/app/screens.js',
  'js/app/shifts.js',
  'js/app/songact.js',
  'js/app/songcore.js',
  'js/app/songpaint.js',
  'js/app/songrun.js',
  'js/app/staffcourse.js',
  'js/app/state.js',
  'js/app/store.js',
  'js/app/today.js',
  'js/app/trainer.js',
  'js/app/update.js',
  'js/app/wire.js',
  'js/app/wrongkey.js',
  'js/app/flowguide.js',
  'js/app/flowhist.js',
  'js/app/flowmode.js',
  'js/app/recording.js',
  'js/app/replay.js',
  'js/app/takes.js',
  'js/app/flowworker.js',
  'js/engine/adaptive.js',
  'js/engine/index.js',
  'js/engine/align.js',
  'js/engine/flow.js',
  'js/engine/flowguide.js', 'js/engine/flowtempo.js', 'js/engine/flowtrans.js',
  'js/engine/flowsit.js', 'js/app/flowtrain.js', 'js/app/flowprog.js', 'js/flowprogview.js', 'js/flowtrainview.js',
  'js/engine/flowrun.js',
  'js/engine/flowstats.js',
  'js/engine/replay.js',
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
  'js/engine/clock.js',
  'js/engine/patterns.js',
  'js/engine/roland.js',
  'js/engine/lessons.js',
  'js/engine/song.js',
  'js/engine/fingering.js',
  'js/engine/fingers.js',
  'js/engine/pedal.js',
  'js/pedalview.js',
  'js/app/pedalui.js',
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
  'js/engine/errlog.js',
  'js/engine/joinhands.js',
  'js/engine/explain.js',
  'js/explainview.js',
  'js/engine/lhmap.js',
  'js/engine/memmodes.js',
  'js/engine/tempo.js',
  'js/engine/tap.js',
  'js/engine/rjudge.js',
  'js/engine/ownpace.js',
  'js/engine/rtstage.js',
  'js/engine/rtplan.js',
  'js/rtresult.js',
  'js/app/rtstage.js',
  'js/engine/guidemap.js',
  'js/engine/history.js',
  'js/engine/drill.js',
  'js/engine/sync.js',
  'js/engine/seams.js',
  'js/engine/facets.js',
  'js/engine/barword.js',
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
  'js/rtview.js',
  'js/metroview.js',
  'js/guideview.js',
  'js/flowview.js',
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
  'mic.html',
  'js/mic/analyze.js',
  'js/mic/meter.js',
  'js/mic/probe.js',
  'js/rec/audiostore.js',
  'js/rec/recorder.js',
  'js/recview.js',
  'sounds/c-a.wav',
  'sounds/c-and.wav',
  'sounds/c-e.wav',
  'sounds/c-five.wav',
  'sounds/c-four.wav',
  'sounds/c-let.wav',
  'sounds/c-one.wav',
  'sounds/c-seven.wav',
  'sounds/c-six.wav',
  'sounds/c-three.wav',
  'sounds/c-trip.wav',
  'sounds/c-two.wav',
  'manifest.webmanifest',
  './',
];
const url = (p) => new URL(p, self.registration.scope).href;

// Install must not fail on one slow or lost file (150 files on a phone connection): a failed install never reaches
// "waiting", and the app then looks stuck on the old version forever. Few at a time, each with a timeout and one retry;
// only the core files must arrive. Any other file that is missing is simply fetched from the network when needed.
const CORE = ['./', 'index.html', 'js/app.js', 'css/style.css'];
const grab = async (c, f) => {
  for (let i = 0; i < 2; i++) {
    try {
      const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 20000);
      const r = await fetch(url(f), { cache: 'reload', signal: ac.signal });
      clearTimeout(tm);
      if (!r.ok) throw new Error(f);
      return await c.put(url(f), r);
    } catch (e) { if (i) { if (CORE.includes(f)) throw e; } }
  }
};
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(async (c) => {
    const q = FILES.slice();
    await Promise.all(Array.from({ length: 6 }, async () => { for (let f; (f = q.shift());) await grab(c, f); }));
  }));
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
    e.respondWith(caches.open(CACHE).then((c) => c.match(r, { ignoreSearch: true }).then((hit) => hit || (r.mode === 'navigate' && !new URL(r.url).pathname.endsWith('/mic.html') ? c.match(url('index.html')) : null) || fetch(r))));
  } else if (u.hostname.endsWith('googleapis.com') || u.hostname.endsWith('gstatic.com')) {
    e.respondWith(caches.open('piano-fonts').then((c) => c.match(r).then((hit) => hit || fetch(r).then((n) => { c.put(r, n.clone()); return n; }))));
  }
});
