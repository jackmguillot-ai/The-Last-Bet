// Blueprints for the Blender pipeline: runs the original sculptor (the old
// designs) at a fine resolution and writes every part of every character and
// prop as raw arrays + a JSON header, for tools/blender/*.py to rebuild.
//   node tools/blender/export-blueprints.mjs [ids...]
import fs from 'fs';
import path from 'path';
import { buildCharacter, BONE_NAMES, setAnatomy } from '../../client/world/anatomy.js';
import { parseLBA } from '../../client/world/anatGrid.js';
import { meshSculpt, runNow } from '../../client/world/sculpt.js';
import { PROPS } from '../../client/world/props3d.js';

import { CHARACTERS, DEALER_LOOK } from '../../shared/characters.js';

const OUT = path.resolve('tools/blender/blueprints');
fs.mkdirSync(OUT, { recursive: true });
const only = process.argv.slice(2);
const Q = Number(process.env.BP_Q || 0.7); // finer than the game's own q=1

function writeGeo(base, g) {
  const parts = {};
  for (const k of ['pos', 'nrm', 'col', 'mat', 'skin', 'weight', 'index']) {
    if (!g[k]) continue;
    const a = k === 'index' ? Uint32Array.from(g[k]) : k === 'skin' ? Uint16Array.from(g[k]) : Float32Array.from(g[k]);
    fs.writeFileSync(`${base}.${k}.bin`, Buffer.from(a.buffer));
    parts[k] = a.constructor.name;
  }
  return { count: g.count, arrays: parts };
}

const jobs = [];
for (const c of CHARACTERS) jobs.push({ id: c.id, look: c.look });
jobs.push({ id: 'dealer', look: DEALER_LOOK });
for (const j of jobs) {
  if (only.length && !only.includes(j.id)) continue;
  const t = Date.now();
  // the real anatomy (tools/blender/mh.py), when it has been built
  const lba = path.join(OUT, 'char_' + j.id, 'anat.lba');
  const anat = fs.existsSync(lba) && !process.env.BP_OLD ? parseLBA(fs.readFileSync(lba)) : null;
  setAnatomy(j.id, anat);
  const b = runNow(buildCharacter(j.id, j.look, Q, true));
  const dir = path.join(OUT, 'char_' + j.id); fs.mkdirSync(dir, { recursive: true });
  const meta = { kind: 'character', id: j.id, q: Q, bones: BONE_NAMES, J: b.J, eyeC: b.eyeC, hand: b.hand, spec: b.spec, anat: anat ? anat.info : null, parts: [], trans: [], monocle: null };
  for (const p of b.parts) meta.parts.push({ name: p.name, ...writeGeo(path.join(dir, p.name), p.geo) });
  b.trans.forEach((tr, i) => meta.trans.push({ name: 'trans' + i, kind: tr.kind, opacity: tr.opacity, ...writeGeo(path.join(dir, 'trans' + i), tr.geo) }));
  if (b.monocle) meta.monocle = { name: 'monocle', ...writeGeo(path.join(dir, 'monocle'), b.monocle) };
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, (k, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v)));
  console.log(j.id, meta.parts.map((p) => p.name + ':' + p.count).join(' '), Date.now() - t, 'ms');
}
for (const name of Object.keys(PROPS)) {
  if (only.length && !only.includes(name)) continue;
  const t = Date.now();
  const p = PROPS[name]();
  const h = p.h * Number(process.env.BP_PQ || 0.6);
  const g = runNow(meshSculpt(p.sc, p.min, p.max, h));
  const dir = path.join(OUT, 'prop_' + name); fs.mkdirSync(dir, { recursive: true });
  const meta = { kind: 'prop', id: name, min: p.min, max: p.max, h: p.h, parts: [{ name: 'main', ...writeGeo(path.join(dir, 'main'), g) }] };
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta));
  console.log(name, g.count, Date.now() - t, 'ms');
}
