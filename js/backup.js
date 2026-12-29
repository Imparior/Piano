// Backup to the private repository Piano-Data (track S1): the key on this device, when a sync runs, the status mark
// and the Settings block. The sync itself is engine/sync.js; the merge is the app's Restore merge (mergeText).
//
// When it syncs: at start, every 5 minutes while the app is open on a screen where nothing runs, a few seconds after
// a sitting or a run ends (a screen where something runs is left), when the connection comes back, and when the app
// goes to the background. With a song or drill screen open (BUSY) only that last one happens, and it only sends:
// nothing of another device is merged under an open screen. hub.js has by then stopped what ran on a clock.
// Offline or failed: everything stays saved on the device and goes with the next sync.
import * as E from './engine/index.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const EVERY = 5 * 60000, AFTER = 4000, LEAVE_GAP = 5000;
const PHASE = {
  off: ['Saved locally', 'var(--mut)'],
  idle: ['Saved locally', 'var(--mut)'],
  syncing: ['Syncing…', 'var(--warn)'],
  ok: ['Synced', 'var(--pos)'],
  offline: ['Offline · saved locally', 'var(--mut)'],
  fail: ['Sync failed · will retry', 'var(--neg)'],
  auth: ['Backup key not accepted', 'var(--neg)'],
};

