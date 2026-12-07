// The Dealer — "THE HOUSE". Painted procedurally in local units with the
// origin on the table rim behind which he stands.
//   drawDealerBody(ctx, a)   torso, vest, neck, head (behind the table)
//   drawDealerArms(ctx, a)   both arms and hands (over the table)
//   drawDealerEmissive(ctx, a) pinprick eyes, gold tooth glint
// a = animation state from DealerView: { t, talk, blink, tilt, lean, bob,
//      hands: { L:{x,y,pose,scale}, R:{...} }, eyeGlow, grin }
import { shade } from './noise.js';
import { makeHeadArt, drawHead as drawFace, FACE_TRAITS, DEALER_LOOK, spots, ridges } from './faces.js';
import { renderRelief, drawRelief, gauss, segDist } from './relief.js';
import { vnoise, fbm, hash2, clamp } from './noise.js';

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
  const sy = -64 + lean * 7 + (a.breath || 0) * 0.5;
  ctx.save();
  // --- torso: cached relief sprite (shirt, brocade vest, filth) that
  // stretches with the lean and the slow breath; bottom anchored at the rim
  const k = (6 - sy) / (6 - BODY_SY);
  ctx.save();
  ctx.translate(0, 6); ctx.scale(1, k); ctx.translate(0, -6);
  drawRelief(ctx, dealerTorso());
  ctx.restore();
  // brass buttons + watch chain
  ctx.fillStyle = '#b8903c';
  for (let i = 0; i < 4; i++) ctx.fillRect(1.2, sy + 24 + i * 6, 1.3, 1.3);
  ctx.fillStyle = 'rgba(255,240,180,0.5)';
  for (let i = 0; i < 4; i++) ctx.fillRect(1.3, sy + 24 + i * 6, 0.5, 0.5);
  ctx.strokeStyle = '#a8843a'; ctx.lineWidth = 0.45;
  ctx.setLineDash([0.6, 0.35]);
  ctx.beginPath(); ctx.moveTo(2, sy + 31); ctx.quadraticCurveTo(-8, sy + 38, -15, sy + 33); ctx.stroke();
  ctx.setLineDash([]);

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
  ctx.save(); ctx.clip();
  const ng = ctx.createLinearGradient(-5, 0, 5, 0);
  ng.addColorStop(0, 'rgba(20,10,8,0.55)'); ng.addColorStop(0.35, 'rgba(255,240,220,0.08)'); ng.addColorStop(0.6, 'rgba(0,0,0,0)'); ng.addColorStop(1, 'rgba(20,10,8,0.6)');
  ctx.fillStyle = ng; ctx.fillRect(-7, h.y + 8, 14, sy - h.y);
  // stringy tendons, a bobbing adam's apple, a pulsing vein
  ctx.strokeStyle = 'rgba(30,14,10,0.4)'; ctx.lineWidth = 0.4;
  ctx.beginPath(); ctx.moveTo(h.x - 3, h.y + 10); ctx.lineTo(-1.6, sy - 4); ctx.moveTo(h.x + 3, h.y + 10); ctx.lineTo(1.6, sy - 4); ctx.stroke();
  const ad = h.y + 15 + Math.max(0, Math.sin((a.t || 0) * 0.7)) ** 8 * 1.5; // swallowing
  ctx.fillStyle = 'rgba(255,235,215,0.22)'; ell(ctx, h.x * 0.5, ad, 1.1, 1.6); ctx.fill();
  ctx.fillStyle = 'rgba(30,14,10,0.4)'; ell(ctx, h.x * 0.5, ad + 1.8, 1.2, 0.5); ctx.fill();
  ctx.strokeStyle = `rgba(80,70,110,${0.35 + 0.15 * Math.sin((a.t || 0) * 5)})`; ctx.lineWidth = 0.35;
  ctx.beginPath(); ctx.moveTo(h.x + 2.2, h.y + 9); ctx.quadraticCurveTo(3.4, (h.y + sy) / 2, 2.4, sy - 4); ctx.stroke();
  ctx.restore();
  ctx.restore();

  drawDealerHead(ctx, a, h);
}

