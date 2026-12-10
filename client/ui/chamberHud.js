// ChamberHUD: the HUD's half of THE CHAMBER. TableHUD owns the screen; this
// fills its pieces while the chamber is on the table:
//   the bar at the top centre: the phase banner and its clock
//     (BIDS 12 → REVEAL → AIM 8 → SHOT), the pot, "LIVE x · EMPTY y left",
//   the controls at the bottom right: the bid (−/+ $50, +$100 / +$500 / +$1K,
//     ALL, CLEAR, PUT YOUR CUP DOWN), the bribe row, and while you hold the
//     gun the targets with their odds and payout, and the trigger,
//   every line of the table chart: lives as three marks, the bid after the
//     reveal, the gun on whoever holds it, EXPOSED on the lowest bidder,
//   your own plate's line (your chips, and how much of them is the house's),
//   the hurt overlay (a cracked red edge) while you carry damage,
//   the bring-in control before you ready up,
//   THE DOOR before every reload (STAY, or CASH OUT with your own money),
//   and THE LAST BET across the middle.
// Everything shown comes from the synchronized state; everything done is
// asked of the authority through the session.
import { h, money } from './dom.js';
import { PHASE, STATUS } from '../../shared/constants.js';
import { BRIBES, CHAMBER, bribeRefusal, maxBringIn, oddsText, selfPayout } from '../../shared/games/chamber.js';

const PHASE_WORD = { loading: 'THE LOADING', bidding: 'BIDS', reveal: 'REVEAL', aim: 'AIM', shot: 'SHOT', final: 'THE LAST BET', payout: 'THE PAYOUT', door: 'THE DOOR', cashout: 'THE DOOR', idle: '' };
const BID_BRIBES = ['peek', 'whisper'];
const AIM_BRIBES = ['respin', 'pocket', 'veto', 'second'];
const marks = (n) => '●'.repeat(Math.max(0, n)) + '○'.repeat(Math.max(0, CHAMBER.LIVES - n));

export class ChamberHUD {
  constructor(hud) {
    this.hud = hud;
    this.draft = 0;           // the bid you are building
    this._draftPull = null;   // the pull it was built for
    this._sentAt = 0;
    this._sendTimer = null;
    this.clockEnd = 0;        // local deadline of the bids or the aim
    this._clockFor = null;
    this.whisperPick = false; // choosing whom to WHISPER about
    this._aimSent = null;     // the target asked for (until the table says so)
    this._fired = null;       // the pull you pulled the trigger on
    this.hurt = null;         // the cracked red edge
    this.title = null;        // THE LAST BET
  }

  of(state) { return state && state.chamber ? state.chamber : null; }
  seatOf(s, id) { return s ? s.seats.find((x) => x.playerId === id) || null : null; }
  chips(st) { return st ? st.allow + st.own : 0; }
  name(state, id) { const p = state.players.find((x) => x.id === id); return p ? p.username : '—'; }

  // ---------------------------------------------------------------- state
  onState(state, me) {
    const s = this.of(state);
    this._hurt(s && me ? this.seatOf(s, me.id) : null, state);
    if (!s) { this.clockEnd = 0; this.draft = 0; this._draftPull = null; this.whisperPick = false; return; }
    // the clock of the bids, or of the aim
    const w = s.bidding || s.aiming || s.door;
    const key = w ? s.phase + ':' + s.pullNo : null;
    if (w) {
      const end = performance.now() + (w.left || 0);
      if (key !== this._clockFor || Math.abs(end - this.clockEnd) > 800) this.clockEnd = end;
    } else this.clockEnd = 0;
    this._clockFor = key;
    // a fresh bid window: start from what the table has for you
    if (s.phase === 'bidding') {
      if (this._draftPull !== s.pullNo) { this._draftPull = s.pullNo; this.draft = s.mine ? s.mine.bid : 0; this.whisperPick = false; }
      else if (s.mine && performance.now() - this._sentAt > 700) this.draft = s.mine.bid;
    } else { this._draftPull = null; this.whisperPick = false; }
    if (s.phase !== 'aim') this._aimSent = null;
    if (this._aimSent && s.target === this._aimSent.target) this._aimSent = null;
  }

