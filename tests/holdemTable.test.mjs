// A night of Texas Hold'em at the authoritative table, on a virtual clock:
// two-player and six-player nights to the end, folding, all-ins, side pots,
// privacy of hole cards, disconnects, walking out, timeouts, simultaneous
// and repeated clicks, and readiness between hands.
// Run: node tests/holdemTable.test.mjs
import assert from 'node:assert/strict';
import { TableEngine } from '../shared/tableEngine.js';
import { PHASE, STATUS, TABLE } from '../shared/constants.js';
import { createRng } from '../shared/rng.js';
import { HOLDEM_TIMING } from '../shared/games/holdemTable.js';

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
        await new Promise((r) => setImmediate(r));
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
  const e = new TableEngine({ rng: createRng(opts.seed ?? 42), now: c.now, schedule: c.schedule, cancel: c.cancel, onEvent: (ev) => events.push(ev), isPrivate: true, ...opts });
  return { e, c, events, ofType: (t) => events.filter((x) => x.type === t) };
}
// seat humans and start
function startNight(e, ids) {
  ids.forEach((id, i) => { e.addPlayer({ id, username: 'P' + id }); e.sit(id, i); });
  for (const id of ids.slice(1)) e.setReady(id, true);
  assert.ok(e.start(ids[0]).ok);
}
const totalMoney = (e) => e.seated().reduce((m, p) => m + p.balance, 0) + e.pot + (e.night ? e.night.carry : 0);

// a random but legal player
function randomMove(L, rng) {
  const r = rng.next();
  if (r < 0.12) return { move: 'fold' };
  if (r < 0.6) return { move: L.canCheck ? 'check' : 'call' };
  if (r < 0.68) return { move: 'allin' };
  if (L.canRaise) return { move: 'raise', amount: L.minRaiseTo + Math.floor(rng.next() * Math.max(1, (L.maxRaiseTo - L.minRaiseTo) / 3)) };
  return { move: L.canCheck ? 'check' : 'call' };
}

// play the night: every human acts when it is their turn (by `policy`) and
// says ready between hands; check the books after every step
async function play(t, { policy, until, maxSteps = 40000, step = 200, total }) {
  const { e, c, ofType } = t;
  const rng = createRng(5);
  for (let i = 0; i < maxSteps; i++) {
    if (until()) return true;
    const turn = e.night && e.night.turn;
    if (turn) {
      const p = e.getPlayer(turn.playerId);
      if (p && !p.isBot && p.connected) {
        const L = e.night.hand.legal(turn.playerId);
        const mv = policy ? policy(turn.playerId, L, e) : randomMove(L, rng);
        if (mv) {
          const r = e.handle(turn.playerId, { type: 'poker', ...mv, turn: turn.turnId });
          assert.ok(r && r.ok, `legal move refused: ${JSON.stringify(mv)} -> ${r && r.error}`);
        }
      }
    }
    if (e.night && e.night.next) for (const p of e.alive()) if (!p.isBot) e.handle(p.id, { type: 'next' });
    if (total != null && e.phase === PHASE.PLAYING) assert.equal(totalMoney(e), total, 'money is conserved');
    await c.advance(step);
  }
  assert.fail('the night did not finish');
  void ofType;
}

const results = [];
async function test(name, fn) {
  try { await fn(); results.push(['ok', name]); } catch (err) { results.push(['FAIL', name, err]); }
}

await test('Hold\'em is the house game', async () => {
  const { e } = table();
  assert.equal(e.gameId, 'holdem');
});

await test('two players: a whole night, every chip accounted for, one walks out', async () => {
  const t = table();
  startNight(t.e, ['a', 'b']);
  await play(t, { until: () => t.ofType('game_over').length > 0, total: 2 * TABLE.STARTING_BALANCE });
  const over = t.ofType('game_over')[0];
  assert.equal(over.results.length, 2);
  const winner = t.e.players.find((p) => p.status === STATUS.WINNER);
  assert.equal(winner.balance, 2 * TABLE.STARTING_BALANCE);
  assert.ok(t.ofType('hand_start').length >= 1);
  // heads up: the button is the small blind
  for (const hs of t.ofType('hand_start')) assert.equal(hs.buttonSeat, hs.sbSeat);
  assert.equal(t.ofType('eliminated').length, 1);
  await t.c.advance(30000);
  assert.equal(t.e.phase, PHASE.LOBBY);
  assert.equal(t.e.night, null);
});

