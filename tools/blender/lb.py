# Shared helpers for the Blender pipeline (run with Blender's Python: bpy).
# Blueprints come from tools/blender/export-blueprints.mjs (the old sculpted
# designs); everything here rebuilds them as Blender assets and writes the
# game's asset format (.lbm, gzipped) plus WebP texture maps.
import bpy, bmesh, json, os, struct, gzip, math, time
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BP = os.path.join(ROOT, 'tools', 'blender', 'blueprints')
OUT = os.environ.get('LB_OUT') or os.path.join(ROOT, 'client', 'assets')
LOG_T0 = time.time()


def log(*a):
    print('[%6.1fs]' % (time.time() - LOG_T0), *a, flush=True)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 1
    sc.cycles.use_denoising = False
    sc.render.bake.margin = 6
    sc.render.bake.use_clear = False
    # maps are data: saved exactly as baked (Blender's default AgX view
    # transform would darken and desaturate every albedo on save)
    sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'None'
    sc.view_settings.exposure = 0
    sc.view_settings.gamma = 1
    try:
        bpy.context.preferences.system.threads = os.cpu_count() or 4
    except Exception:
        pass


# ------------------------------------------------------------------ blueprint io
def load_meta(kind, id_):
    d = os.path.join(BP, ('char_' if kind == 'character' else 'prop_') + id_)
    with open(os.path.join(d, 'meta.json')) as f:
        return d, json.load(f)


def read_part(d, part):
    name = part['name']
    out = {'count': part['count']}
    types = {'Float32Array': np.float32, 'Uint16Array': np.uint16, 'Uint32Array': np.uint32}
    for k, t in part['arrays'].items():
        out[k] = np.fromfile(os.path.join(d, '%s.%s.bin' % (name, k)), dtype=types[t])
    n = part['count']
    for k in ('pos', 'nrm', 'col', 'mat'):
        if k in out:
            out[k] = out[k].reshape(n, 3)
    for k in ('skin', 'weight'):
        if k in out:
            out[k] = out[k].reshape(n, 4)
    out['index'] = out['index'].reshape(-1, 3)
    return out


def mesh_from_arrays(name, pos, tris, attrs=None, groups=None):
    """attrs: {name: (n,k) float array} stored as POINT attributes.
    groups: (bone_names, skin(n,4), weight(n,4)) -> vertex groups."""
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(pos))
    me.vertices.foreach_set('co', pos.astype(np.float32).ravel())
    me.loops.add(tris.size)
    me.loops.foreach_set('vertex_index', tris.astype(np.int32).ravel())
    me.polygons.add(len(tris))
    me.polygons.foreach_set('loop_start', (np.arange(len(tris), dtype=np.int32) * 3))
    me.polygons.foreach_set('loop_total', np.full(len(tris), 3, dtype=np.int32))
    me.update(calc_edges=True)
    me.validate(clean_customdata=False)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if attrs:
        for k, a in attrs.items():
            a = np.asarray(a, dtype=np.float32)
            if a.ndim == 1:
                at = me.attributes.new(k, 'FLOAT', 'POINT')
                at.data.foreach_set('value', a)
            elif a.shape[1] == 3:
                at = me.attributes.new(k, 'FLOAT_VECTOR', 'POINT')
                at.data.foreach_set('vector', a.ravel())
            else:
                at = me.attributes.new(k, 'FLOAT_COLOR', 'POINT')
                at.data.foreach_set('color', a.ravel())
    if groups:
        names, skin, weight = groups
        used = np.unique(skin[weight > 0])
        vg = {}
        for bi in used:
            vg[int(bi)] = ob.vertex_groups.new(name=names[int(bi)])
        for bi, g in vg.items():
            for slot in range(4):
                sel = np.nonzero((skin[:, slot] == bi) & (weight[:, slot] > 1e-4))[0]
                if len(sel) == 0:
                    continue
                # group by weight value to cut python calls
                w = weight[sel, slot]
                for wv in np.unique(np.round(w, 3)):
                    ids = sel[np.round(w, 3) == wv].tolist()
                    g.add(ids, float(wv), 'ADD')
    return ob


