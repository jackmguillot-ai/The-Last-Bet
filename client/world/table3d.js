// Table3D: what lies on the felt, in 3D. Chip stacks in front of every
// seat and in the pot, chips sliding to the pot and back, and every seat's
// cards: dealt from the dealer's hand in a spinning arc, lying face down in
// front of their owner, a corner bent up when they peek, turned over the far
// edge onto the felt when they show. The state is TableItemsView's and the
// shapes are world/cardMotion.js's; this only puts them in the room, and
// tells the cast where each owner's hand has to be (action()).
import * as THREE from '../vendor/three/three.module.js';
import { TABLE, SLOT_ANG, seatFrame, cardFrame } from './layout3d.js';
import { CARD_W, CARD_H, handSlots, peekShape, flipShape, dealShape } from './cardMotion.js';
import { cardSprite } from '../render/cardArt.js';
import { lathe } from './geom.js';

const TT = TABLE.top;
export { CARD_W, CARD_H };
const CHIP_R = 0.02, CHIP_H = 0.0036;
const CHIP_COLS = [0x7a1414, 0x1a1a1c, 0xc8b898, 0x2a3a5a];
const MAX_CHIPS = 400;
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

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
// the same art mirrored left to right: what is printed on a card's underside
// reads correctly once the card is turned over
const mirrorCache = new Map();
export function cardUnderTexture(card) {
  const tex = cardTexture(card || 'blank');
  let m = mirrorCache.get(tex);
  if (!m) { m = tex.clone(); m.wrapS = THREE.RepeatWrapping; m.repeat.x = -1; m.offset.x = 1; m.needsUpdate = true; mirrorCache.set(tex, m); }
  return m;
}

// A card: two faces on one finely divided plane, so a corner can bend. The
// top (seen from above while it lies face down) carries the back design; the
// underside carries the face, mirrored, as printed on the far side of the
// stock. So nothing swaps when it turns over: the underside simply comes up.
//   group  placed on the felt, turned square to its owner (+z toward them)
//   pivot  the far edge (local z = -h/2): a flip turns the card about it
//   body   the card itself, centred on the pivot's +z side
export class CardMesh {
  constructor() {
    this.group = new THREE.Group();
    this.pivot = new THREE.Group();
    this.body = new THREE.Group();
    this.pivot.position.z = -CARD_H / 2;
    this.body.position.z = CARD_H / 2;
    this.group.add(this.pivot); this.pivot.add(this.body);
    this.geo = new THREE.PlaneGeometry(CARD_W, CARD_H, 8, 11);
    this.geo.rotateX(-Math.PI / 2);
    this.base = this.geo.attributes.position.array.slice();
    const mat = (map, side) => new THREE.MeshStandardMaterial({
      map, roughness: 0.55, alphaTest: 0.5, side,
      // card stock is pale and catches stray light: a touch of self-light
      // keeps a card readable out of the lamp's pool
      emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.16, emissiveMap: map,
    });
    this.top = new THREE.Mesh(this.geo, mat(cardTexture(null), THREE.FrontSide));
    this.under = new THREE.Mesh(this.geo, mat(cardUnderTexture(null), THREE.BackSide));
    for (const m of [this.top, this.under]) { m.castShadow = true; m.receiveShadow = true; this.body.add(m); }
    this.card = undefined;
    this.bent = 0;
    this.corner = V();
  }
  // what is printed on the underside (null: not known to you, a blank face)
  setCard(card) {
    if (card === this.card) return;
    this.card = card;
    const t = cardUnderTexture(card);
    this.under.material.map = this.under.material.emissiveMap = t;
    this.under.material.needsUpdate = true;
  }
  // bend the corner at local (sx * w/2, sz * h/2) up by angle theta along a
  // fold `depth` metres in from it
  bend(theta, depth, sx = 1, sz = 1) {
    const p = this.geo.attributes.position.array, b = this.base;
    if (theta <= 0.001 && this.bent <= 0.001) return;
    this.bent = theta;
    const cx = sx * CARD_W / 2, cz = sz * CARD_H / 2;
    // the fold runs across the corner, a little steeper than 45 degrees
    let nx = -sx * 0.62, nz = -sz * 0.78; const nl = Math.hypot(nx, nz); nx /= nl; nz /= nl;
    const c = Math.cos(theta), s = Math.sin(theta);
    for (let i = 0; i < p.length; i += 3) {
      const x = b[i], z = b[i + 2];
      const d = (x - cx) * nx + (z - cz) * nz; // distance in from the corner
      const k = depth - d;                      // how far past the fold
      if (k > 0) {
        // rotate the flap about the fold line (it curls a touch as it goes)
        const kk = k * (1 + k * 4 * s);
        p[i] = x + nx * kk * (1 - c); p[i + 1] = kk * s; p[i + 2] = z + nz * kk * (1 - c);
      } else { p[i] = x; p[i + 1] = 0; p[i + 2] = z; }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.computeVertexNormals();
    this.geo.computeBoundingSphere();
  }
  // the bent corner's tip, in world space
  cornerWorld(out = V()) {
    const g = this.geo.attributes.position;
    const i = g.count - 1; // (+w/2, +h/2): the last vertex of the last row
    return out.set(g.getX(i), g.getY(i), g.getZ(i)).applyMatrix4(this.under.matrixWorld);
  }
  // a point given in the body's own frame, in world space
  bodyWorld(x, y, z, out = V()) { return out.set(x, y, z).applyMatrix4(this.body.matrixWorld); }
}

// where an owner's right hand goes for each move, in the card's own frame:
// for a peek the hand lies beside the card on the right (so the owner can
// see under the corner it lifts); for a flip it is behind the near edge
const WRIST_PEEK = [0.075, 0.03, 0.02];
const WRIST_FLIP = [0.022, 0.04, 0.06];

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
    this.meshes = new Map();   // 'seat:index' -> CardMesh
    this.actions = new Map();  // seat -> what the owner's hand is doing (see action())
    this.dealing = null;       // the card in the air, if any: { seat, k }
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

