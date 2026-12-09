"""Realistic people for Naka Naka: a man and a woman built from MakeHuman's
base mesh, body targets, face expression units, Mixamo rig and skin weights
(all CC0, shipped in the MPFB 2 data folder; this script only reads those
data files, it doesn't run MPFB's code). Clothes, hair, eyes, brows and
extras are made here; the animation clips come from build_base.py.

  git clone --depth 1 https://github.com/makehumancommunity/mpfb2 /tmp/mpfb2
  python scripts/characters/build_human.py -- --gender male   [--mpfb DIR] [--blend out.blend]
  python scripts/characters/build_human.py -- --gender female

Writes public/characters/real-man.glb or real-woman.glb. Same part, material and
face-key names as base.glb, so the game's Person3D drives them unchanged.
"""

import bpy  # noqa: F401  (import before bmesh/mathutils)
import gzip
import json
import math
import os
import sys

import bmesh
from mathutils import Vector

from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_base as BB  # noqa: E402

lerp = BB.lerp

argv = sys.argv[sys.argv.index('--') + 1 :] if '--' in sys.argv else []


def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


GENDER = arg('--gender', 'male')
DATA = arg('--mpfb', '/tmp/mpfb2/src/mpfb/data')
BLEND = arg('--blend')
# real-man.glb / real-woman.glb: the realistic end of the style range
# (src/game/people3d/styles.ts). man.glb / woman.glb are the anime people.
OUT = os.path.join(BB.ROOT, 'public', 'characters', ('real-man' if GENDER == 'male' else 'real-woman') + '.glb')


def _head_radius(n):
    # The plain ray cast onto this head (build_base caps it at its own
    # stylized skull, which doesn't fit a real head).
    hit = BB.HEAD_BVH.ray_cast(BB.HEAD_C + n * 0.5, -n)
    return (hit[0] - BB.HEAD_C).length if hit[0] else BB.HEAD_R.z


BB.head_radius = _head_radius
# Average adult heights in Japan.
HEIGHT = {'male': 1.71, 'female': 1.58}[GENDER]
RACE = 'asian'

# ---------------------------------------------------------------- MakeHuman data


def load_obj(path):
    """MakeHuman's base.obj: decimeters, Y up, +Z front. To Blender: meters,
    Z up, -Y front."""
    vs, groups, g = [], {}, None
    with open(path) as f:
        for line in f:
            if line.startswith('v '):
                _, x, y, z = line.split()[:4]
                vs.append(Vector((float(x) * 0.1, -float(z) * 0.1, float(y) * 0.1)))
            elif line.startswith('g '):
                g = line.split()[1]
                groups.setdefault(g, [])
            elif line.startswith('f '):
                groups[g].append(tuple(int(p.split('/')[0]) - 1 for p in line.split()[1:]))
    return vs, groups


TARGETS = {}


def target(rel):
    if rel not in TARGETS:
        d = {}
        with gzip.open(os.path.join(DATA, 'targets', rel + '.target.gz'), 'rt') as f:
            for line in f:
                p = line.split()
                if len(p) == 4 and not line.startswith('#'):
                    d[int(p[0])] = Vector((float(p[1]) * 0.1, -float(p[3]) * 0.1, float(p[2]) * 0.1))
        TARGETS[rel] = d
    return TARGETS[rel]


def applied(base, recipe):
    out = [v.copy() for v in base]
    for rel, w in recipe:
        for i, d in target(rel).items():
            out[i] += d * w
    return out


def macro(muscle='averagemuscle', weight='averageweight'):
    g, m = GENDER, 'macrodetails/'
    return [
        (m + f'universal-{g}-young-{muscle}-{weight}', 1.0),
        (m + f'{RACE}-{g}-young', 1.0),
        (m + f'proportions/{g}-young-{muscle}-{weight}-idealproportions', 0.6),
        # Rounder, less pointed chest under clothes.
        ('breast/breast-point-decr', 1.0),
    ]


def blend(*parts):
    """Weighted mix of vertex lists."""
    out = [Vector() for _ in parts[0][0]]
    for vs, w in parts:
        for i, v in enumerate(vs):
            out[i] += v * w
    return out


# Face keys (same names as base.glb) from MakeHuman's expression units.
SIDES = ('left', 'right')


def both(unit, w):
    return [(unit.format(s), w) for s in SIDES]


