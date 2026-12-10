# The room, rebuilt in Blender from its blueprint (tools/blender/export-env.cjs):
# hard edges bevelled, a lightmap UV across every static surface, and two
# Cycles bakes over the whole room: the indirect light of the room's own
# lamps (the bounce: red off the felt and the neon, warm off the wood) and
# ambient occlusion (corners, under the table, behind every bottle).
#   blender-python tools/blender/env.py [--lm=2048] [--samples=256] [--preview=out.png]
import sys, os, json, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lb
from lb import log, np
import bpy, mathutils

args = sys.argv[1:]
OPT = {}
for a in args:
    if a.startswith('--'):
        k, _, v = a[2:].partition('=')
        OPT[k] = v or '1'
LM = int(OPT.get('lm', 2048))
SAMPLES = int(OPT.get('samples', 256))
D = os.path.join(lb.BP, 'env')
R = json.load(open(os.path.join(D, 'env.json')))
lb.reset()
sc = bpy.context.scene

# ------------------------------------------------------------------ materials (for the light to bounce off)
imgs = {}
for t in R['textures']:
    im = bpy.data.images.load(os.path.join(D, t['id'] + '.png'))
    im.colorspace_settings.name = 'sRGB' if t.get('srgb') else 'Non-Color'
    imgs[t['id']] = (im, t)


def hexc(h, a=1.0):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [a]


mats = {}
for m in R['materials']:
    bm = bpy.data.materials.new(m['id'])
    bm.use_nodes = True
    nt = bm.node_tree
    bs = nt.nodes['Principled BSDF']
    col = hexc(m['color'] or '#ffffff')
    bs.inputs['Base Color'].default_value = col
    bs.inputs['Roughness'].default_value = m['roughness'] if m['roughness'] is not None else 0.8
    bs.inputs['Metallic'].default_value = m['metalness'] or 0
    if m.get('map') and m['map'] in imgs:
        im, t = imgs[m['map']]
        tx = nt.nodes.new('ShaderNodeTexImage')
        tx.image = im
        if t.get('repeat') and t['repeat'] != [1, 1]:
            uvn = nt.nodes.new('ShaderNodeUVMap'); uvn.uv_map = 'uv0'
            mp = nt.nodes.new('ShaderNodeMapping')
            mp.inputs['Scale'].default_value = (t['repeat'][0], t['repeat'][1], 1)
            mp.inputs['Location'].default_value = (t['offset'][0], t['offset'][1], 0)
            nt.links.new(uvn.outputs['UV'], mp.inputs['Vector'])
            nt.links.new(mp.outputs['Vector'], tx.inputs['Vector'])
        else:
            uvn = nt.nodes.new('ShaderNodeUVMap'); uvn.uv_map = 'uv0'
            nt.links.new(uvn.outputs['UV'], tx.inputs['Vector'])
        mix = nt.nodes.new('ShaderNodeMixRGB'); mix.blend_type = 'MULTIPLY'; mix.inputs['Fac'].default_value = 1
        mix.inputs['Color1'].default_value = col
        nt.links.new(tx.outputs['Color'], mix.inputs['Color2'])
        nt.links.new(mix.outputs['Color'], bs.inputs['Base Color'])
    if m.get('emissive') and m['emissive'] != '#000000':
        bs.inputs['Emission Color'].default_value = hexc(m['emissive'])
        bs.inputs['Emission Strength'].default_value = (m.get('emissiveIntensity') or 1) * 0.716  # three radiance -> Cycles radiance (see Units below)
    if m['type'] == 'MeshBasicMaterial':
        bs.inputs['Emission Color'].default_value = col
        bs.inputs['Emission Strength'].default_value = 0.716
    if m['transparent'] and m['opacity'] < 0.95:
        # glass, bottles: light passes
        bs.inputs['Transmission Weight'].default_value = 1 - m['opacity'] * 0.5
        bs.inputs['Roughness'].default_value = 0.1
    mats[m['id']] = (bm, m)

