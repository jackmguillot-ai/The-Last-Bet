// A sculpted character as a posable three.js model: one skinned mesh (body,
// clothes, head, face, hair, hat, teeth, eyes, lids, hands) on a skeleton,
// plus any sheer parts (veil, monocle glass). pose() drives it from the
// same animation state the table views already produce.
import * as THREE from '../vendor/three/three.module.js';
import { BONE_NAMES, BONE_PARENT, B, handFrame } from './anatomy.js';
import { sculptMaterial, texturedMaterial, geometryFrom } from './materials.js';

const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _m = new THREE.Matrix4();

// bind-pose joint positions for every bone
function bindPositions(built) {
  const { J, eyeC, hand: G } = built;
  const P = {};
  for (const n of ['pelvis', 'spine', 'chest', 'neck', 'head', 'jaw', 'clavL', 'uarmL', 'farmL', 'handL', 'clavR', 'uarmR', 'farmR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR']) P[n] = J[n];
  P.eyeL = eyeC.L; P.eyeR = eyeC.R; P.lidL = eyeC.L; P.lidR = eyeC.R; P.lidLoL = eyeC.L; P.lidLoR = eyeC.R;
  P.hat = J.headC;
  const names = ['thumb', 'index', 'middle', 'ring', 'pinky'];
  for (const side of ['L', 'R']) {
    const fr = handFrame(J, side);
    const m = side === 'L' ? -1 : 1;
    const toChar = (p) => [fr.O[0] + fr.X[0] * p[0] * m + fr.Y[0] * p[1] + fr.Z[0] * p[2], fr.O[1] + fr.X[1] * p[0] * m + fr.Y[1] * p[1] + fr.Z[1] * p[2], fr.O[2] + fr.X[2] * p[0] * m + fr.Y[2] * p[1] + fr.Z[2] * p[2]];
    names.forEach((f, fi) => {
      const pts = G.J[fi];
      // thumb: joints 0 (CMC), 1, 2; fingers: knuckle 0, 1, 2
      for (let k = 1; k <= 3; k++) P[f + k + side] = toChar(pts[k - 1]);
    });
  }
  return P;
}

export class CharacterModel {
  constructor(built, { castShadow = true } = {}) {
    this.built = built;
    this.root = new THREE.Group();
    this.bind = bindPositions(built);
    // skeleton
    const bones = BONE_NAMES.map((n) => { const b = new THREE.Bone(); b.name = n; return b; });
    BONE_NAMES.forEach((n, i) => {
      const par = BONE_PARENT[n];
      const p = this.bind[n];
      if (par) {
        const pp = this.bind[par];
        bones[i].position.set(p[0] - pp[0], p[1] - pp[1], p[2] - pp[2]);
        bones[B[par]].add(bones[i]);
      } else bones[i].position.set(p[0], p[1], p[2]);
    });
    this.bones = bones;
    this.root.add(bones[0]);
    this.root.updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton(bones);
    const geo = geometryFrom(built.geo);
    // a Blender-built character carries baked maps; the sculptor's own does not
    this.mesh = new THREE.SkinnedMesh(geo, built.maps ? texturedMaterial(built.maps) : sculptMaterial());
    this.mesh.castShadow = castShadow; this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.bind(this.skeleton);
    this.root.add(this.mesh);
    this.extra = [];
    for (const t of built.trans) {
      const m = new THREE.SkinnedMesh(geometryFrom(t.geo), sculptMaterial({ transparent: true, opacity: t.opacity, side: THREE.DoubleSide }));
      m.material.depthWrite = false;
      m.frustumCulled = false; m.renderOrder = 2;
      m.bind(this.skeleton);
      this.root.add(m);
      this.extra.push(m);
    }
    if (built.monocle) {
      const m = new THREE.SkinnedMesh(geometryFrom(built.monocle), sculptMaterial());
      m.frustumCulled = false; m.castShadow = true;
      m.bind(this.skeleton);
      this.root.add(m);
      this.extra.push(m);
    }
    // bind directions for IK
    const J = built.J;
    this.armLen = { ua: built.J.ua, fa: built.J.fa };
    this.frames = { L: handFrame(J, 'L'), R: handFrame(J, 'R') };
  }

  dispose() {
    this.mesh.geometry.dispose(); this.mesh.material.dispose();
    for (const m of this.extra) { m.geometry.dispose(); m.material.dispose(); }
  }

