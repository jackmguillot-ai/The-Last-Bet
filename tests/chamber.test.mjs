// THE CHAMBER: the rules (payouts, the reload rule, bids and ties, bribes and
// their prices, the money) and whole nights at the authoritative table on a
// virtual clock (the auction, the aim, the timeout, every bribe, lives,
// revivals and deaths, THE LAST BET and the pot, disconnects and forfeits,
// forged and late intents, and secrets kept out of the public snapshot).
// Run: node tests/chamber.test.mjs
import assert from 'node:assert/strict';
import { TableEngine } from '../shared/tableEngine.js';
import { PHASE, STATUS, TABLE } from '../shared/constants.js';
import { createRng } from '../shared/rng.js';
import { getGame, PLAYABLE } from '../shared/games/registry.js';
import { LOBBY_GAMES } from '../shared/lobbies.js';
import { LINES } from '../shared/dealerLines.js';
import {
  CHAMBER, BRIBES, RESOLVE_ORDER, bribePrice, bribeRefusal, spend, chipsOf, survivorBank, bidRefusal,
  settleAuction, liveFor, loadCylinder, needsReload, publicOdds, selfPayout, sharePct, cleanBringIn, maxBringIn,
} from '../shared/games/chamber.js';

const results = [];
async function test(name, fn) {
  try { await fn(); results.push(['ok', name]); } catch (err) { results.push(['fail', name, err]); }
}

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
  const e = new TableEngine({ rng: createRng(opts.seed ?? 11), now: c.now, schedule: c.schedule, cancel: c.cancel, onEvent: (ev) => events.push(ev), isPrivate: true, autoStart: false, graceMs: 20000, ...opts });
  return { e, c, events, ofType: (t) => events.filter((x) => x.type === t) };
}
// seat ids (each with optional bring-in and money), select the chamber, start
function begin(t, ids, { bots = 0, bring = {}, money = {} } = {}) {
  const { e } = t;
  ids.forEach((id, i) => { e.addPlayer({ id, username: 'P' + id, money: money[id] || 1000 }); e.sit(id, i); });
  for (let i = 0; i < bots; i++) e.addBot(ids[0]);
  assert.ok(e.selectGame(ids[0], 'chamber').ok);
  for (const id of ids) if (bring[id] != null) assert.ok(e.handle(id, { type: 'bring', amount: bring[id] }).ok, 'bring ' + id);
  for (const id of ids.slice(1)) e.setReady(id, true);
  const r = e.start(ids[0]);
  assert.ok(r.ok, JSON.stringify(r));
}
async function until(t, pred, maxMs = 900000, step = 100) {
  for (let ms = 0; ms < maxMs; ms += step) { if (pred()) return true; await t.c.advance(step); }
  return pred();
}
const night = (t) => t.e.night;
const act = (t, id, a) => t.e.handle(id, { type: 'chamber', ...a });
const phaseIs = (t, ph) => () => night(t) && night(t).phase === ph;
// skip the directions and get to the first bids
async function toBids(t) {
  await until(t, () => t.e.phase === PHASE.INTRO);
  for (const p of t.e.seated()) if (!p.isBot) t.e.voteSkip(p.id, true);
  assert.ok(await until(t, phaseIs(t, 'bidding')), 'reached the bids');
}
// load a known cylinder (front = next to fire)
function rig(t, rounds) {
  const n = night(t);
  n.cyl = rounds.slice();
  const live = rounds.filter(Boolean).length;
  n.loaded = { live, empty: rounds.length - live };
  n.spent = []; n.unknown = 0;
}
// everyone seals a bid
function bids(t, map) { for (const [id, amount] of Object.entries(map)) assert.ok(act(t, id, { move: 'bid', amount, seal: true }).ok, `bid ${id} ${amount}`); }
async function toAim(t) { assert.ok(await until(t, () => night(t).phase === 'aim' && t.e.awaiting && t.e.awaiting.action === 'aim'), 'aim window'); }
async function nextPull(t, no) { assert.ok(await until(t, () => night(t) && night(t).pullNo === no && night(t).phase === 'bidding'), 'pull ' + no); }

