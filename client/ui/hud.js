// TableHUD: everything drawn over the room while at a table: the lobby
// (room code, host, counts, chairs, ready status, host tools), nameplates,
// chat + speech bubbles, gestures, and the in-game actions.
// It only ever *asks* the authority for things through the session; what
// it shows comes from the synchronized state.
import { $, h, money, ordinal } from './dom.js';
import { getCharacter } from '../../shared/characters.js';
import { PHASE, STATUS, STATUS_LABEL, TABLE, EMOTES, cardLabel } from '../../shared/constants.js';
import { GAMES, getGame } from '../../shared/games/registry.js';
import { paintPortrait } from './portrait.js';

const LOBBY_PHASES = new Set([PHASE.LOBBY, PHASE.ENDED]);
const EMOTE_BY_ID = Object.fromEntries(EMOTES.map((e) => [e.id, e]));

export class TableHUD {
  constructor({ ui, session, seating, network, onLeave, onSettings }) {
    Object.assign(this, { ui, session, seating, network, onLeave, onSettings });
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
    this.state = null;
    this.awaiting = null;
    this.awaitEnd = 0;
    this.countdownEnd = 0;
    this.hostOpen = false;
    this.gameOpen = false;
    this.lastChatId = -1;
    this._wantRematch = false;

    $('#hud-menu').addEventListener('click', () => this.togglePause());
    this.pause.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pause]');
      if (!b) { if (e.target === this.pause) this.togglePause(false); return; }
      const a = b.dataset.pause;
      if (a === 'resume') this.togglePause(false);
      if (a === 'settings') { this.togglePause(false); this.onSettings(); }
      if (a === 'leave') { this.togglePause(false); this.onLeave(); }
    });
    this.el.addEventListener('click', (e) => {
      if (!e.target.closest('.plate, .my-plate, .profile-card')) this.hideCard();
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

    // ---- gestures
    const bar = $('#emote-bar');
    EMOTES.forEach((em, i) => {
      bar.append(h('button', {
        class: 'emote-btn', title: `${em.label} [${i + 1}]`, 'aria-label': em.label,
        onclick: (e) => { e.stopPropagation(); this.session.emote(em.id); },
      }, em.icon));
    });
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
    this.bubbles.innerHTML = '';
    this.chatLog.innerHTML = '';
    this.lastChatId = -1;
    this.hostOpen = this.gameOpen = false;
    this.state = null;
    this.setDeathStage(null);
  }
  get visible() { return !this.el.classList.contains('hidden'); }
  togglePause(force) {
    const show = force ?? this.pause.classList.contains('hidden');
    this.pause.classList.toggle('hidden', !show);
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
    this._renderMyPlate(state, me);
    this._renderChat(state);
    this.renderActions(state, me);
  }

  _tableLabel(state) {
    const caps = this.network.caps || {};
    if (caps.kind === 'offline') return state.isPrivate ? 'PRIVATE TABLE · OFFLINE' : 'OFFLINE TABLE';
    if (!state.isPrivate) return caps.kind === 'arka' || caps.kind === 'arka-test' ? 'PUBLIC TABLE · ARKA' : 'PUBLIC TABLE';
    if (state.code === 'SOLO') return 'PRIVATE TABLE · OFFLINE';
    return `PRIVATE TABLE · ${state.code || '—'}`;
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
      case PHASE.PLAYING: phase = `Round ${state.round} · Ante ${money(state.ante)} · Pot ${money(state.pot)}`; break;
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
  }
  tick() {
    if (!this.visible || !this.state) return;
    this._renderPhase();
    this._placePlates();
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
  _renderInfo() {
    const state = this.state, I = this.info;
    if (!state) return;
    const me = this.me;
    const caps = this.network.caps || {};
    const c = this._counts(state);
    const host = state.players.find((p) => p.id === state.hostId);
    const isHost = !!me && state.hostId === me.id;
    const lobby = LOBBY_PHASES.has(state.phase);
    I.innerHTML = '';
    I.classList.toggle('hidden', !lobby && state.phase !== PHASE.COUNTDOWN);
    const line = (label, value, cls = '') => h('div', { class: 'li-row ' + cls }, h('span', { class: 'li-l' }, label), h('span', { class: 'li-v' }, value));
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
      const cls = ['plate', p.status === STATUS.ELIMINATED && 'eliminated', p.status === STATUS.WINNER && 'winner', !p.connected && 'away', p.ready && lobby && 'is-ready'].filter(Boolean).join(' ');
      const statusText = !p.connected ? 'AWAY' : (STATUS_LABEL[p.status] || p.status);
      const plate = h('div', { class: cls, style, 'data-player': p.id, 'data-seat': a.seat, 'data-fixed': fixed, onclick: (e) => {
        e.stopPropagation();
        const cur = (this.state && this.state.players.find((x) => x.id === p.id)) || p;
        this.showCard(cur, parseFloat(plate.style.left) || a.x, parseFloat(plate.style.top) || a.y);
      } },
        h('div', { class: 'pn' }, p.username),
        h('div', { class: 'pb' }, money(p.balance)),
        h('div', { class: `ps st-${p.connected ? p.status : 'disconnected'}` }, (p.ready && lobby ? '✓ ' : '') + statusText),
        p.id === state.hostId && state.isPrivate ? h('span', { class: 'tag' }, 'HOST') : p.isBot ? h('span', { class: 'tag house' }, 'HOUSE') : null,
        p.card && p.revealed ? h('span', { class: 'card-tag' + (/[♥♦]/.test(cardLabel(p.card)) ? ' red' : '') }, cardLabel(p.card)) : null,
      );
      nodes.push(plate);
    }
    const key = nodes.map((n) => n.outerHTML.replace(/ style="[^"]*"/g, '')).join('');
    if (key === this._platesKey && this.plates.children.length === nodes.length) return;
    this._platesKey = key;
    this.plates.replaceChildren(...nodes);
    this._placePlates();
    this._separatePlates();
  }

  _renderMyPlate(state, me) {
    this.myPlate.innerHTML = '';
    if (!me) return;
    const cv = h('canvas', { width: 24, height: 24 });
    paintPortrait(cv, me.characterId, 24, { sheet: me.status === STATUS.ELIMINATED });
    const isHost = state.hostId === me.id && state.isPrivate;
    let st = STATUS_LABEL[me.status] || me.status;
    if (me.seat != null && LOBBY_PHASES.has(state.phase)) st = `CHAIR ${me.seat + 1} · ${me.ready ? '✓ READY' : 'NOT READY'}`;
    this.myPlate.append(cv, h('div', {},
      h('div', { class: 'pn' }, me.username + (isHost ? ' ◆ HOST' : '')),
      h('div', { class: 'pb' }, money(me.balance) + (me.card && !me.card.hidden && (me.peeked || me.revealed) ? '  ·  ' + cardLabel(me.card) : '')),
      h('div', { class: `ps st-${me.status}` }, st)));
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
  showEmote(e) {
    const em = EMOTE_BY_ID[e.kind];
    if (!em) return;
    this._bubbleAt(e.playerId, [h('span', { class: 'ei' }, em.icon), ' ', em.label], 2200, 'gesture');
  }

  setAwaiting(a) { this.awaiting = a; if (this.state) this.renderActions(this.state, this.me); }

  // Keep nameplates on screen and nudge apart any that overlap (wide tables
  // put neighbouring seats' plates close together). Positions are in virtual px.
  _plateObstacles() {
    const host = (this.plates.parentElement || this.plates).getBoundingClientRect();
    const k = host.width / 480 || 1;
    const out = [];
    for (const el of [this.info, document.querySelector('#hud .hud-top-left')]) {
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
      A.append(btn(me.ready ? 'NOT READY' : 'READY', me.ready ? '' : 'primary pulse', () => S.setReady(!me.ready), { title: '[SPACE]' }));
      if (isHost) {
        const others = c.seated.filter((p) => p.id !== me.id);
        const canStart = c.seated.length >= TABLE.MIN_SEATS && others.every((p) => p.ready && p.connected);
        A.append(btn('BEGIN NOW', canStart ? 'pulse' : '', () => S.start(), { disabled: !canStart, title: 'Start without waiting for your own READY' }));
      }
      if (c.seated.length < TABLE.MIN_SEATS) hint(state.isPrivate ? 'Share the code. Two chairs must be filled.' : 'Waiting for another player to sit...');
      else if (!me.ready) hint('The night begins when everyone seated is ready.');
      else {
        const waiting = c.seated.filter((p) => !p.ready).map((p) => p.username);
        hint(waiting.length ? `Waiting on ${waiting.slice(0, 2).join(', ')}${waiting.length > 2 ? '...' : ''}` : 'Everyone is ready.');
      }
    } else if (state.phase === PHASE.COUNTDOWN) {
      if (seated) row(leanBtn(), btn('WAIT!', 'small danger', () => S.setReady(false), { title: 'Cancel your ready and stop the countdown' }));
      hint(seated ? 'No turning back soon.' : 'The doors are closing.');
    } else if (state.phase === PHASE.INTRO || state.phase === PHASE.PLAYING) {
      if (!seated) hint('You are watching from the rail.');
      else if (me.status === STATUS.ELIMINATED) hint('You have been settled. Watch, or leave.');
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

  // Space bar shortcut for the primary action.
  primaryAction() {
    const b = this.actions.querySelector('.btn.primary:not(:disabled)');
    if (b) { b.click(); return true; }
    return false;
  }

  showResults({ won, place, players, rounds, balance }) {
    const R = this.results;
    R.innerHTML = '';
    R.append(
      h('div', { class: 'big' + (won ? ' win' : '') }, won ? 'YOU WALK OUT' : 'SETTLED'),
      h('div', { class: 'row' }, h('span', { class: 'label' }, 'Finish'), h('span', { class: 'value' }, `${ordinal(place || players)} of ${players}`)),
      h('div', { class: 'row' }, h('span', { class: 'label' }, 'Rounds survived'), h('span', { class: 'value' }, String(rounds))),
      h('div', { class: 'row' }, h('span', { class: 'label' }, 'Leaving with'), h('span', { class: 'value' }, won ? money(balance) : 'nothing')),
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

  showCard(p, x, y) {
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
    const left = Math.max(4, Math.min(480 - 154, x - 75));
    const top = Math.max(26, Math.min(270 - 96, y + 4));
    Object.assign(C.style, { left: left + 'px', top: top + 'px' });
    C.classList.remove('hidden');
  }
  hideCard() { this.card.classList.add('hidden'); }
}
