// Baccarat and blackjack: the rules (card values, the third-card tableau,
// soft aces, payouts, insurance, legal moves) and whole nights at the
// authoritative table on a virtual clock (betting windows, forced bets,
// simultaneous blackjack play, the hole card kept secret until every seat is
// done, splits and doubles, timeouts, disconnects, walk-outs, survivors).
// Run: node tests/house.test.mjs
import assert from 'node:assert/strict';
import { TableEngine } from '../shared/tableEngine.js';
import { PHASE, STATUS } from '../shared/constants.js';
import { createRng } from '../shared/rng.js';
import { getGame } from '../shared/games/registry.js';
import { HOUSE, minBetFor } from '../shared/games/houseNight.js';
import {
  cardPoints, handTotal, isNatural, playerDraws, bankerDraws, playCoup, settleBets, freshShoe,
} from '../shared/games/baccarat.js';
import {
  freshDeck, handValue, isBlackjack, dealerHits, settleHand, settleInsurance, insuranceMax, legalMoves, basicStrategy,
} from '../shared/games/blackjack.js';
import { BLACKJACK_TIMING } from '../shared/games/blackjackTable.js';
import { LINES } from '../shared/dealerLines.js';

const results = [];
async function test(name, fn) {
  try { await fn(); results.push(['ok', name]); } catch (err) { results.push(['fail', name, err]); }
}
const C = (rank, suit = 's') => ({ rank, suit });
const A = 14, K = 13, Q = 12, J = 11;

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
function table(game, opts = {}) {
  const c = clock(), events = [];
  const e = new TableEngine({ rng: createRng(opts.seed ?? 7), now: c.now, schedule: c.schedule, cancel: c.cancel, onEvent: (ev) => events.push(ev), isPrivate: true, autoStart: false, ...opts });
  return { e, c, events, ofType: (t) => events.filter((x) => x.type === t) };
}
function begin(t, game, ids, bots = 0) {
  const { e } = t;
  ids.forEach((id, i) => { e.addPlayer({ id, username: 'P' + id }); e.sit(id, i); });
  for (let i = 0; i < bots; i++) e.addBot(ids[0]);
  assert.ok(e.selectGame(ids[0], game).ok);
  for (const id of ids.slice(1)) e.setReady(id, true);
  const r = e.start(ids[0]);
  assert.ok(r.ok, JSON.stringify(r));
}
async function until(t, pred, maxMs = 600000, step = 100) {
  for (let ms = 0; ms < maxMs; ms += step) { if (pred()) return true; await t.c.advance(step); }
  return pred();
}

// ======================================================================= rules
await test('baccarat: card values (A=1, 10/J/Q/K=0) and totals mod 10', () => {
  assert.equal(cardPoints(C(A)), 1);
  for (const r of [10, J, Q, K]) assert.equal(cardPoints(C(r)), 0);
  for (let r = 2; r <= 9; r++) assert.equal(cardPoints(C(r)), r);
  assert.equal(handTotal([C(7), C(8)]), 5);
  assert.equal(handTotal([C(9), C(K), C(A)]), 0);
  assert.ok(isNatural([C(4), C(4)]) && isNatural([C(9), C(Q)]) && !isNatural([C(7), C(Q)]));
});

await test('baccarat: the Player draws on 0-5, stands on 6-7, nobody draws on a natural', () => {
  assert.equal(playerDraws([C(2), C(3)], [C(2), C(2)]), true);
  assert.equal(playerDraws([C(3), C(3)], [C(2), C(2)]), false);
  assert.equal(playerDraws([C(K), C(Q)], [C(2), C(2)]), true);
  assert.equal(playerDraws([C(2), C(3)], [C(4), C(4)]), false, 'Banker natural');
  assert.equal(bankerDraws([C(2), C(2)], null, [C(9), C(K)]), false, 'Player natural');
});

await test('baccarat: the full Banker tableau', () => {
  const bank = (t) => (t === 0 ? [C(K), C(Q)] : t <= 9 ? [C(K), C(t === 1 ? A : t)] : null);
  const pl = [C(2), C(K)];
  // Player stood: Banker draws on 0..5
  for (let b = 0; b <= 7; b++) assert.equal(bankerDraws(bank(b), null, [C(3), C(3)]), b <= 5, 'stood ' + b);
  const third = (v) => (v === 0 ? C(K) : v === 1 ? C(A) : C(v));
  const expect = {
    0: () => true, 1: () => true, 2: () => true,
    3: (v) => v !== 8,
    4: (v) => v >= 2 && v <= 7,
    5: (v) => v >= 4 && v <= 7,
    6: (v) => v === 6 || v === 7,
    7: () => false,
  };
  for (let b = 0; b <= 7; b++) for (let v = 0; v <= 9; v++) assert.equal(bankerDraws(bank(b), third(v), pl), expect[b](v), `banker ${b}, p3 ${v}`);
});