  phaseText(state) {
    const s = this.of(state);
    if (!s) return null;
    if (!s.pullNo) return 'The house loads the gun';
    return `${s.final ? 'THE LAST BET' : 'Cylinder ' + this.cylNo(s) + ' of ' + (s.cylinders || CHAMBER.CYLINDERS) + ' · Pull ' + s.pullNo} · Pot ${money(state.pot || 0)}`;
  }
  cylNo(s) { return Math.max(1, s.loadingNo || 1); }

  // ---------------------------------------------------------------- the top bar
  bar(state) {
    const s = this.of(state);
    if (!s) return null;
    const c = s.counts;
    const node = h('div', { class: 'house-bar chamber-bar' + (s.final ? ' final' : '') });
    const word = PHASE_WORD[s.phase] || '';
    const clock = this.clockEnd ? h('span', { class: 'cb-clock', 'data-chclock': '1' }, String(Math.max(0, Math.ceil((this.clockEnd - performance.now()) / 1000)))) : null;
    // BIDS → REVEAL → AIM → SHOT, the one now lit
    const steps = h('div', { class: 'cb-steps' });
    for (const k of ['bidding', 'reveal', 'aim', 'shot']) {
      steps.append(h('span', { class: 'cb-step' + (s.phase === k ? ' on' : '') }, PHASE_WORD[k], s.phase === k && clock ? clock : null));
    }
    const door = s.phase === 'door' || s.phase === 'cashout';
    const title = door ? (s.phase === 'door' && clock ? h('span', {}, 'THE DOOR ', clock) : 'THE DOOR')
      : s.final ? 'THE LAST BET' : s.phase === 'loading' ? 'THE LOADING' : s.phase === 'payout' ? 'THE PAYOUT' : `PULL ${s.pullNo}`;
    const cyl = s.final ? 'THE LAST CYLINDER' : `CYLINDER ${this.cylNo(s)} OF ${s.cylinders || CHAMBER.CYLINDERS}`;
    node.append(h('div', { class: 'cb-title' + (door ? ' door' : '') }, title), h('div', { class: 'cb-cyl' }, cyl), steps);
    node.append(h('div', { class: 'pk-pot' }, h('span', { class: 'pk-l' }, 'POT'), ' ', money(state.pot || 0)));
    const unk = c.unknown ? ` · ${c.unknown} UNKNOWN` : '';
    node.append(h('div', { class: 'cb-left' }, h('span', { class: 'live' }, `LIVE ${c.live}`), ' · ', h('span', { class: 'empty' }, `EMPTY ${c.empty}`), ` left${unk}`));
    if (s.mine && s.mine.peek && (s.phase === 'bidding' || s.phase === 'reveal' || s.phase === 'aim')) {
      node.append(h('div', { class: 'cb-peek ' + (s.mine.peek.live ? 'live' : 'empty') }, s.mine.peek.live ? 'YOU SAW IT: LIVE' : 'YOU SAW IT: EMPTY'));
    }
    return node;
  }
  // every frame: the clock in the bar
  tick() {
    if (!this.clockEnd) return;
    const el = document.querySelector('[data-chclock]');
    if (!el) return;
    const sec = Math.max(0, Math.ceil((this.clockEnd - performance.now()) / 1000));
    const t = String(sec);
    if (el.textContent !== t) el.textContent = t;
    el.classList.toggle('urgent', sec <= 3);
  }

