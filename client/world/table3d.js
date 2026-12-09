// Table3D: what lies on the felt, in 3D. Chip stacks in front of every
// seat, each seat's bet in front of its cards, the pot in the middle, chips
// sliding between them; every seat's cards: dealt from the dealer's hand in
// a spinning arc, lying face down in front of their owner, a corner bent up
// when they peek, turned over the far edge onto the felt when they show,
// pushed away to the muck when they fold; the board (the community cards)
// in a row across the middle, slid out face down and rolled over by the
// dealer; the burned cards; the dealer button; and the winning five lifted
// out of the felt. The state is TableItemsView's and the shapes are
// world/cardMotion.js's; this only puts them in the room, and tells the cast
// where each owner's hand has to be (action()) and the dealer's (dealing).
import * as THREE from '../vendor/three/three.module.js';
import { TABLE, SLOT_ANG, seatFrame, cardFrame } from './layout3d.js';
import { CARD_W, CARD_H, handSlots, stackSlots, peekShape, flipShape, dealShape, muckShape, rollShape } from './cardMotion.js';
import { cardSprite } from '../render/cardArt.js';
import { lathe } from './geom.js';

const TT = TABLE.top;
export { CARD_W, CARD_H };
const CHIP_R = 0.02, CHIP_H = 0.0036;
const CHIP_COLS = [0x7a1414, 0x1a1a1c, 0xc8b898, 0x2a3a5a];
// denominations, largest first: black 500, red 100, blue 25, bone 5
const DENOMS = [[500, 1], [100, 0], [25, 3], [5, 2]];
// where the board lies: a row across the middle, nearer the dealer
const BOARD_Z = -0.08, BOARD_GAP = CARD_W * 1.16;
const MUCK_AT = { x: 0.34, z: -0.6 }, BURN_AT = { x: -0.34, z: -0.6 };
const MAX_CHIPS = 900;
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
    this.glow = 0;
  }
  // the winning cards glow a little and the rest of the table fades back
  setGlow(k) {
    if (Math.abs(k - this.glow) < 0.002) return;
    this.glow = k;
    for (const m of [this.top.material, this.under.material]) m.emissiveIntensity = 0.16 + k * 0.5;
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
    // the dealer button
    this.button = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.009, 28), [
      new THREE.MeshStandardMaterial({ color: 0xd8d0bc, roughness: 0.4 }),
      new THREE.MeshStandardMaterial({ map: this._buttonTexture(), roughness: 0.4, emissive: 0xffffff, emissiveIntensity: 0.12 }),
      new THREE.MeshStandardMaterial({ color: 0xd8d0bc, roughness: 0.4 }),
    ]);
    this.button.geometry.translate(0, 0.0045, 0);
    this.button.castShadow = true; this.button.receiveShadow = true; this.button.visible = false;
    this.group.add(this.button);
    this.meshes = new Map();   // 'seat:index' -> CardMesh
    this.actions = new Map();  // seat -> what the owner's hand is doing (see action())
    this.dealing = null;       // the card in the air, if any: { seat, k }
    this.maxChips = MAX_CHIPS;
    this.house = null;         // world/house3d.js, when a house game is on the felt
    this.chamber = null;       // world/chamber3d.js (THE CHAMBER keeps its own pot and cups)
    this.maxChips = MAX_CHIPS;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3(1, 1, 1); this._p = new THREE.Vector3(); this._c = new THREE.Color();
    this._e = new THREE.Euler();
  }

  _buttonTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#e8e0cc'; g.fillRect(0, 0, 64, 64);
    g.strokeStyle = '#2a1a14'; g.lineWidth = 3; g.beginPath(); g.arc(32, 32, 27, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#2a1a14'; g.font = 'bold 34px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('D', 32, 34);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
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
  potSpot() { return { x: 0, z: -0.36 }; }
  // a seat's bet: on the felt in front of its cards, toward the middle
  betSpot(seat) {
    const a = this.angleOf(seat);
    if (a == null) return null;
    const cf = cardFrame(a);
    return { x: cf.x - cf.nx * 0.16 + cf.nz * 0.06, z: cf.z - cf.nz * 0.16 - cf.nx * 0.06 };
  }
  // the dealer button: beside the button seat's cards, on their right
  buttonSpot(seat) {
    const a = this.angleOf(seat);
    if (a == null) return null;
    const cf = cardFrame(a);
    return { x: cf.x + cf.nz * 0.15 - cf.nx * 0.05, z: cf.z - cf.nx * 0.15 - cf.nz * 0.05 };
  }
  boardSpot(i) { return { x: (i - 2) * BOARD_GAP, z: BOARD_Z }; }
  _spot(ref) {
    if (!ref) return this.potSpot();
    if (ref.stack != null) return this.chipSpot(ref.stack) || this.potSpot();
    if (ref.bet != null) return this.betSpot(ref.bet) || this.potSpot();
    return this.potSpot();
  }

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

  // An amount as chips: a column per denomination (black, red, blue, bone),
  // side by side, a second row behind when there are many. `ux, uz` is the
  // direction the columns run along.
  _stack(n, cx, cz, amount, seed, ux = 1, uz = 0) {
    let left = Math.max(0, Math.round(amount));
    const cols = [];
    for (const [v, col] of DENOMS) {
      let cnt = Math.floor(left / v);
      left -= cnt * v;
      while (cnt > 0) { const c = Math.min(12, cnt); cols.push({ col, c }); cnt -= c; }
    }
    if (left > 0 && !cols.length) cols.push({ col: 2, c: 1 });
    const perRow = 4, rows = Math.ceil(cols.length / perRow);
    cols.forEach((k, j) => {
      const r = Math.floor(j / perRow), inRow = Math.min(perRow, cols.length - r * perRow), q = j % perRow;
      const off = (q - (inRow - 1) / 2) * CHIP_R * 2.1, back = (r - (rows - 1) / 2) * CHIP_R * 2.1;
      const sx = cx + ux * off - uz * back, sz = cz + uz * off + ux * back;
      for (let i = 0; i < k.c && n < MAX_CHIPS; i++) {
        // a little untidy: each chip sits a hair off the one under it
        const jx = Math.sin(seed * 13 + j * 7 + i * 3.1) * 0.0014, jz = Math.cos(seed * 5 + j * 3 + i * 1.7) * 0.0014;
        this._chip(n++, sx + jx, TT + i * CHIP_H, sz + jz, k.col, 0, i * 0.7 + seed);
      }
    });
    return n;
  }

  _updateChips(t) {
    const it = this.items;
    let n = 0;
    for (const [seat, bal] of it.stacks) {
      const p = this.chipSpot(seat), a = this.angleOf(seat);
      if (!p) continue;
      const f = seatFrame(a);
      // the columns run along the rail, square to the owner
      n = this._stack(n, p.x, p.z, bal, seat, f.nz, -f.nx);
    }
    for (const [seat, bet] of it.bets) {
      if (bet < 1) continue;
      const p = this.betSpot(seat);
      if (p) { const f = seatFrame(this.angleOf(seat)); n = this._stack(n, p.x, p.z, bet, seat + 3, f.nz, -f.nx); }
    }
    if (it.pot > 1 && !(this.chamber && this.chamber.on)) { const p = this.potSpot(); n = this._stack(n, p.x, p.z, it.pot, 7); }
    for (const f of it.flying) {
      if (f.t < 0 || n >= MAX_CHIPS) continue;
      const from = f.from ? this._spot(f.from) : (f.fromSeat != null && this.chipSpot(f.fromSeat)) || this.potSpot();
      const to = f.to ? this._spot(f.to) : (f.toSeat != null && this.chipSpot(f.toSeat)) || this.potSpot();
      const e = ease(f.t);
      const x = from.x + (to.x - from.x) * e + (f.jx || 0) * 0.04 * Math.sin(e * Math.PI);
      const z = from.z + (to.z - from.z) * e;
      // slid across the felt, hopping a little where the nap catches
      const y = TT + Math.abs(Math.sin(e * Math.PI * 3)) * 0.006 * (1 - e);
      this._chip(n++, x, y, z, (f.k ?? 0) % 4, Math.sin(e * 20) * 0.1, e * 6);
    }
    // the dealer button: a fat white disc that slides to its new seat
    const bs = it.button != null ? this.buttonSpot(it.button) : null;
    this.button.visible = !!bs;
    if (bs) {
      const b = this.button.position;
      if (!this._btnInit) { b.set(bs.x, TT, bs.z); this._btnInit = true; }
      b.x += (bs.x - b.x) * 0.08; b.z += (bs.z - b.z) * 0.08; b.y = TT;
    }
    // the house games' chips: the rack, the boxes, the payouts (world/house3d.js)
    if (this.house) n = this.house.chips(n, this);
    if (this.chamber) n = this.chamber.chips(n, this);
    this.chips.count = Math.min(n, MAX_CHIPS);
    this.chips.instanceMatrix.needsUpdate = true;
    if (this.chips.instanceColor) this.chips.instanceColor.needsUpdate = true;
  }

  // ---------------------------------------------------------------- cards
  _mesh(id) {
    let cm = this.meshes.get(id);
    if (!cm) { cm = new CardMesh(); this.meshes.set(id, cm); this.group.add(cm.group); }
    return cm;
  }

  // where card i of a hand of n rests: position on the felt and its turn.
  // Face down the hand is kept in one offset stack (every corner showing);
  // `spread` gives its place once shown, side by side for the table to read.
  restPose(seat, i, n, spread = false) {
    const a = this.angleOf(seat);
    if (a == null) return null;
    const cf = cardFrame(a), sl = (spread ? handSlots(n) : stackSlots(n))[i];
    // card frame axes: right = (nz, -nx), toward the owner = (nx, nz)
    const x = cf.x + cf.nz * sl.x + cf.nx * sl.z, z = cf.z - cf.nx * sl.x + cf.nz * sl.z;
    return { x, z, ry: cf.ry + sl.ry, y: TT + 0.0007 + (spread ? i * 0.0004 : sl.y) };
  }

  _updateCards(dt, t) {
    const it = this.items, seen = new Set();
    const from = this.cast.dealerHand(V());
    this.actions.clear();
    this.dealing = null;
    const hl = it.highlight;
    // the winning five glow; once they're shown everything else sinks back
    const glowFor = (c) => (hl ? (it.isHighlighted(c) && c.faceUp ? 0.55 + Math.sin(t * 4) * 0.15 : -0.12) : 0);
    for (const [seat, hand] of it.hands) {
      const n = hand.length;
      hand.forEach((c, i) => {
        const stacked = this.restPose(seat, i, n), spread = this.restPose(seat, i, n, true);
        if (!stacked || c.dealT <= 0 || c.gone) return;
        // a card being turned over slides out of the stack to its place in
        // the spread as it goes over; a face-up card lies in the spread
        const F = c.flipT != null ? flipShape(c.flipT) : null;
        const sk = c.faceUp ? 1 : F ? ease(F.phi / Math.PI) : 0;
        const rest = sk <= 0 ? stacked : sk >= 1 ? spread : {
          x: stacked.x + (spread.x - stacked.x) * sk, z: stacked.z + (spread.z - stacked.z) * sk,
          y: Math.max(stacked.y, spread.y), ry: stacked.ry + (spread.ry - stacked.ry) * sk,
        };
        const id = seat + ':' + i;
        seen.add(id);
        const cm = this._mesh(id);
        cm.setCard(c.card);
        cm.group.visible = true;
        cm.group.scale.set(1, 1, 1);
        cm.pivot.rotation.set(0, 0, 0);
        cm.pivot.position.y = 0;
        cm.body.rotation.set(0, 0, 0); cm.body.position.set(0, 0, CARD_H / 2);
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
          // part of the winning hand: lifted a hair off the felt
          if (hl && it.isHighlighted(c) && c.faceUp) cm.group.position.y += 0.006;
        }
        cm.setGlow(glowFor(c));
        if (c.peekT != null) {
          // a stack's corners come up further, their faces turned to the
          // owner's eyes above them, so both small indices can be read
          const P = peekShape(c.peekT, { lift: n > 1 ? 2.1 : 1.85 });
          // the thumb is under every corner of the stack at once; the cards
          // above ride a touch lower on the ones beneath, so the corners
          // fan and each index shows
          theta = P.theta * (1 - 0.07 * i); depth = n > 1 ? 0.008 + (P.depth - 0.01) * 0.8 : P.depth;
          // the hand works the bottom card, whose corner stands out furthest right
          const cur = this.actions.get(seat);
          if (!cur || cur.kind !== 'peek' || i < cur.index) this.actions.set(seat, { kind: 'peek', cm, P, w: P.reach, index: i });
        }
        if (F) {
          cm.pivot.rotation.x = -F.phi;
          cm.pivot.position.y = F.hop + i * 0.0012 * Math.sin(Math.min(1, F.phi / Math.PI) * Math.PI);
          cm.group.scale.set(1 + F.slap, 1, 1 + F.slap);
          // one hand turns the whole stack: its fingers under every edge
          const cur = this.actions.get(seat);
          if (cur && cur.kind === 'flip') { cur.cms.push(cm); if (F.reach > cur.w) { cur.w = F.reach; cur.F = F; } }
          else this.actions.set(seat, { kind: 'flip', cm, cms: [cm], F, w: F.reach, index: i });
        }
        if (c.muckT != null) {
          // pushed across the felt to the muck, a little skewed, face down
          const M = muckShape(c.muckT);
          const k = M.k;
          const x = rest.x + (MUCK_AT.x - rest.x) * k, z = rest.z + (MUCK_AT.z - rest.z) * k;
          cm.group.position.set(x, rest.y + Math.sin(k * Math.PI) * 0.004, z);
          cm.group.rotation.set(0, rest.ry + k * (0.6 + i * 0.4), 0);
          cm.group.visible = !M.gone;
          if (!this.actions.has(seat) || i === n - 1) this.actions.set(seat, { kind: 'muck', cm, M, w: M.reach, index: i });
        }
        cm.bend(theta, depth, 1, 1);
      });
    }
    // the board: the dealer slides each out face down, then rolls it over
    it.board.forEach((c, i) => {
      if (!c || c.dealT <= 0) return;
      const id = 'b:' + i;
      seen.add(id);
      const cm = this._mesh(id);
      cm.setCard(c.card);
      cm.group.visible = true;
      cm.group.scale.set(1, 1, 1);
      cm.pivot.rotation.set(0, 0, 0); cm.pivot.position.y = 0;
      cm.body.rotation.set(0, 0, 0); cm.body.position.set(0, 0, CARD_H / 2);
      cm.bend(0, 0.01);
      const spot = this.boardSpot(i);
      // the dealer is its owner: square to him (its +z toward the dealer)
      const ry = Math.PI;
      const rest = V(spot.x, TT + 0.0007, spot.z);
      if (c.dealT < 1) {
        const d = dealShape(c.dealT);
        // slid low across the felt, not thrown: a short arc, little spin
        cm.group.position.set(from.x + (rest.x - from.x) * d.e, from.y + (rest.y - from.y) * d.e + d.arc * 0.25, from.z + (rest.z - from.z) * d.e);
        cm.group.rotation.set(0, ry + d.spin * 0.12, 0);
        if (!this.dealing || c.dealT > this.dealing.k) this.dealing = { seat: 'board', k: c.dealT, to: rest.clone() };
      } else {
        cm.group.position.copy(rest);
        cm.group.rotation.set(0, ry, 0);
        if (hl && it.isHighlighted(c) && c.faceUp) cm.group.position.y += 0.006;
        if (c.rollT != null && c.rollT >= 0) {
          // rolled over sideways along its long edge, in place
          const R = rollShape(c.rollT, c.slow || 1);
          cm.body.rotation.z = R.phi;
          cm.body.position.y = Math.sin(R.phi) * CARD_W * 0.5 + 0.0015;
          cm.group.scale.set(1 + R.slap, 1, 1 + R.slap);
          // the dealer's fingers under the edge while it turns
          if (!R.landed && (!this.dealing || this.dealing.seat !== 'board')) this.dealing = { seat: 'board', k: 0.5, to: rest.clone(), roll: true };
        } else if (c.faceUp) {
          cm.body.rotation.z = Math.PI;
        } else if (c.rollT != null && !this.dealing) {
          // about to be turned: his hand waits over it
          this.dealing = { seat: 'board', k: 0.5, to: rest.clone(), roll: true };
        }
      }
      cm.setGlow(glowFor(c));
    });
    // the burned cards: a small face-down pile by the dealer
    for (let i = 0; i < Math.min(3, it.burns); i++) {
      const id = 'burn:' + i;
      seen.add(id);
      const cm = this._mesh(id);
      cm.setCard(null);
      cm.group.visible = true; cm.group.scale.set(1, 1, 1);
      cm.pivot.rotation.set(0, 0, 0); cm.pivot.position.y = 0;
      cm.body.rotation.set(0, 0, 0); cm.body.position.set(0, 0, CARD_H / 2);
      cm.bend(0, 0.01);
      cm.group.position.set(BURN_AT.x + i * 0.004, TT + 0.0007 + i * 0.0006, BURN_AT.z + i * 0.003);
      cm.group.rotation.set(0, Math.PI + 0.3 + i * 0.25, 0);
      cm.setGlow(hl ? -0.12 : 0);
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
    if (a.kind === 'muck') {
      // the flat of the fingers on the cards, sliding them away
      const at = cm.bodyWorld(CARD_W * 0.1, 0.01, CARD_H * 0.3);
      const off = V(0.01, 0.035, 0.05).applyQuaternion(cm.group.getWorldQuaternion(this._q));
      return { kind: 'muck', w: a.w, wrist: at.add(off), look: cm.group.getWorldPosition(V()), curl: [0.1, 0.12, 0.15, 0.2], thumb: 0.1 };
    }
    // flip: the fingers take the near edge and ride it over until it falls away
    const F = a.F;
    // the middle of the near edges of all the cards it is turning
    const edge = V();
    for (const c of a.cms) edge.add(c.bodyWorld(a.cms.length > 1 ? 0 : CARD_W * 0.25, 0, CARD_H / 2));
    edge.multiplyScalar(1 / a.cms.length);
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
      if (!cm || hand[i].dealT < 1 || hand[i].gone || hand[i].muckT != null) continue;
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
