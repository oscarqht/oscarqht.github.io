"""Captain Kopi: Revenge of the Sip. Sirocco banks past the armoured warship
Bardiche, high above the city planet Tessera. Both ships are the game's own
models, copied out by revenge-of-the-sip-models.mjs, and stand on brass rods
like any model aircraft. The planet is half a globe. As in the game, it is
covered in ring cities, with roads of light between them."""
import gzip
import json
import math
import os

import bmesh
from mathutils import Matrix, Vector

from kit import World, paint

GLOBE = 1.88  # radius of the planet
SIROCCO = (.9, -1.0, 2.2)
BARDICHE = (-.22, .33, 2.95)
RODS = ((-.47, -.37), (.03, 1.03))

road = lambda: paint('#4f4f61', light='#646374', dark='#3e3e50', var=.6, bump=.3, bump_scale=18, cavity=.6)
cream = lambda: paint('#ecdcbd', light='#fbeed3', dark='#cfb793', bump=.15)
brass = lambda: paint('#cf9c4c', light='#eabf6c', dark='#a47234', bump=.05, cavity=.25)
gold = lambda: paint('#ffb648', glow=2.6)
ice = lambda: paint('#8fc6ff', glow=2.4)
coral = lambda: paint('#dd5138', light='#f0704a', dark='#b83d33', bump=.12)

BLOCKS = [('#8d91a6', '#a9acbd', '#6d7188'), ('#a6a4b0', '#c0bdc4', '#87859a'), ('#cdc2b2', '#e4dac8', '#aa9d92'), ('#e4d4b7', '#f6e9cf', '#c2ab8c'),
          ('#757b93', '#9096ac', '#5b6079'), ('#bd8d6e', '#d6a884', '#976a56'), ('#9eabb8', '#bac5cd', '#7e8b9d'), ('#d8b48b', '#ecd0a9', '#b28b69')]
DECKS = [('#6b6e84', '#83869b', '#53566c'), ('#80839a', '#9a9db1', '#666980'), ('#585b71', '#6d7086', '#454860')]
block = lambda i: paint(BLOCKS[i][0], light=BLOCKS[i][1], dark=BLOCKS[i][2], bump=.22, bump_scale=20, cavity=.7, edge=.3)
deck = lambda i: paint(DECKS[i][0], light=DECKS[i][1], dark=DECKS[i][2], bump=.25, bump_scale=20, cavity=.8, edge=.35)
SLATES, SANDS = (0, 4, 4, 6, 4), (2, 2, 7, 5, 1)

# The game's paints, warmed up a little for clay.
CLAY = {
    'bone': ('#f4e6c9', '#fff4dd', '#d9c39d'), 'chalk': ('#d6cdbf', '#e9e1d3', '#b3a798'), 'red': ('#dd4a34', '#f0693f', '#b53430'), 'slate': ('#4c4d5e', '#616275', '#3a3a49'),
    'dusk': ('#7f808f', '#9899a6', '#626373'), 'steel': ('#bfb6a9', '#d6cec1', '#968d84'), 'gun': ('#686570', '#807d88', '#514e59'), 'ink': ('#3a3842', '#4b4954', '#2b2932'),
    'saffron': ('#f0a63c', '#ffc25c', '#c98230'), 'lagoon': ('#4f98a3', '#74b8bd', '#3a7583'),
}
IRON = {
    'silver': ('#b2b0c1', '#cbc8d6', '#8f8d9c'), 'ash': ('#757a94', '#8f93ab', '#5a5f78'), 'steel': ('#8c8fa5', '#a5a7bb', '#6d7087'), 'plate': ('#5c637f', '#737a97', '#474d67'),
    'iron': ('#464b63', '#5a607a', '#363a4f'), 'oxide': ('#37528a', '#4b6aa5', '#2a3e6a'), 'blue': ('#2a60c6', '#4a84e4', '#20499a'), 'armour': ('#7e839d', '#979bb3', '#636781'),
    'gun': ('#3a3e53', '#4d5168', '#2c2f40'), 'soot': ('#2f3145', '#404256', '#232536'),
}

