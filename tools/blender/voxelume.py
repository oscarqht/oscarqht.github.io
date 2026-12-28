"""Voxelume: Oscar's own Sakura Cottage schematic, rebuilt in clay blocks."""
import math
import os

import bmesh
import bpy
from mathutils import Matrix, Vector, noise

from kit import World, paint, lin
from schem import load

N = 34                       # blocks along each side of the base
B = 4 / N                    # block size
X0, Z0 = 4, -1               # crop origin in the schematic
GROUND = 8                   # schematic layer of the lawn
TOP = 1.18                   # height of the lawn's upper face
WATER = TOP - 0.12 * B
WATER_BOX = (4.0 * 0 + (24 - N / 2) * B, 1.985, -1.985, (N / 2 - 14) * B, 0.42, WATER)

clay = lambda c, l=None, d=None, **k: paint(c, light=l, dark=d, var=.45, scale=5, bump=k.pop('bump', .22), bump_scale=26, cavity=.7, edge=.3, **k)
MATS = {
    'grass': lambda: clay('#a9be58', '#c4d06a', '#8aac54'),
    'dirt': lambda: clay('#a87552', '#bf8c66', '#85583f'),
    'stone': lambda: clay('#9a8c88', '#b8a89c', '#77696e'),
    'cobble': lambda: clay('#a4968c', '#c4b4a2', '#7b6d6e'),
    'mossy': lambda: clay('#93a06a', '#b0b775', '#746f62'),
    'pink': lambda: paint('#f6a39b', light='#fdc4b4', dark='#ea8487', top='#fdbfb0', under='#cf6a78', var=.7, scale=3, bump=.3, bump_scale=22, cavity=.7, edge=.25, top_range=(0, .9)),
    'pinkdeep': lambda: paint('#ee8a8c', light='#f8aca2', dark='#dd6f7b', top='#f6a39b', under='#b95a6b', var=.6, scale=3, bump=.3, bump_scale=22, cavity=.7, edge=.25, top_range=(0, .9)),
    'spruce': lambda: paint('#6f9660', light='#94b469', dark='#4f7857', top='#9dbb6c', under='#456650', var=.6, scale=4, bump=.3, bump_scale=22, cavity=.7, edge=.25, top_range=(0, .9)),
    'oak': lambda: paint('#e9a93f', light='#fbc658', dark='#cf8636', top='#fbc658', under='#a9682d', var=.6, scale=4, bump=.3, bump_scale=22, cavity=.7, edge=.25, top_range=(0, .9)),
    'azalea': lambda: clay('#93ad58', '#b3c566', '#6f9150'),
    'roof': lambda: paint('#6b5a72', light='#8b7588', dark='#51425a', top='#8a7486', under='#45364c', var=.5, scale=4, bump=.3, bump_scale=20, cavity=.7, edge=.35, top_range=(0, .9)),
    'ridge': lambda: clay('#5a4a61', '#75627a', '#45384c'),
    'planks': lambda: paint('#d08a58', light='#e3a673', dark='#a76640', grain=('X', 7, .35), bump=.25, bump_scale=22, cavity=.7, edge=.3),
    'log': lambda: paint('#7d5241', light='#986a53', dark='#5e3c33', grain=('Z', 6, .4), bump=.35, bump_scale=20, cavity=.7, edge=.3),
    'plaster': lambda: clay('#f8e5c4', '#fff4dc', '#e6cba2', bump=.12),
    'brick': lambda: clay('#d8704d', '#ea8d63', '#b4523d'),
    'sand': lambda: clay('#e2c594', '#f0d9ae', '#c5a277'),
    'path': lambda: clay('#dcb98a', '#ecd0a2', '#bb9468'),
    'clayb': lambda: clay('#a9b3b0', '#c3cbc2', '#8a979a'),
    'lamp': lambda: paint('#ffc868', glow=2.6),
    'window': lambda: paint('#ffbf62', glow=1.7),
    'pad': lambda: clay('#9db552', '#bfcd68', '#7a9548'),
    'ore': lambda: paint('#7fd0c9', light='#b5ece0', dark='#59a7ab', bump=0, cavity=.3),
    'gold': lambda: paint('#f2b13f', light='#ffd35e', dark='#d08a30', bump=0, cavity=.3),
}
KIND = {
    'grass_block': 'grass', 'moss_block': 'mossy', 'dirt': 'dirt', 'coarse_dirt': 'path', 'dirt_path': 'path',
    'stone': 'stone', 'andesite': 'stone', 'tuff': 'stone', 'granite': 'dirt', 'cobblestone': 'cobble', 'mossy_cobblestone': 'mossy',
    'stone_bricks': 'cobble', 'cherry_leaves': 'pink', 'spruce_leaves': 'spruce', 'oak_leaves': 'oak', 'azalea_leaves': 'azalea',
    'flowering_azalea_leaves': 'azalea', 'spruce_planks': 'planks', 'oak_planks': 'planks', 'dark_oak_log': 'log', 'cherry_log': 'log',
    'spruce_log': 'log', 'stripped_spruce_log': 'planks', 'white_terracotta': 'plaster', 'bricks': 'brick', 'sand': 'sand', 'gravel': 'path',
    'clay': 'clayb', 'shroomlight': 'lamp', 'ochre_froglight': 'lamp', 'deepslate_tiles': 'ridge', 'polished_deepslate': 'ridge',
}
LEAVES = {'pink', 'pinkdeep', 'spruce', 'oak', 'azalea'}
SOFT = {'short_grass', 'poppy', 'allium', 'pink_tulip', 'oxeye_daisy', 'dandelion', 'lantern', 'lily_pad', 'spruce_fence', 'cobblestone_wall', 'moss_carpet', 'oak_button',
        'brown_stained_glass_pane', 'water'}


