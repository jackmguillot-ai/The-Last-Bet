// Procedural surface textures for the bar, painted per texel at load: each
// surface gets its own unrepeated map (stains, drips, mould and wear never
// tile), plus a height map for bump lighting and, where it matters, a
// roughness map (varnish worn through, wet blood, greasy felt).
import * as THREE from '../vendor/three/three.module.js';
import { hash2, fbm, vnoise, smoothstep, clamp, seededRandom } from '../render/noise.js';

const C = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const mul = (c, f) => [c[0] * f, c[1] * f, c[2] * f];
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

// fn(x, y, out) fills out.c (rgb 0..255), out.h (height 0..1), out.r (roughness 0..1)
function paint(w, h, fn, { bump = true, rough = false } = {}) {
  const cc = canvas(w, h), cx = cc.getContext('2d'), img = cx.createImageData(w, h), d = img.data;
  let hb = null, hd = null, rb = null, rd = null;
  if (bump) { hb = canvas(w, h); hd = hb.getContext('2d').createImageData(w, h); }
  if (rough) { rb = canvas(w, h); rd = rb.getContext('2d').createImageData(w, h); }
  const o = { c: [0, 0, 0], h: 0.5, r: 0.8 };
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      o.h = 0.5; o.r = 0.8;
      fn(x, y, o);
      d[i] = clamp(o.c[0], 0, 255); d[i + 1] = clamp(o.c[1], 0, 255); d[i + 2] = clamp(o.c[2], 0, 255); d[i + 3] = 255;
      if (hd) { const v = clamp(o.h * 255, 0, 255); hd.data[i] = hd.data[i + 1] = hd.data[i + 2] = v; hd.data[i + 3] = 255; }
      if (rd) { const v = clamp(o.r * 255, 0, 255); rd.data[i] = rd.data[i + 1] = rd.data[i + 2] = v; rd.data[i + 3] = 255; }
    }
  }
  cx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cc);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const out = { map: tex, canvas: cc };
  if (hb) { hb.getContext('2d').putImageData(hd, 0, 0); out.bumpMap = new THREE.CanvasTexture(hb); out.bumpMap.anisotropy = 4; }
  if (rb) { rb.getContext('2d').putImageData(rd, 0, 0); out.roughnessMap = new THREE.CanvasTexture(rb); }
  return out;
}

// ---------------------------------------------------------------- walls
// One texture per wall, width `wm` metres x height `hm` metres. Damask
// wallpaper above a dark panelled wainscot (1.0 m), with water stains,
// tide marks, peeling to plaster, black mould from the corners and the
// ceiling line, and old blood that ran down in a few places.
const WP_BASE = C('#4a1f1c'), WP_MOTIF = C('#6b3528'), WP_STRIPE = C('#2e1110');
const PLASTER = C('#76685a'), STAIN = C('#4a3622'), MOULD = C('#181c10');
const WOOD = C('#3e2417'), WOOD_L = C('#5a3622'), WOOD_D = C('#1c0f09');
export const WAINSCOT_H = 1.0;

