// Texas Hold'em (no limit): the rules, with no timing and no I/O, so the
// authoritative table (shared/tableEngine.js) can drive it and the tests can
// check every number. Shared by the Node server, the Arka host's browser and
// the offline table.
//
//   evaluate / bestHand   the best five of seven cards, ranked and named
//   buildPots / splitPot  main and side pots from what each player put in
//   HoldemHand            one hand: blinds, hole cards, four betting rounds,
//                         the board, all-ins, and who is paid what
//
// Seats are dealt and act in seat order ("to the left" is the next seat up,
// wrapping round). Chips are whole dollars.
import { SUITS } from '../constants.js';

export function freshDeck() {
  const deck = [];
  for (const suit of SUITS) for (let rank = 2; rank <= 14; rank++) deck.push({ rank, suit });
  return deck;
}

// ---------------------------------------------------------------- blinds
// They climb every few hands, so a night always ends.
export const BLIND_LEVELS = [
  [10, 20], [15, 30], [25, 50], [40, 80], [60, 120], [100, 200],
  [150, 300], [250, 500], [400, 800], [600, 1200], [1000, 2000],
];
export const HANDS_PER_LEVEL = 6;
export function blindsFor(handNo) {
  const level = Math.min(BLIND_LEVELS.length - 1, Math.floor((Math.max(1, handNo) - 1) / HANDS_PER_LEVEL));
  const [sb, bb] = BLIND_LEVELS[level];
  return { sb, bb, level };
}

// ---------------------------------------------------------------- hand ranks
export const CATEGORY = ['High Card', 'Pair', 'Two Pair', 'Three of a Kind', 'Straight', 'Flush', 'Full House', 'Four of a Kind', 'Straight Flush'];
const RANK_WORD = { 2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five', 6: 'Six', 7: 'Seven', 8: 'Eight', 9: 'Nine', 10: 'Ten', 11: 'Jack', 12: 'Queen', 13: 'King', 14: 'Ace' };
const word = (r) => RANK_WORD[r];
const plural = (r) => (r === 6 ? 'Sixes' : RANK_WORD[r] + 's');

// A five-card hand's score: [category, tiebreak ranks...]. Higher wins,
// compared element by element. Also the five cards in the order that
// explains the hand (the pair first, a wheel's ace last...).
export function evaluate5(cards) {
  const byRank = cards.slice().sort((a, b) => b.rank - a.rank);
  const r = byRank.map((c) => c.rank);
  const flush = cards.every((c) => c.suit === cards[0].suit);
  let straight = 0;
  if (new Set(r).size === 5) {
    if (r[0] - r[4] === 4) straight = r[0];
    else if (r[0] === 14 && r[1] === 5) straight = 5; // the wheel: A-2-3-4-5
  }
  const counts = new Map();
  for (const x of r) counts.set(x, (counts.get(x) || 0) + 1);
  const groups = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const ordered = () => groups.flatMap(([rank]) => byRank.filter((c) => c.rank === rank));
  const wheelOrder = () => (straight === 5 ? [...byRank.slice(1), byRank[0]] : byRank);
  if (straight && flush) return { score: [8, straight], cards: wheelOrder() };
  if (groups[0][1] === 4) return { score: [7, groups[0][0], groups[1][0]], cards: ordered() };
  if (groups[0][1] === 3 && groups[1][1] === 2) return { score: [6, groups[0][0], groups[1][0]], cards: ordered() };
  if (flush) return { score: [5, ...r], cards: byRank };
  if (straight) return { score: [4, straight], cards: wheelOrder() };
  if (groups[0][1] === 3) return { score: [3, groups[0][0], groups[1][0], groups[2][0]], cards: ordered() };
  if (groups[0][1] === 2 && groups[1][1] === 2) return { score: [2, groups[0][0], groups[1][0], groups[2][0]], cards: ordered() };
  if (groups[0][1] === 2) return { score: [1, groups[0][0], groups[1][0], groups[2][0], groups[3][0]], cards: ordered() };
  return { score: [0, ...r], cards: byRank };
}

export function compareScores(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    if (d) return d;
  }
  return 0;
}

