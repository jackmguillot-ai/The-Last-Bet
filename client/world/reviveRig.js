// ReviveRig: what brings the shot back to the chair in THE CHAMBER.
//
//   The lights brown out and a clank comes from the dark overhead. The rig
//   comes down on its steel rod over the slumped body, swaying: a riveted
//   iron yoke with copper coils, an insulator stack and a hinged antenna at
//   each end, and hanging from its hub the helmet. The helmet is lowered
//   onto the lolling head and clamps; the antennas swing down, their brass
//   balls an inch off the electrodes at the temples. The coils hum and
//   begin to glow. Then the current: arcs jump from the antennas to the
//   temples and crawl over the copper, sparks spill onto the felt, the room's
//   lights stutter, the body convulses, arched and rigid. Three times, the
//   last the longest, until something in the yoke pops. The helmet lets go
//   and the rig goes back up into the dark, trailing smoke, and the body
//   left in the chair starts to move on its own (chamberRig.js).
//
// The timeline is REV (seconds from the revive event); chamberRig.js plays
// the body to it and calls follow() each frame once the body is posed.
import * as THREE from '../vendor/three/three.module.js';
import { geometryFrom, propMaterial } from './materials.js';
import { TABLE } from './layout3d.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const seg = (t, a, b) => ease((t - a) / (b - a));
const lin = (t, a, b) => clamp((t - a) / (b - a), 0, 1);

export const REV = {
  CLANK: 0.25,
  DOWN: [0.35, 2.05],        // the yoke comes down
  LOWER: [2.05, 2.6],        // the helmet onto the head
  CLAMP: 2.58,
  ARMS: [2.3, 2.85],         // the antennas swing down
  HUM: [2.65, 3.3],          // the charge builds
  SHOCKS: [[3.3, 0.45, 0.7], [4.35, 0.55, 0.85], [5.4, 0.95, 1]],
  POP: 6.32,                 // something in the yoke gives
  RELEASE: 6.45,             // the helmet lets go
  FOLD: [6.45, 6.95],
  UP: [6.6, 8.4],            // back up into the dark
  BODY: 4.25,                // the body's own revival starts here (chamberRig)
  END: 10.6,
};
// the shock's strength at rt: 0..1, stuttering; and which shock
export function shockAt(rt) {
  for (let i = 0; i < REV.SHOCKS.length; i++) {
    const [t0, d, p] = REV.SHOCKS[i];
    if (rt >= t0 && rt < t0 + d) {
      const k = (rt - t0) / d;
      const env = Math.min(1, k / 0.06) * (k > 0.85 ? (1 - k) / 0.15 : 1);
      const stutter = 0.72 + 0.28 * Math.sin(rt * 97 + i) * Math.sin(rt * 61.3 + i * 2);
      return { k: p * env * stutter, i, p };
    }
  }
  return { k: 0, i: -1, p: 0 };
}

const HEAD_OFF = 0.37;      // the yoke's height over the head's centre when down
const HANG = 0.215;         // the helmet's centre under the hub while it hangs
const TOP = 2.7;            // how far over the head it starts (in the dark)
const ARM_AT = [0.235, -0.085, 0];
const ARM_LEN = 0.215;
const KNOB = [0.146, 0.022, 0.03];

