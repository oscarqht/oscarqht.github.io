"""Anime World Skill: Dawn Boulevard (晨光大道), the skill's example world. Street
lamps with two arms and young trees on stakes line a wide road. A hedge between
kerbs, a footway and a wall of trees run along its other side. A delivery truck
heads for two far towers, and the road fades into one great cloud, as the skill's
worlds do where their picture ends. The road and what stands on it have the
scene's own sizes, places and colours, copied out by anime-world-skill-models.mjs.
The trees and bushes have its colours and shapes, but move closer together.

Only what stands still is modelled here. The page grows the leaves, the grass
and the cloud itself (js/anime.js), the way the skill draws them; `w.plants` says
where."""
import gzip
import json
import math
import os
import random

import bmesh
import bpy
from mathutils import Vector, noise

from kit import World, lin, paint, smoothstep

T = 1.08      # height of the road
S = 1 / 8     # units per metre, across and up
LEFT, HEDGE, KERB = -1.22, .2, .405  # the scene's x = -17, -1.64 and 0: the kerbs of the road, and of the footway
FAT = 1.8     # thin things are made thicker, or they would vanish at this size
SOIL = '#bd9a80'  # warmer than the scene's, against so much blue and green


def across(x):
    """The road itself is drawn in by a quarter: more room for what grows beside it."""
    if x < -17:
        return LEFT + (x + 17) * S
    return KERB + x * S if x > -1.64 else LEFT + (HEDGE - LEFT) * (x + 17) / 15.36


def along(z):
    """The road runs on for 360 m. The further down it something stands, the
    closer it moves up to what is before it."""
    return 3.715 - 6.225 * math.exp(z / 130)


def blend(a, b, k):
    return '#' + ''.join(f'{round(int(a[i:i + 2], 16) * (1 - k) + int(b[i:i + 2], 16) * k):02x}' for i in (1, 3, 5))


def clean(base, **k):
    """The scene's paint: flat and clear, as in a drawing. The page adds the light
    in two tones, so there is little to see here but a trace of the brush."""
    return paint(base, **{**dict(light=blend(base, '#ffffff', .3), dark=blend(base, '#5a6c9c', .16), var=.34, scale=2.6, bump=0, cavity=.35, edge=0), **k})


# ---------------------------------------------------------------- the ground

def height(x, y):
    """The grass rises from the footway to the trees, as in the scene."""
    if across(-17) < x < across(3.55):
        return T - .05  # under the paving
    rise = S * smoothstep(across(3.5), across(10.5), x) * (2.1 + .7 * math.sin(2.3 * y + .6) + .35 * math.sin(5.1 * y + 3 * x))
    e = 2 - max(abs(x), abs(y))
    return T + rise + .012 * noise.noise(Vector((x * 2.6, y * 2.6, 9))) - .07 * max(0, 1 - e / .14) ** 2


def ground(w):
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
        s.add_bm(bm, clean(SOIL))

    def lumps(p, n):
        side = 1 - abs(n.z)
        return side * (.022 * noise.noise(Vector((p.x * 2.2, p.y * 2.2, p.z * 3))) + .01 * noise.noise(p * 9) - .02)

    C = {k: Vector(lin(v)[:3]) for k, v in dict(grass='#94b046', soil=SOIL, soil2='#a5846f', gravel='#d3d0d0', deep='#8d7168').items()}

    def colour(p, n):
        x, y, z = p
        k, k2 = noise.noise(Vector((x * 1.7, y * 1.7, z))), noise.noise(Vector((x * 5, y * 5, z * 5)))
        c = C['grass']
        if 2 - max(abs(x), abs(y)) < .1:
            # A cut through the ground: paving, gravel, then soil.
            paved = across(-17.3) < x < across(3.8) and abs(y) > 1.8
            line = (T - .23 if paved else T - .11) + .05 * noise.noise(Vector((x * 1.6, y * 1.6, 7))) + .02 * k2
            side = C['gravel'] if paved else c
            side = side.lerp(C['soil'].lerp(C['soil2'], smoothstep(-.2, .35, k2)), smoothstep(line + .015, line - .015, z)).lerp(C['deep'], smoothstep(.36, .3, z + .06 * k))
            c = c.lerp(side, 1 - smoothstep(.45, .8, n.z))
        return (*c, 1)
    earth = paint('#ffffff', attr=True, bump=.3, bump_scale=26, cavity=.5, edge=0, var=.22, scale=6, light='#ffffff', dark='#8a7f98')
    w.detail = .8
    w.merge(build, earth, voxel=.03, smooth=3, tris=13000, displace=lumps, colour=colour)
    w.detail = 1.0


