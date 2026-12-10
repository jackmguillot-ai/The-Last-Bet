// Anatomy: sculpts a whole character (body, clothes, head, face, hair, hat,
// hands, teeth, eyes, lids) as blended forms and meshes it into one skinned
// polygon model. Character space: metres, y up, the character faces +z and
// +x is the character's left. Origin: the floor under the middle of the hips.
// The bind pose is seated at the table: forearms forward on the felt.
import {
  Sculpt, ellipsoid, limb, flatLimb, rbox, torus, chain, plane, displace, frameAlong, rotXYZ,
  fbm3, noise3, smoothstep, clamp, mix, meshSculpt,
} from './sculpt.js';
import { surfaceZ, boneRegions } from './anatGrid.js';

// Real anatomy (signed distance grids of a real human, per character): set by
// the Blender pipeline's blueprint export; without it, the old forms.
const ANAT = {};
export function setAnatomy(id, a) { if (a) ANAT[id] = a; else delete ANAT[id]; }

// ---------------------------------------------------------------- skeleton
export const BONE_NAMES = [
  'pelvis', 'spine', 'chest', 'neck', 'head', 'jaw',
  'clavL', 'uarmL', 'farmL', 'handL', 'clavR', 'uarmR', 'farmR', 'handR',
  'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR',
];
const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];
for (const side of ['L', 'R']) for (const f of FINGERS) for (let k = 1; k <= 3; k++) BONE_NAMES.push(f + k + side);
BONE_NAMES.push('eyeL', 'eyeR', 'lidL', 'lidR', 'lidLoL', 'lidLoR', 'hat');
export const B = Object.fromEntries(BONE_NAMES.map((n, i) => [n, i]));
export const BONE_PARENT = {
  pelvis: null, spine: 'pelvis', chest: 'spine', neck: 'chest', head: 'neck', jaw: 'head',
  clavL: 'chest', uarmL: 'clavL', farmL: 'uarmL', handL: 'farmL',
  clavR: 'chest', uarmR: 'clavR', farmR: 'uarmR', handR: 'farmR',
  thighL: 'pelvis', shinL: 'thighL', footL: 'shinL', thighR: 'pelvis', shinR: 'thighR', footR: 'shinR',
  eyeL: 'head', eyeR: 'head', lidL: 'head', lidR: 'head', lidLoL: 'head', lidLoR: 'head', hat: 'head',
};
for (const side of ['L', 'R']) for (const f of FINGERS) for (let k = 1; k <= 3; k++) BONE_PARENT[f + k + side] = k === 1 ? 'hand' + side : f + (k - 1) + side;

// ---------------------------------------------------------------- colour
export function hex(h) {
  const n = parseInt(h.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
const mulc = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const mixc = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  lerp: (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
};
const MX = (p) => [-p[0], p[1], p[2]];

// materials: [roughness, sheen(cloth), subsurface]
const M_SKIN = [0.62, 0, 1], M_SKIN_WET = [0.32, 0, 1], M_CLOTH = [0.92, 0.6, 0], M_WOOL = [0.97, 0.8, 0];
const M_SATIN = [0.38, 0.3, 0], M_LEATHER = [0.5, 0.1, 0], M_HAIR = [0.55, 0.35, 0.15], M_HAIR_SLICK = [0.3, 0.1, 0.1];
const M_TEETH = [0.35, 0, 0.4], M_NAIL = [0.35, 0, 0.3], M_METAL = [0.28, 0, 0], M_PEARL = [0.22, 0, 0.2], M_PORCELAIN = [0.18, 0, 0.1];
const M_EYE = [0.08, 0, 0.3], M_INSIDE = [0.6, 0, 0.6];

// ---------------------------------------------------------------- spec
// Proportions and face traits per character (and THE HOUSE).
const FACES = {
  widow: { female: 1, jaw: 0.86, cheek: 1.12, gaunt: 0.55, nose: 0.88, noseHook: 0.1, brow: 0.7, lipsFull: 0.85, lipCol: '#5e0a12', sockets: 1.25, eyeDark: 0.7, ears: 0.9, age: 0.35, chin: 0.9 },
  butcher: { female: 0, jaw: 1.28, cheek: 1.0, gaunt: 0, nose: 1.25, noseBroken: 1, noseHook: 0, brow: 1.45, lipsFull: 1.1, sockets: 1.15, ears: 1.05, cauli: 1, age: 0.45, chin: 1.2, neck: 1.35, jowls: 1, scar: 1, stubble: 0.8 },
  gent: { female: 0, jaw: 1.0, cheek: 1.0, gaunt: 0.2, nose: 1.12, noseHook: 0.9, brow: 1.0, lipsFull: 0.75, sockets: 1.05, ears: 1.0, age: 0.6, chin: 1.1, ruddy: 0.6, longFace: 1.07 },
  drifter: { female: 0, jaw: 1.1, cheek: 1.08, gaunt: 0.45, nose: 1.05, noseHook: 0.3, brow: 1.25, lipsFull: 0.8, sockets: 1.3, eyeDark: 0.55, ears: 1.0, age: 0.45, chin: 1.05, stubble: 1, weather: 0.8, longFace: 1.04 },
  debtor: { female: 0, jaw: 0.95, cheek: 1.0, gaunt: 0.8, nose: 1.0, noseHook: 0.1, brow: 0.9, browWorry: 1, lipsFull: 0.95, sockets: 1.35, eyeDark: 0.85, bags: 1, ears: 1.08, age: 0.4, chin: 0.92, sweat: 1, bruise: 1, splitLip: 1 },
  saint: { female: 1, jaw: 0.85, cheek: 1.06, gaunt: 0.85, nose: 1.0, noseHook: 0.45, brow: 0.7, lipsFull: 0.6, sockets: 1.3, ears: 1.12, age: 1, wrinkles: 1, chin: 0.95, cataract: 1 },
  kid: { female: 0, jaw: 0.88, cheek: 0.95, gaunt: 0.1, nose: 0.85, noseHook: 0, brow: 0.85, lipsFull: 1.0, sockets: 1.0, ears: 1.2, age: 0, chin: 0.85, freckles: 1, roundFace: 1, bigEyes: 1 },
  masque: { female: 0, jaw: 1.0, cheek: 1.0, gaunt: 0.3, nose: 1.0, noseHook: 0.2, brow: 0.8, lipsFull: 0.9, sockets: 1.1, ears: 0.95, age: 0.4, chin: 1.0, mask: 1 },
  dealer: { female: 0, jaw: 1.18, cheek: 1.3, gaunt: 1.6, nose: 0.9, noseHook: 0.25, brow: 1.3, lipsFull: 0.35, sockets: 1.65, eyeDark: 1, ears: 1.25, age: 0.9, chin: 1.25, longFace: 1.22, grin: 1, wrinkles: 0.6, skull: 1 },
};
const BUILDS = {
  slim: { sw: 0.93, depth: 0.9, limb: 0.86, belly: 0, height: 1.0 },
  normal: { sw: 1.0, depth: 1.0, limb: 1.0, belly: 0.15, height: 1.0 },
  broad: { sw: 1.16, depth: 1.22, limb: 1.32, belly: 1, height: 1.02 },
  dealer: { sw: 1.02, depth: 0.82, limb: 0.78, belly: 0, height: 1.0 },
};

export function makeSpec(id, look) {
  const face = FACES[id] || FACES.gent;
  const build = BUILDS[id === 'dealer' ? 'dealer' : look.build] || BUILDS.normal;
  return { id, look, face, build, skin: hex(look.skin), seed: [...id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 997 };
}

// joint positions (bind pose, character space)
export function joints(spec) {
  const b = spec.build;
  const sw = 0.185 * b.sw;
  const J = {};
  J.pelvis = [0, 0.56, -0.01];
  J.spine = [0, 0.7, 0.0];
  J.chest = [0, 0.9, -0.005];
  J.neck = [0, 1.09, -0.012];
  J.head = [0, 1.175, 0.0];
  J.headC = [0, 1.258, 0.016];      // head sculpt origin
  J.jaw = v3.add(J.headC, [0, -0.012, -0.01]);
  J.clavL = [0.025, 1.065, 0.035]; J.clavR = MX(J.clavL);
  J.uarmL = [sw, 1.055, -0.005]; J.uarmR = MX(J.uarmL);
  const ua = 0.29 * (spec.id === 'dealer' ? 1.15 : 1), fa = 0.26 * (spec.id === 'dealer' ? 1.2 : 1);
  const ed = v3.norm([0.04, -0.8, 0.6]);
  J.farmL = v3.add(J.uarmL, v3.mul(ed, ua)); J.farmR = MX(J.farmL);
  // the forearm runs forward onto the felt (table top at 0.78)
  const wd = v3.norm([-0.16, -0.035, 1]);
  J.handL = v3.add(J.farmL, v3.mul(wd, fa)); J.handL[1] = Math.max(0.805, J.handL[1]); J.handR = MX(J.handL);
  J.thighL = [0.088 * b.sw, 0.52, 0.02]; J.thighR = MX(J.thighL);
  J.shinL = [0.1 * b.sw, 0.52, 0.46]; J.shinR = MX(J.shinL);
  J.footL = [0.1 * b.sw, 0.095, 0.5]; J.footR = MX(J.footL);
  J.ua = ua; J.fa = fa;
  return J;
}

// ---------------------------------------------------------------- helpers
// skin colour with mottling, veins and blood showing through
function skinCol(spec, extra = {}) {
  const base = spec.skin, seed = spec.seed;
  const f = spec.face;
  return (x, y, z) => {
    const m = fbm3(x * 55, y * 55, z * 55, seed, 3);
    let c = mulc(base, 0.86 + m * 0.24);
    // blotches: some red, some sallow
    const r = fbm3(x * 18 + 3, y * 18, z * 18, seed + 9, 3);
    c = mixc(c, [base[0] * 1.02, base[1] * 0.72, base[2] * 0.68], smoothstep(0.55, 0.75, r) * 0.45);
    c = mixc(c, [base[0] * 0.9, base[1] * 0.95, base[2] * 0.62], smoothstep(0.6, 0.8, 1 - r) * 0.25);
    if (f.weather) c = mixc(c, [0.45, 0.3, 0.22], 0.2 * f.weather * m);
    if (extra.dirty) c = mulc(c, 1 - extra.dirty * smoothstep(0.4, 0.7, fbm3(x * 30, y * 30, z * 30, seed + 4, 3)) * 0.4);
    return c;
  };
}
// woven cloth: a weave texture, dust, wear at the edges
function clothCol(hexc, seed, o = {}) {
  const base = hex(hexc);
  return (x, y, z) => {
    const g = fbm3(x * 40, y * 40, z * 40, seed, 3);
    const weave = (fbm3(x * 180, y * 180, z * 180, seed + 5, 2) - 0.5) * 0.08;
    let c = mulc(base, 0.82 + g * 0.3 + weave);
    if (o.pinstripe) { const s = Math.abs(((x * 55) % 1 + 1) % 1 - 0.5); c = mixc(c, [0.5, 0.47, 0.44], smoothstep(0.12, 0.0, s) * 0.18); }
    if (o.stain) {
      const st = fbm3(x * 14 + 7, y * 14, z * 14, seed + 3, 4);
      c = mixc(c, o.stain, smoothstep(0.62, 0.7, st) * (o.stainAmt ?? 0.75));
    }
    if (o.dust) c = mixc(c, [0.42, 0.38, 0.33], smoothstep(0.55, 0.85, g) * o.dust);
    return c;
  };
}
// blood: spatter blots and drips on whatever they land
function bloodPaint(sc, seed, region, amt = 1) {
  for (let i = 0; i < 26 * amt; i++) {
    const h = (k) => noise3(i * 1.7, k * 3.1, seed * 0.13, seed + k) * 2 - 1;
    const c = [region.c[0] + h(1) * region.r[0], region.c[1] + h(2) * region.r[1], region.c[2] + h(3) * region.r[2]];
    const s = 0.006 + Math.abs(h(4)) * 0.016;
    sc.paint(ellipsoid(c, [s * 1.4, s * (1 + Math.abs(h(5)) * 2), s * 1.4]), [0.32 + Math.abs(h(6)) * 0.12, 0.03, 0.025, 0.85], { mat: [0.35, 0, 0] });
  }
}

// ---------------------------------------------------------------- body
function sculptBody(spec, J) {
  const sc = new Sculpt({ wSigma: 0.022, cSigma: 0.0014 });
  const L = spec.look, b = spec.build, id = spec.id;
  const style = L.coat.style;
  const skin = skinCol(spec);
  const coatC = clothCol(L.coat.color, spec.seed + 1, { dust: 0.3, pinstripe: id === 'gent', stain: id === 'butcher' ? [0.3, 0.05, 0.03] : null });
  const shirtC = clothCol(L.shirt || '#c8bfae', spec.seed + 2, { dust: 0.2, stain: id === 'debtor' ? [0.62, 0.55, 0.32] : null, stainAmt: 0.5 });
  const trouser = clothCol(id === 'widow' || id === 'saint' ? L.coat.color : '#1e1b1a', spec.seed + 3, { dust: 0.25 });
  const coatMat = style === 'tux' ? M_SATIN : style === 'apron' ? M_LEATHER : style === 'coat' ? M_WOOL : M_CLOTH;
  const bare = style === 'apron';                       // arms bare
  const T = 0.011;                                       // cloth thickness
  const wr = (amp, sc2 = 1) => (x, y, z) => (fbm3(x * 26 * sc2, y * 9 * sc2, z * 26 * sc2, spec.seed + 11, 3) - 0.5) * amp;

  // ---- torso (under whatever covers it)
  const sw = b.sw, dp = b.depth, bl = b.belly;
  const torsoCol = bare ? shirtC : (style === 'shirt' ? shirtC : coatC);
  const torsoMat = bare ? M_CLOTH : (style === 'shirt' ? M_CLOTH : coatMat);
  const tAdd = (form, o = {}) => sc.add(form, { col: torsoCol, mat: torsoMat, k: 0.04, tag: 'torso', ...o });
  const A = ANAT[id];
  // the old torso, kept aside: the clothes' details (lapels, buttons, ties,
  // the apron) were placed on it, so they move by how far the real chest
  // lies from it
  const oldT = A ? new Sculpt({ wSigma: 0.022, cSigma: 0.0014 }) : null;
  const tAdd0 = tAdd;
  const tAddX = A ? (form, o = {}) => oldT.add(form, { k: 0.04, ...o }) : tAdd0;
  if (A) realBody(sc, spec, J, A, { torsoCol, torsoMat, coatC, coatMat, shirtC, trouser, skin, bare, style, T });
  {
  const tAdd = tAddX;
  tAdd(ellipsoid([0, 0.585, -0.015], [0.155 * sw, 0.1, 0.125 * dp]), { bone: B.pelvis });
  tAdd(ellipsoid([0, 0.73, 0.01 + bl * 0.03], [0.145 * sw + bl * 0.02, 0.13, 0.11 * dp + bl * 0.05]), { bone: B.spine });
  tAdd(ellipsoid([0, 0.905, -0.002], [0.158 * sw, 0.15, 0.112 * dp]), { bone: B.chest });
  // pectorals, lats, shoulder blades: the cloth drapes over real anatomy
  for (const s of [1, -1]) {
    tAdd(ellipsoid([s * 0.068 * sw, 0.975, 0.07 * dp], [0.072 * sw, 0.052, 0.042 * dp], rotXYZ(0, 0, s * 0.25)), { bone: B.chest, k: 0.03 });
    tAdd(ellipsoid([s * 0.1 * sw, 0.9, -0.045 * dp], [0.07 * sw, 0.13, 0.06 * dp]), { bone: B.chest, k: 0.04 });
    tAdd(ellipsoid([s * 0.072 * sw, 1.0, -0.07 * dp], [0.055, 0.06, 0.03]), { bone: B.chest, k: 0.03 });
    // trapezius slope from the neck to the shoulder
    tAdd(limb([s * 0.03, 1.115, -0.025], [s * 0.15 * sw, 1.07, -0.012], 0.034 * dp, 0.03 * dp), { bone: B.chest, k: 0.035 });
    // deltoid cap
    const dCol = bare ? skin : torsoCol, dMat = bare ? M_SKIN : torsoMat;
    (A ? oldT : sc).add(ellipsoid(v3.add(J['uarm' + (s > 0 ? 'L' : 'R')], [s * 0.012, -0.012, 0.004]), [0.041 * b.limb + (bare ? 0 : T), 0.05, 0.046 * b.limb + (bare ? 0 : T)]), { col: dCol, mat: dMat, k: 0.03, bone: B['clav' + (s > 0 ? 'L' : 'R')] });
    // glutes on the chair
    tAdd(ellipsoid([s * 0.078 * sw, 0.53, -0.05], [0.088 * sw, 0.072, 0.085]), { bone: B.pelvis, col: trouser, mat: M_CLOTH });
  }
  // the old neck (the head's own, in body space): collars and ties sat on it
  if (A) { const hc = J.headC, nk = (FACES[id] && FACES[id].neck) || 1; oldT.add(limb([hc[0], hc[1] - 0.04, hc[2] - 0.03], [hc[0], hc[1] - 0.21, hc[2] - 0.03], 0.046 * nk, 0.053 * nk), { k: 0.03 }); }
  }
  if (!A) {
  // wrinkles across the belly and under the arms
  sc.add(displace(ellipsoid([0, 0.76, 0.03], [0.13 * sw, 0.09, 0.1 * dp + bl * 0.05]), wr(1, 1.5), 0.004), { col: torsoCol, mat: torsoMat, k: 0.04, bone: B.spine });

  // ---- neck (skin; the head mesh carries it up into the jaw)
  sc.add(limb([0, 1.04, -0.01], [0, 1.19, 0.0], 0.054 * (spec.face.neck || 1), 0.047 * (spec.face.neck || 1)), { col: skin, mat: M_SKIN, k: 0.03, bone: B.neck });

  // ---- arms
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    const S = J['uarm' + side], E = J['farm' + side], W = J['hand' + side];
    const lk = b.limb;
    const sleeve = !bare;
    const upCol = sleeve ? coatC : skin, upMat = sleeve ? coatMat : M_SKIN;
    const th = sleeve ? T : 0;
    sc.add(flatLimb(S, E, 0.04 * lk + th, 0.033 * lk + th, 0.95, [0, 0, 1]), { col: upCol, mat: upMat, k: 0.025, bone: B['uarm' + side] });
    // biceps / triceps
    const mid = v3.lerp(S, E, 0.45);
    sc.add(ellipsoid(v3.add(mid, [0, 0.0, 0.022]), [0.027 * lk + th, 0.06, 0.024 * lk + th], frameAlong(v3.sub(E, S), [0, 0, 1])), { col: upCol, mat: upMat, k: 0.02, bone: B['uarm' + side] });
    sc.add(ellipsoid(v3.add(v3.lerp(S, E, 0.4), [0, 0.0, -0.022]), [0.026 * lk + th, 0.07, 0.022 * lk + th], frameAlong(v3.sub(E, S), [0, 0, 1])), { col: upCol, mat: upMat, k: 0.02, bone: B['uarm' + side] });
    // elbow: the point of the ulna and the crease of the sleeve
    sc.add(ellipsoid(v3.add(E, [s * 0.004, -0.008, -0.022]), [0.024 * lk + th, 0.022, 0.02]), { col: upCol, mat: upMat, k: 0.02, bone: B['farm' + side] });
    // forearm: flat oval section, swelling near the elbow, tapering to the wrist
    const fCol = sleeve && style !== 'shirt' ? coatC : (style === 'shirt' ? shirtC : skin);
    const fMat = sleeve ? (style === 'shirt' ? M_CLOTH : coatMat) : M_SKIN;
    const fw = sleeve ? T : 0;
    sc.add(flatLimb(E, v3.lerp(E, W, 0.93), 0.041 * lk + fw, 0.027 * lk + fw, 1.25, [0, 1, 0]), { col: fCol, mat: fMat, k: 0.025, bone: B['farm' + side] });
    sc.add(ellipsoid(v3.lerp(E, W, 0.25), [0.036 * lk + fw, 0.03 * lk + fw, 0.07], frameAlong(v3.sub(W, E), [0, 1, 0])), { col: fCol, mat: fMat, k: 0.025, bone: B['farm' + side] });
    if (sleeve) {
      // sleeve folds bunch at the elbow
      sc.add(displace(ellipsoid(E, [0.05 * lk, 0.05, 0.05 * lk]), wr(1.5, 2.4), 0.004), { col: fCol, mat: fMat, k: 0.02, bone: B['farm' + side] });
      // the cuff: shirt cuff peeking past the jacket sleeve
      const cuffC = style === 'shirt' ? shirtC : clothCol(L.shirt || '#c8bfae', spec.seed + 2, { dust: 0.35 });
      sc.add(flatLimb(v3.lerp(E, W, 0.9), v3.lerp(E, W, 1.0), 0.026 * lk + 0.004, 0.025 * lk + 0.004, 1.3, [0, 1, 0]), { col: cuffC, mat: M_CLOTH, k: 0.004, bone: B['farm' + side] });
    } else {
      // bare forearm: muscle, tendons, a mat of hair
      sc.add(ellipsoid(v3.add(v3.lerp(E, W, 0.3), [0, 0.012, 0]), [0.03 * lk, 0.022, 0.06], frameAlong(v3.sub(W, E), [0, 1, 0])), { col: skin, mat: M_SKIN, k: 0.02, bone: B['farm' + side] });
    }
  }

  }
  // ---- legs (trousers or skirt) and shoes
  const skirt = style === 'dress' || style === 'coat';
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    const H = J['thigh' + side], K = J['shin' + side], A = J['foot' + side];
    const lk = Math.sqrt(b.limb);
    if (!ANAT[id]) {
    sc.add(flatLimb(H, K, 0.078 * lk + T, 0.055 * lk + T, 1.0), { col: trouser, mat: M_CLOTH, k: 0.04, bone: B['thigh' + side] });
    sc.add(ellipsoid(v3.add(K, [0, 0.004, -0.01]), [0.05 * lk, 0.05, 0.045]), { col: trouser, mat: M_CLOTH, k: 0.03, bone: B['shin' + side] });
    sc.add(flatLimb(K, v3.add(A, [0, 0.03, 0]), 0.05 * lk + T, 0.036 + T, 1.0), { col: trouser, mat: M_CLOTH, k: 0.03, bone: B['shin' + side] });
    sc.add(ellipsoid(v3.add(v3.lerp(K, A, 0.3), [0, 0, -0.025]), [0.045 * lk, 0.09, 0.04]), { col: trouser, mat: M_CLOTH, k: 0.03, bone: B['shin' + side] });
    }
    // shoe: heel, arch, toe box, sole
    const shoe = clothCol(id === 'widow' ? '#0c0a0c' : id === 'butcher' ? '#2a1c12' : '#16100c', spec.seed + 5, { dust: 0.5 });
    sc.add(ellipsoid(v3.add(A, [0, -0.04, -0.012]), [0.038, 0.035, 0.045]), { col: shoe, mat: M_LEATHER, k: 0.02, bone: B['foot' + side] });
    sc.add(ellipsoid(v3.add(A, [0, -0.052, 0.085]), [0.042, 0.03, 0.1]), { col: shoe, mat: M_LEATHER, k: 0.03, bone: B['foot' + side] });
    sc.add(rbox(v3.add(A, [0, -0.085, 0.07]), [0.045, 0.008, 0.13], 0.006), { col: mulc(shoe(0, 0, 0), 0.6), mat: M_LEATHER, k: 0.006, bone: B['foot' + side] });
  }
  if (skirt) {
    // the skirt / coat tails fall over the lap and down past the knees
    const sk = (x, y, z) => {
      const d1 = ellipsoid([0, 0.5, 0.18], [0.2 * sw, 0.11, 0.33]).d(x, y, z);
      return d1;
    };
    const fold = (x, y, z) => Math.sin(Math.atan2(x, z - 0.1) * 14 + fbm3(x * 10, y * 10, z * 10, spec.seed, 2) * 3) * smoothstep(0.55, 0.2, y);
    sc.add(displace({ d: sk, bound: [0, 0.5, 0.18, 0.4] }, fold, 0.007), { col: coatC, mat: coatMat, k: 0.05, bone: B.pelvis });
    if (!ANAT[id]) for (const s of [1, -1]) sc.add(displace(limb([s * 0.1 * sw, 0.48, 0.42], [s * 0.115 * sw, 0.2, 0.47], 0.075, 0.09), fold, 0.006), { col: coatC, mat: coatMat, k: 0.05, bone: B['shin' + (s > 0 ? 'L' : 'R')] });
    else {
      // over the real legs: the cloth falls straight from the knees to the
      // ankles, one curtain across both shins, hanging in long pleats
      const K = J.shinL, Ft = J.footL;
      const pleat = (x, y, z) => Math.sin(x * 95 + fbm3(x * 12, y * 6, z * 12, spec.seed + 4, 2) * 4) * smoothstep(K[1], K[1] - 0.12, y);
      for (const s of [1, -1]) {
        const cx = s * (K[0] + 0.02) * 0.5;
        sc.add(displace(rbox([cx, (Ft[1] + 0.02 + K[1]) / 2, K[2] - 0.035], [Math.abs(cx) + 0.075, (K[1] - Ft[1] - 0.02) / 2, 0.085], 0.045), pleat, 0.005),
          { col: coatC, mat: coatMat, k: 0.03, bone: B['shin' + (s > 0 ? 'L' : 'R')] });
      }
    }
  }

  // ---- clothing details
  const detailStart = sc.parts.length;
  if (!bare && style !== 'shirt') {
    // the V of the jacket / dress front, showing the shirt beneath
    if (style === 'suit' || style === 'tux' || style === 'jacket' || style === 'coat') {
      const vCut = { d: (x, y, z) => Math.max(Math.abs(x) - (y - 0.86) * 0.3 - 0.008, 0.86 - y, -z + 0.02), bound: [0, 1.0, 0.1, 0.2] };
      sc.paint(vCut, (x, y, z) => shirtC(x, y, z), { mat: M_CLOTH, onTags: ['torso'] });
      // lapels: raised folds along the edges of the V, in the trim colour
      const lapC = clothCol(L.coat.trim || L.coat.color, spec.seed + 7, { dust: 0.2 });
      for (const s of [1, -1]) {
        const a = [s * 0.014, 0.86, 0.122 * dp], c = [s * 0.072 * sw, 1.07, 0.085 * dp];
        sc.add(flatLimb(a, c, 0.005, 0.0075, 3.2, [0, 0, 1]), { col: lapC, mat: style === 'tux' ? M_SATIN : coatMat, k: 0.004, bone: B.chest, tag: 'lapel' });
      }
      // buttons down the front
      for (let i = 0; i < 3; i++) {
        const y = 0.8 - i * 0.07;
        sc.add(ellipsoid([0.004, y, 0.125 * dp + bl * 0.05 + 0.004], [0.008, 0.008, 0.004]), { col: style === 'jacket' ? [0.5, 0.4, 0.25] : [0.06, 0.05, 0.05], mat: M_METAL, k: 0.002, bone: B.spine });
      }
      if (style === 'coat') {
        // the duster's turned-up collar
        sc.add(displace(torus([0, 1.1, -0.005], 0.07, 0.022, rotXYZ(0.15, 0, 0)), wr(1.5, 3), 0.004), { col: coatC, mat: coatMat, k: 0.02, bone: B.chest });
      }
      // shirt collar points
      const colC = clothCol(L.shirt || '#d0c8b8', spec.seed + 2, { dust: 0.15 });
      for (const s of [1, -1]) sc.add(flatLimb([s * 0.028, 1.13, 0.045], [s * 0.038, 1.09, 0.078], 0.0045, 0.0028, 2.6, [0, 0, 1]), { col: colC, mat: M_CLOTH, k: 0.004, bone: B.chest });
    } else if (style === 'dress') {
      // a high collar of black lace (widow) or a plain round neck (saint)
      if (id === 'widow') {
        const lace = (x, y, z) => { const v = Math.sin(x * 600) * Math.sin(y * 600 + z * 200); return v > 0.4 ? [0.02, 0.015, 0.02] : mulc(hex(L.coat.trim), 0.8); };
        if (A) {
          // on the real neck: a sheath of lace from the collarbones up to
          // just under the jaw, standing a little off the skin
          const G = A.body, hc = J.headC;
          const under = (y, z) => y - (hc[1] - 0.118 - Math.max(0, z - J.neck[2]) * 0.55);
          const sheath = { d: (x, y, z) => Math.max(G(x, y, z) - 0.009, -(G(x, y, z) - 0.002), under(y, z), J.neck[1] - 0.035 - y), bound: [0, J.neck[1] + 0.03, J.neck[2], 0.1] };
          sc.add(displace(sheath, (x, y, z) => Math.sin(Math.atan2(x, z) * 30) * 0.5, 0.0015), { col: lace, mat: M_CLOTH, k: 0.006, bone: B.neck, skin: realSkin(A) });
          sc.parts[sc.parts.length - 1].noSettle = true;
        } else sc.add(displace(limb([0, 1.08, -0.008], [0, 1.17, 0.0], 0.06, 0.054), (x, y, z) => Math.sin(Math.atan2(x, z) * 30) * 0.5, 0.002), { col: lace, mat: M_CLOTH, k: 0.01, bone: B.neck });
      }
      // a seam and small covered buttons down the bodice
      for (let i = 0; i < 6; i++) sc.add(ellipsoid([0, 1.04 - i * 0.045, 0.118 * dp + 0.002 - Math.max(0, i - 3) * 0.002], [0.006, 0.006, 0.004]), { col: [0.08, 0.06, 0.08], mat: M_SATIN, k: 0.002, bone: B.chest });
    }
  }
  if (style === 'shirt') {
    // rumpled dress shirt: open collar, rolled folds, a sweat-dark armpit
    for (const s of [1, -1]) sc.add(flatLimb([s * 0.025, 1.12, 0.055], [s * 0.05, 1.08, 0.08], 0.011, 0.007, 2.2, [0, 0, 1]), { col: shirtC, mat: M_CLOTH, k: 0.006, bone: B.chest });
    if (!A) sc.add(displace(ellipsoid([0, 0.88, 0.02], [0.15 * sw, 0.16, 0.115 * dp]), wr(1.8, 1.3), 0.005), { col: shirtC, mat: M_CLOTH, k: 0.03, bone: B.chest });
    for (const s of [1, -1]) sc.paint(ellipsoid([s * 0.15 * sw, 0.97, 0.0], [0.04, 0.06, 0.05]), [0.5, 0.45, 0.28, 0.55]);
    // buttons
    for (let i = 0; i < 4; i++) sc.add(ellipsoid([0.003, 1.03 - i * 0.075, 0.117 * dp + 0.004], [0.0055, 0.0055, 0.003]), { col: [0.85, 0.82, 0.75], mat: M_PEARL, k: 0.002, bone: B.chest });
  }
  if (bare) {
    // the butcher: leather apron over a stained vest, bare arms, a cleaver's
    // worth of blood on all of it
    const apronC = clothCol(L.coat.color, spec.seed + 6, { stain: [0.28, 0.04, 0.03], stainAmt: 0.85 });
    if (A) {
      // on the real body: a leather sheet lying on the vest from the chest
      // down over the belly and across the lap, stiff, its hem uneven
      const G = A.body, top = J.chest[1] + 0.09;
      const half = (y) => 0.13 * sw + Math.max(0, top - 0.12 - y) * 0.12;
      const apron = { d: (x, y, z) => Math.max(G(x, y, z) - (T + 0.009), -(G(x, y, z) - T + 0.001), Math.abs(x) - half(y), y - top, 0.47 - y - noise3(x * 30, 0, z * 30, 8) * 0.02, -z + 0.03), bound: [0, 0.8, 0.18, 0.42] };
      sc.add(apron, { col: apronC, mat: M_LEATHER, k: 0.002, bone: B.spine, skin: realSkin(A) });
      sc.parts[sc.parts.length - 1].noSettle = true;
      for (const s of [1, -1]) {
        const a = restOn(G, [s * 0.075, top - 0.005, 0.1], T + 0.006), c = restOn(G, [s * 0.045, J.neck[1] + 0.02, J.neck[2] - 0.03], T + 0.004);
        sc.add(limb(a, c, 0.006, 0.006), { col: apronC, mat: M_LEATHER, k: 0.004, bone: B.chest });
        sc.parts[sc.parts.length - 1].noSettle = true;
      }
    } else {
    sc.add({ d: (x, y, z) => Math.max(ellipsoid([0, 0.78, 0.02], [0.165 * sw, 0.36, 0.128 * dp + 0.03]).d(x, y, z), 0.035 - z, Math.abs(x) - 0.15 * sw - (1.04 - y) * 0.03), bound: [0, 0.78, 0.1, 0.4] }, { col: apronC, mat: M_LEATHER, k: 0.006, bone: B.spine });
    // the strap round the neck and its brass ring
    for (const s of [1, -1]) sc.add(limb([s * 0.07, 1.02, 0.1], [s * 0.04, 1.13, -0.02], 0.007, 0.007), { col: apronC, mat: M_LEATHER, k: 0.004, bone: B.chest });
    }
    bloodPaint(sc, spec.seed, { c: [0, 0.8, 0.14], r: [0.14, 0.2, 0.02] }, 1.6);
    bloodPaint(sc, spec.seed + 3, { c: [0, 0.82, 0.28], r: [0.24, 0.05, 0.12] }, 1.2);
    // forearm hair and the scar along one arm
    sc.paint({ d: (x, y, z) => (y > 0.78 && Math.abs(x) > 0.12 && Math.abs(x) < 0.3 && z > 0.1 && hashHair(x, y, z) ? -1 : 1), bound: [0, 0.85, 0.25, 0.4] }, [0.2, 0.13, 0.08, 0.6]);
  }
  // pocket watch chain (gent), tie / cravat / scarf / pearls are in the head-neck pass
  if (id === 'gent') {
    const pts = []; for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push([0.0 + t * 0.09, 0.79 - Math.sin(t * Math.PI) * 0.03, 0.128 + Math.sin(t * Math.PI) * 0.006]); }
    sc.add(chain(pts, pts.map(() => 0.0025)), { col: [0.75, 0.6, 0.28], mat: M_METAL, k: 0.001, bone: B.spine });
  }
  sc.detailStart = detailStart;
  if (A) sc.oldTorso = oldT;
  return sc;
}

