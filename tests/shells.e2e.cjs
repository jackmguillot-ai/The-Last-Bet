// Multi-tab test of THE SHELLS over the real Arka
// kit in its local test mode: every tab runs the real game, the first tab is
// the authority. Needs Playwright with Chromium.
//   node tests/shells.e2e.cjs
// The kit is fetched from arkagames.fun unless ARKA_SDK points at a local copy.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const SDK = process.env.ARKA_SDK || null;
const SHOTS = path.join(process.env.SHOTS_DIR || require('os').tmpdir(), 'lastbet_shells_');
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


// every shells event a tab sees, in order (the moves, the lifts, the verdict)
const hook = (page) => page.evaluate(() => {
  window.__sh = [];
  window.__lastbet.session.on('event', (e) => { if (/^sh_/.test(e.type) || e.type === 'house_payout') window.__sh.push(JSON.parse(JSON.stringify(e))); });
});
// (from the mark on: this hand's events, however many hands a slow run let go by)
const evs = (page, type) => page.evaluate((t) => window.__sh.slice(window.__shMark || 0).filter((e) => e.type === t), type);
const mark = (page) => page.evaluate(() => { window.__shMark = window.__sh.length; return window.__lastbet.session.state.shells.handNo; });
const shState = (page) => page.evaluate(() => { const S = window.__lastbet.room.shells; return { on: S.on, eye: S.eye.where, eyeX: +S.eye.pos.x.toFixed(3), revealed: S.revealed, palm: S.palmSide, shuffle: !!S.shuffle, act: S.act && S.act.kind }; });

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

  console.log('\n[1] the table: the second player joins from LOBBIES');
  const { ctx, A, B } = await pair(browser, 'shells');
  let sa = await st(A), sb = await st(B);
  ok(sa.game === 'shells' && sb.game === 'shells', `both tabs at THE SHELLS (A ${sa.game}, B ${sb.game})`);
  ok(await A.evaluate(() => window.__lastbet.room.shells.on && window.__lastbet.room.shells.group.visible), 'the mat, the cups and the bowl are on the felt in the lobby');
  await hook(A); await hook(B);
  await A.evaluate(() => window.__lastbet.session.sit(0));
  await B.evaluate(() => window.__lastbet.session.sit(3));
  await until(B, () => window.__lastbet.session.state.players.every((p) => p.seat != null));
  for (const p of [A, B]) await p.evaluate(() => window.__lastbet.session.setReady(true));

  console.log('\n[2] the show and the shuffle, the same on every screen');
  const shuffled = () => window.__sh.some((e) => e.type === 'sh_shuffle');
  ok(await until(A, shuffled, null, 200000) && await until(B, shuffled, null, 20000), 'the eye is shown and the cups are moved');
  const [showA] = await evs(A, 'sh_show'), [showB] = await evs(B, 'sh_show');
  ok(showA && showB && showA.start === showB.start, `both tabs saw the eye go under cup ${showA && ['I', 'II', 'III'][showA.start]}`);
  const [mvA] = await evs(A, 'sh_shuffle'), [mvB] = await evs(B, 'sh_shuffle');
  ok(JSON.stringify(mvA.moves) === JSON.stringify(mvB.moves) && mvA.moves.length >= 6, `the same ${mvA.moves.length} moves on both tabs`);
  sb = await st(B);
  ok(sb.shells.phase === 'shuffle' && !('tracked' in sb.shells) && sb.shells.reveal == null, 'nothing in the state says where the eye is');
  // a third tab walks in during the shuffle and picks it up where it is
  const C = await open(ctx, 'C');
  await C.click('.menu-item[data-action="lobbies"]');
  await C.waitForSelector('#panel-body .lobby-card .lc-join:not([disabled]), #panel-body .lobby-card [data-join]', { timeout: 60000 });
  const tid = await C.evaluate(() => (window.__lastbet.network.lobbies.find((l) => l.game === 'shells') || {}).id);
  await C.click(`[data-join="${tid}"]`);
  await C.waitForFunction(() => window.__lastbet.session.state && window.__lastbet.app.mode === 'table' && !window.__lastbet.app.transitioning, null, { timeout: 60000 });
  const cs = await C.evaluate(() => { const s = window.__lastbet.session.state.shells, S = window.__lastbet.room.shells; return { phase: s && s.phase, shuffle: !!S.shuffle, act: S.act && S.act.kind, on: S.on }; });
  ok(cs.on && (cs.phase !== 'shuffle' || cs.shuffle), `a late arrival's screen is in step with the table (${cs.phase}${cs.shuffle ? ', playing the shuffle from the middle' : ''})`);
  // (and goes again: three software-rendered tabs starve each other, and the
  // rest of this is about the two at the table)
  await C.evaluate(() => window.__lastbet.session.leave()).catch(() => {});
  await sleep(500);
  await C.close();
  // the two players' screens finish the shuffle with the eye in the same place
  const quiet = () => { const s = window.__lastbet.session.state.shells; return s && s.betting && !window.__lastbet.room.shells.act; };
  ok(await until(A, quiet, null, 60000) && await until(B, quiet, null, 20000), 'the bets open once the cups are still');
  await sleep(1500);
  const ea = await shState(A), eb = await shState(B);
  if (process.env.SHDBG) console.log('DBG ea', JSON.stringify(ea), JSON.stringify(await A.evaluate(() => { const S = window.__lastbet.room.shells; return { start: S.start, slots: S.slots, shId: S._shId, frameNo: S.frameNo, warned: S._warned, q: S.queue.length, evs: window.__sh.map((e) => e.type) }; })));
  ok(ea.eye === eb.eye && ea.eyeX === eb.eyeX && ea.palm === eb.palm, `the eye ends up in the same place on both screens (${ea.eye}${ea.eye === 'cup' ? ' at x ' + ea.eyeX : ' ' + ea.palm})`);

  console.log('\n[3] bets: one cup, the table limit');
  const hn = await mark(A); await mark(B);
  const bBank = meOf(await st(B)).balance;
  await clk(B, '.chip-btn.c25');
  await clk(B, '.btn.spot-cup', 1); await sleep(150); await clk(B, '.btn.spot-cup', 1);
  ok(await until(A, () => { const b = window.__lastbet.session.state.shells.bets.find((x) => x.seat === 3); return b && b.c1 === 50 && !b.confirmed; }, null, 8000), 'B\'s chips land in front of cup II on A\'s screen ($50)');
  // moving to another cup takes the whole bet with it
  await clk(B, '.btn.spot-cup', 2);
  ok(await until(A, () => { const b = window.__lastbet.session.state.shells.bets.find((x) => x.seat === 3); return b && b.c2 === 75 && !b.c1; }, null, 8000), 'a chip on cup III moves the whole bet there ($75, nothing left on II)');
  const lim = (await st(A)).shells.maxBet;
  await B.evaluate((lim) => { const S = window.__lastbet.session; S.house('shells', 'bet', { bet: { c0: 25, c1: 25 }, confirm: true }); S.house('shells', 'bet', { bet: { c0: lim + 5 }, confirm: true }); S.house('shells', 'bet', { bet: { c0: -50 }, confirm: true }); S.house('shells', 'bet', { bet: { c9: 50 }, confirm: true }); }, lim);
  await sleep(800);
  sa = await st(A);
  const bb = sa.shells.bets.find((x) => x.seat === 3);
  ok(bb && bb.c2 === 75 && !bb.c0 && !bb.c1 && !bb.confirmed && sa.players.find((p) => p.seat === 3).balance === bBank - 75, `two cups, over the limit (${lim}), negative and unknown cups are all refused`);
  await shot(B, 'bet_B.png');
  await clk(B, '.house-act .btn.primary');
  await A.evaluate(() => window.__lastbet.session.house('shells', 'bet', { bet: { c0: 25 }, confirm: true }));

  console.log('\n[4] the reveal');
  const done = () => window.__sh.slice(window.__shMark).some((e) => e.type === 'sh_result');
  ok(await until(A, done, null, 60000) && await until(B, done, null, 20000), 'the cups come up and the eye is found');
  const lA = (await evs(A, 'sh_lift')).map((e) => e.pos), lB = (await evs(B, 'sh_lift')).map((e) => e.pos);
  const [rA] = await evs(A, 'sh_result'), [rB] = await evs(B, 'sh_result');
  ok(lA.length === 3 && JSON.stringify(lA) === JSON.stringify(lB), `the cups come up in the same order on both tabs (${lA.map((p) => ['I', 'II', 'III'][p]).join(', ')}): the most money first`);
  ok(lA[0] === 2, 'cup III (B\'s $75) is lifted first');
  ok(rA.eyeAt === rB.eyeAt && rA.palmed === rB.palmed, `same verdict: under ${['I', 'II', 'III'][rA.eyeAt]}${rA.palmed ? ' (palmed and loaded)' : ''}`);
  if (!rA.palmed && ea.eye === 'cup') ok(Math.abs(ea.eyeX - [-0.16, 0, 0.16][rA.eyeAt]) < 0.02, 'it was under the cup both screens had it under all along');
  if (rA.palmed) ok(rA.eyeAt !== 2, 'palmed: loaded under a cup without B\'s money');
  // (each screen plays the lifts out in turn: wait for the last to land)
  const inSight = (at) => { const S = window.__lastbet.room.shells; return S.revealed === at && S.eye.where === 'mat'; };
  const sA = await until(A, inSight, rA.eyeAt, 12000), sB = await until(B, inSight, rA.eyeAt, 12000);
  const va = await shState(A), vb = await shState(B);
  ok(sA && sB, `the eye lies in sight in front of its cup on both screens (${va.eye} ${va.revealed} / ${vb.eye} ${vb.revealed})`);
  await shot(A, 'reveal_A.png');
  const paid = () => window.__sh.slice(window.__shMark).filter((e) => e.type === 'house_payout').length >= 2;
  ok(await until(A, paid, null, 30000) && await until(B, paid, null, 15000), 'the bets are settled');
  const payB = (await evs(A, 'house_payout')).find((e) => e.seat === 3);
  if (process.env.SHDBG) console.log('DBG pay', JSON.stringify(await evs(A, 'house_payout')), JSON.stringify(va), JSON.stringify(vb), JSON.stringify(rA));
  ok(payB && payB.net === (rA.eyeAt === 2 ? 150 : -75), `B ${payB && payB.net > 0 ? 'wins $150 (2 to 1)' : 'loses the $75'}`);
  ok(await until(B, (n) => window.__lastbet.session.state.shells.handNo > n, hn, 60000), `hand ${hn + 1} begins`);
  // (the new hand puts everything home on every screen, however far behind it was)
  const homeNow = () => { const S = window.__lastbet.room.shells; return S.eye.where === 'bowl' || (S.act && S.act.kind === 'show') || !!S.shuffle; };
  const wentHome = await until(B, homeNow, null, 10000);
  const home = await shState(B);
  ok(wentHome, `the eye went back to the bowl before the next hand (${home.eye}${home.act ? ', ' + home.act : ''})`);
  const mA = await A.evaluate(() => window.__lastbet.session.state.players.map((p) => p.username + ' $' + p.balance).join(', '));
  ok(await until(B, (m) => window.__lastbet.session.state.players.map((p) => p.username + ' $' + p.balance).join(', ') === m, mA, 10000), 'balances agree: ' + mA);

  console.log('\n[5] B leaves mid-hand with chips down');
  ok(await until(B, (n) => { const s = window.__lastbet.session.state.shells; return s && s.betting && s.handNo > n; }, hn, 90000), `hand ${hn + 1}: the bets are open`);
  await mark(A);
  await clk(B, '.chip-btn.c25'); await clk(B, '.btn.spot-cup', 0); await clk(B, '.btn.spot-cup', 0);
  await until(A, () => { const b = window.__lastbet.session.state.shells.bets.find((x) => x.seat === 3); return b && b.c0 >= 25; }, null, 8000);
  await clk(B, '.house-act .btn.primary');
  await B.evaluate(() => window.__lastbet.session.leave());
  ok(await until(A, () => window.__sh.slice(window.__shMark).some((e) => e.type === 'sh_result'), null, 60000), 'the hand goes on without B');
  if (process.env.SHDBG) console.log('DBG gone', JSON.stringify((await evs(A, 'house_payout')).slice(-3)));
  ok(await until(A, () => window.__sh.slice(window.__shMark).some((e) => e.type === 'house_payout' && e.gone && e.seat === 3), null, 20000), 'B\'s chips are raked in (nobody is there to be paid)');
  ok(await until(A, (n) => window.__lastbet.session.state.shells.handNo > n + 1, hn, 60000), `hand ${hn + 2} begins for A`);
  await ctx.close();

  const errs = [...errorsOf.values()].flat();
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 5).join(' | ') : ''));
  console.log(`\n${passes} passed, ${failures} failed`);
  await browser.close();
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
