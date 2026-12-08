// HouseNight: what the house-banked games (baccarat, blackjack) share. The
// players do not play each other here: each bets against the house. A night
// is a fixed number of hands, the table minimum climbing as it goes; anyone
// whose money runs out is settled by the dealer's revolver; whoever is still
// alive when the last hand is paid walks out with everything in front of them.
//
// Every hand opens with a betting window on a clock everyone sees. Bets go
// down as chips the moment they are placed (so the others see them), can be
// changed until you confirm, and when the clock runs out the house puts the
// minimum down for anyone who has not: at this table nobody sits a hand out.
//
// Like HoldemNight this runs inside TableEngine and only talks through it
// (e._emit, e._say, e._wait...). Subclasses implement playHand(token) and
// their own moves in actMove(); bets are kept here.
import { ABORT } from '../abort.js';
import { STATUS } from '../constants.js';

export const HOUSE = Object.freeze({
  HANDS: 10,                // hands in a night
  BET_MS: 15000,            // the betting window
  BOT_BET_MIN: 1500, BOT_BET_MAX: 6500,
  DROPPED_MS: 1500,         // a dropped player is played for, shortly
});

// The table minimum: it climbs as the night goes on.
const MINIMUMS = [25, 25, 25, 50, 50, 50, 100, 100, 200, 250];
export const minBetFor = (handNo) => MINIMUMS[Math.max(0, Math.min(MINIMUMS.length - 1, handNo - 1))];

export const money = (n) => '$' + Math.round(n).toLocaleString('en-US');

export class HouseNight {
  constructor(engine) {
    this.e = engine;
    this.handNo = 0;
    this.hands = HOUSE.HANDS;
    this.minBet = minBetFor(1);
    this.carry = 0;          // (poker's dead money; nothing carries in a house game)
    this.window = null;      // the betting window: { deadline, kind }
    this.bets = new Map();   // playerId -> { ...amounts, confirmed, forced }
    this._windowWaiter = null;
    this.result = null;
  }

  // ---------------------------------------------------------------- night
  async run(token) {
    const e = this.e;
    while (this.handNo < this.hands && e.alive().length > 0) {
      this.handNo++;
      this.result = null;      // last hand's verdict goes with it
      this.minBet = minBetFor(this.handNo);
      e.round = this.handNo;
      e.ante = this.minBet;
      e._markDirty();
      await this.playHand(token);
      await e._eliminateBroke(token);
    }
    this._clearTable();
  }
  _clearTable() { this.window = null; this.bets.clear(); }

  _name(id) { const p = this.e.getPlayer(id); return p ? p.username : 'Someone'; }
  _check(token) { if (this.e.destroyed || token !== this.e.runToken) throw ABORT; }
  // the players dealt into this hand: alive, with money on the table
  inHand() { return this.e.alive().filter((p) => this.bets.has(p.id) && this.betTotal(p.id) > 0).sort((a, b) => a.seat - b.seat); }

  // ---------------------------------------------------------------- bets
  betTotal(id) { const b = this.bets.get(id); return b ? this.betKeys().reduce((m, k) => m + (b[k] || 0), 0) : 0; }
  // (subclasses) the amounts a bet is made of, e.g. ['amount'] or ['player','banker','tie']
  betKeys() { return ['amount']; }
  // (subclasses) clean a requested bet into whole-dollar amounts per key
  cleanBet(raw) {
    const out = {};
    for (const k of this.betKeys()) { const v = Math.floor(Number(raw && raw[k])); out[k] = Number.isFinite(v) && v > 0 ? v : 0; }
    return out;
  }

  // Place or change a bet while the window is open. Chips come off the stack
  // as they go down; a change gives the old bet back first.
  placeBet(id, raw, confirm) {
    const e = this.e, p = e.getPlayer(id);
    if (!this.window) return { error: 'Bets are closed.' };
    if (!p || p.status !== STATUS.PLAYING || p.seat == null) return { error: null };
    const cur = this.bets.get(id);
    if (cur && cur.confirmed) return { error: 'Your bet is down.' };
    const want = this.cleanBet(raw);
    const total = this.betKeys().reduce((m, k) => m + want[k], 0);
    const had = cur ? this.betTotal(id) : 0;
    const purse = p.balance + had;
    if (total > purse) return { error: 'You do not have that much.' };
    const floor = Math.min(this.minBet, purse);
    if (confirm && total < floor) return { error: `The table minimum is ${money(this.minBet)}.` };
    const extra = this.validateBet ? this.validateBet(want, total) : null;
    if (extra) return extra;
    p.balance = purse - total;
    this.bets.set(id, { ...want, confirmed: !!confirm && total > 0, forced: false });
    e._emit({ type: 'house_bet', game: this.kind, playerId: id, seat: p.seat, bet: { ...want }, total, confirmed: !!confirm && total > 0 });
    if (confirm) this._checkWindow();
    return { ok: true };
  }

