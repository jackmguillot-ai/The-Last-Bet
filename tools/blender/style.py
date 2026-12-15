# The look of the Blender rebuild: per-character settings, the sculpted
# detail (numpy, on the detailed mesh), the bake materials (Blender shader
# nodes: pores, fibres, hair strands, grime) and a Cycles preview.
# Everything is driven by the old design's own data (spec.face: age, gaunt,
# wrinkles, stubble, scars...) so each character stays itself: only sharper,
# dirtier, more alive, more wrong.
import bpy, math, os
import numpy as np
import lb
from lb import noise3, fbm, ufbm, smoothstep

CHAR = {
    '_default': dict(atlas=1024, bodyFaces=26000, headFaces=16000, handFaces=5000, blood=0.15, grime=0.5, qa=86, qn=84, qm=80),
    'dealer': dict(atlas=2048, bodyFaces=34000, headFaces=30000, handFaces=8000, blood=0.55, grime=0.7, qa=88, qn=86, qm=82),
    'butcher': dict(blood=0.9, grime=0.8),
    'debtor': dict(blood=0.35, grime=0.75),
    'drifter': dict(blood=0.2, grime=0.85),
    'widow': dict(blood=0.1, grime=0.3),
    'saint': dict(blood=0.15, grime=0.45),
    'gent': dict(blood=0.1, grime=0.35),
    'kid': dict(blood=0.12, grime=0.55),
    'masque': dict(blood=0.25, grime=0.5),
}
for k, v in list(CHAR.items()):
    if k != '_default':
        CHAR[k] = {**CHAR['_default'], **v}


def ridge(x, sharp=6.0):
    """thin peaks at the integers of x"""
    return (1 - np.abs(np.sin(np.pi * x))) ** sharp


def seg_param(p, a, b):
    a, b = np.asarray(a, np.float32), np.asarray(b, np.float32)
    ab = b - a
    L2 = max(float(ab @ ab), 1e-9)
    t = np.clip(((p - a) @ ab) / L2, 0, 1)
    q = a + t[:, None] * ab
    return t, np.linalg.norm(p - q, axis=1), ab / math.sqrt(L2), math.sqrt(L2)


