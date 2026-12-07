// Build worker: sculpts and meshes characters and props off the main thread
// and hands back plain typed arrays (transferred, not copied).
import { buildCharacter } from './anatomy.js';
import { meshSculpt, runNow } from './sculpt.js';
import { PROPS } from './props3d.js';

function transfers(obj, out = []) {
  if (!obj || typeof obj !== 'object') return out;
  if (ArrayBuffer.isView(obj)) { if (!out.includes(obj.buffer)) out.push(obj.buffer); return out; }
  for (const k in obj) transfers(obj[k], out);
  return out;
}

self.onmessage = (e) => {
  const { job, kind, id, look, q, name } = e.data;
  try {
    let result;
    if (kind === 'character') result = runNow(buildCharacter(id, look, q));
    else {
      const p = PROPS[name]();
      result = runNow(meshSculpt(p.sc, p.min, p.max, p.h));
    }
    self.postMessage({ job, ok: true, result }, transfers(result));
  } catch (err) {
    self.postMessage({ job, ok: false, error: String(err && err.stack || err) });
  }
};