export function wallTexture(wm, hm, seed, { drips = [], ppm = 150 } = {}) {
  const w = Math.round(wm * ppm), h = Math.round(hm * ppm);
  return paint(w, h, (x, y, o) => {
    const u = x / ppm, v = hm - y / ppm; // metres; v up from the floor
    const cornerK = Math.max(smoothstep(0.5, 0, u), smoothstep(wm - 0.5, wm, u));
    let c, ht = 0.5;
    if (v > WAINSCOT_H) {
      // damask: diamonds and lozenges on a stripe grid (12 cm x 16 cm)
      const TW = 0.12, TH = 0.16;
      const col = Math.floor(u / TW);
      const tu = (((u % TW) + TW) % TW) / TW, tv = ((((v + (col & 1) * TH / 2) % TH) + TH) % TH) / TH;
      const dx = Math.abs(tu - 0.5) * 2, dy = Math.abs(tv - 0.5) * 2;
      const dd = dx + dy;
      let m = 0;
      if (Math.abs(dd - 0.62) < 0.09) m = 1; else if (dd < 0.2) m = 1;
      else if (Math.abs(dx - 0.3) < 0.08 && dy < 0.32) m = 0.7; else if (dy > 0.85 && dx < 0.15) m = 0.6;
      c = m ? mixc(WP_BASE, WP_MOTIF, m) : WP_BASE;
      if (tu < 0.06) c = WP_STRIPE;
      ht = 0.5 + m * 0.08;
      c = mul(c, 0.72 + fbm(u * 3, v * 3, seed + 3) * 0.55);
      // water stains running down from the ceiling
      const st = fbm(u * 7, v * 0.9, seed + 9);
      if (st > 0.56) c = mixc(c, STAIN, smoothstep(0.56, 0.72, st) * 0.75);
      if (Math.abs(st - 0.57) < 0.006) c = mul(c, 0.6);
      // peeling: curled paper edge, plaster beneath
      const p = fbm(u * 4 + 40, v * 4.6, seed + 21);
      if (p > 0.69) {
        c = mul(PLASTER, 0.65 + vnoise(u * 60, v * 60, seed) * 0.35);
        ht = 0.3;
        if (p < 0.703) { c = C('#140807'); ht = 0.25; }
      } else if (p > 0.665) { c = mul(c, 0.55); ht = 0.62; }
      // grime under the ceiling and above the rail
      c = mul(c, 0.55 + smoothstep(hm, hm - 0.35, v) * 0.45);
      c = mul(c, 1 - smoothstep(WAINSCOT_H + 0.25, WAINSCOT_H + 0.02, v) * 0.35);
      o.r = 0.85;
    } else {
      // wainscot: rail moulding at the top, kick board at the bottom, raised panels between
      const k = WAINSCOT_H - v;
      const grain = fbm(u * 30, v * 1.8, seed + 11, 3);
      const ring = Math.sin(u * 70 + grain * 9) * 0.5 + 0.5;
      c = mixc(WOOD, WOOD_L, ring * 0.35 + grain * 0.3);
      if (k < 0.07) {
        c = k < 0.012 ? WOOD_L : k < 0.03 ? mul(WOOD, 1.1) : k < 0.05 ? WOOD : WOOD_D;
        ht = k < 0.03 ? 0.9 : k < 0.05 ? 0.75 : 0.4;
        c = mul(c, 0.85 + vnoise(u * 20, v * 40, seed) * 0.3);
      } else if (v < 0.12) {
        c = mul(v < 0.02 ? WOOD_D : WOOD, 0.75); ht = v < 0.02 ? 0.4 : 0.6;
      } else {
        const PW = 0.5, pu = (((u - 0.05) % PW) + PW) % PW;
        const top = WAINSCOT_H - 0.14, bot = 0.18;
        const inX = pu > 0.05 && pu < PW - 0.05, inY = v < top && v > bot;
        if (inX && inY) {
          const ex = Math.min(pu - 0.05, PW - 0.05 - pu), ey = Math.min(top - v, v - bot);
          const e = Math.min(ex, ey);
          if (e < 0.02) { c = mul(c, (pu - 0.05 < 0.02 || top - v < 0.02) ? 1.3 : 0.55); ht = 0.5 + e * 10; } else { c = mul(c, 0.95); ht = 0.72; }
        } else { c = mul(c, 0.8); ht = 0.55; }
      }
      if (hash2(Math.floor(u * 300), Math.floor(v * 60), seed + 31) > 0.993) c = mul(c, 1.5); // scratches
      c = mul(c, 0.75 + fbm(u * 2.5, v * 5, seed + 6) * 0.45);
      // varnish: glossier where it survived
      o.r = 0.45 + fbm(u * 5, v * 5, seed + 7) * 0.4;
    }
    // mould blooming from corners, the ceiling line and the floor
    const damp = Math.max(smoothstep(hm - 0.4, hm, v), cornerK, smoothstep(0.2, 0, v) * 0.6);
    if (damp > 0.05) {
      const m = fbm(u * 18, v * 18, seed + 55, 3) * damp;
      if (m > 0.32) { c = mixc(c, MOULD, smoothstep(0.32, 0.55, m) * 0.85); o.r = 0.95; }
    }
    // hairline cracks in the plaster
    const cr = Math.abs(fbm(u * 2.2, v * 2.2, seed + 77, 4) - 0.5);
    if (v > WAINSCOT_H && cr < 0.004) { c = mul(c, 0.45); ht -= 0.15; }
    // old blood run down the wall
    for (const dp of drips) {
      const dxm = u - dp.x;
      if (Math.abs(dxm) > dp.w || v > dp.y + 0.05 || v < dp.y - dp.len) continue;
      const lane = Math.floor((dxm + dp.w) / (dp.w * 2) * dp.n);
      const lx = -dp.w + (lane + 0.5) * (dp.w * 2 / dp.n) + (hash2(lane, 3, seed) - 0.5) * 0.01;
      const runLen = dp.len * (0.35 + hash2(lane, 7, seed) * 0.65);
      const wid = 0.004 + hash2(lane, 9, seed) * 0.005;
      const along = dp.y - v;
      if (along < runLen && Math.abs(dxm - lx) < wid * (1 + (along > runLen - 0.02 ? 0.8 : 0))) {
        c = mixc(c, C('#2c0605'), 0.8 * (1 - along / runLen * 0.4)); o.r = 0.3;
      }
      // splash at the top
      if (Math.hypot(dxm, (v - dp.y) * 1.4) < dp.w * 0.7 * (0.6 + fbm(u * 60, v * 60, seed + 5) * 0.7)) { c = mixc(c, C('#300606'), 0.75); o.r = 0.4; }
    }
    c = mul(c, 0.92 + hash2(x, y, seed + 501) * 0.16);
    o.c = c; o.h = ht + (hash2(x, y, seed + 9) - 0.5) * 0.04;
  }, { rough: true });
}

