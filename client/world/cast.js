// Cast: everyone in the room as sculpted, skinned 3D models. Chairs at the
// seats, the players sitting in them (posed every frame from the same
// animation state SeatingView keeps: gaze, blinks, fidgets, leans, peeks,
// emotes), the dead left where they were shot (limp, arms hanging, the head
// opened; see execution.js), the dealer standing behind the far rim (posed
// from DealerView: gestures, talk, stare, and the revolver when someone goes
// broke), and your own body in your chair (first person: the head is hidden,
// the camera sits in it).
import * as THREE from '../vendor/three/three.module.js';
import { CharacterModel } from './characterModel.js';
import { HandLife, seedOf } from './handLife.js';
import { geometryFrom, sculptMaterial, propMaterial } from './materials.js';
import { lathe, glow } from './geom.js';
import { TABLE, SLOT_ANG, DEALER_Z, seatFrame, tableSurfaceY } from './layout3d.js';
import { hashId } from './execution.js';
import { DOOR } from './bar.js';
import { getCharacter, DEALER_LOOK } from '../../shared/characters.js';
import { STATUS } from '../../shared/constants.js';
import { springS, springVec } from './spring.js';
import { throes } from './throes.js';

const OPP_Q = 1.3;      // the far seats are sculpted a little coarser
const DEALER_SCALE = 1.1, DEALER_LIFT = 0.17;

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const seg = (x, a, b) => clamp((x - a) / (b - a), 0, 1);
const _v = V(), _w = V();

// spring a vector toward a target (k stiffness, d damping)
// (substepped, so it holds on a long frame instead of snapping back and forth)
function springV(s, target, dt, k = 120, d = 18) {
  if (!s.v) { s.v = V(); s.p = target.clone(); }
  return springVec(s.p, s.v, target, dt, k, d);
}

// follow a target closely (a hand holding something that moves)
function pinV(s, target, dt) {
  if (!s.v) { s.v = V(); s.p = target.clone(); }
  s.p.lerp(target, Math.min(1, dt * 22));
  s.v.set(0, 0, 0);
  return s.p;
}

export class Cast {
  constructor(world, builder, { seating, dealerView, smoke }) {
    this.world = world;
    this.builder = builder;
    this.seating = seating;
    this.dealerView = dealerView;
    this.smoke = smoke;
    this.group = new THREE.Group();
    world.scene.add(this.group);
    this.models = new Map();   // key (playerId or 'dealer' / 'me') -> { model, id, look }
    this.pendingBuilds = new Set();
    this.chairs = new Map();   // slot key -> mesh
    this.time = 0;
    this.meModel = null;
    this.dealer = null;
    this.dealerFx = null;
    this.chairGeo = null; this.chairMat = null;
    this.exec = null;          // the Execution (set by Room3D)
    this.chamber = null;       // THE CHAMBER (set by Room3D)
    this.shells = null;        // THE SHELLS (set by Room3D)
    this.camEye = V(0, 1.27, 0.95);
    this._dealerState = { L: {}, R: {}, lean: 0 };
    this.ready = false;
    // the dealer first: he is there from the first frame of the menu
    this._ensureDealer();
    builder.prop('chair', 9).then((g) => { this.chairGeo = geometryFrom(g, { skinned: false }); this.chairMat = propMaterial(g); });
  }

  // warm the cache: every playable character, so seats fill instantly later
  prewarm(ids) { for (const id of ids) this.builder.character(id, getCharacter(id).look, OPP_Q, 1); }

