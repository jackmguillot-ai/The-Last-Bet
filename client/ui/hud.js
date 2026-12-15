// TableHUD: everything drawn over the room while at a table: the lobby
// (room code, host, counts, chairs, ready status, host tools), nameplates,
// chat + speech bubbles, and the in-game actions.
// It only ever *asks* the authority for things through the session; what
// it shows comes from the synchronized state.
import { $, h, money, ordinal } from './dom.js';
import { getCharacter } from '../../shared/characters.js';
import { PHASE, STATUS, STATUS_LABEL, TABLE, cardLabel } from '../../shared/constants.js';
import { GAMES, getGame, minSeatsFor } from '../../shared/games/registry.js';
import { paintPortrait } from './portrait.js';
import { bestHand, madeHand } from '../../shared/games/holdem.js';
import { HouseHUD } from './houseHud.js';
import { ChamberHUD } from './chamberHud.js';

const LOBBY_PHASES = new Set([PHASE.LOBBY, PHASE.ENDED]);
// what a hold'em move reads as, on a plate or over a head
const MOVE_LABEL = { sb: 'SMALL BLIND', bb: 'BIG BLIND', check: 'CHECK', call: 'CALL', bet: 'BET', raise: 'RAISE', allin: 'ALL IN', fold: 'FOLD' };
const cardTag = (c, cls = '') => h('span', { class: 'card-tag ' + cls + (/[♥♦]/.test(cardLabel(c)) ? ' red' : '') }, cardLabel(c));

