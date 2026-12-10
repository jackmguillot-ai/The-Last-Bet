// Multi-tab test of THE CHAMBER over the real Arka kit in its local test
// mode: every tab runs the real game, the first tab is the authority.
//   node tests/chamber.e2e.cjs
// Four players sit down (one brings money in with the HUD's control); the
// directions are skipped; then a whole night: sealed bids with the HUD, the
// reveal, the holder aiming and pulling the trigger, every bribe (PEEK,
// WHISPER, RESPIN, POCKET, VETO, SECOND CHAMBER), empty clicks, hits and
// revivals, a death, someone walking out mid-night, someone joining mid-night
// to watch, THE LAST BET and the survivor paid. At every pull every tab must
// agree, and no tab may ever hold another's secrets.
// Needs Playwright with Chromium. The kit is fetched from arkagames.fun unless
// ARKA_SDK points at a local copy.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const SDK = process.env.ARKA_SDK || null;
const SHOTS = path.join(process.env.SHOTS_DIR || require('os').tmpdir(), 'lastbet_chamber_');
const ORIGIN = 'http://lastbet.test';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json' };

let failures = 0, passes = 0;
const ok = (cond, msg) => { if (cond) { passes++; console.log('  ✓ ' + msg); } else { failures++; console.log('  ✗ ' + msg); } return !!cond; };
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
async function open(ctx, name) {
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 960, height: 540 });
  errorsOf.set(page, []);
  page.on('pageerror', (e) => { errorsOf.get(page).push(name + ': ' + e.message); console.log(`  ! ${name} page error: ${e.message}`, (e.stack || '').split('\n').slice(1, 4).join(' | ')); });
  page.on('console', (m) => { if (m.type() === 'error' && !/ws|WebSocket|ERR_FAILED|404/.test(m.text())) errorsOf.get(page).push(name + ' console: ' + m.text()); });
  page._name = name;
  // Many tabs drawing 3D on one software-GL CPU are too slow for the clocks:
  // draw only for screenshots; state, HUD and animation still run.
  await page.addInitScript(() => {
    const iv = setInterval(() => {
      const L = window.__lastbet;
      if (!L || !L.ready || !L.room || L.room.building !== 0 || !L.renderer) return;
      clearInterval(iv);
      const R = L.renderer; R._render = R.render; R.render = () => { if (window.__draw) R._render(); };
      // every event this tab hears, for the checks below
      window.__ev = [];
      L.session.on('event', (e) => { window.__ev.push(e.type === 'chamber_final' || e.type === 'chamber_cascade' || e.type === 'eliminated' || e.type === 'chamber_bribe' || e.type === 'chamber_shot' || e.type === 'chamber_revive' ? e : { type: e.type }); });
    }, 250);
  });
  await page.goto(ORIGIN + '/index.html');
  await page.waitForFunction(() => window.__lastbet && window.__lastbet.ready, null, { timeout: 180000 });
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__lastbet.app.mode === 'menu' && window.__lastbet.network.transport, null, { timeout: 60000 });
  await page.waitForFunction(() => window.__lastbet.room.building === 0 && window.__ev, null, { timeout: 600000 });
  await sleep(1000);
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
  try {
    await page.waitForFunction(([src, a]) => { try { return (0, eval)('(' + src + ')')(a); } catch { return false; } }, [fn.toString(), arg], { timeout, polling: 100 });
    return true;
  } catch { return false; }
}
const clk = (page, sel, text) => page.evaluate(([sel, text]) => {
  const b = [...document.querySelectorAll(sel)].find((x) => !x.disabled && (!text || x.textContent.includes(text)));
  if (b) { b.click(); return true; }
  return false;
}, [sel, text]);
const ch = (page) => page.evaluate(() => { const s = window.__lastbet.session.state; return s && s.chamber ? JSON.parse(JSON.stringify(s.chamber)) : null; });
async function leave(page) {
  await page.click('#hud-menu');
  await page.click('[data-pause="leave"]');
  await page.waitForFunction(() => window.__lastbet.app.mode === 'menu' && !window.__lastbet.app.transitioning, null, { timeout: 60000 });
}
const atTable = (page) => page.waitForFunction(() => window.__lastbet.session.state && window.__lastbet.app.mode === 'table' && !window.__lastbet.app.transitioning, null, { timeout: 90000 });
async function joinFromLobbies(page) {
  await page.click('.menu-item[data-action="lobbies"]');
  await page.waitForSelector('#panel-body .lobby-card [data-join]:not([disabled])', { timeout: 60000 });
  const id = await page.evaluate(() => (window.__lastbet.network.lobbies.find((l) => l.game === 'chamber') || {}).id);
  await page.click(`[data-join="${id}"]`);
  await atTable(page);
}
// what every tab must agree on at a moment of the night
const shared = (c, s) => JSON.stringify({
  pull: c.pullNo, phase: c.phase, final: c.final, holder: c.holder, exposed: c.exposed, target: c.target,
  counts: c.counts, spent: c.spent, reveal: c.reveal, pot: s.pot,
  seats: c.seats.map((x) => [x.playerId, x.lives, x.damage, x.allow, x.own]),
});
const snapOf = (page) => page.evaluate(() => {
  const s = window.__lastbet.session.state, c = s && s.chamber;
  if (!c) return null;
  return JSON.stringify({
    pull: c.pullNo, phase: c.phase, final: c.final, holder: c.holder, exposed: c.exposed, target: c.target,
    counts: c.counts, spent: c.spent, reveal: c.reveal, pot: s.pot,
    seats: c.seats.map((x) => [x.playerId, x.lives, x.damage, x.allow, x.own]),
  });
});
void shared;

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await browser.newContext();
  ctx.setDefaultTimeout(120000);
  await route(ctx);

  // ------------------------------------------------------------ sitting down
  console.log('\n[1] four players at a CHAMBER table; one brings money in');
  const A = await open(ctx, 'A');
  await sleep(1200);
  const B = await open(ctx, 'B');
  const C = await open(ctx, 'C');
  const E = await open(ctx, 'E');
  // D waits in the menu, to walk in mid-night
  const D = await open(ctx, 'D');
  // the PLAY card shows the allowance
  await A.click('.menu-item[data-action="play"]');
  const card = await A.textContent('.game-card.g-chamber');
  ok(/THE CHAMBER/.test(card) && /\$2,000/.test(card), 'the PLAY card for THE CHAMBER shows the allowance: ' + card.replace(/\s+/g, ' ').trim());
  await A.click('.game-card.g-chamber');
  await atTable(A);
  await B.click('.menu-item[data-action="lobbies"]');
  await B.waitForSelector('#panel-body .lobby-head.g-chamber');
  const head = await B.textContent('#panel-body .lobby-head.g-chamber');
  ok(/THE CHAMBER/.test(head) && /\$2,000/.test(head), 'LOBBIES has a CHAMBER group with the allowance: ' + head.trim());
  await B.click('#panel [data-close]');
  for (const p of [B, C, E]) await joinFromLobbies(p);
  ok(await until(A, () => window.__lastbet.session.state.players.length === 4, null, 30000), 'all four at one table');
  const seats = [[A, 0], [B, 2], [C, 3], [E, 5]];
  for (const [p, s] of seats) await p.evaluate((s) => window.__lastbet.session.sit(s), s);
  ok(await until(A, () => window.__lastbet.session.state.players.every((p) => p.seat != null), null, 20000), 'everyone seated');
  // B brings $500 of their own with the control beside READY
  ok(await until(B, () => !!document.querySelector('#hud-actions .ch-bring'), null, 10000), 'the bring-in control shows before readying');
  await clk(B, '#hud-actions .ch-bring button', '+');
  ok(await until(A, (id) => window.__lastbet.session.state.players.find((p) => p.id === id).bringIn === 500, await B.evaluate(() => window.__lastbet.session.meId), 10000), 'B brings $500 (seen by the host)');
  // a forged bring-in: not $500 steps, and more than B carries
  await B.evaluate(() => { const S = window.__lastbet.session; S.bring(333); S.bring(1e9); });
  await sleep(800);
  ok((await st(A)).players.find((p) => p.seat === 2).bringIn === 500, 'forged bring-ins are refused');
  await shot(B, 'lobby_bring_B.png');
  const ids = {};
  for (const [p, s] of seats) ids[p._name] = await p.evaluate(() => window.__lastbet.session.meId);
  const nameOf = Object.fromEntries(Object.entries(ids).map(([k, v]) => [v, k]));
  for (const [p] of seats) await p.evaluate(() => window.__lastbet.session.setReady(true));
  ok(await until(A, () => window.__lastbet.session.state.phase === 'intro', null, 60000), 'the night begins: the directions');
  for (const [p] of seats) await until(p, () => !!document.querySelector('#hud-actions .btn.skip-vote'), null, 15000);
  for (const [p] of seats) await clk(p, '#hud-actions .btn.skip-vote');
  ok(await until(A, () => { const c = window.__lastbet.session.state.chamber; return c && c.phase === 'loading'; }, null, 60000), 'directions skipped by vote: the house loads the gun');
  const sb0 = await st(B);
  const bSeat = sb0.chamber.seats.find((x) => x.playerId === ids.B);
  ok(bSeat.allow === 2000 && bSeat.own === 500, `B starts with the $2,000 allowance and their $500 (${bSeat.allow} + ${bSeat.own})`);
  await shot(A, 'loading_A.png');

  // ------------------------------------------------------------ the pulls
  // one pull, as planned: who bids what (A with the HUD), which bribes,
  // whom the holder aims at
  let lastPull = 0;
  const players = { A, B, C, E };
  let alive = ['A', 'B', 'C', 'E'];
  const live = () => alive.map((k) => players[k]);
  const watchers = [];
  async function agree(label) {
    const pages = [...live(), ...watchers];
    // every tab at the same moment of the night
    const want = await snapOf(A);
    let same = true;
    for (const p of pages) if (!(await until(p, (w) => {
      const s = window.__lastbet.session.state, c = s && s.chamber;
      if (!c) return false;
      return JSON.stringify({ pull: c.pullNo, phase: c.phase, final: c.final, holder: c.holder, exposed: c.exposed, target: c.target, counts: c.counts, spent: c.spent, reveal: c.reveal, pot: s.pot, seats: c.seats.map((x) => [x.playerId, x.lives, x.damage, x.allow, x.own]) }) === w;
    }, want, 8000))) { same = false; console.log('    ' + p._name + ' differs:', await snapOf(p), '\n    A:', want); }
    return ok(same, `every tab agrees ${label}`);
  }
  // nobody holds another's secrets, nor the cylinder
  async function secrets() {
    for (const p of live()) {
      const s = await st(p);
      const txt = JSON.stringify(s);
      if (/"cyl"|"cylinder"|"intel"/.test(txt)) return ok(false, p._name + ' sees the cylinder or intel');
      const m = s.chamber && s.chamber.mine;
      if (m && m.whisper && m.whisper.length && p !== B) return ok(false, p._name + ' sees a whisper it did not buy');
    }
    return true;
  }

  async function pull(plan) {
    const ok1 = await until(A, (n) => { const c = window.__lastbet.session.state.chamber; return c && c.phase === 'bidding' && c.pullNo > n; }, lastPull, 180000);
    if (!ok1) { ok(false, 'a pull begins'); console.log('    A:', await snapOf(A)); return null; }
    const c0 = await ch(A);
    lastPull = c0.pullNo;
    console.log(`\n  · pull ${lastPull}${c0.final ? ' (THE LAST BET)' : ''}: ${plan.note || ''}`);
    for (const k of alive) await until(players[k], (n) => { const c = window.__lastbet.session.state.chamber; return c && c.phase === 'bidding' && c.pullNo === n; }, lastPull, 15000);
    // bid-window bribes first (a bid already down is held back from them)
    for (const [k, kind, tgt] of plan.bidBribes || []) {
      const p = players[k];
      if (kind === 'whisper') {
        await clk(p, '#hud-actions .bribe.b-whisper');
        await until(p, () => !!document.querySelector('#hud-actions .ch-names button'), null, 5000);
        const tName = await players[tgt].evaluate(() => window.__lastbet.session.me.username);
        ok(await clk(p, '#hud-actions .ch-names button', tName), `${k} buys a WHISPER about ${tgt} with the HUD`);
      } else ok(await clk(p, `#hud-actions .bribe.b-${kind}`), `${k} buys ${kind.toUpperCase()} with the HUD`);
      await sleep(400);
    }
    for (const k of alive) {
      const amt = plan.bids[k] || 0;
      if (k === 'A') {
        // A bids with the controls: +$100 / +$50 steps, then the cup goes down
        for (let n = 0; n < Math.floor(amt / 100); n++) { await clk(A, '#hud-actions button', '+$100'); await sleep(250); }
        if (amt % 100) { await clk(A, '#hud-actions [data-ch="+"]'); await sleep(250); }
        await sleep(400);
        await clk(A, '#hud-actions button', 'PUT YOUR CUP DOWN');
      } else await players[k].evaluate((a) => window.__lastbet.session.house('chamber', 'bid', { amount: a, seal: true }), amt);
    }
    if (plan.checkBids) await plan.checkBids();
    // the reveal, the gun turns, is lifted, and the aim opens
    const aimOpen = await until(A, (n) => { const c = window.__lastbet.session.state.chamber; return c.pullNo === n && c.phase === 'aim' && c.aiming; }, lastPull, 60000);
    if (!ok(aimOpen, 'the cups lift and the gun comes round to the holder')) { console.log('    A:', await snapOf(A)); return null; }
    const c1 = await ch(A);
    const holder = nameOf[c1.holder];
    ok(holder === plan.holder, `the highest bid takes the gun: ${holder}` + (plan.exposed ? `; ${nameOf[c1.exposed]} is EXPOSED` : ''));
    if (plan.exposed) ok(nameOf[c1.exposed] === plan.exposed, `${plan.exposed} is exposed (lowest bid)`);
    await agree('after the reveal');
    await secrets();
    // the reveal picture is taken alongside the aim, not before it: on a slow
    // software-GL machine one screenshot can eat the holder's eight seconds
    const revealShot = plan.shotReveal ? shot(players[plan.shotReveal], `p${lastPull}_reveal_${plan.shotReveal}.png`) : null;
    // the holder aims, with the HUD when it is A
    const H = players[holder];
    const tName = await players[plan.target].evaluate(() => window.__lastbet.session.me.username);
    await until(H, () => !!document.querySelector('#hud-actions .ch-targets'), null, 10000);
    if (plan.target === holder) ok(await clk(H, '#hud-actions .btn.target.self'), `${holder} aims at THEMSELF`);
    else ok(await clk(H, '#hud-actions .btn.target', tName), `${holder} aims at ${plan.target} with the HUD`);
    ok(await until(A, (id) => window.__lastbet.session.state.chamber.target === id, ids[plan.target], 10000), 'every tab sees where it points');
    // aim-window bribes, at once: the holder's eight seconds are running
    const bought = [];
    for (const [k, kind] of plan.aimBribes || []) bought.push([k, kind, await clk(players[k], `#hud-actions .bribe.b-${kind}`)]);
    for (const [k, kind, clicked] of bought) {
      const seen = clicked && await until(players[k], (kd) => { const c = window.__lastbet.session.state.chamber; return ((c.mine || {}).pending || []).includes(kd) || c.phase !== 'aim'; }, kind, 6000);
      ok(seen, `${k} buys ${kind === 'second' ? 'SECOND CHAMBER' : kind.toUpperCase()} before the shot`);
    }
    if (revealShot) await revealShot;
    // what the shooter and the target see, with the gun on them
    if (plan.shotAim) await shot(players[plan.shotAim], `p${lastPull}_aim_${plan.shotAim}.png`);
    const lives0 = Object.fromEntries((await ch(A)).seats.map((x) => [nameOf[x.playerId], x.lives]));
    // (on a slow machine the eight seconds may already be gone: then the
    // clock pulls it, at the target as it stands)
    const pulled = await clk(H, '#hud-actions button', 'PULL THE TRIGGER');
    ok(pulled || await A.evaluate((n) => { const c = window.__lastbet.session.state.chamber; return !!(c && (c.committed || c.pullNo > n || c.phase !== 'aim')) || window.__ev.some((e) => e.type === 'chamber_shot'); }, lastPull), pulled ? `${holder} pulls the trigger with the HUD` : `the clock ran out on ${holder}: the gun fires where it points`);
    // the shot (and whatever the bribes did first)
    const shotSeen = await until(A, (n) => window.__ev.some((e) => e.type === 'chamber_shot') && (window.__lastbet.session.state.chamber.pullNo > n || window.__lastbet.session.state.chamber.phase !== 'aim'), lastPull, 60000);
    ok(shotSeen, 'the hammer falls');
    // wait until the pull is over (next bids, THE LAST BET, or the payout)
    await until(A, (n) => { const c = window.__lastbet.session.state.chamber; return !c || c.pullNo > n || c.phase === 'final' || c.phase === 'payout' || window.__lastbet.session.state.phase !== 'playing' || (c.phase === 'loading'); }, lastPull, 90000);
    const ev = await A.evaluate((n) => { const out = window.__ev.filter((e) => e.type === 'chamber_shot' || e.type === 'chamber_revive' || e.type === 'chamber_bribe' || (e.type === 'eliminated' && e.game === 'chamber')); window.__ev = []; return out; }, lastPull);
    const shots = ev.filter((e) => e.type === 'chamber_shot');
    for (const s of shots) console.log(`    ${nameOf[s.playerId]} → ${nameOf[s.target]}: ${s.live ? (s.lives > 0 ? 'LIVE, a life gone (' + s.lives + ' left)' : 'LIVE, dead') : 'empty' + (s.payout ? ', pays ' + s.payout : '')}`);
    for (const b of ev.filter((e) => e.type === 'chamber_bribe')) console.log(`    bribe taken: ${b.kind}${b.playerId ? ' by ' + nameOf[b.playerId] : ''}`);
    const c2 = await ch(A);
    const lives1 = Object.fromEntries(c2.seats.map((x) => [nameOf[x.playerId], x.lives]));
    for (const s of shots) {
      const k = nameOf[s.target];
      if (s.live) ok(s.lives === lives0[k] - 1 - shots.filter((x) => x !== s && x.live && x.target === s.target && shots.indexOf(x) < shots.indexOf(s)).length, `${k} loses a life to a live round`);
    }
    await agree('after the shot');
    return { holder, shots, ev, lives0, lives1, c: c2 };
  }

  const tally = { hit: 0, revive: 0, empty: 0, death: 0 };
  const note = (r) => {
    if (!r) return;
    for (const s of r.shots) { if (!s.live) tally.empty++; else if (s.lives > 0) tally.hit++; else tally.death++; }
    tally.revive += r.ev.filter((e) => e.type === 'chamber_revive').length;
  };

  console.log('\n[2] pull 1: bids with the HUD, PEEK and WHISPER, RESPIN and POCKET before the shot');
  // A must not have a bid down before PEEK (a bid is held back from bribes)
  let r = await pull({
    note: 'A takes the gun, E is exposed',
    bids: { A: 150, B: 100, C: 50, E: 0 }, holder: 'A', exposed: 'E', target: 'C',
    bidBribes: [['A', 'peek'], ['B', 'whisper', 'A']],
    aimBribes: [['C', 'respin'], ['E', 'pocket']],
    shotReveal: 'B', shotAim: 'A',
    checkBids: async () => {
      // A's PEEK result is for A alone; B's WHISPER says what A has down
      const ma = (await ch(A)).mine, mb = (await ch(B)).mine;
      ok(ma && ma.peek && typeof ma.peek.live === 'boolean', 'A sees the next chamber (PEEK): ' + (ma && ma.peek ? (ma.peek.live ? 'LIVE' : 'EMPTY') : '—'));
      ok(mb && !mb.peek && mb.whisper.length === 1 && mb.whisper[0].playerId === ids.A, 'B hears A\'s bid (WHISPER) and nothing else');
      const mc = (await ch(C)).mine;
      ok(mc && !mc.peek && !mc.whisper.length, 'C knows neither');
      const pa = await A.evaluate(() => document.querySelector('#poker-bar .cb-peek') && document.querySelector('#poker-bar .cb-peek').textContent);
      ok(/YOU SAW IT/.test(pa || ''), 'A\'s bar says what A saw: ' + pa);
      // forged: a bid not in $50 steps, more than A has, after sealing
      await A.evaluate(() => { const S = window.__lastbet.session; S.house('chamber', 'bid', { amount: 75, seal: true }); S.house('chamber', 'bid', { amount: 1e7, seal: true }); });
      await B.evaluate(() => { const S = window.__lastbet.session; S.house('chamber', 'aim', { target: 'x' }); S.house('chamber', 'fire'); S.house('chamber', 'bribe', { bribe: 'second' }); });
      await sleep(600);
      const ca = await ch(A);
      ok(ca.phase === 'bidding' || ca.phase === 'reveal', 'odd, oversized, out-of-turn and wrong-window intents are refused');
      await shot(A, 'p1_bids_A.png');
    },
  });
  note(r);
  ok(r && r.ev.some((e) => e.type === 'chamber_bribe' && e.kind === 'respin') && r.ev.some((e) => e.type === 'chamber_bribe' && e.kind === 'pocket'), 'RESPIN and POCKET take effect before the shot');
  // read off the POCKET itself: if pull 1 spent the last live round, the
  // next loading has already started (and cleared the count) by now
  const pk = r && r.ev.find((e) => e.type === 'chamber_bribe' && e.kind === 'pocket');
  ok(pk && pk.unknown >= 1, `a POCKETed round leaves one unknown (${pk && pk.unknown})`);

  console.log('\n[3] pull 2: VETO and SECOND CHAMBER; D joins mid-night to watch');
  await joinFromLobbies(D);
  const sd = await st(D);
  ok(sd.phase === 'playing' && sd.chamber && sd.players.find((p) => p.id === sd.meId).seat == null, 'D is at the table, standing, watching');
  ok(await until(D, () => /watching from the rail/.test(document.querySelector('#hud-actions').textContent), null, 10000), 'D is told it is watching');
  ok(!sd.chamber.mine || (!sd.chamber.mine.peek && !(sd.chamber.mine.whisper || []).length && !sd.chamber.mine.bid), 'D has no secrets of anyone\'s: ' + JSON.stringify(sd.chamber.mine));
  players.D = D;
  watchers.push(D);
  r = await pull({
    note: 'B takes the gun, aims at C; C pays to VETO it onto the exposed E; B pays for a SECOND CHAMBER',
    bids: { A: 50, B: 200, C: 100, E: 0 }, holder: 'B', exposed: 'E', target: 'C',
    aimBribes: [['C', 'veto'], ['B', 'second']],
    shotAim: 'D',
  });
  note(r);
  ok(r && r.ev.some((e) => e.type === 'chamber_bribe' && e.kind === 'veto'), 'VETO: the turntable swings the gun to the exposed');
  ok(r && r.shots.length >= 1 && r.shots.every((s) => nameOf[s.target] === 'E'), 'the shot goes to E, not C');
  ok(r && (r.ev.some((e) => e.type === 'chamber_bribe' && e.kind === 'second') || r.shots.some((s) => s.live)), 'SECOND CHAMBER: the trigger is pulled again after an empty click (or the first was live)');
  await shot(D, 'p2_after_D.png');

  console.log('\n[4] E walks out mid-night');
  const potBefore = (await st(A)).pot;
  const eOwn = (await ch(A)).seats.find((x) => x.playerId === ids.E).own;
  await leave(E);
  alive = alive.filter((k) => k !== 'E');
  ok(await until(A, (id) => !window.__lastbet.session.state.players.some((p) => p.id === id) || window.__lastbet.session.state.chamber.seats.find((x) => x.playerId === id).lives === 0, ids.E, 20000), 'E is gone from the night');
  ok((await st(A)).pot >= potBefore + eOwn, 'E\'s own money stays in the pot');
  await agree('after E leaves');

  console.log('\n[5] C is shot until dead: hits, revivals, a death');
  let guard = 0;
  while (alive.includes('C') && guard++ < 24) {
    const cs = (await ch(A)).seats.find((x) => x.playerId === ids.C);
    if (!cs || cs.lives <= 0) break;
    // A or B takes the gun in turn; now and then A aims at A for the pot
    const aHolds = guard % 2 === 1;
    const self = guard === 3;
    // two to four of six are live now: a night can run a long way without an
    // empty click, so if none has come yet the authority (A's tab) is made to
    // put an empty round under the hammer for this pull
    if (guard === 1 && tally.empty === 0) {
      ok(await until(A, () => (window.__lastbet.session.state.chamber || {}).phase === 'bidding', null, 60000), 'the bids open');
      const rigged = await A.evaluate(() => {
        for (const t of window.__lastbet.network.transport.tables.values()) {
          const n = t.night;
          if (!n || !n.cyl || !n.cyl.length || n.phase !== 'bidding') continue;
          if (!n.cyl[0]) return 'already empty';
          const j = n.cyl.indexOf(false);
          if (j > 0) { n.cyl[j] = true; n.cyl[0] = false; return 'swapped'; }
          n.cyl[0] = false; n.loaded.live--; n.loaded.empty++;
          return 'emptied';
        }
        return null;
      });
      ok(!!rigged, 'an empty round goes under the hammer (' + rigged + ')');
    }
    r = await pull({
      note: self ? 'A aims at A, for a share of the pot' : (aHolds ? 'A' : 'B') + ' shoots C',
      bids: aHolds ? { A: 100, B: 50, C: 0 } : { A: 50, B: 100, C: 0 }, holder: aHolds ? 'A' : 'B', exposed: 'C',
      target: self ? 'A' : 'C', shotAim: guard === 2 ? 'C' : null,
    });
    if (!r) break;
    note(r);
    if (r.shots.some((s) => s.live && nameOf[s.target] === 'C' && s.lives > 0)) await shot(C, `hit_C_p${lastPull}.png`);
    if (r.ev.some((e) => e.type === 'eliminated' && e.playerId === ids.C)) { alive = alive.filter((k) => k !== 'C'); break; }
    if (r.shots.some((s) => s.live && nameOf[s.target] === 'A' && s.lives === 0)) { alive = alive.filter((k) => k !== 'A'); break; }
  }
  ok(tally.hit >= 1, `hits taken and lived through: ${tally.hit}`);
  ok(tally.revive >= 1 && tally.revive === tally.hit, `every one of them got up again (revivals ${tally.revive})`);
  ok(tally.empty >= 1, `empty clicks: ${tally.empty}`);
  ok(!alive.includes('C') || !alive.includes('A'), 'a death');
  const cState = await st(C);
  ok(cState.players.find((p) => p.id === ids.C).status === 'eliminated', 'C is dead on C\'s own screen');

  console.log('\n[6] THE LAST BET');
  const twoLeft = alive.length === 2;
  if (twoLeft) {
    const lb = await until(A, () => window.__lastbet.session.state.chamber.final, null, 60000);
    ok(lb, 'two left: THE LAST BET');
    for (const k of [...alive, 'C']) ok(await until(players[k], () => window.__ev.some((e) => e.type === 'chamber_final') || window.__lastbet.session.state.chamber.final, null, 20000), `${k} sees THE LAST BET`);
    ok(await until(A, () => document.querySelector('.ch-lastbet.show') || window.__lastbet.session.state.chamber.phase !== 'final', null, 15000), 'the title goes up across the screen');
    await shot(B, 'lastbet_B.png');
    const lights = await A.evaluate(() => window.__lastbet.room.chamber.lastBetTarget);
    ok(lights > 0, 'the lights go down (' + Number(lights).toFixed(2) + ')');
    // the two shoot it out
    const [p, q] = alive;
    let g2 = 0;
    while (alive.length === 2 && g2++ < 24) {
      r = await pull({ note: `${p} shoots ${q}`, bids: { [p]: 100, [q]: 0 }, holder: p, exposed: q, target: q });
      if (!r) break;
      note(r);
      if (r.ev.some((e) => e.type === 'eliminated')) alive = alive.filter((k) => !r.ev.some((e) => e.type === 'eliminated' && e.playerId === ids[k]));
    }
  } else ok(false, 'two left for THE LAST BET (alive: ' + alive.join(',') + ')');

  console.log('\n[7] the survivor is paid');
  ok(alive.length === 1, 'one left breathing: ' + alive.join(','));
  const w = players[alive[0]];
  ok(await until(A, () => window.__ev.some((e) => e.type === 'chamber_cascade') || window.__lastbet.session.state.phase !== 'playing', null, 60000), 'the pot slides to the survivor');
  await shot(w, 'payout_winner.png');
  ok(await until(w, () => !document.querySelector('#results').classList.contains('hidden'), null, 120000), 'the survivor sees the results');
  const res = await w.evaluate(() => document.querySelector('#results').innerText.replace(/\s+/g, ' '));
  ok(/YOU WALK OUT/.test(res), 'YOU WALK OUT: ' + res.slice(0, 120));
  ok(/Pulls survived [1-9]/.test(res), 'the card counts the pulls lived through');
  await shot(w, 'results_winner.png');
  await shot(D, 'end_D.png');

  const errs = [...errorsOf.values()].flat();
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 5).join(' | ') : ''));
  console.log(`\n${passes} passed, ${failures} failed`);
  await browser.close();
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