# The game's plans: ring roads as shares of the radius, how bright each road is
# and how busy each belt between them, from the core outward.
PLANS = {
    'target': ((.10, .32, .55, .80), (.9, .7, 1, .6), (1.6, .3, .9, .2, .7)),
    'eye': ((.07, .45, .54, .93), (.7, 1, .8, .9), (1.8, .12, 1.2, .1, .9)),
    'crater': ((.05, .62, .72, .94), (0, 1, .5, .8), (0, 0, 1.3, .35, 1.1)),
    'dense': ((.16, .40, .66, .84), (1, .8, .9, .8), (1.4, 1.0, .6, 1.1, .8)),
    'rim': ((.09, .28, .86, .94), (.8, .5, .9, 1), (1.5, .5, .06, .9, 1.2)),
}


# ---------------------------------------------------------------- the globe

class Ring:
    """A round piece of the planet: its centre, and its radius as an angle."""

    def __init__(self, c, r, plan=None, cool=False):
        self.c, self.r, self.plan, self.cool = Vector(c).normalized(), r, plan, cool
        self.a = self.c.orthogonal().normalized()
        self.b = self.c.cross(self.a)

    def at(self, r, turn, h=0):
        out = self.a * math.cos(turn) + self.b * math.sin(turn)
        return (self.c * math.cos(r) + out * math.sin(r)) * (GLOBE + h)


def sweep(w, ring, profile, mat, a=0, b=math.tau, piece=None, step=.085, smooth=38):
    """Turn a cross-section of (angle from the centre, height) round a ring's
    centre, so walls, roofs and roads all bend with the planet."""
    whole = b - a > math.tau - 1e-6
    wide = max(math.sin(r) for r, _ in profile) * GLOBE
    n = max(10 if whole else 1, math.ceil((b - a) * wide / step))
    bm = bmesh.new()
    rows = []
    for i in range(n + (not whole)):
        t = a + (b - a) * i / n
        rows.append([bm.verts.new(ring.at(r, t, h)) for r, h in profile])
    for i in range(n):
        p, q = rows[i], rows[(i + 1) % len(rows)]
        for j in range(len(profile) - 1):
            if profile[j][0] < 1e-6 and profile[j + 1][0] < 1e-6:
                continue
            bm.faces.new((p[j], p[j + 1], q[j + 1], q[j]))
    if not whole and len(profile) > 3:
        bm.faces.new(rows[-1])
        bm.faces.new(rows[0][::-1])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    w.add_bm(bm, mat, piece=piece, smooth=smooth)


def wall(w, ring, r0, r1, h, mat, a=0, b=math.tau, soft=.006, **k):
    """A block bent round the centre, with softened upper edges."""
    s = min(soft / GLOBE, (r1 - r0) * .3)
    sweep(w, ring, [(r0, -.01), (r0, h - s * GLOBE), (r0 + s, h), (r1 - s, h), (r1, h - s * GLOBE), (r1, -.01)], mat, a, b, **k)


def drum(w, ring, r, h, mat, base=-.01, soft=.006, dome=0, **k):
    """A round tower, flat or domed on top."""
    s = min(soft / GLOBE, r * .3)
    top = [(0, h + dome), (r * .5, h + dome * .8), (r * .84, h + dome * .4)] if dome else [(0, h)]
    sweep(w, ring, [*top, (r - s, h), (r, h - s * GLOBE), (r, base)], mat, **k)


def line(w, ring, r, wide, mat, a=0, b=math.tau, lift=.006):
    s = wide / 2 / GLOBE
    sweep(w, ring, [(r - s, lift), (r + s, lift)], mat, a, b, piece=.5)


def lit(w, ring, r, h0, h1, mat, a=0, b=math.tau, inside=False):
    """A row of windows round a wall: a bright strip just off its face."""
    d = -.0022 / GLOBE if inside else .0022 / GLOBE
    sweep(w, ring, [(r + d, h0), (r + d, h1)] if inside else [(r + d, h1), (r + d, h0)], mat, a, b, piece=.5)


