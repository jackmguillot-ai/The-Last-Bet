// Procedural painter for the seated characters. Everything is drawn in
// local units with the origin on the table rim (y grows downward, the
// body rises into negative y). The caller translates/scales.
//
//   drawChair(ctx, o)            high-backed leather chair (behind body)
//   drawCharacterBody(ctx, look, o)   torso + head (behind the table)
//   drawCharacterHands(ctx, look, o)  forearms + hands (on the felt)
//   drawCharacterEmissive(ctx, look, o)  cigarette ember, glints
//   characterSmokePoint(look, o) -> {x,y} local
//
// o = { t, breath, blink, turn (-1..1), sheet (bool), lean (0..1), tap }
import { shade, mix, hexToRgb, rgb } from './noise.js';

const TAU = Math.PI * 2;
const BUILD_W = { slim: 17, normal: 20, broad: 25 };

function ellipse(ctx, x, y, rx, ry, rot = 0) {
  ctx.beginPath(); ctx.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), rot, 0, TAU);
}
function lin(ctx, x0, y0, x1, y1, stops) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [o, c] of stops) g.addColorStop(o, c);
  return g;
}
function rad(ctx, x, y, r0, r1, stops, x1 = x, y1 = y) {
  const g = ctx.createRadialGradient(x, y, r0, x1, y1, r1);
  for (const [o, c] of stops) g.addColorStop(o, c);
  return g;
}

export function headPos(look, o) {
  const breath = Math.sin((o.t || 0) * 1.6 + (o.phase || 0)) * 0.6;
  const lean = o.lean || 0;
  // headDX/headDY: gesture offsets (nod, laugh); shoulderDY: shrug
  return { x: (o.turn || 0) * 1.2 + (o.headDX || 0), y: -57 + breath * 0.5 + lean * 4 + (o.headDY || 0) + (o.shoulderDY || 0) * 0.8, breath };
}

// ---------------------------------------------------------------- chair
export function drawChair(ctx, o = {}) {
  const top = -74;
  ctx.save();
  // frame
  ctx.beginPath();
  ctx.moveTo(-25, 2); ctx.lineTo(-25, top + 16);
  ctx.quadraticCurveTo(-25, top, 0, top - 3);
  ctx.quadraticCurveTo(25, top, 25, top + 16);
  ctx.lineTo(25, 2); ctx.closePath();
  ctx.fillStyle = lin(ctx, -25, 0, 25, 0, [[0, '#24120a'], [0.5, '#4a2a16'], [1, '#1a0c06']]);
  ctx.fill();
  // tufted leather panel
  ctx.beginPath();
  ctx.moveTo(-21, 2); ctx.lineTo(-21, top + 17);
  ctx.quadraticCurveTo(-21, top + 4, 0, top + 1);
  ctx.quadraticCurveTo(21, top + 4, 21, top + 17);
  ctx.lineTo(21, 2); ctx.closePath();
  ctx.fillStyle = rad(ctx, -4, top + 18, 2, 40, [[0, '#6a2218'], [0.6, '#40120c'], [1, '#220806']]);
  ctx.fill();
  ctx.clip();
  // diamond tufting
  for (let row = 0; row < 7; row++) {
    for (let col = -3; col <= 3; col++) {
      const bx = col * 7 + (row % 2 ? 3.5 : 0);
      const by = top + 10 + row * 9;
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ellipse(ctx, bx, by + 1, 3.4, 2.2); ctx.fill();
      ctx.fillStyle = 'rgba(255,180,140,0.08)';
      ellipse(ctx, bx - 1, by - 2.5, 2.6, 1.6); ctx.fill();
      ctx.fillStyle = '#120403';
      ctx.fillRect(bx - 0.6, by - 0.6, 1.2, 1.2);
    }
  }
  // wear on the leather
  ctx.fillStyle = 'rgba(140,90,70,0.18)';
  ellipse(ctx, 6, top + 24, 6, 4, 0.4); ctx.fill();
  ctx.restore();
  // brass studs on the frame edge
  ctx.fillStyle = '#9a7a3a';
  for (let i = 0; i < 9; i++) {
    const a = Math.PI + (i / 8) * Math.PI;
    ctx.fillRect(Math.cos(a) * 23 - 0.5, top + 14 + Math.sin(a) * 15 - 0.5, 1, 1);
  }
}