await test('six players: a full night with blinds rising, side pots and showdowns', async () => {
  const t = table({ seed: 9 });
  startNight(t.e, ['a', 'b', 'c', 'd', 'e', 'f']);
  // mostly cautious, now and then reckless, so the night lasts a while
  const rng = createRng(77);
  const policy = (id, L) => {
    const r = rng.next();
    if (r < 0.2) return { move: L.canCheck ? 'check' : 'fold' };
    if (r < 0.85) return { move: L.canCheck ? 'check' : 'call' };
    if (r < 0.9) return { move: 'allin' };
    return L.canRaise ? { move: 'raise', amount: L.minRaiseTo } : { move: L.canCheck ? 'check' : 'call' };
  };
  await play(t, { policy, until: () => t.ofType('game_over').length > 0, total: 6 * TABLE.STARTING_BALANCE, maxSteps: 400000 });
  assert.equal(t.ofType('eliminated').length, 5);
  const places = t.ofType('game_over')[0].results.map((r) => r.place).sort();
  assert.deepEqual(places, [1, 2, 3, 4, 5, 6]);
  // the button moves one live seat round the table every hand
  const starts = t.ofType('hand_start');
  assert.ok(starts.length >= 6, 'several hands: ' + starts.length);
  for (let i = 1; i < starts.length; i++) {
    const prev = starts[i - 1].buttonSeat, seats = starts[i].seats;
    const want = seats.find((s) => s > prev) ?? seats[0];
    assert.equal(starts[i].buttonSeat, want, 'the button moves to the next live seat');
  }
  // the blinds sit left of the button (round the live seats)
  for (const h of starts) {
    const i = h.seats.indexOf(h.buttonSeat), n = h.seats.length;
    if (n > 2) { assert.equal(h.sbSeat, h.seats[(i + 1) % n]); assert.equal(h.bbSeat, h.seats[(i + 2) % n]); }
  }
  assert.ok(t.ofType('payout').some((p) => p.pot > 0), 'at least one side pot was paid');
  assert.ok(t.ofType('reveal').length > 0, 'hands were shown down');
  assert.ok(t.ofType('dealer').some((d) => d.key === 'blindsUp'), 'the blinds went up');
  // every board was five cards by the end of each showdown hand
  for (const b of t.ofType('board')) assert.ok(b.cards.length === (b.street === 'flop' ? 3 : 1));
});

await test('hole cards are private until shown; the board is public', async () => {
  const t = table();
  startNight(t.e, ['a', 'b', 'c']);
  for (let i = 0; i < 400 && !(t.e.night && t.e.night.turn); i++) await t.c.advance(250);
  const forA = t.e.snapshotFor('a'), forNobody = t.e.snapshotFor(null);
  const aA = forA.players.find((p) => p.id === 'a'), bA = forA.players.find((p) => p.id === 'b');
  assert.equal(aA.cards.length, 2);
  assert.ok(aA.cards.every((c) => c.rank && c.suit), 'you see your own two cards');
  assert.ok(bA.cards.every((c) => c.hidden && !c.rank), 'not anyone else\'s');
  assert.ok(forNobody.players.every((p) => p.cards.every((c) => c.hidden)), 'the public snapshot has no cards at all');
  assert.equal(JSON.stringify(forNobody).includes('"rank"'), false, 'no rank anywhere in the public snapshot');
  // events never carry hole cards before the showdown
  for (const ev of t.events) if (ev.type !== 'reveal' && ev.type !== 'payout' && ev.type !== 'board' && ev.type !== 'hand_end') assert.equal(JSON.stringify(ev).includes('"rank"'), false, ev.type);
  // private info for a transport to send to a alone
  assert.deepEqual(t.e.night.privateFor('a').cards, aA.cards);
  // whose turn it is, and what they may do, is public
  assert.ok(forNobody.poker.turn && forNobody.poker.turn.legal);
});

