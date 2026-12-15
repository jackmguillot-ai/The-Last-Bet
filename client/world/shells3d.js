// Shells3D: THE SHELLS on the felt.
//
//   A stitched leather mat in front of the dealer, three beaten tin cups
//   mouth-down on it at I, II and III (his right to his left, world -x to
//   +x), the glass eye, and the skull-cap bowl the eye lives in between hands.
//
// What his hands do, hand by hand:
//   show     his left hand takes the eye out of the bowl and holds it up to
//            the table (it looks at you); his right tips the cup at the
//            starting place back on its rear lip, mouth to the players; the
//            eye goes down on the leather and the cup comes down over it
//   shuffle  every move the server sent, played out the same on every screen:
//            each hand takes a cup from above, fingers over its crown and
//            down its far side; in a swap the cup at the lower place goes
//            round the front (the players' side), the other round the back,
//            the front hand riding over the back one where the arms cross; a
//            feint starts the same way and goes back; a pause rests both
//            hands on their cups. The palm: in the marked move the cup with
//            the eye lifts a hair at its back lip as it slides and the eye
//            rolls out under it into his curled fingers, where it stays
//   reveal   a cup at a time, tipped back on its rear lip so its mouth faces
//            the players, held, set down; the one with the eye is set down
//            behind it so the eye stays in sight. A palmed eye is loaded: the
//            hand that has it lifts the cup, and the eye goes in under the
//            rear lip as the cup comes up
//   return   the eye back into the bowl, the cup back in its place
//
// Every frame is worked out from the time into the action alone (the cups,
// the eye, the hands), so a screen that joins late, or wakes after a stall,
// is exactly where everyone else is. Nothing here decides anything.
import * as THREE from '../vendor/three/three.module.js';
import { TABLE } from './layout3d.js';
import { geometryFrom, propMaterial } from './materials.js';
import { cupsAfter } from '../../shared/games/shells.js';

const TT = TABLE.top;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const seg = (t, a, b) => ease((t - a) / (b - a));
const lerpArr = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
// (a review can hold the cups' clock still: window.__shT, seconds)
const now = () => (typeof window !== 'undefined' && window.__shT != null ? window.__shT : performance.now() / 1000);

// ---------------------------------------------------------------- the layout
export const MAT = { x: 0, z: -0.66 };
const MAT_TOP = TT + 0.0055;              // the leather inside the stitched welt
export const POS_X = [-0.16, 0, 0.16];
const CUP_H = 0.0745;
const cupR = (h) => 0.038 - (0.009 * clamp(h, 0, 0.068)) / 0.068;   // outside radius at a height
const EYE_R = 0.0118;
const EYE_Y = MAT_TOP + EYE_R;
export const BOWL = { x: 0.43, z: -0.67 };
const BOWL_EYE = V(BOWL.x - 0.006, TT + 0.0115 + EYE_R + 0.001, BOWL.z + 0.01);
const SHOULDER = { R: V(-0.21, TT + 0.42, -1.2), L: V(0.21, TT + 0.42, -1.2) };
// (his resting hands lie wide of the mat, near the rail: Cast puts them there;
// this is near where his fingertips are then)
const REST = { R: V(-0.37, TT + 0.03, -0.82), L: V(0.37, TT + 0.03, -0.82) };
const DS = 1.1;
const slotAt = (pos) => V(POS_X[pos], MAT_TOP, MAT.z);
// how far round the front or back a swap's cups go
const arcDepth = (a, b) => (Math.abs(a - b) === 2 ? 0.085 : 0.066);

// fingers
const RESTC = [0.35, 0.42, 0.5, 0.58], CLAW = [0.55, 0.78, 0.85, 0.9], PINCH = [1.0, 1.3, 1.42, 1.5];
const HOLDC = [0.4, 0.55, 0.9, 1.0];      // the eye tucked in under the last two fingers, the hand otherwise easy
const OPEN = [0.15, 0.2, 0.22, 0.25];

function basisQ(X, Y, Z) { return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z)); }
function frameZY(Z, Yhint) {
  Z = Z.clone().normalize();
  const Y = Yhint.clone().addScaledVector(Z, -Yhint.dot(Z)).normalize();
  const X = Y.clone().cross(Z).normalize();
  return { X, Y, Z };
}
// an arm for Cast (see chamber3d.js): wrist and hand frame given in the world
function armOf(side, W, F, curl, thumb, spread, dirM, toM) {
  let Fm = null;
  if (F) {
    const th = dirM(F.X), back = dirM(F.Y), fing = dirM(F.Z);
    Fm = side === 'R' ? { X: th, Y: back, Z: fing } : { X: th.negate(), Y: back, Z: fing };
  }
  return { W: toM(W), F: Fm, curl, thumb, spread: spread ?? 0.15 };
}

// ---------------------------------------------------------------- the shuffle, worked out
// The moves as a timeline: which hand takes which cup in each, where every
// cup is at any moment, where the eye is. Cups are numbered by the place
// they stood in when the shuffle began (cup k at place k).
function planOf(moves, start) {
  const steps = [];
  const perm = [0, 1, 2];               // perm[cup] = place
  const cupAt = (pos) => perm.indexOf(pos);
  // where each hand is (the cup it last held, or null at rest)
  let held = { R: null, L: null };
  let hx = { R: POS_X[0], L: POS_X[2] };
  let eyeCup = start, palmSide = null, t = 0;
  moves.forEach((m, i) => {
    const st = { i, kind: m.kind, t0: t, t1: t + m.d, d: m.d, a: m.a, b: m.b, palm: !!m.palm, from: { ...held } };
    if (m.kind !== 'pause') {
      const ca = cupAt(m.a), cb = cupAt(m.b);
      const xa = POS_X[m.a], xb = POS_X[m.b];
      // each hand to the nearer of the two (no more travel than it needs)
      const straight = Math.abs(hx.R - xa) + Math.abs(hx.L - xb), crossed = Math.abs(hx.R - xb) + Math.abs(hx.L - xa);
      const rTakesA = straight <= crossed + 1e-6;
      st.cups = { R: rTakesA ? ca : cb, L: rTakesA ? cb : ca };
      st.ca = ca; st.cb = cb;
      st.depth = arcDepth(m.a, m.b);
      // the cup at the lower place goes round the front
      st.front = ca;
      if (m.palm && eyeCup != null) { st.eyeCup = eyeCup; palmSide = st.cups.R === eyeCup ? 'R' : 'L'; st.palmSide = palmSide; eyeCup = null; }
      else st.eyeCup = eyeCup;
      if (m.kind === 'swap') { perm[ca] = m.b; perm[cb] = m.a; }
      held = { ...st.cups };
      hx = { R: POS_X[perm[st.cups.R]], L: POS_X[perm[st.cups.L]] };
    } else { st.cups = { ...held }; st.eyeCup = eyeCup; }
    st.perm = perm.slice();
    st.palmed = palmSide;
    steps.push(st);
    t += m.d;
  });
  return { steps, len: t, start, endPerm: perm.slice(), eyeCup, palmSide };
}

