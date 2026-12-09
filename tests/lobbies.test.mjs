// Lobbies: many tables per room, one per game mode and more as they fill.
// The rules (shared/lobbies.js), then the real ArkaTransport run by several
// players through an in-memory stand-in for the Arka kit: quick play by game,
// the lobby list, joining a table mid-night, leaving, switching tables, and
// the host leaving (every table is rebuilt by the next host).
import assert from 'node:assert/strict';
import { TableEngine } from '../shared/tableEngine.js';
import { MSG, PHASE } from '../shared/constants.js';
import { lobbyFromSnapshot, pickLobby, nextTableName, sortLobbies, lobbyStatus, canQuickSit } from '../shared/lobbies.js';

globalThis.location = globalThis.location || { hash: '', protocol: 'file:' };
const { ArkaTransport } = await import('../client/net/arkaTransport.js');

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log('✓ ' + name); } catch (e) { fail++; console.log('✗ ' + name + '\n   ' + (e.stack || e).toString().split('\n').slice(0, 4).join('\n   ')); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 4000, what = 'condition') {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return; await sleep(20); }
  throw new Error('timed out waiting for ' + what);
}

// ---------------------------------------------------------------- the rules
const table = (game, name, people = 1, opts = {}) => {
  const e = new TableEngine({ gameId: game, name, autoStart: false, ...opts });
  for (let i = 0; i < people; i++) e.addPlayer({ id: `${name}-${i}`, username: `P${i}` });
  return e;
};

await test('tables are named per game: HOLD\'EM 1, HOLD\'EM 2, BACCARAT 1', () => {
  assert.equal(nextTableName('holdem', []), 'HOLD\'EM 1');
  assert.equal(nextTableName('holdem', ['HOLD\'EM 1', 'HOLD\'EM 3']), 'HOLD\'EM 2');
  assert.equal(nextTableName('baccarat', ['HOLD\'EM 1']), 'BACCARAT 1');
  assert.equal(nextTableName('blackjack', []), 'BLACKJACK 1');
});

await test('a lobby entry says who is there and what is happening, without cards or chat', () => {
  const e = table('baccarat', 'BACCARAT 1', 2);
  e.sit('BACCARAT 1-0', 2);
  const l = lobbyFromSnapshot(e.snapshotFor(null));
  assert.equal(l.name, 'BACCARAT 1');
  assert.equal(l.game, 'baccarat');
  assert.equal(l.humans, 2);
  assert.equal(l.seated, 1);
  assert.equal(l.seats, 6);
  assert.equal(l.inNight, false);
  assert.deepEqual(l.names.map((n) => [n.name, n.seated]), [['P0', true], ['P1', false]]);
  assert.equal(lobbyStatus(l), 'WAITING FOR PLAYERS');
  assert.ok(!('chat' in l) && !('players' in l));
  e.destroy();
});

await test('quick play picks a waiting table of the same game with a free chair, the fullest first', () => {
  const a = table('holdem', 'HOLD\'EM 1', 1), b = table('holdem', 'HOLD\'EM 2', 3), c = table('baccarat', 'BACCARAT 1', 4);
  for (const [e, n] of [[a, 1], [b, 3], [c, 4]]) for (let i = 0; i < n; i++) e.sit(`${e.name}-${i}`, i);
  const list = [a, b, c].map((e) => lobbyFromSnapshot(e.snapshotFor(null)));
  assert.equal(pickLobby(list, 'holdem').name, 'HOLD\'EM 2');
  assert.equal(pickLobby(list, 'baccarat').name, 'BACCARAT 1');
  assert.equal(pickLobby(list, 'blackjack'), null, 'no blackjack table: quick play opens one');
  // a table in the middle of a night is not a quick seat (it can still be joined to watch)
  b.phase = PHASE.PLAYING;
  const list2 = [a, b, c].map((e) => lobbyFromSnapshot(e.snapshotFor(null)));
  assert.equal(canQuickSit(list2[1], 'holdem'), false);
  assert.equal(pickLobby(list2, 'holdem').name, 'HOLD\'EM 1');
  assert.match(lobbyStatus(list2[1]), /^PLAYING/);
  // full chairs: not a quick seat either
  for (let i = 1; i < 6; i++) a.addPlayer({ id: 'x' + i, username: 'X' + i }) && a.sit('x' + i, i);
  const list3 = [a].map((e) => lobbyFromSnapshot(e.snapshotFor(null)));
  assert.equal(pickLobby(list3, 'holdem'), null);
  for (const e of [a, b, c]) e.destroy();
});

