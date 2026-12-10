// Hands that live. A finger pose handed to CharacterModel.fingers() is a
// target here, not a state: each hand keeps a spring per finger (the index
// a little quicker than the pinky, so a grip closes as a wave and opens the
// same way), one for the thumb and one for the spread. Every change of grip
// travels through the joints: closing on a gun, letting go of a card,
// pinching a round, a fist clenched in fear. A hand at rest is never
// frozen either: a slow drift per finger, and now and then a small habit
// (the thumb rubbing the side of the index, a stretch, one finger tapping,
// a clench and release), more often the more nervous its owner is.
//
//   const hl = new HandLife(seed);
//   const f = hl.step(dt, t, curl, thumb, spread, { idle, tension, snap, k });
//   model.fingers(side, f.curl, f.thumb, f.spread);

import { springS } from './spring.js';

const FK = [520, 470, 430, 390];   // finger stiffness: index → pinky
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// a seeded random stream (each hand has its own habits)
function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
}

export class HandLife {
  constructor(seed = 1) {
    this.r = rng(seed * 2654435761);
    this.ph = this.r() * 50;
    this.c = null; this.v = [0, 0, 0, 0];
    this.th = 0; this.thv = 0;
    this.sp = 0; this.spv = 0;
    this.fid = null;
    this.nextFid = 2 + this.r() * 7;
    this.out = { curl: [0, 0, 0, 0], thumb: 0, spread: 0, fidget: null };
    this._s = { x: 0, v: 0 };
  }

  // place the joints without travel (a cut, a respawn)
  set(curl, thumb, spread) {
    this.c = curl.slice(); this.v = [0, 0, 0, 0];
    this.th = thumb; this.thv = 0; this.sp = spread; this.spv = 0;
  }

  // the habit this hand is making right now, folded into the target
  _fidget(dt, curl, thumb, spread, tension) {
    if (!this.fid) {
      this.nextFid -= dt * (1 + tension * 2.5);
      if (this.nextFid > 0) return [curl, thumb, spread];
      const roll = this.r();
      const kind = tension > 0.5 && roll < 0.5 ? 'clench'
        : roll < 0.3 ? 'rub' : roll < 0.52 ? 'stretch' : roll < 0.78 ? 'tap' : roll < 0.9 ? 'roll' : 'clench';
      const dur = { rub: 1.8, stretch: 1.3, tap: 1.1, roll: 1.4, clench: 1.5 }[kind];
      this.fid = { kind, t: 0, dur };
      this.nextFid = 3.5 + this.r() * 9;
    }
    const f = this.fid;
    f.t += dt;
    const k = f.t / f.dur;
    if (k >= 1) { this.fid = null; return [curl, thumb, spread]; }
    const env = Math.sin(k * Math.PI);
    const c = curl.slice();
    let th = thumb, sp = spread;
    switch (f.kind) {
      case 'rub':      // the thumb worries the side of the index
        c[0] += 0.45 * env; c[1] += 0.2 * env;
        th += env * (0.55 + Math.sin(f.t * 15) * 0.25);
        break;
      case 'stretch':  // fingers straighten and splay, then settle
        for (let i = 0; i < 4; i++) c[i] += (-0.06 - c[i] * 0.7) * env;
        sp += 0.55 * env; th -= 0.1 * env;
        break;
      case 'tap': {    // one finger lifts and taps twice
        const tap = Math.max(0, Math.sin(k * Math.PI * 4));
        c[0] -= 0.35 * env * tap; c[1] += 0.12 * env;
        break;
      }
      case 'roll':     // the fingers roll down in turn, pinky first
        for (let i = 0; i < 4; i++) c[3 - i] += Math.max(0, Math.sin((k * 1.6 - i * 0.14) * Math.PI)) * 0.55 * env;
        break;
      case 'clench':   // a fist, held, let go
        for (let i = 0; i < 4; i++) c[i] += (1.35 - c[i]) * Math.min(1, env * 1.6);
        th += (0.95 - th) * Math.min(1, env * 1.6);
        break;
    }
    f.env = env;
    return [c, th, sp];
  }

  // drive the hand toward a target pose; returns the pose to apply
  //   idle:    the hand is free (drift and habits allowed), 0..1
  //   tension: 0..1, faster habits, clenches, a tremor
  //   snap:    no travel this frame (the caller needs the exact pose)
  //   k:       stiffness scale (more for quick, precise moves)
  step(dt, t, curl, thumb = 0, spread = 0, { idle = 0, tension = 0, snap = false, k = 1 } = {}) {
    dt = Math.min(dt, 1 / 20);
    let c = curl, th = thumb, sp = spread;
    if (idle > 0) {
      const [fc, fth, fsp] = this._fidget(dt, curl, thumb, spread, tension);
      c = fc.map((v, i) => curl[i] + (v - curl[i]) * idle); th = thumb + (fth - thumb) * idle; sp = spread + (fsp - spread) * idle;
      // the slow drift: each finger breathes on its own
      const p = this.ph;
      c = c.map((v, i) => v + idle * 0.07 * (Math.sin(t * (0.5 + i * 0.13) + p + i * 1.7) * 0.7 + Math.sin(t * (1.3 + i * 0.21) + p * 2 + i) * 0.3));
      th += idle * 0.06 * Math.sin(t * 0.61 + p * 3);
      sp += idle * 0.12 * Math.sin(t * 0.37 + p);
    } else if (this.fid) this.fid = null;
    if (tension > 0) {
      // a fine tremor that grows with the fear
      c = c.map((v, i) => v + tension * 0.035 * Math.sin(t * (31 + i * 3.7) + i * 2.1));
      th += tension * 0.03 * Math.sin(t * 27);
    }
    if (snap || !this.c) { this.set(c, th, sp); }
    else {
      // (substepped: one Euler step a frame goes unstable on a long frame
      // and the finger snaps between two poses, frame after frame)
      const S = this._s;
      for (let i = 0; i < 4; i++) {
        const K = FK[i] * k, D = 2 * 0.78 * Math.sqrt(K);
        S.x = this.c[i]; S.v = this.v[i]; springS(S, c[i], dt, K, D); this.c[i] = S.x; this.v[i] = S.v;
      }
      const KT = 460 * k, DT = 2 * 0.8 * Math.sqrt(KT);
      S.x = this.th; S.v = this.thv; springS(S, th, dt, KT, DT); this.th = S.x; this.thv = S.v;
      const KS = 300 * k, DS = 2 * 0.85 * Math.sqrt(KS);
      S.x = this.sp; S.v = this.spv; springS(S, sp, dt, KS, DS); this.sp = S.x; this.spv = S.v;
      if (!Number.isFinite(this.c[0] + this.c[3] + this.th + this.sp)) this.set(c, th, sp);
    }
    const o = this.out;
    for (let i = 0; i < 4; i++) o.curl[i] = clamp(this.c[i], -0.35, 1.7);
    o.thumb = clamp(this.th, -0.5, 1.3); o.spread = clamp(this.sp, -0.3, 1.4);
    o.fidget = this.fid;
    return o;
  }
}

// a stable small number from an id (each hand its own habits)
export function seedOf(id, side = '') {
  let h = 2166136261;
  for (const ch of String(id) + side) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0) % 100000 + 1;
}
