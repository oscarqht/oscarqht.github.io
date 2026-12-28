"""Captain Kopi: Marina Bay, the Merlion, a kopi stall on the quay and a moored
floatplane. The captain and the Merlion are the game's own models, copied out by
captain-kopi-models.mjs."""
import gzip
import json
import math
import os

import bmesh
import bpy
from mathutils import Vector, noise

from kit import World, fbm, flower, lantern, lin, mushroom, paint, rock, smoothstep, tufts

T = 1.2         # quay height
WATER = 1.0     # water level
WATER_BOX = (-0.72, 1.965, -1.965, 0.62, 0.3, WATER)  # x0 x1 y0 y1 z0 z1

ROCK = dict(light='#8e7b74', dark='#54464f', top='#a48f7c', under='#4a3b44', var=0.75, scale=2.0, bump=0.5, bump_scale=9, cavity=0.85, edge=0.3)
rockm = lambda: paint('#6d6063', **ROCK)
cream = lambda: paint('#f6e3c0', light='#fff3d8', dark='#e6c79c', bump=0.12)
coral = lambda: paint('#e8623f', light='#f98149', dark='#c94b38', bump=0.12)
navy = lambda: paint('#3d5273', light='#4d6a8c', dark='#2d3a57', bump=0.2, bump_scale=30)
wood = lambda: paint('#c47a55', light='#dc9468', dark='#8f523a', grain=('X', 2.2, 0.5), bump=0.3, bump_scale=22)
darkwood = lambda: paint('#7d4d38', light='#96614a', dark='#54332b', grain=('Z', 3, 0.5), bump=0.35, bump_scale=18)
gold = lambda: paint('#eab040', light='#f9cb55', dark='#d59a3b', top='#fbd058', under='#b9853f', var=0.65, scale=2.6,
                     bump=0.65, bump_scale=11, cavity=0.75, edge=0.12, top_range=(-0.05, 0.8))
moss = lambda: paint('#9dab4c', light='#bcc85f', dark='#74853f', top='#b9c45c', under='#667338', var=0.7, bump=0.7, bump_scale=24, cavity=0.7)
leaf = lambda: paint('#86a04a', light='#a8bd5a', dark='#5f7d42', var=0.5, bump=0.25)
teal = lambda: paint('#5f9ba0', light='#8fc0bf', dark='#427583', bump=0.08)
black = lambda: paint('#33262a', bump=0, cavity=0.2)


def base(w):
    def build(s):
        m = rockm()
        s.box(4.0, 1.42, T, m, (0, 1.29, 0), r=0.2, seg=4)
        s.box(1.3, 4.0, T, m, (-1.35, 0, 0), r=0.2, seg=4)
        s.box(4.0, 4.0, 0.36, m, (0, 0, 0), r=0.16, seg=4)
        for x, y, z, r in ((-0.72, -1.55, 0.5, 0.3), (-0.68, -0.7, 0.45, 0.28), (0.1, 0.55, 0.45, 0.26), (1.2, 0.56, 0.4, 0.28), (-0.6, 0.5, 0.5, 0.36)):
            s.ball(r, m, (x, y, z), (1, 0.8, 1.1))

    def strata(p, n):
        side = 1 - abs(n.z)
        k = noise.noise(Vector((p.x * 1.5, p.y * 1.5, p.z * 3.4)) + Vector((3, 7, 1)))
        blocks = round(k * 5) / 5
        d = side * (0.055 * blocks + 0.03 * noise.noise(p * 6))
        # Keep the footprint inside the 4 x 4 base.
        return d - 0.05 * side
    w.detail = .6  # plain rock and the sea floor can do with a softer texture
    w.merge(build, rockm(), voxel=0.034, smooth=5, tris=15000, displace=strata)
    w.detail = 1.0

    # Quay paving: irregular warm flagstones with mossy gaps.
    pave = [paint(c, light='#f3dcb6', dark='#b8957a', bump=0.35, bump_scale=16, cavity=0.7) for c in ('#dcbd96', '#e6c9a2', '#cfa98a', '#d9b49a')]
    y = -1.86
    row = 0
    while y < 1.9:
        d = w.rng.uniform(0.2, 0.27)
        x = -1.88 + (0.06 if row % 2 else 0)
        while x < 1.86:
            ww = w.rng.uniform(0.22, 0.4)
            cx, cy = x + ww / 2, y + d / 2
            inland = cy > 0.72 or cx < -0.86
            if inland and cx + ww / 2 < 1.9 and cy + d / 2 < 1.9:
                w.box(ww - 0.025, d - 0.025, 0.07, w.rng.choice(pave), (cx, cy, T - 0.025 + w.rng.uniform(-0.008, 0.012)),
                      (w.rng.uniform(-1.5, 1.5), w.rng.uniform(-1.5, 1.5), w.rng.uniform(-2, 2)), r=0.02)
            x += ww
        y += d
        row += 1
    # Coping stones along the water.
    cope = paint('#efd9b4', light='#fbecd0', dark='#c9a584', bump=0.3, cavity=0.7)
    x = -0.62
    while x < 1.9:
        l = min(w.rng.uniform(0.26, 0.36), 1.95 - x)
        w.box(l - 0.02, 0.2, 0.15, cope, (x + l / 2, 0.66, T - 0.05), (0, 0, w.rng.uniform(-1.5, 1.5)), r=0.035)
        x += l
    y = -1.9
    while y < 0.6:
        l = w.rng.uniform(0.26, 0.36)
        if not -0.62 < y + l / 2 < -0.16:
            w.box(0.2, l - 0.02, 0.15, cope, (-0.77, y + l / 2, T - 0.05), (0, 0, w.rng.uniform(-1.5, 1.5)), r=0.035)
        y += l
    # Moss creeping over the outer edges.
    for x, y, r in ((-1.9, 1.55, .26), (-1.55, 1.88, .3), (-0.7, 1.9, .22), (1.85, 1.75, .24), (-1.93, 0.4, .2), (-1.92, -1.1, .17), (-1.2, -1.94, .2), (1.9, 1.0, .16)):
        w.merge(lambda s: [s.ball(r * q, moss(), (x + dx * r, y + dy * r, T - 0.02 + dz), (1, 1, 0.42)) for q, dx, dy, dz in ((1, 0, 0, 0), (.7, .8, .3, -.02), (.6, -.6, .5, .01), (.5, .1, -.9, -.03))],
                moss(), voxel=0.025, smooth=2, tris=900, displace=lambda p, n: 0.02 * noise.noise(p * 14))


