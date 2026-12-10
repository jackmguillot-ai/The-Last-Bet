// Execution: how the house settles a player who has nothing left.
// The revolver lies on the felt at the dealer's right hand, grip toward him.
// When someone goes broke, he reaches for it, closes his hand on it, lifts
// it, turns from the hips and holds it out at their head, thumbs the hammer
// back, and fires. The head is torn open, the blood goes out over the table
// and the floor, and the body drops limp in its chair, arms hanging, and
// stays there. He lowers the gun and lays it back where it was.
//
// This module owns the gun and the timeline; Cast asks it how to pose the
// dealer (dealerTorso / dealerArm) and how to pose each player (stateOf),
// and it tells main.js when to make noise (events: pickup, cock, shot,
// slump, down). Every client plays it from the same 'eliminated' event.
import * as THREE from '../vendor/three/three.module.js';
import { TABLE, SLOT_ANG, DEALER_Z, seatFrame } from './layout3d.js';
import { geometryFrom, sculptMaterial } from './materials.js';
import { glow } from './geom.js';
import { buildRevolver, HAMMER_BACK, CH_R, CYL_REAR } from './revolver3d.js';
import { woundHead, decorateWound } from './gore.js';
import { STATUS } from '../../shared/constants.js';
import { throeSounds, THROES_END } from './throes.js';

const TT = TABLE.top;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const seg = (t, a, b) => ease((t - a) / (b - a));

// the timeline (seconds from the 'eliminated' event)
export const T = {
  REACH: 1.05,   // hand travels to the gun
  GRIP: 1.3,     // fingers close on it; it leaves the felt
  LIFT: 1.8,     // up off the table
  AIM: 2.35,     // arm out, on the head
  COCK: 2.6,     // thumb draws the hammer
  FIRE: 3.05,
  HOLD: 3.85,    // smoke off the muzzle, he holds it there
  UP: 4.45,      // back over the table
  PUT: 5.0,      // laid on the felt
  LET: 5.25,     // fingers open
  END: 5.8,
};

// the gun in its own (sculpt) space: barrel along +x, the gun's "up" is -z,
// its width is y; the grip rakes down-back to +z
export const GRIP_PT = V(-0.042, 0.012, 0.044);     // where the palm holds it
export const MUZZLE = V(0.182, 0.012, 0.0);
// where that grip point sits relative to the wrist, in the hand's frame
// (X thumb, Y back of the hand, Z along the fingers), model units
export const PALM = V(0.004, -0.03, 0.058);
// at rest: upright in a little wooden cradle at his right hand, barrel toward
// the players and a little out, the grip hanging free behind the cradle, just
// clear of the felt, so he can close his whole hand round it
const REST_DIR = V(-0.3, 0, 1).normalize();
const REST_GRIP = V(-0.54, 0, -0.78);
const REST_H = 0.102;                        // the gun's origin above the felt (grip bottom ~1 cm clear)

const GRIP_CURL = [0.92, 1.38, 1.46, 1.52], GRIP_THUMB = 0.95;
const OPEN_CURL = [0.12, 0.16, 0.2, 0.24];
const C_CURL = [0.55, 0.7, 0.75, 0.8];
// closing on it in the cradle: the full grip, thumb not yet over the hammer
const PICK_CURL = [0.88, 1.32, 1.42, 1.5], PICK_THUMB = 0.7;
// the gun in the full grip, in the hand's own frame (see attach)
export const GRIP_Q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(0, 0, 1), V(0, 1, 0), V(-1, 0, 0)));

