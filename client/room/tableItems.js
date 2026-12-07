// TableItemsView: chips and cards on the felt, with deal / flip / payout
// animations. Driven by table snapshots + events; knows nothing of rules.
import { POT_POS, MY_CARD_POS, DEALER_POS, seatTableSpot } from '../render/layout.js';
import { cardSprite, CARD_SIZES } from '../render/cardArt.js';
import { drawFoldedCard } from '../render/cardFold.js';

const CHIP_COLORS = [['#7a1414', '#c8b898'], ['#1a1a1c', '#9a2020'], ['#c8b898', '#5a1010'], ['#2a3a5a', '#c8b898']];
const MY_STACK = { x: 296, y: 244 };

export class TableItemsView {
  constructor(seating) {
    this.seating = seating;
    this.stacks = new Map(); // seat -> displayed balance (eases toward target)
    this.targets = new Map();
    this.pot = 0; this.potTarget = 0;
    this.cards = new Map(); // seat -> { card, revealed, dealT, flipT, faceUp }
    this.flying = []; // chips sliding (payout/ante)
    this.time = 0;
    this.hand = null; // HandView: while it holds your card, the felt doesn't show it
  }

  _mine(seat) { return seat === this.seating.meSeat && this.seating.me && this.seating.me.seat === seat; }
  _inHand(seat) { return this.hand && this._mine(seat) && this.hand.owns(0); }

  // your card has come down out of your hand, face up
  landMine(card) {
    const seat = this.seating.meSeat;
    const c = this.cards.get(seat) || {};
    this.cards.set(seat, { ...c, card: card || c.card || null, faceUp: true, dealT: 1, flipT: 1, mine: true, slapT: 0 });
  }
  // someone across the table lifts a corner
  onPeek(seat) {
    const c = this.cards.get(seat);
    if (c && !this._mine(seat)) c.peekT = 0;
  }

  spot(seat, t) {
    if (seat === this.seating.meSeat && this.seating.me) return t > 0.3 ? { ...MY_CARD_POS } : { ...MY_STACK };
    const s = this.seating.slots.find((x) => x.seat === seat);
    if (!s) return null;
    return { ...seatTableSpot(s.geom, t), scale: s.geom.scale };
  }

  syncState(state, meId) {
    if (!state) return;
    for (const p of state.players) {
      this.targets.set(p.seat, p.status === 'eliminated' ? 0 : p.balance);
      if (!this.stacks.has(p.seat)) this.stacks.set(p.seat, p.balance);
      if (p.card) {
        const c = this.cards.get(p.seat) || { dealT: 1, flipT: 1, faceUp: false };
        c.card = p.card.hidden ? null : p.card;
        c.mine = p.id === meId;
        const shouldBeUp = p.revealed;
        if (shouldBeUp && !c.faceUp) { c.flipT = 0; c.faceUp = true; }
        this.cards.set(p.seat, c);
      } else {
        this.cards.delete(p.seat);
      }
    }
    for (const seat of [...this.stacks.keys()]) if (!state.players.some((p) => p.seat === seat)) { this.stacks.delete(seat); this.targets.delete(seat); }
    this.potTarget = state.pot || 0;
  }

  onDeal(order) {
    order.forEach((seat, i) => this.cards.set(seat, { card: null, faceUp: false, dealT: -i * 0.18, flipT: 1 }));
  }
  onAnte(antes) {
    for (const a of antes) {
      const from = this.spot(a.seat, 0.2);
      if (from) this.flying.push({ from, to: { ...POT_POS }, t: 0, color: CHIP_COLORS[a.seat % 4] });
    }
  }
  onPayout(seat) {
    const to = this.spot(seat, 0.2);
    if (!to) return;
    for (let i = 0; i < 6; i++) this.flying.push({ from: { x: POT_POS.x + (Math.random() - 0.5) * 8, y: POT_POS.y }, to, t: -i * 0.06, color: CHIP_COLORS[i % 4] });
  }
  onClear() { this.cards.clear(); }

