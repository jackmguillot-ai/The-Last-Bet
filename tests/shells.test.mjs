// THE SHELLS: the rules (the shuffle plan, following the eye, the palm and
// the load, the lift order, payouts, the table limit) and whole nights at the
// authoritative table on a virtual clock (the show, the shuffle, the betting
// window after it, forced bets, the reveal, payouts, walk-outs, disconnects,
// broke players settled, survivors), and what every screen is told.
// Run: node tests/shells.test.mjs
import assert from 'node:assert/strict';
import { TableEngine } from '../shared/tableEngine.js';
import { PHASE, STATUS } from '../shared/constants.js';
import { createRng } from '../shared/rng.js';
import { getGame, PLAYABLE } from '../shared/games/registry.js';
import { LOBBY_GAMES, nextTableName } from '../shared/lobbies.js';
import {
  SHELLS, difficulty, planShuffle, trackEye, shuffleLength, cupsAfter, loadTarget, liftOrder, settleShell, betCup, betAmount, maxBetFor,
} from '../shared/games/shells.js';
import { LINES } from '../shared/dealerLines.js';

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
  const e = new TableEngine({ rng: createRng(opts.seed ?? 7), now: c.now, schedule: c.schedule, cancel: c.cancel, onEvent: (ev) => events.push({ ...ev, at: c.now() }), isPrivate: true, autoStart: false, ...opts });
  return { e, c, events, ofType: (t) => events.filter((x) => x.type === t) };
}
function begin(t, ids, bots = 0, money = null) {
  const { e } = t;
  ids.forEach((id, i) => { e.addPlayer({ id, username: 'P' + id }); e.sit(id, i); if (money != null) { const p = e.getPlayer(id); p.bank = money; p.balance = money; } });
  for (let i = 0; i < bots; i++) e.addBot(ids[0]);
  assert.ok(e.selectGame(ids[0], 'shells').ok);
  for (const id of ids.slice(1)) e.setReady(id, true);
  const r = e.start(ids[0]);
  assert.ok(r.ok, JSON.stringify(r));
}
async function until(t, pred, maxMs = 600000, step = 100) {
  for (let ms = 0; ms < maxMs; ms += step) { if (pred()) return true; await t.c.advance(step); }
  return pred();
}
const shells = (e, v = 'a') => e.snapshotFor(v).shells;
const bet = (cup, amount) => { const b = { c0: 0, c1: 0, c2: 0 }; b['c' + cup] = amount; return b; };

// ======================================================================= rules
await test('registry and lobbies: THE SHELLS is a playable house game for one or more, with its own tables', () => {
  const g = getGame('shells');
  assert.equal(g.status, 'ready');
  assert.equal(g.house, true);
  assert.equal(g.minSeats, 1);
  assert.ok(PLAYABLE.includes(g));
  assert.ok(LOBBY_GAMES.includes('shells'));
  assert.equal(nextTableName('shells', ['THE SHELLS 1']), 'THE SHELLS 2');
});

await test('difficulty climbs every hand: more moves, faster, more feints, a likelier palm', () => {
  for (let h = 2; h <= SHELLS.HANDS; h++) {
    const a = difficulty(h - 1), b = difficulty(h);
    assert.ok(b.moves >= a.moves && b.moveS < a.moveS && b.feint > a.feint && b.palm >= a.palm, 'hand ' + h);
  }
  assert.equal(difficulty(1).moves, 6);
  assert.equal(difficulty(10).moves, 15);
  assert.ok(difficulty(1).moveS > 0.75 && difficulty(10).moveS < 0.4);
});

