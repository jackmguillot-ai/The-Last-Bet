// The vault: money put away in a briefcase, out of the game's reach.
//
// Rules:
//  - you must always carry at least VAULT.MIN_ON_PERSON on you, so a
//    deposit can never take you under it (this stops anyone dying on
//    purpose, banking the $1,000 they get back and dying again);
//  - the case holds at most VAULT.MAX;
//  - money moves in whole bills (VAULT.BILL), so what is in the case is
//    always a stack of real bills;
//  - you can take out anything that is in it, any time you are at the menu.
// Plain maths, no DOM: the client and the tests share it.
export const VAULT = Object.freeze({
  MIN_ON_PERSON: 5000,
  MAX: 100000,
  BILL: 100,
});

const whole = (n) => Math.floor(Math.max(0, Number(n) || 0) / VAULT.BILL) * VAULT.BILL;

// a stored amount, cleaned: whole bills, never above the case's capacity
export function cleanVault(v) {
  return Math.min(VAULT.MAX, whole(v));
}

// the most you may put away now
export function maxDeposit(money, vault) {
  return whole(Math.min((Number(money) || 0) - VAULT.MIN_ON_PERSON, VAULT.MAX - cleanVault(vault)));
}

// the most you may take out now
export function maxWithdraw(vault) {
  return cleanVault(vault);
}

// check a deposit: { ok, money, vault } with the new figures, or { error }
export function deposit(money, vault, amount) {
  const m = Math.floor(Number(money) || 0), v = cleanVault(vault);
  const a = Math.floor(Number(amount) || 0);
  if (!(a > 0)) return { error: 'Put something in first.' };
  if (a % VAULT.BILL) return { error: `Whole bills only: multiples of $${VAULT.BILL}.` };
  if (v + a > VAULT.MAX) return { error: v >= VAULT.MAX ? 'The case is full.' : `The case only holds $${VAULT.MAX.toLocaleString('en-US')}.` };
  if (m - a < VAULT.MIN_ON_PERSON) return { error: `You must keep $${VAULT.MIN_ON_PERSON.toLocaleString('en-US')} on you.` };
  return { ok: true, money: m - a, vault: v + a };
}

// check a withdrawal: { ok, money, vault }, or { error }
export function withdraw(money, vault, amount) {
  const m = Math.floor(Number(money) || 0), v = cleanVault(vault);
  const a = Math.floor(Number(amount) || 0);
  if (!(a > 0)) return { error: 'Take something out first.' };
  if (a % VAULT.BILL) return { error: `Whole bills only: multiples of $${VAULT.BILL}.` };
  if (a > v) return { error: v ? 'There is not that much in the case.' : 'The case is empty.' };
  return { ok: true, money: m + a, vault: v - a };
}
