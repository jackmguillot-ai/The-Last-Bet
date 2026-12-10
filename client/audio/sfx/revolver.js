// The revolver: a heavy double-action .357 with wooden grips, and its
// rounds. One gun, one set of voices: every part of it is the same steel
// frame and barrel ringing (struck in a different place, so different modes
// speak), the cylinder's thicker, higher drum, the brass cases, the grip's
// dull wood; and the table under it, felt over a heavy wooden top.
//
// The report is built in layers the way a real one arrives at a listener a
// metre or two away in a small room: the hammer's fall a few milliseconds
// before anything; the muzzle blast as a Friedlander pressure wave (a jump
// of overpressure under half a millisecond long and the suction after it);
// the cylinder gap's own sideways blast; the gas jet's roar collapsing from
// the top down; the low push of the expanding gas; the frame and cylinder
// ringing from the recoil; all overloading the ear. The room's answer is
// rendered separately ('shotRoom', stereo): that direct sound convolved with
// the room's impulse response (room.js), with the bottles and glasses behind
// the bar shivering in it.

import { convolve, spectrum, env, at, modes, damp } from '../dsp.js';
import { TABLE, FELT, OAK_BLOCK as BLOCK, GLASS, skin, slide } from './materials.js';
import { roomIR } from '../room.js';

// ---------------------------------------------------------------- voices
// the frame and barrel (blued steel, bolted and pinned): dense modes from
// about 1 kHz up; free they ring for a tenth of a second, in a hand the
// grip damps them to a few hundredths
export const FRAME = modes(1101, 950, 15000, 38, 300, 0.22);
export const held = (m, k = 0.35) => damp(m, k);
// the cylinder: a thick drum bored six times, higher and shorter
const CYL = modes(1202, 2300, 16000, 22, 220, 0.18);
// a .357 case: a thin brass tube; loaded (a bullet in it, powder) it barely
// rings, empty it tinks
export const BRASS = [[4320, 1, 0.07], [6650, 0.7, 0.05], [9180, 0.45, 0.032], [11800, 0.3, 0.02], [14600, 0.15, 0.012], ...modes(1303, 5000, 16000, 10, 300, 0.4).map(([f, a, t]) => [f, a * 0.3, t])];
export { TABLE };
export const LOADED = damp(BRASS, 0.22);
// the grips: walnut screwed to the frame
const GRIP = modes(1404, 170, 2600, 14, 16, 0.5);