await test('a shuffle plan: moves are well formed, deterministic, and the eye follows its cup', () => {
  for (let seed = 1; seed < 400; seed++) {
    const h = 1 + (seed % 10), start = seed % 3;
    const p1 = planShuffle(createRng(seed), h, start), p2 = planShuffle(createRng(seed), h, start);
    assert.deepEqual(p1, p2, 'same seed, same shuffle');
    const D = difficulty(h);
    assert.equal(p1.moves.filter((m) => m.kind !== 'pause').length, D.moves);
    for (const [i, m] of p1.moves.entries()) {
      assert.ok(['swap', 'feint', 'pause'].includes(m.kind));
      assert.ok(m.d > 0.25 && m.d < 1.4, 'duration ' + m.d);
      if (m.kind !== 'pause') { assert.ok(m.a >= 0 && m.b <= 2 && m.a < m.b); }
      if (m.kind === 'feint') { assert.ok(i > 0 && i < p1.moves.length - 1); assert.notEqual(p1.moves[i - 1].kind, 'feint'); }
    }
    assert.notEqual(p1.moves[0].kind, 'feint');
    assert.notEqual(p1.moves[p1.moves.length - 1].kind, 'feint');
    // the eye where a perfect watcher puts it (swaps move it, feints do not)
    let e = start;
    for (const m of p1.moves) if (m.kind === 'swap') e = e === m.a ? m.b : e === m.b ? m.a : e;
    assert.equal(p1.tracked, e);
    // the cups' permutation agrees: the cup that started at `start` ends at tracked
    assert.equal(cupsAfter(p1.moves)[start], p1.tracked);
  }
});

await test('the palm: only in a move of the eye\'s cup, never the first, marked once; trackEye sees it leave', () => {
  let palms = 0, n = 0;
  for (let seed = 1; seed < 3000; seed++) {
    const h = 1 + (seed % 10), start = seed % 3;
    const p = planShuffle(createRng(seed), h, start);
    n++;
    const marked = p.moves.filter((m) => m.palm);
    assert.ok(marked.length <= 1);
    if (!p.palmed) { assert.equal(marked.length, 0); assert.equal(trackEye(start, p.moves).at, p.tracked); continue; }
    palms++;
    assert.equal(marked.length, 1);
    assert.ok(p.palmAt >= 1);
    const m = p.moves[p.palmAt];
    assert.notEqual(m.kind, 'pause');
    // the eye was under one of the two cups moving in that move
    const before = trackEye(start, p.moves.slice(0, p.palmAt)).at;
    assert.ok(before === m.a || before === m.b);
    const tr = trackEye(start, p.moves);
    assert.equal(tr.at, null);
    assert.equal(tr.palmedFrom, before);
  }
  // about as often as difficulty() says (0.12 .. 0.33, mean ~0.22)
  const rate = palms / n;
  assert.ok(rate > 0.16 && rate < 0.28, 'palm rate ' + rate);
});

await test('the load goes under the cup with the least money; the lift order starts with the most', () => {
  const rng = createRng(3);
  assert.equal(loadTarget(rng, [500, 0, 25]), 1);
  assert.equal(loadTarget(rng, [0, 100, 25]), 0);
  for (let i = 0; i < 50; i++) assert.ok([0, 2].includes(loadTarget(rng, [0, 100, 0])));
  const seen = new Set();
  for (let i = 0; i < 80; i++) seen.add(loadTarget(rng, [0, 0, 0]));
  assert.equal(seen.size, 3, 'ties at random');
  assert.deepEqual(liftOrder(rng, [10, 300, 50]), [1, 2, 0]);
  for (let i = 0; i < 20; i++) { const o = liftOrder(rng, [0, 0, 0]); assert.deepEqual([...o].sort(), [0, 1, 2]); }
});

await test('payouts: the eye pays two to one, anything else loses; a bet is one cup', () => {
  assert.deepEqual(settleShell(bet(1, 100), 1), { back: 300, net: 200, res: 'win', cup: 1 });
  assert.deepEqual(settleShell(bet(2, 100), 1), { back: 0, net: -100, res: 'lose', cup: 2 });
  assert.equal(settleShell({ c0: 0, c1: 0, c2: 0 }, 0).res, 'none');
  assert.equal(betCup(bet(2, 5)), 2);
  assert.equal(betCup({ c0: 0, c1: 0, c2: 0 }), null);
  assert.equal(betAmount(bet(0, 75)), 75);
  assert.equal(maxBetFor(25), 250);
});

await test('the long run: a guesser loses to the palm; someone who follows every move but never sees a palm still wins early and loses late', () => {
  // solo: a palmed eye always goes under a cup you did not back
  const rng = createRng(99);
  const ev = (h, follow) => {
    let net = 0;
    for (let i = 0; i < 4000; i++) {
      const p = planShuffle(rng, h, Math.floor(rng.next() * 3));
      const pick = follow ? p.tracked : Math.floor(rng.next() * 3);
      const on = [0, 0, 0]; on[pick] = 1;
      const eye = p.palmed ? loadTarget(rng, on) : p.tracked;
      net += settleShell(bet(pick, 1), eye).net;
    }
    return net / 4000;
  };
  for (const h of [1, 5, 10]) assert.ok(ev(h, false) < -0.05, 'guessing loses on hand ' + h);
  assert.ok(ev(1, true) > 1.2, 'perfect watching pays on hand 1');
  // nobody follows 15 moves at 0.36 s perfectly; the house's edge lives there
  assert.ok(ev(10, true) < ev(1, true));
});

