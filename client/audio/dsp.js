// dsp.js: the sketchpad every sound in the club is drawn on, sample by
// sample, before it is ever played. No oscillators strung together at play
// time: each recipe is a small physical model rendered once into a buffer.
//
//   - things that ring (steel, brass, glass, wood, a table, a chest) are
//     banks of damped modes, driven by the force of the contact that struck
//     them: a hard contact is a pulse a few microseconds long and rings every
//     mode, a soft one (a knuckle, felt, a hand) is milliseconds long and
//     only reaches the low ones, exactly as in the real thing;
//   - rubbing is friction: band-limited noise with a rough grain, or, for
//     what creaks and squeals (hinges, leather, a chair, a fingernail), a
//     stick-slip pulse train driving the body's modes;
//   - air is turbulence: noise under envelopes and moving filters;
//   - a throat is a source and a tract: glottal pulses with jitter and
//     shimmer, aspiration noise, through moving formant resonators;
//   - a blast is a Friedlander pressure wave;
//   - a room is a convolution (FFT, below) with its impulse response.
// Everything is seeded, so a recipe renders the same take every time.

export const TAU = Math.PI * 2;

export function rng(seed) {
  let s = (Math.imul(seed | 0, 2654435761) ^ 0x9e3779b9) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

// ---------------------------------------------------------------- filters
// RBJ cookbook biquads, direct form I, state kept between calls
export class Biquad {
  constructor(sr) { this.sr = sr; this.x1 = this.x2 = this.y1 = this.y2 = 0; this.set('lp', 1000, 0.707); }
  set(type, f, q = 0.707, gainDb = 0) {
    const sr = this.sr, w = TAU * Math.min(f, sr * 0.49) / sr, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q), A = Math.pow(10, gainDb / 40);
    let b0, b1, b2, a0, a1, a2;
    switch (type) {
      case 'hp': b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; break;
      case 'bp': b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; break;
      case 'notch': b0 = 1; b1 = -2 * c; b2 = 1; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; break;
      case 'peak': b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; break;
      case 'ls': { const k = 2 * Math.sqrt(A) * al; b0 = A * ((A + 1) - (A - 1) * c + k); b1 = 2 * A * ((A - 1) - (A + 1) * c); b2 = A * ((A + 1) - (A - 1) * c - k); a0 = (A + 1) + (A - 1) * c + k; a1 = -2 * ((A - 1) + (A + 1) * c); a2 = (A + 1) + (A - 1) * c - k; break; }
      case 'hs': { const k = 2 * Math.sqrt(A) * al; b0 = A * ((A + 1) + (A - 1) * c + k); b1 = -2 * A * ((A - 1) + (A + 1) * c); b2 = A * ((A + 1) + (A - 1) * c - k); a0 = (A + 1) - (A - 1) * c + k; a1 = 2 * ((A - 1) - (A + 1) * c); a2 = (A + 1) - (A - 1) * c - k; break; }
      default: b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al;
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
    return this;
  }
  tick(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
  run(d, i0 = 0, i1 = d.length) { for (let i = i0; i < i1; i++) d[i] = this.tick(d[i]); return d; }
}
export const bq = (sr, type, f, q, g) => new Biquad(sr).set(type, f, q, g);

// one-pole lowpass / highpass, cheap
export function lp1(d, sr, fc) { const k = 1 - Math.exp(-TAU * fc / sr); let y = 0; for (let i = 0; i < d.length; i++) { y += (d[i] - y) * k; d[i] = y; } return d; }
export function hp1(d, sr, fc) { const k = Math.exp(-TAU * fc / sr); let x1 = 0, y = 0; for (let i = 0; i < d.length; i++) { const x = d[i]; y = k * (y + x - x1); x1 = x; d[i] = y; } return d; }

// ---------------------------------------------------------------- FFT
// in-place radix-2 complex FFT (re, im of length 2^k)
export function fft(re, im, inv = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (inv ? TAU : -TAU) / len, wr = Math.cos(ang), wi = Math.sin(ang), h = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < h; k++) {
        const a = i + k, b = a + h;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
      }
    }
  }
  if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
