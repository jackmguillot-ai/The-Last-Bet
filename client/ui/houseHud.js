// HouseHUD: the HUD's half of the house-banked games (baccarat, blackjack).
// TableHUD owns the screen; this fills its pieces when a house game is on:
//   the bar at the top centre (the dealer's hand, or Player against Banker,
//     with the bead road of past coups),
//   the controls at the bottom right (chips, the betting boxes, the clock;
//     hit, stand, double, split, insurance),
//   every plate's line (what each player has down, what they are doing,
//     how it went) and the cards under it,
//   your own plate's line,
//   and the announcements across the middle (BLACKJACK, BUST, PLAYER WINS...).
// Everything shown comes from the synchronized state; everything done is
// asked of the authority through the session.
import { h, money } from './dom.js';
import { STATUS, cardLabel } from '../../shared/constants.js';

const CHIPS = [5, 25, 100, 500];
const SPOT = { player: 'PLAYER', banker: 'BANKER', tie: 'TIE' };
const PAYS = { player: '1:1', banker: '0.95:1', tie: '8:1' };
const CUPS = ['c0', 'c1', 'c2'], CUP_NAME = ['I', 'II', 'III'];
const cupOf = (b) => (b ? CUPS.findIndex((k) => b[k] > 0) : -1);
const RESULT = { blackjack: 'BLACKJACK', win: 'WIN', push: 'PUSH', lose: 'LOSE', bust: 'BUST' };
const cardTag = (c, cls = '') => (c && !c.hidden
  ? h('span', { class: 'card-tag ' + cls + (/[♥♦]/.test(cardLabel(c)) ? ' red' : '') }, cardLabel(c))
  : h('span', { class: 'card-tag back ' + cls }, '▒'));
const signed = (n) => (n > 0 ? '+' + money(n) : n < 0 ? '−' + money(-n) : money(0));

export class HouseHUD {
  constructor(hud) {
    this.hud = hud;
    this.chip = 25;           // the chip in your hand
    this.draft = null;        // the bet you are building: { player, banker, tie } or { amount }
    this._draftHand = null;   // the hand it was built for
    this._sendTimer = null;
    this._lastSentAt = 0;
    this.lastBet = {};        // per game: your last confirmed bet (REBET)
    this._sentTurn = null;    // blackjack: the turn already answered
    this.turnEnd = 0;         // blackjack: your own clock
    this._turnId = null;
    this.ann = null;          // the announcement element
  }

  // the game on the table, and its snapshot
  of(state) { return state && (state.baccarat ? ['baccarat', state.baccarat] : state.blackjack ? ['blackjack', state.blackjack] : state.shells ? ['shells', state.shells] : [null, null]); }
  mine(s, me) { return s && me ? (s.bets || []).find((b) => b.playerId === me.id) || null : null; }
  seatOf(s, id) { return s && s.seats ? s.seats.find((x) => x.playerId === id) || null : null; }

  // ---------------------------------------------------------------- state
  onState(state, me) {
    const [kind, s] = this.of(state);
    if (!kind) { this.draft = null; this.turnEnd = 0; this._turnId = null; return; }
    // a fresh betting window: start from nothing (or what you have down)
    const mine = this.mine(s, me);
    if (this._draftHand !== s.handNo || !s.betting) {
      if (s.betting) { this._draftHand = s.handNo; this.draft = this._blank(kind); this._cup = null; }
      else { this.draft = null; this._draftHand = null; }
    }
    // the table's word wins over the draft, unless we have just changed it
    if (s.betting && mine && this.draft && performance.now() - this._lastSentAt > 700) {
      for (const k of Object.keys(this.draft)) this.draft[k] = mine[k] || 0;
    }
    if (mine && mine.confirmed && s.betting) this.draft = this._fromBet(kind, mine);
    if (kind === 'shells' && mine && cupOf(mine) >= 0) this._cup = CUPS[cupOf(mine)];
    // your own blackjack clock
    const seat = kind === 'blackjack' ? this.seatOf(s, me && me.id) : null;
    if (seat && seat.turnId != null) {
      const end = performance.now() + (seat.left || 0);
      if (seat.turnId !== this._turnId || Math.abs(end - this.turnEnd) > 800) this.turnEnd = end;
      this._turnId = seat.turnId;
    } else { this.turnEnd = 0; this._turnId = null; }
  }
  _blank(kind) { return kind === 'baccarat' ? { player: 0, banker: 0, tie: 0 } : kind === 'shells' ? { c0: 0, c1: 0, c2: 0 } : { amount: 0 }; }
  _fromBet(kind, b) { const d = this._blank(kind); for (const k of Object.keys(d)) d[k] = b[k] || 0; return d; }
  _total(d) { return d ? Object.values(d).reduce((m, v) => m + v, 0) : 0; }

