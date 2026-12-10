// THE CHAMBER's sounds: the revolver's working parts, the turntable's
// ratchet, the cane, the brass cups, the rig overhead, a body dying and a
// body coming back, the ringing in your own head, and THE LAST BET's drone.
// All of them are modelled takes from the engine's bank (sfx/*.js); this
// maps Chamber3D's 'sound' events onto them: play(kind, pan, extra).

const LOUD = new Set(['zap', 'rigPop', 'rigClank', 'rigStop', 'rigHum', 'convulse', 'gasp', 'agonal', 'deathRattle', 'neck', 'crack']);

export class ChamberSfx {
  constructor(audio) { this.a = audio; this.drone = null; }
  get ctx() { return this.a.ctx; }
  // (handling sounds sit well under the shot; the rig's violence does not)
  _p(name, pan, gain = 1, rev = 0.3, o = {}) { return this.a.play(name, { pan, gain: gain * (LOUD.has(name) ? 1 : 0.62), rev, ...o }); }

  play(kind, pan = 0, x = {}) {
    if (!this.ctx) return;
    const A = this.a, t = this.ctx.currentTime;
    switch (kind) {
      // the turntable
      case 'turnStart': this._p('turnStart', pan, 0.8, 0.3); break;
      case 'ratchet': this._p('ratchet', pan, 0.5, 0.25); break;
      case 'turnStop': this._p('turnStop', pan, 0.8, 0.35); break;
      // the revolver
      case 'gunUp': A.gunPickup(pan); break;
      case 'gunDown': A.gunDown(pan); break;
      case 'gunDrop': this._p('drop', pan, 1, 0.35); break;
      case 'swingOut': this._p('swingOut', pan, 0.9, 0.35); break;
      case 'snap': this._p('snap', pan, 1, 0.45); break;
      case 'spin': this._p('spin', pan, 0.9, 0.3); break;
      case 'spinTick': this._p('spinTick', pan, 0.55, 0.25); break;
      case 'index': this._p('index', pan, 0.8, 0.3); break;
      case 'roundIn': this._p('roundIn', pan, 0.9, 0.25); break;
      case 'pluck': this._p('pluck', pan, 0.8, 0.25); break;
      case 'roundDown': this._p('roundDown', pan, 0.8, 0.2); break;
      case 'tipOut':
        this._p('tipOut', pan, 0.9, 0.3);
        if ((x.n || 3) > 3) this._p('tipOut', pan, 0.5, 0.3, { at: t + 0.11 });
        break;
      case 'tinDrop': this._p('tinDrop', pan, 0.8, 0.35); break;
      case 'pocket': this._p('pocket', pan, 0.7, 0.15); break;
      case 'cockStart': this._p('thumb', pan, 0.7, 0.12); break;
      case 'cock': A.gunCock(pan); break;
      // the second time, slower, the whole room listening to it
      case 'secondCock': this._p('cock', pan, 1, 0.55, { rate: 0.97, jitter: 0.005 }); break;
      // the room holds its breath: everything else falls away, a heartbeat
      case 'hush': A.heartbeat(x.self ? 3 : 2); break;
      case 'dryClick': A.dryFire(pan); break;
      case 'shot': A.gunshot(pan); break;
      case 'peek': this._p('index', pan, 0.3, 0.2); break;
      // the cups and the chips
      case 'cupDown': this._p('cupDown', pan, 0.8, 0.3); break;
      case 'cupsLift': this._p('cupsLift', 0, 0.75, 0.35); break;
      case 'seal': this._p('seal', pan, 0.8, 0.3); break;
      case 'chips': A.chips(x.n || 4, pan); break;
      case 'chipsIn': this._p('chipsIn', pan, 0.8, 0.25); break;
      case 'cascade':
        // the pot pours to the last one: pile after pile pushed across the felt
        for (let i = 0; i < 7; i++) {
          const p2 = pan * 0.6 + (Math.random() - 0.5) * 0.3;
          this._p(i % 2 ? 'chipsPile' : 'chipsSlide', p2, 0.7, 0.2, { at: t + i * 0.28 + Math.random() * 0.06 });
        }
        break;
      // the red lamp: a relay, the choke humming
      case 'exposed': this._p('exposed', pan, 0.8, 0.45); break;
      // the cane
      case 'stickUp': this._p('stickUp', pan, 0.7, 0.2); break;
      case 'stickHit': this._p('stickHit', pan, 0.9, 0.35); break;
      case 'stickHook': this._p('stickHook', pan, 0.7, 0.2); break;
      case 'sweep': this._p('sweep', pan, 0.8, 0.2); break;
      case 'tap': this._p('tap', pan, 0.6, 0.25); break;
      case 'cardSlap': A.cardSlap(pan); break;
      // the body coming back
      case 'reviveStart': this._p('reviveStart', pan, 0.7, 0.5); break;
      case 'jerk': this._p('jerk', pan, 0.9, 0.25); break;
      case 'crack': this._p('crack', pan, 0.9, 0.25); break;
      case 'claw': this._p('claw', pan, 0.7, 0.2); break;
      case 'neck': this._p('neck', pan, 0.9, 0.2); break;
      case 'breath': this._p('breath', pan, 0.8, 0.2); break;
      case 'eyes': this._p('eyes', pan, 0.5, 0.15); break;
      case 'gasp': this._p('gasp', pan, 0.9, 0.25); break;
      // a death, after the shot (throes.js)
      case 'convulse': this._p('convulse', pan, 0.9, 0.25); break;
      case 'drum': this._p('drum', pan, 0.3 + 0.5 * Math.min(1, x.p || 1), 0.25); break;
      case 'agonal': this._p('agonal', pan, 0.5 + 0.4 * Math.min(1, x.p || 1), 0.2); break;
      case 'deathRattle': this._p('deathRattle', pan, 0.85, 0.2); break;
      // the rig
      case 'rigClank': this._p('rigClank', pan, 0.9, 0.7); break;
      case 'rigDown': this._p('rigDown', pan, 0.8, 0.55, { dur: (x.dur || 1.7) + 0.08, fade: 0.12 }); break;
      case 'rigUp': this._p('rigUp', pan, 0.75, 0.55, { dur: (x.dur || 1.8) + 0.08, fade: 0.2 }); break;
      case 'rigStop': this._p('rigStop', pan, 0.9, 0.6); break;
      case 'rigClamp': this._p('rigClamp', pan, 0.9, 0.3); break;
      case 'rigHum': this._p('rigHum', pan, 0.8, 0.45, { dur: (x.dur || 3.6) + 0.5, fade: 0.5, jitter: 0 }); break;
      case 'zap': {
        const pw = x.power || 1;
        this._p('zap', pan, 0.55 + 0.45 * pw, 0.5, { dur: x.dur || 0.5, fade: 0.05, rate: 0.96 + 0.08 * pw });
        break;
      }
      case 'twitch': this._p('twitch', pan, 0.4 + 0.5 * Math.min(1, x.power || 1), 0.2); break;
      case 'rigPop': this._p('rigPop', pan, 1, 0.6); break;
      case 'rigRelease': this._p('rigRelease', pan, 0.85, 0.35); break;
      default: break;
    }
  }

