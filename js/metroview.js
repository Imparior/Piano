// Views of the metronome sheet, Find my tempo and the timing calibration hub (0.66.0, Rhythm Trainer plan stage W2-C,
// mockup "Rhythm Trainer"). Pure HTML from a model; js/app/metrosheet.js builds the model and handles the taps.
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const seg = (act, cur, items, extra = '') => `<span class="seg">${items.map(([k, l, dis]) => `<button data-act="${act}" data-v="${k}" aria-pressed="${String(cur) === String(k)}"${dis ? ' disabled' : ''}${extra}>${l}</button>`).join('')}</span>`;
const sw = (act, on, label) => `<button class="sw" role="switch" aria-checked="${!!on}" data-act="${act}" aria-label="${label}"></button>`;
const row = (label, help, ctl, id = '') => `<div class="ms-r"${id ? ` id="${id}"` : ''}><span class="l">${label}${help ? `<small>${help}</small>` : ''}</span>${ctl}</div>`;
const head = (title, back) => `<div class="ms-h">${back ? `<button class="btn sq ghost" data-act="${back}" aria-label="Back">‹</button>` : ''}<div class="h2">${title}</div><span class="sp"></span><button class="btn sq ghost" data-act="sheet" data-v="" aria-label="Close">×</button></div>`;

export const VOLS = [['click', 'Click'], ['sub', 'Subdivisions'], ['voice', 'Voice'], ['rh', 'App right hand'], ['lh', 'App left hand']];

// m: { bpm (click bpm), unitName, quarter (compound only), pct, written, taps, sound, accent, sub, subHelp, cin, src, srcShow, srcHelp, vol, adapt, hear, lat, latPm, hasSong }
export function metroSheet(m) {
  const tapText = m.taps.n && !m.taps.ready ? `${m.taps.n} of 4 taps…` : m.taps.out ? 'Out of range (30–240)' : m.taps.ready ? 'Tapped ' + m.taps.bpm + ' bpm' : 'Tap 4 times or more';
  const info = `${m.bpm} bpm${m.quarter ? ` (quarter ${m.quarter})` : ''} · ${m.pct} % of the written ${m.written}. Click = ${m.unitName}.`;
  return `<div class="ms" data-ms="metro">${head('Metronome')}
  <p class="meta ms-sub">Saved on this device. The song keeps its own tempo.</p>
  <p class="cap">Tempo</p>
  <div class="ms-bpm"><button class="btn" data-act="mt-step" data-v="-5">−5</button><button class="btn" data-act="mt-step" data-v="-1">−1</button><input type="number" class="num" id="mtBpm" data-act="mt-bpm" inputmode="numeric" enterkeyhint="done" min="20" max="240" step="1" value="${m.bpm}" aria-label="Click tempo in bpm"><button class="btn" data-act="mt-step" data-v="1">+1</button><button class="btn" data-act="mt-step" data-v="5">+5</button></div>
  <div class="ms-tap"><button class="btn" data-act="mt-tap" id="mtTap">Tap tempo</button><span class="meta" id="mtTapInfo">${tapText}</span></div>
  <p class="meta" id="mtInfo" style="margin:4px 0 0">${info}</p>
  <p class="cap">Click</p>
  ${row('Sound', m.sound === 'voice' ? '“ONE and TWO and THREE and”, recorded words placed exactly like clicks' : '', seg('mt-snd', m.sound, [['wood', 'Wood'], ['beep', 'Beep'], ['voice', 'Voice']]))}
  ${row('Accent on beat 1', 'beat 1 higher and louder', sw('mt-acc', m.accent, 'Accent on beat 1'))}
  ${row('Subdivision', esc(m.subHelp), seg('mt-sub', m.sub, [['auto', 'Auto'], ['off', 'Off'], ['2', '8ths'], ['3', 'Triplets'], ['4', '16ths']]))}
  ${row('Count-in', 'before the first note of a try', seg('mt-cin', m.cin, [['auto', 'Auto'], ['0', 'Off'], ['1', '1 bar'], ['2', '2 bars']]))}
  ${m.srcShow ? row('Clicks from', esc(m.srcHelp), seg('mt-src', m.src, [['phone', 'Phone'], ['piano', 'Piano']])) : ''}
  ${m.hasSong ? row('Hear it', 'two bars of this range with these settings', `<button class="btn${m.hear ? ' pri' : ''}" data-act="mt-hear">${m.hear ? 'Stop' : 'Play'}</button>`) : ''}
  <p class="cap">Volumes</p>
  ${VOLS.map(([k, l]) => `<div class="ms-r"><label class="l" for="mtv-${k}">${l}</label><input type="range" id="mtv-${k}" min="0" max="1" step="0.05" value="${m.vol[k]}" data-act="mt-vol" data-v="${k}"></div>`).join('')}
  <p class="cap">Tempo help</p>
  ${row('Adaptive tempo', 'Offers +4 after 3 clean tries, −5 after 2 lost tries. Only between tries, never during one.', sw('mt-adapt', m.adapt, 'Adaptive tempo'))}
  ${m.hasSong ? row('Find my tempo', 'Play bars you know without the click', '<button class="btn" data-act="mt-fmt">Open</button>') : ''}
  ${row('Timing calibration', `Sound ${m.lat == null ? '—' : m.lat + ' ms'} · piano click ${m.latPm == null ? '—' : m.latPm + ' ms'}`, '<button class="btn" data-act="mt-cal">Open</button>')}
  </div>`;
}