def seabed(w):
    w.detail = .6
    sand = paint('#d9b98c', light='#f0d9ab', dark='#a98d74', var=0.8, bump=0.4, bump_scale=12)
    w.merge(lambda s: [s.box(2.62, 2.52, 0.1, sand, (0.62, -0.68, 0.32), r=0.03)] + [s.ball(r, sand, (x, y, 0.38), (1, 1, 0.42)) for x, y, r in ((0, -1.5, .3), (1.3, -.3, .35), (1.6, -1.6, .28), (.5, -.5, .32), (-.3, -.2, .3))],
            sand, voxel=0.035, smooth=4, tris=3500, displace=lambda p, n: 0.02 * math.sin(p.x * 13 + p.y * 7 + 2 * noise.noise(p * 2)) * n.z)
    for x, y, s in ((-.45, -1.7, .17), (-.5, -.9, .2), (.25, .3, .2), (1.72, .2, .19), (1.7, -1.05, .13), (.9, -1.78, .12), (.1, -1.78, .09), (1.2, .42, .14)):
        rock(w, (x, y, 0.45), s, paint('#7d8a86', light='#a7b7a5', dark='#50616b', top='#9fb48f', var=0.7, bump=0.4), sub=2)
    weed = paint('#6f9a62', light='#9dbb66', dark='#4b7560', var=0.6, bump=0.1)
    pinkc = paint('#ee8d78', light='#f9b39b', dark='#c96a62', bump=0.3)
    for x, y in ((.45, -1.72), (1.75, -.62), (-.4, -1.35), (1.45, -1.78), (.75, .3), (1.8, -1.6)):
        for i in range(6):
            a = w.rng.uniform(0, math.tau)
            h = w.rng.uniform(.22, .46)
            bx, by = x + math.cos(a) * .07, y + math.sin(a) * .07
            w.tube([(bx, by, .38), (bx + .03, by, .38 + h * .5), (bx - .02 + math.cos(a) * .05, by + math.sin(a) * .05, .38 + h)], [.018, .015, .004], weed, ring=5, flat=.5, refine=3)
    for x, y in ((1.3, -1.74), (-.2, -1.74), (1.76, -.1)):
        for i in range(7):
            a = i / 7 * math.tau
            w.tube([(x, y, .36), (x + math.cos(a) * .06, y + math.sin(a) * .06, .46), (x + math.cos(a) * .1, y + math.sin(a) * .1, .56 + .05 * (i % 2))], [.026, .02, .018], pinkc, ring=6, refine=2)
    # Koi.
    for x, y, z, a, c in ((.2, -1.62, .72, 25, coral()), (1.72, -1.3, .66, 80, cream()), (1.35, -.45, .7, 200, coral()), (.05, -.9, .62, 120, gold())):
        with w.at((x, y, z), (0, 0, a)):
            w.ball(.1, c, (0, 0, 0), (1.25, .5, .6), sub=2)
            w.tube([(-.1, 0, 0), (-.16, .01, 0), (-.23, .03, .0)], [.03, .015, .05], cream(), ring=6, flat=.3, refine=2)
            w.ball(.045, cream(), (.03, 0, .035), (1.3, 1, .7), sub=1)
    w.detail = 1.0


def models():
    with gzip.open(os.path.join(os.path.dirname(__file__), 'captain-kopi-models.json.gz'), 'rt') as f:
        return json.load(f)


def shape(part):
    """One mesh from the game, turned from y-up to z-up (its front becomes -y)."""
    p, f = part['points'], part['faces']
    bm = bmesh.new()
    vs = [bm.verts.new((p[i], -p[i + 2], p[i + 1])) for i in range(0, len(p), 3)]
    for i in range(0, len(f), 3):
        try:
            bm.faces.new((vs[f[i]], vs[f[i + 1]], vs[f[i + 2]]))
        except ValueError:
            pass  # the same triangle twice
    bm.normal_update()
    return bm


MERLION = (-1.15, 1.02, T + .16)
MERLION_TURN = -24.4    # its jet lands between the quay and the jetty
MERLION_SCALE = .235


def fish_scale(p):
    """How far a point on the Merlion's body lies across its fish scale: 0 at the
    root, 1 at the rounded free edge, None off the body. Game units, z up."""
    spine = ((1.1, -.55), (2.4, -.35), (3.7, -.1), (4.9, 0), (6.2, .12))
    if not 1.9 < p.z < 5.9:
        return None
    (z0, x0), (z1, x1) = next(q for q in zip(spine, spine[1:]) if p.z <= q[1][0])
    dx, t = p.x - x0 - (x1 - x0) * (p.z - z0) / (z1 - z0), (p.z - 1.1) / 5.1
    r = 1.28 + .42 * math.sin(min(1, t * 1.35 + .12) * math.pi) - .22 * t
    if abs(math.hypot(dx, p.y / .94) - r) > .2:
        return None
    around, step, size = 18, .36, .4
    a, row = math.atan2(p.y, dx) / math.tau * around, math.ceil(p.z / step) + 1
    # Upper scales overlap the ones below, so the highest that reaches here wins.
    for j in range(row, row - 4, -1):
        u = (a - (j % 2) / 2 + .5) % 1 - .5
        d = math.hypot(u * math.tau * r / around / .76, (j * step - p.z) if p.z < j * step else 9)
        if d < size:
            return d / size
    return 0


