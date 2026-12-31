"""Shared modelling kit for the tiny worlds: soft clay shapes, painted
materials, the studio light, and the light bake.

Coordinates are Blender's (z up, front of the world is -y). Every world stands
on a 4 x 4 base with x and y from -2 to 2.
"""
import math
import random

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector, noise

FONT = '/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf'


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def lin(hex_, a=1.0):
    h = hex_.lstrip('#')
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (*out, a)


def smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


# ---------------------------------------------------------------- materials

_mats = {}


def paint(base, light=None, dark=None, top=None, under=None, var=0.5, scale=2.2,
          bump=0.25, bump_scale=14.0, cavity=0.55, edge=0.18, glow=0.0,
          grain=None, attr=False, top_range=(0.25, 0.85)):
    """Hand-painted clay. light/dark mottle the base; top/under tint faces by
    direction; cavity darkens creases; edge lightens worn corners."""
    key = (base, light, dark, top, under, var, scale, bump, bump_scale, cavity, edge, glow, grain, attr, top_range)
    if key in _mats:
        return _mats[key]
    m = bpy.data.materials.new(f'paint_{len(_mats)}')
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    N, L = nt.nodes, nt.links

    def node(kind, **props):
        n = N.new(kind)
        for k, v in props.items():
            setattr(n, k, v)
        return n

    def mix(fac, a, b, blend='MIX'):
        n = node('ShaderNodeMix', data_type='RGBA', blend_type=blend)
        for sock, v in ((n.inputs[0], fac), (n.inputs[6], a), (n.inputs[7], b)):
            if hasattr(v, 'is_output'):
                L.new(v, sock)
            else:
                sock.default_value = v
        return n.outputs[2]

    def ramp(v, lo, hi):
        n = node('ShaderNodeMapRange', interpolation_type='SMOOTHSTEP')
        L.new(v, n.inputs[0])
        n.inputs[1].default_value, n.inputs[2].default_value = lo, hi
        return n.outputs[0]

    def times(v, k):
        n = node('ShaderNodeMath', operation='MULTIPLY')
        L.new(v, n.inputs[0])
        n.inputs[1].default_value = k
        return n.outputs[0]

    geo = node('ShaderNodeNewGeometry')
    out = node('ShaderNodeOutputMaterial')
    if glow:
        em = node('ShaderNodeEmission')
        em.inputs[0].default_value = lin(base)
        em.inputs[1].default_value = glow
        L.new(em.outputs[0], out.inputs[0])
        _mats[key] = m
        return m

    if attr:
        a = node('ShaderNodeVertexColor', layer_name='Col')
        col = a.outputs[0]
    else:
        col = lin(base)
    n1 = node('ShaderNodeTexNoise')
    n1.inputs['Scale'].default_value = scale
    n1.inputs['Detail'].default_value = 4
    n1.inputs['Roughness'].default_value = 0.6
    L.new(geo.outputs['Position'], n1.inputs['Vector'])
    if light:
        col = mix(times(ramp(n1.outputs[0], 0.48, 0.68), var), col, lin(light))
    if dark:
        inv = node('ShaderNodeMath', operation='SUBTRACT')
        inv.inputs[0].default_value = 1
        L.new(n1.outputs[0], inv.inputs[1])
        col = mix(times(ramp(inv.outputs[0], 0.48, 0.68), var), col, lin(dark))
    # Every separate piece gets its own small shift in brightness.
    pv = node('ShaderNodeAttribute', attribute_name='piece')
    pr = node('ShaderNodeMapRange')
    L.new(pv.outputs[2], pr.inputs[0])
    pr.inputs[3].default_value, pr.inputs[4].default_value = 0.86, 1.12
    vm = node('ShaderNodeVectorMath', operation='SCALE')
    if hasattr(col, 'is_output'):
        L.new(col, vm.inputs[0])
    else:
        vm.inputs[0].default_value = col[:3]
    L.new(pr.outputs[0], vm.inputs[3])
    col = vm.outputs[0]
    if grain:
        w = node('ShaderNodeTexWave', wave_type='BANDS', bands_direction=grain[0])
        w.inputs['Scale'].default_value = grain[1]
        w.inputs['Distortion'].default_value = 3.2
        w.inputs['Detail'].default_value = 3
        L.new(geo.outputs['Position'], w.inputs['Vector'])
        col = mix(times(ramp(w.outputs[1], 0.25, 0.95), grain[2]), col, lin(dark or base))
    if top or under:
        sep = node('ShaderNodeSeparateXYZ')
        L.new(geo.outputs['Normal'], sep.inputs[0])
        if top:
            col = mix(ramp(sep.outputs[2], *top_range), col, lin(top))
        if under:
            neg = times(sep.outputs[2], -1)
            col = mix(ramp(neg, -0.25, 0.65), col, lin(under))
    if cavity:
        ao = node('ShaderNodeAmbientOcclusion', samples=8)
        ao.inputs['Distance'].default_value = 0.16
        inv = node('ShaderNodeMath', operation='SUBTRACT')
        inv.inputs[0].default_value = 1
        L.new(ao.outputs[1], inv.inputs[1])
        deep = mix(1.0, col, lin('#a98a90'), 'MULTIPLY')
        col = mix(times(ramp(inv.outputs[0], 0.1, 0.8), cavity), col, deep)
    if edge:
        ed = node('ShaderNodeAmbientOcclusion', samples=8, inside=True)
        ed.inputs['Distance'].default_value = 0.035
        inv = node('ShaderNodeMath', operation='SUBTRACT')
        inv.inputs[0].default_value = 1
        L.new(ed.outputs[1], inv.inputs[1])
        col = mix(times(ramp(inv.outputs[0], 0.35, 0.9), edge), col, lin('#fff0d2'))
    b = node('ShaderNodeBsdfPrincipled')
    L.new(col, b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.85
    b.inputs['Specular IOR Level'].default_value = 0.12
    if bump:
        n2 = node('ShaderNodeTexNoise')
        n2.inputs['Scale'].default_value = bump_scale
        n2.inputs['Detail'].default_value = 5
        L.new(geo.outputs['Position'], n2.inputs['Vector'])
        bp = node('ShaderNodeBump')
        bp.inputs['Strength'].default_value = bump
        bp.inputs['Distance'].default_value = 0.05
        L.new(n2.outputs[0], bp.inputs['Height'])
        L.new(bp.outputs[0], b.inputs['Normal'])
    L.new(b.outputs[0], out.inputs[0])
    _mats[key] = m
    return m


# ---------------------------------------------------------------- shapes

class World:
    """Collects the pieces of one diorama. `part` names the runtime mesh the
    following shapes belong to ('static' unless it floats or swings)."""

    def __init__(self, seed=1):
        self.objs = []
        self.part = 'static'
        self.detail = 1.0  # texture sharpness of the shapes that follow
        self.rng = random.Random(seed)
        self.frame = Matrix.Identity(4)
        self.lights = []

    # A local frame, so props can be modelled around their own origin.
    def at(self, loc=(0, 0, 0), rot=(0, 0, 0), s=1.0):
        w = self
        m = Matrix.Translation(loc) @ Euler([math.radians(a) for a in rot]).to_matrix().to_4x4() @ Matrix.Scale(s, 4)

        class Ctx:
            def __enter__(self):
                self.old = w.frame
                w.frame = w.frame @ m

            def __exit__(self, *a):
                w.frame = self.old
        return Ctx()

    def add_bm(self, bm, mat, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), smooth=38, piece=None):
        if isinstance(scale, (int, float)):
            scale = (scale,) * 3
        m = Matrix.Translation(loc) @ Euler([math.radians(a) for a in rot]).to_matrix().to_4x4() @ Matrix.Diagonal((*scale, 1))
        bm.transform(self.frame @ m)
        if (self.frame @ m).determinant() < 0:
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
        me = bpy.data.meshes.new('m')
        bm.to_mesh(me)
        bm.free()
        return self.add_mesh(me, mat, smooth, piece)

    def add_mesh(self, me, mat, smooth=38, piece=None):
        me.materials.clear()
        me.materials.append(mat)
        me.shade_smooth()
        if smooth < 180:
            me.set_sharp_from_angle(angle=math.radians(smooth))
        a = me.attributes.new('piece', 'FLOAT', 'FACE')
        v = self.rng.random() if piece is None else piece
        a.data.foreach_set('value', [v] * len(me.polygons))
        a = me.attributes.new('detail', 'FLOAT', 'FACE')
        a.data.foreach_set('value', [self.detail] * len(me.polygons))
        o = bpy.data.objects.new('o', me)
        bpy.context.scene.collection.objects.link(o)
        o['part'] = self.part
        self.objs.append(o)
        return o

    # w (x), d (y), h (z); loc is the centre of the bottom face.
    def box(self, w, d, h, mat, loc=(0, 0, 0), rot=(0, 0, 0), r=0.02, seg=2, taper=1.0, **k):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        for v in bm.verts:
            t = taper if v.co.z > 0 else 1
            v.co = Vector((v.co.x * w * t, v.co.y * d * t, (v.co.z + 0.5) * h))
        r = min(r, w * 0.49, d * 0.49, h * 0.49)
        if min(w, d, h) < 0.1:
            seg = 1
        if r > 0:
            bmesh.ops.bevel(bm, geom=bm.edges[:], offset=r, segments=seg, profile=0.5, affect='EDGES')
        return self.add_bm(bm, mat, loc, rot, **k)

    def cyl(self, r1, r2, h, mat, loc=(0, 0, 0), rot=(0, 0, 0), seg=20, r=0.012, scale=1, **k):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r1, radius2=max(r2, 1e-4), depth=h)
        bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, h / 2))
        if r > 0:
            caps = [e for e in bm.edges if all(abs(v.co.z - e.verts[0].co.z) < 1e-5 for v in e.verts)]
            r = min(r, h * 0.45, max(min(r1, r2 if r2 > 1e-3 else r1) * 0.6, 1e-3))
            bmesh.ops.bevel(bm, geom=caps, offset=r, segments=2, profile=0.5, affect='EDGES')
        return self.add_bm(bm, mat, loc, rot, scale, **k)

    def ball(self, r, mat, loc=(0, 0, 0), scale=1, rot=(0, 0, 0), sub=3, **k):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
        return self.add_bm(bm, mat, loc, rot, scale, smooth=180, **k)

    def lathe(self, profile, mat, loc=(0, 0, 0), rot=(0, 0, 0), seg=24, scale=1, smooth=50, **k):
        bm = bmesh.new()
        rings = []
        for rad, z in profile:
            if rad < 1e-4:
                rings.append([bm.verts.new((0, 0, z))])
            else:
                rings.append([bm.verts.new((math.cos(i / seg * math.tau) * rad, math.sin(i / seg * math.tau) * rad, z)) for i in range(seg)])
        for a, b in zip(rings, rings[1:]):
            for i in range(seg):
                j = (i + 1) % seg
                f = [a[i % len(a)], a[j % len(a)], b[j % len(b)], b[i % len(b)]]
                f = list(dict.fromkeys(f))
                if len(f) > 2:
                    bm.faces.new(f)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        return self.add_bm(bm, mat, loc, rot, scale, smooth=smooth, **k)

    def torus(self, R, r, mat, loc=(0, 0, 0), rot=(0, 0, 0), seg=28, ring=10, scale=1, arc=1.0, **k):
        pts = [(math.cos(i / seg * math.tau * arc) * R, math.sin(i / seg * math.tau * arc) * R, 0) for i in range(seg + (arc < 1))]
        return self.tube(pts, r, mat, loc, rot, ring=ring, closed=arc >= 1, scale=scale, refine=0, **k)

    def tube(self, pts, r, mat, loc=(0, 0, 0), rot=(0, 0, 0), ring=8, closed=False, scale=1, refine=4, flat=1.0, **k):
        """A soft tube through the points; r may be a list, one per point."""
        P = [Vector(p) for p in pts]
        R = list(r) if isinstance(r, (list, tuple)) else [r] * len(P)
        if refine and len(P) > 2:
            Q, S = [], []
            for i in range(len(P) - 1):
                a, b, c, d = P[max(i - 1, 0)], P[i], P[i + 1], P[min(i + 2, len(P) - 1)]
                for j in range(refine):
                    t = j / refine
                    Q.append(0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
                    S.append(R[i] + (R[i + 1] - R[i]) * t)
            P, R = Q + [P[-1]], S + [R[-1]]
        bm = bmesh.new()
        rings = []
        n = len(P)
        up = None
        for i, p in enumerate(P):
            q = P[(i + 1) % n] if closed or i < n - 1 else P[i]
            o = P[(i - 1) % n] if closed or i > 0 else P[i]
            t = (q - o).normalized()
            if up is None:
                up = t.orthogonal().normalized()
            up = (up - t * up.dot(t)).normalized()
            side = t.cross(up)
            rings.append([bm.verts.new(p + (up * math.cos(a) + side * math.sin(a) * flat) * R[i]) for a in (j / ring * math.tau for j in range(ring))])
        for i in range(n if closed else n - 1):
            a, b = rings[i], rings[(i + 1) % n]
            for j in range(ring):
                bm.faces.new((a[j], a[(j + 1) % ring], b[(j + 1) % ring], b[j]))
        if not closed:
            for rg, c, flip in ((rings[0], P[0] - (P[1] - P[0]).normalized() * R[0] * 0.5, True), (rings[-1], P[-1] + (P[-1] - P[-2]).normalized() * R[-1] * 0.5, False)):
                cv = bm.verts.new(c)
                for j in range(ring):
                    f = (rg[j], rg[(j + 1) % ring], cv)
                    bm.faces.new(f[::-1] if flip else f)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        return self.add_bm(bm, mat, loc, rot, scale, smooth=180, **k)

    def plate(self, outline, h, mat, loc=(0, 0, 0), rot=(0, 0, 0), r=0.01, **k):
        """A flat shape extruded upwards from a 2D outline."""
        bm = bmesh.new()
        f = bm.faces.new([bm.verts.new((x, y, 0)) for x, y in outline])
        if f.normal.z > 0 or f.calc_area() and (f.normal_update() or f.normal.z > 0):
            f.normal_flip()
        ex = bmesh.ops.extrude_face_region(bm, geom=[f])
        bmesh.ops.translate(bm, verts=[v for v in ex['geom'] if isinstance(v, bmesh.types.BMVert)], vec=(0, 0, h))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        if r > 0:
            es = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6]
            bmesh.ops.bevel(bm, geom=es, offset=min(r, h * 0.45), segments=2, profile=0.5, affect='EDGES')
        return self.add_bm(bm, mat, loc, rot, **k)

    def text(self, s, size, depth, mat, loc=(0, 0, 0), rot=(90, 0, 0)):
        cu = bpy.data.curves.new('t', 'FONT')
        cu.body, cu.size, cu.extrude, cu.align_x, cu.align_y = s, size, depth, 'CENTER', 'CENTER'
        cu.resolution_u = 4
        try:
            cu.font = bpy.data.fonts.load(FONT, check_existing=True)
        except RuntimeError:
            pass
        o = bpy.data.objects.new('t', cu)
        bpy.context.scene.collection.objects.link(o)
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
        bpy.data.objects.remove(o)
        bm = bmesh.new()
        bm.from_mesh(me)
        return self.add_bm(bm, mat, loc, rot)

    def merge(self, builder, mat, voxel=0.04, smooth=4, tris=6000, displace=None, colour=None):
        """Melt overlapping shapes into one soft clay lump. builder(sub) adds
        the shapes; displace(co, normal) returns an offset along the normal."""
        sub = World(self.rng.randrange(1 << 30))
        sub.frame = self.frame
        builder(sub)
        dg = bpy.context.evaluated_depsgraph_get()
        bm = bmesh.new()
        for o in sub.objs:
            bm.from_mesh(o.data)
            me = o.data
            bpy.data.objects.remove(o)
            bpy.data.meshes.remove(me)
        me = bpy.data.meshes.new('b')
        bm.to_mesh(me)
        bm.free()
        o = bpy.data.objects.new('b', me)
        bpy.context.scene.collection.objects.link(o)
        rm = o.modifiers.new('r', 'REMESH')
        rm.mode, rm.voxel_size, rm.adaptivity = 'VOXEL', voxel, 0
        sm = o.modifiers.new('s', 'SMOOTH')
        sm.factor, sm.iterations = 0.5, smooth
        dg.update()
        me2 = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        if displace:
            nrm = [v.normal.copy() for v in me2.vertices]
            for v, nn in zip(me2.vertices, nrm):
                v.co += nn * displace(v.co, nn)
        o.modifiers.clear()
        o.data = me2
        count = sum(len(p.vertices) - 2 for p in me2.polygons)
        if count > tris:
            dc = o.modifiers.new('d', 'DECIMATE')
            dc.ratio = tris / count
        me3 = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        bpy.data.objects.remove(o)
        if colour:
            ca = me3.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
            for v in me3.vertices:
                ca.data[v.index].color = colour(v.co, v.normal)
        return self.add_mesh(me3, mat, 180, piece=0.5)


