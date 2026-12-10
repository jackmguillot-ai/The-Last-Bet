# Real anatomy for the cast: the MakeHuman base human (CC0, fetched by
# mh_fetch.sh) morphed per character with its own macro and detail targets
# (sex, age, muscle, weight; nose, cheeks, jaw, brow, lips, ears...), posed
# into the game's seated bind pose (the same joints the rig and every
# animation use), its head fitted to the old design's eyes and mouth, then
# baked into signed distance grids. The sculptor (client/world/anatomy.js)
# uses those grids as the flesh under the clothes, hair, hats, scars and
# gore, in place of the old blended ellipsoids.
#   python mh.py <id...>   (needs the blueprints' meta.json for the joints)
import os, sys, json, gzip, math, struct
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
D = os.path.join(HERE, 'mh')
BP = os.path.join(HERE, 'blueprints')
DM = 0.1  # MakeHuman works in decimetres

# ---------------------------------------------------------------- the cast
# Each character's body and face, from the old design (FACES / BUILDS in
# anatomy.js): the same people, as real bodies. Detail values are MakeHuman
# modifier values (-1..1); a positive value loads the "-incr"/"-up"/... side.
CAST = {
    'dealer': dict(gender=0.92, age=0.82, muscle=0.3, weight=0.0, race=(0.85, 0.0, 0.15), detail={
        'cheek-volume': -1.0, 'cheek-bones': 0.9, 'cheek-inner': -0.8, 'head-fat': -1.0, 'head-age': 1.0,
        'head-scale-vert': 0.55, 'head-oval': 0.4, 'chin-height': 0.6, 'chin-prominent': 0.5, 'chin-width': -0.2,
        'forehead-temple': -1.0, 'forehead-scale-vert': 0.3, 'eye-bag': 0.6, 'eye-push1': -0.6, 'eye-push2': -0.6,
        'nose-hump': 0.3, 'nose-scale-vert': 0.15, 'nose-point-width': -0.4, 'nose-volume': -0.3,
        'mouth-upperlip-volume': -0.9, 'mouth-lowerlip-volume': -0.8, 'mouth-scale-horiz': 0.5, 'mouth-laugh-lines': 0.8,
        'ear-scale': 0.45, 'ear-flap': 0.4, 'ear-shape-pointed': 0.25,
        'neck-scale-horiz': -0.6, 'neck-scale-depth': -0.5, 'measure-neck-circ': -0.6,
        'torso-scale-depth': -0.5, 'stomach-pregnant': -0.6}),
    'widow': dict(gender=0.0, age=0.62, muscle=0.35, weight=0.22, race=(1, 0, 0), detail={
        'cheek-volume': -0.6, 'cheek-bones': 0.5, 'cheek-inner': -0.4, 'head-fat': -0.5, 'chin-width': -0.3,
        'nose-scale-horiz': -0.3, 'nose-hump': 0.15, 'nose-point-width': -0.3, 'eye-bag': 0.3, 'eye-push1': -0.3,
        'mouth-upperlip-volume': -0.1, 'mouth-lowerlip-volume': 0.0, 'ear-scale': -0.1, 'neck-scale-horiz': -0.3,
        'stomach-pregnant': -0.4}),
    'butcher': dict(gender=1.0, age=0.68, muscle=0.85, weight=0.95, race=(1, 0, 0), detail={
        'head-fat': 0.7, 'head-square': 0.6, 'chin-width': 0.6, 'chin-prominent': 0.5, 'cheek-volume': 0.5,
        'nose-scale-horiz': 0.5, 'nose-volume': 0.5, 'nose-hump': 0.4, 'nose-trans-in-out': 0.08, 'nose-point-width': 0.5, 'nose-flaring': 0.5,
        'forehead-nubian': 0.4, 'eye-bag': 0.4, 'eye-push1': -0.3, 'mouth-lowerlip-volume': 0.3, 'ear-scale': 0.15, 'ear-flap': 0.3,
        'neck-double': 0.8, 'measure-neck-circ': 0.8, 'stomach-pregnant': 0.5}),
    'gent': dict(gender=1.0, age=0.72, muscle=0.45, weight=0.55, race=(1, 0, 0), detail={
        'head-scale-vert': 0.25, 'head-oval': 0.3, 'nose-hump': 0.8, 'nose-scale-vert': 0.35, 'nose-point-down': 0.3, 'nose-volume': 0.2,
        'chin-prominent': 0.3, 'chin-height': 0.2, 'mouth-upperlip-volume': -0.5, 'mouth-lowerlip-volume': -0.3,
        'cheek-volume': 0.1, 'eye-bag': 0.5, 'ear-scale': 0.1, 'neck-double': 0.2, 'stomach-pregnant': 0.25}),
    'drifter': dict(gender=1.0, age=0.64, muscle=0.6, weight=0.3, race=(0.9, 0.0, 0.1), detail={
        'cheek-volume': -0.7, 'cheek-bones': 0.6, 'head-fat': -0.5, 'head-square': 0.3, 'chin-width': 0.3, 'chin-prominent': 0.3,
        'forehead-nubian': 0.5, 'eye-push1': -0.5, 'eye-push2': -0.4, 'eye-bag': 0.4, 'nose-hump': 0.35, 'nose-volume': 0.1,
        'mouth-upperlip-volume': -0.4, 'mouth-lowerlip-volume': -0.2, 'neck-scale-horiz': -0.1}),
    'debtor': dict(gender=1.0, age=0.58, muscle=0.25, weight=0.1, race=(1, 0, 0), detail={
        'cheek-volume': -0.9, 'cheek-bones': 0.5, 'cheek-inner': -0.6, 'head-fat': -0.8, 'eye-push1': -0.7, 'eye-push2': -0.6,
        'eye-bag': 1.0, 'eye-bag-height': 0.4, 'forehead-temple': -0.6, 'chin-width': -0.2, 'nose-hump': 0.1,
        'mouth-lowerlip-volume': 0.1, 'mouth-angles': -0.6, 'ear-scale': 0.3, 'ear-flap': 0.3,
        'neck-scale-horiz': -0.4, 'measure-neck-circ': -0.4, 'stomach-pregnant': -0.5}),
    'saint': dict(gender=0.0, age=1.0, muscle=0.2, weight=0.15, race=(1, 0, 0), detail={
        'cheek-volume': -0.9, 'cheek-bones': 0.5, 'cheek-inner': -0.6, 'head-fat': -0.7, 'head-age': 1.0, 'forehead-temple': -0.8,
        'eye-push1': -0.6, 'eye-push2': -0.5, 'eye-bag': 0.7, 'nose-hump': 0.5, 'nose-point-down': 0.4, 'nose-scale-vert': 0.2,
        'mouth-upperlip-volume': -1.0, 'mouth-lowerlip-volume': -0.8, 'mouth-angles': -0.5, 'chin-width': -0.3,
        'ear-scale': 0.4, 'ear-lobe': 0.6, 'neck-scale-horiz': -0.5, 'measure-neck-circ': -0.5, 'stomach-pregnant': -0.2}),
    'kid': dict(gender=0.85, age=0.36, muscle=0.35, weight=0.3, race=(1, 0, 0), detail={
        'head-round': 0.3, 'cheek-volume': 0.2, 'nose-scale-horiz': -0.2, 'nose-scale-vert': -0.2, 'nose-point-up': 0.2,
        'eye-scale': 0.25, 'chin-width': -0.3, 'chin-prominent': -0.2, 'ear-scale': 0.3, 'ear-flap': 0.4,
        'mouth-lowerlip-volume': 0.2, 'neck-scale-horiz': -0.4}),
    'masque': dict(gender=1.0, age=0.6, muscle=0.5, weight=0.4, race=(1, 0, 0), detail={
        'cheek-volume': -0.3, 'cheek-bones': 0.3, 'head-oval': 0.4, 'nose-hump': 0.2, 'chin-prominent': 0.2,
        'mouth-upperlip-volume': -0.2, 'eye-push1': -0.2}),
}