export function handName(score) {
  const [cat, a, b] = score;
  switch (cat) {
    case 8: return a === 14 ? 'Royal Flush' : `Straight Flush, ${word(a)} high`;
    case 7: return `Four of a Kind, ${plural(a)}`;
    case 6: return `Full House, ${plural(a)} full of ${plural(b)}`;
    case 5: return `Flush, ${word(a)} high`;
    case 4: return `Straight, ${word(a)} high`;
    case 3: return `Three of a Kind, ${plural(a)}`;
    case 2: return `Two Pair, ${plural(a)} and ${plural(b)}`;
    case 1: return `Pair of ${plural(a)}`;
    default: return `${word(a)} High`;
  }
}

// The best five of any 5 to 7 cards.
export function bestHand(cards) {
  if (!cards || cards.length < 5) return null;
  let best = null;
  const n = cards.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) for (let e = d + 1; e < n; e++) {
    const h = evaluate5([cards[a], cards[b], cards[c], cards[d], cards[e]]);
    if (!best || compareScores(h.score, best.score) > 0) best = h;
  }
  return { score: best.score, cards: best.cards, category: best.score[0], name: handName(best.score) };
}

// What a partial hand already is (2 to 4 cards: a pair, two pair, trips,
// quads, or just a high card). For the HUD before the board is out.
export function madeHand(cards) {
  if (cards.length >= 5) return bestHand(cards);
  const counts = new Map();
  for (const c of cards) counts.set(c.rank, (counts.get(c.rank) || 0) + 1);
  const groups = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  let score;
  if (groups[0][1] === 4) score = [7, groups[0][0]];
  else if (groups[0][1] === 3) score = [3, groups[0][0]];
  else if (groups[0][1] === 2 && groups[1] && groups[1][1] === 2) score = [2, groups[0][0], groups[1][0]];
  else if (groups[0][1] === 2) score = [1, groups[0][0]];
  else score = [0, groups[0][0]];
  return { score, category: score[0], name: handName(score), cards: [] };
}

// ---------------------------------------------------------------- pots
// entries: [{ id, committed, folded }]. Every level a live player is all in
// at closes a pot; those who put in at least that much may win it. Money
// from folded players is in the pots but they can win none of them.
export function buildPots(entries) {
  const live = entries.filter((e) => !e.folded && e.committed > 0);
  const levels = [...new Set(live.map((e) => e.committed))].sort((a, b) => a - b);
  const pots = [];
  let prev = 0;
  for (const L of levels) {
    let amount = 0;
    for (const e of entries) amount += Math.max(0, Math.min(e.committed, L) - Math.min(e.committed, prev));
    const eligible = live.filter((e) => e.committed >= L).map((e) => e.id);
    if (amount > 0) pots.push({ amount, eligible });
    prev = L;
  }
  // anything a folded player put in above every live player's total (it
  // cannot happen once uncalled bets are returned, but chips never vanish)
  let over = 0;
  for (const e of entries) over += Math.max(0, e.committed - prev);
  if (over) { if (pots.length) pots[pots.length - 1].amount += over; else pots.push({ amount: over, eligible: live.map((e) => e.id) }); }
  return pots;
}

// Split a pot between tied winners (given in order from the button's left):
// equal shares, the odd dollars one each from the first.
export function splitPot(amount, winners) {
  const share = Math.floor(amount / winners.length);
  let odd = amount - share * winners.length;
  return winners.map((id) => ({ id, amount: share + (odd-- > 0 ? 1 : 0) }));
}

// ---------------------------------------------------------------- one hand
export const STREETS = ['preflop', 'flop', 'turn', 'river'];

