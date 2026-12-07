// The room's living lights, shared by everything that draws the bar: the
// lamp flutters and drops out, the neon buzzes with a bad letter, the TV
// flickers, the bar bulb is dying, lightning comes through the window, the
// clock ticks (sometimes backwards) and the security cameras pan. Values
// are plain numbers the 3D world reads each frame; events feed the audio.
export const NEON_LETTER_COUNT = 10; // T H E L A S T B E T

export class FxDriver {
  constructor(settings) {
    this.settings = settings;
    this.listeners = {};
    this.fx = {
      lamp: 1, lampSway: 0, neon: 1, neonLetters: new Float32Array(NEON_LETTER_COUNT).fill(1),
      tv: 0.8, tvGhost: 0, exit: 1, lightning: 0, clockSecond: 0, cameraAngles: [0.45, -0.45],
      brightness: 1, // global fade (menu transitions, blackouts)
      shake: 0, bar: 0.8,
    };
    this._fxState = {
      nextDrop: 4 + Math.random() * 6, drop: null,
      nextLightning: 9 + Math.random() * 12, flash: null,
      tickAcc: 0, nextNeonGlitch: 3, neonGlitch: null,
      camTargets: [0.45, -0.45], nextCam: [3, 5],
      nextGhost: 40 + Math.random() * 60, ghostT: 0,
    };
  }

  on(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  emit(ev, data) { (this.listeners[ev] || []).forEach((f) => f(data)); }

  // ------------------------------------------------------------ FX update
  update(dt, t) {
    const fx = this.fx, st = this._fxState;
    const flick = this.settings.flicker ?? 1;

    // Main lamp: constant subtle flutter + occasional dropouts.
    let lamp = 1 + (Math.sin(t * 31) * 0.5 + Math.sin(t * 17.3) * 0.5) * 0.025;
    st.nextDrop -= dt;
    if (st.nextDrop <= 0 && !st.drop) {
      const n = 2 + Math.floor(Math.random() * 4);
      st.drop = { t: 0, pattern: Array.from({ length: n }, () => [0.04 + Math.random() * 0.09, 0.08 + Math.random() * 0.45]) };
      st.nextDrop = 5 + Math.random() * 14;
      this.emit('flicker', { strength: 1 });
    }
    if (st.drop) {
      st.drop.t += dt;
      let acc = 0, v = 1, done = true;
      for (const [len, level] of st.drop.pattern) {
        if (st.drop.t < acc + len) { v = level; done = false; break; }
        acc += len;
        if (st.drop.t < acc + 0.05) { v = 1; done = false; break; }
        acc += 0.05;
      }
      lamp *= v;
      if (done) st.drop = null;
    }
    fx.lamp = 1 - (1 - lamp) * flick;
    fx.lampSway = (Math.sin(t * 0.55) * 1.8 + Math.sin(t * 1.37) * 0.5) * (0.4 + 0.6 * flick);

    // Neon: buzz + a couple of unreliable letters.
    fx.neon = 0.9 + Math.sin(t * 50) * 0.03 + Math.random() * 0.04;
    st.nextNeonGlitch -= dt;
    if (st.nextNeonGlitch <= 0) {
      st.neonGlitch = { letter: Math.random() < 0.6 ? 7 : Math.floor(Math.random() * NEON_LETTER_COUNT), t: 0, len: 0.3 + Math.random() * 1.2 };
      st.nextNeonGlitch = 2 + Math.random() * 7;
    }
    fx.neonLetters.fill(1);
    if (st.neonGlitch) {
      st.neonGlitch.t += dt;
      fx.neonLetters[st.neonGlitch.letter] = Math.random() < 0.55 ? 0.08 : 1;
      if (st.neonGlitch.t > st.neonGlitch.len) st.neonGlitch = null;
    }
    // neon and lamp share a circuit: dropouts dim the neon a touch
    if (st.drop) fx.neon *= 0.75 + 0.25 * fx.lamp;

    // TV
    fx.tv = 0.55 + Math.random() * 0.35;
    st.nextGhost -= dt;
    if (st.nextGhost <= 0) { st.ghostT = 0.18; st.nextGhost = 45 + Math.random() * 90; }
    if (st.ghostT > 0) { st.ghostT -= dt; fx.tvGhost = 1; } else fx.tvGhost = 0;

    // Exit sign rarely stutters.
    fx.exit = Math.random() < 0.004 ? 0.2 : 1;
    // the bar bulb is dying: it sags, stutters and sometimes goes out
    st.barT = (st.barT || 0) - dt;
    if (st.barT <= 0) { st.barT = 0.05 + Math.random() * 0.25; st.barV = Math.random() < 0.06 ? 0.05 : Math.random() < 0.15 ? 0.35 + Math.random() * 0.3 : 0.75 + Math.random() * 0.2; }
    fx.bar = (fx.bar ?? 0.8) + ((st.barV ?? 0.8) - (fx.bar ?? 0.8)) * Math.min(1, dt * 18);

    // Lightning.
    st.nextLightning -= dt;
    if (st.nextLightning <= 0 && !st.flash) {
      st.flash = { t: 0, strength: 0.7 + Math.random() * 0.5 };
      st.nextLightning = 16 + Math.random() * 30;
      this.emit('lightning', { strength: st.flash.strength });
    }
    if (st.flash) {
      const ft = (st.flash.t += dt);
      let v = 0;
      if (ft < 0.06) v = 1; else if (ft < 0.12) v = 0.15; else if (ft < 0.2) v = 0.85; else v = Math.max(0, 0.85 - (ft - 0.2) * 1.8);
      fx.lightning = v * st.flash.strength * (0.35 + 0.65 * flick);
      if (ft > 0.8) { st.flash = null; fx.lightning = 0; }
    }

    // Clock: ticks every second, sometimes backwards.
    st.tickAcc += dt;
    if (st.tickAcc >= 1) {
      st.tickAcc -= 1;
      const back = Math.random() < 0.08;
      fx.clockSecond = (fx.clockSecond + (back ? -1 : 1) + 60) % 60;
      this.emit('tick', { back });
    }

    // Security cameras pan slowly and sometimes snap to a new target.
    for (let i = 0; i < 2; i++) {
      st.nextCam[i] -= dt;
      if (st.nextCam[i] <= 0) {
        const sign = i === 0 ? 1 : -1;
        st.camTargets[i] = sign * (0.2 + Math.random() * 0.6);
        st.nextCam[i] = 3 + Math.random() * 6;
        this.emit('camera', { index: i });
      }
      fx.cameraAngles[i] += (st.camTargets[i] - fx.cameraAngles[i]) * Math.min(1, dt * 0.8);
    }

    fx.shake = Math.max(0, fx.shake - dt * 3);
  }

  // Force a blackout pulse (e.g. eliminations).
  blackout(level = 0.1, duration = 0.35) {
    const st = this._fxState;
    st.drop = { t: 0, pattern: [[duration, level], [0.06, 0.6], [0.05, level]] };
  }
  thunderNow(strength = 1) {
    this._fxState.nextLightning = 0;
  }

}
