// Chamber3D: THE CHAMBER on the felt.
//
//   The turntable in the middle of the table: a turned wooden foot with a
//   brass column, a boom that swings to any chair, and the brass carriage
//   that rides out along it with the revolver lying on its side, barrel to
//   the middle, grip toward whoever is to take it up.
//   The revolver in its working parts: the cylinder swings out on its crane,
//   turns a chamber at a time, spins, takes rounds and gives them up; the
//   hammer goes back and falls.
//   The rounds: live (brass case, dark lead nose) and empty (dull steel,
//   crimped shut), easy to tell apart on the felt; in the cylinder only their
//   heads show, and those are the same brass for both.
//   The dealer's things: the loading block the rounds stand in, the dish the
//   spent ones are stood on, the tin the unfired go back into, and the long
//   croupier's stick in its bracket at his right hand.
//   The brass cups the bids go under, the pot around the turntable's foot,
//   the cards he cuts for a tie, the red lamp on whoever bid least.
//   THE LAST BET: the room goes down to one lamp.
//
// What the dealer does with all of it is a queue of actions (load, spin,
// snap, set, peek, whisper, pocket, respin, veto, second, pluck, unload,
// retrieve), each a timeline his arms follow (Cast asks dealerPose() and
// attachDealer()). The players' arms (taking up the gun, aiming, the shot,
// the hit, the revival) are in chamberRig.js. Nothing here decides anything:
// the snapshot says what is, the events say how it got there.
import * as THREE from '../vendor/three/three.module.js';
import { buildRevolver, GYC, CRANE_AT, CYL_IN_CRANE, HAMMER_AT, HAMMER_BACK, CH_R, CYL_REAR } from './revolver3d.js';
import { TABLE, SLOT_ANG, seatFrame } from './layout3d.js';
import { geometryFrom, propMaterial } from './materials.js';
import { lathe, glow } from './geom.js';
import { CardMesh } from './table3d.js';
import { GRIP_PT, MUZZLE, PALM, GRIP_Q } from './execution.js';
import { ChamberRig } from './chamberRig.js';
import { ReviveRig } from './reviveRig.js';
import { damageHead } from './damage.js';

const TT = TABLE.top;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const seg = (t, a, b) => ease((t - a) / (b - a));
const lin = (t, a, b) => clamp((t - a) / (b - a), 0, 1);
const lerpArr = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const basisQ = (X, Y, Z) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
const axesOf = (q) => ({ X: V(1, 0, 0).applyQuaternion(q), Y: V(0, 1, 0).applyQuaternion(q), Z: V(0, 0, 1).applyQuaternion(q) });
const GRIP_QI = GRIP_Q.clone().invert();

// heights of the turntable's working surfaces
export const HUB_TOP = TT + 0.106;
export const BOOM_TOP = HUB_TOP + 0.017;
export const TRAY_TOP = BOOM_TOP + 0.0095;
// the boom's yaw for a direction on the felt (local +x of the boom points there)
export const dirAng = (dx, dz) => Math.atan2(-dz, dx);
const HOME = { ang: Math.PI / 2, r: 0.73 };
// the dealer's things on his side of the felt (his left is world +x)
const BLOCK = V(0.29, TT, -0.8);
const DISH = V(0.25, TT, -0.67);
const TIN = V(0.48, TT, -0.88);
const STICK_FOOT = V(-0.64, 0, -1.03);   // the bracket at his right, the stick stood up in it
const STICK_LEN = 1.62;
const HOLE = (i) => V(BLOCK.x + (i - 2.5) * 0.032, TT + 0.013, BLOCK.z);
const DISH_AT = (i) => V(DISH.x + (i - 2.5) * 0.033, TT + 0.0055, DISH.z);
// the gun in its own space (see props3d.js chamberFrame)
const SWING_OUT = 1.45;
const STEP = Math.PI / 3;
// where the house takes back what nobody stayed for: his edge of the felt
const HOUSE_Z = -0.52;
// the dealer's scale (cast.js)
const DS = 1.1;

// SUITS in the rules are letters; the card art wants names
const SUIT_NAME = { c: 'clubs', d: 'diamonds', h: 'hearts', s: 'spades' };

// ---------------------------------------------------------------- rounds
// A round stands on its head at the origin and points up +y. Types:
//   live   brass case, lead nose            fired  brass case, mouth open
//   empty  brass rim, dull steel crimped    head   only the head (in a bore)
function roundGeos() {
  const rim = [[0.0001, 0], [0.0049, 0], [0.0049, 0.0012], [0.0039, 0.0014]];
  return {
    rim: lathe([...rim, [0.0039, 0.0024], [0.0042, 0.0026], [0.0042, 0.005], [0.0001, 0.005]], 16),
    brass: lathe([[0.0042, 0.0026], [0.0042, 0.024], [0.0041, 0.0248], [0.0001, 0.0248]], 16),
    lead: lathe([[0.0039, 0.024], [0.0039, 0.028], [0.0035, 0.032], [0.0024, 0.0352], [0.0008, 0.0362], [0.0001, 0.0363]], 16),
    steel: lathe([[0.0042, 0.0026], [0.0042, 0.024], [0.0034, 0.0275], [0.0016, 0.0292], [0.0001, 0.0294]], 16),
    mouth: lathe([[0.0042, 0.0026], [0.0042, 0.024], [0.0036, 0.0242], [0.0036, 0.006]], 16),
    primer: new THREE.CylinderGeometry(0.0016, 0.0016, 0.0004, 10).translate(0, -0.0001, 0),
  };
}

class Round {
  constructor(G, M) {
    this.g = new THREE.Group();
    const mk = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; this.g.add(m); return m; };
    this.rim = mk(G.rim, M.brass);
    this.primer = mk(G.primer, M.primer);
    this.brass = mk(G.brass, M.brass);
    this.lead = mk(G.lead, M.lead);
    this.steel = mk(G.steel, M.steel);
    this.mouth = mk(G.mouth, M.brassIn);
    this.type = undefined;
    this.set(null);
  }
  set(type) {
    if (type === this.type) return;
    this.type = type;
    this.g.visible = !!type;
    this.brass.visible = type === 'live';
    this.lead.visible = type === 'live';
    this.steel.visible = type === 'empty';
    this.mouth.visible = type === 'fired';
    this.primer.visible = !!type;
  }
}

