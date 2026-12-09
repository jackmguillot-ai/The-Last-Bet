// TableItemsView: the state of the chips and cards on the felt. Driven by
// table snapshots and events, it knows nothing of rules: a seat has a stack,
// a bet in front of it, a hand of any number of cards (one for high card,
// two for hold'em, three for baccarat...); the middle has the pot, the
// board (the community cards) and the muck; each card has its own clock for
// the moves in world/cardMotion.js (deal, peek, flip, muck, roll).
// world/table3d.js turns this into cards and chips in the room; the cast
// poses each owner's hand (and the dealer's) to match.
import { DEAL_T, PEEK_T, FLIP_T, PEEK, FLIP, MUCK_T, MUCK, rollT } from '../world/cardMotion.js';

const DEAL_GAP = 0.2;   // seconds between cards leaving the dealer's hand

function newCard(card = null) {
  return { card, dealT: 1, peekT: null, flipT: null, muckT: null, gone: false, faceUp: false, flipQueued: false, peekQueued: false };
}
const keyOf = (c) => (c && !c.hidden ? c.rank + c.suit : null);
// chips in a flight: a few for a small bet, more for a big one
const chipsFor = (amount) => Math.max(1, Math.min(9, Math.round(Math.log2(Math.max(1, amount) / 5)) + 1));

export class TableItemsView {
  constructor(seating) {
    this.seating = seating;
    this.stacks = new Map(); // seat -> displayed balance (eases toward target)
    this.targets = new Map();
    this.bets = new Map();   // seat -> displayed bet in front of them
    this.betTargets = new Map();
    this.pot = 0; this.potTarget = 0;
    this.hands = new Map();  // seat -> [card state]
    this.board = [];         // community cards: card state + { rollT, slow, wait }
    this.burns = 0;          // cards burned this hand (a little face-down pile)
    this.button = null;      // the dealer button's seat
    this.highlight = null;   // Set of card keys in the winning hand
    this.flying = [];        // chips sliding (bets, the pot, payouts)
    this.time = 0;
    this.onCard = null;      // (kind, seat, index): 'deal' | 'peek' | 'flip' | 'slap' | 'muck' | 'board' | 'roll'
  }

  cardsOf(seat) { return this.hands.get(seat) || []; }
  card(seat, index = 0) { return this.cardsOf(seat)[index] || null; }
  busy(seat, index = 0) { const c = this.card(seat, index); return !!(c && (c.dealT < 1 || c.peekT != null || c.flipT != null)); }
  // is anything on the board still moving? (the dealer's hands are busy)
  get boardBusy() { return this.board.some((b) => b && (b.dealT < 1 || b.rollT != null)); }

  // ---------------------------------------------------------------- snapshots
  syncState(state) {
    if (!state) return;
    const poker = state.poker || null;
    let bets = 0;
    for (const p of state.players) {
      if (p.seat == null) continue; // standing: no chips on the felt
      this.targets.set(p.seat, p.status === 'eliminated' ? 0 : p.balance);
      if (!this.stacks.has(p.seat)) this.stacks.set(p.seat, p.balance);
      const bet = p.bet || 0;
      bets += bet;
      this.betTargets.set(p.seat, bet);
      if (!this.bets.has(p.seat)) this.bets.set(p.seat, bet);
      // games with several cards send p.cards; high card sends p.card
      const cards = p.cards || (p.card ? [p.card] : []);
      const revealed = p.revealedCards || cards.map(() => !!p.revealed);
      if (!cards.length) { this.hands.delete(p.seat); continue; }
      const fresh = !this.hands.has(p.seat);
      const hand = this.hands.get(p.seat) || [];
      while (hand.length < cards.length) hand.push(newCard());
      hand.length = cards.length;
      cards.forEach((cd, i) => {
        const c = hand[i];
        if (cd && !cd.hidden) c.card = cd;
        if (revealed[i] && !c.faceUp && c.flipT == null) {
          // seen for the first time already face up (joined late, reconnected): just lie there
          if (fresh) c.faceUp = true;
          else this.flip(p.seat, i, hand);
        }
        // folded before we saw it go: already gone
        if (p.folded && fresh) c.gone = true;
      });
      this.hands.set(p.seat, hand);
    }
    for (const seat of [...this.stacks.keys()]) if (!state.players.some((p) => p.seat === seat)) { this.stacks.delete(seat); this.targets.delete(seat); this.bets.delete(seat); this.betTargets.delete(seat); }
    for (const seat of [...this.hands.keys()]) if (!state.players.some((p) => p.seat === seat)) this.hands.delete(seat);
    if (poker) {
      // the board: anything we didn't see dealt is simply there, face up
      poker.board.forEach((cd, i) => {
        if (!this.board[i]) { const c = newCard(cd); c.faceUp = true; this.board[i] = c; }
        else if (!this.board[i].card) this.board[i].card = cd;
      });
      if (!poker.board.length && this.board.length && !this.boardBusy) this.board = [];
      this.button = poker.buttonSeat;
      this.burns = Math.max(this.burns, poker.board.length ? poker.board.length - 2 : 0);
      // the chips in the middle: the pot less what's still in front of the players
      this.potTarget = Math.max(0, (state.pot || 0) - bets);
    } else {
      this.potTarget = state.pot || 0;
      this.button = null;
    }
  }