  // ---------------------------------------------------------------- the chart
  // what a player's line says while the chamber is on, and its marks
  plate(state, p) {
    const s = this.of(state);
    if (!s) return null;
    const st = this.seatOf(s, p.id);
    if (!st) return null;
    let text = '', cls = [], tag = '', timer = null;
    const rv = s.reveal && (s.phase === 'reveal' || s.phase === 'aim' || s.phase === 'shot') ? s.reveal.bids.find((b) => b.playerId === p.id) : null;
    if (st.lives <= 0) { text = 'DEAD'; cls.push('eliminated'); }
    else if (st.out) { text = `CASHED OUT ${money(st.own)}`; cls.push('winner', 'cashed'); }
    else if (s.phase === 'door') { text = st.chose ? 'DECIDED' : 'AT THE DOOR...'; cls.push('betting'); if (!st.chose) timer = { id: 'door' + s.loadingNo, left: s.door ? s.door.left : 0 }; }
    else if (s.phase === 'bidding') { text = st.cup === 'sealed' ? 'CUP DOWN' : st.cup === 'down' ? 'BIDDING...' : 'THINKING...'; cls.push('betting'); }
    else if (rv) text = `BID ${money(rv.amount)}`;
    else if (s.phase === 'payout' && p.status === STATUS.WINNER) { text = 'SURVIVES'; cls.push('winner'); }
    if (s.holder === p.id && (s.phase === 'aim' || s.phase === 'shot' || s.phase === 'reveal')) {
      tag = 'GUN';
      if (s.phase === 'aim' && s.aiming) { cls.push('turn'); timer = { id: 'ch' + s.pullNo, left: s.aiming.left }; }
      if (s.target && s.phase !== 'reveal') text = s.target === p.id ? '→ THEMSELF' : `→ ${this.name(state, s.target).toUpperCase()}`;
    }
    // EXPOSED from the reveal to the shot, never on a walker
    const exposed = s.exposed === p.id && (s.phase === 'reveal' || s.phase === 'aim' || s.phase === 'shot') && st.lives > 0 && !st.out;
    if (exposed) cls.push('exposed');
    if (s.target === p.id && s.holder !== p.id && s.phase !== 'bidding') cls.push('targeted');
    return { text, cls, tag, exposed, marks: marks(st.lives), dmg: st.damage || 0, timer, chips: this.chips(st) };
  }

  myLine(state, me) {
    const s = this.of(state);
    if (!s) return null;
    const st = this.seatOf(s, me.id);
    if (!st) return null;
    const chips = this.chips(st);
    const pb = st.out ? `${money(st.own)}  ·  taken off the table` : `${money(chips)}  ·  house ${money(st.allow)}`;
    let line = `LIVES ${marks(st.lives)}`;
    if (st.lives <= 0) line = 'DEAD';
    else if (st.out) line = 'CASHED OUT · ALIVE';
    else if (s.phase === 'door' && s.mine && s.mine.door) line += s.mine.door === 'out' ? ' · GOING' : ' · STAYING';
    else if (s.phase === 'bidding' && s.mine) line += s.mine.sealed ? ` · CUP DOWN ${money(s.mine.bid)}` : '';
    else if (s.holder === me.id && (s.phase === 'aim' || s.phase === 'shot')) line += ' · YOUR GUN';
    else if (s.exposed === me.id && (s.phase === 'reveal' || s.phase === 'aim' || s.phase === 'shot')) line += ' · EXPOSED';
    return { pb, st: line, wide: true };
  }

  // ---------------------------------------------------------------- controls
  key(state, me) {
    const s = this.of(state);
    if (!s) return null;
    const st = this.seatOf(s, me.id);
    return JSON.stringify([s.phase, s.pullNo, s.holder, s.target, s.committed, s.exposed, !!s.aiming, s.prices, st && [st.allow, st.own, st.lives, st.out], s.door && s.door.last, state.pot,
      s.mine, this.draft, this.whisperPick, this._aimSent, this._fired === s.pullNo, me.status, me.lean,
      state.players.map((p) => p.status).join()]);
  }

