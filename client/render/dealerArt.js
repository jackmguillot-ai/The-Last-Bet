// The Dealer — "THE HOUSE". Painted procedurally in local units with the
// origin on the table rim behind which he stands.
//   drawDealerBody(ctx, a)   torso, vest, neck, head (behind the table)
//   drawDealerArms(ctx, a)   both arms and hands (over the table)
//   drawDealerEmissive(ctx, a) pinprick eyes, gold tooth glint
// a = animation state from DealerView: { t, talk, blink, tilt, lean, bob,
//      hands: { L:{x,y,pose,scale}, R:{...} }, eyeGlow, grin }
import { shade } from './noise.js';
import { makeHeadArt, drawHead as drawFace, FACE_TRAITS, DEALER_LOOK, spots, ridges } from './faces.js';
import { renderRelief, drawRelief, gauss, segDist, lightFor } from './relief.js';
import { vnoise, fbm, hash2, clamp } from './noise.js';

const TAU = Math.PI * 2;
const SKIN = '#b4a698';
const SKIN_D = '#76665a';
const SHIRT = '#857c70';
const VEST = '#2c0f12';
export const SHOULDER_L = { x: -21, y: -60 };
export const SHOULDER_R = { x: 21, y: -60 };
export const UPPER = 33, FORE = 36;

const sm = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const mixc = (c, rgb, t) => { c[0] += (rgb[0] - c[0]) * t; c[1] += (rgb[1] - c[1]) * t; c[2] += (rgb[2] - c[2]) * t; };
const mulc = (c, k) => { c[0] *= k; c[1] *= k; c[2] *= k; };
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
  // domed brass buttons, one missing (threads left), each with a shadow
  for (let i = 0; i < 4; i++) {
    const bx = 1.85, by = sy + 24.6 + i * 6;
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ell(ctx, bx + 0.25, by + 0.45, 0.85, 0.75); ctx.fill();
    if (i === 2) { ctx.strokeStyle = 'rgba(160,150,130,0.6)'; ctx.lineWidth = 0.15; ctx.beginPath(); ctx.moveTo(bx - 0.3, by - 0.2); ctx.lineTo(bx + 0.2, by + 0.6); ctx.moveTo(bx + 0.3, by - 0.3); ctx.lineTo(bx - 0.1, by + 0.4); ctx.stroke(); continue; }
    ctx.fillStyle = rad(ctx, bx - 0.25, by - 0.3, 0.05, 0.85, [[0, '#f4dc98'], [0.35, '#b8903c'], [1, '#4a3410']]);
    ell(ctx, bx, by, 0.75, 0.75); ctx.fill();
  }
  // watch chain: links catch the light, a shadow under them
  for (let pass = 0; pass < 2; pass++) {
    ctx.strokeStyle = pass ? '#b8923e' : 'rgba(0,0,0,0.45)'; ctx.lineWidth = 0.45;
    ctx.setLineDash([0.6, 0.35]);
    ctx.beginPath(); ctx.moveTo(2 + (pass ? 0 : 0.2), sy + 31 + (pass ? 0 : 0.5)); ctx.quadraticCurveTo(-8, sy + 38 + (pass ? 0 : 0.5), -15, sy + 33 + (pass ? 0 : 0.5)); ctx.stroke();
  }
  ctx.setLineDash([]);

  // --- long sinewy neck (relief), stretched from under the jaw to the
  // collar; the jaw throws a shadow down it
  const h = dealerHead(a);
  const nTop = h.y + 7, nBot = sy + 1.5;
  ctx.save();
  ctx.translate(h.x * 0.6, nTop);
  ctx.transform(1, 0, -h.x * 0.6 / (nBot - nTop), (nBot - nTop) / NECK_LEN, 0, 0);
  drawRelief(ctx, neckSprite());
  ctx.restore();
  // swallowing: the adam's apple rides up the throat now and then
  const sw = Math.max(0, Math.sin((a.t || 0) * 0.7)) ** 8;
  if (sw > 0.02) {
    ctx.fillStyle = `rgba(20,10,8,${0.35 * sw})`;
    ell(ctx, h.x * 0.3, nTop + (nBot - nTop) * 0.5, 1.4, 1.2); ctx.fill();
    ctx.fillStyle = `rgba(255,235,210,${0.18 * sw})`;
    ell(ctx, h.x * 0.3, nTop + (nBot - nTop) * 0.5 - 1.8 * sw, 1.1, 1.0); ctx.fill();
  }
  const js = ctx.createLinearGradient(0, nTop, 0, nTop + 7);
  js.addColorStop(0, 'rgba(8,3,3,0.75)'); js.addColorStop(1, 'rgba(8,3,3,0)');
  ctx.fillStyle = js; ctx.fillRect(h.x * 0.6 - 7, nTop, 14, 7);
  // a pulse in the vein
  ctx.strokeStyle = `rgba(80,76,110,${0.25 + 0.12 * Math.sin((a.t || 0) * 5)})`; ctx.lineWidth = 0.35;
  ctx.beginPath(); ctx.moveTo(h.x * 0.6 + 2.6, nTop + 2); ctx.quadraticCurveTo(3.6, (nTop + nBot) / 2, 2.8, nBot - 1); ctx.stroke();
  // --- wing collar and a crumpled bow tie (relief)
  ctx.save(); ctx.translate(0, sy); drawRelief(ctx, collarSprite()); ctx.restore();
  // the head's shadow falls across the collar and chest
  ctx.fillStyle = rad(ctx, h.x * 0.6, sy + 3, 1, 14, [[0, 'rgba(6,2,2,0.45)'], [1, 'rgba(6,2,2,0)']]);
  ctx.fillRect(h.x * 0.6 - 14, sy - 6, 28, 22);
  ctx.restore();

  drawDealerHead(ctx, a, h);
}

