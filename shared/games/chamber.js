// THE CHAMBER: the pure rules. No timers, no I/O, nothing random that is not
// handed in. ChamberNight (chamberTable.js) runs the night around them.
//
// A revolver with six chambers, some of them live. Every pull of the trigger
// is auctioned: sealed bids, highest takes the gun, lowest is exposed, every
// bid feeds the pot. The holder aims at someone else (pays nothing on an
// empty round; the killing shot takes the victim's table money) or at
// themselves (an empty round pays a share of the pot that grows with the odds
// against them). Three lives each. Bribes go to the house, not the pot.
//
// Only what you bring to the table can be lost: what you carry and kept back
// is yours whatever happens. Before every reload the dealer opens THE DOOR:
// anyone may cash out and leave the night alive with their table money. A
// night is three cylinders at most; the last is THE LAST BET (the second,
// when only two are left). Whoever is still breathing at the end shares the pot by lives
// left; a lone survivor takes all of it.

export const CHAMBER = Object.freeze({
  CHAMBERS: 6,
  LIVES: 3,
  ALLOWANCE: 2000,          // lent by the house, per player, per night
  BRING_STEP: 500,          // your own money, on top, in these steps...
  BRING_MAX: 25000,         // ...up to this
  BID_STEP: 50,
  BID_MS: 12000,            // sealed bids
  AIM_MS: 8000,             // the winner's aim
  COMMIT_MS: 2600,          // once the holder commits, what is left of the aim window
  SHARE: 0.9,               // self-survive pays floor(SHARE x p x pot)
  CYLINDERS: 3,             // loadings in a night, at most; the last is THE LAST BET
  DOOR_MS: 10000,           // THE DOOR: before a reload, anyone may cash out
  BRIBE_RISE: 1.5,          // each purchase raises that bribe's price 50%
});

// How the scenes are timed: the authority waits these, the clients animate
// to them (so every screen sees the same thing at the same moment).
export const CHAMBER_T = Object.freeze({
  LAY_MS: 2800,             // six rounds stood on the felt, one by one
  LOAD_EACH_MS: 720,        // a round thumbed into a chamber, click
  SPIN_MS: 1700,            // the cylinder spun
  SNAP_MS: 700,             // flicked shut
  SET_MS: 1100,             // laid on the turntable
  RESPIN_MS: 2600,          // a bribe: swung out, spun again, snapped shut
  REVEAL_MS: 2200,          // the cups lift together
  CUT_MS: 3400,             // the dealer cuts the cards for a tie
  TURN_MS: 1500,            // the turntable brings the gun round
  LIFT_MS: 1300,            // the holder lifts it
  COCK_MS: 900,             // the hammer drawn back
  HUSH_MS: 1300,            // the silence before the trigger
  CLICK_MS: 1900,           // a dry click and the breath out
  HIT_MS: 2400,             // the shot, the head going back, the slump
  REVIVE_MS: 10800,         // the rig comes down, the current goes through, the dead get up
  PUT_MS: 1300,             // the gun laid back on the turntable
  POCKET_MS: 2800,          // swung out, a round palmed into the vest, shut
  VETO_MS: 1500,            // the barrel pushed aside, the turntable swings
  SECOND_MS: 1200,          // the hammer thumbed back again
  FINAL_MS: 5200,           // THE LAST BET: the lights go down
  CASCADE_MS: 3200,         // the pot slides to the survivor
  CASHOUT_MS: 2200,         // a player takes their money off the table and sits back
  BOUNTY_MS: 1600,          // the dead player's money slides to whoever shot them
});

// ------------------------------------------------------------------ bribes
export const BRIBES = Object.freeze({
  peek:    { id: 'peek',    name: 'PEEK',           price: 300, window: 'bid', blurb: 'See the next chamber. You alone.' },
  whisper: { id: 'whisper', name: 'WHISPER',        price: 250, window: 'bid', blurb: 'Hear one player\'s bid as it stands.' },
  respin:  { id: 'respin',  name: 'RESPIN',         price: 350, window: 'aim', blurb: 'The cylinder is spun again.' },
  pocket:  { id: 'pocket',  name: 'POCKET',         price: 500, window: 'aim', blurb: 'One round removed. Nobody learns which.' },
  veto:    { id: 'veto',    name: 'VETO',           price: 600, window: 'aim', who: 'others', blurb: 'The gun turns to the exposed.' },
  second:  { id: 'second',  name: 'SECOND CHAMBER', price: 700, window: 'aim', who: 'holder', blurb: 'The trigger is pulled twice.' },
});
export const BRIBE_IDS = Object.keys(BRIBES);
// the order they take effect at the shot
export const RESOLVE_ORDER = ['pocket', 'respin', 'veto', 'second'];

