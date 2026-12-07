// DeathCam: what you see when the house settles you.
//   1. BLOOD    a gun-barrel style wash: blood pours down from the top edge in
//               one solid curtain with a soft, rounded front until it
//               covers the screen.
//   2. FLICKER  the picture stutters: blood, black, static, torn frames.
//   3. CAMERA   you're out of your body and on the security system: a green
//               night-vision feed of the live table (wide fisheye, scanlines,
//               noise, tearing, CAM label, blinking REC dot and timestamp).
//               You keep watching the night from there; ← / → (or click)
//               switch between cameras.
// It runs as a post-pass on the final 480x270 frame, so the room, the dealer
// and the other players keep playing underneath it.
import { W, H, RW, RH, SCALE } from './layout.js';

const BLOOD_T = 2.7;     // the wash
const BLOOD = '#a8000b'; // one colour, deep and wet
const FLICKER_T = 1.3;   // the stutter
const FADE_OUT_T = 0.5;

// Cameras: the 3D room renders each security camera's own view (CCTV in
// world/room3d.js); here each gets a slight roll and its lens bulge.
const CAMS = [
  { name: 'CAM 01', cx: 240, cy: 135, zoom: 1.04, roll: -0.03, barrel: 0.26, label: 'TABLE' },
  { name: 'CAM 02', cx: 240, cy: 135, zoom: 1.04, roll: 0.025, barrel: 0.22, label: 'MAIN FLOOR' },
  { name: 'CAM 03', cx: 240, cy: 135, zoom: 1.04, roll: 0.015, barrel: 0.22, label: 'THE HOUSE' },
];