def pos(x, y, z):
    """Centre of a block in world space."""
    return Vector(((x - X0 + .5 - N / 2) * B, -(z - Z0 + .5 - N / 2) * B, TOP + (y - GROUND - .5) * B))


def load_blocks():
    W, H, L, g = load(os.path.join(os.path.dirname(__file__), 'sakura-cottage.schem'))
    solid, extra = {}, {}
    rnd = lambda x, y, z: (math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453) % 1

    pond = lambda x, z: x >= 28 and z >= 17 and (x + z >= 50 or x >= 35)
    columns = {(x, z) for (x, y, z) in g if y == GROUND}
    for (x, y, z), full in g.items():
        name, _, state = full.partition('[')
        inside = X0 <= x < X0 + N and Z0 <= z < Z0 + N
        kind = KIND.get(name)
        leafy = kind in LEAVES or kind == 'log'
        if y <= GROUND and not inside or y > GROUND and not inside and not leafy:
            continue
        if y > GROUND and not (X0 - 4 <= x < X0 + N + 3 and Z0 - 3 <= z < Z0 + N + 3):
            continue
        if y < GROUND - 3:
            continue
        if name == 'water':
            continue
        if name in SOFT or name.endswith(('_stairs', '_slab')):
            extra[x, y, z] = (name, state)
        elif kind:
            if kind == 'pink' and rnd(x, y, z) < .22:
                kind = 'pinkdeep'
            solid[x, y, z] = kind
    # Fill the island out to a full square base and give it strata.
    for i in range(N):
        for j in range(N):
            x, z = X0 + i, Z0 + j
            wet = g.get((x, GROUND, z), '').startswith('water') or (x, z) not in columns and pond(x, z)
            depth = 4 if wet else 0
            if wet:
                for y in range(GROUND - 6, GROUND + 1):
                    solid.pop((x, y, z), None)
                near = any((x + a, z + b) in columns and not g.get((x + a, GROUND, z + b), '').startswith('water') for a, b in ((1, 0), (-1, 0), (0, 1), (0, -1)))
                depth = 2 if near and x < X0 + N - 1 and z < Z0 + N - 1 else 4 + (rnd(x, 1, z) > .6)
                solid[x, GROUND - depth, z] = 'sand' if rnd(x, 2, z) < .6 else 'clayb' if rnd(x, 3, z) < .5 else 'path'
            elif (x, GROUND, z) not in solid:
                solid[x, GROUND, z] = 'grass'
            for y in range(GROUND - depth - 1, GROUND - 10, -1):
                r = rnd(x, y, z)
                d = GROUND - y
                k = 'dirt' if d <= 2 + (r > .5) and not wet else 'stone' if r < .62 else 'cobble' if r < .85 else 'mossy' if r < .9 else 'dirt'
                if d > 4 and r > .965:
                    k = 'ore' if r > .983 else 'gold'
                solid[x, y, z] = k
    return solid, extra, rnd


