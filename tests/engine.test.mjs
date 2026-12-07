// Headless tests for the authoritative TableEngine (virtual clock, no browser).
// Run: node tests/engine.test.mjs
import assert from 'node:assert/strict';
import { TableEngine } from '../shared/tableEngine.js';
import { PHASE, STATUS, TABLE } from '../shared/constants.js';
import { createRng } from '../shared/rng.js';

// --- virtual clock -----------------------------------------------------------
function clock() {
  let now = 1_000_000, seq = 0;
  const q = new Map();
  return {
    now: () => now,
    schedule: (fn, ms) => { const id = ++seq; q.set(id, { at: now + Math.max(0, ms), fn }); return id; },
    cancel: (id) => q.delete(id),
    async advance(ms) {
      const end = now + ms;
      for (;;) {
        await new Promise((r) => setImmediate(r)); // let promise chains run
        let next = null;
        for (const [id, t] of q) if (t.at <= end && (!next || t.at < next[1].at)) next = [id, t];
        if (!next) break;
        q.delete(next[0]); now = next[1].at; next[1].fn();
      }
      now = end;
      await new Promise((r) => setImmediate(r));
    },
  };
}
function table(opts = {}) {
  const c = clock(), events = [];
  const { game, ...rest } = opts;
  const e = new TableEngine({ rng: createRng(42), now: c.now, schedule: c.schedule, cancel: c.cancel, onEvent: (ev) => events.push(ev), ...rest });
  if (game) e.gameId = game;
  return { e, c, events, ofType: (t) => events.filter((x) => x.type === t) };
}
const results = [];
async function test(name, fn) {
  try { await fn(); results.push(['ok', name]); } catch (err) { results.push(['FAIL', name, err]); }
}

await test('humans arrive standing and choose chairs', async () => {
  const { e } = table({ isPrivate: true, seats: 4 });
  e.addPlayer({ id: 'a', username: 'Ada' }); e.addPlayer({ id: 'b', username: 'Bo' });
  assert.equal(e.getPlayer('a').seat, null);
  assert.equal(e.getPlayer('a').status, STATUS.STANDING);
  assert.ok(e.sit('a', 2).ok);
  assert.equal(e.sit('b', 2).error, 'That chair is taken.');
  assert.equal(e.sit('b', 9).error, 'There is no such chair.');
  assert.ok(e.sit('b', 0).ok);
  assert.ok(e.sit('a', 3).ok, 'can move chairs');
  assert.equal(e.getPlayer('a').seat, 3);
  assert.equal(e.hostId, 'a');
});

await test('ready requires a chair; auto start when every seated player is ready', async () => {
  const { e, c } = table({ isPrivate: false });
  e.addPlayer({ id: 'a' }); e.addPlayer({ id: 'b' }); e.addPlayer({ id: 'w' });
  assert.equal(e.setReady('a', true).error, 'Take a chair first.');
  e.sit('a', 0); e.sit('b', 1);
  e.setReady('a', true);
  assert.equal(e.phase, PHASE.LOBBY);
  e.setReady('b', true);
  assert.equal(e.phase, PHASE.COUNTDOWN, 'standing watcher does not block the start');
  e.setReady('b', false);
  assert.equal(e.phase, PHASE.LOBBY, 'un-ready during countdown aborts');
  e.setReady('b', true);
  await c.advance(TABLE.LOBBY_COUNTDOWN_MS + 50);
  assert.equal(e.phase, PHASE.INTRO);
  assert.equal(e.getPlayer('w').status, STATUS.STANDING, 'watcher not dealt in');
});

await test('high card night: only seated play, winner gets the money, back to lobby', async () => {
  const { e, c, ofType } = table({ isPrivate: true, game: 'high-card' });
  e.addPlayer({ id: 'a' }); e.addPlayer({ id: 'b' }); e.addPlayer({ id: 'w' });
  e.sit('a', 0); e.sit('b', 1); e.setReady('b', true);
  assert.ok(e.start('a').ok);
  let guard = 0;
  while (!ofType('game_over').length && guard++ < 4000) {
    await c.advance(500);
    if (e.awaiting) { e.handle('a', { type: 'reveal' }); e.handle('b', { type: 'reveal' }); }
  }
  const over = ofType('game_over')[0];
  assert.ok(over, 'game finished');
  assert.equal(over.results.length, 2);
  const total = e.seated().reduce((s, p) => s + p.balance, 0) + e.pot;
  assert.equal(total, 2 * TABLE.STARTING_BALANCE, 'money is conserved');
  assert.equal(ofType('winner').length, 1);
  await c.advance(20000);
  assert.equal(e.phase, PHASE.LOBBY);
  assert.equal(e.getPlayer('w').seat, null);
});

