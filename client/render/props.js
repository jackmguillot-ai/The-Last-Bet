// Animated props: albedo parts that move (clock, cameras, lamp) and the
// emissive layer (neon, exit sign, TV, candles, window rain & lightning).
import { W, H, SCALE, LAMP, CLOCK, CAMERAS, WINDOW, TV, SHRINE, EXIT_SIGN, BAR_LAMP, NEON, SCONCE } from './layout.js';
import { drawNeonText } from './roomPainter.js';
import { drawPixelText } from './pixelFont.js';
import { seededRandom } from './noise.js';

// --------------------------------------------------------------- clock
// The clock is stuck at 11:59. The second hand ticks... and sometimes ticks back.
export function drawClockHands(ctx, t, fx) {
  const { x, y, r } = CLOCK;
  const sec = fx.clockSecond;
  const hand = (ang, len, w, col) => {
    ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.sin(ang) * len, y - Math.cos(ang) * len); ctx.stroke();
  };
  const minuteAng = (59 / 60) * Math.PI * 2 + sec * 0.0003;
  const hourAng = (11 + 59 / 60) / 12 * Math.PI * 2;
  hand(hourAng, r * 0.5, 1.6, '#120c0a');
  hand(minuteAng, r * 0.78, 1.1, '#120c0a');
  hand((sec / 60) * Math.PI * 2, r * 0.85, 0.5, '#7a1010');
  ctx.fillStyle = '#2a1a10'; ctx.fillRect(x - 1, y - 1, 2, 2);
  // pendulum behind the little glass window
  const swing = Math.sin(t * Math.PI) * 0.35;
  const px = x, py = y + r + 1;
  ctx.strokeStyle = '#8a6a3a'; ctx.lineWidth = 0.6;
  ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + Math.sin(swing) * 14, py + Math.cos(swing) * 14); ctx.stroke();
  ctx.fillStyle = '#b08a40';
  ctx.beginPath(); ctx.arc(px + Math.sin(swing) * 15, py + Math.cos(swing) * 15, 2.2, 0, Math.PI * 2); ctx.fill();
}

// --------------------------------------------------------------- cameras
export function drawCameras(ctx, t, fx) {
  CAMERAS.forEach((cam, i) => {
    const ang = fx.cameraAngles[i];
    ctx.save();
    // ceiling mount
    ctx.fillStyle = '#2a2624'; ctx.fillRect(cam.x - 1, cam.y - 6, 2, 6);
    ctx.fillStyle = '#4a4440'; ctx.fillRect(cam.x - 3, cam.y - 7, 6, 2);
    ctx.translate(cam.x, cam.y + 1);
    ctx.rotate(ang);
    ctx.scale(cam.dir, 1);
    // housing
    const g = ctx.createLinearGradient(0, -3, 0, 4);
    g.addColorStop(0, '#9a948c'); g.addColorStop(0.5, '#5a5550'); g.addColorStop(1, '#25221f');
    ctx.fillStyle = g;
    ctx.fillRect(-4, -3, 13, 6);
    ctx.fillStyle = '#6a645e'; ctx.fillRect(-5, -4, 15, 1.5); // sun hood
    ctx.fillStyle = '#0a0a0c'; ctx.fillRect(9, -2, 2, 4);     // lens
    ctx.fillStyle = '#3a3a44'; ctx.fillRect(9, -1, 1, 1);
    ctx.restore();
  });
}
export function drawCameraLeds(ctx, t, fx) {
  CAMERAS.forEach((cam, i) => {
    const on = (Math.sin(t * 3 + i * 1.7) > 0.2) ? 1 : 0.25;
    const ang = fx.cameraAngles[i];
    const lx = cam.x + Math.cos(ang) * 2 * cam.dir - Math.sin(ang) * -1;
    const ly = cam.y + 1 + Math.sin(ang) * 2 - 1;
    ctx.fillStyle = `rgba(255,40,30,${on})`;
    ctx.fillRect(Math.round(lx), Math.round(ly), 1, 1);
    ctx.fillStyle = `rgba(255,60,40,${on * 0.35})`;
    ctx.fillRect(Math.round(lx) - 1, Math.round(ly) - 1, 3, 3);
  });
}

