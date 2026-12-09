// GunFoley: the revolver's sounds, rendered sample by sample rather than
// strung together from oscillators. Each one is a small physical sketch:
//   - steel parts are struck bars and shells: a sharp exciter (a click a
//     fraction of a millisecond long) ringing a handful of damped,
//     inharmonic modes, the high ones dying first;
//   - brass rings longer and sweeter than blued steel;
//   - sliding is friction noise, band-limited and rough;
//   - the shot is a pressure wave (an N-shaped crack under a millisecond
//     long), the muzzle blast (broadband noise whose top end collapses in
//     tens of milliseconds), the chest thump, the frame's own ring, the
//     first reflections off a small wooden room, and its dark tail; all
//     driven into a soft clip the way a close gunshot overloads the ear.
// Every sound is rendered in a few seeded variants, so no two cocks or
// clicks are quite the same, and cached as AudioBuffers. Rendering happens
// in idle slices after the audio unlocks, so nothing hitches at the moment
// of the shot.

const TAU = Math.PI * 2;

function rng(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

// ------------------------------------------------------------ the DSP sketchpad
class Pad {
  constructor(sr, sec, seed) {
    this.sr = sr; this.d = new Float32Array(Math.ceil(sr * sec));
    this.r = rng(seed); this.seed = seed;
  }
  rand() { return this.r(); }
  jit(v, k) { return v * (1 + (this.r() * 2 - 1) * k); }
  noise() { return this.r() * 2 - 1; }
  idx(t) { return Math.max(0, Math.round(t * this.sr)); }
  // a damped mode: amplitude a at time t, frequency f, 1/e time tau
  mode(t, f, a, tau, attack = 0.0002) {
    const sr = this.sr, d = this.d, i0 = this.idx(t), n = Math.min(d.length - i0, Math.ceil(tau * sr * 7));
    const w = TAU * f / sr, k = Math.exp(-1 / (tau * sr)), ph = this.r() * TAU, at = Math.max(1, attack * sr);
    let e = a;
    for (let i = 0; i < n; i++) { d[i0 + i] += e * Math.sin(w * i + ph) * (i < at ? i / at : 1); e *= k; }
  }
  // a struck part: an exciter click and its modes. modes: [[f, a, tau], ...]
  strike(t, modes, gain = 1, opt = {}) {
    const fj = opt.fj ?? 0.025, aj = opt.aj ?? 0.25;
    this.click(t, gain * (opt.click ?? 0.6), opt.clickLen ?? 0.00025, opt.bright ?? 0.85);
    for (const [f, a, tau] of modes) this.mode(t, this.jit(f, fj), gain * this.jit(a, aj), this.jit(tau, 0.15));
  }
  // a very short, very bright noise impulse (the contact itself)
  click(t, a, len, bright = 0.85) {
    const d = this.d, i0 = this.idx(t), n = Math.max(2, Math.round(len * this.sr * 6)), tau = len * this.sr;
    let lp = 0;
    for (let i = 0; i < n && i0 + i < d.length; i++) {
      const x = this.noise();
      lp += (x - lp) * (1 - bright);            // a touch of lowpass on the dull ones
      const hp = x - lp;
      d[i0 + i] += a * Math.exp(-i / tau) * (bright * hp + (1 - bright) * lp);
    }
  }
  // friction: noise through a resonant band that can sweep, rough in level
  rub(t, dur, f0, f1, q, a, opt = {}) {
    const sr = this.sr, d = this.d, i0 = this.idx(t), n = Math.min(d.length - i0, Math.round(dur * sr));
    let y1 = 0, y2 = 0, x1 = 0, x2 = 0, grain = 1, gcount = 0;
    const att = opt.attack ?? 0.25, rough = opt.rough ?? 0.6;
    for (let i = 0; i < n; i++) {
      if (i % 32 === 0) {   // biquad bandpass, re-tuned every 32 samples
        var f = f0 * Math.pow(f1 / f0, i / n), w = TAU * f / sr, al = Math.sin(w) / (2 * q), c = Math.cos(w), a0 = 1 + al;
        var b0 = al / a0, b2 = -al / a0, a1 = -2 * c / a0, a2 = (1 - al) / a0;
      }
      if (--gcount <= 0) { grain = 1 - rough + rough * this.r() * 1.6; gcount = 20 + this.r() * 200; }
      const p = i / n, env = p < att ? p / att : Math.pow(1 - (p - att) / (1 - att), 1.4);
      const x = this.noise();
      const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      d[i0 + i] += a * env * grain * y;
    }
  }
  // a pitched body that sags (wood, the hand, the chest)
  thump(t, f0, f1, a, tau, glide = 0.08) {
    const sr = this.sr, d = this.d, i0 = this.idx(t), n = Math.min(d.length - i0, Math.ceil(tau * sr * 6));
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const s = i / sr, f = f1 + (f0 - f1) * Math.exp(-s / glide);
      ph += TAU * f / sr;
      d[i0 + i] += a * Math.exp(-s / tau) * Math.sin(ph) * Math.min(1, s / 0.0015);
    }
  }
  // the blast: noise under an envelope, through a lowpass whose cutoff falls
  blast(t, a, decay, fc0, fc1, fall, slow = 0.3, slowTau = 0.09) {
    const sr = this.sr, d = this.d, i0 = this.idx(t), n = Math.min(d.length - i0, Math.ceil(Math.max(decay, slowTau) * sr * 7));
    let l1 = 0, l2 = 0;
    for (let i = 0; i < n; i++) {
      const s = i / sr, fc = fc1 + (fc0 - fc1) * Math.exp(-s / fall), k = 1 - Math.exp(-TAU * fc / sr);
      const x = this.noise();
      l1 += (x - l1) * k; l2 += (l1 - l2) * k;
      const env = (Math.exp(-s / decay) + slow * Math.exp(-s / slowTau)) * Math.min(1, s / 0.0003);
      d[i0 + i] += a * env * l2 * 1.8;
    }
  }
  // copy a stretch of this pad back into itself later, darker (a reflection)
  echo(src, t, gain, lp) {
    const d = this.d, i0 = this.idx(t), k = 1 - Math.exp(-TAU * lp / this.sr);
    let y = 0;
    for (let i = 0; i < src.length && i0 + i < d.length; i++) { y += (src[i] - y) * k; d[i0 + i] += gain * y; }
  }
  highpass(fc) {
    const d = this.d, k = Math.exp(-TAU * fc / this.sr);
    let x1 = 0, y = 0;
    for (let i = 0; i < d.length; i++) { const x = d[i]; y = k * (y + x - x1); x1 = x; d[i] = y; }
  }
  // soft clip then normalise to a peak
  finish(drive = 0, peak = 0.9) {
    const d = this.d;
    if (drive > 0) { const n = Math.tanh(drive); for (let i = 0; i < d.length; i++) d[i] = Math.tanh(d[i] * drive) / n; }
    let m = 0;
    for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i]));
    if (m > 0) { const g = peak / m; for (let i = 0; i < d.length; i++) d[i] *= g; }
    // a 3 ms fade at the very end so nothing clicks off
    const f = Math.min(d.length, Math.round(this.sr * 0.003));
    for (let i = 0; i < f; i++) d[d.length - 1 - i] *= i / f;
    return d;
  }
}

