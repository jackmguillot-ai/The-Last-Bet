// The club's music, played by real (modelled) instruments rather than
// oscillators: two double basses holding a low D under everything, a wet
// finger on two wine glasses, a broken music box, an old upright piano out of
// tune; and THE LAST BET's drone, a contrabass cluster breathing every four
// seconds.

import { env, modes } from '../dsp.js';

const TAU = Math.PI * 2;
// a double bass's body: a big box of spruce and maple
const BASS_BODY = modes(6101, 55, 3200, 24, 24, 0.55);
// an upright piano's soundboard
const SOUNDBOARD = modes(6202, 70, 4500, 22, 30, 0.45);
// the music box's wooden case
const BOX = modes(6303, 300, 6000, 12, 35, 0.4);

// ---------------------------------------------------------------- bowed string
// Helmholtz motion: the bow drags the string and lets it slip once a period,
// so the bridge feels a sawtooth; the bow's own rosin noise rides on it, the
// player's pressure swells and the pitch wanders a hair. The body filters it.
function bowed(p, t, dur, f0, amp, o = {}) {
  const n = Math.min(p.n - p.idx(t), p.samples(dur)), src = o.into || new Float32Array(n), g = o.gain ?? 0.05;
  let ph = p.rand(), drift = 0, dv = 0, nz = 0;
  const vib = o.vib ?? 0.0015, cents = o.detune ?? 0, k = Math.pow(2, cents / 1200), i0 = o.into ? p.idx(t) : 0;
  for (let i = 0; i < n; i++) {
    const s = i / p.sr, q = i / n;
    if ((i & 63) === 0) dv = p.noise() * 0.00015;
    drift += dv - drift * 0.002;
    const f = f0 * k * (1 + drift + vib * Math.sin(TAU * 4.6 * s + 1));
    ph += f / p.sr; if (ph >= 1) ph -= 1;
    nz += (p.noise() - nz) * 0.3;
    const A = amp(s, q);
    src[i0 + i] += g * A * ((1 - 2 * ph) + 0.12 * nz * (0.4 + A));
  }
  if (!o.into) p.modal(t, src, BASS_BODY, 1, { fj: 0, aj: 0, tj: 0 });
}
// several bows into one buffer, then the body once
function section(p, parts) {
  const src = new Float32Array(p.n);
  for (const [f0, amp, o] of parts) bowed(p, 0, p.n / p.sr, f0, amp, { ...o, into: src });
  p.modal(0, src, BASS_BODY, 1, { fj: 0, aj: 0, tj: 0 });
}

// ---------------------------------------------------------------- piano
// a string struck by a felt hammer: inharmonic partials (stiffness B), the
// strike point's comb, the hammer's softness rolling off the top; two strings
// per note a few cents apart, one dying fast and one lingering (the double
// decay and the beating of an old upright)
function piano(p, t, f0, vel = 0.7, o = {}) {
  const B = o.B ?? 0.0007 * Math.sqrt(f0 / 220), N = Math.min(f0 < 100 ? 20 : 32, Math.floor(Math.min(9000, p.sr * 0.45) / f0));
  const out = [];
  const det = o.detune ?? 4;
  for (let k = 1; k <= N; k++) {
    const fn = k * f0 * Math.sqrt(1 + B * k * k);
    // (struck near an eighth of its length; the fundamental carried by the board)
    const a = Math.abs(Math.sin(Math.PI * k / 8.5)) / Math.pow(k, 0.7) * (1 + 1.5 / k);
    const tau = 1.6 * Math.pow(220 / f0, 0.45) / (1 + fn / 1800);
    const c = (p.rand() * 2 - 1) * det;
    out.push([fn * Math.pow(2, c / 2400), a, tau], [fn * Math.pow(2, -c / 2400), a * 0.35, tau * 3.5]);
  }
  // (the felt's contact time is the hammer's tone: soft and long when played
  // quietly, short and bright when hard)
  const contact = 0.0017 - 0.0012 * vel;
  p.modal(t, p.pulse(contact), out, 0.5 * vel, { fj: 0, aj: 0.1, tj: 0.05 });
  p.modal(t, p.pulse(contact * 1.5), SOUNDBOARD, 0.25 * vel);
  p.thump(t, 140, 90, 0.04 * vel, 0.03, 0.01);                               // the action's knock
}

// ---------------------------------------------------------------- music box
// a steel comb tine: a clamped bar (cantilever: 1, 6.27, 17.55 x f), plucked
// by a pin; the case sings along
function tine(p, t, f0, g) {
  const m = [[f0, 1, 1.8], [f0 * 6.267, 0.35, 0.25], [f0 * 17.55, 0.12, 0.06], [f0 * 2.001, 0.04, 0.6]];
  p.modal(t, p.pulse(0.00005), m, g, { fj: 0.002 });
  p.modal(t, p.pulse(0.0001), BOX, g * 0.4);
  p.click(t, g * 0.15, 0.00003);                                                // the pin leaving the tine
}

