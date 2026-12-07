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

export const PROPS = { chair, sheet, deerSkull, saint, revolver, jarThings };
