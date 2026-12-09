// ArkaTransport: online tables on Arka (https://arkagames.fun), using only
// the documented multiplayer kit: Arka.on / send / sendTo / players / me /
// host / isHost / room / status / ready, and Arka.prompt.invite().
//
// Arka relays messages; it runs no game code. Following Arka's own advice
// ("let the host decide things like scores and who won"), exactly one
// player's browser, Arka's host, runs the authoritative tables:
//
//   every player ──lb:hello / lb:act / lb:bye──▶ host (one TableEngine per table)
//   host ──lb:sync (events + public snapshots, all hidden cards masked)──▶ everyone
//   host ──lb:card (your own cards only, for your table)──▶ that player
//
// LOBBIES. One Arka room holds any number of tables, each playing one game:
// Hold'em tables, baccarat tables, blackjack tables. Quick play sits you at a
// table of the game you chose that is still waiting for players, or opens a
// new one; the LOBBIES screen lists every table with people at it and joins
// the one you pick (one mid-night is joined standing, to watch, with a chair
// when the night ends). A table nobody is at any more is closed.
//
// Every player hears every table's public snapshot (one batched lb:sync, at
// most ~7 a second, carrying only the tables that changed). That is what the
// lobby list is drawn from, and it is why a host hand-over loses no table:
// if the host leaves, Arka picks the next host, which rebuilds every table
// from the last public snapshots; everyone says hello again to their own
// table and keeps their chair. Events and cards are only taken from your
// own table.
//
// Clients accept table data only when it comes from the current host, and
// they can only ask for things: sit, ready, chat, reveal... Cards, payouts
// and eliminations are decided by the engine.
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
import { lobbyFromSnapshot, pickLobby, nextTableName, lobbyGame, sortLobbies } from '../../shared/lobbies.js';