  actions(state, me, A, { btn, row, hint, leanBtn }) {
    const s = this.of(state);
    const st = this.seatOf(s, me.id);
    if (st && st.out) { hint(`You walked out with ${money(st.own)}. Watch them, or leave.`); return; }
    if (!st || st.lives <= 0 || me.status !== STATUS.PLAYING) { hint(st && st.lives <= 0 ? 'Your night is over. What you kept back is still yours.' : 'Watch the gun.'); row(leanBtn()); return; }
    if (s.phase === 'door') { this._doorPanel(state, s, st, me, A); return; }
    if (s.phase === 'bidding') { this._bidPanel(state, s, st, me, A, btn, hint); return; }
    if (s.phase === 'aim' && !s.committed) {
      if (s.holder === me.id) { this._aimPanel(state, s, st, me, A, btn); return; }
      this._watchAim(state, s, st, me, A, btn, hint);
      row(leanBtn());
      return;
    }
    hint({
      loading: 'He loads. Count what goes in.',
      reveal: 'The cups lift.',
      aim: 'The trigger is pulled.',
      shot: 'Hold your breath.',
      final: 'The lights go down.',
      payout: 'The house pays whoever is still in the chair.',
      cashout: 'The door shuts.',
    }[s.phase] || 'Watch the gun.');
    row(leanBtn());
  }

  // THE DOOR: before every reload, stay for the pot or take your own money
  // and go, alive. Everyone chooses at once; nobody sees what you chose.
  _doorPanel(state, s, st, me, A) {
    const S = this.hud.session;
    const pick = s.mine ? s.mine.door : null;
    const net = st.own - st.bring;
    const last = s.door && s.door.last;
    const box = h('div', { class: 'poker-act house-act chamber-act ch-door my-turn' });
    box.append(h('div', { class: 'pa-clock' }, last ? 'THE DOOR · THE LAST CYLINDER NEXT' : 'THE DOOR IS OPEN'));
    box.append(h('div', { class: 'ch-door-sum' },
      h('span', {}, 'YOURS ON THE TABLE '), h('span', { class: 'ch-amt' }, money(st.own)),
      h('span', { class: 'ch-net ' + (net > 0 ? 'up' : net < 0 ? 'down' : '') }, ` ${net >= 0 ? '+' : '−'}${money(Math.abs(net))}`)));
    const go = (choice) => { S.house('chamber', 'door', { choice }); };
    box.append(h('div', { class: 'btn-row' },
      h('button', { class: 'btn' + (pick === 'stay' ? ' primary selected' : '') + (!pick ? ' pulse' : ''), 'data-door': 'stay', title: '[S]', onclick: (e) => { e.stopPropagation(); go('stay'); } }, 'STAY'),
      h('button', { class: 'btn cash' + (pick === 'out' ? ' primary selected' : '') + (!pick ? ' pulse' : ''), 'data-door': 'out', title: '[C]', onclick: (e) => { e.stopPropagation(); go('out'); } }, `CASH OUT · ${money(st.own)}`)));
    box.append(h('div', { class: 'hint ch-pay' }, pick === 'out'
      ? `You take ${money(st.own)} and keep your life. The house takes its ${money(st.allow)} back.`
      : pick === 'stay' ? `You play on for the pot: ${money(state.pot || 0)}.${last ? ' Whoever is still in the chair after it splits the pot.' : ''}`
      : `Stay for the ${money(state.pot || 0)} pot, or take ${money(st.own)} and go. Say nothing and you stay.`));
    A.append(box);
  }