  phaseText(state) {
    const [kind, s] = this.of(state);
    if (!kind) return null;
    if (!s.handNo) return 'The house prepares';
    const next = s.nextMin && s.nextMin !== s.minBet ? ` · next ${money(s.nextMin)}` : '';
    const lim = kind === 'shells' && s.maxBet ? ` · limit ${money(s.maxBet)}` : '';
    return `Hand ${s.handNo} of ${s.hands} · Minimum ${money(s.minBet)}${lim}${next}`;
  }

  // ---------------------------------------------------------------- the top bar
  bar(state) {
    const [kind, s] = this.of(state);
    if (!kind || !s.handNo) return null;
    const node = h('div', { class: 'house-bar ' + kind });
    if (kind === 'shells') {
      // the three cups, the money in front of each; the eye where it showed
      const R = s.reveal;
      const row = h('div', { class: 'sh-cups' });
      for (let i = 0; i < 3; i++) {
        const lifted = R && R.lifted.includes(i), eye = R && R.eyeAt === i;
        row.append(h('div', { class: 'sh-cup' + (lifted ? ' up' : '') + (eye ? ' eye' + (R.palmed ? ' palmed' : '') : '') },
          h('div', { class: 'sh-name' }, CUP_NAME[i]),
          h('div', { class: 'sh-mark' }, eye ? '◉' : lifted ? '○' : '▲'),
          h('div', { class: 'sh-amt' }, s.onCup && s.onCup[i] ? money(s.onCup[i]) : '—')));
      }
      node.append(row);
      const ph = { show: 'THE EYE', shuffle: 'WATCH HIS HANDS', betting: 'WHERE IS IT?', reveal: 'THE CUPS COME UP', result: R && R.palmed ? 'HE HAD IT ALL ALONG' : 'FOUND', payout: 'PAYING', return: 'BACK IN THE BOWL', idle: '' }[s.phase] || '';
      if (ph) node.append(h('div', { class: 'pk-street' }, ph));
      // where the eye was, hand by hand (a palmed hand in red)
      if (s.history && s.history.length) {
        const road = h('div', { class: 'hb-road' });
        for (const x of s.history.slice(-12)) road.append(h('span', { class: 'bead sh' + (x.palmed ? ' palmed' : ''), title: x.palmed ? `Palmed · loaded under ${CUP_NAME[x.eyeAt]}` : `Under ${CUP_NAME[x.eyeAt]}` }, CUP_NAME[x.eyeAt]));
        node.append(road);
      }
      return node;
    }
    if (kind === 'blackjack') {
      const d = s.dealer;
      const cards = d ? d.cards : [];
      const total = d && d.total != null ? (d.revealed ? (d.bust ? `BUST ${d.total}` : d.blackjack ? 'BLACKJACK' : String(d.total)) : `SHOWS ${d.total}`) : '';
      node.append(h('div', { class: 'hb-row' }, h('span', { class: 'pk-l' }, 'DEALER'), ' ', h('span', { class: 'hb-total' + (d && d.bust ? ' bust' : d && d.blackjack ? ' bj' : '') }, total)));
      const row = h('div', { class: 'pk-board' });
      for (const c of cards) row.append(cardTag(c));
      if (!cards.length) row.append(h('span', { class: 'card-tag empty' }, '  '), h('span', { class: 'card-tag empty' }, '  '));
      node.append(row);
      const ph = { betting: 'BETS', dealing: 'DEALING', insurance: 'INSURANCE?', playing: 'PLAYERS ACT', dealer: 'THE DEALER PLAYS', settle: 'PAYING', idle: '' }[s.phase] || '';
      if (ph) node.append(h('div', { class: 'pk-street' }, ph));
    } else {
      const side = (k) => {
        const S = s[k];
        const won = s.result && s.result.winner === k && s.phase !== 'betting';
        const box = h('div', { class: `hb-side ${k}` + (won ? ' won' : '') },
          h('div', { class: 'hb-name' }, SPOT[k], ' ', h('span', { class: 'hb-total' }, S && S.total != null ? String(S.total) : '')));
        const row = h('div', { class: 'pk-board' });
        for (const c of S ? S.cards : []) row.append(cardTag(c));
        if (!S || !S.cards.length) row.append(h('span', { class: 'card-tag empty' }, '  '), h('span', { class: 'card-tag empty' }, '  '));
        box.append(row);
        return box;
      };
      node.append(h('div', { class: 'hb-duel' }, side('player'), h('span', { class: 'hb-vs' }, s.result && s.result.winner === 'tie' && s.phase !== 'betting' ? 'TIE' : 'VS'), side('banker')));
      // the bead road: who won the coups so far tonight
      if (s.history && s.history.length) {
        const road = h('div', { class: 'hb-road' });
        for (const w of s.history.slice(-14)) road.append(h('span', { class: 'bead ' + w, title: SPOT[w] }, w[0].toUpperCase()));
        node.append(road);
      }
    }
    return node;
  }