export class DeathCam {
  constructor({ audio, settings } = {}) {
    this.audio = audio;
    this.settings = settings;
    this.active = false;
    this.stage = null;
    this.t = 0;
    this.cam = 1;           // start on CAM 02: the wide view from the corner
    this.switchT = 0;       // static burst while changing camera
    this.fade = 0;          // 0..1 while closing
    this.maps = CAMS.map((c) => buildMap(c));
    this.buf = null;
    this.out = null;
    this.drips = null;
    this.listeners = {};
  }
  on(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  emit(ev, d) { (this.listeners[ev] || []).forEach((f) => f(d)); }
  get inCamera() { return this.active && this.stage === 'cam'; }

  start() {
    this.active = true;
    this.stage = 'blood';
    this.t = 0;
    this.fade = 0;
    this.closing = false;
    this.cam = 1;
    this.drips = makeCurtain();
    this.emit('stage', 'blood');
  }
  stop(immediate = false) {
    if (!this.active) return;
    if (immediate || this.stage !== 'cam') { this._end(); return; }
    this.closing = true;
    this.fade = 0;
  }
  _end() {
    this.active = false; this.stage = null; this.closing = false;
    this.emit('stage', null);
  }
  switchCam(dir = 1) {
    if (!this.inCamera) return;
    this.cam = (this.cam + dir + CAMS.length) % CAMS.length;
    this.switchT = 0.28;
    this.audio?.staticBurst?.(0.22);
    this.audio?.servo?.(dir > 0 ? 0.6 : -0.6);
    this.emit('cam', CAMS[this.cam]);
  }
  get camInfo() { return CAMS[this.cam]; }

  update(dt) {
    if (!this.active) return;
    this.t += dt;
    if (this.switchT > 0) this.switchT -= dt;
    if (this.stage === 'blood' && this.t >= BLOOD_T) {
      this.stage = 'flicker'; this.t = 0; this.emit('stage', 'flicker');
      this.audio?.staticBurst?.(FLICKER_T);
    } else if (this.stage === 'flicker' && this.t >= FLICKER_T) {
      this.stage = 'cam'; this.t = 0; this.emit('stage', 'cam');
      this.audio?.servo?.(0.4);
    }
    if (this.closing) {
      this.fade += dt / FADE_OUT_T;
      if (this.fade >= 1) this._end();
    }
  }

  // Draw on top of the finished frame.
  // ctx is the display canvas (RW x RH, identity transform). Vector work is
  // done in layout units under a SCALE transform; pixel work in render px.
  render(ctx) {
    if (!this.active) return;
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    try { this._render(ctx); } finally { ctx.setTransform(1, 0, 0, 1, 0, 0); }
  }
  _render(ctx) {
    const calm = (this.settings?.get?.('flicker') ?? 1) < 0.2; // photosensitive-friendly
    if (this.stage === 'blood') return this._blood(ctx, this.t);
    if (this.stage === 'flicker') return this._flicker(ctx, this.t, calm);
    this._camera(ctx, calm);
    if (this.closing) {
      // a last burst of static, then back to the room
      const k = this.fade;
      if (k < 0.6) this._static(ctx, 0.5 + k);
      else { ctx.fillStyle = `rgba(0,0,0,${1 - (k - 0.6) / 0.4})`; ctx.fillRect(0, 0, W, H); }
    }
  }

  // ---------------------------------------------------------------- 1. blood
  // Front of the pour at column x (2px wide) and time t.
  _front(x, t) {
    const D = this.drips;
    const tt = Math.max(0, t - D.delay[x]);
    return D.speed[x] * tt + 0.5 * D.accel * tt * tt;
  }
  _blood(ctx, t) {
    const D = this.drips;
    const k = Math.min(1, t / BLOOD_T);
    // the room dims underneath as it comes
    ctx.fillStyle = `rgba(0, 0, 0, ${Math.min(0.55, k * 0.7)})`;
    ctx.fillRect(0, 0, W, H);

    // One solid colour: a single curtain pouring from the top edge, its
    // front in slow, soft, rounded lobes. It is painted into a mask first so
    // its rim (dark outside, glossy inside) follows the one edge.
    const M = (this._mask ||= layer()), G = (this._gloss ||= layer());
    const m = M.ctx;
    m.setTransform(1, 0, 0, 1, 0, 0); m.clearRect(0, 0, RW, RH);
    m.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    m.fillStyle = BLOOD;
    const n = D.cols, step = W / (n - 1);
    const fy = (i) => this._front(i, t);
    m.beginPath();
    m.moveTo(-2, -2);
    m.lineTo(-2, fy(0));
    // a smooth front: quadratic through the midpoints of the samples
    for (let i = 0; i < n - 1; i++) {
      const x0 = i * step, x1 = (i + 1) * step;
      m.quadraticCurveTo(x0, fy(i), (x0 + x1) / 2, (fy(i) + fy(i + 1)) / 2);
    }
    m.lineTo(W + 2, fy(n - 1));
    m.lineTo(W + 2, -2);
    m.closePath();
    m.fill();
    // the blood, with a soft dark rim just outside its edge (wet on the glass)
    ctx.save();
    ctx.shadowColor = 'rgba(16, 0, 0, 0.9)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 1.5;
    ctx.drawImage(M.c, 0, 0, W, H);
    ctx.restore();
    // the glossy rim: a lighter band riding just inside the lower edge
    const gl = G.ctx;
    gl.setTransform(1, 0, 0, 1, 0, 0);
    gl.globalCompositeOperation = 'source-over';
    gl.clearRect(0, 0, RW, RH);
    gl.drawImage(M.c, 0, 0);
    gl.globalCompositeOperation = 'source-in';
    gl.fillStyle = '#ff5a48'; gl.fillRect(0, 0, RW, RH);
    gl.globalCompositeOperation = 'destination-out';
    gl.drawImage(M.c, 0, -Math.round(2.2 * SCALE));
    ctx.save();
    ctx.globalAlpha = 0.32;
    ctx.drawImage(G.c, 0, 0, W, H);
    ctx.restore();
    // once it covers everything, it keeps going darker
    if (k > 0.8) {
      ctx.fillStyle = `rgba(20, 0, 0, ${Math.min(0.7, (k - 0.8) * 3.2)})`;
      ctx.fillRect(0, 0, W, H);
    }
  }
  // ---------------------------------------------------------------- 2. flicker
  _flicker(ctx, t, calm) {
    const k = t / FLICKER_T;
    if (calm) {
      // gentle cross-fade instead of strobing: blood dissolves into the camera
      this._camera(ctx, true);
      if (k < 0.8) this._static(ctx, 0.25 * (1 - k));
      ctx.fillStyle = `rgba(42, 0, 0, ${Math.max(0, 1 - k * 1.3)})`;
      ctx.fillRect(0, 0, W, H);
      return;
    }
    // pick a "frame type" per ~60 ms slice, deterministic within the slice
    const slice = Math.floor(t / 0.06);
    const r = hash(slice * 7.31 + 1.7);
    const camChance = 0.15 + k * 0.6;
    if (r < 0.22 - k * 0.15) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); }
    else if (r < 0.5) { this._bloodStill(ctx, 1 - k * 0.5); this._tear(ctx, slice); }
    else if (r < 1 - camChance) { this._static(ctx, 1); }
    else { this._camera(ctx, false); this._tear(ctx, slice); if (hash(slice + 0.3) < 0.5) this._static(ctx, 0.35); }
    // a dying-lamp white pop now and then
    if (hash(slice * 3.1 + 9) > 0.93) { ctx.fillStyle = 'rgba(255,240,230,0.35)'; ctx.fillRect(0, 0, W, H); }
  }
  _bloodStill(ctx, level) {
    ctx.fillStyle = BLOOD; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = `rgba(20, 0, 0, ${0.6 * (1 - level)})`;
    ctx.fillRect(0, 0, W, H);
  }
  _tear(ctx, seed) {
    // shift a few horizontal bands sideways, like a bad sync
    const img = ctx.getImageData(0, 0, RW, RH);
    const d = img.data, row = RW * 4;
    for (let b = 0; b < 4; b++) {
      const y0 = Math.floor(hash(seed * 1.3 + b) * RH), hgt = (3 + Math.floor(hash(seed + b * 2.2) * 18)) * SCALE;
      const shift = Math.floor((hash(seed * 2.7 + b) - 0.5) * 40 * SCALE);
      for (let y = y0; y < Math.min(RH, y0 + hgt); y++) {
        const line = d.slice(y * row, (y + 1) * row);
        for (let x = 0; x < RW; x++) {
          const sx = (x - shift + RW) % RW;
          d.set(line.subarray(sx * 4, sx * 4 + 4), y * row + x * 4);
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  _static(ctx, amount) {
    const img = ctx.getImageData(0, 0, RW, RH);
    const d = img.data;
    const a = Math.min(1, amount);
    for (let i = 0; i < d.length; i += 4) {
      const n = Math.random() * 255 * (Math.random() < 0.08 ? 1.2 : 0.75);
      d[i] = d[i] * (1 - a) + n * a; d[i + 1] = d[i + 1] * (1 - a) + n * a; d[i + 2] = d[i + 2] * (1 - a) + n * a;
    }
    ctx.putImageData(img, 0, 0);
  }

  // ---------------------------------------------------------------- 3. camera
  _camera(ctx, calm) {
    const src = ctx.getImageData(0, 0, RW, RH);
    const S = src.data;
    if (!this.out) this.out = ctx.createImageData(RW, RH);
    const O = this.out.data;
    const map = this.maps[this.cam];
    const now = performance.now() / 1000;
    const roll = ((now * 38) % (H + 60) - 30) * SCALE;          // slow rolling bright band
    const jitterRow = calm ? -1 : Math.floor(Math.random() * RH * 3); // occasional torn line
    const tear = !calm && Math.random() < 0.04;
    const tearY = Math.floor(Math.random() * RH), tearH = (2 + Math.floor(Math.random() * 6)) * SCALE, tearS = Math.floor((Math.random() - 0.5) * 14 * SCALE);
    for (let y = 0, i = 0; y < RH; y++) {
      // per-row horizontal wobble (sync drift) and scanlines
      let shift = (Math.sin(y / SCALE * 0.11 + now * 7) * 0.6 * SCALE) | 0;
      if (y >= jitterRow && y < jitterRow + 2 * SCALE) shift += 4 * SCALE;
      if (tear && y >= tearY && y < tearY + tearH) shift += tearS;
      const scan = ((y >> 1) & 1) ? 0.8 : 1; // scanlines 1 layout px apart
      const band = Math.max(0, 1 - Math.abs(y - roll) / (22 * SCALE)) * 0.16;
      for (let x = 0; x < RW; x++, i++) {
        const m = map[Math.min(RW - 1, Math.max(0, x + shift)) + y * RW];
        let r = 0, g = 0, b = 0;
        if (m >= 0) {
          const p = m << 2;
          // luminance; night vision lifts the shadows hard
          const l = (S[p] * 0.36 + S[p + 1] * 0.5 + S[p + 2] * 0.14) / 255;
          let v = Math.pow(l, 0.62) * 1.25 + band;
          v += (Math.random() - 0.5) * 0.16;                  // sensor noise
          v = v * scan * map.vig[i];
          r = v * 150; g = v * 210; b = v * 150;               // green phosphor
        }
        const o = i << 2;
        O[o] = r > 255 ? 255 : r < 0 ? 0 : r;
        O[o + 1] = g > 255 ? 255 : g < 0 ? 0 : g;
        O[o + 2] = b > 255 ? 255 : b < 0 ? 0 : b;
        O[o + 3] = 255;
      }
    }
    // colour fringing glitches at the edges, like a tired analogue line
    if (!calm) {
      for (let k = 0; k < 7; k++) {
        if (Math.random() > 0.55) continue;
        const y = Math.floor(Math.random() * RH), len = (6 + Math.floor(Math.random() * 40)) * SCALE;
        const left = Math.random() < 0.5, col = Math.random() < 0.5 ? [200, 60, 220] : [60, 200, 230];
        for (let x = 0; x < len; x++) {
          const o = (y * RW + (left ? x : RW - 1 - x)) << 2;
          O[o] = (O[o] + col[0]) / 2; O[o + 1] = (O[o + 1] + col[1]) / 2; O[o + 2] = (O[o + 2] + col[2]) / 2;
        }
      }
      // faint bright horizontal streaks across the whole picture
      for (let k = 0; k < 3; k++) {
        if (Math.random() > 0.3) continue;
        const y = Math.floor(Math.random() * RH);
        for (let x = 0; x < RW; x++) { const o = (y * RW + x) << 2; O[o] += 30; O[o + 1] += 40; O[o + 2] += 30; }
      }
    }
    if (this.switchT > 0) {
      for (let i = 0; i < O.length; i += 4) { const n = Math.random() * 200; O[i] = n * 0.8; O[i + 1] = n; O[i + 2] = n * 0.8; }
    }
    ctx.putImageData(this.out, 0, 0);
    this._osd(ctx, now);
  }

  // The camera's on-screen display: label, REC dot, timestamp.
  _osd(ctx, now) {
    const cam = CAMS[this.cam];
    ctx.save();
    ctx.font = '16px VT323, monospace';
    ctx.textBaseline = 'top';
    const txt = (s, x, y, align = 'left') => {
      ctx.textAlign = align;
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillText(s, x + 1, y + 1);
      ctx.fillStyle = '#d6e6c6'; ctx.fillText(s, x, y);
    };
    txt(cam.name, 14, 9);
    if (Math.floor(now * 1.25) % 2 === 0) {
      ctx.fillStyle = '#e02818';
      ctx.beginPath(); ctx.arc(14 + ctx.measureText(cam.name).width + 9, 17, 3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,120,100,0.6)'; ctx.fillRect(14 + ctx.measureText(cam.name).width + 7, 15, 1, 1);
    }
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    txt(`${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`, W - 14, 9, 'right');
    ctx.font = '12px VT323, monospace';
    txt(cam.label, 14, 24);
    ctx.restore();
  }
}

// Precompute, for each output pixel, which source pixel the lens sees:
// crop/zoom around the camera's centre, roll, then barrel (fisheye) bulge.
function buildMap(cam) {
  const map = new Int32Array(RW * RH);
  const vig = new Float32Array(RW * RH);
  const cos = Math.cos(cam.roll), sin = Math.sin(cam.roll);
  const R = Math.hypot(RW / 2, RH / 2);
  for (let y = 0; y < RH; y++) {
    for (let x = 0; x < RW; x++) {
      const nx = (x - RW / 2) / R, ny = (y - RH / 2) / R;
      const r2 = nx * nx + ny * ny;
      const f = 1 - cam.barrel * r2 * 0.9;                     // bulge: edges pull in
      let dx = nx * f * R / cam.zoom, dy = ny * f * R / cam.zoom;
      const rx = dx * cos - dy * sin, ry = dx * sin + dy * cos;
      const sx = Math.round(cam.cx * SCALE + rx), sy = Math.round(cam.cy * SCALE + ry);
      const i = y * RW + x;
      map[i] = sx >= 0 && sx < RW && sy >= 0 && sy < RH ? sy * RW + sx : -1;
      vig[i] = Math.max(0, 1.08 - r2 * 1.15);                  // heavy lens vignette
    }
  }
  map.vig = vig;
  return map;
}

// an offscreen canvas the size of the display
function layer() {
  const c = document.createElement('canvas'); c.width = RW; c.height = RH;
  return { c, ctx: c.getContext('2d') };
}

function makeCurtain() {
  const cols = 61;  // samples of the front across the screen
  // the curtain's delay varies smoothly across the screen (a few slow waves),
  // so it arrives in rounded lobes instead of a straight line
  const p1 = Math.random() * 6, p2 = Math.random() * 6, p3 = Math.random() * 6;
  const delay = new Float32Array(cols), speed = new Float32Array(cols);
  for (let i = 0; i < cols; i++) {
    const u = i * 8;
    const w = Math.sin(u * 0.02 + p1) * 0.55 + Math.sin(u * 0.047 + p2) * 0.3 + Math.sin(u * 0.09 + p3) * 0.15;
    delay[i] = 0.3 + w * 0.2;
    speed[i] = 34 + Math.sin(u * 0.035 + p2) * 6;
  }
  return { cols, delay, speed, accel: 95 };
}

function hash(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