await test('baccarat: coups from a shoe are dealt in order and decided correctly', () => {
  const rng = createRng(3);
  for (let n = 0; n < 4000; n++) {
    const shoe = rng.shuffle(freshShoe());
    const c = playCoup(() => shoe.pop());
    assert.equal(c.order[0].side, 'player'); assert.equal(c.order[1].side, 'banker');
    assert.equal(c.order[2].side, 'player'); assert.equal(c.order[3].side, 'banker');
    assert.ok(c.player.length >= 2 && c.player.length <= 3 && c.banker.length >= 2 && c.banker.length <= 3);
    if (c.natural) assert.ok(c.player.length === 2 && c.banker.length === 2);
    assert.equal(c.player.length === 3, playerDraws(c.player.slice(0, 2), c.banker.slice(0, 2)));
    assert.equal(c.banker.length === 3, bankerDraws(c.banker.slice(0, 2), c.player[2] || null, c.player.slice(0, 2)));
    const pt = handTotal(c.player), bt = handTotal(c.banker);
    assert.equal(c.winner, pt > bt ? 'player' : bt > pt ? 'banker' : 'tie');
  }
});

await test('baccarat: payouts (Player 1:1, Banker 0.95:1, Tie 8:1, P/B push on a tie)', () => {
  assert.deepEqual([settleBets({ player: 100 }, 'player').back, settleBets({ player: 100 }, 'banker').back, settleBets({ player: 100 }, 'tie').back], [200, 0, 100]);
  assert.deepEqual([settleBets({ banker: 100 }, 'banker').back, settleBets({ banker: 100 }, 'player').back, settleBets({ banker: 100 }, 'tie').back], [195, 0, 100]);
  assert.deepEqual([settleBets({ tie: 25 }, 'tie').back, settleBets({ tie: 25 }, 'player').back], [225, 0]);
  assert.equal(settleBets({ banker: 25 }, 'banker').back, 48, 'commission rounds down');
  const s = settleBets({ player: 100, tie: 50 }, 'tie');
  assert.equal(s.back, 100 + 450); assert.equal(s.net, 400); assert.equal(s.staked, 150);
});

await test('blackjack: a 52-card deck, card values, aces adjust between 11 and 1', () => {
  const d = freshDeck();
  assert.equal(d.length, 52); assert.equal(new Set(d.map((c) => c.rank + c.suit)).size, 52);
  assert.deepEqual(handValue([C(A), C(6)]), { total: 17, soft: true });
  assert.deepEqual(handValue([C(A), C(6), C(9)]), { total: 16, soft: false });
  assert.deepEqual(handValue([C(A), C(A)]), { total: 12, soft: true });
  assert.deepEqual(handValue([C(A), C(A), C(A), C(8)]), { total: 21, soft: true });
  assert.deepEqual(handValue([C(K), C(Q), C(2)]), { total: 22, soft: false });
  assert.deepEqual(handValue([C(J), { hidden: true }]), { total: 10, soft: false }, 'a hidden card counts nothing');
  assert.ok(isBlackjack([C(A), C(K)]) && !isBlackjack([C(A), C(K)], true) && !isBlackjack([C(7), C(7), C(7)]));
});

await test('blackjack: the dealer hits 16 and stands on 17 (soft 17 too)', () => {
  assert.ok(dealerHits([C(10), C(6)]));
  assert.ok(!dealerHits([C(10), C(7)]));
  assert.ok(!dealerHits([C(A), C(6)]), 'stands on soft 17');
  assert.ok(dealerHits([C(A), C(5)]));
});

await test('blackjack: payouts (3:2 blackjack, 1:1 wins, pushes, busts, insurance 2:1)', () => {
  const h = (cards, bet = 100, split = false) => ({ cards, bet, split });
  assert.deepEqual(settleHand(h([C(A), C(K)]), [C(10), C(9)]), { result: 'blackjack', back: 250 });
  assert.deepEqual(settleHand(h([C(A), C(K)], 25), [C(10), C(9)]), { result: 'blackjack', back: 62 }, '3:2 of 25 rounds down');
  assert.deepEqual(settleHand(h([C(A), C(K)]), [C(A), C(Q)]), { result: 'push', back: 100 });
  assert.deepEqual(settleHand(h([C(10), C(10)]), [C(A), C(Q)]), { result: 'lose', back: 0 });
  assert.deepEqual(settleHand(h([C(10), C(9)]), [C(10), C(8)]), { result: 'win', back: 200 });
  assert.deepEqual(settleHand(h([C(10), C(8)]), [C(10), C(8)]), { result: 'push', back: 100 });
  assert.deepEqual(settleHand(h([C(10), C(6)]), [C(10), C(6), C(K)]), { result: 'win', back: 200 }, 'dealer busts');
  assert.deepEqual(settleHand(h([C(10), C(6), C(9)]), [C(10), C(6), C(K)]), { result: 'bust', back: 0 }, 'you bust first: you lose');
  assert.deepEqual(settleHand(h([C(A), C(K)], 100, true), [C(10), C(9)]), { result: 'win', back: 200 }, '21 after a split is not a blackjack');
  assert.equal(insuranceMax(25), 12);
  assert.equal(settleInsurance(50, [C(A), C(K)]), 150);
  assert.equal(settleInsurance(50, [C(A), C(9)]), 0);
});

