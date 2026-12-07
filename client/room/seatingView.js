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
    this.meSeat = me ? me.seat : 0;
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
          anim = { presence: 0, phase: Math.random() * 10, blinkT: 1 + Math.random() * 4, blink: 0, turn: -geom.facing * 0.6, tap: false, tapT: 0, sheet: 0 };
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
      a.blinkT -= dt;
      if (a.blinkT <= 0) { a.blink = 0.13; a.blinkT = 2 + Math.random() * 5; }
      if (a.blink > 0) a.blink -= dt;
      // glance toward whoever is speaking, else toward the dealer
      let target = -s.geom.facing * 0.7;
      if (this.lookAt) target = Math.max(-1, Math.min(1, (this.lookAt.x - s.geom.x) / 90));
      a.turn += (target - a.turn) * Math.min(1, dt * 2);
      a.tapT -= dt;
      if (a.tapT <= 0) { a.tap = Math.random() < 0.3; a.tapT = 1.5 + Math.random() * 3; }
    }
  }

  _opts(s, a) {
    return { t: this.time, phase: a.phase, blink: a.blink > 0, turn: a.turn, tap: a.tap, sheet: a.sheet > 0.5 };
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
    if (this.me) this.drawFirstPersonHands(ctx, getCharacter(this.me.characterId).look);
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
    for (const side of [-1, 1]) {
      ctx.save();
      // wrist position; the hand points inward/up the table
      const wx = 240 + side * 52, wy = 262 + breathe;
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
