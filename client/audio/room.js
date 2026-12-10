// room.js: the club's acoustics. The bar is a low basement room, about 9 m
// by 7 m and 3.2 m high: panelled walls, bottles behind the bar, curtains,
// old boards under a rug, plaster and pipes overhead. Its impulse response
// is built the way acousticians model a room:
//   - the early reflections by the image-source method: every mirror image
//     of the source in the walls, floor and ceiling up to third order, each
//     arriving late by its extra path, quieter by its distance and by what
//     each surface it bounced off kept, darker for every bounce, and coming
//     from its own direction (so each ear gets it at its own time and level);
//   - the late tail as dense noise decaying at a different rate in each
//     band (the lows hang on for a second, the highs die in a third of one),
//     decorrelated between the ears;
//   - the room's lowest axial modes ringing under it, the boom a gunshot
//     wakes in a small room.
// Used as the shared reverb (a ConvolverNode) and, by FFT convolution, to
// bake the room into the gunshot.

import { TAU, rng, lp1 } from './dsp.js';

export const ROOM = {
  size: [9.0, 3.2, 7.0],              // x (width), y (height), z (depth), m
  src: [4.5, 1.0, 3.3],               // the table
  lis: [4.15, 1.22, 4.55],            // a seat at it, facing the table (-z)
  // pressure reflection coefficients: walls, floor, ceiling
  refl: { x: 0.78, y0: 0.82, y1: 0.86, z: 0.8 },
  t60: [1.05, 0.86, 0.64, 0.36],      // <250 Hz, 250-1k, 1k-4k, >4k
};
const C = 343;

// every image source to `order`: [{ dt, g, n (bounces), az }]
export function reflections(order = 3, R = ROOM) {
  const [Lx, Ly, Lz] = R.size, s = R.src, l = R.lis;
  const out = [];
  const d0 = Math.hypot(s[0] - l[0], s[1] - l[1], s[2] - l[2]);
  const axis = (L, xs, m, p) => ({ pos: (1 - 2 * p) * xs + 2 * m * L, lo: Math.abs(m - p), hi: Math.abs(m) });
  for (let mx = -order; mx <= order; mx++) for (let px = 0; px < 2; px++) {
    const X = axis(Lx, s[0], mx, px);
    for (let my = -order; my <= order; my++) for (let py = 0; py < 2; py++) {
      const Y = axis(Ly, s[1], my, py);
      for (let mz = -order; mz <= order; mz++) for (let pz = 0; pz < 2; pz++) {
        const Z = axis(Lz, s[2], mz, pz);
        const n = X.lo + X.hi + Y.lo + Y.hi + Z.lo + Z.hi;
        if (n === 0 || n > order) continue;
        const dx = X.pos - l[0], dy = Y.pos - l[1], dz = Z.pos - l[2], dist = Math.hypot(dx, dy, dz);
        const g = Math.pow(R.refl.x, X.lo + X.hi) * Math.pow(R.refl.y0, Y.lo) * Math.pow(R.refl.y1, Y.hi) * Math.pow(R.refl.z, Z.lo + Z.hi) * d0 / dist;
        // azimuth seen by a listener facing -z: + to the right
        out.push({ dt: (dist - d0) / C, g, n, az: Math.atan2(dx, -dz) });
      }
    }
  }
  return out.sort((a, b) => a.dt - b.dt);
}