await test('blackjack: legal moves (double, split, split aces, money)', () => {
  const seat = (cards, extra = {}) => ({ hands: [{ cards, bet: 100, doubled: false, split: false, done: false, ...extra }] });
  assert.deepEqual(legalMoves(seat([C(5), C(6)]), 0, 1000), { hit: true, stand: true, double: true, split: false });
  assert.deepEqual(legalMoves(seat([C(8), C(8)]), 0, 1000), { hit: true, stand: true, double: true, split: true });
  assert.equal(legalMoves(seat([C(K), C(Q)]), 0, 1000).split, true, 'any two ten-value cards');
  assert.equal(legalMoves(seat([C(8), C(8)]), 0, 99).split, false, 'not enough money');
  assert.equal(legalMoves(seat([C(5), C(6)]), 0, 99).double, false);
  assert.equal(legalMoves(seat([C(5), C(2), C(3)]), 0, 1000).double, false, 'only on two cards');
  assert.equal(legalMoves(seat([C(A), C(A)], { split: true }), 0, 1000).split, false, 'no resplitting aces');
  const four = { hands: [0, 1, 2, 3].map(() => ({ cards: [C(8), C(8)], bet: 100, done: false })) };
  assert.equal(legalMoves(four, 0, 1000).split, false, 'four hands at most');
  assert.equal(legalMoves(seat([C(5), C(6)], { done: true }), 0, 1000), null);
  assert.equal(basicStrategy([C(8), C(8)], C(10), { canDouble: true, canSplit: true }), 'split');
  assert.equal(basicStrategy([C(6), C(5)], C(6), { canDouble: true, canSplit: false }), 'double');
  assert.equal(basicStrategy([C(10), C(7)], C(A), { canDouble: true, canSplit: false }), 'stand');
});

await test('registry: poker, baccarat and blackjack are all playable; house games need one player', () => {
  for (const id of ['holdem', 'baccarat', 'blackjack']) assert.equal(getGame(id).status, 'ready');
  assert.equal(getGame('baccarat').minSeats, 1);
  assert.equal(getGame('holdem').minSeats, 2);
  assert.equal(minBetFor(1), 25); assert.equal(minBetFor(10), 250);
});

