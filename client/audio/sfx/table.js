// The table and what is handled on it: cards, chips, knuckles, the brass
// bid cups, the croupier's cane, the turntable, the rounds' tin, the
// briefcase and its money, a chair pushed back; and the menu's controls,
// which are brass buttons and the same chips.

import { env, at, damp, modes } from '../dsp.js';
import { TABLE, FELT, CHIP, CUP, CANE, CHAIR, FLOOR, STEEL, STEEL_SMALL, TIN, BRASS_SMALL, CASE, OAK_BLOCK,
  skin, feltDrag, cloth, onFelt, paperFlap, paperCreak } from './materials.js';
import { BRASS, LOADED } from './revolver.js';
// a small glass sphere, and the cap of a skull turned into a bowl
const GLASS_SM = [[2650, 1, 0.5], [5900, 0.55, 0.3], [9800, 0.3, 0.16]];
const BONE_BOWL = modes(3121, 520, 6400, 14, 26, 0.4);

// ---------------------------------------------------------------- chips
// one chip landing: on another chip a clack, on the felt a dull pat; a
// bounce or two, each shorter (restitution ~0.45)
function chipFall(p, t, g = 1, onChip = 0.6) {
  let tt = t, a = g, gap = p.range(0.012, 0.03);
  for (let b = 0; b < 3 && a > 0.06; b++) {
    if (p.rand() < onChip) p.strike(tt, at(CHIP, p.rand()), 0.5 * a, p.range(0.00003, 0.00008), { click: 0.25 });
    else { onFelt(p, tt, 0.12 * a, 0.0015); p.strike(tt, damp(CHIP, 0.3), 0.15 * a, 0.0008, { click: 0.05 }); }
    tt += gap; gap *= 0.45; a *= 0.4;
  }
  return tt;
}
// a chip spinning down on its edge and settling: the rattle speeding up
function chipSettle(p, t, g = 0.5) {
  let tt = t, f = p.range(14, 22);
  const T = p.range(0.25, 0.5);
  while (tt < t + T) {
    p.strike(tt, at(CHIP, p.rand()), g * 0.25 * (0.5 + (tt - t) / T), 0.00005, { click: 0.12 });
    tt += 1 / f; f *= 1.12;
  }
  p.strike(tt, damp(CHIP, 0.4), g * 0.3, 0.0002, { click: 0.05 });
}
function chipsN(p, n, spread) {
  for (let i = 0; i < n; i++) chipFall(p, p.range(0, spread) * Math.sqrt(i / n), p.range(0.45, 1), 0.65);
  if (n > 2 && p.rand() < 0.6) chipSettle(p, spread * 0.6 + 0.05, 0.5);
  p.highpass(120);
}

// ---------------------------------------------------------------- cards
// the card's thin, stiff body: plastic-coated board
const CARD = modes(2919, 900, 12000, 14, 9, 0.2);

