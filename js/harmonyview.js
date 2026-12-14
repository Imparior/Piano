// Harmony drills (redesign stage 4): markup of the Chords tab (Steps, Changes), the Build a chord tab, the round
// summaries and the chords-on-the-beat screen. Pure string builders, as in the approved Harmony mockup.
// H = hModel() from js/engine/harmony.js.

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (ms) => (ms / 1000).toFixed(1).replace('.', ',') + ' s';
const row = (t, m, right) => `<div class="row"><div class="g"><div class="t">${t}</div>${m ? `<div class="meta">${m}</div>` : ''}</div>${right || ''}</div>`;
const seg = (path, opts, cur) => `<div class="seg">${opts.map(([v, l]) => `<button aria-pressed="${String(v) === String(cur)}" data-act="cfg" data-p="${path}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div>`;
const LOCK = '<svg class="lock-i" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
export const handTag = (h) => (h === 'r' ? '<span class="hand r">Right hand</span>' : h === 'l' ? '<span class="hand l">Left hand</span>' : h === 'b' ? '<span class="hand b">Both hands</span>' : '');
const handWord = (h) => (h === 'l' ? 'left hand' : h === 'r' ? 'right hand' : 'both hands');
const stCls = (s) => (s === 'Practiced' || s === 'Retained' ? 'prac' : s === 'Introduced' ? 'intro' : '');
const PCN = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const WHITE = [0, 2, 4, 5, 7, 9, 11];
const isW = (m) => WHITE.includes(((m % 12) + 12) % 12);

export const STEP_T = ['Tones', 'Shape and fingers', 'By name', 'Mixed', 'To the metronome', 'In a piece'];
const STEP_PASS = ['Each tone, then the chord', '4 placements, 2 per hand', 'Every chord first try', '5 of 6 first try, each under 3 s', '7 of 8 on the beat at 60 bpm', 'A clean Learn run of the bars'];

// Default chord: the first open one that is not Practiced yet.
export const defaultChord = (H) => { const i = H.chords.findIndex((c) => !c.lock && c.now < 5); return i < 0 ? 0 : i; };
const resText = (r) => (!r ? '' : r === 'done' ? 'done' : r.on !== undefined ? r.on + ' of ' + r.n + ' at ' + r.bpm + ' bpm' : r.first + ' of ' + r.n + (r.med && r.n >= 6 ? ' · ' + fmt(r.med) : ''));
const needText = (c) => c.piece.title + ' bars ' + (c.piece.from + 1) + '–' + c.piece.to + ' also have ' + c.piece.need.join(' and ') + ': opens when ' + (c.piece.need.length > 1 ? 'they reach' : 'it reaches') + ' step 3';
const pieceText = (c) => (c.piece && c.piece.need ? needText(c) : c.piece ? c.piece.title + ' · bars ' + (c.piece.from + 1) + '–' + c.piece.to + ' · left hand' : 'None of your pieces uses ' + c.id + ' yet');
const roles = (c) => ['root', c.minor ? 'minor 3rd' : 'third', 'fifth', 'seventh'];
function stepWhat(c, i) {
  const four = c.tones.length === 4;
  return [
    (four ? 'Root, third, fifth, seventh: ' : 'Root, third, fifth: ') + c.tones.join(' ') + '. One key at a time, then together',
    'Left hand ' + (four ? '5 3 2 1' : '5 3 1') + ', right hand ' + (four ? '1 2 3 5' : '1 3 5') + ', each in two octaves. Keys and fingers shown',
    'Keys hidden. ' + c.id + ' twice, between ' + (c.mates.length ? 'other chords' : 'chords you build from a root') + ', any octave',
    // only chords that were taught are mixed in, each once; the rest are chords built from a root (0.40.5: no single notes)
    c.mates.length >= 2 ? 'With ' + c.mates.join(', ').replace(/, ([^,]*)$/, ' and $1') + ', never the same chord twice in a row'
      : 'With ' + (c.mates.length ? c.mates.join(' and ') + ' and ' : '') + 'chords you build from a root. More chords join when they reach step 3',
    'Land ' + c.id + ' on the click, lift, land again. 8 times' + (c.now === 5 ? ' · now ' + c.bpm + ' bpm' : ''),
    pieceText(c),
  ][i];
}

// ---------- Practice › Chords ----------
export const chordsModeRow = (cfg) => `<div class="blk flush">${row('Mode', { steps: 'Learn chords one by one, six steps each. Basics first', changes: 'Change between chords to the metronome', feel: 'Any chord you know, by name only, no keys on the screen', free: 'Any chord, as today. Answers count in the same statistics' }[cfg.harmony.cmode] || '', seg('harmony.cmode', [['steps', 'Steps'], ['changes', 'Changes'], ['feel', 'By feel'], ['free', 'Free']], cfg.harmony.cmode))}</div>`;

