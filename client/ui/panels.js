// Side panels: CHARACTER, STATISTICS, SETTINGS, PRIVATE TABLE.
import { $, h, money, ordinal } from './dom.js';
import { CHARACTERS, getCharacter } from '../../shared/characters.js';
import { TABLE, STATUS_LABEL } from '../../shared/constants.js';
import { GAMES } from '../../shared/games/registry.js';
import { portraitCanvas } from './portrait.js';

export class Panels {
  constructor({ ui, players, settings, network, session, onClose, onPrivateCreate, onPrivateJoin, getStatus }) {
    Object.assign(this, { ui, players, settings, network, session, onClose, onPrivateCreate, onPrivateJoin, getStatus });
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
    const builders = { character: this._character, stats: this._stats, settings: this._settings, private: this._private };
    this.title.textContent = { character: 'CHARACTER', stats: 'STATISTICS', settings: 'SETTINGS', private: 'PRIVATE TABLE' }[kind];
    builders[kind].call(this);
  }
  close() {
    if (!this.current) return;
    this.current = null;
    this.el.classList.add('hidden');
    document.getElementById('ui-root').classList.remove('panel-open');
    this.onClose && this.onClose();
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
      const src = portraitCanvas(c.id, 56);
      detailPortrait.getContext('2d').drawImage(src, 0, 0);
      nameEl.textContent = c.name.toUpperCase();
      bioEl.textContent = c.bio;
    };
    for (const c of CHARACTERS) {
      const cv = h('canvas', { width: 42, height: 42 });
      cv.getContext('2d').drawImage(portraitCanvas(c.id, 42), 0, 0);
      const cell = h('button', { class: 'char-cell', 'data-id': c.id, title: c.name, onclick: () => { P.setCharacter(c.id); render(); } }, cv, h('div', { class: 'nm' }, c.name.replace('The ', '')));
      grid.append(cell);
    }
    const input = h('input', { type: 'text', maxlength: 16, value: P.profile.username, spellcheck: 'false', 'aria-label': 'Username' });
    const commit = () => {
      if (!P.setUsername(input.value)) { input.value = P.profile.username; this.ui.toast('A name, at least. Letters and numbers.'); }
    };
    input.addEventListener('change', commit);
    input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { commit(); input.blur(); } });

    this._fill(
      h('div', { class: 'section-label' }, 'USERNAME'),
      input,
      h('div', { class: 'section-label' }, 'APPEARANCE'),
      grid,
      h('div', { class: 'char-detail' }, detailPortrait, h('div', {}, nameEl, bioEl)),
      h('div', { class: 'section-label' }, 'PROFILE'),
      h('div', { class: 'row' }, h('span', { class: 'label' }, 'Starting balance'), h('span', { class: 'value' }, money(TABLE.STARTING_BALANCE))),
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
    const online = this.network.mode === 'online';
    let seats = 4;
    const seatBtns = h('div', { class: 'btn-row' });
    const renderSeats = () => [...seatBtns.children].forEach((b) => b.classList.toggle('selected', Number(b.dataset.n) === seats));
    for (let n = TABLE.MIN_SEATS; n <= TABLE.MAX_SEATS; n++) {
      seatBtns.append(h('button', { class: 'btn small', 'data-n': n, onclick: () => { seats = n; renderSeats(); } }, `${n} CHAIRS`));
    }
    renderSeats();
    const code = h('input', { type: 'text', class: 'code', maxlength: 4, placeholder: '····', spellcheck: 'false', 'aria-label': 'Table code' });
    code.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') join(); });
    const join = () => {
      const v = code.value.trim().toUpperCase();
      if (v.length !== 4) return this.ui.toast('Four letters. The code is four letters.');
      this.onPrivateJoin(v);
    };
    this._fill(
      h('div', { class: 'small-text muted' }, online
        ? 'Open a table only those with the code may find. You choose who sits.'
        : 'Offline: you may open a private table and invite house players. Friends can join once the house server is running.'),
      h('div', { class: 'section-label' }, 'OPEN A TABLE'),
      h('div', { class: 'small-text' }, 'How many chairs?'),
      seatBtns,
      h('div', { class: 'btn-row' }, h('button', { class: 'btn primary', onclick: () => this.onPrivateCreate(seats) }, 'OPEN TABLE')),
      h('div', { class: 'section-label' }, 'JOIN BY CODE'),
      code,
      h('div', { class: 'btn-row' }, h('button', { class: 'btn', disabled: !online, onclick: join }, 'KNOCK')),
      !online ? h('div', { class: 'small-text muted', style: { marginTop: '3px' } }, 'Run "npm start" to host tables for friends.') : null,
    );
  }
}

export function statusText(status) { return STATUS_LABEL[status] || status; }
