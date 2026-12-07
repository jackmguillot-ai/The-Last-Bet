// TableEngine: the authoritative state machine for one gambling table.
// Runs unchanged in the browser (offline play) and in Node (online play).
// It owns seats, players, readiness, the dealer's script, rounds, payouts
// and eliminations. Transports subscribe to onEvent/onState and forward.

import { TABLE, STATUS, PHASE } from './constants.js';
import { LINES, fillTemplate, lineDuration } from './dealerLines.js';
import { createRng, makeId } from './rng.js';
import { getGame } from './games/registry.js';
import { pickBotIdentity, sanitizeProfile } from './bots.js';

const ABORT = Symbol('abort');

export class TableEngine {
  constructor(opts = {}) {
    this.rng = opts.rng || createRng();
    this.id = opts.id || makeId(this.rng, 10);
    this.code = opts.code || null;
    this.isPrivate = !!opts.isPrivate;
    this.seats = Math.max(TABLE.MIN_SEATS, Math.min(TABLE.MAX_SEATS, opts.seats | 0 || TABLE.QUICKPLAY_SEATS));
    this.autoFill = opts.autoFill || null; // { firstDelay, interval }
    this.autoStart = !!opts.autoStart;
    this.onEvent = opts.onEvent || (() => {});
    this.onState = opts.onState || (() => {});
    this.schedule = opts.schedule || ((fn, ms) => setTimeout(fn, ms));
    this.cancel = opts.cancel || ((h) => clearTimeout(h));
    this.now = opts.now || (() => Date.now());

    this.players = [];
    this.hostId = null;
    this.phase = PHASE.LOBBY;
    this.round = 0;
    this.ante = 0;
    this.pot = 0;
    this.gameId = 'high-card';
    this.awaiting = null;
    this.countdownEnd = 0;
    this.timers = new Set();
    this.destroyed = false;
    this.runToken = 0;
    this.speakingUntil = 0;
    this.fillTimer = null;
    this.revealWaiter = null;
    this._dirty = false;
    this._quipTimer = null;
    this._scheduleQuip();
  }

  // ---------------------------------------------------------------- timing
  _timer(fn, ms) {
    const h = this.schedule(() => {
      this.timers.delete(h);
      if (!this.destroyed) fn();
    }, ms);
    this.timers.add(h);
    return h;
  }
  _clear(h) {
    if (h == null) return;
    this.cancel(h);
    this.timers.delete(h);
  }
  _wait(ms, token) {
    return new Promise((resolve, reject) => {
      if (this.destroyed || token !== this.runToken) return reject(ABORT);
      this._timer(() => {
        if (this.destroyed || token !== this.runToken) reject(ABORT);
        else resolve();
      }, ms);
    });
  }

  // ---------------------------------------------------------------- output
  _emit(event) {
    if (this.destroyed) return;
    event.at = this.now();
    this.onEvent(event);
    this._markDirty();
  }
  _markDirty() {
    if (this._dirty || this.destroyed) return;
    this._dirty = true;
    queueMicrotask(() => {
      this._dirty = false;
      if (!this.destroyed) this.onState();
    });
  }

  _pickLine(key, params) {
    const pool = LINES[key];
    if (!pool || !pool.length) return null;
    const line = this.rng.pick(pool);
    return { text: fillTemplate(line.text, params), gesture: line.gesture };
  }

  // Dealer speaks. Returns the hold duration in ms.
  _say(key, params = {}, target = null) {
    const line = this._pickLine(key, params);
    if (!line) return 0;
    const duration = lineDuration(line.text);
    this.speakingUntil = this.now() + duration;
    this._emit({ type: 'dealer', key, text: line.text, gesture: line.gesture, target, duration });
    return duration;
  }
  async _sayWait(key, params, target, token) {
    const d = this._say(key, params, target);
    await this._wait(d, token);
  }
  // Lobby chatter only if the dealer is not mid-sentence.
  _sayIfQuiet(key, params, target) {
    if (this.now() < this.speakingUntil) return;
    this._say(key, params, target);
  }

