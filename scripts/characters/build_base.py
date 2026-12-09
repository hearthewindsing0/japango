"""Builds the base character for Naka Naka: one rigged body with swappable
hair, clothes and extras, a face with blendable expressions (shape keys),
and a set of animations. Writes public/characters/base.glb (the chibi base).

`-- --gender male|female` writes man.glb / woman.glb instead: the same rig,
clips, clothes and body keys, with anime proportions (a smaller head), a
bust on the feminine key, and gendered anime faces (big lashed eyes, a
small V chin and thin brows for women; sharper eyes, thick brows and a
square jaw for men). These are what the game and /characters/ load.

Run with Blender 4.2+ (or the `bpy` pip wheel):

    blender -b -P scripts/characters/build_base.py
    # or: python scripts/characters/build_base.py   (with `pip install bpy`)

Add `-- --blend out.blend` to also save a .blend you can open and refine by
hand. Everything is made from code so it can be rebuilt and tweaked, but
the .blend is a normal Blender file: sculpt it, repaint it, swap in Mixamo
animations (the bones use Mixamo's names), then export glTF from there.

Conventions (Blender): Z up, the character faces -Y, feet at the origin,
about 1.70 m tall. In glTF/three.js that becomes Y up, facing +Z.
"""

import math
import os
import sys

import bpy  # noqa: I001  (bpy first: it makes bmesh/mathutils importable)
import bmesh
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

HEAD_PIVOT = Vector((0, 0.01, 1.39))

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'public', 'characters', 'base.glb')
argv = sys.argv[sys.argv.index('--') + 1 :] if '--' in sys.argv else []
BLEND = argv[argv.index('--blend') + 1] if '--blend' in argv else None
# --gender male|female builds man.glb / woman.glb: same rig, clips, clothes
# and body keys, but a gendered head, face and proportions.
GENDER = argv[argv.index('--gender') + 1] if '--gender' in argv else None
if GENDER:
    OUT = os.path.join(ROOT, 'public', 'characters', {'male': 'man', 'female': 'woman'}[GENDER] + '.glb')
WOMAN = GENDER == 'female'
MAN = GENDER == 'male'
# Anime proportions: a smaller head than the chibi base (about 6.5 heads).
HEAD_SCALE = 0.84 if GENDER else 1.0
# Overrides, for the style range (see src/game/people3d/styles.ts):
# `--head 1.0 --out chibi-woman.glb` keeps the chibi head with anime faces.
if '--head' in argv:
    HEAD_SCALE = float(argv[argv.index('--head') + 1])
if '--out' in argv:
    OUT = os.path.join(ROOT, 'public', 'characters', argv[argv.index('--out') + 1])

FPS = 30

# ---------------------------------------------------------------- helpers


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.fps = FPS


def smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a + (b - a) * t


MATS = {}


def mat(name, color, rough=0.8):
    """One material per paint slot. The game repaints by material name."""
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    c = Vector(int(color[i : i + 2], 16) / 255 for i in (1, 3, 5))
    srgb = lambda v: v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    bsdf.inputs['Base Color'].default_value = (srgb(c.x), srgb(c.y), srgb(c.z), 1)
    bsdf.inputs['Roughness'].default_value = rough
    MATS[name] = m
    return m


def mesh_object(name, verts, faces, material=None, smooth=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.validate()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if material:
        me.materials.append(material)
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    return ob


def bake(ob, name=None):
    """Applies an object's modifiers by evaluating it; returns a new object."""
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev)
    out = bpy.data.objects.new(name or ob.name, me)
    bpy.context.scene.collection.objects.link(out)
    out.matrix_world = ob.matrix_world.copy()
    bpy.data.objects.remove(ob)
    if name:
        out.name = name
        out.data.name = name
    for p in out.data.polygons:
        p.use_smooth = True
    return out


def join(objs, name):
    """Joins meshes (keeps each one's materials)."""
    bm = bmesh.new()
    mats = []
    for ob in objs:
        me = ob.data
        tmp = bmesh.new()
        tmp.from_mesh(me)
        tmp.transform(ob.matrix_world)
        remap = []
        for m in me.materials:
            if m not in mats:
                mats.append(m)
            remap.append(mats.index(m))
        for f in tmp.faces:
            f.material_index = remap[f.material_index] if remap else 0
        me2 = bpy.data.meshes.new('tmp')
        tmp.to_mesh(me2)
        bm.from_mesh(me2)
        bpy.data.meshes.remove(me2)
        tmp.free()
        bpy.data.objects.remove(ob)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    for p in me.polygons:
        p.use_smooth = True
    return ob


def ellipsoid(name, center, radii, material, seg=24, rings=16, shape=None):
    """A UV sphere scaled to radii; `shape(n) -> scale` can bend it."""
    verts, faces = [], []
    for r in range(rings + 1):
        th = math.pi * r / rings
        for s in range(seg):
            ph = 2 * math.pi * s / seg
            n = Vector((math.sin(th) * math.cos(ph), math.sin(th) * math.sin(ph), math.cos(th)))
            k = shape(n) if shape else 1.0
            verts.append(Vector(center) + Vector((n.x * radii[0], n.y * radii[1], n.z * radii[2])) * k)
    for r in range(rings):
        for s in range(seg):
            a = r * seg + s
            b = r * seg + (s + 1) % seg
            faces.append((a, b, b + seg, a + seg))
    ob = mesh_object(name, verts, faces, material)
    # Weld the poles.
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    return ob


def rounded_box(name, center, size, material, bevel=0.3, level=1):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2])) + Vector(center)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    me.materials.append(material)
    bev = ob.modifiers.new('bevel', 'BEVEL')
    bev.width = min(size) * bevel
    bev.segments = 3
    sub = ob.modifiers.new('sub', 'SUBSURF')
    sub.levels = level - 1
    sub.render_levels = level - 1
    return bake(ob, name)


# ---------------------------------------------------------------- skeleton

# Mixamo bone names, so Mixamo (or any humanoid) animations retarget by name.
HEAD_C = Vector((0, 0, 1.50))
HEAD_R = Vector((0.141, 0.145, 0.172))

A = math.radians(48)  # arms in an A pose


# Shoulder joints: narrower for the gendered (anime) people, most for women,
# so shoulders read soft rather than padded (Henry 2026-12-08).
SHOULDER_X = 0.142 if WOMAN else 0.152 if MAN else 0.165


def arm_points(side):
    sh = Vector((SHOULDER_X * side, 0.005, 1.262))
    up = Vector((math.sin(A) * side, 0, -math.cos(A)))
    el = sh + up * 0.255
    wr = el + up * 0.225
    tip = wr + up * 0.14
    return sh, el, wr, tip


def leg_points(side):
    hip = Vector((0.088 * side, 0.0, 0.875))
    knee = Vector((0.094 * side, -0.008, 0.485))
    ankle = Vector((0.1 * side, 0.012, 0.085))
    ball = Vector((0.1 * side, -0.085, 0.025))
    toe = Vector((0.1 * side, -0.14, 0.025))
    return hip, knee, ankle, ball, toe


BONES = {}  # name -> (head, tail, parent)


def define_bones():
    B = BONES
    B['Hips'] = (Vector((0, 0, 0.93)), Vector((0, 0, 1.0)), None)
    B['Spine'] = (Vector((0, 0, 1.0)), Vector((0, 0, 1.09)), 'Hips')
    B['Spine1'] = (Vector((0, 0, 1.09)), Vector((0, 0, 1.18)), 'Spine')
    B['Spine2'] = (Vector((0, 0, 1.18)), Vector((0, 0, 1.30)), 'Spine1')
    B['Neck'] = (Vector((0, 0, 1.30)), Vector((0, 0.0, 1.375)), 'Spine2')
    B['Head'] = (Vector((0, 0.0, 1.375)), Vector((0, 0, 1.62)), 'Neck')
    for side, S in ((1, 'Left'), (-1, 'Right')):
        sh, el, wr, tip = arm_points(side)
        B[S + 'Shoulder'] = (Vector((0.03 * side, 0.005, 1.255)), sh, 'Spine2')
        B[S + 'Arm'] = (sh, el, S + 'Shoulder')
        B[S + 'ForeArm'] = (el, wr, S + 'Arm')
        B[S + 'Hand'] = (wr, tip, S + 'ForeArm')
        hip, knee, ankle, ball, toe = leg_points(side)
        B[S + 'UpLeg'] = (hip, knee, 'Hips')
        B[S + 'Leg'] = (knee, ankle, S + 'UpLeg')
        B[S + 'Foot'] = (ankle, ball, S + 'Leg')
        B[S + 'ToeBase'] = (ball, toe, S + 'Foot')


def make_armature():
    arm = bpy.data.armatures.new('Rig')
    ob = bpy.data.objects.new('Rig', arm)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT')
    for name, (h, t, parent) in BONES.items():
        eb = arm.edit_bones.new(name)
        eb.head = h
        eb.tail = t
        # Roll so each bone's X axis points along world +X: then a rotation
        # about X bends forward/back everywhere (see pose() below).
        eb.align_roll(Vector((0, -1, 0)) if abs((t - h).normalized().y) < 0.9 else Vector((0, 0, 1)))
    for name, (h, t, parent) in BONES.items():
        if parent:
            arm.edit_bones[name].parent = arm.edit_bones[parent]
            arm.edit_bones[name].use_connect = False
    bpy.ops.object.mode_set(mode='OBJECT')
    return ob


# Weighting: each vertex goes to the nearest bone segments, blended only
# near joints. `allow` limits which bones a mesh may use.
WEIGHT_SEGS = {}


def weight_segments():
    for name, (h, t, _) in BONES.items():
        WEIGHT_SEGS[name] = [(h, t)]
    # The pelvis spreads sideways to the hip joints.
    WEIGHT_SEGS['Hips'] = [(Vector((-0.07, 0, 0.94)), Vector((0.07, 0, 0.94))), (Vector((0, 0, 0.88)), Vector((0, 0, 1.0)))]
    WEIGHT_SEGS['Head'] = [(Vector((0, 0, 1.40)), Vector((0, 0, 1.62)))]
    for S in ('Left', 'Right'):
        h, t, _ = BONES[S + 'UpLeg']
        WEIGHT_SEGS[S + 'UpLeg'] = [(h + (t - h) * 0.12, t)]
        h, t, _ = BONES[S + 'Shoulder']
        WEIGHT_SEGS[S + 'Shoulder'] = [(h + (t - h) * 0.5, t)]


def seg_dist(p, a, b):
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared))
    return (p - (a + ab * t)).length


