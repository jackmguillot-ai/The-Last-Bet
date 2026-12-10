// The last seconds of a body after a killing shot. Death is not a switch:
// the blow throws the head, then the brain lets go of everything at once —
// a few seconds of convulsion (the back and the arms stiff, the fingers
// clawing, the heels drumming on the chair legs), the agonal breaths (the
// jaw dragging open for air that does nothing, three of them, each weaker),
// the fingers still twitching on their own long after, and at the end the
// last breath going out and the body sliding down into the chair, the head
// rolling over, the jaw dropping, the eyes left half open and looking two
// different ways.
//
// throes(age, seed, soft) gives the offsets that go on top of the slumped
// pose (cast._poseCorpse, and the shot that the chamber's rig will undo,
// chamberRig.poseVictim). Everything that moves is a function of the age
// and the body's seed, so every table sees the same death and a body seen
// late is already still. `soft` is a death with no bullet in it (the one who
// walked away from THE CHAMBER): no convulsion, only the breaths and the
// slide. `slides` false keeps the body where the shot left it (the chamber's
// rig is coming for it).

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const seg = (t, a, b) => clamp((t - a) / (b - a), 0, 1);
const ease = (k) => k * k * (3 - 2 * k);

// when the breaths come, and the last one
export const GASPS = [1.15, 2.5, 4.15];
export const RATTLE = 5.7;
export const CONVULSE = 0.32;
export const THROES_END = 7.5;

