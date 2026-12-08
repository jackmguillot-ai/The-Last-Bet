// BaccaratNight: a night of baccarat (punto banco) against the house.
// The rules are baccarat.js's; this is the table around them: the shoe, the
// betting window, the four cards slid out face down, each one squeezed up
// slowly by the dealer, the third cards the tableau calls for, the verdict,
// the payouts and the commission, hand after hand.
import { HouseNight, money } from './houseNight.js';
import { BACCARAT, freshShoe, playCoup, handTotal, isNatural, settleBets } from './baccarat.js';

export const BACCARAT_TIMING = {
  DEAL_MS: 2600,          // four cards slid out, face down
  SQUEEZE: [1.7, 2.3],    // seconds the dealer takes to turn a card (first, second)
  SQUEEZE_THIRD: 3.0,     // the third card: slowest of all
  GAP_MS: 450,            // a breath after each card lands face up
};

const SIDE_NAME = { player: 'Player', banker: 'Banker', tie: 'Tie' };

export class BaccaratNight extends HouseNight {
  constructor(engine) {
    super(engine);
    this.kind = 'baccarat';
    this.shoe = [];
    this.coup = null;        // the cards (server only) and how many are out / face up
    this.phase = 'idle';
    this.history = [];       // the winners of past coups this night (the bead road)
  }

  betKeys() { return ['player', 'banker', 'tie']; }
  botBet(p, amount) {
    const r = this.e.rng.next();
    const bet = { player: 0, banker: 0, tie: 0 };
    bet[r < 0.5 ? 'banker' : r < 0.94 ? 'player' : 'tie'] = amount;
    // now and then a little on the tie as well, for luck
    if (r > 0.75 && bet.tie === 0 && p.balance - amount >= this.minBet) bet.tie = Math.min(this.minBet, p.balance - amount);
    return bet;
  }
  // the house's choice for anyone who did not bet: their own spot topped up,
  // or the Banker (the house's favourite)
  forcedBet(p, floor, cur) {
    const bet = { player: 0, banker: 0, tie: 0 };
    const spot = cur ? ['banker', 'player', 'tie'].find((k) => cur[k] > 0) : null;
    bet[spot || 'banker'] = floor;
    return bet;
  }

  _shuffle() {
    this.shoe = this.e.rng.shuffle(freshShoe());
    // the first card is turned and that many are burned, as it is done
    this.shoe.pop();
  }
  _draw() { if (!this.shoe.length) this._shuffle(); return this.shoe.pop(); }

