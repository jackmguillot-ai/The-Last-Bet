# Rebuild one character in Blender from its blueprint (the old sculpted
# design): clean remesh, sharpened forms, tailored seams, cloth folds, skin
# wrinkles/veins/pores, a game mesh with a UV atlas, and baked maps
# (albedo, normal, roughness/sheen/subsurface/AO). The skeleton, joints and
# skin weights are kept, so every animation drives it as before.
#   blender-python tools/blender/char.py <id> [--parts head,body] [--preview out.png]
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lb
from lb import log, np
import bpy, bmesh, mathutils
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
import style

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
CID = args[0]
OPT = {}
for a in args[1:]:
    if a.startswith('--'):
        k, _, v = a[2:].partition('=')
        OPT[k] = v or '1'

lb.reset()
# a prop (--prop) goes through the same rebuild: one part, no skeleton
KIND = 'prop' if OPT.get('prop') else 'character'
d, meta = lb.load_meta(KIND, CID)
BONES = meta.get('bones', [])
_T = style.PROP if KIND == 'prop' else style.CHAR
ST = _T.get(CID, _T['_default'])
ONLY = OPT.get('parts', '').split(',') if OPT.get('parts') else None
ATLAS = int(OPT.get('atlas', ST['atlas']))
# file names: props are prefixed (a prop and a character can share an id: saint)
OUTID = ('prop_' + CID) if KIND == 'prop' else CID


# --------------------------------------------------------------- per-part settings
# 'voxel' = subdivision levels of the detailed (hi) rebuild (the blueprint is
# an open surface: the sculpt box cuts the head at the neck, so no remesh);
# 'faces' = the game mesh's face budget
if KIND == 'prop':
    PART = {'main': dict(voxel=ST['sub'] or None, faces=ST['faces'], sharpen=0.5, uvw=1.0)}
else:
    PART = {
        'body':  dict(voxel=1, faces=ST['bodyFaces'], sharpen=0.5, uvw=1.0),
        'head':  dict(voxel=1, faces=ST['headFaces'], sharpen=0.85, uvw=2.3),
        'handR': dict(voxel=0, faces=ST['handFaces'], sharpen=0.6, uvw=1.5),
        'handL': dict(voxel=0, faces=ST['handFaces'], sharpen=0.6, uvw=1.5),
        'teethU': dict(voxel=0, faces=2400, sharpen=0.3, uvw=1.4),
        'teethL': dict(voxel=0, faces=2400, sharpen=0.3, uvw=1.4),
        'lidUL': dict(voxel=None, faces=900, sharpen=0, uvw=1.6),
        'lidUR': dict(voxel=None, faces=900, sharpen=0, uvw=1.6),
        'lidDL': dict(voxel=None, faces=700, sharpen=0, uvw=1.6),
        'lidDR': dict(voxel=None, faces=700, sharpen=0, uvw=1.6),
        'eyeL': dict(voxel=None, faces=1400, sharpen=0, uvw=1.0),
        'eyeR': dict(voxel=None, faces=1400, sharpen=0, uvw=1.0),
    }


def kd_of(p):
    kd = KDTree(len(p))
    for i, v in enumerate(p):
        kd.insert(v, i)
    kd.balance()
    return kd


def transfer_nearest(src_p, src_attrs, dst_p, k=4):
    """inverse-distance blend of the k nearest blueprint vertices"""
    kd = kd_of(src_p)
    n = len(dst_p)
    idx = np.zeros((n, k), dtype=np.int64)
    dist = np.zeros((n, k), dtype=np.float32)
    for i, v in enumerate(dst_p):
        r = kd.find_n(v, k)
        for j, (co, ii, dd) in enumerate(r):
            idx[i, j] = ii
            dist[i, j] = dd
    w = 1.0 / np.maximum(dist, 1e-5) ** 2
    w /= w.sum(1, keepdims=True)
    out = {}
    for key, a in src_attrs.items():
        out[key] = (a[idx] * w[:, :, None]).sum(1) if a.ndim > 1 else (a[idx] * w).sum(1)
    return out