# ---------------------------------------------------------------- data
def base():
    cache = os.path.join(D, 'base.npz')
    if os.path.exists(cache):
        z = np.load(cache)
        return z['v'], z['f'], z['fg'], [str(s) for s in z['groups']]
    V, F, FG, groups = [], [], [], []
    g = -1
    for line in open(os.path.join(D, 'base.obj')):
        if line.startswith('v '):
            V.append([float(t) for t in line.split()[1:4]])
        elif line.startswith('g '):
            groups.append(line.split()[1]); g = len(groups) - 1
        elif line.startswith('f '):
            ids = [int(t.split('/')[0]) - 1 for t in line.split()[1:]]
            if len(ids) == 3: ids.append(ids[2])
            F.append(ids[:4]); FG.append(g)
    v, f, fg = np.array(V, np.float64), np.array(F, np.int32), np.array(FG, np.int32)
    np.savez(cache, v=v, f=f, fg=fg, groups=np.array(groups))
    return v, f, fg, groups


_T = {}
def target(name):
    if name in _T: return _T[name]
    for p in (os.path.join(D, 'targets', name + '.target'), os.path.join(D, 'targets', name + '.target.gz')):
        if os.path.exists(p):
            op = gzip.open if p.endswith('.gz') else open
            idx, dd = [], []
            for line in op(p, 'rt'):
                if not line.strip() or line[0] == '#': continue
                t = line.split()
                idx.append(int(t[0])); dd.append([float(t[1]), float(t[2]), float(t[3])])
            _T[name] = (np.array(idx, np.int64), np.array(dd, np.float64).reshape(-1, 3))
            return _T[name]
    _T[name] = None
    return None


