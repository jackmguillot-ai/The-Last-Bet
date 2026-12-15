// Room3D: the game's view of the bar. Owns the cast, the things on the
// felt, your hands, the smoke and the table clutter; moves the camera
// between the splash, the menu, your chair and the security cameras; and
// gives the 2D UI its anchors (seat heads and nameplates projected from 3D).
import * as THREE from '../vendor/three/three.module.js';
import { Builder } from './builder.js';
import { Cast } from './cast.js';
import { Table3D } from './table3d.js';
import { House3D } from './house3d.js';
import { Hand3D } from './hand3d.js';
import { Smoke } from './smoke.js';
import { BloodFX } from './gore.js';
import { Execution } from './execution.js';
import { Chamber3D } from './chamber3d.js';
import { Shells3D } from './shells3d.js';
import { geometryFrom, propMaterial } from './materials.js';
import { lathe, glow } from './geom.js';
import { TABLE, SLOT_ANG, ROOM, seatFrame } from './layout3d.js';
import { CHARACTERS } from '../../shared/characters.js';
import { EMOTE_DUR } from '../room/seatingView.js';
import { Vault3D, VAULT_VIEW, LOCK_VIEW } from './vault3d.js';

const TT = TABLE.top;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const ASHTRAY = [-0.5, TT, 0.12];

// the security cameras the dead watch through (deathCam indexes these)
export const CCTV = [
  { pos: [0.25, 2.8, 0.75], look: [0, 0.7, -0.25], fov: 72 },                       // CAM 01  TABLE
  { pos: [ROOM.x0 + 0.35, 2.75, ROOM.z1 - 0.35], look: [0.2, 0.8, -0.6], fov: 64 }, // CAM 02  MAIN FLOOR
  { pos: [1.3, 2.65, ROOM.z1 - 0.2], look: [-0.1, 1.25, -1.4], fov: 62 },            // CAM 03  THE HOUSE
];

// how far over the head's centre a seated player's name floats (its foot, m):
// clear of the crown and the tallest hat
const PLATE_RISE = 0.27;

export class Room3D {
  constructor(world, { seating, dealerView, items, deathCam, audio }) {
    this.world = world;
    this.seating = seating; this.dealerView = dealerView; this.items = items; this.deathCam = deathCam;
    this.builder = new Builder();
    this.smoke = new Smoke();
    world.scene.add(this.smoke.mesh);
    this.cast = new Cast(world, this.builder, { seating, dealerView, smoke: this.smoke });
    this.table = new Table3D(world, items, seating, this.cast);
    this.cast.table = this.table;
    // baccarat and blackjack: their felt, cards and chips
    this.house = new House3D(world, this.table, seating);
    this.table.house = this.house;
    this.hand = new Hand3D(world, this.cast, this.table);
    // the revolver on the felt, and what it does
    this.blood = new BloodFX(world);
    this.exec = new Execution(world, this.builder, { seating, blood: this.blood });
    this.cast.exec = this.exec;
    seating.dying = (id) => this.exec.pending(id);
    // THE CHAMBER: the turntable, the cups, the rounds, the players' rig
    this.chamber = new Chamber3D(world, this.builder, { table: this.table, cast: this.cast, seating, blood: this.blood, exec: this.exec });
    this.cast.chamber = this.chamber;
    this.table.chamber = this.chamber;
    // THE SHELLS: the mat, the cups, the eye, the bowl
    this.shells = new Shells3D(world, this.builder, { table: this.table, cast: this.cast });
    this.cast.shells = this.shells;
    this.house.shells = this.shells;
    // looking around from your chair: the arrow keys turn your head (held
    // keys, eased), the pointer adds a little parallax on top (World3D)
    this.lookKeys = { left: false, right: false, up: false, down: false };
    this.look = { yaw: 0, pitch: 0, vy: 0, vp: 0, down: 0 };
    this.mode = 'splash';
    this.smokeDensity = 1;
    this.eye = world.eye;
    this._clutter();
    // your briefcase (the vault, from the menu)
    this.vault = new Vault3D(world, { audio });
    // anchors for the 2D UI
    seating.geomFor = (key) => this._geom(key);
    seating.pointFor = (key, part) => this._point(key, part);
    // build everyone else while the menu is up
    this.cast.prewarm(CHARACTERS.map((c) => c.id));
  }

  // how many models are still being sculpted
  get building() { return this.builder.busy; }