export function chordSteps(S, H) {
  const sel = Math.max(0, Math.min(H.chords.length - 1, S.hsel == null ? defaultChord(H) : S.hsel));
  const list = H.chords.map((c, i) => {
    if (c.lock) return `<button class="crow lock" data-act="h-toast" data-v="${esc(c.id + ': ' + c.lock.text.toLowerCase() + '. Still needed: ' + c.lock.need.join(', '))}"><span class="cname">${c.id}</span><span class="g"><span class="meta">${esc(c.lock.text)}</span></span>${LOCK}</button>`;
    const now = Math.min(c.now, 7);
    const dots = STEP_T.map((_, j) => `<i class="${j + 1 < now ? 'on' : j + 1 === now ? 'now' : ''}"></i>`).join('');
    return `<button class="crow${i === sel ? ' sel' : ''}" data-act="h-csel" data-v="${i}"><span class="cname">${c.id}</span><span class="g"><span class="sdots">${dots}</span><div class="meta">${now > 6 ? 'All six steps done' : 'Step ' + now + ' · ' + STEP_T[now - 1]}</div></span><span class="state ${stCls(c.state)}">${c.state}</span></button>`;
  }).join('');
  const left = `<div class="blk flush"><p class="cap" style="padding-top:10px">Chords · basics first</p>${list}<p class="meta" style="margin:4px 0 12px">Root position only: the root is the lowest key. A chord is Practiced after step 4. Other chords stay in Free.</p></div>`;
  const c = H.chords[sel];
  const cur = Math.max(1, Math.min(6, S.hssel || Math.min(c.now, 6)));
  const steps = STEP_T.map((s, j) => {
    const n = j + 1, stt = n < c.now ? 'done' : n === c.now ? 'now' : 'lock';
    const res = resText(c.res[j]);
    const r = stt === 'lock' ? LOCK : stt === 'done' ? esc(res || 'done') : esc(res ? 'last: ' + res : 'next');
    const noPiece = n === 6 && (!c.piece || c.piece.need);
    return `<button class="lstep ${stt}${n === cur ? ' sel' : ''}" data-act="h-ssel" data-v="${n}"><span class="lnum">${stt === 'done' ? '✓' : n}</span><span class="g"><span class="t">${s}</span><div class="meta">${esc(stepWhat(c, j))}${noPiece ? '' : ' · pass: ' + esc(STEP_PASS[j].toLowerCase())}</div></span><span class="r">${r}</span></button>`;
  }).join('');
  const open = cur <= c.now && !c.lock;
  const startLbl = cur === 6 ? 'Open in Songs' : 'Start step ' + cur;
  const cold = c.cold ? `<p class="meta" style="margin:0 0 12px">${esc(c.cold)}</p>` : '';
  const kind = c.seventh ? 'Seventh' : c.minor ? 'Minor' : 'Major';
  let btn;
  if (!open) btn = `<button class="btn pri lg" style="width:100%;opacity:.5" aria-disabled="true" data-act="h-toast" data-v="${esc('Opens after step ' + (cur - 1) + ': ' + STEP_PASS[cur - 2].toLowerCase())}">${LOCK} Step ${cur}</button>`;
  else if (cur === 6 && c.piece && c.piece.need) btn = `<button class="btn pri lg" style="width:100%;opacity:.5" aria-disabled="true" data-act="h-toast" data-v="${esc(needText(c))}">Open in Songs</button>`;
  else if (cur === 6 && !c.piece) btn = `<button class="btn pri lg" style="width:100%;opacity:.5" aria-disabled="true" data-act="h-toast" data-v="${esc('None of your pieces uses ' + c.id + ' yet. Step 6 opens when one does')}">Open in Songs</button>`;
  else btn = `<button class="btn pri lg" style="width:100%" data-act="h-cstart" data-v="${cur}" data-id="${c.id}">${startLbl}</button>`;
  const right = `<div class="blk" style="align-self:start" id="ccard"><div style="display:flex;align-items:center;gap:12px"><div class="bigc">${c.id}</div><div class="g" style="flex:1"><div class="meta">${kind} · root position</div></div><span class="state ${stCls(c.state)}">${c.state}</span></div>
   <div class="tones">${c.tones.map((n, j) => `<span class="${j === 0 ? 'r' : ''}">${esc(n)}<small>${roles(c)[j]}</small></span>`).join('')}</div>
   <div class="lad" style="margin:8px 0 10px">${steps}</div>${cold}${btn}</div>`;
  return [left, right];
}

const dirChip = (a, b, d) => `<span class="dir ${d.n && d.on / d.n >= 0.875 ? 'ok' : d.n ? 'weak' : ''}">${a} → ${b} · ${d.n ? d.on + ' of ' + d.n : '—'}</span>`;
const pct = (d) => (d.n ? Math.round((d.on / d.n) * 100) : 0);
const dbar = (a, b, d) => `<div class="dbar"><b>${a} → ${b}</b><div class="bar ${d.n && pct(d) >= 87 ? 'ok' : 'weak'}"><i style="width:${pct(d)}%"></i></div><span class="meta">${d.n ? d.on + ' of ' + d.n + (d.ms ? ' · ' + fmt(d.ms) : '') : '—'}</span></div>`;
export const defaultPair = (H) => { const i = H.pairs.findIndex((p) => !p.lock && p.state !== 'Practiced'); return i < 0 ? Math.max(0, H.pairs.findIndex((p) => !p.lock)) : i; };