  // ---------------------------------------------------------------- plates
  // what a player's plate says while a house game is on, and the cards under it
  plate(state, p) {
    const [kind, s] = this.of(state);
    if (!kind || !s.handNo || p.seat == null) return null;
    const b = (s.bets || []).find((x) => x.playerId === p.id);
    const paid = s.result && s.phase !== 'betting' ? (s.result.paid || []).find((x) => x.playerId === p.id) : null;
    let text = '', cls = [], cards = null, timer = null;
    if (paid) {
      text = paid.net > 0 ? `WINS ${money(paid.net)}` : paid.net < 0 ? `LOSES ${money(-paid.net)}` : 'PUSH';
      cls.push(paid.net > 0 ? 'won' : paid.net < 0 ? 'lost' : '');
      if (paid.net > 0) cls.push('winner');
    } else if (kind === 'shells') {
      if (s.betting && (!b || !b.confirmed)) { text = b && b.total ? `CUP ${CUP_NAME[cupOf(b)] || '?'} · ${money(b.total)}` : 'THINKING...'; cls.push('betting'); }
      else if (b && b.total) text = `CUP ${CUP_NAME[cupOf(b)]} · ${money(b.total)}`;
      else if (s.phase === 'show' || s.phase === 'shuffle') text = 'WATCHING';
    } else if (kind === 'baccarat') {
      if (s.betting && (!b || !b.confirmed)) { text = b && b.total ? 'BETTING ' + money(b.total) : 'THINKING...'; cls.push('betting'); }
      else if (b) text = ['player', 'banker', 'tie'].filter((k) => b[k] > 0).map((k) => `${k[0].toUpperCase()} ${money(b[k])}`).join(' · ');
    } else {
      const st = this.seatOf(s, p.id);
      if (s.betting && (!b || !b.confirmed)) { text = b && b.total ? 'BETTING ' + money(b.total) : 'THINKING...'; cls.push('betting'); }
      else if (st) {
        const hs = st.hands;
        const desc = (hd) => (hd.status === 'bust' ? `BUST ${hd.total}` : hd.status === 'blackjack' ? 'BLACKJACK' : (hd.doubled ? 'DBL ' : '') + (hd.soft && hd.total < 21 && hd.status === 'play' ? `S${hd.total}` : String(hd.total)));
        if (s.phase === 'insurance') text = st.insurance > 0 ? `INSURED ${money(st.insurance)}` : st.insDecided ? 'NO INSURANCE' : 'INSURANCE?';
        else if (!st.done && s.phase === 'playing') {
          text = '▶ ' + (hs.length > 1 ? `H${st.active + 1}: ` : '') + desc(hs[st.active]);
          cls.push('turn');
          timer = { id: st.turnId, left: st.left };
        } else text = hs.map(desc).join(' | ') + (s.phase === 'playing' && st.done ? ' ✓' : '');
        if (hs.some((x) => x.status === 'blackjack')) cls.push('bj');
        if (hs.every((x) => x.status === 'bust')) cls.push('bust');
        cards = hs.map((hd) => hd.cards);
      } else if (b) text = 'IN ' + money(b.total);
    }
    return { text, cls: cls.filter(Boolean), cards, timer };
  }