// ======================================================================= nights
await test('a whole night with HOUSE players: show, shuffle, bets, lifts, payouts; balances add up; the eye is where the moves put it unless palmed', async () => {
  const t = table({ seed: 21 });
  begin(t, ['a'], 3);
  const { e, ofType } = t;
  const me = e.getPlayer('a');
  let placed = 0;
  const ok = await until(t, () => {
    const s = e.phase === PHASE.PLAYING ? shells(e) : null;
    if (s && s.betting && me.status === STATUS.PLAYING && !(e.night.bets.get('a') || {}).confirmed) {
      // I follow the moves on my own, from what the table showed
      const sh = ofType('sh_shuffle').pop(), show = ofType('sh_show').pop();
      const tr = trackEye(show.start, sh.moves);
      const cup = tr.at == null ? (tr.palmedFrom + 1) % 3 : tr.at;
      const amt = Math.min(me.balance, s.minBet);
      const r = e.handle('a', { type: 'shells', move: 'bet', bet: bet(cup, amt), confirm: true });
      assert.ok(r.ok, JSON.stringify(r));
      placed++;
    }
    return e.phase === PHASE.LOBBY || e.phase === PHASE.ENDED;
  }, 40 * 60000);
  assert.ok(ok, 'the night ends');
  assert.ok(placed >= 1);
  const shows = ofType('sh_show'), shuffles = ofType('sh_shuffle'), resultsEv = ofType('sh_result');
  assert.ok(resultsEv.length >= 1 && resultsEv.length <= 10);
  assert.equal(shows.length, shuffles.length);
  for (const r of resultsEv) {
    const show = shows.filter((x) => x.at <= r.at).pop(), sh = shuffles.filter((x) => x.at <= r.at).pop();
    const tr = trackEye(show.start, sh.moves);
    if (!r.palmed) assert.equal(r.eyeAt, tr.at, 'no palm: the eye is where the moves put it');
    else {
      assert.equal(tr.at, null);
      // loaded under the cup with the least money on it
      const bets = ofType('house_bet').filter((b) => b.at <= r.at && b.at >= sh.at && b.confirmed);
      const last = new Map(); for (const b of bets) last.set(b.playerId, b.bet);
      const on = [0, 0, 0]; for (const b of last.values()) { const c = betCup(b); if (c != null) on[c] += betAmount(b); }
      assert.equal(on[r.eyeAt], Math.min(...on), 'loaded under the least-backed cup');
    }
  }
  // every payout agrees with the eye and the bet
  for (const pay of ofType('house_payout')) {
    const verdict = resultsEv.filter((r) => r.at <= pay.at).pop();
    const b = ofType('house_bet').filter((x) => x.playerId === pay.playerId && x.at <= pay.at && x.confirmed).pop();
    assert.equal(pay.back, settleShell(b.bet, verdict.eyeAt).back);
  }
  // the betting window opens only after the last move has played out everywhere
  for (const sh of shuffles) {
    const open = ofType('awaiting').find((a) => a.action === 'bet' && a.at > sh.at);
    assert.ok(open.at - sh.at >= sh.lead + shuffleLength(sh.moves) * 1000, 'bets after the shuffle');
  }
  // every lift: three per hand, each position once
  const lifts = ofType('sh_lift');
  assert.equal(lifts.length, resultsEv.length * 3);
  const go = ofType('game_over')[0];
  assert.ok(go, 'game over');
  for (const r of go.results) if (r.survived) assert.equal(r.bank, r.balance);
});

