// Sculpting: characters are modelled as signed distance fields (SDF), a
// sculptor's clay of blended forms (bone, fat, muscle, cloth), and turned into
// one continuous polygon mesh with a narrow-band surface-nets mesher. Every
// vertex then gets a colour, a material (roughness / sheen / subsurface) and
// skinning weights from the forms nearest to it, so the result is a single
// organic skinned mesh, not a stack of primitives.
//
// Units are metres. A "part" is { d(x,y,z) -> distance, bound:[cx,cy,cz,r],
// op: 'add' | 'sub' | 'inter', k: blend radius, bone, col(x,y,z,n) -> [r,g,b],
// mat: [roughness, sheen, sss] }.

// ---------------------------------------------------------------- maths
const len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
const len2 = (x, y) => Math.sqrt(x * x + y * y);
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const mix = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// polynomial smooth min / max
export function smin(a, b, k) {
  if (k <= 0) return a < b ? a : b;
  const h = clamp(0.5 + 0.5 * (b - a) / k, 0, 1);
  return b + (a - b) * h - k * h * (1 - h);
}
export function smax(a, b, k) { return -smin(-a, -b, k); }

// value noise (3D), deterministic
function hash3(x, y, z, s) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function noise3(x, y, z, seed = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const c = (a, b, cc) => hash3(xi + a, yi + b, zi + cc, seed);
  const x00 = mix(c(0, 0, 0), c(1, 0, 0), u), x10 = mix(c(0, 1, 0), c(1, 1, 0), u);
  const x01 = mix(c(0, 0, 1), c(1, 0, 1), u), x11 = mix(c(0, 1, 1), c(1, 1, 1), u);
  return mix(mix(x00, x10, v), mix(x01, x11, v), w);
}
export function fbm3(x, y, z, seed = 0, oct = 4) {
  let a = 0, amp = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { a += noise3(x * f, y * f, z * f, seed + i * 17) * amp; n += amp; amp *= 0.5; f *= 2.03; }
  return a / n;
}

// small 3x3 rotation helpers (row-major arrays) for orienting forms
export function rotXYZ(rx = 0, ry = 0, rz = 0) {
  const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
  // R = Rz * Ry * Rx
  return [
    cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx,
    sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx,
    -sy, cy * sx, cy * cx,
  ];
}
// a frame whose local z points along dir (for forms that run along a limb)
export function frameAlong(dir, up = [0, 1, 0]) {
  const l = len3(dir[0], dir[1], dir[2]) || 1;
  const z = [dir[0] / l, dir[1] / l, dir[2] / l];
  let x = [up[1] * z[2] - up[2] * z[1], up[2] * z[0] - up[0] * z[2], up[0] * z[1] - up[1] * z[0]];
  let xl = len3(x[0], x[1], x[2]);
  if (xl < 1e-5) { x = [1, 0, 0]; xl = 1; }
  x = [x[0] / xl, x[1] / xl, x[2] / xl];
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  // rows = local axes in world: local = R * (p - c)
  return [x[0], x[1], x[2], y[0], y[1], y[2], z[0], z[1], z[2]];
}

