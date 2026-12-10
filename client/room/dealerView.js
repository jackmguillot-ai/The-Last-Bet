// DealerView: animation state for the dealer. The DealerController (or any
// game system) calls gesture()/speak()/mouth(); this class turns that into
// smooth hand/head motion, which world/cast.js puts on his 3D model.
import { DEALER_POS, DOOR } from '../render/layout.js';
import { springS } from '../world/spring.js';
// where his shoulders sit relative to his position (layout units), for pointing
const SHOULDER_L = { x: -21, y: -60 };
const SHOULDER_R = { x: 21, y: -60 };

const IDLE = { L: { x: -22, y: 6, pose: 'flat', scale: 1 }, R: { x: 22, y: 6, pose: 'flat', scale: 1 } };

export class DealerView {
  constructor() {
    this.pos = { ...DEALER_POS };
    this.gestureName = 'idle';
    this.gestureUntil = 0;
    this.target = null; // screen point for pointing
    this.time = 0;
    this.a = {
      t: 0, talk: 0, blink: false, tilt: 0, lean: 0, bob: 0, headX: 0, grin: 0, eyeGlow: 0, look: 0,
      hands: { L: { ...IDLE.L }, R: { ...IDLE.R } },
      // the face beyond talking: extra lid closure per eye (negative: wider
      // than natural), the jaw hanging, the head thrown back, a sudden jerk
      face: { lidL: 0, lidR: 0, jaw: 0, back: 0, tw: [0, 0, 0], noBlink: 0 },
    };
    this._tic = null;            // a passing tic: a twitch, a squint, a flutter
    this._ticTimer = 4 + Math.random() * 5;
    this._talkTarget = 0;
    this._blinkTimer = 2 + Math.random() * 3;
    this._blinkLeft = 0;
    this._eyeGlowTarget = 0;
    this.presence = 1; // 0 = hidden in darkness, 1 = fully present
  }

  // ---- control API
  gesture(name, { target = null, duration = 2500 } = {}) {
    this.gestureName = name || 'idle';
    this.target = target;
    this.gestureUntil = this.time + duration / 1000;
    this.gestureAt = this.time;
  }
  mouth(strength = 1) { this._talkTarget = Math.min(1, 0.45 + Math.random() * 0.55 * strength); }
  stare(level = 1) { this._eyeGlowTarget = level; }

  _localTarget() {
    if (!this.target) return null;
    return { x: this.target.x - this.pos.x, y: this.target.y - this.pos.y };
  }