export function changesSetup(S, cfg, H) {
  const hc = cfg.harmony, psel = S.hpsel == null ? defaultPair(H) : S.hpsel;
  const pairs = H.pairs.map((p, i) => p.lock
    ? `<button class="crow lock" data-act="h-toast" data-v="${esc(p.a + ' ⇄ ' + p.b + ': ' + p.lock.toLowerCase())}"><span class="cname" style="width:84px;font-size:18px">${p.a} ⇄ ${p.b}</span><span class="g"><span class="meta">${esc(p.lock)}</span></span>${LOCK}</button>`
    : `<button class="crow${psel === i ? ' sel' : ''}" data-act="h-psel" data-v="${i}"><span class="cname" style="width:84px;font-size:18px">${p.a} ⇄ ${p.b}</span><span class="g"><span class="dirs">${dirChip(p.a, p.b, p.ab)}${dirChip(p.b, p.a, p.ba)}</span></span><span class="r meta num">${p.bpm} bpm</span></button>`).join('');
  const chains = H.chains.map((c, i) => c.lock
    ? `<button class="crow lock" data-act="h-toast" data-v="${esc(c.seq.join('–') + ': ' + c.lock.toLowerCase())}"><span class="cname" style="width:120px;font-size:18px">${c.seq.join('–')}</span><span class="g"><span class="meta">${esc(c.lock)}</span></span>${LOCK}</button>`
    : `<button class="crow${psel === 'c' + i ? ' sel' : ''}" data-act="h-psel" data-v="c${i}"><span class="cname" style="width:120px;font-size:18px">${c.seq.join('–')}</span><span class="g"><span class="meta">${c.last ? 'Last round ' + c.last.on + ' of ' + c.last.n : 'Not played yet'}</span></span><span class="r meta num">${c.bpm} bpm</span></button>`).join('');
  const left = `<div class="blk flush">${row('Hand', hc.hand === 'l' ? 'Left hand first: it plays the chords in your pieces' : hc.hand === 'r' ? 'Right hand, an octave higher. A warm-up: not counted' : 'Both hands, the same chord an octave apart', seg('harmony.hand', [['l', 'Left'], ['r', 'Right'], ['b', 'Both']], hc.hand))}${row('Chord every', +hc.every === 2 ? '2 beats: the change comes on beats 1 and 3' : '4 beats: one chord per bar, more time to move. A warm-up: not counted', seg('harmony.every', [[4, '4 beats'], [2, '2 beats']], hc.every))}</div>
   <div class="blk flush"><p class="cap" style="padding-top:10px">Pairs · both directions count apart</p>${pairs}</div>
   <div class="blk flush"><p class="cap" style="padding-top:10px">Chains</p>${chains}<p class="meta" style="margin:4px 0 12px">Only chords from step 3 up are used here: you play them from memory.</p></div>`;
  const R = H.rules.beat, how = `${hc.every === 2 || +hc.every === 2 ? 'a chord every 2 beats' : 'a chord every 4 beats'} · ${handWord(hc.hand)}`;
  const easy = +hc.every !== 2 || hc.hand === 'r';
  const tempoRule = easy ? 'This is a warm-up (' + (+hc.every !== 2 ? 'a chord every 4 beats' : 'right hand') + '): the round is not counted and the tempo stays. Counted rounds are a chord every 2 beats, left or both hands.'
    : 'A round with 7 of 8 on the beat goes straight to ' + R.goal + ' bpm. Half or more off the beat: the next round is ' + R.down + ' bpm slower.';
  let right;
  if (typeof psel === 'string') {
    const c = H.chains[+psel.slice(1)];
    if (!c || c.lock) right = `<div class="blk" style="align-self:start"><div class="empty">${esc(c ? c.lock : 'Pick a pair or a chain')}</div></div>`;
    else right = `<div class="blk" style="align-self:start"><div style="display:flex;align-items:center;gap:12px"><div class="bigc" style="font-size:36px">${c.seq.join(' – ')}</div><span class="sp"></span><span class="state ${stCls(c.state)}">${c.state}</span></div><div class="meta" style="margin:6px 0 12px">Round the chain: 8 changes · ${c.bpm} bpm · ${how}</div>
     <p class="cap" style="margin-top:6px">Last 8 changes of each · on the beat · change time</p>${c.dirs.map((d) => dbar(d.a, d.b, d)).join('')}
     <p class="meta" style="margin:12px 0 14px">${c.state === 'Practiced' && !easy ? 'Practiced at ' + R.goal + ' bpm. Rounds now keep it fresh.' : tempoRule + (easy ? '' : ' 7 of 8 at ' + R.goal + ' bpm and the chain is Practiced.')} Each change also counts for its own pair and direction, unless the chain is slower than that pair already is. Start whenever you like: the click runs, the first chord you play sets the start.</p><button class="btn pri lg" style="width:100%" data-act="h-beat" data-v="chain" data-i="${psel.slice(1)}">Start</button></div>`;
  } else {
    const p = H.pairs[psel];
    if (!p || p.lock) right = `<div class="blk" style="align-self:start"><div class="empty">${esc(p ? p.a + ' ⇄ ' + p.b + ': ' + p.lock : 'Pick a pair or a chain')}. Pairs open when both chords reach step 3 in Steps.</div></div>`;
    else {
      const tol = Math.max(R.tolMs, Math.round((R.tolShare * 60000) / p.bpm));
      const goal = p.state === 'Practiced' && !easy ? 'Practiced at ' + R.goal + ' bpm. Rounds now keep it fresh.' : tempoRule + (easy ? '' : ' At ' + R.goal + ' bpm the pair is Practiced when each direction has 7 of its last 8 on the beat (two rounds).');
      right = `<div class="blk" style="align-self:start"><div style="display:flex;align-items:center;gap:12px"><div class="bigc" style="font-size:36px">${p.a} ⇄ ${p.b}</div><span class="sp"></span><span class="state ${stCls(p.state)}">${p.state}</span></div>
     <div class="meta" style="margin:6px 0 10px">8 changes · ${p.bpm} bpm · ${how}</div>
     <p class="cap" style="margin-top:6px">Last 8 changes of each · on the beat · change time</p>${dbar(p.a, p.b, p.ab)}${dbar(p.b, p.a, p.ba)}
     <p class="meta" style="margin:12px 0 6px">On the beat: within ${tol} ms of the click. Change time: from lifting the last key of one chord to the whole next chord down.</p>
     <p class="meta" style="margin:0 0 14px">${goal} Start whenever you like: the click runs, the first chord you play sets the start.</p>
     <button class="btn pri lg" style="width:100%" data-act="h-beat" data-v="pair" data-i="${psel}">Start</button></div>`;
    }
  }
  return [left, right];
}