await test('every line the dealer speaks at the house games exists', async () => {
  const fs = await import('node:fs');
  const src = ['houseNight.js', 'baccaratTable.js', 'blackjackTable.js'].map((f) => fs.readFileSync(new URL('../shared/games/' + f, import.meta.url), 'utf8')).join('\n')
    + fs.readFileSync(new URL('../shared/tableEngine.js', import.meta.url), 'utf8');
  const keys = [...src.matchAll(/_say(?:Wait)?\('(\w+)'/g)].map((m) => m[1]);
  assert.ok(keys.length > 20);
  for (const k of keys) assert.ok(Array.isArray(LINES[k]) && LINES[k].length, 'missing line: ' + k);
  for (const k of ['programBaccarat', 'rulesBaccarat', 'programBlackjack', 'rulesBlackjack']) assert.ok(LINES[k].length);
});

// ======================================================================= baccarat nights
await test('baccarat: a night with bots to the end; every payout matches the coup, balances add up', async () => {
  const t = table('baccarat', { seed: 11 });
  begin(t, 'baccarat', ['a'], 3);
  const { e, ofType } = t;
  const me = e.getPlayer('a');
  let hands = 0;
  // I bet on whatever the hand number says, and confirm
  const ok = await until(t, () => {
    const s = e.snapshotFor('a').baccarat;
    if (s && s.betting && me.status === STATUS.PLAYING && !(e.night.bets.get('a') || {}).confirmed) {
      const spot = ['player', 'banker', 'tie'][s.handNo % 3];
      const amt = Math.min(me.balance, s.minBet * (1 + (s.handNo % 2)));
      const r = e.handle('a', { type: 'baccarat', move: 'bet', bet: { [spot]: amt }, confirm: true });
      assert.ok(r.ok, JSON.stringify(r));
      hands++;
    }
    return e.phase === PHASE.LOBBY || e.phase === PHASE.ENDED;
  }, 20 * 60000);
  assert.ok(ok, 'the night ends');
  assert.ok(hands >= 1);
  // each coup: payouts agree with settleBets on the bets placed
  const res = ofType('bac_result');
  assert.ok(res.length >= 1 && res.length <= 10);
  for (const pay of ofType('house_payout')) {
    const verdict = res.filter((r) => r.at <= pay.at).pop();
    const bet = ofType('house_bet').filter((b) => b.playerId === pay.playerId && b.at <= pay.at && b.confirmed).pop();
    const s = settleBets(bet.bet, verdict.winner);
    assert.equal(pay.back, s.back);
  }
  // the cards: four out, revealed one by one, the third cards only after
  const reveals = ofType('bac_reveal');
  assert.ok(reveals.every((r) => r.card && r.card.rank));
  const go = ofType('game_over')[0];
  assert.ok(go, 'game over');
  for (const r of go.results) if (r.survived) assert.equal(r.bank, r.balance);
});

await test('baccarat: hidden cards stay hidden until the dealer turns them, for every viewer', async () => {
  const t = table('baccarat', { seed: 2 });
  begin(t, 'baccarat', ['a', 'b']);
  const { e } = t;
  await until(t, () => e.night && e.night.window);
  e.handle('a', { type: 'baccarat', move: 'bet', bet: { player: 50 }, confirm: true });
  e.handle('b', { type: 'baccarat', move: 'bet', bet: { banker: 25, tie: 25 }, confirm: true });
  await until(t, () => e.night.coup && e.night.coup.out === 4);
  for (const v of ['a', 'b', null]) {
    const s = e.snapshotFor(v).baccarat;
    assert.equal(s.player.cards.length, 2);
    assert.ok(s.player.cards.every((c) => c.hidden && !c.rank), 'face down for ' + v);
    assert.equal(JSON.stringify(s).includes('"rank"'), false);
  }
  // others see my bet (and I see theirs)
  const s = e.snapshotFor('b').baccarat;
  assert.equal(s.bets.find((b) => b.playerId === 'a').player, 50);
  await until(t, () => e.night.coup && e.night.coup.up.size === 1);
  const s2 = e.snapshotFor(null).baccarat;
  assert.ok(s2.player.cards[0].rank && s2.player.cards[1].hidden);
});

await test('baccarat: bets are checked by the table (window, money, minimum, confirm once)', async () => {
  const t = table('baccarat', { seed: 4 });
  begin(t, 'baccarat', ['a', 'b']);
  const { e } = t;
  await until(t, () => e.night);
  assert.equal(e.handle('a', { type: 'baccarat', move: 'bet', bet: { player: 50 } }).error, 'Bets are closed.');
  await until(t, () => e.night && e.night.window);
  const me = e.getPlayer('a');
  const start = me.balance;
  assert.ok(e.handle('a', { type: 'baccarat', move: 'bet', bet: { player: start + 1 } }).error);
  assert.ok(e.handle('a', { type: 'baccarat', move: 'bet', bet: { player: 5 }, confirm: true }).error, 'below the minimum');
  assert.ok(e.handle('a', { type: 'baccarat', move: 'bet', bet: { player: -500, banker: 'lots' } }).ok, 'nonsense counts as nothing');
  assert.equal(me.balance, start);
  assert.ok(e.handle('a', { type: 'baccarat', move: 'bet', bet: { player: 100 } }).ok);
  assert.equal(me.balance, start - 100);
  assert.ok(e.handle('a', { type: 'baccarat', move: 'bet', bet: { banker: 40 } }).ok, 'changed: the old bet comes back first');
  assert.equal(me.balance, start - 40);
  assert.ok(e.handle('a', { type: 'baccarat', move: 'confirm' }).ok);
  assert.ok(e.handle('a', { type: 'baccarat', move: 'bet', bet: { banker: 400 } }).error, 'confirmed is final');
  assert.equal(e.handle('a', { type: 'blackjack', move: 'bet', amount: 50 }).error, null, 'the wrong game');
  assert.equal(e.handle('a', { type: 'poker', move: 'call' }).error, null);
  // b never bets: the house bets the minimum for them when the clock runs out
  const before = e.getPlayer('b').balance;
  await t.c.advance(HOUSE.BET_MS + 100);
  const f = t.ofType('house_bet').find((x) => x.playerId === 'b' && x.forced);
  assert.ok(f, 'forced bet');
  assert.equal(e.getPlayer('b').balance, before - minBetFor(1));
});

await test('baccarat: the betting window closes early once everyone has confirmed', async () => {
  const t = table('baccarat', { seed: 5 });
  begin(t, 'baccarat', ['a']);
  const { e } = t;
  await until(t, () => e.night && e.night.window);
  const at = t.c.now();
  e.handle('a', { type: 'baccarat', move: 'bet', bet: { tie: 25 }, confirm: true });
  await until(t, () => t.ofType('bets_closed').length);
  assert.ok(t.c.now() - at < 1000);
});

// ======================================================================= blackjack nights
function bjPolicy(t, id) {
  const { e } = t;
  const s = e.snapshotFor(id).blackjack;
  if (!s) return;
  const p = e.getPlayer(id);
  if (s.betting && p.status === STATUS.PLAYING && !(e.night.bets.get(id) || {}).confirmed) {
    e.handle(id, { type: 'blackjack', move: 'bet', amount: Math.min(p.balance, s.minBet * 2), confirm: true });
  }
  if (s.insurance && !s.seats.find((x) => x.playerId === id).insDecided) e.handle(id, { type: 'blackjack', move: 'insurance', take: true });
  const me = s.seats.find((x) => x.playerId === id);
  if (me && me.legal && s.phase === 'playing') {
    const h = me.hands[me.active];
    const m = basicStrategy(h.cards, s.dealer.cards[0], { canDouble: me.legal.double, canSplit: me.legal.split });
    const r = e.handle(id, { type: 'blackjack', move: m, hand: me.active, turn: me.turnId });
    assert.ok(r && (r.ok || r.error === null), m + ' ' + JSON.stringify(r));
  }
}

await test('blackjack: a night with bots to the end; every hand settles by the rules', async () => {
  const t = table('blackjack', { seed: 21 });
  begin(t, 'blackjack', ['a', 'b'], 2);
  const { e, ofType } = t;
  const ok = await until(t, () => { bjPolicy(t, 'a'); bjPolicy(t, 'b'); return e.phase === PHASE.LOBBY; }, 30 * 60000, 250);
  assert.ok(ok, 'the night ends');
  const pays = ofType('house_payout');
  assert.ok(pays.length >= 4);
  for (const pay of pays) for (const r of pay.results) assert.ok(['blackjack', 'win', 'push', 'lose', 'bust'].includes(r.result));
  assert.ok(ofType('bj_deal').length >= 2);
  assert.ok(ofType('game_over').length === 1);
});

await test('blackjack: the hole card is secret until every seat is done, then the dealer plays to 17', async () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const t = table('blackjack', { seed });
    begin(t, 'blackjack', ['a', 'b']);
    const { e } = t;
    await until(t, () => e.night && e.night.window);
    e.handle('a', { type: 'blackjack', move: 'bet', amount: 100, confirm: true });
    e.handle('b', { type: 'blackjack', move: 'bet', amount: 50, confirm: true });
    await until(t, () => e.night.phase === 'playing' || e.night.phase === 'settle');
    const d = e.night.dealer;
    if (e.night.phase === 'playing') {
      for (const v of ['a', 'b', null]) {
        const s = e.snapshotFor(v).blackjack;
        assert.ok(s.dealer.cards[1].hidden && !s.dealer.cards[1].rank, 'hidden for ' + v);
        assert.equal(s.dealer.total, handValue([d.cards[0]]).total, 'only the up card counts');
      }
      // a finishes; the dealer still waits for b
      e.handle('a', { type: 'blackjack', move: 'stand' });
      await t.c.advance(3000);
      if (!e.night.seats.get('b').done) {
        assert.equal(e.night.dealer.revealed, false, 'waits for b');
        assert.equal(t.ofType('bj_hole').length, 0);
      }
      e.handle('b', { type: 'blackjack', move: 'stand' });
      await until(t, () => t.ofType('bj_hole').length);
    }
    await until(t, () => t.ofType('house_payout').length >= 2);
    const dc = d.cards;
    const v = handValue(dc).total;
    const anyLive = [...e.night.seats.values()].some((s) => s.hands.some((h) => h.status !== 'bust' && h.status !== 'blackjack'));
    if (anyLive && !isBlackjack(dc)) { assert.ok(v >= 17, 'dealer stands on 17+: ' + v); assert.ok(!dealerHits(dc.slice(0, -1)) === false || dc.length === 2); }
  }
});

