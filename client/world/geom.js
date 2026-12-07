// Geometry builders for the bar's props: turned (lathe) profiles, profiles
// swept around ellipses (the table rail), rounded boxes, extruded outlines,
// and sculpted (SDF) props meshed to static polygons.
import * as THREE from '../vendor/three/three.module.js';
import { meshSculpt } from './sculpt.js';
import { geometryFrom, sculptMaterial } from './materials.js';

// profile: [[r, y], ...] bottom to top
export function lathe(profile, segs = 24, phiLen = Math.PI * 2) {
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(0.0001, r), y));
  const g = new THREE.LatheGeometry(pts, segs, 0, phiLen);
  g.computeVertexNormals();
  return g;
}

// Sweep a closed 2D profile ([[out, up], ...], counter-clockwise seen from
// the front) around an ellipse (rx, rz) in the xz plane at height y.
export function sweepEllipse(profile, rx, rz, y, segs = 128) {
  const pos = [], nrm = [], uv = [], idx = [];
  const n = profile.length;
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const cx = Math.cos(a) * rx, cz = Math.sin(a) * rz;
    // outward normal of the ellipse
    let nx = Math.cos(a) / rx, nz = Math.sin(a) / rz;
    const nl = Math.hypot(nx, nz); nx /= nl; nz /= nl;
    for (let j = 0; j <= n; j++) {
      const p = profile[j % n];
      pos.push(cx + nx * p[0], y + p[1], cz + nz * p[0]);
      uv.push(i / segs * 24, j / n);
      nrm.push(0, 1, 0);
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < n; j++) {
    const a = i * (n + 1) + j, b = a + n + 1;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// box with rounded edges (r) built by pushing a subdivided box onto an
// inner box's surface
export function roundedBox(w, h, d, r = 0.01, seg = 3) {
  const g = new THREE.BoxGeometry(w, h, d, seg * 2 + 1, seg * 2 + 1, seg * 2 + 1);
  const p = g.attributes.position, n = g.attributes.normal;
  const hx = w / 2 - r, hy = h / 2 - r, hz = d / 2 - r;
  const v = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    c.set(Math.max(-hx, Math.min(hx, v.x)), Math.max(-hy, Math.min(hy, v.y)), Math.max(-hz, Math.min(hz, v.z)));
    const dir = v.clone().sub(c);
    if (dir.lengthSq() < 1e-12) dir.fromBufferAttribute(n, i);
    dir.normalize();
    p.setXYZ(i, c.x + dir.x * r, c.y + dir.y * r, c.z + dir.z * r);
    n.setXYZ(i, dir.x, dir.y, dir.z);
  }
  return g;
}

export function extrude(shapePts, depth, bevel = 0.003) {
  const s = new THREE.Shape(shapePts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 16 });
  g.translate(0, 0, -depth / 2);
  return g;
}

// a tube along points (pipes, cords, neon strokes)
export function tube(points, radius, segs = 32, radial = 8, closed = false) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])), closed, 'centripetal');
  return new THREE.TubeGeometry(curve, segs, radius, radial, closed);
}

// a sculpt (SDF) meshed to a static mesh; a generator (yields to the frame pump)
export function* sculptMesh(sc, min, max, h, { castShadow = true, receiveShadow = true } = {}) {
  const g = yield* meshSculpt(sc, min, max, h);
  const mesh = new THREE.Mesh(geometryFrom(g, { skinned: false }), sculptMaterial({ skinned: false }));
  mesh.castShadow = castShadow; mesh.receiveShadow = receiveShadow;
  return mesh;
}

export function std(opts) { return new THREE.MeshStandardMaterial(opts); }
// emissive (glows past the bloom threshold); colour values may exceed 1
export function glow(r, g, b) {
  const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), toneMapped: false });
  m.fog = false;
  return m;
}

export function place(obj, x, y, z, ry = 0, s = 1) {
  obj.position.set(x, y, z);
  obj.rotation.y = ry;
  if (s !== 1) obj.scale.setScalar(s);
  return obj;
}

export function shadowed(obj, cast = true, receive = true) {
  obj.traverse((o) => { if (o.isMesh) { o.castShadow = cast; o.receiveShadow = receive; } });
  return obj;
}
