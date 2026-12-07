// Detailed torsos and hands for the seated characters, rendered per pixel
// (relief.js) and cached once per character. Torso: shoulders, hanging upper
// arms, neck, garment with real folds, weave, seams, lapels, buttons, and the
// filth particular to each character. Hands: the back of a hand resting on
// the felt, knuckles, tendons, veins, nails, and each one's own damage.
import { renderRelief, drawRelief, gauss, segDist, hexRgb, lightFor } from './relief.js';
import { vnoise, fbm, hash2, clamp, lerp } from './noise.js';
import { spots, ridges } from './faces.js';

const sm = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const mixc = (c, rgb, t) => { c[0] += (rgb[0] - c[0]) * t; c[1] += (rgb[1] - c[1]) * t; c[2] += (rgb[2] - c[2]) * t; };
const mulc = (c, k) => { c[0] *= k; c[1] *= k; c[2] *= k; };
export const BUILD_W = { slim: 17, normal: 20, broad: 25 };
export const TORSO_SH = -40; // shoulder line the torso sprite is built for

// ---------------------------------------------------------------- torso
function torsoSampler(look, id) {
  const W = BUILD_W[look.build] || 20;
  const sh = TORSO_SH;
  const style = look.coat.style;
  const coat = hexRgb(look.coat.color), trim = hexRgb(look.coat.trim || look.coat.color);
  const shirt = hexRgb(look.shirt || '#c8bfae'), skin = hexRgb(look.skin);
  const armX = W - 3.2, armR = 4.4;
  const neckW = look.build === 'broad' ? 5.2 : id === 'gent' || id === 'saint' ? 3.2 : 3.8;
  const c = [0, 0, 0];
  const tweed = id === 'gent' || id === 'drifter';

  // the top edge of the body at x (shoulder line, sloping to the arms)
  const topAt = (ax) => {
    if (ax < neckW + 1) return sh - 4;
    if (ax < W - 6) return sh - 4 + (ax - neckW - 1) * 0.28;
    const k = (ax - (W - 6)) / 7.8;
    return sh - 4 + (W - 7 - neckW) * 0.28 + k * k * 9.5;
  };

  return (x, y, s) => {
    const ax = Math.abs(x), side = x < 0 ? -1 : 1;
    const set = () => { s.r = c[0]; s.g = c[1]; s.b = c[2]; };
    // ---- neck
    if (ax < neckW && y > sh - 15 && y < sh - 1) {
      s.a = sm((neckW - ax) * 2);
      s.h = Math.sqrt(1 - (ax / neckW) ** 2) * neckW * 0.9 + 2;
      c[0] = skin[0] * 0.86; c[1] = skin[1] * 0.8; c[2] = skin[2] * 0.8;
      // tendons and the adam's apple; shadow under the jaw
      s.h += 0.4 * gauss(ax, y, neckW * 0.55, sh - 7, 0.5, 4) + (look.build !== 'slim' || id === 'debtor' ? 0.6 * gauss(x, y, 0, sh - 8, 0.9, 1.1) : 0);
      mulc(c, 0.55 + 0.45 * sm((y - (sh - 14)) / 5));
      s.sss = 0.7; s.spec = 0.05;
      if (id === 'butcher') { const fold = Math.max(0, Math.sin((y - sh) * 1.6)); s.h -= fold * 0.5; mulc(c, 1 - fold * 0.25); s.spec = 0.25; }
      if (id === 'gent' || id === 'saint') { s.h += Math.max(0, Math.sin(x * 4)) * 0.12; const v = ridges(x, y, 1.2, 201, 0.05); if (v) mixc(c, [110, 120, 150], v * 0.4); }
      if (id === 'debtor') { s.spec = 0.4; s.gloss = 34; }
      if (id === 'masque' && x < 0) { mixc(c, [170, 80, 70], 0.6); s.h += (fbm(x, y, 203, 3) - 0.5) * 0.6; }
      set(); return;
    }
    // ---- body
    const top = topAt(ax);
    if (y < top || y > 7 || ax > W + 2.2) return;
    const edgeX = W + 0.6 + 1.1 * gauss(0, y, 0, sh + 8, 1, 9) - sm((y - (sh + 30)) / 14) * 0.8;
    if (ax > edgeX) return;
    s.a = sm((edgeX - ax) * 2) * sm((y - top) * 2.5);
    // base form: a broad cylinder, chest forward, arms hanging at the sides
    const tz = Math.sqrt(Math.max(0, 1 - (ax / (W + 2)) ** 2)) * W * 0.42;
    let h = tz + 0.8 * gauss(ax, y, W * 0.38, sh + 9, W * 0.3, 6);
    if (id === 'butcher') h += 2.2 * gauss(x, y, 0, sh + 32, W * 0.7, 12);
    const armD = Math.abs(ax - armX);
    const inArm = armD < armR && y > sh - 2;
    if (inArm) {
      // the hanging upper arm: round, a deltoid cap at the top, bending
      // away toward the elbow at the bottom (where the forearm comes forward)
      const cap = 1.4 * gauss(ax, y, armX, sh + 2.5, armR * 0.9, 3.5);
      const bend = sm((y - 1) / 6) * 2.2;
      h = Math.max(h, tz * 0.6 + Math.sqrt(1 - (armD / armR) ** 2) * armR * 0.9 + 1.2 + cap - bend);
    } else if (y > sh + 3) {
      // the crease where the arm meets the body: a dark gap that sells depth
      const gap = Math.max(0, 1 - Math.abs(armD - armR - 0.5) / 1.1) * (ax < armX ? 1 : 0.5);
      h -= gap * 1.8 * sm((y - (sh + 3)) / 4);
    }
    s.h = h;
    s.sss = 0.1; s.spec = 0.05; s.gloss = 12;

    // ---- garment
    let isSkin = false;
    const vHalf = (yy) => Math.max(0, 5 - (yy - (sh - 4)) * 0.3);  // shirt opening narrows downward
    if (style === 'suit' || style === 'tux' || style === 'coat' || style === 'jacket') {
      c[0] = coat[0]; c[1] = coat[1]; c[2] = coat[2];
      const vh = vHalf(y);
      const inV = !inArm && y < sh + 17 && ax < vh;
      if (inV) {
        c[0] = shirt[0]; c[1] = shirt[1]; c[2] = shirt[2];
        s.h -= 0.6;
        // shirt placket and buttons
        if (ax < 0.25) mulc(c, 0.82);
        if (Math.abs(x) < 0.4 && ((y - sh) % 4.5 + 4.5) % 4.5 < 0.7) { mulc(c, 0.9); s.spec = 0.4; s.gloss = 40; }
        s.sss = 0.2;
      } else if (!inArm) {
        // lapels: a raised band beside the opening with a crisp edge
        const lap = ax - vh;
        if (y < sh + 19 && lap >= 0 && lap < 3.6 - (y - sh) * 0.04) {
          const lapC = style === 'tux' ? [16, 14, 16] : trim;
          mixc(c, lapC, 0.85);
          s.h += 0.55 - lap * 0.05;
          if (style === 'tux') { s.spec = 0.5; s.gloss = 40; }
          if (lap < 0.25) mulc(c, 1.15);
        }
        // single-breasted front and buttons
        if (y > sh + 17 && ax < 0.3) { mulc(c, 0.6); s.h -= 0.3; }
        for (const by of [sh + 21, sh + 28]) {
          const bd = Math.hypot(x - 0.9, y - by);
          if (bd < 0.7) { const tc = style === 'tux' ? [20, 20, 22] : [trim[0] * 1.5, trim[1] * 1.4, trim[2] * 1.3]; mixc(c, tc, 1); s.h += 0.35 * (1 - bd / 0.7); s.spec = 0.6; s.gloss = 40; }
        }
        // pocket flaps and a breast pocket
        if (Math.abs(ax - W * 0.55) < 3 && Math.abs(y - (sh + 31)) < 0.25) { mulc(c, 0.6); s.h -= 0.2; }
        if (x < 0 && Math.abs(x + W * 0.5) < 2.4 && Math.abs(y - (sh + 10)) < 0.2) { mulc(c, 0.6); }
      }
      if (style === 'coat') {
        // high turned-up collar round the neck
        if (ax < neckW + 3 && y < sh + 2 && ax > neckW - 0.5) { mixc(c, [coat[0] * 0.85, coat[1] * 0.85, coat[2] * 0.85], 1); s.h += 1.6; }
      }
      if (tweed) {
        const tw = (hash2(Math.floor(x * 5), Math.floor(y * 5), 205) - 0.5) * 0.25 + (Math.sin(x * 9 + y * 9) > 0.6 ? 0.06 : 0);
        mulc(c, 1 + tw);
      }
      if (id === 'gent') { if (Math.abs(((x + 30) % 2.2) - 1.1) < 0.12) mixc(c, [120, 115, 110], 0.35); }
      if (style === 'tux') { s.spec = Math.max(s.spec, 0.08); }
    } else if (style === 'dress') {
      c[0] = coat[0]; c[1] = coat[1]; c[2] = coat[2];
      // high lace collar and lace down the bodice
      const lace = (ax < neckW + 2 && y < sh + 1) || (ax < 2.4 && y < sh + 22);
      if (lace) {
        const holes = hash2(Math.floor(x * 3.5), Math.floor(y * 3.5), 207) > 0.55 || ((x * 3.5 + y * 3.5) % 2 + 2) % 2 < 0.5;
        mixc(c, holes ? [coat[0] * 0.5, coat[1] * 0.5, coat[2] * 0.5] : [trim[0] * 2, trim[1] * 2, trim[2] * 2], 0.8);
        s.h += holes ? 0 : 0.2;
      }
      // pleats and darts
      s.h += Math.sin(x * 2.4) * 0.15 * sm((y - (sh + 14)) / 10);
      if (Math.abs(ax - 6) < 0.25 && y > sh + 4) { mulc(c, 0.7); s.h -= 0.2; }
      // a jet-bead satin sheen
      s.spec = 0.18; s.gloss = 26;
    } else if (style === 'apron') {
      // bare upper arms, stained undershirt, heavy canvas apron
      c[0] = shirt[0]; c[1] = shirt[1]; c[2] = shirt[2];
      if (inArm && y > sh + 6) {
        isSkin = true;
        c[0] = skin[0]; c[1] = skin[1]; c[2] = skin[2];
        s.sss = 0.6; s.spec = 0.18; s.gloss = 22;
        // forearm hair, a faded tattoo
        if (hash2(Math.floor(x * 8), Math.floor(y * 3), 209) > 0.7) mulc(c, 0.7);
        if (x < 0 && Math.hypot(x + armX, y - (sh + 14)) < 2.1) { const r = Math.hypot(x + armX, y - (sh + 14)); if (Math.abs(r - 1.5) < 0.3 || Math.abs(x + armX) < 0.25) mixc(c, [50, 60, 80], 0.6); }
      } else if (!inArm && ax < W - 5 && y > sh + 4) {
        c[0] = coat[0]; c[1] = coat[1]; c[2] = coat[2];
        s.h += 0.6;
        const can = (hash2(Math.floor(x * 4), Math.floor(y * 6), 211) - 0.5) * 0.15;
        mulc(c, 1 + can);
      }
      // straps
      if (Math.abs(ax - (W - 8.5)) < 1.3 && y < sh + 6) { c[0] = coat[0] * 0.85; c[1] = coat[1] * 0.85; c[2] = coat[2] * 0.85; s.h += 0.4; }
    } else if (style === 'shirt') {
      c[0] = shirt[0]; c[1] = shirt[1]; c[2] = shirt[2];
      // open collar showing a sweaty chest
      if (ax < vHalf(y) * 0.7 && y < sh + 6) { isSkin = true; c[0] = skin[0] * 0.9; c[1] = skin[1] * 0.85; c[2] = skin[2] * 0.85; s.sss = 0.6; s.spec = 0.4; s.gloss = 34; }
      if (!isSkin && Math.abs(ax - vHalf(y) * 0.7) < 1.4 && y < sh + 4) s.h += 0.5;
      // buttons down the placket
      if (Math.abs(x) < 0.35 && y > sh + 6 && ((y - sh) % 5 + 5) % 5 < 0.7) { s.spec = 0.5; s.h += 0.2; }
      // suspenders
      if (Math.abs(ax - 6) < 0.9 && !inArm) { c[0] = 60; c[1] = 30; c[2] = 28; s.h += 0.3; }
    }

    // ---- folds: from the armpits down across the chest, belly creases from sitting
    if (!isSkin) {
      const f1 = segDist(ax, y, W - 6, sh + 6, 3, sh + 30);
      const fold = Math.exp(-((f1 / 0.9) ** 2)) * (0.7 + 0.5 * vnoise(y * 0.3, side, 213));
      s.h -= fold * 0.55;
      const cn = vnoise(x * 0.22 + 4, y * 0.55, 215);
      const crease = Math.max(0, cn - 0.62) * 2.6 * sm((y - (sh + 22)) / 8) * (inArm ? 0.3 : 1);
      s.h -= crease * 0.7;
      // sleeves bunch in soft irregular rings toward the elbow
      const sleeve = inArm ? Math.max(0, vnoise(x * 0.35 + side * 7, y * 0.6, 219) - 0.58) * 2.4 * (0.4 + 0.6 * sm((y - (sh + 10)) / 16)) : 0;
      s.h -= sleeve * 0.9;
      // seams at the shoulders and arms
      if (Math.abs(armD - armR) < 0.2 && y > sh) { mulc(c, 0.72); s.h -= 0.15; }
      // weave
      const wv = ((Math.floor(x * 6) + Math.floor(y * 6)) & 1) ? 0.03 : -0.03;
      mulc(c, 1 + wv);
      // general grime, darker toward the edges and the bottom
      mulc(c, 0.9 + 0.2 * fbm(x * 0.15, y * 0.15, 217, 3) - 0.12 * sm((y - sh - 20) / 25));
    }

    // ---- each character's filth
    switch (id) {
      case 'butcher': {
        // blood: old brown-black soaked into the canvas, fresh red smears
        const bn = fbm(x * 0.25 + 3, y * 0.25, 221, 4);
        if (bn > 0.56) mixc(c, [55, 10, 8], clamp((bn - 0.56) * 6, 0, 0.9));
        const smear = segDist(x, y, -6, sh + 12, 4, sh + 26);
        if (smear < 1.4 && !inArm) { mixc(c, [130, 14, 12], (1 - smear / 1.4) * 0.85); s.spec = 0.45; s.gloss = 34; }
        const dp = spots(x, y, 0.35, 223, 0.18);
        if (dp.d < 0.3 + dp.id * 0.5 && !inArm) { mixc(c, [110, 12, 10], 0.85); s.spec = 0.4; }
        // drips running down
        for (const dx of [-8, -2.5, 5, 9.5]) { const dd = Math.abs(x - dx - Math.sin(y * 0.6) * 0.3); if (dd < 0.35 && y > sh + 14 && y < sh + 22 + Math.abs(dx) * 1.4) mixc(c, [95, 10, 10], 0.9); }
        break;
      }
      case 'widow': {
        // grave dust on the shoulders; a moth hole
        const dust = sm((sh + 8 - y) / 8) * fbm(x * 0.5, y * 0.5, 231, 3);
        mixc(c, [110, 100, 95], clamp(dust - 0.35, 0, 0.4));
        if (Math.hypot(x - 9, y - (sh + 20)) < 0.9) { mulc(c, 0.3); s.h -= 0.4; }
        break;
      }
      case 'gent': {
        // a wine stain like old blood down the shirt front
        const st = gauss(x, y, 0.8, sh + 8, 1.6, 4);
        if (st > 0.3) mixc(c, [90, 20, 26], (st - 0.3) * 1.1);
        break;
      }
      case 'drifter': {
        // rain-dark streaks, dried mud, frayed edges
        const rain = vnoise(x * 1.5, y * 0.12, 241);
        if (rain > 0.62) { mulc(c, 0.75); s.spec = 0.3; s.gloss = 30; }
        const mud = fbm(x * 0.2, y * 0.2 + 5, 243, 3) * sm((y - (sh + 26)) / 10);
        if (mud > 0.5) mixc(c, [70, 52, 34], 0.6);
        if (inArm && hash2(Math.floor(y * 2), side, 245) > 0.8 && armD > armR - 0.6) { s.a *= 0.3; }
        break;
      }
      case 'debtor': {
        // yellow sweat rings, blood dripped on the collar
        const pit = gauss(ax, y, armX - 4, sh + 10, 2.6, 4) + gauss(x, y, 0, sh + 14, 4, 4) * 0.6;
        if (pit > 0.25) mixc(c, [150, 130, 70], clamp((pit - 0.25) * 0.9, 0, 0.5));
        const dr = spots(x + 9, y, 0.9, 247, 0.25);
        if (dr.d < 0.35 && y < sh + 14 && ax < 7) mixc(c, [110, 14, 12], 0.85);
        break;
      }
      case 'saint': {
        // darned patches, threadbare elbows
        if (Math.abs(x - 7) < 2 && Math.abs(y - (sh + 26)) < 1.6) { mixc(c, [80, 60, 48], 0.8); if (Math.abs(Math.abs(x - 7) - 2) < 0.2 || Math.abs(Math.abs(y - (sh + 26)) - 1.6) < 0.2) mixc(c, [150, 140, 120], 0.6); }
        break;
      }
      case 'kid': {
        // worn shiny patches, cigarette burns
        const wr = gauss(ax, y, armX, sh + 20, 2, 4);
        if (wr > 0.4) { mixc(c, [coat[0] * 1.3, coat[1] * 1.2, coat[2] * 1.1], 0.3); s.spec = 0.2; }
        const b = spots(x + 4, y, 0.4, 249, 0.3);
        if (b.d < 0.35) { mixc(c, b.d < 0.18 ? [20, 12, 8] : [60, 40, 20], 0.9); }
        break;
      }
      case 'masque': {
        // immaculate, except the blood that runs from under the mask
        const run = Math.abs(x - 2.2 - Math.sin(y * 0.5) * 0.4);
        if (run < 0.4 && y < sh + 10 && !inArm) { mixc(c, [110, 8, 10], 0.9); s.spec = 0.5; s.gloss = 40; }
        break;
      }
      default: break;
    }
    set();
  };
}

