// THE LAST BET — client entry point.
// Wires the modular systems together:
//   world/    3D bar, cast, pixel post         room/   table/seat/dealer state
//   players/  profile & stats                 game/   table session (state mirror)
//   dealer/   dealer controller               net/    network transports
//   audio/    procedural sound                ui/     menu, panels, HUD, dialogue
import { World3D } from './world/world3d.js';
import { Room3D } from './world/room3d.js';
import { Portraits } from './world/portraits.js';
import { setPortraitService } from './ui/portrait.js';
import { paintTitle, scaleTitle } from './render/titleArt.js';
import { SCALE } from './render/layout.js';
import { SeatingView } from './room/seatingView.js';
import { DealerView } from './room/dealerView.js';
import { TableItemsView } from './room/tableItems.js';
import { DeathCam } from './render/deathCam.js';
import { settings } from './core/settings.js';
import { PlayerManager } from './players/playerManager.js';
import { audio } from './audio/audio.js';
import { ChamberSfx } from './audio/chamberSfx.js';
import { Network } from './net/network.js';
import { TableSession } from './game/session.js';
import { DealerController } from './dealer/dealerController.js';
import { UIManager } from './ui/ui.js';
import { MainMenu } from './ui/menu.js';
import { Panels } from './ui/panels.js';
import { TableHUD } from './ui/hud.js';
import { DialogueBox } from './ui/dialogue.js';
import { VaultPanel } from './ui/vaultPanel.js';
import { deposit as vaultDeposit, withdraw as vaultWithdraw, VAULT } from '../shared/vault.js';
import { $ } from './ui/dom.js';
import { PHASE, STATUS, TABLE } from '../shared/constants.js';
import { lineDuration } from '../shared/dealerLines.js';

const FONTS = { title: 'Rye, Georgia, serif' };

// Lines the dealer uses outside of a table (menu flavour).
const MENU_LINES = {
  welcome: [{ text: 'Ah. Come in out of the rain.', gesture: 'present' }, { text: 'Another guest. Sit, when you are ready.', gesture: 'point' }],
  play: [{ text: 'Good. Your chair is warm.', gesture: 'point' }, { text: 'Then let us begin.', gesture: 'present' }],
  choose: [{ text: 'Cards against each other... or against me?', gesture: 'tilt' }, { text: 'Choose your game. They all end the same.', gesture: 'present' }],
  private: [{ text: 'A private table. Bring friends. Or don\'t.', gesture: 'tilt' }],
  lobbies: [{ text: 'Every table in the house. Pick your company.', gesture: 'present' }, { text: 'Some are mid-night. You may watch... until a chair frees up.', gesture: 'tilt' }],
  character: [{ text: 'Show me who you are tonight.', gesture: 'lean' }],
  stats: [{ text: 'The ledger remembers everything.', gesture: 'tap' }],
  leaderboard: [{ text: 'Everyone here, by what they carry. Richest first.', gesture: 'present' }, { text: 'Money keeps. People... less so.', gesture: 'tilt' }],
  settings: [{ text: 'Adjust what you like. The room stays the same.', gesture: 'tilt' }],
  deposit: [{ text: 'Your case. Six, six, six... I never forget a combination.', gesture: 'tilt' }, { text: 'Put some away. The dead cannot spend it.', gesture: 'present' }],
  depositIn: [{ text: 'Sensible. Greed keeps longer in leather.', gesture: 'tilt' }, { text: 'Into the case it goes.', gesture: 'present' }],
  depositOut: [{ text: 'Back into the light, is it?', gesture: 'lean' }, { text: 'Money wants to be lost. Go on.', gesture: 'tilt' }],
  depositShut: [{ text: 'Locked. It will be here.', gesture: 'tap' }],
  idle: [{ text: 'The clock has not moved in years.', gesture: 'tilt' }, { text: 'Rain. Always rain.', gesture: 'idle' }, { text: 'The cameras see you. So do I.', gesture: 'lean' }],
};
// more of the same voice, so the menu doesn't repeat itself either
const L = (t, g) => ({ text: t, gesture: g });
MENU_LINES.welcome.push(L('There you are. I left the light on.', 'beckon'), L('You came back. They always come back.', 'squint'), L('Shake the rain off. Not on the felt.', 'rub'), L('Mm. You smell like outside.', 'savor'), L('Welcome. Don\'t mind the stains. Or the smell.', 'steeple'));
MENU_LINES.play.push(L('Yes. Come closer.', 'beckon'), L('Good. The cards were getting lonely.', 'caress'), L('Finally.', 'savor'));
MENU_LINES.choose.push(L('Pick one. I\'ll be dealing either way.', 'steeple'), L('Cards, or the gun? Hmm?', 'peer'), L('Choose carefully. Or don\'t. It amuses me either way.', 'chuckle'));
MENU_LINES.private.push(L('Just you and yours. Cozy. Like a grave.', 'chuckle'), L('Lock the door behind your friends.', 'hush'));
MENU_LINES.lobbies.push(L('Listen. Every one of those tables is breathing.', 'hush'), L('So many chairs. So few of them will empty politely.', 'squint'));
MENU_LINES.character.push(L('Turn around. Let me see all of you.', 'peer'), L('A new face? I\'ll remember the old one.', 'squint'));
MENU_LINES.stats.push(L('Every win. Every loss. Every flinch.', 'steeple'), L('Numbers don\'t lie. You do.', 'chuckle'));
MENU_LINES.leaderboard.push(L('The richest. And the soonest to be visited.', 'squint'), L('Look at them. Fat little purses.', 'rub'));
MENU_LINES.settings.push(L('Louder, quieter. I\'ll still be here.', 'stare'), L('Change what you like. Not me.', 'tilt'));
MENU_LINES.deposit.push(L('The case. It remembers your fingerprints.', 'caress'), L('Hide it from me. Go on. Try.', 'chuckle'));
MENU_LINES.idle.push(L('I can wait. I am very good at waiting.', 'steeple'), L('Listen. Something in the walls.', 'hush'), L('Your heart is louder than the rain.', 'savor'), L('Still here? Good.', 'peer'), L('I don\'t blink much. Have you noticed?', 'stare'), L('Hm.', 'twitch'));
// never the same line twice running, per list
const _lastPick = new Map();
const pick = (a) => {
  let i = Math.floor(Math.random() * a.length);
  if (a.length > 1 && i === _lastPick.get(a)) i = (i + 1 + Math.floor(Math.random() * (a.length - 1))) % a.length;
  _lastPick.set(a, i);
  return a[i];
};

