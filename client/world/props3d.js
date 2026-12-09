// Sculpted (SDF) props, meshed to polygons like the cast: the tufted
// leather chairs, the sheet thrown over the settled, the deer skull, the
// weeping saint on the shrine, the revolver on the felt, and what floats in
// the specimen jar. Pure data + maths (runs in the build workers).
import {
  Sculpt, ellipsoid, limb, flatLimb, rbox, torus, chain, displace, rotXYZ, fbm3, noise3, smoothstep, clamp, mix,
} from './sculpt.js';

const hex = (h) => { const n = parseInt(h.slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
const mixc = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const mulc = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const M_LEATHER = [0.5, 0.1, 0], M_WOOD = [0.55, 0.05, 0], M_BONE = [0.7, 0, 0.15], M_METAL = [0.28, 0, 0], M_CLOTH = [0.9, 0.5, 0];
const M_PLASTER = [0.75, 0, 0.05], M_WET = [0.15, 0, 0.5];

// ---------------------------------------------------------------- chair
// A low club chair in oxblood leather, button-tufted back, turned legs.
// Character space: the sitter's hips are over the origin, facing +z.
function chair() {
  const sc = new Sculpt({ wSigma: 0.02, cSigma: 0.002 });
  const LEATHER = hex('#4a1e14'), WOOD = hex('#24140c');
  const leather = (x, y, z) => {
    const n = fbm3(x * 40, y * 40, z * 40, 3);
    const wear = smoothstep(0.55, 0.75, fbm3(x * 9, y * 9, z * 9, 5));
    return mixc(mulc(LEATHER, 0.8 + n * 0.4), hex('#7a4a30'), wear * 0.55);
  };
  // tufting: diamond grid of dimples with creases between
  const tuft = (u, v, su, sv) => {
    const a = (u / su) - Math.floor(u / su) - 0.5, b = (v / sv + ((Math.floor(u / su) & 1) ? 0.5 : 0)) % 1 - 0.5;
    return Math.exp(-(a * a + b * b) * 40);
  };
  const seat = rbox([0, 0.415, 0.0], [0.25, 0.06, 0.25], 0.05);
  sc.add(displace(seat, (x, y, z) => (y > 0.44 ? tuft(x + 1, z + 1, 0.12, 0.12) : 0) + noise3(x * 30, y * 30, z * 30) * 0.2, -0.012), { col: leather, mat: M_LEATHER, k: 0.01 });
  // back, leaning back a touch
  const R = rotXYZ(0.13, 0, 0);
  const back = rbox([0, 0.82, -0.24], [0.255, 0.37, 0.06], 0.06, R);
  sc.add(displace(back, (x, y, z) => (z > -0.22 ? tuft(x + 1, y, 0.11, 0.13) : 0) + noise3(x * 25, y * 25, z * 25) * 0.25, -0.014), { col: leather, mat: M_LEATHER, k: 0.03 });
  // a rolled top
  sc.add(limb([-0.24, 1.17, -0.3], [0.24, 1.17, -0.3], 0.055, 0.055), { col: leather, mat: M_LEATHER, k: 0.03 });
  // buttons in the dimples
  for (let iu = -2; iu <= 2; iu++) for (let iv = 0; iv < 5; iv++) {
    const u = iu * 0.11, v = 0.55 + iv * 0.13 + ((iu & 1) ? 0.065 : 0);
    if (v > 1.1) continue;
    const z = -0.24 + 0.06 + (v - 0.82) * -0.13 - 0.012;
    sc.add(ellipsoid([u, v, z], [0.009, 0.009, 0.006]), { col: hex('#1a0c08'), mat: [0.3, 0, 0], k: 0.002 });
  }
  // brass nail heads along the seat's front edge
  for (let i = -8; i <= 8; i++) sc.add(ellipsoid([i * 0.028, 0.37, 0.252], [0.006, 0.006, 0.004]), { col: hex('#9a7a3a'), mat: M_METAL, k: 0.001 });
  // skirt and turned legs
  sc.add(rbox([0, 0.33, 0.0], [0.255, 0.035, 0.255], 0.01), { col: WOOD, mat: M_WOOD, k: 0.01 });
  for (const [x, z] of [[-0.21, 0.21], [0.21, 0.21], [-0.21, -0.25], [0.21, -0.25]]) {
    sc.add(chain([[x, 0.31, z], [x * 1.02, 0.2, z * 1.02], [x * 1.06, 0.06, z * 1.08], [x * 1.08, 0.0, z * 1.1]], [0.026, 0.02, 0.016, 0.018]), { col: WOOD, mat: M_WOOD, k: 0.01 });
  }
  return { sc, min: [-0.32, -0.01, -0.42], max: [0.32, 1.25, 0.3], h: 0.008 };
}

// ---------------------------------------------------------------- the sheet
// A stained sheet thrown over someone still sitting in their chair.
function sheet() {
  const sc = new Sculpt({ wSigma: 0.02, cSigma: 0.002 });
  const SHEET = hex('#c8c0b0');
  const col = (x, y, z) => {
    let c = mulc(SHEET, 0.82 + fbm3(x * 12, y * 12, z * 12, 3) * 0.3);
    c = mixc(c, hex('#8a7a5a'), smoothstep(0.58, 0.72, fbm3(x * 4, y * 4, z * 4, 9)) * 0.5);
    // blood soaking through at the head and chest
    const b = fbm3(x * 9, y * 9, z * 9, 31) * 0.5 + smoothstep(0.35, 0.0, Math.hypot(x, (y - 1.2) * 0.8, z - 0.06)) * 0.8;
    if (b > 0.55) c = mixc(c, hex('#5a0a08'), smoothstep(0.55, 0.75, b) * 0.9);
    return c;
  };
  const folds = (x, y, z) => Math.sin(Math.atan2(z, x) * 14 + y * 6) * 0.5 + fbm3(x * 6, y * 6, z * 6, 17) - 0.5;
  const parts = [
    ellipsoid([0, 1.27, 0.02], [0.115, 0.135, 0.125]),
    limb([-0.2, 1.06, -0.04], [0.2, 1.06, -0.04], 0.1, 0.1),
    limb([0, 1.0, -0.06], [0, 0.6, 0.0], 0.22, 0.27),
    limb([-0.14, 0.55, 0.08], [-0.15, 0.55, 0.45], 0.12, 0.11),
    limb([0.14, 0.55, 0.08], [0.15, 0.55, 0.45], 0.12, 0.11),
    // forearms under it, out on the felt
    limb([-0.2, 0.86, 0.2], [-0.12, 0.84, 0.5], 0.07, 0.06),
    limb([0.2, 0.86, 0.2], [0.12, 0.84, 0.5], 0.07, 0.06),
    // hanging to the floor in front of the knees and behind the back
    limb([0, 0.5, 0.42], [0, 0.03, 0.5], 0.24, 0.3),
    limb([0, 1.0, -0.18], [0, 0.05, -0.28], 0.2, 0.32),
  ];
  for (const p of parts) sc.add(displace(p, folds, 0.012), { col, mat: M_CLOTH, k: 0.07 });
  return { sc, min: [-0.45, 0, -0.65], max: [0.45, 1.45, 0.85], h: 0.012 };
}

// ---------------------------------------------------------------- deer skull
// Mounted facing +z (out of the wall), antlers branching up and out.
function deerSkull() {
  const sc = new Sculpt({ wSigma: 0.01, cSigma: 0.001 });
  const BONE = hex('#d8ccb4');
  const bone = (x, y, z) => {
    let c = mulc(BONE, 0.75 + fbm3(x * 50, y * 50, z * 50, 3) * 0.35);
    return mixc(c, hex('#6a5a3e'), smoothstep(0.55, 0.75, fbm3(x * 18, y * 18, z * 18, 7)) * 0.6);
  };
  sc.add(ellipsoid([0, 0.04, 0.02], [0.055, 0.05, 0.06]), { col: bone, mat: M_BONE, k: 0.02 });
  sc.add(limb([0, 0.03, 0.05], [0, -0.1, 0.12], 0.04, 0.018), { col: bone, mat: M_BONE, k: 0.03 }); // snout, hanging down
  for (const s of [-1, 1]) {
    sc.sub(ellipsoid([s * 0.04, 0.035, 0.05], [0.02, 0.022, 0.025]), { col: hex('#140c08'), mat: M_BONE, k: 0.008 }); // sockets
    sc.add(ellipsoid([s * 0.05, 0.0, 0.03], [0.022, 0.03, 0.03]), { col: bone, mat: M_BONE, k: 0.015 }); // cheek
    // antlers: a beam with tines
    const base = [s * 0.035, 0.08, 0.0];
    const beam = [base, [s * 0.09, 0.16, -0.02], [s * 0.16, 0.25, 0.0], [s * 0.19, 0.36, 0.03], [s * 0.17, 0.46, 0.04]];
    sc.add(chain(beam, [0.014, 0.012, 0.01, 0.008, 0.004]), { col: (x, y, z) => mixc(hex('#8a7a5a'), hex('#4a3a24'), fbm3(x * 60, y * 60, z * 60)), mat: M_BONE, k: 0.006 });
    for (const [i, dx, dy, dz] of [[1, 0.03, 0.08, 0.05], [2, -0.02, 0.1, 0.06], [3, 0.05, 0.07, 0.02]]) {
      const p = beam[i];
      sc.add(chain([p, [p[0] + s * dx * 0.5, p[1] + dy * 0.6, p[2] + dz], [p[0] + s * dx, p[1] + dy, p[2] + dz * 1.4]], [0.007, 0.005, 0.002]), { col: hex('#7a6a4a'), mat: M_BONE, k: 0.004 });
    }
    sc.add(torus([s * 0.035, 0.08, 0.0], 0.016, 0.006, rotXYZ(0.3, 0, s * 0.5)), { col: bone, mat: M_BONE, k: 0.004 }); // burr
  }
  sc.sub(ellipsoid([0, -0.1, 0.14], [0.012, 0.03, 0.02]), { col: hex('#140c08'), mat: M_BONE, k: 0.005 }); // nasal
  return { sc, min: [-0.24, -0.16, -0.06], max: [0.24, 0.5, 0.2], h: 0.0035 };
}

// ---------------------------------------------------------------- weeping saint
// A plaster saint, veiled, hands pressed together; it weeps red.
function saint() {
  const sc = new Sculpt({ wSigma: 0.01, cSigma: 0.001 });
  const ROBE = hex('#4a5a78'), VEIL = hex('#c8c0b0'), FACE = hex('#d8c4b0');
  const aged = (c) => (x, y, z) => mixc(mulc(c, 0.75 + fbm3(x * 80, y * 80, z * 80, 3) * 0.35), hex('#4a3a2a'), smoothstep(0.5, 0.7, fbm3(x * 30, y * 30, z * 30, 5)) * 0.45);
  sc.add(limb([0, 0.0, 0], [0, 0.15, 0.0], 0.045, 0.03), { col: aged(ROBE), mat: M_PLASTER, k: 0.02 });
  sc.add(ellipsoid([0, 0.005, 0], [0.05, 0.012, 0.045]), { col: aged(hex('#5a4a38')), mat: M_PLASTER, k: 0.01 });
  sc.add(ellipsoid([0, 0.185, 0.004], [0.017, 0.021, 0.019]), { col: aged(FACE), mat: M_PLASTER, k: 0.004 });
  // the veil over head and shoulders
  sc.add(displace(limb([0, 0.2, -0.004], [0, 0.11, -0.01], 0.024, 0.04), (x, y, z) => Math.sin(Math.atan2(z, x) * 9) * 0.5, 0.002), { col: aged(VEIL), mat: M_PLASTER, k: 0.01 });
  sc.sub(ellipsoid([0, 0.18, 0.03], [0.016, 0.026, 0.02]), { col: aged(FACE), mat: M_PLASTER, k: 0.004 });
  // hands at the breast
  sc.add(ellipsoid([0, 0.135, 0.03], [0.01, 0.016, 0.009]), { col: aged(FACE), mat: M_PLASTER, k: 0.008 });
  // red tears from the eyes, and the drips down the robe
  sc.paint({ d: (x, y, z) => Math.max(Math.abs(Math.abs(x) - 0.0065) - 0.0016, y - 0.188, 0.15 - y, -z), bound: [0, 0.17, 0.02, 0.03] }, hex('#7a0a0a'));
  sc.paint(ellipsoid([0.006, 0.188, 0.02], [0.004, 0.003, 0.01]), hex('#200808'));
  sc.paint(ellipsoid([-0.006, 0.188, 0.02], [0.004, 0.003, 0.01]), hex('#200808'));
  return { sc, min: [-0.06, -0.01, -0.06], max: [0.06, 0.23, 0.06], h: 0.0016 };
}

// ---------------------------------------------------------------- revolver
// Lying on the felt: barrel along +x, cylinder, curved grip; y is up.
function revolver() {
  const sc = new Sculpt({ wSigma: 0.01, cSigma: 0.001 });
  const STEEL = (x, y, z) => mixc(hex('#2a2a2e'), hex('#5a4a3a'), smoothstep(0.55, 0.75, fbm3(x * 60, y * 60, z * 60, 3)) * 0.6);
  const GRIP = (x, y, z) => mulc(hex('#4a2a18'), 0.7 + 0.5 * Math.abs(Math.sin((x * 300 + fbm3(x * 50, y * 50, z * 50) * 6))));
  const R = rotXYZ(Math.PI / 2, 0, 0); // lying on its side: the gun's "up" is world -z
  // barrel
  sc.add(limb([0.03, 0.012, 0], [0.17, 0.012, 0], 0.008, 0.0075), { col: STEEL, mat: M_METAL, k: 0.003 });
  sc.add(rbox([0.1, 0.012, -0.008], [0.07, 0.003, 0.003], 0.002), { col: STEEL, mat: M_METAL, k: 0.003 }); // rib
  sc.sub(limb([0.16, 0.012, 0], [0.18, 0.012, 0], 0.0035, 0.0035), { col: hex('#050505'), mat: M_METAL, k: 0.001 });
  // frame and cylinder
  sc.add(rbox([0.01, 0.012, -0.004], [0.035, 0.011, 0.016], 0.004), { col: STEEL, mat: M_METAL, k: 0.004 });
  sc.add(limb([-0.008, 0.012, -0.004], [0.032, 0.012, -0.004], 0.019, 0.019), { col: STEEL, mat: M_METAL, k: 0.003 });
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; sc.sub(limb([-0.008, 0.012 + Math.sin(a) * 0.021, -0.004 + Math.cos(a) * 0.021], [0.032, 0.012 + Math.sin(a) * 0.021, -0.004 + Math.cos(a) * 0.021], 0.005, 0.005), { col: STEEL, mat: M_METAL, k: 0.003 }); }
  // grip, curving down-back, and the hammer
  sc.add(flatLimb([-0.02, 0.012, 0.01], [-0.06, 0.012, 0.075], 0.014, 0.016, 0.7, [0, 1, 0]), { col: GRIP, mat: [0.45, 0, 0], k: 0.008 });
  sc.add(limb([-0.026, 0.012, -0.016], [-0.04, 0.012, -0.026], 0.004, 0.003), { col: STEEL, mat: M_METAL, k: 0.003 });
  // trigger guard and trigger
  sc.add(torus([0.0, 0.012, 0.026], 0.012, 0.0025, rotXYZ(Math.PI / 2, 0, 0)), { col: STEEL, mat: M_METAL, k: 0.002 });
  sc.add(limb([0.0, 0.012, 0.014], [-0.004, 0.012, 0.028], 0.0025, 0.002), { col: STEEL, mat: M_METAL, k: 0.002 });
  void R;
  return { sc, min: [-0.09, -0.012, -0.04], max: [0.19, 0.036, 0.1], h: 0.0014 };
}

// ---------------------------------------------------------------- jar
// Three eyes and a finger in cloudy brine.
function jarThings() {
  const sc = new Sculpt({ wSigma: 0.01, cSigma: 0.001 });
  const eye = (c, ir) => {
    const col = (x, y, z) => {
      const d = [x - c[0], y - c[1], z - c[2]], l = Math.hypot(...d);
      const k = d[2] / l;
      if (k > 0.86) return k > 0.95 ? hex('#050505') : hex(ir);
      const vein = Math.abs(noise3(x * 300, y * 300, z * 300) - 0.5) < 0.04;
      return vein ? hex('#8a2020') : hex('#d8d0b8');
    };
    sc.add(ellipsoid(c, [0.017, 0.017, 0.017]), { col, mat: [0.15, 0, 0.4], k: 0.002 });
  };
  eye([-0.02, 0.06, 0.01], '#4a6a3a'); eye([0.022, 0.1, -0.01], '#3a2a1a'); eye([0.0, 0.14, 0.02], '#6a7a8a');
  sc.add(chain([[0.01, 0.03, -0.02], [0.03, 0.08, -0.025], [0.035, 0.12, -0.02]], [0.011, 0.01, 0.009]), { col: hex('#c8b098'), mat: M_WET, k: 0.004 });
  sc.add(ellipsoid([0.0352, 0.125, -0.012], [0.007, 0.005, 0.003]), { col: hex('#b89a88'), mat: [0.3, 0, 0.3], k: 0.002 });
  return { sc, min: [-0.05, 0.02, -0.05], max: [0.06, 0.17, 0.05], h: 0.0018 };
}


// ---------------------------------------------------------------- THE CHAMBER
// The revolver again, in its working parts, so the cylinder can swing out,
// turn and take rounds, and the hammer can go back. The same gun as
// revolver() (barrel +x, the gun's "up" is -z, its width is y, centre plane
// y = 0.012), the grip exactly where it was so every hand that held the old
// one holds this one the same way.
const GUN_YC = 0.012;
// a capped cylinder along an axis ('x' | 'y' | 'z'), radius r, half-length h,
// edges rounded by rad
function cyl(c, r, h, rad = 0.001, axis = 'y') {
  const d = (x, y, z) => {
    const px = x - c[0], py = y - c[1], pz = z - c[2];
    let a, b;
    if (axis === 'x') { a = Math.hypot(py, pz); b = Math.abs(px); }
    else if (axis === 'z') { a = Math.hypot(px, py); b = Math.abs(pz); }
    else { a = Math.hypot(px, pz); b = Math.abs(py); }
    const qa = a - r + rad, qb = b - h + rad;
    return Math.hypot(Math.max(qa, 0), Math.max(qb, 0)) + Math.min(Math.max(qa, qb), 0) - rad;
  };
  return { d, bound: [c[0], c[1], c[2], Math.hypot(r, h)] };
}
const STEEL_C = (x, y, z) => mixc(hex('#26262a'), hex('#4e4236'), smoothstep(0.55, 0.78, fbm3(x * 60, y * 60, z * 60, 3)) * 0.6);
const BLUED_C = (x, y, z) => mixc(hex('#1c1e24'), hex('#3a3c44'), smoothstep(0.45, 0.8, fbm3(x * 90, y * 90, z * 90, 5)) * 0.7);
const BRASS_C = (x, y, z) => mixc(hex('#8a6a2a'), hex('#c8a24a'), 0.35 + 0.4 * fbm3(x * 70, y * 70, z * 70, 2));
const DARKWOOD = (x, y, z) => {
  const g = Math.abs(Math.sin(x * 260 + fbm3(x * 9, y * 30, z * 30, 4) * 9));
  return mulc(hex('#3a1c10'), 0.62 + g * 0.3 + fbm3(x * 40, y * 40, z * 40, 6) * 0.2);
};
const M_BRASS = [0.3, 0.75, 0];

function chamberFrame() {
  const sc = new Sculpt({ wSigma: 0.01, cSigma: 0.001 });
  const yc = GUN_YC, S = { col: STEEL_C, mat: M_METAL, k: 0.0015 };
  const GRIP = (x, y, z) => mulc(hex('#4a2a18'), 0.7 + 0.5 * Math.abs(Math.sin((x * 300 + fbm3(x * 50, y * 50, z * 50) * 6))));
  // the barrel, its rib and sight, and the shroud under it for the ejector rod
  sc.add(limb([0.044, yc, 0], [0.172, yc, 0], 0.0078, 0.0072), S);
  sc.add(rbox([0.106, yc, -0.0085], [0.066, 0.0024, 0.0024], 0.0012), S);
  sc.add(rbox([0.166, yc, -0.0112], [0.004, 0.0012, 0.0032], 0.0008), S);
  sc.add(limb([0.046, yc, 0.0112], [0.114, yc, 0.0102], 0.0046, 0.004), S);
  sc.sub(limb([0.15, yc, 0], [0.19, yc, 0], 0.0034, 0.0034), { col: hex('#050505'), mat: M_METAL, k: 0.0008 });
  // the frame, a window right through it where the cylinder sits
  sc.add(rbox([0.01, yc, 0.011], [0.036, 0.0085, 0.025], 0.004), S);
  sc.sub(rbox([0.0105, yc, 0.0105], [0.0215, 0.02, 0.0205], 0.0015), { col: hex('#141416'), mat: M_METAL, k: 0.0008 });
  // the lug that carries the crane, under the front of the window
  sc.add(rbox([0.04, yc + 0.003, 0.043], [0.0065, 0.0075, 0.009], 0.003), S);
  // a sight groove along the top strap, the slot the hammer rides in
  sc.sub(rbox([-0.004, yc, -0.0145], [0.014, 0.0011, 0.0018], 0.0005), { col: hex('#101012'), mat: M_METAL, k: 0.0005 });
  sc.sub(rbox([-0.025, yc, -0.004], [0.0095, 0.0033, 0.012], 0.001), { col: hex('#101012'), mat: M_METAL, k: 0.0006 });
  // side-plate screws
  for (const [x, z] of [[-0.012, 0.031], [0.03, 0.03], [-0.019, 0.004]]) {
    for (const sy of [-1, 1]) sc.add(ellipsoid([x, yc + sy * 0.0084, z], [0.0018, 0.0008, 0.0018]), { col: hex('#5a5a60'), mat: M_METAL, k: 0.0004 });
  }
  // the grip, raking down and back, with its butt cap
  sc.add(flatLimb([-0.02, yc, 0.01], [-0.06, yc, 0.075], 0.014, 0.016, 0.7, [0, 1, 0]), { col: GRIP, mat: [0.45, 0, 0], k: 0.006 });
  sc.add(ellipsoid([-0.061, yc, 0.083], [0.012, 0.0095, 0.006], rotXYZ(0, -0.55, 0)), S);
  // trigger guard and trigger
  sc.add(torus([0.002, yc, 0.036], 0.011, 0.0022), S);
  sc.add(limb([0.002, yc, 0.031], [-0.003, yc, 0.045], 0.0024, 0.0017), S);
  return { sc, min: [-0.08, -0.004, -0.022], max: [0.192, 0.028, 0.096], h: 0.0011 };
}

// the cylinder alone, centred on its axis (x), 6 bored chambers, fluted
function chamberCylinder() {
  const sc = new Sculpt({ wSigma: 0.008, cSigma: 0.0008 });
  const B = { col: BLUED_C, mat: M_METAL, k: 0.0008 };
  sc.add(limb([-0.05, 0, 0], [0.05, 0, 0], 0.0185, 0.0185), B);
  sc.inter(cyl([0, 0, 0], 0.03, 0.021, 0.0018, 'x'), { k: 0.0006 });
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2, y = Math.sin(a) * 0.011, z = -Math.cos(a) * 0.011;
    sc.sub(limb([-0.04, y, z], [0.04, y, z], 0.0043, 0.0043), { col: hex('#0a0a0c'), mat: M_METAL, k: 0.0006 });
    const b = a + Math.PI / 6, fy = Math.sin(b) * 0.0212, fz = -Math.cos(b) * 0.0212;
    sc.sub(limb([-0.008, fy, fz], [0.013, fy, fz], 0.0036, 0.0036), { col: BLUED_C, mat: M_METAL, k: 0.0012 });
    // the stop notch the bolt drops into
    sc.sub(ellipsoid([-0.0145, Math.sin(a) * 0.0186, -Math.cos(a) * 0.0186], [0.0026, 0.0013, 0.0013]), { col: hex('#141418'), mat: M_METAL, k: 0.0004 });
  }
  // the extractor star on the back face and the centre pin in front
  sc.add(cyl([-0.0212, 0, 0], 0.0062, 0.0009, 0.0004, 'x'), { col: hex('#4a4a50'), mat: M_METAL, k: 0.0004 });
  sc.sub(limb([0.016, 0, 0], [0.03, 0, 0], 0.0018, 0.0018), { col: hex('#060606'), mat: M_METAL, k: 0.0004 });
  return { sc, min: [-0.024, -0.021, -0.021], max: [0.024, 0.021, 0.021], h: 0.0006 };
}

