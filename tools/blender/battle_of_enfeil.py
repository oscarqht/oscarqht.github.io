"""Battle of Enfeil: the end of the Stone Burner mission. Okimora, the giant
upright stone with six firing ports, floats inside its shield over a muddy beach
while a squad hauls the Stone Burner towards it from their landing craft. A shot
down craft lies in pieces, one of them still on fire. Everything but the ground
is the game's own model, copied out by battle-of-enfeil-models.mjs. The page
draws the shield, the flames, the smoke and Okimora's fire (js/worlds.js)."""
import gzip
import json
import math
import os
import random

import bmesh
import bpy
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

from kit import World, lin, paint, smoothstep

T = .74       # height of the beach
STONE = (.45, 1.08, 2.45)  # Okimora's middle
TALL = 2.25   # and its height
MAN = .34     # units per metre for soldiers and what they carry
CRAFT = .076  # and for the landing craft, whole or in pieces
SLED, HEADING = (-.56, -1.0), -37
LANDED = (-.9, .81, 205)  # the landing craft, and which way its ramp points
ROUTE = [(-1.3, -2.1), (-.98, -1.55), (-.56, -1.0), (0, -.25), (.3, .3)]  # the sled's tracks
TRODDEN = [(-.68, .26), (-.62, -.1), (-.4, -.6)]  # from the ramp to the sled
CRASH, FIRE = (1.32, 1.02), (1.25, -1.14)  # where the shot down craft fell
CRATERS = [(*CRASH, .62), (*FIRE, .52), (-.1, -1.62, .24), (1.62, .1, .2), (-1.5, -.3, .17)]

ember = lambda k=3.2: paint('#ffa04a', glow=k)


def clay(base, light, dark, **k):
    return paint(base, light=light, dark=dark, **{**dict(var=.5, bump=.2, bump_scale=24, cavity=.65, edge=.3), **k})


stone = lambda: clay('#70678a', '#9087a6', '#4f4767', scale=1.7, var=.7, bump=.55, bump_scale=9, cavity=.85, edge=.4)
rock = lambda: clay('#8d7f82', '#ab9c98', '#6b5f69', top='#b39c86', scale=2.8, var=.7, bump=.45, bump_scale=11, cavity=.85, top_range=(.35, .95))
ARMOUR = {
    'armour': lambda: clay('#3e4c70', '#5d6f98', '#2c3754', bump=.1, edge=.3), 'cloth': lambda: clay('#343850', '#474c66', '#262a3e', bump=.3, bump_scale=60),
    'rubber': lambda: clay('#2e2d3c', '#3f3e4e', '#22212d'), 'glass': lambda: paint('#2e4456', top='#79aebb', bump=0, cavity=.2, edge=.1),
    'steel': lambda: clay('#a9a7ae', '#c6c4c8', '#85838d', bump=.08), 'lamp': lambda: ember(3), 'gun': lambda: clay('#34333f', '#4a4957', '#262530', bump=.08),
}
HULL = {
    **ARMOUR, 'hull': lambda: clay('#4b4d54', '#63656d', '#37383f', scale=1.6, var=.6, bump=.18, edge=.5), 'frame': lambda: clay('#33343a', '#484a52', '#25262b', edge=.4),
    'beacon': lambda: paint('#ff6a4d', glow=2.6), 'jet': lambda: ember(2.2),
}
GEAR = {**ARMOUR, 'painted': lambda: clay('#d8553d', '#ee7853', '#b03e36', bump=.12, edge=.35), 'gun': lambda: clay('#54505f', '#6d6978', '#3f3b49'), 'ember': lambda: ember(3.6), 'rock': rock}
FIELD = {**GEAR, 'painted': lambda: clay('#7d8168', '#999d80', '#5f6351', bump=.12, edge=.45)}


# ---------------------------------------------------------------- the beach

def along(x, y, line):
    """Distance to a line, and how far to the side of it."""
    best, side = 9, 0
    q = Vector((x, y))
    for a, b in zip(line, line[1:]):
        a, b = Vector(a), Vector(b)
        t = max(0, min(1, (q - a).dot(b - a) / (b - a).length_squared))
        o = q - a - (b - a) * t
        if o.length < best:
            best, side = o.length, (b - a).normalized().cross(o)
    return best, side