// Free mode: the old Single / Progression trainer; only the round card text differs.
export const freeCard = (round) => `<div class="blk" style="align-self:start"><p class="cap">Round</p><div class="h2" style="margin-bottom:4px">${round} tasks</div><p class="meta" style="margin:0 0 14px">Free practice, unchanged from today. Answers after a hint or a miss are logged but do not count as first try.</p><button class="btn pri lg" data-act="start" data-kind="chord" style="width:100%">Start</button></div>`;

// ---------- Practice › Build a chord ----------
export const buildModeRow = (cfg) => `<div class="blk flush">${row('Mode', cfg.harmony.bmode === 'int' ? 'Every interval up to an octave, in three steps, as today. Not part of the course' : 'Play two or three keys at once from a given note', seg('harmony.bmode', [['build', 'Build a chord'], ['int', 'All intervals']], cfg.harmony.bmode))}</div>`;
export const intervalsCard = (round) => `<div class="blk" style="align-self:start"><p class="cap">Round</p><div class="h2" style="margin-bottom:4px">${round} tasks</div><p class="meta" style="margin:0 0 14px">The old Intervals drill, kept for rare intervals. Answers count in the same statistics.</p><button class="btn pri lg" data-act="start" data-kind="interval" style="width:100%">Start</button></div>`;

// A small static keyboard for the example (same drawing as js/keyboard.js).
function miniKb(st, lb, lo = 48, hi = 71, h = 130) {
  const W = 24, bh = h * 0.62, wh = [];
  for (let m = lo; m <= hi; m++) if (isW(m)) wh.push(m);
  const ix = new Map(wh.map((m, i) => [m, i]));
  const DARK = new Set(['ok', 'bad', 'tgt', 'held']);
  let wk = '', bk = '', tx = '';
  const key = (m) => {
    const black = !isW(m), s = st[m] || '';
    const x = black ? ix.get(m - 1) * W + W * 0.68 : ix.get(m) * W, cx = black ? x + W * 0.31 : x + W / 2;
    const label = lb[m] || (!black && m % 12 === 0 ? 'C' + (Math.floor(m / 12) - 1) : '');
    if (label) tx += `<text x="${cx}" y="${(black ? bh : h) - 8}" class="${DARK.has(s) || (black && s) ? 'd' : ''}">${esc(label)}</text>`;
    return `<rect class="${black ? 'bk' : 'wk'} ${s}" x="${x}" y="0" width="${black ? W * 0.62 : W}" height="${black ? bh : h}" rx="${black ? 2 : 3}"/>`;
  };
  for (let m = lo; m <= hi; m++) if (isW(m)) wk += key(m);
  for (let m = lo; m <= hi; m++) if (!isW(m) && ix.has(m - 1)) bk += key(m);
  return `<div class="kb"><svg viewBox="0 0 ${wh.length * W} ${h}" role="img" aria-label="Example on the keyboard">${wk}${bk}${tx}</svg></div>`;
}

export function buildSetup(S, H, BUILD) {
  const now = H.build.now, bsel = Math.max(1, Math.min(BUILD.length, S.hbsel || Math.min(now, BUILD.length)));
  const steps = BUILD.map((b, j) => {
    const n = j + 1, st = n < now ? 'done' : n === now ? 'now' : 'lock', r = H.build.res[j];
    const rt = r ? r.first + ' of ' + r.n : '';
    return `<button class="lstep ${st}${n === bsel ? ' sel' : ''}" data-act="h-bsel" data-v="${n}"><span class="lnum">${st === 'done' ? '✓' : n}</span><span class="g"><span class="t">${b.t}</span><div class="meta">${esc(b.what)}</div></span><span class="r">${st === 'lock' ? LOCK : st === 'done' ? esc(rt || 'done') : esc(rt ? 'last: ' + rt : 'next')}</span></button>`;
  }).join('');
  const left = `<div class="blk flush"><p class="cap" style="padding-top:10px">Steps</p><div class="lad">${steps}</div><p class="meta" style="margin:4px 0 12px">The next step opens after 10 of 12 first try. Triad comes before the first chords, so C, F, G and Am are built, not memorised.</p></div>`;
  const b = BUILD[bsel - 1], st = {}, lb = {};
  b.ex.forEach((m, j) => { st[m] = j ? 'tgt' : 'root'; lb[m] = PCN[m % 12] === 'E♭' && j ? 'D♯' : PCN[m % 12]; });
  if (b.id === 'thirds') lb[b.ex[1]] = 'F♯';
  const open = bsel <= now;
  const right = `<div class="blk" style="align-self:start"><p class="cap">Step ${bsel} of ${BUILD.length}</p><div class="h2">${b.t}</div><div class="meta" style="margin:2px 0 10px">${esc(b.what)}</div>
   <div class="blk" style="background:var(--blk2);padding:10px;border-radius:14px">${miniKb(st, lb)}<div class="meta" style="margin-top:6px">Example · ${esc(b.exText)}</div></div>
   <p class="meta" style="margin:12px 0 14px">The app names a note and lights it. Play all keys together: one action. Hint gives the rule, then lights the keys; a hinted answer does not count.</p>
   ${open ? `<button class="btn pri lg" style="width:100%" data-act="h-bdstart" data-v="${bsel}">${H.rules.build.n} tasks · Start</button>` : `<button class="btn pri lg" style="width:100%;opacity:.5" aria-disabled="true" data-act="h-toast" data-v="${esc('Opens after 10 of 12 first try on step ' + (bsel - 1))}">${LOCK} Step ${bsel}</button>`}</div>`;
  return [left, right];
}