def spoke(w, ring, turn, r0, r1, wide, mat, lift=.006):
    n = max(1, math.ceil((r1 - r0) * GLOBE / .1))
    bm = bmesh.new()
    rows = []
    for i in range(n + 1):
        r = r0 + (r1 - r0) * i / n
        d = wide / 2 / (GLOBE * math.sin(r))
        rows.append((bm.verts.new(ring.at(r, turn - d, lift)), bm.verts.new(ring.at(r, turn + d, lift))))
    for (p, q), (s, t) in zip(rows, rows[1:]):
        bm.faces.new((p, s, t, q))
    w.add_bm(bm, mat, piece=.5)


def highway(w, a, b, wide, mat, dash=.1):
    """A road of light along the shortest way between two points."""
    a, b = a.normalized(), b.normalized()
    axis = a.cross(b).normalized()
    far = a.angle(b)
    n = max(1, round(far * GLOBE / dash))
    at = lambda f, side: (Matrix.Rotation(far * f, 3, axis) @ a + axis * side * wide / 2 / GLOBE) * (GLOBE + .006)
    for i in range(n):
        p, q = (i + .06) / n, (i + .86) / n
        bm = bmesh.new()
        bm.faces.new([bm.verts.new(v) for v in (at(p, -1), at(q, -1), at(q, 1), at(p, 1))])
        w.add_bm(bm, mat, piece=.5)


# ---------------------------------------------------------------- the cities

def heading(aside, up):
    """A direction, in degrees to the right of the viewer at rest and up."""
    az, el = math.radians(aside - 54.5), math.radians(up)
    return Vector((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)))


def on_globe(x, y):
    return Vector((x, y, math.sqrt(GLOBE ** 2 - x * x - y * y)))


def spire(w, ring, r, h, light):
    """The core of a city: a stepped round tower with a lit gallery a step."""
    z = 0
    for i, (f, k) in enumerate(((.42, 1), (.32, .72), (.26, .46))):
        drum(w, ring, r * k, z + h * f, block((3, 1, 3)[i]), base=z - .01, step=.05)
        z += h * f
        lit(w, ring, r * k, z - h * f * .45, z - h * f * .45 + .014, light)
    drum(w, ring, r * .2, z + h * .32, brass(), base=z - .01, soft=.002)


