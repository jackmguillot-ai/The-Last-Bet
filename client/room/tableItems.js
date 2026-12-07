// TableItemsView: the state of the chips and cards on the felt. Driven by
// table snapshots and events, it knows nothing of rules: a seat has a stack,
// a hand of any number of cards (one for high card, two for hold'em, three
// for baccarat...), and each card has its own clock for the moves in
// world/cardMotion.js (deal, peek, flip). world/table3d.js turns this into
// cards and chips in the room; the cast poses each owner's hand to match.
import { DEAL_T, PEEK_T, FLIP_T, PEEK, FLIP } from '../world/cardMotion.js';

const CHIP_COLORS = [['#7a1414', '#c8b898'], ['#1a1a1c', '#9a2020'], ['#c8b898', '#5a1010'], ['#2a3a5a', '#c8b898']];
const DEAL_GAP = 0.2;   // seconds between cards leaving the dealer's hand

function newCard(card = null) {
  return { card, dealT: 1, peekT: null, flipT: null, faceUp: false, flipQueued: false, peekQueued: false };
}

export class TableItemsView {
  constructor(seating) {
    this.seating = seating;
    this.stacks = new Map(); // seat -> displayed balance (eases toward target)
    this.targets = new Map();
    this.pot = 0; this.potTarget = 0;
    this.hands = new Map();  // seat -> [card state]
    this.flying = [];        // chips sliding (ante / payout)
    this.time = 0;
    this.onCard = null;      // (kind, seat, index): 'deal' | 'peek' | 'flip' | 'slap'
  }

  cardsOf(seat) { return this.hands.get(seat) || []; }
  card(seat, index = 0) { return this.cardsOf(seat)[index] || null; }
  busy(seat, index = 0) { const c = this.card(seat, index); return !!(c && (c.dealT < 1 || c.peekT != null || c.flipT != null)); }

  // ---------------------------------------------------------------- snapshots
  syncState(state) {
    if (!state) return;
    for (const p of state.players) {
      this.targets.set(p.seat, p.status === 'eliminated' ? 0 : p.balance);
      if (!this.stacks.has(p.seat)) this.stacks.set(p.seat, p.balance);
      if (p.seat == null) continue;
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
      });
      this.hands.set(p.seat, hand);
    }
    for (const seat of [...this.stacks.keys()]) if (!state.players.some((p) => p.seat === seat)) { this.stacks.delete(seat); this.targets.delete(seat); }
    for (const seat of [...this.hands.keys()]) if (!state.players.some((p) => p.seat === seat)) this.hands.delete(seat);
    this.potTarget = state.pot || 0;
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
    if (!c || c.faceUp || c.flipT != null || c.peekT != null) return false;
    if (c.dealT < 1) { c.peekQueued = true; return true; }
    c.peekT = 0;
    return true;
  }
  // the owner turns it face up onto the felt (after any peek in progress)
  flip(seat, index = 0, hand = null) {
    const c = (hand || this.cardsOf(seat))[index];
    if (!c || c.faceUp || c.flipT != null) return false;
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
  onAnte(antes) {
    for (const a of antes) this.flying.push({ t: 0, color: CHIP_COLORS[a.seat % 4], fromSeat: a.seat, k: a.seat % 4 });
  }
  onPayout(seat) {
    for (let i = 0; i < 6; i++) this.flying.push({ t: -i * 0.06, color: CHIP_COLORS[i % 4], toSeat: seat, k: i % 4, jx: Math.random() - 0.5 });
  }
  onClear() { this.hands.clear(); }

  _emit(kind, seat, index) { if (this.onCard) this.onCard(kind, seat, index); }

  update(dt, t) {
    this.time = t;
    for (const [seat, v] of this.stacks) {
      const tg = this.targets.get(seat) ?? v;
      this.stacks.set(seat, v + (tg - v) * Math.min(1, dt * 3));
    }
    this.pot += (this.potTarget - this.pot) * Math.min(1, dt * 3);
    for (const [seat, hand] of this.hands) {
      hand.forEach((c, i) => {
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
      });
    }
    for (const f of this.flying) f.t += dt * 2.2;
    this.flying = this.flying.filter((f) => f.t < 1);
  }
}
