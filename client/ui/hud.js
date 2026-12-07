// TableHUD: everything drawn over the room while seated.
import { $, h, money, ordinal } from './dom.js';
import { getCharacter } from '../../shared/characters.js';
import { PHASE, STATUS, STATUS_LABEL, cardLabel } from '../../shared/constants.js';
import { portraitCanvas } from './portrait.js';

export class TableHUD {
  constructor({ ui, session, seating, onLeave, onSettings }) {
    Object.assign(this, { ui, session, seating, onLeave, onSettings });
    this.el = $('#hud');
    this.plates = $('#plates');
    this.myPlate = $('#my-plate');
    this.actions = $('#hud-actions');
    this.results = $('#results');
    this.pause = $('#pause');
    this.card = $('#profile-card');
    this.state = null;
    this.awaiting = null;
    this.lastResults = null;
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
    });
  }

  show() { this.el.classList.remove('hidden'); }
  hide() { this.el.classList.add('hidden'); this.togglePause(false); this.hideCard(); this.results.classList.add('hidden'); }
  get visible() { return !this.el.classList.contains('hidden'); }
  togglePause(force) {
    const show = force ?? this.pause.classList.contains('hidden');
    this.pause.classList.toggle('hidden', !show);
  }
  get paused() { return !this.pause.classList.contains('hidden'); }

  render(state) {
    this.state = state;
    if (!state) return;
    // once the table has reset, let the results card fade out on its own
    if (state.phase === PHASE.LOBBY && !this.results.classList.contains('hidden') && !this._resultsTimer) {
      const wait = Math.max(0, 7000 - (performance.now() - (this._resultsAt || 0)));
      this._resultsTimer = setTimeout(() => { this._resultsTimer = null; this.results.classList.add('hidden'); }, wait);
    }
    const me = state.players.find((p) => p.id === this.session.meId);
    // ---- table label + phase line
    const table = state.isPrivate ? `PRIVATE TABLE · ${state.code}` : 'PUBLIC TABLE';
    $('#hud-table').textContent = table;
    let phase = '';
    const seated = state.players.length;
    switch (state.phase) {
      case PHASE.LOBBY: phase = `${seated}/${state.seats} seated · ${state.players.filter((p) => p.ready).length} ready`; break;
      case PHASE.COUNTDOWN: phase = 'The doors lock...'; break;
      case PHASE.INTRO: phase = 'The house explains itself'; break;
      case PHASE.PLAYING: phase = `Round ${state.round} · Ante ${money(state.ante)} · Pot ${money(state.pot)}`; break;
      case PHASE.ENDED: phase = 'The night is over'; break;
    }
    $('#hud-phase').textContent = phase;

    // ---- nameplates
    this.plates.innerHTML = '';
    for (const a of this.seating.nameplateAnchors()) {
      const p = a.player;
      const style = { left: `${Math.round(a.x)}px`, top: `${Math.round(Math.max(30, a.y))}px` };
      if (!p) {
        // empty chairs only matter while a private host is filling the table
        if (!state.isPrivate || state.phase !== PHASE.LOBBY) continue;
        this.plates.append(h('div', { class: 'plate empty', style }, h('div', { class: 'pn' }, 'OPEN CHAIR')));
        continue;
      }
      const cls = ['plate', p.status === STATUS.ELIMINATED && 'eliminated', p.status === STATUS.WINNER && 'winner'].filter(Boolean).join(' ');
      const plate = h('div', { class: cls, style, onclick: (e) => { e.stopPropagation(); this.showCard(p, a.x, a.y); } },
        h('div', { class: 'pn' }, p.username),
        h('div', { class: 'pb' }, money(p.balance)),
        h('div', { class: `ps st-${p.status}` }, STATUS_LABEL[p.status] || p.status),
        p.id === state.hostId ? h('span', { class: 'tag' }, 'HOST') : p.isBot ? h('span', { class: 'tag' }, 'HOUSE') : null,
        p.card && p.revealed ? h('span', { class: 'card-tag' + (/[♥♦]/.test(cardLabel(p.card)) ? ' red' : '') }, cardLabel(p.card)) : null,
      );
      this.plates.append(plate);
    }
    this._separatePlates();

    // ---- my plate
    this.myPlate.innerHTML = '';
    if (me) {
      const cv = h('canvas', { width: 24, height: 24 });
      cv.getContext('2d').drawImage(portraitCanvas(me.characterId, 24, { sheet: me.status === STATUS.ELIMINATED }), 0, 0);
      this.myPlate.append(cv, h('div', {},
        h('div', { class: 'pn' }, me.username + (me.id === state.hostId ? ' ◆' : '')),
        h('div', { class: 'pb' }, money(me.balance) + (me.card && !me.card.hidden ? '  ·  ' + cardLabel(me.card) : '')),
        h('div', { class: `ps st-${me.status}` }, (state.phase === PHASE.LOBBY && state.isPrivate && me.id === state.hostId) ? 'HOSTING' : (STATUS_LABEL[me.status] || me.status))));
      this.myPlate.onclick = (e) => { e.stopPropagation(); this.showCard(me, 60, 200); };
    }
    this.renderActions(state, me);
  }

  setAwaiting(a) { this.awaiting = a; if (this.state) this.renderActions(this.state, this.state.players.find((p) => p.id === this.session.meId)); }

  // Keep nameplates on screen and nudge apart any that overlap (wide tables
  // put neighbouring seats' plates close together). Positions are in virtual px.
  _separatePlates() {
    const items = [...this.plates.children].map((el) => {
      const w = el.offsetWidth, hgt = el.offsetHeight;
      return { el, w, h: hgt, x: parseFloat(el.style.left) - w / 2, y: parseFloat(el.style.top) - hgt };
    });
    const clamp = (r) => { r.x = Math.max(3, Math.min(477 - r.w, r.x)); r.y = Math.max(26, r.y); };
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

  renderActions(state, me) {
    const A = this.actions;
    A.innerHTML = '';
    if (!me) return;
    const S = this.session;
    const hint = (t) => A.append(h('div', { class: 'hint' }, t));
    if (state.phase === PHASE.LOBBY) {
      if (state.isPrivate && state.hostId === me.id) {
        const row = h('div', { class: 'btn-row' },
          h('button', { class: 'btn small', disabled: state.players.length >= state.seats, onclick: () => S.addBot() }, '+ HOUSE PLAYER'),
          h('button', { class: 'btn small', disabled: !state.players.some((p) => p.isBot), onclick: () => S.removeBot(null) }, '− HOUSE'));
        A.append(row);
        const others = state.players.filter((p) => p.id !== me.id);
        const canStart = state.players.length >= 2 && others.every((p) => p.ready);
        A.append(h('button', { class: 'btn primary' + (canStart ? ' pulse' : ''), disabled: !canStart, onclick: () => S.start() }, 'BEGIN THE NIGHT'));
        hint(state.players.length < 2 ? 'Invite a house player, or share the code.' : canStart ? 'The others are ready. Begin when you wish.' : 'Waiting on the others.');
      } else {
        A.append(h('button', { class: 'btn ' + (me.ready ? '' : 'primary pulse'), onclick: () => S.setReady(!me.ready) }, me.ready ? 'NOT READY' : 'READY'));
        hint(me.ready ? (state.players.length < state.seats ? 'Waiting for the chairs to fill...' : 'Waiting for the others...') : 'Press when you are ready to begin.');
      }
    } else if (state.phase === PHASE.COUNTDOWN) {
      hint('No turning back now.');
    } else if (state.phase === PHASE.INTRO || state.phase === PHASE.PLAYING) {
      if (me.status === STATUS.ELIMINATED) hint('You have been settled. Watch, or leave.');
      else if (this.awaiting === 'reveal' && me.card && !me.revealed) {
        A.append(h('button', { class: 'btn primary pulse', onclick: () => S.reveal() }, 'TURN YOUR CARD'));
        hint('[SPACE]');
      } else hint(state.phase === PHASE.INTRO ? 'Listen.' : 'Watch the cards.');
    } else if (state.phase === PHASE.ENDED) {
      hint('Another night begins soon.');
    }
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
    const st = this.state, me = st && st.players.find((p) => p.id === this.session.meId);
    if (st && st.phase === PHASE.LOBBY && me) {
      if (!me.ready && !(st.isPrivate && st.hostId === me.id)) this.session.setReady(true);
    } else this._wantRematch = true;
  }
  consumeRematch() { const r = this._wantRematch; this._wantRematch = false; return r; }

  showCard(p, x, y) {
    const c = getCharacter(p.characterId);
    const C = this.card;
    C.innerHTML = '';
    const cv = h('canvas', { width: 44, height: 44 });
    cv.getContext('2d').drawImage(portraitCanvas(p.characterId, 44, { sheet: p.status === STATUS.ELIMINATED }), 0, 0);
    const row = (l, v, cls = 'value') => h('div', { class: 'row' }, h('span', { class: 'label' }, l), h('span', { class: cls }, v));
    C.append(cv, h('div', { style: { flex: '1', minWidth: 0 } },
      h('div', { class: 'pc-name' }, p.username),
      h('div', { class: 'pc-char' }, c.name.toUpperCase() + (p.isBot ? ' · HOUSE' : '')),
      row('Balance', money(p.balance)),
      row('Status', STATUS_LABEL[p.status] || p.status, `st-${p.status}`),
      row('Nights won', String(p.wins ?? 0)),
      h('div', { class: 'pc-bio' }, c.bio)));
    const left = Math.max(4, Math.min(480 - 154, x - 75));
    const top = Math.max(26, Math.min(270 - 80, y + 4));
    Object.assign(C.style, { left: left + 'px', top: top + 'px' });
    C.classList.remove('hidden');
  }
  hideCard() { this.card.classList.add('hidden'); }
}
