// HoldemNight: a night of Texas Hold'em at one table. The rules are
// HoldemHand's (shared/games/holdem.js); this is the table around them:
// the dealer's voice and pace, the button moving, the clock on every
// decision, the house players thinking, dropped players folding, players
// walking out, the showdown, the payouts, and the pause between hands
// while everyone gets ready for the next one.
//
// It runs inside TableEngine (which owns the room, the seats and the
// broadcast) and talks only through it: e._emit, e._say, e._wait...
import { HoldemHand, freshDeck, blindsFor, STREETS } from './holdem.js';
import { botDecision } from './holdemBot.js';
import { ABORT } from '../abort.js';
import { STATUS } from '../constants.js';

export const HOLDEM_TIMING = {
  TURN_MS: 25000,        // to decide, before the house decides for you
  NEXT_MS: 15000,        // to get ready for the next hand
  DROPPED_MS: 1500,      // a dropped player's turn: checked or folded for them
  BOT_MIN_MS: 900, BOT_MAX_MS: 2600,
};

const money = (n) => '$' + n;

export class HoldemNight {
  constructor(engine) {
    this.e = engine;
    this.handNo = 0;
    this.buttonSeat = null;
    this.level = -1;
    this.hand = null;
    this.turn = null;        // { playerId, seat, turnId, deadline }
    this.waiter = null;      // resolves the wait for the current decision
    this.next = null;        // between hands: { deadline, ready:Set }
    this.nextWaiter = null;
    this.result = null;      // the last hand's outcome, shown until the next deal
    this.carry = 0;          // dead money waiting for the next hand
    this.peekGate = new Map();
    this._shownAll = false;
  }

  // ---------------------------------------------------------------- night
  async run(token) {
    const e = this.e;
    while (e.alive().length > 1) {
      await this.playHand(token);
      await e._eliminateBroke(token);
      if (e.alive().length > 1) await this.betweenHands(token);
    }
    this._clearTable();
  }

  _clearTable() {
    this.hand = null; this.turn = null; this.result = null;
    for (const p of this.e.players) this._resetPlayer(p);
  }
  _resetPlayer(p) { p.cards = null; p.shown = false; p.peeked = false; }

  // the button moves to the next player still alive, round the table
  _nextButton(players) {
    const seats = players.map((p) => p.seat).sort((a, b) => a - b);
    if (this.buttonSeat == null) return seats[Math.floor(this.e.rng.next() * seats.length)];
    return seats.find((s) => s > this.buttonSeat) ?? seats[0];
  }

  // stacks on the felt follow the hand's
  _sync() {
    const h = this.hand;
    if (!h) return;
    for (const s of h.seats) { const p = this.e.getPlayer(s.id); if (p) p.balance = s.stack; }
    this.e.pot = h.pot;
    this.e._markDirty();
  }

