// BlackjackNight: a night of blackjack against the house. The rules are
// blackjack.js's; this is the table around them.
//
// Everyone plays their own hand against the same dealer, and nobody waits
// for anybody: once the cards are out every seat is on its own clock, and
// hits, stands, doubles and splits land as they are made. The dealer turns
// his hole card only when every seat has finished (or, with an ace or a ten
// showing, when his look underneath finds a blackjack: then nobody plays).
import { HouseNight, money } from './houseNight.js';
import {
  BLACKJACK, freshDeck, handValue, isBlackjack, isBust, dealerHits, dealerPeeks, offersInsurance,
  settleHand, insuranceMax, settleInsurance, legalMoves, basicStrategy,
} from './blackjack.js';
import { STATUS } from '../constants.js';

export const BLACKJACK_TIMING = {
  TURN_MS: 20000,         // each decision, on your own clock
  INSURANCE_MS: 10000,
  DEAL_GAP_MS: 380,       // between cards leaving the dealer's hand
  CARD_MS: 750,           // a hit: the card arrives
  HOLE_MS: 2000,          // the hole card turned, slowly
  DEALER_CARD_MS: 1500,   // each card the dealer draws himself
  BOT_MIN_MS: 900, BOT_MAX_MS: 2300,
};

export class BlackjackNight extends HouseNight {
  constructor(engine) {
    super(engine);
    this.kind = 'blackjack';
    this.deck = [];
    this.discard = [];
    this.seats = new Map();   // playerId -> seat state (see _seat)
    this.dealer = null;       // { cards, revealed }
    this.phase = 'idle';
    this.turnSeq = 0;
    this.insurance = null;    // { deadline } while the offer stands
    this._allDone = null;
    this._insWaiter = null;
  }

  validateBet(want, total) { return null; }
  botBet(p, amount) { return { amount }; }
  forcedBet(p, floor) { return { amount: floor }; }

  // ---------------------------------------------------------------- the deck
  _shuffle() { this.deck = this.e.rng.shuffle(freshDeck()); this.discard = []; }
  _draw() {
    if (!this.deck.length) {
      // the deck runs dry mid-hand: the discards are shuffled back in
      this.deck = this.e.rng.shuffle(this.discard);
      this.discard = [];
      this.e._emit({ type: 'shuffle', game: 'blackjack', midHand: true });
      if (!this.deck.length) this._shuffle();
    }
    return this.deck.pop();
  }