def skin_to(ob, rig, allow=None, fixed=None, sigma=0.018):
    """Parents ob to the rig with vertex weights. fixed = {bone: 1} for rigid."""
    names = allow or list(BONES)
    groups = {n: ob.vertex_groups.new(name=n) for n in names}
    for v in ob.data.vertices:
        if fixed:
            ws = fixed(v.co) if callable(fixed) else fixed
        else:
            ds = sorted((min(seg_dist(v.co, a, b) for a, b in WEIGHT_SEGS[n]), n) for n in names)
            d0 = ds[0][0]
            ws = {}
            for d, n in ds[:3]:
                w = math.exp(-(d - d0) / sigma)
                if w > 0.02:
                    ws[n] = w
        tot = sum(ws.values())
        for n, w in ws.items():
            groups[n].add([v.index], w / tot, 'REPLACE')
    ob.parent = rig
    mod = ob.modifiers.new('rig', 'ARMATURE')
    mod.object = rig


# ---------------------------------------------------------------- body

BODY_BONES = [n for n in ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head'] + [s + p for s in ('Left', 'Right') for p in ('Shoulder', 'Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot', 'ToeBase')]]


def catmull(p0, p1, p2, p3, t):
    t2, t3 = t * t, t * t * t
    return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)


def tube(ctrl, seg=20, sub=5, cap0=0.6, cap1=0.6):
    """A smooth closed tube through ctrl = [(pos, rx, ry)], rx sideways and
    ry front-back. Rounded caps (cap = how far the cap bulges, x radius;
    0 = flat). Returns (verts, faces)."""
    P = [Vector(c[0]) for c in ctrl]
    R = [Vector((c[1], c[2], 0)) for c in ctrl]
    n = len(P)
    rings = []
    for i in range(n - 1):
        for k in range(sub):
            t = k / sub
            idx = lambda j: max(0, min(n - 1, j))
            pos = catmull(P[idx(i - 1)], P[i], P[i + 1], P[idx(i + 2)], t)
            rad = catmull(R[idx(i - 1)], R[i], R[i + 1], R[idx(i + 2)], t)
            rings.append((pos, rad.x, rad.y))
    rings.append((P[-1], R[-1].x, R[-1].y))

    def frame(i):
        a = rings[max(0, i - 1)][0]
        b = rings[min(len(rings) - 1, i + 1)][0]
        t = (b - a).normalized()
        front = Vector((0, -1, 0))
        front = (front - t * front.dot(t)).normalized()
        side = t.cross(front)
        return t, side, front

    full = []
    # Caps: extra rings shrinking on a quarter circle, then a pole.
    def cap_rings(i, sign, bulge):
        t, side, front = frame(i)
        pos, rx, ry = rings[i]
        out = []
        steps = 4
        for k in range(1, steps + 1):
            ang = k / (steps + 1) * math.pi / 2
            out.append((pos + t * sign * math.sin(ang) * bulge * rx, rx * math.cos(ang), ry * math.cos(ang), i))
        out.append((pos + t * sign * bulge * rx, 0.0, 0.0, i))
        return out

    seq = []
    if cap0 is not None:
        seq += list(reversed(cap_rings(0, -1, cap0)))
    seq += [(r[0], r[1], r[2], i) for i, r in enumerate(rings)]
    if cap1 is not None:
        seq += cap_rings(len(rings) - 1, 1, cap1)
    verts, faces = [], []
    for pos, rx, ry, fi in seq:
        t, side, front = frame(fi)
        for s_ in range(seg):
            a = 2 * math.pi * s_ / seg
            verts.append(pos + side * math.cos(a) * rx + front * math.sin(a) * ry)
    for r in range(len(seq) - 1):
        for s_ in range(seg):
            a = r * seg + s_
            b = r * seg + (s_ + 1) % seg
            faces.append((a, a + seg, b + seg, b))
    return verts, faces


def body_parts(fem=0.0, sturdy=0.0, slim=0.0, parts=('torso', 'arms', 'legs', 'neck', 'hands'), pad=0.0, arm_to='wrist', leg_to='ankle', hem=0.84, top_to='neck', inner=False):
    """Tubes for the body or a garment (padded out). Same topology for any
    fem/sturdy/slim, so those become shape keys."""
    w = 1 + 0.15 * sturdy - 0.11 * slim
    core = 0.9 if inner else 1.0
    tubes = []

    def r(x, y, k=1.0):
        return x * w * k + pad, y * w * k + pad

    if 'torso' in parts:
        prof = [
            # Men: narrow hips, straight waist, broad chest and shoulders
            # (a V). fem=1 gives the hourglass the women had before.
            (hem, 0.142 + 0.036 * fem, 0.104 + 0.008 * fem, 0.0),
            (0.92, 0.142 + 0.032 * fem, 0.106 + 0.01 * fem, 0.0),
            (1.03, 0.15 - 0.036 * fem, 0.096 - 0.008 * fem, 0.0),
            (1.13, 0.164 - 0.038 * fem, 0.106 + 0.01 * fem, -0.006 - 0.008 * fem),
            (1.21, 0.164 - 0.054 * fem, 0.102 - 0.004 * fem, 0.0),
            (1.27, 0.142 - 0.044 * fem, 0.086 - 0.004 * fem, 0.006),
        ]
        ctrl = []
        for z, rx, ry, dy in prof:
            if z < hem - 0.001:
                continue
            x_, y_ = r(rx, ry, core)
            ctrl.append(((0, dy, z), x_, y_))
        if hem > 0.84:
            ctrl[0] = ((0, 0, hem), *r(0.144 + 0.034 * fem, 0.104, core))
        # Shoulder line to the neck: a soft dome.
        top = [((0, 0.008, 1.305), *r(0.1 - 0.015 * fem, 0.076 - 0.006 * fem, core))]
        if top_to == 'collar':
            top = [((0, 0.008, 1.3), *r(0.104 - 0.014 * fem, 0.08 - 0.006 * fem))]
        tv, tf = tube(ctrl + top, seg=24, sub=5, cap0=0.06 if pad else 0.5, cap1=0.25)
        if fem:
            # A bust: two soft bumps on the front of the chest. Garments
            # are padded copies, so tops follow it.
            for v in tv:
                if v.y < 0.02:
                    front = smoothstep(0.02, -0.06, v.y)
                    dz = v.z - 1.155
                    dz = dz / (0.058 if dz > 0 else 0.042)
                    dx = (abs(v.x) - 0.066) / 0.056
                    v.y -= fem * 0.044 * front * math.exp(-(dx * dx + dz * dz))
        tubes.append((tv, tf))
    if 'pelvis' in parts:
        tubes.append(tube([((0, 0, 0.84), *r(0.138 + 0.032 * fem, 0.102 + 0.008 * fem)), ((0, 0, 0.92), *r(0.138 + 0.032 * fem, 0.104 + 0.01 * fem)), ((0, 0, 0.985), *r(0.14 - 0.03 * fem, 0.095 - 0.006 * fem))], seg=24, sub=4, cap0=0.45, cap1=0.15))
    if 'neck' in parts:
        tubes.append(tube([((0, 0.008, 1.27), 0.064 - 0.012 * fem, 0.06 - 0.008 * fem), ((0, 0.01, 1.35), 0.057 - 0.013 * fem, 0.055 - 0.011 * fem), ((0, 0.012, 1.43), 0.049 - 0.008 * fem, 0.049 - 0.008 * fem)], seg=14, sub=3, cap0=0.3, cap1=0.3))
    if 'arms' in parts:
        for side in (1, -1):
            sh, el, wr, tip = arm_points(side)
            s0 = Vector(((SHOULDER_X - 0.04) * side, 0.004, 1.252))
            ctrl = [(s0, *r(0.062 - 0.012 * fem, 0.06 - 0.01 * fem, core)), (sh, *r(0.058 - 0.014 * fem, 0.056 - 0.012 * fem, 0.5 + 0.5 * core)), ((sh + el) / 2, *r(0.052 - 0.012 * fem, 0.052 - 0.01 * fem))]
            if arm_to == 'sleeve':
                tubes.append(tube(ctrl, seg=16, sub=4, cap0=0.4, cap1=0.12))
                continue
            ctrl += [(el, *r(0.045 - 0.008 * fem, 0.045 - 0.008 * fem)), (el + (wr - el) * 0.45, *r(0.044 - 0.009 * fem, 0.041 - 0.008 * fem))]
            if arm_to == 'cuff':
                ctrl.append((wr - (wr - el).normalized() * 0.02, *r(0.036 - 0.004 * fem, 0.034 - 0.004 * fem)))
                tubes.append(tube(ctrl, seg=16, sub=4, cap0=0.4, cap1=0.15))
                continue
            ctrl.append((wr, *r(0.033 - 0.004 * fem, 0.03 - 0.004 * fem)))
            tubes.append(tube(ctrl, seg=16, sub=4, cap0=0.4, cap1=0.5))
    if 'hands' in parts:
        for side in (1, -1):
            sh, el, wr, tip = arm_points(side)
            d = (tip - wr).normalized()
            k = 1 - 0.08 * fem
            tubes.append(tube([(wr - d * 0.01, 0.03 * k, 0.026 * k), (wr + d * 0.05, 0.046 * k, 0.022 * k), (wr + d * 0.1, 0.042 * k, 0.02 * k), (wr + d * 0.125, 0.03 * k, 0.016 * k)], seg=14, sub=3, cap0=0.3, cap1=0.9))
            tb = wr + d * 0.03 + Vector((0, -0.026, 0))
            tubes.append(tube([(tb, 0.013 * k, 0.013 * k), (tb + d * 0.03 + Vector((0.008 * side, -0.016, 0)), 0.012 * k, 0.012 * k), (tb + d * 0.055 + Vector((0.01 * side, -0.02, 0)), 0.011 * k, 0.011 * k)], seg=10, sub=3, cap0=0.5, cap1=0.9))
    if 'legs' in parts:
        for side in (1, -1):
            hip, knee, ankle, ball, toe = leg_points(side)
            top = hip + Vector((-0.022 * side, 0, 0.0))
            ctrl = [(top, *r(0.08 + 0.01 * fem, 0.088 + 0.008 * fem)), (hip + Vector((-0.012 * side, 0, -0.04)), *r(0.088 + 0.01 * fem, 0.094 + 0.008 * fem)), ((hip + knee) / 2 + Vector((0, -0.006, 0)), *r(0.08 + 0.006 * fem, 0.083)), (knee, *r(0.06, 0.062))]
            if leg_to == 'knee':
                ctrl[-1] = (hip * 0.3 + knee * 0.7, *r(0.068, 0.07))
                tubes.append(tube(ctrl, seg=18, sub=4, cap0=0.3, cap1=0.12))
                continue
            ctrl += [(knee + (ankle - knee) * 0.33 + Vector((0, 0.01, 0)), *r(0.06 - 0.004 * fem, 0.064 - 0.004 * fem)), (ankle + Vector((0, 0, 0.03)), *r(0.04 - 0.003 * fem, 0.042 - 0.003 * fem))]
            tubes.append(tube(ctrl, seg=18, sub=4, cap0=0.3, cap1=0.3 if pad else 0.6))
    verts, faces = [], []
    for vs, fs in tubes:
        o = len(verts)
        verts += vs
        faces += [tuple(i + o for i in f) for f in fs]
    return verts, faces


BUILD_KEYS = {'feminine': {'fem': 1.0}, 'sturdy': {'sturdy': 1.0}, 'slim': {'slim': 1.0}}


