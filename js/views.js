// HTML for every screen. Pure string builders: take state in, return markup. No DOM access, no side effects.
import * as E from './engine/index.js';

export const APP_VERSION = '0.4.1';
export const KIND_LABEL = { note: 'Notes', interval: 'Intervals', chord: 'Chords', weak: 'Weak points' };
const I = {
  home: '<path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
  practice: '<path d="M5 6h14M5 12h14M5 18h9"/>',
  play: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M8 5.5v7M12 5.5v13M16 5.5v7"/>',
  chart: '<path d="M5 20V10M12 20V4M19 20v-7"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  gear: '<circle cx="12" cy="12" r="3.3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>',
};
const ic = (n) => `<svg viewBox="0 0 24 24">${I[n]}</svg>`;
export const NAV = [['home', 'Home', 'home'], ['practice', 'Practice', 'practice'], ['songs', 'Songs', 'music'], ['play', 'Free play', 'play'], ['progress', 'Progress', 'chart'], ['settings', 'Settings', 'gear']];
export const NAV_OF = { home: 'home', connect: 'home', train: 'home', summary: 'home', practice: 'practice', play: 'play', progress: 'progress', settings: 'settings', songs: 'songs', song: 'songs' };

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const fmt = (ms) => (ms / 1000).toFixed(1).replace('.', ',') + ' s';
const pct = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '—');
const when = (t) => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// Controls
export const seg = (path, opts, cur) =>
  `<div class="seg">${opts.map(([v, l]) => `<button aria-pressed="${String(v) === String(cur)}" data-act="cfg" data-p="${path}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div>`;
export const sw = (path, on) => `<button class="sw" role="switch" aria-checked="${!!on}" data-act="tog" data-p="${path}"></button>`;
const row = (t, m, right) => `<div class="row"><div class="g"><div class="t">${t}</div>${m ? `<div class="meta">${m}</div>` : ''}</div>${right || ''}</div>`;
const tapRow = (act, t, m, right) => `<button class="row" ${act}><div class="g"><div class="t">${t}</div>${m ? `<div class="meta">${m}</div>` : ''}</div>${right || ''}</button>`;

export const midiOk = (m) => !!(m.inputId && m.inputs.find((i) => i.id === m.inputId && i.connected));
export const midiName = (m) => { const i = m.inputs.find((x) => x.id === m.inputId); return i ? i.name : ''; };
export const chip = (m) => `<button class="chip" data-go="connect" data-chip><span class="dot ${midiOk(m) ? '' : 'off'}"></span><span>${esc(midiOk(m) ? midiName(m) : 'No piano')}</span></button>`;
const top = (t, left, right) => `<div class="top">${left || ''}<h1>${t}</h1>${right === undefined ? '' : right}</div>`;
const topChip = (t, m, left) => top(t, left, chip(m));
const back = (to = 'home') => `<button class="btn sq" data-go="${to}" aria-label="Back">‹</button>`;

export function shell(screen, body, banner) {
  const cur = NAV_OF[screen];
  const items = NAV.map((n) => `<button class="nav" data-go="${n[0]}" ${cur === n[0] ? 'aria-current="page"' : ''}>${ic(n[2])}<span>${n[1]}</span></button>`).join('');
  const full = screen === 'train' || screen === 'song';
  return `<aside class="side"><div class="brand">Piano</div>${items}</aside><div class="main">${banner || ''}${body}${full ? '' : `<nav class="bbar">${items}</nav>`}</div>`;
}