await test('bets: only during the window, one cup, within your money, at least the minimum, at most the limit; confirmed once', async () => {
  const t = table({ seed: 4 });
  begin(t, ['a', 'b']);
  const { e } = t;
  await until(t, () => e.night && e.night.phase === 'shuffle');
  assert.equal(e.handle('a', { type: 'shells', move: 'bet', bet: bet(0, 50) }).error, 'Bets are closed.');
  await until(t, () => e.night && e.night.window);
  const s = shells(e);
  assert.equal(s.phase, 'betting');
  assert.equal(s.maxBet, s.minBet * 10);
  const purse = e.getPlayer('a').balance;
  assert.equal(e.handle('a', { type: 'shells', move: 'bet', bet: { c0: 25, c1: 25, c2: 0 } }).error, 'One cup. Choose.');
  assert.ok(e.handle('a', { type: 'shells', move: 'bet', bet: bet(0, purse + 1) }).error);
  assert.ok(/limit/.test(e.handle('a', { type: 'shells', move: 'bet', bet: bet(0, s.maxBet + 5) }).error));
  assert.ok(/minimum/.test(e.handle('a', { type: 'shells', move: 'bet', bet: bet(1, 1), confirm: true }).error));
  // garbage is cleaned to nothing
  assert.ok(e.handle('a', { type: 'shells', move: 'bet', bet: { c0: -5, c1: 'x', c2: NaN } }).ok);
  // moving the bet between cups gives the old chips back first
  assert.ok(e.handle('a', { type: 'shells', move: 'bet', bet: bet(0, 100) }).ok);
  assert.equal(e.getPlayer('a').balance, purse - 100);
  assert.ok(e.handle('a', { type: 'shells', move: 'bet', bet: bet(2, 60) }).ok);
  assert.equal(e.getPlayer('a').balance, purse - 60);
  assert.ok(e.handle('a', { type: 'shells', move: 'bet', bet: bet(2, 60), confirm: true }).ok);
  assert.equal(e.handle('a', { type: 'shells', move: 'bet', bet: bet(1, 60) }).error, 'Your bet is down.');
  // a stranger's moves are refused politely; another game's intents go nowhere
  assert.equal(e.handle('zz', { type: 'shells', move: 'bet', bet: bet(1, 60) }).error, null);
  assert.equal(e.handle('a', { type: 'baccarat', move: 'bet', bet: { player: 5 } }).error, null);
  const snap = shells(e, 'b');
  const mine = snap.bets.find((x) => x.playerId === 'a');
  assert.equal(mine.cup, 2); assert.equal(mine.total, 60); assert.ok(mine.confirmed);
});

await test('the house bets for the slow: on the cup they had chips on, or else (no palm) never under the eye', async () => {
  let checked = 0;
  for (const seed of [5, 6, 7, 8, 9, 10]) {
    const t = table({ seed });
    begin(t, ['a', 'b']);
    const { e, ofType } = t;
    await until(t, () => e.night && e.night.window);
    e.handle('b', { type: 'shells', move: 'bet', bet: bet(1, 10) });   // down, under the minimum, not confirmed
    await until(t, () => ofType('bets_closed').length >= 1);
    const fa = ofType('house_bet').filter((x) => x.playerId === 'a' && x.forced).pop();
    const fb = ofType('house_bet').filter((x) => x.playerId === 'b' && x.forced).pop();
    assert.ok(fa && fb, 'both were bet for');
    assert.equal(betCup(fb.bet), 1, 'b keeps their cup');
    assert.equal(fb.total, shells(e).minBet);
    if (!e.night.plan.palmed) { assert.notEqual(betCup(fa.bet), e.night.plan.tracked); checked++; }
  }
  assert.ok(checked >= 3);
});

