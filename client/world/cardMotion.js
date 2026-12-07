// Card motion: the timings and shapes of everything a card does at the table,
// in one place, so the card on the felt and the hand that works it always
// agree. Plain maths (no three.js): room/tableItems.js keeps each card's
// clock, world/table3d.js turns it into a card mesh, and world/cast.js and
// world/hand3d.js put the player's hand where the card says it is.
//
// A card lies face down on the felt in front of its owner (any number of
// them: stackSlots() piles a hand of n so every corner shows; handSlots()
// spreads the hand out once it is turned face up). Its moves:
//   DEAL  it leaves the dealer's hand, spins through the air and lands in its
//         slot.
//   PEEK  the owner's hand comes to it and the thumb lifts the near right
//         corner (of every card in the stack at once) off the felt, bending it up so the owner can read the index
//         printed underneath; a beat; the corner falls back; the hand goes.
//   FLIP  the hand takes the near edge, lifts it, turns the card over its far
//         edge toward the dealer and lets go; the card falls face up onto the
//         felt and stays there for the table to see.
// Card-local frame: x across (the owner's right is +x), z along the card
// toward the owner (+z), y up off the felt. Units are metres and seconds.

// a little larger than a real card, so a card across the table still reads
export const CARD_W = 0.075, CARD_H = 0.105;

export const DEAL_T = 0.55;
export const PEEK = { reach: 0.42, lift: 0.5, hold: 1.05, drop: 0.32, back: 0.42 };
export const PEEK_T = PEEK.reach + PEEK.lift + PEEK.hold + PEEK.drop + PEEK.back;
export const FLIP = { reach: 0.4, lift: 0.34, turn: 0.32, settle: 0.22, back: 0.4 };
export const FLIP_T = FLIP.reach + FLIP.lift + FLIP.turn + FLIP.settle + FLIP.back;
// the moment in a flip when the face first shows (the card passes edge-on)
export const FLIP_SHOW = FLIP.reach + FLIP.lift + FLIP.turn * 0.35;

const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);
export const ease = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };
const easeIn = (t) => { t = clamp01(t); return t * t; };
const easeOut = (t) => { t = clamp01(t); return 1 - (1 - t) * (1 - t); };

// Where card i of a hand of n lies, relative to the seat's card spot: side by
// side, overlapping a little, the outer ones turned out a touch (a hand of
// two for hold'em, three for baccarat, five for draw...).
export function handSlots(n) {
  const out = [];
  const gap = n <= 3 ? CARD_W * 1.12 : CARD_W * 0.78;
  for (let i = 0; i < n; i++) {
    const u = i - (n - 1) / 2;
    out.push({ x: u * gap, z: Math.abs(u) * 0.004, ry: -u * 0.06 });
  }
  return out;
}

// Where card i of a face-down hand of n lies while its owner keeps it: in
// one stack, each card laid a little to the left of and nearer the owner
// than the one under it, so the near right corner of every card stands out
// from under the next. A peek lifts all those corners together and both
// indices show (the corner of the top card in front, the one beneath just
// to its right and behind). Card 0 is at the bottom.
export const STACK_DX = 0.034, STACK_DZ = 0.016, STACK_DY = 0.0009;
export function stackSlots(n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const u = i - (n - 1) / 2;
    out.push({ x: -u * STACK_DX, z: u * STACK_DZ, ry: u * 0.02, y: i * STACK_DY });
  }
  return out;
}

// PEEK at time t: how far the hand has come (0..1), the corner's lift
// (radians) and how deep the fold runs (metres from the corner).
export function peekShape(t, { lift = 1.85 } = {}) {
  const P = PEEK;
  let reach, k;
  const t1 = P.reach, t2 = t1 + P.lift, t3 = t2 + P.hold, t4 = t3 + P.drop;
  reach = t < t1 ? ease(t / t1) : t < t4 ? 1 : 1 - ease((t - t4) / P.back);
  k = t < t1 ? 0 : t < t2 ? ease((t - t1) / P.lift) : t < t3 ? 1 : t < t4 ? 1 - easeIn((t - t3) / P.drop) : 0;
  // the thumb never holds quite still
  const tremble = t > t2 && t < t3 ? Math.sin(t * 23) * 0.025 + Math.sin(t * 7.3) * 0.03 : 0;
  const theta = k > 0 ? k * lift + tremble : 0;
  return { reach, theta, depth: 0.01 + k * 0.034, lifting: k, holding: t > t2 - 0.1 && t < t3 + 0.1 };
}