  _scheduleQuip() {
    this._clear(this._quipTimer);
    this._quipTimer = this._timer(() => {
      if (this.phase === PHASE.LOBBY && this.players.some((p) => !p.isBot)) this._sayIfQuiet('waiting', {});
      this._scheduleQuip();
    }, 14000 + this.rng.next() * 12000);
  }

  // ---------------------------------------------------------------- queries
  getPlayer(id) {
    return this.players.find((p) => p.id === id);
  }
  humans() {
    return this.players.filter((p) => !p.isBot);
  }
  alive() {
    return this.players.filter((p) => p.status === STATUS.PLAYING);
  }
  freeSeat() {
    for (let s = 0; s < this.seats; s++) if (!this.players.some((p) => p.seat === s)) return s;
    return -1;
  }
  isFull() {
    return this.players.length >= this.seats;
  }
  canJoin() {
    return !this.destroyed && !this.isFull() && (this.phase === PHASE.LOBBY || this.phase === PHASE.ENDED);
  }

  snapshotFor(viewerId) {
    return {
      id: this.id,
      code: this.code,
      isPrivate: this.isPrivate,
      seats: this.seats,
      hostId: this.hostId,
      phase: this.phase,
      round: this.round,
      ante: this.ante,
      pot: this.pot,
      game: this.gameId,
      countdownEnd: this.countdownEnd,
      awaiting: this.awaiting ? { ...this.awaiting } : null,
      players: this.players.map((p) => ({
        id: p.id,
        seat: p.seat,
        username: p.username,
        characterId: p.characterId,
        balance: p.balance,
        status: p.status,
        isBot: p.isBot,
        ready: p.ready,
        wins: p.wins,
        gamesPlayed: p.gamesPlayed,
        place: p.place,
        roundsSurvived: p.roundsSurvived,
        revealed: !!p.revealed,
        card: p.card ? (p.revealed || p.id === viewerId ? { ...p.card } : { hidden: true }) : null,
      })),
    };
  }

  // ---------------------------------------------------------------- seating
  addPlayer(profile, { isBot = false } = {}) {
    if (!this.canJoin()) return { error: this.isFull() ? 'The table is full.' : 'A game is in progress.' };
    const clean = sanitizeProfile(profile);
    const seat = this.freeSeat();
    const p = {
      id: profile.id || makeId(this.rng, 10),
      seat,
      username: clean.username,
      characterId: clean.characterId,
      wins: clean.wins,
      gamesPlayed: clean.gamesPlayed,
      balance: TABLE.STARTING_BALANCE,
      status: isBot ? STATUS.READY : STATUS.WAITING,
      ready: isBot,
      isBot,
      place: null,
      roundsSurvived: 0,
      card: null,
      revealed: false,
    };
    this.players.push(p);
    if (!isBot && !this.hostId) this.hostId = p.id;
    this._emit({ type: 'player_joined', playerId: p.id, seat, username: p.username, isBot });
    this._sayIfQuiet('arrival', { name: p.username }, seat);

    if (!isBot && this.autoFill && !this.fillTimer) this._scheduleFill(this.autoFill.firstDelay);
    this._checkAutoStart();
    return { player: p };
  }

