// Multi-tab multiplayer test: the real Arka kit in its local test mode
// (tabs of one browser share a room over BroadcastChannel), every tab running
// the real game. Needs Playwright with Chromium.
//   node tests/multiplayer.e2e.cjs
// The kit is fetched from arkagames.fun unless ARKA_SDK points at a local copy.
// Screenshots go to SHOTS_DIR (default: the OS temp dir).
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const SDK = process.env.ARKA_SDK || null;
const SHOTS = path.join(process.env.SHOTS_DIR || require('os').tmpdir(), 'lastbet_mp_');
const ORIGIN = 'http://lastbet.test';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json' };

let failures = 0, passes = 0;
const ok = (cond, msg) => { if (cond) { passes++; console.log('  ✓ ' + msg); } else { failures++; console.log('  ✗ ' + msg); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function route(ctx) {
  if (SDK) await ctx.route('https://arkagames.fun/**', (r) => r.fulfill({ body: fs.readFileSync(SDK), contentType: 'text/javascript' }));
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
  // let the 3D cast finish loading first: on software GL its shader compiles
  // and mesh uploads hold the page for seconds at a time
  await page.waitForFunction(() => window.__lastbet.room.building === 0, null, { timeout: 600000 });
  await sleep(1500);
  return page;
}
const st = (page) => page.evaluate(() => {
  const s = window.__lastbet.session;
  return s.state ? JSON.parse(JSON.stringify({ ...s.state, meId: s.meId })) : null;
});
async function play(page) {
  await page.click('.menu-item[data-action="play"]');
  await page.waitForFunction(() => window.__lastbet.session.state && window.__lastbet.app.mode === 'table' && !window.__lastbet.app.transitioning, null, { timeout: 60000 });
}
async function until(page, fn, arg, timeout = 30000) {
  try { await page.waitForFunction(fn, arg, { timeout }); return true; } catch { return false; }
}
const meOf = (s) => s && s.players.find((p) => p.id === s.meId);
const seatsSig = (s) => s.players.map((p) => `${p.username}:${p.seat}`).sort().join('|');

(async () => {
  // the game is 3D (WebGL): headless Chromium needs its software GL enabled
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await browser.newContext();
  ctx.setDefaultTimeout(120000);
  await route(ctx);

  console.log('\n[1] three tabs join the same table through the Arka kit');
  const A = await open(ctx, 'A');
  await sleep(1500); // A becomes host (earliest tab)
  const B = await open(ctx, 'B');
  const C = await open(ctx, 'C');
  for (const p of [A, B, C]) ok((await p.evaluate(() => window.__lastbet.network.mode)) === 'arka-test', `${p._name} is in Arka test mode`);
  await B.screenshot({ path: SHOTS + '0_menu_B.png' });
  await B.click('.menu-item[data-action="private"]');
  await sleep(400);
  ok(/TEST MODE|THIS ROOM/.test(await B.textContent('#panel-body')), 'private panel explains Arka rooms');
  await B.screenshot({ path: SHOTS + '0_private_B.png' });
  await B.click('.menu-item[data-action="character"]');
  await sleep(300);
  ok(await B.isDisabled('#panel-body input[type=text]') && /FROM ARKA/.test(await B.textContent('#panel-body')), 'username locked to the Arka name');
  await B.screenshot({ path: SHOTS + '0_character_B.png' });
  await B.click('.panel-close');
  await play(A); await play(B); await play(C);
  await until(A, () => window.__lastbet.session.state.players.length === 3);
  let sa = await st(A), sb = await st(B), sc = await st(C);
  ok(sa.players.length === 3 && sb.players.length === 3 && sc.players.length === 3, 'all three see three people in the room');
  ok(sa.players.every((p) => p.seat == null && p.status === 'standing'), 'everyone arrives standing (choose your chair)');
  ok(sa.hostId === sa.meId && sb.hostId === sa.meId, 'first tab is the host, everyone agrees');
  ok(new Set(sa.players.map((p) => p.username)).size === 3 && sa.players.every((p) => /^Tab /.test(p.username)), 'usernames come from Arka: ' + sa.players.map((p) => p.username).join(', '));
  ok(sa.players.every((p) => !p.isBot), 'no bots pretending to be players');
  ok(await B.isVisible('#lobby-info') && /HOST/.test(await B.textContent('#lobby-info')), 'lobby shows host info');
  ok(/LOCAL|PRIVATE/.test(await B.textContent('#hud-table')), 'table label shows room: ' + (await B.textContent('#hud-table')));

  console.log('\n[2] choosing chairs');
  await A.click('#hud-actions .btn.primary'); // TAKE A SEAT (first free)
  await until(B, () => window.__lastbet.session.state.players.some((p) => p.seat === 0));
  // B clicks the open chair 3 on screen
  await B.waitForSelector('.plate.take[data-seat="3"]');
  await B.click('.plate.take[data-seat="3"]');
  await until(C, () => window.__lastbet.session.state.players.some((p) => p.seat === 3));
  // C tries the same chair: refused by the host
  const takenBtn = await C.$('.plate.take[data-seat="3"]');
  ok(!takenBtn, 'chair 3 is no longer offered to C once B sits');
  await C.evaluate(() => window.__lastbet.session.sit(3));
  await sleep(500);
  sc = await st(C);
  ok(meOf(sc).seat == null, 'C cannot steal a taken chair (authority refused)');
  await C.click('.plate.take[data-seat="1"]');
  await until(A, () => window.__lastbet.session.state.players.every((p) => p.seat != null));
  sa = await st(A); sb = await st(B); sc = await st(C);
  ok(seatsSig(sa) === seatsSig(sb) && seatsSig(sb) === seatsSig(sc), 'seats identical on every tab: ' + seatsSig(sa));
  await A.screenshot({ path: SHOTS + '1_lobby_A.png' });
  await B.screenshot({ path: SHOTS + '1_lobby_B.png' });

  console.log('\n[3] chat, gestures, lean');
  await B.click('#chat-input');
  await B.keyboard.type('evening, all');
  await B.keyboard.press('Enter');
  ok(await until(A, () => /evening, all/.test(document.querySelector('#chat-log').textContent)), 'A sees B\'s chat');
  ok(await until(C, () => /evening, all/.test(document.querySelector('#chat-log').textContent)), 'C sees B\'s chat');
  ok(await until(A, () => [...document.querySelectorAll('.bubble.speech')].some((b) => /evening/.test(b.textContent))), 'speech bubble over B on A\'s screen');
  await C.keyboard.press('Escape'); await C.keyboard.press('Escape');
  await C.click('#emote-bar .emote-btn:nth-child(3)'); // knock
  ok(await until(A, () => [...document.querySelectorAll('.bubble.gesture')].some((b) => /KNOCK/.test(b.textContent))), 'A sees C knock');
  const animKnock = await A.evaluate(() => window.__lastbet.seating.slots.some((s) => s.anim && s.anim.emote && s.anim.emote.kind === 'knock'));
  ok(animKnock, 'C\'s character plays the knock gesture on A\'s screen');
  await A.screenshot({ path: SHOTS + '2_chat_emote_A.png' });
  await B.keyboard.press('l');
  ok(await until(A, () => window.__lastbet.session.state.players.some((p) => p.username.startsWith('Tab') && p.lean)), 'B leans in, A sees the pose');
  // chat spam is rate-limited by the authority
  await A.evaluate(() => { for (let i = 0; i < 12; i++) window.__lastbet.session.chat('spam ' + i); });
  await sleep(800);
  sb = await st(B);
  ok(sb.chat.filter((m) => /^spam/.test(m.text)).length <= 2, 'chat flood is throttled by the authority');

  console.log('\n[4] security: clients cannot forge');
  // C pretends to be the host and broadcasts a fake state giving itself money
  await C.evaluate(() => {
    const s = window.__lastbet.session.state;
    const fake = JSON.parse(JSON.stringify(s));
    fake.players.forEach((p) => { p.balance = 999999; });
    window.Arka.send('lb:sync', { s: fake, ev: [] });
  });
  // C tries to act as B with B's id
  const bId = (await st(B)).meId;
  await C.evaluate((id) => window.Arka.send('lb:act', { key: id, action: { type: 'stand' } }), bId);
  await sleep(700);
  sa = await st(A); sb = await st(B);
  ok(sa.players.every((p) => p.balance < 999999) && sb.players.every((p) => p.balance < 999999), 'forged state from a non-host is ignored');
  ok(meOf(sb).seat === 3, 'C cannot act on B\'s behalf');

  console.log('\n[5] ready up → automatic start');
  for (const p of [A, B, C]) await p.evaluate(() => window.__lastbet.session.setReady(true));
  ok(await until(A, () => ['countdown', 'intro', 'playing'].includes(window.__lastbet.session.state.phase), null, 6000), 'everyone ready → countdown starts by itself');
  ok(await until(B, () => ['intro', 'playing'].includes(window.__lastbet.session.state.phase), null, 9000), 'night begins on B');
  const cRound = await until(C, () => window.__lastbet.session.state.phase === 'playing' && window.__lastbet.session.state.round >= 1, null, 45000); // three rendering tabs on one CPU make the intro slow
  if (!cRound) for (const [n, P] of [['A', A], ['C', C]]) console.log('   ', n, JSON.stringify(await P.evaluate(() => { const s = window.__lastbet.session.state; return { phase: s.phase, round: s.round, t: s.phaseT ?? s.timer ?? null }; })));
  ok(cRound, 'C reaches round 1');
  await until(A, () => window.__lastbet.session.state.players.every((p) => p.card), null, 15000);
  sa = await st(A); sb = await st(B); sc = await st(C);
  const balSig = (s) => s.players.map((p) => p.username + '=' + p.balance).sort().join(',');
  ok(balSig(sa) === balSig(sb) && balSig(sb) === balSig(sc), 'balances identical everywhere: ' + balSig(sa));
  ok(sa.pot === sb.pot && sb.pot === sc.pot, 'pot identical: ' + sa.pot);
  const hiddenOk = [sa, sb, sc].every((s) => s.players.every((p) => !p.card || p.revealed || p.id === s.meId ? true : p.card.hidden === true));
  ok(hiddenOk, 'nobody can see an unrevealed card but their own');
  const ownOk = [sb, sc].every((s) => { const m = meOf(s); return m.card && !m.card.hidden && m.card.rank; });
  ok(ownOk, 'each guest received their own card privately');
  await B.screenshot({ path: SHOTS + '3_playing_B.png' });
  // B peeks through the HUD (the card in hand bends its corner up); A and C
  // see that B looked, never what
  await until(B, () => !!document.querySelector('#hud-actions .btn.primary'), null, 8000);
  const peekLabel = await B.evaluate(() => (document.querySelector('#hud-actions .btn.primary') || {}).textContent || '');
  ok(/PEEK/.test(peekLabel), 'first prompt is to peek: ' + peekLabel.trim());
  await B.keyboard.press('Space');
  const bMe = (await st(B)).meId;
  ok(await until(A, (id) => window.__lastbet.session.state.players.find((p) => p.id === id).peeked, bMe, 6000), 'the peek reaches the host');
  ok(await until(C, (id) => { const p = window.__lastbet.session.state.players.find((x) => x.id === id); return p.peeked && p.card && p.card.hidden; }, bMe, 6000), 'others see B looked, not what');
  ok(await until(B, () => window.__lastbet.room.hand.cards.some((c) => c.peek || c.peeked || c.peekQueued), null, 3000), 'B\'s hand plays the corner lift');
  ok(await until(B, () => /FLIP/.test((document.querySelector('#hud-actions .btn.primary') || {}).textContent || ''), null, 12000), 'then the prompt is to flip');
  await B.screenshot({ path: SHOTS + '3b_peeked_B.png' });
  // reveal everything; wait for a payout
  await B.keyboard.press('Space');
  ok(await until(B, () => !window.__lastbet.room.hand.cards.length, null, 4000), 'B\'s card leaves the hand for the felt');
  for (const p of [A, C]) await p.evaluate(() => window.__lastbet.session.reveal());
  ok(await until(B, () => window.__lastbet.session.state.players.some((p) => p.balance > 900), null, 25000), 'a payout lands');
  await sleep(600);
  sa = await st(A); sb = await st(B); sc = await st(C);
  ok(balSig(sa) === balSig(sb) && balSig(sb) === balSig(sc), 'after payouts balances still agree: ' + balSig(sb));

  console.log('\n[6] host leaves → another tab takes over, chairs kept');
  const preSeats = seatsSig(sb);
  await A.close();
  ok(await until(B, () => { const s = window.__lastbet.session.state; return s && s.phase === 'lobby' && s.hostId !== null; }, null, 15000), 'table survives the host leaving (back in the lobby)');
  await sleep(1500);
  sb = await st(B); sc = await st(C);
  const hostIsBorC = [sb.meId, sc.meId].includes(sb.hostId);
  ok(hostIsBorC && sb.hostId === sc.hostId, 'B and C agree on the new host');
  const bc = (s) => s.players.filter((p) => p.username !== sa.players.find((x) => x.id === sa.meId).username).map((p) => `${p.username}:${p.seat}`).sort().join('|');
  ok(preSeats.includes(bc(sb).split('|')[0]) && bc(sb) === bc(sc), 'B and C kept their chairs: ' + bc(sb));

  console.log('\n[7] reload reconnects to the same chair');
  const cSeat = meOf(sc).seat;
  await C.reload();
  await C.waitForFunction(() => window.__lastbet && window.__lastbet.ready, null, { timeout: 180000 });
  await C.keyboard.press('Space');
  ok(await until(C, () => window.__lastbet.app.mode === 'table' && window.__lastbet.session.state && !window.__lastbet.app.transitioning, null, 20000), 'C walks straight back to the table after reload');
  sc = await st(C);
  ok(meOf(sc) && meOf(sc).seat === cSeat, `C still has chair ${cSeat + 1}`);
  await sleep(1200);
  sb = await st(B);
  ok(sb.players.filter((p) => p.seat === cSeat).length === 1 && sb.players.find((p) => p.seat === cSeat).connected, 'B sees C back and connected (no duplicate)');

  console.log('\n[8] host tools on a private table');
  const hostPage = sb.hostId === sb.meId ? B : C;
  const guestPage = hostPage === B ? C : B;
  await hostPage.click('#lobby-info .btn.tiny:has-text("HOST TOOLS")');
  await hostPage.waitForSelector('.host-tools');
  ok(true, 'host sees HOST TOOLS');
  ok(!(await guestPage.$('.host-tools')) && !(await guestPage.$('#lobby-info .btn.tiny:has-text("HOST TOOLS")')), 'guest has no host tools');
  await hostPage.click('.host-tools .btn:has-text("+ HOUSE")');
  ok(await until(guestPage, () => window.__lastbet.session.state.players.some((p) => p.isBot)), 'host seats a house player; guest sees it labelled');
  const tag = await guestPage.textContent('#plates');
  ok(/HOUSE/.test(tag), 'house player is clearly tagged HOUSE');
  await hostPage.screenshot({ path: SHOTS + '4_host_tools.png' });
  await hostPage.click('.host-tools .btn:has-text("− HOUSE")');
  ok(await until(guestPage, () => !window.__lastbet.session.state.players.some((p) => p.isBot)), 'host removes the house player');
  // guest forging a host action is refused
  await guestPage.evaluate(() => window.__lastbet.session.setSeats(2));
  await sleep(600);
  ok((await st(hostPage)).seats === 6, 'a guest cannot change the chairs');

  console.log('\n[9] leave');
  const guestId = (await st(guestPage)).meId;
  await guestPage.click('#hud-menu');
  await guestPage.click('[data-pause="leave"]');
  ok(await until(hostPage, (id) => !window.__lastbet.session.state.players.some((p) => p.id === id), guestId, 8000), 'the leaver is gone from the host\'s table at once');
  ok(await until(hostPage, () => window.__lastbet.session.state.players.length === 1, null, 20000), 'the closed host tab\'s grace runs out and it is cleared too');
  ok(await until(guestPage, () => window.__lastbet.app.mode === 'menu'), 'leaver is back at the menu');

  console.log('\n[10] #public: matchmaking rules');
  const ctx2 = await browser.newContext();
  ctx2.setDefaultTimeout(120000);
  await route(ctx2);
  const P = await open(ctx2, 'P', '#public');
  await sleep(1500);
  const Q = await open(ctx2, 'Q', '#public');
  await play(P); await play(Q);
  await until(P, () => window.__lastbet.session.state.players.length === 2);
  const sp = await st(P);
  ok(sp.isPrivate === false && sp.allowBots === false, 'public table: no house players allowed');
  ok(/PUBLIC/.test(await P.textContent('#hud-table')), 'labelled PUBLIC');
  ok(!(await P.$('#lobby-info .btn.tiny:has-text("HOST TOOLS")')), 'no host tools at a public table');
  await P.evaluate(() => window.__lastbet.session.addBot());
  await sleep(500);
  ok(!(await st(Q)).players.some((p) => p.isBot), 'add_bot refused on public');
  await P.evaluate(() => window.__lastbet.session.sit(0)); await Q.evaluate(() => window.__lastbet.session.sit(4));
  await until(Q, () => window.__lastbet.session.state.players.every((p) => p.seat != null));
  await P.evaluate(() => window.__lastbet.session.setReady(true)); await Q.evaluate(() => window.__lastbet.session.setReady(true));
  ok(await until(Q, () => ['countdown', 'intro', 'playing'].includes(window.__lastbet.session.state.phase), null, 6000), 'public table starts automatically when all ready');
  await Q.screenshot({ path: SHOTS + '5_public_Q.png' });

  const errs = [...errorsOf.values()].flat();
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 5).join(' | ') : ''));
  console.log(`\n${passes} passed, ${failures} failed`);
  await browser.close();
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
