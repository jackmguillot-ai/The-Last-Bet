// The revival rig: an iron yoke on a chain from a winch in the dark, a
// steel helmet, a transformer, and the arc. Long sounds (the descent, the
// hum, a shock) are rendered long and cut to the length asked for.

import { env, at, damp, modes } from '../dsp.js';
import { STEEL, STEEL_SMALL, BRASS_SMALL, cloth } from './materials.js';

const TAU = Math.PI * 2;
// the yoke: heavy cast iron, rings for a long time hanging free
const IRON = modes(4101, 150, 9000, 42, 320, 0.32);
// a chain link: small, many of them, knocking together
const LINK = modes(4202, 1300, 12000, 14, 160, 0.25);
// the helmet: a pressed steel bowl lined with leather
const HELMET = modes(4303, 380, 9000, 22, 90, 0.3);
const STRAP = modes(4404, 180, 3000, 14, 10, 0.4);

// a geared DC motor: the armature's hum at the commutator rate f(s), the
// gear mesh well above it, the brushes hissing; amp(s, q)
function motor(p, t, dur, f, amp, g) {
  const d = p.d, i0 = p.idx(t), n = Math.min(d.length - i0, p.samples(dur));
  let ph = 0, ph2 = 0, lpn = 0;
  for (let i = 0; i < n; i++) {
    const s = i / p.sr, q = i / n, F = f(s, q), A = amp(s, q) * g;
    ph += TAU * F / p.sr; ph2 += TAU * F * 7.5 / p.sr;
    // the armature: a buzzy, slightly clipped wave rich in harmonics
    const hum = Math.tanh(2.2 * (Math.sin(ph) + 0.5 * Math.sin(2 * ph + 0.4) + 0.3 * Math.sin(3 * ph + 1.1)));
    const mesh = Math.sin(ph2) * (0.6 + 0.4 * Math.sin(ph * 0.5));
    lpn += (p.noise() - lpn) * 0.5;
    d[i0 + i] += A * (0.5 * hum + 0.25 * mesh + 0.25 * lpn * (0.5 + 0.5 * Math.sin(ph * 2)));
  }
}
// a chain paying through a pulley: links knocking at rate r(s), the sheave squeaking
function chain(p, t, dur, r, g, up) {
  let tt = t;
  while (tt < t + dur) {
    const q = (tt - t) / dur, k = Math.sin(Math.PI * Math.min(1, q * 1.15)) ** 0.5;
    p.strike(tt, at(LINK, p.rand()), g * k * p.range(0.3, 1), 0.00004, { click: 0.15 });
    if (p.rand() < 0.4) p.strike(tt + p.range(0.003, 0.01), damp(LINK, 0.5), g * k * 0.3, 0.00004, { click: 0.05 });
    tt += 1 / r(tt - t, q) * p.range(0.8, 1.2);
  }
  const sq = p.stickSlip(dur, (s, q) => 420 + 120 * Math.sin(s * (up ? 7 : 5)), (s, q) => Math.sin(Math.PI * q) * 0.12, { jitter: 0.05, ampJit: 0.6, width: 0.00006 });
  p.modal(t, sq, damp(STEEL, 0.5), g * 0.4);
}
// a mains transformer under load: magnetostriction hums at twice the mains
// (120 Hz) and its harmonics, the laminations buzzing when it's driven hard
function mains(p, t, dur, amp, g, drive = 1.5) {
  const d = p.d, i0 = p.idx(t), n = Math.min(d.length - i0, p.samples(dur));
  const ph0 = p.rand() * TAU;
  for (let i = 0; i < n; i++) {
    const s = i / p.sr, q = i / n, A = amp(s, q) * g, w = TAU * 120 * s + ph0;
    const x = Math.sin(w) + 0.45 * Math.sin(2 * w + 0.3) + 0.25 * Math.sin(3 * w + 1) + 0.3 * Math.sin(w / 2);
    d[i0 + i] += A * Math.tanh(drive * x * (0.6 + amp(s, q) * 0.6));
  }
}
// an arc: it dies and re-strikes every half cycle of the mains (120 Hz),
// each strike a crack of plasma; between them the air tears and fizzes
function arc(p, t, dur, power, g) {
  const d = p.d, i0 = p.idx(t), n = Math.min(d.length - i0, p.samples(dur));
  let period = 0, lp = 0, hp = 0, x1 = 0;
  for (let i = 0; i < n; i++) {
    const s = i / p.sr, q = i / n;
    const e = Math.min(1, s / 0.004) * (q > 0.9 ? (1 - q) / 0.1 : 1);
    // the re-strike, each half cycle, irregular
    if (--period <= 0) {
      period = Math.round(p.sr / 120 * p.range(0.85, 1.15));
      const a = g * power * p.range(0.3, 1);
      const L = Math.round(p.sr * p.range(0.0008, 0.003));
      for (let k = 0; k < L && i + k < n; k++) d[i0 + i + k] += a * p.noise() * Math.exp(-k / (L * 0.3)) * e;
    }
    // the plasma: broadband noise ripped at the mains, fizz on top
    const x = p.noise();
    hp = x - x1; x1 = x;
    lp += (x - lp) * 0.08;
    const rip = 0.5 + 0.5 * Math.abs(Math.sin(TAU * 60 * s + p.noise() * 0.3));
    d[i0 + i] += g * power * e * (0.35 * hp * rip + 0.5 * lp * rip * rip);
  }
  // sharp sparks thrown off, thicker at the start
  const N = Math.round(dur * 60 * power);
  for (let k = 0; k < N; k++) { const tt = t + Math.pow(p.rand(), 1.5) * dur; p.click(tt, g * power * p.range(0.3, 1.2), p.range(0.00003, 0.0002)); }
}