await test('clients cannot reveal for others or invent outcomes', async () => {
  const { e } = table({ isPrivate: true });
  e.addPlayer({ id: 'a' });
  assert.equal(e.handle('a', { type: 'payout', amount: 1e6 }), null, 'unknown intents ignored');
  assert.equal(e.handle('a', { type: 'reveal' }).error, null, 'no reveal outside a round');
  assert.equal(e.getPlayer('a').balance, TABLE.STARTING_BALANCE);
});

await test('snapshot hides other players\' unrevealed cards', async () => {
  const { e, c } = table({ isPrivate: true, game: 'high-card' });
  e.addPlayer({ id: 'a' }); e.addPlayer({ id: 'b' }); e.sit('a', 0); e.sit('b', 1); e.setReady('b', true); e.start('a');
  for (let i = 0; i < 200 && !e.awaiting; i++) await c.advance(250);
  const snapA = e.snapshotFor('a');
  const meA = snapA.players.find((p) => p.id === 'a'), bForA = snapA.players.find((p) => p.id === 'b');
  assert.ok(meA.card && meA.card.rank, 'own card visible');
  assert.deepEqual(bForA.card, { hidden: true }, 'other card hidden');
  assert.ok(snapA.awaiting.left > 0 && snapA.awaiting.left <= TABLE.REVEAL_TIMEOUT_MS, 'deadline sent as time left');
});

await test('peeking: own card only, once, broadcast without the card, bots peek first', async () => {
  const { e, c, ofType } = table({ isPrivate: true, game: 'high-card' });
  e.addPlayer({ id: 'a' }); e.addPlayer({ id: 'b' }); e.sit('a', 0); e.sit('b', 1); e.setReady('b', true);
  assert.equal(e.handle('a', { type: 'peek' }).error, null, 'nothing to peek at in the lobby');
  e.start('a');
  for (let i = 0; i < 200 && !e.awaiting; i++) await c.advance(250);
  assert.equal(e.snapshotFor('a').players.find((p) => p.id === 'a').peeked, false);
  assert.ok(e.handle('a', { type: 'peek' }).ok, 'peek allowed while holding a card');
  assert.equal(e.handle('a', { type: 'peek' }).error, null, 'only once');
  const pk = ofType('peek');
  assert.equal(pk.length, 1);
  assert.equal(pk[0].playerId, 'a');
  assert.equal(pk[0].card, undefined, 'the event never carries the card');
  const forB = e.snapshotFor('b').players.find((p) => p.id === 'a');
  assert.equal(forB.peeked, true, 'others see that you looked');
  assert.deepEqual(forB.card, { hidden: true }, 'but not what');
  assert.ok(e.handle('a', { type: 'reveal' }).ok);
  assert.equal(e.handle('a', { type: 'peek' }).error, null, 'no peeking a turned card');
  // house players look before they turn
  const { e: e2, c: c2, events: ev2 } = table({ isPrivate: true, allowBots: true, game: 'high-card' });
  e2.addPlayer({ id: 'h' }); e2.sit('h', 0);
  assert.ok(e2.addBot(null).player, 'a house player sits down');
  e2.setReady('h', true);
  const bot = e2.players.find((p) => p.isBot);
  for (let i = 0; i < 400 && !ev2.some((x) => x.type === 'reveal' && x.playerId === bot.id); i++) await c2.advance(250);
  const iPeek = ev2.findIndex((x) => x.type === 'peek' && x.playerId === bot.id);
  const iRev = ev2.findIndex((x) => x.type === 'reveal' && x.playerId === bot.id);
  assert.ok(iPeek >= 0 && iRev > iPeek, 'the bot peeked, then turned');
});

await test('chat is sanitized, length-capped, rate-limited and kept as history', async () => {
  const { e, c } = table();
  e.addPlayer({ id: 'a', username: 'Ada' });
  assert.ok(e.chatSay('a', '  hello\u0000‮   there  ').ok);
  assert.equal(e.chat[0].text, 'hello there');
  assert.equal(e.chatSay('a', 'again').error, 'Slow down. The house is listening.');
  await c.advance(700);
  assert.ok(e.chatSay('a', 'x'.repeat(500)).ok);
  assert.equal(e.chat[1].text.length, TABLE.CHAT_MAX);
  assert.equal(e.chatSay('a', '   ').error, 'Say something.');
  for (let i = 0; i < 40; i++) { await c.advance(2000); e.chatSay('a', 'm' + i); }
  assert.equal(e.chat.length, TABLE.CHAT_HISTORY);
});

