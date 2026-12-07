// Room3D: the game's view of the bar. Owns the cast, the things on the
// felt, your hands, the smoke and the table clutter; moves the camera
// between the splash, the menu, your chair and the security cameras; and
// gives the 2D UI its anchors (seat heads and nameplates projected from 3D).
import * as THREE from '../vendor/three/three.module.js';
import { Builder } from './builder.js';
import { Cast } from './cast.js';
import { Table3D } from './table3d.js';
import { Hand3D } from './hand3d.js';
import { Smoke } from './smoke.js';
import { geometryFrom, sculptMaterial } from './materials.js';
import { lathe, glow } from './geom.js';
import { TABLE, SLOT_ANG, ROOM } from './layout3d.js';
import { CHARACTERS } from '../../shared/characters.js';
import { EMOTE_DUR } from '../room/seatingView.js';

const TT = TABLE.top;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const ASHTRAY = [-0.5, TT, 0.12];

// the security cameras the dead watch through (deathCam indexes these)
export const CCTV = [
  { pos: [0.25, 2.8, 0.75], look: [0, 0.7, -0.25], fov: 72 },                       // CAM 01  TABLE
  { pos: [ROOM.x0 + 0.3, 2.75, ROOM.z0 + 0.4], look: [0.4, 0.85, 0.5], fov: 78 },    // CAM 02  MAIN FLOOR
  { pos: [1.3, 2.65, ROOM.z1 - 0.2], look: [-0.1, 1.25, -1.4], fov: 62 },            // CAM 03  THE HOUSE
];

export class Room3D {
  constructor(world, { seating, dealerView, items, deathCam }) {
    this.world = world;
    this.seating = seating; this.dealerView = dealerView; this.items = items; this.deathCam = deathCam;
    this.builder = new Builder();
    this.smoke = new Smoke();
    world.scene.add(this.smoke.mesh);
    this.cast = new Cast(world, this.builder, { seating, dealerView, smoke: this.smoke });
    this.table = new Table3D(world, items, seating, this.cast);
    this.hand = new Hand3D(world, this.cast);
    this.mode = 'splash';
    this.smokeDensity = 1;
    this.eye = world.eye;
    this._clutter();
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
    const dist = head.distanceTo(this.world.refCam.position);
    const a = SLOT_ANG[key] * Math.PI / 180;
    return { key, x: p.x, y: p.y, scale: Math.max(0.7, Math.min(1.7, 2.3 / dist)), facing: Math.cos(a), rim: { x: p.x, y: p.y }, headY: ph.y };
  }
  _point(key, part) {
    if (key === 'ME') {
      const w = this.cast.camEye;
      return { x: 240, y: 252, world: [w.x, w.y, w.z] };
    }
    const head = this._seatHead(key);
    // an empty chair's plate hangs just over its back, not over a head
    if (part === 'plate' && !this.seating.slots.some((s) => s.key === key && s.player)) head.y -= 0.3;
    const w = part === 'body' ? head.clone().add(V(0, -0.35, 0)) : part === 'plate' ? head.clone().add(V(0, 0.16, 0)) : head;
    const p = this.world.projectRef(w);
    return { x: p.x, y: p.y, world: [w.x, w.y, w.z] };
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
      const m = new THREE.Mesh(geometryFrom(geo, { skinned: false }), sculptMaterial({ skinned: false }));
      m.castShadow = true; m.receiveShadow = true;
      fn(m); g.add(m);
    });
    put('revolver', (m) => { m.position.set(0.22, TT + 0.0, -0.4); m.rotation.y = 2.2; }, 4);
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
    // the camera: where you are and what you're doing
    this._camera(dt, t);
    // your hands only when you sit at the table (and alive)
    this.hand.visible = this.mode === 'table' && S.fpSeated;
    const e = S.meEmote;
    this.hand.update(dt, t, { emote: e ? { ...e, dur: EMOTE_DUR[e.kind] || 1.2 } : null, lean: S._meLean || 0 });
    this.cast.update(dt, t, fx);
    if (this.cast.meModel && S.fpSeated) this.hand.pose(this.cast.meModel, dt);
    else if (this.cast.meModel && S.me && S.me.status === 'eliminated') this.cast.meModel.model.hideHead(false);
    this.table.update(dt, t);
    // the ashtray's cigarette breathes and smokes
    const k = 0.6 + 0.4 * Math.sin(t * 2.2);
    this.ember.material.color.setRGB(2 + k * 3, 0.5 + k * 0.6, 0.15);
    if (Math.random() < dt * 5) { const p = new THREE.Vector3(); this.ember.getWorldPosition(p); this.smoke.emit(p, 1); }
    this.smoke.update(dt, t, fx, this.smokeDensity);
  }

  _camera(dt, t) {
    const W = this.world, S = this.seating;
    const dc = this.deathCam;
    if (dc && dc.inCamera) {
      const c = CCTV[dc.cam] || CCTV[1];
      W.fixed = true;
      W.setView(c, true);
      W.cctv = true;
      return;
    }
    W.fixed = false; W.cctv = false;
    if (this.mode === 'splash') {
      // the door's view: the whole room, drifting
      W.setView({ pos: [1.5 + Math.sin(t * 0.07) * 0.2, 1.75, 2.05], look: [-0.2, 1.15, -1.2], fov: 54 });
    } else if (this.mode === 'menu') {
      W.setView({ pos: [0.55, 1.62, 1.85], look: [-0.05, 1.18, -1.1], fov: 52 });
    } else if (S.me && S.me.seat != null && S.me.status !== 'eliminated') {
      const lean = S._meLean || 0;
      const eye = this.cast.camEye.set(0, 1.27 - lean * 0.06, 0.91 - lean * 0.13);
      W.setView({ pos: eye.toArray(), look: [0, 1.0 - lean * 0.15, -1.2], fov: 62 });
    } else {
      // standing behind the chair
      W.setView({ pos: [0, 1.62, 1.6], look: [0, 0.95, -0.9], fov: 60 });
      this.cast.camEye.set(0, 1.62, 1.6);
    }
  }
}