const T = {
  HELLO: 'lb:hello', ACT: 'lb:act', BYE: 'lb:bye', WANT: 'lb:want',
  SYNC: 'lb:sync', CARD: 'lb:card', JOINED: 'lb:joined', ERR: 'lb:err', REKEY: 'lb:rekey',
};
const SYNC_GAP_MS = 140;        // host batches events + state: at most ~7 messages a second
const BEAT_MS = 3000;           // the host names the live tables at least this often
const WATCHDOG_MS = 9000;       // no word from the host for this long: say hello again
const CLOSED = 'That table has closed.';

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
    this.tableId = null;        // the table I am at (seated or standing)
    this.want = null;           // { mode: quick|join|create|resume, table, game, seats } while asking
    this.lastSeat = null;
    this.pubs = new Map();      // every table's last public snapshot, from the host
    this.myCard = null;         // { table, round, card } or { table, hand, cards }, for me only
    this.myChamber = null;      // THE CHAMBER: { table, nid, pullNo, bid, sealed, peek, whisper, pending }
    this.lastSyncAt = 0;
    // host-side
    this.tables = new Map();    // id -> TableEngine
    this.keyOfPeer = new Map();
    this.peerOfKey = new Map();
    this.tableOfKey = new Map();
    this.askOfKey = new Map();  // key -> the request id that put them at their table
    this.outEvents = new Map(); // table id -> events not yet sent
    this.dirty = new Set();
    this.gone = new Set();
    this.sendAll = false;
    this.syncTimer = null;
    this.lbMine = null;         // { m: money, c: characterId } as last published
  }

  get member() { return !!this.tableId; }
  get pub() { return this.tableId ? this.pubs.get(this.tableId) || null : null; }
  get room() {
    const r = String(this.A.room || '');
    const isPublic = r === 'public' || (this.kind === 'arka-test' && /(^|#)public\b/i.test(location.hash));
    return { code: isPublic ? null : (r === 'local' ? 'LOCAL' : r.toUpperCase()), isPublic };
  }
  get myName() { return this.A.me ? cleanName(this.A.me.name) : null; }
  get caps() {
    return { kind: this.kind, inGameRooms: false, room: this.room, invite: this.kind === 'arka', platformNames: true, lobbies: true, newTables: !this.room.isPublic };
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

    A.on(T.HELLO, (d, from) => this._isHost() && this._hostHello(d, from));
    A.on(T.ACT, (d, from) => this._isHost() && this._hostAct(d, from));
    A.on(T.BYE, (d, from) => this._isHost() && this._hostBye(from.id, d));
    A.on(T.WANT, () => this._isHost() && this._wantAll());
    A.on(T.SYNC, (d, from) => this._fromHost(from) && this._onSync(d));
    A.on(T.CARD, (d, from) => this._fromHost(from) && this._onCard(d));
    A.on(T.JOINED, (d, from) => this._fromHost(from) && this._onJoined(d));
    A.on(T.ERR, (d, from) => this._fromHost(from) && this._onErr(d));
    A.on(T.REKEY, (d, from) => { if (this._fromHost(from)) { this.key = sessionKey(true); this._hello(); } });
    A.on('leave', (p) => { if (this._isHost()) this._hostPeerGone(p.id); this._presence(); this._leaderboard(); });
    A.on('join', () => { if (this._isHost()) this._wantAll(); this._presence(); this._leaderboard(); });
    A.on('players', () => { this._presence(); this._leaderboard(); });
    A.on('host', (h, isMe) => { this._onHostChange(isMe); this._leaderboard(); });
    A.on('state', () => this._leaderboard());
    A.on('status', (s) => { if (s === 'online') { this._publishMine(); if (this.member || this.want) this._hello(); } });

    // In local test mode a new tab briefly believes it is the host until it
    // hears the other tabs (their heartbeat is once a second), so wait.
    if (A.isHost) setTimeout(() => { if (A.isHost && !this.hosting) this._becomeHost(); }, this.kind === 'arka-test' ? 1300 : 0);
    else setTimeout(() => this._toHost(T.WANT, {}), 400);
    this._watchdog = setInterval(() => {
      if ((this.member || this.want) && !A.isHost && Date.now() - this.lastSyncAt > WATCHDOG_MS) this._hello();
      if (this.hosting && Date.now() - (this._lastSent || 0) > BEAT_MS) this._hostScheduleSync();
    }, 1000);
    queueMicrotask(() => {
      this.emit('message', { t: MSG.WELCOME, playerId: this.key });
      this._presence();
      this._lobbies(true);
    });
    return true;
  }

  _isHost() { return !!this.hosting; }
  _fromHost(from) { const h = this.A.host; return !!(from && h && from.id === h.id); }

  _toHost(type, data) {
    if (this.A.isHost) {
      // the host is also a player: its own intents go straight to the tables
      const me = this.A.me;
      if (this.hosting) queueMicrotask(() => this._dispatchLocal(type, data, { id: me.id, name: me.name }));
    } else if (this.A.host) {
      this.A.sendTo(this.A.host.id, type, data);
    }
  }
  _dispatchLocal(type, data, from) {
    if (type === T.HELLO) this._hostHello(data, from);
    else if (type === T.ACT) this._hostAct(data, from);
    else if (type === T.BYE) this._hostBye(from.id, data);
  }

  // ---------------------------------------------------------------- client side
  send(msg) {
    switch (msg.t) {
      case MSG.HELLO: this.profile = msg.profile || {}; break;
      case MSG.QUICKPLAY: case MSG.JOIN_PRIVATE:
        if (msg.profile) this.profile = msg.profile;
        this._ask({ mode: 'quick', game: lobbyGame(msg.game) });
        break;
      case MSG.CREATE_PRIVATE: case MSG.CREATE_TABLE:
        if (msg.profile) this.profile = msg.profile;
        this._ask({ mode: 'create', game: lobbyGame(msg.game), seats: msg.seats });
        break;
      case MSG.JOIN_TABLE:
        if (msg.profile) this.profile = msg.profile;
        this._ask({ mode: 'join', table: String(msg.tableId || '') });
        break;
      case MSG.LOBBIES: this._lobbies(true); break;
      case MSG.LEAVE:
        this._toHost(T.BYE, { key: this.key, table: this.tableId });
        this.tableId = null; this.want = null; this.myCard = null; this.myChamber = null; this.lastSeat = null;
        this.emit('message', { t: MSG.LEFT });
        this._lobbies(true);
        break;
      case MSG.ACTION:
        if (this.member) this._toHost(T.ACT, { key: this.key, table: this.tableId, action: msg.action || {} });
        break;
      default: break;
    }
  }

  _ask(want) {
    // a request id: a repeated hello for the same request is answered, not re-run
    this.want = { ...want, n: makeId(createRng(), 8) };
    this.myCard = null; this.myChamber = null;
    this.lastSeat = null;
    this._hello();
  }

  _hello() {
    if (!this.A.online) return;
    const p = this.profile || {};
    // at a table already (a host hand-over, a reload): ask for the same chair
    const w = this.member ? { mode: 'resume', table: this.tableId } : this.want;
    if (!w) return;
    this._toHost(T.HELLO, {
      key: this.key,
      profile: { characterId: p.characterId, wins: p.wins, gamesPlayed: p.gamesPlayed, money: p.money },
      seat: this.lastSeat,
      ...w,
    });
  }

  _onJoined(d) {
    if (!d || d.key !== this.key || !d.table) return;
    if (!this.want && this.tableId !== d.table) return; // a late answer after we left
    const was = this.tableId;
    this.tableId = d.table;
    this.want = null;
    this.lastSyncAt = Date.now();
    if (was !== d.table) {
      const r = this.room;
      this.emit('message', { t: MSG.JOINED, playerId: this.key, tableId: d.table, code: r.code, isPrivate: !r.isPublic, online: true, name: d.name || null, game: d.game || null });
    }
    // the snapshot that lists us follows the answer; an older one would show a table without us
    if (this.pub && this.pub.players.some((p) => p.id === this.key)) this._deliverState();
  }

  _onErr(d) {
    const message = String(d && d.message || '');
    // a join that failed: stop asking
    if (this.want) this.want = null;
    else if (d && d.closed && this.tableId) { this.tableId = null; this.myCard = null; this.myChamber = null; }
    this.emit('message', { t: MSG.ERROR, message });
  }

  _onSync(d) {
    if (!d) return;
    this.lastSyncAt = Date.now();
    for (const id of d.gone || []) this.pubs.delete(id);
    const tables = d.t || {};
    for (const id of Object.keys(tables)) if (tables[id] && tables[id].s) this.pubs.set(id, tables[id].s);
    if (Array.isArray(d.live)) {
      const live = new Set(d.live);
      for (const id of [...this.pubs.keys()]) if (!live.has(id)) this.pubs.delete(id);
      // a table we have never heard in full (we came in late): ask for everything
      if (d.live.some((id) => !this.pubs.has(id)) && Date.now() - (this._wantAt || 0) > 2500 && !this.A.isHost) {
        this._wantAt = Date.now(); this._toHost(T.WANT, {});
      }
    }
    const id = this.tableId;
    if (id) {
      const mineT = tables[id];
      const closed = (d.gone || []).includes(id) || (Array.isArray(d.live) && !d.live.includes(id) && !mineT);
      if (closed) {
        // the host no longer has our table: ask for it once more (a new host
        // rebuilds it from what we saw); a definite "closed" sends us back
        if (!this.A.isHost && Date.now() - (this._resumeAt || 0) > 1500) { this._resumeAt = Date.now(); this._hello(); }
      } else if (mineT) {
        const s = mineT.s;
        const me = s.players.find((p) => p.id === this.key);
        if (me) this.lastSeat = me.seat;
        else if (!this.want && Date.now() - (this._resumeAt || 0) > 1500) { this._resumeAt = Date.now(); this._hello(); } // dropped after a long absence: back in, standing
        for (const e of mineT.ev || []) this.emit('message', { t: MSG.EVENT, e });
        this._deliverState();
      }
    }
    this._presence();
    this._lobbies();
  }

  _onCard(d) {
    if (!d || d.key !== this.key || d.table !== this.tableId) return;
    if (d.chamber && typeof d.chamber === 'object') {
      this.myChamber = { table: d.table, ...d.chamber };
      if (this.member && this.pub) this._deliverState();
      return;
    }
    this.myCard = Array.isArray(d.cards) ? { table: d.table, hand: d.hand, cards: d.cards } : { table: d.table, round: d.round, card: d.card };
    if (this.member && this.pub) this._deliverState();
  }

  // public snapshot + my own cards (if they are for the hand being played)
  _deliverState() {
    const s = this.pub;
    if (!s) return;
    const mine = this.myCard && this.myCard.table === this.tableId ? this.myCard : null;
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
    // THE CHAMBER: my sealed bid, PEEK and WHISPER, for this night
    let chamber = s.chamber;
    const mc = this.myChamber;
    if (chamber && mc && mc.table === this.tableId && mc.nid === chamber.nid) {
      const { table, ...mine } = mc;
      chamber = { ...chamber, mine: mine.pullNo === chamber.pullNo ? mine : null };
    }
    this.emit('message', { t: MSG.STATE, s: { ...s, poker, players, chamber } });
  }

  // every table in the room, for the LOBBIES screen (at most ~3 a second)
  _lobbies(now = false) {
    const fire = () => {
      this._lobbyTimer = null;
      const lobbies = sortLobbies([...this.pubs.values()].map(lobbyFromSnapshot).filter((l) => l && (l.humans > 0)));
      this.emit('message', { t: MSG.LOBBY_LIST, lobbies, scope: this.kind });
    };
    if (now) { clearTimeout(this._lobbyTimer); return fire(); }
    if (!this._lobbyTimer) this._lobbyTimer = setTimeout(fire, 300);
  }

  _presence() {
    const r = this.room;
    const list = [...this.pubs.values()];
    const summary = {
      tables: list.length,
      seated: list.reduce((n, s) => n + s.players.filter((p) => p.seat != null && !p.isBot).length, 0),
    };
    this.emit('message', { t: MSG.PRESENCE, online: this.A.players.length, tables: list.length, room: r, summary, mode: this.kind });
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
    if (isMe && !this.hosting) this._becomeHost();
    else if (!isMe && this.hosting) this._stopHosting();
    // tell the (new) host we are still here, so we keep our chair
    if (this.member || this.want) setTimeout(() => this._hello(), isMe ? 0 : 300 + Math.random() * 400);
    else if (!isMe) setTimeout(() => this._toHost(T.WANT, {}), 500);
    this._presence();
  }

  // ---------------------------------------------------------------- host side
  _tableOpts(id, extra = {}) {
    const r = this.room;
    return {
      rng: createRng(),
      id,
      isPrivate: !r.isPublic,
      code: r.code,
      seats: TABLE.QUICKPLAY_SEATS,
      autoStart: true,
      allowBots: !r.isPublic,      // labelled HOUSE players, private rooms only, the table host's choice
      onEvent: (e) => this._hostEvent(id, e),
      onState: () => this._dirty(id),
      ...extra,
    };
  }
  _becomeHost() {
    this.hosting = true;
    this.keyOfPeer.clear(); this.peerOfKey.clear(); this.tableOfKey.clear();
    this.tables.clear(); this.outEvents.clear(); this.dirty.clear(); this.gone.clear();
    // every table as everyone last saw it (a running night is called off)
    for (const [id, snap] of this.pubs) {
      if (!snap || !snap.players || !snap.players.some((p) => !p.isBot)) continue;
      const e = TableEngine.restore(snap, this._tableOpts(id, { seats: snap.seats }));
      this.tables.set(id, e);
      for (const p of e.players) if (!p.isBot) this.tableOfKey.set(p.id, id);
    }
    this.myCard = null; this.myChamber = null; // nobody holds a card any more
    this._wantAll();
    if (this.member || this.want) this._hello();
  }
  _stopHosting() {
    this.hosting = false;
    for (const e of this.tables.values()) e.destroy();
    this.tables.clear();
    clearTimeout(this.syncTimer); this.syncTimer = null;
  }

  _createTable(game, seats) {
    const id = makeId(createRng(), 10);
    const g = lobbyGame(game);
    const name = nextTableName(g, [...this.tables.values()].map((t) => t.name));
    const n = Number(seats) | 0;
    const e = new TableEngine(this._tableOpts(id, { gameId: g, name, seats: this.room.isPublic || !n ? TABLE.QUICKPLAY_SEATS : n }));
    this.tables.set(id, e);
    this._dirty(id);
    return e;
  }

  _peerAlive(peerId) { return this.A.players.some((p) => p.id === peerId); }

  _hostHello(d, from) {
    if (!d || typeof d.key !== 'string' || d.key.length > 40) return;
    const key = d.key;
    // a duplicated tab carries the same key: give the newcomer its own
    const owner = this.peerOfKey.get(key);
    if (owner && owner !== from.id && this._peerAlive(owner)) return this._reply(from.id, T.REKEY, {});
    const oldKey = this.keyOfPeer.get(from.id);
    if (oldKey && oldKey !== key) this.peerOfKey.delete(oldKey);
    this.keyOfPeer.set(from.id, key);
    this.peerOfKey.set(key, from.id);

    // which table
    const curId = this.tableOfKey.get(key);
    const cur = curId ? this.tables.get(curId) : null;
    let t = null;
    const mode = d.mode;
    // the same request again (its answer was lost): the same answer
    if (cur && d.n && this.askOfKey.get(key) === d.n && cur.getPlayer(key)) {
      return this._reply(from.id, T.JOINED, { key, table: cur.id, name: cur.name, game: cur.gameId });
    }
    if (mode === 'resume' || mode === 'join') {
      t = this.tables.get(String(d.table || '')) || null;
      if (!t) return this._reply(from.id, T.ERR, { message: CLOSED, closed: true });
    } else if (mode === 'create') {
      t = this._createTable(d.game, d.seats);
    } else {
      const lobbies = [...this.tables.values()].map((e) => lobbyFromSnapshot(e.snapshotFor(null)));
      const best = pickLobby(lobbies.filter((l) => l.id !== curId), d.game);
      t = best ? this.tables.get(best.id) : this._createTable(d.game);
    }
    // one table at a time: leaving the old one
    if (cur && cur !== t) { cur.removePlayer(key, { forfeit: true }); this.tableOfKey.delete(key); this._dirty(curId); }

    const profile = { ...(d.profile || {}), id: key, username: cleanName(from.name) };
    const known = !!t.getPlayer(key);
    const res = t.addPlayer(profile);
    if (res.error) { this._dirty(t.id); return this._reply(from.id, T.ERR, { message: res.error }); }
    // after a host hand-over, put people back in the chair they had
    if (!known && mode === 'resume' && Number.isInteger(d.seat) && t.getPlayer(key).seat == null) t.sit(key, d.seat);
    this.tableOfKey.set(key, t.id);
    if (d.n) this.askOfKey.set(key, d.n);
    this._reply(from.id, T.JOINED, { key, table: t.id, name: t.name, game: t.gameId });
    // a reconnect in the middle of a round gets its cards back
    this._sendPrivate(t, key, from.id);
    this._dirty(t.id);
  }

  _keyTable(peerId, d) {
    const key = this.keyOfPeer.get(peerId);
    if (!key || !d || d.key !== key) return null; // only your own key, from your own connection
    const id = this.tableOfKey.get(key);
    const t = id && this.tables.get(id);
    return t ? { key, t } : null;
  }

  _hostAct(d, from) {
    const k = this._keyTable(from.id, d);
    if (!k) return;
    const res = k.t.handle(k.key, d.action);
    if (res && res.error) this._reply(from.id, T.ERR, { message: res.error });
  }

  _hostBye(peerId, d) {
    const k = this._keyTable(peerId, d || { key: this.keyOfPeer.get(peerId) });
    if (!k) return;
    this.tableOfKey.delete(k.key);
    k.t.removePlayer(k.key, { forfeit: true });
    this._dirty(k.t.id);
  }

  _hostPeerGone(peerId) {
    const key = this.keyOfPeer.get(peerId);
    if (!key) return;
    this.keyOfPeer.delete(peerId);
    if (this.peerOfKey.get(key) === peerId) this.peerOfKey.delete(key);
    const id = this.tableOfKey.get(key), t = id && this.tables.get(id);
    if (t) t.disconnect(key);
  }

  _reply(peerId, type, data) {
    if (peerId === (this.A.me && this.A.me.id)) {
      queueMicrotask(() => {
        if (type === T.JOINED) this._onJoined(data);
        else if (type === T.CARD) this._onCard(data);
        else if (type === T.ERR) this._onErr(data);
        else if (type === T.REKEY) { this.key = sessionKey(true); this._hello(); }
      });
    } else {
      this.A.sendTo(peerId, type, data);
    }
  }

  _hostEvent(id, e) {
    if (!this.outEvents.has(id)) this.outEvents.set(id, []);
    this.outEvents.get(id).push(e);
    const t = this.tables.get(id);
    // a table's host changed its game: it is listed (and named) under the new one
    if (e.type === 'game' && t) t.name = nextTableName(e.game, [...this.tables.values()].filter((x) => x !== t).map((x) => x.name));
    // THE CHAMBER: a sealed bid, a PEEK, a WHISPER: to that player alone
    if (e.type === 'chamber_private' && t) {
      const peer = this.peerOfKey.get(e.playerId);
      if (peer) this._sendPrivate(t, e.playerId, peer);
    }
    if (e.type === 'deal' && t) {
      // each player's cards go to that player alone
      for (const p of t.alive()) {
        if (p.isBot) continue;
        const peer = this.peerOfKey.get(p.id);
        if (peer) this._sendPrivate(t, p.id, peer);
      }
    }
    this._dirty(id);
  }

  // what only this player may see: high card's card, or hold'em's two
  _sendPrivate(t, key, peer) {
    const p = t.getPlayer(key);
    if (!p) return;
    if (t.night) {
      const priv = t.night.privateFor(key);
      if (priv && priv.chamber) this._reply(peer, T.CARD, { key, table: t.id, chamber: priv.chamber });
      else if (priv) this._reply(peer, T.CARD, { key, table: t.id, hand: priv.handNo, cards: priv.cards });
    } else if (p.card) this._reply(peer, T.CARD, { key, table: t.id, round: t.round, card: { ...p.card } });
  }

  _dirty(id) { if (id) this.dirty.add(id); this._hostScheduleSync(); }
  _wantAll() { this.sendAll = true; this._hostScheduleSync(); }

  _hostScheduleSync() {
    if (this.syncTimer || !this.hosting) return;
    const wait = Math.max(0, SYNC_GAP_MS - (Date.now() - (this._lastSent || 0)));
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      if (!this.hosting) return;
      // a table nobody is at any more is closed
      for (const [id, e] of this.tables) {
        if (e.humans().length) continue;
        e.destroy(); this.tables.delete(id); this.outEvents.delete(id); this.dirty.delete(id); this.gone.add(id);
      }
      const t = {};
      const ids = this.sendAll ? [...this.tables.keys()] : [...this.dirty].filter((id) => this.tables.has(id));
      for (const id of ids) {
        t[id] = { s: this.tables.get(id).snapshotFor(null), ev: this.outEvents.get(id) || [] };
        this.outEvents.delete(id);
      }
      const data = { t, live: [...this.tables.keys()], gone: [...this.gone] };
      this.dirty.clear(); this.gone.clear(); this.sendAll = false;
      this._lastSent = Date.now();
      this.A.send(T.SYNC, data);
      this._onSync(data); // the host sees exactly what everyone else sees
    }, wait);
  }
}