  // the angle of an absolute seat's chair, or null if the table has no such seat
  angleOf(seat) { const a = SLOT_ANG['S' + seat]; return a == null ? null : a; }
  // where a seat's chips sit: on the felt, to the owner's left of their cards
  chipSpot(seat) {
    const a = this.angleOf(seat);
    if (a == null) return null;
    const f = seatFrame(a);
    const inset = 0.12 + TABLE.rail + 0.1;
    return { x: f.x - f.nx * inset - f.nz * 0.17, z: f.z - f.nz * inset + f.nx * 0.17 };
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
      const p = this.chipSpot(seat);
      if (p) n = this._stack(n, p.x, p.z, bal, seat);
    }
    if (it.pot > 1) { const p = this.potSpot(); n = this._stack(n, p.x, p.z, it.pot, 7); }
    for (const f of it.flying) {
      if (f.t < 0 || n >= MAX_CHIPS) continue;
      const from = (f.fromSeat != null && this.chipSpot(f.fromSeat)) || this.potSpot();
      const to = (f.toSeat != null && this.chipSpot(f.toSeat)) || this.potSpot();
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

  // ---------------------------------------------------------------- cards
  _mesh(id) {
    let cm = this.meshes.get(id);
    if (!cm) { cm = new CardMesh(); this.meshes.set(id, cm); this.group.add(cm.group); }
    return cm;
  }

  // where card i of a hand of n rests: position on the felt and its turn
  restPose(seat, i, n) {
    const a = this.angleOf(seat);
    if (a == null) return null;
    const cf = cardFrame(a), sl = handSlots(n)[i];
    // card frame axes: right = (nz, -nx), toward the owner = (nx, nz)
    const x = cf.x + cf.nz * sl.x + cf.nx * sl.z, z = cf.z - cf.nx * sl.x + cf.nz * sl.z;
    return { x, z, ry: cf.ry + sl.ry, y: TT + 0.0007 + i * 0.0004 };
  }

  _updateCards(dt, t) {
    const it = this.items, seen = new Set();
    const from = this.cast.dealerHand(V());
    this.actions.clear();
    this.dealing = null;
    for (const [seat, hand] of it.hands) {
      const n = hand.length;
      hand.forEach((c, i) => {
        const rest = this.restPose(seat, i, n);
        if (!rest || c.dealT <= 0) return;
        const id = seat + ':' + i;
        seen.add(id);
        const cm = this._mesh(id);
        cm.setCard(c.card);
        cm.group.visible = true;
        cm.group.scale.set(1, 1, 1);
        cm.pivot.rotation.set(0, 0, 0);
        cm.pivot.position.y = 0;
        let theta = 0, depth = 0.01;
        if (c.dealT < 1) {
          // in the air: from his hand, spinning flat, landing square to the seat
          const d = dealShape(c.dealT);
          cm.group.position.set(from.x + (rest.x - from.x) * d.e, from.y + (rest.y - from.y) * d.e + d.arc, from.z + (rest.z - from.z) * d.e);
          cm.group.rotation.set(0, rest.ry + d.spin, 0);
          // still tilted from the flick until it settles on the nap
          cm.group.rotateX((1 - d.e) * 0.25);
          if (!this.dealing || c.dealT > this.dealing.k) this.dealing = { seat, k: c.dealT, to: V(rest.x, rest.y, rest.z) };
        } else {
          cm.group.position.set(rest.x, rest.y, rest.z);
          cm.group.rotation.set(0, rest.ry, 0);
          if (c.faceUp) cm.pivot.rotation.x = -Math.PI;
        }
        if (c.peekT != null) {
          const P = peekShape(c.peekT);
          theta = P.theta; depth = P.depth;
          if (!this.actions.has(seat)) this.actions.set(seat, { kind: 'peek', cm, P, w: P.reach, index: i });
        }
        if (c.flipT != null) {
          const F = flipShape(c.flipT);
          cm.pivot.rotation.x = -F.phi;
          cm.pivot.position.y = F.hop;
          cm.group.scale.set(1 + F.slap, 1, 1 + F.slap);
          this.actions.set(seat, { kind: 'flip', cm, F, w: F.reach, index: i });
        }
        cm.bend(theta, depth, 1, 1);
      });
    }
    for (const [id, cm] of this.meshes) if (!seen.has(id)) { this.group.remove(cm.group); this.meshes.delete(id); }
    this.group.updateMatrixWorld(true);
  }

  // What a seat's right hand is doing with its cards this frame, or null:
  // { kind: 'peek' | 'flip', w: how far it has come (0..1), wrist: where the
  //   wrist goes (world), look: the card (world), curl, thumb }
  action(seat) {
    const a = this.actions.get(seat);
    if (!a || a.w <= 0.001) return null;
    const cm = a.cm;
    if (a.kind === 'peek') {
      // the thumb rides the corner up; the fingers lie across the card
      const tip = cm.cornerWorld(V());
      const off = V(...WRIST_PEEK).applyQuaternion(cm.group.getWorldQuaternion(this._q));
      const hold = a.P.lifting;
      return {
        kind: 'peek', w: a.w, wrist: tip.add(off), look: cm.bodyWorld(0, 0, 0),
        curl: [0.35 + hold * 0.25, 0.45 + hold * 0.3, 0.6 + hold * 0.35, 0.7 + hold * 0.35], thumb: 0.15 + hold * 0.5,
      };
    }
    // flip: the fingers take the near edge and ride it over until it falls away
    const F = a.F;
    const edge = cm.bodyWorld(CARD_W * 0.25, 0, CARD_H / 2);
    // let go: the hand stays about where it released the edge, then draws back
    if (F.holding) cm.release = null;
    else if (!cm.release) cm.release = edge.clone();
    const at = F.holding ? edge : cm.release;
    const off = V(...WRIST_FLIP).applyQuaternion(cm.group.getWorldQuaternion(this._q));
    return {
      kind: 'flip', w: a.w, wrist: at.clone().add(off), look: cm.group.getWorldPosition(V()),
      curl: F.holding ? [0.55, 0.65, 0.75, 0.85] : [0.2, 0.25, 0.3, 0.35], thumb: F.holding ? 0.6 : 0.2,
    };
  }

  // which of a seat's cards is under a layout point (480x270), or -1
  hit(seat, x, y) {
    const hand = this.items.cardsOf(seat);
    for (let i = hand.length - 1; i >= 0; i--) {
      const cm = this.meshes.get(seat + ':' + i);
      if (!cm || hand[i].dealT < 1) continue;
      const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => this.world.project(cm.bodyWorld(sx * CARD_W * 0.6, 0, sz * CARD_H * 0.6)));
      if (pts.some((p) => p.behind)) continue;
      if (inPoly(pts, x, y)) return i;
    }
    return -1;
  }
}

function inPoly(pts, x, y) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