def city(w, ring, rod=False):
    """A ring city: belts of curved blocks between ring roads, and spokes."""
    rng, R = w.rng, ring.r
    radii, roads, busy = PLANS[ring.plan]
    glow = ice() if ring.cool else gold()
    low = math.asin(ring.c.z) - R  # towers near the rim stay inside the base
    room = 1 if low > .35 else .55
    drum(w, ring, R * 1.0, .012, deck(rng.choice((0, 2))), soft=.004)  # smooth ground to build on
    wall(w, ring, R * .985, R * 1.0 + .014, .034, cream(), piece=.6)
    edges = [0, *radii, .97]
    big = R > .17
    warm = rng.random() < .5
    for k in range(5):
        lo, hi = edges[k] * R, edges[k + 1] * R
        if k == 0:
            continue
        lo, hi = lo + .011, hi - .011
        if hi - lo < .012:
            continue
        ids = SANDS if (k % 2 == 0) == warm else SLATES
        if busy[k] < .25:
            # An open belt: one plain plate, scored with a thin inner ring.
            wall(w, ring, lo, hi, .021, block(ids[1]), piece=.5)
            if hi - lo > .05:
                line(w, ring, (lo + hi) / 2, .011, coral(), lift=.0235)
            continue
        rows = max(1, round((hi - lo) / (.05 if big else .036)))
        for row in range(rows):
            r0, r1 = lo + (hi - lo) * row / rows, lo + (hi - lo) * (row + 1) / rows - (.005 if row < rows - 1 else 0)
            around = math.tau * math.sin((r0 + r1) / 2) * GLOBE
            t = start = rng.uniform(0, math.tau)
            while t < start + math.tau - 1e-4:
                run = rng.uniform(.07, .27) / around * math.tau
                left = start + math.tau - t
                run = left if left < run * 1.5 else run
                gap = .011 / around * math.tau
                h = .026 + (.018 + .1 * rng.random() ** 2.2) * min(1.25, busy[k]) * room * (1 if big else .75)
                wall(w, ring, r0, r1, h, block(rng.choice(ids)), t + gap / 2, t + run - gap / 2, soft=.005)
                if h > .05 and rng.random() < .62:
                    f = h * rng.uniform(.5, .74)
                    lit(w, ring, r1, f, f + .009, glow, t + gap * 2, t + run - gap * 2)
                    lit(w, ring, r0, f, f + .009, glow, t + gap * 2, t + run - gap * 2, inside=True)
                t += run
    # Ring roads, dark along an arc here and there.
    for q, bright in zip(radii, roads):
        if bright < .05 or q * R < .02:
            continue
        arcs = rng.randrange(5, 11)
        turn = rng.uniform(0, 1)
        for i in range(arcs):
            if rng.random() < .1:
                continue
            line(w, ring, q * R, .022 if big else .015, glow, (i + turn) / arcs * math.tau, (i + turn + .93) / arcs * math.tau, lift=.0155)
    if big:
        n = rng.choice((6, 8, 8, 12)) if R > .25 else rng.choice((4, 6))
        for i in range(n):
            spoke(w, ring, i / n * math.tau + .2, radii[1] * R, R * .97, .014, glow, lift=.0165)
    core = radii[0] * R
    if ring.plan == 'crater':
        wall(w, ring, R * .5, R * .58, .05, block(5), piece=.4)
        drum(w, ring, R * .46, .017, road(), soft=.002)
        for q in (.16, .32):
            line(w, ring, R * q, .012, glow, lift=.0195)
    elif rod:
        wall(w, ring, core * .5 + .012, core + .02, .05, cream())
    else:
        spire(w, ring, max(core * .8, .02), (.16 + R * .42) * (room + .1 if room < 1 else 1), glow)
    w.lights.append((ring.at(R * .5, 4.0, .13), .42 + R * .5))


def hamlet(w, ring):
    """The smallest places: one round building each, and no two alike."""
    rng, r = w.rng, ring.r
    kind, a, b = rng.random(), rng.choice(SLATES), rng.choice(SANDS)
    if rng.random() < .4:
        a, b = b, a
    room = .6 if math.asin(ring.c.z) < .35 else 1
    h = rng.uniform(.03, .1) * room
    glow = gold() if rng.random() < .85 else ice()
    if r > .055:
        # A ring of blocks round a tower.
        wall(w, ring, r * .7, r, h * .5 + .012, block(a))
        line(w, ring, r * .58, .012, glow)
        drum(w, ring, r * .44, h + .035, block(b))
        lit(w, ring, r * .44, h * .6, h * .6 + .011, glow)
        if kind < .4:
            drum(w, ring, r * .24, h + .07, cream(), base=h)
    elif kind < .4:
        drum(w, ring, r, h * .6, block(a))
        drum(w, ring, r * .6, h * 1.15 + .012, block(b), base=h * .5)
        if r > .03:
            lit(w, ring, r * .6, h * .78, h * .78 + .009, glow)
    elif kind < .62:
        drum(w, ring, r, h * .4 + .01, block(a), dome=r * GLOBE * .55)
    elif kind < .8 and r > .028:
        wall(w, ring, r * .55, r, h * .5 + .012, block(a))
        drum(w, ring, r * .32, .012, glow, soft=.002, piece=.5)
    else:
        drum(w, ring, r, h + .012, block(a))
        if r > .03:
            lit(w, ring, r, h * .55, h * .55 + .009, glow)