// ---------------------------------------------------------------- forms
// Each returns a part skeleton {d, bound}; the caller adds op/bone/col.
// ellipsoid with radii r=[a,b,c], centre c, optional rotation R (world->local rows)
export function ellipsoid(c, r, R = null) {
  const [cx, cy, cz] = c, [a, b, cc] = r;
  const d = (x, y, z) => {
    let px = x - cx, py = y - cy, pz = z - cz;
    if (R) { const qx = R[0] * px + R[1] * py + R[2] * pz, qy = R[3] * px + R[4] * py + R[5] * pz, qz = R[6] * px + R[7] * py + R[8] * pz; px = qx; py = qy; pz = qz; }
    const k0 = len3(px / a, py / b, pz / cc);
    const k1 = len3(px / (a * a), py / (b * b), pz / (cc * cc));
    return k1 > 1e-9 ? k0 * (k0 - 1) / k1 : -Math.min(a, b, cc);
  };
  return { d, bound: [cx, cy, cz, Math.max(a, b, cc)] };
}
// a form that swells between two points: rounded cone with radii ra -> rb
export function limb(a, b, ra, rb) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const l2 = bx * bx + by * by + bz * bz, rr = ra - rb, a2 = l2 - rr * rr, il2 = 1 / l2;
  const d = (x, y, z) => {
    const px = x - a[0], py = y - a[1], pz = z - a[2];
    const yv = px * bx + py * by + pz * bz, zv = yv - l2;
    const qx = px * l2 - bx * yv, qy = py * l2 - by * yv, qz = pz * l2 - bz * yv;
    const x2 = qx * qx + qy * qy + qz * qz, y2 = yv * yv * l2, z2 = zv * zv * l2;
    const k = Math.sign(rr) * rr * rr * x2;
    if (Math.sign(zv) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - rb;
    if (Math.sign(yv) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - ra;
    return (Math.sqrt(x2 * a2 * il2) + yv * rr) * il2 - ra;
  };
  const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2, cz = (a[2] + b[2]) / 2;
  return { d, bound: [cx, cy, cz, Math.sqrt(l2) / 2 + Math.max(ra, rb)] };
}
// an elliptical-section limb: like limb() but squashed across one axis
// (flat forearms, wide thighs); `flat` scales the local x thickness
export function flatLimb(a, b, ra, rb, flat = 1, up = [0, 1, 0]) {
  const dir = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const L = len3(dir[0], dir[1], dir[2]);
  const R = frameAlong(dir, up);
  const base = limb([0, 0, 0], [0, 0, L], ra, rb);
  const d = (x, y, z) => {
    const px = x - a[0], py = y - a[1], pz = z - a[2];
    const lx = (R[0] * px + R[1] * py + R[2] * pz) / flat, ly = R[3] * px + R[4] * py + R[5] * pz, lz = R[6] * px + R[7] * py + R[8] * pz;
    return base.d(lx, ly, lz) * Math.min(1, flat);
  };
  return { d, bound: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, L / 2 + Math.max(ra, rb) * Math.max(1, flat)] };
}
// rounded box with half-size h, corner radius rad
export function rbox(c, h, rad, R = null) {
  const d = (x, y, z) => {
    let px = x - c[0], py = y - c[1], pz = z - c[2];
    if (R) { const qx = R[0] * px + R[1] * py + R[2] * pz, qy = R[3] * px + R[4] * py + R[5] * pz, qz = R[6] * px + R[7] * py + R[8] * pz; px = qx; py = qy; pz = qz; }
    const qx = Math.abs(px) - h[0] + rad, qy = Math.abs(py) - h[1] + rad, qz = Math.abs(pz) - h[2] + rad;
    const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
    return len3(ox, oy, oz) + Math.min(Math.max(qx, qy, qz), 0) - rad;
  };
  return { d, bound: [c[0], c[1], c[2], len3(h[0], h[1], h[2])] };
}
// torus in the local xz plane (major R, minor r)
export function torus(c, Rr, r, R = null) {
  const d = (x, y, z) => {
    let px = x - c[0], py = y - c[1], pz = z - c[2];
    if (R) { const qx = R[0] * px + R[1] * py + R[2] * pz, qy = R[3] * px + R[4] * py + R[5] * pz, qz = R[6] * px + R[7] * py + R[8] * pz; px = qx; py = qy; pz = qz; }
    const q = len2(px, pz) - Rr;
    return len2(q, py) - r;
  };
  return { d, bound: [c[0], c[1], c[2], Rr + r] };
}
// a curve of control points with radii: a smooth chain of limb() forms
export function chain(pts, radii) {
  const segs = [];
  for (let i = 0; i < pts.length - 1; i++) segs.push(limb(pts[i], pts[i + 1], radii[i], radii[i + 1]));
  let cx = 0, cy = 0, cz = 0;
  for (const p of pts) { cx += p[0]; cy += p[1]; cz += p[2]; }
  cx /= pts.length; cy /= pts.length; cz /= pts.length;
  let r = 0;
  for (let i = 0; i < pts.length; i++) r = Math.max(r, len3(pts[i][0] - cx, pts[i][1] - cy, pts[i][2] - cz) + radii[i]);
  return { d: (x, y, z) => { let m = 1e9; for (const s of segs) { const v = s.d(x, y, z); if (v < m) m = v; } return m; }, bound: [cx, cy, cz, r] };
}
// a half-space: points with dot(p - c, n) > 0 are outside
export function plane(c, n) {
  const l = len3(n[0], n[1], n[2]);
  const nx = n[0] / l, ny = n[1] / l, nz = n[2] / l;
  return { d: (x, y, z) => (x - c[0]) * nx + (y - c[1]) * ny + (z - c[2]) * nz, bound: [c[0], c[1], c[2], 1e9] };
}
// mirror a form across x = 0 (for symmetric anatomy): both copies
export function mirrorX(form) {
  const f = form.d;
  return { d: (x, y, z) => f(Math.abs(x), y, z), bound: [0, form.bound[1], form.bound[2], Math.abs(form.bound[0]) + form.bound[3]] };
}
// warp: displace a form's surface by a function of position (wrinkles, folds, pores)
export function displace(form, fn, amp) {
  const f = form.d;
  return { d: (x, y, z) => { const v = f(x, y, z); return Math.abs(v) > amp * 4 + 0.01 ? v : v - fn(x, y, z) * amp; }, bound: [form.bound[0], form.bound[1], form.bound[2], form.bound[3] + amp] };
}