def height(x, y):
    h = T + .05 * noise.noise(Vector((x * .9, y * .9, 1.5))) + .022 * noise.noise(Vector((x * 3, y * 3, 9)))
    h += .1 * smoothstep(.2, 1.9, y) + .05 * smoothstep(-.8, -1.9, x)
    # Ripples left by the rain running off.
    h += .009 * math.sin((x * 1.3 + y * 2.1 + .5 * noise.noise(Vector((x * 1.2, y * 1.2, 5)))) * 13)
    for cx, cy, r in CRATERS:
        d = math.hypot(x - cx, y - cy) / r
        h += -.3 * r * smoothstep(.95, .1, d) + .11 * r * math.exp(-((d - 1.08) / .2) ** 2)
    d, side = along(x, y, ROUTE)
    h -= .03 * smoothstep(.22, .12, d) + .02 * smoothstep(.05, .02, abs(abs(side) - .13)) * smoothstep(.3, .2, d)
    h -= .015 * smoothstep(.2, .1, along(x, y, TRODDEN)[0])
    e = 2 - max(abs(x), abs(y))
    return h - .09 * max(0, 1 - e / .16) ** 2


def beach(w):
    n, R = 150, .24

    def clamp(x, y):
        c = 2 - R
        ax, ay = abs(x) - c, abs(y) - c
        if ax > 0 and ay > 0 and math.hypot(ax, ay) > R:
            d = math.hypot(ax, ay)
            x, y = math.copysign(c + ax / d * R, x), math.copysign(c + ay / d * R, y)
        return x, y

    def build(s):
        bm = bmesh.new()
        grid = [[bm.verts.new((x, y, height(x, y))) for x, y in (clamp(-2 + 4 * i / n, -2 + 4 * j / n) for j in range(n + 1))] for i in range(n + 1)]
        for i in range(n):
            for j in range(n):
                bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))
        rim = [grid[i][0] for i in range(n)] + [grid[n][j] for j in range(n)] + [grid[i][n] for i in range(n, 0, -1)] + [grid[0][j] for j in range(n, 0, -1)]
        low = [bm.verts.new((v.co.x, v.co.y, 0)) for v in rim]
        for i in range(len(rim)):
            j = (i + 1) % len(rim)
            bm.faces.new((rim[i], low[i], low[j], rim[j]))
        bm.faces.new(low[::-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        s.add_bm(bm, rock())

    def lumps(p, n):
        side = 1 - abs(n.z)
        return side * (.028 * noise.noise(Vector((p.x * 2.4, p.y * 2.4, p.z * 3.2))) + .012 * noise.noise(p * 9) - .02)

    C = {k: Vector(lin(v)[:3]) for k, v in dict(
        sand='#b99878', sand2='#a38467', sand3='#cbb08e', wet='#8e705b', track='#7c5f4e', scorch='#453839', top='#b1866a', clay='#a2705a', clay2='#855a50', deep='#6d5058').items()}

    def colour(p, n):
        x, y, z = p
        k, k2 = noise.noise(Vector((x * 1.7, y * 1.7, z))), noise.noise(Vector((x * 5, y * 5, z * 5)))
        c = C['sand'].lerp(C['sand2'], smoothstep(-.1, .45, k)).lerp(C['sand3'], smoothstep(.05, .5, -k + .3 * k2))
        d, side = along(x, y, ROUTE)
        c = c.lerp(C['track'], .65 * smoothstep(.24, .12, d + .05 * k2) + .3 * smoothstep(.055, .02, abs(abs(side) - .13)) * smoothstep(.3, .2, d))
        c = c.lerp(C['track'], .5 * smoothstep(.2, .1, along(x, y, TRODDEN)[0] + .07 * k2))
        c = c.lerp(C['wet'], .5 * smoothstep(.1, .5, noise.noise(Vector((x * 1.1, y * 1.1, 21))) + .15 * k2))  # still wet from the rain
        for cx, cy, r in CRATERS:
            c = c.lerp(C['scorch'], .92 * smoothstep(1.35, .55, math.hypot(x - cx, y - cy) / r + .2 * k2))
        steep = 1 - smoothstep(.45, .8, n.z)
        if 2 - max(abs(x), abs(y)) < .1:
            # Bands of clay down the sides of the block.
            line = .5 + .05 * noise.noise(Vector((x * 1.4, y * 1.4, 7))) + .025 * k2
            side = C['top'].lerp(C['clay'], smoothstep(line + .04, line - .02, z)).lerp(C['clay2'], smoothstep(line - .18, line - .22, z)).lerp(C['deep'], smoothstep(.16, .1, z + .03 * k2))
            c = c.lerp(side, steep)
        return (*c, 1)
    mud = paint('#ffffff', bump=.55, bump_scale=24, cavity=.75, edge=.12, attr=True, var=.3, scale=6, light='#d6bd98', dark='#84695a')
    w.merge(build, mud, voxel=.03, smooth=3, tris=22000, displace=lumps, colour=colour)


# ---------------------------------------------------------------- the game's models

def models():
    with gzip.open(os.path.join(os.path.dirname(__file__), 'battle-of-enfeil-models.json.gz')) as f:
        return json.load(f)


# The game counts in metres with y up and everything facing -z.
GAME = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))


