// Network: the single seam between the client and wherever tables live.
// Every transport speaks the same message protocol (shared/constants MSG),
// so the rest of the client never knows how it is connected.
//
//   ArkaTransport   — on Arka: real players, Arka usernames, Arka rooms
//                     (public, private codes, invites). Also Arka's local
//                     test mode: tabs of one browser play together.
//   WsTransport     — our own Node server (server/server.js), fully
//                     server-authoritative, with in-game room codes.
//   LocalTransport  — offline: you and clearly labelled HOUSE players.
import { Emitter } from '../core/events.js';
import { MSG, TABLE } from '../../shared/constants.js';
import { TableEngine } from '../../shared/tableEngine.js';
import { createRng, makeId } from '../../shared/rng.js';
import { ArkaTransport } from './arkaTransport.js';
import { cleanMoney } from '../../shared/bots.js';
import { nextTableName, lobbyGame } from '../../shared/lobbies.js';

// ---------------------------------------------------------------- local
export class LocalTransport extends Emitter {
  constructor() {
    super();
    this.kind = 'offline';
    this.caps = { kind: 'offline', inGameRooms: true, room: null, invite: false, platformNames: false, lobbies: false, newTables: true };
    this.rng = createRng();
    this.playerId = makeId(this.rng, 10);
    this.profile = {};
    this.engine = null;
  }
  async connect() {
    queueMicrotask(() => {
      this.emit('message', { t: MSG.WELCOME, playerId: this.playerId, offline: true });
      this.emit('message', { t: MSG.PRESENCE, online: 1, tables: 0, offline: true });
    });
    return true;
  }
  _deliver(msg) { this.emit('message', msg); }
  // offline, the only soul online is you
  publishMoney({ money, name, characterId }) {
    this._deliver({ t: MSG.LEADERBOARD, scope: 'offline', entries: [{ id: this.playerId, name: name || 'You', money: cleanMoney(money), characterId, me: true }] });
  }
  _openTable({ isPrivate, seats, game }) {
    this._closeTable();
    const engine = new TableEngine({
      rng: createRng(),
      isPrivate,
      seats,
      gameId: game,
      code: isPrivate ? 'SOLO' : null,
      name: isPrivate ? 'PRIVATE' : nextTableName(lobbyGame(game), []),
      autoStart: !isPrivate,
      autoSeat: true,
      autoFill: isPrivate ? null : { firstDelay: 1800, interval: 1700 },
      onEvent: (e) => this._deliver({ t: MSG.EVENT, e }),
      onState: () => this.engine === engine && this._deliver({ t: MSG.STATE, s: engine.snapshotFor(this.playerId) }),
    });
    this.engine = engine;
    const res = engine.addPlayer({ ...this.profile, id: this.playerId });
    if (res.error) return this._deliver({ t: MSG.ERROR, message: res.error });
    this._deliver({ t: MSG.JOINED, playerId: this.playerId, tableId: engine.id, code: engine.code, isPrivate, online: false, name: engine.name, game: engine.gameId });
    this._deliver({ t: MSG.STATE, s: engine.snapshotFor(this.playerId) });
  }
  _closeTable() {
    if (!this.engine) return;
    this.engine.destroy();
    this.engine = null;
  }
  send(msg) {
    const e = this.engine;
    const err = (r) => r && r.error && this._deliver({ t: MSG.ERROR, message: r.error });
    switch (msg.t) {
      case MSG.HELLO: this.profile = msg.profile || {}; break;
      case MSG.QUICKPLAY: if (msg.profile) this.profile = msg.profile; this._openTable({ isPrivate: false, seats: TABLE.QUICKPLAY_SEATS, game: msg.game }); break;
      case MSG.CREATE_PRIVATE: if (msg.profile) this.profile = msg.profile; this._openTable({ isPrivate: true, seats: msg.seats, game: msg.game }); break;
      case MSG.CREATE_TABLE: if (msg.profile) this.profile = msg.profile; this._openTable({ isPrivate: false, seats: TABLE.QUICKPLAY_SEATS, game: msg.game }); break;
      case MSG.JOIN_PRIVATE: case MSG.JOIN_TABLE: this._deliver({ t: MSG.ERROR, message: 'Offline. The house plays alone tonight — start the server to join friends.' }); break;
      // offline, nobody else keeps a table: the list is empty
      case MSG.LOBBIES: this._deliver({ t: MSG.LOBBY_LIST, lobbies: [], scope: 'offline' }); break;
      case MSG.LEAVE: this._closeTable(); this._deliver({ t: MSG.LEFT }); break;
      case MSG.ACTION: e && err(e.handle(this.playerId, msg.action || {})); break;
      default: break;
    }
  }
}

// ---------------------------------------------------------------- websocket
function tabKey() {
  try {
    let k = sessionStorage.getItem('lastbet.key');
    if (!k) { k = 'p' + makeId(createRng(), 11); sessionStorage.setItem('lastbet.key', k); }
    return k;
  } catch { return 'p' + makeId(createRng(), 11); }
}
export class WsTransport extends Emitter {
  constructor(url) {
    super();
    this.kind = 'server';
    this.caps = { kind: 'server', inGameRooms: true, room: null, invite: false, platformNames: false, lobbies: true, newTables: true };
    this.url = url;
    this.ws = null;
  }
  connect(timeoutMs = 1200) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (ok) => { if (!done) { done = true; resolve(ok); } };
      try {
        this.ws = new WebSocket(this.url);
      } catch { return finish(false); }
      const timer = setTimeout(() => { try { this.ws.close(); } catch {} finish(false); }, timeoutMs);
      this.ws.onopen = () => { clearTimeout(timer); finish(true); };
      this.ws.onerror = () => { clearTimeout(timer); finish(false); };
      this.ws.onclose = () => { if (done) this.emit('closed'); };
      this.ws.onmessage = (ev) => {
        try { this.emit('message', JSON.parse(ev.data)); } catch {}
      };
    });
  }
  // the server lists everyone connected to it, richest first
  publishMoney({ money }) { this.send({ t: MSG.MONEY, money: cleanMoney(money) }); }
  send(msg) {
    // a per-tab key lets a reconnect (or a reload) reclaim the same chair
    if (msg.t === MSG.HELLO) msg = { ...msg, key: tabKey() };
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(msg));
  }
}

