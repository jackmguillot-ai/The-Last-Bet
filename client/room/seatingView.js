// SeatingView: places players into chairs around the table and animates them.
// Input is a plain table description (seat count + players). Chairs keep
// their real places around the table (world/layout3d.js spreads them
// evenly, the dealer at the far end); your view is from your own chair,
// and every other chair is a slot keyed by its seat number ('S3').
import { setSeatLayout } from '../world/layout3d.js';
import { PEEK_T } from '../world/cardMotion.js';
import { getCharacter } from '../../shared/characters.js';
import { STATUS, TABLE } from '../../shared/constants.js';
import { springS } from '../world/spring.js';

// Eyelid closure over a blink: shut in ~60ms, hold, reopen over ~180ms.
function blinkCurve(age) {
  if (age == null) return 0;
  if (age < 0.06) return age / 0.06;
  if (age < 0.09) return 1;
  const k = Math.min(1, (age - 0.09) / 0.2);
  return 1 - k * k * (3 - 2 * k);
}

// How long each synced gesture plays, in seconds (a peek is the card's own).
const PEEK_DUR = PEEK_T;
export const EMOTE_DUR = { nod: 1.1, shake: 1.2, knock: 1.1, laugh: 1.6, glare: 2.0, shrug: 1.3, bjhit: 1.5, bjstand: 1.5, shpoint: 1.9 };

export class SeatingView {
  constructor() {
    this.seatCount = TABLE.QUICKPLAY_SEATS;
    this.meSeat = 0;
    this.me = null;          // local player record
    this.slots = [];         // [{ geom, seat, player, anim }]
    this.anims = new Map();  // playerId -> anim state (persists across updates)
    this.time = 0;
    this.lookAt = null;      // screen point everyone glances toward (speaker)
    this.setTable({ seats: this.seatCount, players: [] });
  }

  // table: { seats, players:[{id, seat, characterId, status, username}], meId }
  setTable(table) {
    const n = Math.max(2, Math.min(6, table.seats || 6));
    const players = table.players || [];
    const me = players.find((p) => p.id === table.meId) || null;
    this.me = me;
    this.chamberNight = !!table.chamberNight;
    // The camera sits in your chair. Standing, it hovers over the first open
    // chair (the one you'd most likely take), so the room still makes sense.
    this.standing = !!me && me.seat == null;
    let anchor = me && me.seat != null ? me.seat : -1;
    if (anchor < 0) {
      if (this.standing && this.meSeat < n && !players.some((p) => p.seat === this.meSeat)) anchor = this.meSeat; // keep the view steady
      else for (let s = 0; s < n && anchor < 0; s++) if (!players.some((p) => p.seat === s)) anchor = s;
    }
    this.meSeat = anchor < 0 ? 0 : anchor;
    this.seatCount = n;
    setSeatLayout(n, this.meSeat);
    const prev = new Map(this.slots.map((s) => [s.seat, s]));
    const others = [];
    for (let i = 1; i < n; i++) others.push((this.meSeat + i) % n);
    this.slots = others.map((seat) => {
      const key = 'S' + seat;
      const player = players.find((p) => p.seat === seat) || null;
      const geom = this.geomFor ? this.geomFor(key) : { key, x: 240, y: 120, scale: 1, facing: 0, rim: { x: 240, y: 150 }, headY: 90 };
      let anim = null;
      if (player) {
        anim = this.anims.get(player.id);
        if (!anim) {
          anim = {
            presence: 0, phase: Math.random() * 10, blinkT: 1 + Math.random() * 4, blink: 0, turn: -geom.facing * 0.6,
            tap: false, tapT: 0, lean: 0,
            fidget: null, fidgetT: 2 + Math.random() * 5, // idle habit: look around / lean in / drum fingers
            emote: null,                                    // synced gesture: { kind, t }
          };
          this.anims.set(player.id, anim);
        }
      }
      const old = prev.get(seat);
      return { key, geom, seat, player, anim, leaving: old && old.player && (!player || old.player.id !== player.id) ? { player: old.player, anim: old.anim } : null };
    });
    // forget anims of players no longer here
    const ids = new Set(players.map((p) => p.id));
    for (const id of this.anims.keys()) if (!ids.has(id)) this.anims.delete(id);
  }

