// ShellsNight: a night of THE SHELLS against the house (rules in shells.js).
// Ten hands, the minimum climbing, everyone against the dealer. Each hand:
//   show     he takes the glass eye from the skull bowl, holds it up for the
//            table, and puts it down under one of the three cups
//   shuffle  his hands move the cups (every move sent to every screen)
//   betting  money in front of the cup you think hides it (HouseNight's
//            window: the house bets for anyone who does not)
//   reveal   the cups come up one at a time, the most-backed first; a palmed
//            eye is loaded under the cup with the least money on it
//   payout   two to one for the eye, the rest raked in
//   return   the eye goes back in the bowl
// Runs inside TableEngine and only talks through it, like BaccaratNight.
import { HouseNight, money } from './houseNight.js';
import { SHELLS, planShuffle, shuffleLength, loadTarget, liftOrder, settleShell, betCup, betAmount, BET_KEYS, CUP_NAME, difficulty, maxBetFor } from './shells.js';

export class ShellsNight extends HouseNight {
  constructor(engine) {
    super(engine);
    this.kind = 'shells';
    this.hands = SHELLS.HANDS;
    this.phase = 'idle';
    this.start = null;        // where the eye went down (shown to all)
    this.plan = null;         // this hand's shuffle (moves are public; tracked/palmed are the authority's)
    this.shuffle = null;      // { moves, at }: when the first move starts (engine clock)
    this.reveal = null;       // { order, lifted: [pos], eyeAt, palmed, load }
    this.history = [];        // { eyeAt, palmed } for past hands tonight
    this.gone = new Map();    // walk-outs with chips still down: id -> { seat, username }
  }

  betKeys() { return BET_KEYS; }
  // money goes in front of one cup only, and no more than the table limit
  get maxBet() { return maxBetFor(this.minBet); }
  validateBet(want, total) {
    if (BET_KEYS.filter((k) => want[k] > 0).length > 1) return { error: 'One cup. Choose.' };
    if (total > this.maxBet) return { error: `The table limit is ${money(this.maxBet)}.` };
    return null;
  }
  // the money in front of each cup (a walk-out's chips included: they stay down)
  onCup() {
    const m = [0, 0, 0];
    for (const b of this.bets.values()) {
      const c = betCup(b);
      if (c != null) m[c] += betAmount(b);
    }
    return m;
  }

  // HOUSE players watch the cups too: the better the hand is followed (early,
  // slow hands) the likelier they are to point at the right one; now and
  // then one of them sees the palm and goes elsewhere.
  botBet(p, amount) {
    const rng = this.e.rng, D = difficulty(this.handNo);
    const plan = this.plan;
    // how well a house player follows this hand: 0.9 on the first, about a third on the last
    const acc = Math.min(0.9, Math.max(0.34, 1.2 - D.moves * 0.05 - (0.8 - D.moveS) * 0.5));
    let cup;
    if (plan && plan.palmed && rng.next() < 0.2 + (0.8 - D.moveS) * 0.4) cup = [0, 1, 2].filter((i) => i !== plan.tracked)[Math.floor(rng.next() * 2)];
    else if (plan && rng.next() < acc) cup = plan.tracked;
    else cup = Math.floor(rng.next() * 3);
    const bet = { c0: 0, c1: 0, c2: 0 };
    bet[BET_KEYS[cup]] = Math.max(Math.min(this.minBet, p.balance), Math.min(amount, this.maxBet));
    return bet;
  }
  // nobody sits a hand out: the house bets for you, where you had chips, or
  // (it knows where the eye is) somewhere else
  forcedBet(p, floor, cur) {
    const bet = { c0: 0, c1: 0, c2: 0 };
    let cup = betCup(cur);
    if (cup == null) {
      const plan = this.plan;
      const opts = plan && !plan.palmed ? [0, 1, 2].filter((i) => i !== plan.tracked) : [0, 1, 2];
      cup = opts[Math.floor(this.e.rng.next() * opts.length)];
    }
    bet[BET_KEYS[cup]] = floor;
    return bet;
  }