  myLine(state, me) {
    const [kind, s] = this.of(state);
    if (!kind || !s.handNo) return null;
    const b = this.mine(s, me);
    // what is on the felt: splits and doubles add to the bet, insurance beside it;
    // once the hand is paid nothing is down any more
    const bjSeat = kind === 'blackjack' ? this.seatOf(s, me.id) : null;
    const settled = s.result && s.result.handNo === s.handNo && (s.result.paid || []).some((x) => x.playerId === me.id);
    const inFront = settled ? 0 : bjSeat ? bjSeat.hands.reduce((m, h) => m + h.bet, 0) + (bjSeat.insurance || 0) : b ? b.total : this._total(this.draft);
    let pb = money(me.balance) + (inFront ? `  ·  down ${money(inFront)}` : '');
    let st = 'BET THE MINIMUM OR MORE';
    let cards = null;
    if (kind === 'shells') {
      st = s.phase === 'show' ? 'WATCH THE EYE' : s.phase === 'shuffle' ? 'WATCH HIS HANDS' : 'CHOOSE A CUP';
      if (b && b.total) st = `CUP ${CUP_NAME[cupOf(b)]} · ${money(b.total)}`;
    } else if (kind === 'baccarat') {
      if (b && b.total) st = ['player', 'banker', 'tie'].filter((k) => b[k] > 0).map((k) => `${SPOT[k]} ${money(b[k])}`).join(' · ');
    } else {
      const seat = this.seatOf(s, me.id);
      if (seat) {
        const hd = seat.hands[seat.done ? seat.hands.length - 1 : seat.active];
        st = seat.hands.map((x, i) => (seat.hands.length > 1 ? `H${i + 1} ` : '') + (x.status === 'bust' ? 'BUST' : x.status === 'blackjack' ? 'BLACKJACK' : (x.soft && x.total < 21 ? 'SOFT ' : '') + x.total)).join(' · ');
        cards = seat.hands.map((x, i) => ({ cards: x.cards, active: !seat.done && i === seat.active && s.phase === 'playing', bust: x.status === 'bust' }));
        if (seat.insurance) pb += ` · ins ${money(seat.insurance)}`;
        void hd;
      } else if (b && b.total) st = `BET ${money(b.total)}`;
    }
    const paid = s.result && s.phase !== 'betting' ? (s.result.paid || []).find((x) => x.playerId === me.id) : null;
    if (paid) st = paid.net > 0 ? `YOU WIN ${money(paid.net)}` : paid.net < 0 ? `YOU LOSE ${money(-paid.net)}` : 'PUSH';
    return { pb, st, cards };
  }

  // ---------------------------------------------------------------- controls
  key(state, me) {
    const [kind, s] = this.of(state);
    if (!kind) return null;
    const seat = this.seatOf(s, me.id), b = this.mine(s, me);
    return JSON.stringify([kind, s.handNo, s.phase, !!s.betting, b && b.confirmed, this.chip, this.draft, me.balance, me.status,
      seat && [seat.turnId, seat.done, seat.insDecided, seat.active, seat.legal, seat.hands.length], !!s.insurance, this._sentTurn === (seat && seat.turnId), me.lean]);
  }

