// Assets built in Blender (tools/blender/*.py): a gzipped .lbm (meshes with
// uv, skin weights and the old sculptor's colour/material attributes) and
// WebP maps (albedo, normal, roughness/sheen/subsurface/AO). In the
// single-file build they are inlined as base64 in window.__LB_ASSETS; in
// development they are fetched from client/assets/.
import * as THREE from '../vendor/three/three.module.js';

const BASE = new URL('../assets/', import.meta.url);
const inline = () => (typeof window !== 'undefined' && window.__LB_ASSETS) || null;
// which assets exist (filled by the build, or by assets/index.json in dev)
let index = null;
const cache = new Map();

function b64ToBytes(s) {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function bytes(name) {
  const inl = inline();
  if (inl && inl[name]) return b64ToBytes(inl[name]);
  const r = await fetch(new URL(name, BASE));
  if (!r.ok) throw new Error('asset ' + name + ' ' + r.status);
  return new Uint8Array(await r.arrayBuffer());
}

async function gunzip(u8) {
  if (typeof DecompressionStream === 'undefined') throw new Error('no DecompressionStream');
  const ds = new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(ds).arrayBuffer());
}

export function assetIndex() {
  if (index) return index;
  index = (async () => {
    const inl = inline();
    if (inl) return new Set(Object.keys(inl));
    try {
      const r = await fetch(new URL('index.json', BASE));
      return new Set(r.ok ? await r.json() : []);
    } catch { return new Set(); }
  })();
  return index;
}

export async function hasAsset(name) { return (await assetIndex()).has(name); }

// .lbm -> { meta, meshes: [{ name, count, pos, nrm, uv, skin, weight, col, mat, index, ... }] }
export function parseLBM(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const magic = String.fromCharCode(u8[0], u8[1], u8[2], u8[3]);
  if (magic !== 'LBM1') throw new Error('not an LBM file');
  const jl = dv.getUint32(4, true);
  const meta = JSON.parse(new TextDecoder().decode(u8.subarray(8, 8 + jl)));
  const base = 8 + jl;
  const view = (d, T) => { const [o, len] = d; const b = u8.slice(base + o, base + o + len); return new T(b.buffer, 0, len / T.BYTES_PER_ELEMENT); };
  const meshes = meta.meshes.map((d) => {
    const n = d.count;
    const m = { ...d };
    const q = view(d.pos, Uint16Array);
    const [lo, span] = d.posBox;
    m.pos = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) m.pos[i] = lo[i % 3] + (q[i] / 65535) * span[i % 3];
    const nq = view(d.nrm, Int8Array);
    m.nrm = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) m.nrm[i] = nq[i] / 127;
    if (d.uv0) m.uv0 = view(d.uv0, Float32Array);
    if (d.uv) { const u = view(d.uv, Uint16Array); m.uv = new Float32Array(n * 2); for (let i = 0; i < n * 2; i++) m.uv[i] = u[i] / 65535; }
    if (d.skin) { m.skin = new Uint16Array(view(d.skin, Uint8Array)); const w = view(d.weight, Uint8Array); m.weight = new Float32Array(n * 4); for (let i = 0; i < n * 4; i++) m.weight[i] = w[i] / 255; }
    // colour and material back to the sculptor's float ranges (sRGB colour)
    if (d.col) { const c = view(d.col, Uint8Array); m.col = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) m.col[i] = c[i] / 255; }
    else { m.col = new Float32Array(n * 3).fill(1); }
    // (the environment's meshes name their material in `mat`: a string, not the attribute)
    if (typeof d.mat === 'string') { m.matName = d.mat; d.mat = null; }
    if (d.mat) { const c = view(d.mat, Uint8Array); m.mat = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) m.mat[i] = c[i] / 255; }
    else { m.mat = new Float32Array(n * 3); for (let i = 0; i < n; i++) m.mat[i * 3] = 0.7; }
    m.index = d.indexType === 'u32' ? view(d.index, Uint32Array) : view(d.index, Uint16Array);
    return m;
  });
  return { meta, meshes };
}

async function texture(name, srgb) {
  const u8 = await bytes(name);
  const blob = new Blob([u8], { type: 'image/webp' });
  let img;
  if (typeof createImageBitmap !== 'undefined') img = await createImageBitmap(blob, { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  else {
    img = new Image();
    img.src = URL.createObjectURL(blob);
    await img.decode();
  }
  const t = new THREE.Texture(img);
  t.flipY = false;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

// one map on its own (surface sets), cached
const texCache = new Map();
export function loadTexture(name, srgb) {
  if (!texCache.has(name)) texCache.set(name, texture(name, srgb));
  return texCache.get(name);
}

// a whole asset: parsed meshes + its maps as textures
export function loadAsset(name) {
  if (cache.has(name)) return cache.get(name);
  const p = (async () => {
    const raw = await bytes(name + '.lbm');
    const { meta, meshes } = parseLBM(await gunzip(raw));
    const maps = {};
    if (meta.maps) {
      await Promise.all(Object.entries(meta.maps).map(async ([k, file]) => { maps[k] = await texture(file, k === 'a' || k === 'lm'); }));
    }
    if (meta.mfmt) Object.defineProperty(maps, 'mfmt', { value: meta.mfmt, enumerable: false });
    return { meta, meshes, maps };
  })();
  cache.set(name, p);
  return p;
}

function merge(list) {
  let n = 0, ni = 0;
  for (const g of list) { n += g.count; ni += g.index.length; }
  const out = { pos: new Float32Array(n * 3), nrm: new Float32Array(n * 3), col: new Float32Array(n * 3), mat: new Float32Array(n * 3), uv: new Float32Array(n * 2), skin: new Uint16Array(n * 4), weight: new Float32Array(n * 4), index: n > 65535 ? new Uint32Array(ni) : new Uint16Array(ni), count: n };
  let o = 0, oi = 0;
  for (const g of list) {
    out.pos.set(g.pos, o * 3); out.nrm.set(g.nrm, o * 3); out.col.set(g.col, o * 3); out.mat.set(g.mat, o * 3);
    if (g.uv) out.uv.set(g.uv, o * 2);
    if (g.skin) { out.skin.set(g.skin, o * 4); out.weight.set(g.weight, o * 4); }
    for (let i = 0; i < g.index.length; i++) out.index[oi + i] = g.index[i] + o;
    o += g.count; oi += g.index.length;
  }
  return out;
}

// a character asset in the shape the sculptor's buildCharacter() returns,
// plus its maps: CharacterModel takes either
export async function loadCharacter(id) {
  const { meta, meshes, maps } = await loadAsset(id);
  const main = meshes.filter((m) => !m.kind);
  const geo = merge(main);
  const trans = meshes.filter((m) => m.kind && m.kind !== 'monocle').map((m) => ({ geo: { ...m, uv: null }, opacity: m.opacity ?? 0.55, kind: m.kind }));
  const mono = meshes.find((m) => m.kind === 'monocle');
  return { geo, trans, J: meta.J, spec: meta.spec, eyeC: meta.eyeC, hand: meta.hand, monocle: mono ? { ...mono, uv: null } : null, maps };
}

// a prop asset: one geometry (static), its maps
export async function loadProp(id) {
  const { meta, meshes, maps } = await loadAsset(id);
  const geo = merge(meshes);
  geo.skin = null; geo.weight = null;
  return { geo, maps, meta };
}
