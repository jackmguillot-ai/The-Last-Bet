// Paints the static parts of the gambling room into offscreen canvases:
//   back layer  — walls, ceiling, floor and fixed props (opaque)
//   table layer — the big table with its felt and static clutter (alpha)
// Colors here are *albedo*: the renderer lights them every frame.
import { W, H, RW, RH, SCALE, VP, WALL, TABLE_E, WINDOW, CLOCK, TV, SHRINE, DOOR, BAR, EXIT_SIGN, NEON } from './layout.js';
import { fbm, vnoise, hash2, clamp, lerp, smoothstep, hexToRgb, seededRandom, rgb, shade } from './noise.js';
import { ridges } from './faces.js';

const HW = (WALL.R - WALL.L) / 2;
const HH_T = VP.y - WALL.T;
const HH_B = WALL.B - VP.y;
const DEPTH = 420;
const WAINSCOT_TOP = 121;

export function makeCanvas(w = RW, h = RH) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
// A full-frame canvas whose context draws in layout units.
export function layoutContext(canvas) {
  const ctx = canvas.getContext('2d');
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  return ctx;
}

const C = (hex) => hexToRgb(hex);
const mixc = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const mul = (a, f) => [a[0] * f, a[1] * f, a[2] * f];

// ---------------------------------------------------------------- materials
const WP_BASE = C('#4a1f1c'), WP_MOTIF = C('#6b3528'), WP_STRIPE = C('#2e1110');
const PLASTER = C('#76685a'), STAIN = C('#4a3622');
function wallpaper(u, v) {
  const TW = 14, TH = 18;
  const col = Math.floor(u / TW);
  const tu = ((u % TW) + TW) % TW;
  const tv = (((v + (col & 1) * (TH / 2)) % TH) + TH) % TH;
  const dx = Math.abs(tu - 7) / 7, dy = Math.abs(tv - 9) / 9;
  const d = dx + dy;
  let m = 0;
  if (Math.abs(d - 0.62) < 0.1) m = 1;
  else if (d < 0.2) m = 1;
  else if (Math.abs(dx - 0.3) < 0.09 && dy < 0.32) m = 0.7;
  else if (dy > 0.85 && dx < 0.15) m = 0.6;
  let c = m ? mixc(WP_BASE, WP_MOTIF, m) : WP_BASE;
  if (tu < 0.9) c = WP_STRIPE;
  // fading / wear
  const n = fbm(u * 0.045, v * 0.05, 3);
  c = mul(c, 0.72 + n * 0.55);
  // water stains streaking downward
  const st = fbm(u * 0.11, v * 0.012, 9);
  if (st > 0.56) c = mixc(c, STAIN, smoothstep(0.56, 0.72, st) * 0.75);
  // tide-mark line at the top of stains
  if (Math.abs(st - 0.57) < 0.008) c = mul(c, 0.6);
  // peeling patches
  const p = fbm(u * 0.06 + 40, v * 0.07, 21);
  if (p > 0.69) {
    const pn = vnoise(u * 0.8, v * 0.8, 5);
    c = mul(PLASTER, 0.7 + pn * 0.35);
    if (p < 0.705) c = mul(C('#140807'), 1);
  } else if (p > 0.665) {
    c = mul(c, 0.55); // curled edge shadow
  }
  // grime near ceiling and above the rail
  if (v < 52) c = mul(c, 0.55 + Math.min(1, Math.max(0, v - WALL.T) / 14) * 0.45);
  if (v > WAINSCOT_TOP - 8) c = mul(c, 1 - (v - (WAINSCOT_TOP - 8)) / 8 * 0.35);
  const sp = hash2(Math.floor(u), Math.floor(v), 77);
  if (sp > 0.985) c = mul(c, 0.5);
  return c;
}

const WOOD = C('#3e2417'), WOOD_L = C('#5a3622'), WOOD_D = C('#1c0f09');
function wainscot(u, v) {
  if (v < WAINSCOT_TOP + 4) {
    // chair rail moulding
    const k = v - WAINSCOT_TOP;
    let c = k < 1 ? WOOD_L : k < 2 ? mul(WOOD, 1.1) : k < 3 ? WOOD : WOOD_D;
    return mul(c, 0.85 + vnoise(u * 0.3, v, 2) * 0.3);
  }
  if (v > WALL.B - 5) {
    const c = v > WALL.B - 2 ? WOOD_D : mul(WOOD, 0.75);
    return mul(c, 0.8 + vnoise(u * 0.4, v, 4) * 0.3);
  }
  const PW = 27;
  const pu = (((u - 4) % PW) + PW) % PW;
  const top = WAINSCOT_TOP + 8, bot = WALL.B - 9;
  const grain = fbm(u * 0.55, v * 0.035, 11, 3);
  const ring = Math.sin(u * 0.9 + grain * 9) * 0.5 + 0.5;
  let c = mixc(WOOD, WOOD_L, ring * 0.35 + grain * 0.3);
  const inPanel = pu > 3 && pu < PW - 3 && v > top && v < bot;
  if (inPanel) {
    if (pu < 5 || v < top + 2) c = mul(c, 1.35);
    else if (pu > PW - 5 || v > bot - 2) c = mul(c, 0.55);
    else c = mul(c, 0.92);
  } else {
    c = mul(c, 0.78);
  }
  const scratch = hash2(Math.floor(u * 2), Math.floor(v / 3), 31);
  if (scratch > 0.992) c = mul(c, 1.5);
  c = mul(c, 0.75 + fbm(u * 0.04, v * 0.08, 6) * 0.45);
  return c;
}

const CEIL = C('#2a1a12');
function ceiling(u, w) {
  const PW = 11;
  const plank = Math.floor(u / PW);
  const pu = ((u % PW) + PW) % PW;
  let c = mul(CEIL, 0.75 + hash2(plank, 3, 8) * 0.5);
  if (pu < 1) c = mul(c, 0.35);
  const g = fbm(u * 0.4, w * 0.02, 13, 3);
  c = mul(c, 0.8 + g * 0.4);
  // cross beams
  const bw = ((w % 70) + 70) % 70;
  if (bw < 10) {
    c = bw < 7 ? mul(C('#3a2416'), 0.8 + g * 0.4) : mul(C('#120a06'), 1);
  }
  // water damage
  const st = fbm(u * 0.03, w * 0.03, 44);
  if (st > 0.62) c = mixc(c, C('#14100a'), 0.6);
  return c;
}

const FLOOR = C('#2e1c12');
function floor(u, w) {
  const PW = 13;
  const plank = Math.floor(u / PW);
  const pu = ((u % PW) + PW) % PW;
  const seg = Math.floor((w + hash2(plank, 1, 3) * 90) / 90);
  let c = mul(FLOOR, 0.7 + hash2(plank, seg, 9) * 0.5);
  if (pu < 1) c = mul(c, 0.3);
  if ((((w + hash2(plank, 1, 3) * 90) % 90) + 90) % 90 < 1.2) c = mul(c, 0.4);
  const g = fbm(u * 0.5, w * 0.03, 17, 3);
  c = mul(c, 0.75 + g * 0.5);
  const dirt = fbm(u * 0.05, w * 0.05, 71);
  if (dirt > 0.6) c = mixc(c, C('#100907'), (dirt - 0.6) * 2);
  // dark stain under the table
  const blood = fbm(u * 0.08 + 9, w * 0.08, 91);
  if (blood > 0.7) c = mixc(c, C('#2c0606'), 0.7);
  return c;
}

// ---------------------------------------------------------------- grime
// Detail finer than a layout unit, evaluated per render pixel on top of the
// materials: grain, black mould blooming from the corners and the ceiling
// line, hairline cracks through the plaster, old blood that ran down the
// wall in a few places and was never washed off.
const MOULD = [24, 28, 16];
const DRIPS = [
  { x: 96, y: 70, n: 5, w: 6, len: 34 },   // beside the shrine
  { x: 214, y: 58, n: 4, w: 5, len: 26 },  // over the window's left curtain
  { x: 330, y: 82, n: 3, w: 4, len: 30 },  // by the bar
];
function grime(c, x, y, X, Y, wall, cornerK) {
  // per-pixel grain: paper fibre, wood, plaster
  c = mul(c, 0.93 + hash2(X, Y, 501) * 0.14);
  // mould: clusters of fuzzy specks where it's damp
  const damp = Math.max(smoothstep(62, 38, y), cornerK, wall ? smoothstep(WAINSCOT_TOP - 14, WAINSCOT_TOP - 2, y) * 0.5 : 0, !wall ? smoothstep(WALL.B - 14, WALL.B, y) * 0.8 : 0);
  if (damp > 0.05) {
    const m = fbm(x * 0.22, y * 0.22, 503, 4) * damp;
    if (m > 0.32) {
      const k = clamp((m - 0.32) * 3.2, 0, 0.85);
      c = mixc(c, MOULD, k * (hash2(X, Y, 505) > 0.35 ? 1 : 0.55));
      if (hash2(X >> 1, Y >> 1, 507) > 0.93) c = mixc(c, [70, 78, 48], k * 0.6); // greenish bloom
    }
  }
  if (wall) {
    // hairline cracks with a lit lower lip
    const cr = ridges(x, y, 0.035, 509, 0.012);
    if (cr) c = mixc(c, [14, 8, 6], cr * 0.8);
    else if (ridges(x, y - 0.5, 0.035, 509, 0.012)) c = mul(c, 1.12);
    // old blood: a smear, and runs dripping from it
    for (const d of DRIPS) {
      const dx = x - d.x;
      if (Math.abs(dx) > d.w + 1 || y < d.y - 4 || y > d.y + d.len) continue;
      const smear = Math.exp(-((dx / d.w) ** 2) - (((y - d.y) / 3) ** 2));
      let run = 0;
      for (let i = 0; i < d.n; i++) {
        const rx = d.x + (i - (d.n - 1) / 2) * (d.w * 1.6 / d.n) + (hash2(i, 3, 511) - 0.5) * 2;
        const L = d.len * (0.35 + hash2(i, 5, 513) * 0.65);
        const t = (y - d.y) / L;
        if (t < 0 || t > 1) continue;
        const wdt = 0.55 * (1 - t * 0.6) + (t > 0.94 ? 0.35 : 0); // a bead at the end
        if (Math.abs(x - rx - Math.sin(y * 0.3 + i) * 0.3) < wdt) run = Math.max(run, 1 - t * 0.35);
      }
      const k = Math.max(smear * 0.8, run * 0.75);
      if (k > 0.02) c = mixc(c, [62, 6, 5], k * (0.8 + fbm(x * 0.5, y * 0.5, 515, 2) * 0.3));
    }
  }
  return c;
}

