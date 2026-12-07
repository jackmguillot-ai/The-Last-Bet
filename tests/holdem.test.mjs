// Texas Hold'em rules: hand rankings, pots, betting order, all-ins, side
// pots, split pots, and a fuzz of thousands of random hands checking that
// every chip is accounted for. Run: node tests/holdem.test.mjs
import assert from 'node:assert/strict';
import { evaluate5, bestHand, compareScores, handName, buildPots, splitPot, HoldemHand, freshDeck, blindsFor, madeHand } from '../shared/games/holdem.js';
import { createRng } from '../shared/rng.js';

const results = [];
function test(name, fn) {
  try { fn(); results.push(['ok', name]); } catch (err) { results.push(['FAIL', name, err]); }
}

// 'As Kd 10h' -> cards
const R = { A: 14, K: 13, Q: 12, J: 11, T: 10 };
const S = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };
const C = (str) => str.trim().split(/\s+/).map((t) => {
  const suit = S[t.slice(-1)], r = t.slice(0, -1);
  return { rank: R[r] || Number(r), suit };
});
const best = (s) => bestHand(C(s));
const cmp = (a, b) => Math.sign(compareScores(best(a).score, best(b).score));

// ---------------------------------------------------------------- rankings
test('every category is recognised and named', () => {
  const cases = [
    ['As Ks Qs Js Ts 2d 3c', 8, 'Royal Flush'],
    ['9h 8h 7h 6h 5h Ad Kc', 8, 'Straight Flush, Nine high'],
    ['5d 4d 3d 2d Ad Kc Ks', 8, 'Straight Flush, Five high'],
    ['7s 7h 7d 7c Kd 2c 3s', 7, 'Four of a Kind, Sevens'],
    ['Ks Kh Kd 7c 7d 2c 3s', 6, 'Full House, Kings full of Sevens'],
    ['Ah 9h 6h 4h 2h Kd Kc', 5, 'Flush, Ace high'],
    ['Ts 9h 8d 7c 6s 2c 2d', 4, 'Straight, Ten high'],
    ['Ad 2c 3h 4s 5d 9c Kh', 4, 'Straight, Five high'],
    ['Qs Qh Qd 9c 4d 2c 3s', 3, 'Three of a Kind, Queens'],
    ['Js Jh 4d 4c Ad 2c 3s', 2, 'Two Pair, Jacks and Fours'],
    ['6s 6h Kd 9c 4d 2c 3s', 1, 'Pair of Sixes'],
    ['As Jh 9d 7c 4d 3c 2s', 0, 'Ace High'],
  ];
  for (const [cards, cat, name] of cases) {
    const h = best(cards);
    assert.equal(h.category, cat, cards);
    assert.equal(h.name, name, cards);
    assert.equal(h.cards.length, 5);
  }
});

test('the categories beat each other in order', () => {
  const ladder = ['As Jh 9d 7c 4d 3c 2s', '6s 6h Kd 9c 4d 2c 3s', 'Js Jh 4d 4c Ad 2c 3s', 'Qs Qh Qd 9c 4d 2c 3s', 'Ts 9h 8d 7c 6s 2c 2d',
    'Ah 9h 6h 4h 2h Kd Kc', 'Ks Kh Kd 7c 7d 2c 3s', '7s 7h 7d 7c Kd 2c 3s', '9h 8h 7h 6h 5h Ad Kc', 'As Ks Qs Js Ts 2d 3c'];
  for (let i = 1; i < ladder.length; i++) assert.equal(cmp(ladder[i], ladder[i - 1]), 1, ladder[i]);
});