def slab(w, x0, x1, top, thick, colour, end=1.985, r=.014, front=-1.992, **k):
    """A long slab with soft edges, from the front of the base to its back."""
    bm = bmesh.new()
    low, n = top - thick, max(2, round((end - front) / .14))
    rings = []
    for i, y in enumerate([front, front + r] + [front + (end - front) * j / n for j in range(1, n + 1)]):
        t = top - (r if not i else 0)
        rings.append([bm.verts.new((x, y, min(z, t))) for x, z in ((x0, low), (x0, top - r), (x0 + r * .3, top - r * .3), (x0 + r, top), (x1 - r, top), (x1 - r * .3, top - r * .3), (x1, top - r), (x1, low))])
    for a, b in zip(rings, rings[1:]):
        for i in range(8):
            j = (i + 1) % 8
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(rings[0])
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return w.add_bm(bm, clean(colour, **k), piece=.5)


def paving(w, m):
    road, footway = m['roads']
    slab(w, across(road['x'] - road['half']), across(road['x'] + road['half']), T, .09, road['colour'], var=.3, scale=1.4)
    slab(w, across(0), across(3.55), T + .012, .1, footway['colour'], var=.3, scale=1.8)
    for row in m['rows']:
        x, wide, long, z = across(row['x']), row['size'][0] * S, row['size'][2], row['z']
        if row['size'][1] == .22:  # kerb stones, three of the scene's to a block
            cap = next(q['colour'] for q in m['rows'] if q['x'] == row['x'] and q['size'][1] == .02)
            for i in range(0, len(z) - 2, 3):
                y0, y1 = max(-1.995, along(z[i] + 1)), along(z[i + 2] - 1)
                if y1 > -1.94 and y0 < 1.9:
                    w.box(.044, y1 - y0 - .009, .13, clean(row['colour'], top=cap, top_range=(.6, .95)), (x, (y0 + y1) / 2, T - .085), r=.012)
        elif long == 5.2:  # lane lines
            for q in z:
                y0, y1 = max(-1.985, along(q + 2.6)), along(q - 2.6)
                if y1 > -1.9 and y0 < 1.9:
                    w.box(.042, y1 - y0, .014, clean('#f4f6f4', var=0), (x, (y0 + y1) / 2, T - .005), r=.005)
        elif long > 300 and wide < .1:  # the lines along both kerbs
            slab(w, x - .016, x + .016, T + .009, .014, '#f4f6f4', r=.004, front=-1.985, var=0)
        elif long > 300:  # the bed of the hedge
            slab(w, x - wide / 2, x + wide / 2, T + .02, .1, row['colour'])
    for q in (z for row in m['rows'] if row['colour'] == '#788394' for z in row['z']):
        x, y = across(3.18), along(q)
        if y > -1.9:
            w.box(.075, .13, .012, clean('#788394'), (x, y, T + .008), r=.004)
            for i in range(5):
                w.box(.056, .012, .01, clean('#c3c9d6'), (x, y - .046 + i * .023, T + .016), r=.003)


# ---------------------------------------------------------------- things with a place of their own

def put(w, thing, at, scale=S, thin=0.0, glow=None, tone=lambda c: c, **k):
    """Build a thing from the scene's own parts; nothing gets thinner than `thin`."""
    size = lambda v: max(v * scale, thin)
    with w.at(at, (0, 0, math.degrees(thing['turn']))):
        for kind, a, b, colour, *turn in thing['parts']:
            mat = glow[colour] if glow and colour in glow else clean(tone(colour), **k)
            if kind == 'box':
                (x, y, z), (wide, tall, deep) = a, b
                w.box(size(wide), size(deep), max(tall * scale, thin * .5), mat, (x * scale, -z * scale, y * scale - max(tall * scale, thin * .5) / 2), (0, -math.degrees(turn[0]), 0), r=min(.02, thin or .02))
            elif kind == 'ball':
                w.ball(1, mat, (a[0] * scale, -a[2] * scale, a[1] * scale), [v * scale * 1.45 for v in (b[0], b[2], b[1])], sub=3)
            else:
                w.tube([(x * scale, -z * scale, y * scale) for x, y, z in a], [size(r) for r in b], mat, ring=8 if len(a) > 2 else 12, refine=3)


def lamps(w, m):
    """Twice as thick as in the scene and darker, to stand out against a sunlit
    wall, and a little shorter, so the cloud stays the tallest thing here."""
    k, lit = S * .86, paint('#fff1e0', glow=1.05)  # the page adds a warm glow around it
    w.detail = 1.6
    for lamp in m['lamps']:
        x, y = across(lamp['at'][0]), along(lamp['at'][2])
        if y > 1.3:
            break
        # Two poles side by side, set a little further apart to keep their gap.
        parts = []
        for kind, a, b, colour, *rest in lamp['parts']:
            if kind == 'tube':
                a = [(math.copysign(max(abs(q[0]), .26), q[0]), *q[1:]) for q in a]
            elif colour == '#f5eee1':
                a, b = (a[0], a[1] - .06, a[2]), (.98, .1, .38)
            elif b[1] < .1:
                b = (.66, .12, .17)
            else:
                b = (.66, 1.28, .54) if kind == 'box' else b
            parts.append([kind, a, b, colour, *rest])
        put(w, {'parts': parts, 'turn': 0}, (x, y, T), scale=k, thin=.0145, glow={'#f5eee1': lit}, tone=lambda c: blend(c, '#3d5470', .4))
        for side in (-1, 1):
            w.lights.append((Vector((x + side * 3.3 * k, y, T + 15.95 * k)), 12, 96))  # mostly past the pole
    w.detail = 1.0


