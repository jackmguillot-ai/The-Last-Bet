// The Dealer's voice: every pool is wide enough not to repeat, every template
// field a line uses is one its caller passes, every gesture is one the
// client can perform, and the picker does not repeat itself.
// Run: node tests/dealerLines.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TableEngine } from '../shared/tableEngine.js';
import { createRng } from '../shared/rng.js';
import { LINES, fillTemplate } from '../shared/dealerLines.js';

const results = [];
async function test(name, fn) {
  try { await fn(); results.push(['ok', name]); } catch (err) { results.push(['fail', name, err]); }
}
const engine = () => new TableEngine({ rng: createRng(7), now: () => 0, schedule: () => 0, cancel: () => {}, onEvent: () => {}, autoStart: false });

// the fields each key's callers hand to _say (from the engine and the games)
const src = ['tableEngine.js', 'games/holdemTable.js', 'games/houseNight.js', 'games/baccaratTable.js', 'games/blackjackTable.js', 'games/chamberTable.js', 'games/shellsTable.js']
  .filter((f) => fs.existsSync(new URL('../shared/' + f, import.meta.url)))
  .map((f) => fs.readFileSync(new URL('../shared/' + f, import.meta.url), 'utf8')).join('\n');

await test('the pools are wide: the everyday keys have many lines each', () => {
  const total = Object.values(LINES).flat().length;
  assert.ok(total >= 600, 'only ' + total + ' lines');
  for (const k of ['waiting', 'action', 'deal', 'round', 'outcome', 'elimination', 'chClick', 'chHit', 'chBids', 'handStart', 'nextHand', 'chAimOther'])
    assert.ok(LINES[k].length >= 6, k + ' has ' + LINES[k].length);
});

await test('every template field in a line is one its caller passes', () => {
  for (const [k, pool] of Object.entries(LINES)) {
    if (['intro', 'introChamber'].includes(k)) continue;   // filled by the intro itself
    const calls = [...src.matchAll(new RegExp("_say(?:Wait|IfQuiet)?\\('" + k + "', \\{([^}]*)\\}", 'g'))].map((m) => m[1]);
    if (!calls.length) continue;
    const passed = new Set(calls.flatMap((c) => [...c.matchAll(/(\w+)(?=\s*[:,]|\s*$)/g)].map((m) => m[1])));
    for (const l of pool) for (const m of l.text.matchAll(/\{(\w+)\}/g)) assert.ok(passed.has(m[1]), `${k}: {${m[1]}} not passed in "${l.text}"`);
  }
});

await test('every gesture is one the dealer can perform', () => {
  const view = fs.readFileSync(new URL('../client/room/dealerView.js', import.meta.url), 'utf8');
  const known = new Set([...view.matchAll(/case '(\w+)'/g)].map((m) => m[1]).concat(['idle']));
  for (const [k, pool] of Object.entries(LINES)) for (const l of pool) assert.ok(known.has(l.gesture), `${k}: unknown gesture ${l.gesture}`);
});

await test('no line is said twice in a row, and a pool is mostly worked through before any repeats', () => {
  const e = engine();
  for (const k of ['waiting', 'action', 'chClick', 'elimination', 'deal']) {
    const n = LINES[k].length, said = [];
    for (let i = 0; i < n * 3; i++) said.push(e._pickLine(k, { name: 'Ana', shooter: 'Bo', amount: '$5' }).text);
    for (let i = 1; i < said.length; i++) assert.notEqual(said[i], said[i - 1], k + ' repeated');
    // within any window of 70% of the pool, no repeats
    const w = Math.ceil(n * 0.7);
    for (let i = 0; i + w <= said.length; i++) assert.equal(new Set(said.slice(i, i + w)).size, w, k + ' repeated inside ' + w);
  }
});

await test('the same sentence is not reused across keys within the last few lines', () => {
  const e = engine();
  const said = [];
  for (let i = 0; i < 60; i++) for (const k of ['deal', 'dealHoldem', 'bjDeal', 'bacDeal']) said.push(e._pickLine(k, {}).text);
  for (let i = 1; i < said.length; i++) assert.ok(!said.slice(Math.max(0, i - 3), i).includes(said[i]), 'reused: ' + said[i]);
});

await test('templates fill cleanly', () => {
  assert.equal(fillTemplate('{name}. {amount}.', { name: 'Ana', amount: '$5' }), 'Ana. $5.');
});

for (const [s, n, err] of results) console.log(`${s === 'ok' ? '✓' : '✗'} ${n}${err ? '\n   ' + (err.stack || err).toString().split('\n').slice(0, 4).join('\n   ') : ''}`);
const failed = results.filter((r) => r[0] !== 'ok').length;
console.log(`\n${results.length - failed}/${results.length} passed`);
if (failed) process.exit(1);
