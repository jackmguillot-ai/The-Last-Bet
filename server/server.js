// THE LAST BET — game server.
// Serves the static client and hosts authoritative tables over WebSocket.
//   node server/server.js            (PORT env var, default 8080)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { acceptUpgrade } from './ws.js';
import { TableEngine } from '../shared/tableEngine.js';
import { MSG, TABLE, PHASE, VERSION } from '../shared/constants.js';
import { createRng, makeId, makeTableCode } from '../shared/rng.js';
import { sanitizeProfile, cleanMoney } from '../shared/bots.js';
import { getGame } from '../shared/games/registry.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 8080;
const rng = createRng();

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2',
  '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.md': 'text/plain; charset=utf-8',
};
const PUBLIC_DIRS = ['client', 'shared', 'css', 'assets'];

// ------------------------------------------------------------------ static
const server = http.createServer((req, res) => {
  let url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url === '/') url = '/index.html';
  if (url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, version: VERSION, tables: tables.size, clients: clients.size }));
  }
  const file = path.normalize(path.join(ROOT, url));
  const rel = path.relative(ROOT, file);
  const top = rel.split(path.sep)[0];
  if (rel.startsWith('..') || !(rel === 'index.html' || PUBLIC_DIRS.includes(top))) {
    res.writeHead(404); return res.end('Not found');
  }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(data);
  });
});

// ------------------------------------------------------------------ tables
const tables = new Map();   // id -> TableEngine
const codes = new Map();    // code -> tableId
const clients = new Map();  // connId -> client

function createTable({ isPrivate, seats, game }) {
  let code = null;
  if (isPrivate) { do { code = makeTableCode(rng); } while (codes.has(code)); }
  const engine = new TableEngine({
    rng: createRng(),
    code,
    isPrivate,
    seats,
    gameId: game,
    autoStart: true,          // starts when every seated player is ready
    allowBots: isPrivate,     // only a private host may invite labelled HOUSE players
    onEvent: (e) => broadcast(engine, { t: MSG.EVENT, e }),
    onState: () => { sendStates(engine); scheduleLeaderboard(); if (!engine.humans().length) destroyTable(engine); },
  });
  tables.set(engine.id, engine);
  if (code) codes.set(code, engine.id);
  return engine;
}

function destroyTable(engine) {
  if (engine.destroyed) return;
  engine.destroy();
  tables.delete(engine.id);
  if (engine.code) codes.delete(engine.code);
}

function membersOf(engine) {
  return [...clients.values()].filter((c) => c.tableId === engine.id);
}
function broadcast(engine, msg) {
  const text = JSON.stringify(msg);
  for (const c of membersOf(engine)) c.ws.send(text);
}
function sendStates(engine) {
  for (const c of membersOf(engine)) c.ws.send(JSON.stringify({ t: MSG.STATE, s: engine.snapshotFor(c.playerId) }));
}
function sendPresence() {
  const msg = JSON.stringify({ t: MSG.PRESENCE, online: clients.size, tables: tables.size });
  for (const c of clients.values()) c.ws.send(msg);
}

// ---------------------------------------------------------------- leaderboard
// Everyone connected right now, richest first. At a table the table's own
// figure counts (your stack while you play, what you carry otherwise);
// anywhere else, what your client says it carries.
let lbTimer = null;
function scheduleLeaderboard() {
  if (lbTimer) return;
  lbTimer = setTimeout(() => { lbTimer = null; sendLeaderboard(); }, 400);
}
function moneyOf(client) {
  const engine = client.tableId && tables.get(client.tableId);
  const p = engine && engine.getPlayer(client.playerId);
  if (p) return cleanMoney(p.status === 'playing' ? p.balance : p.bank);
  return client.money != null ? client.money : client.profile.money;
}
function sendLeaderboard() {
  const list = [...clients.values()].filter((c) => c.hello);
  const entries = list.map((c) => ({ id: c.id, name: c.profile.username, characterId: c.profile.characterId, money: moneyOf(c) }));
  for (const c of list) send(c, { t: MSG.LEADERBOARD, scope: 'server', entries: entries.map((e) => ({ ...e, me: e.id === c.id })) });
}

function joinTable(client, engine) {
  if (client.tableId === engine.id && engine.getPlayer(client.playerId)) {
    // already here (e.g. a reload reclaimed the chair before the client asked again)
    engine.reconnect(client.playerId, client.profile);
    send(client, { t: MSG.JOINED, playerId: client.playerId, tableId: engine.id, code: engine.code, isPrivate: engine.isPrivate, online: true });
    return sendStates(engine);
  }
  leaveTable(client);
  const res = engine.addPlayer({ ...client.profile, id: client.playerId });
  if (res.error) return send(client, { t: MSG.ERROR, message: res.error });
  client.tableId = engine.id;
  send(client, { t: MSG.JOINED, playerId: client.playerId, tableId: engine.id, code: engine.code, isPrivate: engine.isPrivate, online: true });
  sendStates(engine);
}

