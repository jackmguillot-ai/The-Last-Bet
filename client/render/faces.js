// Detailed heads. Each head is a little 3D bust rendered per pixel into a
// relief sprite (see relief.js): an outline-of-revolution skull, rotated by
// yaw, with anatomy displaced onto it (brow ridge, sockets, nose, alae,
// philtrum, lips, chin, cheekbones, nasolabial folds, jowls) and textured
// skin (mottling, pores, flush, veins, stubble, hair strands).
// Every character then gets its own deformities through `mod`, a function
// that edits the surface sample (height, albedo, gloss) at each point.
//
// Sprites are cached per character and per yaw step and built lazily (a few
// per frame) so boot stays fast. Things that move are drawn live on top
// each frame: eyeballs (gaze, saccades), eyelids (eased blinks, twitches),
// and the mouth (breathing, laughing, the dealer's grin).
import { renderRelief, drawRelief, gauss, segDist, hexRgb } from './relief.js';
import { vnoise, fbm, hash2, clamp, lerp, smoothstep } from './noise.js';

export const YAW_STEPS = 9;          // sprites per head across the turn range
export const MAX_YAW = 0.52;         // radians at turn = +-1
const PPU = 4;                       // sprite pixels per local unit

const sm = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const mixc = (c, rgb, t) => { c[0] += (rgb[0] - c[0]) * t; c[1] += (rgb[1] - c[1]) * t; c[2] += (rgb[2] - c[2]) * t; };
const mulc = (c, k) => { c[0] *= k; c[1] *= k; c[2] *= k; };

// Worley-ish spots: distance to the nearest jittered point (in units) and its id.
const _spot = { d: 9, id: 0, dx: 0, dy: 0 };
export function spots(x, y, freq, seed, keep = 1) {
  const fx = x * freq, fy = y * freq;
  const xi = Math.floor(fx), yi = Math.floor(fy);
  let best = 9, id = 0, bdx = 0, bdy = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = xi + i, cy = yi + j;
    const r = hash2(cx, cy, seed);
    if (r > keep) continue;
    const px = cx + hash2(cx, cy, seed + 1), py = cy + hash2(cx, cy, seed + 2);
    const dx = (fx - px) / freq, dy = (fy - py) / freq;
    const d = Math.hypot(dx, dy);
    if (d < best) { best = d; id = r / keep; bdx = dx; bdy = dy; }
  }
  _spot.d = best; _spot.id = id; _spot.dx = bdx; _spot.dy = bdy;
  return _spot;
}
// thin network of lines (cracks, veins, wrinkles): 0 far .. 1 on a line
export function ridges(x, y, f, seed, width = 0.035) {
  const n = Math.abs(vnoise(x * f, y * f, seed) - 0.5);
  return n < width ? 1 - n / width : 0;
}

// ---------------------------------------------------------------- defaults
const BASE = {
  rx: 8, cheekW: 7.7, jawW: 6.3, chinY: 10.4, crownY: -12.4, chinRound: 2,
  eyeX: 3.2, eyeY: -1, eyeW: 1.65, eyeH: 0.82,
  socket: 1.4, brow: 0.75, browY: -3.4,
  noseLen: 1, noseTip: 1, noseW: 1, bridge: 1, crook: 0,
  cheekbone: 0.5, hollow: 0.25, temple: 0.4,
  lipU: 0.55, lipL: 0.65, mouthW: 2.1, mouthY: 5.65,
  chin: 0.85, jowl: 0, fold: 0.35, bags: 0.25,
  mottle: 0.16, pores: 1, flush: 0.12, oil: 0.08, sss: 0.65,
  hairline: -6.6, recede: 0.8, browStyle: 'normal',
  ear: { out: 0, scale: 1 },
  lip: null,                      // lip color, default derived from skin
  iris: '#3a2a1c', sclera: [196, 186, 168], bloodshot: 0.15,
  teeth: 'plain', toothColor: [205, 190, 150],
  idleMouth: 0,
};

function trait(look, over) {
  const T = { ...BASE, ...over };
  T.skin = hexRgb(over.skinHex || look.skin);
  T.hair = look.hair || { style: 'none' };
  T.hairRgb = hexRgb(T.hair.color || '#201814');
  T.browStyle = over.browStyle || (look.face && look.face.brows) || 'normal';
  T.lip = T.lip || [T.skin[0] * 0.78, T.skin[1] * 0.5, T.skin[2] * 0.5];
  return T;
}

// ---------------------------------------------------------------- geometry
function widthAt(T, y) {
  const w = widthBase(T, y);
  return T.widthMod && w > 0 ? Math.max(0.2, w + T.widthMod(y, w)) : w;
}
function widthBase(T, y) {
  if (y < T.crownY || y > T.chinY) return 0;
  if (y < -2) { const t = (y + 2) / (T.crownY + 2); return T.rx * Math.sqrt(Math.max(0, 1 - t * t)); }
  if (y < 3) return lerp(T.rx, T.cheekW, sm((y + 2) / 5));
  if (y < 7.5) return lerp(T.cheekW, T.jawW, sm((y - 3) / 4.5));
  const t = (y - 7.5) / (T.chinY - 7.5);
  return T.jawW * Math.sqrt(Math.max(0, 1 - Math.pow(t, T.chinRound)));
}
const depthOf = (w) => w * 1.04;

// Project a point of the face (local frontal x, y) to sprite/head space at yaw.
export function projectFace(T, xl, y, yaw) {
  const w = widthAt(T, y) || 1;
  const zl = depthOf(w) * Math.sqrt(Math.max(0, 1 - (xl / w) ** 2));
  const u = xl * Math.cos(yaw) + zl * Math.sin(yaw);
  // how much the surface there faces the viewer (foreshortening)
  const a = Math.asin(clamp(xl / w, -1, 1)) + yaw;
  return { x: u, y, fore: Math.max(0.15, Math.cos(a)), z: -xl * Math.sin(yaw) + zl * Math.cos(yaw) };
}

function almond(T, x, y, side) {
  // inside test for the eye opening; returns <1 inside
  const cx = side * T.eyeX, cy = T.eyeY;
  const ex = (x - cx) / T.eyeW;
  if (Math.abs(ex) >= 1) return 9;
  const top = T.eyeH * 1.15 * (1 - ex * ex), bot = T.eyeH * 0.95 * (1 - ex * ex);
  const dy = y - cy;
  return dy < 0 ? -dy / Math.max(0.01, top) : dy / Math.max(0.01, bot);
}