def macro(gender, age, muscle, weight, race):
    gw = {'female': 1 - gender, 'male': gender}
    if age < 0.5:
        t = (max(age, 0.1875) - 0.1875) / (0.5 - 0.1875)
        aw = {'child': 1 - t, 'young': t, 'old': 0.0}
    else:
        t = (age - 0.5) / 0.5
        aw = {'child': 0.0, 'young': 1 - t, 'old': t}
    def tri(x, n):
        return {n[0]: 1 - x / 0.5, n[1]: x / 0.5, n[2]: 0.0} if x < 0.5 else {n[0]: 0.0, n[1]: 1 - (x - 0.5) / 0.5, n[2]: (x - 0.5) / 0.5}
    mw = tri(muscle, ['minmuscle', 'averagemuscle', 'maxmuscle'])
    ww = tri(weight, ['minweight', 'averageweight', 'maxweight'])
    out = {}
    for g, a_, m, w in ((g, a_, m, w) for g in gw for a_ in aw for m in mw for w in ww):
        k = gw[g] * aw[a_] * mw[m] * ww[w]
        if k > 1e-6: out[f'macrodetails/universal-{g}-{a_}-{m}-{w}'] = k
    for r, rv in zip(['caucasian', 'african', 'asian'], race):
        for g in gw:
            for a_ in aw:
                k = rv * gw[g] * aw[a_]
                if k > 1e-6: out[f'macrodetails/{r}-{g}-{a_}'] = k
    return out


GROUP = {'cheek': 'cheek', 'chin': 'chin', 'nose': 'nose', 'head': 'head', 'mouth': 'mouth', 'eye': 'eyes', 'forehead': 'forehead',
         'neck': 'neck', 'measure': 'neck', 'ear': 'ears', 'torso': 'torso', 'stomach': 'stomach', 'eyebrows': 'eyebrows'}
PAIRS = [('decr', 'incr'), ('down', 'up'), ('in', 'out'), ('backward', 'forward'), ('less', 'more'), ('concave', 'convex'),
         ('compress', 'uncompress'), ('square', 'round'), ('pointed', 'triangle')]


def detail_targets(name, v):
    """'nose-hump', 0.8 -> [('nose/nose-hump-incr', 0.8)] (both sides for l-/r- targets)"""
    grp = GROUP.get(name.split('-')[0], name.split('-')[0])
    if name == 'measure-neck-circ': grp = 'neck'
    if name.startswith('measure-') and name != 'measure-neck-circ': grp = 'torso'
    out = []
    for neg, pos in PAIRS:
        n = f'{name}-{pos if v > 0 else neg}'
        for pre in ('', 'l-', 'r-'):
            t = f'{grp}/{pre}{n}'
            if target(t) is not None: out.append((t, abs(v)))
        if out: return out
    # names that already carry their side ('nose-point-down', 'ear-shape-pointed')
    for pre in ('', 'l-', 'r-'):
        t = f'{grp}/{pre}{name}'
        if target(t) is not None: out.append((t, abs(v)))
    if not out: print('mh: no target for', name)
    return out


def morph(cid):
    v, f, fg, groups = base()
    c = CAST[cid]
    w = macro(c['gender'], c['age'], c['muscle'], c['weight'], c['race'])
    for k, d in c['detail'].items():
        for t, a in detail_targets(k, d): w[t] = w.get(t, 0) + a
    v = v.copy()
    for t, a in w.items():
        T = target(t)
        if T is None or not len(T[0]): continue
        v[T[0]] += T[1] * a
    return v * DM, f, fg, groups


# ---------------------------------------------------------------- skeleton
def skeleton(v):
    s = json.load(open(os.path.join(D, 'default.mhskel')))
    J = {k: v[np.array(ix)].mean(0) for k, ix in s['joints'].items()}
    bones = {}
    for b, d in s['bones'].items():
        bones[b] = dict(head=J[d['head']], tail=J[d['tail']], parent=d['parent'])
    return bones


_W = None
def weights(nv, bone_names):
    global _W
    if _W is None:
        _W = json.load(open(os.path.join(D, 'default_weights.mhw')))['weights']
    W = np.zeros((nv, len(bone_names)), np.float32)
    for i, b in enumerate(bone_names):
        for vi, wv in _W.get(b, []):
            W[vi, i] = wv
    s = W.sum(1, keepdims=True)
    return W / np.maximum(s, 1e-9)