  // Screen anchors (layout units, 480x270). With a 3D world attached
  // (geomFor/pointFor), they are projections of the seats' heads and chests,
  // and carry the world position (`world`) for things that aim in 3D.
  refreshGeom() {
    if (!this.geomFor) return;
    for (const s of this.slots) Object.assign(s.geom, this.geomFor(s.key));
  }
  _pt(key, part, fallback) {
    if (this.pointFor) return this.pointFor(key, part);
    return fallback;
  }
  playerScreenPoint(playerId, part = 'head') {
    if (this.me && this.me.id === playerId) return this._pt('ME', part, { x: 240, y: 252 });
    const s = this.slots.find((x) => x.player && x.player.id === playerId);
    if (!s) return null;
    const g = s.geom;
    return this._pt(s.key, part, part === 'head' ? { x: g.x, y: g.y - 60 * g.scale } : { x: g.x, y: g.y });
  }
  seatScreenPoint(seat, part = 'head') {
    if (seat === this.meSeat) return this._pt('ME', part, { x: 240, y: 252 });
    const s = this.slots.find((x) => x.seat === seat);
    if (!s) return null;
    return this._pt(s.key, part, part === 'head' ? { x: s.geom.x, y: s.geom.y - 60 * s.geom.scale } : { x: s.geom.x, y: s.geom.y });
  }

  nameplateAnchors() {
    return this.slots.map((s) => {
      const p = this.pointFor ? this.pointFor(s.key, 'plate') : { x: s.geom.x, y: s.geom.y - 84 * s.geom.scale };
      return { seat: s.seat, player: s.player, x: p.x, y: p.y, scale: s.geom.scale };
    });
  }

