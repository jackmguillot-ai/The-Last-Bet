// ChamberNight: a night of THE CHAMBER at the authoritative table.
// The rules are chamber.js's; this is the night around them: the money (the
// house's allowance first, then your own; only what you brought in is ever at
// risk), the loadings (three at most), every pull of the trigger (sealed bids
// under brass cups, the reveal, the aim, the bribes, the shot), lives,
// revivals, deaths and the bounty on them, THE DOOR before every reload, THE
// LAST BET and the pot shared among whoever is still breathing.
//
// Like the other nights it runs inside TableEngine and only talks through it
// (e._emit, e._say, e._wait...). The order of the rounds in the cylinder, a
// PEEK, a WHISPER and your own sealed bid are never in the public snapshot:
// snapshot(viewer) adds `mine` for that viewer alone (per-viewer transports),
// and privateFor(id) gives the same to transports that send it privately.
import { ABORT } from '../abort.js';
import { STATUS, TABLE } from '../constants.js';
import { makeId } from '../rng.js';
import {
  CHAMBER, CHAMBER_T, BRIBES, BRIBE_IDS, RESOLVE_ORDER, bribePrice, bribeRefusal, spend, chipsOf,
  survivorBank, bidRefusal, settleAuction, liveFor, loadCylinder, liveLeft, needsReload,
  publicOdds, selfPayout, sharePct, maxBringIn, leaveWith, splitPot, isFinalLoading,
} from './chamber.js';