await test('blackjack: players act independently and at once (no waiting on each other)', async () => {
  const t = table('blackjack', { seed: 8 });
  begin(t, 'blackjack', ['a', 'b', 'c']);
  const { e } = t;
  for (let tries = 0; tries < 10; tries++) {
    await until(t, () => e.night && e.night.window);
    for (const id of ['a', 'b', 'c']) e.handle(id, { type: 'blackjack', move: 'bet', amount: 25, confirm: true });
    await until(t, () => e.night.phase === 'playing' || e.night.phase === 'dealer' || e.night.phase === 'settle');
    if (e.night.phase === 'playing' && ['a', 'b', 'c'].every((id) => !e.night.seats.get(id).done)) break;
    await until(t, () => e.night.phase === 'idle' || e.night.phase === 'betting');
  }
  assert.equal(e.night.phase, 'playing');
  // c moves first, then a, then b: all accepted, each on their own clock
  const seen = e.snapshotFor('a').blackjack.seats;
  assert.ok(seen.every((s) => s.left > 0 && s.turnId != null), 'every seat has its own clock');
  for (const id of ['c', 'a', 'b']) {
    const r = e.handle(id, { type: 'blackjack', move: 'hit' });
    assert.ok(r.ok, id);
  }
  // everyone sees everyone's cards
  const s = e.snapshotFor('b').blackjack;
  for (const id of ['a', 'b', 'c']) assert.ok(s.seats.find((x) => x.playerId === id).hands[0].cards.length >= 3);
  assert.ok(t.ofType('bj_card').length >= 3);
});

await test('blackjack: a seat that runs out its clock stands; a stale turn id is ignored', async () => {
  const t = table('blackjack', { seed: 9 });
  begin(t, 'blackjack', ['a']);
  const { e } = t;
  for (let tries = 0; tries < 10; tries++) {
    await until(t, () => e.night && e.night.window);
    e.handle('a', { type: 'blackjack', move: 'bet', amount: 25, confirm: true });
    await until(t, () => ['playing', 'dealer', 'settle'].includes(e.night.phase));
    if (e.night.phase === 'playing') break;
    await until(t, () => e.night.phase === 'idle' || e.night.phase === 'betting');
  }
  const s = e.night.seats.get('a');
  const old = s.turnId;
  const cards = s.hands[0].cards.length;
  e.handle('a', { type: 'blackjack', move: 'hit', turn: old });
  if (!s.done) {
    assert.equal(e.handle('a', { type: 'blackjack', move: 'hit', turn: old }).error, null, 'that turn has passed');
    assert.equal(s.hands[0].cards.length, cards + 1);
    await t.c.advance(BLACKJACK_TIMING.TURN_MS + 50);
    assert.ok(s.done, 'stood for me');
    assert.equal(s.hands[0].status, 'stand');
  }
});

// A table with the deck stacked: the next cards drawn are `cards` (in order).
function stack(e, cards) { e.night.deck = e.night.deck.concat(cards.slice().reverse()); }

async function stacked(seed, ids, cards) {
  const t = table('blackjack', { seed });
  begin(t, 'blackjack', ids);
  const { e } = t;
  await until(t, () => e.night && e.night.window);
  stack(e, cards);
  return t;
}