  // ---------------------------------------------------------------- one hand
  async playHand(token) {
    const e = this.e, T = BLACKJACK_TIMING;
    this.result = null;
    this.seats.clear();
    this.dealer = null;
    this.phase = 'betting';
    if (this.deck.length < BLACKJACK.RESHUFFLE_AT) {
      this._shuffle();
      e._emit({ type: 'shuffle', game: 'blackjack' });
      if (this.handNo > 1) await e._sayWait('bjShuffle', {}, null, token);
    }
    e._emit({ type: 'house_hand', game: 'blackjack', handNo: this.handNo, hands: this.hands, minBet: this.minBet });
    await e._sayWait(this.handNo === this.hands ? 'houseLastHand' : 'bjHand', { hand: this.handNo, amount: money(this.minBet) }, null, token);
    await this.bettingWindow(token);
    const players = this.inHand();
    if (!players.length) { this.phase = 'idle'; return; }

    // ---- two each, round the table from his left, and two for him (one face down)
    for (const p of players) this.seats.set(p.id, this._seat(p));
    this.dealer = { cards: [], revealed: false };
    this.phase = 'dealing';
    e._say('bjDeal', {});
    const order = [];
    for (let r = 0; r < 2; r++) {
      for (const p of players) {
        const card = this._draw();
        this.seats.get(p.id).hands[0].cards.push(card);
        order.push({ to: 'seat', playerId: p.id, seat: p.seat, hand: 0, card: { ...card } });
      }
      const card = this._draw();
      this.dealer.cards.push(card);
      order.push({ to: 'dealer', card: r === 0 ? { ...card } : { hidden: true } });
    }
    e._emit({ type: 'bj_deal', order, handNo: this.handNo });
    await e._wait(700 + order.length * T.DEAL_GAP_MS + 500, token);

    // ---- blackjacks are called at once
    for (const s of this.seats.values()) {
      const h = s.hands[0];
      if (isBlackjack(h.cards)) {
        h.done = true; h.status = 'blackjack';
        e._emit({ type: 'bj_blackjack', playerId: s.id, seat: s.seat, hand: 0 });
        await e._sayWait('bjBlackjack', { name: this._name(s.id) }, s.seat, token);
      }
    }

    const up = this.dealer.cards[0];
    // ---- an ace showing: insurance, for anyone who wants it
    if (offersInsurance(up)) await this._insuranceOffer(token);
    // ---- an ace or a ten showing: he looks underneath before anyone plays
    if (dealerPeeks(up)) {
      e._emit({ type: 'bj_peek', handNo: this.handNo });
      await e._wait(1700, token);
      if (isBlackjack(this.dealer.cards)) {
        await this._revealHole(token);
        e._emit({ type: 'bj_dealer_blackjack' });
        await e._sayWait('bjDealerBlackjack', {}, null, token);
        for (const s of this.seats.values()) for (const h of s.hands) h.done = true;
        await this._settle(token);
        return;
      }
      const insured = [...this.seats.values()].filter((s) => s.insurance > 0);
      if (insured.length) {
        for (const s of insured) e._emit({ type: 'bj_insurance_lost', playerId: s.id, seat: s.seat, amount: s.insurance });
        await e._sayWait('bjNoBlackjack', {}, null, token);
      } else if (up.rank === 14) await e._sayWait('bjNoBlackjack', {}, null, token);
    }

    // ---- everyone plays at once, each on their own clock
    this.phase = 'playing';
    e._markDirty();
    const open = [...this.seats.values()].filter((s) => !s.hands.every((h) => h.done));
    for (const s of this.seats.values()) if (!open.includes(s)) s.done = true;
    if (open.length) {
      e._say('bjPlay', {});
      await new Promise((resolve) => {
        this._allDone = resolve;
        for (const s of open) this._startClock(s);
        this._checkAllDone();
      });
      this._allDone = null;
      this._check(token);
    }

    // ---- the dealer: the hole card, then his own hand to seventeen
    this.phase = 'dealer';
    await e._wait(700, token);
    await this._revealHole(token);
    const live = [...this.seats.values()].some((s) => s.hands.some((h) => h.status !== 'bust' && h.status !== 'blackjack'));
    if (live) {
      while (dealerHits(this.dealer.cards)) {
        const card = this._draw();
        this.dealer.cards.push(card);
        const v = handValue(this.dealer.cards);
        e._emit({ type: 'bj_dealer_card', card: { ...card }, total: v.total, soft: v.soft });
        await e._wait(T.DEALER_CARD_MS, token);
      }
      const v = handValue(this.dealer.cards);
      if (v.total > 21) { e._emit({ type: 'bj_dealer_bust', total: v.total }); await e._sayWait('bjDealerBust', { total: v.total }, null, token); }
      else await e._sayWait('bjDealerStands', { total: v.total }, null, token);
    }
    await this._settle(token);
  }

  _seat(p) {
    const b = this.bets.get(p.id);
    return {
      id: p.id, seat: p.seat,
      hands: [{ cards: [], bet: b.amount, doubled: false, split: false, done: false, status: 'play', result: null, back: 0 }],
      active: 0, insurance: 0, insDecided: false, done: false,
      turnId: 0, deadline: 0, timers: [],
    };
  }

  async _revealHole(token) {
    const e = this.e;
    if (this.dealer.revealed) return;
    this.dealer.revealed = true;
    const v = handValue(this.dealer.cards);
    e._emit({ type: 'bj_hole', card: { ...this.dealer.cards[1] }, total: v.total, soft: v.soft });
    await e._wait(BLACKJACK_TIMING.HOLE_MS, token);
  }