// the room's impulse response, stereo, without the direct sound.
// Normalised so its energy equals a unit impulse's.
export function roomIR(sr, opt = {}) {
  const R = opt.room || ROOM, len = opt.len ?? 1.5, seed = opt.seed ?? 4242;
  const n = Math.round(sr * len), L = new Float32Array(n), Rt = new Float32Array(n);
  const r = rng(seed);
  // ---- early: image sources, grouped by bounce count, each group darkened
  const ord = 3, groups = [];
  for (let k = 0; k <= ord; k++) groups.push([new Float32Array(n), new Float32Array(n)]);
  const pre = 0.0015;                            // nothing before the direct sound arrives
  for (const e of reflections(ord, R)) {
    const sa = Math.sin(e.az), ca = Math.cos(e.az);
    const itd = 0.00066 * sa;                    // the far ear hears it later...
    const gl = Math.sqrt(0.5 * (1 - 0.75 * sa)), gr = Math.sqrt(0.5 * (1 + 0.75 * sa));
    const back = ca < 0 ? 0.8 : 1;               // ...and the head shades what comes from behind
    for (const [buf, g, dt] of [[groups[e.n][0], gl, -itd / 2], [groups[e.n][1], gr, itd / 2]]) {
      const tt = (pre + e.dt + dt) * sr, i = Math.floor(tt), f = tt - i;
      if (i + 1 >= n || i < 0) continue;
      const a = e.g * g * back * (r() < 0.5 ? 1 : 0.92); // surfaces are not perfectly flat
      buf[i] += a * (1 - f); buf[i + 1] += a * f;
    }
  }
  for (let k = 1; k <= ord; k++) for (const b of groups[k]) {
    const fc = 11000 * Math.pow(0.62, k - 1);   // every bounce loses top end
    lp1(b, sr, fc); lp1(b, sr, fc * 1.4);
    for (let i = 0; i < n; i++) (b === groups[k][0] ? L : Rt)[i] += b[i];
  }
  // ---- late: decorrelated noise, each band its own decay
  const cuts = [250, 1000, 4000];
  const tail = (d, sd) => {
    const rr = rng(sd);
    const x = new Float32Array(n);
    // the tail rises as reflections thicken: from 8 ms, full by 70 ms
    for (let i = 0; i < n; i++) { const s = i / sr; x[i] = (rr() * 2 - 1) * Math.min(1, Math.max(0, (s - 0.008) / 0.062)) ** 1.5; }
    // split into four bands that sum back to the whole (complementary)
    const bands = [];
    let rest = x;
    for (const fc of cuts) {
      const lo = lp1(lp1(rest.slice(), sr, fc), sr, fc);
      const hi = new Float32Array(n); for (let i = 0; i < n; i++) hi[i] = rest[i] - lo[i];
      bands.push(lo); rest = hi;
    }
    bands.push(rest);
    for (let b = 0; b < 4; b++) {
      const k = 6.9078 / R.t60[b], B = bands[b], gb = [0.55, 0.9, 0.9, 0.75][b]; // (balanced so the bass rings longer, not louder)
      for (let i = 0; i < n; i++) d[i] += 0.16 * gb * B[i] * Math.exp(-k * i / sr);
    }
  };
  tail(L, seed + 1); tail(Rt, seed + 2);
  // ---- the room's axial modes, the low boom
  const [Lx, Ly, Lz] = R.size;
  const modes = [];
  for (const Ld of [Lx, Ly, Lz]) for (let m = 1; m <= 3; m++) { const f = m * C / (2 * Ld); if (f > 30 && f < 140) modes.push(f); }
  for (const f of modes) {
    const k = 6.9078 / (R.t60[0] * 1.1), ph = r() * TAU, phr = ph + (r() - 0.5) * 1.2, a = 0.003 * (0.6 + 0.4 * r()); // (a steady tone on a mode rings it up: keep them a colour, not a boom)
    for (let i = 0; i < n; i++) {
      const s = i / sr, e = a * Math.exp(-k * s) * Math.min(1, Math.max(0, (s - 0.004) / 0.03)); // (built up by the first reflections)
      L[i] += e * Math.sin(TAU * f * s + ph); Rt[i] += e * Math.sin(TAU * f * s + phr);
    }
  }
  // ---- normalise to unit energy, fade the end
  let E = 0;
  for (let i = 0; i < n; i++) E += L[i] * L[i] + Rt[i] * Rt[i];
  const g = E > 0 ? 1 / Math.sqrt(E / 2) : 1, fo = Math.round(sr * 0.05);
  for (let i = 0; i < n; i++) { const f = i > n - fo ? (n - i) / fo : 1; L[i] *= g * f; Rt[i] *= g * f; }
  return [L, Rt];
}
