// Gore: what a revolver does to a head at a card table.
//   BloodFX     the room-level mess: droplets flying on real arcs (they
//               stamp a stain where they land, on the felt, the rail or the
//               floor), the red mist at the wound, bone and brain thrown
//               clear, the big wet splatter on the felt, the pool spreading
//               under the chair. Everything stays until the night is over.
//   woundHead   the victim's own model: the skull caved in and torn open
//               where the bullet left, a black hole where it went in, the
//               face and collar running red, the shirt soaking. It changes
//               that one model's copy of the mesh, and restore() puts the
//               original back when the night is over.
// Every material here is created (and drawn once, too small to see) before
// the first shot, so the moment itself never stalls on a shader compile.
import * as THREE from '../vendor/three/three.module.js';
import { syncOver } from './materials.js';
import { TABLE, tableSurfaceY } from './layout3d.js';
import { B } from './anatomy.js';
import { noise3, fbm3 } from './sculpt.js';

const TT = TABLE.top;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lin = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; }; // three converts hex to linear

// blood on red felt reads as dark and wet: near-black red with a gloss
const FELT_BLOOD = 0x2a0204, FLOOR_BLOOD = 0x3a0306, DROP = 0x3a0006;
const MAX_DROPS = 520, MAX_DECALS = 340;

// ---------------------------------------------------------------- textures
// deterministic little random for the splat art
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) ^ Math.imul(s ^ (s >>> 13), 3266489917)) >>> 0) / 4294967296; }

