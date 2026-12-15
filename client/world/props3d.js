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
// blued steel worn silver where hands and holsters rub it: the muzzle, the
// cylinder's front, the edges of the frame
const WORN_C = (x, y, z) => {
  const blue = mixc(hex('#262a33'), hex('#3e424c'), smoothstep(0.4, 0.8, fbm3(x * 110, y * 110, z * 110, 4)) * 0.8);
  const wear = smoothstep(0.6, 0.82, fbm3(x * 45 + 3, y * 45, z * 45, 6)) * 0.55 + smoothstep(0.14, 0.18, x) * 0.25;
  return mixc(blue, hex('#9a9ca4'), Math.min(0.7, wear));
};
// walnut panels, checkered in diamonds, darker where palms have been
const CHECKER_WOOD = (x, y, z) => {
  const u = x * 0.8 + z * 0.6, v = -x * 0.6 + z * 0.8;
  const diamond = Math.abs(Math.sin(u * 1400)) * Math.abs(Math.sin(v * 1400));
  const grain = Math.abs(Math.sin(x * 240 + fbm3(x * 9, y * 30, z * 30, 4) * 8));
  return mulc(hex('#4a2614'), 0.45 + 0.25 * grain + 0.35 * smoothstep(0.15, 0.55, diamond));
};

function chamberFrame() {
  const sc = new Sculpt({ wSigma: 0.01, cSigma: 0.001 });
  const yc = GUN_YC, S = { col: WORN_C, mat: M_METAL, k: 0.0015 }, Sf = { col: WORN_C, mat: M_METAL, k: 0.0006 };
  // the barrel: a heavy tapered tube, the rib along its top with a ramped
  // front sight, the shroud under it for the ejector rod, a crowned muzzle
  sc.add(limb([0.044, yc, 0], [0.172, yc, 0], 0.0079, 0.0071), S);
  sc.add(rbox([0.106, yc, -0.0085], [0.066, 0.0024, 0.0024], 0.0012), S);
  sc.add(rbox([0.163, yc, -0.0118], [0.0065, 0.0009, 0.0026], 0.0006, rotXYZ(0, 0.32, 0)), Sf);   // the ramp
  sc.add(rbox([0.1675, yc, -0.0134], [0.0022, 0.0009, 0.0026], 0.0005), Sf);                    // the blade
  sc.add(limb([0.046, yc, 0.0112], [0.114, yc, 0.0102], 0.0046, 0.004), S);
  sc.add(torus([0.1718, yc, 0], 0.0052, 0.0013, rotXYZ(0, 0, Math.PI / 2)), Sf);                 // the crown
  sc.sub(limb([0.15, yc, 0], [0.19, yc, 0], 0.0034, 0.0034), { col: hex('#050505'), mat: M_METAL, k: 0.0008 });
  // where the barrel meets the frame: a shoulder, and the small gap in front of the cylinder
  sc.add(cyl([0.0455, yc, 0], 0.0094, 0.0035, 0.0012, 'x'), S);
  // the frame, a window right through it where the cylinder sits
  sc.add(rbox([0.01, yc, 0.011], [0.036, 0.0085, 0.025], 0.004), S);
  sc.sub(rbox([0.0105, yc, 0.0105], [0.0215, 0.02, 0.0205], 0.0015), { col: hex('#141416'), mat: M_METAL, k: 0.0008 });
  // the lug that carries the crane, under the front of the window
  sc.add(rbox([0.035, yc + 0.002, 0.035], [0.012, 0.0085, 0.0045], 0.004), { col: WORN_C, mat: M_METAL, k: 0.007 });
  // the top strap: a sighting groove, the rear-sight notch, the slot the hammer rides in
  sc.sub(rbox([-0.004, yc, -0.0145], [0.014, 0.0011, 0.0018], 0.0005), { col: hex('#101012'), mat: M_METAL, k: 0.0005 });
  sc.sub(rbox([-0.0175, yc, -0.0145], [0.0016, 0.0011, 0.0026], 0.0003), { col: hex('#0c0c0e'), mat: M_METAL, k: 0.0003 });
  sc.sub(rbox([-0.025, yc, -0.004], [0.0095, 0.0033, 0.012], 0.001), { col: hex('#101012'), mat: M_METAL, k: 0.0006 });
  // the cylinder latch, a ribbed thumbpiece on the left side plate
  sc.add(rbox([-0.011, yc - 0.0098, 0.0035], [0.0058, 0.0016, 0.0036], 0.0011), Sf);
  for (let i = 0; i < 4; i++) sc.sub(rbox([-0.0152 + i * 0.0028, yc - 0.0115, 0.0035], [0.0005, 0.0006, 0.004], 0.0002), { col: hex('#0e0e10'), mat: M_METAL, k: 0.0002 });
  // the side plate's seam
  sc.sub({ d: (x, y, z) => Math.max(Math.abs(Math.hypot((x + 0.006) / 1.25, z - 0.022) - 0.017) - 0.0003, Math.abs(Math.abs(y - yc) - 0.0085) - 0.0004, -(z - 0.006)), bound: [-0.006, yc, 0.022, 0.03] }, { col: hex('#0c0c0e'), mat: M_METAL, k: 0.0002 });
  // side-plate screws, slotted
  for (const [x, z] of [[-0.012, 0.031], [0.03, 0.03], [-0.019, 0.004]]) {
    for (const sy of [-1, 1]) {
      sc.add(ellipsoid([x, yc + sy * 0.0085, z], [0.0019, 0.0008, 0.0019]), { col: hex('#6a6a70'), mat: M_METAL, k: 0.0004 });
      sc.sub(rbox([x, yc + sy * 0.0094, z], [0.0019, 0.0004, 0.00028], 0.0001, rotXYZ(0, 0.5 + x * 40, 0)), { col: hex('#141416'), mat: M_METAL, k: 0.0001 });
    }
  }
  // the grip: steel front and back straps, checkered walnut panels with a
  // brass medallion, the butt cap and a lanyard ring
  // (a full hand's worth: deep front to back, flaring toward the butt)
  // (flattened side to side: the 'up' handed to flatLimb lies in the gun's
  // own plane, square to the grip's rake, so the narrow axis is y)
  const GUP = [0.86, 0, 0.5];
  sc.add(flatLimb([-0.015, yc, 0.016], [-0.045, yc, 0.067], 0.0172, 0.0195, 0.72, GUP), { col: WORN_C, mat: M_METAL, k: 0.006 });
  for (const sy of [-1, 1]) {
    sc.add(flatLimb([-0.017, yc + sy * 0.0032, 0.021], [-0.044, yc + sy * 0.0032, 0.064], 0.0152, 0.0172, 0.72, GUP), { col: CHECKER_WOOD, mat: [0.5, 0, 0.1], k: 0.004 });
    sc.add(ellipsoid([-0.031, yc + sy * 0.0153, 0.043], [0.0034, 0.0008, 0.0034]), { col: BRASS_C, mat: M_BRASS, k: 0.0006 });
  }
  sc.add(ellipsoid([-0.048, yc, 0.076], [0.0185, 0.0128, 0.0062], rotXYZ(0, -0.52, 0)), S);
  sc.add(torus([-0.055, yc, 0.0855], 0.0045, 0.0011, rotXYZ(0, -0.52, 0)), Sf);
  // trigger guard and a serrated trigger
  sc.add(torus([0.002, yc, 0.036], 0.011, 0.0022), S);
  sc.add(limb([0.002, yc, 0.031], [-0.003, yc, 0.045], 0.0024, 0.0017), { col: (x, y, z) => mulc(hex('#3a3a40'), 0.7 + 0.4 * (Math.sin(z * 2600) > 0 ? 1 : 0)), mat: M_METAL, k: 0.0008 });
  return { sc, min: [-0.08, -0.008, -0.022], max: [0.192, 0.032, 0.096], h: 0.0009 };
}

