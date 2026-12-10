// Environment blueprint: node tools/blender/export-env.cjs  (needs the dev
// server on :8080). Writes tools/blender/blueprints/env/{env.json,tex*.png}.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const OUT = path.join(__dirname, 'blueprints', 'env');
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage();
  p.on('pageerror', (e) => console.log('pageerror:', e.message));
  await p.goto('http://localhost:8080/client/dev/env-export.html');
  await p.waitForFunction(() => window.done, null, { timeout: 300000 });
  const r = await p.evaluate(() => window.result);
  for (const t of r.textures) { fs.writeFileSync(path.join(OUT, t.id + '.png'), Buffer.from(t.png.split(',')[1], 'base64')); delete t.png; }
  fs.writeFileSync(path.join(OUT, 'env.json'), JSON.stringify(r));
  console.log('lights', JSON.stringify(r.lights));
  console.log('static meshes', r.meshes.length, 'kept live', r.kept.length, 'materials', r.materials.length, 'textures', r.textures.length);
  const live = {}; for (const k of r.kept) live[k.path.split('/').slice(0, 2).join('/') + ':' + k.type + (k.dyn ? ':dyn' : '')] = (live[k.path.split('/').slice(0, 2).join('/') + ':' + k.type + (k.dyn ? ':dyn' : '')] || 0) + 1;
  console.log(live);
  await b.close();
})();