def rot_between(a, b):
    a = a / np.linalg.norm(a); b = b / np.linalg.norm(b)
    c = np.cross(a, b); s = np.linalg.norm(c); d = float(a @ b)
    if s < 1e-9:
        if d > 0: return np.eye(3)
        p = np.cross(a, [1, 0, 0]) if abs(a[0]) < 0.9 else np.cross(a, [0, 1, 0])
        return axis_angle(p / np.linalg.norm(p), math.pi)
    return axis_angle(c / s, math.atan2(s, d))


def axis_angle(k, ang):
    k = np.asarray(k, np.float64); k = k / np.linalg.norm(k)
    K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]])
    return np.eye(3) + math.sin(ang) * K + (1 - math.cos(ang)) * K @ K


def ancestors(bones, b):
    out = []
    while b:
        out.append(b); b = bones[b]['parent']
    return out


def pose(cid, v, J):
    """Put the morphed human into the game's bind pose: torso on the hips,
    arms reaching onto the felt, thighs on the seat, shins to the floor.
    -> posed vertices, bones (posed heads), per-vertex weights"""
    bones = skeleton(v)
    names = list(bones)
    W = weights(len(v), names)
    J = {k: np.array(x, np.float64) for k, x in J.items() if isinstance(x, list) and len(x) == 3}
    # 1. one uniform scale and a shift: hips and the base of the neck where the rig has them
    hip = (bones['upperleg01.L']['head'] + bones['upperleg01.R']['head']) / 2
    neck = bones['neck01']['head']
    jhip = (J['thighL'] + J['thighR']) / 2
    s0 = (J['neck'][1] - jhip[1]) / (neck[1] - hip[1])
    off = jhip - hip * s0
    v = v * s0 + off
    for b in bones.values():
        b['head'] = b['head'] * s0 + off; b['tail'] = b['tail'] * s0 + off
    # 2. rotations (global) and stretch along the bone for the chains we pose
    G = {b: None for b in names}
    S = {b: None for b in names}
    def stretch(u, k):
        u = u / np.linalg.norm(u)
        return np.eye(3) + (k - 1) * np.outer(u, u)
    # lean the whole trunk so the neck sits over the hips as in the rig
    a = neck * s0 + off - jhip; t = J['neck'] - jhip
    lean = rot_between(np.array([0, a[1], a[2]]), np.array([0, t[1], t[2]]))
    for b in ('spine05',):
        G[b] = lean
    def fk():
        # posed heads, given G/S (inherit from the parent where unset)
        A, H = {}, {}
        for b in names:  # parents first
            pass
        order = sorted(names, key=lambda b: len(ancestors(bones, b)))
        Gf = {}
        for b in order:
            p = bones[b]['parent']
            g = G[b] if G[b] is not None else (Gf[p] if p else np.eye(3))
            Gf[b] = g
            sc = S[b] if S[b] is not None else np.eye(3)
            A[b] = g @ sc
            H[b] = bones[b]['head'] if not p else H[p] + A[p] @ (bones[b]['head'] - bones[p]['head'])
        return A, H
    for side in 'LR':
        A, H = fk()
        # upper arm: from the (leaned) shoulder to the rig's elbow
        ua0 = bones['upperarm01.' + side]['head']; el0 = bones['lowerarm01.' + side]['head']; wr0 = bones['wrist.' + side]['head']
        sh = H['upperarm01.' + side]
        d_rest = el0 - ua0; d_new = J['farm' + side] - sh
        R = rot_between(d_rest, d_new)
        Sx = stretch(d_rest, np.linalg.norm(d_new) / np.linalg.norm(d_rest))
        for b in ('upperarm01.', 'upperarm02.'):
            G[b + side] = R; S[b + side] = Sx
        # forearm: elbow to the rig's wrist, the palm turned down onto the felt
        f_rest = wr0 - el0; f_new = J['hand' + side] - J['farm' + side]
        Rm = rot_between(f_rest, f_new)
        thumb = bones['finger2-1.' + side]['head'] - bones['finger5-1.' + side]['head']
        fu = f_new / np.linalg.norm(f_new)
        tr = Rm @ thumb; tr -= fu * (tr @ fu); tr /= np.linalg.norm(tr)
        # palm down: the thumb side points across, toward the body's middle
        want = np.cross(fu, [0, 1, 0]) * (1 if side == 'L' else -1)
        want -= fu * (want @ fu); want /= np.linalg.norm(want)
        ang = math.atan2(float(np.cross(tr, want) @ fu), float(tr @ want))
        Sf = stretch(f_rest, np.linalg.norm(f_new) / np.linalg.norm(f_rest))
        G['lowerarm01.' + side] = axis_angle(fu, ang * 0.5) @ Rm; S['lowerarm01.' + side] = Sf
        G['lowerarm02.' + side] = axis_angle(fu, ang) @ Rm; S['lowerarm02.' + side] = Sf
        G['wrist.' + side] = axis_angle(fu, ang) @ Rm
        # legs: hip to the rig's knee, knee to the ankle, the foot flat
        A, H = fk()
        hp0 = bones['upperleg01.' + side]['head']; kn0 = bones['lowerleg01.' + side]['head']; an0 = bones['foot.' + side]['head']
        hp = H['upperleg01.' + side]
        d_rest = kn0 - hp0; d_new = J['shin' + side] - hp
        R = rot_between(d_rest, d_new); Sx = stretch(d_rest, np.linalg.norm(d_new) / np.linalg.norm(d_rest))
        for b in ('upperleg01.', 'upperleg02.'):
            G[b + side] = R; S[b + side] = Sx
        s_rest = an0 - kn0; s_new = J['foot' + side] - J['shin' + side]
        R = rot_between(s_rest, s_new); Sx = stretch(s_rest, np.linalg.norm(s_new) / np.linalg.norm(s_rest))
        for b in ('lowerleg01.', 'lowerleg02.'):
            G[b + side] = R; S[b + side] = Sx
        G['foot.' + side] = np.eye(3)
    A, H = fk()
    # 3. skin
    out = np.zeros_like(v)
    for i, b in enumerate(names):
        w = W[:, i]
        m = w > 1e-5
        if not m.any(): continue
        p = (v[m] - bones[b]['head']) @ A[b].T + H[b]
        out[m] += p * w[m, None]
    posed = {b: dict(head=H[b], A=A[b]) for b in names}
    return out, posed, W, names, s0


