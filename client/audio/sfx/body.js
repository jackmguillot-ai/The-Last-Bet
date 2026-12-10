// Bodies: a bullet going through a head, blood on felt and wood, a man
// slumping into a leather chair, breath through a throat that is failing or
// coming back, bones and joints, the heart heard from inside, and the
// dealer's voice: a deep, dry, creaking murmur, syllable by syllable.

import { env, at, damp, modes } from '../dsp.js';
import { CHAIR, FLOOR, FLESH, GLASS, onFelt, cloth } from './materials.js';

const TAU = Math.PI * 2;
// bone: a skull, a knuckle, a vertebra; stiff, quickly damped by what's on it
const BONE = modes(3101, 380, 7000, 18, 26, 0.3);
// the leather of the chair: a stretched hide over horsehair
const LEATHER = modes(3202, 160, 3400, 18, 10, 0.4);

// ---------------------------------------------------------------- liquid
// a bubble in a liquid rings at its Minnaert frequency (3.26 kHz for a 1 mm
// radius) and its pitch rises as it reaches the surface; a few cycles only
function bubble(p, t, f, g, rise = 0.6) {
  const d = p.d, i0 = p.idx(t), tau = Math.max(0.002, 9 / f), n = Math.min(d.length - i0, Math.ceil(tau * p.sr * 6));
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const s = i / p.sr;
    ph += TAU * f * (1 + rise * s / (tau * 3)) / p.sr;
    d[i0 + i] += g * Math.sin(ph) * Math.exp(-s / tau) * Math.min(1, s / 0.0003);
  }
}
// a drop landing: on the felt a soft wet pat; in a puddle a plink and a bubble
function drop(p, t, g, wet = 0.5) {
  p.air(t, 0.012, (s) => Math.min(1, s / 0.0004) * Math.exp(-s / 0.0025), [['bp', p.range(1800, 3800), 0, 1.2]], 0.25 * g);
  if (p.rand() < wet) bubble(p, t + p.range(0.001, 0.004), p.range(900, 2600), 0.3 * g);
  p.thump(t, p.range(280, 420), 200, 0.03 * g, 0.006, 0.003);
}
// a spray of droplets across the table, the heavy ones first and nearest
function spray(p, t, n, spread, g = 1) {
  for (let i = 0; i < n; i++) {
    const u = Math.pow(p.rand(), 1.6);
    drop(p, t + u * spread, g * (1 - 0.6 * u) * p.range(0.3, 1), 0.25);
  }
}
// a throat full of something: bubbles bursting at a rate, deep to shallow
function gurgle(p, t, dur, rate, g, fLo = 250, fHi = 900) {
  let tt = t;
  while (tt < t + dur) {
    const q = (tt - t) / dur;
    bubble(p, tt, p.range(fLo, fHi), g * Math.sin(Math.PI * Math.min(1, q * 1.2)) * p.range(0.3, 1), p.range(0.3, 1.2));
    tt += p.range(0.3, 1.7) / rate;
  }
}

// ---------------------------------------------------------------- breath
// air through an open throat: noise shaped by a tract (whisper), with an
// optional voiced creak underneath, and a wet edge
function breathe(p, t, dur, gain, o = {}) {
  const shape = o.env || env.hump(0.4, 1.4);
  const src = new Float32Array(p.samples(dur));
  // (turbulence at the glottis is white; the lips radiate it with a +6 dB
  // per octave tilt: the first difference)
  let x1 = 0;
  for (let i = 0; i < src.length; i++) { const x = p.noise(); src[i] = (x - x1) * shape(i / p.sr, i / src.length); x1 = x; }
  // turbulence at the teeth and lips
  p.tract(t, src, o.path || [[0, 'h'], [1, 'h']], gain, { scale: o.scale ?? 1, bw: 1.6 });
  p.air(t, dur, shape, [['hp', o.hiss ?? 2400, 0, 0.7], ['lp', 7000, 0, 0.7]], gain * (o.hissG ?? 0.25), { grain: 0.4 });
  if (o.creak) {
    const g = p.glottis(dur, (s, q) => o.f0 * (1 - 0.25 * q), (s, q) => shape(s, q), { creak: o.creak, breath: 0.6, jitter: 0.08, shimmer: 0.4, oq: 0.4 });
    p.tract(t, g, o.path || [[0, 'y'], [1, 'h']], gain * (o.voiceG ?? 0.3), { scale: 0.92 });
  }
}