export class TableHUD {
  constructor({ ui, session, seating, network, onLeave, onSettings, onRank }) {
    Object.assign(this, { ui, session, seating, network, onLeave, onSettings, onRank });
    this.el = $('#hud');
    this.plates = $('#plates');
    this.myPlate = $('#my-plate');
    this.actions = $('#hud-actions');
    this.results = $('#results');
    this.pause = $('#pause');
    this.card = $('#profile-card');
    this.info = $('#lobby-info');
    this.bubbles = $('#bubbles');
    this.chatLog = $('#chat-log');
    this.chatInput = $('#chat-input');
    this.chatBox = $('#chat');
    this.chart = $('#table-chart');
    // where the pointer is (a hover card whose name was rebuilt under the
    // pointer never hears a mouseleave: tick() checks what is really under it)
    this._mouse = null;
    window.addEventListener('mousemove', (e) => { this._mouse = { x: e.clientX, y: e.clientY }; }, { passive: true });
    this.card.addEventListener('mouseenter', () => clearTimeout(this._cardHide));
    this.card.addEventListener('mouseleave', () => { if (!this._cardPinned) this._softHide(); });
    this.state = null;
    this.awaiting = null;
    this.awaitEnd = 0;
    this.countdownEnd = 0;
    this.hostOpen = false;
    this.gameOpen = false;
    this.lastChatId = -1;
    this._wantRematch = false;
    // hold'em
    this.pokerBar = $('#poker-bar');
    this.handResult = $('#hand-result');
    this.turnEnd = 0;          // local deadline of whoever is on the clock
    this._turnId = null;
    this.raiseTo = 0;          // what the raise slider is set to (kept across re-renders)
    this._raiseFor = null;     // the turn the slider was set up for
    this._sentTurn = null;     // the turn we already answered (no double sends)
    this._resultHand = null;   // the hand the result banner is showing
    this._payLines = [];
    // baccarat and blackjack
    this.house = new HouseHUD(this);
    // THE CHAMBER
    this.chamber = new ChamberHUD(this);

    $('#hud-menu').addEventListener('click', () => this.togglePause());
    this.rankBtn = $('#hud-rank');
    this.rankBtn.addEventListener('click', (e) => { e.stopPropagation(); this.onRank && this.onRank(); });
    this.pause.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pause]');
      if (!b) { if (e.target === this.pause) this.togglePause(false); return; }
      const a = b.dataset.pause;
      if (a === 'resume') this.togglePause(false);
      if (a === 'settings') { this.togglePause(false); this.onSettings(); }
      if (a === 'leave') { this.togglePause(false); this.onLeave(); }
    });
    this.el.addEventListener('click', (e) => {
      if (!e.target.closest('.plate, .my-plate, .profile-card, .tc-name')) this.hideCard();
      if (!e.target.closest('.host-tools, .game-pick')) {
        if (this.gameOpen) { this.gameOpen = false; this._renderInfo(); }
      }
    });

    // ---- chat
    this.chatInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        const text = this.chatInput.value.trim();
        if (text) this.session.chat(text);
        this.chatInput.value = '';
        this.chatInput.blur();
      } else if (e.key === 'Escape') {
        this.chatInput.value = '';
        this.chatInput.blur();
      }
    });
    this.chatInput.addEventListener('focus', () => this.chatBox.classList.add('active'));
    this.chatInput.addEventListener('blur', () => this.chatBox.classList.remove('active'));
  }

  // The death sequence: hide the living's HUD while the blood runs, then
  // show the camera controls once you're watching from the security feed.
  setDeathStage(stage, camName) {
    this.el.classList.toggle('dying', stage === 'blood' || stage === 'flicker');
    this.el.classList.toggle('on-camera', stage === 'cam');
    $('#cam-bar').classList.toggle('hidden', stage !== 'cam');
    if (camName) $('#cam-name').textContent = camName;
    if (stage) { this.hideCard(); this.bubbles.innerHTML = ''; }
  }
  setCamName(name) { $('#cam-name').textContent = name; }
  show() { this.el.classList.remove('hidden'); }
  hide() {
    this.el.classList.add('hidden');
    this.togglePause(false); this.hideCard();
    this.results.classList.add('hidden');
    this.clearHandResult();
    this.pokerBar.classList.add('hidden');
    this._actionsKey = null;
    this.bubbles.innerHTML = '';
    this.chatLog.innerHTML = '';
    this.lastChatId = -1;
    this.hostOpen = this.gameOpen = false;
    this.state = null;
    this.setDeathStage(null);
    this.house.clearAnnounce();
    this.chamber.clear();
  }
  // rebuild the controls now (a chip picked up, a move sent)
  refreshActions() { this._actionsKey = null; if (this.state) this.renderActions(this.state, this.me); }
  get visible() { return !this.el.classList.contains('hidden'); }
  togglePause(force) {
    const show = force ?? this.pause.classList.contains('hidden');
    this.pause.classList.toggle('hidden', !show);
  }
  // the leaderboard button shows where you stand among those online
  setRank(lb) {
    const list = (lb && lb.entries) || [];
    const i = list.findIndex((e) => e.me);
    this.rankBtn.textContent = i >= 0 && list.length > 1 ? `♛ ${i + 1} OF ${list.length}` : '♛ RANK';
  }
  get paused() { return !this.pause.classList.contains('hidden'); }
  focusChat() { this.chatInput.focus(); }

  get me() { return this.state ? this.state.players.find((p) => p.id === this.session.meId) : null; }

  // ------------------------------------------------------------------ render
  render(state) {
    const prevPhase = this.state && this.state.phase;
    this.state = state;
    if (!state) return;
    // times arrive as "ms left"; turn them into local deadlines
    this.countdownEnd = state.phase === PHASE.COUNTDOWN ? performance.now() + (state.countdownLeft || 0) : 0;
    if (state.awaiting) { this.awaiting = state.awaiting.action; this.awaitEnd = performance.now() + (state.awaiting.left || 0); }
    else if (state.phase !== PHASE.PLAYING) { this.awaiting = null; this.awaitEnd = 0; }
    if (state.phase !== prevPhase) { this.hostOpen = this.hostOpen && LOBBY_PHASES.has(state.phase); this.gameOpen = false; }
    this.house.onState(state, this.me);
    this.chamber.onState(state, this.me);
    const houseOn = !!(state.baccarat || state.blackjack || state.shells);
    const pk = state.poker;
    const turn = pk && pk.turn;
    if (turn) {
      const end = performance.now() + (turn.left || 0);
      if (turn.turnId !== this._turnId || Math.abs(end - this.turnEnd) > 800) this.turnEnd = end;
      this._turnId = turn.turnId;
    } else { this._turnId = null; this.turnEnd = 0; }
    // joined (or came back) between hands: show how the last one went
    if (pk && pk.result && pk.next && !turn && pk.result.handNo !== this._resultHand && state.phase === PHASE.PLAYING) this.showHandResult(pk.result);
    if ((!pk && !houseOn) || state.phase !== PHASE.PLAYING) this.clearHandResult();

    // once the table has reset, let the results card fade out on its own
    if (state.phase === PHASE.LOBBY && !this.results.classList.contains('hidden') && !this._resultsTimer) {
      const wait = Math.max(0, 7000 - (performance.now() - (this._resultsAt || 0)));
      this._resultsTimer = setTimeout(() => { this._resultsTimer = null; this.results.classList.add('hidden'); }, wait);
    }
    const me = this.me;
    $('#hud-table').textContent = this._tableLabel(state);
    this._renderPhase();
    this._renderInfo();
    this._renderPlates(state, me);
    this._renderChart(state, me);
    this._renderMyPlate(state, me);
    this._renderChat(state);
    this._renderPokerBar(state);
    this.renderActions(state, me);
  }

  _tableLabel(state) {
    const caps = this.network.caps || {};
    const name = state.name && !/^PRIVATE/.test(state.name) ? state.name + ' · ' : '';
    if (caps.kind === 'offline') return state.isPrivate ? 'PRIVATE TABLE · OFFLINE' : name + 'OFFLINE';
    if (!state.isPrivate) return name + (caps.kind === 'arka' || caps.kind === 'arka-test' ? 'PUBLIC · ARKA' : 'PUBLIC');
    if (state.code === 'SOLO') return 'PRIVATE TABLE · OFFLINE';
    return `${name}PRIVATE · ${state.code || '—'}`;
  }

  _counts(state) {
    const seated = state.players.filter((p) => p.seat != null);
    return {
      seated, room: state.players.length,
      humans: state.players.filter((p) => !p.isBot).length,
      ready: seated.filter((p) => p.ready).length,
      standing: state.players.filter((p) => p.seat == null),
    };
  }

  // Phase line; also called every frame for the live countdown / timers.
  _renderPhase() {
    const state = this.state;
    if (!state) return;
    const c = this._counts(state);
    let phase = '';
    switch (state.phase) {
      case PHASE.LOBBY: phase = `${c.seated.length}/${state.seats} seated · ${c.ready} ready · ${c.room} in the room`; break;
      case PHASE.COUNTDOWN: phase = `The doors lock in ${Math.max(1, Math.ceil((this.countdownEnd - performance.now()) / 1000))}...`; break;
      case PHASE.INTRO: phase = 'The house explains itself'; break;
      case PHASE.PLAYING:
        if (this.house.phaseText(state)) phase = this.house.phaseText(state);
        else if (this.chamber.phaseText(state)) phase = this.chamber.phaseText(state);
        else if (state.poker) {
          const pk = state.poker;
          phase = pk.handNo ? `Hand ${pk.handNo} · Blinds ${money(pk.sb)}/${money(pk.bb)}` : 'The cards come out';
        } else phase = `Round ${state.round} · Ante ${money(state.ante)} · Pot ${money(state.pot)}`;
        break;
      case PHASE.ENDED: phase = 'The night is over'; break;
    }
    const el = $('#hud-phase');
    if (el.textContent !== phase) el.textContent = phase;
    const btn = this.actions.querySelector('[data-timer]');
    if (btn && this.awaitEnd) {
      const s = Math.max(0, Math.ceil((this.awaitEnd - performance.now()) / 1000));
      const txt = `${btn.dataset.timer} · ${s}`;
      if (btn.textContent !== txt) btn.textContent = txt;
    }
    // hold'em: the clock of whoever is to act (blackjack: your own)
    const turnEnd = this.turnEnd || this.house.turnEnd;
    if (turnEnd) {
      const s = Math.max(0, Math.ceil((turnEnd - performance.now()) / 1000));
      for (const el of this.actions.querySelectorAll('[data-clock]')) {
        const txt = `${el.dataset.clock} · ${s}s`;
        if (el.textContent !== txt) el.textContent = txt;
        el.classList.toggle('urgent', s <= 5);
      }
    }
  }
  tick() {
    if (!this.visible || !this.state) return;
    this._renderPhase();
    this.chamber.tick();
    this._placePlates();
    this._checkHover();
  }
  // a hover card (not pinned) stays only while the pointer is on its name or on the card
  _checkHover() {
    if (this._cardPinned || this.card.classList.contains('hidden') || !this._mouse || !this._cardFor) return;
    const el = document.elementFromPoint(this._mouse.x, this._mouse.y);
    const on = el && (el.closest('.profile-card') || (el.closest('.tc-name, .plate.name') && (el.closest('[data-player]') || {}).dataset?.player === this._cardFor));
    if (!on) { if (!this._cardHide) this._softHide(); }
    else { clearTimeout(this._cardHide); this._cardHide = null; }
  }

  // Nameplates ride the heads: your view turns (arrow keys, parallax), so
  // every frame they are put back over their chairs, and hidden while a
  // chair is behind you or off the edge of the screen.
  _placePlates() {
    if (!this.seating.pointFor) return;
    let any = false;
    for (const el of this.plates.children) {
      if (el.dataset.fixed) continue;
      const seat = Number(el.dataset.seat);
      if (!Number.isFinite(seat)) continue;
      const p = this.seating.pointFor('S' + seat, 'plate');
      const off = p.behind || p.x < -40 || p.x > 520 || p.y > 300;
      el.style.visibility = off ? 'hidden' : '';
      if (off) continue;
      el.style.left = `${Math.round(p.x)}px`;
      el.style.top = `${Math.round(Math.max(30, p.y))}px`;
      any = true;
    }
    if (any) this._separatePlates();
  }

  // ---- lobby info block (top-left): host, counts, game, standing, tools
  // Built aside and swapped in only when what it says changes, so a click on
  // one of its buttons is never lost to a state update arriving mid-click.
  _renderInfo() {
    const state = this.state, I = h('div');
    if (!state) return;
    const me = this.me;
    const caps = this.network.caps || {};
    const c = this._counts(state);
    const host = state.players.find((p) => p.id === state.hostId);
    const isHost = !!me && state.hostId === me.id;
    const lobby = LOBBY_PHASES.has(state.phase);
    this.info.classList.toggle('hidden', !lobby && state.phase !== PHASE.COUNTDOWN);
    const line = (label, value, cls = '') => h('div', { class: 'li-row ' + cls }, h('span', { class: 'li-l' }, label), h('span', { class: 'li-v' }, value));
    if (state.name) I.append(line('TABLE', state.name, 'table-name'));
    I.append(line('HOST', host ? host.username + (host.id === me?.id ? ' (you)' : '') + (host.connected ? '' : ' · away') : '—'));
    const bots = c.room - c.humans;
    I.append(line('PLAYERS', `${c.humans} player${c.humans === 1 ? '' : 's'}${bots ? ` + ${bots} house` : ''}`));
    const g = getGame(state.game) || GAMES[0];
    if (isHost && state.isPrivate && lobby) {
      const pick = h('div', { class: 'game-pick' + (this.gameOpen ? ' open' : '') });
      pick.append(h('button', { class: 'li-link', onclick: (e) => { e.stopPropagation(); this.gameOpen = !this.gameOpen; this._renderInfo(); } }, `${g.name.toUpperCase()} ▾`));
      if (this.gameOpen) {
        const list = h('div', { class: 'game-list' });
        for (const gm of GAMES) {
          const locked = gm.status !== 'ready';
          list.append(h('button', {
            class: 'game-opt' + (gm.id === state.game ? ' selected' : '') + (locked ? ' locked' : ''),
            disabled: locked, title: gm.subtitle,
            onclick: (e) => { e.stopPropagation(); this.gameOpen = false; this.session.selectGame(gm.id); this._renderInfo(); },
          }, gm.name.toUpperCase(), locked ? h('span', { class: 'lock' }, 'LOCKED') : null));
        }
        pick.append(list);
      }
      I.append(h('div', { class: 'li-row' }, h('span', { class: 'li-l' }, 'GAME'), pick));
    } else {
      I.append(line('GAME', g.name.toUpperCase()));
    }
    if (c.standing.length) {
      I.append(line('STANDING', c.standing.map((p) => p.username + (p.connected ? '' : '·away')).join(', '), 'standing'));
    }
    // room tools: copy code / invite
    const tools = h('div', { class: 'li-tools' });
    const code = state.isPrivate && state.code && state.code !== 'SOLO' && state.code !== 'LOCAL' ? state.code : null;
    if (code) tools.append(h('button', { class: 'btn tiny', onclick: (e) => { e.stopPropagation(); this._copy(code); } }, 'COPY CODE'));
    if (caps.invite) tools.append(h('button', { class: 'btn tiny', onclick: async (e) => { e.stopPropagation(); const r = await this.network.invite(); if (r && r.done) this.ui.toast('Invitation sent.'); } }, 'INVITE FRIENDS'));
    if (isHost && state.isPrivate && lobby) {
      tools.append(h('button', { class: 'btn tiny' + (this.hostOpen ? ' selected' : ''), onclick: (e) => { e.stopPropagation(); this.hostOpen = !this.hostOpen; this._renderInfo(); } }, 'HOST TOOLS ' + (this.hostOpen ? '▴' : '▾')));
    }
    if (tools.children.length) I.append(tools);
    if (isHost && state.isPrivate && lobby && this.hostOpen) I.append(this._hostTools(state, c));
    if (caps.kind === 'offline' && lobby) I.append(h('div', { class: 'li-note' }, 'Offline: no one else is here. The chairs are filled by HOUSE players.'));
    else if (!state.isPrivate && lobby) I.append(h('div', { class: 'li-note' }, 'Public table: it begins when every seated player is ready.'));
    const key = I.innerHTML;
    if (key === this._infoKey && this.info.children.length) return;
    this._infoKey = key;
    this.info.replaceChildren(...I.childNodes);
  }

  _hostTools(state, c) {
    const S = this.session;
    const maxSeat = Math.max(-1, ...c.seated.map((p) => p.seat));
    const box = h('div', { class: 'host-tools' });
    box.append(h('div', { class: 'ht-row' },
      h('span', { class: 'li-l' }, 'CHAIRS'),
      h('button', { class: 'btn tiny', disabled: state.seats <= Math.max(TABLE.MIN_SEATS, maxSeat + 1), onclick: (e) => { e.stopPropagation(); S.setSeats(state.seats - 1); } }, '−'),
      h('span', { class: 'ht-n' }, String(state.seats)),
      h('button', { class: 'btn tiny', disabled: state.seats >= TABLE.MAX_SEATS, onclick: (e) => { e.stopPropagation(); S.setSeats(state.seats + 1); } }, '+')));
    if (state.allowBots) {
      box.append(h('div', { class: 'ht-row' },
        h('span', { class: 'li-l' }, 'HOUSE'),
        h('button', { class: 'btn tiny', disabled: c.seated.length >= state.seats, title: 'Seat a house player (clearly labelled HOUSE)', onclick: (e) => { e.stopPropagation(); S.addBot(); } }, '+ HOUSE'),
        h('button', { class: 'btn tiny', disabled: !state.players.some((p) => p.isBot), onclick: (e) => { e.stopPropagation(); S.removeBot(null); } }, '− HOUSE')));
    }
    box.append(h('div', { class: 'li-note' }, 'Click a seated player to ask them to stand.'));
    return box;
  }

  async _copy(code) {
    try { await navigator.clipboard.writeText(code); this.ui.toast(`Code ${code} copied.`); }
    catch { this.ui.toast(`The code is ${code}.`); }
  }

  // ---- nameplates and open chairs
  // The plates are rebuilt only when what they say changes (state arrives
  // often; a plate swapped out from under the pointer would eat the click).
  // Where they sit is _placePlates()'s job, every frame.
  _renderPlates(state, me) {
    const nodes = [];
    const lobby = LOBBY_PHASES.has(state.phase);
    const mySeated = me && me.seat != null;
    const anchors = this.seating.nameplateAnchors();
    // standing viewer at a full table: the chair "under the camera" is someone else's
    if (me && me.seat == null) {
      const under = state.players.find((p) => p.seat === this.seating.meSeat);
      if (under) anchors.push({ seat: under.seat, player: under, x: 240, y: 246, scale: 1, fixed: true });
      else if (this.seating.meSeat < state.seats) anchors.push({ seat: this.seating.meSeat, player: null, x: 240, y: 232, scale: 1, here: true, fixed: true });
    }
    for (const a of anchors) {
      const p = a.player;
      const style = { left: `${Math.round(a.x)}px`, top: `${Math.round(Math.max(30, a.y))}px` };
      const fixed = a.fixed ? '1' : undefined;
      if (!p) {
        if (!lobby || !me) continue;
        nodes.push(h('button', {
          class: 'plate empty take', style, 'data-seat': a.seat, 'data-fixed': fixed,
          onclick: (e) => { e.stopPropagation(); this.session.sit(a.seat); },
        }, h('div', { class: 'pn' }, a.here ? 'TAKE THIS SEAT' : mySeated ? 'MOVE HERE' : 'TAKE SEAT'), h('div', { class: 'ps' }, `CHAIR ${a.seat + 1}`)));
        continue;
      }
      // just the name, above the head (the chart, top left, carries the rest)
      const L = this._line(state, p, me);
      const plate = h('div', { class: ['plate', 'name', ...L.cls].join(' '), style, 'data-player': p.id, 'data-seat': a.seat, 'data-fixed': fixed }, p.username);
      this._hoverCard(plate, p.id, () => { const r = this._vrect(plate); return r.x1 + 158 < 480 ? { left: r.x1 + 4, top: r.y0 - 8 } : { left: r.x0 - 154, top: r.y0 - 8 }; });
      nodes.push(plate);
    }
    const key = nodes.map((n) => n.outerHTML.replace(/ style="[^"]*"/g, '')).join('');
    if (key === this._platesKey && this.plates.children.length === nodes.length) return;
    this._platesKey = key;
    this.plates.replaceChildren(...nodes);
    this._placePlates();
    this._separatePlates();
  }

  // ---- what one seated player's line says: the chart (top left) and the
  // name over their head both read it
  _line(state, p, me) {
    const lobby = LOBBY_PHASES.has(state.phase);
    const own = !!me && p.id === me.id;
    const pk = !lobby && state.poker && state.poker.handNo ? state.poker : null;
    const ps = pk ? pk.seats.find((s) => s.playerId === p.id) : null;
    const pkClock = !!(pk && pk.turn && pk.turn.playerId === p.id);
    const wonHand = !!(pk && pk.result && !pk.turn && pk.result.winners.some((w) => w.playerId === p.id));
    let st = !p.connected ? 'AWAY' : p.status === STATUS.ELIMINATED ? 'DEAD' : lobby ? (p.ready ? '✓ READY' : '') : '';
    if (ps && p.connected) {
      const took = wonHand ? pk.result.winners.filter((w) => w.playerId === p.id).reduce((m, w) => m + w.amount, 0) : 0;
      if (pkClock) st = 'TO ACT';
      else if (took) st = `TAKES ${money(took)}`;
      else if (ps.folded) st = 'FOLDED';
      else if (pk.next) st = p.handName || '';
      else if (ps.allIn) st = `ALL IN ${money(ps.committed)}`;
      else if (ps.lastAction) st = ({ sb: 'SB', bb: 'BB' }[ps.lastAction] || MOVE_LABEL[ps.lastAction]) + (ps.bet > 0 && ps.lastAction !== 'check' ? ' ' + money(ps.bet) : '');
      else st = ps.bet > 0 ? `IN ${money(ps.bet)}` : '';
    }
    // baccarat / blackjack: what they have down, what they are doing, how it went
    const hp = !lobby && state.phase === PHASE.PLAYING ? this.house.plate(state, p) : null;
    if (hp && p.connected && p.status !== STATUS.ELIMINATED) st = hp.text.replace(/^▶ /, '');
    // THE CHAMBER: lives, the bid after the reveal, the gun, EXPOSED
    const cp = !lobby && state.phase === PHASE.PLAYING ? this.chamber.plate(state, p) : null;
    if (cp && p.connected) st = cp.text;
    const onClock = pkClock || !!(hp && hp.cls.includes('turn')) || !!(cp && cp.cls.includes('turn'));
    const timer = pkClock ? { id: pk.turn.turnId, left: Math.max(100, this.turnEnd - performance.now()) }
      : hp && hp.timer && hp.timer.id != null ? hp.timer : cp && cp.timer ? cp.timer : null;
    // the cards in front of them, as this viewer may see them
    const cards = [];
    const face = (c, show) => cards.push(c && !c.hidden && show ? { c } : { back: true });
    if (ps && !ps.folded) {
      const looked = own && !!(me.peeked || (me.revealedCards || []).some(Boolean));
      const cs = (own ? me.cards : p.cards) || [];
      const rev = (own ? me.revealedCards : p.revealedCards) || [];
      for (let i = 0; i < 2; i++) face(cs[i], looked || !!rev[i]);
    } else if (hp && hp.cards) {
      hp.cards.forEach((cs, j) => { if (j) cards.push({ gap: true }); cs.forEach((c) => face(c, true)); });
    } else if (!pk && !hp && !lobby && p.card) {
      face(own ? me.card : p.card, p.revealed || (own && (me.peeked || me.revealed)));
    }
    const cls = [...(cp ? cp.cls.filter((c) => c !== 'turn' && c !== 'eliminated' && c !== 'winner') : []), p.status === STATUS.ELIMINATED && 'eliminated', (p.status === STATUS.WINNER || wonHand || (hp && hp.cls.includes('winner'))) && 'winner',
      !p.connected && 'away', ps && ps.folded && 'folded', ps && ps.allIn && 'all-in', onClock && 'turn', own && 'me'].filter(Boolean);
    const pos = pk && p.seat != null ? [p.seat === pk.buttonSeat && 'D', p.seat === pk.sbSeat && 'SB', p.seat === pk.bbSeat && 'BB'].filter(Boolean).join('·') : cp ? cp.tag : '';
    return { st, cls, cards, onClock, timer, pos, move: ps && ps.lastAction && !pkClock ? ps.lastAction : null, marks: cp ? cp.marks : null, exposed: !!(cp && cp.exposed), chips: cp ? cp.chips : null };
  }

  // a box in virtual (480 x 270) pixels
  _vrect(el) {
    const host = this.el.getBoundingClientRect(), r = el.getBoundingClientRect();
    const k = host.width / 480 || 1;
    return { x0: (r.left - host.left) / k, y0: (r.top - host.top) / k, x1: (r.right - host.left) / k, y1: (r.bottom - host.top) / k };
  }
  // hovering a name shows who they are; a click pins the card (the host's
  // "ask to stand" lives on it); leaving lets it go
  _hoverCard(el, id, where) {
    const open = (pin) => {
      const cur = this.state && this.state.players.find((x) => x.id === id);
      if (!cur) return;
      clearTimeout(this._cardHide); this._cardHide = null;
      const at = where();
      this.showCard(cur, 0, 0, at);
      this._cardFor = id;
      if (pin) this._cardPinned = id;
    };
    el.addEventListener('mouseenter', () => { if (!this._cardPinned || this._cardPinned === id) open(false); });
    el.addEventListener('mouseleave', () => { if (this._cardPinned !== id) this._softHide(); });
    el.addEventListener('click', (e) => { e.stopPropagation(); if (this._cardPinned === id) { this._cardPinned = null; this.hideCard(); } else { this._cardPinned = null; open(true); } });
  }
  _softHide() { clearTimeout(this._cardHide); this._cardHide = setTimeout(() => { this._cardHide = null; if (!this._cardPinned) this.hideCard(); }, 160); }

  // ---- the table chart (top left): everyone in chair order, their money
  // and their cards; the one on the clock has a flashing box round the name
  _renderChart(state, me) {
    const seated = state.players.filter((p) => p.seat != null).sort((a, b) => a.seat - b.seat);
    const show = seated.length > 0 && !this.el.classList.contains('on-camera');
    this.chart.classList.toggle('hidden', !show);
    this.chart.classList.toggle('chamber-on', !!state.chamber);
    if (!show) { this._chartKey = null; this.chart.innerHTML = ''; return; }
    const rows = seated.map((p) => {
      const L = this._line(state, p, me);
      const cards = L.cards.length ? h('span', { class: 'tc-cards' }, L.cards.map((x) => x.gap ? h('span', { class: 'tc-gap' }, '|') : x.back ? h('span', { class: 'card-tag back' }, ' ') : cardTag(x.c))) : h('span', { class: 'tc-cards' });
      // two short lines per chair, kept in the top-left corner:
      //   seat · name [GUN|EXPOSED] ........ money
      //          lives / cards · HOUSE · what they are doing
      return h('div', { class: ['tc-row', ...L.cls].join(' '), 'data-player': p.id, 'data-seat': p.seat },
        h('span', { class: 'tc-seat' }, String(p.seat + 1)),
        h('span', { class: 'tc-name', title: p.username }, h('span', { class: 'tc-nm' }, p.username), L.pos ? h('i', { class: 'tc-tag' + (L.pos === 'GUN' ? ' gun' : '') }, L.pos) : null,
          L.exposed ? h('i', { class: 'tc-tag exposed' }, 'EXPOSED') : null,
          L.timer ? h('span', { class: 'tc-timer', 'data-tid': L.timer.id, style: { animationDuration: `${Math.max(0.1, L.timer.left / 1000)}s` } }) : null),
        h('span', { class: 'tc-money' }, money(L.chips != null ? L.chips : p.balance)),
        h('span', { class: 'tc-sub' },
          L.marks ? h('span', { class: 'tc-lives', title: 'lives' }, L.marks) : cards,
          p.isBot ? h('i', { class: 'tc-tag house' }, 'HOUSE') : null,
          h('span', { class: 'tc-st' + (L.move ? ' mv-' + L.move : ''), title: L.st }, L.st || '')));
    });
    const key = rows.map((n) => n.outerHTML.replace(/ style="[^"]*"/g, '')).join('');
    if (key === this._chartKey && this.chart.children.length === rows.length) return;
    this._chartKey = key;
    for (const r of rows) {
      const nm = r.querySelector('.tc-name');
      this._hoverCard(nm, r.dataset.player, () => { const b = this._vrect(nm), c = this._vrect(this.chart); return { left: c.x1 + 4, top: b.y0 - 4 }; });
    }
    this.chart.replaceChildren(...rows);
  }

  _renderMyPlate(state, me) {
    this.myPlate.innerHTML = '';
    if (!me) return;
    const cv = h('canvas', { width: 24, height: 24 });
    paintPortrait(cv, me.characterId, 24, { sheet: me.status === STATUS.ELIMINATED });
    const isHost = state.hostId === me.id && state.isPrivate;
    let st = STATUS_LABEL[me.status] || me.status;
    if (state.phase === PHASE.PLAYING && state.poker && !state.poker.handNo) st = 'BUY-IN ' + money(me.balance);
    if (me.seat != null && LOBBY_PHASES.has(state.phase)) st = `CHAIR ${me.seat + 1} · ${me.ready ? '✓ READY' : 'NOT READY'}`;
    const pk = state.phase === PHASE.PLAYING && state.poker && state.poker.handNo ? state.poker : null;
    const seat = pk ? pk.seats.find((s) => s.playerId === me.id) : null;
    // your hole cards show here only once you have looked at them (or shown them)
    const looked = !!(me.peeked || (me.revealedCards || []).some(Boolean));
    const hole = seat && me.cards && looked ? me.cards.filter((c) => c && !c.hidden) : [];
    let pb = money(me.balance);
    if (pk) {
      if (seat && seat.bet > 0) pb += `  ·  in ${money(seat.bet)}`;
      if (seat && seat.folded) st = 'FOLDED';
      else if (hole.length === 2) {
        const all = [...hole, ...(pk.board || [])];
        st = (all.length >= 5 ? bestHand(all) : madeHand(all)).name.toUpperCase();
        if (seat.allIn) st = 'ALL IN · ' + st;
      } else if (seat && me.cards && me.cards.length && !looked) st = 'LOOK AT YOUR CARDS [P]';
      else if (!seat) st = me.seat == null ? 'WATCHING' : 'SITTING OUT';
    }
    const hl = state.phase === PHASE.PLAYING ? this.house.myLine(state, me) || this.chamber.myLine(state, me) : null;
    let houseCards = null;
    if (hl) {
      pb = hl.pb; st = hl.st;
      if (hl.cards && hl.cards.some((x) => x.cards.length)) {
        houseCards = h('div', { class: 'my-cards bj-mine' }, hl.cards.map((x) => h('div', { class: 'bj-hand' + (x.active ? ' active' : '') + (x.bust ? ' folded' : '') }, x.cards.map((c) => cardTag(c, 'big')))));
      }
    }
    this.myPlate.append(cv, h('div', {},
      h('div', { class: 'pn' }, me.username + (isHost ? ' ◆ HOST' : '')),
      h('div', { class: 'pb' }, pb + (!pk && me.card && !me.card.hidden && (me.peeked || me.revealed) ? '  ·  ' + cardLabel(me.card) : '')),
      h('div', { class: `ps st-${me.status}` + (pk || hl ? ' hand-st' : '') + (hl && hl.wide ? ' wide' : '') }, st)),
      ...(hole.length ? [h('div', { class: 'my-cards' + (seat.folded ? ' folded' : '') }, hole.map((c) => cardTag(c, 'big')))] : []),
      ...(houseCards ? [houseCards] : []));
    this.myPlate.onclick = (e) => { e.stopPropagation(); this.showCard(me, 60, 200); };
  }

  // ---- chat log (the authority keeps the history, so reconnects see it too)
  _renderChat(state) {
    const chat = state.chat || [];
    const last = chat.length ? chat[chat.length - 1].id : 0;
    if (last === this.lastChatId) return;
    this.lastChatId = last;
    this.chatLog.innerHTML = '';
    for (const m of chat.slice(-8)) {
      const mine = m.playerId === this.session.meId;
      this.chatLog.append(h('div', { class: 'chat-line' + (mine ? ' mine' : ''), 'data-at': m.at },
        h('span', { class: 'cn' }, m.name + ':'), ' ', h('span', { class: 'ct' }, m.text)));
    }
    this.chatBox.classList.add('fresh');
    clearTimeout(this._chatFade);
    this._chatFade = setTimeout(() => this.chatBox.classList.remove('fresh'), 9000);
    this.chatLog.scrollTop = this.chatLog.scrollHeight;
  }

  // ---- speech + gesture bubbles over heads
  _bubbleAt(playerId, node, ms, cls) {
    const isMe = playerId === this.session.meId;
    const pt = isMe ? { x: 64, y: 226 } : this.seating.playerScreenPoint(playerId, 'head');
    if (!pt) return;
    // one bubble per player: a new one replaces the old
    this.bubbles.querySelector(`[data-player="${CSS.escape(playerId)}"]`)?.remove();
    const b = h('div', { class: 'bubble ' + cls + (isMe ? ' mine' : ''), 'data-player': playerId, style: { left: `${Math.round(Math.max(40, Math.min(440, pt.x)))}px`, top: `${Math.round(Math.max(34, pt.y - (isMe ? 0 : 6)))}px` } }, node);
    this.bubbles.append(b);
    setTimeout(() => b.classList.add('out'), ms - 400);
    setTimeout(() => b.remove(), ms);
  }
  showSpeech(message) {
    const t = message.text.length > 60 ? message.text.slice(0, 58) + '…' : message.text;
    this._bubbleAt(message.playerId, t, 3500 + Math.min(3000, t.length * 60), 'speech');
  }

  setAwaiting(a) { this.awaiting = a; if (this.state) this.renderActions(this.state, this.me); }

  // Keep nameplates on screen and nudge apart any that overlap (wide tables
  // put neighbouring seats' plates close together). Positions are in virtual px.
  _plateObstacles() {
    const host = (this.plates.parentElement || this.plates).getBoundingClientRect();
    const k = host.width / 480 || 1;
    const out = [];
    for (const el of [this.info, document.querySelector('#hud .hud-top-left'), this.chart, this.pokerBar]) {
      if (!el || el.offsetParent === null) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      out.push({ x0: (r.left - host.left) / k, y0: (r.top - host.top) / k, x1: (r.right - host.left) / k, y1: (r.bottom - host.top) / k });
    }
    return out;
  }
  _separatePlates() {
    const items = [...this.plates.children].filter((el) => el.style.visibility !== 'hidden').map((el) => {
      // sizes are measured once per plate (this runs every frame)
      if (!el._w) { el._w = el.offsetWidth; el._h = el.offsetHeight; }
      const w = el._w, hgt = el._h;
      return { el, w, h: hgt, x: parseFloat(el.style.left) - w / 2, y: parseFloat(el.style.top) - hgt };
    });
    // keep clear of the top edge, the chat box and emote row (top right) and
    // the table's info block (top left): a plate over one slides out from
    // under it, whichever way is shortest
    const obstacles = this._plateObstacles();
    const clamp = (r) => {
      r.x = Math.max(3, Math.min(477 - r.w, r.x)); r.y = Math.max(r.x + r.w > 338 ? 56 : 26, r.y);
      for (const o of obstacles) {
        if (r.x >= o.x1 || r.x + r.w <= o.x0 || r.y >= o.y1 || r.y + r.h <= o.y0) continue;
        const down = o.y1 + 2 - r.y, right = o.x1 + 2 - r.x, left = r.x + r.w - (o.x0 - 2);
        if (down <= right && down <= left) r.y += down;
        else if (right <= left && o.x1 + 2 + r.w <= 477) r.x += right;
        else if (o.x0 - 2 - r.w >= 3) r.x -= left;
        else r.y += down;
      }
    };
    items.forEach(clamp);
    for (let pass = 0; pass < 6; pass++) {
      let moved = false;
      for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
        const a = items[i], b = items[j];
        const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) + 2;
        const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) + 2;
        if (ox <= 0 || oy <= 0) continue;
        moved = true;
        if (ox < oy) { const d = ox / 2, s = a.x < b.x ? 1 : -1; a.x -= d * s; b.x += d * s; }
        else { const lower = a.y > b.y ? a : b; lower.y += oy; }
        clamp(a); clamp(b);
      }
      if (!moved) break;
    }
    for (const r of items) { r.el.style.left = `${Math.round(r.x + r.w / 2)}px`; r.el.style.top = `${Math.round(r.y + r.h)}px`; }
  }

  // ---- bottom-right actions
  renderActions(state, me) {
    const A = this.actions;
    // a hold'em decision is kept while it is the same decision: the raise
    // slider must not be swapped out from under a drag
    const houseOn = !!(state.baccarat || state.blackjack || state.shells);
    const pkKey = me && state.phase === PHASE.PLAYING && state.poker ? this._pokerKey(state, me)
      : me && state.phase === PHASE.PLAYING && houseOn && me.seat != null ? this.house.key(state, me)
      : me && state.phase === PHASE.PLAYING && state.chamber && me.seat != null ? this.chamber.key(state, me)
      : me && LOBBY_PHASES.has(state.phase) && state.game === 'chamber' ? JSON.stringify(['chlobby', state.phase, me.seat, me.ready, me.bringIn, me.bank, me.lean, state.hostId, state.players.map((p) => [p.seat, p.ready, p.connected]), state.game])
      // while the dealer gives his directions, the bar (and the skip button)
      // is rebuilt only when something on it changes, so no click is lost
      : me && state.phase === PHASE.INTRO ? JSON.stringify(['intro', state.game, state.skip, me.seat, me.status, me.lean, !!me.card, me.peeked, me.revealed, this.awaiting])
      : null;
    if (pkKey && pkKey === this._actionsKey && A.children.length) { this._renderPhase(); return; }
    this._actionsKey = pkKey;
    A.innerHTML = '';
    if (!me) return;
    const S = this.session;
    const hint = (t) => A.append(h('div', { class: 'hint' }, t));
    const row = (...b) => A.append(h('div', { class: 'btn-row' }, ...b));
    const btn = (label, cls, fn, extra = {}) => h('button', { class: 'btn ' + cls, onclick: (e) => { e.stopPropagation(); fn(); }, ...extra }, label);
    const seated = me.seat != null;
    const isHost = state.hostId === me.id && state.isPrivate;
    const c = this._counts(state);
    const leanBtn = () => btn(me.lean ? 'SIT BACK' : 'LEAN IN', 'small', () => S.lean(!me.lean), { title: 'Lean toward the table [L]' });

    if (state.phase === PHASE.LOBBY || state.phase === PHASE.ENDED) {
      if (state.phase === PHASE.ENDED) { hint('The table resets in a moment.'); }
      if (!seated) {
        const free = this._firstFreeSeat(state);
        if (free >= 0) {
          A.append(btn('TAKE A SEAT', 'primary pulse', () => S.sit(free)));
          hint('Or click any open chair.');
        } else hint('Every chair is taken. Watch from the rail.');
        return;
      }
      if (state.phase === PHASE.ENDED) { row(btn('STAND UP', 'small', () => S.stand())); return; }
      row(btn('STAND UP', 'small', () => S.stand()), leanBtn());
      this.chamber.bringControl(state, me, A);
      A.append(btn(me.ready ? 'NOT READY' : 'READY', me.ready ? '' : 'primary pulse', () => S.setReady(!me.ready), { title: '[SPACE]' }));
      if (isHost) {
        const others = c.seated.filter((p) => p.id !== me.id);
        const canStart = c.seated.length >= minSeatsFor(state.game) && others.every((p) => p.ready && p.connected);
        A.append(btn('BEGIN NOW', canStart ? 'pulse' : '', () => S.start(), { disabled: !canStart, title: 'Start without waiting for your own READY' }));
      }
      if (c.seated.length < minSeatsFor(state.game)) hint(state.isPrivate ? 'Share the code. Two chairs must be filled.' : 'Waiting for another player to sit...');
      else if (minSeatsFor(state.game) === 1 && c.seated.length === 1 && !me.ready) hint('You play the house alone. Others may still sit.');
      else if (!me.ready) hint('The night begins when everyone seated is ready.');
      else {
        const waiting = c.seated.filter((p) => !p.ready).map((p) => p.username);
        hint(waiting.length ? `Waiting on ${waiting.slice(0, 2).join(', ')}${waiting.length > 2 ? '...' : ''}` : 'Everyone is ready.');
      }
    } else if (state.phase === PHASE.COUNTDOWN) {
      if (seated) row(leanBtn(), btn('WAIT!', 'small danger', () => S.setReady(false), { title: 'Cancel your ready and stop the countdown' }));
      hint(seated ? 'No turning back soon.' : 'The doors are closing.');
    } else if (state.phase === PHASE.INTRO || state.phase === PHASE.PLAYING) {
      // the dealer's directions: a majority of the table can skip them
      const sk = state.phase === PHASE.INTRO ? state.skip : null;
      if (sk && !sk.done) {
        const label = `SKIP ${sk.votes}/${sk.needed}`;
        const canVote = sk.voters ? sk.voters.includes(me.id) : sk.canVote;
        const mine = sk.voted ? sk.voted.includes(me.id) : sk.mine;
        if (canVote) {
          A.append(btn(label, 'skip-vote' + (mine ? ' voted' : ''), () => S.skipDirections(!mine), {
            title: mine ? 'You voted to skip. Click to take it back.' : `Skip the dealer's directions (${sk.needed} of the table must agree)`,
            'data-skip': '1',
          }));
        } else A.append(h('div', { class: 'hint skip-tally' }, label));
      }
      if (!seated) hint('You are watching from the rail. A chair is yours when this night ends.');
      else if (me.status === STATUS.ELIMINATED) hint('You have been settled. Watch, or leave.');
      else if (state.poker && state.phase === PHASE.PLAYING) this._pokerActions(state, me, { btn, row, hint, leanBtn });
      else if (houseOn && state.phase === PHASE.PLAYING) this.house.actions(state, me, A, { btn, row, hint, leanBtn });
      else if (state.chamber && state.phase === PHASE.PLAYING) this.chamber.actions(state, me, A, { btn, row, hint, leanBtn });
      else if (state.game === 'chamber') { hint(state.phase === PHASE.INTRO ? 'Listen.' : 'The house loads the gun.'); row(leanBtn()); }
      else if (houseOn || state.game === 'baccarat' || state.game === 'blackjack' || state.game === 'shells') { hint(state.phase === PHASE.INTRO ? 'Listen.' : 'The house prepares the table.'); row(leanBtn()); }
      else {
        const holding = me.card && !me.revealed && me.status === STATUS.PLAYING;
        const peek = () => (this.onPeek ? this.onPeek() : S.peek());
        const flip = () => (this.onFlip ? this.onFlip() : S.reveal());
        if (holding && !me.peeked) {
          // first you look: bend the corner up and read it
          const timed = this.awaiting === 'reveal' ? { 'data-timer': 'PEEK AT YOUR CARD' } : {};
          A.append(btn('PEEK AT YOUR CARD', 'primary pulse', peek, { title: '[SPACE] or click the card', ...timed }));
          hint('[SPACE]  or click the card');
        } else if (holding && this.awaiting === 'reveal') {
          // then you show it
          A.append(btn('FLIP YOUR CARD', 'primary pulse', flip, { 'data-timer': 'FLIP YOUR CARD', title: '[SPACE] or click the card' }));
          row(btn('LOOK AGAIN', 'small', peek, { title: 'Lift the corner again' }));
          hint('[SPACE]  or click the card');
        } else if (holding) {
          row(btn('LOOK AGAIN', 'small', peek, { title: 'Lift the corner again' }));
          hint('Hold it close. Wait for the turn.');
        } else hint(state.phase === PHASE.INTRO ? 'Listen.' : 'Watch the cards.');
        row(leanBtn());
      }
    }
    this._renderPhase();
  }

  _firstFreeSeat(state) {
    for (let s = 0; s < state.seats; s++) if (!state.players.some((p) => p.seat === s)) return s;
    return -1;
  }

  // ================================================================ hold'em
  _pokerKey(state, me) {
    const pk = state.poker, t = pk.turn;
    const seat = pk.seats.find((s) => s.playerId === me.id);
    const mine = t && t.playerId === me.id;
    return JSON.stringify([pk.handNo, t && t.turnId, mine && t.legal, mine && pk.pot, this._sentTurn === (t && t.turnId),
      seat && [seat.folded, seat.allIn, seat.cards.length], this.awaiting, pk.next && pk.next.ready.includes(me.id), pk.next && pk.next.ready.length,
      t && !mine && t.playerId, me.lean, me.status, me.peeked]);
  }

  _pokerActions(state, me, { btn, row, hint, leanBtn }) {
    const A = this.actions, S = this.session, pk = state.poker;
    const seat = pk.seats.find((s) => s.playerId === me.id);
    const t = pk.turn;
    const name = (id) => (state.players.find((p) => p.id === id) || {}).username || '—';
    const look = () => btn('LOOK AT CARDS', 'small', () => (this.onPeek ? this.onPeek() : S.peek(-1)), { title: 'Lift the corners [P]', 'data-pk': 'p' });

    // between hands: everyone says when they are ready for the next one
    if (pk.next || this.awaiting === 'next') {
      const ready = pk.next ? pk.next.ready : [];
      if (!ready.includes(me.id)) {
        A.append(btn('DEAL ME IN', 'primary pulse', () => S.nextHand(), { 'data-timer': 'DEAL ME IN', title: '[SPACE]' }));
        hint('The next hand starts when everyone is in.');
      } else {
        const waiting = state.players.filter((p) => p.seat != null && p.status !== STATUS.ELIMINATED && !ready.includes(p.id) && !p.isBot && p.connected);
        A.append(h('div', { class: 'hint', 'data-timer': waiting.length ? `Waiting on ${waiting.slice(0, 2).map((p) => p.username).join(', ')}` : 'Dealing' }, ''));
      }
      row(leanBtn());
      return;
    }
    if (!pk.handNo) { hint('The house deals soon.'); row(leanBtn()); return; }
    if (!seat) { hint('You sit this hand out.'); row(leanBtn()); return; }
    if (seat.folded) { hint('You folded. Watch it play out.'); row(leanBtn()); return; }

    if (t && t.playerId === me.id && this._sentTurn !== t.turnId) {
      this._decision(state, me, t, { btn, row });
      return;
    }
    if (t && t.playerId === me.id) { hint('...'); return; }
    if (seat.allIn) hint('You are all in. Nothing left but to watch.');
    else if (t) A.append(h('div', { class: 'hint', 'data-clock': `Waiting on ${name(t.playerId)}` }, `Waiting on ${name(t.playerId)}`));
    else hint('The dealer works.');
    row(look(), leanBtn());
  }

  // Your move: fold, check or call, and a raise you size with the slider,
  // the − / + steps or the presets.
  _decision(state, me, t, { btn, row }) {
    const A = this.actions, S = this.session, pk = state.poker, L = t.legal;
    const send = (move, amount) => {
      if (this._sentTurn === t.turnId) return;
      this._sentTurn = t.turnId;
      S.poker(move, amount, t.turnId);
      // if the table refused it (it will say why), let the choice be made again
      clearTimeout(this._sentTimer);
      this._sentTimer = setTimeout(() => {
        const cur = this.state && this.state.poker && this.state.poker.turn;
        if (cur && cur.turnId === t.turnId && this._sentTurn === t.turnId) { this._sentTurn = null; this._actionsKey = null; this.renderActions(this.state, this.me); }
      }, 2500);
      this._actionsKey = null;
      this.renderActions(this.state, this.me);
    };
    const step = Math.max(1, pk.sb || 1);
    const maxTo = L.maxRaiseTo, minTo = Math.min(L.minRaiseTo, maxTo);
    const clamp = (v) => Math.max(minTo, Math.min(maxTo, v));
    const snap = (v) => (v >= maxTo ? maxTo : clamp(Math.round(v / step) * step));
    if (this._raiseFor !== t.turnId) { this._raiseFor = t.turnId; this.raiseTo = minTo; }
    this.raiseTo = clamp(this.raiseTo);
    const word = L.isBet ? 'BET' : 'RAISE TO';

    // your turn: the buttons' borders flash until you have moved
    const box = h('div', { class: 'poker-act my-turn' });
    const callAll = L.canCall && L.callAmount >= L.stack;
    box.append(h('div', { class: 'pa-clock', 'data-clock': L.canCheck ? 'YOUR MOVE' : `${money(L.toCall)} TO CALL` }, 'YOUR MOVE'));
    if (L.canRaise) {
      const label = h('button', { class: 'btn small pa-raise', 'data-pk': 'r', title: '[R]', onclick: (e) => { e.stopPropagation(); this.raiseTo >= maxTo ? send('allin') : send(L.isBet ? 'bet' : 'raise', this.raiseTo); } });
      const slider = h('input', { type: 'range', class: 'pa-slider', min: minTo, max: maxTo, step: 1, value: this.raiseTo, 'aria-label': 'Raise amount' });
      const update = () => {
        label.textContent = this.raiseTo >= maxTo ? `ALL IN ${money(maxTo)}` : `${word} ${money(this.raiseTo)}`;
        label.classList.toggle('danger', this.raiseTo >= maxTo);
        slider.value = this.raiseTo;
        const span = maxTo - minTo;
        slider.style.setProperty('--fill', `${span > 0 ? ((this.raiseTo - minTo) / span) * 100 : 100}%`);
      };
      this._nudgeRaise = (dir) => { this.raiseTo = dir > 0 ? snap(this.raiseTo + step) : (this.raiseTo >= maxTo ? snap(maxTo - step) : snap(this.raiseTo - step)); update(); };
      slider.addEventListener('input', () => { this.raiseTo = snap(Number(slider.value)); update(); });
      slider.addEventListener('click', (e) => e.stopPropagation());
      slider.addEventListener('keydown', (e) => e.stopPropagation());
      if (maxTo > minTo) {
        const potTo = (f) => snap(L.currentBet + (pk.pot + L.toCall) * f);
        const preset = (lbl, v) => h('button', { class: 'btn tiny', onclick: (e) => { e.stopPropagation(); this.raiseTo = v; update(); } }, lbl);
        box.append(h('div', { class: 'btn-row pa-presets' }, preset('MIN', minTo), preset('½ POT', potTo(0.5)), preset('POT', potTo(1)), preset('MAX', maxTo)));
        box.append(h('div', { class: 'btn-row pa-size' },
          h('button', { class: 'btn tiny', title: '[−]', onclick: (e) => { e.stopPropagation(); this._nudgeRaise(-1); } }, '−'),
          slider,
          h('button', { class: 'btn tiny', title: '[+]', onclick: (e) => { e.stopPropagation(); this._nudgeRaise(1); } }, '+')));
      } else this._nudgeRaise = null;
      update();
      box.append(h('div', { class: 'btn-row' }, label));
    } else this._nudgeRaise = null;
    box.append(h('div', { class: 'btn-row' },
      btn('FOLD', 'small danger', () => send('fold'), { title: '[F]', 'data-pk': 'f' }),
      L.canCheck
        ? btn('CHECK', 'primary', () => send('check'), { title: '[C] or [SPACE]', 'data-pk': 'c' })
        : btn(callAll ? `CALL ALL IN ${money(L.callAmount)}` : `CALL ${money(L.callAmount)}`, callAll ? 'danger' : 'primary', () => send('call'), { title: callAll ? '[C]' : '[C] or [SPACE]', 'data-pk': 'c' })));
    box.append(h('div', { class: 'hint pa-keys' }, `[F] fold · [C] ${L.canCheck ? 'check' : 'call'}${L.canRaise ? ' · [R] ' + (L.isBet ? 'bet' : 'raise') : ''}`));
    A.append(box);
  }

  // F fold, C check / call, R raise, P peek, − / + size the raise.
  pokerKey(key) {
    const st = this.state;
    if (st && (st.baccarat || st.blackjack || st.shells) && st.phase === PHASE.PLAYING && !this.paused) return this.house.hotkey(key);
    if (st && st.chamber && st.phase === PHASE.PLAYING && !this.paused) return this.chamber.hotkey(key);
    if (!st || !st.poker || st.phase !== PHASE.PLAYING || this.paused) return false;
    const k = key.toLowerCase();
    if ((k === '-' || k === '+' || k === '=' || k === '_') && this._nudgeRaise && this.actions.querySelector('.pa-slider')) {
      this._nudgeRaise(k === '-' || k === '_' ? -1 : 1); return true;
    }
    if (!'fcrp'.includes(k) || k.length !== 1) return false;
    const b = this.actions.querySelector(`[data-pk="${k}"]:not(:disabled)`);
    if (!b) return false;
    b.click();
    return true;
  }

  // A move, said over the head of whoever made it.
  showAct(e) {
    const label = MOVE_LABEL[e.move] || e.move.toUpperCase();
    const amt = e.move === 'fold' || e.move === 'check' ? '' : e.move === 'call' ? ' ' + money(e.added) : ' ' + money(e.bet);
    this._bubbleAt(e.playerId, label + amt, e.move === 'allin' ? 2600 : 1700, 'gesture act mv-' + e.move);
  }
  setTurn(e) {
    if (e && e.left != null) { this.turnEnd = performance.now() + e.left; this._turnId = e.turnId; }
    if (this.state) this.renderActions(this.state, this.me);
  }

  // Pot, side pots and the board, top centre.
  _renderPokerBar(state) {
    const pk = state.poker;
    const B = this.pokerBar;
    // baccarat / blackjack: the dealer's hand, or Player against Banker
    const hb = state.phase === PHASE.PLAYING ? this.house.bar(state) || this.chamber.bar(state) : null;
    B.classList.toggle('house', !!hb);
    if (hb) {
      const key = hb.outerHTML;
      if (key !== this._pokerBarKey) { this._pokerBarKey = key; B.replaceChildren(hb); }
      B.classList.remove('hidden');
      return;
    }
    if (!pk || state.phase !== PHASE.PLAYING || !pk.handNo) { B.classList.add('hidden'); this._pokerBarKey = null; return; }
    // side pots exist only where someone is all in for less than the others
    const levels = [...new Set(pk.seats.filter((s) => s.allIn && !s.folded).map((s) => s.committed))].sort((a, b) => a - b);
    const pots = [];
    let prev = 0;
    for (const L of [...levels, Infinity]) {
      const amount = pk.seats.reduce((m, s) => m + Math.max(0, Math.min(s.committed, L) - Math.min(s.committed, prev)), 0);
      if (amount > 0) pots.push({ amount });
      prev = L;
    }
    if (pots.length > 1 && pk.collected > pk.seats.reduce((m, s) => m + s.committed - s.bet, 0)) pots[0].amount += pk.collected - pk.seats.reduce((m, s) => m + s.committed - s.bet, 0); // chips left by a player who walked out
    const potRow = h('div', { class: 'pk-pot' }, h('span', { class: 'pk-l' }, 'POT'), ' ', money(pk.pot));
    if (pots.length > 1) potRow.append(h('span', { class: 'pk-side' }, pots.map((p, i) => `${i ? 'SIDE' + (pots.length > 2 ? ' ' + i : '') : 'MAIN'} ${money(p.amount)}`).join(' · ')));
    const board = h('div', { class: 'pk-board' });
    for (let i = 0; i < 5; i++) board.append(pk.board[i] ? cardTag(pk.board[i]) : h('span', { class: 'card-tag empty' }, '  '));
    const street = { preflop: 'PRE-FLOP', flop: 'FLOP', turn: 'TURN', river: 'RIVER' }[pk.street] || '';
    const node = h('div', {}, potRow, board, street ? h('div', { class: 'pk-street' }, street) : null);
    const key = node.innerHTML;
    if (key === this._pokerBarKey) return;
    this._pokerBarKey = key;
    B.replaceChildren(...node.childNodes);
    B.classList.remove('hidden');
  }

  // Who took what, bottom centre, until the next deal. Pots are added as
  // the dealer pushes them (showPayout), then the whole result is set.
  _resultLine(w, nPots, result) {
    const p = this.state && this.state.players.find((x) => x.id === w.playerId);
    const nm = p ? (p.id === this.session.meId ? 'You' : p.username) : '—';
    const potName = nPots > 1 ? (w.pot === 0 ? 'MAIN ' : `SIDE${nPots > 2 ? ' ' + w.pot : ''} `) : '';
    const verb = nm === 'You' ? 'take' : 'takes';
    return h('div', { class: 'hr-line' + (w.playerId === this.session.meId ? ' mine' : '') },
      h('span', { class: 'hr-who' }, `${potName}${nm} ${verb} ${money(w.amount)}`),
      h('span', { class: 'hr-hand' }, result.uncontested ? 'everyone else folded' : (w.hand || '')));
  }
  _paintResult(handNo, lines) {
    const R = this.handResult;
    R.replaceChildren(h('div', { class: 'hr-title' }, `HAND ${handNo}`), ...lines);
    R.classList.remove('hidden');
  }
  showPayout(e) {
    if (this._resultHand !== (this.state && this.state.poker && this.state.poker.handNo)) this._payLines = [];
    this._resultHand = this.state && this.state.poker ? this.state.poker.handNo : null;
    this._payLines.push(e);
    this._paintResult(this._resultHand, this._payLines.map((w) => this._resultLine(w, e.pots, { uncontested: e.uncontested })));
  }
  showHandResult(result) {
    if (!result) return;
    this._resultHand = result.handNo;
    this._payLines = result.winners.slice();
    this._paintResult(result.handNo, result.winners.map((w) => this._resultLine(w, result.pots.length, result)));
  }
  // baccarat / blackjack: each seat's payout as the dealer makes it
  showHousePayout(e) {
    const s = this.state && (this.state.baccarat || this.state.blackjack || this.state.shells);
    const hand = s ? s.handNo : null;
    if (this._resultHand !== hand) this._payLines = [];
    this._resultHand = hand;
    this._payLines.push(e);
    // yours first, then by size
    const mine = this.session.meId;
    const lines = this._payLines.slice().sort((a, b) => (b.playerId === mine) - (a.playerId === mine) || Math.abs(b.net) - Math.abs(a.net)).slice(0, 4);
    this._paintResult(hand, lines.map((x) => this.house.payoutLine(x, this.state)));
  }
  // THE CHAMBER: the title as the lights go down, and the red edge on a hit
  chamberLastBet(e) { this.chamber.lastBet(e, this.state); }
  chamberHurt() { this.chamber.flashHurt(); }
  clearHandResult() {
    if (!this.handResult) return;
    this.handResult.classList.add('hidden');
    this.handResult.innerHTML = '';
    this._payLines = [];
    this._resultHand = null;
  }

  // Space bar shortcut for the primary action.
  primaryAction() {
    const b = this.actions.querySelector('.btn.primary:not(:disabled)');
    if (b) { b.click(); return true; }
    return false;
  }

  showResults({ won, place, players, rounds, balance, stake, bank, game }) {
    const R = this.results;
    R.innerHTML = '';
    // THE CHAMBER: only the bring-in was ever at risk; what you kept back is saved, live or die
    const chamber = game === 'chamber' && bank != null;
    const saved = chamber ? bank : won ? balance : TABLE.STARTING_BALANCE;
    const lost = chamber ? Math.max(0, (stake || 0) - bank) : stake || 0;
    const gained = chamber ? bank - (stake || 0) : 0;
    R.append(
      h('div', { class: 'big' + (won ? ' win' : '') }, won ? 'YOU WALK OUT' : 'SETTLED'),
      h('div', { class: 'row' }, h('span', { class: 'label' }, 'Finish'), h('span', { class: 'value' }, `${ordinal(place || players)} of ${players}`)),
      h('div', { class: 'row' }, h('span', { class: 'label' }, this.state && this.state.game === 'chamber' ? 'Pulls survived' : this.state && this.state.game !== 'high-card' ? 'Hands survived' : 'Rounds survived'), h('span', { class: 'value' }, String(rounds))),
      chamber
        ? (won
          ? h('div', { class: 'row' }, h('span', { class: 'label' }, 'On the night'), h('span', { class: 'value' + (gained >= 0 ? ' money' : ' st-eliminated') }, (gained >= 0 ? '+' : '−') + money(Math.abs(gained))))
          : h('div', { class: 'row' }, h('span', { class: 'label' }, 'You lost'), h('span', { class: 'value st-eliminated' }, money(lost))))
        : h('div', { class: 'row' }, h('span', { class: 'label' }, won ? 'You keep' : 'You lost'), h('span', { class: 'value' + (won ? ' money' : ' st-eliminated') }, won ? money(balance) : money(stake || 0))),
      h('div', { class: 'row' }, h('span', { class: 'label' }, 'Money saved'), h('span', { class: 'value money' }, money(saved))),
      h('div', { class: 'small-text muted', style: { textAlign: 'center' } }, chamber
        ? (won ? 'Saved. It comes with you to the next table.' : saved > TABLE.STARTING_BALANCE ? 'Only what you brought in died with you. The rest is saved.' : `The house stakes you ${money(TABLE.STARTING_BALANCE)} again.`)
        : won ? 'Saved. It comes with you to the next table.' : `The house stakes you ${money(TABLE.STARTING_BALANCE)} again.`),
      h('div', { class: 'btn-row', style: { justifyContent: 'center', marginTop: '6px' } },
        h('button', { class: 'btn primary', onclick: () => { R.classList.add('hidden'); this._rematchNow(); } }, 'ANOTHER NIGHT'),
        h('button', { class: 'btn danger', onclick: () => { R.classList.add('hidden'); this.onLeave(); } }, 'LEAVE')),
    );
    R.classList.remove('hidden');
    this._resultsAt = performance.now();
  }
  // "Another night": ready up now if the table is already back in the lobby,
  // otherwise remember the wish until it is.
  _rematchNow() {
    const st = this.state, me = this.me;
    if (st && st.phase === PHASE.LOBBY && me && me.seat != null) {
      if (!me.ready) this.session.setReady(true);
    } else this._wantRematch = true;
  }
  consumeRematch() { const r = this._wantRematch; this._wantRematch = false; return r; }

  showCard(p, x, y, at = null) {
    const c = getCharacter(p.characterId);
    const C = this.card;
    const st = this.state;
    C.innerHTML = '';
    const cv = h('canvas', { width: 44, height: 44 });
    paintPortrait(cv, p.characterId, 44, { sheet: p.status === STATUS.ELIMINATED });
    const row = (l, v, cls = 'value') => h('div', { class: 'row' }, h('span', { class: 'label' }, l), h('span', { class: cls }, v));
    const me = this.me;
    const canUnseat = st && st.isPrivate && me && st.hostId === me.id && p.id !== me.id && p.seat != null && LOBBY_PHASES.has(st.phase);
    C.append(cv, h('div', { style: { flex: '1', minWidth: 0 } },
      h('div', { class: 'pc-name' }, p.username),
      h('div', { class: 'pc-char' }, c.name.toUpperCase() + (p.isBot ? ' · HOUSE PLAYER' : '')),
      row('Balance', money(p.balance)),
      row('Status', p.connected === false ? 'AWAY' : (STATUS_LABEL[p.status] || p.status), `st-${p.connected === false ? 'disconnected' : p.status}`),
      row('Chair', p.seat != null ? String(p.seat + 1) : 'standing'),
      row('Nights won', String(p.wins ?? 0)),
      h('div', { class: 'pc-bio' }, c.bio),
      canUnseat ? h('button', { class: 'btn tiny danger', style: { marginTop: '3px' }, onclick: (e) => { e.stopPropagation(); this.session.unseat(p.id); this.hideCard(); } }, p.isBot ? 'DISMISS HOUSE PLAYER' : 'ASK TO STAND') : null));
    const left = Math.max(4, Math.min(480 - 154, at ? at.left : x - 75));
    const top = Math.max(at ? 4 : 26, Math.min(270 - 96, at ? at.top : y + 4));
    Object.assign(C.style, { left: left + 'px', top: top + 'px' });
    C.classList.remove('hidden');
  }
  hideCard() { this._cardPinned = null; clearTimeout(this._cardHide); this.card.classList.add('hidden'); }
}
