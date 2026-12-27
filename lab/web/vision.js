// Loads the C++ detector and tracker compiled to WebAssembly.
import code from './vision-wasm.js';
export const KIND = ['pass', 'stopped', 'person'], LABEL = ['unknown', 'person', 'vehicle'];
export async function loadVision(w, h, calib) {
  const bytes = Uint8Array.from(atob(code), c => c.charCodeAt(0));
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const x = instance.exports, ptr = x.init(w, h), size = w * h * 3 / 2;
  new Float64Array(x.memory.buffer, x.calib_ptr(), 16).set(calib.flat());
  if (!x.calibrate()) throw Error('bad calibration');
  return {
    frame: () => new Uint8Array(x.memory.buffer, ptr, size),   // memory can grow, so never cache this
    crc: () => x.crc() >>> 0,
    reset: () => x.reset(),
    process(t) {
      const o = x.process(t), a = new Float64Array(x.memory.buffer, o, 1 + 64 * 9 + 1 + 64 * 5), n = a[0], tracks = [], events = [];
      for (let i = 0; i < n; i++) { const b = 1 + i * 9; tracks.push({ id: a[b], x: a[b + 1], y: a[b + 2], w: a[b + 3], h: a[b + 4], label: LABEL[a[b + 5]], speed: a[b + 6], stopped: !!a[b + 7] }); }
      for (let i = 0, m = a[1 + n * 9]; i < m; i++) { const b = 2 + n * 9 + i * 5; events.push({ kind: KIND[a[b]], id: a[b + 1], label: LABEL[a[b + 2]], speed: a[b + 3], dir: a[b + 4] }); }
      return { tracks, events };
    },
  };
}