await test('emotes and poses are whitelisted and broadcast', async () => {
  const { e, ofType } = table();
  e.addPlayer({ id: 'a' }); e.sit('a', 0);
  assert.ok(e.handle('a', { type: 'emote', kind: 'knock' }).ok);
  assert.equal(e.handle('a', { type: 'emote', kind: '<script>' }).error, 'Unknown gesture.');
  e.handle('a', { type: 'pose', lean: true });
  assert.equal(ofType('emote').length, 1);
  assert.equal(e.getPlayer('a').lean, true);
});

await test('disconnect holds the chair; reconnect restores it; grace expiry frees it', async () => {
  const { e, c } = table({ isPrivate: true });
  e.addPlayer({ id: 'a' }); e.addPlayer({ id: 'b' }); e.sit('a', 0); e.sit('b', 3); e.setReady('b', true);
  e.disconnect('b');
  assert.equal(e.getPlayer('b').seat, 3);
  assert.equal(e.getPlayer('b').ready, false, 'dropping clears ready');
  await c.advance(10000);
  const r = e.addPlayer({ id: 'b', username: 'Bo' });
  assert.ok(r.reconnected);
  assert.equal(e.getPlayer('b').seat, 3);
  assert.equal(e.players.length, 2, 'no duplicate member');
  e.disconnect('b');
  await c.advance(TABLE.RECONNECT_GRACE_MS + 10);
  assert.equal(e.getPlayer('b'), undefined, 'removed after grace');
});

await test('host passes to the next connected human; controls are host-only', async () => {
  const { e } = table({ isPrivate: true });
  e.addPlayer({ id: 'a' }); e.addPlayer({ id: 'b' }); e.sit('b', 1);
  assert.equal(e.setSeats('b', 3).error, 'Only the host may do that.');
  assert.ok(e.setSeats('a', 3).ok);
  e.disconnect('a');
  assert.equal(e.hostId, 'b');
  assert.equal(e.selectGame('b', 'baccarat').error, 'Baccarat is not yet offered.');
  assert.ok(e.selectGame('b', 'high-card').ok);
  assert.ok(e.selectGame('b', 'holdem').ok);
  assert.ok(e.addBot('b').player);
  e.addPlayer({ id: 'c' }); assert.ok(e.sit('c', 2).ok);
  assert.ok(e.unseat('b', 'c').ok);
  assert.equal(e.getPlayer('c').seat, null);
  assert.ok(e.sit('c', 2).error, 'unseated player waits before sitting again');
});

await test('public tables: no host controls, no house players', async () => {
  const { e } = table({ isPrivate: false, allowBots: false });
  e.addPlayer({ id: 'a' });
  assert.ok(e.addBot('a').error);
  assert.ok(e.setSeats('a', 2).error);
});

await test('restore() rebuilds chairs and chat; a running night is called off', async () => {
  const { e, c } = table({ isPrivate: true });
  e.addPlayer({ id: 'a', username: 'Ada', characterId: 'widow' }); e.addPlayer({ id: 'b', username: 'Bo' });
  e.sit('a', 1); e.sit('b', 4); e.chatSay('a', 'hi'); e.setReady('b', true); e.start('a');
  for (let i = 0; i < 40; i++) await c.advance(250);
  const snap = e.snapshotFor('b');
  const c2 = clock();
  const r = TableEngine.restore(snap, { now: c2.now, schedule: c2.schedule, cancel: c2.cancel, rng: createRng(1) });
  assert.equal(r.phase, PHASE.LOBBY);
  assert.equal(r.getPlayer('a').seat, 1);
  assert.equal(r.getPlayer('a').characterId, 'widow');
  assert.equal(r.chat[0].text, 'hi');
  assert.equal(r.getPlayer('a').connected, false);
  r.addPlayer({ id: 'b', username: 'Bo' });
  assert.equal(r.getPlayer('b').connected, true);
  await c2.advance(16000);
  assert.equal(r.getPlayer('a'), undefined, 'members who never return are cleared');
  assert.equal(r.getPlayer('b').seat, 4);
});

for (const [s, n, err] of results) console.log(`${s === 'ok' ? '✓' : '✗'} ${n}${err ? '\n   ' + (err.stack || err).toString().split('\n').slice(0, 3).join('\n   ') : ''}`);
const failed = results.filter((r) => r[0] !== 'ok').length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