  // the bid: sealed under your cup
  _bidPanel(state, s, st, me, A, btn, hint) {
    const S = this.hud.session;
    const chips = this.chips(st);
    const box = h('div', { class: 'poker-act house-act chamber-act betting' });
    if (s.mine && s.mine.sealed) {
      box.append(h('div', { class: 'pa-clock' }, `YOUR CUP IS DOWN · ${money(s.mine.bid)}`));
      box.append(this._bribeRow(state, s, st, me, 'bid', btn));
      this._intelLines(state, s, box);
      A.append(box);
      const waiting = state.players.filter((p) => p.seat != null && p.status === STATUS.PLAYING && !p.isBot && p.connected && (this.seatOf(s, p.id) || {}).cup !== 'sealed');
      hint(waiting.length ? `Waiting on ${waiting.slice(0, 2).map((p) => p.username).join(', ')}` : 'The cups lift.');
      return;
    }
    const step = CHAMBER.BID_STEP;
    const set = (v) => {
      this.draft = Math.max(0, Math.min(Math.floor(chips / step) * step, Math.floor(v / step) * step));
      this._send(false);
      this.hud.refreshActions();
    };
    box.append(h('div', { class: 'pa-clock' }, 'BID FOR THE GUN'));
    box.append(h('div', { class: 'ch-bid' },
      h('button', { class: 'btn tiny', title: '[−]', 'data-ch': '-', disabled: this.draft <= 0, onclick: (e) => { e.stopPropagation(); set(this.draft - step); } }, '−'),
      h('span', { class: 'ch-amt' }, money(this.draft)),
      h('button', { class: 'btn tiny', title: '[+]', 'data-ch': '+', disabled: this.draft + step > chips, onclick: (e) => { e.stopPropagation(); set(this.draft + step); } }, '+')));
    const add = (n, label) => h('button', { class: 'btn tiny', disabled: this.draft + n > chips, onclick: (e) => { e.stopPropagation(); set(this.draft + n); } }, label);
    box.append(h('div', { class: 'btn-row' }, add(100, '+$100'), add(500, '+$500'), add(1000, '+$1K'),
      h('button', { class: 'btn tiny', disabled: !chips, onclick: (e) => { e.stopPropagation(); set(chips); } }, 'ALL'),
      h('button', { class: 'btn tiny', disabled: !this.draft, onclick: (e) => { e.stopPropagation(); set(0); } }, 'CLEAR')));
    box.append(h('div', { class: 'btn-row' }, h('button', {
      class: 'btn primary pulse', title: '[SPACE]',
      onclick: (e) => { e.stopPropagation(); this._send(true); },
    }, `PUT YOUR CUP DOWN · ${money(this.draft)}`)));
    box.append(h('div', { class: 'hint pa-keys' }, `${money(chips)} · ${money(st.allow)} of it the house's · highest takes the gun, lowest is exposed`));
    box.append(this._bribeRow(state, s, st, me, 'bid', btn));
    this._intelLines(state, s, box);
    A.append(box);
  }
  _send(seal) {
    this._sentAt = performance.now();
    clearTimeout(this._sendTimer);
    const amount = this.draft;
    const go = () => this.hud.session.house('chamber', 'bid', { amount, seal });
    if (seal) go(); else this._sendTimer = setTimeout(go, 160);
  }

  // what you paid to know
  _intelLines(state, s, box) {
    const m = s.mine;
    if (!m) return;
    if (m.peek) box.append(h('div', { class: 'ch-intel ' + (m.peek.live ? 'live' : 'empty') }, `PEEK · the next chamber is ${m.peek.live ? 'LIVE' : 'EMPTY'}`));
    for (const w of m.whisper || []) box.append(h('div', { class: 'ch-intel' }, `WHISPER · ${this.name(state, w.playerId)} bids ${money(w.amount)}`));
  }