def head_weight(W, names, bones_rest):
    """how much each vertex belongs to the head (for fitting it alone)"""
    s = json.load(open(os.path.join(D, 'default.mhskel')))['bones']
    def under_head(b):
        while b:
            if b == 'head': return True
            b = s[b]['parent']
        return False
    cols = [i for i, b in enumerate(names) if under_head(b)]
    w = W[:, cols].sum(1)
    if 'neck03' in names: w += W[:, names.index('neck03')] * 0.6
    if 'neck02' in names: w += W[:, names.index('neck02')] * 0.2
    return np.clip(w, 0, 1)


def fit_head(cid, v, f, fg, groups, W, names, meta):
    """move/scale the head so its eyes and mouth sit where the rig's eyes,
    lids and teeth are; blend it into the neck"""
    J = meta['J']
    hc = np.array(J['headC'])
    F = meta['spec']['face']
    lf = F.get('longFace', 1)
    my = -0.056 * lf
    eyeC = {s: np.array(meta['eyeC'][s]) for s in 'LR'}
    gi = {g: i for i, g in enumerate(groups)}
    def gverts(g):
        return np.unique(f[fg == gi[g]].ravel())
    eL = v[gverts('helper-l-eye')].mean(0); eR = v[gverts('helper-r-eye')].mean(0)
    # the bite: where the upper incisors' edge meets the lower
    tu = v[gverts('helper-upper-teeth')]; tl = v[gverts('helper-lower-teeth')]
    front_u = tu[np.abs(tu[:, 0]) < 0.006]; front_l = tl[np.abs(tl[:, 0]) < 0.006]
    bite = np.array([0, (front_u[:, 1].min() + front_l[:, 1].max()) / 2, max(front_u[:, 2].max(), front_l[:, 2].max())])
    em = (eL + eR) / 2
    tm = (eyeC['L'] + eyeC['R']) / 2
    s = np.linalg.norm(eyeC['L'] - eyeC['R']) / np.linalg.norm(eL - eR)
    # vertical: eye line -> mouth line as the design has it
    # (no squash: the face keeps its real proportions; the sculptor puts the
    # mouth's cut and the teeth on this mouth line instead of the old one)
    ky = 1.0
    w = head_weight(W, names, None)
    q = (v - em) * s
    below = q[:, 1] < 0
    q[below, 1] *= ky
    tgt = q + tm
    out = v + (tgt - v) * w[:, None]
    # the head's own eyeballs shrink inside the rig's (which turn and blink)
    r_in = 0.0112
    for g, e in (('helper-l-eye', 'L'), ('helper-r-eye', 'R')):
        ix = gverts(g)
        c = out[ix].mean(0)
        rr = np.linalg.norm(out[ix] - c, axis=1).mean()
        out[ix] = c + (out[ix] - c) * (r_in / rr)
    info = dict(scale=float(s), ky=float(ky), teethZ=float(((bite[2] - em[2]) * s + tm[2]) - hc[2]),
                biteY=float((bite[1] - em[1]) * s * ky + tm[1] - hc[1]))
    return out, info


