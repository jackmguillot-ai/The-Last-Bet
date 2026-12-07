// HandView: your own hands, up close, and the cards you hold in them.
//
// Cards are dealt into your left hand, face down, fanned about the thumb
// (any number: later games deal more than one). Nothing shows until you
// look: PEEK brings the right hand over and bends the near corner of the
// card up, so you read the index under it, then lets it fall back. FLIP
// takes the card by its edge, turns it over in the air and slaps it on the
// felt, where the table items take it from there.
//
// Drawn on the overlay, so it sits in front of everything, tinted by hand to
// the room's light. Everything is in layout units (480x270).
import { DEALER_POS, MY_CARD_POS } from '../render/layout.js';
import { cardSprite, CARD_SIZES } from '../render/cardArt.js';
import { drawFoldedCard } from '../render/cardFold.js';
import { fpHandSprites } from '../render/fpHands.js';
import { drawRelief } from '../render/relief.js';
import { fbm } from '../render/noise.js';

const CW = CARD_SIZES.XL.w, CH = CARD_SIZES.XL.h;
const GRIP = { x: 7, y: CH - 10 };            // where the thumb pins the card
const HOLD = { x: 288, y: 222, rot: -0.1 };   // grip point on screen, held up
const LEFT_REST = { x: 206, y: 250, rot: -0.08 };
const RIGHT_REST = { x: 340, y: 247, rot: 0.08 };
const FAN = 0.17;                              // radians between fanned cards
const LAND_K = CARD_SIZES.L.w / CW;            // in-hand size -> on the felt

const DEAL = 0.62;
const PEEK = { reach: 0.42, lift: 0.55, hold: 1.15, drop: 0.38 };
const PEEK_END = PEEK.reach + PEEK.lift + PEEK.hold + PEEK.drop;
const FLIP = { grab: 0.26, turn: 0.56 };
const FLIP_LAND = FLIP.grab + FLIP.turn;

const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);

// 2D affine helpers (a b c d e f, canvas order)
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const T = (x, y) => [1, 0, 0, 1, x, y];
const Rm = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, s, -s, c, 0, 0]; };
const S = (x, y = x) => [x, 0, 0, y, 0, 0];
const apply = (m, p) => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });
const inv = (m) => { const d = m[0] * m[3] - m[1] * m[2]; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };

// a damped spring for the right hand: it travels, overshoots a hair, settles
function spring(s, target, dt, k = 150, damp = 21) {
  for (const key of ['x', 'y', 'rot']) {
    const v = 'v' + key;
    s[v] = (s[v] || 0) + ((target[key] - s[key]) * k - s[v] * damp) * dt;
    s[key] += s[v] * dt;
  }
}

export class HandView {
  constructor() {
    this.cards = [];          // [{ index, card, dealT, peek, flip, peeked }]
    this.raise = 0;           // 0 = hands resting on the felt, 1 = holding up
    this.right = { ...RIGHT_REST };
    this.rightAttach = null;  // a point the right thumb is pinned to this frame
    this.id = null; this.look = null;
    this.time = 0;
    this.onLand = null;       // (index, card) when a flipped card hits the felt
    this.onSound = null;      // ('peek' | 'flip' | 'slap' | 'deal')
    this.visible = false;
    this.buf = null;
  }

  setOwner(id, look) { this.id = id; this.look = look; }
  get holding() { return this.cards.length > 0; }
  owns(index = 0) { return this.cards.some((c) => c.index === index); }
  _get(index) { return this.cards.find((c) => c.index === index); }
  busy(index = 0) { const c = this._get(index); return !!(c && (c.peek || c.flip || c.dealT < 1)); }

  deal(index = 0, delay = 0) {
    if (this._get(index)) return;
    this.cards.push({ index, card: null, dealT: -delay / DEAL, peek: null, flip: null, peeked: false, sound: false });
    this.cards.sort((a, b) => a.index - b.index);
  }
  // put a card in the hand with no flight (rejoining mid-round)
  hold(index = 0, card = null) {
    if (this._get(index)) return;
    this.deal(index, 0);
    const c = this._get(index);
    c.dealT = 1; c.card = card; c.sound = true;
    this.raise = 1;
  }
  setCard(index, card) { const c = this._get(index); if (c && card && !card.hidden) c.card = card; }

