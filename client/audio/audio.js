// AudioEngine: the club's sound. Every sound is modelled, not sampled: the
// recipes in sfx/ render physical models (struck and rubbed bodies, blast
// waves, airflow, voices, instruments) into buffers (bank.js), which are
// played from where they happen around you (HRTF) into a model of the room
// itself (room.js: its reflections and its tail). Your ears are part of the
// chain: a shot at arm's length leaves the world muffled and ringing.
// Buses: music, ambience, sfx, voice -> ears -> master.

import { SoundBank } from './bank.js';
import { roomIR } from './room.js';
import { REVOLVER } from './sfx/revolver.js';
import { TABLE_SFX } from './sfx/table.js';
import { BODY } from './sfx/body.js';
import { RIG } from './sfx/rig.js';
import { AMBIENCE } from './sfx/ambience.js';
import { MUSIC } from './sfx/music.js';

// what the table needs first; the rest renders after, in idle slices
const FIRST = ['uiHover', 'uiClick', 'uiBack', 'rain', 'hum', 'drone', 'cardDeal', 'cardFlip', 'chip', 'chipsFew', 'chipsPile', 'knock',
  'pickup', 'cock', 'dryClick', 'shot', 'shotRoom', 'impact', 'splat', 'down', 'bodySlump', 'beat', 'syl'];

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.started = false;
    this.vol = { master: 0.8, music: 0.55, sfx: 0.8, ambience: 0.7, voice: 0.8 };
    this.tension = 0;
    this._timers = [];
    this._prevCh = ' ';
  }

  // Must be called from a user gesture.
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 8; comp.ratio.value = 3; comp.attack.value = 0.004; comp.release.value = 0.25;
    this.master.connect(comp).connect(ctx.destination);
    // the ears: everything heard passes through them; after a close shot
    // they close down (a low-pass and a loss of level) and recover slowly
    this.ear = ctx.createBiquadFilter(); this.ear.type = 'lowpass'; this.ear.frequency.value = 20000; this.ear.Q.value = 0.5;
    this.earGain = ctx.createGain();
    this.ear.connect(this.earGain).connect(this.master);
    // the ringing in them is not in the room: it bypasses the deafness
    this.inHead = ctx.createGain(); this.inHead.connect(this.master);
    this.bus = {};
    for (const k of ['music', 'ambience', 'sfx', 'voice']) {
      this.bus[k] = ctx.createGain();
      this.bus[k].connect(this.ear);
    }
    // the room: its measured-style impulse (image-source early reflections,
    // a frequency-dependent tail); unit energy, so the sends mean what they say
    this.reverb = ctx.createConvolver();
    this.reverb.normalize = false;
    const [L, R] = roomIR(ctx.sampleRate, { len: 1.5 });
    const ir = ctx.createBuffer(2, L.length, ctx.sampleRate);
    ir.getChannelData(0).set(L); ir.getChannelData(1).set(R);
    this.reverb.buffer = ir;
    this.reverbOut = ctx.createGain();
    this.reverbOut.gain.value = 0.6;
    this.reverb.connect(this.reverbOut).connect(this.ear);
    // the listener sits at the table, facing the dealer
    const Lr = ctx.listener;
    if (Lr.forwardX) { Lr.forwardX.value = 0; Lr.forwardY.value = 0; Lr.forwardZ.value = -1; Lr.upX.value = 0; Lr.upY.value = 1; Lr.upZ.value = 0; }
    else if (Lr.setOrientation) Lr.setOrientation(0, 0, -1, 0, 1, 0);
    this.bank = new SoundBank(this, ctx.sampleRate).add(REVOLVER).add(TABLE_SFX).add(BODY).add(RIG).add(AMBIENCE).add(MUSIC);
    this.bank.warm(FIRST);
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

  // ------------------------------------------------------------ routing
  // place a sound: 'hrtf' (default for things at the table: pan -1..1 is the
  // bearing, -80..80 degrees, a little below the ear), 'pan' (a plain stereo
  // placement, for the room's ambience) or 'none' (already stereo, or in
  // your own head); and send some of it into the room
  _out(node, bus = 'sfx', pan = 0, reverb = 0.2, space) {
    const ctx = this.ctx;
    let n = node;
    const sp = space || (bus === 'sfx' || bus === 'voice' ? 'hrtf' : 'pan');
    if (sp === 'hrtf' && ctx.createPanner) {
      const p = ctx.createPanner();
      p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = 1; p.rolloffFactor = 0;
      const az = Math.max(-1, Math.min(1, pan)) * 80 * Math.PI / 180, r = 1.4;
      const x = Math.sin(az) * r, y = -0.3, z = -Math.cos(az) * r;
      if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; } else p.setPosition(x, y, z);
      n.connect(p); n = p;
    } else if (sp === 'pan' && pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); n.connect(p); n = p;
    }
    n.connect(this.bus[bus]);
    if (reverb > 0) {
      const s = ctx.createGain(); s.gain.value = reverb; n.connect(s).connect(this.reverb);
    }
  }
  _every(fn, minMs, maxMs) {
    const loop = () => {
      fn();
      this._timers.push(setTimeout(loop, minMs + Math.random() * (maxMs - minMs)));
    };
    this._timers.push(setTimeout(loop, minMs + Math.random() * (maxMs - minMs)));
  }
  // play a rendered sound (see bank.js for the options)
  play(name, o) { return this.ctx && this.bank ? this.bank.play(name, o) : null; }
  // the ears closing down for a while: cut to fc, recovering over sec;
  // with a level loss of db
  deafen(fc = 1500, sec = 3, db = -8, at = null) {
    if (!this.ctx) return;
    const t = at ?? this.ctx.currentTime, f = this.ear.frequency, g = this.earGain.gain;
    f.cancelScheduledValues(t); g.cancelScheduledValues(t);
    f.setValueAtTime(Math.min(f.value, fc), t); f.setTargetAtTime(20000, t + sec * 0.25, sec * 0.35);
    g.setValueAtTime(Math.min(g.value, Math.pow(10, db / 20)), t); g.setTargetAtTime(1, t + sec * 0.2, sec * 0.3);
  }

  // ------------------------------------------------------------ ambience
  startAmbience() {
    if (!this.ctx || this._amb) return;
    this._amb = true;
    const t = this.ctx.currentTime;
    // rain on the street and the high windows, a gutter running over
    const rain = this.play('rain', { bus: 'ambience', loop: true, gain: 0.0001, rev: 0.05, space: 'none', jitter: 0 });
    if (rain) rain.gain.gain.setTargetAtTime(0.14, t, 1.2); // (through the walls: a hush, not a roar)
    // the old wiring
    const hum = this.play('hum', { bus: 'ambience', loop: true, gain: 1, rev: 0.1, space: 'none', jitter: 0 });
    this.humGain = hum && hum.gain;
    if (this.humGain) this.humGain.gain.value = 0.12;
    // a drop from the ceiling into a puddle on the boards; the timbers settling
    this._every(() => this.play('drip', { bus: 'ambience', pan: (Math.random() - 0.5) * 1.6, gain: 0.25 + Math.random() * 0.2, rev: 0.45 }), 2500, 9000);
    this._every(() => this.play('creak', { bus: 'ambience', pan: (Math.random() - 0.5) * 1.4, gain: 0.35 + Math.random() * 0.3, rev: 0.7 }), 9000, 22000);
  }

  // ------------------------------------------------------------ music
  startMusic() {
    if (!this.ctx || this._music) return;
    const ctx = this.ctx, t = ctx.currentTime;
    this._music = true;
    // everything musical goes through musicOut (THE LAST BET pulls it down)
    const out = (this.musicOut = ctx.createGain());
    out.gain.value = 0.0001; out.gain.exponentialRampToValueAtTime(0.5, t + 6);
    this._out(out, 'music', 0, 0.35, 'none');
    const mus = (name, o) => {
      const s = this.play(name, { ...o, bus: 'music', rev: 0, space: 'none' });
      // (reroute through musicOut)
      if (s) { s.gain.disconnect(); s.gain.connect(out); }
      return s;
    };
    // two basses holding a low D, and a wet finger on two glasses over them
    mus('drone', { loop: true, gain: 0.38, jitter: 0 });
    mus('glass', { loop: true, gain: 0.09, jitter: 0 });
    this._mus = mus;
    // heartbeat bus (used for tension)
    this.heartGain = ctx.createGain(); this.heartGain.gain.value = 1;
    this._out(this.heartGain, 'music', 0, 0.02, 'none');
    this._every(() => this._musicBox(), 7000, 15000);
    this._heartLoop();
  }
  // a broken music box somewhere in the room: a few notes of D minor, out of tune
  _musicBox() {
    const ctx = this.ctx;
    const scale = [293.66, 349.23, 415.3, 440, 554.37, 587.33];
    const n = 3 + Math.floor(Math.random() * 3), pan = (Math.random() - 0.5) * 1.2;
    let t = ctx.currentTime + 0.05;
    for (let i = 0; i < n; i++) {
      const f = scale[Math.floor(Math.random() * scale.length)] * (Math.random() < 0.3 ? 0.5 : 1) * (1 + (Math.random() - 0.5) * 0.012);
      const lo = f < 300;
      this.play(lo ? 'tineLo' : 'tine', { bus: 'music', at: t, rate: f / (lo ? 220 : 440), jitter: 0.003, gain: 0.16, pan, rev: 0.9, space: 'pan' });
      t += 0.35 + Math.random() * 0.5;
    }
  }
  _heartLoop() {
    const beat = () => {
      if (this.tension > 0.05 && this.heartGain) {
        const s = this.play('beat', { bus: 'music', gain: 0.75 * this.tension, rev: 0, space: 'none', jitter: 0.01 });
        if (s) { s.gain.disconnect(); s.gain.connect(this.heartGain); }
      }
      this._timers.push(setTimeout(beat, 1000 - this.tension * 380));
    };
    beat();
  }
  setTension(v) { this.tension = Math.max(0, Math.min(1, v)); }

  // ------------------------------------------------------------ world sfx
  // the wall clock to the left, every second (sometimes backwards)
  tick(back = false) { this.play(back ? 'clockBack' : 'clock', { bus: 'ambience', pan: -0.55, gain: back ? 0.4 : 0.22, rev: 0.4, space: 'hrtf' }); }
  // the briefcase's combination dial: a detent (heavy on the set number)
  dial(heavy = false) { this.play(heavy ? 'dialSet' : 'dial', { pan: 0, gain: heavy ? 0.6 : 0.4, rev: 0.15 }); }
  thunder(strength = 1) {
    if (!this.ctx) return;
    const at = this.ctx.currentTime + 0.4 + Math.random() * 1.2;
    this.play('thunder', { bus: 'ambience', v: strength > 0.8 ? 0 : 1 + Math.floor(Math.random() * 2), gain: 0.9 * Math.min(1.2, strength), at, rev: 0.15, space: 'none' });
  }
  flickerBuzz() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.play('flicker', { bus: 'ambience', pan: (Math.random() - 0.5) * 0.8, gain: 0.35, rev: 0.3 });
    if (this.humGain) { this.humGain.gain.setValueAtTime(0.3, t); this.humGain.gain.setTargetAtTime(0.12, t + 0.1, 0.2); }
  }
  servo(pan = 0) { this.play('servo', { bus: 'ambience', pan, gain: 0.25, rev: 0.25 }); }
  chairScrape(pan = 0) { this.play('chairScrape', { pan, gain: 0.42, rev: 0.4 }); }
  cardDeal(pan = 0) { this.play('cardDeal', { pan, gain: 0.315, rev: 0.12 }); }
  cardFlip(pan = 0) { this.play('cardFlip', { pan, gain: 0.338, rev: 0.12 }); }
  cardPeek(pan = 0) { this.play('cardPeek', { pan, gain: 0.3, rev: 0.08 }); }
  cardSlap(pan = 0) { this.play('cardSlap', { pan, gain: 0.51, rev: 0.25 }); }
  // the deck riffled and bridged
  shuffle(pan = 0) { this.play('shuffle', { pan, gain: 0.4, rev: 0.15 }); }
  chips(count = 4, pan = 0) {
    if (count <= 1) this.play('chip', { pan, gain: 0.33, rev: 0.15 });
    else if (count <= 4) this.play('chipsFew', { pan, gain: 0.385, rev: 0.15 });
    else if (count <= 7) this.play('chipsPile', { pan, gain: 0.413, rev: 0.18 });
    else { this.play('chipsSlide', { pan, gain: 0.33, rev: 0.15 }); this.play('chipsPile', { pan, gain: 0.385, rev: 0.18, at: this.ctx && this.ctx.currentTime + 0.25 }); }
  }

  // ------------------------------------------------------------ the revolver
  // A .38 indoors at arm's length: the report itself (the hammer, the muzzle
  // blast, the cylinder gap, the frame ringing), the room's answer to it (its
  // own convolved take, glasses on the bar shivering), the bullet in a skull,
  // the blood landing; and everyone's ears closing.
  gunshot(pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.01;
    const v = Math.floor(Math.random() * this.bank.vars('shot'));
    this.play('shot', { pan, gain: 1.1, rev: 0, at: t, v, jitter: 0.01 });
    this.play('shotRoom', { gain: 0.8, rev: 0, at: t, v: v % this.bank.vars('shotRoom'), space: 'none', jitter: 0.01 });
    this.play('impact', { pan, gain: 0.55, rev: 0.15, at: t + 0.0025 });
    this.splat(pan, t + 0.05);
    if (Math.random() < 0.5) this.play('glassRing', { bus: 'ambience', pan: (Math.random() - 0.5) * 1.6, gain: 0.12, rev: 0.5, at: t + 0.04 });
    // the ears: a shot in a small room leaves everyone half deaf for a moment
    this.deafen(2600, 2.4, -6, t + 0.03);
    // everything else falls away for a moment
    for (const k of ['music', 'ambience']) {
      const b = this.bus[k].gain;
      b.cancelScheduledValues(t);
      b.setValueAtTime(this.vol[k] * 0.06, t + 0.02);
      b.setTargetAtTime(this.vol[k], t + 1.6, 1.4);
    }
  }
  // what the bullet does on the way out: blood across the felt, dripping
  splat(pan = 0, at = null) { this.play('splat', { pan: pan * 0.8, gain: 0.55, rev: 0.2, at }); }
  // a dead weight settling into leather; the arms dropping
  bodySlump(pan = 0) { this.play('bodySlump', { pan, gain: 0.68, rev: 0.3 }); }
  // steel lifted off felt: the fingers closing, the weight leaving the cloth
  gunPickup(pan = 0) { this.play('pickup', { pan, gain: 0.56, rev: 0.2 }); }
  // the hammer drawn back: the thumb, the mainspring, the bolt, the sear's notch
  gunCock(pan = 0) { this.play('cock', { pan, gain: 0.712, rev: 0.3 }); }
  // the hammer falling on an empty chamber
  dryFire(pan = 0) { this.play('dryClick', { pan, gain: 0.8, rev: 0.45 }); }
  // laid back down on the felt
  gunDown(pan = 0) { this.play('down', { pan, gain: 0.595, rev: 0.22 }); }
  // an old upright, rising through a D minor with a sharp seventh in it
  winner() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 0.02;
    [[146.8, 0], [174.6, 0.25], [220, 0.5], [277.2, 0.75]].forEach(([f, d]) => this.play('piano', { bus: 'music', at: t + d, rate: f / 220, jitter: 0.002, gain: 0.45, pan: -0.3 + d * 0.5, rev: 0.6, space: 'pan' }));
  }
  // a fist of bass notes, pedal down, a bass bowed under it
  stinger() { this.play('stinger', { bus: 'music', gain: 0.6, rev: 0.5, space: 'pan', jitter: 0.004 }); }

  // ------------------------------------------------------------ the briefcase
  caseThud(level = 1) { this.play('caseThud', { pan: 0, gain: (0.85 * level) * 0.7, rev: 0.3 }); }
  latch() { this.play('latch', { pan: 0, gain: 0.45, rev: 0.2 }); }
  lidCreak() { this.play('lidCreak', { pan: 0, gain: 0.35, rev: 0.25 }); }
  billDrop() { this.play('billDrop', { pan: (Math.random() - 0.5) * 0.4, gain: 0.27, rev: 0.1 }); }

  // ------------------------------------------------------------ UI
  // knuckles on the felt: two dull knocks
  knock(pan = 0) { this.play('knock', { pan, gain: 0.48, rev: 0.3 }); }
  // a pencil tapped on a pad when someone at the table says something
  chatBlip(pan = 0, mine = false) { this.play('noteTap', { pan, gain: (mine ? 0.3 : 0.4) * 0.6, rev: 0.12 }); }
  // ready: a single chip set down
  readyTick(pan = 0) { this.play('chip', { pan, gain: 0.303, rev: 0.15 }); }
  // analogue snow through the death camera's little speaker, crackling
  staticBurst(duration = 0.4) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const s = this.play('static', { loop: true, dur: duration + 0.05, fade: 0.04, gain: 0.45, rev: 0.15, space: 'none', offset: Math.random() * 1.5, jitter: 0 });
    if (s) for (let k = 0.05; k < duration - 0.05; k += 0.05) s.gain.gain.setValueAtTime(0.2 + Math.random() * 0.35, t + k);
  }
  // the heart, heard from inside: lub-dub, slowing
  heartbeat(beats = 4) {
    if (!this.ctx) return;
    let at = this.ctx.currentTime + 0.25, gap = 0.62;
    for (let b = 0; b < beats; b++) {
      this.play('beat', { at, gain: 0.9 * (1 - b / (beats + 1)), rev: 0, space: 'none', jitter: 0.01 });
      at += gap; gap *= 1.35;
    }
  }
  hover() { this.play('uiHover', { gain: 0.245, rev: 0.04, space: 'none' }); }
  click() { this.play('uiClick', { gain: 0.36, rev: 0.12, space: 'none' }); }
  back() { this.play('uiBack', { gain: 0.3, rev: 0.1, space: 'none' }); }
  // The dealer's voice: a deep, dry murmur, syllable by syllable, as his
  // words come up. Called once per character shown; a syllable starts at
  // each vowel that follows a consonant (or a space), its onset taken from
  // the letter before it.
  voice(ch = 'a') {
    if (!this.ctx) return;
    if (typeof ch !== 'string') ch = 'aeiou'[Math.floor(Math.max(0, Math.min(0.999, ch)) * 5)];
    const c = ch.toLowerCase(), prev = this._prevCh;
    this._prevCh = c;
    const vowels = 'aeiouy', V = vowels.indexOf(c);
    if (V < 0 || vowels.includes(prev)) {
      // a long run of consonants or digits still gets a murmur now and then
      if (V < 0 && /[0-9$]/.test(c) && Math.random() < 0.5) this._syl(4, 'y');
      return;
    }
    const onset = /[bdgkpqtc]/.test(prev) ? 1 : /[sfzxj]/.test(prev) ? 2 : /[mnlrw]/.test(prev) ? 3 : /[hv]/.test(prev) ? 4 : 0;
    this._syl(onset, vowels[V]);
  }
  _syl(onset, vowel) {
    const t = this.ctx.currentTime;
    if (this._lastSyl && t - this._lastSyl < 0.07) return; // never a buzz on fast text
    this._lastSyl = t;
    const vi = Math.max(0, 'aeiouy'.indexOf(vowel)), take = Math.random() < 0.5 ? 0 : 30;
    this.play('syl', { bus: 'voice', v: take + onset * 6 + vi, pan: 0, gain: 0.42, rev: 0.22, jitter: 0.04 });
  }
}

export const audio = new AudioEngine();