export const MUSIC = {
  // two basses on a low D, a fifth and an octave above coming and going;
  // 10 s loop (every swell's period divides it)
  drone: { len: 11.5, vars: 1, sr: 12000, fn: (p) => {
    const L = 11.5, sw = (per, ph, lo) => (s) => lo + (1 - lo) * (0.5 + 0.5 * Math.sin(TAU * s / per + ph));
    section(p, [[36.71, sw(5, 0, 0.55), { gain: 0.05 }], [36.71, sw(10, 2, 0.4), { gain: 0.04, detune: 7 }],
      [55.0, sw(10, 4, 0.0), { gain: 0.022, vib: 0.003 }], [73.42, sw(5, 1.3, 0.0), { gain: 0.012, vib: 0.004 }]]);
    p.highpass(28);
    return p.loop(1.5, 0.75);
  } },
  // a wet finger round the rims of two glasses a semitone apart, swelling
  // in and out of each other; 12 s loop
  glass: { len: 13.5, vars: 1, sr: 12000, fn: (p) => {
    const d = p.d, n = d.length;
    let a1 = 0, a2 = 0, j1 = 0, j2 = 0;
    for (let i = 0; i < n; i++) {
      const s = i / p.sr;
      if ((i & 31) === 0) { j1 += (p.noise() * 0.05 - j1) * 0.06; j2 += (p.noise() * 0.05 - j2) * 0.06; }
      const e1 = Math.max(0, Math.sin(TAU * s / 12)) ** 2, e2 = Math.max(0, Math.sin(TAU * s / 12 + 2.4)) ** 2;
      a1 += TAU * 1567 * (1 + j1 * 0.002) / p.sr; a2 += TAU * 1661 * (1 + j2 * 0.002) / p.sr;
      // the finger's stick-slip gives the tone a little roughness and a second partial
      d[i] = e1 * (1 + j1 * 3) * (Math.sin(a1) + 0.08 * Math.sin(2 * a1)) + e2 * (1 + j2 * 3) * (Math.sin(a2) + 0.08 * Math.sin(2 * a2));
    }
    p.air(0, 13.5, (s) => 0.4 * (Math.max(0, Math.sin(TAU * s / 12)) ** 2 + Math.max(0, Math.sin(TAU * s / 12 + 2.4)) ** 2), [['bp', 1600, 0, 3]], 0.04);
    return p.loop(1.5, 0.5);
  } },
  // one tine of the music box (A4), pitched by the player; and a low one
  tine: { len: 3.2, vars: 3, fn: (p) => { tine(p, 0, 440, 0.6); p.highpass(120); return p.finish(0, 0.6); } },
  tineLo: { len: 3.6, vars: 2, fn: (p) => { tine(p, 0, 220, 0.6); p.highpass(80); return p.finish(0, 0.6); } },
  // a note of the upright (A3), pitched by the player
  piano: { len: 4.5, vars: 3, sr: 24000, fn: (p) => { piano(p, 0, 220, 0.55); p.highpass(40); return p.finish(0.2, 0.7); } },
  // the stinger: a fist of bass notes struck hard, pedal down, a bass bowed under it
  stinger: { len: 4.0, vars: 2, sr: 16000, fn: (p) => {
    for (const [f, k] of [[36.71, 0], [73.42, 0.004], [77.78, 0.007], [110, 0.01], [116.5, 0.012]]) piano(p, k, f, 0.95, { detune: 6 });
    bowed(p, 0.02, 3.8, 36.71, (s, q) => Math.min(1, s / 0.05) * Math.pow(1 - q, 1.5), { gain: 0.06 });
    p.highpass(28); return p.finish(0.5, 0.85);
  } },
  // THE LAST BET: a cluster of contrabasses at the bottom of hearing,
  // breathing every 4 s; 8 s loop
  lastBet: { len: 9.0, vars: 1, sr: 12000, fn: (p) => {
    const br = (ph, lo) => (s) => lo + (1 - lo) * Math.pow(0.5 + 0.5 * Math.sin(TAU * s / 4 + ph), 2);
    section(p, [[27.5, br(0, 0.35), { gain: 0.06 }], [27.5, br(0.3, 0.35), { gain: 0.05, detune: 8 }],
      [41.2, br(0.6, 0.1), { gain: 0.025 }], [58.27, br(1.6, 0.0), { gain: 0.012, vib: 0.004 }]]);
    p.filter('lp', 700, 0.6);
    p.highpass(20);
    return p.loop(1.0, 0.8);
  } },
};