function splatCanvas(kind, seed) {
  const S = 128, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const r = rng(seed);
  g.fillStyle = '#fff';
  const blob = (x, y, rad, lobes = 9, rough = 0.28) => {
    g.beginPath();
    const n = 28, ph = r() * 6;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const k = 1 + rough * (Math.sin(a * lobes + ph) * 0.5 + (r() - 0.5) * 0.6);
      const px = x + Math.cos(a) * rad * k, py = y + Math.sin(a) * rad * k;
      if (i) g.lineTo(px, py); else g.moveTo(px, py);
    }
    g.fill();
  };
  if (kind === 'drop') {
    blob(64, 64, 26 + r() * 6, 7, 0.22);
    for (let i = 0; i < 7; i++) { const a = r() * 6.28, d = 34 + r() * 22; blob(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 2 + r() * 5, 5, 0.3); }
  } else if (kind === 'spatter') {
    // a heavy core thrown toward +x: streaks and a fan of drops ahead of it
    blob(42, 64, 22, 11, 0.32);
    for (let i = 0; i < 10; i++) {
      const a = (r() - 0.5) * 1.3, len = 22 + r() * 50, w = 1.5 + r() * 3.5;
      g.save(); g.translate(48, 64); g.rotate(a);
      g.beginPath(); g.moveTo(0, -w); g.lineTo(len, -w * 0.3); g.lineTo(len + w, 0); g.lineTo(len, w * 0.3); g.lineTo(0, w); g.fill();
      g.beginPath(); g.arc(len + w, 0, w * 0.9, 0, 7); g.fill();
      g.restore();
    }
    for (let i = 0; i < 40; i++) {
      const a = (r() - 0.5) * 1.6, d = 26 + r() * 64;
      blob(48 + Math.cos(a) * d, 64 + Math.sin(a) * d, 0.8 + r() * 3.2, 5, 0.25);
    }
  } else { // pool: one smooth, spreading shape
    blob(64, 64, 44, 5, 0.16);
    for (let i = 0; i < 5; i++) { const a = r() * 6.28; blob(64 + Math.cos(a) * 34, 64 + Math.sin(a) * 34, 14 + r() * 8, 4, 0.2); }
  }
  // soften the edge a touch (no hard aliasing at the pixel scale)
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ---------------------------------------------------------------- the mess
export class BloodFX {
  constructor(world) {
    this.world = world;
    this.group = new THREE.Group();
    world.scene.add(this.group);
    // droplets: one instanced draw, stretched along their flight
    this.dropMat = new THREE.MeshStandardMaterial({ color: DROP, roughness: 0.3, metalness: 0 });
    this.drops = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 7, 5), this.dropMat, MAX_DROPS);
    this.drops.frustumCulled = false;
    this.drops.count = 1;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = V(); this._p = V(); this._d = V();
    this.drops.setMatrixAt(0, this._m.makeScale(0, 0, 0)); // drawn from the start: compiled before it matters
    this.group.add(this.drops);
    this.p = [];
    // stains
    this.decalGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.tex = { drop: [1, 2, 3].map((s) => splatCanvas('drop', s * 77)), spatter: [1, 2, 3].map((s) => splatCanvas('spatter', s * 131)), pool: [splatCanvas('pool', 991)] };
    this.mats = new Map();
    for (const [kind, list] of Object.entries(this.tex)) list.forEach((tx, i) => {
      for (const surf of ['felt', 'floor']) {
        const m = new THREE.MeshStandardMaterial({
          map: tx, color: surf === 'felt' ? FELT_BLOOD : FLOOR_BLOOD, transparent: true, alphaTest: 0.35,
          roughness: 0.12, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
        });
        this.mats.set(`${kind}${i}${surf}`, m);
        // a speck nobody can see, so the program exists before the first shot
        const pilot = new THREE.Mesh(this.decalGeo, m);
        pilot.position.set(0, -0.5, 0); pilot.scale.setScalar(1e-4); pilot.frustumCulled = false;
        this.group.add(pilot);
      }
    });
    this.decals = [];
    this.pools = [];
    // mist at the wound
    const mc = document.createElement('canvas'); mc.width = mc.height = 64;
    const mg = mc.getContext('2d'), gr = mg.createRadialGradient(32, 32, 2, 32, 32, 31);
    gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    mg.fillStyle = gr; mg.fillRect(0, 0, 64, 64);
    this.mistTex = new THREE.CanvasTexture(mc);
    this.mist = [];
    for (let i = 0; i < 10; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.mistTex, color: 0x4a0306, transparent: true, opacity: 0, depthWrite: false }));
      s.scale.setScalar(1e-4); s.frustumCulled = false;
      this.group.add(s);
      this.mist.push({ s, age: 9, life: 1 });
    }
    // bone and brain thrown clear: small lumps that fly, land and stay
    this.boneMat = new THREE.MeshStandardMaterial({ color: 0xd8c8a8, roughness: 0.55 });
    this.brainMat = new THREE.MeshStandardMaterial({ color: 0x9a5a5c, roughness: 0.22 });
    this.gristleMat = new THREE.MeshStandardMaterial({ color: 0x5a0a0e, roughness: 0.15 });
    this.chunkGeos = [0, 1, 2].map((i) => lumpGeo(i * 13 + 5));
    this.shardGeos = [0, 1, 2].map((i) => shardGeo(i * 7 + 3));
    for (const [geo, mat] of [[this.chunkGeos[0], this.brainMat], [this.shardGeos[0], this.boneMat], [this.chunkGeos[1], this.gristleMat]]) {
      const pilot = new THREE.Mesh(geo, mat); pilot.position.set(0, -0.5, 0); pilot.scale.setScalar(1e-4); pilot.frustumCulled = false; this.group.add(pilot);
    }
    this.chunks = [];
  }

  // ---------------------------------------------------------------- emit
  // The shot lands: entry E (toward the gun), exit X, bullet direction u
  // (unit, world), the table centre for the blowback to fall toward.
  // style: how the gun was put to them (0 level, 1 down from above, 2 from
  // the side, 3 up from under the jaw); with the seed, no two alike.
  // amount (0..1]: a whole head (1), or a wound it lives through (THE CHAMBER)
  burst(E, X, u, seed = 1, style = 0, much = 1) {
    const r = rng(seed * 9301 + 7);
    const rnd = (a, b) => a + (b - a) * r();
    // this one's own character: how wide the cone, how much there is, how far
    // the blowback is thrown and which way it veers
    const cone = rnd(0.3, 0.55), amount = rnd(0.8, 1.25) * much, force = rnd(0.85, 1.2) * (0.6 + 0.4 * much);
    const veer = rnd(-0.55, 0.55);
    const rotY = (v, a) => V(v.x * Math.cos(a) + v.z * Math.sin(a), v.y, -v.x * Math.sin(a) + v.z * Math.cos(a));
    // the big spray out of the exit: a tight, fast cone along the bullet
    const nExit = Math.round(190 * amount * (style === 3 ? 1.2 : 1));
    for (let i = 0; i < nExit; i++) {
      const d = jitter(u, cone * Math.pow(r(), 0.8), r).multiplyScalar(rnd(2.2, 6.5) * force);
      d.y += rnd(-0.4, 1.2) + (style === 3 ? rnd(0.5, 1.5) : 0);
      this._drop(X, d, rnd(0.0025, 0.0075));
    }
    // blowback out of the entry, back toward the gun and down onto the felt
    const back = u.clone().negate();
    const toFelt = rotY(V(-X.x, 0, -X.z).normalize(), veer);
    const bb = back.clone().multiplyScalar(0.55).add(toFelt.multiplyScalar(0.9)).add(V(0, -0.15, 0)).normalize();
    const nBack = Math.round(230 * amount * (style === 1 ? 1.25 : 1));
    for (let i = 0; i < nBack; i++) {
      const d = jitter(bb, 0.55 * Math.pow(r(), 0.7), r).multiplyScalar(rnd(1.0, 3.6) * force);
      d.y += rnd(0.2, 1.4);
      this._drop(E, d, rnd(0.002, 0.0065));
    }
    // a heavy gout that falls short, straight down the front of them
    for (let i = 0; i < Math.round(40 * amount); i++) {
      const d = V(rnd(-0.3, 0.3), rnd(0.2, 1.0), rnd(-0.3, 0.3)).addScaledVector(bb, rnd(0.6, 1.6));
      this._drop(E, d, rnd(0.004, 0.009));
    }
    // red mist that hangs and thins
    for (let i = 0; i < this.mist.length; i++) {
      const m = this.mist[i];
      const src = i < 6 ? X : E;
      const dir = i < 6 ? u : bb;
      m.age = 0; m.life = rnd(0.7, 1.6);
      m.p = src.clone(); m.v = dir.clone().multiplyScalar(rnd(0.3, 1.6)).add(V(rnd(-0.2, 0.2), rnd(-0.1, 0.25), rnd(-0.2, 0.2)));
      m.size = rnd(0.12, 0.32) * (i < 6 ? 1.2 : 0.8);
    }
    // what the bullet carried out: shards of skull, brain, gristle
    const nChunks = much < 1 ? Math.floor(r() * 3) : 8 + Math.floor(r() * 6);
    for (let i = 0; i < nChunks; i++) {
      const kind = much < 1 ? 2 - (i % 2) : i % 3;
      const mesh = new THREE.Mesh(kind === 1 ? this.shardGeos[i % 3] : this.chunkGeos[i % 3], kind === 0 ? this.brainMat : kind === 1 ? this.boneMat : this.gristleMat);
      const size = kind === 1 ? rnd(0.008, 0.016) : rnd(0.009, 0.02);
      mesh.scale.setScalar(size);
      mesh.castShadow = true;
      mesh.position.copy(X);
      this.group.add(mesh);
      const v = jitter(u, 0.5, r).multiplyScalar(rnd(1.6, 4.2)); v.y += rnd(0.2, 1.6);
      this.chunks.push({ mesh, v, w: V(rnd(-14, 14), rnd(-14, 14), rnd(-14, 14)), size, rest: false });
    }
    // the instant of impact: what it leaves on the felt in front of them, laid
    // now (the drops then land on and around it). Its shape follows the shot.
    const ang = Math.atan2(-bb.z, bb.x);
    const stamp = (k, lat, kind, size, da = 0) => {
      const side = V(-bb.z, 0, bb.x).normalize();
      const l = this._landing(E, bb.clone().multiplyScalar(2.2 * k * force).addScaledVector(side, lat).add(V(0, 0.7, 0)));
      if (l) this._stamp(l.p, kind, size * (0.45 + 0.55 * much), ang + da + rnd(-0.35, 0.35), l.surf, true);
    };
    if (style === 0) {
      // straight on: one great fan, gouts short of it and past it
      stamp(1, 0, 'spatter', rnd(0.5, 0.64));
      for (let i = 0, n = 2 + Math.floor(r() * 3); i < n; i++) stamp(rnd(0.45, 1.8), rnd(-0.3, 0.3), r() < 0.5 ? 'drop' : 'spatter', rnd(0.14, 0.28));
    } else if (style === 1) {
      // from above: most of it straight down in front of them, a heavy
      // splash close in and a long tongue running out across the cloth
      stamp(0.55, 0, 'spatter', rnd(0.48, 0.6));
      stamp(0.4, rnd(-0.1, 0.1), 'drop', rnd(0.24, 0.32));
      for (let i = 0, n = 3 + Math.floor(r() * 3); i < n; i++) stamp(0.75 + i * rnd(0.22, 0.32), rnd(-0.08, 0.08), 'drop', rnd(0.08, 0.16) * (1 - i * 0.12));
    } else if (style === 2) {
      // from the side: the blowback crosses in a long curved sweep
      const dir = r() < 0.5 ? -1 : 1;
      for (let i = 0; i < 6; i++) {
        const k = 0.5 + i * 0.22;
        stamp(k, dir * Math.sin(i / 5 * Math.PI * 0.8) * 0.45, i % 2 ? 'drop' : 'spatter', rnd(0.22, 0.36) * (1 - i * 0.08), dir * (i - 2.5) * 0.35);
      }
    } else {
      // from under the jaw: thrown high, it rains back down over a wide spread
      stamp(rnd(0.6, 0.9), 0, 'spatter', rnd(0.34, 0.44));
      for (let i = 0, n = 7 + Math.floor(r() * 4); i < n; i++) stamp(rnd(0.3, 1.9), rnd(-0.6, 0.6), r() < 0.6 ? 'drop' : 'spatter', rnd(0.1, 0.22));
    }
  }

  // where something thrown from p with velocity v first comes down
  _landing(p, v) {
    const q = p.clone(), w = v.clone();
    for (let i = 0; i < 200; i++) {
      w.y -= 9.8 * 0.01; q.addScaledVector(w, 0.01);
      const sy = tableSurfaceY(q.x, q.z);
      if (sy !== -Infinity && q.y <= sy) return { p: V(q.x, sy, q.z), surf: sy > TT + 0.01 ? 'rail' : 'felt' };
      if (q.y <= 0) return { p: V(q.x, 0, q.z), surf: 'floor' };
    }
    return null;
  }

  _drop(p, v, size) {
    if (this.p.length >= MAX_DROPS - 1) this.p.shift();
    this.p.push({ p: p.clone(), v, size, age: 0 });
  }

  // a stain on a surface; `big` ones are laid directly, not by a drop
  _stamp(p, kind, size, rot, surf, big = false) {
    const list = this.tex[kind];
    const i = Math.floor(Math.random() * list.length);
    const mat = this.mats.get(`${kind}${i}${surf === 'floor' ? 'floor' : 'felt'}`);
    const m = new THREE.Mesh(this.decalGeo, mat);
    m.position.set(p.x, p.y + (surf === 'floor' ? 0.0015 : surf === 'rail' ? 0.0025 : 0.0006), p.z);
    m.rotation.y = rot;
    m.scale.set(size, 1, size * (kind === 'spatter' ? 0.7 : 1));
    m.renderOrder = big ? 1 : 2;
    m.receiveShadow = true;
    this.group.add(m);
    this.decals.push(m);
    if (this.decals.length > MAX_DECALS) { const old = this.decals.splice(this.decals.findIndex((d) => !d.userData.keep), 1)[0]; if (old) this.group.remove(old); }
    if (big) m.userData.keep = true;
    return m;
  }

  // a pool that spreads on the floor under a chair over the next while
  pool(p, max = 0.55, seconds = 14) {
    const m = this._stamp(p, 'pool', 0.02, Math.random() * 6, 'floor', true);
    this.pools.push({ m, max, k: 0, rate: 1 / seconds });
  }

  // a corpse found already dead (joined late, reloaded): its stains, laid at once
  staticStains(E, u, seed = 1) {
    const r = rng(seed * 31 + 3);
    const a = (r() - 0.5) * 1.1;
    const tf = V(-E.x, 0, -E.z).normalize();
    const toFelt = V(tf.x * Math.cos(a) + tf.z * Math.sin(a), 0, -tf.x * Math.sin(a) + tf.z * Math.cos(a));
    const bb = u.clone().negate().multiplyScalar(0.55).add(toFelt.multiplyScalar(0.9)).normalize();
    const land = this._landing(E, bb.clone().multiplyScalar(1.6 + r() * 1.2).add(V(0, 0.7, 0)));
    if (land) this._stamp(land.p, 'spatter', 0.3 + r() * 0.2, Math.atan2(-bb.z, bb.x) + (r() - 0.5) * 0.8, land.surf, true);
    for (let i = 0; i < 70; i++) {
      const v = jitter(bb, 0.55, r).multiplyScalar(1.2 + r() * 2.4); v.y += 0.2 + r() * 1.2;
      const l = this._landing(E, v);
      if (l) this._stamp(l.p, 'drop', 0.012 + r() * 0.03, r() * 6, l.surf);
    }
  }

  clear() {
    for (const d of this.decals) this.group.remove(d);
    for (const c of this.chunks) this.group.remove(c.mesh);
    this.decals = []; this.chunks = []; this.pools = []; this.p = [];
    for (const m of this.mist) { m.age = 9; m.s.material.opacity = 0; m.s.scale.setScalar(1e-4); }
  }

  // ---------------------------------------------------------------- frame
  update(dt) {
    const step = Math.min(dt, 0.05);
    const keep = [];
    for (const d of this.p) {
      d.age += step;
      // substeps: fast drops must not tunnel through the felt
      const n = Math.max(1, Math.ceil(d.v.length() * step / 0.03));
      let hit = null;
      for (let i = 0; i < n && !hit; i++) {
        const h = step / n;
        d.v.y -= 9.8 * h;
        d.v.multiplyScalar(1 - 0.35 * h);
        d.p.addScaledVector(d.v, h);
        const sy = tableSurfaceY(d.p.x, d.p.z);
        if (sy !== -Infinity && d.p.y <= sy) hit = { y: sy, surf: sy > TT + 0.01 ? 'rail' : 'felt' };
        else if (d.p.y <= 0) hit = { y: 0, surf: 'floor' };
      }
      if (hit) {
        // a drop lands: the harder and bigger, the wider (and stretched along its path)
        const sp = Math.hypot(d.v.x, d.v.z);
        const size = d.size * (3.2 + Math.min(4, sp * 1.1)) * (0.8 + Math.random() * 0.5);
        this._stamp(V(d.p.x, hit.y, d.p.z), sp > 1.6 && size > 0.02 ? 'spatter' : 'drop', size, Math.atan2(-d.v.z, d.v.x), hit.surf);
      } else if (d.age < 3) keep.push(d);
    }
    this.p = keep;
    // draw the drops in flight, stretched along their velocity
    const M = this.drops;
    let n = 0;
    for (const d of this.p) {
      const sp = d.v.length();
      this._d.copy(d.v).normalize();
      this._q.setFromUnitVectors(V(0, 1, 0), this._d);
      const r = d.size * 0.42;
      this._s.set(r, r * (1 + Math.min(2.6, sp * 0.45)), r);
      M.setMatrixAt(n++, this._m.compose(d.p, this._q, this._s));
    }
    if (!n) M.setMatrixAt(n++, this._m.makeScale(0, 0, 0));
    M.count = n;
    M.instanceMatrix.needsUpdate = true;
    // mist
    for (const m of this.mist) {
      if (m.age >= m.life) { if (m.s.material.opacity) { m.s.material.opacity = 0; m.s.scale.setScalar(1e-4); } continue; }
      m.age += dt;
      const k = m.age / m.life;
      m.v.multiplyScalar(1 - dt * 3.5); m.v.y -= dt * 0.12;
      m.p.addScaledVector(m.v, dt);
      m.s.position.copy(m.p);
      m.s.scale.setScalar(m.size * (0.35 + Math.sqrt(k) * 1.1));
      m.s.material.opacity = 0.75 * (1 - k) * Math.min(1, m.age * 30);
    }
    // chunks
    for (const c of this.chunks) {
      if (c.rest) continue;
      c.v.y -= 9.8 * step; c.v.multiplyScalar(1 - 0.2 * step);
      c.mesh.position.addScaledVector(c.v, step);
      c.mesh.rotation.x += c.w.x * step; c.mesh.rotation.y += c.w.y * step; c.mesh.rotation.z += c.w.z * step;
      const sy = tableSurfaceY(c.mesh.position.x, c.mesh.position.z);
      const ground = sy !== -Infinity ? sy : 0;
      if (c.mesh.position.y - c.size * 0.6 <= ground) {
        c.mesh.position.y = ground + c.size * 0.45;
        if (Math.abs(c.v.y) > 0.8) { c.v.y *= -0.25; c.v.x *= 0.4; c.v.z *= 0.4; c.w.multiplyScalar(0.5); if (Math.random() < 0.7) this._stamp(c.mesh.position.clone().setY(ground), 'drop', c.size * 2.6, Math.random() * 6, sy !== -Infinity ? 'felt' : 'floor'); }
        else { c.rest = true; c.mesh.rotation.x = Math.round(c.mesh.rotation.x / Math.PI) * Math.PI * 0.5 + 0.2; }
      }
    }
    // pools spread, slower as they grow
    for (const pl of this.pools) {
      if (pl.k >= 1) continue;
      pl.k = Math.min(1, pl.k + dt * pl.rate * (1.2 - pl.k));
      const s = 0.04 + pl.max * Math.sqrt(pl.k);
      pl.m.scale.set(s, 1, s * 0.85);
    }
  }
}

