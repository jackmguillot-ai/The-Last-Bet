// Money that is kept from night to night: what you bring to a table,
// what goes on it when a night begins, what the survivor walks out with,
// starting again with $1000 after you die (or walk out), and getting your
// stake back when a night is called off.
// Run: node tests/money.test.mjs
import assert from 'node:assert/strict';
import { TableEngine } from '../shared/tableEngine.js';
import { PHASE, STATUS, TABLE } from '../shared/constants.js';
import { createRng } from '../shared/rng.js';
import { cleanMoney, sanitizeProfile } from '../shared/bots.js';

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
function startNight(e, ids, money = {}) {
  ids.forEach((id, i) => { if (!e.getPlayer(id)) e.addPlayer({ id, username: 'P' + id, money: money[id] }); if (e.getPlayer(id).seat == null) e.sit(id, i); });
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
const S = TABLE.STARTING_BALANCE;
const nightOver = (t, n = 1) => () => t.ofType('game_over').length >= n;
async function waitFor(t, cond, ms = 60000) {
  for (let i = 0; i < ms / 50; i++) { if (cond()) return; await t.c.advance(50); }
  assert.fail('waited too long');
}
const introDone = (t) => () => t.e.phase === PHASE.PLAYING;
const begun = (t) => () => t.e.phase === PHASE.INTRO || t.e.phase === PHASE.PLAYING;

await test('money from a profile is cleaned: whole dollars, at least $1, capped; anything else is $1000', async () => {
  assert.equal(cleanMoney(undefined), S);
  assert.equal(cleanMoney(null), S);
  assert.equal(cleanMoney('abc'), S);
  assert.equal(cleanMoney(0), S);
  assert.equal(cleanMoney(-50), S);
  assert.equal(cleanMoney(NaN), S);
  assert.equal(cleanMoney(Infinity), S);
  assert.equal(cleanMoney(2500.9), 2500);
  assert.equal(cleanMoney('7300'), 7300);
  assert.equal(cleanMoney(1e30), TABLE.MAX_MONEY);
  assert.equal(sanitizeProfile({ username: 'x', money: 4200 }).money, 4200);
  assert.equal(sanitizeProfile({}).money, S);
});

await test('you sit down with the money you carry; a newcomer carries $1000', async () => {
  const { e } = table();
  e.addPlayer({ id: 'rich', username: 'Rich', money: 9000 });
  e.addPlayer({ id: 'new', username: 'New' });
  const snap = e.snapshotFor(null);
  const rich = snap.players.find((p) => p.id === 'rich'), nu = snap.players.find((p) => p.id === 'new');
  assert.equal(rich.bank, 9000); assert.equal(rich.balance, 9000);
  assert.equal(nu.bank, S); assert.equal(nu.balance, S);
  // a reconnect cannot rewrite it
  e.addPlayer({ id: 'rich', username: 'Rich', money: 1e9 });
  assert.equal(e.getPlayer('rich').bank, 9000);
});

await test('a night: stakes on the table, the survivor keeps everything, the dead start again at $1000', async () => {
  const t = table();
  startNight(t.e, ['a', 'b'], { a: 5000 });
  await waitFor(t, begun(t));
  const a = t.e.getPlayer('a'), b = t.e.getPlayer('b');
  assert.equal(a.stake, 5000); assert.equal(a.balance, 5000); assert.equal(a.bank, S, 'while it is on the table, dying costs it');
  assert.equal(b.stake, S); assert.equal(b.balance, S);
  // the intro tells them they brought different money
  await waitFor(t, introDone(t));
  const intro = t.ofType('dealer').filter((x) => x.key === 'intro').map((x) => x.text).join(' ');
  assert.match(intro, /what you carried in/);
  await play(t, { until: nightOver(t), total: 6000 });
  const winner = t.e.players.find((p) => p.status === STATUS.WINNER), loser = t.e.players.find((p) => p !== winner);
  assert.equal(winner.bank, 6000, 'the survivor walks out with every chip');
  assert.equal(loser.bank, S, 'the dead start again with $1000');
  await t.c.advance(30000);
  assert.equal(t.e.phase, PHASE.LOBBY);
  assert.equal(winner.balance, 6000); assert.equal(loser.balance, S);
  assert.equal(winner.stake, null);
  const snap = t.e.snapshotFor(null);
  assert.equal(snap.players.find((p) => p.id === winner.id).bank, 6000);
  // and the next night is played with it
  startNight(t.e, ['a', 'b']);
  await waitFor(t, begun(t));
  assert.equal(winner.balance, 6000); assert.equal(loser.balance, S);
  await play(t, { until: nightOver(t, 2), total: 6000 + S });
  const w2 = t.e.players.find((p) => p.status === STATUS.WINNER);
  assert.equal(w2.bank, 6000 + S);
  assert.equal(t.e.players.find((p) => p !== w2).bank, S);
});

await test('everyone with the same money hears the amount', async () => {
  const t = table();
  startNight(t.e, ['a', 'b'], { a: 2500, b: 2500 });
  await waitFor(t, introDone(t));
  const intro = t.ofType('dealer').filter((x) => x.key === 'intro').map((x) => x.text).join(' ');
  assert.match(intro, /You begin with \$2,500\./);
});

await test('walking out of a night leaves your money on the table: you start again at $1000', async () => {
  const t = table();
  startNight(t.e, ['a', 'b', 'c'], { a: 8000 });
  await waitFor(t, introDone(t));
  assert.equal(t.e.phase, PHASE.PLAYING);
  assert.equal(t.e.getPlayer('a').bank, S, 'on the table, the house holds $1000 for you');
  assert.equal(t.e.getPlayer('a').balance, 8000);
  t.e.removePlayer('a', { forfeit: true });
  assert.ok(!t.e.getPlayer('a'));
  // what a returning 'a' would be told by its own client: the bank it was given was $1000
  await play(t, { until: nightOver(t) });
  const w = t.e.players.find((p) => p.status === STATUS.WINNER);
  assert.equal(w.bank, 8000 + 2 * S, 'the walk-out\'s money went to the survivor');
});

await test('a night called off (the Arka host left) gives every stake back', async () => {
  const t = table();
  startNight(t.e, ['a', 'b', 'c'], { a: 7000, b: 3000 });
  await waitFor(t, introDone(t));
  await t.c.advance(3000);
  assert.equal(t.e.phase, PHASE.PLAYING);
  const snap = t.e.snapshotFor(null);
  assert.equal(snap.players.find((p) => p.id === 'a').stake, 7000);
  const c2 = clock();
  const r = TableEngine.restore(snap, { rng: createRng(1), now: c2.now, schedule: c2.schedule, cancel: c2.cancel });
  assert.equal(r.phase, PHASE.LOBBY);
  assert.equal(r.getPlayer('a').bank, 7000); assert.equal(r.getPlayer('a').balance, 7000);
  assert.equal(r.getPlayer('b').bank, 3000);
  assert.equal(r.getPlayer('c').bank, S);
  // and a lobby snapshot restores the banks as they are
  const r2 = TableEngine.restore(r.snapshotFor(null), { rng: createRng(1), now: c2.now, schedule: c2.schedule, cancel: c2.cancel });
  assert.equal(r2.getPlayer('a').bank, 7000);
  t.e.destroy(); r.destroy(); r2.destroy();
});

await test('house players carry $1000 like anyone new', async () => {
  const { e } = table();
  e.addPlayer({ id: 'h', username: 'Host' });
  e.sit('h', 0);
  e.addBot('h');
  const bot = e.players.find((p) => p.isBot);
  assert.ok(bot);
  assert.equal(bot.bank, S); assert.equal(bot.balance, S);
});

for (const [s, n, err] of results) console.log(`${s === 'ok' ? '✓' : '✗'} ${n}${err ? '\n   ' + (err.stack || err).toString().split('\n').slice(0, 4).join('\n   ') : ''}`);
const failed = results.filter((r) => r[0] !== 'ok').length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
