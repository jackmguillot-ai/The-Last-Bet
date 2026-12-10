// Damped springs that hold at any frame rate. A spring stepped once per
// frame with explicit Euler goes unstable when the frame is long next to
// its stiffness: past that point every step overshoots further than the
// last, the sign flips each frame, and a finger or an arm snaps between two
// poses at the frame rate (a flashing hand). So each step is cut into
// substeps short enough for the spring: the same motion at 20, 60 or 144
// frames a second.

// how many substeps a frame of dt needs for stiffness K and damping D
export function substeps(dt, K, D) {
  const h = Math.min(0.35 / Math.sqrt(Math.max(K, 1e-6)), 0.5 / Math.max(D, 1e-6), 1 / 60);
  return Math.max(1, Math.min(64, Math.ceil(dt / h)));
}

// a scalar spring: s = { x, v } toward target; returns s.x
export function springS(s, target, dt, K, D) {
  if (!(dt > 0)) return s.x;
  const n = substeps(dt, K, D), h = dt / n;
  let x = s.x, v = s.v;
  for (let i = 0; i < n; i++) { v += ((target - x) * K - v * D) * h; x += v * h; }
  if (!Number.isFinite(x + v)) { x = target; v = 0; }
  s.x = x; s.v = v;
  return x;
}

// a vector spring (THREE.Vector3 p and v) toward target; returns p
export function springVec(p, v, target, dt, K, D) {
  if (!(dt > 0)) return p;
  const n = substeps(dt, K, D), h = dt / n;
  let px = p.x, py = p.y, pz = p.z, vx = v.x, vy = v.y, vz = v.z;
  const tx = target.x, ty = target.y, tz = target.z;
  for (let i = 0; i < n; i++) {
    vx += ((tx - px) * K - vx * D) * h; vy += ((ty - py) * K - vy * D) * h; vz += ((tz - pz) * K - vz * D) * h;
    px += vx * h; py += vy * h; pz += vz * h;
  }
  if (!Number.isFinite(px + py + pz + vx + vy + vz)) { px = tx; py = ty; pz = tz; vx = vy = vz = 0; }
  p.set(px, py, pz); v.set(vx, vy, vz);
  return p;
}
