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
  await page.setViewportSize({ width: 800, height: 450 });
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
  // Several tabs drawing 3D on one software-GL CPU are slow enough to miss a
  // 15 s betting window. Draw only for screenshots (shot()); the game's
  // state, HUD and animation still run every frame.
  await page.evaluate(() => { const R = window.__lastbet.renderer; R._render = R.render; R.render = () => { if (window.__draw) R._render(); }; });
  return page;
}
async function shot(page, file) {
  await page.evaluate(() => { window.__draw = true; });
  await sleep(700);
  await page.screenshot({ path: SHOTS + file });
  await page.evaluate(() => { window.__draw = false; });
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
// wait for a condition in the page; a condition that throws (the state is
// not there yet) is simply not met yet
async function until(page, fn, arg, timeout = 30000) {
  try {
    await page.waitForFunction(([src, a]) => { try { return (0, eval)('(' + src + ')')(a); } catch { return false; } }, [fn.toString(), arg], { timeout });
    return true;
  } catch { return false; }
}
const where = async (page) => page.evaluate(() => { const s = window.__lastbet.session.state; const k = s && (s.blackjack || s.baccarat); return JSON.stringify({ phase: s && s.phase, hand: k && k.handNo, kphase: k && k.phase, betting: k && k.betting, bets: k && k.bets, players: s && s.players.map((p) => [p.username, p.status, p.connected, p.balance]) }); });
const meOf = (s) => s && s.players.find((p) => p.id === s.meId);
const clk = (page, sel, i = 0) => page.evaluate(([sel, i]) => { const b = document.querySelectorAll(sel)[i]; if (b && !b.disabled) { b.click(); return true; } return false; }, [sel, i]);
// everything a table shows, without the parts that tick on their own

// A opens a table of the game; B finds it in LOBBIES and joins it
async function pair(browser, game) {
  const ctx = await browser.newContext();
  ctx.setDefaultTimeout(120000);
  await route(ctx);
  const A = await open(ctx, 'A');
  await sleep(1500);
  const B = await open(ctx, 'B');
  await play(A, game);
  await B.click('.menu-item[data-action="lobbies"]');
  await B.waitForSelector(`#panel-body .lobby-card .lc-join:not([disabled])`, { timeout: 60000 });
  const id = await B.evaluate((g) => (window.__lastbet.network.lobbies.find((l) => l.game === g) || {}).id, game);
  await B.click(`[data-join="${id}"]`);
  await B.waitForFunction(() => window.__lastbet.session.state && window.__lastbet.app.mode === 'table' && !window.__lastbet.app.transitioning, null, { timeout: 60000 });
  await until(A, () => window.__lastbet.session.state.players.length === 2);
  return { ctx, A, B };
}

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

  // ------------------------------------------------------------ blackjack
  console.log('\n[1] blackjack: the second player joins the table from LOBBIES');
  const { ctx, A, B } = await pair(browser, 'blackjack');
  let sa = await st(A), sb = await st(B);
  ok(sa.game === 'blackjack' && sb.game === 'blackjack', `both tabs at the blackjack table (A ${sa.game}, B ${sb.game})`);
  await A.evaluate(() => window.__lastbet.session.sit(0));
  await B.evaluate(() => window.__lastbet.session.sit(3));
  await until(B, () => window.__lastbet.session.state.players.every((p) => p.seat != null));
  for (const p of [A, B]) await p.evaluate(() => window.__lastbet.session.setReady(true));
  // (software GL makes these tabs slow: wait for a window with time to bet in)
  const betting = (g) => { const s = window.__lastbet.session.state, H = window.__lastbet.hud; return s[g] && s[g].betting && H.awaitEnd - performance.now() > 8000 && window.__lastbet.session.me.status === 'playing' && !s[g].bets.some((b) => b.playerId === window.__lastbet.session.meId); };
  ok(await until(B, betting, 'blackjack', 150000), 'the night starts: B is asked for a bet');
  if (!(await until(A, () => !!document.querySelector('.house-act.betting'), null, 5000))) console.log('    A:', await where(A));
  sb = await st(B);
  const bBank = meOf(sb).balance;

  console.log('\n[2] bets: the authority checks every chip');
  // B bets with the real controls: a $25 chip on the spot twice
  await clk(B, '.chip-btn.c25');
  await clk(B, '.btn.spot'); await sleep(100); await clk(B, '.btn.spot');
  ok(await until(A, () => { const b = window.__lastbet.session.state.blackjack.bets.find((x) => x.seat === 3); return b && b.amount === 50 && !b.confirmed; }, null, 8000), 'B\'s chips land on A\'s table as B places them ($50)');
  // forged bets straight to the authority
  await B.evaluate(() => { const S = window.__lastbet.session; S.house('blackjack', 'bet', { bet: { amount: -500 }, confirm: true }); S.house('blackjack', 'bet', { bet: { amount: 1e9 }, confirm: true }); S.house('blackjack', 'bet', { bet: { amount: 'all' }, confirm: true }); S.house('blackjack', 'hit', { hand: 0 }); });
  await sleep(700);
  sa = await st(A);
  const bBetA = sa.blackjack.bets.find((x) => x.seat === 3);
  ok(bBetA && bBetA.amount === 50 && !bBetA.confirmed && meOf(sa) && sa.players.find((p) => p.seat === 3).balance === bBank - 50, 'negative, oversized, junk and out-of-turn moves are refused');
  await shot(B, 'bj_bet_B.png');
  await clk(B, '.house-act .btn.primary');
  await A.evaluate(() => window.__lastbet.session.house('blackjack', 'bet', { bet: { amount: 25 }, confirm: true }));
  const dealt = () => { const k = window.__lastbet.session.state.blackjack; return k && !k.betting && k.seats.length === 2 && k.seats.every((x) => x.hands[0].cards.length === 2) && k.dealer.cards.length === 2; };
  const wasDealt = await until(A, dealt, null, 30000) && await until(B, dealt, null, 15000);
  ok(wasDealt, 'both confirmed: the window closes early and the cards are dealt');
  if (!wasDealt) console.log('    A:', await where(A), '\n    B:', await where(B));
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
    await shot(B, 'bj_turn_B.png');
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
  const revealed = await until(A, reveal, null, 45000) && await until(B, reveal, null, 15000);
  ok(revealed, 'once everyone is done the hole card turns over');
  if (!revealed) console.log('    A:', await where(A));
  // each tab notes what it saw the moment the hand settled (the table is
  // cleared a few seconds later)
  const settled = () => {
    const S = window.__lastbet.session, k = S.state.blackjack;
    if (!(k && k.seats.length && k.dealer && k.seats.every((x) => x.hands.every((h) => h.result)))) return false;
    window.__settled = { dealer: k.dealer.cards, seats: k.seats.map((x) => [x.seat, x.hands.map((h) => [h.cards, h.bet, h.result])]), balances: S.state.players.map((p) => p.username + ' $' + p.balance) };
    return true;
  };
  ok(await until(A, settled, null, 45000) && await until(B, settled, null, 15000), 'the hand settles');
  await shot(B, 'bj_settle_B.png');
  const va = await A.evaluate(() => window.__settled), vb = await B.evaluate(() => window.__settled);
  ok(va.dealer.every((c) => !c.hidden) && JSON.stringify(va.dealer) === JSON.stringify(vb.dealer), 'the dealer\'s cards are the same on both tabs: ' + va.dealer.map((c) => c.rank + c.suit).join(' '));
  ok(JSON.stringify(va.seats) === JSON.stringify(vb.seats), 'every hand and result is identical on both tabs: ' + vb.seats.map(([s, hs]) => 'seat ' + s + ' ' + hs.map((h) => h[2]).join('/')).join(', '));
  ok(va.balances.join() === vb.balances.join(), 'balances agree: ' + va.balances.join(', '));
  ok(await until(B, () => window.__lastbet.session.state.blackjack.handNo >= 2, null, 45000), 'hand 2 begins');
  await ctx.close();

  // ------------------------------------------------------------ baccarat
  console.log('\n[4] baccarat');
  const { ctx: ctx2, A: P, B: Q } = await pair(browser, 'baccarat');
  let sp = await st(P), sq = await st(Q);
  ok(sp.game === 'baccarat' && sq.game === 'baccarat', 'both tabs at the baccarat table');
  await P.evaluate(() => window.__lastbet.session.sit(1)); await Q.evaluate(() => window.__lastbet.session.sit(4));
  await until(Q, () => window.__lastbet.session.state.players.every((p) => p.seat != null));
  for (const p of [P, Q]) await p.evaluate(() => window.__lastbet.session.setReady(true));
  ok(await until(Q, betting, 'baccarat', 150000), 'the night starts: Q is asked for a bet');
  // Q: $25 on PLAYER and $5 on TIE with the controls; P bets BANKER directly
  await clk(Q, '.chip-btn.c25'); await clk(Q, '.btn.spot', 0);
  await clk(Q, '.chip-btn.c5'); await clk(Q, '.btn.spot', 2);
  ok(await until(P, () => { const b = window.__lastbet.session.state.baccarat.bets.find((x) => x.seat === 4); return b && b.player === 25 && b.tie === 5; }, null, 10000), 'P sees Q\'s chips on PLAYER and TIE');
  await clk(Q, '.house-act .btn.primary');
  await P.evaluate(() => window.__lastbet.session.house('baccarat', 'bet', { bet: { banker: 50 }, confirm: true }));
  await Q.evaluate(() => window.__lastbet.session.house('baccarat', 'bet', { bet: { player: -10, banker: 'x' }, confirm: true }));
  const hidden = () => { const k = window.__lastbet.session.state.baccarat; return k && !k.betting && k.player.cards.length >= 2 && k.player.cards.some((c) => c.hidden); };
  ok(await until(Q, hidden, null, 30000), 'cards go out face down: Q cannot see them before the reveal');
  const result = () => {
    const k = window.__lastbet.session.state.baccarat;
    // the verdict outlives the cards: catch it while they are still on the felt
    if (!(k && k.result && k.result.winner && k.result.handNo === k.handNo && k.player.cards.length >= 2 && k.banker.cards.length >= 2 && k.bets.length)) return false;
    window.__coup = { cards: [k.player.cards, k.banker.cards], result: { ...k.result, paid: undefined }, totals: [k.player.total, k.banker.total], q: k.bets.find((x) => x.seat === 4) || null };
    return true;
  };
  ok(await until(P, result, null, 60000) && await until(Q, result, null, 15000), 'the coup is decided');
  await shot(Q, 'bac_result_Q.png');
  const cp = await P.evaluate(() => window.__coup), cq = await Q.evaluate(() => window.__coup);
  ok(JSON.stringify([cp.cards, cp.result]) === JSON.stringify([cq.cards, cq.result]) && cp.cards.flat().length >= 4 && cp.cards.flat().every((c) => !c.hidden), `same coup on both tabs, every card turned: ${cp.result.winner} (${cp.totals[0]} v ${cp.totals[1]})`);
  ok(cp.q && cp.q.player === 25 && cp.q.tie === 5 && !cp.q.banker, 'Q\'s malformed second bet was refused; the confirmed bet stands');
  ok(await until(Q, () => window.__lastbet.session.state.baccarat.handNo >= 2, null, 45000), 'coup 2 begins');
  const money = (page) => page.evaluate(() => window.__lastbet.session.state.players.map((p) => p.username + ' $' + p.balance).join(', '));
  const mp = await money(P);
  ok(await until(Q, (m) => window.__lastbet.session.state.players.map((p) => p.username + ' $' + p.balance).join(', ') === m, mp, 10000), 'balances agree after the payout: ' + mp);
  await ctx2.close();

  const errs = [...errorsOf.values()].flat();
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 5).join(' | ') : ''));
  console.log(`\n${passes} passed, ${failures} failed`);
  await browser.close();
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
