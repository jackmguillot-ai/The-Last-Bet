// Playing cards, printed at the renderer's full resolution. Every sprite is
// built at 2x its layout size (it lands 1:1 on the 960x540 render) from
// vector pips and real type, then aged per pixel: foxed, grimy stock that
// darkens toward the handled edges, worn ink, the odd coffee ring, crease
// or bloody thumbprint. Each card is seeded, so the 7 of clubs is always
// the same filthy 7 of clubs.
//
//   size  layout   px       detail
//   S     13x18    26x36    big index + one pip       (far seats)
//   M     17x24    34x48    big index + one pip       (near seats)
//   L     24x34    48x68    full: pip layout, courts  (your card on the felt)
//   XL    44x62    88x124   full, held in your hand
import { RANK_LABEL, SUITS } from '../../shared/constants.js';
import { fbm, hash2, clamp, seededRandom } from './noise.js';

export const CARD_PX = 2; // sprite pixels per layout unit
const SIZES = {
  S: { w: 13, h: 18 },
  M: { w: 17, h: 24 },
  L: { w: 24, h: 34 },
  XL: { w: 44, h: 62 },
};
export const CARD_SIZES = SIZES;

const INK = {
  red: '#9c1418', redDeep: '#6a0c10', black: '#1b1512', gold: '#b08a34',
  blue: '#26365a', flesh: '#e6cca6', fleshShade: '#b4906c', bone: '#d8cbb0',
};
const PAPER = [229, 217, 190];
const PAPER_CSS = `rgb(${PAPER[0]},${PAPER[1]},${PAPER[2]})`;

