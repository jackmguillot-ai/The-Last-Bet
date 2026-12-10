// ChamberRig: the players' bodies in THE CHAMBER.
//
//   The holder: both hands go to the gun on the carriage, close on it and
//   take it up; it is held low over the felt, then levelled two-handed at
//   whoever they choose (the barrel on that head, the support hand cupped
//   under the grip), or turned on themselves: at the temple, or up under the
//   jaw. The hands shake more the worse the odds. The thumb draws the
//   hammer, the cylinder turns, the room holds its breath, the finger
//   squeezes: a dry click and a flinch, or the flash and the kick. Then the
//   gun is laid back on the carriage.
//   The hit: the head snaps from the bullet, blood on the felt, the body
//   goes slack and the arms fall. The revival: the rig comes down out of the
//   dark (reviveRig.js), the helmet clamps on the lolling head and the
//   current goes through three times: the body arched rigid, arms thrown
//   out, fingers splayed, the jaw locked, the eyes rolled up, twitching after
//   each. Then the jerk, the spine cracking upright in three, the hands
//   clawing at the rail, the head rolling back into place, a wet breath, and
//   the eyes opening wrong.
//   Your own seat plays the same rig in first person.
import * as THREE from '../vendor/three/three.module.js';
import { TABLE, SLOT_ANG, seatFrame } from './layout3d.js';
import { GRIP_PT, MUZZLE, PALM, GRIP_Q } from './execution.js';
import { HandLife, seedOf } from './handLife.js';
import { springVec } from './spring.js';
import { REV, shockAt } from './reviveRig.js';
import { throes, throeSounds } from './throes.js';
import { hashId } from './execution.js';

const TT = TABLE.top;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const seg = (t, a, b) => ease((t - a) / (b - a));
const lerpArr = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const basisQ = (X, Y, Z) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
const axesOf = (q) => ({ X: V(1, 0, 0).applyQuaternion(q), Y: V(0, 1, 0).applyQuaternion(q), Z: V(0, 0, 1).applyQuaternion(q) });

const GRIP_C = [0.92, 1.38, 1.46, 1.52];
const OFF_TRIGGER = [0.25, 1.38, 1.46, 1.52];      // the index laid along the frame
const SQUEEZE = [1.2, 1.38, 1.46, 1.52];
const REST_C = [0.15, 0.2, 0.22, 0.25];
const OPEN_C = [0.1, 0.12, 0.15, 0.18];
const CLAW = [1.1, 1.35, 1.4, 1.45];
const T = { LIFT: 1.3, COCK: 0.9, PUT: 1.3 };

// a smooth tremor: sums of sines at odd rates
const tremor = (t, k) => (Math.sin(t * 31.7 + k) * 0.5 + Math.sin(t * 17.3 + k * 2.1) * 0.35 + Math.sin(t * 53.9 + k * 0.7) * 0.15);

