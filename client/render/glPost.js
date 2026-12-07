// GPU version of the renderer's post pass (WebGL2). It runs the same steps as
// Renderer.endFrame's CPU loop: lighting per 2x2 block, smoke, emissive,
// bloom, overlay, highlight shoulder, vignette, grain, then ordered dither
// into the palette LUT. The result is a WebGL canvas the renderer copies onto
// the display canvas. If WebGL2 is missing or anything fails, create()
// returns null and the CPU path is used.
import { W, H, RW, RH } from './layout.js';
import { LAMP_PAD, LAMP_W } from './lighting.js';
import { LEVELS, LUT_R, LUT_G, LUT_B, BAYER4 } from './palette.js';

const BW = RW >> 2, BH = RH >> 2;

const VS = `#version 300 es
in vec2 p;
void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

// Downsample the emissive layer: a 4x4 block sampled on a 2x2 grid.
const FS_DOWN = `#version 300 es
precision highp float;
uniform sampler2D E;
out vec4 o;
void main() {
  ivec2 b = ivec2(gl_FragCoord.xy) * 4;
  vec3 c = texelFetch(E, b, 0).rgb + texelFetch(E, b + ivec2(2, 0), 0).rgb
         + texelFetch(E, b + ivec2(0, 2), 0).rgb + texelFetch(E, b + ivec2(2, 2), 0).rgb;
  o = vec4(c * 0.25, 1.0);
}`;

// Box blur along one axis with clamped edges.
const FS_BLUR = `#version 300 es
precision highp float;
uniform sampler2D src;
uniform ivec2 dir;
uniform int r;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 mx = ivec2(${BW - 1}, ${BH - 1});
  vec3 acc = vec3(0.0);
  for (int k = -4; k <= 4; k++) {
    if (k < -r || k > r) continue;
    acc += texelFetch(src, clamp(p + dir * k, ivec2(0), mx), 0).rgb;
  }
  o = vec4(acc / float(2 * r + 1), 1.0);
}`;

const FS_MAIN = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler3D;
uniform sampler2D A, E, S, SH, O, bloom, lightA, lightB, lamp, grainT;
uniform sampler3D lut;
uniform bool useE, useS, useSH, useO, bloomOn, limited;
uniform float li, ni, ti, wi, bright, grainAmt, dither, bloomK, haze;
uniform int sway, gOff;
uniform float bayer[16];
out vec4 o;

float shoulder(float v) { return v > 170.0 ? 170.0 + (v - 170.0) / (1.0 + (v - 170.0) * 0.0105) : v; }
float levelValue(int i) { float f = float(i) / ${LEVELS - 1}.0; return floor(f * f * 255.0 + 0.5); }
int q(float v, float bo) {
  float gi = v <= 0.0 ? 0.0 : v >= 255.0 ? 31.0 : sqrt(floor(v) / 255.0) * 31.0;
  return clamp(int(floor(gi + bo + 0.5)), 0, 31);
}

void main() {
  ivec2 px = ivec2(int(gl_FragCoord.x), ${RH - 1} - int(gl_FragCoord.y));
  ivec2 lb = px >> 1;            // layout-res block
  ivec2 b0 = lb * 2;             // block's top-left render pixel
  float sh = useSH ? texelFetch(SH, b0, 0).a * 255.0 * 0.0033 : 0.0;
  float lv = texelFetch(lamp, ivec2(lb.x + ${LAMP_PAD} - sway, lb.y), 0).r * li * (1.0 - sh);
  vec4 la = texelFetch(lightA, lb, 0); // stat rgb, vignette
  vec4 lB = texelFetch(lightB, lb, 0); // neon, tv, win
  float nv = lB.r * ni, tvv = lB.g * ti, wv = lB.b * wi;
  vec3 L = vec3(la.r + lv + nv + tvv * 0.55 + wv * 0.6,
                la.g + lv * 0.7 + nv * 0.14 + tvv * 0.7 + wv * 0.75,
                la.b + lv * 0.42 + nv * 0.16 + tvv * 0.95 + wv);
  vec3 add = lv * haze * vec3(60.0, 40.0, 26.0);
  if (bloomOn) add += texelFetch(bloom, ivec2(b0.x >> 2, b0.y >> 2), 0).rgb * 255.0 * bloomK;

  vec4 a = texelFetch(A, px, 0) * 255.0;
  vec3 c = a.rgb * L * bright + add;
  if (useS) {
    float sa = texelFetch(S, px, 0).a * 255.0 * 0.0039;
    if (sa > 0.0) c += sa * (L * vec3(150.0, 135.0, 130.0) + vec3(4.0, 3.0, 4.0)) * bright;
  }
  if (useE) c += texelFetch(E, px, 0).rgb * 255.0 * bright;
  if (useO) {
    vec4 ov = texelFetch(O, px, 0) * 255.0;
    if (ov.a > 0.0) { float t = ov.a * 0.0039; c = c * (1.0 - t) + ov.rgb * t; }
  }
  c = vec3(shoulder(c.r), shoulder(c.g), shoulder(c.b));
  int gi = (px.y * ${RW} + px.x + gOff) & 65535;
  float gr = texelFetch(grainT, ivec2(gi & 255, gi >> 8), 0).r * grainAmt;
  c = c * la.a + gr;

  float bo = bayer[(px.x & 3) + ((px.y & 3) << 2)] * dither;
  int ri = q(c.r, bo), gq = q(c.g, bo), bq = q(c.b, bo);
  vec3 res = limited ? texelFetch(lut, ivec3(bq, gq, ri), 0).rgb
                     : vec3(levelValue(ri), levelValue(gq), levelValue(bq)) / 255.0;
  o = vec4(res, 1.0);
}`;