// --------------------------------------------------------------- lamp
export function lampOffset(fx) {
  return fx.lampSway; // px offset of the shade
}
export function drawLamp(ctx, t, fx) {
  const sx = LAMP.x + fx.lampSway;
  const top = 0, shadeTop = 15, shadeBot = 34;
  // cord
  ctx.strokeStyle = '#0c0807'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(LAMP.x, top); ctx.lineTo(sx, shadeTop - 3); ctx.stroke();
  // cap
  ctx.fillStyle = '#3a3028'; ctx.fillRect(sx - 3, shadeTop - 4, 6, 4);
  // dome shade
  ctx.beginPath();
  ctx.moveTo(sx - 4, shadeTop);
  ctx.bezierCurveTo(sx - 12, shadeTop + 2, sx - 22, shadeBot - 8, sx - 25, shadeBot);
  ctx.lineTo(sx + 25, shadeBot);
  ctx.bezierCurveTo(sx + 22, shadeBot - 8, sx + 12, shadeTop + 2, sx + 4, shadeTop);
  ctx.closePath();
  const g = ctx.createLinearGradient(sx - 25, 0, sx + 25, 0);
  g.addColorStop(0, '#1e1a16'); g.addColorStop(0.35, '#6a5e50'); g.addColorStop(0.5, '#8a7c6a'); g.addColorStop(1, '#141210');
  ctx.fillStyle = g; ctx.fill();
  // rust & dents
  ctx.fillStyle = 'rgba(90,40,15,0.5)';
  ctx.fillRect(sx - 14, shadeTop + 9, 3, 2); ctx.fillRect(sx + 8, shadeTop + 11, 4, 2); ctx.fillRect(sx - 2, shadeTop + 5, 2, 3);
  ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fillRect(sx + 15, shadeTop + 14, 3, 3);
  // rim
  ctx.fillStyle = '#2a2420'; ctx.fillRect(sx - 26, shadeBot - 1, 52, 2);
  ctx.fillStyle = '#9a8a76'; ctx.fillRect(sx - 24, shadeBot - 1, 48, 0.6);
}
export function drawLampEmissive(ctx, t, fx) {
  const sx = LAMP.x + fx.lampSway;
  const k = fx.lamp;
  // inner glow of the shade
  const g = ctx.createRadialGradient(sx, 35, 1, sx, 35, 22);
  g.addColorStop(0, `rgba(255,226,170,${0.7 * k})`);
  g.addColorStop(0.35, `rgba(220,150,80,${0.28 * k})`);
  g.addColorStop(1, 'rgba(200,110,50,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.ellipse(sx, 35.5, 22, 2.2, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = `rgba(255,248,225,${k})`;
  ctx.beginPath(); ctx.ellipse(sx, 35, 3.5, 1.3, 0, 0, Math.PI * 2); ctx.fill();
  // faint rim catch-light on the shade edge
  ctx.fillStyle = `rgba(140,100,60,${0.25 * k})`;
  ctx.fillRect(sx - 24, 33, 48, 0.8);
}

// --------------------------------------------------------------- bar lamp
export function drawBarLamp(ctx) {
  const { x, y } = BAR_LAMP;
  ctx.strokeStyle = '#100a08'; ctx.lineWidth = 0.7;
  ctx.beginPath(); ctx.moveTo(x, NEON.y + 22); ctx.lineTo(x, y - 4); ctx.stroke();
  ctx.fillStyle = '#5a1410';
  ctx.beginPath(); ctx.moveTo(x - 2, y - 5); ctx.lineTo(x + 2, y - 5); ctx.lineTo(x + 7, y + 1); ctx.lineTo(x - 7, y + 1); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#8a2a1a'; ctx.fillRect(x - 3, y - 4, 2, 4);
}
export function drawBarLampEmissive(ctx, fx) {
  const { x, y } = BAR_LAMP;
  const k = fx && fx.bar != null ? fx.bar : 0.8;
  const g = ctx.createRadialGradient(x, y + 1.5, 0.5, x, y + 1.5, 7);
  g.addColorStop(0, `rgba(255,170,100,${0.5 * k})`);
  g.addColorStop(1, 'rgba(255,80,30,0)');
  ctx.fillStyle = g; ctx.fillRect(x - 9, y - 1, 18, 10);
}

// --------------------------------------------------------------- neon & exit
export function drawNeon(ctx, fonts, fx) {
  if (fx.neon <= 0.02) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, fx.neon);
  drawNeonText(ctx, fonts, { color: '#ff2d3c', letterMask: fx.neonLetters });
  ctx.restore();
}
export function drawExitSign(ctx, fx) {
  const w = 15;
  const k = fx.exit;
  drawPixelText(ctx, 'EXIT', EXIT_SIGN.x - Math.floor(w / 2), EXIT_SIGN.y - 3, `rgba(255,50,40,${k})`);
  ctx.fillStyle = `rgba(120,10,8,${0.25 * k})`;
  ctx.fillRect(EXIT_SIGN.x - 11, EXIT_SIGN.y - 4, 22, 7);
}

