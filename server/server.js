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
import { sanitizeProfile } from '../shared/bots.js';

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

function createTable({ isPrivate, seats }) {
  let code = null;
  if (isPrivate) { do { code = makeTableCode(rng); } while (codes.has(code)); }
  const engine = new TableEngine({
    rng: createRng(),
    code,
    isPrivate,
    seats,
    autoStart: !isPrivate,
    autoFill: isPrivate ? null : { firstDelay: 7000, interval: 2200 },
    onEvent: (e) => broadcast(engine, { t: MSG.EVENT, e }),
    onState: () => sendStates(engine),
  });
  tables.set(engine.id, engine);
  if (code) codes.set(code, engine.id);
  return engine;
}

function destroyTableIfEmpty(engine) {
  if (engine.humans().length) return;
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

function joinTable(client, engine) {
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
  destroyTableIfEmpty(engine);
}

function send(client, msg) { client.ws.send(JSON.stringify(msg)); }

function handle(client, msg) {
  const engine = client.tableId ? tables.get(client.tableId) : null;
  switch (msg.t) {
    case MSG.HELLO:
      client.profile = sanitizeProfile(msg.profile);
      return;
    case MSG.QUICKPLAY: {
      if (msg.profile) client.profile = sanitizeProfile(msg.profile);
      let target = [...tables.values()].find((t) => !t.isPrivate && t.canJoin() && t.phase === PHASE.LOBBY);
      if (!target) target = createTable({ isPrivate: false, seats: TABLE.QUICKPLAY_SEATS });
      return joinTable(client, target);
    }
    case MSG.CREATE_PRIVATE: {
      if (msg.profile) client.profile = sanitizeProfile(msg.profile);
      const t = createTable({ isPrivate: true, seats: msg.seats });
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
    case MSG.READY: return engine && engine.setReady(client.playerId, !!msg.ready);
    case MSG.ACTION: return engine && engine.action(client.playerId, msg.action || {});
    case MSG.START: case MSG.ADD_BOT: case MSG.REMOVE_BOT: {
      if (!engine) return;
      const res = msg.t === MSG.START ? engine.start(client.playerId)
        : msg.t === MSG.ADD_BOT ? engine.addBot(client.playerId)
        : engine.removeBot(client.playerId, msg.seat);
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
  const client = { id: makeId(rng, 12), playerId: makeId(rng, 10), ws, profile: sanitizeProfile({}), tableId: null };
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
    leaveTable(client);
    clients.delete(client.id);
    sendPresence();
  });
});

server.listen(PORT, () => {
  console.log(`THE LAST BET ${VERSION} — the house is open on http://localhost:${PORT}`);
});