  _targets() {
    const t = this.time;
    const g = this.time < this.gestureUntil ? this.gestureName : 'idle';
    const L = { ...IDLE.L }, R = { ...IDLE.R };
    let lean = 0, tilt = Math.sin(t * 0.4) * 0.03, bob = 0, grin = 0, look = 0;
    const F = { lidL: 0, lidR: 0, jaw: 0, back: 0, tw: [0, 0, 0], noBlink: 0, glow: 0 };
    const age = this.time - (this.gestureAt || 0);
    const ease = (x) => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
    // subtle finger drumming at rest
    R.y = 6 - Math.max(0, Math.sin(t * 7)) * (Math.sin(t * 0.5) > 0.6 ? 1.2 : 0);
    switch (g) {
      case 'present':
        Object.assign(L, { x: -47, y: -8, pose: 'open' }); Object.assign(R, { x: 47, y: -8, pose: 'open' });
        grin = 1; break;
      case 'point': {
        const lt = this._localTarget() || { x: 80, y: 30 };
        const useLeft = lt.x < -10;
        const S = useLeft ? SHOULDER_L : SHOULDER_R;
        const dx = lt.x - S.x, dy = lt.y - S.y, d = Math.hypot(dx, dy) || 1;
        const reach = 54;
        const H = { x: S.x + (dx / d) * reach, y: Math.min(10, S.y + (dy / d) * reach), pose: 'point', scale: 1 };
        if (useLeft) Object.assign(L, H); else Object.assign(R, H);
        look = Math.max(-1, Math.min(1, lt.x / 120));
        tilt = look * 0.08;
        break;
      }
      case 'reach':
        Object.assign(R, { x: 8, y: 32, pose: 'open', scale: 1.9 });
        lean = 0.35; grin = 1; break;
      case 'tap':
        Object.assign(R, { x: 13, y: 8 - Math.abs(Math.sin(t * 9)) * 3.5, pose: 'point' });
        break;
      case 'door': {
        const door = { x: DOOR.x + DOOR.w / 2 - this.pos.x, y: DOOR.y + 30 - this.pos.y };
        const S = SHOULDER_L;
        const dx = door.x - S.x, dy = door.y - S.y, d = Math.hypot(dx, dy) || 1;
        Object.assign(L, { x: S.x + (dx / d) * 55, y: S.y + (dy / d) * 55, pose: 'point' });
        look = -1; tilt = -0.12; break;
      }
      case 'lean':
        Object.assign(L, { x: -27, y: 5 }); Object.assign(R, { x: 27, y: 5 });
        lean = 1; break;
      case 'tilt':
        tilt = 0.2; break;
      case 'laugh':
        bob = Math.sin(t * 16) * 1.1; grin = 1; tilt = 0.08;
        this._talkTarget = Math.max(this._talkTarget, 0.5 + Math.sin(t * 16) * 0.5);
        break;
      // ---- his small horrors (the arms for these are in world/cast.js)
      case 'hush':           // a long finger to his lips; the eyes smile over it
        F.lidL = F.lidR = 0.3; tilt = 0.1; grin = 0.6; break;
      case 'beckon':         // come here: one finger curling, the head tipped
        tilt = 0.16; lean = 0.25; F.lidL = 0.2; grin = 0.5; break;
      case 'steeple':        // fingertips together, the head low, the eyes up at you
        lean = 0.3; F.lidL = F.lidR = 0.18; F.back = -0.12; grin = 0.3; break;
      case 'slit':           // a thumbnail drawn across his own throat, slowly; he never looks away
        F.lidL = F.lidR = -0.18; F.noBlink = 1; F.glow = 0.6; tilt = -0.05; break;
      case 'crawl':          // his fingers walk the felt toward someone; he watches them go
        lean = 0.45; tilt = 0.12; F.lidL = F.lidR = -0.1; grin = 0.8; break;
      case 'rub':            // palms washing each other, slow
        lean = 0.2; F.lidL = F.lidR = 0.35; grin = 1; tilt = 0.06; break;
      case 'caress':         // stroking the felt like an animal
        lean = 0.3; F.lidL = F.lidR = 0.45; tilt = 0.14; grin = 0.7; break;
      case 'peer':           // leaning in, the head tipped much too far, eyes wide
        lean = 1.1; tilt = 0.5 * ease(age / 0.9); F.lidL = F.lidR = -0.22; F.noBlink = 1; F.glow = 0.35; break;
      case 'stare':          // frozen: wide, unblinking, the pupils lit
        F.lidL = F.lidR = -0.25; F.noBlink = 1; F.glow = 0.9; tilt = 0; F.still = 1; break;
      case 'twitch': {       // the head jerks, twice, then is still as if it never happened
        const k = (u, c) => Math.exp(-Math.pow((u - c) / 0.035, 2));
        const j = k(age, 0.25) + 0.7 * k(age, 0.55) + 0.4 * k(age, 0.68);
        F.tw = [j * 0.1, -j * 0.14, j * 0.22];
        F.lidR = 0.6 * (k(age, 0.25) + k(age, 0.55)); break;
      }
      case 'savor':          // eyes shut, head back, breathing it in
        F.lidL = F.lidR = 0.85 * ease(age / 0.5); F.back = 0.22 * ease(age / 0.7); grin = 1; F.noBlink = 1; break;
      case 'gape':           // the jaw drops, slowly, too far; the eyes go wide; then it shuts
        F.jaw = 0.42 * ease(age / 1.2) * (1 - ease((age - 2.2) / 0.4)); F.lidL = F.lidR = -0.2; F.noBlink = 1; tilt = 0.18 * ease(age / 1.5); F.glow = 0.5; break;
      case 'squint':         // one eye narrows, the other doesn't
        F.lidL = 0.55; F.lidR = 0.05; tilt = 0.12; lean = 0.15; grin = 0.4; break;
      case 'chuckle':        // a laugh with no sound in it: the shoulders shake, the mouth stays shut
        bob = Math.sin(t * 13) * 0.8 * (1 - ease((age - 1.6) / 0.6)); grin = 1; F.lidL = F.lidR = 0.42; tilt = 0.1; break;
      default: break;
    }
    return { L, R, lean, tilt, bob, grin, look, F };
  }