  setMode(mode) { this.mode = mode; }

  // ---------------------------------------------------------------- anchors
  _seatHead(key) {
    if (key === 'ME') return this.cast.camEye.clone();
    return this.cast.headWorld(key);
  }
  _geom(key) {
    const head = this._seatHead(key);
    const body = head.clone().add(V(0, -0.35, 0));
    const p = this.world.projectRef(body), ph = this.world.projectRef(head);
    const dist = Math.max(0.3, head.distanceTo(this.world.refCam.position));
    const a = SLOT_ANG[key] * Math.PI / 180;
    return { key, x: p.x, y: p.y, scale: Math.max(0.7, Math.min(1.7, 2.3 / dist)), facing: Math.cos(a), rim: { x: p.x, y: p.y }, headY: ph.y };
  }
  _point(key, part) {
    if (key === 'ME') {
      const w = this.cast.camEye;
      return { x: 240, y: 252, world: [w.x, w.y, w.z] };
    }
    const head = this._seatHead(key);
    // a player's name floats just above their head (text only, nothing
    // covers the face). An empty chair's plate hangs just over its back.
    const seated = this.seating.slots.some((s) => s.key === key && s.player);
    if (part === 'plate' && seated) {
      // the neighbours at your elbows have their heads out of frame: their
      // name slides down their body to the first spot that is on screen
      let first = null;
      for (const dy of [PLATE_RISE, 0.12, -0.05, -0.22, -0.4, -0.55]) {
        const w = head.clone().add(V(0, dy, 0));
        const p = this.world.projectRef(w);
        const r = { x: p.x, y: p.y, behind: p.behind, world: [w.x, w.y, w.z] };
        if (!first) first = r;
        if (!p.behind && p.x > 8 && p.x < 472 && p.y > 22 && p.y < 262) return r;
      }
      return first;
    }
    const w = part === 'body' ? head.clone().add(V(0, -0.35, 0))
      : part === 'plate' ? head.clone().add(V(0, -0.14, 0)) : head;
    const p = this.world.projectRef(w);
    return { x: p.x, y: p.y, behind: p.behind, world: [w.x, w.y, w.z] };
  }