// ---------------------------------------------------------------- back layer
export function paintBackLayer(fonts) {
  const canvas = makeCanvas();
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(RW, RH);
  const d = img.data;
  for (let Y = 0; Y < RH; Y++) {
    // evaluate in layout units at each render pixel's centre
    const y = (Y + 0.5) / SCALE - 0.5;
    for (let X = 0; X < RW; X++) {
      const x = (X + 0.5) / SCALE - 0.5;
      const dx = x + 0.5 - VP.x, dy = y + 0.5 - VP.y;
      const sx = Math.abs(dx) / HW;
      const sy = dy < 0 ? -dy / HH_T : dy / HH_B;
      const s = Math.max(sx, sy);
      let c;
      if (s <= 1) {
        c = y < WAINSCOT_TOP ? wallpaper(x, y) : wainscot(x, y);
        // corner occlusion on the back wall
        const ex = Math.min(x - WALL.L, WALL.R - x), ey = Math.min(y - WALL.T, WALL.B - y);
        c = mul(c, 0.55 + 0.45 * smoothstep(0, 9, Math.min(ex, ey * 1.4)));
        c = grime(c, x, y, X, Y, y < WAINSCOT_TOP, smoothstep(26, 0, Math.min(ex, ey * 1.2)));
      } else if (sx >= sy) {
        const along = (1 - 1 / s) * DEPTH * (dx < 0 ? 1 : -1);
        const v = VP.y + dy / s;
        c = v < WAINSCOT_TOP ? wallpaper(along + 500, v) : wainscot(along + 500, v);
        // side walls sit a little darker; the corner seam darkest
        c = mul(c, 0.7 * (0.6 + 0.4 * smoothstep(1.0, 1.25, s)));
        c = grime(c, along + 500, v, X, Y, false, smoothstep(1.25, 1.0, s) * 0.8);
      } else if (dy < 0) {
        const u = VP.x + dx / s;
        c = ceiling(u, (1 - 1 / s) * DEPTH);
        c = mul(c, 0.5 + 0.5 * smoothstep(1.0, 1.4, s));
        c = grime(c, u, (1 - 1 / s) * DEPTH, X, Y, false, 0.6);
      } else {
        const u = VP.x + dx / s;
        c = floor(u, (1 - 1 / s) * DEPTH);
        c = mul(c, 0.55 + 0.45 * smoothstep(1.0, 1.3, s));
        c = mul(c, 0.92 + hash2(X, Y, 517) * 0.16);
      }
      const i = (Y * RW + X) * 4;
      d[i] = clamp(c[0], 0, 255); d[i + 1] = clamp(c[1], 0, 255); d[i + 2] = clamp(c[2], 0, 255); d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);

  // Room edges (corner lines)
  ctx.strokeStyle = 'rgba(8,4,3,0.7)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, VP.y - (VP.y - WALL.T) * (VP.x / (VP.x - WALL.L))); ctx.lineTo(WALL.L, WALL.T);
  ctx.lineTo(WALL.R, WALL.T); ctx.lineTo(W, VP.y - (VP.y - WALL.T) * (VP.x / (VP.x - WALL.L)));
  ctx.moveTo(WALL.L + 0.5, WALL.T); ctx.lineTo(WALL.L + 0.5, WALL.B);
  ctx.moveTo(WALL.R - 0.5, WALL.T); ctx.lineTo(WALL.R - 0.5, WALL.B);
  ctx.stroke();

  const rnd = seededRandom(1337);
  paintPipes(ctx);
  paintLeftWallFrame(ctx);
  paintClock(ctx);
  paintTV(ctx, rnd);
  paintShrine(ctx);
  paintDoor(ctx, rnd);
  paintCurtain(ctx, 176, 42, 24, 126, 1);
  paintCurtain(ctx, 280, 42, 10, 126, -1);
  paintWindow(ctx);
  paintBar(ctx, rnd);
  paintNeonHousing(ctx, fonts);
  paintSkull(ctx);
  paintNotices(ctx, rnd);
  paintFloorClutter(ctx);
  // cobwebs strung across the corners, sagging, a few threads broken
  paintCobweb(ctx, WALL.L + 0.5, WALL.T + 0.5, 1, 1, 16, 11);
  paintCobweb(ctx, WALL.R - 0.5, WALL.T + 0.5, -1, 1, 13, 23);
  paintCobweb(ctx, 0, 0, 1, 1, 30, 31);
  paintCobweb(ctx, W, 0, -1, 1, 24, 37);
  paintCobweb(ctx, DOOR.x - 4, DOOR.y - 4, 1, 1, 7, 41);
  return canvas;
}

function paintCobweb(ctx, x, y, dx, dy, size, seed) {
  const rnd = seededRandom(seed);
  const spokes = 6 + Math.floor(rnd() * 3);
  const ends = [];
  for (let i = 0; i < spokes; i++) {
    const a = (i / (spokes - 1)) * (Math.PI / 2) * (0.92 + rnd() * 0.08);
    const r = size * (0.7 + rnd() * 0.45);
    ends.push({ ux: Math.cos(a) * dx, uy: Math.sin(a) * dy, r });
  }
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(196,186,166,0.32)'; ctx.lineWidth = 0.35;
  ctx.beginPath();
  for (const e of ends) { ctx.moveTo(x, y); ctx.lineTo(x + e.ux * e.r, y + e.uy * e.r); }
  ctx.stroke();
  // the spiral: sagging threads between neighbouring spokes
  ctx.strokeStyle = 'rgba(196,186,166,0.22)'; ctx.lineWidth = 0.3;
  for (let ring = 0.18; ring < 1; ring += 0.11 + rnd() * 0.05) {
    ctx.beginPath();
    for (let i = 0; i < ends.length - 1; i++) {
      if (rnd() < 0.12) continue; // broken
      const a = ends[i], b = ends[i + 1];
      const ra = Math.min(a.r, size) * ring, rb = Math.min(b.r, size) * ring;
      const ax = x + a.ux * ra, ay = y + a.uy * ra, bx = x + b.ux * rb, by = y + b.uy * rb;
      ctx.moveTo(ax, ay);
      ctx.quadraticCurveTo((ax + bx) / 2 - (dx * 0.4), (ay + by) / 2 + 0.6 + ring * 0.8, bx, by);
    }
    ctx.stroke();
  }
  // dust caught in it, and a dead fly
  ctx.fillStyle = 'rgba(150,140,120,0.35)';
  for (let i = 0; i < 6; i++) { const e = ends[Math.floor(rnd() * ends.length)], r = e.r * rnd(); ctx.fillRect(x + e.ux * r, y + e.uy * r, 0.5, 0.5); }
  ctx.fillStyle = '#0c0806';
  const e = ends[2]; ctx.beginPath(); ctx.ellipse(x + e.ux * e.r * 0.55, y + e.uy * e.r * 0.55, 0.7, 0.45, 0.6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------- props
function rect(ctx, x, y, w, h, fill) { ctx.fillStyle = fill; ctx.fillRect(x, y, w, h); }
function grad(ctx, x0, y0, x1, y1, stops) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  stops.forEach(([o, c]) => g.addColorStop(o, c));
  return g;
}

function paintPipes(ctx) {
  // horizontal pipe along top of back wall
  rect(ctx, WALL.L, WALL.T + 1, WALL.R - WALL.L, 3, grad(ctx, 0, WALL.T + 1, 0, WALL.T + 4, [[0, '#6a5a4c'], [0.5, '#3c3027'], [1, '#14100c']]));
  for (let x = WALL.L + 30; x < WALL.R; x += 64) {
    rect(ctx, x, WALL.T, 3, 5, '#2a211b');
    rect(ctx, x, WALL.T + 1, 1, 3, '#7a6a5a');
  }
  // rust drips
  ctx.fillStyle = 'rgba(70,30,14,0.55)';
  for (const x of [88, 151, 263, 330, 401]) ctx.fillRect(x, WALL.T + 4, 1, 4 + (x % 7));
  // vertical pipe in right corner
  rect(ctx, WALL.R - 7, WALL.T + 3, 3, WALL.B - WALL.T - 3, grad(ctx, WALL.R - 7, 0, WALL.R - 4, 0, [[0, '#4a3c31'], [0.4, '#6f5d4c'], [1, '#17110d']]));
  for (let y = WALL.T + 20; y < WALL.B; y += 34) rect(ctx, WALL.R - 8, y, 5, 2, '#2a211b');
}

function paintLeftWallFrame(ctx) {
  // crooked painting on the left side wall, in perspective
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(6, 58); ctx.lineTo(28, 66); ctx.lineTo(28, 104); ctx.lineTo(6, 112); ctx.closePath();
  ctx.fillStyle = '#3a2614'; ctx.fill();
  ctx.beginPath();
  ctx.moveTo(9, 63); ctx.lineTo(25, 69); ctx.lineTo(25, 101); ctx.lineTo(9, 107); ctx.closePath();
  const g = ctx.createLinearGradient(9, 63, 25, 107);
  g.addColorStop(0, '#3b2e26'); g.addColorStop(0.5, '#2a1d18'); g.addColorStop(1, '#120c0a');
  ctx.fillStyle = g; ctx.fill();
  // faint portrait silhouette inside
  ctx.fillStyle = '#4a3a30';
  ctx.beginPath(); ctx.ellipse(17, 80, 3.5, 4.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(11, 100); ctx.quadraticCurveTo(17, 86, 23, 98); ctx.lineTo(23, 102); ctx.lineTo(11, 104); ctx.fill();
  ctx.fillStyle = '#000'; ctx.fillRect(15, 79, 1, 1); ctx.fillRect(18, 79, 1, 1);
  ctx.strokeStyle = '#6b4a28'; ctx.lineWidth = 0.6;
  ctx.beginPath(); ctx.moveTo(6, 58); ctx.lineTo(28, 66); ctx.stroke();
  ctx.restore();
}

function paintClock(ctx) {
  const { x, y, r } = CLOCK;
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath(); ctx.arc(x + 2, y + 3, r + 2, 0, Math.PI * 2); ctx.fill();
  // pendulum case below
  rect(ctx, x - 9, y + r - 2, 18, 26, '#2c1a0f');
  rect(ctx, x - 7, y + r + 1, 14, 20, '#120a07');
  rect(ctx, x - 9, y + r + 22, 18, 2, '#4a2e1a');
  // outer wooden bezel
  ctx.fillStyle = grad(ctx, x - r, y - r, x + r, y + r, [[0, '#6a4426'], [0.5, '#3d2414'], [1, '#1c0f08']]);
  ctx.beginPath(); ctx.arc(x, y, r + 2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#8a6a3a';
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  // aged face
  const fg = ctx.createRadialGradient(x - 4, y - 5, 2, x, y, r);
  fg.addColorStop(0, '#d8c7a4'); fg.addColorStop(0.7, '#b39e7a'); fg.addColorStop(1, '#6e5b42');
  ctx.fillStyle = fg;
  ctx.beginPath(); ctx.arc(x, y, r - 1.5, 0, Math.PI * 2); ctx.fill();
  // stains on the face
  ctx.fillStyle = 'rgba(90,60,30,0.35)';
  ctx.beginPath(); ctx.ellipse(x + 6, y + 7, 6, 4, 0.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(60,20,10,0.3)';
  ctx.beginPath(); ctx.ellipse(x - 7, y - 3, 3, 5, 0.2, 0, Math.PI * 2); ctx.fill();
  // numerals as ticks (roman-ish strokes)
  ctx.fillStyle = '#1a1210';
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const big = i % 5 === 0;
    const r0 = r - (big ? 6 : 3.2), r1 = r - 2;
    const c = Math.cos(a), s = Math.sin(a);
    if (big) {
      ctx.save();
      ctx.translate(x + c * (r0 + r1) / 2, y + s * (r0 + r1) / 2);
      ctx.rotate(a + Math.PI / 2);
      const strokes = i === 0 ? 3 : 1 + ((i / 5) % 3);
      for (let k = 0; k < strokes; k++) ctx.fillRect(-strokes / 2 + k * 1.1, -1.5, 0.75, 3);
      ctx.restore();
    } else {
      ctx.fillRect(x + c * r1 - 0.3, y + s * r1 - 0.3, 0.6, 0.6);
    }
  }
  // glass glare
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.beginPath(); ctx.ellipse(x - 5, y - 7, 7, 3, -0.6, 0, Math.PI * 2); ctx.fill();
  // crack across the glass
  ctx.strokeStyle = 'rgba(30,20,15,0.55)'; ctx.lineWidth = 0.5;
  ctx.beginPath(); ctx.moveTo(x - r + 3, y + 4); ctx.lineTo(x - 4, y + 1); ctx.lineTo(x + 2, y + 6); ctx.lineTo(x + r - 4, y + 9); ctx.stroke();
}

function paintTV(ctx, rnd) {
  const { x, y, w, h } = TV;
  // cabinet
  rect(ctx, x - 4, y + h + 2, w + 10, WALL.B - (y + h + 2), grad(ctx, x, 0, x + w, 0, [[0, '#2f1d12'], [1, '#1a0f09']]));
  rect(ctx, x - 5, y + h + 1, w + 12, 3, '#4a2e1a');
  for (let i = 0; i < 2; i++) {
    rect(ctx, x - 1, y + h + 8 + i * 13, w + 4, 10, '#26170e');
    rect(ctx, x + w / 2 - 2, y + h + 12 + i * 13, 5, 1, '#8a6a3a');
  }
  // CRT body
  ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(x + 2, y + 2, w + 2, h + 2);
  rect(ctx, x - 2, y - 2, w + 4, h + 4, grad(ctx, x, y, x, y + h, [[0, '#4a4440'], [1, '#1e1b19']]));
  rect(ctx, x, y, w, h, '#0c0e10');
  rect(ctx, x + w - 1, y + 4, 2, 2, '#6a2a1a');
  // antenna
  ctx.strokeStyle = '#5a5552'; ctx.lineWidth = 0.7;
  ctx.beginPath(); ctx.moveTo(x + w / 2, y - 2); ctx.lineTo(x + w / 2 - 9, y - 16); ctx.moveTo(x + w / 2, y - 2); ctx.lineTo(x + w / 2 + 11, y - 13); ctx.stroke();
  // bottle + glass on the cabinet
  rect(ctx, x + w + 1, y + h - 8, 3, 10, '#1d2a18');
  rect(ctx, x + w + 2, y + h - 11, 1, 3, '#1d2a18');
}

function paintShrine(ctx) {
  const { x, y } = SHRINE;
  // small wall shelf
  rect(ctx, x - 13, y + 3, 26, 3, '#4a2c18');
  rect(ctx, x - 13, y + 6, 26, 1, '#160c07');
  ctx.fillStyle = '#2a170c'; ctx.fillRect(x - 10, y + 7, 2, 4); ctx.fillRect(x + 8, y + 7, 2, 4);
  // statue: robed figure, hands together, head bowed
  ctx.fillStyle = grad(ctx, x - 4, y - 24, x + 4, y + 3, [[0, '#8a7c6a'], [1, '#3a3229']]);
  ctx.beginPath();
  ctx.moveTo(x - 5, y + 3); ctx.lineTo(x - 3.5, y - 12); ctx.quadraticCurveTo(x, y - 17, x + 3.5, y - 12); ctx.lineTo(x + 5, y + 3); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.ellipse(x, y - 17.5, 2.4, 2.9, 0.15, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#5a4f42'; ctx.beginPath(); ctx.moveTo(x - 3, y - 19); ctx.quadraticCurveTo(x, y - 23, x + 3, y - 19); ctx.lineTo(x + 3.6, y - 13); ctx.lineTo(x - 3.6, y - 13); ctx.fill();
  ctx.fillStyle = '#b8a890'; ctx.fillRect(x - 0.8, y - 10, 1.6, 3);
  ctx.fillStyle = 'rgba(120,10,10,0.8)'; ctx.fillRect(x - 1.5, y - 16.5, 0.7, 2.5); ctx.fillRect(x + 1, y - 16.5, 0.7, 2); // tears
  // candles (flames are emissive)
  const candles = [[-9, 9], [-6, 6], [7, 11], [10, 5]];
  for (const [cx, hgt] of candles) {
    rect(ctx, x + cx - 1, y + 3 - hgt, 2, hgt, grad(ctx, x + cx - 1, 0, x + cx + 1, 0, [[0, '#e6d8b8'], [1, '#9a8a6a']]));
    ctx.fillStyle = '#efe4c8'; ctx.fillRect(x + cx - 1.5, y + 3 - hgt + 2, 0.6, 3);
  }
  // wax pool
  ctx.fillStyle = '#cfc2a2'; ctx.fillRect(x - 12, y + 2, 5, 1); ctx.fillRect(x + 6, y + 2, 6, 1);
  // tiny photo frame
  rect(ctx, x + 1.5, y - 4, 4, 6, '#5a3a1a'); rect(ctx, x + 2.2, y - 3.2, 2.6, 4.4, '#7a7064');
}

function paintDoor(ctx, rnd) {
  const { x, y, w, h } = DOOR;
  // frame
  rect(ctx, x - 4, y - 4, w + 8, h + 4, grad(ctx, x - 4, 0, x + w + 4, 0, [[0, '#2a1a10'], [0.5, '#3a2516'], [1, '#170d07']]));
  // steel door
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, '#5a5048'); g.addColorStop(0.5, '#3f3832'); g.addColorStop(1, '#25201c');
  rect(ctx, x, y, w, h, g);
  // rust & grime
  for (let i = 0; i < 900; i++) {
    const px = x + rnd() * w, py = y + rnd() * h;
    const k = fbm(px * 0.12, py * 0.08, 55);
    if (k > 0.48) {
      ctx.fillStyle = k > 0.6 ? `rgba(${100 + rnd() * 30 | 0},${36 + rnd() * 20 | 0},14,0.5)` : 'rgba(30,22,18,0.45)';
      ctx.beginPath(); ctx.ellipse(px, py, 0.25 + rnd() * 0.8, 0.25 + rnd() * 1.2, rnd() * 3, 0, Math.PI * 2); ctx.fill();
    }
  }
  // a bloody handprint dragged down the door, fingers spread
  ctx.save();
  ctx.translate(x + 32, y + 52); ctx.rotate(0.12);
  ctx.fillStyle = 'rgba(78,8,6,0.75)';
  ctx.beginPath(); ctx.ellipse(0, 0, 3, 3.6, 0, 0, Math.PI * 2); ctx.fill();
  for (const [fx, fy, l, a] of [[-2.6, -2.5, 4, -0.5], [-1, -3.4, 5, -0.15], [0.8, -3.4, 5.4, 0.08], [2.4, -2.8, 4.4, 0.35], [3.2, 0.5, 3.2, 1.1]]) {
    ctx.save(); ctx.translate(fx, fy); ctx.rotate(a);
    ctx.beginPath(); ctx.ellipse(0, -l / 2, 0.75, l / 2, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  // dragged: streaks below
  ctx.fillStyle = 'rgba(70,8,6,0.5)';
  for (let i = -2; i <= 2; i++) ctx.fillRect(i * 1.1 - 0.3, 2, 0.6, 9 + Math.abs(i) * -1.2 + (i === 0 ? 3 : 0));
  ctx.restore();
  // rust streaks from hinges
  ctx.fillStyle = 'rgba(100,40,15,0.45)';
  ctx.fillRect(x + 1, y + 10, 1, 18); ctx.fillRect(x + 1, y + 60, 1, 14);
  // panels / rivets
  ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 1;
  ctx.strokeRect(x + 4.5, y + 30.5, w - 9, h - 36);
  ctx.fillStyle = '#7a6e62';
  for (let i = 0; i < 6; i++) { ctx.fillRect(x + 2, y + 6 + i * 14, 1, 1); ctx.fillRect(x + w - 3, y + 6 + i * 14, 1, 1); }
  // barred viewing slot
  rect(ctx, x + 13, y + 8, 18, 14, '#0a0807');
  rect(ctx, x + 12, y + 7, 20, 1, '#6a5e52'); rect(ctx, x + 12, y + 22, 20, 1, '#1a1512');
  ctx.fillStyle = '#4a423a';
  for (let i = 0; i < 4; i++) ctx.fillRect(x + 15 + i * 4, y + 8, 1, 14);
  // handle
  rect(ctx, x + w - 9, y + 46, 3, 10, '#8a7a66'); rect(ctx, x + w - 9, y + 46, 1, 10, '#b8a890');
  // chains crossing the door
  ctx.lineWidth = 1.2;
  // chains: oval links, alternately face-on and edge-on, sagging between
  // their anchors, rust bleeding from each one
  const chain = (x0, y0, x1, y1) => {
    const n = Math.hypot(x1 - x0, y1 - y0) / 1.9;
    const ang = Math.atan2(y1 - y0, x1 - x0);
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const sag = Math.sin(t * Math.PI) * 4;
      const px = lerp(x0, x1, t), py = lerp(y0, y1, t) + sag;
      const a = ang + Math.cos(t * Math.PI) * 0.35 * Math.sign(y1 - y0 || 1);
      ctx.save(); ctx.translate(px, py); ctx.rotate(a);
      if (i % 2) { // face-on: an open ring
        ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 0.7;
        ctx.beginPath(); ctx.ellipse(0.25, 0.35, 1.25, 0.75, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = '#7e746a'; ctx.lineWidth = 0.55;
        ctx.beginPath(); ctx.ellipse(0, 0, 1.25, 0.75, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#b8ac98'; ctx.fillRect(-0.6, -0.8, 0.8, 0.3);
      } else { // edge-on: a bar
        ctx.fillStyle = '#2e2924'; ctx.fillRect(-1.2, -0.35, 2.4, 0.7);
        ctx.fillStyle = '#6a6056'; ctx.fillRect(-1.1, -0.35, 2.2, 0.25);
      }
      ctx.restore();
    }
  };
  chain(x - 3, y + 26, x + w + 3, y + 54);
  chain(x + w + 3, y + 26, x - 3, y + 54);
  chain(x - 3, y + 42, x + w + 3, y + 42);
  // padlock
  ctx.strokeStyle = '#8a8070'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.arc(x + w / 2, y + 42, 3, Math.PI, 0); ctx.stroke();
  rect(ctx, x + w / 2 - 4.5, y + 42, 9, 8, grad(ctx, 0, y + 42, 0, y + 50, [[0, '#b0a07a'], [1, '#5a4a2a']]));
  rect(ctx, x + w / 2 - 0.5, y + 44.5, 1, 3, '#140e08');
  // exit sign housing (letters are emissive)
  const ex = EXIT_SIGN.x - 13, ey = EXIT_SIGN.y - 6;
  rect(ctx, ex, ey, 26, 11, '#1a0c0a');
  rect(ctx, ex + 1, ey + 1, 24, 9, '#2a0a08');
  rect(ctx, EXIT_SIGN.x - 1, ey - 6, 1, 6, '#2a2420');
  // floor mat / shadow under door
  rect(ctx, x - 2, y + h - 1, w + 4, 2, '#0a0605');
}

function paintCurtain(ctx, x, y, w, h, dir) {
  // heavy velvet curtain with vertical folds
  for (let i = 0; i < w; i++) {
    const t = i / w;
    const fold = Math.sin(i * 0.9 + (dir > 0 ? 0 : 1.7)) * 0.5 + 0.5;
    const edge = dir > 0 ? 1 - smoothstep(0.7, 1, t) * 0.5 : 1 - smoothstep(0.7, 1, 1 - t) * 0.5;
    const base = [96, 14, 18];
    const f = (0.38 + fold * 0.7) * edge;
    for (let yy = 0; yy < h; yy++) {
      const n = vnoise(i * 0.5, yy * 0.08, 61) * 0.25 + 0.85;
      const bottomDark = yy > h - 18 ? 1 - (yy - (h - 18)) / 30 : 1;
      const topDark = yy < 6 ? 0.6 + yy / 15 : 1;
      ctx.fillStyle = rgb(base[0] * f * n * bottomDark * topDark, base[1] * f * n * bottomDark, base[2] * f * n * bottomDark);
      ctx.fillRect(x + i, y + yy, 1, 1);
    }
  }
  // tie-back cord
  ctx.fillStyle = '#9a7a2a';
  const ty = y + h * 0.55;
  ctx.fillRect(dir > 0 ? x + w - 9 : x, ty, 9, 2);
  ctx.fillRect(dir > 0 ? x + w - 4 : x + 3, ty + 2, 1, 6);
  // rod
  rect(ctx, x - 2, y - 1, w + 4, 2, '#6a5226');
}

function paintWindow(ctx) {
  const { x, y, w, h } = WINDOW;
  // recess and frame
  rect(ctx, x - 4, y - 3, w + 8, h + 7, '#1f130c');
  rect(ctx, x - 3, y - 2, w + 6, h + 4, grad(ctx, 0, y, 0, y + h, [[0, '#3a2516'], [1, '#2a1a10']]));
  rect(ctx, x, y, w, h, '#070a10');
  // muntin cross
  rect(ctx, x + w / 2 - 1, y, 2, h, '#2a1a10');
  rect(ctx, x, y + h / 2 - 1, w, 2, '#2a1a10');
  // sill + water stain beneath
  rect(ctx, x - 5, y + h + 3, w + 10, 3, '#4a2e1a');
  rect(ctx, x - 5, y + h + 6, w + 10, 1, '#120a06');
  ctx.fillStyle = 'rgba(20,16,10,0.45)';
  for (let i = 0; i < 9; i++) {
    const sx = x + 4 + i * 7.5 + (i % 3);
    ctx.fillRect(sx, y + h + 7, 1.5, 6 + ((i * 7) % 11));
  }
}

// One bottle: rounded shoulders, a neck, a glass body with the liquid
// line, a stained label, a cork or a foil, and the lamp's sheen down one side.
function bottle(ctx, bx, sy, bw, bh, col, rnd) {
  const nw = Math.max(1, bw * 0.38), cx = bx + bw / 2;
  const shoulder = sy - bh + Math.min(3, bh * 0.28);
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(bx, sy); ctx.lineTo(bx, shoulder);
  ctx.quadraticCurveTo(bx, sy - bh, cx - nw / 2, sy - bh - 0.4);
  ctx.lineTo(cx - nw / 2, sy - bh - 3); ctx.lineTo(cx + nw / 2, sy - bh - 3);
  ctx.lineTo(cx + nw / 2, sy - bh - 0.4);
  ctx.quadraticCurveTo(bx + bw, sy - bh, bx + bw, shoulder);
  ctx.lineTo(bx + bw, sy); ctx.closePath(); ctx.fill();
  // liquid line: emptier above it
  const level = sy - bh * (0.15 + rnd() * 0.7);
  ctx.save(); ctx.clip();
  ctx.fillStyle = 'rgba(0,0,0,0.38)'; ctx.fillRect(bx, sy - bh - 3, bw, level - (sy - bh - 3));
  ctx.fillStyle = 'rgba(255,220,180,0.18)'; ctx.fillRect(bx, level, bw, 0.3);
  ctx.restore();
  // cork / foil
  ctx.fillStyle = rnd() < 0.5 ? '#8a6a44' : '#6a1414'; ctx.fillRect(cx - nw / 2, sy - bh - 3.6, nw, 0.9);
  // label: torn, stained, a line of print
  if (rnd() < 0.75) {
    const ly = sy - bh * 0.55, lh = Math.min(3.2, bh * 0.32);
    ctx.fillStyle = rnd() < 0.5 ? '#bfae8a' : '#8a7a5a'; ctx.fillRect(bx + 0.2, ly, bw - 0.4, lh);
    ctx.fillStyle = 'rgba(40,20,10,0.6)'; ctx.fillRect(bx + 0.6, ly + lh * 0.4, bw - 1.2, 0.35);
    ctx.fillStyle = 'rgba(80,40,10,0.35)'; ctx.fillRect(bx + bw * rnd() * 0.5, ly + lh * 0.6, bw * 0.4, lh * 0.4);
  }
  // sheen and edge
  ctx.fillStyle = 'rgba(255,230,200,0.38)'; ctx.fillRect(bx + 0.4, shoulder + 0.3, 0.4, sy - shoulder - 1);
  ctx.fillStyle = 'rgba(255,230,200,0.25)'; ctx.fillRect(cx - nw / 2 + 0.1, sy - bh - 2.8, 0.3, 2.2);
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(bx + bw - 0.5, shoulder, 0.5, sy - shoulder);
}

function paintBar(ctx, rnd) {
  const { x, w, counterY } = BAR;
  const top = BAR.y;
  // mirror back panel: tarnished black, silvering eaten away in blooms,
  // and smashed where something (someone) was thrown into it
  rect(ctx, x, top - 2, w, counterY - top + 2, grad(ctx, 0, top, 0, counterY, [[0, '#0c0909'], [1, '#160f0d']]));
  ctx.fillStyle = 'rgba(160,140,130,0.035)';
  for (let i = 0; i < 6; i++) ctx.fillRect(x + 10 + i * 24, top, 8, counterY - top);
  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = `rgba(${40 + rnd() * 30},${30 + rnd() * 20},20,${0.25 + rnd() * 0.25})`;
    ctx.beginPath(); ctx.ellipse(x + rnd() * w, top + rnd() * (counterY - top), 2 + rnd() * 6, 1 + rnd() * 3, 0, 0, Math.PI * 2); ctx.fill();
  }
  {
    const ix = x + 104, iy = top + 20;
    ctx.save(); ctx.lineCap = 'round';
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * Math.PI * 2 + rnd() * 0.4, len = 8 + rnd() * 16;
      ctx.strokeStyle = `rgba(200,190,180,${0.32 + rnd() * 0.2})`; ctx.lineWidth = 0.35;
      ctx.beginPath(); ctx.moveTo(ix, iy);
      let px = ix, py = iy;
      for (let k = 1; k <= 3; k++) { px = ix + Math.cos(a + (rnd() - 0.5) * 0.3) * len * k / 3; py = iy + Math.sin(a + (rnd() - 0.5) * 0.3) * len * k / 3 * 0.8; ctx.lineTo(px, py); }
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(190,180,170,0.14)';
    for (const r of [3, 6.5]) { ctx.beginPath(); ctx.ellipse(ix, iy, r, r * 0.8, 0, 0, Math.PI * 2); ctx.stroke(); }
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.beginPath(); ctx.ellipse(ix, iy, 2, 1.6, 0, 0, Math.PI * 2); ctx.fill();
    // a smear of old blood down from the impact
    ctx.fillStyle = 'rgba(60,8,6,0.55)';
    ctx.beginPath(); ctx.moveTo(ix - 1.5, iy); ctx.lineTo(ix + 1.5, iy); ctx.lineTo(ix + 0.6, iy + 9); ctx.lineTo(ix - 0.4, iy + 12); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  // shelves
  const shelfY = [top + 13, top + 28];
  for (const sy of shelfY) {
    // warped planks, sagging between the brackets, a dust line on top
    for (let px = x - 2; px < x + w + 2; px += 1) {
      const sag = Math.sin(((px - x) / w) * Math.PI * 2) ** 2 * 0.9;
      rect(ctx, px, sy + sag, 1, 2, px % 7 < 1 ? '#2a1a0e' : '#3a2414');
      rect(ctx, px, sy + 2 + sag, 1, 1.2, '#070403');
      rect(ctx, px, sy - 0.3 + sag, 1, 0.4, 'rgba(120,110,96,0.35)');
    }
    for (const bx of [x + 4, x + w / 2, x + w - 6]) rect(ctx, bx, sy + 2, 1.5, 3, '#1a100a');
  }
  // bottles
  const bottleCols = ['#2b3a1f', '#4a2a10', '#5a1a14', '#2a2a30', '#6a5020', '#1d2a28', '#3d1010', '#5c4632', '#22301e'];
  for (const [si, sy] of shelfY.entries()) {
    let bx = x + 2;
    while (bx < x + w - 4) {
      const bw = 3 + Math.floor(rnd() * 2);
      const bh = 7 + Math.floor(rnd() * 5);
      if (rnd() < 0.12) { bx += bw + 2; continue; }
      const col = bottleCols[Math.floor(rnd() * bottleCols.length)];
      bottle(ctx, bx, sy, bw, bh, col, rnd);
      if (rnd() < 0.18) {
        // broken off: a jagged mouth, the top half gone
        const cut = sy - bh * (0.35 + rnd() * 0.25);
        ctx.fillStyle = '#0c0909';
        ctx.beginPath(); ctx.moveTo(bx - 0.5, sy - bh - 4);
        for (let k = 0; k <= 4; k++) ctx.lineTo(bx + (bw * k) / 4, cut + (k % 2 ? 1.4 : -0.4));
        ctx.lineTo(bx + bw + 0.5, sy - bh - 4); ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(220,220,200,0.35)'; ctx.fillRect(bx, cut - 0.2, 0.4, 1.2);
      }
      bx += bw + 1 + Math.floor(rnd() * 2);
    }
  }
  // a specimen jar on the top shelf: cloudy liquid, something pale floating
  {
    const jx = x + 70, jy = shelfY[0];
    ctx.fillStyle = 'rgba(120,130,90,0.55)'; ctx.fillRect(jx, jy - 9, 7, 9);
    ctx.fillStyle = 'rgba(200,190,160,0.75)'; ctx.beginPath(); ctx.ellipse(jx + 3.5, jy - 4.5, 1.8, 1.6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1a2a1a'; ctx.beginPath(); ctx.arc(jx + 4, jy - 4.3, 0.7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(160,30,24,0.6)'; ctx.fillRect(jx + 1.5, jy - 3, 1.2, 0.3); ctx.fillRect(jx + 4.6, jy - 5.6, 1.4, 0.3);
    ctx.fillStyle = '#3a3a34'; ctx.fillRect(jx - 0.5, jy - 10.2, 8, 1.4);
    ctx.fillStyle = 'rgba(255,255,230,0.25)'; ctx.fillRect(jx + 0.5, jy - 8.5, 0.5, 7.5);
  }
  // cobwebs strung between the bottles and in the shelf corners
  paintCobweb(ctx, x + 1, top + 0.5, 1, 1, 11, 71);
  paintCobweb(ctx, x + w - 1, top + 0.5, -1, 1, 13, 72);
  paintCobweb(ctx, x + w - 1, shelfY[0] + 3, -1, 1, 8, 73);
  paintCobweb(ctx, x + 1, shelfY[1] + 3, 1, 1, 7, 74);
  // counter
  rect(ctx, x - 6, counterY, w + 12, 4, grad(ctx, 0, counterY, 0, counterY + 4, [[0, '#4a2e1a'], [0.4, '#2e1a0e'], [1, '#120a05']]));
  rect(ctx, x - 6, counterY + 4, w + 12, WALL.B - counterY - 4, grad(ctx, 0, counterY + 4, 0, WALL.B, [[0, '#24150c'], [1, '#100905']]));
  // counter front panels
  for (let px = x; px < x + w; px += 22) {
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 1;
    ctx.strokeRect(px + 2.5, counterY + 8.5, 17, WALL.B - counterY - 14);
    ctx.fillStyle = 'rgba(255,200,150,0.08)'; ctx.fillRect(px + 3, counterY + 9, 16, 1);
  }
  // brass foot rail
  rect(ctx, x - 6, WALL.B - 6, w + 12, 1.5, '#a07a32');
  // glasses and a register on the counter
  ctx.fillStyle = 'rgba(200,190,170,0.5)';
  for (const gx of [x + 12, x + 20, x + 66]) { ctx.fillRect(gx, counterY - 4, 3, 4); }
  ctx.fillStyle = 'rgba(140,70,20,0.8)'; ctx.fillRect(x + 20, counterY - 2, 3, 2);
  rect(ctx, x + w - 22, counterY - 9, 14, 9, '#4a3a26');
  rect(ctx, x + w - 21, counterY - 12, 10, 3, '#2a2016');
  rect(ctx, x + w - 20, counterY - 7, 9, 2, '#8a7a50');
  // gouges in the counter top, a dried bloody handprint dragged over the edge
  ctx.strokeStyle = 'rgba(10,5,3,0.7)'; ctx.lineWidth = 0.4;
  for (let i = 0; i < 5; i++) { const gx = x + 30 + i * 21 + rnd() * 6; ctx.beginPath(); ctx.moveTo(gx, counterY + 0.8); ctx.lineTo(gx + 4 + rnd() * 5, counterY + 1.6 + rnd()); ctx.stroke(); }
  {
    const hx = x + 84, hy = counterY + 1;
    ctx.fillStyle = 'rgba(58,6,6,0.75)';
    ctx.beginPath(); ctx.ellipse(hx, hy + 1.2, 2.6, 1.6, 0, 0, Math.PI * 2); ctx.fill();
    for (let f = 0; f < 4; f++) ctx.fillRect(hx - 2.4 + f * 1.4, hy - 1.4, 0.8, 2);
    for (let f = 0; f < 4; f++) { ctx.fillRect(hx - 2 + f * 1.3, hy + 2, 0.7, 4 + f * 2.2); }
  }
  // bar stools
  for (const sx of [x + 18, x + 58, x + 98, x + 134]) {
    ctx.fillStyle = '#140b07';
    ctx.fillRect(sx - 1, counterY + 14, 1.5, WALL.B - counterY - 13);
    ctx.fillRect(sx + 5, counterY + 14, 1.5, WALL.B - counterY - 13);
    ctx.fillRect(sx - 1, counterY + 24, 8, 1);
    ctx.fillStyle = grad(ctx, 0, counterY + 10, 0, counterY + 15, [[0, '#6a1a14'], [1, '#2a0806']]);
    ctx.beginPath(); ctx.ellipse(sx + 3, counterY + 12, 6, 2.5, 0, 0, Math.PI * 2); ctx.fill();
    // split seats spilling yellow stuffing
    if (sx % 3 !== 1) { ctx.fillStyle = 'rgba(150,120,60,0.8)'; ctx.fillRect(sx + 1 + (sx % 4), counterY + 11, 2.5, 0.9); ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(sx + 1 + (sx % 4), counterY + 11.9, 2.5, 0.3); }
  }
  // the whole bar sinks into the dark: heavier at the far end and floor
  const dk = ctx.createLinearGradient(x, 0, x + w, 0);
  dk.addColorStop(0, 'rgba(0,0,0,0.25)'); dk.addColorStop(0.5, 'rgba(0,0,0,0.38)'); dk.addColorStop(1, 'rgba(0,0,0,0.62)');
  ctx.fillStyle = dk; ctx.fillRect(x - 6, top - 4, w + 12, WALL.B - top + 4);
  const fl = ctx.createLinearGradient(0, counterY, 0, WALL.B);
  fl.addColorStop(0, 'rgba(0,0,0,0)'); fl.addColorStop(1, 'rgba(0,0,0,0.45)');
  ctx.fillStyle = fl; ctx.fillRect(x - 6, counterY, w + 12, WALL.B - counterY);
}

function paintNeonHousing(ctx, fonts) {
  // dark glass tubes visible when the sign flickers off + mounting rails
  ctx.save();
  ctx.fillStyle = '#1a1414';
  ctx.fillRect(NEON.x - 62, NEON.y - 22, 1, 44);
  ctx.fillRect(NEON.x + 62, NEON.y - 22, 1, 44);
  ctx.fillStyle = '#2a2220';
  ctx.fillRect(NEON.x - 64, NEON.y - 20, 128, 1);
  ctx.fillRect(NEON.x - 64, NEON.y + 21, 128, 1);
  drawNeonText(ctx, fonts, { color: '#3a2a2a', glow: false, unlitTubes: true });
  // cable hanging down to the bar
  ctx.strokeStyle = '#120c0c'; ctx.lineWidth = 0.8;
  ctx.beginPath(); ctx.moveTo(NEON.x + 58, NEON.y + 21); ctx.quadraticCurveTo(NEON.x + 66, NEON.y + 34, NEON.x + 70, BAR.y - 2); ctx.stroke();
  ctx.restore();
}

// Shared by back layer (unlit tubes) and emissive layer (lit tubes).
export function neonLayout(fonts) {
  return {
    top: { text: 'THE', x: NEON.x, y: NEON.y - 10, size: 13 },
    bottom: { text: 'LAST BET', x: NEON.x, y: NEON.y + 10, size: 22 },
    family: fonts && fonts.title ? fonts.title : 'Georgia, serif',
  };
}

export function drawNeonText(ctx, fonts, { color, unlitTubes = false, letterMask = null } = {}) {
  const L = neonLayout(fonts);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  let li = 0;
  for (const part of [L.top, L.bottom]) {
    ctx.font = `${part.size}px ${L.family}`;
    // draw letter by letter so individual letters can flicker
    const full = ctx.measureText(part.text).width;
    let cx = part.x - full / 2;
    for (const ch of part.text) {
      const cw = ctx.measureText(ch).width;
      const on = letterMask ? letterMask[li] : 1;
      if (ch !== ' ' && on > 0) {
        ctx.globalAlpha = on;
        if (unlitTubes) {
          ctx.strokeStyle = color; ctx.lineWidth = 1.2;
          ctx.strokeText(ch, cx + cw / 2, part.y);
        } else {
          ctx.strokeStyle = color; ctx.lineWidth = 2.2;
          ctx.strokeText(ch, cx + cw / 2, part.y);
          ctx.strokeStyle = '#ffd0cc'; ctx.lineWidth = 0.8;
          ctx.strokeText(ch, cx + cw / 2, part.y);
        }
      }
      if (ch !== ' ') li++;
      cx += cw;
    }
  }
  ctx.restore();
}
export const NEON_LETTER_COUNT = 10; // T H E L A S T B E T

function paintSkull(ctx) {
  // mounted deer skull on the right side wall
  const x = 460, y = 74;
  rect(ctx, x - 6, y - 4, 12, 18, '#3a2414');
  rect(ctx, x - 5, y - 3, 10, 16, '#2a180c');
  ctx.strokeStyle = '#a89a80'; ctx.lineWidth = 1.2; ctx.lineCap = 'round';
  ctx.beginPath();
  // antlers
  ctx.moveTo(x - 2, y - 2); ctx.quadraticCurveTo(x - 10, y - 12, x - 9, y - 24);
  ctx.moveTo(x - 7, y - 12); ctx.lineTo(x - 14, y - 16);
  ctx.moveTo(x - 8, y - 18); ctx.lineTo(x - 4, y - 25);
  ctx.moveTo(x + 2, y - 2); ctx.quadraticCurveTo(x + 10, y - 12, x + 9, y - 24);
  ctx.moveTo(x + 7, y - 12); ctx.lineTo(x + 13, y - 16);
  ctx.moveTo(x + 8, y - 18); ctx.lineTo(x + 4, y - 25);
  ctx.stroke();
  ctx.fillStyle = grad(ctx, 0, y - 4, 0, y + 14, [[0, '#d8ccb4'], [1, '#7a6e5a']]);
  ctx.beginPath(); ctx.moveTo(x - 4, y - 3); ctx.lineTo(x + 4, y - 3); ctx.lineTo(x + 2, y + 13); ctx.lineTo(x - 2, y + 13); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#120a08';
  ctx.fillRect(x - 3, y + 1, 2, 2); ctx.fillRect(x + 1, y + 1, 2, 2);
  ctx.fillRect(x - 1, y + 8, 2, 2);
}

function paintNotices(ctx, rnd) {
  // pinned notices beside the door, debts and IOUs
  const notes = [[110, 92, 8, 10, -0.08], [116, 104, 7, 9, 0.1], [180 + 26, 128, 6, 8, 0.05]];
  for (const [x, y, w, h, a] of notes) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    // yellowed paper, curled and torn at one corner
    ctx.fillStyle = '#8a8070';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(w, 0); ctx.lineTo(w, h - 1.6); ctx.lineTo(w - 1.8, h); ctx.lineTo(0, h); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#5e564a'; ctx.beginPath(); ctx.moveTo(w, h - 1.6); ctx.lineTo(w - 1.8, h); ctx.lineTo(w - 1.6, h - 1.4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(90,60,30,0.35)'; ctx.fillRect(0, h - 2.5, w, 2.5); // water-stained foot
    // scrawled lines of a debt, crossed out
    ctx.strokeStyle = 'rgba(40,30,24,0.8)'; ctx.lineWidth = 0.3;
    for (let i = 1.6; i < h - 1.5; i += 1.4) {
      ctx.beginPath(); ctx.moveTo(0.8, i);
      for (let k = 0.8; k < w - 1 - ((i * 7) % 3); k += 0.7) ctx.lineTo(k, i + Math.sin(k * 3.1 + i * 5) * 0.25);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(120,14,12,0.85)'; ctx.lineWidth = 0.4;
    ctx.beginPath(); ctx.moveTo(0.6, h * 0.35); ctx.lineTo(w - 0.8, h * 0.75); ctx.stroke();
    ctx.fillStyle = '#9a8a70'; ctx.beginPath(); ctx.arc(w / 2, 0.6, 0.55, 0, Math.PI * 2); ctx.fill(); // pin
    ctx.restore();
  }
}

function paintFloorClutter(ctx) {
  // crate + bottles in the bottom corners (mostly in deep shadow)
  rect(ctx, 0, 186, 22, 26, '#2e1c10');
  ctx.strokeStyle = '#140b06'; ctx.lineWidth = 1; ctx.strokeRect(0.5, 186.5, 21, 25);
  ctx.beginPath(); ctx.moveTo(0, 186); ctx.lineTo(22, 212); ctx.stroke();
  rect(ctx, 0, 186, 22, 2, '#4a2e1a');
  rect(ctx, 466, 196, 4, 12, '#1d2a18'); rect(ctx, 467, 192, 2, 4, '#1d2a18');
  ctx.save(); ctx.translate(456, 210); ctx.rotate(1.3); rect(ctx, 0, 0, 4, 11, '#3a1a10'); ctx.restore();
}

// ---------------------------------------------------------------- table layer
const LEATHER = C('#3a1b12');
const FELT = C('#5c1019');
// Rips in the felt: jagged slits that gape open in the middle, showing the
// thickness of the cloth, matted horsehair padding and, at the deepest, the
// bare board. Points in layout units; w = how far the lips have pulled apart.
const BURNS = [[142, 214, 1.4], [286, 236, 1.1], [352, 222, 1.6], [214, 233, 0.9], [176, 262, 1.2], [323, 268, 1.0]];
const gauss2 = (x, y, cx, cy, sx, sy) => Math.exp(-(((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2));
const TEARS = [
  { pts: [[96, 220], [116, 229], [138, 226]], w: 7, seed: 1 },
  { pts: [[200, 254], [226, 263], [252, 258]], w: 9, seed: 2, stitched: true },
  { pts: [[298, 201], [318, 207], [338, 203]], w: 6, seed: 3 },
  { pts: [[368, 243], [388, 235]], w: 4.5, seed: 4 },
  { pts: [[178, 202], [196, 208]], w: 3.5, seed: 5 },
];
for (const t of TEARS) {
  let L = 0; t.seg = [];
  for (let i = 0; i < t.pts.length - 1; i++) { const [ax, ay] = t.pts[i], [bx, by] = t.pts[i + 1]; const l = Math.hypot(bx - ax, by - ay); t.seg.push({ ax, ay, bx, by, l, s0: L }); L += l; }
  t.len = L;
  t.box = [Math.min(...t.pts.map((p) => p[0])) - 6, Math.min(...t.pts.map((p) => p[1])) - 6, Math.max(...t.pts.map((p) => p[0])) + 6, Math.max(...t.pts.map((p) => p[1])) + 6];
}
// returns null, or { v: -1 far lip .. 1 near lip, u: 0..1 along, inside, edge }
function tearAt(x, y) {
  for (const t of TEARS) {
    if (x < t.box[0] || x > t.box[2] || y < t.box[1] || y > t.box[3]) continue;
    let best = 1e9, bu = 0, bs = 0;
    for (const g of t.seg) {
      const vx = g.bx - g.ax, vy = g.by - g.ay;
      const k = clamp(((x - g.ax) * vx + (y - g.ay) * vy) / (g.l * g.l), 0, 1);
      const px = g.ax + vx * k, py = g.ay + vy * k;
      const d = Math.hypot(x - px, y - py);
      if (d < best) { best = d; bu = (g.s0 + k * g.l) / t.len; bs = (y - py) >= 0 ? 1 : -1; }
    }
    // gape: lens-shaped, jagged; seen in perspective so squashed vertically
    const jag = 0.65 + 0.7 * vnoise(bu * 40, t.seed * 7, 501) + 0.25 * hash2(Math.floor(bu * 90), t.seed, 503);
    const hw = t.w * 0.5 * Math.pow(Math.sin(Math.PI * clamp(bu, 0, 1)), 0.75) * jag;
    const sd = best * bs;                                // signed distance from the rip's line
    const fray = 0.9 + 0.4 * t.w * 0.25;
    if (Math.abs(sd) < hw + fray) return { v: sd / Math.max(0.05, hw), u: bu, inside: Math.abs(sd) < hw, edge: Math.abs(sd) - hw, hw, t, x, y };
  }
  return null;
}
function shadeTear(c, tr, x, y) {
  if (!tr.inside) {
    // the lips: curled up and thinned, catching light on the near edge,
    // frayed threads straying over the gap, darker felt just round it
    const k = 1 - tr.edge / 1.4;
    if (tr.v > 0) c = mixc(c, mixc(mul(c, 1.7), C('#d08070'), 0.2), clamp(k, 0, 1) * 0.75);
    else c = mul(c, 1 - clamp(k, 0, 1) * 0.35);
    if (hash2(Math.floor(x * 5), Math.floor(y * 3), 505) > 0.75 && tr.edge < 0.5) c = mixc(c, C('#c09080'), 0.35);
    return c;
  }
  const v = tr.v;                                         // -1 far .. 1 near
  const depth = 1 - Math.abs(v);
  // far inner wall: the cut thickness of the felt (lit), then padding
  let col;
  if (v < -0.55) col = mixc(mul(FELT, 1.3), C('#d0a0a0'), 0.15);
  else if (depth > 0.55 && tr.hw > 1.1) {
    // the bare board at the bottom: grain and a dark old stain
    col = mul(C('#4a2e1a'), 0.6 + 0.4 * fbm(x * 0.9, y * 4, 507, 2));
  } else {
    // matted padding: horsehair and yellowed cotton, filthy
    const fib = vnoise(x * 3 + y * 1.5, y * 6, 509);
    col = mixc(C('#b8a070'), C('#5a4228'), fib * 0.75);
    if (hash2(Math.floor(x * 6), Math.floor(y * 6), 511) > 0.86) col = mul(col, 1.35);
  }
  // the near lip overhangs: the bottom of the hole is in its shadow
  col = mul(col, 0.45 + 0.55 * clamp((0.9 - v) / 1.2, 0, 1) * (v < 0.3 ? 1 : 0.6));
  // stray threads across the gap
  if (Math.abs(vnoise(x * 2, y * 0.6, 513) - 0.5) < 0.03) col = mixc(col, mul(FELT, 1.2), 0.8);
  // a crude repair: black thread stitched across the rip
  if (tr.t.stitched && ((tr.u * 14) % 1) < 0.14 && Math.abs(v) < 1.15) col = C('#0c0606');
  return col;
}

export function paintTableLayer() {
  const canvas = makeCanvas();
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(RW, RH);
  const d = img.data;
  const { cx, cy, rx, ry } = TABLE_E;
  const icx = cx, icy = cy - 3, irx = rx - 12, iry = ry - 10;
  for (let Y = 0; Y < RH; Y++) {
    // evaluate in layout units at each render pixel's centre
    const y = (Y + 0.5) / SCALE - 0.5;
    for (let X = 0; X < RW; X++) {
      const x = (X + 0.5) / SCALE - 0.5;
      const ex = (x + 0.5 - cx) / rx, ey = (y + 0.5 - cy) / ry;
      const eo = Math.sqrt(ex * ex + ey * ey);
      const ix = (x + 0.5 - icx) / irx, iy = (y + 0.5 - icy) / iry;
      const ei = Math.sqrt(ix * ix + iy * iy);
      let c = null, a = 255;
      if (ei <= 1) {
        // felt
        const n = fbm(x * 0.06, y * 0.11, 5);
        const fine = vnoise(x * 0.9, y * 1.6, 8);
        c = mul(FELT, 0.62 + n * 0.5 + fine * 0.12);
        // worn patches near seats
        const wear = fbm(x * 0.03 + 7, y * 0.06, 15);
        if (wear > 0.6) c = mixc(c, C('#7a3a2c'), (wear - 0.6) * 1.3);
        // dark stains / spilled drink / blood
        const st = fbm(x * 0.05 + 30, y * 0.09, 27);
        if (st > 0.64) c = mixc(c, C('#2a0605'), smoothstep(0.64, 0.75, st) * 0.85);
        // cigarette burns
        const b = hash2(Math.floor(x / 3), Math.floor(y / 2), 99);
        if (b > 0.9975) c = C('#120605');
        // printed oval line
        if (Math.abs(ei - 0.86) < 0.012 * (1 + (1 - Math.abs(iy)) * 0.2)) c = mixc(c, C('#a88a5a'), 0.35);
        if (Math.abs(ei - 0.83) < 0.006) c = mixc(c, C('#a88a5a'), 0.2);
        // bigger cigarette burns: a charred pit in a brown scorched halo
        for (const [bx, by, br] of BURNS) {
          const dd = Math.hypot(x - bx, (y - by) * 1.7);
          if (dd < br * 2.2) {
            c = mixc(c, C('#2a120a'), smoothstep(br * 2.2, br, dd) * 0.6);
            if (dd < br) c = mixc(C('#0c0503'), C('#3a1a0e'), dd / br * 0.6);
            if (dd > br * 0.85 && dd < br * 1.1 && hash2(Math.floor(x * 4), Math.floor(y * 4), 515) > 0.5) c = mixc(c, C('#6a5a48'), 0.5);
          }
        }
        // soaked-in blood, darker and glossier at the middle
        const bs = fbm(x * 0.09 + 60, y * 0.16, 517, 4) * gauss2(x, y, 266, 246, 30, 10);
        if (bs > 0.32) c = mixc(c, C('#1e0304'), smoothstep(0.32, 0.5, bs) * 0.8);
        // edge shadow under the rail
        c = mul(c, 1 - smoothstep(0.9, 1.0, ei) * 0.55);
        const tr = tearAt(x, y);
        if (tr) c = shadeTear(c, tr, x, y);
      } else if (eo <= 1) {
        // padded leather rail
        const span = (ei - 1) / ((ei - 1) + (1 - eo) + 1e-6); // 0 inner .. 1 outer
        const tube = Math.sin(clamp(span, 0, 1) * Math.PI);
        const hl = Math.pow(clamp(1 - Math.abs(span - 0.35) * 2.6, 0, 1), 2);
        const n = fbm(x * 0.2, y * 0.3, 41);
        c = mul(LEATHER, 0.45 + tube * 0.6 + hl * 0.5);
        c = mul(c, 0.8 + n * 0.4);
        // cracks in the leather
        if (vnoise(x * 0.7, y * 1.2, 3) > 0.86) c = mul(c, 0.6);
        // stitching
        if (Math.abs(span - 0.5) < 0.06 && ((x + y) & 3) === 0) c = mixc(c, C('#7a5a3a'), 0.6);
        // the rail split open in places, yellow foam bulging from the wound
        for (const [rx0, rw] of [[64, 9], [402, 7], [250, 6]]) {
          const k = Math.abs(x - rx0) / rw;
          if (k < 1 && y > cy && Math.abs(span - 0.45) < 0.32 * Math.sqrt(1 - k * k) * (0.7 + 0.5 * vnoise(x * 2, 1, 519))) {
            const foam = fbm(x * 0.8, y * 0.8, 521, 3);
            c = mul(C('#a08a50'), 0.55 + foam * 0.6);
            c = mul(c, 0.6 + 0.6 * clamp(1 - span, 0, 1));
            if (vnoise(x * 3, y * 3, 523) > 0.7) c = mul(c, 0.6);
          }
        }
      } else {
        // apron/skirt of the table below the rail (sides only)
        const ax = (x + 0.5 - cx) / rx, ay = (y + 0.5 - (cy + 15)) / ry;
        if (y > cy - ry * 0.25 && Math.sqrt(ax * ax + ay * ay) <= 1) {
          const t = clamp((y - (cy - 20)) / 70, 0, 1);
          const grain = fbm(x * 0.4, y * 0.05, 66, 3);
          c = mul(C('#3a2214'), (0.9 - t * 0.6) * (0.75 + grain * 0.4));
          // moulding line
          const k = Math.sqrt(ax * ax + ay * ay);
          if (k > 0.985) c = mul(c, 0.5);
        } else {
          a = 0;
        }
      }
      const i = (Y * RW + X) * 4;
      if (a && c) {
        d[i] = clamp(c[0], 0, 255); d[i + 1] = clamp(c[1], 0, 255); d[i + 2] = clamp(c[2], 0, 255); d[i + 3] = 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);

  // Faded emblem: a diamond in the center of the felt.
  ctx.save();
  ctx.strokeStyle = 'rgba(170,140,90,0.28)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(240, 196); ctx.lineTo(262, 208); ctx.lineTo(240, 220); ctx.lineTo(218, 208); ctx.closePath(); ctx.stroke();
  ctx.strokeStyle = 'rgba(170,140,90,0.16)';
  ctx.beginPath(); ctx.moveTo(240, 192); ctx.lineTo(270, 208); ctx.lineTo(240, 224); ctx.lineTo(210, 208); ctx.closePath(); ctx.stroke();
  ctx.restore();

  paintTableClutter(ctx);
  return canvas;
}

function paintTableClutter(ctx) {
  // Revolver resting by the dealer's right hand.
  ctx.save();
  ctx.translate(292, 190); ctx.rotate(-0.12);
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(-1, 3, 26, 3);
  ctx.fillStyle = grad(ctx, 0, -2, 0, 4, [[0, '#7a7c80'], [1, '#2a2a2e']]);
  ctx.fillRect(0, 0, 15, 2.5);           // barrel
  ctx.fillRect(13, -1, 7, 5);           // cylinder
  ctx.fillStyle = '#9a9ca2'; ctx.fillRect(14, -1, 5, 1);
  ctx.fillStyle = '#3a2416';
  ctx.beginPath(); ctx.moveTo(19, 1); ctx.lineTo(26, 3); ctx.lineTo(27, 7); ctx.lineTo(22, 7); ctx.lineTo(19, 4); ctx.fill(); // grip
  ctx.fillStyle = '#1a1a1c'; ctx.fillRect(16, 4, 3, 2); // trigger guard
  ctx.restore();

  // Scattered old cards near the dealer.
  const card = (x, y, a) => {
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(-4, -2, 10, 7);
    ctx.fillStyle = '#5a1416'; ctx.fillRect(-5, -3, 10, 7);
    ctx.fillStyle = '#c8b898'; ctx.fillRect(-5, -3, 10, 1); ctx.fillRect(-5, 3, 10, 1); ctx.fillRect(-5, -3, 1, 7); ctx.fillRect(4, -3, 1, 7);
    ctx.fillStyle = '#7a2a24'; ctx.fillRect(-2, -1, 4, 3);
    ctx.restore();
  };
  card(203, 188, 0.25); card(211, 190, -0.15);
  // a face-up card, an ace, gone yellow
  ctx.save(); ctx.translate(318, 214); ctx.rotate(0.4);
  ctx.fillStyle = '#c8b898'; ctx.fillRect(-5, -3, 10, 7);
  ctx.fillStyle = '#1a1010'; ctx.fillRect(-1, -1, 2, 2); ctx.fillRect(-2, 0, 4, 1);
  ctx.restore();

  // Ashtray with a lit cigarette (ember & smoke are dynamic).
  const ax = 150, ay = 246;
  ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.beginPath(); ctx.ellipse(ax + 2, ay + 3, 11, 4.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = grad(ctx, 0, ay - 4, 0, ay + 4, [[0, '#8a8a8e'], [1, '#2a2a2e']]);
  ctx.beginPath(); ctx.ellipse(ax, ay, 10, 4.2, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#18181a'; ctx.beginPath(); ctx.ellipse(ax, ay - 0.5, 7.5, 2.8, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#5a5650';
  for (let i = 0; i < 9; i++) ctx.fillRect(ax - 5 + (i * 7) % 10, ay - 1 + (i % 3) * 0.7, 1, 1); // ash
  ctx.fillStyle = '#d8d0c0'; ctx.fillRect(ax - 4, ay - 2, 3, 1); ctx.fillRect(ax + 2, ay, 3, 1); // stubs
  ctx.fillStyle = '#c8b090'; ctx.fillRect(ax + 6, ay - 3, 8, 1.5); // the lit one, resting on the edge
  ctx.fillStyle = '#e8e0d0'; ctx.fillRect(ax + 8, ay - 3, 6, 1.5);

  // Whiskey glass.
  const gx = 334, gy = 238;
  ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.beginPath(); ctx.ellipse(gx + 2, gy + 9, 7, 2.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(190,180,170,0.35)'; ctx.fillRect(gx - 5, gy - 3, 10, 12);
  ctx.fillStyle = 'rgba(160,80,20,0.85)'; ctx.fillRect(gx - 4.5, gy + 3, 9, 5.5);
  ctx.fillStyle = 'rgba(255,200,120,0.6)'; ctx.fillRect(gx - 4.5, gy + 3, 9, 1);
  ctx.fillStyle = 'rgba(230,230,240,0.55)'; ctx.fillRect(gx - 2, gy + 1, 4, 3); // ice
  ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillRect(gx - 5, gy - 3, 1, 12); ctx.fillRect(gx - 5, gy - 3, 10, 1);

  // Spilled chips on the left.
  const chips = [[118, 226, '#7a1010'], [124, 228, '#1a1a1a'], [121, 231, '#c8b898'], [360, 222, '#7a1010']];
  for (const [x, y, c] of chips) {
    ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.beginPath(); ctx.ellipse(x + 1, y + 1.5, 3.4, 1.6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(x, y, 3.2, 1.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(x - 1, y - 1, 2, 0.6);
  }
}

export const ASHTRAY_EMBER = { x: 164, y: 243.5 };
export const GLASS_POS = { x: 334, y: 238 };
