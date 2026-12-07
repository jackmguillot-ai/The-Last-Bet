// Your own hands, seen from your chair: relief-shaded like the rest of the
// cast, built per character (their skin, nails, scars, sleeves) in layout
// units at the render's 2 px per unit.
//
//   leftUnder  forearm, wrist, palm and the fingers curled round the card's
//              edge: drawn BEHIND the cards. Origin = the grip point.
//   leftThumb  the thumb pressed across the cards' lower corner: drawn OVER
//              them. Same origin.
//   right      the right hand, thumb out to pinch a corner or take an edge.
//              Origin = the thumb tip.
//   leftFist   the left hand lying empty on the felt (the right, mirrored).
import { renderRelief, segDist, gauss, hexRgb } from './relief.js';
import { fbm, hash2, clamp } from './noise.js';
import { spots, ridges } from './faces.js';

const PPU = 2;
const sm = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const mixc = (c, rgb, t) => { c[0] += (rgb[0] - c[0]) * t; c[1] += (rgb[1] - c[1]) * t; c[2] += (rgb[2] - c[2]) * t; };
const mulc = (c, k) => { c[0] *= k; c[1] *= k; c[2] *= k; };

// A capsule from a to b with radii ra..rb, rounded into a cylinder of flesh.
// Returns { h, t, d, r } or null when (x, y) is outside it.
function cap(x, y, ax, ay, bx, by, ra, rb = ra) {
  const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
  const t = clamp(((x - ax) * vx + (y - ay) * vy) / l2, 0, 1);
  const px = ax + vx * t, py = ay + vy * t;
  const d = Math.hypot(x - px, y - py), r = ra + (rb - ra) * t;
  if (d >= r) return null;
  // signed lateral offset (which side of the bone), for nails and creases
  const side = ((x - ax) * vy - (y - ay) * vx) / Math.sqrt(l2);
  return { h: Math.sqrt(r * r - d * d), t, d, r, side };
}
function ell(x, y, cx, cy, rx, ry, k = 1) {
  const u = (x - cx) / rx, v = (y - cy) / ry, q = u * u + v * v;
  return q < 1 ? Math.sqrt(1 - q) * Math.min(rx, ry) * k : -1;
}

function sleeveOf(look) {
  const bare = look.coat.style === 'apron';
  return {
    bare,
    cloth: hexRgb(bare ? look.skin : look.coat.style === 'shirt' ? look.shirt : look.coat.color),
    cuff: bare ? null : hexRgb(look.coat.style === 'shirt' ? look.shirt : (look.shirt || '#c8bfae')),
  };
}

// Cloth: a weave, slack folds that wrap round the arm, wear and grime.
function clothAt(s, c, x, y, base, seed, along) {
  c[0] = base[0]; c[1] = base[1]; c[2] = base[2];
  s.sss = 0.05; s.spec = 0.03; s.gloss = 8;
  const fold = fbm(along * 0.22, x * 0.05 + y * 0.05, seed, 3);
  s.h += (fold - 0.5) * 3.2;
  if (((x * PPU + y * PPU * 0.5) | 0) % 2 === 0) mulc(c, 0.95); // weave
  mulc(c, 0.86 + fbm(x * 0.4, y * 0.4, seed + 1, 2) * 0.22);
  const dirt = fbm(x * 0.15, y * 0.15, seed + 2, 3);
  if (dirt > 0.6) mixc(c, [40, 30, 22], (dirt - 0.6) * 1.2);
}

