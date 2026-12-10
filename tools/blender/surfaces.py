# Tileable surface sets made in Blender, for the pieces the game still
# builds in code because they move (the briefcase and its locks, the card
# shoe, the room's brass fittings): worn leather, tarnished brass, crushed
# velvet, lacquered wood, pitted iron. Each set is a procedural Cycles
# material baked flat (albedo, normal from its relief, and an ORM map:
# R occlusion, G roughness, B metalness), then made seamless.
#   blender-python tools/blender/surfaces.py [names...] [--size=512]
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lb
from lb import log, np
import bpy

args = [a for a in sys.argv[1:] if not a.startswith('--')]
OPT = dict(a[2:].partition('=')[::2] for a in sys.argv[1:] if a.startswith('--'))
SIZE = int(OPT.get('size', 512))


def hexc(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [1]


class NT:
    """a tiny node-graph helper"""
    def __init__(self, mat):
        self.nt = mat.node_tree
        self.nt.nodes.clear()
        self.tc = self.n('ShaderNodeTexCoord')

    def n(self, typ, **inp):
        node = self.nt.nodes.new(typ)
        for k, v in inp.items():
            if k.startswith('_'):
                setattr(node, k[1:], v)
            else:
                node.inputs[k].default_value = v
        return node

    def link(self, a, b):
        self.nt.links.new(a, b)

    def noise(self, scale, detail=6, rough=0.55, dist=0.0, vec=None, dim='3D'):
        x = self.n('ShaderNodeTexNoise', Scale=scale, Detail=detail, Roughness=rough, Distortion=dist, _noise_dimensions=dim)
        self.link(vec or self.tc.outputs['UV'], x.inputs['Vector'])
        return x.outputs['Fac']

    def voronoi(self, scale, feature='F1', out='Distance', vec=None, rand=1.0):
        x = self.n('ShaderNodeTexVoronoi', Scale=scale, Randomness=rand, _feature=feature)
        self.link(vec or self.tc.outputs['UV'], x.inputs['Vector'])
        return x.outputs[out]

    def ramp(self, fac, a, b, lo, hi):
        x = self.n('ShaderNodeMapRange', **{'From Min': a, 'From Max': b, 'To Min': lo, 'To Max': hi})
        x.clamp = True
        self.link(fac, x.inputs['Value'])
        return x.outputs['Result']

    def math(self, op, a, b=None, c=None):
        x = self.n('ShaderNodeMath', _operation=op)
        for i, v in enumerate((a, b, c)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                x.inputs[i].default_value = v
            else:
                self.link(v, x.inputs[i])
        return x.outputs[0]

    def mix(self, fac, a, b):
        x = self.n('ShaderNodeMix', _data_type='RGBA')
        # RGBA mix: inputs 0 factor, 6/7 colours; output 2 the colour
        if isinstance(fac, (int, float)):
            x.inputs[0].default_value = fac
        else:
            self.link(fac, x.inputs[0])
        for slot, v in ((6, a), (7, b)):
            if isinstance(v, (list, tuple)):
                x.inputs[slot].default_value = v
            else:
                self.link(v, x.inputs[slot])
        return x.outputs[2]

    def scaled_uv(self, sx, sy):
        m = self.n('ShaderNodeMapping')
        m.inputs['Scale'].default_value = (sx, sy, 1)
        self.link(self.tc.outputs['UV'], m.inputs['Vector'])
        return m.outputs['Vector']


# ------------------------------------------------------------------ the sets
# each returns (albedo colour socket, height socket, roughness socket, metal socket)
def leather(g):
    grain = g.voronoi(90, 'F1')
    pebble = g.ramp(grain, 0.0, 0.45, 0.0, 1.0)
    cracks = g.ramp(g.voronoi(14, 'DISTANCE_TO_EDGE'), 0.0, 0.035, 0.0, 1.0)  # 0 on a crack
    scuff = g.ramp(g.noise(5, 8, 0.6, 0.5), 0.45, 0.7, 0.0, 1.0)
    dirt = g.ramp(g.noise(3, 4), 0.4, 0.65, 0.0, 1.0)
    base = g.mix(g.noise(20, 4), hexc('#2a1410'), hexc('#3a1d14'))
    worn = g.mix(scuff, base, hexc('#5a3424'))
    col = g.mix(g.math('MULTIPLY', g.math('SUBTRACT', 1, cracks), 0.85), worn, hexc('#0a0504'))
    col = g.mix(g.math('MULTIPLY', dirt, 0.35), col, hexc('#120a06'))
    h = g.math('ADD', g.math('MULTIPLY', pebble, 0.35), g.math('MULTIPLY', cracks, 0.65))
    r = g.math('ADD', 0.62, g.math('MULTIPLY', scuff, -0.22))
    return col, h, r, 0.0


def brass(g):
    tarnish = g.ramp(g.noise(9, 8, 0.6, 0.3), 0.5, 0.75, 0.0, 1.0)
    pits = g.ramp(g.voronoi(160), 0.0, 0.12, 1.0, 0.0)
    scratch_uv = g.scaled_uv(1, 0.02)
    scratches = g.ramp(g.noise(400, 2, 0.5, 0, scratch_uv), 0.62, 0.7, 0.0, 1.0)
    base = g.mix(scratches, hexc('#a07a34'), hexc('#d8b060'))
    col = g.mix(g.math('MULTIPLY', tarnish, 0.45), base, hexc('#4a3c1c'))
    col = g.mix(g.math('MULTIPLY', pits, 0.7), col, hexc('#1a140a'))
    h = g.math('SUBTRACT', g.math('MULTIPLY', scratches, -0.15), g.math('MULTIPLY', pits, 0.4))
    r = g.math('ADD', 0.3, g.math('MULTIPLY', tarnish, 0.3))
    m = g.math('SUBTRACT', 1.0, g.math('MULTIPLY', tarnish, 0.4))
    return col, h, r, m


def velvet(g):
    crush = g.noise(6, 6, 0.6, 1.4)
    pile = g.noise(600, 2)
    stain = g.ramp(g.noise(2.5, 6, 0.6, 0.3), 0.55, 0.72, 0.0, 1.0)
    base = g.mix(crush, hexc('#3a0408'), hexc('#7a1018'))
    col = g.mix(g.math('MULTIPLY', stain, 0.75), base, hexc('#1e0204'))
    h = g.math('ADD', g.math('MULTIPLY', crush, 0.3), g.math('MULTIPLY', pile, 0.15))
    return col, h, 1.0, 0.0


def wood(g):
    uv = g.scaled_uv(1, 0.12)
    rings = g.noise(14, 6, 0.6, 3.0, uv)
    grain = g.ramp(g.noise(160, 3, 0.5, 0, uv), 0.4, 0.65, 0.0, 1.0)
    dents = g.ramp(g.voronoi(30), 0.0, 0.08, 1.0, 0.0)
    base = g.mix(rings, hexc('#1e0c06'), hexc('#4a2414'))
    col = g.mix(g.math('MULTIPLY', grain, 0.45), base, hexc('#120604'))
    col = g.mix(g.math('MULTIPLY', dents, 0.5), col, hexc('#0a0402'))
    h = g.math('SUBTRACT', g.math('MULTIPLY', grain, -0.25), g.math('MULTIPLY', dents, 0.35))
    r = g.math('ADD', 0.42, g.math('MULTIPLY', grain, 0.25))
    return col, h, r, 0.0


def iron(g):
    rust = g.ramp(g.noise(5, 10, 0.7, 0.6), 0.48, 0.66, 0.0, 1.0)
    pits = g.ramp(g.voronoi(120), 0.0, 0.15, 1.0, 0.0)
    flake = g.ramp(g.noise(60, 4), 0.55, 0.62, 0.0, 1.0)
    base = g.mix(g.noise(30, 3), hexc('#1a1a1c'), hexc('#34302c'))
    col = g.mix(rust, base, g.mix(flake, hexc('#4a1e0c'), hexc('#6a3010')))
    col = g.mix(g.math('MULTIPLY', pits, 0.6), col, hexc('#0c0604'))
    h = g.math('ADD', g.math('MULTIPLY', rust, 0.3), g.math('MULTIPLY', pits, -0.5))
    r = g.math('ADD', 0.45, g.math('MULTIPLY', rust, 0.5))
    m = g.math('SUBTRACT', 0.85, g.math('MULTIPLY', rust, 0.85))
    return col, h, r, m


SETS = {'leather': leather, 'brass': brass, 'velvet': velvet, 'wood': wood, 'iron': iron}


def seamless(a, f=0.18):
    """cross-fade the image with itself shifted by half, so it tiles"""
    H, W = a.shape[:2]
    b = np.roll(np.roll(a, H // 2, 0), W // 2, 1)
    y = np.minimum(np.arange(H), H - 1 - np.arange(H)) / (H * f)
    x = np.minimum(np.arange(W), W - 1 - np.arange(W)) / (W * f)
    w = np.clip(np.minimum(y[:, None], x[None, :]), 0, 1)  # 1 inside, 0 at the border
    w = w * w * (3 - 2 * w)
    return a * w[..., None] + b * (1 - w[..., None]) if a.ndim == 3 else a * w + b * (1 - w)


def build(name):
    lb.reset()
    sc = bpy.context.scene
    sc.cycles.samples = 4
    bpy.ops.mesh.primitive_plane_add(size=1)
    pl = bpy.context.active_object
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    pl.data.materials.append(mat)
    g = NT(mat)
    col, h, r, m = SETS[name](g)
    out = g.n('ShaderNodeOutputMaterial')
    bump = g.n('ShaderNodeBump', Strength=1.0, Distance=0.01)
    g.link(h, bump.inputs['Height'])
    dif = g.n('ShaderNodeBsdfDiffuse')
    g.link(bump.outputs['Normal'], dif.inputs['Normal'])
    img_node = g.n('ShaderNodeTexImage')
    g.nt.nodes.active = img_node
    lb.select_only(pl)
    res = {}
    for key, kind, sock in (('a', 'EMIT', col), ('n', 'NORMAL', None), ('r', 'EMIT', r), ('m', 'EMIT', m)):
        img = lb.new_image(name + '_' + key, SIZE, non_color=key != 'a')
        img_node.image = img
        for l in list(out.inputs['Surface'].links):
            g.nt.links.remove(l)
        if kind == 'EMIT':
            em = g.n('ShaderNodeEmission')
            if isinstance(sock, (int, float)):
                em.inputs['Color'].default_value = (sock, sock, sock, 1)
            else:
                g.link(sock, em.inputs['Color'])
            g.link(em.outputs['Emission'], out.inputs['Surface'])
        else:
            g.link(dif.outputs['BSDF'], out.inputs['Surface'])
        sc.render.bake.use_selected_to_active = False
        bpy.ops.object.bake(type=kind)
        res[key] = lb.img_array(img)
    # albedo/normal seamless; ORM: R occlusion from the relief, G rough, B metal
    a = seamless(res['a'])
    nrm = seamless(res['n'])
    n3 = nrm[..., :3] * 2 - 1
    n3 /= np.maximum(np.linalg.norm(n3, axis=-1, keepdims=True), 1e-6)
    nrm[..., :3] = n3 * 0.5 + 0.5
    occ = np.clip(0.55 + 0.45 * n3[..., 2] ** 6, 0, 1)
    orm = np.stack([occ, seamless(res['r'][..., 0]), seamless(res['m'][..., 0]), np.ones_like(occ)], -1)
    os.makedirs(lb.OUT, exist_ok=True)
    out_sz = {}
    for key, arr, nc in (('a', a, False), ('n', nrm, True), ('m', orm, True)):
        img = lb.new_image('s_%s_%s' % (name, key), SIZE, non_color=nc)
        lb.img_set(img, arr.astype(np.float32))
        out_sz[key] = lb.save_webp(img, os.path.join(lb.OUT, 'surf_%s_%s.webp' % (name, key)), 84)
    log(name, out_sz)


for nm in (args or list(SETS)):
    build(nm)
lb.write_index()