// (a test harness on a virtual clock may set globalThis.__chWall)
const wall = () => (globalThis.__chWall ? globalThis.__chWall() : (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000);

export class ChamberRig {
  constructor(ch) {
    this.ch = ch;
    this.h = null;               // the holder's state
    this.victims = new Map();    // playerId -> hit / revival state
    this.fp = { yaw: 0, pitch: 0, roll: 0, drop: 0, black: 0, red: 0, ring: 0, hitT: -1 };
    this.firedK = [];            // chambers fired this pull (for the pluck)
    this.st = new Map();         // per player spring state
    this.time = 0;
  }
  reset() { this.h = null; this.victims.clear(); this.firedK = []; this.st.clear(); Object.assign(this.fp, { yaw: 0, pitch: 0, roll: 0, drop: 0, black: 0, red: 0, ring: 0, hitT: -1 }); }
  busy() { return !!(this.h && this.h.phase !== 'wait' && this.h.phase !== 'idle') || this.victims.size > 0; }
  get holderId() { return this.h ? this.h.id : null; }

  // a screen that arrives with the gun already up: take it as it is
  adopt(holder, target) {
    if (!holder) return;
    const seat = this.ch._seatOf(holder);
    if (seat == null) return;
    this.h = this._new(holder, seat);
    this.h.phase = 'aim'; this.h.t = 9;
    this.h.target = target || null;
    this.ch.gun.mode = 'holder'; this.ch.gun.rel0 = null;
  }
  _new(id, seat) {
    return { id, seat, phase: 'wait', t: 0, target: null, selfK: 0, aimPt: null, aimV: V(), committed: false, cock: 0, knock: 0, knockDir: V(), recoil: 0, fired: false, shots: 0, style: hashStyle(id), dropped: false, lastFire: -9 };
  }
  expect(id, seat) {
    // a fresh turn (or the gun coming back after the dealer's work)
    if (!this.h || this.h.id !== id) { this.h = this._new(id, seat); this.firedK = []; }
    else { this.h.phase = 'wait'; this.h.t = 0; }
  }
  knock() {
    const h = this.h;
    if (!h) return;
    // the stick's push: the aim thrown aside, then found again
    h.knock = 1;
    h.knockDir.set(Math.random() < 0.5 ? -1 : 1, 0.4, 0);
  }

  onEvent(e) {
    const ch = this.ch, h = this.h;
    const mine = (id) => h && id === h.id;
    switch (e.type) {
      case 'chamber_lift':
        if (!h || h.id !== e.playerId) this.h = this._new(e.playerId, e.seat);
        this.h.phase = 'lift'; this.h.t = 0; this.h.dropped = false;
        ch.gun.rel0 = null;
        break;
      case 'chamber_aim':
        if (!mine(e.playerId)) break;
        h.target = e.target;
        if (e.auto) h.auto = true;
        break;
      case 'chamber_commit': if (mine(e.playerId)) h.committed = true; break;
      case 'chamber_cock':
        if (!mine(e.playerId)) break;
        h.target = e.target; h.phase = 'cock'; h.t = 0; h.odds = e.odds; h.committed = true; h.second = !!e.second;
        ch.sound('cockStart', { seat: h.seat });
        break;
      case 'chamber_shot': this._shot(e); break;
      case 'chamber_revive': {
        const v = this.victims.get(e.playerId);
        if (v) { v.hitT = v.phase === 'hit' ? v.t : 2.4; v.phase = 'revive'; v.t = 0; v.w0 = wall(); }
        ch.sound('reviveStart', { seat: e.seat, playerId: e.playerId });
        break;
      }
      case 'chamber_put':
      case 'chamber_return':
        if (!h) break;
        this._put(e.type === 'chamber_return');
        break;
      case 'eliminated':
        if (e.game !== 'chamber') break;
        if (e.forfeit) {
          ch.exec.slump(e.playerId, e.seat, e.playerId === ch.meId);
          if (h && h.id === e.playerId && ch.gun.mode === 'holder') this._drop();
        }
        break;
      default: break;
    }
  }

  // the trigger
  _shot(e) {
    const ch = this.ch;
    let h = this.h;
    if (!h || h.id !== e.playerId) { h = this.h = this._new(e.playerId, e.shooterSeat); h.phase = 'aim'; h.t = 9; ch.gun.mode = 'holder'; }
    h.phase = 'fire'; h.t = 0; h.fired = true; h.shots++;
    h.live = e.live; h.target = e.target; h.lastFire = this.time;
    ch.gun.cock = 0;
    const k = ch.topChamber();
    this.firedK.push(k);
    ch.cyl[k] = e.live ? 'fired' : (ch.cyl[k] ? 'empty' : null);
    const tseat = e.seat;
    const key = ch._keyOf(tseat);
    if (!e.live) {
      ch.sound('dryClick', { seat: h.seat, self: e.self, target: tseat, payout: e.payout });
      // the one it was pointed at flinches hard
      const v = this._v(e.target); v.flinch = 1;
      if (e.self && e.payout > 0) ch._flyChips(ch.potSpot(0), ch.table.chipSpot(tseat), 6, 0.6, 1.4, null);
      return;
    }
    // the shot
    ch.gun.flash = 1;
    h.recoil = 1;
    const muzzle = ch.muzzleWorld();
    const head = ch.cast.headWorld(key);
    const u = head.clone().sub(muzzle).normalize();
    if (e.self && ch.gun.mode === 'holder') this._drop(0.12);
    // powder smoke
    const sm = ch.cast.smoke;
    for (let i = 0; i < 14; i++) {
      sm.emit(muzzle, 3);
      const p = sm.p[sm.p.length - 1];
      if (!p) continue;
      const sp = 0.1 + Math.random() * 0.8;
      p.vx = u.x * sp + (Math.random() - 0.5) * 0.08; p.vy = u.y * sp + 0.03 + Math.random() * 0.04; p.vz = u.z * sp + (Math.random() - 0.5) * 0.08;
      p.r = 0.01 + Math.random() * 0.014; p.drag = 3.2; p.life = 3 + Math.random() * 2;
    }
    ch.sound('shot', { seat: h.seat, target: tseat, self: e.self, lives: e.lives, playerId: e.target });
    if (e.lives > 0) {
      // hit: the bullet takes them, not through: the head torn, not opened
      const d = ch._damageOf(e.target);
      d.stage = Math.min(2, e.damage);
      this.victims.set(e.target, { phase: 'hit', t: 0, w0: wall(), u, self: e.self, seat: tseat, key, flinch: 0 });
      const E = head.clone().addScaledVector(u, -0.07);
      const X = head.clone().addScaledVector(u, 0.06);
      ch.blood.burst(E, X, u, (d.seed * 13 + e.damage * 7) % 1000 + 1, e.damage % 4, 0.32);
      if (e.target === ch.meId) Object.assign(this.fp, { hitT: 0, hitW: wall(), black: 1, red: 0, ring: 1 });
    } else {
      // the third: the end of them (the existing gore, from this muzzle)
      this.victims.delete(e.target);
      ch.exec.shotBy(e.target, tseat, muzzle, e.target === ch.meId, (ch._damageOf(e.target).seed * 7) % 1000 + 1);
    }
  }
  _v(id) { let v = this.victims.get(id); if (!v) { v = { phase: 'flinch', t: 0, flinch: 0, seat: this.ch._seatOf(id) }; this.victims.set(id, v); } return v; }

  // the gun falls from a hand that has let go of it, onto the felt before them
  _drop(delay = 0) {
    const ch = this.ch, h = this.h;
    if (!h) return;
    h.dropped = true;
    const f = seatFrame(SLOT_ANG['S' + h.seat] ?? 90);
    const side = V(-f.nz, 0, f.nx);
    const p = V(f.x - f.nx * 0.52, TT + 0.0065, f.z - f.nz * 0.52).addScaledVector(side, 0.13);
    const yaw = Math.atan2(f.nx, f.nz) + 1.9 + Math.random() * 0.6;
    const X = V(Math.cos(yaw), 0, -Math.sin(yaw)), Y = V(0, 1, 0);
    const rest = { p, q: basisQ(X, Y, X.clone().cross(Y)) };
    h.fall = { from: ch.gunPose(), to: rest, t: -delay };
  }

  _put(isReturn) {
    const ch = this.ch, h = this.h;
    const holder = this._player(h.id);
    const alive = holder && holder.status === 'playing' && holder.seat != null;
    if (!alive || (h.dropped && !alive)) {
      // nobody to lay it down: the dealer draws it home with his stick
      h.phase = 'idle';
      const from = ch.gun.mode === 'felt' && ch.gun.felt ? ch.gun.felt : (h.fall ? h.fall.to : ch.gunPose());
      if (ch.gun.mode !== 'felt') { ch.gun.mode = 'felt'; ch.gun.felt = from; }
      ch.turnHome(1.2);
      ch.enqueue('retrieve', { from });
      for (const k of this.firedK) ch.enqueue('pluck', { k });
      this.firedK = [];
      return;
    }
    h.phase = 'put'; h.t = 0; h.isReturn = isReturn;
    h.putFrom = ch.gun.mode === 'felt' && ch.gun.felt ? { ...ch.gun.felt, felt: true } : ch.gunPose();
    h.cock = 0; ch.gun.cock = 0;
  }
  _player(id) { const st = this.ch.state; return st && st.players.find((p) => p.id === id); }

  update(dt, t) {
    this.time += dt;
    const ch = this.ch, h = this.h;
    if (h) {
      const t0 = h.t;
      h.t += dt;
      const at = (k) => t0 < k && h.t >= k;
      h.knock = Math.max(0, h.knock - dt * 1.4);
      h.recoil = Math.max(0, h.recoil - dt * 4);
      // the hold settles toward the aim (or themselves) on a spring
      const selfNow = h.target && h.target === h.id ? 1 : 0;
      h.selfK += (selfNow - h.selfK) * Math.min(1, dt * 3.2);
      if (h.phase === 'lift') {
        if (at(0.5)) { ch.gun.mode = 'holder'; ch.gun.rel0 = null; ch.sound('gunUp', { seat: h.seat }); }
        if (h.t >= T.LIFT) { h.phase = 'aim'; h.t = 0; }
      } else if (h.phase === 'cock') {
        // the thumb over the hammer and back: the cylinder turns a chamber
        if (at(0.42)) { ch.gun.rhoTo = ch.gun.rho - Math.PI / 3; ch.sound('cock', { seat: h.seat }); }
        ch.gun.cock = seg(h.t, 0.32, 0.5);
        if (h.t >= T.COCK) { h.phase = 'hush'; h.t = 0; ch.gun.cock = 1; ch.sound('hush', { seat: h.seat, self: h.target === h.id, playerId: h.target, odds: h.odds }); }
      } else if (h.phase === 'fire') {
        if (h.t > 0.9 && !h.live) { h.phase = 'aim'; h.t = 0.6; }
        if (h.t > 1.1 && h.live) { h.phase = 'aim'; h.t = 0.6; }
      } else if (h.phase === 'put') {
        if (at(0.95)) { ch.gun.mode = 'carriage'; ch.sound('gunDown', { seat: h.seat }); }
        if (h.t >= T.PUT) {
          h.phase = 'idle';
          ch.turnHome(1.25);
          if (!h.isReturn) { for (const k of this.firedK) ch.enqueue('pluck', { k }); this.firedK = []; }
        }
      }
      // a gun falling from a hand onto the felt
      if (h.fall) {
        const f = h.fall;
        f.t += dt;
        if (f.t >= 0) {
          const k = clamp(f.t / 0.42, 0, 1);
          const e = k * k;
          const p = f.from.p.clone().lerp(f.to.p, e);
          p.y += Math.sin(Math.min(1, k) * Math.PI) * 0.02 + (k >= 1 ? 0 : 0);
          const bounce = k >= 1 ? Math.max(0, Math.sin((f.t - 0.42) * 22) * Math.exp(-(f.t - 0.42) * 9)) * 0.012 : 0;
          p.y += bounce;
          ch.gun.mode = 'felt';
          ch.gun.felt = { p, q: f.from.q.clone().slerp(f.to.q, Math.min(1, k * 1.2)) };
          if (k >= 1 && !f.landed) { f.landed = true; ch.sound('gunDrop', { seat: h.seat }); }
          if (f.t > 1.2) { ch.gun.felt = f.to; h.fall = null; }
        }
      }
      // the holder has gone (walked out with it in their hands)
      if (ch.gun.mode === 'holder' && !this._player(h.id)) this._drop();
    }
    // victims
    for (const [id, v] of this.victims) {
      // the scene's clock, but never behind the wall clock: a slow machine
      // skips frames of it rather than falling behind the table
      const prevT = v.t;
      v.t = v.w0 != null ? Math.max(v.t + dt, wall() - v.w0) : v.t + dt;
      v.flinch = Math.max(0, (v.flinch || 0) - dt * 2.2);
      if (v.phase === 'flinch' && v.flinch <= 0) this.victims.delete(id);
      // dying, until the rig gets to them (throes.js): the convulsion, the
      // heels, the breaths
      if (v.phase === 'hit' || (v.phase === 'revive' && v.t < REV.SHOCKS[0][0])) {
        const a0 = v.phase === 'hit' ? prevT : (v.hitT ?? 2.4) + prevT, a1 = v.phase === 'hit' ? v.t : (v.hitT ?? 2.4) + v.t;
        v.snd ||= throeSounds(hashId(id)).filter((x) => x[1] !== 'deathRattle');
        for (const [at, kind, p] of v.snd) if (a0 < at && a1 >= at && a1 - at < 0.5) ch.sound(kind, { seat: v.seat, p });
      }
      if (v.phase === 'revive') {
        const at = (k) => prevT < k && v.t >= k;
        // the rig: down out of the dark, clamped on, three shocks, gone
        if (at(REV.CLANK)) ch.sound('rigClank', { seat: v.seat });
        if (at(REV.DOWN[0])) ch.sound('rigDown', { seat: v.seat, dur: REV.DOWN[1] - REV.DOWN[0] });
        if (at(REV.DOWN[1])) ch.sound('rigStop', { seat: v.seat });
        if (at(REV.CLAMP)) ch.sound('rigClamp', { seat: v.seat });
        if (at(REV.HUM[0])) ch.sound('rigHum', { seat: v.seat, dur: REV.POP - REV.HUM[0], rise: REV.HUM[1] - REV.HUM[0] });
        // from the first shock the body is a corpse brought back: the burns,
        // and the colour going out of it, deeper with each life lost
        const dmg = ch._damageOf(id);
        if (at(REV.SHOCKS[0][0])) { dmg.burns = Math.max(dmg.burns, dmg.stage); dmg.dead0 = dmg.dead; }
        if (v.t >= REV.SHOCKS[0][0]) dmg.dead = Math.max(dmg.dead0 ?? dmg.dead, (dmg.stage >= 2 ? 0.92 : 0.62) * seg(v.t, REV.SHOCKS[0][0], REV.BODY + 5));
        for (const [t0, d, pw] of REV.SHOCKS) {
          if (at(t0)) ch.sound('zap', { seat: v.seat, dur: d, power: pw, playerId: id });
          if (at(t0 + d)) ch.sound('twitch', { seat: v.seat, power: pw });
        }
        if (at(REV.POP)) ch.sound('rigPop', { seat: v.seat });
        if (at(REV.RELEASE)) ch.sound('rigRelease', { seat: v.seat });
        if (at(REV.UP[0])) ch.sound('rigUp', { seat: v.seat, dur: REV.UP[1] - REV.UP[0] });
        // ... and the body's own return, after it
        const B0 = REV.BODY;
        for (const k of [1.25, 1.62, 2.22, 2.82]) if (at(B0 + k)) ch.sound(k === 1.25 ? 'jerk' : 'crack', { seat: v.seat, i: k });
        if (at(B0 + 1.3)) ch.sound('gasp', { seat: v.seat });
        if (at(B0 + 2.5)) ch.sound('claw', { seat: v.seat });
        if (at(B0 + 3.6)) ch.sound('neck', { seat: v.seat });
        if (at(B0 + 4.45)) ch.sound('breath', { seat: v.seat });
        if (at(B0 + 5.0)) ch.sound('eyes', { seat: v.seat, playerId: id });
        if (v.t > REV.END) this.victims.delete(id);
      }
    }
    // your own view: black, ringing, then the red edge, and back
    const fp = this.fp;
    if (fp.hitT >= 0) {
      fp.hitT = fp.hitW != null ? Math.max(fp.hitT + dt, wall() - fp.hitW) : fp.hitT + dt;
      const me = this.victims.get(ch.meId);
      fp.black = fp.hitT < 1.1 ? 1 : Math.max(0, 1 - (fp.hitT - 1.1) / 1.6);
      const reviving = me && me.phase === 'revive';
      if (me) {
        fp.red = Math.min(1, Math.max(0, (fp.hitT - 1.0) / 0.8)) * (reviving ? 1 - seg(me.t - REV.BODY, 5.5, 6.3) * 0.65 : 1);
        fp.redHeld = fp.red;
      } else {
        // up again: the red ebbs away
        fp.red = Math.max(0, Math.min(fp.redHeld ?? 0.35, fp.red) - dt * 0.25);
        fp.redHeld = fp.red;
        if (fp.red <= 0.01 && fp.black <= 0.01) { fp.red = 0; fp.hitT = -1; }
      }
    }
    // the camera follows your aim
    const mineAim = h && h.id === ch.meId && (h.phase === 'aim' || h.phase === 'cock' || h.phase === 'hush' || h.phase === 'fire');
    let wantYaw = 0, wantPitch = 0;
    if (mineAim && h.target && h.target !== h.id) {
      const tk = ch._keyOf(ch._seatOf(h.target));
      const head = ch.cast.headWorld(tk);
      const f = seatFrame(SLOT_ANG.ME);
      const eye = ch.cast.camEye;
      const dx = head.x - eye.x, dz = head.z - eye.z;
      const cx = 0 - eye.x, cz = -0.3 - eye.z;
      let d = Math.atan2(dx, dz) - Math.atan2(cx, cz);
      while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
      wantYaw = clamp(d * 0.75, -1.2, 1.2);
      wantPitch = 0.18;
      void f;
    } else if (mineAim && h.target === h.id) { wantYaw = -0.3; wantPitch = 0.05; }
    const vme = this.victims.get(ch.meId);
    fp.yaw += (wantYaw - fp.yaw) * Math.min(1, dt * 2.5);
    fp.pitch += (wantPitch - fp.pitch) * Math.min(1, dt * 2.5);
    // hit: the camera is in the head, and goes where it goes
    const vk = vme && (vme.phase === 'hit' || vme.phase === 'revive') ? 1 : 0;
    fp.roll += ((vk ? vme.headRoll || 0 : 0) - fp.roll) * Math.min(1, dt * 10);
    fp.drop += ((vk ? vme.drop || 0 : 0) - fp.drop) * Math.min(1, dt * 10);
    if (vk) fp.pitch += (-(vme.headPitch || 0) - fp.pitch) * Math.min(1, dt * 8);
  }

  // ---------------------------------------------------------------- looks
  // where a seated player's eyes go now (world), or null
  lookFor(id) {
    const ch = this.ch, h = this.h;
    if (!h || !ch.on) return null;
    const active = h.phase === 'lift' || h.phase === 'aim' || h.phase === 'cock' || h.phase === 'hush' || h.phase === 'fire';
    if (!active) return h.phase === 'wait' ? ch.gunG.position.clone() : null;
    if (id === h.id) {
      if (h.target && h.target !== id) return ch.cast.headWorld(ch._keyOf(ch._seatOf(h.target)));
      // on themselves: eyes straight ahead across the table, not down at the
      // gun (the gun sits against the head, so looking at it would chase it
      // down into the lap)
      if (h.target === id || h.selfK > 0.3) return V(0, 1.22, 0);
      return ch.gunG.position.clone();
    }
    // everyone else: the gun, the one aimed at most of all
    return ch.gunG.position.clone();
  }
  isVictim(id) { const v = this.victims.get(id); return !!v && (v.phase === 'hit' || v.phase === 'revive'); }

  // ---------------------------------------------------------------- the holder
  // After the ordinary seated pose: the holder's arms (and torso) take the gun.
  poseArms(rec, key, id, dt, t, fp = false) {
    const ch = this.ch, h = this.h, m = rec.model;
    if (!ch.on) return;
    ch.wearDamage(m, id);
    // the damage shows in the face: the jaw hangs on the last life
    const dmg = ch.damageStage(id);
    if (dmg >= 2) {
      const b = m.bones.find((x) => x.name === 'jaw');
      b.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.34 + Math.sin(t * 1.3) * 0.03, 0, 0.12)));
    }
    // a flinch at a dry click pointed their way
    const v = this.victims.get(id);
    if (v && v.flinch > 0) {
      const k = Math.sin(Math.min(1, (1 - v.flinch) * 3) * Math.PI) * v.flinch;
      m.rot('spine', -0.12 * k, 0, 0); m.rot('neck', -0.2 * k, 0, 0);
      m.lids(Math.min(1, k * 2));
    }
    if (!h || h.id !== id) return;
    const active = h.phase === 'lift' || h.phase === 'aim' || h.phase === 'cock' || h.phase === 'hush' || h.phase === 'fire' || h.phase === 'put';
    if (!active) return;
    if (h.dropped && h.phase !== 'put') return;
    const s = m.root.getWorldScale(V()).x;
    const toM = (p) => m.root.worldToLocal(p.clone());
    const dirM = (d) => d.clone().applyQuaternion(m.root.getWorldQuaternion(new THREE.Quaternion()).invert());
    const odds = h.odds ?? (ch.s && ch.s.counts ? ch.s.counts.odds : 0.3);
    // ---- where the gun should be (world), and how the hands hold it
    let pose = null, W = null, Qh = null, curl = GRIP_C, thumb = 0.95, support = 1, blend = 1;
    const carriage = ch.carriagePose();
    const aimHead = h.target && h.target !== id ? ch.cast.headWorld(ch._keyOf(ch._seatOf(h.target))) : null;
    const readyPt = V(0, TT + 0.06, 0);
    // the shoulders turn to what they aim at
    let yaw = 0;
    const look = aimHead || readyPt;
    const lm = toM(look);
    yaw = clamp(Math.atan2(lm.x, lm.z), -1.1, 1.1) * (h.phase === 'lift' ? seg(h.t, 0.6, 1.2) : h.phase === 'put' ? 1 - seg(h.t, 0.1, 0.6) : 1) * (1 - h.selfK);
    if (Math.abs(yaw) > 0.001) {
      m.rot('spine', 0, yaw * 0.45, 0); m.rot('chest', 0, yaw * 0.4, 0);
      if (!fp) m.rot('neck', 0, -yaw * 0.6, 0);
    }
    const aimPose = () => this._aimPose(m, h, aimHead, readyPt, s, toM, fp, t, odds);
    if (h.phase === 'lift') {
      const g = ch.gripFor(carriage, s);
      if (h.t < 0.5) {
        // both hands out to the carriage, opening, the right closing on the grip
        const k = ease(h.t / 0.45);
        const rest = V(...m.bind.handR);
        const Wm = rest.clone().lerp(toM(g.W.clone().addScaledVector(g.Y, 0.05 * (1 - seg(h.t, 0.36, 0.48)))), k);
        Wm.y += Math.sin(k * Math.PI) * 0.06;
        W = m.root.localToWorld(Wm.clone());
        Qh = g.Qh; blend = k;
        curl = lerpArr(OPEN_C, GRIP_C, seg(h.t, 0.36, 0.5)); thumb = -0.1 + 1.05 * seg(h.t, 0.36, 0.5);
        support = 0;
      } else {
        const k = seg(h.t, 0.5, T.LIFT);
        const A = aimPose();
        pose = { p: carriage.p.clone().lerp(A.pose.p, k), q: carriage.q.clone().slerp(A.pose.q, k) };
        pose.p.y += Math.sin(k * Math.PI) * 0.08;
        support = seg(h.t, 0.75, T.LIFT);
        curl = OFF_TRIGGER;
      }
    } else if (h.phase === 'put') {
      const from = h.putFrom;
      if (from.felt && h.t < 0.4) {
        // off the felt first
        const g = ch.gripFor(from, s);
        const k = ease(h.t / 0.36);
        const rest = V(...m.bind.handR);
        W = m.root.localToWorld(rest.clone().lerp(toM(g.W), k)); Qh = g.Qh; blend = k;
        curl = lerpArr(OPEN_C, GRIP_C, seg(h.t, 0.25, 0.38)); support = 0;
        if (h.t > 0.36) { ch.gun.mode = 'holder'; }
      } else if (h.t < 0.95) {
        const k = seg(h.t, from.felt ? 0.4 : 0, 0.92);
        if (from.felt) ch.gun.mode = 'holder';
        pose = { p: from.p.clone().lerp(carriage.p, k), q: from.q.clone().slerp(carriage.q, k) };
        pose.p.y += Math.sin(k * Math.PI) * 0.07;
        support = from.felt ? 0 : 1 - seg(h.t, 0, 0.4);
        curl = OFF_TRIGGER;
      } else {
        const g = ch.gripFor(carriage, s);
        const k = seg(h.t, 0.95, T.PUT);
        const rest = V(...m.bind.handR);
        W = m.root.localToWorld(toM(g.W.clone().addScaledVector(g.Y, 0.05 * k)).lerp(rest, seg(h.t, 1.02, T.PUT)));
        Qh = g.Qh; blend = 1 - seg(h.t, 1.0, T.PUT);
        curl = lerpArr(GRIP_C, REST_C, k); thumb = 0.95 - 0.85 * k; support = 0;
      }
    } else {
      const A = aimPose();
      pose = A.pose;
      curl = h.committed ? GRIP_C : OFF_TRIGGER;
      if (h.phase === 'cock') {
        // the thumb up over the spur and back with it
        thumb = 0.95 - 1.05 * seg(h.t, 0.12, 0.32) + 1.05 * seg(h.t, 0.5, 0.75);
      }
      if (h.phase === 'fire') {
        curl = h.t < 0.18 ? SQUEEZE : GRIP_C;
        if (!h.live) thumb = 0.95;
      }
      support = 1 - h.selfK * (h.style === 'temple' ? 1 : 0);
    }
    if (pose) { const g = ch.gripFor(pose, s); W = g.W; Qh = g.Qh; }
    if (!W) return;
    // ---- the right arm
    const pole = h.selfK > 0.5 ? (h.style === 'temple' ? V(-1, -0.4, -0.3) : V(-0.7, -1, 0.2)) : V(-0.7, -1, -0.4);
    const Wm = toM(W);
    m.reach('R', Wm, pole.normalize());
    const F = axesOf(Qh);
    const X = dirM(F.X), Y = dirM(F.Y), Z = dirM(F.Z);
    const b = m.bones.find((x) => x.name === 'handR');
    const q0 = b.quaternion.clone();
    m.orientHand('R', X, Y, Z);
    if (blend < 1) b.quaternion.copy(q0.slerp(b.quaternion.clone(), blend));
    // the fingers travel (the index slides onto the trigger and off it,
    // the thumb rides the hammer back, the squeeze), with a fine tremor
    // that grows when the barrel is on their own head
    const HG = (rec.hlGun ||= { R: new HandLife(seedOf(id, 'gR')), L: new HandLife(seedOf(id, 'gL')), at: -9 });
    const fresh = t - HG.at > 0.3; HG.at = t;
    const nerve = fp ? 0 : clamp(h.selfK * 0.7 + (h.phase === 'aim' || h.phase === 'cock' || h.phase === 'hush' ? 0.2 : 0), 0, 1);
    const fR = HG.R.step(dt, t, curl, thumb, 0.08, { k: 2.6, snap: fresh, tension: nerve });
    m.fingers('R', fR.curl, fR.thumb, fR.spread);
    // the gun goes where the hand is
    if (ch.gun.mode === 'holder') this._attach(m);
    // ---- the support hand: cupped under the butt, or on the rail
    if (support > 0.01) {
      const hw = ch.handWorld(m, 'R');
      const butt = V(-0.06, 0.012, 0.082).applyQuaternion(ch.gunG.quaternion).add(ch.gunG.position);
      const down = hw.X.clone().negate();
      const Zl = hw.Z.clone().multiplyScalar(0.72).addScaledVector(hw.Y, 0.62).normalize();
      const Yl = down.clone().addScaledVector(Zl, -down.dot(Zl)).normalize();
      // the palm under the butt, the fingers wrapped up over the right hand
      const palm = butt.clone().addScaledVector(down, 0.018);
      const Wl = palm.clone().addScaledVector(Zl, -0.045 * s).addScaledVector(Yl, 0.02 * s);
      const rest = V(...m.bind.handL);
      const WlM = rest.clone().lerp(toM(Wl), ease(support));
      m.reach('L', WlM, V(0.7, -1, -0.2).normalize());
      if (support > 0.3) {
        const Zm = dirM(Zl), Ym = dirM(Yl);
        // the left hand's X runs against its thumb
        const Xm = Ym.clone().cross(Zm).normalize();
        const bl = m.bones.find((x) => x.name === 'handL');
        const ql = bl.quaternion.clone();
        m.orientHand('L', Xm, Ym, Zm);
        bl.quaternion.copy(ql.slerp(bl.quaternion.clone(), ease((support - 0.3) / 0.7)));
      }
      const fL = HG.L.step(dt, t, lerpArr(REST_C, [1.1, 1.2, 1.25, 1.3], support), 0.6 * support, 0.05, { k: 2, snap: fresh });
      m.fingers('L', fL.curl, fL.thumb, fL.spread);
    } else if (h.selfK > 0.5 && h.style === 'temple' && h.phase !== 'put' && h.phase !== 'lift') {
      // the other hand grips the edge of the table
      const f = seatFrame(SLOT_ANG[key]);
      const rail = V(f.x - f.nx * 0.2, TT + 0.075, f.z - f.nz * 0.2).addScaledVector(V(f.nz, 0, -f.nx), -0.16);
      const k = h.selfK;
      const Wl = V(...m.bind.handL).lerp(toM(rail), k);
      Wl.y += 0.02 * k;
      m.reach('L', Wl, V(0.8, -1, -0.3).normalize());
      const fL = HG.L.step(dt, t, lerpArr(REST_C, CLAW, k), 0.8 * k, 0.1, { k: 2, snap: fresh, tension: nerve });
      m.fingers('L', fL.curl, fL.thumb, fL.spread);
    }
  }

  // the gun's pose (world) when held up: aimed at a head, ready over the
  // felt, or on themselves; tremor, recoil and the stick's knock on top
  _aimPose(m, h, aimHead, readyPt, s, toM, fp, t, odds) {
    const ch = this.ch;
    const eyeM = m.modelPos('head').add(V(-0.03, 0.08, 0.08));
    const eye = m.root.localToWorld(eyeM.clone());
    // ---- out at someone (or the felt)
    const target = aimHead || readyPt;
    let dir = target.clone().sub(eye).normalize();
    if (!aimHead) dir = target.clone().sub(eye).normalize();
    // the gun out at arm's length, a little under the eye line
    const reach = aimHead ? 0.44 : 0.34;
    let muzzleAt = eye.clone().addScaledVector(dir, reach + 0.16).add(V(0, aimHead ? -0.07 : -0.16, 0));
    let bar = target.clone().sub(muzzleAt).normalize();
    // a low ready holds the barrel down at the felt, short of the turntable
    if (!aimHead) bar = V(dir.x, -0.35, dir.z).normalize();
    // the knock of the stick: thrown aside, finding the head again
    if (h.knock > 0) {
      const side = V(-bar.z, 0, bar.x).multiplyScalar(h.knockDir.x);
      bar.addScaledVector(side, Math.sin(h.knock * Math.PI) * 0.6 * h.knock).add(V(0, 0.2 * h.knock, 0)).normalize();
      muzzleAt.addScaledVector(side, 0.08 * h.knock);
    }
    let X = V(0, 1, 0).addScaledVector(bar, -bar.y).normalize();
    // canted a touch inward, as tired hands hold it
    X.applyAxisAngle(bar, -0.12);
    let Y = bar.clone().cross(X).normalize();
    let Qh = basisQ(X, Y, bar);
    let gq = Qh.clone().multiply(GRIP_Q);
    let gp = muzzleAt.clone().sub(MUZZLE.clone().applyQuaternion(gq));
    let pose = { p: gp, q: gq };
    // ---- on themselves
    if (h.selfK > 0.001) {
      const hq = m.modelQuat('head');
      const rootQ = m.root.getWorldQuaternion(new THREE.Quaternion());
      const Hq = rootQ.clone().multiply(hq);
      const J = m.built.J;
      const hc = V(J.headC[0] - m.bind.head[0], J.headC[1] - m.bind.head[1], J.headC[2] - m.bind.head[2]);
      const Hc = m.root.localToWorld(m.modelPos('head').add(hc.applyQuaternion(hq)));
      let Pm, d, thumbUp;
      if (h.style === 'temple') {
        // the muzzle on the right temple, the barrel into the skull; in first
        // person angled forward so it can be seen at the edge of the eye
        Pm = Hc.clone().add(V(-0.094, 0.012, fp ? 0.03 : 0.005).applyQuaternion(Hq));
        d = V(1, -0.06, fp ? -0.55 : -0.08).normalize().applyQuaternion(Hq);
        thumbUp = V(0, 1, 0).applyQuaternion(Hq);
      } else {
        // up under the jaw, the barrel pointing up through the head
        Pm = Hc.clone().add(V(0, -0.118, 0.05).applyQuaternion(Hq));
        d = V(0, 1, -0.32).normalize().applyQuaternion(Hq);
        thumbUp = V(0, 0.1, -1).applyQuaternion(Hq);
      }
      const Xs = thumbUp.clone().addScaledVector(d, -thumbUp.dot(d)).normalize();
      const Ys = d.clone().cross(Xs).normalize();
      const Qs = basisQ(Xs, Ys, d);
      const gqs = Qs.clone().multiply(GRIP_Q);
      const gps = Pm.clone().sub(MUZZLE.clone().applyQuaternion(gqs));
      const k = ease(h.selfK);
      pose = { p: pose.p.clone().lerp(gps, k), q: pose.q.clone().slerp(gqs, k) };
      // on the way between, kept clear of the face
      if (k > 0.05 && k < 0.95) pose.p.addScaledVector(d, -Math.sin(k * Math.PI) * 0.12);
    }
    // ---- the tremor: worse the worse the odds, worst in the hush
    const hush = h.phase === 'hush' ? 1 : h.phase === 'cock' ? 0.6 : 0.2;
    const amp = (0.0012 + odds * 0.009) * (0.6 + hush) * (1 + h.selfK * 0.6) * (h.phase === 'fire' ? 0.3 : 1);
    pose.p.add(V(tremor(t, 1) * amp, tremor(t, 2) * amp, tremor(t, 3) * amp));
    const rq = new THREE.Quaternion().setFromEuler(new THREE.Euler(tremor(t, 4) * amp * 3, tremor(t, 5) * amp * 3, tremor(t, 6) * amp * 2));
    pose.q.premultiply(rq);
    // ---- the kick
    if (h.recoil > 0 || h.phase === 'fire') {
      const ft = h.phase === 'fire' ? h.t : 9;
      const kick = (h.live ? 1 : 0.12) * (ft > 0 ? Math.min(1, ft / 0.025) * Math.exp(-ft / 0.15) : 0);
      const ax = V(1, 0, 0).applyQuaternion(pose.q), up = V(0, 0, -1).applyQuaternion(pose.q);
      pose.p.addScaledVector(ax, -0.05 * kick).addScaledVector(up, 0.05 * kick);
      const side = ax.clone().cross(up).normalize();
      pose.q.premultiply(new THREE.Quaternion().setFromAxisAngle(side, 0.5 * kick * (h.selfK > 0.5 ? 0.4 : 1)));
    }
    void toM; void s; void ch;
    return { pose };
  }
  // the gun in the holder's right hand (settling from where it was when the hand closed)
  _attach(m) {
    const ch = this.ch;
    const hw = ch.handWorld(m, 'R');
    const ideal = ch.poseInHand(hw.wrist, hw.Qh, hw.s);
    if (!ch.gun.rel0) {
      const cur = ch.gunPose();
      const Qi = hw.Qh.clone().invert();
      ch.gun.rel0 = { q: Qi.clone().multiply(cur.q), p: cur.p.clone().sub(hw.wrist).applyQuaternion(Qi), k: 0 };
    }
    const r0 = ch.gun.rel0;
    r0.k = Math.min(1, r0.k + 1 / 10);
    const k = ease(r0.k);
    const Qi = hw.Qh.clone().invert();
    const relQ = Qi.clone().multiply(ideal.q), relP = ideal.p.clone().sub(hw.wrist).applyQuaternion(Qi);
    ch.gunG.quaternion.copy(hw.Qh).multiply(r0.q.clone().slerp(relQ, k));
    ch.gunG.position.copy(r0.p.clone().lerp(relP, k).applyQuaternion(hw.Qh).add(hw.wrist));
  }

  // ---------------------------------------------------------------- the hit and the revival
  // The whole body, while hit or coming back.
  poseVictim(rec, key, id, dt, t, fp = false) {
    const ch = this.ch, m = rec.model, v = this.victims.get(id);
    if (!v) return false;
    ch.wearDamage(m, id);
    rec.wasDead = true;
    let st = this.st.get(id);
    if (!st) { st = { L: {}, R: {} }; this.st.set(id, st); }
    m.reset();
    if (fp) m.hideHead(true);
    // the bullet's direction in their own frame decides which way they go
    const qi = m.root.getWorldQuaternion(new THREE.Quaternion()).invert();
    const u = (v.u || V(0, 0, -1)).clone().applyQuaternion(qi);
    const s = u.x >= 0 ? 1 : -1;
    const back = clamp(-u.z, -1, 1), lat = clamp(u.x, -1, 1);
    // ---- the slump (as the hit leaves them) ...
    const age = v.phase === 'hit' ? v.t : 99;
    const imp = age < 2 ? (age / 0.04) * Math.exp(1 - age / 0.04) : 0;
    const sl = age > 3 ? 1 : clamp(1 - Math.exp(-age / 0.3) * (Math.cos(age * 7) + 0.5 * Math.sin(age * 7)), 0, 1.08);
    // ---- ... and the revival out of it (the body's own, once the rig has
    // done its work; before that the current through it)
    const rt = v.phase === 'revive' ? v.t : -1;
    const r = rt >= 0 ? rt - REV.BODY : -1;
    const Z = rt >= 0 ? shockAt(rt).k : 0;
    // the twitching after each shock: sharp small jerks, dying away
    let after = 0;
    if (rt >= 0) for (const [t0, d, p] of REV.SHOCKS) { const x = rt - (t0 + d); if (x > 0 && x < 1.1) after = Math.max(after, p * Math.exp(-x * 3.2)); }
    const jt = after * Math.sign(Math.sin(rt * 23.7)) * Math.max(0, Math.sin(rt * 41) * Math.sin(rt * 9.3));
    const zj = (k) => Z * (Math.sin(t * 61 + k) * 0.6 + Math.sin(t * 97 + k * 2.3) * 0.4);
    const jerk = r > 1.2 && r < 1.6 ? Math.sin(((r - 1.2) / 0.4) * Math.PI) : 0;
    // the spine: three cracks, each a quick partial straightening that overshoots
    let up = 0;
    for (const [at, amt] of [[1.62, 0.3], [2.22, 0.33], [2.82, 0.37]]) {
      if (r < at) continue;
      const x = r - at;
      up += amt * clamp(1 - Math.exp(-x / 0.05) * Math.cos(x * 30), 0, 1.25);
    }
    up = clamp(up, 0, 1.05);
    // the head: rolls round, forward and over, and drops into place
    const H = seg(r, 3.4, 4.65);
    const settle = seg(r, 5.6, 6.3);
    const SL = sl * (1 - up);
    const tw = Math.sin(t * 37) * 0.01 * (r > 0 && r < 1.2 ? seg(r, 0.75, 0.8) * (1 - seg(r, 0.85, 0.95)) : 0);
    // spine and chest: slumped (and pulled forward by the hands on the rail)
    const pull = seg(r, 3.0, 3.5) * (1 - seg(r, 4.3, 5.4));
    m.rot('spine', -0.05 * SL - 0.22 * imp * back + 0.04 * up + 0.2 * pull + 0.15 * jerk, 0, -s * 0.07 * SL - 0.12 * imp * lat);
    m.rot('chest', -0.04 * SL - 0.12 * imp * back + 0.03 * up + 0.12 * pull + 0.1 * jerk, s * 0.1 * SL, -s * 0.06 * SL);
    m.rot('clavL', 0, 0, -0.06 * SL + 0.08 * pull); m.rot('clavR', 0, 0, 0.06 * SL - 0.08 * pull);
    // dying in the chair until the rig's current takes over (throes.js)
    const dAge = v.phase === 'hit' ? v.t : rt >= 0 ? (v.hitT ?? 2.4) + rt : 99;
    const TH = throes(dAge, hashId(id), false, false);
    const thk = rt < 0 ? 1 : 1 - seg(rt, 2.4, 3.25);
    if (thk > 0) {
      m.rot('spine', TH.spine[0] * thk, 0, TH.spine[2] * thk);
      m.rot('chest', TH.chest[0] * thk, TH.chest[1] * thk, 0);
      m.rot('clavL', 0, 0, TH.clav * thk); m.rot('clavR', 0, 0, -TH.clav * thk);
      m.rot('thighL', TH.legs[0] * thk, 0, 0); m.rot('shinL', TH.legs[1] * thk, 0, 0);
      m.rot('thighR', TH.legs[2] * thk, 0, 0); m.rot('shinR', TH.legs[3] * thk, 0, 0);
    }
    if (Z > 0 || after > 0) {
      // the current: arched back rigid, the shoulders hunched up to the ears,
      // shuddering; after it, the twitches
      m.rot('spine', -0.3 * Z + 0.03 * zj(1) + 0.06 * jt, 0.02 * zj(2), 0.04 * zj(3));
      m.rot('chest', -0.22 * Z + 0.03 * zj(4) + 0.05 * jt, 0, 0.03 * zj(5));
      m.rot('clavL', 0, 0, 0.2 * Z + 0.04 * jt); m.rot('clavR', 0, 0, -0.2 * Z - 0.04 * jt);
    }
    // neck and head: from rolled back and over, round, to upright
    const k1 = [-0.28 * sl - 0.55 * imp * back, s * 0.18 * sl, -s * 0.34 * sl - 0.5 * imp * lat];
    const k2 = [-0.42 * sl - 0.75 * imp * back, s * 0.24 * sl, -s * 0.3 * sl - 0.6 * imp * lat];
    // the roll: back-and-over -> chin on the chest -> over the other way -> up
    const rollP = (k) => (k < 0.35 ? -0.42 + (0.38 + 0.42) * ease(k / 0.35) : k < 0.7 ? 0.38 - 0.3 * ease((k - 0.35) / 0.35) : 0.08 * (1 - ease((k - 0.7) / 0.3)));
    const rollR = (k) => (k < 0.35 ? -s * 0.3 * (1 - ease(k / 0.35)) : k < 0.7 ? s * 0.28 * ease((k - 0.35) / 0.35) : s * 0.28 * (1 - ease((k - 0.7) / 0.3)));
    let np = k1[0], ny = k1[1], nr = k1[2], hp = k2[0], hy = k2[1], hr = k2[2];
    if (r >= 0) {
      const jolt = H >= 1 ? Math.sin(Math.min(1, (r - 4.65) / 0.25) * Math.PI) * 0.12 * (1 - settle) : 0;
      if (r < 3.4) { np = k1[0]; nr = k1[2]; hp = k2[0]; hr = k2[2]; }
      else { np = rollP(H) * 0.4; nr = rollR(H) * 0.5; hp = rollP(H) * 0.6 - jolt; hr = rollR(H) * 0.6; ny *= 1 - H; hy *= 1 - H; }
      np += 0.25 * jerk; hp += 0.3 * jerk;
      // the wet breath: chin up, the chest heaving
      const br = seg(r, 4.4, 4.7) * (1 - seg(r, 5.0, 5.5));
      hp -= 0.18 * br; m.rot('chest', 0.06 * br * Math.sin(r * 9), 0, 0);
    }
    np *= 1 - settle; nr *= 1 - settle; ny *= 1 - settle; hp *= 1 - settle; hr *= 1 - settle; hy *= 1 - settle;
    np += TH.neck[0] * thk; nr += TH.neck[2] * thk; hp += TH.head[0] * thk; hy += TH.head[1] * thk; hr += TH.head[2] * thk;
    // in the helmet: the head forced back against it, shaking
    np += -0.16 * Z + 0.05 * zj(6) + 0.08 * jt; hp += -0.12 * Z + 0.05 * zj(7) + 0.06 * jt; nr += 0.04 * zj(8);
    m.rot('neck', np + tw, ny, nr);
    m.rot('head', hp, hy, hr);
    v.headPitch = (np + hp) * 0.8; v.headRoll = (nr + hr) * 0.8; v.drop = SL;
    // jaw, eyes, lids
    let jaw = 0.05 + 0.3 * sl + 0.15 * imp;
    let lidL = 0.32 * sl + (r >= 0 && r < 5 ? 0.6 : 0), lidR = 0.48 * sl + (r >= 0 && r < 5 ? 0.45 : 0);
    let ey = s * 0.18 * sl, ep = 0.34 * sl, eyR = ey, epR = ep;
    if (r >= 0) {
      const br = seg(r, 4.4, 4.65) * (1 - seg(r, 4.9, 5.3));
      jaw = (0.35 * (1 - seg(r, 3.4, 4.4)) + 0.55 * br + 0.05) * (1 - settle) + 0.03 * settle;
      if (r >= 5) {
        // the eyes open wrong: wide, rolled up, then one at a time, not together
        const o = seg(r, 5.0, 5.12);
        lidL = lidR = (1 - o) * 0.9 - 0.15 * o * (1 - settle);
        ep = 0.45 * (1 - seg(r, 5.35, 5.45)); epR = 0.45 * (1 - seg(r, 5.75, 5.85)) - 0.12 * seg(r, 5.75, 5.85) * (1 - settle);
        ey = 0; eyR = 0.28 * seg(r, 5.75, 5.85) * (1 - settle);
      } else { lidL = lidR = 0.92; ep = epR = 0.3; ey = eyR = 0; }
    }
    if (thk > 0) {
      jaw = clamp(jaw + TH.jaw * thk, 0, 0.62);
      lidL += TH.lidL * thk; lidR += TH.lidR * thk;
      const E = TH.eyes;
      ey += E.yL * thk; ep += E.pL * thk; eyR += E.yR * thk; epR += E.pR * thk;
    }
    if (Z > 0) {
      // the jaw locked shut, the eyes flung open and rolled up white
      const zk = Math.min(1, Z * 3);
      jaw *= 1 - zk;
      lidL = lidL + (-0.18 - lidL) * zk; lidR = lidR + (-0.18 - lidR) * zk;
      ep = ep + (0.55 + 0.05 * zj(9) - ep) * zk; epR = epR + (0.5 + 0.05 * zj(10) - epR) * zk;
      ey = ey * (1 - zk) + 0.08 * zj(11) * zk; eyR = eyR * (1 - zk) - 0.1 * zj(12) * zk;
    } else if (after > 0.05) {
      lidL = Math.min(lidL, 0.45 + 0.4 * (1 - after)); lidR = Math.min(lidR, 0.4 + 0.45 * (1 - after));
      ep = Math.max(ep, 0.45 * after);
    }
    m.jaw(jaw);
    eyesApart(m, ey, ep, eyR, epR);
    m.lids(clamp(lidL, -0.2, 1), clamp(lidR, -0.2, 1));
    if (ch.damageStage(id) >= 2) { const b = m.bones.find((x) => x.name === 'jaw'); b.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, 0, 0.12))); }
    // ---- the arms: fall off the table, hang; claw back up onto the rail
    const f = seatFrame(SLOT_ANG[key] ?? 90);
    const railTop = TT + 0.07;
    for (const side of ['L', 'R']) {
      const sx = side === 'L' ? 1 : -1;
      const sh = m.modelPos('uarm' + side);
      const rest = V(...m.bind['hand' + side]);
      const over = V(sx * 0.25, 0.99, 0.05);
      const hang = V(sh.x + sx * 0.2, 0.57, sh.z + 0.05);
      // the rail in front of them, where the fingers hook over it
      const clawW = V(f.x - f.nx * 0.18, railTop + 0.025, f.z - f.nz * 0.18).addScaledVector(V(f.nz, 0, -f.nx), sx * 0.2);
      const claw = m.root.worldToLocal(clawW.clone());
      let T2;
      if (r < 0) T2 = age < 0.1 ? rest.clone().add(V(0, 0.1 * (age / 0.1), 0.02)) : age < 0.42 ? over : hang;
      else if (r < 2.35 + (side === 'L' ? 0 : 0.18)) T2 = hang.clone().add(V(0, 0.03 * jerk, 0));
      else if (r < 2.8 + (side === 'L' ? 0 : 0.18)) T2 = over.clone().lerp(claw, 0.4);
      else if (r < 5.2) T2 = claw.clone().add(V(0, Math.sin(r * 13 + sx) * 0.004 * (1 - seg(r, 4.2, 5)), 0.02 * pull));
      else T2 = claw.clone().lerp(rest, seg(r, 5.2, 6.1));
      if (Z > 0.02) {
        // the current through every muscle at once, and the flexors win: the
        // elbows bent and driven out, the fists clenched and dragged up to
        // the chest, the whole arm shaking
        const fl = V(sh.x - sx * 0.08 + 0.012 * zj(17 + sx), sh.y - 0.01 + 0.02 * zj(13 + sx), sh.z + 0.16 + 0.02 * zj(15 + sx));
        T2 = T2.clone().lerp(fl, Math.min(1, Z * 4));
      } else if (after > 0.05) T2 = T2.clone().add(V(sx * 0.05 * jt, 0.04 * jt, 0.03 * jt));
      else if (thk > 0 && r < 0) { const hj = TH.hand[side]; T2 = T2.clone().add(V(sx * hj[0] * thk, hj[1] * thk, hj[2] * thk)); }
      const sp = st[side];
      if (!sp.p) { sp.p = T2.clone(); sp.v = V(); }
      const stiff = Z > 0.02 ? 320 : r >= 0 || after > 0.05 ? 90 : 70, damp = Z > 0.02 ? 20 : r >= 0 ? 13 : 8.5;
      springVec(sp.p, sp.v, T2, Math.min(dt, 0.05), stiff, damp);
      const zk = Math.min(1, Z * 4);
      const pole = V(sx * 1, -0.3 - 0.2 * zk, -0.7 + 0.5 * zk).normalize();
      m.reach(side, sp.p, pole);
      // the wrists cranked down hard into the fists
      if (zk > 0) m.rot('hand' + side, (0.75 + 0.08 * zj(24 + sx)) * zk, 0, sx * 0.2 * zk);
      const clawing = r >= 2.6 && r < 5.4;
      const limp = r < 0 && age < 0.12 ? [-0.15, -0.1, -0.05, 0] : [0.32, 0.42, 0.52, 0.62];
      if (Z > 0.02) m.fingers(side, [1.3, 1.4, 1.45, 1.5].map((c, i) => c + 0.08 * zj(20 + i)), 0.95 + 0.06 * zj(26), -0.1);
      else if (after > 0.05) m.fingers(side, lerpArr(limp, [0.9, 1.1, 1.2, 1.25], Math.abs(jt) * 0.8), 0.3, 0.2);
      else if (r < 0 && thk > 0) {
        const F = TH.fingers[side];
        m.fingers(side, limp.map((c, i) => clamp(c + F.curl[i] * thk, -0.3, 1.5)), 0.3 + F.thumb * thk, Math.max(-0.5, 0.15 + F.spread * thk));
      } else m.fingers(side, clawing ? CLAW.map((c, i) => c + Math.sin(r * 11 + i) * 0.06 * (1 - seg(r, 4.5, 5.2))) : r >= 5.4 ? lerpArr(CLAW, REST_C, seg(r, 5.4, 6)) : limp, clawing ? 0.8 : 0.3, 0.15);
      ch.cast._corpseClear(m, side, sp.p, pole);
    }
    // the rig follows the head it is working on
    if (rt >= 0 && ch.revRig) {
      const hq = m.modelQuat('head');
      const rootQ = m.root.getWorldQuaternion(new THREE.Quaternion());
      const Hq = rootQ.clone().multiply(hq);
      const J = m.built.J;
      const hc = V(J.headC[0] - m.bind.head[0], J.headC[1] - m.bind.head[1], J.headC[2] - m.bind.head[2]);
      const Hc = m.root.localToWorld(m.modelPos('head').add(hc.applyQuaternion(hq)));
      const fw = V(0, 0, 1).applyQuaternion(rootQ);
      ch.revRig.follow(id, rt, { c: Hc, q: Hq, s: m.root.getWorldScale(V()).x, yaw: Math.atan2(fw.x, fw.z) }, dt);
    }
    return true;
  }
}

function eyesApart(m, yL, pL, yR, pR) {
  for (const [s, y, p] of [['L', yL, pL], ['R', yR, pR]]) {
    const b = m.bones.find((x) => x.name === 'eye' + s);
    b.quaternion.setFromEuler(new THREE.Euler(-p, y, 0, 'YXZ'));
  }
}
function hashStyle(id) { let h = 7; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) | 0; return (Math.abs(h) % 3) === 0 ? 'jaw' : 'temple'; }
void PALM; void GRIP_PT;