await test('the list is ordered by game (hold\'em, baccarat, blackjack), then by number', () => {
  const l = (game, name) => ({ game, name });
  const out = sortLobbies([l('blackjack', 'BLACKJACK 1'), l('holdem', 'HOLD\'EM 10'), l('baccarat', 'BACCARAT 1'), l('holdem', 'HOLD\'EM 2')]);
  assert.deepEqual(out.map((x) => x.name), ['HOLD\'EM 2', 'HOLD\'EM 10', 'BACCARAT 1', 'BLACKJACK 1']);
});

await test('a restored table keeps its id and its name', () => {
  const e = table('blackjack', 'BLACKJACK 3', 1);
  const snap = e.snapshotFor(null);
  const r = TableEngine.restore(snap, {});
  assert.equal(r.id, e.id);
  assert.equal(r.name, 'BLACKJACK 3');
  assert.equal(r.gameId, 'blackjack');
  e.destroy(); r.destroy();
});

// ---------------------------------------------------------------- a fake Arka room
// Enough of the kit for ArkaTransport: players, host, messages, shared state.
class Room {
  constructor() { this.kits = []; this.state = {}; }
  get hostKit() { return this.kits[0] || null; }
  roster() { return this.kits.map((k) => ({ id: k.me.id, name: k.me.name })); }
  add(name) {
    const k = new Kit(this, name);
    const wasHost = this.hostKit;
    this.kits.push(k);
    for (const o of this.kits) if (o !== k) o._emit('join', { id: k.me.id, name: k.me.name });
    for (const o of this.kits) o._emit('players', this.roster());
    void wasHost;
    return k;
  }
  remove(k) {
    const wasHost = this.hostKit === k;
    this.kits = this.kits.filter((x) => x !== k);
    k.online = false;
    for (const o of this.kits) o._emit('leave', { id: k.me.id, name: k.me.name });
    for (const o of this.kits) o._emit('players', this.roster());
    if (wasHost && this.hostKit) for (const o of this.kits) o._emit('host', { id: this.hostKit.me.id }, o === this.hostKit);
  }
  deliver(from, type, data, to = null) {
    const copy = JSON.parse(JSON.stringify(data ?? null));
    for (const k of this.kits) {
      if (k === from || (to && k.me.id !== to)) continue;
      setTimeout(() => k._emit(type, copy, { id: from.me.id, name: from.me.name }), 1);
    }
  }
}
let kitN = 0;
class Kit {
  constructor(room, name) {
    this.R = room; this.kit = true; this.mode = 'local'; this.status = 'online'; this.online = true; this.room = 'local';
    this.me = { id: 'peer' + (++kitN), name }; this.ls = {};
  }
  get players() { return this.R.roster(); }
  get host() { return this.R.hostKit ? { id: this.R.hostKit.me.id } : null; }
  get isHost() { return this.R.hostKit === this; }
  get state() { return this.R.state; }
  on(t, fn) { (this.ls[t] = this.ls[t] || []).push(fn); }
  _emit(t, a, b) { for (const f of this.ls[t] || []) f(a, b); }
  send(t, d) { if (this.online) this.R.deliver(this, t, d); }
  sendTo(id, t, d) { if (this.online) this.R.deliver(this, t, d, id); }
  setState(patch) { for (const [k, v] of Object.entries(patch)) { if (v === null) delete this.R.state[k]; else this.R.state[k] = v; } for (const k of this.R.kits) k._emit('state', this.R.state); }
}

// a player: the transport and what the game would see of it
async function player(room, name) {
  const kit = room.add(name);
  const t = new ArkaTransport(kit);
  const P = { name, kit, t, state: null, joined: null, left: 0, errors: [], events: [], lobbies: [] };
  t.on('message', (m) => {
    if (m.t === MSG.JOINED) { P.joined = m; P.state = null; P.events = []; }
    if (m.t === MSG.STATE) {
      // what the game's session does: only the table it is at
      if (P.joined && m.s.id !== P.joined.tableId) throw new Error(`${name} got another table's state`);
      P.state = m.s;
    }
    if (m.t === MSG.EVENT) P.events.push(m.e);
    if (m.t === MSG.LEFT) { P.left++; P.joined = null; P.state = null; P.events = []; }
    if (m.t === MSG.ERROR) P.errors.push(m.message);
    if (m.t === MSG.LOBBY_LIST) P.lobbies = m.lobbies;
  });
  assert.ok(await t.connect(1000));
  t.send({ t: MSG.HELLO, profile: { characterId: 'gambler', money: 5000 } });
  P.me = () => P.state && P.state.players.find((p) => p.id === t.key);
  P.act = (action) => t.send({ t: MSG.ACTION, action });
  return P;
}
const drop = (P) => { clearInterval(P.t._watchdog); for (const e of P.t.tables.values()) e.destroy(); };