// ---------------------------------------------------------------- the scene
export class Chamber3D {
  constructor(world, builder, { table, cast, seating, blood, exec }) {
    this.world = world; this.table = table; this.cast = cast; this.seating = seating; this.blood = blood; this.exec = exec;
    this.listeners = {};
    this.group = new THREE.Group();
    this.group.visible = false;
    world.scene.add(this.group);
    this.on = false;
    this.s = null;              // the chamber's snapshot
    this.state = null;          // the whole table snapshot
    this.meId = null;
    this.clock = 0;
    this._build(builder);
    // the boom: yaw and the carriage's distance out, tweened
    this.boom = { ang: HOME.ang, r: HOME.r, tw: null, lastTick: HOME.ang };
    // the gun: where it is and who has it
    //   mode 'carriage' | 'dealer' | 'holder' | 'felt' | 'stick'
    this.gun = { mode: 'carriage', swing: 0, rho: 0, spin: 0, cock: 0, blend: 1, rel0: null, felt: null, hand: null, flash: 0 };
    // what is in each chamber, as this screen knows it: null (empty bore),
    // 'head' (a round, unknown), 'live' / 'empty' (seen going in), 'fired' /
    // 'spentEmpty' (fired from, not yet plucked)
    this.cyl = [null, null, null, null, null, null];
    this.blockRounds = [null, null, null, null, null, null];
    this.spentShown = [];       // types on the dish
    this.peekMine = null;       // your PEEK: { live } of the chamber under the hammer
    this.dq = [];               // the dealer's actions
    this.cups = new Map();      // seat -> cup state
    this.flying = [];           // chips in the air
    this.pot = { shown: 0, target: 0, holdUntil: 0 };
    this.cascade = null;
    this.cuts = [];             // the cards he cut: { cm, seat, card, t, glow }
    this.exposedSeat = null; this.spotK = 0;
    this.lastBet = 0; this.lastBetTarget = 0;
    this.damage = new Map();    // playerId -> { stage, model, handle, seed, side }
    this.rig = new ChamberRig(this);
    this.revRig = new ReviveRig(this, builder);
    this._v = V(); this._q = new THREE.Quaternion();
  }
  on_(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  emit(ev, d) { (this.listeners[ev] || []).forEach((f) => f(d)); }
  sound(kind, extra = {}) { this.emit('sound', { kind, ...extra }); }

  // ---------------------------------------------------------------- build
  _build(builder) {
    const g = this.group;
    const sculpt = (name, prio, fn) => builder.prop(name, prio).then((geo) => {
      const m = new THREE.Mesh(geometryFrom(geo, { skinned: false }), propMaterial(geo));
      m.castShadow = true; m.receiveShadow = true;
      fn(m);
      return m;
    });
    // the turntable
    this.base = new THREE.Group(); g.add(this.base);
    this.base.position.set(0, TT, 0);
    sculpt('turntableBase', 7, (m) => this.base.add(m));
    this.boomG = new THREE.Group(); g.add(this.boomG);
    this.boomG.position.set(0, HUB_TOP, 0);
    sculpt('turntableBoom', 7, (m) => this.boomG.add(m));
    this.carriage = new THREE.Group(); this.boomG.add(this.carriage);
    this.carriage.position.set(HOME.r, BOOM_TOP - HUB_TOP, 0);
    sculpt('turntableCarriage', 7, (m) => this.carriage.add(m));
    // the gun, in its working parts
    const RV = buildRevolver(builder, 8);
    this.gunG = RV.root; g.add(this.gunG);
    this.crane = RV.crane; this.cylG = RV.cylG; this.hammer = RV.hammer;
    // rounds
    const G = roundGeos();
    const M = {
      brass: new THREE.MeshStandardMaterial({ color: 0xc09848, roughness: 0.3, metalness: 0.45, emissive: 0x2a1c08 }),
      brassIn: new THREE.MeshStandardMaterial({ color: 0x8a6a2a, roughness: 0.45, metalness: 0.4, side: THREE.DoubleSide }),
      lead: new THREE.MeshStandardMaterial({ color: 0x3e3e46, roughness: 0.55, metalness: 0.25 }),
      steel: new THREE.MeshStandardMaterial({ color: 0x8a8c92, roughness: 0.75, metalness: 0.2 }),
      primer: new THREE.MeshStandardMaterial({ color: 0x9a7a4a, roughness: 0.4, metalness: 0.4 }),
    };
    this.roundMats = M;
    this.inCyl = [];
    for (let k = 0; k < 6; k++) {
      const r = new Round(G, M);
      const a = k * STEP;
      r.g.position.set(CYL_REAR - 0.0012, Math.sin(a) * CH_R, -Math.cos(a) * CH_R);
      r.g.rotation.z = -Math.PI / 2;
      this.cylG.add(r.g);
      this.inCyl.push(r);
    }
    // your PEEK: a glow on the head of the round under the hammer
    this.peekGlow = new THREE.Mesh(new THREE.CircleGeometry(0.0052, 16), glow(0, 0, 0));
    this.peekGlow.rotation.y = -Math.PI / 2;
    this.peekGlow.visible = false;
    this.cylG.add(this.peekGlow);
    this.block = []; this.dish = [];
    for (let i = 0; i < 6; i++) {
      const r = new Round(G, M); r.g.position.copy(HOLE(i)); g.add(r.g); this.block.push(r);
      const d = new Round(G, M); d.g.position.copy(DISH_AT(i)); g.add(d.g); this.dish.push(d);
    }
    // the round in his fingers, and any that are on their way somewhere
    this.carried = new Round(G, M); g.add(this.carried.g);
    this.loose = [0, 1, 2, 3, 4, 5].map(() => { const r = new Round(G, M); g.add(r.g); return r; });
    // his things
    sculpt('roundBlock', 6, (m) => { m.position.copy(BLOCK); g.add(m); });
    sculpt('spentDish', 6, (m) => { m.position.copy(DISH); g.add(m); });
    sculpt('roundTin', 6, (m) => { m.position.copy(TIN); m.rotation.y = -0.5; g.add(m); });
    // the stick and its bracket
    this.stick = new THREE.Group(); g.add(this.stick);
    sculpt('croupierCane', 6, (m) => this.stick.add(m));
    const brass = new THREE.MeshStandardMaterial({ color: 0x9a7a3a, roughness: 0.35, metalness: 0.5 });
    const bracket = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.004, 8, 16), brass);
    ring.rotation.x = Math.PI / 2; ring.position.set(0, TT + 0.02, 0);
    const shank = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.03, 0.05), brass);
    shank.position.set(0, TT + 0.01, 0.03);
    const cupB = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.012, 0.03, 12), brass);
    cupB.position.set(0, 0.015, 0);
    bracket.add(ring, shank, cupB);
    bracket.position.set(STICK_FOOT.x, 0, STICK_FOOT.z);
    g.add(bracket);
    this.stickState = { held: false, grip: 0.9, tipTarget: null, dir: V(0, 1, 0), palm: null };
    this._stickRest();
    // the cups (one per chair; shown for those at the night)
    this.cupMeshes = [];
    const sealMat = new THREE.MeshStandardMaterial({ color: 0x7a0a0a, roughness: 0.5, emissive: 0x1a0000 });
    for (let i = 0; i < 6; i++) {
      const cg = new THREE.Group(); cg.visible = false; g.add(cg);
      const tilt = new THREE.Group(); cg.add(tilt);
      const body = new THREE.Group(); tilt.add(body);
      const seal = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.01, 0.003, 14), sealMat);
      seal.position.set(0, 0.0875, 0); seal.visible = false;
      body.add(seal);
      this.cupMeshes.push({ g: cg, tilt, body, seal });
    }
    sculpt('bidCup', 6, (m) => { this.cupMeshes.forEach((c, i) => c.body.add(i ? m.clone() : m)); });
    // muzzle flash and its light
    this.flash = new THREE.Group();
    const hot = glow(14, 9, 4), fire = glow(9, 3.2, 0.6);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.22, 10, 1, true).rotateZ(-Math.PI / 2).translate(0.11, 0, 0), fire);
    const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.035, 1), hot);
    const star = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.05), fire.clone()); star.material.side = THREE.DoubleSide;
    const star2 = star.clone(); star2.rotation.x = Math.PI / 2;
    star.position.x = star2.position.x = 0.07;
    this.flash.add(cone, ball, star, star2);
    this.flash.position.copy(MUZZLE);
    this.flash.scale.setScalar(1e-4);
    this.gunG.add(this.flash);
    this.light = new THREE.PointLight(0xffb060, 0, 7, 1.6);
    this.light.userData.keepLit = true;
    g.add(this.light);
    // the red lamp on whoever bid least
    this.spot = new THREE.SpotLight(0xff3020, 0, 4.5, 0.2, 0.55, 1.2);
    this.spot.userData.keepLit = true;
    this.spot.castShadow = false;
    g.add(this.spot, this.spot.target);
    // the cards he cuts
    this.cardPool = [];
  }

  // ---------------------------------------------------------------- geometry helpers
  // the boom's yaw and the carriage's reach for a chair
  seatAim(seat) {
    const a = SLOT_ANG['S' + seat];
    if (a == null) return { ...HOME };
    const f = seatFrame(a);
    const ex = f.x - f.nx * 0.26, ez = f.z - f.nz * 0.26;
    const d = Math.hypot(ex, ez);
    return { ang: dirAng(ex / d, ez / d), r: d - 0.34 };
  }
  // where a chair's cup stands
  cupSpot(seat) {
    const a = SLOT_ANG['S' + seat];
    if (a == null) return null;
    const f = seatFrame(a);
    return { x: f.x - f.nx * 0.42, z: f.z - f.nz * 0.42, nx: f.nx, nz: f.nz };
  }
  // the gun lying on the carriage, wherever the boom is now
  carriagePose(ang = this.boom.ang, r = this.boom.r) {
    const u = V(Math.cos(ang), 0, -Math.sin(ang));
    const X = u.clone().negate(), Y = V(0, 1, 0), Z = X.clone().cross(Y);
    const q = basisQ(X, Y, Z);
    const p = u.clone().multiplyScalar(r + 0.052);
    p.y = TRAY_TOP + 0.0065;
    return { p, q };
  }
  // wrist and hand frame (world) to hold the gun at pose {p, q} in the full grip
  gripFor(pose, s) {
    const Qh = pose.q.clone().multiply(GRIP_QI);
    const W = pose.p.clone().add(GRIP_PT.clone().applyQuaternion(pose.q)).sub(PALM.clone().multiplyScalar(s).applyQuaternion(Qh));
    return { W, Qh, ...axesOf(Qh) };
  }
  // the gun's pose in a hand (world wrist, hand quaternion)
  poseInHand(wrist, Qh, s) {
    const q = Qh.clone().multiply(GRIP_Q);
    const p = wrist.clone().add(PALM.clone().multiplyScalar(s).applyQuaternion(Qh)).sub(GRIP_PT.clone().applyQuaternion(q));
    return { p, q };
  }
  // a model's hand in the world: wrist position and frame (X thumb, Y back, Z fingers)
  handWorld(m, side) {
    const hq = m.modelQuat('hand' + side);
    const fr = m.frames[side];
    const rootQ = m.root.getWorldQuaternion(new THREE.Quaternion());
    const X = V(...fr.X).applyQuaternion(hq).applyQuaternion(rootQ);
    const Y = V(...fr.Y).applyQuaternion(hq).applyQuaternion(rootQ);
    const Z = V(...fr.Z).applyQuaternion(hq).applyQuaternion(rootQ);
    const s = m.root.getWorldScale(V()).x;
    const wrist = m.bones.find((b) => b.name === 'hand' + side).getWorldPosition(V());
    return { X, Y, Z, wrist, s, Qh: basisQ(X, Y, Z) };
  }
  // the point between thumb and index fingertips (a pinch), world
  pinchWorld(m, side) {
    const tip = (f) => {
      const j2 = m.bones.find((b) => b.name === f + '2' + side).getWorldPosition(V());
      const j3 = m.bones.find((b) => b.name === f + '3' + side).getWorldPosition(V());
      return j3.clone().addScaledVector(j3.clone().sub(j2), 0.8);
    };
    return tip('thumb').add(tip('index')).multiplyScalar(0.5);
  }
  // the tip of one finger, world
  tipWorld(m, side, f = 'index') {
    const j2 = m.bones.find((b) => b.name === f + '2' + side).getWorldPosition(V());
    const j3 = m.bones.find((b) => b.name === f + '3' + side).getWorldPosition(V());
    return j3.clone().addScaledVector(j3.clone().sub(j2), 0.9);
  }
  // a chamber's mouth (its back) in the world, and the gun's barrel axis
  chamberWorld(k, out = V()) {
    const a = k * STEP;
    out.set(CYL_REAR - 0.0012, Math.sin(a) * CH_R, -Math.cos(a) * CH_R);
    this.cylG.updateWorldMatrix(true, false);
    return out.applyMatrix4(this.cylG.matrixWorld);
  }
  // the chamber under the hammer now
  topChamber() { return ((Math.round(-this.gun.rho / STEP) % 6) + 6) % 6; }
  gunAxis() { return V(1, 0, 0).applyQuaternion(this.gunG.quaternion); }
  muzzleWorld(out = V()) { return out.copy(MUZZLE).applyQuaternion(this.gunG.quaternion).add(this.gunG.position); }
  setGunPose(pose) { this.gunG.position.copy(pose.p); this.gunG.quaternion.copy(pose.q); }
  gunPose() { return { p: this.gunG.position.clone(), q: this.gunG.quaternion.clone() }; }

  // ---------------------------------------------------------------- state
  sync(state, meId) {
    this.state = state; this.meId = meId;
    const s = state && state.chamber;
    const was = this.on;
    this.on = !!s;
    this.group.visible = this.on;
    this.exec.gun.visible = this.exec.cradle.visible = !this.on;
    if (!this.on) {
      if (was) this.reset();
      this.s = null;
      return;
    }
    if (!this.s || this.s.nid !== s.nid) { this.reset(); this._fresh = true; }
    this.s = s;
    this.pot.target = state.pot || 0;
    if (this._fresh) { this.pot.shown = this.pot.target; this._fresh = false; this._reconcile(true); }
    else if (!this.busy()) this._reconcile(false);
    // THE LAST BET holds until the night is over
    this.lastBetTarget = s.final && state.phase === 'playing' ? 1 : 0;
    // the red lamp follows the exposed through the aim and the shot
    this.exposedSeat = s.exposed && (s.phase === 'aim' || s.phase === 'shot' || s.phase === 'reveal') ? this._seatOf(s.exposed) : null;
    // your PEEK: shown on the round under the hammer, for you alone
    const mine = s.mine;
    this.peekMine = mine && mine.peek && mine.pullNo === s.pullNo ? mine.peek : null;
    // the cups during the bidding
    for (const st of s.seats) {
      const c = this._cup(st.seat);
      c.alive = st.lives > 0 && !st.out;   // a walker's cup goes with them
      if (s.phase === 'bidding' && !c.anim) {
        c.down = st.cup != null; c.sealed = st.cup === 'sealed';
        if (st.playerId === meId && mine && mine.pullNo === s.pullNo && mine.bid != null) c.amount = mine.bid;
      }
    }
    for (const [seat, c] of this.cups) if (!s.seats.some((x) => x.seat === seat)) { c.alive = false; }
    // damage the living carry
    for (const st of s.seats) if (st.damage > 0) this._damageOf(st.playerId).stage = Math.min(2, st.damage);
  }
  // is anything mid-animation (then the snapshot waits)
  busy() { return !!(this.boom.tw || this.dq.length || this.rig.busy()); }
  // put everything where the snapshot says, without animating
  _reconcile(hard) {
    const s = this.s;
    const at = s.gunAt != null ? this.seatAim(this._seatOf(s.gunAt) ?? -1) : HOME;
    if (hard || Math.abs(this.boom.ang - at.ang) > 0.01 || Math.abs(this.boom.r - at.r) > 0.005) { this.boom.ang = at.ang; this.boom.r = at.r; this.boom.tw = null; }
    // the loading is his to show (the rounds go in one at a time): only a
    // screen that has just arrived takes it as the snapshot says
    if (s.phase === 'loading' && !hard) {
      if (!s.lifted && this.gun.mode !== 'dealer') this.gun.mode = 'carriage';
      return;
    }
    // the dish shows what has been fired this loading
    this.spentShown = s.spent.map((l) => (l ? 'fired' : 'empty'));
    // the cylinder: as many rounds as are left (unknown which), the rest bores
    const left = s.phase === 'loading' && hard ? 0 : Math.max(0, 6 - s.spent.length - (s.counts.unknown || 0));
    const top = this.topChamber();
    for (let i = 0; i < 6; i++) this.cyl[(top + i) % 6] = i < left ? 'head' : null;
    this.blockRounds = [null, null, null, null, null, null];
    this.gun.swing = 0; this.gun.cock = 0;
    if (!s.lifted) this.gun.mode = 'carriage';
    else this.rig.adopt(s.holder, s.target);
  }
  _seatOf(id) { const p = this.state && this.state.players.find((x) => x.id === id); return p ? p.seat : null; }
  _cup(seat) {
    let c = this.cups.get(seat);
    if (!c) { c = { seat, down: false, sealed: false, amount: null, anim: null, lift: 0, alive: true, twist: 0, sealK: 0, chips: false }; this.cups.set(seat, c); }
    return c;
  }

  // a new night (or the table's reset): everything back in its place
  reset() {
    this.dq = []; this.flying = []; this.cascade = null;
    this.boom = { ang: HOME.ang, r: HOME.r, tw: null, lastTick: HOME.ang };
    this.gun = { mode: 'carriage', swing: 0, rho: 0, spin: 0, cock: 0, blend: 1, rel0: null, felt: null, hand: null, flash: 0 };
    this.cyl = [null, null, null, null, null, null];
    this.blockRounds = [null, null, null, null, null, null];
    this.spentShown = [];
    this.cups.clear();
    for (const c of this.cuts) c.cm.group.visible = false;
    this.cuts = [];
    this.exposedSeat = null;
    this.lastBetTarget = 0;
    this.stickState.held = false; this._stickRest();
    this.rig.reset();
    this.revRig.stop();
    this.restoreDamage();
    this.pot.shown = this.pot.target = 0;
  }
  restoreDamage() {
    for (const d of this.damage.values()) if (d.handle) d.handle.restore();
    this.damage.clear();
  }
  _damageOf(id) {
    let d = this.damage.get(id);
    if (!d) {
      let h = 7; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) | 0;
      // stage: the wounds; burns: brought back by the rig (its marks, the
      // corpse colour); dead: how far gone the colour is now (0..1)
      d = { stage: 0, model: null, handle: null, seed: (Math.abs(h) % 997) + 1, side: (Math.abs(h) & 1) ? 1 : -1, applied: -1, burns: 0, dead: 0 };
      this.damage.set(id, d);
    }
    return d;
  }
  // make a model wear its owner's damage (called before any wound is opened on it)
  wearDamage(model, id) {
    if (!this.on && !this.damage.has(id)) return;
    const d = this.damage.get(id);
    if (!d || d.stage <= 0) return;
    const key = d.stage * 10 + Math.min(9, d.burns);
    if (d.model !== model || d.applied !== key) {
      if (d.handle && d.model === model) d.handle.restore();
      d.model = model;
      d.handle = damageHead(model, d.stage, d.seed, d.side, d.burns);
      d.applied = key;
    }
    d.handle.setDead(d.dead);
  }
  damageStage(id) { const d = this.damage.get(id); return d ? d.stage : 0; }

  // ---------------------------------------------------------------- events
  onEvent(e) {
    if (!this.on && e.type !== 'chamber_final') return;
    const seatOf = (id) => (e.seat != null && id === e.playerId ? e.seat : this._seatOf(id));
    switch (e.type) {
      case 'chamber_final':
        this.lastBetTarget = 1;
        this.emit('lastbet', e);
        break;
      case 'chamber_unload': this.enqueue('unload', { left: e.left }); break;
      case 'chamber_load':
        if (e.step === 'lay') { this.enqueue('lay', { live: e.live, empty: e.empty }); this.enqueue('count', {}); }
        else if (e.step === 'load') this.enqueue('load', {});
        else if (e.step === 'spin') this.enqueue('spin', {});
        else if (e.step === 'snap') this.enqueue('snap', {});
        else if (e.step === 'set') this.enqueue('set', {});
        break;
      case 'chamber_bids_open':
        for (const c of this.cups.values()) { c.down = false; c.sealed = false; c.amount = null; c.chips = false; c.anim = null; c.lift = 0; c.twist = 0; c.sealK = 0; c.reveal = null; }
        this._clearCuts();
        this.exposedSeat = null;
        break;
      case 'chamber_bid': {
        const c = this._cup(e.seat);
        const mine = e.playerId === this.meId;
        const first = !c.down;
        if (mine && this.s && this.s.mine) c.amount = this.s.mine.bid;
        c.anim = { kind: e.sealed && !first && !e.chips ? 'seal' : 'slide', t: 0, chips: e.chips, seal: !!e.sealed };
        if (c.anim.kind === 'slide' && e.chips) this._flyChips(this.table.chipSpot(e.seat), this.cupSpot(e.seat), mine ? 5 : 3, 0.15, 2.6, null);
        break;
      }
      case 'chamber_reveal': {
        for (const b of e.bids) {
          const c = this._cup(b.seat);
          c.amount = b.amount; c.chips = b.amount > 0; c.down = true;
          c.anim = { kind: 'reveal', t: 0 };
        }
        this.pot.holdUntil = this.clock + 1.75;
        this.sound('cupsLift');
        break;
      }
      case 'chamber_cut': this._cut(e); break;
      case 'chamber_exposed': this.exposedSeat = seatOf(e.playerId); this.sound('exposed', { seat: this.exposedSeat }); break;
      case 'chamber_turn': {
        this._flushGunWork();
        const seat = seatOf(e.playerId);
        const to = this.seatAim(seat);
        this.turnTo(to.ang, to.r, 1.25);
        this.rig.expect(e.playerId, seat);
        break;
      }
      case 'chamber_bribe':
        if (e.kind === 'peek') this.enqueue('peek', { seat: e.seat, playerId: e.playerId });
        else if (e.kind === 'whisper') this.enqueue('whisper', { seat: e.seat, playerId: e.playerId });
        else if (e.kind === 'pocket') this.enqueue('pocket', { seat: e.seat });
        else if (e.kind === 'respin') this.enqueue('respin', {});
        else if (e.kind === 'veto') this.enqueue('veto', { holder: e.holder, target: e.target });
        else if (e.kind === 'second') this.enqueue('second', { seat: e.seat, playerId: e.playerId });
        break;
      case 'chamber_cascade': {
        // the pot streams to whoever is still in the chair (shared by what
        // each takes), or back across the felt to the house
        const shares = (e.shares && e.shares.length ? e.shares : e.seat != null ? [{ seat: e.seat, amount: e.amount }] : []).filter((x) => x.seat != null);
        const tot = shares.reduce((n, x) => n + Math.max(0, x.amount), 0) || 1;
        const to = e.house || !shares.length ? [{ seat: null, w: 1 }] : shares.map((x) => ({ seat: x.seat, w: Math.max(0.08, x.amount / tot) }));
        this.cascade = { seat: e.house ? null : e.seat, to, amount: e.amount, t: 0, from: this.pot.shown, house: !!e.house };
        this.sound('cascade', { seat: e.house ? null : e.seat });
        break;
      }
      // a walker takes their own money off the table: the chips go home to them
      case 'chamber_cashout': {
        const seat = seatOf(e.playerId);
        const from = this.cupSpot(seat), to = this.table.chipSpot(seat);
        if (from && to) this._flyChips(from, to, Math.min(14, 4 + Math.round(e.amount / 250)), 0.2, 1.4, null);
        this.sound('chips', { seat });
        break;
      }
      // a kill pays: the dead's money slides across the felt to the shooter
      case 'chamber_bounty': {
        const from = this.table.chipSpot(e.fromSeat), to = this.table.chipSpot(e.seat);
        if (from && to) this._flyChips(from, to, Math.min(16, 5 + Math.round(e.amount / 200)), 0.1, 0.9, () => this.sound('chips', { seat: e.seat }));
        break;
      }
      default: break;
    }
    this.rig.onEvent(e);
  }

  // the boom swings to a yaw and the carriage runs out to r
  turnTo(ang, r, dur = 1.25) {
    let d = ang - this.boom.ang;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    if (Math.abs(d) < 0.002 && Math.abs(r - this.boom.r) < 0.002) { this.boom.tw = null; return; }
    this.boom.tw = { a0: this.boom.ang, a1: this.boom.ang + d, r0: this.boom.r, r1: r, t: 0, dur: Math.max(0.5, dur * (0.45 + 0.55 * Math.abs(d) / Math.PI)) };
    this.sound('turnStart');
  }
  turnHome(dur = 1.25) { this.turnTo(HOME.ang, HOME.r, dur); }
  get atHome() { return !this.boom.tw && Math.abs(this.boom.ang - HOME.ang) < 0.01 && Math.abs(this.boom.r - HOME.r) < 0.01; }

  // ---------------------------------------------------------------- chips
  _flyChips(from, to, n, delay, speed, done, k0 = 0) {
    if (!from || !to) return;
    for (let i = 0; i < n; i++) this.flying.push({ from, to, t: -delay - i * 0.05, speed, k: (k0 + i) % 4, jx: (Math.random() - 0.5), done: i === n - 1 ? done : null, arc: 0.03 });
  }
  potSpot(i, n = 6) {
    const a = (i / n) * Math.PI * 2 + 0.3;
    return { x: Math.cos(a) * 0.205, z: Math.sin(a) * 0.205 };
  }
  // Table3D draws every chip on the felt in one instanced mesh; ours go in after its own
  chips(n, T) {
    if (!this.on) return n;
    // under (or, revealed, in front of) the cups
    for (const c of this.cups.values()) {
      if (!c.alive || !c.chips) continue;
      const sp = this.cupSpot(c.seat);
      if (!sp) continue;
      const amt = c.amount != null ? c.amount : 150;
      if (c.reveal && c.reveal.gone) continue;
      n = T._stack(n, sp.x, sp.z, Math.min(amt, 6000), c.seat + 11, sp.nz, -sp.nx);
    }
    // the pot round the turntable's foot
    const shown = this.pot.shown * (this.cascade ? 1 - ease(this.cascade.t / 2.6) : 1);
    if (shown > 1) {
      const per = shown / 6;
      for (let i = 0; i < 6; i++) { const p = this.potSpot(i); n = T._stack(n, p.x, p.z, per, 31 + i, -Math.sin((i / 6) * Math.PI * 2 + 0.3), Math.cos((i / 6) * Math.PI * 2 + 0.3)); }
    }
    for (const f of this.flying) {
      if (f.t < 0 || n >= T.maxChips) continue;
      const e = ease(f.t);
      const x = f.from.x + (f.to.x - f.from.x) * e + f.jx * 0.03 * Math.sin(e * Math.PI);
      const z = f.from.z + (f.to.z - f.from.z) * e;
      const y = TT + Math.sin(e * Math.PI) * f.arc + Math.abs(Math.sin(e * Math.PI * 3)) * 0.004 * (1 - e);
      T._chip(n++, x, y, z, f.k, Math.sin(e * 20) * 0.1, e * 6);
    }
    return n;
  }

  // ---------------------------------------------------------------- cards (a tie, cut)
  _clearCuts() { for (const c of this.cuts) c.cm.group.visible = false; this.cuts = []; }
  _cut(e) {
    this._clearCuts();
    e.cuts.forEach((c, i) => {
      let cm = this.cardPool[i];
      if (!cm) { cm = new CardMesh(); this.cardPool.push(cm); this.group.add(cm.group); }
      cm.setCard({ rank: c.card.rank, suit: SUIT_NAME[c.card.suit] || c.card.suit });
      cm.group.visible = false;
      this.cuts.push({ cm, seat: c.seat, t: -0.45 * i - 0.2, chosen: c.playerId === e.chosen, kind: e.kind });
    });
    this.enqueue('cut', { n: e.cuts.length });
  }
  _cardRest(seat) {
    const sp = this.cupSpot(seat);
    if (!sp) return null;
    // beside the cup, toward the middle, square to its owner
    return { x: sp.x - sp.nx * 0.12 + sp.nz * 0.02, z: sp.z - sp.nz * 0.12 - sp.nx * 0.02, ry: Math.atan2(sp.nx, sp.nz) };
  }

  // ---------------------------------------------------------------- the dealer's queue
  enqueue(kind, data) { this.dq.push({ kind, data, t: 0, dur: DUR[kind] || 1.5, started: false }); }
  // the turntable is about to swing: whatever he is doing with the gun, he finishes now
  _flushGunWork() {
    const keep = [];
    for (const a of this.dq) {
      if (GUN_WORK.has(a.kind)) { this._begin(a); a.t = a.dur; this._step(a, a.dur); this._end(a); }
      else keep.push(a);
    }
    this.dq = keep;
    if (this.gun.mode === 'dealer') { this.gun.mode = 'carriage'; this.gun.swing = 0; }
    this.carried.set(null);
  }
  _needsGunHome(a) { return GUN_WORK.has(a.kind) && a.kind !== 'snap' && a.kind !== 'spin' && a.kind !== 'set'; }
  _updateQueue(dt) {
    const a = this.dq[0];
    if (!a) return;
    if (!a.started) {
      // the gun has to be home on the carriage for him to take it up
      if (this._needsGunHome(a) && (!this.atHome || (this.gun.mode !== 'carriage' && this.gun.mode !== 'dealer'))) return;
      this._begin(a);
    }
    const speed = this.dq.length > 2 ? 1.8 : this.dq.length > 1 ? 1.25 : 1;
    const t0 = a.t;
    a.t = Math.min(a.dur, a.t + dt * speed);
    this._step(a, t0);
    if (a.t >= a.dur) { this._end(a); this.dq.shift(); }
  }
  _begin(a) {
    a.started = true;
    const d = a.data;
    if (a.kind === 'load') { this.gun.swing = 0; for (let i = 0; i < 6; i++) this.cyl[i] = null; this.gun.rho = 0; }
    if (a.kind === 'pocket') { d.k = this._fullChamber(); }
    if (a.kind === 'pluck') { d.k = this.topChamber(); d.type = this.cyl[d.k] === 'fired' ? 'fired' : 'empty'; d.slot = Math.min(5, this.spentShown.length); }
    if (a.kind === 'veto') { d.holderSeat = this._seatOf(d.holder); }
    if (a.kind === 'cut') { /* cards already queued */ }
  }
  _fullChamber() {
    const top = this.topChamber();
    for (let i = 1; i < 6; i++) { const k = (top + i) % 6; if (this.cyl[k]) return k; }
    return this.cyl[top] ? top : 0;
  }
  // the moments inside an action that change something or make a sound
  _step(a, t0) {
    const t = a.t, d = a.data;
    const at = (k) => t0 < k && t >= k;
    switch (a.kind) {
      case 'lay': {
        // six rounds out of the tin, stood in the block one by one (live first)
        const live = d.live ?? 1;
        for (let i = 0; i < 6; i++) if (at(LAY.t0 + i * LAY.each + LAY.each * 0.72)) { this.blockRounds[i] = i < live ? 'live' : 'empty'; this.sound('roundDown', { i }); }
        if (at(0.05)) this.spentShown = [];
        break;
      }
      case 'count': for (let i = 0; i < 6; i++) if (at(0.25 + i * 0.36)) this.sound('tap', { i }); break;
      case 'load': {
        if (at(GRAB.grab)) { this.gun.mode = 'dealer'; this.gun.rel0 = null; this.sound('gunUp'); }
        if (at(0.62)) this.sound('swingOut');
        for (let i = 0; i < 6; i++) {
          const s0 = LOAD.t0 + i * LOAD.each;
          if (at(s0 + LOAD.pick)) { this.carried.set(this.blockRounds[i]); this.blockRounds[i] = null; }
          if (at(s0 + LOAD.seat)) {
            const k = this.topChamber();
            this.cyl[k] = this.carried.type || 'head'; this.carried.set(null);
            this.sound('roundIn', { i });
          }
          if (at(s0 + LOAD.index)) { this.gun.rhoTo = this.gun.rho - STEP; this.sound('index'); }
        }
        break;
      }
      case 'spin':
        if (at(0.22)) { this.gun.spin = 28 + Math.random() * 8; this.sound('spin'); }
        if (at(0.6)) for (let k = 0; k < 6; k++) if (this.cyl[k]) this.cyl[k] = 'head';
        break;
      case 'snap': if (at(0.24)) this.sound('snap'); break;
      case 'set':
        if (at(SET.release)) { this.gun.mode = 'carriage'; this.sound('gunDown'); }
        break;
      case 'peek': case 'pocket': case 'respin': case 'unload': case 'pluck':
        if (at(GRAB.grab)) { this.gun.mode = 'dealer'; this.gun.rel0 = null; this.sound('gunUp'); }
        if (a.kind === 'peek' && at(0.9)) this.sound('peek', { seat: d.seat });
        if (a.kind !== 'peek' && at(0.62)) this.sound('swingOut');
        if (a.kind === 'pocket') {
          if (at(1.15)) { this.carried.set('head'); this.cyl[d.k] = null; this.sound('pluck'); }
          if (at(1.75)) { this.carried.set(null); this.sound('pocket'); }
        }
        if (a.kind === 'respin') {
          if (at(0.95)) { this.gun.spin = 30 + Math.random() * 8; this.sound('spin'); }
          if (at(1.45)) for (let k = 0; k < 6; k++) if (this.cyl[k]) this.cyl[k] = 'head';
        }
        if (a.kind === 'pluck') {
          if (at(1.1)) { this.carried.set(d.type); this.cyl[d.k] = null; this.sound('pluck'); }
          if (at(1.7)) { this.carried.set(null); this.spentShown = [...this.spentShown.slice(0, d.slot), d.type]; this.sound('roundDown'); }
        }
        if (a.kind === 'unload') {
          if (at(1.05)) { d.out = this.cyl.filter(Boolean).length; for (let k = 0; k < 6; k++) this.cyl[k] = null; this.sound('tipOut'); }
          if (at(1.75)) { d.out = 0; this.sound('tinDrop'); }
          if (at(1.95)) { this.spentShown = []; this.sound('sweep'); }
        }
        if (at(a.dur - 0.85)) this.sound('snap');
        if (at(a.dur - 0.22)) { this.gun.mode = 'carriage'; this.sound('gunDown'); }
        break;
      case 'veto':
        if (at(0.3)) this.sound('stickUp');
        if (at(VETO.hit)) { this.rig.knock(); this.sound('stickHit'); }
        break;
      case 'second': if (at(0.75)) this.sound('secondCock', { seat: d.seat }); break;
      case 'retrieve':
        if (at(0.85)) this.sound('stickHook');
        if (at(2.2)) { this.gun.mode = 'carriage'; this.sound('gunDown'); }
        break;
      default: break;
    }
  }
  _end(a) {
    const d = a.data;
    switch (a.kind) {
      case 'lay': { const live = d.live ?? 1; for (let i = 0; i < 6; i++) this.blockRounds[i] = i < live ? 'live' : 'empty'; this.spentShown = []; break; }
      case 'load':
        for (let i = 0; i < 6; i++) { if (this.blockRounds[i]) { this.cyl[(this.topChamber() + 6 - i) % 6] = this.blockRounds[i]; this.blockRounds[i] = null; } }
        if (this.gun.rhoTo != null) { this.gun.rho = this.gun.rhoTo; this.gun.rhoTo = null; }
        this.carried.set(null);
        this.gun.swing = SWING_OUT;
        break;
      case 'spin': for (let k = 0; k < 6; k++) if (this.cyl[k]) this.cyl[k] = 'head'; this.gun.spin = 0; break;
      case 'snap': this.gun.swing = 0; break;
      case 'set': this.gun.mode = 'carriage'; this.gun.swing = 0; break;
      case 'peek': case 'pocket': case 'respin': case 'unload': case 'pluck':
        this.gun.mode = 'carriage'; this.gun.swing = 0; this.gun.spin = 0; this.carried.set(null);
        if (a.kind === 'pocket' && d.k != null) this.cyl[d.k] = null;
        if (a.kind === 'unload') { for (let k = 0; k < 6; k++) this.cyl[k] = null; this.spentShown = []; }
        if (a.kind === 'pluck' && d.k != null) { this.cyl[d.k] = null; if (this.spentShown.length <= d.slot) this.spentShown = [...this.spentShown, d.type]; }
        if (a.kind === 'respin') for (let k = 0; k < 6; k++) if (this.cyl[k]) this.cyl[k] = 'head';
        break;
      case 'retrieve': this.gun.mode = 'carriage'; this.stickState.held = false; this._stickRest(); break;
      case 'veto': this.stickState.held = false; this._stickRest(); break;
      default: break;
    }
  }

  // the stick stood in its bracket
  _stickRest() {
    this.stick.position.copy(STICK_FOOT).add(V(0, 0.01, 0));
    // standing, leaning a little toward the table
    const dir = V(0.05, 1, 0.12).normalize();
    this.stick.quaternion.setFromUnitVectors(V(1, 0, 0), dir);
    this.stickState.dir = dir;
  }

  // ---------------------------------------------------------------- the dealer's body
  // Called by Cast with his model: the torso (lean, yaw, where he looks) and
  // either arm, in model space, for what he is doing; null when he is free
  // (his ordinary gestures play).
  dealerPose(m, toM, dirM, t) {
    if (!this.on) return null;
    const a = this.dq[0];
    if (!a || !a.started) return null;
    const fn = POSES[a.kind];
    if (!fn) return null;
    const r = fn.call(this, a, a.t, m, toM, dirM, t);
    if (r) r.kind = a.kind;
    return r;
  }
  // after his arms are posed: what is in his hands goes where his hands are
  attachDealer(m) {
    if (!this.on) return;
    const a = this.dq[0];
    if (this.gun.mode === 'dealer') {
      const h = this.handWorld(m, 'R');
      const inHand = this.poseInHand(h.wrist, h.Qh, h.s);
      // as it lay when he closed his hand on it, settling into the grip
      if (!this.gun.rel0) {
        const cur = this.gunPose();
        const Qi = h.Qh.clone().invert();
        this.gun.rel0 = { q: Qi.clone().multiply(cur.q), p: cur.p.clone().sub(h.wrist).applyQuaternion(Qi), k: 0 };
      }
      const r0 = this.gun.rel0;
      r0.k = Math.min(1, r0.k + 1 / 12);
      const k = ease(r0.k);
      const relInHand = { q: h.Qh.clone().invert().multiply(inHand.q), p: inHand.p.clone().sub(h.wrist).applyQuaternion(h.Qh.clone().invert()) };
      const q = h.Qh.clone().multiply(r0.q.clone().slerp(relInHand.q, k));
      const p = r0.p.clone().lerp(relInHand.p, k).applyQuaternion(h.Qh).add(h.wrist);
      this.gunG.position.copy(p); this.gunG.quaternion.copy(q);
    }
    // a round between his left finger and thumb
    if (this.carried.type) {
      const p = this.pinchWorld(m, 'L');
      const h = this.handWorld(m, 'L');
      this.carried.g.position.copy(p).addScaledVector(h.Z, -0.002);
      // nose along the fingers, a little down
      const up = h.Z.clone().negate();
      if (a && a.kind === 'load' && a._insert) {
        // going in: lined up with the chamber
        const ax = this.gunAxis();
        this.carried.g.quaternion.setFromUnitVectors(V(0, 1, 0), ax);
        this.carried.g.position.lerp(a._insert.p, a._insert.k);
      } else this.carried.g.quaternion.setFromUnitVectors(V(0, 1, 0), up.lengthSq() > 0.1 ? up.normalize() : V(0, 1, 0));
    }
    // the stick in his right hand
    if (this.stickState.held) {
      const h = this.handWorld(m, 'R');
      const palm = h.wrist.clone().addScaledVector(h.Z, 0.05 * h.s).addScaledVector(h.Y, -0.022 * h.s);
      const S = this.stickState;
      const dir = S.tipTarget ? S.tipTarget.clone().sub(palm).normalize() : S.dir;
      const g = S.tipTarget ? clamp(STICK_LEN - S.tipTarget.distanceTo(palm), 0.05, 1.0) : S.grip;
      this.stick.position.copy(palm).addScaledVector(dir, -g);
      this.stick.quaternion.setFromUnitVectors(V(1, 0, 0), dir);
      S.palm = palm; S.tip = palm.clone().addScaledVector(dir, STICK_LEN - g);
    }
  }

  // ---------------------------------------------------------------- frame
  update(dt, t) {
    this.clock += dt;
    if (!this.on) return;
    // the boom
    const b = this.boom;
    if (b.tw) {
      const w = b.tw;
      w.t += dt;
      const k = ease(w.t / w.dur);
      b.ang = w.a0 + (w.a1 - w.a0) * k;
      b.r = w.r0 + (w.r1 - w.r0) * k;
      if (w.t >= w.dur) { b.ang = w.a1; b.r = w.r1; b.tw = null; this.sound('turnStop'); }
      // the ratchet under the hub: a click every fifteen degrees
      const step = Math.PI / 12;
      if (Math.floor(b.ang / step) !== Math.floor(b.lastTick / step)) this.sound('ratchet');
    }
    b.lastTick = b.ang;
    while (b.ang > Math.PI * 2) b.ang -= Math.PI * 2;
    while (b.ang < -Math.PI * 2) b.ang += Math.PI * 2;
    this.boomG.rotation.y = b.ang;
    this.carriage.position.x = b.r;
    this._updateQueue(dt);
    this.rig.update(dt, t);
    this.revRig.idle(dt);
    // the cylinder: indexing (a chamber at a time), spinning (decaying), swung
    const G = this.gun;
    if (G.rhoTo != null) { G.rho += (G.rhoTo - G.rho) * Math.min(1, dt * 22); if (Math.abs(G.rhoTo - G.rho) < 0.002) { G.rho = G.rhoTo; G.rhoTo = null; } }
    if (G.spin > 0.05) {
      G.rho -= G.spin * dt;
      G.spin *= Math.exp(-dt * 1.6);
      if (G.spin < 3) { const snapTo = Math.round(G.rho / STEP) * STEP; G.rho += (snapTo - G.rho) * Math.min(1, dt * 10); if (G.spin < 0.6) { G.spin = 0; G.rho = snapTo; } }
      if (Math.random() < G.spin * dt * 1.2) this.sound('spinTick');
    }
    this.cylG.rotation.x = G.rho;
    this.crane.rotation.x = G.swing;
    this.hammer.rotation.y = G.cock * HAMMER_BACK;
    // the gun where it is
    if (G.mode === 'carriage') this.setGunPose(this.carriagePose());
    else if (G.mode === 'felt' && G.felt) this.setGunPose(G.felt);
    // rounds: the cylinder's, the block's, the dish's
    for (let k = 0; k < 6; k++) this.inCyl[k].set(this.cyl[k] === 'fired' ? 'fired' : this.cyl[k]);
    for (let i = 0; i < 6; i++) this.block[i].set(this.blockRounds[i]);
    for (let i = 0; i < 6; i++) this.dish[i].set(this.spentShown[i] || null);
    // your PEEK on the round under the hammer
    const top = this.topChamber();
    const pk = this.peekMine && this.cyl[top] && G.spin === 0;
    this.peekGlow.visible = !!pk;
    if (pk) {
      const a = top * STEP;
      this.peekGlow.position.set(CYL_REAR - 0.0016, Math.sin(a) * CH_R, -Math.cos(a) * CH_R);
      const live = this.peekMine.live;
      const p = 0.7 + 0.3 * Math.sin(t * 5);
      this.peekGlow.material.color.setRGB(live ? 4 * p : 0.6 * p, live ? 0.25 * p : 1.4 * p, live ? 0.15 * p : 1.6 * p);
    }
    // the dealer's queue: a round on its way back (unload) falls with his hand
    this._updateLoose(dt);
    // muzzle flash and its light
    G.flash = Math.max(0, G.flash - dt * 9);
    const fk = G.flash;
    this.flash.scale.setScalar(fk > 0.02 ? 0.6 + fk * 0.9 : 1e-4);
    this.flash.rotation.x += 1.7;
    this.light.intensity = fk * fk * 22;
    this.light.position.copy(this.muzzleWorld());
    // the cups
    this._updateCups(dt);
    // chips in flight
    for (const f of this.flying) { const t0 = f.t; f.t += dt * f.speed; if (t0 < 1 && f.t >= 1 && f.done) f.done(); }
    this.flying = this.flying.filter((f) => f.t < 1);
    // the pot shown eases to the table's, held while the revealed bids slide in
    if (this.clock >= this.pot.holdUntil && !this.cascade) this.pot.shown += (this.pot.target - this.pot.shown) * Math.min(1, dt * 3);
    if (this.cascade) {
      const c = this.cascade;
      const t0 = c.t;
      c.t += dt;
      // a steady stream of chips from the pot to the survivors (or the house)
      if (c.t < 2.6) {
        const n = Math.floor(c.t * 22) - Math.floor(t0 * 22);
        for (let i = 0; i < n; i++) {
          // whose chip this is, weighted by their share
          let r = Math.random(), dest = c.to[c.to.length - 1];
          for (const d of c.to) { if (r < d.w) { dest = d; break; } r -= d.w; }
          const to = dest.seat == null ? { x: (Math.random() - 0.5) * 0.12, z: HOUSE_Z } : this.table.chipSpot(dest.seat);
          if (!to) continue;
          const p = this.potSpot(Math.floor(Math.random() * 6));
          this.flying.push({ from: p, to, t: 0, speed: 1.6 + Math.random() * 0.6, k: Math.floor(Math.random() * 4), jx: (Math.random() - 0.5) * 2, arc: 0.05 + Math.random() * 0.05 });
        }
        if (Math.floor(c.t * 5) !== Math.floor(t0 * 5)) {
          const d = c.to[Math.floor(c.t * 5) % c.to.length];
          this.sound('chips', { seat: d.seat });
        }
      }
      if (c.t > 3.4) { this.cascade = null; this.pot.shown = this.pot.target; }
    }
    // the cut cards fly out from his hand and turn face up
    this._updateCuts(dt);
    // the red lamp
    const want = this.exposedSeat != null ? 1 : 0;
    this.spotK += (want - this.spotK) * Math.min(1, dt * (want ? 2.5 : 1.2));
    this.spot.intensity = this.spotK * 9;
    this.spot.visible = this.spotK > 0.01;
    if (this.exposedSeat != null) {
      const key = this._keyOf(this.exposedSeat);
      const h = this.cast.headWorld(key);
      this.spot.position.set(h.x * 0.75, 2.35, h.z * 0.75);
      this.spot.target.position.set(h.x, 1.05, h.z);
      this.spot.target.updateMatrixWorld();
    }
    // THE LAST BET: the room goes down to the one lamp over the table
    this.lastBet += (this.lastBetTarget - this.lastBet) * Math.min(1, dt * (this.lastBetTarget ? 0.55 : 1.5));
    this.world.lastBet = this.lastBet;
  }
  _keyOf(seat) {
    const s = this.seating.slots.find((x) => x.seat === seat);
    if (s) return s.key;
    return this.seating.me && this.seating.me.seat === seat ? 'ME' : 'S' + seat;
  }
  _updateLoose(dt) {
    const a = this.dq[0];
    const out = a && a.kind === 'unload' && a.started && a.data.out ? a.data.out : 0;
    for (let i = 0; i < 6; i++) this.loose[i].set(null);
    if (!out || !this._unloadPalm) return;
    // tipped out into his left palm: a little heap of heads
    for (let i = 0; i < out; i++) {
      const r = this.loose[i];
      r.set('head');
      const p = this._unloadPalm;
      r.g.position.set(p.x + Math.cos(i * 2.1) * 0.008, p.y + 0.004 + (i % 2) * 0.004, p.z + Math.sin(i * 2.1) * 0.008);
      r.g.rotation.set(Math.PI / 2 + i * 0.3, i * 1.3, 0.4 * i);
    }
  }
  _updateCups(dt) {
    for (let i = 0; i < 6; i++) this.cupMeshes[i].g.visible = false;
    let idx = 0;
    for (const c of this.cups.values()) {
      if (!c.alive || idx >= 6) continue;
      const sp = this.cupSpot(c.seat);
      if (!sp) continue;
      const M = this.cupMeshes[idx++];
      M.g.visible = true;
      M.g.position.set(sp.x, TT, sp.z);
      M.g.rotation.y = Math.atan2(sp.nx, sp.nz);
      let lift = 0, tilt = 0;
      const A = c.anim;
      if (A) {
        A.t += dt;
        if (A.kind === 'slide') {
          // tipped up on its far edge, the chips slid in under it, set down
          const k = seg(A.t, 0.0, 0.18) * (1 - seg(A.t, 0.62, 0.82));
          tilt = 0.55 * k; lift = 0.012 * k;
          if (A.t > 0.5 && A.chips) c.chips = true;
          if (A.t > 0.55) c.down = true;
          if (A.t > 0.66 && !A.knock) { A.knock = true; this.sound('cupDown', { seat: c.seat }); }
          if (A.t > 0.85) { c.anim = A.seal ? { kind: 'seal', t: 0 } : null; }
        } else if (A.kind === 'seal') {
          // a quarter turn, and the wax pressed on top
          c.twist = ease(A.t / 0.45) * (Math.PI / 2);
          if (A.t > 0.45) c.sealK = Math.min(1, (A.t - 0.45) / 0.2);
          if (A.t > 0.5 && !A.click) { A.click = true; this.sound('seal', { seat: c.seat }); }
          if (A.t > 0.7) { c.sealed = true; c.anim = null; }
        } else if (A.kind === 'reveal') {
          // every cup up at once, the chips seen, then pushed into the pot
          lift = 0.15 * seg(A.t, 0, 0.45) * (1 - seg(A.t, 1.85, 2.2));
          tilt = 0.25 * seg(A.t, 0.1, 0.45) * (1 - seg(A.t, 1.85, 2.2));
          if (A.t > 1.0 && !A.pushed) {
            A.pushed = true;
            if (c.chips) {
              const sp2 = this.cupSpot(c.seat);
              this._flyChips(sp2, this.potSpot(c.seat % 6), Math.min(6, 2 + Math.round(Math.log2((c.amount || 50) / 50 + 1))), 0, 1.6, null, c.seat);
              this.sound('chipsIn', { seat: c.seat });
            }
            c.chips = false;
          }
          if (A.t > 2.2) { c.anim = null; c.down = false; c.sealed = false; c.twist = 0; c.sealK = 0; this.sound('cupDown', { seat: c.seat }); }
        }
      } else if (!c.down) { c.twist = 0; c.sealK = 0; }
      M.g.position.y = TT + lift;
      // tipped about its far rim (toward the middle): the near side comes up
      M.tilt.position.set(0, 0, -0.04);
      M.tilt.rotation.x = -tilt;
      M.body.position.set(0, 0, 0.04);
      M.body.rotation.y = c.twist || 0;
      M.seal.visible = (c.sealK || 0) > 0.01 || (c.sealed && !A);
      M.seal.scale.setScalar(c.sealed && !A ? 1 : Math.max(0.01, c.sealK || 0));
    }
  }
  _updateCuts(dt) {
    const from = this.cast.dealerHand(V());
    let dealing = null;
    for (const c of this.cuts) {
      c.t += dt;
      const rest = this._cardRest(c.seat);
      if (!rest || c.t < 0) { c.cm.group.visible = false; continue; }
      const cm = c.cm;
      cm.group.visible = true;
      cm.pivot.rotation.set(0, 0, 0); cm.body.rotation.set(0, 0, 0); cm.body.position.set(0, 0, 0.0445);
      const k = Math.min(1, c.t / 0.5);
      const e = ease(k);
      cm.group.position.set(from.x + (rest.x - from.x) * e, TT + 0.0008 + (from.y - TT) * (1 - e) + Math.sin(e * Math.PI) * 0.08, from.z + (rest.z - from.z) * e);
      cm.group.rotation.set(0, rest.ry + (1 - e) * 2.5, 0);
      // turned face up as it lands
      const f = seg(c.t, 0.35, 0.75);
      cm.body.rotation.z = Math.PI * f;
      cm.body.position.y = Math.sin(Math.PI * f) * 0.03 + 0.0012 * f;
      if (k < 1 && (!dealing || k > dealing.k)) dealing = { seat: c.seat, k, to: V(rest.x, TT, rest.z) };
      if (c.t > 0.75 && !c.slap) { c.slap = true; this.sound('cardSlap', { seat: c.seat }); }
      cm.setGlow(c.chosen && c.t > 1.6 ? 0.6 + 0.3 * Math.sin(this.clock * 6) : 0);
    }
    if (dealing && !this.table.dealing) this.table.dealing = dealing;
  }
}