  // your own head after a shot at arm's length: the world muffled to a
  // thud, a high whistle in the ears, slowly giving the room back
  ringing(sec = 5) {
    if (!this.ctx) return;
    const A = this.a;
    A.deafen(650, sec * 0.9, -14);
    const s = A.play('tinnitus', { gain: 0.16, rev: 0, space: 'none', dur: sec, fade: Math.min(1.5, sec * 0.4), jitter: 0.01 });
    if (s) { s.gain.disconnect(); s.gain.connect(A.inHead); }
  }

  // THE LAST BET: the music falls away to a contrabass cluster at the
  // bottom of hearing, breathing every four seconds
  lastBet(on) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, A = this.a;
    if (A.musicOut) A.musicOut.gain.setTargetAtTime(on ? 0.12 : 0.5, t, on ? 1.2 : 2);
    if (on && !this.drone) {
      const d = A.play('lastBet', { bus: 'music', loop: true, gain: 0.0001, rev: 0.4, space: 'none', jitter: 0 });
      if (d) d.gain.gain.setTargetAtTime(0.85, t, 1.3);
      this.drone = d;
    } else if (!on && this.drone) {
      const d = this.drone; this.drone = null;
      d.gain.gain.cancelScheduledValues(t);
      d.gain.gain.setTargetAtTime(0.0001, t, 1.2);
      setTimeout(() => { try { d.src.stop(); } catch (e) { /* stopped */ } }, 6000);
    }
  }
}