const TORSO = new Map();
export function torsoSprite(id, look) {
  if (!TORSO.has(id)) {
    const W = BUILD_W[look.build] || 20;
    TORSO.set(id, renderRelief({ x0: -W - 3, y0: TORSO_SH - 16, x1: W + 3, y1: 8 }, 3, torsoSampler(look, id), { cavity: 0.5, cavityRadius: 1.5, shadowLen: 2 }));
  }
  return TORSO.get(id);
}

// ---------------------------------------------------------------- hands
// Back of a right hand lying on the felt, wrist at the top, fingers toward
// the viewer (foreshortened). side -1 draws a left hand.
function handSampler(look, id, side) {
  const skin = hexRgb(look.skin);
  const thick = id === 'butcher' ? 1.3 : id === 'gent' || id === 'saint' || id === 'widow' ? 0.85 : 1;
  const c = [0, 0, 0];
  const fingersX = [-1.65, -0.55, 0.55, 1.65].map((v) => v * thick);
  const len = [2.6, 3.1, 3.0, 2.4];
  const missing = id === 'debtor' && side === 1 ? [true, false, false, false] : [false, false, false, false];
  const gloved = id === 'masque' && side === 1;
  return (x0, y, s) => {
    const x = x0 * side; // mirror so the thumb is always on the inside
    const set = () => { s.r = c[0]; s.g = c[1]; s.b = c[2]; };
    let inside = false, h = 0, nail = 0, fing = -1, stump = 0;
    // back of the hand (metacarpals) as a rounded slab
    const bx = x / (2.35 * thick), by = (y + 0.9) / 2.1;
    const br = bx * bx + by * by * 0.8;
    if (br < 1) { inside = true; h = 1.3 * Math.sqrt(1 - br) + 0.4; }
    // fingers: capsules from the knuckles toward the viewer
    for (let i = 0; i < 4; i++) {
      const fx = fingersX[i] * (1 + (y - 0.6) * 0.04), L = missing[i] ? 0.7 : len[i];
      const d = segDist(x, y, fingersX[i], 0.5, fx, 0.5 + L);
      const r = 0.5 * thick * (1 - (y - 0.5) / 12);
      if (d < r) {
        const fh = Math.sqrt(1 - (d / r) ** 2) * r + 0.45 - Math.max(0, y - 0.5) * 0.05;
        if (fh > h) { h = fh; inside = true; fing = i; }
        if (!missing[i] && y > 0.5 + L - 0.75 * thick && d < r * 0.8) nail = 1;
        if (missing[i]) stump = 1;
      }
    }
    // thumb, on the inner side, lying along the felt
    const td = segDist(x, y, -2.1 * thick, -1.6, -2.9 * thick, 1.2);
    if (td < 0.62 * thick) { const th = Math.sqrt(1 - (td / (0.62 * thick)) ** 2) * 0.6 + 0.35; if (th > h) { h = th; inside = true; fing = 4; } if (y > 0.5 && td < 0.45 * thick) nail = 1; }
    // wrist
    if (Math.abs(x) < 2.1 * thick && y < -2 && y > -4.6) { inside = true; h = Math.max(h, 1.2 * Math.sqrt(1 - (x / (2.2 * thick)) ** 2) + 0.3); }
    if (!inside) return;
    s.a = 1; s.h = h;
    c[0] = skin[0]; c[1] = skin[1]; c[2] = skin[2];
    s.sss = 0.7; s.spec = 0.07; s.gloss = 18;
    // knuckles, tendons fanning to them, wrinkles over the joints
    s.h += 0.35 * fingersX.reduce((a, fx) => a + gauss(x, y, fx, 0.45, 0.45, 0.35), 0);
    s.h += 0.18 * fingersX.reduce((a, fx) => a + Math.exp(-((segDist(x, y, fx * 0.4, -2.6, fx, 0.3) / 0.22) ** 2)), 0);
    if (fing >= 0 && fing < 4) { const ky = 0.5 + len[fing] * 0.45; const wr = Math.exp(-(((y - ky) / 0.12) ** 2)); s.h -= wr * 0.15; mulc(c, 1 - wr * 0.25); }
    mulc(c, 1 - 0.18 * sm((y - 1.5) / 2)); // fingertips cooler, darker
    // veins over the back of the hand
    const vein = ridges(x, y, 0.9, 251 + side, 0.05) * sm((-y - 0.2) / 0.8);
    if (vein && id !== 'butcher') { s.h += 0.15 * vein; mixc(c, [110, 120, 150], vein * (id === 'saint' || id === 'gent' ? 0.5 : 0.25)); }
    if (nail) { mixc(c, [skin[0] * 1.1, skin[1] * 0.95, skin[2] * 0.95], 0.6); s.spec = 0.4; s.gloss = 40; }
    if (gloved) {
      c[0] = 222; c[1] = 216; c[2] = 204; s.spec = 0.1; s.sss = 0.1;
      if (Math.abs(x - 0.55) < 0.12 && y < -0.5 && y > -3.4) mulc(c, 0.75); // stitching
      if (Math.abs(x + 0.55) < 0.12 && y < -0.5 && y > -3.4) mulc(c, 0.75);
    }
    switch (id) {
      case 'butcher':
        if (hash2(Math.floor(x * 7), Math.floor(y * 3), 253) > 0.72 && y < 0.5) mulc(c, 0.65); // hair
        { const b = fbm(x * 0.8, y * 0.8, 255, 3); if (b > 0.5) { mixc(c, [110, 12, 10], clamp((b - 0.5) * 4, 0, 0.9)); s.spec = 0.4; } }
        if (nail) mixc(c, [60, 40, 30], 0.7);
        break;
      case 'gent':
        { const sp = spots(x, y, 0.9, 257, 0.5); if (sp.d < 0.3) mixc(c, [120, 80, 40], 0.6); }
        if (nail) { mixc(c, [190, 165, 90], 0.85); }
        break;
      case 'widow':
        if (nail) { c[0] = 20; c[1] = 12; c[2] = 14; s.spec = 0.6; }
        if (side === -1 && fing === 2 && Math.abs(y - 1.1) < 0.25) { c[0] = 190; c[1] = 160; c[2] = 80; s.spec = 0.8; s.gloss = 50; s.h += 0.2; } // ring
        break;
      case 'drifter':
        mixc(c, [70, 55, 40], clamp(fbm(x, y, 259, 3) - 0.35, 0, 0.5));
        if (nail) mixc(c, [40, 30, 20], 0.6);
        if (ridges(x, y, 1.8, 261, 0.04) && y > 0) mulc(c, 0.6);
        break;
      case 'debtor':
        if (stump) { c[0] = 210; c[1] = 200; c[2] = 180; s.spec = 0.05; s.flat = 0.1; mixc(c, [130, 20, 18], gauss(x, y, fingersX[0], 1.1, 0.4, 0.35)); }
        s.spec = Math.max(s.spec, 0.3);
        break;
      case 'saint':
        s.sss = 1; mixc(c, [200, 190, 200], 0.15);
        break;
      case 'kid':
        if (nail) mixc(c, [150, 90, 80], 0.5); // bitten down
        { const sc = spots(x, y, 1.2, 263, 0.3); if (sc.d < 0.22) mixc(c, [120, 40, 30], 0.8); }
        break;
      case 'masque':
        if (!gloved) { const n = fbm(x * 1.2, y * 1.2, 265, 3); mixc(c, [160, 60, 50], 0.6); mixc(c, [50, 26, 20], clamp((0.42 - n) * 4, 0, 0.8)); s.h += (n - 0.5) * 0.6; s.spec = 0.35; }
        break;
      default: break;
    }
    set();
  };
}