export function vHome(S, d, cfg) {
  const m = S.midi;
  const weak = E.weakest(d.items, 10);
  const last = cfg.lastKind;
  const desc = { note: 'Notes · ' + cfg.notes.keys.toLowerCase() + ' keys' + (cfg.notes.octave === 'Exact' ? ' · exact octave' : ''), interval: 'Intervals · up to ' + cfg.intervals.max + ' semitones', chord: 'Chords · ' + ['major', 'minor'].filter((t) => cfg.chords[t]).join(' and '), weak: 'Weak points' }[last] || 'Notes';
  const recent = d.rounds.slice(-3).reverse();
  return topChip('Piano', m) + (midiOk(m) ? '' : `<div class="banner neg"><div class="g"><b>Piano not connected.</b> Connect it, or play on the on-screen keys.</div><button class="btn" data-go="connect">Connect</button></div>`) + `
  <div class="scroll"><div class="grid g21"><div class="grid">
    <div class="blk"><p class="cap">Quick start</p><div class="h2" style="margin-bottom:4px">${esc(desc)}</div><div class="meta" style="margin-bottom:12px">${cfg.round} tasks. Weaker items come up more often.</div><button class="btn pri lg" data-act="start" data-kind="${last}">Play</button></div>
    <div class="tiles"><button class="tile" data-go="practice"><b>Practice</b><span class="meta">Pick a topic</span></button><button class="tile" data-act="start" data-kind="weak" ${weak.length ? '' : 'disabled'}><b>Weak points</b><span class="meta">${weak.length ? weak.length + ' items' : 'None yet'}</span></button><button class="tile" data-go="play"><b>Free play</b><span class="meta">Chord names</span></button></div>
  </div><div class="grid">
    <div class="blk"><p class="cap">Weak points</p>${weak.length ? `<div class="chips">${weak.slice(0, 6).map((k) => `<span class="chip">${esc(E.itemLabel(k, cfg.blackNames))}</span>`).join('')}</div>` : '<div class="empty">Notes and chords you miss will appear here after your first round.</div>'}</div>
    <div class="blk flush"><p class="cap" style="padding-top:10px">Recent rounds</p>${recent.length ? recent.map(roundRow).join('') : '<div class="empty">No rounds yet.</div>'}</div>
  </div></div></div>`;
}

const roundRow = (r) => row(KIND_LABEL[r.kind] || r.kind, when(r.t), `<div class="num">${pct(r.ok, r.n)}</div><div class="meta num" style="width:48px;text-align:right">${r.med ? fmt(r.med) : '—'}</div>`);

export function vConnect(S) {
  const m = S.midi;
  let body;
  if (!m.supported) {
    body = `<div class="blk"><div class="h2">This browser cannot talk to a piano</div><p class="meta" style="margin:6px 0 12px">Web MIDI is missing in Safari and Chrome on iPad and iPhone. Open this page in a MIDI browser, or use Chrome on Android or Windows.</p><div class="chips"><span class="chip acc">iPad: MIDIWeb Browser</span><span class="chip">Android, Windows: Chrome</span></div><div class="btns" style="margin-top:14px"><button class="btn pri" data-go="play">Play on screen</button></div></div>`;
  } else if (!m.access) {
    body = `<div class="blk"><div class="h2">Allow MIDI access</div><p class="meta" style="margin:6px 0 12px">${m.error ? midiErr(m.error) : 'The browser will ask for permission to use MIDI devices. Tap Allow, then pick your piano.'}</p><div class="btns"><button class="btn pri" data-act="midi-connect">Allow MIDI</button></div></div>`;
  } else if (!m.inputs.length) {
    const steps = [['Piano is on, Bluetooth is on', 'FP-10: hold the Bluetooth button until the light blinks.'], ['iPad', 'Pair inside the MIDI browser (Bluetooth MIDI dialog), then reload.'], ['Android', 'Connect in the Roland app or use a USB cable, then reload.'], ['Windows', 'Use a USB cable; Bluetooth MIDI is unreliable here.']];
    body = `<div class="blk"><div class="h2">No piano found</div><p class="meta" style="margin:6px 0 0">Check these in order:</p></div><div class="blk flush">${steps.map((s) => row(s[0], s[1])).join('')}</div><div class="btns"><button class="btn pri" data-act="midi-scan">Scan again</button><button class="btn ghost" data-go="play">Play on screen</button></div>`;
  } else {
    const opt = (list, cur) => list.map((p) => `<option value="${esc(p.id)}" ${p.id === cur ? 'selected' : ''} ${p.connected ? '' : 'disabled'}>${esc(p.name)}${p.connected ? '' : ' (offline)'}</option>`).join('');
    body = `<div class="blk"><div style="display:flex;align-items:center;gap:10px"><span class="dot ${midiOk(m) ? '' : 'off'}"></span><div class="h2">${esc(midiName(m) || 'No input selected')}</div></div><div class="meta" style="margin:4px 0 12px">${midiOk(m) ? 'Input ready' + (m.outputId ? ', output ready' : ', no output') : 'Choose an input below.'}</div><div class="btns"><button class="btn" data-act="midi-test" ${m.outputId ? '' : 'disabled'}>Test sound</button><button class="btn" data-go="play">Open diagnostics</button></div></div>
    <div class="blk flush">${row('Input', '', `<select data-act="midi-in" aria-label="MIDI input">${opt(m.inputs, m.inputId)}</select>`)}${row('Output', 'Used by Test sound', `<select data-act="midi-out" aria-label="MIDI output"><option value="">None</option>${opt(m.outputs, m.outputId)}</select>`)}</div>`;
  }
  return top('Connect piano', back(), '') + `<div class="scroll"><div class="grid g2"><div class="grid">${body}<div class="blk"><p class="cap">No piano</p><div class="meta">Tap the on-screen keys, or press A S D F G H J (C4 to B4) and W E T Y U (black keys) on a keyboard.</div></div></div></div></div>`;
}