  actions(state, me, A, { btn, row, hint, leanBtn }) {
    const [kind, s] = this.of(state);
    const S = this.hud.session;
    if (!s.handNo) { hint('The house prepares the table.'); row(leanBtn()); return; }
    const b = this.mine(s, me);
    // ---- the betting window
    if (s.betting && me.status === STATUS.PLAYING) {
      if (b && b.confirmed) {
        A.append(h('div', { class: 'pa-clock', 'data-timer': 'YOUR BET IS DOWN' }, 'YOUR BET IS DOWN'));
        hint(this._betWords(kind, b));
        const waiting = state.players.filter((p) => p.seat != null && p.status === STATUS.PLAYING && !p.isBot && p.connected && !((s.bets || []).find((x) => x.playerId === p.id) || {}).confirmed);
        hint(waiting.length ? `Waiting on ${waiting.slice(0, 2).map((p) => p.username).join(', ')}` : 'The cards come.');
        row(leanBtn());
        return;
      }
      this._betPanel(kind, s, me, A, b);
      return;
    }
    // ---- blackjack: insurance, then your hands
    if (kind === 'blackjack') {
      const seat = this.seatOf(s, me.id);
      if (seat && s.phase === 'insurance' && !seat.insDecided) {
        const amt = Math.min(Math.floor(seat.hands[0].bet / 2), me.balance);
        const box = h('div', { class: 'poker-act house-act' });
        box.append(h('div', { class: 'pa-clock', 'data-timer': 'THE DEALER SHOWS AN ACE' }, 'THE DEALER SHOWS AN ACE'));
        box.append(h('div', { class: 'btn-row' },
          btn('NO INSURANCE', 'small', () => S.house('blackjack', 'insurance', { take: false }), { title: '[N]', 'data-hk': 'n' }),
          btn(`INSURE ${money(amt)}`, 'primary', () => S.house('blackjack', 'insurance', { take: true }), { title: '[I] pays 2 to 1 if he has blackjack', 'data-hk': 'i', disabled: amt < 1 })));
        box.append(h('div', { class: 'hint pa-keys' }, '[I] insure · [N] no · pays 2 to 1'));
        A.append(box);
        return;
      }
      if (seat && s.phase === 'playing' && !seat.done && seat.legal && this._sentTurn !== seat.turnId) {
        this._bjDecision(s, me, seat, A, btn);
        return;
      }
      if (seat && s.phase === 'playing' && !seat.done) { hint('...'); return; }
      if (seat && s.phase === 'playing') {
        const others = (s.seats || []).filter((x) => !x.done).map((x) => (state.players.find((p) => p.id === x.playerId) || {}).username).filter(Boolean);
        A.append(h('div', { class: 'hint' }, others.length ? `Waiting on ${others.slice(0, 2).join(', ')}${others.length > 2 ? '...' : ''}` : 'He turns his card.'));
      } else if (s.phase === 'dealer') hint('The dealer plays his hand.');
      else if (s.phase === 'settle') hint('The house pays. Or collects.');
      else if (s.phase === 'insurance') hint('Others decide on insurance.');
      else if (!seat && me.status === STATUS.PLAYING && s.phase !== 'idle') hint('You sit this hand out.');
      else hint('Watch the cards.');
      row(leanBtn());
      return;
    }
    // ---- the shells: watch
    if (kind === 'shells') {
      if (b && b.total) hint(this._betWords(kind, b));
      hint({ show: 'Watch the eye. See where it goes.', shuffle: 'Watch his hands. Not the cups.', reveal: 'The cups come up.', result: 'There it is.', payout: 'The house pays. Or collects.', return: 'The eye goes home.' }[s.phase] || 'He sets the cups.');
      row(leanBtn());
      return;
    }
    // ---- baccarat: nothing to do but watch
    if (b && b.total) hint(this._betWords(kind, b));
    hint({ dealing: 'The cards come out.', reveal: 'He turns them. Slowly.', result: 'The verdict.', payout: 'The house pays. Or collects.' }[s.phase] || 'Watch the shoe.');
    row(leanBtn());
  }