  // ---------------------------------------------------------------- moves
  // deal `count` cards to every seat in order, round by round, like a dealer does
  onDeal(order, count = 1) {
    for (const seat of order) this.hands.set(seat, []);
    let n = 0;
    for (let r = 0; r < count; r++) {
      for (const seat of order) {
        const c = newCard();
        c.dealT = -(n++ * DEAL_GAP) / DEAL_T;
        this.hands.get(seat).push(c);
      }
    }
  }
  // the owner lifts a corner to read it (no-op if it's busy or already up)
  peek(seat, index = 0) {
    const c = this.card(seat, index);
    if (!c || c.faceUp || c.gone || c.muckT != null || c.flipT != null || c.peekT != null) return false;
    if (c.dealT < 1) { c.peekQueued = true; return true; }
    c.peekT = 0;
    return true;
  }
  peekAll(seat) { let any = false; this.cardsOf(seat).forEach((_, i) => { any = this.peek(seat, i) || any; }); return any; }
  // the owner turns it face up onto the felt (after any peek in progress)
  flip(seat, index = 0, hand = null) {
    const c = (hand || this.cardsOf(seat))[index];
    if (!c || c.faceUp || c.flipT != null || c.gone) return false;
    if (c.peekT != null || c.dealT < 1) {
      c.flipQueued = true;
      // a flip asked for mid-peek: cut the hold short
      if (c.peekT != null) {
        const holdEnd = PEEK.reach + PEEK.lift + PEEK.hold;
        if (c.peekT > PEEK.reach + PEEK.lift && c.peekT < holdEnd) c.peekT = holdEnd - 0.15;
      }
      return true;
    }
    c.flipT = 0;
    return true;
  }
  flipAll(seat) { this.cardsOf(seat).forEach((_, i) => this.flip(seat, i)); }
  // a folded hand is pushed away to the muck
  muck(seat) {
    for (const c of this.cardsOf(seat)) {
      if (c.gone || c.muckT != null) continue;
      c.peekT = null; c.peekQueued = false; c.flipQueued = false;
      if (c.dealT < 1) { c.gone = true; continue; }
      c.muckT = 0;
    }
  }

  // ---------------------------------------------------------------- the board
  // The dealer burns one, slides the new cards out face down in a row, then
  // turns them: the flop one after another, the turn and the river slowly.
  onBoard({ street, cards, from }) {
    this.burns++;
    const n = cards.length;
    const slow = street === 'river' ? 2.4 : street === 'turn' ? 1.7 : 1;
    for (let i = 0; i < n; i++) {
      const c = newCard(cards[i]);
      c.dealT = -(0.35 + i * 0.28) / DEAL_T;
      c.rollT = null;
      c.slow = slow;
      // the wait after landing before it is turned
      c.wait = 0.35 + (n - 1 - i) * 0.28 + i * 0.42 + (street === 'flop' ? 0.2 : 0.5);
      this.board[from + i] = c;
    }
  }

  // ---------------------------------------------------------------- chips
  // a bet goes in: chips slide from the stack to the spot in front of the seat
  onBet(seat, added) {
    if (!(added > 0) || seat == null) return;
    const n = chipsFor(added);
    for (let i = 0; i < n; i++) this.flying.push({ t: -i * 0.05, from: { stack: seat }, to: { bet: seat }, k: i, jx: Math.random() - 0.5, speed: 2.6 });
  }
  // the bets are gathered into the middle
  onCollect() {
    for (const [seat, v] of this.bets) {
      if (v < 1) continue;
      const n = chipsFor(v);
      for (let i = 0; i < n; i++) this.flying.push({ t: -i * 0.04 - Math.random() * 0.08, from: { bet: seat }, to: { pot: true }, k: i, jx: Math.random() - 0.5, speed: 2.0 });
      this.bets.set(seat, 0);
    }
  }
  // an uncalled bet slides back to its owner
  onRefund(seat, amount) {
    const n = chipsFor(amount);
    for (let i = 0; i < n; i++) this.flying.push({ t: -i * 0.05, from: { bet: seat }, to: { stack: seat }, k: i, jx: Math.random() - 0.5, speed: 2.2 });
    this.bets.set(seat, Math.max(0, (this.bets.get(seat) || 0) - amount));
  }
  onAnte(antes) {
    for (const a of antes) this.flying.push({ t: 0, from: { stack: a.seat }, to: { pot: true }, k: a.seat % 4, speed: 2.2 });
  }
  onPayout(seat, amount = 0) {
    const n = amount ? chipsFor(amount) + 3 : 6;
    for (let i = 0; i < n; i++) this.flying.push({ t: -i * 0.06, from: { pot: true }, to: { stack: seat }, k: i % 4, jx: Math.random() - 0.5, speed: 1.6 });
  }
  // the winning five, lifted out of the board and the hand that made them
  setHighlight(cards) { this.highlight = cards && cards.length ? new Set(cards.map(keyOf)) : null; }
  isHighlighted(c) { return !!(this.highlight && c && c.card && this.highlight.has(keyOf(c.card))); }