def planet(w):
    # The globe itself, and the ring it was cut along.
    w.detail = .55
    ring = Ring((0, 0, 1), 1)
    steps = 34
    sweep(w, ring, [(i / steps * math.pi / 2, 0) for i in range(steps + 1)], road(), step=.11, smooth=180, piece=.5)
    w.detail = .8
    w.lathe([(1.86, 0), (1.93, 0), (1.945, .012), (1.945, .036), (1.93, .048), (1.86, .052)], deck(2), seg=96)
    w.detail = 1.0

    rings = []
    away = lambda c, r: min([q.c.angle(c) - q.r - r for q in rings] or [9])
    # The rods stand in the cores of three cities.
    cities = [Ring(on_globe(*SIROCCO[:2]), .13, 'eye'), Ring(on_globe(*RODS[0]), .12, 'eye', True), Ring(on_globe(*RODS[1]), .13, 'target')]
    rings += cities
    for aside, up, r, plan, cool in (
            (-36, 34, .38, 'dense', False), (46, 30, .33, 'target', True), (2, 17, .2, 'rim', False), (96, 44, .29, 'eye', False), (148, 23, .27, 'target', False),
            (-162, 33, .34, 'dense', True), (-104, 25, .29, 'rim', False), (-78, 62, .2, 'crater', False), (62, 68, .19, 'crater', False), (84, 13, .15, 'eye', False),
            (-68, 11, .13, 'target', True), (22, 9, .1, 'target', False), (-14, 9, .1, 'eye', False), (180, 60, .17, 'eye', False)):
        c = heading(aside, up)
        r = min(r, away(c, 0) - .03, math.radians(up) - .045)
        if r > .07:
            q = Ring(c, r, plan, cool)
            rings.append(q)
            cities.append(q)
    for tries, lo, hi in ((500, .1, .15), (900, .062, .092)):
        for _ in range(tries):
            c = heading(w.rng.uniform(0, 360), math.degrees(math.asin(w.rng.uniform(.06, 1))))
            r = w.rng.uniform(lo, hi)
            if away(c, r) > .022 and math.asin(c.z) - r > .045:
                q = Ring(c, r, w.rng.choice(('target', 'eye', 'dense', 'rim')), w.rng.random() < .25)
                rings.append(q)
                if r >= .1:
                    cities.append(q)

    # Roads join neighbours unless a third city lies between them.
    ways = []
    for i, p in enumerate(cities):
        for q in cities[i + 1:]:
            far = p.c.angle(q.c)
            middle = (p.c + q.c).normalized()
            if far > 1.05 or any(k not in (p, q) and k.c.angle(middle) < far / 2 for k in cities) or far - p.r - q.r < .03:
                continue
            axis = p.c.cross(q.c).normalized()
            a, b = Matrix.Rotation(p.r + .012, 3, axis) @ p.c, Matrix.Rotation(-q.r - .012, 3, axis) @ q.c
            path = [Matrix.Rotation(a.angle(b) * f / 24, 3, axis) @ a for f in range(25)]
            if any(k.c.angle(v) < k.r + .012 for k in rings if k not in (p, q) for v in path):
                continue
            ways.append(path)
            highway(w, a, b, .024 if min(p.r, q.r) > .16 else .017, gold())
    clear = lambda c, r: all(v.angle(c) > r + .02 for path in ways for v in path[::2])
    for tries, lo, hi in ((2500, .036, .055), (7000, .017, .032)):
        for _ in range(tries):
            c = heading(w.rng.uniform(0, 360), math.degrees(math.asin(w.rng.uniform(.045, 1))))
            r = w.rng.uniform(lo, hi)
            if away(c, r) > .009 and math.asin(c.z) - r > .034 and clear(c, r):
                rings.append(Ring(c, r))
    for q in rings:
        if q in cities:
            city(w, q, rod=q in cities[:3])
        else:
            hamlet(w, q)
    print('PLANET', len(cities), 'cities', len(rings) - len(cities), 'hamlets', len(ways), 'roads', [round(q.r, 2) for q in cities[:17]])


# ---------------------------------------------------------------- the sky

def clay(name, paints=CLAY):
    base, light, dark = paints[name]
    return paint(base, light=light, dark=dark, var=.45, bump=.14, bump_scale=26, cavity=.6, edge=.3)


