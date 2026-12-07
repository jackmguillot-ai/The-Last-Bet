// Hand3D: your own hands, up close, and the cards you hold, in 3D. Your
// sculpted body sits in your chair (head hidden: the camera is in it); its
// arms are driven by IK to where the cards are.
//
// Cards are dealt into your left hand, face down, fanned about the thumb.
// PEEK brings the right hand over: it bends the near corner up and you read
// the index printed on the underside, then it lets the corner fall back.
// FLIP takes the card by its edge, turns it over in the air and slaps it
// face up on the felt, where the table takes it from there.
//
// The public surface matches the old HandView (deal, hold, setCard, peek,
// flip, release, clear, owns, busy, holding, hit, onLand, onSound, visible).
import * as THREE from '../vendor/three/three.module.js';
import { CardMesh, CARD_W, CARD_H, cardTexture } from './table3d.js';
import { TABLE } from './layout3d.js';
import { fbm } from '../render/noise.js';

const DEAL = 0.62;
const PEEK = { reach: 0.42, lift: 0.55, hold: 1.15, drop: 0.38 };
const PEEK_END = PEEK.reach + PEEK.lift + PEEK.hold + PEEK.drop;
const FLIP = { grab: 0.26, turn: 0.56 };
const FLIP_LAND = FLIP.grab + FLIP.turn;
const FAN = 0.17;

const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const TT = TABLE.top;

// mirrored copy of a texture, for the far side of a card
const mirrorCache = new Map();
function mirrored(tex) {
  let m = mirrorCache.get(tex);
  if (!m) { m = tex.clone(); m.wrapS = THREE.RepeatWrapping; m.repeat.x = -1; m.offset.x = 1; m.needsUpdate = true; mirrorCache.set(tex, m); }
  return m;
}

export class Hand3D {
  constructor(world, cast) {
    this.world = world;
    this.cast = cast;
    this.cards = [];          // [{ index, card, dealT, peek, flip, peeked, mesh }]
    this.raise = 0;
    this.time = 0;
    this.onLand = null;
    this.onSound = null;
    this.visible = false;
    this.id = null; this.look = null;
    this.group = new THREE.Group();
    world.scene.add(this.group);
    this.emote = null; this.lean = 0;
    this.st = { L: {}, R: {} };
    this._q = new THREE.Quaternion();
  }

  setOwner(id, look) { this.id = id; this.look = look; }
  get holding() { return this.cards.length > 0; }
  owns(index = 0) { return this.cards.some((c) => c.index === index); }
  _get(index) { return this.cards.find((c) => c.index === index); }
  busy(index = 0) { const c = this._get(index); return !!(c && (c.peek || c.flip || c.dealT < 1)); }

  _newCard(index) {
    const mesh = new CardMesh();
    mesh.back.material = mesh.back.material.clone();
    this.group.add(mesh.group);
    return { index, card: null, dealT: 0, peek: null, flip: null, peeked: false, sound: false, mesh };
  }
  deal(index = 0, delay = 0) {
    if (this._get(index)) return;
    const c = this._newCard(index);
    c.dealT = -delay / DEAL;
    this.cards.push(c);
    this.cards.sort((a, b) => a.index - b.index);
  }
  hold(index = 0, card = null) {
    if (this._get(index)) return;
    this.deal(index, 0);
    const c = this._get(index);
    c.dealT = 1; c.card = card; c.sound = true;
    this.raise = 1;
  }
  setCard(index, card) { const c = this._get(index); if (c && card && !card.hidden) c.card = card; }
  peek(index = 0) {
    const c = this._get(index);
    if (!c || c.flip || c.peek) return false;
    if (c.dealT < 1) { c.peekQueued = true; return true; }
    c.peek = { t: 0 };
    return true;
  }
  flip(index = 0) {
    const c = this._get(index);
    if (!c || c.flip) return false;
    if (c.peek) {
      c.flipQueued = true;
      if (c.peek.t < PEEK.reach + PEEK.lift + 0.25) c.peek.t = Math.max(c.peek.t, PEEK.reach + PEEK.lift + Math.min(0.25, PEEK.hold));
      else c.peek.t = Math.max(c.peek.t, PEEK_END - PEEK.drop);
      return true;
    }
    if (c.dealT < 1) { c.flipQueued = true; return true; }
    c.flip = { t: 0 };
    return true;
  }
  _drop(c) { this.group.remove(c.mesh.group); this.cards = this.cards.filter((x) => x !== c); }
  release(index = 0) {
    const c = this._get(index);
    if (!c) return;
    this._drop(c);
    if (this.onLand) this.onLand(index, c.card, true);
  }
  clear() { for (const c of [...this.cards]) this._drop(c); }