def detail(cid, part, p, nrm, col, mat, R, e, meta):
    """-> displacement along the normal (m), albedo (n,3) sRGB, roughness (n,)"""
    n = len(p)
    ST = CHAR.get(cid, CHAR['_default'])
    F = meta['spec']['face']
    J = {k: np.array(v, np.float32) for k, v in meta['J'].items() if isinstance(v, list) and len(v) == 3}
    age = F.get('age', 0.4)
    gaunt = F.get('gaunt', 0.3)
    wr = F.get('wrinkles', 0) + age * 0.6
    disp = np.zeros(n, np.float32)
    c = col.copy()
    rough = mat[:, 0].copy()
    skin, cloth, hair = R['skin'], R['cloth'] + R['satin'] * 0.5 + R['wool'] * 0.3, R['hair']
    seed = (sum(map(ord, cid)) % 97) * 1.37
    ps = p + seed

    # ---- curvature (cavities collect grime, edges wear)
    lap = lb.smooth_field(e, n, p, iters=3, k=0.6) - p
    cav = (lap * nrm).sum(1)  # >0 concave
    cav_n = np.clip(cav / (np.percentile(np.abs(cav), 95) + 1e-9), -1, 1)

    # ---- skin: creases, fine wrinkles, veins, mottling
    if skin.max() > 0:
        fw = fbm(ps * 260, 3)
        fine = ridge(ps[:, 1] * 330 + fw * 2.2, 4) * smoothstep(0.1, 0.9, wr)
        disp -= skin * fine * 0.00012 * (0.6 + wr)
        # veins: ridged noise, raised, bluish under thin skin
        vn = np.abs(fbm(ps * np.array([30, 55, 30]), 3)) / 0.176
        vein = smoothstep(0.09, 0.0, vn) * smoothstep(0.45, 0.7, ufbm(ps * 9 + 5, 2)) * smoothstep(0.1, 0.9, gaunt * 0.7 + age * 0.4)
        disp += skin * vein * 0.00028
        c = c * (1 - skin[:, None] * vein[:, None] * 0.35) + skin[:, None] * vein[:, None] * 0.35 * np.array([0.33, 0.32, 0.42]) * c.mean(1, keepdims=True) * 2.2
        # mottling: blood under the skin, liver spots for the old
        mo = (ufbm(ps * 34, 4) - 0.5) * 0.8
        c *= 1 + skin[:, None] * (mo[:, None] * np.array([0.12, -0.02, -0.06]))
        spots = smoothstep(0.93, 0.97, ufbm(ps * 140, 3)) * smoothstep(0.4, 1, age)
        c *= 1 - skin[:, None] * spots[:, None] * np.array([0.25, 0.32, 0.4])
        # sickly: cavities go grey-green, ridges stay warm
        c *= 1 + skin[:, None] * np.clip(cav_n, 0, 1)[:, None] * np.array([-0.22, -0.18, -0.2])
        rough = rough * (1 - skin) + skin * (0.5 + fbm(ps * 120, 2) * 0.12 - np.clip(cav_n, 0, 1) * 0.12)
        if cid == 'dealer':
            # THE HOUSE has been dead a while: a waxy grey-yellow pallor, livid
            # patches where the blood has settled, and the marbling of
            # decomposition, a branching net of dark green-violet veins. The
            # wounds (raw red, painted by the sculptor) keep their colour.
            keep = 1 - smoothstep(0.17, 0.3, c[:, 0] - c[:, 1])
            sk = skin * keep
            gray = c.mean(1, keepdims=True)
            c = c * (1 - sk[:, None] * 0.38) + sk[:, None] * 0.38 * gray * np.array([1.04, 1.02, 0.84])
            livid = smoothstep(0.55, 0.82, ufbm(ps * 11 + 7, 3))
            c *= 1 - sk[:, None] * livid[:, None] * np.array([0.12, 0.28, 0.14])
            mv = np.abs(fbm(ps * np.array([24, 44, 24]), 4)) / 0.176
            mv2 = np.abs(fbm(ps * 75 + 11, 3)) / 0.176
            marb = np.maximum(smoothstep(0.075, 0.0, mv), smoothstep(0.05, 0.0, mv2) * 0.6) * smoothstep(0.3, 0.6, ufbm(ps * 6 + 3, 2))
            c = c * (1 - sk[:, None] * marb[:, None] * 0.6) + sk[:, None] * marb[:, None] * 0.6 * np.array([0.15, 0.19, 0.16])
            disp -= skin * marb * 0.00012
            rough = rough - sk * marb * 0.12
            # the hollows of the skull go dark and grey, the bone's edges catch
            # the light: shadowed pits at the temples, cheeks and sockets
            hol = lb.smooth_field(e, n, np.clip(cav_n, 0, 1), iters=6, k=0.6)
            c *= 1 - (sk * smoothstep(0.05, 0.5, hol) * 0.32)[:, None] * np.array([0.85, 0.95, 0.9])
            c *= 1 + (sk * smoothstep(0.1, 0.6, lb.smooth_field(e, n, np.clip(-cav_n, 0, 1), iters=4, k=0.6)) * 0.12)[:, None]

    # ---- the head: the face's own lines
    if part == 'head':
        hc = J.get('headC', np.array([0, 1.258, 0.016], np.float32))
        q = p - hc
        lf = F.get('longFace', 1)
        AN = meta.get('anat')
        # the real heads (mh.py) have their own mouth line and face depth:
        # put each mark on the face where it really is
        mouthY = AN['biteY'] if AN else -0.056 * lf
        fr = q[:, 2] > 0.02
        def onface(x, y):
            if not AN: return None
            m = fr & (np.abs(q[:, 0] - x) < 0.003) & (np.abs(q[:, 1] - y) < 0.003)
            return float(q[m, 2].max()) if m.any() else None
        def snap(a):
            a = np.array(a, np.float64)
            z = onface(a[0], a[1])
            if z is not None: a[2] = z - 0.001
            return a
        front = smoothstep(0.03, 0.08, q[:, 2])
        # forehead furrows
        fh = smoothstep(0.035, 0.06, q[:, 1]) * (1 - smoothstep(0.1, 0.12, q[:, 1])) * front
        furrow = ridge(q[:, 1] * 120 + fbm(ps * 30, 2) * 1.2 + np.abs(q[:, 0]) * 6, 3)
        disp -= skin * fh * furrow * 0.0006 * smoothstep(0.1, 0.8, wr + F.get('browWorry', 0) * 0.6)
        # crow's feet, fanning from the outer corners of the eyes
        for s in (1, -1):
            ec = np.array([s * 0.05, 0.004, 0.06], np.float32)
            dq = q - ec
            r = np.linalg.norm(dq[:, :2], axis=1)
            ang = np.arctan2(dq[:, 1], dq[:, 0] * s)
            m = smoothstep(0.03, 0.0, r - 0.006) * (s * q[:, 0] > 0.04)
            disp -= skin * m * ridge(ang * 5.5 + fbm(ps * 40, 2), 3) * 0.0004 * smoothstep(0.2, 0.9, wr)
        # nasolabial folds: deep in the gaunt
        for s in (1, -1):
            if AN: a0 = snap([s * 0.019, mouthY + 0.038, 0]); a1 = snap([s * 0.032, mouthY - 0.016, 0])
            else: a0 = np.array([s * 0.017, -0.012 * lf, 0.088]); a1 = np.array([s * 0.036, -0.07 * lf, 0.07])
            t, dd, _, _ = seg_param(q, a0, a1)
            disp -= skin * np.exp(-(dd / 0.0028) ** 2) * (0.0007 + gaunt * 0.0008) * front
            c *= 1 - (skin * np.exp(-(dd / 0.004) ** 2) * 0.18 * front)[:, None]
        # lips: vertical cracks; chapped, darker
        mouth = np.exp(-((q[:, 1] - mouthY) / 0.012) ** 2) * np.exp(-(q[:, 0] / 0.03) ** 2) * front
        disp -= mouth * ridge(q[:, 0] * 900 + fbm(ps * 200, 2) * 2, 5) * 0.00012
        # stubble / beard shadow
        stb = F.get('stubble', 0) + (0.5 if cid == 'dealer' else 0)
        if stb:
            jawm = smoothstep(mouthY + 0.036, mouthY - 0.004, q[:, 1]) * smoothstep(0.0, 0.04, q[:, 2] + 0.03)
            dots = smoothstep(0.45, 0.8, ufbm(ps * 1400, 1))
            c *= 1 - (skin * jawm * stb * (0.18 + dots * 0.25))[:, None]
        # sunken, bruised sockets for the haunted ones
        sock = F.get('eyeDark', 0) + F.get('bags', 0) * 0.5
        if sock:
            for s in (1, -1):
                r = np.linalg.norm((q - np.array([s * 0.032, -0.006, 0.07])) * np.array([1, 1.6, 1]), axis=1)
                m = np.exp(-(r / 0.02) ** 2) * skin
                c *= 1 - (m * sock * 0.35)[:, None] * np.array([0.6, 0.85, 0.7])
        # scars (the butcher's): a raised, pale welt across the cheek
        if F.get('scar'):
            s0, s1 = ([0.02, 0.05, 0.08], [0.065, -0.03, 0.06]) if not AN else (snap([0.02, 0.05, 0]), snap([0.062, -0.03, 0]))
            t, dd, _, _ = seg_param(q, s0, s1)
            m = np.exp(-(dd / 0.0018) ** 2) * skin
            disp += m * 0.0005 + np.exp(-(dd / 0.004) ** 2) * skin * ridge(t * 22, 2) * 0.0002
            c = c * (1 - m[:, None] * 0.5) + m[:, None] * 0.5 * np.array([0.78, 0.52, 0.5])

        # THE RUIN (the players): open pores and old pits, a greasy shine on
        # the brow and nose, burst capillaries over the nose and cheeks, a
        # blotched complexion, crust at the nostrils and the mouth's corners,
        # dark hollows under every eye
        if cid != 'dealer':
            young = 1 - smoothstep(0.2, 0.6, age)
            # (pores: relief only, at a size the maps can hold; colour this
            # fine only aliases into spots)
            pores = smoothstep(0.55, 0.85, ufbm(ps * 700, 1)) * front
            disp -= skin * pores * 0.00004
            nose = np.exp(-((q[:, 0] / 0.016) ** 2 + ((q[:, 1] + 0.018) / 0.024) ** 2)) * front
            cheeks = sum(np.exp(-(((q[:, 0] - s * 0.045) / 0.02) ** 2 + ((q[:, 1] + 0.022) / 0.02) ** 2)) for s in (1, -1)) * front
            cn = np.abs(fbm(ps * 160, 3)) / 0.176
            cap = smoothstep(0.07, 0.0, cn) * np.clip(nose * 1.2 + cheeks * 0.9, 0, 1) * (0.5 + 0.8 * F.get('ruddy', 0) + 0.4 * age)
            c = c * (1 - (skin * cap * 0.5)[:, None]) + (skin * cap * 0.5)[:, None] * np.array([0.55, 0.1, 0.12])
            # broad, soft, uneven patches of high colour, not spots
            blot = smoothstep(0.45, 0.85, ufbm(ps * 7 + 3, 2)) * front
            c *= 1 + (skin * blot * 0.6)[:, None] * np.array([0.05, -0.09, -0.05])
            tz = (np.exp(-((q[:, 0] / 0.03) ** 2)) * smoothstep(0.02, 0.06, q[:, 1]) + nose) * front
            rough = rough - skin * np.clip(tz, 0, 1) * (0.18 + young * 0.1)
            crust = np.zeros(n, np.float32)
            for cx, cy, r in ((0.007, -0.04, 0.005), (-0.007, -0.04, 0.005), (0.024, mouthY, 0.004), (-0.024, mouthY, 0.004)):
                crust += np.exp(-(((q[:, 0] - cx) ** 2 + (q[:, 1] - cy) ** 2) / r ** 2)) * front
            crust = np.clip(crust, 0, 1) * smoothstep(0.4, 0.7, ufbm(ps * 900, 2))
            c = c * (1 - (skin * crust * 0.6)[:, None]) + (skin * crust * 0.6)[:, None] * np.array([0.42, 0.3, 0.16])
            disp += skin * crust * 0.00012
            for s in (1, -1):
                r = np.linalg.norm((q - np.array([s * 0.032, -0.009, 0.07])) * np.array([1, 2.0, 1]), axis=1)
                m = np.exp(-(r / 0.018) ** 2) * skin
                c *= 1 - (m * 0.3)[:, None] * np.array([0.55, 0.75, 0.6])

    # ---- hands: knuckle creases, tendons, dirty nails
    if part.startswith('hand'):
        kn = ridge(fbm(ps * 60, 2) * 3 + ps[:, 2] * 260, 5)
        disp -= skin * kn * 0.00016
        nails = R['hard']
        dirt = smoothstep(0.3, 0.8, ufbm(ps * 300, 2))
        c = c * (1 - nails[:, None] * dirt[:, None] * 0.55) + nails[:, None] * dirt[:, None] * 0.55 * np.array([0.12, 0.07, 0.04])

    # ---- teeth: stained, cracked, rotten at the gum line
    if part.startswith('teeth'):
        hard = R['hard']
        hc = J.get('headC', np.array([0, 1.258, 0.016], np.float32))
        q = p - hc
        lf = F.get('longFace', 1)
        gum = np.abs(q[:, 1] + 0.056 * lf)
        rot = smoothstep(0.004, 0.012, gum) * (0.6 if cid == 'dealer' else 0.5)
        stain = smoothstep(0.4, 0.9, ufbm(ps * 400, 3))
        c = c * (1 - hard[:, None] * (rot + stain * 0.3)[:, None]) + hard[:, None] * (rot + stain * 0.3)[:, None] * np.array([0.32, 0.22, 0.1])
        # black decay between the teeth and in pits on their faces
        decay = smoothstep(0.7, 0.85, ufbm(ps * 650 + 2, 2)) * (0.8 if cid == 'kid' else 1.0)
        c = c * (1 - (hard * decay * 0.75)[:, None]) + (hard * decay * 0.75)[:, None] * np.array([0.08, 0.05, 0.03])
        disp -= hard * decay * 0.00006
        crack = smoothstep(0.93, 0.99, 1 - np.abs(noise3(ps * np.array([700, 200, 700]))))
        disp -= hard * crack * 0.00008
        c *= 1 - (hard * crack * 0.4)[:, None]

    # ---- cloth: tailored seams on every colour edge, folds at the bends, wear
    if cloth.max() > 0:
        dcol = np.zeros(n, np.float32)
        diff = np.linalg.norm(col[e[:, 0]] - col[e[:, 1]], axis=1)
        np.maximum.at(dcol, e[:, 0], diff)
        np.maximum.at(dcol, e[:, 1], diff)
        edge = lb.smooth_field(e, n, smoothstep(0.03, 0.12, dcol), iters=2, k=0.5)
        seam = smoothstep(0.15, 0.6, edge)
        piping = smoothstep(0.05, 0.25, edge) * (1 - seam)
        cl = np.clip(cloth + R['leather'], 0, 1)
        disp += cl * (piping * 0.0006 - seam * 0.0009)
        c *= 1 - (cl * seam * 0.35)[:, None]
        # stitches along the seams
        st = ridge(fbm(ps * 50, 1) + (ps[:, 0] + ps[:, 1] + ps[:, 2]) * 260, 8)
        disp -= cl * piping * st * 0.00015
        # folds: creases ringing the limbs where they bend
        if part == 'body':
            limbs = [('uarmL', 'farmL', 0.6), ('farmL', 'handL', 0.25), ('uarmR', 'farmR', 0.6), ('farmR', 'handR', 0.25),
                     ('thighL', 'shinL', 0.8), ('shinL', 'footL', 0.3), ('thighR', 'shinR', 0.8), ('shinR', 'footR', 0.3),
                     ('pelvis', 'chest', 0.5)]
            best = np.full(n, 1e9, np.float32)
            fold = np.zeros(n, np.float32)
            for a0, a1, k in limbs:
                if a0 not in J or a1 not in J:
                    continue
                t, dd, ax, L = seg_param(p, J[a0], J[a1])
                along = (p - J[a0]) @ ax
                warp = fbm(ps * 22, 3) * 1.4 + fbm(ps * 7, 2) * 2
                cre = ridge(along / 0.022 + warp, 2.5)
                # strongest towards the joint at the far end (the elbow, the knee)
                bend = 0.35 + 0.65 * smoothstep(0.45, 1.0, t) if a0 in ('uarmL', 'uarmR', 'thighL', 'thighR') else 0.35 + 0.65 * smoothstep(0.5, 0.0, t)
                if a0 == 'pelvis':
                    bend = 0.5 * smoothstep(0.0, 0.4, t) * (1 - smoothstep(0.6, 1, t))
                closer = dd < best
                best = np.where(closer, dd, best)
                fold = np.where(closer, cre * bend * k, fold)
            disp -= cl * (1 - seam) * fold * 0.0022
            c *= 1 - (cl * fold * 0.16)[:, None]
        # fibre and weave, worn shiny on the ridges, dirt in the creases
        fib = fbm(ps * np.array([500, 1800, 500]), 2)
        disp += cloth * fib * 0.00004
        g = ST['grime']
        c *= 1 - (cl * np.clip(cav_n, 0, 1) * 0.35 * g)[:, None]
        c = c * (1 + (cl * np.clip(-cav_n, 0, 1) * 0.18 * g)[:, None])
        rough = rough - cl * np.clip(-cav_n, 0, 1) * 0.12 * g
        # moth holes and threadbare patches on the worn-out
        if g > 0.6:
            holes = smoothstep(0.975, 0.99, ufbm(ps * 45, 3))
            disp -= cl * holes * 0.0012
            c *= 1 - (cl * holes * 0.6)[:, None]

    # ---- hair: strands along the flow, a wet sheen
    if hair.max() > 0:
        hc = J.get('headC', np.array([0, 1.258, 0.016], np.float32))
        q = p - hc
        ang = np.arctan2(q[:, 0], q[:, 2])
        strands = ridge(ang * 60 + fbm(ps * 80, 2) * 3, 2)
        disp -= hair * strands * 0.00035
        c *= 1 + hair[:, None] * (strands[:, None] - 0.5) * 0.3

    # ---- leather: grain and creases
    lea = R['leather']
    if lea.max() > 0:
        gr = np.abs(noise3(ps * 900))
        disp -= lea * smoothstep(0.0, 0.15, gr) * 0.00005
        c *= 1 + lea[:, None] * (fbm(ps * 40, 3)[:, None] * 0.25)

    # ---- blood: old spatter and smears, where hands and cuffs work
    bl = ST['blood']
    if bl > 0:
        sp = ufbm(ps * 70, 4)
        drops = smoothstep(0.95 - bl * 0.07, 0.965 - bl * 0.07, sp)
        zone = np.ones(n, np.float32)
        if part == 'body':
            # cuffs, sleeves, the shirt front: where the work splashes
            zone = 0.25 + smoothstep(0.85, 0.75, p[:, 1]) * 0.6 + np.exp(-((p[:, 0]) / 0.09) ** 2) * smoothstep(0.75, 1.0, p[:, 1]) * 0.6
        if part.startswith('hand'):
            zone = 0.7 + 0.5 * R['hard']
        if part == 'head':
            zone = 0.2
        m = np.clip(drops * zone * bl * 1.4, 0, 0.9)
        dark = np.array([0.24, 0.02, 0.025]) * (0.6 + 0.4 * ufbm(ps * 300, 1))[:, None]
        c = c * (1 - m[:, None]) + dark * m[:, None]
        rough = rough * (1 - m * 0.5) + 0.25 * m * 0.5
        disp += m * 0.00006

    return disp.astype(np.float32), np.clip(c, 0, 1).astype(np.float32), np.clip(rough, 0.04, 1).astype(np.float32)


