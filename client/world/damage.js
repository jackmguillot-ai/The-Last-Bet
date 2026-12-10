// Damage: what the chamber leaves on a face it did not finish.
//
//   Stage 1 (one life gone): the bullet tore along the side of the head.
//     The cheek is slit open from the corner of the mouth back toward the
//     ear, the teeth showing through the gap; the ear on that side is gone,
//     a raw stump where it was; dried blood streaks down the jaw and neck.
//   Stage 2 (two gone): all of that, and the other side of the face as
//     well: the eye on that side is gone, the socket an empty black pit with
//     torn lids; the scalp is split open across the crown down to the bone;
//     the jaw hangs (the jaw's pose is in chamberRig.js) and the lower lip
//     is torn at one corner.
// It works like gore.woundHead: the model's own copy of its mesh is changed,
// and restore() puts the original back. Coordinates are the model's bind
// space; the head's sculpt origin is J.headC, the face toward +z.
import * as THREE from '../vendor/three/three.module.js';
import { syncOver } from './materials.js';
import { B } from './anatomy.js';
import { noise3, fbm3 } from './sculpt.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lin = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };

const C_HOLE = lin('#080000'), C_DARK = lin('#2a0003'), C_WET = lin('#5c000a'), C_RED = lin('#8a0814');
const C_RAW = lin('#a3333a'), C_DRY = lin('#3a0a08'), C_BONE = lin('#d2c2a2'), C_TOOTH = lin('#cdbf98');

const HEAD = new Set([B.head, B.jaw, B.hat]);
const EYE = { L: new Set([B.eyeL, B.lidL, B.lidLoL]), R: new Set([B.eyeR, B.lidR, B.lidLoR]) };

// distance from p to the segment a-b, and how far along it
function segDist(p, a, b) {
  const ab = b.clone().sub(a), t = clamp(p.clone().sub(a).dot(ab) / ab.lengthSq(), 0, 1);
  return { d: p.distanceTo(a.clone().addScaledVector(ab, t)), t };
}