// --------------------------------------------------------------- TV
const tvRand = seededRandom(9);
let tvCanvas = null;
export function drawTV(ctx, t, fx) {
  const { x, y, w, h } = TV;
  // snow is generated at render resolution in a small canvas, then drawn in
  if (!tvCanvas) { tvCanvas = document.createElement('canvas'); tvCanvas.width = w * SCALE; tvCanvas.height = h * SCALE; }
  const tc = tvCanvas.getContext('2d');
  const TWp = w * SCALE, THp = h * SCALE;
  const img = tc.createImageData(TWp, THp);
  const d = img.data;
  const bar = ((t * 9) % (h + 10)) - 5;
  const k = fx.tv;
  for (let yy = 0; yy < THp; yy++) {
    const vy = yy / SCALE;
    const band = (Math.abs(vy - bar) < 2 ? 1.6 : 1) * (1 + Math.sin(vy * 2.2 + t * 40) * 0.08);
    for (let xx = 0; xx < TWp; xx++) {
      const vxx = xx / SCALE;
      const edge = Math.min(vxx, w - vxx, vy, h - vy);
      const corner = edge < 1 ? 0.35 : edge < 2.5 ? 0.75 : 1; // curved CRT glass darkens at the rim
      const v = tvRand() * 150 * k * band * corner;
      const i = (yy * TWp + xx) * 4;
      d[i] = v * 0.75; d[i + 1] = v * 0.85; d[i + 2] = v; d[i + 3] = 255;
    }
  }
  tc.putImageData(img, 0, 0);
  ctx.drawImage(tvCanvas, x, y, w, h);
  // subliminal frame: a grin in the static, very rarely
  if (fx.tvGhost > 0) {
    ctx.fillStyle = `rgba(230,230,240,${0.6 * fx.tvGhost})`;
    ctx.beginPath(); ctx.ellipse(x + w / 2, y + h / 2 + 2, 9, 3.5, 0, 0, Math.PI); ctx.fill();
    ctx.fillStyle = `rgba(0,0,0,${0.8 * fx.tvGhost})`;
    for (let i = -4; i <= 4; i++) ctx.fillRect(x + w / 2 + i * 2, y + h / 2 + 2, 0.6, 3);
    ctx.fillStyle = `rgba(255,255,255,${0.7 * fx.tvGhost})`;
    ctx.fillRect(x + w / 2 - 6, y + h / 2 - 5, 2, 2); ctx.fillRect(x + w / 2 + 4, y + h / 2 - 5, 2, 2);
  }
}

// --------------------------------------------------------------- candles
const CANDLES = [[-9, 9], [-6, 6], [7, 11], [10, 5]];
export function drawCandleFlames(ctx, t, fx) {
  CANDLES.forEach(([cx, hgt], i) => {
    const fx0 = SHRINE.x + cx;
    const fy = SHRINE.y + 3 - hgt - 1;
    const wob = Math.sin(t * 9 + i * 2.1) * 0.5 + Math.sin(t * 23 + i) * 0.3;
    const hgtF = 2.6 + Math.sin(t * 13 + i * 3) * 0.6;
    ctx.fillStyle = 'rgba(255,120,30,0.16)';
    ctx.beginPath(); ctx.ellipse(fx0 + wob * 0.5, fy - 1.5, 1.8, 2.6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,150,50,0.75)';
    ctx.beginPath(); ctx.moveTo(fx0 - 1, fy); ctx.quadraticCurveTo(fx0 + wob, fy - hgtF * 1.2, fx0 + wob * 0.8, fy - hgtF); ctx.quadraticCurveTo(fx0 + wob, fy - hgtF * 0.5, fx0 + 1, fy); ctx.fill();
    ctx.fillStyle = 'rgba(255,245,200,1)';
    ctx.fillRect(fx0 - 0.5 + wob * 0.3, fy - 1.6, 1, 1.4);
  });
}

