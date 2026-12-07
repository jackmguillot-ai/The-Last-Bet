// Portraits: the sculpted models photographed for the menus and the HUD.
// Each character is built (the same polygon model that sits at the table),
// lit by a warm key, a red rim and a little bounce, rendered offscreen at a
// high resolution, then shrunk and quantized to the game palette with the
// same ordered dither as the frame. The settled get the sheet instead.
import * as THREE from '../vendor/three/three.module.js';
import { CharacterModel } from './characterModel.js';
import { geometryFrom, sculptMaterial } from './materials.js';
import { getCharacter } from '../../shared/characters.js';
import { quantizeImageData } from '../render/palette.js';

const HI = 192;          // offscreen render size (px)
const OPP_Q = 1.3;       // the same mesh resolution the table uses (shares the build cache)

export class Portraits {
  constructor(renderer, builder) {
    this.r = renderer;
    this.builder = builder;
    this.hi = new Map();        // id:sheet -> hi-res canvas
    this.pending = new Map();   // id:sheet -> promise
    this.listeners = new Set();
    this.rt = new THREE.WebGLRenderTarget(HI, HI, { samples: 4, depthBuffer: true });
    this.rt.texture.colorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    const key = new THREE.SpotLight(0xffd8b0, 9, 6, 0.6, 0.7, 1.4);
    key.position.set(-0.9, 2.3, 1.3);
    this.scene.add(key, key.target);
    this.key = key;
    const rim = new THREE.PointLight(0xff3020, 2.2, 4, 1.5);
    rim.position.set(0.8, 1.6, -0.6);
    this.scene.add(rim);
    this.rim = rim;
    this.scene.add(new THREE.HemisphereLight(0x5a4040, 0x180808, 0.7));
    this.camera = new THREE.PerspectiveCamera(28, 1, 0.05, 10);
    this.sheetGeo = null;
  }

  onReady(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  // the hi-res portrait for id (null while it's being sculpted)
  hiRes(id, sheet) {
    const k = id + ':' + (sheet ? 1 : 0);
    if (this.hi.has(k)) return this.hi.get(k);
    if (!this.pending.has(k)) {
      const ch = getCharacter(id);
      const job = sheet
        ? this.builder.prop('sheet', 6).then((g) => this._queue(() => this._shootSheet(g)))
        : this.builder.character(ch.id, ch.look, OPP_Q, 6).then((built) => this._queue(() => this._shoot(built)));
      this.pending.set(k, job.then((cv) => {
        this.hi.set(k, cv);
        for (const fn of this.listeners) fn(id, sheet);
        return cv;
      }).catch((err) => { console.warn('portrait', id, err); }));
    }
    return null;
  }

  // photographs are taken one per frame, never inside a click or a build callback
  _queue(fn) {
    return new Promise((resolve, reject) => {
      this.shots = this.shots || [];
      this.shots.push(() => { try { resolve(fn()); } catch (e) { reject(e); } });
      if (this.shots.length === 1) this._next();
    });
  }
  _next() {
    const go = () => {
      const f = this.shots.shift();
      if (f) f();
      if (this.shots.length) this._next();
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(go); else setTimeout(go, 16);
  }

  _render(obj, look, from, fov = 28) {
    this.scene.add(obj);
    const c = this.camera;
    c.fov = fov; c.updateProjectionMatrix();
    c.position.copy(from); c.lookAt(look);
    this.key.target.position.copy(look);
    const r = this.r;
    const prevTarget = r.getRenderTarget();
    const prevClear = r.getClearColor(new THREE.Color()), prevAlpha = r.getClearAlpha();
    const prevShadow = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(this.rt);
    r.setClearColor(0x000000, 0);
    r.clear(true, true, true);
    r.render(this.scene, c);
    const px = new Uint8Array(HI * HI * 4);
    r.readRenderTargetPixels(this.rt, 0, 0, HI, HI, px);
    r.setRenderTarget(prevTarget);
    r.setClearColor(prevClear, prevAlpha);
    r.shadowMap.autoUpdate = prevShadow;
    this.scene.remove(obj);
    // flip (GL rows run bottom-up) onto a backdrop: dark wallpaper, warm spot
    const cv = document.createElement('canvas');
    cv.width = HI; cv.height = HI;
    const ctx = cv.getContext('2d');
    const bg = ctx.createRadialGradient(HI * 0.42, HI * 0.3, 4, HI * 0.5, HI * 0.5, HI * 0.8);
    bg.addColorStop(0, '#4a1812'); bg.addColorStop(0.6, '#1e0806'); bg.addColorStop(1, '#080202');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, HI, HI);
    const fig = document.createElement('canvas');
    fig.width = HI; fig.height = HI;
    const img = new ImageData(HI, HI);
    for (let y = 0; y < HI; y++) img.data.set(px.subarray((HI - 1 - y) * HI * 4, (HI - y) * HI * 4), y * HI * 4);
    fig.getContext('2d').putImageData(img, 0, 0);
    ctx.drawImage(fig, 0, 0);
    return cv;
  }

  _shoot(built) {
    const m = new CharacterModel(built, { castShadow: false });
    m.reset();
    // a three-quarter turn, chin down a touch, eyes on you
    m.rot('neck', 0.04, 0.12, 0);
    m.rot('head', 0.06, 0.2, 0.03);
    m.eyes(-0.28, 0.05);
    m.lids(0.12);
    m.root.updateMatrixWorld(true);
    const hc = built.J.headC;
    const look = new THREE.Vector3(hc[0], hc[1] - 0.075, hc[2]);
    const from = new THREE.Vector3(hc[0] + 0.32, hc[1] + 0.02, hc[2] + 1.02);
    const cv = this._render(m.root, look, from, 26);
    m.dispose();
    return cv;
  }

  _shootSheet(g) {
    if (!this.sheetGeo) this.sheetGeo = geometryFrom(g, { skinned: false });
    const mesh = new THREE.Mesh(this.sheetGeo, sculptMaterial({ skinned: false }));
    this.sheetGeo.computeBoundingBox();
    const bb = this.sheetGeo.boundingBox;
    const top = bb.max.y;
    const look = new THREE.Vector3(0, top - 0.2, 0);
    const from = new THREE.Vector3(0.3, top - 0.1, 1.15);
    const cv = this._render(mesh, look, from, 30);
    mesh.material.dispose();
    return cv;
  }

  // paint a small portrait (size x size) from the hi-res one, quantized
  paint(id, size, sheet) {
    const src = this.hiRes(id, sheet);
    const c = document.createElement('canvas');
    c.width = size; c.height = size;
    const ctx = c.getContext('2d');
    if (!src) return { canvas: c, ready: false };
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    // shrink in halves: a box-filtered downsample, not a sampled one
    let cur = src, w = HI;
    while (w / 2 >= size * 1.5) {
      const h = document.createElement('canvas');
      h.width = h.height = Math.round(w / 2);
      const hx = h.getContext('2d'); hx.imageSmoothingQuality = 'high';
      hx.drawImage(cur, 0, 0, h.width, h.height);
      cur = h; w = h.width;
    }
    ctx.drawImage(cur, 0, 0, size, size);
    // vignette
    const vg = ctx.createRadialGradient(size * 0.45, size * 0.4, size * 0.2, size * 0.5, size * 0.5, size * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, size, size);
    const img = ctx.getImageData(0, 0, size, size);
    quantizeImageData(img, 0.7, true);
    ctx.putImageData(img, 0, 0);
    return { canvas: c, ready: true };
  }
}