def get_attr(ob, name, comps):
    me = ob.data
    at = me.attributes[name]
    n = len(at.data)
    a = np.empty(n * comps, dtype=np.float32)
    key = 'value' if comps == 1 else ('vector' if comps == 3 else 'color')
    at.data.foreach_get(key, a)
    return a.reshape(n, comps) if comps > 1 else a


def set_attr(ob, name, arr):
    me = ob.data
    arr = np.asarray(arr, dtype=np.float32)
    comps = 1 if arr.ndim == 1 else arr.shape[1]
    typ = {1: 'FLOAT', 3: 'FLOAT_VECTOR', 4: 'FLOAT_COLOR'}[comps]
    if name in me.attributes:
        me.attributes.remove(me.attributes[name])
    at = me.attributes.new(name, typ, 'POINT')
    key = 'value' if comps == 1 else ('vector' if comps == 3 else 'color')
    at.data.foreach_set(key, arr.ravel())


def verts(ob):
    a = np.empty(len(ob.data.vertices) * 3, dtype=np.float32)
    ob.data.vertices.foreach_get('co', a)
    return a.reshape(-1, 3)


def set_verts(ob, p):
    ob.data.vertices.foreach_set('co', np.asarray(p, dtype=np.float32).ravel())
    ob.data.update()


def vnormals(ob):
    me = ob.data
    a = np.empty(len(me.vertices) * 3, dtype=np.float32)
    me.vertex_normals.foreach_get('vector', a) if hasattr(me, 'vertex_normals') else me.vertices.foreach_get('normal', a)
    return a.reshape(-1, 3)


def tris_of(ob):
    me = ob.data
    me.calc_loop_triangles()
    t = np.empty(len(me.loop_triangles) * 3, dtype=np.int32)
    me.loop_triangles.foreach_get('vertices', t)
    return t.reshape(-1, 3)


def edges_of(ob):
    me = ob.data
    e = np.empty(len(me.edges) * 2, dtype=np.int32)
    me.edges.foreach_get('vertices', e)
    return e.reshape(-1, 2)


def select_only(*obs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]


def apply_mods(ob):
    select_only(ob)
    for m in list(ob.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)


def duplicate(ob, name):
    c = ob.copy()
    c.data = ob.data.copy()
    c.name = name
    bpy.context.scene.collection.objects.link(c)
    return c


# ------------------------------------------------------------------ neighbourhood ops (numpy)
def adjacency(ob):
    e = edges_of(ob)
    n = len(ob.data.vertices)
    return e, n


def smooth_field(e, n, f, iters=1, k=0.5):
    """Laplacian smooth of a per-vertex field (n,) or (n,c) over the edge graph."""
    f = f.astype(np.float32).copy()
    deg = np.bincount(e.ravel(), minlength=n).astype(np.float32)
    deg[deg == 0] = 1
    for _ in range(iters):
        acc = np.zeros_like(f)
        np.add.at(acc, e[:, 0], f[e[:, 1]])
        np.add.at(acc, e[:, 1], f[e[:, 0]])
        avg = acc / (deg[:, None] if f.ndim > 1 else deg)
        f = f + (avg - f) * k
    return f


# ------------------------------------------------------------------ noise (numpy, gradient noise)
_PERM = np.random.RandomState(1337).permutation(256)
_PERM = np.concatenate([_PERM, _PERM]).astype(np.int32)
_GRAD = np.array([[1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0], [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1],
                  [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1], [1, 1, 0], [-1, 1, 0], [0, -1, 1], [0, -1, -1]], dtype=np.float32)


