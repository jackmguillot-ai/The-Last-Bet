// Real anatomy for the sculptor: signed distance grids of a real human body
// and head, morphed per character and posed into the rig's bind pose
// (tools/blender/mh.py, from the CC0 MakeHuman base human). The Blender
// rebuild's blueprints use them as the flesh under the clothes, hair, hats
// and gore; the game's own fallback sculpt keeps the old forms.

// LBA1 | u32 json length | json | int16 grids (x slowest, z fastest)
export function parseLBA(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (String.fromCharCode(u8[0], u8[1], u8[2], u8[3]) !== 'LBA1') throw new Error('not an anatomy grid');
  const jl = dv.getUint32(4, true);
  const info = JSON.parse(new TextDecoder().decode(u8.subarray(8, 8 + jl)));
  const base = 8 + jl;
  const grids = {};
  for (const [name, g] of Object.entries(info.grids)) {
    if (g.type === 'u8') continue;
    const n = g.n[0] * g.n[1] * g.n[2];
    const raw = new Int16Array(u8.buffer.slice(u8.byteOffset + base + g.off, u8.byteOffset + base + g.off + n * 2));
    const f = new Float32Array(n);
    for (let i = 0; i < n; i++) f[i] = raw[i] * g.unit;
    grids[name] = sampler(f, g.lo, g.h, g.n);
  }
  if (info.grids.wbone) {
    const gb = info.grids.wbone, gw = info.grids.wval;
    const n = gb.n[0] * gb.n[1] * gb.n[2] * 4;
    const bi = new Uint8Array(u8.buffer.slice(u8.byteOffset + base + gb.off, u8.byteOffset + base + gb.off + n));
    const bw = new Uint8Array(u8.buffer.slice(u8.byteOffset + base + gw.off, u8.byteOffset + base + gw.off + n));
    grids.weights = weightSampler(bi, bw, gb.lo, gb.h, gb.n.slice(0, 3), info.bones.length);
  }
  return { info, ...grids };
}

// the rig's skin weights at a point: trilinear over the 8 voxels' top-4
// bones; -> Float32Array over info.bones (reused between calls)
function weightSampler(bi, bw, lo, h, n, nb) {
  const [nx, ny, nz] = n;
  const out = new Float32Array(nb);
  return (x, y, z) => {
    out.fill(0);
    let fx = Math.min(Math.max((x - lo[0]) / h, 0), nx - 1.001), fy = Math.min(Math.max((y - lo[1]) / h, 0), ny - 1.001), fz = Math.min(Math.max((z - lo[2]) / h, 0), nz - 1.001);
    const i = fx | 0, j = fy | 0, k = fz | 0;
    fx -= i; fy -= j; fz -= k;
    for (let c = 0; c < 8; c++) {
      const a = c & 1, b = (c >> 1) & 1, d = c >> 2;
      const w = (a ? fx : 1 - fx) * (b ? fy : 1 - fy) * (d ? fz : 1 - fz);
      if (w <= 0) continue;
      const o = (((i + a) * ny + (j + b)) * nz + (k + d)) * 4;
      for (let q = 0; q < 4; q++) out[bi[o + q]] += bw[o + q] * w / 255;
    }
    return out;
  };
}

// trilinear distance; outside the box: the distance to the box plus the
// nearest edge value (keeps the field continuous and positive far away)
function sampler(f, lo, h, n) {
  const [nx, ny, nz] = n;
  const sy = nz, sx = ny * nz;
  const hi = [lo[0] + (nx - 1) * h, lo[1] + (ny - 1) * h, lo[2] + (nz - 1) * h];
  const d = (x, y, z) => {
    let ox = 0, oy = 0, oz = 0;
    if (x < lo[0]) { ox = lo[0] - x; x = lo[0]; } else if (x > hi[0]) { ox = x - hi[0]; x = hi[0]; }
    if (y < lo[1]) { oy = lo[1] - y; y = lo[1]; } else if (y > hi[1]) { oy = y - hi[1]; y = hi[1]; }
    if (z < lo[2]) { oz = lo[2] - z; z = lo[2]; } else if (z > hi[2]) { oz = z - hi[2]; z = hi[2]; }
    let fx = (x - lo[0]) / h, fy = (y - lo[1]) / h, fz = (z - lo[2]) / h;
    let i = Math.min(nx - 2, fx | 0), j = Math.min(ny - 2, fy | 0), k = Math.min(nz - 2, fz | 0);
    fx -= i; fy -= j; fz -= k;
    const o = i * sx + j * sy + k;
    const c00 = f[o] + (f[o + 1] - f[o]) * fz, c01 = f[o + sy] + (f[o + sy + 1] - f[o + sy]) * fz;
    const c10 = f[o + sx] + (f[o + sx + 1] - f[o + sx]) * fz, c11 = f[o + sx + sy] + (f[o + sx + sy + 1] - f[o + sx + sy]) * fz;
    const v = (c00 + (c01 - c00) * fy) + ((c10 + (c11 - c10) * fy) - (c00 + (c01 - c00) * fy)) * fx;
    const out = Math.sqrt(ox * ox + oy * oy + oz * oz);
    return out > 0 ? Math.max(v, 0) + out : v;
  };
  d.lo = lo; d.hi = hi;
  return d;
}

// the z of the front surface at (x, y), searching from zTop down to zBot
export function surfaceZ(d, x, y, zTop = 0.2, zBot = -0.05, off = 0) {
  let z = zTop;
  const step = 0.002;
  while (z > zBot) {
    const z2 = z - step, v = d(x, y, z2) - off;
    if (v <= 0) {
      // bisect between z2 (inside) and z (outside)
      let a = z2, b = z;
      for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (d(x, y, m) - off <= 0) a = m; else b = m; }
      return (a + b) / 2;
    }
    z = z2;
  }
  return null;
}

// distance from p to the segment a-b
export function segDist(x, y, z, a, b) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const px = x - a[0], py = y - a[1], pz = z - a[2];
  const l2 = bx * bx + by * by + bz * bz;
  let t = l2 > 0 ? (px * bx + py * by + pz * bz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = px - bx * t, dy = py - by * t, dz = pz - bz * t;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

// a partition of space between bone segments, each scaled by its flesh's
// radius: region(i) < 0 inside segment i's share, > 0 outside (metres-ish).
// One evaluation serves every region at the same point (memoised).
export function boneRegions(segs) {
  let lx = NaN, ly = NaN, lz = NaN;
  const dn = new Float64Array(segs.length);
  let m1 = 0, m2 = 0, i1 = -1;
  const evalAt = (x, y, z) => {
    if (x === lx && y === ly && z === lz) return;
    lx = x; ly = y; lz = z;
    m1 = 1e9; m2 = 1e9; i1 = -1;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const v = segDist(x, y, z, s.a, s.b) / s.r;
      dn[i] = v;
      if (v < m1) { m2 = m1; m1 = v; i1 = i; } else if (v < m2) m2 = v;
    }
  };
  return (i) => (x, y, z) => {
    evalAt(x, y, z);
    const other = i === i1 ? m2 : m1;
    return (dn[i] - other) * 0.5 * segs[i].r;
  };
}