def body_variant(name, material, keys=None, **kw):
    vs, fs = body_parts(**kw)
    ob = mesh_object(name, vs, fs, material)
    ob.shape_key_add(name='Basis', from_mix=False)
    for key, args in BUILD_KEYS.items():
        kv, _ = body_parts(**{**kw, **args})
        sk = ob.shape_key_add(name=key, from_mix=False)
        sk.value = 0.0
        for i, v in enumerate(kv):
            sk.data[i].co = v
    return ob


# ---------------------------------------------------------------- body types
# `--bodies` adds Body_b0..Body_b9 to the model: candidate body types for
# the playground's "All body types" view. Each is the body as one fused,
# smooth surface (tubes unioned by a voxel remesh) instead of tubes that
# poke through each other, with simple sportswear on it so the shape
# reads. Lengths (legs) are bone sizes at runtime (src/characters).

BODY_BASE = dict(sh=1.0, chest=1.0, bust=0.0, pecs=0.0, waist=1.0, hips=1.0, butt=0.0, belly=0.0, thigh=1.0, calf=1.0, arm=1.0, fore=1.0, neck=1.0, delt=0.0, hand=1.0)
def body_id(label):
    return label.lower().replace(' ', '-')


BODY_TYPES = {
    'female': [
        ('Petite', dict(sh=0.92, chest=0.94, bust=0.6, waist=0.95, hips=0.98, thigh=0.95, calf=0.95, arm=0.9, fore=0.9, neck=0.95, hand=0.9)),
        ('Slim model', dict(sh=0.95, chest=0.92, bust=0.5, waist=0.86, hips=0.95, thigh=0.88, calf=0.9, arm=0.85, fore=0.85, neck=0.92)),
        ('Hourglass', dict(bust=1.4, waist=0.82, hips=1.12, butt=0.6, thigh=1.05)),
        ('Athletic', dict(sh=1.06, chest=1.02, bust=0.7, waist=0.92, hips=1.0, butt=0.5, thigh=1.08, calf=1.06, arm=1.05, delt=0.5)),
        ('Curvy', dict(bust=1.6, waist=0.95, hips=1.2, butt=0.9, thigh=1.18, calf=1.08, arm=1.08, belly=0.2)),
        ('Tall elegant', dict(sh=0.96, bust=0.9, waist=0.85, hips=1.02, thigh=0.95, calf=0.92, arm=0.88, fore=0.88, neck=0.92)),
        ('Soft round', dict(sh=0.98, chest=1.08, bust=1.2, waist=1.12, hips=1.12, belly=0.7, butt=0.5, thigh=1.16, calf=1.1, arm=1.15, fore=1.1, neck=1.08)),
        ('Chibi doll', dict(sh=0.94, chest=1.04, bust=0.3, waist=1.05, hips=1.0, belly=0.3, thigh=1.05, calf=1.05, arm=1.0, fore=1.0, hand=0.95)),
    ],
    'male': [
        ('Lean', dict(sh=0.95, chest=0.92, waist=0.92, hips=0.95, thigh=0.9, calf=0.92, arm=0.88, fore=0.9, neck=0.92)),
        ('Athletic V', dict(sh=1.12, chest=1.05, pecs=0.6, waist=0.88, hips=0.95, thigh=1.05, calf=1.04, arm=1.08, fore=1.05, delt=0.6)),
        ('Muscular hero', dict(sh=1.22, chest=1.15, pecs=1.2, waist=0.95, hips=1.0, butt=0.3, thigh=1.18, calf=1.15, arm=1.3, fore=1.2, neck=1.2, delt=1.0)),
        ('Stocky', dict(sh=1.1, chest=1.12, waist=1.1, hips=1.08, belly=0.3, thigh=1.15, calf=1.12, arm=1.15, fore=1.12, neck=1.15)),
        ('Tall slim', dict(sh=0.98, chest=0.94, waist=0.9, hips=0.94, thigh=0.9, calf=0.9, arm=0.9, fore=0.9)),
        ('Dad bod', dict(sh=1.02, chest=1.08, pecs=0.2, waist=1.18, hips=1.08, belly=1.0, thigh=1.08, calf=1.02, arm=1.05, fore=1.02, neck=1.1)),
        ('Heavyweight', dict(sh=1.2, chest=1.22, pecs=0.6, waist=1.28, hips=1.18, belly=1.2, butt=0.4, thigh=1.3, calf=1.22, arm=1.35, fore=1.25, neck=1.3, delt=0.6, hand=1.1)),
        ('Chibi buddy', dict(sh=1.0, chest=1.08, waist=1.08, hips=1.04, belly=0.4, thigh=1.08, calf=1.08, arm=1.05, fore=1.05)),
    ],
}


def body_type_tubes(fem, q):
    """Tubes for one body type (q = BODY_BASE overrides), hands excluded."""
    tubes = []
    torso = [
        (0.835, 0.135 * q['hips'] + 0.03 * fem, 0.1 + 0.012 * q['butt'], 0.004 * q['butt']),
        (0.9, 0.143 * q['hips'] + 0.034 * fem, 0.106 + 0.02 * q['butt'], 0.012 * q['butt']),
        (1.0, 0.134 * q['waist'] - 0.024 * fem, 0.09 * q['waist'] + 0.035 * q['belly'], -0.025 * q['belly']),
        (1.08, 0.148 * q['chest'] * q['waist'] ** 0.4 - 0.026 * fem, 0.096 * q['chest'] + 0.02 * q['belly'], -0.012 * q['belly']),
        (1.17, 0.165 * q['sh'] * q['chest'] ** 0.5 - 0.042 * fem, 0.104 * q['chest'], -0.004),
        (1.235, 0.162 * q['sh'] - 0.05 * fem, 0.09 * q['chest'], 0.004),
        (1.29, 0.11 * q['sh'] - 0.012 * fem, 0.074, 0.008),
    ]
    tv, tf = tube([((0, dy, z), rx, ry) for z, rx, ry, dy in torso], seg=32, sub=6, cap0=0.5, cap1=0.3)
    for v in tv:
        if v.y < 0.03:
            front = smoothstep(0.03, -0.06, v.y)
            if fem and q['bust']:
                dz = v.z - 1.15
                dz = dz / (0.06 if dz > 0 else 0.044)
                dx = (abs(v.x) - 0.064) / 0.058
                v.y -= q['bust'] * 0.036 * front * math.exp(-(dx * dx + dz * dz))
            if q['pecs']:
                dz = (v.z - 1.175) / 0.05
                dx = (abs(v.x) - 0.07) / 0.07
                v.y -= q['pecs'] * 0.014 * front * math.exp(-(dx * dx + dz * dz))
    tubes.append((tv, tf))
    k = q['neck']
    tubes.append(tube([((0, 0.008, 1.26), (0.062 - 0.012 * fem) * k, (0.058 - 0.008 * fem) * k), ((0, 0.01, 1.35), (0.054 - 0.012 * fem) * k, (0.052 - 0.01 * fem) * k), ((0, 0.012, 1.44), 0.048 * k, 0.048 * k)], seg=16, sub=3, cap0=0.3, cap1=0.3))
    for side in (1, -1):
        sh, el, wr, tip = arm_points(side)
        a, f = q['arm'], q['fore']
        d = 1 - 0.2 * fem
        tubes.append(tube([
            (Vector(((SHOULDER_X - 0.035) * side, 0.004, 1.245)), 0.058 * a * d, 0.056 * a * d),
            (sh, (0.056 + 0.01 * q['delt']) * a * d, (0.054 + 0.008 * q['delt']) * a * d),
            (sh + (el - sh) * 0.45, 0.054 * a * d, 0.056 * a * d),
            (el, 0.044 * a * d, 0.045 * a * d),
            (el + (wr - el) * 0.35, 0.046 * f * d, 0.042 * f * d),
            (wr, 0.031 * f * d, 0.027 * f * d),
        ], seg=18, sub=4, cap0=0.4, cap1=0.5))
        hip, knee, ankle, ball, toe = leg_points(side)
        t, c = q['thigh'], q['calf']
        tubes.append(tube([
            (hip + Vector((-0.02 * side, 0, 0.0)), (0.082 + 0.012 * fem) * t, (0.088 + 0.01 * fem) * t),
            (hip + Vector((-0.006 * side, -0.004, -0.06)), (0.086 + 0.014 * fem) * t, (0.09 + 0.008 * fem) * t),
            ((hip + knee) / 2 + Vector((0, -0.008, 0)), (0.074 + 0.006 * fem) * t, (0.078 + 0.004 * fem) * t),
            (knee + Vector((0, 0, 0.03)), 0.056 * c, 0.058 * c),
            (knee + (ankle - knee) * 0.3 + Vector((0, 0.012, 0)), (0.058 - 0.004 * fem) * c, (0.064 - 0.004 * fem) * c),
            (knee + (ankle - knee) * 0.75, (0.042 - 0.003 * fem) * c, (0.044 - 0.003 * fem) * c),
            (ankle + Vector((0, 0, 0.02)), 0.036 * c ** 0.5, 0.038 * c ** 0.5),
        ], seg=20, sub=4, cap0=0.3, cap1=0.6))
    return tubes


def body_type(name, fem, q, skin, top, bottom):
    q = {**BODY_BASE, **q}
    verts, faces = [], []
    for vs, fs in body_type_tubes(fem, q):
        o = len(verts)
        verts += vs
        faces += [tuple(i + o for i in f) for f in fs]
    ob = mesh_object(name, verts, faces, skin)
    # One surface: union the tubes, smooth the joins, thin it out.
    rm = ob.modifiers.new('remesh', 'REMESH')
    rm.mode = 'VOXEL'
    rm.voxel_size = 0.0065
    sm = ob.modifiers.new('smooth', 'SMOOTH')
    sm.factor = 0.6
    sm.iterations = 8
    dc = ob.modifiers.new('decimate', 'DECIMATE')
    dc.ratio = 0.16
    ob = bake(ob, name)
    # Hands stay separate (the remesh would melt the thumbs).
    hv, hf = body_parts(fem=fem, parts=('hands',))
    hands = mesh_object('hands', [v * 1 for v in hv], hf, skin)
    if q['hand'] != 1.0:
        for side in (1, -1):
            wr = arm_points(side)[2]
            for v in hands.data.vertices:
                if (v.co.x > 0) == (side > 0):
                    v.co = wr + (v.co - wr) * q['hand']
    # Clothes are painted on at runtime from the rest position (Person3D
    # zones), so the surface needs nothing more here.
    ob = join([ob, hands], name)
    for p in ob.data.polygons:
        p.use_smooth = True
    return ob


# ---------------------------------------------------------------- head & face


