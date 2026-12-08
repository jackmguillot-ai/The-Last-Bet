// ArkaTransport: online tables on Arka (https://arkagames.fun), using only
// the documented multiplayer kit: Arka.on / send / sendTo / players / me /
// host / isHost / room / status / ready, and Arka.prompt.invite().
//
// Arka relays messages; it runs no game code. Following Arka's own advice
// ("let the host decide things like scores and who won"), exactly one
// player's browser, Arka's host, runs the authoritative TableEngine:
//
//   every player ──lb:hello / lb:act / lb:bye──▶ host (TableEngine)
//   host ──lb:sync (events + public snapshot, all hidden cards masked)──▶ everyone
//   host ──lb:card (your own cards only: high card's one, hold'em's two)──▶ that player
//
// Clients accept table data only when it comes from the current host, and
// they can only ask for things: sit, ready, chat, reveal... Cards, payouts
// and eliminations are decided by the engine. If the host leaves, Arka
// picks the next host, which rebuilds the table from the last public
// snapshot; everyone says hello again and keeps their chair.
//
// THE LEADERBOARD (online players and their money) rides on the kit's
// shared room state: each player keeps one key, "lb:<their Arka id>", with
// their money; everyone lists the players Arka says are in the room right
// now, richest first. Names come from Arka's own roster. The host sweeps out
// the keys of players who have gone.
//
// Outside Arka the same kit runs in "local test mode": tabs of the same
// browser play together through BroadcastChannel, which is how this is
// tested. The room is then "local"; add #public to the URL to test the
// public-table rules.
import { Emitter } from '../core/events.js';
import { MSG, TABLE } from '../../shared/constants.js';
import { TableEngine } from '../../shared/tableEngine.js';
import { cleanMoney } from '../../shared/bots.js';
import { createRng, makeId } from '../../shared/rng.js';

const T = {
  HELLO: 'lb:hello', ACT: 'lb:act', BYE: 'lb:bye',
  SYNC: 'lb:sync', CARD: 'lb:card', JOINED: 'lb:joined', ERR: 'lb:err', REKEY: 'lb:rekey',
};
const SYNC_GAP_MS = 140;        // host batches events + state: at most ~7 messages a second
const WATCHDOG_MS = 9000;       // no word from the host for this long: say hello again

const cleanName = (n) => String(n || 'Player').replace(/\s*\(you\)\s*$/i, '').trim() || 'Player';

function sessionKey(fresh = false) {
  // Per tab (survives a reload, so a refresh reconnects to the same chair).
  try {
    let k = fresh ? null : sessionStorage.getItem('lastbet.key');
    if (!k) { k = 'p' + makeId(createRng(), 11); sessionStorage.setItem('lastbet.key', k); }
    return k;
  } catch { return 'p' + makeId(createRng(), 11); }
}

export class ArkaTransport extends Emitter {
  constructor(arka) {
    super();
    this.A = arka;
    this.kind = arka.mode === 'arka' ? 'arka' : 'arka-test';
    this.key = sessionKey();
    this.profile = {};
    this.member = false;        // am I at the table (seated or standing)?
    this.wantMember = false;    // asked to join, waiting for the host
    this.lastSeat = null;
    this.pub = null;            // last public snapshot from the host
    this.myCard = null;         // { round, card } from the host, for me only
    this.lastSyncAt = 0;
    // host-side
    this.engine = null;
    this.keyOfPeer = new Map();
    this.peerOfKey = new Map();
    this.outEvents = [];
    this.syncTimer = null;
    this.lastSummary = '';
    this.lbMine = null;         // { m: money, c: characterId } as last published
  }

