// Vault3D: the briefcase you keep your money in. It drops onto the felt in
// front of you, spins its own combination to 6-6-6, unlocks and opens; the
// bills you put away fall into it one by one and stay there (a stack per
// slot, up to $100,000); bills you take out lift away. On the way out it
// closes, locks, scrambles its dials and rises out of view. No hands touch
// anything: the case and the money move on their own.
//
// Everything is measured so that nothing passes through anything: the case
// lands on the felt clear of the ashtray and the glass, the lid swings back
// over the table (never into it), and the stacks top out below the rim so
// the lid closes over a full case.
import * as THREE from '../vendor/three/three.module.js';
import { applySurface, uvPerMetre } from './surfaces.js';
import { TABLE } from './layout3d.js';
import { VAULT } from '../../shared/vault.js';

const TT = TABLE.top;
// where the case sits on the felt: your side of the table, dead centre
export const CASE_AT = [0, TT, 0.5];
// the case (m): width (x), depth (z), base and lid heights, wall, corner radius
const W = 0.46, D = 0.32, HB = 0.075, HL = 0.035, T = 0.011, R = 0.018;
const FLOOR = T * 0.6;                 // the base's bottom panel
const LINE_Y = FLOOR + 0.0035;         // the velvet floor's top
const OPEN = 1.85;                     // how far the lid swings (rad, ~106°)
const OUT_Y = 1.05;                    // how far above the felt it waits (out of view)
// the bills: slots in two columns by four rows, stacked
const BILL = { w: 0.152, d: 0.066, t: 0.00048 };
const SLOTS = [];
for (const z of [-0.105, -0.035, 0.035, 0.105]) for (const x of [-0.095, 0.095]) SLOTS.push([x, z]);
export const MAX_BILLS = Math.round(VAULT.MAX / VAULT.BILL);   // 1000
const PER_SLOT = Math.ceil(MAX_BILLS / SLOTS.length);           // 125

const ease = {
  inQ: (k) => k * k,
  outC: (k) => 1 - Math.pow(1 - k, 3),
  inOut: (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2),
  outBack: (k) => { const c = 1.4; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); },
};
const clamp01 = (v) => Math.max(0, Math.min(1, v));
// a stable pseudo-random number per bill (the stacks look the same every visit)
const hash = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };

function roundRect(w, d, r) {
  const s = new THREE.Shape();
  const x0 = -w / 2, y0 = -d / 2, x1 = w / 2, y1 = d / 2;
  s.moveTo(x0 + r, y0); s.lineTo(x1 - r, y0); s.quadraticCurveTo(x1, y0, x1, y0 + r);
  s.lineTo(x1, y1 - r); s.quadraticCurveTo(x1, y1, x1 - r, y1);
  s.lineTo(x0 + r, y1); s.quadraticCurveTo(x0, y1, x0, y1 - r);
  s.lineTo(x0, y0 + r); s.quadraticCurveTo(x0, y0, x0 + r, y0);
  return s;
}
// an upright extrusion of a (holed) rounded rectangle, from y0 to y0 + h
function slab(w, d, r, h, y0, hole = 0) {
  const s = roundRect(w, d, r);
  if (hole) s.holes.push(roundRect(w - 2 * hole, d - 2 * hole, Math.max(0.002, r - hole * 0.7)));
  const g = uvPerMetre(new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 6 }), 0.12);
  g.rotateX(-Math.PI / 2);                 // extrude up
  g.translate(0, y0, 0);
  return g;
}

function leatherTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#808080'; x.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 2600; i++) {
    const v = 116 + Math.floor(Math.random() * 26);
    x.fillStyle = `rgb(${v},${v},${v})`;
    x.fillRect(Math.random() * 128, Math.random() * 128, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3);
  return t;
}
// a $100 bill (the house's own currency): pale green paper, green ink
function billTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 112;
  const x = c.getContext('2d');
  x.fillStyle = '#b9c9a2'; x.fillRect(0, 0, 256, 112);
  x.strokeStyle = '#4a6a46'; x.lineWidth = 5; x.strokeRect(6, 6, 244, 100);
  x.lineWidth = 1.5; x.strokeRect(13, 13, 230, 86);
  // guilloche lines
  x.strokeStyle = 'rgba(70, 100, 66, 0.35)'; x.lineWidth = 1;
  for (let i = 0; i < 9; i++) { x.beginPath(); for (let u = 0; u <= 230; u += 4) x.lineTo(13 + u, 56 + Math.sin(u * 0.08 + i) * (26 - i * 2.5)); x.stroke(); }
  // the portrait: an oval, a dark face
  x.fillStyle = '#b9c4a2'; x.beginPath(); x.ellipse(128, 56, 30, 38, 0, 0, Math.PI * 2); x.fill();
  x.strokeStyle = '#3e5a3a'; x.lineWidth = 2.5; x.stroke();
  x.fillStyle = '#4e6a48'; x.beginPath(); x.ellipse(128, 50, 13, 17, 0, 0, Math.PI * 2); x.fill();
  x.beginPath(); x.ellipse(128, 84, 22, 14, 0, Math.PI, 0); x.fill();
  // denominations and lettering
  x.fillStyle = '#2e4a2c'; x.font = 'bold 22px serif'; x.textBaseline = 'middle';
  x.textAlign = 'left'; x.fillText('100', 20, 28); x.fillText('100', 20, 86);
  x.textAlign = 'right'; x.fillText('100', 236, 28); x.fillText('100', 236, 86);
  x.font = 'bold 10px serif'; x.textAlign = 'center';
  x.fillText('THE LAST BET', 128, 9.5); x.fillText('ONE HUNDRED', 128, 103);
  // a red serial number
  x.fillStyle = '#8a2a1a'; x.font = '9px monospace'; x.textAlign = 'left'; x.fillText('L 66600666 B', 176, 44);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// a combination wheel's band: 0-9 around it (see _wheelAngle for the maths)