// ---------------------------------------------------------------- the face
// Writes displacement into s.h (added) and edits albedo s.r/g/b on the front
// of the head. x, y are frontal local coords. f = how frontal (0..1).
function faceSurface(T, x, y, f, s, c) {
  const ax = Math.abs(x), side = x < 0 ? -1 : 1;
  let d = 0;
  // brow ridge, sockets, temples
  d += T.brow * gauss(ax, y, T.eyeX, T.browY, 3.3, 1.05);
  d -= T.socket * gauss(ax, y, T.eyeX, T.eyeY - 0.1, 2.25, 1.55);
  d -= T.temple * gauss(ax, y, 6.6, -4.2, 1.5, 2.4);
  // eyelid fold + under-eye bags
  d += 0.35 * gauss(ax, y, T.eyeX, T.eyeY - T.eyeH - 0.45, 1.7, 0.42);
  d += T.bags * gauss(ax, y, T.eyeX, T.eyeY + T.eyeH + 0.55, 1.7, 0.5);
  // cheekbones and the hollows below them
  d += T.cheekbone * gauss(ax, y, 4.9, 1.1, 2.1, 1.3);
  d -= T.hollow * gauss(ax, y, 4.6, 4.8, 1.9, 2);
  d += T.jowl * gauss(ax, y, 5.4, 7.6, 2.2, 2.2);
  // nose (bridge, tip, alae); crook bends it sideways lower down
  const nyk = clamp((y - (T.eyeY - 1)) / 5, 0, 1);
  const nx = x - T.crook * nyk * nyk;
  const tipY = T.eyeY + 4.1 * T.noseLen;
  d += 1.1 * T.bridge * gauss(nx, y, 0, T.eyeY + 1.6 * T.noseLen, 0.85 * T.noseW, 2.4 * T.noseLen) * (y > T.eyeY - 1.5 ? 1 : 0.3);
  d += 1.25 * T.noseTip * gauss(nx, y, 0, tipY, 1.15 * T.noseW * Math.sqrt(T.noseTip), 1.0 * Math.sqrt(T.noseTip));
  d += 0.75 * gauss(Math.abs(nx), y, 1.35 * T.noseW, tipY + 0.35, 0.75 * T.noseW, 0.65);
  // nostrils
  const nos = gauss(Math.abs(nx), y, 0.72 * T.noseW, tipY + 0.95, 0.42 * T.noseW, 0.24);
  d -= nos * 0.55;
  // philtrum, lips, chin
  const my = T.mouthY;
  d -= 0.18 * gauss(x, y, 0, my - 0.9, 0.42, 0.55);
  const lu = gauss(x, y, 0, my - 0.42, T.mouthW, 0.42), ll = gauss(x, y, 0, my + 0.55, T.mouthW * 0.88, 0.52);
  d += T.lipU * lu + T.lipL * ll;
  d -= 0.32 * gauss(x, y, 0, my + 1.55, 1.6, 0.4);
  d += T.chin * gauss(x, y, 0, T.chinY - 1.7, 2.4, 1.4);
  // nasolabial folds
  const fd = segDist(ax, y, 1.9 * T.noseW, tipY + 0.4, 3.2, my + 1.2);
  d -= T.fold * Math.exp(-((fd / 0.38) ** 2));
  d += T.fold * 0.4 * Math.exp(-(((fd - 0.75) / 0.6) ** 2)) * (ax > 2 ? 1 : 0);
  s.h += d * f;

  // ---- albedo
  // flush on cheeks and nose, purple-grey around the eyes
  const flush = T.flush * (gauss(ax, y, 4.4, 2.8, 2.2, 1.8) + gauss(nx, y, 0, tipY, 1.4, 1.2) * 1.2);
  c[0] += 70 * flush * f; c[1] -= 20 * flush * f; c[2] -= 12 * flush * f;
  const peri = gauss(ax, y, T.eyeX, T.eyeY, 2.4, 1.6) * f;
  mixc(c, [c[0] * 0.62, c[1] * 0.5, c[2] * 0.6], peri * 0.55);
  // lips
  const lipM = clamp((lu + ll) * 1.4 - 0.45, 0, 1) * f;
  mixc(c, T.lip, lipM);
  if (lipM > 0) { s.spec = Math.max(s.spec, 0.12 * lipM); s.gloss = 30; }
  // the mouth line
  const mlx = Math.abs(x) / T.mouthW;
  if (mlx < 1.05) {
    const ml = Math.exp(-(((y - my - 0.08) / 0.13) ** 2)) * (1 - mlx * mlx * 0.6);
    mulc(c, 1 - 0.75 * ml * f);
  }
  // nostril darkness
  mulc(c, 1 - clamp(nos * 2.2, 0, 0.85) * f);
  // eye openings stay dark; the live layer paints the eyeballs
  for (const sd of [-1, 1]) {
    const a = almond(T, x, y, sd);
    if (a < 1.15) {
      const k = sm((1.15 - a) / 0.3);
      mixc(c, [26, 10, 10], k * f);
      s.h -= 0.35 * k * f;
    }
  }
  // brows
  if (T.browStyle !== 'none') {
    const tilt = T.browStyle === 'worried' ? -0.28 : T.browStyle === 'heavy' ? 0.16 : 0.05;
    const bx = ax - T.eyeX;
    const by = T.browY + 0.25 + bx * tilt * side * side + bx * bx * 0.06 - (T.browStyle === 'worried' && bx < 0 ? 0.2 : 0);
    const thick = T.browStyle === 'heavy' ? 0.62 : T.browStyle === 'thin' ? 0.22 : 0.4;
    if (bx > -2.2 && bx < 2.1) {
      const bdist = Math.abs(y - by);
      const hairN = vnoise(x * 5 + y * 2, y * 9, 77);
      const bm = sm((thick - bdist) / 0.25) * sm((2.1 - Math.abs(bx + 0.05)) / 0.6) * (0.55 + 0.45 * hairN);
      const bc = T.hair.style === 'bald' ? [T.skin[0] * 0.35, T.skin[1] * 0.3, T.skin[2] * 0.28] : [T.hairRgb[0] * 0.8, T.hairRgb[1] * 0.8, T.hairRgb[2] * 0.8];
      mixc(c, bc, clamp(bm, 0, 1) * f);
      s.h += 0.12 * bm * f;
    }
  }
  // oily T-zone
  const oil = T.oil * (gauss(x, y, 0, -6, 4, 2.5) + gauss(nx, y, 0, tipY - 0.6, 1.2, 2));
  s.spec = Math.max(s.spec, oil); if (oil > 0.08) s.gloss = 26;
}

// ---------------------------------------------------------------- hair
// angle around the head: 0 front, +-pi/2 sides, pi back
function hairCovers(T, phi, y) {
  const st = T.hair.style;
  if (st === 'none' || st === 'bald') return false;
  const a = Math.abs(phi);
  let line;
  if (a < 0.55) line = T.hairline - T.recede * (a / 0.55) ** 2 * 1.4;           // forehead
  else if (a < 1.25) line = lerp(T.hairline - T.recede * 1.4, 0.6, sm((a - 0.55) / 0.7)); // temples -> above ear
  else line = lerp(0.6, 7, sm((a - 1.25) / 1));                                    // behind ears -> nape
  if (st === 'messy') line += (vnoise(phi * 4, 3, 9) - 0.5) * 2;
  return y < line;
}
function hairAlbedo(T, phi, y, s, c, z) {
  const st = T.hair.style;
  const flow = st === 'slick' ? vnoise(phi * 26 + y * 0.6, y * 0.9, 31) : vnoise(phi * 22, y * 1.4 + phi * 3, 31);
  const clump = fbm(phi * 5, y * 0.6, 37, 3);
  c[0] = T.hairRgb[0]; c[1] = T.hairRgb[1]; c[2] = T.hairRgb[2];
  mulc(c, 0.6 + 0.6 * flow * (0.6 + 0.6 * clump));
  if (st === 'greybun') mixc(c, [180, 176, 170], 0.25 * hash2(Math.floor(phi * 60), Math.floor(y * 3), 3));
  if (T.hair.stringy) {
    // greasy rat-tails: dark gaps between clumps, wet shine on them
    const k = vnoise(phi * 14, y * 0.25, 33);
    if (k < 0.42) mulc(c, 0.35);
    if (hash2(Math.floor(phi * 40), Math.floor(y * 0.7), 34) > 0.85) mixc(c, [110, 104, 96], 0.6);
    s.spec = 0.4; s.gloss = 30;
  }
  s.h += 0.55 + flow * 0.18 + clump * 0.3;
  s.spec = st === 'slick' ? 0.55 : 0.12; s.gloss = st === 'slick' ? 34 : 14;
  s.sss = 0.05;
}