function drawDealerHead(ctx, a, h) {
  ctx.save();
  ctx.translate(h.x, h.y);
  ctx.rotate(a.tilt || 0);
  ctx.scale(h.s, h.s);
  const jaw = (a.talk || 0);
  // the detailed head (relief sprite + blinking lids over empty sockets);
  // the grin is drawn in the same face units so it sits in the relief
  ctx.scale(HEAD_K, HEAD_K);
  const turn = (a.look || 0) * 0.35;
  drawFace(ctx, dealerArt(), {
    turn, t: a.t || 0,
    blinkK: a.blinkK != null ? a.blinkK : (a.blink ? 1 : 0), gaze: { x: 0, y: 0 }, mouth: 0,
  });
  drawGrin(ctx, a, jaw, turn);
  ctx.restore();
}
const HEAD_K = 1.31;
let _dealerArt = null;
function dealerArt() { return _dealerArt ||= makeHeadArt(DEALER_LOOK, FACE_TRAITS.dealer); }

// Teeth set round the curve of the jaw: each tooth sits at an angle phi on
// an arc, so they narrow and fall into shadow toward the mouth corners.
const UPPER_T = [
  // [width weight, length, shade, gone]
  [0.8, 2.0, 0.55], [0.9, 2.1, 0.7], [1, 2.2, 0.75], [1, 2.0, 0.6], [1.05, 2.3, 0.85], [1.25, 2.4, 0.95],
  [1.3, 2.5, 0.9], [1.1, 1.6, 0.5, 1], [1.0, 2.3, 0.8], [1.0, 2.0, 0.7], [0.9, 2.2, 0.55], [0.8, 1.9, 0.5], [0.7, 1.8, 0.45],
];
const LOWER_T = [[0.8, 1.8, 0.4], [0.9, 2.0, 0.5], [0.9, 2.1, 0.55], [1, 2.2, 0.6], [1, 2.2, 0.65, 1], [1, 2.4, 0.7], [1, 2.4, 0.66], [1, 2.2, 0.6], [0.9, 2.0, 0.55], [0.9, 1.9, 0.45], [0.8, 1.8, 0.4]];
const ENAMEL = [[216, 200, 158], [196, 172, 112], [170, 140, 82], [226, 212, 176], [150, 118, 64]];
function drawGrin(ctx, a, jaw, turn) {
  const my = FACE_TRAITS.dealer.mouthY;
  const W = 4.5 + (a.grin || 0) * 0.35;
  const shiftX = turn * 1.6;
  const open = 0.15 + jaw * 1.7;
  const upY = (u) => my - 1.45 - u * u * 1.05;                 // top of the opening
  const loY = (u) => my + 2.05 + open * (1 - u * u) - u * u * 2.2;
  const occ = (u) => my + 0.55 + open * 0.35 * (1 - u * u) - u * u * 1.6;
  const path = () => {
    ctx.beginPath();
    for (let i = 0; i <= 24; i++) { const u = -1 + i / 12; ctx.lineTo(shiftX + u * W, upY(u)); }
    for (let i = 24; i >= 0; i--) { const u = -1 + i / 12; ctx.lineTo(shiftX + u * W, loY(u)); }
    ctx.closePath();
  };
  ctx.save();
  path();
  ctx.fillStyle = '#0b0303'; ctx.fill();
  ctx.clip();
  // gums: receded far up the roots, dark and swollen in places
  ctx.fillStyle = '#4a1612';
  ctx.beginPath();
  for (let i = 0; i <= 24; i++) { const u = -1 + i / 12; ctx.lineTo(shiftX + u * W, upY(u) - 0.2); }
  for (let i = 24; i >= 0; i--) { const u = -1 + i / 12; ctx.lineTo(shiftX + u * W, upY(u) + 0.75 - u * u * 0.3); }
  ctx.fill();
  const row = (T, top, bot, lower) => {
    let total = 0; for (const t of T) total += t[0];
    let acc = 0;
    for (let i = 0; i < T.length; i++) {
      const [wk, len, sh, gone] = T[i];
      const p0 = -1.25 + (acc / total) * 2.5, p1 = -1.25 + ((acc + wk) / total) * 2.5;
      acc += wk;
      if (gone) continue;
      const x0 = Math.sin(p0) / Math.sin(1.25), x1 = Math.sin(p1) / Math.sin(1.25);
      const um = (x0 + x1) / 2, face = Math.cos((p0 + p1) / 2);   // how much it faces us
      const X0 = shiftX + x0 * W + 0.05, X1 = shiftX + x1 * W - 0.05;
      const yA = lower ? occ(um) + 0.05 : top(um) + 0.3, yB = lower ? Math.min(bot(um) + 0.3, occ(um) + len + 0.6) : occ(um) + (len - 2.2) * 0.4;
      if (yB <= yA) continue;
      const e = ENAMEL[(i * 3 + (lower ? 1 : 0)) % ENAMEL.length];
      const gold = !lower && i === 9;
      const base = gold ? [196, 146, 52] : e;
      const k = sh * (0.35 + 0.65 * face) * (lower ? 0.7 : 1);
      // cylinder shading across the tooth: rounded, lit from upper left
      const g = ctx.createLinearGradient(X0, 0, X1, 0);
      const cc = (m) => `rgb(${base[0] * k * m | 0},${base[1] * k * m | 0},${base[2] * k * m | 0})`;
      g.addColorStop(0, cc(0.45)); g.addColorStop(0.3, cc(1.08)); g.addColorStop(0.7, cc(0.85)); g.addColorStop(1, cc(0.4));
      ctx.fillStyle = g;
      ctx.beginPath();
      if (lower) { ctx.moveTo(X0, yB); ctx.lineTo(X0, yA + 0.25); ctx.quadraticCurveTo((X0 + X1) / 2, yA - 0.15, X1, yA + 0.25); ctx.lineTo(X1, yB); }
      else { ctx.moveTo(X0, yA); ctx.lineTo(X1, yA); ctx.lineTo(X1, yB - 0.3); ctx.quadraticCurveTo((X0 + X1) / 2, yB + 0.15, X0, yB - 0.3); }
      ctx.closePath(); ctx.fill();
      // exposed root: browner near the gum, the decay line between
      if (!lower) {
        ctx.fillStyle = `rgba(${gold ? '120,80,30' : '96,66,30'},0.75)`;
        ctx.fillRect(X0, yA, X1 - X0, 0.55);
        if ((i * 7) % 5 === 1) { ctx.fillStyle = 'rgba(40,22,10,0.8)'; ctx.fillRect(X0 + (X1 - X0) * 0.55, yA + 0.6, (X1 - X0) * 0.3, 0.5); }
      }
      // wet glint on the lit side of the front teeth
      if (face > 0.75) { ctx.fillStyle = `rgba(255,248,225,${gold ? 0.7 : 0.35})`; ctx.fillRect(X0 + (X1 - X0) * 0.22, yA + 0.6, 0.18, Math.max(0.2, (yB - yA) - 1.1)); }
    }
  };
  if (jaw > 0.25) {
    ctx.fillStyle = `rgba(96,34,34,${Math.min(0.85, jaw)})`;
    ell(ctx, shiftX, occ(0) + open * 0.9, W * 0.45, open * 0.45); ctx.fill();
  }
  row(UPPER_T, upY, null, false);
  row(LOWER_T, null, loY, true);
  // the upper lip casts a shadow down onto the teeth; the corners sink into
  // the cheeks; the lower row is in the dark of the open jaw
  const sg = ctx.createLinearGradient(0, my - 2.6, 0, my - 0.2);
  sg.addColorStop(0, 'rgba(10,2,2,0.8)'); sg.addColorStop(1, 'rgba(10,2,2,0)');
  ctx.fillStyle = sg; ctx.fillRect(shiftX - W - 1, my - 4, 2 * W + 2, 3.8);
  const cg = ctx.createRadialGradient(shiftX, my + 0.4, W * 0.45, shiftX, my + 0.4, W * 1.05);
  cg.addColorStop(0, 'rgba(8,2,2,0)'); cg.addColorStop(1, 'rgba(8,2,2,0.85)');
  ctx.fillStyle = cg; ctx.fillRect(shiftX - W - 1, my - 4, 2 * W + 2, 10);
  if (jaw > 0.25) {
    // spit strings between the rows
    ctx.strokeStyle = 'rgba(210,200,190,0.4)'; ctx.lineWidth = 0.12;
    ctx.beginPath(); ctx.moveTo(shiftX - 1.6, occ(-0.3)); ctx.quadraticCurveTo(shiftX - 1.4, occ(-0.3) + open * 0.8, shiftX - 1.2, loY(-0.25) - 0.4); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(shiftX + 2.3, occ(0.45)); ctx.lineTo(shiftX + 2.4, loY(0.45) - 0.3); ctx.stroke();
  }
  ctx.restore();
  // lip rims: lit top edge of the lower lip, the wet line of the upper
  ctx.lineWidth = 0.2;
  ctx.strokeStyle = 'rgba(40,14,14,0.9)'; path(); ctx.stroke();
  ctx.strokeStyle = 'rgba(210,170,160,0.28)'; ctx.lineWidth = 0.16;
  ctx.beginPath();
  for (let i = 3; i <= 21; i++) { const u = -1 + i / 12; ctx.lineTo(shiftX + u * W, loY(u) + 0.25); }
  ctx.stroke();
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

// Arm segments are relief sprites built along +x (bone start at the origin)
// and drawn rotated. Each is baked with the lamp rotated into its own frame,
// at quantized angles, so a hanging arm is lit from above like a raised one.
const ANG_STEPS = 72;
const _segs = new Map();
const _segQueue = [];
const SHIRT_RGB = [133, 124, 112];
export const DEALER_SKIN = [170, 155, 130];
function upperSampler(len) {
  const c = [0, 0, 0];
  return (x, y, s) => {
    const t = clamp(x / len, 0, 1);
    // the sleeve: full at the shoulder, cinched by the garter, loose again,
    // bunched at the elbow
    let r = 5.1 - t * 1.4 - 0.75 * Math.exp(-(((t - 0.42) / 0.035) ** 2)) + 0.35 * Math.exp(-(((t - 0.5) / 0.06) ** 2)) + 0.3 * Math.exp(-(((t - 0.34) / 0.05) ** 2));
    r += (vnoise(x * 0.35, y > 0 ? 3 : 7, 341) - 0.5) * 0.35;
    const d = segDist(x, y, 0, 0, len, 0);
    if (d > r) return;
    s.a = clamp((r - d) * 3, 0, 1);
    const cyl = Math.sqrt(Math.max(0, 1 - (d / r) ** 2));
    s.h = cyl * r;
    // drag folds diagonally from the shoulder, rings bunched at the elbow
    const fold = Math.sin(x * 0.45 + y * 0.7 + vnoise(x * 0.2, y * 0.2, 343) * 2.5) * 0.18 + Math.sin(x * 1.6 - y * 0.4) * 0.14 * sm((t - 0.72) / 0.2);
    s.h += fold * cyl;
    c[0] = SHIRT_RGB[0]; c[1] = SHIRT_RGB[1]; c[2] = SHIRT_RGB[2];
    const g = fbm(x * 0.25, y * 0.25, 345, 4);
    c[0] *= 0.7 + g * 0.45; c[1] *= 0.68 + g * 0.45; c[2] *= 0.62 + g * 0.45;
    // yellowed sweat under the arm, grey grime at the elbow, old blood flecks
    if (t < 0.3) mixc(c, [138, 118, 66], 0.35 * sm((0.3 - t) / 0.2) * sm(-y / r));
    mixc(c, [70, 62, 54], 0.4 * sm((t - 0.82) / 0.12));
    const bl = spots(x, y + 30, 0.55, 347, 0.12);
    if (bl.d < 0.12 + bl.id * 0.2) mixc(c, [86, 26, 20], 0.55);
    if (((Math.floor(x * 5) + Math.floor(y * 5)) & 1) === 0) mulc(c, 1.03);
    s.sss = 0.15; s.spec = 0.05; s.gloss = 10;
    // the sleeve garter: red elastic with a tarnished clasp
    const gt = Math.abs(t - 0.42) * len;
    if (gt < 0.75) {
      c[0] = 112; c[1] = 18; c[2] = 22;
      if (((Math.floor(x * 6) + Math.floor(y * 3)) & 1) === 0) mulc(c, 0.85);
      s.h += 0.4; s.spec = 0.18; s.gloss = 18;
      if (Math.abs(y) < 0.9) { c[0] = 150; c[1] = 126; c[2] = 70; s.spec = 0.6; s.gloss = 50; s.h += 0.3; }
    }
    // shoulder seam
    if (Math.abs(x - 1.5) < 0.12 && t < 0.2) { mulc(c, 0.6); s.h -= 0.15; }
    s.r = c[0]; s.g = c[1]; s.b = c[2];
  };
}
function foreSampler(len) {
  const c = [0, 0, 0];
  const SK = DEALER_SKIN;
  return (x, y, s) => {
    const t = clamp(x / len, 0, 1);
    const ROLL = 0.33;
    let r;
    if (t < ROLL) r = 3.9 - t * 1.2 + 0.7 * Math.exp(-(((t - ROLL + 0.035) / 0.045) ** 2));   // rolled-up sleeve
    else r = 2.85 + 0.35 * Math.exp(-(((t - 0.45) / 0.12) ** 2)) - (t - ROLL) * 1.35;          // wasted forearm
    // the knob of the wrist bone pokes out on one side
    if (y > 0) r += 0.45 * Math.exp(-(((t - 0.93) / 0.035) ** 2));
    const d = segDist(x, y, 0, 0, len, 0);
    if (d > r) return;
    s.a = clamp((r - d) * 3, 0, 1);
    const cyl = Math.sqrt(Math.max(0, 1 - (d / r) ** 2));
    s.h = cyl * r;
    if (t < ROLL) {
      // cuff: thick roll of shirt with ring folds
      c[0] = SHIRT_RGB[0] * 0.85; c[1] = SHIRT_RGB[1] * 0.83; c[2] = SHIRT_RGB[2] * 0.8;
      s.h += Math.sin(x * 2.4) * 0.22 * cyl;
      const g = fbm(x * 0.3, y * 0.3, 351, 3);
      mulc(c, 0.72 + g * 0.45);
      if (t > ROLL - 0.08) { mulc(c, 1.08); s.h += 0.2; }
      if (t > ROLL - 0.012) { mulc(c, 0.55); }
      s.sss = 0.15; s.spec = 0.05; s.gloss = 10;
    } else {
      c[0] = SK[0]; c[1] = SK[1]; c[2] = SK[2];
      // two tendons run down to the wrist; the bone shows along the top
      const u = (t - ROLL) / (1 - ROLL);
      s.h += 0.3 * sm((u - 0.4) / 0.3) * (Math.exp(-(((y - 0.7) / 0.3) ** 2)) + Math.exp(-(((y + 0.5) / 0.3) ** 2)));
      s.h += 0.25 * Math.exp(-(((y - r * 0.55) / 0.5) ** 2));
      // veins standing up under the thin skin
      const v = ridges(x * 0.6, y * 1.2, 0.5, 353, 0.04);
      if (v) { s.h += 0.2 * v; mixc(c, [100, 104, 118], 0.3 * v); }
      // mottling, liver spots, sparse long dark hairs
      const m = fbm(x * 0.6, y * 0.6, 355, 3);
      mulc(c, 0.88 + m * 0.18);
      const sp = spots(x, y, 0.9, 357, 0.35);
      if (sp.d < 0.25 + sp.id * 0.2) mixc(c, [110, 86, 56], 0.5);
      if (hash2(Math.floor(x * 1.5), Math.floor(y * 6), 359) > 0.97) mulc(c, 0.75);
      // a raw ligature bruise round the wrist: yellow, purple, split
      const br = Math.exp(-(((t - 0.88) / 0.035) ** 2));
      mixc(c, [92, 60, 92], br * 0.55);
      mixc(c, [150, 140, 70], Math.exp(-(((t - 0.83) / 0.03) ** 2)) * 0.25);
      if (br > 0.6 && hash2(Math.floor(x * 4), Math.floor(y * 4), 361) > 0.7) { mixc(c, [120, 30, 26], 0.7); s.spec = 0.4; s.gloss = 40; }
      // shadow of the cuff onto the arm just below it
      mulc(c, 1 - 0.35 * Math.exp(-((t - ROLL) / 0.03)));
      s.sss = 0.45; s.spec = Math.max(s.spec, 0.12); s.gloss = Math.max(s.gloss, 24);
    }
    s.r = c[0]; s.g = c[1]; s.b = c[2];
  };
}
function segKey(kind, q) { return kind + q; }
function buildSeg(kind, q) {
  const ang = (q / ANG_STEPS) * Math.PI * 2;
  const len = kind === 'upper' ? UPPER : FORE;
  const spr = renderRelief({ x0: -6, y0: -6.5, x1: len + 4.5, y1: 6.5 }, 3,
    kind === 'upper' ? upperSampler(len) : foreSampler(len),
    { light: lightFor(ang), cavity: 0.5, cavityRadius: 1.2, shadowLen: 2 });
  _segs.set(segKey(kind, q), spr);
  return spr;
}
// nearest built sprite for an angle; queue the exact one for later frames
function segFor(kind, ang) {
  const f = ((ang / (Math.PI * 2)) * ANG_STEPS % ANG_STEPS + ANG_STEPS) % ANG_STEPS;
  const q = Math.round(f) % ANG_STEPS;
  const hit = _segs.get(segKey(kind, q));
  if (hit) return { spr: hit, qa: (q / ANG_STEPS) * Math.PI * 2 };
  if (!_segQueue.some((j) => j.kind === kind && j.q === q)) _segQueue.push({ kind, q });
  for (let k = 1; k < ANG_STEPS / 2; k++) {
    for (const qq of [(q + k) % ANG_STEPS, (q - k + ANG_STEPS) % ANG_STEPS]) {
      const s2 = _segs.get(segKey(kind, qq));
      if (s2) return { spr: s2, qa: (qq / ANG_STEPS) * Math.PI * 2 };
    }
  }
  return { spr: buildSeg(kind, q), qa: (q / ANG_STEPS) * Math.PI * 2 };
}
export function pumpDealerBuilds(budgetMs = 4) {
  const t0 = performance.now();
  while (_segQueue.length && performance.now() - t0 < budgetMs) {
    const j = _segQueue.shift();
    if (!_segs.has(segKey(j.kind, j.q))) buildSeg(j.kind, j.q);
  }
}
// pre-bake the angles the arms use at rest so the first frames are right
export function prewarmDealer() {
  for (const side of [-1, 1]) {
    const S = side < 0 ? SHOULDER_L : SHOULDER_R;
    const k = solveElbow(S, { x: side * 22, y: 6 }, side);
    segFor('upper', Math.atan2(k.y - S.y, k.x - S.x));
    segFor('fore', Math.atan2(k.hy - k.y, k.hx - k.x));
  }
  pumpDealerBuilds(1e9);
}
function drawSeg(ctx, kind, x0, y0, x1, y1, wScale = 1) {
  const ang = Math.atan2(y1 - y0, x1 - x0);
  const { spr } = segFor(kind, ang);
  const len = kind === 'upper' ? UPPER : FORE;
  ctx.save();
  ctx.translate(x0, y0); ctx.rotate(ang);
  ctx.scale(Math.hypot(x1 - x0, y1 - y0) / len, wScale);
  drawRelief(ctx, spr);
  ctx.restore();
}

export function drawDealerArms(ctx, a) {
  pumpDealerBuilds(3);
  const lean = a.lean || 0;
  for (const side of [-1, 1]) {
    const S0 = side < 0 ? SHOULDER_L : SHOULDER_R;
    const S = { x: S0.x, y: S0.y + lean * 7 };
    const hand = side < 0 ? a.hands.L : a.hands.R;
    const k = solveElbow(S, hand, side);
    const sc = hand.scale || 1;
    // soft contact shadow where the arm hangs against the body
    ctx.save();
    ctx.globalAlpha *= 0.35;
    ctx.fillStyle = rad(ctx, (S.x + k.x) / 2 - side * 2, (S.y + k.y) / 2 + 2, 1, 9, [[0, 'rgba(0,0,0,0.9)'], [1, 'rgba(0,0,0,0)']]);
    ctx.fillRect((S.x + k.x) / 2 - side * 2 - 9, (S.y + k.y) / 2 - 7, 18, 18);
    ctx.restore();
    // forearm first (it's further from the lamp's view behind the elbow
    // bunching), then the sleeve over the joint, then the hand
    drawSeg(ctx, 'fore', k.x, k.y, k.hx, k.hy, 1 + (sc - 1) * 0.35);
    drawSeg(ctx, 'upper', S.x, S.y, k.x, k.y);
    drawHand(ctx, k.hx, k.hy, Math.atan2(k.hy - k.y, k.hx - k.x), hand.pose || 'flat', sc, side);
  }
}

function drawHand(ctx, x, y, ang, pose, sc, side) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.scale(sc, sc * (side < 0 ? -1 : 1));
  drawRelief(ctx, dealerHand(pose, ang, side < 0));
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
    const ex = side * 3.05 * HEAD_K + (a.look || 0) * 0.7, ey = -2.25 * HEAD_K;
    ctx.fillStyle = `rgba(255,200,170,${0.55 * glow})`;
    ctx.fillRect(ex - 0.4, ey - 0.4, 0.8, 0.8);
  }
  if (Math.sin((a.t || 0) * 0.8) > 0.985) {
    ctx.fillStyle = 'rgba(255,220,140,0.9)'; ctx.fillRect(1.6 * HEAD_K, (FACE_TRAITS.dealer.mouthY - 0.6) * HEAD_K, 0.6, 0.6);
  }
  ctx.restore();
}

