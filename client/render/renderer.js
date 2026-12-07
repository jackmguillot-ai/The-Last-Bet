// The pixel renderer. Scenes draw into several low-res layers:
//   albedo   - unlit colors of everything
//   emissive - things that glow (added after lighting, feeds bloom)
//   smoke    - white smoke/dust, lit by the light at each pixel
//   shadow   - mask that blocks the main lamp (dealer's looming shadow)
//   overlay  - unlit art drawn on top (title), still dithered into palette
// The post pass lights, blooms, grains, vignettes and quantizes to the
// palette with ordered dithering, then the canvas is upscaled with crisp
// nearest-neighbour pixels by CSS.
import { W, H, RW, RH, SCALE, LAMP } from './layout.js';
import { buildLightMaps, LAMP_PAD, LAMP_W } from './lighting.js';
import { GAMMA_IDX, LEVELS, LEVEL_VALUE, LUT_R, LUT_G, LUT_B, BAYER4 } from './palette.js';
import { makeCanvas } from './roomPainter.js';
import { NEON_LETTER_COUNT } from './roomPainter.js';
import { createGLPost } from './glPost.js';

const BW = RW >> 2, BH = RH >> 2; // bloom buffer (quarter res)

export class Renderer {
  constructor(displayCanvas, settings) {
    this.display = displayCanvas;
    this.display.width = RW;
    this.display.height = RH;
    this.dctx = displayCanvas.getContext('2d');
    this.settings = settings;
    this.maps = buildLightMaps();
    this.grain = new Float32Array(65536);
    for (let i = 0; i < this.grain.length; i++) this.grain[i] = (Math.random() - 0.5) * 2;
    // GPU post pass when available (the 2x frame is ~0.5M pixels); the CPU
    // loop below is the fallback and the reference for what it computes.
    const forceCpu = settings.gpu === false || (typeof location !== 'undefined' && /[?&]cpu\b/.test(location.search));
    this.gl = forceCpu ? null : createGLPost(this.maps, this.grain);
    // Each layer flags itself "used" when a scene asks for its context, so
    // the post pass can skip layers that stayed empty.
    const readBack = !this.gl;
    const mk = () => {
      const c = makeCanvas();
      return {
        canvas: c, _ctx: c.getContext('2d', { willReadFrequently: readBack }), used: false,
        get ctx() { this.used = true; return this._ctx; },
      };
    };
    this.layers = { albedo: mk(), fg: mk(), emissive: mk(), smoke: mk(), shadow: mk(), overlay: mk() };
    this.layers.albedo.used = true;
    this.out = this.gl ? null : this.dctx.createImageData(RW, RH);
    this.bloomR = new Float32Array(BW * BH);
    this.bloomG = new Float32Array(BW * BH);
    this.bloomB = new Float32Array(BW * BH);
    this.tmp = new Float32Array(BW * BH);
    this.frameNo = 0;
    this.listeners = {};
    this.fx = {
      lamp: 1, lampSway: 0, neon: 1, neonLetters: new Float32Array(NEON_LETTER_COUNT).fill(1),
      tv: 0.8, tvGhost: 0, exit: 1, lightning: 0, clockSecond: 0, cameraAngles: [0.45, -0.45],
      brightness: 1, // global fade (menu transitions, blackouts)
      shake: 0,
    };
    this._fxState = {
      nextDrop: 4 + Math.random() * 6, drop: null,
      nextLightning: 9 + Math.random() * 12, flash: null,
      tickAcc: 0, nextNeonGlitch: 3, neonGlitch: null,
      camTargets: [0.45, -0.45], nextCam: [3, 5],
      nextGhost: 40 + Math.random() * 60, ghostT: 0,
    };
  }