// the crane (yoke) the cylinder swings out on, with the ejector rod and its
// knurled head, in the crane's own frame (its pivot at the origin)
function chamberCrane() {
  const sc = new Sculpt({ wSigma: 0.006, cSigma: 0.0006 });
  const S = { col: WORN_C, mat: M_METAL, k: 0.0008 };
  const cy = -0.0085, cz = -0.023;
  // the yoke: a short arm from the cylinder's front face down to the pivot,
  // the pivot barrel lying in a groove along the frame's lower edge
  sc.add(flatLimb([0.0335, cy * 0.6, cz + 0.005], [0.0335, -0.0005, -0.001], 0.0034, 0.0029, 0.55, [1, 0, 0]), S);
  sc.add(cyl([0.036, 0, 0], 0.0026, 0.011, 0.0008, 'x'), S);
  // the ejector rod along the cylinder's axis, its knurled head at the muzzle end
  sc.add(limb([0.031, cy, cz], [0.1045, cy, cz], 0.0021, 0.0021), { col: hex('#3a3a42'), mat: M_METAL, k: 0.0005 });
  const knurl = (x, y, z) => mulc(hex('#4a4a52'), 0.55 + 0.5 * (Math.sin(Math.atan2(z - cz, y - cy) * 14) > 0 ? 1 : 0));
  sc.add(cyl([0.106, cy, cz], 0.0033, 0.0026, 0.0009, 'x'), { col: knurl, mat: M_METAL, k: 0.0005 });
  return { sc, min: [0.022, -0.013, -0.028], max: [0.111, 0.004, 0.004], h: 0.0005 };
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
  const S = { col: WORN_C, mat: M_METAL, k: 0.0012 };
  sc.add(cyl([0, 0, 0], 0.0042, 0.0026, 0.0008, 'y'), S);
  sc.add(rbox([-0.002, 0, -0.007], [0.0052, 0.0025, 0.0085], 0.0018, rotXYZ(0, 0.35, 0)), S);
  // the spur: a broad, checkered paddle curling back over the grip for the thumb
  const knurl = (x, y, z) => mulc(hex('#3a3c44'), 0.6 + 0.45 * (Math.sin(x * 2200) * Math.sin(z * 2200) > 0 ? 1 : 0));
  sc.add(flatLimb([-0.004, 0, -0.012], [-0.0125, 0, -0.0175], 0.0042, 0.0046, 0.62, [-0.5, 0, 0.86]), S);
  sc.add(ellipsoid([-0.0158, 0, -0.0178], [0.0058, 0.0029, 0.0028], rotXYZ(0, -0.25, 0)), { col: knurl, mat: M_METAL, k: 0.0016 });
  sc.add(limb([0.003, 0, -0.011], [0.009, 0, -0.0085], 0.0015, 0.0011), S); // the firing pin nose
  return { sc, min: [-0.024, -0.0045, -0.024], max: [0.014, 0.0045, 0.008], h: 0.0005 };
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

// ---------------------------------------------------------------- THE RIG
// What brings the shot back: it comes down out of the dark over the chair on
// a steel rod. A riveted iron yoke with copper coils wound on it and a dial
// on its hub; at each end an insulator stack and a hinged antenna, a copper
// rod with porcelain ribs and a brass ball at its tip; and between them,
// hanging from the hub, the helmet: a riveted copper skullcap gone green at
// the seams, a brass electrode at each temple with a ball terminal for the
// antennas to strike, a sweat-black leather band and chin straps.
const COPPER = (x, y, z) => {
  const v = smoothstep(0.55, 0.78, fbm3(x * 50 + 5, y * 50, z * 50, 3));
  const burnt = smoothstep(0.6, 0.85, fbm3(x * 20, y * 20 + 4, z * 20, 2));
  return mixc(mixc(hex('#8a4a28'), hex('#b8703c'), 0.3 + 0.5 * fbm3(x * 90, y * 90, z * 90, 2)), mixc(hex('#3c6a52'), hex('#1a1210'), burnt), v * 0.75);
};
const IRON = (x, y, z) => mixc(hex('#24221f'), hex('#5a3a22'), smoothstep(0.5, 0.8, fbm3(x * 40, y * 40, z * 40, 4)) * 0.8);
const PORC = (x, y, z) => mulc(hex('#d8d0bc'), 0.8 + 0.25 * fbm3(x * 80, y * 80, z * 80, 6));
const M_COPPER = [0.32, 0.8, 0], M_IRON = [0.55, 0.5, 0], M_PORC = [0.15, 0, 0.2];
const SWEAT = (x, y, z) => mulc(hex('#2a1a12'), 0.6 + 0.4 * fbm3(x * 120, y * 120, z * 120, 8));

// the helmet: origin at the centre of the head it goes on, +z the face
function rigHelmet() {
  const sc = new Sculpt({ wSigma: 0.008, cSigma: 0.001 });
  const Cu = { col: COPPER, mat: M_COPPER, k: 0.002 }, Br = { col: (x, y, z) => mulc(hex('#b8903e'), 0.75 + 0.35 * fbm3(x * 70, y * 70, z * 70, 2)), mat: [0.3, 0.75, 0], k: 0.0015 };
  // the rim: lower over the ears and the back of the skull than the brow
  const rimY = (x, z) => 0.03 - smoothstep(0.02, -0.1, z) * 0.035 - smoothstep(0.05, 0.1, Math.abs(x)) * 0.012;
  const shell = (x, y, z) => {
    const o = ellipsoid([0, 0.025, -0.012], [0.106, 0.112, 0.122]).d(x, y, z);
    const i = ellipsoid([0, 0.022, -0.012], [0.096, 0.102, 0.112]).d(x, y, z);
    return Math.max(o, -i, rimY(x, z) - y);
  };
  sc.add({ d: shell, bound: [0, 0.07, -0.012, 0.16] }, Cu);
  // the rolled rim and the riveted seams: a band round the edge, four
  // straps over the crown, rivets along them
  sc.add({ d: (x, y, z) => Math.max(ellipsoid([0, 0.025, -0.012], [0.11, 0.116, 0.126]).d(x, y, z), -ellipsoid([0, 0.022, -0.012], [0.094, 0.1, 0.11]).d(x, y, z), Math.abs(y - rimY(x, z) - 0.008) - 0.008), bound: [0, 0.02, -0.012, 0.16] }, { col: IRON, mat: M_IRON, k: 0.0015 });
  for (const a of [0, Math.PI / 2]) {
    const R = rotXYZ(0, a, 0);
    sc.add({ d: (x, y, z) => { const lx = x * Math.cos(a) - z * Math.sin(a); return Math.max(ellipsoid([0, 0.025, -0.012], [0.11, 0.116, 0.126]).d(x, y, z), -ellipsoid([0, 0.022, -0.012], [0.096, 0.102, 0.112]).d(x, y, z), Math.abs(lx) - 0.007, rimY(x, z) - y); }, bound: [0, 0.07, -0.012, 0.16] }, { col: IRON, mat: M_IRON, k: 0.0015 });
    void R;
  }
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2, x = Math.sin(a) * 0.108, z = Math.cos(a) * 0.122 - 0.012;
    sc.add(ellipsoid([x, rimY(x, z) + 0.008, z], [0.0035, 0.0035, 0.0035]), { col: hex('#6a5a4a'), mat: M_IRON, k: 0.001 });
  }
  for (let i = 1; i < 7; i++) for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
    const t = (i / 7) * Math.PI / 2, y = 0.025 + Math.sin(t) * 0.116, r = Math.cos(t);
    sc.add(ellipsoid([Math.sin(a) * 0.11 * r, y, Math.cos(a) * 0.126 * r - 0.012], [0.003, 0.003, 0.003]), { col: hex('#6a5a4a'), mat: M_IRON, k: 0.001 });
  }
  // the temple electrodes: a brass drum through the shell at each side, a
  // ball terminal on a stalk outside it, a black sponge pad inside
  for (const s of [1, -1]) {
    sc.add(limb([s * 0.088, 0.012, 0.03], [s * 0.118, 0.014, 0.03], 0.019, 0.017), Br);
    sc.add(torus([s * 0.113, 0.014, 0.03], 0.018, 0.0035, rotXYZ(0, 0, Math.PI / 2)), Br);
    sc.add(limb([s * 0.118, 0.014, 0.03], [s * 0.138, 0.02, 0.03], 0.005, 0.004), { col: hex('#d8d0bc'), mat: M_PORC, k: 0.001 });
    sc.add(ellipsoid([s * 0.146, 0.022, 0.03], [0.0105, 0.0105, 0.0105]), Br);
    sc.add(ellipsoid([s * 0.084, 0.012, 0.03], [0.007, 0.016, 0.016]), { col: hex('#141010'), mat: [0.9, 0, 0.3], k: 0.002 });
    // a braided lead from the terminal up over the shell to the crown
    const pts = [[s * 0.122, 0.03, 0.03], [s * 0.112, 0.07, 0.02], [s * 0.078, 0.11, 0.0], [s * 0.026, 0.134, -0.012]];
    sc.add(displace(chain(pts, [0.0038, 0.0038, 0.0036, 0.0034]), (x, y, z) => Math.sin((x + y + z) * 2400), 0.0006), { col: hex('#1a1612'), mat: [0.7, 0, 0.1], k: 0.002 });
    // the chin strap: hanging open from the rim over the ear, a buckle
    sc.add(flatLimb([s * 0.1, -0.01, -0.004], [s * 0.094, -0.1, 0.012], 0.0085, 0.008, 0.22, [1, 0, 0]), { col: SWEAT, mat: [0.6, 0.05, 0.2], k: 0.002 });
    sc.add(torus([s * 0.096, -0.085, 0.01], 0.009, 0.0016, rotXYZ(0, 0, Math.PI / 2)), Br);
  }
  // the sweatband inside the rim, black with use
  sc.add({ d: (x, y, z) => Math.max(Math.abs(ellipsoid([0, 0.022, -0.012], [0.094, 0.1, 0.11]).d(x, y, z) + 0.002) - 0.0022, Math.abs(y - rimY(x, z) - 0.012) - 0.011), bound: [0, 0.02, -0.012, 0.13] }, { col: SWEAT, mat: [0.6, 0.05, 0.3], k: 0.0015 });
  // the crown: a porcelain insulator post with a ring for the hanger
  sc.add(limb([0, 0.13, -0.012], [0, 0.16, -0.012], 0.014, 0.011), { col: PORC, mat: M_PORC, k: 0.002 });
  for (const y of [0.137, 0.147, 0.156]) sc.add(torus([0, y, -0.012], 0.014, 0.0025), { col: PORC, mat: M_PORC, k: 0.001 });
  sc.add(torus([0, 0.172, -0.012], 0.009, 0.0025, rotXYZ(Math.PI / 2, 0, 0)), Br);
  return { sc, min: [-0.16, -0.11, -0.15], max: [0.16, 0.185, 0.13], h: 0.0024 };
}