  _betWords(kind, b) {
    if (kind === 'shells') return `${money(b.total)} on cup ${CUP_NAME[cupOf(b)] || '?'}.`;
    if (kind === 'blackjack') return `${money(b.amount || b.total)} in the circle.`;
    return ['player', 'banker', 'tie'].filter((k) => b[k] > 0).map((k) => `${SPOT[k]} ${money(b[k])}`).join(' · ') + '.';
  }

  // Chips, the boxes, clear / rebet / double, and DEAL ME IN.
  _betPanel(kind, s, me, A, b) {
    const S = this.hud.session;
    if (!this.draft) this.draft = b ? this._fromBet(kind, b) : this._blank(kind);
    const draft = this.draft;
    const purse = me.balance + (b ? b.total : 0);
    // THE SHELLS: one cup, no more than the table limit in front of it
    const cap = kind === 'shells' && s.maxBet ? Math.min(purse, s.maxBet) : purse;
    const box = h('div', { class: 'poker-act house-act betting' });
    box.append(h('div', { class: 'pa-clock', 'data-timer': 'PLACE YOUR BET' }, 'PLACE YOUR BET'));
    // the chip in your hand
    const chips = h('div', { class: 'btn-row chip-row' });
    for (const v of CHIPS) {
      chips.append(h('button', {
        class: `chip-btn c${v}` + (this.chip === v ? ' selected' : ''), title: `Pick up ${money(v)} chips`, disabled: v > purse,
        onclick: (e) => { e.stopPropagation(); this.chip = v; this.hud.refreshActions(); },
      }, v >= 1000 ? v / 1000 + 'K' : String(v)));
    }
    box.append(chips);
    const change = (fn) => {
      fn();
      for (const k of Object.keys(draft)) draft[k] = Math.max(0, Math.floor(draft[k]));
      // one cup only: the money follows the cup you chose last
      if (kind === 'shells' && this._cup != null) for (const k of CUPS) if (k !== this._cup && draft[k]) { draft[this._cup] += draft[k]; draft[k] = 0; }
      // never more than you have (or the limit lets you)
      let over = this._total(draft) - cap;
      for (const k of Object.keys(draft).reverse()) { if (over <= 0) break; const cut = Math.min(draft[k], over); draft[k] -= cut; over -= cut; }
      this._send(kind, draft, false);
      this.hud.refreshActions();
    };
    const spots = h('div', { class: 'btn-row bet-spots' });
    const keys = kind === 'baccarat' ? ['player', 'banker', 'tie'] : kind === 'shells' ? CUPS : ['amount'];
    for (const k of keys) {
      if (kind === 'shells') {
        const i = CUPS.indexOf(k);
        spots.append(h('button', {
          class: 'btn spot spot-cup' + (draft[k] > 0 ? ' has' : ''), 'data-hk': String(i + 1),
          title: `[${i + 1}] cup ${CUP_NAME[i]} · pays 2 to 1 · click to put a chip here (your whole bet moves to this cup), right-click to take one back`,
          onclick: (e) => { e.stopPropagation(); this._cup = k; change(() => { draft[k] += this.chip; }); },
          oncontextmenu: (e) => { e.preventDefault(); e.stopPropagation(); this._cup = k; change(() => { draft[k] = Math.max(0, draft[k] - this.chip); }); },
        }, h('span', { class: 'sp-l' }, 'CUP ' + CUP_NAME[i]), h('span', { class: 'sp-v' }, draft[k] > 0 ? money(draft[k]) : '2:1')));
        continue;
      }
      const label = kind === 'baccarat' ? SPOT[k] : 'BET';
      const el = h('button', {
        class: `btn spot spot-${k}` + (draft[k] > 0 ? ' has' : ''),
        title: kind === 'baccarat' ? `${label} pays ${PAYS[k]} · click to add a chip, right-click to take one back` : 'Click to add a chip, right-click to take one back',
        onclick: (e) => { e.stopPropagation(); change(() => { draft[k] += this.chip; }); },
        oncontextmenu: (e) => { e.preventDefault(); e.stopPropagation(); change(() => { draft[k] = Math.max(0, draft[k] - this.chip); }); },
      }, h('span', { class: 'sp-l' }, label), h('span', { class: 'sp-v' }, draft[k] > 0 ? money(draft[k]) : kind === 'baccarat' ? PAYS[k] : '—'));
      spots.append(el);
    }
    box.append(spots);
    const total = this._total(draft);
    const last = this.lastBet[kind];
    const tools = h('div', { class: 'btn-row' },
      h('button', { class: 'btn tiny', disabled: !total, onclick: (e) => { e.stopPropagation(); change(() => { for (const k of keys) draft[k] = 0; }); } }, 'CLEAR'),
      h('button', { class: 'btn tiny', disabled: !last || this._total(last) > cap, title: kind === 'shells' ? 'The same money as last hand, on the cup you choose now (or the same cup)' : 'The same bet as last hand', onclick: (e) => { e.stopPropagation(); change(() => { if (kind === 'shells' && this._cup) { for (const x of keys) draft[x] = 0; draft[this._cup] = this._total(last); } else Object.assign(draft, last); }); } }, 'REBET'),
      h('button', { class: 'btn tiny', disabled: !total || total * 2 > cap, onclick: (e) => { e.stopPropagation(); change(() => { for (const k of keys) draft[k] *= 2; }); } }, '×2'),
      h('button', { class: 'btn tiny', disabled: !cap || (kind === 'shells' && !total && this._cup == null), title: kind === 'shells' ? `As much as the table allows (${money(cap)}) on your cup` : 'Everything you have', onclick: (e) => { e.stopPropagation(); change(() => { if (kind === 'baccarat' || kind === 'shells') { const k = keys.find((x) => draft[x] > 0) || (kind === 'shells' ? this._cup : 'banker'); for (const x of keys) draft[x] = 0; draft[k] = cap; } else draft.amount = purse; }); } }, kind === 'shells' && cap < purse ? 'MAX' : 'ALL'));
    box.append(tools);
    const floor = Math.min(s.minBet, purse);
    const ok = total >= floor && total > 0;
    const cupNow = kind === 'shells' ? cupOf(draft) : -1;
    box.append(h('div', { class: 'btn-row' }, h('button', {
      class: 'btn primary' + (ok ? ' pulse' : ''), disabled: !ok, title: '[SPACE]',
      onclick: (e) => { e.stopPropagation(); this._send(kind, draft, true); this.lastBet[kind] = { ...draft }; },
    }, ok ? (kind === 'shells' ? `CUP ${CUP_NAME[cupNow]} · ${money(total)}` : `DEAL ME IN · ${money(total)}`) : kind === 'shells' && !total ? 'CHOOSE A CUP' : `MINIMUM ${money(floor)}`)));
    box.append(h('div', { class: 'hint pa-keys' }, kind === 'shells'
      ? `[1] [2] [3] a cup · limit ${money(s.maxBet)} · the house bets ${money(floor)} for you if the clock runs out`
      : `You have ${money(purse)} · the house bets ${money(floor)} for you if the clock runs out`));
    A.append(box);
  }
  // bets go to the table as they are made (everyone sees the chips go down)
  _send(kind, draft, confirm) {
    this._lastSentAt = performance.now();
    clearTimeout(this._sendTimer);
    const bet = { ...draft };
    const go = () => this.hud.session.house(kind, 'bet', { bet, confirm });
    if (confirm) go(); else this._sendTimer = setTimeout(go, 140);
  }