// ---------------------------------------------------------------- arcs
// A lightning bolt between two points: a jagged line, re-struck many times
// a second, drawn as a camera-facing ribbon (a hot core and a wide glow).
class Arc {
  constructor(parent, n = 18) {
    this.n = n;
    this.pts = Array.from({ length: n }, () => V());
    this.mk = (w, col, op) => {
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(n * 2 * 3);
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const idx = [];
      for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      geo.setIndex(idx);
      const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
      mat.fog = false;
      const m = new THREE.Mesh(geo, mat);
      m.frustumCulled = false; m.renderOrder = 7;
      parent.add(m);
      return { m, pos, w };
    };
    this.core = this.mk(0.0022, new THREE.Color(2.4, 2.6, 3.2), 1);
    this.halo = this.mk(0.014, new THREE.Color(0.35, 0.55, 1.4), 0.55);
    this.nextStrike = 0;
    this.a = V(); this.b = V();
    this.hide();
  }
  hide() { this.core.m.visible = this.halo.m.visible = false; }
  // strike from a to b: amp is the wander (a fraction of the length)
  set(a, b, amp, time, cam, bright = 1) {
    this.core.m.visible = this.halo.m.visible = true;
    this.core.m.material.opacity = Math.min(1, bright);
    this.halo.m.material.opacity = 0.55 * Math.min(1, bright);
    const L = a.distanceTo(b);
    if (time >= this.nextStrike || !this.a.equals(a)) {
      this.nextStrike = time + 0.025 + Math.random() * 0.035;
      // midpoint displacement: jagged at every scale
      const n = this.n, P = this.pts;
      P[0].copy(a); P[n - 1].copy(b);
      const dir = b.clone().sub(a).normalize();
      const u = Math.abs(dir.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0);
      const s1 = dir.clone().cross(u).normalize(), s2 = dir.clone().cross(s1).normalize();
      const fill = (i, j, w) => {
        if (j - i < 2) return;
        const m = (i + j) >> 1;
        P[m].copy(P[i]).lerp(P[j], (m - i) / (j - i));
        P[m].addScaledVector(s1, (Math.random() - 0.5) * w).addScaledVector(s2, (Math.random() - 0.5) * w);
        fill(i, m, w * 0.55); fill(m, j, w * 0.55);
      };
      fill(0, n - 1, L * amp);
      this.a.copy(a);
    }
    for (const r of [this.core, this.halo]) {
      const P = this.pts;
      for (let i = 0; i < this.n; i++) {
        const t = P[Math.min(this.n - 1, i + 1)].clone().sub(P[Math.max(0, i - 1)]).normalize();
        const side = t.cross(cam.clone().sub(P[i])).normalize().multiplyScalar(r.w * (i === 0 || i === this.n - 1 ? 0.4 : 1));
        r.pos.set([P[i].x + side.x, P[i].y + side.y, P[i].z + side.z, P[i].x - side.x, P[i].y - side.y, P[i].z - side.z], i * 6);
      }
      r.m.geometry.attributes.position.needsUpdate = true;
      r.m.geometry.computeBoundingSphere();
    }
  }
}

// ---------------------------------------------------------------- sparks
// short hot streaks that fall, bounce off the felt and die orange
class Sparks {
  constructor(parent, max = 220) {
    this.max = max; this.p = [];
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 6); this.col = new Float32Array(max * 6);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const mat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    mat.fog = false;
    this.lines = new THREE.LineSegments(geo, mat);
    this.lines.frustumCulled = false; this.lines.renderOrder = 7;
    parent.add(this.lines);
  }
  emit(p, n, speed = 1.2, up = 0.6) {
    for (let i = 0; i < n; i++) {
      if (this.p.length >= this.max) this.p.shift();
      const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.9);
      this.p.push({ x: p.x, y: p.y, z: p.z, vx: Math.cos(a) * s * 0.8, vy: (Math.random() * 0.8 + up * 0.4) * s, vz: Math.sin(a) * s * 0.8, age: 0, life: 0.35 + Math.random() * 0.7, b: 0 });
    }
  }
  update(dt) {
    const TT = TABLE.top;
    for (const q of this.p) {
      q.age += dt;
      q.vy -= 9.8 * dt;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      // the felt, or the floor beyond it
      const floor = Math.hypot(q.x, q.z) < 1.05 ? TT + 0.002 : 0.002;
      if (q.y < floor) { q.y = floor; q.vy = -q.vy * 0.3; q.vx *= 0.5; q.vz *= 0.5; q.b++; if (q.b > 2) q.age = q.life; }
    }
    this.p = this.p.filter((q) => q.age < q.life);
    let n = 0;
    for (const q of this.p) {
      const k = 1 - q.age / q.life;
      const L = 0.012 + Math.hypot(q.vx, q.vy, q.vz) * 0.012;
      const sp = Math.max(0.001, Math.hypot(q.vx, q.vy, q.vz));
      this.pos.set([q.x, q.y, q.z, q.x - q.vx / sp * L, q.y - q.vy / sp * L, q.z - q.vz / sp * L], n * 6);
      const hot = k * k;
      const c = [2.2 * k, (0.7 + 1.3 * hot) * k, (0.2 + 1.6 * hot * hot) * k];
      this.col.set([...c, c[0] * 0.3, c[1] * 0.2, c[2] * 0.1], n * 6);
      n++;
    }
    this.lines.geometry.setDrawRange(0, n * 2);
    this.lines.geometry.attributes.position.needsUpdate = true;
    this.lines.geometry.attributes.color.needsUpdate = true;
  }
}

// a cylinder from a to b (unit, scaled into place each frame)
function rodBetween(mesh, a, b) {
  const d = b.clone().sub(a), L = d.length();
  mesh.position.copy(a).addScaledVector(d, 0.5);
  mesh.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize());
  mesh.scale.set(1, Math.max(1e-4, L), 1);
}

