// House3D: the felt for the house-banked games (baccarat, blackjack), in 3D.
//
//   The markings printed on the felt for the game being played (blackjack's
//   betting circles and its arc of rules, baccarat's PLAYER / BANKER / TIE
//   boxes at every seat and the two great boxes in the middle), the shoe,
//   the house's own chip rack in front of the dealer, the cards:
//     blackjack  every seat's hands face up in a cascade before it (split
//                hands side by side, each with its own bet), the dealer's
//                hand in front of him, the hole card face down until he
//                rolls it over, slowly;
//     baccarat   the Player's and the Banker's hands in the middle, slid out
//                face down and squeezed up a corner at a time before they
//                are turned (a third card lies across, as it is done);
//   and the chips: bets going down in the right box, doubles and splits
//   matched beside them, insurance on the line, the house paying a winner
//   from the rack and raking a loser's chips back into it.
//
// State comes from the synchronized snapshot (what is on the table) and the
// events (how it got there); nothing here decides anything. Table3D draws
// the chips (chips()) and the cast's dealer reaches for whatever card is
// moving (table.dealing).
import * as THREE from '../vendor/three/three.module.js';
import { applySurface } from './surfaces.js';
import { TABLE, SLOT_ANG, seatFrame, cardFrame } from './layout3d.js';
import { CARD_W, CARD_H, DEAL_T, dealShape, rollShape, rollT } from './cardMotion.js';
import { CardMesh, cardTexture } from './table3d.js';

const TT = TABLE.top;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const keyOf = (c) => (c && !c.hidden ? c.rank + c.suit : null);
const chipsFor = (amount) => Math.max(1, Math.min(9, Math.round(Math.log2(Math.max(1, amount) / 5)) + 1));

// where things are, in metres on the felt (the dealer stands at -z)
const DEALER_HAND = { x: 0, z: -0.5 };       // blackjack: his cards, a row before him
const RACK0 = { x: 0, z: -0.74 };             // the house's chips
const RACK_SH = { x: -0.5, z: -0.76 };        // (THE SHELLS: to his right, clear of the mat)
let RACK = RACK0;
const SH_ZONES = ['c0', 'c1', 'c2'], SH_NAME = ['I', 'II', 'III'];
const SHOE = { x: 0.3, z: -0.71 };   // tucked beside the rack, out of the near seats' view
const BAC = { player: { x: -0.2, z: -0.3 }, banker: { x: 0.2, z: -0.3 } };
const DEAL_GAP = 0.24;                         // seconds between cards leaving his hand

function newCard(card, delay = 0) {
  return { card: card && !card.hidden ? card : null, dealT: -delay / DEAL_T, rollT: null, slow: 1, faceUp: false, squeeze: 0 };
}

export class House3D {
  constructor(world, table, seating) {
    this.world = world; this.table = table; this.seating = seating;
    this.group = new THREE.Group();
    world.scene.add(this.group);
    this.kind = null;            // 'baccarat' | 'blackjack' | null
    this.s = null;               // the game's snapshot
    this.meshes = new Map();
    // blackjack
    this.dealer = [];            // card states
    this.hands = new Map();      // seat -> [[card state]] (one list per hand)
    // baccarat
    this.bac = { player: [], banker: [] };
    // chips on the felt (displayed amounts ease toward what the table says)
    this.bets = new Map();       // key 'seat:zone' -> { v, target, x, z }
    this.flying = [];
    this.time = 0;
    this.onCard = null;          // (kind) for sounds: 'deal' | 'roll' | 'slap' | 'squeeze'
    this._markKey = '';
    this._buildFelt();
    this._buildShoe();
  }