// how long each of his actions takes (s)
const DUR = { lay: 2.8, count: 2.4, load: 4.3, spin: 1.7, snap: 0.7, set: 1.1, peek: 2.6, whisper: 2.4, pocket: 2.8, respin: 2.6, unload: 2.6, pluck: 2.5, veto: 2.2, second: 1.5, cut: 1.2, retrieve: 2.9 };
const GUN_WORK = new Set(['load', 'spin', 'snap', 'set', 'peek', 'pocket', 'respin', 'unload', 'pluck']);
const LAY = { t0: 0.25, each: 0.42 };
const LOAD = { t0: 0.78, each: 0.58, pick: 0.2, seat: 0.43, index: 0.5 };
const GRAB = { reach: 0.38, grab: 0.42, lift: 0.62 };
const SET = { release: 0.82 };
const VETO = { grab: 0.38, out: 0.82, hit: 0.98, back: 1.5 };

// ---------------------------------------------------------------- his poses
// Each takes (action, t, model, toM, dirM, clock) and returns
//   { lean, yaw, look (world), grin, R: arm, L: arm }
// with an arm { W (model), F: { X, Y, Z } (model) | null, curl, thumb, spread, pin }.
// Hand frames are given in the world (thumb, back of hand, fingers) and
// converted here.
const OPEN = [0.12, 0.15, 0.18, 0.2], REST = [0.35, 0.42, 0.5, 0.58], GRIP = [0.92, 1.38, 1.46, 1.52], PINCH = [1.0, 1.3, 1.42, 1.5];
const POINT = [0, 1.5, 1.6, 1.6], CUP = [0.55, 0.6, 0.65, 0.7];

