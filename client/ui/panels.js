// Side panels: PLAY (choose a game), LOBBIES (every table, by game),
// CHARACTER, LEADERBOARD, STATISTICS, SETTINGS, PRIVATE TABLE.
import { $, h, money, ordinal } from './dom.js';
import { CHARACTERS, getCharacter } from '../../shared/characters.js';
import { TABLE, STATUS_LABEL } from '../../shared/constants.js';
import { GAMES, getGame } from '../../shared/games/registry.js';
import { LOBBY_GAMES, lobbyStatus, canQuickSit } from '../../shared/lobbies.js';

// the games a player picks from (menus); High Card stays a host's choice
const PICK = ['holdem', 'baccarat', 'blackjack', 'shells', 'chamber'];
const HOW = {
  holdem: 'Against each other. Two cards each, five on the felt. Bluff, raise, survive.',
  baccarat: 'Against the house. Player, Banker or Tie: closest to nine. The dealer turns them slowly.',
  blackjack: 'Against the house. Twenty-one, your own hand, his one hidden card. 3:2 on a blackjack.',
  shells: 'Against the house. He hides a glass eye under one of three cups and moves them. Follow it, bet on a cup: 2 to 1. Watch his hands.',
  chamber: 'Bid for the gun; aim it at anyone, or at yourself for a cut of the pot. Three lives, three cylinders. Cash out at the door before each reload.',
};
// what a game's card says about money
const FOOT = { shells: () => 'TABLE LIMIT: TEN TIMES THE MINIMUM', chamber: () => `HOUSE LENDS ${money(getGame('chamber').allowance || 2000)} · BRING UP TO $25,000 · ONLY THAT IS AT RISK` };
import { paintPortrait } from './portrait.js';

export class Panels {
  constructor({ ui, players, settings, network, session, onClose, onPrivateCreate, onPrivateJoin, onPlay, onLobbyJoin, onLobbyCreate, getStatus }) {
    Object.assign(this, { ui, players, settings, network, session, onClose, onPrivateCreate, onPrivateJoin, onPlay, onLobbyJoin, onLobbyCreate, getStatus });
    this.game = 'holdem';  // the game picked for a new private table
    this.el = $('#panel');
    this.title = $('#panel-title');
    this.body = $('#panel-body');
    this.current = null;
    this.el.querySelector('[data-close]').addEventListener('click', () => this.close());
  }
  _fill(...nodes) { this.body.append(...nodes.flat().filter((n) => n != null && n !== false)); }
  get isOpen() { return !!this.current; }

  open(kind) {
    if (this.current === kind) return this.close();
    this.current = kind;
    this.body.innerHTML = '';
    this.el.classList.remove('hidden');
    document.getElementById('ui-root').classList.add('panel-open');
    this.el.style.animation = 'none'; void this.el.offsetWidth; this.el.style.animation = '';
    const builders = { play: this._play, lobbies: this._lobbies, character: this._character, leaderboard: this._leaderboard, stats: this._stats, settings: this._settings, private: this._private };
    this.title.textContent = { play: 'CHOOSE YOUR GAME', lobbies: 'LOBBIES', character: 'CHARACTER', leaderboard: 'LEADERBOARD', stats: 'STATISTICS', settings: 'SETTINGS', private: 'PRIVATE TABLE' }[kind];
    builders[kind].call(this);
  }
  close() {
    if (!this.current) return;
    this.current = null;
    this.el.classList.add('hidden');
    document.getElementById('ui-root').classList.remove('panel-open');
    this.onClose && this.onClose();
  }