// ---------------------------------------------------------------- the sculpt
export class Sculpt {
  constructor({ wSigma = 0.012, cSigma = 0.0012 } = {}) { this.parts = []; this.wSigma = wSigma; this.cSigma = cSigma; }
  // add a part; returns it so callers can tweak
  add(form, o = {}) {
    const p = {
      d: form.d, bound: form.bound, op: o.op || 'add', k: o.k ?? 0.006, bone: o.bone ?? 0,
      col: o.col || [0.5, 0.5, 0.5], mat: o.mat || [0.7, 0, 0.3], tag: o.tag || '', paintOnly: !!o.paintOnly,
      weight: o.weight ?? 1, noBone: !!o.noBone, boneW: o.boneW ?? 1, onTags: o.onTags || null,
      // optional per-point skin weights: (x,y,z) -> [[bone, w], ...]
      skin: o.skin || null,
    };
    this.parts.push(p);
    return p;
  }
  sub(form, o = {}) { return this.add(form, { ...o, op: 'sub' }); }
  inter(form, o = {}) { return this.add(form, { ...o, op: 'inter' }); }
  // colour-only: tints any surface inside `form` (lipstick, stains, stripes)
  paint(form, col, o = {}) { return this.add(form, { ...o, op: 'paint', col }); }

  // the parts that can matter within radius r of c (in order)
  cull(c, r, withPaint = false) {
    const out = [];
    for (const p of this.parts) {
      if (p.op === 'paint' && !withPaint) continue;
      if (p.op === 'inter') { out.push(p); continue; }
      const b = p.bound;
      const bd = len3(c[0] - b[0], c[1] - b[1], c[2] - b[2]) - b[3];
      if (bd < r + p.k + 0.002) out.push(p);
    }
    return out;
  }
  // distance at a point (cheap path; used by the mesher)
  dist(x, y, z, P = this.parts) {
    let d = 1e9;
    for (let i = 0; i < P.length; i++) {
      const p = P[i];
      if (p.op === 'paint') continue;
      const b = p.bound;
      const bd = len3(x - b[0], y - b[1], z - b[2]) - b[3];
      if (p.op === 'add') {
        if (bd > d + p.k) continue;
        const v = p.d(x, y, z);
        d = smin(d, v, p.k);
      } else if (p.op === 'sub') {
        if (bd > p.k - d && bd > p.k) continue;
        d = smax(d, -p.d(x, y, z), p.k);
      } else if (p.op === 'inter') {
        d = smax(d, p.d(x, y, z), p.k);
      }
    }
    return d;
  }