def head_shape(n):
    # Narrower jaw, a fuller back of the skull, a soft chin.
    k = 1.0
    if n.z < 0 and GENDER:
        # Anime: women get a small pointed chin (a V face); men a broader,
        # squarer jaw with a longer chin.
        lo = (-n.z) ** 1.3
        side = abs(n.x)
        if WOMAN:
            k *= 1 - 0.28 * lo * (1 - abs(n.y) * 0.35) - 0.12 * lo * side
        else:
            # Broad cheeks into square jaw corners and a flatter chin.
            k *= 1 - 0.05 * lo
            k *= 1 + 0.07 * smoothstep(0.3, 0.75, side) * smoothstep(0.1, 0.55, -n.z) * smoothstep(0.5, -0.2, n.y)
            k *= 1 - 0.05 * smoothstep(0.75, 0.98, -n.z)
    elif n.z < 0:
        k *= 1 - 0.16 * (-n.z) ** 1.4 * (1 - abs(n.y) * 0.3)
    if n.y > 0:
        k *= 1 + 0.04 * n.y * max(0, n.z + 0.3)
    return k


def make_head(skin):
    head = ellipsoid('HeadMesh', HEAD_C, HEAD_R, skin, seg=40, rings=28, shape=head_shape)
    if WOMAN:  # a tiny button nose
        nose = ellipsoid('nose', HEAD_C + Vector((0, -0.134, -0.05)), (0.0085, 0.009, 0.009), skin, 12, 8)
    elif MAN:  # a longer bridge
        nose = ellipsoid('nose', HEAD_C + Vector((0, -0.135, -0.042)), (0.011, 0.013, 0.022), skin, 12, 10, shape=lambda n: 1 - 0.3 * max(0, n.z))
    else:
        nose = ellipsoid('nose', HEAD_C + Vector((0, -0.137, -0.055)), (0.0115, 0.012, 0.012), skin, 12, 8)
    ears = [ellipsoid('ear', HEAD_C + Vector((0.137 * s, 0.006, -0.014)), (0.02, 0.024, 0.035), skin, 12, 8) for s in (1, -1)]
    # Not 'Head': that's the bone, and three.js binds skeletons by name.
    return join([head, nose] + ears, 'HeadMesh')


class Face:
    """Facial features drawn onto the head as thin strips, with shape keys."""

    def __init__(self, head):
        self.bvh = BVHTree.FromObject(head, bpy.context.evaluated_depsgraph_get())
        self.parts = []  # (material, n_verts, faces) in order
        self.basis = []
        self.keys = {}

    def on(self, x, z, lift):
        hit = self.bvh.ray_cast(Vector((x, -0.5, z)), Vector((0, 1, 0)))
        p, n = hit[0], hit[1]
        if p is None:
            return Vector((x, -0.12, z))
        return p + n * lift

    def strip(self, material, cols, fn, cx, cz, hw, lift, keys, rows=5):
        """A strip of `cols` columns. fn(shape) -> list of (x, top, bottom)
        in units of hw around (cx, cz). Each column has `rows` points from
        top to bottom, so big shapes still hug the curved face."""
        start = len(self.basis)

        def place(shape):
            out = []
            for x, t, b in fn(shape):
                for r in range(rows):
                    out.append(self.on(cx + x * hw, cz + lerp(t, b, r / (rows - 1)) * hw, lift))
            return out

        self.basis += place('basis')
        faces = []
        for i in range(cols - 1):
            for r in range(rows - 1):
                a = start + i * rows + r
                faces.append((a, a + rows, a + rows + 1, a + 1))
        self.parts.append((material, faces))
        for k in keys:
            self.keys.setdefault(k, {})
            self.keys[k][start] = place(k)

    def build(self):
        verts = self.basis
        faces, mats, mat_idx = [], [], []
        for m, fs in self.parts:
            if m not in mats:
                mats.append(m)
            faces += fs
            mat_idx += [mats.index(m)] * len(fs)
        ob = mesh_object('Face', verts, faces)
        for m in mats:
            ob.data.materials.append(m)
        for p, i in zip(ob.data.polygons, mat_idx):
            p.material_index = i
        # Flip faces toward the camera (strips are flat to the head).
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        for f in bm.faces:
            f.normal_update()
            if f.normal.y > 0:
                f.normal_flip()
        bm.to_mesh(ob.data)
        bm.free()
        ob.shape_key_add(name='Basis', from_mix=False)
        for k, parts in self.keys.items():
            sk = ob.shape_key_add(name=k, from_mix=False)
            sk.value = 0.0
            for start, pts in parts.items():
                for j, p in enumerate(pts):
                    sk.data[start + j].co = p
        return ob


COLS = 13


def xs(cols=COLS):
    return [-1 + 2 * i / (cols - 1) for i in range(cols)]


def oval(rx=1.0, ry=1.25, dx=0.0, dy=0.0):
    return [(dx + x * rx, dy + ry * math.sqrt(max(0, 1 - x * x)), dy - ry * math.sqrt(max(0, 1 - x * x))) for x in xs()]


def band(mid, thick, wx=1.0, dx=0.0):
    out = []
    for x in xs():
        m = mid(x)
        t = thick * (0.35 + 0.65 * math.sqrt(max(0, 1 - x * x)))
        out.append((dx + x * wx, m + t, m - t))
    return out


def point(dx=0.0, dy=0.0):
    return [(dx, dy, dy) for _ in xs()]


def eye_fn(side):
    look = {'lookLeft': (0.32 * 1, 0), 'lookRight': (-0.32, 0), 'lookUp': (0, 0.3), 'lookDown': (0, -0.3)}

    def fn(shape):
        if shape in look:
            dx, dy = look[shape]
            return oval(dx=dx, dy=dy)
        if shape == 'blink':
            return band(lambda x: -0.55 - 0.28 * (1 - x * x), 0.12, 1.08)
        if shape == 'happy':  # ^ ^
            return band(lambda x: -0.25 + 0.6 * (1 - x * x), 0.17, 1.05)
        if shape == 'wide':
            return oval(1.12, 1.4)
        if shape == 'halfLid':  # flat tired/annoyed top
            o = oval()
            return [(x, min(t, 0.15), b) for x, t, b in o]
        if shape == 'sadLid':  # droops toward the outside
            o = oval()
            return [(x, min(t, 0.55 - 0.6 * x * side), b) for x, t, b in o]
        return oval()

    return fn


def highlight_fn(side):
    look = {'lookLeft': (0.32, 0), 'lookRight': (-0.32, 0), 'lookUp': (0, 0.3), 'lookDown': (0, -0.3)}

    def fn(shape):
        dx, dy = look.get(shape, (0, 0))
        hx, hy = -0.32 * side + dx, 0.5 + dy
        if shape in ('blink', 'happy', 'halfLid'):
            return point(hx, -0.1)
        if shape == 'wide':
            return oval(0.26, 0.26, hx * 1.1, hy * 1.1)
        return oval(0.3, 0.3, hx, hy)

    return fn


def brow_fn(side):
    # x runs left->right in the character's view; inner = toward the nose.
    def inner(x):
        return -x * side  # +1 at the inner end

    def fn(shape):
        if shape == 'browUp':
            return band(lambda x: 0.55 + 0.25 * (1 - x * x), 0.17)
        if shape == 'browAngry':
            return band(lambda x: -0.1 - 0.45 * inner(x), 0.19)
        if shape == 'browWorried':
            return band(lambda x: 0.05 + 0.45 * inner(x) + 0.1 * (1 - x * x), 0.17)
        if shape == 'browDown':
            return band(lambda x: -0.3, 0.2)
        return band(lambda x: 0.12 * (1 - x * x), 0.17)

    return fn


def mouth_fn(shape):
    if shape == 'smile':
        return band(lambda x: -0.35 * (1 - x * x), 0.13, 1.25)
    if shape == 'laugh':  # open D
        return [(x * 1.3, 0.12 - 0.15 * (1 - x * x), 0.12 - 0.15 * (1 - x * x) - 1.25 * math.sqrt(max(0, 1 - x * x))) for x in xs()]
    if shape == 'frown':
        return band(lambda x: 0.28 * (1 - x * x) - 0.1, 0.12, 0.95)
    if shape == 'pout':
        return band(lambda x: 0.06, 0.16, 0.6)
    if shape == 'wavy':
        return band(lambda x: 0.13 * math.sin(x * math.pi * 2.0), 0.1, 1.05)
    if shape == 'mouthO':
        return oval(0.5, 0.62, 0, -0.15)
    if shape == 'aa':
        return oval(0.8, 0.7, 0, -0.25)
    if shape == 'ih':
        return oval(0.95, 0.28, 0, -0.08)
    if shape == 'ee':
        return [(x * 1.15, 0.05 - 0.05 * (1 - x * x), 0.05 - 0.35 * math.sqrt(max(0, 1 - x * x)) - 0.08) for x in xs()]
    if shape == 'oh':
        return oval(0.6, 0.6, 0, -0.18)
    if shape == 'ou':
        return oval(0.38, 0.38, 0, -0.08)
    return band(lambda x: -0.14 * (1 - x * x), 0.14)


def tongue_fn(shape):
    if shape == 'laugh':
        return [(x * 0.75, -0.9 + 0.18 * (1 - x * x), -0.9 - 0.25 * math.sqrt(max(0, 1 - x * x))) for x in xs()]
    if shape == 'aa':
        return [(x * 0.45, -0.68 + 0.08 * (1 - x * x), -0.75 - 0.13 * math.sqrt(max(0, 1 - x * x))) for x in xs()]
    return point(0, -0.2)


def blush_fn(shape):
    if shape == 'blush':
        return oval(1.0, 0.55)
    return point()


def sweat_fn(shape):
    if shape == 'sweat':  # a drop: round bottom, pointed top
        out = []
        for x in xs():
            r = math.sqrt(max(0, 1 - x * x))
            out.append((x * 0.55, -0.1 + (1 - abs(x)) ** 1.6 * 1.1 + 0.0, -0.1 - r * 0.55))
        return out
    return point(0, 0.3)


# ---- anime eyes (gendered builds): sclera, iris, pupil, two highlights and
# a lash line, all clipped to one lid shape so every expression stays tidy.


def lids(side, shape):
    """(top(x), bottom(x)) of the open eye in eye units; x = -1..1 across,
    outer(x) = +1 at the outer corner."""
    outer = lambda x: x * side
    q = lambda x: max(0.0, 1 - x * x)
    if WOMAN:
        top = lambda x: 0.98 * q(x) ** 0.42 + 0.14 * outer(x) * (1 - x * x) - 0.12
        bot = lambda x: -0.88 * q(x) ** 0.6 + 0.05 * outer(x)
    else:
        top = lambda x: 0.74 * q(x) ** 0.45 + 0.1 * outer(x) - 0.02 - 0.1 * max(0, -outer(x))
        bot = lambda x: -0.62 * q(x) ** 0.65 + 0.04 * outer(x)
    if shape == 'wide':
        t0, b0 = top, bot
        top = lambda x: t0(x) + 0.22 * (1 - x * x)
        bot = lambda x: b0(x) - 0.1 * (1 - x * x)
    elif shape == 'halfLid':
        t0 = top
        top = lambda x: min(t0(x), 0.12 + 0.05 * outer(x))
    elif shape == 'sadLid':
        t0 = top
        top = lambda x: min(t0(x), 0.6 - 0.55 * (outer(x) + 1) * 0.6 - (0.2 if MAN else 0))
    elif shape == 'blink':  # closed: a soft downward curve
        c = lambda x: -0.3 - 0.22 * (1 - x * x) + 0.05 * outer(x)
        return c, c
    elif shape == 'happy':  # ^ ^
        c = lambda x: -0.25 + 0.55 * (1 - x * x)
        return c, c
    return top, bot