// The real body (anatomy grid): one form, its flesh from the grid, the rig's
// skin weights from the real body's own, dressed by region: coat or shirt on
// the trunk, sleeves (or bare arms), trousers, a bare neck; cut away at the
// wrists, the ankles and the head, where the hands, the shoes and the head's
// own mesh take over.
function realBody(sc, spec, J, A, o) {
  const id = spec.id, L = spec.look;
  const names = A.info.bones;
  const bi = (n) => names.indexOf(n);
  const ix = {}; for (const n of names) ix[n] = bi(n);
  const skin = o.skin;
  const sleeve = !o.bare;
  const upCol = sleeve ? o.coatC : skin, upMat = sleeve ? o.coatMat : M_SKIN;
  const fCol = sleeve && o.style !== 'shirt' ? o.coatC : (o.style === 'shirt' ? o.shirtC : skin);
  const fMat = sleeve ? (o.style === 'shirt' ? M_CLOTH : o.coatMat) : M_SKIN;
  const th = sleeve ? o.T : 0;
  const waist = J.pelvis[1] + 0.035;
  // per bone: [colour fn, material, cloth thickness]
  const dress = new Array(names.length).fill(null);
  const set = (n, c, m, t) => { if (ix[n] >= 0) dress[ix[n]] = [c, m, t]; };
  const lower = (x, y, z) => (y > waist ? o.torsoCol(x, y, z) : o.trouser(x, y, z));
  const lowerM = (y) => (y > waist ? o.torsoMat : M_CLOTH);
  set('pelvis', lower, null, o.T);
  set('spine', o.torsoCol, o.torsoMat, o.T);
  set('chest', o.torsoCol, o.torsoMat, o.T);
  set('neck', skin, M_SKIN, -0.0015);
  for (const s of ['L', 'R']) {
    set('clav' + s, o.torsoCol, o.torsoMat, o.T);
    set('uarm' + s, upCol, upMat, th);
    set('farm' + s, fCol, fMat, th);
    set('thigh' + s, o.trouser, M_CLOTH, o.T);
    set('shin' + s, o.trouser, M_CLOTH, o.T);
  }
  const gone = names.map((n) => /^(hand|foot|head|jaw)/.test(n));
  const W = A.weights, G = A.body;
  const dom = (w) => { let b = -1; for (let i = 0; i < w.length; i++) if (!gone[i] && (b < 0 || w[i] > w[b])) b = i; return b; };
  // the neck under the jaw belongs to the head's own mesh
  const chinCut = (y, z) => y - (J.headC[1] - 0.112 - Math.max(0, z - J.neck[2]) * 0.55);
  const d = (x, y, z) => {
    const w = W(x, y, z);
    let ex = 0, t = 0, tw = 0;
    for (let i = 0; i < w.length; i++) {
      if (!w[i]) continue;
      if (gone[i]) { ex += w[i]; continue; }
      // sharpened, so the cloth's edge (a collar, a cuff) stays an edge
      const k = w[i] * w[i] * w[i] * w[i];
      t += (dress[i] ? dress[i][2] : 0) * k; tw += k;
    }
    const T = tw > 0 ? t / tw : 0;
    return Math.max(G(x, y, z) - T, (ex - 0.5) * 0.04, chinCut(y, z));
  };
  const col = (x, y, z, n) => { const w = W(x, y, z); const D = dress[dom(w)]; return D ? (typeof D[0] === 'function' ? D[0](x, y, z, n) : D[0]) : skin(x, y, z); };
  const mat = (x, y, z) => { const w = W(x, y, z); const b = dom(w); const D = dress[b]; return D ? (D[1] || lowerM(y)) : M_SKIN; };
  const tag = (x, y, z) => { const n = names[dom(W(x, y, z))]; return n === 'chest' || n === 'spine' || n === 'pelvis' || n.startsWith('clav') ? 'torso' : ''; };
  const skinW = (x, y, z) => {
    const w = W(x, y, z), out = [];
    for (let i = 0; i < w.length; i++) if (w[i] > 0.01 && !gone[i]) out.push([B[names[i]], w[i]]);
    return out.length ? out : [[B.chest, 1]];
  };
  sc.add({ d, bound: [0, 0.62, 0.15, 0.78] }, { col, mat, tag, skin: skinW, bone: B.chest, k: 0 });
  // the shirt cuffs: a band round the real wrist, just past the sleeve
  if (sleeve) {
    const cuffC = o.style === 'shirt' ? o.shirtC : clothCol(L.shirt || '#c8bfae', spec.seed + 2, { dust: 0.35 });
    for (const s of ['L', 'R']) {
      const E = J['farm' + s], Wr = J['hand' + s];
      const ax = v3.norm(v3.sub(Wr, E)), len = v3.len(v3.sub(Wr, E));
      const band = (x, y, z) => { const t = ((x - E[0]) * ax[0] + (y - E[1]) * ax[1] + (z - E[2]) * ax[2]) / len; return Math.max((0.9 - t) * len, (t - 1.055) * len); };
      sc.add({ d: (x, y, z) => Math.max(G(x, y, z) - 0.0045, band(x, y, z)), bound: [Wr[0], Wr[1], Wr[2], 0.07] }, { col: cuffC, mat: M_CLOTH, k: 0, bone: B['farm' + s] });
    }
  }
}

// the rig's skin weights from the real body's grid
function realSkin(A) {
  const names = A.info.bones, W = A.weights;
  const gone = names.map((n) => /^(hand|foot|head|jaw)/.test(n));
  return (x, y, z) => {
    const w = W(x, y, z), out = [];
    for (let i = 0; i < w.length; i++) if (w[i] > 0.01 && !gone[i]) out.push([B[names[i]], w[i]]);
    return out.length ? out : [[B.chest, 1]];
  };
}