  // ---------------------------------------------------------------- clutter
  _clutter() {
    const g = new THREE.Group();
    this.world.scene.add(g);
    const glass = new THREE.MeshStandardMaterial({ color: 0x8a9a90, roughness: 0.06, transparent: true, opacity: 0.35, depthWrite: false });
    // ashtray: heavy cut glass, butts, one still burning
    const ash = new THREE.Mesh(lathe([[0.001, 0], [0.055, 0], [0.06, 0.006], [0.062, 0.022], [0.05, 0.024], [0.045, 0.012], [0.001, 0.012]], 24), glass);
    ash.position.set(...ASHTRAY); ash.renderOrder = 3; g.add(ash);
    const ashBed = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.004, 20), new THREE.MeshStandardMaterial({ color: 0x3a3632, roughness: 1 }));
    ashBed.position.set(ASHTRAY[0], TT + 0.013, ASHTRAY[2]); g.add(ashBed);
    const butt = new THREE.CylinderGeometry(0.004, 0.004, 0.026, 6);
    const buttM = new THREE.MeshStandardMaterial({ color: 0xc8b898, roughness: 0.9 });
    for (let i = 0; i < 6; i++) {
      const b = new THREE.Mesh(butt, buttM);
      b.position.set(ASHTRAY[0] + Math.cos(i * 1.7) * 0.025, TT + 0.018, ASHTRAY[2] + Math.sin(i * 1.7) * 0.025);
      b.rotation.set(Math.PI / 2 - 0.2, 0, i * 1.7); g.add(b);
    }
    const cig = new THREE.Group();
    const paper = new THREE.Mesh(new THREE.CylinderGeometry(0.0038, 0.0038, 0.07, 8), new THREE.MeshStandardMaterial({ color: 0xe8e0d0, roughness: 0.8 }));
    paper.rotation.z = Math.PI / 2; cig.add(paper);
    this.ember = new THREE.Mesh(new THREE.SphereGeometry(0.0042, 8, 6), glow(4, 0.9, 0.2));
    this.ember.position.x = 0.036; cig.add(this.ember);
    cig.position.set(ASHTRAY[0] + 0.05, TT + 0.026, ASHTRAY[2]); cig.rotation.y = -0.4; cig.rotation.z = 0.08;
    g.add(cig);
    // a whiskey glass, half full, wet ring under it
    const wg = new THREE.Mesh(lathe([[0.001, 0], [0.034, 0], [0.036, 0.01], [0.036, 0.085], [0.034, 0.085], [0.032, 0.012], [0.001, 0.012]], 20), glass);
    wg.position.set(0.55, TT, 0.08); wg.renderOrder = 3; g.add(wg);
    const whisky = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.031, 0.04, 20), new THREE.MeshStandardMaterial({ color: 0x8a4a10, roughness: 0.1, transparent: true, opacity: 0.8 }));
    whisky.position.set(0.55, TT + 0.033, 0.08); g.add(whisky);
    // sculpted things arrive as they are built
    const put = (name, fn, prio = 0) => this.builder.prop(name, prio).then((geo) => {
      const m = new THREE.Mesh(geometryFrom(geo, { skinned: false }), propMaterial(geo));
      m.castShadow = true; m.receiveShadow = true;
      fn(m); g.add(m);
    });
    const bar = this.world.bar;
    put('deerSkull', (m) => { m.position.set(...bar.skullAt); m.rotation.y = Math.PI / 2; m.scale.setScalar(1.2); }, 0);
    put('saint', (m) => { m.position.set(...bar.saintAt); m.scale.setScalar(1.3); }, 0);
    put('jarThings', (m) => { m.position.set(bar.jarAt[0], bar.jarAt[1], bar.jarAt[2]); }, 0);
  }

  // ---------------------------------------------------------------- frame
  update(dt, t) {
    const fx = this.world.fx, S = this.seating;
    if (!this.noPump) this.builder.pump(this.mode === 'table' ? 4 : 10);
    S.refreshGeom();
    S.update(dt, t);
    this.dealerView.update(dt, t);
    this.items.update(dt, t);
    // the felt first: the cast's hands go where the cards are this frame
    this.table.update(dt, t);
    this.house.update(dt, t);
    const e = S.meEmote;
    this.hand.update(dt, t, { seat: S.fpSeated ? S.meSeat : null, emote: e ? { ...e, dur: EMOTE_DUR[e.kind] || 1.2 } : null, lean: S._meLean || 0 });
    // the camera: where you are and what you're doing
    this._camera(dt, t);
    this.exec.update(dt, this.cast);
    this.chamber.update(dt, t);
    this.shells.update(dt, t);
    this.cast.update(dt, t, fx);
    this.blood.update(dt);
    const me = this.cast.meModel;
    if (me && S.fpSeated && me.victim) this.chamber.rig.poseVictim(me, 'ME', me.pid, dt, t, true);
    else if (me && S.fpSeated) {
      this.hand.pose(me, dt);
      if (this.chamber.on && !me.dead) this.chamber.rig.poseArms(me, 'ME', me.pid, dt, t, true);
    }
    else if (this.cast.meModel && S.me && S.me.status === 'eliminated') this.cast.meModel.model.hideHead(false);
    // the ashtray's cigarette breathes and smokes
    const k = 0.6 + 0.4 * Math.sin(t * 2.2);
    this.ember.material.color.setRGB(2 + k * 3, 0.5 + k * 0.6, 0.15);
    if (Math.random() < dt * 5) { const p = new THREE.Vector3(); this.ember.getWorldPosition(p); this.smoke.emit(p, 1); }
    this.smoke.update(dt, t, fx, this.smokeDensity);
    this.vault.update(dt);
  }

  // the arrow keys: held, they turn your head; it stays where you leave it.
  // Far enough to see everyone at the table, never round behind you.
  _look(dt, active) {
    const L = this.look, K = this.lookKeys;
    if (!active) {
      // away from the table (menu, cameras): the head comes back to centre
      L.vy = L.vp = 0;
      L.yaw += (0 - L.yaw) * Math.min(1, dt * 3);
      L.pitch += (0 - L.pitch) * Math.min(1, dt * 3);
      L.down += (0 - L.down) * Math.min(1, dt * 3);
      return;
    }
    const ix = (K.left ? 1 : 0) - (K.right ? 1 : 0), iy = (K.up ? 1 : 0) - (K.down ? 1 : 0);
    const SPEED = 1.7, ACC = 9;
    L.vy += (ix * SPEED - L.vy) * Math.min(1, dt * ACC);
    L.vp += (iy * SPEED * 0.8 - L.vp) * Math.min(1, dt * ACC);
    L.yaw = Math.max(-YAW_MAX, Math.min(YAW_MAX, L.yaw + L.vy * dt));
    L.pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, L.pitch + L.vp * dt));
    if (Math.abs(L.yaw) >= YAW_MAX) L.vy = 0;
    // working your card, your eyes drop to it on their own
    const act = this.hand.action;
    // and when your hand signals hit or stand at blackjack, you watch it do so
    const g = this.seating.meEmote;
    const gk = g && (g.kind === 'bjhit' || g.kind === 'bjstand') ? Math.sin(Math.min(1, g.t / (EMOTE_DUR[g.kind] || 1.5)) * Math.PI) : 0;
    const want = act ? -0.34 * Math.min(1, act.w * 1.5) : -0.3 * Math.min(1, gk * 1.6);
    L.down += (want - L.down) * Math.min(1, dt * 4);
  }

  _camera(dt, t) {
    const W = this.world, S = this.seating;
    const dc = this.deathCam;
    if (dc && dc.inCamera) {
      const c = CCTV[dc.cam] || CCTV[1];
      W.fixed = true;
      W.setView(c, true);
      W.cctv = true;
      this._look(dt, false);
      return;
    }
    W.fixed = false; W.cctv = false;
    const atTable = this.mode === 'table' && S.me;
    this._look(dt, atTable);
    // THE CHAMBER: your head goes where your gun points, or where a hit throws it
    const fp = this.chamber.on && atTable ? this.chamber.rig.fp : null;
    W.turn.yaw = this.look.yaw + (fp ? fp.yaw : 0);
    W.turn.pitch = this.look.pitch + this.look.down + (fp ? fp.pitch : 0);
    W.roll = fp ? fp.roll : 0;
    W.black = fp ? fp.black : 0;
    W.red = fp ? fp.red : 0;
    if (this.mode === 'splash') {
      // the door's view: the whole room, drifting
      W.setView({ pos: [1.5 + Math.sin(t * 0.07) * 0.2, 1.75, 2.05], look: [-0.2, 1.15, -1.2], fov: 54 });
      this.cast.camEye.copy(W.view.pos);
    } else if (this.mode === 'vault') {
      // closing in on the felt where the briefcase lands
      // (held steady: no pointer parallax, the controls sit beside the case)
      const v = this.vault;
      W.fixed = true;
      W.setView(v.state === 'unlocking' || (v.state === 'dropping' && v.t > 0.8) ? LOCK_VIEW : VAULT_VIEW);
      this.cast.camEye.copy(W.view.pos);
    } else if (this.mode === 'menu') {
      W.setView({ pos: [0.55, 1.62, 1.85], look: [-0.05, 1.18, -1.1], fov: 52 });
      this.cast.camEye.copy(W.view.pos);
    } else {
      // your own chair, wherever it is at this table: seated, from your eyes;
      // standing (no chair yet, or settled), from behind it
      const f = seatFrame(SLOT_ANG.ME);
      const seated = S.fpSeated;
      const lean = seated ? S._meLean || 0 : 0;
      // looking in at the middle of the felt, a little toward the dealer
      const cx = 0, cz = -0.3;
      let eye, fov;
      if (seated) {
        const fwd = 0.1 + lean * 0.13;
        const drop = this.chamber.on ? this.chamber.rig.fp.drop : 0;
        eye = V(f.x - f.nx * (fwd - drop * 0.05), 1.27 - lean * 0.06 - drop * 0.13, f.z - f.nz * (fwd - drop * 0.05));
        fov = 68;
      } else {
        eye = V(f.x + f.nx * 0.5, 1.62, f.z + f.nz * 0.5);
        fov = 62;
      }
      const dx = cx - eye.x, dz = cz - eye.z, d = Math.hypot(dx, dz);
      // the head's rest pitch: a little down, onto the table
      const pitch = seated ? -0.28 - lean * 0.12 : -0.36;
      const look = V(eye.x + (dx / d) * 2 * Math.cos(pitch), eye.y + Math.sin(pitch) * 2, eye.z + (dz / d) * 2 * Math.cos(pitch));
      W.setView({ pos: eye.toArray(), look: look.toArray(), fov });
      this.cast.camEye.copy(eye);
    }
  }
}

const YAW_MAX = 1.9, PITCH_MIN = -0.75, PITCH_MAX = 0.45;