def truck(w, m):
    x, _, z = m['truck']['at']
    red = paint('#ff5f52', glow=1.1)
    w.detail = 1.7
    # In the scene it is lost in the morning haze. Here it should catch the eye,
    # so its cab is a clearer blue.
    put(w, m['truck'], (across(x), along(z) - .1, T), scale=S * .92, thin=.012, glow={'#d16b68': red}, tone=lambda c: {'#b7c7ce': '#7fb2d6', '#a1acb7': '#c3cad2', '#a7adba': '#b4bcc8'}.get(c, blend(c, '#27324a', .3)))
    w.detail = 1.0


def towers(w, m):
    """Far away, so about half the size of what stands in front, with their feet in the cloud."""
    w.detail = 1.2
    for tower, (x, y) in zip(m['towers'], ((.64, 1.16), (-1.32, 1.2))):
        k, parts = S * .54, []
        (_, body, (wide, tall, deep), wall, _), roof = tower['parts'][:2]
        parts += [['box', body, (wide, tall, deep), wall, 0], roof]
        for y0 in sorted({q[1][1] for q in tower['parts'][2:]}):  # a band of windows to every floor, all the way round
            parts.append(['box', (0, y0, 0), (wide + .22, 1.05, deep + .22), '#7f9cc8', 0])
        # Deeper than in the scene, where the sun is behind them.
        put(w, {'parts': parts, 'turn': 0}, (x, y, T + .04), scale=k, tone=lambda c: blend(c, '#5b78a8', .4))
    w.detail = 1.0


# ---------------------------------------------------------------- green things

# x, y, height and half the width of the crowns: the wall of trees on the right, two
# deep, and the smaller row behind the lamps. A little taller than the scene's, to
# hold their own under such a cloud.
WALL = [(1.52, -.36, 1.06, .40), (1.40, .14, 1.20, .44), (1.55, .60, 1.30, .47), (1.42, 1.04, 1.22, .45), (1.56, 1.48, 1.26, .46),
        (1.88, -.08, 1.12, .40), (1.90, .38, 1.26, .43), (1.90, .84, 1.32, .45), (1.88, 1.30, 1.24, .43)]
ROW = [(-1.80, -1.06, .80, .33), (-1.74, -.24, .88, .36), (-1.80, .32, .94, .38), (-1.72, .84, 1.0, .40), (-1.80, 1.34, 1.06, .42)]