  update(dt, t) {
    this.time = t;
    // you cashed out at THE DOOR: you sit back from it, out of the game, alive
    const meWalked = this.chamberNight && this.me && this.me.status === STATUS.WINNER;
    const meTarget = meWalked ? -0.5 : this.me && this.me.lean ? 1 : 0;
    this._meLean = (this._meLean || 0) + (meTarget - (this._meLean || 0)) * Math.min(1, dt * (meWalked ? 1.4 : 3.6));
    for (const s of this.slots) {
      if (s.leaving) {
        s.leaving.anim.presence -= dt * 1.5;
        if (s.leaving.anim.presence <= 0) s.leaving = null;
      }
      const a = s.anim;
      if (!a) continue;
      a.presence = Math.min(1, a.presence + dt * 1.1);
      // blinks: fast close, brief hold, slower open; sometimes a double blink
      a.blinkT -= dt;
      if (a.blinkT <= 0) {
        a.blinkAge = 0;
        a.blinkT = Math.random() < 0.18 ? 0.32 : 1.8 + Math.random() * 4.5;
      }
      if (a.blinkAge != null) { a.blinkAge += dt; if (a.blinkAge > 0.3) a.blinkAge = null; }
      a.blink = a.blinkAge != null ? 1 : 0;
      // saccades: the eyes jump to a new point and settle; they lead the head
      a.saccT = (a.saccT ?? Math.random()) - dt;
      if (a.saccT <= 0) {
        a.saccT = 0.35 + Math.random() * (Math.random() < 0.3 ? 0.4 : 2.2);
        a.gazeTarget = { x: (Math.random() * 2 - 1) * 0.35, y: (Math.random() * 2 - 1) * 0.3 };
      }
      a.gaze ||= { x: 0, y: 0 }; a.gazeTarget ||= { x: 0, y: 0 };
      // tremor in the twitchy eye (the Kid), and breathing through the mouth
      a.twitchT = (a.twitchT ?? 3 + Math.random() * 6) - dt;
      if (a.twitchT <= 0) { a.twitchT = 2.5 + Math.random() * 7; a.twitchAge = 0; }
      if (a.twitchAge != null) { a.twitchAge += dt; if (a.twitchAge > 0.6) a.twitchAge = null; }
      // idle habits: more often when money is on the line
      const nervous = s.player.status === STATUS.PLAYING ? 1 : s.player.status === STATUS.READY ? 0.5 : 0.2;
      a.fidgetT -= dt * (0.6 + nervous);
      if (a.fidget) { a.fidget.t -= dt; if (a.fidget.t <= 0) a.fidget = null; }
      if (!a.fidget && a.fidgetT <= 0) {
        a.fidgetT = 3 + Math.random() * 6;
        const r = Math.random();
        if (r < 0.4) a.fidget = { kind: 'look', t: 1.2 + Math.random() * 1.4, dir: (Math.random() * 2 - 1) * 1.1 };
        else if (r < 0.65) a.fidget = { kind: 'lean', t: 1.6 + Math.random() * 2.2 };
        else a.fidget = { kind: 'tap', t: 1.5 + Math.random() * 2 };
      }
      // glance toward whoever is speaking, else toward the dealer (or wherever a habit takes them)
      let target = -s.geom.facing * 0.7;
      if (this.lookAt) target = Math.max(-1, Math.min(1, (this.lookAt.x - s.geom.x) / 90));
      else if (a.fidget && a.fidget.kind === 'look') target = a.fidget.dir;
      if (a.emote && a.emote.kind === 'glare') target = Math.max(-1, Math.min(1, (240 - s.geom.x) / 90)); // stare down the camera
      // eyes get there first; the head follows with a damped spring
      const lead = Math.max(-1, Math.min(1, (target - a.turn) * 1.4));
      const gx = a.gazeTarget.x + lead, gy = a.gazeTarget.y + (a.lean > 0.4 ? 0.35 : 0);
      a.gaze.x += (gx - a.gaze.x) * Math.min(1, dt * 28);
      a.gaze.y += (gy - a.gaze.y) * Math.min(1, dt * 28);
      const S = a._ts || (a._ts = { x: 0, v: 0 });
      S.x = a.turn; S.v = a.turnV || 0;
      springS(S, target, dt * (a.fidget && a.fidget.kind === 'look' ? 1.3 : 1), 14, 7.5);
      a.turn = S.x; a.turnV = S.v;
      a.tapT -= dt;
      if (a.tapT <= 0) { a.tap = Math.random() < 0.15 + nervous * 0.25; a.tapT = 1.5 + Math.random() * 3; }
      // leaning in: the player's own (synced) pose, a nervous habit, or a glare
      // (whoever cashed out at THE DOOR sits well back from it, out of the game, alive)
      const walked = this.chamberNight && s.player.status === STATUS.WINNER;
      const leanTarget = walked ? -0.5 : s.player.lean ? 1 : (a.emote && a.emote.kind === 'glare') ? 0.9 : (a.fidget && a.fidget.kind === 'lean') ? 0.55 : 0;
      a.lean += (leanTarget - a.lean) * Math.min(1, dt * 3);
      if (a.emote) { a.emote.t += dt; if (a.emote.t >= (EMOTE_DUR[a.emote.kind] || 1.2)) a.emote = null; }
      if (a.peekT != null) { a.peekT += dt; if (a.peekT >= PEEK_DUR) a.peekT = null; }
    }
    if (this.meEmote) { this.meEmote.t += dt; if (this.meEmote.t >= (EMOTE_DUR[this.meEmote.kind] || 1.2)) this.meEmote = null; }
  }

  // Someone lifts the corner of their card: their hand goes to it, their
  // eyes drop to it, they hold the look a beat.
  peek(playerId) {
    const s = this.slots.find((x) => x.player && x.player.id === playerId);
    if (s && s.anim) s.anim.peekT = 0;
  }
  // true while you sit at the table with hands to show (drawn by HandView)
  get fpSeated() { return !!(this.me && this.me.seat != null && (this.me.status !== STATUS.ELIMINATED || (this.dying && this.dying(this.me.id)))); }

