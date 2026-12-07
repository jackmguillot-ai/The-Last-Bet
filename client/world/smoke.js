// Cigarette smoke: soft low-poly puffs (instanced icosahedra) that rise,
// curl, spread and thin out. Lit by the lamp: bright in its cone, dim and
// reddish out in the room. Drawn after the opaque scene with depth test
// so the cast and the table occlude it.
import * as THREE from '../vendor/three/three.module.js';
import { LAMP_POS } from './layout3d.js';

const MAX = 420;

const VS = `
attribute float aAlpha;
varying float vA; varying vec3 vW; varying vec3 vN;
void main() {
  vA = aAlpha;
  vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix * instanceMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const FS = `
uniform vec3 lampPos; uniform float lamp; uniform float density;
varying float vA; varying vec3 vW; varying vec3 vN;
void main() {
  vec3 d = lampPos - vW;
  float dist = length(d);
  // inside the lamp's cone (pointing down) smoke catches the light
  float cone = smoothstep(0.55, 0.9, dot(normalize(-d), vec3(0.0, -1.0, 0.0)));
  float lit = lamp * (0.15 + cone * 0.9) / (0.8 + dist * dist);
  vec3 c = vec3(0.85, 0.75, 0.66) * lit + vec3(0.06, 0.03, 0.03);
  // soft edges: thinner where the puff turns away
  float rim = abs(dot(vN, normalize(cameraPosition - vW)));
  gl_FragColor = vec4(c, vA * density * (0.25 + 0.75 * rim));
}`;

export class Smoke {
  constructor() {
    const geo = new THREE.IcosahedronGeometry(1, 1);
    this.alpha = new Float32Array(MAX);
    geo.setAttribute('aAlpha', new THREE.InstancedBufferAttribute(this.alpha, 1));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false,
      uniforms: { lampPos: { value: new THREE.Vector3(...LAMP_POS) }, lamp: { value: 1 }, density: { value: 1 } },
    });
    this.mesh = new THREE.InstancedMesh(geo, this.mat, MAX);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.renderOrder = 5;
    this.p = [];
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3(); this._v = new THREE.Vector3();
  }

  emit(pos, k = 1) {
    if (this.p.length >= MAX) this.p.shift();
    this.p.push({
      x: pos[0] ?? pos.x, y: pos[1] ?? pos.y, z: pos[2] ?? pos.z,
      vx: (Math.random() - 0.5) * 0.02, vy: 0.05 + Math.random() * 0.04, vz: (Math.random() - 0.5) * 0.02,
      r: 0.008 + Math.random() * 0.006, age: 0, life: 4 + Math.random() * 3, k, rot: Math.random() * 6, spin: (Math.random() - 0.5) * 0.6,
    });
  }

  update(dt, t, fx, density = 1) {
    const ps = this.p;
    for (const p of ps) {
      p.age += dt;
      // curl: a little turbulence that grows with age
      const tw = Math.min(1, p.age * 0.5);
      p.vx += (Math.sin(t * 1.3 + p.y * 9 + p.rot) * 0.012 + 0.002) * tw * dt;
      p.vz += Math.cos(t * 1.1 + p.x * 7 + p.rot) * 0.012 * tw * dt;
      p.vy *= 1 - dt * 0.12;
      // a puff thrown out fast (gun smoke) slows in the air
      if (p.drag) { const k = Math.max(0, 1 - dt * p.drag); p.vx *= k; p.vz *= k; p.vy = p.vy * k + 0.03 * dt; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.r += dt * 0.022;
      p.rot += p.spin * dt;
      // it pools under the ceiling
      if (p.y > 2.85) { p.y = 2.85; p.vy = 0; }
    }
    this.p = ps.filter((p) => p.age < p.life);
    const m = this.mesh;
    let n = 0;
    for (const p of this.p) {
      const a = Math.min(1, p.age * 2) * (1 - p.age / p.life);
      this._q.setFromAxisAngle(this._v.set(0.3, 1, 0.2).normalize(), p.rot);
      this._s.set(p.r * 1.2, p.r, p.r * 1.1);
      this._m.compose(this._v.set(p.x, p.y, p.z), this._q, this._s);
      m.setMatrixAt(n, this._m);
      this.alpha[n] = a * 0.07 * p.k;
      n++;
    }
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
    m.geometry.attributes.aAlpha.needsUpdate = true;
    this.mat.uniforms.lamp.value = fx.lamp;
    this.mat.uniforms.density.value = density;
  }
}