// a direction scattered around `d` by up to `spread` radians
function jitter(d, spread, r) {
  const a = r() * Math.PI * 2, b = spread * Math.sqrt(r());
  const t1 = Math.abs(d.y) < 0.9 ? V(0, 1, 0).cross(d).normalize() : V(1, 0, 0).cross(d).normalize();
  const t2 = d.clone().cross(t1).normalize();
  return d.clone().multiplyScalar(Math.cos(b)).addScaledVector(t1, Math.sin(b) * Math.cos(a)).addScaledVector(t2, Math.sin(b) * Math.sin(a)).normalize();
}

// a soft wet lump (brain, gristle), unit size
function lumpGeo(seed) {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 0.75 + noise3(x * 2.2 + seed, y * 2.2, z * 2.2, seed) * 0.55 + Math.sin(x * 7 + y * 5 + seed) * 0.06;
    p.setXYZ(i, x * k, y * k * 0.8, z * k);
  }
  g.computeVertexNormals();
  return g;
}
// a flat, jagged fragment of skull, unit size
function shardGeo(seed) {
  const g = new THREE.IcosahedronGeometry(1, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 0.6 + noise3(x * 3 + seed, y * 3, z * 3, seed) * 0.8;
    p.setXYZ(i, x * k * 1.2, y * k * 0.3, z * k);
  }
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- the head
// Bones whose skin is the head (the skull, the jaw, the eyes and lids, a hat).
const HEAD_BONES = new Set([B.head, B.jaw, B.eyeL, B.eyeR, B.lidL, B.lidR, B.lidLoL, B.lidLoR, B.hat]);
const NECK_BONES = new Set([B.neck, B.chest, B.clavL, B.clavR, B.spine]);

const C_HOLE = lin('#0c0000'), C_DARK = lin('#2c0003'), C_WET = lin('#62000a'), C_RED = lin('#8a0610');
const C_BRAIN = lin('#a8787a'), C_BRAIN2 = lin('#7a4a50'), C_BONE = lin('#d6c6a8'), C_SOOT = lin('#1a1412');

// Open the wound on a model: u is the bullet's direction in the model's own
// (bind) space. Returns a handle that paint(t) grows the bleeding with and
// restore() undoes.
export function woundHead(model, u, seed = 1) {
  const geo = model.mesh.geometry;
  const orig = {};
  for (const k of ['position', 'normal', 'color', 'aMat', 'aOver']) { if (!geo.attributes[k]) continue; orig[k] = geo.attributes[k]; geo.setAttribute(k, orig[k].clone()); }
  const P = geo.attributes.position.array, N = geo.attributes.normal.array, Cc = geo.attributes.color.array, M = geo.attributes.aMat.array;
  const O = { P: orig.position.array, N: orig.normal.array, C: orig.color.array, M: orig.aMat.array };
  const si = geo.attributes.skinIndex.array, sw = geo.attributes.skinWeight.array;
  const n = P.length / 3;
  const J = model.built.J, eyeC = model.built.eyeC;
  const C = V(J.headC[0], J.headC[1] + 0.01, J.headC[2] - 0.005);
  u = u.clone().normalize();
  // which skin belongs to what
  const part = new Uint8Array(n); // 0 none, 1 head, 2 neck/shoulders/chest
  for (let i = 0; i < n; i++) {
    let h = 0, b = 0;
    for (let k = 0; k < 4; k++) { const w = sw[i * 4 + k], bi = si[i * 4 + k]; if (HEAD_BONES.has(bi)) h += w; else if (NECK_BONES.has(bi)) b += w; }
    part[i] = h > 0.55 ? 1 : b > 0.4 ? 2 : 0;
  }
  // where the line of the shot meets the skin, going in and coming out
  let eI = -1, xI = -1, eA = 0, xA = 0;
  const _p = V();
  for (let i = 0; i < n; i++) {
    if (part[i] !== 1) continue;
    _p.set(O.P[i * 3], O.P[i * 3 + 1], O.P[i * 3 + 2]).sub(C);
    const along = _p.dot(u);
    const perp = _p.addScaledVector(u, -along).length();
    if (perp < 0.016 && along < eA) { eA = along; eI = i; }
    if (perp < 0.022 && along > xA) { xA = along; xI = i; }
  }
  const at = (i, fb) => (i >= 0 ? V(O.P[i * 3], O.P[i * 3 + 1], O.P[i * 3 + 2]) : fb);
  const E = at(eI, C.clone().addScaledVector(u, -0.1));
  const X = at(xI, C.clone().addScaledVector(u, 0.11));
  const nE = (eI >= 0 ? V(O.N[eI * 3], O.N[eI * 3 + 1], O.N[eI * 3 + 2]) : u.clone().negate()).normalize();
  const nX = (xI >= 0 ? V(O.N[xI * 3], O.N[xI * 3 + 1], O.N[xI * 3 + 2]) : u.clone()).normalize();
  const RX = 0.048, RE = 0.011;
  const r = rng(seed * 7 + 1);
  const sd = seed * 3.1;
  const set = (arr, i, c) => { arr[i * 3] = c[0]; arr[i * 3 + 1] = c[1]; arr[i * 3 + 2] = c[2]; };
  const mixTo = (arr, i, c, k) => { for (let j = 0; j < 3; j++) arr[i * 3 + j] += (c[j] - arr[i * 3 + j]) * k; };
  const wet = (i, k = 1) => { M[i * 3] += (0.1 - M[i * 3]) * k; M[i * 3 + 1] *= 1 - k; M[i * 3 + 2] *= 1 - k * 0.8; };
  const q = V(), d = V();
  // ---- the shape: caved in and torn open at the back, punched in at the front, swollen
  for (let i = 0; i < n; i++) {
    if (part[i] !== 1) continue;
    q.set(O.P[i * 3], O.P[i * 3 + 1], O.P[i * 3 + 2]);
    const nx = O.N[i * 3], ny = O.N[i * 3 + 1], nz = O.N[i * 3 + 2];
    const dX = q.distanceTo(X), dE = q.distanceTo(E);
    const n1 = noise3(q.x * 90 + sd, q.y * 90, q.z * 90), n2 = noise3(q.x * 170, q.y * 170 + sd, q.z * 170);
    // the exit: the skull blown outward and the middle of it gone
    const rr = RX * (0.8 + 0.45 * fbm3(q.x * 40 + sd, q.y * 40, q.z * 40, 2));
    if (dX < rr * 1.7) {
      const k = 1 - smooth(0, rr, dX);                         // 1 in the middle of the hole
      const rim = Math.exp(-(((dX - rr * 0.95) / (rr * 0.28)) ** 2)); // the torn edge
      d.copy(q).sub(C).normalize();
      // in: down into the cavity
      q.addScaledVector(d, -0.055 * k * (0.65 + 0.6 * n1));
      // out: petals of scalp and bone peeled back along the rim
      q.addScaledVector(d.copy(q).sub(X).normalize(), 0.014 * rim * (0.4 + n2));
      q.x += nx * 0.016 * rim * (n1 - 0.25); q.y += ny * 0.016 * rim * (n1 - 0.25); q.z += nz * 0.016 * rim * (n1 - 0.25);
      if (k > 0.2) {
        const b = fbm3(q.x * 120 + sd, q.y * 120, q.z * 120, 4);
        set(Cc, i, b > 0.58 ? C_BRAIN : b > 0.5 ? C_BRAIN2 : k > 0.75 ? C_DARK : C_WET);
        if (n2 > 0.8) set(Cc, i, C_BONE);
      } else if (rim > 0.35 && n2 > 0.55) set(Cc, i, C_BONE);
      else mixTo(Cc, i, C_RED, Math.max(rim, 0.6));
      wet(i);
    } else if (dX < rr * 3) {
      // matted, soaked hair and skin around it
      mixTo(Cc, i, n1 > 0.45 ? C_WET : C_DARK, (1 - smooth(rr * 1.7, rr * 3, dX)) * 0.9);
      wet(i, 0.8);
    }
    // the entry: a neat black hole, a ring of torn skin, powder burn
    if (dE < RE * 4.2) {
      const k = 1 - smooth(0, RE, dE);
      q.x -= nE.x * 0.012 * k; q.y -= nE.y * 0.012 * k; q.z -= nE.z * 0.012 * k;
      if (dE < RE) set(Cc, i, C_HOLE);
      else if (dE < RE * 1.9) set(Cc, i, n2 > 0.4 ? C_DARK : C_WET);
      else if (n2 > 0.66) mixTo(Cc, i, C_SOOT, 0.85);
      if (dE < RE * 1.9) wet(i);
    }
    // the whole skull no longer the shape it was: lumpy and swollen behind the shot
    const along = q.clone().sub(C).dot(u);
    const sw2 = smooth(-0.02, 0.09, along) * (0.4 + 0.9 * n1) * 0.009;
    q.x += nx * sw2; q.y += ny * sw2; q.z += nz * sw2;
    P[i * 3] = q.x; P[i * 3 + 1] = q.y; P[i * 3 + 2] = q.z;
  }
  geo.computeVertexNormals();
  geo.attributes.position.needsUpdate = true;
  // the base colours after the wounds, before any running blood
  const base = new Float32Array(Cc), baseM = new Float32Array(M);
  // ---- the running blood: streams from each hole, down the skin under gravity
  const tE = V(0, 1, 0).cross(nE).normalize();
  if (tE.lengthSq() < 0.5) tE.set(1, 0, 0);
  const tX = V(0, 1, 0).cross(nX).normalize();
  if (tX.lengthSq() < 0.5) tX.set(1, 0, 0);
  const streams = [];
  const S = (src, nrm, tan, off, len, w, from = 0) => streams.push({ src, nrm, tan, off, len, w, from, wig: r() * 6 });
  for (const off of [-0.017, -0.006, 0.004, 0.014]) S(E, nE, tE, off + (r() - 0.5) * 0.004, 0.14 + r() * 0.12, 0.0035 + r() * 0.0025, r() * 0.4);
  for (const off of [-0.03, -0.012, 0.0, 0.016, 0.033]) S(X, nX, tX, off, 0.22 + r() * 0.2, 0.006 + r() * 0.004, r() * 0.3);
  // tears of blood from both eyes, and from the nose
  for (const s of ['L', 'R']) { const e = V(...eyeC[s]).add(V(0, -0.012, 0.004)); S(e, V(0, 0, 1), V(1, 0, 0), (r() - 0.5) * 0.004, 0.06 + r() * 0.05, 0.0022, 0.6 + r() * 0.5); }
  S(V(C.x, C.y - 0.038, C.z + 0.105), V(0, 0, 1), V(1, 0, 0), 0.006, 0.07, 0.0028, 0.3);
  S(V(C.x, C.y - 0.038, C.z + 0.105), V(0, 0, 1), V(1, 0, 0), -0.006, 0.06, 0.0026, 0.5);
  const handle = {
    E, X, nE, nX,
    lastPaint: -1,
    paint(t) {
      if (t - this.lastPaint < 0.12 && t < 8) return;
      this.lastPaint = t;
      Cc.set(base); M.set(baseM);
      const grow = (s) => clamp((t - s.from) / 3.2, 0, 1);
      for (let i = 0; i < n; i++) {
        if (!part[i]) continue;
        const px = P[i * 3], py = P[i * 3 + 1], pz = P[i * 3 + 2];
        const nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2];
        let hit = 0;
        for (const s of streams) {
          const dy = s.src.y - py;
          if (dy < -0.004) continue;
          const L = s.len * Math.pow(grow(s), 0.7);
          if (dy > L) continue;
          if (nx * s.nrm.x + ny * s.nrm.y + nz * s.nrm.z < 0.3) continue;
          const lat = (px - s.src.x) * s.tan.x + (pz - s.src.z) * s.tan.z - s.off - Math.sin(dy * 55 + s.wig) * 0.004;
          // wider as it runs and pools, a bead at the leading end
          const w = s.w * (1 + dy / Math.max(0.02, s.len) * 0.6) * (dy > L - 0.006 ? 1.5 : 1);
          if (Math.abs(lat) < w) hit = Math.max(hit, 1 - Math.abs(lat) / w * 0.5);
          // and onto the clothes: fanned out wider once it reaches the collar
          if (part[i] === 2 && dy > 0.12 && Math.abs(lat) < w * 2.5) hit = Math.max(hit, 0.7);
        }
        // the shirt front soaks through from the chin down
        if (part[i] === 2 && nz > 0.45 && pz > 0.03 && t > 1.6) {
          // from the collar down, in a blotchy, spreading stain
          const soak = clamp((t - 1.6) / 8, 0, 1);
          const f = fbm3(px * 18 + sd, py * 18, pz * 18, 3);
          // a ragged oval hanging from the collar, soft at its edge
          const top = 1.05;
          const d = Math.hypot(px / (0.035 + soak * 0.09), (top - py) / (0.03 + soak * 0.22)) + (f - 0.5) * 0.9;
          if (py < top + 0.01) hit = Math.max(hit, 0.85 * (1 - smooth(0.55, 1.0, d)));
        }
        if (hit > 0) { mixTo(Cc, i, hit > 0.75 ? C_WET : C_RED, Math.min(1, hit * 1.1)); wet(i, hit); }
      }
      geo.attributes.color.needsUpdate = true;
      geo.attributes.aMat.needsUpdate = true;
      syncOver(geo, orig.color.array);
    },
    restore() {
      for (const k of Object.keys(orig)) geo.setAttribute(k, orig[k]);
      for (const o of this.extras) o.parent && o.parent.remove(o);
    },
    extras: [],
  };
  handle.paint(0);
  return handle;
}

