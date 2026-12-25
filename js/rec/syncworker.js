// Finds the offset between sound and keys off the main thread: seconds of work for a full piece.
// In: { n, pcm (Float32Array, mono), sr, on: [key times in s] }. Out: { n, y } (y = null: it broke).
import { flux, sync } from '../mic/analyze.js';

self.onmessage = (e) => {
  const { n, pcm, sr, on } = e.data;
  let y = null;
  try { y = sync(flux(pcm, sr), on); } catch (_) { /* said by the caller */ }
  self.postMessage({ n, y });
};