// the yoke: origin at the bar's centre, the bar along x; the antennas hinge
// at (+-0.24, -0.085, 0); the rod comes in at the hub's top (y = 0.07)
function rigYoke() {
  const sc = new Sculpt({ wSigma: 0.012, cSigma: 0.0015 });
  const Fe = { col: IRON, mat: M_IRON, k: 0.003 };
  sc.add(rbox([0, 0, 0], [0.235, 0.016, 0.02], 0.004), Fe);
  for (let i = -7; i <= 7; i++) for (const z of [-0.021, 0.021]) sc.add(ellipsoid([i * 0.03, 0.004, z], [0.003, 0.003, 0.002]), { col: hex('#5a4a3a'), mat: M_IRON, k: 0.001 });
  // the hub, a collar for the rod, the dial on its face
  sc.add(limb([0, -0.03, 0], [0, 0.07, 0], 0.034, 0.024), Fe);
  for (const y of [-0.02, 0.03, 0.062]) sc.add(torus([0, y, 0], 0.031, 0.004), { col: hex('#3a3430'), mat: M_IRON, k: 0.002 });
  sc.add(limb([0, -0.005, 0.03], [0, -0.005, 0.046], 0.028, 0.028), { col: (x, y, z) => mixc(hex('#e0d6bc'), hex('#2a2018'), Math.abs(Math.sin(Math.atan2(y + 0.005, x) * 12)) < 0.12 && Math.hypot(x, y + 0.005) > 0.018 ? 1 : 0), mat: M_PORC, k: 0.002 });
  sc.add(torus([0, -0.005, 0.046], 0.028, 0.0035, rotXYZ(Math.PI / 2, 0, 0)), { col: hex('#b8903e'), mat: [0.3, 0.75, 0], k: 0.001 });
  sc.add(limb([0, -0.005, 0.049], [0.016, 0.008, 0.049], 0.0016, 0.001), { col: hex('#8a1010'), mat: M_IRON, k: 0.0005 });
  // the coils: copper windings on the bar either side of the hub
  for (const s of [1, -1]) {
    sc.add({ d: (x, y, z) => { const u = s * x; if (u < 0.06 || u > 0.17) return Math.max(0.06 - u, u - 0.17); const r = Math.hypot(y, z) - 0.03; const ph = Math.sin(u * 900); return Math.max(Math.abs(r) - 0.006 - ph * 0.0012, Math.max(0.06 - u, u - 0.17)); }, bound: [s * 0.115, 0, 0, 0.08] }, { col: COPPER, mat: M_COPPER, k: 0.001 });
    for (const u of [0.056, 0.174]) sc.add(cyl([s * u, 0, 0], 0.04, 0.005, 0.002, 'x'), { col: hex('#2a1a10'), mat: [0.5, 0, 0.2], k: 0.002 });
    // the insulator stack and the hinge the antenna hangs from
    sc.add(limb([s * 0.235, -0.012, 0], [s * 0.235, -0.068, 0], 0.011, 0.011), { col: PORC, mat: M_PORC, k: 0.002 });
    for (let i = 0; i < 5; i++) sc.add(torus([s * 0.235, -0.02 - i * 0.011, 0], 0.019 - i * 0.0012, 0.0035), { col: PORC, mat: M_PORC, k: 0.0015 });
    for (const dz of [-0.012, 0.012]) sc.add(rbox([s * 0.235, -0.08, dz], [0.009, 0.014, 0.003], 0.002), { col: hex('#b8903e'), mat: [0.3, 0.75, 0], k: 0.001 });
    sc.add(cyl([s * 0.235, -0.085, 0], 0.005, 0.018, 0.001, 'z'), { col: hex('#6a6460'), mat: M_IRON, k: 0.001 });
  }
  return { sc, min: [-0.26, -0.1, -0.05], max: [0.26, 0.075, 0.055], h: 0.0026 };
}