EYE_LOOK = {'lookLeft': (0.3, 0), 'lookRight': (-0.3, 0), 'lookUp': (0, 0.25), 'lookDown': (0, -0.25)}


def clipped(side, rx, ry, dx=0.0, dy=0.0, wide_k=1.0):
    def fn(shape):
        top, bot = lids(side, shape)
        ldx, ldy = EYE_LOOK.get(shape, (0, 0))
        k = wide_k if shape == 'wide' else 1.0
        out = []
        for x0 in xs():
            x = dx + ldx + x0 * rx * k
            h = ry * k * math.sqrt(max(0, 1 - x0 * x0))
            cy = dy + ldy
            t, b = min(cy + h, top(x)), max(cy - h, bot(x))
            if t < b:  # outside the lids: collapse onto the lid line
                t = b = max(bot(x), min(top(x), cy))
            out.append((x, t, b))
        return out

    return fn


def lash_fn(side):
    outer = lambda x: x * side

    def fn(shape):
        top, _ = lids(side, shape)
        th = (0.16 if WOMAN else 0.13)
        if shape in ('blink', 'happy'):
            th *= 0.8
        out = []
        for x0 in xs():
            x = x0 * 1.1
            xc = max(-1, min(1, x))
            m = top(xc) - 0.6 * max(0, abs(x) - 1)
            t = th * (0.55 + 0.45 * math.sqrt(max(0, 1 - x0 * x0)))
            if WOMAN and outer(x) > 0.55 and shape not in ('blink', 'happy'):
                # A small upswept wing at the outer corner.
                w = smoothstep(0.55, 1.1, outer(x))
                m += 0.16 * w
                t += 0.07 * w
            out.append((x, m + t * 0.8, m - t * 0.4))
        return out

    return fn


def lower_lash_fn(side):
    outer = lambda x: x * side

    def fn(shape):
        _, bot = lids(side, shape)
        out = []
        for x0 in xs():
            x = 0.25 * side + x0 * 0.72  # outer part of the lower lid
            m = bot(x)
            t = 0.045 * math.sqrt(max(0, 1 - x0 * x0))
            if shape in ('blink', 'happy'):
                t = 0
            out.append((x, m + t * 0.3, m - t))
        return out

    return fn


def shine_fn(side, big=True):
    def fn(shape):
        top, bot = lids(side, shape)
        ldx, ldy = EYE_LOOK.get(shape, (0, 0))
        if big:
            hx, hy, r = -0.22 * side + ldx, 0.3 + ldy, (0.24 if WOMAN else 0.18)
        else:
            hx, hy, r = 0.2 * side + ldx, -0.35 + ldy, (0.1 if WOMAN else 0.07)
        if shape in ('blink', 'happy') or hy + r * 0.5 > top(hx):
            return point(hx, bot(hx))
        return oval(r, r, hx, hy)

    return fn


def brow_fn_g(side):
    inner = lambda x: -x * side
    arch = 0.22 if WOMAN else 0.06
    th = 0.085 if WOMAN else 0.2

    def taper(mid, thick, tilt=0.0):
        out = []
        for x in xs():
            m = mid(x)
            # Women: thin, tapering to the outer tail. Men: a solid bar.
            k = (0.55 + 0.45 * smoothstep(-1, 0.4, inner(x))) if WOMAN else (0.75 + 0.25 * math.sqrt(max(0, 1 - x * x)))
            t = thick * k
            out.append((x * 1.12, m + t, m - t))
        return out

    def fn(shape):
        if shape == 'browUp':
            return taper(lambda x: 0.6 + (arch + 0.15) * (1 - x * x), th)
        if shape == 'browAngry':
            return taper(lambda x: -0.12 - 0.5 * inner(x) + arch * 0.5 * (1 - x * x), th * 1.1)
        if shape == 'browWorried':
            return taper(lambda x: 0.08 + 0.45 * inner(x) + 0.1 * (1 - x * x), th)
        if shape == 'browDown':
            return taper(lambda x: -0.32 + arch * 0.5 * (1 - x * x), th * 1.1)
        if MAN:  # straight, slightly lower toward the nose: a steady look
            return taper(lambda x: arch * (1 - x * x) - 0.08 * inner(x), th)
        return taper(lambda x: arch * (1 - x * x) - 0.04 * inner(x), th)

    return fn


def make_face_anime(head):
    lash = mat('eye', '#20160f', 0.4)
    sclera = mat('sclera', '#fbf8f2', 0.5)
    iris = mat('iris', '#5a3a26', 0.35)
    pupil = mat('pupil', '#1a110c', 0.3)
    shine = mat('eyeShine', '#ffffff', 0.2)
    brow = mat('brow', '#3a2a22')
    mouth = mat('mouth', '#6e3434')
    tongue = mat('tongue', '#e27b7b')
    blush = mat('blush', '#ff8f9a')
    sweat = mat('sweat', '#9fd8ff', 0.1)
    f = Face(head)
    if WOMAN:
        ez, ex, hw = HEAD_C.z - 0.022, 0.057, 0.03
    else:
        ez, ex, hw = HEAD_C.z - 0.012, 0.058, 0.03
    keys = FACE_KEYS_EYE
    for side in (1, -1):
        f.strip(sclera, COLS, clipped(side, 1.0, 1.2), ex * side, ez, hw, 0.0016, keys, rows=6)
        if WOMAN:
            f.strip(iris, COLS, clipped(side, 0.6, 0.86, 0.04 * side, -0.06, 0.85), ex * side, ez, hw, 0.0026, keys, rows=6)
            f.strip(pupil, COLS, clipped(side, 0.3, 0.46, 0.04 * side, -0.02, 0.8), ex * side, ez, hw, 0.0034, keys, rows=5)
        else:
            f.strip(iris, COLS, clipped(side, 0.52, 0.72, 0.03 * side, -0.02, 0.85), ex * side, ez, hw, 0.0026, keys, rows=6)
            f.strip(pupil, COLS, clipped(side, 0.24, 0.36, 0.03 * side, -0.01, 0.8), ex * side, ez, hw, 0.0034, keys, rows=5)
        f.strip(shine, COLS, shine_fn(side, True), ex * side, ez, hw, 0.0042, keys)
        f.strip(shine, COLS, shine_fn(side, False), ex * side, ez, hw, 0.0042, keys)
        f.strip(lash, COLS, lash_fn(side), ex * side, ez, hw, 0.0048, keys, rows=3)
        if WOMAN:
            f.strip(lash, COLS, lower_lash_fn(side), ex * side, ez, hw, 0.0046, keys, rows=3)
        bz = ez + (0.044 if WOMAN else 0.038)
        f.strip(brow, COLS, brow_fn_g(side), ex * side * 1.06, bz, 0.03, 0.0025, FACE_KEYS_BROW, rows=3)
        f.strip(blush, COLS, blush_fn, 0.084 * side, ez - 0.045, 0.024, 0.0012, ['blush'])
    mz, mhw = (HEAD_C.z - 0.098, 0.019) if WOMAN else (HEAD_C.z - 0.1, 0.026)
    f.strip(mouth, COLS, mouth_fn if WOMAN else man_mouth_fn, 0, mz, mhw, 0.0015, FACE_KEYS_MOUTH)
    f.strip(tongue, COLS, tongue_fn, 0, mz, mhw, 0.0028, ['laugh', 'aa'])
    f.strip(sweat, COLS, sweat_fn, 0.11, HEAD_C.z + 0.06, 0.017, 0.006, ['sweat'])
    return f.build()


def man_mouth_fn(shape):
    # Thinner, straighter lines than the women's mouth; open shapes as usual.
    if shape == 'smile':
        return band(lambda x: -0.24 * (1 - x * x) + 0.04, 0.09, 1.1)
    if shape == 'basis':
        return band(lambda x: -0.04 * (1 - x * x), 0.075, 0.9)
    if shape in ('frown', 'pout', 'wavy'):
        return [(x, (t + b) / 2 + (t - b) * 0.35, (t + b) / 2 - (t - b) * 0.35) for x, t, b in mouth_fn(shape)]
    return mouth_fn(shape)


FACE_KEYS_EYE = ['blink', 'happy', 'wide', 'halfLid', 'sadLid', 'lookLeft', 'lookRight', 'lookUp', 'lookDown']
FACE_KEYS_BROW = ['browUp', 'browAngry', 'browWorried', 'browDown']
FACE_KEYS_MOUTH = ['smile', 'laugh', 'frown', 'pout', 'wavy', 'mouthO', 'aa', 'ih', 'ee', 'oh', 'ou']


def make_face(head):
    ink = mat('eye', '#2b211d', 0.35)
    shine = mat('eyeShine', '#ffffff', 0.2)
    brow = mat('brow', '#3a2a22')
    mouth = mat('mouth', '#6e3434')
    tongue = mat('tongue', '#e27b7b')
    blush = mat('blush', '#ff8f9a')
    sweat = mat('sweat', '#9fd8ff', 0.1)
    f = Face(head)
    ez, ex = HEAD_C.z - 0.014, 0.055
    for side in (1, -1):
        f.strip(ink, COLS, eye_fn(side), ex * side, ez, 0.023, 0.0015, FACE_KEYS_EYE)
        f.strip(shine, COLS, highlight_fn(side), ex * side, ez, 0.023, 0.0030, FACE_KEYS_EYE)
        f.strip(brow, COLS, brow_fn(side), ex * side * 1.08, ez + 0.046, 0.028, 0.0025, FACE_KEYS_BROW)
        f.strip(blush, COLS, blush_fn, 0.086 * side, ez - 0.04, 0.024, 0.0012, ['blush'])
    f.strip(mouth, COLS, mouth_fn, 0, HEAD_C.z - 0.094, 0.024, 0.0015, FACE_KEYS_MOUTH)
    f.strip(tongue, COLS, tongue_fn, 0, HEAD_C.z - 0.094, 0.024, 0.0028, ['laugh', 'aa'])
    f.strip(sweat, COLS, sweat_fn, 0.11, HEAD_C.z + 0.06, 0.017, 0.006, ['sweat'])
    return f.build()


# ---------------------------------------------------------------- hair

HEAD_BVH = None


def head_radius(n):
    hit = HEAD_BVH.ray_cast(HEAD_C + n * 0.5, -n)
    # The skull without the ears, so hair doesn't bulge over them.
    skull = head_shape(n) / math.sqrt((n.x / HEAD_R.x) ** 2 + (n.y / HEAD_R.y) ** 2 + (n.z / HEAD_R.z) ** 2)
    return min((hit[0] - HEAD_C).length, skull * 1.02) if hit[0] else skull