// f: { st: 0 intro | 1 listening | 2 result, bars, known ({ bpm, runs, from, to } | null), got, total, res (tempoOf), start (bpm | null), written, chart, why, ok }
export function fmtSheet(f) {
  let body;
  if (f.st === 0) {
    body = `<p style="margin:0">Play bars ${f.bars} the way you know them, without the click. Stops to remember are left out and a chord counts once.</p>
    ${f.known ? `<p class="meta" style="margin:0">Already known from your Learn tries (${f.known.runs} tries): about ${Math.round(f.known.bpm)} bpm.</p>` : ''}
    <div class="btns eq"><button class="btn" data-act="mt-back">Back</button><button class="btn pri" data-act="mt-fgo">I'm ready · play now</button></div>`;
  } else if (f.st === 1) {
    body = `<p class="ms-listen" style="margin:0">Listening… play bars ${f.bars}.</p>
    <div class="ms-dots" id="mtDots">${Array.from({ length: Math.min(24, f.total) }, (_, i) => `<i class="${i < f.got ? 'on' : ''}"></i>`).join('')}</div>
    <p class="meta" style="margin:0" id="mtGot">${f.got} of ${f.total} notes</p>
    <div class="btns eq"><button class="btn" data-act="mt-fstop">Cancel</button><button class="btn pri" data-act="mt-fdone">Done</button></div>`;
  } else if (!f.res) {
    body = `<p style="margin:0;color:var(--warn)">Not enough notes to read a tempo.</p><p class="meta" style="margin:0">${f.got} of ${f.total} notes came in order. Play the bars once more, all the way to the end.</p>
    <div class="btns eq"><button class="btn" data-act="mt-back">Back</button><button class="btn pri" data-act="mt-fgo">Try again</button></div>`;
  } else {
    const r = f.res;
    const sure = { good: 'Good', fair: 'Fair', low: 'Low' }[r.conf];
    body = `<div class="ms-mx">
      <div class="m"><div class="k">Your tempo</div><div class="v">${r.off ? '—' : Math.round(r.bpm) + ' bpm'}</div><div class="d">bars ${f.bars}</div></div>
      <div class="m"><div class="k">Steady</div><div class="v">±${Math.round(r.spread * 100)} %</div><div class="d">${r.n} gaps</div></div>
      <div class="m"><div class="k">Sure</div><div class="v">${sure}</div><div class="d">${r.stops.length ? r.stops.length + (r.stops.length === 1 ? ' stop' : ' stops') + ' left out' : 'no stops'}</div></div></div>
    ${f.chart}
    <ul class="ms-say">${f.say.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>
    ${f.start ? `<div class="ms-offer"><span class="g">Start the trainer at <b>${f.start} bpm</b> (85 % of yours).${f.start < f.written ? '' : ' That is the written tempo.'}</span><button class="btn pri" data-act="mt-fuse" data-v="${f.start}">Use ${f.start}</button></div>` : ''}
    <div class="btns eq"><button class="btn" data-act="mt-back">Back</button><button class="btn" data-act="mt-fgo">Play again</button></div>`;
  }
  return `<div class="ms" data-ms="fmt">${head('Find my tempo', 'mt-back')}<p class="meta ms-sub">Bars ${f.bars} · without the click</p>${body}</div>`;
}

