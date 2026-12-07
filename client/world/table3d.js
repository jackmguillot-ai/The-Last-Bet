// Table3D: what lies on the felt, in 3D. Chip stacks in front of every
// seat and in the pot, chips sliding to the pot and back, cards dealt from
// the dealer's hand in a spinning arc, turned over when revealed, and the
// near corner bent up when someone across the table looks at theirs. The
// state is TableItemsView's; this only puts it in the room.
import * as THREE from '../vendor/three/three.module.js';
import { TABLE, SLOT_ANG, feltPoint } from './layout3d.js';
import { cardSprite } from '../render/cardArt.js';
import { lathe } from './geom.js';

const TT = TABLE.top;
export const CARD_W = 0.063, CARD_H = 0.088;
const CHIP_R = 0.02, CHIP_H = 0.0036;
const CHIP_COLS = [0x7a1414, 0x1a1a1c, 0xc8b898, 0x2a3a5a];
const MAX_CHIPS = 400;
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

const texCache = new Map();
export function cardTexture(card) {
  const key = card === 'blank' ? 'blank' : card ? `${card.rank}${card.suit}` : 'back';
  let t = texCache.get(key);
  if (!t) {
    t = new THREE.CanvasTexture(cardSprite(card, 'XL'));
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    texCache.set(key, t);
  }
  return t;
}

// A card: front and back faces on a finely divided plane, so a corner can
// be bent up. Local frame: x across, z along (toward the holder: +z), y up.
export class CardMesh {
  constructor() {
    this.group = new THREE.Group();
    this.geo = new THREE.PlaneGeometry(CARD_W, CARD_H, 8, 11);
    this.geo.rotateX(-Math.PI / 2);
    this.base = this.geo.attributes.position.array.slice();
    this.front = new THREE.Mesh(this.geo, new THREE.MeshStandardMaterial({ map: cardTexture(null), roughness: 0.55, alphaTest: 0.5, side: THREE.FrontSide }));
    this.back = new THREE.Mesh(this.geo, new THREE.MeshStandardMaterial({ map: cardTexture(null), roughness: 0.55, alphaTest: 0.5, side: THREE.BackSide }));
    // the back face is seen from below: mirror its texture so it reads
    this.back.material.map = cardTexture(null);
    for (const m of [this.front, this.back]) {
      m.castShadow = true; m.receiveShadow = true; this.group.add(m);
      // card stock is pale and catches stray light: a touch of self-light
      // keeps a card's design readable out of the lamp's pool
      m.material.emissive = new THREE.Color(0xffffff);
      m.material.emissiveIntensity = 0.16;
      m.material.emissiveMap = m.material.map;
    }
    this.card = undefined;
    this.bent = 0;
  }
  // which face is up: the front shows `card` (null = the back design)
  setFace(card) {
    if (card === this.card) return;
    this.card = card;
    this.front.material.map = this.front.material.emissiveMap = cardTexture(card);
    this.front.material.needsUpdate = true;
  }
  // bend the corner at local (sx * w/2, sz * h/2) up by angle theta along a
  // fold `depth` metres in from it
  bend(theta, depth, sx = -1, sz = 1) {
    const p = this.geo.attributes.position.array, b = this.base;
    if (theta <= 0.001 && this.bent <= 0.001) return;
    this.bent = theta;
    const cx = sx * CARD_W / 2, cz = sz * CARD_H / 2;
    // fold line normal (from corner inward), unit
    let nx = -sx * 0.62, nz = -sz * 0.78; const nl = Math.hypot(nx, nz); nx /= nl; nz /= nl;
    const c = Math.cos(theta), s = Math.sin(theta);
    for (let i = 0; i < p.length; i += 3) {
      const x = b[i], z = b[i + 2];
      const d = (x - cx) * nx + (z - cz) * nz; // distance in from the corner
      const k = depth - d;                      // how far past the fold
      if (k > 0) {
        // rotate the flap about the fold line
        p[i] = x + nx * k * (1 - c); p[i + 1] = k * s; p[i + 2] = z + nz * k * (1 - c);
      } else { p[i] = x; p[i + 1] = 0; p[i + 2] = z; }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.computeVertexNormals();
  }
}

export class Table3D {
  constructor(world, items, seating, cast) {
    this.world = world; this.items = items; this.seating = seating; this.cast = cast;
    this.group = new THREE.Group();
    world.scene.add(this.group);
    // chips: one instanced mesh, coloured per instance
    const chipG = lathe([[0.001, 0], [CHIP_R * 0.96, 0], [CHIP_R, CHIP_H * 0.2], [CHIP_R, CHIP_H * 0.8], [CHIP_R * 0.96, CHIP_H], [CHIP_R * 0.7, CHIP_H], [CHIP_R * 0.68, CHIP_H * 0.9], [0.001, CHIP_H * 0.9]], 18);
    const ct = this._chipTexture();
    // lathe uv: u around, v up the profile: the edge stripes come from u
    const chipM = new THREE.MeshStandardMaterial({ map: ct, roughness: 0.45 });
    this.chips = new THREE.InstancedMesh(chipG, chipM, MAX_CHIPS);
    this.chips.castShadow = true; this.chips.receiveShadow = true;
    this.chips.frustumCulled = false;
    this.chips.count = 0;
    this.group.add(this.chips);
    this.cards = new Map(); // seat -> CardMesh
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3(1, 1, 1); this._p = new THREE.Vector3(); this._c = new THREE.Color();
    this._e = new THREE.Euler();
  }