# ------------------------------------------------------------------ bake materials
def _attr(nt, name, typ='COLOR'):
    n = nt.nodes.new('ShaderNodeAttribute')
    n.attribute_name = name
    n.attribute_type = 'GEOMETRY'
    return n


def bake_materials(cid, his, los):
    """hi objects get a material with three outputs we switch between
    (albedo/normal/surf); lo objects get an empty one (the bake target)."""
    for name, hi in his.items():
        m = bpy.data.materials.new('bake_' + name)
        m.use_nodes = True
        nt = m.node_tree
        nt.nodes.clear()
        out = nt.nodes.new('ShaderNodeOutputMaterial')
        tc = nt.nodes.new('ShaderNodeTexCoord')
        alb = _attr(nt, 'albedo')
        surf = _attr(nt, 'surf')
        rs = _attr(nt, 'r_skin')
        rc = _attr(nt, 'r_cloth')
        rh = _attr(nt, 'r_hair')
        # pores: voronoi pits
        vor = nt.nodes.new('ShaderNodeTexVoronoi')
        vor.inputs['Scale'].default_value = 1700
        nt.links.new(tc.outputs['Object'], vor.inputs['Vector'])
        pore = nt.nodes.new('ShaderNodeMapRange')
        pore.inputs['From Min'].default_value = 0.0
        pore.inputs['From Max'].default_value = 0.35
        nt.links.new(vor.outputs['Distance'], pore.inputs['Value'])
        # fine skin noise
        ns = nt.nodes.new('ShaderNodeTexNoise')
        ns.inputs['Scale'].default_value = 420
        ns.inputs['Detail'].default_value = 6
        nt.links.new(tc.outputs['Object'], ns.inputs['Vector'])
        # cloth fibres: noise stretched along y
        mp = nt.nodes.new('ShaderNodeMapping')
        mp.inputs['Scale'].default_value = (1.0, 0.18, 1.0)
        nt.links.new(tc.outputs['Object'], mp.inputs['Vector'])
        nf = nt.nodes.new('ShaderNodeTexNoise')
        nf.inputs['Scale'].default_value = 900
        nf.inputs['Detail'].default_value = 3
        nt.links.new(mp.outputs['Vector'], nf.inputs['Vector'])
        # height = skin*(pore*0.6 + noise*0.4) + cloth*fibre + hair*fibre
        def mul(a, b):
            n = nt.nodes.new('ShaderNodeMath'); n.operation = 'MULTIPLY'
            nt.links.new(a, n.inputs[0]); nt.links.new(b, n.inputs[1]); return n.outputs[0]
        def add(a, b):
            n = nt.nodes.new('ShaderNodeMath'); n.operation = 'ADD'
            nt.links.new(a, n.inputs[0]); nt.links.new(b, n.inputs[1]); return n.outputs[0]
        h_skin = mul(rs.outputs['Fac'], add(pore.outputs['Result'], ns.outputs['Fac']))
        h_cloth = mul(rc.outputs['Fac'], nf.outputs['Fac'])
        h_hair = mul(rh.outputs['Fac'], nf.outputs['Fac'])
        h = add(add(h_skin, h_cloth), h_hair)
        bump = nt.nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value = 0.4
        bump.inputs['Distance'].default_value = 0.00025
        nt.links.new(h, bump.inputs['Height'])
        dif = nt.nodes.new('ShaderNodeBsdfDiffuse')
        nt.links.new(bump.outputs['Normal'], dif.inputs['Normal'])
        # albedo with pores darkened a touch and fibre variation
        dk = nt.nodes.new('ShaderNodeMixRGB'); dk.blend_type = 'MULTIPLY'
        dk.inputs['Fac'].default_value = 0.14
        nt.links.new(alb.outputs['Color'], dk.inputs['Color1'])
        nt.links.new(pore.outputs['Result'], dk.inputs['Color2'])
        em_a = nt.nodes.new('ShaderNodeEmission')
        nt.links.new(dk.outputs['Color'], em_a.inputs['Color'])
        # the old design's own colour, undetailed: the brightness reference
        em_b = nt.nodes.new('ShaderNodeEmission')
        nt.links.new(_attr(nt, 'albedo0').outputs['Color'], em_b.inputs['Color'])
        em_b.name = 'P_base'
        em_s = nt.nodes.new('ShaderNodeEmission')
        nt.links.new(surf.outputs['Color'], em_s.inputs['Color'])
        m['outs'] = 1
        hi['nodes'] = {}
        nt.nodes['Diffuse BSDF'].name = 'P_normal'
        em_a.name = 'P_albedo'
        em_s.name = 'P_surf'
        hi.data.materials.clear()
        hi.data.materials.append(m)
    for name, lo in los.items():
        m = bpy.data.materials.new('lo_' + name)
        m.use_nodes = True
        lo.data.materials.clear()
        lo.data.materials.append(m)


