// The room around the table: rain on the street and the high windows, a
// gutter overflowing, thunder heard through stone, the old wiring humming,
// a bulb arcing in a loose socket, the timbers settling; the death camera's
// static and its pan motor. Loops are rendered once, stereo, and crossfaded
// seamless.

import { env, at, damp, modes, Biquad } from '../dsp.js';
import { GLASS, FLOOR } from './materials.js';

const TAU = Math.PI * 2;
// the building's timbers: long, heavy, slow
const BEAM = modes(5101, 55, 1600, 26, 18, 0.5);
// a window pane in a lead frame
const PANE = modes(5202, 180, 6000, 22, 120, 0.35);

// a drop on the glass: a tiny tick with a ring of the pane in it (inline,
// cheap: there are thousands)
function glassTick(d, sr, i0, a, f, r) {
  const n = Math.min(d.length - i0, Math.round(sr * 0.006));
  const tau = sr * 0.0012, w = TAU * f / sr;
  for (let i = 0; i < n; i++) d[i0 + i] += a * Math.exp(-i / tau) * (Math.sin(w * i) * 0.6 + (r() * 2 - 1) * 0.4 * Math.exp(-i / (tau * 0.3)));
}
// a bubble (see body.js): the gutter, a puddle
function bubble(d, sr, i0, f, a) {
  const tau = Math.max(0.002, 9 / f), n = Math.min(d.length - i0, Math.ceil(tau * sr * 4));
  let ph = 0;
  for (let i = 0; i < n; i++) { const s = i / sr; ph += TAU * f * (1 + 0.6 * s / (tau * 3)) / sr; d[i0 + i] += a * Math.sin(ph) * Math.exp(-s / tau) * Math.min(1, s / 0.0003); }
}