// ---------------------------------------------------------------- sampler
function headSampler(T, yaw) {
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  const c = [0, 0, 0];
  return (u, y, s) => {
    const w = widthAt(T, y);
    const set = () => { s.r = c[0]; s.g = c[1]; s.b = c[2]; };
    if (w > 0 && Math.abs(u) < w) {
      const edge = sm((w - Math.abs(u)) * PPU * 0.6);
      const z0 = depthOf(w) * Math.sqrt(Math.max(0, 1 - (u / w) ** 2));
      const xl = u * cs - z0 * sn, zl = u * sn + z0 * cs;
      const phi = Math.atan2(xl, zl);
      s.a = edge; s.h = z0;
      c[0] = T.skin[0]; c[1] = T.skin[1]; c[2] = T.skin[2];
      s.sss = T.sss; s.spec = 0.05; s.gloss = 16;
      // skin texture (in frontal coords so it turns with the head)
      const xf = xl, m = fbm(xf * 0.8 + 11, y * 0.8, 5, 3) - 0.5;
      mulc(c, 1 + m * T.mottle * 2);
      const pore = hash2(Math.floor(xf * 7 + 500), Math.floor(y * 7 + 500), 8);
      s.h -= 0.025 * T.pores * pore;
      mulc(c, 1 - 0.05 * T.pores * pore);
      const front = sm(zl / (0.55 * w + 0.01));
      if (front > 0) faceSurface(T, xf, y, front, s, c);
      if (T.mod) T.mod(xf, y, s, c, { front, phi, z: zl, w, yaw, T, u });
      if (hairCovers(T, phi, y) && !(T.noHairFront && Math.abs(phi) < 1.2)) {
        const hm = sm((hairLineDist(T, phi, y)) * 2.5);
        const save = [c[0], c[1], c[2]]; const h0 = s.h;
        hairAlbedo(T, phi, y, s, c, zl);
        const hh = s.h;
        c[0] = save[0] + (c[0] - save[0]) * hm; c[1] = save[1] + (c[1] - save[1]) * hm; c[2] = save[2] + (c[2] - save[2]) * hm;
        s.h = h0 + (hh - h0) * hm;
      } else if (T.hair.style === 'bald') {
        s.spec = Math.max(s.spec, 0.22); s.gloss = 22;
      }
      if (T.modTop) T.modTop(xf, y, s, c, { front, phi, z: zl, w, yaw, T, u });
      set();
      return;
    }
    // ears, sticking out past the outline
    for (const sd of [-1, 1]) {
      const sc = T.ear.scale;
      const ecx = sd * (T.rx * Math.max(0.3, Math.cos(yaw * sd > 0 ? yaw * 0.6 : yaw * 1.1)) + 0.25 + T.ear.out * 0.8), ecy = 0.6;
      const ew = (1.25 + T.ear.out * 0.5) * sc * (sd * yaw > 0 ? 0.75 : 1), eh = 2.9 * sc;
      const ex = (u - ecx) / ew, ey = (y - ecy) / eh;
      const r = ex * ex + ey * ey;
      if (r < 1 && Math.abs(u) >= (w || 0) - 0.4) {
        const rr = Math.sqrt(r);
        s.a = sm((1 - rr) * ew * PPU * 0.7);
        c[0] = T.skin[0] * 1.02; c[1] = T.skin[1] * 0.86; c[2] = T.skin[2] * 0.84;
        s.h = 0.5 + 0.55 * sm((rr - 0.55) / 0.25) * (1 - sm((rr - 0.88) / 0.12)) - 0.65 * gauss(ex * ew, ey * eh, -sd * 0.25, 0.3, 0.55, 1.1);
        s.sss = 1; s.spec = 0.06;
        mulc(c, 1 - 0.45 * gauss(ex * ew, ey * eh, -sd * 0.25, 0.3, 0.5, 0.9));
        if (T.modEar) T.modEar(ex, ey, s, c, sd);
        // long hair falls over the ears
        if (T.hair.style === 'long' && y < 2.5) { hairAlbedo(T, sd * 1.5, y, s, c, 0); s.a = Math.max(s.a, 0.95); }
        set();
        return;
      }
    }
    // long hair curtain beside the face
    if (T.hair.style === 'long' && y > -7 && y < (T.hair.stringy ? 19 : 13.5)) {
      const wx = Math.max(w, T.rx * 0.92);
      const wave = Math.sin(y * 0.55 + (u > 0 ? 1 : 0)) * 0.35;
      const out = Math.abs(u) - wx - wave;
      const reach = (T.hair.stringy ? 2.6 : 1.8) + vnoise(y * 0.5, u > 0 ? 1 : 2, 4) * 0.9;
      // strands end at ragged lengths
      const endY = (T.hair.stringy ? 12.5 : 9) + vnoise(out * 2.2, u > 0 ? 5 : 6, 7) * (T.hair.stringy ? 6 : 4);
      if (out > -0.5 && out < reach && y < endY) {
        const thin = T.hair.stringy ? vnoise(out * 3.5 + (u > 0 ? 9 : 0), y * 0.15, 8) : 1;
        s.a = sm((reach - out) * 1.5) * sm((endY - y) * 0.9) * (T.hair.stringy ? sm((thin - 0.3) * 4) : 1);
        if (s.a <= 0.01) return;
        hairAlbedo(T, Math.sign(u) * 1.6 + out * 0.3, y, s, c, 0);
        s.h = 1.2 - out * 0.5;
        set();
        return;
      }
    }
    // bun
    if (T.hair.style === 'bun' || T.hair.style === 'greybun') {
      const bx = (u + yaw * 4) / 4.6, by = (y - (T.crownY - 0.6)) / 3.4;
      const r = bx * bx + by * by;
      if (r < 1) {
        s.a = sm((1 - Math.sqrt(r)) * 3.4 * PPU * 0.5);
        hairAlbedo(T, Math.atan2(bx, by) * 0.8, y * 1.5, s, c, 0);
        s.h += Math.sqrt(1 - r) * 2.6;
        set();
      }
    }
  };
}
function hairLineDist(T, phi, y) {
  // distance (in units) above the hairline: soft edge for the hair mask
  let lo = y, step = 0.3, k = 0;
  while (k < 8 && hairCovers(T, phi, lo + step)) { lo += step; k++; }
  return (k + 1) * step * 0.5;
}

// ---------------------------------------------------------------- head art
const BOX = { x0: -15, y0: -18, x1: 15, y1: 16 };

export class HeadArt {
  constructor(T) {
    this.T = T;
    this.sprites = new Array(YAW_STEPS).fill(null);
  }
  yawOf(step) { return ((step / (YAW_STEPS - 1)) * 2 - 1) * MAX_YAW; }
  build(step) {
    if (!this.sprites[step]) this.sprites[step] = renderRelief(this.T.box || BOX, PPU, headSampler(this.T, this.yawOf(step)), { cavity: 0.6, cavityRadius: 1.2 });
    return this.sprites[step];
  }
  // nearest built sprite to a fractional step (builds the center one if none)
  nearest(f) {
    let best = -1, bd = 99;
    for (let i = 0; i < YAW_STEPS; i++) if (this.sprites[i] && Math.abs(i - f) < bd) { bd = Math.abs(i - f); best = i; }
    if (best < 0) { best = Math.round(f); this.build(best); }
    return best;
  }
  missing(f) {
    const a = Math.floor(f), b = Math.ceil(f);
    if (!this.sprites[a]) return a;
    if (!this.sprites[b]) return b;
    for (let i = 0; i < YAW_STEPS; i++) if (!this.sprites[i]) return i;
    return -1;
  }
}

// Build queue shared by every head: a few sprites per frame.
const queue = new Set();
export function pumpHeadBuilds(budgetMs = 6) {
  const t0 = performance.now();
  for (const job of queue) {
    queue.delete(job);
    job.art.build(job.step);
    if (performance.now() - t0 > budgetMs) break;
  }
}
function request(art, step) {
  for (const j of queue) if (j.art === art && j.step === step) return;
  queue.add({ art, step });
}

// Draw the head (sprite + live features) with head center at (0,0).
// st: { turn, blinkK (0 open..1 shut), gaze:{x,y}, mouth (0..1), twitch, t, sync }
export function drawHead(ctx, art, st) {
  const T = art.T;
  const f = clamp((st.turn + 1) / 2, 0, 1) * (YAW_STEPS - 1);
  const yaw = (f / (YAW_STEPS - 1) * 2 - 1) * MAX_YAW;
  if (st.sync) { art.build(Math.floor(f)); art.build(Math.ceil(f)); }
  const lo = Math.floor(f), hi = Math.ceil(f);
  if (!art.sprites[lo] || !art.sprites[hi]) {
    const m = art.missing(f); if (m >= 0) request(art, m);
  } else if (art.sprites.some((x) => !x)) {
    const m = art.missing(f); if (m >= 0) request(art, m);
  }
  if (art.sprites[lo] && art.sprites[hi]) {
    drawRelief(ctx, art.sprites[lo]);
    if (hi !== lo && f - lo > 0.02) {
      ctx.save(); ctx.globalAlpha *= f - lo; drawRelief(ctx, art.sprites[hi]); ctx.restore();
    }
  } else {
    drawRelief(ctx, art.sprites[art.nearest(f)]);
  }
  const spr = art.sprites[art.nearest(f)];
  drawEyes(ctx, T, yaw, st, spr);
  drawMouth(ctx, T, yaw, st, spr);
  if (T.live) T.live(ctx, st, yaw, (xl, y) => projectFace(T, xl, y, yaw));
}