  _ensureDealer() {
    if (this.dealer || this.pendingBuilds.has('dealer')) return;
    this.pendingBuilds.add('dealer');
    this.builder.character('dealer', DEALER_LOOK, 1, 10).then((built) => {
      const m = new CharacterModel(built);
      m.root.scale.setScalar(DEALER_SCALE);
      m.root.position.set(0, DEALER_LIFT, DEALER_Z);
      this._fade(m, 0);
      this.group.add(m.root);
      // red pinpoints behind his eyes, for when he stares
      const eg = [];
      for (const s of ['L', 'R']) {
        const e = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 8, 6), glow(0, 0, 0));
        e.position.set(0, 0, 0.011);
        m.bones[m.bones.findIndex((b) => b.name === 'eye' + s)].add(e);
        eg.push(e);
      }
      this.dealer = { model: m, presence: 0, eyes: eg };
    });
  }

  _fade(m, k) {
    const mats = [m.mesh.material, ...m.extra.map((e) => e.material)];
    for (const mat of mats) {
      if (!mat.userData.baseOpacity) mat.userData.baseOpacity = mat.opacity;
      mat.alphaHash = true;
      mat.opacity = mat.userData.baseOpacity * (k > 0.97 ? 1 : k);
    }
    m.root.visible = k > 0.01;
  }

  // ------------------------------------------------------------------ seats
  // the 3D frame of a slot key ('S3' for seat 3, ME for yours)
  seatOf(key) { return seatFrame(SLOT_ANG[key]); }
  // world position of a seated head (for anchors and pointing)
  headWorld(key, out = V()) {
    const f = this.seatOf(key);
    return out.set(f.x - f.nx * 0.03, 1.28, f.z - f.nz * 0.03);
  }

  // a chair per seat, put where the layout says this frame (the layout
  // changes with the seat count and with which chair is yours)
  _chair(key) {
    if (!this.chairGeo) return null;
    let c = this.chairs.get(key);
    if (!c) {
      c = new THREE.Mesh(this.chairGeo, this.chairMat);
      c.castShadow = true; c.receiveShadow = true;
      this.group.add(c);
      this.chairs.set(key, c);
    }
    const f = this.seatOf(key);
    c.position.set(f.x, 0, f.z); c.rotation.y = f.ry;
    return c;
  }

  _model(key, id, look, q, prio) {
    const cur = this.models.get(key);
    if (cur && cur.id === id) return cur;
    if (cur && cur.id !== id) { this.group.remove(cur.model.root); this.models.delete(key); }
    const tag = key + ':' + id;
    if (this.pendingBuilds.has(tag)) return null;
    this.pendingBuilds.add(tag);
    this.builder.character(id, look, q, prio).then((built) => {
      this.pendingBuilds.delete(tag);
      const m = new CharacterModel(built);
      this._fade(m, 0);
      this.group.add(m.root);
      const rec = { model: m, id, look, key, state: {}, presence: 0 };
      if (look.smokes) rec.cig = this._cigarette(m);
      // models are shared per key; a stale one (the seat changed hands) waits to be reused
      const old = this.models.get(key);
      if (old && old.id !== id) this.group.remove(old.model.root);
      this.models.set(key, rec);
    });
    return null;
  }

  // a lit cigarette held between the first two fingers of the left hand
  _cigarette(m) {
    const g = new THREE.Group();
    const paper = new THREE.Mesh(new THREE.CylinderGeometry(0.0038, 0.0038, 0.06, 8), new THREE.MeshStandardMaterial({ color: 0xe8e0d0, roughness: 0.8 }));
    paper.rotation.x = Math.PI / 2; paper.position.z = 0.02;
    const filter = new THREE.Mesh(new THREE.CylinderGeometry(0.0039, 0.0039, 0.016, 8), new THREE.MeshStandardMaterial({ color: 0xc08a4a, roughness: 0.7 }));
    filter.rotation.x = Math.PI / 2; filter.position.z = -0.016;
    const ember = new THREE.Mesh(new THREE.SphereGeometry(0.0042, 8, 6), glow(4, 0.8, 0.2));
    ember.position.z = 0.051; ember.scale.z = 0.6;
    const butt = new THREE.Object3D(); butt.position.z = -0.024;   // the end that goes to the lips
    g.add(paper, filter, ember, butt);
    const bone = m.bones.find((b) => b.name === 'index2L');
    bone.add(g);
    // laid across between index and middle, the butt on the palm side
    g.position.set(-0.008, -0.004, 0.0);
    g.rotation.set(0, -1.2, 0.1);
    return { g, ember, butt, base: g.rotation.clone(), nextDrag: 4 + Math.random() * 8, drag: -1, nextFlick: 2 + Math.random() * 5, flick: -1, tap: 0, exhale: 0 };
  }

  // the lips, in model space (x: toward the left corner; z: out in front of them)
  _mouth(m, x = 0, z = 0) {
    return V(x, 0.027, 0.106 + z).applyQuaternion(m.modelQuat('head')).add(m.modelPos('head'));
  }

  // Turn and move the smoking hand so the butt is at the corner of the
  // mouth and the cigarette points out and down past the cheek, weighted by
  // how far into the lift it is. Measured, not guessed: the cigarette's
  // real ends are read back and the wrist corrected a few times.
  _cigToLips(m, c, P, k, dt) {
    const hb = m.bones.find((b) => b.name === 'handL');
    const pole = V(0.7, -1, -0.4).normalize();
    // relative to the face: wherever the head is turned, out past the left cheek
    const hq = m.modelQuat('head');
    const want = V(0.45, -0.3, 1).normalize().applyQuaternion(hq);
    const I = new THREE.Quaternion();
    for (let i = 0; i < 4; i++) {
      const butt = this._toModel(m, c.butt.getWorldPosition(V()));
      const tip = this._toModel(m, c.ember.getWorldPosition(V()));
      const axis = tip.sub(butt).normalize();
      const R = new THREE.Quaternion().setFromUnitVectors(axis, want);
      const kr = ease(Math.min(1, k * 2.2));   // the wrist turns early, before the hand is near the face
      R.slerp(I, 1 - kr);
      const Qp = m.modelQuat(hb.parent.name).normalize();
      hb.quaternion.premultiply(Qp.clone().invert().multiply(R).multiply(Qp)).normalize();
      // then roll about the cigarette: the wrist below it, the fingers
      // rising past the cheek and out to the side, clear of the face
      const ax = want.clone();
      const fd = m.modelPos('middle1L').sub(m.modelPos('handL'));
      const up = V(0.55, 1, -0.15).applyQuaternion(hq);
      fd.addScaledVector(ax, -fd.dot(ax)); up.addScaledVector(ax, -up.dot(ax));
      if (fd.lengthSq() > 1e-8) {
        fd.normalize(); up.normalize();
        const ang = Math.atan2(fd.clone().cross(up).dot(ax), fd.dot(up)) * kr;
        const R2 = new THREE.Quaternion().setFromAxisAngle(ax, ang);
        const Qp2 = m.modelQuat(hb.parent.name).normalize();
        hb.quaternion.premultiply(Qp2.clone().invert().multiply(R2).multiply(Qp2)).normalize();
      }
      const mouth = this._mouth(m, 0.018);
      const b2 = this._toModel(m, c.butt.getWorldPosition(V()));
      const q = hb.quaternion.clone();
      P.addScaledVector(mouth.sub(b2), ease(k));
      m.reach('L', P, pole);
      hb.quaternion.copy(q);
    }
  }

  // ------------------------------------------------------------------ frame
  update(dt, t, fx) {
    this.time = t;
    const S = this.seating;
    const used = new Set();
    // a chair at every seat of this table (yours is one of them)
    const keys = Object.keys(SLOT_ANG).filter((k) => k !== 'ME');
    for (const k of keys) { const c = this._chair(k); if (c) c.visible = true; }
    for (const [k, c] of this.chairs) if (!keys.includes(k)) c.visible = false;

    // opponents
    for (const s of S.slots) {
      const occupant = s.player ? { p: s.player, a: s.anim } : (s.leaving ? { p: s.leaving.player, a: s.leaving.anim } : null);
      if (!occupant) continue;
      const ch = getCharacter(occupant.p.characterId);
      const key = 'p:' + occupant.p.id;
      const rec = this._model(key, ch.id, ch.look, OPP_Q, 5);
      if (!rec) continue;
      used.add(key);
      rec.pid = occupant.p.id;
      const ex = this.exec && s.player ? this.exec.stateOf(occupant.p, s.key) : null;
      if (ex && ex.dead) { this._placeAt(rec.model, s.key); this._fade(rec.model, clamp(occupant.a.presence, 0, 1)); this._poseCorpse(rec, s.key, ex.d, dt, occupant.p.id); continue; }
      // THE CHAMBER: hit and coming back, or holding the gun
      const CH = this.chamber && this.chamber.on ? this.chamber : null;
      if (CH && s.player && CH.rig.isVictim(occupant.p.id)) {
        this._placeAt(rec.model, s.key); this._fade(rec.model, clamp(occupant.a.presence, 0, 1));
        CH.rig.poseVictim(rec, s.key, occupant.p.id, dt, t, false);
        continue;
      }
      this._poseSeated(rec, s, occupant.a, dt, t, fx, ex && ex.pending ? ex : null);
      if (CH && s.player) CH.rig.poseArms(rec, s.key, occupant.p.id, dt, t, false);
    }
    // you
    const me = S.me;
    const meSeated = !!(me && me.seat != null);
    if (me) {
      const ch = getCharacter(me.characterId);
      const rec = this._model('me', ch.id, ch.look, 1, 8);
      if (rec) {
        used.add('me');
        this.meModel = rec;
        const ex = this.exec ? this.exec.stateOf(me, 'ME') : null;
        // shot: you stay in your chair as you fell (the cameras see you there)
        const vis = meSeated;
        rec.presence = vis ? 1 : 0;
        this._fade(rec.model, vis ? 1 : 0);
        if (meSeated) this._placeAt(rec.model, 'ME');
        rec.dead = !!(ex && ex.dead && meSeated);
        rec.pid = me.id;
        if (rec.dead) this._poseCorpse(rec, 'ME', ex.d, dt, me.id);
        // hit in THE CHAMBER: your body slumps and comes back (the camera rides the head)
        rec.victim = !rec.dead && meSeated && !!(this.chamber && this.chamber.on && this.chamber.rig.isVictim(me.id));
      }
    } else this.meModel = null;
    for (const [k, rec] of this.models) if (!used.has(k)) { this._fade(rec.model, 0); rec.presence = 0; }

    this._poseDealer(dt, t, fx);
  }

  _placeAt(m, key) {
    const f = this.seatOf(key);
    m.root.position.set(f.x, 0, f.z);
    m.root.rotation.y = f.ry;
    m.root.updateMatrixWorld(true);
  }

  _toModel(m, p) { m.root.updateMatrixWorld(true); return m.root.worldToLocal(p.clone()); }
  _dirToModel(m, d) { return d.clone().applyQuaternion(m.root.quaternion.clone().invert()); }

  // ------------------------------------------------------------------ seated
  _poseSeated(rec, slot, a, dt, t, fx, doomed = null) {
    const m = rec.model, S = this.seating;
    this._placeAt(m, slot.key);
    const pres = clamp(a.presence, 0, 1);
    const o = S._opts(slot, a);
    const st = rec.state;
    this._fade(m, pres);
    if (pres <= 0.01) return;
    if (rec.wasDead) { rec.wasDead = false; st.L = {}; st.R = {}; }
    // the gun is coming for them: they shrink back from it, eyes on it
    const fear = doomed ? ease(Math.min(1, doomed.t / 0.8)) : 0;
    if (fear) { o.lean = (o.lean || 0) * (1 - fear) - 0.45 * fear; o.blinkK = 0; o.twitch = 0; }

    m.reset();
    const ph = a.phase || 0;
    const breath = Math.sin(t * 1.5 + ph);
    // posture: lean in, breathe, laugh
    const lean = o.lean || 0;
    // a slow weight shift in the chair, never quite still
    const sway = Math.sin(t * 0.23 + ph * 1.7) * 0.6 + Math.sin(t * 0.61 + ph) * 0.4;
    m.rot('spine', 0.04 + lean * 0.12 + breath * 0.008, sway * 0.025, sway * 0.018);
    m.rot('chest', 0.03 + lean * 0.1 + breath * 0.012, 0, 0);
    const shDY = -(o.shoulderDY || 0) * 0.06; // up is +
    m.rot('clavL', 0, 0, shDY + breath * 0.01);
    m.rot('clavR', 0, 0, -shDY - breath * 0.01);

    // where they look (3D): the dealer, a habit glance, a glare at you, their card
    const head = m.modelPos('head');
    let target;
    const dealerHead = V(0, 1.68, DEALER_Z + 0.1);
    if (a.emote && a.emote.kind === 'glare') target = this.camEye.clone();
    const act = this.table ? this.table.action(slot.seat) : null;
    const chLook = this.chamber && this.chamber.on && rec.pid ? this.chamber.rig.lookFor(rec.pid) : null;
    if (act) target = act.look.clone();
    else if (chLook) target = chLook;
    else if (fear) target = this.exec.gun.position.clone();
    else if (a.peekT != null) { const rp = this.table && this.table.restPose(slot.seat, 0, 1); target = rp ? V(rp.x, TABLE.top, rp.z) : dealerHead; }
    else target = dealerHead;
    const tm = this._toModel(m, target).sub(head);
    let yaw = Math.atan2(tm.x, tm.z), pitch = Math.atan2(tm.y, Math.hypot(tm.x, tm.z));
    if (a.fidget && a.fidget.kind === 'look' && !S.lookAt) yaw += a.fidget.dir * 0.7;
    yaw = clamp(yaw, -1.25, 1.25); pitch = clamp(pitch, -0.7, 0.5);
    // the head follows the eyes on a damped spring
    st.h ||= { yaw, pitch, vy: 0, vp: 0 };
    const h = st.h;
    const hs = h._s || (h._s = { x: 0, v: 0 });
    hs.x = h.yaw; hs.v = h.vy; springS(hs, yaw, dt, 30, 9); h.yaw = hs.x; h.vy = hs.v;
    hs.x = h.pitch; hs.v = h.vp; springS(hs, pitch, dt, 30, 9); h.pitch = hs.x; h.vp = hs.v;
    const shake = (o.turn - clamp(a.turn, -1, 1)) * 0.45; // the head-shake emote
    const nod = (o.headDY || 0) * 0.08;
    const hy = h.yaw + shake + (o.headDX || 0) * 0.05;
    const hp = h.pitch - nod - lean * 0.12;
    m.rot('chest', 0, hy * 0.15, 0);
    m.rot('neck', -hp * 0.4, hy * 0.35, (o.tilt || 0) * 0.5);
    m.rot('head', -hp * 0.6, hy * 0.5, (o.tilt || 0) * 0.9);
    // eyes: the rest of the way, plus the saccades
    const g = o.gaze || { x: 0, y: 0 };
    const ey = clamp((yaw - h.yaw) * 0.9 + (a.gazeTarget?.x || 0) * 0.25, -0.5, 0.5);
    const ep = clamp((pitch - h.pitch) * 0.9 - (g.y || 0) * 0.12 + (a.peekT != null ? -0.2 : 0), -0.4, 0.35);
    m.eyes(ey, ep);
    const blink = clamp(o.blinkK || 0, 0, 1);
    m.lids(clamp(blink + (o.twitch || 0), 0, 1), blink);
    m.jaw((o.mouth || 0) * 0.28 + Math.max(0, breath) * 0.01);

    // hands: rest on the felt where they were sculpted, then move with intent
    const bL = V(...m.bind.handL), bR = V(...m.bind.handR);
    const fwd = V(0, 0, 1);
    const spread = (o.handSpread || 0) / 4;
    const tL = bL.clone().addScaledVector(fwd, lean * 0.08).add(V(spread * 0.08, spread * 0.05, -spread * 0.04));
    let tR = bR.clone().addScaledVector(fwd, lean * 0.08).add(V(-spread * 0.08, spread * 0.05, -spread * 0.04));
    let curlR = [0.15, 0.2, 0.22, 0.25], thumbR = 0.1, curlL = [0.15, 0.2, 0.22, 0.25], thumbL = 0.1;
    // resting hands drift a little on the felt (a slide, a settle)
    const drift = (k) => Math.sin(t * (0.31 + k * 0.07) + ph * (2 + k)) * 0.006;
    tL.add(V(drift(1), 0, drift(2))); tR.add(V(drift(3), 0, drift(4)));
    if (o.tap && !o.knock) {
      curlR = [0, 1, 2, 3].map((i) => 0.15 + Math.max(0, Math.sin(t * 13 - i * 0.9)) * 0.45);
      tR.y += 0.008;
    }
    if (o.knock) { tR.y += o.knock * 0.014; tR.z -= 0.03; curlR = [1.4, 1.5, 1.5, 1.4]; thumbR = 0.9; }
    const bjg = o.bj && !act ? this.bjGesture(m, slot.seat, o.bj, tR) : null;
    if (bjg) { tR = bjg.target; curlR = bjg.curl; thumbR = bjg.thumb; }
    // working a card on the felt (peek, flip): the table says where the hand goes
    if (act) {
      const h = this.cardHand(m, act, tR);
      tR = h.target; curlR = h.curl; thumbR = h.thumb;
    }
    // smokers: the cigarette rides between the first two fingers; now and
    // then it goes to the lips for a draw (the hand turns, the filter meets
    // the mouth, the ember flares, the chest fills), the smoke comes out
    // after; between draws the thumb taps the ash off
    let cigLift = 0, cigDraw = 0;
    if (rec.cig) {
      const c = rec.cig;
      c.nextDrag -= dt; c.nextFlick -= dt;
      if (c.drag < 0 && c.flick < 0 && c.nextDrag <= 0 && !fear) c.drag = 0;
      if (c.drag < 0 && c.flick < 0 && c.nextFlick <= 0) c.flick = 0;
      let ember = 3 + Math.sin(t * 2 + ph) * 0.8;
      if (c.drag >= 0) {
        c.drag += dt;
        const d = c.drag;
        cigLift = ease(seg(d, 0, 0.95)) * (1 - ease(seg(d, 2.15, 3.3)));
        cigDraw = Math.sin(seg(d, 0.95, 2.0) * Math.PI);
        ember += cigDraw * 7;
        if (d > 2.05 && d < 2.1 + dt) c.exhale = 1.7;
        if (d > 3.4) { c.drag = -1; c.nextDrag = 8 + Math.random() * 11; c.nextFlick = 2.5 + Math.random() * 3; }
        // the wrist sits out from the mouth and a little below it
        tL.lerp(this._mouth(m, 0.02).add(V(0.06, -0.06, 0.05)), cigLift);
      } else if (c.flick >= 0) {
        // the hand comes up off the felt a little, the thumb taps the filter
        c.flick += dt;
        const k = seg(c.flick, 0, 1.1);
        const env = Math.sin(k * Math.PI);
        tL.y += 0.03 * env; tL.z += 0.02 * env;
        const tap = Math.max(0, Math.sin(seg(c.flick, 0.25, 0.85) * Math.PI * 6));
        c.tap = tap * env;
        c.g.rotation.x = c.base.x - tap * 0.12 * env;
        if (c.flick > 1.1) { c.flick = -1; c.tap = 0; c.g.rotation.x = c.base.x; c.nextFlick = 6 + Math.random() * 9; }
      }
      c.ember.material.color.setRGB(ember, 0.7 + (ember - 3) * 0.18, 0.2);
      // the V grip: index and middle long, ring and pinky tucked; they open a little at the lips
      curlL = [0.18, 0.26, 1.05, 1.25].map((v, i) => v + ([-0.07, -0.09, -0.2, -0.2][i]) * cigLift);
      thumbL = 0.32 - 0.15 * cigLift + (c.tap || 0) * 0.75;
    }
    if (fear) {
      // hands come up off the felt a little, shaking
      const sh = (k) => (Math.sin(t * 37 + k) + Math.sin(t * 23 + k * 2)) * 0.004 * fear;
      tL.add(V(sh(1), 0.035 * fear + sh(2), -0.06 * fear)); tR.add(V(sh(3), 0.035 * fear + sh(4), -0.06 * fear));
      curlR = [0.5, 0.6, 0.7, 0.8].map((c) => c * fear + 0.15 * (1 - fear));
      if (!rec.cig) curlL = curlR;
    }
    if (cigDraw > 0.01) {
      m.rot('chest', -0.035 * cigDraw, 0, 0);
      m.rot('clavL', 0, 0, 0.03 * cigDraw); m.rot('clavR', 0, 0, -0.03 * cigDraw);
      m.lids(clamp(blink + 0.4 * cigDraw, 0, 1), clamp(blink + 0.4 * cigDraw, 0, 1));
      m.jaw(0.02);
    }
    if (rec.cig && rec.cig.exhale > 0) {
      // the smoke comes out: the head lifts a little, the mouth parts
      const c = rec.cig;
      c.exhale -= dt;
      const e = Math.sin(clamp(c.exhale / 1.7, 0, 1) * Math.PI);
      m.rot('head', -0.12 * e, 0, 0);
      m.jaw(0.07 * e + 0.01);
      if (pres > 0.8 && Math.random() < dt * 14 * e) {
        const mp = m.root.localToWorld(this._mouth(m, 0, 0.025 + Math.random() * 0.03));
        this.smoke.emit(mp, 0.35);
      }
    }
    st.L ||= {}; st.R ||= {};
    const pL = cigLift > 0.01 ? pinV(st.L, tL, dt) : springV(st.L, tL, dt, 160, 22), pR = (act && act.w > 0.98) || (bjg && bjg.w > 0.9) ? pinV(st.R, tR, dt) : springV(st.R, tR, dt, 160, 22);
    m.reach('L', pL, V(0.7, -1, -0.4).normalize());
    m.reach('R', pR, V(-0.7, -1, -0.4).normalize());
    if (spread > 0.05) { m.rot('handL', 0, 0, -spread * 1.2); m.rot('handR', 0, 0, spread * 1.2); }
    // the fingers travel to every pose (springs), and live while free
    const HL = (rec.hl ||= { L: new HandLife(seedOf(rec.pid || rec.key, 'L')), R: new HandLife(seedOf(rec.pid || rec.key, 'R')) });
    const nervy = Math.max(fear, this.chamber && this.chamber.on ? 0.3 : 0);
    const busyR = !!(act || bjg || o.knock || o.tap);
    const fl = HL.L.step(dt, t, curlL, thumbL, rec.cig ? 0.25 : 0.2, { idle: rec.cig ? 0 : 1 - fear, tension: nervy, snap: pres < 0.05 });
    m.fingers('L', fl.curl, fl.thumb, fl.spread);
    if (bjg) m.rot('handR', bjg.pitch, 0, bjg.roll);
    const fr = HL.R.step(dt, t, curlR, thumbR, bjg ? 0.05 : 0.2, { idle: busyR ? 0 : 1 - fear, tension: nervy, snap: pres < 0.05, k: busyR ? 1.7 : 1 });
    m.fingers('R', fr.curl, fr.thumb, fr.spread);
    // a free hand's habit moves the wrist a little too
    for (const [side, f] of [['L', fl], ['R', fr]]) {
      const fd = f.fidget;
      if (!fd || !fd.env) continue;
      const w = fd.kind === 'tap' ? -0.12 : fd.kind === 'stretch' ? -0.18 : fd.kind === 'clench' ? 0.1 : 0;
      if (w) m.rot('hand' + side, w * fd.env, 0, 0);
    }
    // the draw: the hand turned so the filter is at the lips and the
    // cigarette points out past the cheek
    if (rec.cig && cigLift > 0.01) this._cigToLips(m, rec.cig, pL.clone(), cigLift, dt);
    // smoke from the cigarette tip
    if (rec.cig && pres > 0.8) {
      rec.cig.ember.getWorldPosition(_w);
      if (Math.random() < dt * 9) this.smoke.emit(_w, 0.8);
    }
  }

  // Blackjack's hand signals, the same for everyone at the table (you
  // included): HIT taps the felt twice just behind the cards with the index
  // finger; STAND waves a flat hand, palm down, over them. Returns the right
  // hand's target (model space), its fingers, and how far into the gesture
  // it is (pinned past 0.9 so the taps are crisp), or null.
  bjGesture(m, seat, g, rest) {
    if (g && g.kind === 'shpoint') return this.shellPoint(m, seat, g, rest);
    const house = this.table && this.table.house;
    const sp = house && house.gestureSpot(seat);
    if (!sp || !g) return null;
    const k = Math.min(1, g.t / (g.dur || 1.5));
    const w = ease(Math.min(1, k / 0.22)) * ease(Math.min(1, (1 - k) / 0.2));
    const top = TABLE.top;
    let world, curl, thumb, pitch = 0, roll = 0;
    if (g.kind === 'bjhit') {
      // two taps in the middle of the gesture
      const tk = Math.min(1, Math.max(0, (k - 0.25) / 0.5));
      const tap = tk > 0 && tk < 1 ? Math.max(0, Math.sin(tk * Math.PI * 4)) : 0;
      const back = 0.075;   // a little toward the owner from the first card's middle
      world = V(sp.x + sp.tx * back, top + 0.055 - tap * 0.032, sp.z + sp.tz * back);
      curl = [0.05, 1.35, 1.45, 1.4]; thumb = 0.85; pitch = 0.5 * w;
    } else {
      // two sweeps across, flat and low over the cards
      const sk = Math.min(1, Math.max(0, (k - 0.18) / 0.64));
      const sweep = Math.sin(sk * Math.PI * 4) * 0.075 * Math.sin(sk * Math.PI);
      const over = 0.01;
      world = V(sp.x + sp.tx * over + sp.rx * sweep, top + 0.075, sp.z + sp.tz * over + sp.rz * sweep);
      curl = [0.02, 0.02, 0.03, 0.04]; thumb = 0.15; roll = Math.sin(sk * Math.PI * 4) * 0.25 * w;
    }
    const at = this._toModel(m, world);
    const target = rest.clone().lerp(at, w);
    target.y += Math.sin(w * Math.PI) * 0.02;
    const mix = (a, b) => a.map((v, i) => v + (b[i] - v) * w);
    return { target, curl: mix([0.15, 0.2, 0.22, 0.25], curl), thumb: 0.1 + (thumb - 0.1) * w, w, pitch, roll };
  }

  // THE SHELLS: the arm out over the felt toward the cup your money is on,
  // the index finger along it (held a moment, then back). The same for
  // everyone, you included.
  shellPoint(m, seat, g, rest) {
    const house = this.table && this.table.house;
    const sp = house && house.shellPointSpot(seat);
    if (!sp) return null;
    const k = Math.min(1, g.t / (g.dur || 1.9));
    const w = ease(Math.min(1, k / 0.25)) * ease(Math.min(1, (1 - k) / 0.22));
    const top = TABLE.top;
    // from the seat's place on the felt a third of the way to the cup, raised
    const dx = sp.cx - sp.x, dz = sp.cz - sp.z, d = Math.hypot(dx, dz) || 1;
    const reach = Math.min(0.32, d * 0.36);
    const jab = Math.sin(Math.min(1, Math.max(0, (k - 0.3) / 0.25)) * Math.PI) * 0.025;
    const world = V(sp.x + (dx / d) * (reach + jab), top + 0.13, sp.z + (dz / d) * (reach + jab));
    const at = this._toModel(m, world);
    const target = rest.clone().lerp(at, w);
    const mix = (a, b) => a.map((v, i) => v + (b[i] - v) * w);
    // the finger tips down toward the cup a little
    return { target, curl: mix([0.15, 0.2, 0.22, 0.25], [0, 1.5, 1.6, 1.6]), thumb: 0.1 + 0.6 * w, w, pitch: 0.28 * w, roll: 0 };
  }

  // The hand that works a card: from where it rests (model space) toward the
  // wrist point the table gives, arcing up off the felt on the way, the
  // fingers set for the move. Shared by everyone at the table, you included.
  cardHand(m, act, rest) {
    const w = ease(act.w);
    const at = this._toModel(m, act.wrist);
    const target = rest.clone().lerp(at, w);
    target.y += Math.sin(w * Math.PI) * 0.035;
    const k = w;
    const lerpA = (a, b) => a.map((v, i) => v + (b[i] - v) * k);
    return { target, curl: lerpA([0.15, 0.2, 0.22, 0.25], act.curl), thumb: 0.1 + (act.thumb - 0.1) * k, w };
  }

  // ------------------------------------------------------------------ the dead
  // Shot: the head snaps away from the bullet, everything goes slack. They
  // sag in the chair, the head rolled back and over to one side, jaw open,
  // and the arms drop off the table to hang at their sides (lifted clear of
  // the rail on the way, never through it, and clear of the chair's seat).
  // Then the death itself, on top of that (throes.js): a stiff, shaking
  // second, clonic jerks that slow and stop, three dragging breaths, fingers
  // twitching on their own, the heels drumming, and at last the breath going
  // out and the body sliding down into the chair with its eyes half open and
  // not looking the same way. The wound opens on this model.
  _poseCorpse(rec, key, d, dt, id) {
    const m = rec.model, st = rec.state;
    if (!rec.wasDead) { rec.wasDead = true; }
    // the chamber's damage goes on first, the killing wound over it
    if (this.chamber) this.chamber.wearDamage(m, id);
    if (this.exec) this.exec.wound(d, m, d.seed || hashId(id));
    m.reset();
    const age = d.age, s = d.side, u = d.uModel;
    const settled = age === Infinity;
    const T = throes(age, d.seed || hashId(id), !!d.noWound);
    // the blow (peaks ~40 ms after the shot) and the slump (a soft settle)
    const imp = settled ? 0 : (age / 0.04) * Math.exp(1 - age / 0.04);
    const sl = settled ? 1 : clamp(1 - Math.exp(-age / 0.3) * (Math.cos(age * 7) + 0.5 * Math.sin(age * 7)), 0, 1.08);
    const back = clamp(-u.z, -1, 1), lat = clamp(u.x, -1, 1);
    const sd = T.slide;
    m.rot('spine', -0.05 * sl - 0.22 * imp * back + T.spine[0], 0, -s * 0.07 * sl - 0.12 * imp * lat + s * 0.03 * sd + T.spine[2]);
    m.rot('chest', -0.04 * sl - 0.12 * imp * back + T.chest[0], s * 0.1 * sl + T.chest[1], -s * 0.06 * sl);
    m.rot('clavL', 0, 0, -0.06 * sl + T.clav); m.rot('clavR', 0, 0, 0.06 * sl - T.clav);
    m.rot('neck', -0.28 * sl - 0.55 * imp * back + T.neck[0], s * 0.18 * sl, -s * 0.34 * sl - 0.5 * imp * lat - s * 0.08 * sd + T.neck[2]);
    m.rot('head', -0.42 * sl - 0.75 * imp * back + T.head[0], s * 0.24 * sl + T.head[1], -s * 0.3 * sl - 0.6 * imp * lat - s * 0.06 * sd + T.head[2]);
    // the legs: the heels drumming, then sliding forward
    m.rot('thighL', T.legs[0], 0, 0); m.rot('shinL', T.legs[1], 0, 0);
    m.rot('thighR', T.legs[2], 0, 0); m.rot('shinR', T.legs[3], 0, 0);
    m.jaw(clamp(0.05 + 0.3 * sl + 0.15 * imp + T.jaw, 0, 0.62));
    const E = T.eyes, ey = s * 0.18 * sl, ep = 0.34 * sl;
    m.eyesEach(ey * (1 - E.k * 0.5) + E.yL, ep * (1 - E.k * 0.5) + E.pL, ey * (1 - E.k * 0.5) + E.yR, ep * (1 - E.k * 0.5) + E.pR);
    m.lids(clamp(0.32 * sl + T.lidL, 0, 0.92), clamp(0.48 * sl + T.lidR, 0, 0.92));
    // the arms
    st.L ||= {}; st.R ||= {};
    for (const side of ['L', 'R']) {
      const sx = side === 'L' ? 1 : -1;
      const sh = m.modelPos('uarm' + side);
      const rest = V(...m.bind['hand' + side]);
      const over = V(sx * 0.25, 0.99, 0.05);                 // up and back over the rail
      const hang = V(sh.x + sx * 0.2, 0.57 - 0.03 * sd, sh.z + 0.05 + 0.02 * sd);  // down beside the seat
      let P;
      if (settled || age > 0.75) P = hang.clone();
      else if (age < 0.1) P = rest.clone().add(V(0, 0.1 * (age / 0.1), 0.02));
      else if (age < 0.42) P = over.clone();
      else P = hang.clone();
      // stiff and jerking while it convulses
      const hj = T.hand[side];
      P.x += sx * hj[0]; P.y += hj[1]; P.z += hj[2];
      const sp = st[side];
      if (settled || !sp.p) { sp.p = P.clone(); sp.v = V(); }
      else springV(sp, P, dt, 70 + 160 * T.tonic, 8.5 + 6 * T.tonic);
      const pole = V(sx * 1, -0.3, -0.7).normalize();
      m.reach(side, sp.p, pole);
      const hk = settled ? 1 : clamp((age - 0.45) / 0.5, 0, 1);
      if (hk > 0) {
        const b = m.bones.find((x) => x.name === 'hand' + side);
        const q0 = b.quaternion.clone();
        const Y = V(sx, 0, 0.12).normalize(), Z = V(sx * 0.12, -1, 0.12).normalize();
        const X = Y.clone().cross(Z).normalize();
        m.orientHand(side, X, Y, Z);
        b.quaternion.copy(q0.slerp(b.quaternion.clone(), ease(hk)));
        // the wrist flexed hard while stiff, flicking with the jerks
        m.rot('hand' + side, 0.5 * T.tonic + 0.25 * T.J, 0, 0);
      }
      // the fingers: the blow flings them open, then limp, clawed while it
      // convulses, then each twitching on its own
      const F = T.fingers[side];
      const open = age < 0.12 && !settled;
      const limp = open ? [-0.15, -0.1, -0.05, 0] : [0.32, 0.42, 0.52, 0.62];
      m.fingers(side, limp.map((c, i) => clamp(c + F.curl[i], -0.3, 1.5)), (open ? -0.2 : 0.3) + F.thumb, Math.max(-0.5, (open ? 1 : 0.15) + F.spread));
      this._corpseClear(m, side, sp.p, pole);
    }
  }

  // Keep a limp arm out of the table's rail and felt, and out of the seat of
  // its own chair: anything inside is lifted (table) or pushed out (chair).
  _corpseClear(m, side, P, pole) {
    const sx = side === 'L' ? 1 : -1;
    const pts = () => {
      const out = [m.modelPos('hand' + side), m.modelPos('farm' + side).lerp(m.modelPos('hand' + side), 0.6)];
      for (const f of ['thumb', 'index', 'middle', 'ring', 'pinky']) {
        const j2 = m.modelPos(f + '2' + side), j3 = m.modelPos(f + '3' + side);
        out.push(j3, j3.clone().addScaledVector(j3.clone().sub(j2), 0.9));
      }
      return out;
    };
    for (let i = 0; i < 4; i++) {
      let lift = 0, push = 0;
      for (const p of pts()) {
        const w = m.root.localToWorld(p.clone());
        const sy = tableSurfaceY(w.x, w.z);
        if (sy !== -Infinity) lift = Math.max(lift, sy + 0.02 - w.y);
        // the chair's seat (it stands where the model does): |x| < 0.31 below 0.5
        if (p.y < 0.5 && p.y > 0.3 && Math.abs(p.z) < 0.3) push = Math.max(push, 0.315 - Math.abs(p.x));
        // the thigh of the same side
        if (p.y < 0.64 && p.y > 0.42 && p.z > 0 && p.z < 0.5) push = Math.max(push, 0.2 - Math.abs(p.x));
      }
      if (lift <= 0.0005 && push <= 0.0005) return;
      P.y += Math.max(0, lift); P.x += sx * Math.max(0, push);
      m.reach(side, P, pole);
    }
  }

  // ------------------------------------------------------------------ dealer
  _poseDealer(dt, t, fx) {
    const D = this.dealer;
    if (!D) return;
    const dv = this.dealerView, a = dv.a, m = D.model;
    D.presence += ((dv.presence ?? 1) - D.presence) * Math.min(1, dt * 1.5);
    this._fade(m, D.presence);
    if (D.presence < 0.01) return;
    m.reset();
    // half standing, half leaning on a stool behind him: legs down and back
    m.rot('thighL', 1.15, 0, 0); m.rot('thighR', 1.15, 0, 0);
    m.rot('shinL', -1.0, 0, 0); m.rot('shinR', -1.0, 0, 0);
    const g = dv.time < dv.gestureUntil ? dv.gestureName : 'idle';
    const age = dv.time - (dv.gestureAt || 0);
    const st = this._dealerState;
    const cf = { L: null, R: null };   // a hand frame a gesture insists on
    const tips = [];                   // fingertips a gesture puts somewhere exact
    const tableY = (TABLE.top - DEALER_LIFT) / DEALER_SCALE + 0.025;
    const rimZ = (-(TABLE.rz + TABLE.rail) - DEALER_Z) / DEALER_SCALE;
    const breath = a.breath || 0;
    let lean = a.lean * 0.3 + 0.2;
    // hands: model space; side R is world -x (screen left), L is world +x
    // forearms over the padded rail, hands down on the felt just inside it,
    // wide of the shoulders, elbows bent out (the surface pass below keeps
    // every finger above the leather and the cloth)
    const dd = (k) => Math.sin(t * (0.27 + k * 0.05) + k * 1.9) * 0.008;   // his resting hands creep a little
    let L = V(0.27 + dd(1), tableY + 0.03, rimZ + 0.2 + dd(2)), R = V(-0.23 + dd(3), tableY + 0.03, rimZ + 0.2 + dd(4)); // the right a little in: the revolver stands just outside it
    // THE SHELLS: the mat and its cups are where his hands would lie, so
    // they rest wide of it, nearer the rail, either side of the leather
    const shOn = !!(this.shells && this.shells.on);
    if (shOn) { L.set(0.335 + dd(1), tableY + 0.03, rimZ + 0.12 + dd(2)); R.set(-0.335 + dd(3), tableY + 0.03, rimZ + 0.12 + dd(4)); }
    this._restM = { L: L.clone(), R: R.clone() };
    let poseL = 'rest', poseR = 'rest';
    const toM = (p) => this._toModel(m, p);
    const shoulder = (side) => m.modelPos('uarm' + side);
    switch (g) {
      case 'present': L = V(0.5, 0.95, 0.32); R = V(-0.5, 0.95, 0.32); poseL = poseR = 'open'; break;
      case 'point': {
        // at their chest, not their eyes: the arm comes forward, not up
        const tgt = dv.target && dv.target.world ? V(...dv.target.world).add(V(0, -0.3, 0)) : V(0.8, 0.95, 0.8);
        const tl = toM(tgt);
        const side = tl.x >= 0 ? 'L' : 'R';
        const S0 = shoulder(side);
        const dir = tl.clone().sub(S0).normalize();
        const H = S0.clone().addScaledVector(dir, (m.armLen.ua + m.armLen.fa) * 0.88);
        if (side === 'L') { L = H; poseL = 'point'; } else { R = H; poseR = 'point'; }
        break;
      }
      case 'reach': R = V(-0.05, tableY + 0.05, rimZ + 0.55); poseR = 'flat'; lean += 0.3; break;
      case 'tap': R = V(-0.1, tableY + 0.005 + Math.abs(Math.sin(t * 9)) * 0.035, rimZ + 0.3); poseR = 'point'; break;
      case 'door': {
        const tl = toM(V(DOOR.x, 1.2, -3));
        const S0 = shoulder('R');
        R = S0.clone().addScaledVector(tl.sub(S0).normalize(), (m.armLen.ua + m.armLen.fa) * 0.95); poseR = 'point';
        break;
      }
      case 'lean': L = V(0.34, tableY + 0.02, rimZ + 0.26); R = V(-0.34, tableY + 0.02, rimZ + 0.26); lean += 0.35; break;
      case 'crawl': {
        // his fingers walk out across the felt toward whoever he means
        const tw = dv.target && dv.target.world ? toM(V(...dv.target.world)) : V(0, 0, 1);
        const d = V(tw.x, 0, Math.max(0.3, tw.z)).normalize(), k = ease(age / 2.6);
        R = V(-0.12 + d.x * 0.42 * k, tableY + 0.035 + Math.max(0, Math.sin(t * 7)) * 0.014, rimZ + 0.22 + d.z * 0.42 * k);
        poseR = 'crawl'; lean += 0.2 * k; break;
      }
      case 'caress':
        // stroking the felt, slowly, like the back of an animal
        R = V(-0.12 + Math.sin(t * 1.2) * 0.11, tableY + 0.025 + Math.max(0, Math.cos(t * 1.2)) * 0.01, rimZ + 0.33 + Math.cos(t * 1.2) * 0.04);
        poseR = 'caress'; break;
      default: {
        // idle: fingers drumming now and then
        if (Math.sin(t * 0.5) > 0.6) poseR = 'drum';
      }
    }
    // (and nothing he does idly with his right goes over the cups)
    if (shOn && poseR !== 'rest' && poseR !== 'point' && poseR !== 'open') R.x = Math.min(R.x, -0.33);
    // dealing: the right hand goes out toward the chair the card flies to,
    // flicking it off the top of the deck in the left
    // dealing: between two cards the hands stay where they work (the deck
    // held, the other hand ready) rather than dropping to the felt each time
    let deal = this.table && this.table.dealing;
    if (deal) st.lastDeal = { to: deal.to.clone ? deal.to.clone() : deal.to, at: t };
    else if (st.lastDeal && t - st.lastDeal.at < 0.7) deal = { to: st.lastDeal.to, k: 1 };
    if (deal && g !== 'point' && g !== 'door') {
      const d = toM(deal.to);
      const out = V(d.x, 0, d.z).normalize();
      const flick = Math.sin(Math.min(1, deal.k * 2.2) * Math.PI);
      R = V(-0.08 + out.x * 0.22, tableY + 0.1 + flick * 0.04, rimZ + 0.22 + Math.max(0, out.z) * 0.12);
      L = V(0.12, tableY + 0.08, rimZ + 0.16);
      poseR = 'deal'; poseL = 'hold';
      lean += 0.15;
    }
    // the revolver: he turns from the hips to whoever he is about to shoot
    const ex = this.exec ? this.exec.dealerTorso(toM) : null;
    // THE CHAMBER: what he is doing with the gun, the rounds, the stick
    const dirM = (d) => this._dirToModel(m, d);
    // (or THE SHELLS: the cups, the eye)
    const chp = ex ? null : (this.chamber && this.chamber.dealerPose(m, toM, dirM, t)) || (this.shells && this.shells.dealerPose(m, toM, dirM, t)) || null;
    let ty = ex ? ex.yaw : 0;
    if (ex) { lean += ex.lean; poseR = 'gun'; }
    if (chp) {
      if (!chp.free) { lean = 0.2 + (chp.lean || 0); ty = chp.yaw || 0; }
      if (chp.R) { R = chp.R.W.clone(); poseR = 'ch'; }
      if (chp.L) { L = chp.L.W.clone(); poseL = 'ch'; }
    }
    m.rot('spine', lean * 0.6 + breath * 0.004, ty * 0.55, 0);
    m.rot('chest', lean * 0.5 + breath * 0.006, ty * 0.45, 0);
    const bob = (a.bob || 0) * 0.02;
    m.rot('clavL', 0, 0, bob + breath * 0.01); m.rot('clavR', 0, 0, -bob - breath * 0.01);
    // the head: tilts, drifts on his long neck, turns where he points, watches you
    const head = m.modelPos('head');
    const eyeT = toM(ex ? ex.look : chp && chp.look ? chp.look : this.camEye).sub(head);
    const yawMe = Math.atan2(eyeT.x, eyeT.z) - ty, pitchMe = Math.atan2(eyeT.y, Math.hypot(eyeT.x, eyeT.z));
    const look = ex || (chp && !chp.free) ? 0 : (a.look || 0);
    const hy = yawMe * (ex || (chp && chp.look) ? 0.75 : 0.5) + look * 0.45 + (a.headX || 0) * 0.03;
    // the neck counters the bow, so his face stays on you even as he leans in
    const hp = pitchMe * 0.5 + lean * 0.75;
    // the face: the gesture's and any passing tic (dealerView), and what the
    // execution does to it; the head thrown back, a jerk, a cocked tilt
    const f = a.face || { lidL: 0, lidR: 0, jaw: 0, back: 0, tw: [0, 0, 0] };
    const xf = ex && ex.face ? ex.face : null;
    const back = f.back + (xf ? xf.back : 0), tw = xf ? f.tw.map((v, i) => v + xf.tw[i]) : f.tw;
    const tiltAll = (a.tilt || 0) + (xf ? xf.tilt : 0);
    m.rot('neck', -hp * 0.4 + back * 0.35, hy * 0.4, tiltAll * 0.4);
    m.rot('head', -hp * 0.6 + back * 0.65 + tw[0], hy * 0.6 + tw[1], tiltAll * 0.8 + tw[2]);
    // eyes always find you
    m.eyes(clamp(yawMe - hy, -0.5, 0.5), clamp(pitchMe - hp + back * 0.5, -0.4, 0.4));
    const bl = clamp(a.blinkK || 0, 0, 1), xl = xf ? xf.lid : 0;
    m.lids(clamp(bl + f.lidL + xl, -0.28, 1), clamp(bl + f.lidR + xl, -0.28, 1));
    m.jaw(Math.max(a.talk || 0, chp ? (chp.talk || 0) * (0.5 + 0.5 * Math.abs(Math.sin(t * 11))) : 0) * 0.24 + Math.max(a.grin || 0, chp ? chp.grin || 0 : 0) * 0.02 + f.jaw + (xf ? xf.jaw : 0));
    // ---- the gestures that aim at his own face and body
    {
      const busyR = !!(ex || (chp && chp.R) || deal), busyL = !!((chp && chp.L) || deal);
      const hq = m.modelQuat('head'), hFwd = V(0, 0, 1).applyQuaternion(hq), hUp = V(0, 1, 0).applyQuaternion(hq), hRight = V(1, 0, 0).applyQuaternion(hq);
      const eyeMid = m.modelPos('eyeL').add(m.modelPos('eyeR')).multiplyScalar(0.5);
      const lips = eyeMid.clone().addScaledVector(hUp, -0.09).addScaledVector(hFwd, 0.035);
      const cq = m.modelQuat('chest'), bFwd = V(0, 0, 1).applyQuaternion(cq);
      bFwd.y = 0; bFwd.normalize();
      st.tipRel ||= {};
      // the wrist that puts this fingertip at `at`, from where that fingertip
      // sat relative to the wrist last frame (a guess until it is measured)
      const wristFor = (side, finger, at, guess) => {
        const r = st.tipRel[side + finger];
        return r ? at.clone().sub(r) : guess;
      };
      const frame = (Z, Yh) => { const z = Z.clone().normalize(); const y = Yh.clone().addScaledVector(z, -Yh.dot(z)).normalize(); return { X: y.clone().cross(z), Y: y, Z: z }; };
      const put = (side, W, pose, k = 1) => {
        if (side === 'L') { L = L.clone().lerp(W, k); if (k > 0.5) poseL = pose; } else { R = R.clone().lerp(W, k); if (k > 0.5) poseR = pose; }
      };
      // a long finger to his lips: shh
      const hush = (side, k) => {
        if (k <= 0.01) return;
        const sg = side === 'L' ? 1 : -1;
        const tip = lips.clone().addScaledVector(hFwd, 0.014);
        const guess = tip.clone().addScaledVector(hUp, -0.2).addScaledVector(hFwd, 0.05).addScaledVector(hRight, sg * 0.03);
        put(side, k > 0.5 ? wristFor(side, 'index', tip, guess) : guess, 'hush', k);
        if (k > 0.5) { cf[side] = frame(hUp.clone().addScaledVector(hRight, -sg * 0.15), hFwd); tips.push({ side, finger: 'index' }); }
      };
      const side1 = busyR ? (busyL ? null : 'L') : 'R';
      if (xf && xf.hush > 0 && !busyL) hush('L', xf.hush);
      else if (g === 'hush' && side1) hush(side1, ease(age / 0.45));
      else if (g === 'beckon' && side1) {
        // the hand out, palm up, one finger curling: come here
        const sg = side1 === 'L' ? 1 : -1, sh = shoulder(side1);
        put(side1, sh.clone().add(V(-sh.x * 0.45, -0.2, 0)).addScaledVector(bFwd, 0.4), 'beckon', ease(age / 0.4));
        cf[side1] = frame(V(-sg * 0.15, 0.3, 1), V(0, -1, 0));
      } else if (g === 'slit' && side1) {
        // a thumbnail drawn slowly across his own throat
        const sg = side1 === 'L' ? 1 : -1;
        const throat = m.modelPos('neck').lerp(m.modelPos('jaw'), 0.55).addScaledVector(hFwd, 0.06);
        const u = ease((age - 0.45) / 1.2);
        const at = throat.clone().addScaledVector(hRight, -sg * 0.075 * (1 - 2 * u));
        const k = ease(age / 0.45) * (1 - ease((age - 2.1) / 0.4));
        const guess = at.clone().addScaledVector(hFwd, 0.08).addScaledVector(hUp, -0.06).addScaledVector(hRight, sg * 0.06);
        put(side1, k > 0.5 ? wristFor(side1, 'thumb', at, guess) : guess, 'slit', k);
        if (k > 0.5) { cf[side1] = frame(hRight.clone().multiplyScalar(-sg).addScaledVector(hFwd, 0.4), hFwd.clone().addScaledVector(hUp, 0.6)); tips.push({ side: side1, finger: 'thumb' }); }
      } else if (g === 'steeple' && !busyL && !busyR) {
        // fingertips together under his chin
        const C = m.modelPos('chest').addScaledVector(bFwd, 0.3).add(V(0, 0.06, 0));
        const k = ease(age / 0.5), tap = Math.max(0, Math.sin(t * 5)) * 0.012;
        const side = V(bFwd.z, 0, -bFwd.x);   // the body's own +x
        for (const s1 of ['L', 'R']) {
          const sg = s1 === 'L' ? 1 : -1;
          const Z = side.clone().multiplyScalar(-sg * 0.42).add(V(0, 0.85, 0)).addScaledVector(bFwd, 0.35);
          const at = C.clone().addScaledVector(side, sg * (0.006 + tap));
          const guess = C.clone().addScaledVector(side, sg * 0.12).add(V(0, -0.17, 0)).addScaledVector(bFwd, -0.02);
          put(s1, k > 0.5 ? wristFor(s1, 'middle', at, guess) : guess, 'steeple', k);
          if (k > 0.5) { cf[s1] = frame(Z, side.clone().multiplyScalar(sg).add(V(0, 0.25, 0))); tips.push({ side: s1, finger: 'middle' }); }
        }
      } else if (g === 'rub' && !busyL && !busyR) {
        // palms washing each other, slowly, over the felt
        const C = V(0.02, tableY + 0.17, rimZ + 0.14), k = ease(age / 0.5);
        const ph = t * 3.1, o = V(Math.sin(ph) * 0.02, Math.cos(ph) * 0.012, 0);
        put('L', C.clone().add(V(0.085, -0.02, -0.08)).add(o), 'rub', k);
        put('R', C.clone().add(V(-0.085, -0.02, -0.08)).sub(o), 'rub', k);
        if (k > 0.5) { cf.L = frame(V(-0.45, 0.4, 0.8), V(1, 0.1, 0)); cf.R = frame(V(0.45, 0.4, 0.8), V(-1, 0.1, 0)); }
      }
    }

    // arms on springs (so gestures travel), IK to the targets
    const pL = springV(st.L, L, dt, 95, 17);
    let pR = springV(st.R, R, dt, 95, 17);
    // the gun hand follows its own path exactly (it holds a gun, or is about to)
    const arm = ex && this.exec.dealerArm(m, toM, R);
    if (arm) { pR = arm.W; st.R.p.copy(arm.W); st.R.v.set(0, 0, 0); }
    // a chamber action's hands follow their paths exactly, too
    let pLx = pL;
    for (const [side, A] of [['R', chp && chp.R], ['L', chp && chp.L]]) {
      if (!A) continue;
      const sp = st[side];
      sp.p.copy(A.W); sp.v.set(0, 0, 0);
      if (side === 'R') pR = sp.p; else pLx = sp.p;
    }
    m.reach('L', pLx, V(0.8, -1, -0.5).normalize());
    m.reach('R', pR, V(-0.8, -1, -0.5).normalize());
    // the fingers: a target per pose, reached through the joint springs
    // (so a grip closes and opens, never jumps), alive while he idles
    D.hl ||= { L: new HandLife(seedOf('dealer', 'L')), R: new HandLife(seedOf('dealer', 'R')) };
    const fp = {};
    for (const [side, pose] of [['L', poseL], ['R', poseR]]) {
      let c = [0.12, 0.15, 0.18, 0.2], th = 0.05, sp = 0.3, idle = 0, k = 1;
      if (pose === 'ch') { const A = chp[side]; c = A.curl; th = A.thumb ?? 0.2; sp = A.spread ?? 0.15; k = 3; }
      else if (pose === 'gun') { c = arm ? arm.curl : [0.3, 0.4, 0.5, 0.6]; th = arm ? arm.thumb : 0.2; sp = arm ? arm.spread : 0.1; k = 3; }
      else if (pose === 'point') { c = [0, 1.5, 1.6, 1.6]; th = 0.7; sp = 0; k = 1.3; }
      else if (pose === 'open') { c = [0.05, 0.05, 0.08, 0.1]; th = -0.1; sp = 1; idle = 0.3; }
      else if (pose === 'hold') {
        // the deck in the palm, the thumb pushing the top card over for the other hand
        c = [0.85, 0.95, 1.05, 1.15]; th = 0.75 + (deal ? Math.sin(Math.min(1, deal.k * 2.2) * Math.PI) * 0.2 : 0); sp = 0.05; k = 1.5;
      } else if (pose === 'rest') { c = [0.35, 0.42, 0.5, 0.58]; th = 0.2; sp = 0.2; idle = 1; }
      else if (pose === 'hush') { c = [0, 1.45, 1.55, 1.6]; th = 0.85; sp = 0; k = 1.6; }
      else if (pose === 'beckon') { c = [0.1 + 1.25 * Math.max(0, Math.sin(t * 5.5)), 0.85, 0.95, 1.05]; th = 0.7; sp = 0.05; k = 2.5; }
      else if (pose === 'slit') { c = [1.6, 1.65, 1.7, 1.7]; th = -0.25; sp = 0; k = 1.6; }
      else if (pose === 'steeple') { c = [0.22, 0.2, 0.24, 0.3]; th = 0.15; sp = 0.45 + Math.sin(t * 5) * 0.1; k = 1.6; }
      else if (pose === 'rub') { c = [0.22, 0.25, 0.3, 0.35]; th = 0.15; sp = 0.08; k = 1.5; }
      else if (pose === 'crawl') { c = [0, 1, 2, 3].map((i) => 0.3 + 0.85 * Math.max(0, Math.sin(t * 7 - i * 1.4))); th = 0.35 + 0.3 * Math.max(0, Math.sin(t * 7 + 1)); sp = 0.45; k = 2.6; }
      else if (pose === 'caress') { c = [0, 1, 2, 3].map((i) => 0.12 + 0.3 * (0.5 + 0.5 * Math.sin(t * 2.4 - i * 0.7))); th = 0.1; sp = 0.35; k = 1.4; }
      else if (pose === 'drum') { c = [0, 1, 2, 3].map((i) => 0.1 + Math.max(0, Math.sin(t * 12 - i * 0.8)) * 0.5); th = 0.1; sp = 0.25; k = 2.4; }
      else if (pose === 'deal') {
        // finger and thumb close on the card, then spring open as it flies
        const kk = deal ? deal.k : 1;
        const rel = kk > 0.42 ? Math.min(1, (kk - 0.42) / 0.12) : 0;
        const relax = kk > 0.6 ? Math.min(1, (kk - 0.6) / 0.35) : 0;   // and settles, loose, for the next
        c = [0.55 - 0.5 * rel, 0.45 - 0.35 * rel, 0.6 - 0.4 * rel, 0.7 - 0.45 * rel].map((v, i) => v + ([0.3, 0.35, 0.4, 0.45][i] - v) * relax);
        th = 0.85 - 0.55 * rel + 0.15 * relax; sp = 0.1 + 0.25 * rel - 0.15 * relax; k = 1.8;
      } else idle = 0.5;
      fp[side] = D.hl[side].step(dt, t, c, th, sp, { idle, k, tension: (a.eyeGlow || 0) * 0.3 });
    }
    const handPose = (side, pose) => {
      const f = fp[side];
      m.fingers(side, f.curl, f.thumb, f.spread);
      if (pose === 'ch') { const A = chp[side]; if (A.pinch && A.pinchK !== 0) m.thumbTo(side, 0.008); }
      else if (pose === 'open') m.rot('hand' + side, 0, 0, side === 'L' ? -0.9 : 0.9);
      else if (pose === 'hold') m.rot('hand' + side, 0, 0, side === 'L' ? -0.6 : 0.6);
    };
    // a hand that is down on the table lies flat on it, fingers forward,
    // rather than following the forearm's angle into the felt
    const flat = (side, pose, T) => {
      if (cf[side] && pose !== 'ch' && pose !== 'gun') { m.orientHand(side, cf[side].X, cf[side].Y, cf[side].Z); return; }
      if (pose === 'ch' && chp[side].natural) {
        // along the forearm, bent down at the wrist, palm over the felt
        const A = chp[side];
        const E = m.modelPos('farm' + side), W = m.modelPos('hand' + side);
        const f = W.clone().sub(E).normalize();
        const Z = f.clone().add(V(0, -A.natural.bend * 1.4, 0)).normalize();
        // the back of the hand up, or (fingers straight down) away from him
        const hint = V(0, 1, 0).addScaledVector(dirM(A.natural.toward), 0.6);
        const Y = hint.addScaledVector(Z, -hint.dot(Z)).normalize();
        m.orientHand(side, Y.clone().cross(Z), Y, Z);
        if (A.fromQ && (A.blend ?? 1) < 1) { const b = m.bones.find((x) => x.name === 'hand' + side); b.quaternion.copy(A.fromQ.clone().slerp(b.quaternion.clone(), A.blend)); }
        return;
      }
      if (pose === 'ch') {
        // the frame the action asks for, eased in from the flat rest hand
        const A = chp[side];
        const b = m.bones.find((x) => x.name === 'hand' + side);
        const blend = A.F ? (A.blend ?? 1) : 0;
        let q0 = null;
        if (A.fromQ && blend < 1) q0 = A.fromQ.clone();
        else if (blend < 1) { flat(side, 'rest', T); q0 = b.quaternion.clone(); }
        if (A.F && blend > 0) {
          m.orientHand(side, A.F.X, A.F.Y, A.F.Z);
          if (q0) b.quaternion.copy(q0.slerp(b.quaternion.clone(), blend));
        } else if (q0 && A.fromQ) {
          // no frame asked for (a hand going back to rest): from where it was to the flat rest
          flat(side, 'rest', T);
          b.quaternion.copy(q0.slerp(b.quaternion.clone(), A.restK ?? 1));
        }
        return;
      }
      if (pose === 'gun') {
        // from the flat hand on the felt toward the frame the gun needs
        const b = m.bones.find((x) => x.name === 'hand' + side);
        const blend = arm ? arm.F.blend : 0;
        let q0 = null;
        if (blend < 1) { flat(side, 'rest', T); q0 = b.quaternion.clone(); }
        if (blend > 0 && arm) {
          m.orientHand(side, arm.F.X, arm.F.Y, arm.F.Z);
          if (q0) b.quaternion.copy(q0.slerp(b.quaternion.clone(), blend));
        }
        return;
      }
      if (pose === 'open' && T.y > tableY + 0.15) return;
      if (pose === 'point' && T.y > tableY + 0.2) return;
      const E = m.modelPos('farm' + side), W = m.modelPos('hand' + side);
      const Z = V(W.x - E.x, 0, W.z - E.z);
      if (Z.lengthSq() < 1e-6) return;
      Z.normalize();
      // a little lift at the wrist, as a hand at rest has
      const Y = V(0, 1, 0).addScaledVector(Z, pose === 'hold' ? -0.35 : pose === 'rest' ? -0.2 : -0.12).normalize();
      Z.copy(Y.clone().cross(Z).cross(Y)).normalize();
      const X = Y.clone().cross(Z).normalize();
      m.orientHand(side, X, Y, Z);
    };
    flat('L', poseL, pLx); flat('R', poseR, pR);
    handPose('L', poseL); handPose('R', poseR);
    // a pinch (a round between finger and thumb) is measured where it really
    // is and the wrist moved until it is where the action wants it
    for (const [side, P, pole] of [['L', pLx, V(0.8, -1, -0.5).normalize()], ['R', pR, V(-0.8, -1, -0.5).normalize()]]) {
      const A = chp && chp[side];
      if (!A || !(A.pinch || A.tip)) continue;
      const want = toM(A.pinch || A.tip);
      const src = chp.src || this.chamber;
      const got = () => (A.pinch ? src.pinchWorld(m, side) : src.tipWorld(m, side));
      for (let i = 0; i < 4; i++) {
        const err = want.clone().sub(toM(got()));
        if (err.lengthSq() < 1e-6) break;
        P.addScaledVector(err, A.tipK ?? 1);
        m.reach(side, P, pole); flat(side, 'ch', P); handPose(side, 'ch');
      }
    }
    // a fingertip that must land somewhere exact (the lips, the throat, the
    // other hand): where it sits from the wrist, measured for next frame
    for (const tp of tips) {
      const j2 = m.modelPos(tp.finger + '2' + tp.side), j3 = m.modelPos(tp.finger + '3' + tp.side);
      const tip = j3.clone().addScaledVector(j3.clone().sub(j2), 0.9);
      const rel = tip.sub(m.modelPos('hand' + tp.side)), key = tp.side + tp.finger;
      st.tipRel[key] = st.tipRel[key] ? st.tipRel[key].lerp(rel, 0.5) : rel;
    }
    // nothing of his goes into the table: every knuckle, fingertip and the
    // forearm are measured against the felt or the rail under them, and the
    // arm is lifted until all of it is clear
    this._dealerClear(m, 'L', pLx, poseL, flat, handPose, V(0.8, -1, -0.5).normalize());
    if (chp && window.__chDbg) window.__chDbg.depthL = this._dealerDepth(m, 'L');
    this._dealerClear(m, 'R', pR, poseR, flat, handPose, V(-0.8, -1, -0.5).normalize());
    // and the gun goes where his hand is
    if (this.exec) this.exec.attach(m);
    if (this.chamber) this.chamber.attachDealer(m);
    if (this.shells) this.shells.attachDealer(m);
    // the stare: red points in his pupils
    const k = Math.max(a.eyeGlow || 0, xf ? xf.glow : 0);
    for (const e of D.eyes) { e.material.color.setRGB(k * 8, k * 0.4, k * 0.3); e.visible = k > 0.02; }
  }

  // How far (model units) the deepest part of one arm is inside the table.
  _dealerDepth(m, side) {
    const toW = (p) => ({ x: p.x * DEALER_SCALE, y: p.y * DEALER_SCALE + DEALER_LIFT, z: p.z * DEALER_SCALE + DEALER_Z });
    let worst = 0;
    const test = (p, margin) => {
      const w = toW(p);
      const sy = tableSurfaceY(w.x, w.z);
      if (sy === -Infinity) return;
      worst = Math.max(worst, (sy + margin - w.y) / DEALER_SCALE);
    };
    const E = m.modelPos('farm' + side), W = m.modelPos('hand' + side);
    for (const t of [0.35, 0.65, 0.9]) test(E.clone().lerp(W, t), 0.035);
    test(W, 0.024);
    for (const f of ['thumb', 'index', 'middle', 'ring', 'pinky']) {
      const j1 = m.modelPos(f + '1' + side), j2 = m.modelPos(f + '2' + side), j3 = m.modelPos(f + '3' + side);
      test(j1, 0.016); test(j2, 0.012); test(j3, 0.01);
      test(j3.clone().addScaledVector(j3.clone().sub(j2), 0.9), 0.007); // the fingertip
    }
    return worst;
  }
  _dealerClear(m, side, P, pose, flat, handPose, pole) {
    for (let i = 0; i < 4; i++) {
      const d = this._dealerDepth(m, side);
      if (d <= 0.0005) return;
      P.y += d + 0.002;
      m.reach(side, P, pole);
      flat(side, pose, P);
      handPose(side, pose);
    }
  }

  // world position of the dealer's dealing hand (cards fly from here)
  dealerHand(out = V()) {
    if (!this.dealer) return out.set(-0.15, TABLE.top + 0.05, DEALER_Z + 0.4);
    const m = this.dealer.model;
    m.bones.find((b) => b.name === 'handR').getWorldPosition(out);
    return out;
  }
}