await test('blackjack: split pairs, a card each, then play each hand; doubles double the bet', async () => {
  // deal order: a1 D1 a2 D2 ... then a's split second cards and draws
  const t = await stacked(1, ['a'], [C(8, 'h'), C(10, 'c'), C(8, 'd'), C(7, 'c'), C(3, 's'), C(9, 'h'), C(5, 'd')]);
  const { e } = t;
  const me = e.getPlayer('a');
  e.handle('a', { type: 'blackjack', move: 'bet', amount: 100, confirm: true });
  await until(t, () => e.night.phase === 'playing');
  const bal = me.balance;
  assert.ok(e.handle('a', { type: 'blackjack', move: 'split' }).ok);
  assert.equal(me.balance, bal - 100, 'the split costs another bet');
  const s = e.night.seats.get('a');
  assert.equal(s.hands.length, 2);
  assert.deepEqual(s.hands[0].cards.map((c) => c.rank), [8, 3]);
  // 8+3 = 11: double
  assert.ok(e.handle('a', { type: 'blackjack', move: 'double' }).ok);
  assert.equal(s.hands[0].bet, 200); assert.equal(me.balance, bal - 200);
  assert.deepEqual(s.hands[0].cards.map((c) => c.rank), [8, 3, 9]);
  assert.ok(s.hands[0].done);
  // the second hand gets its second card now: 8+5 = 13; stand
  assert.equal(s.active, 1);
  assert.deepEqual(s.hands[1].cards.map((c) => c.rank), [8, 5]);
  assert.ok(e.handle('a', { type: 'blackjack', move: 'stand' }).ok);
  await until(t, () => t.ofType('house_payout').length);
  // dealer 10+7 = 17: hand one (20) wins 400 back, hand two (13) loses
  const pay = t.ofType('house_payout')[0];
  assert.deepEqual(pay.results.map((r) => r.result), ['win', 'lose']);
  assert.equal(pay.back, 400);
  assert.equal(me.balance, bal - 200 + 400);
  // and the snapshot shows two hands to everyone
});

await test('blackjack: player blackjack pays 3:2; dealer ace offers insurance; dealer blackjack ends it at once', async () => {
  // a: A K (blackjack), dealer shows 9: paid 3:2
  let t = await stacked(2, ['a'], [C(A), C(9), C(K), C(8)]);
  let me = t.e.getPlayer('a');
  t.e.handle('a', { type: 'blackjack', move: 'bet', amount: 100, confirm: true });
  let bal = me.balance;
  await until(t, () => t.ofType('house_payout').length);
  assert.ok(t.ofType('bj_blackjack').length === 1);
  assert.equal(t.ofType('house_payout')[0].results[0].result, 'blackjack');
  assert.equal(me.balance, bal + 250);

  // dealer A up, K under: insurance offered, taken; dealer blackjack; insurance pays 2:1, the hand loses
  t = await stacked(3, ['a'], [C(10), C(A), C(9), C(K)]);
  me = t.e.getPlayer('a');
  t.e.handle('a', { type: 'blackjack', move: 'bet', amount: 100, confirm: true });
  await until(t, () => t.e.night.phase === 'insurance');
  assert.equal(t.e.snapshotFor('a').blackjack.insurance != null, true);
  bal = me.balance;
  assert.ok(t.e.handle('a', { type: 'blackjack', move: 'insurance', take: true }).ok);
  assert.equal(me.balance, bal - 50);
  await until(t, () => t.ofType('house_payout').length);
  assert.ok(t.ofType('bj_dealer_blackjack').length === 1);
  assert.equal(t.ofType('bj_turn').length, 0, 'nobody plays against a dealer blackjack');
  const pay = t.ofType('house_payout')[0];
  assert.equal(pay.results[0].result, 'lose');
  assert.equal(pay.back, 150);
  assert.equal(me.balance, bal - 50 + 150);

  // dealer A up, nothing under: insurance lost, play goes on
  t = await stacked(4, ['a'], [C(10), C(A), C(9), C(7)]);
  me = t.e.getPlayer('a');
  t.e.handle('a', { type: 'blackjack', move: 'bet', amount: 100, confirm: true });
  await until(t, () => t.e.night.phase === 'insurance');
  t.e.handle('a', { type: 'blackjack', move: 'insurance', take: true });
  await until(t, () => t.e.night.phase === 'playing');
  assert.ok(t.ofType('bj_insurance_lost').length === 1);
  assert.equal(t.e.snapshotFor(null).blackjack.dealer.cards[1].hidden, true, 'still hidden after the peek');
  t.e.handle('a', { type: 'blackjack', move: 'stand' });
  await until(t, () => t.ofType('house_payout').length);
  // 19 v soft 18 (A+7): win
  assert.equal(t.ofType('house_payout')[0].results[0].result, 'win');
});