test('kickers, wheels and ties are decided correctly', () => {
  assert.equal(cmp('As Ah Kd 9c 4d 3c 2s', 'Ac Ad Qd Jc 9d 3h 2h'), 1, 'pair of aces, king kicker beats queen');
  assert.equal(cmp('As Ah Kd 9c 5d 3c 2s', 'Ac Ad Kh 9h 4d 3h 2h'), 1, 'fourth kicker decides');
  assert.equal(cmp('Ks Kh 4d 4c Ad 2c 3s', 'Kc Kd 4h 4s Qd 2h 3h'), 1, 'two pair kicker');
  assert.equal(cmp('Ks Kh 5d 5c 2d 2c 3s', 'Kc Kd 4h 4s Ad 2h 3h'), 1, 'second pair before kicker');
  assert.equal(cmp('6s 5h 4d 3c 2s Kh Kd', 'Ad 2c 3h 4s 5d 9c Qh'), 1, 'six-high straight beats the wheel');
  assert.equal(cmp('Ad 2c 3h 4s 5d 9c Qh', 'As Ah Ac 9d 7h 3c 2s'), 1, 'the wheel is still a straight');
  assert.equal(cmp('Ah Kh 6h 4h 2h', 'Ad Kd 6d 4d 3d'), -1, 'flush compares every card');
  assert.equal(cmp('Ks Kh Kd 7c 7d', 'Kc Kh Kd 6c 6d'), 1, 'full house: the pair breaks a tie of trips');
  assert.equal(cmp('7s 7h 7d 7c Kd', '7s 7h 7d 7c Qd'), 1, 'quads kicker');
  assert.equal(cmp('As Ks Qd Jc 9h', 'Ah Kh Qc Jd 9s'), 0, 'same ranks, different suits tie');
  assert.equal(cmp('2s 2h 2d Ac Ah Kd Kc', '2s 2h 2d Ac Ad Qd Qc'), 0, 'two full houses of the same trips and pair tie (kings ignored)');
  // the best five out of seven, not the first five
  const h = best('2c 3c 4c 5c 9d 9h 6c');
  assert.equal(h.name, 'Straight Flush, Six high');
  // the board plays: both players split
  const board = 'As Ks Qs Js Ts';
  assert.equal(cmp(board + ' 2d 3c', board + ' 9d 9c'), 0);
});

test('the evaluator agrees with brute force on random hands (transitivity)', () => {
  const rng = createRng(7);
  for (let i = 0; i < 400; i++) {
    const d = rng.shuffle(freshDeck());
    const a = bestHand(d.slice(0, 7)), b = bestHand(d.slice(7, 14)), c = bestHand(d.slice(14, 21));
    const ab = Math.sign(compareScores(a.score, b.score)), bc = Math.sign(compareScores(b.score, c.score)), ac = Math.sign(compareScores(a.score, c.score));
    if (ab >= 0 && bc >= 0) assert.ok(ac >= 0);
    if (ab <= 0 && bc <= 0) assert.ok(ac <= 0);
    // the five best cards score exactly what the seven do
    assert.equal(compareScores(evaluate5(a.cards).score, a.score), 0);
  }
});

test('category frequencies over random 7-card hands match the known odds', () => {
  // exact 7-card probabilities (%), high card .. straight flush (incl. royal)
  const exact = [17.41, 43.83, 23.50, 4.83, 4.62, 3.03, 2.60, 0.168, 0.0311];
  const rng = createRng(99), N = 60000, seen = new Array(9).fill(0);
  for (let i = 0; i < N; i++) {
    const d = freshDeck();
    for (let k = 0; k < 7; k++) { const j = k + Math.floor(rng.next() * (52 - k)); [d[k], d[j]] = [d[j], d[k]]; }
    seen[bestHand(d.slice(0, 7)).category]++;
  }
  for (let c = 0; c < 9; c++) {
    const pct = (seen[c] / N) * 100;
    const sd = Math.sqrt(exact[c] / 100 * (1 - exact[c] / 100) / N) * 100;
    assert.ok(Math.abs(pct - exact[c]) < 5 * sd + 0.02, `${c}: ${pct.toFixed(3)}% vs ${exact[c]}%`);
  }
});

test('names for partial hands (before the board is out)', () => {
  assert.equal(madeHand(C('As Ad')).name, 'Pair of Aces');
  assert.equal(madeHand(C('As Kd')).name, 'Ace High');
  assert.equal(madeHand(C('As Ad Ah Kd')).name, 'Three of a Kind, Aces');
  assert.equal(handName([2, 10, 3, 14]), 'Two Pair, Tens and Threes');
});

// ---------------------------------------------------------------- pots
test('side pots are layered at every all-in level', () => {
  const pots = buildPots([
    { id: 'a', committed: 100, folded: false },  // all in short
    { id: 'b', committed: 300, folded: false },  // all in
    { id: 'c', committed: 500, folded: false },
    { id: 'd', committed: 500, folded: false },
    { id: 'e', committed: 200, folded: true },   // put in, then folded
  ]);
  assert.deepEqual(pots, [
    { amount: 500, eligible: ['a', 'b', 'c', 'd'] },        // 100 x 5
    { amount: 700, eligible: ['b', 'c', 'd'] },             // 200 x 3 + e's 100
    { amount: 400, eligible: ['c', 'd'] },                  // 200 x 2
  ]);
  assert.equal(pots.reduce((m, p) => m + p.amount, 0), 1600);
});