function compile(gl, vsSrc, fsSrc) {
  const mk = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, mk(gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fsSrc));
  gl.bindAttribLocation(p, 0, 'p');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    const name = info.name.replace(/\[0\]$/, '');
    u[name] = gl.getUniformLocation(p, info.name);
  }
  return { p, u };
}

export function createGLPost(maps, grain) {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = RW; canvas.height = RH;
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (!gl) return null;
    return new GLPost(canvas, gl, maps, grain);
  } catch (e) {
    console.warn('GPU post pass unavailable, using CPU:', e);
    return null;
  }
}

class GLPost {
  constructor(canvas, gl, maps, grain) {
    this.canvas = canvas; this.gl = gl;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

    this.main = compile(gl, VS, FS_MAIN);
    this.down = compile(gl, VS, FS_DOWN);
    this.blur = compile(gl, VS, FS_BLUR);

    const tex = (w, h, ifmt, fmt, type, data) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (w) gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, data);
      return t;
    };

    // light maps (layout res)
    const N = W * H;
    const la = new Float32Array(N * 4), lb = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) {
      la[i * 4] = maps.stat[i * 3]; la[i * 4 + 1] = maps.stat[i * 3 + 1]; la[i * 4 + 2] = maps.stat[i * 3 + 2]; la[i * 4 + 3] = maps.vig[i];
      lb[i * 4] = maps.neon[i]; lb[i * 4 + 1] = maps.tv[i]; lb[i * 4 + 2] = maps.win[i];
    }
    this.tLightA = tex(W, H, gl.RGBA32F, gl.RGBA, gl.FLOAT, la);
    this.tLightB = tex(W, H, gl.RGBA32F, gl.RGBA, gl.FLOAT, lb);
    this.tLamp = tex(LAMP_W, H, gl.R32F, gl.RED, gl.FLOAT, maps.lamp);
    this.tGrain = tex(256, 256, gl.R32F, gl.RED, gl.FLOAT, grain);
    // empty layer stand-in
    this.tNone = tex(1, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    // layer textures (filled from canvases each frame)
    this.tLayer = {};
    for (const k of ['albedo', 'emissive', 'smoke', 'shadow', 'overlay']) this.tLayer[k] = tex(0);

    // palette LUT (x = blue, y = green, z = red)
    const n3 = LEVELS ** 3, lut = new Uint8Array(n3 * 4);
    for (let i = 0; i < n3; i++) { lut[i * 4] = LUT_R[i]; lut[i * 4 + 1] = LUT_G[i]; lut[i * 4 + 2] = LUT_B[i]; lut[i * 4 + 3] = 255; }
    this.tLut = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_3D, this.tLut);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, LEVELS, LEVELS, LEVELS, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut);

    // bloom ping-pong targets (half floats keep faint glows smooth)
    const hf = !!gl.getExtension('EXT_color_buffer_float');
    this.bloomTargets = [0, 1].map(() => {
      const t = hf ? tex(BW, BH, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, null) : tex(BW, BH, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('bloom framebuffer incomplete');
      return { t, fb };
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    gl.useProgram(this.main.p);
    const u = this.main.u;
    ['A', 'E', 'S', 'SH', 'O', 'bloom', 'lightA', 'lightB', 'lamp', 'grainT', 'lut'].forEach((name, i) => gl.uniform1i(u[name], i));
    gl.uniform1fv(u.bayer, BAYER4);
    gl.useProgram(this.down.p); gl.uniform1i(this.down.u.E, 0);
    gl.useProgram(this.blur.p); gl.uniform1i(this.blur.u.src, 0);
    if (gl.getError() !== gl.NO_ERROR) throw new Error('GL setup error');
  }

  _upload(unit, key, canvas) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, this.tLayer[key]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  }
  _bind(unit, t, target) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(target || gl.TEXTURE_2D, t);
  }

  // layers: renderer layers; p: per-frame parameters.
  render(layers, p) {
    const gl = this.gl;
    const use = (k) => layers[k].used;
    const useE = use('emissive');
    const bloomOn = p.bloom && useE;

    if (useE) this._upload(1, 'emissive', layers.emissive.canvas);
    if (bloomOn) {
      gl.viewport(0, 0, BW, BH);
      const [a, b] = this.bloomTargets;
      gl.useProgram(this.down.p);
      this._bind(0, this.tLayer.emissive);
      gl.bindFramebuffer(gl.FRAMEBUFFER, a.fb);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.useProgram(this.blur.p);
      let src = a, dst = b;
      for (const [dx, dy, r] of [[1, 0, 4], [0, 1, 4], [1, 0, 3], [0, 1, 3]]) {
        gl.uniform2i(this.blur.u.dir, dx, dy);
        gl.uniform1i(this.blur.u.r, r);
        this._bind(0, src.t);
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        [src, dst] = [dst, src];
      }
      this.bloomResult = src.t;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    gl.viewport(0, 0, RW, RH);
    gl.useProgram(this.main.p);
    this._upload(0, 'albedo', layers.albedo.canvas);
    if (!useE) this._bind(1, this.tNone);
    const slots = [['smoke', 2], ['shadow', 3], ['overlay', 4]];
    for (const [k, unit] of slots) {
      if (use(k)) this._upload(unit, k, layers[k].canvas);
      else this._bind(unit, this.tNone);
    }
    this._bind(5, bloomOn ? this.bloomResult : this.tNone);
    this._bind(6, this.tLightA); this._bind(7, this.tLightB); this._bind(8, this.tLamp); this._bind(9, this.tGrain);
    this._bind(10, this.tLut, gl.TEXTURE_3D);

    const u = this.main.u;
    gl.uniform1i(u.useE, useE ? 1 : 0); gl.uniform1i(u.useS, use('smoke') ? 1 : 0);
    gl.uniform1i(u.useSH, use('shadow') ? 1 : 0); gl.uniform1i(u.useO, use('overlay') ? 1 : 0);
    gl.uniform1i(u.bloomOn, bloomOn ? 1 : 0); gl.uniform1i(u.limited, p.limited ? 1 : 0);
    gl.uniform1f(u.li, p.li); gl.uniform1f(u.ni, p.ni); gl.uniform1f(u.ti, p.ti); gl.uniform1f(u.wi, p.wi);
    gl.uniform1f(u.bright, p.bright); gl.uniform1f(u.grainAmt, p.grainAmt); gl.uniform1f(u.dither, p.dither);
    gl.uniform1f(u.bloomK, p.bloomK); gl.uniform1f(u.haze, p.haze);
    gl.uniform1i(u.sway, p.sway); gl.uniform1i(u.gOff, p.gOff);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return this.canvas;
  }
}