  // The bribes of this window: each with its price, greyed out when you
  // can't afford it or it isn't yours to buy.
  _bribeRow(state, s, st, me, window, btn) {
    const S = this.hud.session;
    const ids = window === 'bid' ? BID_BRIBES : AIM_BRIBES;
    const held = window === 'bid' ? (s.mine ? s.mine.bid : 0) : 0;
    const wrap = h('div', { class: 'ch-bribes' });
    const row = h('div', { class: 'btn-row' });
    for (const id of ids) {
      const B = BRIBES[id], price = s.prices[id];
      let why = bribeRefusal(id, { phase: window, isHolder: s.holder === me.id, price, chips: this.chips(st), held });
      if (!why && id === 'peek' && s.mine && s.mine.peek) why = 'You have already seen it.';
      if (!why && window === 'aim' && s.mine && (s.mine.pending || []).includes(id)) why = 'The house has your money already.';
      if (!why && id === 'pocket' && s.counts.left <= 1) why = 'There is only one round left to take.';
      if (!why && id === 'whisper' && !this._whisperTargets(state, s, me).length) why = 'You already know.';
      const bought = window === 'aim' && s.mine && (s.mine.pending || []).includes(id);
      row.append(h('button', {
        class: 'btn tiny bribe b-' + id + (bought ? ' bought' : '') + (id === 'whisper' && this.whisperPick ? ' selected' : ''),
        disabled: !!why, title: (why || B.blurb) + ` (${money(price)})`,
        onclick: (e) => {
          e.stopPropagation();
          if (id === 'whisper') { this.whisperPick = !this.whisperPick; this.hud.refreshActions(); return; }
          S.house('chamber', 'bribe', { bribe: id });
        },
      }, h('span', { class: 'br-n' }, bought ? B.name + ' ✓' : B.name), h('span', { class: 'br-p' }, money(price))));
    }
    wrap.append(h('div', { class: 'ch-label' }, 'THE HOUSE SELLS'), row);
    if (window === 'bid' && this.whisperPick) {
      const names = h('div', { class: 'btn-row ch-names' });
      for (const p of this._whisperTargets(state, s, me)) {
        names.append(h('button', { class: 'btn tiny', onclick: (e) => { e.stopPropagation(); this.whisperPick = false; S.house('chamber', 'bribe', { bribe: 'whisper', target: p.id }); this.hud.refreshActions(); } }, p.username));
      }
      wrap.append(h('div', { class: 'ch-label' }, 'WHISPER ABOUT WHOM?'), names);
    }
    return wrap;
  }
  _whisperTargets(state, s, me) {
    const known = new Set(((s.mine && s.mine.whisper) || []).map((w) => w.playerId));
    return state.players.filter((p) => p.id !== me.id && p.status === STATUS.PLAYING && (this.seatOf(s, p.id) || {}).lives > 0 && !known.has(p.id));
  }

  // You hold the gun: a name for each living player, and YOURSELF; the odds
  // and what each pays; then the trigger.
  _aimPanel(state, s, st, me, A, btn) {
    const S = this.hud.session;
    const c = s.counts;
    const box = h('div', { class: 'poker-act house-act chamber-act my-turn' });
    box.append(h('div', { class: 'pa-clock' }, 'YOU HOLD THE GUN'));
    box.append(h('div', { class: 'ch-odds' }, `${oddsText(c.live, c.empty)} LIVE · ${Math.round(c.odds * 100)}%`));
    const cur = this._aimSent ? this._aimSent.target : s.target;
    const aim = (id) => { this._aimSent = { target: id }; S.house('chamber', 'aim', { target: id }); this.hud.refreshActions(); };
    const targets = h('div', { class: 'btn-row ch-targets' });
    const alive = state.players.filter((p) => p.id !== me.id && p.status === STATUS.PLAYING && (this.seatOf(s, p.id) || {}).lives > 0);
    for (const p of alive) {
      const ps = this.seatOf(s, p.id);
      targets.append(h('button', {
        class: 'btn tiny target' + (cur === p.id ? ' selected' : '') + (s.exposed === p.id ? ' exposed' : ''),
        title: `${p.username} · ${marks(ps.lives)}${s.exposed === p.id ? ' · EXPOSED' : ''}`,
        onclick: (e) => { e.stopPropagation(); aim(p.id); },
      }, p.username, h('span', { class: 'tg-l' }, marks(ps.lives))));
    }
    const pay = selfPayout(state.pot || 0, c.odds);
    targets.append(h('button', {
      class: 'btn tiny target self' + (cur === me.id ? ' selected' : ''),
      title: `Live through it and the house pays ${money(pay)} (${s.counts.share}% of the pot)`,
      onclick: (e) => { e.stopPropagation(); aim(me.id); },
    }, 'YOURSELF', h('span', { class: 'tg-l' }, `+${money(pay)}`)));
    box.append(targets);
    box.append(h('div', { class: 'hint ch-pay' }, cur === me.id
      ? `Empty: you take ${money(pay)}. Live: you lose a life.`
      : cur ? `Live: ${this.name(state, cur)} loses a life. Empty: nothing.` : 'Choose. The clock decides otherwise: the exposed.'));
    const fired = this._fired === s.pullNo;
    box.append(h('div', { class: 'btn-row' }, h('button', {
      class: 'btn primary' + (cur && !fired ? ' pulse' : ''), title: '[SPACE]', disabled: !s.target || fired,
      onclick: (e) => { e.stopPropagation(); this._fired = s.pullNo; S.house('chamber', 'fire'); this.hud.refreshActions(); },
    }, fired ? 'THE HAMMER FALLS' : 'PULL THE TRIGGER')));
    box.append(this._bribeRow(state, s, st, me, 'aim', btn));
    A.append(box);
  }