  // ------------------------------------------------------------ play
  // Three games, each with its own tables. A card sits you at a table of
  // that game that is waiting for players (or opens one).
  _play() {
    const caps = this.network.caps || {};
    this._liveEls = {};
    const cards = PICK.map((id) => {
      const g = getGame(id);
      const live = h('div', { class: 'gc-live' });
      this._liveEls[id] = live;
      return h('button', { class: 'game-card g-' + id, 'data-game': id, onclick: () => this.onPlay && this.onPlay(id) },
        h('div', { class: 'gc-name' }, g.name.toUpperCase()),
        h('div', { class: 'gc-sub' }, g.subtitle),
        h('div', { class: 'gc-how' }, HOW[id]),
        FOOT[id] ? h('div', { class: 'gc-allow' }, FOOT[id]()) : null,
        h('div', { class: 'gc-foot' }, live, h('div', { class: 'gc-go' }, 'SIT DOWN ▸')));
    });
    this._fill(
      h('div', { class: 'small-text muted' }, 'The same room. The same dealer. Choose how you would like to lose.'),
      h('div', { class: 'game-cards' }, cards),
      caps.lobbies
        ? h('div', { class: 'btn-row' }, h('button', { class: 'btn small', 'data-open': 'lobbies', onclick: () => this.open('lobbies') }, 'SEE EVERY TABLE ▸'))
        : h('div', { class: 'small-text muted', style: { marginTop: '3px' } }, 'Offline: house players fill the chairs.'),
    );
    this._playLive();
  }
  // how many tables of each game are going, on the game cards
  _playLive() {
    if (this.current !== 'play' || !this._liveEls) return;
    const list = this.network.lobbies || [];
    const online = !!(this.network.caps || {}).lobbies;
    for (const id of PICK) {
      const el = this._liveEls[id];
      if (!el) continue;
      const mine = list.filter((l) => l.game === id);
      const people = mine.reduce((n, l) => n + l.humans, 0);
      const open = mine.some((l) => canQuickSit(l, id));
      el.textContent = !online ? 'HOUSE TABLE'
        : !mine.length ? 'NO TABLES YET · OPENS ONE'
        : `${mine.length} TABLE${mine.length === 1 ? '' : 'S'} · ${people} PLAYER${people === 1 ? '' : 'S'}${open ? '' : ' · OPENS ONE'}`;
      el.classList.toggle('busy', mine.length > 0);
    }
  }

  // ------------------------------------------------------------ lobbies
  // Every table with people at it, grouped by game, live. Join one that is
  // waiting; one mid-night is joined standing, to watch until it ends.
  _lobbies() {
    this._lobbyBox = h('div', { class: 'lobby-list' });
    this._fill(this._lobbyBox);
    this._renderLobbies();
    this.network.send && this.network.send('lobbies');
  }
  refreshLobbies() {
    if (this.current === 'lobbies') this._renderLobbies();
    if (this.current === 'play') this._playLive();
  }
  _renderLobbies() {
    const box = this._lobbyBox;
    if (!box) return;
    const caps = this.network.caps || {};
    const online = !!caps.lobbies;
    const list = this.network.lobbies || [];
    const scroll = this.body.scrollTop;
    box.innerHTML = '';
    const room = caps.room;
    box.append(h('div', { class: 'small-text muted' }, !online
      ? 'Offline: nobody else keeps a table tonight. Open one and the house fills the chairs.'
      : room ? `Every table in this ${room.isPublic ? 'public room' : room.code === 'LOCAL' ? 'test room' : 'room ' + room.code}. Join one, or open your own.`
      : 'Every open table on this server. Join one, or open your own.'));
    for (const game of LOBBY_GAMES) {
      const g = getGame(game);
      const mine = list.filter((l) => l.game === game);
      box.append(h('div', { class: 'section-label lobby-head g-' + game }, `${(g.short === 'POKER' ? 'HOLD\'EM' : g.short)} · ${mine.length} TABLE${mine.length === 1 ? '' : 'S'}`, FOOT[game] ? h('span', { class: 'lh-allow' }, ' · ' + FOOT[game]()) : null));
      if (!mine.length) box.append(h('div', { class: 'small-text muted lobby-none' }, online ? 'No table yet.' : 'No table.'));
      for (const l of mine) box.append(this._lobbyCard(l));
      box.append(h('div', { class: 'btn-row' }, h('button', { class: 'btn small lobby-new', 'data-new': game, onclick: () => this.onLobbyCreate && this.onLobbyCreate(game) }, `+ OPEN A ${(g.short === 'POKER' ? 'HOLD\'EM' : g.short)} TABLE`)));
    }
    this.body.scrollTop = scroll;
  }
  _lobbyCard(l) {
    const roomFor = l.members < l.maxMembers;
    const chair = !l.inNight && l.phase !== 'countdown' && l.seated < l.seats;
    const label = !roomFor ? 'FULL' : chair ? 'JOIN ▸' : 'WATCH ▸';
    const names = l.names.map((n, i) => h('span', { class: 'lc-n' + (n.seated ? ' seated' : '') + (n.connected ? '' : ' gone') }, n.name + (i < l.names.length - 1 || l.bots ? ',' : '')));
    if (l.bots) names.push(h('span', { class: 'lc-n house' }, `+${l.bots} HOUSE`));
    return h('div', { class: 'lobby-card' + (l.inNight ? ' playing' : ''), 'data-table': l.id },
      h('div', { class: 'lc-top' },
        h('span', { class: 'lc-name' }, l.name),
        h('span', { class: 'lc-count', title: 'chairs taken' }, `${l.seated}/${l.seats}`)),
      h('div', { class: 'lc-status' + (l.inNight ? ' live' : chair ? ' open' : '') }, lobbyStatus(l)),
      h('div', { class: 'lc-names' }, names),
      h('div', { class: 'lc-foot' },
        l.inNight && roomFor ? h('span', { class: 'lc-hint' }, 'a chair when this night ends') : h('span'),
        h('button', { class: 'btn small lc-join', disabled: !roomFor, 'data-join': l.id, onclick: () => this.onLobbyJoin && this.onLobbyJoin(l.id, l) }, label)));
  }