// the spectrum of a kernel, zero-padded to n (a power of two), for reuse
export function spectrum(b, n) {
  const re = new Float64Array(n), im = new Float64Array(n);
  re.set(b.length > n ? b.subarray(0, n) : b);
  fft(re, im);
  return { re, im, n, len: b.length };
}
// linear convolution of a with a kernel (a Float32Array, or a spectrum
// from spectrum() whose n is at least a.length + kernel length - 1)
export function convolve(a, b) {
  const blen = b.re ? b.len : b.length, L = a.length + blen - 1;
  let n = 1; while (n < L) n <<= 1;
  if (b.re && b.n < n) throw new Error('kernel spectrum too short');
  const B = b.re ? b : spectrum(b, n);
  n = B.n;
  const ar = new Float64Array(n), ai = new Float64Array(n);
  ar.set(a);
  fft(ar, ai);
  const br = B.re, bi = B.im;
  for (let i = 0; i < n; i++) { const r = ar[i] * br[i] - ai[i] * bi[i]; ai[i] = ar[i] * bi[i] + ai[i] * br[i]; ar[i] = r; }
  fft(ar, ai, true);
  const out = new Float32Array(L);
  for (let i = 0; i < L; i++) out[i] = ar[i];
  return out;
}

// ---------------------------------------------------------------- vowels
// formants (Hz) of a big, old male voice; F1..F4 and their bandwidths
export const VOWEL = {
  a: [[700, 1120, 2380, 3350], [110, 120, 160, 250]],
  e: [[470, 1760, 2380, 3300], [80, 110, 160, 250]],
  i: [[290, 2120, 2850, 3500], [60, 110, 180, 250]],
  o: [[520, 860, 2320, 3250], [90, 100, 150, 250]],
  u: [[320, 780, 2200, 3200], [70, 90, 150, 250]],
  y: [[440, 1350, 2300, 3300], [90, 120, 160, 250]], // the neutral schwa
  h: [[560, 1400, 2450, 3400], [220, 260, 300, 400]], // breath: an open, slack tract
  n: [[260, 1100, 2300, 3200], [70, 300, 300, 400]], // a hum through the nose
};

// ---------------------------------------------------------------- the pad
export class Pad {
  constructor(sr, sec, seed = 1, channels = 1) {
    this.sr = sr; this.n = Math.ceil(sr * sec); this.seed = seed;
    this.ch = []; for (let c = 0; c < channels; c++) this.ch.push(new Float32Array(this.n));
    this.d = this.ch[0];
    this.r = rng(seed);
  }
  // a view on one channel of a stereo pad: same buffers, its own dice
  channel(c) {
    const v = Object.create(Pad.prototype);
    v.sr = this.sr; v.n = this.n; v.seed = this.seed + c * 7177; v.ch = this.ch; v.d = this.ch[c]; v.r = rng(v.seed);
    return v;
  }
  rand() { return this.r(); }
  range(a, b) { return a + (b - a) * this.r(); }
  jit(v, k) { return v * (1 + (this.r() * 2 - 1) * k); }
  pick(a) { return a[Math.floor(this.r() * a.length)]; }
  noise() { return this.r() * 2 - 1; }
  // gaussian-ish
  gauss() { return (this.r() + this.r() + this.r() + this.r() - 2) * 1.2247; }
  idx(t) { return Math.max(0, Math.round(t * this.sr)); }
  samples(sec) { return Math.max(1, Math.round(sec * this.sr)); }
  // add an array into the pad at time t
  add(t, src, gain = 1, d = this.d) {
    const i0 = this.idx(t), n = Math.min(src.length, d.length - i0);
    for (let i = 0; i < n; i++) d[i0 + i] += gain * src[i];
  }