  update(dt, t) {
    this.time = t;
    for (const [seat, v] of this.stacks) {
      const tg = this.targets.get(seat) ?? v;
      this.stacks.set(seat, v + (tg - v) * Math.min(1, dt * 3));
    }
    this.pot += (this.potTarget - this.pot) * Math.min(1, dt * 3);
    for (const c of this.cards.values()) {
      c.dealT = Math.min(1, c.dealT + dt * 2.6); c.flipT = Math.min(1, c.flipT + dt * 3.5);
      if (c.peekT != null) { c.peekT += dt; if (c.peekT > PEEK_T) c.peekT = null; }
      if (c.slapT != null) { c.slapT += dt; if (c.slapT > 0.25) c.slapT = null; }
    }
    for (const f of this.flying) f.t += dt * 2.2;
    this.flying = this.flying.filter((f) => f.t < 1);
  }

  draw(ctx) {
    // chip stacks
    for (const [seat, bal] of this.stacks) {
      const p = this.spot(seat, 0.2);
      if (!p) continue;
      const big = seat === this.seating.meSeat && this.seating.me;
      drawChips(ctx, p.x, p.y, bal, big ? 1.5 : (p.scale || 1), seat);
    }
    if (this.pot > 1) drawChips(ctx, POT_POS.x, POT_POS.y, this.pot, 1.15, 7);
    for (const f of this.flying) {
      if (f.t < 0) continue;
      const e = f.t * f.t * (3 - 2 * f.t);
      const x = f.from.x + (f.to.x - f.from.x) * e, y = f.from.y + (f.to.y - f.from.y) * e - Math.sin(e * Math.PI) * 6;
      chip(ctx, x, y, 1, f.color);
    }
    // card shadows fall on the lit felt; the cards themselves are drawn
    // crisp on the overlay (drawOverlay) so every pixel of rank/suit reads
    for (const k of this._cardList()) {
      const { w, h } = CARD_SIZES[k.size];
      const sw = Math.max(1, Math.round(w * k.k * k.flip)), sh = Math.round(h * k.k);
      fgShadow(ctx, k.x, k.y, sw, sh, k.lift);
    }
  }

  // Resolves every visible card to a sprite size, screen position, deal
  // scale and flip squash. Shared by the shadow pass and the overlay pass.
  _cardList() {
    const list = [];
    for (const [seat, c] of this.cards) {
      if (c.dealT <= 0 || this._inHand(seat)) continue;
      const dest = this.spot(seat, 0.42);
      if (!dest) continue;
      const mine = seat === this.seating.meSeat && this.seating.me;
      const e = c.dealT * c.dealT * (3 - 2 * c.dealT);
      const from = { x: DEALER_POS.x + 18, y: DEALER_POS.y + 6 };
      const x = from.x + (dest.x - from.x) * e, y = from.y + (dest.y - from.y) * e - Math.sin(e * Math.PI) * 12;
      const size = mine ? 'L' : (dest.scale || 1) >= 1.05 ? 'M' : 'S';
      const flip = c.faceUp ? Math.abs(Math.cos(c.flipT * Math.PI)) : 1;
      const showFace = (c.faceUp && c.flipT > 0.5) || (mine && c.card && !c.faceUp);
      // in flight the card starts small in the dealer's hand and grows
      const k = c.dealT >= 1 ? 1 : 0.45 + 0.55 * e;
      // a card just slapped down from your hand squashes, then settles
      const slap = c.slapT != null ? Math.sin(Math.min(1, c.slapT / 0.25) * Math.PI) * 0.06 : 0;
      list.push({ seat, x, y, size, flip, k: k * (1 + slap), face: showFace ? c.card : null, lift: Math.sin(e * Math.PI) * 6, mine, peek: c.peekT != null ? peekCurve(c.peekT) : 0 });
    }
    return list;
  }