// ---------------------------------------------------------------- facade
const ARKA_BOARD = 'money';
function arkaKit() { return typeof window !== 'undefined' && window.Arka && window.Arka.kit ? window.Arka : null; }

export class Network extends Emitter {
  constructor() {
    super();
    this.transport = null;
    this.mode = 'offline';      // 'arka' | 'arka-test' | 'server' | 'offline'
    this.presence = { online: 1 };
    this.notice = '';
    this.leaderboard = { entries: [], scope: 'offline' }; // online players, richest first
    this.myMoney = null;        // what we last published: re-sent if the transport changes
    this.lobbies = [];          // every listed table (shared/lobbies.js lobbyFromSnapshot)
  }
  get caps() { return this.transport ? this.transport.caps : { kind: 'offline', inGameRooms: true }; }
  get online() { return this.mode !== 'offline'; }
  // the name the platform knows you by (Arka), if any
  get platformName() { return (this.transport && this.transport.myName) || null; }

  async init({ preferOnline = true } = {}) {
    const A = arkaKit();
    if (preferOnline && A && A.mode === 'arka') {
      // Running on Arka: Arka's servers carry the table.
      const t = new ArkaTransport(A);
      if (await t.connect()) return this._use(t, t.kind);
      this.notice = A.status === 'off' || A.status === 'login'
        ? 'Log in to Arka to play online. Until then, the house plays alone.'
        : 'Arka could not be reached. The house plays alone.';
    } else if (preferOnline && /^https?:$/.test(location.protocol)) {
      // Served by our own Node server? Then it is the authority.
      const ws = new WsTransport(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
      if (await ws.connect()) {
        ws.on('closed', () => {
          this.notice = 'Lost the house server. The house plays alone.';
          const local = new LocalTransport(); this._use(local, 'offline'); local.connect(); this.emit('mode', this.mode);
        });
        return this._use(ws, 'server');
      }
    }
    if (preferOnline && A && A.mode === 'local') {
      // Anywhere else, the Arka kit's test mode: tabs of this browser play together.
      const t = new ArkaTransport(A);
      if (await t.connect(2500)) return this._use(t, t.kind);
    }
    const local = new LocalTransport();
    this._use(local, 'offline');
    await local.connect();
    return this.mode;
  }
  _use(t, mode) {
    this.transport = t;
    this.mode = mode;
    t.on('message', (msg) => {
      if (t !== this.transport) return;
      if (msg.t === MSG.PRESENCE) { this.presence = msg; this.emit('presence', msg); }
      if (msg.t === MSG.LEADERBOARD) { this._setBoard(msg); return; }
      if (msg.t === MSG.LOBBY_LIST) { this.lobbies = Array.isArray(msg.lobbies) ? msg.lobbies : []; this.emit('lobbies', this.lobbies); return; }
      this.emit('message', msg);
    });
    if (this.myMoney) queueMicrotask(() => this.publishMoney(this.myMoney, true));
    this.lobbies = [];
    queueMicrotask(() => { this.emit('lobbies', this.lobbies); this.send(MSG.LOBBIES); });
    return mode;
  }
  _setBoard(msg) {
    const entries = (msg.entries || []).map((e) => ({ ...e, money: cleanMoney(e.money) }))
      .sort((a, b) => b.money - a.money || String(a.name).localeCompare(String(b.name)));
    this.leaderboard = { entries, scope: msg.scope || this.mode };
    this.emit('leaderboard', this.leaderboard);
  }
  // Your money, for the online leaderboard: { money, name, characterId }.
  publishMoney(entry, force = false) {
    const prev = this.myMoney;
    this.myMoney = { ...entry };
    if (!force && prev && prev.money === entry.money && prev.name === entry.name && prev.characterId === entry.characterId) return;
    if (this.transport && this.transport.publishMoney) this.transport.publishMoney(this.myMoney);
  }
  // ---- Arka's own leaderboard: the richest anyone has ever been here
  get hasArkaBoard() { const A = arkaKit(); return !!(A && A.leaderboard && (this.mode === 'arka' || this.mode === 'arka-test')); }
  submitRichest(money) {
    const A = arkaKit();
    if (!this.hasArkaBoard) return;
    const v = cleanMoney(money);
    if (v <= (this._submitted || 0)) return;
    this._submitted = v;
    try { Promise.resolve(A.leaderboard.submit(v, { board: ARKA_BOARD })).catch(() => { this._submitted = 0; }); } catch { this._submitted = 0; }
  }
  async richestEver(limit = 10) {
    const A = arkaKit();
    if (!this.hasArkaBoard) return null;
    try { return await A.leaderboard.top({ board: ARKA_BOARD, limit }); } catch { return null; }
  }
  send(t, data = {}) { this.transport && this.transport.send({ t, ...data }); }
  // Arka's own invite window (only on Arka).
  async invite() {
    const A = arkaKit();
    if (!A || !A.prompt || this.mode !== 'arka') return { done: false, reason: 'unavailable' };
    try { return await A.prompt.invite({ message: 'A chair is waiting at THE LAST BET.' }); } catch { return { done: false, reason: 'error' }; }
  }
}