// ---------------------------------------------------------------- body
export function drawCharacterBody(ctx, look, o = {}) {
  if (o.sheet) return drawSheet(ctx, look, o);
  const W = BUILD_W[look.build] || 20;
  const hp = headPos(look, o);
  const sh = -40 + hp.breath * 0.6 + (o.lean || 0) * 3 + (o.shoulderDY || 0);
  const coat = look.coat.color;
  const trim = look.coat.trim || shade(coat, 0.7);

  // --- torso silhouette
  ctx.beginPath();
  ctx.moveTo(-W - 2, 6);
  ctx.lineTo(-W - 1, sh + 11);
  ctx.quadraticCurveTo(-W - 1, sh + 1, -W + 7, sh - 1);
  ctx.lineTo(-5, sh - 4);
  ctx.lineTo(5, sh - 4);
  ctx.lineTo(W - 7, sh - 1);
  ctx.quadraticCurveTo(W + 1, sh + 1, W + 1, sh + 11);
  ctx.lineTo(W + 2, 6);
  ctx.closePath();
  ctx.fillStyle = lin(ctx, 0, sh - 4, 0, 6, [[0, shade(coat, 1.35)], [0.35, coat], [1, shade(coat, 0.45)]]);
  ctx.fill();
  // side shading (form)
  ctx.save(); ctx.clip();
  ctx.fillStyle = rad(ctx, -3, sh + 4, 2, W + 6, [[0, 'rgba(255,230,200,0.10)'], [0.6, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.45)']]);
  ctx.fillRect(-W - 3, sh - 6, 2 * W + 6, 16 - sh);
  // arm seams
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(-W + 4, sh + 5, 1, 12 - sh); ctx.fillRect(W - 5, sh + 5, 1, 12 - sh);
  ctx.restore();

  drawGarment(ctx, look, W, sh, hp);

  // --- neck
  const skin = look.skin;
  ctx.fillStyle = lin(ctx, 0, sh - 10, 0, sh - 2, [[0, shade(skin, 0.55)], [1, shade(skin, 0.8)]]);
  ctx.fillRect(hp.x - 4, sh - 11, 8, 8);
  drawNeckwear(ctx, look, sh, hp);

  // --- head
  drawHead(ctx, look, o, hp);
}

function drawGarment(ctx, look, W, sh, hp) {
  const style = look.coat.style;
  const coat = look.coat.color;
  const trim = look.coat.trim || shade(coat, 0.7);
  const shirt = look.shirt || '#c8bfae';
  if (style === 'suit' || style === 'tux' || style === 'coat' || style === 'jacket') {
    // shirt V
    ctx.beginPath();
    ctx.moveTo(-5, sh - 4); ctx.lineTo(0, sh + 16); ctx.lineTo(5, sh - 4); ctx.closePath();
    ctx.fillStyle = lin(ctx, 0, sh - 4, 0, sh + 16, [[0, shade(shirt, 1.05)], [1, shade(shirt, 0.6)]]);
    ctx.fill();
    // lapels
    const lap = style === 'tux' ? '#0a090b' : trim;
    ctx.fillStyle = lap;
    ctx.beginPath(); ctx.moveTo(-6, sh - 4); ctx.lineTo(-10, sh + 2); ctx.lineTo(-1, sh + 18); ctx.lineTo(-2.5, sh + 6); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(6, sh - 4); ctx.lineTo(10, sh + 2); ctx.lineTo(1, sh + 18); ctx.lineTo(2.5, sh + 6); ctx.closePath(); ctx.fill();
    if (style === 'tux') {
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(-9, sh + 2, 1, 6); ctx.fillRect(8, sh + 2, 1, 6);
    }
    if (style === 'coat') {
      // turned-up collar
      ctx.fillStyle = shade(coat, 0.85);
      ctx.beginPath(); ctx.moveTo(-6, sh - 3); ctx.lineTo(-9, sh - 10); ctx.lineTo(-4, sh - 8); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(6, sh - 3); ctx.lineTo(9, sh - 10); ctx.lineTo(4, sh - 8); ctx.closePath(); ctx.fill();
    }
    if (style === 'jacket') {
      ctx.fillStyle = shade(trim, 1.1);
      ctx.fillRect(-0.5, sh + 14, 1, 20);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(-W + 3, sh + 20, 8, 1); ctx.fillRect(W - 11, sh + 20, 8, 1); // pockets
    }
    // buttons
    ctx.fillStyle = shade(trim, 1.4);
    ctx.fillRect(-0.6, sh + 20, 1.2, 1.2); ctx.fillRect(-0.6, sh + 27, 1.2, 1.2);
  } else if (style === 'dress') {
    // high collar + lace
    ctx.fillStyle = shade(coat, 0.8);
    ctx.fillRect(-5, sh - 7, 10, 5);
    ctx.fillStyle = 'rgba(200,190,180,0.35)';
    for (let i = -4; i <= 4; i += 2) ctx.fillRect(i, sh - 2.5, 1, 1);
    // bodice seams
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(-6, sh + 4, 1, 30); ctx.fillRect(5, sh + 4, 1, 30);
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(-3, sh + 2, 6, 30);
  } else if (style === 'apron') {
    // undershirt sleeves are the body color; apron over the front
    ctx.fillStyle = lin(ctx, 0, sh - 2, 0, 6, [[0, shade(shirt, 1.0)], [1, shade(shirt, 0.5)]]);
    ctx.beginPath(); ctx.moveTo(-W - 1, sh + 9); ctx.quadraticCurveTo(-W, sh, -W + 7, sh - 1); ctx.lineTo(-W + 7, 6); ctx.lineTo(-W - 2, 6); ctx.fill();
    ctx.beginPath(); ctx.moveTo(W + 1, sh + 9); ctx.quadraticCurveTo(W, sh, W - 7, sh - 1); ctx.lineTo(W - 7, 6); ctx.lineTo(W + 2, 6); ctx.fill();
    ctx.fillStyle = lin(ctx, 0, sh + 4, 0, 6, [[0, shade(coat, 1.2)], [1, shade(coat, 0.55)]]);
    ctx.fillRect(-W + 5, sh + 6, 2 * W - 10, 6 - sh - 6);
    // straps
    ctx.fillStyle = shade(coat, 0.9);
    ctx.fillRect(-W + 7, sh - 1, 3, 8); ctx.fillRect(W - 10, sh - 1, 3, 8);
    // stains
    ctx.fillStyle = 'rgba(90,10,8,0.75)';
    ellipse(ctx, -5, sh + 16, 4, 3, 0.3); ctx.fill();
    ellipse(ctx, 6, sh + 24, 3, 5, -0.2); ctx.fill();
    ellipse(ctx, -2, sh + 30, 5, 2); ctx.fill();
    ctx.fillStyle = 'rgba(40,4,4,0.6)';
    ctx.fillRect(4, sh + 28, 1, 6);
  } else if (style === 'shirt') {
    // wrinkled shirt, sweat stains, open collar
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    for (let i = 0; i < 6; i++) ctx.fillRect(-W + 4 + i * 6, sh + 6 + (i % 3) * 4, 3, 0.8);
    ctx.fillStyle = 'rgba(140,120,60,0.35)';
    ellipse(ctx, -W + 4, sh + 12, 3, 5); ctx.fill();
    ellipse(ctx, W - 4, sh + 12, 3, 5); ctx.fill();
    ctx.fillStyle = shade(shirt, 0.75);
    ctx.beginPath(); ctx.moveTo(-5, sh - 4); ctx.lineTo(-8, sh + 1); ctx.lineTo(-2, sh + 3); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(5, sh - 4); ctx.lineTo(8, sh + 1); ctx.lineTo(2, sh + 3); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(-0.5, sh + 4, 1, 30);
  }
}

function drawNeckwear(ctx, look, sh, hp) {
  const tie = look.tie || { type: 'none' };
  if (tie.type === 'bow') {
    ctx.fillStyle = tie.color;
    ctx.beginPath(); ctx.moveTo(0, sh - 2); ctx.lineTo(-4.5, sh - 4.5); ctx.lineTo(-4.5, sh + 0.5); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, sh - 2); ctx.lineTo(4.5, sh - 4.5); ctx.lineTo(4.5, sh + 0.5); ctx.closePath(); ctx.fill();
    ctx.fillRect(-1, sh - 3, 2, 2);
  } else if (tie.type === 'cravat') {
    ctx.fillStyle = tie.color;
    ctx.beginPath(); ctx.moveTo(-3, sh - 4); ctx.lineTo(3, sh - 4); ctx.lineTo(2, sh + 7); ctx.lineTo(0, sh + 9); ctx.lineTo(-2, sh + 7); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,220,160,0.25)'; ctx.fillRect(-1, sh - 3, 1, 8);
    ctx.fillStyle = '#c8a040'; ctx.fillRect(-0.5, sh + 1, 1, 1); // pin
  } else if (tie.type === 'loose') {
    ctx.fillStyle = tie.color;
    ctx.save(); ctx.translate(1, sh + 1); ctx.rotate(0.15);
    ctx.fillRect(-1.5, -2, 3, 3);
    ctx.beginPath(); ctx.moveTo(-1.5, 1); ctx.lineTo(1.5, 1); ctx.lineTo(2.5, 18); ctx.lineTo(0, 20); ctx.lineTo(-2.5, 18); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  const acc = look.accessory;
  if (acc === 'pearls') {
    for (let i = 0; i < 9; i++) {
      const a = Math.PI * (0.15 + (i / 8) * 0.7);
      const px = Math.cos(a) * 5.5, py = sh - 3 + Math.sin(a) * 4;
      ctx.fillStyle = '#e8e0d0'; ctx.fillRect(px - 0.6, py - 0.6, 1.3, 1.3);
    }
  } else if (acc === 'rosary') {
    ctx.fillStyle = '#5a3a28';
    for (let i = 0; i < 11; i++) {
      const a = Math.PI * (0.1 + (i / 10) * 0.8);
      ctx.fillRect(Math.cos(a) * 6 - 0.5, sh - 3 + Math.sin(a) * 12 - 0.5, 1, 1);
    }
    ctx.fillStyle = '#c8b070';
    ctx.fillRect(-0.5, sh + 9, 1, 5); ctx.fillRect(-2, sh + 10.5, 4, 1);
  } else if (acc === 'carnation') {
    ctx.fillStyle = '#a0141a'; ellipse(ctx, -8, sh + 5, 2.2, 1.8); ctx.fill();
    ctx.fillStyle = '#e03030'; ctx.fillRect(-9, sh + 4, 1.5, 1);
    ctx.fillStyle = '#2a4020'; ctx.fillRect(-8, sh + 6.5, 1, 2);
  } else if (acc === 'scarf') {
    ctx.fillStyle = '#6a1a18';
    ctx.beginPath(); ellipse(ctx, 0, sh - 3, 7, 3); ctx.fill();
    ctx.fillRect(2, sh - 2, 4, 14);
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(2, sh + 4, 4, 1); ctx.fillRect(2, sh + 8, 4, 1);
  }
}

function drawHead(ctx, look, o, hp) {
  const { x: hx, y: hy } = hp;
  const skin = look.skin;
  const f = look.face || {};
  const turn = o.turn || 0;
  const broad = look.build === 'broad';
  const rx = broad ? 9 : 8, ry = 10.2;

  // hair behind head (long styles)
  const hair = look.hair || { style: 'none' };
  if (hair.style === 'long') {
    ctx.fillStyle = hair.color;
    ctx.beginPath(); ctx.moveTo(hx - rx - 1, hy - 4); ctx.lineTo(hx - rx - 2, hy + 14); ctx.lineTo(hx + rx + 2, hy + 14); ctx.lineTo(hx + rx + 1, hy - 4); ctx.closePath(); ctx.fill();
  }
  if (hair.style === 'bun' || hair.style === 'greybun') {
    ctx.fillStyle = hair.color;
    ellipse(ctx, hx - turn * 2, hy - ry - 1.5, 4.5, 3.5); ctx.fill();
  }

  // ears
  ctx.fillStyle = shade(skin, 0.7);
  ellipse(ctx, hx - rx + 0.5 - turn * 0.8, hy + 0.5, 1.6, 2.6); ctx.fill();
  ellipse(ctx, hx + rx - 0.5 - turn * 0.8, hy + 0.5, 1.6, 2.6); ctx.fill();

  // skull / face
  ctx.beginPath();
  ctx.moveTo(hx - rx, hy - 2);
  ctx.bezierCurveTo(hx - rx, hy - ry - 2, hx + rx, hy - ry - 2, hx + rx, hy - 2);
  ctx.bezierCurveTo(hx + rx, hy + 5, hx + rx * 0.55, hy + ry, hx, hy + ry);
  ctx.bezierCurveTo(hx - rx * 0.55, hy + ry, hx - rx, hy + 5, hx - rx, hy - 2);
  ctx.closePath();
  ctx.fillStyle = rad(ctx, hx - 2 + turn * 2, hy - 5, 1, ry + 5, [[0, shade(skin, 1.15)], [0.55, skin], [1, shade(skin, 0.55)]]);
  ctx.fill();
  ctx.save(); ctx.clip();
  // under-jaw and cheek shadows (top light)
  ctx.fillStyle = 'rgba(30,10,8,0.28)';
  ellipse(ctx, hx - 4.5 + turn, hy + 3.5, 2.5, 3.5); ctx.fill();
  ellipse(ctx, hx + 4.5 + turn, hy + 3.5, 2.5, 3.5); ctx.fill();
  ctx.fillStyle = 'rgba(20,6,4,0.35)';
  ctx.fillRect(hx - rx, hy + ry - 2, rx * 2, 3);
  if (f.beard === 'stubble') {
    ctx.fillStyle = 'rgba(30,22,18,0.45)';
    ctx.beginPath(); ctx.moveTo(hx - rx, hy + 1); ctx.quadraticCurveTo(hx, hy + 2.5, hx + rx, hy + 1); ctx.lineTo(hx + rx, hy + ry); ctx.lineTo(hx - rx, hy + ry); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    for (let i = 0; i < 18; i++) ctx.fillRect(hx - 6 + ((i * 37) % 12), hy + 3 + ((i * 17) % 6), 0.6, 0.6);
  }
  if (f.wrinkles) {
    ctx.fillStyle = 'rgba(40,20,14,0.35)';
    ctx.fillRect(hx - 4, hy - 6, 8, 0.5); ctx.fillRect(hx - 3, hy - 7.5, 6, 0.5);
    ctx.fillRect(hx - 5 + turn, hy + 3, 0.6, 3); ctx.fillRect(hx + 4.4 + turn, hy + 3, 0.6, 3);
  }
  if (f.freckles) {
    ctx.fillStyle = 'rgba(120,60,30,0.6)';
    for (const [dx, dy] of [[-4, 1], [-3, 2], [-5, 2.5], [3, 1], [4, 2], [5, 1.5], [-1.5, 1.5], [1.5, 1.8]]) ctx.fillRect(hx + dx + turn, hy + dy, 0.6, 0.6);
  }
  ctx.restore();

  // eyes
  const ex = 3.2, ey = hy - 1;
  const eyeX = (side) => hx + side * ex + turn * 1.6;
  const blink = o.blink;
  for (const side of [-1, 1]) {
    const cx = eyeX(side);
    // socket shadow
    ctx.fillStyle = 'rgba(40,14,10,0.45)';
    ellipse(ctx, cx, ey - 0.3, 2.4, 1.8); ctx.fill();
    if (f.shadowEyes) continue;
    if (f.mask && side === 1) continue;
    if (blink) {
      ctx.fillStyle = shade(skin, 0.5); ctx.fillRect(cx - 1.5, ey, 3, 0.7);
    } else {
      const white = f.cataract && side === -1 ? '#c8d4d8' : '#b8ad9c';
      ctx.fillStyle = white; ellipse(ctx, cx, ey, 1.5, 0.9); ctx.fill();
      if (!(f.cataract && side === -1)) {
        ctx.fillStyle = '#1a0e0a'; ctx.fillRect(cx - 0.55 + turn * 0.5, ey - 0.7, 1.1, 1.4);
      } else {
        ctx.fillStyle = 'rgba(220,235,240,0.9)'; ctx.fillRect(cx - 0.5, ey - 0.5, 1, 1);
      }
      if (f.eyeBags) { ctx.fillStyle = 'rgba(60,30,40,0.45)'; ctx.fillRect(cx - 1.5, ey + 1.2, 3, 0.7); }
    }
  }
  // brows
  const brow = f.brows || 'normal';
  if (brow !== 'none') {
    const bc = look.hair && look.hair.style !== 'bald' ? shade(look.hair.color, 0.8) : shade(skin, 0.45);
    ctx.fillStyle = bc;
    for (const side of [-1, 1]) {
      const cx = eyeX(side);
      const thick = brow === 'heavy' ? 1.3 : brow === 'thin' ? 0.55 : 0.85;
      ctx.save(); ctx.translate(cx, ey - 2.6);
      const tilt = brow === 'worried' ? side * 0.35 : brow === 'heavy' ? -side * 0.18 : 0;
      ctx.rotate(tilt);
      ctx.fillRect(-1.8, -thick / 2, 3.6, thick);
      ctx.restore();
    }
  }
  // nose
  const nx = hx + turn * 2.4;
  ctx.fillStyle = 'rgba(40,14,10,0.45)';
  ctx.fillRect(nx + (turn >= 0 ? 0.6 : -1.2), hy - 0.5, 0.7, 3.5);
  ctx.fillRect(nx - 1.2, hy + 3, 2.4, 0.8);
  ctx.fillStyle = shade(skin, 1.25);
  ctx.fillRect(nx - 0.3, hy + 1.6, 0.8, 0.8);
  // mouth
  const mx = hx + turn * 1.8, my = hy + 5.6;
  if (f.lipstick) {
    ctx.fillStyle = f.lipstick; ctx.fillRect(mx - 2, my - 0.5, 4, 1.5);
    ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fillRect(mx - 2, my + 0.2, 4, 0.4);
  } else {
    ctx.fillStyle = 'rgba(50,16,12,0.8)'; ctx.fillRect(mx - 2, my, 4, 0.75);
    ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.fillRect(mx - 1.2, my + 1.4, 2.4, 0.6);
  }
  if (f.mustache) {
    ctx.fillStyle = look.hair ? look.hair.color : '#2a1a10';
    ctx.beginPath();
    ctx.moveTo(mx, my - 1.2);
    ctx.quadraticCurveTo(mx - 3, my - 2, mx - 4.5, my - 2.6);
    ctx.quadraticCurveTo(mx - 3, my - 0.4, mx, my - 0.3);
    ctx.quadraticCurveTo(mx + 3, my - 0.4, mx + 4.5, my - 2.6);
    ctx.quadraticCurveTo(mx + 3, my - 2, mx, my - 1.2);
    ctx.fill();
  }
  if (f.scar) {
    ctx.strokeStyle = 'rgba(200,120,110,0.85)'; ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(eyeX(-1) - 1.5, ey - 4); ctx.lineTo(eyeX(-1) + 1.5, ey + 4); ctx.stroke();
  }
  if (f.sweat) {
    ctx.fillStyle = 'rgba(230,240,255,0.7)';
    ctx.fillRect(hx + 5.5, hy - 4, 0.8, 1.4); ctx.fillRect(hx - 6, hy - 1, 0.7, 1.2);
  }
  if (f.monocle) {
    ctx.strokeStyle = '#c8a050'; ctx.lineWidth = 0.6;
    ellipse(ctx, eyeX(1), ey, 2.2, 2.2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(eyeX(1) + 1.5, ey + 1.8); ctx.quadraticCurveTo(eyeX(1) + 4, ey + 8, eyeX(1) + 2, sh2(hy)); ctx.stroke();
  }
  if (f.bandage) {
    ctx.fillStyle = '#d8d0c0';
    ctx.beginPath(); ctx.moveTo(hx - rx - 0.5, hy - 5.5); ctx.lineTo(hx + rx + 0.5, hy - 7.5); ctx.lineTo(hx + rx + 0.5, hy - 4.5); ctx.lineTo(hx - rx - 0.5, hy - 2.8); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.15)'; ctx.fillRect(hx - rx, hy - 4.6, rx * 2, 0.5);
    ctx.fillStyle = '#8a1410'; ellipse(ctx, hx + 4, hy - 5.8, 1.6, 1.1); ctx.fill();
  }
  if (f.mask) {
    // porcelain half-mask on the right side of the face
    ctx.beginPath();
    ctx.moveTo(hx + turn - 0.5, hy - 9.5);
    ctx.bezierCurveTo(hx + rx + 1, hy - 10, hx + rx + 1.2, hy + 2, hx + rx - 1, hy + 6);
    ctx.lineTo(hx + turn - 0.5, hy + 8);
    ctx.closePath();
    ctx.fillStyle = rad(ctx, hx + 3, hy - 4, 0.5, 10, [[0, '#f4efe6'], [0.7, '#cfc8bc'], [1, '#8a8478']]);
    ctx.fill();
    ctx.fillStyle = '#0a0606'; ellipse(ctx, eyeX(1), ey, 1.6, 1.1); ctx.fill();
    ctx.strokeStyle = 'rgba(40,30,30,0.7)'; ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.moveTo(hx + 5, hy - 9); ctx.lineTo(hx + 4, hy - 5); ctx.lineTo(hx + 6, hy - 3); ctx.lineTo(hx + 5, hy + 1); ctx.stroke();
    ctx.fillStyle = 'rgba(120,10,10,0.8)'; ctx.fillRect(eyeX(1) - 0.3, ey + 1, 0.6, 3); // painted tear
  }

  drawHair(ctx, look, hx, hy, rx, ry, turn);
  drawHat(ctx, look, hx, hy, rx, ry, turn);

  if (look.accessory === 'toothpick') {
    ctx.strokeStyle = '#c8b080'; ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(mx + 1.5, my + 0.3); ctx.lineTo(mx + 5, my + 1.6); ctx.stroke();
  }
  if (look.smokes) {
    const sp = cigarettePoints(look, o, hp);
    ctx.strokeStyle = '#e8e0d0'; ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(sp.x0, sp.y0); ctx.lineTo(sp.x1, sp.y1); ctx.stroke();
  }
}
function sh2(hy) { return hy + 14; }

function drawHair(ctx, look, hx, hy, rx, ry, turn) {
  const hair = look.hair || { style: 'none' };
  const c = hair.color;
  ctx.fillStyle = c;
  switch (hair.style) {
    case 'bald': {
      ctx.fillStyle = 'rgba(255,240,220,0.22)';
      ellipse(ctx, hx - 2, hy - ry + 2, 3.5, 1.5, -0.3); ctx.fill();
      ctx.fillStyle = 'rgba(30,20,14,0.35)';
      ctx.fillRect(hx - rx, hy - 3, 1.5, 4); ctx.fillRect(hx + rx - 1.5, hy - 3, 1.5, 4);
      break;
    }
    case 'short': case 'slick': case 'messy': case 'long': case 'bun': case 'greybun': {
      ctx.beginPath();
      ctx.moveTo(hx - rx - 0.6, hy - 1);
      ctx.bezierCurveTo(hx - rx - 1, hy - ry - 4, hx + rx + 1, hy - ry - 4, hx + rx + 0.6, hy - 1);
      const fringe = hair.style === 'messy' ? 3.5 : hair.style === 'slick' ? 6.5 : 5.2;
      ctx.lineTo(hx + rx - 1, hy - fringe + 1);
      ctx.quadraticCurveTo(hx + turn * 2, hy - fringe - 2.5, hx - rx + 1, hy - fringe + 1);
      ctx.closePath();
      ctx.fillStyle = lin(ctx, 0, hy - ry - 3, 0, hy, [[0, shade(c, 1.6)], [0.5, c], [1, shade(c, 0.6)]]);
      ctx.fill();
      if (hair.style === 'slick') {
        ctx.fillStyle = 'rgba(255,255,255,0.28)';
        ctx.fillRect(hx - 4, hy - ry - 0.5, 6, 0.7); ctx.fillRect(hx - 3, hy - ry + 1.4, 5, 0.5);
      }
      if (hair.style === 'messy') {
        ctx.fillStyle = c;
        for (const [dx, dy] of [[-6, -1], [-3, -3], [1, -2], [4, -3], [6, 0]]) {
          ctx.beginPath(); ctx.moveTo(hx + dx - 1, hy - ry + 1); ctx.lineTo(hx + dx + 1.5, hy - ry + dy - 1); ctx.lineTo(hx + dx + 1, hy - ry + 2); ctx.fill();
        }
      }
      if (hair.style === 'greybun') {
        ctx.fillStyle = 'rgba(255,255,255,0.15)';
        for (let i = -4; i <= 4; i += 2) ctx.fillRect(hx + i, hy - ry - 1, 0.5, 4);
      }
      break;
    }
    default: break;
  }
}

function drawHat(ctx, look, hx, hy, rx, ry, turn) {
  const hat = look.hat;
  if (!hat) return;
  const c = hat.color;
  if (hat.type === 'bowler') {
    ctx.fillStyle = shade(c, 0.8);
    ellipse(ctx, hx, hy - ry + 3, rx + 4, 2.2); ctx.fill();
    ctx.fillStyle = rad(ctx, hx - 2, hy - ry - 4, 0.5, 9, [[0, shade(c, 2.2)], [0.5, c], [1, shade(c, 0.6)]]);
    ctx.beginPath(); ctx.ellipse(hx, hy - ry + 2.5, rx + 0.5, 8.5, 0, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#3a1410'; ctx.fillRect(hx - rx - 0.5, hy - ry + 0.5, 2 * rx + 1, 1.5);
  } else if (hat.type === 'wide') {
    // brim shadow over the eyes
    ctx.fillStyle = 'rgba(10,5,3,0.55)';
    ctx.fillRect(hx - rx, hy - 6, 2 * rx, 5);
    ctx.fillStyle = lin(ctx, 0, hy - 8, 0, hy - 4, [[0, shade(c, 1.3)], [1, shade(c, 0.6)]]);
    ellipse(ctx, hx, hy - ry + 4.5, rx + 9, 3); ctx.fill();
    ctx.fillStyle = rad(ctx, hx - 2, hy - ry - 3, 0.5, 9, [[0, shade(c, 1.7)], [1, shade(c, 0.7)]]);
    ctx.beginPath();
    ctx.moveTo(hx - rx + 0.5, hy - ry + 4); ctx.lineTo(hx - rx + 1.5, hy - ry - 4);
    ctx.quadraticCurveTo(hx, hy - ry - 6, hx + rx - 1.5, hy - ry - 4); ctx.lineTo(hx + rx - 0.5, hy - ry + 4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#1a120c'; ctx.fillRect(hx - rx + 0.8, hy - ry + 1.5, 2 * rx - 1.6, 1.5);
  } else if (hat.type === 'cap') {
    ctx.fillStyle = rad(ctx, hx - 2, hy - ry - 2, 0.5, 10, [[0, shade(c, 1.6)], [1, shade(c, 0.7)]]);
    ctx.beginPath(); ctx.ellipse(hx + 0.5, hy - ry + 3, rx + 1.5, 6, 0, Math.PI, 0); ctx.fill();
    ctx.fillStyle = shade(c, 0.6);
    ctx.beginPath(); ctx.ellipse(hx + turn * 2, hy - ry + 3.2, rx + 1, 1.8, 0, 0, Math.PI); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(hx - rx, hy - 5.5, 2 * rx, 1.5);
  } else if (hat.type === 'veil') {
    // small pillbox + mesh veil over the eyes
    ctx.fillStyle = shade(c, 1.4);
    ctx.fillRect(hx - 4.5 - turn, hy - ry - 2.5, 9, 4);
    ctx.fillStyle = '#3a0a10'; ctx.fillRect(hx + 2 - turn, hy - ry - 3.5, 3, 2); // little rosette
    ctx.fillStyle = 'rgba(8,4,8,0.55)';
    ctx.beginPath(); ctx.moveTo(hx - rx - 0.5, hy - ry + 1); ctx.lineTo(hx + rx + 0.5, hy - ry + 1); ctx.lineTo(hx + rx + 0.5, hy + 2); ctx.quadraticCurveTo(hx, hy + 3, hx - rx - 0.5, hy + 2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    for (let yy = hy - ry + 2; yy < hy + 2; yy += 1.5) ctx.fillRect(hx - rx, yy, 2 * rx, 0.35);
  }
}

function cigarettePoints(look, o, hp) {
  const turn = o.turn || 0;
  const mx = hp.x + turn * 1.8, my = hp.y + 5.6;
  const dir = turn >= 0 ? 1 : -1;
  const x0 = mx + dir * 1.2, y0 = my + 0.4;
  return { x0, y0, x1: x0 + dir * 4.5, y1: y0 + 1.2 };
}
export function characterSmokePoint(look, o) {
  if (!look.smokes || o.sheet) return null;
  const sp = cigarettePoints(look, o, headPos(look, o));
  return { x: sp.x1, y: sp.y1 };
}

// ---------------------------------------------------------------- hands
export function drawCharacterHands(ctx, look, o = {}) {
  if (o.sheet) return;
  const W = BUILD_W[look.build] || 20;
  const coat = look.coat.color;
  const bare = look.coat.style === 'apron';
  const sleeve = bare ? look.skin : look.coat.style === 'shirt' ? look.shirt : coat;
  const tap = o.tap ? Math.max(0, Math.sin((o.t || 0) * 14)) * 0.8 : 0;
  for (const side of [-1, 1]) {
    const sx = side * (W - 4), sy = -2;
    const hx = side * (7 + (o.handSpread || 0)), hy = 9 + (o.handFwd || 0) - (side === 1 ? (o.knock || 0) : 0);
    // forearm
    ctx.beginPath();
    ctx.moveTo(sx - side * 4, sy); ctx.lineTo(sx + side * 3, sy + 1);
    ctx.lineTo(hx + side * 2.5, hy - 1); ctx.lineTo(hx - side * 2.5, hy - 3.5);
    ctx.closePath();
    ctx.fillStyle = lin(ctx, 0, sy, 0, hy, [[0, shade(sleeve, 0.7)], [1, shade(sleeve, 1.15)]]);
    ctx.fill();
    if (!bare) {
      // cuff
      ctx.fillStyle = look.coat.style === 'shirt' ? shade(look.shirt, 0.8) : (look.shirt || '#c8bfae');
      ctx.beginPath(); ctx.moveTo(hx - side * 2.6, hy - 3.6); ctx.lineTo(hx + side * 2.6, hy - 1.2); ctx.lineTo(hx + side * 2.2, hy + 0.2); ctx.lineTo(hx - side * 3, hy - 2.2); ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(40,20,10,0.35)';
      for (let i = 0; i < 6; i++) ctx.fillRect(sx + (hx - sx) * (i / 6) - 1, sy + (hy - sy) * (i / 6), 0.6, 0.6);
      ctx.fillStyle = look.shirt; ctx.fillRect(sx - 3, sy - 1, 6, 2);
    }
    // hand
    const skin = look.skin;
    ctx.fillStyle = rad(ctx, hx - 1, hy - 1, 0.3, 4, [[0, shade(skin, 1.2)], [1, shade(skin, 0.7)]]);
    ellipse(ctx, hx, hy + (side === 1 ? -tap : 0), 3.3, 2.1, side * 0.3); ctx.fill();
    ctx.fillStyle = 'rgba(40,14,10,0.4)';
    for (let k = 0; k < 3; k++) ctx.fillRect(hx - side * 1 + side * k * 1.1 - 0.3, hy + 0.6 + (side === 1 ? -tap : 0), 0.5, 1.2);
    if (look.id === 'widow' || look.face?.lipstick) {
      ctx.fillStyle = '#c8b060'; ctx.fillRect(hx + side * 0.5, hy - 0.5, 0.8, 0.8); // ring
    }
  }
}

export function drawCharacterEmissive(ctx, look, o = {}) {
  if (o.sheet) return;
  if (look.smokes) {
    const p = characterSmokePoint(look, o);
    const glow = 0.55 + 0.45 * Math.max(0, Math.sin((o.t || 0) * 0.9 + (o.phase || 0)));
    ctx.fillStyle = `rgba(255,${90 + glow * 60},30,${glow})`;
    ctx.fillRect(p.x - 0.5, p.y - 0.5, 1.2, 1.2);
  }
  if (look.face?.monocle) {
    const g = Math.sin((o.t || 0) * 0.7) > 0.96 ? 1 : 0.15;
    const hp = headPos(look, o);
    ctx.fillStyle = `rgba(255,240,200,${g})`;
    ctx.fillRect(hp.x + 3.2 + (o.turn || 0) * 1.6 - 1, hp.y - 2.2, 0.8, 0.8);
  }
  if (look.face?.cataract) {
    const hp = headPos(look, o);
    ctx.fillStyle = 'rgba(160,190,200,0.25)';
    ctx.fillRect(hp.x - 3.2 + (o.turn || 0) * 1.6 - 0.5, hp.y - 1.5, 1, 1);
  }
}

// ---------------------------------------------------------------- the sheet
function drawSheet(ctx, look, o) {
  const W = (BUILD_W[look.build] || 20) + 2;
  const hy = -54;
  ctx.beginPath();
  ctx.moveTo(-W - 3, 7);
  ctx.lineTo(-W - 1, -34);
  ctx.quadraticCurveTo(-W + 3, -42, -9, -44);
  ctx.bezierCurveTo(-10, hy - 12, 10, hy - 12, 9, -44);
  ctx.quadraticCurveTo(W - 3, -42, W + 1, -34);
  ctx.lineTo(W + 3, 7);
  ctx.closePath();
  ctx.fillStyle = lin(ctx, 0, hy - 10, 0, 7, [[0, '#d8d2c6'], [0.4, '#b0a898'], [1, '#5a544a']]);
  ctx.fill();
  ctx.save(); ctx.clip();
  // folds
  ctx.strokeStyle = 'rgba(40,34,28,0.4)'; ctx.lineWidth = 0.8;
  for (const [x0, x1] of [[-10, -16], [-4, -8], [4, 7], [10, 17]]) {
    ctx.beginPath(); ctx.moveTo(x0, -42); ctx.quadraticCurveTo((x0 + x1) / 2 + 2, -20, x1, 7); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(-4, hy - 8, 3, 10);
  // blood soaking through
  ctx.fillStyle = 'rgba(110,8,8,0.85)';
  ellipse(ctx, 2, hy + 4, 4, 3); ctx.fill();
  ellipse(ctx, 0, hy + 9, 2.5, 4); ctx.fill();
  ctx.fillStyle = 'rgba(70,4,4,0.7)';
  ellipse(ctx, 3, hy + 3, 2, 1.5); ctx.fill();
  ctx.fillRect(1, hy + 9, 1, 12);
  ctx.restore();
}