export class HoldemHand {
  // players: [{ id, seat, stack }] with stack > 0; buttonSeat: the dealer
  // button's seat (one of theirs); deck: shuffled cards
  constructor({ players, buttonSeat, sb, bb, deck }) {
    if (players.length < 2) throw new Error('A hand needs two players.');
    this.seats = players.slice().sort((a, b) => a.seat - b.seat).map((p) => ({
      id: p.id, seat: p.seat, stack: p.stack, start: p.stack,
      bet: 0, committed: 0, folded: false, allIn: false, cards: [], shown: false,
      // acted: has answered the bet as it stands (a raise clears it for the
      // others); moved: has acted at all this round; fullRaiseSeen: how many
      // full raises there had been when they last acted
      acted: false, moved: false, fullRaiseSeen: 0, lastAction: null,
    }));
    this.sb = sb; this.bb = bb;
    this.deck = deck.slice();
    this.board = [];
    this.burned = [];
    this.street = 0;
    this.currentBet = 0;
    this.minRaise = bb;          // the size of the last full bet or raise
    this.fullRaiseId = 0;        // counts full raises in this round (reopens the action)
    this.lastAggressor = null;
    this.toAct = -1;             // index into seats, -1: nobody
    this.turnId = 0;
    this.over = false;           // the hand is decided
    this.collected = 0;          // chips gathered into the middle from finished rounds
    this.dead = 0;               // of which: left behind by players who walked out
    this.result = null;
    const n = this.seats.length;
    this.button = Math.max(0, this.seats.findIndex((s) => s.seat === buttonSeat));
    // heads up, the button posts the small blind and acts first before the flop
    this.sbIdx = n === 2 ? this.button : this._next(this.button);
    this.bbIdx = this._next(this.sbIdx);
  }

  get n() { return this.seats.length; }
  get(id) { return this.seats.find((s) => s.id === id) || null; }
  _next(i) { return (i + 1) % this.n; }
  get live() { return this.seats.filter((s) => !s.folded); }
  get canActCount() { return this.seats.filter((s) => !s.folded && !s.allIn).length; }
  get pot() { return this.collected + this.seats.reduce((m, s) => m + s.bet, 0); }
  get actor() { return this.toAct >= 0 ? this.seats[this.toAct] : null; }
  get buttonSeat() { return this.seats[this.button].seat; }
  get sbSeat() { return this.seats[this.sbIdx].seat; }
  get bbSeat() { return this.seats[this.bbIdx].seat; }

  _put(s, amount) {
    const a = Math.max(0, Math.min(amount, s.stack));
    s.stack -= a; s.bet += a; s.committed += a;
    if (s.stack === 0) s.allIn = true;
    return a;
  }

  // the blinds go in (a short stack posts what it has and is all in)
  postBlinds() {
    const sbS = this.seats[this.sbIdx], bbS = this.seats[this.bbIdx];
    const a = this._put(sbS, this.sb), b = this._put(bbS, this.bb);
    sbS.lastAction = 'sb'; bbS.lastAction = 'bb';
    this.currentBet = this.bb;  // the bet to match is the full big blind
    this.minRaise = this.bb;
    return [
      { id: sbS.id, seat: sbS.seat, move: 'sb', added: a, bet: sbS.bet, stack: sbS.stack, allIn: sbS.allIn },
      { id: bbS.id, seat: bbS.seat, move: 'bb', added: b, bet: bbS.bet, stack: bbS.stack, allIn: bbS.allIn },
    ];
  }

  // two cards each, one at a time, starting left of the button
  dealHole() {
    const order = [];
    for (let k = 0; k < this.n; k++) order.push(this.seats[(this.button + 1 + k) % this.n]);
    for (let r = 0; r < 2; r++) for (const s of order) s.cards.push(this.deck.shift());
    this.toAct = this._roundDone() ? -1 : this._firstPreflop();
    this.turnId++;
    return order.map((s) => s.seat);
  }

  _firstPreflop() {
    // left of the big blind (heads up that is the button, who posted the small)
    return this._seek(this._next(this.bbIdx));
  }
  // the first seat from i on (inclusive) that can still act, or -1
  _seek(i) {
    for (let k = 0; k < this.n; k++) {
      const j = (i + k) % this.n, s = this.seats[j];
      if (!s.folded && !s.allIn) return j;
    }
    return -1;
  }

  // What the player to act may do.
  legal(id) {
    const s = this.get(id);
    if (!s || this.over || this.actor !== s) return null;
    const toCall = Math.max(0, this.currentBet - s.bet);
    const callAmount = Math.min(toCall, s.stack);
    const maxTo = s.bet + s.stack;
    // a raise must be at least the last full raise; a short all-in does not
    // reopen the betting for anyone who has already acted on the full one
    const reopened = !s.moved || s.fullRaiseSeen < this.fullRaiseId;
    // raising into players who are all in only buys chips back: just call
    const othersCanAct = this.seats.some((o) => o !== s && !o.folded && !o.allIn);
    const canRaise = reopened && othersCanAct && maxTo > this.currentBet;
    const minTo = Math.min(maxTo, this.currentBet + this.minRaise);
    return {
      toCall, callAmount, canCheck: toCall === 0, canCall: toCall > 0,
      canRaise, minRaiseTo: minTo, maxRaiseTo: maxTo, isBet: this.currentBet === 0,
      currentBet: this.currentBet, stack: s.stack, bet: s.bet,
    };
  }