// price after `bought` purchases tonight, to the nearest $10
export function bribePrice(id, bought = 0) {
  const b = BRIBES[id];
  if (!b) return null;
  return Math.round((b.price * Math.pow(CHAMBER.BRIBE_RISE, Math.max(0, bought | 0))) / 10) * 10;
}

// May this bribe be bought now, by this player? (phase: 'bid' | 'aim';
// isHolder: they hold the gun this pull). Returns null or a reason.
export function bribeRefusal(id, { phase, isHolder, price, chips, held = 0 }) {
  const b = BRIBES[id];
  if (!b) return 'The house does not sell that.';
  if (phase !== b.window) return b.window === 'bid' ? `${b.name} is sold during the bidding.` : `${b.name} is sold before the shot.`;
  if (b.who === 'holder' && !isHolder) return `${b.name} is for whoever holds the gun.`;
  if (b.who === 'others' && isHolder) return 'You hold the gun. Aim it somewhere else.';
  if (price > chips - held) return 'You cannot afford that.';
  return null;
}

// ------------------------------------------------------------------ money
// Allowance first, then your own money. acct: { allow, own } (mutated).
export function spend(acct, cost) {
  cost = Math.max(0, Math.floor(cost));
  if (cost > acct.allow + acct.own) return false;
  const fromAllow = Math.min(acct.allow, cost);
  acct.allow -= fromAllow;
  acct.own -= cost - fromAllow;
  return true;
}
export const chipsOf = (acct) => acct.allow + acct.own;

// A bring-in is your own money, on top of the allowance: $500 steps, up to
// $25,000, never more than you carry. Returns the clean amount or an error.
export function cleanBringIn(amount, carried) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n < 0) return { error: 'That is not money.' };
  if (n % CHAMBER.BRING_STEP !== 0) return { error: `Bring it in $${CHAMBER.BRING_STEP} at a time.` };
  if (n > CHAMBER.BRING_MAX) return { error: `The house takes no more than $${CHAMBER.BRING_MAX.toLocaleString('en-US')}.` };
  if (n > carried) return { error: 'You do not carry that much.' };
  return { amount: n };
}
// what someone may bring in at most, given what they carry
export const maxBringIn = (carried) => Math.max(0, Math.min(CHAMBER.BRING_MAX, Math.floor(carried / CHAMBER.BRING_STEP) * CHAMBER.BRING_STEP));

// What the survivor walks out with: what they carried and did not bring in,
// plus their own money left at the table (bring-in left + winnings). The
// allowance goes back to the house.
export function survivorBank(stake, bring, own) {
  return Math.max(0, Math.floor((stake || 0) - (bring || 0) + (own || 0)));
}
// What anyone leaves the night with, dead, cashed out or still breathing:
// the pocket (what they carried and kept back, never at risk) plus their own
// money still on the table (none, for the dead), never less than the floor
// everyone is left with (TABLE.STARTING_BALANCE).
export function leaveWith(stake, bring, own, floor = 0) {
  return Math.max(floor, survivorBank(stake, bring, own));
}

// The end of the night with more than one still breathing: the pot is shared
// by lives left (a life is a share), each share down to $10; what rounding
// leaves goes to whoever has the most lives (the first such, in seat order).
// alive: [{ id, lives }]. Returns [{ id, amount }].
export function splitPot(pot, alive) {
  const lives = alive.reduce((n, a) => n + Math.max(0, a.lives | 0), 0);
  if (!(pot > 0) || !alive.length) return alive.map((a) => ({ id: a.id, amount: 0 }));
  const out = alive.map((a) => ({ id: a.id, amount: lives > 0 ? Math.floor((pot * Math.max(0, a.lives | 0)) / lives / 10) * 10 : Math.floor(pot / alive.length / 10) * 10 }));
  const rest = Math.floor(pot) - out.reduce((n, x) => n + x.amount, 0);
  let best = 0;
  alive.forEach((a, i) => { if ((a.lives | 0) > (alive[best].lives | 0)) best = i; });
  out[best].amount += rest;
  return out;
}