export function vTrain(S, cfg) {
  const R = S.round;
  return `<div class="top"><button class="btn sq" data-go="home" aria-label="Close">×</button><div class="bar"><i id="pbar" style="width:0%"></i></div><span class="meta num" id="pcount"></span>${chip(S.midi)}</div>
  <div class="scroll"><div class="train"><div class="grid">
   <div class="blk"><div class="prompt"><div class="k" id="tk"></div><div class="big" id="tt"></div><div class="s" id="ts"></div><div class="fb" id="tf">&nbsp;</div></div></div>
   <div class="blk" style="padding:12px"><div class="kb" id="kbw"></div></div>
   <div class="btns eq"><button class="btn" data-act="hint" id="hintBtn">Hint</button><button class="btn" data-act="listen">Listen</button><button class="btn" data-act="skip">Skip</button><button class="btn pri" data-act="next" id="nextBtn" hidden>Next</button></div>
   <div class="stats"><span id="sAcc"></span><span id="sMed"></span><span style="display:flex;align-items:center;gap:8px">Auto-next ${sw('autoNext', cfg.autoNext)}</span></div>
  </div><div class="side2"><div class="blk"><p class="cap">This round</p><div class="kpi num" id="sAcc2">—</div><div class="meta">first-try accuracy</div></div><div class="blk flush"><p class="cap" style="padding-top:10px">Answers</p><div id="alog"></div></div></div></div></div>`;
}

export function answersLog(results) {
  return results.slice(-8).reverse().map((r) => `<div class="row" style="min-height:40px"><div class="g">${esc(r.title)}</div><span class="meta num">${r.skipped ? 'skipped' : fmt(r.ms)}</span><span style="color:var(--${r.first ? 'pos' : 'neg'});width:14px;text-align:right">${r.first ? '✓' : '×'}</span></div>`).join('');
}

export function vSummary(S, cfg) {
  const R = S.round;
  const firsts = R.results.filter((r) => r.first).length;
  const med = E.median(R.results.filter((r) => !r.skipped).map((r) => r.ms));
  const slow = R.results.filter((r) => !r.first || r.ms > 2500).sort((a, b) => b.errs - a.errs || b.ms - a.ms).slice(0, 6);
  return top('Round done', back(), '') + `<div class="scroll"><div class="grid g2"><div class="grid">
   <div class="blk"><p class="cap">${KIND_LABEL[R.kind]}</p><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px"><div><div class="kpi num">${pct(firsts, R.results.length)}</div><div class="meta">first try</div></div><div><div class="kpi num">${med ? fmt(med) : '—'}</div><div class="meta">median</div></div><div><div class="kpi num">${firsts}/${R.results.length}</div><div class="meta">clean</div></div></div></div>
   <div class="blk"><p class="cap">Missed or slow</p>${slow.length ? `<div class="chips">${slow.map((r) => `<span class="chip acc">${esc(r.title)} · ${r.skipped ? 'skipped' : fmt(r.ms)}</span>`).join('')}</div>` : '<div class="empty">Everything was quick and clean.</div>'}</div>
   <div class="btns eq"><button class="btn" data-go="home">Home</button><button class="btn pri" data-act="start" data-kind="${R.kind}">Another round</button></div>
  </div></div></div>`;
}