// ---------- task drills: answers log and summary ----------
export const hAnswers = (results) => (results.length ? results.slice(-8).reverse().map((r) => `<div class="row" style="min-height:40px"><div class="g">${esc(r.title)}</div><span class="meta num">${r.teach ? 'with help' : (r.dep && r.dep.length ? r.dep.filter((x) => x !== 'teach').join(', ') + ' · ' : '') + (r.skipped ? 'skipped' : fmt(r.ms))}</span><span style="color:var(--${r.teach || (r.dep && r.dep.length) ? 'mut' : r.first ? 'pos' : 'neg'});width:14px;text-align:right">${r.first || (r.teach && !r.skipped && !r.errs) ? '✓' : '×'}</span></div>`).join('')
  : '<div class="empty">Each answer shows here. Answers after a hint or a miss are marked and do not count.</div>');

const depWord = (d) => (d.includes('hint') ? 'after a hint' : d.includes('same') ? 'same as the one before' : 'second try');
// M = finishSteps / finishBuild result plus { title (what), next (label of the next step) }
export function vHSum(M, BUILD) {
  const nextStep = M.step + 1;
  let verdict;
  if (M.teach) verdict = `<div class="banner pos" style="margin:0"><div class="g"><b>${esc(STEP_T[M.step - 1])}: done.</b> ${M.step === 1 ? M.id + ' is Introduced. Next: shape and fingers, still with the keys shown.' : 'Next: ' + M.id + ' by name, keys hidden.'}</div></div>`;
  else if (M.pass && M.kind === 'chord' && M.step === 4) verdict = `<div class="banner pos" style="margin:0"><div class="g"><b>${M.id} is Practiced.</b> ${M.first} of ${M.n} first try, each under 3 s. Step 5 is open; changes with ${M.id} count from now.</div></div>`;
  else if (M.pass) verdict = `<div class="banner pos" style="margin:0"><div class="g"><b>${M.kind === 'build' && nextStep > BUILD.length ? 'All five steps done.' : 'Step ' + nextStep + ' is open' + (M.kind === 'build' && BUILD[nextStep - 1] ? ': ' + BUILD[nextStep - 1].t : '') + '.'}</b> ${M.first} of ${M.n} first try${M.notes && M.first < M.n ? ': every chord by name right, a slipped built chord does not hold the step back' : ''}.</div></div>`;
  // the chords decide steps 3 and 4 (single notes between them are fillers); step 4 also needs each under 3 s
  else if (M.kind === 'chord' && M.cn !== undefined) {
    const ch = M.notes ? ' chords' : '', slow = M.step === 4 && M.fast < M.cfirst ? ', ' + M.fast + ' of them under 3 s' : '';
    const rule = M.step === 3 ? 'when every chord is right first try' + (M.notes ? '; the chords built from a root do not count' : '')
      : M.need < M.cn ? 'at ' + M.need + ' of ' + M.cn + ch + ' first try, each under 3 s' + (M.notes ? '; the chords built from a root do not count' : '')
        : 'when all ' + M.cn + ch + ' are right first try, each under 3 s' + (M.notes ? '; the chords built from a root do not count' : '');
    verdict = `<div class="banner" style="margin:0"><div class="g"><b>Not yet: ${M.cfirst} of ${M.cn}${ch} first try${slow}.</b> Step ${M.step} passes ${rule}.</div></div>`;
  } else verdict = `<div class="banner" style="margin:0"><div class="g"><b>Not yet: ${M.first} of ${M.n} first try.</b> ${M.kind === 'chord' ? 'Step ' + M.step + ' passes at ' + STEP_PASS[M.step - 1] : 'The next step opens at 10 of 12'}.${M.kind === 'build' && M.miss && M.miss.length ? ' The missed ones come first next round.' : ''}</div></div>`;
  const kpis = M.teach ? `<div><div class="kpi num">${M.step === 2 ? '4' : '1'}</div><div class="meta">${M.step === 2 ? 'placements' : 'chord'}</div></div><div><div class="kpi">—</div><div class="meta">not scored</div></div><div><div class="kpi">—</div><div class="meta">with help</div></div>`
    : `<div><div class="kpi num">${M.first}/${M.n}</div><div class="meta">first try</div></div><div><div class="kpi num">${M.med ? fmt(M.med) : '—'}</div><div class="meta">median</div></div><div><div class="kpi num">${M.dep.length}</div><div class="meta">not counted</div></div>`;
  const dep = M.dep.length ? `<div class="blk"><p class="cap">Not counted</p><div class="chips">${M.dep.map((r) => `<span class="chip">${esc(r.title)} · ${depWord(r.dep)}</span>`).join('')}</div><p class="meta" style="margin:10px 0 0">These are in the log, marked. Only answers without help or a miss before them count.</p></div>` : '';
  const pri = M.pass && M.kind === 'chord' && nextStep <= 5 ? `<button class="btn pri" data-act="h-cstart" data-v="${nextStep}" data-id="${M.id}">Step ${nextStep}${nextStep === 5 ? ' · metronome' : ''}</button>`
    : M.pass && M.kind === 'build' && nextStep <= BUILD.length ? `<button class="btn pri" data-act="h-bdstart" data-v="${nextStep}">Step ${nextStep}</button>`
      : `<button class="btn pri" data-act="h-again">Another round</button>`;
  return `<div class="top"><button class="btn sq" data-act="h-back" aria-label="Back">‹</button><h1>Round done</h1></div><div class="scroll"><div class="grid g2"><div class="grid">
   ${verdict}
   <div class="blk"><p class="cap">${esc(M.what)}</p><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">${kpis}</div></div>
   ${dep}
   <div class="btns eq"><button class="btn" data-act="h-back">${M.kind === 'chord' ? 'Chords' : 'Steps'}</button>${pri}</div>
  </div></div></div>`;
}