function leaveTable(client) {
  if (!client.tableId) return;
  const engine = tables.get(client.tableId);
  client.tableId = null;
  if (!engine) return;
  engine.removePlayer(client.playerId);
  send(client, { t: MSG.LEFT });
}

// A player's key survives reconnects: if a table still holds a chair for
// it (within the grace period), the new connection takes that chair back.
function tableHolding(playerId) {
  for (const t of tables.values()) if (t.getPlayer(playerId)) return t;
  return null;
}

function send(client, msg) { client.ws.send(JSON.stringify(msg)); } // no-op once closed

function handle(client, msg) {
  const engine = client.tableId ? tables.get(client.tableId) : null;
  switch (msg.t) {
    case MSG.HELLO: {
      client.profile = sanitizeProfile(msg.profile);
      client.hello = true;
      scheduleLeaderboard();
      const key = typeof msg.key === 'string' && /^[\w-]{6,40}$/.test(msg.key) ? msg.key : null;
      if (key && key !== client.playerId) {
        // never let one live connection take over another's identity
        const taken = [...clients.values()].some((c) => c !== client && c.playerId === key);
        if (!taken) client.playerId = key;
      }
      send(client, { t: MSG.WELCOME, playerId: client.playerId, version: VERSION });
      const held = tableHolding(client.playerId);
      if (held) joinTable(client, held); // reconnect: same chair, same cards
      return;
    }
    case MSG.QUICKPLAY: {
      if (msg.profile) client.profile = sanitizeProfile(msg.profile);
      // a public table playing the game asked for (poker if none is named)
      const game = getGame(msg.game) && getGame(msg.game).status === 'ready' ? msg.game : 'holdem';
      let target = [...tables.values()].find((t) => !t.isPrivate && t.gameId === game && t.canJoin() && !t.isFull());
      if (!target) target = createTable({ isPrivate: false, seats: TABLE.QUICKPLAY_SEATS, game });
      return joinTable(client, target);
    }
    case MSG.CREATE_PRIVATE: {
      if (msg.profile) client.profile = sanitizeProfile(msg.profile);
      const t = createTable({ isPrivate: true, seats: msg.seats, game: msg.game });
      return joinTable(client, t);
    }
    case MSG.JOIN_PRIVATE: {
      if (msg.profile) client.profile = sanitizeProfile(msg.profile);
      const id = codes.get(String(msg.code || '').toUpperCase().trim());
      const t = id && tables.get(id);
      if (!t) return send(client, { t: MSG.ERROR, message: 'No table answers to that code.' });
      return joinTable(client, t);
    }
    case MSG.LEAVE: return leaveTable(client);
    case MSG.MONEY: {
      client.money = cleanMoney(msg.money);
      return scheduleLeaderboard();
    }
    case MSG.ACTION: {
      if (!engine) return;
      const res = engine.handle(client.playerId, msg.action || {});
      if (res && res.error) send(client, { t: MSG.ERROR, message: res.error });
      return;
    }
    default: return;
  }
}

server.on('upgrade', (req, socket) => {
  if (!(req.url || '').startsWith('/ws')) return socket.destroy();
  const ws = acceptUpgrade(req, socket);
  if (!ws) return;
  const client = { id: makeId(rng, 12), playerId: 'p' + makeId(rng, 11), ws, profile: sanitizeProfile({}), tableId: null };
  clients.set(client.id, client);
  send(client, { t: MSG.WELCOME, playerId: client.playerId, version: VERSION });
  sendPresence();
  ws.on('message', (text) => {
    let msg;
    try { msg = JSON.parse(text); } catch { return; }
    if (msg && typeof msg.t === 'string') {
      try { handle(client, msg); } catch (err) { console.error('handler error', err); }
    }
  });
  ws.on('close', () => {
    // keep the chair for the grace period; a reconnect with the same key reclaims it
    const engine = client.tableId && tables.get(client.tableId);
    if (engine) engine.disconnect(client.playerId);
    clients.delete(client.id);
    sendPresence();
    scheduleLeaderboard();
  });
});

server.listen(PORT, () => {
  console.log(`THE LAST BET ${VERSION} — the house is open on http://localhost:${PORT}`);
});