def weights_from_surface(src_p, src_tris, src_skin, src_w, dst_p, nb):
    """skin weights at the closest point of the blueprint surface (barycentric)"""
    bvh = BVHTree.FromPolygons([tuple(v) for v in src_p], [tuple(t) for t in src_tris.tolist()], all_triangles=True)
    dense = np.zeros((len(dst_p), nb), dtype=np.float32)
    for i, v in enumerate(dst_p):
        loc, nrm, fi, dist = bvh.find_nearest(v)
        if fi is None:
            continue
        tri = src_tris[fi]
        a, b, c = src_p[tri[0]], src_p[tri[1]], src_p[tri[2]]
        bc = mathutils.geometry.barycentric_transform  # noqa
        # barycentric of loc in (a,b,c)
        v0, v1, v2 = b - a, c - a, np.array(loc) - a
        d00, d01, d11 = v0 @ v0, v0 @ v1, v1 @ v1
        d20, d21 = v2 @ v0, v2 @ v1
        den = d00 * d11 - d01 * d01
        if abs(den) < 1e-14:
            wb = np.array([1, 0, 0], dtype=np.float32)
        else:
            vv = (d11 * d20 - d01 * d21) / den
            ww = (d00 * d21 - d01 * d20) / den
            wb = np.clip(np.array([1 - vv - ww, vv, ww], dtype=np.float32), 0, 1)
            wb /= max(wb.sum(), 1e-6)
        for corner in range(3):
            vi = tri[corner]
            for s in range(4):
                if src_w[vi, s] > 0:
                    dense[i, src_skin[vi, s]] += wb[corner] * src_w[vi, s]
    top = np.argsort(-dense, axis=1)[:, :4]
    tw = np.take_along_axis(dense, top, 1)
    tw /= np.maximum(tw.sum(1, keepdims=True), 1e-9)
    return top.astype(np.uint8), tw


def remesh(ob, levels):
    m = ob.modifiers.new('sd', 'SUBSURF')
    m.subdivision_type = 'SIMPLE'
    m.levels = levels
    m.render_levels = levels
    lb.apply_mods(ob)
    lb.select_only(ob)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.quads_convert_to_tris()
    bpy.ops.object.mode_set(mode='OBJECT')


def decimate_to(ob, faces):
    cur = len(ob.data.polygons)
    if cur <= faces:
        return
    m = ob.modifiers.new('dec', 'DECIMATE')
    m.ratio = faces / cur
    m.use_collapse_triangulate = True
    lb.apply_mods(ob)


def tri_normals_vertex(p, t):
    fn = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
    vn = np.zeros_like(p)
    for c in range(3):
        np.add.at(vn, t[:, c], fn)
    return vn / np.maximum(np.linalg.norm(vn, axis=1, keepdims=True), 1e-12)


# --------------------------------------------------------------- load blueprint parts
parts = {}
for p in meta['parts']:
    if ONLY and p['name'] not in ONLY:
        continue
    a = lb.read_part(d, p)
    parts[p['name']] = a
log('blueprint parts', {k: v['count'] for k, v in parts.items()})

lo_objs, hi_objs = {}, {}
for name, a in parts.items():
    cfg = PART[name]
    src = lb.mesh_from_arrays('src_' + name, a['pos'], a['index'])
    # ---- the detailed rebuild
    hi = lb.duplicate(src, 'hi_' + name)
    lb.select_only(hi)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=1e-6)
    bpy.ops.object.mode_set(mode='OBJECT')
    if cfg['voxel']:
        remesh(hi, cfg['voxel'])
    hp = lb.verts(hi)
    ht = lb.tris_of(hi)
    e = lb.edges_of(hi)
    n = len(hp)
    # clean the voxel/surface-net stepping, then sharpen the forms back
    hp = lb.smooth_field(e, n, hp, iters=2, k=0.5)
    if cfg['sharpen']:
        low = lb.smooth_field(e, n, hp, iters=8, k=0.6)
        hp = hp + (hp - low) * cfg['sharpen']
    lb.set_verts(hi, hp)
    tr = transfer_nearest(a['pos'], {'col': a['col'], 'mat': a['mat']}, hp)
    col, mat = tr['col'], tr['mat']
    nrm = tri_normals_vertex(hp, ht)
    # ---- the game mesh: the clean form, decimated
    lo = lb.duplicate(hi, 'lo_' + name)
    decimate_to(lo, cfg['faces'])
    # ---- sculpted detail on the hi mesh (forms the normal map)
    R = lb.regions(mat, col)
    if KIND == 'prop':
        disp, col2, rough2 = style.detail_prop(CID, hp, nrm, col, mat, R, e)
    else:
        disp, col2, rough2 = style.detail(CID, name, hp, nrm, col, mat, R, e, meta)
    hp2 = hp + nrm * disp[:, None]
    lb.set_verts(hi, hp2)
    lin = np.where(col2 <= 0.04045, col2 / 12.92, ((col2 + 0.055) / 1.055) ** 2.4)
    lb.set_attr(hi, 'albedo', np.concatenate([lin, np.ones((n, 1), np.float32)], 1))
    lin0 = np.where(col <= 0.04045, col / 12.92, ((col + 0.055) / 1.055) ** 2.4)
    lb.set_attr(hi, 'albedo0', np.concatenate([lin0, np.ones((n, 1), np.float32)], 1))
    lb.set_attr(hi, 'surf', np.concatenate([rough2[:, None], mat[:, 1:3], np.ones((n, 1), np.float32)], 1))
    for k, v in R.items():
        lb.set_attr(hi, 'r_' + k, v)
    hi['part'] = name
    lo_objs[name], hi_objs[name] = lo, hi
    # blueprint kept for the weight transfer
    src['blue'] = True
    lo['cfg'] = name
    log(name, 'hi', n, 'lo', len(lo.data.vertices))