def set_pass(ob, which):
    if which == 'ao_target':
        return
    m = ob.data.materials[0]
    nt = m.node_tree
    out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
    src = nt.nodes['P_' + which]
    nt.links.new(src.outputs[0], out.inputs['Surface'])


def finish_maps(cid, imgs):
    """AO into the material map's alpha and (gently) into the albedo"""
    ao = lb.img_array(imgs['ao'])[:, :, 0]
    # denoise: a blur that only mixes texels of the same island (the
    # coverage mask is where the bake wrote something other than the fill)
    cov = (np.abs(ao - 1.0) > 1e-4).astype(np.float32)
    def box(x, r):
        k = 2 * r + 1
        c = np.cumsum(np.pad(x, ((r + 1, r), (0, 0)), mode='edge'), 0)
        x = (c[k:] - c[:-k]) / k
        c = np.cumsum(np.pad(x, ((0, 0), (r + 1, r)), mode='edge'), 1)
        return (c[:, k:] - c[:, :-k]) / k
    r = max(1, ao.shape[0] // 512)
    for _ in range(2):
        num, den = box(ao * cov, r), box(cov, r)
        ao = np.where(cov > 0, num / np.maximum(den, 1e-6), ao)
    a = lb.img_array(imgs['a'])
    m = lb.img_array(imgs['m'])
    # keep the old design's tone: grime, blood, pores and wear add detail but
    # must not darken the whole: restore each area's average brightness
    # (a wide blur within islands) to the old colour's, keeping the detail
    if 'b' in imgs:
        s2l = lambda x: np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)
        l2s = lambda x: np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(np.maximum(x, 0), 1 / 2.4) - 0.055)
        al = s2l(a[:, :, :3])
        braw = lb.img_array(imgs['b'])[:, :, :3]
        bl_ = s2l(braw)
        cov = 1.0 - ((braw[:, :, 0] > 0.99) & (braw[:, :, 1] < 0.01) & (braw[:, :, 2] > 0.99)).astype(np.float32)
        lum = lambda x: x @ np.array([0.2126, 0.7152, 0.0722], np.float32)
        R = max(4, a.shape[0] // 64)
        ra = box(lum(al) * cov, R) / np.maximum(box(cov, R), 1e-6)
        rb = box(lum(bl_) * cov, R) / np.maximum(box(cov, R), 1e-6)
        gain = np.clip(rb / np.maximum(ra, 1e-4), 1.0, 2.2) ** 0.9
        gain = np.where(cov > 0, gain, 1.0)
        a[:, :, :3] = np.clip(l2s(al * gain[:, :, None]), 0, 1)
    k = 0.25  # the shader also applies AO to the indirect light
    a[:, :, :3] *= (1 - k + k * ao)[:, :, None]
    # the alpha channel is stored losslessly: fewer levels, far smaller file
    m[:, :, 3] = np.round(ao * 40) / 40
    lb.img_set(imgs['a'], a)
    lb.img_set(imgs['m'], m)


# ------------------------------------------------------------------ preview render
def preview(cid, los, imgs, path, cam=None):
    sc = bpy.context.scene
    for name, lo in los.items():
        m = bpy.data.materials.new('pv_' + name)
        m.use_nodes = True
        nt = m.node_tree
        bs = nt.nodes['Principled BSDF']
        ta = nt.nodes.new('ShaderNodeTexImage'); ta.image = imgs['a']
        tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = imgs['n']
        tm = nt.nodes.new('ShaderNodeTexImage'); tm.image = imgs['m']
        nm = nt.nodes.new('ShaderNodeNormalMap')
        nt.links.new(ta.outputs['Color'], bs.inputs['Base Color'])
        nt.links.new(tn.outputs['Color'], nm.inputs['Color'])
        nt.links.new(nm.outputs['Normal'], bs.inputs['Normal'])
        sep = nt.nodes.new('ShaderNodeSeparateColor')
        nt.links.new(tm.outputs['Color'], sep.inputs['Color'])
        nt.links.new(sep.outputs['Red'], bs.inputs['Roughness'])
        lo.data.materials.clear()
        lo.data.materials.append(m)
        for p in lo.data.polygons:
            p.use_smooth = True
    J = None
    camd = bpy.data.cameras.new('cam')
    camd.lens = 70
    co = bpy.data.objects.new('cam', camd)
    sc.collection.objects.link(co)
    sc.camera = co
    tgt = cam or {'pos': (0.25, 1.32, 0.75), 'look': (0, 1.24, 0.02)}
    co.location = tgt['pos']
    d = np.array(tgt['look']) - np.array(tgt['pos'])
    import mathutils
    # the game is y-up: build the camera basis by hand (blender's track
    # helpers assume z-up)
    f = d / np.linalg.norm(d)
    r = np.cross(f, [0, 1, 0]); r /= np.linalg.norm(r)
    u = np.cross(r, f)
    Mx = mathutils.Matrix(((r[0], u[0], -f[0]), (r[1], u[1], -f[1]), (r[2], u[2], -f[2])))
    co.rotation_euler = Mx.to_euler()
    for nm_, loc, en, colr in (('key', (0.6, 2.0, 0.9), 90, (1, 0.62, 0.45)), ('rim', (-0.7, 1.6, -0.8), 60, (0.9, 0.2, 0.15)), ('fill', (-0.4, 1.0, 1.0), 6, (0.6, 0.6, 0.8))):
        ld = bpy.data.lights.new(nm_, 'POINT')
        ld.energy = en
        ld.color = colr
        lo_ = bpy.data.objects.new(nm_, ld)
        lo_.location = loc
        sc.collection.objects.link(lo_)
    w = bpy.data.worlds.new('w')
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.01, 0.006, 0.006, 1)
    sc.world = w
    for o in list(sc.objects):
        if o.name.startswith(('hi_', 'src_', 'x_')):
            o.hide_render = True
    sc.cycles.samples = 24
    sc.render.resolution_x = 720
    sc.render.resolution_y = 720
    sc.render.image_settings.file_format = 'PNG'
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    lb.log('preview', path)