def turned(loc, heading=0, pitch=0, roll=0, scale=1.0):
    """Where a model stands. Heading 0 faces the back, 90 the left."""
    r = lambda axis, a: Matrix.Rotation(math.radians(a), 4, axis)
    return Matrix.Translation(loc) @ r('Z', heading) @ r('X', pitch) @ r('Y', roll) @ Matrix.Scale(scale, 4) @ GAME


def put(w, model, where, paints, smooth=40):
    old, w.frame = w.frame, w.frame @ where
    shade, P = w.rng.random(), model['points']
    for name, faces in model['faces'].items():
        bm = bmesh.new()
        made = {}
        for i in faces:
            if i not in made:
                made[i] = bm.verts.new(P[i * 3:i * 3 + 3])
        for k in range(0, len(faces), 3):
            try:
                bm.faces.new([made[i] for i in faces[k:k + 3]])
            except ValueError:
                pass  # the same triangle twice
        w.add_bm(bm, paints[name](), smooth=smooth, piece=shade)
    w.frame = old


def on_ground(x, y, sink=0.0):
    return (x, y, height(x, y) - sink)


def okimora(w, m):
    s = TALL / 164.1
    where = Matrix.Translation(STONE) @ turned((0, 0, 0), 22, scale=s) @ Matrix.Translation((0, -99.7, 0))
    w.part, w.detail, w.ports = 'plane', 1.0, []
    put(w, m['stone'], where, {'stone': stone}, smooth=60)
    # The ports are a few metres wide in the game, too small to see here.
    for i, (x, y, z, *out) in enumerate(m['ports']):
        k = 4.6 if i else 5.6
        old, w.frame = w.frame, where @ Matrix.Translation((x, y, z)) @ Vector(out).to_track_quat('Z', 'Y').to_matrix().to_4x4()
        w.lathe([(1.02 * k, -2.2 * k), (1.12 * k, -.1 * k), (1.0 * k, .16 * k), (.8 * k, .1 * k), (.72 * k, -.3 * k)], clay('#5d5468', '#786e84', '#443c50', bump=.2), seg=20)
        w.lathe([(0, .02 * k), (.42 * k, -.03 * k), (.76 * k, -.28 * k)], ember(3.4), seg=20, smooth=180)
        at = w.frame @ Vector((0, 0, 1.5 * k))
        w.ports.append((w.frame @ Vector((0, 0, .1 * k)), (at - w.frame.translation).normalized()))
        w.frame = old
        w.lights.append((at, .5 if i else .8))
    w.part, w.detail = 'static', 1.0


def craft(w, m):
    x, y, way = LANDED
    where = turned(on_ground(x, y, -.005), way, scale=CRAFT)
    w.detail = 1.1
    put(w, m['craft'], where, HULL)
    put(w, m['ramp'], where @ Matrix.Translation((0, 1.02, -7.62)) @ Matrix.Rotation(-1.98, 4, 'X'), HULL)
    w.lights.append((where @ Vector((0, 2.6, -4)), .5))
    w.detail = 1.0


def soldier(w, model, x, y, turn):
    first = len(w.objs)
    put(w, model, turned(on_ground(x, y), turn, scale=MAN), ARMOUR)
    w.crew.append((Vector((x, y)), w.objs[first:]))