export const money = (n) => '$' + Math.round(n).toLocaleString('en-US');
const WORDS = ['None', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'];
const word = (n) => WORDS[n] || String(n);
const lower = (n) => word(n).toLowerCase();

// how a house player thinks
const BOT = Object.freeze({ BID_MIN: 1600, BID_MAX: 7600, AIM_MIN: 1800, AIM_MAX: 4200, FIRE_AFTER: 900 });

export class ChamberNight {
  constructor(engine) {
    this.e = engine;
    this.kind = 'chamber';
    this.nid = makeId(engine.rng, 8);   // this night (private messages are matched to it)
    this.carry = 0;
    this.acct = new Map();     // playerId -> { allow, own, bring, lives, damage }
    this.phase = 'idle';       // loading | bidding | reveal | aim | shot | final | payout | idle
    this.loadingNo = 0;
    this.cyl = null;           // AUTHORITY ONLY: the chambers still to fire, in order
    this.loaded = { live: 0, empty: 0 };
    this.spent = [];           // rounds fired this loading, in order: true = live
    this.unknown = 0;          // rounds POCKETed this loading (nobody knows what)
    this.spinNo = 0;
    this.pullNo = 0;
    this.final = false;
    this.bids = new Map();     // playerId -> { amount, sealed }
    this.sold = Object.fromEntries(BRIBE_IDS.map((k) => [k, 0]));
    this.pending = [];         // before-the-shot bribes bought this pull: { kind, by }
    this.intel = new Map();    // playerId -> { peek: { live, pullNo, spinNo } | null, whisper: { [id]: amount } }
    this.holder = null;
    this.gunAt = null;           // whose chair the turntable points at (null: the dealer's)
    this.lifted = false;         // the gun is in the holder's hands
    this.exposed = null;
    this.target = null;
    this.committed = false;
    this.reveal = null;        // { bids, holderCut, exposedCut } after the cups lift
    this.last = null;          // the last trigger pull: { shooter, target, live, payout, self }
    this.deadline = 0;
    this._wakeFn = null;
    this._th = null;
    this.mopped = false;
    this.finalLoaded = false;  // THE LAST BET's cylinder is in: when it is spent, the night is over
    this.forceReload = false;  // two left mid-cylinder: what is left comes out for THE LAST BET
    this.doorChoice = null;    // THE DOOR: playerId -> 'out' | 'stay' (secret until it shuts)
    this.deaths = [];          // in the order they died (for the places)
    // the money: the allowance, and what each brought in of their own
    for (const p of engine.alive()) this._open(p);
  }

  _open(p) {
    const bring = Math.min(Math.max(0, Math.floor((p.bringIn || 0) / CHAMBER.BRING_STEP) * CHAMBER.BRING_STEP), maxBringIn(p.stake || 0));
    const a = { allow: CHAMBER.ALLOWANCE, own: bring, bring, lives: CHAMBER.LIVES, damage: 0, out: false };
    this.acct.set(p.id, a);
    p.balance = chipsOf(a);
    // what they kept back is theirs whatever happens tonight: that is what
    // they carry while they play (and what they leave with if they die)
    p.bank = leaveWith(p.stake, bring, 0, TABLE.STARTING_BALANCE);
  }
  _sync(p) { const a = this.acct.get(p.id); if (a) p.balance = chipsOf(a); }
  _name(id) { const p = this.e.getPlayer(id); return p ? p.username : 'Someone'; }
  _seat(id) { const p = this.e.getPlayer(id); return p ? p.seat : null; }
  _check(token) { if (this.e.destroyed || token !== this.e.runToken) throw ABORT; }
  alive() { return this.e.alive().sort((a, b) => a.seat - b.seat); }
  _isAlive(id) { const p = this.e.getPlayer(id); return !!p && p.status === STATUS.PLAYING; }

  // ---------------------------------------------------------------- waiting
  // Sleep until this.deadline (which may move) or until _wake().
  _sleep(token) {
    return new Promise((resolve, reject) => {
      this._wakeFn = () => { this._wakeFn = null; this.e._clear(this._th); this._th = null; if (this.e.destroyed || token !== this.e.runToken) reject(ABORT); else resolve(); };
      this._arm();
    });
  }
  _arm() {
    const e = this.e;
    e._clear(this._th); this._th = null;
    if (!this._wakeFn) return;
    this._th = e._timer(() => { this._th = null; if (this._wakeFn) this._wakeFn(); }, Math.max(0, this.deadline - e.now()));
  }
  _wake() { if (this._wakeFn) this._wakeFn(); }

  // ---------------------------------------------------------------- the night
  async run(token) {
    const e = this.e;
    while (this.alive().length > 1) {
      if (this.forceReload || needsReload(this.cyl)) {
        // THE LAST BET's cylinder is spent: the night is over
        if (this.finalLoaded) break;
        // before every reload, the door: anyone may take their money and go
        if (this.loadingNo > 0) {
          await this._door(token);
          if (this.alive().length < 2) break;
        }
        if (!this.final && isFinalLoading(this.loadingNo + 1, this.alive().length)) await this._lastBet(token);
        await this._load(token);
      }
      await this._pull(token);
      e.round = this.pullNo;
      for (const p of this.alive()) p.roundsSurvived = this.pullNo;
      // down to two mid-cylinder: what is left in there comes out; the door, then THE LAST BET
      if (!this.final && this.alive().length === 2 && this.aliveAtLoad > 2) this.forceReload = true;
    }
    await this._payout(token);
    this.phase = 'idle';
    e._markDirty();
  }

  // THE LAST BET: the last cylinder of the night (the third, or sooner when
  // two are left). The lights go down, a fresh loading follows.
  async _lastBet(token) {
    const e = this.e;
    this.final = true;
    this.phase = 'final';
    const al = this.alive();
    e._emit({ type: 'chamber_final', seats: al.map((p) => p.seat), players: al.map((p) => p.id) });
    await e._wait(1400, token);
    if (al.length === 2) await e._sayWait('chLastBet', { name: al[0].username, other: al[1].username }, null, token);
    else await e._sayWait('chLastCylinder', { n: word(al.length), lc: lower(al.length) }, null, token);
    await e._wait(Math.max(0, CHAMBER_T.FINAL_MS - 1400 - 2600), token);
  }

  // ---------------------------------------------------------------- THE DOOR
  // Before a reload: everyone still breathing chooses, at once and unseen,
  // to stay or to cash out. Those who go take their own money off the table
  // (what is left of their bring-in, and their winnings), give the allowance
  // back, and sit out the rest of the night alive. The pot stays for those
  // who stay.
  async _door(token) {
    const e = this.e;
    this.phase = 'door';
    this.doorChoice = new Map();
    this.deadline = e.now() + CHAMBER.DOOR_MS;
    const last = isFinalLoading(this.loadingNo + 1, this.alive().length);
    e.awaiting = { action: 'door', deadline: this.deadline };
    e._emit({ type: 'chamber_door', open: true, left: CHAMBER.DOOR_MS, last, pot: e.pot });
    e._emit({ type: 'awaiting', action: 'door', deadline: this.deadline, left: CHAMBER.DOOR_MS, game: 'chamber' });
    e._say(last ? 'chDoorLast' : 'chDoor', { pot: money(e.pot) });
    for (const p of this.alive()) if (p.isBot) e._timer(() => this._botDoor(p.id), 1800 + e.rng.next() * 5200);
    this._checkDoor();
    await this._sleep(token);
    this._check(token);
    e.awaiting = null;
    e._emit({ type: 'awaiting', action: null });
    const out = this.alive().filter((p) => this.doorChoice.get(p.id) === 'out');
    this.phase = 'cashout';
    e._emit({ type: 'chamber_door', open: false, out: out.map((p) => p.id) });
    e._markDirty();
    if (!out.length) await e._sayWait('chDoorShut', {}, null, token);
    for (const p of out) await this._cashOut(p, token);
    this.doorChoice = null;
    this.phase = 'idle';
    e._markDirty();
  }
  _checkDoor() {
    if (this.phase !== 'door' || !this._wakeFn) return;
    const open = this.alive().filter((p) => (p.isBot || p.connected) && !this.doorChoice.has(p.id));
    if (!open.length) this._wake();
  }
  door(id, choice) {
    const e = this.e, p = e.getPlayer(id);
    if (this.phase !== 'door') return { error: 'The door is shut.' };
    if (!p || p.status !== STATUS.PLAYING) return { error: null };
    if (choice !== 'out' && choice !== 'stay') return { error: 'Out, or stay.' };
    const first = !this.doorChoice.has(id);
    this.doorChoice.set(id, choice);
    // everyone sees that they have chosen, never what
    if (first) e._emit({ type: 'chamber_door_choice', playerId: id, seat: p.seat });
    this._private(id);
    e._markDirty();
    this._checkDoor();
    return { ok: true };
  }
  async _cashOut(p, token) {
    const e = this.e, a = this.acct.get(p.id);
    const amount = a.own;
    a.allow = 0;
    a.out = true;
    p.balance = amount;
    p.status = STATUS.WINNER;           // out of the night, alive
    p.bank = leaveWith(p.stake, a.bring, amount, TABLE.STARTING_BALANCE);
    if (this.target === p.id) this.target = null;
    e._emit({ type: 'chamber_cashout', playerId: p.id, seat: p.seat, amount, net: amount - a.bring, bank: p.bank });
    e._markDirty();
    const d = e._say(amount > a.bring ? 'chCashOut' : 'chCashOutPoor', { name: p.username, amount: money(amount) }, p.seat);
    await e._wait(Math.max(CHAMBER_T.CASHOUT_MS, d), token);
  }

  // ---------------------------------------------------------------- the loading
  async _load(token) {
    const e = this.e, T = CHAMBER_T;
    if (this.loadingNo > 0 && this.cyl) {
      e._emit({ type: 'chamber_unload', left: this.cyl.length });
      await e._sayWait(this.cyl.length ? 'chReload' : 'chReloadEmpty', {}, null, token);
    }
    this.loadingNo++;
    this.forceReload = false;
    this.finalLoaded = this.final;
    this.aliveAtLoad = this.alive().length;
    const live = this.final ? Math.max(2, liveFor(this.loadingNo, e.rng.next())) : liveFor(this.loadingNo, e.rng.next());
    this.cyl = loadCylinder(live, (a) => e.rng.shuffle(a));
    this.loaded = { live, empty: CHAMBER.CHAMBERS - live };
    this.spent = [];
    this.unknown = 0;
    this.spinNo++;
    this.phase = 'loading';
    // laid out in a row (live first: the order he loads them in is not the
    // order they end up in; the spin sees to that)
    e._emit({ type: 'chamber_load', loadingNo: this.loadingNo, live, empty: CHAMBER.CHAMBERS - live, step: 'lay' });
    await e._wait(T.LAY_MS, token);
    await e._sayWait('chCount', { live: word(live), empty: word(CHAMBER.CHAMBERS - live), lc: lower(live), ec: lower(CHAMBER.CHAMBERS - live) }, null, token);
    e._emit({ type: 'chamber_load', loadingNo: this.loadingNo, step: 'load' });
    await e._wait(T.LOAD_EACH_MS * CHAMBER.CHAMBERS, token);
    e._emit({ type: 'chamber_load', loadingNo: this.loadingNo, step: 'spin' });
    await e._wait(T.SPIN_MS, token);
    e._emit({ type: 'chamber_load', loadingNo: this.loadingNo, step: 'snap' });
    await e._wait(T.SNAP_MS, token);
    e._emit({ type: 'chamber_load', loadingNo: this.loadingNo, step: 'set' });
    await e._wait(T.SET_MS, token);
    this.phase = 'idle';
    e._markDirty();
  }

  // ---------------------------------------------------------------- one pull
  async _pull(token) {
    const e = this.e, T = CHAMBER_T;
    this.pullNo++;
    this.bids.clear();
    this.pending = [];
    this.holder = this.exposed = this.target = null;
    this.committed = false;
    this.committing = false;
    this.reveal = null;
    for (const v of this.intel.values()) { v.peek = null; v.whisper = {}; }

    // 1. sealed bids
    this.phase = 'bidding';
    this.deadline = e.now() + CHAMBER.BID_MS;
    e.awaiting = { action: 'bid', deadline: this.deadline };
    e._emit({ type: 'chamber_bids_open', pullNo: this.pullNo, left: CHAMBER.BID_MS });
    e._emit({ type: 'awaiting', action: 'bid', deadline: this.deadline, left: CHAMBER.BID_MS, game: 'chamber' });
    e._say(this.pullNo === 1 ? 'chFirstBids' : 'chBids', {});
    for (const p of this.alive()) if (p.isBot) e._timer(() => this._botBid(p.id), BOT.BID_MIN + e.rng.next() * (BOT.BID_MAX - BOT.BID_MIN));
    this._checkSealed();
    await this._sleep(token);
    this._check(token);
    e.awaiting = null;
    e._emit({ type: 'awaiting', action: null });
    if (this.alive().length < 2) { this.phase = 'idle'; return; }

    // 2. the reveal: every cup lifts at once, every bid goes in the pot
    this.phase = 'reveal';
    const bids = [];
    for (const p of this.alive()) {
      const a = this.acct.get(p.id), b = this.bids.get(p.id);
      const amount = b ? Math.min(b.amount, chipsOf(a)) : 0;
      spend(a, amount);
      this._sync(p);
      e.pot += amount;
      bids.push({ id: p.id, seat: p.seat, amount });
    }
    const s = settleAuction(bids, (arr) => e.rng.shuffle(arr));
    this.holder = s.holder;
    this.exposed = s.exposed;
    this.reveal = { bids: bids.map((b) => ({ playerId: b.id, seat: b.seat, amount: b.amount })), holderCut: s.holderCut, exposedCut: s.exposedCut };
    e._emit({ type: 'chamber_reveal', bids: this.reveal.bids, pot: e.pot, holder: s.holder, exposed: s.exposed });
    await e._wait(T.REVEAL_MS, token);
    const top = bids.find((b) => b.id === s.holder);
    if (s.holderCut) {
      e._emit({ type: 'chamber_cut', kind: 'high', cuts: s.holderCut.map((c) => ({ playerId: c.id, seat: this._seat(c.id), card: c.card })), chosen: s.holder });
      await e._sayWait('chTieHigh', { amount: money(top.amount) }, null, token);
      await e._wait(Math.max(0, T.CUT_MS - 2000), token);
    }
    await e._sayWait(top.amount > 0 ? 'chHolder' : 'chHolderFree', { name: this._name(s.holder), amount: money(top.amount) }, this._seat(s.holder), token);
    if (s.exposedCut) {
      e._emit({ type: 'chamber_cut', kind: 'low', cuts: s.exposedCut.map((c) => ({ playerId: c.id, seat: this._seat(c.id), card: c.card })), chosen: s.exposed });
      await e._sayWait('chTieLow', {}, null, token);
      await e._wait(Math.max(0, T.CUT_MS - 2000), token);
    }
    // the exposed is named while the turntable brings the gun round
    if (s.exposed) e._emit({ type: 'chamber_exposed', playerId: s.exposed, seat: this._seat(s.exposed) });
    const named = s.exposed ? e._say('chExposed', { name: this._name(s.exposed) }, this._seat(s.exposed)) : 0;

    // 3. the aim
    this.phase = 'aim';
    this.gunAt = s.holder; this.lifted = false;
    e._emit({ type: 'chamber_turn', playerId: s.holder, seat: this._seat(s.holder) });
    await e._wait(Math.max(T.TURN_MS, named - T.LIFT_MS + 400), token);
    this.lifted = true;
    e._emit({ type: 'chamber_lift', playerId: s.holder, seat: this._seat(s.holder) });
    await e._wait(T.LIFT_MS, token);
    this.deadline = e.now() + CHAMBER.AIM_MS;
    e.awaiting = { action: 'aim', deadline: this.deadline };
    e._emit({ type: 'awaiting', action: 'aim', deadline: this.deadline, left: CHAMBER.AIM_MS, game: 'chamber', playerId: s.holder });
    e._say('chAim', { name: this._name(s.holder) }, this._seat(s.holder));
    for (const p of this.alive()) if (p.isBot) e._timer(() => this._botAim(p.id), BOT.AIM_MIN + e.rng.next() * (BOT.AIM_MAX - BOT.AIM_MIN));
    // a holder who is not here cannot aim: the clock runs out on them
    await this._sleep(token);
    this._check(token);
    e.awaiting = null;
    e._emit({ type: 'awaiting', action: null });
    this.committed = true;

    // the holder is gone (walked out, or forfeited): the gun goes back
    if (!this._isAlive(s.holder) || this.alive().length < 2) {
      this._refundPending();
      e._emit({ type: 'chamber_void', reason: 'holder' });
      await e._sayWait('chVoid', {}, null, token);
      await this._putBack(token);
      return;
    }
    if (!this.target || !this._isAlive(this.target)) {
      this.target = this.exposed && this._isAlive(this.exposed) ? this.exposed : this.alive().find((p) => p.id !== s.holder).id;
      e._emit({ type: 'chamber_aim', playerId: s.holder, target: this.target, self: false, auto: true });
      await e._sayWait('chAimTimeout', { name: this._name(s.holder), target: this._name(this.target) }, this._seat(this.target), token);
    }

    // 4. the bribes take effect, in their order
    this.phase = 'shot';
    let shots = 1;
    // POCKET and RESPIN are the dealer's own hands in the cylinder: the
    // holder lays the gun down, the turntable brings it home to him, and when
    // he is done it goes back round and is taken up again
    const home = this.pending.some((b) => b.kind === 'pocket' || b.kind === 'respin');
    if (home) {
      this.gunAt = null; this.lifted = false;
      e._emit({ type: 'chamber_return', playerId: s.holder, seat: this._seat(s.holder) });
      await e._wait(CHAMBER_T.PUT_MS + CHAMBER_T.TURN_MS, token);
    }
    for (const kind of RESOLVE_ORDER) {
      if (home && kind === 'veto') await this._backToHolder(token);
      const buys = this.pending.filter((b) => b.kind === kind);
      if (!buys.length) continue;
      const names = buys.map((b) => this._name(b.by)).join(' and ');
      if (kind === 'pocket') {
        for (const b of buys) {
          if (this.cyl.length <= 1) { this._refund(b); continue; }
          const i = Math.floor(e.rng.next() * this.cyl.length);
          this.cyl.splice(i, 1);
          this.unknown++;
          e._emit({ type: 'chamber_bribe', kind, playerId: b.by, seat: this._seat(b.by), unknown: this.unknown });
          await e._wait(900, token);
          const d = e._say('chPocket', { name: this._name(b.by) }, this._seat(b.by));
          await e._wait(Math.max(CHAMBER_T.POCKET_MS - 900, d), token);
        }
      } else if (kind === 'respin') {
        this.cyl = e.rng.shuffle(this.cyl);
        this.spinNo++;
        for (const v of this.intel.values()) v.peek = null;
        e._emit({ type: 'chamber_bribe', kind, playerIds: buys.map((b) => b.by), seats: buys.map((b) => this._seat(b.by)) });
        const d = e._say('chRespin', { name: names }, null);
        await e._wait(Math.max(CHAMBER_T.RESPIN_MS, d), token);
      } else if (kind === 'veto') {
        const to = this.exposed && this._isAlive(this.exposed) ? this.exposed : this.target;
        this.target = to;
        e._emit({ type: 'chamber_bribe', kind, playerIds: buys.map((b) => b.by), seats: buys.map((b) => this._seat(b.by)), target: to, targetSeat: this._seat(to), holder: s.holder });
        await e._wait(CHAMBER_T.VETO_MS, token);
        await e._sayWait('chVeto', { name: names, target: this._name(to) }, this._seat(to), token);
      } else if (kind === 'second') {
        shots = 2;
        e._emit({ type: 'chamber_bribe', kind, playerId: s.holder, seat: this._seat(s.holder) });
        await e._wait(CHAMBER_T.SECOND_MS, token);
        await e._sayWait('chSecond', { name: this._name(s.holder) }, this._seat(s.holder), token);
      }
    }
    if (home && !this.pending.some((b) => b.kind === 'veto')) await this._backToHolder(token);
    this.pending = [];

    // 5. the trigger
    for (let i = 0; i < shots; i++) {
      if (!this.cyl.length || !this._isAlive(this.target) || !this._isAlive(s.holder)) break;
      await this._fire(s.holder, this.target, i, token);
    }
    await this._putBack(token);
  }

  // after the dealer's work at home: round to the holder, taken up, aimed again
  async _backToHolder(token) {
    const e = this.e, h = this.holder;
    if (!this._isAlive(h)) return;
    this.gunAt = h; this.lifted = false;
    e._emit({ type: 'chamber_turn', playerId: h, seat: this._seat(h), again: true });
    await e._wait(CHAMBER_T.TURN_MS, token);
    this.lifted = true;
    e._emit({ type: 'chamber_lift', playerId: h, seat: this._seat(h), again: true });
    await e._wait(CHAMBER_T.LIFT_MS, token);
    if (this.target) e._emit({ type: 'chamber_aim', playerId: h, target: this.target, seat: this._seat(this.target), self: this.target === h, again: true });
    await e._wait(500, token);
  }

  // the public count of what is left (a POCKETed round counts as unknown)
  counts() {
    const firedLive = this.spent.filter(Boolean).length;
    const live = this.loaded.live - firedLive;
    const empty = this.loaded.empty - (this.spent.length - firedLive);
    return { live, empty, unknown: this.unknown, left: live + empty - this.unknown };
  }

  async _fire(shooterId, targetId, pullIdx, token) {
    const e = this.e, T = CHAMBER_T;
    const self = shooterId === targetId;
    const c = this.counts();
    const p = publicOdds(c.live, c.empty);
    e._emit({ type: 'chamber_cock', playerId: shooterId, target: targetId, self, second: pullIdx > 0, odds: p });
    await e._wait(T.COCK_MS + T.HUSH_MS, token);
    const live = this.cyl.shift();
    this.spent.push(live);
    const victim = e.getPlayer(targetId);
    const a = this.acct.get(targetId);
    if (!live) {
      let payout = 0;
      if (self) {
        payout = Math.min(e.pot, selfPayout(e.pot, p));
        a.own += payout;
        e.pot -= payout;
        this._sync(victim);
      }
      this.last = { shooter: shooterId, target: targetId, live: false, payout, self, share: self ? sharePct(p) : 0 };
      e._emit({ type: 'chamber_shot', playerId: shooterId, target: targetId, seat: victim.seat, shooterSeat: this._seat(shooterId), live: false, self, payout, pot: e.pot });
      await e._wait(T.CLICK_MS - 900, token);
      // the line runs on while the gun goes back
      let d;
      if (self && payout > 0) d = e._say('chClickSelf', { name: victim.username, amount: money(payout) }, victim.seat);
      else if (self) d = e._say('chClickSelfNothing', { name: victim.username }, victim.seat);
      else d = e._say('chClick', { name: victim.username, shooter: this._name(shooterId) }, victim.seat);
      await e._wait(Math.max(900, d - T.PUT_MS), token);
      return;
    }
    a.lives -= 1;
    this.last = { shooter: shooterId, target: targetId, live: true, payout: 0, self, lives: a.lives };
    if (a.lives > 0) {
      a.damage = CHAMBER.LIVES - a.lives;
      e._emit({ type: 'chamber_shot', playerId: shooterId, target: targetId, seat: victim.seat, shooterSeat: this._seat(shooterId), live: true, self, lives: a.lives, damage: a.damage, pot: e.pot });
      await e._wait(T.HIT_MS, token);
      await e._sayWait('chHit', { name: victim.username }, victim.seat, token);
      e._emit({ type: 'chamber_revive', playerId: targetId, seat: victim.seat, lives: a.lives, damage: a.damage });
      await e._wait(T.REVIVE_MS, token);
      await e._sayWait(a.lives === 1 ? 'chReviveLast' : 'chRevive', { name: victim.username }, victim.seat, token);
      return;
    }
    // the third: the end of them. What they had of their own on the table is
    // the bounty: it goes to whoever shot them (to the pot, if they did it
    // themselves). What they kept back in their pocket stays theirs.
    a.damage = CHAMBER.LIVES;
    e._emit({ type: 'chamber_shot', playerId: shooterId, target: targetId, seat: victim.seat, shooterSeat: this._seat(shooterId), live: true, self, lives: 0, damage: a.damage, pot: e.pot });
    const bounty = this._kill(victim, { shooter: shooterId, self });
    await e._wait(T.HIT_MS + 1200, token);
    await e._sayWait(self ? 'chDeathSelf' : 'chDeath', { name: victim.username, shooter: this._name(shooterId) }, victim.seat, token);
    if (bounty > 0) {
      e._emit({ type: 'chamber_bounty', playerId: shooterId, seat: this._seat(shooterId), from: targetId, fromSeat: victim.seat, amount: bounty });
      const d = e._say('chBounty', { name: this._name(shooterId), dead: victim.username, amount: money(bounty) }, this._seat(shooterId));
      await e._wait(Math.max(CHAMBER_T.BOUNTY_MS, d), token);
    }
  }

  // Returns the bounty paid (0 if their money went in the pot instead).
  _kill(p, { shooter = null, self = false, forfeit = false } = {}) {
    const e = this.e, a = this.acct.get(p.id);
    const place = e.alive().length;
    let bounty = 0;
    if (a) {
      const sa = shooter && !self && !forfeit && this._isAlive(shooter) ? this.acct.get(shooter) : null;
      if (sa && a.own > 0) { bounty = a.own; sa.own += bounty; this._sync(e.getPlayer(shooter)); }
      else e.pot += a.own;
      a.own = 0; a.allow = 0; a.lives = 0;
      p.bank = leaveWith(p.stake, a.bring, 0, TABLE.STARTING_BALANCE);
    }
    p.balance = 0;
    p.status = STATUS.ELIMINATED;
    p.place = place;
    this.deaths.push(p.id);
    e._emit({ type: 'eliminated', playerId: p.id, seat: p.seat, username: p.username, place, game: 'chamber', shooter, self, forfeit, pot: e.pot, bounty });
    e._markDirty();
    return bounty;
  }

  async _putBack(token) {
    const e = this.e;
    e._emit({ type: 'chamber_put', playerId: this.holder, counts: this.counts() });
    this.lifted = false;
    await e._wait(CHAMBER_T.PUT_MS, token);
    this.gunAt = null;
    this.phase = 'idle';
    this.target = null;
    e._markDirty();
  }

  // The end of the night: one left takes the pot; more than one share it by
  // lives left; nobody left (they all went out the door) and the house keeps
  // it. Everyone still breathing walks out with their own money.
  async _payout(token) {
    const e = this.e;
    const al = this.alive();
    this.phase = 'payout';
    const pot = e.pot;
    if (al.length === 1) {
      const w = al[0], a = this.acct.get(w.id);
      a.own += pot;
      e.pot = 0;
      this._sync(w);
      e._emit({ type: 'chamber_cascade', playerId: w.id, seat: w.seat, amount: pot, shares: [{ playerId: w.id, seat: w.seat, amount: pot }] });
      await e._wait(CHAMBER_T.CASCADE_MS, token);
      if (pot > 0) await e._sayWait('chPaid', { name: w.username, amount: money(pot) }, w.seat, token);
    } else if (al.length > 1) {
      const split = splitPot(pot, al.map((p) => ({ id: p.id, lives: this.acct.get(p.id).lives })));
      const shares = split.map((x) => ({ playerId: x.id, seat: this._seat(x.id), amount: x.amount }));
      for (const x of split) { const a = this.acct.get(x.id); a.own += x.amount; this._sync(e.getPlayer(x.id)); }
      e.pot = 0;
      e._emit({ type: 'chamber_cascade', playerId: shares[0].playerId, seat: shares[0].seat, amount: pot, shares });
      await e._wait(CHAMBER_T.CASCADE_MS, token);
      if (pot > 0) await e._sayWait('chSplit', { n: word(al.length), lc: lower(al.length), amount: money(pot) }, null, token);
    } else if (pot > 0) {
      e.pot = 0;
      e._emit({ type: 'chamber_cascade', playerId: null, seat: null, amount: pot, shares: [], house: true });
      await e._wait(CHAMBER_T.CASCADE_MS, token);
      await e._sayWait('chHouseKeeps', { amount: money(pot) }, null, token);
    }
    for (const p of al) {
      const a = this.acct.get(p.id);
      a.allow = 0;
      p.balance = a.own;
      p.status = STATUS.WINNER;
      p.bank = leaveWith(p.stake, a.bring, a.own, TABLE.STARTING_BALANCE);
      p.wins += 1;
    }
    this._places();
    for (const p of al) {
      e._emit({ type: 'winner', playerId: p.id, seat: p.seat, username: p.username, amount: p.balance, bank: p.bank, survived: true, game: 'chamber' });
      await e._wait(500, token);
    }
    e._markDirty();
  }
  // places: whoever walked out alive (the door or the end), by what they
  // took; then the dead, the last to die first
  _places() {
    const e = this.e;
    const walked = e.players.filter((p) => this.acct.has(p.id) && p.status === STATUS.WINNER)
      .sort((x, y) => this.acct.get(y.id).own - this.acct.get(x.id).own || x.seat - y.seat);
    walked.forEach((p, i) => { p.place = i + 1; });
    this.deaths.map((id) => e.getPlayer(id)).filter(Boolean).reverse().forEach((p, i) => { p.place = walked.length + i + 1; });
  }

  // what someone walks out with (TableEngine asks): what they carried and
  // kept back, plus their own money now on the table
  bankFor(p) {
    const a = this.acct.get(p.id);
    return a ? leaveWith(p.stake, a.bring, a.own, TABLE.STARTING_BALANCE) : p.balance;
  }
  // what they have of their own on the table (the allowance is the house's)
  ownOf(id) { const a = this.acct.get(id); return a ? a.own : 0; }

  // ---------------------------------------------------------------- intents
  act(id, a = {}) {
    const move = String(a.move || '');
    if (move === 'bid') return this.placeBid(id, a.amount, !!a.seal);
    if (move === 'seal') { const b = this.bids.get(id); return this.placeBid(id, b ? b.amount : 0, true); }
    if (move === 'bribe') return this.buy(id, String(a.bribe || ''), a.target);
    if (move === 'aim') return this.aim(id, a.target);
    if (move === 'fire') return this.fire(id);
    if (move === 'door') return this.door(id, String(a.choice || ''));
    return { error: 'Unknown move.' };
  }

  placeBid(id, amount, seal) {
    const e = this.e, p = e.getPlayer(id);
    if (this.phase !== 'bidding') return { error: 'Bids are closed.' };
    if (!p || p.status !== STATUS.PLAYING) return { error: null };
    const cur = this.bids.get(id);
    if (cur && cur.sealed) return { error: 'Your cup is down.' };
    const n = Number(amount);
    const bad = bidRefusal(n, chipsOf(this.acct.get(id)));
    if (bad) return { error: bad };
    this.bids.set(id, { amount: n, sealed: !!seal });
    // everyone sees a cup go down (or settle), never what is under it
    e._emit({ type: 'chamber_bid', playerId: id, seat: p.seat, sealed: !!seal, chips: n > 0 });
    this._private(id);
    this._checkSealed();
    return { ok: true };
  }
  _checkSealed() {
    if (this.phase !== 'bidding' || !this._wakeFn) return;
    const open = this.alive().filter((p) => (p.isBot || p.connected) && !(this.bids.get(p.id) || {}).sealed);
    if (!open.length) this._wake();
  }

  buy(id, kind, target) {
    const e = this.e, p = e.getPlayer(id);
    if (!p || p.status !== STATUS.PLAYING) return { error: null };
    const b = BRIBES[kind];
    if (!b) return { error: 'The house does not sell that.' };
    const phase = this.phase === 'bidding' ? 'bid' : this.phase === 'aim' && !this.committed ? 'aim' : null;
    if (!phase) return { error: 'Not now.' };
    const acct = this.acct.get(id);
    const price = bribePrice(kind, this.sold[kind]);
    const held = phase === 'bid' ? ((this.bids.get(id) || {}).amount || 0) : 0;
    const bad = bribeRefusal(kind, { phase, isHolder: id === this.holder, price, chips: chipsOf(acct), held });
    if (bad) return { error: bad };
    const intel = this._intel(id);
    if (kind === 'peek' && intel.peek) return { error: 'You have already seen it.' };
    if (kind === 'whisper') {
      const t = e.getPlayer(target);
      if (!t || t.id === id || t.status !== STATUS.PLAYING) return { error: 'Whisper about whom?' };
      if (t.id in intel.whisper) return { error: 'You already know.' };
    }
    if (b.window === 'aim') {
      if (this.pending.some((x) => x.kind === kind && x.by === id)) return { error: 'The house has your money already.' };
      if (kind === 'pocket' && this.counts().left - this.pending.filter((x) => x.kind === 'pocket').length <= 1) return { error: 'There is only one round left to take.' };
    }
    spend(acct, price);
    this._sync(p);
    this.sold[kind]++;
    if (kind === 'peek') {
      intel.peek = { live: !!this.cyl[0], pullNo: this.pullNo, spinNo: this.spinNo };
      e._emit({ type: 'chamber_bribe', kind, playerId: id, seat: p.seat, price });
      e._say('chPeek', { name: p.username }, p.seat);
    } else if (kind === 'whisper') {
      const t = e.getPlayer(target);
      intel.whisper[t.id] = (this.bids.get(t.id) || {}).amount || 0;
      e._emit({ type: 'chamber_bribe', kind, playerId: id, seat: p.seat, price });
      e._say('chWhisper', { name: p.username }, p.seat);
    } else {
      // before the shot: paid now, seen when it takes effect
      this.pending.push({ kind, by: id, price });
      e._emit({ type: 'chamber_bribe_paid' });
      e._say('chBribeTaken', {});
    }
    this._private(id);
    e._markDirty();
    return { ok: true };
  }
  _refund(b) {
    const a = this.acct.get(b.by), p = this.e.getPlayer(b.by);
    if (a && p && p.status === STATUS.PLAYING) { a.own += b.price; this._sync(p); }
  }
  _refundPending() { for (const b of this.pending) this._refund(b); this.pending = []; }

  aim(id, target) {
    const e = this.e;
    if (this.phase !== 'aim' || this.committed) return { error: 'Not now.' };
    if (id !== this.holder) return { error: 'The gun is not yours.' };
    const t = e.getPlayer(target);
    if (!t || t.status !== STATUS.PLAYING) return { error: 'Aim at someone at this table.' };
    if (this.target === t.id) return { ok: true };
    this.target = t.id;
    e._emit({ type: 'chamber_aim', playerId: id, target: t.id, seat: t.seat, self: t.id === id });
    if (t.id === id) e._say('chAimSelf', { name: t.username }, t.seat);
    else e._say('chAimOther', { name: this._name(id), target: t.username }, t.seat);
    // a house player with a gun on them may answer it
    if (t.isBot && t.id !== id) e._timer(() => this._botAim(t.id), 500 + e.rng.next() * 900);
    return { ok: true };
  }
  // the holder commits: what is left of the window is the others' last chance
  fire(id) {
    const e = this.e;
    if (this.phase !== 'aim' || this.committed) return { error: 'Not now.' };
    if (id !== this.holder) return { error: 'The gun is not yours.' };
    if (!this.target) return { error: 'Aim first.' };
    const by = e.now() + CHAMBER.COMMIT_MS;
    if (by < this.deadline) { this.deadline = by; e.awaiting = { action: 'aim', deadline: by }; this._arm(); }
    this.committing = true;
    e._emit({ type: 'chamber_commit', playerId: id, target: this.target, left: Math.max(0, this.deadline - e.now()) });
    return { ok: true };
  }

  _intel(id) {
    if (!this.intel.has(id)) this.intel.set(id, { peek: null, whisper: {} });
    return this.intel.get(id);
  }
  // what only this player may see
  privateFor(id) {
    const p = this.e.getPlayer(id);
    if (!p) return null;
    const b = this.bids.get(id), intel = this.intel.get(id);
    return {
      chamber: {
        nid: this.nid,
        pullNo: this.pullNo,
        bid: b ? b.amount : 0,
        sealed: !!(b && b.sealed),
        peek: intel && intel.peek && intel.peek.spinNo === this.spinNo ? { live: intel.peek.live } : null,
        whisper: intel ? Object.entries(intel.whisper).map(([playerId, amount]) => ({ playerId, amount })) : [],
        pending: this.pending.filter((x) => x.by === id).map((x) => x.kind),
        door: this.doorChoice ? this.doorChoice.get(id) || null : null,
      },
    };
  }
  _private(id) { this.e._emit({ type: 'chamber_private', playerId: id }); }

  // ---------------------------------------------------------------- house players
  _threat(p) { const a = this.acct.get(p.id); return a.lives * 1000 + chipsOf(a); }
  // who a house player would rather shoot: the last life (and the money on
  // it, the bounty) first, then the wounded, then the threat
  _prey(p) { const a = this.acct.get(p.id); return (a.lives === 1 ? 20000 + a.own : 0) + (CHAMBER.LIVES - a.lives) * 3000 + this._threat(p) * 0.5 + this.e.rng.next() * 1500; }
  _botBid(id) {
    const e = this.e, p = e.getPlayer(id);
    if (this.phase !== 'bidding' || !p || p.status !== STATUS.PLAYING) return;
    const a = this.acct.get(id), chips = chipsOf(a), r = e.rng.next();
    const c = this.counts(), odds = publicOdds(c.live, c.empty);
    // a little to stay out of the light; more when lives are short, or when
    // the odds make shooting yourself worth the pot
    let f = 0.02 + r * 0.08;
    if (a.lives === 1) f += 0.08;
    if (odds >= 0.4 && e.pot > 600) f += 0.06;
    if (r > 0.9) f += 0.2;                         // the bluff
    else if (r < 0.12) f = 0;                      // nothing at all
    let amount = Math.floor((chips * f) / CHAMBER.BID_STEP) * CHAMBER.BID_STEP;
    amount = Math.max(0, Math.min(chips, amount));
    // now and then a PEEK first, when they can spare it
    if (e.rng.next() < 0.1 && chips - amount > bribePrice('peek', this.sold.peek) * 3) this.buy(id, 'peek');
    this.placeBid(id, Math.min(amount, chipsOf(a)), true);
  }
  // the door: a house player with something to lose, and few lives to lose
  // it with, takes the money; the more they are up, the likelier
  _botDoor(id) {
    const e = this.e, p = e.getPlayer(id);
    if (this.phase !== 'door' || !p || p.status !== STATUS.PLAYING) return;
    const a = this.acct.get(id);
    const up = a.own - a.bring;
    let k = 0;
    if (up > 0) k = 0.12 + (a.lives === 1 ? 0.45 : a.lives === 2 ? 0.12 : 0) + Math.min(0.35, up / 9000);
    // the pot is worth staying for when there is a lot of it and few to share it
    const others = this.alive().length - 1;
    if (e.pot > Math.max(up, 500) * 2 && others <= 2) k *= 0.5;
    this.door(id, e.rng.next() < k ? 'out' : 'stay');
  }
  _botAim(id) {
    const e = this.e, p = e.getPlayer(id);
    if (this.phase !== 'aim' || this.committed || !p || p.status !== STATUS.PLAYING) return;
    const a = this.acct.get(id), chips = chipsOf(a);
    const c = this.counts(), odds = publicOdds(c.live, c.empty);
    if (id === this.holder) {
      const intel = this._intel(id);
      const known = intel.peek && intel.peek.spinNo === this.spinNo ? intel.peek.live : null;
      const pay = selfPayout(e.pot, odds);
      let self;
      if (known === false) self = pay > 0;                 // they looked: it is empty
      else if (known === true) self = false;
      else self = a.lives >= 2 && odds <= 0.5 && pay >= 300 && e.rng.next() < 0.35 + (pay > 1500 ? 0.25 : 0);
      // finish someone if they can (the bounty is theirs), else the biggest threat
      const others = this.alive().filter((x) => x.id !== id).sort((x, y) => this._prey(y) - this._prey(x));
      const target = self || !others.length ? id : others[0].id;
      this.aim(id, target);
      if (!self && known !== false && odds >= 0.4 && e.rng.next() < 0.12 && chips > bribePrice('second', this.sold.second) * 2) this.buy(id, 'second');
      e._timer(() => this.fire(id), BOT.FIRE_AFTER + e.rng.next() * 900);
      return;
    }
    // not holding it: a VETO when it is pointed at them and they can spare it
    if (this.target === id && this.exposed !== id && e.rng.next() < 0.45 && chips > bribePrice('veto', this.sold.veto) * 1.5) { this.buy(id, 'veto'); return; }
    if (this.target === id && e.rng.next() < 0.15 && chips > bribePrice('respin', this.sold.respin) * 2) { this.buy(id, 'respin'); return; }
    if (e.rng.next() < 0.04 && chips > bribePrice('pocket', this.sold.pocket) * 3) this.buy(id, 'pocket');
  }

  // ---------------------------------------------------------------- comings and goings
  onDisconnect() { this._checkSealed(); this.e._markDirty(); }
  onReconnect(id) { this._private(id); this.e._markDirty(); }
  // walked out mid-night: their own money goes in the pot; the allowance is the house's
  onRemove(p) {
    const a = this.acct.get(p.id);
    if (a) { this.e.pot += a.own; a.own = 0; a.allow = 0; a.lives = 0; }
    this.bids.delete(p.id);
    this.pending = this.pending.filter((x) => x.by !== p.id);
    if (this.target === p.id && !this.committed) this.target = null;
    p.balance = 0;
    this._checkSealed();
    this.e._markDirty();
  }
  // the grace period ran out: they keep their chair, slumped in it, out of the night
  onGraceOver(p) {
    if (p.status !== STATUS.PLAYING) return false;
    this.bids.delete(p.id);
    this.pending = this.pending.filter((x) => x.by !== p.id);
    if (this.target === p.id && !this.committed) this.target = null;
    this._kill(p, { forfeit: true });
    this.e._say('forfeit', { name: p.username }, p.seat);
    this._checkSealed();
    return true;
  }
  ready() { return { error: null }; }
  peek() { return { error: null }; }

  // ---------------------------------------------------------------- what everyone sees
  snapshot(viewer) {
    const e = this.e, now = e.now();
    const c = this.counts();
    const odds = publicOdds(c.live, c.empty);
    const seats = e.players.filter((p) => this.acct.has(p.id)).map((p) => {
      const a = this.acct.get(p.id), b = this.bids.get(p.id);
      return {
        playerId: p.id, seat: p.seat, lives: a.lives, damage: a.damage, allow: a.allow, own: a.own, bring: a.bring, out: !!a.out,
        cup: this.phase === 'bidding' ? (b ? (b.sealed ? 'sealed' : 'down') : null) : null,
        chose: this.phase === 'door' && this.doorChoice ? this.doorChoice.has(p.id) : false,
      };
    });
    const out = {
      kind: 'chamber',
      nid: this.nid,
      phase: this.phase,
      loadingNo: this.loadingNo,
      cylinders: CHAMBER.CYLINDERS,
      pullNo: this.pullNo,
      final: this.final,
      door: this.phase === 'door' ? { left: Math.max(0, this.deadline - now), last: isFinalLoading(this.loadingNo + 1, this.alive().length) } : null,
      counts: { ...c, odds, selfPayout: selfPayout(e.pot, odds), share: sharePct(odds) },
      spent: this.spent.slice(),
      seats,
      holder: this.holder,
      gunAt: this.gunAt,
      lifted: this.lifted,
      exposed: this.exposed,
      target: this.target,
      committed: this.committed || !!this.committing,
      bidding: this.phase === 'bidding' ? { left: Math.max(0, this.deadline - now) } : null,
      aiming: this.phase === 'aim' && !this.committed ? { left: Math.max(0, this.deadline - now) } : null,
      prices: Object.fromEntries(BRIBE_IDS.map((k) => [k, bribePrice(k, this.sold[k])])),
      reveal: this.reveal,
      last: this.last,
      allowance: CHAMBER.ALLOWANCE,
      mine: null,
    };
    // per-viewer transports: this viewer's own secrets (never the cylinder)
    if (viewer != null && this.acct.has(viewer)) out.mine = this.privateFor(viewer).chamber;
    return out;
  }
}