# ------------------------------------------------------------------ props
PROP = {
    '_default': dict(atlas=512, faces=4000, sub=0, blood=0.2, grime=0.6, qa=86, qn=84, qm=78),
    'chair': dict(atlas=1024, faces=9000, blood=0.3, grime=0.85),
    'sheet': dict(atlas=1024, faces=7000, blood=0.75, grime=0.7),
    'deerSkull': dict(atlas=1024, faces=7000, blood=0.12, grime=0.75),
    'saint': dict(atlas=1024, faces=7000, blood=0.35, grime=0.85),
    'revolver': dict(atlas=1024, faces=7000, blood=0.4, grime=0.5),
    'jarThings': dict(faces=4000, blood=0.1, grime=0.4),
    'chamberFrame': dict(atlas=1024, faces=9000, blood=0.3, grime=0.5),
    'chamberCylinder': dict(faces=6000, blood=0.2, grime=0.5),
    'chamberHammer': dict(atlas=256, faces=1500, blood=0.1, grime=0.5),
    'chamberCrane': dict(atlas=256, faces=2500, blood=0.1, grime=0.5),
    'turntableBase': dict(atlas=1024, faces=7000, blood=0.4, grime=0.75),
    'turntableBoom': dict(faces=5000, blood=0.2, grime=0.7),
    'turntableCarriage': dict(faces=4000, blood=0.2, grime=0.7),
    'bidCup': dict(faces=3000, blood=0.3, grime=0.6),
    'croupierCane': dict(faces=4000, blood=0.45, grime=0.6),
    'roundBlock': dict(faces=5000, blood=0.2, grime=0.7),
    'spentDish': dict(faces=3000, blood=0.3, grime=0.7),
    'roundTin': dict(faces=4000, blood=0.15, grime=0.7),
    # the revival rig: thin riveted shells and coils need the faces
    'rigHelmet': dict(atlas=1024, faces=16000, blood=0.25, grime=0.7),
    'rigYoke': dict(atlas=1024, faces=10000, blood=0.05, grime=0.8),
    'rigAntenna': dict(faces=6000, blood=0.0, grime=0.7),
    # the shells: small things seen close, light on the atlas budget
    'shellCup': dict(atlas=256, faces=3500, blood=0.08, grime=0.6),
    'glassEye': dict(atlas=256, faces=2000, blood=0.0, grime=0.15),
    'skullBowl': dict(atlas=512, faces=5000, blood=0.3, grime=0.75),
    'shellMat': dict(atlas=512, faces=6000, blood=0.15, grime=0.7),
}
for k, v in list(PROP.items()):
    if k != '_default':
        PROP[k] = {**PROP['_default'], **v}

