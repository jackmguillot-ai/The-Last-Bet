// THE LAST BET, the room itself, in 3D: walls, floor and ceiling with their
// own painted surfaces, the oval table with its torn felt and padded rail,
// the bar with bottles, mirror and stools, the neon sign, the window with
// rain and lightning, the clock that ticks backwards, the TV, the shrine,
// the chained door under its EXIT sign, security cameras, pipes, curtains,
// notices, a deer skull, cobwebs, floor clutter and the table's own clutter.
// Lights live here too; update() drives them from the shared fx values.
import * as THREE from '../vendor/three/three.module.js';
import { ROOM, TABLE, LAMP_POS, SLOT_ANG, seatFrame } from './layout3d.js';
import { lathe, sweepEllipse, roundedBox, extrude, tube, std, glow, place, shadowed } from './geom.js';
import {
  wallTexture, floorTexture, ceilingTexture, feltTexture, woodTexture, leatherTexture, doorTexture,
  textTexture, noticeTexture, WAINSCOT_H,
} from './textures.js';
import { seededRandom, fbm } from '../render/noise.js';
import { NEON_LETTER_COUNT } from './fx.js';

const { x0: X0, x1: X1, z0: Z0, z1: Z1, h: RH } = ROOM;
const TT = TABLE.top;

export const WINDOW = { x: 0, y0: 1.72, y1: 2.72, w: 1.2 };
export const DOOR = { x: -1.45, w: 0.9, h: 2.05 };
export const BAR = { x0: 0.75, x1: X1 - 0.02, depth: 0.58, top: 1.08 };
export const NEON_POS = [2.08, 2.62, Z0 + 0.06];
export const CAMS = [[X0 + 0.18, RH - 0.25, Z0 + 0.2], [X1 - 0.18, RH - 0.25, Z0 + 0.2]];
export const TV_POS = [X0 + 0.3, 1.22, -1.55];

export class Bar {
  constructor() {
    this.group = new THREE.Group();
    this.anim = [];     // (t, fx, dt) => void
    this.rnd = seededRandom(1999);
    this.tex = {};
  }

  build() {
    const g = this.group;
    this.tex.wood = woodTexture(3, '#3a2216');
    this.tex.woodDark = woodTexture(5, '#22130b');
    this.tex.leather = leatherTexture();
    this.mWood = std({ map: this.tex.wood.map, bumpMap: this.tex.wood.bumpMap, bumpScale: 1.2, roughnessMap: this.tex.wood.roughnessMap, roughness: 0.75 });
    this.mWoodDark = std({ map: this.tex.woodDark.map, bumpMap: this.tex.woodDark.bumpMap, bumpScale: 1, roughnessMap: this.tex.woodDark.roughnessMap, roughness: 0.6 });
    this.mBrass = std({ color: 0x9a7a3a, metalness: 1, roughness: 0.38 });
    this.mIron = std({ color: 0x2a2624, metalness: 0.8, roughness: 0.6 });
    this.mRust = std({ color: 0x4a3426, metalness: 0.6, roughness: 0.8 });
    this.mGlass = std({ color: 0x6a7a70, metalness: 0, roughness: 0.08, transparent: true, opacity: 0.32, depthWrite: false });
    this._room();
    this._table();
    this._window();
    this._door();
    this._clockAndShrine();
    this._sconce();
    this._tv();
    this._bar();
    this._neon();
    this._cameras();
    this._pipes();
    this._notices();
    this._clutter();
    this._lights();
    return g;
  }

  update(t, fx, dt) { for (const f of this.anim) f(t, fx, dt); }