// the hammer, about its pivot (the origin), in the gun's own axes
function chamberHammer() {
  const sc = new Sculpt({ wSigma: 0.006, cSigma: 0.0006 });
  const S = { col: STEEL_C, mat: M_METAL, k: 0.0012 };
  sc.add(cyl([0, 0, 0], 0.0042, 0.0026, 0.0008, 'y'), S);
  sc.add(rbox([-0.002, 0, -0.007], [0.0052, 0.0025, 0.0085], 0.0018, rotXYZ(0, 0.35, 0)), S);
  // the spur, checkered for the thumb
  const knurl = (x, y, z) => mulc(hex('#2a2a2e'), 0.6 + 0.5 * (Math.sin(x * 2200) * Math.sin(z * 2200) > 0 ? 1 : 0));
  sc.add(limb([-0.006, 0, -0.014], [-0.02, 0, -0.03], 0.0034, 0.0026), { col: knurl, mat: M_METAL, k: 0.002 });
  sc.add(limb([0.003, 0, -0.011], [0.009, 0, -0.0085], 0.0015, 0.0011), S); // the firing pin nose
  return { sc, min: [-0.026, -0.0045, -0.036], max: [0.014, 0.0045, 0.008], h: 0.0005 };
}

// the turntable's foot: turned dark wood, brass ring, ratchet teeth, the
// brass column and the hub the boom turns on (the hub's top at y = 0.106)
function turntableBase() {
  const sc = new Sculpt({ wSigma: 0.02, cSigma: 0.002 });
  const W = { col: DARKWOOD, mat: M_WOOD, k: 0.002 }, Br = { col: BRASS_C, mat: M_BRASS, k: 0.0015 };
  sc.add(cyl([0, 0.009, 0], 0.13, 0.009, 0.005), W);
  sc.add(torus([0, 0.0175, 0], 0.121, 0.0032), Br);
  sc.add(cyl([0, 0.025, 0], 0.096, 0.008, 0.004), W);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    sc.add(rbox([Math.cos(a) * 0.086, 0.0345, Math.sin(a) * 0.086], [0.006, 0.0025, 0.0035], 0.001, rotXYZ(0, a, 0)), Br);
  }
  sc.add(cyl([0, 0.062, 0], 0.021, 0.03, 0.003), Br);
  for (const y of [0.04, 0.058, 0.084]) sc.add(torus([0, y, 0], 0.022, 0.0026), Br);
  sc.add(cyl([0, 0.098, 0], 0.03, 0.008, 0.003), Br);
  return { sc, min: [-0.136, -0.001, -0.136], max: [0.136, 0.108, 0.136], h: 0.0024 };
}