  removePlayer(id, { forfeit = true } = {}) {
    const p = this.getPlayer(id);
    if (!p) return;
    const inGame = this.phase === PHASE.INTRO || this.phase === PHASE.PLAYING;
    if (inGame && p.status === STATUS.PLAYING && forfeit) {
      this.pot += p.balance;
      p.balance = 0;
      this._say('forfeit', { name: p.username }, p.seat);
    } else if (!p.isBot) {
      this._sayIfQuiet('departure', { name: p.username }, p.seat);
    }
    this.players = this.players.filter((x) => x !== p);
    this._emit({ type: 'player_left', playerId: id, seat: p.seat, username: p.username });
    if (this.hostId === id) {
      const nextHost = this.humans()[0];
      this.hostId = nextHost ? nextHost.id : null;
    }
    if (this.phase === PHASE.COUNTDOWN && this.players.length < TABLE.MIN_SEATS) this._abortToLobby();
    this._checkRevealDone();
    if (this.autoFill && this.phase === PHASE.LOBBY && this.humans().length && !this.fillTimer) {
      this._scheduleFill(this.autoFill.interval);
    }
  }

  addBot(byId) {
    if (byId && this.isPrivate && byId !== this.hostId) return { error: 'Only the host may invite the house.' };
    const takenNames = this.players.map((p) => p.username);
    const takenChars = this.players.map((p) => p.characterId);
    const identity = pickBotIdentity(this.rng, takenNames, takenChars);
    return this.addPlayer(identity, { isBot: true });
  }

  removeBot(byId, seat) {
    if (byId && byId !== this.hostId) return { error: 'Only the host may dismiss the house.' };
    if (!(this.phase === PHASE.LOBBY || this.phase === PHASE.ENDED)) return { error: 'Not now.' };
    const bot = this.players.find((p) => p.isBot && (seat == null || p.seat === seat));
    if (!bot) return { error: 'No house player to remove.' };
    this.removePlayer(bot.id, { forfeit: false });
    return { ok: true };
  }

  _scheduleFill(delay) {
    this._clear(this.fillTimer);
    this.fillTimer = this._timer(() => {
      this.fillTimer = null;
      if (this.phase !== PHASE.LOBBY || this.isFull() || !this.humans().length) return;
      this.addBot(null);
      if (!this.isFull()) this._scheduleFill(this.autoFill.interval * (0.7 + this.rng.next() * 0.6));
    }, delay);
  }

  // ---------------------------------------------------------------- lobby
  setReady(id, ready) {
    const p = this.getPlayer(id);
    if (!p || p.isBot) return;
    if (this.phase !== PHASE.LOBBY) return;
    p.ready = !!ready;
    p.status = p.ready ? STATUS.READY : STATUS.WAITING;
    this._emit({ type: 'ready', playerId: id, ready: p.ready });
    this._checkAutoStart();
  }

  start(byId) {
    if (this.phase !== PHASE.LOBBY) return { error: 'Not now.' };
    if (byId !== this.hostId) return { error: 'Only the host may begin.' };
    if (this.players.length < TABLE.MIN_SEATS) return { error: 'At least two players are needed.' };
    const unready = this.players.filter((p) => !p.ready && p.id !== byId);
    if (unready.length) return { error: unready.map((p) => p.username).join(', ') + ' not ready.' };
    const host = this.getPlayer(byId);
    if (host) { host.ready = true; host.status = STATUS.READY; }
    this._beginCountdown();
    return { ok: true };
  }

  _checkAutoStart() {
    if (!this.autoStart || this.phase !== PHASE.LOBBY) return;
    if (!this.isFull()) return;
    if (this.players.every((p) => p.ready)) this._beginCountdown();
  }

  _beginCountdown() {
    this.phase = PHASE.COUNTDOWN;
    this.countdownEnd = this.now() + TABLE.LOBBY_COUNTDOWN_MS;
    this._clear(this.fillTimer);
    this.fillTimer = null;
    this._emit({ type: 'phase', phase: this.phase });
    this._say('countdown', {});
    const token = ++this.runToken;
    this._wait(TABLE.LOBBY_COUNTDOWN_MS, token).then(() => this._runGame(token)).catch(() => {});
  }

  _abortToLobby() {
    this.runToken++;
    this.phase = PHASE.LOBBY;
    this.countdownEnd = 0;
    this._emit({ type: 'phase', phase: this.phase });
  }

