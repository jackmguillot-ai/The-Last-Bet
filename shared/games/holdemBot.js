// The house players' poker: an honest estimate of their chances (a quick
// Monte Carlo against random hands), weighed against the price, with a
// little nerve and a little fear. They see only what any player sees: their
// own two cards, the board and the bets.
import { freshDeck, bestHand, compareScores } from './holdem.js';

const key = (c) => c.rank + c.suit;

// chance of winning (ties count half) against `opponents` random hands
export function equity(hole, board, opponents, rng, iterations = 220) {
  const known = new Set([...hole, ...board].map(key));
  const rest = freshDeck().filter((c) => !known.has(key(c)));
  const need = 5 - board.length;
  let score = 0;
  for (let it = 0; it < iterations; it++) {
    // partial shuffle: only as many cards as this run uses
    const take = need + opponents * 2;
    for (let i = 0; i < take; i++) {
      const j = i + Math.floor(rng.next() * (rest.length - i));
      const t = rest[i]; rest[i] = rest[j]; rest[j] = t;
    }
    const full = board.concat(rest.slice(0, need));
    const mine = bestHand([...hole, ...full]).score;
    let beaten = false, ties = 0;
    for (let o = 0; o < opponents; o++) {
      const h = bestHand([rest[need + o * 2], rest[need + o * 2 + 1], ...full]).score;
      const c = compareScores(mine, h);
      if (c < 0) { beaten = true; break; }
      if (c === 0) ties++;
    }
    if (!beaten) score += ties ? 1 / (ties + 1) : 1;
  }
  return score / iterations;
}

// The move for the player to act: { move, amount? }.
export function botDecision(hand, id, rng) {
  const s = hand.get(id), L = hand.legal(id);
  if (!s || !L) return { move: 'fold' };
  const opponents = Math.max(1, hand.live.length - 1);
  const eq = equity(s.cards, hand.board, opponents, rng, hand.board.length ? 200 : 140);
  const pot = hand.pot;
  const toCall = L.callAmount;
  const odds = toCall / Math.max(1, pot + toCall);
  const fair = 1 / (opponents + 1);           // an average hand's share
  const strength = eq / fair;                 // > 1: better than average
  const mood = rng.next();
  const raiseTo = (fraction) => {
    const target = L.currentBet + Math.max(L.minRaiseTo - L.currentBet, Math.round((pot + toCall) * fraction));
    return Math.max(L.minRaiseTo, Math.min(L.maxRaiseTo, Math.round(target / 5) * 5));
  };
  // a monster: build the pot, sometimes all of it
  if (L.canRaise && strength > 1.9 && mood < 0.75) {
    if (eq > 0.8 && mood < 0.2) return { move: 'allin' };
    return { move: 'raise', amount: raiseTo(0.6 + mood * 0.5) };
  }
  // good: bet when nobody has, raise now and then
  if (L.canRaise && strength > 1.35 && (toCall === 0 ? mood < 0.6 : mood < 0.3)) {
    return { move: 'raise', amount: raiseTo(0.45 + mood * 0.3) };
  }
  // the odd bluff into a quiet pot
  if (L.canRaise && toCall === 0 && mood > 0.93) return { move: 'raise', amount: raiseTo(0.5) };
  if (toCall === 0) return { move: 'check' };
  // calling: the chance has to pay for the price (a little loose when cheap)
  const cheap = toCall <= hand.bb && hand.street === 0;
  if (eq >= odds * 1.05 || (cheap && strength > 0.7) || (toCall < s.stack * 0.04 && strength > 0.85)) return { move: 'call' };
  return { move: 'fold' };
}