export const AMBIENCE = {
  // rain, steady, 8 s loop: the roar of it on the street through the walls
  // (low, wide), the patter on the high windows (bright, close, each side
  // its own), and a gutter running over somewhere to the left
  rain: { len: 7.0, vars: 1, ch: 2, fn: (p) => {
    const sr = p.sr;
    for (let c = 0; c < 2; c++) {
      const q = p.channel(c);
      q.air(0, 7, () => 1, [['lp', 1800, 0, 0.6], ['hp', 120, 0, 0.6], ['peak', 500, 0, 0.8, 4]], 0.5, { color: 1, grain: 0.25, grainLen: 900 });
      // the patter on the glass
      const d = q.d, r = () => q.rand();
      let t = 0;
      while (t < 7) {
        glassTick(d, sr, Math.round(t * sr), 0.02 + 0.05 * Math.pow(r(), 3), 2500 + r() * 4000, r);
        t += -Math.log(1 - r() * 0.999) / 40;
      }
      // the gutter: water running over a lip, bubbling
      t = 0;
      const gg = c === 0 ? 1 : 0.45;
      while (t < 7) {
        const burst = 0.5 + 0.5 * Math.sin(TAU * t / 3 + c);
        bubble(d, sr, Math.round(t * sr), 350 + r() * 900, 0.04 * gg * (0.4 + burst) * (0.3 + r()));
        t += r() * 0.06 + 0.02;
      }
      // the odd heavy drop from the ceiling into a puddle
      for (let k = 0; k < 3; k++) bubble(d, sr, Math.round(r() * 6.5 * sr), 900 + r() * 1200, 0.08);
    }
    p.highpass(40);
    return p.loop(0.8, 0.7);
  } },
  // thunder through stone: near ones crack before they roll; the rest is a
  // long, uneven rumble with the windows rattling in their frames
  thunder: { len: 7.0, vars: 3, ch: 2, sr: 16000, fn: (p, v) => {
    const near = v === 0;
    for (let c = 0; c < 2; c++) {
      const q = p.channel(c);
      if (near) {
        q.air(0, 0.4, env.ad(0.004, 0.08), [['lp', 2500, 900, 0.7]], 0.6, { grain: 0.9, grainLen: 60 });
        q.thump(0, 70, 30, 0.5, 0.4, 0.2, { attack: 0.02 });
      }
      // the rumble: the bolt's segments arriving one after another, each a
      // swell of brown noise; the whole darkening as it rolls away
      const n = q.n, e = new Float32Array(n);
      let t = near ? 0.05 : q.range(0.1, 0.5);
      for (let k = 0; k < 16; k++) {
        const dur = q.range(0.6, 2.2), g = q.range(0.3, 1) * Math.exp(-t / 2.2), pk = q.range(0.05, 0.3);
        const i0 = q.idx(t), m = Math.min(n - i0, q.samples(dur));
        for (let i = 0; i < m; i++) { const u = i / m; e[i0 + i] += g * (u < pk ? Math.sin(u / pk * Math.PI / 2) : (1 - (u - pk) / (1 - pk)) ** 2); }
        t += q.range(0.08, 0.45);
      }
      const f = new Biquad(q.sr);
      let b0 = 0, gr = 1, gc = 0;
      for (let i = 0; i < n; i++) {
        if ((i & 63) === 0) f.set('lp', 520 * Math.exp(-i / q.sr / 2.5) + 110, 0.8);
        b0 = (b0 + 0.02 * q.noise()) / 1.02;
        if (--gc <= 0) { gr = 0.3 + 1.2 * q.rand(); gc = 400 + q.rand() * 2400; }
        q.d[i] += f.tick(b0 * 3.5 * e[i] * gr);
      }
      // the windows rattling where it peaks
      for (let k = 0; k < 10; k++) q.strike(q.range(0.05, 1.6), damp(at(PANE, q.rand()), 0.15), q.range(0.01, 0.04), 0.0004, { click: 0.05 });
    }
    p.highpass(22);
    return p.finish(0.5, near ? 0.95 : 0.8);
  } },
  // a drop off the ceiling into a puddle on the boards
  drip: { len: 0.3, vars: 5, fn: (p) => {
    bubble(p.d, p.sr, 0, p.range(800, 2400), 0.4);
    p.click(0, 0.2, 0.0001);
    p.highpass(200); return p.finish(0.1, 0.4);
  } },
  // the building settling: a timber shifting on its bearing
  creak: { len: 1.6, vars: 3, sr: 24000, fn: (p) => {
    const dur = p.range(0.7, 1.2);
    const e = p.stickSlip(dur, (s, q) => 25 + 70 * Math.sin(q * Math.PI) + 15 * p.gauss(), (s, q) => Math.sin(q * Math.PI) ** 1.5, { jitter: 0.3, ampJit: 0.5, width: 0.0006 });
    p.modal(0, e, BEAM, 0.5); p.modal(0, e, FLOOR, 0.2);
    p.highpass(30); return p.finish(0.3, 0.6);
  } },
  // the old wiring: 60 Hz and its odd harmonics, a transformer's buzz in it,
  // slowly wavering with the load; 4 s loop, a whole number of cycles
  hum: { len: 4.5, vars: 1, sr: 16000, fn: (p) => {
    const d = p.d, n = d.length;
    for (let i = 0; i < n; i++) {
      const s = i / p.sr, w = TAU * 60 * s, load = 1 + 0.15 * Math.sin(TAU * s / 2) + 0.05 * Math.sin(TAU * s * 0.75); // (periods that divide the 4 s loop)
      d[i] = load * (Math.sin(w) * 0.5 + Math.sin(2 * w + 0.4) * 0.35 + Math.sin(3 * w + 1.2) * 0.2 + Math.sin(5 * w + 0.3) * 0.08 + Math.tanh(4 * Math.sin(2 * w)) * 0.05);
    }
    p.air(0, 4.5, () => 1, [['bp', 2400, 0, 1.5]], 0.008, { grain: 0.8, grainLen: 800 });
    p.highpass(30);
    return p.loop(0.5, 0.7);
  } },
  // a bulb arcing in a loose socket: crackling at the mains, the filament's
  // buzz, the relay of it catching
  flicker: { len: 0.6, vars: 4, fn: (p) => {
    const dur = p.range(0.15, 0.4);
    let t = 0;
    while (t < dur) { p.click(t, p.range(0.1, 0.6), p.range(0.00003, 0.0002)); t += 1 / 120 * p.range(0.5, 1.5); }
    const d = p.d;
    for (let i = 0; i < p.samples(dur); i++) { const s = i / p.sr; d[i] += 0.15 * Math.sin(Math.PI * s / dur) * Math.tanh(3 * Math.sin(TAU * 120 * s)) * (0.6 + 0.4 * p.noise()); }
    p.highpass(80); return p.finish(0.4, 0.55);
  } },
  // the death camera's screen: analogue snow through a small speaker, the
  // 60 Hz vertical buzz in it; 2 s loop
  static: { len: 2.5, vars: 1, sr: 24000, fn: (p) => {
    p.air(0, 2.5, () => 1, [['hp', 250, 0, 0.7], ['lp', 7500, 0, 0.7], ['peak', 2800, 0, 1, 5]], 0.5);
    const d = p.d;
    for (let i = 0; i < d.length; i++) { const s = i / p.sr; d[i] *= 0.75 + 0.25 * Math.sign(Math.sin(TAU * 60 * s)); d[i] += 0.04 * Math.tanh(5 * Math.sin(TAU * 60 * s)); }
    return p.loop(0.5, 0.6);
  } },
  // the CCTV head panning: a small geared motor, a click at each end
  servo: { len: 0.8, vars: 3, fn: (p) => {
    const dur = p.range(0.45, 0.6), f0 = p.range(240, 300);
    p.strike(0, damp(PANE, 0.1), 0.15, 0.0001, { click: 0.2 });
    const d = p.d; let ph = 0, ph2 = 0;
    for (let i = 0; i < p.samples(dur); i++) {
      const s = i / p.sr, q = s / dur, F = f0 * (0.8 + 0.2 * Math.min(1, q * 6));
      ph += TAU * F / p.sr; ph2 += TAU * F * 4.2 / p.sr;
      d[p.idx(0.01) + i] += 0.12 * Math.min(1, q * 20, (1 - q) * 20) * (Math.tanh(3 * Math.sin(ph)) * 0.6 + Math.sin(ph2) * 0.3 + p.noise() * 0.15);
    }
    p.strike(dur + 0.01, damp(PANE, 0.1), 0.2, 0.0001, { click: 0.3 });
    p.filter('bp', 1200, 0.6);
    return p.finish(0.3, 0.45);
  } },
};
