// The play frame (0.103.0) keeps the bars and the switches in two plates: "Bars 21–24" (#phBtn) at the left and Options
// (#setupBtn) at the right; the numbers of a try are behind Details (#rsShow). framed(page) makes click / tap / fill /
// selectOption do what a person does: open the plate that holds the control, and close a plate that lies over it.
// Nothing is forced: every click is still a real one on a visible control.
const PLATE = { frange: '#phBtn', fsetup: '#setupBtn' };

const where = (el) => {
  const pl = el.closest('.fplate'), rs = el.closest('.rsheet'), o = document.querySelector('.fplate.open'), r = document.querySelector('.rsheet:not(.min)');
  return { in: pl ? pl.id : rs ? 'rsheet' : '', open: o ? o.id : '', res: !!r, sheet: !!el.closest('.sheetbg'), frame: !!document.querySelector('.songsc.frame') };
};

export async function shut(page) { // closes what lies over the notes
  for (const s of ['.fplate.open .fshead .ib', '.rsheet:not(.min) .rshide']) {
    const x = page.locator(s);
    if (await x.count()) { await x.first().evaluate((b) => b.click()); await page.waitForTimeout(260); }
  }
}

export async function reach(page, loc) {
  // the bar map is drawn only while its plate is open
  if (!(await loc.count())) { if (/#stripw/.test(String(loc)) && (await page.locator('#phBtn').count())) { await shut(page); await page.locator('#phBtn').evaluate((b) => b.click()); await page.waitForTimeout(260); } return; }
  const w = await loc.first().evaluate(where).catch(() => null);
  if (!w || !w.frame || w.sheet) return;
  const open = w.res ? 'rsheet' : w.open;
  if (w.in === open || (!w.in && !open)) return;
  if (open) await shut(page);
  if (w.in === 'rsheet') { const d = page.locator('#rsShow:visible'); if (await d.count()) await d.evaluate((b) => b.click()); }
  else if (w.in) await page.locator(PLATE[w.in]).evaluate((b) => b.click());
  if (w.in) await page.waitForTimeout(260);
}

const done = new WeakSet();
export function framed(page) {
  const L = Object.getPrototypeOf(page.locator('body'));
  if (!done.has(L)) {
    done.add(L);
    for (const k of ['click', 'tap', 'fill', 'selectOption', 'dispatchEvent']) {
      const was = L[k];
      L[k] = async function (...a) { await reach(this.page(), this); return was.apply(this, a); };
    }
  }
  for (const k of ['click', 'tap', 'fill', 'selectOption', 'dispatchEvent']) page[k] = (sel, ...a) => page.locator(sel).first()[k](...a);
  return page;
}

// Learn's two stages live in Options as "Just trying" (on = Explore: the tries do not count); Rhythm and Perform are tabs
export const stageOf = (page) => page.evaluate(() => {
  const on = document.querySelector('#modeSeg [aria-pressed=true]'), x = document.getElementById('axExplore');
  if (!on) return '';
  if (on.id === 'axFlow') return 'Flow';
  if (on.id !== 'axLearn') return 'Perform';
  return x && x.getAttribute('aria-checked') === 'true' ? 'Explore' : 'Practice';
});
export async function counts(page, yes = true) { // his pick: the tries count (yes) or he is just trying
  if (!(await page.locator('#axExplore').count()) || (await stageOf(page)) === (yes ? 'Practice' : 'Explore')) return;
  await page.click('#axExplore');
  await page.waitForTimeout(150);
  await shut(page);
}

// Tempo and click: the number in the dock opens the sheet, there the tempo is typed
export async function tempoSheet(page, open = true) {
  if ((await page.locator('[data-ms=metro]').count() > 0) === open) return;
  await (open ? page.locator('#tpb') : page.locator('.sheetbg [data-act=sheet][data-v=""]').last()).click();
  await page.waitForTimeout(250);
}
export async function typeBpm(page, v) {
  await tempoSheet(page);
  await page.fill('#mtBpm', String(v)); await page.press('#mtBpm', 'Enter'); await page.waitForTimeout(120);
  await tempoSheet(page, false);
}

// After a clean try (or a cut) the lesson goes on by itself in 3 s; a tap on the copper button goes now (0.104.0)
export async function onward(page) {
  const b = page.locator('#gdNext');
  if (await b.waitFor({ state: 'visible', timeout: 1500 }).then(() => true, () => false)) await b.evaluate((x) => x.click());
  await page.waitForTimeout(500);
}

// The plan of the running lesson (a tap on its title), as text; closed again
export async function planText(page) {
  await page.locator('#lhead .ltt').evaluate((b) => b.click());
  await page.waitForTimeout(300);
  const t = await page.locator('#lesPlan').evaluate((e) => e.innerText.replace(/\s+/g, ' ')).catch(() => '');
  await page.locator('#sheet [aria-label=Close]').evaluate((b) => b.click()).catch(() => {});
  await page.waitForTimeout(300);
  return t;
}

// Drills (0.106.0): one list of drills; picking a row shows it with Start and its settings (a page of its own on a phone)
export async function drill(page, id) {
  const row = page.locator(`[data-act="drill"][data-v="${id}"]`);
  await page.locator('.dpage').first().waitFor(); // the hash may still be on its way to Drills
  if (!(await row.isVisible())) await page.locator('.dback:visible').click();
  await row.click();
}

// Songs (new look): a list on the left, the picked song on the right; a phone shows one at a time.
export async function pickSong(page, id) {
  const row = page.locator(`[data-act=sg][data-x=pick][data-v="${id}"]`);
  await page.waitForSelector('[data-x=pick]', { state: 'attached' });
  if (!(await row.isVisible())) await page.click('[data-x=sgback]');
  await row.click();
}
export async function openSong(page, id) { await pickSong(page, id); await page.click(`[data-act=song-open][data-id="${id}"]`); }
export async function songMore(page, id) { await pickSong(page, id); await page.click('[data-v=songmore]'); }
// the lesson plan (length, kind, what would come) of a piece
export async function planSong(page, id) { await songMore(page, id); await page.click(`#sheet [data-act=gd][data-x=open][data-v="${id}"]`); }

// Progress (new look): Back up, Restore, Export and Answers live in its ⋯.
export async function progMore(page, what) {
  if (await page.$('#sheet [aria-label=Close]')) await page.click('#sheet [aria-label=Close]');
  await page.click('[data-v=progmore]');
  await page.click(what === 'export-stats' ? '#sheet [data-act=export-stats]' : `#sheet [data-act=sheet][data-v=${what}]`);
}