  onHandStart(e) {
    this.hands.clear();
    this.board = [];
    this.burns = 0;
    this.highlight = null;
    if (e && e.buttonSeat != null) this.button = e.buttonSeat;
  }
  onClear() { this.hands.clear(); this.board = []; this.burns = 0; this.highlight = null; }
  // a different table (or none): nothing of the last one stays on the felt,
  // and nobody's chips slide from the last table's figures
  reset() {
    this.onClear();
    this.stacks.clear(); this.targets.clear(); this.bets.clear(); this.betTargets.clear();
    this.pot = 0; this.potTarget = 0;
    this.button = null;
  }

  _emit(kind, seat, index) { if (this.onCard) this.onCard(kind, seat, index); }

  update(dt, t) {
    this.time = t;
    const ease = (map, targets, k) => { for (const [seat, v] of map) { const tg = targets.get(seat) ?? v; map.set(seat, v + (tg - v) * Math.min(1, dt * k)); } };
    ease(this.stacks, this.targets, 3);
    ease(this.bets, this.betTargets, 5);
    this.pot += (this.potTarget - this.pot) * Math.min(1, dt * 3);
    for (const [seat, hand] of this.hands) {
      hand.forEach((c, i) => {
        if (c.gone) return;
        if (c.dealT < 1) {
          const d0 = c.dealT;
          c.dealT = Math.min(1, c.dealT + dt / DEAL_T);
          if (d0 <= 0 && c.dealT > 0) this._emit('deal', seat, i);
          if (c.dealT >= 1) {
            if (c.peekQueued) { c.peekQueued = false; c.peekT = 0; }
            else if (c.flipQueued) { c.flipQueued = false; c.flipT = 0; }
          }
        }
        if (c.peekT != null) {
          const p0 = c.peekT;
          c.peekT += dt;
          if (p0 < PEEK.reach && c.peekT >= PEEK.reach) this._emit('peek', seat, i);
          if (c.peekT >= PEEK_T || (c.flipQueued && c.peekT >= PEEK_T - PEEK.back)) {
            c.peekT = null;
            if (c.flipQueued) { c.flipQueued = false; c.flipT = 0; }
          }
        }
        if (c.flipT != null) {
          const f0 = c.flipT;
          c.flipT += dt;
          if (f0 < FLIP.reach && c.flipT >= FLIP.reach) this._emit('flip', seat, i);
          const land = FLIP.reach + FLIP.lift + FLIP.turn;
          if (f0 < land && c.flipT >= land) this._emit('slap', seat, i);
          if (c.flipT >= FLIP_T) { c.flipT = null; c.faceUp = true; }
        }
        if (c.muckT != null) {
          const m0 = c.muckT;
          c.muckT += dt;
          if (i === 0 && m0 < MUCK.reach && c.muckT >= MUCK.reach) this._emit('muck', seat, i);
          if (c.muckT >= MUCK_T) { c.muckT = null; c.gone = true; }
        }
      });
    }
    this.board.forEach((c, i) => {
      if (!c) return;
      if (c.dealT < 1) {
        const d0 = c.dealT;
        c.dealT = Math.min(1, c.dealT + dt / DEAL_T);
        if (d0 <= 0 && c.dealT > 0) this._emit('board', null, i);
        if (c.dealT >= 1 && !c.faceUp && c.rollT == null) c.rollT = -(c.wait || 0);
        return;
      }
      if (c.rollT != null) {
        const r0 = c.rollT;
        c.rollT += dt;
        if (r0 < 0 && c.rollT >= 0) this._emit('roll', null, i);
        if (c.rollT >= rollT(c.slow || 1)) { c.rollT = null; c.faceUp = true; this._emit('slap', null, i); }
      }
    });
    for (const f of this.flying) f.t += dt * (f.speed || 2.2);
    this.flying = this.flying.filter((f) => f.t < 1);
  }
}
