// The room in metres. y is up, the dealer stands at -z. Screen left is -x.
// Every 3D system places itself from these numbers. This module is plain
// maths (no three.js), so the table-state views can share it.
export const ROOM = { x0: -3.4, x1: 3.4, z0: -3.0, z1: 2.4, h: 3.1 };
// felt ellipse (inside the rail), table top height, rail width
export const TABLE = { rx: 1.15, rz: 0.95, top: 0.78, rail: 0.14 };
export const DEALER_ANG = 270;
export const DEALER_Z = -(TABLE.rz + TABLE.rail + 0.2);
export const LAMP_POS = [0, 2.05, -0.06];

const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

// The chairs around the table. The dealer has the far end; the seats share
// the rest of the rail equally (by distance along it, not by angle, so the
// ends of the oval are as roomy as its sides). Seat k sits at SLOT_ANG['S'+k];
// SLOT_ANG.ME is whichever chair is yours (or the one you stand behind).
// setSeatLayout() rewrites this table in place when the seat count or your
// chair changes; everything else just reads it.
export const SLOT_ANG = { ME: 90 };
let layoutKey = '';

// cumulative arc length around the seat ellipse, sampled once
const SEAT_RX = TABLE.rx + TABLE.rail + 0.12, SEAT_RZ = TABLE.rz + TABLE.rail + 0.12;
const ARC_N = 720;
const arc = (() => {
  const s = new Float64Array(ARC_N + 1);
  let px = Math.cos(rad(DEALER_ANG)) * SEAT_RX, pz = Math.sin(rad(DEALER_ANG)) * SEAT_RZ;
  for (let i = 1; i <= ARC_N; i++) {
    const a = rad(DEALER_ANG + (i / ARC_N) * 360);
    const x = Math.cos(a) * SEAT_RX, z = Math.sin(a) * SEAT_RZ;
    s[i] = s[i - 1] + Math.hypot(x - px, z - pz);
    px = x; pz = z;
  }
  return s;
})();
// the angle a fraction f (0..1) of the way round from the dealer
function angleAtFraction(f) {
  const target = f * arc[ARC_N];
  let lo = 0, hi = ARC_N;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (arc[mid] < target) lo = mid; else hi = mid; }
  const k = (target - arc[lo]) / Math.max(1e-9, arc[hi] - arc[lo]);
  return (DEALER_ANG + ((lo + k) / ARC_N) * 360) % 360;
}

// angle (degrees) of absolute seat `seat` at a table of `seats` chairs
export function seatAngle(seat, seats) {
  return angleAtFraction((seat + 1) / (seats + 1));
}

export function setSeatLayout(seats, meSeat) {
  const key = seats + ':' + meSeat;
  if (key === layoutKey) return;
  layoutKey = key;
  for (const k of Object.keys(SLOT_ANG)) delete SLOT_ANG[k];
  for (let s = 0; s < seats; s++) SLOT_ANG['S' + s] = seatAngle(s, seats);
  SLOT_ANG.ME = seatAngle(Math.min(meSeat, seats - 1), seats);
}
setSeatLayout(6, 0);

// a point on the rail's outer edge, pushed out by `out` metres, and the
// direction a seated character there faces (toward the table)
export function seatFrame(angleDeg, out = 0.12) {
  const a = rad(angleDeg);
  const rx = TABLE.rx + TABLE.rail, rz = TABLE.rz + TABLE.rail;
  let nx = Math.cos(a) / rx, nz = Math.sin(a) / rz;
  const nl = Math.hypot(nx, nz); nx /= nl; nz /= nl;
  const x = Math.cos(a) * rx + nx * out, z = Math.sin(a) * rz + nz * out;
  return { x, z, nx, nz, ry: Math.atan2(-nx, -nz) };
}
// a point on the felt between a seat and the middle (t = 0 at the rail)
export function feltPoint(angleDeg, t) {
  const a = rad(angleDeg);
  const k = 1 - t;
  return { x: Math.cos(a) * TABLE.rx * k * 0.92, z: Math.sin(a) * TABLE.rz * k * 0.92 };
}
// where a seat's cards lie: a point on the felt in front of the seat, and
// the turn that squares a card to the player (its +z toward them)
export function cardFrame(angleDeg) {
  const f = seatFrame(angleDeg);
  // in from the rail by a forearm's reach, along the seat's own facing
  const rimX = f.x - f.nx * (0.12 + TABLE.rail), rimZ = f.z - f.nz * (0.12 + TABLE.rail);
  return { x: rimX - f.nx * 0.31, z: rimZ - f.nz * 0.31, ry: f.ry + Math.PI, nx: f.nx, nz: f.nz };
}
// Height of the table's surface under world point (x, z): the felt, the brass
// bead at its edge, then the padded rail (a rounded cushion that stands about
// 7 cm proud of the felt). Off the table: -Infinity. Matches bar.js's table.
export function tableSurfaceY(x, z) {
  const { rx, rz, rail, top } = TABLE;
  const a = Math.atan2(z / rz, x / rx);
  const ex = Math.cos(a) * rx, ez = Math.sin(a) * rz;
  // outward normal of the ellipse at that point, and how far past the felt we are
  let nx = Math.cos(a) / rx, nz = Math.sin(a) / rz;
  const nl = Math.hypot(nx, nz); nx /= nl; nz /= nl;
  const d = (x - ex) * nx + (z - ez) * nz;
  if (d <= 0) return top;
  if (d <= 0.004) return top + 0.008;
  if (d > rail + 0.004) return -Infinity;
  const c = Math.max(-1, Math.min(1, (d - 0.004 - rail / 2) / (rail / 2)));
  return top + 0.02 + Math.sqrt(1 - c * c) * 0.05;
}
export { deg as toDeg };
