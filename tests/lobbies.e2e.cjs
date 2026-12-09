// Lobbies, in the real game: several tabs share one Arka room (the kit's
// local test mode, over BroadcastChannel), each tab running the real game.
// A table per game mode, the LOBBIES list, joining a table mid-night to
// watch, leaving and switching between games, taking a chair once a night
// ends: nothing of one table may linger at the next. Needs Playwright.
//   node tests/lobbies.e2e.cjs
// The kit is fetched from arkagames.fun unless ARKA_SDK points at a local copy.
// Screenshots go to SHOTS_DIR (default: the OS temp dir).
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const SDK = process.env.ARKA_SDK || null;
const SHOTS = path.join(process.env.SHOTS_DIR || require('os').tmpdir(), 'lastbet_lobby_');
const ORIGIN = 'http://lastbet.test';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json' };

let failures = 0, passes = 0;
const ok = (cond, msg) => { if (cond) { passes++; console.log('  ✓ ' + msg); } else { failures++; console.log('  ✗ ' + msg); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function route(ctx) {
  // The kit's test mode drops a tab it has not heard from for 3.5 s. Three
  // tabs rendering 3D on software GL stall for longer than that while they
  // compile shaders and build models, so the test gives them 20 s.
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
  // Three tabs drawing 3D share one software-GL process (about a frame a
  // second each), slow enough for turn clocks to run out under the test.
  // Once the cast is built, draw only for screenshots (shot()); the game's
  // state, HUD, nameplate placement and animation still run every frame.
  // An init script, so a reloaded tab is throttled the same way.
  await page.addInitScript(() => {
    const iv = setInterval(() => {
      const L = window.__lastbet;
      if (!L || !L.ready || !L.room || L.room.building !== 0 || !L.renderer) return;
      clearInterval(iv);
      const R = L.renderer; R._render = R.render; R.render = () => { if (window.__draw) R._render(); };
    }, 250);
  });
  await page.goto(ORIGIN + '/index.html' + hash);
  await page.waitForFunction(() => window.__lastbet && window.__lastbet.ready, null, { timeout: 180000 });
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__lastbet.app.mode === 'menu' && window.__lastbet.network.transport, null, { timeout: 60000 });
  // let the 3D cast finish loading first: on software GL its shader compiles
  // and mesh uploads hold the page for seconds at a time
  await page.waitForFunction(() => window.__lastbet.room.building === 0, null, { timeout: 600000 });
  await sleep(1500);
  return page;
}
async function shot(page, file) {
  await page.evaluate(() => { window.__draw = true; });
  await sleep(900);
  await page.screenshot({ path: SHOTS + file });
  await page.evaluate(() => { window.__draw = false; });
}
const st = (page) => page.evaluate(() => {
  const s = window.__lastbet.session;
  return s.state ? JSON.parse(JSON.stringify({ ...s.state, meId: s.meId })) : null;
});
async function until(page, fn, arg, timeout = 30000) {
  try { await page.waitForFunction(fn, arg, { timeout }); return true; } catch { return false; }
}
const atTable = (page, game) => page.waitForFunction((g) => {
  const L = window.__lastbet; const s = L.session.state;
  return L.app.mode === 'table' && !L.app.transitioning && s && s.game === g && s.players.some((p) => p.id === L.session.meId);
}, game, { timeout: 90000 });
async function leave(page) {
  await page.click('#hud-menu');
  await page.click('[data-pause="leave"]');
  await page.waitForFunction(() => window.__lastbet.app.mode === 'menu' && !window.__lastbet.app.transitioning, null, { timeout: 60000 });
}
const view = (page) => page.evaluate(() => {
  const L = window.__lastbet, s = L.session.state, me = s && s.players.find((p) => p.id === L.session.meId);
  return {
    mode: L.app.mode, table: s && s.name, game: s && s.game, phase: s && s.phase, mySeat: me ? me.seat : 'none',
    people: s ? s.players.map((p) => p.username + (p.seat != null ? '@' + p.seat : '')).join(' ') : '',
    label: document.querySelector('#hud-table').textContent,
    hint: [...document.querySelectorAll('#hud-actions .hint')].map((e) => e.textContent).join(' | '),
    deathCam: L.deathCam.active, results: !document.querySelector('#results')?.classList.contains('hidden'),
  };
});
const sitReady = (page) => page.evaluate(async () => {
  const S = window.__lastbet.session;
  const free = [0, 1, 2, 3, 4, 5].find((i) => !S.state.players.some((p) => p.seat === i));
  S.sit(free);
  await new Promise((r) => setTimeout(r, 800));
  S.setReady(true);
});

async function flowSwitching(browser) {
  const ctx = await browser.newContext();
  ctx.setDefaultTimeout(120000);
  await route(ctx);
  const A = await open(ctx, 'A');
  await sleep(1500);
  const B = await open(ctx, 'B');
  const C = await open(ctx, 'C');

  console.log('\n[1] A plays baccarat, C plays blackjack: two tables');
  await A.click('.menu-item[data-action="play"]');
  await A.click('.game-card.g-baccarat');
  await atTable(A, 'baccarat');
  await C.click('.menu-item[data-action="play"]');
  await shot(C, 'L1_play_counts.png');
  ok(/1 TABLE · 1 PLAYER/.test(await C.textContent('.game-card.g-baccarat .gc-live')), 'PLAY shows the baccarat table: ' + await C.textContent('.game-card.g-baccarat .gc-live'));
  await C.click('.game-card.g-blackjack');
  await atTable(C, 'blackjack');
  const va = await view(A), vc = await view(C);
  ok(va.table === 'BACCARAT 1' && vc.table === 'BLACKJACK 1', `own tables: ${va.table}, ${vc.table}`);
  ok(va.people.split('Tab ').length === 2 && vc.people.split('Tab ').length === 2 && !va.people.includes(vc.people.replace(/@\d+$/, '')), 'they do not see each other');
  await sitReady(A); await sitReady(C);
  ok(await until(A, () => ['intro', 'playing'].includes(window.__lastbet.session.state.phase), null, 60000), 'baccarat night begins');
  ok(await until(C, () => ['intro', 'playing'].includes(window.__lastbet.session.state.phase), null, 60000), 'blackjack night begins');

  console.log('\n[2] B browses the lobbies');
  await B.click('.menu-item[data-action="lobbies"]');
  ok(await until(B, () => document.querySelectorAll('#panel-body .lobby-card').length === 2, null, 20000), 'two tables listed');
  await sleep(800);
  await shot(B, 'L2_lobbies.png');
  const cards = await B.$$eval('#panel-body .lobby-card', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ')));
  console.log('    ' + cards.join('\n    '));
  ok(cards[0].includes('BACCARAT 1') && cards[1].includes('BLACKJACK 1'), 'ordered by game');
  ok(cards.every((c) => /PLAYING/.test(c) && /WATCH/.test(c)), 'both mid-night: WATCH');

  console.log('\n[3] B joins baccarat mid-night');
  const bacId = await B.getAttribute('#panel-body .lobby-card >> nth=0', 'data-table');
  await B.click(`[data-join="${bacId}"]`);
  await atTable(B, 'baccarat');
  await sleep(2500);
  let vb = await view(B);
  console.log('    ' + JSON.stringify(vb));
  ok(vb.table === 'BACCARAT 1' && vb.mySeat === null, 'standing at BACCARAT 1');
  ok(/watching from the rail/.test(vb.hint), 'told it is watching');
  await shot(B, 'L3_watch_baccarat.png');

  console.log('\n[4] B leaves, joins blackjack mid-night');
  await leave(B);
  vb = await view(B);
  ok(vb.mode === 'menu' && !vb.table, 'back in the menu, nothing of the table left');
  await shot(B, 'L4_menu_after_leave.png');
  await B.click('.menu-item[data-action="lobbies"]');
  ok(await until(B, () => document.querySelectorAll('#panel-body .lobby-card').length === 2, null, 20000), 'list again');
  const bjId = await B.getAttribute('#panel-body .lobby-card >> nth=1', 'data-table');
  await B.click(`[data-join="${bjId}"]`);
  await atTable(B, 'blackjack');
  await sleep(2500);
  vb = await view(B);
  console.log('    ' + JSON.stringify(vb));
  ok(vb.table === 'BLACKJACK 1' && vb.mySeat === null, 'standing at BLACKJACK 1');
  const bac3d = await B.evaluate(() => JSON.stringify({ house: window.__lastbet.room.house && window.__lastbet.room.house.game }));
  console.log('    3D house game: ' + bac3d);
  await shot(B, 'L5_watch_blackjack.png');

  console.log('\n[5] B leaves and quick-plays hold\'em: a table of its own');
  await leave(B);
  await B.click('.menu-item[data-action="play"]');
  await B.click('.game-card.g-holdem');
  await atTable(B, 'holdem');
  await sleep(1500);
  vb = await view(B);
  console.log('    ' + JSON.stringify(vb));
  ok(vb.table === "HOLD'EM 1" && vb.people.split('Tab ').length === 2, 'HOLD\'EM 1, alone');
  ok(/HOLD'EM 1/.test(vb.label), 'table name at the top: ' + vb.label);
  await shot(B, 'L6_holdem_own.png');
  await A.evaluate(() => window.__lastbet.network.send('lobbies'));
  await sleep(1500);
  const names = await A.evaluate(() => window.__lastbet.network.lobbies.map((l) => l.name + ':' + l.humans));
  ok(names.length === 3, 'three tables in the room: ' + names.join(', '));

  for (const p of [A, B, C]) ok(errorsOf.get(p).length === 0, `${p._name}: no page errors ${errorsOf.get(p).join(' / ')}`);
  await ctx.close();
}

async function flowHoldem(browser) {
  const ctx = await browser.newContext();
  ctx.setDefaultTimeout(120000);
  await route(ctx);
  const A = await open(ctx, 'A');
  await sleep(1500);
  const B = await open(ctx, 'B');
  const C = await open(ctx, 'C');
  // the felt's cards, as the 3D table holds them
  const itemsOf = (page) => page.evaluate(() => {
    const L = window.__lastbet; const it = L.items || (L.room && L.room.items);
    if (!it) return null;
    return { hands: [...it.hands.keys()], board: it.board.length, stacks: [...it.stacks.entries()].map(([s, v]) => s + ':' + Math.round(v)) };
  });

  console.log('\n[1] A and B start a hold\'em night');
  await A.click('.menu-item[data-action="play"]'); await A.click('.game-card.g-holdem'); await atTable(A, 'holdem');
  await B.click('.menu-item[data-action="play"]'); await B.click('.game-card.g-holdem'); await atTable(B, 'holdem');
  ok((await view(A)).table === (await view(B)).table, 'same table');
  await sitReady(A); await sitReady(B);
  ok(await until(A, () => { const s = window.__lastbet.session.state; return s.phase === 'playing' && s.poker && s.poker.handNo >= 1 && s.players.some((p) => p.cards && p.cards.length === 2); }, null, 120000), 'a hand is dealt');

  console.log('\n[2] C joins mid-hand from the list');
  await C.click('.menu-item[data-action="lobbies"]');
  ok(await until(C, () => [...document.querySelectorAll('#panel-body .lobby-card')].some((c) => /PLAYING · HAND/.test(c.innerText)), null, 20000), 'listed: PLAYING · HAND n');
  await C.click('#panel-body .lobby-card .lc-join');
  await atTable(C, 'holdem');
  await sleep(3000);
  const vc = await view(C);
  console.log('    ' + JSON.stringify(vc));
  ok(vc.mySeat === null && vc.phase === 'playing', 'watching the hand');
  const sc = await C.evaluate(() => window.__lastbet.session.state.players.filter((p) => p.seat != null).map((p) => (p.cards || []).map((c) => (c.hidden ? '??' : 'X')).join('')));
  ok(sc.every((x) => x === '????' || x === ''), 'C sees only backs: ' + sc.join(','));
  const ic = await itemsOf(C);
  console.log('    felt at C: ' + JSON.stringify(ic));
  ok(ic && ic.hands.length === 2, 'both players\' cards lie on C\'s felt');
  ok(await C.isVisible('#table-chart'), 'C sees the chart');
  await shot(C, 'M1_watch_holdem.png');

  console.log('\n[3] B walks out mid-hand, straight into baccarat');
  await leave(B);
  ok((await view(B)).mode === 'menu', 'B in the menu');
  await B.click('.menu-item[data-action="play"]'); await B.click('.game-card.g-baccarat'); await atTable(B, 'baccarat');
  await sleep(2500);
  const vb = await view(B), ib = await itemsOf(B);
  console.log('    ' + JSON.stringify(vb) + '\n    felt at B: ' + JSON.stringify(ib));
  ok(vb.table === 'BACCARAT 1' && vb.people.startsWith('Tab'), 'B at BACCARAT 1');
  ok(ib && ib.hands.length === 0 && ib.board === 0, 'no hold\'em cards came along');
  ok(!vb.deathCam && !vb.results, 'no leftover camera or results');
  await shot(B, 'M2_baccarat_after_holdem.png');

  console.log('\n[4] A\'s night ends (B forfeited); C takes a chair');
  ok(await until(C, () => ['ended', 'lobby'].includes(window.__lastbet.session.state.phase), null, 120000), 'the night ends: ' + (await view(C)).phase);
  await C.evaluate(() => { const S = window.__lastbet.session; const free = [0, 1, 2, 3, 4, 5].find((i) => !S.state.players.some((p) => p.seat === i)); S.sit(free); });
  ok(await until(C, () => { const L = window.__lastbet; const me = L.session.state.players.find((p) => p.id === L.session.meId); return me && me.seat != null; }, null, 20000), 'C is seated now');
  await sleep(1500);
  await shot(C, 'M3_C_seated.png');
  const lobs = await A.evaluate(() => window.__lastbet.network.lobbies.map((l) => `${l.name}:${l.humans}:${l.seated}`));
  ok(lobs.length === 2, 'two tables listed: ' + lobs.join(', '));

  for (const p of [A, B, C]) ok(errorsOf.get(p).length === 0, `${p._name}: no page errors ${errorsOf.get(p).join(' / ')}`);
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  console.log('\n=== part 1: a table per game, the list, watching, switching');
  await flowSwitching(browser);
  console.log('\n=== part 2: hold\'em mid-hand, walking out, a chair after the night');
  await flowHoldem(browser);
  console.log(`\n${passes} passed, ${failures} failed`);
  await browser.close();
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