def hair_shell(name, material, hairline, thick, seg=64, rings=44, extra=None):
    """A shell over the skull: where hairline(n) says there's hair it sits
    `thick` out from the head, elsewhere it tucks just inside the head."""

    def shape(n):
        f, u = -n.y, n.z
        h = hairline(n)
        m = smoothstep(h - 0.05, h + 0.05, u)
        r = head_radius(n)
        t = thick(n) if callable(thick) else thick
        k = (r + lerp(-0.02, t, m)) / 1.0
        if extra:
            k += extra(n) * m
        return k

    verts, faces = [], []
    for r in range(rings + 1):
        th = math.pi * r / rings
        for s in range(seg):
            ph = 2 * math.pi * s / seg
            n = Vector((math.sin(th) * math.cos(ph), math.sin(th) * math.sin(ph), math.cos(th)))
            verts.append(HEAD_C + n * shape(n))
    for r in range(rings):
        for s in range(seg):
            a = r * seg + s
            b = r * seg + (s + 1) % seg
            faces.append((a, b, b + seg, a + seg))
    ob = mesh_object(name, verts, faces, material)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    return ob


def fringe_line(n, base, scallop=0.05, count=5.0, part=0.0):
    """Hairline height (n.z) on the forehead with soft scallops."""
    ang = math.atan2(n.x, -n.y)
    return base + scallop * abs(math.sin(ang * count)) + part * n.x


def hairline_mix(n, front, back, a=0.25, b=0.7):
    return lerp(back, front, smoothstep(a, b, -n.y))


def make_hair(styles=None):
    hair = mat('hair', '#2a211c', 0.6)
    out = {}

    def short(n):
        # A men's cut: fringe off the brow, sides above the ears, short back.
        return hairline_mix(n, fringe_line(n, 0.44, 0.05, 6), lerp(-0.34, 0.16, smoothstep(-0.25, 0.2, -n.y)))

    out['short'] = hair_shell('Hair_short', hair, short, lambda n: 0.01 + 0.02 * max(0, n.z))
    out['buzz'] = hair_shell('Hair_buzz', hair, lambda n: hairline_mix(n, 0.5, lerp(-0.4, 0.1, smoothstep(-0.2, 0.3, -n.y))), 0.005)

    def spiky_t(n):
        ang = math.atan2(n.x, -n.y)
        el = math.asin(max(-1, min(1, n.z)))
        sp = abs(math.sin(ang * 4.5) * math.sin(el * 7 + 0.6))
        return 0.018 + 0.05 * sp**3 * max(0, n.z + 0.2)

    out['spiky'] = hair_shell('Hair_spiky', hair, short, spiky_t)

    def side(n):
        return hairline_mix(n, 0.38 + 0.24 * n.x / 0.8 + 0.04 * abs(math.sin(math.atan2(n.x, -n.y) * 3)), lerp(-0.34, 0.16, smoothstep(-0.25, 0.2, -n.y)))

    out['side'] = hair_shell('Hair_side', hair, side, lambda n: 0.012 + 0.022 * max(0, n.z) + 0.012 * max(0, -n.x) * max(0, n.z))

    def bob(n):
        return hairline_mix(n, fringe_line(n, 0.31, 0.05, 7), -0.78, 0.5, 0.62)

    def bob_t(n):
        return 0.018 + 0.03 * smoothstep(0.1, -0.7, n.z)

    out['bob'] = hair_shell('Hair_bob', hair, bob, bob_t)

    # Long hair: the bob plus a curtain down the back.
    long_top = hair_shell('Hair_long', hair, lambda n: hairline_mix(n, fringe_line(n, 0.33, 0.05, 6, -0.12), -0.8, 0.5, 0.62), 0.018)
    curtain = ellipsoid('curtain', (0, 0.1, 1.3), (0.165, 0.06, 0.23), hair, 28, 18, shape=lambda n: 1 + 0.25 * max(0, n.z))
    locks = [ellipsoid('lock', (0.122 * s, -0.035, 1.38), (0.034, 0.044, 0.125), hair, 16, 12) for s in (1, -1)]
    out['long'] = join([long_top, curtain] + locks, 'Hair_long')

    swept = lambda n: hairline_mix(n, 0.42 + 0.03 * abs(math.sin(math.atan2(n.x, -n.y) * 9)), lerp(-0.5, -0.1, smoothstep(-0.2, 0.3, -n.y)))
    pt = hair_shell('Hair_ponytail', hair, swept, 0.014)
    tie = ellipsoid('tie', (0, 0.156, 1.57), (0.026, 0.02, 0.026), hair, 12, 8)
    tail = ellipsoid('tail', (0, 0.185, 1.43), (0.045, 0.045, 0.13), hair, 20, 14, shape=lambda n: 1 - 0.35 * max(0, -n.z))
    out['ponytail'] = join([pt, tie, tail], 'Hair_ponytail')

    bn = hair_shell('Hair_bun', hair, swept, 0.014)
    ball = ellipsoid('bun', (0, 0.075, 1.695), (0.062, 0.058, 0.056), hair, 20, 14)
    out['bun'] = join([bn, ball], 'Hair_bun')
    return out


# ---------------------------------------------------------------- clothes & extras


# Skirt and dress: fitted to the body from the waist over the hips (so
# it follows the feminine/sturdy/slim keys), then draping down and
# flaring out from the widest point of the hips.
def skirt_rings(z0, z1, flare, fem=0.0, sturdy=0.0, slim=0.0, rings=14, seg=40, pad=0.01, outline=None):
    """Per ring, per angle: the body's outline there (its support in that
    direction, so thighs never poke through), kept from shrinking below
    the hips (cloth hangs), plus a flare that grows toward the hem."""
    # Outline of a top (tee padding), so the skirt sits over it: tucked in.
    # (Or a body type's own outline, already padded.)
    vs = outline if outline is not None else body_parts(fem, sturdy, slim, parts=('torso', 'legs', 'pelvis'), pad=0.008)[0]
    dirs = [(math.cos(2 * math.pi * i / seg), math.sin(2 * math.pi * i / seg)) for i in range(seg)]
    out_r = []
    prev = [0.0] * seg
    widest, hip_z = 0.0, None
    for r in range(rings + 1):
        z = lerp(z0, z1, (r / rings) ** 1.15)
        band = [v for v in vs if abs(v[2] - z) < 0.014]
        sup = [max((v[0] * dx + v[1] * dy for v in band), default=0.0) for dx, dy in dirs]
        if sup[0] >= widest:
            widest, hip_z = sup[0], z
        # Below the widest point of the hips the cloth only hangs down.
        cur = [max(a, b) for a, b in zip(sup, prev)] if hip_z is not None and z < hip_z else sup
        prev = cur
        drop = 0.0 if hip_z is None else max(0.0, hip_z - z)
        k = flare * smoothstep(0.0, 1.0, drop / max(0.01, hip_z - z1)) if hip_z is not None else 0.0
        out_r.append((z, [c + pad + k for c in cur]))
    return out_r, dirs

def skirt(name, material, z0, z1, flare, seg=40, thick=0.008, outline=None):
    def geo(**kw):
        rs, dirs = skirt_rings(z0, z1, flare, seg=seg, outline=outline, **kw)
        verts = []
        for layer in (0, 1):
            for z, rad in rs:
                for (dx, dy), rr in zip(dirs, rad):
                    verts.append((dx * (rr - thick * layer), dy * (rr - thick * layer), z))
        return verts

    n = 0
    faces = []
    rings = len(skirt_rings(z0, z1, flare, seg=seg, outline=outline)[0])
    lay = rings * seg
    for r in range(rings - 1):
        for i in range(seg):
            a, b = r * seg + i, r * seg + (i + 1) % seg
            faces.append((a, b, b + seg, a + seg))
            faces.append((lay + a + seg, lay + b + seg, lay + b, lay + a))
    for r in (0, rings - 1):
        for i in range(seg):
            a, b = r * seg + i, r * seg + (i + 1) % seg
            faces.append((a, lay + a, lay + b, b) if r else (b, lay + b, lay + a, a))
    ob = mesh_object(name, geo(), faces, material)
    if outline is None:
        ob.shape_key_add(name='Basis', from_mix=False)
        for key, args in BUILD_KEYS.items():
            sk = ob.shape_key_add(name=key, from_mix=False)
            sk.value = 0.0
            for i, v in enumerate(geo(**args)):
                sk.data[i].co = v
    for p in ob.data.polygons:
        p.use_smooth = True
    ob.data.update()
    return ob


def skirt_weights(co):
    side = 'Left' if co.x > 0 else 'Right'
    k = smoothstep(0.95, 0.62, co.z) * min(1, abs(co.x) / 0.08)
    return {'Hips': 1 - k * 0.7, side + 'UpLeg': k * 0.7}


def make_clothes(rig):
    """Garments are the body graph cut and padded out, so they follow the
    same bones and shape keys."""
    top = mat('top', '#e5484d', 0.85)
    bottom = mat('bottom', '#2b3445', 0.85)
    accent = mat('accent', '#f0b429', 0.7)
    trim = mat('trim', '#f4f1e8', 0.8)
    shoes = mat('shoes', '#ece8df', 0.6)
    out = {}
    kw_top = dict(parts=('torso', 'arms'), hem=0.86, top_to='collar')
    out['Top_tee'] = body_variant('Top_tee', top, pad=0.008, arm_to='sleeve', **kw_top)
    out['Top_long'] = body_variant('Top_long', top, pad=0.008, arm_to='cuff', **kw_top)
    out['Top_jacket'] = body_variant('Top_jacket', top, pad=0.016, arm_to='cuff', parts=('torso', 'arms'), hem=0.8, top_to='collar')
    out['Pants'] = body_variant('Pants', bottom, pad=0.006, parts=('legs', 'pelvis'))
    out['Shorts'] = body_variant('Shorts', bottom, pad=0.006, parts=('legs', 'pelvis'), leg_to='knee')

    out['Skirt'] = skirt('Skirt', bottom, 1.0, 0.6, 0.06)
    out['Dress_skirt'] = skirt('Dress_skirt', top, 0.95, 0.52, 0.075)

    # Hood (on the upper back), collar, shirt placket, hoodie strings.
    out['Hood'] = ellipsoid('Hood', (0, 0.1, 1.29), (0.13, 0.065, 0.065), top, 24, 14, shape=lambda n: 1 + 0.2 * max(0, n.z))
    out['Collar'] = join(
        [rounded_box('c', (0.048 * s, -0.062, 1.305), (0.075, 0.02, 0.035), trim, 0.35) for s in (1, -1)],
        'Collar',
    )
    for ob, s in zip([], []):
        pass
    out['Lapels'] = join([rounded_box('l', (0.065 * s, -0.118, 1.18), (0.035, 0.012, 0.13), accent, 0.3) for s in (1, -1)], 'Lapels')
    out['Strings'] = join([rounded_box('s', (0.03 * s, -0.12, 1.22), (0.006, 0.006, 0.07), trim, 0.45) for s in (1, -1)], 'Strings')

    # Shoes.
    sh = []
    for side in (1, -1):
        hip, knee, ankle, ball, toe = leg_points(side)
        sh.append(rounded_box('shoe', (ankle.x, -0.04, 0.048), (0.1, 0.25, 0.096), shoes, 0.4))
    out['Shoes'] = join(sh, 'Shoes')
    return out