function armOf(side, W, F, curl, thumb, spread, dirM, toM) {
  let Fm = null;
  if (F) {
    // world thumb/back/fingers -> the model's frame for this side (the left
    // hand's X runs against its thumb)
    const thumb = dirM(F.X), back = dirM(F.Y), fing = dirM(F.Z);
    Fm = side === 'R' ? { X: thumb, Y: back, Z: fing } : { X: thumb.negate(), Y: back, Z: fing };
  }
  return { W: toM(W), F: Fm, curl, thumb, spread: spread ?? 0.15 };
}
// a hand frame from fingers (Z) and the back of the hand's rough direction
function frameZY(Z, Yhint) {
  Z = Z.clone().normalize();
  const Y = Yhint.clone().addScaledVector(Z, -Yhint.dot(Z)).normalize();
  const X = Y.clone().cross(Z).normalize();
  return { X, Y, Z };
}
function frameOfQ(q) { return axesOf(q); }

// The gun held up before his chest, cylinder toward him: the "working" hold.
function workPose(tilt = 0, side = 0) {
  // barrel down to his left and out over the felt; the gun's +y (the side
  // the cylinder swings to) up and back toward his eyes
  const X = V(0.62 + side * 0.2, -0.62 + tilt * 0.9, 0.48).normalize();
  const Yh = V(-0.1, 0.62, -0.78);
  const Y = Yh.addScaledVector(X, -Yh.dot(X)).normalize();
  const Z = X.clone().cross(Y);
  const p = V(-0.17, TT + 0.27, -0.95);
  return { p, q: basisQ(X, Y, Z) };
}
function lerpPose(A, B, k) { return { p: A.p.clone().lerp(B.p, k), q: A.q.clone().slerp(B.q, k) }; }