// move the clothing details (placed on the old torso) onto the real one
function settleDetails(sc, A, J = null) {
  if (!A || !sc.oldTorso) return;
  // the real body as dressed, and above the collar line its bare neck
  const p0 = sc.parts.slice(0, 1);
  const real = { d: (x, y, z) => Math.min(sc.dist(x, y, z, p0), A.body(x, y, z)) };
  const old = sc.oldTorso;
  const x0 = -0.22, y0 = 0.55, h = 0.01, nx = 45, ny = 72;
  const sh = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * h, y = y0 + j * h;
    const zo = surfaceZ((a, b, c) => old.dist(a, b, c), x, y, 0.3, -0.05);
    const zn = surfaceZ(real.d, x, y, 0.3, -0.05);
    sh[j * nx + i] = zo === null || zn === null ? NaN : zn - zo;
  }
  // fill the gaps (off the trunk) with the nearest known shift
  for (let it = 0; it < 30; it++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const o = j * nx + i;
    if (!Number.isNaN(sh[o])) continue;
    let a = 0, c = 0;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue; const v = sh[jj * nx + ii]; if (!Number.isNaN(v)) { a += v; c++; } }
    if (c) sh[o] = a / c;
  }
  for (let i = 0; i < sh.length; i++) if (Number.isNaN(sh[i])) sh[i] = 0;
  const shift = (x, y) => {
    let fx = clamp((x - x0) / h, 0, nx - 1.001), fy = clamp((y - y0) / h, 0, ny - 1.001);
    const i = fx | 0, j = fy | 0; fx -= i; fy -= j;
    const g = (a, b) => sh[(j + b) * nx + i + a];
    return mix(mix(g(0, 0), g(1, 0), fx), mix(g(0, 1), g(1, 1), fx), fy);
  };
  let maxS = 0; for (const v of sh) maxS = Math.max(maxS, Math.abs(v));
  // round the neck the old and the real differ in shape, not just depth (the
  // real jaw overhangs the collar line): each piece there is moved whole,
  // along the real body's gradient, to lie as far off it as it lay off the old
  const neckY = J ? J.neck[1] - 0.03 : 9;
  for (let p = sc.detailStart; p < sc.parts.length; p++) {
    const P = sc.parts[p];
    if (P.noSettle) continue;
    const d0 = P.d;
    const b0 = P.bound;
    // (a piece wrapped round the neck, its centre inside it, stays put)
    if (b0[1] > neckY && old.dist(b0[0], b0[1], b0[2]) > 0) {
      const c = [b0[0], b0[1], b0[2]];
      const off = Math.max(0.003, old.dist(c[0], c[1], c[2]));
      const c2 = restOn(A.body, c, off);
      const dx = c2[0] - c[0], dy = c2[1] - c[1], dz = c2[2] - c[2];
      P.d = (x, y, z) => d0(x - dx, y - dy, z - dz);
      const c0 = P.col;
      if (typeof c0 === 'function') P.col = (x, y, z, n) => c0(x - dx, y - dy, z - dz, n);
      P.bound = [b0[0] + dx, b0[1] + dy, b0[2] + dz, b0[3]];
      continue;
    }
    P.d = (x, y, z) => d0(x, y, z - shift(x, y));
    const c0 = P.col;
    if (typeof c0 === 'function') P.col = (x, y, z, n) => c0(x, y, z - shift(x, y), n);
    const b = P.bound;
    P.bound = [b[0], b[1], b[2] + shift(b[0], b[1]), b[3] + maxS * 0.5];
  }
}
// move p along the field's gradient until it is r outside the surface
function restOn(G, p, r) {
  p = p.slice();
  for (let it = 0; it < 12; it++) {
    const e = 0.002, d = G(p[0], p[1], p[2]);
    const g = [G(p[0] + e, p[1], p[2]) - G(p[0] - e, p[1], p[2]), G(p[0], p[1] + e, p[2]) - G(p[0], p[1] - e, p[2]), G(p[0], p[1], p[2] + e) - G(p[0], p[1], p[2] - e)];
    const l = Math.hypot(g[0], g[1], g[2]) || 1;
    for (let k = 0; k < 3; k++) p[k] -= g[k] / l * (d - r) * 0.8;
  }
  return p;
}
function hashHair(x, y, z) {
  const h = Math.sin(Math.floor(x * 900) * 12.9898 + Math.floor(y * 900) * 78.233 + Math.floor(z * 900) * 37.719) * 43758.5453;
  return h - Math.floor(h) > 0.82;
}

// ---------------------------------------------------------------- neckwear
function sculptNeckwear(sc, spec) {
  const L = spec.look, id = spec.id;
  const tie = L.tie || { type: 'none' };
  const z0 = 0.118 * spec.build.depth;
  if (tie.type === 'cravat') {
    const c = clothCol(tie.color, spec.seed + 21, {});
    // a puffed silk cravat tucked into the waistcoat, folds running diagonally
    sc.add(displace(ellipsoid([0, 1.03, z0 - 0.002], [0.034, 0.05, 0.013]), (x, y, z) => Math.sin(x * 120 - y * 70) * 0.7 + Math.sin(x * 60 + y * 90) * 0.3, 0.0022), { col: c, mat: M_SATIN, k: 0.012, bone: B.chest, tag: 'tie' });
    sc.add(ellipsoid([0, 1.085, z0 - 0.014], [0.026, 0.014, 0.012]), { col: c, mat: M_SATIN, k: 0.008, bone: B.chest, tag: 'tie' });
    // a pearl pin
    sc.add(ellipsoid([0, 1.0, z0 + 0.025], [0.005, 0.005, 0.005]), { col: [0.9, 0.88, 0.82], mat: M_PEARL, k: 0.001, bone: B.chest });
  } else if (tie.type === 'bow') {
    const c = clothCol(tie.color, spec.seed + 22, {});
    for (const s of [1, -1]) sc.add(ellipsoid([s * 0.022, 1.105, z0 + 0.012], [0.024, 0.014, 0.008], rotXYZ(0, 0, s * 0.18)), { col: c, mat: M_SATIN, k: 0.006, bone: B.chest });
    sc.add(ellipsoid([0, 1.105, z0 + 0.018], [0.008, 0.01, 0.008]), { col: c, mat: M_SATIN, k: 0.003, bone: B.chest });
  } else if (tie.type === 'loose') {
    const c = clothCol(tie.color, spec.seed + 23, { stain: [0.4, 0.35, 0.2] });
    // knot pulled down, tie askew over the shirt
    sc.add(ellipsoid([0.006, 1.04, z0 + 0.012], [0.014, 0.017, 0.01]), { col: c, mat: M_SATIN, k: 0.004, bone: B.chest });
    sc.add(flatLimb([0.006, 1.03, z0 + 0.014], [0.03, 0.82, z0 + 0.03], 0.012, 0.021, 0.35, [0, 0, 1]), { col: c, mat: M_SATIN, k: 0.004, bone: B.chest });
  }
  const acc = L.accessory;
  if (acc === 'pearls') {
    const G = ANAT[id] && ANAT[id].body;
    for (let i = 0; i < 26; i++) {
      const a = (i / 25 - 0.5) * 2.6;
      let p = [Math.sin(a) * 0.075, 1.07 - Math.cos(a) * 0.05 + 0.02, Math.cos(a) * 0.065 + 0.03];
      // on the real body each bead rests on the collar, pulled in along the
      // grid's gradient until it sits on the cloth
      if (G) p = restOn(G, p, 0.0065 + 0.004);
      sc.add(ellipsoid(p, [0.0065, 0.0065, 0.0065]), { col: [0.86, 0.84, 0.78], mat: M_PEARL, k: 0.001, bone: B.chest });
      if (G) sc.parts[sc.parts.length - 1].noSettle = true;
    }
  } else if (acc === 'rosary') {
    for (let i = 0; i < 30; i++) {
      const a = (i / 29 - 0.5) * 2.4;
      const p = [Math.sin(a) * 0.07, 1.05 - Math.cos(a) * 0.12 + 0.07, Math.cos(a) * 0.06 + 0.06];
      sc.add(ellipsoid(p, [0.005, 0.005, 0.005]), { col: [0.22, 0.12, 0.07], mat: M_LEATHER, k: 0.001, bone: B.chest });
    }
    // the little cross, dark wood with a tarnished figure
    sc.add(rbox([0, 0.905, 0.125], [0.005, 0.024, 0.003], 0.0015), { col: [0.2, 0.11, 0.06], mat: M_LEATHER, k: 0.001, bone: B.chest });
    sc.add(rbox([0, 0.912, 0.125], [0.016, 0.005, 0.003], 0.0015), { col: [0.2, 0.11, 0.06], mat: M_LEATHER, k: 0.001, bone: B.chest });
  } else if (acc === 'carnation') {
    const pc = [0.075, 1.02, 0.128];
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4, r = 0.006 + (i % 3) * 0.003;
      sc.add(displace(ellipsoid([pc[0] + Math.cos(a) * r, pc[1] + Math.sin(a) * r, pc[2] + 0.004], [0.008, 0.008, 0.006]), (x, y, z) => Math.sin(Math.atan2(y - pc[1], x - pc[0]) * 9), 0.0015), { col: [0.62, 0.04, 0.06], mat: M_CLOTH, k: 0.003, bone: B.chest });
    }
  } else if (acc === 'scarf') {
    const c = clothCol('#6b2a22', spec.seed + 24, { dust: 0.3 });
    const knit = (x, y, z) => Math.sin(Math.atan2(x, z) * 40) * 0.5 + Math.sin(y * 500) * 0.5;
    sc.add(displace(torus([0, 1.1, 0.0], 0.062, 0.026, rotXYZ(0.12, 0, 0)), knit, 0.002), { col: c, mat: M_WOOL, k: 0.012, bone: B.neck });
    sc.add(displace(flatLimb([0.03, 1.08, 0.08], [0.05, 0.87, 0.13], 0.024, 0.02, 0.45, [0, 0, 1]), knit, 0.002), { col: c, mat: M_WOOL, k: 0.01, bone: B.chest });
    // a fringe at the end
    for (let i = 0; i < 6; i++) sc.add(limb([0.035 + i * 0.006, 0.87, 0.13], [0.035 + i * 0.006, 0.84, 0.135], 0.0025, 0.002), { col: c, mat: M_WOOL, k: 0.001, bone: B.chest });
  }
}

// ---------------------------------------------------------------- head
// Built in head space (origin between the ears at eye level, +z face).
// THE HOUSE's skull showing through his face: the real head's surface sunk
// at the temples, under the cheekbones, in the tear troughs below the
// sockets, under the jaw and between the cords of the neck, so the bone
// stands out (the cheekbones, the brow, the jaw's edge left proud of it)
export function skeletalHead(G0, info) {
  const my = info.biteY;
  const gs = (x, y, z, c, r) => { const dx = (x - c[0]) / r[0], dy = (y - c[1]) / r[1], dz = (z - c[2]) / r[2]; const q = dx * dx + dy * dy + dz * dz; return q > 9 ? 0 : Math.exp(-q); };
  return (x, y, z) => {
    const d = G0(x, y, z);
    if (d > 0.035 || d < -0.035) return d;
    const ax = Math.abs(x);
    let h = 0;
    h += 0.022 * gs(ax, y, z, [0.068, 0.028, 0.03], [0.016, 0.027, 0.032]);               // the temples
    h += 0.004 * gs(ax, y, z, [0.062, 0.05, 0.01], [0.016, 0.03, 0.04]);                  // ... up into the scalp
    h += 0.028 * gs(ax, y, z, [0.049, my + 0.036, 0.052], [0.016, 0.02, 0.032]);          // under the cheekbones
    h += 0.012 * gs(ax, y, z, [0.054, my + 0.012, 0.04], [0.014, 0.019, 0.03]);           // ... and down to the jaw
    h -= 0.009 * gs(ax, y, z, [0.056, -0.014, 0.052], [0.019, 0.0065, 0.022]);            // the cheekbones stand out
    h += 0.012 * gs(ax, y, z, [0.033, -0.0115, 0.07], [0.017, 0.0058, 0.018]);           // the tear troughs
    h += 0.012 * gs(ax, y, z, [0.046, 0.012, 0.064], [0.01, 0.015, 0.016]);
    h += 0.008 * gs(ax, y, z, [0.03, 0.019, 0.074], [0.015, 0.0045, 0.014]);                // under the brow, over the eye
    h += 0.0036 * gs(ax, y, z, [0.011, -0.02, 0.1], [0.004, 0.012, 0.01]);                 // the nose pinched thin
    h += 0.0022 * gs(ax, y, z, [0.009, 0.006, 0.095], [0.004, 0.012, 0.01]);                 // ... up the bridge
    h -= 0.0045 * gs(ax, y, z, [0.026, 0.026, 0.08], [0.02, 0.006, 0.015]);                // the brow ridge, heavier
    h += 0.011 * gs(ax, y, z, [0.036, my - 0.046, 0.026], [0.017, 0.012, 0.03]);          // under the jaw
    h += 0.0048 * gs(ax, y, z, [0.018, my - 0.095, 0.035], [0.012, 0.03, 0.02]);           // between the neck's cords
    h += 0.0022 * gs(x, y, z, [0, my - 0.14, 0.035], [0.016, 0.014, 0.02]);                // the notch over the breastbone
    return d + h;
  };
}