function drawDealerHead(ctx, a, h) {
  ctx.save();
  ctx.translate(h.x, h.y);
  ctx.rotate(a.tilt || 0);
  ctx.scale(h.s, h.s);
  const jaw = (a.talk || 0) * 2.6;
  // the detailed head (relief sprite + blinking lids over empty sockets)
  ctx.save();
  ctx.scale(HEAD_K, HEAD_K);
  drawFace(ctx, dealerArt(), {
    turn: (a.look || 0) * 0.35, t: a.t || 0,
    blinkK: a.blinkK != null ? a.blinkK : (a.blink ? 1 : 0), gaze: { x: 0, y: 0 }, mouth: 0,
  });
  ctx.restore();
  drawGrin(ctx, a, jaw);
  ctx.restore();
}
const HEAD_K = 1.31;
let _dealerArt = null;
function dealerArt() { return _dealerArt ||= makeHeadArt(DEALER_LOOK, FACE_TRAITS.dealer); }

function drawGrin(ctx, a, jaw) {
  const w = 7.4 + (a.grin || 0) * 1.3;
  const y = 6.4;
  const upC = y - 1.6;                 // upper lip control (corners curl up)
  const loC = y + 6.4 + jaw * 1.8;     // lower lip control
  const cavity = () => {
    ctx.beginPath();
    ctx.moveTo(-w, y - 3);
    ctx.quadraticCurveTo(0, upC, w, y - 3);
    ctx.quadraticCurveTo(0, loC, -w, y - 3);
    ctx.closePath();
  };
  // cracked, bloodless lips round the cavity
  ctx.save();
  ctx.translate(0, 0.35); ctx.scale(1.07, 1.1);
  cavity(); ctx.fillStyle = 'rgba(60,24,22,0.95)'; ctx.fill();
  ctx.restore();
  cavity(); ctx.fillStyle = '#0a0202'; ctx.fill();
  ctx.save(); cavity(); ctx.clip();
  // gums: swollen, receding, dark
  const gumG = ctx.createLinearGradient(0, upC - 1, 0, y + 1);
  gumG.addColorStop(0, '#3a0c0c'); gumG.addColorStop(1, '#8a3030');
  ctx.fillStyle = gumG;
  ctx.beginPath(); ctx.moveTo(-w, y - 3); ctx.quadraticCurveTo(0, upC, w, y - 3); ctx.quadraticCurveTo(0, upC + 3.2, -w, y - 3); ctx.fill();
  // teeth: long, crowded, each its own shade of rot
  const gap = 0.5 + jaw * 1.6;
  const n = 13, tw = (2 * w) / n;
  const TEETH = ['#e4d6b4', '#d8c494', '#c8b07a', '#e8dcc0', '#b89a5c', '#d6c49c', '#9a7a44', '#e0d0a8', '#c4a870', '#dccaa0', '#a88a50', '#e2d2ae', '#cbb37e'];
  for (let i = 0; i < n; i++) {
    const tx = -w + i * tw;
    const cxT = tx + tw / 2, edge = Math.abs(cxT) / w;
    const gumY = y - 3 + (upC - (y - 3)) * (1 - edge * edge) * 0.95 + 0.9;
    const midY = y + 2.3 + jaw * 0.9 - gap - edge * edge * 2.6;
    const col = i === 8 ? '#c8962c' : TEETH[(i * 7) % TEETH.length];
    if (i === 3) continue; // a missing one
    const g = ctx.createLinearGradient(0, gumY, 0, midY);
    g.addColorStop(0, '#6a4a2a'); g.addColorStop(0.25, col); g.addColorStop(0.85, col); g.addColorStop(1, '#3a2a18');
    ctx.fillStyle = g;
    ctx.fillRect(tx + 0.12, gumY, tw - 0.24, Math.max(0.5, midY - gumY + (i === 10 ? -0.8 : 0)));
    ctx.fillStyle = 'rgba(255,250,230,0.35)'; ctx.fillRect(tx + 0.25, gumY + 0.6, 0.22, Math.max(0.3, midY - gumY - 1.4));
  }
  // lower row
  for (let i = 0; i < n; i++) {
    const tx = -w + i * tw, cxT = tx + tw / 2, edge = Math.abs(cxT) / w;
    const top = y + 2.3 + jaw * 0.9 + gap - edge * edge * 2.4;
    const bot = top + 2.4 + jaw;
    if (i === 6 || i === 11) continue;
    const col = TEETH[(i * 5 + 3) % TEETH.length];
    const g = ctx.createLinearGradient(0, top, 0, bot);
    g.addColorStop(0, '#3a2a18'); g.addColorStop(0.15, col); g.addColorStop(1, '#5a3a24');
    ctx.fillStyle = g; ctx.fillRect(tx + 0.15, top, tw - 0.3, bot - top);
  }
  // the gold tooth catches the lamp
  ctx.fillStyle = 'rgba(255,230,150,0.7)'; ctx.fillRect(-w + 8 * tw + 0.3, y - 1.2, 0.3, 1.8);
  // spit strands when the jaw opens
  if (jaw > 0.6) {
    ctx.strokeStyle = 'rgba(220,210,200,0.45)'; ctx.lineWidth = 0.18;
    ctx.beginPath(); ctx.moveTo(-2.5, y + 1.6); ctx.quadraticCurveTo(-2.2, y + 3 + jaw, -1.8, y + 3.2 + jaw * 1.4); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(3.4, y + 1.2); ctx.lineTo(3.6, y + 3 + jaw * 1.3); ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = '#2a0a06'; ctx.lineWidth = 0.6;
  cavity(); ctx.stroke();
  ctx.strokeStyle = 'rgba(200,150,140,0.25)'; ctx.lineWidth = 0.25;
  ctx.beginPath(); ctx.moveTo(-w * 0.6, y - 2.4); ctx.quadraticCurveTo(0, upC - 0.5, w * 0.6, y - 2.4); ctx.stroke();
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

function limb(ctx, x0, y0, x1, y1, w0, w1, fill, fabric = false) {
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
  // round it: dark edges, a soft highlight down one side
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, w = (w0 + w1) / 2;
  const g = ctx.createLinearGradient(mx + nx * w, my + ny * w, mx - nx * w, my - ny * w);
  g.addColorStop(0, 'rgba(10,4,4,0.55)'); g.addColorStop(0.3, 'rgba(255,240,220,0.10)'); g.addColorStop(0.55, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(10,4,4,0.6)');
  ctx.beginPath();
  ctx.moveTo(x0 + nx * w0, y0 + ny * w0); ctx.lineTo(x1 + nx * w1, y1 + ny * w1);
  ctx.lineTo(x1 - nx * w1, y1 - ny * w1); ctx.lineTo(x0 - nx * w0, y0 - ny * w0); ctx.closePath();
  ctx.fillStyle = g; ctx.fill();
  if (fabric) {
    // cloth: grime, creases, weave
    ctx.save(); ctx.clip();
    ctx.translate(x0, y0); ctx.rotate(ang);
    ctx.globalAlpha *= 0.55; ctx.fillStyle = clothPattern(ctx);
    ctx.fillRect(-2, -w0 - 1, Math.hypot(x1 - x0, y1 - y0) + 4, 2 * w0 + 2);
    ctx.restore();
  }
}
let _cloth = null;
function clothPattern(ctx) {
  if (!_cloth) {
    const c = document.createElement('canvas'); c.width = 48; c.height = 48;
    const g = c.getContext('2d'), img = g.createImageData(48, 48);
    for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) {
      const n = fbm(x / 9, y / 9, 331, 3), crease = Math.max(0, vnoise(x / 6, y / 14, 333) - 0.6) * 2.5;
      const v = 0.55 + n * 0.5 - crease * 0.5 + (((x + y) & 1) ? 0.04 : -0.04);
      const p = (y * 48 + x) * 4;
      img.data[p] = 60 * v; img.data[p + 1] = 46 * v; img.data[p + 2] = 36 * v; img.data[p + 3] = 255 * (1 - Math.min(1, v));
    }
    g.putImageData(img, 0, 0);
    _cloth = c;
  }
  return ctx.createPattern(_cloth, 'repeat');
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
    limb(ctx, S.x, S.y, k.x, k.y, 4.6, 3.6, lin(ctx, S.x, S.y, k.x, k.y, [[0, shade(SHIRT, 1.1)], [1, shade(SHIRT, 0.7)]]), true);
    const gx = S.x + (k.x - S.x) * 0.45, gy = S.y + (k.y - S.y) * 0.45;
    ctx.save(); ctx.translate(gx, gy); ctx.rotate(Math.atan2(k.y - S.y, k.x - S.x) + Math.PI / 2);
    ctx.fillStyle = '#6a1010'; ctx.fillRect(-4.2, -1, 8.4, 1.6); ctx.restore();
    // forearm: rolled sleeve then gaunt skin
    const mx = k.x + (k.hx - k.x) * 0.35, my = k.y + (k.hy - k.y) * 0.35;
    limb(ctx, k.x, k.y, mx, my, 3.6, 3.4, shade(SHIRT, 0.95), true);
    // elbow: the sleeve bunches in rings where it's rolled
    ctx.strokeStyle = 'rgba(30,20,16,0.5)'; ctx.lineWidth = 0.4;
    for (let r = 0; r < 3; r++) { const tt = 0.12 + r * 0.1; const ex = k.x + (mx - k.x) * tt, ey = k.y + (my - k.y) * tt; const aa = Math.atan2(my - k.y, mx - k.x) + Math.PI / 2; ctx.beginPath(); ctx.moveTo(ex + Math.cos(aa) * 3.4, ey + Math.sin(aa) * 3.4); ctx.quadraticCurveTo(ex + Math.cos(aa - 1.57) * 0.8, ey + Math.sin(aa - 1.57) * 0.8, ex - Math.cos(aa) * 3.4, ey - Math.sin(aa) * 3.4); ctx.stroke(); }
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
  drawRelief(ctx, dealerHand(pose));
  ctx.fillStyle = '#5a0c0c'; ctx.fillRect(7.6, 0.15, 1.1, 1.2); // a ring that was not his
  ctx.fillStyle = 'rgba(255,120,110,0.5)'; ctx.fillRect(7.7, 0.2, 0.4, 0.4);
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

// ---------------------------------------------------------------- relief parts
const BODY_SY = -64;
const _sm = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const _mix = (c, rgb, t) => { c[0] += (rgb[0] - c[0]) * t; c[1] += (rgb[1] - c[1]) * t; c[2] += (rgb[2] - c[2]) * t; };
let _torso = null;
function dealerTorso() {
  if (_torso) return _torso;
  const sy = BODY_SY, c = [0, 0, 0];
  const shirt = [133, 124, 112], vest = [48, 14, 18];
  const topAt = (ax) => ax < 6 ? sy - 5 : ax < 19 ? sy - 5 + (ax - 6) * (5.5 / 13) : sy + 0.5 + ((ax - 19) / 6.5) ** 2 * 13;
  _torso = renderRelief({ x0: -27, y0: sy - 6, x1: 27, y1: 7 }, 3, (x, y, s) => {
    const ax = Math.abs(x), side = x < 0 ? -1 : 1;
    const top = topAt(ax);
    if (y < top || ax > 25.8 || y > 6.5) return;
    s.a = _sm((25.8 - ax) * 2) * _sm((y - top) * 2.5);
    // bony shoulders: a narrow chest with collarbones and shoulder knobs poking the shirt
    let h = Math.sqrt(Math.max(0, 1 - (ax / 27) ** 2)) * 9;
    h += 1.2 * gauss(ax, y, 21, sy + 2, 2.5, 2.2) + 0.5 * Math.exp(-((segDist(ax, y, 3, sy - 2, 16, sy + 1) / 0.6) ** 2));
    s.h = h; s.sss = 0.1; s.spec = 0.06; s.gloss = 12;
    const vH = Math.max(0, 11 - (y - (sy - 3)) * 0.45);   // vest opening
    const inVest = ax < 22.5 && ax > vH && y > sy - 3 + Math.max(0, (ax - 11) * 0.9);
    if (inVest) {
      c[0] = vest[0]; c[1] = vest[1]; c[2] = vest[2];
      s.h += 0.8;
      // damask brocade: a raised floral repeat with a dull sheen
      const u = (x + 40) / 4.2, v = (y + 80) / 5.2;
      const fu = u - Math.floor(u) - 0.5, fv = v - Math.floor(v) - 0.5;
      const petal = Math.abs(Math.sin(Math.atan2(fv, fu) * 3)) * 0.28 + 0.08;
      const motif = Math.hypot(fu, fv * 0.8) < petal ? 1 : 0;
      if (motif) { _mix(c, [96, 30, 30], 0.6); s.h += 0.18; s.spec = 0.22; s.gloss = 22; }
      // satin back panel, seams, worn shine at the belly
      if (Math.abs(ax - 15) < 0.2) { c[0] *= 0.6; c[1] *= 0.6; c[2] *= 0.6; s.h -= 0.2; }
      // edges piped darker
      if (ax - vH < 0.5) { c[0] *= 0.55; c[1] *= 0.55; c[2] *= 0.55; s.h += 0.2; }
      // stains: something dark spilled and never cleaned
      const st = fbm(x * 0.18, y * 0.18, 311, 4);
      if (st > 0.6) _mix(c, [20, 6, 6], (st - 0.6) * 2.5);
    } else {
      c[0] = shirt[0]; c[1] = shirt[1]; c[2] = shirt[2];
      // creases at the armpits and down the sleeves
      const fold = Math.exp(-((segDist(ax, y, 20, sy + 6, 23, sy + 30) / 0.9) ** 2));
      s.h -= fold * 0.7 + Math.max(0, vnoise(ax * 0.4, y * 0.6, 313) - 0.6) * 1.2;
      // grime and yellowed sweat, rust-brown old blood down the front
      const g = fbm(x * 0.2, y * 0.2, 315, 4);
      c[0] *= 0.75 + g * 0.4; c[1] *= 0.72 + g * 0.4; c[2] *= 0.66 + g * 0.4;
      const pit = gauss(ax, y, 21, sy + 10, 3, 5);
      _mix(c, [140, 120, 60], pit * 0.5);
      if (ax < vH) {
        // shirt front between the vest: placket, buttons, old blood
        if (ax < 0.3) { c[0] *= 0.75; c[1] *= 0.75; c[2] *= 0.75; }
        const bl = spots(x, y, 0.55, 317, 0.4);
        if (bl.d < 0.35 + bl.id * 0.35) _mix(c, [80, 22, 18], 0.75);
        const run = Math.abs(x + 1.4 - Math.sin(y * 0.4) * 0.5);
        if (run < 0.35 && y < sy + 18) _mix(c, [90, 24, 20], 0.7);
      }
      // weave
      if (((Math.floor(x * 5) + Math.floor(y * 5)) & 1) === 0) { c[0] *= 1.03; c[1] *= 1.03; c[2] *= 1.03; }
    }
    // red sleeve garters ride on the upper arms (drawn on the limbs too)
    s.r = c[0]; s.g = c[1]; s.b = c[2];
  }, { cavity: 0.5, cavityRadius: 1.5, shadowLen: 2 });
  return _torso;
}

// The dealer's hands, along +x from the wrist: long, bony, knuckled, nails
// dark and too long. Three poses: flat, open, point.
const _hands = {};
const FINGERS = {
  point: [[11, -0.6, 0.3, 1], [5, 0.9, 0.9, 0], [4.5, 1.9, 1.2, 0], [4, 2.8, 1.4, 0]],
  open: [[10, -2.2, -0.45, 1], [11, -0.7, -0.15, 1], [10.5, 0.8, 0.15, 1], [9, 2.2, 0.45, 1]],
  flat: [[9, -1.8, -0.1, 1], [10, -0.6, 0, 1], [9.5, 0.6, 0.05, 1], [8, 1.8, 0.12, 1]],
};
function dealerHand(pose) {
  if (_hands[pose]) return _hands[pose];
  const F = FINGERS[pose] || FINGERS.flat, c = [0, 0, 0];
  const segs = F.map(([len, off, rot, straight]) => {
    const ex = 5.5 + Math.cos(rot) * len, ey = off + Math.sin(rot) * len;
    return { x0: 5.5, y0: off, x1: ex, y1: ey, len, curled: !straight };
  });
  const thumbRot = pose === 'open' ? -0.9 : -0.5;
  const th = { x0: 3, y0: -2.6, x1: 3 + Math.cos(thumbRot) * 6, y1: -2.6 + Math.sin(thumbRot) * 6 };
  _hands[pose] = renderRelief({ x0: -1.5, y0: -8.5, x1: 18, y1: 7 }, 5, (x, y, s) => {
    let h = -1, nail = 0, knuckle = 0;
    // palm / back of hand
    const px = (x - 2.5) / 4.2, py = y / 3.3, pr = px * px + py * py;
    if (pr < 1) h = 1.4 * Math.sqrt(1 - pr) + 0.3;
    for (const f of segs) {
      const d = segDist(x, y, f.x0, f.y0, f.x1, f.y1);
      const r = f.curled ? 0.75 : 0.62;
      if (d < r) {
        const t = Math.hypot(x - f.x0, y - f.y0) / (Math.hypot(f.x1 - f.x0, f.y1 - f.y0) || 1);
        const fh = Math.sqrt(1 - (d / r) ** 2) * r + 0.6;
        if (fh > h) { h = fh; nail = t > 0.86 ? 1 : 0; knuckle = Math.exp(-(((t - 0.45) / 0.06) ** 2)) + Math.exp(-(((t - 0.72) / 0.05) ** 2)) * 0.7; }
      }
    }
    const td = segDist(x, y, th.x0, th.y0, th.x1, th.y1);
    if (td < 0.75) { const fh = Math.sqrt(1 - (td / 0.75) ** 2) * 0.7 + 0.5; if (fh > h) { h = fh; nail = Math.hypot(x - th.x1, y - th.y1) < 1.1 ? 1 : 0; knuckle = 0; } }
    if (h < 0) return;
    s.a = 1; s.h = h + knuckle * 0.35;
    c[0] = 196; c[1] = 182; c[2] = 164;
    // knuckle wrinkles darker, tendons over the back, waxy sheen
    if (knuckle > 0.2) { c[0] *= 1 - knuckle * 0.25; c[1] *= 1 - knuckle * 0.3; c[2] *= 1 - knuckle * 0.3; }
    s.h += 0.2 * Math.exp(-((segDist(x, y, 0, 0, 5.5, -1.5) / 0.3) ** 2)) + 0.2 * Math.exp(-((segDist(x, y, 0, 0.5, 5.5, 1) / 0.3) ** 2));
    const v = ridges(x, y, 0.7, 321, 0.05) * (x < 5.5 ? 1 : 0);
    if (v) { s.h += 0.1 * v; c[0] -= 40 * v; c[1] -= 30 * v; c[2] += 10 * v; }
    const sp = spots(x, y, 0.8, 323, 0.4);
    if (sp.d < 0.25) { c[0] *= 0.75; c[1] *= 0.7; c[2] *= 0.6; }
    if (nail) { c[0] = 58; c[1] = 44; c[2] = 38; s.spec = 0.5; s.gloss = 40; }
    else { s.spec = 0.12; s.gloss = 22; s.sss = 0.4; }
    s.r = c[0]; s.g = c[1]; s.b = c[2];
  }, { cavity: 0.5, cavityRadius: 0.6, shadowLen: 1.5 });
  return _hands[pose];
}
