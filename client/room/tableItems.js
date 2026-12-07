// TableItemsView: the state of chips and cards on the felt (deal / flip /
// payout timings). Driven by table snapshots + events; knows nothing of
// rules. world/table3d.js turns it into chips and cards in the room.
import { POT_POS, MY_CARD_POS, seatTableSpot } from '../render/layout.js';

const CHIP_COLORS = [['#7a1414', '#c8b898'], ['#1a1a1c', '#9a2020'], ['#c8b898', '#5a1010'], ['#2a3a5a', '#c8b898']];
const MY_STACK = { x: 296, y: 244 };

export class TableItemsView {
  constructor(seating) {
    this.seating = seating;
    this.stacks = new Map(); // seat -> displayed balance (eases toward target)
    this.targets = new Map();
    this.pot = 0; this.potTarget = 0;
    this.cards = new Map(); // seat -> { card, revealed, dealT, flipT, faceUp }
    this.flying = []; // chips sliding (payout/ante)
    this.time = 0;
    this.hand = null; // HandView: while it holds your card, the felt doesn't show it
  }

  _mine(seat) { return seat === this.seating.meSeat && this.seating.me && this.seating.me.seat === seat; }
  _inHand(seat) { return this.hand && this._mine(seat) && this.hand.owns(0); }

  // your card has come down out of your hand, face up
  landMine(card) {
    const seat = this.seating.meSeat;
    const c = this.cards.get(seat) || {};
    this.cards.set(seat, { ...c, card: card || c.card || null, faceUp: true, dealT: 1, flipT: 1, mine: true, slapT: 0 });
  }
  // someone across the table lifts a corner
  onPeek(seat) {
    const c = this.cards.get(seat);
    if (c && !this._mine(seat)) c.peekT = 0;
  }

  spot(seat, t) {
    if (seat === this.seating.meSeat && this.seating.me) return t > 0.3 ? { ...MY_CARD_POS } : { ...MY_STACK };
    const s = this.seating.slots.find((x) => x.seat === seat);
    if (!s) return null;
    return { ...seatTableSpot(s.geom, t), scale: s.geom.scale };
  }

  syncState(state, meId) {
    if (!state) return;
    for (const p of state.players) {
      this.targets.set(p.seat, p.status === 'eliminated' ? 0 : p.balance);
      if (!this.stacks.has(p.seat)) this.stacks.set(p.seat, p.balance);
      if (p.card) {
        const c = this.cards.get(p.seat) || { dealT: 1, flipT: 1, faceUp: false };
        c.card = p.card.hidden ? null : p.card;
        c.mine = p.id === meId;
        const shouldBeUp = p.revealed;
        if (shouldBeUp && !c.faceUp) { c.flipT = 0; c.faceUp = true; }
        this.cards.set(p.seat, c);
      } else {
        this.cards.delete(p.seat);
      }
    }
    for (const seat of [...this.stacks.keys()]) if (!state.players.some((p) => p.seat === seat)) { this.stacks.delete(seat); this.targets.delete(seat); }
    this.potTarget = state.pot || 0;
  }

  onDeal(order) {
    order.forEach((seat, i) => this.cards.set(seat, { card: null, faceUp: false, dealT: -i * 0.18, flipT: 1 }));
  }
  onAnte(antes) {
    for (const a of antes) {
      const from = this.spot(a.seat, 0.2);
      if (from) this.flying.push({ from, to: { ...POT_POS }, t: 0, color: CHIP_COLORS[a.seat % 4], fromSeat: a.seat, k: a.seat % 4 });
    }
  }
  onPayout(seat) {
    const to = this.spot(seat, 0.2);
    if (!to) return;
    for (let i = 0; i < 6; i++) this.flying.push({ from: { x: POT_POS.x + (Math.random() - 0.5) * 8, y: POT_POS.y }, to, t: -i * 0.06, color: CHIP_COLORS[i % 4], toSeat: seat, k: i % 4, jx: Math.random() - 0.5 });
  }
  onClear() { this.cards.clear(); }

  update(dt, t) {
    this.time = t;
    for (const [seat, v] of this.stacks) {
      const tg = this.targets.get(seat) ?? v;
      this.stacks.set(seat, v + (tg - v) * Math.min(1, dt * 3));
    }
    this.pot += (this.potTarget - this.pot) * Math.min(1, dt * 3);
    for (const c of this.cards.values()) {
      c.dealT = Math.min(1, c.dealT + dt * 2.6); c.flipT = Math.min(1, c.flipT + dt * 3.5);
      if (c.peekT != null) { c.peekT += dt; if (c.peekT > PEEK_T) c.peekT = null; }
      if (c.slapT != null) { c.slapT += dt; if (c.slapT > 0.25) c.slapT = null; }
    }
    for (const f of this.flying) f.t += dt * 2.2;
    this.flying = this.flying.filter((f) => f.t < 1);
  }
}

const PEEK_T = 1.9;