// stage: 1 or 2; seed: per player; side: +1 = the model's left (+x) takes the
// first wound, -1 the right.
export function damageHead(model, stage, seed = 1, side = 1) {
  const geo = model.mesh.geometry;
  const orig = {};
  for (const k of ['position', 'normal', 'color', 'aMat', 'aOver']) { if (!geo.attributes[k]) continue; orig[k] = geo.attributes[k]; geo.setAttribute(k, orig[k].clone()); }
  const P = geo.attributes.position.array, Cc = geo.attributes.color.array, M = geo.attributes.aMat.array;
  const O = { P: orig.position.array, N: orig.normal.array };
  const si = geo.attributes.skinIndex.array, sw = geo.attributes.skinWeight.array;
  const n = P.length / 3;
  const J = model.built.J, eyeC = model.built.eyeC;
  const HC = V(...J.headC);
  const lf = (model.built.spec && model.built.spec.face && model.built.spec.face.longFace) || 1;
  const my = -0.056 * lf;
  const s = side >= 0 ? 1 : -1;
  const sd = seed * 1.37;
  const set = (i, c) => { Cc[i * 3] = c[0]; Cc[i * 3 + 1] = c[1]; Cc[i * 3 + 2] = c[2]; };
  const mixTo = (i, c, k) => { for (let j = 0; j < 3; j++) Cc[i * 3 + j] += (c[j] - Cc[i * 3 + j]) * k; };
  const wet = (i, k = 1) => { M[i * 3] += (0.12 - M[i * 3]) * k; M[i * 3 + 1] *= 1 - k; M[i * 3 + 2] *= 1 - k * 0.8; };
  const weightIn = (i, set_) => { let w = 0; for (let k = 0; k < 4; k++) if (set_.has(si[i * 4 + k])) w += sw[i * 4 + k]; return w; };
  const H = (x, y, z) => HC.clone().add(V(x, y, z));
  // ---- stage 1 on side s: the cheek slit, the ear gone, the streaks
  const corner = H(s * 0.026, my + 0.002, 0.074);
  const toEar = H(s * 0.066, -0.012, 0.012);
  const earC = H(s * 0.075, -0.004, -0.008);
  // ---- stage 2 on the other side: the eye, the scalp
  const o = -s;
  const eye = V(...eyeC[o > 0 ? 'L' : 'R']);
  const eyeSet = EYE[o > 0 ? 'L' : 'R'];
  const scalpA = H(o * 0.05, 0.085, 0.05), scalpB = H(-o * 0.02, 0.105, -0.06);
  const lipTear = H(o * 0.02, my - 0.012, 0.078);
  const q = V(), nn = V();
  for (let i = 0; i < n; i++) {
    const wh = weightIn(i, HEAD), we = weightIn(i, eyeSet);
    if (wh + we < 0.5) {
      // the neck and collar: dried streaks running down from the ear and cheek
      q.set(O.P[i * 3], O.P[i * 3 + 1], O.P[i * 3 + 2]);
      const dy = HC.y - 0.06 - q.y;
      if (dy > 0 && dy < 0.22 && q.x * s > 0.01 && q.z > HC.z - 0.04) {
        const lanes = Math.abs(Math.sin(q.x * 160 + sd)) ;
        const run = smooth(0.85, 0.97, lanes) * (1 - smooth(0.05, 0.22, dy)) * smooth(0.0, 0.03, q.x * s);
        if (run > 0.05) { mixTo(i, C_DRY, Math.min(0.85, run)); wet(i, run * 0.4); }
      }
      continue;
    }
    q.set(O.P[i * 3], O.P[i * 3 + 1], O.P[i * 3 + 2]);
    nn.set(O.N[i * 3], O.N[i * 3 + 1], O.N[i * 3 + 2]);
    const n1 = noise3(q.x * 140 + sd, q.y * 140, q.z * 140), n2 = fbm3(q.x * 260, q.y * 260 + sd, q.z * 260, 3);
    // --- the cheek torn open along the line from the mouth to the ear
    const c = segDist(q, corner, toEar);
    const wid = 0.0075 * (0.6 + 0.8 * Math.sin(c.t * Math.PI)) * (0.75 + 0.5 * n1);
    if (c.d < wid * 3.2 && q.x * s > 0.01) {
      const k = 1 - smooth(0, wid, c.d);
      const rim = Math.exp(-(((c.d - wid) / (wid * 0.45)) ** 2));
      // the gap: pressed in toward the teeth; its lips curled out
      q.addScaledVector(nn, -0.011 * k + 0.0025 * rim * (0.5 + n2));
      if (k > 0.25) set(i, n2 > 0.62 && c.t < 0.55 ? C_TOOTH : k > 0.7 ? C_HOLE : C_DARK);
      else if (rim > 0.3) set(i, n2 > 0.5 ? C_RAW : C_WET);
      else mixTo(i, C_RED, 0.55 * (1 - smooth(wid * 1.6, wid * 3.2, c.d)));
      wet(i, Math.max(k, rim));
    }
    // --- the ear: gone, a ragged stump against the skull
    const de = q.distanceTo(earC);
    if (de < 0.05 && q.x * s > 0.055) {
      const out = smooth(0.055, 0.07, q.x * s);          // how far it stood off the head
      if (out > 0) {
        // fold the ear's shell back down onto the side of the head
        const flat = HC.x + s * (0.066 + 0.003 * n1);
        q.x += (flat - q.x) * out * (1 - smooth(0.036, 0.05, de));
        q.y += (earC.y - q.y) * 0.35 * out;
      }
      const k = 1 - smooth(0.02, 0.042, de);
      if (k > 0) {
        set(i, n2 > 0.66 ? C_BONE : n1 > 0.4 ? C_RAW : C_WET);
        if (de < 0.012) set(i, C_HOLE);           // the canal
        wet(i, k);
      }
    }
    // the dried run down the jaw from the ear and the cheek
    if (q.x * s > 0.03 && q.y < earC.y && q.y > HC.y - 0.14 && q.z > HC.z - 0.03) {
      const lanes = Math.abs(Math.sin(q.z * 190 + sd * 3 + q.x * 40));
      const run = smooth(0.82, 0.96, lanes) * smooth(0.035, 0.06, q.x * s);
      if (run > 0.05) mixTo(i, C_DRY, run * 0.8);
    }
    if (stage >= 2) {
      // --- the eye gone: the ball sunk back into a black pit, the lids torn
      const dEye = q.distanceTo(eye);
      if (we > 0.3) {
        const k = clamp(we, 0, 1);
        q.lerp(eye.clone().add(V(0, 0, -0.012)), 0.75 * k);
        set(i, n2 > 0.7 ? C_WET : C_HOLE);
        wet(i, k);
      } else if (dEye < 0.03) {
        const k = 1 - smooth(0.012, 0.03, dEye);
        // the rim of the socket pressed in and ragged
        q.addScaledVector(nn, -0.006 * k * (0.6 + n1));
        set(i, k > 0.6 ? C_DARK : n2 > 0.5 ? C_RAW : C_WET);
        wet(i, k);
      } else if (dEye < 0.07 && q.y < eye.y) {
        // weeping down the cheek from it
        const lane = smooth(0.9, 0.98, Math.abs(Math.sin((q.x - eye.x) * 150 + sd)));
        mixTo(i, C_WET, lane * (1 - smooth(0.03, 0.07, dEye)) * 0.9);
      }
      // --- the scalp split across the crown
      const sc = segDist(q, scalpA, scalpB);
      const sw2 = 0.0055 * (0.7 + 0.6 * n1) * (0.5 + Math.sin(sc.t * Math.PI));
      if (sc.d < sw2 * 3.5 && q.y > HC.y + 0.04) {
        const k = 1 - smooth(0, sw2, sc.d);
        const rim = Math.exp(-(((sc.d - sw2) / (sw2 * 0.5)) ** 2));
        q.addScaledVector(nn, -0.008 * k + 0.003 * rim);
        if (k > 0.4) set(i, n2 > 0.45 ? C_BONE : C_DARK);
        else if (rim > 0.3) set(i, C_RAW);
        else mixTo(i, C_WET, 0.7 * (1 - smooth(sw2, sw2 * 3.5, sc.d)));
        wet(i, Math.max(k, rim) * 0.8);
      }
      // blood down the forehead from it
      if (q.z > HC.z + 0.03 && q.y > eye.y && q.y < HC.y + 0.09) {
        const lane = smooth(0.88, 0.97, Math.abs(Math.sin(q.x * 120 + sd * 2)));
        if (lane > 0.05 && (q.x - HC.x) * o > -0.03) mixTo(i, C_WET, lane * 0.85);
      }
      // --- the lower lip torn at the corner
      const dl = q.distanceTo(lipTear);
      if (dl < 0.012) { const k = 1 - smooth(0.003, 0.012, dl); q.addScaledVector(nn, -0.004 * k); set(i, k > 0.5 ? C_DARK : C_RAW); wet(i, k); }
    }
    P[i * 3] = q.x; P[i * 3 + 1] = q.y; P[i * 3 + 2] = q.z;
  }
  geo.computeVertexNormals();
  for (const k of ['position', 'color', 'aMat']) geo.attributes[k].needsUpdate = true;
  syncOver(geo, orig.color.array);
  return {
    stage,
    restore() { for (const k of Object.keys(orig)) geo.setAttribute(k, orig[k]); },
  };
}
