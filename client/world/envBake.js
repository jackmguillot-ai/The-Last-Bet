// The room's light, baked in Blender (tools/blender/env.py): the bounce of
// the room's own lamps (red off the felt and the neon, warm off the wood)
// as a lightmap, and ambient occlusion (corners, under the table, behind
// every bottle), over bevelled copies of every surface that never moves.
//
// The bar is still built in code (bar.js) — that is the blueprint, and
// everything that moves, flickers or changes stays exactly as it is. Here
// the static meshes are matched by their place in the bar's traversal,
// hidden, and replaced by merged meshes (one per material) that carry the
// baked maps on a second uv. If anything doesn't line up (the bar changed
// since the bake) nothing is replaced.
import * as THREE from '../vendor/three/three.module.js';
import { hasAsset, loadAsset } from './assets.js';

// three's irradiance per unit of Cycles light pass (see env.py: Units)
const CYCLES_TO_THREE = (4 * Math.PI * Math.PI) / 9;

function objsOf(group) {
  const objs = [];
  group.traverse((o) => { if (o.isMesh || o.isLine || o.isPoints || o.isSprite) objs.push(o); });
  return objs;
}

// the exporter's material ids, rebuilt in its order
function materialIds(objs, statics) {
  const ids = new Map(), byId = {};
  const id = (m) => {
    if (!ids.has(m)) { const k = 'mat' + ids.size; ids.set(m, k); byId[k] = m; }
    return ids.get(m);
  };
  for (const ti of statics) {
    const o = objs[ti];
    if (!o || !o.isMesh) return null;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const geo = o.geometry;
    if (geo.groups && geo.groups.length && Array.isArray(o.material)) for (const gr of geo.groups) id(mats[gr.materialIndex]);
    else id(mats[0]);
  }
  return byId;
}

const sig = (m) => m.type + ':' + (m.color ? '#' + m.color.getHexString() : '');

function mergeGeo(list) {
  let n = 0, ni = 0;
  for (const m of list) { n += m.count; ni += m.index.length; }
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), uv = new Float32Array(n * 2), uv1 = new Float32Array(n * 2);
  const index = n > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let o = 0, oi = 0;
  for (const m of list) {
    pos.set(m.pos, o * 3); nrm.set(m.nrm, o * 3);
    if (m.uv0) uv.set(m.uv0, o * 2);
    uv1.set(m.uv, o * 2);
    for (let i = 0; i < m.index.length; i++) index[oi + i] = m.index[i] + o;
    o += m.count; oi += m.index.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeBoundingSphere();
  return g;
}

// returns { update(fx, lastBet), group } or null
export async function applyEnvBake(bar) {
  if (!(await hasAsset('env.lbm'))) return null;
  const { meta, meshes, maps } = await loadAsset('env');
  const g = bar.group;
  const objs = objsOf(g);
  if (objs.length !== meta.nObjs) { console.warn('env bake: the bar changed since the bake (' + objs.length + ' vs ' + meta.nObjs + ')'); return null; }
  const byId = materialIds(objs, meta.statics);
  if (!byId) { console.warn('env bake: statics do not line up'); return null; }
  for (const [k, s] of Object.entries(meta.mats || {})) {
    if (byId[k] && sig(byId[k]) !== s) { console.warn('env bake: material ' + k + ' differs', sig(byId[k]), s); return null; }
  }
  const lm = maps.lm, ao = maps.ao;
  for (const t of [lm, ao]) { t.channel = 1; t.anisotropy = 1; }
  const base = CYCLES_TO_THREE / (meta.lmScale || 1);

  // which statics get replaced: everything but the see-through and the unlit
  const keep = (m) => m.transparent || !m.isMeshStandardMaterial;
  const buckets = new Map();
  for (const m of meshes) {
    const src = byId[m.matName];
    if (!src || keep(src)) continue;
    const key = m.matName + '|' + (m.cast ? 1 : 0) + (m.recv ? 1 : 0);
    if (!buckets.has(key)) buckets.set(key, { src, cast: m.cast, recv: m.recv, list: [] });
    buckets.get(key).list.push(m);
  }
  // hide the originals whose every material is replaced
  const replaced = new Set();
  for (const ti of meta.statics) {
    const o = objs[ti];
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    if (mats.every((m) => !keep(m))) replaced.add(o);
  }
  // an original with a see-through part stays whole; its opaque part isn't doubled
  const skipSrc = new Set();
  meta.statics.forEach((ti, i) => { if (!replaced.has(objs[ti])) skipSrc.add(i); });

  const out = new THREE.Group();
  out.name = 'envBaked';
  const mats = [];
  for (const b of buckets.values()) {
    const list = b.list.filter((m) => !skipSrc.has(m.src));
    if (!list.length) continue;
    const mat = b.src.clone();
    mat.onBeforeCompile = b.src.onBeforeCompile;
    if (b.src.customProgramCacheKey) mat.customProgramCacheKey = b.src.customProgramCacheKey;
    mat.lightMap = lm;
    mat.lightMapIntensity = base;
    mat.aoMap = ao;
    mat.aoMapIntensity = 1;
    mat.needsUpdate = true;
    mats.push(mat);
    const mesh = new THREE.Mesh(mergeGeo(list), mat);
    mesh.castShadow = b.cast; mesh.receiveShadow = b.recv;
    mesh.matrixAutoUpdate = false;
    mesh.userData.envBaked = true;
    out.add(mesh);
  }
  for (const o of replaced) { o.visible = false; o.userData.envHidden = true; }
  g.add(out);
  // the meshes are in world space: the bar group sits at the origin
  out.matrix.copy(g.matrixWorld).invert();
  out.matrixAutoUpdate = false;
  return {
    group: out,
    // the bounce follows the lamp: it flickers and drops out with it, and
    // the last bet takes it down with every other light
    update(fx, lastBet = 0) {
      const k = (0.3 + 0.7 * (fx.lamp ?? 1)) * (1 - 0.86 * lastBet);
      for (const m of mats) m.lightMapIntensity = base * k;
    },
  };
}
