// Materials for sculpted models. One physically based material reads the
// per-vertex colour and a per-vertex material triple baked by the sculptor:
//   x = roughness, y = sheen (cloth: soft bright rim at grazing angles),
//   z = subsurface (skin: light bleeds warm through thin parts and shadow).
import * as THREE from '../vendor/three/three.module.js';

export function sculptMaterial({ skinned = true, transparent = false, opacity = 1, side = THREE.FrontSide } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, transparent, opacity, side });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aMat;\nattribute float aDead;\nvarying vec3 vMat;\nvarying float vDead;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat = aMat; vDead = aDead;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMat;\nvarying float vDead;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float dead = clamp(vDead, 0.0, 1.0);
          float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
          diffuseColor.rgb = mix(diffuseColor.rgb, lum * vec3(0.8, 0.92, 0.76) * 0.95, dead * 0.85);
        }`)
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
          reflectedLight.indirectDiffuse += vMat.z * (1.0 - 0.85 * clamp(vDead, 0.0, 1.0)) * diffuseColor.rgb * vec3(0.16, 0.035, 0.025) * (0.25 + length(reflectedLight.directDiffuse));
          reflectedLight.directDiffuse *= mix(vec3(1.0), vec3(1.06, 0.96, 0.92), vMat.z * 0.6 * (1.0 - clamp(vDead, 0.0, 1.0)));
        }`);
  };
  m.customProgramCacheKey = () => 'sculpt' + (skinned ? 1 : 0);
  return m;
}

// The Blender assets' material: the same light model as sculptMaterial, but
// colour, normal and roughness/sheen/subsurface/AO come from baked maps.
// Wounds (damage.js, gore.js) still paint the vertex colour and material:
// where aOver > 0 they win over the maps.
export function texturedMaterial(maps, { skinned = true, transparent = false, opacity = 1, side = THREE.FrontSide } = {}) {
  const m = new THREE.MeshStandardMaterial({ map: maps.a, normalMap: maps.n, normalScale: new THREE.Vector2(1, -1), vertexColors: true, roughness: 1, metalness: 0, transparent, opacity, side });
  m.userData.maps = maps;
  // material map layout: 1 = RGBA (rough, sheen, subsurface, AO);
  // 2 = RGB (rough, AO, subsurface), sheen from the vertex attribute
  const m2 = maps.mfmt === 2;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.mMap = { value: maps.m };
    if (m2) sh.fragmentShader = '#define MFMT2\n' + sh.fragmentShader;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aMat;\nattribute float aOver;\nattribute float aDead;\nvarying vec3 vMat;\nvarying float vOver;\nvarying float vDead;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat = aMat; vOver = aOver; vDead = aDead;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D mMap;\nvarying vec3 vMat;\nvarying float vOver;\nvarying float vDead;\nvec4 mTex;')
      // the map is the albedo; the vertex colour only where a wound painted
      // it; the brought-back (damage.js aDead) gone the grey-green of a corpse
      .replace('#include <color_fragment>', `mTex = texture2D(mMap, vMapUv);
        {
          float dead = clamp(vDead, 0.0, 1.0);
          float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
          diffuseColor.rgb = mix(diffuseColor.rgb, lum * vec3(0.8, 0.92, 0.76) * 0.95, dead * 0.85);
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, vColor.rgb, clamp(vOver, 0.0, 1.0));`)
      .replace('#include <map_fragment>', `#ifdef USE_MAP
        vec4 sampledDiffuseColor = texture2D(map, vMapUv);
        diffuseColor *= sampledDiffuseColor;
      #endif`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        if (!(dot(vNormal, vNormal) > 1e-12) || any(isnan(normal))) { normal = vec3(0.0, 0.0, 1.0); nonPerturbedNormal = normal; }`)
      .replace('#include <roughnessmap_fragment>', `
        #ifdef MFMT2
          vec3 surf = mix(vec3(mTex.r, vMat.y, mTex.b), vMat, clamp(vOver, 0.0, 1.0));
          float mAO = mTex.g;
        #else
          vec3 surf = mix(mTex.rgb, vMat, clamp(vOver, 0.0, 1.0));
          float mAO = mTex.a;
        #endif
        float roughnessFactor = clamp(surf.x, 0.04, 1.0);`)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = surf.x < 0.3 && surf.z < 0.05 && surf.y < 0.05 ? 0.35 : 0.0;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          float ao = mix(mAO, 1.0, clamp(vOver, 0.0, 1.0));
          reflectedLight.indirectDiffuse *= ao;
          float fres = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 3.0);
          reflectedLight.indirectDiffuse += surf.y * fres * 0.35 * diffuseColor.rgb * (reflectedLight.directDiffuse + 0.15);
          reflectedLight.indirectDiffuse += surf.z * (1.0 - 0.85 * clamp(vDead, 0.0, 1.0)) * diffuseColor.rgb * vec3(0.16, 0.035, 0.025) * (0.25 + length(reflectedLight.directDiffuse));
          reflectedLight.directDiffuse *= mix(vec3(1.0), vec3(1.06, 0.96, 0.92), surf.z * 0.6 * (1.0 - clamp(vDead, 0.0, 1.0)));
        }`);
  };
  m.customProgramCacheKey = () => 'tex' + (skinned ? 1 : 0) + (transparent ? 't' : '') + (m2 ? 'm2' : '');
  return m;
}

// a prop's material: its baked maps when it was built in Blender, else the
// sculptor's vertex colours (one material per set of maps, shared)
export function propMaterial(geo) {
  if (!geo.maps) return sculptMaterial({ skinned: false });
  if (!geo.maps.__mat) Object.defineProperty(geo.maps, '__mat', { value: texturedMaterial(geo.maps, { skinned: false }), enumerable: false });
  return geo.maps.__mat;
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
  if (g.uv) geo.setAttribute('uv', new THREE.BufferAttribute(g.uv, 2));
  geo.setAttribute('aOver', new THREE.BufferAttribute(new Float32Array(g.count || g.pos.length / 3), 1));
  // (always there, so no other program's stray generic value is read for it)
  geo.setAttribute('aDead', new THREE.BufferAttribute(new Float32Array(g.count || g.pos.length / 3), 1));
  if (skinned && g.skin) {
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(g.skin, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(g.weight, 4));
  }
  geo.setIndex(new THREE.BufferAttribute(g.index, 1));
  geo.computeBoundingSphere();
  return geo;
}

// After a wound paints the vertex colours: where they moved away from the
// original, the vertex colour wins over the baked maps (aOver), so blood,
// raw flesh and bone show on a Blender-textured model as on a sculpted one.
export function syncOver(geo, origColor) {
  const a = geo.attributes.aOver;
  if (!a) return;
  const C = geo.attributes.color.array, O = origColor, A = a.array;
  for (let i = 0, n = A.length; i < n; i++) {
    const d = Math.abs(C[i * 3] - O[i * 3]) + Math.abs(C[i * 3 + 1] - O[i * 3 + 1]) + Math.abs(C[i * 3 + 2] - O[i * 3 + 2]);
    A[i] = d > 0.004 ? Math.min(1, d * 6) : 0;
  }
  a.needsUpdate = true;
}