// h = { arc(): archive or null, preCopy(): Promise, arcIds: Set, local(), isEmpty(), mergeIn(part), mergeAttempts(list), snapshot(),
//       recordings(dev, sent), recPending(sent): the texts of the sound recordings (app/reclib.js),
//       busy(): bool, dataLog(): [], version, onChange(), toast(text), storage (localStorage), fetch, repo, branch }
export function createBackup(h) {
  const ls = h.storage;
  const load = () => { try { return JSON.parse(ls.getItem(E.SYNC_STATE_KEY)) || {}; } catch (_) { return {}; } };
  const st = load();
  const save = () => { try { ls.setItem(E.SYNC_STATE_KEY, JSON.stringify(st)); } catch (_) { /* full: the sync state is rebuilt from the repository */ } };
  if (!st.dev) {
    const name = E.deviceName(navigator.userAgent, navigator.maxTouchPoints || 0, navigator.platform || '');
    st.dev = { id: E.newDeviceId(name), name };
    save();
  }
  const B = { phase: 'off', token: null, ready: false, busy: false, err: '', last: null, pend: { att: 0, ans: 0, rec: 0 }, sets: null };
  let timer = 0, wasBusy = false, again = false;

  const set = (phase, err = '') => { B.phase = phase; B.err = err; paintMark(); h.onChange && h.onChange(); };
  // the mark: dot (+ text in the sidebar) and the Settings tab's dot, changed in place (no repaint of a running screen)
  function paintMark() {
    const [txt, col] = PHASE[B.phase] || PHASE.off;
    if (typeof document === 'undefined') return;
    document.querySelectorAll('[data-smark]').forEach((el) => { el.style.setProperty('--sm', col); el.title = txt; const t = el.querySelector('.smt'); if (t) t.textContent = txt; });
  }
  async function counts() {
    const arc = h.arc();
    if (!arc) return;
    if (!B.sets) B.sets = { f: new Set((await arc.getKV(E.SYNC_FOREIGN_KV)) || []), p: new Set((await arc.getKV(E.SYNC_PUSHED_KV)) || []), d: new Set((await arc.getKV(E.SYNC_FDRILL_KV)) || []) };
    let att = 0;
    for (const id of h.arcIds) if (!B.sets.f.has(id) && !B.sets.p.has(id)) att++;
    const ans = (h.dataLog() || []).filter((a) => a && a.t > (st.drillT || 0) && !B.sets.d.has(a.t + '|' + a.key)).length;
    B.pend = { att, ans, rec: h.recPending ? h.recPending(st.recs || {}) : 0 };
  }

  async function boot() {
    const arc = h.arc();
    if (!arc) { B.phase = 'off'; B.ready = true; paintMark(); return; }
    try { B.token = await arc.getKV(E.SYNC_TOKEN_KV); } catch (_) { B.token = null; }
    // Chrome on Android hides the model in the user agent ("Android 10; K"); it tells it when asked
    if (st.dev.name === 'Android' && navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) {
      try { const m = (await navigator.userAgentData.getHighEntropyValues(['model'])).model; if (m) { st.dev.name = /^SM-F9/.test(m) ? 'Galaxy Fold' : m; save(); } } catch (_) { /* keeps Android */ }
    }
    B.ready = true;
    B.phase = B.token ? (st.err === 'auth' ? 'auth' : 'idle') : 'off';
    await counts().catch(() => {});
    paintMark(); h.onChange && h.onChange();
    if (B.token) later(1500, 'start');
    setInterval(() => tick('timer'), 30000);
    addEventListener('online', () => later(1000, 'online'));
    addEventListener('offline', () => { if (B.token) set('offline'); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); });
    // the page goes away in the middle of a sync: its lock must not hold up the next start
    addEventListener('pagehide', () => { if (B.busy) { try { ls.removeItem('piano.sync.lock'); } catch (_) { /* */ } } });
  }
  function later(ms, why) { clearTimeout(timer); timer = setTimeout(() => tick(why, 0), ms); }
  // called by the app on every screen change: a sitting or run that just ended syncs a few seconds later
  function screen() {
    const busy = h.busy();
    if (wasBusy && !busy) later(AFTER, 'after');
    wasBusy = busy;
    paintMark();
  }
  // The app goes to the background: send what waits, from any screen. A sync already on its way may have read the
  // files before the last run was saved: one more follows it.
  function leave() {
    if (B.busy) { again = true; return; }
    tick('hidden', LEAVE_GAP, true);
  }
  function tick(why, gap = EVERY, leaving = false) {
    if (!B.token || B.busy || B.phase === 'auth') return;
    const open = h.busy();
    if (open && !leaving) return; // a run, drill or round is going: practice never waits for GitHub
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { if (B.phase !== 'offline') set('offline'); return; }
    if (Date.now() - (st.lastTry || 0) < gap) return;
    run(why, open);
  }
  async function run(why = 'now', pushOnly = false) {
    const arc = h.arc();
    if (!arc || !B.token || B.busy) return null;
    // one window at a time: another window of the app that is syncing right now has the lock for 2 minutes
    const lock = +ls.getItem('piano.sync.lock') || 0;
    if (Date.now() - lock < 120000 && why !== 'now') return null;
    try { ls.setItem('piano.sync.lock', String(Date.now())); } catch (_) { /* full */ }
    B.busy = true; set('syncing');
    st.lastTry = Date.now(); save();
    let res = null;
    try {
      const gh = E.ghRepo({ token: B.token, repo: h.repo || E.SYNC_REPO, branch: h.branch || E.SYNC_BRANCH, fetch: h.fetch });
      res = await E.syncOnce({
        gh, dev: st.dev, app: h.version, now: Date.now(), tzMin: null, state: st, arc, pushOnly, ua: navigator.userAgent.slice(0, 160),
        local: h.local, isEmpty: h.isEmpty, mergeIn: h.mergeIn, mergeAttempts: h.mergeAttempts, snapshot: h.snapshot,
        recordings: h.recordings,
        preCopy: h.preCopy, // the app's automatic copy (0.50.3, last 5 in the archive) before the first pull of a device
      });
      if (res.skipped) { set('idle'); return res; }
      st.lastOk = Date.now(); st.err = ''; st.lastRes = { t: st.lastOk, why, pulled: res.pulled, pushed: { files: res.pushed.files, attempts: res.pushed.attempts, answers: res.pushed.answers, recordings: res.pushed.recordings } };
      if (res.pushed.commit) st.lastPush = st.lastOk;
      save();
      B.sets = null;
      await counts().catch(() => {});
      set('ok');
      if (res.pulled.items || res.pulled.runs || res.pulled.attempts) h.pulled && h.pulled(res.pulled);
    } catch (e) {
      const kind = e && e.kind;
      st.err = kind || 'bad'; st.errMsg = String((e && e.message) || e).slice(0, 200); save();
      set(kind === 'offline' ? 'offline' : kind === 'auth' || kind === 'access' ? 'auth' : 'fail', st.errMsg);
      if (kind !== 'auth' && kind !== 'access') later(kind === 'offline' ? 60000 : 120000, 'retry');
    } finally {
      B.busy = false;
      try { ls.removeItem('piano.sync.lock'); } catch (_) { /* */ }
      if (again) { again = false; if (typeof document !== 'undefined' && document.hidden) setTimeout(() => tick('hidden', 0, true), 0); }
    }
    return res;
  }
  // The key typed in Settings: tried on the repository first, kept only when GitHub takes it.
  async function connect(token) {
    token = String(token || '').trim();
    const arc = h.arc();
    if (!arc) { h.toast('This browser keeps no IndexedDB: the backup cannot keep its key here'); return false; }
    if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(token)) { h.toast('That does not look like a GitHub key (github_pat_…)'); return false; }
    set('syncing');
    try { await E.ghRepo({ token, repo: h.repo || E.SYNC_REPO, branch: h.branch || E.SYNC_BRANCH, fetch: h.fetch }).head(); } catch (e) {
      set(B.token ? B.phase : 'off');
      h.toast(e && e.kind === 'offline' ? 'No connection: try again when online' : e && (e.kind === 'auth' || e.kind === 'access') ? 'GitHub did not let this key into Piano-Data. Check: Only select repositories › Piano-Data, Contents: Read and write' : 'GitHub: ' + ((e && e.message) || e));
      return false;
    }
    await arc.setKV(E.SYNC_TOKEN_KV, token);
    B.token = token; st.err = ''; save();
    await run('now');
    return true;
  }
  // Takes the key off this device. The repository and everything on the device stay as they are.
  async function disconnect() {
    const arc = h.arc();
    if (arc) await arc.setKV(E.SYNC_TOKEN_KV, null);
    B.token = null; st.err = ''; save();
    set('off');
  }
  // Full copies in the repository, newest first: [{ path, day, dev, name, sha }]
  async function snapshots() {
    const gh = E.ghRepo({ token: B.token, repo: h.repo || E.SYNC_REPO, branch: h.branch || E.SYNC_BRANCH, fetch: h.fetch });
    const head = await gh.head(), tree = await gh.tree(head.tree);
    const names = { ...(st.devices || {}), [st.dev.id]: st.dev };
    const out = [];
    for (const [p, sha] of tree.files) {
      const k = E.parsePath(p);
      if (k && k.kind === 'snapshot') out.push({ path: p, day: k.day, dev: k.dev, sha });
    }
    return { list: out.sort((a, b) => (a.day < b.day ? 1 : -1)).map((x) => ({ ...x, name: (names[x.dev] && names[x.dev].name) || x.dev })), gh };
  }
  async function snapshotText(sha) {
    const gh = E.ghRepo({ token: B.token, repo: h.repo || E.SYNC_REPO, branch: h.branch || E.SYNC_BRANCH, fetch: h.fetch });
    return gh.blob(sha);
  }
  return { B, st, boot, screen, run, connect, disconnect, snapshots, snapshotText, counts, paintMark, phase: () => B.phase };
}