// ---------------------------------------------------------------- live eyes
function eyePath(ctx, cx, cy, ew, eh) {
  ctx.beginPath();
  ctx.moveTo(cx - ew, cy);
  ctx.quadraticCurveTo(cx - ew * 0.2, cy - eh * 2.3, cx + ew, cy - eh * 0.1);
  ctx.quadraticCurveTo(cx + ew * 0.1, cy + eh * 1.9, cx - ew, cy);
  ctx.closePath();
}
function drawEyes(ctx, T, yaw, st, spr) {
  for (const side of [-1, 1]) {
    const kind = (T.eyes && T.eyes[side]) || 'normal';
    if (kind === 'none') continue;
    const p = projectFace(T, side * T.eyeX, T.eyeY, yaw);
    if (p.z < 0.5) continue;
    const ew = T.eyeW * p.fore * (side === 1 ? 1 : 1), eh = T.eyeH;
    const cx = p.x, cy = p.y;
    // the mirrored path for the left eye keeps the tear duct on the inside
    ctx.save();
    ctx.translate(cx, cy); ctx.scale(-side, 1); ctx.translate(-cx, -cy);
    eyePath(ctx, cx, cy, ew, eh);
    ctx.restore();
    if (kind === 'shut') {
      // swollen shut: a wet slit
      ctx.save();
      ctx.strokeStyle = 'rgba(30,8,10,0.9)'; ctx.lineWidth = 0.32;
      ctx.beginPath(); ctx.moveTo(cx - ew, cy + 0.1); ctx.quadraticCurveTo(cx, cy + 0.45, cx + ew, cy); ctx.stroke();
      ctx.fillStyle = 'rgba(255,230,220,0.5)'; ctx.fillRect(cx - 0.3, cy + 0.2, 0.5, 0.18);
      ctx.restore();
      continue;
    }
    ctx.save();
    ctx.clip();
    if (kind === 'void') {
      // nothing in the socket but dark; the lids still close over it
      ctx.fillStyle = '#040102'; ctx.fillRect(cx - ew - 1, cy - eh * 2.5, ew * 2 + 2, eh * 5);
      const open = 1 - clamp(st.blinkK || 0, 0, 1);
      if (open < 0.999) {
        const lc = spr.colorAt(cx, cy - eh * 1.9);
        const lidY = cy - eh * 1.3 + (1 - open) * eh * 2.4;
        ctx.fillStyle = `rgb(${lc[0] * 0.85 | 0},${lc[1] * 0.8 | 0},${lc[2] * 0.8 | 0})`;
        ctx.beginPath(); ctx.moveTo(cx - ew - 0.5, cy - eh * 2.5); ctx.lineTo(cx + ew + 0.5, cy - eh * 2.5); ctx.lineTo(cx + ew + 0.5, cy);
        ctx.quadraticCurveTo(cx, lidY + eh * 0.5, cx - ew - 0.5, cy); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(10,4,4,0.9)'; ctx.lineWidth = 0.25;
        ctx.beginPath(); ctx.moveTo(cx - ew, cy); ctx.quadraticCurveTo(cx, lidY + eh * 0.5, cx + ew, cy); ctx.stroke();
      }
      ctx.restore();
      continue;
    }
    if (kind === 'hole') {
      // behind a mask: darkness and a glint of a moving eye
      ctx.fillStyle = '#060304'; ctx.fillRect(cx - ew - 1, cy - eh * 2, ew * 2 + 2, eh * 4);
      const gx = cx + (st.gaze?.x || 0) * ew * 0.4;
      ctx.fillStyle = 'rgba(160,120,100,0.5)'; ctx.beginPath(); ctx.arc(gx, cy, eh * 0.55, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,240,220,0.9)'; ctx.fillRect(gx - 0.35, cy - 0.35, 0.3, 0.3);
      ctx.restore();
      continue;
    }
    // sclera: yellowed, shaded at the corners and under the lid
    const sc = T.sclera;
    const g = ctx.createRadialGradient(cx, cy + 0.15, 0.1, cx, cy, ew * 1.1);
    g.addColorStop(0, `rgb(${sc[0]},${sc[1]},${sc[2]})`);
    g.addColorStop(0.7, `rgb(${sc[0] * 0.78 | 0},${sc[1] * 0.68 | 0},${sc[2] * 0.62 | 0})`);
    g.addColorStop(1, `rgb(${sc[0] * 0.45 | 0},${sc[1] * 0.32 | 0},${sc[2] * 0.3 | 0})`);
    ctx.fillStyle = g; ctx.fillRect(cx - ew - 0.5, cy - eh * 2, ew * 2 + 1, eh * 4);
    // blood vessels creeping from the corners
    const bs = T.bloodshot + (kind === 'bloodshot' ? 0.6 : 0);
    if (bs > 0) {
      ctx.strokeStyle = `rgba(170,20,20,${Math.min(0.9, bs)})`; ctx.lineWidth = 0.09;
      for (let i = 0; i < 6; i++) {
        const sx = i < 3 ? cx - ew : cx + ew, dir = i < 3 ? 1 : -1;
        const yy = cy + (i % 3 - 1) * eh * 0.45;
        ctx.beginPath(); ctx.moveTo(sx, yy);
        ctx.quadraticCurveTo(sx + dir * ew * 0.35, yy + ((i * 7) % 3 - 1) * 0.3, sx + dir * ew * (0.5 + (i % 2) * 0.15), yy - 0.15);
        ctx.stroke();
      }
    }
    // iris + pupil follow the gaze
    const gz = st.gaze || { x: 0, y: 0 };
    const ix = cx + clamp(gz.x + yaw * 0.6, -1, 1) * ew * 0.42, iy = cy + clamp(gz.y, -1, 1) * eh * 0.35 + 0.05;
    const ir = eh * 0.9 * (kind === 'lidless' ? 0.85 : 1);
    if (kind === 'cataract') {
      const cg = ctx.createRadialGradient(ix, iy, 0.05, ix, iy, ir);
      cg.addColorStop(0, '#e8f0f0'); cg.addColorStop(0.6, '#b8c6c8'); cg.addColorStop(1, '#6a7478');
      ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(ix, iy, ir, 0, Math.PI * 2); ctx.fill();
    } else {
      const iris = hexRgb(T.iris);
      const ig = ctx.createRadialGradient(ix, iy, 0.05, ix, iy, ir);
      ig.addColorStop(0, `rgb(${iris[0] * 1.5 | 0},${iris[1] * 1.4 | 0},${iris[2] * 1.3 | 0})`);
      ig.addColorStop(0.75, T.iris);
      ig.addColorStop(1, '#0c0806');
      ctx.fillStyle = ig; ctx.beginPath(); ctx.arc(ix, iy, ir, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#050304'; ctx.beginPath(); ctx.arc(ix, iy, ir * (kind === 'lidless' ? 0.28 : 0.42), 0, Math.PI * 2); ctx.fill();
    }
    // the wet highlight
    ctx.fillStyle = 'rgba(255,250,240,0.95)';
    ctx.fillRect(ix - ir * 0.55, iy - ir * 0.6, ir * 0.38, ir * 0.38);
    // upper-lid shadow on the eyeball
    if (kind !== 'lidless') {
      const sg = ctx.createLinearGradient(0, cy - eh * 1.2, 0, cy + 0.1);
      sg.addColorStop(0, 'rgba(20,6,6,0.75)'); sg.addColorStop(1, 'rgba(20,6,6,0)');
      ctx.fillStyle = sg; ctx.fillRect(cx - ew - 0.5, cy - eh * 2, ew * 2 + 1, eh * 2.1);
    }
    // lids
    let open = 1 - clamp(st.blinkK || 0, 0, 1);
    if (T.droop && T.droop[side]) open *= 1 - T.droop[side];
    if (st.twitch && T.twitchSide === side) open *= 1 - st.twitch;
    if (kind !== 'lidless' && open < 0.999) {
      const lc = spr.colorAt(cx, cy - eh * 1.8);
      const lidY = cy - eh * 1.3 + (1 - open) * eh * 2.35;
      ctx.fillStyle = `rgb(${lc[0] * 0.92 | 0},${lc[1] * 0.88 | 0},${lc[2] * 0.88 | 0})`;
      ctx.beginPath();
      ctx.moveTo(cx - ew - 0.5, cy - eh * 2.5);
      ctx.lineTo(cx + ew + 0.5, cy - eh * 2.5);
      ctx.lineTo(cx + ew + 0.5, cy);
      ctx.quadraticCurveTo(cx, lidY + eh * (open < 0.15 ? 0.2 : 0.6), cx - ew - 0.5, cy);
      ctx.closePath(); ctx.fill();
      // lash line on the lid edge
      ctx.strokeStyle = 'rgba(16,6,6,0.9)'; ctx.lineWidth = 0.24;
      ctx.beginPath(); ctx.moveTo(cx - ew, cy); ctx.quadraticCurveTo(cx, lidY + eh * (open < 0.15 ? 0.2 : 0.6), cx + ew, cy); ctx.stroke();
    } else if (kind !== 'lidless') {
      ctx.strokeStyle = 'rgba(16,6,6,0.85)'; ctx.lineWidth = 0.22;
      ctx.beginPath(); ctx.moveTo(cx - ew, cy); ctx.quadraticCurveTo(cx - ew * 0.2, cy - eh * 2.3, cx + ew, cy - eh * 0.1); ctx.stroke();
    }
    ctx.restore();
    if (kind === 'lidless') {
      // raw red rim where the lids burned away
      ctx.strokeStyle = 'rgba(150,30,26,0.85)'; ctx.lineWidth = 0.35;
      ctx.save(); ctx.translate(cx, cy); ctx.scale(-side, 1); ctx.translate(-cx, -cy); eyePath(ctx, cx, cy, ew, eh); ctx.restore();
      ctx.stroke();
    } else {
      // wet lower waterline
      ctx.strokeStyle = 'rgba(200,120,110,0.45)'; ctx.lineWidth = 0.14;
      ctx.beginPath(); ctx.moveTo(cx - ew * 0.8, cy + eh * 0.25); ctx.quadraticCurveTo(cx, cy + eh * 0.95, cx + ew * 0.85, cy + eh * 0.05); ctx.stroke();
    }
  }
}

// ---------------------------------------------------------------- live mouth
function drawMouth(ctx, T, yaw, st, spr) {
  const open = clamp(Math.max(st.mouth || 0, T.idleMouth + Math.sin((st.t || 0) * 1.6 + 1) * T.idleMouth * 0.3), 0, 1);
  if (open < 0.04) return;
  const p = projectFace(T, 0, T.mouthY, yaw);
  const mw = T.mouthW * 0.82 * p.fore, mh = open * 1.5;
  const cx = p.x, cy = p.y + 0.1;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx - mw, cy);
  ctx.quadraticCurveTo(cx, cy - mh * 0.35 - 0.1, cx + mw, cy);
  ctx.quadraticCurveTo(cx, cy + mh, cx - mw, cy);
  ctx.closePath();
  ctx.fillStyle = '#1a0606'; ctx.fill();
  ctx.clip();
  // tongue in the dark
  ctx.fillStyle = 'rgba(120,40,40,0.8)';
  ctx.beginPath(); ctx.ellipse(cx, cy + mh * 0.85, mw * 0.6, mh * 0.35, 0, 0, Math.PI * 2); ctx.fill();
  // teeth along the top
  const tc = T.toothColor, n = 8;
  for (let i = 0; i < n; i++) {
    const tx = cx - mw + (i + 0.5) * (2 * mw / n);
    if (T.teeth === 'gaps' && (i === 2 || i === 5)) continue;
    if (T.teeth === 'missing' && (i === 1 || i === 3 || i === 4 || i === 6)) continue;
    const rot = T.teeth === 'rotten' && (i % 3 === 1) ? 0.45 : 1;
    const len = (T.teeth === 'long' ? 0.95 : 0.55) * (1 - Math.abs(i - (n - 1) / 2) / n);
    ctx.fillStyle = `rgb(${tc[0] * rot | 0},${tc[1] * rot * 0.95 | 0},${tc[2] * rot * 0.85 | 0})`;
    ctx.fillRect(tx - mw / n * 0.85, cy - 0.3, (2 * mw / n) * 0.85, len + 0.3);
  }
  ctx.restore();
}