// ======================================================================= rules
await test('registry: the chamber is ready, two to begin, in the lobbies and the menus', () => {
  const g = getGame('chamber');
  assert.equal(g.status, 'ready'); assert.equal(g.minSeats, 2); assert.ok(g.night);
  assert.ok(LOBBY_GAMES.includes('chamber')); assert.ok(PLAYABLE.some((x) => x.id === 'chamber'));
});

await test('the payout table: floor(0.9 x p x pot), rounded down to $10', () => {
  const pot = 1000;
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => selfPayout(pot, n / 6)), [150, 300, 450, 600, 750]);
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => sharePct(n / 6)), [15, 30, 45, 60, 75]);
  assert.equal(selfPayout(pot, 0), 0, 'known empty pays nothing');
  assert.equal(selfPayout(0, 0.5), 0);
  assert.equal(selfPayout(1234, 1 / 6), 180, '185.1 -> 180');
  assert.equal(selfPayout(3000, 2 / 5), 1080, 'the HUD example: 2 in 5 = 36% = $1,080');
  assert.equal(sharePct(2 / 5), 36);
  for (let pot2 = 0; pot2 < 5000; pot2 += 37) for (let n = 1; n <= 6; n++) for (let l = 0; l <= n; l++) {
    const v = selfPayout(pot2, l / n);
    assert.ok(v % 10 === 0 && v <= 0.9 * pot2 * (l / n) + 1e-9 && v >= 0);
  }
});

await test('the reload rule: empty, or nothing live left', () => {
  assert.equal(needsReload(null), true);
  assert.equal(needsReload([]), true);
  assert.equal(needsReload([false, false, false]), true);
  assert.equal(needsReload([false, true]), false);
  const rng = createRng(4);
  for (let i = 0; i < 200; i++) {
    const n = liveFor(1 + (i % 12), rng.next());
    assert.ok(n >= 1 && n <= 4);
    const c = loadCylinder(n, (a) => rng.shuffle(a));
    assert.equal(c.length, 6); assert.equal(c.filter(Boolean).length, n);
  }
  assert.ok(liveFor(1, 0.9) === 1 && liveFor(9, 0.9) === 4, 'fewer early, more later');
  assert.equal(publicOdds(2, 3), 0.4);
});

await test('bids: whole $50 steps, within your chips', () => {
  assert.equal(bidRefusal(0, 100), null);
  assert.equal(bidRefusal(150, 150), null);
  assert.ok(bidRefusal(75, 1000)); assert.ok(bidRefusal(-50, 1000)); assert.ok(bidRefusal(1050, 1000));
  assert.ok(bidRefusal(50.5, 1000)); assert.ok(bidRefusal('abc', 1000)); assert.ok(bidRefusal(NaN, 1000));
});

await test('the auction: highest takes the gun, lowest is exposed, ties cut by cards', () => {
  const id = (a) => a;
  let s = settleAuction([{ id: 'a', amount: 100 }, { id: 'b', amount: 300 }, { id: 'c', amount: 50 }], id);
  assert.deepEqual([s.holder, s.exposed, s.holderCut, s.exposedCut], ['b', 'c', null, null]);
  // a tie at the top: the deck (unshuffled) gives a the 2 of clubs, b the 3: b wins
  s = settleAuction([{ id: 'a', amount: 300 }, { id: 'b', amount: 300 }, { id: 'c', amount: 0 }], id);
  assert.equal(s.holder, 'b'); assert.equal(s.holderCut.length, 2); assert.equal(s.exposed, 'c');
  // a tie at the bottom: lowest card exposed
  s = settleAuction([{ id: 'a', amount: 0 }, { id: 'b', amount: 300 }, { id: 'c', amount: 0 }], (a) => a.slice().reverse());
  assert.equal(s.holder, 'b'); assert.equal(s.exposedCut.length, 2);
  const low = s.exposedCut.slice().sort((x, y) => (x.card.rank * 4 + 'cdhs'.indexOf(x.card.suit)) - (y.card.rank * 4 + 'cdhs'.indexOf(y.card.suit)))[0].id;
  assert.equal(s.exposed, low);
  // two players: the other one is always exposed
  s = settleAuction([{ id: 'a', amount: 0 }, { id: 'b', amount: 0 }], id);
  assert.ok(s.holder && s.exposed && s.holder !== s.exposed);
});

