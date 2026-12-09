// THE CHAMBER's sounds, synthesized like the rest of the house's (audio.js):
// small hard things on felt and brass, the revolver's working parts, the
// turntable's ratchet, the stick, the brass cups, the body coming back to
// itself, the ringing in your own head, and THE LAST BET's drone.
// play(kind, pan, extra) is driven by Chamber3D's 'sound' events.

export class ChamberSfx {
  constructor(audio) { this.a = audio; this.drone = null; }
  get ctx() { return this.a.ctx; }

  // ---------------------------------------------------------------- primitives
  // a short filtered tick of noise (metal on metal, a click)
  _tick(t, f, q, v, d, pan, rev = 0.35, type = 'bandpass') {
    const ctx = this.ctx, n = this.a._noise();
    const bp = ctx.createBiquadFilter(); bp.type = type; bp.frequency.value = f; bp.Q.value = q;
    const g = ctx.createGain(); this.a._env(g, t, 0.0006, v, d);
    n.connect(bp).connect(g); this.a._out(g, 'sfx', pan, rev);
    n.start(t, Math.random() * 1.5); n.stop(t + d + 0.03);
  }
  // a pitched body under a hit: a dropping sine (wood, felt, flesh)
  _thump(t, f0, f1, v, d, pan, rev = 0.2, type = 'sine') {
    const ctx = this.ctx, o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + d * 0.7);
    const g = ctx.createGain(); this.a._env(g, t, 0.001, v, d);
    o.connect(g); this.a._out(g, 'sfx', pan, rev); o.start(t); o.stop(t + d + 0.05);
  }
  // a little bell of partials (brass ringing)
  _ring(t, fs, v, d, pan, rev = 0.5) {
    const ctx = this.ctx;
    fs.forEach((f, i) => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f * (1 + (Math.random() - 0.5) * 0.004);
      const g = ctx.createGain(); this.a._env(g, t, 0.001, v / (1 + i * 0.7), d / (1 + i * 0.35));
      o.connect(g); this.a._out(g, 'sfx', pan, rev); o.start(t); o.stop(t + d + 0.05);
    });
  }
  // a dragging noise (felt, a sleeve, the stick sliding)
  _drag(t, dur, f, v, pan, q = 0.8, rev = 0.15) {
    const ctx = this.ctx, n = this.a._noise();
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + dur * 0.25);
    g.gain.exponentialRampToValueAtTime(v * 0.7, t + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    n.connect(bp).connect(g); this.a._out(g, 'sfx', pan, rev);
    n.start(t, Math.random() * 1.5); n.stop(t + dur + 0.02);
  }
  // a bone giving: a sharp crack with a wet edge
  _crack(t, v, pan, pitch = 1) {
    this._tick(t, 1800 * pitch, 1.4, v, 0.018, pan, 0.25, 'highpass');
    this._tick(t + 0.004, 900 * pitch, 3, v * 0.7, 0.05, pan, 0.25);
    this._thump(t, 180 * pitch, 70, v * 0.5, 0.08, pan, 0.15);
    // a little gristle after it
    for (let i = 0; i < 4; i++) this._tick(t + 0.03 + i * 0.012 + Math.random() * 0.01, 600 + Math.random() * 900, 4, v * 0.2, 0.02, pan, 0.1);
  }
  // a breath drawn through blood: noise through a vocal formant, bubbling
  _breath(t, dur, v, pan, wet = 1) {
    const ctx = this.ctx, n = this.a._noise();
    const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 700; f1.Q.value = 2.5;
    const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 1500; f2.Q.value = 3;
    f1.frequency.setValueAtTime(500, t); f1.frequency.linearRampToValueAtTime(900, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + dur * 0.55);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    // the bubbling: an amplitude flutter
    const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 22 + Math.random() * 8;
    const lg = ctx.createGain(); lg.gain.value = v * 0.6 * wet;
    lfo.connect(lg).connect(g.gain);
    n.connect(f1).connect(g); n.connect(f2).connect(g);
    this.a._out(g, 'sfx', pan, 0.2);
    n.start(t, Math.random()); n.stop(t + dur + 0.05); lfo.start(t); lfo.stop(t + dur);
  }

  // ---------------------------------------------------------------- the sounds
  play(kind, pan = 0, x = {}) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    switch (kind) {
      // the turntable
      case 'turnStart': this._thump(t, 90, 60, 0.18, 0.2, pan, 0.3); this._drag(t, 0.5, 300, 0.05, pan, 1.5); break;
      case 'ratchet': this._tick(t, 3400, 9, 0.09, 0.012, pan, 0.25); this._tick(t + 0.008, 1900, 6, 0.05, 0.015, pan, 0.2); break;
      case 'turnStop': this._tick(t, 2600, 5, 0.2, 0.02, pan, 0.4); this._thump(t, 140, 80, 0.22, 0.12, pan, 0.3); break;
      // the revolver
      case 'gunUp': this.a.gunPickup(pan); break;
      case 'gunDown': this.a.gunDown(pan); break;
      case 'gunDrop':
        this._thump(t, 160, 60, 0.55, 0.18, pan, 0.3);
        this._tick(t, 1500, 2, 0.25, 0.05, pan, 0.3);
        this._thump(t + 0.14, 130, 70, 0.18, 0.1, pan, 0.25);
        break;
      case 'swingOut': this._tick(t, 2800, 8, 0.22, 0.03, pan, 0.4); this._ring(t + 0.01, [2350, 3900], 0.03, 0.3, pan); break;
      case 'snap':
        this._tick(t, 2200, 4, 0.5, 0.025, pan, 0.5);
        this._tick(t + 0.012, 4200, 6, 0.25, 0.03, pan, 0.4);
        this._thump(t, 260, 120, 0.2, 0.06, pan, 0.3);
        break;
      case 'spin': {
        // the cylinder freewheeling: clicks slowing down
        let dt = 0;
        for (let i = 0; i < 22; i++) { const gap = 0.022 + i * i * 0.0011; dt += gap; this._tick(t + dt, 3600 - i * 40, 10, 0.12 * (1 - i / 26), 0.01, pan, 0.3); }
        this._drag(t, dt, 5200, 0.025, pan, 3);
        break;
      }
      case 'spinTick': this._tick(t, 3500, 10, 0.12, 0.01, pan, 0.3); break;
      case 'index': this._tick(t, 3000, 8, 0.2, 0.015, pan, 0.35); this._tick(t + 0.03, 2400, 7, 0.12, 0.015, pan, 0.3); break;
      case 'roundIn': this._tick(t, 1900, 3, 0.16, 0.04, pan, 0.25); this._ring(t + 0.03, [3100, 5200], 0.025, 0.12, pan, 0.2); this._tick(t + 0.035, 900, 2, 0.1, 0.03, pan, 0.2); break;
      case 'pluck': this._tick(t, 2600, 4, 0.14, 0.03, pan, 0.25); this._ring(t + 0.01, [2700, 4600], 0.02, 0.15, pan); break;
      case 'roundDown': this._ring(t, [3300, 5400, 8100], 0.05, 0.25, pan); this._thump(t, 400, 200, 0.06, 0.04, pan); break;
      case 'tipOut': for (let i = 0; i < (x.n || 3); i++) { this._ring(t + i * 0.07 + Math.random() * 0.03, [2900 + Math.random() * 600, 5200], 0.045, 0.2, pan); this._thump(t + i * 0.07, 500, 220, 0.05, 0.04, pan); } break;
      case 'tinDrop': this._ring(t, [1350, 2210, 3500], 0.08, 0.5, pan, 0.4); this._thump(t, 300, 150, 0.1, 0.08, pan); break;
      case 'pocket': this._drag(t, 0.35, 900, 0.07, pan, 1); this._tick(t + 0.3, 1200, 2, 0.06, 0.04, pan, 0.15); break;
      case 'cockStart': this._tick(t, 1600, 2, 0.05, 0.03, pan, 0.15); break;
      case 'cock': case 'secondCock': this.a.gunCock(pan); if (kind === 'secondCock') this._ring(t + 0.1, [1900, 3100], 0.03, 0.4, pan); break;
      case 'hush':
        // the room holds its breath: everything else falls away, one heartbeat
        this.a.heartbeat(x.self ? 3 : 2);
        break;
      case 'dryClick':
        // the hammer falls on nothing
        this._tick(t, 3600, 5, 0.6, 0.02, pan, 0.7);
        this._tick(t + 0.006, 1700, 4, 0.35, 0.04, pan, 0.6);
        this._thump(t, 330, 160, 0.18, 0.05, pan, 0.5);
        break;
      case 'shot': this.a.gunshot(pan); break;
      case 'peek': this._tick(t, 2500, 6, 0.06, 0.02, pan, 0.3); break;
      // the cups
      case 'cupDown': this._ring(t, [880, 1420, 2330], 0.06, 0.35, pan, 0.4); this._thump(t, 220, 120, 0.14, 0.07, pan); break;
      case 'cupsLift': for (let i = 0; i < (x.n || 5); i++) { const d = i * 0.06 + Math.random() * 0.04; this._ring(t + d, [930 + i * 17, 1510 + i * 23], 0.03, 0.4, 0, 0.5); this._drag(t + d, 0.12, 2500, 0.02, 0, 2); } break;
      case 'seal': this._tick(t, 2100, 7, 0.16, 0.02, pan, 0.4); this._ring(t + 0.01, [1240, 1980], 0.035, 0.3, pan); break;
      case 'chips': this.a.chips(x.n || 4, pan); break;
      case 'chipsIn': this.a.chips(x.n || 6, pan); break;
      case 'cascade': {
        // the pot pours to the last one: a long run of chips
        for (let i = 0; i < 14; i++) setTimeout(() => this.a.chips(6, pan * 0.6 + (Math.random() - 0.5) * 0.3), i * 140);
        break;
      }
      case 'exposed':
        // the red lamp comes on: a relay and a low hum
        this._tick(t, 900, 3, 0.25, 0.04, pan, 0.5);
        this._thump(t, 60, 55, 0.12, 1.4, pan, 0.6, 'triangle');
        break;
      // the stick
      case 'stickUp': this._drag(t, 0.3, 1100, 0.05, pan, 1.2); this._tick(t, 700, 2, 0.06, 0.05, pan, 0.3); break;
      case 'stickHit': this._thump(t, 240, 110, 0.35, 0.08, pan, 0.3, 'triangle'); this._tick(t, 1300, 2, 0.35, 0.04, pan, 0.4); break;
      case 'stickHook': this._tick(t, 1500, 3, 0.15, 0.03, pan, 0.25); break;
      case 'sweep': this._drag(t, 0.6, 700, 0.08, pan, 0.9); break;
      case 'tap': this._tick(t, 1900, 4, 0.12, 0.02, pan, 0.3); break;
      case 'cardSlap': this.a.cardSlap(pan); break;
      // the body coming back
      case 'reviveStart': this._thump(t, 50, 40, 0.15, 1.2, pan, 0.6, 'triangle'); break;
      case 'jerk': this._thump(t, 120, 55, 0.4, 0.15, pan, 0.2); this._drag(t, 0.12, 400, 0.06, pan, 1); this._breath(t + 0.02, 0.18, 0.08, pan, 0.2); break;
      case 'crack': this._crack(t, 0.5, pan, 0.85 + Math.random() * 0.3); break;
      case 'claw':
        // fingernails on the leather of the rail
        for (let i = 0; i < 5; i++) this._drag(t + i * 0.09, 0.08, 3200 + Math.random() * 1200, 0.03, pan, 4);
        this._thump(t, 140, 90, 0.18, 0.08, pan, 0.2);
        break;
      case 'neck':
        // the head rolled back into place: a long grinding pop
        this._drag(t, 0.5, 260, 0.08, pan, 1.5, 0.1);
        this._crack(t + 0.48, 0.6, pan, 0.7);
        break;
      case 'breath': this._breath(t, 0.9, 0.16, pan, 1); break;
      case 'eyes': this._tick(t, 5200, 2, 0.03, 0.08, pan, 0.4); break;
      default: break;
    }
  }

  // your own head after a hit: a high ringing that fades over seconds
  ringing(sec = 5) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    for (const [f, v] of [[4180, 0.06], [4243, 0.04], [6900, 0.015]]) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.05);
      g.gain.setValueAtTime(v, t + 1.2); g.gain.exponentialRampToValueAtTime(0.0001, t + sec);
      o.connect(g); this.a._out(g, 'sfx', 0, 0.05); o.start(t); o.stop(t + sec + 0.1);
    }
    // the world under it, muffled: a low rumble
    this._thump(t, 45, 35, 0.25, sec * 0.6, 0, 0.3, 'triangle');
  }

  // THE LAST BET: the music falls away to a low drone and a slow pulse
  lastBet(on) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime, A = this.a;
    if (A.musicOut) A.musicOut.gain.setTargetAtTime(on ? 0.12 : 0.5, t, on ? 1.2 : 2);
    if (on && !this.drone) {
      const out = ctx.createGain(); out.gain.setValueAtTime(0.0001, t); out.gain.exponentialRampToValueAtTime(0.5, t + 4);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 180; lp.Q.value = 6;
      const oscs = [];
      for (const [f, v] of [[27.5, 0.22], [27.62, 0.22], [41.2, 0.09], [55.0, 0.05], [58.3, 0.035]]) {
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
        const g = ctx.createGain(); g.gain.value = v;
        o.connect(g).connect(lp); o.start(); oscs.push(o);
      }
      // the slow pulse: the filter opening like a breath, every four seconds
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.25;
      const lg = ctx.createGain(); lg.gain.value = 90;
      lfo.connect(lg).connect(lp.frequency); lfo.start(); oscs.push(lfo);
      lp.connect(out);
      A._out(out, 'music', 0, 0.5);
      this.drone = { out, oscs };
    } else if (!on && this.drone) {
      const d = this.drone; this.drone = null;
      d.out.gain.setTargetAtTime(0.0001, t, 1.2);
      setTimeout(() => d.oscs.forEach((o) => { try { o.stop(); } catch (e) { /* stopped */ } }), 6000);
    }
  }
}