export class Execution {
  constructor(world, builder, { seating, blood }) {
    this.world = world;
    this.seating = seating;
    this.blood = blood;
    this.listeners = {};
    this.jobs = [];            // queued executions, the first one runs
    this.dead = new Map();     // playerId -> { age, u (world), uModel, side, handle, model, static }
    this.time = 0;
    this.gun = new THREE.Group();
    world.scene.add(this.gun);
    // the same gun as THE CHAMBER's, in its working parts: the hammer goes
    // back under his thumb and the cylinder turns a chamber as it does
    this.rv = buildRevolver(builder, 6);
    this.gun.add(this.rv.root);
    // six rounds seen at the back of the cylinder, brass with their primers
    const brass = new THREE.MeshStandardMaterial({ color: 0xb08a3e, roughness: 0.32, metalness: 0.6 });
    const primer = new THREE.MeshStandardMaterial({ color: 0x8a7650, roughness: 0.4, metalness: 0.5 });
    const rim = new THREE.CylinderGeometry(0.0049, 0.0049, 0.0014, 14).rotateZ(Math.PI / 2);
    const cap = new THREE.CylinderGeometry(0.0016, 0.0016, 0.0006, 10).rotateZ(Math.PI / 2);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const r = new THREE.Mesh(rim, brass); r.position.set(CYL_REAR - 0.0005, Math.sin(a) * CH_R, -Math.cos(a) * CH_R);
      const p = new THREE.Mesh(cap, primer); p.position.set(CYL_REAR - 0.0013, Math.sin(a) * CH_R, -Math.cos(a) * CH_R);
      this.rv.cylG.add(r, p);
    }
    this.cylTurn = 0;
    // the gun at rest: its world frame
    // standing up: its "up" (-z) is the world's up, its width (y) across
    const gx = REST_DIR.clone(), gz = V(0, -1, 0), gy = gz.clone().cross(gx).normalize();
    this.restQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(gx, gy, gz));
    const off = GRIP_PT.clone().applyQuaternion(this.restQ);
    this.restP = V(REST_GRIP.x - off.x, TT + REST_H, REST_GRIP.z - off.z);
    this.gun.position.copy(this.restP); this.gun.quaternion.copy(this.restQ);
    this.cradle = cradle();
    this.cradle.position.copy(this.restP); this.cradle.quaternion.copy(this.restQ);
    world.scene.add(this.cradle);
    // muzzle flash: a hot star and a cone of fire, and real light in the room
    this.flash = new THREE.Group();
    const hot = glow(14, 9, 4), fire = glow(9, 3.2, 0.6);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.22, 10, 1, true).rotateZ(-Math.PI / 2).translate(0.11, 0, 0), fire);
    const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.035, 1), hot);
    const star = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.05), fire); star.material = fire.clone(); star.material.side = THREE.DoubleSide;
    const star2 = star.clone(); star2.rotation.x = Math.PI / 2;
    star.position.x = star2.position.x = 0.07;
    this.flash.add(cone, ball, star, star2);
    this.flash.position.copy(MUZZLE);
    this.flash.scale.setScalar(1e-4); // drawn from the start, too small to see
    this.gun.add(this.flash);
    this.light = new THREE.PointLight(0xffb060, 0, 7, 1.6);
    world.scene.add(this.light);
    this.flashK = 0;
    this.held = false;
    this._v = V(); this._q = new THREE.Quaternion();
  }
  on(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  emit(ev, d) { (this.listeners[ev] || []).forEach((f) => f(d)); }

  // ---------------------------------------------------------------- control
  // someone is to be shot (seat, playerId; isMe for your own death)
  start(playerId, seat, isMe = false) {
    if (this.jobs.some((j) => j.playerId === playerId) || this.dead.has(playerId)) return;
    // every death its own: a fresh seed for the spray and the wound, and a
    // different way he puts the gun to them than the last time
    this.count = (this.count || 0) + 1;
    const seed = ((hashId(playerId) * 7919 + seat * 131 + this.count * 977 + Math.floor(Math.random() * 1e5)) >>> 0) % 1e6 + 1;
    const style = this.lastStyle === undefined ? Math.floor(Math.random() * 4) : (this.lastStyle + 1 + Math.floor(Math.random() * 3)) % 4;
    this.lastStyle = style;
    const hand = Math.random() < 0.5 ? -1 : 1;
    this.jobs.push({ playerId, seat, isMe, t: 0, fired: false, said: {}, seed, style, hand });
  }
  // Where on the head he puts it, and where his hand goes for it, per style:
  // 0 level, between the eyes; 1 from above, down through the crown;
  // 2 at the temple, from the side; 3 from below, up under the jaw.
  _aimPoint(j, head, dir) {
    const lat = V(-dir.z, 0, dir.x).normalize().multiplyScalar(j.hand);
    switch (j.style) {
      case 1: return head.clone().add(V(0, 0.035, 0));
      case 2: return head.clone().addScaledVector(lat, -0.03);
      case 3: return head.clone().add(V(0, -0.045, 0));
      default: return head.clone();
    }
  }
  _aimShift(j, dir) {
    const lat = V(-dir.z, 0, dir.x).normalize().multiplyScalar(j.hand);
    switch (j.style) {
      case 1: return V(0, 0.17, 0).addScaledVector(dir, -0.04);
      case 2: return lat.multiplyScalar(0.15).add(V(0, 0.02, 0));
      case 3: return V(0, -0.13, 0);
      default: return V(0, 0.02, 0);
    }
  }
  // a new night: the dead get up, the stains go, the gun goes back
  reset() {
    for (const d of this.dead.values()) if (d.handle) d.handle.restore();
    this.dead.clear();
    this.jobs = [];
    this.blood.clear();
    this.held = false;
    this.gun.position.copy(this.restP); this.gun.quaternion.copy(this.restQ);
  }
  get active() { return this.jobs[0] || null; }
  // is this player waiting to be shot? (they stay in their body until then)
  pending(playerId) { return this.jobs.some((j) => j.playerId === playerId && !j.fired); }

  // What a seated player is: null (alive), { pending } (about to be shot),
  // or { dead } with what the corpse needs.
  stateOf(p, key) {
    if (!p) return null;
    if (p.status !== STATUS.ELIMINATED) {
      const d = this.dead.get(p.id);
      // (a death in THE CHAMBER lands a moment before the table hears of it)
      if (d && d.early && d.age < 6) return { dead: true, d };
      if (d) { if (d.handle) d.handle.restore(); this.dead.delete(p.id); }
      return null;
    }
    const j = this.jobs.find((x) => x.playerId === p.id);
    if (j && !j.fired) return { pending: true, t: j.t, job: j };
    let d = this.dead.get(p.id);
    if (!d) {
      // already dead when we arrived: shot from where he stands, stains laid
      const head = this._headOf(key);
      const from = V(-0.25, 1.38, DEALER_Z + 0.45);
      const u = head.clone().sub(from).normalize();
      d = { age: Infinity, u, static: true, key };
      this._finish(d, key);
      this.dead.set(p.id, d);
      this.blood.staticStains(head.clone().addScaledVector(u, -0.09), u, hashId(p.id));
    }
    return { dead: true, d };
  }
  _finish(d, key) {
    const f = seatFrame(SLOT_ANG[key]);
    // the bullet's direction in the corpse's own frame (it faces -n)
    const ry = Math.atan2(-f.nx, -f.nz);
    const q = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), -ry);
    d.uModel = d.u.clone().applyQuaternion(q);
    d.side = d.uModel.x >= 0 ? 1 : -1;
  }
  _headOf(key) {
    const f = seatFrame(SLOT_ANG[key]);
    return V(f.x - f.nx * 0.03, 1.27, f.z - f.nz * 0.03);
  }

  // the corpse's model wears the wound (applied once per model, kept up to date)
  wound(d, model, seed) {
    if (d.noWound) return;
    if (d.model !== model) {
      if (d.handle) d.handle.restore();
      d.model = model;
      d.handle = woundHead(model, d.uModel, seed);
      decorateWound(model, d.handle, this.blood, seed);
    }
    if (d.handle) d.handle.paint(d.age === Infinity ? 99 : d.age);
  }

  // THE CHAMBER: the last life, taken by a gun that is not his (from a
  // muzzle anywhere: another player's, or their own at the temple)
  shotBy(playerId, seat, muzzle, isMe = false, seed = 1) {
    if (this.dead.has(playerId)) return;
    const key = keyForSeat(this.seating, seat);
    if (!key) return;
    const head = this._headOf(key);
    let u = head.clone().sub(muzzle);
    if (u.lengthSq() < 1e-6) u.set(1, 0, 0);
    u.normalize();
    const d = { age: 0, u, key, seed, early: true, seat };
    this._finish(d, key);
    this.dead.set(playerId, d);
    const E = head.clone().addScaledVector(u, -0.085);
    const X = head.clone().addScaledVector(u, 0.095);
    const style = Math.abs(u.y) > 0.6 ? 3 : Math.abs(u.y) > 0.35 ? 1 : 0;
    this.blood.burst(E, X, u, seed, style);
    const f = seatFrame(SLOT_ANG[key]);
    const side = V(-f.nz, 0, f.nx).multiplyScalar(d.side);
    this.blood.pool(V(f.x + f.nx * 0.05 + side.x * 0.2, 0, f.z + f.nz * 0.05 + side.z * 0.2), 0.5, 16);
    setTimeout(() => this.emit('slump', { playerId, seat, isMe, key, seed }), 420);
  }
  // THE CHAMBER: one who walked away from the table mid-night (forfeit):
  // they slump where they sit, unmarked
  slump(playerId, seat, isMe = false) {
    if (this.dead.has(playerId)) return;
    const key = keyForSeat(this.seating, seat);
    if (!key) return;
    const f = seatFrame(SLOT_ANG[key]);
    const d = { age: 0, u: V(-f.nz, -0.3, f.nx).normalize(), key, seed: hashId(playerId), early: true, noWound: true, seat };
    this._finish(d, key);
    this.dead.set(playerId, d);
    this.emit('slump', { playerId, seat, isMe, key, seed: d.seed, quiet: true });
  }

  // ---------------------------------------------------------------- frame
  update(dt, cast) {
    this.time += dt;
    for (const [playerId, d] of this.dead) {
      if (d.age === Infinity) continue;
      d.age += dt;
      // the death's own sounds as it happens (throes.js): the convulsion,
      // the heels on the chair, the breaths, the last one
      d.snd ||= throeSounds(d.seed || 1, !!d.noWound);
      d.si ||= 0;
      while (d.si < d.snd.length && d.snd[d.si][0] <= d.age) {
        const [at, kind, p] = d.snd[d.si++];
        // (a hidden tab catching up stays quiet)
        if (d.age < THROES_END && d.age - at < 0.5) this.emit('throe', { playerId, seat: d.seat, key: d.key, kind, p });
      }
    }
    const j = this.jobs[0];
    if (j) {
      const t0 = j.t;
      j.t += dt;
      const t = j.t;
      const crossed = (k) => t0 < k && t >= k;
      if (crossed(T.REACH * 0.85)) this.emit('pickup', j);
      if (crossed(T.COCK - 0.2)) this.emit('cock', j);
      if (t >= T.FIRE && !j.fired) this._fire(j, cast);
      if (crossed(T.PUT)) this.emit('down', j);
      if (t >= T.END) this.jobs.shift();
    }
    // the hammer under his thumb: drawn back to full cock (the cylinder turns
    // one chamber with it), held, and let fall on the shot
    let cock = 0, turn = this.cylTurn;
    if (j) {
      const t = j.t;
      cock = t < T.FIRE ? seg(t, T.COCK - 0.22, T.COCK) : 1 - seg(t, T.FIRE, T.FIRE + 0.025);
      if (t >= T.HOLD && !j.turned) { j.turned = true; this.cylTurn += Math.PI / 3; }
      turn = this.cylTurn + (j.turned ? 0 : seg(t, T.COCK - 0.2, T.COCK - 0.02) * (Math.PI / 3));
    }
    this.rv.hammer.rotation.y = cock * HAMMER_BACK;
    this.rv.cylG.rotation.x = turn;
    // the gun: in his hand, or where it lies
    this.held = !!(j && j.t >= T.GRIP - 0.08 && j.t < T.PUT + 0.05);
    if (!this.held) { this.gun.position.copy(this.restP); this.gun.quaternion.copy(this.restQ); }
    // flash and light die away in a few frames
    this.flashK = Math.max(0, this.flashK - dt * 9);
    const fk = this.flashK;
    this.flash.scale.setScalar(fk > 0.02 ? 0.6 + fk * 0.9 : 1e-4);
    this.flash.rotation.x += 1.7;
    this.light.intensity = fk * fk * 22;
    this.light.position.copy(this.muzzleWorld());
  }

  muzzleWorld(out = V()) { return out.copy(MUZZLE).applyQuaternion(this.gun.quaternion).add(this.gun.position); }

  _fire(j, cast) {
    j.fired = true;
    const key = keyForSeat(this.seating, j.seat);
    const head0 = this._headOf(key);
    const muzzle = this.muzzleWorld();
    const head = this._aimPoint(j, head0, head0.clone().sub(muzzle).setY(0).normalize());
    const u = head.clone().sub(muzzle).normalize();
    const d = { age: 0, u, key, seed: j.seed, seat: j.seat };
    this._finish(d, key);
    this.dead.set(j.playerId, d);
    // where the bullet goes in and comes out, in the world, for the spray
    const E = head.clone().addScaledVector(u, -0.085);
    const X = head.clone().addScaledVector(u, 0.095);
    this.blood.burst(E, X, u, j.seed, j.style);
    // the pool that spreads under them, toward the side they fall
    const f = seatFrame(SLOT_ANG[key]);
    const side = V(-f.nz, 0, f.nx).multiplyScalar(d.side);
    this.blood.pool(V(f.x + f.nx * 0.05 + side.x * 0.2, 0, f.z + f.nz * 0.05 + side.z * 0.2), 0.5, 16);
    this.flashK = 1;
    const ms = this.muzzleWorld();
    // a cloud of burnt powder out of the muzzle that hangs and drifts up
    for (let i = 0; i < 16; i++) {
      cast.smoke.emit(ms, 3.2);
      const p = cast.smoke.p[cast.smoke.p.length - 1];
      const s = 0.1 + Math.random() * 0.9;
      p.vx = u.x * s + (Math.random() - 0.5) * 0.08; p.vy = u.y * s + 0.03 + Math.random() * 0.04; p.vz = u.z * s + (Math.random() - 0.5) * 0.08;
      p.r = 0.01 + Math.random() * 0.014; p.drag = 3.2; p.life = 3 + Math.random() * 2;
    }
    this.emit('shot', { ...j, head, u, key });
    setTimeout(() => this.emit('slump', { ...j, key }), 420);
  }

  // ---------------------------------------------------------------- dealer
  // His torso while it runs: lean and yaw (radians), and where he looks.
  dealerTorso(toM) {
    const j = this.jobs[0];
    if (!j) return null;
    const t = j.t;
    const key = keyForSeat(this.seating, j.seat);
    const head = this._headOf(key);
    const hm = toM(head);
    const yawT = clamp(Math.atan2(hm.x, hm.z) * 0.85, -1.05, 1.05);
    const gunM = toM(this.restP);
    const yawG = clamp(Math.atan2(gunM.x, gunM.z) * 0.4, -0.5, 0.5);
    const kIn = seg(t, 0, T.REACH), kAim = seg(t, T.GRIP, T.AIM), kOut = 1 - seg(t, T.HOLD, T.UP), kRet = seg(t, T.UP, T.PUT), kDone = 1 - seg(t, T.LET, T.END);
    // reaching down for it: a bow and a little turn toward it
    let lean = 0.28 * kIn * (1 - kAim) + 0.28 * kRet * kDone;
    let yaw = yawG * (kIn * (1 - kAim) + kRet * kDone);
    // aiming: square to the victim
    const aimK = kAim * kOut;
    yaw += yawT * aimK;
    lean += 0.05 * aimK;
    // the look: at the gun as he takes it, at their face as he aims, the gun again as he lays it down
    const lookGun = (1 - seg(t, T.GRIP, T.LIFT)) + seg(t, T.UP, T.PUT);
    const look = lookGun > 0.5 && t < T.LET ? this.gun.position.clone() : head;
    // his face through it: wide and lit as he aims, the jaw a little open;
    // at the shot the eyes close and the head goes back, breathing it in; a
    // jerk of the head; then the jaw hangs as he looks at what he did, the
    // head cocked; a finger of his free hand to his lips; and at the end a
    // slow, satisfied narrowing of the eyes
    const kA = seg(t, T.AIM, T.FIRE - 0.1) * (1 - seg(t, T.FIRE, T.FIRE + 0.06));
    const kS = seg(t, T.FIRE, T.FIRE + 0.14) * (1 - seg(t, T.FIRE + 0.5, T.FIRE + 0.7));
    const kG = seg(t, T.FIRE + 0.72, T.FIRE + 1.3) * (1 - seg(t, T.UP, T.UP + 0.5));
    const kE = seg(t, T.UP + 0.3, T.PUT) * (1 - seg(t, T.LET, T.END));
    const bell = (c, w) => Math.exp(-Math.pow((t - c) / w, 2));
    const tw = bell(T.FIRE + 0.62, 0.03) + 0.6 * bell(T.FIRE + 0.78, 0.025);
    const face = {
      lid: -0.24 * kA + 0.82 * kS - 0.2 * kG + 0.38 * kE,
      jaw: 0.05 * kA + 0.26 * kG,
      back: 0.24 * kS,
      tilt: 0.1 * kA + 0.42 * kG,
      tw: [tw * 0.08, -tw * 0.12, tw * 0.2],
      glow: Math.max(kA * 0.8, kG),
      hush: seg(t, T.FIRE + 0.8, T.FIRE + 1.1) * (1 - seg(t, T.UP + 0.15, T.UP + 0.45)),
    };
    return { lean, yaw, look, aim: aimK, face };
  }

  // His right arm: wrist target (model space), hand frame, fingers. Called
  // after the torso is posed (so the shoulder is where it is this frame).
  dealerArm(m, toM, rest) {
    const j = this.jobs[0];
    if (!j) return null;
    const t = j.t;
    const S = m.modelPos('uarmR');
    const reachLen = (m.armLen.ua + m.armLen.fa) * 0.9;
    // the pickup frame, from the gun at rest
    const P = this._pickup(toM);
    // aim frame
    const key = keyForSeat(this.seating, j.seat);
    const head0 = toM(this._headOf(key));
    const dir = head0.clone().sub(S).normalize();
    const head = this._aimPoint(j, head0, dir);
    const aimW = S.clone().addScaledVector(dir, reachLen).add(this._aimShift(j, dir));
    const off = aimW.clone().sub(S);
    if (off.length() > reachLen * 0.97) aimW.copy(S).addScaledVector(off.normalize(), reachLen * 0.97);
    const aimF = frameFromZ(head.clone().sub(aimW).normalize(), 0.12);
    // recoil: kick up and back, the barrel climbing
    const ft = t - T.FIRE;
    const kick = ft > 0 ? Math.min(1, ft / 0.025) * Math.exp(-ft / 0.16) : 0;
    let W, F, curl, thumb, spread = 0.1;
    if (t < T.REACH) {
      // out to beside the grip, the hand opening into a loose C
      const k = ease(t / T.REACH);
      W = rest.clone().lerp(P.W0, k); W.y += Math.sin(k * Math.PI) * 0.09;
      F = { blend: k, ...P.F };
      curl = lerpArr([0.35, 0.42, 0.5, 0.58], C_CURL, k); thumb = 0.2 - k * 0.3; spread = 0.2 + k * 0.15;
    } else if (t < T.GRIP) {
      // in against it, and the fingers close round the grip
      const k1 = ease(seg(t, T.REACH, T.REACH + 0.14)), k2 = ease(seg(t, T.REACH + 0.1, T.GRIP));
      W = P.W0.clone().lerp(P.W, k1); F = { blend: 1, ...P.F };
      curl = lerpArr(C_CURL, PICK_CURL, k2); thumb = -0.1 + (PICK_THUMB + 0.1) * k2; spread = 0.35 * (1 - k2);
    } else if (t < T.AIM) {
      // straight up off the felt first (the gun settling into his grip as it
      // comes), then out to the head
      const k1 = seg(t, T.GRIP, T.LIFT), k2 = seg(t, T.LIFT, T.AIM);
      const lift = P.W.clone().add(V(0.02, 0.27, 0.06));
      W = P.W.clone().lerp(lift, k1).lerp(aimW, k2);
      F = slerpFrame(P.F, aimF, ease((t - T.GRIP) / (T.AIM - T.GRIP)));
      const kg = this._settle(t);
      curl = lerpArr(PICK_CURL, GRIP_CURL, kg); thumb = PICK_THUMB + (GRIP_THUMB - PICK_THUMB) * kg;
    } else if (t < T.HOLD) {
      W = aimW.clone().add(V(0, 0.07 * kick, -0.06 * kick));
      F = climb(aimF, 0.55 * kick);
      curl = GRIP_CURL; thumb = GRIP_THUMB;
      // the thumb draws the hammer back
      const c = seg(t, T.COCK - 0.18, T.COCK) * (1 - seg(t, T.COCK, T.COCK + 0.15));
      thumb = GRIP_THUMB - c * 0.75;
      curl = [GRIP_CURL[0] + (ft > 0 && ft < 0.12 ? 0.25 : 0), ...GRIP_CURL.slice(1)];
    } else if (t < T.PUT) {
      const k1 = seg(t, T.HOLD, T.UP), k2 = seg(t, T.UP, T.PUT);
      const lift = P.W.clone().add(V(0.02, 0.27, 0.06));
      W = aimW.clone().lerp(lift, k1).lerp(P.W, k2);
      F = slerpFrame(aimF, P.F, ease((t - T.HOLD) / (T.PUT - T.HOLD)));
      const kg = this._settle(t);
      curl = lerpArr(PICK_CURL, GRIP_CURL, kg); thumb = PICK_THUMB + (GRIP_THUMB - PICK_THUMB) * kg;
    } else {
      const k = ease((t - T.PUT) / (T.LET - T.PUT));
      const k2 = ease((t - T.LET) / (T.END - T.LET));
      // the hand opens off the grip and draws out sideways, then home
      const ko = ease(seg(t, T.PUT + 0.06, T.LET));
      W = P.W.clone().lerp(P.W0, ko).lerp(rest, k2);
      F = { blend: 1 - k2, ...P.F };
      curl = lerpArr(lerpArr(PICK_CURL, C_CURL, k), [0.35, 0.42, 0.5, 0.58], k2); thumb = PICK_THUMB * (1 - k) - 0.1 * k * (1 - k2) + 0.2 * k2; spread = 0.25 * k * (1 - k2);
    }
    if (F.blend == null) F.blend = 1;
    return { W, F, curl, thumb, spread, pin: t > 0.05 && t < T.LET + 0.25 };
  }

  // how far the gun has turned from lying in his hand as he picked it up to
  // the full grip (0..1): it settles as he lifts, and back as he lays it down
  _settle(t) { return t < T.HOLD ? seg(t, T.GRIP + 0.05, T.LIFT + 0.2) : 1 - seg(t, T.UP + 0.05, T.PUT - 0.05); }

  // After his arm is posed: the gun goes where his hand is.
  attach(m) {
    if (!this.held) { this.rel0 = null; return; }
    const hq = m.modelQuat('handR');
    const fr = m.frames.R;
    const rootQ = m.root.getWorldQuaternion(this._q);
    const X = V(...fr.X).applyQuaternion(hq).applyQuaternion(rootQ);
    const Y = V(...fr.Y).applyQuaternion(hq).applyQuaternion(rootQ);
    const Z = V(...fr.Z).applyQuaternion(hq).applyQuaternion(rootQ);
    const s = m.root.getWorldScale(V()).x;
    const wrist = m.bones.find((b) => b.name === 'handR').getWorldPosition(V());
    const Qh = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
    const Qi = Qh.clone().invert();
    // the full grip, relative to the hand: grip point in the palm
    const gp = PALM.clone().multiplyScalar(s).sub(GRIP_PT.clone().applyQuaternion(GRIP_Q));
    // as it lay when his hand closed on it (captured the first held frame)
    if (!this.rel0) this.rel0 = { q: Qi.clone().multiply(this.restQ), p: this.restP.clone().sub(wrist).applyQuaternion(Qi) };
    const j = this.jobs[0];
    const k = ease(j ? this._settle(j.t) : 1);
    const rq = this.rel0.q.clone().slerp(GRIP_Q, k);
    const rp = this.rel0.p.clone().lerp(gp, k);
    this.gun.quaternion.copy(Qh).multiply(rq);
    this.gun.position.copy(rp.applyQuaternion(Qh)).add(wrist);
  }

  // where his wrist must be (model space), and how his hand must turn, to
  // close on the gun as it lies
  _pickup(toM) {
    const q = this.restQ;
    const gx = V(1, 0, 0).applyQuaternion(q), gy = V(0, 1, 0).applyQuaternion(q), gz = V(0, 0, 1).applyQuaternion(q);
    const X = gz.clone().negate(), Y = gy, Z = gx;
    const s = 1.1; // the dealer's scale
    const grip = GRIP_PT.clone().applyQuaternion(q).add(this.restP);
    const wristW = grip.addScaledVector(X, -PALM.x * s).addScaledVector(Y, -PALM.y * s).addScaledVector(Z, -PALM.z * s);
    // and where it comes in from: off to the side of the grip and a touch above
    const W0 = toM(wristW.clone().addScaledVector(Y, 0.075).add(V(0, 0.03, 0)));
    return { W: toM(wristW), W0, F: { X, Y, Z } };
  }
}