  // ------------------------------------------------------------ the room
  _room() {
    const g = this.group;
    const W = X1 - X0, D = Z1 - Z0;
    const wallMat = (tx) => std({ map: tx.map, bumpMap: tx.bumpMap, bumpScale: 2, roughnessMap: tx.roughnessMap, roughness: 1 });
    const back = wallTexture(W, RH, 11, { drips: [{ x: 0.55, y: 2.1, n: 5, w: 0.05, len: 0.6 }, { x: 2.9, y: 1.9, n: 4, w: 0.04, len: 0.5 }] });
    const left = wallTexture(D, RH, 23, { drips: [{ x: 1.7, y: 2.4, n: 3, w: 0.04, len: 0.7 }] });
    const right = wallTexture(D, RH, 37, {});
    const front = wallTexture(W, RH, 41, { drips: [{ x: 4.4, y: 2.0, n: 4, w: 0.05, len: 0.8 }] });
    const wall = (tx, w, x, z, ry) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, RH), wallMat(tx));
      m.position.set(x, RH / 2, z); m.rotation.y = ry; m.receiveShadow = true;
      g.add(m);
    };
    wall(back, W, 0, Z0, 0);
    wall(front, W, 0, Z1, Math.PI);
    wall(left, D, X0, (Z0 + Z1) / 2, Math.PI / 2);
    wall(right, D, X1, (Z0 + Z1) / 2, -Math.PI / 2);
    const fl = floorTexture(W, D);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), std({ map: fl.map, bumpMap: fl.bumpMap, bumpScale: 2, roughnessMap: fl.roughnessMap }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, (Z0 + Z1) / 2); floor.receiveShadow = true;
    g.add(floor);
    const cl = ceilingTexture(W, D);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), std({ map: cl.map, bumpMap: cl.bumpMap, roughness: 0.95 }));
    ceil.rotation.x = Math.PI / 2; ceil.position.set(0, RH, (Z0 + Z1) / 2);
    g.add(ceil);
    // beams across the ceiling
    for (const z of [-2.1, -0.6, 0.9]) {
      const b = new THREE.Mesh(roundedBox(W, 0.2, 0.16, 0.01, 1), this.mWoodDark);
      b.position.set(0, RH - 0.1, z); b.castShadow = true; b.receiveShadow = true; g.add(b);
    }
    // the chair rail and skirting stand proud of the walls
    const rail = (len, x, z, ry, y, h, d) => {
      const m = new THREE.Mesh(roundedBox(len, h, d, 0.006, 1), this.mWood);
      m.position.set(x, y, z); m.rotation.y = ry; m.receiveShadow = true; g.add(m);
    };
    for (const [len, x, z, ry] of [[W, 0, Z0, 0], [W, 0, Z1, 0], [D, X0, (Z0 + Z1) / 2, Math.PI / 2], [D, X1, (Z0 + Z1) / 2, Math.PI / 2]]) {
      rail(len, x, z, ry, WAINSCOT_H - 0.03, 0.05, 0.05);
      rail(len, x, z, ry, 0.06, 0.12, 0.035);
      rail(len, x, z, ry, RH - 0.04, 0.08, 0.06); // crown
    }
    // cobwebs in the high corners
    for (const [x, z, sx, sz] of [[X0, Z0, 1, 1], [X1, Z0, -1, 1], [X0, Z1, 1, -1], [X0, -0.6, 1, 0]]) this._cobweb(x, RH - 0.08, z, sx, sz);
  }

  _cobweb(x, y, z, sx, sz) {
    const pts = [];
    const rnd = this.rnd;
    const rays = 7, R = 0.35 + rnd() * 0.2;
    const dir = (k) => {
      const a = (k / (rays - 1)) * Math.PI / 2;
      // fan between the wall(s) and down
      if (sz === 0) return [sx * Math.cos(a) * 0.15, -Math.sin(a), Math.cos(a) * 0.9];
      return [sx * Math.cos(a) * 0.7, -Math.sin(a) * 0.8, sz * Math.cos(a) * 0.7 * (1 - k / rays)];
    };
    const ray = [];
    for (let k = 0; k < rays; k++) { const d = dir(k); ray.push(d); pts.push(x, y, z, x + d[0] * R, y + d[1] * R, z + d[2] * R); }
    for (let ring = 1; ring <= 6; ring++) {
      const r = (ring / 6) * R * (0.9 + rnd() * 0.1);
      for (let k = 0; k < rays - 1; k++) {
        const a = ray[k], b = ray[k + 1], sag = 0.015 * ring;
        pts.push(x + a[0] * r, y + a[1] * r - sag * 0.2, z + a[2] * r, x + b[0] * r, y + b[1] * r - sag, z + b[2] * r);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.group.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x8a8278, transparent: true, opacity: 0.35 })));
  }

  // ------------------------------------------------------------ the table
  _table() {
    const g = this.group;
    const { rx, rz, rail } = TABLE;
    const felt = feltTexture(rx, rz);
    this.feltTex = felt;
    const shape = new THREE.Shape(); shape.absellipse(0, 0, rx, rz, 0, Math.PI * 2, false, 0);
    const top = new THREE.ShapeGeometry(shape, 96);
    // uv across the ellipse's bounding box
    const p = top.attributes.position, uv = top.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) / rx + 1) / 2, 1 - (p.getY(i) / rz + 1) / 2);
    const feltM = new THREE.Mesh(top, std({ map: felt.map, bumpMap: felt.bumpMap, bumpScale: 0.8, roughness: 0.95 }));
    feltM.rotation.x = -Math.PI / 2; feltM.position.y = TT; feltM.receiveShadow = true;
    g.add(feltM);
    // brass bead between felt and rail
    const bead = new THREE.Mesh(sweepEllipse([[0, -0.004], [0.008, 0], [0.008, 0.006], [0, 0.008]], rx, rz, TT, 160), this.mBrass);
    g.add(bead);
    // padded leather rail: a fat rounded cushion, tufted every few cm
    const prof = [];
    for (let i = 0; i <= 14; i++) { const a = Math.PI - (i / 14) * Math.PI; prof.push([rail / 2 + 0.004 + Math.cos(a) * rail / 2, 0.02 + Math.sin(a) * 0.05]); }
    prof.push([rail + 0.004, -0.02], [0.01, -0.03]);
    const lt = this.tex.leather;
    const leatherM = std({ map: lt.map, bumpMap: lt.bumpMap, bumpScale: 1.5, roughnessMap: lt.roughnessMap, roughness: 0.7 });
    const railG = sweepEllipse(prof, rx, rz, TT, 200);
    // tufting: pinch the cushion's top at regular intervals
    const rp = railG.attributes.position;
    for (let i = 0; i < rp.count; i++) {
      const x = rp.getX(i), y = rp.getY(i), z = rp.getZ(i);
      const a = Math.atan2(z / rz, x / rx);
      const pinch = Math.pow(Math.max(0, Math.cos(a * 36)), 24) * 0.012;
      if (y > TT + 0.03) rp.setY(i, y - pinch * (y - TT - 0.02) / 0.05);
    }
    railG.computeVertexNormals();
    const railM = new THREE.Mesh(railG, leatherM); railM.castShadow = true; railM.receiveShadow = true;
    g.add(railM);
    // wooden apron under the rail
    const apron = new THREE.Mesh(sweepEllipse([[rail - 0.01, -0.02], [rail - 0.01, -0.13], [rail - 0.04, -0.15], [0.02, -0.15], [0.02, -0.03]], rx, rz, TT, 160), this.mWoodDark);
    apron.castShadow = true; apron.receiveShadow = true; g.add(apron);
    // the underside, so nothing sees through the table
    const under = new THREE.Mesh(new THREE.ShapeGeometry(shape, 64), std({ color: 0x0c0806, roughness: 1 }));
    under.rotation.x = Math.PI / 2; under.position.y = TT - 0.15; g.add(under);
    // two heavy turned pedestals on clawed bases
    for (const x of [-0.62, 0.62]) {
      const ped = new THREE.Mesh(lathe([[0.001, 0], [0.16, 0.0], [0.17, 0.04], [0.1, 0.07], [0.075, 0.14], [0.11, 0.24], [0.06, 0.36], [0.055, 0.5], [0.08, 0.58], [0.12, TT - 0.15], [0.001, TT - 0.15]], 20), this.mWoodDark);
      ped.position.x = x; ped.castShadow = true; ped.receiveShadow = true; g.add(ped);
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI / 2 + Math.PI / 4;
        const claw = new THREE.Mesh(tube([[0, 0.12, 0], [Math.cos(a) * 0.2, 0.08, Math.sin(a) * 0.2], [Math.cos(a) * 0.3, 0.03, Math.sin(a) * 0.3]], 0.03, 10, 8), this.mWoodDark);
        claw.position.x = x; claw.castShadow = true; g.add(claw);
      }
    }
  }

  // ------------------------------------------------------------ window
  _window() {
    const g = this.group;
    const { x, y0, y1, w } = WINDOW;
    const h = y1 - y0, z = Z0 + 0.012;
    // night outside: animated rain on the glass
    const RC = document.createElement('canvas'); RC.width = 160; RC.height = 136;
    const rtx = new THREE.CanvasTexture(RC); rtx.colorSpace = THREE.SRGBColorSpace;
    const out = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: rtx, toneMapped: false }));
    out.position.set(x, (y0 + y1) / 2, z);
    g.add(out);
    const drops = Array.from({ length: 140 }, () => ({ x: Math.random() * 160, y: Math.random() * 136, v: 60 + Math.random() * 90, l: 4 + Math.random() * 8 }));
    const beads = Array.from({ length: 60 }, () => ({ x: Math.random() * 160, y: Math.random() * 136, r: 0.6 + Math.random() * 1.4, v: Math.random() < 0.2 ? 6 + Math.random() * 14 : 0 }));
    let acc = 0;
    this.anim.push((t, fx, dt) => {
      acc += dt;
      if (acc < 1 / 30) return;
      const step = acc; acc = 0;
      const c = RC.getContext('2d');
      const L = fx.lightning;
      const gr = c.createLinearGradient(0, 0, 0, 136);
      gr.addColorStop(0, `rgb(${10 + L * 160},${16 + L * 170},${30 + L * 200})`);
      gr.addColorStop(1, `rgb(${5 + L * 80},${8 + L * 90},${16 + L * 120})`);
      c.fillStyle = gr; c.fillRect(0, 0, 160, 136);
      // the town across the street: a few dead windows, two lit
      c.fillStyle = `rgb(${4 + L * 40},${5 + L * 40},${8 + L * 50})`;
      c.fillRect(0, 70, 50, 66); c.fillRect(56, 58, 46, 78); c.fillRect(110, 80, 50, 56);
      c.fillStyle = 'rgba(200,150,70,0.55)'; c.fillRect(70, 70, 5, 6); c.fillRect(128, 92, 4, 5);
      c.fillStyle = 'rgba(120,40,30,0.4)'; c.fillRect(20, 84, 4, 5);
      if (L > 0.3) { // the bolt itself
        c.strokeStyle = `rgba(230,240,255,${L})`; c.lineWidth = 1.5; c.beginPath();
        let bx = 40 + (t * 997 % 80), by = 0; c.moveTo(bx, by);
        while (by < 70) { bx += (Math.random() - 0.5) * 18; by += 6 + Math.random() * 8; c.lineTo(bx, by); }
        c.stroke();
      }
      c.strokeStyle = 'rgba(150,170,200,0.35)'; c.lineWidth = 1;
      c.beginPath();
      for (const d of drops) {
        d.y += d.v * step; d.x -= d.v * step * 0.12;
        if (d.y > 136) { d.y = -d.l; d.x = Math.random() * 170; }
        c.moveTo(d.x, d.y); c.lineTo(d.x + d.l * 0.12, d.y - d.l);
      }
      c.stroke();
      // beads on the glass, some running
      for (const b of beads) {
        if (b.v) { b.y += b.v * step; if (b.y > 140) { b.y = -4; b.x = Math.random() * 160; } }
        c.fillStyle = 'rgba(170,190,220,0.35)'; c.beginPath(); c.arc(b.x, b.y, b.r, 0, 7); c.fill();
        c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(b.x - b.r * 0.3, b.y + b.r * 0.2, b.r * 0.6, b.r * 0.5);
      }
      rtx.needsUpdate = true;
      // the glass glows with the storm
      out.material.color.setScalar(1.3 + L * 3.5);
    });
    // frame, mullions and sill
    const fr = new THREE.Group();
    const bar = (bw, bh, bx, by, d = 0.07) => { const m = new THREE.Mesh(roundedBox(bw, bh, d, 0.008, 1), this.mWoodDark); m.position.set(bx, by, Z0 + d / 2); m.castShadow = true; m.receiveShadow = true; fr.add(m); };
    bar(w + 0.16, 0.08, x, y1 + 0.04); bar(w + 0.16, 0.06, x, y0 - 0.03);
    bar(0.08, h + 0.14, x - w / 2 - 0.04, (y0 + y1) / 2); bar(0.08, h + 0.14, x + w / 2 + 0.04, (y0 + y1) / 2);
    bar(0.035, h, x, (y0 + y1) / 2, 0.05); bar(w, 0.035, x, (y0 + y1) / 2, 0.05);
    const sill = new THREE.Mesh(roundedBox(w + 0.3, 0.035, 0.16, 0.01, 1), this.mWood); sill.position.set(x, y0 - 0.075, Z0 + 0.08); sill.castShadow = true; sill.receiveShadow = true; fr.add(sill);
    // a cracked pane: a few dark lines over the glass
    const crack = new THREE.BufferGeometry();
    const cp = [], cx0 = x + 0.28, cy0 = y0 + 0.7;
    for (let k = 0; k < 6; k++) { const a = k * 1.05 + 0.3; let px = cx0, py = cy0; for (let s = 0; s < 4; s++) { const nx = px + Math.cos(a + (Math.random() - 0.5)) * 0.04, ny = py + Math.sin(a + (Math.random() - 0.5)) * 0.04; cp.push(px, py, Z0 + 0.016, nx, ny, Z0 + 0.016); px = nx; py = ny; } }
    crack.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3));
    fr.add(new THREE.LineSegments(crack, new THREE.LineBasicMaterial({ color: 0x0a0a0c })));
    this.group.add(fr);
    // heavy velvet curtains, drawn back and tied
    const velvet = std({ color: 0x3a0c0e, roughness: 0.85 });
    for (const side of [-1, 1]) {
      const cw = 0.42, ch = h + 0.55;
      const geo = new THREE.PlaneGeometry(cw, ch, 28, 30);
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const u = p.getX(i) / cw + 0.5, v = p.getY(i) / ch + 0.5; // v: 0 bottom, 1 top
        // gathered at the tie (v = 0.35): pinch toward the window edge
        const tie = Math.exp(-Math.pow((v - 0.38) / 0.18, 2));
        const xx = (u - 0.5) * cw * (1 - tie * 0.55);
        const fold = Math.sin(u * Math.PI * 7 + v * 0.8) * 0.025 * (1 + tie);
        p.setXYZ(i, xx + side * tie * 0.05, p.getY(i), fold + 0.04);
      }
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, velvet.clone());
      m.material.side = THREE.DoubleSide;
      m.position.set(x + side * (w / 2 + 0.16), y0 + ch / 2 - 0.35, Z0 + 0.03);
      m.castShadow = true; m.receiveShadow = true;
      this.group.add(m);
      const tieback = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.012, 8, 20), this.mBrass);
      tieback.position.set(x + side * (w / 2 + 0.14), y0 + 0.02, Z0 + 0.08); tieback.rotation.y = Math.PI / 2;
      this.group.add(tieback);
    }
    const rod = new THREE.Mesh(tube([[x - w / 2 - 0.42, y1 + 0.18, Z0 + 0.08], [x + w / 2 + 0.42, y1 + 0.18, Z0 + 0.08]], 0.014, 4, 8), this.mBrass);
    this.group.add(rod);
    // light that comes in when it flashes
    const flash = new THREE.SpotLight(0xb8c8ff, 0, 9, 0.9, 0.8, 1.2);
    flash.position.set(x, (y0 + y1) / 2, Z0 - 0.4);
    flash.target.position.set(0, 0.6, 0.6);
    this.group.add(flash, flash.target);
    this.anim.push((t, fx) => { flash.intensity = fx.lightning * 60; });
  }

  // ------------------------------------------------------------ door
  _door() {
    const g = this.group;
    const { x, w, h } = DOOR;
    const dt = doorTexture();
    const slab = new THREE.Mesh(roundedBox(w, h, 0.05, 0.008, 2), std({ map: dt.map, bumpMap: dt.bumpMap, bumpScale: 3, roughnessMap: dt.roughnessMap, metalness: 0.4 }));
    slab.position.set(x, h / 2, Z0 + 0.03); slab.castShadow = true; slab.receiveShadow = true; g.add(slab);
    // frame
    for (const [bw, bh, bx, by] of [[w + 0.2, 0.1, x, h + 0.05], [0.1, h + 0.1, x - w / 2 - 0.05, (h + 0.1) / 2], [0.1, h + 0.1, x + w / 2 + 0.05, (h + 0.1) / 2]]) {
      const m = new THREE.Mesh(roundedBox(bw, bh, 0.09, 0.01, 1), this.mWoodDark);
      m.position.set(bx, by, Z0 + 0.045); m.castShadow = true; m.receiveShadow = true; g.add(m);
    }
    // handle, peephole
    const knob = new THREE.Mesh(lathe([[0.001, 0], [0.012, 0], [0.012, 0.03], [0.028, 0.05], [0.03, 0.065], [0.001, 0.07]], 16), this.mBrass);
    knob.rotation.x = Math.PI / 2; knob.position.set(x + w / 2 - 0.1, 1.02, Z0 + 0.055); g.add(knob);
    const peep = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.012, 12), this.mBrass);
    peep.rotation.x = Math.PI / 2; peep.position.set(x, 1.58, Z0 + 0.06); g.add(peep);
    // chains across it, sagging, padlocked in the middle
    const links = new THREE.Group();
    const linkG = new THREE.TorusGeometry(0.022, 0.006, 6, 12);
    for (const [ya, yb] of [[1.35, 1.2], [0.85, 0.95]]) {
      const n = 26;
      for (let i = 0; i < n; i++) {
        const k = i / (n - 1);
        const px = x - w / 2 - 0.02 + k * (w + 0.04);
        const py = ya + (yb - ya) * k - Math.sin(k * Math.PI) * 0.18;
        const l = new THREE.Mesh(linkG, this.mIron);
        l.position.set(px, py, Z0 + 0.075 + (i & 1) * 0.004);
        const dydx = (yb - ya) - Math.cos(k * Math.PI) * Math.PI * 0.18;
        l.rotation.z = Math.atan2(dydx, w + 0.04);
        l.rotation.x = (i & 1) ? Math.PI / 2 : 0;
        l.castShadow = true;
        links.add(l);
      }
    }
    g.add(links);
    const lock = new THREE.Mesh(roundedBox(0.07, 0.08, 0.03, 0.008, 2), this.mRust);
    lock.position.set(x, 1.05, Z0 + 0.095); g.add(lock);
    const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.006, 6, 14, Math.PI), this.mIron);
    shackle.position.set(x, 1.09, Z0 + 0.095); g.add(shackle);
    // EXIT sign over it (red), on a bracket
    const sign = new THREE.Group();
    const box = new THREE.Mesh(roundedBox(0.4, 0.15, 0.07, 0.01, 1), std({ color: 0x1a0c0a, roughness: 0.6 }));
    sign.add(box);
    const exitTex = textTexture(128, 48, (c, W2, H2) => {
      c.fillStyle = '#1c0303'; c.fillRect(0, 0, W2, H2);
      c.fillStyle = '#fff'; c.font = 'bold 34px Silkscreen, monospace'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText('EXIT', W2 / 2, H2 / 2 + 2);
    });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.12), new THREE.MeshBasicMaterial({ map: exitTex, color: new THREE.Color(3, 0.3, 0.25), toneMapped: false }));
    face.position.z = 0.036; sign.add(face);
    sign.position.set(x, h + 0.25, Z0 + 0.06);
    g.add(sign);
    const exitLight = new THREE.PointLight(0xff3020, 0.6, 2.5, 2);
    exitLight.position.set(x, h + 0.2, Z0 + 0.3);
    g.add(exitLight);
    this.anim.push((t, fx) => { const k = fx.exit; face.material.color.setRGB(3 * k + 0.05, 0.3 * k, 0.25 * k); exitLight.intensity = 0.6 * k; });
  }

  // ------------------------------------------------------------ clock + shrine
  _clockAndShrine() {
    const g = this.group;
    const cx = -2.8, cy = 2.32, z = Z0;
    const clock = new THREE.Group();
    const caseM = new THREE.Mesh(lathe([[0.001, 0], [0.2, 0], [0.215, 0.015], [0.215, 0.045], [0.19, 0.06], [0.001, 0.06]], 32), this.mWoodDark);
    caseM.rotation.x = Math.PI / 2; caseM.castShadow = true; clock.add(caseM);
    const faceTex = textTexture(256, 256, (c) => {
      const gr = c.createRadialGradient(128, 128, 10, 128, 128, 128);
      gr.addColorStop(0, '#d8c7a4'); gr.addColorStop(0.8, '#b39e7a'); gr.addColorStop(1, '#6e5b42');
      c.fillStyle = gr; c.fillRect(0, 0, 256, 256);
      c.fillStyle = '#1a1210'; c.font = '24px Georgia, serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      const R = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
      for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; c.fillText(R[i], 128 + Math.sin(a) * 96, 128 - Math.cos(a) * 96); }
      for (let i = 0; i < 60; i++) { const a = i / 60 * Math.PI * 2; c.fillRect(128 + Math.sin(a) * 116 - 1, 128 - Math.cos(a) * 116 - 1, 2, i % 5 ? 2 : 5); }
      // a brown stain and a crack across the dial
      c.fillStyle = 'rgba(70,40,20,0.35)'; c.beginPath(); c.arc(170, 170, 40, 0, 7); c.fill();
      c.strokeStyle = 'rgba(20,10,5,0.7)'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(40, 60); c.lineTo(90, 100); c.lineTo(120, 96); c.lineTo(200, 160); c.stroke();
    });
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.18, 40), std({ map: faceTex, roughness: 0.7 }));
    face.position.z = 0.062; clock.add(face);
    const hand = (len, wid, col) => {
      const m = new THREE.Mesh(extrude([[-wid, -0.02], [wid, -0.02], [wid * 0.5, len * 0.8], [0, len], [-wid * 0.5, len * 0.8]], 0.003, 0), std({ color: col, metalness: 0.5, roughness: 0.5 }));
      m.position.z = 0.068; clock.add(m); return m;
    };
    const hH = hand(0.09, 0.008, 0x14100c), hM = hand(0.14, 0.006, 0x14100c), hS = hand(0.155, 0.002, 0x6a1010);
    hS.position.z = 0.072;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.19, 24, 8, 0, Math.PI * 2, 0, 0.5), this.mGlass);
    dome.rotation.x = Math.PI / 2; dome.position.z = 0.0; dome.scale.z = 0.4; clock.add(dome);
    clock.position.set(cx, cy, z + 0.005);
    g.add(clock);
    // pendulum case below
    const pc = new THREE.Mesh(roundedBox(0.2, 0.34, 0.07, 0.01, 1), this.mWoodDark);
    pc.position.set(cx, cy - 0.38, z + 0.035); pc.castShadow = true; g.add(pc);
    const win = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.26), std({ color: 0x080606, roughness: 0.2 }));
    win.position.set(cx, cy - 0.38, z + 0.071); g.add(win);
    const pend = new THREE.Group();
    const rod = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.2, 0.004), this.mBrass); rod.position.y = -0.1; pend.add(rod);
    const bob = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.008, 20), this.mBrass); bob.rotation.x = Math.PI / 2; bob.position.y = -0.2; pend.add(bob);
    pend.position.set(cx, cy - 0.23, z + 0.075);
    g.add(pend);
    this.anim.push((t, fx) => {
      const s = fx.clockSecond;
      hS.rotation.z = -s / 60 * Math.PI * 2;
      // stuck at ten to midnight, the minute hand shivering
      hM.rotation.z = -(50 / 60) * Math.PI * 2 + Math.sin(t * 13) * 0.004;
      hH.rotation.z = -(11.83 / 12) * Math.PI * 2;
      pend.rotation.z = Math.sin(t * Math.PI) * 0.12;
    });

    // the shrine: a shelf, a veiled saint, candles, a photograph, wax everywhere
    const sx = -2.78, sy = 1.28;
    const shelf = new THREE.Mesh(roundedBox(0.6, 0.03, 0.2, 0.006, 1), this.mWood);
    shelf.position.set(sx, sy, z + 0.1); shelf.castShadow = true; shelf.receiveShadow = true; g.add(shelf);
    for (const dx of [-0.22, 0.22]) {
      const br = new THREE.Mesh(extrude([[0, 0], [0.16, 0], [0.16, -0.02], [0.02, -0.14], [0, -0.14]], 0.02, 0.002), this.mWoodDark);
      br.rotation.y = -Math.PI / 2; br.position.set(sx + dx, sy - 0.015, z); g.add(br);
    }
    this.shrine = { x: sx, y: sy + 0.015, z: z + 0.1 };
    // candles: turned wax, drips down the sides, flames that breathe
    const wax = std({ color: 0xd8caa8, roughness: 0.6 });
    const flames = [];
    const candles = [[-0.22, 0.12, 0.05], [-0.15, 0.2, 0.08], [0.13, 0.16, 0.04], [0.21, 0.09, 0.07], [0.06, 0.07, 0.11]];
    for (const [dx, hgt, dz] of candles) {
      const r = 0.017 + this.rnd() * 0.008;
      const prof = [[0.001, 0], [r * 1.4, 0], [r * 1.3, 0.008], [r, 0.012]];
      for (let k = 1; k <= 6; k++) prof.push([r * (1 + (this.rnd() - 0.5) * 0.15), 0.012 + hgt * k / 6]);
      prof.push([r * 0.8, hgt + 0.012], [0.001, hgt + 0.006]);
      const cm = new THREE.Mesh(lathe(prof, 14), wax);
      cm.position.set(sx + dx, sy + 0.015, z + 0.02 + dz); cm.castShadow = true; g.add(cm);
      const wick = new THREE.Mesh(new THREE.CylinderGeometry(0.0015, 0.0015, 0.012, 4), std({ color: 0x0a0806 }));
      wick.position.set(sx + dx, sy + 0.015 + hgt + 0.012, z + 0.02 + dz); g.add(wick);
      const fl = new THREE.Mesh(lathe([[0.001, 0], [0.006, 0.006], [0.007, 0.014], [0.004, 0.026], [0.001, 0.036]], 10), glow(4, 1.9, 0.6));
      fl.position.set(sx + dx, sy + 0.015 + hgt + 0.014, z + 0.02 + dz);
      g.add(fl); flames.push(fl);
    }
    // the veiled saint
    this.saintAt = [sx - 0.02, sy + 0.015, z + 0.08];
    // a photograph in a frame, leaning against the wall
    const photo = textTexture(96, 128, (c) => {
      c.fillStyle = '#6a5c48'; c.fillRect(0, 0, 96, 128);
      const gr = c.createRadialGradient(48, 52, 4, 48, 60, 50); gr.addColorStop(0, '#a89878'); gr.addColorStop(1, '#3a3024');
      c.fillStyle = gr; c.fillRect(8, 8, 80, 112);
      c.fillStyle = '#2a2018'; c.beginPath(); c.ellipse(48, 52, 18, 24, 0, 0, 7); c.fill(); c.fillRect(24, 74, 48, 46);
      c.fillStyle = '#c8b898'; c.beginPath(); c.ellipse(48, 56, 11, 15, 0, 0, 7); c.fill();
      c.fillStyle = '#1a1410'; c.fillRect(42, 52, 3, 2); c.fillRect(51, 52, 3, 2); // eyes scratched out
      c.strokeStyle = '#0a0806'; c.lineWidth = 2; c.beginPath(); c.moveTo(38, 49); c.lineTo(58, 55); c.moveTo(58, 49); c.lineTo(38, 55); c.stroke();
    });
    const pf = new THREE.Group();
    pf.add(new THREE.Mesh(roundedBox(0.11, 0.14, 0.012, 0.004, 1), this.mWoodDark));
    const pm = new THREE.Mesh(new THREE.PlaneGeometry(0.085, 0.115), std({ map: photo, roughness: 0.5 })); pm.position.z = 0.007; pf.add(pm);
    pf.position.set(sx + 0.03, sy + 0.015 + 0.07, z + 0.04); pf.rotation.x = -0.15; pf.castShadow = true;
    g.add(pf);
    const candleLight = new THREE.PointLight(0xffa050, 0.5, 2.4, 2);
    candleLight.position.set(sx, sy + 0.25, z + 0.25);
    g.add(candleLight);
    this.anim.push((t) => {
      let sum = 0;
      flames.forEach((f, i) => {
        const k = 0.85 + Math.sin(t * 11 + i * 3) * 0.08 + Math.sin(t * 23.7 + i) * 0.06 + (fbm(t * 4, i, 3, 2) - 0.5) * 0.3;
        f.scale.set(1, k, 1); f.rotation.z = Math.sin(t * 3 + i) * 0.08;
        sum += k;
      });
      candleLight.intensity = 0.45 * sum / flames.length;
    });
  }

  // ------------------------------------------------------------ sconce
  _sconce() {
    const g = this.group, x = -2.12, y = 1.95;
    const plate = new THREE.Mesh(lathe([[0.001, 0], [0.05, 0], [0.055, 0.008], [0.04, 0.016], [0.001, 0.016]], 16), this.mBrass);
    plate.rotation.x = Math.PI / 2; plate.position.set(x, y, Z0); g.add(plate);
    const arm = new THREE.Mesh(tube([[x, y, Z0 + 0.01], [x, y - 0.02, Z0 + 0.09], [x, y + 0.04, Z0 + 0.14]], 0.007, 12, 6), this.mBrass); g.add(arm);
    const shade = new THREE.Mesh(lathe([[0.012, 0], [0.03, 0.01], [0.055, 0.05], [0.07, 0.09], [0.068, 0.1]], 20), new THREE.MeshStandardMaterial({ color: 0xc8a070, emissive: new THREE.Color(0.9, 0.45, 0.15), roughness: 0.5, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }));
    shade.position.set(x, y + 0.045, Z0 + 0.14); g.add(shade);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.02, 12, 8), glow(5, 2.6, 1.0)); bulb.position.set(x, y + 0.07, Z0 + 0.14); g.add(bulb);
    const L = new THREE.PointLight(0xffa860, 0.9, 3.2, 2); L.position.set(x, y + 0.1, Z0 + 0.2); g.add(L);
    this.anim.push((t, fx) => { const k = 0.85 + 0.15 * fx.lamp; L.intensity = 0.9 * k; bulb.material.color.setRGB(5 * k, 2.6 * k, 1.0 * k); shade.material.emissive.setRGB(0.9 * k, 0.45 * k, 0.15 * k); });
  }

  // ------------------------------------------------------------ TV
  _tv() {
    const g = this.group;
    const [x, y, z] = TV_POS;
    // cabinet
    const cab = new THREE.Mesh(roundedBox(0.5, 0.95, 0.8, 0.01, 1), this.mWood);
    cab.position.set(X0 + 0.25, 0.475, z); cab.castShadow = true; cab.receiveShadow = true; g.add(cab);
    for (let i = 0; i < 3; i++) {
      const d = new THREE.Mesh(roundedBox(0.02, 0.24, 0.7, 0.006, 1), this.mWoodDark); d.position.set(X0 + 0.51, 0.2 + i * 0.28, z); g.add(d);
      const k = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), this.mBrass); k.position.set(X0 + 0.53, 0.2 + i * 0.28, z); g.add(k);
    }
    // the set: a deep cabinet with a bulging tube face, turned toward the table
    const tv = new THREE.Group();
    const body = new THREE.Mesh(roundedBox(0.44, 0.38, 0.5, 0.03, 3), std({ color: 0x2a221c, roughness: 0.55, map: this.tex.woodDark.map }));
    tv.add(body);
    const bezel = new THREE.Mesh(roundedBox(0.4, 0.33, 0.02, 0.012, 2), std({ color: 0x3a3632, roughness: 0.4 })); bezel.position.set(-0.03, 0, 0.25); tv.add(bezel);
    const SC = document.createElement('canvas'); SC.width = 80; SC.height = 60;
    const stx = new THREE.CanvasTexture(SC); stx.colorSpace = THREE.SRGBColorSpace; stx.magFilter = THREE.NearestFilter;
    const screenG = new THREE.PlaneGeometry(0.31, 0.25, 8, 8);
    const sp = screenG.attributes.position;
    for (let i = 0; i < sp.count; i++) { const u = sp.getX(i) / 0.155, v = sp.getY(i) / 0.125; sp.setZ(i, (1 - u * u * 0.5 - v * v * 0.5) * 0.015); }
    screenG.computeVertexNormals();
    const screen = new THREE.Mesh(screenG, new THREE.MeshBasicMaterial({ map: stx, toneMapped: false }));
    screen.position.set(-0.04, 0.0, 0.262); tv.add(screen);
    for (let i = 0; i < 2; i++) { const kn = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.015, 0.02, 12), std({ color: 0x14100c })); kn.rotation.x = Math.PI / 2; kn.position.set(0.17, 0.06 - i * 0.07, 0.26); tv.add(kn); }
    // rabbit ears
    for (const s of [-1, 1]) {
      const ear = new THREE.Mesh(tube([[0, 0.19, -0.05], [s * 0.12, 0.42, -0.08], [s * 0.2, 0.55, -0.1]], 0.003, 6, 4), this.mIron); tv.add(ear);
    }
    const base = new THREE.Mesh(lathe([[0.001, 0.19], [0.04, 0.19], [0.03, 0.21], [0.001, 0.215]], 12), this.mIron); base.position.z = -0.05; tv.add(base);
    tv.position.set(x, y, z);
    tv.rotation.y = Math.PI / 2 - 0.35;
    tv.traverse((o) => { if (o.isMesh && o !== screen) { o.castShadow = true; o.receiveShadow = true; } });
    g.add(tv);
    const tvLight = new THREE.PointLight(0x8ab0ff, 0.6, 3.5, 2);
    tvLight.position.set(x + 0.45, y + 0.05, z + 0.15);
    g.add(tvLight);
    const ghost = (c) => { // a face in the snow, for a fraction of a second
      c.fillStyle = 'rgba(230,230,240,0.85)'; c.beginPath(); c.ellipse(40, 30, 12, 16, 0, 0, 7); c.fill();
      c.fillStyle = '#000'; c.fillRect(33, 25, 5, 4); c.fillRect(43, 25, 5, 4); c.fillRect(36, 38, 9, 3);
    };
    let acc = 0;
    const img = SC.getContext('2d').createImageData(80, 60);
    this.anim.push((t, fx, dt) => {
      acc += dt;
      if (acc < 1 / 24) return;
      acc = 0;
      const d = img.data;
      const roll = (t * 30) % 60;
      for (let i = 0, p = 0; i < d.length; i += 4, p++) {
        const yy = (p / 80) | 0;
        let v = Math.random() * 200 + 20;
        if (Math.abs(yy - roll) < 3) v += 50;
        d[i] = v * 0.85; d[i + 1] = v * 0.9; d[i + 2] = v; d[i + 3] = 255;
      }
      const c = SC.getContext('2d');
      c.putImageData(img, 0, 0);
      if (fx.tvGhost) ghost(c);
      stx.needsUpdate = true;
      const k = fx.tv;
      screen.material.color.setScalar(0.6 + k * 1.1);
      tvLight.intensity = 0.25 + k * 0.5;
    });
  }

  // ------------------------------------------------------------ the bar
  _bar() {
    const g = this.group;
    const { x0, x1, depth, top } = BAR;
    const len = x1 - x0, cx = (x0 + x1) / 2, fz = Z0 + depth;
    // counter: panelled front, a thick varnished top with a bullnose edge
    const front = new THREE.Mesh(roundedBox(len, top - 0.06, 0.06, 0.01, 1), this.mWoodDark);
    front.position.set(cx, (top - 0.06) / 2, fz - 0.03); front.castShadow = true; front.receiveShadow = true; g.add(front);
    for (let i = 0; i < 5; i++) {
      const pw = len / 5;
      const pan = new THREE.Mesh(roundedBox(pw - 0.1, top - 0.36, 0.02, 0.008, 1), this.mWood);
      pan.position.set(x0 + pw * (i + 0.5), (top - 0.06) / 2 + 0.05, fz + 0.005); pan.receiveShadow = true; g.add(pan);
    }
    const counterTop = new THREE.Mesh(roundedBox(len + 0.06, 0.06, depth + 0.08, 0.025, 3), std({ map: this.tex.wood.map, bumpMap: this.tex.wood.bumpMap, roughness: 0.25, color: 0xb89078 }));
    counterTop.position.set(cx, top - 0.03, Z0 + depth / 2 + 0.03); counterTop.castShadow = true; counterTop.receiveShadow = true; g.add(counterTop);
    const body = new THREE.Mesh(new THREE.BoxGeometry(len, top - 0.06, depth - 0.06), std({ color: 0x0a0605 }));
    body.position.set(cx, (top - 0.06) / 2, Z0 + (depth - 0.06) / 2); g.add(body);
    // brass foot rail on posts
    const fr = new THREE.Mesh(tube([[x0 + 0.05, 0.18, fz + 0.12], [x1, 0.18, fz + 0.12]], 0.02, 6, 10), this.mBrass); fr.castShadow = true; g.add(fr);
    for (let x = x0 + 0.2; x < x1; x += 0.7) { const p = new THREE.Mesh(tube([[x, 0.18, fz + 0.12], [x, 0.24, fz + 0.04], [x, 0.24, fz]], 0.01, 6, 6), this.mBrass); g.add(p); }
    // the back bar: a foxed mirror, shelves of bottles
    const mirrorTex = textTexture(256, 128, (c) => {
      c.fillStyle = '#2a2826'; c.fillRect(0, 0, 256, 128);
      const id = c.getImageData(0, 0, 256, 128), d = id.data;
      for (let i = 0; i < d.length; i += 4) {
        const x = (i / 4) % 256, y = (i / 4 / 256) | 0;
        const f = fbm(x / 18, y / 18, 71);
        const fox = f > 0.62 ? 0.4 : 1;
        const v = (40 + fbm(x / 60, y / 40, 2) * 50) * fox;
        d[i] = v; d[i + 1] = v * 0.95; d[i + 2] = v * 0.9;
      }
      c.putImageData(id, 0, 0);
    });
    const mirror = new THREE.Mesh(new THREE.PlaneGeometry(len - 0.4, 1.05), std({ map: mirrorTex, metalness: 0.9, roughness: 0.12 }));
    mirror.position.set(cx, 1.78, Z0 + 0.008); g.add(mirror);
    const mf = new THREE.Mesh(sweepFrame(len - 0.4, 1.05, 0.05), this.mWoodDark);
    mf.position.set(cx, 1.78, Z0 + 0.012); g.add(mf);
    const shelfYs = [1.38, 1.76, 2.12];
    const bottleShapes = [
      [[0.001, 0], [0.036, 0], [0.038, 0.01], [0.038, 0.19], [0.03, 0.23], [0.013, 0.26], [0.012, 0.31], [0.014, 0.315], [0.001, 0.316]], // wine
      [[0.001, 0], [0.04, 0], [0.041, 0.16], [0.036, 0.18], [0.014, 0.2], [0.013, 0.25], [0.001, 0.252]], // whiskey (round)
      [[0.001, 0], [0.032, 0], [0.034, 0.12], [0.03, 0.16], [0.01, 0.21], [0.009, 0.26], [0.011, 0.265], [0.001, 0.266]], // gin
      [[0.001, 0], [0.028, 0], [0.03, 0.08], [0.02, 0.1], [0.008, 0.13], [0.008, 0.16], [0.001, 0.161]], // small
    ];
    const bottleGeos = bottleShapes.map((s) => lathe(s, 14));
    const cols = [0x2b3a1f, 0x4a2a10, 0x5a1a14, 0x2a2a30, 0x6a5020, 0x1d2a28, 0x3d1010, 0x5c4632, 0x22301e];
    const labelTexes = ['RYE', 'GIN', 'XXX', 'BITTERS', 'ABSINTHE', 'PORT', 'RUM', 'MEZCAL'].map((name, i) => textTexture(64, 64, (c) => {
      c.fillStyle = ['#bfae8a', '#8a7a5a', '#a89060', '#c8b898'][i % 4]; c.fillRect(0, 0, 64, 64);
      c.fillStyle = '#2a1408'; c.font = 'bold 13px Georgia'; c.textAlign = 'center'; c.fillText(name, 32, 34);
      c.fillRect(6, 44, 52, 2); c.fillStyle = 'rgba(80,40,10,0.35)'; c.beginPath(); c.arc(50, 12, 10, 0, 7); c.fill();
    }));
    const bottleMats = cols.map((c) => std({ color: c, roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.85 }));
    for (const sy of shelfYs) {
      const sh = new THREE.Mesh(roundedBox(len - 0.3, 0.03, 0.2, 0.006, 1), this.mWood);
      sh.position.set(cx, sy, Z0 + 0.1); sh.castShadow = true; sh.receiveShadow = true; g.add(sh);
      let x = x0 + 0.25;
      while (x < x1 - 0.2) {
        const r = this.rnd();
        if (r < 0.12) { x += 0.08; continue; } // a gap
        const k = Math.floor(this.rnd() * bottleGeos.length);
        const b = new THREE.Mesh(bottleGeos[k], bottleMats[Math.floor(this.rnd() * bottleMats.length)]);
        b.position.set(x, sy + 0.015, Z0 + 0.08 + (this.rnd() - 0.5) * 0.06);
        b.rotation.y = this.rnd() * 6;
        if (this.rnd() < 0.05) { b.rotation.z = 1.4; b.position.y += 0.04; }
        b.castShadow = true;
        g.add(b);
        if (this.rnd() < 0.7) {
          const lab = new THREE.Mesh(new THREE.CylinderGeometry(0.0395, 0.0395, 0.07, 14, 1, true, -0.9, 1.8), std({ map: labelTexes[Math.floor(this.rnd() * labelTexes.length)], roughness: 0.8 }));
          lab.scale.setScalar(k === 3 ? 0.75 : k === 2 ? 0.88 : k === 0 ? 0.95 : 1.04);
          lab.position.set(b.position.x, b.position.y + 0.08, b.position.z); lab.rotation.y = Math.PI / 2;
          g.add(lab);
        }
        x += 0.075 + this.rnd() * 0.03;
      }
      // brackets
      for (const bx of [x0 + 0.2, cx, x1 - 0.2]) { const br = new THREE.Mesh(extrude([[0, 0], [0.18, 0], [0.18, -0.02], [0.02, -0.12], [0, -0.12]], 0.015, 0.002), this.mIron); br.rotation.y = -Math.PI / 2; br.position.set(bx, sy - 0.015, Z0); g.add(br); }
    }
    // on the counter: glasses upside down, a register, a jar with something in it
    const glassG = lathe([[0.001, 0], [0.034, 0], [0.036, 0.004], [0.03, 0.09], [0.026, 0.095], [0.001, 0.094]], 14);
    for (let i = 0; i < 6; i++) {
      const gl = new THREE.Mesh(glassG, this.mGlass);
      gl.position.set(x0 + 0.25 + i * 0.085, top, Z0 + 0.28 + (i & 1) * 0.07); gl.rotation.x = Math.PI; gl.position.y += 0.095;
      g.add(gl);
    }
    const reg = new THREE.Group();
    const rb = new THREE.Mesh(extrude([[-0.15, 0], [0.15, 0], [0.15, 0.12], [0.1, 0.25], [-0.1, 0.25], [-0.15, 0.12]], 0.26, 0.01), std({ color: 0x6a5a3a, metalness: 0.8, roughness: 0.45 }));
    rb.rotation.y = Math.PI / 2; reg.add(rb);
    for (let i = 0; i < 12; i++) { const key = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.02, 8), std({ color: 0xd8ccb4 })); key.position.set(-0.09 + (i % 4) * 0.06, 0.14 + Math.floor(i / 4) * 0.035, 0.11 - Math.floor(i / 4) * 0.03); key.rotation.x = 0.7; reg.add(key); }
    reg.position.set(x1 - 0.35, top, Z0 + 0.3); reg.rotation.y = -0.2; shadowed(reg); g.add(reg);
    this.jarAt = [x0 + 1.05, top, Z0 + 0.32];
    const jar = new THREE.Mesh(lathe([[0.001, 0], [0.07, 0], [0.075, 0.01], [0.075, 0.22], [0.06, 0.24], [0.055, 0.25], [0.001, 0.25]], 20), std({ color: 0x5a7a40, roughness: 0.05, transparent: true, opacity: 0.45, depthWrite: false }));
    jar.position.set(...this.jarAt); jar.renderOrder = 2; g.add(jar);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.02, 20), this.mRust); lid.position.set(this.jarAt[0], top + 0.26, this.jarAt[2]); g.add(lid);
    // stools
    const seatG = lathe([[0.001, 0], [0.17, 0], [0.19, 0.02], [0.185, 0.05], [0.16, 0.065], [0.001, 0.07]], 24);
    const seatM = std({ map: this.tex.leather.map, bumpMap: this.tex.leather.bumpMap, color: 0x8a3020, roughness: 0.6 });
    for (const [x, tilt] of [[1.2, 0], [1.95, 0.0], [2.75, 0.25]]) {
      const s = new THREE.Group();
      const seat = new THREE.Mesh(seatG, seatM); seat.position.y = 0.74; s.add(seat);
      const col = new THREE.Mesh(lathe([[0.04, 0], [0.04, 0.05], [0.025, 0.1], [0.022, 0.7], [0.05, 0.74]], 12), this.mIron); s.add(col);
      const base = new THREE.Mesh(lathe([[0.001, 0], [0.2, 0], [0.19, 0.02], [0.05, 0.05], [0.001, 0.05]], 20), this.mIron); s.add(base);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.009, 6, 24), this.mBrass); ring.rotation.x = Math.PI / 2; ring.position.y = 0.3; s.add(ring);
      for (let k = 0; k < 3; k++) { const sp2 = new THREE.Mesh(tube([[0, 0.3, 0], [Math.cos(k * 2.1) * 0.15, 0.3, Math.sin(k * 2.1) * 0.15]], 0.006, 2, 4), this.mIron); s.add(sp2); }
      s.position.set(x, 0, fz + 0.4); s.rotation.z = tilt * 0.1; s.rotation.y = this.rnd() * 6;
      shadowed(s); g.add(s);
    }
    // a dying bare bulb on a cord over the bar
    const bx = 2.1, by = 2.45, bz = Z0 + 0.62;
    const cord = new THREE.Mesh(tube([[bx, RH, bz], [bx + 0.01, (RH + by) / 2, bz], [bx, by + 0.05, bz]], 0.004, 8, 4), std({ color: 0x0a0806 })); g.add(cord);
    const sock = new THREE.Mesh(lathe([[0.012, 0], [0.016, 0.01], [0.016, 0.05], [0.006, 0.06]], 10), this.mBrass); sock.position.set(bx, by, bz); g.add(sock);
    const bulb = new THREE.Mesh(lathe([[0.012, 0], [0.026, -0.02], [0.03, -0.05], [0.022, -0.075], [0.001, -0.085]], 14), glow(5, 3, 1.4)); bulb.position.set(bx, by, bz); g.add(bulb);
    const barL = new THREE.PointLight(0xffb070, 3, 5, 1.7); barL.position.set(bx, by - 0.08, bz); barL.castShadow = false; g.add(barL);
    this.anim.push((t, fx) => { const k = fx.bar; barL.intensity = 3 * k; bulb.material.color.setRGB(5 * k + 0.1, 3 * k + 0.05, 1.4 * k); });
  }

  // ------------------------------------------------------------ neon sign
  _neon() {
    const g = this.group;
    const [nx, ny, nz] = NEON_POS;
    const H = 0.2, W = 0.13, GAP = 0.04, SP = 0.11;
    // stroke font: polylines in a unit cell (x 0..1, y 0..1)
    const F = {
      T: [[[0, 1], [1, 1]], [[0.5, 1], [0.5, 0]]],
      H: [[[0, 0], [0, 1]], [[1, 0], [1, 1]], [[0, 0.52], [1, 0.52]]],
      E: [[[1, 1], [0, 1], [0, 0], [1, 0]], [[0, 0.52], [0.8, 0.52]]],
      L: [[[0, 1], [0, 0], [1, 0]]],
      A: [[[0, 0], [0.5, 1], [1, 0]], [[0.22, 0.42], [0.78, 0.42]]],
      S: [[[1, 0.9], [0.75, 1], [0.25, 1], [0, 0.82], [0.1, 0.56], [0.5, 0.5], [0.9, 0.44], [1, 0.18], [0.75, 0], [0.25, 0], [0, 0.1]]],
      B: [[[0, 0], [0, 1], [0.65, 1], [0.9, 0.88], [0.9, 0.64], [0.65, 0.53], [0, 0.53]], [[0.65, 0.53], [1, 0.4], [1, 0.12], [0.75, 0], [0, 0]]],
    };
    const words = ['THE', 'LAST', 'BET'];
    let total = 0; words.forEach((w2, i) => { total += w2.length * (W + GAP) - GAP + (i < 2 ? SP : 0); });
    let cx = nx - total / 2;
    // backing board
    const board = new THREE.Mesh(roundedBox(total + 0.16, H + 0.14, 0.03, 0.01, 1), std({ color: 0x1a1414, roughness: 0.7 }));
    board.position.set(nx, ny, nz - 0.03); board.castShadow = true; g.add(board);
    this.neonLetters = [];
    const litMat = () => glow(3.2, 0.18, 0.22);
    for (const word of words) {
      for (const ch of word) {
        const group = new THREE.Group();
        const mat = litMat();
        for (const stroke of F[ch]) {
          const pts = stroke.map(([u, v]) => [cx + u * W, ny - H / 2 + v * H, nz + 0.02]);
          const geo = ch === 'S' || ch === 'B' ? tube(pts, 0.0065, 48, 6) : polyTube(pts, 0.0065);
          group.add(new THREE.Mesh(geo, mat));
        }
        // standoffs
        for (const u of [0.2, 0.8]) { const so = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.03, 6), this.mIron); so.rotation.x = Math.PI / 2; so.position.set(cx + u * W, ny, nz + 0.005); group.add(so); }
        g.add(group);
        this.neonLetters.push({ group, mat });
        cx += W + GAP;
      }
      cx += SP - GAP + GAP;
    }
    const neonL = new THREE.PointLight(0xff2a3a, 1.4, 5, 1.6);
    neonL.position.set(nx, ny - 0.1, nz + 0.4); g.add(neonL);
    this.anim.push((t, fx) => {
      let sum = 0;
      this.neonLetters.forEach((L, i) => {
        const k = fx.neon * (fx.neonLetters[i] ?? 1);
        sum += k;
        L.mat.color.setRGB(0.1 + 3.2 * k, 0.02 + 0.18 * k, 0.03 + 0.22 * k);
      });
      neonL.intensity = 1.4 * sum / NEON_LETTER_COUNT;
    });
  }

  // ------------------------------------------------------------ security cameras
  _cameras() {
    this.camHeads = [];
    CAMS.forEach(([x, y, z], i) => {
      const mount = new THREE.Group();
      const plate = new THREE.Mesh(roundedBox(0.08, 0.12, 0.02, 0.005, 1), this.mIron); plate.position.set(0, 0.05, 0); mount.add(plate);
      const arm = new THREE.Mesh(tube([[0, 0.05, 0.01], [0, 0.04, 0.12], [0, 0, 0.16]], 0.008, 8, 6), this.mIron); mount.add(arm);
      const head = new THREE.Group();
      const body = new THREE.Mesh(roundedBox(0.09, 0.08, 0.2, 0.012, 2), std({ color: 0xa8a49c, roughness: 0.6 })); body.position.z = 0.08; head.add(body);
      const hood = new THREE.Mesh(roundedBox(0.11, 0.012, 0.24, 0.004, 1), std({ color: 0x8a8680, roughness: 0.6 })); hood.position.set(0, 0.048, 0.1); head.add(hood);
      const lens = new THREE.Mesh(lathe([[0.001, 0], [0.028, 0], [0.026, 0.02], [0.02, 0.025], [0.001, 0.025]], 16), std({ color: 0x0a0a0c, roughness: 0.1, metalness: 0.4 })); lens.rotation.x = Math.PI / 2; lens.position.z = 0.18; head.add(lens);
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.006, 8, 6), glow(6, 0.2, 0.15)); led.position.set(0.03, 0.025, 0.182); head.add(led);
      head.position.set(0, 0, 0.16);
      mount.add(head);
      // on the back wall's corners, looking out over the table
      mount.position.set(x, y, z);
      mount.rotation.y = i === 0 ? 0.6 : -0.6;
      shadowed(mount);
      this.group.add(mount);
      this.camHeads.push({ mount, head, led });
    });
    this.anim.push((t, fx) => {
      this.camHeads.forEach((c, i) => {
        c.head.rotation.y = fx.cameraAngles[i] * 0.9;
        c.head.rotation.x = 0.42;
        const on = (Math.sin(t * 3 + i) > 0.2) ? 1 : 0.05;
        c.led.material.color.setRGB(6 * on, 0.2 * on, 0.15 * on);
      });
    });
  }

  // ------------------------------------------------------------ pipes
  _pipes() {
    const g = this.group;
    const y = RH - 0.16, z = Z0 + 0.09;
    const p = new THREE.Mesh(tube([[X0, y, z], [X1 - 0.12, y, z], [X1 - 0.12, y - 0.02, z + 0.0]], 0.035, 8, 12), this.mRust);
    p.castShadow = true; g.add(p);
    const v = new THREE.Mesh(tube([[X1 - 0.12, y, z], [X1 - 0.12, 0.05, z]], 0.03, 4, 12), this.mRust); v.castShadow = true; g.add(v);
    for (let x = X0 + 0.4; x < X1; x += 0.9) { const c = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.008, 6, 14), this.mIron); c.position.set(x, y, z); c.rotation.y = Math.PI / 2; g.add(c); }
    for (let yy = 0.5; yy < RH - 0.3; yy += 0.8) { const c = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.008, 6, 14), this.mIron); c.position.set(X1 - 0.12, yy, z); c.rotation.x = Math.PI / 2; g.add(c); }
    // a valve wheel, and a slow drip from a joint
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.007, 6, 18), std({ color: 0x5a1010, metalness: 0.5, roughness: 0.6 }));
    wheel.position.set(X1 - 0.12, 1.4, z + 0.07); g.add(wheel);
    const drop = new THREE.Mesh(new THREE.SphereGeometry(0.006, 6, 6), std({ color: 0x404850, roughness: 0.05, metalness: 0.2 }));
    g.add(drop);
    this.anim.push((t) => { const k = (t * 0.6) % 1; drop.position.set(-0.9, y - 0.04 - k * k * (y - 0.06), z); drop.visible = k > 0.15; });
  }

  // ------------------------------------------------------------ notices, skull
  _notices() {
    const g = this.group;
    const put = (tex, w, h, x, y, z, ry, rz = 0) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), std({ map: tex, roughness: 0.9, transparent: true, alphaTest: 0.5 }));
      m.position.set(x, y, z); m.rotation.set(0, ry, rz); m.receiveShadow = true; g.add(m);
      const pin = new THREE.Mesh(new THREE.SphereGeometry(0.006, 6, 4), this.mBrass); pin.position.set(x + Math.sin(ry) * 0.003, y + h / 2 - 0.02, z + Math.cos(ry) * 0.003); g.add(pin);
    };
    put(noticeTexture([['HOUSE RULES', 13], ['NO CREDIT', 11], ['NO WEAPONS', 11], ['NOBODY LEAVES', 11], ['BEFORE THE', 11], ['LAST HAND', 11]], 3), 0.24, 0.3, X0 + 0.005, 1.75, -0.6, Math.PI / 2, 0.04);
    put(noticeTexture([['MISSING', 16], ['', 8], ['HAVE YOU', 11], ['SEEN THIS', 11], ['MAN?', 11]], 7, { paper: '#9a9080' }), 0.2, 0.26, -0.72, 1.55, Z0 + 0.005, 0, -0.05);
    put(noticeTexture([['IOU', 18], ['$4,000', 12], ['- R.', 10]], 9, { paper: '#a89c84', w: 96, h: 96 }), 0.12, 0.12, X0 + 0.005, 1.5, -0.2, Math.PI / 2, 0.15);
    put(noticeTexture([['CLOSED', 15], ['UNTIL', 11], ['FURTHER', 11], ['NOTICE', 11]], 13, { paper: '#8a7a68' }), 0.2, 0.24, X1 - 0.005, 1.6, -1.2, -Math.PI / 2, -0.06);
    // a deer skull on a plaque over the TV
    const plaque = new THREE.Mesh(extrude([[-0.1, -0.16], [0.1, -0.16], [0.13, 0], [0.1, 0.16], [-0.1, 0.16], [-0.13, 0]], 0.025, 0.006), this.mWoodDark);
    plaque.position.set(X0 + 0.015, 2.25, -1.55); plaque.rotation.y = Math.PI / 2; g.add(plaque);
    this.skullAt = [X0 + 0.04, 2.25, -1.55];
  }

  // ------------------------------------------------------------ clutter
  _clutter() {
    const g = this.group;
    // crate in the back-left corner, a bottle on the floor, cards strewn
    const crate = new THREE.Mesh(roundedBox(0.5, 0.42, 0.42, 0.01, 1), this.mWood);
    crate.position.set(X0 + 0.35, 0.21, Z0 + 0.4); crate.rotation.y = 0.2; crate.castShadow = true; crate.receiveShadow = true; g.add(crate);
    const crate2 = crate.clone(); crate2.position.set(X0 + 0.38, 0.63, Z0 + 0.42); crate2.rotation.y = -0.1; crate2.scale.setScalar(0.85); g.add(crate2);
    const bottleG = lathe([[0.001, 0], [0.036, 0], [0.038, 0.19], [0.03, 0.23], [0.013, 0.26], [0.012, 0.31], [0.001, 0.31]], 12);
    const fb = new THREE.Mesh(bottleG, std({ color: 0x1d2a18, roughness: 0.1, transparent: true, opacity: 0.85 }));
    fb.position.set(2.6, 0.038, 1.2); fb.rotation.set(0, 0.6, Math.PI / 2); fb.castShadow = true; g.add(fb);
    const fb2 = new THREE.Mesh(bottleG, std({ color: 0x3a1a10, roughness: 0.1, transparent: true, opacity: 0.85 }));
    fb2.position.set(-2.3, 0.0, 0.6); g.add(fb2);
    // cigarette butts around the chairs
    const buttG = new THREE.CylinderGeometry(0.004, 0.004, 0.025, 5);
    const buttM = std({ color: 0xb8a888 });
    for (let i = 0; i < 26; i++) {
      const b = new THREE.Mesh(buttG, buttM);
      const a = this.rnd() * Math.PI * 2, r = 1.4 + this.rnd() * 0.9;
      b.position.set(Math.cos(a) * r * 1.2, 0.004, Math.sin(a) * r * 0.8);
      b.rotation.set(Math.PI / 2, 0, this.rnd() * 6);
      g.add(b);
    }
  }

  // ------------------------------------------------------------ lights
  _lights() {
    const g = this.group;
    // the main lamp: a green-glass shade over the table on a long chain
    const [lx, ly, lz] = LAMP_POS;
    const lamp = new THREE.Group();
    const shadeM = std({ color: 0x2a3a22, roughness: 0.35, metalness: 0.3, side: THREE.DoubleSide });
    const shade = new THREE.Mesh(lathe([[0.03, 0.2], [0.06, 0.17], [0.14, 0.08], [0.24, 0.01], [0.25, 0.0], [0.24, -0.005]], 32), shadeM);
    shade.castShadow = true; lamp.add(shade);
    const inner = new THREE.Mesh(lathe([[0.235, 0.0], [0.14, 0.075], [0.06, 0.16], [0.03, 0.19]], 32), new THREE.MeshStandardMaterial({ color: 0xe8d8b8, emissive: new THREE.Color(1.2, 0.95, 0.6), side: THREE.DoubleSide }));
    lamp.add(inner);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 12), glow(8, 6, 3.6)); bulb.position.y = 0.06; lamp.add(bulb);
    const cap = new THREE.Mesh(lathe([[0.001, 0.2], [0.035, 0.2], [0.03, 0.24], [0.012, 0.26], [0.001, 0.27]], 12), this.mBrass); lamp.add(cap);
    // chain up to the ceiling
    const linkG = new THREE.TorusGeometry(0.012, 0.003, 5, 10);
    const n = Math.round((RH - ly - 0.27) / 0.022);
    for (let i = 0; i < n; i++) { const l = new THREE.Mesh(linkG, this.mIron); l.position.y = 0.27 + i * 0.022 + 0.01; l.rotation.y = (i & 1) * Math.PI / 2; l.scale.y = 1.3; lamp.add(l); }
    lamp.position.set(lx, ly, lz);
    this.lampGroup = lamp;
    g.add(lamp);
    const key = new THREE.SpotLight(0xffe0c4, 15, 7, 0.95, 0.55, 1.6);
    key.position.set(lx, ly + 0.02, lz);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 0.2; key.shadow.camera.far = 5;
    key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; key.shadow.radius = 2;
    key.target.position.set(lx, 0, lz);
    g.add(key, key.target);
    this.key = key;
    // the shade throws soft light up and around too
    const up = new THREE.PointLight(0xffc080, 0.8, 3, 2); up.position.set(lx, ly + 0.25, lz); g.add(up);
    // the room never quite goes black
    const hemi = new THREE.HemisphereLight(0x3a3034, 0x140806, 0.9); g.add(hemi);
    this.anim.push((t, fx) => {
      const sway = fx.lampSway * 0.022;
      lamp.rotation.z = sway; lamp.rotation.x = Math.sin(t * 0.43) * 0.012;
      // the chain pivots at the ceiling: move the bulb along the arc
      const L = RH - ly;
      lamp.position.set(lx - Math.sin(sway) * L, ly + (1 - Math.cos(sway)) * L, lz);
      key.position.set(lamp.position.x, lamp.position.y + 0.02, lamp.position.z);
      key.target.position.set(lamp.position.x - Math.sin(sway) * 2, 0, lz);
      const k = fx.lamp;
      key.intensity = 15 * k; up.intensity = 0.8 * k;
      bulb.material.color.setRGB(8 * k + 0.05, 6 * k + 0.03, 3.6 * k);
      inner.material.emissive.setRGB(1.2 * k, 0.95 * k, 0.6 * k);
    });
  }
}