// the reach at the head of a move: hands go from their last cups to these
const reachOf = (st) => Math.min(st.d * 0.3, 0.15);

export class Shells3D {
  constructor(world, builder, { table, cast }) {
    this.world = world; this.table = table; this.cast = cast;
    this.listeners = {};
    this.group = new THREE.Group();
    this.group.visible = false;
    world.scene.add(this.group);
    this.on = false;
    this.s = null;
    // the cups' places: slot[place] = { cup (mesh group), back: set down behind the eye }
    this.cups = [];
    this.slots = [0, 1, 2].map((i) => ({ cup: i, back: 0 }));
    this.eye = { where: 'bowl', pos: BOWL_EYE.clone(), hand: null, look: V(0, 0, 1) };
    this.act = null;            // the action playing: { kind, t0 (seconds, clock), ... }
    this.queue = [];
    this.start = null;          // where the eye went down this hand (shown to everyone)
    this.shuffle = null;        // { plan, t0 }
    this.palmSide = null;       // the hand that has the eye, if he palmed it
    this.revealed = null;       // the place the eye showed at
    this.liftedSet = new Set();
    this.frame = null;          // what the dealer's arms do this frame (world)
    this.eng = { R: { k: 0, from: null, was: false }, L: { k: 0, from: null, was: false } };
    this._sfxDone = new Set();
    this._shId = 0;
    this._shownHand = null;
    this._build(builder);
  }
  on_(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  emit(ev, d) { (this.listeners[ev] || []).forEach((f) => f(d)); }
  sound(kind, x, extra = {}) { this.emit('sound', { kind, x, ...extra }); }
  // once per key (a sound tied to a moment in an action)
  _once(key, kind, x, extra) { if (this._sfxDone.has(key)) return; this._sfxDone.add(key); this.sound(kind, x, extra); }

  // ---------------------------------------------------------------- build
  _build(builder) {
    const g = this.group;
    const make = (name, prio, fn) => builder.prop(name, prio).then((geo) => {
      const m = new THREE.Mesh(geometryFrom(geo, { skinned: false }), propMaterial(geo));
      m.castShadow = true; m.receiveShadow = true;
      fn(m);
      return m;
    });
    this.mat = new THREE.Group(); g.add(this.mat);
    this.mat.position.set(MAT.x, TT, MAT.z);
    make('shellMat', 6, (m) => { m.castShadow = false; this.mat.add(m); });
    for (let i = 0; i < 3; i++) {
      const c = new THREE.Group(); g.add(c);
      c.position.copy(slotAt(i));
      make('shellCup', 6, (m) => c.add(m));
      this.cups.push(c);
    }
    this.eyeG = new THREE.Group(); g.add(this.eyeG);
    make('glassEye', 6, (m) => { m.castShadow = false; this.eyeG.add(m); });
    this.bowl = new THREE.Group(); g.add(this.bowl);
    this.bowl.position.set(BOWL.x, TT, BOWL.z);
    this.bowl.rotation.y = 0.5;
    make('skullBowl', 6, (m) => this.bowl.add(m));
  }

  // ---------------------------------------------------------------- state
  sync(state) {
    const on = !!(state && state.game === 'shells');
    if (on !== this.on) { this.on = on; this.group.visible = on; if (!on) this.reset(); }
    const s = on ? state.shells : null;
    this.s = s;
    if (!s) return;
    if (s.start != null) this.start = s.start;
    const busy = this.act || this.queue.length;
    // a screen that missed how it got here: catch up from the snapshot
    if (s.phase === 'show' && s.show && this._shownHand !== s.handNo && !busy && s.show.elapsed < 4300) {
      this._shownHand = s.handNo;
      this._begin({ kind: 'show', start: s.start, dur: 4.6 }, s.show.elapsed / 1000);
    } else if (s.phase === 'shuffle' && s.shuffle && !this.shuffle && !busy) {
      this._startShuffle(s.shuffle.moves, s.start, s.shuffle.elapsed / 1000);
    } else if (s.phase === 'shuffle' && this.shuffle && s.shuffle) {
      // the same shuffle: keep the clock honest (a stall, a slow frame)
      const want = s.shuffle.elapsed / 1000, have = now() - this.shuffle.t0;
      if (Math.abs(want - have) > 0.3) this.shuffle.t0 = now() - want;
    }
    if ((s.phase === 'betting' || s.phase === 'reveal' || s.phase === 'result' || s.phase === 'payout') && !busy) {
      // the cups are down where the shuffle left them; nothing to play
      if (this.shuffle && now() - this.shuffle.t0 > this.shuffle.plan.len + 1.5) this._endShuffle();
    }
    if (s.reveal) {
      for (const p of s.reveal.lifted) if (!this.liftedSet.has(p) && !this._liftQueued(p)) this._settleLifted(p, s.reveal.eyeAt === p);
      if (s.reveal.eyeAt != null && this.revealed == null && !this._liftQueued(s.reveal.eyeAt)) this._settleLifted(s.reveal.eyeAt, true);
    }
    if (s.phase === 'idle' && !busy && (this.eye.where !== 'bowl' || this.shuffle || this.slots.some((x) => x.back))) this._home();
  }
  _liftQueued(pos) { return [this.act, ...this.queue].some((a) => a && a.kind === 'lift' && a.pos === pos); }
  reset() {
    this.act = null; this.queue = []; this.shuffle = null; this.start = null; this.palmSide = null;
    this.revealed = null; this.liftedSet.clear(); this.frame = null;
    this._home();
  }
  // everything where it lives: cups down in their places, the eye in the bowl
  _home() {
    this.shuffle = null; this.palmSide = null; this.revealed = null; this.liftedSet.clear();
    this.slots.forEach((s) => { s.back = 0; });
    this._sfxDone.clear();
    this.eye.where = 'bowl'; this.eye.hand = null; this.eye.pos.copy(BOWL_EYE);
  }
  // a cup that is up already (a screen that joined during the reveal)
  _settleLifted(pos, eye) {
    this.liftedSet.add(pos);
    if (eye) {
      this.revealed = pos;
      this.slots[pos].back = 1;
      this.palmSide = null;
      this.eye.where = 'mat'; this.eye.hand = null; this.eye.pos.copy(slotAt(pos)).setY(EYE_Y);
    }
  }

  onEvent(e) {
    if (!this.on) return;
    switch (e.type) {
      case 'house_hand': this._flush(); this._home(); break;
      case 'sh_show': this._flush(); this._home(); this.start = e.start; this._shownHand = this.s ? this.s.handNo : null; this._begin({ kind: 'show', start: e.start, dur: e.ms / 1000 }); break;
      case 'sh_shuffle': {
        this._flush();
        if (this.start == null) break;
        this._startShuffle(e.moves, this.start, -(e.lead || 0) / 1000);
        break;
      }
      case 'sh_lift': {
        if (this.shuffle) this._endShuffle();
        this._enqueue({ kind: 'lift', pos: e.pos, eye: !!e.eye, load: !!e.load, dur: e.ms / 1000 + 0.35, n: e.n });
        break;
      }
      case 'sh_return': {
        if (this.shuffle) this._endShuffle();
        this._enqueue({ kind: 'return', eyeAt: e.eyeAt, dur: e.ms / 1000 });
        break;
      }
      case 'clear': if (!this.act && !this.queue.length) this._home(); break;
      default: break;
    }
  }

  // ---------------------------------------------------------------- the action queue
  _begin(a, elapsed = 0) {
    a.t0 = now() - Math.max(0, elapsed);
    a.key = a.kind + ':' + Math.round(a.t0 * 1000);
    this.act = a;
  }
  _enqueue(a) {
    // whatever is still playing is finished first (on a slow screen,
    // instantly), so an action never starts from the middle of another
    a.arrive = now();
    if (!this.act) this._begin(a);
    else this.queue.push(a);
  }
  // play out everything pending at once (its end state)
  _flush() {
    if (this.shuffle) this._endShuffle();
    while (this.act) this._finish(this.act);
  }
  _finish(a) {
    if (a.kind === 'show') {
      this.eye.where = 'cup'; this.eye.hand = null;
      this.eye.pos.copy(slotAt(a.start)).setY(EYE_Y);
    } else if (a.kind === 'lift') {
      this.liftedSet.add(a.pos);
      if (a.eye) {
        this.revealed = a.pos; this.slots[a.pos].back = 1;
        this.palmSide = null;
        this.eye.where = 'mat'; this.eye.hand = null; this.eye.pos.copy(slotAt(a.pos)).setY(EYE_Y);
      }
    } else if (a.kind === 'return') this._home();
    this.act = null;
    const next = this.queue.shift();
    // the next one starts when this one ended (or when it was sent, if
    // later), not on whichever frame noticed: a slow screen never drifts
    // further behind the table with every cup
    if (next) this._begin(next, now() - Math.max(a.t0 + a.dur, next.arrive ?? -Infinity));
  }

  _startShuffle(moves, start, elapsed) {
    while (this.act) this._finish(this.act);
    this._home();
    this.start = start;
    // which cup mesh stands in which place as the shuffle begins
    this.shuffle = { id: ++this._shId, plan: planOf(moves, start), t0: now() - elapsed, meshAt: this.slots.map((s) => s.cup) };
    this.eye.where = 'cup';
  }
  _endShuffle() {
    const sh = this.shuffle;
    if (!sh) return;
    const P = sh.plan;
    // the meshes take their new places
    const next = [0, 1, 2];
    for (let c = 0; c < 3; c++) next[P.endPerm[c]] = sh.meshAt[c];
    this.slots.forEach((s, i) => { s.cup = next[i]; s.back = 0; });
    this.palmSide = P.palmSide;
    if (P.palmSide) { this.eye.where = 'hand'; this.eye.hand = P.palmSide; }
    else if (P.eyeCup != null) { this.eye.where = 'cup'; this.eye.pos.copy(slotAt(P.endPerm[P.eyeCup])).setY(EYE_Y); }
    this.shuffle = null;
  }

  // ---------------------------------------------------------------- a cup's pose
  // place a cup mesh: on the mat at (x, z), lifted y, tipped back by `tip`
  // radians about its rear lip (mouth to the players), leaned `lean` along
  // its travel
  _placeCup(c, x, z, { y = 0, tip = 0, lean = 0, leanDir = 1, back = 0 } = {}) {
    const g = this.cups[c];
    const R = 0.038;
    // the rear lip is the pivot of a tip
    const pivotZ = z - R;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-tip, 0, lean * leanDir));
    const off = V(0, 0, R).applyQuaternion(q);
    g.position.set(x, MAT_TOP + y, pivotZ).add(off);
    g.position.z -= back;
    g.quaternion.copy(q);
  }
  // a cup's centre on the mat during a shuffle step (s = progress of the slide)
  _cupInStep(st, cup, s) {
    const p0 = st.cupsBefore[cup];
    if (st.kind === 'pause' || (cup !== st.ca && cup !== st.cb)) return { x: POS_X[p0], z: MAT.z, moving: false };
    const other = cup === st.ca ? st.b : st.a;
    const xa = POS_X[p0], xb = POS_X[other];
    const front = cup === st.front;
    const sgn = front ? 1 : -1;
    if (st.kind === 'feint') {
      // out a third of the way and back
      const u = Math.sin(clamp(s, 0, 1) * Math.PI) * 0.34;
      return { x: xa + (xb - xa) * u, z: MAT.z + sgn * st.depth * Math.sin(u * Math.PI), moving: s > 0 && s < 1, front };
    }
    return { x: xa + (xb - xa) * s, z: MAT.z + sgn * st.depth * Math.sin(s * Math.PI), moving: s > 0 && s < 1, front };
  }

  // ---------------------------------------------------------------- frame
  update(dt, t) {
    if (!this.on) { this.frame = null; return; }
    this.time = t;
    // (a frame count and its length, for the hands' own easing in dealerPose)
    this.frameNo = (this.frameNo || 0) + 1;
    this.dt = clamp(dt, 0, 0.1);
    // the action running now (one that has run its course gives way)
    while (this.act && now() - this.act.t0 >= this.act.dur) this._finish(this.act);
    const F = { R: null, L: null, lean: 0, yaw: 0, look: null };
    let eyeSet = false;
    // the cups at rest first; an action moves the ones it has
    const restCup = (pos) => {
      const sl = this.slots[pos];
      this._placeCup(sl.cup, POS_X[pos], MAT.z, { back: sl.back * 0.075 });
    };
    [0, 1, 2].forEach(restCup);
    try {
      if (this.shuffle) eyeSet = this._shuffleFrame(F);
      else if (this.act) eyeSet = this['_' + this.act.kind + 'Frame'](this.act, now() - this.act.t0, F);
    } catch (err) {
      // never take the room down with it: everything to where it ends up
      // (and said once, for whoever is looking)
      if (!this._warned) { this._warned = true; console.warn('shells: frame failed', err); }
      this._flush();
      F.R = F.L = null;
      eyeSet = false;
    }
    // the palmed eye rests in his curled fingers while the bets go down
    if (!this.shuffle && !this.act && this.palmSide) {
      const s = this.palmSide;
      F[s] = { kind: 'rest', curl: HOLDC, thumb: 0.55 };
    }
    if (!eyeSet) {
      if (this.eye.where === 'hand') { /* attachDealer puts it in his fingers */ }
      else this.eyeG.position.copy(this.eye.pos);
    }
    this.frame = F;
    this._eyeLook(dt, t);
  }

  // the eye looks at you (whoever's screen this is), drifting, darting now and then
  _eyeLook(dt, t) {
    const cam = this.cast.camEye || V(0, 1.2, 1);
    const p = this.eyeG.position;
    const dir = cam.clone().sub(p).normalize();
    // a dart to one side, a slow drift back
    const dart = Math.sin(t * 0.37) > 0.93 ? Math.sin(t * 9) * 0.35 : 0;
    dir.x += Math.sin(t * 0.7) * 0.06 + dart; dir.y += Math.sin(t * 0.53) * 0.04;
    if (this.eye.where === 'bowl') dir.y += 0.35;   // in the bowl it looks up out of it
    if (this._lookOverride) dir.copy(this._lookOverride);
    dir.normalize();
    this.eye.look.lerp(dir, Math.min(1, dt * 5)).normalize();
    this.eyeG.quaternion.setFromUnitVectors(V(0, 0, 1), this.eye.look);
    this._lookOverride = null;
  }

  // a hand's grip on a cup (mesh index ci), however the cup stands: the
  // fingertips on the side of it away from his shoulder near its crown, the
  // fingers draped over from above (a tipped cup: on its upturned side)
  _grip(side, ci, { high = 0.5, curl = CLAW, thumb = 0.55 } = {}) {
    const g = this.cups[ci];
    const Yc = V(0, 1, 0).applyQuaternion(g.quaternion);
    const C = g.position;
    const sh = SHOULDER[side];
    const hd = V(C.x - sh.x, 0, C.z - sh.z).normalize();
    const h = 0.044 + high * 0.022;
    const n0 = hd.clone().addScaledVector(Yc, -hd.dot(Yc));
    const nu = V(0, 1, 0).addScaledVector(Yc, -Yc.y);
    const w = clamp(Math.acos(clamp(Yc.y, -1, 1)) / 0.7, 0, 1);
    const N = n0.normalize().multiplyScalar(1 - w);
    if (nu.lengthSq() > 1e-6) N.addScaledVector(nu.normalize(), w);
    N.normalize();
    const tip = C.clone().addScaledVector(Yc, h).addScaledVector(N, cupR(h) + 0.004);
    const down = 0.45 + high * 0.35 + w * 0.3;
    const Z = V(hd.x, -down, hd.z).normalize();
    return { kind: 'claw', tip, F: frameZY(Z, V(0, 1, 0)), curl, thumb };
  }
  _pinch(P, toward, curl = PINCH, thumb = 0.95) { return { kind: 'pinch', P: P.clone(), toward: toward.clone(), curl, thumb }; }

  // ---- the show
  _showFrame(a, t, F) {
    // (the server's show is 4.6 s; a shorter one is played faster)
    t *= 4.6 / Math.max(1, a.dur);
    const start = a.start;
    const slot = slotAt(start);
    F.lean = 0.3; F.yaw = 0.04;
    F.look = this.eyeG.position.clone();
    // held up where the whole table sees it, clear of where his right works
    const up = V(start === 0 ? 0.1 : 0.04, TT + 0.23, -0.71);
    const bowlUp = BOWL_EYE.clone().add(V(0, 0.07, 0));
    // where it goes down: on the leather in front of the cup
    const D = V(slot.x, EYE_Y, MAT.z + 0.095);
    const Dup = D.clone().add(V(0, 0.07, 0.02));
    // ---- the left hand and the eye: the bowl, up to the table, down on the mat
    let P, curl = PINCH, thumb = 0.95, kind = 'pinch', eyeIn = false;
    if (t < 0.6) {
      P = REST.L.clone().lerp(bowlUp, seg(t, 0, 0.42)).lerp(BOWL_EYE, seg(t, 0.4, 0.6));
      curl = lerpArr(OPEN, PINCH, seg(t, 0.35, 0.6)); thumb = 0.3 + 0.65 * seg(t, 0.35, 0.6);
    } else if (t < 1.25) {
      P = BOWL_EYE.clone().lerp(bowlUp, seg(t, 0.6, 0.82)).lerp(up, seg(t, 0.75, 1.25));
      eyeIn = true;
      if (t > 1.0) kind = 'present';
    } else if (t < 2.3) {
      // held up for everyone, turned a little this way and that; the eye looks round the table
      const w = t - 1.25;
      P = up.clone().add(V(Math.sin(w * 2.4) * 0.018, Math.sin(w * 3.3) * 0.006, 0));
      eyeIn = true; kind = 'present';
      const sweep = Math.sin((w / 1.05) * Math.PI * 1.5);
      this._lookOverride = V(sweep * 0.9, -0.1, 1).normalize();
    } else if (t < 2.8) {
      P = up.clone().lerp(Dup, seg(t, 2.3, 2.65)).lerp(D, seg(t, 2.6, 2.8));
      eyeIn = true;
    } else {
      // let go, and away
      P = D.clone().lerp(Dup, seg(t, 2.8, 3.1));
      curl = lerpArr(PINCH, OPEN, seg(t, 2.8, 3.0)); thumb = 0.95 - 0.6 * seg(t, 2.8, 3.0);
    }
    // the hand that put the eye down slides the cup over it (one hand, as a
    // street operator works; the other keeps out of its way)
    const slider = 'L';
    F.L = t < 3.1 ? (kind === 'present' ? { kind: 'present', P, toward: V(start === 0 ? -0.2 : -0.35, 0, 1), curl, thumb } : this._pinch(P, V(-0.15, 0, 1), curl, thumb)) : null;
    if (t >= 0.6) this._once(a.key + 'eyeUp', 'eyeUp', BOWL.x);
    // ---- the cup slides out over the eye and draws it back home
    const c = this.slots[start].cup;
    const out = seg(t, 3.05, 3.45) * (1 - seg(t, 3.6, 4.05));
    const ride = t < 3.5 ? Math.sin(seg(t, 3.05, 3.45) * Math.PI) : 0;
    const cz = MAT.z + 0.095 * out;
    // the front lip lifts a hair as it rides up over the eye
    this._placeCup(c, slot.x, cz, { tip: -0.12 * ride, y: 0.002 * ride });
    if (t >= 3.05) this._once(a.key + 'out', 'shellSlide', slot.x, { g: 0.7 });
    if (t >= 3.6) this._once(a.key + 'back', 'shellSlide', slot.x, { g: 0.55 });
    if (slider === 'R' && t > 2.3 && t < 4.3) {
      const reach = seg(t, 2.3, 2.85) * (1 - seg(t, 4.08, 4.3));
      const cl = this._grip('R', c, { high: 0.85 });
      cl.k = reach;
      if (reach < 1) cl.tip.lerp(REST.R.clone().add(V(0, 0.06, 0.05)), 1 - reach).add(V(0, Math.sin(reach * Math.PI) * 0.03, 0));
      F.R = cl;
    } else if (slider === 'L' && t >= 2.95 && t < 4.3) {
      // from letting go of the eye straight up onto the cup's crown
      const reach = seg(t, 2.95, 3.08) * (1 - seg(t, 4.08, 4.3));
      const cl = this._grip('L', c, { high: 0.85 });
      cl.k = 1;
      cl.tip = Dup.clone().lerp(cl.tip, reach);
      if (t > 4.08) cl.tip.y += seg(t, 4.08, 4.3) * 0.07;
      cl.curl = lerpArr(OPEN, CLAW, reach);
      F.L = cl;
    }
    // ---- the eye
    if (eyeIn) this.eye.where = 'handL';
    else if (t >= 2.8) {
      this._once(a.key + 'eyeDown', 'eyeDown', slot.x);
      if (t < 3.4) { this.eye.where = 'mat'; this.eye.pos.copy(D); }
      else { this.eye.where = 'cup'; this.eye.pos.set(slot.x, EYE_Y, cz); }
    }
    return eyeIn;
  }

  // ---- the shuffle
  _shuffleFrame(F) {
    const sh = this.shuffle, P = sh.plan, T = now() - sh.t0;
    const steps = P.steps;
    if (!steps.length) return false;
    // which step (before the first: the hands coming to their first cups)
    let i = steps.findIndex((s) => T < s.t1);
    if (i < 0) i = steps.length;          // after the last
    // every cup where it is now
    const cupsBefore = (k) => (k === 0 ? [0, 1, 2] : steps[k - 1].perm);
    const meshOf = (cup) => sh.meshAt[cup];
    const st = steps[Math.min(i, steps.length - 1)];
    st.cupsBefore = cupsBefore(Math.min(i, steps.length - 1));
    let s = 0, reachK = 1;
    if (i < steps.length) {
      const r = reachOf(st);
      const tt = T - st.t0;
      reachK = T < 0 ? 0 : clamp(tt / r, 0, 1);
      s = tt <= r ? 0 : ease((tt - r) / (st.d - r));
    } else s = 1;
    const pos = {};
    for (let cup = 0; cup < 3; cup++) {
      const p = this._cupInStep(st, cup, s);
      pos[cup] = p;
      // a cup in motion leans a little into its travel, and the one being
      // palmed lifts a hair at its rear lip
      let tip = 0;
      if (st.palm && cup === st.eyeCup && i < steps.length) tip = Math.sin(clamp((s - 0.2) / 0.45, 0, 1) * Math.PI) * 0.16;
      const lean = p.moving ? Math.sin(s * Math.PI) * 0.06 : 0;
      this._placeCup(meshOf(cup), p.x, p.z, { tip, lean, leanDir: POS_X[st.b] > POS_X[st.a] ? -1 : 1 });
    }
    // sounds: each move once, as its cups start to slide
    if (i < steps.length && st.kind !== 'pause' && s > 0.02 && T - st.t0 < st.d) {
      this._once('sh' + sh.id + ':' + i, 'shellSlide', (POS_X[st.a] + POS_X[st.b]) / 2, { g: st.kind === 'feint' ? 0.6 : 1 });
      if (st.eyeCup != null && (st.eyeCup === st.ca || st.eyeCup === st.cb) && !st.palm && s > 0.45) this._once('tk' + sh.id + ':' + i, 'eyeTick', pos[st.eyeCup].x);
    }
    // the hands
    const grip = (side, cup) => {
      const moving = st.kind !== 'pause' && (cup === st.ca || cup === st.cb);
      // where the arms cross, the front hand rides high on its cup (over
      // the back one), the back hand low
      return this._grip(side, meshOf(cup), { high: moving ? (cup === st.front ? 0.9 : 0.15) : 0.5 });
    };
    for (const side of ['R', 'L']) {
      const cup = st.cups[side];
      if (cup == null) { F[side] = null; continue; }
      const now_ = grip(side, cup);
      // the reach from the cup it held last
      const prev = st.from[side];
      if (i < steps.length && reachK < 1) {
        let from;
        if (prev == null) from = { tip: REST[side].clone().add(V(0, 0.07, 0.1)) };
        else from = this._grip(side, meshOf(prev));
        const k = ease(reachK);
        now_.tip = from.tip.clone().lerp(now_.tip, k);
        // up off the leather on the way across (not for the same cup)
        if (prev !== cup) now_.tip.y += Math.sin(k * Math.PI) * 0.035;
        now_.curl = lerpArr(OPEN, CLAW, k);
      }
      // after the last move: the hands come away
      if (i >= steps.length) {
        const k = seg(T - P.len, 0.25, 0.75);
        now_.tip.lerp(REST[side].clone().add(V(0, 0.07, 0.1)), k);
        now_.curl = lerpArr(CLAW, this.palmSide === side || st.palmed === side ? HOLDC : RESTC, k);
        if (k >= 1) { F[side] = st.palmed === side ? { kind: 'rest', curl: HOLDC, thumb: 0.55 } : null; continue; }
      }
      if (st.palmed === side) now_.curl = [now_.curl[0], now_.curl[1], Math.max(now_.curl[2], 1.15), Math.max(now_.curl[3], 1.25)];
      F[side] = now_;
    }
    F.lean = 0.42; F.yaw = clamp(((F.R && F.R.tip ? F.R.tip.x : 0) + (F.L && F.L.tip ? F.L.tip.x : 0)) * 0.6, -0.15, 0.15);
    F.look = V(MAT.x, MAT_TOP + 0.03, MAT.z);
    // the eye: under its cup, or (palmed) on its way into his fingers
    const palmedYet = st.palmed && (i > steps.indexOf(steps.find((x) => x.palm)) || (i === steps.findIndex((x) => x.palm) && s > 0.62));
    if (st.palmed && palmedYet) { this.eye.where = 'hand'; this.eye.hand = st.palmed; return true; }
    const ps = steps.find((x) => x.palm);
    if (ps && i === steps.indexOf(ps) && s > 0.2) {
      // out from under the rear lip, up the back of the cup into his fingers
      const c = pos[ps.eyeCup];
      const k = clamp((s - 0.2) / 0.42, 0, 1);
      const lip = V(c.x, EYE_Y, c.z - 0.038 - EYE_R * 0.7);
      const under = V(c.x, EYE_Y, c.z);
      const p = k < 0.45 ? under.lerp(lip, ease(k / 0.45)) : lip;
      this.eye.where = 'palming'; this.eye.hand = ps.palmSide; this.eye.palmK = k < 0.45 ? 0 : ease((k - 0.45) / 0.55);
      this.eye.pos.copy(p);
      this._once('pm' + sh.id, 'eyeTick', c.x, { g: 0.5 });
      return false;   // attachDealer finishes the path into the hand
    }
    const ec = P.steps[0] ? this._eyeCupAt(i, steps) : null;
    if (ec != null) { this.eye.where = 'cup'; const c = pos[ec]; this.eye.pos.set(c.x, EYE_Y, c.z); }
    return false;
  }
  _eyeCupAt(i, steps) {
    const st = steps[Math.min(i, steps.length - 1)];
    return st.eyeCup;
  }

  // ---- a cup lifted at the reveal
  _liftFrame(a, t, F) {
    const pos = a.pos, sl = this.slots[pos], slot = slotAt(pos);
    // which hand: the one with the eye (a load), else the nearer
    let side = a.load && this.palmSide ? this.palmSide : pos === 0 ? 'R' : pos === 2 ? 'L' : (a.n % 2 ? 'L' : 'R');
    if (a.load && !this.palmSide && this.eye.where === 'hand') side = this.eye.hand;
    a.side = side;
    const D = a.dur - 0.35;                     // the lift itself
    const u = t / D;
    // up: tipped back on the rear lip, mouth to the players
    const up = seg(u, 0.26, 0.45) * (1 - seg(u, 0.76, 0.98));
    const back = a.eye ? seg(u, 0.78, 0.98) : 0;
    this._placeCup(sl.cup, slot.x, slot.z, { tip: up * 1.12, y: up * 0.012, back: back * 0.075 });
    if (u >= 0.27) this._once(a.key + 'lift', 'shellLift', slot.x);
    if (u >= 0.97) this._once(a.key + 'down', 'shellDown', slot.x);
    // the hand: to the crown, up with it, down, away
    const cl = this._grip(side, sl.cup, { high: 0.7 });
    const reach = seg(u, 0, 0.24), away = t > D ? seg(t, D, a.dur) : 0;
    const restP = REST[side].clone().add(V(0, 0.07, 0.1));
    cl.tip = restP.clone().lerp(cl.tip, reach).lerp(restP, away);
    if (reach < 1) cl.tip.y += Math.sin(reach * Math.PI) * 0.04;
    const holding = this.palmSide === side || (this.eye.where === 'hand' && this.eye.hand === side);
    cl.curl = lerpArr(holding ? HOLDC : OPEN, CLAW, reach * (1 - away));
    F[side] = cl;
    F.lean = 0.4; F.yaw = clamp(slot.x * 0.6, -0.12, 0.12); F.look = slot.clone().add(V(0, 0.03, 0));
    // the other hand: holding the eye still, at rest
    const other = side === 'R' ? 'L' : 'R';
    if (this.palmSide === other) F[other] = { kind: 'rest', curl: HOLDC, thumb: 0.55 };
    // the eye
    if (a.eye) {
      if (a.load && (this.palmSide || this.eye.where === 'hand')) {
        // in under the rear lip as the cup comes up
        if (u < 0.22) { this.eye.where = 'hand'; this.eye.hand = side; return false; }
        const k = clamp((u - 0.22) / 0.16, 0, 1);
        const hand = this._handEye || slot.clone().add(V(0, 0.06, -0.08));
        const lip = V(slot.x, EYE_Y + 0.004, slot.z - 0.036);
        const p = k < 0.6 ? hand.clone().lerp(lip, ease(k / 0.6)) : lip.lerp(V(slot.x, EYE_Y, slot.z), ease((k - 0.6) / 0.4));
        this.eye.where = 'mat'; this.eye.hand = null;
        this.eyeG.position.copy(p); this.eye.pos.copy(p);
        if (k >= 1) this.palmSide = null;
        if (k > 0.5) this._once(a.key + 'eyeDown', 'eyeDown', slot.x, { g: 0.4 });
        return true;
      }
      this.eye.where = 'mat'; this.eye.pos.copy(slot).setY(EYE_Y);
      if (u >= 0.4) this._once(a.key + 'seen', 'eyeSeen', slot.x);
    }
    return false;
  }

  // ---- the eye back into the bowl
  _returnFrame(a, t, F) {
    const u = t / a.dur;
    F.lean = 0.32; F.yaw = 0.08; F.look = this.eyeG.position.clone();
    const bowlUp = BOWL_EYE.clone().add(V(0, 0.08, 0.01));
    const pos = this.revealed != null ? this.revealed : a.eyeAt;
    const inHand = this.eye.where === 'hand' ? this.eye.hand : null;
    let eyeSet = false;
    if (inHand) {
      const from = (this._handEye || REST[inHand].clone()).clone();
      let carry = 'L', t0 = 0;
      if (inHand === 'R') {
        // the right has it, the bowl is on his left: finger and thumb to
        // finger and thumb in front of him, and the left takes it on
        const meet = V(0.06, TT + 0.1, -0.8);
        const Pr = from.clone().lerp(meet, seg(u, 0.03, 0.28));
        const open = seg(u, 0.32, 0.4);
        // (out of the curl of his fingers into finger and thumb on the way)
        const roll = seg(u, 0.03, 0.15);
        if (u < 0.45) F.R = this._pinch(open > 0 ? meet.clone().add(V(-0.02 * open, 0.02 * open, -0.01 * open)) : Pr, V(0.8, 0, 0.6).normalize(), lerpArr(lerpArr(HOLDC, PINCH, roll), OPEN, open), 0.55 + 0.4 * roll - 0.5 * open);
        const Pl = REST.L.clone().lerp(meet, seg(u, 0.1, 0.3));
        if (u < 0.31) {
          F.L = this._pinch(Pl, V(-0.8, 0, 0.6).normalize(), lerpArr(OPEN, PINCH, seg(u, 0.22, 0.31)), 0.4 + 0.55 * seg(u, 0.22, 0.31));
          if (u < 0.12) { this.eye.where = 'hand'; this.eye.hand = 'R'; } else { this.eye.where = 'handR'; eyeSet = true; }
          if (u > 0.29) this._once(a.key + 'pass', 'eyeTick', meet.x, { g: 0.35 });
          this._returnCup(a, u, F, pos);
          return eyeSet;
        }
        t0 = 0.31;
        from.copy(meet);
      }
      // from his fingers up and over into the bowl
      const side = carry;
      const k = (x) => t0 + (1 - t0) * x;     // the rest of the time, shared out as before
      const P = from.clone().lerp(bowlUp, seg(u, k(0.05), k(0.5))).lerp(BOWL_EYE.clone().add(V(0, 0.02, 0)), seg(u, k(0.45), k(0.6)));
      if (u < k(0.6)) { F[side] = this._pinch(P, V(inHand === 'R' ? -0.5 : 0, 0, 1), PINCH, 0.95); this.eye.where = 'hand' + side; eyeSet = true; }
      else {
        this.eye.where = 'bowl'; this.eye.pos.copy(BOWL_EYE); this.palmSide = null; this.eye.hand = null;
        F[side] = this._pinch(BOWL_EYE.clone().add(V(0, 0.03 + 0.05 * seg(u, k(0.6), k(0.8)), 0)), V(0, 0, 1), lerpArr(PINCH, OPEN, seg(u, k(0.6), k(0.75))), 0.4);
        this._once(a.key + 'bowl', 'eyeBowl', BOWL.x);
      }
      if (u > k(0.85)) F[side] = null;
      this._returnCup(a, u, F, pos);
      return eyeSet;
    }
    if (pos == null && this.eye.where === 'cup') {
      // nobody bet: it is still under the cup the shuffle left it in
      let best = 0;
      for (let k = 1; k < 3; k++) if (Math.abs(POS_X[k] - this.eye.pos.x) < Math.abs(POS_X[best] - this.eye.pos.x)) best = k;
      a.eyeAt = best;
      return this._returnFrame(a, t, F);
    }
    if (pos == null) { this._returnCup(a, u, F, null); return false; }
    const slot = slotAt(pos);
    const at = V(slot.x, EYE_Y, slot.z);
    // a cup still over it (nobody bet): tipped back first
    const covered = this.slots[pos].back === 0 && !this.liftedSet.has(pos);
    if (covered) {
      const up = seg(u, 0.0, 0.2) * (1 - seg(u, 0.55, 0.75));
      const sl = this.slots[pos];
      this._placeCup(sl.cup, slot.x, slot.z, { tip: up * 1.05, y: up * 0.006 });
      const cl = this._grip('R', sl.cup, { high: 0.7 });
      const restP = REST.R.clone().add(V(0, 0.07, 0.1));
      cl.tip = restP.clone().lerp(cl.tip, seg(u, 0, 0.12) * (1 - seg(u, 0.78, 0.95)));
      F.R = u < 0.97 ? cl : null;
      if (u > 0.12) this._once(a.key + 'lift', 'shellLift', slot.x);
      if (u > 0.74) this._once(a.key + 'down', 'shellDown', slot.x);
    } else this._returnCup(a, u, F, pos);
    // the left hand takes it up and drops it in the bowl
    const t0 = covered ? 0.18 : 0.0;
    let P, curl = PINCH, thumb = 0.95;
    const above = at.clone().add(V(0, 0.07, 0.01));
    if (u < t0 + 0.22) { P = REST.L.clone().lerp(above, seg(u, t0, t0 + 0.16)).lerp(at, seg(u, t0 + 0.14, t0 + 0.22)); curl = lerpArr(RESTC, PINCH, seg(u, t0 + 0.12, t0 + 0.22)); thumb = 0.2 + 0.75 * seg(u, t0 + 0.12, t0 + 0.22); this.eye.pos.copy(at); this.eye.where = 'mat'; }
    else if (u < t0 + 0.6) { P = at.clone().lerp(above, seg(u, t0 + 0.22, t0 + 0.32)).lerp(bowlUp, seg(u, t0 + 0.3, t0 + 0.5)).lerp(BOWL_EYE.clone().add(V(0, 0.02, 0)), seg(u, t0 + 0.5, t0 + 0.6)); this.eye.where = 'handL'; eyeSet = true; }
    else {
      this.eye.where = 'bowl'; this.eye.pos.copy(BOWL_EYE);
      this._once(a.key + 'bowl', 'eyeBowl', BOWL.x);
      P = BOWL_EYE.clone().add(V(0, 0.03 + 0.05 * seg(u, t0 + 0.6, t0 + 0.75), 0)).lerp(REST.L, seg(u, t0 + 0.7, 1));
      curl = lerpArr(PINCH, RESTC, seg(u, t0 + 0.6, t0 + 0.72)); thumb = 0.95 - 0.75 * seg(u, t0 + 0.6, t0 + 0.72);
    }
    F.L = u < 0.97 ? this._pinch(P, V(0, 0, 1), curl, thumb) : null;
    return eyeSet;
  }
  // the cup set down behind the eye slides forward into its place again
  _returnCup(a, u, F, pos) {
    const p = pos != null ? pos : this.slots.findIndex((s) => s.back > 0);
    if (p < 0 || !this.slots[p].back) return;
    const sl = this.slots[p], slot = slotAt(p);
    const k = seg(u, 0.35, 0.75);
    this._placeCup(sl.cup, slot.x, slot.z, { back: 0.075 * (1 - k) });
    if (u >= 0.98) sl.back = 0;
    if (u > 0.36) this._once(a.key + 'slide', 'shellSlide', slot.x, { g: 0.5 });
    if (F.R) return;
    const cl = this._grip('R', sl.cup, { high: 0.3 });
    const restP = REST.R.clone().add(V(0, 0.07, 0.1));
    cl.tip = restP.clone().lerp(cl.tip, seg(u, 0.2, 0.35) * (1 - seg(u, 0.78, 0.95)));
    F.R = u < 0.97 ? cl : null;
  }

  // ---------------------------------------------------------------- the dealer's body
  // Called by Cast: his torso and arms (model space) for what he is doing
  // with the cups and the eye; null when he is free.
  dealerPose(m, toM, dirM) {
    if (!this.on || !this.frame) return null;
    const F = this.frame;
    const out = { lean: F.lean, yaw: F.yaw, look: F.look, src: this };
    let any = false;
    for (const side of ['R', 'L']) {
      let A = F[side];
      const E = this.eng[side];
      // not asked for last frame (another pose had him, or the page slept):
      // whatever the hand does now, it starts from where it is
      const stale = E.frame !== this.frameNo - 1 && E.frame !== this.frameNo;
      const dt = stale ? 0 : this.dt;
      E.frame = this.frameNo;
      if (!A) {
        // let go: back to his resting place on the felt, not in one jump
        if (!E.out || stale) { E.out = null; E.kind = null; E.k = 0; continue; }
        E.out.k = Math.min(1, E.out.k + dt / 0.45);
        if (E.out.k >= 1) { E.out = null; E.kind = null; E.k = 0; continue; }
        const rest = this.restWorld(m, side);
        const ek = ease(E.out.k);
        const W = E.out.W.clone().lerp(rest, ek);
        // (up over whatever is on the mat between, not through it)
        W.y += Math.sin(ek * Math.PI) * 0.1;
        const arm = armOf(side, W, null, lerpArr(E.out.curl, RESTC, ek), E.out.thumb + (0.25 - E.out.thumb) * ek, 0.12, dirM, toM);
        arm.fromQ = E.out.q; arm.blend = 0; arm.restK = ek;
        out[side] = arm; any = true;
        continue;
      }
      // a hand taken up from whatever it was doing, or changing what it
      // does, travels there from where it is rather than jumping
      if (stale || E.kind !== A.kind || E.k === 0) {
        E.from = this.handWorld(m, side).wrist;
        E.fromQ = m.bones.find((b) => b.name === 'hand' + side).quaternion.clone();
        E.k = 0;
      }
      E.kind = A.kind;
      E.k = Math.min(1, E.k + Math.max(dt, 1 / 240) / 0.28);
      const ek = ease(E.k);
      const from = (W) => (E.from && ek < 1 ? E.from.clone().lerp(W, ek) : W);
      let arm;
      if (A.kind === 'claw') {
        // the wrist that puts the index fingertip on the cup (Cast then
        // measures the real fingertip and moves the wrist until it is there)
        const W = A.tip.clone().addScaledVector(A.F.Z, -0.15 * DS).addScaledVector(A.F.Y, 0.03 * DS);
        arm = armOf(side, from(W), A.F, A.curl, A.thumb, 0.12, dirM, toM);
        arm.tip = A.tip.clone(); arm.tipK = ek * (A.k ?? 1);
      } else if (A.kind === 'pinch' || A.kind === 'present') {
        let Fr;
        if (A.kind === 'present') {
          // held out to the table: fingers out toward the players and a
          // little up, palm up, the eye between finger and thumb at their tips
          Fr = frameZY(V(A.toward.x * 0.3, 0.32, 1), V(0, -1, 0.15));
        } else {
          const Z = V(A.toward.x * 0.5, -0.8, A.toward.z * 0.5).normalize();
          Fr = frameZY(Z, V(A.toward.x * 0.6, 0.8, A.toward.z * 0.6));
        }
        const off = Fr.Z.clone().multiplyScalar(0.085 * DS).addScaledVector(Fr.Y, -0.02 * DS).addScaledVector(Fr.X, 0.012 * DS);
        const W = A.P.clone().sub(off);
        arm = armOf(side, from(W), Fr, A.curl, A.thumb, 0.1, dirM, toM);
        arm.pinch = A.P.clone(); arm.tipK = ek;
        if (A.kind === 'pinch') arm.natural = { bend: A.bend ?? 0.75, toward: A.toward.clone() };
      } else {
        // at rest on the felt, the fingers curled over what they hide
        const W = (A.at || this.restWorld(m, side)).clone();
        arm = armOf(side, from(W), null, A.curl, A.thumb, 0.1, dirM, toM);
        arm.restK = 1;
      }
      arm.blend = ek;
      if (ek < 1) arm.fromQ = E.fromQ;
      out[side] = arm; any = true;
      E.curl = A.curl; E.thumb = A.thumb ?? 0.3; E.posed = true;
    }
    return any ? out : null;
  }
  // where his hand lies at rest (Cast's resting place, in the world)
  restWorld(m, side) {
    const r = this.cast && this.cast._restM && this.cast._restM[side];
    if (!r) return REST[side].clone();
    m.root.updateMatrixWorld(true);
    return m.root.localToWorld(r.clone());
  }
  // after his arms are posed: the eye goes where his fingers are
  attachDealer(m) {
    if (!this.on) return;
    // where each hand he is working really ended up (for the way back to rest when he lets go)
    for (const side of ['R', 'L']) {
      const E = this.eng[side];
      if (!E.posed) continue;
      E.posed = false;
      E.out = { k: 0, W: this.handWorld(m, side).wrist, curl: E.curl, thumb: E.thumb, q: m.bones.find((b) => b.name === 'hand' + side).quaternion.clone() };
    }
    const w = this.eye.where;
    if (w === 'handL' || w === 'handR') {
      // between finger and thumb
      this.eyeG.position.copy(this.pinchWorld(m, w.slice(4)));
      this.eye.pos.copy(this.eyeG.position);
    } else if (w === 'hand' && this.eye.hand) {
      // curled in under the last fingers: a glint of it between them
      const p = this._palmPoint(m, this.eye.hand);
      this._handEye = p.clone();
      this.eyeG.position.copy(p);
    } else if (w === 'palming' && this.eye.hand) {
      const p = this._palmPoint(m, this.eye.hand);
      this._handEye = p.clone();
      // up the back of the cup and into his fingers
      const k = ease(this.eye.palmK || 0);
      const mid = this.eye.pos.clone().add(V(0, 0.05, -0.01));
      const q = this.eye.pos.clone().lerp(mid, Math.min(1, k * 2)).lerp(p, Math.max(0, k * 2 - 1));
      this.eyeG.position.copy(q);
    } else if (this.palmSide) this._handEye = this._palmPoint(m, this.palmSide);
  }
  _palmPoint(m, side) {
    const h = this.handWorld(m, side);
    return h.wrist.clone().addScaledVector(h.Z, 0.07 * h.s).addScaledVector(h.Y, -0.032 * h.s);
  }

  // a model's hand in the world: wrist and frame (X thumb, Y back, Z fingers)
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
  pinchWorld(m, side) {
    const tip = (f) => {
      const j2 = m.bones.find((b) => b.name === f + '2' + side).getWorldPosition(V());
      const j3 = m.bones.find((b) => b.name === f + '3' + side).getWorldPosition(V());
      return j3.clone().addScaledVector(j3.clone().sub(j2), 0.8);
    };
    return tip('thumb').add(tip('index')).multiplyScalar(0.5);
  }
  tipWorld(m, side, f = 'index') {
    const j2 = m.bones.find((b) => b.name === f + '2' + side).getWorldPosition(V());
    const j3 = m.bones.find((b) => b.name === f + '3' + side).getWorldPosition(V());
    return j3.clone().addScaledVector(j3.clone().sub(j2), 0.9);
  }

  // where a place's cup stands (for the players pointing at it)
  cupWorld(pos) { return slotAt(pos).add(V(0, CUP_H * 0.6, 0)); }
}