// ---------------------------------------------------------------- floor
// Long boards (13 cm), staggered butt joints, dirt in the traffic paths,
// a dark old stain spreading under the table, cigarette burns.
export function floorTexture(wm, dm, ppm = 110) {
  const w = Math.round(wm * ppm), h = Math.round(dm * ppm);
  const FLOOR = C('#2e1c12');
  return paint(w, h, (x, y, o) => {
    const u = x / ppm, z = y / ppm;
    const PW = 0.13, plank = Math.floor(u / PW), pu = ((u % PW) + PW) % PW;
    const off = hash2(plank, 1, 3) * 1.6;
    const seg = Math.floor((z + off) / 1.6);
    let c = mul(FLOOR, 0.7 + hash2(plank, seg, 9) * 0.5);
    let ht = 0.6;
    if (pu < 0.006) { c = mul(c, 0.3); ht = 0.2; }
    if ((((z + off) % 1.6) + 1.6) % 1.6 < 0.008) { c = mul(c, 0.4); ht = 0.25; }
    const g = fbm(u * 40, z * 2.5, 17 + plank, 3);
    c = mul(c, 0.75 + g * 0.5);
    ht += (g - 0.5) * 0.15;
    // nail heads
    const nz = (((z + off) % 1.6) + 1.6) % 1.6;
    if ((nz < 0.03 || nz > 1.57) && Math.abs(pu - 0.065) > 0.035 && Math.abs(pu - 0.065) < 0.042) { c = C('#0c0a08'); ht = 0.7; }
    const dirt = fbm(u * 0.9, z * 0.9, 71);
    if (dirt > 0.58) c = mixc(c, C('#100907'), (dirt - 0.58) * 2);
    // the stain under the table (centre of the room)
    const cx = wm / 2, cz = dm * 0.42;
    const r = Math.hypot((u - cx) / 1.4, (z - cz) / 1.0) + (fbm(u * 2, z * 2, 91) - 0.5) * 0.6;
    if (r < 0.75) { c = mixc(c, C('#2a0606'), 0.7 * smoothstep(0.75, 0.55, r)); }
    // cigarette burns
    const bh = hash2(Math.floor(u * 6), Math.floor(z * 6), 404);
    if (bh > 0.985) {
      const bx = (Math.floor(u * 6) + 0.5) / 6, bz = (Math.floor(z * 6) + 0.5) / 6;
      if (Math.hypot(u - bx, z - bz) < 0.012) { c = C('#080504'); ht = 0.45; }
    }
    o.r = 0.55 + fbm(u * 3, z * 3, 33) * 0.4;
    o.c = mul(c, 0.92 + hash2(x, y, 5) * 0.16); o.h = ht;
  }, { rough: true });
}

// ---------------------------------------------------------------- ceiling
export function ceilingTexture(wm, dm, ppm = 70) {
  const w = Math.round(wm * ppm), h = Math.round(dm * ppm);
  const CEIL = C('#2a1a12');
  return paint(w, h, (x, y, o) => {
    const u = x / ppm, z = y / ppm;
    const PW = 0.11, plank = Math.floor(u / PW), pu = ((u % PW) + PW) % PW;
    let c = mul(CEIL, 0.75 + hash2(plank, 3, 8) * 0.5), ht = 0.6;
    if (pu < 0.008) { c = mul(c, 0.35); ht = 0.3; }
    c = mul(c, 0.8 + fbm(u * 30, z * 2, 13, 3) * 0.4);
    const st = fbm(u * 1.2, z * 1.2, 44);
    if (st > 0.6) c = mixc(c, C('#14100a'), 0.6 * smoothstep(0.6, 0.7, st));
    if (Math.abs(st - 0.6) < 0.005) c = mul(c, 0.5);
    // soot over where the lamp hangs
    const r = Math.hypot(u - wm / 2, z - dm * 0.42);
    c = mul(c, 0.45 + smoothstep(0.1, 0.9, r) * 0.55);
    o.c = c; o.h = ht; o.r = 0.9;
  });
}