  // Bend the corner up and look. Returns false if the card can't be looked at now.
  peek(index = 0) {
    const c = this._get(index);
    if (!c || c.flip || c.peek) return false;
    if (c.dealT < 1) { c.peekQueued = true; return true; } // still in flight: look once it lands
    c.peek = { t: 0 };
    return true;
  }
  // Turn it over onto the felt (waits for a peek in progress to let go).
  flip(index = 0) {
    const c = this._get(index);
    if (!c || c.flip) return false;
    if (c.peek) { c.flipQueued = true; if (c.peek.t < PEEK.reach + PEEK.lift + 0.25) c.peek.t = Math.max(c.peek.t, PEEK.reach + PEEK.lift + Math.min(0.25, PEEK.hold)); else c.peek.t = Math.max(c.peek.t, PEEK_END - PEEK.drop); return true; }
    if (c.dealT < 1) { c.flipQueued = true; return true; }
    c.flip = { t: 0 };
    return true;
  }
  // drop a card without animation (it is already face up on the felt)
  release(index = 0) {
    const c = this._get(index);
    if (!c) return;
    this.cards = this.cards.filter((x) => x !== c);
    if (this.onLand) this.onLand(index, c.card, true);
  }
  clear() { this.cards = []; }

  update(dt, t) {
    this.time = t;
    // the left hand comes up when a card is coming to it, and goes back down
    // to the felt the moment it has nothing left to hold
    const want = this.cards.some((c) => !c.flip) ? 1 : 0;
    this.raise += (want - this.raise) * Math.min(1, dt * (want ? 5 : 4.2));
    for (const c of [...this.cards]) {
      if (c.dealT < 1) {
        c.dealT = Math.min(1, c.dealT + dt / DEAL);
        if (c.dealT > 0 && !c.sound) { c.sound = true; this.onSound?.('deal'); }
        if (c.dealT >= 1 && c.peekQueued) { c.peekQueued = false; c.peek = { t: 0 }; }
        else if (c.dealT >= 1 && c.flipQueued) { c.flipQueued = false; c.flip = { t: 0 }; }
      }
      if (c.peek) {
        const p0 = c.peek.t;
        c.peek.t += dt;
        if (p0 < PEEK.reach && c.peek.t >= PEEK.reach) this.onSound?.('peek');
        if (c.peek.t >= PEEK.reach + PEEK.lift * 0.6) c.peeked = true;
        if (c.peek.t >= PEEK_END) {
          c.peek = null; c.peeked = true;
          if (c.flipQueued) { c.flipQueued = false; c.flip = { t: 0 }; }
        }
      }
      if (c.flip) {
        const f0 = c.flip.t;
        c.flip.t += dt;
        if (f0 < FLIP.grab && c.flip.t >= FLIP.grab) this.onSound?.('flip');
        if (c.flip.t >= FLIP_LAND) {
          this.onSound?.('slap');
          this.cards = this.cards.filter((x) => x !== c);
          if (this.onLand) this.onLand(c.index, c.card, false);
        }
      }
    }
    // the right hand: a spring toward wherever it has business, unless a
    // thumb is pinned to a card corner, in which case it goes exactly there
    const target = this._rightTarget();
    if (target.pin) {
      this.right.x = target.x; this.right.y = target.y; this.right.rot += (target.rot - this.right.rot) * Math.min(1, dt * 12);
      this.right.vx = 0; this.right.vy = 0; this.right.vrot = 0;
    } else spring(this.right, target, clamp01(dt / 0.033) * 0.033);
    // belt and braces: a bad frame must never send the hand off forever
    if (!Number.isFinite(this.right.x + this.right.y + this.right.rot)) this.right = { ...RIGHT_REST };
  }

