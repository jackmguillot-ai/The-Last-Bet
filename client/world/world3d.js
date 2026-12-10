// World3D: the game's renderer. A three.js scene of the bar and everyone in
// it, rendered small (640x360) and pushed through the pixel post pass, then
// copied onto the display canvas, which CSS scales up with crisp pixels.
// It keeps the old renderer's surface: fx (the room's living lights), on()
// for their events, blackout(), dctx (the display's 2D context, where the
// death cam draws its CCTV look), and project() for HUD anchors.
import * as THREE from '../vendor/three/three.module.js';
import { FxDriver } from './fx.js';
import { PixelPost } from './post.js';
import { applyEnvBake } from './envBake.js';
import { Bar } from './bar.js';
import { ROOM, TABLE, LAMP_POS } from './layout3d.js';

export const PW = 640, PH = 360;   // the pixel screen
export const LW = 480, LH = 270;   // layout units the UI and game views use

export class World3D {
  constructor(displayCanvas, settings) {
    this.display = displayCanvas;
    this.display.width = PW; this.display.height = PH;
    this.dctx = displayCanvas.getContext('2d');
    this.settings = settings;
    this.driver = new FxDriver(settings);
    this.fx = this.driver.fx;
    this.glCanvas = document.createElement('canvas');
    this.glCanvas.width = PW; this.glCanvas.height = PH;
    const r = new THREE.WebGLRenderer({ canvas: this.glCanvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    r.setPixelRatio(1);
    r.setSize(PW, PH, false);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NoToneMapping;
    r.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.r = r;
    this.post = new PixelPost(r, PW, PH);
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x050303);
    this.scene.fog = new THREE.FogExp2(0x0c0605, 0.07);
    this.camera = new THREE.PerspectiveCamera(60, PW / PH, 0.03, 30);
    this.bar = new Bar();
    this.scene.add(this.bar.build());
    // the room's light baked in Blender, laid over the static surfaces when it loads
    this.env = null;
    applyEnvBake(this.bar).then((e) => { this.env = e; }).catch((e) => console.warn('env bake', e));
    // camera rig: a pose we ease toward (menu: standing by the door; table: your eyes)
    this.view = { pos: new THREE.Vector3(0.9, 1.62, 2.05), look: new THREE.Vector3(-0.05, 1.12, -1.0), fov: 56 };
    this.cam = { pos: this.view.pos.clone(), look: this.view.look.clone(), fov: 56 };
    this.eye = { x: 0, y: 0 };      // pointer parallax (-1..1)
    this.par = { x: 0, y: 0 };
    this.hurt = 0;
    this.flash = 0;   // a gunshot: the room blown out white-hot for a few frames
    // the room holding its breath (a card about to turn): the dark closes in
    this.suspense = 0; this.suspenseTarget = 0;
    this.frameNo = 0;
    this._v = new THREE.Vector3();
    this.turn = { yaw: 0, pitch: 0 };  // looking around from where the rig points (arrow keys)
    this.roll = 0;        // your head rolled over (hit in THE CHAMBER)
    this.black = 0;       // your eyes shut by a hit: the frame goes to black
    this.red = 0;         // the red, cracked edge of a head that has been shot
    // THE LAST BET: the room goes down to the one red lamp and the gun's;
    // every light not marked userData.keepLit dims with it
    this.lastBet = 0;
    // the revival rig drawing current: the lights brown out (0..1) and the
    // arcs flash the frame (0..1)
    this.brown = 0; this.zap = 0;
    this._lights = null; this._lightsAt = -1;
    this.fixed = false;   // no head bob / parallax (security cameras)
    this.cctv = false;
    // a camera at the rig's destination, for stable UI anchors
    this.refCam = new THREE.PerspectiveCamera(60, PW / PH, 0.03, 30);
  }

  on(ev, fn) { this.driver.on(ev, fn); }
  blackout(level, duration) { this.driver.blackout(level, duration); }
  tune() {}

  // where the camera wants to be; pass { pos, look, fov } (arrays or vectors)
  setView(v, snap = false) {
    if (v.pos) this.view.pos.set(...(Array.isArray(v.pos) ? v.pos : v.pos.toArray()));
    if (v.look) this.view.look.set(...(Array.isArray(v.look) ? v.look : v.look.toArray()));
    if (v.fov) this.view.fov = v.fov;
    if (snap) { this.cam.pos.copy(this.view.pos); this.cam.look.copy(this.view.look); this.cam.fov = this.view.fov; }
  }

  update(dt, t) {
    this.driver.settings = this.settings;
    this.driver.update(dt, t);
    this.bar.update(t, this.fx, dt);
    if (this.env) this.env.update(this.fx, Math.max(this.lastBet, this.brown * 0.9));
    this.hurt = Math.max(0, this.hurt - dt * 0.25);
    this.flash = Math.max(0, this.flash - dt * 7);
    this.suspense += (this.suspenseTarget - this.suspense) * Math.min(1, dt * (this.suspenseTarget > this.suspense ? 1.6 : 0.8));
    // ease the camera; the pointer nudges your head
    const k = Math.min(1, dt * 3.2);
    this.cam.pos.lerp(this.view.pos, k);
    this.cam.look.lerp(this.view.look, k);
    this.cam.fov += (this.view.fov - this.cam.fov) * k;
    const ex = this.fixed ? 0 : this.eye.x, ey = this.fixed ? 0 : this.eye.y;
    this.par.x += (ex - this.par.x) * Math.min(1, dt * 4);
    this.par.y += (ey - this.par.y) * Math.min(1, dt * 4);
    if (this.fixed) { this.par.x = 0; this.par.y = 0; }
    const c = this.camera;
    const fwd = this._v.copy(this.cam.look).sub(this.cam.pos).normalize();
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x).normalize();
    c.position.copy(this.cam.pos).addScaledVector(right, this.par.x * 0.05).add(new THREE.Vector3(0, -this.par.y * 0.03, 0));
    // a slow breath in the shoulders
    if (!this.fixed) c.position.y += Math.sin(t * 1.6) * 0.003;
    const look = this.cam.look.clone().addScaledVector(right, this.par.x * 0.32).add(new THREE.Vector3(0, -this.par.y * 0.22, 0));
    if (!this.fixed) turnLook(c.position, look, this.turn);
    c.lookAt(look);
    if (this.fx.shake > 0.02) {
      c.rotation.z += (Math.random() - 0.5) * 0.02 * this.fx.shake;
      c.rotation.x += (Math.random() - 0.5) * 0.015 * this.fx.shake;
    }
    // the shot punches the view: a jolt upward that falls back
    if (this.flash > 0.01) c.rotation.x += this.flash * this.flash * 0.035;
    if (this.zap > 0.02) {
      c.rotation.z += (Math.random() - 0.5) * 0.012 * this.zap;
      c.rotation.x += (Math.random() - 0.5) * 0.008 * this.zap;
    }
    if (Math.abs(this.roll) > 0.0005) c.rotateZ(this.roll);
    if (Math.abs(c.fov - this.cam.fov) > 0.01) { c.fov = this.cam.fov; c.updateProjectionMatrix(); }
  }