FACE_UNITS = {
    'blink': both('eye-{}-closure', 1.0),
    'happy': both('eye-{}-slit', 0.8),
    'wide': both('eye-{}-opened-up', 1.0),
    'halfLid': both('eye-{}-closure', 0.45),
    'sadLid': both('eye-{}-closure', 0.25) + both('eyebrows-{}-inner-up', 0.3),
    'lookLeft': [],
    'lookRight': [],
    'lookUp': [],
    'lookDown': [],
    'browUp': both('eyebrows-{}-up', 1.0),
    'browAngry': both('eyebrows-{}-down', 1.0) + [('nose-compression', 0.3)],
    'browWorried': both('eyebrows-{}-inner-up', 1.0),
    'browDown': both('eyebrows-{}-down', 0.6),
    'blush': [],
    'smile': [('mouth-corner-puller', 0.8), ('mouth-upward-retraction', 0.2)],
    'laugh': [('mouth-open', 0.55), ('mouth-corner-puller', 0.7), ('mouth-upward-retraction', 0.3)],
    'frown': [('mouth-depression', 0.8)],
    'pout': [('mouth-protusion', 0.7), ('mouth-compression', 0.3)],
    'wavy': [('mouth-compression', 0.6), ('mouth-depression-retraction', 0.4)],
    'mouthO': [('mouth-pursing', 0.6), ('mouth-open', 0.35)],
    'aa': [('mouth-open', 0.6)],
    'ih': [('mouth-retraction', 0.6), ('mouth-open', 0.12)],
    'ee': [('mouth-retraction', 0.45), ('mouth-open', 0.3)],
    'oh': [('mouth-open', 0.45), ('mouth-pursing', 0.45)],
    'ou': [('mouth-pursing', 0.8), ('mouth-protusion', 0.3)],
    'sweat': [],
}
BUILD = ['sturdy', 'slim']
LOOK = {'lookLeft': ((0, 0, 1), 22), 'lookRight': ((0, 0, 1), -22), 'lookUp': ((1, 0, 0), 14), 'lookDown': ((1, 0, 0), -14)}


NSIGN = [1.0]


def vertex_normals(P, faces):
    N = {}
    for f in faces:
        n = (P[f[1]] - P[f[0]]).cross(P[f[2]] - P[f[0]])
        if len(f) == 4:
            n += (P[f[2]] - P[f[0]]).cross(P[f[3]] - P[f[0]])
        for i in f:
            N[i] = N.get(i, Vector()) + n
    return {i: n.normalized() * NSIGN[0] for i, n in N.items()}


# ---------------------------------------------------------------- mesh builder


class Piece:
    """Part of an object: global vertex ids (or new vertices), faces, a
    material, positions per shape, weights."""

    def __init__(self, material, faces, pos, weights):
        self.material, self.faces, self.pos, self.weights = material, faces, pos, weights


def build_object(name, pieces, keys, rig):
    verts, faces, mats, fmat = [], [], [], []
    keyed = {k: [] for k in keys}
    groups = {}
    for pc in pieces:
        if pc.material not in mats:
            mats.append(pc.material)
        mi = mats.index(pc.material)
        ids = sorted({i for f in pc.faces for i in f})
        local = {g: len(verts) + n for n, g in enumerate(ids)}
        for g in ids:
            verts.append(pc.pos['Basis'][g])
            for k in keys:
                keyed[k].append(pc.pos.get(k, pc.pos['Basis'])[g])
            for bone, w in pc.weights(g).items():
                groups.setdefault(bone, []).append((local[g], w))
        for f in pc.faces:
            faces.append(tuple(local[i] for i in f))
            fmat.append(mi)
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.validate()
    for m in mats:
        me.materials.append(m)
    for p, mi in zip(me.polygons, fmat):
        p.material_index = mi
        p.use_smooth = True
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if keys:
        ob.shape_key_add(name='Basis', from_mix=False)
        for k in keys:
            sk = ob.shape_key_add(name=k, from_mix=False)
            sk.value = 0.0
            for i, v in enumerate(keyed[k]):
                sk.data[i].co = v
    for bone, lst in groups.items():
        vg = ob.vertex_groups.new(name=bone)
        for i, w in lst:
            vg.add([i], w, 'REPLACE')
    ob.parent = rig
    ob.modifiers.new('rig', 'ARMATURE').object = rig
    return ob


def new_piece(material, verts, faces, weight, keys_pos=None):
    """A piece made of brand-new vertices (eyes, extras); ids are offset into
    a private range so they can't clash with MakeHuman's."""
    base = 10_000_000 + new_piece.n
    new_piece.n += len(verts) + 1
    pos = {'Basis': {base + i: v for i, v in enumerate(verts)}}
    for k, vs in (keys_pos or {}).items():
        pos[k] = {base + i: v for i, v in enumerate(vs)}
    fs = [tuple(base + i for i in f) for f in faces]
    return Piece(material, fs, pos, lambda g: weight)


new_piece.n = 0


