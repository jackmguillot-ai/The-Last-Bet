// Multi-tab test of the house games (blackjack, baccarat) over the real Arka
// kit in its local test mode: every tab runs the real game, the first tab is
// the authority. Needs Playwright with Chromium.
//   node tests/house.e2e.cjs
// The kit is fetched from arkagames.fun unless ARKA_SDK points at a local copy.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const SDK = process.env.ARKA_SDK || null;
const SHOTS = path.join(process.env.SHOTS_DIR || require('os').tmpdir(), 'lastbet_house_');
const ORIGIN = 'http://lastbet.test';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json' };

let failures = 0, passes = 0;
const ok = (cond, msg) => { if (cond) { passes++; console.log('  ✓ ' + msg); } else { failures++; console.log('  ✗ ' + msg); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function route(ctx) {
  const patchKit = (src) => src.replace(/now - seen\[k\]\.at < 3500/, 'now - seen[k].at < 20000');
  await ctx.route('https://arkagames.fun/**', async (r) => {
    if (!/arka-multiplayer\.js/.test(r.request().url()) && !SDK) return r.continue();
    const src = SDK ? fs.readFileSync(SDK, 'utf8') : await (await r.fetch()).text();
    r.fulfill({ body: patchKit(src), contentType: 'text/javascript' });
  });
  await ctx.route(ORIGIN + '/**', (r) => {
    const u = new URL(r.request().url());
    if (u.pathname === '/ws') return r.abort();
    let p = path.join(ROOT, decodeURIComponent(u.pathname));
    if (u.pathname.endsWith('/')) p = path.join(p, 'index.html');
    if (!p.startsWith(ROOT) || !fs.existsSync(p)) return r.fulfill({ status: 404, body: 'nope' });
    r.fulfill({ body: fs.readFileSync(p), contentType: TYPES[path.extname(p)] || 'application/octet-stream' });
  });
}

const errorsOf = new Map();
async function open(ctx, name, hash = '') {
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 960, height: 540 });
  errorsOf.set(page, []);
  page.on('pageerror', (e) => { errorsOf.get(page).push(name + ': ' + e.message); console.log(`  ! ${name} page error: ${e.message}`, (e.stack || '').split('\n').slice(1, 4).join(' | ')); });
  page.on('console', (m) => { if (m.type() === 'error' && !/ws|WebSocket|ERR_FAILED|404/.test(m.text())) errorsOf.get(page).push(name + ' console: ' + m.text()); });
  page._name = name;
  await page.goto(ORIGIN + '/index.html' + hash);
  await page.waitForFunction(() => window.__lastbet && window.__lastbet.ready, null, { timeout: 180000 });
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__lastbet.app.mode === 'menu' && window.__lastbet.network.transport, null, { timeout: 60000 });
  await page.waitForFunction(() => window.__lastbet.room.building === 0, null, { timeout: 600000 });
  await sleep(1500);
  return page;
}
const st = (page) => page.evaluate(() => {
  const s = window.__lastbet.session;
  return s.state ? JSON.parse(JSON.stringify({ ...s.state, meId: s.meId })) : null;
});
async function play(page, game) {
  await page.click('.menu-item[data-action="play"]');
  await page.click('.game-card.g-' + game);
  await page.waitForFunction(() => window.__lastbet.session.state && window.__lastbet.app.mode === 'table' && !window.__lastbet.app.transitioning, null, { timeout: 60000 });
}
async function until(page, fn, arg, timeout = 30000) {
  try { await page.waitForFunction(fn, arg, { timeout }); return true; } catch { return false; }
}
const meOf = (s) => s && s.players.find((p) => p.id === s.meId);
const clk = (page, sel, i = 0) => page.evaluate(([sel, i]) => { const b = document.querySelectorAll(sel)[i]; if (b && !b.disabled) { b.click(); return true; } return false; }, [sel, i]);
// everything a table shows, without the parts that tick on their own
const bjSig = (s) => { const k = s.blackjack; return JSON.stringify({ hand: k.handNo, dealer: k.dealer.cards, seats: k.seats.map((x) => [x.seat, x.hands.map((h) => [h.cards, h.bet, h.status])]) }); };