// the right hand on the gun: from rest, down to the carriage, the gun up to
// the working hold; and back
function gunArm(self, t, total, m, toM, dirM, mid, opts = {}) {
  const s = DS;
  const home = self.carriagePose(HOME.ang, HOME.r);
  const reachT = GRAB.reach, lift = GRAB.lift;
  const back0 = total - 0.85, release = total - 0.22;
  let pose, curl = GRIP, thumb = 0.95, F, W;
  const rest = { W: V(-0.25, TT + 0.05, -0.87) };
  if (t < reachT) {
    // reaching: the hand opens and comes down over the grip
    const g = self.gripFor(home, s);
    const k = ease(t / reachT);
    W = rest.W.clone().lerp(g.W.clone().addScaledVector(g.Y, 0.05), k);
    W.y += Math.sin(k * Math.PI) * 0.06;
    F = frameOfQ(g.Qh);
    curl = lerpArr(REST, [0.3, 0.4, 0.45, 0.5], k); thumb = 0.2 - 0.3 * k;
    const A = armOf('R', W, F, curl, thumb, 0.3, dirM, toM); A.blend = k;
    return { R: A, blend: k };
  }
  if (t < lift) {
    const g = self.gripFor(home, s);
    const k = seg(t, reachT, lift);
    W = g.W.clone().addScaledVector(g.Y, 0.05 * (1 - seg(t, reachT, reachT + 0.08)));
    F = frameOfQ(g.Qh);
    curl = lerpArr([0.3, 0.4, 0.45, 0.5], GRIP, k); thumb = -0.1 + 1.05 * k;
    return { R: armOf('R', W, F, curl, thumb, 0.1, dirM, toM) };
  }
  if (t < back0) {
    const k = seg(t, lift, lift + 0.42);
    pose = lerpPose(home, mid(t), k);
    // up off the carriage first
    pose.p.y += Math.sin(k * Math.PI) * 0.05;
  } else if (t < release) {
    const k = seg(t, back0, release - 0.05);
    pose = lerpPose(mid(t), home, k);
    pose.p.y += Math.sin(k * Math.PI) * 0.05;
  } else {
    const g = self.gripFor(home, s);
    const k = seg(t, release, total);
    W = g.W.clone().addScaledVector(g.Y, 0.06 * k).lerp(rest.W, seg(t, release + 0.08, total));
    F = frameOfQ(g.Qh);
    const A = armOf('R', W, F, lerpArr(GRIP, REST, k), 0.95 * (1 - k) + 0.2 * k, 0.2, dirM, toM); A.blend = 1 - seg(t, release + 0.1, total);
    return { R: A, blend: A.blend };
  }
  const g = self.gripFor(pose, s);
  return { R: armOf('R', g.W, frameOfQ(g.Qh), GRIP, opts.thumb ?? 0.95, 0.1, dirM, toM), pose };
}