def squad(w, m):
    w.crew = []
    way = turned(on_ground(*SLED, -.01), HEADING, scale=MAN)
    w.detail = 1.9
    put(w, m['sled'], way, GEAR)
    w.lights.append((way @ Vector((0, 1.75, 0)), .3))
    for name, side, ahead in (('haulA', .5, 2.95), ('haulB', -.5, 2.6)):
        x, y, _ = way @ Vector((side, 0, -ahead))
        soldier(w, m[name], x, y, HEADING)
        man = turned(on_ground(x, y), HEADING, scale=MAN)
        for (hx, hy, hz), a in zip(m[name]['hands'], (1, -1)):
            hand, hook = man @ Vector((hx, hy, hz)), way @ Vector((side * .6 + a * .06, .4, -1.38))
            sag = Vector((0, 0, .02))
            w.tube([hook, hook.lerp(hand, .33) - sag, hook.lerp(hand, .7) - sag * .7, hand], .0075, clay('#c9793f', '#e09a59', '#a05a30', bump=0), ring=5, refine=2)
    x, y, _ = way @ Vector((0, 0, 1.78))
    soldier(w, m['push'], x, y, HEADING)
    for name, x, y, turn in (('guard', .56, -.46, -24), ('kneel', -1.72, -.92, -66)):
        soldier(w, m[name], x, y, turn)
    w.detail = 1.0


# ---------------------------------------------------------------- the shot down craft

def torn_edge(rng, a, b, n, deep):
    """Points from a to b along a ragged tear."""
    a, b = Vector(a), Vector(b)
    side = (b - a).normalized().orthogonal()
    return [a.lerp(b, (i + rng.uniform(-.25, .25)) / n) + side * deep * rng.uniform(.35, 1) * (1 if i % 2 else -1) for i in range(1, n)]


def solid(bm):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('b')
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new('b', me)
    bpy.context.scene.collection.objects.link(o)
    return o