  // a 2D context for unlit art over the frame (dithered with it)
  overlay() { return this.post.overlay(); }

  render() {
    const s = this.settings, fx = this.fx;
    // THE LAST BET: every light but the kept ones down to a fraction
    const lb = this.lastBet;
    let dimmed = null;
    const br = this.brown || 0;
    if (lb > 0.001 || br > 0.001) {
      if (!this._lights || this.frameNo - this._lightsAt > 90) {
        this._lights = [];
        this.scene.traverse((o) => { if (o.isLight && !o.userData.keepLit) this._lights.push(o); });
        this._lightsAt = this.frameNo;
      }
      dimmed = this._lights.map((l) => l.intensity);
      const k = (1 - 0.86 * lb) * (1 - 0.88 * br);
      const ka = (1 - 0.7 * lb) * (1 - 0.6 * br);
      for (const l of this._lights) l.intensity *= l.isAmbientLight || l.isHemisphereLight ? ka : k;
    }
    this.post.render(this.scene, this.camera, {
      bright: fx.brightness, bloom: s.bloom !== false, limited: s.limitedPalette !== false,
      dither: s.dither !== false, grain: (s.grain ?? 0.6) * 0.06, hurt: Math.max(this.hurt, this.red),
      exposure: (this.cctv ? 1.9 : 1.0) * (1 + this.flash * this.flash * 0.85 + (this.zap || 0) * 0.22) * (1 - Math.min(1, this.black)),   // the security cameras gain up in the dark
      vignette: 0.55 + this.suspense * 0.75 + lb * 0.45 + this.red * 0.4,
    });
    if (dimmed) this._lights.forEach((l, i) => { l.intensity = dimmed[i]; });
    const d = this.dctx;
    d.drawImage(this.glCanvas, 0, 0);
    this.frameNo++;
  }

  // world point -> layout units, through the camera's destination pose
  projectRef(p) {
    const c = this.refCam;
    c.position.copy(this.view.pos);
    const look = this._lk || (this._lk = new THREE.Vector3());
    look.copy(this.view.look);
    if (!this.fixed) turnLook(c.position, look, this.turn);
    c.lookAt(look);
    if (c.fov !== this.view.fov) { c.fov = this.view.fov; c.updateProjectionMatrix(); }
    c.updateMatrixWorld();
    const v = this._v.set(p[0] ?? p.x, p[1] ?? p.y, p[2] ?? p.z).project(c);
    return { x: (v.x + 1) / 2 * LW, y: (1 - v.y) / 2 * LH, behind: v.z > 1 };
  }

  // world point -> layout units (480 x 270); z > 1 means behind the camera
  project(p) {
    const v = this._v.set(p[0] ?? p.x, p[1] ?? p.y, p[2] ?? p.z).project(this.camera);
    return { x: (v.x + 1) / 2 * LW, y: (1 - v.y) / 2 * LH, behind: v.z > 1 };
  }
}

// turn a look-at point about the eye: yaw about the vertical (+ is to the
// left), pitch up and down (+ is up), keeping its distance
function turnLook(eye, look, turn) {
  if (!turn.yaw && !turn.pitch) return look;
  const dx = look.x - eye.x, dy = look.y - eye.y, dz = look.z - eye.z;
  const d = Math.hypot(dx, dy, dz) || 1;
  const h = Math.atan2(dx, dz) + turn.yaw;
  const e = Math.max(-1.35, Math.min(1.35, Math.asin(Math.max(-1, Math.min(1, dy / d))) + turn.pitch));
  look.set(eye.x + Math.sin(h) * Math.cos(e) * d, eye.y + Math.sin(e) * d, eye.z + Math.cos(h) * Math.cos(e) * d);
  return look;
}