def ellipsoid_mesh(center, radii, seg=24, rings=14, shape=None):
    vs, fs = [], []
    for r in range(rings + 1):
        th = math.pi * r / rings
        for s in range(seg):
            ph = 2 * math.pi * s / seg
            n = Vector((math.sin(th) * math.cos(ph), math.sin(th) * math.sin(ph), math.cos(th)))
            k = shape(n) if shape else 1.0
            vs.append(center + Vector((n.x * radii[0], n.y * radii[1], n.z * radii[2])) * k)
    for r in range(rings):
        for s in range(seg):
            a, b = r * seg + s, r * seg + (s + 1) % seg
            fs.append((a, a + seg, b + seg, b))
    return vs, fs


def object_from(name, vs, fs, material):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in vs], [], fs)
    me.validate()
    me.materials.append(material)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    for p in me.polygons:
        p.use_smooth = True
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    return ob


# ---------------------------------------------------------------- main


def main():
    BB.clear_scene()
    vs0, G = load_obj(os.path.join(DATA, '3dobjs', 'base.obj'))
    body_faces = G['body']

    basis = applied(vs0, macro())
    shapes = {
        'Basis': basis,
        'sturdy': blend((applied(vs0, macro('averagemuscle', 'maxweight')), 0.6), (applied(vs0, macro('maxmuscle', 'averageweight')), 0.4)),
        'slim': blend((applied(vs0, macro('averagemuscle', 'minweight')), 0.8), (basis, 0.2)),
    }
    body_ids = sorted({i for f in body_faces for i in f})
    zmin = min(basis[i].z for i in body_ids)
    zmax = max(basis[i].z for i in body_ids)
    k = HEIGHT / (zmax - zmin)
    for key, vs in shapes.items():
        shapes[key] = [Vector((v.x * k, v.y * k, (v.z - zmin) * k)) for v in vs]
    P = shapes['Basis']
    print(f'height {zmax - zmin:.3f} -> {HEIGHT} (x{k:.3f})')

    # Smooth the nipples away (people here are always dressed, and cloth
    # bridges them), in every shape so garments built on top follow.
    nb = {}
    for f in body_faces:
        for a, b in zip(f, f[1:] + f[:1]):
            nb.setdefault(a, set()).add(b)
            nb.setdefault(b, set()).add(a)
    Pb = shapes['Basis']
    zc = 0.73 * HEIGHT
    tips = []
    for sd in (1, -1):
        band = [i for i in body_ids if 0.04 < Pb[i].x * sd < 0.15 and abs(Pb[i].z - zc) < 0.12]
        tips.append(Pb[min(band, key=lambda i: Pb[i].y)])
    print('nipples', [tuple(round(c, 3) for c in t) for t in tips])
    region = [i for i in body_ids if min((Pb[i] - t).length for t in tips) < 0.13]
    y0 = min(Pb[i].y for i in region)
    for key, vs in shapes.items():
        for _ in range(140):
            new = {i: vs[i].lerp(sum((vs[j] for j in nb[i]), Vector()) / len(nb[i]), 0.5) for i in region}
            for i, v in new.items():
                vs[i] = v

    print('chest smoothing', len(region), 'verts, front y', round(y0, 4), '->', round(min(Pb[i].y for i in region), 4))

    # Outward normals: the top of the head must point up.
    top_i = max(body_ids, key=lambda i: P[i].z)
    if vertex_normals(P, body_faces)[top_i].z < 0:
        NSIGN[0] = -1.0

    # Face keys: expression unit deltas (scaled like the body) on the basis.
    for key, units in FACE_UNITS.items():
        vs = [v.copy() for v in P]
        for unit, w in units:
            for i, d in target(f'expression/units/{RACE}/{unit}').items():
                vs[i] += d * w * k
        shapes[key] = vs
    face_keys = list(FACE_UNITS)

    def group_ids(name):
        return sorted({i for f in G[name] for i in f})

    def mean(ids):
        return sum((P[i] for i in ids), Vector()) / len(ids)

    # Rig: Mixamo bones at MakeHuman's joint positions.
    rig_json = json.load(open(os.path.join(DATA, 'rigs', 'standard', 'rig.mixamo.json')))['bones']
    strip = lambda n: n.replace('mixamorig:', '')

    def joint(spec):
        if spec['strategy'] == 'CUBE':
            return mean(group_ids(spec['cube_name']))
        return mean(spec['vertex_indices'])

    BB.BONES.clear()
    for full, b in rig_json.items():
        n = strip(full)
        if n not in BB.BODY_BONES:
            continue
        BB.BONES[n] = (joint(b['head']), joint(b['tail']), strip(b['parent']) if b.get('parent') else None)
    rig = BB.make_armature()

    # Skin weights, fingers folded into the hand.
    raw = json.load(open(os.path.join(DATA, 'rigs', 'standard', 'weights.mixamo.json')))['weights']
    W = {}
    for full, lst in raw.items():
        n = strip(full)
        for hand in ('LeftHand', 'RightHand'):
            if n.startswith(hand):
                n = hand
        if n not in BB.BONES:
            continue
        for i, w in lst:
            W.setdefault(i, {})
            W[i][n] = W[i].get(n, 0) + w

    def weights(i):
        ws = W.get(i, {'Hips': 1.0})
        tot = sum(ws.values()) or 1
        return {b: w / tot for b, w in ws.items()}

    rigid = lambda bone: (lambda i: {bone: 1.0})

    # Landmarks.
    bone_head = lambda n: BB.BONES[n][0]
    eyes = {s: group_ids(f'helper-{s[0]}-eye') for s in ('l', 'r')}
    eye_c = {s: mean(ids) for s, ids in eyes.items()}
    eye_r = {s: sum((P[i] - eye_c[s]).length for i in ids) / len(ids) for s, ids in eyes.items()}
    head_ids = [i for i in body_ids if weights(i).get('Head', 0) > 0.6]
    cran = [i for i in head_ids if P[i].z > eye_c['l'].z - 0.01]
    lo = Vector((min(P[i].x for i in cran), min(P[i].y for i in cran), min(P[i].z for i in cran)))
    hi = Vector((max(P[i].x for i in cran), max(P[i].y for i in cran), max(P[i].z for i in cran)))
    head_c = Vector((0, (lo.y + hi.y) / 2, (eye_c['l'].z + hi.z) / 2 - 0.012))
    head_half = (hi - lo) / 2
    print('head center', tuple(round(c, 3) for c in head_c), 'half', tuple(round(c, 3) for c in head_half))

    # Materials (names are the game's paint slots).
    M = {n: BB.mat(n, c) for n, c in [
        ('skin', '#e8c4a0'), ('lips', '#c98478'), ('brow', '#2b211d'), ('sclera', '#f2efe8'), ('iris', '#5a3e2b'),
        ('eye', '#120d0b'), ('teeth', '#efe9dc'), ('tongue', '#c96b6b'), ('mouth', '#4a2424'), ('hair', '#2a211c'),
        ('top', '#e5484d'), ('bottom', '#2b3445'), ('shoes', '#ece8df'), ('trim', '#f4f1e8'), ('accent', '#f0b429'),
        ('frame', '#2a2320'), ('bag', '#f0b429'),
    ]}

    # ---------------------------------------------------- the face (skin + eyes + mouth)
    keys_all = BUILD + face_keys
    pos_all = {key: shapes[key] for key in ['Basis'] + keys_all}

    # Lips and brows: copies of skin faces a hair off the surface.
    N_basis = vertex_normals(P, body_faces)

    # Head BVH (for brows and hair).
    head_faces = [f for f in body_faces if all(i in set(head_ids) for i in f)]
    hv = sorted({i for f in head_faces for i in f})
    hl = {g: n for n, g in enumerate(hv)}
    head_bvh = BVHTree.FromPolygons([tuple(P[i]) for i in hv], [tuple(hl[i] for i in f) for f in head_faces])
    from mathutils.kdtree import KDTree

    kd = KDTree(len(hv))
    for i in hv:
        kd.insert(P[i], i)
    kd.balance()

    # Brows: ribbons laid on the skin, thicker and straighter on men; each
    # point rides the nearest skin vertices through every face key.
    def brow_ribbon(side):
        c, r = eye_c[side], eye_r[side]
        sx = 1 if side == 'l' else -1
        n = 14
        top, bot = [], []
        for k in range(n + 1):
            t = k / n
            dx = lerp(-0.017, 0.028, t)
            arc = (0.002 if GENDER == 'male' else 0.006) * math.sin(math.pi * min(1, t * 1.25))
            mid = c.z + r + 0.007 + arc - 0.004 * t * t
            w = (lerp(0.0105, 0.0035, t ** 1.3) if GENDER == 'male' else lerp(0.0065, 0.002, t ** 1.2))
            for row, z in ((top, mid + w / 2), (bot, mid - w / 2)):
                o = Vector((c.x + dx * sx, head_c.y - 0.3, z))
                hit, nrm, _, _ = head_bvh.ray_cast(o, Vector((0, 1, 0)))
                row.append(hit + nrm * 0.0009 if hit else o)
        vs = top + bot
        m = n + 1
        fs = [(k, k + 1, m + k + 1, m + k) for k in range(n)]
        if sx < 0:
            fs = [tuple(reversed(f)) for f in fs]
        binds = []
        for v in vs:
            near = kd.find_n(v, 3)
            tot = sum(1 / (d + 1e-4) for _, _, d in near)
            binds.append([(i, (1 / (d + 1e-4)) / tot) for _, i, d in near])
        keyed = {}
        for key in keys_all:
            sh = shapes[key]
            keyed[key] = [v + sum(((sh[i] - P[i]) * w for i, w in bd), Vector()) for v, bd in zip(vs, binds)]
        return vs, fs, keyed

    face_pieces = [
        Piece(M['skin'], body_faces, pos_all, weights),
    ]
    for side in ('l', 'r'):
        vs, fs, keyed = brow_ribbon(side)
        face_pieces.append(new_piece(M['brow'], vs, fs, {'Head': 1.0}, keyed))
    # Teeth and tongue: MakeHuman's helper shapes.
    for g, m in (('helper-upper-teeth', 'teeth'), ('helper-lower-teeth', 'teeth'), ('helper-tongue', 'tongue')):
        face_pieces.append(Piece(M[m], G[g], pos_all, weights))
    # Mouth cavity: a dark pocket behind the lips.
    mouth = mean(group_ids('joint-mouth'))
    vs, fs = ellipsoid_mesh(mouth + Vector((0, 0.022, -0.004)), (0.022, 0.024, 0.014), 16, 10)
    face_pieces.append(new_piece(M['mouth'], vs, fs, {'Head': 1.0}))
    # Eyes: sclera, iris and pupil by angle from the front; look keys turn them.
    for s in ('l', 'r'):
        c, r = eye_c[s] + Vector((0, -0.0015, 0)), eye_r[s] * 0.99
        seg, rings = 28, 18
        vs, fs = [], []
        for ri in range(rings + 1):
            th = math.pi * ri / rings
            for si in range(seg):
                ph = 2 * math.pi * si / seg
                # Pole toward the front (-Y).
                vs.append(c + Vector((math.sin(th) * math.cos(ph), -math.cos(th), math.sin(th) * math.sin(ph))) * r)
        bands = {'eye': [], 'iris': [], 'sclera': []}
        for ri in range(rings):
            for si in range(seg):
                a, b = ri * seg + si, ri * seg + (si + 1) % seg
                f = (a, b, b + seg, a + seg)
                th = math.pi * (ri + 0.5) / rings
                bands['eye' if th < 0.11 else 'iris' if th < 0.31 else 'sclera'].append(f)
        keyed = {}
        for key in keys_all:
            if key in LOOK:
                axis, deg = LOOK[key]
                from mathutils import Matrix

                R = Matrix.Rotation(math.radians(deg), 3, Vector(axis))
                keyed[key] = [c + R @ (v - c) for v in vs]
        for m, fl in bands.items():
            face_pieces.append(new_piece(M[m], vs, fl, {'Head': 1.0}, keyed))
            new_piece.n -= len(vs) + 1  # share the same vertex ids across bands
        new_piece.n += len(vs) + 1
    build_object('Face', face_pieces, keys_all, rig)

    # ---------------------------------------------------- clothes
    N_by = {key: vertex_normals(shapes[key], body_faces) for key in ['Basis'] + BUILD}
    sh_x = abs(bone_head("LeftArm").x)
    el_x = abs(bone_head('LeftForeArm').x)
    wr_x = abs(bone_head('LeftHand').x)
    hip_z = bone_head('LeftUpLeg').z
    waist_z = bone_head('Spine').z + 0.02
    knee_z = bone_head('LeftLeg').z
    ankle_z = bone_head('LeftFoot').z
    neck = lambda i: weights(i).get('Neck', 0) + weights(i).get('Head', 0)

    def clipped(src_faces, fval):
        """Faces with any vertex inside (fval >= 0); outside vertices slide
        along an edge to where fval crosses 0, so hems and cuffs are clean
        lines instead of the mesh's stair steps. Returns faces, {i: (j, t)}."""
        ids = {i for f in src_faces for i in f}
        fv = {i: fval(i) for i in ids}
        faces = [f for f in src_faces if any(fv[i] >= 0 for i in f)]
        snap = {}
        for f in faces:
            n = len(f)
            for k, i in enumerate(f):
                if fv[i] >= 0:
                    continue
                cands = [f[k - 1], f[(k + 1) % n]]
                cands = [j for j in cands if fv[j] >= 0] or [j for j in f if fv[j] >= 0]
                for j in cands:
                    t = fv[i] / (fv[i] - fv[j])
                    if i not in snap or t < snap[i][1]:
                        snap[i] = (j, t)
        return faces, snap

    def smooth(pos, faces, n, k=0.5):
        """Laplacian smoothing over the garment's own edges (cloth doesn't
        follow every bump of the body)."""
        nb = {}
        for f in faces:
            for a, b in zip(f, f[1:] + f[:1]):
                nb.setdefault(a, set()).add(b)
                nb.setdefault(b, set()).add(a)
        for _ in range(n):
            new = {}
            for i, v in pos.items():
                ns = nb.get(i)
                # Open edges (hems, cuffs) stay put.
                if not ns or len(ns) < 4:
                    new[i] = v
                    continue
                avg = sum((pos[j] for j in ns), Vector()) / len(ns)
                new[i] = v.lerp(avg, k)
            pos = new
        return pos

    def garment(name, material, fval, d, src=None, keys=BUILD, place=None, soften=0):
        faces, snap = clipped(src or body_faces, fval)
        ids = {i for f in faces for i in f}
        dd = d if callable(d) else (lambda i, d=d: d)
        pos = {}
        for key in ['Basis'] + list(keys):
            vs = shapes[key]
            N = N_by.get(key) if src is None else None
            at = lambda i: (vs[i] + N[i] * dd(i)) if N else vs[i]
            out = {}
            for i in ids:
                if i in snap:
                    j, t = snap[i]
                    out[i] = at(i).lerp(at(j), t)
                else:
                    out[i] = at(i)
                if place:
                    out[i] = place(out[i])
            if soften:
                out = smooth(out, faces, soften)
                if N:
                    # Smoothing shrinks cloth into the body: keep it d off the skin.
                    for i in out:
                        if i in snap:
                            continue
                        h = (out[i] - vs[i]).dot(N[i])
                        if h < dd(i):
                            out[i] = out[i] + N[i] * (dd(i) - h)
            if name.startswith('Top'):
                out = drape(out)
            pos[key] = out
        return build_object(name, [Piece(M[material], faces, pos, weights)], list(keys), rig)

    def drape(out):
        """Cloth over the chest bridges the bust instead of following it:
        each front vertex comes forward to at least the cloth hanging from
        its neighbors (less a slope with distance), so no points show."""
        zc = tips[0].z
        front = [i for i, v in out.items() if v.y < 0 and abs(v.x) < 0.18 and zc - 0.16 < v.z < zc + 0.13]
        src = [(out[i].x, out[i].z, out[i].y) for i in front]
        new = {}
        for i in front:
            v = out[i]
            y = v.y
            for x2, z2, y2 in src:
                dz = z2 - v.z
                # Hangs down gently below, rises more steeply above, bridges sideways.
                pull = y2 + 0.18 * abs(v.x - x2) + (0.28 * dz if dz > 0 else -0.5 * dz)
                if pull < y:
                    y = pull
            new[i] = Vector((v.x, y, v.z))
        out = dict(out)
        out.update(new)
        return out

    neck_b = bone_head('Neck')

    def neckline(i, drop=0.03):
        p = P[i]
        front = max(0.0, min(1.0, (neck_b.y - p.y) / 0.06))
        return neck_b.z - 0.012 - drop * front + 2.5 * max(0.0, abs(p.x) - 0.05) - p.z

    def top(sleeve_x, hem, drop=0.03):
        return lambda i: min(P[i].z - hem, sleeve_x - abs(P[i].x), neckline(i, drop))

    garment('Top_tee', 'top', top(sh_x + 0.45 * (el_x - sh_x), hip_z - 0.02), 0.0095, soften=8)
    garment('Top_long', 'top', top(wr_x - 0.035, hip_z - 0.02, 0.015), 0.01, soften=8)
    garment('Top_jacket', 'top', top(wr_x - 0.03, hip_z - 0.09, 0.06), lambda i: 0.014 + 0.004 * (P[i].z < hip_z), soften=8)
    ARMS = {sd + b for sd in ('Left', 'Right') for b in ('Arm', 'ForeArm', 'Hand')}
    # Arms hang beside the hips in the rest pose: keep them out of trousers.
    legs_only = lambda i: 0.3 - sum(w for b, w in weights(i).items() if b in ARMS)
    garment('Pants', 'bottom', lambda i: min(waist_z - P[i].z, P[i].z - ankle_z - 0.035, legs_only(i)), 0.0065)
    garment('Shorts', 'bottom', lambda i: min(waist_z - P[i].z, P[i].z - knee_z - 0.07, legs_only(i)), 0.007)
    garment('Shoes', 'shoes', lambda i: min(ankle_z + 0.04 - P[i].z, legs_only(i)), lambda i: 0.006 + 0.006 * (P[i].z < 0.03))
    garment('Collar', 'trim', lambda i: min(-neckline(i, 0.015) + 0.012, neckline(i, 0.015) + 0.022), 0.012)
    garment('Hood', 'top', lambda i: min(P[i].y - neck_b.y - 0.045, 0.08 - abs(P[i].x), P[i].z - bone_head('Spine2').z - 0.03, 0.11 - abs(P[i].x), neckline(i, 0.0) + 0.02), 0.028)
    garment('Lapels', 'accent', lambda i: min(neck_b.y - 0.05 - P[i].y, P[i].z - bone_head('Spine1').z, neckline(i, 0.06) - 0.005, 0.07 - abs(P[i].x), abs(P[i].x) - 0.012), 0.017)

    # Skirt: MakeHuman's skirt helper (fits each body), cut at the knee; the
    # dress is the same cloth hanging a little lower.
    skirt_ids = {i for f in G['helper-skirt'] for i in f}
    sy = sum(P[i].y for i in skirt_ids) / len(skirt_ids)

    def over_top(v):
        # A little out from the body axis, so the skirt sits over a tucked top.
        r = Vector((v.x, v.y - sy, 0))
        return v + (r.normalized() * 0.009 if r.length > 1e-6 else Vector())

    for name, material, hem in (('Skirt', 'bottom', knee_z + 0.04), ('Dress_skirt', 'top', knee_z - 0.06)):
        garment(name, material, lambda i, hem=hem: min(P[i].z - hem, waist_z + 0.01 - P[i].z), 0.0, src=G['helper-skirt'], place=over_top)

    # ---------------------------------------------------- hair (shells over the skull)
    BB.HEAD_C = head_c
    BB.HEAD_R = head_half
    BB.HEAD_BVH = head_bvh
    hair = M['hair']
    hairs = BB.make_hair()
    s = head_half.x / 0.165  # base.glb's head half-width
    # Long styles: replace the cartoon pieces with ones sized to this head.
    for n in ('long', 'ponytail', 'bun'):
        bpy.data.objects.remove(hairs.pop(n))

    def ell(name, c, r, shape=None):
        vs, fs = ellipsoid_mesh(c, r, 24, 14, shape)
        return object_from(name, vs, fs, hair)

    C = head_c
    long_top = BB.hair_shell('Hair_long', hair, lambda n: BB.hairline_mix(n, BB.fringe_line(n, 0.33, 0.05, 6, -0.12), -0.85, 0.5, 0.62), 0.012)
    curtain = ell('curtain', C + Vector((0, 0.045, -0.15)), (0.1, 0.045, 0.2), lambda n: 1 + 0.2 * max(0, n.z))
    locks = [ell('lock', C + Vector((0.072 * sd, -0.005, -0.14)), (0.024, 0.03, 0.14)) for sd in (1, -1)]
    hairs['long'] = BB.join([long_top, curtain] + locks, 'Hair_long')
    swept = lambda n: BB.hairline_mix(n, 0.42 + 0.03 * abs(math.sin(math.atan2(n.x, -n.y) * 9)), BB.lerp(-0.5, -0.1, BB.smoothstep(-0.2, 0.3, -n.y)))
    pt = BB.hair_shell('Hair_ponytail', hair, swept, 0.01)
    tie = ell('tie', C + Vector((0, head_half.y + 0.005, -0.02)), (0.018, 0.014, 0.018))
    tail = ell('tail', C + Vector((0, head_half.y + 0.03, -0.12)), (0.032, 0.032, 0.11), lambda n: 1 - 0.35 * max(0, -n.z))
    hairs['ponytail'] = BB.join([pt, tie, tail], 'Hair_ponytail')
    bn = BB.hair_shell('Hair_bun', hair, swept, 0.01)
    ball = ell('bun', C + Vector((0, head_half.y * 0.55, head_half.z * 0.95)), (0.042, 0.04, 0.038))
    hairs['bun'] = BB.join([bn, ball], 'Hair_bun')
    del s

    def hair_w(i, co):
        if co.z > bone_head('Head').z:
            return {'Head': 1.0}
        kk = BB.smoothstep(bone_head('Head').z, bone_head('Spine2').z, co.z)
        return {'Head': 1 - kk, 'Spine2': kk}

    for ob in hairs.values():
        BB.skin_to(ob, rig, fixed=lambda co: hair_w(None, co))

    # ---------------------------------------------------- extras
    out = {}
    frame, accent = M['frame'], M['accent']
    for kind in ('round', 'square'):
        parts = []
        for sd, e in ((1, 'l'), (-1, 'r')):
            c = eye_c[e] + Vector((0, -eye_r[e] - 0.014, 0.002))
            ring = []
            for i in range(24):
                a = 2 * math.pi * i / 24
                if kind == 'round':
                    x, z = math.cos(a) * 0.024, math.sin(a) * 0.021
                else:
                    x = max(-1, min(1, math.cos(a) * 1.5)) * 0.026
                    z = max(-1, min(1, math.sin(a) * 1.5)) * 0.018
                ring.append(c + Vector((x, 0, z)))
            me = bpy.data.meshes.new('rim')
            me.from_pydata([tuple(p) for p in ring], [(i, (i + 1) % 24) for i in range(24)], [])
            ob = bpy.data.objects.new('rim', me)
            bpy.context.scene.collection.objects.link(ob)
            me.materials.append(frame)
            ob.modifiers.new('skin', 'SKIN')
            for d in me.skin_vertices[0].data:
                d.radius = (0.0018, 0.0018)
            parts.append(BB.bake(ob, 'rim'))
            # Temple: from the rim's outer edge back to the top of the ear,
            # just clear of the skin.
            a0 = c + Vector((0.025 * sd, 0.002, 0.004))
            hit, nrm, _, _ = head_bvh.ray_cast(Vector((sd * 0.3, head_c.y + 0.01, c.z + 0.004)), Vector((-sd, 0, 0)))
            a1 = (hit + nrm * 0.004) if hit else Vector((sd * (head_half.x + 0.004), head_c.y + 0.01, c.z + 0.004))
            me = bpy.data.meshes.new('temple')
            me.from_pydata([tuple(a0), tuple(a0.lerp(a1, 0.5) + Vector((0.004 * sd, 0, 0))), tuple(a1)], [(0, 1), (1, 2)], [])
            ob = bpy.data.objects.new('temple', me)
            bpy.context.scene.collection.objects.link(ob)
            me.materials.append(frame)
            ob.modifiers.new('skin', 'SKIN')
            for d in me.skin_vertices[0].data:
                d.radius = (0.0016, 0.0016)
            parts.append(BB.bake(ob, 'temple'))
        cl, cr = eye_c['l'] + Vector((0, -eye_r['l'] - 0.014, 0.004)), eye_c['r'] + Vector((0, -eye_r['r'] - 0.014, 0.004))
        parts.append(BB.rounded_box('bridge', tuple((cl + cr) / 2), (abs(cl.x - cr.x) - 0.048, 0.003, 0.003), frame, 0.4, 1))
        out['Glasses_' + kind] = BB.join(parts, 'Glasses_' + kind)
    hz = head_half
    cap = ell('cap', C + Vector((0, 0.004, 0.012)), (hz.x + 0.012, hz.y + 0.014, hz.z + 0.006), lambda n: 1 if n.z > -0.05 else 0.0001)
    cap.data.materials[0] = accent
    brim = ell('brim', C + Vector((0, -hz.y - 0.035, 0.03)), (0.075, 0.06, 0.005))
    brim.data.materials[0] = accent
    out['Hat_cap'] = BB.join([cap, brim], 'Hat_cap')
    bean = ell('bean', C + Vector((0, 0.006, 0.02)), (hz.x + 0.014, hz.y + 0.016, hz.z + 0.02), lambda n: 1 if n.z > -0.12 else 0.0001)
    band = ell('band', C + Vector((0, 0.006, -0.002)), (hz.x + 0.02, hz.y + 0.022, 0.028))
    for o in (bean, band):
        o.data.materials[0] = accent
    out['Hat_beanie'] = BB.join([bean, band], 'Hat_beanie')
    chest = [i for i in body_ids if abs(P[i].z - bone_head('Spine2').z) < 0.03 and abs(P[i].x) < 0.1]
    back_y = max(P[i].y for i in chest)
    front_y = min(P[i].y for i in chest)
    sz = bone_head('Spine2').z
    bag = M['bag']
    out['Backpack'] = BB.join(
        [
            BB.rounded_box('pack', (0, back_y + 0.075, sz - 0.08), (0.28, 0.13, 0.4), bag, 0.25),
            BB.rounded_box('pocket', (0, back_y + 0.145, sz - 0.16), (0.2, 0.04, 0.16), bag, 0.3),
        ]
        + [BB.rounded_box('strap', (0.075 * sd, front_y - 0.012, sz - 0.02), (0.035, 0.01, 0.22), bag, 0.3) for sd in (1, -1)]
        + [BB.rounded_box('strapTop', (0.075 * sd, (front_y + back_y) / 2, sz + 0.11), (0.035, back_y - front_y + 0.02, 0.006), bag, 0.3) for sd in (1, -1)],
        'Backpack',
    )
    for name, ob in out.items():
        BB.skin_to(ob, rig, fixed={'Spine2': 1.0} if name == 'Backpack' else {'Head': 1.0})

    # ---------------------------------------------------- animation
    # build_base's clips assume its A pose; these arms rest straight out.
    a = BB.BONES['LeftArm']
    v = (a[1] - a[0]).normalized()
    rest_deg = math.degrees(math.acos(max(-1, min(1, -v.z))))
    BB.ARM_DOWN = rest_deg - 8
    BB.make_clips(rig)

    for ob in bpy.context.scene.objects:
        if ob.type == 'MESH':
            print(f'  {ob.name:16s} {len(ob.data.vertices):6d} verts')
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    if BLEND:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(BLEND))
    opts = dict(
        filepath=OUT,
        export_format='GLB',
        export_animation_mode='NLA_TRACKS',
        export_morph=True,
        export_morph_normal=False,
        export_skins=True,
        export_yup=True,
        export_apply=False,
        export_extras=False,
        export_force_sampling=True,
        export_def_bones=False,
    )
    try:
        bpy.ops.export_scene.gltf(**opts, export_try_sparse_sk=True)
    except TypeError:
        bpy.ops.export_scene.gltf(**opts)
    print('wrote', OUT, os.path.getsize(OUT) // 1024, 'KB')


if __name__ == '__main__':
    main()