function sculptHead(spec) {
  const f = spec.face, L = spec.look, id = spec.id;
  const sc = new Sculpt({ wSigma: 0.006, cSigma: 0.0008 });
  const skin = skinCol(spec, { dirty: id === 'drifter' ? 0.5 : 0 });
  const lf = f.longFace || 1, jw = f.jaw, ck = f.cheek, gaunt = f.gaunt || 0;
  const round = f.roundFace ? 1 : 0;
  const S = (o = {}) => ({ col: skin, mat: f.sweat ? M_SKIN_WET : M_SKIN, ...o });
  const H = B.head, JW = B.jaw, NK = B.neck;
  const A0 = ANAT[id];
  const A = A0 && f.skull ? { ...A0, head: skeletalHead(A0.head, A0.info) } : A0;
  const G = A ? A.head : null;
  const nz = f.nose, hook = f.noseHook || 0;
  const tipY = -0.026 * nz, tipZ = 0.104 + 0.007 * nz - (hook ? 0.002 : 0);
  // a point's z put on the real face's surface (+ off)
  const onFace = (p, off = 0) => { if (!G) return p; const z = surfaceZ(G, p[0], p[1], 0.16, -0.02); return z === null ? p : [p[0], p[1], z + off]; };
  if (A) {
    // the real head, in three shares: the jaw below the mouth line (it opens),
    // the neck below the chin, the rest on the skull. Closed off under the
    // neck, where the collar and the body's own neck take over.
    const by = A.info.biteY;
    const yb = (x) => by + smoothstep(0.022, 0.07, Math.abs(x)) * (-0.004 - by);
    const rNeck = (x, y, z) => y - (by - 0.068 - Math.max(0, z) * 0.6);
    const rJaw = (x, y, z) => Math.max(y - yb(x), -rNeck(x, y, z), -0.03 - z);
    const clip = (y) => -0.226 - y;
    sc.add({ d: (x, y, z) => Math.max(G(x, y, z), -Math.min(rJaw(x, y, z), rNeck(x, y, z)), clip(y)), bound: [0, -0.02, 0.0, 0.21] }, S({ bone: H, k: 0 }));
    sc.add({ d: (x, y, z) => Math.max(G(x, y, z), rJaw(x, y, z), clip(y)), bound: [0, -0.07, 0.03, 0.11] }, S({ bone: JW, k: 0 }));
    sc.add({ d: (x, y, z) => Math.max(G(x, y, z), rNeck(x, y, z), clip(y)), bound: [0, -0.17, -0.02, 0.13] }, S({ bone: NK, k: 0 }));
  }
  if (!A) {
  // skull: cranium, forehead, the back of the head
  sc.add(ellipsoid([0, 0.032 * lf, -0.012], [0.074, 0.084 * lf, 0.094]), S({ bone: H, k: 0.02 }));
  sc.add(ellipsoid([0, 0.036 * lf, 0.034], [0.066, 0.056 * lf, 0.056]), S({ bone: H, k: 0.03 }));
  // temples: hollowed in the gaunt
  for (const s of [1, -1]) sc.sub(ellipsoid([s * 0.076, 0.022, 0.032], [0.012, 0.022, 0.024]), S({ bone: H, k: 0.018 + gaunt * 0.006 }));
  // brow ridge and glabella
  for (const s of [1, -1]) sc.add(ellipsoid([s * 0.031, 0.025 + (f.browWorry ? 0.003 : 0), 0.074], [0.03, 0.011 * f.brow, 0.014 * f.brow], rotXYZ(0, 0, s * (f.browWorry ? -0.2 : 0.08))), S({ bone: H, k: 0.012 }));
  sc.add(ellipsoid([0, 0.022, 0.082], [0.012, 0.01, 0.01]), S({ bone: H, k: 0.01 }));
  // eye sockets: deep in the gaunt
  const sk = f.sockets || 1;
  for (const s of [1, -1]) sc.sub(ellipsoid([s * 0.032, 0.008, 0.086], [0.0195 * (f.bigEyes ? 1.08 : 1), 0.0135 * sk, 0.017 * sk]), { bone: H, k: 0.007, col: mulc(spec.skin, 0.4), mat: M_SKIN });
  // cheekbones
  for (const s of [1, -1]) sc.add(ellipsoid([s * 0.051 * ck, -0.009, 0.05], [0.025 * ck, 0.014, 0.026], rotXYZ(0, s * 0.5, s * -0.25)), S({ bone: H, k: 0.016 }));
  // cheeks: full on the young, sunk under the cheekbone on the gaunt
  for (const s of [1, -1]) {
    sc.add(ellipsoid([s * 0.038, -0.033, 0.058], [0.021 + round * 0.006, 0.024, 0.019 + round * 0.004]), S({ bone: H, k: 0.016 }));
    if (gaunt > 0) sc.sub(ellipsoid([s * 0.054, -0.04, 0.05], [0.016, 0.02 * (0.7 + gaunt * 0.3), 0.016]), S({ bone: H, k: 0.018 }));
    if (f.jowls) sc.add(ellipsoid([s * 0.048, -0.078, 0.042], [0.022, 0.022, 0.02]), S({ bone: JW, k: 0.02 }));
  }
  // muzzle (maxilla) and the mouth's mound
  sc.add(ellipsoid([0, -0.046 * lf, 0.074], [0.033, 0.03 * lf, 0.03]), S({ bone: H, k: 0.018 }));
  // jaw: ramus to angle to chin, a hinge that opens
  const jy = -0.068 * lf, cy = -0.1 * lf;
  for (const s of [1, -1]) {
    sc.add(limb([s * 0.056, -0.012, -0.016], [s * 0.05 * jw, jy, -0.008], 0.012, 0.012 * jw), S({ bone: H, k: 0.014, boneW: 0.6 }));
    sc.add(limb([s * 0.05 * jw, jy, -0.008], [s * 0.018, cy + 0.002, 0.066], 0.012 * jw, 0.012 * f.chin), S({ bone: JW, k: 0.013 }));
  }
  sc.add(ellipsoid([0, cy, 0.072], [0.019 * f.chin, 0.014 * f.chin, 0.015]), S({ bone: JW, k: 0.012 }));
  if (f.chin > 1.1) sc.sub(ellipsoid([0, cy + 0.002, 0.092], [0.004, 0.01, 0.006]), S({ bone: JW, k: 0.006 })); // cleft
  // under the chin into the neck
  sc.add(limb([0, cy + 0.016, 0.026], [0, -0.15, -0.014], 0.017, 0.04 * (f.neck || 1)), S({ bone: JW, k: 0.03, boneW: 0.5 }));
  sc.add(limb([0, -0.04, -0.03], [0, -0.21, -0.03], 0.046 * (f.neck || 1), 0.053 * (f.neck || 1)), S({ bone: NK, k: 0.03 }));
  for (const s of [1, -1]) sc.add(limb([s * 0.052, -0.035, -0.032], [s * 0.012, -0.195, 0.036], 0.011, 0.012), S({ bone: NK, k: 0.016 }));
  if (!f.female) sc.add(ellipsoid([0, -0.127, 0.046], [0.008, 0.012, 0.008]), S({ bone: NK, k: 0.012 }));
  // nose: bridge, tip, wings, nostrils; hooked, broken or small
  sc.add(limb([0, 0.014, 0.087], [0, -0.023 * nz, 0.104 + 0.006 * nz], 0.0075 * nz, 0.0092 * nz), S({ bone: H, k: 0.008 }));
  if (hook) sc.add(ellipsoid([0, -0.002, 0.097 + 0.002 * hook], [0.006, 0.009, 0.006 * (1 + hook * 0.5)]), S({ bone: H, k: 0.006 }));
  if (f.noseBroken) sc.add(ellipsoid([0.004, -0.004, 0.096], [0.008, 0.007, 0.006], rotXYZ(0, 0, 0.4)), S({ bone: H, k: 0.006 }));
  sc.add(ellipsoid([f.noseBroken ? 0.003 : 0, tipY - hook * 0.004, tipZ - 0.002], [0.0085 * nz, 0.0085 * nz, 0.009 * nz]), S({ bone: H, k: 0.007, col: (x, y, z) => mixc(skin(x, y, z), [0.62, 0.28, 0.25], (f.ruddy || 0) * 0.45 + (f.age || 0) * 0.08) }));
  for (const s of [1, -1]) sc.add(ellipsoid([s * 0.0098 * nz, tipY - 0.007, tipZ - 0.011], [0.0068 * nz, 0.0062 * nz, 0.0072 * nz]), S({ bone: H, k: 0.005 }));
  for (const s of [1, -1]) sc.sub(ellipsoid([s * 0.0055 * nz, tipY - 0.0105, tipZ - 0.006], [0.003 * nz, 0.0024, 0.0042]), { bone: H, k: 0.002, col: [0.12, 0.04, 0.03], mat: M_INSIDE });
  }
  // the mouth: lips (or the dealer's grin), a slit and a dark cavity
  const my = A ? A.info.biteY : -0.056 * lf;
  if (f.grin) sculptGrin(sc, spec, my, skin, G, onFace);
  if (id === 'dealer' && A) sculptHouseRot(sc, spec, A, my);
  if (f.skull && A) {
    // the hollows in shadow, grey-violet, the sockets near black
    for (const s of [1, -1]) {
      sc.paint(ellipsoid([s * 0.05, my + 0.034, 0.05], [0.021, 0.022, 0.04]), (x, y, z) => [0.14, 0.1, 0.11, 0.85 * smoothstep(0.026, 0.004, Math.hypot(x - s * 0.05, (y - my - 0.034) * 0.9))]);
      sc.paint(ellipsoid([s * 0.07, 0.03, 0.03], [0.022, 0.032, 0.035]), (x, y, z) => [0.16, 0.12, 0.12, 0.75 * smoothstep(0.034, 0.006, Math.hypot(x - s * 0.07, (y - 0.03) * 0.7))]);
      sc.paint(ellipsoid([s * 0.033, 0.005, 0.07], [0.027, 0.022, 0.03]), (x, y, z) => [0.03, 0.015, 0.02, 0.92 * smoothstep(0.03, 0.01, Math.hypot(x - s * 0.033, (y - 0.005) * 1.1))]);
    }
  }
  else if (A) {
    // the real lips, parted by a cut along the mouth line, the dark behind
    const tz = A.info.teethZ;
    sc.sub(ellipsoid([0, my - 0.0004, tz + 0.01], [0.0175, 0.0009, 0.024]), { bone: JW, k: 0.001, col: [0.18, 0.04, 0.04], mat: M_INSIDE });
    sc.sub(ellipsoid([0, my - 0.001, tz - 0.018], [0.017, 0.0065, 0.016]), { bone: JW, k: 0.004, col: [0.14, 0.03, 0.03], mat: M_INSIDE });
    if (L.face && L.face.lipstick) {
      const lc = hex(L.face.lipstick);
      sc.paint({ d: lipLens(my, tz, 0.0225, 0.0085), bound: [0, my, tz + 0.01, 0.04] }, [lc[0], lc[1], lc[2], 0.9], { mat: [0.35, 0, 0.6] });
    } else {
      // the lips' own colour, a little darker and redder than the skin
      sc.paint({ d: lipLens(my, tz, 0.022, 0.0078), bound: [0, my, tz + 0.01, 0.04] }, (x, y, z) => { const c = mixc(spec.skin, [0.55, 0.22, 0.2], 0.4); return [c[0], c[1], c[2], 0.6]; });
    }
    if (f.splitLip) sc.paint(ellipsoid(onFace([0.008, my - 0.006, 0.1]), [0.003, 0.004, 0.004]), [0.45, 0.05, 0.05, 1], { mat: [0.3, 0, 0.5] });
  } else {
    const lipC = L.face && L.face.lipstick ? hex(L.face.lipstick) : mixc(spec.skin, [0.55, 0.22, 0.2], 0.4);
    const lipM = L.face && L.face.lipstick ? [0.35, 0, 0.6] : M_SKIN;
    const lf2 = f.lipsFull;
    sc.add(ellipsoid([0, my + 0.0045, 0.0925], [0.0235, 0.0055 * lf2, 0.0075 * lf2]), { col: lipC, mat: lipM, bone: H, k: 0.004 });
    // cupid's bow: two little peaks
    for (const s of [1, -1]) sc.add(ellipsoid([s * 0.006, my + 0.0072, 0.093], [0.007, 0.0035 * lf2, 0.0055]), { col: lipC, mat: lipM, bone: H, k: 0.003 });
    sc.add(ellipsoid([0, my - 0.0062, 0.0895], [0.0205, 0.0068 * lf2, 0.0082 * lf2]), { col: lipC, mat: lipM, bone: JW, k: 0.004 });
    sc.sub(ellipsoid([0, my - 0.0005, 0.095], [0.0245, 0.0012, 0.03]), { bone: JW, k: 0.0012, col: [0.18, 0.04, 0.04], mat: M_INSIDE });
    sc.sub(ellipsoid([0, my - 0.001, 0.072], [0.021, 0.006, 0.02]), { bone: JW, k: 0.004, col: [0.14, 0.03, 0.03], mat: M_INSIDE });
    if (f.splitLip) sc.paint(ellipsoid([0.008, my - 0.006, 0.096], [0.003, 0.004, 0.004]), [0.45, 0.05, 0.05, 1], { mat: [0.3, 0, 0.5] });
    // philtrum groove and the nasolabial folds (deeper with age)
    sc.sub(ellipsoid([0, my + 0.016, 0.1], [0.0035, 0.009, 0.0035]), S({ bone: H, k: 0.004 }));
    for (const s of [1, -1]) sc.sub(limb([s * 0.017, tipY - 0.01, 0.088], [s * 0.027, my - 0.01, 0.084], 0.002, 0.002), S({ bone: H, k: 0.004 + (f.age || 0) * 0.003 }));
  }
  if (!A) {
  // lower lids and eye bags
  for (const s of [1, -1]) {
    sc.add(limb([s * 0.02, 0.0, 0.083], [s * 0.045, 0.003, 0.077], 0.0032, 0.0028), S({ bone: H, k: 0.004 }));
    if (f.bags) sc.add(ellipsoid([s * 0.033, -0.009, 0.078], [0.016, 0.006, 0.006]), S({ bone: H, k: 0.006, col: (x, y, z) => mixc(skin(x, y, z), [0.35, 0.22, 0.3], 0.5) }));
  }
  // ears: a shell with a rim, a bowl and a lobe
  const ek = f.ears || 1;
  for (const s of [1, -1]) {
    const ec = [s * 0.075, -0.004, -0.008];
    const R = rotXYZ(0, s * -0.35, s * 0.08);
    sc.add(ellipsoid(ec, [0.0085, 0.031 * ek, 0.0195 * ek], R), S({ bone: H, k: 0.006 }));
    sc.add(torus(v3.add(ec, [s * 0.004, 0.004, 0]), 0.016 * ek, 0.0035 * (f.cauli ? 1.6 : 1), mmul3(rotXYZ(0, 0, Math.PI / 2), R)), S({ bone: H, k: 0.004 }));
    sc.sub(ellipsoid(v3.add(ec, [s * 0.008, 0.0, 0.002]), [0.005, 0.013 * ek, 0.008 * ek], R), { bone: H, k: 0.004, col: mulc(spec.skin, 0.55), mat: M_SKIN });
    sc.add(ellipsoid(v3.add(ec, [s * 0.001, -0.028 * ek, 0.004]), [0.006, 0.008, 0.008], R), S({ bone: H, k: 0.005 }));
    if (f.cauli) sc.add(displace(ellipsoid(v3.add(ec, [s * 0.006, 0.006, 0]), [0.007, 0.014, 0.01]), (x, y, z) => noise3(x * 400, y * 400, z * 400, 5), 0.0025), S({ bone: H, k: 0.004 }));
  }
  } else if (f.cauli) {
    // the butcher's cauliflower ears: lumps on the real ear's rim
    const ex = A.info.earX || 0.072;
    for (const s of [1, -1]) {
      const lump = displace(ellipsoid([s * (ex - 0.007), 0.008, -0.012], [0.009, 0.016, 0.012]), (x, y, z) => noise3(x * 400, y * 400, z * 400, 5), 0.0022);
      // a swelling of the ear itself, not a lump stuck on it
      sc.add({ d: (x, y, z) => Math.max(lump.d(x, y, z), G(x, y, z) - 0.0035), bound: lump.bound }, S({ bone: H, k: 0.003 }));
    }
  }
  if (A && id !== 'dealer') sculptRuin(sc, spec, A, my);
  // marks: scars, stubble, freckles, wrinkles, bruises, sweat, the bandage
  if (f.scar) {
    const pts = [[0.022, 0.03, 0.085], [0.04, 0.0, 0.08], [0.052, -0.03, 0.066], [0.05, -0.06, 0.06]].map((p) => onFace(p, -0.0004));
    sc.sub(chain(pts, [0.0015, 0.002, 0.002, 0.0015]), { bone: H, k: 0.003, col: [0.62, 0.32, 0.3], mat: M_SKIN_WET });
    sc.paint(chain(pts, [0.004, 0.005, 0.005, 0.004]), [0.66, 0.38, 0.34, 0.7]);
  }
  if (f.stubble && A) {
    // a beard shadow along the jaw, chin and upper lip, its edge ragged and
    // fading over the cheeks; the lips themselves bare
    const by = A.info.biteY, tz = A.info.teethZ;
    const edge = (x, y, z) => by + 0.03 - Math.abs(x) * 0.2 + (noise3(x * 90, y * 90, z * 90, 17) - 0.5) * 0.012;
    const lips = lipLens(by, tz, 0.024, 0.009);
    sc.paint({ d: (x, y, z) => (y < edge(x, y, z) + 0.006 && z > -0.03 && lips(x, y, z) > 0.001 ? -1 : 1), bound: [0, by, 0.03, 0.12] },
      (x, y, z) => { const fade = smoothstep(0.006, -0.008, y - edge(x, y, z)); return [spec.skin[0] * 0.42, spec.skin[1] * 0.38, spec.skin[2] * 0.36, (hashHair(x * 2, y * 2, z * 2) ? 0.75 : 0.3) * f.stubble * fade]; });
  } else if (f.stubble) sc.paint({ d: (x, y, z) => (y < -0.03 && z > -0.02 && !(Math.abs(x) < 0.025 && y > -0.07 && z > 0.085) ? -1 : 1), bound: [0, -0.07, 0.04, 0.12] },
    (x, y, z) => [spec.skin[0] * 0.45, spec.skin[1] * 0.4, spec.skin[2] * 0.38, (hashHair(x * 2, y * 2, z * 2) ? 0.9 : 0.25) * f.stubble]);
  if (f.freckles) sc.paint({ d: (x, y, z) => (z > 0.05 && y < 0.02 && y > -0.05 && noise3(x * 700, y * 700, z * 700, 31) > (A ? 0.84 : 0.8) ? -1 : 1), bound: [0, -0.01, 0.08, 0.08] }, A ? (x, y, z) => [0.58, 0.34, 0.2, 0.45 * smoothstep(0.075, 0.03, Math.hypot(x * 0.8, y + 0.012))] : [0.55, 0.3, 0.16, 0.7]);
  if (!A && (f.wrinkles || f.age > 0.55)) {
    const wk = (f.wrinkles || 0) + Math.max(0, f.age - 0.55);
    // forehead furrows and crow's feet: grooves in the skin
    sc.add(displace(ellipsoid([0, 0.05, 0.06], [0.055, 0.03, 0.035]), (x, y, z) => -Math.abs(Math.sin(y * 520 + Math.sin(x * 40) * 1.4)) * smoothstep(0.02, 0.06, y), 0.0012 * wk), S({ bone: H, k: 0.01 }));
    for (const s of [1, -1]) sc.add(displace(ellipsoid([s * 0.058, 0.004, 0.064], [0.01, 0.014, 0.012]), (x, y, z) => -Math.abs(Math.sin(Math.atan2(y, x - s * 0.04) * 16)), 0.0009 * wk), S({ bone: H, k: 0.006 }));
  }
  if (f.bruise) sc.paint(ellipsoid([-0.035, -0.003, 0.078], [0.022, 0.016, 0.02]), [0.32, 0.18, 0.32, 0.7]);
  if (f.eyeDark) {
    // shadowed, bruised hollows: on the real face, only the lids and the
    // tear troughs (the Blender pass deepens them)
    if (A) for (const s of [1, -1]) sc.paint(ellipsoid([s * 0.032, 0.0, 0.082], [0.019, 0.012, 0.02]), [0.3, 0.16, 0.17, 0.35 * f.eyeDark]);
    else for (const s of [1, -1]) sc.paint(ellipsoid([s * 0.032, 0.006, 0.08], [0.025, 0.02, 0.022]), [0.12, 0.06, 0.07, 0.55 * f.eyeDark]);
  }
  if (f.cataract) { /* (the eyeball itself carries it) */ }
  if (L.face && L.face.bandage) {
    const skull = A ? (x, y, z) => A.head(x, y, z) - 0.005 : ellipsoid([0, 0.032 * lf, -0.008], [0.079, 0.089 * lf, 0.099]).d;
    const band = { d: (x, y, z) => Math.max(skull(x, y, z), Math.abs(y - 0.055 + x * 0.12) - 0.013), bound: [0, 0.05, 0, 0.11] };
    sc.add(displace(band, (x, y, z) => Math.sin(y * 900 + x * 200) * 0.5, 0.0008), { col: (x, y, z) => (Math.hypot(x - 0.03, y - 0.06, z - 0.08) < 0.016 ? [0.45, 0.06, 0.05] : mulc([0.78, 0.74, 0.64], 0.85 + noise3(x * 300, y * 300, z * 300, 3) * 0.2)), mat: M_CLOTH, bone: H, k: 0.002 });
  }
  if (f.ruddy) for (const s of [1, -1]) sc.paint(ellipsoid([s * 0.045, -0.025, 0.06], [0.022, 0.018, 0.02]), [0.65, 0.3, 0.28, 0.35 * f.ruddy]);
  // facial hair
  if (L.face && L.face.mustache) {
    const mc = hex(L.hair.color === '#5a5048' ? '#3a332e' : L.hair.color);
    for (const s of [1, -1]) {
      const pts = [[0, my + 0.011, 0.099], [s * 0.016, my + 0.008, 0.096], [s * 0.032, my + 0.006, 0.086], [s * 0.046, my + 0.016, 0.074], [s * 0.05, my + 0.026, 0.068]].map((p) => onFace(p, 0.0025));
      sc.add(displace(chain(pts, [0.0058, 0.0062, 0.0045, 0.0025, 0.0012]), (x, y, z) => Math.sin(x * 900 + y * 300), 0.0006), { col: mc, mat: M_HAIR_SLICK, bone: H, k: 0.004 });
    }
  }
  // eyebrows: raised ridges of hair, worried / heavy / thin
  const bt = L.face && L.face.brows;
  if (bt !== 'none' && !f.mask) {
    const bc = mulc(hex(L.hair.color), id === 'saint' ? 1 : 0.9);
    const thick = bt === 'heavy' ? 0.0045 : bt === 'thin' ? 0.0018 : 0.003;
    for (const s of [1, -1]) {
      const worry = bt === 'worried' ? 1 : 0;
      if (G) {
        // on the real face: a thin pelt of hair lying flat on the brow ridge,
        // its strokes combed up and out, thinning at the tail
        const hs = A.info.scale;
        const pts = [[s * 0.012 * hs, 0.026 + worry * 0.007, 0.09], [s * 0.03 * hs, 0.031 + worry * 0.003, 0.09], [s * 0.05 * hs, 0.027 - worry * 0.004, 0.08]].map((p) => onFace(p, 0));
        const band = chain(pts, [thick * 1.25, thick * 1.35, thick * 0.55]);
        const hairH = (x, y, z) => 0.0007 + Math.max(0, Math.sin(s * x * 2600 - y * 1300 + noise3(x * 300, y * 300, z * 300, 5) * 3)) * 0.00045;
        const strokes = (x, y, z) => mulc(bc, 0.7 + 0.45 * (0.5 + 0.5 * Math.sin(s * x * 2600 - y * 1300 + noise3(x * 300, y * 300, z * 300, 5) * 3)));
        sc.add({ d: (x, y, z) => Math.max(band.d(x, y, z), G(x, y, z) - hairH(x, y, z)), bound: band.bound }, { col: strokes, mat: M_HAIR, bone: H, k: 0.0006 });
      } else {
      const pts = [[s * 0.013, 0.027 + worry * 0.007, 0.086], [s * 0.03, 0.032 + worry * 0.003, 0.085], [s * 0.048, 0.029 - worry * 0.004, 0.077]].map((p) => onFace(p, thick * 0.35));
      sc.add(displace(chain(pts, [thick, thick * 1.1, thick * 0.6]), (x, y, z) => Math.sin(x * 1400 + y * 600), 0.0005), { col: bc, mat: M_HAIR, bone: H, k: 0.0025 });
      }
    }
  }
  // hair
  sculptHair(sc, spec, lf, A);
  // hat
  sculptHat(sc, spec, lf);
  // the porcelain mask: a smooth white shell over the face, eyes cut out
  if (f.mask) {
    // a porcelain cast of his own face, a few millimetres off the skin
    const face = A ? (x, y, z) => A.head(x, y, z) - 0.0045 : (x, y, z) => ellipsoid([0, -0.012, 0.04], [0.071, 0.1, 0.071]).d(x, y, z) - 0.004;
    // on the real head the cast lies solid on the face (no thin gap behind
    // it for the low-poly rebuild to tear through)
    // (on the real head the piece broken out of it shows the face beneath)
    const hole = A ? masqueHole(my) : () => 1;
    const shell = A
      ? { d: (x, y, z) => Math.max(face(x, y, z) - 0.0028, 0.035 - z, y - 0.07, -hole(x, y)), bound: [0, -0.01, 0.07, 0.12] }
      : { d: (x, y, z) => Math.max(Math.abs(face(x, y, z)) - 0.0028, 0.035 - z, y - 0.07), bound: [0, -0.01, 0.07, 0.12] };
    const porc = (x, y, z) => {
      const crack = A
        ? 1 - 0.7 * smoothstep(0.022, 0.006, Math.abs(noise3(x * 45, y * 45, z * 45, 77) - 0.5)) * smoothstep(0.005, 0.03, x) * smoothstep(-0.03, 0.0, y)
        : Math.abs(noise3(x * 120, y * 120, z * 120, 77) - 0.5) < 0.012 && x > 0 && y > -0.02 ? 0.25 : 1;
      // hairline cracks running out from the break, and the grime in them
      let rad = 1;
      if (A) {
        const hd = hole(x, y);
        if (hd < 0.045) {
          const a = Math.atan2(y - (my + 0.022), x + 0.034);
          for (const [a0, len] of [[0.35, 0.05], [1.45, 0.035], [2.5, 0.042], [-1.2, 0.03], [3.9, 0.025]]) {
            const w = a0 + noise3(x * 90, y * 90, 0, 31 + a0 * 10) * 0.5 - 0.25;
            const da = Math.abs(Math.atan2(Math.sin(a - w), Math.cos(a - w)));
            const r = Math.hypot(x + 0.034, y - my - 0.022);
            if (hd < len && r * Math.sin(Math.min(da, 1.5)) < 0.0007 * (1 - hd / len) + 0.0002) rad = 0.3;
          }
          // the broken edge itself: chipped, grey, dirty
          if (hd < 0.0025) rad = Math.min(rad, 0.55 + hd * 120);
        }
      }
      return mulc([0.9, 0.87, 0.82], crack * rad * (0.95 + noise3(x * 50, y * 50, z * 50, 2) * 0.08));
    };
    sc.add(shell, { col: porc, mat: M_PORCELAIN, bone: H, k: 0.002 });
    for (const s of [1, -1]) sc.sub(ellipsoid([s * 0.031, 0.006, 0.09], [0.015, 0.0075, 0.03], rotXYZ(0, 0, s * 0.18)), { bone: H, k: 0.002, col: [0.02, 0.015, 0.015], mat: M_INSIDE });
    // painted lips and a single painted tear
    sc.paint(ellipsoid([0, my, 0.1], [0.012, 0.004, 0.02]), [0.55, 0.05, 0.06, 0.9]);
    sc.paint(ellipsoid([0.034, -0.018, 0.09], [0.0025, 0.007, 0.02]), [0.1, 0.1, 0.12, 0.85]);
  }
  return sc;
}
function mmul3(a, b) {
  const o = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return o;
}

// THE HOUSE's grin: a crescent from ear to ear, lips pulled back thin and
// dark, the cut deep enough to show two crowded rows of teeth
// the lips' outline on the real face: a lens about the mouth line, fullest
// in the middle (upper lip a little thinner), tapering to the corners
function lipLens(my, tz, hw, hh) {
  return (x, y, z) => {
    const u = Math.min(1, Math.abs(x) / hw);
    const h = hh * Math.sqrt(Math.max(0, 1 - u * u)) * (y > my ? 0.85 : 1);
    return Math.max(Math.abs(y - my) - h, Math.abs(x) - hw, tz + 0.002 - z);
  };
}