def merlion(w):
    """The Merlion on its wave-carved base; the site draws the water jet."""
    x, y, z = MERLION
    stone = paint('#f3e8d6', light='#fffaf0', dark='#d3c1ad', top='#fff7e8', under='#c3aea6', var=.45, scale=2.6, bump=.25, bump_scale=20, cavity=.95, edge=.3, attr=True)
    step = paint('#e3c8a2', light='#f5dfbb', dark='#bd9a7c', bump=.3, cavity=.7)
    # A round pier carries it over the corner of the quay.
    w.cyl(.77, .75, T - .3, rockm(), (x, y, .32), seg=48, r=.02)
    w.cyl(.785, .775, .13, step, (x, y, T - .01), seg=48, r=.02)
    w.cyl(.75, .74, .06, step, (x, y, T + .11), seg=48, r=.02)
    parts = models()['merlion']
    with w.at(MERLION, (0, 0, MERLION_TURN), MERLION_SCALE):
        def carve(s):
            bm = shape(parts[0])
            for v in bm.verts:
                v.co.z = max(v.co.z, -.3)
            s.add_bm(bm, stone)
        local = w.frame.inverted()

        def relief(p, n):
            k = fish_scale(local @ p)
            return .003 * noise.noise(p * 15) + (0 if k is None else .024 * k ** 1.5 - .006)

        def tint(p, n):
            k = fish_scale(local @ p) or 0
            a, b = lin('#f3e8d6'), lin('#b99a86')
            f = .75 * (1 - smoothstep(.0, .42, k)) if k else 0
            return [x + (y - x) * f for x, y in zip(a, b)]
        w.merge(carve, stone, voxel=.0125, smooth=1, tris=25000, displace=relief, colour=tint)
        w.add_bm(shape(parts[1]), paint('#5b4a47', light='#75605a', dark='#43363a', bump=.1, cavity=.4), smooth=180)
    # Clipped shrubs around the back of the plinth.
    for a, r in ((48, .12), (72, .13), (97, .11), (121, .13), (144, .12)):
        bx, by = x + math.cos(math.radians(a)) * .86, y + math.sin(math.radians(a)) * .86
        w.merge(lambda s: [s.ball(r * q, leaf(), (bx + dx * r, by + dy * r, T + r * .6 + dz * r)) for q, dx, dy, dz in ((1, 0, 0, 0), (.7, .7, .2, -.1), (.65, -.6, .4, .1), (.6, .1, -.7, 0))],
                leaf(), voxel=.022, smooth=1, tris=500, displace=lambda p, n: .014 * noise.noise(p * 20))


def skyline(w):
    """Marina Bay Sands, two shophouses and the lotus-shaped museum."""
    wall = paint('#f4d9b6', light='#ffecd0', dark='#dcb28c', bump=0.12)
    glass = paint('#5d97a3', light='#8cc0c4', dark='#3f7186', bump=0.05, cavity=.3)
    for i, x in enumerate((.62, 1.12, 1.62)):
        with w.at((x, 1.42, T)):
            H = 1.72
            # Each tower is two slabs that lean together.
            for sgn, lean in ((-1, 7.5), (1, 0)):
                with w.at((0, sgn * .13 - (.1 if sgn < 0 else 0), 0), (-lean if sgn < 0 else 0, 0, 0)):
                    w.box(.36, .17, H, wall, r=.03, piece=.6)
                    for f in range(10):
                        z = .13 + f * .155
                        w.box(.31, .02, .085, glass, (0, -.085 if sgn < 0 else .085, z), r=.008, piece=.3 + .4 * ((f + i) % 3) / 2)
                    for f in range(10):
                        z = .13 + f * .155
                        w.box(.02, .1, .085, glass, (.18, 0, z), r=.008, piece=.5)
    with w.at((1.12, 1.4, T + 1.7)):
        deck = [(math.copysign(min(abs(a), .92), a), b) for a, b in ()]
        n = 32
        deck = []
        for i in range(n):
            a = i / n * math.tau
            cx, sy = math.cos(a), math.sin(a)
            deck.append((math.copysign(abs(cx) ** .62, cx) * .98, math.copysign(abs(sy) ** .8, sy) * .235))
        w.plate(deck, .1, wall, (0, 0, 0), r=.03, piece=.8)
        w.plate([(x * .93, y * .84) for x, y in deck], .02, wood(), (0, 0, .095), r=.004)
        w.box(1.0, .09, .03, paint('#69c3cb', light='#a6e3e0', bump=0, cavity=0), (.05, -.1, .105), r=.01)
        for i in range(11):
            x = -.78 + i * .155
            w.ball(.062 + .02 * (i % 3), leaf(), (x, .07 + .03 * (i % 2), .16), (1, .9, .95), sub=2)
        for x in (-.62, -.2, .3, .72):
            w.cyl(.01, .008, .18, darkwood(), (x, -.0, .1), seg=6, r=0)
            for k in range(6):
                a = k / 6 * math.tau
                w.tube([(x, 0, .28), (x + math.cos(a) * .05, math.sin(a) * .05, .3), (x + math.cos(a) * .09, math.sin(a) * .09, .26)], [.008, .014, .003], leaf(), ring=4, refine=2)
    # Shophouses.
    for x, col, lt, dk, h in ((-.18, '#f0947c', '#fbb59b', '#d4705f', .92), (.23, '#8fbfae', '#b7dcc8', '#68998f', .84)):
        with w.at((x, 1.5, T)):
            m = paint(col, light=lt, dark=dk, bump=.15)
            w.box(.39, .56, h, m, r=.02, piece=.5)
            w.box(.41, .05, .05, cream(), (0, -.29, .36), r=.012)
            w.box(.41, .05, .05, cream(), (0, -.29, h - .06), r=.012)
            for dx in (-.12, 0, .12):
                w.box(.085, .03, .26, cream(), (dx, -.28, .46), r=.01)
                w.box(.055, .02, .2, paint('#4f7f86', light='#74a7a6', bump=0), (dx, -.297, .48), r=.006)
                w.ball(.045, cream(), (dx, -.28, .72), (1, .35, 1), sub=2)
            for dx in (-.17, .17):
                w.box(.05, .05, .36, cream(), (dx, -.3, 0), r=.01)
            w.box(.24, .03, .28, darkwood(), (0, -.27, .02), r=.01)
            w.box(.2, .012, .14, paint('#ffcf74', glow=1.3), (0, -.288, .12), r=.004)
            tile = paint('#c9603f', light='#e47a4d', dark='#97432f', bump=.2)
            for side in (-1, 1):
                for k in range(7):
                    w.tube([(-.18 + k * .06, 0, h + .2), (-.18 + k * .06, side * -.33, h - .02)], .034, tile, ring=6, refine=0)
            w.box(.42, .07, .05, tile, (0, 0, h + .2), r=.02)
    # The lotus museum.
    with w.at((1.42, .93, T + .02)):
        w.cyl(.12, .17, .1, wall, seg=16)
        for i in range(9):
            a = i / 9 * math.tau
            h = .3 + .1 * math.sin(a + 2.2)
            d = Vector((math.cos(a), math.sin(a), 0))
            w.tube([d * .05 + Vector((0, 0, .06)), d * .2 + Vector((0, 0, .1)), d * .33 + Vector((0, 0, h * .75)), d * .36 + Vector((0, 0, h))], [.05, .075, .07, .035], cream(), ring=8, flat=.55, refine=4)
    for x, y, r in ((.5, 1.0, .1), (.72, .92, .08), (.98, .95, .11), (1.82, 1.2, .1), (.3, .98, .07)):
        w.merge(lambda s: [s.ball(r * q, leaf(), (x + dx * r, y + dy * r, T + r * .75 + dz * r)) for q, dx, dy, dz in ((1, 0, 0, 0), (.7, .7, .2, -.1), (.65, -.6, .4, .1), (.6, .1, -.7, 0))], leaf(), voxel=.02, smooth=1, tris=500, displace=lambda p, n: .012 * noise.noise(p * 22))