// one antenna: origin at its hinge, hanging down -y; the ball's centre at
// y = -0.215
function rigAntenna() {
  const sc = new Sculpt({ wSigma: 0.008, cSigma: 0.001 });
  sc.add(cyl([0, 0, 0], 0.009, 0.0088, 0.002, 'z'), { col: hex('#b8903e'), mat: [0.3, 0.75, 0], k: 0.001 });
  sc.add(limb([0, -0.004, 0], [0, -0.03, 0], 0.007, 0.007), { col: hex('#b8903e'), mat: [0.3, 0.75, 0], k: 0.002 });
  sc.add(limb([0, -0.03, 0], [0, -0.085, 0], 0.008, 0.008), { col: PORC, mat: M_PORC, k: 0.002 });
  for (let i = 0; i < 5; i++) sc.add(torus([0, -0.036 - i * 0.011, 0], 0.016, 0.0034), { col: PORC, mat: M_PORC, k: 0.0015 });
  sc.add(limb([0, -0.085, 0], [0, -0.2, 0], 0.0058, 0.0045), { col: COPPER, mat: M_COPPER, k: 0.002 });
  // a spiral of wire round the rod
  sc.add({ d: (x, y, z) => { if (y > -0.11 || y < -0.16) return Math.max(-0.11 - y, y + 0.16) + 0.004; const a = Math.atan2(z, x), ph = ((y * 220 - a / (Math.PI * 2)) % 1 + 1) % 1; const r = Math.hypot(x, z) - 0.0105; return Math.hypot(r, (Math.min(ph, 1 - ph)) / 220) - 0.0016; }, bound: [0, -0.135, 0, 0.035] }, { col: COPPER, mat: M_COPPER, k: 0.0006 });
  sc.add(ellipsoid([0, -0.215, 0], [0.016, 0.016, 0.016]), { col: (x, y, z) => mixc(hex('#c8a04a'), hex('#2a1a10'), smoothstep(0.55, 0.8, fbm3(x * 200, y * 200, z * 200, 3)) * 0.7), mat: [0.25, 0.8, 0], k: 0.002 });
  return { sc, min: [-0.022, -0.235, -0.022], max: [0.022, 0.012, 0.022], h: 0.0008 };
}