  // ------------------------------------------------ excitations (force)
  // the force of a contact: a raised-cosine pulse of the contact's duration
  // (Hertz: hard on hard is microseconds, a fingertip several ms), with
  // unit area, so low modes take the same blow whatever the hardness
  pulse(dur) {
    const n = Math.max(1, Math.round(dur * this.sr)), a = new Float32Array(n + 1);
    let s = 0;
    for (let i = 0; i <= n; i++) { a[i] = Math.sin(Math.PI * i / Math.max(1, n)) ** 2 || (n <= 1 ? 1 : 0); s += a[i]; }
    for (let i = 0; i <= n; i++) a[i] /= s;
    return a;
  }
  // a rough contact: the pulse with grit on it (a rattling, a scuff)
  roughPulse(dur, grit = 0.5) {
    const a = this.pulse(dur);
    for (let i = 0; i < a.length; i++) a[i] *= 1 + grit * this.noise();
    return a;
  }
  // noise as force, under an envelope function e(s, p) (s seconds, p 0..1)
  noiseForce(dur, env, color = 0) {
    const n = this.samples(dur), a = new Float32Array(n);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < n; i++) {
      let x = this.noise();
      if (color === 1) { b0 = 0.99765 * b0 + x * 0.099046; b1 = 0.963 * b1 + x * 0.2965164; b2 = 0.57 * b2 + x * 1.0526913; x = (b0 + b1 + b2 + x * 0.1848) * 0.25; }
      else if (color === 2) { b0 = (b0 + 0.02 * x) / 1.02; x = b0 * 3.5; }
      a[i] = x * env(i / this.sr, i / n);
    }
    return a;
  }
  // stick-slip friction: a train of slips, each a little impulse, at a rate
  // that follows rate(s, p) (Hz), with jitter in timing and size. Drives a
  // body's modes into a creak, a squeal, a judder.
  stickSlip(dur, rate, amp, opt = {}) {
    const n = this.samples(dur), a = new Float32Array(n), jt = opt.jitter ?? 0.15, ja = opt.ampJit ?? 0.5, w = opt.width ?? 0.00012;
    const pw = Math.max(1, Math.round(w * this.sr));
    let t = 0;
    while (t < dur) {
      const p = t / dur, f = Math.max(2, rate(t, p));
      const i0 = Math.round(t * this.sr), A = amp(t, p) * (1 - ja + ja * 2 * this.r());
      for (let k = 0; k < pw && i0 + k < n; k++) a[i0 + k] += A * (1 - k / pw) * (k === 0 ? 1 : 0.6);
      t += (1 / f) * (1 + jt * this.gauss() * 0.5);
    }
    return a;
  }

  // ------------------------------------------------ resonant bodies
  // drive damped modes [[f, a, tau], ...] with a force signal, add at t.
  // opt.fj/aj/tj: per-take jitter of frequency, amplitude, decay
  modal(t, exc, modes, gain = 1, opt = {}) {
    const sr = this.sr, d = opt.d || this.d, i0 = this.idx(t);
    const fj = opt.fj ?? 0.015, aj = opt.aj ?? 0.2, tj = opt.tj ?? 0.12;
    for (const m of modes) {
      const f = this.jit(m[0], fj);
      if (f >= sr * 0.48) continue;
      const a = gain * this.jit(m[1], aj), tau = this.jit(m[2], tj);
      const w = TAU * f / sr, r = Math.exp(-1 / (tau * sr)), c1 = 2 * r * Math.cos(w), c2 = -r * r, k = a * Math.sin(w);
      const n = Math.min(d.length - i0, exc.length + Math.ceil(tau * sr * 7));
      let y1 = 0, y2 = 0;
      for (let i = 0; i < n; i++) {
        const x = i < exc.length ? exc[i] : 0;
        const y = c1 * y1 + c2 * y2 + k * x;
        y2 = y1; y1 = y;
        d[i0 + i] += y;
      }
    }
  }
  // a strike: a contact of a given hardness (contact time, s) on a body
  strike(t, modes, gain = 1, contact = 0.00005, opt = {}) {
    const exc = opt.grit ? this.roughPulse(contact, opt.grit) : this.pulse(contact);
    this.modal(t, exc, modes, gain, opt);
    // the contact's own sound: the air squeezed out, the surfaces' click
    if (opt.click !== 0) this.click(t, gain * (opt.click ?? 0.25), Math.max(contact, 0.00004), opt.d);
  }
  // a tiny broadband tick: the contact itself, as heard in the air
  click(t, a, len = 0.0001, d = this.d) {
    const i0 = this.idx(t), n = Math.max(3, Math.round(len * this.sr * 5)), tau = Math.max(0.5, len * this.sr);
    let x1 = 0;
    for (let i = 0; i < n && i0 + i < d.length; i++) {
      const x = this.noise() * Math.exp(-i / tau);
      d[i0 + i] += a * (x - x1 * 0.6); x1 = x;
    }
  }

  // ------------------------------------------------ noise layers
  // noise under an envelope through a chain of biquads; filters may sweep:
  // spec entries are [type, f0, f1, q] (f1 the end frequency, log sweep)
  air(t, dur, env, spec = [], gain = 1, opt = {}) {
    const sr = this.sr, d = opt.d || this.d, i0 = this.idx(t), n = Math.min(d.length - i0, this.samples(dur));
    const fs = spec.map(([ty, f0, , q, g]) => bq(sr, ty, f0, q, g));
    const color = opt.color || 0, grain = opt.grain || 0;
    let b0 = 0, b1 = 0, b2 = 0, g = 1, gc = 0;
    for (let i = 0; i < n; i++) {
      if ((i & 31) === 0) for (let k = 0; k < spec.length; k++) { const [ty, f0, f1, q, gd] = spec[k]; if (f1 && f1 !== f0) fs[k].set(ty, f0 * Math.pow(f1 / f0, i / n), q, gd); }
      let x = this.noise();
      if (color === 1) { b0 = 0.99765 * b0 + x * 0.099046; b1 = 0.963 * b1 + x * 0.2965164; b2 = 0.57 * b2 + x * 1.0526913; x = (b0 + b1 + b2 + x * 0.1848) * 0.25; }
      else if (color === 2) { b0 = (b0 + 0.02 * x) / 1.02; x = b0 * 3.5; }
      if (grain) { if (--gc <= 0) { g = 1 - grain + grain * 1.7 * this.r(); gc = 8 + this.r() * (opt.grainLen || 180); } x *= g; }
      for (let k = 0; k < fs.length; k++) x = fs[k].tick(x);
      d[i0 + i] += gain * x * env(i / sr, i / n);
    }
  }
  // a pitched body that sags as it is hit (a skin, a chest, a soft thing)
  thump(t, f0, f1, a, tau, glide = 0.03, opt = {}) {
    const sr = this.sr, d = opt.d || this.d, i0 = this.idx(t), n = Math.min(d.length - i0, Math.ceil(tau * sr * 6));
    const att = opt.attack ?? 0.0015;
    let ph = this.r() * 0.3;
    for (let i = 0; i < n; i++) {
      const s = i / sr, f = f1 + (f0 - f1) * Math.exp(-s / glide);
      ph += TAU * f / sr;
      d[i0 + i] += a * Math.exp(-s / tau) * Math.sin(ph) * Math.min(1, s / att);
    }
  }
  // a Friedlander blast wave: overpressure P, positive phase T+, the
  // negative phase after it (its depth set by b)
  friedlander(t, P, Tp, b = 1.6, d = this.d) {
    const sr = this.sr, i0 = this.idx(t), n = Math.min(d.length - i0, Math.ceil(Tp * sr * 9));
    for (let i = 0; i < n; i++) { const x = i / sr / Tp; d[i0 + i] += P * (1 - x) * Math.exp(-b * x); }
  }

  // ------------------------------------------------ the voice
  // glottal source: Rosenberg pulses (their derivative, as radiated) at f0(s,p),
  // with jitter, shimmer, aspiration riding the open phase, and creak
  // (irregular, alternating periods) when opt.creak > 0
  glottis(dur, f0, amp, opt = {}) {
    const sr = this.sr, n = this.samples(dur), out = new Float32Array(n);
    const jit = opt.jitter ?? 0.02, shim = opt.shimmer ?? 0.12, oq = opt.oq ?? 0.6, asp = opt.breath ?? 0.15, creak = opt.creak ?? 0;
    let i = 0, alt = 1;
    while (i < n) {
      const s = i / sr, p = i / n, F = Math.max(18, f0(s, p) * (1 + jit * this.gauss()));
      let T = sr / F;
      if (creak > 0) { alt = -alt; T *= 1 + creak * 0.35 * alt + creak * 0.25 * this.gauss(); }
      const Te = Math.max(4, Math.round(T)), To = Te * oq, Tp = To * 0.7, Tn = To - Tp;
      const A = amp(s, p) * (1 + shim * this.gauss() * 0.5) * (creak > 0 ? (alt > 0 ? 1 : 1 - creak * 0.5) : 1);
      let prev = 0;
      for (let k = 0; k < Te && i + k < n; k++) {
        let g = 0;
        if (k < Tp) g = 0.5 * (1 - Math.cos(Math.PI * k / Tp));
        else if (k < To) g = Math.cos(Math.PI * (k - Tp) / (2 * Tn));
        const dg = g - prev; prev = g;
        // (the flow's derivative scaled by the period, so loudness does not
        // depend on pitch; the breath noise rides the open glottis)
        out[i + k] += A * (dg * Te * 0.5 + asp * (0.3 + g) * this.noise());
      }
      i += Te;
    }
    return out;
  }
  // a vocal tract: four resonators whose formants move through targets
  // [[t, vowelKey or [F, B]], ...] (t 0..1 of the source's length)
  tract(t, src, path, gain = 1, opt = {}) {
    const sr = this.sr, d = opt.d || this.d, i0 = this.idx(t), n = Math.min(src.length, d.length - i0);
    const scale = opt.scale ?? 1, bwk = opt.bw ?? 1;
    const get = (v) => (typeof v === 'string' ? VOWEL[v] : v);
    const st = [0, 0, 0, 0].map(() => [0, 0]);
    const co = [0, 0, 0, 0].map(() => [0, 0, 0]);
    const tune = (p) => {
      let a = path[0], b = path[path.length - 1];
      for (let k = 0; k < path.length - 1; k++) if (p >= path[k][0] && p <= path[k + 1][0]) { a = path[k]; b = path[k + 1]; break; }
      const u = b[0] > a[0] ? Math.min(1, Math.max(0, (p - a[0]) / (b[0] - a[0]))) : 0, sm = u * u * (3 - 2 * u);
      const A = get(a[1]), B = get(b[1]);
      for (let k = 0; k < 4; k++) {
        const F = (A[0][k] + (B[0][k] - A[0][k]) * sm) * scale, W = (A[1][k] + (B[1][k] - A[1][k]) * sm) * bwk;
        const r = Math.exp(-Math.PI * W / sr), w = TAU * Math.min(F, sr * 0.45) / sr;
        co[k][0] = 2 * r * Math.cos(w); co[k][1] = -r * r; co[k][2] = 1 - co[k][0] - co[k][1];
      }
    };
    for (let i = 0; i < n; i++) {
      if ((i & 31) === 0) tune(i / n);
      let x = src[i];
      for (let k = 0; k < 4; k++) { const c = co[k], s = st[k]; const y = c[2] * x + c[0] * s[0] + c[1] * s[1]; s[1] = s[0]; s[0] = y; x = y; }
      d[i0 + i] += gain * x;
    }
  }

  // ------------------------------------------------ space and finish
  // a reflection: a stretch of this pad, delayed, darker
  echo(src, t, gain, lp, d = this.d) {
    const i0 = this.idx(t), k = 1 - Math.exp(-TAU * lp / this.sr);
    let y = 0, y2 = 0;
    for (let i = 0; i < src.length && i0 + i < d.length; i++) { y += (src[i] - y) * k; y2 += (y - y2) * k; d[i0 + i] += gain * y2; }
  }
  // the whole pad through a filter
  filter(type, f, q = 0.707, g = 0) { for (const d of this.ch) bq(this.sr, type, f, q, g).run(d); return this; }
  highpass(fc) { for (const d of this.ch) hp1(d, this.sr, fc); return this; }
  // soft clip (the ear overloaded), normalise to a peak, fade the ends
  finish(drive = 0, peak = 0.9, fadeIn = 0) {
    let m = 0;
    for (const d of this.ch) {
      if (drive > 0) { const k = Math.tanh(drive); let pk = 0; for (let i = 0; i < d.length; i++) pk = Math.max(pk, Math.abs(d[i])); if (pk > 0) for (let i = 0; i < d.length; i++) d[i] = Math.tanh(d[i] / pk * drive) / k * pk; }
      // remove any DC the recipe left
      let s = 0; for (let i = 0; i < d.length; i++) s += d[i]; s /= d.length || 1;
      if (Math.abs(s) > 1e-6) for (let i = 0; i < d.length; i++) d[i] -= s;
      for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i]));
    }
    const g = m > 0 ? peak / m : 0;
    const f = Math.min(this.n, Math.round(this.sr * 0.004)), fi = Math.round(this.sr * fadeIn);
    for (const d of this.ch) {
      for (let i = 0; i < d.length; i++) d[i] *= g;
      for (let i = 0; i < f; i++) d[d.length - 1 - i] *= i / f;
      for (let i = 0; i < fi && i < d.length; i++) d[i] *= i / fi;
    }
    return this.ch.length > 1 ? this.ch : this.d;
  }
  // a seamless loop: the last xf seconds crossfaded (equal power) onto the
  // start, the pad shortened by that much
  loop(xf, peak = 0.8) {
    const n = this.n, x = Math.round(xf * this.sr), L = n - x;
    this.ch = this.ch.map((d) => {
      const o = d.slice(0, L);
      for (let i = 0; i < x; i++) { const u = i / x; o[i] = o[i] * Math.sin(u * Math.PI / 2) + d[L + i] * Math.cos(u * Math.PI / 2); }
      return o;
    });
    this.n = L; this.d = this.ch[0];
    let m = 0;
    for (const d of this.ch) for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i]));
    if (m > 0) for (const d of this.ch) for (let i = 0; i < d.length; i++) d[i] *= peak / m;
    return this.ch.length > 1 ? this.ch : this.d;
  }
}