// the boom: a wooden arm with brass rails that the carriage slides along,
// a brass collar at the hub and a counterweight on its short tail. Its
// origin is the hub's top; the long arm runs out along +x.
function turntableBoom() {
  const sc = new Sculpt({ wSigma: 0.02, cSigma: 0.002 });
  const W = { col: DARKWOOD, mat: M_WOOD, k: 0.002 }, Br = { col: BRASS_C, mat: M_BRASS, k: 0.0015 };
  sc.add(rbox([0.345, 0.0085, 0], [0.575, 0.0085, 0.024], 0.004), W);
  for (const sz of [-1, 1]) sc.add(limb([-0.19, 0.018, sz * 0.019], [0.9, 0.018, sz * 0.019], 0.0028, 0.0028), Br);
  sc.add(rbox([0.918, 0.009, 0], [0.004, 0.011, 0.026], 0.002), Br);
  sc.add(cyl([0, 0.011, 0], 0.034, 0.012, 0.003), Br);
  sc.add(ellipsoid([0, 0.026, 0], [0.012, 0.007, 0.012]), Br);
  sc.add(ellipsoid([-0.215, 0.02, 0], [0.03, 0.03, 0.03]), Br);
  sc.add(torus([-0.19, 0.02, 0], 0.02, 0.004, rotXYZ(0, 0, Math.PI / 2)), Br);
  return { sc, min: [-0.25, -0.002, -0.036], max: [0.926, 0.052, 0.036], h: 0.0028 };
}