  update(dt, t, { emote = null, lean = 0 } = {}) {
    this.time = t;
    this.emote = emote; this.lean = lean;
    const want = this.cards.some((c) => !c.flip) ? 1 : 0;
    this.raise += (want - this.raise) * Math.min(1, dt * (want ? 5 : 4.2));
    for (const c of [...this.cards]) {
      if (c.dealT < 1) {
        c.dealT = Math.min(1, c.dealT + dt / DEAL);
        if (c.dealT > 0 && !c.sound) { c.sound = true; this.onSound?.('deal'); }
        if (c.dealT >= 1 && c.peekQueued) { c.peekQueued = false; c.peek = { t: 0 }; }
        else if (c.dealT >= 1 && c.flipQueued) { c.flipQueued = false; c.flip = { t: 0 }; }
      }
      if (c.peek) {
        const p0 = c.peek.t;
        c.peek.t += dt;
        if (p0 < PEEK.reach && c.peek.t >= PEEK.reach) this.onSound?.('peek');
        if (c.peek.t >= PEEK.reach + PEEK.lift * 0.6) c.peeked = true;
        if (c.peek.t >= PEEK_END) {
          c.peek = null; c.peeked = true;
          if (c.flipQueued) { c.flipQueued = false; c.flip = { t: 0 }; }
        }
      }
      if (c.flip) {
        const f0 = c.flip.t;
        c.flip.t += dt;
        if (f0 < FLIP.grab && c.flip.t >= FLIP.grab) this.onSound?.('flip');
        if (c.flip.t >= FLIP_LAND) {
          this.onSound?.('slap');
          this._drop(c);
          if (this.onLand) this.onLand(c.index, c.card, false);
        }
      }
    }
    this._layout(dt);
  }