  // ---------------------------------------------------------------- poses
  _leftPose() {
    const t = this.time, k = ease(this.raise);
    const breath = Math.sin(t * 1.6) * 0.6;
    const nervous = this.id === 'debtor' ? 1 : this.id === 'kid' ? 0.6 : this.id === 'saint' ? 0.45 : 0.2;
    const trem = (fbm(t * 5, 3.1, 71, 2) - 0.5) * nervous * 1.1;
    const e = this._emote();
    return {
      x: lerp(LEFT_REST.x, HOLD.x, k) + trem - e.spread,
      y: lerp(LEFT_REST.y, HOLD.y, k) + breath + (fbm(t * 5, 7.7, 73, 2) - 0.5) * nervous * 0.9 - e.lift - e.laugh,
      rot: lerp(LEFT_REST.rot, HOLD.rot, k) + Math.sin(t * 0.7) * 0.012,
    };
  }
  _emote() {
    const st = this.emoteState || {};
    const e = st.emote, lean = st.lean || 0;
    const env = e ? Math.sin(Math.min(1, e.t / (e.dur || 1.2)) * Math.PI) : 0;
    return {
      spread: e && e.kind === 'shrug' ? 10 * env : 0,
      lift: (e && e.kind === 'shrug' ? 4 * env : 0) + lean * 6,
      knock: e && e.kind === 'knock' ? Math.max(0, Math.sin(e.t * Math.PI * 6)) * 7 * env : 0,
      laugh: e && e.kind === 'laugh' ? Math.abs(Math.sin(e.t * 16)) * 1.5 * env : 0,
    };
  }
  // transform for card c (held, mid-deal or mid-flip); also returns the face
  // turn for the flip and the fold for the peek
  _cardPose(c) {
    const L = this._leftPose();
    const held = this.cards.filter((x) => !x.flip);
    const n = Math.max(1, held.length);
    const slot = held.indexOf(c);
    const fan = slot < 0 ? 0 : (slot - (n - 1) / 2) * FAN;
    let peekK = 0;
    if (c.peek) peekK = this._peekK(c.peek.t);
    // the looked-at card comes up a little toward you
    const base = mul(mul(mul(T(L.x, L.y - peekK * 2.5), Rm(L.rot + fan + peekK * 0.05)), S(1 + peekK * 0.04)), T(-GRIP.x, -GRIP.y));
    if (c.dealT < 1) {
      const e = ease(clamp01(c.dealT));
      const from = { x: DEALER_POS.x + 16, y: DEALER_POS.y + 2 };
      const to = apply(base, { x: CW / 2, y: CH / 2 });
      const x = lerp(from.x, to.x, e), y = lerp(from.y, to.y, e) - Math.sin(e * Math.PI) * 18;
      const k = lerp(0.32, 1, e);
      const rot = lerp(0.9, L.rot + fan, e);
      return { m: mul(mul(mul(T(x, y), Rm(rot)), S(k)), T(-CW / 2, -CH / 2)), turn: 0, show: c.dealT > 0 };
    }
    if (c.flip) {
      const ft = c.flip.t;
      const u = ease(clamp01((ft - FLIP.grab) / FLIP.turn));
      const from = apply(base, { x: CW / 2, y: CH / 2 });
      const fromRot = L.rot + fan;
      // the grab: a little lift as the fingers take the edge
      const g = ease(clamp01(ft / FLIP.grab));
      const x = lerp(from.x, MY_CARD_POS.x, u), y = lerp(from.y - g * 3, MY_CARD_POS.y, u) - Math.sin(u * Math.PI) * 20;
      const rot = lerp(fromRot, 0.03, u);
      const k = lerp(1, LAND_K, u);
      const ground = { x: x + 2 + (1 - u) * 3, y: lerp(from.y + 6, MY_CARD_POS.y + 2, u) };
      return { m: mul(mul(mul(T(x, y), Rm(rot)), S(k)), T(-CW / 2, -CH / 2)), turn: u * Math.PI, show: true, center: { x, y }, rot, k, ground, air: Math.sin(u * Math.PI) };
    }
    return { m: base, turn: 0, show: true, peekK };
  }
  _peekK(t) {
    if (t < PEEK.reach) return 0;
    if (t < PEEK.reach + PEEK.lift) return ease((t - PEEK.reach) / PEEK.lift);
    if (t < PEEK.reach + PEEK.lift + PEEK.hold) return 1;
    return 1 - ease((t - (PEEK_END - PEEK.drop)) / PEEK.drop);
  }
  _fold(c) {
    if (!c.peek) return null;
    const e = this._peekK(c.peek.t);
    if (e <= 0) return null;
    const hold = c.peek.t > PEEK.reach + PEEK.lift && c.peek.t < PEEK_END - PEEK.drop;
    const tremble = hold ? Math.sin(this.time * 23) * 0.025 + Math.sin(this.time * 7.3) * 0.03 : 0;
    return { corner: 'br', depth: 3 + 21 * e, theta: e * 2.84 + tremble };
  }
  _rightTarget() {
    const e = this._emote();
    const breath = Math.sin(this.time * 1.6 + 0.8) * 0.5;
    const rest = { x: RIGHT_REST.x + e.spread, y: RIGHT_REST.y + breath - e.lift - e.knock - e.laugh, rot: RIGHT_REST.rot };
    for (const c of this.cards) {
      if (c.peek) {
        const pose = this._cardPose(c);
        const fold = this._fold(c);
        // the thumb takes the flap by its side edge, clear of the index
        const tip = this._flapEdge(c, pose, fold);
        const t = c.peek.t;
        if (t < PEEK.reach) return { x: tip.x + 1.5, y: tip.y + 2, rot: 0.1 };
        if (t < PEEK_END - PEEK.drop * 0.3) return { x: tip.x + 0.4, y: tip.y + 0.6, rot: 0.1 + this._peekK(t) * 0.35, pin: true };
        return { ...rest, rot: rest.rot };
      }
      if (c.flip) {
        const pose = this._cardPose(c);
        const ft = c.flip.t;
        const edge = apply(pose.m, { x: CW - 2, y: CH * 0.62 });
        if (ft < FLIP.grab) return { x: edge.x + 1, y: edge.y + 1.5, rot: -0.1 };
        if (ft < FLIP.grab + FLIP.turn * 0.42) return { x: edge.x + 1, y: edge.y + 1.5, rot: -0.1 - (ft - FLIP.grab) * 1.2, pin: true };
        return rest;
      }
    }
    return rest;
  }
  // a point on the flap's right-hand edge, through the same map as
  // drawFoldedCard (where the right thumb holds the bent corner)
  _flapEdge(c, pose, fold) {
    let nx = 0.62, ny = 0.78; const nl = Math.hypot(nx, ny); nx /= nl; ny /= nl;
    const depth = fold ? fold.depth : 20, theta = fold ? fold.theta : 0;
    const cc = nx * CW + ny * CH - depth;
    // the right edge meets the fold line at y0; hold it 45% of the way to the corner
    const y0 = (cc - nx * CW) / ny;
    const P = { x: CW, y: Math.min(CH, y0 + (CH - y0) * 0.45) };
    const cos = Math.cos(theta), sin = Math.sin(theta);
    const wx = -nx * (1 - cos) + 0.06 * sin, wy = -ny * (1 - cos) + 0.32 * sin;
    const k = Math.max(0, nx * P.x + ny * P.y - cc);
    return apply(pose.m, { x: P.x + wx * k, y: P.y + wy * k });
  }