await test('blackjack: busting, dealer busting, and pushes', async () => {
  // a: 10 6, hits K -> bust (dealer 10 7)
  let t = await stacked(5, ['a'], [C(10), C(10), C(6), C(7), C(K)]);
  t.e.handle('a', { type: 'blackjack', move: 'bet', amount: 50, confirm: true });
  await until(t, () => t.e.night.phase === 'playing');
  t.e.handle('a', { type: 'blackjack', move: 'hit' });
  assert.ok(t.ofType('bj_bust').length === 1);
  await until(t, () => t.ofType('house_payout').length);
  assert.equal(t.ofType('house_payout')[0].results[0].result, 'bust');
  assert.equal(t.ofType('bj_dealer_card').length, 0, 'with every hand bust the dealer does not draw');

  // dealer 10 6 draws K and busts; a stands on 12 and wins
  t = await stacked(6, ['a'], [C(10), C(10), C(2), C(6), C(K)]);
  t.e.handle('a', { type: 'blackjack', move: 'bet', amount: 50, confirm: true });
  await until(t, () => t.e.night.phase === 'playing');
  t.e.handle('a', { type: 'blackjack', move: 'stand' });
  await until(t, () => t.ofType('house_payout').length);
  assert.ok(t.ofType('bj_dealer_bust').length === 1);
  assert.equal(t.ofType('house_payout')[0].results[0].result, 'win');
  assert.equal(t.ofType('house_payout')[0].back, 100);

  // push: 18 v 18
  t = await stacked(7, ['a'], [C(10), C(10), C(8), C(8)]);
  t.e.handle('a', { type: 'blackjack', move: 'bet', amount: 50, confirm: true });
  await until(t, () => t.e.night.phase === 'playing');
  t.e.handle('a', { type: 'blackjack', move: 'stand' });
  await until(t, () => t.ofType('house_payout').length);
  assert.equal(t.ofType('house_payout')[0].results[0].result, 'push');
  assert.equal(t.ofType('house_payout')[0].back, 50);
});

await test('blackjack: illegal moves are refused by the table', async () => {
  const t = await stacked(8, ['a'], [C(10), C(10), C(6), C(7), C(2)]);
  const { e } = t;
  e.handle('a', { type: 'blackjack', move: 'bet', amount: 50, confirm: true });
  await until(t, () => e.night.phase === 'playing');
  assert.ok(e.handle('a', { type: 'blackjack', move: 'split' }).error, '10 6 is not a pair');
  assert.ok(e.handle('a', { type: 'blackjack', move: 'fly' }).error);
  e.handle('a', { type: 'blackjack', move: 'hit' });
  assert.ok(e.handle('a', { type: 'blackjack', move: 'double' }).error, 'no doubling on three cards');
  assert.equal(e.handle('zzz', { type: 'blackjack', move: 'hit' }).error, null);
});

await test('blackjack: a dropped player is stood for, a walk-out forfeits, and the dealer goes on', async () => {
  const t = table('blackjack', { seed: 13 });
  begin(t, 'blackjack', ['a', 'b']);
  const { e } = t;
  for (let tries = 0; tries < 10; tries++) {
    await until(t, () => e.night && e.night.window);
    e.handle('a', { type: 'blackjack', move: 'bet', amount: 25, confirm: true });
    e.handle('b', { type: 'blackjack', move: 'bet', amount: 25, confirm: true });
    await until(t, () => ['playing', 'dealer', 'settle'].includes(e.night.phase));
    if (e.night.phase === 'playing' && !e.night.seats.get('a').done && !e.night.seats.get('b').done) break;
    await until(t, () => e.night.phase === 'idle' || e.night.phase === 'betting');
  }
  e.disconnect('b');
  await t.c.advance(2000);
  assert.ok(e.night.seats.get('b').done, 'stood for the dropped player');
  e.removePlayer('a', { forfeit: true });
  await until(t, () => t.ofType('house_payout').length >= 1);
  assert.ok(t.ofType('bj_hole').length === 1);
});

await test('house night: a dead player is settled; survivors walk out with what they hold (all of them)', async () => {
  const t = table('blackjack', { seed: 31 });
  begin(t, 'blackjack', ['a', 'b']);
  const { e } = t;
  // a bets everything every hand and never plays (the house stands for them); b bets the minimum
  const ok = await until(t, () => {
    const s = e.snapshotFor('a').blackjack;
    if (s && s.betting) {
      const a = e.getPlayer('a'), b = e.getPlayer('b');
      if (a && a.status === STATUS.PLAYING && !(e.night.bets.get('a') || {}).confirmed) e.handle('a', { type: 'blackjack', move: 'bet', amount: a.balance, confirm: true });
      if (b && b.status === STATUS.PLAYING && !(e.night.bets.get('b') || {}).confirmed) e.handle('b', { type: 'blackjack', move: 'bet', amount: Math.min(b.balance, s.minBet), confirm: true });
    }
    return e.phase === PHASE.LOBBY;
  }, 40 * 60000, 250);
  assert.ok(ok);
  const go = t.ofType('game_over')[0];
  const survivors = go.results.filter((r) => r.survived);
  const dead = t.ofType('eliminated');
  assert.equal(survivors.length + dead.length, 2);
  for (const r of survivors) { assert.equal(r.bank, r.balance); assert.ok(r.balance > 0); }
  for (const d of dead) { const r = go.results.find((x) => x.playerId === d.playerId); assert.equal(r.bank, 1000); }
  assert.equal(t.ofType('winner').length, survivors.length);
  // back in the lobby: survivors carry their winnings
  for (const r of survivors) assert.equal(e.getPlayer(r.playerId).balance, r.bank);
});

await test('house games: a hand\'s verdict shows with the cards and never carries into the next hand', async () => {
  for (const game of ['baccarat', 'blackjack']) {
    const t = table(game, { seed: 5 });
    begin(t, game, ['a'], 2);
    const { e } = t;
    let withCards = 0, stale = 0, hands = new Set();
    await until(t, () => {
      const s = e.snapshotFor('a')[game];
      if (s) {
        hands.add(s.handNo);
        if (s.result && s.result.handNo !== s.handNo) stale++;
        const cardsOut = game === 'baccarat' ? s.player.cards.length >= 2 : s.dealer && s.dealer.cards.length >= 2;
        if (s.result && cardsOut) withCards++;
      }
      return hands.size >= 3;
    }, 20 * 60000, 50);
    assert.equal(stale, 0, game + ': no stale verdict');
    assert.ok(withCards > 0, game + ': the verdict is in the state while the cards are still on the felt');
  }
});