  // full evaluation at a surface point: colour, material and bone weights
  shade(x, y, z, n, P = this.parts) {
    let best = 1e9;
    const ds = new Float32Array(P.length);
    for (let i = 0; i < P.length; i++) {
      const p = P[i];
      if (p.op === 'paint') continue;
      const b = p.bound;
      const bd = len3(x - b[0], y - b[1], z - b[2]) - b[3];
      if (p.op === 'add') { ds[i] = bd > 0.06 ? bd : p.d(x, y, z); if (ds[i] < best) best = ds[i]; }
      else if (p.op === 'sub') ds[i] = bd > 0.01 ? -1 : -p.d(x, y, z);
      else ds[i] = 0;
    }
    // which forms make this bit of surface: the nearest adds, unless a cut
    // carved it (then the cut's colour: mouth insides, nostrils, sockets)
    let col = [0, 0, 0], mat = [0, 0, 0], wsum = 0, domTag = '', domW = 0;
    let cut = -1, cutV = -1e9;
    for (let i = 0; i < P.length; i++) if (P[i].op === 'sub' && ds[i] > best - 0.0015 && ds[i] > cutV) { cutV = ds[i]; cut = i; }
    if (cut >= 0 && cutV > -0.0015) {
      const p = P[cut];
      const c = typeof p.col === 'function' ? p.col(x, y, z, n) : p.col;
      col = [c[0], c[1], c[2]]; mat = [p.mat[0], p.mat[1], p.mat[2]]; wsum = 1;
    } else {
      for (let i = 0; i < P.length; i++) {
        const p = P[i];
        if (p.op !== 'add') continue;
        const w = Math.exp(-(ds[i] - best) / this.cSigma) * p.weight;
        if (w < 0.02) continue;
        if (w > domW) { domW = w; domTag = typeof p.tag === 'function' ? p.tag(x, y, z) : p.tag; }
        const c = typeof p.col === 'function' ? p.col(x, y, z, n) : p.col;
        const m = typeof p.mat === 'function' ? p.mat(x, y, z) : p.mat;
        col[0] += c[0] * w; col[1] += c[1] * w; col[2] += c[2] * w;
        mat[0] += m[0] * w; mat[1] += m[1] * w; mat[2] += m[2] * w;
        wsum += w;
      }
      col = col.map((v) => v / wsum); mat = mat.map((v) => v / wsum);
    }
    // paint layers (in order): stains, lipstick, stripes, scars
    for (let i = 0; i < P.length; i++) {
      const p = P[i];
      if (p.op !== 'paint') continue;
      if (p.onTags && !p.onTags.includes(domTag)) continue;
      const b = p.bound;
      if (len3(x - b[0], y - b[1], z - b[2]) > b[3] + 0.01) continue;
      const v = p.d(x, y, z);
      if (v >= 0.0015) continue;
      const a = clamp((0.0015 - v) / 0.003, 0, 1) * (p.weight ?? 1);
      const c = typeof p.col === 'function' ? p.col(x, y, z, n) : p.col;
      if (!c) continue;
      const alpha = c.length > 3 ? c[3] * a : a;
      col[0] = mix(col[0], c[0], alpha); col[1] = mix(col[1], c[1], alpha); col[2] = mix(col[2], c[2], alpha);
      if (p.mat) { mat[0] = mix(mat[0], p.mat[0], alpha); mat[1] = mix(mat[1], p.mat[1], alpha); mat[2] = mix(mat[2], p.mat[2], alpha); }
    }
    // skin weights: every form pulls on its bone, nearer forms harder
    const bw = new Map();
    for (let i = 0; i < P.length; i++) {
      const p = P[i];
      if (p.op !== 'add' || p.noBone) continue;
      const w = Math.exp(-Math.max(0, ds[i] - best) / this.wSigma) * (p.boneW ?? 1);
      if (w < 0.01) continue;
      if (p.skin) { for (const [b, v] of p.skin(x, y, z)) bw.set(b, (bw.get(b) || 0) + w * v); continue; }
      bw.set(p.bone, (bw.get(p.bone) || 0) + w);
    }
    const top = [...bw.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    let ws = 0; for (const t of top) ws += t[1];
    const bones = [0, 0, 0, 0], weights = [0, 0, 0, 0];
    top.forEach((t, i) => { bones[i] = t[0]; weights[i] = t[1] / ws; });
    return { col, mat, bones, weights };
  }
}

// ---------------------------------------------------------------- mesher
// Narrow-band surface nets over [min, max] with cell size h. A coarse pass
// (4x) finds where the surface is; only cells near it are sampled finely.
// Yields between slabs so a frame never stalls. Returns flat arrays.
export function* meshSculpt(sc, min, max, h, opts = {}) {
  const nx = Math.ceil((max[0] - min[0]) / h) + 1, ny = Math.ceil((max[1] - min[1]) / h) + 1, nz = Math.ceil((max[2] - min[2]) / h) + 1;
  const C = 4, cnx = Math.ceil((nx - 1) / C) + 1, cny = Math.ceil((ny - 1) / C) + 1, cnz = Math.ceil((nz - 1) / C) + 1, ch = h * C;
  const coarse = new Float32Array(cnx * cny * cnz);
  let tStart = performance.now();
  const slice = opts.slice ?? 6;
  const tick = function* () { if (performance.now() - tStart > slice) { yield; tStart = performance.now(); } };
  // coarse field, each sample with only the forms near it
  const cr = ch * 0.5;
  for (let k = 0; k < cnz; k++) {
    for (let j = 0; j < cny; j++) for (let i = 0; i < cnx; i++) {
      const x = min[0] + i * ch, y = min[1] + j * ch, z = min[2] + k * ch;
      coarse[(k * cny + j) * cnx + i] = sc.dist(x, y, z);
    }
    yield* tick();
  }
  // per coarse cell: is the surface near, and which forms matter there
  const band = ch * 1.75;
  const ncell = (cnx - 1) * (cny - 1) * (cnz - 1);
  const lists = new Array(ncell);
  const cellR = ch * 0.87;
  for (let k = 0; k < cnz - 1; k++) {
    for (let j = 0; j < cny - 1; j++) for (let i = 0; i < cnx - 1; i++) {
      let mn = 1e9;
      for (let q = 0; q < 8; q++) { const v = Math.abs(coarse[((k + (q >> 2)) * cny + (j + ((q >> 1) & 1))) * cnx + (i + (q & 1))]); if (v < mn) mn = v; }
      if (mn > band) continue;
      const c = [min[0] + (i + 0.5) * ch, min[1] + (j + 0.5) * ch, min[2] + (k + 0.5) * ch];
      lists[(k * (cny - 1) + j) * (cnx - 1) + i] = sc.cull(c, cellR + band);
    }
    yield* tick();
  }
  const cellOf = (i, j, k) => {
    const ci = Math.min(cnx - 2, Math.floor(i / C)), cj = Math.min(cny - 2, Math.floor(j / C)), ck = Math.min(cnz - 2, Math.floor(k / C));
    return (ck * (cny - 1) + cj) * (cnx - 1) + ci;
  };
  // fine grid: exact where a cell has a list, interpolated elsewhere
  const val = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k++) {
    const fz = k / C, k0 = Math.min(cnz - 2, Math.floor(fz)), tz = fz - k0;
    for (let j = 0; j < ny; j++) {
      const fy = j / C, j0 = Math.min(cny - 2, Math.floor(fy)), ty = fy - j0;
      for (let i = 0; i < nx; i++) {
        const L = lists[cellOf(i, j, k)];
        const o = (k * ny + j) * nx + i;
        if (L) { val[o] = sc.dist(min[0] + i * h, min[1] + j * h, min[2] + k * h, L); continue; }
        const fx = i / C, i0 = Math.min(cnx - 2, Math.floor(fx)), tx = fx - i0;
        const g = (a, b, c) => coarse[((k0 + c) * cny + (j0 + b)) * cnx + (i0 + a)];
        val[o] = mix(mix(mix(g(0, 0, 0), g(1, 0, 0), tx), mix(g(0, 1, 0), g(1, 1, 0), tx), ty), mix(mix(g(0, 0, 1), g(1, 0, 1), tx), mix(g(0, 1, 1), g(1, 1, 1), tx), ty), tz);
      }
    }
    yield* tick();
  }
  // vertices: one per cell that the surface crosses
  const vid = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const pos = [], vcell = [];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const cv = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        let mask = 0;
        for (let q = 0; q < 8; q++) {
          const v = val[((k + (q >> 2)) * ny + (j + ((q >> 1) & 1))) * nx + (i + (q & 1))];
          cv[q] = v;
          if (v < 0) mask |= 1 << q;
        }
        if (mask === 0 || mask === 255) continue;
        let sx = 0, sy = 0, sz = 0, n = 0;
        for (const [a, b] of E) {
          const va = cv[a], vb = cv[b];
          if ((va < 0) === (vb < 0)) continue;
          const t = va / (va - vb);
          sx += (a & 1) + ((b & 1) - (a & 1)) * t;
          sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
          sz += (a >> 2) + ((b >> 2) - (a >> 2)) * t;
          n++;
        }
        vid[(k * (ny - 1) + j) * (nx - 1) + i] = pos.length / 3;
        pos.push(min[0] + (i + sx / n) * h, min[1] + (j + sy / n) * h, min[2] + (k + sz / n) * h);
        vcell.push(cellOf(i, j, k));
      }
    }
    yield* tick();
  }
  // quads: across every grid edge with a sign change
  const idx = [];
  const V = (i, j, k) => vid[(k * (ny - 1) + j) * (nx - 1) + i];
  for (let k = 1; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const v0 = val[(k * ny + j) * nx + i];
        const inside = v0 < 0;
        if ((val[(k * ny + j) * nx + i + 1] < 0) !== inside) {
          const a = V(i, j - 1, k - 1), b = V(i, j, k - 1), c = V(i, j, k), d = V(i, j - 1, k);
          if (a >= 0 && b >= 0 && c >= 0 && d >= 0) { if (inside) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c); }
        }
        if ((val[(k * ny + j + 1) * nx + i] < 0) !== inside) {
          const a = V(i - 1, j, k - 1), b = V(i, j, k - 1), c = V(i, j, k), d = V(i - 1, j, k);
          if (a >= 0 && b >= 0 && c >= 0 && d >= 0) { if (inside) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d); }
        }
        if ((val[((k + 1) * ny + j) * nx + i] < 0) !== inside) {
          const a = V(i - 1, j - 1, k), b = V(i, j - 1, k), c = V(i, j, k), d = V(i - 1, j, k);
          if (a >= 0 && b >= 0 && c >= 0 && d >= 0) { if (inside) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c); }
        }
      }
    }
    yield* tick();
  }
  // refine onto the true surface; the field's gradient is the normal
  const nv = pos.length / 3;
  const P = new Float32Array(pos), Nn = new Float32Array(nv * 3);
  const e = h * 0.35;
  const shadeLists = new Map();
  for (let v = 0; v < nv; v++) {
    const L = lists[vcell[v]] || sc.parts;
    const f = (x, y, z) => sc.dist(x, y, z, L);
    let x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    const d0 = f(x, y, z);
    const gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e);
    const gl = len3(gx, gy, gz) || 1;
    const nxv = gx / gl, nyv = gy / gl, nzv = gz / gl;
    const step = clamp(d0, -h * 0.6, h * 0.6);
    x -= nxv * step; y -= nyv * step; z -= nzv * step;
    Nn[v * 3] = nxv; Nn[v * 3 + 1] = nyv; Nn[v * 3 + 2] = nzv;
    P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
    if ((v & 511) === 0) yield* tick();
  }
  // attributes
  const col = new Float32Array(nv * 3), mat = new Float32Array(nv * 3), sk = new Uint16Array(nv * 4), sw = new Float32Array(nv * 4);
  for (let v = 0; v < nv; v++) {
    const ci = vcell[v];
    let L = shadeLists.get(ci);
    if (!L) {
      const ck = Math.floor(ci / ((cny - 1) * (cnx - 1))), rem = ci % ((cny - 1) * (cnx - 1)), cj = Math.floor(rem / (cnx - 1)), cix = rem % (cnx - 1);
      L = sc.cull([min[0] + (cix + 0.5) * ch, min[1] + (cj + 0.5) * ch, min[2] + (ck + 0.5) * ch], cellR + 0.06, true);
      shadeLists.set(ci, L);
    }
    const n = [Nn[v * 3], Nn[v * 3 + 1], Nn[v * 3 + 2]];
    const s = sc.shade(P[v * 3], P[v * 3 + 1], P[v * 3 + 2], n, L);
    let c = s.col;
    if (opts.post) c = opts.post(P[v * 3], P[v * 3 + 1], P[v * 3 + 2], n, c, s);
    col[v * 3] = c[0]; col[v * 3 + 1] = c[1]; col[v * 3 + 2] = c[2];
    mat[v * 3] = s.mat[0]; mat[v * 3 + 1] = s.mat[1]; mat[v * 3 + 2] = s.mat[2];
    for (let q = 0; q < 4; q++) { sk[v * 4 + q] = s.bones[q]; sw[v * 4 + q] = s.weights[q]; }
    if ((v & 255) === 0) yield* tick();
  }
  return { pos: P, nrm: Nn, col, mat, skin: sk, weight: sw, index: nv > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), count: nv };
}

// run a generator to the end right now (tests, tools)
export function runNow(gen) { let r; do { r = gen.next(); } while (!r.done); return r.value; }