// ---------------------------------------------------------------- relief parts
const BODY_SY = -64;
const NECK_LEN = 16;
let _neck = null;
function neckSprite() {
  if (_neck) return _neck;
  const c = [0, 0, 0], SK = DEALER_SKIN, L = NECK_LEN;
  _neck = renderRelief({ x0: -9.5, y0: -1, x1: 9.5, y1: L + 1 }, 4, (x, y, s) => {
    const v = clamp(y / L, 0, 1), ax = Math.abs(x);
    // thin at the throat, flaring into the trapezius at the bottom
    const hw = 3.9 + v * 0.5 + 4.8 * _sm((v - 0.62) / 0.38) ** 2;
    if (ax > hw || y < -0.5 || y > L + 0.6) return;
    s.a = _sm((hw - ax) * 2.5) * _sm((L + 0.6 - y) * 2);
    const cyl = Math.sqrt(Math.max(0, 1 - (ax / hw) ** 2));
    s.h = cyl * 4.2;
    // the two cords of the neck running from behind the ears to the
    // notch above the breastbone, the hollow between them, the windpipe
    const cx = 3.4 - v * 2.6;
    const cord = Math.exp(-(((ax - cx) / 0.75) ** 2)) * (0.3 + v * 0.7);
    s.h += 0.9 * cord;
    s.h -= 0.8 * gauss(x, y, 0, L - 0.5, 1.4, 1.6);
    s.h += 0.5 * gauss(x, y, 0, L * 0.42, 1.2, 1.6);                 // adam's apple
    for (let i = 0; i < 5; i++) s.h += 0.12 * gauss(x, y, 0, L * (0.55 + i * 0.07), 1.1, 0.25);
    c[0] = SK[0]; c[1] = SK[1]; c[2] = SK[2];
    mulc(c, 0.86 + fbm(x * 0.6, y * 0.6, 371, 3) * 0.25);
    // skin folds round the throat, grey stubble, a grime ring at the collar
    const fold = Math.max(0, Math.sin(y * 1.9 + Math.sin(x * 0.4) * 0.8) - 0.75) * (1 - cord);
    s.h -= fold * 0.5; mulc(c, 1 - fold * 0.5);
    if (v < 0.35 && hash2(Math.floor(x * 9), Math.floor(y * 9), 373) > 0.82) mixc(c, [80, 76, 70], 0.3);
    mixc(c, [72, 60, 42], 0.5 * _sm((v - 0.8) / 0.2));
    // a vein and the marks of old stitches across the throat
    const vn = segDist(x, y, 2.6, 1, 3.4, L * 0.8);
    if (vn < 0.35) { s.h += 0.18 * (1 - vn / 0.35); mixc(c, [90, 96, 118], 0.4 * (1 - vn / 0.35)); }
    const scar = Math.abs(y - (L * 0.3 + x * 0.12));
    if (scar < 0.3 && ax < 3.4) { mixc(c, [140, 92, 84], 0.6); s.h -= 0.15; if (((x * 1.4) % 1 + 1) % 1 < 0.2) mixc(c, [20, 12, 12], 0.8); }
    s.sss = 0.4; s.spec = 0.1 + 0.1 * cord; s.gloss = 26;
    s.r = c[0]; s.g = c[1]; s.b = c[2];
  }, { cavity: 0.6, cavityRadius: 1.0, shadowLen: 2 });
  return _neck;
}
let _collar = null;
function collarSprite() {
  if (_collar) return _collar;
  const c = [0, 0, 0];
  // collar wings and the bow, in local units with y = 0 at the collar line
  const inTri = (x, y, ax, ay, bx, by, cx, cy) => {
    const d1 = (x - bx) * (ay - by) - (ax - bx) * (y - by);
    const d2 = (x - cx) * (by - cy) - (bx - cx) * (y - cy);
    const d3 = (x - ax) * (cy - ay) - (cx - ax) * (y - ay);
    return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
  };
  _collar = renderRelief({ x0: -10, y0: -7, x1: 10, y1: 6 }, 5, (x, y, s) => {
    const ax = Math.abs(x), side = x < 0 ? -1 : 1;
    // the knot and two crumpled lobes of the tie
    const knot = (x / 1.5) ** 2 + ((y - 1.2) / 1.8) ** 2;
    const lobeT = (ax - 1) / 5.8;
    const lobeH = 1.4 + lobeT * 2.4 - Math.abs(Math.sin(lobeT * 3.1)) * 0.6;
    const inLobe = lobeT > 0 && lobeT < 1 && Math.abs(y - 1.0 + lobeT * 0.4) < lobeH;
    if (knot < 1 || inLobe) {
      s.a = 1;
      const crumple = vnoise(x * 1.3, y * 1.3, 381);
      s.h = 2.2 + (knot < 1 ? 0.8 * Math.sqrt(1 - knot) : (1 - lobeT) * 0.8 + crumple * 0.7 + Math.sin(y * 2.5 + x) * 0.25);
      c[0] = 22; c[1] = 16; c[2] = 18;
      mulc(c, 0.85 + crumple * 0.45);
      s.spec = 0.45; s.gloss = 30; s.sss = 0;
      // greasy fingermarks and a dried drip on the satin
      if (gauss(x, y, 3.5, 0.5, 1, 0.8) > 0.5) mixc(c, [60, 30, 26], 0.4);
      s.r = c[0]; s.g = c[1]; s.b = c[2];
      return;
    }
    // stiff wing collar: points folded down, standing band behind
    const wing = inTri(ax, y, 1.2, 0.5, 5.6, -5.4, 8.2, -0.6);
    const band = false;
    if (wing || band) {
      s.a = 1;
      s.h = wing ? 1.4 + (8.2 - ax) * 0.08 + (y + 5) * 0.06 : 0.6;
      c[0] = 172; c[1] = 162; c[2] = 140;
      mulc(c, 0.78 + fbm(x * 0.5, y * 0.5, 383, 3) * 0.35);
      mixc(c, [128, 108, 64], 0.4 * _sm((ax - 5) / 3));      // yellowed at the tips
      if (!wing) mulc(c, 0.62);
      // a fold line, a smear of blood on the right wing
      if (wing && Math.abs((ax - 1.2) * 0.86 + (y - 0.5) * 0.6) < 0.18) { mulc(c, 0.75); s.h -= 0.1; }
      if (side > 0 && gauss(x, y, 5.6, -2.2, 1.2, 0.9) > 0.4) mixc(c, [92, 26, 22], 0.6);
      s.spec = 0.08; s.gloss = 14; s.sss = 0.1;
      s.r = c[0]; s.g = c[1]; s.b = c[2];
    }
  }, { cavity: 0.5, cavityRadius: 0.8, shadowLen: 2.2 });
  return _collar;
}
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
    const half = 25.8 - 3.2 * _sm((y - (sy + 28)) / 40);          // narrows to a starved waist
    if (y < top || ax > half || y > 6.5) return;
    s.a = _sm((half - ax) * 2) * _sm((y - top) * 2.5);
    // bony shoulders: a narrow chest with collarbones and shoulder knobs poking the shirt
    let h = Math.sqrt(Math.max(0, 1 - (ax / 27) ** 2)) * 9;
    h += 1.2 * gauss(ax, y, 21, sy + 2, 2.5, 2.2) + 0.5 * Math.exp(-((segDist(ax, y, 3, sy - 2, 16, sy + 1) / 0.6) ** 2));
    s.h = h; s.sss = 0.1; s.spec = 0.06; s.gloss = 12;
    const vH = Math.max(0, 11 - (y - (sy - 3)) * 0.45);   // vest opening
    const inVest = ax > vH && y > sy - 3 + Math.max(0, (ax - 11) * 0.9);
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
function dealerHand(pose, ang = 0, mirror = false) {
  const q = Math.round(((ang / (Math.PI * 2)) * 24 % 24 + 24) % 24) % 24;
  const key = pose + q + (mirror ? 'm' : '');
  if (_hands[key]) return _hands[key];
  const F = FINGERS[pose] || FINGERS.flat, c = [0, 0, 0];
  const segs = F.map(([len, off, rot, straight]) => {
    const ex = 5.5 + Math.cos(rot) * len, ey = off + Math.sin(rot) * len;
    return { x0: 5.5, y0: off, x1: ex, y1: ey, len, curled: !straight };
  });
  const thumbRot = pose === 'open' ? -0.9 : -0.5;
  const th = { x0: 3, y0: -2.6, x1: 3 + Math.cos(thumbRot) * 6, y1: -2.6 + Math.sin(thumbRot) * 6 };
  _hands[key] = renderRelief({ x0: -2.5, y0: -8.5, x1: 18, y1: 7 }, 5, (x, y, s) => {
    let h = -1, nail = 0, knuckle = 0;
    // palm / back of hand
    const px = (x - 2.5) / 4.2, py = y / 3.3, pr = px * px + py * py;
    if (pr < 1) h = 0.85 * Math.sqrt(1 - pr) + 0.3;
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
    c[0] = DEALER_SKIN[0] * 0.8; c[1] = DEALER_SKIN[1] * 0.78; c[2] = DEALER_SKIN[2] * 0.76;
    mulc(c, 0.85 + fbm(x * 0.7, y * 0.7, 325, 3) * 0.3);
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
  }, { cavity: 0.5, cavityRadius: 0.6, shadowLen: 1.5, light: lightFor((q / 24) * Math.PI * 2, mirror) });
  return _hands[key];
}