def fbm(p, s=1.0, o=(0, 0, 0)):
    return noise.fractal(Vector(p) * s + Vector(o), 1.0, 2.0, 4)


# ---------------------------------------------------------------- nature

def canopy(w, c, rx, ry, rz, mat, seed=0, lobes=26, tris=7000, droop=0.35):
    """A big soft tree crown: a flattened dome with rounded lobes."""
    rng = random.Random(seed)

    def build(s):
        s.ball(1, mat, c, (rx * 0.86, ry * 0.86, rz * 0.9))
        for i in range(lobes):
            u = (i + 0.5) / lobes
            el = math.asin(1 - 1.28 * u)
            az = i * 2.39996 + rng.uniform(-0.3, 0.3)
            d = Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)))
            k = rng.uniform(0.82, 0.98)
            low = max(0, -d.z)
            p = Vector(c) + Vector((d.x * rx * k, d.y * ry * k, d.z * rz * k - low * droop * rz))
            q = rng.uniform(0.26, 0.42) * (rx + ry) / 2
            s.ball(q, mat, p, (1, 1, rng.uniform(0.66, 0.85)))
    off = Vector((rng.uniform(-9, 9), rng.uniform(-9, 9), rng.uniform(-9, 9)))
    return w.merge(build, mat, voxel=max(0.03, rx * 0.032), smooth=3, tris=int(tris * 0.55),
                   displace=lambda p, n: 0.05 * noise.noise(p * 3.4 + off) + 0.022 * noise.noise(p * 9 + off))


