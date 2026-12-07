// DealerView: animation state for the dealer. The DealerController (or any
// game system) calls gesture()/speak()/mouth(); this class turns that into
// smooth hand/head motion and draws via dealerArt.
import { DEALER_POS, DOOR } from '../render/layout.js';
import { drawDealerBody, drawDealerArms, drawDealerEmissive, SHOULDER_L, SHOULDER_R } from '../render/dealerArt.js';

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
    };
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
      default: break;
    }
    return { L, R, lean, tilt, bob, grin, look };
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
      h.vx = (h.vx || 0) + ((T.x - h.x) * 95 - (h.vx || 0) * 17) * dt;
      h.vy = (h.vy || 0) + ((T.y - h.y) * 95 - (h.vy || 0) * 17) * dt;
      h.x += h.vx * dt; h.y += h.vy * dt;
      h.scale += ((T.scale || 1) - h.scale) * Math.min(1, dt * 7);
      h.pose = T.pose;
    }
    a.lean += (tg.lean - a.lean) * Math.min(1, dt * 3.5);
    a.tilt += (tg.tilt - a.tilt) * Math.min(1, dt * 4);
    a.bob += (tg.bob - a.bob) * Math.min(1, dt * 10);
    a.grin += (tg.grin - a.grin) * Math.min(1, dt * 3);
    a.look += (tg.look - a.look) * Math.min(1, dt * 4);
    a.headX = Math.sin(this.time * 0.31) * 0.6 + Math.sin(this.time * 0.83 + 1) * 0.25;
    a.tilt += Math.sin(this.time * 0.57) * 0.0015;
    // mouth
    a.talk += (this._talkTarget - a.talk) * Math.min(1, dt * 25);
    this._talkTarget = Math.max(0, this._talkTarget - dt * 6);
    // blink (slowly, rarely — he doesn't need to)
    this._blinkTimer -= dt;
    if (this._blinkTimer <= 0) { this._blinkAge = 0; this._blinkTimer = 4 + Math.random() * 6; }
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

  _apply(ctx, fn) {
    if (this.presence <= 0.01) return;
    ctx.save();
    ctx.translate(this.pos.x, this.pos.y);
    ctx.scale(this.pos.scale, this.pos.scale);
    if (this.presence < 1) ctx.globalAlpha = this.presence;
    fn(ctx, this.a);
    ctx.restore();
  }
  drawBody(ctx) { this._apply(ctx, drawDealerBody); }
  drawArms(ctx) { this._apply(ctx, drawDealerArms); }
  drawEmissive(ctx) { this._apply(ctx, drawDealerEmissive); }
  drawSilhouette(ctx) {
    this._apply(ctx, (c, a) => { drawDealerBody(c, a); drawDealerArms(c, a); });
  }
}