// ---------- chords on the beat ----------
export function vBeat(D, chip) {
  return `<div class="top"><button class="btn sq" data-act="h-close" aria-label="Close">×</button><div class="bar"><i id="pbar" style="width:0%"></i></div><span class="meta num" id="pcount"></span><span class="chip acc num">${D.bpm} bpm</span><button class="btn" data-act="h-bend">End</button>${chip}</div>
  <div class="scroll"><div class="train"><div class="grid">
   <div class="blk chg" id="chg"></div>
   <div class="blk${D.type === 'step5' ? '' : ' kbhide'}" style="padding:12px" id="kbblk"><div class="kb" id="kbw"></div></div>
   <div class="btns eq"><button class="btn" data-act="h-bhint" id="bhint">Hint</button></div>
  </div><div class="side2"><div class="blk"><p class="cap">This round</p><div class="kpi num" id="sOn">—</div><div class="meta">${D.type === 'step5' ? 'landings on the beat' : 'changes on the beat'}</div><div class="kpi num" id="sMs" style="margin-top:12px">—</div><div class="meta">${D.type === 'step5' ? 'median distance from the click' : 'median change time'}</div></div><div class="blk"><p class="cap">How it is judged</p><p class="meta" style="margin:0">${D.type === 'step5' ? '' : 'No keys on the screen while the click runs: they show for two beats after a wrong chord or a Hint. '}On the beat: within ${Math.round(D.tol)} ms of the click.${D.type === 'step5' ? ' Lift the hand after each chord.' : ' Change time: from lifting the last key of one chord to the whole next chord down.'} The first chord only sets the start.${D.easy ? ' Warm-up (' + (D.every !== 2 ? 'a chord every 4 beats' : 'right hand') + '): this round is not counted.' : ''}</p></div></div></div></div>`;
}