  // ---------------------------------------------------------------- game
  async _runGame(token) {
    const game = getGame(this.gameId).impl;
    try {
      this.phase = PHASE.INTRO;
      this.round = 0;
      this.pot = 0;
      this.ante = 0;
      for (const p of this.players) {
        p.status = STATUS.PLAYING;
        p.balance = TABLE.STARTING_BALANCE;
        p.ready = false;
        p.place = null;
        p.roundsSurvived = 0;
        p.card = null;
        p.revealed = false;
      }
      this._emit({ type: 'phase', phase: this.phase });
      await this._wait(600, token);

      for (const key of ['intro']) {
        for (const line of LINES[key]) {
          const text = fillTemplate(line.text, { amount: TABLE.STARTING_BALANCE });
          const d = lineDuration(text);
          this._emit({ type: 'dealer', key, text, gesture: line.gesture, target: null, duration: d });
          await this._wait(d, token);
        }
      }
      this._emit({ type: 'program', games: [] });
      await this._sayWait('program', {}, null, token);
      await this._sayWait('programRitual', {}, null, token);
      for (const line of LINES.rules) {
        const d = lineDuration(line.text);
        this._emit({ type: 'dealer', key: 'rules', text: line.text, gesture: line.gesture, target: null, duration: d });
        await this._wait(d, token);
      }

      this.phase = PHASE.PLAYING;
      this._emit({ type: 'phase', phase: this.phase });

      while (this.alive().length > 1) {
        await this._playRound(game, token);
      }

      const winner = this.alive()[0] || null;
      if (winner) {
        winner.status = STATUS.WINNER;
        winner.place = 1;
        winner.balance += this.pot;
        this.pot = 0;
        winner.wins += 1;
        this._emit({ type: 'winner', playerId: winner.id, seat: winner.seat, username: winner.username, amount: winner.balance });
        await this._wait(900, token);
        await this._sayWait('winner', { name: winner.username }, winner.seat, token);
        await this._sayWait('winnerTail', {}, null, token);
      }
      this.phase = PHASE.ENDED;
      for (const p of this.players) p.gamesPlayed += 1;
      this._emit({
        type: 'game_over',
        rounds: this.round,
        results: this.players
          .slice()
          .sort((a, b) => (a.place || 99) - (b.place || 99))
          .map((p) => ({ playerId: p.id, username: p.username, place: p.place, rounds: p.roundsSurvived, balance: p.balance })),
      });
      await this._wait(2500, token);
      await this._sayWait('rematch', {}, null, token);
      this._resetToLobby();
    } catch (e) {
      if (e !== ABORT) throw e;
    }
  }

