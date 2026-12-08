// Baccarat (punto banco): the rules alone, no timing. Everything here is
// decided by the cards; the players only choose where their money goes.
//
//   Values: A = 1, 2..9 at face, 10 J Q K = 0; a hand counts its total mod 10.
//   Two cards each, Player then Banker, alternately. A natural (8 or 9 in the
//   first two) on either side ends it. Otherwise Player draws on 0..5 and
//   stands on 6..7; Banker then follows the tableau below. Nobody chooses.
//
//   Payouts: Player 1:1; Banker 1:1 less a 5% commission (19:20); Tie 8:1.
//   On a tie, bets on Player and Banker are returned (a push).
import { SUITS } from '../constants.js';

export const BACCARAT = Object.freeze({
  DECKS: 6,              // the shoe
  CUT: 16,               // the cut card: reshuffle when fewer than this many remain
  PAY: { player: 1, banker: 0.95, tie: 8 },
  SPOTS: ['player', 'banker', 'tie'],
});

export function freshShoe(decks = BACCARAT.DECKS) {
  const shoe = [];
  for (let d = 0; d < decks; d++) for (const suit of SUITS) for (let rank = 2; rank <= 14; rank++) shoe.push({ rank, suit });
  return shoe;
}

// A = 1 (rank 14 in this deck), 10 and the court cards are worth nothing
export function cardPoints(c) {
  if (!c || c.hidden) return 0;
  if (c.rank === 14) return 1;
  if (c.rank >= 10) return 0;
  return c.rank;
}
export function handTotal(cards) {
  return cards.reduce((m, c) => m + cardPoints(c), 0) % 10;
}
export const isNatural = (cards) => cards.length === 2 && handTotal(cards) >= 8;

// Does the Player take a third card? (on 0..5, unless either side has a natural)
export function playerDraws(player, banker) {
  if (isNatural(player) || isNatural(banker)) return false;
  return handTotal(player) <= 5;
}

// Does the Banker take a third card? `p3` is the Player's third card, or null
// if the Player stood.
export function bankerDraws(banker, p3, player) {
  if (isNatural(player) || isNatural(banker)) return false;
  const b = handTotal(banker);
  if (p3 == null) return b <= 5;          // the Player stood: Banker draws on 0..5
  const v = cardPoints(p3);
  switch (b) {
    case 0: case 1: case 2: return true;
    case 3: return v !== 8;
    case 4: return v >= 2 && v <= 7;
    case 5: return v >= 4 && v <= 7;
    case 6: return v === 6 || v === 7;
    default: return false;                // 7 stands
  }
}

// Plays a coup out of `draw()` (which returns the next card). Returns the
// order the cards came in and who won.
export function playCoup(draw) {
  const player = [], banker = [], order = [];
  const take = (side, hand) => { const c = draw(); hand.push(c); order.push({ side, index: hand.length - 1, card: c }); return c; };
  take('player', player); take('banker', banker); take('player', player); take('banker', banker);
  let p3 = null;
  if (playerDraws(player, banker)) p3 = take('player', player);
  if (bankerDraws(banker, p3, player)) take('banker', banker);
  return { player, banker, order, ...outcome(player, banker) };
}

export function outcome(player, banker) {
  const pt = handTotal(player), bt = handTotal(banker);
  const winner = pt > bt ? 'player' : bt > pt ? 'banker' : 'tie';
  return { winner, playerTotal: pt, bankerTotal: bt, natural: isNatural(player) || isNatural(banker) };
}

// What a set of bets returns once the coup is decided: the money handed back
// (stake included) and the net. Commission and odd payouts are rounded down
// to whole dollars, as a house does.
export function settleBets(bets, winner) {
  let back = 0, staked = 0;
  const lines = {};
  for (const spot of BACCARAT.SPOTS) {
    const amt = Math.max(0, Math.floor(bets[spot] || 0));
    if (!amt) continue;
    staked += amt;
    let ret = 0, res = 'lose';
    if (spot === winner) { ret = amt + Math.floor(amt * BACCARAT.PAY[spot]); res = 'win'; }
    else if (winner === 'tie' && spot !== 'tie') { ret = amt; res = 'push'; }
    back += ret;
    lines[spot] = { bet: amt, ret, res };
  }
  return { back, staked, net: back - staked, lines };
}