async function pair(browser, game, wrongPick) {
  const ctx = await browser.newContext();
  ctx.setDefaultTimeout(120000);
  await route(ctx);
  const A = await open(ctx, 'A');
  await sleep(1500);
  const B = await open(ctx, 'B');
  await play(A, game);
  await play(B, wrongPick); // a guest's pick does not change the host's table
  await until(A, () => window.__lastbet.session.state.players.length === 2);
  return { ctx, A, B };
}

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

  // ------------------------------------------------------------ blackjack
  console.log('\n[1] blackjack: the host chooses the game');
  const { ctx, A, B } = await pair(browser, 'blackjack', 'baccarat');
  let sa = await st(A), sb = await st(B);
  ok(sa.game === 'blackjack' && sb.game === 'blackjack', `both tabs at the blackjack table (A ${sa.game}, B ${sb.game})`);
  await A.evaluate(() => window.__lastbet.session.sit(0));
  await B.evaluate(() => window.__lastbet.session.sit(3));
  await until(B, () => window.__lastbet.session.state.players.every((p) => p.seat != null));
  for (const p of [A, B]) await p.evaluate(() => window.__lastbet.session.setReady(true));
  const betting = () => { const s = window.__lastbet.session.state; return s.blackjack && s.blackjack.betting && window.__lastbet.session.me.status === 'playing'; };
  ok(await until(A, betting, null, 90000) && await until(B, betting, null, 30000), 'the night starts: both tabs are taking bets');
  sb = await st(B);
  const bBank = meOf(sb).balance;

  console.log('\n[2] bets: the authority checks every chip');
  await B.evaluate(() => window.__lastbet.session.house('blackjack', 'bet', { bet: { amount: -500 }, confirm: true }));
  await B.evaluate(() => window.__lastbet.session.house('blackjack', 'bet', { bet: { amount: 1e9 }, confirm: true }));
  await B.evaluate(() => window.__lastbet.session.house('blackjack', 'hit', { hand: 0 }));
  await sleep(1500);
  sa = await st(A);
  const bBetA = sa.blackjack.bets.find((x) => x.seat === 3);
  ok(!bBetA || (!bBetA.confirmed && !(bBetA.amount > bBank)), 'negative, oversized and out-of-turn moves are refused');
  // B bets with the real controls: a $25 chip on the spot twice, then DEAL ME IN
  await clk(B, '.chip-btn.c25');
  await sleep(200);
  await clk(B, '.btn.spot'); await sleep(250); await clk(B, '.btn.spot');
  ok(await until(A, () => { const b = window.__lastbet.session.state.blackjack.bets.find((x) => x.seat === 3); return b && b.amount === 50; }, null, 10000), 'B\'s chips land on A\'s table as B places them ($50)');
  await B.screenshot({ path: SHOTS + 'bj_bet_B.png' });
  await clk(B, '.house-act .btn.primary');
  await A.evaluate(() => window.__lastbet.session.house('blackjack', 'bet', { bet: { amount: 25 }, confirm: true }));
  const dealt = () => { const k = window.__lastbet.session.state.blackjack; return k && !k.betting && k.seats.length === 2 && k.seats.every((x) => x.hands[0].cards.length === 2) && k.dealer.cards.length === 2; };
  ok(await until(A, dealt, null, 30000) && await until(B, dealt, null, 15000), 'both confirmed: the window closes early and the cards are dealt');
  sa = await st(A); sb = await st(B);
  ok(sa.blackjack.seats.find((x) => x.seat === 3).hands[0].bet === 50 && sa.blackjack.seats.find((x) => x.seat === 0).hands[0].bet === 25, 'bets as placed: B $50, A $25');
  ok(sa.blackjack.dealer.cards[1].hidden === true && sb.blackjack.dealer.cards[1].hidden === true, 'the hole card is hidden on every tab (the host\'s too)');
  const hole = sb.blackjack.dealer.cards[1];
  ok(hole.rank == null && hole.suit == null && Object.keys(hole).join() === 'hidden', 'the hole card carries nothing but "hidden" in B\'s state');

  console.log('\n[3] simultaneous play');
  const ins = () => window.__lastbet.session.state.blackjack.phase === 'insurance';
  if (await until(A, ins, null, 4000)) {
    for (const p of [A, B]) await p.evaluate(() => window.__lastbet.session.house('blackjack', 'insurance', { take: false }));
    ok(true, 'insurance offered on an ace; both decline');
  }
  const myTurn = () => { const k = window.__lastbet.session.state.blackjack; const s = k && k.seats.find((x) => x.playerId === window.__lastbet.session.meId); return k.phase === 'playing' && s && !s.done && s.legal && s.legal.hit; };
  const bPlays = await until(B, myTurn, null, 20000);
  const aPlays = await until(A, myTurn, null, 2000);
  if (bPlays) {
    const before = (await st(A)).blackjack.seats.find((x) => x.seat === 3).hands[0].cards.length;
    await B.screenshot({ path: SHOTS + 'bj_turn_B.png' });
    ok(await clk(B, '[data-hk="h"]'), 'B presses HIT');
    ok(await until(A, (n) => { const s = window.__lastbet.session.state.blackjack.seats.find((x) => x.seat === 3); return s.hands[0].cards.length > n; }, before, 10000), 'A sees B\'s new card without having acted (no waiting for turns)');
    sb = await st(B);
    const bs = sb.blackjack.seats.find((x) => x.seat === 3);
    if (!bs.done) {
      const turn = bs.turnId;
      await clk(B, '[data-hk="s"]');
      await until(A, () => window.__lastbet.session.state.blackjack.seats.find((x) => x.seat === 3).done, null, 10000);
      // the same turn again: stale, refused
      await B.evaluate((t) => window.__lastbet.session.house('blackjack', 'hit', { hand: 0, turn: t }), turn);
      await sleep(1200);
      ok((await st(A)).blackjack.seats.find((x) => x.seat === 3).hands[0].cards.length === bs.hands[0].cards.length, 'a hit after standing is refused');
    }
  } else ok(true, 'B had nothing to decide (blackjack or the dealer\'s blackjack)');
  if (aPlays) await clk(A, '[data-hk="s"]');
  const reveal = () => { const k = window.__lastbet.session.state.blackjack; return k && k.dealer.revealed; };
  ok(await until(A, reveal, null, 45000) && await until(B, reveal, null, 15000), 'once everyone is done the hole card turns over');
  const settled = () => { const k = window.__lastbet.session.state.blackjack; return k && (k.phase === 'settle' || k.phase === 'idle' || k.handNo > 1 || k.seats.every((x) => x.hands.every((h) => h.result))); };
  ok(await until(A, settled, null, 45000) && await until(B, settled, null, 15000), 'the hand settles');
  await sleep(600);
  await B.screenshot({ path: SHOTS + 'bj_settle_B.png' });
  sa = await st(A); sb = await st(B);
  ok(sa.blackjack.dealer.cards.every((c) => !c.hidden) && JSON.stringify(sa.blackjack.dealer.cards) === JSON.stringify(sb.blackjack.dealer.cards), 'the dealer\'s cards are the same on both tabs: ' + sa.blackjack.dealer.cards.map((c) => c.rank + c.suit).join(' '));
  ok(bjSig(sa) === bjSig(sb), 'every hand is identical on both tabs');
  ok(sa.players.map((p) => p.balance).join() === sb.players.map((p) => p.balance).join(), 'balances agree: ' + sa.players.map((p) => p.username + ' $' + p.balance).join(', '));
  ok(await until(B, () => window.__lastbet.session.state.blackjack.handNo >= 2, null, 45000), 'hand 2 begins');
  await ctx.close();

  // ------------------------------------------------------------ baccarat
  console.log('\n[4] baccarat');
  const { ctx: ctx2, A: P, B: Q } = await pair(browser, 'baccarat', 'holdem');
  let sp = await st(P), sq = await st(Q);
  ok(sp.game === 'baccarat' && sq.game === 'baccarat', 'both tabs at the baccarat table');
  await P.evaluate(() => window.__lastbet.session.sit(1)); await Q.evaluate(() => window.__lastbet.session.sit(4));
  await until(Q, () => window.__lastbet.session.state.players.every((p) => p.seat != null));
  for (const p of [P, Q]) await p.evaluate(() => window.__lastbet.session.setReady(true));
  const bacBet = () => { const s = window.__lastbet.session.state; return s.baccarat && s.baccarat.betting && window.__lastbet.session.me.status === 'playing'; };
  ok(await until(P, bacBet, null, 90000) && await until(Q, bacBet, null, 30000), 'both tabs are taking bets');
  // Q: $25 on PLAYER and $5 on TIE with the controls; P bets BANKER directly
  await clk(Q, '.chip-btn.c25'); await sleep(200); await clk(Q, '.btn.spot', 0); await sleep(250);
  await clk(Q, '.chip-btn.c5'); await sleep(200); await clk(Q, '.btn.spot', 2);
  ok(await until(P, () => { const b = window.__lastbet.session.state.baccarat.bets.find((x) => x.seat === 4); return b && b.player === 25 && b.tie === 5; }, null, 10000), 'P sees Q\'s chips on PLAYER and TIE');
  await clk(Q, '.house-act .btn.primary');
  await P.evaluate(() => window.__lastbet.session.house('baccarat', 'bet', { bet: { banker: 50 }, confirm: true }));
  await Q.evaluate(() => window.__lastbet.session.house('baccarat', 'bet', { bet: { player: -10, banker: 'x' }, confirm: true }));
  const hidden = () => { const k = window.__lastbet.session.state.baccarat; return k && !k.betting && k.player.cards.length >= 2 && k.player.cards.some((c) => c.hidden); };
  ok(await until(Q, hidden, null, 30000), 'cards go out face down: Q cannot see them before the reveal');
  const result = () => { const k = window.__lastbet.session.state.baccarat; return k && k.result && k.result.winner; };
  ok(await until(P, result, null, 60000) && await until(Q, result, null, 15000), 'the coup is decided');
  await sleep(800);
  await Q.screenshot({ path: SHOTS + 'bac_result_Q.png' });
  sp = await st(P); sq = await st(Q);
  const cardsOf = (s) => JSON.stringify([s.baccarat.player.cards, s.baccarat.banker.cards, s.baccarat.result]);
  ok(cardsOf(sp) === cardsOf(sq), `same coup on both tabs: ${sp.baccarat.result.winner} (${sp.baccarat.player.total} v ${sp.baccarat.banker.total})`);
  const qb = sp.baccarat.bets.find((x) => x.seat === 4);
  ok(qb && qb.player === 25 && qb.tie === 5 && !qb.banker, 'Q\'s malformed second bet was refused; the confirmed bet stands');
  ok(await until(Q, () => window.__lastbet.session.state.baccarat.handNo >= 2, null, 45000), 'coup 2 begins');
  sp = await st(P); sq = await st(Q);
  ok(sp.players.map((p) => p.balance).join() === sq.players.map((p) => p.balance).join(), 'balances agree: ' + sp.players.map((p) => p.username + ' $' + p.balance).join(', '));
  await ctx2.close();

  const errs = [...errorsOf.values()].flat();
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 5).join(' | ') : ''));
  console.log(`\n${passes} passed, ${failures} failed`);
  await browser.close();
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
