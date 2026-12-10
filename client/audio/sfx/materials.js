// The club's materials as modal voices (dsp.js modes(): dense, physically
// damped), and the gestures every recipe shares: skin on things, cloth,
// paper, felt. Seeds are fixed, so the table is always the same table.

import { modes, damp, env } from '../dsp.js';

// felt over two inches of oak on a heavy pedestal; the felt damps it hard
export const TABLE = modes(1505, 95, 3200, 34, 22, 0.45);
// the felt itself takes the edge off any contact: milliseconds, not microseconds
export const FELT = 0.003;
// a small oak block, a cane, a chair's frame
export const OAK_BLOCK = modes(1606, 650, 7000, 16, 34, 0.3);
export const CANE = modes(1707, 210, 5200, 18, 38, 0.35);
export const CHAIR = modes(1808, 120, 2400, 22, 20, 0.45);
// the old boards of the floor
export const FLOOR = modes(1909, 70, 1800, 22, 16, 0.5);
// clay poker chips: 10 g discs, a short, bright clack
export const CHIP = modes(2010, 2300, 15000, 18, 70, 0.25);
// the brass bid cups: a small bell's partials (a cup's ratios), long when
// free, choked when sitting on the felt
export const CUP = [[1240, 1, 0.32], [3370, 0.6, 0.2], [6380, 0.4, 0.12], [10050, 0.25, 0.07], ...modes(2111, 1800, 14000, 12, 900, 0.5).map(([f, a, t]) => [f, a * 0.25, t])];
// steel: the rig's rods and frames, the turntable, a latch
export const STEEL = modes(2212, 420, 14000, 30, 380, 0.25);
export const STEEL_SMALL = modes(2313, 1600, 16000, 20, 220, 0.2);
// a thin tin, the spent-round tin
export const TIN = modes(2414, 380, 9000, 28, 260, 0.3);
// brass fittings (latches, a dial, a button)
export const BRASS_SMALL = modes(2515, 2100, 16000, 16, 260, 0.2);
// glass: tumblers, bottles
export const GLASS = [[1320, 1, 0.9], [2970, 0.6, 0.55], [5240, 0.35, 0.3], [7900, 0.2, 0.18]];
// a leather case's frame and panels
export const CASE = modes(2616, 110, 2200, 20, 14, 0.45);
// a man's chest and gut, the chair taking a body
export const FLESH = modes(2717, 60, 900, 10, 5, 0.6);

// ---------------------------------------------------------------- gestures
// skin dragged on something (a thumb, fingertips, a palm)
export function skin(p, t, dur, g = 0.05, f = 1400) {
  p.air(t, dur, env.hump(0.3, 1.2), [['bp', f, f * 1.3, 0.9], ['lp', 3200, 0, 0.7]], g, { grain: 0.7, grainLen: 90 });
}
// steel sliding on steel
export function slide(p, t, dur, f0, f1, g = 0.04, q = 1.6) {
  p.air(t, dur, env.hump(0.2, 1.3), [['bp', f0, f1, q], ['hp', 900, 0, 0.7]], g, { grain: 0.6, grainLen: 60 });
}
// something dragged over the felt: soft, low, rough
export function feltDrag(p, t, dur, g = 0.05, f = 900) {
  p.air(t, dur, env.hump(0.25, 1.3), [['bp', f, f * 0.8, 0.7], ['lp', 2600, 0, 0.7]], g, { grain: 0.8, grainLen: 400, color: 1 });
}
// cloth: a sleeve, a pocket, a coat moving
export function cloth(p, t, dur, g = 0.04) {
  p.air(t, dur, env.hump(0.35, 1.2), [['hp', 1200, 0, 0.7], ['lp', 6500, 0, 0.7]], g, { grain: 0.9, grainLen: 260 });
}
// a thing landing on the felt: the table's thud through the cloth
export function onFelt(p, t, g = 0.3, contact = FELT) {
  p.modal(t, p.pulse(contact), TABLE, g);
}
// paper: a short dry flap of air and fibre
export function paperFlap(p, t, dur = 0.025, g = 0.06, f = 3000) {
  p.air(t, dur, (s, q) => Math.min(1, s / 0.0015) * Math.exp(-s / (dur * 0.35)), [['bp', f, f * 0.8, 0.8], ['hp', 700, 0, 0.7]], g, { grain: 0.5, grainLen: 30 });
}
// paper bent: the fibres crackling, a stick-slip at a slow rate
export function paperCreak(p, t, dur, g = 0.05) {
  const e = p.stickSlip(dur, (s, q) => 60 + 260 * q * q, (s, q) => Math.sin(q * Math.PI) * 0.5, { jitter: 0.6, ampJit: 0.9, width: 0.00008 });
  p.modal(t, e, modes(2818, 1200, 9000, 16, 12, 0.2), g);
}
export { damp };
