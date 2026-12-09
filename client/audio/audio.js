// AudioEngine: every sound in the club is synthesized with Web Audio, so the
// game ships with no audio files. Buses: music, ambience, sfx, voice, each
// feeding the master (with a shared room reverb send).

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.started = false;
    this.vol = { master: 0.8, music: 0.55, sfx: 0.8, ambience: 0.7, voice: 0.8 };
    this.tension = 0;
    this._timers = [];
  }

  // Must be called from a user gesture.
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.3;
    this.master.connect(comp).connect(ctx.destination);
    this.bus = {};
    for (const k of ['music', 'ambience', 'sfx', 'voice']) {
      this.bus[k] = ctx.createGain();
      this.bus[k].connect(this.master);
    }
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this._impulse(2.8, 2.4);
    this.reverbOut = ctx.createGain();
    this.reverbOut.gain.value = 0.55;
    this.reverb.connect(this.reverbOut).connect(this.master);
    this.noise = this._noiseBuffer(2);
    this.applyVolumes();
    this.started = true;
  }

  setVolumes(v) { Object.assign(this.vol, v); this.applyVolumes(); }
  applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.vol.master, t, 0.05);
    for (const k of Object.keys(this.bus)) this.bus[k].gain.setTargetAtTime(this.vol[k], t, 0.05);
  }

  // ------------------------------------------------------------ helpers
  _noiseBuffer(sec) {
    const b = this.ctx.createBuffer(1, this.ctx.sampleRate * sec, this.ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  _impulse(sec, decay) {
    const rate = this.ctx.sampleRate, len = rate * sec;
    const b = this.ctx.createBuffer(2, len, rate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return b;
  }
  _noise(loop = false) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise; s.loop = loop;
    return s;
  }
  _env(gainNode, t, a, peak, d, sustain = 0) {
    const g = gainNode.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(0.0001, t);
    g.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.exponentialRampToValueAtTime(Math.max(0.0001, sustain || 0.0001), t + a + d);
  }
  _out(node, bus = 'sfx', pan = 0, reverb = 0.2) {
    let n = node;
    if (pan && this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner(); p.pan.value = pan; n.connect(p); n = p;
    }
    n.connect(this.bus[bus]);
    if (reverb > 0) {
      const s = this.ctx.createGain(); s.gain.value = reverb; n.connect(s).connect(this.reverb);
    }
  }
  _every(fn, minMs, maxMs) {
    const loop = () => {
      fn();
      this._timers.push(setTimeout(loop, minMs + Math.random() * (maxMs - minMs)));
    };
    this._timers.push(setTimeout(loop, minMs + Math.random() * (maxMs - minMs)));
  }

  // ------------------------------------------------------------ ambience
  startAmbience() {
    if (!this.ctx || this._amb) return;
    const ctx = this.ctx, t = ctx.currentTime;
    this._amb = true;
    // steady rain
    const rain = this._noise(true);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1100; bp.Q.value = 0.5;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 300;
    const rg = ctx.createGain(); rg.gain.value = 0.0001; rg.gain.exponentialRampToValueAtTime(0.16, t + 3);
    rain.connect(bp).connect(hp).connect(rg);
    this._out(rg, 'ambience', 0, 0.05);
    rain.start();
    // heavy low rumble of rain on the street above
    const rum = this._noise(true);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 160;
    const rmg = ctx.createGain(); rmg.gain.value = 0.18;
    rum.playbackRate.value = 0.5;
    rum.connect(lp).connect(rmg); this._out(rmg, 'ambience');
    rum.start();
    // electrical hum of the old wiring
    const hum = ctx.createOscillator(); hum.type = 'sawtooth'; hum.frequency.value = 50;
    const hlp = ctx.createBiquadFilter(); hlp.type = 'lowpass'; hlp.frequency.value = 150;
    this.humGain = ctx.createGain(); this.humGain.gain.value = 0.03;
    hum.connect(hlp).connect(this.humGain); this._out(this.humGain, 'ambience', 0, 0);
    hum.start();
    // drops ticking on the window glass
    this._every(() => this._drip(), 70, 420);
    // the building settles
    this._every(() => this._creak(), 9000, 22000);
  }
  _drip() {
    const ctx = this.ctx, t = ctx.currentTime;
    const n = this._noise();
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2500 + Math.random() * 3000; f.Q.value = 6;
    const g = ctx.createGain();
    this._env(g, t, 0.002, 0.04 + Math.random() * 0.05, 0.03);
    n.connect(f).connect(g); this._out(g, 'ambience', (Math.random() - 0.5) * 0.6, 0.1);
    n.start(t, Math.random()); n.stop(t + 0.06);
  }
  _creak() {
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(90 + Math.random() * 40, t);
    o.frequency.linearRampToValueAtTime(60 + Math.random() * 30, t + 0.9);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 400; f.Q.value = 8;
    const g = ctx.createGain(); this._env(g, t, 0.15, 0.05, 0.9);
    o.connect(f).connect(g); this._out(g, 'ambience', (Math.random() - 0.5) * 1.2, 0.6);
    o.start(t); o.stop(t + 1.2);
  }

  // ------------------------------------------------------------ music
  startMusic() {
    if (!this.ctx || this._music) return;
    const ctx = this.ctx, t = ctx.currentTime;
    this._music = true;
    const out = ctx.createGain(); out.gain.value = 0.0001;
    out.gain.exponentialRampToValueAtTime(0.5, t + 6);
    this._out(out, 'music', 0, 0.3);
    // drone: detuned saws through a slowly breathing low-pass
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 240; lp.Q.value = 3;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.06;
    const lfoG = ctx.createGain(); lfoG.gain.value = 110;
    lfo.connect(lfoG).connect(lp.frequency); lfo.start();
    for (const [f, g] of [[36.7, 0.09], [36.95, 0.09], [55.1, 0.05], [73.4, 0.025]]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
      const og = ctx.createGain(); og.gain.value = g;
      o.connect(og).connect(lp); o.start();
    }
    lp.connect(out);
    // a dissonant high whine that swells and fades
    const w = ctx.createOscillator(); w.type = 'sine'; w.frequency.value = 1567;
    const w2 = ctx.createOscillator(); w2.type = 'sine'; w2.frequency.value = 1661;
    const wg = ctx.createGain(); wg.gain.value = 0;
    const wl = ctx.createOscillator(); wl.frequency.value = 0.03;
    const wlg = ctx.createGain(); wlg.gain.value = 0.006;
    wl.connect(wlg).connect(wg.gain);
    w.connect(wg); w2.connect(wg); wg.connect(out);
    w.start(); w2.start(); wl.start();
    this.musicOut = out;
    // heartbeat bus (used for tension)
    this.heartGain = ctx.createGain(); this.heartGain.gain.value = 0;
    this._out(this.heartGain, 'music', 0, 0.1);
    this._every(() => this._musicBox(), 7000, 15000);
    this._heartLoop();
  }
  _musicBox() {
    const ctx = this.ctx;
    // a broken music box: a few notes from D minor, slightly out of tune
    const scale = [293.66, 349.23, 415.3, 440, 554.37, 587.33];
    const n = 3 + Math.floor(Math.random() * 3);
    let t = ctx.currentTime;
    for (let i = 0; i < n; i++) {
      const f = scale[Math.floor(Math.random() * scale.length)] * (Math.random() < 0.3 ? 0.5 : 1) * (1 + (Math.random() - 0.5) * 0.012);
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 2.76;
      const g = ctx.createGain(); this._env(g, t, 0.004, 0.035, 2.2);
      const g2 = ctx.createGain(); g2.gain.value = 0.25;
      o.connect(g); o2.connect(g2).connect(g);
      this._out(g, 'music', (Math.random() - 0.5) * 0.8, 0.8);
      o.start(t); o2.start(t); o.stop(t + 2.4); o2.stop(t + 2.4);
      t += 0.35 + Math.random() * 0.5;
    }
  }
  _heartLoop() {
    const beat = () => {
      if (this.tension > 0.05) {
        const ctx = this.ctx, t = ctx.currentTime;
        for (const [dt, a] of [[0, 1], [0.18, 0.7]]) {
          const o = ctx.createOscillator(); o.type = 'sine';
          o.frequency.setValueAtTime(62, t + dt); o.frequency.exponentialRampToValueAtTime(38, t + dt + 0.15);
          const g = ctx.createGain(); this._env(g, t + dt, 0.01, 0.5 * a * this.tension, 0.2);
          o.connect(g).connect(this.heartGain); o.start(t + dt); o.stop(t + dt + 0.3);
        }
        this.heartGain.gain.setTargetAtTime(1, t, 0.1);
      }
      this._timers.push(setTimeout(beat, 1000 - this.tension * 380));
    };
    beat();
  }
  setTension(v) { this.tension = Math.max(0, Math.min(1, v)); }

  // ------------------------------------------------------------ world sfx
  tick(back = false) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = back ? 1500 : 2100;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = back ? 1400 : 2400; f.Q.value = 10;
    const g = ctx.createGain(); this._env(g, t, 0.001, back ? 0.05 : 0.035, 0.03);
    o.connect(f).connect(g); this._out(g, 'sfx', -0.55, 0.25);
    o.start(t); o.stop(t + 0.05);
  }
  thunder(strength = 1) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.4 + Math.random() * 1.2;
    const n = this._noise();
    n.playbackRate.value = 0.35;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(900, t); lp.frequency.exponentialRampToValueAtTime(90, t + 3);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.9 * strength, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.3 * strength, t + 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 4.5);
    n.connect(lp).connect(g); this._out(g, 'ambience', 0, 0.4);
    n.start(t); n.stop(t + 4.6);
  }
  flickerBuzz() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 100;
    const n = this._noise();
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1500;
    const g = ctx.createGain(); this._env(g, t, 0.005, 0.06, 0.35);
    const g2 = ctx.createGain(); this._env(g2, t, 0.002, 0.035, 0.2);
    o.connect(g); n.connect(f).connect(g2);
    this._out(g, 'ambience', 0, 0.1); this._out(g2, 'ambience', 0, 0.05);
    o.start(t); o.stop(t + 0.4); n.start(t); n.stop(t + 0.25);
    if (this.humGain) { this.humGain.gain.setValueAtTime(0.09, t); this.humGain.gain.setTargetAtTime(0.03, t + 0.1, 0.2); }
  }
  servo(pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'square';
    o.frequency.setValueAtTime(320, t); o.frequency.linearRampToValueAtTime(360, t + 0.5);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 4;
    const g = ctx.createGain(); this._env(g, t, 0.05, 0.012, 0.5);
    o.connect(f).connect(g); this._out(g, 'ambience', pan, 0.1);
    o.start(t); o.stop(t + 0.6);
  }
  chairScrape(pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const n = this._noise();
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 12;
    f.frequency.setValueAtTime(380, t); f.frequency.linearRampToValueAtTime(240, t + 0.5);
    const g = ctx.createGain(); this._env(g, t, 0.06, 0.4, 0.5);
    n.connect(f).connect(g); this._out(g, 'sfx', pan, 0.35);
    n.start(t); n.stop(t + 0.7);
  }
  cardDeal(pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const n = this._noise();
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.setValueAtTime(2000, t); f.frequency.linearRampToValueAtTime(5000, t + 0.08);
    const g = ctx.createGain(); this._env(g, t, 0.005, 0.15, 0.09);
    n.connect(f).connect(g); this._out(g, 'sfx', pan, 0.15);
    n.start(t, Math.random()); n.stop(t + 0.12);
  }
  cardFlip(pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const n = this._noise();
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 3200; f.Q.value = 1.5;
    const g = ctx.createGain(); this._env(g, t, 0.001, 0.25, 0.05);
    n.connect(f).connect(g); this._out(g, 'sfx', pan, 0.2);
    n.start(t, Math.random()); n.stop(t + 0.07);
  }
  // the corner bending up: a slow papery creak, then a tick as it lets go
  cardPeek(pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const n = this._noise();
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 3;
    f.frequency.setValueAtTime(1400, t); f.frequency.linearRampToValueAtTime(2600, t + 0.4);
    const g = ctx.createGain(); this._env(g, t, 0.18, 0.25, 0.06);
    n.connect(f).connect(g); this._out(g, 'sfx', pan, 0.12);
    n.start(t, Math.random()); n.stop(t + 0.5);
  }
  // a card slapped face up on the felt: a dull thump and a paper snap
  cardSlap(pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(55, t + 0.12);
    const g = ctx.createGain(); this._env(g, t, 0.002, 0.14, 0.35);
    o.connect(g); this._out(g, 'sfx', pan, 0.5);
    o.start(t); o.stop(t + 0.2);
    const n = this._noise();
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1800;
    const g2 = ctx.createGain(); this._env(g2, t, 0.001, 0.06, 0.12);
    n.connect(f).connect(g2); this._out(g2, 'sfx', pan, 0.3);
    n.start(t, Math.random()); n.stop(t + 0.1);
  }
  chips(count = 4, pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    for (let i = 0; i < count; i++) {
      const t = ctx.currentTime + i * (0.03 + Math.random() * 0.05);
      for (const mult of [1, 1.51]) {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = (2600 + Math.random() * 1600) * mult;
        const g = ctx.createGain(); this._env(g, t, 0.001, 0.05 / mult, 0.06);
        o.connect(g); this._out(g, 'sfx', pan, 0.2);
        o.start(t); o.stop(t + 0.1);
      }
    }
  }
  // ------------------------------------------------------------ the revolver
  // A .44 indoors: a hard crack, the blast's body, a chest-deep thump, a
  // clipped (overdriven) peak, the room answering for seconds afterward,
  // then ringing ears. Everything else in the mix ducks under it.
  gunshot(pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.01;
    const drive = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; curve[i] = Math.tanh(x * 4) * 0.9; }
    drive.curve = curve;
    const shot = ctx.createGain(); shot.gain.value = 1.0;
    drive.connect(shot); this._out(shot, 'sfx', pan * 0.4, 1.4);
    // the crack: bright, a few milliseconds
    const n1 = this._noise();
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800;
    const g1 = ctx.createGain(); this._env(g1, t, 0.0008, 2.2, 0.05);
    n1.connect(hp).connect(g1).connect(drive); n1.start(t, Math.random()); n1.stop(t + 0.12);
    // the body: broadband, falling
    const n2 = this._noise();
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(9000, t); lp.frequency.exponentialRampToValueAtTime(400, t + 0.35);
    const g2 = ctx.createGain(); this._env(g2, t, 0.001, 1.8, 0.45);
    n2.connect(lp).connect(g2).connect(drive); n2.start(t, Math.random()); n2.stop(t + 0.6);
    // the thump in your chest
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(95, t); o.frequency.exponentialRampToValueAtTime(28, t + 0.4);
    const og = ctx.createGain(); this._env(og, t, 0.002, 2.4, 0.5);
    o.connect(og).connect(drive); o.start(t); o.stop(t + 0.6);
    // the room: a long, dark slap-back off the walls
    const n3 = this._noise();
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 650; bp.Q.value = 0.6;
    const g3 = ctx.createGain(); this._env(g3, t + 0.06, 0.02, 0.35, 1.6);
    n3.connect(bp).connect(g3); this._out(g3, 'sfx', -pan * 0.3, 1.2); n3.start(t + 0.06, Math.random()); n3.stop(t + 1.9);
    // the shell rattles in the cylinder, glasses shiver on the bar
    for (let i = 0; i < 5; i++) {
      const tt = t + 0.18 + i * 0.045 + Math.random() * 0.03;
      const r = ctx.createOscillator(); r.type = 'triangle'; r.frequency.value = 2400 + Math.random() * 2600;
      const rg = ctx.createGain(); this._env(rg, tt, 0.001, 0.04, 0.18);
      r.connect(rg); this._out(rg, 'sfx', Math.random() - 0.5, 0.5); r.start(tt); r.stop(tt + 0.25);
    }
    // ringing ears
    const ring = ctx.createOscillator(); ring.type = 'sine'; ring.frequency.value = 3900;
    const ringG = ctx.createGain();
    ringG.gain.setValueAtTime(0.0001, t + 0.12); ringG.gain.exponentialRampToValueAtTime(0.05, t + 0.35); ringG.gain.exponentialRampToValueAtTime(0.0001, t + 5);
    ring.connect(ringG); this._out(ringG, 'sfx', 0, 0); ring.start(t + 0.12); ring.stop(t + 5.1);
    // the wet impact a beat behind the crack
    this.splat(pan, t + 0.03);
    // everything else goes deaf for a moment
    for (const k of ['music', 'ambience']) {
      const b = this.bus[k].gain;
      b.cancelScheduledValues(t);
      b.setValueAtTime(this.vol[k] * 0.06, t + 0.02);
      b.setTargetAtTime(this.vol[k], t + 1.6, 1.4);
    }
  }
  // what the bullet does on the way out
  splat(pan = 0, at = null) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = at ?? ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const tt = t + i * 0.018;
      const n = this._noise();
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 500 + i * 380; bp.Q.value = 1.4;
      const g = ctx.createGain(); this._env(g, tt, 0.002, 0.5 - i * 0.1, 0.12 + i * 0.05);
      n.connect(bp).connect(g); this._out(g, 'sfx', pan, 0.3); n.start(tt, Math.random()); n.stop(tt + 0.3);
    }
    // the patter of it landing on the felt and the boards
    for (let i = 0; i < 26; i++) {
      const tt = t + 0.15 + Math.random() * 0.7;
      const n = this._noise();
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900 + Math.random() * 1500;
      const g = ctx.createGain(); this._env(g, tt, 0.001, 0.05 + Math.random() * 0.07, 0.03);
      n.connect(lp).connect(g); this._out(g, 'sfx', pan + (Math.random() - 0.5) * 0.4, 0.2); n.start(tt, Math.random()); n.stop(tt + 0.05);
    }
  }
  // a dead weight settling into leather; the arms dropping
  bodySlump(pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const thud = (tt, f, v) => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(f, tt); o.frequency.exponentialRampToValueAtTime(f * 0.5, tt + 0.15);
      const g = ctx.createGain(); this._env(g, tt, 0.004, v, 0.2);
      o.connect(g); this._out(g, 'sfx', pan, 0.25); o.start(tt); o.stop(tt + 0.25);
      const n = this._noise();
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500;
      const ng = ctx.createGain(); this._env(ng, tt, 0.003, v * 0.6, 0.18);
      n.connect(lp).connect(ng); this._out(ng, 'sfx', pan, 0.2); n.start(tt, Math.random()); n.stop(tt + 0.25);
    };
    thud(t, 85, 0.5);          // into the chair
    thud(t + 0.32, 140, 0.18); // one arm off the rail
    thud(t + 0.41, 130, 0.16); // the other
  }
  // steel lifted off felt: a scrape and the weight of it
  gunPickup(pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const n = this._noise();
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.setValueAtTime(1200, t); bp.frequency.linearRampToValueAtTime(2200, t + 0.25); bp.Q.value = 2;
    const g = ctx.createGain(); this._env(g, t, 0.03, 0.12, 0.25);
    n.connect(bp).connect(g); this._out(g, 'sfx', pan, 0.3); n.start(t, Math.random()); n.stop(t + 0.35);
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 1650;
    const og = ctx.createGain(); this._env(og, t + 0.05, 0.001, 0.05, 0.3);
    o.connect(og); this._out(og, 'sfx', pan, 0.4); o.start(t + 0.05); o.stop(t + 0.4);
  }
  // the hammer drawn back: two clean clicks, the cylinder turning
  gunCock(pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    for (const [d, f, v] of [[0, 3200, 0.32], [0.075, 2400, 0.42]]) {
      const n = this._noise();
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = 6;
      const g = ctx.createGain(); this._env(g, t + d, 0.0005, v, 0.025);
      n.connect(bp).connect(g); this._out(g, 'sfx', pan, 0.6); n.start(t + d, Math.random()); n.stop(t + d + 0.05);
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = f * 0.37;
      const og = ctx.createGain(); this._env(og, t + d, 0.0005, v * 0.15, 0.02);
      o.connect(og); this._out(og, 'sfx', pan, 0.4); o.start(t + d); o.stop(t + d + 0.04);
    }
  }
  // laid back down on the felt
  gunDown(pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(210, t); o.frequency.exponentialRampToValueAtTime(90, t + 0.08);
    const g = ctx.createGain(); this._env(g, t, 0.001, 0.35, 0.12);
    o.connect(g); this._out(g, 'sfx', pan, 0.3); o.start(t); o.stop(t + 0.16);
    const n = this._noise();
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
    const ng = ctx.createGain(); this._env(ng, t, 0.001, 0.12, 0.06);
    n.connect(lp).connect(ng); this._out(ng, 'sfx', pan, 0.2); n.start(t, Math.random()); n.stop(t + 0.08);
  }
  winner() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    for (const [f, d] of [[146.8, 0], [174.6, 0.25], [220, 0.5], [277.2, 0.75]]) {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
      const g = ctx.createGain(); this._env(g, t + d, 0.4, 0.09, 3.5);
      o.connect(g); this._out(g, 'music', 0, 0.8); o.start(t + d); o.stop(t + d + 4.2);
    }
  }
  stinger() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    for (const f of [73.4, 77.8, 110]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(1800, t); lp.frequency.exponentialRampToValueAtTime(200, t + 2);
      const g = ctx.createGain(); this._env(g, t, 0.01, 0.12, 2.2);
      o.connect(lp).connect(g); this._out(g, 'music', 0, 0.6); o.start(t); o.stop(t + 2.4);
    }
  }

  // ------------------------------------------------------------ the briefcase
  // a leather case landing on felt-covered wood (or its lid shutting: softer)
  caseThud(level = 1) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.18);
    const g = ctx.createGain(); this._env(g, t, 0.002, 0.55 * level, 0.28);
    o.connect(g); this._out(g, 'sfx', 0, 0.45); o.start(t); o.stop(t + 0.35);
    const n = this._noise();
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700;
    const g2 = ctx.createGain(); this._env(g2, t, 0.001, 0.35 * level, 0.09);
    n.connect(f).connect(g2); this._out(g2, 'sfx', 0, 0.3); n.start(t, Math.random()); n.stop(t + 0.14);
  }
  // the latches springing (or snapping shut): two bright metal clicks
  latch() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    for (let i = 0; i < 2; i++) {
      const t = ctx.currentTime + i * 0.045;
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 3200 - i * 500;
      const g = ctx.createGain(); this._env(g, t, 0.0005, 0.09, 0.05);
      o.connect(g); this._out(g, 'sfx', i ? 0.35 : -0.35, 0.2); o.start(t); o.stop(t + 0.08);
      const n = this._noise();
      const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 3500;
      const ng = ctx.createGain(); this._env(ng, t, 0.0005, 0.12, 0.025);
      n.connect(f).connect(ng); this._out(ng, 'sfx', i ? 0.35 : -0.35, 0.15); n.start(t, Math.random()); n.stop(t + 0.04);
    }
  }
  // the lid's hinges, slow
  lidCreak() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(190, t); o.frequency.linearRampToValueAtTime(260, t + 0.5); o.frequency.linearRampToValueAtTime(170, t + 0.9);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 6;
    const g = ctx.createGain(); this._env(g, t, 0.18, 0.05, 0.75);
    o.connect(f).connect(g); this._out(g, 'sfx', 0, 0.3); o.start(t); o.stop(t + 1.1);
  }
  // a bill landing on the stack: a soft paper slap
  billDrop() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const n = this._noise();
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2200 + Math.random() * 900; f.Q.value = 1.2;
    const g = ctx.createGain(); this._env(g, t, 0.003, 0.07, 0.06);
    n.connect(f).connect(g); this._out(g, 'sfx', (Math.random() - 0.5) * 0.4, 0.12); n.start(t, Math.random()); n.stop(t + 0.09);
  }

  // ------------------------------------------------------------ UI
  // Knuckles on felt-covered wood: two dull, low knocks.
  knock(pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    for (let i = 0; i < 2; i++) {
      const t = ctx.currentTime + i * 0.17;
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(170, t); o.frequency.exponentialRampToValueAtTime(70, t + 0.08);
      const g = ctx.createGain(); this._env(g, t, 0.001, 0.5, 0.1);
      o.connect(g); this._out(g, 'sfx', pan, 0.4); o.start(t); o.stop(t + 0.14);
      const n = this._noise();
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
      const ng = ctx.createGain(); this._env(ng, t, 0.001, 0.3, 0.035);
      n.connect(f).connect(ng); this._out(ng, 'sfx', pan, 0.3); n.start(t, Math.random()); n.stop(t + 0.05);
    }
  }
  // A quiet paper-tick when someone at the table says something.
  chatBlip(pan = 0, mine = false) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'triangle';
    const f = mine ? 640 : 820;
    o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.7, t + 0.05);
    const g = ctx.createGain(); this._env(g, t, 0.002, 0.08, 0.07);
    o.connect(g); this._out(g, 'sfx', pan, 0.18); o.start(t); o.stop(t + 0.09);
  }
  // Ready: a single chip set down.
  readyTick(pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    for (const mult of [1, 1.51]) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 2100 * mult;
      const g = ctx.createGain(); this._env(g, t, 0.001, 0.06 / mult, 0.08);
      o.connect(g); this._out(g, 'sfx', pan, 0.2); o.start(t); o.stop(t + 0.12);
    }
  }
  // Analogue static (TV snow), for the death camera.
  staticBurst(duration = 0.4) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const n = this._noise(true); // looped: bursts can outlast the 2 s buffer
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 900;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.5, t + 0.02);
    // crackle: the level jumps around like a failing signal
    for (let k = 0.05; k < duration; k += 0.05) g.gain.setValueAtTime(0.2 + Math.random() * 0.4, t + k);
    g.gain.linearRampToValueAtTime(0, t + duration + 0.05);
    n.connect(f).connect(g); this._out(g, 'sfx', 0, 0.22);
    n.start(t, Math.random()); n.stop(t + duration + 0.1);
  }
  // A heart slowing down and stopping: lub-dub beats, further apart each time.
  heartbeat(beats = 4) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    let at = ctx.currentTime + 0.25, gap = 0.62;
    for (let b = 0; b < beats; b++) {
      const vol = 0.55 * (1 - b / (beats + 1));
      for (const [off, f0, v] of [[0, 62, 1], [0.16, 54, 0.7]]) {
        const t = at + off;
        const o = ctx.createOscillator(); o.type = 'sine';
        o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 * 0.6, t + 0.14);
        const g = ctx.createGain(); this._env(g, t, 0.01, vol * v, 0.16);
        o.connect(g); this._out(g, 'sfx', 0, 0.9); o.start(t); o.stop(t + 0.22);
      }
      at += gap; gap *= 1.35;
    }
  }
  hover() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(180, t + 0.06);
    const g = ctx.createGain(); this._env(g, t, 0.003, 0.05, 0.07);
    o.connect(g); this._out(g, 'sfx', 0, 0.15); o.start(t); o.stop(t + 0.1);
  }
  click() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    // a heavy mechanical "chunk": a click + a low thud
    const n = this._noise();
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 3;
    const g = ctx.createGain(); this._env(g, t, 0.001, 0.25, 0.04);
    n.connect(f).connect(g); this._out(g, 'sfx', 0, 0.2); n.start(t, Math.random()); n.stop(t + 0.06);
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(50, t + 0.15);
    const og = ctx.createGain(); this._env(og, t, 0.002, 0.35, 0.18);
    o.connect(og); this._out(og, 'sfx', 0, 0.3); o.start(t); o.stop(t + 0.22);
  }
  back() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(90, t + 0.12);
    const g = ctx.createGain(); this._env(g, t, 0.003, 0.12, 0.14);
    o.connect(g); this._out(g, 'sfx', 0, 0.25); o.start(t); o.stop(t + 0.18);
  }
  // The dealer's voice: low, garbled, formant-filtered blips.
  // The House "speaks" in soft clicks, one per letter, like dialogue in
  // classic adventure games: a short woody tick (pitch-dropping triangle)
  // plus a tiny filtered-noise transient for the mechanical edge. Pitch
  // drifts a little with each letter so lines have a cadence, not a drone.
  voice(seed = Math.random()) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    if (this._lastClick && t - this._lastClick < 0.034) return; // never buzz on fast text
    this._lastClick = t;
    const f = 560 + seed * 150 + (Math.random() - 0.5) * 24;

    // tonal tick
    const o = ctx.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f * 0.62, t + 0.028);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400; lp.Q.value = 0.7;
    const g = ctx.createGain(); this._env(g, t, 0.0015, 0.13, 0.04);
    o.connect(lp).connect(g);
    this._out(g, 'voice', 0, 0.12);
    o.start(t); o.stop(t + 0.06);

    // click transient
    const n = ctx.createBufferSource(); n.buffer = this.noise;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2600 + seed * 900; bp.Q.value = 1.6;
    const ng = ctx.createGain(); this._env(ng, t, 0.0008, 0.07, 0.012);
    n.connect(bp).connect(ng);
    this._out(ng, 'voice', 0, 0.06);
    n.start(t, Math.random() * 1.5); n.stop(t + 0.025);
  }
}

export const audio = new AudioEngine();