// Flesh shared by every part: tone, pores, veins, and each character's mark.
function fleshAt(s, c, x, y, skin, id, part, info) {
  c[0] = skin[0]; c[1] = skin[1]; c[2] = skin[2];
  s.sss = 0.75; s.spec = 0.08; s.gloss = 20;
  mulc(c, 0.92 + fbm(x * 0.3, y * 0.3, 301, 3) * 0.14);
  if (hash2(Math.floor(x * PPU), Math.floor(y * PPU), 303) > 0.9) mulc(c, 0.94); // pores
  mixc(c, [skin[0] * 1.05, skin[1] * 0.78, skin[2] * 0.78], 0.25 * fbm(x * 0.12, y * 0.12, 305, 2)); // blotchy flush
  if (part === 'back' || part === 'wrist') {
    const v = ridges(x, y, 0.22, 307 + (info.side || 0), 0.05);
    if (v) { s.h += 0.6 * v; mixc(c, [96, 108, 140], v * (id === 'saint' || id === 'gent' ? 0.55 : 0.28)); }
  }
  const nail = info.nail;
  if (nail) { mixc(c, [skin[0] * 1.08, skin[1] * 0.9, skin[2] * 0.92], 0.7); s.spec = 0.45; s.gloss = 45; s.sss = 0.3; }
  switch (id) {
    case 'butcher':
      if (part !== 'nail' && hash2(Math.floor(x * 3), Math.floor(y * 1.5), 311) > 0.8 && (part === 'back' || part === 'wrist')) mulc(c, 0.6); // hair
      { const b = fbm(x * 0.25, y * 0.25, 313, 3); if (b > 0.55) { mixc(c, [104, 10, 10], clamp((b - 0.55) * 4, 0, 0.85)); s.spec = 0.45; s.gloss = 30; } }
      if (nail) mixc(c, [58, 38, 28], 0.75);
      break;
    case 'gent':
      { const sp = spots(x, y, 0.28, 317, 0.6); if (sp.d < 0.3) mixc(c, [120, 80, 42], 0.55); }
      if (nail) mixc(c, [196, 170, 92], 0.85);
      break;
    case 'widow':
      if (nail) { c[0] = 22; c[1] = 12; c[2] = 16; s.spec = 0.7; s.gloss = 60; }
      mixc(c, [236, 226, 220], 0.2);
      break;
    case 'drifter':
      mixc(c, [72, 56, 40], clamp(fbm(x * 0.3, y * 0.3, 319, 3) - 0.3, 0, 0.55));
      if (nail) mixc(c, [38, 28, 18], 0.7);
      if (ridges(x, y, 0.5, 321, 0.04)) mulc(c, 0.65); // cracked, dirt-filled creases
      break;
    case 'debtor':
      s.spec = Math.max(s.spec, 0.32); // clammy
      { const b = spots(x, y, 0.35, 323, 0.25); if (b.d < 0.25) mixc(c, [92, 40, 60], 0.5); } // bruising
      break;
    case 'saint':
      s.sss = 1; mixc(c, [206, 196, 206], 0.18);
      break;
    case 'kid':
      if (nail) mixc(c, [156, 92, 84], 0.6); // bitten to the quick
      { const sc = spots(x, y, 0.4, 327, 0.3); if (sc.d < 0.22) { mixc(c, [124, 40, 30], 0.8); s.h += 0.2; } }
      break;
    case 'masque':
      if (info.side === -1) { // the burned hand
        const n = fbm(x * 0.35, y * 0.35, 329, 3);
        mixc(c, [164, 62, 52], 0.55); mixc(c, [52, 26, 20], clamp((0.42 - n) * 4, 0, 0.8));
        s.h += (n - 0.5) * 1.4; s.spec = 0.4; s.gloss = 35;
      }
      break;
    default: break;
  }
}