  // ------------------------------------------------------------ character
  _character() {
    const P = this.players;
    const grid = h('div', { class: 'char-grid' });
    const detailPortrait = h('canvas', { width: 56, height: 56 });
    const nameEl = h('div', { class: 'char-name' });
    const bioEl = h('div', { class: 'char-bio' });
    const render = () => {
      const c = getCharacter(P.profile.characterId);
      [...grid.children].forEach((cell) => cell.classList.toggle('selected', cell.dataset.id === c.id));
      paintPortrait(detailPortrait, c.id, 56);
      nameEl.textContent = c.name.toUpperCase();
      bioEl.textContent = c.bio;
    };
    for (const c of CHARACTERS) {
      const cv = h('canvas', { width: 42, height: 42 });
      paintPortrait(cv, c.id, 42);
      const cell = h('button', { class: 'char-cell', 'data-id': c.id, title: c.name, onclick: () => { P.setCharacter(c.id); render(); } }, cv, h('div', { class: 'nm' }, c.name.replace('The ', '')));
      grid.append(cell);
    }
    const arkaName = (this.network.caps || {}).platformNames ? this.network.platformName : null;
    const input = h('input', { type: 'text', maxlength: 16, value: arkaName || P.profile.username, spellcheck: 'false', 'aria-label': 'Username', disabled: !!arkaName });
    const commit = () => {
      if (!P.setUsername(input.value)) { input.value = P.profile.username; this.ui.toast('A name, at least. Letters and numbers.'); }
    };
    input.addEventListener('change', commit);
    input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { commit(); input.blur(); } });

    this._fill(
      h('div', { class: 'section-label' }, arkaName ? 'USERNAME · FROM ARKA' : 'USERNAME'),
      input,
      arkaName ? h('div', { class: 'small-text muted' }, 'At online tables you are known by your Arka name.') : null,
      h('div', { class: 'section-label' }, 'APPEARANCE'),
      grid,
      h('div', { class: 'char-detail' }, detailPortrait, h('div', {}, nameEl, bioEl)),
      h('div', { class: 'section-label' }, 'PROFILE'),
      h('div', { class: 'row' }, h('span', { class: 'label' }, 'Money'), h('span', { class: 'value money' }, money(P.money))),
      h('div', { class: 'row' }, h('span', { class: 'label' }, 'After you die'), h('span', { class: 'value' }, money(TABLE.STARTING_BALANCE))),
      h('div', { class: 'row' }, h('span', { class: 'label' }, 'Current status'), h('span', { class: 'value' }, this.getStatus())),
      h('div', { class: 'row' }, h('span', { class: 'label' }, 'Nights survived'), h('span', { class: 'value' }, String(P.stats.wins))),
    );
    render();
  }

  // ------------------------------------------------------------ stats
  _stats() {
    const s = this.players.stats;
    const row = (l, v) => h('div', { class: 'row' }, h('span', { class: 'label' }, l), h('span', { class: 'value' }, v));
    const rate = s.gamesPlayed ? Math.round((s.wins / s.gamesPlayed) * 100) + '%' : '—';
    const since = s.firstVisit ? new Date(s.firstVisit).toLocaleDateString() : '—';
    const hist = h('div', { class: 'history' });
    if (!s.history.length) hist.append(h('div', { class: 'muted small-text' }, 'No nights recorded. The ledger is hungry.'));
    for (const g of s.history) {
      hist.append(h('div', { class: 'row' },
        h('span', { class: g.won ? 'st-winner' : 'st-eliminated' }, g.won ? 'SURVIVED' : `SETTLED ${ordinal(g.place || 0)}`),
        h('span', { class: 'muted' }, `${g.players}p · ${g.rounds} rnd`),
        h('span', { class: 'value' }, g.won ? money(g.balance) : '—')));
    }
    this._fill(
      h('div', { class: 'section-label' }, 'THE LEDGER'),
      row('Nights played', String(s.gamesPlayed)),
      row('Nights survived', String(s.wins)),
      row('Times settled', String(s.timesSettled)),
      row('Survival rate', rate),
      row('Best finish', s.bestFinish ? ordinal(s.bestFinish) : '—'),
      row('Rounds survived', String(s.roundsSurvived)),
      row('Money now', money(this.players.money)),
      row('Richest ever', money(Math.max(s.richest || 0, this.players.money))),
      row('Total winnings', money(s.totalWinnings)),
      row('Biggest pot', money(s.biggestPot)),
      row('Tables joined', String(s.tablesJoined)),
      row('First seen', since),
      h('div', { class: 'section-label' }, 'RECENT NIGHTS'),
      hist,
      h('div', { class: 'section-label' }, 'GAMES OF THE HOUSE'),
      ...GAMES.map((g) => row(g.name, g.status === 'ready' ? 'OPEN' : 'LOCKED')),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn small danger', onclick: () => {
        if (confirm('Burn the ledger? All statistics will be erased.')) { this.players.resetStats(); this.open('stats'); this.open('stats'); }
      } }, 'BURN THE LEDGER')),
    );
  }

  // ------------------------------------------------------------ leaderboard
  // Everyone online right now, richest first (live), and on Arka the
  // richest anyone has ever been at this game.
  _leaderboard() {
    const net = this.network, P = this.players;
    this._lbHead = h('div', { class: 'section-label' });
    this._lbList = h('div', { class: 'lb-list' });
    this._lbNote = h('div', { class: 'small-text muted lb-note' });
    const ever = net.hasArkaBoard ? h('div', { class: 'lb-list' }, h('div', { class: 'small-text muted' }, 'Asking Arka...')) : null;
    this._fill(
      this._lbHead, this._lbList, this._lbNote,
      h('div', { class: 'section-label' }, 'YOUR MONEY'),
      h('div', { class: 'row' }, h('span', { class: 'label' }, 'Saved'), h('span', { class: 'value money' }, money(P.money))),
      h('div', { class: 'small-text muted' }, `Your money is kept from night to night. Survive and you keep the table. Die, or walk out mid-night, and you start again with ${money(TABLE.STARTING_BALANCE)}.`),
      ever ? h('div', { class: 'section-label' }, 'RICHEST EVER · ARKA') : null,
      ever,
    );
    this.refreshLeaderboard(net.leaderboard);
    if (ever) {
      net.richestEver(10).then((r) => {
        if (this.current !== 'leaderboard') return;
        ever.innerHTML = '';
        const top = (r && r.top) || [];
        if (!top.length) ever.append(h('div', { class: 'small-text muted' }, r ? 'Nobody yet. Be the first.' : 'Arka did not answer.'));
        for (const t of top) ever.append(this._lbRow(t.rank, t.name, t.score, !!t.me));
        if (r && r.mine && !top.some((t) => t.me)) ever.append(this._lbRow(r.mine.rank, 'You', r.mine.score, true));
      });
    }
  }
  _lbRow(rank, name, amount, me, extra) {
    return h('div', { class: 'row lb-row' + (me ? ' me' : '') + (rank === 1 ? ' first' : '') },
      h('span', { class: 'lb-rank' }, rank === 1 ? '♛' : String(rank)),
      h('span', { class: 'lb-name' }, String(name || 'Player') + (me ? ' (you)' : ''), extra ? h('span', { class: 'lb-tag' }, extra) : null),
      h('span', { class: 'lb-money' }, money(amount)));
  }
  // the online list, live: called whenever the leaderboard changes
  refreshLeaderboard(lb) {
    if (this.current !== 'leaderboard' || !this._lbList) return;
    const entries = (lb && lb.entries) || [];
    const scope = (lb && lb.scope) || this.network.mode;
    const where = scope === 'offline' ? 'OFFLINE' : scope === 'server' ? 'THIS SERVER' : String(scope).toUpperCase();
    this._lbHead.textContent = `ONLINE NOW · ${entries.length} · ${where}`;
    this._lbList.innerHTML = '';
    if (!entries.length) this._lbList.append(h('div', { class: 'small-text muted' }, 'Counting the room...'));
    const atTable = new Set(((this.session && this.session.state && this.session.state.players) || []).filter((p) => p.status === 'playing').map((p) => p.username));
    entries.forEach((e, i) => this._lbList.append(this._lbRow(i + 1, e.name, e.money, e.me, atTable.has(e.name) ? 'AT THE TABLE' : null)));
    this._lbNote.textContent = scope === 'offline'
      ? 'Offline: only you are here. Play on Arka to see who is richest.'
      : 'Only players online right now. Their money moves as they play.';
  }

  // ------------------------------------------------------------ settings
  _settings() {
    const S = this.settings;
    const slider = (key, label, min = 0, max = 1, step = 0.05) => {
      const input = h('input', { type: 'range', min, max, step, value: S.get(key), 'aria-label': label });
      const fill = () => input.style.setProperty('--fill', ((input.value - min) / (max - min)) * 100 + '%');
      input.addEventListener('input', () => { S.set(key, Number(input.value)); fill(); });
      fill();
      return h('div', { class: 'row' }, h('span', { class: 'label' }, label), input);
    };
    const toggle = (key, label) => {
      const b = h('button', { class: 'toggle' });
      const sync = () => { b.textContent = S.get(key) ? 'ON' : 'OFF'; b.classList.toggle('on', !!S.get(key)); };
      b.addEventListener('click', () => { S.set(key, !S.get(key)); sync(); });
      sync();
      return h('div', { class: 'row' }, h('span', { class: 'label' }, label), b);
    };
    this._fill(
      h('div', { class: 'section-label' }, 'SOUND'),
      slider('master', 'Master'), slider('music', 'Music'), slider('ambience', 'Ambience'), slider('sfx', 'Effects'), slider('voice', 'Dealer voice'),
      h('div', { class: 'section-label' }, 'PICTURE'),
      slider('flicker', 'Light flicker'),
      slider('grain', 'Film grain'),
      slider('smoke', 'Smoke', 0, 1.5),
      toggle('bloom', 'Glow'),
      toggle('limitedPalette', 'Limited palette'),
      toggle('dither', 'Dithering'),
      toggle('scanlines', 'Scanlines'),
      toggle('integerScale', 'Pixel-perfect scale'),
      h('div', { class: 'section-label' }, 'TEXT'),
      slider('textSpeed', 'Dealer speech speed', 0.5, 2, 0.1),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn small', onclick: () => this._fullscreen() }, 'FULLSCREEN'),
        h('button', { class: 'btn small', onclick: () => { S.reset(); this.current = null; this.open('settings'); } }, 'DEFAULTS')),
      h('div', { class: 'muted small-text', style: { marginTop: '5px' } }, 'Light flicker at 0 keeps the room steady for sensitive eyes.'),
    );
  }
  _fullscreen() {
    const el = document.documentElement;
    if (document.fullscreenElement) document.exitFullscreen?.();
    else el.requestFullscreen?.().catch(() => this.ui.toast('Fullscreen refused.'));
  }

  // ------------------------------------------------------------ private table
  _private() {
    const caps = this.network.caps || {};
    if (caps.kind === 'arka' || caps.kind === 'arka-test') return this._privateArka(caps);
    const online = this.network.mode === 'server';
    let seats = 4;
    const seatBtns = h('div', { class: 'btn-row' });
    const renderSeats = () => [...seatBtns.children].forEach((b) => b.classList.toggle('selected', Number(b.dataset.n) === seats));
    for (let n = TABLE.MIN_SEATS; n <= TABLE.MAX_SEATS; n++) {
      seatBtns.append(h('button', { class: 'btn small', 'data-n': n, onclick: () => { seats = n; renderSeats(); } }, `${n} CHAIRS`));
    }
    renderSeats();
    const gameBtns = h('div', { class: 'btn-row' });
    const renderGames = () => [...gameBtns.children].forEach((b) => b.classList.toggle('selected', b.dataset.g === this.game));
    for (const id of PICK) gameBtns.append(h('button', { class: 'btn small', 'data-g': id, title: getGame(id).subtitle, onclick: () => { this.game = id; renderGames(); } }, getGame(id).short || getGame(id).name.toUpperCase()));
    renderGames();
    const code = h('input', { type: 'text', class: 'code', maxlength: 4, placeholder: '····', spellcheck: 'false', 'aria-label': 'Table code' });
    code.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') join(); });
    const join = () => {
      const v = code.value.trim().toUpperCase();
      if (v.length !== 4) return this.ui.toast('Four letters. The code is four letters.');
      this.onPrivateJoin(v);
    };
    this._fill(
      h('div', { class: 'small-text muted' }, online
        ? 'Open a table only those with the code may find. You choose who sits, and when the night begins.'
        : 'Offline: you may open a private table and seat house players. Friends can join once the table is online.'),
      h('div', { class: 'section-label' }, 'OPEN A TABLE'),
      h('div', { class: 'small-text' }, 'How many chairs?'),
      seatBtns,
      h('div', { class: 'small-text' }, 'Which game? (you can change it in the lobby)'),
      gameBtns,
      h('div', { class: 'btn-row' }, h('button', { class: 'btn primary', onclick: () => this.onPrivateCreate(seats, this.game) }, 'OPEN TABLE')),
      h('div', { class: 'section-label' }, 'JOIN BY CODE'),
      code,
      h('div', { class: 'btn-row' }, h('button', { class: 'btn', disabled: !online, onclick: join }, 'KNOCK')),
      !online ? h('div', { class: 'small-text muted', style: { marginTop: '3px' } }, this.network.notice || 'Play on Arka, or run "npm start", to share tables with friends.') : null,
    );
  }

  // On Arka the rooms themselves (public, private code, join by code, invites)
  // live in Arka's own room menu. The game shows where you are and lets you sit.
  _privateArka(caps) {
    const room = caps.room || {};
    const test = caps.kind === 'arka-test';
    const row = (l, v) => h('div', { class: 'row' }, h('span', { class: 'label' }, l), h('span', { class: 'value' }, v));
    const players = this.network.presence && this.network.presence.online || 1;
    const gameBtns = h('div', { class: 'btn-row' });
    const renderGames = () => [...gameBtns.children].forEach((b) => b.classList.toggle('selected', b.dataset.g === this.game));
    for (const id of PICK) gameBtns.append(h('button', { class: 'btn small', 'data-g': id, title: getGame(id).subtitle, onclick: () => { this.game = id; renderGames(); } }, getGame(id).short || getGame(id).name.toUpperCase()));
    renderGames();
    this._fill(
      h('div', { class: 'section-label' }, 'THIS ROOM'),
      row('Room', room.isPublic ? 'PUBLIC MATCHMAKING' : (room.code === 'LOCAL' ? 'LOCAL TEST ROOM' : `PRIVATE · ${room.code}`)),
      row(test ? 'Tabs here' : 'Players here', String(players)),
      h('div', { class: 'section-label' }, test ? 'TEST MODE' : 'PRIVATE TABLES'),
      test
        ? h('div', { class: 'small-text' }, 'Arka test mode: every tab of this browser on this page shares one room, with as many tables as you open. Add #public to the address to try public-table rules.')
        : h('div', { class: 'small-text' }, 'Open Arka\'s room menu and choose Private room to get a code. Friends choose Join with code, or accept your invite. Everyone in the room sees its tables in LOBBIES.'),
      h('div', { class: 'section-label' }, 'OPEN A TABLE IN THIS ROOM'),
      h('div', { class: 'small-text' }, 'Which game?'),
      gameBtns,
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn primary', onclick: () => this.onPrivateCreate(TABLE.QUICKPLAY_SEATS, this.game) }, 'OPEN TABLE'),
        h('button', { class: 'btn', disabled: !caps.invite, title: caps.invite ? '' : 'Invites work when playing on Arka', onclick: async () => { const r = await this.network.invite(); if (r && r.done) this.ui.toast('Invitation sent.'); } }, 'INVITE FRIENDS')),
      room.code && room.code !== 'LOCAL' ? h('div', { class: 'btn-row' }, h('button', { class: 'btn small', onclick: () => navigator.clipboard?.writeText(room.code).then(() => this.ui.toast(`Code ${room.code} copied.`), () => this.ui.toast(`The code is ${room.code}.`)) }, 'COPY CODE')) : null,
      h('div', { class: 'small-text muted', style: { marginTop: '4px' } }, room.isPublic
        ? 'Public tables start on their own when every seated player is ready. Private rooms get a host, chair controls and house players.'
        : 'The first player at each table is its host: chairs, game choice and house players are theirs to decide.'),
    );
  }
}

export function statusText(status) { return STATUS_LABEL[status] || status; }