# --------------------------------------------------------------- UV atlas
for name, lo in lo_objs.items():
    lb.select_only(lo)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.3, island_margin=0.003, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    # texel density: the face gets far more of the atlas than the coat
    uv = lo.data.uv_layers.active.data
    a = np.empty(len(uv) * 2, dtype=np.float32)
    uv.foreach_get('uv', a)
    # normalise every part to its 3D area first, then weight
    me = lo.data
    area3 = sum(p.area for p in me.polygons)
    a = a.reshape(-1, 2)
    t = lb.tris_of(lo)
    loops_tri = np.empty(len(me.loop_triangles) * 3, dtype=np.int32)
    me.loop_triangles.foreach_get('loops', loops_tri)
    lt = loops_tri.reshape(-1, 3)
    u0, u1, u2 = a[lt[:, 0]], a[lt[:, 1]], a[lt[:, 2]]
    d1, d2 = u1 - u0, u2 - u0
    area2 = 0.5 * np.abs(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]).sum()
    s = np.sqrt(area3 / max(area2, 1e-12)) * PART[name]['uvw']
    a *= s
    uv.foreach_set('uv', a.ravel())
lb.select_only(*lo_objs.values())
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(udim_source='CLOSEST_UDIM', rotate=True, margin_method='FRACTION', margin=0.004, shape_method='CONCAVE')
bpy.ops.object.mode_set(mode='OBJECT')
log('uv packed')

# --------------------------------------------------------------- bake materials
style.bake_materials(CID, hi_objs, lo_objs)
imgs = {
    'a': lb.new_image(CID + '_a', ATLAS),
    'n': lb.new_image(CID + '_n', ATLAS, non_color=True),
    'm': lb.new_image(CID + '_m', ATLAS, alpha=True, non_color=True),
    'ao': lb.new_image(CID + '_ao', ATLAS, non_color=True),
    'b': lb.new_image(CID + '_b', ATLAS),
}
# neutral fills (pixels no island covers)
lb.img_set(imgs['n'], np.tile(np.array([0.5, 0.5, 1, 1], np.float32), (ATLAS, ATLAS, 1)))
lb.img_set(imgs['a'], np.tile(np.array([0.2, 0.15, 0.13, 1], np.float32), (ATLAS, ATLAS, 1)))
lb.img_set(imgs['b'], np.tile(np.array([1, 0, 1, 1], np.float32), (ATLAS, ATLAS, 1)))  # magenta: no island here
lb.img_set(imgs['m'], np.tile(np.array([0.7, 0, 0, 1], np.float32), (ATLAS, ATLAS, 1)))
lb.img_set(imgs['ao'], np.ones((ATLAS, ATLAS, 4), np.float32))
for name in lo_objs:
    lo, hi = lo_objs[name], hi_objs[name]
    ext = 0.004 if name.startswith(('lid', 'teeth', 'eye')) else 0.012
    if KIND == 'prop':
        size = float(np.max(lb.verts(hi).max(0) - lb.verts(hi).min(0)))
        ext = min(0.012, max(0.0006, size * 0.012))
    ray = ext * 2.5
    style.set_pass(hi, 'albedo')
    lb.bake('EMIT', lo, hi, imgs['a'], extrusion=ext, max_ray=ray)
    style.set_pass(hi, 'normal')
    lb.bake('NORMAL', lo, hi, imgs['n'], extrusion=ext, max_ray=ray)
    style.set_pass(hi, 'surf')
    lb.bake('EMIT', lo, hi, imgs['m'], extrusion=ext, max_ray=ray)
    style.set_pass(hi, 'base')
    lb.bake('EMIT', lo, hi, imgs['b'], extrusion=ext, max_ray=ray)
# ambient occlusion over the whole assembled figure (the game mesh), so the
# collar shades the neck and the fingers each other
for lo in lo_objs.values():
    style.set_pass(lo, 'ao_target')
lb.select_only(*lo_objs.values())
bpy.context.scene.render.bake.use_selected_to_active = False
bpy.context.scene.cycles.samples = int(OPT.get('aos', 48))
lb.bake_setup_target_all = None
for lo in lo_objs.values():
    lb.bake_setup_target(lo, imgs['ao'])