def build():
    w = World(8)
    solid, extra, rnd = load_blocks()
    # Flood the air from outside, so rooms nobody can see into stay out of the mesh.
    shut = {k for k, (n, _) in extra.items() if n.endswith(('_stairs', '_slab', '_pane'))}
    lo, hi = (X0 - 6, GROUND - 1, Z0 - 6), (X0 + N + 6, 32, Z0 + N + 6)
    outside, stack = {lo[:1] + (31,) + lo[2:]}, [lo[:1] + (31,) + lo[2:]]
    while stack:
        x, y, z = stack.pop()
        for q in ((x + 1, y, z), (x - 1, y, z), (x, y + 1, z), (x, y - 1, z), (x, y, z + 1), (x, y, z - 1)):
            if q not in outside and q not in solid and q not in shut and all(a <= c <= b for a, b, c in zip(lo, hi, q)):
                outside.add(q)
                stack.append(q)
    seen = lambda q: q in outside or q in shut or not all(a <= c <= b for a, b, c in zip(lo, hi, q)) or q[1] < GROUND
    bms = {}

    def cube(kind, c, size, cull=(), bev=.09, piece=None, seg=1):
        """A bevelled block; faces listed in cull touch a neighbour and are left out."""
        bm = bms.setdefault(kind, bmesh.new())
        hx, hy, hz = [s / 2 for s in size]
        b = min(size) * bev
        if not bev:
            # Tiny pieces: a plain box without its underside.
            v = {k: bm.verts.new(c + Vector((k[0] * hx, k[1] * hy, k[2] * hz))) for k in ((x, y, z) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1))}
            pc = bm.faces.layers.float.get('piece') or bm.faces.layers.float.new('piece')
            for ax in range(3):
                o1, o2 = [a for a in range(3) if a != ax]
                for s in (-1, 1):
                    if (ax, s) == (2, -1) or (ax, s) in cull:
                        continue
                    q = []
                    for e1, e2 in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                        k = [0, 0, 0]
                        k[ax], k[o1], k[o2] = s, e1, e2
                        q.append(v[tuple(k)])
                    f = bm.faces.new(q)
                    f.normal_update()
                    if f.normal[ax] * s < 0:
                        f.normal_flip()
                    f[pc] = rnd(c.x * 31, c.y * 17, c.z * 11)
            return []
        start = len(bm.verts)
        # 24 corner points: one per corner per face direction.
        pts = {}
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (-1, 1):
                    k = (sx, sy, sz)
                    pts[k, 0] = bm.verts.new(c + Vector((sx * hx, sy * (hy - b), sz * (hz - b))))
                    pts[k, 1] = bm.verts.new(c + Vector((sx * (hx - b), sy * hy, sz * (hz - b))))
                    pts[k, 2] = bm.verts.new(c + Vector((sx * (hx - b), sy * (hy - b), sz * hz)))
        pc = bm.faces.layers.float.get('piece') or bm.faces.layers.float.new('piece')
        val = rnd(c.x * 31, c.y * 17, c.z * 11) if piece is None else piece
        made = []

        def face(vs, nrm):
            f = bm.faces.new(vs)
            f.normal_update()
            if f.normal.dot(nrm) < 0:
                f.normal_flip()
            f[pc] = val
            f.smooth = True
            made.append(f)
        for ax in range(3):
            o1, o2 = [a for a in range(3) if a != ax]
            for s in (-1, 1):
                if (ax, s) in cull:
                    continue
                q = []
                for a, b2 in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    k = [0, 0, 0]
                    k[ax], k[o1], k[o2] = s, a, b2
                    q.append(pts[tuple(k), ax])
                n = Vector((0, 0, 0))
                n[ax] = s
                face(q, n)
        for ax in range(3):
            o1, o2 = [a for a in range(3) if a != ax]
            for s1 in (-1, 1):
                for s2 in (-1, 1):
                    if (o1, s1) in cull and (o2, s2) in cull:
                        continue
                    k1, k2 = [0, 0, 0], [0, 0, 0]
                    k1[ax], k2[ax] = -1, 1
                    for k in (k1, k2):
                        k[o1], k[o2] = s1, s2
                    n = Vector((0, 0, 0))
                    n[o1], n[o2] = s1, s2
                    face([pts[tuple(k1), o1], pts[tuple(k2), o1], pts[tuple(k2), o2], pts[tuple(k1), o2]], n)
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (-1, 1):
                    if sum(((0, sx) in cull, (1, sy) in cull, (2, sz) in cull)) >= 2:
                        continue
                    k = (sx, sy, sz)
                    face([pts[k, 0], pts[k, 1], pts[k, 2]], Vector(k))
        return made

    # Blender axes: x = x, y = -z, z = y.
    DIRS = [((1, 0, 0), (0, 1)), ((-1, 0, 0), (0, -1)), ((0, 0, -1), (1, 1)), ((0, 0, 1), (1, -1)), ((0, 1, 0), (2, 1)), ((0, -1, 0), (2, -1))]
    bottom = GROUND - 9
    for (x, y, z), kind in solid.items():
        cull = set()
        for (dx, dy, dz), tag in DIRS:
            q = (x + dx, y + dy, z + dz)
            if q in solid or not seen(q) or y == bottom and dy == -1:
                cull.add(tag)
        if len(cull) == 6:
            continue
        leaf = kind in LEAVES
        if leaf:
            # Leaves: slightly loose, chunky blocks.
            s = B * (1.0 + .1 * rnd(x, y, z))
            cube(kind, pos(x, y, z), (s, s, s), cull if len(cull) >= 5 else cull - {(2, 1)}, bev=.16)
        else:
            c = pos(x, y, z)
            if kind in ('grass', 'path', 'mossy') and (2, 1) not in cull:
                c = c + Vector((0, 0, (rnd(x, 5, z) - .5) * .012))
            cube(kind, c, (B, B, B), cull, bev=.09)
    # Petals settled on the lawn, and cut edges softened by loose stones.
    for (x, y, z), (name, state) in extra.items():
        if not any((x + dx, y + dy, z + dz) in outside for (dx, dy, dz), _ in DIRS) and (x, y, z) not in outside:
            continue
        c = pos(x, y, z)
        r = rnd(x, y, z)
        low = c - Vector((0, 0, B / 2))
        if name.endswith('_stairs'):
            m = 'roof' if 'deepslate' in name else 'planks'
            up = 'half=top' in state
            f = next((d for d in ('north', 'south', 'east', 'west') if 'facing=' + d in state), 'north')
            hide = {(2, -1)}
            for (dx, dy, dz), tag in DIRS:
                nb = extra.get((x + dx, y + dy, z + dz), ('', ''))
                along = dx if f in ('north', 'south') else dz
                if along and nb[0] == name and 'facing=' + f in nb[1] and ('half=top' in nb[1]) == up:
                    hide.add(tag)
            cube(m, c + Vector((0, 0, B * (.25 if up else -.25))), (B, B, B / 2), hide, bev=.14)
            off = {'north': (0, 1), 'south': (0, -1), 'east': (1, 0), 'west': (-1, 0)}[f]
            size = (B / 2, B, B / 2) if off[0] else (B, B / 2, B / 2)
            cube(m, c + Vector((off[0] * B / 4, off[1] * B / 4, B * (-.25 if up else .25))), size, hide, bev=.14)
        elif name.endswith('_slab'):
            m = 'roof' if 'deepslate' in name else 'cobble'
            up = 'type=top' in state
            cube(m, c + Vector((0, 0, B * (.25 if up else -.25))), (B, B, B / 2), bev=.14)
        elif name == 'brown_stained_glass_pane':
            wide = any(s + '=true' in state for s in ('east', 'west'))
            cube('window', c, (B, B * .3, B) if wide else (B * .3, B, B), bev=0)
            for q in (-1, 1):
                cube('log', c + Vector((0, 0, q * B * .47)), (B, B * .42, B * .1) if wide else (B * .42, B, B * .1), bev=0)
            cube('log', c, (B * .1, B * .4, B) if wide else (B * .4, B * .1, B), bev=0)
        elif name == 'lantern':
            up = Vector((0, 0, B * .18))
            cube('ridge', c + up + Vector((0, 0, B * .24)), (B * .52, B * .52, B * .14), bev=.2)
            cube('lamp', c + up - Vector((0, 0, B * .06)), (B * .44, B * .44, B * .46), bev=.15)
            cube('ridge', c + up - Vector((0, 0, B * .33)), (B * .52, B * .52, B * .1), bev=.2)
            w.lights.append((c + Vector((0, 0, 0)), .5))
        elif name in ('spruce_fence', 'cobblestone_wall'):
            cube('log' if 'fence' in name else 'cobble', c, (B * .3, B * .3, B), bev=.15)
        elif name == 'lily_pad':
            cube('pad', Vector((c.x, c.y, WATER + .012)), (B * .92, B * .92, .02), bev=.2)
            if r > .55:
                cube('pink', Vector((c.x, c.y, WATER + .045)), (B * .42, B * .42, B * .34), bev=.2)
        elif name in ('moss_carpet',):
            cube('mossy', low + Vector((0, 0, .012)), (B * .96, B * .96, .024), bev=.2)
        elif name == 'short_grass':
            for k in range(4):
                a = r * 6 + k * 1.6
                h = B * (.4 + .35 * ((r * 7 + k * .37) % 1))
                cube('azalea', low + Vector((math.cos(a) * B * .22, math.sin(a) * B * .22, h / 2)), (B * .14, B * .14, h), bev=0)
        elif name in ('poppy', 'allium', 'pink_tulip', 'oxeye_daisy', 'dandelion'):
            m = {'poppy': 'brick', 'allium': 'roof', 'pink_tulip': 'pink', 'oxeye_daisy': 'plaster', 'dandelion': 'gold'}[name]
            o = low + Vector(((r - .5) * B * .4, (r * 3 % 1 - .5) * B * .4, 0))
            cube('azalea', o + Vector((0, 0, B * .2)), (B * .1, B * .1, B * .4), bev=0)
            cube(m, o + Vector((0, 0, B * .5)), (B * .34, B * .34, B * .26), bev=.2)
    # Fallen petals under the big cherry tree.
    for i in range(120):
        a, q = i * 2.39996, 1.35 * math.sqrt((i + .5) / 120)
        x, y = -.95 + math.cos(a) * q, -.55 + math.sin(a) * q
        gx, gz = int(math.floor(x / B + N / 2)) + X0, int(math.floor(-y / B + N / 2)) + Z0
        if abs(x) < 1.95 and abs(y) < 1.95 and solid.get((gx, GROUND, gz)) in ('grass', 'path') and (gx, GROUND + 1, gz) not in solid:
            cube('pink', Vector((x, y, TOP + .012)), (B * .3, B * .24, .014), bev=0)
    # A voxel sheep and a pig on the lawn.
    def animal(x, y, ang, body, face, nose):
        z = TOP
        while True:
            gx, gz = int(math.floor(x / B + N / 2)) + X0, int(math.floor(-y / B + N / 2)) + Z0
            if (gx, GROUND + 1, gz) in solid:
                y -= B
                continue
            break
        m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(math.radians(ang), 4, 'Z') @ Matrix.Scale(1.12, 4)
        parts = [(body, (0, 0, .155), (.25, .165, .15)), (face, (.155, 0, .2), (.11, .115, .115)), (body, (.13, 0, .25), (.09, .125, .05)) if body != face else (face, (.13, 0, .2), (.05, .1, .1)), (nose, (.216, 0, .185), (.024, .062, .045))]
        parts += [(face, (sx * .08, sy * .05, .04), (.05, .05, .09)) for sx in (-1, 1) for sy in (-1, 1)]
        parts += [('ridge', (.212, sy * .036, .225), (.012, .02, .026)) for sy in (-1, 1)]
        for k, c, s in parts:
            made = cube(k, Vector((0, 0, 0)) + Vector(c), s, bev=.14, piece=.6)
            vs = {v for f in made for v in f.verts}
            bmesh.ops.transform(bms[k], matrix=m, verts=list(vs))
    animal(-1.35, -1.7, -25, 'plaster', 'path', 'pink')
    animal(-.62, -1.82, 200, 'pink', 'pink', 'pinkdeep')
    for (x, y, z), k in solid.items():
        if k == 'lamp':
            w.lights.append((pos(x, y, z), .22))
    w.lights = w.lights[:40]
    for kind, bm in bms.items():
        loose = [v for v in bm.verts if not v.link_faces]
        bmesh.ops.delete(bm, geom=loose, context='VERTS')
        pc = bm.faces.layers.float['piece']
        vals = [f[pc] for f in bm.faces]
        me = bpy.data.meshes.new(kind)
        bm.faces.layers.float.remove(pc)
        bm.to_mesh(me)
        bm.free()
        o = w.add_mesh(me, MATS[kind](), smooth=50)
        o.data.attributes['piece'].data.foreach_set('value', vals)
        print('  ', kind, sum(len(p.vertices) - 2 for p in o.data.polygons))
    top = max(solid, key=lambda k: k[1] * (solid[k] in ('cobble', 'brick', 'stone', 'mossy')))
    c = pos(*top)
    w.chimney = [round(c.x, 3), round(c.z + B * .6, 3), round(-c.y, 3)]
    w.water = WATER_BOX
    w.pivots = {}
    return w