  // ---------------------------------------------------------------- posing
  reset() { for (const b of this.bones) { b.quaternion.identity(); b.scale.set(1, 1, 1); } }
  rot(name, x = 0, y = 0, z = 0) {
    const b = this.bones[B[name]];
    _q.setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
    b.quaternion.multiply(_q);
  }
  // model-space orientation of a bone (product of parents' locals)
  modelQuat(name, out = new THREE.Quaternion()) {
    out.identity();
    const chain = [];
    for (let b = this.bones[B[name]]; b && b.isBone; b = b.parent) chain.push(b);
    for (let i = chain.length - 1; i >= 0; i--) out.multiply(chain[i].quaternion);
    return out;
  }
  // model-space position of a bone's joint under the current pose
  modelPos(name, out = new THREE.Vector3()) {
    this.root.updateMatrixWorld(true);
    out.setFromMatrixPosition(this.bones[B[name]].matrixWorld);
    _m.copy(this.root.matrixWorld).invert();
    return out.applyMatrix4(_m);
  }
  // point a bone so that its bind direction (to `child`) aims at `dir`
  // (model space), with `poleBind` -> `pole` setting the twist
  aim(name, child, dir, pole, poleBind) {
    const a = V(this.bind[name]), c = V(this.bind[child]);
    const d0 = c.sub(a).normalize();
    const p0 = V(poleBind).sub(d0.clone().multiplyScalar(d0.dot(V(poleBind)))).normalize();
    const d1 = dir.clone().normalize();
    const p1 = pole.clone().sub(d1.clone().multiplyScalar(d1.dot(pole))).normalize();
    const F0 = new THREE.Matrix4().makeBasis(d0, p0, d0.clone().cross(p0));
    const F1 = new THREE.Matrix4().makeBasis(d1, p1, d1.clone().cross(p1));
    const Q = new THREE.Quaternion().setFromRotationMatrix(F1.multiply(F0.transpose()));
    const b = this.bones[B[name]];
    const parentQ = this.modelQuat(b.parent.name);
    b.quaternion.copy(parentQ.invert().multiply(Q));
  }
  // two-bone IK: put the wrist of `side` at model-space target T; the elbow
  // bends out and down toward `poleDir`. Returns false if out of reach.
  reach(side, T, poleDir) {
    const S = this.modelPos('uarm' + side);
    const a = this.armLen.ua, b = this.armLen.fa;
    const D = T.clone().sub(S);
    let d = D.length();
    d = Math.min(d, (a + b) * 0.999);
    d = Math.max(d, Math.abs(a - b) * 1.01);
    const dir = D.clone().normalize();
    // elbow: angle at the shoulder from the law of cosines
    const cosA = (a * a + d * d - b * b) / (2 * a * d);
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    const pole = poleDir.clone().sub(dir.clone().multiplyScalar(dir.dot(poleDir))).normalize();
    const E = S.clone().add(dir.clone().multiplyScalar(cosA * a)).add(pole.clone().multiplyScalar(sinA * a));
    const W = S.clone().add(dir.clone().multiplyScalar(d));
    const bind = this.bind;
    const bindPole = [0, -1, 0];
    this.aim('uarm' + side, 'farm' + side, E.clone().sub(S), pole.clone().negate().add(new THREE.Vector3(0, -0.3, 0)), bindPole);
    this.aim('farm' + side, 'hand' + side, W.clone().sub(E), new THREE.Vector3(0, -1, 0), bindPole);
    void bind;
    return true;
  }
  // set the hand's model-space orientation from a basis (thumb, back, fingers)
  orientHand(side, X, Y, Z) {
    const fr = this.frames[side];
    // the frame asked for, made an exact right-handed basis like the bind
    // frames (fingers first, then the back of the hand); X follows
    const z = Z.clone().normalize();
    const y = Y.clone().addScaledVector(z, -Y.dot(z)).normalize();
    const x = y.clone().cross(z);
    void X;
    const F0 = new THREE.Matrix4().makeBasis(V(fr.X), V(fr.Y), V(fr.Z));
    const F1 = new THREE.Matrix4().makeBasis(x, y, z);
    const Q = new THREE.Quaternion().setFromRotationMatrix(F1.multiply(F0.transpose())).normalize();
    const b = this.bones[B['hand' + side]];
    b.quaternion.copy(this.modelQuat('farm' + side).normalize().invert().multiply(Q)).normalize();
  }
  // finger curl (radians per joint) and spread; thumb separately
  fingers(side, curl = [0, 0, 0, 0], thumb = 0, spread = 0) {
    const fr = this.frames[side];
    const ax = V(fr.X).multiplyScalar(side === 'L' ? 1 : 1);
    const sgn = 1;
    const names = ['index', 'middle', 'ring', 'pinky'];
    names.forEach((f, i) => {
      const c = curl[i] || 0;
      for (let k = 1; k <= 3; k++) {
        const b = this.bones[B[f + k + side]];
        _q.setFromAxisAngle(ax, c * sgn * (k === 1 ? 0.9 : k === 2 ? 1.15 : 0.8));
        b.quaternion.copy(_q);
        if (k === 1 && spread) { _q2.setFromAxisAngle(V(fr.Y), spread * (i - 1.5) * 0.18 * (side === 'L' ? -1 : 1)); b.quaternion.premultiply(_q2); }
      }
    });
    // the thumb folds across the palm
    const tax = V(fr.Z).multiplyScalar(side === 'L' ? -1 : 1).add(V(fr.X).multiplyScalar(-0.3)).normalize();
    for (let k = 1; k <= 3; k++) {
      const b = this.bones[B['thumb' + k + side]];
      b.quaternion.setFromAxisAngle(tax, thumb * (k === 1 ? 0.5 : 0.7));
    }
  }