  // ---------------------------------------------------------------- one hand
  async playHand(token) {
    const e = this.e, rng = e.rng;
    this.result = null;
    this.reveal = null;
    this.shuffle = null;
    this.plan = null;
    this.start = null;
    this.phase = 'idle';
    e._emit({ type: 'house_hand', game: 'shells', handNo: this.handNo, hands: this.hands, minBet: this.minBet });
    e._markDirty();
    await e._sayWait(this.handNo === this.hands ? 'houseLastHand' : 'shHand', { hand: this.handNo, amount: money(this.minBet) }, null, token);

    // the eye: out of the bowl, up for everyone to see, down under a cup
    const start = Math.floor(rng.next() * 3);
    this.start = start;
    this.phase = 'show';
    this.showAt = e.now();
    e._emit({ type: 'sh_show', start, ms: SHELLS.SHOW_MS });
    e._markDirty();
    e._say('shShow', { cup: CUP_NAME[start] });
    await e._wait(SHELLS.SHOW_MS, token);

    // the shuffle: every move goes to every screen, played the same everywhere
    const plan = planShuffle(rng, this.handNo, start);
    this.plan = plan;
    const len = shuffleLength(plan.moves);
    this.phase = 'shuffle';
    this.shuffle = { moves: plan.moves, at: e.now() + SHELLS.LEAD_MS, len };
    e._emit({ type: 'sh_shuffle', moves: plan.moves, lead: SHELLS.LEAD_MS, handNo: this.handNo });
    e._markDirty();
    e._say('shShuffle', {});
    // a margin after the last move, so the slowest screen has the cups still
    await e._wait(SHELLS.LEAD_MS + len * 1000 + 700, token);

    // the bets: money in front of a cup
    this.phase = 'betting';
    e._markDirty();
    await this.bettingWindow(token);
    if (!this.inHand().length) { await this._putAway(token, null); return; }
    await e._sayWait('shClosed', {}, null, token);

    // the reveal
    const onCup = this.onCup();
    const eyeAt = plan.palmed ? loadTarget(rng, onCup) : plan.tracked;
    const order = liftOrder(rng, onCup);
    this.phase = 'reveal';
    this.reveal = { order, lifted: [], eyeAt: null, palmed: false, load: null };
    e._markDirty();
    for (let n = 0; n < order.length; n++) {
      const pos = order[n];
      const eye = pos === eyeAt;
      e._emit({ type: 'sh_lift', pos, n, eye, load: eye && plan.palmed, ms: SHELLS.LIFT_MS });
      // the eye shows as the cup comes up
      await e._wait(SHELLS.LIFT_MS * 0.45, token);
      this.reveal.lifted.push(pos);
      if (eye) { this.reveal.eyeAt = eyeAt; this.reveal.palmed = plan.palmed; this.reveal.load = plan.palmed ? eyeAt : null; }
      e._markDirty();
      await e._wait(SHELLS.LIFT_MS * 0.55 + SHELLS.LIFT_GAP_MS, token);
    }

    // the verdict
    this.phase = 'result';
    const paid = [];
    this.result = { handNo: this.handNo, eyeAt, palmed: plan.palmed, tracked: plan.tracked, paid };
    this.history.push({ eyeAt, palmed: plan.palmed });
    e._emit({ type: 'sh_result', eyeAt, palmed: plan.palmed, handNo: this.handNo });
    e._markDirty();
    const winners = this.inHand().filter((p) => betCup(this.bets.get(p.id)) === eyeAt);
    const robbed = plan.palmed ? this.inHand().filter((p) => betCup(this.bets.get(p.id)) === plan.tracked) : [];
    if (robbed.length && !winners.length) await e._sayWait('shPalmed', { cup: CUP_NAME[eyeAt] }, robbed.length === 1 ? robbed[0].seat : null, token);
    else if (winners.length === 1) await e._sayWait('shFound', { name: winners[0].username, cup: CUP_NAME[eyeAt] }, winners[0].seat, token);
    else if (winners.length > 1) await e._sayWait('shFoundMany', { cup: CUP_NAME[eyeAt], count: winners.length }, null, token);
    else await e._sayWait('shNobody', { cup: CUP_NAME[eyeAt] }, null, token);

    // the payouts: losers' chips raked in, winners paid beside their bet
    this.phase = 'payout';
    for (const p of this.inHand()) {
      const b = this.bets.get(p.id);
      const s = settleShell(b, eyeAt);
      p.balance += s.back;
      const amt = betAmount(b);
      const lines = s.cup == null ? {} : { [BET_KEYS[s.cup]]: { res: s.res, bet: amt, ret: s.back } };
      paid.push({ playerId: p.id, seat: p.seat, back: s.back, net: s.net, cup: s.cup });
      e._emit({ type: 'house_payout', game: 'shells', playerId: p.id, seat: p.seat, back: s.back, net: s.net, staked: amt, lines, results: [] });
      e._markDirty();
      await e._wait(320, token);
    }
    // a walk-out's chips: raked in, win or lose (nobody is there to be paid)
    for (const [id, g] of this.gone) {
      const b = this.bets.get(id), amt = betAmount(b), c = betCup(b);
      if (!amt || c == null) continue;
      e._emit({ type: 'house_payout', game: 'shells', playerId: id, seat: g.seat, back: 0, net: -amt, staked: amt, gone: true, lines: { [BET_KEYS[c]]: { res: 'lose', bet: amt, ret: 0 } }, results: [] });
      await e._wait(200, token);
    }
    for (const p of e.alive()) p.roundsSurvived = this.handNo;
    e._markDirty();
    const big = paid.filter((x) => x.net > 0).sort((a, b) => b.net - a.net)[0];
    if (big && big.net >= this.minBet * 4) await e._sayWait('houseBigWin', { name: this._name(big.playerId), amount: money(big.net) }, big.seat, token);
    await e._wait(1200, token);
    await this._putAway(token, eyeAt);
  }