function sculptGrin(sc, spec, my, skin, G = null, onFace = (p) => p) {
  const H = B.head, JW = B.jaw;
  const W = 0.052;
  const top = (u) => my + 0.006 + u * u * 0.024;
  const bot = (u) => top(u) - 0.016 * (1 - u ** 4);
  const grinD = (x, y, z) => {
    const u = clamp(x / W, -1, 1);
    const t = top(Math.abs(u)), b = bot(Math.abs(u));
    const dy = y > t ? y - t : y < b ? b - y : -Math.min(t - y, y - b);
    const dx = Math.abs(x) - W;
    const zz = 0.055 - z;
    return Math.max(dy, dx, zz);
  };
  // the lips: thin dark bands bordering the cut
  const lip = [0.32, 0.12, 0.12];
  // on the real face the lips stay in the skin: a band no thicker than the
  // flesh it is cut through
  const skinBand = G ? (x, y, z) => Math.max(G(x, y, z) - 0.0025, -G(x, y, z) - 0.009) : () => -1;
  sc.add({ d: (x, y, z) => Math.max(Math.abs(grinD(x, y, z) + 0.001) - 0.0035, ellipsoid([0, my, 0.05], [0.07, 0.05, 0.06]).d(x, y, z), skinBand(x, y, z)), bound: [0, my + 0.01, 0.07, 0.08] }, { col: lip, mat: [0.4, 0, 0.6], bone: H, k: 0.003 });
  sc.sub({ d: grinD, bound: [0, my + 0.01, 0.08, 0.07] }, { col: [0.1, 0.02, 0.02], mat: M_INSIDE, bone: JW, k: 0.002 });
  // the dark behind the teeth, kept inside the crescent's outline so it never
  // breaks out through the cheeks under the corners
  const cav = ellipsoid([0, my + 0.002, 0.06], [0.045, 0.012, 0.03]);
  const inCrescent = (x, y) => {
    const u = clamp(x / W, -1, 1);
    const t = top(Math.abs(u)), b = bot(Math.abs(u));
    return Math.max(y > t ? y - t : y < b ? b - y : -Math.min(t - y, y - b), Math.abs(x) - W) + 0.001;
  };
  sc.sub({ ...cav, d: (x, y, z) => Math.max(cav.d(x, y, z), inCrescent(x, y)) }, { col: [0.09, 0.02, 0.02], mat: M_INSIDE, bone: JW, k: 0.004 });
  // stretched skin: tension lines fanning from the corners
  for (const s of [1, -1]) for (let i = 0; i < 3; i++) {
    const a = [s * (W - 0.002), my + 0.03 + i * 0.004, 0.074 - i * 0.004], b2 = [s * (W + 0.012), my + 0.032 + i * 0.008, 0.06 - i * 0.006];
    sc.sub(limb(G ? onFace(a, -0.0004) : a, G ? onFace(b2, -0.0004) : b2, G ? 0.0009 : 0.0012, G ? 0.0005 : 0.0008), { col: mulc(spec.skin, G ? 0.8 : 0.6), mat: M_SKIN, bone: H, k: 0.002 });
  }
}

// THE HOUSE, rotting: the grin torn on into the cheeks toward the ears and
// sewn shut again with black thread, one nostril eaten away to the dark,
// the lower lids dragged down off red rims, sores and peeling skin, and a
// stitched seam all the way round the neck where the head was put back on
const THREAD = [0.015, 0.012, 0.012], RAW = [0.24, 0.025, 0.025], PUS = [0.62, 0.52, 0.22];
function sculptHouseRot(sc, spec, A, my) {
  const G = A.head, H = B.head, JW = B.jaw, NK = B.neck;
  const on = (p, off = 0) => { const z = surfaceZ(G, p[0], p[1], 0.16, -0.03); return z === null ? p : [p[0], p[1], z + off]; };
  // the cheek tears: from the corners of the grin up and back toward the ears
  for (const s of [1, -1]) {
    const path = [[s * 0.05, my + 0.029], [s * 0.056, my + 0.037], [s * 0.062, my + 0.046], [s * 0.067, my + 0.054]].map((q) => on(q));
    // the wound: a ragged groove of raw meat, deepest where it leaves the mouth
    sc.sub(displace(chain(path.map((q) => [q[0], q[1], q[2] + 0.0006]), [0.0034, 0.0031, 0.0026, 0.0016]), (x, y, z) => noise3(x * 600, y * 600, z * 600, 41) - 0.5, 0.0009), { col: RAW, mat: M_SKIN_WET, bone: H, k: 0.0012 });
    // swollen, angry lips either side of it
    for (const side of [1, -1]) {
      const edge = path.map((q, i) => {
        const n = i < path.length - 1 ? v3.norm(v3.sub(path[i + 1], q)) : v3.norm(v3.sub(q, path[i - 1]));
        const perp = [-n[1] * side, n[0] * side, 0];
        return on(v3.add(q, v3.mul(perp, 0.0043)), 0.0004);
      });
      sc.add(chain(edge, [0.0017, 0.0018, 0.0015, 0.001]), { col: [0.6, 0.24, 0.2], mat: M_SKIN_WET, bone: H, k: 0.0012 });
    }
    sc.paint(chain(path, [0.0075, 0.0072, 0.006, 0.0048]), [0.46, 0.12, 0.1, 0.7]);
    // the stitches: black thread across the tear, tight, the skin puckered
    for (let i = 0; i < 8; i++) {
      const t = (i + 0.5) / 8 * (path.length - 1), j = Math.min(path.length - 2, Math.floor(t)), u = t - j;
      const c = v3.lerp(path[j], path[j + 1], u);
      const n = v3.norm(v3.sub(path[j + 1], path[j]));
      const perp = [-n[1], n[0], 0];
      const a = on(v3.add(c, v3.mul(perp, 0.0062)), 0.0005), b = on(v3.add(c, v3.mul(perp, -0.0062)), 0.0005);
      const mid = on(c, 0.0013);
      sc.add(chain([a, mid, b], [0.001, 0.00105, 0.001]), { col: THREAD, mat: M_HAIR, bone: H, k: 0.0004 });
      for (const e of [a, b]) sc.paint(ellipsoid(e, [0.0014, 0.0014, 0.0014]), [0.4, 0.08, 0.07, 0.8]);
    }
  }
  // the nose: the left nostril and the wing over it rotted away to a hole
  {
    // the tip: the face's farthest point forward on the midline
    let tip = [0, -0.02, -1];
    for (let y = -0.005; y > -0.045; y -= 0.001) { const z = surfaceZ(G, 0, y, 0.16, -0.03); if (z !== null && z > tip[2]) tip = [0, y, z]; }
    const nz = tip[2];
    // the hole: the nostril's wing eaten through from below and the side,
    // ragged, black inside, its rim crusted dark
    const hole = [0.0105, tip[1] - 0.0075, nz - 0.011];
    const rag = (x, y, z) => noise3(x * 500, y * 500, z * 500, 43) - 0.5;
    sc.sub(displace(ellipsoid(hole, [0.0092, 0.0082, 0.011], rotXYZ(0, 0.35, 0)), rag, 0.0024), { col: [0.05, 0.012, 0.012], mat: M_INSIDE, bone: H, k: 0.0012 });
    sc.paint(displace(ellipsoid(hole, [0.012, 0.0105, 0.0135]), rag, 0.003), (x, y, z) => { const r = Math.hypot(x - hole[0], y - hole[1], z - hole[2]); return [0.22 + 0.16 * smoothstep(0.006, 0.012, r), 0.05, 0.045, 0.9 * smoothstep(0.0135, 0.008, r)]; });
    // the bridge collapsed a little, darkened
    sc.paint(ellipsoid([0, -0.008, nz - 0.01], [0.006, 0.014, 0.01]), [0.3, 0.2, 0.18, 0.4]);
  }
  // under the eyes: the lower lids dragged down, the wet red rims showing
  const deep = (spec.face.sockets || 1) - 1;
  for (const s of [1, -1]) {
    const c = [s * 0.032, 0.008 - 0.0122 * 0.78, 0.0715 - deep * 0.006];
    const q = on([c[0], c[1] - 0.003], -0.0002);
    sc.sub(ellipsoid(q, [0.0115, 0.0024, 0.006], rotXYZ(0, 0, s * -0.12)), { col: [0.62, 0.1, 0.1], mat: M_SKIN_WET, bone: H, k: 0.0015 });
    sc.paint(ellipsoid(q, [0.017, 0.009, 0.011]), [0.26, 0.04, 0.06, 0.7]);
    sc.paint(ellipsoid([c[0], c[1] + 0.006, c[2]], [0.024, 0.02, 0.02]), [0.07, 0.03, 0.04, 0.45]);
  }
  // sores: wet craters with a yellow crust, scattered over the face and scalp line
  const sores = [[0.042, 0.052, 0.0032], [-0.03, 0.062, 0.0026], [0.056, -0.012, 0.0032], [-0.05, -0.02, 0.0036], [-0.012, my - 0.034, 0.0028], [0.022, 0.07, 0.0022], [-0.062, 0.03, 0.0024], [0.034, -0.028, 0.0024], [-0.04, 0.012, 0.002], [0.064, 0.036, 0.0026]];
  for (const [x, y, r] of sores) {
    const p0 = on([x, y]);
    sc.sub(ellipsoid(p0, [r, r, r * 0.6]), { col: [0.3, 0.03, 0.03], mat: M_SKIN_WET, bone: y < my ? JW : H, k: 0.0008 });
    sc.add(torus(p0, r * 1.05, r * 0.35, mmul3(rotXYZ(Math.PI / 2, 0, 0), frameAlong(v3.norm(v3.sub(p0, [0, 0, 0])), [0, 1, 0]))), { col: PUS, mat: M_SKIN, bone: y < my ? JW : H, k: 0.0005 });
    sc.paint(ellipsoid(p0, [r * 2.6, r * 2.6, r * 2.6]), [0.42, 0.18, 0.12, 0.5]);
  }
  // peeling: patches where the skin has lifted and torn, pink-raw underneath
  for (const [x, y, r] of [[-0.045, 0.045, 0.009], [0.06, 0.02, 0.007], [0.03, my - 0.05, 0.008]]) {
    const p0 = on([x, y]);
    sc.paint(displace(ellipsoid(p0, [r, r * 0.8, r]), (xx, yy, zz) => noise3(xx * 500, yy * 500, zz * 500, 47) - 0.5, r * 0.5), (xx, yy, zz) => { const k = noise3(xx * 900, yy * 900, zz * 900, 51); return [0.42 + 0.08 * k, 0.15 + 0.04 * k, 0.13, 0.9]; });
    sc.sub(displace(ellipsoid(p0, [r * 0.8, r * 0.65, r * 0.25]), (xx, yy, zz) => noise3(xx * 500, yy * 500, zz * 500, 47) - 0.5, r * 0.4), { col: [0.4, 0.12, 0.1], mat: M_SKIN_WET, bone: y < my ? JW : H, k: 0.0006 });
    sc.add(displace(chain([on([x - r * 0.9, y + r * 0.3], 0.0004), on([x, y + r * 0.85], 0.0006), on([x + r * 0.9, y + r * 0.2], 0.0004)], [0.0007, 0.0009, 0.0007]), (xx, yy, zz) => noise3(xx * 900, yy * 900, zz * 900, 49), 0.0004), { col: [0.72, 0.66, 0.55], mat: M_SKIN, bone: y < my ? JW : H, k: 0.0004 });
  }
  // the neck: sewn on. A puckered seam round the throat below the jaw,
  // black thread crossing it, the skin bruised either side
  const by = A.info.biteY;
  const ys = (x, z) => by - 0.088 + Math.max(0, z) * 0.18;
  // the neck's surface at height y along the horizontal ray at angle a (from
  // the neck's axis), found by marching in from outside and bisecting
  const radial = (a, y, off) => {
    const cx = 0, cz = -0.012, dx = Math.sin(a), dz = Math.cos(a);
    let r = 0.12;
    if (G(cx + dx * r, y, cz + dz * r) - off <= 0) return null;
    while (r > 0.01 && G(cx + dx * r, y, cz + dz * r) - off > 0) r -= 0.002;
    if (r <= 0.01) return null;
    let lo = r, hi = r + 0.002;
    for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (G(cx + dx * m, y, cz + dz * m) - off <= 0) lo = m; else hi = m; }
    return [cx + dx * hi, y, cz + dz * hi];
  };
  for (let i = 0; i < 30; i++) {
    const a = (i / 29 - 0.5) * Math.PI * 1.3;
    const y0 = ys(Math.sin(a) * 0.06, Math.cos(a) * 0.06 - 0.012);
    const up = radial(a, y0 + 0.0042, 0.0004), mid = radial(a, y0, 0.0012), dn = radial(a, y0 - 0.0042, 0.0004);
    if (!up || !mid || !dn) continue;
    sc.add(chain([up, mid, dn], [0.0008, 0.00085, 0.0008]), { col: THREAD, mat: M_HAIR, bone: NK, k: 0.0004 });
  }
  sc.paint({ d: (x, y, z) => Math.abs(y - ys(x, z)) - 0.0022, bound: [0, by - 0.085, 0, 0.11] }, [0.32, 0.06, 0.07, 0.8]);
  sc.paint({ d: (x, y, z) => Math.abs(y - ys(x, z)) - 0.008, bound: [0, by - 0.085, 0, 0.11] }, (x, y, z) => [0.34, 0.2, 0.26, 0.45 * smoothstep(0.008, 0.002, Math.abs(y - ys(x, z)))]);
  sc.sub({ d: (x, y, z) => Math.max(Math.abs(y - ys(x, z)) - 0.0011, -(G(x, y, z) + 0.0016)), bound: [0, by - 0.085, 0, 0.11] }, { col: [0.25, 0.04, 0.05], mat: M_SKIN_WET, bone: NK, k: 0.0006 });
}