  // ---------------------------------------------------------------- one hand
  async playHand(token) {
    const e = this.e;
    this.handNo++;
    const { sb, bb, level } = blindsFor(this.handNo);
    const players = e.alive().filter((p) => p.balance > 0).sort((a, b) => a.seat - b.seat);
    this.buttonSeat = this._nextButton(players);
    for (const p of e.players) this._resetPlayer(p);
    this.result = null;
    const hand = this.hand = new HoldemHand({
      players: players.map((p) => ({ id: p.id, seat: p.seat, stack: p.balance })),
      buttonSeat: this.buttonSeat, sb, bb, deck: e.rng.shuffle(freshDeck()),
    });
    if (this.carry) { hand.addDead(this.carry); this.carry = 0; }
    e.round = this.handNo;
    e.ante = bb;
    this._sync();
    e._emit({ type: 'hand_start', handNo: this.handNo, buttonSeat: hand.buttonSeat, sbSeat: hand.sbSeat, bbSeat: hand.bbSeat, sb, bb, level, seats: hand.seats.map((s) => s.seat) });
    if (level !== this.level) {
      if (this.level >= 0) await e._sayWait('blindsUp', { sb: money(sb), bb: money(bb) }, null, token);
      this.level = level;
    }
    await e._sayWait('handStart', { hand: this.handNo, sb: money(sb), bb: money(bb) }, hand.buttonSeat, token);

    // the blinds
    for (const ev of hand.postBlinds()) {
      this._sync();
      e._emit({ type: 'act', playerId: ev.id, ...ev, pot: hand.pot });
      await e._wait(450, token);
    }
    // two each, round the table from the button's left
    const order = hand.dealHole();
    for (const s of hand.seats) { const p = e.getPlayer(s.id); if (p) p.cards = s.cards; }
    e._emit({ type: 'deal', order, count: 2, handNo: this.handNo });
    e._say('dealHoldem', {});
    // the house players look at what they were given
    for (const s of hand.seats) {
      const p = e.getPlayer(s.id);
      if (p && p.isBot) e._timer(() => this.peek(p.id), 1400 + order.length * 400 + e.rng.next() * 1500);
    }
    await e._wait(900 + order.length * 2 * 200 + 700, token);

    // the four betting rounds
    for (;;) {
      if (!hand.roundOver) {
        const actor = hand.actor;
        if (actor) await e._sayWait('action', { name: this._name(actor.id), street: STREETS[hand.street] }, actor.seat, token);
        await this.bettingRound(token);
      }
      if (hand.uncontested) break;
      const refund = hand.collect();
      if (refund) e._emit({ type: 'refund', playerId: refund.id, seat: refund.seat, amount: refund.amount });
      this._sync();
      e._emit({ type: 'collect', pot: hand.pot });
      await e._wait(1000, token);
      // all in with nobody left to bet: the hands are turned up, then the board runs out
      if (hand.runOut && !this._shownAll && hand.street < 3) {
        await e._sayWait('runOut', {}, null, token);
        await this.reveal(token);
      }
      if (hand.street >= 3) break;
      await this.dealStreet(token);
    }
    await this.finishHand(token);
  }

  _name(id) { const p = this.e.getPlayer(id); return p ? p.username : 'Someone'; }

  // the flop, the turn, the river: a burn, a breath, then the cards
  async dealStreet(token) {
    const e = this.e, hand = this.hand;
    const street = STREETS[hand.street + 1];
    e._say(street, {});
    if (street !== 'flop') {
      // the room holds its breath before the turn and the river
      e._emit({ type: 'suspense', street });
      await e._wait(street === 'river' ? 2200 : 1500, token);
    } else await e._wait(900, token);
    const st = hand.nextStreet();
    e._emit({ type: 'board', street: st.name, cards: st.cards.map((c) => ({ ...c })), from: st.from, burn: true });
    this._markDirty();
    // the cards slide out face down, then turn one by one
    await e._wait(st.name === 'flop' ? 3200 : st.name === 'river' ? 2600 : 2200, token);
  }
  _markDirty() { this.e._markDirty(); }

  // ---------------------------------------------------------------- betting
  async bettingRound(token) {
    const e = this.e, hand = this.hand, T = HOLDEM_TIMING;
    while (!hand.roundOver && !hand.over) {
      const s = hand.actor;
      const p = e.getPlayer(s.id);
      const deadline = e.now() + T.TURN_MS;
      // turn ids never repeat in a night (a click left over from the last
      // hand must not land on this one)
      const turnId = this.handNo * 10000 + hand.turnId;
      this.turn = { playerId: s.id, seat: s.seat, turnId, deadline };
      e._emit({ type: 'turn', playerId: s.id, seat: s.seat, turnId, left: T.TURN_MS, legal: hand.legal(s.id) });
      let autoAt = null;
      if (!p || p.isBot) autoAt = T.BOT_MIN_MS + e.rng.next() * (T.BOT_MAX_MS - T.BOT_MIN_MS);
      else if (!p.connected) autoAt = T.DROPPED_MS;
      const timedOut = await new Promise((resolve) => {
        const th = e._timer(() => resolve(true), T.TURN_MS);
        const ah = autoAt != null ? e._timer(() => this._autoAct(s.id), autoAt) : null;
        this.waiter = () => { e._clear(th); e._clear(ah); resolve(false); };
      });
      this.waiter = null;
      if (e.destroyed || token !== e.runToken) throw ABORT;
      if (timedOut && this.turn && this.turn.playerId === s.id) {
        e._say('timeoutAct', { name: this._name(s.id) }, s.seat);
        this._autoAct(s.id, true);
      }
    }
    this.turn = null;
    this._markDirty();
  }