export function vPractice(S, cfg) {
  const t = S.ptab;
  const tabs = [['notes', 'Notes'], ['intervals', 'Intervals'], ['chords', 'Chords']];
  const body = {
    notes: row('Keys', '', seg('notes.keys', [['White', 'White'], ['Black', 'Black'], ['All', 'All']], cfg.notes.keys)) + row('Octave', cfg.notes.octave === 'Exact' ? 'Find the key in the right octave, e.g. C4 or B6' : 'Any octave counts', seg('notes.octave', [['Any', 'Any'], ['Exact', 'Exact']], cfg.notes.octave)) + (cfg.notes.octave === 'Exact' ? row('Range', 'Middle C is C4', seg('notes.span', [['near', 'C3–B5'], ['wide', 'C2–B6'], ['full', 'All 88']], cfg.notes.span)) : '') + row('Black key names', '', seg('blackNames', [['sharp', '♯'], ['flat', '♭'], ['both', 'Both']], cfg.blackNames)),
    intervals: row('Up to', 'Semitones', seg('intervals.max', [[3, '3'], [5, '5'], [7, '7'], [12, '12']], cfg.intervals.max)) + row('Direction', '', seg('intervals.dir', [['Up', 'Up'], ['Down', 'Down'], ['Both', 'Both']], cfg.intervals.dir)),
    chords: row('Major', '0 4 7', sw('chords.major', cfg.chords.major)) + row('Minor', '0 3 7', sw('chords.minor', cfg.chords.minor)) + row('Roots', 'C F G D A E♭ B♭ E', '<span class="chip acc">8 roots</span>'),
  }[t];
  const kind = { notes: 'note', intervals: 'interval', chords: 'chord' }[t];
  return topChip('Practice', S.midi) + `<div class="scroll"><div class="grid g21"><div class="grid"><div class="seg">${tabs.map(([v, l]) => `<button aria-pressed="${v === t}" data-act="ptab" data-v="${v}">${l}</button>`).join('')}</div><div class="blk flush">${body}</div></div>
  <div class="blk" style="align-self:start"><p class="cap">Round</p><div class="h2" style="margin-bottom:4px">${cfg.round} tasks</div><p class="meta" style="margin:0 0 14px">Weaker items come up more often. Mastered ones return now and then.</p><button class="btn pri lg" data-act="start" data-kind="${kind}" style="width:100%">Start</button></div></div></div>`;
}

export function vPlay(S) {
  const m = S.midi;
  return topChip('Free play', m) + `<div class="scroll"><div class="blk" style="padding:12px"><div class="kb" id="kbw"></div></div>
   <div class="grid g2"><div class="blk"><p class="cap">Chord</p><div class="kpi" id="pc">—</div><div class="chips" id="ph" style="margin-top:10px;min-height:28px"></div></div>
   <div class="blk"><p class="cap">Diagnostics</p><div class="meta" id="pstat" style="margin-bottom:8px"></div><div class="code" id="pl" style="max-height:170px"></div><div class="btns" style="margin-top:10px"><button class="btn" data-act="midi-test">Test output</button><button class="btn" data-act="clear">Clear stuck notes</button><button class="btn" data-act="copylog">Copy log</button></div></div></div></div>`;
}

export function playStatus(m) {
  if (!m.supported) return 'Web MIDI is not available in this browser. On-screen keys and QWERTY still work.';
  if (!m.access) return 'MIDI access not granted yet. Open Connect to allow it.';
  return midiOk(m) ? 'Input: ' + midiName(m) + ' · output: ' + ((m.outputs.find((o) => o.id === m.outputId) || {}).name || 'none') : 'No piano found. Open Connect.';
}