def stall(w):
    """The kopi stall, turned towards the water."""
    red = coral()
    steel = paint('#cdb79b', light='#f3e3c6', dark='#9a8171', bump=.08)
    with w.at((-1.42, -.42, T + .03), (0, 0, 33), 1.12):
        w.box(1.0, .72, .05, wood(), r=.015)
        for x in (-.45, .45):
            for y in (-.3, .3):
                w.cyl(.028, .026, .96, darkwood(), (x, y, .04), seg=10)
        w.box(.94, .05, .72, paint('#7fb0a5', light='#a7d0bd', dark='#5b8b88', grain=('X', 5, .35), bump=.2), (0, .31, .05), r=.015)
        # Counter.
        w.box(.96, .2, .36, paint('#e9b06a', light='#f6c987', dark='#bf7f4b', grain=('X', 4, .4), bump=.25), (0, -.24, .05), r=.02)
        for i in range(7):
            w.box(.12, .02, .26, cream() if i % 2 else red, (-.39 + i * .13, -.345, .1), r=.008)
        w.box(1.04, .3, .045, wood(), (0, -.25, .41), r=.018)
        # Pots, sock, cups and jars.
        w.lathe([(0, 0), (.075, 0), (.08, .1), (.06, .16), (.05, .17), (0, .175)], steel, (-.33, -.22, .455), seg=16)
        w.tube([(-.27, -.22, .56), (-.2, -.23, .58), (-.17, -.24, .64)], [.016, .013, .01], steel, ring=6)
        w.lathe([(0, 0), (.06, 0), (.07, .12), (.06, .2), (.066, .21), (0, .215)], red, (-.14, -.2, .455), seg=16)
        for i, x in enumerate((.04, .15, .26, .37)):
            w.lathe([(0, .0), (.024, 0), (.04, .055), (.036, .055), (.02, .01)], cream(), (x, -.29, .455), seg=12)
            w.cyl(.033, .033, .008, paint('#6b3b26', bump=0), (x, -.29, .497), seg=12, r=0)
        for x, c in ((.1, '#f3b84c'), (.23, '#c8603f'), (.35, '#8fae62')):
            w.cyl(.042, .042, .1, paint(c, light='#ffe3a8', bump=.1), (x, -.16, .455), seg=12)
            w.cyl(.036, .03, .03, darkwood(), (x, -.16, .555), seg=12)
        # Shelf with tins.
        w.box(.8, .1, .025, wood(), (0, .25, .62), r=.008)
        for i in range(7):
            w.cyl(.038, .038, .09, (red, cream(), gold(), teal())[i % 4], (-.33 + i * .11, .25, .645), seg=12)
        # Awning: scalloped stripes.
        n = 9
        for i in range(n):
            x = -.52 + (i + .5) * 1.04 / n
            m = red if i % 2 == 0 else cream()
            pts = [(x, .36, 1.14), (x, .05, 1.1), (x, -.28, .98), (x, -.5, .86)]
            for a, b in zip(pts, pts[1:]):
                pass
            w.tube(pts, [.062, .062, .062, .062], m, ring=10, flat=.42, refine=4, piece=.55)
            w.ball(.06, m, (x, -.505, .83), (1, .35, 1.0), sub=2, piece=.55)
        w.box(1.1, .06, .05, darkwood(), (0, .36, 1.12), r=.02)
        # Sign.
        w.box(.74, .06, .27, paint('#8c4f35', light='#a86845', dark='#5e3327', grain=('X', 5, .4), bump=.2), (0, -.03, 1.2), (-6, 0, 0), r=.03)
        w.text('KOPI', .22, .018, paint('#ffe2a0', light='#fff2cc', bump=0, cavity=.2), (0, -.085, 1.34), (84, 0, 0))
        for x in (-.28, .28):
            w.cyl(.014, .014, .14, darkwood(), (x, -.02, 1.09), seg=6, r=0)
        lantern(w, (-.44, -.46, .86), .95)
        lantern(w, (.44, -.46, .86), .95)


