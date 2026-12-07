// A tiny 3x5 bitmap font for in-world signage and card faces.
const G = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110',
  E: '111100110100111', I: '111010010010111', J: '001001001101010', K: '101101110101101',
  Q: '010101101110011', T: '111010010010010', X: '101101010101101', 0: '111101101101111',
  1: '010110010010111', 2: '110001010100111', 3: '110001010001110', 4: '101101111001001',
  5: '111100110001110', 6: '011100110101010', 7: '111001010010010', 8: '010101010101010',
  9: '010101011001110',
};
export function drawPixelText(ctx, text, x, y, color, scale = 1) {
  ctx.fillStyle = color;
  let cx = x;
  for (const ch of String(text).toUpperCase()) {
    const g = G[ch];
    if (g) {
      for (let i = 0; i < 15; i++) if (g[i] === '1') ctx.fillRect(cx + (i % 3) * scale, y + Math.floor(i / 3) * scale, scale, scale);
    }
    cx += 4 * scale;
  }
}
export function pixelTextWidth(text, scale = 1) {
  return String(text).length * 4 * scale - scale;
}
// 5x5 suit glyphs.
const SUIT = {
  spades: '0010001110111110010001110', hearts: '0101011111111110111000100',
  diamonds: '0010001110111110111000100', clubs: '0111001110111110010001110',
};
export function drawSuit(ctx, suit, x, y, color, scale = 1) {
  const g = SUIT[suit];
  if (!g) return;
  ctx.fillStyle = color;
  for (let i = 0; i < 25; i++) if (g[i] === '1') ctx.fillRect(x + (i % 5) * scale, y + Math.floor(i / 5) * scale, scale, scale);
}