await test('one Arka room, many tables: each game mode gets its own, and the lobby list shows them all', async () => {
  const room = new Room();
  const A = await player(room, 'Ash'), B = await player(room, 'Bea'), C = await player(room, 'Cy');
  await sleep(1400); // the first tab takes up hosting
  assert.ok(A.t.hosting && !B.t.hosting);
  A.t.send({ t: MSG.QUICKPLAY, game: 'holdem' });
  await until(() => A.me(), 3000, 'A at a table');
  B.t.send({ t: MSG.QUICKPLAY, game: 'baccarat' });
  await until(() => B.me(), 3000, 'B at a table');
  assert.notEqual(A.joined.tableId, B.joined.tableId, 'different games, different tables');
  assert.equal(A.state.game, 'holdem');
  assert.equal(B.state.game, 'baccarat');
  assert.equal(A.state.name, 'HOLD\'EM 1');
  assert.equal(B.state.name, 'BACCARAT 1');
  // C, in the menu, sees both
  await until(() => C.lobbies.length === 2, 3000, 'two lobbies listed');
  assert.deepEqual(C.lobbies.map((l) => l.name), ['HOLD\'EM 1', 'BACCARAT 1']);
  assert.deepEqual(C.lobbies.map((l) => l.humans), [1, 1]);
  // quick play for hold'em puts C with A (it is waiting, it has chairs)
  A.act({ type: 'sit', seat: 0 });
  await until(() => A.me().seat === 0);
  C.t.send({ t: MSG.QUICKPLAY, game: 'holdem' });
  await until(() => C.me(), 3000, 'C seated');
  assert.equal(C.joined.tableId, A.joined.tableId);
  // and each sees only its own table: B's state never has A in it
  await sleep(300);
  assert.ok(!B.state.players.some((p) => p.username === 'Ash'));
  assert.equal(A.state.players.length, 2);
  for (const P of [A, B, C]) drop(P);
});

await test('joining a table mid-night: you stand and watch, nobody else\'s cards, a chair when it ends', async () => {
  const room = new Room();
  const A = await player(room, 'Ash'), B = await player(room, 'Bea');
  await sleep(1400);
  A.t.send({ t: MSG.QUICKPLAY, game: 'blackjack' });
  await until(() => A.me(), 3000, 'A at blackjack');
  A.act({ type: 'sit', seat: 1 });
  await until(() => A.me().seat === 1);
  A.act({ type: 'ready', ready: true });
  await until(() => A.state.phase === PHASE.INTRO || A.state.phase === PHASE.PLAYING, 8000, 'the night begins');
  // B sees it is under way in the list, and joins it
  await until(() => B.lobbies.length === 1 && B.lobbies[0].inNight, 3000, 'listed as playing');
  assert.equal(B.lobbies[0].game, 'blackjack');
  B.t.send({ t: MSG.JOIN_TABLE, tableId: B.lobbies[0].id });
  await until(() => B.me(), 3000, 'B joined');
  assert.equal(B.joined.tableId, A.joined.tableId);
  assert.equal(B.me().seat, null, 'standing, mid-night');
  assert.ok(B.state.phase === PHASE.INTRO || B.state.phase === PHASE.PLAYING);
  // sitting is refused until the night ends
  B.act({ type: 'sit', seat: 3 });
  await until(() => B.errors.length, 2000, 'refusal');
  assert.match(B.errors.at(-1), /Wait for this night to end/);
  // it does not disturb A's game
  assert.equal(A.me().status, 'playing');
  for (const P of [A, B]) drop(P);
});