def table_set(w):
    with w.at((-1.61, -1.5, T + .03), (0, 0, 15), .72):
        w.cyl(.022, .02, 1.0, darkwood(), seg=8, r=0)
        w.cyl(.2, .2, .03, wood(), (0, 0, .27), seg=24)
        # Parasol.
        for i in range(10):
            a = i / 10 * math.tau
            m = paint('#f28a3c', light='#ffab57', dark='#d96b2c', bump=.12) if i % 2 else cream()
            pts = []
            for t in range(5):
                r = .54 * (t / 4)
                z = 1.0 - .27 * (t / 4) ** 1.9
                pts.append((math.cos(a) * r, math.sin(a) * r, z))
            w.tube(pts, [.012, .05, .092, .13, .165], m, ring=10, flat=.12 if False else .16, refine=2, piece=.6)
        w.ball(.03, coral(), (0, 0, 1.02), sub=2)
        for a in (40, 165, 285):
            with w.at((math.cos(math.radians(a)) * .3, math.sin(math.radians(a)) * .3, 0)):
                w.cyl(.075, .085, .15, (coral(), teal(), coral())[a % 3], seg=14, r=.02)
        w.lathe([(0, 0), (.03, 0), (.045, .06), (.04, .06), (.02, .01)], cream(), (.07, -.05, .3), seg=12)
        w.cyl(.038, .038, .008, paint('#6b3b26', bump=0), (.07, -.05, .347), seg=12, r=0)
        w.cyl(.06, .06, .012, cream(), (-.08, .03, .3), seg=14)
        for dx in (-.02, .025):
            w.box(.06, .045, .025, gold(), (-.08 + dx, .03 + dx, .31), (0, 0, 30), r=.01)


def palm(w, x, y, h, lean=(.18, -.1), seed=0):
    bark = paint('#b98a63', light='#d9ac7e', dark='#7d5742', bump=.3, cavity=.8)
    pts = [(x + lean[0] * (t / 6) ** 2, y + lean[1] * (t / 6) ** 2, T + h * t / 6) for t in range(7)]
    w.tube(pts, [.085, .066, .06, .056, .052, .05, .055], bark, ring=10)
    for t in range(1, 14):
        f = t / 14
        w.torus(.063 - .008 * f, .009, bark, (x + lean[0] * f * f, y + lean[1] * f * f, T + h * f), seg=12, ring=5)
    top = Vector(pts[-1])
    g = paint('#7f9e47', light='#aec35a', dark='#567a3f', top='#a3ba55', bump=.15)
    for i in range(10):
        a = i / 10 * math.tau + seed
        L = .62 + .08 * (i % 3)
        up = .2 if i % 2 else .05
        spine = [top + Vector((math.cos(a) * L * f, math.sin(a) * L * f, up * math.sin(f * 2.4) - .42 * f * f)) for f in (0, .25, .5, .75, 1)]
        w.tube([tuple(p) for p in spine], [.02, .018, .014, .01, .005], g, ring=5, refine=3)
        side = Vector((-math.sin(a), math.cos(a), 0))
        for j in range(1, 11):
            f = j / 11
            k = min(int(f * 4), 3)
            p = spine[k].lerp(spine[k + 1], f * 4 - k)
            ln = .17 * math.sin(math.pi * (.18 + f * .75))
            for sg in (-1, 1):
                q = p + side * sg * ln + Vector((math.cos(a) * .06, math.sin(a) * .06, -.07 - .05 * f))
                w.tube([tuple(p), tuple(p.lerp(q, .55) + Vector((0, 0, .015))), tuple(q)], [.01, .02, .003], g, ring=4, flat=.4, refine=1)
    for i in range(4):
        a = i * 1.6 + seed
        w.ball(.05, paint('#c98b45', light='#e6ad5e', dark='#8b5a34'), top + Vector((math.cos(a) * .07, math.sin(a) * .07, -.05)), sub=2)