  async _playRound(game, token) {
    this.round += 1;
    this.ante = game.anteFor(this.round);
    await this._sayWait('round', { round: this.round, amount: this.ante }, null, token);

    // Antes.
    const alive = this.alive();
    const allIns = [];
    const antes = alive.map((p) => {
      const amount = Math.min(p.balance, this.ante);
      p.balance -= amount;
      this.pot += amount;
      if (amount < this.ante) allIns.push(p);
      return { playerId: p.id, seat: p.seat, amount };
    });
    this._emit({ type: 'ante', antes, pot: this.pot });
    await this._wait(1100, token);
    for (const p of allIns) await this._sayWait('allIn', { name: p.username }, p.seat, token);

    // Deal.
    const live = this.alive();
    const hands = game.deal(live.map((p) => p.id), this.rng);
    for (const p of live) {
      p.card = hands.get(p.id);
      p.revealed = false;
    }
    this._emit({ type: 'deal', order: live.map((p) => p.seat) });
    await this._sayWait('deal', {}, null, token);

    // Reveal phase.
    const deadline = this.now() + TABLE.REVEAL_TIMEOUT_MS;
    this.awaiting = { action: 'reveal', deadline };
    this._emit({ type: 'awaiting', action: 'reveal', deadline });
    this._say('reveal', {});
    for (const p of live) {
      if (p.isBot) this._timer(() => this.action(p.id, { type: 'reveal' }), 1200 + this.rng.next() * 3800);
    }
    const timedOut = await new Promise((resolve) => {
      const th = this._timer(() => resolve(true), TABLE.REVEAL_TIMEOUT_MS);
      this.revealWaiter = () => { this._clear(th); resolve(false); };
      this._checkRevealDone();
    });
    this.revealWaiter = null;
    if (this.destroyed || token !== this.runToken) throw ABORT;
    this.awaiting = null;
    this._emit({ type: 'awaiting', action: null });
    if (timedOut) {
      await this._sayWait('timeout', {}, null, token);
      for (const p of this.alive()) {
        if (p.card && !p.revealed) {
          this._reveal(p);
          await this._wait(450, token);
        }
      }
    }
    await this._wait(1200, token);

    // Resolve.
    const stillIn = new Map();
    for (const p of this.alive()) if (p.card) stillIn.set(p.id, p.card);
    if (stillIn.size) {
      const { winnerId } = game.resolve(stillIn);
      const w = this.getPlayer(winnerId);
      const amount = this.pot;
      w.balance += amount;
      this.pot = 0;
      this._emit({ type: 'payout', playerId: w.id, seat: w.seat, amount });
      await this._sayWait('outcome', { name: w.username, amount: '$' + amount }, w.seat, token);
    }
    for (const p of this.alive()) p.roundsSurvived = this.round;

    // Eliminations.
    const broke = this.alive().filter((p) => p.balance <= 0).sort((a, b) => a.seat - b.seat);
    for (const p of broke) {
      const place = this.alive().length;
      p.status = STATUS.ELIMINATED;
      p.place = place;
      p.card = null;
      this._emit({ type: 'eliminated', playerId: p.id, seat: p.seat, username: p.username, place });
      await this._wait(1500, token);
      await this._sayWait('elimination', { name: p.username }, p.seat, token);
    }

    for (const p of this.players) { p.card = null; p.revealed = false; }
    this._emit({ type: 'clear' });
    const remaining = this.alive().length;
    if (broke.length && remaining > 1) await this._sayWait('survivors', { count: remaining }, null, token);
    await this._wait(700, token);
  }

  _reveal(p) {
    p.revealed = true;
    this._emit({ type: 'reveal', playerId: p.id, seat: p.seat, card: { ...p.card } });
  }

  _checkRevealDone() {
    if (!this.revealWaiter) return;
    const pending = this.alive().filter((p) => p.card && !p.revealed);
    if (!pending.length) this.revealWaiter();
  }

  action(id, act = {}) {
    const p = this.getPlayer(id);
    if (!p) return;
    if (act.type === 'reveal') {
      if (!this.awaiting || this.awaiting.action !== 'reveal') return;
      if (p.status !== STATUS.PLAYING || !p.card || p.revealed) return;
      this._reveal(p);
      this._checkRevealDone();
    }
  }

  _resetToLobby() {
    this.phase = PHASE.LOBBY;
    this.round = 0;
    this.ante = 0;
    this.pot = 0;
    this.countdownEnd = 0;
    for (const p of this.players) {
      p.balance = TABLE.STARTING_BALANCE;
      p.card = null;
      p.revealed = false;
      p.place = null;
      p.roundsSurvived = 0;
      p.ready = p.isBot;
      p.status = p.isBot ? STATUS.READY : STATUS.WAITING;
    }
    this._emit({ type: 'phase', phase: this.phase });
    if (this.autoFill && !this.isFull() && this.humans().length) this._scheduleFill(this.autoFill.interval);
    this._checkAutoStart();
  }

  destroy() {
    this.destroyed = true;
    this.runToken++;
    for (const h of this.timers) this.cancel(h);
    this.timers.clear();
  }
}