async function boot() {
  try {
    await Promise.all([
      document.fonts.load('22px Rye'), document.fonts.load('12px VT323'),
      document.fonts.load('8px Silkscreen'), document.fonts.load('bold 8px Silkscreen'),
    ]);
  } catch { /* fall back to system fonts */ }

  // ---------------------------------------------------------------- systems
  // the bar is a 3D scene rendered small and pushed through a pixel overlay
  const renderer = new World3D($('#screen'), settings.values);
  const seating = new SeatingView();
  const dealerView = new DealerView();
  const items = new TableItemsView(seating);
  const deathCam = new DeathCam({ audio, settings });
  const room = new Room3D(renderer, { seating, dealerView, items, deathCam, audio });
  const hand = room.hand;
  setPortraitService(new Portraits(renderer.r, room.builder));
  // every card on the felt makes its own sounds, from where it is
  items.onCard = (kind, seat, index) => {
    // the board is the dealer's: its sounds come from the middle
    const mine = seating.fpSeated && seat != null && seat === seating.meSeat;
    const pan = seat == null ? 0 : mine ? 0.12 : seatPan(seat);
    if (kind === 'deal' || kind === 'board' || kind === 'muck') audio.cardDeal(pan);
    else if (kind === 'peek') audio.cardPeek(pan * (mine ? 1 : 0.8));
    else if (kind === 'flip' || kind === 'roll') audio.cardFlip(pan);
    else if (kind === 'slap') {
      audio.cardSlap(pan);
      if (mine) renderer.fx.shake = Math.max(renderer.fx.shake, 0.3);
      // the last card of the board lands: the room breathes again
      if (seat == null && !items.boardBusy) { renderer.suspenseTarget = 0; if (session.state && session.state.poker && session.state.poker.board.length === 5) renderer.fx.shake = Math.max(renderer.fx.shake, 0.25); }
    }
  };
  // the house games' cards (baccarat, blackjack) sound from the middle
  room.house.onCard = (kind, seat) => {
    const pan = seat == null ? 0 : seat === seating.meSeat && seating.fpSeated ? 0.12 : seatPan(seat);
    if (kind === 'deal') audio.cardDeal(pan);
    else if (kind === 'squeeze') audio.cardPeek(pan);
    else if (kind === 'roll') audio.cardFlip(pan);
    else if (kind === 'slap') audio.cardSlap(pan);
  };
  const title = paintTitle(FONTS.title);
  const titleSmall = scaleTitle(title, 0.72);

  const players = new PlayerManager();
  const ui = new UIManager({ audio, settings });
  const dialogue = new DialogueBox();
  const dealer = new DealerController({
    view: dealerView, audio, settings,
    onText: (name, text, done) => dialogue.show(name, text, done),
    onHide: () => dialogue.hide(),
  });
  const network = new Network();
  const session = new TableSession(network, players);

  // ---------------------------------------------------------------- app state
  const app = { mode: 'splash', titleAlpha: 1, transitioning: false, idleTimer: 25 };
  window.__lastbet = { app, renderer, room, seating, dealerView, dealer, session, players, network, settings, audio, deathCam, get hud() { return hud; } };

  const applySettings = () => {
    renderer.settings = settings.values;
    audio.setVolumes(settings.values);
    room.smokeDensity = settings.get('smoke');
    ui.layout();
  };
  settings.on('change', applySettings);
  applySettings();

  // ---------------------------------------------------------------- UI modules
  const menu = new MainMenu({ ui, onAction: (a) => onMenuAction(a) });
  const panels = new Panels({
    ui, players, settings, network, session,
    onClose: () => menu.setActive(null),
    onPrivateCreate: (seats, game) => enterTable(() => session.createPrivate(seats, game)),
    onPlay: (game) => playGame(game),
    onPrivateJoin: (code) => enterTable(() => session.joinPrivate(code)),
    onLobbyJoin: (id) => enterTable(() => session.joinTable(id)),
    onLobbyCreate: (game) => { lastGame = game; return enterTable(() => session.createTable(game)); },
    getStatus: () => (session.active ? (session.me ? (STATUS_TEXT[session.me.status] || 'Seated') : 'Seated') : 'In the lobby, dry for now'),
  });
  const STATUS_TEXT = { standing: 'Standing, choosing a chair', waiting: 'Seated, waiting', ready: 'Seated, ready', playing: 'Alive', eliminated: 'Settled', winner: 'Survivor' };
  const hud = new TableHUD({
    ui, session, seating, network,
    onLeave: () => leaveTable(),
    onSettings: () => panels.open('settings'),
    onRank: () => { if (panels.current === 'leaderboard') panels.close(); else panels.open('leaderboard'); },
  });
  // ---------------------------------------------------------------- your card
  // Look first (bend the corner up), then show it (turn it onto the felt).
  // Your card lies face down on the felt in front of you, like everyone's.
  const doPeek = () => {
    const me = session.me;
    if (!me || me.status !== STATUS.PLAYING || me.seat == null) return;
    if (me.cards) {
      // hold'em: both corners up together; anyone can see you look again
      if (me.folded || (me.revealedCards || []).some(Boolean) || !me.cards.length) return;
      if (items.peekAll(me.seat)) session.peek(-1);
      return;
    }
    if (!me.card || me.revealed) return;
    items.peek(me.seat, 0);
    if (!me.peeked) session.peek(0);
  };
  const doFlip = () => {
    const me = session.me;
    if (!me || me.cards || !me.card || me.revealed || me.status !== STATUS.PLAYING || me.seat == null) return;
    if (!me.peeked) { doPeek(); return; }
    if (hud.awaiting !== 'reveal') { doPeek(); return; }
    items.flip(me.seat, 0);
    session.reveal(0);
  };
  hud.onPeek = doPeek;
  hud.onFlip = doFlip;
  // click the card on the felt to do the obvious thing
  const toLayout = (e) => {
    const r = renderer.dctx ? renderer.dctx.canvas.getBoundingClientRect() : $('#screen').getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 480, y: ((e.clientY - r.top) / r.height) * 270 };
  };
  const onCard = (e) => app.mode === 'table' && seating.fpSeated && !hud.paused && !e.target.closest('button, input, a, .plate, .my-plate, .panel, .profile-card, #results') && hand.hit(toLayout(e).x, toLayout(e).y) >= 0;
  window.addEventListener('pointerdown', (e) => {
    if (!onCard(e)) return;
    const me = session.me;
    if (!me) return;
    if (me.cards || !me.peeked || hud.awaiting !== 'reveal') doPeek(); else doFlip();
  });
  window.addEventListener('pointermove', (e) => {
    // the eye follows the pointer a little: parallax gives the room depth
    renderer.eye.x = Math.max(-1, Math.min(1, (e.clientX / window.innerWidth) * 2 - 1));
    renderer.eye.y = Math.max(-1, Math.min(1, (e.clientY / window.innerHeight) * 2 - 1));
    const over = onCard(e);
    if (over !== app.cardHover) { app.cardHover = over; document.body.classList.toggle('over-card', over); }
  });

  deathCam.on('stage', (stage) => hud.setDeathStage(stage, deathCam.camInfo.name));
  deathCam.on('cam', (c) => hud.setCamName(c.name));
  document.querySelector('#cam-bar').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cam]');
    if (b) { e.stopPropagation(); deathCam.switchCam(Number(b.dataset.cam)); }
  });
  const refreshPlayer = () => menu.setPlayer(players.profile, players.character, network.platformName, players.money);
  refreshPlayer();
  players.on('profile', () => { refreshPlayer(); publishMoney(); });

  // ---------------------------------------------------------------- money
  // Your wallet is saved locally (players.money). At a table the authority's
  // figure is the truth: what you carry (bank) is saved the moment it changes,
  // and while you play the leaderboard shows the stack in front of you.
  const liveMoney = () => {
    const me = session.active ? session.me : null;
    if (me && me.status === 'playing' && me.balance != null) return me.balance;
    return players.money;
  };
  const publishMoney = () => network.publishMoney({
    money: liveMoney(), name: network.platformName || players.profile.username, characterId: players.profile.characterId,
  });
  players.on('money', (m) => { refreshPlayer(); publishMoney(); network.submitRichest(m); });
  network.on('leaderboard', (lb) => { panels.refreshLeaderboard(lb); hud.setRank(lb); });
  network.on('lobbies', () => panels.refreshLobbies());

  // ---------------------------------------------------------------- transitions
  function fadeTo(target, seconds) {
    return new Promise((resolve) => {
      const start = renderer.fx.brightness, t0 = performance.now();
      const step = () => {
        const k = Math.min(1, (performance.now() - t0) / (seconds * 1000));
        renderer.fx.brightness = start + (target - start) * k;
        if (k < 1) requestAnimationFrame(step); else resolve();
      };
      step();
    });
  }
  async function lightsOn() {
    // the lights stutter on, like the old wiring is waking up
    for (const [v, ms] of [[0.5, 70], [0.05, 90], [0.8, 60], [0.15, 140], [1, 0]]) {
      renderer.fx.brightness = v;
      if (v > 0.3) audio.flickerBuzz();
      if (ms) await new Promise((r) => setTimeout(r, ms));
    }
  }

  // ---------------------------------------------------------------- splash → menu
  async function leaveSplash() {
    if (app.mode !== 'splash' || app.transitioning) return;
    app.transitioning = true;
    audio.unlock();
    audio.startAmbience();
    audio.startMusic();
    ui.hide('splash');
    room.setMode('menu');
    await lightsOn();
    app.mode = 'menu';
    menu.show();
    app.transitioning = false;
    setTimeout(() => app.mode === 'menu' && dealer.say({ ...pick(MENU_LINES.welcome) }), 900);
    network.init().then((mode) => {
      // whose wallet: on Arka it follows your Arka name, wherever you play
      const pn = network.platformName;
      players.setIdentity(pn && (mode === 'arka' || mode === 'arka-test') ? 'arka:' + pn : 'local');
      menu.setNetwork(mode, network.presence, network.notice);
      refreshPlayer();
      publishMoney();
      network.submitRichest(players.money);
      network.send('hello', { profile: players.tableProfile() });
      if (network.notice) ui.toast(network.notice, 5000);
      // Reloaded mid-table? Walk straight back in: the authority kept the chair.
      const back = rejoin.get();
      if (back && network.online && app.mode === 'menu') {
        ui.toast('Back to your table...', 2500);
        if (back.kind === 'code' && back.code) enterTable(() => session.joinPrivate(back.code));
        else if (back.kind === 'table' && back.id) enterTable(() => session.joinTable(back.id));
        else enterTable(() => session.quickPlay(back.game));
      } else rejoin.clear();
    });
  }
  // sessionStorage survives a reload of this tab only: exactly what reconnect needs
  const rejoin = {
    get() { try { return JSON.parse(sessionStorage.getItem('lastbet.table') || 'null'); } catch { return null; } },
    set(v) { try { sessionStorage.setItem('lastbet.table', JSON.stringify(v)); } catch { /* private mode */ } },
    clear() { try { sessionStorage.removeItem('lastbet.table'); } catch { /* private mode */ } },
  };
  network.on('presence', (p) => menu.setNetwork(network.mode, p, network.notice));
  network.on('mode', (m) => { menu.setNetwork(m, network.presence, network.notice); if (network.notice) ui.toast(network.notice, 5000); publishMoney(); });
  renderer.fx.brightness = 0;
  $('#splash').addEventListener('click', leaveSplash);

  // ---------------------------------------------------------------- menu
  function onMenuAction(action) {
    if (app.mode !== 'menu' || app.transitioning) return;
    if (action === 'deposit') { openVault(); return; }
    if (action === 'play') {
      // first, which game: poker, baccarat or blackjack
      menu.setActive(panels.current === 'play' ? null : 'play');
      panels.open('play');
      if (panels.current) dealer.say(pick(MENU_LINES.choose));
      return;
    }
    menu.setActive(panels.current === action ? null : action);
    panels.open(action);
    if (panels.current) dealer.say(pick(MENU_LINES[action]));
  }

  // ---------------------------------------------------------------- the briefcase
  // The camera closes in on the felt, the case drops, dials 666, opens.
  // Bills fall in as you put money away and lift out as you take it back;
  // closing it locks it and sends it back up out of sight.
  const vaultPanel = new VaultPanel({
    sound: () => audio.click(),
    onClose: () => closeVault(),
    onDeposit: (amount) => {
      const r = vaultDeposit(players.money, players.vault, amount);
      if (r.ok) {
        players.setVault(r.money, r.vault);
        room.vault.addBills(Math.round(amount / VAULT.BILL));
        if (Math.random() < 0.5) dealer.say(pick(MENU_LINES.depositIn));
      }
      return r;
    },
    onWithdraw: (amount) => {
      const r = vaultWithdraw(players.money, players.vault, amount);
      if (r.ok) {
        players.setVault(r.money, r.vault);
        room.vault.addBills(-Math.round(amount / VAULT.BILL));
        if (Math.random() < 0.5) dealer.say(pick(MENU_LINES.depositOut));
      }
      return r;
    },
  });
  const refreshVault = () => vaultPanel.update(players.money, players.vault);
  players.on('vault', refreshVault);
  players.on('money', refreshVault);
  async function openVault() {
    if (app.mode !== 'menu' || app.transitioning) return;
    app.transitioning = true;
    panels.close();
    menu.setActive(null);
    menu.hide();
    app.mode = 'vault';
    room.setMode('vault');
    dealer.say(pick(MENU_LINES.deposit));
    refreshVault();
    vaultPanel.show();
    vaultPanel.setReady(false);
    await room.vault.open(Math.round(players.vault / VAULT.BILL));
    vaultPanel.setReady(true);
    app.transitioning = false;
  }
  async function closeVault() {
    if (app.mode !== 'vault' || app.transitioning) return;
    app.transitioning = true;
    vaultPanel.hide();
    await room.vault.close();
    room.setMode('menu');
    app.mode = 'menu';
    menu.show();
    refreshPlayer();
    if (Math.random() < 0.6) dealer.say(pick(MENU_LINES.depositShut));
    app.transitioning = false;
  }

  function playGame(game) {
    if (app.mode !== 'menu' || app.transitioning) return;
    panels.close();
    dealer.say(pick(MENU_LINES.play));
    lastGame = game;
    return enterTable(() => session.quickPlay(game));
  }
  let lastGame = null;

  async function enterTable(join) {
    if (app.transitioning) return;
    app.transitioning = true;
    panels.close();
    await fadeTo(0, 0.45);
    menu.hide();
    app.mode = 'table';
    room.setMode('table');
    seating.setTable({ seats: TABLE.QUICKPLAY_SEATS, players: [] });
    items.reset();
    room.house.sync(null); room.shells.sync(null);
    room.exec.reset(); room.chamber.sync(null); chamberSfx.lastBet(false);
    join();
    await new Promise((r) => setTimeout(r, 250));
    await lightsOn();
    hud.show();
    ui.toast('Arrow keys: look around the table.', 3500);
    app.transitioning = false;
  }

  async function leaveTable() {
    if (app.transitioning) return;
    app.transitioning = true;
    rejoin.clear();
    session.leave();
    panels.close();
    await fadeTo(0, 0.4);
    deathCam.stop(true);
    room.exec.reset();
    room.chamber.sync(null); room.chamber.reset(); chamberSfx.lastBet(false);
    hud.hide();
    dealer.clear();
    audio.setTension(0);
    seating.setTable({ seats: TABLE.QUICKPLAY_SEATS, players: [] });
    items.reset();
    room.house.sync(null); room.shells.sync(null);
    app.mode = 'menu';
    room.setMode('menu');
    menu.show();
    await lightsOn();
    app.transitioning = false;
  }

  // ---------------------------------------------------------------- session → world
  session.on('joined', (info) => {
    if (network.online) rejoin.set(info.isPrivate && network.mode === 'server' ? { kind: 'code', code: info.code } : { kind: 'table', id: info.tableId, game: info.game || lastGame });
    if (info.isPrivate && info.code && info.code !== 'SOLO' && info.code !== 'LOCAL') ui.toast(`Table code: ${info.code} — share it with those you trust.`, 5000);
  });
  session.on('left', () => publishMoney());
  session.on('error', (msg) => {
    ui.toast(msg);
    // a join that failed (the table closed, the room is full): back to the
    // menu, once the walk to the table has finished
    const back = () => {
      if (app.mode !== 'table' || session.active) return;
      if (app.transitioning) setTimeout(back, 200); else leaveTable();
    };
    back();
  });
  session.on('state', (state) => {
    // the night is over and the table reset: leave the cameras, come back to the room
    if (deathCam.active && (state.phase === PHASE.LOBBY || state.phase === PHASE.COUNTDOWN)) deathCam.stop();
    // and the dead get up, the blood is mopped, the gun goes back on the felt
    // (the killing wounds come off before the chamber's damage under them)
    if (state.phase === PHASE.LOBBY || state.phase === PHASE.COUNTDOWN) { room.exec.reset(); room.chamber.reset(); chamberSfx.lastBet(false); }
    seating.setTable({ seats: state.seats, players: state.players, meId: session.meId, chamberNight: !!state.chamber && state.phase === PHASE.PLAYING });
    items.syncState(state);
    room.house.sync(state);
    room.shells.sync(state);
    room.chamber.sync(state, session.meId);
    if (!state.chamber || !state.chamber.final || state.phase !== PHASE.PLAYING) chamberSfx.lastBet(false);
    // the authority says what you carry: save it (die, and it is $1000 again)
    const meNow = state.players.find((p) => p.id === session.meId);
    if (meNow && !meNow.isBot && meNow.bank != null) players.setMoney(meNow.bank);
    publishMoney();
    hud.render(state);
    if (state.phase === PHASE.LOBBY && hud.consumeRematch()) {
      const me = state.players.find((p) => p.id === session.meId);
      if (me && me.seat != null && !me.ready) session.setReady(true);
    }
  });
  const seatPan = (seat) => {
    const p = seat != null ? seating.seatScreenPoint(seat, 'body') : null;
    return p ? Math.max(-1, Math.min(1, (p.x - 240) / 240)) : 0;
  };
  // the execution, as it happens
  const ex = room.exec;
  ex.on('pickup', (j) => audio.gunPickup(-0.3));
  ex.on('cock', (j) => { audio.gunCock(-0.2); if (j.isMe) renderer.suspenseTarget = 1; });
  ex.on('shot', (j) => {
    audio.gunshot(seatPan(j.seat));
    renderer.flash = 1;
    renderer.fx.shake = j.isMe ? 2.2 : 1.6;
    dealerView.stare(1);
    if (j.isMe) {
      // you: the blood, the flicker, then the security cameras
      renderer.hurt = 1;
      renderer.suspenseTarget = 0;
      audio.setTension(0);
      deathCam.start();
    } else setTimeout(() => audio.setTension(0), 1500);
  });
  ex.on('slump', (j) => audio.bodySlump(seatPan(j.seat)));
  // the death going on after the shot (throes.js): not for your own, which
  // the death cam has already taken you out of
  ex.on('throe', (j) => { if (j.seat != null && j.playerId !== session.meId) chamberSfx.play(j.kind, seatPan(j.seat), j); });
  ex.on('down', () => audio.gunDown(-0.3));
  session.on('event', (e) => {
    room.house.onEvent(e);
    room.shells.onEvent(e);
    houseEvent(e);
    room.chamber.onEvent(e);
    chamberEvent(e);
    switch (e.type) {
      case 'dealer': {
        const target = e.target != null ? seating.seatScreenPoint(e.target, 'head') : null;
        dealer.say({ text: e.text, gesture: e.gesture, target, duration: e.duration });
        seating.lookAt = { x: 240, y: 100 };
        break;
      }
      case 'player_joined':
        if (e.playerId !== session.meId && !e.reconnected) audio.chairScrape(seatPan(e.seat));
        break;
      case 'player_left': if (e.seat != null) audio.chairScrape(seatPan(e.seat)); break;
      case 'seat':
        audio.chairScrape(seatPan(e.seat != null ? e.seat : e.from));
        if (e.kicked && e.playerId === session.meId) ui.toast('The host asked you to stand.', 3500);
        break;
      case 'chat':
        hud.showSpeech(e.message);
        audio.chatBlip(seatPan(e.seat), e.message.playerId === session.meId);
        break;
      case 'ready': if (e.ready) audio.readyTick(); break;
      case 'host':
        if (e.playerId === session.meId && session.state && session.state.isPrivate) ui.toast('You hold the table now. Host tools are yours.', 4000);
        break;
      case 'seats': ui.toast(`The table now has ${e.seats} chairs.`, 2500); break;
      case 'game': ui.toast(`Tonight's game: ${e.name}.`, 2500); break;
      case 'phase':
        if (e.phase === PHASE.INTRO) audio.stinger();
        break;
      case 'ante': items.onAnte(e.antes); audio.chips(6); break;
      case 'deal': {
        // the cards make their own sounds as they leave his hand
        items.onDeal(e.order, e.count || 1);
        break;
      }
      case 'peek':
        if (e.playerId !== session.meId) {
          seating.peek(e.playerId);
          if (e.index === -1) items.peekAll(e.seat); else items.peek(e.seat, e.index || 0);
        }
        break;
      case 'clear': items.onClear(); hud.clearHandResult(); renderer.suspenseTarget = 0; break;
      // ---- hold'em
      case 'hand_start':
        items.onHandStart(e);
        hud.clearHandResult();
        renderer.suspenseTarget = 0;
        audio.setTension(0.15);
        break;
      case 'act': {
        const mine = e.playerId === session.meId;
        const pan = mine ? 0.1 : seatPan(e.seat);
        if (e.added > 0) { items.onBet(e.seat, e.added); audio.chips(Math.min(10, 2 + Math.round(Math.log2(e.added / 5 + 1))), pan); }
        if (e.move === 'fold') { items.muck(e.seat); }
        if (e.move === 'check' && !mine) { seating.emote(e.playerId, 'knock'); setTimeout(() => audio.knock(pan), 120); }
        if (e.move === 'check' && mine) audio.knock(0.1);
        if (e.move === 'allin') { audio.heartbeat(3); audio.setTension(0.85); dealerView.stare(1); renderer.fx.shake = Math.max(renderer.fx.shake, 0.35); }
        hud.showAct(e);
        break;
      }
      case 'turn':
        hud.setTurn(e);
        if (e.playerId === session.meId) { audio.readyTick(); audio.setTension(Math.max(0.45, audio.tension || 0)); }
        break;
      case 'collect': items.onCollect(); audio.chips(8); break;
      case 'refund': items.onRefund(e.seat, e.amount); audio.chips(3, seatPan(e.seat)); break;
      case 'suspense':
        // the turn and the river: the lamp catches, the dark closes in, the heart goes
        renderer.suspenseTarget = e.street === 'river' ? 1 : 0.7;
        renderer.blackout(0.45, 0.12);
        audio.heartbeat(e.street === 'river' ? 5 : 3);
        audio.setTension(e.street === 'river' ? 1 : 0.8);
        dealerView.stare(1);
        break;
      case 'board':
        items.onBoard(e);
        if (e.street === 'flop') renderer.suspenseTarget = Math.max(renderer.suspenseTarget, 0.35);
        break;
      case 'hand_end':
        hud.showHandResult(e.result);
        audio.setTension(0);
        renderer.suspenseTarget = 0;
        break;
      case 'next_ready': if (e.playerId !== session.meId) audio.readyTick(seatPan(e.seat)); break;
      case 'awaiting':
        hud.setAwaiting(e.action);
        if (e.action !== 'next') audio.setTension(e.action === 'reveal' ? 0.7 : 0);
        break;
      case 'reveal':
        // the owner turns it over onto the felt (it plays its own sounds)
        if (e.seat != null) { if (e.index === -1) items.flipAll(e.seat); else items.flip(e.seat, e.index || 0); }
        break;
      case 'payout':
        items.onPayout(e.seat, e.amount); audio.chips(10, seatPan(e.seat));
        if (e.best) items.setHighlight(e.best);
        if (e.hand !== undefined) hud.showPayout(e);
        if (e.playerId === session.meId && e.amount > 0) audio.readyTick(0.1);
        break;
      case 'eliminated': {
        // the dealer takes up the revolver (world/execution.js plays it out;
        // its events below make the noise)
        const mine = e.playerId === session.meId;
        // THE CHAMBER kills at the table itself (world/chamberRig.js)
        if (e.game !== 'chamber') room.exec.start(e.playerId, e.seat, mine);
        dealerView.stare(1);
        if (mine) { hud.setAwaiting(null); audio.setTension(1); audio.heartbeat(5); }
        break;
      }
      case 'winner': audio.winner(); break;
      case 'game_over': {
        const me = e.results.find((r) => r.playerId === session.meId);
        if (me) {
          // a house game: everyone still breathing walks out
          const won = me.survived != null ? me.survived : me.place === 1;
          const result = { won, place: me.place || e.results.length, players: e.results.length, rounds: me.rounds, balance: me.balance, stake: me.stake, bank: me.bank, game: session.state && session.state.game };
          players.recordGame(result);
          setTimeout(() => app.mode === 'table' && hud.showResults(result), 1800);
        }
        break;
      }
      default: break;
    }
  });

  // ---------------------------------------------------------------- the house games
  // Baccarat and blackjack: the sounds, the dread, and the announcements.
  const nameOf = (id) => ((session.state && session.state.players.find((p) => p.id === id)) || {}).username || '';
  // the cup a THE SHELLS bet points at, and the last one each player pointed at
  const shellPointKey = (e) => ['c0', 'c1', 'c2'].findIndex((k) => e.bet && e.bet[k] > 0);
  const lastPoint = new Map();
  // the cups and the eye: each sound where it is on the felt (x, left to right)
  room.shells.on_('sound', (x) => {
    const pan = Math.max(-1, Math.min(1, (x.x || 0) * 1.2));
    const g = x.g ?? 1;
    switch (x.kind) {
      case 'eyeUp': audio.play('eyeTick', { pan, gain: 0.35 * g, rev: 0.25 }); break;
      // the eye in sight: the room's breath catches
      case 'eyeSeen': audio.heartbeat(1); break;
      default: audio.play(x.kind, { pan, gain: 0.6 * g, rev: 0.3 }); break;
    }
  });
  function houseEvent(e) {
    const H = hud.house, mine = e.playerId != null && e.playerId === session.meId;
    const pan = e.seat != null ? (mine ? 0.1 : seatPan(e.seat)) : 0;
    switch (e.type) {
      case 'house_hand': lastPoint.clear(); hud.clearHandResult(); H.clearAnnounce(); renderer.suspenseTarget = 0; audio.setTension(0.1); break;
      case 'shuffle': audio.shuffle(-0.15); break;
      case 'house_bet':
        // THE SHELLS: the hand goes out and points at the cup
        if (e.game === 'shells' && e.total > 0 && shellPointKey(e) !== lastPoint.get(e.playerId)) { lastPoint.set(e.playerId, shellPointKey(e)); seating.emote(e.playerId, 'shpoint'); }
        audio.chips(Math.min(8, 2 + Math.round(Math.log2(e.total / 5 + 1))), pan); if (e.forced && mine) ui.toast('Too slow. The house put your bet down for you.', 3000); break;
      case 'bets_closed': audio.knock(0); dealerView.stare(0.6); break;
      case 'bac_deal': case 'bj_deal': audio.setTension(0.35); break;
      case 'bac_reveal':
        dealerView.stare(e.slow >= 2.5 ? 1 : 0.5);
        if (e.slow >= 2.5) { renderer.suspenseTarget = 0.9; audio.heartbeat(4); audio.setTension(0.9); }
        break;
      case 'bac_natural': setTimeout(() => H.announce('A NATURAL', e.side === 'both' ? 'Both sides' : e.side === 'player' ? 'The Player' : 'The Banker', 'natural', 1900), 300); break;
      case 'bac_result': {
        renderer.suspenseTarget = 0; audio.setTension(0.2);
        const big = e.winner === 'tie' ? 'TIE' : e.winner === 'player' ? 'PLAYER WINS' : 'BANKER WINS';
        H.announce(big, `${e.playerTotal} — ${e.bankerTotal}`, 'bac-' + e.winner, 2600);
        renderer.fx.shake = Math.max(renderer.fx.shake, 0.3);
        audio.stinger();
        break;
      }
      case 'bj_blackjack':
        if (mine) { H.announce('BLACKJACK', 'Three to two', 'bj-win', 2400); audio.winner(); renderer.fx.shake = Math.max(renderer.fx.shake, 0.4); }
        else hud._bubbleAt(e.playerId, 'BLACKJACK', 2400, 'gesture act mv-raise');
        break;
      case 'bj_act':
        // the hand signal: a tap behind the cards for a hit, a wave over them to stand
        if (e.move === 'hit' || e.move === 'stand') seating.emote(e.playerId, e.move === 'hit' ? 'bjhit' : 'bjstand');
        if (e.move === 'hit') { const p2 = mine ? 0.1 : pan; setTimeout(() => audio.knock(p2), 470); setTimeout(() => audio.knock(p2), 840); }
        if (!mine) hud._bubbleAt(e.playerId, (e.auto && e.move === 'stand' ? 'TIMED OUT · ' : '') + e.move.toUpperCase(), 1500, 'gesture act mv-' + (e.move === 'stand' ? 'check' : e.move === 'double' || e.move === 'split' ? 'raise' : 'call'));
        break;
      case 'bj_double': case 'bj_split': audio.chips(5, pan); break;
      case 'bj_bust':
        if (mine) { H.announce('BUST', String(e.total), 'bust', 2000); audio.heartbeat(2); renderer.fx.shake = Math.max(renderer.fx.shake, 0.5); renderer.blackout(0.25, 0.1); }
        else hud._bubbleAt(e.playerId, 'BUST ' + e.total, 2000, 'gesture act mv-allin');
        break;
      case 'bj_turn': if (mine) { audio.readyTick(0.1); audio.setTension(0.5); } break;
      case 'bj_insurance': if (!mine) hud._bubbleAt(e.playerId, e.amount ? 'INSURANCE' : 'NO INSURANCE', 1600, 'gesture act'); else if (e.amount) audio.chips(3, 0.1); break;
      case 'bj_peek': dealerView.stare(1); audio.heartbeat(3); audio.setTension(0.8); renderer.suspenseTarget = 0.6; break;
      case 'bj_hole': dealerView.stare(1); renderer.suspenseTarget = 0.85; audio.heartbeat(3); audio.setTension(0.85); setTimeout(() => { renderer.suspenseTarget = 0.3; }, 2200); break;
      case 'bj_dealer_card': audio.setTension(0.9); break;
      case 'bj_dealer_blackjack': H.announce('DEALER BLACKJACK', 'The house wins', 'bust', 2600); audio.stinger(); renderer.fx.shake = Math.max(renderer.fx.shake, 0.6); renderer.suspenseTarget = 0; break;
      case 'bj_dealer_bust': H.announce('DEALER BUSTS', String(e.total), 'bj-win', 2400); audio.winner(); renderer.suspenseTarget = 0; break;
      // THE SHELLS
      case 'sh_show': audio.setTension(0.15); break;
      case 'sh_shuffle': audio.setTension(0.45); dealerView.stare(0.35); break;
      case 'sh_lift': if (e.n === 0) { renderer.suspenseTarget = 0.6; audio.setTension(0.7); } break;
      case 'sh_result': {
        renderer.suspenseTarget = 0; audio.setTension(0.2);
        const cup = ['I', 'II', 'III'][e.eyeAt];
        if (e.palmed) { H.announce('PALMED', `He loaded it under cup ${cup}`, 'bust', 2800); audio.stinger(); renderer.fx.shake = Math.max(renderer.fx.shake, 0.35); }
        else H.announce('THE EYE', `Under cup ${cup}`, 'natural', 2200);
        break;
      }
      case 'house_payout':
        if (mine && e.game === 'shells' && e.net < 0) setTimeout(() => H.announce('EMPTY CUP', '−$' + Math.abs(e.net).toLocaleString('en-US'), 'bust', 1800), 900);
        hud.showHousePayout(e);
        audio.chips(e.net > 0 ? 9 : 5, pan);
        if (mine && e.net !== 0 && e.game === 'blackjack') H.announce(e.net > 0 ? 'YOU WIN' : 'YOU LOSE', (e.net > 0 ? '+' : '−') + '$' + Math.abs(e.net).toLocaleString('en-US'), e.net > 0 ? 'bj-win' : 'bust', 2200);
        else if (mine && e.game === 'blackjack' && e.back > 0) H.announce('PUSH', 'Your bet comes back', 'push', 1800);
        else if (mine && e.net > 0) setTimeout(() => H.announce('+$' + e.net.toLocaleString('en-US'), 'Paid', 'bj-win', 1800), 1200);
        if (mine) audio.setTension(0);
        break;
      case 'winner':
        if (e.survived && e.playerId === session.meId) H.announce('YOU WALK OUT', '$' + Math.round(e.amount).toLocaleString('en-US'), 'bj-win', 3200);
        else if (e.survived) hud._bubbleAt(e.playerId, 'WALKS OUT', 2600, 'gesture act');
        break;
      case 'awaiting': if (e.action === 'bet' && session.me && session.me.status === 'playing') audio.readyTick(0); break;
      default: break;
    }
    void nameOf;
  }

  // ---------------------------------------------------------------- THE CHAMBER
  // The turntable's sounds, the shot, the hit and the revival in your own
  // head, THE LAST BET.
  const chamberSfx = new ChamberSfx(audio);
  const CH = room.chamber;
  CH.on_('sound', (x) => {
    const pan = x.seat != null ? (x.seat === (session.me && session.me.seat) ? 0.05 : seatPan(x.seat)) : 0;
    chamberSfx.play(x.kind, pan, x);
    const toMe = x.playerId != null && x.playerId === session.meId;
    switch (x.kind) {
      case 'hush': renderer.suspenseTarget = toMe ? 1 : 0.75; audio.setTension(toMe ? 1 : 0.8); break;
      case 'dryClick': renderer.suspenseTarget = 0.15; audio.setTension(0.25); renderer.fx.shake = Math.max(renderer.fx.shake, 0.15); break;
      case 'shot':
        renderer.flash = 1;
        renderer.fx.shake = toMe ? 2.2 : 1.5;
        renderer.suspenseTarget = 0;
        dealerView.stare(1);
        if (toMe && x.lives > 0) { chamberSfx.ringing(5.5); audio.heartbeat(6); audio.setTension(0.6); }
        else if (toMe) { renderer.hurt = 1; audio.setTension(0); deathCam.start(); }
        else setTimeout(() => audio.setTension(0.1), 1500);
        break;
      case 'eyes': if (toMe) audio.setTension(0.2); break;
      // the revival rig: the room jumps with each shock, your own skull most
      case 'rigClank': renderer.fx.shake = Math.max(renderer.fx.shake, 0.25); break;
      case 'zap':
        renderer.fx.shake = Math.max(renderer.fx.shake, toMe ? 1.8 * x.power : 0.35 * x.power);
        if (toMe) { renderer.flash = 0.8 * x.power; audio.heartbeat(2); }
        break;
      case 'rigPop': renderer.fx.shake = Math.max(renderer.fx.shake, 0.5); break;
      default: break;
    }
  });
  CH.on_('lastbet', () => { chamberSfx.lastBet(true); audio.setTension(0.5); });
  const money$ = (n) => '$' + Math.round(n || 0).toLocaleString('en-US');
  function chamberEvent(e) {
    switch (e.type) {
      case 'chamber_final': hud.chamberLastBet && hud.chamberLastBet(e); break;
      case 'chamber_reveal': audio.setTension(0.4); break;
      case 'chamber_shot': if (e.live && e.target === session.meId && e.lives > 0) hud.chamberHurt(); break;
      case 'chamber_cascade': {
        if (e.house) { hud.house.announce('THE HOUSE KEEPS IT', `Nobody stayed for ${money$(e.amount)}`, 'bust', 2600); break; }
        audio.winner();
        const shares = e.shares || [];
        const mine = shares.find((x) => x.playerId === session.meId);
        if (shares.length > 1) hud.house.announce('THE POT IS SPLIT', mine ? `Your share: ${money$(mine.amount)}` : shares.map((x) => `${nameOf(x.playerId)} ${money$(x.amount)}`).join(' · '), 'bj-win', 3200);
        else if (mine) hud.house.announce('THE POT IS YOURS', money$(mine.amount), 'bj-win', 2800);
        break;
      }
      case 'chamber_door':
        if (e.open) { audio.setTension(0.15); renderer.suspenseTarget = 0; }
        break;
      case 'chamber_cashout': {
        const mine = e.playerId === session.meId;
        if (mine) { hud.house.announce('YOU WALK OUT', `${money$(e.amount)} · ${e.net >= 0 ? '+' : '−'}${money$(Math.abs(e.net))} on the night`, e.net >= 0 ? 'bj-win' : 'push', 3000); audio.winner(); hud.setAwaiting(null); }
        else hud.house.announce(`${nameOf(e.playerId).toUpperCase()} CASHES OUT`, money$(e.amount), 'push', 1900);
        break;
      }
      case 'chamber_bounty':
        if (e.playerId === session.meId) hud.house.announce('BOUNTY', `+${money$(e.amount)} off ${nameOf(e.from)}`, 'bj-win', 2400);
        break;
      case 'eliminated':
        if (e.game === 'chamber' && e.playerId === session.meId) { hud.setAwaiting(null); if (e.forfeit) deathCam.start(); }
        break;
      default: break;
    }
  }

  // ---------------------------------------------------------------- input
  // the arrow keys turn your head at the table (held: room3d eases it)
  const LOOK_KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
  const releaseLook = () => { for (const k in room.lookKeys) room.lookKeys[k] = false; };
  window.addEventListener('keyup', (e) => { const k = LOOK_KEYS[e.key]; if (k) room.lookKeys[k] = false; });
  window.addEventListener('blur', releaseLook);
  window.addEventListener('keydown', (e) => {
    if (e.target && e.target.tagName === 'INPUT') { releaseLook(); return; }
    if (app.mode === 'splash') { e.preventDefault(); leaveSplash(); return; }
    if (app.mode === 'table' && deathCam.inCamera && !hud.paused && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault(); deathCam.switchCam(e.key === 'ArrowLeft' ? -1 : 1); return;
    }
    if (app.mode === 'table' && LOOK_KEYS[e.key] && !deathCam.inCamera && !hud.paused && !panels.isOpen && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault(); room.lookKeys[LOOK_KEYS[e.key]] = true; return;
    }
    if (app.mode === 'table' && !hud.paused && !panels.isOpen && session.active && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.key === 'Enter' || e.key === 't' || e.key === 'T') { e.preventDefault(); hud.focusChat(); return; }
      if ((e.key === 'l' || e.key === 'L') && session.me && session.me.seat != null) { e.preventDefault(); session.lean(!session.me.lean); return; }
      // poker: F fold, C check / call, R raise (the amount in the bar), P peek
      if (hud.pokerKey && hud.pokerKey(e.key)) { e.preventDefault(); return; }
    }
    if (e.key === 'Escape' && app.mode === 'vault') { closeVault(); audio.back(); return; }
    if (e.key === 'Escape') {
      if (panels.isOpen) { panels.close(); audio.back(); return; }
      if (app.mode === 'table') { hud.togglePause(); audio.back(); return; }
    }
    if (app.mode === 'menu' && !panels.isOpen) {
      const r = menu.nav.key(e);
      if (r) { e.preventDefault(); if (r === 'move') audio.hover(); }
    }
    if (app.mode === 'table' && e.key === ' ' && !hud.paused) {
      e.preventDefault();
      hud.primaryAction();
    }
  });

  // ---------------------------------------------------------------- world audio hooks
  renderer.on('lightning', ({ strength }) => audio.thunder(strength));
  renderer.on('flicker', () => audio.flickerBuzz());
  renderer.on('tick', ({ back }) => audio.tick(back));
  renderer.on('camera', ({ index }) => audio.servo(index === 0 ? -0.7 : 0.7));

  // ---------------------------------------------------------------- loop
  let last = performance.now(), t = 0;
  // pre-warm the simulation so smoke & rain are already in motion
  room.noPump = true;
  for (let i = 0; i < 120; i++) { t += 1 / 30; renderer.update(1 / 30, t); room.update(1 / 30, t); }
  room.noPump = false;

  function frame(now) {
    // the first rAF timestamp can predate `last`: never step time backward
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;
    t += dt;
    renderer.update(dt, t);
    room.update(dt, t);
    dealer.update(dt);
    deathCam.update(dt);
    hud.tick();
    if (!dealer.cur && seating.lookAt) seating.lookAt = null;

    // menu idle chatter
    if (app.mode === 'menu' && !app.transitioning) {
      app.idleTimer -= dt;
      if (app.idleTimer <= 0) { app.idleTimer = 28 + Math.random() * 20; if (!panels.isOpen) dealer.say(pick(MENU_LINES.idle)); }
    }

    // title overlay: centered on the splash, top-left in the menu
    const targetAlpha = app.mode === 'splash' ? 1 : app.mode === 'menu' ? 1 : 0;
    app.titleAlpha += (targetAlpha - app.titleAlpha) * Math.min(1, dt * 4);
    if (app.titleAlpha > 0.01) {
      // drawn in layout units onto the overlay, which the pixel pass dithers with the room
      const o = renderer.overlay();
      o.setTransform(SCALE, 0, 0, SCALE, 0, 0);
      o.globalAlpha = app.titleAlpha * (0.94 + Math.random() * 0.06);
      if (app.mode === 'splash') o.drawImage(title, Math.round(240 - title.lw / 2), 58, title.lw, title.lh);
      else o.drawImage(titleSmall, 16, 16, titleSmall.lw, titleSmall.lh);
      o.globalAlpha = 1;
      o.setTransform(1, 0, 0, 1, 0, 0);
    }
    renderer.render();
    deathCam.render(renderer.dctx);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  window.__lastbet.ready = true;
}

boot().catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML('beforeend', `<pre style="color:#c33;position:fixed;top:8px;left:8px;font:12px monospace">The house is closed: ${String(err && err.message || err)}</pre>`);
});