def jetty(w):
    y0 = -.38
    for i in range(13):
        x = -.86 + i * .15
        w.box(.138, .46, .05, wood(), (x, y0, T - .03 + w.rng.uniform(-.004, .006)), (0, 0, w.rng.uniform(-1.6, 1.6)), r=.014)
    for y in (y0 - .17, y0 + .17):
        w.box(1.95, .05, .07, darkwood(), (.02, y, T - .1), r=.012)
    for x in (-.4, .28, .94):
        for y in (y0 - .21, y0 + .21):
            w.cyl(.042, .038, .98, darkwood(), (x, y, .34), seg=10, r=.014)
            w.cyl(.05, .046, .03, cream(), (x, y, 1.31), seg=10)
            w.torus(.045, .011, paint('#e9d3a6', dark='#b7946a', bump=.2), (x, y, 1.18), seg=12, ring=6)
    # Life ring, crates, barrel and rope.
    for i in range(8):
        w.torus(.095, .034, coral() if i % 2 else cream(), (.28, y0 - .262, 1.13), (90, i * 45, 0), seg=5, arc=1 / 8 + .01, piece=.6)
    with w.at((-.34, -.37, T + .025), (0, 0, 14)):
        w.box(.25, .25, .22, wood(), r=.015)
        for dx in (-.1, 0, .1):
            w.box(.075, .27, .23, paint('#d89a62', light='#efb87d', dark='#a4653f', grain=('Z', 3, .4)), (dx, 0, 0), r=.01)
        w.box(.18, .18, .16, paint('#d89a62', light='#efb87d', dark='#a4653f', grain=('X', 3, .4)), (.02, .0, .235), (0, 0, 22), r=.014)
    w.lathe([(0, 0), (.085, 0), (.108, .12), (.085, .25), (0, .25)], wood(), (-.06, -.32, T + .025), seg=16)
    for z in (.06, .19):
        w.torus(.101, .009, black(), (-.06, -.32, T + .025 + z), seg=16, ring=5)
    for y in (-.8, -1.78):
        w.lathe([(.05, 0), (.045, .09), (.07, .12), (.07, .15), (0, .165)], coral(), (-.79, y, T + .09), seg=14)
    # Quay lamps.
    for x, y in ((-.16, .8), (.86, .78), (-.98, -1.86)):
        w.cyl(.05, .035, .06, black(), (x, y, T), seg=10)
        w.cyl(.018, .015, .74, black(), (x, y, T + .04), seg=8, r=0)
        w.ball(.062, paint('#ffd07a', glow=4.0), (x, y, T + .83), sub=2)
        w.cyl(.07, .02, .035, black(), (x, y, T + .87), seg=10)
        w.lights.append((w.frame @ Vector((x, y, T + .83)), .55))


def captain(w):
    """Captain Kopi himself, waving in front of his stall with a cup of kopi."""
    cloth = dict(bump=.35, bump_scale=55, cavity=.5)
    white = paint('#f8f1e4', light='#fffdf6', dark='#ddcfc0', **cloth)
    blue = paint('#2a66c8', light='#4b86e0', dark='#1d4a9c', **cloth)
    red = paint('#e2503f', light='#f07a5c', dark='#b93a34', bump=.15)
    colours = {
        '#f7f5ef': white, '#ffffff': white, '#0a63dd': blue, '#0a52c4': paint('#1f52ac', light='#3a71cf', dark='#173d85', **cloth),
        '#f6b595': paint('#f4b594', light='#fdccaf', dark='#de9576', bump=.12, cavity=.4), '#e58f72': paint('#e58f72', bump=0),
        '#ee6a68': paint('#ee7369', bump=0, cavity=.2), '#e5463f': red, '#f3c831': paint('#edbb33', light='#fbd75e', dark='#c48f2b', bump=.05),
        '#4aa3f5': paint('#5ba6ea', light='#86c2f6', bump=.1), '#b9dcff': paint('#b5d5f3', bump=.1), '#8f98a8': paint('#8f98a8', bump=0),
        '#0d1118': paint('#232a3a', light='#3b4560', bump=0, cavity=.2), '#0b1226': paint('#141a2c', bump=0, cavity=0, edge=0),
    }
    data = models()
    w.cyl(.265, .26, .1, wood(), (-.925, -1.335, T + .005), seg=48, r=.015)  # a little stand, level with the kerb
    w.detail = 2.5  # he is small but everyone looks at him first
    with w.at((-.94, -1.31, T + .108), (0, 0, 34), .35):
        for part in data['captain']:
            bm = shape(part)
            # The game draws both sides of loose cloth. Here only the front shows,
            # so the cap's side panels and the shirt have to face outwards.
            if any(e.is_boundary for e in bm.edges) and sum(f.normal.xy.dot(f.calc_center_median().xy) * f.calc_area() for f in bm.faces) < 0:
                bmesh.ops.reverse_faces(bm, faces=bm.faces)
                bm.normal_update()
            pile = part['pile']
            if pile:
                # The game grows fur here; in clay it is a thicker, lumpy coat.
                for v, n in [(v, v.normal.copy()) for v in bm.verts]:
                    v.co += n * pile * (.55 + .6 * noise.noise(v.co * 7) + .35 * noise.noise(v.co * 17))
            me = bpy.data.meshes.new('part')
            bm.transform(w.frame)
            bm.to_mesh(me)
            bm.free()
            size = max(max(part['points'][k::3]) - min(part['points'][k::3]) for k in range(3))
            # Only the dense coats need thinning; anything coarser shows facets.
            count, keep = len(me.polygons), 70 * len(me.polygons) ** .5 * max(.35, min(1, size / .4))
            if count > keep:
                o = bpy.data.objects.new('part', me)
                bpy.context.scene.collection.objects.link(o)
                o.modifiers.new('d', 'DECIMATE').ratio = keep / count
                me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
                bpy.data.objects.remove(o)
            w.add_mesh(me, colours[part['colour']], 180 if pile else 55, piece=.6)
        # A kopitiam cup and saucer balanced on his mitten.
        x, z, y = data['hand']
        with w.at((x, -y - .03, z + .13)):
            w.lathe([(0, 0), (.1, 0), (.2, .035), (.19, .045), (.1, .02), (0, .02)], white, seg=24)
            w.lathe([(0, .02), (.075, .02), (.09, .05), (.14, .19), (.125, .19), (.08, .06)], white, seg=20)
            w.torus(.132, .012, blue, (0, 0, .165), seg=20, ring=6)
            w.torus(.045, .016, white, (-.165, 0, .11), (90, 0, 0), seg=12, ring=6)
            w.cyl(.122, .122, .01, paint('#6b3b26', bump=0), (0, 0, .16), seg=20, r=0)
    w.detail = 1.0