def noise3(p):
    p = np.asarray(p, dtype=np.float64)
    pi = np.floor(p).astype(np.int64)
    pf = (p - pi).astype(np.float32)
    pi &= 255
    u = pf * pf * pf * (pf * (pf * 6 - 15) + 10)
    out = 0
    xs, ys, zs = pi[:, 0], pi[:, 1], pi[:, 2]

    def g(ix, iy, iz, fx, fy, fz):
        h = _PERM[_PERM[_PERM[ix] + iy] + iz] & 15
        gr = _GRAD[h]
        return gr[:, 0] * fx + gr[:, 1] * fy + gr[:, 2] * fz

    fx, fy, fz = pf[:, 0], pf[:, 1], pf[:, 2]
    n000 = g(xs, ys, zs, fx, fy, fz)
    n100 = g(xs + 1, ys, zs, fx - 1, fy, fz)
    n010 = g(xs, ys + 1, zs, fx, fy - 1, fz)
    n110 = g(xs + 1, ys + 1, zs, fx - 1, fy - 1, fz)
    n001 = g(xs, ys, zs + 1, fx, fy, fz - 1)
    n101 = g(xs + 1, ys, zs + 1, fx - 1, fy, fz - 1)
    n011 = g(xs, ys + 1, zs + 1, fx, fy - 1, fz - 1)
    n111 = g(xs + 1, ys + 1, zs + 1, fx - 1, fy - 1, fz - 1)
    ux, uy, uz = u[:, 0], u[:, 1], u[:, 2]
    x00 = n000 + ux * (n100 - n000)
    x10 = n010 + ux * (n110 - n010)
    x01 = n001 + ux * (n101 - n001)
    x11 = n011 + ux * (n111 - n011)
    y0 = x00 + uy * (x10 - x00)
    y1 = x01 + uy * (x11 - x01)
    return (y0 + uz * (y1 - y0)).astype(np.float32)


def fbm(p, octaves=4, lac=2.0, gain=0.5):
    s, a, f = 0, 1.0, 1.0
    tot = 0
    for i in range(octaves):
        s = s + a * noise3(p * f + i * 17.3)
        tot += a
        a *= gain
        f *= lac
    return s / tot


_FSTD = {1: 0.27, 2: 0.2, 3: 0.176, 4: 0.166, 5: 0.16, 6: 0.16}


def ufbm(p, octaves=3):
    """fbm mapped to ~uniform [0,1]: a threshold t covers ~(1-t) of the surface"""
    from math import sqrt
    f = fbm(p, octaves) / (_FSTD[octaves] * sqrt(2))
    # erf via tanh approximation
    return (0.5 * (1 + np.tanh(1.1283792 * f * (1 + 0.0894 * f * f)))).astype(np.float32)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ------------------------------------------------------------------ region masks from the blueprint material triple
def regions(mat, col=None):
    r, sh, ss = mat[:, 0], mat[:, 1], mat[:, 2]
    M = {}
    M['skin'] = smoothstep(0.5, 0.9, ss)
    M['cloth'] = smoothstep(0.35, 0.6, sh) * (1 - M['skin'])
    M['satin'] = ((np.abs(r - 0.38) < 0.04) & (np.abs(sh - 0.3) < 0.05)).astype(np.float32)
    M['leather'] = ((np.abs(r - 0.5) < 0.04) & (np.abs(sh - 0.1) < 0.04) & (ss < 0.05)).astype(np.float32)
    M['hair'] = (((np.abs(r - 0.55) < 0.04) & (np.abs(sh - 0.35) < 0.04)) | ((np.abs(r - 0.3) < 0.04) & (np.abs(sh - 0.1) < 0.04) & (np.abs(ss - 0.1) < 0.04))).astype(np.float32)
    M['metal'] = ((r < 0.3) & (sh < 0.05) & (ss < 0.05)).astype(np.float32)
    M['hard'] = ((ss > 0.25) & (ss < 0.45) & (r < 0.4)).astype(np.float32)  # teeth, nails
    M['wool'] = smoothstep(0.7, 0.85, sh)
    return M


# ------------------------------------------------------------------ baking
def new_image(name, size, alpha=False, non_color=False):
    img = bpy.data.images.new(name, size, size, alpha=alpha, float_buffer=False)
    if non_color:
        img.colorspace_settings.name = 'Non-Color'
    return img


def bake_setup_target(lo, img):
    """make every material on lo hold an active image node writing to img"""
    for slot in lo.material_slots:
        m = slot.material
        nt = m.node_tree
        n = nt.nodes.get('__bake') or nt.nodes.new('ShaderNodeTexImage')
        n.name = '__bake'
        n.image = img
        nt.nodes.active = n