// ---------------------------------------------------------------- left
function leftSampler(look, id, layer) {
  const skin = hexRgb(look.skin);
  const sl = sleeveOf(look);
  const k = id === 'butcher' ? 1.18 : id === 'gent' || id === 'saint' || id === 'widow' || id === 'kid' ? 0.9 : 1;
  const c = [0, 0, 0];
  return (x, y, s) => {
    let h = -1, part = null, info = { side: -1 };
    const put = (hh, p, inf) => { if (hh > h) { h = hh; part = p; info = inf || { side: -1 }; } };
    if (layer === 'under') {
      // sleeve from below the frame, a cuff, then the wrist
      const sv = cap(x, y, -34, 78, -17, 31, 11.5 * k, 10.5 * k);
      if (sv) put(sv.h + 5, sl.bare ? 'wrist' : 'sleeve', { side: -1, along: sv.t * 40 });
      if (sl.cuff) { const cf = cap(x, y, -17.5, 32, -15.5, 27, 10.4 * k); if (cf) put(cf.h + 5.4, 'cuff', { side: -1 }); }
      const wr = cap(x, y, -16, 31, -8, 14, 7.2 * k, 7.8 * k);
      if (wr) put(wr.h + 4, 'wrist', { side: -1 });
      // palm heel and the meat of the thumb
      const pm = ell(x, y, -6, 7, 10 * k, 9 * k);
      if (pm > 0) put(pm + 4.2, 'back', { side: -1 });
      const th = ell(x, y, -1, 9, 6.5 * k, 6 * k);
      if (th > 0) put(th + 4.6, 'back', { side: -1 });
      // index and middle fingers curled round the card's left edge
      for (const [ax, ay, bx, by, r, lift] of [[-12, 5, -13.2, -10, 3.2, 3.2], [-9, 3, -9.6, -15, 3.1, 4], [-9.6, -15, -6.5, -21, 2.7, 4]]) {
        const f = cap(x, y, ax, ay, bx, by, r * k, r * k * 0.9);
        if (f) put(f.h + lift, 'finger', { side: -1, t: f.t, f });
      }
    } else {
      // the thumb: metacarpal pad, then the two phalanges, nail at the tip
      const b = cap(x, y, -3, 8, 4.5, -3, 4 * k, 3.5 * k);
      if (b) put(b.h + 5, 'back', { side: -1 });
      const d = cap(x, y, 4.5, -3, 11.5, -10.5, 3.4 * k, 2.9 * k);
      if (d) put(d.h + 5.2, 'finger', { side: -1, t: d.t, f: d, nail: d.t > 0.5 && d.side > -0.9 * k && d.side < 1.6 * k && d.d < d.r * 0.72 });
    }
    if (part === null) return;
    s.a = 1; s.h = h;
    if (part === 'sleeve') clothAt(s, c, x, y, sl.cloth, 331, info.along);
    else if (part === 'cuff') { c[0] = sl.cuff[0]; c[1] = sl.cuff[1]; c[2] = sl.cuff[2]; s.sss = 0.1; mulc(c, 0.85 + fbm(x * 0.5, y * 0.5, 333, 2) * 0.2); if (fbm(x * 0.2, y * 0.2, 335, 2) > 0.55) mixc(c, [120, 100, 70], 0.35); }
    else {
      fleshAt(s, c, x, y, skin, id, part, info);
      if (part === 'finger' && info.f) { // knuckle creases across the finger
        const ph = (info.t * 3) % 1;
        if (ph < 0.08) { s.h -= 0.5; mulc(c, 0.82); }
      }
      if (part === 'wrist' && id === 'butcher' && sl.bare) { const tat = fbm(x * 0.4, y * 0.4, 337, 2); if (tat > 0.62 && y > 30) mixc(c, [40, 56, 78], 0.7); } // smeared tattoo
      if (id === 'widow' && part === 'finger' && info.t > 0.25 && info.t < 0.38 && layer === 'under') { c[0] = 190; c[1] = 160; c[2] = 80; s.spec = 0.85; s.gloss = 60; s.h += 0.5; } // the ring
    }
    s.r = c[0]; s.g = c[1]; s.b = c[2];
  };
}