  // A player acts. move: fold | check | call | bet | raise | allin.
  // amount: for bet/raise, the total this player's bet becomes.
  act(id, move, amount) {
    const L = this.legal(id);
    if (!L) return { error: 'It is not your turn.' };
    const s = this.get(id);
    let added = 0, kind = move;
    if (move === 'allin') {
      // everything in: a call if it doesn't top the bet, otherwise a raise
      if (s.bet + s.stack <= this.currentBet) { move = 'call'; }
      else if (!L.canRaise) { move = 'call'; }
      else { move = 'raise'; amount = s.bet + s.stack; }
    }
    switch (move) {
      case 'fold':
        s.folded = true; kind = 'fold';
        break;
      case 'check':
        if (!L.canCheck) return { error: 'You cannot check. Call, raise or fold.' };
        kind = 'check';
        break;
      case 'call':
        if (!L.canCall) return L.canCheck ? this.act(id, 'check') : { error: 'Nothing to call.' };
        added = this._put(s, L.callAmount);
        kind = s.allIn ? 'allin' : 'call';
        break;
      case 'bet': case 'raise': {
        if (!L.canRaise) return { error: L.canCall ? 'You may only call or fold.' : 'You cannot raise.' };
        const to = Math.floor(Number(amount));
        if (!Number.isFinite(to)) return { error: 'How much?' };
        if (to > L.maxRaiseTo) return { error: 'You do not have that much.' };
        if (to < L.minRaiseTo) return { error: `The least you can make it is $${L.minRaiseTo}.` };
        const raiseBy = to - this.currentBet;
        added = this._put(s, to - s.bet);
        if (raiseBy >= this.minRaise) {
          // a full raise: everyone else must act again, and may raise again
          this.minRaise = raiseBy;
          this.fullRaiseId++;
        }
        this.currentBet = to;
        this.lastAggressor = s.id;
        for (const o of this.seats) if (o !== s && !o.folded && !o.allIn) o.acted = false;
        kind = s.allIn ? 'allin' : L.isBet ? 'bet' : 'raise';
        break;
      }
      default: return { error: 'Unknown move.' };
    }
    s.acted = true; s.moved = true;
    s.fullRaiseSeen = this.fullRaiseId;
    s.lastAction = kind;
    this.turnId++;
    const ev = { id: s.id, seat: s.seat, move: kind, added, bet: s.bet, stack: s.stack, allIn: s.allIn, currentBet: this.currentBet };
    this._advance();
    return { ok: true, event: ev };
  }

  // Someone leaves the table (or is removed) mid-hand: their cards are dead
  // whether or not it is their turn. Returns true if they were still in.
  forceFold(id) {
    const s = this.get(id);
    if (!s || s.folded || this.over) return false;
    const wasActor = this.actor === s;
    s.folded = true; s.lastAction = 'fold';
    if (wasActor) { this.turnId++; this._advance(); }
    else if (this.toAct >= 0 && this._roundDone()) this.toAct = -1;
    return true;
  }
  // chips that belong to no one in the hand any more (a player who walked
  // out): straight into the middle, for whoever wins the main pot
  addDead(amount) { if (amount > 0) { this.collected += amount; this.dead += amount; } }

  _roundDone() {
    if (this.live.length <= 1) return true;
    const actors = this.seats.filter((s) => !s.folded && !s.allIn);
    // nobody left to bet against: done once the last one has matched
    if (actors.length === 0) return true;
    if (actors.length === 1 && actors[0].bet >= this.currentBet) return true;
    for (const s of this.seats) {
      if (s.folded || s.allIn) continue;
      if (!s.acted || s.bet < this.currentBet) return false;
    }
    return true;
  }

  _advance() {
    if (this.live.length <= 1) { this.toAct = -1; return; }
    if (this._roundDone()) { this.toAct = -1; return; }
    this.toAct = this._seek(this._next(this.toAct));
  }