// the carriage: a brass tray with a felt bed that rides the boom
function turntableCarriage() {
  const sc = new Sculpt({ wSigma: 0.01, cSigma: 0.001 });
  const Br = { col: BRASS_C, mat: M_BRASS, k: 0.0012 };
  sc.add(rbox([0, 0.005, 0], [0.115, 0.005, 0.048], 0.003), Br);
  sc.sub(rbox([0, 0.011, 0], [0.108, 0.005, 0.041], 0.002), { col: hex('#3a0a0c'), mat: M_CLOTH, k: 0.001 });
  // shoes that clip round the rails
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) sc.add(rbox([sx * 0.08, -0.002, sz * 0.022], [0.012, 0.004, 0.004], 0.0015), Br);
  return { sc, min: [-0.12, -0.008, -0.052], max: [0.12, 0.012, 0.052], h: 0.0017 };
}

// a brass bid cup, open end down on the felt (origin at the rim's centre)
function bidCup() {
  const sc = new Sculpt({ wSigma: 0.01, cSigma: 0.001 });
  const Br = { col: BRASS_C, mat: M_BRASS, k: 0.002 };
  sc.add(limb([0, 0.0, 0], [0, 0.058, 0], 0.04, 0.029), Br);
  sc.inter(cyl([0, 0.0325, 0], 0.06, 0.0325, 0.002, 'y'), { k: 0.001 });
  sc.sub(limb([0, -0.03, 0], [0, 0.052, 0], 0.0365, 0.0255), { col: hex('#1a1206'), mat: M_METAL, k: 0.0015 });
  sc.add(torus([0, 0.006, 0], 0.0398, 0.0026), Br);
  sc.add(torus([0, 0.049, 0], 0.031, 0.002), Br);
  sc.add(limb([0, 0.064, 0], [0, 0.072, 0], 0.006, 0.004), Br);
  sc.add(ellipsoid([0, 0.078, 0], [0.011, 0.009, 0.011]), Br);
  // an engraved band: six pips around the waist
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; sc.paint(ellipsoid([Math.cos(a) * 0.036, 0.028, Math.sin(a) * 0.036], [0.005, 0.005, 0.005]), hex('#4a3410')); }
  return { sc, min: [-0.046, -0.002, -0.046], max: [0.046, 0.09, 0.046], h: 0.0011 };
}

