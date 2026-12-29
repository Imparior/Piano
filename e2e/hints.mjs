// Hint and message check (0.7.0): every prompt, hint ladder step and error text of the trainers, the Circle line, the
// rhythm verdict and the sheet at the end of a block, with a fake Web MIDI piano.
// Run: python3 -m http.server 8123 & node e2e/hints.mjs   (SHOTS=dir saves screenshots; W, H, DSF set the size)
import { createRequire } from 'module';
import { framed } from './ui.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const URL = process.env.URL || 'http://localhost:8123/';
const shots = process.env.SHOTS || '';
const W = +(process.env.W || 882), H = +(process.env.H || 795);
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
const fakeMidi = () => {
  const input = { id: 'in1', name: 'Roland FP-10', type: 'input', state: 'connected', onmidimessage: null };
  const output = { id: 'out1', name: 'Roland FP-10', type: 'output', state: 'connected', send: () => {} };
  const access = { inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  navigator.permissions.query = async () => ({ state: 'granted' });
  window.__fake = {
    on: (m, v = 80) => input.onmidimessage && input.onmidimessage({ data: [0x90, m, v], timeStamp: performance.now() }),
    off: (m) => input.onmidimessage && input.onmidimessage({ data: [0x80, m, 0], timeStamp: performance.now() }),
  };
};
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: +(process.env.DSF || 1), hasTouch: true });
await ctx.addInitScript(fakeMidi);
await ctx.addInitScript(() => { if (!localStorage.getItem('piano.settings')) localStorage.setItem('piano.settings', JSON.stringify({ theme: 'graphite', round: 10, song: { lview: 'tl', cview: 'blank', view: 'tl', sv: 1 } })); }); // 0.26.0: the song part checks the Timeline view (staff: e2e/staff.mjs)
const page = framed(await ctx.newPage());
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const sleep = (ms) => page.waitForTimeout(ms);
await page.goto(URL);
await sleep(500);
const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}-${W}.png` }); };
const on = (ms) => page.evaluate((a) => [].concat(a).forEach((m) => __fake.on(m)), ms);
const off = (ms) => page.evaluate((a) => [].concat(a).forEach((m) => __fake.off(m)), ms);
const tap = async (ms, hold = 60) => { await on(ms); await sleep(hold); await off(ms); await sleep(40); };
const text = (id) => page.evaluate((i) => document.getElementById(i).textContent.replace(/ /g, ' ').trim(), id);
const keys = () => page.evaluate(() => { const o = {}; document.querySelectorAll('#kbw rect[data-m]').forEach((r) => { const c = r.getAttribute('class').split(' ')[1]; if (c) o[r.dataset.m] = c; }); return o; });
const labels = () => page.evaluate(() => { const o = {}; document.querySelectorAll('#kbw rect[data-m]').forEach((r) => { const t = r.parentNode.querySelectorAll('text:not(.fn)'); }); const k = window.__piano.kb(); return [...k.svg.querySelectorAll('text:not(.fn)')].map((t) => t.textContent).filter(Boolean); });
const count = async (cls) => Object.values(await keys()).filter((c) => c === cls).length;
const hint = async () => { await page.click('#hintBtn'); await sleep(120); };
const step = () => page.evaluate(() => { const S = window.__piano.state(), R = S.round; return { step: R.m.step, si: R.m.stepIndex, hs: R.hs, key: R.task.key, errs: R.errs, done: R.done }; });
// a one-key round, first task of the given item; for intervals root = wanted nominal first key (task regenerated until it matches)
const task = async (key, root) => {
  await page.evaluate(([key, root]) => {
    const P = window.__piano, S = P.state();
    P.startRound('again', [key, key, key]);
    const R = S.round;
    let t, n = 0;
    do { t = P.E.makeTask(key, P.cfg()); n++; } while (root != null && t.steps[0].disp[0] !== root && n < 800);
    R.task = t; R.m.startTask(t, []); R.hint = 0; R.hs = 0; R.errs = 0; R.fb = ''; R.fbc = ''; R.had = 0; R.done = false; R.flat = /♭/.test((t.tones || '') + (t.answer || ''));
    P.fitKb(t); P.paintTrain();
  }, [key, root]);
  await sleep(150);
};
const kbRange = () => page.evaluate(() => [window.__piano.kb().lo, window.__piano.kb().hi]);
const fb = () => text('tf');

// ---------- Notes: the hint ladder is words, letters, key; only the answer is orange
await page.evaluate(() => (location.hash = '#/practice'));
await sleep(200);
await task('note:7');
ok((await text('ts')) === 'white key · any octave', 'note: prompt');
await hint();
let k = await keys();
ok((await fb()) === 'Hint 1 · G sits between the 1st and 2nd of the three black keys.', 'note Hint 1 text: ' + (await fb()));
ok((await count('grp')) === 3 && (await count('tgt')) === 0 && (await text('hintBtn')) === 'Hint · 1/3', 'Hint 1 outlines the three black keys, nothing is orange: ' + JSON.stringify(k));
await shot('note-h1');
await hint();
ok((await fb()) === 'Hint 2 · Letters are on the white keys. Any G counts.' && (await count('tgt')) === 0, 'note Hint 2 text, still no orange: ' + (await fb()));
const lb = await labels();
ok(['A', 'B', 'D', 'E', 'F', 'G'].every((l) => lb.includes(l)) && lb.some((l) => /^C\d$/.test(l)), 'Hint 2 puts letters on the white keys: ' + lb.slice(0, 10).join(' '));
await shot('note-h2');
await hint();
ok((await fb()) === 'Hint 3 · Here is a G. Any G on the keyboard counts.' && (await count('tgt')) === 1, 'note Hint 3: one orange key, the answer');
await shot('note-h3');
await task('note:1');
await hint();
ok((await fb()) === 'Hint 1 · C♯ / D♭ is the 1st of the two black keys.' && (await count('grp')) === 2, 'black key: landmark text and two outlined keys: ' + (await fb()));
// wrong keys say which way and how far, in white keys
await task('note:7');
await tap(64);
ok((await fb()) === 'That is E. G is 2 white keys to the right.', 'wrong white key, near: ' + (await fb()));
await tap(66);
ok((await fb()) === 'That is F♯ (black key). G is the white key just to the right.', 'wrong black key: ' + (await fb()));
await task('note:7');
await tap(48);
ok(/^That is C\. G is (more than an octave|\d white keys?) to the (left|right)\.$/.test(await fb()), 'wrong key, far: ' + (await fb()));
await task('note:7');
await tap(55);
ok((await text('tf')).startsWith('Correct'), 'G in another octave is right');
// exact octave
await task('pitch:55');
await tap(67);
ok((await fb()) === 'Right note, wrong octave. G3 is one octave to the left.', 'exact: right letter, wrong octave: ' + (await fb()));
await task('pitch:55'); await hint();
ok(/^Hint 1 · G sits between the 1st and 2nd of the three black keys\. You need octave 3: it starts at the key labelled C3\.$/.test(await fb()), 'exact Hint 1: ' + (await fb()));
await task('staff:67');
await tap(65);
ok(/^That is F4\. The note is 1 white key to the right\.$/.test(await fb()), 'staff: ' + (await fb()));

// ---------- Intervals
await task('int:-2', 67);
ok((await text('ts')) === 'Start on any G · then 2 semitones down (count black keys too)', 'interval step 1 line: ' + (await text('ts')));
k = await keys();
ok(k[67] === 'root', 'the start key is marked "root" (light, orange frame): ' + JSON.stringify(k));
ok((await labels()).includes('G4'), 'and labelled with its octave');
await tap(53);
ok((await fb()) === 'That is F3. First find a G: it sits between the 1st and 2nd of the three black keys.', 'step 1, wrong key: ' + (await fb()));
await hint();
ok((await fb()) === 'Hint 1 · G sits between the 1st and 2nd of the three black keys.' && (await count('tgt')) === 0, 'step 1 Hint 1: ' + (await fb()));
await shot('int-step1-h1');
await tap(55); // G3: another octave, accepted
ok((await text('ts')) === 'You played G3 · now 2 semitones down' && (await step()).si === 1, 'G3 is accepted as the first note: ' + (await text('ts')));
ok((await step()).hs === 0 && (await text('hintBtn')) === 'Hint', 'a new step starts the ladder again');
k = await keys();
ok(k[55] === 'root', 'the key you pressed is the marked one');
await tap(60);
ok((await fb()) === 'That is C4. Your second note is 4 white keys to the left.', 'step 2, wrong key: ' + (await fb()));
await hint();
ok((await fb()) === 'Hint 1 · A 2nd is 2 letters down: count the first note as 1, G 1 · F 2. Press G and F (the very next letter). Major 2nd = 2 semitones.', 'step 2 Hint 1: ' + (await fb()));
await hint();
k = await keys();
ok((await fb()) === 'Hint 2 · Count to the left from G3, black keys too: 1, 2.' && k[54] === 'cnt' && k[53] === 'cnt' && (await count('tgt')) === 0, 'step 2 Hint 2: the keys are counted 1, 2 from the pressed G3: ' + JSON.stringify(k));
await shot('int-step2-h2');
await hint();
ok((await fb()) === 'Hint 3 · Here is F3.' && (await count('tgt')) === 1, 'step 2 Hint 3: ' + (await fb()));
await tap(67);
ok(/^That is G4\./.test(await fb()), 'step 2, the G4 shown at the start does not count any more: ' + (await fb()));
await tap(53);
ok((await text('ts')) === 'Now both together: G3 + F3', 'step 3 line: ' + (await text('ts')));
k = await keys();
ok(k[55] === 'tgt' && k[53] === 'tgt', 'step 3 lights both keys');
await tap([52, 54]);
ok((await fb()) === 'That is E3 + F♯3. Press the two lit keys, G3 and F3, at the same time.', 'step 3, wrong keys named: ' + (await fb()));
await shot('int-step3-wrong');
await tap([55, 53]);
ok((await text('ts')) === 'Major 2nd = 2 semitones', 'done: the interval in semitones: ' + (await text('ts')));
// rules for every interval
const rules = { 'int:+1': /^Hint 1 · The very next key to the right, black or white: 1 semitone\.$/, 'int:+3': /^Hint 1 · A 3rd is 3 letters: count the first note as 1, \w 1 · \w 2 · \w 3\. Press \w and \w\. \w is counted, not pressed\. Minor 3rd = 3 semitones\.$/, 'int:+7': /^Hint 1 · A 5th is 5 letters: count the first note as 1, (\w \d · ){4}\w 5\. Press \w and \w\. The letters between are counted, not pressed\. Perfect 5th = 7 semitones\.$/, 'int:-5': /^Hint 1 · A 4th is 4 letters down: /, 'int:+6': /halfway to the octave/, 'int:+12': /^Hint 1 · The same letter, 12 semitones away/ };
for (const [key, re] of Object.entries(rules)) {
  await task(key);
  const root = (await step()).step.disp[0];
  await tap(root);
  await hint();
  ok(re.test(await fb()), key + ' rule: ' + (await fb()));
}

// ---------- Chords
await task('chord:minor:A');
await tap([57, 60]);
await sleep(1100);
ok((await fb()) === 'Keep the keys down: all notes of the chord must sound together.', 'two keys let go before the third: ' + (await fb()));
await task('chord:minor:A');
await on([57, 60]);
await sleep(1200);
ok((await fb()) === '2 of 3 keys: A and C. Am has one more note. Keep them down and add it.', 'two of three keys held for a second: ' + (await fb()));
await shot('chord-partial');
await on(64);
await sleep(100);
ok((await fb()).startsWith('Correct'), 'the third key completes it');
await off([57, 60, 64]);
await task('chord:dom7:G');
await on([55, 59, 62]);
await sleep(1200);
ok((await fb()) === '3 of 4 keys. G7 has four notes: add one more.', 'seven chord, 3 of 4: ' + (await fb()));
await off([55, 59, 62]);
await task('chord:major:C');
await tap(60, 40);
await sleep(100);
ok((await fb()) === 'Keep the keys down: all notes of the chord must sound together.', 'a key let go before the chord is complete: ' + (await fb()));
await task('chord:minor:A');
await tap(67);
ok((await fb()) === 'G is not in Am', 'first miss: ' + (await fb()));
await on(60);
await sleep(80);
await off(60);
await task('chord:minor:A');
await tap(67); await tap(66);
ok((await fb()) === 'F♯ is not in Am · Am is A – C – E (counts as a hint)', 'second miss names the tones and counts as a hint: ' + (await fb()));
await task('chord:minor:A');
await tap(67);
await on(57); await sleep(80);
ok((await fb()) === '' || (await fb()) === 'G is not in Am', 'old message stays while a wrong key is held or is gone');
await off(57);
await tap(57, 40);
await sleep(100);
await task('chord:minor:A');
await tap(67);
await off(67);
await on([57]);
await sleep(100);
ok(!/not in/.test(await fb()), 'the old error goes with the first good key: "' + (await fb()) + '"');
await off(57);
await task('chord:major:E♭');
await tap([63, 65]);
ok((await fb()) === 'F is not in E♭', 'E♭: wrong key named by the chord spelling: ' + (await fb()));
await tap([63, 68]);
ok((await fb()) === 'A♭ is not in E♭ · E♭ is E♭ – G – B♭ (counts as a hint)', 'E♭ major second miss: ' + (await fb()));
await on([63, 67]);
await sleep(100);
ok((await labels()).includes('E♭') && !(await labels()).includes('D♯'), 'keys are labelled E♭, not D♯: ' + (await labels()).join(' '));
await off([63, 67]);
await task('chord:minor:A'); await hint(); await hint();
ok((await fb()) === 'Hint 2 · Letters are on the white keys. Any octave, any order.' && (await count('tgt')) === 0, 'chord Hint 2');
await hint();
ok((await fb()) === 'Hint 3 · The keys of Am are lit.' && (await count('tgt')) === 3, 'chord Hint 3: three keys lit');
await task('chord:minor:A'); await hint();
ok((await fb()) === 'Hint 1 · A – C – E: press them all together, any octave.', 'chord Hint 1');
// listen and skip
await task('note:7');
await page.click('[data-act=listen]');
await sleep(150);
ok((await fb()) === 'Listen counts as a hint for this task.', 'Listen text: ' + (await fb()));
// progression in root position (no inversions for now: it showed F as C F A and G7 as B D F G)
await task('prog:C');
await hint();
ok((await fb()) === 'Hint 1 · C E G → F A C → C E G → G B D F → C E G · every chord from its root', 'progression Hint 1: ' + (await fb()));
await hint(); await hint();
k = await keys();
ok([60, 64, 67].every((m) => k[m] === 'tgt'), 'progression Hint 3 lights C E G');

// ---------- Free play spelling
await page.evaluate(() => (location.hash = '#/play'));
await sleep(250);
await on([63, 67, 70]);
await sleep(150);
ok((await text('ph')) === 'E♭4G4B♭4' && /^E♭/.test(await text('pc')), 'free play: E♭ G B♭ and not D♯ A♯: ' + (await text('ph')) + ' / ' + (await text('pc')));
await off([63, 67, 70]);

// ---------- Songs
await page.evaluate(() => { const P = window.__piano; P.openSong('shchedryk', 0, 'R'); });
await sleep(500);
ok((await text('sfb')) === 'Start with the copper note. It waits for you.', 'first key is black, the line does not name it (0.44.0): ' + (await text('sfb')));
await page.evaluate(() => window.__piano.eyeHold()); // fingers on the keys and the legend come with the eye
await sleep(80);
ok(/1 is the thumb, 5 the little finger/.test(await page.textContent('#fsetup .frow:has([data-x=fingers])')), 'the finger legend stands at its switch (0.103.0)');
const fin = await page.evaluate(() => [...window.__piano.kb().svg.querySelectorAll('text.fn')].filter((t) => t.getAttribute('visibility') === 'visible').map((t) => t.textContent));
ok(fin.length >= 1, 'a finger number sits on the lit key, the letter stays: ' + fin.join(',') + ' / ' + (await labels()).join(' '));
await shot('song-fingers');
await page.evaluate(() => window.__piano.eyeRelease());
ok((await page.textContent('#phMeta')).includes('right hand'), 'the plate names the hand of the phrase');
await page.evaluate(() => { const P = window.__piano; P.setRange(2, 3); });
await sleep(200);
ok((await text('phName')) === 'Bar 3', 'one bar is "Bar 3", not "Bars 3–3": ' + (await text('phName')));
// hidden hints: the note is named after the second miss
await page.evaluate(() => { const P = window.__piano; P.cfg().song.hide = true; P.openSong('ode', 0, 'R'); P.cfg().song.hide = true; P.paintSong(); });
await sleep(300);
ok((await text('sfb')) === 'Start with the copper note. It waits for you.', 'start line without a name: ' + (await text('sfb')));
await tap(62); // wrong D4, E4 expected
await sleep(60);
// 0.40.3: the run moves on after a wrong key; 0.44.0: the line says how far the key was, never which note it was or comes next
ok((await text('sfb')) === 'Wrong key, one step too low. Play on, the copper note is next.', 'mistake: how far, never the wanted note (0.44.0): ' + (await text('sfb')));
// ladder label
await page.evaluate(() => { const P = window.__piano; P.cfg().song.hide = false; P.openSong('ode', 0, 'B'); });
await sleep(300);
ok(/Learn 0\/2.*Recall 0\/2.*Rhythm 60 % · 0\/2.*Performance/.test(await text('path')), 'path chips name the four modes: ' + (await text('path')));
// Rhythm: idle line, verdict
await page.evaluate(() => { const P = window.__piano; P.cfg().song.mode = 'rhythm'; P.show('song'); });
await sleep(300);
ok(/^Rhythm does not wait for you\. Learn the notes first/.test(await text('sfb')), 'Rhythm before Notes: the screen says it does not wait: ' + (await text('sfb')));
await shot('song-rhythm-idle');

// Viktor's case: phrase 4, both hands, Rhythm at 30 %, played at his own pace instead of following the line
await page.evaluate(() => { const P = window.__piano; P.cfg().song.mode = 'rhythm'; P.cfg().song.metro = false; P.cfg().song.tempo.shchedryk = 30; P.openSong('shchedryk', 3, 'B'); });
await sleep(400);
await page.click('[data-act=song-start]');
await sleep(300);
ok(await page.evaluate(() => window.__piano.state().sp.rs === 'wait'), 'Start arms the run: no count-in, the line waits for the first note');
// the first note starts the line (no count-in), then he plays at his own pace
await tap(await page.evaluate(() => { const n = window.__piano.state().sp.notes, t = Math.min(...n.map((x) => x.t)); return n.filter((x) => x.t === t).map((x) => x.m); }), 50);
await sleep(350);
for (let i = 0; i < 16; i++) { await tap([74 + (i % 2 ? -2 : 0)], 50); await sleep(350); }
await sleep(24000);
const verdict = await text('sfb');
ok(/^\d+ of \d+ notes off, \d+ extra keys?\. Fix bar 1[3-6]: /.test(verdict) && /The line does not wait/.test(verdict), 'Rhythm verdict is one line + one bar + one tip: ' + verdict);
ok(verdict.length < 330 && !/\+\d+ more/.test(verdict), 'and it is short');
await shot('song-rhythm-verdict');
const loopBtn = await text('sumBtns');
ok(/Loop bar 1[3-6]/.test(loopBtn), 'the Loop button points at the same bar: ' + loopBtn);
// slow line (30 % of Shchedryk = 36 bpm): the click stays on with the metronome switch off; a range change resets the clean counters together with the runs
ok(await page.evaluate(() => window.__piano.state().sp.click.always === true && window.__piano.cfg().song.metro === false), 'Rhythm below 60 bpm clicks even with the metronome off');
ok(!/Turn the metronome on/.test(verdict), 'and the tip does not tell you to turn it on');
await page.evaluate(() => { const P = window.__piano, sp = P.state().sp; sp.cleans = 3; sp.evens = 2; sp.evenRow = 1; P.setRange(sp.from, sp.to); });
ok(await page.evaluate(() => { const sp = window.__piano.state().sp; return sp.runs === 0 && sp.cleans === 0 && sp.evens === 0 && sp.evenRow === 0; }), 'a new range starts runs, clean and even counters from zero together');
// ---------- block time is a guide (0.26.0, was Time is up with +2 / +5 min): nothing stops when the minutes are up
await page.evaluate(() => (location.hash = '#/home'));
await sleep(250);
await page.evaluate(() => { const P = window.__piano; P.sesStart(); });
await sleep(500);
const first = await page.evaluate(() => window.__piano.state().ses.blocks[0].title);
await page.evaluate(() => { window.__piano.state().ses.bEnd = performance.now() - 1; });
await sleep(1500);
ok((await text('sheet')) === '' && /^\+0:0\d$/.test(await page.textContent('#sesT')) && await page.evaluate(() => document.getElementById('sesNext').classList.contains('ring')), 'time is up: no sheet, the clock counts over, Next lights up: ' + (await page.textContent('#sesT')));
// the round ends: the sheet says the planned minutes are done
await page.evaluate(() => window.__piano.sesBlockDone(false, 'time'));
await sleep(400);
const sheet = await text('sheet');
ok(/^Planned \d+ min · done/i.test(sheet) && /Keep going/.test(sheet) && !/\+2 min|\+5 min/.test(sheet) && /End session/.test(sheet) && /Next: /.test(sheet), 'sheet: ' + sheet);
await shot('sheet-planned-done');
await page.click('[data-act=ses-more]');
await sleep(400);
ok((await text('sheet')) === '' && (await page.evaluate(() => window.__piano.state().ses.block)) === 0, 'Keep going: the same block goes on (' + first + ')');
// strip: the hand of the screen, the plan in brackets (the piece block)
const pi = await page.evaluate(() => window.__piano.state().ses.blocks.findIndex((b) => b.part === 'piece'));
await page.evaluate((i) => window.__piano.sesGo(i), pi);
await sleep(400);
const hs = await page.evaluate(() => window.__piano.state().sp.hands);
await page.click(`[data-act=song-hands][data-v=${hs === 'L' ? 'R' : 'L'}]`);
await sleep(300);
const r2 = await page.evaluate(() => document.querySelector('.ses2 .r2').textContent);
ok(/now (left|right) hand \(plan: /i.test(r2), 'strip names the hand on the screen: ' + r2);
ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