// Shards of skull and a spill of brain at the exit, on the head bone, so they
// move with the head. `fx` supplies the shared materials and shapes.
export function decorateWound(model, handle, fx, seed = 1) {
  const head = model.bones[B.head];
  const hb = model.bind.head;
  const r = rng(seed * 13 + 5);
  const X = handle.X, nX = handle.nX;
  const t1 = V(0, 1, 0).cross(nX).normalize(); if (t1.lengthSq() < 0.5) t1.set(1, 0, 0);
  const t2 = nX.clone().cross(t1).normalize();
  const add = (mesh, p) => { mesh.position.set(p.x - hb[0], p.y - hb[1], p.z - hb[2]); head.add(mesh); handle.extras.push(mesh); mesh.castShadow = true; };
  // skull fragments standing up out of the torn rim, pointing outward
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + r() * 0.5;
    const rad = 0.04 + r() * 0.012;
    const p = X.clone().addScaledVector(t1, Math.cos(a) * rad).addScaledVector(t2, Math.sin(a) * rad).addScaledVector(nX, -0.004 + r() * 0.006);
    const m = new THREE.Mesh(fx.shardGeos[i % 3], fx.boneMat);
    m.scale.set(0.012 + r() * 0.008, 0.012, 0.009 + r() * 0.007);
    m.lookAt(p.clone().add(nX).add(t1.clone().multiplyScalar(Math.cos(a))).add(t2.clone().multiplyScalar(Math.sin(a))));
    m.rotateX(Math.PI / 2 * (0.6 + r() * 0.4));
    add(m, p);
  }
  // brain bulging out through the hole, and a strand of it hanging
  for (let i = 0; i < 4; i++) {
    const p = X.clone().addScaledVector(nX, -0.012 + r() * 0.008).addScaledVector(t1, (r() - 0.5) * 0.04).addScaledVector(t2, (r() - 0.5) * 0.035);
    const m = new THREE.Mesh(fx.chunkGeos[i % 3], i === 3 ? fx.gristleMat : fx.brainMat);
    m.scale.setScalar(0.013 + r() * 0.009);
    m.rotation.set(r() * 6, r() * 6, r() * 6);
    add(m, p);
  }
  const hang = new THREE.Mesh(fx.chunkGeos[2], fx.brainMat);
  hang.scale.set(0.009, 0.026, 0.009);
  add(hang, X.clone().addScaledVector(nX, 0.004).add(V(0, -0.035, 0)));
}