// ---------------------------------------------------------------- THE SHELLS
// Three beaten tin cups, mouth down on a leather mat; a glass eye under one
// of them; the bowl it lives in between hands (the cap of a skull, sawn and
// stained, on a brass ring).

// a cup: mouth down at y = 0, 0.074 tall; hollow, so a lifted cup shows its
// dark inside. Hammered dents, a rolled lip, two bands, a foot ring on top.
function shellCup() {
  const sc = new Sculpt({ wSigma: 0.01, cSigma: 0.001 });
  const TIN = (x, y, z) => {
    const n = fbm3(x * 90, y * 90, z * 90, 3);
    const worn = smoothstep(0.6, 0.8, fbm3(x * 30 + 3, y * 30, z * 30, 5));
    return mixc(mixc(hex('#4c4a46'), hex('#6e6a62'), n), hex('#8a7e6a'), worn * 0.5);
  };
  const Tn = { col: TIN, mat: M_METAL, k: 0.0015 };
  // hammer dents: a few broad, shallow hollows and many small ones
  const dents = (x, y, z) => {
    const a = Math.atan2(z, x);
    const big = Math.max(0, Math.sin(a * 3 + 0.7) * Math.sin(y * 60 + 1.1)) ** 3;
    return -big * 0.6 - smoothstep(0.55, 0.8, fbm3(x * 140, y * 140, z * 140, 9)) * 0.5;
  };
  sc.add(displace(limb([0, 0.0, 0], [0, 0.068, 0], 0.038, 0.029), dents, 0.0016), Tn);
  sc.inter(cyl([0, 0.035, 0], 0.06, 0.035, 0.0015, 'y'), { k: 0.0008 });
  // hollow inside: a darker, sooty tin
  const inner = limb([0, -0.03, 0], [0, 0.0645, 0], 0.0355, 0.0262);
  sc.sub({ d: (x, y, z) => Math.max(inner.d(x, y, z), y - 0.0628), bound: inner.bound }, { col: (x, y, z) => mulc(hex('#2a2622'), 0.7 + 0.4 * fbm3(x * 120, y * 120, z * 120, 4)), mat: M_METAL, k: 0.0012 });
  // the rolled lip at the mouth, two bands, the foot ring and a flat base
  sc.add(torus([0, 0.0028, 0], 0.0378, 0.0028), Tn);
  sc.add(torus([0, 0.024, 0], 0.0352, 0.0016), Tn);
  sc.add(torus([0, 0.049, 0], 0.0322, 0.0016), Tn);
  sc.add(torus([0, 0.0715, 0], 0.0238, 0.0024), Tn);
  sc.add(cyl([0, 0.0708, 0], 0.0242, 0.0018, 0.0012, 'y'), Tn);
  // a soldered seam up one side
  sc.add(limb([0.0372, 0.004, 0.002], [0.0288, 0.068, 0.002], 0.0012, 0.0011), { col: hex('#5a5852'), mat: M_METAL, k: 0.0008 });
  return { sc, min: [-0.046, -0.002, -0.046], max: [0.046, 0.08, 0.046], h: 0.0011 };
}

