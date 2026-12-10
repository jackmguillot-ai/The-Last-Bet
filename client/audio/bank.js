// bank.js: every recipe rendered (dsp.js), cached as AudioBuffers and
// played. A recipe is { len (s), vars (takes), ch (1 or 2), lazy, sr, fn(p, v, bank) }:
// fn draws one take on a seeded Pad and returns its channel data. Takes are
// rendered in idle slices after the audio unlocks, the ones the table needs
// first; a lazy recipe waits until it is first asked for (and is rendered on
// the spot then; they are all quick). Playing a take picks one not used last
// time, with a hair of pitch, and sends it to a bus, placed by the engine
// (audio.js) and into the room.

import { Pad } from './dsp.js';

const hashName = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

export class SoundBank {
  constructor(audio, sr = 48000) {
    this.a = audio; this.sr = sr;
    this.recipes = {}; this.raw = new Map(); this.bufs = new Map(); this.last = new Map();
    this.queue = null; this.ms = 0;
  }
  get ctx() { return this.a && this.a.ctx; }
  add(recipes) { Object.assign(this.recipes, recipes); return this; }
  has(name) { return !!this.recipes[name]; }
  vars(name) { return (this.recipes[name] && this.recipes[name].vars) || 1; }

  // the take's samples: [Float32Array, ...] per channel
  render(name, v = 0) {
    const key = name + ':' + v;
    if (this.raw.has(key)) return this.raw.get(key);
    const R = this.recipes[name];
    if (!R) throw new Error('no sound ' + name);
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    // (a recipe with nothing high in it may render at a lower rate: sr)
    const p = new Pad(R.sr || this.sr, R.len, (hashName(name) ^ Math.imul(v + 1, 7919)) >>> 0, R.ch || 1);
    let out = R.fn(p, v, this);
    if (!Array.isArray(out)) out = [out];
    for (const d of out) for (let i = 0; i < d.length; i++) if (!Number.isFinite(d[i])) d[i] = 0;
    this.raw.set(key, out);
    if (typeof performance !== 'undefined') this.ms += performance.now() - t0;
    return out;
  }
  buffer(name, v = 0) {
    const key = name + ':' + v;
    let b = this.bufs.get(key);
    if (b) return b;
    const data = this.render(name, v), ctx = this.ctx;
    b = ctx.createBuffer(data.length, data[0].length, this.recipes[name].sr || this.sr);
    data.forEach((d, c) => (b.copyToChannel ? b.copyToChannel(d, c) : b.getChannelData(c).set(d)));
    this.bufs.set(key, b);
    // the samples live on in the AudioBuffer; keep only what others build on
    if (!this.recipes[name].keep) this.raw.delete(key);
    return b;
  }
  // render everything that is not lazy, in slices, in the given order first
  warm(first = []) {
    if (!this.ctx || this.queue) return;
    const names = [...first.filter((n) => this.recipes[n]), ...Object.keys(this.recipes).filter((n) => !first.includes(n) && !this.recipes[n].lazy)];
    this.queue = [];
    for (const n of names) for (let v = 0; v < this.vars(n); v++) this.queue.push([n, v]);
    const step = () => {
      const t0 = performance.now();
      while (this.queue.length && performance.now() - t0 < 10) { const [n, v] = this.queue.shift(); this.buffer(n, v); }
      if (this.queue.length) setTimeout(step, 24);
    };
    setTimeout(step, 40);
  }
  // play a take. o: { pan, gain, rev, at, bus, v, rate, jitter, dur, fade,
  // loop, offset, lp, space ('hrtf' | 'pan' | 'none') }
  play(name, o = {}) {
    const ctx = this.ctx;
    if (!ctx || !this.recipes[name]) return null;
    const nv = this.vars(name);
    let v = o.v ?? Math.floor(Math.random() * nv);
    if (o.v == null && nv > 1 && v === this.last.get(name)) v = (v + 1 + Math.floor(Math.random() * (nv - 1))) % nv;
    this.last.set(name, v);
    const src = ctx.createBufferSource();
    src.buffer = this.buffer(name, v);
    const j = o.jitter ?? 0.025;
    src.playbackRate.value = (o.rate || 1) * (1 + (Math.random() - 0.5) * 2 * j);
    if (o.loop) src.loop = true;
    const g = ctx.createGain();
    const at = o.at ?? ctx.currentTime, gain = o.gain ?? 1;
    if (o.dur != null) {
      // cut short with a fade (a zap, a hum, a static burst of any length)
      const f = o.fade ?? 0.06;
      g.gain.setValueAtTime(gain, at);
      g.gain.setValueAtTime(gain, at + Math.max(0, o.dur - f));
      g.gain.linearRampToValueAtTime(0, at + o.dur);
    } else g.gain.value = gain;
    let n = src;
    if (o.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; f.Q.value = 0.5; n.connect(f); n = f; }
    n.connect(g);
    this.a._out(g, o.bus || 'sfx', o.pan || 0, o.rev ?? 0.25, o.space);
    src.start(at, o.offset || 0);
    if (o.dur != null) src.stop(at + o.dur + 0.05);
    return { src, gain: g };
  }
}
