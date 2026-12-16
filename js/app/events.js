// js/app/events.js: Document-level click, change and input dispatch.. Split out of js/app.js (0.60.1), no behaviour change.
import { S, cfg, getPath, saveCfg, setPath } from './store.js';
import { show } from './screens.js';
import { rhythmStart, tempoShow } from './rhythmmode.js';
import { armed, running } from './songcore.js';
import { startRun } from './songrun.js';
import { metro, metroOn } from './listen.js';
import { paintSong } from './songpaint.js';

/* ---------- actions ---------- */
export function setCfg(path, raw) {
  const cur = getPath(cfg, path);
  setPath(cfg, path, typeof cur === 'number' ? +raw : raw);
  saveCfg();
  show(S.screen);
}

// After the slider, a typed bpm or − / +: save, show both numbers, and a running or armed run takes the new tempo.
export function tempoChanged() {
  saveCfg();
  tempoShow(S.sp.song);
  S.sp.rclean = 0;
  if (running(S.sp)) startRun(); // a Rhythm run has one tempo from start to end
  else if (armed(S.sp) && (S.sp.pm || S.sp.gr)) rhythmStart(); // the click (or the piano's metronome) runs before the first note: new tempo
  if (metroOn()) metro(true);
  paintSong();
}
