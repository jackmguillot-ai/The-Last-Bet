// Pixel-art playing cards. Every card is built from hand-drawn bitmaps (no
// font rendering, no scaling) so ranks and suits stay razor-sharp on the
// 480x270 grid. Sprites are cached per card + size.
//
//   S  13x18  far / mid seats      rank 3x5 + corner pip + 7x7 centre pip
//   M  17x24  near seats           rank 5x7 index + 7x7 centre pip
//   L  24x34  your own card        full index both corners + 9x9 centre pip
import { RANK_LABEL } from '../../shared/constants.js';

const bm = (rows) => rows.map((r) => [...r].map((c) => c !== '.'));

// ---------------------------------------------------------------- glyphs
const RANK_5x7 = {
  A: ['.XXX.', 'X...X', 'X...X', 'XXXXX', 'X...X', 'X...X', 'X...X'],
  2: ['.XXX.', 'X...X', '....X', '...X.', '..X..', '.X...', 'XXXXX'],
  3: ['XXXX.', '....X', '....X', '.XXX.', '....X', '....X', 'XXXX.'],
  4: ['...X.', '..XX.', '.X.X.', 'X..X.', 'XXXXX', '...X.', '...X.'],
  5: ['XXXXX', 'X....', 'XXXX.', '....X', '....X', 'X...X', '.XXX.'],
  6: ['..XX.', '.X...', 'X....', 'XXXX.', 'X...X', 'X...X', '.XXX.'],
  7: ['XXXXX', '....X', '...X.', '..X..', '.X...', '.X...', '.X...'],
  8: ['.XXX.', 'X...X', 'X...X', '.XXX.', 'X...X', 'X...X', '.XXX.'],
  9: ['.XXX.', 'X...X', 'X...X', '.XXXX', '....X', '...X.', '.XX..'],
  1: ['.X.', 'XX.', '.X.', '.X.', '.X.', '.X.', 'XXX'],
  0: ['.XX.', 'X..X', 'X..X', 'X..X', 'X..X', 'X..X', '.XX.'],
  J: ['..XXX', '...X.', '...X.', '...X.', '...X.', 'X..X.', '.XX..'],
  Q: ['.XXX.', 'X...X', 'X...X', 'X...X', 'X.X.X', 'X..X.', '.XX.X'],
  K: ['X...X', 'X..X.', 'X.X..', 'XX...', 'X.X..', 'X..X.', 'X...X'],
};
const RANK_3x5 = {
  A: ['.X.', 'X.X', 'XXX', 'X.X', 'X.X'], 2: ['XX.', '..X', '.X.', 'X..', 'XXX'],
  3: ['XX.', '..X', '.X.', '..X', 'XX.'], 4: ['X.X', 'X.X', 'XXX', '..X', '..X'],
  5: ['XXX', 'X..', 'XX.', '..X', 'XX.'], 6: ['.XX', 'X..', 'XXX', 'X.X', 'XXX'],
  7: ['XXX', '..X', '.X.', '.X.', '.X.'], 8: ['XXX', 'X.X', 'XXX', 'X.X', 'XXX'],
  9: ['XXX', 'X.X', 'XXX', '..X', 'XX.'], 1: ['.X', 'XX', '.X', '.X', '.X'],
  0: ['XXX', 'X.X', 'X.X', 'X.X', 'XXX'], J: ['..X', '..X', '..X', 'X.X', '.X.'],
  Q: ['.X.', 'X.X', 'X.X', 'XX.', '.XX'], K: ['X.X', 'X.X', 'XX.', 'X.X', 'X.X'],
};
const SUIT_5 = {
  hearts: ['XX.XX', 'XXXXX', 'XXXXX', '.XXX.', '..X..'],
  diamonds: ['..X..', '.XXX.', 'XXXXX', '.XXX.', '..X..'],
  spades: ['..X..', '.XXX.', 'XXXXX', 'XXXXX', '.X.X.'],
  clubs: ['.XXX.', '.XXX.', 'XXXXX', 'XX.XX', '..X..'],
};
const SUIT_7 = {
  hearts: ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'],
  diamonds: ['...X...', '..XXX..', '.XXXXX.', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'],
  spades: ['...X...', '..XXX..', '.XXXXX.', 'XXXXXXX', 'XX.X.XX', '...X...', '..XXX..'],
  clubs: ['..XXX..', '..XXX..', 'XX.X.XX', 'XXXXXXX', 'XX.X.XX', '...X...', '..XXX..'],
};
const SUIT_9 = {
  hearts: ['.XX...XX.', 'XXXX.XXXX', 'XXXXXXXXX', 'XXXXXXXXX', 'XXXXXXXXX', '.XXXXXXX.', '..XXXXX..', '...XXX...', '....X....'],
  diamonds: ['....X....', '...XXX...', '..XXXXX..', '.XXXXXXX.', 'XXXXXXXXX', '.XXXXXXX.', '..XXXXX..', '...XXX...', '....X....'],
  spades: ['....X....', '...XXX...', '..XXXXX..', '.XXXXXXX.', 'XXXXXXXXX', 'XXXXXXXXX', '.XX.X.XX.', '....X....', '..XXXXX..'],
  clubs: ['...XXX...', '..XXXXX..', '...XXX...', 'XXX.X.XXX', 'XXXXXXXXX', 'XXX.X.XXX', '....X....', '...XXX...', '..XXXXX..'],
};
// tiny crown for court cards
const CROWN = bm(['X.X.X', 'XXXXX', 'XXXXX']);

const PAL = {
  stock: '#e9dec4', stockShade: '#cdbd9a', speckle: '#d8caa8', border: '#1c1210',
  red: '#a8161a', redHi: '#cf3a2c', black: '#17110f', blackHi: '#4a3a34',
  gold: '#b88c34', goldDim: '#7a5a20',
  back: '#5a0e12', backLine: '#83211f', backDot: '#3a070a',
};

const SIZES = {
  S: { w: 13, h: 18 },
  M: { w: 17, h: 24 },
  L: { w: 24, h: 34 },
};

function glyphsFor(label, font) {
  // "10" -> ['1','0']; everything else one glyph
  return [...String(label)].map((ch) => bm(font[ch]));
}

function plot(ctx, glyph, x, y, color, flip = false, hi = null) {
  const h = glyph.length, w = glyph[0].length;
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    if (!glyph[r][c]) continue;
    const rr = flip ? h - 1 - r : r, cc = flip ? w - 1 - c : c;
    // a lighter top-left edge gives the ink a printed, slightly raised feel
    const edge = hi && (r === 0 || !glyph[r - 1][c]) && (c === 0 || !glyph[r][c - 1]);
    ctx.fillStyle = edge ? hi : color;
    ctx.fillRect(x + cc, y + rr, 1, 1);
  }
}
function plotText(ctx, glyphs, x, y, color, flip = false, hi = null) {
  const total = glyphs.reduce((a, g) => a + g[0].length, 0) + glyphs.length - 1;
  let cx = flip ? x + total : x;
  for (const g of glyphs) {
    if (flip) { cx -= g[0].length; plot(ctx, g, cx, y, color, true, hi); cx -= 1; }
    else { plot(ctx, g, cx, y, color, false, hi); cx += g[0].length + 1; }
  }
  return total;
}