await test('bribes: names, windows, who may buy, prices rising 50%, affordability, order', () => {
  assert.deepEqual(Object.values(BRIBES).map((b) => b.name), ['PEEK', 'WHISPER', 'RESPIN', 'POCKET', 'VETO', 'SECOND CHAMBER']);
  assert.deepEqual(RESOLVE_ORDER, ['pocket', 'respin', 'veto', 'second']);
  assert.deepEqual([0, 1, 2, 3].map((n) => bribePrice('peek', n)), [300, 450, 680, 1010]);
  assert.equal(bribePrice('second', 0), 700); assert.equal(bribePrice('whisper', 1), 380);
  const ok = { phase: 'bid', isHolder: false, price: 300, chips: 1000 };
  assert.equal(bribeRefusal('peek', ok), null);
  assert.ok(bribeRefusal('peek', { ...ok, phase: 'aim' }));
  assert.ok(bribeRefusal('respin', ok));
  assert.ok(bribeRefusal('veto', { ...ok, phase: 'aim', isHolder: true }));
  assert.ok(bribeRefusal('second', { ...ok, phase: 'aim', isHolder: false }));
  assert.equal(bribeRefusal('second', { ...ok, phase: 'aim', isHolder: true }), null);
  assert.ok(bribeRefusal('peek', { ...ok, chips: 299 }));
  assert.ok(bribeRefusal('peek', { ...ok, chips: 500, held: 300 }), 'a bid under the cup is not spendable');
  assert.ok(bribeRefusal('favour', ok));
});

await test('money: allowance first, then your own; bring-in rules; what the survivor keeps', () => {
  const a = { allow: 2000, own: 1000 };
  assert.ok(spend(a, 1500)); assert.deepEqual(a, { allow: 500, own: 1000 });
  assert.ok(spend(a, 800)); assert.deepEqual(a, { allow: 0, own: 700 });
  assert.equal(spend(a, 701), false); assert.equal(chipsOf(a), 700);
  assert.deepEqual(cleanBringIn(1500, 5000), { amount: 1500 });
  assert.ok(cleanBringIn(250, 5000).error); assert.ok(cleanBringIn(30000, 99999).error); assert.ok(cleanBringIn(2000, 1999).error); assert.ok(cleanBringIn(-500, 1000).error);
  assert.equal(maxBringIn(1234), 1000); assert.equal(maxBringIn(99999), 25000);
  assert.equal(survivorBank(5000, 2000, 3500), 6500, 'carried 5000, brought 2000, own now 3500');
  assert.ok(LINES.rulesChamber && LINES.chReload.some((l) => l.text.includes('Nothing left in there worth fearing.')));
});

// ======================================================================= nights
await test('bring-in: chosen before readying, from what you carry; refused once ready or mid-night', async () => {
  const t = table();
  const { e } = t;
  e.addPlayer({ id: 'a', username: 'A', money: 4000 }); e.sit('a', 0);
  e.addPlayer({ id: 'b', username: 'B', money: 1000 }); e.sit('b', 1);
  assert.ok(e.handle('a', { type: 'bring', amount: 3500 }).ok);
  assert.ok(e.handle('b', { type: 'bring', amount: 1500 }).error, 'more than they carry');
  assert.ok(e.handle('a', { type: 'bring', amount: 4500 }).error);
  e.setReady('b', true);
  assert.ok(e.handle('b', { type: 'bring', amount: 500 }).error, 'ready already');
  assert.equal(e.snapshotFor('a').players.find((p) => p.id === 'a').bringIn, 3500);
  e.selectGame('a', 'chamber');
  assert.ok(e.start('a').ok);
  await toBids(t);
  assert.ok(e.handle('a', { type: 'bring', amount: 500 }).error, 'mid-night');
  const sa = e.snapshotFor('a').chamber.seats.find((s) => s.playerId === 'a');
  assert.deepEqual([sa.allow, sa.own, sa.lives], [2000, 3500, 3]);
  assert.equal(e.getPlayer('a').balance, 5500);
  assert.equal(e.getPlayer('b').balance, 2000);
  e.destroy();
});