const HANDS = new Map();
export function handSprite(id, look, side) {
  const key = id + side;
  if (!HANDS.has(key)) HANDS.set(key, renderRelief({ x0: -3.6, y0: -4.6, x1: 3.6, y1: 4.2 }, 5, handSampler(look, id, side), { cavity: 0.5, cavityRadius: 0.5, shadowLen: 1 }));
  return HANDS.get(key);
}

export { drawRelief };

// ---------------------------------------------------------------- forearms
// A forearm lying forward onto the felt, built along +x from the elbow
// (origin) to the wrist (x = FOREARM_LEN), in sleeve or bare skin with each
// character's own damage. Baked with the lamp rotated into the arm's frame at
// quantized angles so the light stays above whatever way the arm points.
export const FOREARM_LEN = 16;
function forearmSampler(look, id, side) {
  const L = FOREARM_LEN;
  const style = look.coat.style;
  const bare = style === 'apron';
  const cloth = hexRgb(bare ? look.skin : style === 'shirt' ? (look.shirt || '#c8bfae') : look.coat.color);
  const cuffC = hexRgb(style === 'shirt' ? (look.shirt || '#c8bfae') : (look.shirt || '#c8bfae'));
  const skin = hexRgb(look.skin);
  const tweed = id === 'gent' || id === 'drifter';
  const thick = id === 'butcher' ? 1.3 : look.build === 'slim' ? 0.85 : 1;
  const c = [0, 0, 0];
  return (x, y0, s) => {
    const y = y0 * side;
    const t = clamp(x / L, 0, 1);
    let r = (3.4 - t * 0.9) * thick;
    if (!bare) r += 0.25 * Math.exp(-(((t - 0.86) / 0.04) ** 2)) - 0.2 * sm((t - 0.9) / 0.05);
    r += (vnoise(x * 0.5, y > 0 ? 1 : 5, 401) - 0.5) * 0.3;
    const d = segDist(x, y, 0, 0, L, 0);
    if (d > r) return;
    s.a = clamp((r - d) * 3, 0, 1);
    const cyl = Math.sqrt(Math.max(0, 1 - (d / r) ** 2));
    s.h = cyl * r;
    c[0] = cloth[0]; c[1] = cloth[1]; c[2] = cloth[2];
    if (bare) {
      // bare skin: hair, the butcher's blood dried to the elbow, veins
      s.sss = 0.5; s.spec = 0.1; s.gloss = 22;
      mulc(c, 0.86 + fbm(x * 0.5, y * 0.5, 403, 3) * 0.28);
      if (hash2(Math.floor(x * 4), Math.floor(y * 9), 405) > 0.8) mixc(c, [50, 30, 20], 0.55);
      const v = ridges(x * 0.6, y, 0.6, 407, 0.05);
      if (v) { s.h += 0.2 * v; mixc(c, [96, 90, 110], 0.35 * v); }
      const bl = fbm(x * 0.3, y * 0.3, 409, 3);
      if (bl > 0.5 + t * 0.15) mixc(c, [92, 14, 12], clamp((bl - 0.5) * 3, 0, 0.85));
      s.r = c[0]; s.g = c[1]; s.b = c[2];
      return;
    }
    // cloth: drag folds toward the elbow, weave or tweed, worn shine and grime
    s.h += (Math.sin(x * 0.8 + y * 0.6 + vnoise(x * 0.3, y * 0.3, 411) * 3) * 0.22 + Math.sin(x * 2.1 - y) * 0.1 * sm((0.4 - t) / 0.3)) * cyl;
    const g = fbm(x * 0.35, y * 0.35, 413, 4);
    mulc(c, 0.72 + g * 0.42);
    if (tweed) { if (((Math.floor(x * 3) + Math.floor(y * 3)) & 1) === 0) mulc(c, 1.12); if (hash2(Math.floor(x * 6), Math.floor(y * 6), 415) > 0.8) mulc(c, 0.8); }
    else if (((Math.floor(x * 5) + Math.floor(y * 5)) & 1) === 0) mulc(c, 1.04);
    s.sss = 0.1; s.spec = 0.05 + (style === 'tux' ? 0.12 : 0); s.gloss = 12;
    // elbow rubbed shiny, frayed at the cuff edge
    if (t < 0.2) { s.spec += 0.12 * (1 - t / 0.2); mulc(c, 1.06); }
    if (t > 0.9 && hash2(Math.floor(y * 6), 0, 417) > 0.6) { mixc(c, [cloth[0] * 0.6, cloth[1] * 0.6, cloth[2] * 0.6], 0.6); }
    // per character: the widow's lace, the saint's wax drips, the debtor's
    // torn sleeve, the drifter's patch, the gent's moth holes
    if (id === 'widow' && t > 0.8) { if ((Math.floor(x * 4) + Math.floor(y * 4)) % 3 === 0) mixc(c, [70, 64, 70], 0.4); }
    if (id === 'saint' && spots(x, y, 0.7, 419, 0.3).d < 0.25) { mixc(c, [220, 210, 180], 0.7); s.h += 0.2; s.spec = 0.4; s.gloss = 40; }
    if (id === 'debtor' && Math.abs(x - 7 - y * 0.6) < 0.25 && Math.abs(y) < r * 0.7) { mixc(c, [skin[0] * 0.8, skin[1] * 0.6, skin[2] * 0.6], 0.8); s.h -= 0.3; }
    if (id === 'drifter' && gauss(x, y, 6, 0.5, 2.2, 1.6) > 0.5) { mixc(c, [90, 80, 60], 0.6); if (Math.abs(gauss(x, y, 6, 0.5, 2.2, 1.6) - 0.52) < 0.03) mulc(c, 0.5); }
    if (id === 'gent' && spots(x, y, 1.1, 421, 0.25).d < 0.12) { mulc(c, 0.3); s.h -= 0.3; }
    // the shirt cuff peeking out at the wrist
    if (t > 0.93) {
      c[0] = cuffC[0]; c[1] = cuffC[1]; c[2] = cuffC[2];
      mulc(c, 0.75 + fbm(x, y, 423, 2) * 0.3);
      mixc(c, [120, 100, 60], 0.3);
      s.h += 0.2; s.sss = 0.15;
      if (id === 'masque') { c[0] = 26; c[1] = 22; c[2] = 24; s.spec = 0.4; s.gloss = 30; }
    }
    s.r = c[0]; s.g = c[1]; s.b = c[2];
  };
}
const FORE = new Map();
const FORE_STEPS = 48;
export function forearmSprite(id, look, side, ang) {
  const q = Math.round((((ang / (Math.PI * 2)) * FORE_STEPS) % FORE_STEPS + FORE_STEPS) % FORE_STEPS) % FORE_STEPS;
  const key = id + side + ':' + q;
  if (!FORE.has(key)) {
    FORE.set(key, renderRelief({ x0: -4.5, y0: -5, x1: FOREARM_LEN + 2, y1: 5 }, 3, forearmSampler(look, id, side),
      { light: lightFor((q / FORE_STEPS) * Math.PI * 2), cavity: 0.5, cavityRadius: 1, shadowLen: 1.6 }));
  }
  return FORE.get(key);
}

