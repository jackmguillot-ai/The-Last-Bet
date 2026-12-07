// The Last Bet palette + fast quantization LUT.
// Colors are indexed through a gamma-spaced 32^3 lookup so dark tones keep
// detail. Ordered (Bayer) dithering gives the pixel-art grain.
import { hexToRgb } from './noise.js';

const RAMPS = [
  // warm blacks -> bone
  '#040203 #090506 #0f090a #160e0e #1e1413 #281a18 #33221e #412b25 #51352c #644235 #7a5240 #93664e #ad7d60 #c59775 #dbb391 #ecceb0 #f7e6cf',
  // blood reds
  '#170405 #240607 #330909 #460c0c #5c100f #741512 #8e1c16 #aa251b #c63224 #e04532 #f26446 #ff8a66',
  // cold greys / steel
  '#0a0a0e #121218 #1b1a22 #25242d #312f39 #3e3b47 #4e4a56 #615c67 #77717b #8f8891 #aaa2a8 #c6bfc2 #e0dad9',
  // amber / brass / candle
  '#2a1806 #3f2508 #57340b #72460f #8f5a15 #ad701d #c98a2a #e0a63c #f0c25a #fbdc86 #fff1c0',
  // sickly flesh
  '#3a2824 #563c33 #735043 #8f6754 #ab8068 #c49a7f #d9b499 #e9cdb5',
  // living / dead skin: warm flesh, flushed pinks, bruised and waxen tones
  '#2e1a16 #4a2a22 #66392c #82493a #9c5a46 #b46e56 #c98568 #da9c7e #e7b496 #f2cbb0',
  '#7a4448 #985858 #b46e6c #c98a84 #dca8a0',
  '#4a3a44 #6a5862 #8c7a80 #b0a29e #cfc3ba',
  '#5a5030 #7a6e42 #9a8c58 #b8a874',
  // bottle greens / mould
  '#0d120d #162016 #213021 #2f4130 #435640 #5c6f50',
  // night blue / rain / tv
  '#070b13 #0d1522 #152235 #20324b #2e4664 #435e80 #62809f #8aa5c0 #b8cde0 #e2edf6 #ffffff',
  // neon pinks
  '#ff2d3c #ff5c63 #ff8f91 #ffc4c0',
  // purple shadow
  '#140b14 #1e1220 #2a1a2c #38233a',
];

export const PALETTE = RAMPS.join(' ').split(/\s+/).filter(Boolean).map(hexToRgb);

export const LEVELS = 32;
// gamma lookup: byte value -> fractional LUT index.
export const GAMMA_IDX = new Float32Array(256);
for (let v = 0; v < 256; v++) GAMMA_IDX[v] = Math.sqrt(v / 255) * (LEVELS - 1);
export const LEVEL_VALUE = new Uint8Array(LEVELS);
for (let i = 0; i < LEVELS; i++) LEVEL_VALUE[i] = Math.round(Math.pow(i / (LEVELS - 1), 2) * 255);

// LUT: packed RGB for each gamma cell.
export const LUT_R = new Uint8Array(LEVELS ** 3);
export const LUT_G = new Uint8Array(LEVELS ** 3);
export const LUT_B = new Uint8Array(LEVELS ** 3);

(function buildLut() {
  const pal = PALETTE;
  const n = pal.length;
  for (let ri = 0; ri < LEVELS; ri++) {
    const r = LEVEL_VALUE[ri];
    for (let gi = 0; gi < LEVELS; gi++) {
      const g = LEVEL_VALUE[gi];
      for (let bi = 0; bi < LEVELS; bi++) {
        const b = LEVEL_VALUE[bi];
        let best = 0, bestD = Infinity;
        for (let k = 0; k < n; k++) {
          const p = pal[k];
          // "redmean" weighted distance in a softened space.
          const rm = (r + p[0]) * 0.5;
          const dr = r - p[0], dg = g - p[1], db = b - p[2];
          const d = (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
          if (d < bestD) { bestD = d; best = k; }
        }
        const idx = (ri * LEVELS + gi) * LEVELS + bi;
        LUT_R[idx] = pal[best][0];
        LUT_G[idx] = pal[best][1];
        LUT_B[idx] = pal[best][2];
      }
    }
  }
})();

// 4x4 Bayer matrix, centered in [-0.5, 0.5).
export const BAYER4 = new Float32Array([0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => v / 16 - 0.47));

// Quantize an ImageData in place (used for UI portraits).
export function quantizeImageData(img, dither = 0.9, limited = true) {
  const d = img.data, w = img.width;
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    if (d[i + 3] === 0) continue;
    const x = p % w, y = (p / w) | 0;
    const bo = BAYER4[(x & 3) + ((y & 3) << 2)] * dither;
    let ri = Math.round(GAMMA_IDX[d[i]] + bo), gi = Math.round(GAMMA_IDX[d[i + 1]] + bo), bi = Math.round(GAMMA_IDX[d[i + 2]] + bo);
    ri = ri < 0 ? 0 : ri > 31 ? 31 : ri; gi = gi < 0 ? 0 : gi > 31 ? 31 : gi; bi = bi < 0 ? 0 : bi > 31 ? 31 : bi;
    if (limited) {
      const idx = (ri * LEVELS + gi) * LEVELS + bi;
      d[i] = LUT_R[idx]; d[i + 1] = LUT_G[idx]; d[i + 2] = LUT_B[idx];
    } else {
      d[i] = LEVEL_VALUE[ri]; d[i + 1] = LEVEL_VALUE[gi]; d[i + 2] = LEVEL_VALUE[bi];
    }
  }
  return img;
}