await test('folding: the hand goes to the last player in, with no showdown', async () => {
  const t = table();
  startNight(t.e, ['a', 'b']);
  await play(t, { policy: () => ({ move: 'fold' }), until: () => t.ofType('hand_end').length > 0 });
  const end = t.ofType('hand_end')[0];
  assert.ok(end.result.uncontested);
  assert.equal(t.ofType('reveal').length, 0, 'nobody shows');
  // heads up the small blind acts first and folded: big blind +10, small blind -10
  const sb = t.e.players.find((p) => p.seat === t.ofType('hand_start')[0].sbSeat);
  const bb = t.e.players.find((p) => p.seat === t.ofType('hand_start')[0].bbSeat);
  assert.equal(sb.balance, 990);
  assert.equal(bb.balance, 1010);
  assert.ok(t.ofType('refund').length === 1 && t.ofType('refund')[0].amount === 10, 'the big blind\'s uncalled 10 comes back');
  assert.equal(t.ofType('dealer').filter((d) => d.key === 'uncontested').length, 1);
});

await test('all in before the flop: hands turned up, board runs out, side pot paid', async () => {
  const t = table({ seed: 3 });
  startNight(t.e, ['a', 'b', 'c']);
  // play one quiet hand (everyone calls/checks), then set unequal stacks between hands
  await play(t, { policy: (id, L) => ({ move: L.canCheck ? 'check' : 'call' }), until: () => t.e.night && t.e.night.next });
  const [a, b, c] = ['a', 'b', 'c'].map((id) => t.e.getPlayer(id));
  const sum = a.balance + b.balance + c.balance;
  a.balance = 100; b.balance = 300; c.balance = sum - 400;
  const before = t.events.length;
  await play(t, { policy: () => ({ move: 'allin' }), until: () => t.ofType('hand_end').length >= 2, total: sum });
  const evs = t.events.slice(before);
  const iReveal = evs.findIndex((x) => x.type === 'reveal');
  const iRiver = evs.findIndex((x) => x.type === 'board' && x.street === 'river');
  assert.ok(iReveal >= 0 && iRiver > iReveal, 'cards turned up before the board ran out');
  assert.ok(evs.some((x) => x.type === 'dealer' && x.key === 'runOut'));
  assert.equal(evs.filter((x) => x.type === 'turn').length, 3, 'only the three all-in decisions were asked for');
  const pays = evs.filter((x) => x.type === 'payout');
  assert.equal(pays[0].pots, 2, 'a main pot and a side pot');
  const byPot = [0, 1].map((i) => pays.filter((p) => p.pot === i).reduce((m, p) => m + p.amount, 0));
  assert.deepEqual(byPot, [300, 400]);
  const refund = evs.find((x) => x.type === 'refund');
  assert.ok(refund && refund.amount > 0, 'the deep stack\'s uncalled chips came back');
});

await test('simultaneous and repeated clicks: only the player on the clock, only once', async () => {
  const t = table();
  startNight(t.e, ['a', 'b', 'c']);
  for (let i = 0; i < 400 && !(t.e.night && t.e.night.turn); i++) await t.c.advance(250);
  const turn = t.e.night.turn;
  const actor = turn.playerId, other = ['a', 'b', 'c'].find((x) => x !== actor);
  // two players click at the same moment
  const r1 = t.e.handle(other, { type: 'poker', move: 'call', turn: turn.turnId });
  const r2 = t.e.handle(actor, { type: 'poker', move: 'call', turn: turn.turnId });
  assert.equal(r1.error, 'Wait for your turn.');
  assert.ok(r2.ok);
  await t.c.advance(20);
  // the same click arriving twice does not act on the next turn
  const next = t.e.night.turn;
  assert.ok(next, 'the next player is on the clock');
  assert.ok(!next || next.playerId !== actor);
  const r3 = t.e.handle(actor, { type: 'poker', move: 'call', turn: turn.turnId });
  assert.ok(!r3.ok, 'the repeat is ignored');
  // a late click for an old turn, by the player now on the clock, is ignored too
  if (next) {
    const r4 = t.e.handle(next.playerId, { type: 'poker', move: 'fold', turn: next.turnId - 1 });
    assert.ok(!r4.ok);
    assert.equal(t.e.night.turn.turnId, next.turnId, 'still their turn');
  }
  // nonsense is refused
  assert.ok(t.e.handle(next.playerId, { type: 'poker', move: 'steal', turn: next.turnId }).error);
  assert.ok(t.e.handle(next.playerId, { type: 'poker', move: 'raise', amount: 1e9, turn: next.turnId }).error);
  assert.ok(t.e.handle(next.playerId, { type: 'poker', move: 'raise', amount: 1, turn: next.turnId }).error);
  assert.ok(t.e.handle(next.playerId, { type: 'poker', move: 'raise', amount: 'lots', turn: next.turnId }).error);
  const acts = t.ofType('act').filter((x) => x.move !== 'sb' && x.move !== 'bb');
  assert.equal(acts.length, 1, 'exactly one decision was taken');
});