  // ---------------------------------------------------------------- props
  _buildFelt() {
    const rx = TABLE.rx, rz = TABLE.rz;
    this.markCanvas = document.createElement('canvas');
    this.markCanvas.width = 1536; this.markCanvas.height = Math.round(1536 * rz / rx);
    this.markTex = new THREE.CanvasTexture(this.markCanvas);
    this.markTex.colorSpace = THREE.SRGBColorSpace;
    this.markTex.anisotropy = 8;
    const geo = new THREE.PlaneGeometry(rx * 2, rz * 2);
    geo.rotateX(-Math.PI / 2);
    this.markings = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      map: this.markTex, transparent: true, roughness: 1, depthWrite: false,
      emissive: new THREE.Color(0xffffff), emissiveMap: this.markTex, emissiveIntensity: 0.05,
    }));
    this.markings.position.y = TT + 0.0004;
    this.markings.receiveShadow = true;
    this.markings.visible = false;
    this.group.add(this.markings);
  }
  _buildShoe() {
    // a dealing shoe of dark wood with a brass lip, the next card showing its back
    const g = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0x2a1610, roughness: 0.6 });
    const brass = new THREE.MeshStandardMaterial({ color: 0x8a6a2a, roughness: 0.35, metalness: 0.8 });
    applySurface(wood, 'wood', { relief: 0.8 });
    applySurface(brass, 'brass', { relief: 0.6 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.05, 0.15), wood);
    body.position.y = 0.025; body.castShadow = true; body.receiveShadow = true;
    const lip = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.01, 0.025), brass);
    lip.position.set(0, 0.022, 0.08);
    const ramp = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.05), new THREE.MeshStandardMaterial({ map: cardTexture(null), roughness: 0.6 }));
    ramp.rotation.x = -Math.PI / 2 + 0.5; ramp.position.set(0, 0.043, 0.055);
    g.add(body, lip, ramp);
    g.position.set(SHOE.x, TT, SHOE.z);
    g.rotation.y = -0.6;
    g.visible = false;
    this.shoe = g;
    this.group.add(g);
  }

  // Paint the felt's markings for this game and this seating. Text is turned
  // to read from the chair it belongs to.
  _paintMarkings(kind, seats) {
    const C = this.markCanvas, g = C.getContext('2d');
    const W = C.width, H = C.height, rx = TABLE.rx, rz = TABLE.rz;
    const px = (x) => ((x + rx) / (2 * rx)) * W, pz = (z) => ((z + rz) / (2 * rz)) * H;
    const m = W / (2 * rx);    // pixels per metre
    g.clearRect(0, 0, W, H);
    const ink = 'rgba(214,196,150,0.62)', inkDim = 'rgba(214,196,150,0.35)', blood = 'rgba(150,30,26,0.75)';
    const text = (s, x, z, size, rot = 0, col = ink, font = 'Georgia, serif', weight = 'bold') => {
      g.save(); g.translate(px(x), pz(z)); g.rotate(rot);
      g.fillStyle = col; g.font = `${weight} ${Math.round(size * m)}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(s, 0, 0); g.restore();
    };
    // curved text along an ellipse arc around the middle, readable from the players' side
    const arcText = (s, cz, r, size, col = ink) => {
      g.save(); g.fillStyle = col; g.font = `bold ${Math.round(size * m)}px Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      const chars = [...s];
      const span = Math.min(Math.PI * 0.8, (chars.length * size * 0.62) / r);
      chars.forEach((ch, i) => {
        const a = Math.PI / 2 + span / 2 - (i + 0.5) * (span / chars.length);
        const x = Math.cos(a) * r * 1.15, z = cz + Math.sin(a) * r;
        g.save(); g.translate(px(x), pz(z)); g.rotate(a - Math.PI / 2); g.fillText(ch, 0, 0); g.restore();
      });
      g.restore();
    };
    const seatList = [];
    for (let s = 0; s < seats; s++) { const a = SLOT_ANG['S' + s]; if (a != null) seatList.push({ s, a }); }
    const rot = (f) => Math.atan2(-f.nx, f.nz);  // text upright for someone sitting at f
    if (kind === 'blackjack') {
      arcText('BLACKJACK PAYS 3 TO 2', -0.46, 0.33, 0.05, ink);
      arcText('DEALER MUST HIT 16 AND STAND ON ALL 17s', -0.46, 0.25, 0.026, inkDim);
      arcText('INSURANCE PAYS 2 TO 1', -0.46, 0.43, 0.03, blood);
      // the insurance line: a thin band across the dealer's side
      g.strokeStyle = blood; g.lineWidth = 2.5;
      g.beginPath(); g.ellipse(px(0), pz(-0.46), 0.5 * m * 1.15, 0.5 * m, 0, Math.PI * 0.12, Math.PI * 0.88); g.stroke();
      for (const { s, a } of seatList) {
        const cf = cardFrame(a), f = seatFrame(a);
        const b = this._bjBetSpot(s, 0, 1);
        // the betting circle, with a little skull above it (the house's mark)
        g.strokeStyle = ink; g.lineWidth = 3;
        g.beginPath(); g.arc(px(b.x), pz(b.z), 0.052 * m, 0, Math.PI * 2); g.stroke();
        g.lineWidth = 1.2; g.strokeStyle = inkDim;
        g.beginPath(); g.arc(px(b.x), pz(b.z), 0.044 * m, 0, Math.PI * 2); g.stroke();
        text(String(s + 1), b.x - f.nx * 0.075, b.z - f.nz * 0.075, 0.026, rot(f), inkDim);
        // the card box above it
        g.save(); g.translate(px(cf.x), pz(cf.z)); g.rotate(rot(f));
        g.strokeStyle = inkDim; g.lineWidth = 1.5; g.setLineDash([8, 6]);
        g.strokeRect(-0.075 * m, -0.075 * m, 0.15 * m, 0.13 * m);
        g.restore();
      }
    } else if (kind === 'shells') {
      arcText('FIND THE EYE · PAYS 2 TO 1', -0.66, 0.235, 0.03, ink);
      arcText('THE HAND IS QUICKER THAN THE EYE', -0.66, 0.3, 0.019, inkDim);
      for (const { s, a } of seatList) {
        const f = seatFrame(a);
        SH_ZONES.forEach((zone, i) => {
          const p = this._shSpot(s, zone);
          g.save(); g.translate(px(p.x), pz(p.z));
          g.strokeStyle = ink; g.lineWidth = 2.5;
          g.beginPath(); g.arc(0, 0, 0.034 * m, 0, Math.PI * 2); g.stroke();
          g.lineWidth = 1; g.strokeStyle = inkDim;
          g.beginPath(); g.arc(0, 0, 0.028 * m, 0, Math.PI * 2); g.stroke();
          // the numeral, upright for the chair it belongs to, just outside the circle toward it
          g.rotate(rot(f));
          g.fillStyle = ink; g.font = `bold ${Math.round(0.019 * m)}px Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillText(SH_NAME[i], 0, 0.047 * m);
          g.restore();
        });
        const mid = this._shSpot(s, 'c1');
        text(String(s + 1), mid.x + f.nx * 0.1, mid.z + f.nz * 0.1, 0.022, rot(f), inkDim);
      }
    } else if (kind === 'baccarat') {
      for (const [side, o] of Object.entries(BAC)) {
        g.save(); g.translate(px(o.x), pz(o.z));
        g.strokeStyle = side === 'player' ? 'rgba(120,150,200,0.7)' : 'rgba(190,60,50,0.75)'; g.lineWidth = 4;
        g.strokeRect(-0.17 * m, -0.1 * m, 0.34 * m, 0.2 * m);
        g.restore();
        text(side === 'player' ? 'PLAYER' : 'BANKER', o.x, o.z + 0.13, 0.04, 0, side === 'player' ? 'rgba(140,170,220,0.75)' : 'rgba(200,70,60,0.8)');
      }
      arcText('TIE PAYS 8 TO 1 · BANKER PAYS 19 TO 20', -0.3, 0.21, 0.024, inkDim);
      for (const { s, a } of seatList) {
        const f = seatFrame(a);
        for (const zone of ['player', 'banker', 'tie']) {
          const p = this._bacSpot(s, zone);
          g.save(); g.translate(px(p.x), pz(p.z)); g.rotate(rot(f));
          const col = zone === 'player' ? 'rgba(130,160,210,0.7)' : zone === 'banker' ? 'rgba(195,65,55,0.75)' : 'rgba(110,170,110,0.7)';
          g.strokeStyle = col; g.lineWidth = 2.5;
          g.beginPath(); g.ellipse(0, 0, 0.042 * m, 0.034 * m, 0, 0, Math.PI * 2); g.stroke();
          g.fillStyle = col; g.font = `bold ${Math.round(0.017 * m)}px Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillText(zone === 'player' ? 'PLAYER' : zone === 'banker' ? 'BANKER' : 'TIE', 0, 0.05 * m);
          g.restore();
        }
        const back = this._bacSpot(s, 'banker');
        text(String(s + 1), back.x + f.nx * 0.09, back.z + f.nz * 0.09, 0.024, rot(f), inkDim);
      }
    }
    // the torn felt shows through: a little wear scratched out of the ink
    g.globalCompositeOperation = 'destination-out';
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${0.3 + rnd() * 0.6})`; g.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 3, 1 + rnd() * 2); }
    g.globalCompositeOperation = 'source-over';
    this.markTex.needsUpdate = true;
  }

  // ---------------------------------------------------------------- spots
  _axes(seat) {
    const a = SLOT_ANG['S' + seat];
    if (a == null) return null;
    const cf = cardFrame(a);
    // right (as the owner sees it) and toward the owner
    return { cf, rx: cf.nz, rz: -cf.nx, tx: cf.nx, tz: cf.nz };
  }
  // blackjack: hand j of m at a seat (cards lie here)
  _bjHandSpot(seat, j, m) {
    const A = this._axes(seat);
    if (!A) return null;
    const off = (j - (m - 1) / 2) * CARD_W * 1.5;
    return { x: A.cf.x + A.rx * off - A.tx * 0.02, z: A.cf.z + A.rz * off - A.tz * 0.02, ry: A.cf.ry + Math.PI, A };
  }
  // blackjack: where a seat's playing hand lies, for the hit and stand
  // gestures: the first card's spot, the owner's right and toward-owner axes
  gestureSpot(seat) {
    if (this.kind !== 'blackjack') return null;
    const st = this.s && (this.s.seats || []).find((x) => x.seat === seat);
    const m = st ? Math.max(1, st.hands.length) : 1;
    const j = st ? Math.min(st.active || 0, m - 1) : 0;
    const h = this._bjHandSpot(seat, j, m);
    if (!h) return null;
    return { x: h.x, z: h.z, rx: h.A.rx, rz: h.A.rz, tx: h.A.tx, tz: h.A.tz };
  }
  // blackjack: the bet for hand j (in the circle, between the hand and its owner)
  _bjBetSpot(seat, j, m) {
    const h = this._bjHandSpot(seat, j, m);
    if (!h) return null;
    return { x: h.x + h.A.tx * 0.13, z: h.z + h.A.tz * 0.13 };
  }
  _bjDoubleSpot(seat, j, m) {
    const b = this._bjBetSpot(seat, j, m), A = this._axes(seat);
    return b && { x: b.x + A.rx * 0.045, z: b.z + A.rz * 0.045 };
  }
  _bjInsSpot(seat) {
    const h = this._bjHandSpot(seat, 0, 1);
    return h && { x: h.x - h.A.tx * 0.12, z: h.z - h.A.tz * 0.12 };
  }
  // baccarat: a seat's three boxes, side by side before it
  _bacSpot(seat, zone) {
    const A = this._axes(seat);
    if (!A) return null;
    const off = zone === 'player' ? -0.095 : zone === 'banker' ? 0 : 0.095;
    const back = zone === 'banker' ? 0.03 : 0;
    return { x: A.cf.x + A.rx * off + A.tx * (0.04 + back), z: A.cf.z + A.rz * off + A.tz * (0.04 + back) };
  }
  // THE SHELLS: three circles before each seat, in a row along the cups'
  // own line (I toward his right, -x), so each lines up with its cup
  _shSpot(seat, zone) {
    const A = this._axes(seat);
    if (!A) return null;
    const i = SH_ZONES.indexOf(zone);
    const cx = A.cf.x + A.tx * 0.03, cz = A.cf.z + A.tz * 0.03;
    return { x: cx + (i - 1) * 0.082, z: cz };
  }
  // where a seat points from, and the cup its money is on
  shellPointSpot(seat) {
    if (this.kind !== 'shells' || !this.shells) return null;
    const b = this.s && (this.s.bets || []).find((x) => x.seat === seat);
    if (!b || b.cup == null) return null;
    const from = this._shSpot(seat, 'c1');
    const c = this.shells.cupWorld(b.cup);
    return { x: from.x, z: from.z, cx: c.x, cz: c.z };
  }
  _zoneSpot(seat, zone) {
    if (this.kind === 'shells') return this._shSpot(seat, zone);
    if (this.kind === 'baccarat') return this._bacSpot(seat, zone);
    if (zone === 'ins') return this._bjInsSpot(seat);
    const [kind, j, m] = zone.split('.');
    if (kind === 'dbl') return this._bjDoubleSpot(seat, +j, +m);
    return this._bjBetSpot(seat, +(j || 0), +(m || 1));
  }

  // ---------------------------------------------------------------- state
  // the game in play: its felt, its shoe; and what the table says is on it
  sync(state) {
    const kind = state && state.phase !== 'lobby' && state.phase !== 'countdown' ? (state.baccarat ? 'baccarat' : state.blackjack ? 'blackjack' : state.shells ? 'shells' : null) : null;
    // in the lobby the felt shows the game that is coming
    const show = kind || (state && (state.game === 'baccarat' || state.game === 'blackjack' || state.game === 'shells') ? state.game : null);
    RACK = show === 'shells' ? RACK_SH : RACK0;
    if (show !== this.kind) { this.kind = show; this.clear(); }
    const seats = state ? state.seats : 6;
    const key = show + ':' + Object.entries(SLOT_ANG).map(([k, v]) => k + v.toFixed(1)).join(',');
    if (show && key !== this._markKey) { this._markKey = key; this._paintMarkings(show, seats); }
    this.markings.visible = !!show;
    this.shoe.visible = show === 'baccarat';
    if (show === 'shells') this.shoe.visible = false;
    this.s = kind ? state[kind] : null;
    if (!this.s) return;
    if (kind === 'blackjack') this._syncBlackjack(this.s);
    else if (kind === 'shells') { const seen = new Set(); this._betsFrom(this.s, seen); this._dropUnseen(seen, this.s); }
    else this._syncBaccarat(this.s);
  }

  _setBet(seat, zone, amount, instant = false) {
    const key = seat + ':' + zone;
    let b = this.bets.get(key);
    if (!b) { b = { seat, zone, v: instant ? amount : 0, target: amount }; this.bets.set(key, b); }
    // a stack being paid or raked is the payout's now, not the snapshot's
    if (b.keep) return b;
    b.target = amount;
    if (instant) b.v = amount;
    return b;
  }
  _betsFrom(s, seen) {
    // the bets as placed: one stack per zone
    for (const b of s.bets || []) {
      if (b.seat == null) continue;
      const zones = this.kind === 'baccarat' ? ['player', 'banker', 'tie'] : this.kind === 'shells' ? SH_ZONES : null;
      if (zones) for (const z of zones) { if (b[z] > 0 || this.bets.has(b.seat + ':' + z)) { this._setBet(b.seat, z, b[z] || 0); seen.add(b.seat + ':' + z); } }
      else if (!s.seats || !s.seats.length) { this._setBet(b.seat, 'bet.0.1', b.amount || 0); seen.add(b.seat + ':bet.0.1'); }
    }
  }

  _syncBlackjack(s) {
    const seen = new Set();
    this._betsFrom(s, seen);
    // the dealer's hand (anything we did not see dealt is simply there)
    const dc = s.dealer ? s.dealer.cards : [];
    dc.forEach((c, i) => {
      if (!this.dealer[i]) { const n = newCard(c); n.dealT = 1; n.faceUp = !c.hidden; this.dealer[i] = n; }
      else if (!c.hidden && !this.dealer[i].card) { this.dealer[i].card = c; if (this.dealer[i].rollT == null && !this.dealer[i].faceUp && this.dealer[i].dealT >= 1) this._roll(this.dealer[i], 2.2); }
    });
    if (!dc.length && this.dealer.length && !this._busy(this.dealer)) this.dealer = [];
    // every seat's hands
    for (const st of s.seats || []) {
      let hands = this.hands.get(st.seat);
      if (!hands) { hands = []; this.hands.set(st.seat, hands); }
      // a split: the second card moves across to start the new hand
      while (hands.length < st.hands.length) hands.push([]);
      const m = st.hands.length;
      st.hands.forEach((h, j) => {
        const list = hands[j];
        // a split moved a card from this hand to the next: keep what matches
        h.cards.forEach((c, i) => {
          if (!list[i] || keyOf(list[i].card) !== keyOf(c)) {
            const moved = hands.flat().find((x) => keyOf(x.card) === keyOf(c) && !list.includes(x));
            list[i] = moved || Object.assign(newCard(c), { dealT: 1 });
            list[i].faceUp = true;
          }
        });
        list.length = h.cards.length;
        const z = `bet.${j}.${m}`;
        this._setBet(st.seat, z, h.doubled ? h.bet / 2 : h.bet); seen.add(st.seat + ':' + z);
        if (h.doubled) { this._setBet(st.seat, `dbl.${j}.${m}`, h.bet / 2); seen.add(st.seat + ':dbl.' + j + '.' + m); }
        // the result lies on the felt: a busted hand's cards stay till the rake
      });
      // drop bets for a hand count that no longer applies
      for (const k of [...this.bets.keys()]) if (k.startsWith(st.seat + ':bet.') || k.startsWith(st.seat + ':dbl.')) { if (!seen.has(k) && !k.endsWith('.' + m)) this.bets.delete(k); }
      hands.length = st.hands.length;
      if (st.insurance > 0) { this._setBet(st.seat, 'ins', st.insurance); seen.add(st.seat + ':ins'); }
    }
    for (const seat of [...this.hands.keys()]) if (!(s.seats || []).some((x) => x.seat === seat) && !this._busyHands(seat)) this.hands.delete(seat);
    this._dropUnseen(seen, s);
  }

  _syncBaccarat(s) {
    const seen = new Set();
    this._betsFrom(s, seen);
    for (const side of ['player', 'banker']) {
      const src = s[side] ? s[side].cards : [];
      const list = this.bac[side];
      src.forEach((c, i) => {
        if (!list[i]) { const n = newCard(c); n.dealT = 1; n.faceUp = !c.hidden; list[i] = n; }
        else if (!c.hidden && !list[i].card) list[i].card = c;
      });
      if (!src.length && list.length && !this._busy(list)) this.bac[side] = [];
    }
    this._dropUnseen(seen, s);
  }
  _dropUnseen(seen, s) {
    // bets the table no longer shows go (unless chips are still flying for them)
    if (s.phase === 'idle' || s.betting) for (const [k, b] of this.bets) if (!seen.has(k) && !b.keep) this.bets.delete(k);
  }
  _busy(list) { return list.some((c) => c.dealT < 1 || c.rollT != null); }
  _busyHands(seat) { return (this.hands.get(seat) || []).some((l) => this._busy(l)); }

  clear() {
    this.dealer = []; this.hands.clear(); this.bac = { player: [], banker: [] };
    this.bets.clear(); this.flying = [];
  }

  // ---------------------------------------------------------------- events
  onEvent(e) {
    if (!this.kind) return;
    switch (e.type) {
      case 'house_bet': {
        // chips slide from the stack into the box (a change shows as the difference)
        const zones = this.kind === 'baccarat' ? ['player', 'banker', 'tie'] : this.kind === 'shells' ? SH_ZONES : ['bet.0.1'];
        for (const z of zones) {
          const amt = this.kind === 'baccarat' || this.kind === 'shells' ? e.bet[z] || 0 : e.bet.amount || 0;
          const b = this._setBet(e.seat, z, amt);
          const diff = amt - b.v;
          if (diff > 0) this._fly({ stack: e.seat }, { seat: e.seat, zone: z }, diff, 2.6, () => {});
        }
        break;
      }
      case 'bj_deal': {
        this.dealer = [];
        for (const k of [...this.hands.keys()]) this.hands.set(k, [[]]);
        let n = 0;
        for (const o of e.order) {
          const c = newCard(o.card, n++ * DEAL_GAP + 0.3);
          if (o.to === 'dealer') { c.faceUp = !o.card.hidden; c.dealerCard = true; this.dealer.push(c); }
          else {
            const hs = this.hands.get(o.seat) || [[]];
            this.hands.set(o.seat, hs);
            c.faceUp = true; c.airFlip = true;
            hs[0].push(c);
          }
        }
        break;
      }
      case 'bj_card': {
        const hs = this.hands.get(e.seat);
        if (!hs) break;
        while (hs.length <= e.hand) hs.push([]);
        const c = newCard(e.card, 0.05);
        c.faceUp = true; c.airFlip = true;
        hs[e.hand].push(c);
        break;
      }
      case 'bj_split': {
        const hs = this.hands.get(e.seat);
        if (!hs || !hs[e.hand]) break;
        const moved = hs[e.hand].pop();
        if (moved) { moved.slideFrom = this._handCardPos(e.seat, e.hand, hs.length, 1); moved.slideT = 0; }
        hs.splice(e.hand + 1, 0, moved ? [moved] : []);
        // the bet is matched beside the new hand
        this._fly({ stack: e.seat }, { seat: e.seat, zone: `bet.${e.hand + 1}.${hs.length}` }, e.bet, 2.4, () => {});
        break;
      }
      case 'bj_double': this._fly({ stack: e.seat }, { seat: e.seat, zone: `dbl.${e.hand}.${(this.hands.get(e.seat) || [[]]).length}` }, e.bet / 2, 2.4, () => {}); break;
      case 'bj_insurance': if (e.amount > 0) this._fly({ stack: e.seat }, { seat: e.seat, zone: 'ins' }, e.amount, 2.4, () => {}); break;
      case 'bj_insurance_lost': {
        const b = this.bets.get(e.seat + ':ins');
        if (b) { this._fly({ seat: e.seat, zone: 'ins' }, { rack: true }, b.v, 1.8, () => {}); this.bets.delete(e.seat + ':ins'); }
        break;
      }
      case 'bj_hole': {
        const c = this.dealer[1];
        if (c) { c.card = e.card; this._roll(c, 2.2); }
        break;
      }
      case 'bj_dealer_card': {
        const c = newCard(e.card, 0.05);
        c.dealerCard = true; c.faceUp = false; c.rollAfterDeal = 1.1;
        this.dealer.push(c);
        break;
      }
      case 'bac_deal': {
        this.bac = { player: [], banker: [] };
        e.order.forEach((o, n) => { const c = newCard(null, 0.3 + n * DEAL_GAP * 1.5); c.slide = true; this.bac[o.side][o.index] = c; });
        break;
      }
      case 'bac_draw': {
        const c = newCard(null, 0.1);
        c.slide = true; c.third = true;
        this.bac[e.side][e.index] = c;
        break;
      }
      case 'bac_reveal': {
        const c = this.bac[e.side][e.index];
        if (c) { c.card = e.card; this._roll(c, e.slow || 1.5, true); }
        break;
      }
      case 'house_payout': this._settle(e); break;
      case 'clear': {
        // what is left is swept away: cards to the discard, chips gone home
        this.dealer = []; this.hands.clear(); this.bac = { player: [], banker: [] };
        this.bets.clear();
        break;
      }
      default: break;
    }
  }

  // a card is turned: squeezed first (baccarat), then rolled over in place
  _roll(c, slow, squeeze = false) {
    if (c.faceUp) return;
    c.slow = Math.max(1, slow / (squeeze ? 1.35 : 1));
    c.squeezeT = squeeze ? 0 : null;
    c.squeezeLen = squeeze ? slow * 0.45 : 0;
    c.rollT = squeeze ? -c.squeezeLen : 0;
  }

  // The payout of one seat: losing chips are raked to the house, pushes
  // stay put, winnings come from the rack and land beside the bet, then the
  // lot slides back to the owner.
  _settle(e) {
    const seat = e.seat;
    if (this.kind === 'baccarat' || this.kind === 'shells') {
      for (const [zone, L] of Object.entries(e.lines || {})) this._settleZone(seat, zone, L.res, L.ret - L.bet);
    } else {
      const m = (this.hands.get(seat) || [[]]).length;
      for (const r of e.results || []) {
        const res = r.result === 'blackjack' || r.result === 'win' ? 'win' : r.result === 'push' ? 'push' : 'lose';
        this._settleZone(seat, `bet.${r.hand}.${m}`, res, r.back - r.bet, r.bet);
        if (this.bets.has(`${seat}:dbl.${r.hand}.${m}`)) this._settleZone(seat, `dbl.${r.hand}.${m}`, res, 0);
      }
      if (e.insurance) this._settleZone(seat, 'ins', e.insurance.back > 0 ? 'win' : 'lose', e.insurance.back - e.insurance.amount);
    }
  }
  _settleZone(seat, zone, res, won, staked) {
    const key = seat + ':' + zone, b = this.bets.get(key);
    const amt = b ? b.target : staked || 0;
    if (!amt && !(won > 0)) return;
    if (b) b.keep = true;
    if (res === 'lose') {
      // the dealer's hand comes for them
      this._fly({ seat, zone }, { rack: true }, amt, 1.7, () => this.bets.delete(key), 0.15);
      if (b) b.target = 0;
    } else if (res === 'win') {
      // paid from the rack beside the bet, then all of it home
      this._fly({ rack: true }, { seat, zone }, won, 1.6, () => {
        if (b) b.v = b.target = amt + won;
        this._fly({ seat, zone }, { stack: seat }, amt + won, 1.5, () => this.bets.delete(key), 0.5);
        if (b) b.target = 0;
      }, 0.1);
    } else {
      this._fly({ seat, zone }, { stack: seat }, amt, 1.6, () => this.bets.delete(key), 0.4);
      if (b) b.target = 0;
    }
  }

  // chips sliding from one place to another; `done` once the last lands
  _fly(from, to, amount, speed, done, delay = 0) {
    if (!(amount > 0)) { done && done(); return; }
    const n = chipsFor(amount);
    const group = { left: n, done };
    for (let i = 0; i < n; i++) this.flying.push({ t: -i * 0.05 - delay * speed, from, to, k: i, jx: Math.random() - 0.5, speed, group });
  }
  _spot(ref) {
    if (!ref) return RACK;
    if (ref.rack) return { x: RACK.x + (Math.random() - 0.5) * 0.001, z: RACK.z };
    if (ref.stack != null) return this.table.chipSpot(ref.stack) || RACK;
    if (ref.seat != null) return this._zoneSpot(ref.seat, ref.zone) || RACK;
    return RACK;
  }

  // ---------------------------------------------------------------- frame
  _handCardPos(seat, j, m, i) {
    const h = this._bjHandSpot(seat, j, m);
    if (!h) return null;
    // a cascade: each card a little right and further in, every index showing
    return { x: h.x + h.A.rx * i * 0.019 - h.A.tx * i * 0.028, z: h.z + h.A.rz * i * 0.019 - h.A.tz * i * 0.028, y: TT + 0.0008 + i * 0.0006, ry: h.ry };
  }
  _dealerPos(i, n) {
    const gap = CARD_W * 0.72;
    return { x: DEALER_HAND.x + (i - (Math.max(2, n) - 1) / 2) * gap, z: DEALER_HAND.z, y: TT + 0.0008 + i * 0.0006, ry: Math.PI };
  }
  _bacPos(side, i) {
    const o = BAC[side];
    if (i < 2) return { x: o.x + (i - 0.5) * CARD_W * 1.12, z: o.z, y: TT + 0.0008, ry: Math.PI };
    // the third card lies across, beside the two
    const out = side === 'player' ? -1 : 1;
    return { x: o.x + out * (CARD_W * 1.12 + CARD_H * 0.55), z: o.z, y: TT + 0.0008, ry: Math.PI + Math.PI / 2 };
  }

  _advance(c, dt) {
    const ev = [];
    if (c.dealT < 1) {
      const d0 = c.dealT;
      c.dealT = Math.min(1, c.dealT + dt / DEAL_T);
      if (d0 <= 0 && c.dealT > 0) ev.push('deal');
      if (c.dealT >= 1 && c.rollAfterDeal != null) { c.rollT = -c.rollAfterDeal; c.slow = 1.4; c.rollAfterDeal = null; }
    } else if (c.rollT != null) {
      const r0 = c.rollT;
      c.rollT += dt;
      if (c.squeezeT != null && r0 < -c.squeezeLen + 0.05 && c.rollT >= -c.squeezeLen + 0.05) ev.push('squeeze');
      if (r0 < 0 && c.rollT >= 0) ev.push('roll');
      if (c.rollT >= rollT(c.slow)) { c.rollT = null; c.faceUp = true; ev.push('slap'); }
    }
    if (c.slideT != null) { c.slideT = Math.min(1, c.slideT + dt * 2.2); if (c.slideT >= 1) { c.slideT = null; c.slideFrom = null; } }
    for (const k of ev) this.onCard && this.onCard(k, c.dealerCard || c.slide ? null : c.seat);
  }

  update(dt, t) {
    this.time = t;
    // cards and chips keep the table's own clock: on a slow machine the frame
    // step is clamped, but the server's hand does not wait for us
    const now = performance.now();
    if (this._last != null) dt = Math.max(dt, Math.min(0.35, (now - this._last) / 1000));
    this._last = now;
    if (!this.kind) { for (const [id, cm] of this.meshes) { this.group.remove(cm.group); this.meshes.delete(id); } return; }
    for (const b of this.bets.values()) b.v += (b.target - b.v) * Math.min(1, dt * 6);
    for (const f of this.flying) {
      const t0 = f.t;
      f.t += dt * f.speed;
      if (t0 < 1 && f.t >= 1 && f.group && --f.group.left === 0 && f.group.done) f.group.done();
    }
    this.flying = this.flying.filter((f) => f.t < 1);
    const from = this.table.cast.dealerHand(V());
    const seen = new Set();
    let dealing = null;
    const place = (id, c, rest, opts = {}) => {
      if (c.dealT <= 0) return;
      seen.add(id);
      const cm = this._mesh(id);
      cm.setCard(c.card);
      cm.group.visible = true; cm.group.scale.set(1, 1, 1);
      cm.pivot.rotation.set(0, 0, 0); cm.pivot.position.y = 0;
      cm.body.rotation.set(0, 0, 0); cm.body.position.set(0, 0, CARD_H / 2);
      let theta = 0, depth = 0.01;
      let r = rest;
      if (c.slideT != null && c.slideFrom) {
        const k = ease(c.slideT);
        r = { ...rest, x: c.slideFrom.x + (rest.x - c.slideFrom.x) * k, z: c.slideFrom.z + (rest.z - c.slideFrom.z) * k, y: rest.y + Math.sin(k * Math.PI) * 0.01 };
      }
      if (c.dealT < 1) {
        const d = dealShape(c.dealT);
        const lowArc = c.slide || opts.dealer ? 0.3 : 1;
        cm.group.position.set(from.x + (r.x - from.x) * d.e, from.y + (r.y - from.y) * d.e + d.arc * lowArc, from.z + (r.z - from.z) * d.e);
        cm.group.rotation.set(0, r.ry + d.spin * (c.slide || opts.dealer ? 0.15 : 1), 0);
        // a face-up card turns over in the air on its way (blackjack deals them so)
        if (c.airFlip) { cm.body.rotation.z = Math.PI * ease((c.dealT - 0.15) / 0.75); cm.body.position.y = Math.sin(cm.body.rotation.z) * CARD_W * 0.5; }
        if (!dealing || c.dealT > dealing.k) dealing = { seat: 'house', k: c.dealT, to: V(r.x, r.y, r.z) };
      } else {
        cm.group.position.set(r.x, r.y, r.z);
        cm.group.rotation.set(0, r.ry, 0);
        if (c.rollT != null) {
          if (c.rollT < 0 && c.squeezeT != null) {
            // the squeeze: a corner peeled up a little at a time, the thumb trembling
            const k = 1 + c.rollT / c.squeezeLen;  // 0..1
            theta = ease(k) * 0.95 + Math.sin(t * 19) * 0.03 * k;
            depth = 0.012 + ease(k) * 0.03;
          } else if (c.rollT >= 0) {
            const R = rollShape(c.rollT, c.slow);
            cm.body.rotation.z = R.phi;
            cm.body.position.y = Math.sin(R.phi) * CARD_W * 0.5 + 0.0015;
            cm.group.scale.set(1 + R.slap, 1, 1 + R.slap);
          }
          if (!dealing || dealing.roll) dealing = { seat: 'house', k: 0.5, to: V(r.x, r.y, r.z), roll: true };
        } else if (c.faceUp) cm.body.rotation.z = Math.PI;
      }
      cm.setGlow(opts.glow || 0);
      cm.bend(theta, depth, -1, 1);
    };
    const s = this.s || {};
    if (this.kind === 'blackjack') {
      const n = this.dealer.length;
      this.dealer.forEach((c, i) => { this._advance(c, dt); place('d:' + i, c, this._dealerPos(i, n), { dealer: true, glow: s.dealer && s.dealer.blackjack && c.faceUp ? 0.4 + Math.sin(t * 5) * 0.15 : 0 }); });
      for (const [seat, hands] of this.hands) {
        const m = hands.length;
        const st = (s.seats || []).find((x) => x.seat === seat);
        hands.forEach((list, j) => {
          const h = st && st.hands[j];
          const lit = h && (h.status === 'blackjack' || h.result === 'blackjack') ? 0.45 + Math.sin(t * 5) * 0.15
            : h && h.status === 'bust' ? -0.15
              : st && !st.done && st.active === j && s.phase === 'playing' && m > 1 ? 0.18 : 0;
          list.forEach((c, i) => {
            c.seat = seat;
            this._advance(c, dt);
            const p = this._handCardPos(seat, j, m, i);
            if (p) place(`h:${seat}:${j}:${i}`, c, p, { glow: lit });
          });
        });
      }
    } else {
      for (const side of ['player', 'banker']) {
        const won = s.result && s.result.winner === side && s.phase !== 'betting';
        this.bac[side].forEach((c, i) => {
          if (!c) return;
          this._advance(c, dt);
          place(`b:${side}:${i}`, c, this._bacPos(side, i), { glow: won && c.faceUp ? 0.4 + Math.sin(t * 5) * 0.15 : s.result && s.result.winner !== 'tie' && c.faceUp ? -0.1 : 0 });
        });
      }
    }
    for (const [id, cm] of this.meshes) if (!seen.has(id)) { this.group.remove(cm.group); this.meshes.delete(id); }
    if (dealing && !this.table.dealing) this.table.dealing = dealing;
    this.group.updateMatrixWorld(true);
  }
  _mesh(id) {
    let cm = this.meshes.get(id);
    if (!cm) { cm = new CardMesh(); this.meshes.set(id, cm); this.group.add(cm.group); }
    return cm;
  }

  // Table3D asks for the house game's chips each frame: the rack, the bets,
  // and whatever is sliding. Returns the next free chip index.
  chips(n, T) {
    if (!this.kind) return n;
    // the house's rack: columns of every colour, always full
    for (let c = 0; c < 8; c++) {
      const x = RACK.x + (c - 3.5) * 0.043, col = [1, 0, 3, 2][c % 4];
      for (let i = 0; i < 9 && n < T.maxChips; i++) T._chip(n++, x + Math.sin(c * 3 + i) * 0.001, TT + 0.004 + i * 0.0036, RACK.z + Math.cos(c + i) * 0.001, col, 0, i * 0.6 + c);
    }
    for (const b of this.bets.values()) {
      if (b.v < 1) continue;
      const p = this._zoneSpot(b.seat, b.zone);
      if (!p) continue;
      const A = this._axes(b.seat);
      n = T._stack(n, p.x, p.z, b.v, b.seat * 7 + b.zone.length, A ? A.rx : 1, A ? A.rz : 0);
    }
    for (const f of this.flying) {
      if (f.t < 0 || n >= T.maxChips) continue;
      const a = this._spot(f.from), b = this._spot(f.to);
      const e = ease(f.t);
      const x = a.x + (b.x - a.x) * e + f.jx * 0.04 * Math.sin(e * Math.PI);
      const z = a.z + (b.z - a.z) * e;
      const y = TT + Math.abs(Math.sin(e * Math.PI * 3)) * 0.006 * (1 - e) + (f.from.rack || f.to.rack ? Math.sin(e * Math.PI) * 0.02 : 0);
      T._chip(n++, x, y, z, f.k % 4, Math.sin(e * 20) * 0.1, e * 6);
    }
    return n;
  }
}