// ---------------------------------------------------------------- roster
// Each character's grotesque particulars. `mod` edits the surface sample at
// frontal coords (x, y); o.front fades it out round the side of the head.
const R = (x) => hash2(Math.floor(x * 1000), 7, 3);

export const FACE_TRAITS = {
  // Cracked porcelain powder over sunken, starved features; lipstick bled
  // into every crease; a weeping sore she keeps powdering over.
  widow: {
    skinHex: '#e4d6cc', socket: 2.7, hollow: 1.1, cheekbone: 1.1, temple: 1, jawW: 5.4, cheekW: 7.2, chinY: 10.8, chinRound: 1.6,
    mottle: 0.05, pores: 0.4, flush: 0.0, lip: [70, 8, 16], lipU: 0.35, lipL: 0.45, mouthW: 2,
    eyeH: 0.75, bags: 0.5, sclera: [190, 176, 150], bloodshot: 0.35, iris: '#140c0c', browStyle: 'thin', sss: 0.3,
    mod(x, y, s, c, o) {
      if (o.front <= 0) return;
      const f = o.front;
      // powder: flat and chalky
      s.spec = 0.02;
      // crazing: a net of fine cracks with raw skin showing through
      const cr = ridges(x + 3, y, 1.25, 41, 0.03) + ridges(x, y + 7, 2.6, 43, 0.025) * 0.6;
      if (cr > 0) { mixc(c, [130, 70, 64], clamp(cr, 0, 1) * 0.8 * f); s.h -= 0.12 * cr * f; }
      // sockets bruised grey-violet
      const so = gauss(Math.abs(x), y, 3.2, -0.9, 2.4, 1.8);
      mixc(c, [70, 52, 70], so * 0.55 * f);
      // lipstick bleeding into lines around the mouth
      const ax = Math.abs(x);
      if (ax < 3 && y > 4.2 && y < 7.4) {
        const feather = ridges(x * 3, y * 0.6, 2.2, 47, 0.08) * gauss(x, y, 0, 5.7, 2.6, 1.1);
        mixc(c, [90, 10, 20], clamp(feather * 1.6, 0, 0.8) * f);
      }
      // a smear dragged from the corner down the chin
      const sd = segDist(x, y, 1.9, 5.8, 3.2, 8.4);
      if (sd < 0.6) mixc(c, [80, 8, 18], (1 - sd / 0.6) * 0.75 * f);
      // weeping sore on her left cheek (screen left)
      const so2 = Math.hypot(x + 4.4, y - 3.6);
      if (so2 < 1.2) {
        const k = 1 - so2 / 1.2;
        mixc(c, so2 < 0.55 ? [150, 30, 30] : [190, 160, 90], k * 0.95 * f);
        s.h += (so2 < 0.55 ? 0.15 : 0.3) * k * f; s.spec = 0.5 * k; s.gloss = 40;
      }
      const drip = segDist(x, y, -4.4, 4.2, -4.6, 6.2);
      if (drip < 0.18) { mixc(c, [170, 150, 80], 0.6 * f); s.spec = 0.6; s.gloss = 50; }
    },
  },
  // Bloated, pocked and greasy; tiny eyes sunk in fat; a ruined purple
  // nose; a cleft scar; cauliflower ears; somebody else's blood.
  butcher: {
    rx: 9.2, cheekW: 9.6, jawW: 9.6, chinY: 12.4, crownY: -12, chinRound: 2.4,
    eyeW: 1.15, eyeH: 0.5, eyeY: -1.2, socket: 1.6, brow: 1.4, bags: 0.8, cheekbone: 0.2, hollow: -0.4, jowl: 1.4, fold: 0.7,
    noseTip: 2.3, noseW: 1.5, bridge: 0.7, noseLen: 1.05, lipU: 0.75, lipL: 1.0, mouthW: 2.5, mouthY: 6.1, chin: 0.5,
    mottle: 0.22, pores: 2.2, flush: 0.3, oil: 0.32, sss: 0.5, sclera: [200, 170, 150], bloodshot: 0.5, iris: '#2a3a2c',
    ear: { out: 0.2, scale: 1.05 }, teeth: 'rotten', toothColor: [170, 140, 90], idleMouth: 0.18,
    mod(x, y, s, c, o) {
      const f = o.front, ax = Math.abs(x);
      s.spec = Math.max(s.spec, 0.2); s.gloss = 28;           // grease everywhere
      // pockmarks: little craters with dark floors
      const sp = spots(x, y, 1.4, 61, 0.7);
      if (sp.d < 0.32) { const k = 1 - sp.d / 0.32; s.h -= 0.16 * k; mulc(c, 1 - 0.25 * k); }
      if (f <= 0) return;
      // rhinophyma: lumpy, veined, purple nose
      const tipY = -1.2 + 4.1 * 1.05;
      const nose = gauss(x, y, 0, tipY - 0.2, 2.1, 1.8);
      if (nose > 0.05) {
        mixc(c, [125, 45, 60], nose * 0.8 * f);
        s.h += (fbm(x * 2, y * 2, 63, 3) - 0.4) * 0.6 * nose * f;
        const v = ridges(x, y, 3, 65, 0.06);
        if (v) mixc(c, [150, 20, 40], v * nose * 0.8 * f);
      }
      // stubble over the jowls and lip
      const beardZone = sm((y - 3.4) / 1.2) * (1 - gauss(x, y, 0, 6.1, 2.6, 0.6)) * (1 - nose);
      if (beardZone > 0) {
        const st = hash2(Math.floor(x * 9 + 300), Math.floor(y * 9 + 300), 66);
        if (st > 0.55) { mulc(c, 1 - 0.45 * beardZone * f); }
        mixc(c, [80, 60, 50], 0.2 * beardZone * f);
      }
      // cleft-lip scar running up to the nostril
      const cl = segDist(x, y, 0.55, 5.9, 0.75, 4.4);
      if (cl < 0.3) { const k = 1 - cl / 0.3; mixc(c, [205, 150, 140], k * 0.9 * f); s.h += 0.15 * k * f - (cl < 0.12 && y > 5.6 ? 0.4 : 0); s.spec = 0.4 * k + s.spec; }
      // old knife scar through the left brow
      const sc = segDist(x, y, -4.8, -4.6, -2.2, 1.2);
      if (sc < 0.3) { const k = 1 - sc / 0.3; mixc(c, [210, 150, 140], k * 0.9 * f); s.h -= 0.2 * k * f; }
      // blood spatter (dried dark, a few fresh)
      const bl = spots(x + 20, y, 0.7, 67, 0.12);
      const br = 0.12 + bl.id * 0.3;
      if (bl.d < br && (ax > 2 || y < -2)) { mixc(c, bl.id > 0.6 ? [120, 10, 10] : [60, 8, 8], 0.9 * f); s.spec = 0.5; s.gloss = 40; s.h += 0.05; }
    },
    modEar(ex, ey, s, c) {
      // cauliflower: lumps where the rim was
      s.h += (fbm(ex * 3, ey * 3, 69, 3) - 0.5) * 1.1;
      mixc(c, [160, 90, 90], 0.3);
    },
  },
  // Gaunt to the bone. The bridge of the nose has rotted in; liver spots,
  // receding gums and long yellow teeth he cannot close his lips over.
  gent: {
    skinHex: '#d2b08a', rx: 7.7, cheekW: 6.6, jawW: 5.5, chinY: 11.2, chinRound: 1.8,
    socket: 2.1, cheekbone: 1.5, hollow: 1.5, temple: 1.2, bags: 0.6, fold: 0.6,
    bridge: -0.5, noseTip: 0.9, noseW: 1.25, noseLen: 0.9, lipU: 0.15, lipL: 0.25, mouthW: 2.2, chin: 1.1,
    mottle: 0.2, pores: 0.8, flush: 0.05, sclera: [205, 185, 140], bloodshot: 0.25, iris: '#5a6a70',
    teeth: 'long', toothColor: [200, 170, 90], eyes: { 1: 'bloodshot' },
    mod(x, y, s, c, o) {
      const f = o.front;
      // liver spots on the brow, temples and the backs of the cheeks
      const sp = spots(x, y + 30, 0.75, 71, 0.5);
      const r = 0.25 + sp.id * 0.55;
      if (sp.d < r && y < 4) mixc(c, [120, 80, 40], (1 - sp.d / r) * 0.65);
      if (f <= 0) return;
      // collapsed saddle nose: a dent at the bridge, flared open nostrils
      const dent = gauss(x, y, 0, 0.4, 1.2, 1.2);
      mixc(c, [120, 70, 60], dent * 0.4 * f);
      const nost = gauss(Math.abs(x), y, 0.8, 2.75, 0.45, 0.35);
      mulc(c, 1 - clamp(nost * 1.4, 0, 0.8) * f); s.h -= nost * 0.4 * f;
      // teeth bared past shrunken gums
      const ax = Math.abs(x);
      if (ax < 1.95 && y > 5.05 && y < 6.6) {
        const gum = y < 5.4;
        const tooth = Math.floor((x + 2) * 2.3);
        const gap = Math.abs(((x + 2) * 2.3) % 1 - 0.5) > 0.42;
        const yel = 0.75 + hash2(tooth, 1, 72) * 0.35;
        const k = sm((1.95 - ax) / 0.3) * f;
        if (gum) mixc(c, [120, 50, 50], k);
        else mixc(c, gap ? [40, 22, 14] : [200 * yel, 165 * yel, 85 * yel], k);
        s.spec = gum ? 0.3 : 0.25; s.gloss = 30; s.h += (gap ? -0.1 : 0.15) * k; s.sss = 0.1;
      }
      // deep vertical creases in the hollow cheeks
      const cr = Math.exp(-(((ax - 5) / 0.25) ** 2)) * gauss(ax, y, 5, 5, 1, 2.2);
      s.h -= cr * 0.35 * f;
    },
  },
  // Sun-cured leather, every crease cut deep. One eye swollen shut and
  // black; weeping sores at the jaw; a matted beard; most teeth gone.
  drifter: {
    skinHex: '#a87a58', cheekW: 7.6, jawW: 6.8, socket: 1.7, cheekbone: 0.9, hollow: 0.5, fold: 0.8, bags: 0.6,
    mottle: 0.25, pores: 1.8, flush: 0.12, sss: 0.4, sclera: [190, 160, 120], bloodshot: 0.45, iris: '#3a2814',
    eyes: { '-1': 'shut' }, teeth: 'missing', toothColor: [150, 120, 70], idleMouth: 0.12, noseTip: 1.2, crook: -0.3,
    mod(x, y, s, c, o) {
      const f = o.front, ax = Math.abs(x);
      // weathered creases: forehead, crow's feet, cheeks
      const fw = Math.sin(y * 4.1 + Math.sin(x * 0.6) * 1.2) ;
      if (y < -4.6 && y > -9) { s.h -= Math.max(0, fw - 0.6) * 0.5 * f; mulc(c, 1 - Math.max(0, fw - 0.6) * 0.4 * f); }
      const cfa = Math.atan2(y + 1, ax - 5.2), cfd = Math.hypot(ax - 5.2, y + 1);
      if (cfd < 2.2 && ax > 4.6) { const l = Math.max(0, Math.sin(cfa * 9) - 0.75); s.h -= l * 0.6 * f; mulc(c, 1 - l * 0.6 * f); }
      const lc = ridges(x, y, 1.6, 81, 0.04);
      if (lc && y > 0) { s.h -= 0.18 * lc * f; mulc(c, 1 - 0.25 * lc * f); }
      if (f <= 0) return;
      // the swollen eye: purple-black bulge, yellow at the edges
      const sw = gauss(x, y, -3.2, -1, 2.4, 1.9);
      s.h += sw * 1.6 * f;
      mixc(c, [60, 26, 50], clamp(sw * 1.3, 0, 0.9) * f);
      const ring = gauss(x, y, -3.4, -0.6, 3.6, 2.8) - sw;
      if (ring > 0) mixc(c, [150, 140, 60], ring * 0.5 * f);
      if (sw > 0.25) { s.spec = 0.35; s.gloss = 30; }
      // weeping sores along the jaw
      for (const [sx, sy, r] of [[4.6, 6.4, 0.75], [3.2, 8.4, 0.5], [-5.3, 5.2, 0.55]]) {
        const d = Math.hypot(x - sx, y - sy);
        if (d < r) { const k = 1 - d / r; mixc(c, d < r * 0.5 ? [160, 40, 30] : [190, 170, 100], k * f); s.h += 0.2 * k; s.spec = 0.6; s.gloss = 45; }
      }
      // matted beard: clumped, grey-shot, covering the jaw
      const bz = sm((y - 3.6) / 1.4) * (1 - gauss(x, y, 0, 5.65, 2.3, 0.55) * 0.9) * (1 - gauss(x, y, 0, 3.4, 1.4, 1));
      if (bz > 0.02) {
        const clump = fbm(x * 1.6, y * 0.9, 83, 3), str = vnoise(x * 7, y * 1.5, 84);
        const bc = [55 + clump * 30, 40 + clump * 20, 30 + clump * 14];
        if (hash2(Math.floor(x * 6), Math.floor(y * 3), 85) > 0.82) { bc[0] = 130; bc[1] = 124; bc[2] = 115; }
        mixc(c, bc, clamp(bz * (0.7 + 0.5 * str), 0, 1) * f);
        s.h += bz * (0.5 + clump * 0.6 + str * 0.15) * f; s.sss = 0.05; s.spec = 0.08;
      }
    },
  },
  // A nose broken sideways and taped, a black eye, a split lip that won't
  // stop bleeding, the cold sweat of a man who owes.
  debtor: {
    skinHex: '#c8b49c', cheekW: 7.2, jawW: 5.9, socket: 1.6, bags: 0.9, hollow: 0.6, crook: 1.3, noseTip: 1.3, noseW: 1.15,
    mottle: 0.14, pores: 1, flush: 0.05, oil: 0.4, sss: 0.55, sclera: [200, 180, 170], bloodshot: 0.85, iris: '#4a3a2a',
    browStyle: 'worried', idleMouth: 0.08, teeth: 'plain', toothColor: [190, 175, 130],
    mod(x, y, s, c, o) {
      const f = o.front;
      // clammy: everything glistens, cold beads of sweat
      s.spec = Math.max(s.spec, 0.32); s.gloss = 36;
      mixc(c, [170, 180, 150], 0.08);
      const dr = spots(x, y, 1.1, 91, 0.45);
      if (dr.d < 0.22 && y < 3) { const k = 1 - dr.d / 0.22; s.h += 0.25 * k; s.spec = 0.9; s.gloss = 60; mixc(c, [220, 220, 220], 0.2 * k); }
      if (f <= 0) return;
      // black eye (screen right), plum to yellow-green
      const be = gauss(x, y, 3.3, -0.6, 2.3, 1.8);
      mixc(c, [60, 30, 60], clamp(be * 1.2, 0, 0.85) * f);
      const bo = gauss(x, y, 3.4, -0.2, 3.4, 2.7) - be;
      if (bo > 0) mixc(c, [140, 140, 70], bo * 0.6 * f);
      s.h += be * 0.5 * f;
      // swollen, bruised nose with a strip of tape across the bridge
      const nb = gauss(x - 0.5, y, 0, 1.6, 1.6, 2.2);
      mixc(c, [140, 60, 70], nb * 0.45 * f);
      const ty = 0.55 + x * 0.12;
      if (Math.abs(y - ty) < 0.55 && Math.abs(x - 0.3) < 2.6) {
        const k = sm((0.55 - Math.abs(y - ty)) / 0.12) * sm((2.6 - Math.abs(x - 0.3)) / 0.2);
        mixc(c, [215, 205, 185], k * f); s.flat = 0.15 * k; s.spec = 0.05; s.h += 0.12 * k;
        if (Math.abs(y - ty) > 0.4) mulc(c, 1 - 0.2 * k);
        const blood = gauss(x, y, 0.6, ty, 0.5, 0.3);
        mixc(c, [120, 20, 18], blood * 0.8 * k);
      }
      // split lower lip, blood dried down the chin
      const sl = Math.hypot(x - 0.8, y - 6.2);
      if (sl < 0.5) { const k = 1 - sl / 0.5; mixc(c, [110, 10, 12], k * f); s.spec = 0.7; s.gloss = 50; s.h -= 0.15 * k; }
      const trail = segDist(x, y, 0.8, 6.4, 1.0, 9.6);
      if (trail < 0.16 + (y - 6.4) * 0.02) mixc(c, [90, 12, 12], 0.75 * f);
    },
  },
  // Skin like wet paper, veins blue beneath it; one eye milk-white; the
  // corners of her mouth sewn with black thread; a hairy mole.
  saint: {
    skinHex: '#dcccc2', cheekW: 7.2, jawW: 5.8, socket: 1.9, hollow: 0.9, cheekbone: 0.9, bags: 0.7, fold: 0.9, temple: 0.9,
    lipU: 0.25, lipL: 0.3, mottle: 0.1, pores: 0.7, flush: 0.02, sss: 1.0, sclera: [200, 196, 186], bloodshot: 0.1, iris: '#4c5a64',
    eyes: { '-1': 'cataract' }, droop: { '-1': 0.25 }, lip: [150, 110, 110],
    mod(x, y, s, c, o) {
      const f = o.front, ax = Math.abs(x);
      // translucent: blue veins branching under temples, brow and jaw
      const v = ridges(x, y, 0.9, 101, 0.045) * (gauss(ax, y, 6, -3, 2.5, 4) + gauss(x, y, 0, -7, 4, 2) + gauss(ax, y, 5, 6, 2, 3));
      if (v > 0) { mixc(c, [110, 130, 170], clamp(v, 0, 1) * 0.6); s.h += 0.05 * v; }
      if (f <= 0) return;
      // deep wrinkles: forehead lines, crow's feet, lip pleats
      if (y < -4.4 && y > -9.4) { const w = Math.max(0, Math.sin(y * 3.6 + x * 0.1) - 0.55); s.h -= w * 0.5 * f; mulc(c, 1 - w * 0.35 * f); }
      const cfa = Math.atan2(y + 1, ax - 5), cfd = Math.hypot(ax - 5, y + 1);
      if (cfd < 2 && ax > 4.5) { const l = Math.max(0, Math.sin(cfa * 10) - 0.7); s.h -= l * 0.5 * f; }
      if (ax < 2.4 && Math.abs(y - 5.7) < 1.4) { const p = Math.max(0, Math.sin(x * 9) - 0.6) * gauss(x, y, 0, 5.7, 2.4, 1.2); s.h -= p * 0.45 * f; mulc(c, 1 - p * 0.3 * f); }
      // stitched mouth corners: puckered, irritated, black thread
      for (const sd of [-1, 1]) {
        const sx = sd * 2.1, d = segDist(x, y, sx, 5.65, sx + sd * 1.7, 5.4);
        if (d < 0.75) {
          const k = 1 - d / 0.75;
          mixc(c, [170, 90, 90], k * 0.55 * f);
          s.h -= Math.max(0, Math.sin((x - sx) * sd * 9)) * 0.15 * k;
          // the thread: short crossing strokes
          const t = (x - sx) * sd;
          if (t > 0 && t < 1.7) {
            const ph = (t * 3.2) % 1;
            const crossY = 5.65 - 0.25 * t / 1.7 + (ph - 0.5) * 0.9 * (Math.floor(t * 3.2) % 2 ? 1 : -1);
            if (Math.abs(y - crossY) < 0.12) { mixc(c, [20, 14, 16], 0.95 * f); s.h += 0.1; s.spec = 0.3; }
          }
        }
      }
      // hairy mole on the chin
      const md = Math.hypot(x + 1.9, y - 8.2);
      if (md < 0.55) { const k = 1 - md / 0.55; mixc(c, [90, 60, 40], k * f); s.h += 0.35 * k; }
      for (const [hx2, hy2] of [[-2.3, 7.4], [-1.6, 7.5], [-2.1, 7.3]]) {
        if (segDist(x, y, -1.9, 8.1, hx2, hy2) < 0.06) mixc(c, [30, 20, 14], 0.9);
      }
    },
  },
  // Pustules ripe and burst, a shiny pink burn down one side of his face,
  // jug ears, rotten gapped teeth, an eye that won't stop twitching.
  kid: {
    skinHex: '#e0bc9c', rx: 7.6, cheekW: 7.2, jawW: 5.7, chinY: 9.9, socket: 1.2, cheekbone: 0.3, hollow: 0.1,
    mottle: 0.15, pores: 1.4, flush: 0.25, oil: 0.3, sss: 0.75, sclera: [205, 195, 180], bloodshot: 0.3, iris: '#5a4a2a',
    ear: { out: 1.9, scale: 1.3 }, teeth: 'gaps', toothColor: [160, 130, 70], idleMouth: 0.14, twitchSide: 1,
    mod(x, y, s, c, o) {
      const f = o.front;
      if (f <= 0) return;
      // burn scar: shiny, tight, pink, ridged at the edges (screen right side)
      const bm = fbm(x * 0.45, y * 0.45, 111, 3) + (x - 2.5) * 0.09 - Math.abs(y - 4) * 0.025;
      const burn = sm((bm - 0.62) / 0.06);
      if (burn > 0) {
        mixc(c, [215, 135, 135], burn * f);
        s.spec = 0.55 * burn; s.gloss = 45; s.sss = 0.9;
        s.h += (vnoise(x * 2.2, y * 2.2, 113) - 0.5) * 0.35 * burn;
        s.h += Math.exp(-(((bm - 0.62) / 0.03) ** 2)) * 0.25;
      }
      // acne: red mounds, some with yellow heads
      if (burn < 0.5) {
        const p = spots(x, y, 1.3, 115, 0.55);
        const r = 0.22 + p.id * 0.35;
        if (p.d < r * 1.8) {
          const k = 1 - p.d / (r * 1.8);
          mixc(c, [190, 70, 60], k * 0.8 * f);
          if (p.d < r) s.h += (1 - p.d / r) * (0.25 + p.id * 0.3);
          if (p.id > 0.55 && p.d < r * 0.45) { mixc(c, [230, 210, 120], 0.9 * f); s.spec = 0.5; s.gloss = 40; }
        }
      }
      // freckles under it all
      const fr = spots(x, y, 2.2, 117, 0.5);
      if (fr.d < 0.12 && y > -3 && y < 4) mixc(c, [140, 80, 50], 0.5 * f);
    },
  },
  // Half a porcelain mask. Under the other half: burned, melted flesh, a
  // lidless eye, and a hole in the cheek where his teeth show through.
  masque: {
    skinHex: '#c9a89a', socket: 1.5, mottle: 0.12, sss: 0.6, sclera: [210, 190, 180], bloodshot: 0.7, iris: '#1a1414',
    eyes: { '-1': 'lidless', 1: 'hole' }, browStyle: 'none', noHairFront: false,
    mod(x, y, s, c, o) {
      const f = o.front;
      if (x > -0.2 && o.front > 0.05) {
        // the mask: smooth glazed porcelain, a hairline crack, a painted tear
        const k = sm((x + 0.2) / 0.25);
        const base = [236, 230, 218];
        mixc(c, base, k);
        s.h += 0.45 * k; s.spec = 0.6 * k + s.spec * (1 - k); s.gloss = 60; s.sss = 0.05; s.flat = 0;
        // undo the pore texture under the glaze
        const cr = segDist(x, y, 4.8, -8.5, 4, -5) < 0.08 || segDist(x, y, 4, -5, 5.8, -3) < 0.08 || segDist(x, y, 5.8, -3, 5, 1) < 0.07;
        if (cr) mixc(c, [60, 50, 50], 0.9 * k);
        if (segDist(x, y, 3.2, 0, 3.0, 3.6) < 0.16) mixc(c, [150, 10, 14], 0.9 * k);
        if (y > 5 && y < 6.2 && x < 2.2) mixc(c, [140, 20, 30], 0.6 * k * sm((6.2 - y) / 0.3)); // painted lips
        return;
      }
      if (f <= 0 && x > -1) return;
      // burned side: mottled raw pink, angry red, charred patches, melted drips
      const n = fbm(x * 0.9, y * 0.9, 121, 4);
      const melt = vnoise(x * 1.4, y * 0.25, 123);
      s.h += (n - 0.5) * 1.1 + (melt - 0.5) * 0.5;
      const raw = [190, 110, 100], angry = [150, 40, 36], char = [50, 26, 22], pus = [200, 180, 110];
      mixc(c, raw, 0.75);
      mixc(c, angry, clamp((n - 0.45) * 3, 0, 0.8));
      mixc(c, char, clamp((0.42 - n) * 4, 0, 0.85));
      if (hash2(Math.floor(x * 3), Math.floor(y * 3), 125) > 0.92) mixc(c, pus, 0.5);
      s.spec = 0.35 + (n > 0.55 ? 0.2 : 0); s.gloss = 34; s.sss = 0.8;
      // the hole in the cheek: raw edges, teeth and gum inside
      const hx = (x + 3.6) / 1.7, hy = (y - 5.3) / 1.05;
      const hr = Math.hypot(hx, hy);
      if (hr < 1.45) {
        if (hr < 1) {
          const tooth = Math.floor((x + 5.5) * 2.4), gap = Math.abs(((x + 5.5) * 2.4) % 1 - 0.5) > 0.4;
          const gum = y < 4.85 || y > 5.95;
          const col = gum ? [140, 40, 44] : gap ? [20, 6, 6] : [200 - hash2(tooth, 3, 1) * 50, 180 - hash2(tooth, 3, 1) * 60, 120];
          mixc(c, col, 0.95);
          s.h -= 0.8 * (1 - hr); s.spec = 0.4; s.gloss = 40;
        } else {
          mixc(c, [160, 40, 40], (1.45 - hr) / 0.45);
          s.h += 0.2;
        }
      }
    },
  },
};