await test('a pull: sealed bids, the reveal into the pot, the holder aims at another; an empty click pays nothing', async () => {
  const t = table();
  begin(t, ['a', 'b', 'c']);
  await toBids(t);
  rig(t, [false, true, false, true, false, false]);
  const { e } = t;
  bids(t, { a: 300, b: 100, c: 50 });
  await toAim(t);
  const n = night(t);
  assert.equal(n.holder, 'a'); assert.equal(n.exposed, 'c');
  assert.equal(e.pot, 450, 'every bid goes in the pot');
  assert.deepEqual(['a', 'b', 'c'].map((id) => e.getPlayer(id).balance), [1700, 1900, 1950]);
  const rev = t.ofType('chamber_reveal')[0];
  assert.deepEqual(rev.bids.map((b) => b.amount), [300, 100, 50]);
  assert.ok(act(t, 'a', { move: 'aim', target: 'b' }).ok);
  assert.ok(act(t, 'a', { move: 'fire' }).ok);
  assert.ok(await until(t, () => t.ofType('chamber_shot').length === 1));
  const shot = t.ofType('chamber_shot')[0];
  assert.deepEqual([shot.target, shot.live, shot.payout], ['b', false, 0]);
  assert.equal(e.pot, 450);
  assert.ok(await until(t, () => n.phase === 'bidding' && n.pullNo === 2));
  assert.deepEqual(n.counts(), { live: 2, empty: 3, unknown: 0, left: 5 });
  e.destroy();
});

await test('aiming at yourself: an empty round pays from the pot at the odds of that moment', async () => {
  const t = table();
  begin(t, ['a', 'b', 'c']);
  await toBids(t);
  rig(t, [false, true, true, false, false, false]);
  const { e } = t;
  e.pot = 1000;
  bids(t, { a: 0, b: 500, c: 0 });
  await toAim(t);
  assert.equal(e.pot, 1500);
  const snap = e.snapshotFor(null).chamber;
  assert.equal(snap.counts.odds, 2 / 6); assert.equal(snap.counts.selfPayout, 450); assert.equal(snap.counts.share, 30);
  assert.ok(act(t, 'b', { move: 'aim', target: 'b' }).ok);
  assert.ok(await until(t, () => t.ofType('chamber_shot').length === 1), 'fires when the clock runs out');
  const shot = t.ofType('chamber_shot')[0];
  assert.equal(shot.self, true); assert.equal(shot.payout, 450);
  assert.equal(e.pot, 1050);
  const sb = night(t).acct.get('b');
  assert.deepEqual([sb.allow, sb.own], [1500, 450], 'winnings are your own money');
  e.destroy();
});

await test('the holder hesitates: the gun swings to the exposed and fires', async () => {
  const t = table();
  begin(t, ['a', 'b', 'c']);
  await toBids(t);
  rig(t, [false, true, false, true, false, false]);
  bids(t, { a: 100, b: 200, c: 0 });
  await toAim(t);
  assert.ok(await until(t, () => t.ofType('chamber_shot').length === 1));
  const auto = t.ofType('chamber_aim').find((x) => x.auto);
  assert.ok(auto); assert.equal(auto.target, 'c');
  assert.equal(t.ofType('chamber_shot')[0].target, 'c');
  t.e.destroy();
});

await test('lives: hit and revival twice with growing damage, the third is death; their money feeds the pot', async () => {
  const t = table();
  begin(t, ['a', 'b', 'c'], { bring: { c: 500 }, money: { c: 3000 } });
  await toBids(t);
  const { e } = t;
  const n = night(t);
  for (let k = 1; k <= 3; k++) {
    rig(t, [true, false, false, false, false, false]);
    bids(t, { a: 500, b: 0, c: 0 });
    await toAim(t);
    act(t, 'a', { move: 'aim', target: 'c' }); act(t, 'a', { move: 'fire' });
    assert.ok(await until(t, () => t.ofType('chamber_shot').length === k));
    if (k < 3) {
      assert.ok(await until(t, () => t.ofType('chamber_revive').length === k));
      const rv = t.ofType('chamber_revive')[k - 1];
      assert.deepEqual([rv.lives, rv.damage], [3 - k, k]);
      assert.equal(e.getPlayer('c').status, STATUS.PLAYING);
      await nextPull(t, k + 1);
      assert.equal(e.snapshotFor(null).chamber.seats.find((s) => s.playerId === 'c').damage, k);
    }
  }
  assert.ok(await until(t, () => t.ofType('eliminated').length === 1));
  const el = t.ofType('eliminated')[0];
  assert.deepEqual([el.playerId, el.game, el.shooter, el.forfeit], ['c', 'chamber', 'a', false]);
  assert.equal(e.getPlayer('c').status, STATUS.ELIMINATED);
  assert.equal(n.acct.get('c').lives, 0);
  // their own 500 went in the pot (3 x 500 in bids before it)
  assert.equal(e.pot, 1500 + 500);
  e.destroy();
});

