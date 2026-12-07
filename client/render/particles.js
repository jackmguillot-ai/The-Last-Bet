// Smoke, haze and dust. Drawn into the smoke layer; the renderer lights
// each smoke pixel by the light that falls on it (so it glows in the cone).
import { W, H, LAMP } from './layout.js';

export class Particles {
  constructor() {
    this.smoke = [];
    this.dust = [];
    this.haze = [];
    for (let i = 0; i < 46; i++) this.dust.push(this._newDust(true));
    for (let i = 0; i < 9; i++) this.haze.push(this._newHaze(true));
    this.puffTex = this._makePuff();
  }
  _makePuff() {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, 'rgba(255,255,255,0.55)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 32, 32);
    return c;
  }
  _newDust(randomY) {
    const y = randomY ? 30 + Math.random() * 170 : 30 + Math.random() * 20;
    const halfW = 16 + (y - 35) * 1.15;
    return {
      x: LAMP.x + (Math.random() * 2 - 1) * halfW * 0.85,
      y,
      vx: (Math.random() - 0.5) * 2.5,
      vy: (Math.random() - 0.3) * 1.6,
      tw: Math.random() * Math.PI * 2,
    };
  }
  _newHaze(randomX) {
    return {
      x: randomX ? Math.random() * W : -40,
      y: 50 + Math.random() * 120,
      r: 30 + Math.random() * 40,
      vx: 1.5 + Math.random() * 3,
      a: 0.08 + Math.random() * 0.08,
    };
  }
  // A thin rising curl of smoke (cigarettes, ashtray).
  emitSmoke(x, y, strength = 1) {
    if (this.smoke.length > 220) return;
    this.smoke.push({
      x: x + (Math.random() - 0.5) * 0.6,
      y,
      vx: (Math.random() - 0.5) * 1.5,
      vy: -6 - Math.random() * 5,
      r: 1.2 + Math.random() * 0.8,
      life: 0,
      max: 4 + Math.random() * 3,
      a: 0.32 * strength,
      ph: Math.random() * 6.28,
    });
  }
  update(dt, t) {
    for (const p of this.smoke) {
      p.life += dt;
      const curl = Math.sin(t * 1.3 + p.ph + p.life * 1.7) * 3.5;
      p.x += (p.vx + curl * (p.life / p.max)) * dt;
      p.y += p.vy * dt;
      p.vy *= 1 - 0.18 * dt;
      p.r += dt * 2.6;
    }
    this.smoke = this.smoke.filter((p) => p.life < p.max && p.y > -20);
    for (const d of this.dust) {
      d.x += d.vx * dt + Math.sin(t * 0.7 + d.tw) * 0.8 * dt;
      d.y += d.vy * dt;
      d.tw += dt;
      const halfW = 16 + (d.y - 35) * 1.15;
      if (d.y < 32 || d.y > 205 || Math.abs(d.x - LAMP.x) > halfW) Object.assign(d, this._newDust(true));
    }
    for (const h of this.haze) {
      h.x += h.vx * dt;
      if (h.x - h.r > W) Object.assign(h, this._newHaze(false));
    }
  }
  draw(ctx, t, density = 1) {
    // slow banks of haze
    for (const h of this.haze) {
      ctx.globalAlpha = h.a * density;
      ctx.drawImage(this.puffTex, h.x - h.r, h.y - h.r * 0.45, h.r * 2, h.r * 0.9);
    }
    // smoke wisps
    for (const p of this.smoke) {
      const f = p.life / p.max;
      ctx.globalAlpha = p.a * (f < 0.15 ? f / 0.15 : 1 - (f - 0.15) / 0.85) * density;
      const s = p.r * 2;
      ctx.drawImage(this.puffTex, p.x - s / 2, p.y - s / 2, s, s);
    }
    // dust motes glittering in the lamp cone
    ctx.fillStyle = '#fff';
    for (const d of this.dust) {
      ctx.globalAlpha = (0.35 + 0.35 * Math.sin(d.tw * 2.3)) * density;
      ctx.fillRect(Math.round(d.x), Math.round(d.y), 1, 1);
    }
    ctx.globalAlpha = 1;
  }
}