  get room() {
    const r = String(this.A.room || '');
    const isPublic = r === 'public' || (this.kind === 'arka-test' && /(^|#)public\b/i.test(location.hash));
    return { code: isPublic ? null : (r === 'local' ? 'LOCAL' : r.toUpperCase()), isPublic };
  }
  get myName() { return this.A.me ? cleanName(this.A.me.name) : null; }
  get caps() {
    return { kind: this.kind, inGameRooms: false, room: this.room, invite: this.kind === 'arka', platformNames: true };
  }

  // ---------------------------------------------------------------- connect
  async connect(timeoutMs = 5000) {
    const A = this.A;
    const ok = await new Promise((resolve) => {
      if (A.status === 'online') return resolve(true);
      const t = setTimeout(() => resolve(false), timeoutMs);
      A.on('status', (s) => { if (s === 'online') { clearTimeout(t); resolve(true); } else if (s === 'off' || s === 'login' || s === 'offline') { clearTimeout(t); resolve(false); } });
    });
    if (!ok) return false;

    A.on(T.HELLO, (d, from) => this.engine && this._hostHello(d, from));
    A.on(T.ACT, (d, from) => this.engine && this._hostAct(d, from));
    A.on(T.BYE, (d, from) => this.engine && this._hostBye(from.id));
    A.on(T.SYNC, (d, from) => this._fromHost(from) && this._onSync(d));
    A.on(T.CARD, (d, from) => this._fromHost(from) && this._onCard(d));
    A.on(T.JOINED, (d, from) => this._fromHost(from) && this._onJoined(d));
    A.on(T.ERR, (d, from) => this._fromHost(from) && this.emit('message', { t: MSG.ERROR, message: String(d && d.message || '') }));
    A.on(T.REKEY, (d, from) => { if (this._fromHost(from)) { this.key = sessionKey(true); this._hello(); } });
    A.on('leave', (p) => { if (this.engine) this._hostPeerGone(p.id); this._presence(); this._leaderboard(); });
    A.on('join', () => { this._presence(); this._leaderboard(); });
    A.on('players', () => { this._presence(); this._leaderboard(); });
    A.on('host', (h, isMe) => { this._onHostChange(isMe); this._leaderboard(); });
    A.on('state', () => this._leaderboard());
    A.on('status', (s) => { if (s === 'online') { this._publishMine(); if (this.member || this.wantMember) this._hello(); } });

    // In local test mode a new tab briefly believes it is the host until it
    // hears the other tabs (their heartbeat is once a second), so wait.
    if (A.isHost) setTimeout(() => { if (A.isHost && !this.engine) this._becomeHost(); }, this.kind === 'arka-test' ? 1300 : 0);
    this._watchdog = setInterval(() => {
      if ((this.member || this.wantMember) && !A.isHost && Date.now() - this.lastSyncAt > WATCHDOG_MS) this._hello();
    }, 3000);
    queueMicrotask(() => {
      this.emit('message', { t: MSG.WELCOME, playerId: this.key });
      this._presence();
    });
    return true;
  }

  _fromHost(from) { const h = this.A.host; return !!(from && h && from.id === h.id); }

  _toHost(type, data) {
    if (this.A.isHost) {
      // the host is also a player: its own intents go straight to the engine
      const me = this.A.me;
      if (this.engine) queueMicrotask(() => this._dispatchLocal(type, data, { id: me.id, name: me.name }));
    } else if (this.A.host) {
      this.A.sendTo(this.A.host.id, type, data);
    }
  }
  _dispatchLocal(type, data, from) {
    if (type === T.HELLO) this._hostHello(data, from);
    else if (type === T.ACT) this._hostAct(data, from);
    else if (type === T.BYE) this._hostBye(from.id);
  }

  // ---------------------------------------------------------------- client side
  send(msg) {
    switch (msg.t) {
      case MSG.HELLO: this.profile = msg.profile || {}; break;
      case MSG.QUICKPLAY: case MSG.CREATE_PRIVATE: case MSG.JOIN_PRIVATE:
        if (msg.profile) this.profile = msg.profile;
        this.game = msg.game || null;
        this.wantMember = true;
        this._hello();
        break;
      case MSG.LEAVE:
        this._toHost(T.BYE, { key: this.key });
        this.member = false; this.wantMember = false; this.myCard = null; this.lastSeat = null;
        this.emit('message', { t: MSG.LEFT });
        break;
      case MSG.ACTION:
        if (this.member) this._toHost(T.ACT, { key: this.key, action: msg.action || {} });
        break;
      default: break;
    }
  }

  _hello() {
    if (!this.A.online) return;
    const p = this.profile || {};
    this._toHost(T.HELLO, {
      key: this.key,
      profile: { characterId: p.characterId, wins: p.wins, gamesPlayed: p.gamesPlayed, money: p.money },
      seat: this.lastSeat,
      game: this.game || null,
    });
  }

  _onJoined(d) {
    if (!d || d.key !== this.key) return;
    const wasMember = this.member;
    this.member = true;
    this.wantMember = false;
    this.lastSyncAt = Date.now();
    if (!wasMember) {
      const r = this.room;
      this.emit('message', { t: MSG.JOINED, playerId: this.key, tableId: 'arka:' + (this.A.room || ''), code: r.code, isPrivate: !r.isPublic, online: true });
    }
    if (this.pub) this._deliverState();
  }

  _onSync(d) {
    if (!d || !d.s) return;
    this.lastSyncAt = Date.now();
    this.pub = d.s;
    const mine = d.s.players.find((p) => p.id === this.key);
    if (mine) this.lastSeat = mine.seat;
    if (this.member && !mine && !this.wantMember) {
      // the host no longer lists us (removed after a long drop): rejoin standing
      this.wantMember = true; this._hello();
    }
    if (this.member) for (const e of d.events || []) this.emit('message', { t: MSG.EVENT, e });
    if (this.member) this._deliverState();
    this._presence();
  }

  _onCard(d) {
    if (!d || d.key !== this.key) return;
    this.myCard = Array.isArray(d.cards) ? { hand: d.hand, cards: d.cards } : { round: d.round, card: d.card };
    if (this.member && this.pub) this._deliverState();
  }

  // public snapshot + my own cards (if they are for the hand being played)
  _deliverState() {
    const s = this.pub, mine = this.myCard;
    let poker = s.poker;
    const players = s.players.map((p) => {
      if (p.id !== this.key) return p;
      if (p.card && p.card.hidden && mine && mine.card && mine.round === s.round) return { ...p, card: mine.card };
      if (p.cards && p.cards.some((c) => c.hidden) && mine && mine.cards && poker && mine.hand === poker.handNo) {
        const cards = p.cards.map((c, i) => (c.hidden ? mine.cards[i] : c));
        poker = { ...poker, seats: poker.seats.map((x) => (x.playerId === this.key ? { ...x, cards } : x)) };
        return { ...p, cards };
      }
      return p;
    });
    this.emit('message', { t: MSG.STATE, s: { ...s, poker, players } });
  }

  _presence() {
    const r = this.room;
    const summary = this.pub ? {
      seats: this.pub.seats, seated: this.pub.players.filter((p) => p.seat != null).length,
      members: this.pub.players.length, phase: this.pub.phase,
      host: (this.pub.players.find((p) => p.id === this.pub.hostId) || {}).username || null,
    } : null;
    this.emit('message', { t: MSG.PRESENCE, online: this.A.players.length, tables: 1, room: r, summary, mode: this.kind });
  }

  // ---------------------------------------------------------------- leaderboard
  // what you carry now (the table's figure while you play, your wallet otherwise)
  publishMoney({ money, characterId }) {
    this.lbMine = { m: cleanMoney(money), c: characterId || null };
    this._publishMine();
    this._leaderboard();
  }
  _lbKey(id) { return 'lb:' + id; }
  _publishMine() {
    const A = this.A, mine = this.lbMine;
    if (!mine || !A.online || !A.me) return;
    const k = this._lbKey(A.me.id), cur = (A.state || {})[k];
    if (cur && cur.m === mine.m && cur.c === mine.c) return;
    A.setState({ [k]: { m: mine.m, c: mine.c } });
  }
  _leaderboard() {
    const A = this.A;
    if (!A.online) return;
    const st = A.state || {}, meId = A.me && A.me.id;
    // a full state from the host can arrive without our own key yet: put it back
    if (this.lbMine && meId && !(st[this._lbKey(meId)] && st[this._lbKey(meId)].m === this.lbMine.m)) {
      clearTimeout(this._lbRepub);
      this._lbRepub = setTimeout(() => this._publishMine(), 250);
    }
    const entries = [];
    for (const p of A.players) {
      const v = p.id === meId && this.lbMine ? this.lbMine : st[this._lbKey(p.id)];
      if (!v) continue;
      entries.push({ id: p.id, name: cleanName(p.name), money: cleanMoney(v.m), characterId: v.c || null, me: p.id === meId });
    }
    // the host sweeps out anyone who has left the room
    if (A.isHost) {
      const here = new Set(A.players.map((p) => this._lbKey(p.id)));
      const gone = Object.keys(st).filter((k) => k.startsWith('lb:') && !here.has(k));
      if (gone.length) A.setState(Object.fromEntries(gone.map((k) => [k, null])));
    }
    const r = this.room;
    this.emit('message', { t: MSG.LEADERBOARD, entries, scope: this.kind === 'arka' ? (r.isPublic ? 'Arka public room' : `Arka room ${r.code}`) : 'Arka test room' });
  }

  _onHostChange(isMe) {
    if (isMe && !this.engine) this._becomeHost();
    else if (!isMe && this.engine) { this.engine.destroy(); this.engine = null; }
    // tell the (new) host we are still here, so we keep our chair
    if (this.member || this.wantMember) setTimeout(() => this._hello(), isMe ? 0 : 300 + Math.random() * 400);
    this._presence();
  }

  // ---------------------------------------------------------------- host side
  _becomeHost() {
    const r = this.room;
    const opts = {
      rng: createRng(),
      isPrivate: !r.isPublic,
      code: r.code,
      seats: TABLE.QUICKPLAY_SEATS,
      autoStart: true,
      allowBots: !r.isPublic,      // labelled HOUSE players, private tables only, host's choice
      onEvent: (e) => this._hostEvent(e),
      onState: () => this._hostScheduleSync(),
    };
    this.keyOfPeer.clear(); this.peerOfKey.clear();
    this.engine = this.pub ? TableEngine.restore(this.pub, opts) : new TableEngine(opts);
    if (this.pub) {
      // nobody holds a card any more; let everyone know
      this.myCard = null;
    }
    this._hostScheduleSync();
    if (this.member || this.wantMember) this._hello();
  }

  _peerAlive(peerId) { return this.A.players.some((p) => p.id === peerId); }

  _hostHello(d, from) {
    const e = this.engine;
    if (!d || typeof d.key !== 'string' || d.key.length > 40) return;
    const key = d.key;
    // a duplicated tab carries the same key: give the newcomer its own
    const owner = this.peerOfKey.get(key);
    if (owner && owner !== from.id && this._peerAlive(owner)) return this._reply(from.id, T.REKEY, {});
    const oldKey = this.keyOfPeer.get(from.id);
    if (oldKey && oldKey !== key) { this.peerOfKey.delete(oldKey); }
    this.keyOfPeer.set(from.id, key);
    this.peerOfKey.set(key, from.id);

    const profile = { ...(d.profile || {}), id: key, username: cleanName(from.name) };
    const known = !!e.getPlayer(key);
    // the first living player into an empty room chooses what it plays
    if (!known && typeof d.game === 'string') e.preferGame(d.game);
    const res = e.addPlayer(profile);
    if (res.error) return this._reply(from.id, T.ERR, { message: res.error });
    // after a host hand-over, put people back in the chair they had
    if (!known && Number.isInteger(d.seat) && e.getPlayer(key).seat == null) e.sit(key, d.seat);
    this._reply(from.id, T.JOINED, { key });
    // a reconnect in the middle of a round gets its cards back
    this._sendPrivate(key, from.id);
    this._hostScheduleSync();
  }

  _hostAct(d, from) {
    const key = this.keyOfPeer.get(from.id);
    if (!key || !d || d.key !== key) return; // only your own key, from your own connection
    const res = this.engine.handle(key, d.action);
    if (res && res.error) this._reply(from.id, T.ERR, { message: res.error });
  }

  _hostBye(peerId) {
    const key = this.keyOfPeer.get(peerId);
    if (!key) return;
    this.keyOfPeer.delete(peerId); this.peerOfKey.delete(key);
    this.engine.removePlayer(key, { forfeit: true });
  }

  _hostPeerGone(peerId) {
    const key = this.keyOfPeer.get(peerId);
    if (!key) return;
    this.keyOfPeer.delete(peerId);
    if (this.peerOfKey.get(key) === peerId) this.peerOfKey.delete(key);
    this.engine.disconnect(key);
  }

  _reply(peerId, type, data) {
    if (peerId === (this.A.me && this.A.me.id)) {
      const fakeHost = { id: peerId };
      queueMicrotask(() => {
        if (type === T.JOINED) this._onJoined(data);
        else if (type === T.CARD) this._onCard(data);
        else if (type === T.ERR) this.emit('message', { t: MSG.ERROR, message: data.message });
        else if (type === T.REKEY) { this.key = sessionKey(true); this._hello(); }
        void fakeHost;
      });
    } else {
      this.A.sendTo(peerId, type, data);
    }
  }

  _hostEvent(e) {
    this.outEvents.push(e);
    if (e.type === 'deal') {
      // each player's cards go to that player alone
      for (const p of this.engine.alive()) {
        if (p.isBot) continue;
        const peer = this.peerOfKey.get(p.id);
        if (peer) this._sendPrivate(p.id, peer);
      }
    }
    this._hostScheduleSync();
  }

  // what only this player may see: high card's card, or hold'em's two
  _sendPrivate(key, peer) {
    const e = this.engine, p = e.getPlayer(key);
    if (!p) return;
    if (e.night) {
      const priv = e.night.privateFor(key);
      if (priv) this._reply(peer, T.CARD, { key, hand: priv.handNo, cards: priv.cards });
    } else if (p.card) this._reply(peer, T.CARD, { key, round: e.round, card: { ...p.card } });
  }

  _hostScheduleSync() {
    if (this.syncTimer || !this.engine) return;
    const wait = Math.max(0, SYNC_GAP_MS - (Date.now() - (this._lastSent || 0)));
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      if (!this.engine) return;
      this._lastSent = Date.now();
      const data = { events: this.outEvents.splice(0), s: this.engine.snapshotFor(null) };
      this.A.send(T.SYNC, data);
      this._onSync(data); // the host sees exactly what everyone else sees
    }, wait);
  }
}