def models():
    with gzip.open(os.path.join(os.path.dirname(__file__), 'revenge-of-the-sip-models.json.gz')) as f:
        return json.load(f)


# The game counts in metres with y up and the nose towards -z.
GAME = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))


def rotate(axis, degrees):
    return Matrix.Rotation(math.radians(degrees), 4, axis)


def ship(w, model, scale, loc, heading, pitch, roll, finish):
    """Set down a ship and leave its frame in place, for more parts in metres."""
    old = w.frame
    w.frame = Matrix.Translation(loc) @ rotate('Z', heading) @ rotate('X', pitch) @ rotate('Y', roll) @ Matrix.Scale(scale, 4) @ GAME
    for piece in model['pieces']:
        shade = w.rng.random()
        P = piece['points']
        for tint, faces in piece['faces'].items():
            mat = finish(piece, tint)
            if not mat:
                continue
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
            w.add_bm(bm, mat, smooth=40, piece=shade)
    return old


def rod(w, x, y, z0, z1, r=.02):
    w.cyl(r, r, z1 - z0, brass(), (x, y, z0), seg=14, r=.004)


def bardiche(w, model):
    def finish(piece, tint):
        if piece['kind'] == 'light':
            if piece['size'] < 2.4:
                return None
            return paint('#ff9442', glow=4.5) if tint == 'exhaust' else paint('#ffdf9e', glow=3) if tint == 'lamp' else paint('#7fb4ff', glow=2)
        return clay(tint, IRON)
    w.detail = 1.15
    old = ship(w, model, .0073, BARDICHE, 160, 2.5, -3, finish)
    s = model['sockets']
    for side in (-1, 1):  # sturdier gun barrels than the game's
        for name in ('gun', 'gunInner'):
            x, y, z = s[name + ('R' if side > 0 else 'L')]
            w.tube([(x, y - 4.2, z + 17), (x, y, z)], 1.55, clay('soot', IRON), ring=8, refine=0)
    w.lathe([(19, -22), (18, 4), (13, 17), (6, 28), (0, 33)], paint('#ffa050', glow=1.7), s['engine'], seg=24, smooth=180)
    w.frame = old
    for x, y in RODS:
        rod(w, x, y, on_globe(x, y).z - .03, BARDICHE[2] - .05, .026)
    w.detail = 1.0


def sirocco(w, model):
    def finish(piece, tint):
        if piece['kind'] == 'light':
            return paint('#8fd2ff', glow=3.2) if piece['size'] > .3 else None
        if piece['kind'] == 'glass':
            return paint('#4f93a6', light='#7fc0c8', dark='#35687e', top='#8fcdd2', bump=0, cavity=.2, edge=.1)
        if piece['kind'] == 'mech' and tint == 'chalk':
            tint = 'dusk'
        return clay(tint)
    rod(w, SIROCCO[0], SIROCCO[1], on_globe(*SIROCCO[:2]).z - .03, SIROCCO[2] - .02, .02)
    w.part, w.detail = 'plane', 2.1
    old = ship(w, model, .117, SIROCCO, -99.5, 5, 21, finish)
    s = model['sockets']
    for name, (x, y, z) in s.items():
        if name.startswith('gun'):
            w.tube([(x, y, z + 4.2), (x, y, z + .35), (x, y, z)], [.125, .125, .16], clay('slate'), ring=8, refine=0)
        elif name.startswith('engine'):
            w.lathe([(.46, -.6), (.44, .1), (.33, .9), (.16, 1.7), (0, 2.2)], paint('#8ccfff', glow=2.3), (x, y, z), seg=14, smooth=180)
    w.frame = old
    w.part, w.detail = 'static', 1.0


def build():
    w = World(23)
    planet(w)
    ships = models()
    bardiche(w, ships['bardiche'])
    sirocco(w, ships['sirocco'])
    w.water = None  # Tessera has no seas
    w.pivots = {'plane': SIROCCO}
    return w