  // ---------------------------------------------------------------- one coup
  async playHand(token) {
    const e = this.e, T = BACCARAT_TIMING;
    this.result = null;
    this.coup = null;
    this.phase = 'betting';
    if (this.shoe.length < BACCARAT.CUT) {
      this._shuffle();
      e._emit({ type: 'shuffle', game: 'baccarat', decks: BACCARAT.DECKS });
      if (this.handNo > 1) await e._sayWait('bacShoe', {}, null, token);
    }
    e._emit({ type: 'house_hand', game: 'baccarat', handNo: this.handNo, hands: this.hands, minBet: this.minBet });
    await e._sayWait(this.handNo === this.hands ? 'houseLastHand' : 'bacHand', { hand: this.handNo, amount: money(this.minBet) }, null, token);
    await this.bettingWindow(token);
    if (!this.inHand().length) { this.phase = 'idle'; return; }

    // the coup, decided now from the shoe (the cards come out one by one)
    const c = playCoup(() => this._draw());
    this.coup = { ...c, out: 0, up: new Set() };
    this.phase = 'dealing';
    e._say('bacDeal', {});
    this.coup.out = 4;
    e._emit({ type: 'bac_deal', order: c.order.slice(0, 4).map((o) => ({ side: o.side, index: o.index })) });
    await e._wait(T.DEAL_MS, token);

    // the Player's two, then the Banker's, turned slowly
    this.phase = 'reveal';
    for (const side of ['player', 'banker']) {
      for (let i = 0; i < 2; i++) await this._reveal(side, i, T.SQUEEZE[i], token);
      await e._sayWait('bacShows', { side: SIDE_NAME[side], total: handTotal(c[side].slice(0, 2)) }, null, token);
    }
    if (isNatural(c.player) || isNatural(c.banker)) {
      e._emit({ type: 'bac_natural', side: isNatural(c.player) && isNatural(c.banker) ? 'both' : isNatural(c.player) ? 'player' : 'banker' });
      await e._sayWait('bacNatural', { total: Math.max(handTotal(c.player), handTotal(c.banker)) }, null, token);
    }
    // the third cards the tableau calls for
    for (const o of c.order.slice(4)) {
      e._emit({ type: 'suspense', game: 'baccarat', side: o.side });
      await e._sayWait(o.side === 'player' ? 'bacPlayerDraws' : 'bacBankerDraws', { total: handTotal(c[o.side].slice(0, 2)) }, null, token);
      this.coup.out++;
      e._emit({ type: 'bac_draw', side: o.side, index: o.index });
      await e._wait(1300, token);
      await this._reveal(o.side, o.index, T.SQUEEZE_THIRD, token);
    }

    // the verdict
    this.phase = 'result';
    const verdict = { winner: c.winner, playerTotal: c.playerTotal, bankerTotal: c.bankerTotal, natural: c.natural };
    this.history.push(c.winner);
    // the verdict shows at once; the payouts fill in as they are made
    const paid = [];
    this.result = { handNo: this.handNo, ...verdict, paid };
    e._markDirty();
    e._emit({ type: 'bac_result', ...verdict, handNo: this.handNo });
    await e._sayWait(c.winner === 'tie' ? 'bacTie' : c.winner === 'player' ? 'bacPlayerWins' : 'bacBankerWins',
      { total: c.winner === 'banker' ? c.bankerTotal : c.playerTotal, other: c.winner === 'banker' ? c.playerTotal : c.bankerTotal }, null, token);

    // the payouts: losing chips are raked in, winning ones paid beside them
    this.phase = 'payout';
    for (const p of this.inHand()) {
      const b = this.bets.get(p.id);
      const s = settleBets(b, c.winner);
      p.balance += s.back;
      paid.push({ playerId: p.id, seat: p.seat, back: s.back, net: s.net, lines: s.lines });
      e._emit({ type: 'house_payout', game: 'baccarat', playerId: p.id, seat: p.seat, back: s.back, net: s.net, staked: s.staked, lines: s.lines, results: [] });
      e._markDirty();
      await e._wait(320, token);
    }
    for (const p of e.alive()) p.roundsSurvived = this.handNo;
    e._markDirty();
    const big = paid.filter((x) => x.net > 0).sort((a, b) => b.net - a.net)[0];
    if (big && big.net >= this.minBet * 4) await e._sayWait('houseBigWin', { name: this._name(big.playerId), amount: money(big.net) }, big.seat, token);
    await e._wait(2200, token);
    this.coup = null;
    this.bets.clear();
    this.phase = 'idle';
    e._emit({ type: 'clear', game: 'baccarat' });
    await e._wait(600, token);
  }

  // one card turned face up: the event carries the card and how long the
  // dealer takes to squeeze it (everyone sees it at the same moment)
  async _reveal(side, index, slow, token) {
    const e = this.e, c = this.coup;
    const card = c[side][index];
    c.up.add(side + index);
    const shown = c[side].filter((_, i) => c.up.has(side + i));
    e._emit({ type: 'bac_reveal', side, index, card: { ...card }, slow, total: handTotal(shown) });
    await e._wait(slow * 1000 + BACCARAT_TIMING.GAP_MS, token);
  }

  onWalkOut() { /* their chips stay down; they are simply no longer here to be paid */ }

  // ---------------------------------------------------------------- what everyone sees
  snapshot() {
    const c = this.coup;
    const side = (s) => {
      if (!c) return { cards: [], total: null };
      const n = c.order.slice(0, c.out).filter((o) => o.side === s).length;
      const cards = c[s].slice(0, n).map((card, i) => (c.up.has(s + i) ? { ...card } : { hidden: true }));
      const shown = c[s].slice(0, n).filter((_, i) => c.up.has(s + i));
      return { cards, total: shown.length ? handTotal(shown) : null };
    };
    return {
      ...this.baseSnap(),
      phase: this.phase,
      shoeLeft: this.shoe.length,
      player: side('player'),
      banker: side('banker'),
      bets: this.e.alive().concat(this.e.players.filter((p) => p.status !== 'playing' && this.bets.has(p.id)))
        .filter((p) => this.bets.has(p.id)).map((p) => ({ playerId: p.id, seat: p.seat, ...this._betSnap(p.id) })),
      history: this.history.slice(-16),
      seats: [],
    };
  }
}
