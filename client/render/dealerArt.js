// The Dealer — "THE HOUSE". Painted procedurally in local units with the
// origin on the table rim behind which he stands.
//   drawDealerBody(ctx, a)   torso, vest, neck, head (behind the table)
//   drawDealerArms(ctx, a)   both arms and hands (over the table)
//   drawDealerEmissive(ctx, a) pinprick eyes, gold tooth glint
// a = animation state from DealerView: { t, talk, blink, tilt, lean, bob,
//      hands: { L:{x,y,pose,scale}, R:{...} }, eyeGlow, grin }
import { shade } from './noise.js';

const TAU = Math.PI * 2;
const SKIN = '#b4a698';
const SKIN_D = '#76665a';
const SHIRT = '#857c70';
const VEST = '#2c0f12';
export const SHOULDER_L = { x: -24, y: -61 };
export const SHOULDER_R = { x: 24, y: -61 };
export const UPPER = 33, FORE = 36;

function ell(ctx, x, y, rx, ry, rot = 0) { ctx.beginPath(); ctx.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), rot, 0, TAU); }
function lin(ctx, x0, y0, x1, y1, stops) { const g = ctx.createLinearGradient(x0, y0, x1, y1); for (const [o, c] of stops) g.addColorStop(o, c); return g; }
function rad(ctx, x, y, r0, r1, stops) { const g = ctx.createRadialGradient(x, y, r0, x, y, r1); for (const [o, c] of stops) g.addColorStop(o, c); return g; }

export function dealerHead(a) {
  const lean = a.lean || 0;
  return { x: (a.headX || 0), y: -92 + lean * 9 + (a.bob || 0), s: 1.14 + lean * 0.08 };
}