def make_extras():
    accent = mat('accent', '#f0b429', 0.7)
    frame = mat('frame', '#2a2320', 0.4)
    out = {}
    # Glasses: round or square rims floating just off the face.
    for kind in ('round', 'square'):
        parts = []
        for side in (1, -1):
            c = Vector((0.055 * side, -0.152, HEAD_C.z - 0.012))
            bm = bmesh.new()
            seg = 24
            ring = []
            for i in range(seg):
                a = 2 * math.pi * i / seg
                if kind == 'round':
                    x, z = math.cos(a) * 0.033, math.sin(a) * 0.03
                else:
                    x = max(-1, min(1, math.cos(a) * 1.5)) * 0.036
                    z = max(-1, min(1, math.sin(a) * 1.5)) * 0.027
                ring.append(c + Vector((x, 0.0 - 0.012 * (x * side * 20) ** 2 * 0.0, z)))
            me = bpy.data.meshes.new('rim')
            me.from_pydata([tuple(p) for p in ring], [(i, (i + 1) % seg) for i in range(seg)], [])
            ob = bpy.data.objects.new('rim', me)
            bpy.context.scene.collection.objects.link(ob)
            me.materials.append(frame)
            ob.modifiers.new('skin', 'SKIN')
            for d in me.skin_vertices[0].data:
                d.radius = (0.0035, 0.0035)
            sub = ob.modifiers.new('sub', 'SUBSURF')
            sub.levels = 0
            parts.append(bake(ob, 'rim'))
            # Temple arm back to the ear.
            parts.append(rounded_box('temple', (0.097 * side, -0.075, HEAD_C.z - 0.002), (0.006, 0.15, 0.006), frame, 0.4, 1))
        parts.append(rounded_box('bridge', (0, -0.155, HEAD_C.z - 0.002), (0.03, 0.006, 0.006), frame, 0.4, 1))
        out['Glasses_' + kind] = join(parts, 'Glasses_' + kind)

    # Cap: dome + brim. Beanie: dome + folded band.
    cap = ellipsoid('cap', HEAD_C + Vector((0, 0.005, 0.03)), (0.172, 0.178, 0.17), accent, 32, 20, shape=lambda n: 1 if n.z > -0.05 else 0.0001)
    brim = ellipsoid('brim', HEAD_C + Vector((0, -0.19, 0.045)), (0.11, 0.09, 0.009), accent, 24, 8)
    out['Hat_cap'] = join([cap, brim], 'Hat_cap')
    bean = ellipsoid('bean', HEAD_C + Vector((0, 0.008, 0.04)), (0.172, 0.178, 0.18), accent, 32, 20, shape=lambda n: 1 if n.z > -0.15 else 0.0001)
    band = ellipsoid('band', HEAD_C + Vector((0, 0.008, 0.005)), (0.18, 0.186, 0.045), accent, 32, 8)
    pom = ellipsoid('pom', HEAD_C + Vector((0, 0.01, 0.225)), (0.032, 0.032, 0.03), accent, 12, 8)
    out['Hat_beanie'] = join([bean, band, pom], 'Hat_beanie')

    out['Backpack'] = backpack('Backpack')
    return out


def backpack(name, back=0.12, front=-0.113, top=1.275, over=True):
    """A backpack against a back at y=back, front straps over a chest at
    y=front (above the bust), over shoulders whose top is at z=top."""
    bag = mat('bag', '#f0b429', 0.75)
    return join(
        [
            rounded_box('pack', (0, back + 0.06, 1.12), (0.24, 0.12, 0.3), bag, 0.3),
            rounded_box('pocket', (0, back + 0.125, 1.06), (0.16, 0.04, 0.12), bag, 0.35),
        ]
        # Front straps stop above the bust and the clothes' folds, so they
        # never sink into a top.
        + [rounded_box('strap', (0.075 * s, front - 0.007, 1.235), (0.032, 0.014, 0.1), bag, 0.3) for s in (1, -1)]
        + ([rounded_box('strapTop', (0.075 * s, (front + back) / 2, top + 0.007), (0.034, back - front + 0.02, 0.014), bag, 0.3) for s in (1, -1)] if over else []),
        name,
    )


def backpack_for(name, body):
    """A backpack fitted to a body type's own surface."""
    vs = [v.co for v in body.data.vertices]
    back = max((v.y for v in vs if abs(v.x) < 0.11 and 1.0 < v.z < 1.25), default=0.12)
    front = min((v.y for v in vs if abs(abs(v.x) - 0.075) < 0.02 and 1.185 < v.z < 1.285), default=-0.113)
    # Shoulder top just outside the neck (the neck itself rises higher).
    back, front = back + 0.004, front - 0.002
    pack = backpack(name, back, front, 1.27, over=False)
    # Shoulder straps that follow this body's shoulder, front strap top to
    # the pack: a flat band laid on the surface.
    bag = pack.data.materials[0]
    bands = []
    for s in (1, -1):
        x = 0.075 * s
        near = [v for v in vs if abs(v.x - x) < 0.014 and v.z > 1.15]
        pts = []
        for i in range(9):
            y = lerp(front + 0.006, back - 0.006, i / 8)
            col = [v.z for v in near if abs(v.y - y) < 0.012 and v.z < 1.36]
            if col:
                pts.append(Vector((x, y, max(col) + 0.004)))
        pts = [Vector((x, front - 0.007, 1.272))] + pts + [Vector((x, back + 0.012, 1.2))]
        verts, faces = [], []
        for i, p in enumerate(pts):
            a = pts[max(0, i - 1)]
            b = pts[min(len(pts) - 1, i + 1)]
            t = (b - a).normalized()
            n = Vector((1, 0, 0)).cross(t).normalized()
            if n.z < 0:
                n = -n
            for dx, dn in ((-0.016, 0), (0.016, 0), (0.016, 0.007), (-0.016, 0.007)):
                verts.append(p + Vector((dx, 0, 0)) + n * dn)
        for i in range(len(pts) - 1):
            o, q = i * 4, i * 4 + 4
            for k in range(4):
                faces.append((o + k, o + (k + 1) % 4, q + (k + 1) % 4, q + k))
        faces.append((3, 2, 1, 0))
        last = (len(pts) - 1) * 4
        faces.append((last, last + 1, last + 2, last + 3))
        bands.append(mesh_object('band', verts, faces, bag))
    return join([pack] + bands, name)


# ---------------------------------------------------------------- animation


def rest_rot(rig, bone):
    return rig.data.bones[bone].matrix_local.to_quaternion()


def world_q(axis, deg):
    return Quaternion(Vector(axis), math.radians(deg))


def set_pose(rig, pose, frame):
    """pose: {bone: [(axis, degrees), ...]} with axes in the rest frame.
    Positive X bends forward (spine, head, knees backward for legs: use
    negative to swing a leg forward). Arms hang by +Y (left) / -Y (right)."""
    for pb in rig.pose.bones:
        q = Quaternion()
        local = Quaternion()
        for axis, deg in pose.get(pb.name, []):
            if axis == HINGE:
                # About the bone's own X: a hinge (elbows, wrists), + forward.
                local = Quaternion((1, 0, 0), math.radians(deg)) @ local
            else:
                q = world_q(axis, deg) @ q
        R = rest_rot(rig, pb.name)
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = R.inverted() @ q @ R @ local
        pb.keyframe_insert('rotation_quaternion', frame=frame)
    hips = rig.pose.bones['Hips']
    hips.location = pose.get('_hips', (0, 0, 0))
    hips.keyframe_insert('location', frame=frame)


X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)
HINGE = 'hinge'
ARM_DOWN = 34  # from the A pose to arms by the sides


def base_pose(t=0.0, breathe=1.0):
    b = math.sin(t * 2 * math.pi) * breathe
    return {
        'Spine1': [(X, -1.2 * b)],
        'Spine2': [(X, -1.0 * b)],
        'LeftShoulder': [(Y, 0.8 * b)],
        'RightShoulder': [(Y, -0.8 * b)],
        'LeftArm': [(Y, ARM_DOWN + 1.5 * b), (X, -4)],
        'RightArm': [(Y, -ARM_DOWN - 1.5 * b), (X, -4)],
        'LeftForeArm': [(HINGE, 12)],
        'RightForeArm': [(HINGE, 12)],
        'LeftHand': [(Z, 0)],
        'Head': [(X, 0.8 * b)],
    }


def add(pose, bone, *rots):
    pose.setdefault(bone, [])
    pose[bone] = pose[bone] + list(rots)
    return pose


def clip(rig, name, seconds, fn, loop=True):
    action = bpy.data.actions.new(name)
    rig.animation_data_create()
    rig.animation_data.action = action
    n = int(round(seconds * FPS))
    step = 2
    frames = list(range(0, n + 1, step))
    if frames[-1] != n:
        frames.append(n)
    for f in frames:
        t = f / n
        set_pose(rig, fn(t if not (loop and f == n) else 0.0 if False else t), f + 1)
    action.use_fake_user = True
    # Keep it on an NLA track so the exporter writes every clip.
    track = rig.animation_data.nla_tracks.new()
    track.name = name
    track.strips.new(name, 1, action)
    rig.animation_data.action = None
    return action


def ease(t):
    return t * t * (3 - 2 * t)


def bump(t, a, b, c, d):
    """0 before a, ramps to 1 by b, holds to c, back to 0 by d."""
    if t <= a or t >= d:
        return 0.0
    if t < b:
        return ease((t - a) / (b - a))
    if t <= c:
        return 1.0
    return 1 - ease((t - c) / (d - c))