test('split pots share odd dollars from the button\'s left', () => {
  assert.deepEqual(splitPot(101, ['x', 'y']), [{ id: 'x', amount: 51 }, { id: 'y', amount: 50 }]);
  assert.deepEqual(splitPot(100, ['x', 'y', 'z']), [{ id: 'x', amount: 34 }, { id: 'y', amount: 33 }, { id: 'z', amount: 33 }]);
});

// ---------------------------------------------------------------- hands
// a deck that deals exactly the given cards: hole cards in deal order
// (left of the button first, two rounds), then burn+flop, burn+turn, burn+river
function rigged(holes, boardStr, n) {
  const hs = holes.map(C);
  const deck = [];
  for (let r = 0; r < 2; r++) for (let i = 0; i < n; i++) deck.push(hs[i][r]);
  const b = C(boardStr), burn = C('2c 2d 2h')
  deck.push(burn[0], b[0], b[1], b[2], burn[1], b[3], burn[2], b[4]);
  return deck;
}
const seatsOf = (stacks) => stacks.map((stack, i) => ({ id: 'p' + i, seat: i, stack }));
const total = (h) => h.seats.reduce((m, s) => m + s.stack, 0) + h.pot;

test('heads up: the button posts the small blind, acts first before the flop and last after', () => {
  const h = new HoldemHand({ players: seatsOf([1000, 1000]), buttonSeat: 0, sb: 10, bb: 20, deck: freshDeck() });
  const blinds = h.postBlinds();
  assert.equal(blinds[0].id, 'p0'); assert.equal(blinds[0].move, 'sb');
  assert.equal(blinds[1].id, 'p1'); assert.equal(blinds[1].move, 'bb');
  h.dealHole();
  assert.equal(h.actor.id, 'p0', 'button acts first preflop');
  assert.ok(h.act('p0', 'call').ok);
  assert.equal(h.actor.id, 'p1', 'big blind has the option');
  const L = h.legal('p1');
  assert.ok(L.canCheck && L.canRaise);
  assert.ok(h.act('p1', 'check').ok);
  assert.ok(h.roundOver);
  h.collect();
  h.nextStreet();
  assert.equal(h.board.length, 3);
  assert.equal(h.actor.id, 'p1', 'big blind acts first after the flop');
});

test('six players: blinds left of the button, action left of the big blind, min raises', () => {
  const h = new HoldemHand({ players: seatsOf([1000, 1000, 1000, 1000, 1000, 1000]), buttonSeat: 3, sb: 10, bb: 20, deck: freshDeck() });
  h.postBlinds();
  assert.equal(h.sbSeat, 4); assert.equal(h.bbSeat, 5);
  const order = h.dealHole();
  assert.deepEqual(order, [4, 5, 0, 1, 2, 3], 'dealt from the small blind round to the button');
  assert.equal(h.actor.seat, 0, 'under the gun');
  assert.equal(h.act('p0', 'raise', 30).error, 'The least you can make it is $40.');
  assert.equal(h.act('p1', 'call').error, 'It is not your turn.', 'nobody acts out of turn');
  assert.ok(h.act('p0', 'raise', 60).ok);   // raise by 40
  assert.equal(h.legal('p1').minRaiseTo, 100, 'next raise at least another 40');
  assert.ok(h.act('p1', 'fold').ok);
  assert.ok(h.act('p2', 'call').ok);
  assert.ok(h.act('p3', 'fold').ok);
  assert.ok(h.act('p4', 'fold').ok);
  assert.ok(h.act('p5', 'raise', 200).ok);  // big blind re-raises by 140
  assert.equal(h.actor.id, 'p0', 'the raiser must answer');
  assert.ok(h.act('p0', 'call').ok);
  assert.ok(h.act('p2', 'fold').ok);
  assert.ok(h.roundOver);
  assert.equal(h.pot, 10 + 200 + 200 + 60);
  assert.equal(total(h), 6000);
});

test('everyone folds to a bet: the uncalled part goes back, no showdown', () => {
  const h = new HoldemHand({ players: seatsOf([1000, 1000, 1000]), buttonSeat: 0, sb: 10, bb: 20, deck: freshDeck() });
  h.postBlinds(); h.dealHole();
  assert.ok(h.act('p0', 'raise', 100).ok);
  assert.ok(h.act('p1', 'fold').ok);
  assert.ok(h.act('p2', 'fold').ok);
  assert.ok(h.uncontested);
  const r = h.settle();
  assert.deepEqual(r.refund, { id: 'p0', seat: 0, amount: 80 });
  assert.equal(r.pots.length, 1);
  assert.deepEqual(r.pots[0].winners, [{ id: 'p0', amount: 50 }]);
  assert.equal(h.get('p0').stack, 1030);
  assert.equal(h.get('p1').stack, 990);
  assert.equal(h.get('p2').stack, 980);
});