def rock(w, loc, s, mat, scale=(1, 1, 0.75), seed=None, sub=3):
    seed = w.rng.random() * 100 if seed is None else seed
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1)
    o = Vector((seed, seed * 2.3, -seed))
    for v in bm.verts:
        p = v.co.copy()
        # Chunky facets softened by noise.
        q = Vector([math.copysign(min(abs(c), 0.72), c) for c in p])
        v.co = p.lerp(q * 1.2, 0.7) * (1 + 0.16 * noise.noise(p * 1.6 + o))
    return w.add_bm(bm, mat, loc, (0, 0, w.rng.uniform(0, 360)), [s * c for c in scale], smooth=180)


def tufts(w, loc, mat, n=6, h=0.12, spread=0.05, thick=0.012):
    for _ in range(n):
        a, t = w.rng.uniform(0, math.tau), w.rng.uniform(0.3, 1)
        hh = h * w.rng.uniform(0.6, 1.1)
        x, y = math.cos(a) * spread * t, math.sin(a) * spread * t
        w.tube([(loc[0] + x, loc[1] + y, loc[2] - 0.01), (loc[0] + x * 1.6, loc[1] + y * 1.6, loc[2] + hh * 0.6),
                (loc[0] + x * 2.8, loc[1] + y * 2.8, loc[2] + hh)], [thick, thick * 0.85, thick * 0.2], mat, ring=3, refine=1)