  // ---------------------------------------------------------------- insurance
  async _insuranceOffer(token) {
    const e = this.e, T = BLACKJACK_TIMING;
    const able = [...this.seats.values()].filter((s) => { const p = e.getPlayer(s.id); return p && p.balance >= 1 && insuranceMax(s.hands[0].bet) >= 1; });
    for (const s of this.seats.values()) if (!able.includes(s)) s.insDecided = true;
    if (!able.length) return;
    this.phase = 'insurance';
    const deadline = e.now() + T.INSURANCE_MS;
    this.insurance = { deadline };
    e.awaiting = { action: 'insurance', deadline };
    e._emit({ type: 'awaiting', action: 'insurance', deadline, left: T.INSURANCE_MS, game: 'blackjack' });
    e._say('bjInsurance', {});
    for (const s of able) {
      const p = e.getPlayer(s.id);
      // the house players know better (mostly)
      if (p.isBot) e._timer(() => this.actMove(s.id, 'insurance', { take: e.rng.next() < 0.12 }), 1200 + e.rng.next() * 2500);
      else if (!p.connected) e._timer(() => this.actMove(s.id, 'insurance', { take: false }), 1200);
    }
    await new Promise((resolve) => {
      const th = e._timer(() => resolve(), T.INSURANCE_MS);
      this._insWaiter = () => { e._clear(th); resolve(); };
      this._checkInsurance();
    });
    this._insWaiter = null;
    this._check(token);
    for (const s of this.seats.values()) s.insDecided = true;
    this.insurance = null;
    e.awaiting = null;
    e._emit({ type: 'awaiting', action: null });
    this.phase = 'dealing';
  }
  _checkInsurance() {
    if (!this._insWaiter) return;
    const waiting = [...this.seats.values()].filter((s) => {
      if (s.insDecided) return false;
      const p = this.e.getPlayer(s.id);
      return p && (p.isBot || p.connected);
    });
    if (!waiting.length) this._insWaiter();
  }

  // ---------------------------------------------------------------- the clocks
  // Your clock: it starts when your hand is in play and again after every
  // move; run it down and the house stands for you.
  _startClock(s) {
    const e = this.e, T = BLACKJACK_TIMING;
    for (const t of s.timers) e._clear(t);
    s.timers = [];
    if (s.done) return;
    // a split hand that has only its first card gets its second now
    const h = s.hands[s.active];
    if (h && h.cards.length === 1) this._give(s, s.active);
    if (h && h.done) return this._advance(s);
    s.turnId = ++this.turnSeq;
    s.deadline = e.now() + T.TURN_MS;
    const p = e.getPlayer(s.id);
    const turnId = s.turnId;
    e._emit({ type: 'bj_turn', playerId: s.id, seat: s.seat, hand: s.active, turnId, left: T.TURN_MS, legal: legalMoves(s, s.active, p ? p.balance : 0) });
    s.timers.push(e._timer(() => {
      if (s.turnId !== turnId || s.done) return;
      e._say('bjTimeout', { name: this._name(s.id) }, s.seat);
      this.actMove(s.id, 'stand', { turn: turnId, auto: true });
    }, T.TURN_MS));
    if (!p || p.isBot) s.timers.push(e._timer(() => this._botMove(s, turnId), T.BOT_MIN_MS + e.rng.next() * (T.BOT_MAX_MS - T.BOT_MIN_MS)));
    else if (!p.connected) s.timers.push(e._timer(() => { if (s.turnId === turnId) this.actMove(s.id, 'stand', { turn: turnId, auto: true }); }, 1500));
  }
  _botMove(s, turnId) {
    if (s.turnId !== turnId || s.done) return;
    const p = this.e.getPlayer(s.id);
    const L = legalMoves(s, s.active, p ? p.balance : 0);
    if (!L) return;
    let m = basicStrategy(s.hands[s.active].cards, this.dealer.cards[0], { canDouble: L.double, canSplit: L.split });
    if (m === 'double' && !L.double) m = 'hit';
    if (m === 'split' && !L.split) m = 'hit';
    const r = this.actMove(s.id, m, { turn: turnId, auto: true });
    if (r && r.error) this.actMove(s.id, 'stand', { turn: turnId, auto: true });
  }
  // a card for hand i of a seat
  _give(s, i) {
    const card = this._draw();
    const h = s.hands[i];
    h.cards.push(card);
    const v = handValue(h.cards);
    this.e._emit({ type: 'bj_card', playerId: s.id, seat: s.seat, hand: i, card: { ...card }, total: v.total, soft: v.soft });
    if (v.total > 21) {
      h.done = true; h.status = 'bust';
      this.e._emit({ type: 'bj_bust', playerId: s.id, seat: s.seat, hand: i, total: v.total, bet: h.bet });
    } else if (v.total === 21) { h.done = true; h.status = 'stand'; }
    return card;
  }
  // on to the seat's next unfinished hand, or done
  _advance(s) {
    const next = s.hands.findIndex((h) => !h.done);
    if (next < 0) {
      s.done = true;
      for (const t of s.timers) this.e._clear(t);
      s.timers = [];
      this.e._emit({ type: 'bj_seat_done', playerId: s.id, seat: s.seat });
      this.e._markDirty();
      this._checkAllDone();
      return;
    }
    s.active = next;
    this._startClock(s);
  }
  _checkAllDone() {
    if (!this._allDone) return;
    if ([...this.seats.values()].every((s) => s.done)) this._allDone();
  }