// the parts' voices: blued steel (frame, hammer, cylinder), brass (rounds)
const STEEL_SMALL = [[2950, 0.5, 0.018], [4620, 0.4, 0.012], [6880, 0.32, 0.008], [9400, 0.2, 0.005]];
const STEEL_FRAME = [[1240, 0.32, 0.05], [2130, 0.3, 0.04], [3370, 0.26, 0.03], [5020, 0.2, 0.02], [7350, 0.14, 0.012]];
const BRASS = [[3180, 0.45, 0.11], [4930, 0.35, 0.08], [7120, 0.22, 0.05], [9650, 0.12, 0.03]];

// ------------------------------------------------------------ the recipes
// Each takes a pad (a seeded sketchpad) and draws one take of the sound.
// Lengths in seconds, then how many variants to keep.
const RECIPES = {
  // A heavy revolver in a small wooden room.
  shot: [2.6, 3, (p) => {
    const t0 = 0.003;
    // the hammer falling, a hair before everything else
    p.strike(0, STEEL_SMALL, 0.12, { click: 0.4 });
    // the crack: an N-wave under a millisecond, then the brightest hiss
    const n = Math.round(p.jit(0.0007, 0.15) * p.sr), i0 = p.idx(t0);
    for (let i = 0; i < n; i++) p.d[i0 + i] += 2.4 * (1 - 2 * i / n);
    p.click(t0, 1.6, 0.0011, 0.95);
    // the muzzle blast: everything at once, its top collapsing fast
    p.blast(t0, 1.7, p.jit(0.011, 0.15), 14000, 420, 0.03, 0.16, p.jit(0.055, 0.15));
    // the gas venting at the cylinder gap: a narrower, harsher spit
    p.rub(t0, 0.035, 5200, 2600, 1.1, 0.9, { attack: 0.02, rough: 0.2 });
    // the thump in the chest, and the pressure pulse under it
    p.thump(t0, 150, 40, 1.3, 0.038, 0.02);
    p.thump(t0, 58, 30, 0.6, 0.075, 0.05);
    // the frame and barrel ring with the recoil
    for (const [f, a, tau] of [[1870, 0.05, 0.22], [3120, 0.045, 0.16], [4410, 0.03, 0.12], [6230, 0.02, 0.08]]) p.mode(t0, p.jit(f, 0.03), a, tau);
    // the first reflections: table, floor, near walls, the bar, the far wall
    const src = p.d.slice(p.idx(t0), p.idx(t0 + 0.06));
    const refl = [[0.0042, 0.5, 5000], [0.0093, 0.42, 3800], [0.0141, -0.34, 3200], [0.0212, 0.3, 2600], [0.0297, -0.24, 2200], [0.0388, 0.19, 1800], [0.0525, -0.15, 1500], [0.0716, 0.12, 1200], [0.0951, 0.08, 1000]];
    for (const [dt, g, lp] of refl) p.echo(src, t0 + p.jit(dt, 0.08), g, lp);
    // the room's dark tail
    p.blast(t0 + 0.02, 0.07, 0.45, 2400, 380, 0.25, 0, 0.1);
    p.highpass(22);
    return p.finish(1.5, 0.96);
  }],
  // The hammer drawn back under a thumb: skin on the checkered spur, the
  // hammer turning and the pawl lifting the cylinder (a dry ratcheting),
  // the cylinder stop dropping into its notch, then the sear catching:
  // the clean double click of full cock.
  cock: [0.42, 4, (p) => {
    p.rub(0, 0.035, 900, 1700, 1.2, 0.08, { attack: 0.3 });           // the thumb takes the spur
    p.rub(0.018, p.jit(0.08, 0.15), 2600, 3600, 1.6, 0.06, { rough: 0.8 }); // the hammer turning
    for (let k = 0; k < 3; k++) p.strike(0.03 + k * p.jit(0.019, 0.2), [[5400, 0.25, 0.004], [7900, 0.2, 0.003]], 0.12, { click: 0.3 });
    const bolt = p.jit(0.088, 0.1);
    p.strike(bolt, STEEL_SMALL, 0.32);                                     // the cylinder stop
    const sear = bolt + p.jit(0.045, 0.15);
    p.strike(sear, [[2280, 0.6, 0.028], [3510, 0.5, 0.022], [5160, 0.38, 0.015], [7640, 0.25, 0.009], [9900, 0.15, 0.006]], 0.75, { click: 0.9 });
    p.strike(sear + p.jit(0.0055, 0.2), [[3050, 0.4, 0.02], [4720, 0.3, 0.012]], 0.42); // the bolt locking
    p.mode(sear, p.jit(1010, 0.03), 0.09, 0.05); p.mode(sear, p.jit(1680, 0.03), 0.07, 0.04); // the frame answering
    p.thump(sear, 380, 200, 0.06, 0.02);
    p.highpass(120);
    return p.finish(0.6, 0.85);
  }],
  // The hammer falling on a spent primer or an empty chamber: one hard,
  // dead snap (the firing pin into soft brass, no ring to it), the frame's
  // short shiver, and the trigger's little return a beat later.
  dryClick: [0.5, 3, (p) => {
    p.click(0, 1.2, 0.0002, 0.9);
    p.strike(0, [[1850, 0.55, 0.045], [2980, 0.5, 0.035], [4320, 0.4, 0.024], [6100, 0.3, 0.015], [8800, 0.2, 0.009], [11500, 0.12, 0.005]], 0.9, { click: 1 });
    p.thump(0, 460, 260, 0.35, 0.018, 0.01);                              // the pin into the primer: dull
    p.mode(0, p.jit(262, 0.05), 0.035, 0.09);                              // the mainspring, faintly
    const back = p.jit(0.11, 0.2);
    p.strike(back, [[3600, 0.3, 0.008], [5800, 0.2, 0.005]], 0.16, { click: 0.4 });   // the trigger resets
    p.highpass(90);
    return p.finish(0.8, 0.92);
  }],
  // A round slid home: brass on steel down the chamber, then the rim seats
  // against the cylinder's face: a bright small tink and a soft stop.
  roundIn: [0.42, 4, (p) => {
    const slide = p.jit(0.07, 0.25);
    p.rub(0, slide, 2200, 4600, 2.2, 0.07, { attack: 0.15, rough: 0.5 });
    p.strike(slide, BRASS, 0.32, { click: 0.5 });
    p.thump(slide, 700, 380, 0.12, 0.012, 0.006);
    if (p.rand() < 0.6) p.strike(slide + p.jit(0.03, 0.3), [[3300, 0.3, 0.05], [5100, 0.2, 0.03]], 0.06, { click: 0.2 }); // it settles
    p.highpass(150);
    return p.finish(0.3, 0.7);
  }],
  // a round drawn back out of its chamber
  pluck: [0.3, 3, (p) => {
    p.strike(0, [[3400, 0.3, 0.03], [5600, 0.2, 0.02]], 0.12, { click: 0.3 });
    p.rub(0.008, p.jit(0.06, 0.2), 4400, 2400, 2.2, 0.06, { attack: 0.1, rough: 0.5 });
    p.highpass(150);
    return p.finish(0.2, 0.55);
  }],
  // a round set down on the felt
  roundDown: [0.35, 3, (p) => {
    p.thump(0, 520, 300, 0.2, 0.012, 0.006);
    p.strike(0, BRASS, 0.12, { click: 0.3, bright: 0.6 });
    p.strike(p.jit(0.045, 0.3), [[3300, 0.3, 0.04]], 0.04, { click: 0.15 }); // it rocks
    return p.finish(0.2, 0.5);
  }],
  // the cylinder thrown out on its crane: the latch pressed, the crane
  // swinging, the stop as it reaches the end of its travel
  swingOut: [0.45, 3, (p) => {
    p.strike(0, [[3600, 0.35, 0.012], [5700, 0.25, 0.008]], 0.22, { click: 0.5 });   // the latch
    p.rub(0.02, p.jit(0.11, 0.15), 1200, 2400, 1.4, 0.05, { rough: 0.7 });
    const stop = 0.02 + p.jit(0.12, 0.1);
    p.strike(stop, [[860, 0.4, 0.04], [1460, 0.36, 0.03], [2620, 0.3, 0.02], [4100, 0.2, 0.012]], 0.5, { click: 0.6, bright: 0.6 });
    p.strike(stop + 0.012, [[4800, 0.2, 0.01]], 0.12);                                 // the ejector rod rattles
    p.highpass(100);
    return p.finish(0.5, 0.78);
  }],
  // the cylinder flicked home: a short swish, the hard clack into the
  // frame, the latch snapping shut behind it
  snap: [0.4, 3, (p) => {
    p.rub(0, 0.05, 1400, 3200, 1.1, 0.05, { attack: 0.5 });
    const c = p.jit(0.05, 0.1);
    p.strike(c, [[1520, 0.5, 0.05], [2480, 0.45, 0.04], [3900, 0.36, 0.026], [5600, 0.26, 0.016], [8200, 0.15, 0.008]], 0.85, { click: 0.9 });
    p.thump(c, 320, 170, 0.28, 0.025, 0.01);
    p.strike(c + p.jit(0.011, 0.2), [[4100, 0.4, 0.012], [6300, 0.3, 0.008]], 0.35);
    p.highpass(90);
    return p.finish(0.7, 0.88);
  }],
  // the cylinder spun: detents clicking past, slowing, a whirr under them
  spin: [1.5, 3, (p) => {
    let t = 0;
    const n = 20 + Math.floor(p.rand() * 6);
    for (let i = 0; i < n; i++) {
      t += 0.021 + i * i * p.jit(0.00105, 0.1);
      if (t > 1.4) break;
      p.strike(t, [[3300, 0.4, 0.006], [5150, 0.3, 0.004], [7400, 0.2, 0.003]], 0.22 * (1 - i / (n + 4)), { click: 0.4 });
    }
    p.rub(0, Math.min(1.4, t), 4800, 2600, 2.5, 0.025, { attack: 0.05, rough: 0.3 });
    p.highpass(200);
    return p.finish(0.2, 0.6);
  }],
  // one detent: the cylinder turned a single chamber by hand
  index: [0.16, 4, (p) => {
    p.strike(0, [[3200, 0.4, 0.007], [5000, 0.3, 0.005], [7200, 0.2, 0.003]], 0.3, { click: 0.5 });
    p.strike(p.jit(0.026, 0.2), [[2600, 0.3, 0.008], [4300, 0.2, 0.005]], 0.16, { click: 0.3 });
    p.highpass(200);
    return p.finish(0.2, 0.5);
  }],
  // the empties tipped out: brass falling, ringing, bouncing on felt
  tipOut: [0.9, 3, (p) => {
    p.rub(0, 0.07, 3000, 1800, 1.5, 0.04);
    const k = 3 + Math.floor(p.rand() * 3);
    for (let i = 0; i < k; i++) {
      const t = 0.05 + i * p.jit(0.06, 0.4);
      const f = p.jit(1, 0.08);
      p.strike(t, BRASS.map(([fr, a, tau]) => [fr * f, a, tau * 1.3]), 0.3, { click: 0.4 });
      p.thump(t, 480, 260, 0.1, 0.01);
      p.strike(t + p.jit(0.08, 0.3), BRASS.map(([fr, a, tau]) => [fr * f, a, tau]), 0.1, { click: 0.2 });
    }
    p.highpass(150);
    return p.finish(0.3, 0.7);
  }],
  // the gun lifted off felt: steel and wood dragged, then its weight in the hand
  pickup: [0.5, 3, (p) => {
    p.rub(0, p.jit(0.2, 0.2), 900, 1600, 0.9, 0.06, { attack: 0.2 });
    p.thump(0.17, 180, 110, 0.12, 0.04);
    p.strike(0.17, STEEL_FRAME, 0.07, { click: 0.15, bright: 0.5 });
    p.highpass(60);
    return p.finish(0.2, 0.55);
  }],
  // the gun laid down: the weight on the felt, the steel's small ring
  down: [0.5, 3, (p) => {
    p.thump(0, 210, 95, 0.5, 0.045, 0.02);
    p.click(0, 0.3, 0.0006, 0.4);
    p.strike(0.002, STEEL_FRAME, 0.12, { click: 0.1, bright: 0.4 });
    p.strike(p.jit(0.06, 0.2), [[1700, 0.3, 0.03]], 0.04, { click: 0.1 });  // the grip settling
    p.highpass(50);
    return p.finish(0.3, 0.7);
  }],
  // dropped from a hand: a harder fall, a bounce
  drop: [0.6, 2, (p) => {
    p.thump(0, 170, 70, 0.7, 0.06, 0.02);
    p.strike(0, STEEL_FRAME, 0.3, { click: 0.3, bright: 0.5 });
    p.thump(p.jit(0.14, 0.15), 140, 80, 0.25, 0.04, 0.02);
    p.strike(0.14, STEEL_FRAME, 0.1, { click: 0.1, bright: 0.4 });
    p.highpass(45);
    return p.finish(0.6, 0.85);
  }],
  // the thumb laid on the spur before the draw
  thumb: [0.12, 3, (p) => {
    p.rub(0, 0.06, 800, 1500, 1.2, 0.05, { attack: 0.3 });
    p.strike(0.04, [[2400, 0.2, 0.01]], 0.05, { click: 0.15 });
    return p.finish(0.1, 0.3);
  }],
};