// ---------------------------------------------------------------- chair
// The high-backed chair: oxblood leather, diamond-tufted between covered
// buttons, cracked and rubbed through where shoulders have leaned for
// decades, in a carved wooden frame with brass studs. Local origin at the
// seat line, as drawChair expects.
const CHAIR_TOP = -74;
function chairSampler() {
  const c = [0, 0, 0];
  const topOut = (x) => CHAIR_TOP - 3 + (x / 25) ** 2 * 19;
  const topIn = (x) => CHAIR_TOP + 1 + (x / 21) ** 2 * 16;
  return (x, y, s) => {
    if (Math.abs(x) > 25 || y > 2 || y < topOut(x)) return;
    s.a = 1;
    const inPanel = Math.abs(x) <= 21 && y >= topIn(x);
    if (!inPanel) {
      // carved frame: rounded rail, grain running along it
      const ex = Math.min(25 - Math.abs(x), y - topOut(x));
      const ix = Math.min(Math.abs(Math.abs(x) - 21), Math.abs(y - topIn(x)));
      const w = Math.min(ex, ix + 0.01);
      s.h = 1.6 + Math.sqrt(Math.max(0, 1 - ((w - 2) / 2.2) ** 2)) * 1.3;
      const along = Math.abs(x) > 20 ? y : x;
      const grain = fbm(along * 0.06, (Math.abs(x) > 20 ? x : y) * 0.9, 401, 3);
      const ring = Math.sin(along * 0.5 + grain * 10) * 0.5 + 0.5;
      c[0] = 74 + ring * 22; c[1] = 42 + ring * 12; c[2] = 24 + ring * 6;
      mulc(c, 0.7 + fbm(x * 0.3, y * 0.3, 403, 2) * 0.45);
      if (hash2(Math.floor(x * 3), Math.floor(y * 0.7), 405) > 0.985) mulc(c, 1.5); // scratches
      s.spec = 0.18; s.gloss = 22; s.sss = 0.05;
      // brass studs where the leather is tacked to the frame
      const ty = topIn(x);
      for (let i = 0; i < 15; i++) {
        const t = i / 14, a = Math.PI + t * Math.PI;
        const sx = Math.cos(a) * 21.8, sy = (t > 0.15 && t < 0.85) ? topIn(sx) - 0.8 : CHAIR_TOP + 16 + Math.sin(a) * 15;
        const d = Math.hypot(x - sx, y - sy);
        if (d < 0.9) { s.h = 3.6 + Math.sqrt(1 - (d / 0.9) ** 2) * 0.8; c[0] = 168; c[1] = 128; c[2] = 58; s.spec = 0.7; s.gloss = 50; }
      }
      for (const side of [-1, 1]) for (let yy = CHAIR_TOP + 22; yy < 0; yy += 5) {
        const d = Math.hypot(x - side * 21.8, y - yy);
        if (d < 0.9) { s.h = 3.6 + Math.sqrt(1 - (d / 0.9) ** 2) * 0.8; c[0] = 168; c[1] = 128; c[2] = 58; s.spec = 0.7; s.gloss = 50; }
      }
      void ty;
    } else {
      // leather: puffed cushions between buttons on a diamond lattice
      const y0 = CHAIR_TOP + 10;
      const p = x / 3.5 + (y - y0) / 9, q = x / 3.5 - (y - y0) / 9;
      const cp = Math.abs(p - 2 * Math.round(p / 2)), cq = Math.abs(q - 2 * Math.round(q / 2));
      const crease = Math.min(cp, cq);
      // nearest button (on the lattice where p and q are both even)
      const bp = 2 * Math.round(p / 2), bq = 2 * Math.round(q / 2);
      const bx = (bp + bq) * 1.75, by = y0 + (bp - bq) * 4.5;
      const db = Math.hypot(x - bx, (y - by) * 0.9);
      const edge = Math.min(21 - Math.abs(x), y - topIn(x), 2 - y);
      s.h = 2.6 * Math.min(1, edge / 2.5) + 0.9 * Math.min(1, crease * 2.2) - 1.7 * Math.exp(-(db * db) / 3);
      c[0] = 92; c[1] = 26; c[2] = 18;
      mulc(c, 0.8 + fbm(x * 0.2, y * 0.2, 407, 3) * 0.35);
      s.spec = 0.28; s.gloss = 26; s.sss = 0.08;
      // rubbed through to brown on the high points where backs have pressed
      const wear = fbm(x * 0.12, y * 0.09, 409, 3) * sm((-y - 20) / 30) + (crease > 0.7 ? 0.08 : 0);
      if (wear > 0.5) { mixc(c, [118, 74, 48], clamp((wear - 0.5) * 3, 0, 0.8)); s.spec *= 0.5; }
      // a web of fine cracks in the dried hide
      const cr = ridges(x, y, 0.45, 411, 0.03);
      if (cr) { mixc(c, [40, 12, 8], cr * 0.7); s.h -= cr * 0.2; }
      const cr2 = ridges(x, y, 1.1, 413, 0.025);
      if (cr2 && wear > 0.35) mixc(c, [150, 100, 70], cr2 * 0.4);
      // a split seam with stuffing showing, a dark stain
      const split = gauss(x, y, 9, CHAIR_TOP + 38, 1.2, 3.5);
      if (split > 0.4) { c[0] = 150; c[1] = 132; c[2] = 104; s.h += 0.6 * split; s.spec = 0.03; mulc(c, 0.75 + hash2(Math.floor(x * 4), Math.floor(y * 4), 415) * 0.4); }
      const stain = fbm(x * 0.15 + 3, y * 0.15, 417, 3);
      if (stain > 0.62) mixc(c, [28, 6, 4], clamp((stain - 0.62) * 4, 0, 0.7));
      if (db < 1.1) { c[0] = 52; c[1] = 14; c[2] = 10; s.h = 1.5 + Math.sqrt(1 - (db / 1.1) ** 2) * 0.6; s.spec = 0.4; s.gloss = 35; }
    }
    s.r = c[0]; s.g = c[1]; s.b = c[2];
  };
}
let CHAIR = null;
export function chairSprite() {
  if (!CHAIR) CHAIR = renderRelief({ x0: -26, y0: CHAIR_TOP - 4, x1: 26, y1: 3 }, 3, chairSampler(), { cavity: 0.6, cavityRadius: 1.2, shadowLen: 3 });
  return CHAIR;
}