// the gap chart: one dot per gap, ms per written beat; hollow = left out (a stop or a slip); the dashed line is his tempo
export function gapChart(gaps, mpb, bpm) {
  if (!gaps.length) return '';
  const W = 340, H = 92, pad = 14;
  const vs = gaps.map((g) => g.v);
  const hi = Math.min(Math.max(...vs, mpb * 1.3), mpb * 2.6), lo = Math.max(Math.min(...vs, mpb * 0.8), mpb * 0.3);
  const y = (v) => H - 14 - ((Math.min(Math.max(v, lo), hi) - lo) / (hi - lo || 1)) * (H - 28);
  const step = (W - pad * 2) / Math.max(1, gaps.length - 1);
  let s = `<svg class="ms-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Milliseconds per beat of each gap, your tempo ${Math.round(bpm)} bpm"><line x1="8" x2="${W - 6}" y1="${y(mpb)}" y2="${y(mpb)}" stroke="var(--acc)" stroke-dasharray="3 3"/><text x="${W - 8}" y="12" fill="var(--acc)" font-size="10" text-anchor="end">${Math.round(bpm)} bpm</text>`;
  gaps.forEach((g, i) => { const out = g.v > 2 * mpb || g.v < 0.5 * mpb; s += `<circle cx="${pad + i * step}" cy="${y(g.v)}" r="4" fill="${out ? 'none' : 'var(--pos)'}" stroke="${out ? 'var(--dim)' : 'var(--pos)'}"/>`; });
  return s + `<text x="10" y="${H - 2}" fill="var(--dim)" font-size="10">each gap, ms per beat · hollow = a stop, left out</text></svg>`;
}

// c: { lat, latPm, chk ({ after, t } | null), canPm, guess }
export function calHub(c) {
  const r = (k, t, sub, val, again, dis) => row(t, sub, `<b class="ms-val">${val}</b><button class="btn" data-act="sg" data-x="${k}"${dis ? ' disabled' : ''}>${again ? 'Again' : 'Start'}</button>`);
  return `<div class="ms" data-ms="cal">${head('Timing calibration', 'mt-open')}<p class="meta ms-sub">Once per device and audio output. Do the steps in order; about 10 seconds each.</p>
  ${r('cal', '1. Sound delay', 'Play any key with 8 phone clicks', c.lat == null ? (c.guess ? 'guess ' + c.guess + ' ms' : '') : c.lat + ' ms', c.lat != null)}
  ${r('calpm', '2. Piano click delay', c.canPm ? 'Play any key with 8 clicks of the FP-10 metronome' : 'Needs the piano connected with piano control', c.latPm == null ? '' : c.latPm + ' ms', c.latPm != null, !c.canPm)}
  ${row('4. Piano notes', 'When the app plays on the piano (Listen, Along): the notes go out after the sound delay so they sit on the click. Piano ahead of the click: −; behind: +', `<b class="ms-val">${c.mo > 0 ? '+' : ''}${c.mo || 0} ms</b><button class="btn" data-act="sg" data-x="mo" data-v="-5" aria-label="Piano notes 5 ms earlier">−</button><button class="btn" data-act="sg" data-x="mo" data-v="5" aria-label="Piano notes 5 ms later">+</button>`)}
  ${r('calchk', '3. Check', 'Play 8 notes with the click: your average offset', c.chk ? (c.chk.after > 0 ? '+' : '') + c.chk.after + ' ms' : '', !!c.chk)}
  <p class="meta" style="margin:0">MIDI from the FP-10 reaches the app 13–18 ms after the key on average; the key's own time stamp is used. Within ±30 ms is good.</p>
  </div>`;
}