  // the cups down, the eye back in the bowl, the chips gone
  async _putAway(token, eyeAt) {
    const e = this.e;
    this.phase = 'return';
    e._emit({ type: 'sh_return', eyeAt, ms: SHELLS.RETURN_MS });
    e._markDirty();
    await e._wait(SHELLS.RETURN_MS, token);
    this.bets.clear();
    this.gone.clear();
    this.reveal = null;
    this.shuffle = null;
    this.plan = null;
    this.start = null;
    this.phase = 'idle';
    e._emit({ type: 'clear', game: 'shells' });
    e._markDirty();
    await e._wait(500, token);
  }

  // their chips stay in front of the cup; nobody is there to be paid
  onWalkOut(p) { if (this.bets.has(p.id)) this.gone.set(p.id, { seat: p.seat, username: p.username }); }

  // ---------------------------------------------------------------- what everyone sees
  // All of it is public: the moves were made in front of everyone. Where a
  // perfect watcher would point (plan.tracked) and whether he palmed it are
  // not sent until the cups come up (a palmed move is marked; you had to
  // see it).
  snapshot() {
    const now = this.e.now();
    const sh = this.shuffle;
    return {
      ...this.baseSnap(),
      maxBet: this.maxBet,
      phase: this.phase,
      start: this.phase === 'show' || this.phase === 'shuffle' ? this.start : null,
      show: this.phase === 'show' ? { elapsed: now - this.showAt } : null,
      shuffle: sh ? { moves: sh.moves, elapsed: now - sh.at, len: sh.len } : null,
      reveal: this.reveal ? { order: this.reveal.order.slice(), lifted: this.reveal.lifted.slice(), eyeAt: this.reveal.eyeAt, palmed: this.reveal.palmed } : null,
      onCup: this.phase === 'idle' ? [0, 0, 0] : this.onCup(),
      bets: [...this.bets.keys()].map((id) => {
        const p = this.e.getPlayer(id), g = this.gone.get(id);
        const seat = p ? p.seat : g ? g.seat : null;
        return { playerId: id, seat, gone: !p, ...this._betSnap(id), cup: betCup(this.bets.get(id)) };
      }).filter((b) => b.seat != null),
      history: this.history.slice(-12),
      pays: SHELLS.PAYS,
    };
  }
}