// a hand frame whose fingers run along z, thumb up (canted a touch)
function frameFromZ(Z, cant = 0) {
  const up = V(0, 1, 0);
  const X = up.clone().addScaledVector(Z, -up.dot(Z)).normalize();
  if (cant) { const q = new THREE.Quaternion().setFromAxisAngle(Z, cant); X.applyQuaternion(q); }
  const Y = Z.clone().cross(X).normalize();
  return { X, Y, Z: Z.clone() };
}
// the barrel climbing under recoil: Z turns toward X (up)
function climb(F, a) {
  if (!a) return F;
  const Z = F.Z.clone().multiplyScalar(Math.cos(a)).addScaledVector(F.X, Math.sin(a)).normalize();
  const X = F.X.clone().multiplyScalar(Math.cos(a)).addScaledVector(F.Z, -Math.sin(a)).normalize();
  return { X, Y: F.Y, Z };
}
function frameQ(F) { return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(F.X, F.Y, F.Z)); }
function slerpFrame(A, B, k) {
  const q = frameQ(A).slerp(frameQ(B), k);
  return { X: V(1, 0, 0).applyQuaternion(q), Y: V(0, 1, 0).applyQuaternion(q), Z: V(0, 0, 1).applyQuaternion(q) };
}
function lerpArr(a, b, k) { return a.map((v, i) => v + (b[i] - v) * k); }
export function hashId(id) { let h = 7; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h) % 1000 + 1; }
export function keyForSeat(S, seat) {
  const s = S.slots.find((x) => x.seat === seat);
  if (s) return s.key;
  return S.me && S.me.seat === seat ? 'ME' : 'S' + seat;
}