export const RIG = {
  // let go of overhead: iron on iron, a long ring, the chain shaking
  rigClank: { len: 3.0, vars: 2, fn: (p) => {
    p.strike(0, IRON, 0.8, 0.0002, { click: 0.4 });
    p.strike(0.004, damp(STEEL, 0.4), 0.3, 0.0001, { click: 0 });
    p.thump(0, 110, 60, 0.3, 0.12, 0.03);
    chain(p, 0.01, 0.5, (s) => 40 - 50 * s, 0.25, false);
    p.highpass(40); return p.finish(0.4, 0.85);
  } },
  // the winch paying out (dur cut by the player)
  rigDown: { len: 2.6, vars: 2, fn: (p) => {
    const L = 2.5;
    motor(p, 0, L, (s, q) => 150 - 40 * q, (s, q) => Math.min(1, s / 0.1) * (q > 0.95 ? (1 - q) * 20 : 1), 0.12);
    chain(p, 0, L, (s, q) => 24 - 6 * q, 0.22, false);
    p.highpass(50); return p.finish(0.3, 0.75);
  } },
  rigUp: { len: 2.6, vars: 2, fn: (p) => {
    const L = 2.5;
    motor(p, 0, L, (s, q) => 110 + 60 * Math.min(1, q * 2), (s, q) => Math.min(1, s / 0.15) * (q > 0.95 ? (1 - q) * 20 : 1), 0.12);
    chain(p, 0, L, (s, q) => 18 + 6 * Math.min(1, q * 2), 0.2, true);
    p.highpass(50); return p.finish(0.3, 0.75);
  } },
  // fetched up short on the chain: the clunk, the links slapping, the
  // whole thing swinging on a creaking shackle
  rigStop: { len: 2.2, vars: 2, fn: (p) => {
    p.strike(0, damp(IRON, 0.4), 0.7, 0.0003, { click: 0.3 });
    p.thump(0, 140, 70, 0.3, 0.08, 0.02);
    chain(p, 0.005, 0.25, (s) => 60 - 120 * s, 0.25, false);
    // the swing: a slow creak each way
    for (let k = 0; k < 3; k++) {
      const t = 0.3 + k * 0.55, e = p.stickSlip(0.3, (s, q) => 90 + 60 * Math.sin(q * Math.PI), (s, q) => Math.sin(q * Math.PI) * 0.4 / (1 + k), { jitter: 0.15, ampJit: 0.4, width: 0.0002 });
      p.modal(t, e, damp(STEEL, 0.3), 0.3);
    }
    p.highpass(50); return p.finish(0.35, 0.75);
  } },
  // the helmet seats on the skull: a dull clunk, the screws biting, a strap pulled hard
  rigClamp: { len: 0.9, vars: 2, fn: (p) => {
    p.strike(0, HELMET, 0.6, 0.002, { click: 0.1 });
    p.thump(0, 180, 90, 0.3, 0.05, 0.015);
    for (let k = 0; k < 3; k++) {
      const t = 0.13 + k * p.range(0.06, 0.08);
      p.strike(t, at(STEEL_SMALL, p.rand()), 0.3, 0.00003, { click: 0.2 });
      p.strike(t + 0.006, damp(BRASS_SMALL, 0.4), 0.1, 0.00004, { click: 0.05 });
    }
    const e = p.stickSlip(0.22, (s, q) => 60 + 140 * q, (s, q) => Math.sin(q * Math.PI) * 0.5, { jitter: 0.2, ampJit: 0.5, width: 0.0003 });
    p.modal(0.36, e, STRAP, 0.6);
    p.strike(0.58, STRAP, 0.25, 0.002, { click: 0 });
    p.highpass(60); return p.finish(0.35, 0.75);
  } },
  // the charge building: the transformer coming up under load, the
  // capacitors' rising whine. 0.65 s rise, held (cut by the player)
  rigHum: { len: 5.0, vars: 1, fn: (p) => {
    const rise = 0.65, L = 4.9;
    const up = (s) => Math.min(1, s / rise) ** 1.5;
    mains(p, 0, L, (s) => 0.25 + 0.75 * up(s), 0.2, 1.2 + 1.5 * 1);
    // the whine: the charging circuit sweeping up, then holding with a waver
    const d = p.d; let ph = 0;
    for (let i = 0; i < p.samples(L); i++) {
      const s = i / p.sr, f = 400 + 2800 * (1 - Math.exp(-s / (rise * 0.6))) + 15 * Math.sin(s * 9);
      ph += TAU * f / p.sr;
      d[i] += 0.025 * up(s) * (Math.sin(ph) + 0.3 * Math.sin(2 * ph));
    }
    // the laminations buzzing and something loose rattling on them
    p.air(0.2, L - 0.2, (s) => up(s), [['bp', 2400, 0, 2]], 0.02, { grain: 0.8, grainLen: 400 });
    p.highpass(60); return p.finish(0.2, 0.6);
  } },
  // a shock: the strike's bang, the arc tearing at the mains, the sparks
  zap: { len: 1.4, vars: 3, fn: (p) => {
    p.friedlander(0, 0.6, 0.0006, 1.3);
    p.thump(0, 95, 40, 0.5, 0.12, 0.04);
    arc(p, 0, 1.35, 1, 0.5);
    mains(p, 0, 1.35, (s, q) => 1 - q * 0.2, 0.15, 3);
    p.highpass(40); return p.finish(0.9, 0.9);
  } },
  // something in the yoke burns out: a hard crack, a shower of sparks
  // dying, the transformer winding down
  rigPop: { len: 1.8, vars: 2, fn: (p) => {
    p.friedlander(0, 1, 0.0009, 1.2);
    p.thump(0, 200, 45, 0.5, 0.18, 0.04);
    p.strike(0.001, damp(IRON, 0.3), 0.4, 0.0001, { click: 0.4 });
    for (let k = 0; k < 70; k++) { const t = 0.02 + Math.pow(p.rand(), 2) * 1.0; p.click(t, p.range(0.05, 0.4) * (1 - t), p.range(0.00002, 0.0001)); }
    // bits landing on the boards
    for (let k = 0; k < 6; k++) p.strike(p.range(0.25, 0.9), at(STEEL_SMALL, p.rand()), 0.08, 0.00004, { click: 0.1 });
    // the hum sagging away
    const d = p.d; let ph = 0;
    for (let i = 0; i < p.samples(1.2); i++) { const s = i / p.sr; ph += TAU * (120 - 70 * s) / p.sr; d[p.idx(0.01) + i] += 0.08 * Math.exp(-s / 0.35) * Math.tanh(2 * Math.sin(ph)); }
    p.highpass(40); return p.finish(0.8, 0.9);
  } },
  // the clamps opening: a hiss of steam off a cooked scalp, the helmet lifting
  rigRelease: { len: 1.2, vars: 2, fn: (p) => {
    p.strike(0, damp(HELMET, 0.6), 0.4, 0.0008, { click: 0.15 });
    p.strike(0.01, STEEL_SMALL, 0.25, 0.00003, { click: 0.2 });
    p.air(0.03, 0.9, env.ad(0.02, 0.35), [['bp', 4200, 2800, 0.8], ['hp', 1500, 0, 0.7]], 0.25, { grain: 0.5, grainLen: 50 });
    // the burnt skin letting go of the lining
    for (let k = 0; k < 12; k++) p.air(0.05 + p.rand() * 0.25, 0.01, env.ad(0.0005, 0.002), [['bp', p.range(2500, 6000), 0, 2]], 0.08);
    cloth(p, 0.1, 0.3, 0.03);
    p.highpass(80); return p.finish(0.4, 0.7);
  } },
  // the red lamp: a heavy relay pulling in, the lamp's choke humming
  exposed: { len: 1.6, vars: 2, fn: (p) => {
    p.strike(0, at(STEEL_SMALL, 0.3), 0.6, 0.00003, { click: 0.4 });
    p.strike(0.003, damp(STEEL, 0.2), 0.3, 0.0002, { click: 0 });
    p.strike(0.012, damp(STEEL_SMALL, 0.5), 0.2, 0.00003, { click: 0.1 });    // the armature bouncing
    mains(p, 0.01, 1.5, (s, q) => Math.min(1, s / 0.03, (1 - q) / 0.25) * Math.exp(-s / 0.9), 0.12, 1.4);
    p.highpass(50); return p.finish(0.3, 0.7);
  } },
};