// ---------------------------------------------------------------- the voice
// The dealer speaks in a deep, dry voice gone to creak at the bottom: a
// murmur too low to make out. Each grain is a syllable: an onset (none, a
// stop, a hiss, a hum) into a vowel, the pitch falling across it.
const VOWELS = ['a', 'e', 'i', 'o', 'u', 'y'];
// where the formants start for a stop's release (the "locus")
const LOCUS = [[[300, 1100, 2300, 3200], [90, 150, 200, 300]], [[300, 1700, 2600, 3400], [90, 150, 200, 300]], [[300, 2000, 2400, 3300], [90, 150, 200, 300]]];
function syllable(p, v) {
  const vowel = VOWELS[v % 6], onset = Math.floor(v / 6) % 5; // 0 none, 1 stop, 2 hiss, 3 hum, 4 breath
  const scale = 0.9, f0 = p.range(68, 84);
  let t = 0.005;
  if (onset === 1) { // a stop: closure (silence), a click of release, a puff
    t = 0.03;
    p.air(t, 0.02, (s) => Math.exp(-s / 0.005), [['bp', p.pick([1200, 1800, 3000]), 0, 1.2]], 0.15);
  } else if (onset === 2) { // s / sh / f
    const f = p.pick([5200, 2700, 1600]);
    p.air(0, 0.07, env.hump(0.6, 1), [['bp', f, f, 1.4], ['hp', 1200, 0, 0.7]], 0.05, { grain: 0.3 });
    t = 0.06;
  } else if (onset === 3) { // m / n: a voiced hum through the nose
    const g = p.glottis(0.06, () => f0 * 1.05, (s, q) => Math.min(1, q * 4), { breath: 0.2, creak: 0.15 });
    p.tract(0, g, [[0, 'n'], [1, 'n']], 0.35, { scale });
    t = 0.05;
  } else if (onset === 4) { // h: breath into the vowel
    breathe(p, 0, 0.06, 0.25, { path: [[0, 'h'], [1, vowel]], hissG: 0.05 });
    t = 0.045;
  }
  const dur = p.range(0.09, 0.14);
  const src = p.glottis(dur, (s, q) => f0 * (1.04 - 0.14 * q), (s, q) => Math.min(1, s / 0.012) * Math.pow(1 - q, 0.7), { creak: 0.35, breath: 0.35, jitter: 0.03, shimmer: 0.2, oq: 0.55 });
  const start = onset === 1 ? p.pick(LOCUS) : onset === 3 ? 'n' : onset === 4 ? 'h' : vowel;
  p.tract(t, src, [[0, start], [0.3, vowel], [1, 'y']], 0.5, { scale });
  p.highpass(70);
  p.filter('hs', 1800, 0.7, 7); // the presence a close voice has
  return p.finish(0.3, 0.6);
}