// ---------------------------------------------------------------- recipes
export const TABLE_SFX = {
  // ---- chips
  chip: { len: 0.25, vars: 5, fn: (p) => { chipFall(p, 0, 1, 0.85); p.highpass(120); return p.finish(0.2, 0.55); } },
  chipsFew: { len: 0.7, vars: 4, fn: (p) => { chipsN(p, 3 + Math.floor(p.rand() * 3), 0.16); return p.finish(0.3, 0.7); } },
  chipsPile: { len: 1.0, vars: 4, fn: (p) => { chipsN(p, 9 + Math.floor(p.rand() * 6), 0.32); return p.finish(0.35, 0.8); } },
  // a stack set down: it rattles in the fingers, lands as one
  chipsStack: { len: 0.4, vars: 3, fn: (p) => {
    for (let i = 0; i < 8; i++) p.strike(p.range(0, 0.03), at(CHIP, p.rand()), 0.3, 0.00004, { click: 0.15 });
    onFelt(p, 0.032, 0.35, 0.002);
    p.strike(0.032, CHIP, 0.4, 0.0001, { click: 0.1 });
    p.highpass(100); return p.finish(0.3, 0.7);
  } },
  // a pile pushed across the felt: the drag, the chips knocking in it
  chipsSlide: { len: 1.0, vars: 3, fn: (p) => {
    feltDrag(p, 0, 0.6, 0.06, 1100);
    let t = 0.02;
    while (t < 0.58) { p.strike(t, at(CHIP, p.rand()), p.range(0.08, 0.3), 0.00006, { click: 0.1 }); t += p.range(0.008, 0.05); }
    chipsN(p, 5, 0.12);
    p.highpass(100); return p.finish(0.3, 0.75);
  } },
  // chips dropped into a brass cup: each one rings it
  chipsIn: { len: 0.9, vars: 3, fn: (p) => {
    const n = 4 + Math.floor(p.rand() * 3);
    for (let i = 0; i < n; i++) {
      const t = i * p.range(0.02, 0.06);
      p.strike(t, at(CHIP, p.rand()), 0.35, 0.00004, { click: 0.15 });
      p.strike(t, damp(CUP, 0.35), 0.12, 0.00008, { click: 0 });
    }
    p.highpass(150); return p.finish(0.3, 0.72);
  } },

  // ---- cards
  // dealt: thumbed off the deck, skimming the felt, landing flat
  cardDeal: { len: 0.32, vars: 5, fn: (p) => {
    paperFlap(p, 0, 0.02, 0.05, 4200);                                     // off the deck
    const glide = p.range(0.07, 0.14);
    p.air(0.012, glide, env.hump(0.1, 1.6), [['bp', 2600, 1700, 0.8], ['lp', 7000, 0, 0.7]], 0.04, { grain: 0.4, grainLen: 50 });
    const land = 0.012 + glide;
    onFelt(p, land, 0.012, 0.0015);
    p.modal(land, p.pulse(0.0005), CARD, 0.15);
    paperFlap(p, land, 0.012, 0.03, 2400);
    p.highpass(380); return p.finish(0.15, 0.55);
  } },
  // turned over: the card bends and snaps back, a breath of air, laid flat
  cardFlip: { len: 0.25, vars: 4, fn: (p) => {
    p.modal(0, p.pulse(0.0002), CARD, 0.3); paperFlap(p, 0, 0.015, 0.04, 3600);
    p.air(0.01, 0.06, env.hump(0.5, 1), [['bp', 1500, 1000, 0.7]], 0.015);
    const land = p.range(0.07, 0.1);
    onFelt(p, land, 0.014, 0.0018); p.modal(land, p.pulse(0.0006), CARD, 0.15);
    paperFlap(p, land, 0.01, 0.025, 2600);
    p.highpass(380); return p.finish(0.15, 0.55);
  } },
  // a corner peeled up: the board creaking as it bends, the release
  cardPeek: { len: 0.55, vars: 3, fn: (p) => {
    skin(p, 0, 0.05, 0.02, 2200);
    paperCreak(p, 0.03, p.range(0.28, 0.38), 0.4);
    p.modal(0.42, p.pulse(0.0003), CARD, 0.15);
    p.highpass(400); return p.finish(0.1, 0.42);
  } },
  // slapped face up: a palm on the felt, the card's snap
  cardSlap: { len: 0.4, vars: 4, fn: (p) => {
    onFelt(p, 0, 0.7, 0.0045);
    p.air(0, 0.04, (s) => Math.min(1, s / 0.0006) * Math.exp(-s / 0.008), [['bp', 1400, 900, 0.6]], 0.3, { color: 1 });
    p.modal(0.0015, p.pulse(0.0003), CARD, 0.35); paperFlap(p, 0.001, 0.015, 0.05, 3300);
    p.highpass(60); return p.finish(0.4, 0.72);
  } },
  // the deck riffled: two halves flapping in, the bridge, squared on felt
  shuffle: { len: 1.6, vars: 2, fn: (p) => {
    let t = 0.02;
    const T = p.range(0.6, 0.75), n = 52;
    for (let i = 0; i < n; i++) {
      p.modal(t, p.pulse(0.00025), at(CARD, p.rand()), 0.06 * p.range(0.5, 1));
      paperFlap(p, t, 0.008, 0.015, p.range(2500, 4500));
      t += T / n * p.range(0.5, 1.5) * (1.3 - 0.6 * i / n);
    }
    const br = t + 0.12;                                                   // the bridge: a cascade
    for (let i = 0; i < 40; i++) p.modal(br + i * 0.006 * p.range(0.6, 1.4), p.pulse(0.0003), at(CARD, p.rand()), 0.035);
    p.air(br, 0.28, env.hump(0.2, 1.5), [['bp', 3200, 2400, 0.8]], 0.03, { grain: 0.6, grainLen: 40 });
    for (const k of [0, 0.13]) { onFelt(p, br + 0.42 + k, 0.06, 0.002); p.modal(br + 0.42 + k, p.pulse(0.0006), CARD, 0.06); }
    p.highpass(200); return p.finish(0.2, 0.6);
  } },

  // ---- knuckles on the felt over oak: two dull knocks
  knock: { len: 0.45, vars: 4, fn: (p) => {
    for (const [t, g] of [[0, 1], [p.range(0.15, 0.19), p.range(0.65, 0.85)]]) {
      onFelt(p, t, 0.6 * g, p.range(0.0018, 0.0026));
      p.air(t, 0.02, (s) => Math.exp(-s / 0.004), [['bp', 1100, 0, 0.8]], 0.05 * g);   // the knuckle on cloth
    }
    p.highpass(60); return p.finish(0.3, 0.7);
  } },

  // ---- the brass bid cups
  // set mouth-down on the felt: a choked tonk
  cupDown: { len: 0.5, vars: 4, fn: (p) => {
    onFelt(p, 0, 0.25, 0.0022);
    p.strike(0, damp(CUP, 0.18), 0.35, 0.0009, { click: 0.04 });
    p.strike(p.range(0.012, 0.025), damp(CUP, 0.12), 0.08, 0.0012, { click: 0 });   // it rocks on its rim
    p.highpass(90); return p.finish(0.3, 0.68);
  } },
  // lifted all together: rims off the felt, knocking a ring or a finger
  cupsLift: { len: 0.9, vars: 3, fn: (p) => {
    for (let i = 0; i < 5; i++) {
      const t = i * p.range(0.05, 0.08);
      p.strike(t, damp(CUP, 0.16), p.range(0.08, 0.2), 0.0004, { click: 0.02 });
      feltDrag(p, t, 0.06, 0.012, 1600);
    }
    p.highpass(200); return p.finish(0.2, 0.55);
  } },
  // sealed: twisted down on the felt, the catch clicking shut
  seal: { len: 0.4, vars: 3, fn: (p) => {
    feltDrag(p, 0, 0.12, 0.04, 1300);
    p.strike(0.11, BRASS_SMALL, 0.5, 0.00003, { click: 0.25 });
    p.strike(0.112, damp(CUP, 0.5), 0.25, 0.0001, { click: 0 });
    p.highpass(150); return p.finish(0.3, 0.65);
  } },

  // ---- THE SHELLS: beaten tin cups on a leather mat, a glass eye, a bowl of bone
  // a tin cup slid over leather: a soft rasp, the rim chattering now and then
  shellSlide: { len: 0.5, vars: 5, fn: (p) => {
    const dur = p.range(0.22, 0.34);
    p.air(0, dur, env.hump(0.2, 1.4), [['bp', p.range(700, 950), 500, 0.8], ['lp', 3400, 0, 0.7]], 0.075, { grain: 0.85, grainLen: 220, color: 1 });
    for (let t = p.range(0.02, 0.05); t < dur; t += p.range(0.05, 0.11)) p.strike(t, damp(TIN, 0.12), p.range(0.02, 0.06), 0.0006, { click: 0.02 });
    p.highpass(110); return p.finish(0.2, 0.5);
  } },
  // set down on the leather: a flat tin tonk, choked by the hide
  shellDown: { len: 0.45, vars: 4, fn: (p) => {
    onFelt(p, 0, 0.18, 0.0026);
    p.strike(0, damp(TIN, 0.22), 0.3, 0.0008, { click: 0.05 });
    p.strike(p.range(0.01, 0.02), damp(TIN, 0.12), 0.07, 0.001, { click: 0 });
    p.highpass(90); return p.finish(0.3, 0.62);
  } },
  // lifted: the rim unsticking from the leather, a tin ring as it swings up
  shellLift: { len: 0.6, vars: 3, fn: (p) => {
    p.air(0, 0.05, (s) => Math.exp(-s / 0.012), [['bp', 1300, 900, 0.7]], 0.04, { grain: 0.7, grainLen: 80 });
    p.strike(p.range(0.04, 0.07), damp(TIN, 0.45), 0.09, 0.0003, { click: 0.04 });
    p.highpass(160); return p.finish(0.2, 0.5);
  } },
  // the glass eye put down on the leather, rocking once on its curve
  eyeDown: { len: 0.4, vars: 4, fn: (p) => {
    p.strike(0, damp(GLASS_SM, 0.25), 0.22, 0.00012, { click: 0.12 });
    onFelt(p, 0, 0.05, 0.0012);
    p.strike(p.range(0.05, 0.08), damp(GLASS_SM, 0.15), 0.05, 0.0002, { click: 0.05 });
    p.highpass(220); return p.finish(0.2, 0.55);
  } },
  // the eye knocking the inside of its cup as the cup slides
  eyeTick: { len: 0.2, vars: 5, fn: (p) => {
    p.strike(0, damp(TIN, 0.08), 0.05, 0.00008, { click: 0.06 });
    p.strike(0.0004, damp(GLASS_SM, 0.1), 0.06, 0.00006, { click: 0.04 });
    p.highpass(400); return p.finish(0.1, 0.4);
  } },
  // dropped back into the bowl of bone: a hollow knock, then it rolls round the dish
  eyeBowl: { len: 1.1, vars: 3, fn: (p) => {
    p.strike(0, BONE_BOWL, 0.4, 0.00015, { click: 0.12 });
    p.strike(0, damp(GLASS_SM, 0.3), 0.18, 0.0001, { click: 0.08 });
    let t = p.range(0.07, 0.1), g = 0.16, gap = 0.05;
    for (let i = 0; i < 9 && g > 0.01; i++) { p.strike(t, damp(BONE_BOWL, 0.35), g, 0.0003, { click: 0.03 }); t += gap; gap *= 1.12; g *= 0.72; }
    p.air(0.05, 0.6, env.hump(0.1, 1.6), [['bp', 2400, 1400, 1.4]], 0.02, { grain: 0.5, grainLen: 40 });
    p.highpass(180); return p.finish(0.2, 0.6);
  } },

  // ---- the croupier's cane: lacquered oak with a brass ferrule
  stickUp: { len: 0.45, vars: 3, fn: (p) => {
    feltDrag(p, 0, 0.22, 0.04, 1200);
    p.strike(0.2, CANE, 0.2, 0.0006, { click: 0.04 });
    p.highpass(120); return p.finish(0.2, 0.5);
  } },
  // cane on steel: a hard tock and the rod ringing under it
  stickHit: { len: 0.7, vars: 3, fn: (p) => {
    p.strike(0, at(CANE, 0.3), 0.6, 0.00025, { click: 0.15 });
    p.strike(0, damp(STEEL, 0.5), 0.45, 0.00025, { click: 0 });
    p.highpass(90); return p.finish(0.4, 0.78);
  } },
  stickHook: { len: 0.3, vars: 3, fn: (p) => {
    p.strike(0, at(CANE, 0.7), 0.25, 0.0003, { click: 0.1 });
    p.strike(0.002, damp(STEEL_SMALL, 0.3), 0.2, 0.00005, { click: 0.05 });
    p.highpass(150); return p.finish(0.2, 0.55);
  } },
  // spent rounds swept across the felt: the drag, brass rolling and tinking
  sweep: { len: 0.8, vars: 3, fn: (p) => {
    feltDrag(p, 0, 0.6, 0.06, 900);
    let t = 0.03;
    while (t < 0.55) { p.strike(t, damp(BRASS, p.range(0.3, 0.8)), p.range(0.05, 0.2), 0.00004, { click: 0.06 }); t += p.range(0.02, 0.09); }
    p.highpass(90); return p.finish(0.25, 0.62);
  } },
  // the cane's ferrule on a round: tink
  tap: { len: 0.25, vars: 4, fn: (p) => {
    p.strike(0, LOADED, 0.4, 0.00003, { click: 0.15 });
    p.strike(0, at(CANE, 0.9), 0.15, 0.0002, { click: 0 });
    p.highpass(200); return p.finish(0.2, 0.5);
  } },
  // the empties poured into the tin: brass on thin steel, rattling down
  tinDrop: { len: 0.9, vars: 3, fn: (p) => {
    const n = 3 + Math.floor(p.rand() * 4);
    for (let i = 0; i < n; i++) {
      const t = i * p.range(0.02, 0.05);
      p.strike(t, at(TIN, p.rand()), 0.35, 0.00005, { click: 0.12 });
      p.strike(t, BRASS, 0.2, 0.00003, { click: 0 });
      p.strike(t + p.range(0.02, 0.06), BRASS, 0.08, 0.00003, { click: 0.04 });
    }
    onFelt(p, 0, 0.15, 0.002);
    p.highpass(120); return p.finish(0.3, 0.68);
  } },
  // a round slipped into a waistcoat pocket
  pocket: { len: 0.45, vars: 3, fn: (p) => {
    cloth(p, 0, 0.3, 0.05);
    p.thump(0.3, 220, 150, 0.08, 0.02, 0.01);
    p.strike(0.3, damp(LOADED, 0.5), 0.05, 0.0004, { click: 0 });
    p.highpass(150); return p.finish(0.15, 0.42);
  } },

  // ---- the turntable: a heavy steel platter on a bearing, a ratchet
  turnStart: { len: 0.7, vars: 2, fn: (p) => {
    p.strike(0, damp(STEEL, 0.25), 0.4, 0.0008, { click: 0.05 });          // the clutch
    p.thump(0, 110, 70, 0.2, 0.06, 0.02);
    p.air(0.02, 0.6, env.hump(0.3, 1), [['lp', 260, 420, 0.9]], 0.1, { color: 2 });   // the bearing taking the weight
    p.highpass(40); return p.finish(0.3, 0.6);
  } },
  ratchet: { len: 0.1, vars: 5, fn: (p) => {
    p.strike(0, at(STEEL_SMALL, p.rand()), 0.4, 0.00003, { click: 0.2 });
    p.strike(p.range(0.005, 0.009), damp(STEEL_SMALL, 0.5), 0.12, 0.00004, { click: 0.05 });
    p.highpass(400); return p.finish(0.1, 0.5);
  } },
  turnStop: { len: 0.5, vars: 3, fn: (p) => {
    p.strike(0, damp(STEEL, 0.3), 0.6, 0.0004, { click: 0.12 });
    p.thump(0, 150, 85, 0.3, 0.05, 0.015);
    p.strike(p.range(0.03, 0.05), damp(STEEL_SMALL, 0.4), 0.15, 0.00005, { click: 0.05 });
    p.highpass(50); return p.finish(0.35, 0.68);
  } },

  // ---- a chair pushed back on old boards: legs juddering, the frame groaning
  chairScrape: { len: 0.8, vars: 3, fn: (p) => {
    const dur = p.range(0.4, 0.6);
    const judder = p.stickSlip(dur, (s, q) => 55 + 70 * Math.sin(q * Math.PI) + 20 * p.gauss(), (s, q) => Math.sin(q * Math.PI) ** 0.6, { jitter: 0.25, ampJit: 0.6, width: 0.0004 });
    p.modal(0, judder, CHAIR, 0.5); p.modal(0, judder, FLOOR, 0.35);
    feltDrag(p, 0, dur, 0.02, 700);
    p.highpass(50); return p.finish(0.3, 0.7);
  } },

  // ---- the briefcase: leather over a wooden frame, brass latches
  caseThud: { len: 0.7, vars: 3, fn: (p) => {
    onFelt(p, 0, 0.6, 0.005);
    p.modal(0, p.pulse(0.004), CASE, 0.6);
    p.air(0, 0.05, (s) => Math.exp(-s / 0.01), [['bp', 700, 0, 0.7]], 0.12, { color: 1 });   // leather slapping down
    p.air(0.015, 0.12, env.hump(0.2, 1.4), [['bp', 3000, 2200, 0.8]], 0.03, { grain: 0.6 }); // the money inside shifting
    p.highpass(40); return p.finish(0.4, 0.8);
  } },
  // the latches thrown: a thumb on brass, the spring, the catch
  latch: { len: 0.35, vars: 3, fn: (p) => {
    for (const [t, x] of [[0, 0.3], [p.range(0.035, 0.05), 0.7]]) {
      skin(p, t, 0.015, 0.02, 2000);
      p.strike(t + 0.012, at(BRASS_SMALL, x), 0.6, 0.00002, { click: 0.3 });
      p.strike(t + 0.012, damp(STEEL_SMALL, 0.6), 0.15, 0.00003, { click: 0 });   // the spring
      p.modal(t + 0.013, p.pulse(0.002), CASE, 0.08);
    }
    p.highpass(150); return p.finish(0.3, 0.7);
  } },
  // the lid's hinges: brass pins turning dry, a slow creak
  lidCreak: { len: 1.1, vars: 2, fn: (p) => {
    const dur = 0.9;
    const e = p.stickSlip(dur, (s, q) => 140 + 220 * Math.sin(q * Math.PI * 0.8) + 30 * Math.sin(s * 23), (s, q) => Math.sin(q * Math.PI) ** 0.7, { jitter: 0.12, ampJit: 0.3, width: 0.00015 });
    p.modal(0, e, at(BRASS_SMALL, 0.4), 0.25); p.modal(0, e, CASE, 0.4);
    p.highpass(80); return p.finish(0.3, 0.55);
  } },
  // a bill or a bundle landing on the stack
  billDrop: { len: 0.2, vars: 5, fn: (p) => {
    paperFlap(p, 0, 0.03, 0.08, p.range(1800, 3200));
    p.thump(0, 260, 170, 0.04, 0.012, 0.005);
    p.highpass(200); return p.finish(0.1, 0.42);
  } },
  // the combination dial's detent: a small brass click (the last one heavier)
  dial: { len: 0.12, vars: 4, fn: (p) => { p.strike(0, at(BRASS_SMALL, p.rand()), 0.4, 0.00003, { click: 0.2 }); p.highpass(500); return p.finish(0.1, 0.45); } },
  dialSet: { len: 0.25, vars: 2, fn: (p) => {
    p.strike(0, BRASS_SMALL, 0.6, 0.00002, { click: 0.3 });
    p.modal(0.001, p.pulse(0.002), CASE, 0.15);
    p.highpass(200); return p.finish(0.2, 0.55);
  } },

  // ---- the wall clock: the anchor's pallet catching the escape wheel, the
  // case answering; going backwards it stutters, a double knock
  clock: { len: 0.25, vars: 3, sr: 24000, fn: (p) => {
    p.strike(0, at(BRASS_SMALL, 0.6), 0.35, 0.00003, { click: 0.2 });
    p.modal(0.0005, p.pulse(0.0006), OAK_BLOCK, 0.25);
    p.strike(p.range(0.006, 0.009), damp(BRASS_SMALL, 0.4), 0.1, 0.00004, { click: 0.05 });   // the wheel's recoil
    p.highpass(250); return p.finish(0.2, 0.5);
  } },
  clockBack: { len: 0.35, vars: 2, sr: 24000, fn: (p) => {
    for (const [t, g] of [[0, 0.5], [p.range(0.05, 0.08), 0.3]]) {
      p.strike(t, at(BRASS_SMALL, 0.3), 0.35 * g, 0.00006, { click: 0.15 });
      p.modal(t, p.pulse(0.001), OAK_BLOCK, 0.5 * g);
    }
    p.highpass(150); return p.finish(0.3, 0.55);
  } },

  // ---- the menu: an old brass push-button panel
  uiHover: { len: 0.08, vars: 4, fn: (p) => {
    p.strike(0, damp(BRASS_SMALL, 0.2), 0.2, 0.0003, { click: 0.1 });
    p.highpass(600); return p.finish(0, 0.25);
  } },
  uiClick: { len: 0.3, vars: 3, fn: (p) => {
    skin(p, 0, 0.012, 0.02, 1500);
    p.strike(0.01, BRASS_SMALL, 0.7, 0.00002, { click: 0.35 });            // the contact closing
    p.modal(0.01, p.pulse(0.0015), OAK_BLOCK, 0.4);                         // the wooden panel
    p.thump(0.01, 160, 90, 0.2, 0.03, 0.01);
    p.strike(0.016, damp(STEEL_SMALL, 0.4), 0.15, 0.00003, { click: 0 });   // its spring
    p.highpass(70); return p.finish(0.35, 0.7);
  } },
  uiBack: { len: 0.25, vars: 3, fn: (p) => {
    p.strike(0, damp(BRASS_SMALL, 0.5), 0.5, 0.00004, { click: 0.2 });
    p.modal(0, p.pulse(0.002), OAK_BLOCK, 0.25);
    p.thump(0, 130, 80, 0.12, 0.025, 0.01);
    p.highpass(70); return p.finish(0.3, 0.55);
  } },
  // a pencil tapped on a pad (someone at the table said something)
  noteTap: { len: 0.12, vars: 4, fn: (p) => {
    p.strike(0, OAK_BLOCK, 0.2, 0.00006, { click: 0.3 });
    paperFlap(p, 0, 0.006, 0.02, 3500);
    p.highpass(300); return p.finish(0.1, 0.4);
  } },
};
