// Tileable surface sets made in Blender (tools/blender/surfaces.py): worn
// leather, tarnished brass, crushed velvet, lacquered wood, pitted iron.
// For pieces the game builds in code because they move (the briefcase and
// its locks, the card shoe): applySurface() gives an existing material the
// set's albedo, relief and roughness/metalness, tinted so that on average
// it keeps the colour, roughness and metalness it had: the same look, with
// the wear and grain of a real thing.
import * as THREE from '../vendor/three/three.module.js';
import { hasAsset, loadTexture } from './assets.js';

const sets = new Map();

function meanOf(img, ch) {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const x = c.getContext('2d');
  x.drawImage(img, 0, 0, 16, 16);
  const d = x.getImageData(0, 0, 16, 16).data;
  const s = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) s[k] += d[i + k] / 255;
  return s.map((v) => v / 256)[ch === undefined ? 0 : ch];
}
const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

function loadSet(name) {
  if (sets.has(name)) return sets.get(name);
  const p = (async () => {
    if (!(await hasAsset('surf_' + name + '_a.webp'))) return null;
    const [a, n, m] = await Promise.all(['a', 'n', 'm'].map((k) => loadTexture('surf_' + name + '_' + k + '.webp', k === 'a')));
    for (const t of [a, n, m]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.flipY = false; }
    let mean = [0.2, 0.2, 0.2], rough = 0.5, metal = 0.5;
    if (typeof document !== 'undefined') {
      mean = [0, 1, 2].map((k) => lin(meanOf(a.image, k)));
      rough = meanOf(m.image, 1); metal = meanOf(m.image, 2);
    }
    return { a, n, m, mean, rough, metal };
  })().catch((e) => { console.warn('surface', name, e); return null; });
  sets.set(name, p);
  return p;
}

// give `mat` the set; `repeat` tiles per uv unit; `relief` scales the normal map
export function applySurface(mat, name, { repeat = 1, relief = 1 } = {}) {
  const base = { color: mat.color.clone(), roughness: mat.roughness, metalness: mat.metalness };
  return loadSet(name).then((s) => {
    if (!s) return;
    const tex = (t) => { const c = t.clone(); c.repeat.set(repeat, repeat); c.needsUpdate = true; return c; };
    mat.map = tex(s.a);
    mat.normalMap = tex(s.n);
    mat.normalScale = new THREE.Vector2(relief, -relief);
    mat.roughnessMap = mat.metalnessMap = tex(s.m);
    // keep the old average: the set brings the variation, not a new colour
    mat.color.setRGB(...[base.color.r, base.color.g, base.color.b].map((c, i) => Math.min(4, c / Math.max(0.02, s.mean[i]))));
    mat.roughness = Math.min(1 / Math.max(0.05, s.rough), base.roughness / Math.max(0.05, s.rough));
    mat.metalness = base.metalness > 0.05 ? Math.min(1, base.metalness / Math.max(0.1, s.metal)) : 0;
    mat.needsUpdate = true;
  });
}

// ExtrudeGeometry's uvs run in metres: scale them to one tile per `tile` metres
export function uvPerMetre(geo, tile) {
  const uv = geo.attributes.uv;
  if (!uv) return geo;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / tile, uv.getY(i) / tile);
  uv.needsUpdate = true;
  return geo;
}
