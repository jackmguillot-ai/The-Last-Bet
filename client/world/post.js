// The pixel overlay. The 3D scene is rendered (MSAA, half-float HDR) into a
// small target (640x360 by default); this pass blooms what glows, tone maps,
// vignettes, adds film grain and an overlay layer (title art), then
// quantizes every pixel through a 4x4 ordered (Bayer) dither into the game's
// limited palette. The result is upscaled with crisp nearest-neighbour
// pixels by CSS: a normal 3D game, seen through a pixel screen.
import * as THREE from '../vendor/three/three.module.js';
import { LEVELS, LUT_R, LUT_G, LUT_B, BAYER4 } from '../render/palette.js';

const VS = `
out vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// bright pass: what glows past the threshold, softly kneed
const FS_BRIGHT = `
precision highp float;
uniform sampler2D src; uniform float threshold;
in vec2 vUv; out vec4 o;
void main() {
  vec3 c = texture(src, vUv).rgb;
  // a NaN or an overflowed half-float (a hot specular past 65504) would be
  // smeared by the blurs into a black block: keep it out of the glow
  if (any(isnan(c)) || any(isinf(c)) || !(max(c.r, max(c.g, c.b)) < 1e4)) c = vec3(0.0);
  c = min(c, vec3(64.0));
  float l = max(c.r, max(c.g, c.b));
  float k = max(0.0, l - threshold); k = k * k / (k + 0.6);
  o = vec4(c * (k / max(l, 1e-4)), 1.0);
}`;

// 9-tap separable gaussian (linear sampling)
const FS_BLUR = `
precision highp float;
uniform sampler2D src; uniform vec2 dir;
in vec2 vUv; out vec4 o;
void main() {
  vec3 c = texture(src, vUv).rgb * 0.2270270270;
  c += texture(src, vUv + dir * 1.3846153846).rgb * 0.3162162162;
  c += texture(src, vUv - dir * 1.3846153846).rgb * 0.3162162162;
  c += texture(src, vUv + dir * 3.2307692308).rgb * 0.0702702703;
  c += texture(src, vUv - dir * 3.2307692308).rgb * 0.0702702703;
  o = vec4(c, 1.0);
}`;

const FS_FINAL = `
precision highp float;
precision highp sampler3D;
uniform sampler2D scene, bloomA, bloomB, overlay;
uniform sampler3D lut;
uniform vec2 res;
uniform float bright, bloomK, grainAmt, dither, exposure, seed, vigK, useOverlay, limited, hurt;
uniform float bayer[16];
in vec2 vUv; out vec4 o;

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + seed) * 43758.5453); }
// filmic curve (ACES fit): keeps the lamp-lit faces from clipping and lets
// the shadows sink into the warm blacks
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 toSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
int q(float v, float bo) {
  float gi = sqrt(clamp(v, 0.0, 1.0)) * ${LEVELS - 1}.0;
  return clamp(int(floor(gi + bo + 0.5)), 0, ${LEVELS - 1});
}
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec3 c = texture(scene, vUv).rgb;
  if (any(isnan(c)) || any(isinf(c)) || !(max(c.r, max(c.g, c.b)) < 1e4)) c = vec3(0.0);
  vec3 bl = texture(bloomA, vUv).rgb * 0.6 + texture(bloomB, vUv).rgb * 0.9;
  if (any(isnan(bl)) || any(isinf(bl))) bl = vec3(0.0);
  c += bl * bloomK;
  c = aces(c * exposure * bright);
  c = toSRGB(c);
  // red at the edges when you've been shot
  vec2 d = vUv - 0.5; d.x *= res.x / res.y;
  float r2 = dot(d, d);
  c = mix(c, c * vec3(1.25, 0.35, 0.3), hurt * smoothstep(0.1, 0.55, r2));
  c *= max(0.0, 1.0 - vigK * smoothstep(0.12, 0.95, r2));
  if (useOverlay > 0.5) {
    vec4 ov = texture(overlay, vUv);
    c = c * (1.0 - ov.a) + ov.rgb;
  }
  c += (hash(vec2(px)) - 0.5) * grainAmt;
  float bo = bayer[(px.x & 3) + (((int(res.y) - 1 - px.y) & 3) << 2)] * dither;
  int ri = q(c.r, bo), gq = q(c.g, bo), bq = q(c.b, bo);
  vec3 outc;
  if (limited > 0.5) outc = texelFetch(lut, ivec3(bq, gq, ri), 0).rgb;
  else { vec3 f = vec3(ri, gq, bq) / ${LEVELS - 1}.0; outc = f * f; }
  o = vec4(outc, 1.0);
}`;

export class PixelPost {
  constructor(renderer, w, h) {
    this.r = renderer;
    this.w = w; this.h = h;
    const hf = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    // supersampled 2x2: each output pixel is the box average of four scene
    // samples (a linear fetch at the block centre), which keeps sub-pixel
    // sculpt detail from sparkling
    this.ss = 2;
    this.sceneRT = new THREE.WebGLRenderTarget(w * this.ss, h * this.ss, { type: THREE.HalfFloatType, samples: 0, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.sceneRT.texture.colorSpace = THREE.LinearSRGBColorSpace;
    // two bloom levels: half (tight halo) and eighth (wide glow)
    this.bA = [new THREE.WebGLRenderTarget(w >> 1, h >> 1, hf), new THREE.WebGLRenderTarget(w >> 1, h >> 1, hf)];
    this.bB = [new THREE.WebGLRenderTarget(w >> 3, h >> 3, hf), new THREE.WebGLRenderTarget(w >> 3, h >> 3, hf)];
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.quad);
    const mat = (fs, uniforms) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false });
    this.mBright = mat(FS_BRIGHT, { src: { value: null }, threshold: { value: 1.0 } });
    this.mBlur = mat(FS_BLUR, { src: { value: null }, dir: { value: new THREE.Vector2() } });
    // palette LUT: x = blue, y = green, z = red level
    const n3 = LEVELS ** 3, lut = new Uint8Array(n3 * 4);
    for (let i = 0; i < n3; i++) { lut[i * 4] = LUT_R[i]; lut[i * 4 + 1] = LUT_G[i]; lut[i * 4 + 2] = LUT_B[i]; lut[i * 4 + 3] = 255; }
    const lt = new THREE.Data3DTexture(lut, LEVELS, LEVELS, LEVELS);
    lt.format = THREE.RGBAFormat; lt.type = THREE.UnsignedByteType;
    lt.minFilter = lt.magFilter = THREE.NearestFilter; lt.unpackAlignment = 1;
    lt.colorSpace = THREE.NoColorSpace;
    lt.needsUpdate = true;
    // the overlay layer: a 2D canvas (title art), premultiplied
    this.overlayCanvas = document.createElement('canvas');
    this.overlayCanvas.width = w; this.overlayCanvas.height = h;
    this.overlayCtx = this.overlayCanvas.getContext('2d');
    this.overlayTex = new THREE.CanvasTexture(this.overlayCanvas);
    this.overlayTex.colorSpace = THREE.NoColorSpace;
    this.overlayTex.premultiplyAlpha = true;
    this.overlayTex.minFilter = this.overlayTex.magFilter = THREE.NearestFilter;
    this.overlayUsed = false;
    this.mFinal = mat(FS_FINAL, {
      scene: { value: this.sceneRT.texture }, bloomA: { value: this.bA[0].texture }, bloomB: { value: this.bB[0].texture },
      overlay: { value: this.overlayTex }, lut: { value: lt }, res: { value: new THREE.Vector2(w, h) },
      bright: { value: 1 }, bloomK: { value: 0.5 }, grainAmt: { value: 0.03 }, dither: { value: 1 }, exposure: { value: 1 },
      seed: { value: 0 }, vigK: { value: 0.55 }, useOverlay: { value: 0 }, limited: { value: 1 }, hurt: { value: 0 },
      bayer: { value: Array.from(BAYER4) },
    });
  }

  // a 2D context to draw unlit art on top of the frame (cleared each frame on demand)
  overlay() {
    if (!this.overlayUsed) { this.overlayCtx.clearRect(0, 0, this.w, this.h); this.overlayUsed = true; }
    return this.overlayCtx;
  }

  _pass(material, target) {
    this.quad.material = material;
    this.r.setRenderTarget(target);
    this.r.render(this.scene, this.cam);
  }

  // render scene through camera into the low-res target, then post to the canvas
  render(scene, camera, p) {
    const r = this.r;
    r.setRenderTarget(this.sceneRT);
    r.render(scene, camera);
    const bloomOn = p.bloom !== false;
    if (bloomOn) {
      this.mBright.uniforms.src.value = this.sceneRT.texture;
      this.mBright.uniforms.threshold.value = p.threshold ?? 0.9;
      this._pass(this.mBright, this.bA[0]);
      const blur = (pair, src) => {
        const w = pair[0].width, h = pair[0].height;
        this.mBlur.uniforms.src.value = src;
        this.mBlur.uniforms.dir.value.set(1 / w, 0);
        this._pass(this.mBlur, pair[1]);
        this.mBlur.uniforms.src.value = pair[1].texture;
        this.mBlur.uniforms.dir.value.set(0, 1 / h);
        this._pass(this.mBlur, pair[0]);
      };
      blur(this.bA, this.bA[0].texture);
      blur(this.bB, this.bA[0].texture);
      blur(this.bB, this.bB[0].texture);
    }
    const u = this.mFinal.uniforms;
    u.bright.value = p.bright; u.bloomK.value = bloomOn ? (p.bloomK ?? 0.55) : 0;
    u.grainAmt.value = p.grain ?? 0.03; u.dither.value = p.dither === false ? 0 : 1;
    u.exposure.value = p.exposure ?? 1; u.seed.value = Math.random() * 100;
    u.limited.value = p.limited === false ? 0 : 1; u.hurt.value = p.hurt || 0;
    u.vigK.value = p.vignette ?? 0.55;
    u.useOverlay.value = this.overlayUsed ? 1 : 0;
    if (this.overlayUsed) this.overlayTex.needsUpdate = true;
    this._pass(this.mFinal, null);
    this.overlayUsed = false;
  }
}
