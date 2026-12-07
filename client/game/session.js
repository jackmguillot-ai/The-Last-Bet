// TableSession: the client's mirror of the table it is sitting at.
// It turns network messages into state + events for the room, HUD and
// dealer, and exposes intent methods (ready, reveal, leave...).
import { Emitter } from '../core/events.js';
import { MSG } from '../../shared/constants.js';

export class TableSession extends Emitter {
  constructor(network, players) {
    super();
    this.net = network;
    this.players = players;
    this.state = null;
    this.meId = null;
    this.info = null; // { tableId, code, isPrivate, online }
    this.active = false;
    network.on('message', (m) => this._onMessage(m));
  }
  get me() { return this.state ? this.state.players.find((p) => p.id === this.meId) : null; }
  get isHost() { return this.state && this.state.hostId === this.meId; }

  _onMessage(m) {
    switch (m.t) {
      case MSG.WELCOME: this.meId = m.playerId; break;
      case MSG.JOINED:
        this.meId = m.playerId;
        this.info = { tableId: m.tableId, code: m.code, isPrivate: m.isPrivate, online: m.online };
        this.active = true;
        this.players.recordTableJoined();
        this.emit('joined', this.info);
        break;
      case MSG.STATE:
        if (!this.active) return;
        this.state = m.s;
        this.emit('state', this.state);
        break;
      case MSG.EVENT:
        if (!this.active) return;
        this.emit('event', m.e);
        this.emit('event:' + m.e.type, m.e);
        break;
      case MSG.LEFT:
        this.active = false; this.state = null; this.info = null;
        this.emit('left');
        break;
      case MSG.ERROR:
        this.emit('error', m.message);
        break;
      default: break;
    }
  }

  // intents
  quickPlay() { this.net.send(MSG.QUICKPLAY, { profile: this.players.tableProfile() }); }
  createPrivate(seats) { this.net.send(MSG.CREATE_PRIVATE, { seats, profile: this.players.tableProfile() }); }
  joinPrivate(code) { this.net.send(MSG.JOIN_PRIVATE, { code, profile: this.players.tableProfile() }); }
  leave() { this.net.send(MSG.LEAVE); }
  setReady(r) { this.net.send(MSG.READY, { ready: r }); }
  start() { this.net.send(MSG.START); }
  addBot() { this.net.send(MSG.ADD_BOT); }
  removeBot(seat) { this.net.send(MSG.REMOVE_BOT, { seat }); }
  reveal() { this.net.send(MSG.ACTION, { action: { type: 'reveal' } }); }
}