  // the house decides: a house player thinks it through; anyone else (gone
  // quiet, or out of time) checks if they can, and otherwise folds
  _autoAct(id, timedOut = false) {
    const hand = this.hand, p = this.e.getPlayer(id);
    if (!hand || !this.turn || this.turn.playerId !== id) return;
    const L = hand.legal(id);
    if (!L) return;
    let d;
    if (p && p.isBot && !timedOut) d = botDecision(hand, id, this.e.rng);
    else d = { move: L.canCheck ? 'check' : 'fold' };
    let r = this.act(id, { move: d.move, amount: d.amount, turn: this.turn.turnId });
    if (r && r.error) r = this.act(id, { move: L.canCheck ? 'check' : 'fold', turn: this.turn.turnId });
  }

  // A player's decision. Only the player whose turn it is, only for this
  // turn (a click that arrives late, or twice, is ignored).
  act(id, a = {}) {
    const hand = this.hand, e = this.e;
    if (!hand || hand.over || !this.turn) return { error: null };
    if (this.turn.playerId !== id) return { error: hand.get(id) ? 'Wait for your turn.' : null };
    if (a.turn != null && Number(a.turn) !== this.turn.turnId) return { error: null };
    const move = String(a.move || '');
    if (!['fold', 'check', 'call', 'bet', 'raise', 'allin'].includes(move)) return { error: 'Unknown move.' };
    const r = hand.act(id, move, a.amount);
    if (r.error) return { error: r.error };
    const ev = r.event;
    this._sync();
    e._emit({ type: 'act', playerId: id, ...ev, pot: hand.pot });
    if (ev.move === 'allin') e._say('pushAllIn', { name: this._name(id) }, ev.seat);
    else if (ev.move === 'fold' && hand.live.length > 1) { /* the cards slide away; nothing to say */ }
    this.turn = null;
    if (this.waiter) this.waiter();
    return { ok: true };
  }

  // lift the corners and look (anyone may see that you looked; not what)
  peek(id) {
    const p = this.e.getPlayer(id), hand = this.hand;
    const s = hand && hand.get(id);
    if (!p || !s || s.folded || s.shown || !s.cards.length) return { error: null };
    const now = this.e.now();
    if (now - (this.peekGate.get(id) || 0) < 1500) return { error: null };
    this.peekGate.set(id, now);
    p.peeked = true;
    this.e._emit({ type: 'peek', playerId: id, seat: s.seat, index: -1 });
    return { ok: true };
  }

  // ---------------------------------------------------------------- showdown
  // Turn up every live hand not yet shown, in showdown order.
  async reveal(token) {
    const e = this.e, hand = this.hand;
    for (const s of hand.showOrder()) {
      if (s.shown) continue;
      s.shown = true;
      const p = e.getPlayer(s.id);
      if (p) p.shown = true;
      e._emit({ type: 'reveal', playerId: s.id, seat: s.seat, cards: s.cards.map((c) => ({ ...c })), index: -1 });
      await e._wait(1500, token);
    }
    this._shownAll = true;
  }