def piece_of(w, model, where, outline, tears):
    """The part of the craft inside an outline, seen from above in its own
    metres. Along the tears the hull stands open, with decks and ribs inside."""
    rng = w.rng
    bm = bmesh.new()
    P = model['points']
    made = [bm.verts.new(P[i:i + 3]) for i in range(0, len(P), 3)]
    for faces in model['faces'].values():
        for k in range(0, len(faces), 3):
            try:
                bm.faces.new([made[i] for i in faces[k:k + 3]])
            except ValueError:
                pass
    hull = solid(bm)

    ring, ragged = [], []
    for i, a in enumerate(outline):
        b = outline[(i + 1) % len(outline)]
        ring.append(Vector(a))
        if i in tears:
            edge = torn_edge(rng, a, b, max(3, round((Vector(b) - Vector(a)).length / 1.1)), .75)
            ragged += [Vector(a), *edge, Vector(b)]
            ring += edge
    bm = bmesh.new()
    low = [bm.verts.new((q.x, -3, q.y)) for q in ring]
    high = [bm.verts.new((q.x + rng.uniform(-.5, .5), 8, q.y + rng.uniform(-.5, .5))) for q in ring]
    for i in range(len(ring)):
        j = (i + 1) % len(ring)
        bm.faces.new((low[i], low[j], high[j], high[i]))
    bm.faces.new(low)
    bm.faces.new(high)
    keep = solid(bm)

    # Two decks of compartments, with ribs between them.
    bm = bmesh.new()
    for x in range(-3, 3):
        for z in range(-3, 4):
            for y0, y1 in ((1.05, 2.05), (2.3, 3.35)):
                reach = 8.6 if y1 < 3 else 7.4  # the roof slopes down to the rim
                x0, x1 = max(-reach, x * 2.9 + .2), min(reach, x * 2.9 + 2.7)
                z0, z1 = max(1.95 - reach, z * 2.9 + .2), min(1.95 + reach, z * 2.9 + 2.7)
                if x1 - x0 > .6 and z1 - z0 > .6:
                    box = bmesh.ops.create_cube(bm, size=1)['verts']
                    for v in box:
                        v.co = Vector(((x0 + x1) / 2 + v.co.x * (x1 - x0), (y0 + y1) / 2 + v.co.y * (y1 - y0), (z0 + z1) / 2 + v.co.z * (z1 - z0)))
    rooms = solid(bm)

    for kind, other in (('DIFFERENCE', rooms), ('INTERSECT', keep)):
        mod = hull.modifiers.new(kind, 'BOOLEAN')
        mod.operation, mod.object, mod.solver, mod.use_self = kind, other, 'EXACT', True
    bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(hull.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    for o in (hull, keep, rooms):
        bpy.data.objects.remove(o)

    C = {k: Vector(lin(v)[:3]) for k, v in dict(hull='#4b4d54', pale='#63656d', soot='#25262b', rust='#8d4c36', inside='#4b4240').items()}
    ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    for f in me.polygons:
        x, y, z = f.center
        within = 1.0 < y < 3.4 and abs(x) < 8.7 and abs(z - 1.95) < 8.7
        for i in f.loop_indices:
            q = me.vertices[me.loops[i].vertex_index].co
            k = noise.noise(q * .55)
            far = min(((Vector((q.x, q.z)) - a.lerp(b, max(0, min(1, (Vector((q.x, q.z)) - a).dot(b - a) / max((b - a).length_squared, 1e-6))))).length for a, b in zip(ragged, ragged[1:])), default=9)
            c = C['hull'].lerp(C['pale'], smoothstep(0, .5, noise.noise(q * .3)))
            c = c.lerp(C['rust'], .45 * smoothstep(3.4, .6, far + 2.2 * k) * smoothstep(-.1, .35, noise.noise(q * .9)))
            c = c.lerp(C['soot'], .85 * smoothstep(2.6, .2, far + 1.8 * k))
            if within:
                c = C['inside'].lerp(C['soot'], .3 + .3 * k)
            ca.data[i].color = (*c, 1)
    bm = bmesh.new()
    bm.from_mesh(me)
    bpy.data.meshes.remove(me)
    old, w.frame = w.frame, w.frame @ where
    w.add_bm(bm, paint('#ffffff', attr=True, light='#74767e', dark='#2f3036', var=.3, scale=5, bump=.25, bump_scale=22, cavity=.6, edge=.5), smooth=30, piece=.5)
    # Beams bent outwards along the tear.
    beam = HULL['frame']()
    for q in ragged[1::2]:
        out = Vector((q.x - sum(v.x for v in ring) / len(ring), 0, q.y - sum(v.y for v in ring) / len(ring))).normalized()
        a, y = Vector((q.x, 0, q.y)) - out * 1.3, rng.choice((.85, 2.2, 3.4))
        w.tube([a + Vector((0, y, 0)), a + out * 1.6 + Vector((0, y + rng.uniform(-.1, .4), 0)), a + out * rng.uniform(2.2, 3.1) + Vector((rng.uniform(-.6, .6), y + rng.uniform(-.9, 1.2), rng.uniform(-.6, .6)))],
               [.17, .15, .08], beam, ring=6, refine=3)
    w.frame = old


def scrap(w, x, y, size, turn, tilt):
    """A loose plate of hull, half buried."""
    rng = w.rng
    shape = [(math.cos(a) * size * rng.uniform(.6, 1.1), math.sin(a) * size * rng.uniform(.5, .9)) for a in (i / 7 * math.tau for i in range(7))]
    w.plate(shape, .022, HULL[rng.choice(('hull', 'hull', 'frame'))](), on_ground(x, y, size * .25 * math.sin(math.radians(tilt)) - .004), (tilt, tilt * .4, turn), r=.005)


def wreckage(w, m):
    w.detail = 1.15
    x, y = CRASH
    # A tail corner, dug in where it fell with its open side to the viewer.
    piece_of(w, m['craft'], turned((x, y, height(x, y) + .16), 226, -9, -15, CRAFT) @ Matrix.Translation((-5.4, -.6, -7.2)), [(11, 13), (-1.2, 13), (.2, 2.2), (11, .8)], (1, 2))
    # A smaller corner of the bow, still burning.
    x, y = FIRE
    w.detail = 1.4
    piece_of(w, m['craft'], turned((x, y, height(x, y) + .05), 58, 13, -20, CRAFT) @ Matrix.Translation((-6.6, -.6, 4.6)), [(11, -9), (11, -1.4), (3.4, -2.2), (3.0, -9)], (1, 2))
    for dx, dy, dz, r in ((-.1, .06, .1, .05), (.05, .12, .13, .045), (.1, -.02, .09, .04), (-.02, -.08, .06, .035)):
        w.ball(r, ember(3.4), (x + dx, y + dy, height(x, y) + dz), (1, 1, .6), sub=2)
    w.lights += [(Vector((x - .05, y + .05, height(x, y) + .5)), .9), (Vector((x - .3, y - .15, height(x, y) + .2)), .25)]
    for spot in ((.92, -1.5, .1, 20, 12), (1.7, -.78, .085, 75, -14), (.82, -.98, .06, 140, 10), (1.62, -1.62, .07, 200, 16), (.98, .72, .09, 30, -12), (1.78, .62, .1, 110, 14), (1.1, 1.72, .08, 60, 10)):
        scrap(w, *spot)
    w.detail = 1.3
    for name, x, y, turn, s in (('barricade', -1.36, -.74, -98, .3), ('crate', -1.7, -1.44, 20, .2), ('crate', -1.74, -1.74, 96, .17)):
        put(w, m[name], turned(on_ground(x, y, .01), turn, scale=s), FIELD)
    w.detail = 1.0
    for name, x, y, turn, s in (('rockB', .34, -1.66, 40, .115), ('rockD', .66, -1.76, 130, .09), ('rockA', 1.68, -.12, 100, .085), ('rockD', .84, -.12, 10, .08),
                                ('rockA', -.5, -1.78, 80, .07), ('rockD', -1.82, .02, 200, .1)):
        where = turned(on_ground(x, y), turn, scale=s)
        w.merge(lambda sub: put(sub, m[name], where, GEAR), rock(), voxel=.014, smooth=2, tris=1800)


# ---------------------------------------------------------------- Okimora's fire

def salvos(w, each=9, bolts=6):
    """Bursts from every port, stitched across the ground around the soldiers.
    Finds what each bolt runs into, and leaves out any that would hit a man."""
    rng = random.Random(8)
    men = {o.name for _, parts in w.crew for o in parts}
    verts, faces, man = [], [], []
    for o in w.objs:
        if o['part'] == 'static':
            first = len(verts)
            verts += [v.co.copy() for v in o.data.vertices]
            for p in o.data.polygons:
                faces.append([first + i for i in p.vertices])
                man.append(o.name in men)
    scene = BVHTree.FromPolygons(verts, faces)

    def lands(port, spot):
        at, out = w.ports[port]
        way = (spot - at).normalized()
        if way.dot(out) < .12:
            return None
        hit, _, face, _ = scene.ray_cast(at, way)
        if not hit or man[face] or max(abs(hit.x), abs(hit.y)) > 1.93 or hit.z < .55:
            return None
        return hit if min((hit.xy - c).length for c, _ in w.crew) > .13 else None
    bursts = []
    for port in range(len(w.ports)):
        for i in range(each):
            for _ in range(400):
                c, a, b = w.crew[(i + port) % len(w.crew)][0], rng.uniform(0, math.tau), rng.uniform(0, math.tau)
                start, step = c + Vector((math.cos(a), math.sin(a))) * rng.uniform(.18, .5), Vector((math.cos(b), math.sin(b))) * rng.uniform(.09, .17)
                hits = []
                for n in range(bolts):
                    q = start + step * (n - bolts / 2) + Vector((rng.uniform(-.05, .05), rng.uniform(-.05, .05)))
                    hits.append(lands(port, Vector((q.x, q.y, height(q.x, q.y)))))
                if all(hits):
                    bursts.append([port, *(round(v, 2) for h in hits for v in (h.x, h.z, -h.y))])
                    break
    print('SALVOS', len(bursts), [sum(b[0] == p for b in bursts) for p in range(len(w.ports))])
    return {'ports': [[round(v, 3) for v in (p.x, p.z, -p.y)] for p, _ in w.ports], 'bursts': bursts}


def build():
    w = World(41)
    m = models()
    beach(w)
    okimora(w, m)
    craft(w, m)
    squad(w, m)
    wreckage(w, m)
    w.water = None
    w.pivots = {'plane': STONE}
    w.shots = salvos(w)
    return w