// ---------------------------------------------------------------- felt
// The table's blood-red baize, laid out over an ellipse (u, v in -1..1):
// nap, a darker ring worn by elbows, stains, cigarette burns, and long
// tears through to the wooden bed, some stitched shut with black thread.
const FELT = C('#5c1019');
const TEARS = [
  { x0: -0.55, y0: 0.25, x1: -0.2, y1: 0.42, w: 0.022, stitched: false },
  { x0: 0.25, y0: -0.48, x1: 0.62, y1: -0.3, w: 0.016, stitched: true },
  { x0: 0.5, y0: 0.4, x1: 0.68, y1: 0.18, w: 0.012, stitched: false },
  { x0: -0.72, y0: -0.15, x1: -0.6, y1: -0.42, w: 0.014, stitched: true },
];
export function feltTexture(rx, rz, ppm = 380) {
  const w = Math.round(rx * 2 * ppm), h = Math.round(rz * 2 * ppm);
  return paint(w, h, (x, y, o) => {
    const u = (x / w) * 2 - 1, v = (y / h) * 2 - 1; // -1..1 across the ellipse
    const r = Math.hypot(u, v);
    const X = u * rx, Y = v * rz;
    let c = mul(FELT, 0.85 + fbm(X * 6, Y * 6, 301) * 0.3);
    let ht = 0.5 + (fbm(X * 40, Y * 40, 3, 2) - 0.5) * 0.08; // nap
    // the lamp has bleached the middle; elbows wore a ring near the rail
    c = mul(c, 1 + smoothstep(0.7, 0.1, r) * 0.08);
    const ring = smoothstep(0.75, 0.88, r) * smoothstep(1.0, 0.9, r) * fbm(X * 3, Y * 3, 77);
    c = mixc(c, mul(FELT, 0.55), ring * 0.9);
    // spills: whiskey, wine, blood
    const sp = fbm(X * 2.4 + 3, Y * 2.4, 88);
    if (sp > 0.64) c = mixc(c, C('#2a0607'), smoothstep(0.64, 0.74, sp) * 0.75);
    if (Math.abs(sp - 0.645) < 0.004) c = mul(c, 0.7);
    // cigarette burns: small black holes with brown halos
    for (let i = 0; i < 9; i++) {
      const bx = (hash2(i, 1, 61) * 2 - 1) * 0.75 * rx, by = (hash2(i, 2, 61) * 2 - 1) * 0.75 * rz;
      const d = Math.hypot(X - bx, Y - by);
      if (d < 0.016) c = mixc(c, C('#3a1a0c'), smoothstep(0.016, 0.006, d) * 0.8);
      if (d < 0.005) { c = C('#0a0404'); ht = 0.3; }
    }
    // tears
    for (const t of TEARS) {
      const ax = t.x0 * rx, ay = t.y0 * rz, bx = t.x1 * rx, by = t.y1 * rz;
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
      const k = clamp(((X - ax) * dx + (Y - ay) * dy) / L2, 0, 1);
      const px = ax + dx * k, py = ay + dy * k;
      const jag = (fbm(k * 40, 1, 909) - 0.5) * 0.012;
      const d = Math.hypot(X - px, Y - py) + jag;
      const wk = t.w * Math.sin(Math.PI * Math.min(1, k * 1.1)) * (t.stitched ? 0.5 : 1);
      if (d < wk) { c = mixc(C('#2a180c'), C('#4a2e1a'), fbm(X * 80, Y * 8, 5)); ht = 0.1; o.r = 0.8; }
      else if (d < wk + 0.006) { c = mixc(c, C('#c09080'), 0.3); ht = 0.65; } // frayed fibres
      if (t.stitched && ((k * 30) % 1) < 0.18 && Math.abs(d) < t.w * 0.9) c = C('#0c0606');
    }
    o.c = mul(c, 0.94 + hash2(x, y, 9) * 0.12); o.h = ht;
    o.r = 0.95;
  });
}

// ---------------------------------------------------------------- tileables
export function woodTexture(seed = 1, base = '#3e2417', size = 512) {
  const B0 = C(base), BL = mul(B0, 1.45), BD = mul(B0, 0.45);
  return paint(size, size, (x, y, o) => {
    const u = x / size, v = y / size;
    // tileable grain: periodic in u, the noise in v wraps by mirroring
    const g = (Math.sin((u * 6 + fbm(Math.sin(v * Math.PI * 2) * 2 + 5, u * 3, seed, 3) * 1.5) * Math.PI * 2) * 0.5 + 0.5);
    const fine = vnoise(u * 400 % 400, v * 6, seed + 3);
    let c = mixc(BD, BL, g * 0.4 + fine * 0.25 + 0.15);
    o.c = c; o.h = 0.5 + g * 0.1 + fine * 0.05; o.r = 0.5 + fine * 0.3;
  }, { rough: true });
}