  async finishHand(token) {
    const e = this.e, hand = this.hand;
    if (!hand.uncontested) {
      if (!this._shownAll) {
        await e._sayWait('showdown', {}, null, token);
        await this.reveal(token);
      }
      await e._wait(600, token);
    }
    const r = hand.settle();
    // stacks as they were before the pots were pushed, so each push shows
    const won = new Map();
    for (const pot of r.pots) for (const w of pot.winners) won.set(w.id, (won.get(w.id) || 0) + w.amount);
    const before = new Map(hand.seats.map((s) => [s.id, s.stack - (won.get(s.id) || 0)]));
    if (r.refund) e._emit({ type: 'refund', playerId: r.refund.id, seat: r.refund.seat, amount: r.refund.amount });
    // the books while the pots are pushed: every stack as it stands before
    // its winnings (an uncalled bet already back with its owner), and the
    // pots still on the felt, so no chip is ever in neither place
    for (const s of hand.seats) { const p = e.getPlayer(s.id); if (p) p.balance = before.get(s.id); }
    e.pot = r.pots.reduce((m, x) => m + x.amount, 0);
    e._markDirty();
    const winners = [];
    r.pots.forEach((pot, i) => {
      for (const w of pot.winners) {
        const s = hand.get(w.id);
        winners.push({ playerId: w.id, seat: s.seat, amount: w.amount, pot: i, hand: pot.hand ? pot.hand.name : null, best: pot.hand ? pot.hand.cards.map((c) => ({ ...c })) : null });
      }
    });
    this.result = {
      handNo: this.handNo, uncontested: r.uncontested, winners,
      pots: r.pots.map((p) => ({ amount: p.amount, winners: p.winners.map((w) => w.id) })),
      hands: hand.seats.filter((s) => s.shown && s.hand).map((s) => ({ playerId: s.id, seat: s.seat, name: s.hand.name })),
    };
    // pay each pot in turn: the main pot first, then the side pots
    for (let i = 0; i < r.pots.length; i++) {
      const pot = r.pots[i];
      for (const w of pot.winners) {
        const s = hand.get(w.id), p = e.getPlayer(w.id);
        before.set(w.id, before.get(w.id) + w.amount);
        if (p) p.balance = before.get(w.id);
        e._emit({
          type: 'payout', playerId: w.id, seat: s.seat, amount: w.amount, pot: i, pots: r.pots.length, split: pot.winners.length > 1,
          hand: pot.hand ? pot.hand.name : null, best: pot.hand ? pot.hand.cards.map((c) => ({ ...c })) : null, uncontested: r.uncontested,
        });
      }
      e.pot = r.pots.slice(i + 1).reduce((m, x) => m + x.amount, 0);
      e._markDirty();
      const w0 = pot.winners[0], name = this._name(w0.id), seat = hand.get(w0.id).seat;
      if (r.uncontested) await e._sayWait('uncontested', { name, amount: money(w0.amount) }, seat, token);
      else if (pot.winners.length > 1) await e._sayWait('split', { amount: money(w0.amount), hand: pot.hand.name }, null, token);
      else await e._sayWait(i === 0 ? 'winHand' : 'sidePot', { name, amount: money(w0.amount), hand: pot.hand.name }, seat, token);
    }
    this._sync();
    e.pot = 0;
    for (const p of e.alive()) p.roundsSurvived = this.handNo;
    e._emit({ type: 'hand_end', handNo: this.handNo, result: this.result });
    this._shownAll = false;
    await e._wait(1200, token);
  }

  // ---------------------------------------------------------------- between hands
  // Everyone still alive says they're ready (the house players always are;
  // nobody waits long on the quiet ones), then the next hand is dealt.
  async betweenHands(token) {
    const e = this.e, T = HOLDEM_TIMING;
    const deadline = e.now() + T.NEXT_MS;
    this.next = { deadline, ready: new Set() };
    for (const p of e.alive()) if (p.isBot) this.next.ready.add(p.id);
    e.awaiting = { action: 'next', deadline };
    e._emit({ type: 'awaiting', action: 'next', deadline, left: T.NEXT_MS });
    e._say('nextHand', {});
    await new Promise((resolve) => {
      const th = e._timer(() => resolve(true), T.NEXT_MS);
      this.nextWaiter = () => { e._clear(th); resolve(false); };
      this._checkNext();
    });
    this.nextWaiter = null;
    if (e.destroyed || token !== e.runToken) throw ABORT;
    this.next = null;
    e.awaiting = null;
    e._emit({ type: 'awaiting', action: null });
    this.result = null;
    for (const p of e.players) this._resetPlayer(p);
    this.hand = null;
    e._emit({ type: 'clear' });
    await e._wait(700, token);
  }
  ready(id) {
    const p = this.e.getPlayer(id);
    if (!this.next || !p || p.status !== STATUS.PLAYING) return { error: null };
    if (this.next.ready.has(id)) return { ok: true };
    this.next.ready.add(id);
    this.e._emit({ type: 'next_ready', playerId: id, seat: p.seat });
    this._checkNext();
    return { ok: true };
  }
  _checkNext() {
    if (!this.next || !this.nextWaiter) return;
    const waiting = this.e.alive().filter((p) => !p.isBot && p.connected && !this.next.ready.has(p.id));
    if (!waiting.length) this.nextWaiter();
  }