// the croupier's stick: black lacquered, a bone knob, a brass ferrule
function croupierCane() {
  const sc = new Sculpt({ wSigma: 0.02, cSigma: 0.002 });
  const LAC = (x, y, z) => mulc(hex('#141010'), 0.8 + 0.4 * fbm3(x * 20, y * 200, z * 200, 2));
  sc.add(limb([0, 0, 0], [1.54, 0, 0], 0.0095, 0.007), { col: LAC, mat: [0.25, 0, 0], k: 0.003 });
  sc.add(limb([1.5, 0, 0], [1.6, 0, 0], 0.0085, 0.0062), { col: BRASS_C, mat: M_BRASS, k: 0.003 });
  sc.add(ellipsoid([-0.012, 0, 0], [0.02, 0.016, 0.016]), { col: hex('#d6c8a6'), mat: M_BONE, k: 0.005 });
  sc.add(torus([0.012, 0, 0], 0.0105, 0.003, rotXYZ(0, 0, Math.PI / 2)), { col: BRASS_C, mat: M_BRASS, k: 0.002 });
  return { sc, min: [-0.036, -0.02, -0.02], max: [1.61, 0.02, 0.02], h: 0.0026 };
}

// the loading block: dark wood, six holes in a row the rounds stand in
// (origin at its foot; the holes along x, 0.032 apart, 0.012 deep)
function roundBlock() {
  const sc = new Sculpt({ wSigma: 0.01, cSigma: 0.001 });
  sc.add(rbox([0, 0.0125, 0], [0.108, 0.0125, 0.02], 0.003), { col: DARKWOOD, mat: M_WOOD, k: 0.002 });
  for (let i = 0; i < 6; i++) sc.sub(cyl([(i - 2.5) * 0.032, 0.025, 0], 0.0054, 0.012, 0.0008), { col: hex('#140a06'), mat: M_WOOD, k: 0.0008 });
  sc.add(rbox([0, 0.0255, 0.0175], [0.1, 0.0009, 0.0012], 0.0005), { col: BRASS_C, mat: M_BRASS, k: 0.0005 });
  return { sc, min: [-0.112, -0.001, -0.024], max: [0.112, 0.028, 0.024], h: 0.0011 };
}

