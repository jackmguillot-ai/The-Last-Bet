// SeatingView: places players into chairs around the table and animates them.
// Input is a plain table description (seat count + players); absolute seat
// numbers are rotated so the local player always sits at the bottom
// (first-person), and opponents fill the visible slots left -> right.
import { SLOT_LAYOUTS, slotGeometry } from '../render/layout.js';
import { getCharacter } from '../../shared/characters.js';
import { STATUS, TABLE } from '../../shared/constants.js';
import {
  drawChair, drawCharacterBody, drawCharacterHands, drawCharacterEmissive, characterSmokePoint, headPos,
} from '../render/characterArt.js';
import { shade } from '../render/noise.js';

// Eyelid closure over a blink: shut in ~60ms, hold, reopen over ~180ms.
function blinkCurve(age) {
  if (age == null) return 0;
  if (age < 0.06) return age / 0.06;
  if (age < 0.09) return 1;
  const k = Math.min(1, (age - 0.09) / 0.2);
  return 1 - k * k * (3 - 2 * k);
}

// How long each synced gesture plays, in seconds.
const PEEK_DUR = 1.9;
export const EMOTE_DUR = { nod: 1.1, shake: 1.2, knock: 1.1, laugh: 1.6, glare: 2.0, shrug: 1.3 };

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
    const layout = SLOT_LAYOUTS[n - 1];
    const prev = new Map(this.slots.map((s) => [s.seat, s]));
    this.slots = layout.map((key, i) => {
      const seat = (this.meSeat + 1 + i) % n;
      const player = players.find((p) => p.seat === seat) || null;
      const geom = slotGeometry(key);
      let anim = null;
      if (player) {
        anim = this.anims.get(player.id);
        if (!anim) {
          anim = {
            presence: 0, phase: Math.random() * 10, blinkT: 1 + Math.random() * 4, blink: 0, turn: -geom.facing * 0.6,
            tap: false, tapT: 0, sheet: 0, lean: 0,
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

  playerScreenPoint(playerId, part = 'head') {
    if (this.me && this.me.id === playerId) return { x: 240, y: 252 };
    const s = this.slots.find((x) => x.player && x.player.id === playerId);
    if (!s) return null;
    const g = s.geom;
    if (part === 'head') return { x: g.x, y: g.y - 60 * g.scale };
    return { x: g.x, y: g.y };
  }
  seatScreenPoint(seat, part = 'head') {
    if (seat === this.meSeat) return { x: 240, y: 252 };
    const s = this.slots.find((x) => x.seat === seat);
    if (!s) return null;
    return part === 'head' ? { x: s.geom.x, y: s.geom.y - 60 * s.geom.scale } : { x: s.geom.x, y: s.geom.y };
  }

  nameplateAnchors() {
    return this.slots.map((s) => ({
      seat: s.seat,
      player: s.player,
      x: s.geom.x,
      y: s.geom.y - 84 * s.geom.scale,
      scale: s.geom.scale,
    }));
  }

  update(dt, t) {
    this.time = t;
    this._meLean = (this._meLean || 0) + ((this.me && this.me.lean ? 1 : 0) - (this._meLean || 0)) * Math.min(1, dt * 3.6);
    for (const s of this.slots) {
      if (s.leaving) {
        s.leaving.anim.presence -= dt * 1.5;
        if (s.leaving.anim.presence <= 0) s.leaving = null;
      }
      const a = s.anim;
      if (!a) continue;
      a.presence = Math.min(1, a.presence + dt * 1.1);
      const eliminated = s.player.status === STATUS.ELIMINATED;
      a.sheet += ((eliminated ? 1 : 0) - a.sheet) * Math.min(1, dt * 2.5);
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
      a.turnV = (a.turnV || 0) + ((target - a.turn) * 14 - (a.turnV || 0) * 7.5) * dt;
      a.turn += a.turnV * dt * (a.fidget && a.fidget.kind === 'look' ? 1.3 : 1);
      a.tapT -= dt;
      if (a.tapT <= 0) { a.tap = Math.random() < 0.15 + nervous * 0.25; a.tapT = 1.5 + Math.random() * 3; }
      // leaning in: the player's own (synced) pose, a nervous habit, or a glare
      const leanTarget = s.player.lean ? 1 : (a.emote && a.emote.kind === 'glare') ? 0.9 : (a.fidget && a.fidget.kind === 'lean') ? 0.55 : 0;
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
  get fpSeated() { return !!(this.me && this.me.seat != null && this.me.status !== STATUS.ELIMINATED); }

  // A synced gesture from the authority (nod, shake, knock, laugh, glare, shrug).
  emote(playerId, kind) {
    if (this.me && this.me.id === playerId) { this.meEmote = { kind, t: 0 }; return; }
    const s = this.slots.find((x) => x.player && x.player.id === playerId);
    if (s && s.anim) s.anim.emote = { kind, t: 0 };
  }

  _opts(s, a) {
    const t = this.time, ph = a.phase;
    const o = {
      t, phase: ph, blink: a.blink > 0, turn: Math.max(-1, Math.min(1, a.turn)), sheet: a.sheet > 0.5,
      tap: a.tap || (a.fidget && a.fidget.kind === 'tap'), lean: a.lean, handFwd: a.lean * 2,
      blinkK: blinkCurve(a.blinkAge),
      gaze: a.gaze,
      // the head is never quite still: slow sway, a little roll toward the look
      tilt: Math.sin(t * 0.37 + ph) * 0.035 + Math.sin(t * 0.91 + ph * 2) * 0.015 + (a.turn || 0) * 0.03,
      headDX: Math.sin(t * 0.53 + ph * 1.3) * 0.25,
      twitch: a.twitchAge != null ? Math.max(0, Math.sin(a.twitchAge * 70)) * 0.55 * (1 - a.twitchAge / 0.6) : 0,
      mouth: 0,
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
        default: break;
      }
    }
    return o;
  }
  _each(ctx, fn, includeLeaving = true) {
    // far slots first so nearer characters overlap them
    const order = this.slots.slice().sort((a, b) => a.geom.y - b.geom.y);
    for (const s of order) {
      const g = s.geom;
      const draw = (player, anim) => {
        ctx.save();
        ctx.translate(g.x, g.y);
        ctx.scale(g.scale, g.scale);
        ctx.globalAlpha = Math.max(0, Math.min(1, anim.presence));
        fn(ctx, getCharacter(player.characterId).look, this._opts(s, anim), s);
        ctx.restore();
      };
      if (includeLeaving && s.leaving) draw(s.leaving.player, s.leaving.anim);
      if (s.player && s.anim) draw(s.player, s.anim);
    }
  }

  drawChairs(ctx) {
    const order = this.slots.slice().sort((a, b) => a.geom.y - b.geom.y);
    for (const s of order) {
      ctx.save();
      ctx.translate(s.geom.x, s.geom.y);
      ctx.scale(s.geom.scale, s.geom.scale);
      drawChair(ctx);
      ctx.restore();
    }
  }
  drawBodies(ctx) { this._each(ctx, (c, look, o) => drawCharacterBody(c, look, o)); }
  drawHands(ctx) {
    this._each(ctx, (c, look, o) => drawCharacterHands(c, look, o));
    // your own forearms only when you're actually sitting down (and the
    // up-close hands aren't taking care of it)
    if (this.fpSeated && !this.externalHands) this.drawFirstPersonHands(ctx, getCharacter(this.me.characterId).look);
  }
  drawEmissive(ctx) { this._each(ctx, (c, look, o) => drawCharacterEmissive(c, look, o), false); }

  smokeEmitters() {
    const out = [];
    for (const s of this.slots) {
      if (!s.player || !s.anim || s.anim.presence < 0.8) continue;
      const look = getCharacter(s.player.characterId).look;
      const p = characterSmokePoint(look, this._opts(s, s.anim));
      if (p) out.push({ x: s.geom.x + p.x * s.geom.scale, y: s.geom.y + p.y * s.geom.scale });
    }
    return out;
  }

  // The local player's own forearms resting on the felt at the bottom edge.
  drawFirstPersonHands(ctx, look) {
    const bare = look.coat.style === 'apron';
    const sleeve = bare ? look.skin : look.coat.style === 'shirt' ? look.shirt : look.coat.color;
    const cuff = bare ? null : (look.coat.style === 'shirt' ? shade(look.shirt, 0.85) : (look.shirt || '#c8bfae'));
    const skin = look.skin;
    const breathe = Math.sin(this.time * 1.6) * 0.5;
    // your own gestures show in your hands: knock on the felt, shrug them apart, lean in
    const e = this.meEmote;
    const env = e ? Math.sin(Math.min(1, e.t / (EMOTE_DUR[e.kind] || 1.2)) * Math.PI) : 0;
    const lean = this.me && this.me.lean ? 1 : 0;
    this._meLean = (this._meLean || 0) + (lean - (this._meLean || 0)) * 0.12;
    for (const side of [-1, 1]) {
      ctx.save();
      // wrist position; the hand points inward/up the table
      let dx = 0, dy = -this._meLean * 6;
      if (e && e.kind === 'knock' && side === 1) dy -= Math.max(0, Math.sin(e.t * Math.PI * 6)) * 7 * env;
      if (e && e.kind === 'shrug') { dx = side * 10 * env; dy -= 4 * env; }
      if (e && e.kind === 'laugh') dy -= Math.abs(Math.sin(e.t * 16)) * 1.5 * env;
      const wx = 240 + side * 52 + dx, wy = 262 + breathe + dy;
      ctx.translate(wx, wy);
      ctx.scale(side, 1); // mirror the right hand
      // forearm from below the frame
      const g = ctx.createLinearGradient(30, 20, 0, 0);
      g.addColorStop(0, shade(sleeve, 0.35)); g.addColorStop(1, shade(sleeve, 0.95));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(14, 16); ctx.lineTo(-2, -6); ctx.lineTo(9, -9); ctx.lineTo(38, 16); ctx.closePath(); ctx.fill();
      if (cuff) {
        ctx.fillStyle = cuff;
        ctx.beginPath(); ctx.moveTo(-3, -5); ctx.lineTo(8, -9); ctx.lineTo(10, -6.5); ctx.lineTo(-1, -2.5); ctx.closePath(); ctx.fill();
      }
      // back of the hand
      const hg = ctx.createLinearGradient(0, -12, -12, -4);
      hg.addColorStop(0, shade(skin, 1.05)); hg.addColorStop(1, shade(skin, 0.7));
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.moveTo(-1, -3); ctx.quadraticCurveTo(-4, -10, -10, -13);
      ctx.lineTo(-16, -11); ctx.quadraticCurveTo(-12, -6, -8, -2); ctx.quadraticCurveTo(-5, 0, -1, -3);
      ctx.closePath(); ctx.fill();
      // fingers, slightly curled, pointing up-left
      const fingers = [[-10, -13, 7, -0.5], [-12.5, -12.2, 7.5, -0.25], [-14.5, -11, 7, -0.02], [-16, -9.5, 5.5, 0.2]];
      for (const [fx, fy, len, a] of fingers) {
        ctx.save(); ctx.translate(fx, fy); ctx.rotate(Math.PI + a);
        const fg = ctx.createLinearGradient(0, 0, len, 0);
        fg.addColorStop(0, shade(skin, 0.95)); fg.addColorStop(1, shade(skin, 0.6));
        ctx.fillStyle = fg; ctx.fillRect(0, -1.1, len, 2.2);
        ctx.fillStyle = 'rgba(40,14,10,0.45)'; ctx.fillRect(len * 0.5, -1.1, 0.6, 2.2);
        ctx.fillStyle = 'rgba(255,230,210,0.25)'; ctx.fillRect(0, -1.1, len, 0.5);
        ctx.restore();
      }
      // knuckle highlights and thumb
      ctx.fillStyle = 'rgba(255,230,210,0.3)';
      for (let k = 0; k < 4; k++) ctx.fillRect(-10 - k * 2.1, -12.6 + k * 1.1, 1, 0.8);
      ctx.fillStyle = shade(skin, 0.85);
      ctx.beginPath(); ctx.moveTo(-3, -2); ctx.quadraticCurveTo(-7, 2, -12, 1); ctx.lineTo(-11, -1); ctx.quadraticCurveTo(-7, -1, -5, -4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; // contact shadow on the felt
      ctx.fillRect(-17, -7, 14, 1);
      ctx.restore();
    }
  }
}