function blank(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

// ---------------------------------------------------------------- suits
// Unit pips centred on (0,0), spanning about -0.5..0.5.
function suitPath(ctx, suit) {
  ctx.beginPath();
  if (suit === 'hearts') {
    ctx.moveTo(0, 0.47);
    ctx.bezierCurveTo(-0.12, 0.3, -0.5, 0.1, -0.5, -0.16);
    ctx.bezierCurveTo(-0.5, -0.42, -0.18, -0.52, 0, -0.27);
    ctx.bezierCurveTo(0.18, -0.52, 0.5, -0.42, 0.5, -0.16);
    ctx.bezierCurveTo(0.5, 0.1, 0.12, 0.3, 0, 0.47);
  } else if (suit === 'diamonds') {
    ctx.moveTo(0, -0.5);
    ctx.quadraticCurveTo(0.14, -0.2, 0.38, 0);
    ctx.quadraticCurveTo(0.14, 0.2, 0, 0.5);
    ctx.quadraticCurveTo(-0.14, 0.2, -0.38, 0);
    ctx.quadraticCurveTo(-0.14, -0.2, 0, -0.5);
  } else if (suit === 'spades') {
    ctx.moveTo(0, -0.5);
    ctx.bezierCurveTo(-0.12, -0.32, -0.5, -0.12, -0.5, 0.12);
    ctx.bezierCurveTo(-0.5, 0.36, -0.2, 0.42, -0.05, 0.22);
    ctx.quadraticCurveTo(-0.07, 0.42, -0.22, 0.5);
    ctx.lineTo(0.22, 0.5);
    ctx.quadraticCurveTo(0.07, 0.42, 0.05, 0.22);
    ctx.bezierCurveTo(0.2, 0.42, 0.5, 0.36, 0.5, 0.12);
    ctx.bezierCurveTo(0.5, -0.12, 0.12, -0.32, 0, -0.5);
  } else {
    ctx.arc(0, -0.25, 0.21, 0, Math.PI * 2);
    ctx.moveTo(-0.04, 0.06); ctx.arc(-0.25, 0.06, 0.21, 0, Math.PI * 2);
    ctx.moveTo(0.46, 0.06); ctx.arc(0.25, 0.06, 0.21, 0, Math.PI * 2);
    ctx.moveTo(-0.12, -0.1); ctx.lineTo(0.12, -0.1); ctx.lineTo(0.12, 0.12); ctx.lineTo(-0.12, 0.12); ctx.closePath();
    ctx.moveTo(-0.05, 0.1); ctx.quadraticCurveTo(-0.06, 0.4, -0.22, 0.5); ctx.lineTo(0.22, 0.5); ctx.quadraticCurveTo(0.06, 0.4, 0.05, 0.1); ctx.closePath();
  }
}
function pip(ctx, suit, x, y, size, color, flip = false) {
  ctx.save();
  ctx.translate(x, y);
  if (flip) ctx.rotate(Math.PI);
  ctx.scale(size, size);
  suitPath(ctx, suit);
  ctx.fillStyle = color; ctx.fill('nonzero');
  ctx.restore();
}

const isRed = (suit) => suit === 'hearts' || suit === 'diamonds';
const FONT = "Georgia, 'Times New Roman', 'DejaVu Serif', serif";

// rank index with its small pip beneath, centred on x; flip turns it 180
function index(ctx, label, suit, x, y, px, color, flip = false) {
  ctx.save();
  ctx.translate(x, y);
  if (flip) ctx.rotate(Math.PI);
  ctx.font = `bold ${px}px ${FONT}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = color;
  ctx.save();
  if (label.length > 1) ctx.scale(0.72, 1); // "10" is squeezed, as printers do
  ctx.fillText(label, 0, px * 0.82);
  ctx.restore();
  pip(ctx, suit, 0, px * 1.32, px * 0.62, color);
  ctx.restore();
}

// standard pip positions (u across 0..1, v down 0..1)
const L = 0, C = 0.5, R = 1;
const LAYOUT = {
  2: [[C, 0], [C, 1]],
  3: [[C, 0], [C, 0.5], [C, 1]],
  4: [[L, 0], [R, 0], [L, 1], [R, 1]],
  5: [[L, 0], [R, 0], [C, 0.5], [L, 1], [R, 1]],
  6: [[L, 0], [R, 0], [L, 0.5], [R, 0.5], [L, 1], [R, 1]],
  7: [[L, 0], [R, 0], [C, 0.25], [L, 0.5], [R, 0.5], [L, 1], [R, 1]],
  8: [[L, 0], [R, 0], [C, 0.25], [L, 0.5], [R, 0.5], [C, 0.75], [L, 1], [R, 1]],
  9: [[L, 0], [R, 0], [L, 1 / 3], [R, 1 / 3], [C, 0.5], [L, 2 / 3], [R, 2 / 3], [L, 1], [R, 1]],
  10: [[L, 0], [R, 0], [C, 1 / 6], [L, 1 / 3], [R, 1 / 3], [L, 2 / 3], [R, 2 / 3], [C, 5 / 6], [L, 1], [R, 1]],
};

// ---------------------------------------------------------------- courts
// One half of a court figure in a box (0,0)-(bw,bh) whose bottom edge is the
// card's middle; the card prints it twice, mirrored. The house's court is a
// gaunt, hollow-eyed thing with a cut and stitched grin.
function courtHalf(ctx, label, suit, bw, bh) {
  const red = isRed(suit);
  const robe = red ? INK.red : INK.blue, robe2 = red ? INK.blue : INK.red;
  const cx = bw * 0.5;
  ctx.fillStyle = robe;
  ctx.beginPath();
  ctx.moveTo(bw * 0.04, bh); ctx.lineTo(bw * 0.06, bh * 0.76);
  ctx.quadraticCurveTo(bw * 0.1, bh * 0.64, cx - bw * 0.14, bh * 0.62);
  ctx.lineTo(cx + bw * 0.14, bh * 0.62);
  ctx.quadraticCurveTo(bw * 0.9, bh * 0.64, bw * 0.94, bh * 0.76); ctx.lineTo(bw * 0.96, bh);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = robe2; // the tabard down the middle
  ctx.beginPath(); ctx.moveTo(cx - bw * 0.14, bh * 0.63); ctx.lineTo(cx - bw * 0.1, bh); ctx.lineTo(cx + bw * 0.1, bh); ctx.lineTo(cx + bw * 0.14, bh * 0.63); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = INK.black; ctx.lineWidth = 1; // folds
  for (const fx of [0.18, 0.28, 0.72, 0.82]) { ctx.beginPath(); ctx.moveTo(bw * fx, bh * 0.72); ctx.lineTo(bw * (fx + (fx < 0.5 ? -0.03 : 0.03)), bh); ctx.stroke(); }
  ctx.strokeStyle = INK.gold; // gold trim: collar and tabard edges
  ctx.beginPath(); ctx.moveTo(cx - bw * 0.2, bh * 0.62); ctx.quadraticCurveTo(cx, bh * 0.76, cx + bw * 0.2, bh * 0.62); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - bw * 0.12, bh * 0.7); ctx.lineTo(cx - bw * 0.1, bh); ctx.moveTo(cx + bw * 0.12, bh * 0.7); ctx.lineTo(cx + bw * 0.1, bh); ctx.stroke();
  ctx.fillStyle = INK.gold; // brocade studs
  for (let i = 0; i < 4; i++) ctx.fillRect(Math.round(cx), Math.round(bh * (0.78 + i * 0.06)), 1, 1);
  // neck and face: gaunt, pale, the eyes sunk to holes
  ctx.fillStyle = INK.fleshShade;
  ctx.fillRect(cx - bw * 0.07, bh * 0.5, bw * 0.14, bh * 0.12);
  const fy = bh * 0.38, fw = bw * 0.2, fh = bh * 0.2;
  ctx.fillStyle = INK.flesh;
  ctx.beginPath(); ctx.ellipse(cx, fy, fw, fh, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = INK.fleshShade; // hollow cheeks
  ctx.beginPath(); ctx.ellipse(cx - fw * 0.62, fy + fh * 0.3, fw * 0.22, fh * 0.3, 0.3, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(cx + fw * 0.62, fy + fh * 0.3, fw * 0.22, fh * 0.3, -0.3, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = INK.black; // eye holes
  ctx.beginPath(); ctx.ellipse(cx - fw * 0.42, fy - fh * 0.12, fw * 0.2, fh * 0.15, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(cx + fw * 0.42, fy - fh * 0.12, fw * 0.2, fh * 0.15, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = INK.red; // pinprick pupils
  ctx.fillRect(Math.round(cx - fw * 0.42), Math.round(fy - fh * 0.12), 1, 1);
  ctx.fillRect(Math.round(cx + fw * 0.42), Math.round(fy - fh * 0.12), 1, 1);
  // the cut grin, stitched at the corners
  ctx.strokeStyle = INK.redDeep; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(cx - fw * 0.75, fy + fh * 0.32); ctx.quadraticCurveTo(cx, fy + fh * 0.75, cx + fw * 0.75, fy + fh * 0.32); ctx.stroke();
  ctx.strokeStyle = INK.black;
  for (const s of [-1, 1]) {
    const x = cx + s * fw * 0.62, y = fy + fh * 0.4;
    ctx.beginPath(); ctx.moveTo(x - 1, y - 1); ctx.lineTo(x + 1, y + 1); ctx.stroke();
  }
  // headgear: K crown and beard, Q tiara and veil, J feathered cap
  ctx.fillStyle = INK.gold;
  if (label === 'K') {
    ctx.beginPath();
    ctx.moveTo(cx - fw * 1.05, fy - fh * 0.75);
    for (let i = 0; i <= 4; i++) ctx.lineTo(cx - fw * 1.05 + (fw * 2.1 * i) / 4, fy - fh * (i % 2 ? 1.25 : 1.75));
    ctx.lineTo(cx + fw * 1.05, fy - fh * 0.75); ctx.closePath(); ctx.fill();
    ctx.fillStyle = INK.red;
    ctx.fillRect(Math.round(cx - 1), Math.round(fy - fh * 1.05), 2, 2);
    ctx.strokeStyle = '#8a8070'; ctx.lineWidth = 1;
    for (let i = -3; i <= 3; i++) { ctx.beginPath(); ctx.moveTo(cx + i * fw * 0.2, fy + fh * 0.72); ctx.lineTo(cx + i * fw * 0.26, fy + fh * 1.3); ctx.stroke(); }
  } else if (label === 'Q') {
    ctx.beginPath();
    ctx.moveTo(cx - fw * 0.9, fy - fh * 0.78); ctx.quadraticCurveTo(cx, fy - fh * 1.55, cx + fw * 0.9, fy - fh * 0.78);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(27,21,18,0.55)';
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(cx + s * fw * 1.1, fy - fh * 0.7); ctx.lineTo(cx + s * fw * 1.35, bh * 0.62); ctx.lineTo(cx + s * fw * 0.8, bh * 0.6); ctx.lineTo(cx + s * fw * 0.75, fy - fh * 0.6); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = INK.red; ctx.beginPath(); ctx.arc(cx, fy - fh * 1.12, Math.max(1, fw * 0.14), 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.fillStyle = robe;
    ctx.beginPath(); ctx.moveTo(cx - fw * 1.1, fy - fh * 0.6); ctx.quadraticCurveTo(cx - fw * 0.2, fy - fh * 1.7, cx + fw * 1.1, fy - fh * 0.6); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = INK.gold; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(cx - fw * 1.1, fy - fh * 0.6); ctx.lineTo(cx + fw * 1.1, fy - fh * 0.6); ctx.stroke();
    ctx.strokeStyle = INK.black; // feather
    ctx.beginPath(); ctx.moveTo(cx + fw * 0.6, fy - fh * 1.0); ctx.quadraticCurveTo(cx + fw * 1.6, fy - fh * 1.9, cx + fw * 2.0, fy - fh * 1.1); ctx.stroke();
  }
  // the suit, held like a sceptre
  pip(ctx, suit, bw * 0.16, bh * 0.36, bw * 0.17, red ? INK.red : INK.black);
}

// ---------------------------------------------------------------- ageing
// A per-pixel pass over the printed card: paper fibre and foxing, grime that
// builds up toward the handled edges, worn ink, stains. Ink is recognised by
// its distance from the stock colour; the rounded-corner alpha is kept.
function age(c, seed, opts = {}) {
  const w = c.width, h = c.height;
  const ctx = c.getContext('2d');
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  const rnd = seededRandom(seed * 7919 + 17);
  const S = w / 88; // detail scale, 1 at XL
  const ring = rnd() < (opts.ring ?? 0.35) ? { x: w * (0.25 + rnd() * 0.5), y: h * (0.3 + rnd() * 0.5), r: w * (0.28 + rnd() * 0.18) } : null;
  const print = rnd() < (opts.print ?? 0.3) ? { x: w * (0.2 + rnd() * 0.6), y: h * (0.15 + rnd() * 0.7), a: rnd() * Math.PI, s: 10 * S } : null;
  const crease = rnd() < (opts.crease ?? 0.4) ? { a: (rnd() - 0.5) * 1.2, o: (rnd() - 0.5) * w * 0.6 } : null;
  const cn = crease && { x: Math.cos(crease.a), y: Math.sin(crease.a) };
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      if (!d[i + 3]) continue;
      const u = x / S, v = y / S;
      let r = d[i], g = d[i + 1], b = d[i + 2];
      const inkAmt = clamp((Math.abs(r - PAPER[0]) + Math.abs(g - PAPER[1]) + Math.abs(b - PAPER[2])) / 140, 0, 1);
      const fib = fbm(u * 0.35, v * 0.35, seed, 3), fine = hash2(x, y, seed + 3);
      // worn ink: rubbed thin in patches, flecked out
      if (inkAmt > 0.05) {
        const wear = clamp((fbm(u * 0.22, v * 0.22, seed + 5, 3) - 0.56) * 3, 0, 0.55) + (fine > 0.93 ? 0.35 : 0);
        const k = wear * inkAmt * (opts.wear ?? 1);
        r += (PAPER[0] - r) * k; g += (PAPER[1] - g) * k; b += (PAPER[2] - b) * k;
      }
      // paper: fibrous mottling, yellowing, foxing freckles
      const tone = 0.9 + fib * 0.12 + (fine - 0.5) * 0.05;
      r *= tone; g *= tone * 0.99; b *= tone * 0.95;
      const fox = fbm(u * 0.6, v * 0.6, seed + 9, 2);
      if (fox > 0.72) { const k = clamp((fox - 0.72) * 4, 0, 0.5); r -= 40 * k; g -= 62 * k; b -= 80 * k; }
      // handled edges: grime builds toward the rim
      const e = Math.min(x, w - 1 - x, y, h - 1 - y);
      const grime = Math.exp(-e / (5 * S)) * (0.28 + fbm(u * 0.5, v * 0.5, seed + 11, 2) * 0.3);
      r *= 1 - grime * 0.55; g *= 1 - grime * 0.62; b *= 1 - grime * 0.7;
      if (ring) { // coffee ring, broken where the cup didn't sit flat
        const dd = Math.hypot(x - ring.x, y - ring.y);
        const k = Math.exp(-(((dd - ring.r) / (1.4 * S)) ** 2)) * 0.3 + (dd < ring.r ? 0.06 : 0);
        const kk = k * clamp((fbm(Math.atan2(y - ring.y, x - ring.x) * 3, 0, seed + 13, 2) - 0.3) * 3, 0, 1);
        r -= 70 * kk; g -= 95 * kk; b -= 115 * kk;
      }
      if (print) { // a thumbprint in old blood: ridged whorl, fading at its edge
        const px = x - print.x, py = y - print.y;
        const ca = Math.cos(print.a), sa = Math.sin(print.a);
        const lx = (px * ca + py * sa) / print.s, ly = (-px * sa + py * ca) / (print.s * 1.35);
        const rr = Math.hypot(lx, ly);
        if (rr < 1) {
          const ridge = Math.sin(rr * 26 + fbm(lx * 3, ly * 3, seed + 15, 2) * 5) > 0.15 ? 1 : 0;
          const k = ridge * (1 - rr * rr) * 0.45 * clamp(fbm(lx * 2, ly * 2, seed + 17, 2) * 1.6 - 0.2, 0, 1);
          r += (112 - r) * k; g += (24 - g) * k; b += (20 - b) * k;
        }
      }
      if (crease) { // a pale ridge with a dark valley beside it
        const sd = (x - w / 2) * cn.y - (y - h / 2) * cn.x - crease.o;
        if (Math.abs(sd) < 2.2 * S) {
          const m = 1 + ((sd > 0 ? 1.08 : 0.84) - 1) * (1 - Math.abs(sd) / (2.2 * S));
          r *= m; g *= m; b *= m;
        }
      }
      d[i] = clamp(r, 0, 255); d[i + 1] = clamp(g, 0, 255); d[i + 2] = clamp(b, 0, 255);
    }
  }
  ctx.putImageData(img, 0, 0);
}

// the cut edge: a thin dark line round the rounded rectangle
function edge(ctx, w, h, r) {
  ctx.strokeStyle = 'rgba(60,42,30,0.75)'; ctx.lineWidth = 1;
  roundRect(ctx, 0.5, 0.5, w - 1, h - 1, r); ctx.stroke();
}

// ---------------------------------------------------------------- faces
function buildFace(card, size) {
  const { w: lw, h: lh } = SIZES[size];
  const w = lw * CARD_PX, h = lh * CARD_PX;
  const c = blank(w, h), ctx = c.getContext('2d');
  const label = RANK_LABEL[card.rank] || String(card.rank);
  const red = isRed(card.suit);
  const ink = red ? INK.red : INK.black;
  const court = label === 'J' || label === 'Q' || label === 'K';
  const ace = label === 'A';
  const r = Math.max(2, Math.round(w * 0.075));
  const full = w >= 44;

  ctx.fillStyle = PAPER_CSS;
  roundRect(ctx, 0, 0, w, h, r); ctx.fill();
  ctx.save();
  roundRect(ctx, 0, 0, w, h, r); ctx.clip();

  if (!full) {
    // small cards are read from across the table: a fat index and one pip
    const px = Math.round(h * 0.34);
    index(ctx, label, card.suit, Math.round(w * 0.3), Math.round(h * 0.05), px, ink);
    if (court) {
      ctx.strokeStyle = INK.gold; ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(w * 0.48) + 0.5, Math.round(h * 0.36) + 0.5, Math.round(w * 0.42), Math.round(h * 0.54));
      pip(ctx, card.suit, w * 0.69, h * 0.7, w * 0.28, ink);
      ctx.fillStyle = INK.gold; // a little crown over the pip
      const cx = w * 0.69, cy = h * 0.46, k = w * 0.1;
      ctx.beginPath(); ctx.moveTo(cx - k, cy + k * 0.5); ctx.lineTo(cx - k, cy - k * 0.4); ctx.lineTo(cx - k * 0.5, cy); ctx.lineTo(cx, cy - k * 0.6);
      ctx.lineTo(cx + k * 0.5, cy); ctx.lineTo(cx + k, cy - k * 0.4); ctx.lineTo(cx + k, cy + k * 0.5); ctx.closePath(); ctx.fill();
    } else {
      pip(ctx, card.suit, w * 0.66, h * 0.66, w * (ace ? 0.46 : 0.38), ink);
    }
  } else {
    // indices on all four corners, so whichever corner you lift tells you
    const ipx = Math.round(w * 0.17);
    const ix = Math.round(w * 0.11), iy = Math.round(h * 0.035);
    index(ctx, label, card.suit, ix, iy, ipx, ink);
    index(ctx, label, card.suit, w - ix, iy, ipx, ink);
    index(ctx, label, card.suit, w - ix, h - iy, ipx, ink, true);
    index(ctx, label, card.suit, ix, h - iy, ipx, ink, true);
    const fx0 = w * 0.23, fx1 = w * 0.77, fy0 = h * 0.14, fy1 = h * 0.86;
    if (court) {
      const bw = fx1 - fx0, bh = (fy1 - fy0) / 2;
      ctx.save();
      ctx.beginPath(); ctx.rect(fx0, fy0, bw, bh * 2); ctx.clip();
      ctx.fillStyle = 'rgba(176,138,52,0.14)'; ctx.fillRect(fx0, fy0, bw, bh * 2);
      ctx.save(); ctx.translate(fx0, fy0);
      ctx.beginPath(); ctx.rect(0, 0, bw, bh); ctx.clip();
      courtHalf(ctx, label, card.suit, bw, bh);
      ctx.restore();
      ctx.save(); ctx.translate(fx1, fy1); ctx.rotate(Math.PI);
      ctx.beginPath(); ctx.rect(0, 0, bw, bh); ctx.clip();
      courtHalf(ctx, label, card.suit, bw, bh);
      ctx.restore();
      ctx.strokeStyle = INK.gold; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(fx0, fy0 + bh + bw * 0.12); ctx.lineTo(fx1, fy0 + bh - bw * 0.12); ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = INK.black; ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(fx0) + 0.5, Math.round(fy0) + 0.5, Math.round(bw), Math.round(bh * 2));
      ctx.strokeStyle = INK.gold;
      ctx.strokeRect(Math.round(fx0) - 1.5, Math.round(fy0) - 1.5, Math.round(bw) + 4, Math.round(bh * 2) + 4);
    } else if (ace) {
      // one great pip in an engraved ring; the ace of spades hides a skull
      const cx = w / 2, cy = h / 2, Rr = w * 0.3;
      ctx.strokeStyle = INK.gold; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(cx, cy, Rr + 3, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, Rr + 6, 0, Math.PI * 2); ctx.stroke();
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * (Rr + 3), cy + Math.sin(a) * (Rr + 3)); ctx.lineTo(cx + Math.cos(a) * (Rr + 6), cy + Math.sin(a) * (Rr + 6)); ctx.stroke();
      }
      pip(ctx, card.suit, cx, cy, Rr * 1.55, ink);
      if (card.suit === 'spades') skull(ctx, cx, cy, Rr * 0.34, PAPER_CSS, ink);
    } else {
      const n = card.rank;
      const ps = w * (n >= 9 ? 0.17 : 0.2);
      for (const [u, v] of LAYOUT[n] || []) {
        pip(ctx, card.suit, fx0 + w * 0.04 + u * (fx1 - fx0 - w * 0.08), fy0 + h * 0.06 + v * (fy1 - fy0 - h * 0.12), ps, ink, v > 0.5);
      }
    }
  }
  ctx.restore();
  age(c, card.rank * 4 + Math.max(0, SUITS.indexOf(card.suit)) + (full ? 0 : 101), full ? {} : { ring: 0.15, print: 0.1, crease: 0.2 });
  edge(ctx, w, h, r);
  return c;
}

function skull(ctx, cx, cy, k, bone, hole) {
  ctx.fillStyle = bone;
  ctx.beginPath(); ctx.ellipse(cx, cy - k * 0.2, k, k * 0.95, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillRect(cx - k * 0.55, cy + k * 0.45, k * 1.1, k * 0.6);
  ctx.fillStyle = hole;
  ctx.beginPath(); ctx.ellipse(cx - k * 0.4, cy - k * 0.15, k * 0.28, k * 0.32, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(cx + k * 0.4, cy - k * 0.15, k * 0.28, k * 0.32, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(cx, cy + k * 0.15); ctx.lineTo(cx - k * 0.13, cy + k * 0.4); ctx.lineTo(cx + k * 0.13, cy + k * 0.4); ctx.closePath(); ctx.fill();
  for (let t = -2; t <= 2; t++) ctx.fillRect(Math.round(cx + t * k * 0.22), Math.round(cy + k * 0.6), 1, Math.max(1, Math.round(k * 0.42)));
}

// ---------------------------------------------------------------- back
// Oxblood lattice in a paper border, a gold double rule, and the house mark:
// a grinning skull in a diamond.
function buildBack(size) {
  const { w: lw, h: lh } = SIZES[size];
  const w = lw * CARD_PX, h = lh * CARD_PX;
  const c = blank(w, h), ctx = c.getContext('2d');
  const r = Math.max(2, Math.round(w * 0.075));
  ctx.fillStyle = PAPER_CSS;
  roundRect(ctx, 0, 0, w, h, r); ctx.fill();
  const m = Math.max(2, Math.round(w * 0.07));
  const fw = w - m * 2, fh = h - m * 2;
  ctx.save();
  ctx.beginPath(); ctx.rect(m, m, fw, fh); ctx.clip();
  ctx.fillStyle = '#4e0c10'; ctx.fillRect(m, m, fw, fh);
  const step = Math.max(3, Math.round(w * 0.075));
  ctx.strokeStyle = '#7e2420'; ctx.lineWidth = 1;
  for (let k = -h; k < w + h; k += step) {
    ctx.beginPath(); ctx.moveTo(k + 0.5, m); ctx.lineTo(k + h + 0.5, m + h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(k + 0.5, m); ctx.lineTo(k - h + 0.5, m + h); ctx.stroke();
  }
  ctx.fillStyle = '#300508';
  for (let y = m + step / 2, row = 0; y < h; y += step / 2, row++) for (let x = m + (row % 2 ? 0 : step / 2); x < w; x += step) ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
  ctx.restore();
  ctx.strokeStyle = '#a8842e'; ctx.lineWidth = 1;
  ctx.strokeRect(m + 0.5, m + 0.5, fw - 1, fh - 1);
  if (w >= 34) ctx.strokeRect(m + 2.5, m + 2.5, fw - 5, fh - 5);
  // the house mark
  const cx = w / 2, cy = h / 2, Rr = Math.max(3, w * 0.2);
  ctx.fillStyle = '#1a0406';
  ctx.beginPath(); ctx.moveTo(cx, cy - Rr * 1.35); ctx.lineTo(cx + Rr, cy); ctx.lineTo(cx, cy + Rr * 1.35); ctx.lineTo(cx - Rr, cy); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#b8902e'; ctx.stroke();
  if (w >= 34) {
    const k = Rr * 0.5;
    skull(ctx, cx, cy, k, INK.bone, '#1a0406');
    ctx.fillStyle = '#c23a2a'; // the eyes catch the light
    ctx.fillRect(Math.round(cx - k * 0.4), Math.round(cy - k * 0.15), 1, 1);
    ctx.fillRect(Math.round(cx + k * 0.4), Math.round(cy - k * 0.15), 1, 1);
  } else {
    ctx.fillStyle = '#b8902e';
    ctx.fillRect(Math.round(cx - 1), Math.round(cy - 1), 2, 2);
  }
  age(c, 999 + w, { ring: w >= 44 ? 0.9 : 0, print: 0, crease: 0.6, wear: 0.3 });
  edge(ctx, w, h, r);
  return c;
}

// The face side of a card nobody has shown you: just the soiled stock (what
// you'd glimpse under someone else's lifted corner, too dark to read).
function buildBlank(size) {
  const { w: lw, h: lh } = SIZES[size];
  const w = lw * CARD_PX, h = lh * CARD_PX;
  const c = blank(w, h), ctx = c.getContext('2d');
  const r = Math.max(2, Math.round(w * 0.075));
  ctx.fillStyle = PAPER_CSS;
  roundRect(ctx, 0, 0, w, h, r); ctx.fill();
  age(c, 777 + w, { ring: 0, print: 0, crease: 0 });
  edge(ctx, w, h, r);
  return c;
}

const cache = new Map();
// A canvas at CARD_PX x the layout size: draw it at CARD_SIZES[size].
// card: { rank, suit } for a face, null for the back, 'blank' for bare stock.
export function cardSprite(card, size = 'S') {
  const key = card === 'blank' ? `blank${size}` : card ? `${card.rank}${card.suit}${size}` : `back${size}`;
  let s = cache.get(key);
  if (!s) { s = card === 'blank' ? buildBlank(size) : card ? buildFace(card, size) : buildBack(size); cache.set(key, s); }
  return s;
}