  // A pinch: the thumb's joints turned (CCD) until its tip meets the index
  // fingertip, as finger and thumb close on something small. `gap` leaves
  // that much between them (the thing held). Call after fingers().
  thumbTo(side, gap = 0.006, iters = 10) {
    const tipOf = (f) => { const a = this.modelPos(f + '2' + side), b = this.modelPos(f + '3' + side); return b.addScaledVector(b.clone().sub(a), 0.9); };
    const idx = tipOf('index');
    // aim at the pad of the index tip, a little toward the palm side
    const pad = idx.clone().addScaledVector(this.modelPos('index3' + side).sub(this.modelPos('middle3' + side)).normalize(), -gap * 0.3);
    const I = new THREE.Quaternion();
    for (let it = 0; it < iters; it++) {
      for (const k of [3, 2, 1]) {
        const n = 'thumb' + k + side;
        const j = this.modelPos(n), e = tipOf('thumb');
        const v1 = e.sub(j), v2 = pad.clone().sub(j);
        if (v1.lengthSq() < 1e-10 || v2.lengthSq() < 1e-10) continue;
        const R = new THREE.Quaternion().setFromUnitVectors(v1.normalize(), v2.normalize());
        const ang = 2 * Math.acos(Math.min(1, Math.abs(R.w)));
        const lim = k === 1 ? 0.5 : 0.8;
        if (ang > lim) R.slerp(I, 1 - lim / ang);
        const b = this.bones[B[n]];
        const Qp = this.modelQuat(b.parent.name).normalize();
        b.quaternion.premultiply(Qp.clone().invert().multiply(R).multiply(Qp)).normalize();
      }
      if (tipOf('thumb').distanceTo(pad) < gap) break;
    }
  }

  // eyes look along a model-space direction (yaw, pitch in radians, head-relative)
  eyes(yaw, pitch) {
    for (const s of ['L', 'R']) {
      const b = this.bones[B['eye' + s]];
      b.quaternion.setFromEuler(new THREE.Euler(-pitch, yaw, 0, 'YXZ'));
    }
  }
  // each eye on its own (a dead stare does not converge)
  eyesEach(yL, pL, yR, pR) {
    this.bones[B.eyeL].quaternion.setFromEuler(new THREE.Euler(-pL, yL, 0, 'YXZ'));
    this.bones[B.eyeR].quaternion.setFromEuler(new THREE.Euler(-pR, yR, 0, 'YXZ'));
  }
  // 0 open .. 1 shut, per eye
  lids(l, r = l) {
    for (const [s, k] of [['L', l], ['R', r]]) {
      this.bones[B['lid' + s]].quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), k * 0.95);
      this.bones[B['lidLo' + s]].quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -k * 0.18);
    }
  }
  jaw(open) { this.bones[B.jaw].quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), open); }
  hideHead(h) { this.bones[B.head].scale.setScalar(h ? 0.0001 : 1); }
}