def flower(w, loc, petal, centre, stem, h=0.12, s=0.034):
    x, y, z = loc
    w.tube([(x, y, z - 0.01), (x + 0.006, y, z + h)], 0.006, stem, ring=3, refine=0)
    for i in range(5):
        a = i / 5 * math.tau
        w.ball(s * 0.62, petal, (x + math.cos(a) * s * 0.75, y + math.sin(a) * s * 0.75, z + h), (1, 1, 0.55), sub=0, piece=0.6)
    w.ball(s * 0.45, centre, (x, y, z + h + s * 0.25), sub=0)


def mushroom(w, loc, s, cap, stem, dots=None, tilt=0):
    with w.at(loc, (tilt, tilt * 0.5, w.rng.uniform(0, 360)), s):
        w.lathe([(0.16, -0.05), (0.13, 0.2), (0.12, 0.42), (0.15, 0.55)], stem, seg=9, smooth=180)
        w.lathe([(0.12, 0.5), (0.36, 0.46), (0.43, 0.5), (0.42, 0.6), (0.33, 0.78), (0.18, 0.9), (0, 0.94)], cap, seg=14, smooth=180)
        if dots:
            for i in range(8):
                a, r = i * 2.4, (0.12, 0.27, 0.36)[i % 3]
                z = 0.94 - r * r * 2.6
                w.ball(0.045, dots, (math.cos(a) * r, math.sin(a) * r, z), (1, 1, 0.5), sub=0)