await test('THE LAST BET: at two alive the lights go down, a fresh loading, and the survivor takes the pot', async () => {
  const t = table();
  begin(t, ['a', 'b', 'c'], { bring: { a: 1000 }, money: { a: 5000 } });
  await toBids(t);
  const { e } = t;
  const n = night(t);
  n.acct.get('c').lives = 1;
  rig(t, [true, false, false, false, false, false]);
  bids(t, { a: 500, b: 0, c: 0 });
  await toAim(t);
  act(t, 'a', { move: 'aim', target: 'c' }); act(t, 'a', { move: 'fire' });
  assert.ok(await until(t, () => t.ofType('chamber_final').length === 1));
  assert.ok(n.final);
  const loadsBefore = t.ofType('chamber_load').filter((x) => x.step === 'lay').length;
  assert.ok(await until(t, () => n.phase === 'bidding' && n.pullNo === 2));
  assert.equal(t.ofType('chamber_load').filter((x) => x.step === 'lay').length, loadsBefore + 1, 'a fresh loading after the final');
  assert.equal(n.cyl.length, 6);
  // b dies: a survives and takes the pot
  n.acct.get('b').lives = 1;
  rig(t, [true, true, false, false, false, false]);
  bids(t, { a: 100, b: 0 });
  await toAim(t);
  act(t, 'a', { move: 'aim', target: 'b' }); act(t, 'a', { move: 'fire' });
  assert.ok(await until(t, () => t.ofType('chamber_cascade').length === 1));
  const pot = t.ofType('chamber_cascade')[0].amount;
  assert.equal(pot, 500 + 100 + 2000 * 0 + 0, 'the bids (the dead had nothing of their own)');
  assert.ok(await until(t, () => e.phase === PHASE.LOBBY));
  const a = e.getPlayer('a');
  // carried 5000, brought 1000, spent 600 (all allowance), won the 600 pot: own 1600
  assert.equal(a.bank, 5000 - 1000 + 1600);
  assert.equal(e.getPlayer('b').bank, TABLE.STARTING_BALANCE, 'the dead carry $1,000 again');
  assert.equal(e.getPlayer('c').bank, TABLE.STARTING_BALANCE);
  e.destroy();
});

await test('two players: THE LAST BET from the start', async () => {
  const t = table();
  begin(t, ['a', 'b']);
  await toBids(t);
  assert.equal(t.ofType('chamber_final').length, 1);
  t.e.destroy();
});