  // Someone else holds it: what they are doing, and the bribes you may buy.
  _watchAim(state, s, st, me, A, btn, hint) {
    const holder = this.name(state, s.holder);
    const box = h('div', { class: 'poker-act house-act chamber-act' + (s.target === me.id ? ' targeted' : '') });
    box.append(h('div', { class: 'pa-clock' }, s.target === me.id ? `${holder.toUpperCase()} AIMS AT YOU` : s.target ? `${holder.toUpperCase()} AIMS AT ${s.target === s.holder ? 'THEMSELF' : this.name(state, s.target).toUpperCase()}` : `${holder.toUpperCase()} CHOOSES`));
    box.append(h('div', { class: 'ch-odds' }, `${oddsText(s.counts.live, s.counts.empty)} LIVE`));
    box.append(this._bribeRow(state, s, st, me, 'aim', btn));
    A.append(box);
  }

  // − / + while bidding
  hotkey(k) {
    const st = this.hud.state, s = this.of(st);
    if (s && s.phase === 'door') {
      const d = k === 's' || k === 'S' ? 'stay' : k === 'c' || k === 'C' ? 'out' : null;
      const b = d && this.hud.actions.querySelector(`[data-door="${d}"]`);
      if (!b) return false;
      b.click();
      return true;
    }
    if (!s || s.phase !== 'bidding') return false;
    const want = k === '-' || k === '_' ? '-' : k === '+' || k === '=' ? '+' : null;
    if (!want) return false;
    const b = this.hud.actions.querySelector(`[data-ch="${want}"]:not(:disabled)`);
    if (!b) return false;
    b.click();
    return true;
  }

  // ---------------------------------------------------------------- the lobby
  // Before you ready up: how much of your own money comes in with you.
  bringControl(state, me, A) {
    if (state.game !== 'chamber' || me.seat == null || me.isBot) return;
    const S = this.hud.session;
    const cap = maxBringIn(me.bank ?? me.balance ?? 0);
    const cur = Math.min(me.bringIn || 0, cap);
    const set = (v) => S.bring(Math.max(0, Math.min(cap, v)));
    const box = h('div', { class: 'ch-bring' + (me.ready ? ' locked' : '') });
    box.append(h('div', { class: 'ch-label' }, `THE HOUSE LENDS ${money(CHAMBER.ALLOWANCE)} · BRING YOUR OWN`));
    box.append(h('div', { class: 'ch-bid' },
      h('button', { class: 'btn tiny', disabled: me.ready || cur <= 0, onclick: (e) => { e.stopPropagation(); set(cur - CHAMBER.BRING_STEP); } }, '−'),
      h('span', { class: 'ch-amt' }, money(cur)),
      h('button', { class: 'btn tiny', disabled: me.ready || cur + CHAMBER.BRING_STEP > cap, onclick: (e) => { e.stopPropagation(); set(cur + CHAMBER.BRING_STEP); } }, '+'),
      h('button', { class: 'btn tiny', disabled: me.ready || cur >= cap, onclick: (e) => { e.stopPropagation(); set(cap); } }, 'MAX')));
    const kept = Math.max(0, (me.bank ?? me.balance ?? 0) - cur);
    box.append(h('div', { class: 'hint' }, me.ready ? `Locked in. Only the ${money(cur)} is at risk.` : `Up to ${money(cap)}. Only this is at risk: the ${money(kept)} you keep back is safe, live or die.`));
    A.append(box);
  }