  // which held card (index) is under a layout point, top-most first
  hit(x, y) {
    for (let i = this.cards.length - 1; i >= 0; i--) {
      const c = this.cards[i];
      if (c.flip || c.dealT < 1) continue;
      const p = apply(inv(this._cardPose(c).m), { x, y });
      if (p.x >= -2 && p.x <= CW + 2 && p.y >= -2 && p.y <= CH + 2) return c.index;
    }
    return -1;
  }

  // ---------------------------------------------------------------- draw
  // emote: { kind, t, dur } of your own gesture; lean 0..1; light: lamp level
  draw(ctx, { emote = null, lean = 0, light = 1 } = {}) {
    if (!this.visible || !this.look) return;
    this.emoteState = { emote, lean };
    const sprites = fpHandSprites(this.id, this.look);
    const L = this._leftPose();
    // everything goes into one buffer first, then is lit as a group
    const W = 480, H = 270;
    if (!this.buf) { this.buf = document.createElement('canvas'); this.buf.width = W * 2; this.buf.height = H * 2; }
    const b = this.buf.getContext('2d');
    b.setTransform(1, 0, 0, 1, 0, 0);
    b.clearRect(0, 0, this.buf.width, this.buf.height);
    b.setTransform(2, 0, 0, 2, 0, 0);
    b.imageSmoothingEnabled = true; b.imageSmoothingQuality = 'high';

    // 1. left hand, behind the cards; empty, it lies loose on the felt
    const grip = this.cards.some((c) => !c.flip) ? Math.min(1, Math.max(0, (this.raise - 0.2) / 0.35)) : Math.min(1, Math.max(0, (this.raise - 0.75) / 0.25));
    if (grip < 1) { b.save(); b.globalAlpha = 1 - grip; b.translate(L.x, L.y); b.rotate(L.rot); drawRelief(b, sprites.leftFist); b.restore(); }
    if (grip > 0) { b.save(); b.globalAlpha = grip; b.translate(L.x, L.y); b.rotate(L.rot); drawRelief(b, sprites.leftUnder); b.restore(); }
    // 2. held cards, fanned; a soft shadow from each onto the one beneath
    // (a card being looked at is drawn last: it's lifted off the others)
    const held = this.cards.filter((c) => !c.flip).sort((x, y) => (x.peek ? 1 : 0) - (y.peek ? 1 : 0));
    for (const c of held) this._drawCard(b, c);
    // 3. the thumb over them
    if (grip > 0) { b.save(); b.globalAlpha = grip; b.translate(L.x, L.y); b.rotate(L.rot); drawRelief(b, sprites.leftThumb); b.restore(); }
    // 4. a card in flight to the felt
    for (const c of this.cards) if (c.flip) this._drawCard(b, c);
    // 5. the right hand
    b.save(); b.translate(this.right.x, this.right.y); b.rotate(this.right.rot); drawRelief(b, sprites.right); b.restore();

    // light: the lamp is above and behind the table; down here, closer to
    // you and under the table's edge, it falls off and reddens
    b.save();
    b.globalCompositeOperation = 'source-atop';
    const g = b.createLinearGradient(0, 150, 0, 270);
    const dim = Math.max(0, 1 - light) * 0.55;
    g.addColorStop(0, `rgba(30,8,4,${(0.04 + dim).toFixed(3)})`);
    g.addColorStop(0.55, `rgba(30,8,4,${(0.14 + dim).toFixed(3)})`);
    g.addColorStop(1, `rgba(18,4,2,${(0.42 + dim * 0.6).toFixed(3)})`);
    b.fillStyle = g; b.fillRect(0, 0, W, H);
    b.restore();
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.buf, 0, 0, W, H);
    ctx.restore();
  }

  _drawCard(b, c) {
    const pose = this._cardPose(c);
    if (!pose.show) return;
    const back = cardSprite(null, 'XL');
    const face = c.card ? cardSprite(c.card, 'XL') : cardSprite('blank', 'XL');
    b.save();
    if (c.flip) {
      // turning about its long axis: squash across, a little shear for the
      // near edge swinging toward you, the face once it passes edge-on
      const cos = Math.cos(pose.turn), sin = Math.sin(pose.turn);
      // its shadow on the felt, spreading and fading as it rises
      b.save();
      b.translate(pose.ground.x, pose.ground.y); b.rotate(pose.rot);
      const sw = CW * pose.k * Math.max(0.25, Math.abs(cos)) * (1 + pose.air * 0.3), sh = CH * pose.k * 0.55 * (1 + pose.air * 0.3);
      b.fillStyle = `rgba(0,0,0,${(0.32 - pose.air * 0.18).toFixed(3)})`;
      b.fillRect(-sw / 2, -sh / 2, sw, sh);
      b.restore();
      b.translate(pose.center.x, pose.center.y); b.rotate(pose.rot);
      b.transform(1, sin * 0.16, 0, 1, 0, 0);
      const sx = Math.max(0.02, Math.abs(cos)) * pose.k, sy = pose.k;
      b.scale(sx, sy);
      b.drawImage(cos >= 0 ? back : face, -CW / 2, -CH / 2, CW, CH);
      if (Math.abs(cos) < 0.12) { // edge-on: the card's thickness
        b.setTransform(b.getTransform().scale(1 / sx, 1));
        b.fillStyle = '#a49478';
        b.fillRect(-0.35, -CH / 2, 0.7, CH);
      }
      b.restore();
      return;
    }
    const m = pose.m;
    // a soft contact shadow under the card (on the hand / the card beneath)
    b.save();
    b.transform(...m);
    b.fillStyle = 'rgba(8,2,0,0.28)';
    b.fillRect(1.5, 2.2, CW - 1, CH - 1);
    b.restore();
    b.transform(...m);
    const fold = this._fold(c);
    if (fold) drawFoldedCard(b, back, face, CW, CH, fold);
    else b.drawImage(back, 0, 0, CW, CH);
    b.restore();
  }
}