// ---------------------------------------------------------------- right
// side 1: the right hand. side -1: the same loose fist, mirrored, as the
// left hand lies when it holds nothing.
function rightSampler(look, id, side = 1) {
  const skin = hexRgb(look.skin);
  const sl = sleeveOf(look);
  const k = id === 'butcher' ? 1.18 : id === 'gent' || id === 'saint' || id === 'widow' || id === 'kid' ? 0.9 : 1;
  const gloved = id === 'masque' && side === 1;
  const stump = id === 'debtor' && side === 1;
  const c = [0, 0, 0];
  return (x0, y, s) => {
    const x = x0 * side;
    let h = -1, part = null, info = { side };
    const put = (hh, p, inf) => { if (hh > h) { h = hh; part = p; info = inf ? { ...inf, side } : { side }; } };
    const sv = cap(x, y, 30, 34, 50, 74, 10.5 * k, 11.5 * k);
    if (sv) put(sv.h + 3, sl.bare ? 'wrist' : 'sleeve', { side: 1, along: sv.t * 40 });
    if (sl.cuff) { const cf = cap(x, y, 27.5, 30, 30.5, 35, 9.6 * k); if (cf) put(cf.h + 3.4, 'cuff', { side: 1 }); }
    const wr = cap(x, y, 20, 19, 29, 31, 7 * k, 7.4 * k);
    if (wr) put(wr.h + 2.5, 'wrist', { side: 1 });
    const bh = ell(x, y, 16, 14, 10 * k, 9 * k);
    if (bh > 0) put(bh + 3, 'back', { side: 1 });
    // curled fingers along the bottom of the fist
    const curls = [[11, 6, 4.5, 3.5, 2.9], [14, 12, 8.5, 18, 3], [17, 16, 12.5, 22, 2.85], [20, 19, 16.5, 24.5, 2.6]];
    curls.forEach(([ax, ay, bx, by, r], i) => {
      if (stump && i === 0) { // the debtor's index finger ends in a bandage
        const f = cap(x, y, ax, ay, ax - 3, ay - 1.5, r * k * 1.1);
        if (f) put(f.h + 3.4, 'bandage', { side: 1 });
        return;
      }
      const f = cap(x, y, ax, ay, bx, by, r * k, r * k * 0.88);
      if (f) put(f.h + 3.2 - i * 0.2, 'finger', { side: 1, t: f.t, f, nail: i === 0 && f.t > 0.78 && f.d < f.r * 0.7 });
    });
    // the thumb, out to the tip at the origin
    const tp = cap(x, y, 11, 12, 4.5, 6.5, 3.8 * k, 3.4 * k);
    if (tp) put(tp.h + 4.8, 'back', { side: 1 });
    const td = cap(x, y, 4.5, 6.5, 0, 0, 3.3 * k, 2.8 * k);
    if (td) put(td.h + 5, 'finger', { side: 1, t: td.t, f: td, nail: td.t > 0.5 && td.side > -1.2 * k && td.side < 1.0 * k && td.d < td.r * 0.72 });
    if (part === null) return;
    s.a = 1; s.h = h;
    if (part === 'sleeve') clothAt(s, c, x, y, sl.cloth, 341, info.along);
    else if (part === 'cuff') { c[0] = sl.cuff[0]; c[1] = sl.cuff[1]; c[2] = sl.cuff[2]; s.sss = 0.1; mulc(c, 0.85 + fbm(x * 0.5, y * 0.5, 343, 2) * 0.2); if (fbm(x * 0.2, y * 0.2, 345, 2) > 0.55) mixc(c, [120, 100, 70], 0.35); }
    else if (part === 'bandage') {
      c[0] = 212; c[1] = 202; c[2] = 182; s.sss = 0.2; s.spec = 0.04;
      if (((x + y) * PPU | 0) % 3 === 0) mulc(c, 0.85); // wraps
      mixc(c, [132, 22, 20], gauss(x, y, 8, 4.5, 2, 1.6) * 0.85); // seeping through
    } else if (gloved && part !== 'wrist') {
      c[0] = 224; c[1] = 218; c[2] = 206; s.sss = 0.15; s.spec = 0.12; s.gloss = 14;
      mulc(c, 0.9 + fbm(x * 0.4, y * 0.4, 347, 2) * 0.15);
      if (Math.abs(((x - y * 0.3) % 6 + 6) % 6 - 3) < 0.25 && part === 'back') mulc(c, 0.8); // stitched seams
      { const st = fbm(x * 0.3, y * 0.3, 349, 2); if (st > 0.62) mixc(c, [110, 30, 26], 0.5); }
    } else {
      fleshAt(s, c, x, y, skin, id, part, info);
      if (part === 'finger' && info.f) { const ph = (info.t * 3) % 1; if (ph < 0.08) { s.h -= 0.5; mulc(c, 0.82); } }
      if (part === 'back') { // knuckles and tendons fanning to them
        s.h += 0.9 * (gauss(x, y, 11.5, 6.5, 1.8, 1.8) + gauss(x, y, 14, 11.5, 1.8, 1.8) + gauss(x, y, 17, 15.5, 1.8, 1.8) + gauss(x, y, 20, 18.5, 1.8, 1.8));
        for (const [kx, ky] of [[11.5, 6.5], [14, 11.5], [17, 15.5], [20, 18.5]]) s.h += 0.35 * Math.exp(-((segDist(x, y, 24, 19, kx, ky) / 0.8) ** 2));
      }
    }
    s.r = c[0]; s.g = c[1]; s.b = c[2];
  };
}

const CACHE = new Map();
export function fpHandSprites(id, look) {
  const key = id || look.skin;
  let v = CACHE.get(key);
  if (!v) {
    const opts = { cavity: 0.35, cavityRadius: 1.6, shadowLen: 4, ambient: 0.28 };
    v = {
      leftUnder: renderRelief({ x0: -48, y0: -26, x1: 6, y1: 86 }, PPU, leftSampler(look, id, 'under'), opts),
      leftThumb: renderRelief({ x0: -10, y0: -16, x1: 17, y1: 15 }, PPU, leftSampler(look, id, 'thumb'), opts),
      right: renderRelief({ x0: -5, y0: -5, x1: 64, y1: 88 }, PPU, rightSampler(look, id, 1), opts),
      leftFist: renderRelief({ x0: -64, y0: -5, x1: 5, y1: 88 }, PPU, rightSampler(look, id, -1), opts),
    };
    CACHE.set(key, v);
  }
  return v;
}