// the eye: a glass ocular, centred at the origin, looking along +z. A pale,
// streaked iris, a wide black pupil, a yellowed white with red threads that
// thicken toward the back, and a chip out of one side.
function glassEye() {
  const sc = new Sculpt({ wSigma: 0.004, cSigma: 0.0004 });
  const R = 0.0118;
  const col = (x, y, z) => {
    const l = Math.hypot(x, y, z) || 1;
    const k = z / l;                       // 1 at the front
    const a = Math.atan2(y, x);
    if (k > 0.982) return hex('#060504');                                     // pupil
    if (k > 0.9) {                                                             // iris
      const streak = 0.5 + 0.5 * Math.sin(a * 23 + fbm3(x * 900, y * 900, 0, 2) * 4);
      const ring = smoothstep(0.9, 0.915, k) * (1 - smoothstep(0.965, 0.982, k));
      const c = mixc(hex('#5e7a86'), hex('#b8c8c0'), streak * 0.6);
      return mixc(hex('#1c2a30'), mixc(c, hex('#8a6a30'), smoothstep(0.955, 0.98, k) * 0.6), ring);
    }
    if (k > 0.885) return hex('#2a3236');                                    // the dark limbal ring
    // the white: yellowed, red threads branching back from the iris
    let c = mixc(hex('#e4dcc4'), hex('#c8b488'), smoothstep(0.4, -0.8, k) * 0.8 + fbm3(x * 400, y * 400, z * 400, 3) * 0.15);
    const vein = Math.abs(fbm3(x * 260 + Math.cos(a) * 2, y * 260, z * 120, 11) - 0.5);
    const thick = 0.012 + smoothstep(0.85, -0.6, k) * 0.03;
    if (vein < thick) c = mixc(c, hex('#9a1e18'), 0.85 * (1 - vein / thick));
    return c;
  };
  sc.add(ellipsoid([0, 0, 0], [R, R, R]), { col, mat: M_WET, k: 0.0004 });
  // the cornea's clear bulge over the iris
  sc.add(ellipsoid([0, 0, R * 0.62], [R * 0.6, R * 0.6, R * 0.5]), { col, mat: M_WET, k: 0.0012 });
  // a chip knocked out of the glass, low on its left
  sc.sub(ellipsoid([-R * 0.78, -R * 0.55, -R * 0.1], [0.0028, 0.0024, 0.003]), { col: hex('#a89c84'), mat: M_WET, k: 0.0005 });
  return { sc, min: [-0.0142, -0.0142, -0.0142], max: [0.0142, 0.0142, 0.0165], h: 0.00042 };
}