// --------------------------------------------------------------- window
export class RainWindow {
  constructor() {
    const rnd = seededRandom(21);
    this.streaks = Array.from({ length: 46 }, () => ({ x: rnd() * (WINDOW.w + 20) - 10, y: rnd() * WINDOW.h, v: 90 + rnd() * 70, l: 3 + rnd() * 4 }));
    this.drops = Array.from({ length: 16 }, () => ({ x: rnd() * WINDOW.w, y: rnd() * WINDOW.h, v: 0, wait: rnd() * 4, r: 0.6 + rnd() * 0.6 }));
    this.rnd = rnd;
  }
  update(dt) {
    for (const s of this.streaks) {
      s.y += s.v * dt; s.x -= s.v * 0.18 * dt;
      if (s.y > WINDOW.h) { s.y -= WINDOW.h + 6; s.x = this.rnd() * (WINDOW.w + 20) - 4; }
    }
    for (const d of this.drops) {
      if (d.wait > 0) { d.wait -= dt; continue; }
      d.v = Math.min(22, d.v + 30 * dt * (0.4 + this.rnd()));
      d.y += d.v * dt;
      if (this.rnd() < dt * 1.5) { d.v = 0; d.wait = this.rnd() * 0.8; }
      if (d.y > WINDOW.h) { d.y = -2; d.x = this.rnd() * WINDOW.w; d.wait = this.rnd() * 3; d.v = 0; }
    }
  }
  drawEmissive(ctx, t, fx) {
    const { x, y, w, h } = WINDOW;
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    // night sky with a distant street lamp at pavement level
    const sky = ctx.createLinearGradient(0, y, 0, y + h);
    sky.addColorStop(0, '#060b14'); sky.addColorStop(1, '#0d131b');
    ctx.fillStyle = sky; ctx.fillRect(x, y, w, h);
    const sl = ctx.createRadialGradient(x + w * 0.78, y + h - 2, 0, x + w * 0.78, y + h - 2, 20);
    sl.addColorStop(0, 'rgba(200,150,80,0.35)'); sl.addColorStop(1, 'rgba(200,150,80,0)');
    ctx.fillStyle = sl; ctx.fillRect(x, y, w, h);
    // pavement line and passing feet silhouettes? keep: puddle glints
    ctx.fillStyle = 'rgba(40,50,60,0.9)'; ctx.fillRect(x, y + h - 5, w, 5);
    ctx.fillStyle = 'rgba(200,160,90,0.35)'; ctx.fillRect(x + w * 0.7, y + h - 4, 8, 1);
    // rain streaks
    ctx.strokeStyle = 'rgba(130,155,185,0.32)'; ctx.lineWidth = 0.6;
    ctx.beginPath();
    for (const s of this.streaks) { ctx.moveTo(x + s.x, y + s.y); ctx.lineTo(x + s.x + s.l * 0.18, y + s.y - s.l); }
    ctx.stroke();
    // drops on the glass with trails
    for (const d of this.drops) {
      ctx.fillStyle = 'rgba(150,180,210,0.18)'; ctx.fillRect(x + d.x, y + d.y - 6, 0.7, 6);
      ctx.fillStyle = 'rgba(200,220,240,0.7)'; ctx.fillRect(x + d.x - 0.3, y + d.y, d.r + 0.4, d.r + 0.4);
    }
    // lightning
    if (fx.lightning > 0) {
      ctx.fillStyle = `rgba(220,232,255,${Math.min(1, fx.lightning)})`;
      ctx.fillRect(x, y, w, h);
    }
    ctx.restore();
    // cut out the muntins
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillRect(x + w / 2 - 1, y, 2, h);
    ctx.fillRect(x, y + h / 2 - 1, w, 2);
    ctx.restore();
  }
}

// --------------------------------------------------------------- wall sconce
export function drawSconce(ctx) {
  const { x, y } = SCONCE;
  ctx.fillStyle = '#5a4424'; ctx.fillRect(x - 2, y + 4, 4, 6);       // back plate
  ctx.fillStyle = '#8a6a34'; ctx.fillRect(x - 1, y + 2, 2, 3);       // arm
  ctx.fillStyle = 'rgba(200,170,120,0.55)';                          // frosted tulip shade
  ctx.beginPath(); ctx.moveTo(x - 3, y - 3); ctx.lineTo(x + 3, y - 3); ctx.lineTo(x + 2, y + 2); ctx.lineTo(x - 2, y + 2); ctx.closePath(); ctx.fill();
}
export function drawSconceEmissive(ctx, fx) {
  const { x, y } = SCONCE;
  const k = 0.75 + 0.25 * fx.lamp;
  const g = ctx.createRadialGradient(x, y, 0, x, y, 6);
  g.addColorStop(0, `rgba(255,210,140,${0.9 * k})`); g.addColorStop(1, 'rgba(255,150,70,0)');
  ctx.fillStyle = g; ctx.fillRect(x - 6, y - 6, 12, 12);
}