  _bjDecision(s, me, seat, A, btn) {
    const S = this.hud.session;
    const L = seat.legal, hd = seat.hands[seat.active];
    const send = (move) => {
      if (this._sentTurn === seat.turnId) return;
      this._sentTurn = seat.turnId;
      S.house('blackjack', move, { hand: seat.active, turn: seat.turnId });
      clearTimeout(this._sentTimer);
      // refused (it will say why)? let the choice be made again
      this._sentTimer = setTimeout(() => { if (this._sentTurn === seat.turnId) { this._sentTurn = null; this.hud.refreshActions(); } }, 2500);
      this.hud.refreshActions();
    };
    const box = h('div', { class: 'poker-act house-act my-turn' });
    const which = seat.hands.length > 1 ? `HAND ${seat.active + 1} OF ${seat.hands.length} · ` : '';
    const tot = (hd.soft && hd.total < 21 ? 'SOFT ' : '') + hd.total;
    box.append(h('div', { class: 'pa-clock', 'data-clock': `${which}YOU HAVE ${tot}` }, `${which}YOU HAVE ${tot}`));
    box.append(h('div', { class: 'btn-row' },
      btn(`SPLIT ${money(hd.bet)}`, 'small', () => send('split'), { title: '[P] split the pair (another bet)', 'data-hk': 'p', disabled: !L.split }),
      btn(`DOUBLE ${money(hd.bet)}`, 'small', () => send('double'), { title: '[D] double the bet, take one card', 'data-hk': 'd', disabled: !L.double })));
    box.append(h('div', { class: 'btn-row' },
      btn('STAND', 'small danger', () => send('stand'), { title: '[S]', 'data-hk': 's' }),
      btn('HIT', 'primary', () => send('hit'), { title: '[H] or [SPACE]', 'data-hk': 'h' })));
    box.append(h('div', { class: 'hint pa-keys' }, '[H] hit · [S] stand · [D] double · [P] split'));
    A.append(box);
  }