def bake(kind, lo, hi=None, img=None, samples=1, extrusion=0.01, max_ray=0.03, pass_filter=None):
    sc = bpy.context.scene
    sc.cycles.samples = samples
    b = sc.render.bake
    b.use_selected_to_active = hi is not None
    b.cage_extrusion = extrusion
    b.max_ray_distance = max_ray
    b.normal_space = 'TANGENT'
    b.target = 'IMAGE_TEXTURES'
    bake_setup_target(lo, img)
    if hi is not None:
        select_only(lo, hi)
        hi.select_set(True)
        bpy.context.view_layer.objects.active = lo
    else:
        select_only(lo)
    kw = {'type': kind}
    if pass_filter:
        kw['pass_filter'] = pass_filter
    t = time.time()
    bpy.ops.object.bake(**kw)
    log('baked', kind, img.name, '%.1fs' % (time.time() - t))
    return img


def img_array(img):
    w, h = img.size
    a = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(h, w, 4)


def img_set(img, a):
    img.pixels.foreach_set(np.ascontiguousarray(a, dtype=np.float32).ravel())


def save_webp(img, path, quality=86):
    sc = bpy.context.scene
    st = sc.render.image_settings
    st.file_format = 'WEBP'
    st.quality = quality
    st.color_mode = 'RGBA' if img.alpha_mode != 'NONE' and img.name.endswith('_m') else 'RGB'
    img.save_render(path, scene=sc)
    return os.path.getsize(path)


# ------------------------------------------------------------------ the game's asset format
def write_lbm(path, meta, meshes):
    """meshes: list of dicts {name, pos(n,3) f32, nrm(n,3), uv(n,2), skin(n,4) u8, weight(n,4) f, col(n,3), mat(n,3),
    index(m,3), material:{...}} -> gzipped LBM1 file."""
    chunks = []
    off = 0
    desc = []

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
        d = {'name': m['name'], 'count': n, 'material': m.get('material', {})}
        lo, hi = m['pos'].min(0), m['pos'].max(0)
        span = np.maximum(hi - lo, 1e-6)
        q = np.round((m['pos'] - lo) / span * 65535).astype(np.uint16)
        d['pos'] = add(q, np.uint16)
        d['posBox'] = [lo.tolist(), span.tolist()]
        nr = m['nrm'] / np.maximum(np.linalg.norm(m['nrm'], axis=1, keepdims=True), 1e-9)
        d['nrm'] = add(np.round(nr * 127), np.int8)
        if m.get('uv') is not None:
            d['uv'] = add(np.round(np.clip(m['uv'], 0, 1) * 65535), np.uint16)
        if m.get('skin') is not None:
            d['skin'] = add(m['skin'], np.uint8)
            w = m['weight'] / np.maximum(m['weight'].sum(1, keepdims=True), 1e-9)
            wq = np.round(w * 255).astype(np.int32)
            wq[np.arange(n), np.argmax(wq, 1)] += 255 - wq.sum(1)
            d['weight'] = add(wq, np.uint8)
        if m.get('col') is not None:
            d['col'] = add(np.round(np.clip(m['col'], 0, 1) * 255), np.uint8)
        if m.get('mat') is not None:
            d['mat'] = add(np.round(np.clip(m['mat'], 0, 1) * 255), np.uint8)
        idx = m['index'].ravel()
        d['index'] = add(idx, np.uint16 if n <= 65535 else np.uint32)
        d['indexType'] = 'u16' if n <= 65535 else 'u32'
        for k in ('bone', 'opacity', 'kind', 'parent'):
            if k in m:
                d[k] = m[k]
        desc.append(d)
    meta = dict(meta)
    meta['meshes'] = desc
    js = json.dumps(meta, separators=(',', ':')).encode()
    js += b' ' * ((-len(js)) % 4)
    body = b'LBM1' + struct.pack('<I', len(js)) + js + b''.join(chunks)
    with gzip.open(path, 'wb', compresslevel=9) as f:
        f.write(body)
    return os.path.getsize(path)


def write_index():
    """client/assets/index.json: every asset file (the dev loader reads it)"""
    files = sorted(f for f in os.listdir(OUT) if f.endswith(('.lbm', '.webp')))
    with open(os.path.join(OUT, 'index.json'), 'w') as f:
        json.dump(files, f)