// ---------------------------------------------------------------- envelopes
export const env = {
  // attack a (s), exponential decay tau (s)
  ad: (a, tau) => (s) => (s < a ? s / a : Math.exp(-(s - a) / tau)),
  // rise to a peak at fraction pk of the length, fall with power k
  hump: (pk = 0.3, k = 1.5) => (s, p) => (p < pk ? Math.sin(p / pk * Math.PI / 2) : Math.pow(Math.max(0, 1 - (p - pk) / (1 - pk)), k)),
  flat: (fi = 0.05, fo = 0.1) => (s, p) => Math.min(1, p / fi, (1 - p) / fo),
};

// modes of a free bar (beam): 1, 2.756, 5.404, 8.933, 13.34 times the first
export const BAR = [1, 2.756, 5.404, 8.933, 13.34];
// a set of modes for a body: base frequency, ratios, amplitudes falling by
// fall per mode, decay tau falling by tf per mode
export function body(f, ratios, a0, tau0, fall = 0.75, tf = 0.7) {
  return ratios.map((r, i) => [f * r, a0 * Math.pow(fall, i), tau0 * Math.pow(tf, i)]);
}
// a real solid has hundreds of modes, more of them the higher you go; a
// handful of pure ones sounds like a bell, not a clack. modes() deals a
// dense set between fLo and fHi (the density rising with frequency, as in
// a plate or a block), amplitudes random and tilting down by `tilt`
// (octaves^-tilt), each decaying at the material's loss factor: tau = Q/(pi f).
// Steel bolted into a gun is Q ~ 150-400, brass ~ 500, oak ~ 30, felt-damped
// oak ~ 15, glass ~ 1500.
export function modes(seed, fLo, fHi, n, Q, tilt = 0.3) {
  const r = rng(seed), out = [];
  for (let k = 0; k < n; k++) {
    const u = (k + r()) / n, f = fLo * Math.pow(fHi / fLo, Math.pow(u, 0.75));
    const a = (0.35 + 0.65 * Math.sqrt(r())) * Math.pow(f / fLo, -tilt);
    out.push([f, a, Q / (Math.PI * f)]);
  }
  return out;
}
// the same body more (k < 1) or less damped
export const damp = (m, k) => m.map(([f, a, t]) => [f, a, t * k]);
// where a body is struck changes which modes speak: weight modes by a mode
// shape at position x (0..1)
export function at(modes, x) {
  return modes.map(([f, a, tau], i) => [f, a * (0.25 + 0.75 * Math.abs(Math.sin((i + 1) * Math.PI * x + 0.3))), tau]);
}