  // H / S / D / P, I / N
  hotkey(k) {
    const st = this.hud.state;
    const [kind] = this.of(st);
    if (!kind) return false;
    k = k.toLowerCase();
    if (k.length !== 1 || !(kind === 'shells' ? '123' : 'hsdpin').includes(k)) return false;
    const b = this.hud.actions.querySelector(`[data-hk="${k}"]:not(:disabled)`);
    if (!b) return false;
    b.click();
    return true;
  }

  // ---------------------------------------------------------------- announcements
  announce(big, small = '', cls = '', ms = 2300) {
    const root = document.getElementById('hud');
    if (!root) return;
    if (!this.ann) { this.ann = h('div', { class: 'announce hidden', 'aria-live': 'assertive' }); root.append(this.ann); }
    const A = this.ann;
    A.className = 'announce ' + cls;
    A.replaceChildren(h('div', { class: 'an-big' }, big), small ? h('div', { class: 'an-small' }, small) : null);
    void A.offsetWidth;
    A.classList.add('show');
    clearTimeout(this._annTimer);
    this._annTimer = setTimeout(() => A.classList.remove('show'), ms);
  }
  clearAnnounce() { if (this.ann) this.ann.classList.remove('show'); }

  // Who won what this hand, bottom centre.
  payoutLine(e, state) {
    const p = state && state.players.find((x) => x.id === e.playerId);
    const mine = e.playerId === this.hud.session.meId;
    const nm = mine ? 'You' : p ? p.username : '—';
    let detail;
    if (e.game === 'blackjack') detail = e.results.map((r) => RESULT[r.result]).join(' · ') + (e.insurance ? ` · insurance ${e.insurance.back ? 'paid' : 'lost'}` : '');
    else if (e.game === 'shells') detail = Object.entries(e.lines || {}).map(([k, L]) => `cup ${CUP_NAME[CUPS.indexOf(k)]} ${L.res === 'win' ? 'found it' : 'empty'}`).join(' · ') + (e.gone ? ' · walked out' : '');
    else detail = Object.entries(e.lines || {}).map(([k, L]) => `${SPOT[k]} ${L.res === 'win' ? 'wins' : L.res === 'push' ? 'pushes' : 'loses'}`).join(' · ');
    return h('div', { class: 'hr-line' + (mine ? ' mine' : '') + (e.net > 0 ? ' up' : e.net < 0 ? ' down' : '') },
      h('span', { class: 'hr-who' }, `${nm} ${signed(e.net)}`), h('span', { class: 'hr-hand' }, detail));
  }
}