bpy.ops.object.bake(type='AO')
log('ao baked')
style.finish_maps(CID, imgs)

os.makedirs(lb.OUT, exist_ok=True)
sizes = {}
for k in ('a', 'n', 'm'):
    sizes[k] = lb.save_webp(imgs[k], os.path.join(lb.OUT, '%s_%s.webp' % (OUTID, k)), quality=int(ST.get('q' + k, 88)))
log('maps', sizes)

# --------------------------------------------------------------- export the game mesh
out = []
for name, lo in lo_objs.items():
    a = parts[name]
    p = lb.verts(lo)
    t = lb.tris_of(lo)
    me = lo.data
    # per-vertex uv (split where seams are): unwelded by loop
    loops_v = np.empty(len(me.loops), dtype=np.int32)
    me.loops.foreach_get('vertex_index', loops_v)
    uvl = np.empty(len(me.loops) * 2, dtype=np.float32)
    me.uv_layers.active.data.foreach_get('uv', uvl)
    uvl = uvl.reshape(-1, 2)
    me.calc_loop_triangles()
    lt = np.empty(len(me.loop_triangles) * 3, dtype=np.int32)
    me.loop_triangles.foreach_get('loops', lt)
    # unique (vertex, uv) pairs
    key = np.concatenate([loops_v[:, None].astype(np.float64), np.round(uvl * 65535)], 1)
    uk, inv = np.unique(key, axis=0, return_inverse=True)
    inv = inv.ravel()
    vid = uk[:, 0].astype(np.int64)
    P = p[vid]
    N = tri_normals_vertex(p, t)[vid]
    UV = uk[:, 1:] / 65535.0
    UV[:, 1] = 1 - UV[:, 1]  # three.js flips textures: v down
    idx = inv[lt].reshape(-1, 3)
    tr = transfer_nearest(a['pos'], {'col': a['col'], 'mat': a['mat']}, P)
    if KIND == 'prop':
        out.append(dict(name=name, pos=P, nrm=N, uv=UV, col=tr['col'], mat=tr['mat'], index=idx))
    else:
        skin, w = weights_from_surface(a['pos'], a['index'], a['skin'], a['weight'], P, len(BONES))
        out.append(dict(name=name, pos=P, nrm=N, uv=UV, skin=skin, weight=w, col=tr['col'], mat=tr['mat'], index=idx))
    log('export', name, len(P), 'verts', len(idx), 'tris')

# the sheer bits (veil) and the monocle stay as coloured meshes
extra = []
for tm in meta.get('trans', []):
    a = lb.read_part(d, tm)
    extra.append((tm, a, 'trans'))
if meta.get('monocle'):
    extra.append((meta['monocle'], lb.read_part(d, meta['monocle']), 'monocle'))
for info, a, kind in extra:
    src = lb.mesh_from_arrays('x_' + info['name'], a['pos'], a['index'])
    decimate_to(src, 6000)
    P = lb.verts(src)
    T = lb.tris_of(src)
    skin, w = weights_from_surface(a['pos'], a['index'], a['skin'], a['weight'], P, len(BONES))
    tr = transfer_nearest(a['pos'], {'col': a['col'], 'mat': a['mat']}, P)
    m = dict(name=info['name'], pos=P, nrm=tri_normals_vertex(P, T), uv=None, skin=skin, weight=w, col=tr['col'], mat=tr['mat'], index=T, kind=kind)
    if kind == 'trans':
        m['opacity'] = info['opacity']
        m['kind'] = info.get('kind', 'trans')
    out.append(m)

M = {k: meta[k] for k in ('id', 'bones', 'J', 'eyeC', 'hand', 'spec')} if KIND == 'character' else {'id': CID, 'kind': 'prop'}
M['maps'] = {k: '%s_%s.webp' % (OUTID, k) for k in ('a', 'n', 'm')}
M['version'] = 1
sz = lb.write_lbm(os.path.join(lb.OUT, OUTID + '.lbm'), M, out)
log('wrote', OUTID + '.lbm', sz, 'bytes')
lb.write_index()

if OPT.get('blend'):
    bpy.ops.wm.save_as_mainfile(filepath=OPT['blend'])
if OPT.get('preview'):
    cam = None
    if KIND == 'prop':
        P_ = np.concatenate([lb.verts(o) for o in lo_objs.values()])
        c_ = (P_.max(0) + P_.min(0)) / 2
        r_ = float(np.linalg.norm(P_.max(0) - P_.min(0)))
        cam = {'pos': tuple(c_ + np.array([0.55, 0.45, 0.8]) * r_ * 2.4), 'look': tuple(c_)}
    style.preview(CID, lo_objs, imgs, OPT['preview'], cam=cam)