// ---------------------------------------------------------------- recipes
export const REVOLVER = {
  // ---- the report, as it reaches you directly: mono, placed by the engine
  shot: { len: 0.7, vars: 4, keep: true, fn: (p) => {
    // the hammer falls on the firing pin; 3 ms of lock time later, the shot
    p.strike(0, at(held(FRAME, 0.5), 0.15), 0.05, 0.00002, { click: 0.15 });
    const t0 = p.jit(0.0032, 0.1);
    // the muzzle blast: the pressure jump and the suction behind it
    p.friedlander(t0, 1.0, p.jit(0.00042, 0.12), 1.15);
    // the cylinder gap spitting sideways, a hair earlier and harsher
    p.friedlander(t0 - 0.00006, 0.42, p.jit(0.00022, 0.15), 1.4);
    // the jet of burning gas: a roar whose top collapses in milliseconds
    p.air(t0, 0.12, (s) => Math.exp(-s / 0.006) + 0.3 * Math.exp(-s / 0.026), [['lp', 16000, 1700, 0.6], ['hp', 160, 0, 0.6]], 0.6);
    // the bang's body: the mids the blast hammers into everything near it
    p.air(t0, 0.1, (s) => Math.min(1, s / 0.0004) * Math.exp(-s / 0.016), [['bp', 900, 600, 0.55]], 0.5, { color: 1 });
    // the cylinder gap's hiss, narrower
    p.air(t0, 0.04, (s) => Math.exp(-s / 0.008), [['bp', 6200, 3000, 1.1]], 0.22, { grain: 0.3 });
    // the push of the gas: the chest-thump under it all
    p.thump(t0, 135, 52, 0.55, 0.022, 0.012, { attack: 0.0006 });
    p.thump(t0, 62, 38, 0.26, 0.04, 0.025, { attack: 0.001 });
    // the recoil rings the frame, the cylinder rattles in its window
    p.modal(t0, p.pulse(0.00015), held(FRAME, 0.8), 0.22);
    p.strike(t0 + p.jit(0.0021, 0.3), CYL, 0.07, 0.00003, { click: 0.05 });
    p.strike(t0 + p.jit(0.0065, 0.3), CYL, 0.035, 0.00003, { click: 0.03 });
    // the hand taking it: the grip's thump
    p.modal(t0 + 0.0008, p.pulse(0.0012), GRIP, 0.18);
    p.highpass(24);
    // the ear overloads: the peak is flattened, the body pushed up
    return p.finish(2.4, 0.97);
  } },
  // ---- the room's answer to that: stereo, baked through the room's IR,
  // with the bar's glassware shivering
  // (two takes, each the room's answer to its own take of the shot; the
  // engine pairs shot take v with room take v % 2)
  shotRoom: { len: 1.4, vars: 2, ch: 2, fn: (p, v, bank) => {
    const dry = bank.render('shot', v)[0].subarray(0, Math.round(0.08 * p.sr));
    if (!bank.shotIR) {
      const raw = roomIR(p.sr, { len: 1.25, seed: 777 });
      let n = 1; while (n < raw[0].length + dry.length) n <<= 1;
      bank.shotIR = raw.map((c) => spectrum(c, n));
    }
    const ir = bank.shotIR;
    for (let c = 0; c < 2; c++) {
      const y = convolve(dry, ir[c]), d = p.ch[c], q = p.channel(c);
      for (let i = 0; i < Math.min(d.length, y.length); i++) d[i] = y[i];
      // glasses and bottles, five to eight metres off, ringing faintly
      for (let k = 0; k < 7; k++) {
        const tt = 0.016 + q.rand() * 0.03;
        q.strike(tt, GLASS.map(([f, a, t]) => [f * q.range(0.8, 1.35), a, t]), 0.0035 * q.range(0.4, 1), 0.0004, { click: 0 });
      }
      // two bottles knocking together
      for (let k = 0; k < 3; k++) q.strike(0.06 + q.rand() * 0.25, GLASS.map(([f, a, t]) => [f * q.range(1.4, 2.2), a, t * 0.3]), 0.004, 0.00006, { click: 0.002 });
    }
    return p.finish(0.6, 0.9);
  } },

  // ---- the hammer drawn back under a thumb (double action, cocked single
  // action): thumb on the spur, the mainspring loading, the bolt pulled
  // down out of its notch (a tick), the cylinder turning, the bolt snapping
  // up into the next notch (a click), the sear dropping into full cock (the
  // clack)
  cock: { len: 0.45, vars: 5, fn: (p) => {
    skin(p, 0, 0.04, 0.045, 1100);
    p.modal(0.012, p.pulse(0.004), GRIP, 0.05);
    // the mainspring, a faint metallic strain as it loads
    const ms = p.stickSlip(0.11, (s, q) => 2200 + 900 * q, () => 0.0035, { jitter: 0.25 });
    p.modal(0.02, ms, held(FRAME, 0.5), 0.6, { fj: 0.01 });
    const bolt = p.jit(0.036, 0.15);
    p.strike(bolt, at(held(FRAME, 0.4), 0.62), 0.12, 0.000025, { click: 0.12 });
    slide(p, bolt + 0.004, p.jit(0.07, 0.15), 2600, 4200, 0.03);
    const notch = bolt + p.jit(0.078, 0.12);
    p.strike(notch, CYL, 0.34, 0.00002, { click: 0.2 });
    p.strike(notch, at(held(FRAME, 0.4), 0.4), 0.12, 0.00002, { click: 0 });
    const sear = notch + p.jit(0.034, 0.18);
    p.strike(sear, at(held(FRAME, 0.45), 0.18), 0.9, 0.000015, { click: 0.4 });
    p.modal(sear, p.pulse(0.0015), GRIP, 0.12);
    p.strike(sear + p.jit(0.0045, 0.25), at(held(FRAME, 0.4), 0.33), 0.32, 0.00002, { click: 0.12 });
    p.thump(sear, 300, 220, 0.04, 0.03, 0.01);   // the mainspring settling
    p.highpass(90);
    return p.finish(0.55, 0.86);
  } },
  // ---- the hammer falling on nothing (an empty chamber or a dud): the
  // trigger's creep, the sear letting go, the hammer slamming the pin in
  // 3 ms (one hard, dead clack, no report), then the trigger's return
  dryClick: { len: 0.55, vars: 4, fn: (p) => {
    const creep = p.stickSlip(0.035, () => 1600, () => 0.002);
    p.modal(0, creep, held(FRAME, 0.4), 0.5);
    const rel = p.jit(0.03, 0.15);
    p.strike(rel, at(held(FRAME, 0.4), 0.7), 0.1, 0.00003, { click: 0.1 });
    const hit = rel + p.jit(0.0035, 0.15);
    p.strike(hit, at(held(FRAME, 0.55), 0.12), 1, 0.000012, { click: 0.6, grit: 0.4 });
    p.strike(hit, CYL, 0.45, 0.000015, { click: 0 });
    p.thump(hit, 520, 300, 0.22, 0.012, 0.006);   // the pin into a dead primer: dull
    p.modal(hit + 0.0005, p.pulse(0.0012), GRIP, 0.25);
    const back = hit + p.jit(0.16, 0.2);
    p.strike(back, at(held(FRAME, 0.35), 0.8), 0.16, 0.00003, { click: 0.1 });
    p.strike(back + p.jit(0.012, 0.3), CYL, 0.08, 0.00003, { click: 0.04 });
    p.highpass(80);
    return p.finish(0.8, 0.93);
  } },
  // ---- the cylinder thrown out on its crane: the thumb pushes the latch,
  // the crane swings on its pivot, fetches up at the end of its travel, the
  // ejector rod and the rounds rattle in their chambers
  swingOut: { len: 0.5, vars: 3, fn: (p) => {
    skin(p, 0, 0.03, 0.04, 1300);
    p.strike(0.022, at(held(FRAME, 0.4), 0.45), 0.3, 0.000025, { click: 0.15 });
    slide(p, 0.03, p.jit(0.1, 0.15), 1500, 2600, 0.04, 1.2);
    const stop = 0.03 + p.jit(0.11, 0.1);
    p.strike(stop, at(held(FRAME, 0.5), 0.8), 0.55, 0.00004, { click: 0.25 });
    p.strike(stop, CYL, 0.5, 0.00004, { click: 0 });
    for (let k = 0; k < 3; k++) p.strike(stop + p.jit(0.007 + k * 0.009, 0.3), CYL.map(([f, a, t]) => [f * 1.3, a, t * 0.5]), 0.12 / (k + 1), 0.00003, { click: 0.06 });
    for (let k = 0; k < 4; k++) p.strike(stop + p.range(0.002, 0.03), LOADED, 0.05, 0.00004, { click: 0.03 });
    p.highpass(90);
    return p.finish(0.45, 0.8);
  } },
  // ---- flicked home: the cylinder slams into the frame window, the latch
  // snaps behind it, the bolt finds a notch as the cylinder turns into lock
  snap: { len: 0.45, vars: 3, fn: (p) => {
    p.air(0, 0.045, env.hump(0.6, 2), [['bp', 900, 1800, 0.8]], 0.035);           // through the air
    const c = p.jit(0.045, 0.1);
    p.strike(c, at(held(FRAME, 0.5), 0.5), 1, 0.000018, { click: 0.5, grit: 0.3 });
    p.strike(c, CYL, 0.75, 0.00002, { click: 0 });
    p.modal(c, p.pulse(0.0015), GRIP, 0.3);
    p.strike(c + p.jit(0.0075, 0.25), at(held(FRAME, 0.4), 0.3), 0.45, 0.000015, { click: 0.2 });
    for (let k = 0; k < 3; k++) p.strike(c + p.range(0.004, 0.025), LOADED, 0.06, 0.00004, { click: 0.03 });
    const lock = c + p.jit(0.045, 0.3);
    p.strike(lock, CYL, 0.14, 0.00003, { click: 0.08 });
    p.highpass(80);
    return p.finish(0.7, 0.88);
  } },
  // ---- spun on the crane: a smooth steel purr slowing over a second and a
  // half, the loose rounds ticking in their chambers each turn, a last rock
  spin: { len: 1.8, vars: 3, fn: (p) => {
    const T = p.jit(1.45, 0.1), w0 = p.jit(11, 0.12);           // revs per second, falling linearly
    const w = (s) => Math.max(0, w0 * (1 - s / T));
    p.air(0, T, (s) => (w(s) / w0) ** 0.8 * (1 + 0.35 * Math.sin(2 * Math.PI * w0 * (s - s * s / (2 * T)))), [['bp', 3600, 2400, 2.2], ['hp', 1200, 0, 0.7]], 0.05, { grain: 0.35 });
    let s = 0, k = 0;
    while (s < T) {
      const f = Math.max(0.5, w(s));
      s += 1 / (f * 2) * p.range(0.75, 1.25);
      if (s >= T) break;
      p.strike(s, k++ % 2 ? LOADED : CYL, 0.06 * (w(s) / w0 + 0.15), 0.00003, { click: 0.04 });
    }
    p.strike(T + 0.02, CYL, 0.05, 0.00004, { click: 0.03 });
    p.highpass(300);
    return p.finish(0.2, 0.62);
  } },
  // a single tick while it spins
  spinTick: { len: 0.08, vars: 4, fn: (p) => { p.strike(0, p.rand() < 0.5 ? LOADED : CYL, 0.3, 0.00003, { click: 0.2 }); p.highpass(400); return p.finish(0, 0.5); } },
  // turned one chamber by a finger: the fluting under the fingertip, the
  // rounds shifting, a tick
  index: { len: 0.2, vars: 4, fn: (p) => {
    skin(p, 0, 0.05, 0.03, 1800);
    p.strike(p.jit(0.035, 0.2), CYL, 0.22, 0.00003, { click: 0.12 });
    p.strike(p.jit(0.045, 0.3), LOADED, 0.08, 0.00003, { click: 0.05 });
    p.highpass(200);
    return p.finish(0.2, 0.5);
  } },
  // ---- a round slid into its chamber: brass down a steel tube (the air in
  // the bore rising in pitch as it fills), the rim seating on the cylinder
  roundIn: { len: 0.45, vars: 5, fn: (p) => {
    const sl = p.jit(0.07, 0.25);
    p.air(0, sl, env.hump(0.15, 0.8), [['bp', 2400, 5200, 2.6], ['hp', 1100, 0, 0.7]], 0.05, { grain: 0.5 });
    p.strike(0, LOADED, 0.06, 0.00004, { click: 0.04 });
    p.strike(sl, LOADED, 0.4, 0.00002, { click: 0.2 });
    p.strike(sl, CYL, 0.3, 0.00002, { click: 0 });
    p.thump(sl, 650, 400, 0.06, 0.01, 0.005);
    if (p.rand() < 0.5) p.strike(sl + p.jit(0.028, 0.3), LOADED, 0.07, 0.00003, { click: 0.04 });
    p.highpass(150);
    return p.finish(0.25, 0.68);
  } },
  // drawn back out by the rim
  pluck: { len: 0.32, vars: 3, fn: (p) => {
    p.strike(0, LOADED, 0.18, 0.00003, { click: 0.12 });
    p.air(0.008, p.jit(0.06, 0.2), env.hump(0.3, 1), [['bp', 5000, 2600, 2.4]], 0.04, { grain: 0.5 });
    p.strike(0.075, CYL, 0.06, 0.00004, { click: 0.03 });
    p.highpass(150);
    return p.finish(0.2, 0.55);
  } },
  // set upright on the oak block (or the felt): a woody tock, the brass
  roundDown: { len: 0.35, vars: 4, fn: (p) => {
    p.strike(0, BLOCK, 0.5, 0.00015, { click: 0.12 });
    p.strike(0, LOADED, 0.25, 0.00006, { click: 0 });
    p.strike(p.jit(0.03, 0.3), BLOCK, 0.12, 0.0002, { click: 0.03 });     // it rocks and stands
    p.highpass(120);
    return p.finish(0.2, 0.52);
  } },
  // ---- the empties tipped out: the ejector's stroke, six cases sliding
  // out together, falling onto the felt, knocking each other, one rolling
  tipOut: { len: 1.1, vars: 3, fn: (p) => {
    slide(p, 0, 0.07, 3200, 2200, 0.05, 1.4);
    p.strike(0.065, at(held(FRAME, 0.4), 0.7), 0.25, 0.00003, { click: 0.1 });          // the star at the end of its stroke
    const k = 4 + Math.floor(p.rand() * 3);
    for (let i = 0; i < k; i++) {
      const t = 0.13 + p.range(0, 0.08) + i * 0.012;
      p.modal(t, p.pulse(FELT * p.range(0.5, 1)), TABLE, 0.08);
      p.strike(t, BRASS.map(([f, a, tt]) => [f * p.range(0.97, 1.03), a, tt * 0.5]), 0.18, 0.0004, { click: 0 });
      if (p.rand() < 0.6) p.strike(t + p.range(0.004, 0.05), BRASS, 0.3, 0.00002, { click: 0.1 });   // case on case: tink
      p.modal(t + p.range(0.06, 0.12), p.pulse(FELT), TABLE, 0.025);                                  // a bounce
    }
    // one rolls off across the felt
    p.air(0.25, 0.45, env.hump(0.2, 1.5), [['lp', 1200, 600, 0.7]], 0.02, { grain: 0.8, grainLen: 400 });
    p.highpass(60);
    return p.finish(0.35, 0.72);
  } },
  // ---- lifted off the felt: the felt dragging, steel parts shifting, the
  // weight taken by the hand
  pickup: { len: 0.55, vars: 3, fn: (p) => {
    p.air(0, p.jit(0.18, 0.2), env.hump(0.3, 1.2), [['bp', 700, 1400, 0.8]], 0.05, { grain: 0.7, grainLen: 300 });
    skin(p, 0.02, 0.06, 0.03, 900);
    p.modal(0.16, p.pulse(0.004), GRIP, 0.15);
    p.strike(0.165, held(FRAME, 0.4), 0.05, 0.0003, { click: 0.02 });
    for (let k = 0; k < 2; k++) p.strike(0.17 + p.range(0, 0.03), LOADED, 0.03, 0.00004, { click: 0.02 });
    p.highpass(50);
    return p.finish(0.2, 0.55);
  } },
  // ---- set down on the felt: two pounds of steel on oak through cloth
  down: { len: 0.55, vars: 4, fn: (p) => {
    p.modal(0, p.pulse(0.0035), TABLE, 0.35);
    p.strike(0.001, FRAME, 0.07, 0.0012, { click: 0.02 });
    p.modal(0.001, p.pulse(0.003), GRIP, 0.12);
    p.modal(p.jit(0.055, 0.25), p.pulse(0.004), TABLE, 0.12);     // the grip settling
    for (let k = 0; k < 2; k++) p.strike(p.range(0.004, 0.03), LOADED, 0.025, 0.00004, { click: 0.02 });
    p.air(0.02, 0.08, env.hump(0.2, 1.5), [['bp', 900, 600, 0.8]], 0.01, { grain: 0.7 });
    p.highpass(40);
    return p.finish(0.3, 0.72);
  } },
  // ---- dropped from a dead hand onto the table: a harder fall, a bounce
  drop: { len: 0.75, vars: 3, fn: (p) => {
    p.modal(0, p.pulse(0.0028), TABLE, 0.9);
    p.strike(0, FRAME, 0.28, 0.0006, { click: 0.06 });
    p.modal(0, p.pulse(0.002), GRIP, 0.3);
    for (let k = 0; k < 4; k++) p.strike(p.range(0.002, 0.02), LOADED, 0.06, 0.00003, { click: 0.03 });
    const b = p.jit(0.13, 0.15);
    p.modal(b, p.pulse(0.004), TABLE, 0.3);
    p.strike(b, FRAME, 0.08, 0.0008, { click: 0.02 });
    p.modal(b + p.jit(0.07, 0.3), p.pulse(0.005), TABLE, 0.1);
    p.highpass(35);
    return p.finish(0.55, 0.86);
  } },
  // the thumb laid on the spur before the draw
  thumb: { len: 0.14, vars: 3, fn: (p) => {
    skin(p, 0, 0.07, 0.05, 1000);
    p.modal(0.045, p.pulse(0.003), GRIP, 0.06);
    p.strike(0.05, held(FRAME, 0.3), 0.02, 0.0004, { click: 0.02 });
    return p.finish(0.1, 0.32);
  } },
};