  // ---------------------------------------------------------------- comings and goings
  onDisconnect(id) {
    // a dropped player on the clock is checked or folded for, shortly
    if (this.turn && this.turn.playerId === id) {
      const turnId = this.turn.turnId;
      this.e._timer(() => { if (this.turn && this.turn.turnId === turnId) this._autoAct(id); }, HOLDEM_TIMING.DROPPED_MS);
    }
    this._checkNext();
  }
  onReconnect() { this._markDirty(); }
  // Someone walks out mid-night: their cards are dead, their stack is left
  // on the table for whoever wins the pot.
  onRemove(p) {
    const hand = this.hand;
    const s = hand && !hand.over ? hand.get(p.id) : null;
    if (s) {
      const wasTurn = this.turn && this.turn.playerId === p.id;
      if (hand.forceFold(p.id)) this.e._emit({ type: 'act', playerId: p.id, seat: s.seat, move: 'fold', added: 0, bet: s.bet, stack: s.stack, pot: hand.pot, forced: true });
      hand.addDead(s.stack);
      s.stack = 0;
      if (wasTurn || hand.roundOver || hand.over) { this.turn = null; if (this.waiter) this.waiter(); }
    } else if (p.balance > 0) {
      this.carry += p.balance;
    }
    p.balance = 0;
    this._checkNext();
    this._markDirty();
  }

  // ---------------------------------------------------------------- what everyone sees
  // Public table info (and each player's own cards for that player only).
  snapshot(viewerId) {
    const h = this.hand;
    const now = this.e.now();
    return {
      handNo: this.handNo,
      buttonSeat: h ? h.buttonSeat : this.buttonSeat,
      sbSeat: h ? h.sbSeat : null, bbSeat: h ? h.bbSeat : null,
      sb: h ? h.sb : blindsFor(Math.max(1, this.handNo)).sb, bb: h ? h.bb : blindsFor(Math.max(1, this.handNo)).bb,
      street: h ? STREETS[h.street] : null,
      board: h ? h.board.map((c) => ({ ...c })) : [],
      pot: h ? h.pot : 0,
      collected: h ? h.collected : 0,
      currentBet: h ? h.currentBet : 0,
      turn: this.turn && h ? {
        playerId: this.turn.playerId, seat: this.turn.seat, turnId: this.turn.turnId,
        left: Math.max(0, this.turn.deadline - now), legal: h.legal(this.turn.playerId),
      } : null,
      next: this.next ? { left: Math.max(0, this.next.deadline - now), ready: [...this.next.ready] } : null,
      result: this.result,
      seats: h ? h.seats.map((s) => {
        const show = s.shown || s.id === viewerId;
        return {
          playerId: s.id, seat: s.seat, bet: s.bet, committed: s.committed, folded: s.folded, allIn: s.allIn,
          lastAction: s.lastAction, shown: s.shown,
          cards: s.cards.map((c) => (show ? { ...c } : { hidden: true })),
          hand: s.shown && s.hand ? s.hand.name : null,
        };
      }) : [],
    };
  }
  // what only this player may know (for transports that send it privately)
  privateFor(id) {
    const s = this.hand && this.hand.get(id);
    return s && s.cards.length ? { handNo: this.handNo, cards: s.cards.map((c) => ({ ...c })) } : null;
  }
}