await test('out of time: the house checks or folds for you', async () => {
  const t = table();
  startNight(t.e, ['a', 'b']);
  for (let i = 0; i < 400 && !(t.e.night && t.e.night.turn); i++) await t.c.advance(250);
  const who = t.e.night.turn.playerId;
  await t.c.advance(HOLDEM_TIMING.TURN_MS + 100);
  const act = t.ofType('act').find((x) => x.playerId === who && x.move !== 'sb' && x.move !== 'bb');
  assert.ok(act && (act.move === 'fold' || act.move === 'check'));
  assert.ok(t.ofType('dealer').some((d) => d.key === 'timeoutAct'));
});

await test('disconnects: a dropped player is folded for at once, keeps the chair, and comes back', async () => {
  const t = table();
  startNight(t.e, ['a', 'b', 'c']);
  for (let i = 0; i < 400 && !(t.e.night && t.e.night.turn); i++) await t.c.advance(250);
  const who = t.e.night.turn.playerId;
  t.e.disconnect(who);
  await t.c.advance(HOLDEM_TIMING.DROPPED_MS + 100);
  const act = t.ofType('act').find((x) => x.playerId === who && x.move !== 'sb' && x.move !== 'bb');
  assert.ok(act, 'the hand did not wait for them');
  assert.equal(t.e.getPlayer(who).seat != null, true, 'chair kept');
  // they come back inside the grace period: same chair, same chips, their cards
  const r = t.e.addPlayer({ id: who, username: 'P' + who });
  assert.ok(r.reconnected);
  const me = t.e.snapshotFor(who).players.find((p) => p.id === who);
  assert.ok(me.cards.every((c) => c.rank), 'their own cards are theirs again');
  // the night goes on to the end
  await play(t, { until: () => t.ofType('game_over').length > 0, total: 3 * TABLE.STARTING_BALANCE, maxSteps: 120000 });
});

await test('walking out mid-hand: cards dead, chips left in the pot', async () => {
  const t = table();
  startNight(t.e, ['a', 'b', 'c']);
  for (let i = 0; i < 400 && !(t.e.night && t.e.night.turn); i++) await t.c.advance(250);
  const actor = t.e.night.turn.playerId;
  const leaver = ['a', 'b', 'c'].find((x) => x !== actor);
  t.e.removePlayer(leaver, { forfeit: true });
  assert.equal(t.e.getPlayer(leaver), undefined);
  assert.ok(t.ofType('act').some((x) => x.playerId === leaver && x.move === 'fold' && x.forced));
  // all 3000 still on the table between the two who are left
  const rest = ['a', 'b', 'c'].filter((x) => x !== leaver);
  await play(t, { until: () => t.ofType('hand_end').length > 0 });
  const sum = rest.reduce((m, id) => m + t.e.getPlayer(id).balance, 0) + t.e.pot;
  assert.equal(sum, 3 * TABLE.STARTING_BALANCE);
  await play(t, { until: () => t.ofType('game_over').length > 0, maxSteps: 120000 });
  const w = t.e.players.find((p) => p.status === STATUS.WINNER);
  assert.equal(w.balance, 3 * TABLE.STARTING_BALANCE);
});