# ---------------------------------------------------------------- distance grids
def tris(f, fg, groups, keep):
    gi = [i for i, g in enumerate(groups) if g in keep]
    q = f[np.isin(fg, gi)]
    t = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
    return t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]


def parity(v, t, lo, n, h):
    """inside by ray parity along +z (third coordinate): bool grid n"""
    A, B, C = v[t[:, 0]], v[t[:, 1]], v[t[:, 2]]
    hits = np.zeros((n[0], n[1], n[2] + 1), np.int32)
    xmn = np.floor((np.minimum(np.minimum(A[:, 0], B[:, 0]), C[:, 0]) - lo[0]) / h).astype(int)
    xmx = np.floor((np.maximum(np.maximum(A[:, 0], B[:, 0]), C[:, 0]) - lo[0]) / h).astype(int)
    ymn = np.floor((np.minimum(np.minimum(A[:, 1], B[:, 1]), C[:, 1]) - lo[1]) / h).astype(int)
    ymx = np.floor((np.maximum(np.maximum(A[:, 1], B[:, 1]), C[:, 1]) - lo[1]) / h).astype(int)
    ok = (xmx >= 0) & (xmn < n[0]) & (ymx >= 0) & (ymn < n[1])
    idx = np.nonzero(ok)[0]
    wx = (xmx - xmn + 1)[idx]; wy = (ymx - ymn + 1)[idx]
    cnt = wx * wy
    rep = np.repeat(idx, cnt)
    k = np.arange(cnt.sum()) - np.repeat(np.cumsum(cnt) - cnt, cnt)
    ix = xmn[rep] + k % np.repeat(wx, cnt)
    iy = ymn[rep] + k // np.repeat(wx, cnt)
    keep = (ix >= 0) & (ix < n[0]) & (iy >= 0) & (iy < n[1])
    rep, ix, iy = rep[keep], ix[keep], iy[keep]
    px = lo[0] + ix * h + 1e-7; py = lo[1] + iy * h + 1.3e-7
    a, b, c = A[rep], B[rep], C[rep]
    det = (b[:, 1] - c[:, 1]) * (a[:, 0] - c[:, 0]) + (c[:, 0] - b[:, 0]) * (a[:, 1] - c[:, 1])
    good = np.abs(det) > 1e-14
    l1 = ((b[:, 1] - c[:, 1]) * (px - c[:, 0]) + (c[:, 0] - b[:, 0]) * (py - c[:, 1])) / np.where(good, det, 1)
    l2 = ((c[:, 1] - a[:, 1]) * (px - c[:, 0]) + (a[:, 0] - c[:, 0]) * (py - c[:, 1])) / np.where(good, det, 1)
    l3 = 1 - l1 - l2
    m = good & (l1 >= 0) & (l2 >= 0) & (l3 >= 0)
    z = l1 * a[:, 2] + l2 * b[:, 2] + l3 * c[:, 2]
    iz = np.clip(np.ceil((z - lo[2]) / h).astype(int), 0, n[2])
    np.add.at(hits, (ix[m], iy[m], iz[m]), 1)
    # slot k holds the hits in (z_k-1, z_k]: those above voxel k are slots k+1...
    above = np.cumsum(hits[:, :, ::-1], axis=2)[:, :, ::-1]
    return above[:, :, 1:] % 2 == 1