/* ---------- views ---------- */
const when = (t) => {
  if (!t) return 'never';
  const d = new Date(t), now = new Date(), day = 86400000;
  const hm = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return 'Today ' + hm;
  if (new Date(now - day).toDateString() === d.toDateString()) return 'Yesterday ' + hm;
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' ' + hm;
};
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
// The mark at the top of every screen with the sidebar (wide), and on the Settings tab of the bottom bar.
export function markHtml(bk, wide = true) {
  const [txt, col] = PHASE[bk ? bk.phase() : 'off'] || PHASE.off;
  return wide ? `<span class="smark" data-smark style="--sm:${col}" title="${txt}"><i></i><span class="smt">${txt}</span></span>` : `<i class="smdot" data-smark style="--sm:${col}" title="${txt}"></i>`;
}
// Settings › Backup
export function blockHtml(bk, S) {
  if (!bk) return '';
  const B = bk.B, st = bk.st;
  const cap = '<p class="cap" style="padding-top:10px">Backup · private repository Piano-Data</p>';
  if (!B.ready) return `<div class="blk flush">${cap}<div class="row"><div class="g"><div class="meta">Opening…</div></div></div></div>`;
  if (!B.token) {
    return `<div class="blk flush" id="bkBlock">${cap}
      <div class="row"><div class="g"><div class="t">Saved on this device only</div><div class="meta">Type the GitHub key for Piano-Data once on this device. It stays on this device only: never in the app, a backup or an export.</div></div><i class="dot" style="background:var(--mut)"></i></div>
      <div class="row" style="display:block"><input class="inp" id="bkToken" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="github_pat_…" aria-label="GitHub key for Piano-Data">
      <div class="btns eq" style="margin-top:8px"><a class="btn ghost" href="${E.TOKEN_URL}" target="_blank" rel="noopener">Make a key on GitHub</a><button class="btn pri" data-act="bk-connect">Connect</button></div>
      <p class="meta" style="margin:8px 0 2px">On GitHub: Repository access › Only select repositories › Piano-Data; Permissions › Contents › Read and write; Generate, copy, paste here. A new browser with an empty app takes everything back from the backup.</p></div></div>`;
  }
  const [txt, col] = PHASE[B.phase] || PHASE.off;
  const pend = B.pend.att + B.pend.ans + B.pend.rec ? [B.pend.att ? plural(B.pend.att, 'song try', 'song tries') : '', B.pend.ans ? plural(B.pend.ans, 'answer', 'answers') : '', B.pend.rec ? plural(B.pend.rec, 'recording text', 'recording texts') : ''].filter(Boolean).join(', ') : 'None';
  const lr = st.lastRes;
  const got = lr && lr.pulled && (lr.pulled.items || lr.pulled.runs || lr.pulled.attempts) ? ' · took in ' + [lr.pulled.items ? plural(lr.pulled.items, 'item', 'items') : '', lr.pulled.runs ? plural(lr.pulled.runs, 'song try', 'song tries') : '', lr.pulled.attempts ? plural(lr.pulled.attempts, 'try', 'tries') : ''].filter(Boolean).join(', ') : '';
  const others = Object.values(st.devices || {}).sort((a, b) => b.last - a.last);
  const snaps = S.bkSnaps;
  return `<div class="blk flush" id="bkBlock">${cap}
    <div class="row"><div class="g"><div class="t">${txt}</div><div class="meta">${B.phase === 'auth' ? 'GitHub refused the key (expired or revoked?). Make a new one and connect again.' : B.phase === 'fail' || B.phase === 'offline' ? esc(B.err || 'Everything stays on this device and goes with the next sync.') : 'The small mark on the menu shows the same'}</div></div><i class="dot" style="background:${col}"></i></div>
    <div class="row"><div class="g"><div class="t">Last successful backup</div><div class="meta">${when(st.lastOk)}${got}</div></div></div>
    <div class="row"><div class="g"><div class="t">Pending changes</div><div class="meta">${pend}</div></div><button class="btn" data-act="bk-sync" ${B.busy ? 'disabled' : ''}>${B.busy ? 'Syncing…' : 'Sync now'}</button></div>
    <div class="row"><div class="g"><div class="t">This device</div><div class="meta">${esc(st.dev.name)} · ${esc(st.dev.id)} · key for Piano-Data only, kept on this device</div></div><button class="btn ghost" data-act="bk-off">Disconnect</button></div>
    ${others.length ? `<div class="row"><div class="g"><div class="t">Other devices</div><div class="meta">${others.map((d) => esc(d.name) + ' · last ' + when(d.last).replace(/^T/, 't').replace(/^Y/, 'y')).join('<br>')}</div></div></div>` : ''}
    <div class="row" style="display:block"><div class="t" style="margin-bottom:4px">Backup history</div>${snaps === 'loading' ? '<div class="meta">Reading…</div>' : Array.isArray(snaps) ? (snaps.length ? snaps.slice(0, 8).map((x) => `<div class="row" style="padding-left:0;padding-right:0"><div class="g"><div class="t">Full copy · ${esc(x.day)}</div><div class="meta">${esc(x.name)}</div></div><button class="btn" data-act="bk-restore" data-v="${esc(x.sha)}">Restore</button></div>`).join('') : '<div class="meta">No full copy yet: the first one is made at the first sync, then weekly.</div>') : '<button class="btn ghost" data-act="bk-snaps">Show full copies</button>'}
    <p class="meta" style="margin:8px 0 2px">Restore adds what is missing here. It never removes newer tries, and Undo takes it back.</p></div></div>`;
}
