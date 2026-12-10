// Bundles the whole client into ONE self-contained HTML file: dist/the-last-bet.html
// (JS modules bundled by esbuild, CSS inlined, fonts embedded as data URIs).
// Usage: npm run build:html
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

const js = (await build({
  entryPoints: [join(root, 'client/main.js')],
  bundle: true, format: 'esm', minify: true, write: false, target: 'es2020', legalComments: 'none',
})).outputFiles[0].text;

// the model-sculpting worker: bundled on its own and inlined as a string,
// started from a Blob (world/builder.js), so it works from file:// too
const worker = (await build({
  entryPoints: [join(root, 'client/world/buildWorker.js')],
  bundle: true, format: 'iife', minify: true, write: false, target: 'es2020', legalComments: 'none',
})).outputFiles[0].text;
const workerTag = `<script>window.__LB_WORKER=${JSON.stringify(worker).replace(/<\/script/gi, '<\\/script')};</script>`;

// the Blender-built assets (client/assets: .lbm meshes and .webp maps),
// inlined as base64 so the one file carries every model and texture
const assetDir = join(root, 'client/assets');
const assets = {};
if (existsSync(assetDir)) for (const f of readdirSync(assetDir)) if (/\.(lbm|webp)$/.test(f)) assets[f] = readFileSync(join(assetDir, f)).toString('base64');
const assetTag = `<script>window.__LB_ASSETS=${JSON.stringify(assets)};</script>`;

let css = read('css/style.css').replace(/url\('\.\.\/(assets\/fonts\/[^']+\.woff2)'\)/g, (_, p) =>
  `url(data:font/woff2;base64,${readFileSync(join(root, p)).toString('base64')})`);

let html = read('index.html')
  .replace(/\s*<link rel="preload"[^>]*>/g, '')
  .replace(/<link rel="stylesheet" href="css\/style.css">/, () => `<style>\n${css}\n</style>`)
  .replace(/<script type="module" src="client\/main.js"><\/script>/, () => `${assetTag}\n${workerTag}\n<script type="module">\n${js.replace(/<\/script/gi, '<\\/script')}\n</script>`);

if (/src="client\/|href="css\//.test(html)) throw new Error('unresolved local reference left in HTML');
mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, 'dist/the-last-bet.html'), html);
console.log('dist/the-last-bet.html', (html.length / 1024).toFixed(0) + ' KB', Object.keys(assets).length + ' assets');