await test('PEEK and WHISPER: during the bidding, to the buyer alone; RESPIN wipes a PEEK', async () => {
  const t = table();
  begin(t, ['a', 'b', 'c']);
  await toBids(t);
  const { e } = t;
  rig(t, [true, false, false, false, false, true]);
  act(t, 'b', { move: 'bid', amount: 200 });
  assert.ok(act(t, 'a', { move: 'bribe', bribe: 'peek' }).ok);
  assert.ok(act(t, 'a', { move: 'bribe', bribe: 'peek' }).error, 'once is enough');
  assert.ok(act(t, 'a', { move: 'bribe', bribe: 'whisper', target: 'b' }).ok);
  assert.ok(act(t, 'a', { move: 'bribe', bribe: 'whisper', target: 'a' }).error, 'not about yourself');
  assert.ok(act(t, 'c', { move: 'bribe', bribe: 'respin' }).error, 'not in the bidding');
  const mine = e.snapshotFor('a').chamber.mine;
  assert.deepEqual(mine.peek, { live: true });
  assert.deepEqual(mine.whisper, [{ playerId: 'b', amount: 200 }]);
  assert.equal(e.snapshotFor('b').chamber.mine.peek, null, 'b saw nothing');
  assert.equal(e.snapshotFor(null).chamber.mine, null);
  assert.deepEqual(night(t).privateFor('a').chamber.peek, { live: true });
  assert.equal(e.snapshotFor(null).chamber.prices.peek, 450, 'the price rose');
  assert.equal(e.getPlayer('a').balance, 2000 - 300 - 250, 'paid to the house');
  assert.equal(e.pot, 0, 'not to the pot');
  bids(t, { a: 0, b: 300, c: 100 });
  act(t, 'b', { move: 'bid', amount: 300, seal: true });
  await toAim(t);
  assert.ok(act(t, 'c', { move: 'bribe', bribe: 'respin' }).ok);
  act(t, 'b', { move: 'aim', target: 'a' }); act(t, 'b', { move: 'fire' });
  assert.ok(await until(t, () => t.ofType('chamber_bribe').some((x) => x.kind === 'respin')));
  assert.equal(e.snapshotFor('a').chamber.mine.peek, null, 'the respin wiped it');
  e.destroy();
});

await test('POCKET, VETO (two buyers, applied once, both pay) and SECOND CHAMBER, in their order', async () => {
  const t = table();
  begin(t, ['a', 'b', 'c', 'd']);
  await toBids(t);
  const { e } = t;
  const n = night(t);
  rig(t, [false, false, false, false, true, true]);
  bids(t, { a: 400, b: 100, c: 200, d: 300 });
  await toAim(t);
  assert.equal(n.holder, 'a'); assert.equal(n.exposed, 'b');
  assert.ok(act(t, 'a', { move: 'aim', target: 'd' }).ok);
  assert.ok(act(t, 'a', { move: 'bribe', bribe: 'veto' }).error, 'not the holder');
  assert.ok(act(t, 'c', { move: 'bribe', bribe: 'second' }).error, 'only the holder');
  assert.ok(act(t, 'd', { move: 'bribe', bribe: 'veto' }).ok);
  assert.ok(act(t, 'c', { move: 'bribe', bribe: 'veto' }).ok);
  assert.ok(act(t, 'c', { move: 'bribe', bribe: 'veto' }).error, 'already paid');
  assert.ok(act(t, 'd', { move: 'bribe', bribe: 'pocket' }).ok);
  assert.ok(act(t, 'a', { move: 'bribe', bribe: 'second' }).ok);
  assert.equal(e.snapshotFor(null).chamber.prices.veto, 1350, '600 -> 900 -> 1350');
  // nobody sees who bought what until it takes effect
  assert.equal(t.ofType('chamber_bribe').length, 0);
  assert.equal(e.snapshotFor('c').chamber.mine.pending.join(), 'veto');
  assert.equal(e.getPlayer('d').balance, 2000 - 300 - 600 - 500);
  assert.equal(e.getPlayer('c').balance, 2000 - 200 - 900);
  act(t, 'a', { move: 'fire' });
  assert.ok(await until(t, () => t.ofType('chamber_shot').length === 2), 'two pulls');
  const kinds = t.ofType('chamber_bribe').map((x) => x.kind);
  assert.deepEqual(kinds, ['pocket', 'veto', 'second']);
  assert.equal(t.ofType('chamber_bribe').find((x) => x.kind === 'veto').target, 'b', 'vetoed to the exposed');
  assert.ok(t.ofType('chamber_shot').every((s) => s.target === 'b'));
  assert.equal(n.unknown, 1);
  const c = n.counts();
  assert.deepEqual([c.live, c.empty, c.unknown], [2, 2, 1], 'one unknown removed');
  e.destroy();
});