export class ReviveRig {
  constructor(ch, builder) {
    this.ch = ch;
    this.g = new THREE.Group(); this.g.visible = false;
    ch.group.add(this.g);
    this.yoke = new THREE.Group(); this.g.add(this.yoke);
    this.helmet = new THREE.Group(); this.g.add(this.helmet);
    this.arms = [1, -1].map((s) => {
      const pivot = new THREE.Group(); pivot.position.set(s * ARM_AT[0], ARM_AT[1], ARM_AT[2]);
      this.yoke.add(pivot);
      return { s, pivot, ball: V() };
    });
    const load = (name, fn) => builder.prop(name, 6).then((geo) => {
      const m = new THREE.Mesh(geometryFrom(geo, { skinned: false }), propMaterial(geo));
      m.castShadow = true; m.receiveShadow = true;
      fn(m);
    }).catch((e) => console.warn('rig part', name, e));
    load('rigYoke', (m) => this.yoke.add(m));
    load('rigHelmet', (m) => this.helmet.add(m));
    load('rigAntenna', (m) => { this.arms[0].pivot.add(m); this.arms[1].pivot.add(m.clone()); });
    // the rod up into the dark, and the cables beside it
    const steel = new THREE.MeshStandardMaterial({ color: 0x2a2826, roughness: 0.45, metalness: 0.7 });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x0c0b0a, roughness: 0.8, metalness: 0 });
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 4, 10), steel);
    rod.position.set(0, 0.07 + 2, 0); this.yoke.add(rod);
    for (const [x, y] of [[0.115, 0.02], [-0.115, 0.02]]) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.0065, 0.0065, 1, 8), rubber);
      rodBetween(c, V(x, y, -0.018), V(Math.sign(x) * 0.02, 1.4, -0.03));
      this.yoke.add(c);
    }
    // the helmet's hanger: a short chain of steel between hub and crown
    this.hanger = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 1, 6), steel);
    this.g.add(this.hanger);
    // the coils' glow when charged, and the light of the arcs
    const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.55, 0.12), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    glowMat.fog = false;
    this.coilGlow = [1, -1].map((s) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.039, 0.039, 0.11, 16, 1, true).rotateZ(Math.PI / 2), glowMat);
      m.position.set(s * 0.115, 0, 0); this.yoke.add(m);
      return m;
    });
    this.glowMat = glowMat;
    this.light = new THREE.PointLight(0xa8c4ff, 0, 5, 1.4);
    this.light.userData.keepLit = true;
    this.g.add(this.light);
    this.amber = new THREE.PointLight(0xff8a3a, 0, 2.5, 1.6);
    this.amber.userData.keepLit = true;
    this.yoke.add(this.amber);
    this.arcs = [new Arc(this.g), new Arc(this.g), new Arc(this.g, 10), new Arc(this.g, 10), new Arc(this.g, 12)];
    this.sparks = new Sparks(this.g);
    this.cur = null;           // { id, rt, yp, yv, ... }
    this._q = new THREE.Quaternion();
  }

  busy() { return !!this.cur; }
  stop() { this.cur = null; this.g.visible = false; this.ch.world.brown = 0; this.ch.world.zap = 0; this.arcs.forEach((a) => a.hide()); }

  // Called by chamberRig.poseVictim once the body is posed. rt: seconds since
  // the revive event. H: { c (world centre of the head), q (its world
  // rotation), s (its scale), yaw (the body's facing) }
  follow(id, rt, H, dt) {
    const ch = this.ch, w = ch.world;
    if (!this.cur || this.cur.id !== id) this.cur = { id, yp: null, yv: V(), seen: rt };
    const C = this.cur;
    C.last = ch.clock;
    if (rt > REV.UP[1] + 0.2) { this.g.visible = false; this.arcs.forEach((a) => a.hide()); w.brown = 0; w.zap = 0; this.light.intensity = 0; return; }
    this.g.visible = true;
    const t = ch.clock;
    // ---- the yoke: down out of the dark, swaying on its rod, back up
    const down = seg(rt, REV.DOWN[0], REV.DOWN[1]);
    const up = (() => { const k = lin(rt, REV.UP[0], REV.UP[1]); return k * k * k; })();
    // a bounce at the bottom of the drop
    const settle = rt > REV.DOWN[1] ? Math.sin((rt - REV.DOWN[1]) * 18) * Math.exp(-(rt - REV.DOWN[1]) * 6) * 0.03 : 0;
    const h = HEAD_OFF * H.s + (TOP - HEAD_OFF) * (1 - down) + TOP * up - settle;
    const want = H.c.clone().add(V(0, h, 0));
    // the swing: the rod's foot lags behind the head and comes to rest
    if (!C.yp) { C.yp = want.clone(); C.yp.x += 0.08; C.yv = V(); }
    const k = 26, damp = 3.2 + (rt > REV.CLAMP && rt < REV.RELEASE ? 8 : 0);
    const acc = want.clone().sub(C.yp).multiplyScalar(k).addScaledVector(C.yv, -damp);
    C.yv.addScaledVector(acc, Math.min(dt, 0.05));
    C.yp.addScaledVector(C.yv, Math.min(dt, 0.05));
    C.yp.y = want.y;
    this.yoke.position.copy(C.yp);
    const sway = (C.yp.x - want.x) * 2.2;
    this.yoke.quaternion.setFromEuler(new THREE.Euler(-(C.yp.z - want.z) * 2.2, H.yaw, sway, 'YXZ'));
    this.yoke.scale.setScalar(H.s);
    this.yoke.updateMatrixWorld(true);
    // ---- the helmet: hanging under the hub, lowered onto the head, clamped
    const hangP = this.yoke.localToWorld(V(0, -0.03 - HANG, 0));
    const hangQ = this.yoke.getWorldQuaternion(new THREE.Quaternion());
    const onK = seg(rt, REV.LOWER[0], REV.LOWER[1]) * (1 - seg(rt, REV.RELEASE, REV.RELEASE + 0.35));
    const headQ = H.q;
    this.helmet.position.copy(hangP).lerp(H.c, onK);
    this.helmet.quaternion.copy(hangQ).slerp(headQ, onK);
    // a last little press down as it seats, and a jolt when it lets go
    if (rt > REV.LOWER[1] - 0.1 && rt < REV.LOWER[1] + 0.2) this.helmet.position.addScaledVector(V(0, 1, 0).applyQuaternion(headQ), -0.004 * Math.sin(lin(rt, REV.LOWER[1] - 0.1, REV.LOWER[1] + 0.2) * Math.PI));
    this.helmet.scale.setScalar(H.s * 1.04);
    this.helmet.updateMatrixWorld(true);
    // the hanger between the hub and the crown ring
    rodBetween(this.hanger, this.yoke.localToWorld(V(0, -0.03, 0)), this.helmet.localToWorld(V(0, 0.172, -0.012)));
    // ---- the antennas: folded up and out, swung down to the temples
    const armK = seg(rt, REV.ARMS[0], REV.ARMS[1]) * (1 - seg(rt, REV.FOLD[0], REV.FOLD[1]));
    const yq = this.yoke.getWorldQuaternion(new THREE.Quaternion()), yqi = yq.clone().invert();
    for (const a of this.arms) {
      const knob = this.helmet.localToWorld(V(a.s * KNOB[0], KNOB[1], KNOB[2]));
      const piv = a.pivot.getWorldPosition(V());
      // straight at the knob, in the yoke's own frame, stopping short of it
      const dirL = knob.clone().sub(piv).applyQuaternion(yqi).normalize();
      const aimQ = new THREE.Quaternion().setFromUnitVectors(V(0, -1, 0), dirL);
      const foldQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, a.s * 2.3));
      a.pivot.quaternion.copy(foldQ).slerp(aimQ, armK);
      a.pivot.updateMatrixWorld(true);
      a.ball.copy(a.pivot.localToWorld(V(0, -ARM_LEN, 0)));
      a.knob = knob;
    }
    // ---- the current
    const cam = w.camera.getWorldPosition(V());
    const charge = seg(rt, REV.HUM[0], REV.HUM[1]) * (1 - seg(rt, REV.POP, REV.POP + 0.9));
    const sh = shockAt(rt);
    const zap = sh.k;
    // the arcs: antenna ball to temple knob; one crawling over the copper;
    // strays across the coils as the charge builds
    for (let i = 0; i < 2; i++) {
      const a = this.arms[i];
      if (zap > 0.05 && Math.random() < 0.85) this.arcs[i].set(a.ball, a.knob, 0.35, t, cam, 0.6 + zap);
      else this.arcs[i].hide();
    }
    if (zap > 0.3) {
      const r = () => this.helmet.localToWorld(V((Math.random() - 0.5) * 0.2, 0.06 + Math.random() * 0.1, (Math.random() - 0.5) * 0.2).normalize().multiplyScalar(0.125 * H.s).add(V(0, 0.03, 0)));
      this.arcs[2].set(this.arms[Math.random() < 0.5 ? 0 : 1].knob, r(), 0.5, t, cam, zap);
    } else this.arcs[2].hide();
    if (charge > 0.2 && (zap > 0 || Math.random() < 0.08 + charge * 0.2)) {
      const s = Math.random() < 0.5 ? 1 : -1;
      this.arcs[3].set(this.yoke.localToWorld(V(s * 0.06, 0.03, 0.02)), this.yoke.localToWorld(V(s * 0.17, -0.03, 0.02)), 0.6, t, cam, 0.5 + zap);
    } else this.arcs[3].hide();
    if (zap > 0.5 && sh.i === 2) {
      // the last: a bolt from the yoke straight down into the crown
      this.arcs[4].set(this.yoke.localToWorld(V(0, -0.03, 0)), this.helmet.localToWorld(V(0, 0.16, -0.012)), 0.3, t, cam, zap);
    } else this.arcs[4].hide();
    // light: a cold white-blue that stutters with the arcs; the coils' amber
    // (held up and out in front of the face, so it lights the face and the
    // room and does not burn the head out to white)
    const mid = this.helmet.position.clone().add(V(Math.sin(H.yaw) * 0.3, 0.42, Math.cos(H.yaw) * 0.3));
    this.light.position.copy(mid);
    this.light.intensity = zap > 0 ? (1.5 + 2.5 * zap) * (0.45 + Math.random() * 0.8) : charge * (Math.random() < 0.06 ? 1.2 : 0);
    this.glowMat.opacity = Math.min(1, charge * 0.45 + zap * 0.5) * (0.85 + Math.random() * 0.15);
    this.amber.intensity = charge * 1.6 + zap * 2;
    // the room: the lamp browns out as it draws, stutters with each shock
    const surge = charge * 0.3 + (zap > 0 ? 0.55 + 0.4 * Math.random() : 0);
    w.brown = clamp(surge + (rt > REV.CLANK && rt < REV.CLANK + 0.25 ? 0.4 : 0), 0, 0.95);
    w.zap = zap * (0.6 + Math.random() * 0.4);
    // sparks and smoke
    if (zap > 0) {
      for (const a of this.arms) if (Math.random() < dt * 60 * zap) this.sparks.emit(a.knob, 2, 1.4 * zap);
      if (Math.random() < dt * 14 * zap) this.sparks.emit(this.helmet.localToWorld(V((Math.random() - 0.5) * 0.2, 0.1, (Math.random() - 0.5) * 0.2)), 1, 0.8);
    }
    if (!C.popped && rt >= REV.POP) {
      // the overload: a shower of sparks out of the yoke
      C.popped = true;
      this.sparks.emit(this.yoke.localToWorld(V(0.115, 0, 0.03)), 40, 2.2, 1);
      this.sparks.emit(this.yoke.localToWorld(V(-0.115, 0, 0.03)), 30, 2, 1);
    }
    for (const [t0] of REV.SHOCKS) if (C.lastShock !== t0 && rt >= t0) { C.lastShock = t0; C.puff = 0.5; }
    if (C.puff > 0 || (rt > REV.SHOCKS[0][0] && rt < REV.END)) {
      C.puff = Math.max(0, (C.puff || 0) - dt);
      const rate = (C.puff > 0 ? 40 : 4 * (1 - lin(rt, 6, 10))) * dt;
      if (Math.random() < rate) {
        const sm = ch.cast.smoke;
        const at = rt < REV.RELEASE ? this.helmet.localToWorld(V((Math.random() - 0.5) * 0.15, 0.08 + Math.random() * 0.06, (Math.random() - 0.5) * 0.15)) : H.c.clone().add(V((Math.random() - 0.5) * 0.08, 0.08, (Math.random() - 0.5) * 0.08));
        sm.emit(at, 1.6);
        const p = sm.p[sm.p.length - 1];
        if (p) { p.vy = 0.12 + Math.random() * 0.1; p.r = 0.012 + Math.random() * 0.012; p.life = 2.5 + Math.random() * 2; }
      }
    }
    this.sparks.update(dt);
  }

  // after the body's own update (no victim this frame: let it go)
  idle(dt) {
    if (!this.cur) return;
    if (this.ch.clock - (this.cur.last || 0) > 0.5) this.stop();
    this.sparks.update(dt);
  }
}