# ------------------------------------------------------------------ meshes
objs = []
for i, m in enumerate(R['meshes']):
    pos = np.array(m['pos'], np.float32).reshape(-1, 3)
    idx = np.array(m['idx'], np.int64).reshape(-1, 3)
    if m.get('flip'):
        idx = idx[:, ::-1]
    ob = lb.mesh_from_arrays('env%03d' % i, pos, idx)
    me = ob.data
    if m.get('uv'):
        uv = np.array(m['uv'], np.float32).reshape(-1, 2)
        lay = me.uv_layers.new(name='uv0')
        lv = np.empty(len(me.loops), np.int32)
        me.loops.foreach_get('vertex_index', lv)
        lay.data.foreach_set('uv', uv[lv].ravel())
    else:
        me.uv_layers.new(name='uv0')
    if m.get('groups'):
        mids = []
        fm = np.zeros(len(idx), np.int32)
        for gr in m['groups']:
            if gr['mat'] not in mids:
                mids.append(gr['mat'])
            fm[gr['start'] // 3:(gr['start'] + gr['count']) // 3] = mids.index(gr['mat'])
        for mid in mids:
            me.materials.append(mats[mid][0])
        me.polygons.foreach_set('material_index', fm)
    else:
        me.materials.append(mats[m['mat']][0])
    for p in me.polygons:
        p.use_smooth = True
    ob['src'] = i
    objs.append(ob)
log('meshes', len(objs))

# ------------------------------------------------------------------ bevel the hard edges (boxes, shelves, frames)
nbev = 0
for ob in objs:
    me = ob.data
    if len(me.polygons) > 4000 or len(me.polygons) < 6:
        continue
    # only where there are real corners
    me.calc_loop_triangles()
    ang = []
    for e in me.edges:
        pass
    m = ob.modifiers.new('bv', 'BEVEL')
    m.width = 0.0035
    m.segments = 2
    m.limit_method = 'ANGLE'
    m.angle_limit = math.radians(50)
    m.harden_normals = False
    m.use_clamp_overlap = True
    nbev += 1
lb.select_only(*objs)
for ob in objs:
    if ob.modifiers:
        bpy.context.view_layer.objects.active = ob
        for md in list(ob.modifiers):
            bpy.ops.object.modifier_apply(modifier=md.name)
log('bevelled', nbev)

# ------------------------------------------------------------------ lightmap uv (uv1) across the room
weight = {}
for ob in objs:
    me = ob.data
    lay = me.uv_layers.new(name='lm')
    me.uv_layers.active = lay
    lb.select_only(ob)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.2, island_margin=0.0, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    lay = me.uv_layers['lm']   # the edit-mode round trip invalidates the old reference
    a = np.empty(len(me.loops) * 2, np.float32)
    lay.data.foreach_get('uv', a)
    a = a.reshape(-1, 2)
    me.calc_loop_triangles()
    lt = np.empty(len(me.loop_triangles) * 3, np.int32)
    me.loop_triangles.foreach_get('loops', lt)
    lt = lt.reshape(-1, 3)
    d1, d2 = a[lt[:, 1]] - a[lt[:, 0]], a[lt[:, 2]] - a[lt[:, 0]]
    area2 = 0.5 * np.abs(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]).sum()
    area3 = sum(p.area for p in me.polygons)
    # texel density: the table and what is near it matters most
    c = np.array(ob.bound_box).mean(0)
    near = math.hypot(c[0], c[2]) < 2.2 and c[1] < 1.6
    s = math.sqrt(area3 / max(area2, 1e-12)) * (1.5 if near else 1.0)
    lay.data.foreach_set('uv', (a * s).ravel())
lb.select_only(*objs)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(rotate=True, margin_method='FRACTION', margin=0.0025, shape_method='CONCAVE')
bpy.ops.object.mode_set(mode='OBJECT')
log('lightmap uv packed')

# ------------------------------------------------------------------ the room's lights in Cycles
# Units: a Cycles point light of W watts gives a white diffuse surface a light
# pass of W/(4 pi^2 d^2); three.js (physical lights) gives irradiance I/d^2.
# With W = 9 I, three's irradiance = light pass * 4 pi^2 / 9 (the client's
# lightMapIntensity); a uniform background of radiance R gives a light pass
# of R, so the hemisphere becomes I * 9 / (4 pi^2).
for L in R['lights']:
    c = hexc(L['color'])[:3]
    if L['type'] == 'HemisphereLight':
        w = bpy.data.worlds.new('w')
        w.use_nodes = True
        bg = w.node_tree.nodes['Background']
        sky, gnd = np.array(hexc(L['color'])[:3]), np.array(hexc(L['ground'])[:3])
        bg.inputs['Color'].default_value = list((sky * 0.6 + gnd * 0.4)) + [1]
        bg.inputs['Strength'].default_value = L['intensity'] * 9 / (4 * math.pi ** 2)
        sc.world = w
        continue
    if L['intensity'] <= 0:
        continue
    if L['type'] == 'SpotLight':
        ld = bpy.data.lights.new('l', 'SPOT')
        ld.spot_size = min(math.pi, L['angle'] * 2)
        ld.spot_blend = L['penumbra']
        ld.energy = L['intensity'] * 9
    else:
        ld = bpy.data.lights.new('l', 'POINT')
        ld.energy = L['intensity'] * 9
    ld.shadow_soft_size = 0.05
    ld.color = c
    lo = bpy.data.objects.new('light', ld)
    lo.location = L['pos']
    if L['type'] == 'SpotLight':
        d = np.array(L['target']) - np.array(L['pos'])
        f = d / np.linalg.norm(d)
        up = np.array([0, 0, 1.0]) if abs(f[2]) < 0.9 else np.array([1.0, 0, 0])
        r = np.cross(f, up); r /= np.linalg.norm(r)
        u = np.cross(r, f)
        M = mathutils.Matrix(((r[0], u[0], -f[0]), (r[1], u[1], -f[1]), (r[2], u[2], -f[2])))
        lo.rotation_euler = M.to_euler()
    sc.collection.objects.link(lo)