export class GunFoley {
  constructor(audio) { this.a = audio; this.cache = new Map(); this.last = new Map(); this.queue = null; }
  get ctx() { return this.a.ctx; }

  _render(name, v) {
    const R = RECIPES[name];
    const key = name + ':' + v;
    if (this.cache.has(key)) return this.cache.get(key);
    const ctx = this.ctx;
    const p = new Pad(ctx.sampleRate, R[0], 977 + v * 7919 + name.length * 131);
    const data = R[2](p);
    const buf = ctx.createBuffer(1, data.length, ctx.sampleRate);
    buf.copyToChannel ? buf.copyToChannel(data, 0) : buf.getChannelData(0).set(data);
    this.cache.set(key, buf);
    return buf;
  }
  // render everything in small slices once the context exists (the shot first)
  warm() {
    if (!this.ctx || this.queue) return;
    const order = ['shot', 'cock', 'dryClick', 'roundIn', 'snap', 'swingOut', 'spin', 'index', 'pluck', 'roundDown', 'tipOut', 'pickup', 'down', 'drop', 'thumb'];
    this.queue = [];
    for (const n of order) for (let v = 0; v < RECIPES[n][1]; v++) this.queue.push([n, v]);
    const step = () => {
      const t0 = performance.now();
      while (this.queue.length && performance.now() - t0 < 8) { const [n, v] = this.queue.shift(); this._render(n, v); }
      if (this.queue.length) setTimeout(step, 30);
    };
    setTimeout(step, 50);
  }
  // play a take: a variant not used last time, a hair of pitch, panned, into the room
  play(name, pan = 0, gain = 1, rev = 0.35, at = null) {
    if (!this.ctx || !RECIPES[name]) return null;
    const ctx = this.ctx, nv = RECIPES[name][1];
    let v = Math.floor(Math.random() * nv);
    if (nv > 1 && v === this.last.get(name)) v = (v + 1) % nv;
    this.last.set(name, v);
    const src = ctx.createBufferSource();
    src.buffer = this._render(name, v);
    src.playbackRate.value = 1 + (Math.random() - 0.5) * 0.05;
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(g);
    this.a._out(g, 'sfx', pan, rev);
    src.start(at ?? ctx.currentTime);
    return src;
  }
  // for tests: render a take offline and report its peak and length
  static recipes() { return Object.keys(RECIPES); }
  static renderOffline(name, v = 0, sr = 48000) {
    const R = RECIPES[name];
    const p = new Pad(sr, R[0], 977 + v * 7919 + name.length * 131);
    return R[2](p);
  }
}
