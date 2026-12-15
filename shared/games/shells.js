// THE SHELLS: the rules, pure (no I/O). Three upturned cups on a leather
// mat, a glass eye under one of them. The dealer shows the eye, covers it,
// and moves the cups about; then everyone puts money in front of the cup
// they think hides it. Finding the eye pays two to one.
//
// Everything about the shuffle is in plain sight: every move is sent to
// every screen and played out the same way everywhere, so a sharp eye can
// follow the cup. The house's edge is its hands. Now and then, as a cup with
// the eye under it slides, the dealer palms the eye out from under its back
// edge (a careful watcher can see it go into his fingers). A palmed eye is
// not under any cup: when the cups are lifted he loads it under the one with
// the least money in front of it, choosing only once the bets are closed.
//
// Positions are numbered 0, 1, 2 from the dealer's right to his left (world
// -x to +x; the felt marks them I, II, III). A move is
//   { kind: 'swap', a, b, d, palm? }   the cups at positions a and b change
//                                      places: the cup at the lower position
//                                      goes round the front (the players'
//                                      side), the other round the back
//   { kind: 'feint', a, b, d }         they start to, and go back
//   { kind: 'pause', d }               his hands rest flat on two cups
// d is the move's length in seconds; palm marks the move in which the eye
// leaves its cup (it is always a move of the cup that hides it).

export const SHELLS = Object.freeze({
  CUPS: 3,
  PAYS: 2,               // finding the eye pays two to one
  SHOW_MS: 4600,         // the eye taken from the bowl, held up, put down, covered
  LEAD_MS: 500,          // a breath before the hands start
  LIFT_MS: 1700,         // one cup lifted and set down again
  LIFT_GAP_MS: 450,      // between lifts
  RETURN_MS: 1800,       // the eye back in the bowl
  HANDS: 10,
});

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// how hard each hand is: the number of moves, their speed, the palm's chance
export function difficulty(handNo) {
  const k = clamp((handNo - 1) / (SHELLS.HANDS - 1), 0, 1);
  return {
    moves: Math.round(6 + k * 9),               // 6 .. 15
    moveS: 0.8 - k * 0.44,                      // 0.8 s .. 0.36 s a move
    feint: 0.1 + k * 0.15,                      // share of feints
    palm: [0.12, 0.12, 0.16, 0.18, 0.2, 0.22, 0.25, 0.28, 0.3, 0.33][clamp(handNo, 1, 10) - 1],
  };
}

// The table limit: no more than ten times the minimum in front of a cup
export const LIMIT_X = 10;
export const maxBetFor = (minBet) => minBet * LIMIT_X;

// The positions two moving cups take: adjacent pairs and the two ends
const PAIRS = [[0, 1], [1, 2], [0, 2]];

// Plan one shuffle. `start` is where the eye was put down. Returns the moves
// and where the eye ends up if nobody's hands are quicker than yours
// (`tracked`), and whether it was palmed (`palmed`, `palmAt` the index of
// the move it happened in).
export function planShuffle(rng, handNo, start) {
  const D = difficulty(handNo);
  const moves = [];
  let eye = start;
  let lastPair = -1;
  for (let i = 0; i < D.moves; i++) {
    // the ends (0 <-> 2) are a longer reach: slower, and rarer early on
    let pi = rng.next() < (handNo < 4 ? 0.15 : 0.3) ? 2 : rng.next() < 0.5 ? 0 : 1;
    if (pi === lastPair && rng.next() < 0.6) pi = (pi + 1 + Math.floor(rng.next() * 2)) % 3;
    lastPair = pi;
    const [a, b] = PAIRS[pi];
    const d = +(D.moveS * (pi === 2 ? 1.3 : 1) * (0.88 + rng.next() * 0.24)).toFixed(3);
    // never open or close on a feint; never two feints running (a pause
    // between them included)
    const prev = moves.filter((m) => m.kind !== 'pause').pop();
    const feint = i > 0 && i < D.moves - 1 && prev && prev.kind !== 'feint' && rng.next() < D.feint;
    moves.push({ kind: feint ? 'feint' : 'swap', a, b, d: feint ? +(d * 0.8).toFixed(3) : d });
    if (!feint) eye = eye === a ? b : eye === b ? a : eye;
    // a breath, sometimes, in the middle of a long shuffle
    if (D.moves > 8 && i === Math.floor(D.moves / 2) && rng.next() < 0.5) moves.push({ kind: 'pause', d: 0.7 });
  }
  // the palm: in one of the moves of the eye's cup, from the second on
  let palmAt = -1;
  if (rng.next() < D.palm) {
    const at = [];
    let e = start;
    moves.forEach((m, i) => {
      if (m.kind !== 'pause' && i >= 1 && (m.a === e || m.b === e)) at.push(i);
      if (m.kind === 'swap') e = e === m.a ? m.b : e === m.b ? m.a : e;
    });
    if (at.length) {
      palmAt = at[Math.floor(rng.next() * at.length)];
      moves[palmAt].palm = true;
    }
  }
  return { moves, tracked: eye, palmed: palmAt >= 0, palmAt };
}