# the sculptor's material triples (props3d.js)
_PM = {
    'leather': (0.5, 0.1, 0), 'wood': (0.55, 0.05, 0), 'bone': (0.7, 0, 0.15), 'metal': (0.28, 0, 0),
    'cloth': (0.9, 0.5, 0), 'plaster': (0.75, 0, 0.05), 'wet': (0.15, 0, 0.5), 'brass': (0.3, 0.75, 0), 'grip': (0.45, 0, 0),
}


def prop_regions(mat):
    """soft masks: how close each vertex's material triple is to each kind"""
    out = {}
    for k, t in _PM.items():
        d = np.linalg.norm(mat - np.array(t, np.float32), axis=1)
        out[k] = smoothstep(0.06, 0.02, d)
    # dark metal parts not exactly on the triple (bores, slots): still metal
    out['metal'] = np.maximum(out['metal'], ((mat[:, 0] < 0.36) & (mat[:, 1] < 0.05) & (mat[:, 2] < 0.05)).astype(np.float32))
    return out


def detail_prop(pid, p, nrm, col, mat, R, e):
    """-> displacement (m), albedo (n,3) sRGB, roughness (n,): worn, dirty,
    pitted, cracked and bloodied, by what each surface is made of"""
    ST = PROP.get(pid, PROP['_default'])
    n = len(p)
    ext = float(np.max(p.max(0) - p.min(0)))
    S = 1.0 / max(ext, 1e-3)            # noise in units of the prop's size
    seed = (sum(map(ord, pid)) % 89) * 1.71
    ps = p * S + seed
    disp = np.zeros(n, np.float32)
    c = col.copy()
    rough = mat[:, 0].copy()
    PR = prop_regions(mat)
    g = ST['grime']
    amp = ext * 0.004                    # relief scale

    lap = lb.smooth_field(e, n, p, iters=3, k=0.6) - p
    cav = (lap * nrm).sum(1)
    cav_n = np.clip(cav / (np.percentile(np.abs(cav), 95) + 1e-12), -1, 1)
    concave, convex = np.clip(cav_n, 0, 1), np.clip(-cav_n, 0, 1)

    # ---- metal: blued steel gone grey at the edges, rust in the pits and seams
    me = PR['metal']
    if me.max() > 0:
        pits = smoothstep(0.88, 0.97, ufbm(ps * 60, 3))
        disp -= me * pits * amp * 0.25
        rust_z = smoothstep(0.55, 0.85, ufbm(ps * 9 + 3, 3)) * (0.35 + 0.65 * concave) * g
        rust = np.clip(rust_z + pits * 0.6 * g, 0, 1) * me
        rc = np.array([0.32, 0.14, 0.06]) * (0.6 + 0.6 * ufbm(ps * 80, 2))[:, None]
        c = c * (1 - rust[:, None] * 0.85) + rc * rust[:, None] * 0.85
        rough = rough + rust * 0.45
        # fine scratches: thin ridges along a few directions, worn bright
        sc_ = np.maximum(ridge(ps[:, 0] * 140 + fbm(ps * 25, 2) * 6, 14), ridge((ps[:, 1] + ps[:, 2]) * 120 + fbm(ps * 30, 2) * 5, 14))
        sc_ *= smoothstep(0.5, 0.8, ufbm(ps * 6, 2))
        c = c * (1 + (me * (sc_ * 0.5 + convex * 0.45) * (1 - rust))[:, None])
        rough = rough - me * convex * 0.1
        disp -= me * sc_ * amp * 0.06

    # ---- brass: tarnish (green-black) in the recesses, rubbed bright on top
    br = PR['brass']
    if br.max() > 0:
        tar = br * np.clip(concave * 1.2 + smoothstep(0.6, 0.9, ufbm(ps * 14, 3)) * 0.5, 0, 1) * g
        c = c * (1 - tar[:, None] * 0.7) + np.array([0.12, 0.14, 0.08]) * tar[:, None] * 0.7
        c = c * (1 + (br * convex * 0.4)[:, None])

    # ---- wood: grain along the longest axis, cracks, worn edges, grime in the joints
    wd = np.maximum(PR['wood'], PR['grip'] * 0.6)
    if wd.max() > 0:
        ax = int(np.argmax(p.max(0) - p.min(0)))
        q = ps.copy(); q[:, ax] *= 0.08
        grain = ridge(fbm(q * 3, 3) * 9 + q[:, (ax + 1) % 3] * 30, 3)
        disp -= wd * grain * amp * 0.12
        c = c * (1 - (wd * grain * 0.28)[:, None])
        cracks = ridge(fbm(q * 2 + 7, 3) * 6, 30) * smoothstep(0.55, 0.8, ufbm(ps * 4, 2))
        disp -= wd * cracks * amp * 0.5
        c = c * (1 - (wd * cracks * 0.6)[:, None])
        c = c * (1 + (wd * convex * 0.3 * g)[:, None])
        c = c * (1 - (wd * concave * 0.45 * g)[:, None])

    # ---- leather: cracked, creased, rubbed pale on the ridges
    le = PR['leather']
    if le.max() > 0:
        crack = ridge(fbm(ps * 30, 3) * 4, 18) + ridge(fbm(ps * 30 + 11, 3) * 4, 18)
        crack *= smoothstep(0.35, 0.7, ufbm(ps * 5, 2)) * (0.5 + 0.5 * convex)
        disp -= le * np.clip(crack, 0, 1) * amp * 0.35
        c = c * (1 - (le * np.clip(crack, 0, 1) * 0.5)[:, None])
        c = c * (1 + (le * convex * 0.35 * g)[:, None])
        disp -= le * smoothstep(0.0, 0.15, np.abs(noise3(ps * 300))) * amp * 0.03

    # ---- bone: porous, cracked, stained brown where it lay in the dirt
    bo = PR['bone']
    if bo.max() > 0:
        cr = ridge(fbm(ps * 12, 4) * 5, 22) * smoothstep(0.4, 0.75, ufbm(ps * 3 + 2, 2))
        disp -= bo * cr * amp * 0.6
        stain = np.clip(concave * 1.3 + smoothstep(0.5, 0.85, ufbm(ps * 7, 3)) * 0.6, 0, 1) * g
        c = c * (1 - (bo * stain * 0.55)[:, None]) + np.array([0.2, 0.13, 0.06]) * (bo * stain * 0.35)[:, None]
        c = c * (1 - (bo * cr * 0.6)[:, None])
        disp -= bo * smoothstep(0.92, 0.98, ufbm(ps * 160, 2)) * amp * 0.1

    # ---- plaster: crazed glaze, chips to the white, soot from the candles
    pl = PR['plaster']
    if pl.max() > 0:
        craze = ridge(fbm(ps * 22, 3) * 6, 26) + ridge(fbm(ps * 22 + 5, 3) * 6, 26)
        disp -= pl * np.clip(craze, 0, 1) * amp * 0.15
        c = c * (1 - (pl * np.clip(craze, 0, 1) * 0.45)[:, None])
        chip = smoothstep(0.9, 0.95, ufbm(ps * 9 + 1, 3)) * (0.4 + 0.6 * convex)
        disp -= pl * chip * amp * 0.8
        c = c * (1 - (pl * chip)[:, None]) + np.array([0.78, 0.74, 0.66]) * (pl * chip)[:, None]
        soot = smoothstep(0.3, 1.0, (p[:, 1] - p[:, 1].min()) / max(ext, 1e-6)) * concave * g
        c = c * (1 - (pl * soot * 0.6)[:, None])

    # ---- cloth (the sheet): mildew and old brown stains, weave
    cl = PR['cloth']
    if cl.max() > 0:
        st = smoothstep(0.55, 0.8, ufbm(ps * 4, 4)) * g
        c = c * (1 - (cl * st * 0.4)[:, None]) + np.array([0.26, 0.2, 0.1]) * (cl * st * 0.25)[:, None]
        disp += cl * fbm(ps * np.array([400, 1400, 400]), 2) * amp * 0.02

    # ---- grime everywhere it collects
    c = c * (1 - (concave * 0.3 * g)[:, None])

    # ---- blood: dried spatter, drips that ran down, a darker crust in the seams
    bl = ST['blood']
    if bl > 0:
        sp = ufbm(ps * 22, 4)
        drops = smoothstep(0.93 - bl * 0.08, 0.95 - bl * 0.08, sp)
        # runs: drops stretched downward (world y)
        q = ps.copy(); q[:, 1] *= 0.18
        runs = smoothstep(0.9 - bl * 0.08, 0.93 - bl * 0.08, ufbm(q * 10 + 4, 3)) * smoothstep(0.2, 0.6, ufbm(ps * 3, 2))
        crust = concave * smoothstep(0.5, 0.8, ufbm(ps * 5 + 9, 2)) * bl
        m = np.clip((drops + runs * 0.8) * bl * 1.4 + crust * 0.6, 0, 0.92) * (1 - PR['wet'])
        dark = np.array([0.22, 0.015, 0.02]) * (0.55 + 0.45 * ufbm(ps * 120, 1))[:, None]
        c = c * (1 - m[:, None]) + dark * m[:, None]
        rough = rough * (1 - m * 0.6) + 0.22 * m * 0.6
        disp += m * amp * 0.05

    return disp.astype(np.float32), np.clip(c, 0, 1).astype(np.float32), np.clip(rough, 0.04, 1).astype(np.float32)