await test('leaving and switching tables: the old table forgets you, nothing of it reaches you afterwards', async () => {
  const room = new Room();
  const A = await player(room, 'Ash'), B = await player(room, 'Bea');
  await sleep(1400);
  A.t.send({ t: MSG.QUICKPLAY, game: 'holdem' });
  await until(() => A.me(), 3000);
  B.t.send({ t: MSG.QUICKPLAY, game: 'holdem' });
  await until(() => B.me(), 3000);
  const first = B.joined.tableId;
  assert.equal(first, A.joined.tableId);
  B.t.send({ t: MSG.LEAVE });
  assert.equal(B.left, 1);
  await until(() => A.state.players.length === 1, 3000, 'A sees B leave');
  // chat at the old table must not reach B in the menu
  A.act({ type: 'chat', text: 'anyone?' });
  await sleep(400);
  assert.equal(B.state, null);
  assert.equal(B.events.length, 0);
  // B opens a blackjack table of its own, then goes back to A's table by the list
  B.t.send({ t: MSG.CREATE_TABLE, game: 'blackjack' });
  await until(() => B.me() && B.state.game === 'blackjack', 3000, 'B at blackjack');
  const bj = B.joined.tableId;
  await until(() => A.t.pubs.size === 2, 3000);
  B.t.send({ t: MSG.LEAVE });
  // the empty blackjack table closes
  await until(() => !A.t.tables.has(bj) && !B.t.pubs.has(bj), 3000, 'empty table closed');
  B.t.send({ t: MSG.JOIN_TABLE, tableId: first });
  await until(() => B.me(), 3000, 'back at hold\'em');
  assert.equal(B.state.id, first);
  assert.ok(B.state.chat.some((c) => c.text === 'anyone?'), 'the table\'s chat history is there');
  // a table that has closed cannot be joined
  B.t.send({ t: MSG.LEAVE });
  B.t.send({ t: MSG.JOIN_TABLE, tableId: bj });
  await until(() => B.errors.includes('That table has closed.'), 3000, 'closed refusal');
  assert.equal(B.t.want, null, 'stops asking');
  for (const P of [A, B]) drop(P);
});

await test('a repeated quick-play request does not move you to another table', async () => {
  const room = new Room();
  const A = await player(room, 'Ash'), B = await player(room, 'Bea');
  await sleep(1400);
  B.t.send({ t: MSG.QUICKPLAY, game: 'baccarat' });
  await until(() => B.me(), 3000);
  const id = B.joined.tableId;
  // the answer "was lost": the watchdog says hello again with the same request
  B.t.want = { mode: 'quick', game: 'baccarat', n: A.t.askOfKey.get(B.t.key) };
  B.t.tableId = null;
  B.t._hello();
  await until(() => B.t.tableId === id, 3000, 'same table');
  assert.equal(A.t.tables.size, 1);
  for (const P of [A, B]) drop(P);
});

await test('the host leaves: the next host rebuilds every table, everyone keeps their table and chair', async () => {
  const room = new Room();
  const A = await player(room, 'Ash'), B = await player(room, 'Bea'), C = await player(room, 'Cy');
  await sleep(1400);
  A.t.send({ t: MSG.QUICKPLAY, game: 'holdem' });
  await until(() => A.me(), 3000);
  B.t.send({ t: MSG.QUICKPLAY, game: 'holdem' });
  await until(() => B.me(), 3000);
  C.t.send({ t: MSG.QUICKPLAY, game: 'baccarat' });
  await until(() => C.me(), 3000);
  B.act({ type: 'sit', seat: 4 });
  C.act({ type: 'sit', seat: 2 });
  await until(() => B.me().seat === 4 && C.me().seat === 2, 3000);
  const holdem = B.joined.tableId, bac = C.joined.tableId;
  // the host's tab closes
  room.remove(A.kit); drop(A);
  await until(() => B.t.hosting, 3000, 'B hosts');
  assert.ok(B.t.tables.has(holdem) && B.t.tables.has(bac), 'both tables rebuilt');
  await until(() => C.state && C.state.players.find((p) => p.id === C.t.key && p.connected) && B.state.players.find((p) => p.id === B.t.key && p.connected), 4000, 'both back');
  assert.equal(B.state.id, holdem);
  assert.equal(C.state.id, bac);
  assert.equal(B.me().seat, 4);
  assert.equal(C.me().seat, 2);
  assert.equal(C.state.name, 'BACCARAT 1');
  // Ash is dropped after the grace period; the list still shows both tables
  await until(() => C.lobbies.length === 2, 3000);
  for (const P of [B, C]) drop(P);
});

await test('a table whose host changes its game is listed and named under the new game', async () => {
  const room = new Room();
  const A = await player(room, 'Ash'), B = await player(room, 'Bea');
  await sleep(1400);
  A.t.send({ t: MSG.QUICKPLAY, game: 'holdem' });
  await until(() => A.me(), 3000);
  A.act({ type: 'game', game: 'blackjack' });
  await until(() => A.state.game === 'blackjack', 3000, 'game changed');
  await until(() => B.lobbies.length === 1 && B.lobbies[0].game === 'blackjack', 3000, 'listed under blackjack');
  assert.equal(B.lobbies[0].name, 'BLACKJACK 1');
  for (const P of [A, B]) drop(P);
});

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
