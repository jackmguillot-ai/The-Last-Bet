// Relief sprites: a tiny per-pixel "flesh renderer" for the up-close art.
// A sampler describes a surface at local point (x, y): coverage, height
// toward the viewer, albedo, gloss and subsurface. renderRelief() turns it
// into a shaded sprite (canvas), computing normals from the height field,
// wrapped diffuse + subsurface for skin, Blinn specular, and cavity
// occlusion from the blurred height (so wrinkles, pores and sockets read).
// Sprites are cached by the callers; they are albedo for the room's post
// pass, so this baked shading is only the form (top-down lamp light).
import { clamp } from './noise.js';

const norm3 = (v) => { const n = Math.hypot(...v); return v.map((c) => c / n); };
const LAMP = norm3([-0.28, -0.78, 0.56]);

export function makeSample() {
  return { a: 0, h: 0, r: 0, g: 0, b: 0, spec: 0.04, gloss: 18, sss: 0.5, ao: 0, flat: 0 };
}

// box: { x0, y0, x1, y1 } in local units; ppu = pixels per unit.
// sample(x, y, s) fills s (reset to defaults before each call).
// opts.light: [x, y, z] light direction in sprite space (default: the lamp
// above and a little left). Sprites drawn rotated pass the lamp rotated back
// into their own frame (see lightFor) so the light stays world-correct.
export function lightFor(angle, mirrorY = false) {
  const c = Math.cos(-angle), s = Math.sin(-angle);
  let x = LAMP[0] * c - LAMP[1] * s, y = LAMP[0] * s + LAMP[1] * c;
  if (mirrorY) y = -y;
  return [x, y, LAMP[2]];
}
export function renderRelief(box, ppu, sample, opts = {}) {
  const L = opts.light ? norm3(opts.light) : LAMP;
  const HV = norm3([L[0], L[1], L[2] + 1]);
  const w = Math.ceil((box.x1 - box.x0) * ppu), h = Math.ceil((box.y1 - box.y0) * ppu);
  const n = w * h;
  const A = new Float32Array(n), Hh = new Float32Array(n);
  const R = new Float32Array(n), G = new Float32Array(n), B = new Float32Array(n);
  const SP = new Float32Array(n), GL = new Float32Array(n), SS = new Float32Array(n), AO = new Float32Array(n), FL = new Float32Array(n);
  const s = makeSample();
  for (let j = 0, i = 0; j < h; j++) {
    const y = box.y0 + (j + 0.5) / ppu;
    for (let k = 0; k < w; k++, i++) {
      const x = box.x0 + (k + 0.5) / ppu;
      s.a = 0; s.h = 0; s.r = 0; s.g = 0; s.b = 0; s.spec = 0.04; s.gloss = 18; s.sss = 0.5; s.ao = 0; s.flat = 0;
      sample(x, y, s);
      A[i] = s.a; Hh[i] = s.h; R[i] = s.r; G[i] = s.g; B[i] = s.b;
      SP[i] = s.spec; GL[i] = s.gloss; SS[i] = s.sss; AO[i] = s.ao; FL[i] = s.flat;
    }
  }
  // blurred height for cavity occlusion (two box passes ~ radius 1.6 units)
  const rad = Math.max(1, Math.round((opts.cavityRadius ?? 1.4) * ppu));
  const blur = boxBlur(boxBlur(Hh, w, h, rad), w, h, rad);
  const cavK = opts.cavity ?? 0.55;
  const amb = opts.ambient ?? 0.24, dk = opts.diffuse ?? 1.0, wrap = 0.3;
  // cast shadows: march toward the light across the height field
  const lxy = Math.hypot(L[0], L[1]), sdx = L[0] / lxy, sdy = L[1] / lxy, rise = L[2] / lxy;
  const shadowLen = (opts.shadowLen ?? 3) * ppu, stepPx = Math.max(1, ppu / 4);
  const SHD = new Float32Array(n);
  for (let j = 0, i = 0; j < h; j++) {
    for (let k = 0; k < w; k++, i++) {
      if (A[i] <= 0.001) continue;
      const h0 = Hh[i];
      let occ = 0;
      for (let t = stepPx; t <= shadowLen; t += stepPx) {
        const xx = Math.round(k + sdx * t), yy = Math.round(j + sdy * t);
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) break;
        const q = yy * w + xx;
        if (A[q] < 0.3) continue;
        const over = Hh[q] - (h0 + (t / ppu) * rise) - 0.12;
        if (over > 0) { occ = Math.max(occ, Math.min(1, over * 2.2)); if (occ >= 1) break; }
      }
      SHD[i] = occ;
    }
  }

  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h), d = img.data;
  const inv2 = ppu / 2;
  for (let j = 0, i = 0; j < h; j++) {
    for (let k = 0; k < w; k++, i++) {
      const a = A[i];
      if (a <= 0.001) continue;
      // normal from central differences (height in units, grid in units)
      const il = k > 0 && A[i - 1] > 0 ? i - 1 : i, ir = k < w - 1 && A[i + 1] > 0 ? i + 1 : i;
      const iu = j > 0 && A[i - w] > 0 ? i - w : i, id = j < h - 1 && A[i + w] > 0 ? i + w : i;
      const dx = (Hh[ir] - Hh[il]) * inv2 * (ir - il === 2 ? 1 : 2);
      const dy = (Hh[id] - Hh[iu]) * inv2 * (id - iu === 2 * w ? 1 : 2);
      let nx = -dx, ny = -dy, nz = 1;
      const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
      const ndl = nx * L[0] + ny * L[1] + nz * L[2];
      const sh = 1 - SHD[i] * 0.85;
      const dif = Math.max(0, ndl) * sh;
      const wdif = Math.max(0, (ndl + wrap) / (1 + wrap)) * (1 - SHD[i] * 0.6);
      const cav = clamp((blur[i] - Hh[i]) * cavK, 0, 0.75) + AO[i];
      const occ = clamp(1 - cav, 0.1, 1);
      const flat = FL[i];
      let lit = (amb + dk * (wdif * 0.6 + dif * 0.4)) * occ;
      lit = lit * (1 - flat) + flat * 0.92;
      const sss = SS[i] * (wdif - dif) * occ;
      const ndh = Math.max(0, nx * HV[0] + ny * HV[1] + nz * HV[2]);
      const sp = SP[i] * Math.pow(ndh, GL[i]) * 255 * occ * sh * (1 - flat);
      const p = i * 4;
      d[p] = clamp(R[i] * lit + R[i] * sss * 0.55 + sp, 0, 255);
      d[p + 1] = clamp(G[i] * lit + G[i] * sss * 0.12 + sp * 0.95, 0, 255);
      d[p + 2] = clamp(B[i] * lit + B[i] * sss * 0.1 + sp * 0.9, 0, 255);
      d[p + 3] = clamp(a * 255, 0, 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  c.box = box; c.ppu = ppu;
  // lit color lookup for live overlays (eyelids that match the baked skin)
  c.colorAt = (x, y) => {
    const k = clamp(Math.floor((x - box.x0) * ppu), 0, w - 1), j = clamp(Math.floor((y - box.y0) * ppu), 0, h - 1);
    const p = (j * w + k) * 4;
    return [d[p], d[p + 1], d[p + 2]];
  };
  return c;
}

function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  const inv = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let acc = 0;
    for (let k = -r; k <= r; k++) acc += src[row + clamp(k, 0, w - 1)];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc * inv;
      acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let k = -r; k <= r; k++) acc += tmp[clamp(k, 0, h - 1) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc * inv;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

// Draw a relief sprite with its local origin at (0,0) of the current transform.
export function drawRelief(ctx, sprite, dx = 0, dy = 0) {
  const b = sprite.box;
  const s = ctx.imageSmoothingEnabled, q = ctx.imageSmoothingQuality;
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sprite, b.x0 + dx, b.y0 + dy, b.x1 - b.x0, b.y1 - b.y0);
  ctx.imageSmoothingEnabled = s; ctx.imageSmoothingQuality = q;
}

// ---- small math helpers shared by the samplers
export const gauss = (x, y, cx, cy, sx, sy) => {
  const u = (x - cx) / sx, v = (y - cy) / sy;
  const q = u * u + v * v;
  return q > 9 ? 0 : Math.exp(-q);
};
export function segDist(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay;
  const t = clamp(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy), 0, 1);
  return Math.hypot(px - ax - vx * t, py - ay - vy * t);
}
export function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