log('lights', len(R['lights']))

# ------------------------------------------------------------------ bake: indirect light, then AO
for ob in objs:
    ob.data.uv_layers.active = ob.data.uv_layers['lm']
img_l = lb.new_image('env_l', LM, non_color=True)
img_l.use_generated_float = True
img_l = bpy.data.images.new('env_lf', LM, LM, alpha=False, float_buffer=True)
img_l.colorspace_settings.name = 'Non-Color'
img_o = lb.new_image('env_o', LM, non_color=True)
lb.img_set(img_l, np.zeros((LM, LM, 4), np.float32))
lb.img_set(img_o, np.ones((LM, LM, 4), np.float32))
for ob in objs:
    for slot in ob.material_slots:
        nt = slot.material.node_tree
        n = nt.nodes.get('__bake') or nt.nodes.new('ShaderNodeTexImage')
        n.name = '__bake'
        nt.nodes.active = n
sc.render.bake.use_selected_to_active = False
sc.render.bake.margin = 4
lb.select_only(*objs)


def set_bake_img(img):
    for ob in objs:
        for slot in ob.material_slots:
            slot.material.node_tree.nodes['__bake'].image = img


import time
set_bake_img(img_l)
sc.cycles.samples = SAMPLES
sc.cycles.max_bounces = 4
sc.cycles.diffuse_bounces = 3
t = time.time()
bpy.ops.object.bake(type='DIFFUSE', pass_filter={'INDIRECT'})
log('indirect baked %.0fs' % (time.time() - t))
set_bake_img(img_o)
sc.cycles.samples = max(32, SAMPLES // 4)
t = time.time()
bpy.ops.object.bake(type='AO')
log('ao baked %.0fs' % (time.time() - t))

# ------------------------------------------------------------------ finish: denoise within islands, encode
L = lb.img_array(img_l)[:, :, :3]
O = lb.img_array(img_o)[:, :, 0]
cov = (L.sum(2) > 0).astype(np.float32)


def box(x, r):
    k = 2 * r + 1
    pad = ((r + 1, r), (0, 0)) + (((0, 0),) if x.ndim == 3 else ())
    c = np.cumsum(np.pad(x, pad, mode='edge'), 0)
    x = (c[k:] - c[:-k]) / k
    pad = ((0, 0), (r + 1, r)) + (((0, 0),) if x.ndim == 3 else ())
    c = np.cumsum(np.pad(x, pad, mode='edge'), 1)
    return (c[:, k:] - c[:, :-k]) / k


cov_o = (np.abs(O - 1) > 1e-4).astype(np.float32)
for _ in range(2):
    num, den = box(L * cov[:, :, None], 2), box(cov, 2)
    L = np.where(cov[:, :, None] > 0, num / np.maximum(den, 1e-6)[:, :, None], L)
    num, den = box(O * cov_o, 1), box(cov_o, 1)
    O = np.where(cov_o > 0, num / np.maximum(den, 1e-6), O)
peak = float(np.percentile(L[cov > 0], 99.5)) if cov.sum() else 1.0
scale = 1.0 / max(peak, 1e-6)
Ls = np.clip(L * scale, 0, 1)
Ls = np.where(Ls <= 0.0031308, Ls * 12.92, 1.055 * np.power(Ls, 1 / 2.4) - 0.055)  # sRGB-encode: precision in the dark
out_l = lb.new_image('env_lm', LM)
lb.img_set(out_l, np.concatenate([Ls, np.ones((LM, LM, 1), np.float32)], 2))
out_o = lb.new_image('env_ao', LM, non_color=True)
lb.img_set(out_o, np.stack([O, O, O, np.ones_like(O)], 2))
os.makedirs(lb.OUT, exist_ok=True)
sz = {'lm': lb.save_webp(out_l, os.path.join(lb.OUT, 'env_lm.webp'), 88), 'ao': lb.save_webp(out_o, os.path.join(lb.OUT, 'env_ao.webp'), 86)}
log('maps', sz, 'scale', scale)

# ------------------------------------------------------------------ export: every static mesh, bevelled, with uv0 + lightmap uv
out = []
for ob in objs:
    me = ob.data
    p = lb.verts(ob)
    me.calc_loop_triangles()
    lt = np.empty(len(me.loop_triangles) * 3, np.int32)
    me.loop_triangles.foreach_get('loops', lt)
    lv = np.empty(len(me.loops), np.int32)
    me.loops.foreach_get('vertex_index', lv)
    u0 = np.empty(len(me.loops) * 2, np.float32); me.uv_layers['uv0'].data.foreach_get('uv', u0); u0 = u0.reshape(-1, 2)
    u1 = np.empty(len(me.loops) * 2, np.float32); me.uv_layers['lm'].data.foreach_get('uv', u1); u1 = u1.reshape(-1, 2)
    ln = np.empty(len(me.loops) * 3, np.float32); me.corner_normals.foreach_get('vector', ln) if hasattr(me, 'corner_normals') else me.loops.foreach_get('normal', ln); ln = ln.reshape(-1, 3)
    mi = np.empty(len(me.loop_triangles), np.int32); me.loop_triangles.foreach_get('material_index', mi)
    key = np.concatenate([lv[:, None].astype(np.float64), np.round(u0 * 8192), np.round(u1 * 65535), np.round(ln * 64)], 1)
    uk, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    inv = inv.ravel()
    P = p[lv[first]]
    N = ln[first]
    U0 = u0[first]
    U1 = u1[first].copy(); U1[:, 1] = 1 - U1[:, 1]
    tri = inv[lt.reshape(-1, 3)]
    src = R['meshes'][ob['src']]
    # one mesh per material slot (draw calls are merged on the client)
    for k, slot in enumerate(ob.material_slots):
        sel = tri[mi == k]
        if not len(sel):
            continue
        used, rem = np.unique(sel, return_inverse=True)
        out.append(dict(name='%d:%s' % (ob['src'], slot.material.name), pos=P[used], nrm=N[used], uv=U1[used], uv0=U0[used], index=rem.reshape(-1, 3),
                        src=int(ob['src']), mat=slot.material.name, cast=bool(src.get('cast')), recv=bool(src.get('recv'))))
log('export meshes', len(out))


def write_env(path, meshes, meta):
    # the LBM writer, plus a second uv (uv0: the painted texture's own)
    import struct, gzip
    chunks, off, desc = [], 0, []

    def add(arr, typ):
        nonlocal off
        b = np.ascontiguousarray(arr, dtype=typ).tobytes()
        pad = (-len(b)) % 4
        chunks.append(b + b'\0' * pad)
        o = off
        off += len(b) + pad
        return [o, len(b)]
    for m in meshes:
        n = len(m['pos'])
        lo_, hi_ = m['pos'].min(0), m['pos'].max(0)
        span = np.maximum(hi_ - lo_, 1e-6)
        d = {'name': m['name'], 'count': n, 'src': m['src'], 'mat': m['mat'], 'cast': m['cast'], 'recv': m['recv']}
        d['pos'] = add(np.round((m['pos'] - lo_) / span * 65535), np.uint16)
        d['posBox'] = [lo_.tolist(), span.tolist()]
        nr = m['nrm'] / np.maximum(np.linalg.norm(m['nrm'], axis=1, keepdims=True), 1e-9)
        d['nrm'] = add(np.round(nr * 127), np.int8)
        d['uv'] = add(np.round(np.clip(m['uv'], 0, 1) * 65535), np.uint16)
        d['uv0'] = add(m['uv0'], np.float32)
        d['index'] = add(m['index'].ravel(), np.uint16 if n <= 65535 else np.uint32)
        d['indexType'] = 'u16' if n <= 65535 else 'u32'
        desc.append(d)
    meta = dict(meta); meta['meshes'] = desc
    js = json.dumps(meta, separators=(',', ':')).encode()
    js += b' ' * ((-len(js)) % 4)
    with gzip.open(path, 'wb', compresslevel=9) as f:
        f.write(b'LBM1' + struct.pack('<I', len(js)) + js + b''.join(chunks))
    return os.path.getsize(path)


sz = write_env(os.path.join(lb.OUT, 'env.lbm'), out, {'id': 'env', 'kind': 'env', 'maps': {'lm': 'env_lm.webp', 'ao': 'env_ao.webp'}, 'lmScale': scale, 'nStatic': len(R['meshes']), 'statics': [m['ti'] for m in R['meshes']], 'nObjs': R['nObjs'], 'mats': {m['id']: m['type'] + ':' + (m['color'] or '') for m in R['materials']}, 'version': 1})
log('wrote env.lbm', sz)
lb.write_index()
if OPT.get('blend'):
    bpy.ops.wm.save_as_mainfile(filepath=OPT['blend'])