export function beatPanel(D, names) {
  const L = D.last, started = D.started, n = D.seq.length;
  const big = started ? (D.i < n ? D.seq[D.i] : D.seq[n - 1]) : D.seq[0];
  let fl = '';
  if (!started) fl = L && L.k === 'wrong0' ? `<div class="fl bad">${esc(L.text)}</div>` : L && L.k === 'paused' ? `<div class="fl warn">The app was in the background: this round starts over. Play ${D.seq[0]} on any click</div>` : D.pmNote ? `<div class="fl warn">${esc(D.pmNote)}. Play ${D.seq[0]} on any click to start</div>` : `<div class="fl m">The click is running. Play ${D.seq[0]} on any click to start</div>`;
  else if (L) {
    const nx = D.i < n ? D.seq[D.i] : null, tr = D.type === 'step5' ? L.c : L.from + ' → ' + L.c;
    if (L.k === 'start') fl = `<div class="fl m">Started on this click. ${nx} on beat 1 of the next ${D.every === 2 ? 'half bar' : 'bar'}</div>`;
    if (L.k === 'ok') fl = `<div class="fl ok">${tr} on the beat${D.type === 'step5' || !L.ms ? '' : ' · change ' + fmt(L.ms)}</div>`;
    if (L.k === 'late') fl = `<div class="fl warn">${tr} ${Math.round(L.off)} ms late${D.type === 'step5' || !L.ms ? '' : ' · change ' + fmt(L.ms)}</div>`;
    if (L.k === 'early') fl = `<div class="fl warn">${tr} ${L.far ? 'far too early · wait for the click' : Math.round(-L.off) + ' ms early'}</div>`;
    if (L.k === 'wrong') fl = `<div class="fl bad">${esc(L.text)}. Keep going</div>`;
    if (L.k === 'miss') fl = `<div class="fl bad">${L.c} missed its beat · keep going</div>`;
  }
  const held = L && !['miss', 'wrong0', 'wrong'].includes(L.k) ? L.c : null;
  const now = L && L.k === 'wrong' ? '×' : held || '–';
  const hc = L && (L.k === 'ok' || L.k === 'start') ? 'pos' : L && (L.k === 'late' || L.k === 'early') ? 'warn' : L && (L.k === 'wrong' || L.k === 'miss') ? 'neg' : 'mut';
  const strip = D.seq.map((c, j) => { const m = D.marks[j], k = m ? m.k : ''; const sub = !m ? '' : k === 'start' ? 'start' : k === 'ok' ? '✓' : k === 'wrong' ? '×' : k; return `<span class="${k}${j === D.i && started ? ' cur' : ''}">${c}<i>${sub || '&nbsp;'}</i></span>`; }).join('');
  const centre = D.type === 'step5'
    ? `<div class="nowc"><div class="c ${started ? '' : 'm'}">${big}</div></div><div class="meta">${started ? 'Lift after each chord and land again on beat 1' : esc(names[D.seq[0]] || '')}</div>`
    : `<div class="nowc">${started ? `<div class="n"><small>Playing</small><span style="color:var(--${hc})">${now}</span></div>` : ''}<div class="c ${started ? '' : 'm'}">${big}</div>${started && D.i + 1 < n ? `<div class="n"><small>Then</small>${D.seq[D.i + 1]}</div>` : ''}</div><div class="meta">${started && D.i < n ? 'Next on beat 1' : ''}</div>`;
  return `<div class="k">${esc(D.title)} · a chord every ${D.every} beats</div>${handTag(D.hand)}${centre}<div class="bdots" id="bdots"></div>${fl}<div class="cstrip">${strip}</div>`;
}
export function beatDots(D, beatN) {
  const pos = beatN < 0 ? -1 : D.started ? (((beatN - D.b0) % D.every) + D.every) % D.every : beatN % 4;
  const n = D.started ? D.every : 4;
  return Array.from({ length: n }, (_, j) => `<i class="${j === pos ? 'on' : ''}${D.started && j === 0 ? ' due' : ''}"></i>`).join('');
}

// What a pair at the goal tempo still needs: each direction's last 8 changes at 60 bpm, 7 of them on the beat.
function pairLeft(M, R) {
  if (M.isPracticed) return 'The pair is Practiced. Rounds now keep it fresh.';
  const [a, b] = M.key.split('-'), w = M.windows || { ab: { fast: 0, on: 0, n: 0 }, ba: { fast: 0, on: 0, n: 0 } };
  const left = Math.max(8 - w.ab.fast, 8 - w.ba.fast, 0);
  if (left > 0) return (left <= 4 ? 'One more round like this' : Math.ceil(left / 4) + ' more rounds like this') + ' and the pair is Practiced: each direction needs its last 8 changes at ' + R.goal + ' bpm, 7 of them on the beat.';
  return 'Each direction needs 7 of its last 8 on the beat: ' + a + ' → ' + b + ' has ' + w.ab.on + ', ' + b + ' → ' + a + ' has ' + w.ba.on + '.';
}