def sdf_grid(v, t, lo, hi, h, pockets=0, eyes=None):
    """signed distance (m, negative inside) on a grid over [lo, hi]: inside by
    ray parity along +z, distance to dense surface samples"""
    from scipy.spatial import cKDTree
    lo = np.asarray(lo, np.float64); hi = np.asarray(hi, np.float64)
    n = np.ceil((hi - lo) / h).astype(int) + 1
    A, B, C = v[t[:, 0]], v[t[:, 1]], v[t[:, 2]]
    # --- inside: ray parity along each axis, majority vote (the real body
    # has open nostrils, ear canals and a mouth line that fool one axis)
    votes = np.zeros(tuple(n), np.int8)
    for ax in range(3):
        perm = [(ax + 1) % 3, (ax + 2) % 3, ax]
        votes += parity(v[:, perm], t, lo[perm], n[perm], h).transpose(np.argsort(perm))
    inside_v = votes >= 2
    filled = None
    if pockets:
        # the base mesh is hollow behind the lips (the mouth bag) and its
        # nostrils open into it: from the front they read as black pinholes.
        # Air that the open room can't reach through a gap wider than
        # `pockets` voxels is a pocket: fill it (the eyes keep their gaps).
        from scipy.ndimage import binary_erosion, binary_dilation, label
        ball = np.zeros((3, 3, 3), bool); ball[1, :, 1] = ball[:, 1, 1] = ball[1, 1, :] = True
        air = binary_erosion(~inside_v, ball, iterations=pockets, border_value=1)
        lab, _ = label(air)
        edge = np.unique(np.concatenate([lab[0].ravel(), lab[-1].ravel(), lab[:, 0].ravel(), lab[:, -1].ravel(), lab[:, :, 0].ravel(), lab[:, :, -1].ravel()]))
        room = binary_dilation(np.isin(lab, edge[edge > 0]), ball, iterations=pockets + 1) & ~inside_v
        filled = ~inside_v & ~room
        if eyes is not None:
            g = lo + np.stack(np.nonzero(filled), 1) * h
            far = np.ones(len(g), bool)
            for e in eyes: far &= np.linalg.norm(g - e, axis=1) > 0.0135
            f2 = np.zeros_like(filled); f2[tuple(np.nonzero(filled)[i][far] for i in range(3))] = True
            filled = f2
        print('  pockets filled', int(filled.sum()))
        if os.environ.get('MH_DEBUG'):
            fl, nf = label(filled)
            for i in range(1, nf + 1):
                idx = np.argwhere(fl == i)
                if len(idx) > 50: print('   ', len(idx), np.round(lo + idx.min(0) * h, 3), np.round(lo + idx.max(0) * h, 3))
        inside_v = inside_v | filled
    A, B, C = v[t[:, 0]], v[t[:, 1]], v[t[:, 2]]
    # --- distance: dense samples on the triangles near the grid
    near = np.all((np.minimum(np.minimum(A, B), C) < hi + 0.03) & (np.maximum(np.maximum(A, B), C) > lo - 0.03), 1)
    A, B, C = A[near], B[near], C[near]
    e = np.maximum(np.linalg.norm(B - A, axis=1), np.maximum(np.linalg.norm(C - B, axis=1), np.linalg.norm(A - C, axis=1)))
    step = h * 0.4
    # each triangle sampled on a barycentric lattice fine enough for its size
    M = np.maximum(1, np.ceil(e / step).astype(int))
    pts = []
    for m in np.unique(M):
        sel = M == m
        a, b, c = A[sel], B[sel], C[sel]
        for i in range(m + 1):
            for j in range(m + 1 - i):
                pts.append(a + (b - a) * (i / m) + (c - a) * (j / m))
    P = np.unique(np.round(np.concatenate(pts), 6), axis=0)
    tree = cKDTree(P)
    # far from the skin a distance transform of the inside mask is enough;
    # near it (the band the mesher and the blends read) the exact distance
    from scipy.ndimage import distance_transform_edt as edt
    out = np.where(inside_v, -edt(inside_v), edt(~inside_v)).astype(np.float32) * h
    band = np.nonzero(np.abs(out) < h * 3.5)
    q = lo + np.stack(band, 1) * h
    d, _ = tree.query(q, workers=-1)
    out[band] = np.where(inside_v[band], -d, d)
    if filled is not None and filled.any():
        # round the filled pockets: plain voxel distances there, since the
        # sampled skin inside them no longer bounds anything
        from scipy.ndimage import binary_dilation
        near = binary_dilation(filled, iterations=3)
        vox = np.where(inside_v, -(edt(inside_v) - 0.5), edt(~inside_v) - 0.5).astype(np.float32) * h
        out[near] = vox[near]
    return out, n


# MakeHuman bone -> the rig's bone
def our_bone(b):
    side = b[-1] if b.endswith(('.L', '.R')) else ''
    n = b[:-2] if side else b
    if n in ('root', 'spine05', 'pelvis'): return 'pelvis'
    if n in ('spine04', 'spine03'): return 'spine'
    if n in ('spine02', 'spine01', 'breast'): return 'chest'
    if n == 'neck01': return 'neck'
    if n in ('neck02', 'neck03'): return 'neck'
    if n in ('clavicle', 'shoulder01'): return 'clav' + side
    if n.startswith('upperarm'): return 'uarm' + side
    if n.startswith('lowerarm'): return 'farm' + side
    if n.startswith(('wrist', 'finger', 'metacarpal')): return 'hand' + side
    if n.startswith('upperleg'): return 'thigh' + side
    if n.startswith('lowerleg'): return 'shin' + side
    if n.startswith(('foot', 'toe')): return 'foot' + side
    if n == 'jaw' or n.startswith(('tongue',)): return 'jaw'
    return 'head'


