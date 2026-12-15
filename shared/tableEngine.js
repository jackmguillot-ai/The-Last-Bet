// TableEngine: the authoritative state machine for one gambling table.
// Runs unchanged in Node (server/server.js), in the Arka host's browser
// (client/net/arkaTransport.js) and offline (LocalTransport).
//
// It owns the room's members (seated or standing), seats, readiness, chat,
// host controls, the dealer's script, rounds, payouts and
// eliminations. Clients only ever send *intents* through handle(); every
// outcome (cards, winnings, eliminations) is decided here.
//
// Transports subscribe to onEvent / onState and forward to clients.

import { TABLE, STATUS, PHASE } from './constants.js';
import { LINES, fillTemplate, lineDuration } from './dealerLines.js';
import { createRng, makeId } from './rng.js';
import { getGame, minSeatsFor } from './games/registry.js';
import { pickBotIdentity, sanitizeProfile, cleanMoney } from './bots.js';
import { HoldemNight } from './games/holdemTable.js';
import { ABORT } from './abort.js';
import { cleanBringIn } from './games/chamber.js';

const inLobby = (phase) => phase === PHASE.LOBBY || phase === PHASE.ENDED;
const dollars = (n) => '$' + Math.round(n).toLocaleString('en-US');

// MONEY. Everyone carries money from night to night (bank). It starts at
// TABLE.STARTING_BALANCE. When a night begins, each seated player's bank is
// put on the table as their stack (stake) and their bank becomes the house's
// TABLE.STARTING_BALANCE: die, or walk out, and that is what you are left
// with. The survivor's bank becomes everything in front of them. A night
// that is called off (the Arka host left) gives everyone their stake back.