// M = finishBeat result.
export function vBeatSum(M, R) {
  const step5 = M.type === 'step5', up = M.next;
  let verdict;
  const slower = M.counts && up < M.bpm ? `Next round is slower: ${M.bpm} → ${up} bpm.` : `Tempo stays at ${M.bpm} bpm.`;
  if (!M.full) verdict = `<div class="banner" style="margin:0"><div class="g"><b>Ended early: ${M.on} of ${M.n} on the beat.</b> Only a full round of 8 counts. Tempo stays at ${M.bpm} bpm.</div></div>`;
  else if (M.easy) verdict = `<div class="banner" style="margin:0"><div class="g"><b>${M.on} of ${M.n} on the beat, a warm-up round.</b> ${M.every !== 2 ? 'A chord every 4 beats' : 'The right hand alone'} does not count toward Practiced: counted rounds are a chord every 2 beats, left or both hands. Tempo stays at ${M.bpm} bpm.</div></div>`;
  else if (M.hint) verdict = `<div class="banner" style="margin:0"><div class="g"><b>${M.on} of ${M.n} on the beat, with a hint.</b> A round with a hint does not count. Tempo stays at ${M.bpm} bpm.</div></div>`;
  else if (step5) verdict = M.done ? `<div class="banner pos" style="margin:0"><div class="g"><b>Step 5 passed: ${M.on} of ${M.n} on the beat at ${M.bpm} bpm.</b> Step 6 is open: ${esc(M.key)} in a piece.</div></div>`
    : M.pass ? `<div class="banner pos" style="margin:0"><div class="g"><b>${M.on} of ${M.n} on the beat.</b> ${M.bpm >= R.goal ? 'Step 5 is already passed.' : 'Next round ' + up + ' bpm. Step 5 passes at 7 of 8 at ' + R.goal + ' bpm.'}</div></div>`
      : `<div class="banner" style="margin:0"><div class="g"><b>Not yet: ${M.on} of ${M.n} on the beat.</b> ${slower} Step 5 passes at 7 of 8 at ${R.goal} bpm.</div></div>`;
  // a pair is judged on each direction's last 8 changes, so it can get there on a round of 6 of 8: say why it is Practiced
  else if (M.practiced) verdict = `<div class="banner pos" style="margin:0"><div class="g"><b>${esc(M.title)} is Practiced.</b> ${M.type === 'pair' && M.on < R.need ? 'Each direction has 7 of its last 8 changes on the beat at ' + R.goal + ' bpm; this round ' + M.on + ' of ' + M.n + '.' : M.on + ' of ' + M.n + ' on the beat at ' + M.bpm + ' bpm.'}</div></div>`;
  else if (M.pass && M.bpm >= R.goal) verdict = `<div class="banner pos" style="margin:0"><div class="g"><b>${M.on} of ${M.n} on the beat at ${M.bpm} bpm.</b> ${M.type === 'pair' ? pairLeft(M, R) : 'Rounds now keep it fresh.'}</div></div>`;
  else if (M.pass) verdict = `<div class="banner pos" style="margin:0"><div class="g"><b>${M.on} of ${M.n} on the beat.</b> Next round is faster: ${M.bpm} → ${up} bpm. ${M.type === 'chain' ? '7 of 8 at ' + R.goal + ' bpm and the chain is Practiced.' : 'At ' + R.goal + ' bpm the pair is Practiced when each direction has 7 of its last 8 on the beat.'}</div></div>`;
  else verdict = `<div class="banner" style="margin:0"><div class="g"><b>Not yet: ${M.on} of ${M.n} on the beat.</b> ${slower} 7 of 8 on the beat ${M.bpm >= R.goal ? 'counts for Practiced' : 'goes straight to ' + R.goal + ' bpm'}.</div></div>`;
  const rows = Object.entries(M.by).map(([k, v]) => ({ k, ...v, med: median(v.ms) }));
  const worst = rows.slice().sort((a, b) => a.on / a.n - b.on / b.n || b.med - a.med)[0];
  const tl = rows.map((r) => `<div class="tline"><b>${r.k}</b><div class="bar ${r.on / r.n >= 0.875 ? 'ok' : 'weak'}"><i style="width:${Math.round((r.on / r.n) * 100)}%"></i></div><span class="meta">${r.on} of ${r.n}</span><span class="meta" style="width:44px;text-align:right">${r.med ? fmt(r.med) : '—'}</span></div>`).join('');
  const slips = M.marks.map((m, j) => (m && j && m.k !== 'ok' ? `<span class="chip acc">${step5 ? M.seq[j] + ' · landing ' + j : M.seq[j - 1] + ' → ' + M.seq[j]} · ${m.k === 'late' ? Math.round(m.off) + ' ms late' : m.k === 'early' ? (m.far ? 'far too early' : Math.round(-m.off) + ' ms early') : m.k === 'wrong' ? 'wrong chord' : 'missed'}</span>` : '')).join('');
  const strip = M.seq.map((c, j) => { const m = M.marks[j], k = m ? m.k : ''; return `<span class="${k}">${c}<i>${k === 'start' ? 'start' : k === 'ok' ? '✓' : k === 'wrong' ? '×' : k || '&nbsp;'}</i></span>`; }).join('');
  const again = M.full && !M.hint ? up : M.bpm;
  return `<div class="top"><button class="btn sq" data-act="h-back" aria-label="Back">‹</button><h1>Round done</h1></div><div class="scroll"><div class="grid g2"><div class="grid">
   ${verdict}
   <div class="blk"><p class="cap">${esc(M.title)} · ${M.bpm} bpm · a chord every ${M.every} beats</p><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px"><div><div class="kpi num">${M.on}/${M.n}</div><div class="meta">on the beat</div></div><div><div class="kpi num">${step5 ? (Number.isFinite(M.off) && M.n ? Math.round(M.off) + ' ms' : '—') : M.ms ? fmt(M.ms) : '—'}</div><div class="meta">${step5 ? 'median distance from the click' : 'median change'}</div></div><div><div class="kpi num">${M.bpm}</div><div class="meta">bpm</div></div></div><div class="cstrip" style="justify-content:flex-start;margin-top:14px">${strip}</div><p class="meta" style="margin:8px 0 0">The first chord only sets the start and is not judged.</p></div>
  </div><div class="grid">
   ${step5 ? '' : `<div class="blk"><p class="cap">By change · each direction apart</p>${tl || '<div class="empty">No changes yet.</div>'}${worst && worst.on < worst.n ? `<p class="meta" style="margin:10px 0 0">Weakest: ${worst.k}. It counts on its own; the other direction does not cover it.</p>` : ''}</div>`}
   <div class="blk"><p class="cap">Off the beat or wrong</p>${slips ? `<div class="chips">${slips}</div>` : '<div class="empty">Every change was on the beat.</div>'}</div>
   <div class="btns eq"><button class="btn" data-act="h-back">${step5 ? 'Chords' : M.type === 'chain' ? 'Changes' : 'Pairs'}</button>${M.done ? `<button class="btn pri" data-act="h-cstart" data-v="6" data-id="${esc(M.key)}">Step 6 · in a piece</button>` : `<button class="btn pri" data-act="h-bagain">Another round · ${again} bpm</button>`}</div>
  </div></div></div>`;
}
function median(a) { if (!a.length) return 0; const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; }
