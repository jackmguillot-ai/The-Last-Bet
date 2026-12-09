// Hand3D: your own body in your chair, in first person. The sculpted model
// sits where every other player sits (its head hidden: the camera is in it),
// leans and breathes with you, plays your emotes, and works your cards the
// same way everyone else at the table works theirs: the cards lie on the
// felt in front of you (world/table3d.js), and when you peek or show, your
// right hand goes where the table says it must (Cast.cardHand).
//
// hit() says which of your cards is under the pointer, so a click on the
// card on the felt does the obvious thing.
import * as THREE from '../vendor/three/three.module.js';
import { HandLife } from './handLife.js';

const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export class Hand3D {
  constructor(world, cast, table) {
    this.world = world;
    this.cast = cast;
    this.table = table;
    this.seat = null;        // your chair (absolute seat), or null standing
    this.time = 0;
    this.emote = null; this.lean = 0;
    this.st = { L: {}, R: {} };
    // your fingers travel between grips and live while free, like everyone's
    this.hl = { L: new HandLife(7), R: new HandLife(13) };
  }

  update(dt, t, { seat = null, emote = null, lean = 0 } = {}) {
    this.time = t;
    this.seat = seat;
    this.emote = emote; this.lean = lean;
  }

  // what your right hand is doing with your cards right now (null: nothing)
  get action() { return this.seat == null ? null : this.table.action(this.seat); }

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

  // ---------------------------------------------------------------- posing your body
  pose(rec, dt) {
    if (!rec) return;
    const m = rec.model;
    m.reset();
    m.hideHead(true);
    const t = this.time, e = this._emoteK();
    const breath = Math.sin(t * 1.6);
    m.rot('spine', 0.05 + this.lean * 0.15 + breath * 0.006, 0, 0);
    m.rot('chest', 0.04 + this.lean * 0.1 + breath * 0.01, 0, 0);
    m.root.updateMatrixWorld(true);
    const bindL = V(...m.bind.handL), bindR = V(...m.bind.handR);
    // left: flat on the felt, beside the cards
    const tL = bindL.clone().add(V(e.spread * 0.07, e.lift + e.laugh, this.lean * 0.06));
    // right: rest, or working a card
    let tR = bindR.clone().add(V(-e.spread * 0.07, e.lift + e.knock + e.laugh, this.lean * 0.06 - e.knock * 0.3));
    let curlR = [0.15, 0.2, 0.22, 0.25], thumbR = 0.1;
    const act = this.action;
    let pinned = false;
    if (act) {
      const h = this.cast.cardHand(m, act, tR);
      tR = h.target; curlR = h.curl; thumbR = h.thumb;
      pinned = act.w > 0.98;
    }
    // blackjack: hit / stand, the same signal everyone else makes
    const e0 = this.emote;
    const bjg = !act && e0 && (e0.kind === 'bjhit' || e0.kind === 'bjstand') ? this.cast.bjGesture(m, this.seat, { kind: e0.kind, t: e0.t, dur: e0.dur }, tR) : null;
    if (bjg) { tR = bjg.target; curlR = bjg.curl; thumbR = bjg.thumb; pinned = bjg.w > 0.9; }
    const pL = this._spring(this.st.L, tL, dt, false);
    const pR = this._spring(this.st.R, tR, dt, pinned);
    m.reach('L', pL, V(0.8, -1, -0.3).normalize());
    m.reach('R', pR, V(-0.8, -1, -0.3).normalize());
    if (e.spread > 0.05) { m.rot('handL', 0, 0, -e.spread * 1.2); m.rot('handR', 0, 0, e.spread * 1.2); }
    const dtc = Math.min(dt, 0.05);
    const fl = this.hl.L.step(dtc, t, [0.12, 0.15, 0.18, 0.2], 0.1, 0.3, { idle: 1 });
    m.fingers('L', fl.curl, fl.thumb, fl.spread);
    const knocking = this.emote && this.emote.kind === 'knock';
    if (knocking) { curlR = [1.4, 1.5, 1.5, 1.4]; thumbR = 0.9; }
    if (bjg) m.rot('handR', bjg.pitch, 0, bjg.roll);
    const busy = !!(act || bjg || knocking);
    const fr = this.hl.R.step(dtc, t, curlR, thumbR, bjg ? 0.05 : 0.2, { idle: busy ? 0 : 1, k: busy ? 1.7 : 1 });
    m.fingers('R', fr.curl, fr.thumb, fr.spread);
    // hands that shake a little when the money is all on one card
    if (act && act.kind === 'peek') {
      const tr = ease(act.w) * 0.012;
      m.rot('handR', Math.sin(t * 19) * tr, 0, Math.sin(t * 13.7) * tr);
    }
  }
  _spring(s, target, dt, pinned) {
    if (!s.p) { s.p = target.clone(); s.v = V(); }
    if (pinned) { s.p.lerp(target, Math.min(1, dt * 22)); s.v.set(0, 0, 0); return s.p; }
    const a = target.clone().sub(s.p).multiplyScalar(150).addScaledVector(s.v, -21);
    s.v.addScaledVector(a, Math.min(dt, 0.033));
    s.p.addScaledVector(s.v, Math.min(dt, 0.033));
    if (!Number.isFinite(s.p.x + s.p.y + s.p.z)) { s.p = target.clone(); s.v.set(0, 0, 0); }
    return s.p;
  }

  // which of your cards on the felt is under a layout point (480x270), or -1
  hit(x, y) { return this.seat == null ? -1 : this.table.hit(this.seat, x, y); }
}