  // Is this betting round finished? (then the table collects and deals on)
  get roundOver() { return this.toAct < 0; }
  // Only one player left in: the hand is theirs without a showdown.
  get uncontested() { return this.live.length === 1; }
  // Fewer than two players can still bet: no more betting, run the board out.
  get runOut() { return this.live.length > 1 && this.canActCount <= 1; }

  // End of a round: an unmatched bet goes back to whoever made it, and
  // everything on the felt goes into the middle. Returns the refund, if any.
  collect() {
    let refund = null;
    const bets = this.seats.map((s) => s.bet).sort((a, b) => b - a);
    if (bets[0] > bets[1]) {
      const top = this.seats.find((s) => s.bet === bets[0]);
      const back = bets[0] - bets[1];
      top.bet -= back; top.committed -= back; top.stack += back;
      if (top.stack > 0) top.allIn = false;
      refund = { id: top.id, seat: top.seat, amount: back };
    }
    for (const s of this.seats) { this.collected += s.bet; s.bet = 0; }
    return refund;
  }

  // The next street: burn one, then three (flop) or one (turn, river).
  // Betting starts left of the button. Returns the new board cards.
  nextStreet() {
    if (this.street >= 3) return null;
    this.street++;
    this.burned.push(this.deck.shift());
    const count = this.street === 1 ? 3 : 1;
    const cards = this.deck.splice(0, count);
    this.board.push(...cards);
    this.currentBet = 0;
    this.minRaise = this.bb;
    this.fullRaiseId = 0;
    this.lastAggressor = null;
    for (const s of this.seats) { s.acted = false; s.moved = false; s.fullRaiseSeen = 0; if (!s.folded && !s.allIn) s.lastAction = null; }
    this.toAct = this.runOut || this.uncontested ? -1 : this._seek(this._next(this.button));
    this.turnId++;
    return { street: this.street, name: STREETS[this.street], cards, from: this.board.length - count };
  }

  // Who shows first at the showdown: the last to bet or raise on the river,
  // otherwise the first live player left of the button; then round the table.
  showOrder() {
    let start = this._next(this.button);
    if (this.lastAggressor) start = this.seats.findIndex((s) => s.id === this.lastAggressor);
    const out = [];
    for (let k = 0; k < this.n; k++) {
      const s = this.seats[(start + k) % this.n];
      if (!s.folded) out.push(s);
    }
    return out;
  }

  // Decide the hand and pay it. Every pot goes to the best hand among the
  // players who may win it; ties split it (odd dollars from the button's left).
  settle() {
    if (this.result) return this.result;
    const refund = this.seats.some((s) => s.bet > 0) ? this.collect() : null;
    this.over = true;
    this.toAct = -1;
    const live = this.live;
    const leftOrder = (ids) => {
      const out = [];
      for (let k = 1; k <= this.n; k++) { const s = this.seats[(this.button + k) % this.n]; if (ids.includes(s.id)) out.push(s.id); }
      return out;
    };
    let pots;
    if (live.length === 1) {
      const total = this.seats.reduce((m, s) => m + s.committed, 0) + this.dead;
      pots = [{ amount: total, eligible: [live[0].id], winners: [{ id: live[0].id, amount: total }], hand: null }];
    } else {
      const hands = new Map(live.map((s) => [s.id, bestHand([...s.cards, ...this.board])]));
      const layers = buildPots(this.seats.map((s) => ({ id: s.id, committed: s.committed, folded: s.folded })));
      if (!layers.length) layers.push({ amount: 0, eligible: live.map((s) => s.id) });
      pots = layers.map((p) => {
        let best = null, ids = [];
        for (const id of p.eligible) {
          const h = hands.get(id);
          const c = best ? compareScores(h.score, best.score) : 1;
          if (c > 0) { best = h; ids = [id]; } else if (c === 0) ids.push(id);
        }
        return { ...p, winners: splitPot(p.amount, leftOrder(ids)), hand: best };
      });
      if (this.dead) {
        // dead money joins the main pot (every live player may win it)
        const main = pots[0];
        main.amount += this.dead;
        main.winners = splitPot(main.amount, main.winners.map((w) => w.id));
      }
      for (const s of live) s.hand = hands.get(s.id);
    }
    for (const p of pots) for (const w of p.winners) this.get(w.id).stack += w.amount;
    this.collected = 0;
    this.result = { pots, refund, uncontested: live.length === 1 };
    return this.result;
  }
}