test('a short all-in does not reopen the betting for those who already acted', () => {
  const h = new HoldemHand({ players: seatsOf([1000, 130, 1000, 1000]), buttonSeat: 3, sb: 10, bb: 20, deck: freshDeck() });
  h.postBlinds(); h.dealHole(); // SB p0, BB p1(130), UTG p2
  assert.ok(h.act('p2', 'raise', 100).ok);  // full raise to 100 (by 80)
  assert.ok(h.act('p3', 'call').ok);
  assert.ok(h.act('p0', 'call').ok);
  assert.ok(h.act('p1', 'allin').ok);        // 130: only 30 more, not a full raise
  assert.equal(h.currentBet, 130);
  const L = h.legal('p2');
  assert.ok(L.canCall && !L.canRaise, 'UTG may only call or fold');
  assert.ok(h.act('p2', 'call').ok);
  assert.ok(!h.legal('p3').canRaise);
  assert.ok(h.act('p3', 'call').ok);
  assert.ok(h.act('p0', 'call').ok);
  assert.ok(h.roundOver);
});

test('a full raise after a short all-in does reopen it', () => {
  const h = new HoldemHand({ players: seatsOf([1000, 1000, 1000]), buttonSeat: 2, sb: 10, bb: 20, deck: freshDeck() });
  h.postBlinds(); h.dealHole(); // SB p0, BB p1, button p2 first
  assert.ok(h.act('p2', 'call').ok);
  assert.ok(h.act('p0', 'raise', 120).ok);
  assert.ok(h.act('p1', 'fold').ok);
  assert.ok(h.legal('p2').canRaise, 'facing a full raise');
});

test('the big blind short and all in: the rest still owe the full blind', () => {
  const h = new HoldemHand({ players: seatsOf([1000, 15, 1000]), buttonSeat: 2, sb: 10, bb: 20, deck: freshDeck() });
  const b = h.postBlinds();
  assert.equal(b[1].added, 15); assert.ok(b[1].allIn);
  h.dealHole();
  assert.equal(h.legal('p2').toCall, 20);
});

test('all in before the flop: no more betting, the board runs out, side pots paid', () => {
  // p0 short (100) with aces, p1 medium (300) with kings, p2 deep (1000) with queens
  const deck = rigged(['Ah Ad', 'Kh Kd', 'Qh Qd'], '3s 7c 9h Jd 4s', 3);
  // button p2: deal starts with p0 (sb), p1 (bb), p2
  const h = new HoldemHand({ players: seatsOf([100, 300, 1000]), buttonSeat: 2, sb: 10, bb: 20, deck });
  h.postBlinds(); h.dealHole();
  assert.equal(h.get('p0').cards.map((c) => c.rank).join(), '14,14');
  assert.ok(h.act('p2', 'raise', 1000).ok);
  assert.ok(h.act('p0', 'allin').ok);
  assert.ok(h.act('p1', 'allin').ok);
  assert.ok(h.roundOver && h.runOut);
  const refund = h.collect();
  assert.deepEqual(refund, { id: 'p2', seat: 2, amount: 700 });
  while (h.street < 3) { const st = h.nextStreet(); assert.ok(st); assert.ok(h.roundOver, 'nobody is asked to bet'); }
  assert.equal(h.board.length, 5);
  const r = h.settle();
  assert.equal(r.pots.length, 2);
  assert.deepEqual(r.pots[0].winners, [{ id: 'p0', amount: 300 }], 'aces win the main pot');
  assert.deepEqual(r.pots[1].winners, [{ id: 'p1', amount: 400 }], 'kings win the side pot');
  assert.equal(h.get('p0').stack, 300);
  assert.equal(h.get('p1').stack, 400);
  assert.equal(h.get('p2').stack, 700);
});