// THE HOUSE. Built at player-head proportions, drawn 1.31x larger. A long
// gaunt skull with the skin shrunk onto it: temples caved in, cheekbones like
// knuckles, cheeks sucked hollow under them, deep sockets with only a
// pinprick of light far back in each. Thin oiled hair combed straight back
// over a mottled scalp, an old autopsy seam up the crown, and a mouth whose
// lips have withdrawn from the teeth so he is always grinning.
FACE_TRAITS.dealer = {
  skinHex: '#9c8e76', rx: 7.25, cheekW: 6.4, jawW: 5.1, chinY: 12.2, crownY: -13.8, chinRound: 1.55,
  eyeX: 3.05, eyeY: -2.2, eyeW: 1.7, eyeH: 0.9, socket: 3.9, brow: 1.55, browY: -4.6,
  noseLen: 1.25, noseTip: 0.55, noseW: 0.72, bridge: 1.55, crook: 0.25,
  cheekbone: 2.1, hollow: 2.6, temple: 2.2, fold: 1.25, bags: 0.7,
  lipU: -0.25, lipL: 0.05, mouthW: 2.9, mouthY: 5.0, chin: 1.5, jowl: -0.3,
  mottle: 0.2, pores: 1.1, flush: 0, oil: 0.3, sss: 0.3,
  hairline: -8.3, recede: 0.75, browStyle: 'thin', ear: { out: 0.05, scale: 1.12 },
  iris: '#9a9886', sclera: [178, 160, 118], bloodshot: 0.85, droop: { '-1': 0.38, 1: 0.3 },
  lip: [92, 66, 70],
  // the skull shows through the silhouette: caved temples, cheekbones that
  // stick out, cheeks sucked in under them, a hard angle at the jaw
  widthMod(y, w) {
    return -0.55 * gauss(0, y, 0, -5.2, 1, 1.6) + 0.35 * gauss(0, y, 0, 0.2, 1, 1.2)
      - 0.75 * gauss(0, y, 0, 4.6, 1, 1.3) + 0.35 * gauss(0, y, 0, 8.2, 1, 0.9);
  },
  mod(x, y, s, c, o) {
    const f = o.front, ax = Math.abs(x);
    // sallow, grey-green under the yellow, darker where the skin is thinnest
    mixc(c, [128, 132, 108], 0.16);
    mulc(c, 1 - 0.18 * gauss(ax, y, 6.2, -3.5, 1.6, 3.2) - 0.22 * gauss(ax, y, 4.5, 5.0, 1.6, 1.8) * f);
    // veins raised under the thin skin of the temples and skull
    const v = ridges(x, y, 0.8, 301, 0.05) * (gauss(ax, y, 6.4, -5, 2.4, 4) + gauss(x, y, 0, -11, 5, 2.5) * 0.7);
    if (v > 0) { s.h += 0.14 * v; mixc(c, [82, 92, 112], clamp(v, 0, 1) * 0.55); }
    // liver spots and a crust of grave mould at the hairline
    const sp = spots(x, y + 40, 0.7, 303, 0.45);
    if (sp.d < 0.22 + sp.id * 0.4 && y < 2.5) mixc(c, [104, 82, 52], 0.42 * sm((2.5 - y) / 2));
    // a long-healed gash across the brow into the hairline
    const gsh = segDist(x, y, -1.2, -6.2, 3.6, -9.4);
    if (gsh < 0.45) { const k = 1 - gsh / 0.45; s.h -= 0.3 * k * (gsh < 0.15 ? 1 : -0.6); mixc(c, [150, 110, 100], 0.5 * k); }
    if (f <= 0) return;
    // skin stretched tight and shiny over the cheekbones and the brow
    const tight = gauss(ax, y, 4.9, 0.8, 1.6, 0.9) + 0.6 * gauss(ax, y, 2.6, -4.8, 2, 0.8);
    s.spec = Math.max(s.spec, 0.38 * tight); if (tight > 0.3) s.gloss = 42;
    // cords of the jaw muscle standing out below the hollows
    s.h += 0.45 * Math.exp(-((segDist(ax, y, 5.6, 3.2, 4.6, 9.2) / 0.5) ** 2)) * f;
    // deep furrows in the forehead, crow's feet, creases cut down from the
    // nose to past the mouth corners
    if (y < -5.6 && y > -9.6) { const w = Math.max(0, Math.sin(y * 3.4 + Math.cos(x * 0.5)) - 0.6) * sm((7 - ax) / 2); s.h -= w * 0.45; mulc(c, 1 - w * 0.18); }
    for (let i = 0; i < 3; i++) {
      const d = segDist(ax, y, 5.0, -2.6 + i * 0.7, 6.4, -3.4 + i * 1.1);
      if (d < 0.14) { s.h -= 0.18; mulc(c, 0.8); }
    }
    // sockets: bruised soot-dark all round, wet at the bottom
    const so = gauss(ax, y, 3.1, -2.2, 2.4, 1.9);
    mixc(c, [40, 22, 22], clamp(so * 1.1, 0, 0.72));
    const wet = gauss(ax, y, 3.0, -0.9, 1.3, 0.35);
    if (wet > 0.3) { mixc(c, [110, 40, 40], (wet - 0.3) * 0.8); s.spec = 0.6; s.gloss = 50; }
    // receded lips: a grey-mauve rim pulled back from the teeth, cracked,
    // with deep creases where the grin pulls the cheeks up
    const my = this.mouthY;
    for (const sd of [-1, 1]) {
      const d = segDist(x, y, sd * 4.9, my + 0.2, sd * 6.0, my - 1.6);
      if (d < 0.5) { const k = 1 - d / 0.5; s.h -= 0.55 * k; mulc(c, 1 - 0.35 * k); }
    }
    const lipBand = Math.abs(ax / 5.1) < 1 ? Math.exp(-(((y - (my - 1.85 + (ax / 5.1) ** 2 * -1.1)) / 0.45) ** 2)) + Math.exp(-(((y - (my + 2.6 - (ax / 5.1) ** 2 * 1.5)) / 0.5) ** 2)) : 0;
    if (lipBand > 0.05) {
      mixc(c, [96, 64, 66], lipBand * 0.75);
      s.h += 0.25 * lipBand;
      if (hash2(Math.floor(x * 3.2), 0, 309) > 0.7) { mulc(c, 0.78); s.h -= 0.1; }   // vertical cracks
    }
    // a weeping sore at the corner of the mouth, dried run-off to the chin
    const sore = gauss(x, y, 4.6, my + 0.9, 0.6, 0.5);
    if (sore > 0.2) { mixc(c, [130, 48, 40], sore * 0.8); s.spec = 0.5; s.gloss = 45; s.h += 0.15 * sore; }
    const dr = segDist(x, y, 4.5, my + 1.4, 4.1, 10.2);
    if (dr < 0.22) mixc(c, [80, 34, 24], 0.55);
  },
  modEar(ex, ey, s, c) {
    // grey, not pink; a torn notch at the top of the rim
    mixc(c, [150, 138, 122], 0.5);
    if (ey < -0.6 && Math.abs(ex) > 0.55 && Math.abs(ex) < 0.95) { s.a *= 0.2; }
  },
};

