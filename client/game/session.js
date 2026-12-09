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
        this.info = { tableId: m.tableId, code: m.code, isPrivate: m.isPrivate, online: m.online, name: m.name || null, game: m.game || null };
        this.state = null; // a new table: nothing of the last one carries over
        this.active = true;
        this.players.recordTableJoined();
        this.emit('joined', this.info);
        break;
      case MSG.STATE:
        if (!this.active) return;
        // only the table we are at (a late state from the last one is dropped)
        if (this.info && m.s && m.s.id && this.info.tableId && m.s.id !== this.info.tableId) return;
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

  // intents — everything at the table goes through one ACTION message and
  // is validated by the authority (server, Arka host, or offline engine).
  // `game`: the game you came to play (holdem, baccarat, blackjack)
  quickPlay(game) { this.net.send(MSG.QUICKPLAY, { game, profile: this.players.tableProfile() }); }
  createPrivate(seats, game) { this.net.send(MSG.CREATE_PRIVATE, { seats, game, profile: this.players.tableProfile() }); }
  // a table from the lobby list, or a new one of a game (listed for others to join)
  joinTable(tableId) { this.net.send(MSG.JOIN_TABLE, { tableId, profile: this.players.tableProfile() }); }
  createTable(game) { this.net.send(MSG.CREATE_TABLE, { game, profile: this.players.tableProfile() }); }
  joinPrivate(code) { this.net.send(MSG.JOIN_PRIVATE, { code, profile: this.players.tableProfile() }); }
  leave() { this.net.send(MSG.LEAVE); }
  act(action) { this.net.send(MSG.ACTION, { action }); }
  setReady(r) { this.act({ type: 'ready', ready: !!r }); }
  start() { this.act({ type: 'start' }); }
  addBot() { this.act({ type: 'add_bot' }); }
  removeBot(seat) { this.act({ type: 'remove_bot', seat }); }
  reveal(index = 0) { this.act({ type: 'reveal', index }); }
  peek(index = 0) { this.act({ type: 'peek', index }); }
  sit(seat) { this.act({ type: 'sit', seat }); }
  stand() { this.act({ type: 'stand' }); }
  chat(text) { this.act({ type: 'chat', text }); }
  lean(on) { this.act({ type: 'pose', lean: !!on }); }
  unseat(target) { this.act({ type: 'unseat', target }); }
  setSeats(seats) { this.act({ type: 'seats', seats }); }
  selectGame(game) { this.act({ type: 'game', game }); }
  // baccarat / blackjack: bet, confirm, hit, stand, double, split, insurance
  house(game, move, extra = {}) { this.act({ ...extra, type: game, move }); }
  // THE CHAMBER: your own money brought in on top of the allowance
  bring(amount) { this.act({ type: 'bring', amount }); }
  // Hold'em: a decision for the turn you were given (a late or repeated
  // click carries an old turn and is ignored by the authority)
  poker(move, amount, turn) { this.act({ type: 'poker', move, amount, turn }); }
  nextHand() { this.act({ type: 'next' }); }
  // vote to skip the dealer's directions (or take the vote back)
  skipDirections(on = true) { this.act({ type: 'skip', on: !!on }); }
}
