// TableItemsView: chips and cards on the felt, with deal / flip / payout
// animations. Driven by table snapshots + events; knows nothing of rules.
import { POT_POS, MY_CARD_POS, DEALER_POS, seatTableSpot } from '../render/layout.js';
import { drawPixelText, drawSuit } from '../render/pixelFont.js';
import { RANK_LABEL } from '../../shared/constants.js';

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
    for (const c of this.cards.values()) { c.dealT = Math.min(1, c.dealT + dt * 2.6); c.flipT = Math.min(1, c.flipT + dt * 3.5); }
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
    // cards
    for (const [seat, c] of this.cards) {
      if (c.dealT <= 0) continue;
      const dest = this.spot(seat, 0.42);
      if (!dest) continue;
      const mine = seat === this.seating.meSeat && this.seating.me;
      const e = c.dealT * c.dealT * (3 - 2 * c.dealT);
      const from = { x: DEALER_POS.x + 18, y: DEALER_POS.y + 6 };
      const x = from.x + (dest.x - from.x) * e, y = from.y + (dest.y - from.y) * e - Math.sin(e * Math.PI) * 10;
      const sc = mine ? 2.1 : (dest.scale || 1);
      const flip = c.faceUp ? Math.abs(Math.cos(c.flipT * Math.PI)) : 1;
      const showFace = (c.faceUp && c.flipT > 0.5) || (mine && c.card && !c.faceUp);
      drawCard(ctx, x, y, sc * (0.4 + 0.6 * e), flip, showFace ? c.card : null, mine && !c.faceUp);
    }
  }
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

function drawCard(ctx, x, y, s, flip, card, peek) {
  const w = 9 * s * flip, h = 6.5 * s;
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(-w / 2 + s * 0.6, -h / 2 + s * 0.8, w, h);
  if (card) {
    ctx.fillStyle = '#d8ccb0'; ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.fillStyle = 'rgba(120,90,50,0.35)'; ctx.fillRect(-w / 2, h / 2 - s * 0.8, w, s * 0.8);
    if (flip > 0.6) {
      const red = card.suit === 'hearts' || card.suit === 'diamonds';
      const col = red ? '#9a1212' : '#141010';
      const label = RANK_LABEL[card.rank] || String(card.rank);
      const ps = Math.max(1, Math.round(s * 0.45));
      const tw = label.length * 4 * ps - ps;
      drawPixelText(ctx, label, Math.round(-w / 2 + ps), Math.round(-h / 2 + ps), col, ps);
      drawSuit(ctx, card.suit, Math.round(w / 2 - 5 * ps - ps), Math.round(h / 2 - 5 * ps - ps * 0.5), col, ps);
      void tw;
    }
  } else {
    ctx.fillStyle = '#c8b898'; ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.fillStyle = '#5a0e12'; ctx.fillRect(-w / 2 + s * 0.6, -h / 2 + s * 0.6, w - s * 1.2, h - s * 1.2);
    ctx.fillStyle = '#7a1c1e';
    for (let i = 0; i < 3; i++) ctx.fillRect(-w / 2 + s * (1.4 + i * 2.4) * flip, -s * 0.6, s * 1.2 * flip, s * 1.2);
  }
  ctx.restore();
}