def seaplane(w):
    w.part = 'plane'
    white = paint('#fbe9c9', light='#fff8e6', dark='#eacb9f', bump=.08, cavity=.5)
    red = coral()
    strut = paint('#8a5a45', light='#a9775c', bump=.1)
    with w.at((.62, -1.12, WATER), (0, 0, 196), 1.0):
        for y in (-.27, .27):
            w.tube([(-.5, y, .06), (-.3, y, .03), (.1, y, .02), (.42, y, .035), (.6, y, .09)], [.045, .085, .1, .085, .03], red, ring=14, refine=5)
            w.tube([(-.36, y, .115), (.1, y, .117), (.44, y, .115)], [.012, .02, .012], white, ring=6, flat=2.6, refine=3)
            for x0, x1 in ((-.18, -.12), (.26, .2)):
                w.tube([(x0, y, .1), (x1, y * .55, .36)], .018, strut, ring=8, refine=0)
        for x in (-.16, .24):
            w.tube([(x, -.27, .1), (x, .27, .1)], .013, strut, ring=6, refine=0)
        # Fuselage.
        w.tube([(-.82, 0, .56), (-.62, 0, .52), (-.3, 0, .47), (.05, 0, .45), (.35, 0, .45), (.52, 0, .45)], [.045, .09, .155, .2, .2, .17], white, ring=22, refine=6)
        w.tube([(-.7, 0, .54), (-.3, 0, .472), (.05, 0, .452), (.36, 0, .452), (.45, 0, .452)], [.066, .158, .2025, .203, .192], red, ring=22, flat=1.0, refine=6) if False else None
        for sg in (-1, 1):
            w.tube([(-.66, sg * .078, .535), (-.3, sg * .152, .48), (.05, sg * .197, .46), (.38, sg * .196, .46)], [.012, .024, .03, .028], red, ring=8, refine=5)
        # Engine cowl, spinner and propeller.
        w.lathe([(.0, 0), (.17, .0), (.2, .03), (.205, .1), (.18, .16), (.12, .17), (.1, .12), (0, .12)], red, (.46, 0, .45), (0, 90, 0), seg=24)
        for i in range(7):
            a = i / 7 * math.tau
            w.cyl(.03, .03, .05, black(), (.575, math.cos(a) * .09, .45 + math.sin(a) * .09), (0, 90, 0), seg=8)
        # Cockpit.
        w.ball(.15, paint('#6fa6b3', light='#c4e4df', dark='#3f6f86', bump=0, cavity=.2), (.16, 0, .6), (1.15, .82, .72), sub=3)
        for x in (.03, .16, .29):
            w.torus(.118 - .02 * abs(x - .16) * 6, .011, white, (x, 0, .605), (0, 90, 0), seg=20, ring=6)
        # Wings, tips, struts.
        w.box(.4, 1.64, .06, white, (.1, 0, .74), r=.03, seg=3, piece=.7)
        for sg in (-1, 1):
            w.box(.405, .2, .066, red, (.1, sg * .73, .737), r=.03, seg=3)
            w.tube([(.12, sg * .16, .4), (.12, sg * .54, .74)], .017, strut, ring=8, refine=0)
            w.tube([(-.02, sg * .16, .42), (-.02, sg * .54, .74)], .014, strut, ring=8, refine=0)
        for x in (.0, .2):
            w.cyl(.014, .014, .12, strut, (x, 0, .64), seg=6, r=0)
        # Tail.
        w.box(.22, .62, .04, white, (-.72, 0, .565), r=.018)
        for sg in (-1, 1):
            w.box(.225, .1, .045, red, (-.72, sg * .27, .563), r=.018)
        w.plate([(-.14, 0), (.13, 0), (.02, .17), (-.05, .27), (-.14, .27), (-.18, .18)], .045, red, (-.7, .022, .58), (90, 0, 0), r=.016)
        w.ball(.03, gold(), (-.77, 0, .75), (1, .9, 1), sub=2)
    # The propeller spins on its own.
    w.part = 'prop'
    with w.at((.62, -1.12, WATER), (0, 0, 196), 1.0):
        w.ball(.05, gold(), (.65, 0, .45), (1.3, 1, 1), sub=2)
        for a in (20, 140, 260):
            with w.at((.655, 0, .45), (a, 0, 0)):
                w.box(.018, .06, .27, darkwood(), (0, 0, .02), (0, 0, 24), r=.008)
                w.box(.02, .06, .05, gold(), (0, 0, .245), (0, 0, 24), r=.008)
    w.part = 'static'