// Is this loading THE LAST BET? The third (CYLINDERS-th), or the second
// once only two are left breathing (a night always has more than one).
export const isFinalLoading = (loadingNo, alive) => loadingNo >= CHAMBER.CYLINDERS || (alive <= 2 && loadingNo >= 2);

// ------------------------------------------------------------------ bids
export function bidRefusal(amount, chips) {
  const n = Number(amount);
  if (!Number.isFinite(n) || !Number.isInteger(n)) return 'Bid in whole dollars.';
  if (n < 0) return 'A bid cannot be negative.';
  if (n % CHAMBER.BID_STEP !== 0) return `Bids go in $${CHAMBER.BID_STEP} steps.`;
  if (n > chips) return 'You do not have that much.';
  return null;
}

// A deck to cut from. Cards are compared by rank, then suit, so no two cuts
// are ever equal.
const SUITS = ['c', 'd', 'h', 's'];
export function cutValue(c) { return c.rank * 4 + SUITS.indexOf(c.suit); }
function freshDeck() {
  const d = [];
  for (const s of SUITS) for (let r = 2; r <= 14; r++) d.push({ rank: r, suit: s });
  return d;
}
// cut one card each for these ids (shuffle: fn(array) -> shuffled array)
export function cutCards(ids, shuffle) {
  const deck = shuffle(freshDeck());
  return ids.map((id, i) => ({ id, card: deck[i] }));
}

// Settle the auction. bids: [{ id, amount, seat }], every living player.
// Returns { holder, exposed, holderCut, exposedCut } (cuts are the card cuts
// made for ties: [{ id, card }] or null).
export function settleAuction(bids, shuffle) {
  if (!bids.length) return { holder: null, exposed: null, holderCut: null, exposedCut: null };
  const max = Math.max(...bids.map((b) => b.amount));
  let top = bids.filter((b) => b.amount === max).map((b) => b.id);
  let holderCut = null;
  if (top.length > 1) {
    holderCut = cutCards(top, shuffle);
    top = [holderCut.slice().sort((a, b) => cutValue(b.card) - cutValue(a.card))[0].id];
  }
  const holder = top[0];
  const rest = bids.filter((b) => b.id !== holder);
  if (!rest.length) return { holder, exposed: null, holderCut, exposedCut: null };
  const min = Math.min(...rest.map((b) => b.amount));
  let low = rest.filter((b) => b.amount === min).map((b) => b.id);
  let exposedCut = null;
  if (low.length > 1) {
    exposedCut = cutCards(low, shuffle);
    low = [exposedCut.slice().sort((a, b) => cutValue(a.card) - cutValue(b.card))[0].id];
  }
  return { holder, exposed: low[0], holderCut, exposedCut };
}

// ------------------------------------------------------------------ the cylinder
// How many live rounds a loading carries: two to start, three after, one
// more now and then; never fewer than one or more than four. (A night is
// three loadings: every live round in a cylinder is fired before the next,
// so this is how much killing a night holds.) r: a number in [0, 1).
export function liveFor(loadingNo, r) {
  const base = Math.min(3, 1 + Math.max(1, loadingNo));
  return Math.max(1, Math.min(4, base + (r < 0.35 ? 1 : 0)));
}
// six chambers, `live` of them live, in an order only the authority knows
export function loadCylinder(live, shuffle) {
  const c = [];
  for (let i = 0; i < CHAMBER.CHAMBERS; i++) c.push(i < live);
  return shuffle(c);
}
export const liveLeft = (cyl) => cyl.filter(Boolean).length;
// Reload when the cylinder is empty or nothing in it can kill.
export const needsReload = (cyl) => !cyl || cyl.length === 0 || liveLeft(cyl) === 0;

// ------------------------------------------------------------------ odds and the pot
// The odds everyone can work out: live ÷ (live + empty) among the rounds not
// yet fired. (A POCKETed round is removed at random, so it does not change
// them: what is left is the same mix on average.)
export function publicOdds(live, empty) {
  const n = live + empty;
  return n > 0 ? live / n : 0;
}
// Shooting yourself and living through it pays floor(0.9 x p x pot), rounded
// down to $10.
export function selfPayout(pot, p) {
  if (!(p > 0) || !(pot > 0)) return 0;
  return Math.floor((CHAMBER.SHARE * p * pot) / 10 + 1e-9) * 10;
}
export const sharePct = (p) => Math.round(CHAMBER.SHARE * p * 100);

// "2 in 5"
export function oddsText(live, empty) {
  return `${live} in ${live + empty}`;
}