  // A synced gesture from the authority (nod, shake, knock, laugh, glare, shrug).
  emote(playerId, kind) {
    if (this.me && this.me.id === playerId) { this.meEmote = { kind, t: 0 }; return; }
    const s = this.slots.find((x) => x.player && x.player.id === playerId);
    if (s && s.anim) s.anim.emote = { kind, t: 0 };
  }

  _opts(s, a) {
    const t = this.time, ph = a.phase;
    const o = {
      t, phase: ph, blink: a.blink > 0, turn: Math.max(-1, Math.min(1, a.turn)),
      tap: a.tap || (a.fidget && a.fidget.kind === 'tap'), lean: a.lean, handFwd: a.lean * 2,
      blinkK: blinkCurve(a.blinkAge),
      gaze: a.gaze,
      // the head is never quite still: slow sway, a little roll toward the look
      tilt: Math.sin(t * 0.37 + ph) * 0.035 + Math.sin(t * 0.91 + ph * 2) * 0.015 + (a.turn || 0) * 0.03,
      headDX: Math.sin(t * 0.53 + ph * 1.3) * 0.25,
      twitch: a.twitchAge != null ? Math.max(0, Math.sin(a.twitchAge * 70)) * 0.55 * (1 - a.twitchAge / 0.6) : 0,
      mouth: 0,
      facing: s.geom.facing,
    };
    if (a.peekT != null) {
      const k = a.peekT / PEEK_DUR;
      const env = Math.sin(Math.min(1, k) * Math.PI);
      const look = Math.min(1, Math.max(0, (a.peekT - 0.25) / 0.3)) * Math.min(1, Math.max(0, (PEEK_DUR - 0.2 - a.peekT) / 0.3));
      o.reachR = env;
      o.gaze = { x: Math.max(-1, Math.min(1, (240 - s.geom.x) / 260)), y: 0.95 * look };
      o.headDY = (o.headDY || 0) + 1.1 * look;
      o.tilt += 0.05 * look;
      o.turn = o.turn * (1 - look * 0.6);
    }
    const e = a.emote;
    if (e) {
      const k = e.t / (EMOTE_DUR[e.kind] || 1.2);         // 0..1 through the gesture
      const env = Math.sin(Math.min(1, k) * Math.PI);       // ease in and out
      switch (e.kind) {
        case 'nod': o.headDY = Math.max(0, Math.sin(e.t * Math.PI * 5)) * 1.6 * env; o.tilt += Math.sin(e.t * Math.PI * 5) * 0.03 * env; break;
        case 'shake': o.turn = a.turn + Math.sin(e.t * Math.PI * 6) * 0.9 * env; o.headDX = Math.sin(e.t * Math.PI * 6) * 0.5 * env; break;
        case 'knock': o.knock = Math.max(0, Math.sin(e.t * Math.PI * 6)) * 3.5 * env; o.tap = false; break;
        case 'laugh': o.headDY = -Math.abs(Math.sin(e.t * 16)) * 1.1 * env; o.shoulderDY = -Math.abs(Math.sin(e.t * 16)) * 0.8 * env; o.blinkK = Math.max(o.blinkK, 0.7 * env); o.mouth = (0.55 + 0.45 * Math.abs(Math.sin(e.t * 16))) * env; o.tilt -= 0.12 * env; break;
        case 'glare': o.blinkK = 0; o.blink = false; o.gaze = { x: Math.max(-1, Math.min(1, (240 - s.geom.x) / 120)), y: 0.15 }; o.tilt += 0.06 * env; break;
        case 'shrug': o.shoulderDY = -2.4 * env; o.handSpread = 4 * env; o.handFwd = (o.handFwd || 0) - 1.5 * env; break;
        // blackjack: the hand says hit (a tap behind the cards) or stand (a wave over them)
        // THE SHELLS: an arm out, a finger at the cup the money is on
        case 'bjhit': case 'bjstand': case 'shpoint': o.bj = { kind: e.kind, t: e.t, dur: EMOTE_DUR[e.kind] }; o.tap = false; o.headDY = (o.headDY || 0) + 0.5 * env; break;
        default: break;
      }
    }
    return o;
  }
}
