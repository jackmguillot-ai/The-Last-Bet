// Materials for sculpted models. One physically based material reads the
// per-vertex colour and a per-vertex material triple baked by the sculptor:
//   x = roughness, y = sheen (cloth: soft bright rim at grazing angles),
//   z = subsurface (skin: light bleeds warm through thin parts and shadow).
import * as THREE from '../vendor/three/three.module.js';

export function sculptMaterial({ skinned = true, transparent = false, opacity = 1, side = THREE.FrontSide } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, transparent, opacity, side });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aMat;\nvarying vec3 vMat;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat = aMat;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMat;')
      // where a sculpted fold's vertex normals face apart, the interpolated
      // normal passes through zero and normalize() gives NaN; a NaN pixel is
      // then smeared by the bloom into a black block. Fall back to the view.
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        if (!(dot(vNormal, vNormal) > 1e-12) || any(isnan(normal))) { normal = vec3(0.0, 0.0, 1.0); nonPerturbedNormal = normal; }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vMat.x, 0.04, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vMat.x < 0.3 && vMat.z < 0.05 && vMat.y < 0.05 ? 0.35 : 0.0;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          // cloth sheen: a soft light-coloured rim where the weave turns away
          float fres = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 3.0);
          reflectedLight.indirectDiffuse += vMat.y * fres * 0.35 * diffuseColor.rgb * (reflectedLight.directDiffuse + 0.15);
          // subsurface: skin never goes fully grey in shadow; it glows warm
          reflectedLight.indirectDiffuse += vMat.z * diffuseColor.rgb * vec3(0.16, 0.035, 0.025) * (0.25 + length(reflectedLight.directDiffuse));
          reflectedLight.directDiffuse *= mix(vec3(1.0), vec3(1.06, 0.96, 0.92), vMat.z * 0.6);
        }`);
  };
  m.customProgramCacheKey = () => 'sculpt' + (skinned ? 1 : 0);
  return m;
}

// sRGB colour from the sculptor -> linear, for the vertex colour attribute
export function toLinear(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }

// sculptor output -> BufferGeometry (skinned if it has bones)
export function geometryFrom(g, { skinned = true } = {}) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(g.pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(g.nrm, 3));
  const col = new Float32Array(g.col.length);
  for (let i = 0; i < col.length; i++) col[i] = toLinear(Math.max(0, Math.min(1, g.col[i])));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aMat', new THREE.BufferAttribute(g.mat, 3));
  if (skinned) {
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(g.skin, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(g.weight, 4));
  }
  geo.setIndex(new THREE.BufferAttribute(g.index, 1));
  geo.computeBoundingSphere();
  return geo;
}