function blank(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// card outline with clipped corners
function stockShape(ctx, w, h, fill, border) {
  ctx.fillStyle = border;
  ctx.fillRect(1, 0, w - 2, h); ctx.fillRect(0, 1, w, h - 2);
  ctx.fillStyle = fill;
  ctx.fillRect(1, 1, w - 2, h - 2);
}

function seededSpeckle(ctx, w, h, seed, color, count) {
  let s = seed * 9301 + 49297;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  ctx.fillStyle = color;
  for (let i = 0; i < count; i++) ctx.fillRect(2 + ((rnd() * (w - 4)) | 0), 2 + ((rnd() * (h - 4)) | 0), 1, 1);
}

function buildFace(card, size) {
  const { w, h } = SIZES[size];
  const c = blank(w, h), ctx = c.getContext('2d');
  const red = card.suit === 'hearts' || card.suit === 'diamonds';
  const ink = red ? PAL.red : PAL.black, hi = red ? PAL.redHi : PAL.blackHi;
  const label = RANK_LABEL[card.rank] || String(card.rank);
  const court = label === 'J' || label === 'Q' || label === 'K';

  stockShape(ctx, w, h, PAL.stock, PAL.border);
  // aged stock: shaded right/bottom inner edge + a few speckles
  ctx.fillStyle = PAL.stockShade;
  ctx.fillRect(w - 2, 2, 1, h - 3); ctx.fillRect(2, h - 2, w - 3, 1);
  seededSpeckle(ctx, w, h, card.rank * 7 + card.suit.length, PAL.speckle, Math.round(w * h / 40));

  if (size === 'S') {
    plotText(ctx, glyphsFor(label, RANK_3x5), 2, 2, ink);
    if (label.length === 1) plot(ctx, bm(SUIT_5[card.suit]), w - 7, 2, ink); // "10" needs the room
    if (court) { ctx.fillStyle = PAL.gold; ctx.fillRect(2, 8, w - 4, 1); ctx.fillRect(2, h - 3, w - 4, 1); }
    plot(ctx, bm(SUIT_7[card.suit]), 3, court ? 9 : 8, ink, false, hi);
  } else if (size === 'M') {
    plotText(ctx, glyphsFor(label, RANK_5x7), 2, 2, ink, false, hi);
    plot(ctx, bm(SUIT_5[card.suit]), 2, 10, ink);
    if (court) {
      ctx.strokeStyle = PAL.goldDim; ctx.lineWidth = 1;
      ctx.strokeRect(7.5, 9.5, w - 10, h - 12);
      plot(ctx, CROWN, 9, 11, PAL.gold);
      plot(ctx, bm(SUIT_7[card.suit]), 8, 15, ink, false, hi);
    } else {
      plot(ctx, bm(SUIT_7[card.suit]), 8, 12, ink, false, hi);
    }
  } else {
    const rank = glyphsFor(label, RANK_5x7);
    const suit5 = bm(SUIT_5[card.suit]);
    plotText(ctx, rank, 2, 2, ink, false, hi);
    plot(ctx, suit5, 2, 10, ink);
    // mirrored index, bottom-right, as on a real card
    const tw = rank.reduce((a, g) => a + g[0].length, 0) + rank.length - 1;
    plotText(ctx, rank, w - 3 - tw, h - 9, ink, true);
    plot(ctx, suit5, w - 7, h - 15, ink, true);
    if (court) {
      ctx.strokeStyle = PAL.goldDim; ctx.lineWidth = 1;
      ctx.strokeRect(7.5, 7.5, w - 15, h - 15);
      ctx.fillStyle = PAL.gold;
      for (let x = 9; x < w - 8; x += 2) { ctx.fillRect(x, 7, 1, 1); ctx.fillRect(x, h - 8, 1, 1); }
      plot(ctx, CROWN, (w - 5) >> 1, 10, PAL.gold);
      plot(ctx, bm(SUIT_9[card.suit]), (w - 9) >> 1, 14, ink, false, hi);
    } else if (label === 'A') {
      // the ace gets an engraved ring around its pip
      ctx.strokeStyle = PAL.goldDim; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(w / 2, h / 2, 7.5, 0, Math.PI * 2); ctx.stroke();
      plot(ctx, bm(SUIT_9[card.suit]), (w - 9) >> 1, (h - 9) >> 1, ink, false, hi);
    } else {
      plot(ctx, bm(SUIT_9[card.suit]), (w - 9) >> 1, (h - 9) >> 1, ink, false, hi);
    }
  }
  return c;
}

function buildBack(size) {
  const { w, h } = SIZES[size];
  const c = blank(w, h), ctx = c.getContext('2d');
  stockShape(ctx, w, h, PAL.stock, PAL.border);
  ctx.fillStyle = PAL.back;
  ctx.fillRect(2, 2, w - 4, h - 4);
  // diamond lattice
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const u = (x + y) % 4, v = (x - y + 400) % 4;
    if (u === 0 || v === 0) { ctx.fillStyle = PAL.backLine; ctx.fillRect(x, y, 1, 1); }
    else if (u === 2 && v === 2) { ctx.fillStyle = PAL.backDot; ctx.fillRect(x, y, 1, 1); }
  }
  // gold centre emblem
  const cx = w >> 1, cy = h >> 1, r = size === 'S' ? 2 : size === 'M' ? 3 : 4;
  for (let dy = -r; dy <= r; dy++) {
    const span = r - Math.abs(dy);
    ctx.fillStyle = PAL.border; ctx.fillRect(cx - span - 1, cy + dy, span * 2 + 3, 1);
  }
  for (let dy = -r + 1; dy <= r - 1; dy++) {
    const span = r - 1 - Math.abs(dy);
    ctx.fillStyle = PAL.gold; ctx.fillRect(cx - span, cy + dy, span * 2 + 1, 1);
  }
  ctx.fillStyle = PAL.stockShade;
  ctx.fillRect(w - 2, 2, 1, h - 3); ctx.fillRect(2, h - 2, w - 3, 1);
  return c;
}

const cache = new Map();
export function cardSprite(card, size = 'S') {
  const key = card ? `${card.rank}${card.suit}${size}` : `back${size}`;
  let s = cache.get(key);
  if (!s) { s = card ? buildFace(card, size) : buildBack(size); cache.set(key, s); }
  return s;
}
export const CARD_SIZES = SIZES;