  // ---------------------------------------------------------------- moves
  // hit / stand / double / split on your own hand, and insurance when offered
  actMove(id, move, a = {}) {
    const e = this.e, s = this.seats.get(id), p = e.getPlayer(id);
    if (!s || !p) return { error: null };
    if (move === 'insurance') {
      if (this.phase !== 'insurance' || s.insDecided) return { error: null };
      s.insDecided = true;
      if (a.take) {
        const amt = Math.min(insuranceMax(s.hands[0].bet), p.balance);
        if (amt >= 1) {
          p.balance -= amt; s.insurance = amt;
          e._emit({ type: 'bj_insurance', playerId: id, seat: s.seat, amount: amt });
        }
      } else e._emit({ type: 'bj_insurance', playerId: id, seat: s.seat, amount: 0 });
      e._markDirty();
      this._checkInsurance();
      return { ok: true };
    }
    if (!['hit', 'stand', 'double', 'split'].includes(move)) return { error: 'Unknown move.' };
    if (this.phase !== 'playing' || s.done) return { error: null };
    if (a.turn != null && Number(a.turn) !== s.turnId) return { error: null };
    if (a.hand != null && Number(a.hand) !== s.active) return { error: null };
    const i = s.active, h = s.hands[i];
    const L = legalMoves(s, i, p.balance);
    if (!L) return { error: null };
    if ((move === 'double' && !L.double) || (move === 'split' && !L.split)) return { error: move === 'double' ? 'You cannot double that.' : 'You cannot split that.' };
    e._emit({ type: 'bj_act', playerId: id, seat: s.seat, hand: i, move, auto: !!a.auto });
    if (move === 'hit') {
      this._give(s, i);
    } else if (move === 'stand') {
      h.done = true; h.status = 'stand';
    } else if (move === 'double') {
      p.balance -= h.bet;
      h.bet *= 2; h.doubled = true;
      e._emit({ type: 'bj_double', playerId: id, seat: s.seat, hand: i, bet: h.bet });
      this._give(s, i);
      if (!h.done) { h.done = true; h.status = 'stand'; }
    } else if (move === 'split') {
      p.balance -= h.bet;
      const moved = h.cards.pop();
      const nh = { cards: [moved], bet: h.bet, doubled: false, split: true, done: false, status: 'play', result: null, back: 0 };
      h.split = true;
      s.hands.splice(i + 1, 0, nh);
      e._emit({ type: 'bj_split', playerId: id, seat: s.seat, hand: i, hands: s.hands.length, bet: h.bet });
      this._give(s, i);
      // split aces: one card each, and that is all
      if (h.cards[0].rank === 14) {
        this._give(s, i + 1);
        h.done = true; nh.done = true;
        if (h.status === 'play') h.status = 'stand';
        if (nh.status === 'play') nh.status = 'stand';
      }
    }
    e._markDirty();
    if (h.done) this._advance(s);
    else this._startClock(s);
    return { ok: true };
  }