// The cradle the gun stands in, in the gun's own frame (barrel +x, up -z,
// width y): a low dark-wood plinth on the felt, two turned posts, and a little
// brass fork on each that the barrel lies in. The grip and the trigger guard
// hang free behind it.
function cradle() {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x2a140a, roughness: 0.38, metalness: 0 });
  const brass = new THREE.MeshStandardMaterial({ color: 0x5a4220, roughness: 0.32, metalness: 0.5 });
  const add = (geo, mat, x, y, z) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
    g.add(m);
  };
  const yc = 0.012, H = REST_H, top = 0.0088;        // barrel underside
  // plinth, its edges bevelled by a second, smaller slab
  add(new THREE.BoxGeometry(0.13, 0.034, 0.008), wood, 0.105, yc, H - 0.004);
  add(new THREE.BoxGeometry(0.12, 0.026, 0.004), wood, 0.105, yc, H - 0.01);
  for (const x of [0.07, 0.14]) {
    const len = H - 0.012 - (top + 0.004);
    const post = new THREE.CylinderGeometry(0.0045, 0.006, len, 12).rotateX(Math.PI / 2);
    add(post, wood, x, yc, top + 0.004 + len / 2);
    add(new THREE.SphereGeometry(0.0075, 12, 8).scale(1, 1, 0.6), wood, x, yc, H - 0.016); // the turned foot
    // the fork: a saddle under the barrel and a prong each side of it
    add(new THREE.BoxGeometry(0.008, 0.022, 0.004), brass, x, yc, top + 0.002);
    for (const sy of [-1, 1]) add(new THREE.BoxGeometry(0.008, 0.003, 0.012), brass, x, yc + sy * 0.0098, top - 0.004);
  }
  return g;
}
