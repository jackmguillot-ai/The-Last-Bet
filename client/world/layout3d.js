// The room in metres. y is up, the dealer stands at -z, you sit at +z.
// Screen left is -x. Every 3D system places itself from these numbers.
export const ROOM = { x0: -3.4, x1: 3.4, z0: -3.0, z1: 2.4, h: 3.1 };
// felt ellipse (inside the rail), table top height, rail width
export const TABLE = { rx: 0.95, rz: 0.75, top: 0.78, rail: 0.14 };
// seat angles on the table ellipse (degrees; 90 = you, 270 = the dealer)
export const SLOT_ANG = { ME: 90, NL: 200, ML: 222, FL: 245, FR: 295, MR: 318, NR: 340 };
export const DEALER_Z = -(TABLE.rz + TABLE.rail + 0.2);
export const LAMP_POS = [0, 2.05, -0.12];

const rad = (d) => (d * Math.PI) / 180;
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
