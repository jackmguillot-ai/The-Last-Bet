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
async function play(page, game = 'holdem') {
  await page.click('.menu-item[data-action="play"]');
  // PLAY asks which game: the host's choice sets the table's
  await page.click('.game-card.g-' + game);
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
  await shot(B, '0_menu_B.png');
  await B.click('.menu-item[data-action="private"]');
  await sleep(400);
  ok(/TEST MODE|THIS ROOM/.test(await B.textContent('#panel-body')), 'private panel explains Arka rooms');
  await shot(B, '0_private_B.png');
  await B.click('.menu-item[data-action="character"]');
  await sleep(300);
  ok(await B.isDisabled('#panel-body input[type=text]') && /FROM ARKA/.test(await B.textContent('#panel-body')), 'username locked to the Arka name');
  await shot(B, '0_character_B.png');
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
  // software GL can stall a tab mid-click; a second click on a chair you
  // already hold does nothing, so it is safe to repeat
  if (!(await until(C, () => window.__lastbet.session.state.players.some((p) => p.seat === 3), null, 8000))) {
    // (it may have landed and only be slow to show: click again only if the
    // open chair is still there to click)
    const still = await B.$('.plate.take[data-seat="3"]');
    console.log(still ? '    (B\'s first click did not land; clicking again)' : '    (B\'s click landed; the table is slow to show it)');
    if (still) await still.click().catch(() => {});
    await until(C, () => window.__lastbet.session.state.players.some((p) => p.seat === 3), null, 60000);
  }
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
  await shot(A, '1_lobby_A.png');
  await shot(B, '1_lobby_B.png');

  console.log('\n[3] chat, lean');
  // a slow tab can miss a short-lived bubble between two polls: count them
  await A.evaluate(() => { const H = window.__lastbet.hud; const o = H.showSpeech.bind(H); window.__speech = []; H.showSpeech = (m) => { const r = o(m); if ([...document.querySelectorAll('.bubble.speech')].some((b) => b.textContent === m.text)) window.__speech.push(m.text); return r; }; });
  await B.click('#chat-input');
  await B.keyboard.type('evening, all');
  await B.keyboard.press('Enter');
  ok(await until(A, () => /evening, all/.test(document.querySelector('#chat-log').textContent)), 'A sees B\'s chat');
  ok(await until(C, () => /evening, all/.test(document.querySelector('#chat-log').textContent)), 'C sees B\'s chat');
  ok(await until(A, () => window.__speech.some((t) => /evening/.test(t))), 'speech bubble over B on A\'s screen');
  await C.keyboard.press('Escape'); await C.keyboard.press('Escape');
  ok(await C.evaluate(() => !document.querySelector('#emote-bar, .emote-btn')), 'no emote buttons by the chat');
  // the game's own keys (L lean, digits, C, Space) type into the chat, not the table
  await C.keyboard.press('Enter');
  ok(await until(C, () => document.activeElement && document.activeElement.id === 'chat-input', null, 3000), 'ENTER opens the chat');
  await C.keyboard.type('lc 12 lol');
  await C.keyboard.press('Enter');
  ok(await until(A, () => /lc 12 lol/.test(document.querySelector('#chat-log').textContent)), 'A sees C\'s chat, typed with game keys in it');
  ok(await C.evaluate(() => !window.__lastbet.session.me.lean && document.activeElement.id !== 'chat-input'), 'typing never leaned C in; ENTER closed the chat');
  await shot(A, '2_chat_A.png');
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
  ok(await until(A, () => ['countdown', 'intro', 'playing'].includes(window.__lastbet.session.state.phase), null, 15000), 'everyone ready → countdown starts by itself');
  ok(await until(B, () => ['intro', 'playing'].includes(window.__lastbet.session.state.phase), null, 30000), 'night begins on B');
  const handOn = () => { const s = window.__lastbet.session.state; return s.phase === 'playing' && s.poker && s.poker.handNo >= 1 && s.poker.seats.length === 3; };
  const cRound = await until(C, handOn, null, 60000); // three rendering tabs on one CPU make the intro slow
  if (!cRound) for (const [n, P] of [['A', A], ['C', C]]) console.log('   ', n, JSON.stringify(await P.evaluate(() => { const s = window.__lastbet.session.state; return { phase: s.phase, round: s.round, poker: s.poker && { hand: s.poker.handNo, turn: s.poker.turn } }; })));
  ok(cRound, 'C sees hand 1 of hold\'em dealt');
  const ownCards = () => { const L = window.__lastbet, s = L.session.state; const m = s.players.find((p) => p.id === L.session.meId); return !!(m && m.cards && m.cards.length === 2 && !m.cards[0].hidden && s.poker.turn); };
  for (const P of [A, B, C]) await until(P, ownCards, null, 30000);
  sa = await st(A); sb = await st(B); sc = await st(C);
  const balSig = (s) => s.players.map((p) => p.username + '=' + p.balance).sort().join(',');
  ok(balSig(sa) === balSig(sb) && balSig(sb) === balSig(sc), 'balances identical everywhere (blinds posted): ' + balSig(sa));
  ok(sa.pot === sb.pot && sb.pot === sc.pot && sa.pot === sa.poker.sb + sa.poker.bb, 'pot identical, the two blinds: ' + sa.pot);
  const hiddenOk = [sa, sb, sc].every((s) => s.poker.seats.every((x) => x.playerId === s.meId ? x.cards.every((c) => !c.hidden) : x.cards.every((c) => c.hidden === true && !c.rank))
    && s.players.every((p) => p.id === s.meId || !p.cards || p.cards.every((c) => c.hidden && !c.rank)));
  ok(hiddenOk, 'everyone sees their own two cards and only card backs for the others');
  const key = (c) => c.rank + c.suit;
  const holes = [sa, sb, sc].map((s) => meOf(s).cards.map(key)).flat();
  ok(new Set(holes).size === 6, 'six different hole cards across the three tabs');
  const sameTurn = sa.poker.turn.playerId === sb.poker.turn.playerId && sb.poker.turn.playerId === sc.poker.turn.playerId;
  ok(sameTurn, 'every tab agrees whose turn it is');
  // the table chart (top left): everyone in chair order, money, cards; the
  // box round the name of whoever is on the clock flashes, on every tab
  const charts = [];
  for (const P of [A, B, C]) {
    await until(P, (tid) => { const r = document.querySelector('.tc-row.turn'); return !!r && r.dataset.player === tid; }, sa.poker.turn.playerId, 8000);
    charts.push(await P.evaluate(() => {
      const L = window.__lastbet, s = L.session.state;
      const rows = [...document.querySelectorAll('#table-chart .tc-row')];
      const turn = document.querySelector('.tc-row.turn .tc-name');
      return {
        seats: rows.map((r) => Number(r.dataset.seat)),
        names: rows.map((r) => r.querySelector('.tc-nm').textContent),
        moneyOk: rows.every((r) => { const p = s.players.find((x) => x.id === r.dataset.player); return r.querySelector('.tc-money').textContent === '$' + p.balance.toLocaleString('en-US'); }),
        othersBacks: rows.filter((r) => r.dataset.player !== L.session.meId).every((r) => r.querySelectorAll('.card-tag.back').length === 2),
        turnId: document.querySelector('.tc-row.turn') && document.querySelector('.tc-row.turn').dataset.player,
        flashing: !!turn && getComputedStyle(turn).animationName === 'tc-flash',
        tags: [...document.querySelectorAll('#plates .plate.name')].map((e) => e.textContent),
        tagsPlain: [...document.querySelectorAll('#plates .plate.name')].every((e) => e.children.length === 0 && s.players.some((p) => p.username === e.textContent)),
      };
    }));
  }
  ok(charts.every((c) => c.seats.length === 3 && c.seats.every((x, i) => i === 0 || x > c.seats[i - 1])), 'the chart lists the three players in chair order: ' + charts[0].names.join(', '));
  ok(charts.every((c) => c.moneyOk), 'the chart shows each player\'s money');
  ok(charts.every((c) => c.othersBacks), 'the chart shows card backs for everyone else\'s hole cards');
  ok(charts.every((c) => c.turnId === sa.poker.turn.playerId && c.flashing), 'the name on the clock flashes in the chart on every tab');
  ok(charts.every((c) => c.tagsPlain), 'name tags over heads are just the names: ' + charts[1].tags.join(', '));
  // hovering a name in the chart shows who they are (what clicking a plate used to)
  await B.hover('#table-chart .tc-name >> nth=0');
  ok(await until(B, () => !document.querySelector('#profile-card').classList.contains('hidden') && /Balance/i.test(document.querySelector('#profile-card').textContent), null, 6000), 'hovering a name on the chart shows their profile');
  await B.mouse.move(640, 420);
  ok(await until(B, () => document.querySelector('#profile-card').classList.contains('hidden'), null, 6000), 'moving away hides it again');
  // your cards stay off your plate until you have looked at them
  ok(/\d/.test(await B.textContent('#poker-bar')) && !(await B.$('#my-plate .my-cards .card-tag')) && /LOOK AT YOUR CARDS/.test(await B.textContent('#my-plate')), 'B sees the pot bar; its plate hides its cards until it peeks');
  // B looks (checked once the hand is played: the turn clock is running)
  await B.evaluate(() => window.__lastbet.session.peek(0));
  await shot(B, '3_playing_B.png');
  // play the hand out through the HUD: whoever is on the clock checks or
  // calls with [C]; someone who is not on the clock pressing it does nothing
  const pages = new Map([[sa.meId, A], [sb.meId, B], [sc.meId, C]]);
  // what each tab saw when the hand ended (three tabs on software GL are
  // slow; the table moves on 15 s later, so the checks read this record)
  for (const P of [A, B, C]) await P.evaluate(() => {
    const S = window.__lastbet.session;
    window.__handEnd = null; window.__nextReady = []; window.__evlog = [];
    S.on('event', (e) => {
      window.__evlog.push(e.type + (e.handNo != null ? '#' + e.handNo : ''));
      if (e.type === 'hand_end' && !window.__handEnd) setTimeout(() => { window.__handEnd = JSON.parse(JSON.stringify({ ...S.state, meId: S.meId })); }, 0);
      if (e.type === 'next_ready') window.__nextReady.push(e.playerId);
    });
  });
  const ended = (P) => P.evaluate(() => window.__handEnd);
  let moves = 0, outOfTurnTried = false, barsOk = true;
  // play until the hand ends: a time limit, not a poll count (the dealer's
  // pauses between streets are long on software GL and would use up polls)
  for (const stop = Date.now() + 300000; Date.now() < stop;) {
    const s = await st(B);
    if ((s.poker && (s.poker.next || s.poker.result)) || await B.evaluate(() => !!window.__handEnd)) break;
    const t = s.poker && s.poker.turn;
    if (!t) { await sleep(400); continue; }
    const P = pages.get(t.playerId);
    if (!(await until(P, (tid) => !!document.querySelector('#hud-actions .poker-act') && window.__lastbet.session.state.poker.turn && window.__lastbet.session.state.poker.turn.turnId === tid, t.turnId, 8000))) {
      if (!t._logged) {
        t._logged = true;
        console.log(`    (no action bar on ${P._name} for turn ${t.turnId} (${s.poker.street}) within 8 s):`, await P.evaluate((tid) => {
          const L = window.__lastbet, k = L.session.state.poker, h = L.hud;
          return JSON.stringify({ bar: document.querySelector('#hud-actions').innerText.replace(/\s+/g, ' ').slice(0, 120), turn: k.turn && { id: k.turn.turnId, mine: k.turn.playerId === L.session.meId }, want: tid, sent: h._sentTurn, awaiting: h.awaiting, key: (h._actionsKey || '').slice(0, 160) });
        }, t.turnId));
      }
      await sleep(300); continue;
    }
    for (const [id, Q] of pages) if (id !== t.playerId && await Q.$('#hud-actions .poker-act')) barsOk = false;
    if (!outOfTurnTried) {
      outOfTurnTried = true;
      const other = [...pages].find(([id]) => id !== t.playerId)[1];
      const before = (await st(B)).poker;
      await other.evaluate((tid) => window.__lastbet.session.poker('call', undefined, tid), t.turnId);
      await sleep(700);
      const after = (await st(B)).poker;
      ok(after.turn && after.turn.turnId === before.turn.turnId && after.pot === before.pot, 'an out-of-turn call is refused');
    }
    await P.keyboard.press('c');
    moves++;
    await until(B, (tid) => { const k = window.__lastbet.session.state.poker; return !k.turn || k.turn.turnId !== tid; }, t.turnId, 8000);
  }
  ok(barsOk, 'only the player on the clock gets the action bar');
  ok(moves >= 3, `the hand was played through the HUD (${moves} moves)`);
  const resulted = await until(B, () => !!window.__handEnd, null, 60000);
  ok(resulted, 'the hand reaches a result');
  if (!resulted) {
    for (const [n, P] of [['A', A], ['B', B], ['C', C]]) console.log(`    ${n} events:`, await P.evaluate(() => window.__evlog.slice(-40).join(' ')));
    console.log('    B poker now:', await B.evaluate(() => { const k = window.__lastbet.session.state.poker; return JSON.stringify({ hand: k.handNo, street: k.street, next: k.next, result: !!k.result, turn: k.turn && k.turn.playerId }); }));
  }
  ok(await until(B, () => !!document.querySelector('#my-plate .my-cards .card-tag') || window.__lastbet.session.state.poker.handNo > 1, null, 5000) && (await B.evaluate(() => window.__lastbet.session.me.peeked || window.__lastbet.session.state.poker.handNo > 1)), 'after peeking, B\'s own cards show on its plate');
  ok(await until(B, () => !document.querySelector('#hand-result').classList.contains('hidden') || window.__lastbet.session.state.poker.handNo > 1, null, 5000), 'B sees who took the pot');
  // ready for the next hand (the table waits 15 s at most)
  if (await until(B, () => /DEAL ME IN/.test(document.querySelector('#hud-actions').innerText), null, 5000)) {
    await B.keyboard.press('Space');
    ok(await until(A, (id) => window.__nextReady.includes(id), bId, 8000), 'B\'s DEAL ME IN reaches the host');
  } else console.log('    (the 15 s between hands ran out before B\'s tab could show DEAL ME IN: not checked)');
  for (const P of [A, B, C]) await until(P, () => !!window.__handEnd, null, 20000);
  sa = await ended(A); sb = await ended(B); sc = await ended(C);
  if (!sa || !sb || !sc) throw new Error('a tab never recorded the end of the hand: ' + [sa, sb, sc].map((x) => !!x).join(','));
  ok(sb.poker.board.length === 5, 'all five community cards were dealt: ' + sb.poker.board.map(key).join(' '));
  ok(new Set([...holes, ...sb.poker.board.map(key)]).size === 11, 'no card appears twice');
  ok(balSig(sa) === balSig(sb) && balSig(sb) === balSig(sc), 'after the payout balances still agree: ' + balSig(sb));
  ok(sb.players.reduce((m, p) => m + p.balance, 0) === 3000, 'no chip made or lost');
  const shownOk = [sa, sb, sc].every((s) => s.poker.seats.every((x) => x.shown ? x.cards.every((c) => c.rank) : x.playerId === s.meId || x.cards.every((c) => c.hidden)));
  ok(shownOk, 'at the showdown the shown hands are face up for everyone');
  await shot(B, '3b_result_B.png');

  console.log('\n[6] host leaves → another tab takes over, chairs kept');
  const preSeats = seatsSig(sb);
  await A.close();
  ok(await until(B, () => { const s = window.__lastbet.session.state; return s && s.phase === 'lobby' && s.hostId !== null; }, null, 45000), 'table survives the host leaving (back in the lobby)');
  await sleep(1500);
  sb = await st(B); sc = await st(C);
  const hostIsBorC = [sb.meId, sc.meId].includes(sb.hostId);
  ok(hostIsBorC && sb.hostId === sc.hostId, 'B and C agree on the new host');
  const bc = (s) => s.players.filter((p) => p.username !== sa.players.find((x) => x.id === sa.meId).username).map((p) => `${p.username}:${p.seat}`).sort().join('|');
  ok(preSeats.includes(bc(sb).split('|')[0]) && bc(sb) === bc(sc), 'B and C kept their chairs: ' + bc(sb));

  console.log('\n[7] reload reconnects to the same chair');
  const cSeat = meOf(sc).seat;
  const tReload = Date.now();
  await C.reload();
  await C.waitForFunction(() => window.__lastbet && window.__lastbet.ready, null, { timeout: 180000 });
  await C.keyboard.press('Space');
  const tBack = Date.now();
  const back = await until(C, () => window.__lastbet.app.mode === 'table' && window.__lastbet.session.state && !window.__lastbet.app.transitioning, null, 90000);
  if (!back) console.log('   ', JSON.stringify(await C.evaluate(() => ({ mode: window.__lastbet.app.mode, tr: window.__lastbet.app.transitioning, has: !!window.__lastbet.session.state, rejoin: sessionStorage.length }))));
  ok(back, `C walks straight back to the table after reload (${((Date.now() - tBack) / 1000).toFixed(0)} s)`);
  sc = await st(C);
  const away = (Date.now() - tReload) / 1000;
  if (away > 44 && !(meOf(sc) && meOf(sc).seat === cSeat)) console.log(`    (C's reload took ${away.toFixed(0)} s, past the table's 45 s grace, so the chair was let go as designed: not checked)`);
  else ok(meOf(sc) && meOf(sc).seat === cSeat, `C still has chair ${cSeat + 1} (back after ${away.toFixed(0)} s)`);
  await sleep(1200);
  sb = await st(B);
  if (away <= 44) ok(sb.players.filter((p) => p.seat === cSeat).length === 1 && sb.players.find((p) => p.seat === cSeat).connected, 'B sees C back and connected (no duplicate)');
  ok(sb.players.filter((p) => p.username === meOf(sc).username).length === 1, 'C is at the table once (no duplicate)');

  console.log('\n[8] host tools on a private table');
  const hostPage = sb.hostId === sb.meId ? B : C;
  const guestPage = hostPage === B ? C : B;
  await hostPage.click('#lobby-info .btn.tiny:has-text("HOST TOOLS")');
  await hostPage.waitForSelector('.host-tools');
  ok(true, 'host sees HOST TOOLS');
  ok(!(await guestPage.$('.host-tools')) && !(await guestPage.$('#lobby-info .btn.tiny:has-text("HOST TOOLS")')), 'guest has no host tools');
  await hostPage.click('.host-tools .btn:has-text("+ HOUSE")');
  ok(await until(guestPage, () => window.__lastbet.session.state.players.some((p) => p.isBot)), 'host seats a house player; guest sees it labelled');
  ok(await until(guestPage, () => /HOUSE/.test(document.querySelector('#table-chart').textContent), null, 8000), 'house player is clearly tagged HOUSE on the table chart');
  await shot(hostPage, '4_host_tools.png');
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
  ok(await until(Q, () => ['countdown', 'intro', 'playing'].includes(window.__lastbet.session.state.phase), null, 15000), 'public table starts automatically when all ready');
  // the dealer's directions: both must vote to skip (2 at the table need 2)
  ok(await until(P, () => { const s = window.__lastbet.session.state; return s.phase === 'intro' && s.skip; }, null, 60000), 'the directions begin');
  const skipText = (pg) => pg.evaluate(() => { const b = document.querySelector('#hud-actions .btn.skip-vote'); return b ? b.textContent : null; });
  ok(await until(P, () => !!document.querySelector('#hud-actions .btn.skip-vote'), null, 15000) && (await skipText(P)) === 'SKIP 0/2', 'skip button reads SKIP 0/2: ' + (await skipText(P)));
  await P.evaluate(() => document.querySelector('#hud-actions .btn.skip-vote').click());
  ok(await until(Q, () => { const b = document.querySelector('#hud-actions .btn.skip-vote'); return b && b.textContent === 'SKIP 1/2'; }, null, 15000), 'the other player sees SKIP 1/2: ' + (await skipText(Q)));
  ok((await st(Q)).phase === 'intro', 'one of two is not a majority');
  await Q.evaluate(() => document.querySelector('#hud-actions .btn.skip-vote').click());
  ok(await until(P, () => window.__lastbet.session.state.phase === 'playing', null, 20000), 'both voted: the directions are skipped and play begins');
  await shot(Q, '5_public_Q.png');

  const errs = [...errorsOf.values()].flat();
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 5).join(' | ') : ''));
  console.log(`\n${passes} passed, ${failures} failed`);
  await browser.close();
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
