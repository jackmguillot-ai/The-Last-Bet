// High Card: the house's opening ritual. Pure logic, no timing.
import { SUITS, TABLE } from '../constants.js';

export function freshDeck() {
  const deck = [];
  for (const suit of SUITS) for (let rank = 2; rank <= 14; rank++) deck.push({ rank, suit });
  return deck;
}

export function compareCards(a, b) {
  if (a.rank !== b.rank) return a.rank - b.rank;
  return SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit);
}

export const highCard = {
  id: 'high-card',
  anteFor(round) {
    return TABLE.BASE_ANTE + TABLE.ANTE_STEP * (round - 1);
  },
  // Deal one card per alive player. Returns Map playerId -> card.
  deal(playerIds, rng) {
    const deck = rng.shuffle(freshDeck());
    const hands = new Map();
    playerIds.forEach((id, i) => hands.set(id, deck[i]));
    return hands;
  },
  // Returns { winnerId, tieOnRank }.
  resolve(hands) {
    let best = null;
    let bestId = null;
    let tieOnRank = false;
    for (const [id, card] of hands) {
      if (!best || compareCards(card, best) > 0) {
        tieOnRank = best ? best.rank === card.rank : false;
        best = card;
        bestId = id;
      } else if (best.rank === card.rank) {
        tieOnRank = true;
      }
    }
    return { winnerId: bestId, tieOnRank };
  },
};
