// The sounds: every recipe renders every take, finite, audible, not clipped,
// quick enough to render on the main thread, and every sound the game asks
// for exists. (They are heard in the browser; here we check they are sane.)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { SoundBank } from '../client/audio/bank.js';
import { REVOLVER } from '../client/audio/sfx/revolver.js';
import { TABLE_SFX } from '../client/audio/sfx/table.js';
import { BODY } from '../client/audio/sfx/body.js';
import { RIG } from '../client/audio/sfx/rig.js';
import { AMBIENCE } from '../client/audio/sfx/ambience.js';
import { MUSIC } from '../client/audio/sfx/music.js';
import { roomIR } from '../client/audio/room.js';
import { throeSounds } from '../client/world/throes.js';

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log('✓ ' + name); } catch (e) { fail++; console.log('✗ ' + name + '\n   ' + (e.stack || e).toString().split('\n').slice(0, 3).join('\n   ')); }
}

const bank = new SoundBank(null, 48000).add(REVOLVER).add(TABLE_SFX).add(BODY).add(RIG).add(AMBIENCE).add(MUSIC);
const names = Object.keys(bank.recipes);
const stats = {};

await test('every take of every sound renders finite, audible and under full scale', () => {
  for (const n of names) {
    const R = bank.recipes[n];
    let worst = 0;
    for (let v = 0; v < bank.vars(n); v++) {
      const t0 = performance.now();
      const out = bank.render(n, v);
      worst = Math.max(worst, performance.now() - t0);
      assert.equal(out.length, R.ch || 1, n + ': channels');
      for (const d of out) {
        let pk = 0, bad = 0, e = 0;
        for (let i = 0; i < d.length; i++) { const x = d[i]; if (!Number.isFinite(x)) bad++; pk = Math.max(pk, Math.abs(x)); e += x * x; }
        assert.equal(bad, 0, `${n}#${v}: non-finite samples`);
        assert.ok(pk > 0.05 && pk <= 1, `${n}#${v}: peak ${pk}`);
        assert.ok(Math.sqrt(e / d.length) > 0.002, `${n}#${v}: silent`);
        // the end is faded (no click when a take stops), unless it loops
        assert.ok(Math.abs(d[d.length - 1]) < 0.02 || R.loop || /rain|hum|drone|glass|static|lastBet/.test(n), `${n}#${v}: ends in a click`);
      }
    }
    stats[n] = worst;
  }
});

await test('no take takes long to render (they render on the main thread)', () => {
  // the first renders include the JIT warming up; generous, and reported
  const slow = Object.entries(stats).filter(([, ms]) => ms > 400);
  assert.deepEqual(slow, []);
  const tot = Object.values(stats).reduce((a, b) => a + b, 0);
  console.log(`   (worst take per sound: ${tot.toFixed(0)} ms summed; slowest ${Object.entries(stats).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n, ms]) => n + ' ' + ms.toFixed(0)).join(', ')})`);
});

await test('loops join without a step', () => {
  for (const n of ['rain', 'hum', 'drone', 'glass', 'static', 'lastBet']) {
    for (const d of bank.render(n, 0)) {
      const a = d[d.length - 1], b = d[0], c = d[1] - d[0];
      assert.ok(Math.abs(b - a) < 0.15 + Math.abs(c) * 3, `${n}: loop seam ${a} -> ${b}`);
    }
  }
});

await test('the same take renders the same every time (seeded)', () => {
  const a = new SoundBank(null, 48000).add(REVOLVER).render('shot', 2)[0];
  const b = new SoundBank(null, 48000).add(REVOLVER).render('shot', 2)[0];
  assert.equal(a.length, b.length);
  for (let i = 0; i < a.length; i += 97) assert.equal(a[i], b[i]);
});

await test('the room impulse has unit energy, no direct sound, and a tail that decays', () => {
  const [L, R] = roomIR(48000, { len: 1.5 });
  let e = 0; for (const x of L) e += x * x; // (each ear)
  assert.ok(Math.abs(e - 1) < 0.05, 'energy ' + e);
  const seg = (d, a, b) => { let s = 0; for (let i = Math.round(a * 48000); i < Math.round(b * 48000); i++) s += d[i] * d[i]; return s; };
  assert.ok(seg(L, 0, 0.001) < 1e-6, 'nothing before the first reflection');
  assert.ok(seg(L, 0.1, 0.3) > seg(L, 0.8, 1.0) * 30, 'the tail decays');
});

await test('every sound the engine and the chamber play exists', () => {
  const src = readFileSync(new URL('../client/audio/audio.js', import.meta.url), 'utf8') + readFileSync(new URL('../client/audio/chamberSfx.js', import.meta.url), 'utf8');
  const used = new Set();
  for (const m of src.matchAll(/(?:play|_p|mus)\('([A-Za-z]+)'/g)) used.add(m[1]);
  for (const m of src.matchAll(/(?:play|_p)\((?:[a-z]+ \? )'([A-Za-z]+)' : '([A-Za-z]+)'/g)) { used.add(m[1]); used.add(m[2]); }
  for (const m of src.matchAll(/(?:play|_p)\((?:[a-z]+ \? )'([A-Za-z]+)' : '([A-Za-z]+)'/g)) { used.add(m[1]); used.add(m[2]); }
  assert.ok(used.size > 60, 'found ' + used.size);
  const missing = [...used].filter((n) => !bank.has(n));
  assert.deepEqual(missing, [], missing.join(", "));
});

await test('the chamber maps every kind Chamber3D and the throes send', () => {
  const sfx = readFileSync(new URL('../client/audio/chamberSfx.js', import.meta.url), 'utf8');
  const kinds = new Set();
  for (const f of ['../client/world/chamber3d.js', '../client/world/chamberRig.js']) {
    const s = readFileSync(new URL(f, import.meta.url), 'utf8');
    for (const m of s.matchAll(/sound\((?:[^'()]*\? )?'([A-Za-z]+)'(?: : '([A-Za-z]+)')?/g)) { kinds.add(m[1]); if (m[2]) kinds.add(m[2]); }
  }
  for (const seed of [1, 2, 3]) for (const soft of [false, true]) for (const [, k] of throeSounds(seed, soft)) kinds.add(k);
  assert.ok(kinds.size > 20, 'found ' + kinds.size);
  const missing = [...kinds].filter((k) => !sfx.includes(`case '${k}'`));
  assert.deepEqual(missing, [], missing.join(", "));
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
