// The Flow analysis of stored tries off the main thread (0.79.0, flowhist.js): one long try costs tens of ms, more than
// a frame. In: { n, songs: [[id, song | null]], rows }. Out: { n, out: [record] }. Songs stay here once sent.
import { flowRec } from '../engine/flowstats.js';

const songs = new Map();

self.onmessage = (ev) => {
  const { n, songs: add, rows } = ev.data;
  for (const [id, s] of add || []) songs.set(id, s);
  self.postMessage({ n, out: rows.map((e) => { try { return flowRec(e, songs.get(e.song)); } catch (_) { return null; } }) });
};