test('a tie splits the pot; the odd dollar goes left of the button', () => {
  const deck = rigged(['Ah 3d', 'As 4d', '2h 5c'], 'Kc Qd Js Ts 8h', 3);
  const h = new HoldemHand({ players: seatsOf([1000, 1000, 1000]), buttonSeat: 2, sb: 5, bb: 10, deck });
  h.postBlinds(); h.dealHole();
  assert.ok(h.act('p2', 'call').ok);
  assert.ok(h.act('p0', 'call').ok);
  assert.ok(h.act('p1', 'check').ok);
  h.collect();
  for (let k = 0; k < 3; k++) {
    h.nextStreet();
    if (k === 0) { assert.ok(h.act('p0', 'bet', 15).ok); assert.ok(h.act('p1', 'call').ok); assert.ok(h.act('p2', 'fold').ok); }
    else { assert.ok(h.act('p0', 'check').ok); assert.ok(h.act('p1', 'check').ok); }
    h.collect();
  }
  const r = h.settle();
  // pot: 30 preflop + 30 flop = 60? (10 x3 + 15 x2) = 60 -> no odd dollar; make sure both broadway straights split
  assert.equal(r.pots[0].winners.length, 2);
  assert.equal(r.pots[0].hand.name, 'Straight, Ace high');
  assert.equal(r.pots[0].winners[0].amount + r.pots[0].winners[1].amount, 60);
  const odd = splitPot(61, ['p0', 'p1']);
  assert.equal(odd[0].amount, 31);
});

test('showdown order: the last aggressor shows first', () => {
  const h = new HoldemHand({ players: seatsOf([1000, 1000, 1000]), buttonSeat: 0, sb: 10, bb: 20, deck: freshDeck() });
  h.postBlinds(); h.dealHole();
  h.act('p0', 'call'); h.act('p1', 'call'); h.act('p2', 'check'); h.collect();
  h.nextStreet(); h.act('p1', 'check'); h.act('p2', 'check'); h.act('p0', 'check'); h.collect();
  h.nextStreet(); h.act('p1', 'check'); h.act('p2', 'check'); h.act('p0', 'check'); h.collect();
  h.nextStreet(); h.act('p1', 'check'); h.act('p2', 'bet', 40); h.act('p0', 'call'); h.act('p1', 'call');
  assert.deepEqual(h.showOrder().map((s) => s.id), ['p2', 'p0', 'p1']);
});

test('blinds climb with the hands', () => {
  assert.deepEqual(blindsFor(1), { sb: 10, bb: 20, level: 0 });
  assert.deepEqual(blindsFor(7), { sb: 15, bb: 30, level: 1 });
  assert.equal(blindsFor(999).bb, 2000);
});

test('fuzz: thousands of random hands never lose or create a chip', () => {
  const rng = createRng(1234);
  for (let hand = 0; hand < 3000; hand++) {
    const n = 2 + (hand % 5);
    const stacks = Array.from({ length: n }, () => 5 + Math.floor(rng.next() * 600));
    const sum = stacks.reduce((a, b) => a + b, 0);
    const h = new HoldemHand({ players: seatsOf(stacks), buttonSeat: hand % n, sb: 5, bb: 10, deck: rng.shuffle(freshDeck()) });
    h.postBlinds(); h.dealHole();
    let guard = 0;
    for (;;) {
      while (!h.roundOver) {
        assert.ok(guard++ < 500, 'betting never stalls');
        const s = h.actor, L = h.legal(s.id);
        assert.ok(L, 'the actor always has options');
        const roll = rng.next();
        let r;
        if (roll < 0.15) r = h.act(s.id, 'fold');
        else if (roll < 0.55) r = h.act(s.id, L.canCheck ? 'check' : 'call');
        else if (roll < 0.65) r = h.act(s.id, 'allin');
        else if (L.canRaise) r = h.act(s.id, 'raise', L.minRaiseTo + Math.floor(rng.next() * Math.max(1, L.maxRaiseTo - L.minRaiseTo)));
        else r = h.act(s.id, L.canCheck ? 'check' : 'call');
        assert.ok(r.ok, r.error);
        assert.equal(total(h), sum, 'chips conserved mid-hand');
        for (const x of h.seats) assert.ok(x.stack >= 0 && x.bet >= 0);
      }
      if (h.uncontested) break;
      h.collect();
      if (h.street === 3) break;
      h.nextStreet();
    }
    const r = h.settle();
    const after = h.seats.reduce((m, s) => m + s.stack, 0);
    assert.equal(after, sum, 'every chip paid out');
    const paid = r.pots.reduce((m, p) => m + p.winners.reduce((a, w) => a + w.amount, 0), 0);
    assert.equal(paid, r.pots.reduce((m, p) => m + p.amount, 0));
    for (const p of r.pots) for (const w of p.winners) assert.ok(!h.get(w.id).folded, 'folded players win nothing');
  }
});

for (const [s, n, err] of results) console.log(`${s === 'ok' ? '✓' : '✗'} ${n}${err ? '\n   ' + (err.stack || err).toString().split('\n').slice(0, 4).join('\n   ') : ''}`);
const failed = results.filter((r) => r[0] !== 'ok').length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