// FLIP at time t: how far the hand has come, the turn about the far edge
// (0 lying face down .. PI lying face up), a little hop as it lands, and
// whether the hand still has the edge.
export function flipShape(t) {
  const F = FLIP;
  const t1 = F.reach, t2 = t1 + F.lift, t3 = t2 + F.turn, t4 = t3 + F.settle;
  const reach = t < t1 ? ease(t / t1) : t < t3 ? 1 : t < t4 ? 1 - easeOut((t - t3) / F.settle) * 0.35 : 0.65 * (1 - ease((t - t4) / F.back));
  // lifted by the hand to just past upright, then it falls the rest of the way
  const LIFTED = Math.PI * 0.58;
  let phi;
  if (t < t1) phi = 0;
  else if (t < t2) phi = ease((t - t1) / F.lift) * LIFTED;
  else if (t < t3) phi = LIFTED + easeIn((t - t2) / F.turn) * (Math.PI - LIFTED);
  else phi = Math.PI;
  // landing: a slap (squash) and a tiny bounce of the near edge
  const s = t >= t3 && t < t4 ? (t - t3) / F.settle : -1;
  const slap = s >= 0 ? Math.sin(s * Math.PI) * 0.06 : 0;
  const bounce = s >= 0 ? Math.sin(s * Math.PI) * 0.06 * (1 - s) : 0;
  // the edge is held from the grab until the card falls away
  const holding = t > t1 - 0.05 && t < t2 + F.turn * 0.25;
  // the card is lifted slightly as it turns, so it never cuts the felt
  const hop = Math.sin(clamp01((t - t1) / (F.lift + F.turn)) * Math.PI) * 0.012;
  return { reach, phi: phi + bounce * (phi >= Math.PI ? -1 : 0), slap, holding, hop, landed: t >= t3, done: t >= FLIP_T };
}

// DEAL: progress 0..1 to a point along the flight (from -> to), with the arc
// height and the spin the card still has to lose.
export function dealShape(k) {
  const e = ease(k);
  return { e, arc: Math.sin(e * Math.PI) * 0.14, spin: (1 - e) * Math.PI * 3 };
}

// MUCK: a folded hand. The owner's hand comes to the cards and pushes them
// away across the felt toward the dealer, where they are gathered up.
export const MUCK = { reach: 0.3, push: 0.55, back: 0.35 };
export const MUCK_T = MUCK.reach + MUCK.push + MUCK.back;
export function muckShape(t) {
  const M = MUCK, t1 = M.reach, t2 = t1 + M.push;
  const reach = t < t1 ? ease(t / t1) : t < t2 ? 1 : 1 - ease((t - t2) / M.back);
  // how far the cards have slid (0 at rest, 1 in the muck)
  const k = t < t1 ? 0 : ease((t - t1) / M.push);
  return { reach, k, holding: t > t1 - 0.05 && t < t2 - 0.08, gone: t >= t2, done: t >= MUCK_T };
}

// ROLL: the dealer turns a card of the board over sideways, in place: it
// rises on one long edge, goes over and lands face up. `slow` draws out the
// river (and a turn that matters) for the room to watch.
export const ROLL = { lift: 0.28, over: 0.3, settle: 0.2 };
export function rollT(slow = 1) { return (ROLL.lift + ROLL.over) * slow + ROLL.settle; }
export function rollShape(t, slow = 1) {
  const t1 = ROLL.lift * slow, t2 = t1 + ROLL.over * slow, t3 = t2 + ROLL.settle;
  let phi;
  if (t < t1) phi = ease(t / t1) * Math.PI * 0.5;
  else if (t < t2) phi = Math.PI * 0.5 + easeIn((t - t1) / (t2 - t1)) * Math.PI * 0.5;
  else phi = Math.PI;
  const s = t >= t2 && t < t3 ? (t - t2) / ROLL.settle : -1;
  return { phi, slap: s >= 0 ? Math.sin(s * Math.PI) * 0.05 : 0, landed: t >= t2, done: t >= t3, showing: phi > Math.PI * 0.5 };
}