// THE RUIN of the players: what the nights have done to each of them, cut,
// sewn, rotted and burnt into the real face (on top of the traits above).
// Every mark is laid on the head's own surface; below the mouth line it
// rides the jaw, below the chin the neck.
function sculptRuin(sc, spec, A, my) {
  const G = A.head, id = spec.id, H = B.head, JW = B.jaw, NK = B.neck;
  const on = (p, off = 0) => { const z = surfaceZ(G, p[0], p[1], 0.16, -0.03); return z === null ? [p[0], p[1], p[2] ?? 0.06] : [p[0], p[1], z + off]; };
  const yb = (x) => my + smoothstep(0.022, 0.07, Math.abs(x)) * (-0.004 - my);
  const boneAt = (p) => (p[1] < my - 0.068 - Math.max(0, p[2]) * 0.6 ? NK : p[1] < yb(p[0]) ? JW : H);
  const rag = (k, seed) => (x, y, z) => noise3(x * k, y * k, z * k, seed) - 0.5;
  const skinC = spec.skin;
  // a badly healed scar: a shiny trench, livid purple-pink, the edges
  // puckered up into ropy welts, the old stitch holes in pairs either side
  const scar = (pts, w = 0.0016, holes = 0) => {
    const P = pts.map((q) => on(q, -0.0003)), bone = boneAt(P[0]);
    sc.sub(chain(P, P.map((_, i) => w * (i === 0 || i === P.length - 1 ? 0.6 : 1))), { col: [0.6, 0.32, 0.36], mat: M_SKIN_WET, bone, k: 0.0015 });
    for (const side of [1, -1]) {
      const E = P.map((q, i) => { const n = v3.norm(v3.sub(P[Math.min(i + 1, P.length - 1)], P[Math.max(i - 1, 0)])); return on(v3.add(q, v3.mul([-n[1] * side, n[0] * side, 0], w * 1.5)), 0.0003); });
      sc.add(displace(chain(E, E.map(() => w * 0.6)), rag(900, 59 + side), w * 0.25), { col: [0.76, 0.52, 0.5], mat: M_SKIN_WET, bone, k: 0.0008 });
    }
    sc.paint(chain(P, P.map(() => w * 3.4)), [0.62, 0.36, 0.38, 0.6]);
    for (let i = 0; i < holes; i++) {
      const t = (i + 0.5) / holes * (P.length - 1), j = Math.min(P.length - 2, Math.floor(t)), u = t - j;
      const c = v3.lerp(P[j], P[j + 1], u), n = v3.norm(v3.sub(P[j + 1], P[j]));
      for (const side of [1, -1]) sc.paint(ellipsoid(on(v3.add(c, v3.mul([-n[1] * side, n[0] * side, 0], w * 3.4))), [0.0009, 0.0009, 0.0012]), [0.62, 0.4, 0.38, 0.8]);
    }
  };
  // a fresh gash: a ragged groove of raw meat, swollen lips either side
  const gash = (pts, w = 0.0022) => {
    const P = pts.map((q) => on(q, 0.0004)), bone = boneAt(P[0]);
    sc.sub(displace(chain(P, P.map((_, i) => w * (i === 0 || i === P.length - 1 ? 0.5 : 1))), rag(600, 61), 0.0008), { col: [0.26, 0.02, 0.025], mat: M_SKIN_WET, bone, k: 0.001 });
    for (const side of [1, -1]) {
      const E = P.map((q, i) => { const n = v3.norm(v3.sub(P[Math.min(i + 1, P.length - 1)], P[Math.max(i - 1, 0)])); return on(v3.add(q, v3.mul([-n[1] * side, n[0] * side, 0], w * 1.6)), 0.0003); });
      sc.add(chain(E, E.map(() => w * 0.6)), { col: [0.58, 0.22, 0.2], mat: M_SKIN_WET, bone, k: 0.001 });
    }
    sc.paint(chain(P, P.map(() => w * 3.5)), [0.48, 0.14, 0.12, 0.65]);
    return P;
  };
  // black thread across a line, tight, the skin bruised round each hole
  const stitches = (P, n, span = 0.005) => {
    const bone = boneAt(P[0]);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n * (P.length - 1), j = Math.min(P.length - 2, Math.floor(t)), u = t - j;
      const c = v3.lerp(P[j], P[j + 1], u), d = v3.norm(v3.sub(P[j + 1], P[j]));
      const perp = [-d[1], d[0], 0];
      const twist = (noise3(i * 3.1, P[0][0] * 90, 0, 63) - 0.5) * 0.4;
      const a = on(v3.add(c, v3.add(v3.mul(perp, span), v3.mul(d, twist * span))), 0.0004), b = on(v3.add(c, v3.add(v3.mul(perp, -span), v3.mul(d, -twist * span))), 0.0004);
      sc.add(chain([a, on(c, 0.0011), b], [0.00085, 0.0009, 0.00085]), { col: [0.03, 0.02, 0.02], mat: M_HAIR, bone, k: 0.0004 });
      for (const e of [a, b]) sc.paint(ellipsoid(e, [0.0013, 0.0013, 0.0013]), [0.42, 0.1, 0.08, 0.75]);
    }
  };
  // an open sore: a wet crater, a crust of yellow round it, an angry halo
  const sore = (p, r) => {
    const q = on(p), bone = boneAt(q);
    sc.sub(displace(ellipsoid(q, [r, r, r * 0.6]), rag(900, 65), r * 0.3), { col: [0.32, 0.04, 0.035], mat: M_SKIN_WET, bone, k: 0.0007 });
    sc.add(displace(torus(q, r * 1.05, r * 0.38, mmul3(rotXYZ(Math.PI / 2, 0, 0), frameAlong(v3.norm(v3.sub(q, [0, 0, -0.02])), [0, 1, 0]))), rag(1200, 67), r * 0.3), { col: [0.6, 0.48, 0.2], mat: M_SKIN, bone, k: 0.0005 });
    sc.paint(ellipsoid(q, [r * 2.6, r * 2.6, r * 2.6]), [0.5, 0.18, 0.14, 0.55]);
  };
  // a pustule: a raised red dome with a yellow-white head
  const pustule = (p, r) => {
    const q = on(p), bone = boneAt(q);
    sc.add(ellipsoid(on(p, -r * 0.2), [r, r, r * 0.8]), { col: (x, y, z) => mixc([0.62, 0.2, 0.17], [0.86, 0.8, 0.5], smoothstep(r * 0.6, r * 0.15, Math.hypot(x - q[0], y - q[1]))), mat: M_SKIN_WET, bone, k: r * 0.5 });
    sc.paint(ellipsoid(q, [r * 2.3, r * 2.3, r * 2.3]), [0.6, 0.22, 0.18, 0.45]);
  };
  // a mole with coarse hairs out of it; a wart, crusted and lumpy
  const mole = (p, r, hairs = 4) => {
    const q = on(p), bone = boneAt(q), n = v3.norm(v3.sub(q, [0, my * 0.5, -0.02]));
    sc.add(displace(ellipsoid(on(p, -r * 0.25), [r, r * 0.9, r * 0.8]), rag(1400, 69), r * 0.22), { col: [0.22, 0.13, 0.09], mat: M_SKIN, bone, k: r * 0.4 });
    for (let i = 0; i < hairs; i++) {
      const a = i * 2.4 + 0.3, base = v3.add(q, [Math.cos(a) * r * 0.4, Math.sin(a) * r * 0.4, r * 0.4]);
      const tip = v3.add(base, v3.add(v3.mul(n, 0.006), [Math.cos(a) * 0.0035, Math.sin(a) * 0.0035 - 0.002, 0]));
      sc.add(limb(base, tip, 0.00035, 0.0002), { col: [0.12, 0.1, 0.09], mat: M_HAIR, bone, k: 0.0002 });
    }
  };
  const wart = (p, r) => {
    const q = on(p, -r * 0.3), bone = boneAt(q);
    sc.add(displace(ellipsoid(q, [r, r, r * 0.9]), rag(2200, 71), r * 0.45), { col: (x, y, z) => mulc([0.5, 0.42, 0.34], 0.75 + noise3(x * 3000, y * 3000, z * 3000, 73) * 0.4), mat: M_SKIN, bone, k: r * 0.5 });
  };
  // a cigarette burn: a round crater, shiny pink at the bottom, dark at the rim
  const burn = (p, r) => {
    const q = on(p), bone = boneAt(q);
    sc.sub(ellipsoid(q, [r, r, r * 0.45]), { col: [0.62, 0.32, 0.3], mat: M_SKIN_WET, bone, k: 0.0005 });
    sc.paint(torus(q, r * 1.1, r * 0.4, mmul3(rotXYZ(Math.PI / 2, 0, 0), frameAlong(v3.norm(v3.sub(q, [0, 0, -0.02])), [0, 1, 0]))), [0.18, 0.08, 0.06, 0.85]);
  };
  // pocks: old acne and pox scars, small pits
  const pocks = (cx, cy, rx, ry, n, seed) => {
    for (let i = 0; i < n; i++) {
      const u = noise3(i * 7.1, seed, 1, 75) * 2 - 1, v = noise3(i * 5.3, seed, 2, 77) * 2 - 1, r = 0.0008 + noise3(i, seed, 3, 79) * 0.0011;
      const q = on([cx + u * rx, cy + v * ry]);
      sc.sub(ellipsoid(q, [r, r, r * 0.6]), { col: mulc(skinC, 0.78), mat: M_SKIN, bone: boneAt(q), k: 0.0004 });
    }
  };
  // dried blood run down from a point
  const run = (pts, w, a = 0.85) => sc.paint(chain(pts.map((q) => on(q)), pts.map((_, i) => w * (1 - i / pts.length * 0.6))), [0.3, 0.03, 0.03, a], { mat: [0.3, 0, 0.6] });

  if (id === 'widow') {
    // a razor's line across the throat, long healed; cold sores crusting at
    // the corner of the mouth; the cheeks pitted; a weeping stye
    scar([[0.042, my - 0.09], [0.015, my - 0.098], [-0.012, my - 0.096], [-0.04, my - 0.086]], 0.0014, 6);
    for (const [dx, dy, r] of [[0.024, 0.0, 0.0017], [0.028, -0.004, 0.0013], [0.021, -0.006, 0.0012], [0.026, 0.005, 0.001]]) sore([dx, my + dy], r);
    pocks(0.045, -0.02, 0.014, 0.016, 14, 1); pocks(-0.045, -0.02, 0.014, 0.016, 12, 2);
    pustule([-0.022, -0.004], 0.0017);
    mole([-0.03, my + 0.02], 0.0018, 2);
  } else if (id === 'butcher') {
    // a gash over the brow, sewn shut with butcher's twine; a harelip scar;
    // boils in the fat of his neck; pocked, burst-veined cheeks
    const P = gash([[-0.052, 0.05], [-0.04, 0.043], [-0.026, 0.04], [-0.014, 0.044]], 0.0024);
    stitches(P, 6, 0.0058);
    run([[-0.04, 0.04], [-0.042, 0.032], [-0.043, 0.024]], 0.0012, 0.7);
    scar([[0.008, my + 0.024], [0.0095, my + 0.012], [0.011, my - 0.002], [0.012, my - 0.012]], 0.0015, 3);
    for (const [x, y, r] of [[0.04, my - 0.085, 0.0034], [0.052, my - 0.072, 0.0026], [-0.046, my - 0.08, 0.003]]) pustule([x, y], r);
    pocks(0.046, -0.022, 0.016, 0.018, 18, 3); pocks(-0.05, -0.02, 0.014, 0.018, 16, 4);
    sore([-0.03, my - 0.03], 0.0022);
  } else if (id === 'gent') {
    // the drinker's nose gone to lumps (rhinophyma), a cyst on the brow, a
    // weeping sore under the moustache, warts at the eye
    let tip = [0, -0.02, -1];
    for (let y = -0.005; y > -0.05; y -= 0.001) { const z = surfaceZ(G, 0, y, 0.16, -0.03); if (z !== null && z > tip[2]) tip = [0, y, z]; }
    const bulb = (x, y, z) => mixc([0.62, 0.26, 0.26], [0.5, 0.18, 0.28], noise3(x * 900, y * 900, z * 900, 81));
    for (const [dx, dy, dz, r] of [[0, -0.002, -0.004, 0.0085], [0.0075, -0.006, -0.008, 0.0062], [-0.007, -0.005, -0.008, 0.0058], [0.003, 0.006, -0.005, 0.005]]) {
      sc.add(displace(ellipsoid([tip[0] + dx, tip[1] + dy, tip[2] + dz], [r, r * 0.9, r * 0.85]), rag(700, 83), r * 0.25), { col: bulb, mat: M_SKIN_WET, bone: H, k: 0.0025 });
    }
    sc.paint(ellipsoid(tip, [0.02, 0.02, 0.02]), [0.6, 0.22, 0.24, 0.5]);
    sc.add(ellipsoid(on([0.026, 0.062], -0.002), [0.0055, 0.005, 0.0045]), { col: [0.78, 0.68, 0.5], mat: M_SKIN_WET, bone: H, k: 0.003 });
    sore([-0.02, my + 0.004], 0.0016);
    wart([0.052, 0.012], 0.0018); wart([0.056, 0.004], 0.0013);
    mole([-0.05, -0.03], 0.002, 3);
    pocks(0.045, -0.024, 0.014, 0.014, 10, 5);
  } else if (id === 'drifter') {
    // an old knife scar from the temple down across the cheek into the lip,
    // the stitch holes still showing; a fresh cut at the hairline, sewn
    // badly; scabs and a cold sore; the cheeks pitted
    scar([[0.058, 0.03], [0.054, 0.006], [0.045, -0.02], [0.032, -0.042], [0.018, my + 0.004]], 0.0019, 8);
    const P = gash([[-0.034, 0.072], [-0.02, 0.068], [-0.006, 0.07]], 0.002);
    stitches(P, 4, 0.0052);
    run([[-0.024, 0.066], [-0.026, 0.05], [-0.027, 0.038]], 0.0011, 0.65);
    for (const [x, y] of [[-0.05, -0.012], [-0.044, 0.04], [0.02, my - 0.03]]) sc.paint(displace(ellipsoid(on([x, y]), [0.003, 0.0022, 0.003]), rag(1100, 85), 0.0012), [0.25, 0.06, 0.04, 0.9]);
    sore([-0.022, my - 0.002], 0.0017);
    pocks(-0.045, -0.024, 0.015, 0.016, 16, 6);
  } else if (id === 'debtor') {
    // the beating: the black eye swollen half shut, blood dried under the
    // nose and down over the lip, cigarette burns on the cheek, a split
    // chin sewn up, scratches down the neck
    sc.add(ellipsoid(on([-0.036, -0.016], -0.004), [0.017, 0.008, 0.008]), { col: (x, y, z) => mixc([0.36, 0.2, 0.34], [0.3, 0.32, 0.2], smoothstep(0.004, 0.014, Math.hypot(x + 0.036, y + 0.016))), mat: M_SKIN_WET, bone: H, k: 0.006 });
    sc.paint(ellipsoid(on([-0.032, 0.012]), [0.018, 0.008, 0.015]), [0.28, 0.12, 0.26, 0.7]);
    for (const s of [1, -1]) run([[s * 0.006, -0.036], [s * 0.0065, -0.044], [s * 0.007, my + 0.008], [s * 0.0075, my + 0.002]], 0.0022, 0.85);
    for (const [x, y] of [[0.046, -0.018], [0.052, -0.03], [0.04, -0.036]]) burn([x, y], 0.0022);
    const P = gash([[-0.012, my - 0.038], [0.0, my - 0.041], [0.012, my - 0.038]], 0.0018);
    stitches(P, 4, 0.0045);
    for (let i = 0; i < 3; i++) sc.paint(chain([on([0.03 + i * 0.006, my - 0.07]), on([0.034 + i * 0.006, my - 0.1])], [0.0008, 0.0006]), [0.5, 0.08, 0.07, 0.85]);
  } else if (id === 'saint') {
    // a great hairy mole on the chin, warts beside the nose, a weeping sore
    // at the corner of the blind eye, the lips cracked and crusted
    mole([0.016, my - 0.03], 0.0032, 6);
    wart([-0.016, -0.026], 0.002); wart([0.019, -0.012], 0.0015); wart([-0.044, 0.02], 0.0016);
    sore([0.048, 0.0], 0.0018);
    run([[0.046, -0.004], [0.047, -0.016], [0.046, -0.026]], 0.0009, 0.45);
    for (const s of [1, -1]) sore([s * 0.02, my], 0.0012);
  } else if (id === 'kid') {
    // a face full of acne, a cut through the eyebrow sewn with four
    // stitches, a scab on the lip
    const spots = [[0.02, 0.055], [-0.03, 0.06], [0.038, 0.045], [-0.012, 0.07], [0.046, -0.02], [0.04, -0.034], [0.052, -0.006], [-0.044, -0.024], [-0.05, -0.008], [-0.038, -0.036], [0.012, my - 0.03], [-0.016, my - 0.035], [0.028, my - 0.022], [0.006, 0.04]];
    spots.forEach(([x, y], i) => (i % 3 === 2 ? sore([x, y], 0.0011) : pustule([x, y], 0.0012 + (i % 4) * 0.0003)));
    pocks(0.045, -0.02, 0.012, 0.016, 10, 7); pocks(-0.045, -0.02, 0.012, 0.016, 10, 8);
    const P = gash([[0.026, 0.036], [0.034, 0.03], [0.042, 0.024]], 0.0017);
    stitches(P, 4, 0.0044);
    sc.paint(displace(ellipsoid(on([-0.008, my - 0.006]), [0.0035, 0.0022, 0.003]), rag(1300, 87), 0.001), [0.3, 0.07, 0.05, 0.95]);
  } else if (id === 'masque') {
    // under the mask: burn scars spilling out from its edges, down the jaw,
    // the neck and over the ears (the mask's own break is cut after it)
    const scarC = (x, y, z) => { const k = noise3(x * 500, y * 500, z * 500, 89), k2 = noise3(x * 1500, y * 1500, z * 1500, 91); return mixc(mixc([0.78, 0.58, 0.54], [0.55, 0.22, 0.2], smoothstep(0.45, 0.7, k)), [0.9, 0.8, 0.74], smoothstep(0.6, 0.8, k2) * 0.5); };
    const zone = (x, y, z) => { const n = noise3(x * 60, y * 60, z * 60, 93); return y < my - 0.02 + n * 0.03 && y > my - 0.14 && z > -0.02 + n * 0.04 && Math.abs(x) > 0.01 + n * 0.02; };
    const lumps = (x, y, z) => (noise3(x * 700, y * 700, z * 700, 95) - 0.5) * 2;
    sc.add({ d: (x, y, z) => (zone(x, y, z) ? G(x, y, z) - 0.0006 - Math.max(0, lumps(x, y, z)) * 0.0011 : 1), bound: [0, my - 0.07, 0.02, 0.12] }, { col: scarC, mat: M_SKIN_WET, bone: NK, k: 0.0006 });
    // under the broken piece: the whole cheek burnt to a shine, ridged and
    // tight, the corner of the mouth pulled open by the scar onto two teeth
    const hole = masqueHole(my);
    for (const [bone, up] of [[H, 1], [JW, -1]]) {
      sc.add({ d: (x, y, z) => (z > 0.03 && hole(x, y) < 0.003 && (y - yb(x) - 0.001) * up > 0 ? G(x, y, z) - 0.0005 - Math.max(0, lumps(x, y, z)) * 0.0014 : 1), bound: [-0.034, my + 0.022, 0.06, 0.035] }, { col: scarC, mat: M_SKIN_WET, bone, k: 0.0006 });
    }
    const lip = on([-0.024, my]);
    sc.sub(ellipsoid(lip, [0.007, 0.003, 0.006], rotXYZ(0, 0, -0.35)), { col: [0.32, 0.08, 0.07], mat: M_SKIN_WET, bone: H, k: 0.001 });
    const ex = A.info.earX || 0.095;
    for (const s of [1, -1]) sc.add({ d: (x, y, z) => (s * x > ex - 0.02 && y > -0.03 && y < 0.04 && z > -0.04 && z < 0.03 ? G(x, y, z) - 0.0005 - Math.max(0, lumps(x, y, z)) * 0.0012 : 1), bound: [s * ex, 0.0, 0.0, 0.05] }, { col: scarC, mat: M_SKIN_WET, bone: H, k: 0.0006 });
  }
}

// The Masque's porcelain is broken: a jagged piece gone from the cheek down
// to the corner of the mouth, the burnt face under it showing. Signed
// distance (2D, in the face's x-y) to the hole's edge, < 0 inside.
function masqueHole(my) {
  const cx = -0.034, cy = my + 0.022;
  return (x, y) => {
    const dx = x - cx, dy = (y - cy) * 1.08, a = Math.atan2(dy, dx);
    // a broken edge: big chips and small teeth
    const R = 0.02 + 0.0045 * Math.sin(a * 3 + 1.3) + 0.0028 * Math.sin(a * 7 + 0.4) + 0.0014 * Math.sin(a * 17 + 2.2) - 0.003 * Math.max(0, Math.sin(a - 0.6)) ** 6;
    return Math.hypot(dx, dy) - R;
  };
}

// hair: a sculpted mass over the scalp, with strand grooves along its flow
function sculptHair(sc, spec, lf, A = null) {
  const L = spec.look, st = L.hair && L.hair.style;
  if (!st || st === 'bald') {
    if (spec.id === 'butcher' && !A) {
      // shaved: a grey shadow of stubble and lumps on the skull
      sc.paint({ d: (x, y, z) => (y > 0.0 && z < 0.06 && hashHair(x, y, z) ? -1 : 1), bound: [0, 0.05, 0, 0.12] }, [0.25, 0.2, 0.17, 0.5]);
      sc.add(displace(ellipsoid([0.02, 0.09, -0.02], [0.03, 0.02, 0.03]), (x, y, z) => noise3(x * 90, y * 90, z * 90, 4), 0.003), { col: skinCol(spec), mat: M_SKIN, bone: B.head, k: 0.02 });
    }
    return;
  }
  const hc = hex(L.hair.color);
  const col = A
    ? (x, y, z) => mulc(hc, 0.72 + noise3(Math.atan2(x, z) * 9, y * 25, 0, 41) * 0.5 + noise3(x * 400, y * 60, z * 400, 42) * 0.12)
    : (x, y, z) => mulc(hc, 0.7 + noise3(x * 30, y * 300, z * 30, 41) * 0.6);
  const mat = st === 'slick' ? M_HAIR_SLICK : M_HAIR;
  const thick = st === 'short' ? 0.006 : st === 'slick' ? 0.0055 : st === 'messy' ? 0.011 : 0.009;
  // hairline: above the forehead, round the temples, down behind the ears
  const front = st === 'slick' ? 0.07 : 0.076;
  const rec = (A && L.hair.recede) || 0;
  const line = A
    // the real head: a hairline over the brow, up round the temples and over
    // the ears, down behind them to the nape (or to the shoulders)
    ? (x, y, z) => {
      const ax = Math.abs(x);
      // a man's receding line (THE HOUSE's): the front pushed back off the
      // forehead, the corners over the temples eaten much further back (an
      // M), the forelock left as a blunt peak between them
      const fr = rec ? front - rec * (0.002 + 0.03 * smoothstep(0.008, 0.028, ax) * (1 - smoothstep(0.058, 0.076, ax))) : front;
      const brow = z - fr + Math.max(0, 0.03 - y) * 0.4 - ax * 0.25;
      const ear = smoothstep(-0.045, 0.005, z) * smoothstep(0.045, 0.065, ax);   // over the ear: lift the line
      const low = (st === 'long' ? -0.16 : -0.05) + ear * (st === 'long' ? 0.0 : 0.075) + smoothstep(-0.02, 0.04, z) * (st === 'long' ? 0.0 : 0.03);
      // below the temples the hair keeps behind the cheekbones
      const side = rec
        // cropped close at the sides, nothing in front of the ears but a
        // short, thin sideburn
        ? z + 0.004 - smoothstep(0.012, 0.06, y) * 0.12 - smoothstep(0.03, 0.0, Math.abs(z - 0.0)) * smoothstep(-0.05, -0.02, y) * 0.012
        : z - 0.022 - smoothstep(-0.01, 0.045, y) * 0.12;
      return Math.max(brow, low - y, side);
    }
    : (x, y, z) => Math.max(z - front + Math.max(0, 0.03 - y) * 0.4 - Math.abs(x) * 0.25, (st === 'long' ? -0.16 : -0.045) - y + (z < -0.02 ? -0.03 : 0) + (Math.abs(x) > 0.05 && z > 0.0 ? 0.035 : 0));
  // on the real head the hair thins to nothing at the hairline instead of
  // ending in a ledge
  const shell = A ? (x, y, z) => A.head(x, y, z) - thick * (0.25 + 0.75 * smoothstep(0, 0.014, -line(x, y, z))) : (x, y, z) => ellipsoid([0, 0.034 * lf, -0.01], [0.075 + thick, 0.086 * lf + thick, 0.096 + thick]).d(x, y, z);
  const flow = (x, y, z) => {
    if (st === 'slick') return Math.sin(x * 900) * 0.6;                         // comb lines back
    if (st === 'messy') return (fbm3(x * 60, y * 60, z * 60, 3, 3) - 0.5) * 6;
    const a = Math.atan2(x, z);
    if (A) return Math.sin(a * 150 + y * 110 + noise3(x * 40, y * 40, z * 40, 7) * 3) * 0.35 + (fbm3(x * 70, y * 70, z * 70, 5, 2) - 0.5) * 1.4;
    return Math.sin(a * 60 + y * 80) * 0.5 + (fbm3(x * 50, y * 50, z * 50, 5, 2) - 0.5) * 2;
  };
  sc.add(displace({ d: (x, y, z) => Math.max(shell(x, y, z), line(x, y, z)), bound: [0, 0.02, -0.01, 0.14] }, flow, A ? 0.0009 : 0.0015), { col, mat, bone: B.head, k: 0.006, boneW: 1 });
  const hs = A ? A.info.scale : 1;            // the real heads run a little larger
  if (st === 'bun' || st === 'greybun') {
    sc.add(displace(ellipsoid([0, 0.06 * hs, -0.108 * hs], [0.034, 0.03, 0.026]), (x, y, z) => Math.sin(Math.atan2(y - 0.06, x) * 12 + Math.hypot(x, y - 0.06) * 300) * 0.6, 0.0018), { col, mat, bone: B.head, k: 0.01 });
    // a pin through it
    sc.add(limb([-0.04, 0.075 * hs, -0.1 * hs], [0.04, 0.07 * hs, -0.11 * hs], 0.0016, 0.0016), { col: [0.6, 0.55, 0.45], mat: M_METAL, bone: B.head, k: 0.001 });
  }
  if (st === 'long') {
    // a curtain past the ears onto the shoulders
    const curtain = (x, y, z) => {
      const r = 0.083 * hs + (y < -0.05 ? (-0.05 - y) * 0.25 : 0);
      const d = Math.hypot(x / 1.0, (z + 0.015) / 1.15) - r;
      return Math.max(Math.abs(d) - 0.008, y - 0.02, -0.17 - y, z - 0.03 + Math.max(0, -y) * 0.15);
    };
    if (A) {
      // lank strands, not slats: fine grooves wandering down, thinning ends
      const ends = (x, y, z) => -0.17 - y + noise3(x * 60, 0, z * 60, 4) * 0.025;
      // hanging straight down from the head's own outline at the cheekbones,
      // a little off the skin, behind the face
      const hang = (x, y, z) => {
        const g = A.head(x, Math.max(y, -0.035), z) - 0.004 - Math.max(0, -0.035 - y) * 0.06;
        return Math.max(Math.abs(g - 0.006) - 0.005, y - 0.02, z - 0.018 + Math.max(0, -y) * 0.12);
      };
      sc.add(displace({ d: (x, y, z) => Math.max(hang(x, y, z), ends(x, y, z)), bound: [0, -0.07, -0.02, 0.16] }, (x, y, z) => Math.sin(Math.atan2(x, z) * 170 + noise3(x * 40, y * 12, z * 40, 9) * 7) * 0.5 + (fbm3(x * 90, y * 25, z * 90, 3, 2) - 0.5) * 1.5, 0.0012), { col, mat, bone: B.head, k: 0.008 });
    } else sc.add(displace({ d: curtain, bound: [0, -0.07, -0.02, 0.15] }, (x, y, z) => Math.sin(Math.atan2(x, z) * 70 + noise3(x * 30, y * 30, z * 30, 9) * 4), 0.002), { col, mat, bone: B.head, k: 0.008 });
  }
  if (st === 'messy') for (let i = 0; i < 9; i++) {
    const a = i * 0.7 - 2.6;
    let p = [Math.sin(a) * 0.07, 0.08 + noise3(i, 0, 0, 3) * 0.03, Math.cos(a) * 0.07];
    if (A) {
      // tufts lying on the real scalp, swept back: matted, not spiked
      p = restOn(A.head, p, thick * 0.6);
      const dir = v3.norm([Math.sin(a) * 0.6, 0.35, Math.cos(a) * 0.4 - 0.7]);
      sc.add(limb(p, v3.add(p, v3.mul(dir, 0.02)), 0.007, 0.003), { col, mat, bone: B.head, k: 0.008 });
    } else sc.add(limb(p, v3.add(p, [Math.sin(a) * 0.02, 0.012, Math.cos(a) * 0.02 + 0.01]), 0.006, 0.0015), { col, mat, bone: B.head, k: 0.006 });
  }
  if (st === 'short' || st === 'slick') for (const s of [1, -1]) {
    // sideburns
    // (the real heads' hairline already runs down in front of the ears)
    if (!A) sc.paint(rbox([s * 0.074, -0.01, 0.03], [0.01, 0.02, 0.009], 0.004), [hc[0] * 0.9, hc[1] * 0.9, hc[2] * 0.9, 0.85], { mat });
  }
}