export class TableEngine {
  constructor(opts = {}) {
    this.rng = opts.rng || createRng();
    this.id = opts.id || makeId(this.rng, 10);
    this.code = opts.code || null;
    this.name = opts.name ? String(opts.name).slice(0, 24) : null;   // "HOLD'EM 2" in the lobby list
    this.isPrivate = !!opts.isPrivate;
    this.seats = Math.max(TABLE.MIN_SEATS, Math.min(TABLE.MAX_SEATS, opts.seats | 0 || TABLE.QUICKPLAY_SEATS));
    this.autoFill = opts.autoFill || null;          // offline only: { firstDelay, interval }
    this.autoStart = opts.autoStart !== false;      // start when every seated player is ready
    this.autoSeat = !!opts.autoSeat;                // offline: sit new players straight away
    this.allowBots = opts.allowBots !== false;      // private hosts may invite labelled HOUSE players
    this.graceMs = opts.graceMs ?? TABLE.RECONNECT_GRACE_MS;
    this.maxMembers = opts.maxMembers ?? TABLE.MAX_MEMBERS;
    this.onEvent = opts.onEvent || (() => {});
    this.onState = opts.onState || (() => {});
    this.schedule = opts.schedule || ((fn, ms) => setTimeout(fn, ms));
    this.cancel = opts.cancel || ((h) => clearTimeout(h));
    this.now = opts.now || (() => Date.now());

    this.players = [];        // every member: seat is a number, or null when standing
    this.hostId = null;
    this.phase = PHASE.LOBBY;
    this.round = 0;
    this.ante = 0;
    this.pot = 0;
    this.gameId = 'holdem';
    if (opts.gameId) this.preferGame(opts.gameId, { force: true });
    this.night = null;        // the running game's own state (Hold'em: HoldemNight)
    this.awaiting = null;
    this.countdownEnd = 0;
    this.chat = [];
    this.chatSeq = 0;
    this.timers = new Set();
    this.destroyed = false;
    this.runToken = 0;
    this.speakingUntil = 0;
    this.skipVote = null;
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

  // A line from the key's pool that he has not said lately: each key keeps
  // a memory of most of its pool, and the last dozen sentences of the night
  // (across every key: 'Cards.' lives in several) are avoided as well.
  _pickLine(key, params) {
    const pool = LINES[key];
    if (!pool || !pool.length) return null;
    this._saidByKey ||= new Map();
    this._saidText ||= [];
    const recent = this._saidByKey.get(key) || [];
    const all = pool.map((_, i) => i);
    let cand = all.filter((i) => !recent.includes(i) && !this._saidText.includes(pool[i].text));
    if (!cand.length) cand = all.filter((i) => !this._saidText.includes(pool[i].text) && i !== recent[recent.length - 1]);
    if (!cand.length) cand = all.filter((i) => !recent.includes(i));
    if (!cand.length) cand = all;
    const i = this.rng.pick(cand), line = pool[i];
    recent.push(i);
    while (recent.length > Math.max(0, Math.min(pool.length - 1, Math.ceil(pool.length * 0.7)))) recent.shift();
    this._saidByKey.set(key, recent);
    this._saidText.push(line.text);
    if (this._saidText.length > 12) this._saidText.shift();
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
      if (this.phase === PHASE.LOBBY && this.humans().some((p) => p.connected)) this._sayIfQuiet('waiting', {});
      this._scheduleQuip();
    }, 14000 + this.rng.next() * 12000);
  }

  // ---------------------------------------------------------------- queries
  getPlayer(id) { return this.players.find((p) => p.id === id); }
  humans() { return this.players.filter((p) => !p.isBot); }
  seated() { return this.players.filter((p) => p.seat != null); }
  alive() { return this.players.filter((p) => p.seat != null && p.status === STATUS.PLAYING); }
  freeSeat() {
    for (let s = 0; s < this.seats; s++) if (!this.players.some((p) => p.seat === s)) return s;
    return -1;
  }
  isFull() { return this.seated().length >= this.seats; }
  canJoin() { return !this.destroyed && this.players.length < this.maxMembers; }

  // Times are sent as "ms remaining" so clients with different clocks agree.
  snapshotFor(viewerId) {
    const now = this.now();
    const ns = this.night ? this.night.snapshot(viewerId) : null;
    const kind = this.night ? this.night.kind || 'holdem' : null;
    const poker = kind === 'holdem' ? ns : null;
    return {
      id: this.id,
      name: this.name,
      code: this.code,
      isPrivate: this.isPrivate,
      maxMembers: this.maxMembers,
      allowBots: !!this.allowBots,
      seats: this.seats,
      hostId: this.hostId,
      phase: this.phase,
      round: this.round,
      ante: this.ante,
      pot: this.pot,
      game: this.gameId,
      countdownLeft: this.countdownEnd ? Math.max(0, this.countdownEnd - now) : 0,
      skip: this.skipVote && this.phase === PHASE.INTRO ? this._skipTally(viewerId) : null,
      awaiting: this.awaiting ? { action: this.awaiting.action, left: Math.max(0, this.awaiting.deadline - now) } : null,
      chat: this.chat.slice(),
      poker: poker,
      // the house games: everything here is public (the dealer's hole card
      // and baccarat's unturned cards are masked until they are turned)
      baccarat: kind === 'baccarat' ? ns : null,
      blackjack: kind === 'blackjack' ? ns : null,
      // THE SHELLS: all public (the moves were made in front of everyone)
      shells: kind === 'shells' ? ns : null,
      // THE CHAMBER: public, plus `mine` (this viewer's sealed bid, PEEK and
      // WHISPER) when the snapshot is made for one viewer
      chamber: kind === 'chamber' ? ns : null,
      players: this.players.map((p) => this._playerSnap(p, viewerId, poker)),
    };
  }

  _playerSnap(p, viewerId, poker) {
    const seat = poker ? poker.seats.find((s) => s.playerId === p.id) : null;
    return {
        id: p.id,
        seat: p.seat,
        username: p.username,
        characterId: p.characterId,
        balance: p.balance,
        bank: p.bank,
        stake: p.stake,
        bringIn: p.bringIn || 0,
        status: p.status,
        isBot: p.isBot,
        ready: p.ready,
        connected: p.connected,
        lean: !!p.lean,
        wins: p.wins,
        gamesPlayed: p.gamesPlayed,
        place: p.place,
        roundsSurvived: p.roundsSurvived,
        revealed: !!p.revealed,
        peeked: !!p.peeked,
        card: p.card ? (p.revealed || p.id === viewerId ? { ...p.card } : { hidden: true }) : null,
        // Hold'em: two cards (yours, or turned up at the showdown), the bet in
        // front of you, and what you last did
        ...(seat ? {
          cards: seat.cards, revealedCards: seat.cards.map(() => seat.shown), bet: seat.bet, committed: seat.committed,
          folded: seat.folded, allIn: seat.allIn, lastAction: seat.lastAction, handName: seat.hand,
        } : {}),
    };
  }

  // A small public summary for people browsing the menu (no cards, no chat).
  summary() {
    const seated = this.seated();
    return {
      seats: this.seats,
      seated: seated.length,
      members: this.players.length,
      ready: seated.filter((p) => p.ready).length,
      phase: this.phase,
      host: (this.getPlayer(this.hostId) || {}).username || null,
      isPrivate: this.isPrivate,
      code: this.code,
    };
  }

  // ---------------------------------------------------------------- members
  // Adds someone to the room. Humans arrive standing (they choose a chair);
  // house players always take the first free chair. Re-adding a known id is
  // a reconnect: the chair, balance and cards are still theirs.
  addPlayer(profile, { isBot = false, seat = undefined } = {}) {
    if (profile.id) {
      const known = this.getPlayer(profile.id);
      if (known) return this.reconnect(known.id, profile);
    }
    if (!this.canJoin()) return { error: 'The room is full.' };
    const clean = sanitizeProfile(profile);
    let s = null;
    if (isBot || seat === 'auto' || (seat === undefined && this.autoSeat)) {
      s = this.freeSeat();
      if (s < 0) { if (isBot) return { error: 'No free chair.' }; s = null; }
      if (s != null && !inLobby(this.phase)) s = null; // nobody sits down mid-game
    }
    const p = {
      id: profile.id || makeId(this.rng, 10),
      seat: s,
      username: clean.username,
      characterId: clean.characterId,
      wins: clean.wins,
      gamesPlayed: clean.gamesPlayed,
      bank: clean.money,
      stake: null,
      bringIn: isBot ? Math.min(this.rng.pick([0, 0, 500, 1000]), Math.floor(clean.money / 500) * 500) : 0, // THE CHAMBER: own money brought in on top of the allowance
      balance: clean.money,
      status: s == null ? STATUS.STANDING : isBot ? STATUS.READY : STATUS.WAITING,
      ready: isBot,
      isBot,
      connected: true,
      lean: false,
      place: null,
      roundsSurvived: 0,
      card: null,
      revealed: false,
      peeked: false,
      kickedUntil: 0,
      graceTimer: null,
      rate: {},
    };
    this.players.push(p);
    if (!isBot && !this.hostId) this.hostId = p.id;
    this._emit({ type: 'player_joined', playerId: p.id, seat: p.seat, username: p.username, isBot });
    if (p.seat != null) this._sayIfQuiet(isBot ? 'arrival' : 'seated', { name: p.username }, p.seat);
    else this._sayIfQuiet('arrival', { name: p.username }, null);
    if (!isBot && this.autoFill && !this.fillTimer) this._scheduleFill(this.autoFill.firstDelay);
    this._checkAutoStart();
    return { player: p };
  }

  // The connection dropped. Keep their chair (and their place in a running
  // game) for graceMs; standing members are simply removed after it.
  disconnect(id) {
    const p = this.getPlayer(id);
    if (!p || p.isBot || !p.connected) return;
    p.connected = false;
    if (this.phase === PHASE.LOBBY || this.phase === PHASE.COUNTDOWN) {
      p.ready = false;
      if (p.seat != null) p.status = STATUS.WAITING;
      if (this.phase === PHASE.COUNTDOWN) this._abortToLobby();
    }
    this._emit({ type: 'presence', playerId: id, connected: false, username: p.username });
    if (p.seat != null) this._sayIfQuiet('dropped', { name: p.username }, p.seat);
    this._clear(p.graceTimer);
    p.graceTimer = this._timer(() => {
      p.graceTimer = null;
      if (p.connected) return;
      // THE CHAMBER keeps the chair: they slump in it, out of the night
      if (this.night && this.night.onGraceOver && this.night.onGraceOver(p)) return;
      this.removePlayer(id, { forfeit: true });
    }, this.graceMs);
    this._reassignHost();
    this._checkRevealDone();
    this._checkSkip();
    if (this.night) this.night.onDisconnect(id);
  }

  reconnect(id, profile = {}) {
    const p = this.getPlayer(id);
    if (!p) return { error: 'Unknown player.' };
    this._clear(p.graceTimer);
    p.graceTimer = null;
    // appearance may have changed while away; the name comes from the transport
    if (profile.characterId) p.characterId = sanitizeProfile({ ...profile, username: p.username }).characterId;
    if (profile.username) p.username = sanitizeProfile(profile).username;
    if (!p.connected) {
      p.connected = true;
      this._emit({ type: 'presence', playerId: id, connected: true, username: p.username });
      if (p.seat != null) this._sayIfQuiet('returned', { name: p.username }, p.seat);
      if (!this.hostId || !(this.getPlayer(this.hostId) || {}).connected) this._reassignHost();
      if (this.night) this.night.onReconnect(id);
    } else this._markDirty();
    return { player: p, reconnected: true };
  }

  removePlayer(id, { forfeit = true } = {}) {
    const p = this.getPlayer(id);
    if (!p) return;
    this._clear(p.graceTimer);
    const inGame = this.phase === PHASE.INTRO || this.phase === PHASE.PLAYING;
    if (inGame && p.status === STATUS.PLAYING && forfeit) {
      // their chips stay on the table: in the pot for whoever wins it
      if (this.night) this.night.onRemove(p);
      else this.pot += p.balance;
      p.balance = 0;
      this._say('forfeit', { name: p.username }, p.seat);
    } else if (!p.isBot) {
      this._sayIfQuiet('departure', { name: p.username }, p.seat);
    }
    this.players = this.players.filter((x) => x !== p);
    this._emit({ type: 'player_left', playerId: id, seat: p.seat, username: p.username });
    if (this.hostId === id) this.hostId = null;
    this._reassignHost();
    if (this.phase === PHASE.COUNTDOWN) this._abortToLobby();
    this._checkRevealDone();
    this._checkSkip();
    if (this.autoFill && this.phase === PHASE.LOBBY && this.humans().length && !this.fillTimer) {
      this._scheduleFill(this.autoFill.interval);
    }
    this._checkAutoStart();
  }

  // Host = longest-present connected human (seated preferred).
  _reassignHost() {
    const cur = this.getPlayer(this.hostId);
    if (cur && cur.connected && !cur.isBot) return;
    const candidates = this.humans().filter((p) => p.connected);
    const next = candidates.find((p) => p.seat != null) || candidates[0] || null;
    const id = next ? next.id : null;
    if (id !== this.hostId) {
      this.hostId = id;
      this._emit({ type: 'host', playerId: id, username: next ? next.username : null });
    }
  }

  // ---------------------------------------------------------------- seats
  sit(id, seat) {
    const p = this.getPlayer(id);
    if (!p || p.isBot) return { error: 'Unknown player.' };
    if (!inLobby(this.phase)) return { error: 'Wait for this night to end.' };
    seat = Number(seat);
    if (!Number.isInteger(seat) || seat < 0 || seat >= this.seats) return { error: 'There is no such chair.' };
    if (this.players.some((x) => x.seat === seat && x !== p)) return { error: 'That chair is taken.' };
    if (p.kickedUntil > this.now()) return { error: 'The house asked you to stand. Wait a moment.' };
    const from = p.seat;
    p.seat = seat;
    p.ready = false;
    p.status = STATUS.WAITING;
    p.lean = false;
    this._emit({ type: 'seat', playerId: id, seat, from, username: p.username });
    if (from == null) this._sayIfQuiet('seated', { name: p.username }, seat);
    if (this.phase === PHASE.ENDED) this._markDirty();
    return { ok: true };
  }

  stand(id) {
    const p = this.getPlayer(id);
    if (!p || p.isBot || p.seat == null) return { error: 'You are not seated.' };
    if (!(inLobby(this.phase) || this.phase === PHASE.COUNTDOWN)) return { error: 'Not in the middle of a night.' };
    const from = p.seat;
    p.seat = null;
    p.ready = false;
    p.lean = false;
    p.status = STATUS.STANDING;
    if (this.phase === PHASE.COUNTDOWN) this._abortToLobby();
    this._emit({ type: 'seat', playerId: id, seat: null, from, username: p.username });
    this._sayIfQuiet('stood', { name: p.username }, from);
    this._checkAutoStart();
    return { ok: true };
  }

  // ---------------------------------------------------------------- social
  _rate(p, key, minGapMs, burst = 1, windowMs = 0) {
    const now = this.now();
    const r = (p.rate[key] = p.rate[key] || { last: 0, hits: [] });
    if (now - r.last < minGapMs) return false;
    if (windowMs) {
      r.hits = r.hits.filter((t) => now - t < windowMs);
      if (r.hits.length >= burst) return false;
      r.hits.push(now);
    }
    r.last = now;
    return true;
  }

  chatSay(id, text) {
    const p = this.getPlayer(id);
    if (!p || p.isBot) return { error: 'Unknown player.' };
    const clean = String(text ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e]/g, '').replace(/\s+/g, ' ').trim().slice(0, TABLE.CHAT_MAX);
    if (!clean) return { error: 'Say something.' };
    if (!this._rate(p, 'chat', 600, 6, 10000)) return { error: 'Slow down. The house is listening.' };
    const msg = { id: ++this.chatSeq, playerId: id, name: p.username, text: clean, at: this.now() };
    this.chat.push(msg);
    if (this.chat.length > TABLE.CHAT_HISTORY) this.chat.shift();
    this._emit({ type: 'chat', message: msg, seat: p.seat });
    return { ok: true };
  }


  pose(id, lean) {
    const p = this.getPlayer(id);
    if (!p || p.isBot || p.seat == null) return { error: null };
    if (!this._rate(p, 'pose', 250)) return { error: null };
    p.lean = !!lean;
    this._emit({ type: 'pose', playerId: id, seat: p.seat, lean: p.lean });
    return { ok: true };
  }

  // ---------------------------------------------------------------- host controls
  _hostCheck(byId, { privateOnly = true } = {}) {
    if (byId !== this.hostId) return { error: 'Only the host may do that.' };
    if (privateOnly && !this.isPrivate) return { error: 'Public tables have no host controls.' };
    return null;
  }

  setSeats(byId, n) {
    const bad = this._hostCheck(byId); if (bad) return bad;
    if (!inLobby(this.phase)) return { error: 'Not now.' };
    n = Math.max(TABLE.MIN_SEATS, Math.min(TABLE.MAX_SEATS, Number(n) | 0));
    const blocker = this.players.find((p) => p.seat != null && p.seat >= n);
    if (blocker) return { error: `${blocker.username} is sitting in a chair you want to remove.` };
    this.seats = n;
    this._emit({ type: 'seats', seats: n });
    this._checkAutoStart();
    return { ok: true };
  }

  selectGame(byId, gameId) {
    const bad = this._hostCheck(byId); if (bad) return bad;
    if (!inLobby(this.phase)) return { error: 'Not now.' };
    const g = getGame(gameId);
    if (!g) return { error: 'The house does not know that game.' };
    if (g.status !== 'ready') return { error: `${g.name} is not yet offered.` };
    this.gameId = g.id;
    this._emit({ type: 'game', game: g.id, name: g.name });
    return { ok: true };
  }

  // The game someone came to play (quick play, a new table): taken up while
  // the room is empty of other living players. Public tables keep the game
  // they were opened for.
  preferGame(gameId, { force = false } = {}) {
    const g = getGame(gameId);
    if (!g || g.status !== 'ready' || g.id === this.gameId) return false;
    if (!force && (!inLobby(this.phase) || this.humans().some((p) => p.connected))) return false;
    this.gameId = g.id;
    if (!force) this._emit({ type: 'game', game: g.id, name: g.name });
    return true;
  }

  unseat(byId, targetId) {
    const bad = this._hostCheck(byId); if (bad) return bad;
    if (!inLobby(this.phase)) return { error: 'Not now.' };
    const t = this.getPlayer(targetId);
    if (!t || t.id === byId) return { error: 'No.' };
    if (t.isBot) return this.removeBot(byId, t.seat);
    if (t.seat == null) return { error: `${t.username} is not seated.` };
    const from = t.seat;
    t.seat = null; t.ready = false; t.lean = false; t.status = STATUS.STANDING;
    t.kickedUntil = this.now() + 30000;
    this._emit({ type: 'seat', playerId: t.id, seat: null, from, username: t.username, kicked: true });
    this._say('unseated', { name: t.username }, from);
    return { ok: true };
  }

  addBot(byId) {
    if (!this.allowBots) return { error: 'This table is for living players only.' };
    if (byId) { const bad = this._hostCheck(byId); if (bad) return bad; }
    if (!inLobby(this.phase)) return { error: 'Not now.' };
    if (this.isFull()) return { error: 'No free chair.' };
    const takenNames = this.players.map((p) => p.username);
    const takenChars = this.players.map((p) => p.characterId);
    const identity = pickBotIdentity(this.rng, takenNames, takenChars);
    return this.addPlayer(identity, { isBot: true });
  }

  removeBot(byId, seat) {
    if (byId) { const bad = this._hostCheck(byId); if (bad) return bad; }
    if (!inLobby(this.phase)) return { error: 'Not now.' };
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
    if (!p || p.isBot) return { error: null };
    if (p.seat == null) return { error: 'Take a chair first.' };
    if (!(this.phase === PHASE.LOBBY || this.phase === PHASE.COUNTDOWN)) return { error: null };
    p.ready = !!ready;
    p.status = p.ready ? STATUS.READY : STATUS.WAITING;
    this._emit({ type: 'ready', playerId: id, ready: p.ready });
    if (!p.ready && this.phase === PHASE.COUNTDOWN) this._abortToLobby();
    this._checkAutoStart();
    return { ok: true };
  }

  // THE CHAMBER: your own money, brought in on top of the house's allowance.
  // Chosen in the lobby, before you are ready.
  setBringIn(id, amount) {
    const p = this.getPlayer(id);
    if (!p || p.isBot) return { error: null };
    if (!inLobby(this.phase)) return { error: 'Not now.' };
    if (p.ready) return { error: 'You are ready. Stand down first.' };
    const r = cleanBringIn(amount, p.bank);
    if (r.error) return r;
    p.bringIn = r.amount;
    this._emit({ type: 'bring', playerId: id, amount: r.amount });
    return { ok: true };
  }

  start(byId) {
    if (this.phase !== PHASE.LOBBY) return { error: 'Not now.' };
    if (byId !== this.hostId) return { error: 'Only the host may begin.' };
    const seated = this.seated();
    const host = this.getPlayer(byId);
    if (!host || host.seat == null) return { error: 'Take a chair first.' };
    const need = minSeatsFor(this.gameId);
    if (seated.length < need) return { error: need === 1 ? 'Take a chair first.' : 'At least two players must be seated.' };
    const unready = seated.filter((p) => !p.ready && p.id !== byId);
    if (unready.length) return { error: unready.map((p) => p.username).join(', ') + ' not ready.' };
    host.ready = true; host.status = STATUS.READY;
    this._beginCountdown();
    return { ok: true };
  }

  // Automatic start: enough seated for the game (two for poker, one against
  // the house), every seated player ready and here.
  _checkAutoStart() {
    if (!this.autoStart || this.phase !== PHASE.LOBBY) return;
    const seated = this.seated();
    if (seated.length < minSeatsFor(this.gameId)) return;
    if (!seated.some((p) => !p.isBot)) return;
    if (seated.every((p) => p.ready && p.connected)) this._beginCountdown();
  }

  _beginCountdown() {
    this.phase = PHASE.COUNTDOWN;
    this.countdownEnd = this.now() + TABLE.LOBBY_COUNTDOWN_MS;
    this._clear(this.fillTimer);
    this.fillTimer = null;
    this._emit({ type: 'phase', phase: this.phase, countdownLeft: TABLE.LOBBY_COUNTDOWN_MS });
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

  // ---------------------------------------------------------------- intents
  // The single entry point for everything a client may ask for. Unknown or
  // malformed intents are ignored; results never come from the client.
  handle(id, a = {}) {
    if (!a || typeof a !== 'object') return null;
    switch (a.type) {
      case 'sit': return this.sit(id, a.seat);
      case 'stand': return this.stand(id);
      case 'ready': return this.setReady(id, !!a.ready);
      case 'chat': return this.chatSay(id, a.text);
      case 'pose': return this.pose(id, !!a.lean);
      case 'reveal': return this.action(id, { type: 'reveal' });
      case 'peek': return this.action(id, { type: 'peek' });
      case 'poker': return this.night && !this.night.kind ? this.night.act(id, a) : { error: null };
      case 'baccarat':
      case 'blackjack':
      case 'shells':
      case 'chamber': return this.night && this.night.kind === a.type ? this.night.act(id, a) : { error: null };
      case 'bring': return this.setBringIn(id, a.amount);
      case 'next': return this.night ? this.night.ready(id) : { error: null };
      case 'skip': return this.voteSkip(id, a.on !== false);
      case 'start': return this.start(id);
      case 'add_bot': return this.addBot(id);
      case 'remove_bot': return this.removeBot(id, a.seat == null ? null : Number(a.seat));
      case 'unseat': return this.unseat(id, a.target);
      case 'seats': return this.setSeats(id, a.seats);
      case 'game': return this.selectGame(id, a.game);
      default: return null;
    }
  }

  // Rebuild a table from the last public snapshot (used when the Arka host
  // leaves and another player takes over). Hidden cards cannot survive a
  // hand-over, so a running night is called off and everyone returns to
  // the lobby with their chairs; members reconnect by saying hello.
  static restore(snap, opts = {}) {
    const e = new TableEngine({ ...opts, id: opts.id || snap.id, name: opts.name || snap.name, isPrivate: snap.isPrivate, seats: snap.seats, code: snap.code });
    e.gameId = getGame(snap.game) && getGame(snap.game).status === 'ready' ? snap.game : 'holdem';
    e.chat = (snap.chat || []).slice(-TABLE.CHAT_HISTORY);
    e.chatSeq = e.chat.reduce((m, c) => Math.max(m, c.id || 0), 0);
    const wasRunning = snap.phase && snap.phase !== PHASE.LOBBY && snap.phase !== PHASE.ENDED;
    for (const sp of snap.players || []) {
      const clean = sanitizeProfile(sp);
      // a night called off: everyone gets back what they put on the table
      const bank = cleanMoney(wasRunning && sp.stake != null ? sp.stake : sp.bank);
      e.players.push({
        id: sp.id, seat: sp.seat == null ? null : sp.seat, username: clean.username, characterId: clean.characterId,
        wins: clean.wins, gamesPlayed: clean.gamesPlayed, bank, stake: null, balance: bank,
        status: sp.seat == null ? STATUS.STANDING : sp.isBot ? STATUS.READY : STATUS.WAITING,
        ready: !!sp.isBot, isBot: !!sp.isBot, connected: !!sp.isBot, lean: false, place: null, roundsSurvived: 0,
        card: null, revealed: false, peeked: false, kickedUntil: 0, graceTimer: null, rate: {},
      });
    }
    // everyone must say hello again within the grace period
    for (const p of e.players) if (!p.isBot) p.graceTimer = e._timer(() => { p.graceTimer = null; if (!p.connected) e.removePlayer(p.id, { forfeit: false }); }, Math.min(e.graceMs, 15000));
    e.hostId = snap.hostId && e.getPlayer(snap.hostId) ? snap.hostId : null;
    if (wasRunning) e._timer(() => e._say('ledger', {}), 400);
    return e;
  }

  // ---------------------------------------------------------------- directions
  // The intro, the night's programme and its rules. Every line can be cut
  // short by a skip vote; once skipped, the rest are not spoken.
  async _directions(entry, token) {
    const sv = this.skipVote;
    const speak = async (key, text, gesture) => {
      if (sv.done) return;
      const d = lineDuration(text);
      this.speakingUntil = this.now() + d;
      this._emit({ type: 'dealer', key, text, gesture, target: null, duration: d });
      await this._skippableWait(d, token);
    };
    for (const line of (entry.id === 'chamber' ? LINES.introChamber : LINES.intro)) {
      const stakes = this.seated().map((p) => p.stake);
      const same = stakes.every((v) => v === stakes[0]);
      await speak('intro', fillTemplate(line.text, { amount: same ? dollars(stakes[0] || TABLE.STARTING_BALANCE) : 'what you carried in' }), line.gesture);
    }
    if (!sv.done) this._emit({ type: 'program', games: [] });
    const pick = (key) => this._pickLine(key, {});
    const pr = pick('program'); if (pr) await speak('program', pr.text, pr.gesture);
    const prog = { holdem: ['programHoldem', 'rulesHoldem'], baccarat: ['programBaccarat', 'rulesBaccarat'], blackjack: ['programBlackjack', 'rulesBlackjack'], shells: ['programShells', 'rulesShells'], chamber: ['programChamber', 'rulesChamber'] }[entry.id] || ['programRitual', 'rules'];
    const pg = pick(prog[0]); if (pg) await speak(prog[0], pg.text, pg.gesture);
    for (const line of LINES[prog[1]]) await speak('rules', line.text, line.gesture);
  }
  // a wait that a successful skip vote ends at once
  _skippableWait(ms, token) {
    const sv = this.skipVote;
    if (!sv || sv.done) return this._wait(0, token);
    return new Promise((resolve, reject) => {
      if (this.destroyed || token !== this.runToken) return reject(ABORT);
      const h = this._timer(() => {
        sv.wake = null;
        if (this.destroyed || token !== this.runToken) reject(ABORT); else resolve();
      }, ms);
      sv.wake = () => { sv.wake = null; this._clear(h); if (this.destroyed || token !== this.runToken) reject(ABORT); else resolve(); };
    });
  }
  // Who may vote: the people (not house players) in a chair and connected.
  // A majority of them skips: 5 at the table need 3, 2 need 2, 1 needs 1.
  _skipTally(viewerId = null) {
    const sv = this.skipVote;
    if (!sv) return null;
    const voters = this.seated().filter((p) => !p.isBot && p.connected);
    const ids = new Set(voters.map((p) => p.id));
    const voted = [...sv.votes].filter((id) => ids.has(id));
    // who may vote and who has are public (one snapshot can serve every
    // viewer: the online transport sends the same one to all), so each
    // screen works out its own button from them; mine/canVote are this
    // viewer's, where the snapshot is made per viewer
    return { votes: voted.length, needed: Math.floor(voters.length / 2) + 1, voters: [...ids], voted,
      mine: viewerId != null && sv.votes.has(viewerId), canVote: ids.has(viewerId), done: sv.done };
  }
  _checkSkip() {
    const sv = this.skipVote;
    if (!sv || sv.done || this.phase !== PHASE.INTRO) return;
    const t = this._skipTally();
    if (t.votes > 0 && t.votes >= t.needed) {
      sv.done = true;
      this._emit({ type: 'skip_directions' });
      if (sv.wake) sv.wake();
    }
    this._markDirty();
  }
  // press (on: true) or take back (on: false) your vote to skip
  voteSkip(id, on = true) {
    const sv = this.skipVote, p = this.getPlayer(id);
    if (this.phase !== PHASE.INTRO || !sv || sv.done) return { error: 'The dealer is not giving directions.' };
    if (!p || p.isBot || p.seat == null || !p.connected) return { error: 'Only the people at the table can vote.' };
    if (on) sv.votes.add(id); else sv.votes.delete(id);
    this._checkSkip();
    return { error: null };
  }

  // ---------------------------------------------------------------- game
  async _runGame(token) {
    const entry = getGame(this.gameId) || getGame('holdem');
    const game = entry.impl;
    const holdem = entry.id === 'holdem';
    const house = !!entry.house;
    try {
      this.phase = PHASE.INTRO;
      this.round = 0;
      this.pot = 0;
      this.ante = 0;
      for (const p of this.seated()) {
        p.status = STATUS.PLAYING;
        // your money goes on the table; the house holds its stake for you
        p.stake = p.bank;
        p.balance = p.bank;
        p.bank = TABLE.STARTING_BALANCE;
        p.ready = false;
        p.place = null;
        p.roundsSurvived = 0;
        p.card = null;
        p.revealed = false;
        p.peeked = false;
        p.cards = null;
        p.shown = false;
      }
      this.night = entry.night ? new entry.night(this) : holdem ? new HoldemNight(this) : null;
      this._emit({ type: 'phase', phase: this.phase });
      await this._wait(600, token);

      // the dealer's directions: a majority of the people at the table can
      // vote to skip them (skipVote; see voteSkip)
      this.skipVote = { votes: new Set(), done: false, wake: null };
      this._markDirty();
      await this._directions(entry, token);
      if (this.skipVote.done) {
        const d = this._say('skipped', {});
        await this._wait(Math.min(d, 1800), token);
      }
      this.skipVote = null;

      this.phase = PHASE.PLAYING;
      this._emit({ type: 'phase', phase: this.phase });

      if (this.night) await this.night.run(token);
      else while (this.alive().length > 1) await this._playRound(game, token);

      // the house games: everyone still breathing after the last hand walks
      // out with what is in front of them, richest first
      if (house) await this._houseSurvivors(token);
      const winner = house ? null : this.alive()[0] || null;
      if (winner) {
        winner.status = STATUS.WINNER;
        winner.place = 1;
        winner.balance += this.pot + (this.night ? this.night.carry : 0);
        if (this.night) this.night.carry = 0;
        this.pot = 0;
        // the survivor walks out with everything in front of them
        winner.bank = cleanMoney(this.night && this.night.bankFor ? this.night.bankFor(winner) : winner.balance);
        winner.stake = null;
        winner.wins += 1;
        this._emit({ type: 'winner', playerId: winner.id, seat: winner.seat, username: winner.username, amount: winner.balance });
        await this._wait(900, token);
        await this._sayWait('winner', { name: winner.username }, winner.seat, token);
        await this._sayWait('winnerTail', {}, null, token);
      }
      this.phase = PHASE.ENDED;
      for (const p of this.seated()) p.gamesPlayed += 1;
      this._emit({
        type: 'game_over',
        rounds: this.round,
        results: this.seated()
          .sort((a, b) => (a.place || 99) - (b.place || 99))
          .map((p) => ({ playerId: p.id, username: p.username, place: p.place, rounds: p.roundsSurvived, balance: p.balance, stake: p.stake, bank: p.bank, survived: p.status === STATUS.WINNER })),
      });
      await this._wait(2500, token);
      await this._sayWait('rematch', {}, null, token);
      this._resetToLobby();
    } catch (e) {
      if (e !== ABORT) throw e;
    }
  }

  async _houseSurvivors(token) {
    const alive = this.alive().sort((a, b) => b.balance - a.balance || a.seat - b.seat);
    if (!alive.length) { await this._sayWait('houseNobody', {}, null, token); return; }
    await this._sayWait('houseSurvivors', {}, null, token);
    alive.forEach((p, i) => {
      p.status = STATUS.WINNER;
      p.place = i + 1;
      p.bank = cleanMoney(p.balance);
      p.stake = null;
      p.wins += 1;
    });
    for (const p of alive) {
      this._emit({ type: 'winner', playerId: p.id, seat: p.seat, username: p.username, amount: p.balance, survived: true, game: this.gameId });
      await this._wait(700, token);
      await this._sayWait('houseSurvivor', { name: p.username, amount: dollars(p.balance) }, p.seat, token);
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
      p.peeked = false;
    }
    this._emit({ type: 'deal', order: live.map((p) => p.seat) });
    await this._sayWait('deal', {}, null, token);

    // Reveal phase.
    const deadline = this.now() + TABLE.REVEAL_TIMEOUT_MS;
    this.awaiting = { action: 'reveal', deadline };
    this._emit({ type: 'awaiting', action: 'reveal', deadline });
    this._say('reveal', {});
    for (const p of live) {
      if (p.isBot) {
        // the house players look before they turn, like anyone would
        const peekAt = 500 + this.rng.next() * 1500;
        this._timer(() => this.action(p.id, { type: 'peek' }), peekAt);
        this._timer(() => this.action(p.id, { type: 'reveal' }), peekAt + 1400 + this.rng.next() * 2600);
      }
      // nobody waits on a dropped player: their card turns itself
      else if (!p.connected) this._timer(() => this.action(p.id, { type: 'reveal' }), 2000);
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

    await this._eliminateBroke(token);
    for (const p of this.players) { p.card = null; p.revealed = false; p.peeked = false; }
    this._emit({ type: 'clear' });
    await this._wait(700, token);
  }

  // Everyone with nothing left is settled, one at a time.
  async _eliminateBroke(token) {
    const broke = this.alive().filter((p) => p.balance <= 0).sort((a, b) => a.seat - b.seat);
    for (const p of broke) {
      const place = this.alive().length;
      p.status = STATUS.ELIMINATED;
      p.place = place;
      p.card = null;
      this._emit({ type: 'eliminated', playerId: p.id, seat: p.seat, username: p.username, place });
      // the dealer takes up the revolver, aims and fires (clients play it out)
      await this._wait(TABLE.EXECUTION_MS, token);
      await this._sayWait('elimination', { name: p.username }, p.seat, token);
    }
    const remaining = this.alive().length;
    if (broke.length && remaining > 1) await this._sayWait('survivors', { count: remaining }, null, token);
    return broke.length;
  }

  _reveal(p) {
    p.revealed = true;
    p.peeked = true;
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
    if (this.night) return act.type === 'peek' ? this.night.peek(id) : { error: null };
    if (act.type === 'peek') {
      // lift the corner of your own card: everyone sees you look, nobody
      // else sees what. Any time you hold an unturned card.
      if (p.status !== STATUS.PLAYING || !p.card || p.revealed || p.peeked) return { error: null };
      p.peeked = true;
      this._emit({ type: 'peek', playerId: p.id, seat: p.seat, index: 0 });
      return { ok: true };
    }
    if (act.type === 'reveal') {
      if (!this.awaiting || this.awaiting.action !== 'reveal') return { error: null };
      if (p.status !== STATUS.PLAYING || !p.card || p.revealed) return { error: null };
      this._reveal(p);
      this._checkRevealDone();
      return { ok: true };
    }
    return null;
  }

  _resetToLobby() {
    this.night = null;
    this.awaiting = null;
    this.phase = PHASE.LOBBY;
    this.round = 0;
    this.ante = 0;
    this.pot = 0;
    this.countdownEnd = 0;
    for (const p of this.players) {
      p.balance = p.bank;
      p.stake = null;
      p.card = null;
      p.cards = null;
      p.shown = false;
      p.revealed = false;
      p.peeked = false;
      p.place = null;
      p.roundsSurvived = 0;
      p.lean = false;
      p.ready = p.isBot;
      p.status = p.seat == null ? STATUS.STANDING : p.isBot ? STATUS.READY : STATUS.WAITING;
    }
    // anyone who dropped during the night and never came back leaves now
    for (const p of this.players.slice()) if (!p.isBot && !p.connected && !p.graceTimer) this.removePlayer(p.id, { forfeit: false });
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