// a fixed random number per body and slot
function rnd(seed, k) {
  let x = (Math.imul((seed | 0) ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(k + 1, 0xc2b2ae35)) | 0;
  x ^= x >>> 15; x = Math.imul(x, 0x2c1b3c6d); x ^= x >>> 12; x = Math.imul(x, 0x297a2d39); x ^= x >>> 15;
  return (x >>> 0) / 4294967296;
}
// one breath: dragged in over a third of a second, held, let out slowly
function breath(t, t0, amp) {
  const x = t - t0;
  if (x < 0 || x > 1.6) return 0;
  return amp * (x < 0.34 ? ease(x / 0.34) : x < 0.46 ? 1 : 1 - ease((x - 0.46) / 1.1));
}
// a sharp twitch: fast in, quick out
const spike = (x, w = 0.09) => (x < 0 || x > w * 3 ? 0 : x < w * 0.35 ? x / (w * 0.35) : Math.exp(-(x - w * 0.35) / w));

export function throes(age, seed = 1, soft = false, slides = true) {
  const t = age === Infinity ? 99 : age;
  const s = (seed >>> 0) || 1;
  // ---- the convulsion: a stiff second (the tonic phase: arched, clenched,
  // shaking), then clonic jerks that slow and die away
  const on = soft ? 0 : seg(t, CONVULSE - 0.08, CONVULSE + 0.06);
  const tonic = on * (1 - seg(t, 0.75, 1.0));
  const env = on * Math.exp(-Math.max(0, t - 0.9) / 0.85) * (1 - seg(t, 2.6, 3.4));
  // the jerks: a pulse train whose rate falls from ~4 a second to nothing
  const ph = 6.2 * t - 1.05 * t * t;
  const J = t < 0.85 || t > 3.4 ? 0 : env * Math.pow(Math.max(0, Math.sin(Math.PI * 2 * ph + rnd(s, 1) * 6)), 6);
  const tr = (k, f) => Math.sin(t * f + rnd(s, k) * 6.3) * 0.6 + Math.sin(t * f * 1.73 + rnd(s, k + 9) * 6.3) * 0.4;
  const shake = tonic * 0.9 + env * 0.35;
  // ---- the breaths
  const amps = soft ? [0.7, 0.5, 0.3] : [1, 0.72, 0.42];
  let G = 0;
  GASPS.forEach((g0, i) => { G += breath(t, g0 + (rnd(s, 20 + i) - 0.5) * 0.2, amps[i]); });
  // the last breath out: the chest falls, the jaw drops a notch, the head with it
  const out = seg(t, RATTLE, RATTLE + 0.9);
  const outBump = Math.sin(seg(t, RATTLE, RATTLE + 0.6) * Math.PI);
  // ---- the slide down into the chair, over the whole time
  const slide = slides ? ease(seg(t, 1.2, 6.8)) : 0;
  const side = rnd(s, 3) < 0.5 ? -1 : 1;   // which way the head finally rolls (on top of the shot's)
  const o = {
    spine: [0, 0, 0], chest: [0, 0, 0], neck: [0, 0, 0], head: [0, 0, 0],
    clav: 0, jaw: 0, lidL: 0, lidR: 0,
    eyes: null, hand: { L: [0, 0, 0], R: [0, 0, 0] },
    fingers: { L: null, R: null }, legs: [0, 0, 0, 0], slide, G, J, tonic, env, out,
  };
  // spine and chest: arched back stiff in the tonic phase, jerked forward by
  // each clonic beat, lifted by each breath, and sinking with the slide
  o.spine[0] = -0.07 * tonic + 0.07 * J - 0.025 * G + 0.012 * shake * tr(4, 47) - 0.05 * slide + 0.02 * out;
  o.spine[2] = 0.01 * shake * tr(5, 39) + side * 0.02 * slide;
  o.chest[0] = -0.06 * tonic + 0.05 * J - 0.045 * G + 0.01 * shake * tr(6, 53) + 0.035 * out - 0.03 * slide;
  o.chest[1] = 0.012 * shake * tr(7, 31);
  // the shoulders: up round the ears when stiff, lifted by a breath, dropped at the end
  o.clav = 0.12 * tonic + 0.05 * J + 0.06 * G - 0.03 * out;
  // the neck and head: thrown back when stiff, nodding with the jerks,
  // dragged back by the breaths, rolling further over as it all slides
  o.neck[0] = -0.12 * tonic + 0.1 * J - 0.06 * G + 0.025 * shake * tr(8, 43) - 0.1 * slide + 0.05 * outBump;
  o.neck[2] = 0.025 * shake * tr(10, 37) + side * 0.1 * slide;
  o.head[0] = -0.1 * tonic + 0.12 * J - 0.08 * G + 0.03 * shake * tr(11, 59) - 0.08 * slide + 0.06 * outBump;
  o.head[1] = 0.02 * shake * tr(12, 41) + side * 0.05 * slide;
  o.head[2] = 0.03 * shake * tr(13, 47) + side * 0.08 * slide;
  // the jaw: clenched shut in the tonic phase, snapping with the jerks,
  // dragged wide by every breath, and at the end hanging open
  o.jaw = -0.25 * tonic + 0.08 * J + 0.42 * G + 0.12 * slide + 0.08 * out + 0.02 * shake * tr(14, 71);
  // the lids: fluttering while it shakes, opened by each breath, and then
  // left half open, never evenly
  const flutter = shake * Math.max(0, Math.sin(t * 27 + rnd(s, 15) * 6)) * 0.35;
  o.lidL = flutter - 0.12 * G - 0.15 * tonic + (0.06 + 0.1 * rnd(s, 16)) * slide;
  o.lidR = flutter * 0.8 - 0.1 * G - 0.15 * tonic + (0.14 + 0.12 * rnd(s, 17)) * slide;
  // the eyes: rolled up and juddering while stiff, then wandering off
  // separately and stopping, not looking at the same thing
  const wan = seg(t, 1.0, 4.5);
  const dy = (rnd(s, 18) - 0.5) * 0.36, dp = 0.15 + rnd(s, 19) * 0.25;
  o.eyes = {
    yL: 0.04 * shake * tr(20, 67) + wan * (dy + 0.08), pL: 0.45 * tonic + 0.05 * shake * tr(21, 61) + wan * dp,
    yR: 0.04 * shake * tr(22, 63) + wan * (dy - 0.1), pR: 0.45 * tonic + 0.05 * shake * tr(23, 59) + wan * (dp + 0.12 + rnd(s, 24) * 0.12),
    k: Math.max(tonic, wan, env),
  };
  // the hands: lifted stiff off the lap in the tonic phase, jerking up with
  // each beat
  for (const [L, k] of [['L', 30], ['R', 34]]) {
    o.hand[L][1] = 0.05 * tonic + 0.04 * J * (0.6 + 0.4 * rnd(s, k)) + 0.008 * shake * tr(k + 1, 29);
    o.hand[L][0] = 0.012 * shake * tr(k + 2, 23);
    o.hand[L][2] = 0.02 * tonic + 0.01 * shake * tr(k + 3, 19);
  }
  // the fingers: clawed in the tonic phase, flexing with the jerks, and then
  // each one twitching on its own, a few times, further and further apart
  for (const [L, k0] of [['L', 40], ['R', 80]]) {
    const curl = [0, 0, 0, 0];
    let thumb = 0, spread = 0;
    for (let i = 0; i < 4; i++) {
      let tw = 0;
      const n = soft ? 2 : 5;
      for (let j = 0; j < n; j++) {
        const at = 0.9 + j * (0.55 + rnd(s, k0 + i * 7 + j) * 0.9) + j * j * 0.18 + rnd(s, k0 + 30 + i) * 0.5;
        tw += spike(t - at, 0.07 + rnd(s, k0 + 50 + i * 3 + j) * 0.05) * (0.55 - j * 0.08) * (rnd(s, k0 + 60 + i + j) < 0.78 ? 1 : 0);
      }
      curl[i] = 1.1 * tonic * (0.8 + 0.25 * rnd(s, k0 + i)) - 0.3 * J + tw + 0.06 * shake * tr(k0 + 70 + i, 33);
    }
    thumb = 0.5 * tonic + 0.25 * spike(t - (1.6 + rnd(s, k0 + 90) * 2.2), 0.1) + 0.2 * spike(t - (3.5 + rnd(s, k0 + 91) * 2.6), 0.12);
    spread = -0.6 * tonic + 0.5 * J;
    o.fingers[L] = { curl, thumb, spread };
  }
  // the legs: the heels drumming under the table with the jerks, kicked out
  // straight once in the stiff second, and sliding forward with the body
  const kick = J * (rnd(s, 120) < 0.5 ? 1 : -1);
  o.legs = [
    -0.08 * tonic - 0.07 * kick + 0.04 * slide, 0.12 * tonic + 0.12 * J + 0.06 * slide,
    -0.08 * tonic + 0.07 * kick + 0.04 * slide, 0.12 * tonic + 0.12 * J * (1 - rnd(s, 121) * 0.5) + 0.06 * slide,
  ];
  return o;
}

// the moments a death makes a sound, in order: [time, kind, power]
export function throeSounds(seed = 1, soft = false) {
  const s = (seed >>> 0) || 1;
  const out = [];
  if (!soft) {
    out.push([CONVULSE, 'convulse', 1]);
    // the heels on the chair legs, with the clonic beats
    for (let t = 0.9; t < 3.0; t += 0.01) {
      const ph0 = 6.2 * (t - 0.01) - 1.05 * (t - 0.01) ** 2, ph1 = 6.2 * t - 1.05 * t * t;
      const o = rnd(s, 1) * 6 / (Math.PI * 2) + 0.75;   // the top of each pulse
      if (Math.floor(ph0 + o) !== Math.floor(ph1 + o)) out.push([t, 'drum', Math.exp(-Math.max(0, t - 0.9) / 0.85)]);
    }
  }
  const amps = soft ? [0.7, 0.5, 0.3] : [1, 0.72, 0.42];
  GASPS.forEach((g0, i) => out.push([g0 + (rnd(s, 20 + i) - 0.5) * 0.2, 'agonal', amps[i]]));
  out.push([RATTLE, 'deathRattle', 1]);
  return out.sort((a, b) => a[0] - b[0]);
}
