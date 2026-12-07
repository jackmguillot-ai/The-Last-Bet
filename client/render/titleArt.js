// The game's logo, painted into a low-res canvas so it shares the pixel
// grid and palette with the room: blood-red distressed serif, dark outline,
// diamond ornaments and a few drips.
import { fbm, hash2 } from './noise.js';
import { SCALE } from './layout.js';

// Painted at render resolution (SCALE x); c.lw / c.lh give its size in layout units.
export function paintTitle(fontFamily = 'Rye, Georgia, serif') {
  const W = 230, H = 104;
  const c = document.createElement('canvas');
  c.width = W * SCALE; c.height = H * SCALE;
  c.lw = W; c.lh = H;
  const ctx = c.getContext('2d');
  ctx.scale(SCALE, SCALE);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const cx = W / 2;

  const lines = [
    { text: 'THE', size: 22, y: 33 },
    { text: 'LAST BET', size: 44, y: 80 },
  ];
  const fit = (l) => {
    ctx.font = `${l.size}px ${fontFamily}`;
    const w = ctx.measureText(l.text).width;
    if (w > W - 10) l.size = Math.floor(l.size * (W - 10) / w);
    ctx.font = `${l.size}px ${fontFamily}`;
  };

  // dark outline / drop shadow
  for (const l of lines) {
    fit(l);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0a0202'; ctx.lineWidth = 5;
    ctx.strokeText(l.text, cx + 1, l.y + 2);
    ctx.strokeStyle = '#1e0504'; ctx.lineWidth = 3;
    ctx.strokeText(l.text, cx, l.y);
  }
  // red fill
  for (const l of lines) {
    fit(l);
    const g = ctx.createLinearGradient(0, l.y - l.size * 0.8, 0, l.y);
    g.addColorStop(0, '#f05038'); g.addColorStop(0.45, '#c42a1e'); g.addColorStop(1, '#6e0c0a');
    ctx.fillStyle = g;
    ctx.fillText(l.text, cx, l.y);
  }

  // ornaments: diamonds and rules like an old casino sign
  const diamond = (x, y, r) => {
    ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r * 0.7, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r * 0.7, y); ctx.closePath();
    ctx.fillStyle = '#1e0504'; ctx.fill();
    ctx.beginPath(); ctx.moveTo(x, y - r + 1.5); ctx.lineTo(x + r * 0.7 - 1, y); ctx.lineTo(x, y + r - 1.5); ctx.lineTo(x - r * 0.7 + 1, y); ctx.closePath();
    ctx.fillStyle = '#b8261c'; ctx.fill();
  };
  ctx.fillStyle = '#1e0504'; ctx.fillRect(14, 88, W - 28, 4);
  ctx.fillStyle = '#9a1e16'; ctx.fillRect(15, 89, W - 30, 2);
  diamond(cx, 90, 7);
  diamond(cx + 46, 18, 5);
  ctx.fillStyle = '#1e0504'; ctx.fillRect(30, 40, 52, 3); ctx.fillRect(W - 82, 40, 52, 3);
  ctx.fillStyle = '#7a1610'; ctx.fillRect(31, 41, 50, 1); ctx.fillRect(W - 81, 41, 50, 1);

  // grunge: erode, speckle, add drips
  const PW = W * SCALE, PH = H * SCALE;
  const img = ctx.getImageData(0, 0, PW, PH);
  const d = img.data;
  for (let Y = 0; Y < PH; Y++) {
    for (let X = 0; X < PW; X++) {
      const i = (Y * PW + X) * 4;
      if (!d[i + 3]) continue;
      const x = X / SCALE, y = Y / SCALE;
      const n = fbm(x * 0.13, y * 0.13, 7) * 0.85 + fbm(x * 0.5, y * 0.5, 17) * 0.15;
      const fine = hash2(X, Y, 3);
      if (n > 0.66 && fine > 0.25) { d[i + 3] = 0; continue; }
      if (fine > 0.94 && d[i] > 80) { d[i] *= 0.45; d[i + 1] *= 0.4; d[i + 2] *= 0.4; }
      const k = 0.78 + n * 0.4;
      d[i] = Math.min(255, d[i] * k); d[i + 1] *= k; d[i + 2] *= k;
    }
  }
  ctx.putImageData(img, 0, 0);
  // drips from the bottom of the letters
  for (const [x, len] of [[44, 9], [71, 5], [104, 12], [139, 6], [168, 10], [196, 4]]) {
    ctx.fillStyle = '#5a0a08'; ctx.fillRect(x, 80, 1.5, len);
    ctx.fillStyle = '#8a1410'; ctx.fillRect(x - 0.5, 80 + len, 2.5, 2);
  }
  return c;
}

// A smaller copy of the logo for the menu: smooth downscale, then snap alpha
// back to hard pixel edges so it still sits on the low-res grid.
export function scaleTitle(src, s) {
  const c = document.createElement('canvas');
  c.width = Math.round(src.width * s); c.height = Math.round(src.height * s);
  c.lw = Math.round(src.lw * s); c.lh = Math.round(src.lh * s);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, c.width, c.height);
  const img = ctx.getImageData(0, 0, c.width, c.height), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    if (a < 110) { d[i + 3] = 0; continue; }
    const k = 255 / a; d[i] = Math.min(255, d[i] * k); d[i + 1] = Math.min(255, d[i + 1] * k); d[i + 2] = Math.min(255, d[i + 2] * k); d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}