export function leatherTexture(base = '#3a1b12', size = 256) {
  const B0 = C(base);
  return paint(size, size, (x, y, o) => {
    // cell pattern: pebbled hide, cracked where it's dried out
    const cell = vnoise((x % size) / 8, (y % size) / 8, 5);
    const crack = Math.abs(vnoise(x / 24, y / 24, 9) - 0.5) < 0.02;
    let c = mul(B0, 0.8 + cell * 0.4);
    if (crack) c = mul(c, 0.5);
    o.c = c; o.h = 0.5 + cell * 0.2 - (crack ? 0.3 : 0); o.r = crack ? 0.9 : 0.45 + cell * 0.2;
  }, { rough: true });
}

// rusted, painted steel (the back door)
export function doorTexture(w = 256, h = 512) {
  return paint(w, h, (x, y, o) => {
    const u = x / w, v = y / h;
    let c = mixc(C('#3f3832'), C('#5a5048'), fbm(u * 6, v * 12, 4));
    let ht = 0.5;
    const rust = fbm(u * 8, v * 8, 19);
    if (rust > 0.55) { c = mixc(c, C('#5a2a12'), smoothstep(0.55, 0.7, rust)); ht = 0.45 + rust * 0.2; }
    // panels
    const inP = (a, b, c2, d) => u > a && u < b && v > c2 && v < d;
    if (inP(0.12, 0.88, 0.08, 0.42) || inP(0.12, 0.88, 0.55, 0.92)) ht += 0.12;
    // the bloody handprint, dragged down
    const hx = 0.35, hy = 0.52;
    const dx = (u - hx) * 1.0, dy = (v - hy) * 0.5;
    const palm = Math.hypot(dx * 1.1, dy * 1.4) < 0.045;
    let finger = false;
    for (let f = 0; f < 4; f++) {
      const fx = hx - 0.045 + f * 0.03, fy0 = hy - 0.05, fy1 = fy0 - 0.06 + Math.abs(f - 1.5) * 0.012;
      if (Math.abs(u - fx) < 0.011 && (v - hy) * 0.5 > (fy1 - hy) * 0.5 && v < hy) finger = true;
    }
    const drag = Math.abs(u - hx) < 0.05 && v > hy && v < hy + 0.18 * (0.6 + vnoise(u * 60, 1, 3) * 0.5);
    if (palm || finger || drag) { c = mixc(c, C('#3a0606'), drag ? 0.6 : 0.85); o.r = 0.35; }
    o.c = mul(c, 0.9 + hash2(x, y, 2) * 0.2); o.h = ht; if (!(palm || finger || drag)) o.r = 0.55 + rust * 0.4;
  }, { rough: true });
}

// ---------------------------------------------------------------- printed things
export function textTexture(w, h, draw) {
  const c = canvas(w, h);
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function noticeTexture(lines, seed, { paper = '#8a8070', ink = '#1c1410', w = 128, h = 160 } = {}) {
  const rnd = seededRandom(seed);
  return textTexture(w, h, (g) => {
    g.fillStyle = paper; g.fillRect(0, 0, w, h);
    const img = g.getImageData(0, 0, w, h), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const x = (i / 4) % w, y = (i / 4 / w) | 0;
      const f = 0.75 + fbm(x / 20, y / 20, seed) * 0.4 - (y / h) * 0.15;
      d[i] *= f; d[i + 1] *= f; d[i + 2] *= f * 0.92;
    }
    g.putImageData(img, 0, 0);
    g.fillStyle = ink; g.textAlign = 'center';
    let y = 26;
    for (const [txt, size] of lines) {
      g.font = `${size}px Georgia, serif`;
      g.fillText(txt, w / 2 + (rnd() - 0.5) * 3, y);
      y += size + 8;
    }
    // stains and a torn corner
    g.fillStyle = 'rgba(60,30,10,0.25)';
    g.beginPath(); g.arc(w * rnd(), h * (0.5 + rnd() * 0.5), 10 + rnd() * 16, 0, 7); g.fill();
    g.globalCompositeOperation = 'destination-out';
    g.beginPath(); g.moveTo(w, h - 24); g.lineTo(w - 20, h); g.lineTo(w, h); g.fill();
  });
}