  // ---------------------------------------------------------------- overlays
  // the cracked red edge, while you carry damage (and a moment after a hit)
  _hurt(st, state) {
    const root = document.getElementById('hud');
    if (!root) return;
    if (!this.hurt) {
      this.hurt = h('div', { class: 'ch-hurt', 'aria-hidden': 'true' });
      this.hurt.innerHTML = HURT_SVG;
      root.prepend(this.hurt);
    }
    const lvl = st && st.lives > 0 && state.phase === PHASE.PLAYING ? Math.min(2, st.damage || 0) : 0;
    this.hurt.className = 'ch-hurt lvl' + lvl;
  }
  flashHurt() {
    if (!this.hurt) return;
    this.hurt.classList.remove('flash'); void this.hurt.offsetWidth; this.hurt.classList.add('flash');
  }
  // THE LAST BET, across the middle, while the lights go down
  lastBet(e, state) {
    const root = document.getElementById('hud');
    if (!root) return;
    if (!this.title) { this.title = h('div', { class: 'ch-lastbet' }); root.append(this.title); }
    const names = (e.players || []).map((id) => this.name(state, id));
    const who = names.length === 2 ? `${names[0]}  ·  ${names[1]}` : names.length > 2 ? `${names.length} IN THE CHAIRS · THE LAST CYLINDER` : '';
    this.title.replaceChildren(h('div', { class: 'lb-big' }, 'THE LAST BET'), h('div', { class: 'lb-small' }, who));
    this.title.classList.remove('show'); void this.title.offsetWidth; this.title.classList.add('show');
    clearTimeout(this._lbTimer);
    this._lbTimer = setTimeout(() => this.title && this.title.classList.remove('show'), 5200);
  }
  clear() {
    if (this.title) this.title.classList.remove('show');
    if (this.hurt) this.hurt.className = 'ch-hurt lvl0';
  }
}

// cracks running in from the edges of the screen
const HURT_SVG = `<svg viewBox="0 0 480 270" preserveAspectRatio="none">
<g fill="none" stroke="#2a0000" stroke-linecap="square">
<path class="c1" d="M0 34 L22 40 L31 58 L52 63 L60 84 M31 58 L18 79 M22 40 L40 22 L44 0" stroke-width="2"/>
<path class="c1" d="M480 210 L452 204 L441 221 L420 226 L409 248 M441 221 L458 244 L455 270" stroke-width="2"/>
<path class="c2" d="M0 190 L19 186 L30 199 L49 197 L57 214 M30 199 L26 224 L8 240" stroke-width="1.5"/>
<path class="c2" d="M480 40 L462 52 L465 71 L447 84 L444 104 M465 71 L480 92 M462 52 L438 41 L430 20 L436 0" stroke-width="1.5"/>
<path class="c2" d="M150 0 L154 14 L170 19 L174 33 M154 14 L140 26" stroke-width="1"/>
<path class="c2" d="M300 270 L306 255 L322 251 L327 236 M306 255 L290 246" stroke-width="1"/>
</g></svg>`;