def ghost(at, size):
    """Leaves only grow on the page. This stands in for them while the light is
    baked, so the ground under a tree is dim, and is never exported."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1)
    for v in bm.verts:
        v.co = Vector(at) + Vector(a * b for a, b in zip(v.co, size))
    me = bpy.data.meshes.new('ghost')
    bm.to_mesh(me)
    bm.free()
    me.materials.append(paint('#8eb175', cavity=0, edge=0, bump=0))
    bpy.context.scene.collection.objects.link(bpy.data.objects.new('ghost', me))


def trees(w):
    rng, bark = random.Random(5), clean('#8d7a74', scale=9, var=.6)
    for i, (x, y, h, r) in enumerate(WALL + ROW):
        g = height(x, y)
        lean = [rng.uniform(-.025, .025) for _ in range(2)]
        fork = Vector((x + lean[0], y + lean[1], g + h * .42))
        w.detail = 1.0
        w.tube([(x, y, g - .05), (x + .006, y, g + h * .16), fork], [h * .044, h * .032, h * .027], bark, ring=9)
        w.detail = .8
        for j in range(5):
            a = j * 1.257 + rng.uniform(0, .6)
            p = Vector((x, y, g + h * .3)).lerp(fork, j / 4)
            tip = p + Vector((math.cos(a) * r * .62, math.sin(a) * r * .62, h * rng.uniform(.2, .28)))
            w.tube([p, p.lerp(tip, .5) + Vector((0, 0, h * .03)), tip], [h * .016, h * .012, h * .006], bark, ring=5, refine=2)
        ghost((x, y, g + h * .64), (r * .8, r * .8, h * .3))
        w.plants['trees'].append([x, g, -y, h, r, 2 if i < len(WALL) else 1])


def saplings(w, m):
    """Forked trunks with little pads of leaves, each on three stakes."""
    bark, stake = clean('#827881'), clean('#bfa58c')
    # Between the lamps. The heights are the scene's, the last ones cut short.
    for tree, y, k in ((m['saplings'][0], -1.55, .125), (m['saplings'][1], -.52, .122), (m['saplings'][3], .5, .102)):
        x0, y0, z0 = tree['at']
        x = -1.42
        put_at = lambda p: (x + (p[0] - x0) * k, y - (p[2] - z0) * k, height(x, y) + (p[1] - y0) * k)
        w.detail = 1.3
        w.tube([put_at(p) for p in tree['trunk'][0]], [max(r * k * FAT, .011) for r in tree['trunk'][1]], bark, ring=9)
        for points, r in tree['twigs']:
            w.tube([put_at(p) for p in points], [max(q * k * FAT, .006) for q in r], bark, ring=5, refine=2)
        for points, r in tree['stakes']:
            # Spread and lengthened a little, to be seen under the leaves.
            foot, top = put_at(points[0]), put_at(points[1])
            foot = (x + (foot[0] - x) * 1.15, y + (foot[1] - y) * 1.15, foot[2] - .02)
            w.tube([foot, (top[0], top[1], top[2] + .09)], .0115, stake, ring=6)
        for p, (rx, ry, rz) in tree['pads']:
            px, py, pz = put_at(p)
            w.plants['pads'].append([px, pz, -py, rx * k, ry * k, rz * k])
    w.detail = 1.0


def bushes(w):
    """The hedge between the kerbs, low bushes along the footway, and bigger ones
    at the feet of the trees."""
    def bush(x, y, r, greens):
        g = T + .02 if across(-17) < x < across(3.55) else height(x, y)
        w.plants['bushes'].append([x, g, -y, r, greens])
        ghost((x, y, g + r * .7), (r * .8, r * .8, r * .7))
    rng = random.Random(9)
    for i in range(26):
        bush(across(-.82) + rng.uniform(-.012, .012), -1.9 + i * .128, rng.uniform(.074, .102), 0)
    for i in range(11):
        bush(across(3.55) + rng.uniform(.1, .24), -1.74 + i * .27 + rng.uniform(-.05, .05), rng.uniform(.085, .14), 1)
    for x, y, r in ((1.22, -.86, .17), (1.68, -1.22, .2), (1.84, -.72, .19), (1.30, -.18, .16), (1.2, .4, .17), (1.24, .86, .18), (-1.74, -1.66, .13), (-1.86, -.62, .14), (-1.62, .06, .11), (-1.84, .62, .15), (-1.62, 1.08, .13)):
        bush(x, y, r, 1 if x > 0 else 0)


def flowers(w):
    """A few small ones in the grass, in patches, as flowers grow."""
    rng = random.Random(3)
    for x, y, n, kind in ((1.10, -1.66, 12, 0), (1.62, -1.60, 9, 1), (1.02, -1.02, 9, 0), (1.52, -.98, 10, 2), (1.84, -1.12, 6, 0), (-1.74, -1.36, 9, 0), (-1.60, -.72, 7, 2), (-1.86, -.04, 6, 1)):
        for _ in range(n):
            a, r = rng.uniform(0, math.tau), .17 * rng.random() ** .5
            px, py = x + math.cos(a) * r, y + math.sin(a) * r * 1.3
            w.plants['flowers'].append([px, height(px, py) + rng.uniform(.07, .115), -py, kind])


def fallen(w, m):
    """Leaves lying along the footway."""
    w.detail = 1.3
    for (x, _, z), turn, span, colour in m['leaves']:
        y = along(z)
        if -1.95 < y < .6:
            x = min(max(across(x), KERB + .04), across(3.55) - .045)
            r = min(max(span * S * 2.4, .012), .022)
            w.ball(r, clean(colour, cavity=.2), (x, y, T + .018), (1, .55, .22), (w.rng.uniform(-14, 14), w.rng.uniform(-14, 14), math.degrees(turn)), sub=1)
    w.detail = 1.0


def build():
    with gzip.open(os.path.join(os.path.dirname(__file__), 'anime-world-skill-models.json.gz')) as f:
        m = json.load(f)
    w = World(26)
    # x, height, z and sizes as the page has them; the last number of a tree or a
    # bush picks one of the scene's lists of greens, that of a flower its colour.
    w.plants = {'trees': [], 'bushes': [], 'pads': [], 'flowers': [], 'greens': [m['palettes'][k] for k in ('shrubs', 'grove', 'shade', 'sapling')]}
    ground(w)
    paving(w, m)
    lamps(w, m)
    truck(w, m)
    towers(w, m)
    trees(w)
    saplings(w, m)
    bushes(w)
    flowers(w)
    fallen(w, m)
    w.water, w.pivots = None, {}
    return w