// a rectangular moulded frame (w x h outer) of bar width b
function sweepFrame(w, h, b) {
  const s = new THREE.Shape([new THREE.Vector2(-w / 2 - b, -h / 2 - b), new THREE.Vector2(w / 2 + b, -h / 2 - b), new THREE.Vector2(w / 2 + b, h / 2 + b), new THREE.Vector2(-w / 2 - b, h / 2 + b)]);
  s.holes.push(new THREE.Path([new THREE.Vector2(-w / 2, -h / 2), new THREE.Vector2(-w / 2, h / 2), new THREE.Vector2(w / 2, h / 2), new THREE.Vector2(w / 2, -h / 2)]));
  return new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 2 });
}

// straight-segment tube with rounded joints (neon strokes)
function polyTube(pts, r) {
  const geos = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = new THREE.Vector3(...pts[i]), b = new THREE.Vector3(...pts[i + 1]);
    const len = a.distanceTo(b);
    const c = new THREE.CylinderGeometry(r, r, len, 6, 1, true);
    const m = new THREE.Matrix4().lookAt(a, b, new THREE.Vector3(0, 0, 1));
    c.rotateX(Math.PI / 2);
    c.applyMatrix4(m);
    c.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    geos.push(c);
  }
  for (const p of pts) { const s = new THREE.SphereGeometry(r, 6, 4); s.translate(...p); geos.push(s); }
  return mergeAll(geos);
}

function mergeAll(geos) {
  let n = 0, ni = 0;
  const gs = geos.map((g) => (g.index ? g : g));
  for (const g of gs) { n += g.attributes.position.count; ni += g.index.count; }
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), idx = new Uint32Array(ni);
  let o = 0, oi = 0;
  for (const g of gs) {
    pos.set(g.attributes.position.array, o * 3); nrm.set(g.attributes.normal.array, o * 3);
    const I = g.index.array; for (let i = 0; i < I.length; i++) idx[oi + i] = I[i] + o;
    o += g.attributes.position.count; oi += I.length;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

export { SLOT_ANG, seatFrame };