  _chipTexture() {
    const c = document.createElement('canvas'); c.width = 128; c.height = 16;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 16);
    g.fillStyle = '#e8dcc0';
    for (let i = 0; i < 8; i++) g.fillRect(i * 16 + 4, 0, 6, 16); // edge inserts
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, 12, 128, 4);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping;
    return t;
  }

  // the slot key of an absolute seat (ME for yours), or null if not shown
  keyOf(seat) {
    const S = this.seating;
    if (seat === S.meSeat && S.me) return 'ME';
    const s = S.slots.find((x) => x.seat === seat);
    return s ? s.key : null;
  }
  // where a seat's chips sit, and its card
  chipSpot(key) {
    if (key === 'ME') return { x: 0.3, z: TABLE.rz - 0.16 };
    const p = feltPoint(SLOT_ANG[key], 0.12);
    return p;
  }
  cardSpot(key) {
    if (key === 'ME') return { x: 0.1, z: TABLE.rz - 0.3 };
    return feltPoint(SLOT_ANG[key], 0.3);
  }
  potSpot() { return { x: 0, z: -0.12 }; }

  update(dt, t) {
    this._updateChips(t);
    this._updateCards(dt, t);
  }

  _chip(n, x, y, z, k, tilt = 0, spin = 0) {
    this._e.set(tilt, spin, 0);
    this._q.setFromEuler(this._e);
    this._m.compose(this._p.set(x, y, z), this._q, this._s);
    this.chips.setMatrixAt(n, this._m);
    this.chips.setColorAt(n, this._c.setHex(CHIP_COLS[k % 4]));
  }

  _stack(n, cx, cz, amount, seed) {
    const count = Math.max(0, Math.min(24, Math.round(amount / 100)));
    const per = 8, stacks = Math.ceil(count / per);
    for (let k = 0; k < stacks && n < MAX_CHIPS; k++) {
      const cnt = Math.min(per, count - k * per);
      const sx = cx + (k - (stacks - 1) / 2) * CHIP_R * 2.15, sz = cz + (k % 2) * 0.012;
      for (let i = 0; i < cnt && n < MAX_CHIPS; i++) {
        // a little untidy: each chip sits a hair off the one under it
        const jx = (Math.sin(seed * 13 + k * 7 + i * 3.1) * 0.0015), jz = Math.cos(seed * 5 + k * 3 + i * 1.7) * 0.0015;
        this._chip(n++, sx + jx, TT + i * CHIP_H, sz + jz, seed + k + Math.floor(i / 3), 0, i * 0.7 + seed);
      }
    }
    return n;
  }

  _updateChips(t) {
    const it = this.items;
    let n = 0;
    for (const [seat, bal] of it.stacks) {
      const key = this.keyOf(seat);
      if (!key) continue;
      const p = this.chipSpot(key);
      n = this._stack(n, p.x, p.z, bal, seat);
    }
    if (it.pot > 1) { const p = this.potSpot(); n = this._stack(n, p.x, p.z, it.pot, 7); }
    for (const f of it.flying) {
      if (f.t < 0 || n >= MAX_CHIPS) continue;
      const fromKey = f.fromSeat != null ? this.keyOf(f.fromSeat) : null, toKey = f.toSeat != null ? this.keyOf(f.toSeat) : null;
      const from = fromKey ? this.chipSpot(fromKey) : this.potSpot();
      const to = toKey ? this.chipSpot(toKey) : this.potSpot();
      const e = ease(f.t);
      const x = from.x + (to.x - from.x) * e + (f.jx || 0) * 0.04 * Math.sin(e * Math.PI);
      const z = from.z + (to.z - from.z) * e;
      // slid across the felt, hopping a little where the nap catches
      const y = TT + Math.abs(Math.sin(e * Math.PI * 3)) * 0.006 * (1 - e);
      this._chip(n++, x, y, z, f.k ?? 0, Math.sin(e * 20) * 0.1, e * 6);
    }
    this.chips.count = n;
    this.chips.instanceMatrix.needsUpdate = true;
    if (this.chips.instanceColor) this.chips.instanceColor.needsUpdate = true;
  }

  _updateCards(dt, t) {
    const it = this.items, seen = new Set();
    const from = this.cast.dealerHand(new THREE.Vector3());
    for (const [seat, c] of it.cards) {
      if (c.dealT <= 0 || it._inHand(seat)) continue;
      const key = this.keyOf(seat);
      if (!key) continue;
      seen.add(seat);
      let cm = this.cards.get(seat);
      if (!cm) { cm = new CardMesh(); this.cards.set(seat, cm); this.group.add(cm.group); }
      const dest = this.cardSpot(key);
      const f = this.cast.seatOf(key);
      const e = ease(c.dealT);
      // dealt: from his hand, spinning flat through the air, landing square to the seat
      const x = from.x + (dest.x - from.x) * e, z = from.z + (dest.z - from.z) * e;
      const y = from.y + (TT + 0.0008 - from.y) * e + Math.sin(e * Math.PI) * 0.12;
      const spin = (1 - e) * Math.PI * 3;
      const mine = key === 'ME';
      // face up once revealed (the turn about its long side), or yours, landed
      const up = c.faceUp ? ease(Math.min(1, c.flipT)) : 0;
      const flipAng = c.faceUp ? up * Math.PI : 0;
      const showFront = c.faceUp ? up > 0.5 : false;
      cm.setFace(showFront || (mine && c.card && !c.faceUp && false) ? c.card : null);
      // while face down, the "front" shows the back design; once it has turned
      // past edge-on, the front shows the face and the card lies rolled 180°
      cm.group.position.set(x, y + Math.sin(flipAng) * CARD_W * 0.5, z);
      cm.group.rotation.set(0, 0, 0);
      cm.group.rotateY(f.ry + spin);
      cm.group.rotateZ(c.faceUp ? (showFront ? flipAng - Math.PI : flipAng) : 0);
      // a card just slapped down squashes, then settles
      const slap = c.slapT != null ? Math.sin(Math.min(1, c.slapT / 0.25) * Math.PI) * 0.06 : 0;
      cm.group.scale.set(1 + slap, 1, 1 + slap);
      // someone across the table bends the near corner up to look
      const pk = c.peekT != null ? peekCurve(c.peekT) : 0;
      cm.bend(pk * 1.9, 0.012 + pk * 0.03, -1, 1);
    }
    for (const [seat, cm] of this.cards) if (!seen.has(seat)) { this.group.remove(cm.group); this.cards.delete(seat); }
  }
}

function peekCurve(t) {
  const k = (a, b) => Math.min(1, Math.max(0, (t - a) / (b - a)));
  return ease(k(0.35, 0.7)) * (1 - ease(k(1.45, 1.8)));
}