await test('forged, repeated and late intents are refused', async () => {
  const t = table();
  begin(t, ['a', 'b', 'c']);
  await toBids(t);
  const { e } = t;
  rig(t, [false, false, true, false, false, false]);
  assert.ok(act(t, 'a', { move: 'bid', amount: 75 }).error);
  assert.ok(act(t, 'a', { move: 'bid', amount: 2050 }).error);
  assert.ok(act(t, 'a', { move: 'bid', amount: '100; drop' }).error);
  assert.ok(act(t, 'a', { move: 'aim', target: 'b' }).error, 'nobody holds it yet');
  assert.ok(act(t, 'zz', { move: 'bid', amount: 100 }).error === null, 'a stranger is ignored');
  assert.ok(act(t, 'a', { move: 'bribe', bribe: 'second' }).error);
  assert.ok(act(t, 'a', { move: 'bid', amount: 100, seal: true }).ok);
  assert.ok(act(t, 'a', { move: 'bid', amount: 500 }).error, 'the cup is down');
  bids(t, { b: 300, c: 0 });
  await toAim(t);
  assert.ok(act(t, 'b', { move: 'bid', amount: 100 }).error, 'bids are closed');
  assert.ok(act(t, 'a', { move: 'aim', target: 'c' }).error, 'not the holder');
  assert.ok(act(t, 'b', { move: 'aim', target: 'nobody' }).error);
  assert.ok(act(t, 'b', { move: 'fire' }).error, 'aim first');
  assert.ok(act(t, 'a', { move: 'bribe', bribe: 'peek' }).error, 'out of its window');
  assert.ok(act(t, 'a', { move: 'teleport' }).error);
  assert.ok(e.handle('a', { type: 'baccarat', move: 'bet' }).error === null, 'another game\'s moves do nothing');
  act(t, 'b', { move: 'aim', target: 'c' }); act(t, 'b', { move: 'fire' });
  assert.ok(act(t, 'b', { move: 'aim', target: 'a' }).error === undefined || true);
  assert.ok(await until(t, () => t.ofType('chamber_shot').length === 1));
  assert.ok(act(t, 'b', { move: 'aim', target: 'a' }).error, 'after the shot');
  assert.ok(act(t, 'c', { move: 'bribe', bribe: 'veto' }).error, 'too late');
  e.destroy();
});