// the bowl: the top of a skull sawn off above the brow and turned over, the
// sutures zig-zagging across it, its inside stained dark; it sits in a brass
// ring. Origin at the foot of the ring, the brow end toward +z.
function skullBowl() {
  const sc = new Sculpt({ wSigma: 0.006, cSigma: 0.0008 });
  const BONE = (x, y, z) => {
    let c = mulc(hex('#cfc0a2'), 0.78 + fbm3(x * 70, y * 70, z * 70, 3) * 0.32);
    c = mixc(c, hex('#6a5434'), smoothstep(0.55, 0.78, fbm3(x * 22, y * 22, z * 22, 7)) * 0.55);
    // the sutures: a wavering line along the middle and one across near the brow
    const sag = Math.abs(x + Math.sin(z * 190) * 0.0022 + Math.sin(z * 520) * 0.0009);
    const cor = Math.abs(z - 0.03 + Math.sin(x * 180) * 0.0024 + Math.sin(x * 470) * 0.001);
    if (Math.min(sag, cor) < 0.0011) c = mixc(c, hex('#2a1e10'), 0.85);
    return c;
  };
  const INSIDE = (x, y, z) => {
    const pool = smoothstep(0.06, 0.0, Math.hypot(x, z * 0.85)) * 0.9;
    return mixc(mulc(hex('#8a6e4a'), 0.75 + fbm3(x * 90, y * 90, z * 90, 5) * 0.35), hex('#2a0806'), Math.max(pool, smoothstep(0.6, 0.8, fbm3(x * 40, y * 40, z * 40, 2)) * 0.6));
  };
  // the cap: an ellipsoid shell, cut flat, the dome down
  const cy = 0.052;
  sc.add(ellipsoid([0, cy, 0], [0.066, 0.046, 0.08]), { col: BONE, mat: M_BONE, k: 0.002 });
  sc.sub(ellipsoid([0, cy, 0], [0.0605, 0.0405, 0.0745]), { col: INSIDE, mat: M_BONE, k: 0.0015 });
  sc.inter({ d: (x, y, z) => y - cy, bound: [0, cy * 0.5, 0, 0.12] }, { k: 0.0015 });
  // the saw cut: the flat rim, sanded paler
  sc.paint({ d: (x, y, z) => Math.abs(y - cy) - 0.0012, bound: [0, cy, 0, 0.09] }, (x, y, z) => mulc(hex('#b09a78'), 0.8 + fbm3(x * 200, 0, z * 200, 2) * 0.3));
  // the brass ring it sits in, on three small feet
  const Br = { col: BRASS_C, mat: M_BRASS, k: 0.0012 };
  sc.add(torus([0, 0.0115, 0], 0.03, 0.0026, null), Br);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    sc.add(limb([Math.cos(a) * 0.03, 0.011, Math.sin(a) * 0.03], [Math.cos(a) * 0.036, 0.0015, Math.sin(a) * 0.036], 0.0022, 0.0018), Br);
    sc.add(ellipsoid([Math.cos(a) * 0.036, 0.0015, Math.sin(a) * 0.036], [0.0034, 0.0015, 0.0034]), Br);
  }
  return { sc, min: [-0.072, -0.001, -0.086], max: [0.072, 0.056, 0.086], h: 0.0012 };
}