def lantern(w, loc, s=1.0, frame=None, glass=None):
    """A small glowing lantern hanging from loc."""
    frame = frame or paint('#5a3b2b', cavity=0.3)
    glass = glass or paint('#ffb648', glow=5.0)
    with w.at(loc, s=s):
        w.torus(0.03, 0.008, frame, (0, 0, -0.03), (90, 0, 0), seg=12, ring=5)
        w.cyl(0.085, 0.03, 0.05, frame, (0, 0, -0.11), seg=12)
        w.cyl(0.062, 0.062, 0.12, glass, (0, 0, -0.225), seg=12, r=0.02)
        for i in range(4):
            a = i / 4 * math.tau + 0.4
            w.cyl(0.008, 0.008, 0.13, frame, (math.cos(a) * 0.07, math.sin(a) * 0.07, -0.232), seg=6, r=0)
        w.cyl(0.08, 0.075, 0.025, frame, (0, 0, -0.25), seg=12)
    p = w.frame @ Vector((loc[0], loc[1], loc[2] - 0.17 * s))
    w.lights.append((p, 1.0 * s))


# ---------------------------------------------------------------- studio

SKY = (0.84, 0.78, 0.90, 1), 0.78
FILL = (1.0, 0.84, 0.80), 0.75


def studio(w, samples=64):
    """Morning sun from the front left, a cool plum fill, and a cream table
    that bounces warm light back up."""
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'METAL'
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type != 'CPU'
    sc.cycles.device = 'GPU'
    sc.cycles.samples = samples
    sc.cycles.max_bounces = 10
    sc.cycles.diffuse_bounces = 7
    sc.cycles.sample_clamp_indirect = 6
    sc.view_settings.view_transform = 'Standard'
    wd = bpy.data.worlds.new('w')
    sc.world = wd
    wd.use_nodes = True
    bg = wd.node_tree.nodes.get('Background') or wd.node_tree.nodes.new('ShaderNodeBackground')
    bg.inputs[0].default_value, bg.inputs[1].default_value = SKY
    sun = bpy.data.lights.new('key', 'SUN')
    sun.energy, sun.angle, sun.color = 3.15, 0.32, (1.0, 0.86, 0.68)
    so = bpy.data.objects.new('key', sun)
    # Where the page's sun stands at half past nine, for a model at rest.
    so.rotation_euler = Vector((0.086, 0.761, -0.643)).to_track_quat('-Z', 'Y').to_euler()
    sc.collection.objects.link(so)
    # A wide, weak glow from the viewer's side keeps the shade colourful.
    fill = bpy.data.lights.new('fill', 'SUN')
    fill.color, fill.energy = FILL
    fill.angle = 1.4
    fo = bpy.data.objects.new('fill', fill)
    fo.rotation_euler = Vector((-0.75, 0.55, -0.5)).to_track_quat('-Z', 'Y').to_euler()
    sc.collection.objects.link(fo)
    for p, e, *cone in w.lights:  # with a cone, in degrees, a lamp only shines down
        l = bpy.data.lights.new('lamp', 'SPOT' if cone else 'POINT')
        l.energy, l.color, l.shadow_soft_size = 2.6 * e, (1.0, 0.56, 0.2), 0.05
        if cone:
            l.spot_size, l.spot_blend = math.radians(cone[0]), 0.9
        lo = bpy.data.objects.new('lamp', l)
        lo.location = p
        lo.visible_camera = False
        sc.collection.objects.link(lo)
    me = bpy.data.meshes.new('table')
    me.from_pydata([(-5, -5, 0), (5, -5, 0), (5, 5, 0), (-5, 5, 0)], [], [(0, 1, 2, 3)])
    me.uv_layers.new(name='UVMap')
    for i, uv in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)]):
        me.uv_layers[0].data[i].uv = uv
    table = bpy.data.objects.new('table', me)
    sc.collection.objects.link(table)
    tm = bpy.data.materials.new('table')
    tm.use_nodes = True
    tm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = lin('#f1dfc4')
    tm.node_tree.nodes['Principled BSDF'].inputs['Specular IOR Level'].default_value = 0
    me.materials.append(tm)
    return table


def camera(yaw=-0.62, pitch=0.52, dist=17.0, target=(0, 0, 1.75), fov=20):
    cd = bpy.data.cameras.new('cam')
    cd.angle = math.radians(fov)
    co = bpy.data.objects.new('cam', cd)
    d = Vector((math.sin(-yaw) * math.cos(pitch), -math.cos(yaw) * math.cos(pitch), math.sin(pitch)))
    co.location = Vector(target) + d * dist
    co.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.collection.objects.link(co)
    bpy.context.scene.camera = co
