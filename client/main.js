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
import { getCharacter } from '../shared/characters.js';
import { DeathCam } from './render/deathCam.js';
import { settings } from './core/settings.js';
import { PlayerManager } from './players/playerManager.js';
import { audio } from './audio/audio.js';
import { Network } from './net/network.js';
import { TableSession } from './game/session.js';
import { DealerController } from './dealer/dealerController.js';
import { UIManager } from './ui/ui.js';
import { MainMenu } from './ui/menu.js';
import { Panels } from './ui/panels.js';
import { TableHUD } from './ui/hud.js';
import { DialogueBox } from './ui/dialogue.js';
import { $ } from './ui/dom.js';
import { PHASE, STATUS, TABLE, EMOTES } from '../shared/constants.js';
import { lineDuration } from '../shared/dealerLines.js';

const FONTS = { title: 'Rye, Georgia, serif' };

// Lines the dealer uses outside of a table (menu flavour).
const MENU_LINES = {
  welcome: [{ text: 'Ah. Come in out of the rain.', gesture: 'present' }, { text: 'Another guest. Sit, when you are ready.', gesture: 'point' }],
  play: [{ text: 'Good. Your chair is warm.', gesture: 'point' }, { text: 'Then let us begin.', gesture: 'present' }],
  private: [{ text: 'A private table. Bring friends. Or don\'t.', gesture: 'tilt' }],
  character: [{ text: 'Show me who you are tonight.', gesture: 'lean' }],
  stats: [{ text: 'The ledger remembers everything.', gesture: 'tap' }],
  settings: [{ text: 'Adjust what you like. The room stays the same.', gesture: 'tilt' }],
  idle: [{ text: 'The clock has not moved in years.', gesture: 'tilt' }, { text: 'Rain. Always rain.', gesture: 'idle' }, { text: 'The cameras see you. So do I.', gesture: 'lean' }],
};
const pick = (a) => a[Math.floor(Math.random() * a.length)];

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
  const room = new Room3D(renderer, { seating, dealerView, items, deathCam });
  const hand = room.hand;
  items.hand = hand;
  setPortraitService(new Portraits(renderer.r, room.builder));
  hand.onLand = (index, card) => items.landMine(card);
  hand.onSound = (kind) => {
    if (kind === 'deal') audio.cardDeal(0.15);
    else if (kind === 'peek') audio.cardPeek(0.15);
    else if (kind === 'flip') audio.cardFlip(0.15);
    else if (kind === 'slap') { audio.cardSlap(0.1); renderer.fx.shake = Math.max(renderer.fx.shake, 0.3); }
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
  window.__lastbet = { app, renderer, room, seating, dealerView, dealer, session, players, network, settings, audio, deathCam };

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
    onPrivateCreate: (seats) => enterTable(() => session.createPrivate(seats)),
    onPrivateJoin: (code) => enterTable(() => session.joinPrivate(code)),
    getStatus: () => (session.active ? (session.me ? (STATUS_TEXT[session.me.status] || 'Seated') : 'Seated') : 'In the lobby, dry for now'),
  });
  const STATUS_TEXT = { standing: 'Standing, choosing a chair', waiting: 'Seated, waiting', ready: 'Seated, ready', playing: 'Alive', eliminated: 'Settled', winner: 'Survivor' };
  const hud = new TableHUD({
    ui, session, seating, network,
    onLeave: () => leaveTable(),
    onSettings: () => panels.open('settings'),
  });
  // ---------------------------------------------------------------- your card
  // Look first (bend the corner up), then show it (turn it onto the felt).
  const doPeek = () => {
    const me = session.me;
    if (!me || !me.card || me.revealed || me.status !== STATUS.PLAYING) return;
    hand.peek(0);
    if (!me.peeked) session.peek(0);
  };
  const doFlip = () => {
    const me = session.me;
    if (!me || !me.card || me.revealed || me.status !== STATUS.PLAYING) return;
    if (!me.peeked) { doPeek(); return; }
    if (hud.awaiting !== 'reveal') { doPeek(); return; }
    hand.flip(0);
    session.reveal(0);
  };
  hud.onPeek = doPeek;
  hud.onFlip = doFlip;
  let holdTimer = null;
  const syncHand = (state) => {
    const me = state.players.find((p) => p.id === session.meId);
    if (me) hand.setOwner(me.characterId, getCharacter(me.characterId).look);
    const holding = !!(me && me.seat != null && me.card && me.status === STATUS.PLAYING && state.phase === PHASE.PLAYING);
    if (!holding) { if (!me || !me.card) hand.clear(); return; }
    if (hand.owns(0)) {
      hand.setCard(0, me.card);
      if (me.revealed) hand.flip(0);
      return;
    }
    if (me.revealed) return; // already on the felt
    // a card we never saw dealt (joined late, reconnected): give the deal
    // event a moment to arrive first, then just put it in the hand
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => {
      const m = session.me;
      if (m && m.card && !m.revealed && m.status === STATUS.PLAYING && !hand.owns(0)) hand.hold(0, m.card.hidden ? null : m.card);
    }, 350);
  };
  // click the card in your hand to do the obvious thing
  const toLayout = (e) => {
    const r = renderer.dctx ? renderer.dctx.canvas.getBoundingClientRect() : $('#screen').getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 480, y: ((e.clientY - r.top) / r.height) * 270 };
  };
  const onCard = (e) => app.mode === 'table' && hand.visible && !hud.paused && !e.target.closest('button, input, a, .plate, .my-plate, .panel, .profile-card, #results') && hand.hit(toLayout(e).x, toLayout(e).y) >= 0;
  window.addEventListener('pointerdown', (e) => {
    if (!onCard(e)) return;
    const me = session.me;
    if (!me) return;
    if (!me.peeked || hud.awaiting !== 'reveal') doPeek(); else doFlip();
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
  const refreshPlayer = () => menu.setPlayer(players.profile, players.character, network.platformName);
  refreshPlayer();
  players.on('profile', refreshPlayer);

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
      menu.setNetwork(mode, network.presence, network.notice);
      refreshPlayer();
      network.send('hello', { profile: players.tableProfile() });
      if (network.notice) ui.toast(network.notice, 5000);
      // Reloaded mid-table? Walk straight back in: the authority kept the chair.
      const back = rejoin.get();
      if (back && network.online && app.mode === 'menu') {
        ui.toast('Back to your table...', 2500);
        if (back.kind === 'code' && back.code) enterTable(() => session.joinPrivate(back.code));
        else enterTable(() => session.quickPlay());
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
  network.on('mode', (m) => { menu.setNetwork(m, network.presence, network.notice); if (network.notice) ui.toast(network.notice, 5000); });
  renderer.fx.brightness = 0;
  $('#splash').addEventListener('click', leaveSplash);

  // ---------------------------------------------------------------- menu
  function onMenuAction(action) {
    if (app.mode !== 'menu' || app.transitioning) return;
    if (action === 'play') {
      panels.close();
      dealer.say(pick(MENU_LINES.play));
      const room = network.caps.room;
      if (room && !room.isPublic && network.mode === 'arka') ui.toast(`Joining the table in Arka room ${room.code}.`, 3500);
      return enterTable(() => session.quickPlay());
    }
    menu.setActive(panels.current === action ? null : action);
    panels.open(action);
    if (panels.current) dealer.say(pick(MENU_LINES[action]));
  }

  async function enterTable(join) {
    if (app.transitioning) return;
    app.transitioning = true;
    panels.close();
    await fadeTo(0, 0.45);
    menu.hide();
    app.mode = 'table';
    room.setMode('table');
    seating.setTable({ seats: TABLE.QUICKPLAY_SEATS, players: [] });
    items.onClear(); hand.clear();
    join();
    await new Promise((r) => setTimeout(r, 250));
    await lightsOn();
    hud.show();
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
    hud.hide();
    dealer.clear();
    audio.setTension(0);
    seating.setTable({ seats: TABLE.QUICKPLAY_SEATS, players: [] });
    items.onClear(); hand.clear();
    app.mode = 'menu';
    room.setMode('menu');
    menu.show();
    await lightsOn();
    app.transitioning = false;
  }

  // ---------------------------------------------------------------- session → world
  session.on('joined', (info) => {
    if (network.online) rejoin.set(info.isPrivate && network.mode === 'server' ? { kind: 'code', code: info.code } : { kind: 'quick' });
    if (info.isPrivate && info.code && info.code !== 'SOLO' && info.code !== 'LOCAL') ui.toast(`Table code: ${info.code} — share it with those you trust.`, 5000);
  });
  session.on('error', (msg) => {
    ui.toast(msg);
    if (app.mode === 'table' && !session.active) leaveTable();
  });
  session.on('state', (state) => {
    // the night is over and the table reset: leave the cameras, come back to the room
    if (deathCam.active && (state.phase === PHASE.LOBBY || state.phase === PHASE.COUNTDOWN)) deathCam.stop();
    seating.setTable({ seats: state.seats, players: state.players, meId: session.meId });
    items.syncState(state, session.meId);
    syncHand(state);
    hud.render(state);
    if (state.phase === PHASE.LOBBY && hud.consumeRematch()) {
      const me = state.players.find((p) => p.id === session.meId);
      if (me && me.seat != null && !me.ready) session.setReady(true);
    }
  });
  const seatPan = (seat) => {
    const p = seat != null ? seating.seatScreenPoint(seat, 'body') : null;
    return p ? (p.x - 240) / 240 : 0;
  };
  session.on('event', (e) => {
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
      case 'emote':
        seating.emote(e.playerId, e.kind);
        hud.showEmote(e);
        if (e.kind === 'knock') setTimeout(() => audio.knock(seatPan(e.seat)), 120);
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
        items.onDeal(e.order);
        const mine = seating.fpSeated ? e.order.indexOf(seating.meSeat) : -1;
        if (mine >= 0) hand.deal(0, mine * 0.18);
        e.order.forEach((seat, i) => i !== mine && setTimeout(() => audio.cardDeal(seatPan(seat)), i * 180));
        break;
      }
      case 'peek':
        if (e.playerId !== session.meId) {
          seating.peek(e.playerId);
          items.onPeek(e.seat);
          setTimeout(() => audio.cardPeek(seatPan(e.seat) * 0.8), 350);
        }
        break;
      case 'clear': hand.clear(); break;
      case 'awaiting':
        hud.setAwaiting(e.action);
        audio.setTension(e.action === 'reveal' ? 0.7 : 0);
        break;
      case 'reveal':
        if (e.playerId === session.meId && hand.owns(0)) { hand.setCard(0, e.card); hand.flip(0); } // the hand plays its own sounds
        else audio.cardFlip(seatPan(e.seat));
        break;
      case 'payout':
        items.onPayout(e.seat); audio.chips(10, seatPan(e.seat));
        break;
      case 'eliminated': {
        if (e.playerId === session.meId) {
          // you: the shot, the blood, the flicker, then the security cameras
          audio.elimination();
          audio.heartbeat(4);
          renderer.fx.shake = 1.4;
          renderer.hurt = 1;
          hud.setAwaiting(null);
          deathCam.start();
          break;
        }
        setTimeout(() => {
          renderer.blackout(0.04, 0.5);
          renderer.fx.shake = 1;
          audio.elimination();
          dealerView.stare(1);
        }, 400);
        break;
      }
      case 'winner': audio.winner(); break;
      case 'game_over': {
        const me = e.results.find((r) => r.playerId === session.meId);
        if (me) {
          const won = me.place === 1;
          const result = { won, place: me.place || e.results.length, players: e.results.length, rounds: me.rounds, balance: me.balance };
          players.recordGame(result);
          setTimeout(() => app.mode === 'table' && hud.showResults(result), 1800);
        }
        break;
      }
      default: break;
    }
  });

  // ---------------------------------------------------------------- input
  window.addEventListener('keydown', (e) => {
    if (e.target && e.target.tagName === 'INPUT') return;
    if (app.mode === 'splash') { e.preventDefault(); leaveSplash(); return; }
    if (app.mode === 'table' && deathCam.inCamera && !hud.paused && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault(); deathCam.switchCam(e.key === 'ArrowLeft' ? -1 : 1); return;
    }
    if (app.mode === 'table' && !hud.paused && !panels.isOpen && session.active && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.key === 'Enter' || e.key === 't' || e.key === 'T') { e.preventDefault(); hud.focusChat(); return; }
      const n = Number(e.key);
      if (n >= 1 && n <= EMOTES.length) { e.preventDefault(); session.emote(EMOTES[n - 1].id); return; }
      if ((e.key === 'l' || e.key === 'L') && session.me && session.me.seat != null) { e.preventDefault(); session.lean(!session.me.lean); return; }
    }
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
    if (hand.holding) { const m = session.me; if (m && m.card && !m.card.hidden) hand.setCard(0, m.card); }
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
