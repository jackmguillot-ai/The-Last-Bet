// Network: the single seam between the client and wherever tables live.
// Every transport speaks the same message protocol (shared/constants MSG),
// so the rest of the client never knows if it is offline or online.
//
//   LocalTransport  — hosts a TableEngine inside the browser (default).
//   WsTransport     — talks to server/server.js over WebSocket. Multiplayer
//                     is a later stage; this is the ready-made socket.
import { Emitter } from '../core/events.js';
import { MSG, TABLE } from '../../shared/constants.js';
import { TableEngine } from '../../shared/tableEngine.js';
import { createRng, makeId } from '../../shared/rng.js';

// ---------------------------------------------------------------- local
export class LocalTransport extends Emitter {
  constructor() {
    super();
    this.kind = 'local';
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
  _openTable({ isPrivate, seats }) {
    this._closeTable();
    const engine = new TableEngine({
      rng: createRng(),
      isPrivate,
      seats,
      code: isPrivate ? 'SOLO' : null,
      autoStart: !isPrivate,
      autoFill: isPrivate ? null : { firstDelay: 1800, interval: 1700 },
      onEvent: (e) => this._deliver({ t: MSG.EVENT, e }),
      onState: () => this.engine === engine && this._deliver({ t: MSG.STATE, s: engine.snapshotFor(this.playerId) }),
    });
    this.engine = engine;
    const res = engine.addPlayer({ ...this.profile, id: this.playerId });
    if (res.error) return this._deliver({ t: MSG.ERROR, message: res.error });
    this._deliver({ t: MSG.JOINED, playerId: this.playerId, tableId: engine.id, code: engine.code, isPrivate, online: false });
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
      case MSG.QUICKPLAY: if (msg.profile) this.profile = msg.profile; this._openTable({ isPrivate: false, seats: TABLE.QUICKPLAY_SEATS }); break;
      case MSG.CREATE_PRIVATE: if (msg.profile) this.profile = msg.profile; this._openTable({ isPrivate: true, seats: msg.seats }); break;
      case MSG.JOIN_PRIVATE: this._deliver({ t: MSG.ERROR, message: 'Offline. The house plays alone tonight — start the server to join friends.' }); break;
      case MSG.LEAVE: this._closeTable(); this._deliver({ t: MSG.LEFT }); break;
      case MSG.READY: e && e.setReady(this.playerId, !!msg.ready); break;
      case MSG.START: e && err(e.start(this.playerId)); break;
      case MSG.ADD_BOT: e && err(e.addBot(this.playerId)); break;
      case MSG.REMOVE_BOT: e && err(e.removeBot(this.playerId, msg.seat)); break;
      case MSG.ACTION: e && e.action(this.playerId, msg.action || {}); break;
      default: break;
    }
  }
}

// ---------------------------------------------------------------- websocket
export class WsTransport extends Emitter {
  constructor(url) {
    super();
    this.kind = 'online';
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
  send(msg) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(msg));
  }
}

// ---------------------------------------------------------------- facade
export class Network extends Emitter {
  constructor() {
    super();
    this.transport = null;
    this.mode = 'offline';
    this.presence = { online: 1 };
  }
  // Tries the game server when the page is served by it; otherwise local.
  async init({ preferOnline = true } = {}) {
    if (preferOnline && /^https?:$/.test(location.protocol)) {
      const ws = new WsTransport(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
      if (await ws.connect()) {
        this._use(ws, 'online');
        ws.on('closed', () => { this._use(new LocalTransport(), 'offline'); this.transport.connect(); this.emit('mode', this.mode); });
        return this.mode;
      }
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
      if (msg.t === MSG.PRESENCE) { this.presence = msg; this.emit('presence', msg); }
      this.emit('message', msg);
    });
  }
  send(t, data = {}) { this.transport && this.transport.send({ t, ...data }); }
}
