// The vault's rules: keep $5,000 on you, the case holds $100,000, whole bills.
import assert from 'node:assert/strict';
import { VAULT, deposit, withdraw, maxDeposit, maxWithdraw, cleanVault } from '../shared/vault.js';

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log('✓ ' + name); } catch (e) { fail++; console.log('✗ ' + name + '\n   ' + (e.stack || e).toString().split('\n').slice(0, 3).join('\n   ')); }
}

await test('the limits are $5,000 on you and $100,000 in the case', () => {
  assert.equal(VAULT.MIN_ON_PERSON, 5000);
  assert.equal(VAULT.MAX, 100000);
});

await test('a deposit never takes you under $5,000', () => {
  assert.deepEqual(deposit(8000, 0, 3000), { ok: true, money: 5000, vault: 3000 });
  assert.match(deposit(8000, 0, 3100).error, /keep \$5,000/);
  assert.equal(maxDeposit(8000, 0), 3000);
  // the $1,000 you get back after dying can never be banked
  assert.equal(maxDeposit(1000, 0), 0);
  assert.match(deposit(1000, 0, 100).error, /keep \$5,000/);
  assert.equal(maxDeposit(5000, 0), 0);
  assert.equal(maxDeposit(4999, 50000), 0);
});

await test('the case holds $100,000 at most', () => {
  assert.equal(maxDeposit(1e6, 95000), 5000);
  assert.deepEqual(deposit(1e6, 95000, 5000), { ok: true, money: 995000, vault: 100000 });
  assert.match(deposit(1e6, 95000, 5100).error, /only holds \$100,000/);
  assert.match(deposit(1e6, 100000, 100).error, /full/);
  assert.equal(maxDeposit(1e6, 100000), 0);
  assert.equal(cleanVault(250000), 100000);
});

await test('money moves in whole $100 bills', () => {
  assert.match(deposit(9000, 0, 150).error, /Whole bills/);
  assert.match(withdraw(0, 500, 50).error, /Whole bills/);
  assert.equal(maxDeposit(5990, 0), 900); // $990 over the floor: nine bills
  assert.equal(cleanVault(1234), 1200);
  assert.match(deposit(9000, 0, 0).error, /Put something in/);
  assert.match(deposit(9000, 0, -500).error, /Put something in/);
});

await test('you can take out anything in the case, even if you are broke', () => {
  assert.deepEqual(withdraw(1000, 20000, 20000), { ok: true, money: 21000, vault: 0 });
  assert.deepEqual(withdraw(0, 300, 100), { ok: true, money: 100, vault: 200 });
  assert.match(withdraw(1000, 300, 400).error, /not that much/);
  assert.match(withdraw(1000, 0, 100).error, /empty/);
  assert.equal(maxWithdraw(4200), 4200);
});

await test('deposit then withdraw gives back exactly what went in', () => {
  const d = deposit(12345, 600, 7300);
  assert.ok(d.ok);
  const w = withdraw(d.money, d.vault, 7300);
  assert.deepEqual(w, { ok: true, money: 12345, vault: 600 });
});

console.log(`\n${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