// ---------------------------------------------------------------- recipes
export const BODY = {
  // a bullet through a skull at arm's length, under the shot: the bone
  // giving (a hard crack), the head's wet thwack, the spray on the felt
  impact: { len: 0.9, vars: 3, fn: (p) => {
    p.strike(0, BONE, 0.7, 0.00004, { click: 0.6, grit: 0.4 });
    p.air(0, 0.06, (s) => Math.min(1, s / 0.0005) * Math.exp(-s / 0.012), [['bp', 900, 500, 0.7]], 0.6, { color: 1, grain: 0.5, grainLen: 20 });
    p.modal(0.001, p.pulse(0.0015), FLESH, 0.8);
    p.thump(0.001, 150, 70, 0.35, 0.05, 0.01);
    // the mist, then the drops coming down
    p.air(0.003, 0.12, env.ad(0.002, 0.03), [['bp', 3500, 1800, 0.6]], 0.12, { grain: 0.9, grainLen: 12 });
    spray(p, 0.05, 40, 0.45, 0.7);
    p.highpass(40); return p.finish(0.8, 0.9);
  } },
  // blood landing on the felt and running off the edge: the spatter, the drip
  splat: { len: 1.2, vars: 3, fn: (p) => {
    p.air(0, 0.05, env.ad(0.002, 0.012), [['bp', 1100, 700, 0.6]], 0.25, { color: 1, grain: 0.7, grainLen: 16 });
    spray(p, 0.01, 30, 0.35, 1);
    let t = 0.4;
    for (let i = 0; i < 6; i++) { drop(p, t, p.range(0.3, 0.7), 0.9); t += p.range(0.08, 0.2); }
    p.highpass(80); return p.finish(0.4, 0.75);
  } },
  drip: { len: 0.25, vars: 5, fn: (p) => { drop(p, 0, 1, 1); p.highpass(150); return p.finish(0.2, 0.5); } },
  // a man going limp in a leather club chair: the body landing, the leather
  // taking it and creaking, the arms falling, the breath forced out
  bodySlump: { len: 1.6, vars: 3, fn: (p) => {
    p.modal(0, p.pulse(0.006), FLESH, 0.9);
    p.modal(0, p.pulse(0.004), CHAIR, 0.7);
    p.modal(0, p.pulse(0.005), LEATHER, 0.5);
    p.air(0, 0.08, env.ad(0.003, 0.02), [['bp', 600, 0, 0.7]], 0.2, { color: 1 });           // the cushion's air
    const cr = p.stickSlip(0.5, (s, q) => 30 + 90 * q, (s, q) => Math.sin(q * Math.PI) * 0.4, { jitter: 0.4, ampJit: 0.7, width: 0.0005 });
    p.modal(0.06, cr, LEATHER, 0.5); p.modal(0.06, cr, CHAIR, 0.2);
    cloth(p, 0.02, 0.5, 0.04);
    for (const t of [p.range(0.25, 0.35), p.range(0.38, 0.5)]) {          // the arms, one then the other
      p.modal(t, p.pulse(0.005), FLESH, 0.35); p.modal(t, p.pulse(0.003), CHAIR, 0.25);
      cloth(p, t - 0.06, 0.1, 0.02);
    }
    breathe(p, 0.05, 0.5, 0.12, { env: env.ad(0.01, 0.12), path: [[0, 'h'], [1, 'y']], creak: 0.5, f0: 70, voiceG: 0.15 });
    p.highpass(35); return p.finish(0.5, 0.85);
  } },
  // the heart, heard from inside: the valves closing; S1 long and low, S2
  // short and higher. One beat; the engine paces them.
  beat: { len: 0.55, vars: 3, fn: (p) => {
    for (const [t, f, a, tau] of [[0, 46, 1, 0.055], [0.012, 72, 0.5, 0.03], [p.range(0.27, 0.31), 62, 0.6, 0.032], [0.3, 95, 0.25, 0.018]]) {
      p.thump(t, f * 1.25, f, a, tau, 0.02, { attack: 0.008 });
    }
    p.air(0, 0.1, env.ad(0.01, 0.03), [['lp', 160, 0, 0.7]], 0.4, { color: 2 });
    p.highpass(20); return p.finish(0.4, 0.9);
  } },
  // breathing back in, through blood: a slow, wet, labouring draw and out
  breath: { len: 1.6, vars: 3, fn: (p) => {
    breathe(p, 0, 0.75, 0.3, { env: env.hump(0.7, 1.2), path: [[0, 'h'], [1, 'o']], hiss: 3000 });
    gurgle(p, 0.15, 0.55, 18, 0.06, 300, 1100);
    breathe(p, 0.8, 0.7, 0.22, { env: env.hump(0.15, 1.6), path: [[0, 'y'], [1, 'h']], creak: 0.7, f0: 64, voiceG: 0.2 });
    gurgle(p, 0.85, 0.4, 14, 0.05, 250, 800);
    p.highpass(60); return p.finish(0.3, 0.6);
  } },
  // the first breath back: a hard, rattling pull through the teeth
  gasp: { len: 0.9, vars: 3, fn: (p) => {
    breathe(p, 0, 0.45, 0.5, { env: (s, q) => Math.min(1, q * 7) * Math.pow(1 - q, 0.5), path: [[0, 'h'], [0.3, 'a'], [1, 'e']], hiss: 3500, hissG: 0.25, creak: 0.9, f0: 95, voiceG: 0.35 });
    gurgle(p, 0.05, 0.35, 30, 0.08, 400, 1400);
    p.highpass(80); return p.finish(0.5, 0.75);
  } },
  // a dying breath that does nothing: the snore of a slack palate, a click,
  // then the long wet let-go
  agonal: { len: 2.0, vars: 3, fn: (p) => {
    const sn = 0.5;
    // the palate flapping in the in-breath: noise chopped at ~30 Hz
    const src = new Float32Array(p.samples(sn));
    const fl = p.range(24, 34);
    for (let i = 0; i < src.length; i++) { const s = i / p.sr, q = i / src.length; src[i] = p.noise() * Math.pow(0.5 + 0.5 * Math.sin(TAU * fl * s), 3) * Math.sin(Math.PI * q); }
    p.tract(0, src, [[0, 'o'], [1, 'u']], 0.6, { bw: 1.4 });
    breathe(p, 0, sn, 0.2, { env: env.hump(0.6, 1), path: [[0, 'u'], [1, 'y']], creak: 1, f0: 58, voiceG: 0.4 });
    p.strike(sn, damp(BONE, 0.3), 0.15, 0.0006, { click: 0.05 });                 // the jaw
    breathe(p, sn + 0.05, 1.2, 0.18, { env: env.ad(0.05, 0.4), path: [[0, 'y'], [1, 'h']], creak: 0.8, f0: 52, voiceG: 0.25 });
    gurgle(p, sn + 0.1, 0.9, 16, 0.07, 220, 700);
    p.highpass(40); return p.finish(0.4, 0.7);
  } },
  // the last breath out: a slow rattle of fluid in the airway, the chair
  // creaking as the body settles
  deathRattle: { len: 2.4, vars: 2, fn: (p) => {
    breathe(p, 0, 1.6, 0.2, { env: env.hump(0.2, 1.3), path: [[0, 'o'], [1, 'h']], creak: 1, f0: 48, voiceG: 0.35 });
    gurgle(p, 0.05, 1.4, 22, 0.1, 180, 650);
    const cr = p.stickSlip(0.8, (s, q) => 20 + 40 * q, (s, q) => Math.sin(q * Math.PI) * 0.3, { jitter: 0.5, ampJit: 0.8, width: 0.0006 });
    p.modal(0.5, cr, LEATHER, 0.3); p.modal(0.5, cr, CHAIR, 0.15);
    p.highpass(40); return p.finish(0.3, 0.6);
  } },
  // the whole body seizing: the chair taking a jolt, its joints groaning,
  // breath forced out through clenched teeth
  convulse: { len: 1.0, vars: 3, fn: (p) => {
    p.modal(0, p.pulse(0.004), CHAIR, 0.8); p.modal(0, p.pulse(0.006), FLESH, 0.6);
    const g = p.stickSlip(0.5, (s, q) => 60 + 50 * Math.sin(q * 9), (s, q) => Math.sin(q * Math.PI) * 0.5, { jitter: 0.35, ampJit: 0.6, width: 0.0004 });
    p.modal(0.02, g, CHAIR, 0.5); p.modal(0.02, g, LEATHER, 0.3);
    breathe(p, 0.05, 0.35, 0.25, { env: env.hump(0.2, 1), path: [[0, 'i'], [1, 'i']], hiss: 4500, hissG: 0.5, creak: 0.8, f0: 110, voiceG: 0.2 });
    cloth(p, 0, 0.3, 0.05);
    p.highpass(40); return p.finish(0.5, 0.8);
  } },
  // a heel on the chair leg, a hand on the wood
  drum: { len: 0.35, vars: 5, fn: (p) => {
    p.modal(0, p.pulse(p.range(0.002, 0.004)), at(CHAIR, p.rand()), 0.7);
    if (p.rand() < 0.5) p.modal(p.range(0.004, 0.02), p.pulse(0.003), FLOOR, 0.4);
    p.highpass(50); return p.finish(0.4, 0.75);
  } },
  // a muscle firing on its own: a little knock and a rustle
  twitch: { len: 0.4, vars: 4, fn: (p) => {
    p.modal(0, p.pulse(0.005), FLESH, 0.4); p.modal(0.002, p.pulse(0.003), at(CHAIR, p.rand()), 0.3);
    cloth(p, 0, 0.15, 0.04);
    p.highpass(50); return p.finish(0.4, 0.65);
  } },
  // a dead man's limbs jerking taut: chair and leather, a grunt forced out
  jerk: { len: 0.6, vars: 3, fn: (p) => {
    p.modal(0, p.pulse(0.004), CHAIR, 0.7); p.modal(0, p.pulse(0.006), FLESH, 0.6); p.modal(0, p.pulse(0.005), LEATHER, 0.35);
    cloth(p, 0, 0.15, 0.05);
    breathe(p, 0.02, 0.2, 0.2, { env: env.ad(0.01, 0.06), path: [[0, 'y'], [1, 'h']], creak: 0.9, f0: 80, voiceG: 0.4 });
    p.highpass(40); return p.finish(0.5, 0.8);
  } },
  // a joint going back in: the cavitation pop (a bubble collapsing in the
  // joint fluid), bone knocking bone, gristle after
  crack: { len: 0.4, vars: 4, fn: (p) => {
    p.click(0, 1, 0.00003);
    p.strike(0, BONE, 0.6, 0.00005, { click: 0.4, grit: 0.6 });
    p.strike(p.range(0.003, 0.007), damp(BONE, 0.6), 0.3, 0.0001, { click: 0.2 });
    p.thump(0, 200, 90, 0.2, 0.025, 0.006);
    for (let i = 0; i < 5; i++) p.strike(0.02 + i * p.range(0.008, 0.02), damp(BONE, 0.3), p.range(0.03, 0.1), 0.0002, { click: 0.15 });
    p.highpass(60); return p.finish(0.7, 0.85);
  } },
  // a broken neck rolled back into place: the bones grinding (crepitus),
  // the tendons, a long pop at the end
  neck: { len: 1.0, vars: 2, fn: (p) => {
    const dur = 0.55;
    let t = 0;
    while (t < dur) { p.strike(t, at(BONE, p.rand()), p.range(0.04, 0.15) * Math.sin(Math.PI * t / dur) + 0.02, 0.00015, { click: 0.3 }); t += p.range(0.004, 0.025); }
    p.air(0, dur, env.hump(0.5, 1), [['bp', 450, 300, 1]], 0.08, { color: 1, grain: 0.8, grainLen: 200 });
    p.click(dur + 0.02, 1, 0.00003);
    p.strike(dur + 0.02, BONE, 0.7, 0.00005, { click: 0.5, grit: 0.5 });
    p.thump(dur + 0.02, 180, 80, 0.3, 0.03, 0.008);
    p.highpass(60); return p.finish(0.6, 0.85);
  } },
  // fingernails dragged on the leather of the rail: a squeal of stick-slip
  claw: { len: 0.7, vars: 3, fn: (p) => {
    for (let k = 0; k < 4; k++) {
      const t = k * p.range(0.08, 0.12), d = p.range(0.07, 0.12);
      const e = p.stickSlip(d, (s, q) => p.range(600, 1300) * (1 - 0.3 * q), (s, q) => Math.sin(q * Math.PI), { jitter: 0.25, ampJit: 0.5, width: 0.00005 });
      p.modal(t, e, LEATHER, 0.25); p.modal(t, e, damp(BONE, 0.4), 0.08);
      p.air(t, d, env.hump(0.3, 1), [['bp', 3000, 2400, 1.2]], 0.03, { grain: 0.6 });
    }
    p.modal(0, p.pulse(0.004), LEATHER, 0.4);
    p.highpass(150); return p.finish(0.4, 0.65);
  } },
  // eyelids parting over dry eyes: a tiny wet click
  eyes: { len: 0.2, vars: 3, fn: (p) => {
    bubble(p, 0, p.range(2500, 3500), 0.3, 0.3);
    p.air(0, 0.04, env.ad(0.002, 0.01), [['bp', 4500, 0, 1.5]], 0.06);
    p.highpass(800); return p.finish(0.1, 0.25);
  } },
  // the dead weight stirring: a low groan of the chair and something deep
  reviveStart: { len: 1.6, vars: 2, fn: (p) => {
    p.thump(0, 55, 38, 0.5, 0.5, 0.2, { attack: 0.08 });
    const g = p.stickSlip(1.2, (s, q) => 18 + 25 * q, (s, q) => Math.sin(q * Math.PI) * 0.4, { jitter: 0.5, ampJit: 0.7, width: 0.0008 });
    p.modal(0.1, g, LEATHER, 0.4); p.modal(0.1, g, CHAIR, 0.3);
    p.highpass(25); return p.finish(0.3, 0.6);
  } },
  // the dealer's voice: 6 vowels x 5 onsets, two takes each (v = 30k + ...)
  syl: { len: 0.24, vars: 60, lazy: true, fn: (p, v) => syllable(p, v) },
  // the ears after a shot at arm's length: the hair cells firing on their
  // own, a high whistle with a hiss around it, fading over seconds (cut
  // shorter by the player)
  tinnitus: { len: 7.0, vars: 2, sr: 24000, fn: (p) => {
    const d = p.d, f = p.range(3900, 4500);
    let a1 = 0, a2 = 0;
    for (let i = 0; i < d.length; i++) {
      const s = i / p.sr, e = Math.min(1, s / 0.08) * Math.exp(-s / 2.6);
      a1 += TAU * f * (1 + 0.0015 * Math.sin(s * 3.1)) / p.sr; a2 += TAU * f * 1.068 / p.sr;
      d[i] = e * (Math.sin(a1) + 0.3 * Math.sin(a2) * Math.exp(-s / 0.9));
    }
    p.air(0, 7, (s) => Math.min(1, s / 0.05) * Math.exp(-s / 1.4), [['bp', f * 0.95, 0, 6]], 0.6);
    return p.finish(0, 0.5);
  } },
  // a glass on the bar ringing as the shot goes off
  glassRing: { len: 1.6, vars: 3, fn: (p) => {
    p.strike(0, GLASS.map(([f, a, t]) => [f * p.range(0.85, 1.2), a, t]), 0.3, 0.00003, { click: 0.1 });
    p.highpass(400); return p.finish(0, 0.4);
  } },
};