await test('the player on the clock walks out: the hand moves on', async () => {
  const t = table();
  startNight(t.e, ['a', 'b', 'c']);
  for (let i = 0; i < 400 && !(t.e.night && t.e.night.turn); i++) await t.c.advance(250);
  const actor = t.e.night.turn.playerId;
  t.e.removePlayer(actor, { forfeit: true });
  await t.c.advance(100);
  assert.ok(!t.e.night.turn || t.e.night.turn.playerId !== actor);
  await play(t, { until: () => t.ofType('game_over').length > 0, maxSteps: 120000, total: 3 * TABLE.STARTING_BALANCE });
});

await test('between hands: the next hand waits for everyone ready (or not for long)', async () => {
  const t = table();
  startNight(t.e, ['a', 'b']);
  await play(t, { policy: () => ({ move: 'fold' }), until: () => t.e.night && t.e.night.next });
  assert.equal(t.e.snapshotFor('a').awaiting.action, 'next');
  t.e.handle('a', { type: 'next' });
  await t.c.advance(2000);
  assert.equal(t.ofType('hand_start').length, 1, 'still waiting on b');
  assert.deepEqual(t.e.snapshotFor('a').poker.next.ready, ['a']);
  t.e.handle('b', { type: 'next' });
  await t.c.advance(8000);
  assert.equal(t.ofType('hand_start').length, 2, 'both ready: dealt');
  // and if someone never answers, the house deals anyway
  await play(t, { policy: () => ({ move: 'fold' }), until: () => t.e.night && t.e.night.next });
  t.e.handle('a', { type: 'next' });
  await t.c.advance(HOLDEM_TIMING.NEXT_MS + 9000);
  assert.equal(t.ofType('hand_start').length, 3);
});

await test('house players play legal poker to the end of a night', async () => {
  const t = table({ allowBots: true, seed: 11 });
  t.e.addPlayer({ id: 'h', username: 'Host' }); t.e.sit('h', 0);
  for (let i = 0; i < 5; i++) assert.ok(t.e.addBot('h').player);
  t.e.setReady('h', true);
  // the human folds everything; the house plays it out among themselves
  await play(t, { policy: (id, L) => ({ move: L.canCheck ? 'check' : 'fold' }), until: () => t.ofType('game_over').length > 0, maxSteps: 400000, total: 6 * TABLE.STARTING_BALANCE });
  const bots = t.e.players.filter((p) => p.isBot);
  assert.ok(t.ofType('act').filter((x) => bots.some((b) => b.id === x.playerId) && ['raise', 'bet', 'allin'].includes(x.move)).length > 0, 'they bet and raise');
  assert.ok(t.ofType('peek').some((x) => bots.some((b) => b.id === x.playerId)), 'they look at their cards');
  // a turn id never comes round again, so an old click cannot act on a new turn
  const ids = t.ofType('turn').map((x) => x.turnId);
  assert.ok(t.ofType('hand_start').length > 3);
  assert.equal(new Set(ids).size, ids.length, 'turn ids are unique across the night');
});

await test('every line the dealer speaks during hold\'em exists, and none is reused from another game', async () => {
  const fs = await import('node:fs');
  const { LINES } = await import('../shared/dealerLines.js');
  const src = fs.readFileSync(new URL('../shared/games/holdemTable.js', import.meta.url), 'utf8') + fs.readFileSync(new URL('../shared/tableEngine.js', import.meta.url), 'utf8');
  const keys = [...src.matchAll(/_say(?:Wait)?\('(\w+)'/g)].map((m) => m[1]);
  assert.ok(keys.length > 15);
  for (const k of keys) assert.ok(Array.isArray(LINES[k]) && LINES[k].length, 'missing line: ' + k);
  const lineSrc = fs.readFileSync(new URL('../shared/dealerLines.js', import.meta.url), 'utf8');
  const declared = [...lineSrc.matchAll(/^  (\w+): \[/gm)].map((m) => m[1]);
  assert.equal(new Set(declared).size, declared.length, 'a key is declared twice: ' + declared.filter((k, i) => declared.indexOf(k) !== i));
  assert.ok(!/ante/i.test(LINES.pushAllIn.map((l) => l.text).join(' ')));
});

for (const [s, n, err] of results) console.log(`${s === 'ok' ? '✓' : '✗'} ${n}${err ? '\n   ' + (err.stack || err).toString().split('\n').slice(0, 4).join('\n   ') : ''}`);
const failed = results.filter((r) => r[0] !== 'ok').length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