function sculptHat(sc, spec, lf) {
  const h = spec.look.hat;
  if (!h) return;
  const c = hex(h.color);
  const felt = (x, y, z) => mulc(c, 0.85 + fbm3(x * 60, y * 60, z * 60, 13, 3) * 0.3);
  const HB = B.hat;
  if (h.type === 'bowler') {
    sc.add(ellipsoid([0, 0.1 * lf, -0.008], [0.084, 0.07, 0.098]), { col: felt, mat: M_CLOTH, bone: HB, k: 0.004 });
    sc.add({ d: (x, y, z) => Math.max(ellipsoid([0, 0.065 * lf, -0.008], [0.118, 0.06, 0.13]).d(x, y, z), Math.abs(y - (0.064 * lf + (Math.abs(x) > 0.07 ? (Math.abs(x) - 0.07) * 0.6 : 0))) - 0.004), bound: [0, 0.065, 0, 0.14] }, { col: felt, mat: M_CLOTH, bone: HB, k: 0.004 });
    sc.add(torus([0, 0.075 * lf, -0.008], 0.088, 0.006, rotXYZ(0, 0, 0)), { col: mulc(c, 0.5), mat: M_SATIN, bone: HB, k: 0.003 }); // the band
  } else if (h.type === 'wide') {
    // the drifter's battered wide brim: a pinched crown and a drooping brim
    sc.add(displace(ellipsoid([0, 0.11 * lf, -0.01], [0.085, 0.07, 0.098]), (x, y, z) => -Math.max(0, 0.02 - Math.abs(x)) * 60 * smoothstep(0.1, 0.16, y), 0.006), { col: felt, mat: M_CLOTH, bone: HB, k: 0.004 });
    const brim = (x, y, z) => {
      const r = Math.hypot(x, (z + 0.008) * 0.95);
      const droop = r > 0.1 ? (r - 0.1) * (0.25 + 0.2 * Math.sin(Math.atan2(x, z) * 2 + 1)) : 0;
      return Math.max(r - 0.19, Math.abs(y - 0.067 * lf + droop) - 0.0035);
    };
    sc.add(displace({ d: brim, bound: [0, 0.06, 0, 0.2] }, (x, y, z) => noise3(x * 40, 0, z * 40, 2) - 0.5, 0.003), { col: felt, mat: M_CLOTH, bone: HB, k: 0.003 });
    sc.add(torus([0, 0.078 * lf, -0.01], 0.087, 0.006), { col: mulc(c, 0.55), mat: M_LEATHER, bone: HB, k: 0.003 });
  } else if (h.type === 'cap') {
    sc.add(displace(ellipsoid([0, 0.085 * lf, -0.005], [0.083, 0.055, 0.1]), (x, y, z) => Math.sin(Math.atan2(x, z) * 4) * 0.5, 0.002), { col: felt, mat: M_WOOL, bone: HB, k: 0.004 });
    sc.add({ d: (x, y, z) => Math.max(ellipsoid([0, 0.058 * lf, 0.1], [0.075, 0.02, 0.06]).d(x, y, z), Math.abs(y - 0.06 * lf + (z - 0.08) * 0.25) - 0.004, 0.075 - z), bound: [0, 0.06, 0.12, 0.09] }, { col: felt, mat: M_WOOL, bone: HB, k: 0.003 });
    sc.add(ellipsoid([0, 0.138 * lf, -0.005], [0.008, 0.005, 0.008]), { col: mulc(c, 0.7), mat: M_WOOL, bone: HB, k: 0.002 });
  } else if (h.type === 'veil') {
    // a small pillbox with a black silk rose (the net is a separate, sheer mesh)
    sc.add(rbox([0.02, 0.11 * lf, 0.0], [0.05, 0.018, 0.05], 0.012, rotXYZ(0.15, 0, -0.2)), { col: felt, mat: M_SATIN, bone: HB, k: 0.004 });
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9;
      sc.add(ellipsoid([0.06 + Math.cos(a) * 0.006, 0.12 * lf + Math.sin(a) * 0.006, 0.03], [0.008, 0.008, 0.006]), { col: [0.18, 0.02, 0.04], mat: M_SATIN, bone: HB, k: 0.003 });
    }
  }
}

// ---------------------------------------------------------------- hands
// Canonical right hand in hand space: origin at the wrist, +z toward the
// fingertips, +y the back of the hand, +x the thumb side. Bones: 0 hand,
// then thumb1..3, index1..3, middle1..3, ring1..3, pinky1..3.
export const HAND_FINGERS = FINGERS;
export function handGeometry(spec) {
  const id = spec.id;
  const k = id === 'dealer' ? 1.08 : id === 'butcher' ? 1.12 : spec.face.female ? 0.88 : id === 'kid' ? 0.92 : 1;
  const fl = id === 'dealer' ? 1.45 : 1;                 // THE HOUSE: long, many-jointed fingers
  const fat = id === 'butcher' ? 1.3 : id === 'dealer' ? 0.72 : spec.face.female ? 0.85 : 1;
  const palmL = 0.092 * k * (id === 'dealer' ? 1.15 : 1), palmW = 0.083 * k * (id === 'dealer' ? 0.92 : 1);
  const knuck = [
    null,
    [0.029 * k, 0.003, palmL], [0.009 * k, 0.004, palmL + 0.004 * k], [-0.011 * k, 0.003, palmL - 0.001], [-0.029 * k, 0.0, palmL - 0.011 * k],
  ];
  const lens = [[0.033, 0.028, 0.024], [0.043, 0.025, 0.02], [0.048, 0.029, 0.021], [0.045, 0.027, 0.02], [0.034, 0.02, 0.018]].map((a, f) => a.map((v) => v * k * (f === 0 ? Math.pow(fl, 0.35) : fl)));  // the house's long fingers; a thumb only a little long
  const rad = [[0.0116, 0.0108, 0.0096], [0.0093, 0.0086, 0.0076], [0.0097, 0.009, 0.0078], [0.0092, 0.0084, 0.0074], [0.0082, 0.0074, 0.0066]].map((a, f) => a.map((v) => v * k * (f === 0 ? Math.max(fat, 0.9) : fat)));
  // joint positions with a relaxed curl and a slight fan
  const J = [];
  const curl = [0.12, 0.2, 0.18];
  const fan = [0, 0.12, 0.02, -0.07, -0.17];
  for (let f = 1; f <= 4; f++) {
    let p = knuck[f], dir = v3.norm([Math.sin(fan[f]), -0.06, Math.cos(fan[f])]);
    const pts = [p];
    for (let s = 0; s < 3; s++) {
      const a = curl[s] * (s + 1) * 0.55;
      const d = v3.norm([dir[0], dir[1] - Math.sin(a) * 1.0, dir[2]]);
      p = v3.add(p, v3.mul(d, lens[f][s]));
      pts.push(p);
    }
    J[f] = pts;
  }
  // thumb: from the base of the palm, out and forward, rolled palm-down
  {
    // the CMC joint sits low on the heel of the palm, on its palm side; the
    // metacarpal runs forward and a little out along the palm's edge (buried
    // in the thenar), so the thumb proper starts about halfway up the palm.
    // Relaxed, its two phalanges lie alongside the index, a finger's width
    // below and outside it, the tip level with the middle of the index's
    // first phalanx: a thumb, not a sixth finger splayed out from the wrist
    const base = [0.02 * k, -0.011, 0.008 * k];
    const d1 = v3.norm([0.45, -0.12, 0.88]), d2 = v3.norm([0.3, -0.12, 0.95]), d3 = v3.norm([0.05, -0.1, 0.99]);
    const p1 = v3.add(base, v3.mul(d1, 0.044 * k)), p2 = v3.add(p1, v3.mul(d2, lens[0][0])), p3 = v3.add(p2, v3.mul(d3, lens[0][1]));
    J[0] = [base, p1, p2, p3];
  }
  return { k, fl, fat, palmL, palmW, J, lens, rad };
}

function sculptHand(spec) {
  const sc = new Sculpt({ wSigma: 0.0028, cSigma: 0.0006 });
  const id = spec.id, f = spec.face;
  const G = handGeometry(spec);
  const { k, palmL, palmW, J, rad } = G;
  const glove = id === 'masque' ? [0.86, 0.84, 0.8] : id === 'widow' ? [0.05, 0.04, 0.05] : null;
  const skin = glove ? () => glove : skinCol(spec, { dirty: id === 'drifter' || id === 'kid' ? 0.6 : id === 'butcher' ? 0.3 : 0 });
  const mat = glove ? (id === 'widow' ? M_SATIN : M_CLOTH) : M_SKIN;
  const S = (bone, o = {}) => ({ col: skin, mat, bone, ...o });
  // palm: a broad slab, domed on the back, with the pads underneath
  const palm = rbox([0, -0.001, palmL * 0.5], [palmW * 0.5, 0.0125 * G.fat, palmL * 0.5], 0.011);
  sc.add(palm, S(0, { k: 0.006 }));
  sc.add(ellipsoid([0, 0.003, palmL * 0.55], [palmW * 0.48, 0.012 * G.fat, palmL * 0.45]), S(0, { k: 0.01 }));
  // thenar (thumb muscle) and hypothenar
  {
    // the thenar: the fleshy mound over the thumb's metacarpal, from the heel
    // of the palm to the thumb's root, its inner edge blending into the palm
    const T0 = J[0][0], T1 = J[0][1];
    const c = v3.add(v3.lerp(T0, T1, 0.48), [-0.006 * k, 0.001, 0]);
    sc.add(ellipsoid(c, [0.017 * k * G.fat, 0.0125 * G.fat, 0.029 * k], frameAlong(v3.norm(v3.sub(T1, T0)), [0, 1, 0])), S(1, { k: 0.011, boneW: 0.7 }));
  }
  sc.add(ellipsoid([-0.028 * k, -0.009, 0.04 * k], [0.014 * k, 0.012 * G.fat, 0.035 * k]), S(0, { k: 0.01 }));
  // wrist, flowing into the forearm
  sc.add(flatLimb([0, 0, -0.05], [0, 0, 0.012], 0.024 * k * G.fat, 0.022 * k * G.fat, 1.45, [0, 1, 0]), S(0, { k: 0.012 }));
  sc.add(ellipsoid([-0.025 * k, 0.004, 0.0], [0.006, 0.006, 0.006]), S(0, { k: 0.006 })); // ulnar knob
  // tendons across the back of the hand, standing proud on thin hands
  const ten = id === 'dealer' || id === 'saint' ? 1.6 : id === 'debtor' ? 1.2 : 0.8;
  for (let fi = 1; fi <= 4; fi++) sc.add(limb([J[fi][0][0] * 0.35, 0.0105 * G.fat, 0.012], [J[fi][0][0], 0.011 * G.fat, J[fi][0][2] - 0.008], 0.0022 * ten, 0.0024 * ten), S(0, { k: 0.004 }));
  // veins (old, starved and the dealer)
  if (ten > 1) {
    const vein = [[0.012, 0.013, 0.0], [0.006, 0.0135, 0.03], [-0.006, 0.0133, 0.05], [-0.016, 0.0128, 0.07]];
    sc.add(chain(vein, [0.0018, 0.0022, 0.002, 0.0016]), { ...S(0, { k: 0.003 }), col: glove ? skin : (x, y, z) => mixc(skin(x, y, z), [0.34, 0.38, 0.5], 0.4) });
  }
  // fingers: three phalanges each, knuckles, pads, nails
  const nailC = id === 'dealer' ? [0.55, 0.48, 0.26] : id === 'butcher' ? [0.48, 0.32, 0.26] : id === 'widow' ? [0.3, 0.03, 0.05] : [0.78, 0.62, 0.55];
  for (let fi = 0; fi <= 4; fi++) {
    const P = J[fi];
    const segs = fi === 0 ? [[P[1], P[2]], [P[2], P[3]]] : [[P[0], P[1]], [P[1], P[2]], [P[2], P[3]]];
    const bone0 = 1 + fi * 3 + (fi === 0 ? 1 : 0);
    if (fi === 0) {
      // thumb metacarpal, buried in the thenar
      sc.add(limb(P[0], P[1], 0.012 * k * G.fat, 0.0115 * k * G.fat), S(1, { k: 0.01 }));
    }
    // the thumb is turned on its axis: its nail faces out and up, its pad in
    // toward the fingers; the other fingers' nails face straight up
    const up = fi === 0 ? v3.norm([0.78, 0.62, 0]) : [0, 1, 0];
    const at = (p, s) => v3.add(p, v3.mul(up, s));
    segs.forEach(([a, b], si) => {
      const ra = rad[fi][si], rb = rad[fi][Math.min(2, si + 1)] * 0.94;
      const bone = bone0 + si;
      const dir = v3.norm(v3.sub(b, a));
      const side = v3.norm(v3.cross(up, dir));
      const segL = v3.len(v3.sub(b, a));
      sc.add(flatLimb(a, b, ra, rb, 1.12, up), S(bone, { k: 0.0035 }));
      // knuckle on the back of each joint
      const kn = fi === 0 ? 0.72 : 1;   // the thumb's joints are smooth, not knobbed
      sc.add(ellipsoid(at(a, ra * 0.45 * kn), [ra * 0.85 * kn, ra * 0.62 * kn, ra * 0.7], frameAlong(dir, up)), S(bone, { k: fi === 0 ? 0.005 : 0.003, boneW: 0.6 }));
      // the pad underneath (the thumb's are fuller)
      const padK = fi === 0 ? 1.12 : 1;
      sc.add(ellipsoid(at(v3.lerp(a, b, 0.55), -ra * 0.35 * padK), [ra * 0.92 * padK, ra * 0.62 * padK, segL * 0.42], frameAlong(dir, up)), S(bone, { k: 0.003 }));
      // crease lines at the joints (palm side)
      sc.paint(limb(v3.add(at(a, -ra * 0.75), v3.mul(side, -ra)), v3.add(at(a, -ra * 0.75), v3.mul(side, ra)), 0.0007, 0.0007), [skin(0, 0, 0)[0] * 0.6, skin(0, 0, 0)[1] * 0.45, skin(0, 0, 0)[2] * 0.42, 0.7]);
      if (si === segs.length - 1) {
        // fingertip and nail: a raised plate on the back of the last phalanx;
        // the thumb's tip is broad and its nail wide and short
        sc.add(ellipsoid(b, fi === 0 ? [rb * 0.96, rb * 0.76, rb * 0.95] : [rb * 0.95, rb * 0.82, rb * 0.95], frameAlong(dir, up)), S(bone, { k: 0.003 }));
        const nl = fi === 0 ? 0.36 : id === 'dealer' ? 0.6 : 0.42;
        const nc = at(v3.lerp(a, b, fi === 0 ? 0.66 : 0.62), rb * 0.62);
        if (!glove) {
          sc.add(ellipsoid(v3.add(nc, v3.mul(dir, id === 'dealer' && fi > 0 ? 0.006 : 0)), [rb * (fi === 0 ? 0.86 : 0.78), rb * 0.25, segL * nl], frameAlong(dir, up)), { col: nailC, mat: M_NAIL, bone, k: 0.0012 });
          if (id === 'debtor' || id === 'kid') sc.paint(ellipsoid(at(b, rb * 0.5), [rb, rb * 0.6, rb * 0.5]), [0.15, 0.1, 0.07, 0.8]);
          if (id === 'dealer') {
            // THE HOUSE: the nails grown on past the fingertips into thick,
            // ridged, yellow-brown claws, curving down a little; the
            // fingertips under them blackened and dead
            const len = fi === 0 ? 0.014 : 0.022;
            const c0 = at(v3.lerp(a, b, 0.7), rb * 0.6), c1 = v3.add(at(b, rb * 0.3), v3.mul(dir, len * 0.5)), c2 = v3.add(at(b, -rb * 0.35), v3.mul(dir, len));
            sc.add(displace(chain([c0, c1, c2], [rb * 0.6, rb * 0.42, 0.0008]), (x, y, z) => Math.sin((x + y + z) * 2600), 0.00025), { col: (x, y, z) => mixc([0.5, 0.42, 0.2], [0.16, 0.1, 0.05], smoothstep(0.3, 1, v3.len(v3.sub([x, y, z], c0)) / (len * 1.1))), mat: M_NAIL, bone, k: 0.0012 });
            sc.paint(ellipsoid(b, [rb * 1.5, rb * 1.4, rb * 1.9]), (x, y, z) => [0.13, 0.07, 0.06, 0.8 * smoothstep(rb * 2.2, rb * 0.6, v3.len(v3.sub([x, y, z], b)))]);
          }
        }
      }
    });
    if (fi === 0) {
      // the web between thumb and index: a soft fold of skin from the thumb's
      // first joint back to the index metacarpal, so the thumb grows out of
      // the hand instead of being stuck on its side
      const web = v3.lerp(P[1], [J[1][0][0] * 0.85, -0.002, J[1][0][2] * 0.55], 0.5);
      sc.add(ellipsoid(web, [0.012 * k, 0.0075 * G.fat, 0.02 * k], frameAlong(v3.norm(v3.sub(P[1], [J[1][0][0], 0, J[1][0][2] * 0.55])), [0, 1, 0])), S(1, { k: 0.009, boneW: 0.55 }));
    }
  }
  // marks: the butcher's scars, the gent's ring, the dealer's ring
  if (id === 'gent') sc.add(torus(v3.lerp(J[4][0], J[4][1], 0.45), rad[4][0] * 1.05, 0.0018, frameAlong(v3.sub(J[4][1], J[4][0]), [0, 1, 0]).length ? mmul3(rotXYZ(Math.PI / 2, 0, 0), frameAlong(v3.sub(J[4][1], J[4][0]), [0, 1, 0])) : null), { col: [0.75, 0.58, 0.25], mat: M_METAL, bone: 1 + 4 * 3, k: 0.001 });
  if (id === 'dealer') sc.add(torus(v3.lerp(J[3][0], J[3][1], 0.5), rad[3][0] * 1.05, 0.002, mmul3(rotXYZ(Math.PI / 2, 0, 0), frameAlong(v3.sub(J[3][1], J[3][0]), [0, 1, 0]))), { col: [0.4, 0.06, 0.06], mat: M_METAL, bone: 1 + 3 * 3, k: 0.001 });
  if (id === 'butcher') {
    sc.sub(limb([0.03, 0.013, 0.02], [-0.015, 0.0125, 0.06], 0.0012, 0.0012), { col: [0.6, 0.3, 0.28], mat: M_SKIN, bone: 0, k: 0.002 });
    bloodPaint(sc, spec.seed + 9, { c: [0, 0.01, 0.06], r: [0.04, 0.01, 0.05] }, 0.5);
  }
  return { sc, G };
}