  on(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  emit(ev, data) { (this.listeners[ev] || []).forEach((f) => f(data)); }

  // ------------------------------------------------------------ FX update
  update(dt, t) {
    const fx = this.fx, st = this._fxState;
    const flick = this.settings.flicker ?? 1;

    // Main lamp: constant subtle flutter + occasional dropouts.
    let lamp = 1 + (Math.sin(t * 31) * 0.5 + Math.sin(t * 17.3) * 0.5) * 0.025;
    st.nextDrop -= dt;
    if (st.nextDrop <= 0 && !st.drop) {
      const n = 2 + Math.floor(Math.random() * 4);
      st.drop = { t: 0, pattern: Array.from({ length: n }, () => [0.04 + Math.random() * 0.09, 0.08 + Math.random() * 0.45]) };
      st.nextDrop = 5 + Math.random() * 14;
      this.emit('flicker', { strength: 1 });
    }
    if (st.drop) {
      st.drop.t += dt;
      let acc = 0, v = 1, done = true;
      for (const [len, level] of st.drop.pattern) {
        if (st.drop.t < acc + len) { v = level; done = false; break; }
        acc += len;
        if (st.drop.t < acc + 0.05) { v = 1; done = false; break; }
        acc += 0.05;
      }
      lamp *= v;
      if (done) st.drop = null;
    }
    fx.lamp = 1 - (1 - lamp) * flick;
    fx.lampSway = (Math.sin(t * 0.55) * 1.8 + Math.sin(t * 1.37) * 0.5) * (0.4 + 0.6 * flick);

    // Neon: buzz + a couple of unreliable letters.
    fx.neon = 0.9 + Math.sin(t * 50) * 0.03 + Math.random() * 0.04;
    st.nextNeonGlitch -= dt;
    if (st.nextNeonGlitch <= 0) {
      st.neonGlitch = { letter: Math.random() < 0.6 ? 7 : Math.floor(Math.random() * NEON_LETTER_COUNT), t: 0, len: 0.3 + Math.random() * 1.2 };
      st.nextNeonGlitch = 2 + Math.random() * 7;
    }
    fx.neonLetters.fill(1);
    if (st.neonGlitch) {
      st.neonGlitch.t += dt;
      fx.neonLetters[st.neonGlitch.letter] = Math.random() < 0.55 ? 0.08 : 1;
      if (st.neonGlitch.t > st.neonGlitch.len) st.neonGlitch = null;
    }
    // neon and lamp share a circuit: dropouts dim the neon a touch
    if (st.drop) fx.neon *= 0.75 + 0.25 * fx.lamp;

    // TV
    fx.tv = 0.55 + Math.random() * 0.35;
    st.nextGhost -= dt;
    if (st.nextGhost <= 0) { st.ghostT = 0.18; st.nextGhost = 45 + Math.random() * 90; }
    if (st.ghostT > 0) { st.ghostT -= dt; fx.tvGhost = 1; } else fx.tvGhost = 0;

    // Exit sign rarely stutters.
    fx.exit = Math.random() < 0.004 ? 0.2 : 1;
    // the bar bulb is dying: it sags, stutters and sometimes goes out
    st.barT = (st.barT || 0) - dt;
    if (st.barT <= 0) { st.barT = 0.05 + Math.random() * 0.25; st.barV = Math.random() < 0.06 ? 0.05 : Math.random() < 0.15 ? 0.35 + Math.random() * 0.3 : 0.75 + Math.random() * 0.2; }
    fx.bar = (fx.bar ?? 0.8) + ((st.barV ?? 0.8) - (fx.bar ?? 0.8)) * Math.min(1, dt * 18);

    // Lightning.
    st.nextLightning -= dt;
    if (st.nextLightning <= 0 && !st.flash) {
      st.flash = { t: 0, strength: 0.7 + Math.random() * 0.5 };
      st.nextLightning = 16 + Math.random() * 30;
      this.emit('lightning', { strength: st.flash.strength });
    }
    if (st.flash) {
      const ft = (st.flash.t += dt);
      let v = 0;
      if (ft < 0.06) v = 1; else if (ft < 0.12) v = 0.15; else if (ft < 0.2) v = 0.85; else v = Math.max(0, 0.85 - (ft - 0.2) * 1.8);
      fx.lightning = v * st.flash.strength * (0.35 + 0.65 * flick);
      if (ft > 0.8) { st.flash = null; fx.lightning = 0; }
    }

    // Clock: ticks every second, sometimes backwards.
    st.tickAcc += dt;
    if (st.tickAcc >= 1) {
      st.tickAcc -= 1;
      const back = Math.random() < 0.08;
      fx.clockSecond = (fx.clockSecond + (back ? -1 : 1) + 60) % 60;
      this.emit('tick', { back });
    }

    // Security cameras pan slowly and sometimes snap to a new target.
    for (let i = 0; i < 2; i++) {
      st.nextCam[i] -= dt;
      if (st.nextCam[i] <= 0) {
        const sign = i === 0 ? 1 : -1;
        st.camTargets[i] = sign * (0.2 + Math.random() * 0.6);
        st.nextCam[i] = 3 + Math.random() * 6;
        this.emit('camera', { index: i });
      }
      fx.cameraAngles[i] += (st.camTargets[i] - fx.cameraAngles[i]) * Math.min(1, dt * 0.8);
    }

    fx.shake = Math.max(0, fx.shake - dt * 3);
  }

  // Force a blackout pulse (e.g. eliminations).
  blackout(level = 0.1, duration = 0.35) {
    const st = this._fxState;
    st.drop = { t: 0, pattern: [[duration, level], [0.06, 0.6], [0.05, level]] };
  }
  thunderNow(strength = 1) {
    this._fxState.nextLightning = 0;
  }

  // ------------------------------------------------------------ frame
  // Layers are RW x RH; their contexts are scaled so scenes draw in layout
  // units (W x H). Use blit() to copy one full-frame canvas onto another.
  beginFrame() {
    const L = this.layers;
    for (const k of ['emissive', 'smoke', 'shadow', 'overlay', 'fg', 'albedo']) {
      const c = L[k]._ctx;
      c.setTransform(1, 0, 0, 1, 0, 0);
      if (k !== 'albedo' && L[k].used) c.clearRect(0, 0, RW, RH);
      c.setTransform(SCALE, 0, 0, SCALE, 0, 0);
      L[k].used = false;
    }
    return L;
  }

  // Pick the faster post pass on this machine. WebGL can be software
  // emulated (blocklisted GPUs), where the CPU loop wins. Call once a frame.
  tune(dt) {
    const T = this._tune ||= { phase: this.gl ? 'warm' : 'done', n: 0, acc: 0, gpu: 0, gl: this.gl };
    if (T.phase === 'done') return;
    if (dt > 0.2) return; // tab was hidden / hitch
    T.n++;
    if (T.phase === 'warm') { if (T.n >= 45) { T.phase = 'gpu'; T.n = 0; T.acc = 0; } return; }
    T.acc += dt;
    if (T.n < 60) return;
    const avg = T.acc / T.n;
    if (T.phase === 'gpu') {
      T.gpu = avg;
      if (avg < 1 / 50) { T.phase = 'done'; return; }
      this.gl = null; this.out = this.dctx.createImageData(RW, RH);
      T.phase = 'cpu'; T.n = 0; T.acc = 0;
    } else {
      if (avg > T.gpu * 0.92) { this.gl = T.gl; this.out = null; }
      T.phase = 'done';
    }
  }

  blit(ctx, canvas) { ctx.drawImage(canvas, 0, 0, W, H); }

  endFrame() {
    if (this.gl) return this._endFrameGL();
    const s = this.settings;
    const L = this.layers;
    const A = L.albedo.ctx.getImageData(0, 0, RW, RH).data;
    // layers nothing drew into this frame are skipped entirely
    const E = L.emissive.used ? L.emissive._ctx.getImageData(0, 0, RW, RH).data : null;
    const S = L.smoke.used ? L.smoke._ctx.getImageData(0, 0, RW, RH).data : null;
    const SH = L.shadow.used ? L.shadow._ctx.getImageData(0, 0, RW, RH).data : null;
    const O = L.overlay.used ? L.overlay._ctx.getImageData(0, 0, RW, RH).data : null;
    const out = this.out.data;
    const { lamp, neon, stat, tv, win, vig } = this.maps;
    const fx = this.fx;
    const bloomOn = s.bloom !== false && !!E;
    if (bloomOn) this._bloom(E);
    const bR = this.bloomR, bG = this.bloomG, bB = this.bloomB;

    const sway = Math.round(fx.lampSway);
    const li = fx.lamp, ni = fx.neon, ti = fx.tv * 0.6, wi = 0.05 + fx.lightning * 1.6;
    const bright = fx.brightness;
    const grainAmt = (s.grain ?? 0.6) * 14;
    const gOff = (Math.random() * 60000) | 0;
    const limited = s.limitedPalette !== false;
    const dither = s.dither === false ? 0 : 1;
    const haze = 0.07 * bright;
    const bloomK = 1.15 * bright;
    const grain = this.grain;
    const RW4 = RW * 4;

    // Lighting is evaluated once per 2x2 block (maps are layout-res);
    // albedo, smoke, emissive, overlay, grain and dither stay per pixel.
    for (let ly = 0, li2 = 0; ly < H; ly++) {
      const lampRow = ly * LAMP_W + LAMP_PAD - sway;
      const Y0 = ly * 2;
      const by = (Y0 >> 2) * BW;
      for (let lx = 0; lx < W; lx++, li2++) {
        const X0 = lx * 2;
        const p00 = (Y0 * RW + X0) << 2;
        const sh = SH ? SH[p00 + 3] * 0.0033 : 0; // 0..0.85
        const lv = lamp[lampRow + lx] * li * (1 - sh);
        const nv = neon[li2] * ni;
        const tvv = tv[li2] * ti;
        const wv = win[li2] * wi;
        const i3 = li2 * 3;
        const lr = stat[i3] + lv + nv + tvv * 0.55 + wv * 0.6;
        const lg = stat[i3 + 1] + lv * 0.7 + nv * 0.14 + tvv * 0.7 + wv * 0.75;
        const lb = stat[i3 + 2] + lv * 0.42 + nv * 0.16 + tvv * 0.95 + wv;
        // block constants (already scaled by the global fade)
        const mr = lr * bright, mg = lg * bright, mb = lb * bright;
        let ar = lv * haze * 60, ag = lv * haze * 40, ab = lv * haze * 26;
        if (bloomOn) {
          const bi = by + (X0 >> 2);
          ar += bR[bi] * bloomK; ag += bG[bi] * bloomK; ab += bB[bi] * bloomK;
        }
        const sr = (lr * 150 + 4) * bright, sg = (lg * 135 + 3) * bright, sb = (lb * 130 + 4) * bright;
        const v = vig[li2];

        for (let k = 0; k < 4; k++) {
          const dx = k & 1, dy = k >> 1;
          const p = p00 + (dy ? RW4 : 0) + (dx << 2);
          let r = A[p] * mr + ar, g = A[p + 1] * mg + ag, b = A[p + 2] * mb + ab;
          if (S) {
            const sa = S[p + 3] * 0.0039;
            if (sa > 0) { r += sa * sr; g += sa * sg; b += sa * sb; }
          }
          if (E) { r += E[p] * bright; g += E[p + 1] * bright; b += E[p + 2] * bright; }
          if (O) {
            const oa = O[p + 3];
            if (oa) {
              const t = oa * 0.0039;
              r = r * (1 - t) + O[p] * t; g = g * (1 - t) + O[p + 1] * t; b = b * (1 - t) + O[p + 2] * t;
            }
          }
          // soft highlight shoulder: keeps detail in brightly lit faces
          if (r > 170) r = 170 + (r - 170) / (1 + (r - 170) * 0.0105);
          if (g > 170) g = 170 + (g - 170) / (1 + (g - 170) * 0.0105);
          if (b > 170) b = 170 + (b - 170) / (1 + (b - 170) * 0.0105);
          const gr = grain[((p >> 2) + gOff) & 65535] * grainAmt;
          r = r * v + gr; g = g * v + gr; b = b * v + gr;
          // quantize: gamma-spaced LUT + ordered dither
          const bo = BAYER4[((X0 + dx) & 3) + (((Y0 + dy) & 3) << 2)] * dither;
          let ri = r <= 0 ? 0 : r >= 255 ? 31 : GAMMA_IDX[r | 0];
          let gi = g <= 0 ? 0 : g >= 255 ? 31 : GAMMA_IDX[g | 0];
          let bi2 = b <= 0 ? 0 : b >= 255 ? 31 : GAMMA_IDX[b | 0];
          ri = (ri + bo + 0.5) | 0; gi = (gi + bo + 0.5) | 0; bi2 = (bi2 + bo + 0.5) | 0;
          if (ri < 0) ri = 0; else if (ri > 31) ri = 31;
          if (gi < 0) gi = 0; else if (gi > 31) gi = 31;
          if (bi2 < 0) bi2 = 0; else if (bi2 > 31) bi2 = 31;
          if (limited) {
            const idx = (ri * LEVELS + gi) * LEVELS + bi2;
            out[p] = LUT_R[idx]; out[p + 1] = LUT_G[idx]; out[p + 2] = LUT_B[idx];
          } else {
            out[p] = LEVEL_VALUE[ri]; out[p + 1] = LEVEL_VALUE[gi]; out[p + 2] = LEVEL_VALUE[bi2];
          }
          out[p + 3] = 255;
        }
      }
    }
    if (fx.shake > 0.02) {
      // camera shake on eliminations: offset the final blit
      const sx = Math.round((Math.random() - 0.5) * 5 * SCALE * fx.shake), sy = Math.round((Math.random() - 0.5) * 4 * SCALE * fx.shake);
      this.dctx.fillStyle = '#000'; this.dctx.fillRect(0, 0, RW, RH);
      this.dctx.putImageData(this.out, sx, sy);
    } else {
      this.dctx.putImageData(this.out, 0, 0);
    }
    this.frameNo++;
  }

  _endFrameGL() {
    const s = this.settings, fx = this.fx, bright = fx.brightness;
    const img = this.gl.render(this.layers, {
      bloom: s.bloom !== false,
      limited: s.limitedPalette !== false,
      li: fx.lamp, ni: fx.neon, ti: fx.tv * 0.6, wi: 0.05 + fx.lightning * 1.6,
      bright, grainAmt: (s.grain ?? 0.6) * 14, dither: s.dither === false ? 0 : 1,
      bloomK: 1.15 * bright, haze: 0.07 * bright,
      sway: Math.round(fx.lampSway), gOff: (Math.random() * 60000) | 0,
    });
    const d = this.dctx;
    if (fx.shake > 0.02) {
      const sx = Math.round((Math.random() - 0.5) * 5 * SCALE * fx.shake), sy = Math.round((Math.random() - 0.5) * 4 * SCALE * fx.shake);
      d.fillStyle = '#000'; d.fillRect(0, 0, RW, RH);
      d.drawImage(img, sx, sy);
    } else {
      d.drawImage(img, 0, 0);
    }
    this.frameNo++;
  }

  // Downsample emissive 2x and box-blur it a few times.
  _bloom(E) {
    const R = this.bloomR, G = this.bloomG, B = this.bloomB;
    for (let y = 0; y < BH; y++) {
      for (let x = 0; x < BW; x++) {
        // 4x4 block, sampled on a 2x2 grid (plenty for a blur source)
        const p0 = ((y * 4) * RW + x * 4) * 4, p1 = p0 + RW * 8;
        const i = y * BW + x;
        R[i] = (E[p0] + E[p0 + 8] + E[p1] + E[p1 + 8]) * 0.25;
        G[i] = (E[p0 + 1] + E[p0 + 9] + E[p1 + 1] + E[p1 + 9]) * 0.25;
        B[i] = (E[p0 + 2] + E[p0 + 10] + E[p1 + 2] + E[p1 + 10]) * 0.25;
      }
    }
    for (const buf of [R, G, B]) {
      this._blurH(buf, 4); this._blurV(buf, 4);
      this._blurH(buf, 3); this._blurV(buf, 3);
    }
  }
  _blurH(buf, r) {
    const tmp = this.tmp, inv = 1 / (2 * r + 1);
    for (let y = 0; y < BH; y++) {
      const row = y * BW;
      let acc = 0;
      for (let k = -r; k <= r; k++) acc += buf[row + Math.min(BW - 1, Math.max(0, k))];
      for (let x = 0; x < BW; x++) {
        tmp[row + x] = acc * inv;
        acc += buf[row + Math.min(BW - 1, x + r + 1)] - buf[row + Math.max(0, x - r)];
      }
    }
    buf.set(tmp);
  }
  _blurV(buf, r) {
    const tmp = this.tmp, inv = 1 / (2 * r + 1);
    for (let x = 0; x < BW; x++) {
      let acc = 0;
      for (let k = -r; k <= r; k++) acc += buf[Math.min(BH - 1, Math.max(0, k)) * BW + x];
      for (let y = 0; y < BH; y++) {
        tmp[y * BW + x] = acc * inv;
        acc += buf[Math.min(BH - 1, y + r + 1) * BW + x] - buf[Math.max(0, y - r) * BW + x];
      }
    }
    buf.set(tmp);
  }
}
