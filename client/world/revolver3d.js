// The revolver, assembled from its working parts (props3d.js: chamberFrame,
// chamberCrane, chamberCylinder, chamberHammer) so the same gun serves THE
// CHAMBER and the executions: the cylinder can swing out on its crane and
// turn, the hammer can go back. Gun space: barrel +x, the gun's "up" is -z,
// its width is y (centre plane y = GYC).
import * as THREE from '../vendor/three/three.module.js';
import { geometryFrom, sculptMaterial } from './materials.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const GYC = 0.012;
export const CRANE_AT = V(0, GYC + 0.0085, 0.034), CYL_IN_CRANE = V(0.0105, -0.0085, -0.023);
export const HAMMER_AT = V(-0.022, GYC, 0.008), HAMMER_BACK = 0.75;
export const CH_R = 0.011;          // chambers' distance from the cylinder's axis
export const CYL_REAR = -0.021;     // the cylinder's back face (its own x)

export function buildRevolver(builder, prio = 8) {
  const root = new THREE.Group();
  const crane = new THREE.Group(); crane.position.copy(CRANE_AT); root.add(crane);
  const cylG = new THREE.Group(); cylG.position.copy(CYL_IN_CRANE); crane.add(cylG);
  const hammer = new THREE.Group(); hammer.position.copy(HAMMER_AT); root.add(hammer);
  const part = (name, parent) => builder.prop(name, prio).then((geo) => {
    const m = new THREE.Mesh(geometryFrom(geo, { skinned: false }), sculptMaterial({ skinned: false }));
    m.castShadow = true; m.receiveShadow = true;
    parent.add(m);
    return m;
  });
  const ready = Promise.all([part('chamberFrame', root), part('chamberCrane', crane), part('chamberCylinder', cylG), part('chamberHammer', hammer)]);
  return { root, crane, cylG, hammer, ready };
}