def weight_grid(v, W, names, keep, lo, hi, h):
    """the rig's skin weights around the body: top 4 bones per voxel"""
    from scipy.spatial import cKDTree
    ours = sorted({our_bone(b) for b in names})
    M = np.zeros((len(names), len(ours)), np.float32)
    for i, b in enumerate(names): M[i, ours.index(our_bone(b))] = 1
    Wo = W[keep] @ M
    tree = cKDTree(v[keep])
    lo = np.asarray(lo); n = np.ceil((np.asarray(hi) - lo) / h).astype(int) + 1
    g = np.stack(np.meshgrid(*[lo[i] + np.arange(n[i]) * h for i in range(3)], indexing='ij'), -1).reshape(-1, 3)
    d, ix = tree.query(g, k=6, workers=-1)
    w = 1 / np.maximum(d, 1e-4) ** 2
    acc = (Wo[ix] * w[..., None]).sum(1) / w.sum(1, keepdims=True)
    top = np.argsort(-acc, 1)[:, :4]
    tw = np.take_along_axis(acc, top, 1)
    tw /= np.maximum(tw.sum(1, keepdims=True), 1e-9)
    return ours, top.astype(np.uint8).reshape(*n, 4), np.round(tw * 255).astype(np.uint8).reshape(*n, 4), n


def write_grid(path, grids, info, extra=()):
    """LBA1 | u32 json length | json | int16 grids (0.02 mm units, z fastest)"""
    hdr = dict(info)
    hdr['grids'] = {}
    blobs = []
    off = 0
    for name, (g, lo, h) in grids.items():
        q = np.clip(np.round(g / 2e-5), -32767, 32767).astype('<i2')
        hdr['grids'][name] = dict(lo=[float(x) for x in lo], h=h, n=list(g.shape), off=off, unit=2e-5)
        b = q.tobytes(); blobs.append(b); off += len(b)
    for name, arr, meta in extra:
        hdr['grids'][name] = dict(meta, off=off, n=list(arr.shape), type='u8')
        b = arr.tobytes(); blobs.append(b); off += len(b)
    js = json.dumps(hdr).encode()
    js += b' ' * ((-len(js)) % 4)
    with open(path, 'wb') as fo:
        fo.write(b'LBA1' + struct.pack('<I', len(js)) + js)
        for b in blobs: fo.write(b)


def build(cid, preview=None):
    meta = json.load(open(os.path.join(BP, 'char_' + cid, 'meta.json')))
    v, f, fg, groups = morph(cid)
    vp, posed, W, names, s0 = pose(cid, v, meta['J'])
    vh, info = fit_head(cid, vp, f, fg, groups, W, names, meta)
    info['s0'] = float(s0)
    hc = np.array(meta['J']['headC'])
    t_body = tris(f, fg, groups, ['body'])
    t_head = tris(f, fg, groups, ['body', 'helper-l-eye', 'helper-r-eye'])
    gi0 = {g: i for i, g in enumerate(groups)}
    eye_c = [vh[np.unique(f[fg == gi0[g]].ravel())].mean(0) - hc for g in ('helper-l-eye', 'helper-r-eye')]
    gh, nh = sdf_grid(vh - hc, t_head, [-0.13, -0.26, -0.13], [0.13, 0.2, 0.16], 0.0015, pockets=2, eyes=eye_c)
    gb, nb = sdf_grid(vh, t_body, [-0.42, 0.0, -0.3], [0.42, 1.3, 0.72], 0.005)
    gi = {g: i for i, g in enumerate(groups)}
    keep = np.unique(f[fg == gi['body']].ravel())
    ours, wb, ww, nw = weight_grid(vh, W, names, keep, [-0.42, 0.0, -0.3], [0.42, 1.3, 0.72], 0.01)
    info['bones'] = ours
    # the ears' outer rim (for the butcher's cauliflower ears)
    info['earX'] = float(np.percentile(np.abs(vh[keep][:, 0] - hc[0])[(np.abs(vh[keep][:, 1] - hc[1]) < 0.02) & (np.abs(vh[keep][:, 2] - hc[2] + 0.01) < 0.02)], 99))
    out = os.path.join(BP, 'char_' + cid, 'anat.lba')
    wm = dict(lo=[-0.42, 0.0, -0.3], h=0.01)
    write_grid(out, {'head': (gh, [-0.13, -0.26, -0.13], 0.0015), 'body': (gb, [-0.42, 0.0, -0.3], 0.005)}, info,
               extra=[('wbone', wb, wm), ('wval', ww, wm)])
    np.savez(os.path.join(BP, 'char_' + cid, 'anat_mesh.npz'), v=vh.astype(np.float32), t=t_head.astype(np.int32))
    print(cid, 'anat', info, 'head', nh, 'body', nb, os.path.getsize(out))
    return vh, t_head, info


if __name__ == '__main__':
    for cid in sys.argv[1:] or list(CAST):
        build(cid)