  update(dt) {
    this.time += dt;
    const a = this.a;
    a.t = this.time;
    const tg = this._targets();
    // hands move on damped springs: they accelerate, decelerate and settle
    // like a real arm instead of sliding at a constant rate
    for (const side of ['L', 'R']) {
      const h = a.hands[side], T = tg[side];
      const S = this._sp || (this._sp = { x: 0, v: 0 });
      S.x = h.x; S.v = h.vx || 0; springS(S, T.x, dt, 95, 17); h.x = S.x; h.vx = S.v;
      S.x = h.y; S.v = h.vy || 0; springS(S, T.y, dt, 95, 17); h.y = S.x; h.vy = S.v;
      h.scale += ((T.scale || 1) - h.scale) * Math.min(1, dt * 7);
      h.pose = T.pose;
    }
    a.lean += (tg.lean - a.lean) * Math.min(1, dt * 3.5);
    a.tilt += (tg.tilt - a.tilt) * Math.min(1, dt * 4);
    a.bob += (tg.bob - a.bob) * Math.min(1, dt * 10);
    a.grin += (tg.grin - a.grin) * Math.min(1, dt * 3);
    a.look += (tg.look - a.look) * Math.min(1, dt * 4);
    a.headX = (Math.sin(this.time * 0.31) * 0.6 + Math.sin(this.time * 0.83 + 1) * 0.25) * (tg.F.still ? 0.1 : 1);
    // the face: the gesture's, plus a passing tic now and then (more often
    // while he talks): a twitch, one eye narrowing, the lids fluttering, or
    // the eyes going wide and lit for a moment
    this._ticTimer -= dt * (this._talkTarget > 0.1 ? 2.2 : 1);
    if (this._ticTimer <= 0 && !this._tic) {
      const kinds = ['twitch', 'squint', 'flutter', 'widen', 'jaw'];
      this._tic = { kind: kinds[Math.floor(Math.random() * kinds.length)], age: 0, side: Math.random() < 0.5 ? 1 : -1 };
      this._ticTimer = 5 + Math.random() * 9;
    }
    const T = { lidL: 0, lidR: 0, jaw: 0, tw: [0, 0, 0], glow: 0 };
    if (this._tic) {
      const c = this._tic; c.age += dt;
      const u = c.age, bell = (a0, len) => (u < a0 || u > a0 + len ? 0 : Math.sin(((u - a0) / len) * Math.PI));
      if (c.kind === 'twitch') { const j = bell(0, 0.09) + 0.5 * bell(0.16, 0.07); T.tw = [j * 0.05, j * 0.08 * c.side, j * 0.12 * c.side]; if (u > 0.4) this._tic = null; }
      else if (c.kind === 'squint') { const k = bell(0, 1.4); if (c.side > 0) T.lidL = 0.5 * k; else T.lidR = 0.5 * k; if (u > 1.4) this._tic = null; }
      else if (c.kind === 'flutter') { T.lidL = T.lidR = 0.5 * bell(0, 0.5) * (0.5 + 0.5 * Math.sin(u * 60)); if (u > 0.5) this._tic = null; }
      else if (c.kind === 'widen') { const k = bell(0, 1.2); T.lidL = T.lidR = -0.22 * k; T.glow = 0.4 * k; if (u > 1.2) this._tic = null; }
      else if (c.kind === 'jaw') { T.jaw = 0.06 * bell(0, 0.6); if (u > 0.6) this._tic = null; }
    }
    const f = a.face, F = tg.F, kf = Math.min(1, dt * 8);
    f.lidL += (F.lidL + T.lidL - f.lidL) * kf;
    f.lidR += (F.lidR + T.lidR - f.lidR) * kf;
    f.jaw += (F.jaw + T.jaw - f.jaw) * Math.min(1, dt * 5);
    f.back += (F.back - f.back) * Math.min(1, dt * 3);
    // a twitch is not smoothed: it is a jerk
    f.tw = [F.tw[0] + T.tw[0], F.tw[1] + T.tw[1], F.tw[2] + T.tw[2]];
    f.noBlink = F.noBlink;
    if (F.glow + T.glow > 0) this._eyeGlowTarget = Math.max(this._eyeGlowTarget, F.glow + T.glow);
    a.tilt += Math.sin(this.time * 0.57) * 0.0015;
    // mouth
    a.talk += (this._talkTarget - a.talk) * Math.min(1, dt * 25);
    this._talkTarget = Math.max(0, this._talkTarget - dt * 6);
    // blink (slowly, rarely — he doesn't need to)
    this._blinkTimer -= dt;
    if (a.face.noBlink && this._blinkTimer < 0.5) this._blinkTimer = 0.5;
    if (this._blinkTimer <= 0 && !a.face.noBlink) { this._blinkAge = 0; this._blinkTimer = 4 + Math.random() * 6; }
    if (this._blinkAge != null) {
      // slow, deliberate: lids slide down, rest, and peel back up
      this._blinkAge += dt;
      const t = this._blinkAge;
      a.blinkK = t < 0.12 ? t / 0.12 : t < 0.2 ? 1 : Math.max(0, 1 - (t - 0.2) / 0.3);
      if (t > 0.5) { this._blinkAge = null; a.blinkK = 0; }
    } else a.blinkK = 0;
    a.blink = a.blinkK > 0.5;
    // breathing: slow shoulders, and a head that drifts on its long neck
    a.breath = Math.sin(this.time * 0.9) * 0.8;
    // eyes
    this._eyeGlowTarget = Math.max(0, this._eyeGlowTarget - dt * 0.35);
    a.eyeGlow += ((tg.lean > 0.5 ? 1 : this._eyeGlowTarget) - a.eyeGlow) * Math.min(1, dt * 3);
  }
}