// the left hand going to a world point with a pinch, fingers down
function pinchArm(P, toward, curl = PINCH, thumb = 0.95, dirM, toM, s = DS) {
  // fingers down and a little away from him, the back of the hand up
  // (the palm over what it takes, finger and thumb meeting on it)
  const Z = V(toward.x * 0.5, -0.8, toward.z * 0.5).normalize();
  const F = frameZY(Z, V(toward.x * 0.6, 0.8, toward.z * 0.6));
  // the pinch sits about here from the wrist in the hand's frame
  const off = F.Z.clone().multiplyScalar(0.085 * s).addScaledVector(F.Y, -0.02 * s).addScaledVector(F.X, 0.012 * s);
  const A = armOf('L', P.clone().sub(off), F, curl, thumb, 0.1, dirM, toM);
  // Cast measures where the finger and thumb really meet and moves the
  // wrist until they meet here
  A.pinch = P.clone();
  // the hand follows the forearm, bent down at the wrist (Cast works it out
  // from the arm as it lies, so the wrist never twists or kinks)
  A.natural = { bend: 0.75, toward: toward.clone() };
  return A;
}
const LREST = V(0.27, TT + 0.05, -0.87);
function restArm(side, dirM, toM) {
  return null;
}

const POSES = {
  // six rounds from the tin into the block, the live ones first
  lay(a, t, m, toM, dirM) {
    const i = Math.floor((t - LAY.t0) / LAY.each);
    const lk = (t - LAY.t0) / LAY.each - i;
    let P;
    const tin = TIN.clone().add(V(0, 0.03, 0));
    if (t < LAY.t0) P = LREST.clone().lerp(tin, ease(t / LAY.t0));
    else if (i >= 6) P = HOLE(5).add(V(0, 0.06, 0)).lerp(LREST, seg(t, LAY.t0 + 6 * LAY.each, a.dur));
    else {
      const hole = HOLE(i).add(V(0, 0.038, 0));
      if (lk < 0.35) P = (i ? HOLE(i - 1).add(V(0, 0.05, 0)) : tin).lerp(tin, ease(lk / 0.35));
      else P = tin.clone().lerp(hole, ease((lk - 0.35) / 0.4));
      P.y += Math.sin(clamp((lk - 0.35) / 0.4, 0, 1) * Math.PI) * 0.05;
      // the round in his fingers on the way
      this.carried.set(lk > 0.3 && lk < 0.74 ? (i < (a.data.live ?? 1) ? 'live' : 'empty') : null);
    }
    if (i >= 6) this.carried.set(null);
    return { lean: 0.5, yaw: 0.22, look: V(BLOCK.x, TT, BLOCK.z), L: pinchArm(P, V(0, 0, 1), PINCH, 0.95, dirM, toM) };
  },
  // the count: a fingertip over each, one by one
  count(a, t, m, toM, dirM) {
    const i = clamp(Math.floor((t - 0.25) / 0.36), 0, 5);
    const k = (t - 0.25) / 0.36 - i;
    const tap = t > 0.25 && t < 0.25 + 6 * 0.36 ? Math.max(0, Math.sin(k * Math.PI)) : 0;
    const top = HOLE(i).add(V(0, 0.06 - tap * 0.012, 0.0));
    const w = seg(t, 0, 0.25) * (1 - seg(t, a.dur - 0.3, a.dur));
    const P = LREST.clone().lerp(top, w);
    const F = frameZY(V(0, -0.9, 0.4), V(0, 0.4, -1));
    const off = F.Z.clone().multiplyScalar(0.1 * DS);
    const A = armOf('L', P.clone().sub(off.multiplyScalar(w)), w > 0.2 ? F : null, lerpArr(REST, POINT, w), 0.7 * w, 0, dirM, toM);
    if (w > 0.2) { A.tip = P.clone(); A.tipK = seg(w, 0.2, 0.6); }
    return { lean: 0.48, yaw: 0.22, look: HOLE(i), L: A };
  },
  // the cylinder out, a round at a time from the block into the chamber at
  // the top, his thumb turning the next one up
  load(a, t, m, toM, dirM) {
    const mid = () => workPose();
    const R = gunArm(this, t, 99, m, toM, dirM, mid);
    if (R.blend == null && t > GRAB.lift) this.gun.swing = SWING_OUT * seg(t, 0.55, 0.7);
    a._insert = null;
    let L = null;
    if (t > LOAD.t0 - 0.2) {
      const i = clamp(Math.floor((t - LOAD.t0) / LOAD.each), 0, 6);
      const lk = (t - LOAD.t0) / LOAD.each - i;
      if (i >= 6) { L = pinchArm(HOLE(5).add(V(0, 0.07, 0)).lerp(LREST, seg(t, LOAD.t0 + 6 * LOAD.each, a.dur)), V(0, 0, 1), REST, 0.3, dirM, toM); }
      else {
        const pick = HOLE(i).add(V(0, 0.037, 0));
        const mouth = this.chamberWorld(this.topChamber());
        const ax = this.gunAxis();
        const above = mouth.clone().addScaledVector(ax, -0.05);
        let P;
        if (lk < LOAD.pick / LOAD.each) P = (i ? above : LREST).clone().lerp(pick, ease(lk / (LOAD.pick / LOAD.each)));
        else if (lk < LOAD.seat / LOAD.each - 0.15) P = pick.clone().lerp(above, ease((lk - LOAD.pick / LOAD.each) / (LOAD.seat / LOAD.each - 0.15 - LOAD.pick / LOAD.each)));
        else {
          const ik = ease((lk - (LOAD.seat / LOAD.each - 0.15)) / 0.15);
          P = above.clone().lerp(mouth.clone().addScaledVector(ax, -0.02), ik);
          a._insert = { p: mouth.clone().addScaledVector(ax, 0.0), k: ik };
        }
        if (lk >= LOAD.seat / LOAD.each) P = mouth.clone().addScaledVector(ax, -0.03 - 0.02 * (lk - LOAD.seat / LOAD.each));
        L = pinchArm(P, ax.clone().negate(), PINCH, 0.95, dirM, toM);
      }
    }
    return { lean: 0.22, yaw: -0.1, look: this.gunG.position.clone(), R: R.R, L, blendR: R.blend };
  },
  // a sweep of the left palm across the open cylinder
  spin(a, t, m, toM, dirM) {
    const pose = workPose();
    const g = this.gripFor(pose, DS);
    const R = armOf('R', g.W, frameOfQ(g.Qh), GRIP, 0.95, 0.1, dirM, toM);
    const c = this.chamberWorld(0).lerp(this.chamberWorld(3), 0.5);
    const ax = this.gunAxis();
    const across = V(0, 1, 0).applyQuaternion(this.gunG.quaternion);
    const k = seg(t, 0.05, 0.22), sweep = seg(t, 0.2, 0.42);
    const P = LREST.clone().lerp(c.clone().addScaledVector(across, 0.06 - 0.12 * sweep).addScaledVector(ax, -0.02).add(V(0, 0.03, 0)), k * (1 - seg(t, 0.6, a.dur)));
    const F = frameZY(ax.clone().negate().add(V(0, -0.3, 0)), across.clone().negate());
    return { lean: 0.22, yaw: -0.1, look: this.gunG.position.clone(), R, L: armOf('L', P, k > 0.3 && t < 0.7 ? F : null, OPEN, -0.1, 0.6, dirM, toM) };
  },
  // a flick of the wrist: the cylinder swings home, snap
  snap(a, t, m, toM, dirM) {
    const flick = seg(t, 0.08, 0.2) * (1 - seg(t, 0.3, 0.6));
    const base = workPose();
    const X = V(1, 0, 0).applyQuaternion(base.q);
    const q = new THREE.Quaternion().setFromAxisAngle(X, -0.8 * flick).multiply(base.q);
    const pose = { p: base.p.clone().add(V(0, 0.02 * flick, 0)), q };
    this.gun.swing = SWING_OUT * (1 - seg(t, 0.12, 0.24));
    const g = this.gripFor(pose, DS);
    return { lean: 0.2, yaw: -0.08, look: this.gunG.position.clone(), R: armOf('R', g.W, frameOfQ(g.Qh), GRIP, 0.95, 0.1, dirM, toM) };
  },
  // laid back on the carriage
  set(a, t, m, toM, dirM) {
    const home = this.carriagePose(HOME.ang, HOME.r);
    const start = workPose();
    if (t < SET.release) {
      const k = seg(t, 0, SET.release - 0.04);
      const pose = lerpPose(start, home, k);
      pose.p.y += Math.sin(k * Math.PI) * 0.05;
      const g = this.gripFor(pose, DS);
      return { lean: 0.25, yaw: 0, look: this.gunG.position.clone(), R: armOf('R', g.W, frameOfQ(g.Qh), GRIP, 0.95, 0.1, dirM, toM) };
    }
    const g = this.gripFor(home, DS);
    const k = seg(t, SET.release, a.dur);
    const W = g.W.clone().addScaledVector(g.Y, 0.06 * k).lerp(V(-0.25, TT + 0.05, -0.87), seg(t, SET.release + 0.08, a.dur));
    const A = armOf('R', W, frameOfQ(g.Qh), lerpArr(GRIP, REST, k), 0.95 - 0.75 * k, 0.2, dirM, toM); A.blend = 1 - k;
    return { lean: 0.25 * (1 - k), yaw: 0, look: home.p, R: A };
  },
  // up off the carriage, the back of the cylinder turned to the buyer behind
  // his other hand, a long look, and down again
  peek(a, t, m, toM, dirM) {
    const seat = a.data.seat;
    const key = this._keyOf(seat);
    const head = this.cast.headWorld(key);
    const mid = () => {
      // the gun held up, its back to the buyer: the barrel points away from them
      const p = V(-0.08, TT + 0.36, -0.93);
      const away = p.clone().sub(head).setY(0).normalize();
      const X = away.clone().add(V(0, -0.35, 0)).normalize();
      const Yh = V(0, 1, 0);
      const Y = Yh.addScaledVector(X, -Yh.dot(X)).normalize();
      return { p, q: basisQ(X, Y, X.clone().cross(Y)) };
    };
    const R = gunArm(this, t, a.dur, m, toM, dirM, mid);
    // the left hand a screen beside it, toward the rest of the table
    const sk = seg(t, 0.75, 1.0) * (1 - seg(t, 1.8, 2.05));
    let L = null;
    if (sk > 0.01) {
      const gp = this.gunG.position.clone();
      const toBuyer = head.clone().sub(gp).setY(0).normalize();
      const side = V(-toBuyer.z, 0, toBuyer.x);
      const P = LREST.clone().lerp(gp.clone().addScaledVector(side, 0.07).add(V(0, 0.05, 0)), sk);
      L = armOf('L', P, sk > 0.4 ? frameZY(V(0, 1, 0), side.clone().negate()) : null, [0.05, 0.05, 0.08, 0.1], 0.1, 0.1, dirM, toM);
    }
    return { lean: 0.15, yaw: 0, look: t > 0.8 && t < 2 ? head : this.gunG.position.clone(), grin: sk, R: R.R, L, blendR: R.blend };
  },
  // leaning to the buyer, a hand up beside his mouth
  whisper(a, t, m, toM, dirM) {
    const key = this._keyOf(a.data.seat);
    const head = this.cast.headWorld(key);
    const k = seg(t, 0, 0.45) * (1 - seg(t, 1.9, a.dur));
    const hm = toM(head);
    const yaw = clamp(Math.atan2(hm.x, hm.z) * 0.6, -0.8, 0.8) * k;
    const mouth = m.modelPos('head').add(V(0.045, -0.02, 0.1));
    const side = hm.x >= 0 ? 'L' : 'R';
    const P = side === 'L' ? V(0.27, (TT - 0.17) / DS + 0.05, 0.38) : V(-0.25, (TT - 0.17) / DS + 0.05, 0.38);
    const toW = (v) => m.root.localToWorld(v.clone());
    const arm = { W: P.clone().lerp(mouth.clone().add(V(side === 'L' ? 0.04 : -0.04, -0.02, 0.02)), k), F: null, curl: lerpArr(REST, CUP, k), thumb: 0.3, spread: 0.1 };
    void toW;
    return { lean: 0.45 * k, yaw, look: head, talk: k, [side]: arm };
  },
  // the cylinder out, one round palmed and slipped into his waistcoat
  pocket(a, t, m, toM, dirM) {
    const R = gunArm(this, t, a.dur, m, toM, dirM, () => workPose());
    if (t > GRAB.lift && t < a.dur - 0.85) this.gun.swing = SWING_OUT * seg(t, 0.55, 0.7);
    else if (t >= a.dur - 0.85) this.gun.swing = SWING_OUT * (1 - seg(t, a.dur - 0.85, a.dur - 0.72));
    let L = null;
    const k = a.data.k ?? 0;
    const mouth = this.chamberWorld(k);
    const ax = this.gunAxis();
    const pocket = m.root.localToWorld(V(0.1, 1.17, 0.14));
    if (t > 0.7 && t < 2.2) {
      let P;
      if (t < 1.1) P = LREST.clone().lerp(mouth.clone().addScaledVector(ax, -0.012), seg(t, 0.7, 1.05));
      else if (t < 1.4) P = mouth.clone().addScaledVector(ax, -0.012 - 0.05 * seg(t, 1.1, 1.3));
      else if (t < 1.8) P = mouth.clone().addScaledVector(ax, -0.06).lerp(pocket, seg(t, 1.4, 1.75));
      else P = pocket.clone().lerp(LREST, seg(t, 1.8, 2.2));
      L = pinchArm(P, t < 1.4 ? ax.clone().negate() : V(0, 0, -1), t < 1.8 ? PINCH : REST, 0.95, dirM, toM);
    }
    return { lean: 0.2, yaw: -0.1, look: t > 1.3 && t < 1.9 ? this.cast.camEye.clone() : this.gunG.position.clone(), grin: seg(t, 1.4, 1.7) * (1 - seg(t, 2.2, 2.6)), R: R.R, L, blendR: R.blend };
  },
  // out, spun again, snapped shut
  respin(a, t, m, toM, dirM) {
    const flick = seg(t, a.dur - 0.95, a.dur - 0.85) * (1 - seg(t, a.dur - 0.75, a.dur - 0.6));
    const mid = () => {
      const base = workPose();
      if (!flick) return base;
      const X = V(1, 0, 0).applyQuaternion(base.q);
      return { p: base.p, q: new THREE.Quaternion().setFromAxisAngle(X, -0.8 * flick).multiply(base.q) };
    };
    const R = gunArm(this, t, a.dur, m, toM, dirM, mid);
    if (t > GRAB.lift && t < a.dur - 0.95) this.gun.swing = SWING_OUT * seg(t, 0.55, 0.7);
    else if (t >= a.dur - 0.95) this.gun.swing = SWING_OUT * (1 - seg(t, a.dur - 0.93, a.dur - 0.83));
    let L = null;
    if (t > 0.65 && t < 1.6) {
      const c = this.chamberWorld(0).lerp(this.chamberWorld(3), 0.5);
      const ax = this.gunAxis();
      const across = V(0, 1, 0).applyQuaternion(this.gunG.quaternion);
      const k = seg(t, 0.65, 0.85) * (1 - seg(t, 1.2, 1.6)), sweep = seg(t, 0.85, 1.05);
      const P = LREST.clone().lerp(c.clone().addScaledVector(across, 0.06 - 0.12 * sweep).addScaledVector(ax, -0.02).add(V(0, 0.03, 0)), k);
      L = armOf('L', P, k > 0.3 ? frameZY(ax.clone().negate().add(V(0, -0.3, 0)), across.clone().negate()) : null, OPEN, -0.1, 0.6, dirM, toM);
    }
    return { lean: 0.2, yaw: -0.1, look: this.gunG.position.clone(), R: R.R, L, blendR: R.blend };
  },
  // out, the muzzle up, what is left tipped into his palm and into the tin;
  // the spent swept off the dish after them
  unload(a, t, m, toM, dirM) {
    const tip = seg(t, 0.75, 0.95) * (1 - seg(t, 1.2, 1.45));
    const mid = () => {
      const base = workPose(0);
      if (!tip) return base;
      // the muzzle up: the rounds slide out of the back
      const X = V(0.2, 0.85, 0.35).normalize();
      const Yh = V(0, 0.2, -1);
      const Y = Yh.addScaledVector(X, -Yh.dot(X)).normalize();
      return lerpPose(base, { p: base.p.clone().add(V(0, 0.06, 0)), q: basisQ(X, Y, X.clone().cross(Y)) }, tip);
    };
    const R = gunArm(this, t, a.dur, m, toM, dirM, mid);
    if (t > GRAB.lift && t < a.dur - 0.85) this.gun.swing = SWING_OUT * seg(t, 0.55, 0.7);
    else if (t >= a.dur - 0.85) this.gun.swing = SWING_OUT * (1 - seg(t, a.dur - 0.85, a.dur - 0.72));
    let L = null;
    this._unloadPalm = null;
    if (t > 0.7 && t < 2.35) {
      // a cupped palm under the cylinder's back, then over to the tin, then
      // a sweep along the dish
      const under = this.chamberWorld(0).lerp(this.chamberWorld(3), 0.5).add(V(0, -0.05, 0));
      const tin = TIN.clone().add(V(0, 0.07, 0));
      let P, F = frameZY(V(0.3, 0, 1), V(0, -1, 0));
      let curl = CUP;
      if (t < 1.35) P = LREST.clone().lerp(under, seg(t, 0.7, 0.95));
      else if (t < 1.8) P = under.clone().lerp(tin, seg(t, 1.35, 1.7));
      else {
        const sw = seg(t, 1.85, 2.15);
        P = DISH_AT(-0.5).add(V(0, 0.04, 0)).lerp(DISH_AT(6.5).add(V(0, 0.04, 0)), sw).lerp(LREST, seg(t, 2.15, 2.35));
        F = frameZY(V(0, -0.6, 1), V(-1, 0, 0)); curl = OPEN;
      }
      if (t > 1.0 && t < 1.75) this._unloadPalm = P.clone().add(F.Z.clone().multiplyScalar(0.06)).add(V(0, 0.01, 0));
      const off = F.Z.clone().multiplyScalar(0.05);
      L = armOf('L', P.clone().sub(off), F, curl, 0.3, 0.2, dirM, toM);
    }
    return { lean: 0.22, yaw: -0.15, look: t > 1.3 && t < 1.8 ? TIN.clone() : this.gunG.position.clone(), R: R.R, L, blendR: R.blend };
  },
  // the case that was fired: out of its chamber and stood on the dish
  pluck(a, t, m, toM, dirM) {
    const R = gunArm(this, t, a.dur, m, toM, dirM, () => workPose());
    if (t > GRAB.lift && t < a.dur - 0.85) this.gun.swing = SWING_OUT * seg(t, 0.55, 0.7);
    else if (t >= a.dur - 0.85) this.gun.swing = SWING_OUT * (1 - seg(t, a.dur - 0.85, a.dur - 0.72));
    let L = null;
    const k = a.data.k ?? 0;
    if (t > 0.7 && t < 2.05) {
      const mouth = this.chamberWorld(k);
      const ax = this.gunAxis();
      const spot = DISH_AT(a.data.slot ?? 0).add(V(0, 0.032, 0));
      let P, dir = ax.clone().negate();
      if (t < 1.05) P = LREST.clone().lerp(mouth.clone().addScaledVector(ax, -0.012), seg(t, 0.7, 1.0));
      else if (t < 1.3) P = mouth.clone().addScaledVector(ax, -0.012 - 0.045 * seg(t, 1.05, 1.25));
      else if (t < 1.7) { P = mouth.clone().addScaledVector(ax, -0.057).lerp(spot, seg(t, 1.3, 1.65)); dir = V(0, 0, 1); }
      else { P = spot.clone().add(V(0, 0.03 * seg(t, 1.7, 1.8), 0)).lerp(LREST, seg(t, 1.75, 2.05)); dir = V(0, 0, 1); }
      L = pinchArm(P, dir, t < 1.72 ? PINCH : REST, 0.95, dirM, toM);
    }
    return { lean: 0.24, yaw: -0.15, look: t > 1.3 && t < 1.8 ? DISH.clone() : this.gunG.position.clone(), R: R.R, L, blendR: R.blend };
  },
  // the stick out of its bracket, levelled, the barrel knocked aside, back
  veto(a, t, m, toM, dirM) {
    const S = this.stickState;
    const barrel = this.muzzleWorld().addScaledVector(this.gunAxis(), -0.04);
    const restTop = STICK_FOOT.clone().add(V(0.05, 1.0, 0.12));
    let W, F, curl = GRIP, thumb = 0.9;
    const out = V(-0.25, TT + 0.42, -1.0);
    const toB = barrel.clone().sub(out).normalize();
    if (t < VETO.grab) {
      const k = ease(t / VETO.grab);
      W = V(-0.25, TT + 0.05, -0.87).lerp(restTop.clone().add(V(0.04, -0.02, -0.03)), k);
      F = frameZY(V(1, 0, 0.3), V(0, 0, -1));
      curl = lerpArr(REST, [0.4, 0.5, 0.55, 0.6], k);
      S.held = false;
    } else if (t < VETO.back) {
      S.held = true;
      const k = seg(t, VETO.grab, VETO.out);
      // pushing: a jab along the stick at the barrel and a sweep aside
      const jab = seg(t, VETO.out, VETO.hit) * (1 - seg(t, VETO.hit + 0.15, VETO.back));
      W = restTop.clone().lerp(out.clone().addScaledVector(toB, 0.12 * jab), k);
      const side = V(-toB.z, 0, toB.x);
      S.tipTarget = barrel.clone().addScaledVector(side, 0.05 * seg(t, VETO.hit - 0.05, VETO.hit + 0.1)).addScaledVector(toB, -0.02 * (1 - jab) * k);
      if (k < 1) S.tipTarget = restTop.clone().add(V(0, 0.6, 0)).lerp(S.tipTarget, ease(k));
      const dir = S.tipTarget.clone().sub(W).normalize();
      F = frameZY(dir.clone().cross(V(0, 1, 0)).normalize().negate(), V(0, 1, 0));
      // thumb along the stick
      F = { X: dir.clone(), Y: V(0, 1, 0).addScaledVector(dir, -dir.y).normalize(), Z: null };
      F.Z = F.X.clone().cross(F.Y).normalize();
      F.Y = F.Z.clone().cross(F.X).normalize();
    } else {
      const k = seg(t, VETO.back, a.dur - 0.3);
      S.held = k < 0.98;
      W = out.clone().lerp(restTop, k);
      S.tipTarget = barrel.clone().lerp(restTop.clone().add(V(0, 0.6, 0)), k);
      const dir = S.tipTarget.clone().sub(W).normalize();
      F = { X: dir.clone(), Y: V(0, 1, 0).addScaledVector(dir, -dir.y).normalize() };
      F.Z = F.X.clone().cross(F.Y).normalize(); F.Y = F.Z.clone().cross(F.X).normalize();
      if (t > a.dur - 0.3) { S.held = false; this._stickRest(); W = restTop.clone().lerp(V(-0.25, TT + 0.05, -0.87), seg(t, a.dur - 0.3, a.dur)); F = null; curl = REST; }
    }
    // the palm sits on the stick: back off the wrist from where the stick runs
    const Wd = F && F.Z ? W.clone().addScaledVector(F.Z, -0.05 * DS).addScaledVector(F.Y, 0.022 * DS) : W;
    const look = t > VETO.grab - 0.1 ? barrel : restTop;
    return { lean: 0.3 * seg(t, VETO.grab, VETO.out) * (1 - seg(t, VETO.back, a.dur)), yaw: 0, look, R: armOf('R', Wd, F, curl, thumb, 0.1, dirM, toM) };
  },
  // a finger levelled at the holder, the thumb dropping like a hammer, a grin
  second(a, t, m, toM, dirM) {
    const key = this._keyOf(a.data.seat);
    const head = this.cast.headWorld(key);
    const k = seg(t, 0.05, 0.4) * (1 - seg(t, 1.15, a.dur));
    const hm = toM(head);
    const side = hm.x >= 0 ? 'L' : 'R';
    const S0 = m.modelPos('uarm' + side);
    const dir = hm.clone().sub(S0).normalize();
    const reach = (m.armLen.ua + m.armLen.fa) * 0.8;
    const rest = side === 'L' ? V(0.27, (TT - 0.17) / DS + 0.05, 0.38) : V(-0.25, (TT - 0.17) / DS + 0.05, 0.38);
    const Wm = rest.clone().lerp(S0.clone().addScaledVector(dir, reach).add(V(0, 0.04, 0)), k);
    // the thumb comes up, then drops at 0.75
    const th = 0.2 + 0.9 * seg(t, 0.4, 0.55) - 1.2 * seg(t, 0.72, 0.8);
    const arm = { W: Wm, F: null, curl: lerpArr(REST, [0, 1.5, 1.6, 1.6], k), thumb: k > 0.5 ? th : 0.2, spread: 0, aimAt: k > 0.5 ? hm : null };
    return { lean: 0.15 * k, yaw: clamp(Math.atan2(hm.x, hm.z) * 0.4, -0.5, 0.5) * k, look: head, grin: seg(t, 0.7, 0.9) * (1 - seg(t, 1.3, a.dur)), [side]: arm };
  },
  cut() { return null; },
  // the dead holder's gun on the felt: the stick hooks it home
  retrieve(a, t, m, toM, dirM) {
    const S = this.stickState;
    const G = this.gun;
    const felt = a.data.from;
    const home = this.carriagePose(HOME.ang, HOME.r);
    const restTop = STICK_FOOT.clone().add(V(0.05, 1.0, 0.12));
    const out = V(-0.2, TT + 0.36, -1.0);
    let W = V(-0.25, TT + 0.05, -0.87), F = null, curl = REST;
    // the gun's path: along the felt, round the turntable's foot, to his side
    const drag = seg(t, 0.95, 1.9);
    if (felt && t > 0.95) {
      const a0 = Math.atan2(felt.p.z, felt.p.x), a1 = Math.atan2(-0.62, -0.18);
      let da = a1 - a0; while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
      const r0 = Math.hypot(felt.p.x, felt.p.z), rr = Math.max(0.36, r0 + (0.64 - r0) * drag);
      const ang = a0 + da * drag;
      const p = V(Math.cos(ang) * rr, felt.p.y, Math.sin(ang) * rr);
      if (t < 1.95) { G.mode = 'felt'; G.felt = { p, q: felt.q.clone().slerp(home.q, drag * 0.6) }; }
    }
    const gp = G.felt ? G.felt.p : this.gunG.position;
    if (t < 0.4) { W = W.lerp(restTop.clone().add(V(0.04, -0.02, -0.03)), ease(t / 0.4)); S.held = false; }
    else if (t < 1.95) {
      S.held = true;
      const k = seg(t, 0.4, 0.85);
      W = restTop.clone().lerp(out, k);
      S.tipTarget = restTop.clone().add(V(0, 0.6, 0)).lerp(gp.clone().add(V(0, 0.012, 0)), ease(k));
      const dir = S.tipTarget.clone().sub(W).normalize();
      F = { X: dir.clone(), Y: V(0, 1, 0).addScaledVector(dir, -dir.y).normalize() };
      F.Z = F.X.clone().cross(F.Y).normalize(); F.Y = F.Z.clone().cross(F.X).normalize();
      curl = GRIP;
    } else if (t < 2.25) {
      // the stick back in its bracket; the gun up onto the carriage
      S.held = false; this._stickRest();
      const k = seg(t, 1.95, 2.2);
      if (G.felt) { G.mode = 'felt'; G.felt = lerpPose(G.felt, home, k * 0.5); }
      const g = this.gripFor(G.felt || home, DS);
      W = restTop.clone().lerp(g.W, k); F = frameOfQ(g.Qh); curl = GRIP;
    } else {
      const g = this.gripFor(home, DS);
      const k = seg(t, 2.25, a.dur);
      if (G.felt && t < 2.4) { G.felt = lerpPose(G.felt, home, seg(t, 2.25, 2.4)); }
      W = g.W.clone().addScaledVector(g.Y, 0.05 * k).lerp(V(-0.25, TT + 0.05, -0.87), seg(t, 2.45, a.dur)); F = frameOfQ(g.Qh); curl = lerpArr(GRIP, REST, k);
    }
    const Wd = F && S.held ? W.clone().addScaledVector(F.Z, -0.05 * DS).addScaledVector(F.Y, 0.022 * DS) : W;
    return { lean: 0.35 * seg(t, 0.4, 0.85) * (1 - seg(t, 2.3, a.dur)), yaw: 0, look: gp.clone(), R: armOf('R', Wd, F, curl, 0.9, 0.1, dirM, toM) };
  },
};
void restArm; void lin; void LREST;
