# Repack an asset's material map from RGBA (rough, sheen, subsurface, AO;
# the alpha is stored losslessly, so large) to lossy RGB (rough, AO,
# subsurface); sheen comes from the vertex attribute it was baked from.
# Marks the .lbm with mfmt=2. Idempotent.
#   blender-python tools/blender/repack_m.py [ids...]   (default: every asset)
import sys, os, json, gzip, struct
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lb
from lb import log, np
import bpy

ids = [a for a in sys.argv[1:] if not a.startswith('--')]
if not ids:
    ids = [f[:-4] for f in os.listdir(lb.OUT) if f.endswith('.lbm') and f != 'env.lbm']
lb.reset()
for aid in ids:
    path = os.path.join(lb.OUT, aid + '.lbm')
    raw = gzip.open(path).read()
    jl = struct.unpack('<I', raw[4:8])[0]
    meta = json.loads(raw[8:8 + jl])
    if (meta.get('mfmt') == 2 and meta.get('mhalf')) or 'm' not in meta.get('maps', {}):
        continue
    mp = os.path.join(lb.OUT, meta['maps']['m'])
    im = bpy.data.images.load(mp)
    im.colorspace_settings.name = 'Non-Color'
    W, H = im.size
    a = np.array(im.pixels[:], np.float32).reshape(H, W, 4)
    if meta.get('mfmt') != 2:
        a = np.stack([a[..., 0], a[..., 3], a[..., 2], np.ones_like(a[..., 0])], -1)
    # roughness, AO and subsurface are soft: half the albedo's resolution
    a = a.reshape(H // 2, 2, W // 2, 2, 4).mean((1, 3))
    out = lb.new_image(aid + '_m2', W // 2, non_color=True)
    lb.img_set(out, a)
    sz = lb.save_webp(out, mp, 80)
    meta['mfmt'] = 2
    meta['mhalf'] = True
    js = json.dumps(meta, separators=(',', ':')).encode()
    js += b' ' * ((-len(js)) % 4)
    body = raw[8 + jl:]
    with gzip.open(path, 'wb', compresslevel=9) as f:
        f.write(b'LBM1' + struct.pack('<I', len(js)) + js + body)
    log(aid, 'm', sz)