  // The betting window: open, the house players think and put their chips
  // down, closed early once everyone has confirmed; then the house bets the
  // minimum for anyone who has not (its choice: subclasses' forcedBet()).
  async bettingWindow(token) {
    const e = this.e, ms = HOUSE.BET_MS;
    this.bets.clear();
    const deadline = e.now() + ms;
    this.window = { deadline };
    e.awaiting = { action: 'bet', deadline };
    e._emit({ type: 'awaiting', action: 'bet', deadline, left: ms, game: this.kind, minBet: this.minBet, handNo: this.handNo });
    for (const p of e.alive()) {
      if (p.isBot) e._timer(() => this._botBet(p.id), HOUSE.BOT_BET_MIN + e.rng.next() * (HOUSE.BOT_BET_MAX - HOUSE.BOT_BET_MIN));
    }
    await new Promise((resolve) => {
      const th = e._timer(() => resolve(true), ms);
      this._windowWaiter = () => { e._clear(th); resolve(false); };
      this._checkWindow();
    });
    this._windowWaiter = null;
    this._check(token);
    this.window = null;
    e.awaiting = null;
    e._emit({ type: 'awaiting', action: null });
    // whoever did not bet: the house bets for them (and takes the chips)
    const forced = [];
    for (const p of e.alive()) {
      const cur = this.bets.get(p.id);
      const total = cur ? this.betTotal(p.id) : 0;
      const purse = p.balance + total;
      const floor = Math.min(this.minBet, purse);
      if (floor <= 0) continue;
      if (total >= floor) { cur.confirmed = true; continue; }
      p.balance = purse;
      const bet = this.forcedBet(p, floor, cur);
      p.balance -= this.betKeys().reduce((m, k) => m + (bet[k] || 0), 0);
      this.bets.set(p.id, { ...bet, confirmed: true, forced: true });
      e._emit({ type: 'house_bet', game: this.kind, playerId: p.id, seat: p.seat, bet: { ...bet }, total: floor, confirmed: true, forced: true });
      forced.push(p);
    }
    e._markDirty();
    if (forced.length) await e._sayWait('houseForced', { name: forced.length === 1 ? forced[0].username : 'the slow ones', amount: money(this.minBet) }, forced.length === 1 ? forced[0].seat : null, token);
    e._emit({ type: 'bets_closed', game: this.kind, handNo: this.handNo });
  }
  _checkWindow() {
    if (!this.window || !this._windowWaiter) return;
    const e = this.e;
    const open = e.alive().filter((p) => {
      if (!p.isBot && !p.connected) return false;           // nobody waits on the gone
      const b = this.bets.get(p.id);
      return !(b && b.confirmed) && p.balance + this.betTotal(p.id) > 0;
    });
    if (!open.length) this._windowWaiter();
  }
  // (subclasses) what a house player bets
  _botBet(id) {
    const p = this.e.getPlayer(id);
    if (!this.window || !p || p.status !== STATUS.PLAYING) return;
    const purse = p.balance;
    const r = this.e.rng.next();
    let amount = r < 0.45 ? this.minBet : r < 0.75 ? this.minBet * 2 : r < 0.92 ? Math.max(this.minBet, Math.round(purse * 0.15 / 5) * 5) : Math.max(this.minBet, Math.round(purse * 0.4 / 5) * 5);
    amount = Math.max(Math.min(this.minBet, purse), Math.min(purse, amount));
    this.placeBet(id, this.botBet(p, amount), true);
  }

  // ---------------------------------------------------------------- intents
  act(id, a = {}) {
    const move = String(a.move || '');
    if (move === 'bet') return this.placeBet(id, a.bet || { amount: a.amount }, !!a.confirm);
    if (move === 'confirm') {
      const b = this.bets.get(id);
      if (!this.window || !b) return { error: null };
      return this.placeBet(id, b, true);
    }
    return this.actMove ? this.actMove(id, move, a) : { error: 'Unknown move.' };
  }
  ready() { return { error: null }; }
  peek() { return { error: null }; }
  privateFor() { return null; }

  // ---------------------------------------------------------------- comings and goings
  onDisconnect() { this._checkWindow(); }
  onReconnect() { this.e._markDirty(); }
  // Someone walks out mid-night: whatever they had down stays with the house.
  onRemove(p) {
    if (this.window) {
      const b = this.bets.get(p.id);
      if (b && !b.confirmed) { p.balance += this.betTotal(p.id); this.bets.delete(p.id); }
    }
    if (this.onWalkOut) this.onWalkOut(p);
    p.balance = 0;
    this._checkWindow();
    this.e._markDirty();
  }

  _betSnap(id) {
    const b = this.bets.get(id);
    if (!b) return null;
    const out = { confirmed: !!b.confirmed, forced: !!b.forced, total: this.betTotal(id) };
    for (const k of this.betKeys()) out[k] = b[k] || 0;
    return out;
  }
  baseSnap() {
    const now = this.e.now();
    return {
      kind: this.kind,
      handNo: this.handNo,
      hands: this.hands,
      minBet: this.minBet,
      nextMin: this.handNo < this.hands ? minBetFor(this.handNo + 1) : null,
      betting: this.window ? { left: Math.max(0, this.window.deadline - now) } : null,
      result: this.result,
    };
  }
}