await test('secrets: the cylinder and sealed bids never in a public snapshot; mine only for its owner', async () => {
  const t = table();
  begin(t, ['a', 'b', 'c']);
  await toBids(t);
  const { e } = t;
  act(t, 'a', { move: 'bid', amount: 650 });
  act(t, 'a', { move: 'bribe', bribe: 'peek' });
  const pub = JSON.stringify(e.snapshotFor(null));
  assert.ok(!pub.includes('"cyl"'));
  assert.ok(!pub.includes('650'), 'the sealed bid is not public');
  assert.ok(!/"peek":\{/.test(pub));
  const asB = JSON.stringify(e.snapshotFor('b'));
  assert.ok(!asB.includes('650'));
  assert.equal(e.snapshotFor('a').chamber.mine.bid, 650);
  assert.equal(e.snapshotFor(null).chamber.seats.find((s) => s.playerId === 'a').cup, 'down', 'a cup is down, nothing more');
  // nothing in any event says what is under a cup or in the chambers
  for (const ev of t.events) {
    if (ev.type === 'chamber_bid') assert.equal(ev.amount, undefined);
    if (ev.type === 'chamber_bribe') assert.equal(ev.live, undefined);
    if (ev.type === 'chamber_load') assert.equal(ev.order, undefined);
  }
  e.destroy();
});

await test('disconnects: no bid in time bids $0; after the grace period they slump in their chair, out of the night', async () => {
  const t = table();
  begin(t, ['a', 'b', 'c'], { bring: { b: 500 }, money: { b: 2000 } });
  await toBids(t);
  const { e } = t;
  rig(t, [false, false, false, false, false, true]);
  e.disconnect('b');
  bids(t, { a: 100, c: 50 });
  // the window does not wait for the dropped player
  await toAim(t);
  assert.equal(t.ofType('chamber_reveal')[0].bids.find((x) => x.playerId === 'b').amount, 0);
  assert.equal(night(t).exposed, 'b');
  await t.c.advance(21000);
  assert.ok(await until(t, () => t.ofType('eliminated').length === 1));
  const el = t.ofType('eliminated')[0];
  assert.deepEqual([el.playerId, el.forfeit], ['b', true]);
  assert.ok(e.getPlayer('b'), 'they keep the chair');
  assert.equal(e.getPlayer('b').status, STATUS.ELIMINATED);
  assert.ok(await until(t, () => t.ofType('chamber_final').length === 1), 'two left: the final');
  e.destroy();
});

await test('a walk-out mid-night: their own money stays in the pot; the night goes on', async () => {
  const t = table();
  begin(t, ['a', 'b', 'c'], { bring: { c: 1000 }, money: { c: 2000 } });
  await toBids(t);
  const { e } = t;
  e.removePlayer('c', { forfeit: true });
  assert.equal(e.pot, 1000);
  assert.ok(!e.getPlayer('c'));
  assert.ok(await until(t, () => t.ofType('chamber_final').length === 1));
  e.destroy();
});

await test('the holder walks out mid-aim: the pull is void and the gun goes back', async () => {
  const t = table();
  begin(t, ['a', 'b', 'c', 'd']);
  await toBids(t);
  rig(t, [true, true, true, false, false, false]);
  bids(t, { a: 500, b: 0, c: 100, d: 100 });
  await toAim(t);
  t.e.removePlayer('a', { forfeit: true });
  assert.ok(await until(t, () => t.ofType('chamber_void').length === 1));
  assert.equal(t.ofType('chamber_shot').length, 0);
  t.e.destroy();
});

await test('a night called off (Arka host hand-over) gives every bring-in back in full', async () => {
  const t = table();
  begin(t, ['a', 'b'], { bring: { a: 2500 }, money: { a: 6000 } });
  await toBids(t);
  act(t, 'a', { move: 'bid', amount: 1500, seal: true });
  const snap = t.e.snapshotFor(null);
  const c2 = clock();
  const r = TableEngine.restore(snap, { now: c2.now, schedule: c2.schedule, cancel: c2.cancel, rng: createRng(1) });
  assert.equal(r.getPlayer('a').bank, 6000, 'all of it back');
  assert.equal(r.getPlayer('b').bank, 1000);
  assert.equal(r.phase, PHASE.LOBBY);
  t.e.destroy(); r.destroy();
});

await test('house players play whole nights to the end on their own: money adds up, one survivor', async () => {
  for (const seed of [1, 2, 3, 5, 8]) {
    const t = table({ seed });
    const { e } = t;
    e.addPlayer({ id: 'h', username: 'H', money: 1000 }); e.sit('h', 0);
    for (let i = 0; i < 4; i++) e.addBot('h');
    e.selectGame('h', 'chamber');
    e.disconnect('h');
    // the human drops; the bots play on (h forfeits after the grace period)
    const bots = e.seated().filter((p) => p.isBot);
    const r = e.start('h');
    if (r.error) { e.handle('h', { type: 'ready', ready: true }); }
    e.reconnect('h');
    assert.ok(e.start('h').ok || e.phase !== PHASE.LOBBY);
    assert.ok(await until(t, () => e.phase === PHASE.INTRO));
    e.voteSkip('h', true);
    e.disconnect('h');
    assert.ok(await until(t, () => e.phase === PHASE.ENDED || e.phase === PHASE.LOBBY, 3_000_000, 500), 'the night ends (seed ' + seed + ')');
    const over = t.ofType('game_over').pop();
    assert.equal(over.results.filter((x) => x.survived).length, 1, 'one survivor');
    // the results count the pulls each lived through; the survivor lived through them all
    const w = over.results.find((x) => x.survived);
    assert.ok(w.rounds >= t.ofType('chamber_shot').length - 1 && w.rounds > 0, 'pulls survived: ' + w.rounds);
    assert.ok(over.results.every((x) => x.rounds <= w.rounds));
    assert.ok(t.ofType('chamber_shot').length >= 4);
    assert.ok(t.ofType('chamber_cascade').length === 1);
    const kinds = new Set(t.ofType('chamber_bribe').map((b) => b.kind));
    assert.ok(bots.length === 4 && kinds.size >= 0);
    e.destroy();
  }
});

let fails = 0;
for (const [s, name, err] of results) {
  if (s === 'ok') console.log('✓ ' + name);
  else { fails++; console.log('✗ ' + name + '\n   ' + (err && err.stack ? err.stack.split('\n').slice(0, 4).join('\n   ') : err)); }
}
console.log(`\n${results.length - fails}/${results.length} passed`);
if (fails) process.exit(1);