// the dish the spent rounds stand on, and the tin the unfired go back into
function spentDish() {
  const sc = new Sculpt({ wSigma: 0.01, cSigma: 0.001 });
  sc.add(rbox([0, 0.004, 0], [0.11, 0.004, 0.03], 0.003), { col: BRASS_C, mat: M_BRASS, k: 0.0015 });
  sc.sub(rbox([0, 0.0075, 0], [0.104, 0.004, 0.024], 0.002), { col: hex('#4a3816'), mat: M_BRASS, k: 0.001 });
  return { sc, min: [-0.114, -0.001, -0.034], max: [0.114, 0.01, 0.034], h: 0.0015 };
}
function roundTin() {
  const sc = new Sculpt({ wSigma: 0.01, cSigma: 0.001 });
  const T = (x, y, z) => mixc(hex('#2a3a2a'), hex('#5a4a2a'), smoothstep(0.5, 0.8, fbm3(x * 80, y * 80, z * 80, 4)));
  sc.add(rbox([0, 0.014, 0], [0.04, 0.014, 0.03], 0.004), { col: T, mat: [0.4, 0.4, 0], k: 0.002 });
  sc.sub(rbox([0, 0.02, 0], [0.036, 0.014, 0.026], 0.003), { col: hex('#141210'), mat: M_METAL, k: 0.001 });
  // the lid, hinged open behind it
  sc.add(rbox([0, 0.044, -0.034], [0.04, 0.03, 0.0018], 0.0015, rotXYZ(0.25, 0, 0)), { col: T, mat: [0.4, 0.4, 0], k: 0.001 });
  return { sc, min: [-0.044, -0.001, -0.044], max: [0.044, 0.078, 0.034], h: 0.0012 };
}

export const PROPS = {
  chair, sheet, deerSkull, saint, revolver, jarThings,
  chamberFrame, chamberCylinder, chamberHammer, turntableBase, turntableBoom, turntableCarriage, bidCup, croupierCane, roundBlock, spentDish, roundTin,
};