// ---------------------------------------------------------------- eyes, teeth
// an eyeball with a cornea bulge; colour: sclera with veins, iris, pupil
function sculptEye(spec, side) {
  const sc = new Sculpt({ wSigma: 0.01, cSigma: 0.0004 });
  const f = spec.face;
  const r = 0.0122 * (f.bigEyes ? 1.06 : 1);
  const iris = spec.id === 'dealer' ? [0.55, 0.42, 0.12] : spec.id === 'drifter' ? [0.38, 0.45, 0.42] : spec.id === 'kid' ? [0.42, 0.3, 0.16] : spec.id === 'gent' ? [0.32, 0.38, 0.48] : [0.26, 0.18, 0.12];
  const milky = f.cataract && side > 0;
  const col = (x, y, z) => {
    const rr = Math.hypot(x, y);
    if (z > 0) {
      if (rr < 0.0026 * (spec.id === 'dealer' ? 0.55 : 1)) return milky ? [0.72, 0.74, 0.72] : [0.01, 0.01, 0.01];
      if (rr < 0.0058) {
        const a = Math.atan2(y, x);
        const fib = 0.75 + 0.35 * noise3(Math.cos(a) * 9, Math.sin(a) * 9, rr * 900, 3);
        const c = mulc(iris, fib * (rr > 0.005 ? 0.55 : 1));
        return milky ? mixc(c, [0.78, 0.8, 0.78], 0.85) : c;
      }
    }
    // sclera: yellowed, bloodshot toward the edges
    const vein = Math.abs(noise3(x * 600, y * 600, z * 600, 9) - 0.5) < 0.04 && z < 0.009 ? 1 : 0;
    const base = spec.id === 'dealer' ? [0.74, 0.62, 0.36] : spec.face.age > 0.8 ? [0.78, 0.7, 0.52] : spec.id === 'kid' ? [0.86, 0.82, 0.74] : [0.82, 0.76, 0.62];
    // the house's are shot through; the players' red-veined and yellowed
    // (the debtor's beaten eye filled with blood, the drifter's raw)
    const shot = spec.id === 'dealer' ? 0.07 : spec.id === 'drifter' || spec.id === 'butcher' ? 0.05 : 0.035;
    const dv = Math.abs(noise3(x * 420, y * 420, z * 420, 13) - 0.5) < shot ? 1 : 0;
    const bleed = spec.id === 'debtor' && side < 0 ? smoothstep(0.004, 0.0075, Math.hypot(x + 0.004, y - 0.002)) * (noise3(x * 300, y * 300, z * 300, 19) > 0.35 ? 1 : 0.6) : 0;
    const rim = smoothstep(0.006, 0.0115, rr) * (spec.id === 'dealer' ? 0.45 : 0.28);
    return mixc(base, [0.6, 0.08, 0.07], Math.min(1, vein * 0.7 + dv * 0.75 + rim + bleed * 0.9));
  };
  sc.add(ellipsoid([0, 0, 0], [r, r, r]), { col, mat: M_EYE, bone: side > 0 ? B.eyeL : B.eyeR, k: 0 });
  sc.add(ellipsoid([0, 0, r * 0.55], [r * 0.52, r * 0.52, r * 0.5]), { col, mat: M_EYE, bone: side > 0 ? B.eyeL : B.eyeR, k: 0.002 });
  return { sc, r };
}
// eyelids: a skin shell over the upper half of the eyeball that rotates down
function sculptLid(spec, r, upper, side) {
  const sc = new Sculpt({ wSigma: 0.01, cSigma: 0.0006 });
  const skin = skinCol(spec);
  const ro = r + 0.0017, th = 0.0011;
  // open: the upper lid covers the eyeball above yEdge, the lower lid below
  const yEdge = upper ? r * (spec.face.sockets > 1.2 ? 0.22 : 0.36) : -r * (spec.id === 'dealer' ? 0.8 : 0.62);
  const d = (x, y, z) => {
    const shell = Math.abs(Math.hypot(x, y, z) - ro) - th;
    const edge = upper ? yEdge - y : y - yEdge;
    return Math.max(shell, edge, -z - r * 0.15);
  };
  const lashC = spec.face.female ? [0.03, 0.02, 0.02] : mulc(hex(spec.look.hair.color), 0.45);
  const bone = upper ? (side > 0 ? B.lidL : B.lidR) : (side > 0 ? B.lidLoL : B.lidLoR);
  sc.add({ d, bound: [0, 0, 0, ro + 0.003] }, { col: (x, y, z) => (upper && y < yEdge + 0.0011 ? lashC : mulc(skin(x, y, z), 0.9)), mat: M_SKIN, bone, k: 0 });
  // the thickened rim of the lid
  const rimY = yEdge, rimR = Math.sqrt(Math.max(0, ro * ro - rimY * rimY));
  sc.add(torus([0, rimY, 0], rimR, th * (spec.id === 'dealer' && !upper ? 1.7 : 1.25)), { col: upper ? lashC : spec.id === 'dealer' ? [0.66, 0.12, 0.12] : mulc(skin(0, 0, 0), 0.8), mat: spec.id === 'dealer' && !upper ? M_SKIN_WET : M_SKIN, bone, k: th, op: 'add' });
  sc.inter({ d: (x, y, z) => -z - r * 0.15, bound: [0, 0, 0, 1e9] }, { k: 0 });
  return sc;
}
// a row of teeth along an arch; style per character
// what is left of each player's teeth: gone (u/l, by index across the arch,
// 0-11, the front pair 5 and 6), or only these kept (keepU/keepL), broken
// to stumps (bu/bl), how many rotten (rot, 0-1), how crooked, and the
// socket that is still bleeding
const RUIN_TEETH = {
  widow: { u: [2, 9], l: [10], rot: 0.35, lip: 1 },
  butcher: { u: [3, 4, 8], l: [6, 7], bu: [5], rot: 0.5, crooked: 1.6 },
  gent: { u: [9], l: [2, 8], rot: 0.45 },
  drifter: { u: [2, 5, 7, 8, 10], l: [1, 4, 9], bu: [6], bl: [5], rot: 0.6, crooked: 1.8 },
  debtor: { u: [5], l: [4, 8], bu: [6], rot: 0.4, fresh: 5, crooked: 1.3 },
  saint: { keepU: [1, 4, 8], keepL: [3, 6, 10], rot: 0.8, crooked: 2.2 },
  kid: { u: [2], bu: [6], rot: 0.15 },
  masque: { u: [4, 7], l: [6], rot: 0.5 },
};
function sculptTeeth(spec, upper, my) {
  const sc = new Sculpt({ wSigma: 0.01, cSigma: 0.0005 });
  const id = spec.id;
  const grin = !!spec.face.grin;
  const n = id === 'dealer' ? 30 : grin ? 22 : 12;
  const W = grin ? 0.05 : 0.021;
  // the real head's incisors set the arch's front
  const A = ANAT[id];
  const front = A ? A.info.teethZ - 0.003 : 0.087;
  const bone = upper ? B.head : B.jaw;
  const toothCol = id === 'dealer' ? [0.82, 0.72, 0.45] : id === 'butcher' ? [0.66, 0.56, 0.38] : id === 'debtor' || id === 'drifter' ? [0.7, 0.6, 0.4] : id === 'saint' ? [0.62, 0.5, 0.3] : id === 'kid' ? [0.84, 0.78, 0.62] : [0.8, 0.72, 0.54];
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n * 2 - 1;
    const x = u * W;
    const arcZ = (grin ? 0.072 : front) - u * u * (grin ? 0.03 : 0.022);
    const yTop = grin ? my + 0.006 + u * u * 0.024 : my;
    const yBot = grin ? yTop - 0.016 * (1 - u ** 4) : my;
    const yy = upper ? (grin ? yTop - 0.0015 : my + 0.0035) : (grin ? yBot + 0.0015 : my - 0.0035);
    const len = (id === 'dealer' ? 0.0092 : grin ? 0.0075 : 0.0052) * (0.75 + noise3(i * 3.3, upper ? 1 : 2, 0, 5) * 0.5) * (1 - Math.abs(u) * 0.25);
    const w = (2 * W / n) * 0.45;
    let c = mulc(toothCol, 0.85 + noise3(i, upper ? 7 : 9, 0, 3) * 0.25);
    const R = RUIN_TEETH[id] || {};
    const gone = upper ? R.u : R.l;
    const keep = upper ? R.keepU : R.keepL;
    const missing = (gone && gone.includes(i)) || (keep && !keep.includes(i)) || (grin && (i === 5 || i === 17) && upper);
    if (missing) {
      // the empty socket: a dark pit in the gum, raw where it is fresh
      const gy = upper ? (grin ? yTop + 0.0005 : my + 0.0062) : (grin ? yBot - 0.0005 : my - 0.0062);
      sc.add(ellipsoid([x, gy, arcZ - 0.001], [w * 0.9, 0.0022, 0.0022]), { col: R.fresh === i && upper ? [0.42, 0.02, 0.02] : [0.16, 0.03, 0.03], mat: M_INSIDE, bone, k: 0.0006 });
      continue;
    }
    if (id === 'dealer' && upper && i === 13) c = [0.85, 0.65, 0.2];  // the gold tooth
    if (id === 'gent' && upper && i === 3) c = [0.82, 0.62, 0.22];
    // rotten: brown to black, worst at the root
    const rotten = (R.rot || 0) > 0 && noise3(i * 2.3, upper ? 11 : 13, 0, 15) < R.rot;
    if (rotten) c = mulc(mixc(c, [0.3, 0.2, 0.1], 0.6), 0.55 + noise3(i, 3, upper ? 5 : 6, 17) * 0.3);
    if (R.lip && upper && i >= 4 && i <= 7) c = mixc(c, [0.55, 0.08, 0.1], 0.35);   // the widow's lipstick on her teeth
    const broken = (upper ? R.bu : R.bl) || [];
    const tilt = (noise3(i * 1.7, upper ? 3 : 4, 1, 8) - 0.5) * 0.4 * (R.crooked || 1);
    const tip = upper ? yy - len * (broken.includes(i) ? 0.45 : 1) : yy + len * (broken.includes(i) ? 0.45 : 1);
    // (the house's: filed to needles, crowded, crooked)
    sc.add(limb([x, yy, arcZ], [x + tilt * (id === 'dealer' ? 0.006 : 0.003), tip, arcZ + 0.0008], w * (id === 'dealer' ? 1.1 : 1), w * (id === 'dealer' ? 0.22 : grin ? 0.55 : 0.8)), { col: c, mat: M_TEETH, bone, k: 0.0006 });
  }
  // gums
  const gumCol = id === 'dealer' ? [0.2, 0.04, 0.05] : [0.42, 0.14, 0.14];
  if (grin) {
    // along the arch at the roots, behind the lips, so no end of it pokes
    // out through the cheeks
    const pts = [];
    for (let i = 0; i <= 8; i++) {
      const u = (i / 8 * 2 - 1) * 0.9;
      const yTop = my + 0.006 + u * u * 0.024, yBot = yTop - 0.016 * (1 - u ** 4);
      pts.push([u * W, upper ? yTop + 0.001 : yBot - 0.001, 0.072 - u * u * 0.03 - 0.004]);
    }
    sc.add(chain(pts, pts.map(() => 0.003)), { col: gumCol, mat: M_INSIDE, bone, k: 0.003 });
  } else {
    const gy = upper ? my + 0.0075 : my - 0.0075, gz = front - 0.017;
    sc.add(limb([-W * 0.95, gy, gz], [W * 0.95, gy, gz], 0.004, 0.004), { col: gumCol, mat: M_INSIDE, bone, k: 0.003 });
  }
  return sc;
}

// ---------------------------------------------------------------- transforms
function xformGeo(g, fn, nfn, flip = false) {
  const n = g.count;
  for (let i = 0; i < n; i++) {
    const p = fn([g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2]]);
    g.pos[i * 3] = p[0]; g.pos[i * 3 + 1] = p[1]; g.pos[i * 3 + 2] = p[2];
    const q = nfn([g.nrm[i * 3], g.nrm[i * 3 + 1], g.nrm[i * 3 + 2]]);
    g.nrm[i * 3] = q[0]; g.nrm[i * 3 + 1] = q[1]; g.nrm[i * 3 + 2] = q[2];
  }
  if (flip) for (let i = 0; i < g.index.length; i += 3) { const t = g.index[i + 1]; g.index[i + 1] = g.index[i + 2]; g.index[i + 2] = t; }
  return g;
}
function cloneGeo(g) {
  return { pos: g.pos.slice(), nrm: g.nrm.slice(), col: g.col.slice(), mat: g.mat.slice(), skin: g.skin.slice(), weight: g.weight.slice(), index: g.index.slice(), count: g.count };
}
export function mergeGeos(list) {
  let n = 0, ni = 0;
  for (const g of list) { n += g.count; ni += g.index.length; }
  const out = { pos: new Float32Array(n * 3), nrm: new Float32Array(n * 3), col: new Float32Array(n * 3), mat: new Float32Array(n * 3), skin: new Uint16Array(n * 4), weight: new Float32Array(n * 4), index: n > 65535 ? new Uint32Array(ni) : new Uint16Array(ni), count: n };
  let o = 0, oi = 0;
  for (const g of list) {
    out.pos.set(g.pos, o * 3); out.nrm.set(g.nrm, o * 3); out.col.set(g.col, o * 3); out.mat.set(g.mat, o * 3);
    out.skin.set(g.skin, o * 4); out.weight.set(g.weight, o * 4);
    for (let i = 0; i < g.index.length; i++) out.index[oi + i] = g.index[i] + o;
    o += g.count; oi += g.index.length;
  }
  return out;
}
// a 3x3 basis (columns x,y,z) and an origin: hand space -> character space
function basisXform(X, Y, Z, O) {
  return {
    p: (p) => [O[0] + X[0] * p[0] + Y[0] * p[1] + Z[0] * p[2], O[1] + X[1] * p[0] + Y[1] * p[1] + Z[1] * p[2], O[2] + X[2] * p[0] + Y[2] * p[1] + Z[2] * p[2]],
    n: (p) => v3.norm([X[0] * p[0] + Y[0] * p[1] + Z[0] * p[2], X[1] * p[0] + Y[1] * p[1] + Z[1] * p[2], X[2] * p[0] + Y[2] * p[1] + Z[2] * p[2]]),
  };
}
// the hand's frame at the wrist in the bind pose (right hand; left mirrors)
export function handFrame(J, side) {
  const W = J['hand' + side], E = J['farm' + side];
  const Z = v3.norm(v3.sub(W, E));
  const Zf = v3.norm([Z[0], 0, Z[2]]);           // palm flat on the felt
  const Y = [0, 1, 0];
  // X = Y x Z: for the right hand the thumb side points to the midline; the
  // left hand is the mirrored geometry placed with the same basis
  const X = [Zf[2], 0, -Zf[0]];
  return { X, Y, Z: Zf, O: W };
}

// ---------------------------------------------------------------- build
// Yields while it works; returns { geo, transparent, J, hand } in character space.
export const PROF = {};
const _pt = (k, t0) => { PROF[k] = (PROF[k] || 0) + performance.now() - t0; };
export function* buildCharacter(id, look, q = 1, keepParts = false) {
  const spec = makeSpec(id, look);
  let t0 = performance.now();
  const J = joints(spec);
  const res = q; // mesh coarseness: 1 = full detail, >1 for the far seats
  // body
  const body = sculptBody(spec, J);
  sculptNeckwear(body, spec);
  settleDetails(body, ANAT[id], J);
  const gBody = yield* meshSculpt(body, [-0.42, 0.0, -0.3], [0.42, 1.24, 0.72], 0.0085 * res);
  _pt('body', t0); t0 = performance.now();
  // head (in head space, moved to its place)
  const head = sculptHead(spec);
  const gHead = yield* meshSculpt(head, [-0.13, -0.24, -0.13], [0.13, 0.2, 0.15], 0.0029 * res);
  _pt('head', t0); t0 = performance.now();
  const HC = J.headC;
  xformGeo(gHead, (p) => [p[0] + HC[0], p[1] + HC[1], p[2] + HC[2]], (n) => n);
  if (spec.look.hat && spec.look.hat.type === 'wide') {
    // (the brim is wider than the head box; the sculpt keeps it inside 0.2 m)
  }
  // teeth
  const my = ANAT[id] ? ANAT[id].info.biteY : -0.056 * (spec.face.longFace || 1);
  const gTU = yield* meshSculpt(sculptTeeth(spec, true, my), [-0.065, my - 0.03, 0.02], [0.065, my + 0.045, 0.11], 0.0014 * res);
  const gTL = yield* meshSculpt(sculptTeeth(spec, false, my), [-0.065, my - 0.035, 0.02], [0.065, my + 0.03, 0.11], 0.0014 * res);
  for (const g of [gTU, gTL]) xformGeo(g, (p) => [p[0] + HC[0], p[1] + HC[1], p[2] + HC[2]], (n) => n);
  _pt('teeth', t0); t0 = performance.now();
  // eyes and lids, in the sockets
  const parts = [gBody, gHead, gTU, gTL];
  const names = ['body', 'head', 'teethU', 'teethL'];
  const eyeC = {};
  for (const s of [1, -1]) {
    const { sc, r } = sculptEye(spec, s);
    const ge = yield* meshSculpt(sc, [-0.016, -0.016, -0.016], [0.016, 0.016, 0.02], 0.0009 * Math.min(res, 1.25));
    const deep = (spec.face.sockets || 1) - 1;
    const c = [HC[0] + s * 0.032, HC[1] + 0.008, HC[2] + 0.0715 - deep * 0.006];
    eyeC[s > 0 ? 'L' : 'R'] = c;
    xformGeo(ge, (p) => v3.add(p, c), (n) => n);
    parts.push(ge); names.push('eye' + (s > 0 ? 'L' : 'R'));
    if (!spec.face.mask || true) {
      for (const up of [true, false]) {
        const gl = yield* meshSculpt(sculptLid(spec, r, up, s), [-0.017, -0.017, -0.017], [0.017, 0.017, 0.017], 0.001 * Math.min(res, 1.25));
        xformGeo(gl, (p) => v3.add(p, c), (n) => n);
        parts.push(gl); names.push((up ? 'lidU' : 'lidD') + (s > 0 ? 'L' : 'R'));
      }
    }
  }
  _pt('eyes', t0); t0 = performance.now();
  // hands: sculpt the right once, mirror it for the left
  const { sc: hs, G } = sculptHand(spec);
  // the box reaches well past the thumb's side (+x): a thumb cut off by the
  // box's wall turns into a flat, needle-pointed blade
  const gHand = yield* meshSculpt(hs, [-0.075, -0.05, -0.06], [0.075 + 0.045 * G.k, 0.035, 0.24 * (id === 'dealer' ? 1.25 : 1)], 0.0019 * res);
  for (const side of ['R', 'L']) {
    const g = cloneGeo(gHand);
    // remap canonical bones to this side's skeleton
    const map = [B['hand' + side]];
    for (const f of FINGERS) for (let k2 = 1; k2 <= 3; k2++) map.push(B[f + k2 + side]);
    for (let i = 0; i < g.skin.length; i++) g.skin[i] = map[g.skin[i]] ?? B['hand' + side];
    const fr = handFrame(J, side);
    if (side === 'L') {
      // mirror in hand space first (thumb to -x), then place
      xformGeo(g, (p) => [-p[0], p[1], p[2]], (n) => [-n[0], n[1], n[2]], true);
      const t = basisXform(fr.X, fr.Y, fr.Z, fr.O);
      xformGeo(g, t.p, t.n);
    } else {
      const t = basisXform(fr.X, fr.Y, fr.Z, fr.O);
      xformGeo(g, t.p, t.n);
    }
    parts.push(g); names.push('hand' + side);
  }
  _pt('hands', t0); t0 = performance.now();
  const geo = mergeGeos(parts);
  // the sheer things: the widow's net veil, the gent's monocle glass
  const trans = [];
  if (spec.look.hat && spec.look.hat.type === 'veil') {
    const sv = new Sculpt({ wSigma: 0.01, cSigma: 0.001 });
    const veil = (x, y, z) => Math.max(Math.abs(ellipsoid([0, 0.0, 0.02], [0.092, 0.115, 0.098]).d(x, y, z)) - 0.0012, -0.02 - y + Math.max(0, -z) * 0.5, z < -0.03 ? 1 : -1);
    sv.add({ d: veil, bound: [0, 0.03, 0.03, 0.15] }, { col: (x, y, z) => (Math.sin(x * 1600) * Math.sin(y * 1600) > 0.6 ? [0.0, 0.0, 0.0] : [0.03, 0.02, 0.03]), mat: [0.9, 0, 0], bone: B.hat, k: 0 });
    const gv = yield* meshSculpt(sv, [-0.11, -0.04, -0.04], [0.11, 0.13, 0.13], 0.002 * res);
    xformGeo(gv, (p) => v3.add(p, HC), (n) => n);
    trans.push({ geo: gv, opacity: 0.55, kind: 'veil' });
  }
  if (spec.look.face && spec.look.face.monocle) {
    const sm = new Sculpt({ wSigma: 0.01, cSigma: 0.001 });
    const c = [-0.032, 0.008, 0.094];
    sm.add(torus(c, 0.0145, 0.0018, rotXYZ(Math.PI / 2, 0, 0)), { col: [0.78, 0.6, 0.26], mat: M_METAL, bone: B.head, k: 0 });
    const gm = yield* meshSculpt(sm, [-0.055, -0.016, 0.08], [-0.009, 0.032, 0.11], 0.0007);
    xformGeo(gm, (p) => v3.add(p, HC), (n) => n);
    geo.extra = gm;
    // the chain to the lapel is drawn as part of the body pass
  }
  return { geo, trans, J, spec, eyeC, hand: G, monocle: geo.extra || null, parts: keepParts ? parts.map((g, i) => ({ name: names[i], geo: g })) : null };
}