def afloat(w):
    """Lily pads and a little bumboat."""
    pad = paint('#a3b552', light='#c8d06a', dark='#7a9147', bump=.2, cavity=.3)
    pink = paint('#f3a08c', light='#fdc9b2', dark='#dd7a70', bump=.05)
    w.part = 'pads'
    for x, y, r in ((-.42, -1.62, .15), (-.18, -1.8, .11), (-.52, -1.32, .1), (1.62, -1.72, .14), (1.8, -1.48, .09), (1.72, .28, .13), (1.46, .4, .09)):
        a0 = w.rng.uniform(0, 6)
        out = [(0, 0)] + [(math.cos(a0 + t / 18 * 5.6) * r, math.sin(a0 + t / 18 * 5.6) * r) for t in range(19)]
        w.plate(out, .018, pad, (x, y, WATER + .002), r=.006)
    for x, y in ((-.4, -1.6), (1.6, -1.7)):
        for k, (n, r, h) in enumerate(((7, .062, .05), (5, .036, .075))):
            for i in range(n):
                a = i / n * math.tau + k * .4
                w.tube([(x, y, WATER + .02), (x + math.cos(a) * r, y + math.sin(a) * r, WATER + .045), (x + math.cos(a) * r * 1.25, y + math.sin(a) * r * 1.25, WATER + .03 + h)], [.012, .022, .004], pink, ring=6, flat=.5, refine=2)
        w.ball(.016, gold(), (x, y, WATER + .06), sub=1)
    w.part = 'boat'
    with w.at((1.5, -.02, WATER), (0, 0, 74), .9):
        hull = []
        for t in range(9):
            f = t / 8
            hull.append(((-.42 + .84 * f), 0, .04 + .12 * abs(2 * f - 1) ** 2.4))
        w.tube(hull, [.03, .1, .135, .15, .155, .15, .135, .1, .035], paint('#5f9ba0', light='#8fc0bf', dark='#427583', bump=.1), ring=14, flat=1.15, refine=2)
        w.tube([(p[0], .0, p[2] + .075) for p in hull], [.02, .085, .12, .135, .14, .135, .12, .085, .02], wood(), ring=10, flat=1.0, refine=2) if False else None
        for sg in (-1, 1):
            w.tube([(p[0], sg * q, p[2] + .1) for p, q in zip(hull, (.0, .085, .13, .15, .155, .15, .13, .085, .0))], .02, coral(), ring=6, refine=2)
        w.box(.36, .22, .03, wood(), (0, 0, .15), r=.01)
        for x in (-.15, .15):
            for y in (-.09, .09):
                w.cyl(.011, .011, .2, darkwood(), (x, y, .17), seg=6, r=0)
        w.tube([(0, -.15, .36), (0, -.08, .42), (0, 0, .445), (0, .08, .42), (0, .15, .36)], .02, gold(), ring=6, refine=3) if False else None
        for i in range(6):
            w.tube([(-.2 + i * .08, -.16, .36), (-.2 + i * .08, -.08, .425), (-.2 + i * .08, 0, .445), (-.2 + i * .08, .08, .425), (-.2 + i * .08, .16, .36)], .044, paint('#e8b65b', light='#ffd98a', dark='#b98339', bump=.25), ring=8, flat=.4, refine=2)
        for sg in (-1, 1):
            w.ball(.03, cream(), (.33, sg * .095, .12), (1, .5, 1), sub=2)
            w.ball(.015, black(), (.34, sg * .108, .12), (1, .5, 1), sub=1)
    w.part = 'static'


def small_things(w):
    stem = leaf()
    clear = lambda x, y: math.hypot(x - MERLION[0], y - MERLION[1]) > .88  # nothing grows through the plinth
    for _ in range(26):
        x, y = w.rng.choice([(w.rng.uniform(-1.9, -1.55), w.rng.uniform(1.2, 1.9)), (w.rng.uniform(-1.92, -1.72), w.rng.uniform(-.1, .9)), (w.rng.uniform(-.75, -.4), w.rng.uniform(1.6, 1.9)), (w.rng.uniform(1.74, 1.92), w.rng.uniform(1.0, 1.9))])
        if clear(x, y):
            flower(w, (x, y, T + .06), w.rng.choice([paint('#f7957f', bump=0), paint('#fff0cf', bump=0), paint('#ffc94d', bump=0)]), gold(), stem, h=w.rng.uniform(.06, .12), s=.028)
    for _ in range(26):
        x, y = w.rng.choice([(w.rng.uniform(-1.92, -1.5), w.rng.uniform(1.4, 1.92)), (w.rng.uniform(-1.93, -1.8), w.rng.uniform(-1.9, 1.2)), (w.rng.uniform(1.76, 1.93), w.rng.uniform(.8, 1.9))])
        if clear(x, y):
            tufts(w, (x, y, T + .02), leaf(), n=5, h=.12)
    # A gull on the jetty post and one on the awning.
    white = cream()
    for loc, rot in (((.94, -.59, 1.36), 200), ((-.98, 1.0 - 1.95, 1.17 + .0), 0)):
        if rot == 0:
            continue
        with w.at(loc, (0, 0, rot), 1.1):
            w.ball(.06, white, (0, 0, .06), (1.35, .85, .85), sub=2)
            w.ball(.038, white, (.065, 0, .12), sub=2)
            w.cyl(.012, .002, .045, gold(), (.098, 0, .118), (0, 95, 0), seg=6, r=0)
            for sg in (-1, 1):
                w.ball(.045, paint('#a9b3b5', light='#c9cfca'), (-.015, sg * .042, .07), (1.5, .35, .7), sub=2)
                w.ball(.007, black(), (.088, sg * .026, .128), sub=1)
            w.box(.05, .05, .012, white, (-.09, 0, .05), r=.004)
    # Flag.
    with w.at((-1.86, -.95, T)):
        w.cyl(.014, .012, 1.05, darkwood(), seg=8, r=0)
        w.ball(.022, gold(), (0, 0, 1.06), sub=2)
        for z, m in ((.92, coral()), (.8, cream())):
            w.tube([(0.01, 0, z), (.1, -.025, z + .012), (.2, .01, z - .006), (.32, -.02, z + .01)], [.06, .06, .06, .06], m, ring=8, flat=.12, refine=4, piece=.6) if False else \
                w.box(.3, .015, .12, m, (.16, 0, z - .06), (0, 0, -8), r=.006, piece=.6)


def build():
    w = World(11)
    base(w)
    seabed(w)
    merlion(w)
    skyline(w)
    stall(w)
    table_set(w)
    palm(w, -1.8, -1.8, 1.35, lean=(.12, -.05), seed=.4)
    jetty(w)
    captain(w)
    seaplane(w)
    afloat(w)
    small_things(w)
    w.water = WATER_BOX
    w.pivots = {'plane': (.62, -1.12, WATER), 'prop': None, 'boat': (1.5, -.02, WATER), 'pads': (0, 0, WATER)}
    w.prop_axis = ((.62, -1.12, WATER), 196, (.655, 0, .45))
    return w