def make_clips(rig):
    s = lambda t, k=1, ph=0.0: math.sin((t * k + ph) * 2 * math.pi)

    def idle(t):
        p = base_pose(t * 1)
        sway = s(t, 1, 0.25)
        add(p, 'Hips', (Y, 1.2 * sway))
        add(p, 'Spine', (Y, -0.8 * sway))
        add(p, 'LeftUpLeg', (Y, -1.2 * sway))
        add(p, 'RightUpLeg', (Y, -1.2 * sway))
        add(p, 'Head', (Z, 2 * s(t, 1, 0.1)))
        return p

    clip(rig, 'Idle', 4.0, idle)

    def walk(t):
        p = base_pose(t * 2, 0.4)
        ph = s(t)  # +1: left leg forward
        for S, sg in (('Left', 1), ('Right', -1)):
            swing = ph * sg
            add(p, S + 'UpLeg', (X, -24 * swing - 4))
            # Knee bends most while the leg swings through.
            k = max(0, math.sin((t + (0.0 if sg > 0 else 0.5)) * 2 * math.pi + math.pi * 0.85))
            add(p, S + 'Leg', (X, 8 + 42 * k))
            add(p, S + 'Foot', (X, -8 * swing))
            # Arms swing against the legs.
            arm = p[S + 'Arm']
            p[S + 'Arm'] = [(Y, (ARM_DOWN - 6) * sg), (X, 22 * swing - 2)]
            p[S + 'ForeArm'] = [(HINGE, 18 + 10 * max(0, -swing))]
        add(p, 'Hips', (Z, -6 * ph))
        add(p, 'Spine1', (Z, 5 * ph), (X, 3))
        add(p, 'Head', (Z, 1.5 * ph))
        p['_hips'] = (0, 0, 0.018 * abs(math.cos(t * 2 * math.pi * 2)) - 0.01)
        return p

    clip(rig, 'Walk', 1.0, walk)

    def talk(t):
        p = idle(t)
        g1 = bump(t, 0.05, 0.2, 0.42, 0.6)
        g2 = bump(t, 0.55, 0.68, 0.85, 0.98)
        add(p, 'RightArm', (X, -18 * g1 - 10 * g2), (Y, 14 * g1))
        add(p, 'RightForeArm', (HINGE, 55 * g1 + 30 * g2), (Z, 10 * g1))
        add(p, 'RightHand', (Z, -30 * g1))
        add(p, 'LeftArm', (X, -16 * g2), (Y, -10 * g2))
        add(p, 'LeftForeArm', (HINGE, 45 * g2), (Z, -10 * g2))
        add(p, 'Head', (Z, 5 * s(t, 1)), (X, 3 * s(t, 3)))
        return p

    clip(rig, 'Talk', 3.0, talk)

    def nod(t):
        p = idle(0)
        k = bump(t, 0.0, 0.18, 0.22, 0.42) + bump(t, 0.45, 0.6, 0.64, 0.85)
        add(p, 'Head', (X, 16 * k))
        add(p, 'Neck', (X, 6 * k))
        return p

    clip(rig, 'Nod', 1.2, nod, loop=False)

    def bow(t):  # お辞儀: a polite 30° bow, hands at the sides
        p = idle(0)
        k = bump(t, 0.08, 0.38, 0.62, 0.92)
        add(p, 'Hips', (X, 22 * k))
        add(p, 'Spine', (X, 6 * k))
        add(p, 'Spine1', (X, 4 * k))
        add(p, 'Head', (X, 6 * k))
        add(p, 'LeftUpLeg', (X, -22 * k))
        add(p, 'RightUpLeg', (X, -22 * k))
        p['LeftForeArm'] = [(HINGE, 6)]
        p['RightForeArm'] = [(HINGE, 6)]
        p['_hips'] = (0, 0.04 * k, 0)
        return p

    clip(rig, 'Bow', 2.4, bow, loop=False)

    def wave(t):
        p = idle(t * 0.5)
        k = bump(t, 0.0, 0.18, 0.82, 1.0)
        w = s(t, 4) * k
        # Upper arm up and out, forearm up, waving from the elbow.
        p['RightArm'] = [(Y, lerp(-ARM_DOWN, 72, k)), (X, -12 * k)]
        p['RightForeArm'] = [(Y, (52 + 20 * w) * k)]
        p['RightHand'] = [(Y, 10 * w)]
        add(p, 'Head', (Z, 6 * k))
        return p

    clip(rig, 'Wave', 2.0, wave, loop=False)

    def laugh(t):
        p = idle(0)
        k = bump(t, 0.0, 0.15, 0.85, 1.0)
        shake = s(t, 9) * k
        add(p, 'Spine1', (X, -7 * k + 2.0 * shake))
        add(p, 'Spine2', (X, -4 * k + 1.5 * shake))
        add(p, 'Head', (X, -10 * k), (Z, 4 * k))
        add(p, 'LeftShoulder', (Y, 3 * shake))
        add(p, 'RightShoulder', (Y, -3 * shake))
        # One hand to the belly.
        add(p, 'LeftArm', (X, -12 * k), (Z, -45 * k))
        add(p, 'LeftForeArm', (HINGE, 85 * k))
        p['_hips'] = (0, 0, -0.006 * abs(shake))
        return p

    clip(rig, 'Laugh', 2.0, laugh)

    def think(t):
        p = idle(t)
        k = bump(t, 0.0, 0.2, 0.85, 1.0)
        # Right hand to the chin, left arm folded under it.
        # (Turning an upper arm about Z swings its forearm across the body.)
        add(p, 'RightArm', (X, -35 * k), (Z, 28 * k))
        add(p, 'RightForeArm', (HINGE, 125 * k))
        add(p, 'RightHand', (HINGE, 20 * k))
        add(p, 'LeftArm', (X, -12 * k), (Z, -45 * k))
        add(p, 'LeftForeArm', (HINGE, 85 * k))
        add(p, 'Head', (Z, 8 * k), (Y, 6 * k), (X, -4 * k))
        return p

    clip(rig, 'Think', 3.0, think, loop=False)

    def scratch(t):  # 頭をかく: embarrassed hand to the back of the head
        p = idle(t)
        k = bump(t, 0.0, 0.2, 0.8, 1.0)
        r = s(t, 6) * k
        p['RightArm'] = [(Y, lerp(-ARM_DOWN, 55, k)), (X, 30 * k)]
        p['RightForeArm'] = [(HINGE, 125 * k + 8 * r), (Z, -10 * k)]
        add(p, 'Head', (X, 8 * k), (Z, -6 * k))
        add(p, 'Spine2', (X, 3 * k))
        return p

    clip(rig, 'Scratch', 2.4, scratch, loop=False)

    def shrug(t):
        p = idle(0)
        k = bump(t, 0.05, 0.3, 0.6, 0.95)
        add(p, 'LeftShoulder', (Y, -10 * k))
        add(p, 'RightShoulder', (Y, 10 * k))
        add(p, 'LeftArm', (Y, -12 * k), (X, -10 * k))
        add(p, 'RightArm', (Y, 12 * k), (X, -10 * k))
        add(p, 'LeftForeArm', (HINGE, 50 * k), (Y, 40 * k))
        add(p, 'RightForeArm', (HINGE, 50 * k), (Y, -40 * k))
        add(p, 'Head', (Z, 10 * k))
        return p

    clip(rig, 'Shrug', 1.8, shrug, loop=False)


# ---------------------------------------------------------------- build


def scale_head(ob):
    """Shrink a head-attached mesh about the neck top (anime proportions),
    shape keys included."""
    if HEAD_SCALE == 1.0:
        return
    f = lambda co: HEAD_PIVOT + (co - HEAD_PIVOT) * HEAD_SCALE
    if ob.data.shape_keys:
        for kb in ob.data.shape_keys.key_blocks:
            for d in kb.data:
                d.co = f(d.co)
    for v in ob.data.vertices:
        v.co = f(v.co)


def main():
    global HEAD_BVH
    clear_scene()
    define_bones()
    weight_segments()
    rig = make_armature()

    skin = mat('skin', '#f2c9a0', 0.75)
    body = body_variant('Body', skin, parts=('torso', 'arms', 'legs', 'neck', 'hands', 'pelvis'), inner=True)
    skin_to(body, rig)

    head = make_head(skin)
    HEAD_BVH = BVHTree.FromObject(head, bpy.context.evaluated_depsgraph_get())
    face = make_face_anime(head) if GENDER else make_face(head)
    hairs = make_hair()
    for ob in [head, face, *hairs.values()]:
        scale_head(ob)
    on_head = lambda co: {'Head': 1.0}
    skin_to(head, rig, fixed=on_head)
    skin_to(face, rig, fixed=on_head)
    for ob in hairs.values():
        # Long hair below the head follows the upper back.
        def w(co):
            if co.z > 1.4:
                return {'Head': 1.0}
            k = smoothstep(1.4, 1.22, co.z)
            return {'Head': 1 - k, 'Spine2': k}

        skin_to(ob, rig, fixed=w)

    clothes = make_clothes(rig)
    for name, ob in clothes.items():
        if name in ('Skirt', 'Dress_skirt'):
            w = skirt_weights

            skin_to(ob, rig, fixed=w)
        elif name == 'Shoes':
            skin_to(ob, rig, fixed=lambda co: {('Left' if co.x > 0 else 'Right') + ('ToeBase' if co.y < -0.1 else 'Foot'): 1.0})
        elif name in ('Hood', 'Collar', 'Lapels', 'Strings'):
            skin_to(ob, rig, fixed={'Spine2': 1.0})
        else:
            skin_to(ob, rig, allow=[b for b in BODY_BONES if b not in ('Head',)], sigma=0.03 if name.startswith('Top') else 0.018)
    if GENDER and '--bodies' in argv:
        fem = 1.0 if GENDER == 'female' else 0.0
        top, bottom = mat('top', '#e5484d', 0.85), mat('bottom', '#2b3445', 0.85)
        for label, q in BODY_TYPES[GENDER]:
            bid = body_id(label)
            ob = body_type(f'Body_{bid}', fem, q, skin, top, bottom)
            skin_to(ob, rig, allow=[b for b in BODY_BONES if b != 'Head'])
            print('  body type', bid, len(ob.data.vertices), 'verts')
            bp = backpack_for(f'Backpack_{bid}', ob)
            skin_to(bp, rig, fixed={'Spine2': 1.0})
            # Skirt and dress fitted to this body's own outline.
            qq = {**BODY_BASE, **q}
            outline = []
            for vs, _ in body_type_tubes(fem, qq):
                outline += vs
            # Torso and legs only: the arms hang beside the hips (|x| > 0.25).
            outline = [Vector((v[0], v[1], v[2])) for v in outline if abs(v[0]) < 0.25]
            # Padded out like a tee: push each point away from the body's axis.
            padded = []
            for v in outline:
                r = math.hypot(v.x, v.y) or 1.0
                padded.append((v.x * (r + 0.008) / r, v.y * (r + 0.008) / r, v.z))
            for nm, mt, z0, z1, fl in ((f'Skirt_{bid}', bottom, 1.0, 0.6, 0.06), (f'Dress_{bid}', top, 0.95, 0.52, 0.075)):
                sk = skirt(nm, mt, z0, z1, fl, outline=padded)
                skin_to(sk, rig, fixed=skirt_weights)
    extras = make_extras()
    for name, ob in extras.items():
        if name != 'Backpack':
            scale_head(ob)
        skin_to(ob, rig, fixed={'Spine2': 1.0} if name == 'Backpack' else {'Head': 1.0})

    make_clips(rig)

    for ob in bpy.context.scene.objects:
        if ob.type == 'MESH':
            n = len(ob.data.vertices)
            print(f'  {ob.name:16s} {n:6d} verts  keys={[k.name for k in ob.data.shape_keys.key_blocks][1:] if ob.data.shape_keys else []}')

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    if BLEND:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(BLEND))
    bpy.ops.export_scene.gltf(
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
    print('wrote', OUT, os.path.getsize(OUT) // 1024, 'KB')


if __name__ == '__main__':
    main()