// the mat: black leather worn brown, a stitched border, the three places
// tooled with numerals I, II, III before them (toward the players, +z),
// paler arcs rubbed into it where the cups go round. 0.58 x 0.3, origin at
// its centre underneath.
function shellMat() {
  const sc = new Sculpt({ wSigma: 0.01, cSigma: 0.001 });
  const W = 0.29, D = 0.15, T = 0.006;
  const LEA = (x, y, z) => {
    let c = mulc(hex('#2a1712'), 0.75 + fbm3(x * 60, y * 60, z * 60, 3) * 0.4);
    // the arcs the cups are slid round, rubbed paler
    for (const [ax, r] of [[-0.08, 0.08], [0.08, 0.08], [0, 0.16]]) {
      const d = Math.abs(Math.hypot((x - ax) / r, z / (r * 0.6)) - 1) * r;
      c = mixc(c, hex('#6a4632'), smoothstep(0.02, 0.0, d) * 0.45 * smoothstep(0.4, 0.7, fbm3(x * 30, 0, z * 30, 2) + 0.3));
    }
    // the three resting places, darker with sweat and grease
    for (const px of [-0.16, 0, 0.16]) c = mixc(c, hex('#140a08'), smoothstep(0.05, 0.03, Math.hypot(x - px, z)) * 0.5);
    return c;
  };
  sc.add(displace(rbox([0, T / 2, 0], [W, T / 2, D], 0.004), (x, y, z) => fbm3(x * 220, y * 220, z * 220, 6) - 0.5, 0.00035), { col: LEA, mat: M_LEATHER, k: 0.002 });
  // the stitched border: a raised welt and the stitches along it
  const st = { col: hex('#8a7a5a'), mat: M_CLOTH, k: 0.0004 };
  sc.add(rbox([0, T, 0], [W - 0.012, 0.0008, D - 0.012], 0.006), { col: mulc(hex('#2a1712'), 0.8), mat: M_LEATHER, k: 0.001 });
  sc.sub(rbox([0, T + 0.0006, 0], [W - 0.016, 0.0012, D - 0.016], 0.004), { col: LEA, mat: M_LEATHER, k: 0.0008 });
  for (let i = 0; i < 64; i++) {
    const x = -W + 0.02 + i * ((2 * W - 0.04) / 63);
    for (const zz of [-D + 0.02, D - 0.02]) sc.add(ellipsoid([x, T + 0.0004, zz], [0.0028, 0.0007, 0.0009]), st);
  }
  for (let i = 0; i < 30; i++) {
    const z = -D + 0.02 + i * ((2 * D - 0.04) / 29);
    for (const xx of [-W + 0.02, W - 0.02]) sc.add(ellipsoid([xx, T + 0.0004, z], [0.0009, 0.0007, 0.0028]), st);
  }
  // I, II, III tooled in front of the places, readable from the players' side
  const ink = hex('#0c0604');
  [-0.16, 0, 0.16].forEach((px, n) => {
    for (let b = 0; b <= n; b++) {
      const bx = px + (b - n / 2) * 0.012;
      sc.sub(rbox([bx, T + 0.0004, 0.105], [0.0018, 0.0008, 0.011], 0.0006), { col: ink, mat: M_LEATHER, k: 0.0004 });
    }
    sc.sub(rbox([px, T + 0.0004, 0.093], [0.006 + n * 0.006, 0.0008, 0.0014], 0.0005), { col: ink, mat: M_LEATHER, k: 0.0004 });
    sc.sub(rbox([px, T + 0.0004, 0.117], [0.006 + n * 0.006, 0.0008, 0.0014], 0.0005), { col: ink, mat: M_LEATHER, k: 0.0004 });
  });
  // a knife cut someone made, long ago
  sc.sub(limb([0.19, T + 0.002, -0.08], [0.25, T + 0.002, -0.05], 0.0012, 0.0008), { col: hex('#0a0504'), mat: M_LEATHER, k: 0.0005 });
  return { sc, min: [-W - 0.004, -0.001, -D - 0.004], max: [W + 0.004, T + 0.004, D + 0.004], h: 0.0016 };
}

export const PROPS = {
  chair, sheet, deerSkull, saint, revolver, jarThings,
  chamberFrame, chamberCylinder, chamberHammer, chamberCrane, turntableBase, turntableBoom, turntableCarriage, bidCup, croupierCane, roundBlock, spentDish, roundTin,
  rigHelmet, rigYoke, rigAntenna,
  shellCup, glassEye, skullBowl, shellMat,
};