  // ---------------------------------------------------------------- settling
  async _settle(token) {
    const e = this.e;
    this.phase = 'settle';
    const dc = this.dealer.cards;
    const paid = [];
    const v = handValue(dc);
    // the verdict on the dealer's hand shows at once; the payouts fill in
    this.result = { handNo: this.handNo, dealer: { total: v.total, bust: v.total > 21, blackjack: isBlackjack(dc) }, paid };
    e._markDirty();
    for (const s of [...this.seats.values()].sort((a, b) => a.seat - b.seat)) {
      const p = e.getPlayer(s.id);
      let back = 0, staked = 0;
      const results = s.hands.map((h, i) => {
        const r = settleHand(h, dc);
        h.result = r.result; h.back = r.back;
        back += r.back; staked += h.bet;
        return { hand: i, result: r.result, bet: h.bet, back: r.back };
      });
      const ins = settleInsurance(s.insurance, dc);
      back += ins; staked += s.insurance;
      if (p && p.status === STATUS.PLAYING) p.balance += back;
      const row = { playerId: s.id, seat: s.seat, back, net: back - staked, staked, results, insurance: s.insurance ? { amount: s.insurance, back: ins } : null };
      paid.push(row);
      e._emit({ type: 'house_payout', game: 'blackjack', ...row });
      e._markDirty();
      await e._wait(380, token);
    }
    for (const p of e.alive()) p.roundsSurvived = this.handNo;
    e._markDirty();
    const big = paid.filter((x) => x.net > 0).sort((a, b) => b.net - a.net)[0];
    if (big && big.net >= this.minBet * 4) await e._sayWait('houseBigWin', { name: this._name(big.playerId), amount: money(big.net) }, big.seat, token);
    await e._wait(2400, token);
    // the cards go to the discard tray
    for (const s of this.seats.values()) for (const h of s.hands) this.discard.push(...h.cards);
    this.discard.push(...dc);
    this.seats.clear();
    this.dealer = null;
    this.bets.clear();
    this.phase = 'idle';
    e._emit({ type: 'clear', game: 'blackjack' });
    await e._wait(600, token);
  }

  // Walking out mid-hand: the hands are dead and the chips stay down.
  onWalkOut(p) {
    const s = this.seats.get(p.id);
    if (!s) return;
    for (const t of s.timers) this.e._clear(t);
    for (const h of s.hands) { if (!h.done) { h.done = true; h.status = 'stand'; } }
    s.insDecided = true;
    s.done = true;
    s.gone = true;
    this._checkInsurance();
    this._checkAllDone();
  }
  onDisconnect(id) {
    super.onDisconnect(id);
    const s = this.seats.get(id);
    if (!s) return;
    if (this.phase === 'insurance' && !s.insDecided) this.e._timer(() => this.actMove(id, 'insurance', { take: false }), 1200);
    if (this.phase === 'playing' && !s.done) {
      const turnId = s.turnId;
      this.e._timer(() => { if (s.turnId === turnId && !s.done) this.actMove(id, 'stand', { turn: turnId, auto: true }); }, 1500);
    }
  }

  // ---------------------------------------------------------------- what everyone sees
  // Every card on this table is dealt face up except the dealer's hole card,
  // which nobody (not even the client of the player hosting) is sent until
  // he turns it.
  snapshot() {
    const now = this.e.now();
    const d = this.dealer;
    let dealer = null;
    if (d) {
      const vis = d.revealed ? d.cards : d.cards.slice(0, 1);
      const v = handValue(vis);
      dealer = {
        cards: d.cards.map((c, i) => (i === 1 && !d.revealed ? { hidden: true } : { ...c })),
        total: vis.length ? v.total : null, soft: v.soft, revealed: d.revealed,
        bust: d.revealed && v.total > 21, blackjack: d.revealed && isBlackjack(d.cards),
      };
    }
    return {
      ...this.baseSnap(),
      phase: this.phase,
      deckLeft: this.deck.length,
      dealer,
      insurance: this.insurance ? { left: Math.max(0, this.insurance.deadline - now) } : null,
      bets: [...this.bets.keys()].map((id) => { const p = this.e.getPlayer(id); return p ? { playerId: id, seat: p.seat, ...this._betSnap(id) } : null; }).filter(Boolean),
      seats: [...this.seats.values()].map((s) => {
        const p = this.e.getPlayer(s.id);
        return {
          playerId: s.id, seat: s.seat, active: s.active, done: s.done, gone: !!s.gone,
          insurance: s.insurance, insDecided: s.insDecided,
          turnId: this.phase === 'playing' && !s.done ? s.turnId : null,
          left: this.phase === 'playing' && !s.done ? Math.max(0, s.deadline - now) : null,
          legal: this.phase === 'playing' && !s.done ? legalMoves(s, s.active, p ? p.balance : 0) : null,
          hands: s.hands.map((h) => {
            const v = handValue(h.cards);
            return { cards: h.cards.map((c) => ({ ...c })), bet: h.bet, doubled: h.doubled, split: h.split, done: h.done, status: h.status, result: h.result, back: h.back, total: v.total, soft: v.soft };
          }),
        };
      }),
    };
  }
}

export { isBust };