FACE_TRAITS.dealer.modTop = (x, y, s, c, o) => {
  // thin hair oiled flat straight back: fine combed strands with the mottled
  // scalp showing between them, thinnest on top, greyer at the temples
  if (!hairCovers(o.T, o.phi, y)) return;
  const a = Math.abs(o.phi);
  s.h -= 0.3 * sm((-y - 9) / 2);                         // plastered flat on top
  const fine = vnoise(o.phi * 90, y * 0.3, 313);
  const top = 1 - sm((a - 0.15) / 0.8);
  const gap = sm((fine - (0.8 - 0.1 * top)) * 10);
  if (gap > 0) {
    const sk = o.T.skin;
    mixc(c, [sk[0] * 0.55, sk[1] * 0.5, sk[2] * 0.45], gap * 0.5);
  }
  // the comb lines: shine along the strands
  s.spec = 0.25 + 0.3 * vnoise(o.phi * 60, y * 0.04, 315); s.gloss = 40;
  if (a > 0.6 && a < 1.6 && y < -1) mixc(c, [104, 100, 94], 0.45 * sm((a - 0.6) / 0.3) * sm((-1 - y) / 2));
};
export const DEALER_LOOK = { skin: '#9c8e76', hair: { style: 'slick', color: '#1a1410' }, face: { brows: 'thin' } };

const ARTS = new Map();
export function headArtFor(id, look) {
  if (!ARTS.has(id)) ARTS.set(id, new HeadArt(trait(look, FACE_TRAITS[id] || {})));
  return ARTS.get(id);
}
export function makeHeadArt(look, over) { return new HeadArt(trait(look, over)); }