await test('what screens are told: the moves (public), never where a perfect watcher points or the palm\'s outcome before the cups come up', async () => {
  const t = table({ seed: 12 });
  begin(t, ['a', 'b']);
  const { e, ofType } = t;
  await until(t, () => e.night && e.night.phase === 'shuffle');
  let s = shells(e, 'b');
  assert.equal(s.phase, 'shuffle');
  assert.ok(s.shuffle.moves.length >= 6);
  assert.ok(s.shuffle.elapsed <= 0, 'the lead before the first move');
  for (const v of ['a', 'b', null]) {
    const json = JSON.stringify(e.snapshotFor(v).shells);
    assert.ok(!/tracked/.test(json), 'no tracked position');
    assert.ok(!/eyeAt":[0-2]/.test(json), 'no eye position yet');
  }
  await until(t, () => e.night.phase === 'reveal' && e.night.reveal.lifted.length === 0);
  s = shells(e, 'b');
  assert.equal(s.reveal.eyeAt, null);
  assert.deepEqual([...s.reveal.order].sort(), [0, 1, 2]);
  await until(t, () => ofType('sh_result').length === 1);
  s = shells(e, 'b');
  assert.equal(s.reveal.lifted.length, 3);
  assert.equal(s.reveal.eyeAt, ofType('sh_result')[0].eyeAt);
  assert.equal(s.result.eyeAt, s.reveal.eyeAt);
  // a screen that arrives mid-shuffle can fast-forward: elapsed grows with the clock
  await until(t, () => e.night.phase === 'shuffle' && e.night.handNo === 2);
  const s1 = shells(e).shuffle.elapsed;
  await t.c.advance(700);
  assert.equal(shells(e).shuffle.elapsed - s1, 700);
});

await test('a walk-out leaves their chips in front of the cup; a dropped player is bet for; the night goes on', async () => {
  const t = table({ seed: 15 });
  begin(t, ['a', 'b', 'c']);
  const { e, ofType } = t;
  await until(t, () => e.night && e.night.window);
  assert.ok(e.handle('c', { type: 'shells', move: 'bet', bet: bet(0, 50), confirm: true }).ok);
  e.removePlayer('c', { forfeit: true });
  e.disconnect('b');
  await until(t, () => ofType('sh_lift').length >= 1);
  // the walk-out's money stayed down: counted in front of cup I, still drawn at their seat
  assert.ok(shells(e).onCup[0] >= 50);
  const gb = shells(e).bets.find((x) => x.playerId === 'c');
  assert.ok(gb && gb.gone && gb.seat === 2 && gb.cup === 0);
  await until(t, () => ofType('sh_result').length >= 1 && ofType('house_payout').length >= 3);
  const fb = ofType('house_bet').filter((x) => x.playerId === 'b').pop();
  assert.ok(fb && fb.forced, 'b was bet for');
  const pc = ofType('house_payout').filter((p) => p.playerId === 'c');
  assert.ok(pc.length === 1 && pc[0].back === 0 && pc[0].gone, 'a walk-out is raked, never paid');
  await until(t, () => e.night && e.night.handNo === 2 && e.night.phase === 'show');
});

await test('run dry and the house settles you; the last hand\'s minimum, and survivors walk out', async () => {
  const t = table({ seed: 31 });
  begin(t, ['a', 'b'], 0, 60);
  const { e, ofType } = t;
  // a bets everything on the wrong cup, always (it can see the plan: this is a test)
  const ok = await until(t, () => {
    const n = e.night;
    if (n && n.window && e.getPlayer('a').status === STATUS.PLAYING && !(n.bets.get('a') || {}).confirmed) {
      const wrong = n.plan.palmed ? 0 : (n.plan.tracked + 1) % 3;
      const amt = Math.min(e.getPlayer('a').balance, n.maxBet);
      e.handle('a', { type: 'shells', move: 'bet', bet: bet(wrong, amt), confirm: true });
    }
    return ofType('eliminated').some((x) => x.playerId === 'a');
  }, 30 * 60000);
  assert.ok(ok, 'a is settled once their money is gone');
  assert.equal(e.getPlayer('a').status, STATUS.ELIMINATED);
  const end = await until(t, () => e.phase === PHASE.LOBBY || e.phase === PHASE.ENDED, 60 * 60000);
  assert.ok(end);
});

await test('directions: the shells have their own programme and rules; every new line key exists with variety', () => {
  for (const k of ['programShells', 'rulesShells', 'shHand', 'shShow', 'shShuffle', 'shClosed', 'shFound', 'shFoundMany', 'shNobody', 'shPalmed']) assert.ok(LINES[k] && LINES[k].length >= 2, k);
  for (const k of ['shHand', 'shShow', 'shShuffle', 'shClosed', 'shFound', 'shNobody']) assert.ok(LINES[k].length >= 6, k);
});

// ---------------------------------------------------------------- report
let failed = 0;
for (const [s, name, err] of results) {
  if (s === 'ok') console.log('✓', name);
  else { failed++; console.log('✗', name); console.log('   ', err && err.stack ? err.stack.split('\n').slice(0, 4).join('\n    ') : err); }
}
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) process.exit(1);