  drawOverlay(ctx) {
    for (const k of this._cardList()) {
      const spr = cardSprite(k.face, k.size);
      const { w: cw, h: ch } = CARD_SIZES[k.size];
      // sprites are printed at 2x: at rest they land 1:1 on the render
      const still = k.k >= 1 && k.flip >= 0.999;
      ctx.imageSmoothingEnabled = !still; ctx.imageSmoothingQuality = 'high';
      const w = Math.max(0.5, cw * k.k * k.flip), h = ch * k.k;
      const x = Math.round((k.x - w / 2) * 2) / 2, y = Math.round((k.y - h / 2) * 2) / 2;
      if (k.peek > 0 && !k.face) {
        // they bend the near corner up; you glimpse bare stock, never the face
        ctx.imageSmoothingEnabled = true;
        ctx.save(); ctx.translate(x, y);
        drawFoldedCard(ctx, spr, cardSprite('blank', k.size), w, h, { corner: 'bl', depth: 1 + w * 0.42 * k.peek, theta: k.peek * 2.2 });
        ctx.restore();
      } else ctx.drawImage(spr, x, y, w, h);
      // sit the card in the room's light: dimmer and warmer away from the
      // lamp pool, but never so dark that the face stops reading
      const dist = Math.min(1, Math.hypot(k.x - 240, (k.y - 200) * 1.6) / 230);
      const dark = k.mine ? 0.1 : 0.1 + dist * 0.28;
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = `rgba(28,8,5,${dark.toFixed(3)})`;
      ctx.fillRect(x, y, w, h);
      ctx.restore();
    }
    ctx.imageSmoothingEnabled = false;
  }
}

const PEEK_T = 1.9;
// matches the peeker's gesture: hand arrives, corner up, a look, corner down
function peekCurve(t) {
  const k = (a, b) => Math.min(1, Math.max(0, (t - a) / (b - a)));
  const e = (v) => v * v * (3 - 2 * v);
  return e(k(0.35, 0.7)) * (1 - e(k(1.45, 1.8)));
}

function fgShadow(ctx, x, y, w, h, lift) {
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(Math.round(x - w / 2 + 1 + lift * 0.3), Math.round(y - h / 2 + 2 + lift), w, h);
}

function chip(ctx, x, y, s, [base, edge]) {
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath(); ctx.ellipse(x + 0.8, y + 1.4, 3.3 * s, 1.5 * s, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = base;
  ctx.beginPath(); ctx.ellipse(x, y, 3.2 * s, 1.45 * s, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = edge;
  ctx.fillRect(x - 0.5 * s, y - 1.45 * s, 1 * s, 0.6 * s); ctx.fillRect(x - 3 * s, y - 0.3, 0.8 * s, 0.6 * s); ctx.fillRect(x + 2.3 * s, y - 0.3, 0.8 * s, 0.6 * s);
}

function drawChips(ctx, x, y, amount, s, seed) {
  const n = Math.max(0, Math.min(24, Math.round(amount / 100)));
  const perStack = 8;
  const stacks = Math.ceil(n / perStack);
  for (let k = 0; k < stacks; k++) {
    const cnt = Math.min(perStack, n - k * perStack);
    const sx = x + (k - (stacks - 1) / 2) * 7 * s;
    const sy = y + (k % 2) * 1.5 * s;
    for (let i = 0; i < cnt; i++) {
      const col = CHIP_COLORS[(seed + k + Math.floor(i / 3)) % CHIP_COLORS.length];
      const cy = sy - i * 1.15 * s;
      ctx.fillStyle = shadeHex(col[0], 0.6);
      ctx.fillRect(sx - 3.2 * s, cy, 6.4 * s, 1.15 * s);
      ctx.fillStyle = col[1];
      if (i % 2 === 0) { ctx.fillRect(sx - 2 * s, cy + 0.2, 0.8 * s, 0.7 * s); ctx.fillRect(sx + 1.2 * s, cy + 0.2, 0.8 * s, 0.7 * s); }
      if (i === cnt - 1) chip(ctx, sx, cy, s, col);
    }
  }
}

function shadeHex(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${((n >> 16) & 255) * f | 0},${((n >> 8) & 255) * f | 0},${(n & 255) * f | 0})`;
}