  // ---------------------------------------------------------------- poses
  get eye() { return this.cast.camEye; }
  _emoteK() {
    const e = this.emote;
    const env = e ? Math.sin(Math.min(1, e.t / (e.dur || 1.2)) * Math.PI) : 0;
    return {
      spread: e && e.kind === 'shrug' ? env : 0,
      lift: (e && e.kind === 'shrug' ? 0.03 * env : 0) + this.lean * 0.04,
      knock: e && e.kind === 'knock' ? Math.max(0, Math.sin(e.t * Math.PI * 6)) * 0.05 * env : 0,
      laugh: e && e.kind === 'laugh' ? Math.abs(Math.sin(e.t * 16)) * 0.01 * env : 0,
    };
  }
  // the hold frame: where the left thumb pins the card(s), and how they lie
  _holdFrame() {
    const t = this.time;
    const nervous = this.id === 'debtor' ? 1 : this.id === 'kid' ? 0.6 : this.id === 'saint' ? 0.45 : 0.2;
    const trem = (fbm(t * 5, 3.1, 71, 2) - 0.5) * nervous * 0.006;
    const e = this._emoteK();
    const E = this.eye;
    // held low in front of you (in the bottom of your view), tilted up toward your eyes
    const grip = V(E.x - 0.04 + trem, E.y - 0.175 + Math.sin(t * 1.6) * 0.003 + e.lift - e.laugh, E.z - 0.34 - this.lean * 0.04);
    // card frame: +y = the side facing you, +z = toward you (its bottom edge)
    const tilt = 0.95; // radians up from flat
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, Math.PI + 0.12 + Math.sin(t * 0.7) * 0.012, -0.06, 'YXZ'));
    return { grip, q };
  }
  // card transform for card c (held, mid-deal, mid-flip)
  _cardPose(c) {
    const H = this._holdFrame();
    const held = this.cards.filter((x) => !x.flip);
    const n = Math.max(1, held.length);
    const slot = held.indexOf(c);
    const fan = slot < 0 ? 0 : (slot - (n - 1) / 2) * FAN;
    const peekK = c.peek ? this._peekK(c.peek.t) : 0;
    // fan about the grip (the near-left corner), the looked-at card lifts toward you
    const q = H.q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), -fan));
    const gripLocal = V(-CARD_W / 2 + 0.007, 0, CARD_H / 2 - 0.008);
    const pos = H.grip.clone().sub(gripLocal.clone().applyQuaternion(q)).add(V(0, peekK * 0.01, peekK * 0.012));
    if (c.dealT < 1) {
      const e = ease(clamp01(c.dealT));
      const from = this.cast.dealerHand(V());
      const p = from.clone().lerp(pos, e); p.y += Math.sin(e * Math.PI) * 0.18;
      const q0 = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, e * 6, 0));
      return { pos: p, q: q0.slerp(q, e), roll: 0, show: c.dealT > 0, face: false };
    }
    if (c.flip) {
      const ft = c.flip.t;
      const u = ease(clamp01((ft - FLIP.grab) / FLIP.turn));
      const g = ease(clamp01(ft / FLIP.grab));
      const land = V(0.1, TT + 0.0009, TABLE.rz - 0.3);
      const qLand = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI + 0.03, 0));
      const p = pos.clone().add(V(0, g * 0.01, 0)).lerp(land, u); p.y += Math.sin(u * Math.PI) * 0.12;
      const qq = q.clone().slerp(qLand, u);
      return { pos: p, q: qq, roll: u * Math.PI, show: true, face: u > 0.5, air: Math.sin(u * Math.PI) };
    }
    return { pos, q, roll: 0, show: true, face: false, peekK };
  }
  _peekK(t) {
    if (t < PEEK.reach) return 0;
    if (t < PEEK.reach + PEEK.lift) return ease((t - PEEK.reach) / PEEK.lift);
    if (t < PEEK.reach + PEEK.lift + PEEK.hold) return 1;
    return 1 - ease((t - (PEEK_END - PEEK.drop)) / PEEK.drop);
  }

  _layout(dt) {
    for (const c of this.cards) {
      const P = this._cardPose(c);
      const m = c.mesh;
      m.group.visible = P.show && this.visible;
      m.group.position.copy(P.pos);
      m.group.quaternion.copy(P.q);
      // the turn over (about the card's long side), swapping faces edge-on
      if (P.roll) m.group.rotateZ(P.face ? P.roll - Math.PI : P.roll);
      m.setFace(P.face ? c.card : null);
      // the underside carries the face (mirrored, as printed on the far side)
      const under = mirrored(cardTexture(c.card || 'blank'));
      if (m.back.material.map !== under) { m.back.material.map = m.back.material.emissiveMap = under; m.back.material.needsUpdate = true; }
      // the peek: the near right corner folds up toward you
      const tremble = c.peek && c.peek.t > PEEK.reach + PEEK.lift && c.peek.t < PEEK_END - PEEK.drop ? Math.sin(this.time * 23) * 0.025 + Math.sin(this.time * 7.3) * 0.03 : 0;
      const pk = P.peekK || 0;
      m.bend(pk > 0 ? pk * 2.75 + tremble : 0, 0.008 + pk * 0.032, 1, 1);
    }
  }

  // world position of a card's near-right corner (where the right thumb goes)
  _corner(c) {
    const g = c.mesh.geo.attributes.position;
    // the vertex at local (+w/2, +h/2): last column of the last row
    const i = g.count - 1;
    return V(g.getX(i), g.getY(i), g.getZ(i)).applyMatrix4(c.mesh.group.matrixWorld);
  }

  // ---------------------------------------------------------------- posing your body
  pose(rec, dt) {
    if (!rec) return;
    const m = rec.model;
    this.group.updateMatrixWorld(true);
    m.reset();
    m.hideHead(true);
    const t = this.time, e = this._emoteK();
    const breath = Math.sin(t * 1.6);
    m.rot('spine', 0.05 + this.lean * 0.15 + breath * 0.006, 0, 0);
    m.rot('chest', 0.04 + this.lean * 0.1 + breath * 0.01, 0, 0);
    const toM = (p) => m.root.worldToLocal(p.clone());
    m.root.updateMatrixWorld(true);
    // left: on the felt when empty, up holding the cards when not
    const bindL = V(...m.bind.handL), bindR = V(...m.bind.handR);
    const H = this._holdFrame();
    // the wrist sits below and behind the pinch
    const heldWrist = toM(H.grip.clone().add(V(-0.045, -0.05, 0.05)));
    const restL = bindL.clone().add(V(e.spread * 0.07, e.lift + e.laugh, 0));
    const k = ease(this.raise);
    const tL = restL.clone().lerp(heldWrist, k);
    // right: rest, or at the card's corner (peek) / edge (flip)
    let tR = bindR.clone().add(V(-e.spread * 0.07, e.lift + e.knock + e.laugh, -e.knock * 0.3));
    let pin = false, curlR = [0.15, 0.2, 0.22, 0.25], thumbR = 0.1;
    for (const c of this.cards) {
      if (c.peek) {
        const tip = toM(this._corner(c));
        const tt = c.peek.t;
        const atCard = tip.clone().add(toM(H.grip.clone().add(V(0.06, -0.03, 0.06))).sub(toM(H.grip)));
        if (tt < PEEK.reach) tR = tR.lerp(atCard, ease(tt / PEEK.reach));
        else if (tt < PEEK_END - PEEK.drop * 0.3) { tR = atCard; pin = true; }
        curlR = [0.5, 0.8, 1.1, 1.2]; thumbR = 0.2;
        break;
      }
      if (c.flip) {
        const P = this._cardPose(c);
        const edge = toM(P.pos.clone().add(V(CARD_W * 0.5, 0, 0).applyQuaternion(P.q)).add(V(0.05, -0.03, 0.05)));
        const ft = c.flip.t;
        if (ft < FLIP.grab + FLIP.turn * 0.42) { tR = ft < FLIP.grab ? tR.lerp(edge, ease(ft / FLIP.grab)) : edge; pin = ft >= FLIP.grab; }
        curlR = [0.6, 0.7, 0.9, 1.0]; thumbR = 0.5;
        break;
      }
    }
    const pL = this._spring(this.st.L, tL, dt, k > 0.5);
    const pR = this._spring(this.st.R, tR, dt, pin);
    m.reach('L', pL, V(0.8, -1, -0.3).normalize());
    m.reach('R', pR, V(-0.8, -1, -0.3).normalize());
    // the holding hand turns palm-up under the card, thumb over the corner
    if (k > 0.05) {
      m.rot('handL', -0.5 * k, 0.4 * k, -1.2 * k);
      m.fingers('L', [0.35 * k + 0.1, 0.45 * k + 0.12, 0.55 * k + 0.14, 0.65 * k + 0.16], 0.9 * k, 0.4);
    } else m.fingers('L', [0.12, 0.15, 0.18, 0.2], 0.1, 0.3);
    if (e.knock > 0.001) { curlR = [1.4, 1.5, 1.5, 1.4]; thumbR = 0.9; }
    m.fingers('R', curlR, thumbR, 0.2);
  }
  _spring(s, target, dt, pinned) {
    if (!s.p) { s.p = target.clone(); s.v = V(); }
    if (pinned) { s.p.lerp(target, Math.min(1, dt * 18)); s.v.set(0, 0, 0); return s.p; }
    const a = target.clone().sub(s.p).multiplyScalar(150).addScaledVector(s.v, -21);
    s.v.addScaledVector(a, Math.min(dt, 0.033));
    s.p.addScaledVector(s.v, Math.min(dt, 0.033));
    if (!Number.isFinite(s.p.x + s.p.y + s.p.z)) { s.p = target.clone(); s.v.set(0, 0, 0); }
    return s.p;
  }

  // which held card (index) is under a layout point (480x270), top-most first
  hit(x, y) {
    for (let i = this.cards.length - 1; i >= 0; i--) {
      const c = this.cards[i];
      if (c.flip || c.dealT < 1) continue;
      c.mesh.group.updateMatrixWorld(true);
      const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => this.world.project(V(sx * CARD_W / 2 * 1.1, 0, sz * CARD_H / 2 * 1.1).applyMatrix4(c.mesh.group.matrixWorld)));
      if (inPoly(pts, x, y)) return c.index;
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
