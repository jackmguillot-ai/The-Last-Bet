// Blackjack: the rules alone, no timing.
//
//   One standard 52-card deck. 2..10 count at face, J Q K count 10, an ace
//   counts 11 unless that would bust the hand, then 1 (a hand with an ace
//   still counting 11 is "soft").
//   Two cards each and two for the dealer, one of them face down (the hole
//   card). A two-card 21 is a blackjack and pays 3:2. An ace showing offers
//   insurance (up to half the bet; pays 2:1 if the dealer has blackjack).
//   With an ace or a ten showing the dealer checks the hole card for
//   blackjack before anyone plays.
//   Hit, stand; double down on any first two cards (one more card, the bet
//   doubled); split a pair (two cards of the same value) into two hands, up
//   to four hands; split aces take one card each. A 21 made after a split
//   is not a blackjack.
//   The dealer hits 16 or less and stands on 17 or more, soft 17 included.
//   Wins pay 1:1, blackjack 3:2 (odd halves rounded down), ties push.
import { SUITS } from '../constants.js';

export const BLACKJACK = Object.freeze({
  RESHUFFLE_AT: 20,     // fewer cards than this left before a hand: a fresh deck
  MAX_HANDS: 4,         // a seat can split up to four hands
  DEALER_STANDS: 17,
});

export function freshDeck() {
  const deck = [];
  for (const suit of SUITS) for (let rank = 2; rank <= 14; rank++) deck.push({ rank, suit });
  return deck;
}

// J Q K (11..13) are worth ten; the ace (14) eleven, or one
export function cardValue(c) {
  if (c.rank === 14) return 11;
  if (c.rank >= 10) return 10;
  return c.rank;
}
// { total, soft }: soft while an ace still counts eleven
export function handValue(cards) {
  let total = 0, aces = 0;
  for (const c of cards) {
    if (!c || c.hidden) continue;
    total += cardValue(c);
    if (c.rank === 14) aces++;
  }
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  return { total, soft: aces > 0 };
}
export const isBlackjack = (cards, split = false) => !split && cards.length === 2 && handValue(cards).total === 21;
export const isBust = (cards) => handValue(cards).total > 21;
export const sameValue = (a, b) => !!a && !!b && cardValue(a) === cardValue(b);
// the dealer draws to 17 and stands on any 17
export const dealerHits = (cards) => handValue(cards).total < BLACKJACK.DEALER_STANDS;
// does the dealer look under the up card before anyone plays?
export const dealerPeeks = (up) => !!up && (up.rank === 14 || cardValue(up) === 10);
export const offersInsurance = (up) => !!up && up.rank === 14;

// What one finished hand returns (stake included), against the dealer's cards.
//   result: 'blackjack' | 'win' | 'push' | 'lose' | 'bust'
export function settleHand(hand, dealerCards) {
  const bet = hand.bet;
  const mine = handValue(hand.cards).total;
  const dv = handValue(dealerCards).total;
  const dealerBJ = isBlackjack(dealerCards);
  const bj = isBlackjack(hand.cards, hand.split);
  if (mine > 21) return { result: 'bust', back: 0 };
  if (bj && dealerBJ) return { result: 'push', back: bet };
  if (bj) return { result: 'blackjack', back: bet + Math.floor(bet * 1.5) };
  if (dealerBJ) return { result: 'lose', back: 0 };
  if (dv > 21 || mine > dv) return { result: 'win', back: bet * 2 };
  if (mine === dv) return { result: 'push', back: bet };
  return { result: 'lose', back: 0 };
}

// Insurance: half the bet at most; pays 2:1 (returns three times the stake)
// when the dealer has blackjack.
export const insuranceMax = (bet) => Math.floor(bet / 2);
export const settleInsurance = (amount, dealerCards) => (amount > 0 && isBlackjack(dealerCards) ? amount * 3 : 0);

// What may be done with a hand right now, given the money left in front of you.
export function legalMoves(seat, handIndex, balance) {
  const h = seat.hands[handIndex];
  if (!h || h.done) return null;
  const two = h.cards.length === 2;
  const canDouble = two && !h.doubled && balance >= h.bet && !(h.split && h.cards[0].rank === 14);
  const canSplit = two && seat.hands.length < BLACKJACK.MAX_HANDS && sameValue(h.cards[0], h.cards[1]) && balance >= h.bet
    && !(h.split && h.cards[0].rank === 14);
  return { hit: true, stand: true, double: canDouble, split: canSplit };
}

// The house players' way of playing: basic strategy for a single deck where
// the dealer stands on soft 17 (near enough; they are not saints).
export function basicStrategy(cards, up, { canDouble, canSplit }) {
  const { total, soft } = handValue(cards);
  const d = cardValue(up) === 11 ? 11 : cardValue(up);
  if (canSplit && cards.length === 2) {
    const v = cardValue(cards[0]);
    if (v === 11 || v === 8) return 'split';
    if (v === 9 && ![7, 10, 11].includes(d)) return 'split';
    if ((v === 7 || v === 2 || v === 3) && d <= 7) return 'split';
    if (v === 6 && d <= 6) return 'split';
    if (v === 4 && (d === 5 || d === 6)) return 'split';
  }
  if (soft && cards.length >= 2) {
    if (total >= 19) return 'stand';
    if (total === 18) return d <= 6 && canDouble && d >= 3 ? 'double' : d <= 8 ? 'stand' : 'hit';
    if (canDouble && ((total >= 15 && d >= 4 && d <= 6) || (total >= 13 && d >= 5 && d <= 6))) return 'double';
    return 'hit';
  }
  if (total >= 17) return 'stand';
  if (total >= 13) return d <= 6 ? 'stand' : 'hit';
  if (total === 12) return d >= 4 && d <= 6 ? 'stand' : 'hit';
  if (total === 11) return canDouble ? 'double' : 'hit';
  if (total === 10) return canDouble && d <= 9 ? 'double' : 'hit';
  if (total === 9) return canDouble && d >= 3 && d <= 6 ? 'double' : 'hit';
  return 'hit';
}