// ---------------------------------------------------------------- body
export function drawDealerBody(ctx, a) {
  const lean = a.lean || 0;
  const sy = -64 + lean * 7;
  ctx.save();
  // --- torso (shirt shoulders)
  ctx.beginPath();
  ctx.moveTo(-25, 6);
  ctx.lineTo(-25, sy + 14);
  ctx.quadraticCurveTo(-26, sy + 3, -19, sy + 0.5);
  ctx.lineTo(-6, sy - 5); ctx.lineTo(6, sy - 5);
  ctx.lineTo(19, sy + 0.5);
  ctx.quadraticCurveTo(26, sy + 3, 25, sy + 14);
  ctx.lineTo(25, 6); ctx.closePath();
  ctx.fillStyle = lin(ctx, 0, sy - 5, 0, 6, [[0, shade(SHIRT, 1.25)], [0.4, SHIRT], [1, shade(SHIRT, 0.45)]]);
  ctx.fill();
  ctx.save(); ctx.clip();
  // shirt creases
  ctx.fillStyle = 'rgba(40,30,25,0.25)';
  for (let i = 0; i < 5; i++) ctx.fillRect(-31 + i * 2, sy + 8 + i * 5, 6, 0.7);
  for (let i = 0; i < 5; i++) ctx.fillRect(25 - i * 2, sy + 8 + i * 5, 6, 0.7);
  // grime / old stains on the shirt
  ctx.fillStyle = 'rgba(100,60,30,0.25)'; ell(ctx, -26, sy + 20, 4, 6); ctx.fill();
  ctx.restore();

  // --- vest
  ctx.beginPath();
  ctx.moveTo(-25, 6); ctx.lineTo(-25, sy + 9);
  ctx.quadraticCurveTo(-20, sy + 1, -11, sy - 3);
  ctx.lineTo(0, sy + 22);
  ctx.lineTo(11, sy - 3);
  ctx.quadraticCurveTo(20, sy + 1, 25, sy + 9);
  ctx.lineTo(25, 6); ctx.closePath();
  ctx.fillStyle = lin(ctx, 0, sy, 0, 6, [[0, shade(VEST, 1.5)], [0.5, VEST], [1, shade(VEST, 0.5)]]);
  ctx.fill();
  ctx.save(); ctx.clip();
  // brocade pattern on the vest
  ctx.fillStyle = 'rgba(160,60,50,0.13)';
  for (let yy = sy; yy < 6; yy += 5) for (let xx = -22; xx < 22; xx += 5) {
    const o = ((yy - sy) / 5) % 2 ? 2.5 : 0;
    ctx.fillRect(xx + o, yy, 1.4, 1.4);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(-0.5, sy + 20, 1, 40); // vest opening
  ctx.restore();
  // brass buttons + watch chain
  ctx.fillStyle = '#b8903c';
  for (let i = 0; i < 4; i++) ctx.fillRect(1.2, sy + 24 + i * 6, 1.3, 1.3);
  ctx.strokeStyle = '#a8843a'; ctx.lineWidth = 0.5;
  ctx.beginPath(); ctx.moveTo(2, sy + 31); ctx.quadraticCurveTo(-8, sy + 38, -15, sy + 33); ctx.stroke();
  // vest pocket
  ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fillRect(-17, sy + 33, 7, 0.8);

  // --- shirt collar & bowtie
  ctx.fillStyle = shade(SHIRT, 1.25);
  ctx.beginPath(); ctx.moveTo(-6, sy - 5); ctx.lineTo(-1, sy + 2); ctx.lineTo(-8, sy - 1); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(6, sy - 5); ctx.lineTo(1, sy + 2); ctx.lineTo(8, sy - 1); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#0c0808';
  ctx.beginPath(); ctx.moveTo(0, sy + 1); ctx.lineTo(-6.5, sy - 2.5); ctx.lineTo(-6, sy + 4); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(0, sy + 1); ctx.lineTo(6.5, sy - 2.5); ctx.lineTo(6, sy + 4); ctx.closePath(); ctx.fill();
  ctx.fillRect(-1.5, sy - 0.5, 3, 3);
  ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(-5, sy - 1.5, 2, 0.6);

  // --- long neck
  const h = dealerHead(a);
  ctx.fillStyle = lin(ctx, 0, h.y + 10, 0, sy, [[0, shade(SKIN, 0.45)], [1, shade(SKIN, 0.75)]]);
  ctx.beginPath(); ctx.moveTo(h.x - 4.5, h.y + 9); ctx.lineTo(h.x + 4.5, h.y + 9); ctx.lineTo(5, sy - 4); ctx.lineTo(-5, sy - 4); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(30,15,10,0.35)'; ctx.fillRect(h.x - 0.7, h.y + 14, 1.4, 4); // adam's apple shadow
  ctx.restore();

  drawDealerHead(ctx, a, h);
}

function drawDealerHead(ctx, a, h) {
  ctx.save();
  ctx.translate(h.x, h.y);
  ctx.rotate(a.tilt || 0);
  ctx.scale(h.s, h.s);
  const rx = 10.5, ry = 14;
  const talk = a.talk || 0;
  const jaw = talk * 2.6;

  // ears (long)
  ctx.fillStyle = shade(SKIN, 0.65);
  ell(ctx, -rx + 0.5, -1, 2, 4); ctx.fill();
  ell(ctx, rx - 0.5, -1, 2, 4); ctx.fill();

  // skull + long jaw
  ctx.beginPath();
  ctx.moveTo(-rx, -3);
  ctx.bezierCurveTo(-rx, -ry - 3, rx, -ry - 3, rx, -3);
  ctx.bezierCurveTo(rx, 5, rx * 0.65, ry + jaw * 0.6, 0, ry + 1 + jaw);
  ctx.bezierCurveTo(-rx * 0.65, ry + jaw * 0.6, -rx, 5, -rx, -3);
  ctx.closePath();
  ctx.fillStyle = rad(ctx, -2, -7, 1, ry + 6, [[0, '#cfc2b2'], [0.45, SKIN], [1, '#4a3a30']]);
  ctx.fill();
  ctx.save(); ctx.clip();
  // hollow cheeks & cheekbones (gaunt)
  ctx.fillStyle = 'rgba(40,18,12,0.45)';
  ell(ctx, -6.5, 5, 2.6, 5.5, 0.15); ctx.fill();
  ell(ctx, 6.5, 5, 2.6, 5.5, -0.15); ctx.fill();
  ctx.fillStyle = 'rgba(255,240,220,0.22)';
  ell(ctx, -6, 0, 2.5, 1.2, -0.3); ctx.fill();
  ell(ctx, 6, 0, 2.5, 1.2, 0.3); ctx.fill();
  // temple shadows, forehead creases
  ctx.fillStyle = 'rgba(40,18,12,0.3)';
  ell(ctx, -9, -6, 2, 4); ctx.fill(); ell(ctx, 9, -6, 2, 4); ctx.fill();
  ctx.fillStyle = 'rgba(60,30,20,0.35)';
  ctx.fillRect(-5, -10, 10, 0.5); ctx.fillRect(-4, -12, 8, 0.5);
  ctx.fillStyle = 'rgba(30,12,8,0.3)'; ctx.fillRect(-rx, 3, 2 * rx, 12);
  // chin shadow
  ctx.fillStyle = 'rgba(20,8,6,0.4)'; ctx.fillRect(-rx, ry - 2 + jaw, 2 * rx, 4);
  ctx.restore();

  // deep eye sockets
  ctx.fillStyle = 'rgba(14,4,4,0.9)';
  ell(ctx, -4.3, -3.5, 3.3, 2.6, 0.1); ctx.fill();
  ell(ctx, 4.3, -3.5, 3.3, 2.6, -0.1); ctx.fill();
  ctx.fillStyle = 'rgba(30,10,8,0.5)';
  ell(ctx, -4.3, -2.6, 3.8, 3.3); ctx.fill();
  ell(ctx, 4.3, -2.6, 3.8, 3.3); ctx.fill();
  if (a.blink) {
    ctx.fillStyle = shade(SKIN, 0.55);
    ctx.fillRect(-7, -4, 5.5, 1); ctx.fillRect(1.5, -4, 5.5, 1);
  }
  // heavy brow ridge
  ctx.fillStyle = 'rgba(255,235,210,0.18)';
  ctx.fillRect(-8, -7.5, 6.5, 0.8); ctx.fillRect(1.5, -7.5, 6.5, 0.8);
  ctx.fillStyle = '#2a1e18';
  ctx.save(); ctx.translate(-4.5, -6.8); ctx.rotate(0.22); ctx.fillRect(-3, -0.5, 6, 1); ctx.restore();
  ctx.save(); ctx.translate(4.5, -6.8); ctx.rotate(-0.22); ctx.fillRect(-3, -0.5, 6, 1); ctx.restore();

  // thin long nose
  ctx.fillStyle = 'rgba(40,16,10,0.55)';
  ctx.fillRect(0.6, -4, 0.8, 7);
  ctx.fillRect(-1.6, 3, 3.6, 0.8);
  ctx.fillStyle = 'rgba(255,240,220,0.35)'; ctx.fillRect(-0.4, -2, 0.7, 4.5);

  // the grin
  drawGrin(ctx, a, jaw);

  // smile lines
  ctx.strokeStyle = 'rgba(40,16,10,0.5)'; ctx.lineWidth = 0.55;
  ctx.beginPath(); ctx.moveTo(-3.5, 2.5); ctx.quadraticCurveTo(-8.5, 5, -9, 9.5); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(3.5, 2.5); ctx.quadraticCurveTo(8.5, 5, 9, 9.5); ctx.stroke();
  // crow's feet
  ctx.beginPath(); ctx.moveTo(-8.2, -3); ctx.lineTo(-10, -4); ctx.moveTo(-8.2, -2); ctx.lineTo(-10, -1.5); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(8.2, -3); ctx.lineTo(10, -4); ctx.moveTo(8.2, -2); ctx.lineTo(10, -1.5); ctx.stroke();

  // slicked, thinning hair with a widow's peak and grey temples
  ctx.beginPath();
  ctx.moveTo(-rx - 0.3, -4);
  ctx.bezierCurveTo(-rx - 1, -ry - 5, rx + 1, -ry - 5, rx + 0.3, -4);
  ctx.lineTo(rx - 1.5, -8);
  ctx.quadraticCurveTo(rx - 4, -11.5, 2, -11.5);
  ctx.lineTo(0, -9);
  ctx.lineTo(-2, -11.5);
  ctx.quadraticCurveTo(-rx + 4, -11.5, -rx + 1.5, -8);
  ctx.closePath();
  ctx.fillStyle = lin(ctx, 0, -ry - 4, 0, -6, [[0, '#4a3e36'], [0.5, '#1a1412'], [1, '#0c0a09']]);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  for (let i = -5; i <= 5; i += 2) ctx.fillRect(i, -ry - 1 + Math.abs(i) * 0.15, 0.5, 4.5);
  ctx.fillStyle = 'rgba(170,165,160,0.55)';
  ctx.fillRect(-rx, -7, 1.5, 4); ctx.fillRect(rx - 1.5, -7, 1.5, 4);
  ctx.restore();
}

function drawGrin(ctx, a, jaw) {
  const w = 9 + (a.grin || 0) * 1.2;
  const y = 6.4;
  const upC = y - 1.4;                 // upper lip control (corners curl up)
  const loC = y + 7 + jaw * 1.8;     // lower lip control
  const cavity = () => {
    ctx.beginPath();
    ctx.moveTo(-w, y - 3);
    ctx.quadraticCurveTo(0, upC, w, y - 3);
    ctx.quadraticCurveTo(0, loC, -w, y - 3);
    ctx.closePath();
  };
  // dark surround so the teeth read against pale skin
  ctx.save();
  ctx.translate(0, 0.4); ctx.scale(1.08, 1.12);
  cavity(); ctx.fillStyle = 'rgba(26,6,4,0.9)'; ctx.fill();
  ctx.restore();
  // teeth fill the whole mouth
  cavity();
  ctx.fillStyle = '#ebe0c4'; ctx.fill();
  ctx.save(); cavity(); ctx.clip();
  // gap between upper and lower rows (opens when speaking)
  const gap = 0.5 + jaw * 1.6;
  ctx.beginPath();
  ctx.moveTo(-w, y - 3);
  ctx.quadraticCurveTo(0, y + 2.3 + jaw * 0.9 - gap, w, y - 3);
  ctx.quadraticCurveTo(0, y + 2.3 + jaw * 0.9 + gap, -w, y - 3);
  ctx.closePath();
  ctx.fillStyle = '#0c0202'; ctx.fill();
  // individual teeth
  ctx.fillStyle = 'rgba(40,14,8,0.9)';
  for (let i = -w + 1.2; i < w; i += 1.55) ctx.fillRect(i, y - 4, 0.5, 10 + jaw * 2);
  // gums & rot
  ctx.fillStyle = 'rgba(110,40,32,0.75)';
  ctx.beginPath(); ctx.moveTo(-w, y - 3); ctx.quadraticCurveTo(0, upC, w, y - 3); ctx.quadraticCurveTo(0, upC + 1.6, -w, y - 3); ctx.fill();
  ctx.fillStyle = 'rgba(90,60,20,0.6)'; ctx.fillRect(-5.6, y - 1, 1.3, 2.5); ctx.fillRect(4.4, y - 1.2, 1.1, 2.2);
  ctx.fillStyle = '#c8962c'; ctx.fillRect(1.9, y - 1.2, 1.3, 2.4); // gold tooth
  ctx.restore();
  // thin dark lips
  ctx.strokeStyle = '#2a0a06'; ctx.lineWidth = 0.8;
  cavity(); ctx.stroke();
}

// ---------------------------------------------------------------- arms
function solveElbow(S, H, side) {
  let dx = H.x - S.x, dy = H.y - S.y;
  let d = Math.hypot(dx, dy);
  const maxD = UPPER + FORE - 0.5;
  if (d > maxD) { dx *= maxD / d; dy *= maxD / d; d = maxD; }
  const a = Math.acos(Math.max(-1, Math.min(1, (UPPER * UPPER + d * d - FORE * FORE) / (2 * UPPER * d))));
  const base = Math.atan2(dy, dx);
  // two IK solutions: keep the one whose elbow sits outward (away from the
  // body) and downward, so the arms never fold across the chest
  const score = (ang) => side * Math.cos(ang) + 0.6 * Math.sin(ang);
  const ang = score(base + a) >= score(base - a) ? base + a : base - a;
  return { x: S.x + Math.cos(ang) * UPPER, y: S.y + Math.sin(ang) * UPPER, hx: S.x + dx, hy: S.y + dy };
}

function limb(ctx, x0, y0, x1, y1, w0, w1, fill) {
  const ang = Math.atan2(y1 - y0, x1 - x0);
  const nx = -Math.sin(ang), ny = Math.cos(ang);
  ctx.beginPath();
  ctx.moveTo(x0 + nx * w0, y0 + ny * w0);
  ctx.lineTo(x1 + nx * w1, y1 + ny * w1);
  ctx.lineTo(x1 - nx * w1, y1 - ny * w1);
  ctx.lineTo(x0 - nx * w0, y0 - ny * w0);
  ctx.closePath();
  ctx.fillStyle = fill; ctx.fill();
  ell(ctx, x1, y1, w1, w1); ctx.fill();
}

export function drawDealerArms(ctx, a) {
  const lean = a.lean || 0;
  for (const side of [-1, 1]) {
    const S0 = side < 0 ? SHOULDER_L : SHOULDER_R;
    const S = { x: S0.x, y: S0.y + lean * 7 };
    const hand = side < 0 ? a.hands.L : a.hands.R;
    const k = solveElbow(S, hand, side);
    const sc = hand.scale || 1;
    // upper arm (shirt sleeve) with a red sleeve garter
    limb(ctx, S.x, S.y, k.x, k.y, 4.6, 3.6, lin(ctx, S.x, S.y, k.x, k.y, [[0, shade(SHIRT, 1.1)], [1, shade(SHIRT, 0.7)]]));
    const gx = S.x + (k.x - S.x) * 0.45, gy = S.y + (k.y - S.y) * 0.45;
    ctx.save(); ctx.translate(gx, gy); ctx.rotate(Math.atan2(k.y - S.y, k.x - S.x) + Math.PI / 2);
    ctx.fillStyle = '#6a1010'; ctx.fillRect(-4.2, -1, 8.4, 1.6); ctx.restore();
    // forearm: rolled sleeve then gaunt skin
    const mx = k.x + (k.hx - k.x) * 0.35, my = k.y + (k.hy - k.y) * 0.35;
    limb(ctx, k.x, k.y, mx, my, 3.6, 3.4, shade(SHIRT, 0.95));
    limb(ctx, mx, my, k.hx, k.hy, 2.5 * Math.min(1.4, sc), 2.0 * sc, lin(ctx, mx, my, k.hx, k.hy, [[0, shade(SKIN, 0.75)], [1, SKIN]]));
    ctx.fillStyle = 'rgba(80,60,80,0.3)'; // veins
    ctx.fillRect(mx + (k.hx - mx) * 0.3, my + (k.hy - my) * 0.3, 1.5, 0.5);
    drawHand(ctx, k.hx, k.hy, Math.atan2(k.hy - k.y, k.hx - k.x), hand.pose || 'flat', sc, side);
  }
}

function drawHand(ctx, x, y, ang, pose, sc, side) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.scale(sc, sc * (side < 0 ? -1 : 1));
  // palm
  ctx.fillStyle = rad(ctx, 1, -1, 0.3, 6, [[0, '#ddcdb8'], [1, SKIN_D]]);
  ell(ctx, 2.5, 0, 4.2, 3.3); ctx.fill();
  // long thin fingers
  const fingers = pose === 'point'
    ? [[11, -0.6, 0.3], [5, 0.9, 0.9], [4.5, 1.9, 1.2], [4, 2.8, 1.4]]
    : pose === 'open'
      ? [[10, -2.2, -0.45], [11, -0.7, -0.15], [10.5, 0.8, 0.15], [9, 2.2, 0.45]]
      : [[9, -1.8, -0.1], [10, -0.6, 0], [9.5, 0.6, 0.05], [8, 1.8, 0.12]];
  for (const [len, off, rot] of fingers) {
    ctx.save(); ctx.translate(5.5, off); ctx.rotate(rot);
    ctx.fillStyle = lin(ctx, 0, 0, len, 0, [[0, SKIN], [1, shade(SKIN, 0.75)]]);
    ctx.fillRect(0, -0.6, len, 1.2);
    ctx.fillStyle = 'rgba(40,20,15,0.6)'; ctx.fillRect(len * 0.45, -0.6, 0.5, 1.2); // knuckle
    ctx.fillStyle = '#3a2a24'; ctx.fillRect(len - 1.2, -0.55, 1.2, 1.1); // dark nail
    ctx.restore();
  }
  // thumb
  ctx.save(); ctx.translate(3, -2.6); ctx.rotate(pose === 'open' ? -0.9 : -0.5);
  ctx.fillStyle = SKIN; ctx.fillRect(0, -0.7, 6, 1.4);
  ctx.fillStyle = '#3a2a24'; ctx.fillRect(5, -0.6, 1, 1.2);
  ctx.restore();
  // ring
  ctx.fillStyle = '#7a1414'; ctx.fillRect(7.5, 0.1, 1.2, 1.3);
  ctx.restore();
}

// ---------------------------------------------------------------- glow
export function drawDealerEmissive(ctx, a) {
  const h = dealerHead(a);
  const glow = 0.45 + (a.eyeGlow || 0) * 0.55;
  if (a.blink) return;
  ctx.save();
  ctx.translate(h.x, h.y); ctx.rotate(a.tilt || 0); ctx.scale(h.s, h.s);
  for (const side of [-1, 1]) {
    const ex = side * 4.3 + (a.look || 0) * 0.8, ey = -3.4;
    ctx.fillStyle = `rgba(255,200,170,${0.55 * glow})`;
    ctx.fillRect(ex - 0.4, ey - 0.4, 0.8, 0.8);
  }
  if (Math.sin((a.t || 0) * 0.8) > 0.985) {
    ctx.fillStyle = 'rgba(255,220,140,0.9)'; ctx.fillRect(2.2, 5.6, 0.8, 0.8);
  }
  ctx.restore();
}