function dialTexture() {
  const c = document.createElement('canvas'); c.width = 320; c.height = 40;
  const x = c.getContext('2d');
  x.fillStyle = '#d8c48a'; x.fillRect(0, 0, 320, 40);
  for (let d = 0; d < 10; d++) {
    x.fillStyle = d % 2 ? '#cdb878' : '#e0cc92'; x.fillRect(d * 32, 0, 32, 40);
    x.save(); x.translate(d * 32 + 16, 20); x.rotate(-Math.PI / 2);
    x.fillStyle = '#1a1208'; x.font = 'bold 26px monospace'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(String(d), 0, 1); x.restore();
    x.fillStyle = 'rgba(60, 40, 10, 0.6)'; x.fillRect(d * 32, 0, 1, 40);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Vault3D {
  constructor(world, { audio } = {}) {
    this.world = world;
    this.audio = audio || null;
    this.group = new THREE.Group();
    this.group.position.set(CASE_AT[0], CASE_AT[1] + OUT_Y, CASE_AT[2]);
    this.group.visible = false;
    world.scene.add(this.group);
    this.state = 'hidden';     // hidden | approach | dropping | unlocking | opening | open | closing | rising
    this.t = 0;
    this.digits = [0, 0, 0].map(() => Math.floor(Math.random() * 10));
    this.count = 0;            // bills resting in the case
    this.flights = [];         // bills on their way in or out
    this._build();
    this._layBills();
  }

  // ---------------------------------------------------------------- the case
  _build() {
    const G = this.group;
    const leather = new THREE.MeshStandardMaterial({ color: 0x2a1610, roughness: 0.66, metalness: 0.02, roughnessMap: leatherTexture() });
    const edge = new THREE.MeshStandardMaterial({ color: 0x0e0908, roughness: 0.5 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xc09a48, roughness: 0.32, metalness: 0.85 });
    const darkBrass = new THREE.MeshStandardMaterial({ color: 0x6a5226, roughness: 0.45, metalness: 0.8 });
    const velvet = new THREE.MeshStandardMaterial({ color: 0x6a0c12, roughness: 1, metalness: 0, emissive: 0x1a0204 });
    const shadow = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };
    this.mats = { leather, brass, velvet };
    // worn leather, tarnished brass and crushed velvet baked in Blender
    applySurface(leather, 'leather', { relief: 0.9 });
    applySurface(brass, 'brass', { relief: 0.6 });
    applySurface(darkBrass, 'brass', { relief: 0.6 });
    applySurface(velvet, 'velvet', { relief: 0.5 });
    applySurface(edge, 'leather', { relief: 0.5 });

    // a warm fill from over your shoulder, so the lock, the lining and the
    // money read in this dark room (on only while the case is out)
    const fill = new THREE.PointLight(0xffd0a0, 0.55, 1.2, 2);
    fill.position.set(0.12, 0.34, 0.46);
    this.fill = fill;
    G.add(fill);
    const inner = new THREE.PointLight(0xffc890, 0.12, 0.5, 2);
    inner.position.set(0, 0.2, 0.05);
    G.add(inner);

    // ---- the base: floor, walls, velvet lining, the brass seam on its rim
    const base = new THREE.Group(); G.add(base);
    base.add(shadow(new THREE.Mesh(slab(W, D, R, FLOOR, 0), leather)));
    base.add(shadow(new THREE.Mesh(slab(W, D, R, HB - FLOOR - 0.004, FLOOR, T), leather)));
    base.add(new THREE.Mesh(slab(W - 0.002, D - 0.002, R, 0.004, HB - 0.004, T - 0.001), darkBrass));
    base.add(new THREE.Mesh(slab(W - 2 * T + 0.0004, D - 2 * T + 0.0004, R - T * 0.7, LINE_Y - FLOOR, FLOOR), velvet));
    base.add(new THREE.Mesh(slab(W - 2 * T + 0.0004, D - 2 * T + 0.0004, R - T * 0.7, HB - LINE_Y - 0.006, LINE_Y, 0.0025), velvet));
    // a dark stitched welt round the bottom edge
    base.add(new THREE.Mesh(slab(W + 0.002, D + 0.002, R + 0.001, 0.005, 0.004, 0.003), edge));

    // ---- brass corner caps (bottom of the base, top of the lid)
    const cap = new THREE.SphereGeometry(0.0125, 10, 8);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const m = new THREE.Mesh(cap, brass);
      m.position.set(sx * (W / 2 - 0.007), 0.0125, sz * (D / 2 - 0.007));
      m.scale.set(1, 0.8, 1);
      base.add(m);
    }

    // ---- the handle: folded down against the front, on two brass mounts
    const fz = D / 2;
    for (const sx of [-1, 1]) {
      const m = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.014, 0.008), brass));
      m.position.set(sx * 0.07, HB - 0.014, fz + 0.004);
      base.add(m);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0055, 0.0018, 6, 12), brass);
      ring.position.set(sx * 0.07, HB - 0.02, fz + 0.01); ring.rotation.y = Math.PI / 2;
      base.add(ring);
    }
    const hc = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.07, HB - 0.022, fz + 0.011), new THREE.Vector3(-0.066, HB - 0.044, fz + 0.019),
      new THREE.Vector3(-0.034, HB - 0.054, fz + 0.022), new THREE.Vector3(0.034, HB - 0.054, fz + 0.022),
      new THREE.Vector3(0.066, HB - 0.044, fz + 0.019), new THREE.Vector3(0.07, HB - 0.022, fz + 0.011),
    ]);
    base.add(shadow(new THREE.Mesh(new THREE.TubeGeometry(hc, 24, 0.0068, 8, false), leather)));

    // ---- the combination: three wheels in a brass housing, centre front
    const hous = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.084, 0.032, 0.006), brass));
    hous.position.set(0, HB - 0.02, fz + 0.003); base.add(hous);
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.066, 0.018, 0.002), new THREE.MeshStandardMaterial({ color: 0x0a0806, roughness: 1 }));
    slot.position.set(0, HB - 0.02, fz + 0.0061); base.add(slot);
    const dialMat = new THREE.MeshStandardMaterial({ map: dialTexture(), roughness: 0.4, metalness: 0.4 });
    const wheelGeo = new THREE.CylinderGeometry(0.0105, 0.0105, 0.016, 20, 1, false);
    this.wheels = [];
    for (let k = 0; k < 3; k++) {
      const pivot = new THREE.Group();
      pivot.position.set((k - 1) * 0.0205, HB - 0.02, fz + 0.0052);
      const m = new THREE.Mesh(wheelGeo, [dialMat, brass, brass]);
      m.rotation.z = -Math.PI / 2;           // the wheel's axis runs along x
      pivot.add(m);
      base.add(pivot);
      this.wheels.push({ pivot, from: 0, to: 0, angle: 0 });
      pivot.rotation.x = this._wheelAngle(this.digits[k]);
    }
    // a tiny pointer over the wheels
    const ptr = new THREE.Mesh(new THREE.BoxGeometry(0.066, 0.0014, 0.002), darkBrass);
    ptr.position.set(0, HB - 0.0045, fz + 0.0072); base.add(ptr);

    // ---- the two latches: a plate on the base, a lever that flips forward
    this.levers = [];
    for (const sx of [-1, 1]) {
      const plate = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.03, 0.004), brass));
      plate.position.set(sx * 0.152, HB - 0.019, fz + 0.002); base.add(plate);
      const pivot = new THREE.Group();
      pivot.position.set(sx * 0.152, HB - 0.031, fz + 0.0055);
      const lever = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.04, 0.003), brass));
      lever.position.y = 0.02;               // from its pivot up across the seam
      pivot.add(lever);
      const knob = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.004, 0.003), darkBrass);
      knob.position.set(0, 0.034, 0.002); pivot.add(knob);
      base.add(pivot);
      this.levers.push(pivot);
    }

    // ---- the lid: hinged on the back top edge
    const lid = new THREE.Group();
    lid.position.set(0, HB, -D / 2);
    G.add(lid);
    this.lid = lid;
    const L = new THREE.Group(); L.position.z = D / 2;     // lid content, centred
    lid.add(L);
    L.add(shadow(new THREE.Mesh(slab(W, D, R, HL - FLOOR - 0.003, 0.003, T), leather)));
    L.add(shadow(new THREE.Mesh(slab(W, D, R, FLOOR, HL - FLOOR), leather)));
    L.add(new THREE.Mesh(slab(W - 0.002, D - 0.002, R, 0.003, 0, T - 0.001), darkBrass));
    L.add(new THREE.Mesh(slab(W - 2 * T + 0.0004, D - 2 * T + 0.0004, R - T * 0.7, 0.003, HL - FLOOR - 0.003), velvet));
    L.add(new THREE.Mesh(slab(W - 2 * T + 0.0004, D - 2 * T + 0.0004, R - T * 0.7, HL - FLOOR - 0.006, 0.003, 0.0025), velvet));
    // a document pocket sewn into the lid's lining
    const pocket = new THREE.Mesh(new THREE.BoxGeometry(W - 2 * T - 0.03, 0.002, (D - 2 * T) * 0.55), new THREE.MeshStandardMaterial({ color: 0x480810, roughness: 1 }));
    pocket.position.set(0, HL - FLOOR - 0.0045, (D - 2 * T) * 0.18); L.add(pocket);
    const pocketEdge = new THREE.Mesh(new THREE.BoxGeometry(W - 2 * T - 0.03, 0.003, 0.003), darkBrass);
    pocketEdge.position.set(0, HL - FLOOR - 0.0048, (D - 2 * T) * 0.18 - (D - 2 * T) * 0.275); L.add(pocketEdge);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const m = new THREE.Mesh(cap, brass);
      m.position.set(sx * (W / 2 - 0.007), HL - 0.0125 * 0.8 + 0.001, sz * (D / 2 - 0.007));
      m.scale.set(1, 0.8, 1); L.add(m);
    }
    // the latches' catches on the lid's front
    for (const sx of [-1, 1]) {
      const c = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.014, 0.004), brass));
      c.position.set(sx * 0.152, 0.009, D / 2 + 0.002); L.add(c);
    }
    // a small brass plate on top, engraved
    const plaque = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.0015, 0.022), brass);
    plaque.position.set(0, HL + 0.0006, D / 2 - 0.05); L.add(plaque);
    // the hinges along the back
    for (const sx of [-0.13, 0.13]) {
      const hg = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0042, 0.05, 10), brass);
      hg.rotation.z = Math.PI / 2; hg.position.set(sx, HB, -D / 2 - 0.002); G.add(hg);
    }

    // ---- the bills: one instance each, resting in a slot or in flight
    const billTex = billTexture();
    const face = new THREE.MeshStandardMaterial({ map: billTex, roughness: 0.92, color: 0xc8c8c0 });
    const paper = new THREE.MeshStandardMaterial({ color: 0xa8b098, roughness: 0.95 });
    this.bills = new THREE.InstancedMesh(new THREE.BoxGeometry(BILL.w, BILL.t * 0.92, BILL.d), [paper, paper, face, face, paper, paper], MAX_BILLS);
    this.bills.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.bills.castShadow = false; this.bills.receiveShadow = true;
    this.bills.frustumCulled = false;
    G.add(this.bills);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(1, 1, 1);
    this._zero = new THREE.Matrix4().makeScale(0, 0, 0);
  }

  // the wheel's turn that shows digit d square in the window (see
  // dialTexture): ten digits round the band, one tenth of a turn each
  // (measured on the rendered lock: this centres the digit in the window)
  _wheelAngle(d) { return -2 * Math.PI * d / 10; }

  // where bill i rests (in the case's own frame)
  _rest(i) {
    const [sx, sz] = SLOTS[i % SLOTS.length];
    const lvl = Math.floor(i / SLOTS.length);
    return {
      x: sx + (hash(i, 1) - 0.5) * 0.004,
      y: LINE_Y + BILL.t * (lvl + 0.5),
      z: sz + (hash(i, 2) - 0.5) * 0.0016,
      ry: (hash(i, 3) - 0.5) * 0.024,
    };
  }
  _set(i, x, y, z, rx, ry, rz) {
    this._p.set(x, y, z);
    this._q.setFromEuler(this._e.set(rx, ry, rz));
    this._m.compose(this._p, this._q, this._s);
    this.bills.setMatrixAt(i, this._m);
  }
  _layBills() {
    for (let i = 0; i < MAX_BILLS; i++) {
      if (i < this.count) { const r = this._rest(i); this._set(i, r.x, r.y, r.z, 0, r.ry, 0); } else this.bills.setMatrixAt(i, this._zero);
    }
    this.bills.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------- the show
  get busy() { return this.state !== 'open' && this.state !== 'hidden'; }
  get isOpen() { return this.state === 'open'; }

  // drop in, dial 666, unlock, open. Resolves when it is open.
  open(bills) {
    this.flights = [];
    this.count = Math.max(0, Math.min(MAX_BILLS, bills | 0));
    this._layBills();
    this.group.visible = true;
    this.group.position.set(CASE_AT[0], CASE_AT[1] + OUT_Y, CASE_AT[2]);
    this.lid.rotation.x = 0;
    this.levers.forEach((l) => { l.rotation.x = 0; });
    this.digits = this.digits.map((d) => (d === 6 ? (d + 3) % 10 : d));
    this.wheels.forEach((w, k) => { w.angle = this._wheelAngle(this.digits[k]); w.pivot.rotation.x = w.angle; });
    // first the camera closes in on the felt, then the case falls into view
    this.state = 'approach'; this.t = 0; this._thud = false;
    return new Promise((res) => { this._onOpen = res; });
  }
  // close, lock, scramble, rise. Resolves once it is out of sight.
  close() {
    if (this.state === 'hidden') return Promise.resolve();
    // bills still in the air land at once (the lid never shuts on one)
    this._finishFlights();
    this.state = 'closing'; this.t = 0; this._lidFrom = this.lid.rotation.x;
    return new Promise((res) => { this._onClosed = res; });
  }

  // put bills in (n > 0) or take them out (n < 0), one by one
  addBills(n) {
    n = n | 0;
    if (!n) return;
    const now = this.clock || 0;
    if (n > 0) {
      const from = this.count, to = Math.min(MAX_BILLS, from + n);
      const k = to - from, gap = Math.max(0.022, Math.min(0.11, 2.6 / k));
      this.flights = this.flights.filter((f) => f.i < from || f.i >= to);
      for (let i = from; i < to; i++) this.flights.push({ i, kind: 'in', t0: now + (i - from) * gap, dur: 0.62 });
      this.count = to;
    } else {
      const from = this.count, to = Math.max(0, from + n);
      const k = from - to, gap = Math.max(0.022, Math.min(0.11, 2.2 / k));
      // the top of each stack goes first (last in, first out)
      for (let i = from - 1, j = 0; i >= to; i--, j++) {
        this.flights = this.flights.filter((f) => f.i !== i);
        this.flights.push({ i, kind: 'out', t0: now + j * gap, dur: 0.75 });
      }
      this.count = to;
    }
  }
  get flying() { return this.flights.length; }
  _finishFlights() {
    for (const f of this.flights) {
      if (f.kind === 'in') { const r = this._rest(f.i); this._set(f.i, r.x, r.y, r.z, 0, r.ry, 0); } else this.bills.setMatrixAt(f.i, this._zero);
    }
    this.flights = [];
    this.bills.instanceMatrix.needsUpdate = true;
  }

  // A bill in the air keeps to its own lane, straight over its stack: the
  // lanes are wider apart than a bill (columns by 0.038 m, rows by 0.004 m)
  // and a bill only rocks about its long axis, which never widens it, so no
  // two bills in the air ever pass through each other, the walls or the lid.
  _flight(f, now) {
    const k = clamp01((now - f.t0) / f.dur);
    const r = this._rest(f.i);
    const i = f.i, ph = hash(i, 4) * 6.28;
    const topY = HB + 0.33 + hash(i, 6) * 0.06;
    const lane = (x, y, z, rock, sway) => {
      // rocking about the long (x) axis: tilts the bill, narrows it in z;
      // a little roll about z (narrows it in x) and a small sway along x,
      // within the column's clearance
      const rx = Math.sin(now * 9 + ph) * 0.45 * rock;
      const rz = Math.sin(now * 6.5 + ph * 1.3) * 0.22 * rock;
      this._set(i, x + Math.sin(now * 5 + ph) * 0.012 * sway, y, z, rx, r.ry, rz);
    };
    if (f.kind === 'in') {
      if (now < f.t0) { this.bills.setMatrixAt(i, this._zero); return false; }
      // it floats down, rocking less as it comes, and settles flat on its stack
      const y = Math.max(r.y, topY + (r.y - topY) * ease.outC(k));
      const b = clamp01((y - r.y) / (HB + 0.05 - r.y));
      lane(r.x, y, r.z, b, b);
      if (k >= 1) { this._set(i, r.x, r.y, r.z, 0, r.ry, 0); if (this.audio && hash(i, 7) < 0.35) this.audio.billDrop && this.audio.billDrop(); return true; }
      return false;
    }
    // out: it lifts off the top of its stack and rises up out of sight
    if (now < f.t0) return false;
    const y = r.y + (topY + 0.42 - r.y) * ease.inQ(k);
    const b = clamp01((y - r.y) / (HB + 0.05 - r.y));
    lane(r.x, y, r.z, b, b);
    if (k >= 1) { this.bills.setMatrixAt(i, this._zero); return true; }
    return false;
  }

  update(dt) {
    this.clock = (this.clock || 0) + dt;
    if (this.state === 'hidden') return;
    this.t += dt;
    const G = this.group, t = this.t;
    const tick = (k) => this.audio && (this.audio.dial ? this.audio.dial(k) : this.audio.tick && this.audio.tick(k)); // the dial's detents
    switch (this.state) {
      case 'approach':
        if (t > 0.8) { this.state = 'dropping'; this.t = 0; }
        break;
      case 'dropping': {
        // it falls (gravity), lands with a thud and settles with a small bounce
        const FALL = 0.55;
        let y;
        if (t < FALL) y = OUT_Y * (1 - ease.inQ(t / FALL));
        else {
          if (!this._thud) { this._thud = true; this.audio && this.audio.caseThud && this.audio.caseThud(); this.world.fx && (this.world.fx.shake = Math.max(this.world.fx.shake || 0, 0.25)); }
          const u = t - FALL;
          y = Math.abs(Math.sin(u * 14)) * 0.012 * Math.exp(-u * 9);
        }
        G.position.y = CASE_AT[1] + y;
        if (t > FALL + 0.45) {
          G.position.y = CASE_AT[1];
          this.state = 'unlocking'; this.t = 0;
          // each wheel: a turn or two and then to 6, one after the other
          this.wheels.forEach((w, k) => {
            w.from = w.pivot.rotation.x;
            const turns = 1 + k * 0.5;
            let to = this._wheelAngle(6) - Math.PI * 2 * Math.ceil(turns);
            while (to > w.from - Math.PI * 2 * turns) to -= Math.PI * 2;
            w.to = to; w.start = k * 0.38; w.dur = 0.85; w.last = Math.floor(w.from / (Math.PI / 5));
          });
        }
        break;
      }
      case 'unlocking': {
        let done = true;
        this.wheels.forEach((w, k) => {
          const kk = clamp01((t - w.start) / w.dur);
          if (kk < 1) done = false;
          const a = w.from + (w.to - w.from) * ease.outC(kk);
          w.pivot.rotation.x = a;
          const step = Math.floor(a / (Math.PI / 5));
          if (step !== w.last) { w.last = step; tick(k === 2); }
        });
        const latchT = 0.38 * 2 + 0.85 + 0.15;
        if (done) this.digits = [6, 6, 6];
        // the latches spring forward once the last wheel shows 6
        if (t > latchT) {
          const kk = clamp01((t - latchT) / 0.16);
          if (!this._snapped) { this._snapped = true; this.audio && this.audio.latch && this.audio.latch(); }
          this.levers.forEach((l) => { l.rotation.x = 1.15 * ease.outBack(kk); });
          if (kk >= 1) { this._snapped = false; this.state = 'opening'; this.t = 0; this.audio && this.audio.lidCreak && this.audio.lidCreak(); }
        }
        break;
      }
      case 'opening': {
        const kk = clamp01(t / 1.15);
        this.lid.rotation.x = -OPEN * ease.inOut(kk) - Math.sin(clamp01((t - 1.15) / 0.3) * Math.PI) * 0.03;
        if (t > 1.45) { this.lid.rotation.x = -OPEN; this.state = 'open'; this.t = 0; const r = this._onOpen; this._onOpen = null; r && r(); }
        break;
      }
      case 'closing': {
        const kk = clamp01(t / 0.8);
        this.lid.rotation.x = this._lidFrom * (1 - ease.inQ(kk));
        if (kk >= 1 && !this._shut) { this._shut = true; this.audio && this.audio.caseThud && this.audio.caseThud(0.5); }
        if (t > 0.85) {
          const k2 = clamp01((t - 0.85) / 0.14);
          if (!this._snapped) { this._snapped = true; this.audio && this.audio.latch && this.audio.latch(); }
          this.levers.forEach((l) => { l.rotation.x = 1.15 * (1 - ease.inQ(k2)); });
        }
        if (t > 1.05 && !this._scrambled) {
          // the dials spin off 666 to anything else
          this._scrambled = true;
          this.digits = this.digits.map(() => { let d; do d = Math.floor(Math.random() * 10); while (d === 6); return d; });
          this.wheels.forEach((w, k) => { w.from = w.pivot.rotation.x; w.to = this._wheelAngle(this.digits[k]) + Math.PI * 2 * (1 + k); while (w.to < w.from) w.to += Math.PI * 2; w.start = 1.05 + k * 0.08; w.dur = 0.5; w.last = Math.floor(w.from / (Math.PI / 5)); });
        }
        if (this._scrambled) this.wheels.forEach((w, k) => {
          const kk2 = clamp01((t - w.start) / w.dur);
          const a = w.from + (w.to - w.from) * ease.outC(kk2);
          w.pivot.rotation.x = a;
          const step = Math.floor(a / (Math.PI / 5));
          if (step !== w.last) { w.last = step; if (k === 0) tick(true); }
        });
        if (t > 1.75) { this._shut = this._snapped = this._scrambled = false; this.state = 'rising'; this.t = 0; }
        break;
      }
      case 'rising': {
        const kk = clamp01(t / 0.75);
        G.position.y = CASE_AT[1] + OUT_Y * ease.inQ(kk);
        if (kk >= 1) { G.visible = false; this.state = 'hidden'; const r = this._onClosed; this._onClosed = null; r && r(); }
        break;
      }
      default: break;
    }
    // the money in the air
    if (this.flights.length) {
      const now = this.clock;
      this.flights = this.flights.filter((f) => !this._flight(f, now));
      this.bills.instanceMatrix.needsUpdate = true;
    }
  }
}

// where to look from while the case is out: close in over your side of the table
// while the dials turn, the camera leans in on the lock
export const LOCK_VIEW = { pos: [CASE_AT[0] + 0.045, TT + 0.17, CASE_AT[2] + D / 2 + 0.26], look: [CASE_AT[0] + 0.045, TT + HB - 0.025, CASE_AT[2] + D / 2], fov: 40 };
// (panned a little right: the case sits left of centre, clear of the controls)
export const VAULT_VIEW = { pos: [CASE_AT[0] + 0.085, TT + 0.5, CASE_AT[2] + 0.64], look: [CASE_AT[0] + 0.085, TT + 0.09, CASE_AT[2] - 0.07], fov: 48 };
export { PER_SLOT };