// Where the eye is at the start of each move, and after the last: the cup a
// perfect watcher would point at. (A palmed eye leaves the cups for good.)
export function trackEye(start, moves) {
  let e = start;
  for (const m of moves) {
    if (m.palm) return { at: null, palmedFrom: e };
    if (m.kind === 'swap') e = e === m.a ? m.b : e === m.b ? m.a : e;
  }
  return { at: e, palmedFrom: null };
}

// Total length of a shuffle, seconds
export const shuffleLength = (moves) => moves.reduce((s, m) => s + m.d, 0);

// The cups' positions after the first `n` moves: perm[cup] = position, where
// cup k started at position k. Pure bookkeeping the screens share.
export function cupsAfter(moves, n = moves.length) {
  const perm = [0, 1, 2];
  for (let i = 0; i < n && i < moves.length; i++) {
    const m = moves[i];
    if (m.kind !== 'swap') continue;
    for (let c = 0; c < 3; c++) perm[c] = perm[c] === m.a ? m.b : perm[c] === m.b ? m.a : perm[c];
  }
  return perm;
}

// Where he loads a palmed eye: under the cup with the least money in front
// of it (`onCup` = money at positions 0..2). Ties are broken at random.
export function loadTarget(rng, onCup) {
  const least = Math.min(...onCup);
  const opts = [0, 1, 2].filter((i) => onCup[i] === least);
  return opts[Math.floor(rng.next() * opts.length)];
}

// The order the cups are lifted in: the one with the most money first (the
// one you all chose), then the rest; ties in a random order.
export function liftOrder(rng, onCup) {
  return [0, 1, 2].map((i) => ({ i, m: onCup[i], r: rng.next() })).sort((x, y) => y.m - x.m || x.r - y.r).map((x) => x.i);
}

// A bet is money in front of one cup: { c0, c1, c2 }, at most one non-zero
export const BET_KEYS = ['c0', 'c1', 'c2'];
export const betCup = (b) => { for (let i = 0; i < 3; i++) if (b && b[BET_KEYS[i]] > 0) return i; return null; };
export const betAmount = (b) => (b ? BET_KEYS.reduce((m, k) => m + (b[k] || 0), 0) : 0);

// What a bet brings back once the eye is found at `eyeAt`
export function settleShell(b, eyeAt) {
  const cup = betCup(b), amt = betAmount(b);
  if (cup == null || !amt) return { back: 0, net: 0, res: 'none', cup };
  if (cup === eyeAt) return { back: amt * (SHELLS.PAYS + 1), net: amt * SHELLS.PAYS, res: 'win', cup };
  return { back: 0, net: -amt, res: 'lose', cup };
}

// The roman numerals on the felt
export const CUP_NAME = ['I', 'II', 'III'];