export function vProgress(S, d, cfg) {
  const now = Date.now();
  const wk = d.rounds.filter((r) => now - r.t < 7 * 86400000);
  const acc = wk.reduce((a, r) => a + r.ok, 0), tot = wk.reduce((a, r) => a + r.n, 0);
  const med = E.median(wk.filter((r) => r.med).map((r) => r.med));
  const empty = !d.rounds.length;
  const last = d.rounds.slice(-8);
  const pts = last.map((r, i) => `${last.length < 2 ? 150 : 4 + (i * 288) / (last.length - 1)},${52 - (r.ok / r.n) * 46}`);
  const colr = ['var(--dim)', 'var(--neg)', 'var(--acc)', 'var(--pos)'];
  const heat = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((pc) => `<div style="background:${colr[E.mastery(d.items['note:' + pc])]}">${E.SHARP[pc]}</div>`).join('');
  const kinds = [['note', 'Notes'], ['interval', 'Intervals'], ['chord', 'Chords']].map(([k, l]) => {
    const all = E.poolFor(k, { ...cfg, notes: { keys: 'All' }, intervals: { max: 12, dir: 'Both' }, chords: { major: true, minor: true } });
    return row(l, '', `<span class="meta num">${all.filter((x) => E.mastery(d.items[x]) === 3).length} of ${all.length} solid</span>`);
  }).join('');
  const weak = E.weakest(d.items, 6);
  return topChip('Progress', S.midi) + `<div class="scroll"><div class="grid g3">
   <div class="blk"><p class="cap">Accuracy · 7 days</p><div class="kpi num">${pct(acc, tot)}</div><svg class="spark" viewBox="0 0 300 56">${last.length ? `<polyline points="${pts.join(' ')}" fill="none" stroke="var(--acc)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>` : ''}</svg></div>
   <div class="blk"><p class="cap">Median time · 7 days</p><div class="kpi num">${med ? fmt(med) : '—'}</div><div class="meta">${empty ? 'Play a round to see it.' : 'per answer'}</div></div>
   <div class="blk"><p class="cap">Rounds</p><div class="kpi num">${d.rounds.length}</div><div class="meta">${wk.length} this week</div></div></div>
   <div class="grid g2"><div class="blk"><p class="cap">Notes · mastery</p>${empty && !Object.keys(d.items).length ? '<div class="empty">Notes appear here after your first round.</div>' : `<div class="heat">${heat}</div><div class="meta" style="margin-top:10px;display:flex;gap:12px;flex-wrap:wrap"><span>Grey new</span><span style="color:var(--neg)">Red weak</span><span style="color:var(--acc)">Amber learning</span><span style="color:var(--pos)">Green solid</span></div>`}</div>
   <div class="blk flush"><p class="cap" style="padding-top:10px">Coverage</p>${kinds}</div></div>
   <div class="grid g2"><div class="blk flush"><p class="cap" style="padding-top:10px">Weak points</p>${weak.length ? weak.map((k) => row(esc(E.itemLabel(k, cfg.blackNames)), '', `<span class="meta num">${pct(d.items[k].first, d.items[k].n)} · ${d.items[k].avg ? fmt(d.items[k].avg) : '—'}</span>`)).join('') : '<div class="empty">Nothing weak yet.</div>'}</div>
   <div class="blk flush"><p class="cap" style="padding-top:10px">History</p>${empty ? '<div class="empty">No rounds yet.</div>' : d.rounds.slice(-10).reverse().map(roundRow).join('')}</div></div>
   <div class="btns"><button class="btn" data-act="sheet" data-v="export">Back up progress</button><button class="btn" data-act="sheet" data-v="import">Restore</button><button class="btn" data-act="export-stats">Export full stats</button></div></div>`;
}

function installRow(S) {
  const i = S.install ? S.install() : {};
  if (i.standalone) return row('Install app', 'Running as an installed app', '<span class="meta">Installed</span>');
  if (i.canInstall) return tapRow('data-act="install"', 'Install app', 'Add Piano to the home screen, works offline', '<span class="meta">›</span>');
  if (i.ios) return row('Install app', 'Share › Add to Home Screen. Web MIDI does not work in iOS Safari or its installed app; use a MIDI browser for the piano.', '');
  return row('Install app', 'Use the browser menu › Install app or Add to Home screen', '');
}

const midiErr = (e) => e === 'InvalidStateError'
  ? 'Chrome could not start MIDI (InvalidStateError). The Android MIDI service is stuck. In MIDI BLE Connect tap the red cross next to the piano and connect it again, close Chrome completely (recent apps, swipe away), open Piano, tap Allow MIDI.'
  : e === 'SecurityError' || e === 'NotAllowedError'
    ? 'MIDI is blocked for this site. Tap the lock icon next to the address, Permissions, allow MIDI, then try again.'
    : 'Access failed: ' + esc(e) + '. Allow MIDI in the site settings of this browser, then try again.';

export function vSettings(S, cfg) {
  return topChip('Settings', S.midi) + `<div class="scroll"><div class="grid g2"><div class="grid">
   <div class="blk flush"><p class="cap" style="padding-top:10px">Training</p>${row('Auto-next', 'Move on after a correct answer', sw('autoNext', cfg.autoNext))}${row('Chord window', 'Time allowed between key presses', seg('window', [[150, '150'], [250, '250'], [400, '400 ms']], cfg.window))}${row('Black key names', '', seg('blackNames', [['sharp', '♯'], ['flat', '♭'], ['both', 'Both']], cfg.blackNames))}${row('Round length', '', seg('round', [[10, '10'], [20, '20'], [30, '30']], cfg.round))}${row('Song phrase is solid after', 'Clean runs in a row', seg('song.solid', [[2, '2'], [3, '3'], [5, '5'], [8, '8']], cfg.song.solid))}</div>
   <div class="blk flush"><p class="cap" style="padding-top:10px">Appearance</p>${row('Theme', '', seg('theme', [['graphite', 'Graphite'], ['light', 'Light']], cfg.theme))}</div></div>
   <div class="grid"><div class="blk flush"><p class="cap" style="padding-top:10px">Piano</p>${row('Device', '', chip(S.midi))}</div>
   <div class="blk flush"><p class="cap" style="padding-top:10px">App</p>${installRow(S)}${tapRow('data-act="check-update"', 'Check for updates', S.checking ? 'Checking…' : 'Version ' + APP_VERSION, '<span class="meta">' + (S.newVersion ? 'Update ready' : '›') + '</span>')}${S.newVersion ? tapRow('data-act="reload"', 'Update now', 'Reload with the new version', '<span class="meta">›</span>') : ''}</div>
   <div class="blk flush"><p class="cap" style="padding-top:10px">Data</p>${tapRow('data-act="sheet" data-v="export"', 'Back up progress', 'Copy as JSON', '<span class="meta">›</span>')}${tapRow('data-act="export-stats"', 'Export full stats', 'Every attempt and setting as JSON, for analysis', '<span class="meta">›</span>')}${tapRow('data-act="sheet" data-v="import"', 'Restore', 'Paste JSON, merge with this device', '<span class="meta">›</span>')}</div></div></div></div>`;
}

export function vSheet(S, d) {
  const s = S.sheet;
  if (!s) return '';
  const body = {
    export: `<div class="h2">Back up progress</div><p class="meta" style="margin:0">Each device keeps its own data. Copy this and restore it on another device.</p><textarea class="code" id="sheetText" readonly>${esc(E.toBackup(d))}</textarea><div class="btns eq"><button class="btn" data-act="sheet" data-v="">Close</button><button class="btn pri" data-act="copyjson">Copy JSON</button></div>`,
    import: `<div class="h2">Restore</div><p class="meta" style="margin:0">Paste a backup. Newer records win per item; nothing on this device is deleted.</p><textarea class="code" id="sheetText" placeholder="Paste JSON here"></textarea><div class="btns eq"><button class="btn" data-act="sheet" data-v="">Cancel</button><button class="btn pri" data-act="merge">Merge</button></div>`,
    done: `<div class="h2">Merged</div><p class="meta" style="margin:0">${S.mergeInfo}</p><div class="btns eq"><button class="btn" data-act="undo-merge">Undo</button><button class="btn pri" data-act="sheet" data-v="">Done</button></div>`,
  }[s];
  return `<div class="sheetbg" data-act="sheet" data-v="" data-bg><div class="sheet">${body}</div></div>`;
}