await test('a house game can be started by one player alone; hold\'em still needs two', () => {
  const t = table('blackjack');
  t.e.addPlayer({ id: 'a', username: 'Pa' }); t.e.sit('a', 0);
  assert.ok(t.e.start('a').error, 'poker needs two');
  assert.ok(t.e.selectGame('a', 'blackjack').ok);
  assert.ok(t.e.start('a').ok);
});

// ============================================================== skip vote
await test('directions: a majority of the people at the table skips them (5 need 3; house players do not vote)', async () => {
  const t = table('blackjack');
  begin(t, 'blackjack', ['a', 'b', 'c', 'd', 'e'], 2);
  await until(t, () => t.e.phase === PHASE.INTRO && t.e.skipVote);
  const tally = (id) => t.e.snapshotFor(id).skip;
  assert.deepEqual([tally('a').votes, tally('a').needed, tally('a').canVote], [0, 3, true]);
  const bot = t.e.players.find((p) => p.isBot);
  assert.ok(t.e.handle(bot.id, { type: 'skip' }).error, 'a house player cannot vote');
  assert.equal(t.e.handle('a', { type: 'skip' }).error, null);
  assert.equal(t.e.handle('a', { type: 'skip' }).error, null, 'pressing twice is still one vote');
  t.e.handle('b', { type: 'skip' });
  assert.deepEqual([tally('c').votes, tally('c').needed, tally('a').mine, tally('c').mine], [2, 3, true, false], 'reads Skip 2/3');
  // the online transport sends one snapshot to everyone (viewer null): who
  // may vote and who has must be in it for each screen to draw its button
  const pub = t.e.snapshotFor(null).skip;
  assert.deepEqual([pub.votes, pub.needed, [...pub.voted].sort(), [...pub.voters].sort()], [2, 3, ['a', 'b'], ['a', 'b', 'c', 'd', 'e']]);
  t.e.handle('b', { type: 'skip', on: false });
  assert.equal(tally('c').votes, 1, 'a vote can be taken back');
  t.e.handle('b', { type: 'skip' });
  const linesBefore = t.ofType('dealer').length;
  await t.c.advance(200);
  assert.equal(t.e.phase, PHASE.INTRO, 'two of five is not enough');
  t.e.handle('c', { type: 'skip' });
  assert.equal(t.ofType('skip_directions').length, 1);
  assert.equal(tally('a').done, true, 'the tally says it is done (the button goes away)');
  await until(t, () => t.e.phase === PHASE.PLAYING, 4000, 50);
  assert.equal(t.e.phase, PHASE.PLAYING, 'the game starts within moments');
  assert.equal(t.e.snapshotFor('a').skip, null);
  const spoken = t.ofType('dealer').slice(linesBefore).map((x) => x.key);
  assert.deepEqual(spoken.filter((k) => k === 'rules' || k === 'intro'), [], 'no more directions after the skip: ' + spoken);
  assert.ok(spoken.includes('skipped'));
});

await test('directions: one person alone skips at once; a leaver lowers the bar; without a vote they run in full', async () => {
  const solo = table('blackjack');
  begin(solo, 'blackjack', ['a'], 3);
  await until(solo, () => solo.e.phase === PHASE.INTRO && solo.e.skipVote);
  assert.deepEqual([solo.e.snapshotFor('a').skip.votes, solo.e.snapshotFor('a').skip.needed], [0, 1]);
  solo.e.handle('a', { type: 'skip' });
  await until(solo, () => solo.e.phase === PHASE.PLAYING, 4000, 50);
  assert.equal(solo.e.phase, PHASE.PLAYING);

  const t = table('holdem');
  begin(t, 'holdem', ['a', 'b', 'c']);
  await until(t, () => t.e.phase === PHASE.INTRO && t.e.skipVote);
  t.e.handle('a', { type: 'skip' });
  assert.deepEqual([t.e.snapshotFor('a').skip.votes, t.e.snapshotFor('a').skip.needed], [1, 2]);
  t.e.disconnect('c');
  // 2 connected: still needs 2
  assert.equal(t.e.snapshotFor('a').skip.needed, 2);
  t.e.disconnect('b');
  assert.equal(t.ofType('skip_directions').length, 1, 'a lone voter left is a majority');

  const full = table('baccarat');
  begin(full, 'baccarat', ['a', 'b']);
  await until(full, () => full.e.phase === PHASE.PLAYING);
  assert.equal(full.ofType('skip_directions').length, 0);
  const keys = full.ofType('dealer').map((x) => x.key);
  assert.ok(keys.filter((k) => k === 'intro').length === LINES.intro.length && keys.includes('rules') && !keys.includes('skipped'));
  assert.ok(full.e.handle('a', { type: 'skip' }).error, 'nothing to skip once play has begun');
});

for (const [s, n, err] of results) console.log(`${s === 'ok' ? '✓' : '✗'} ${n}${err ? '\n   ' + (err.stack || err).toString().split('\n').slice(0, 4).join('\n   ') : ''}`);
const failed = results.filter((r) => r[0] !== 'ok').length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
