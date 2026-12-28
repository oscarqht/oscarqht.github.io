"""Little Wander: a mossy forest with a lantern path, a waterfall and a pond.
The small purple triangle from the game is out for a walk."""
import math

import bmesh
import bpy
from mathutils import Vector, noise

from kit import World, canopy, fbm, flower, lantern, mushroom, paint, rock, smoothstep, tufts, lin

T = 1.08
WATER = 0.9
WATER_BOX = (-0.42, 1.955, -1.955, 1.42, 0.3, WATER)
PATH = [(-2.0, -1.3), (-1.4, -1.12), (-0.85, -0.72), (-0.35, -0.22), (0.12, 0.2), (0.62, 0.36), (1.1, 0.5), (1.38, 0.86), (1.4, 1.22)]
STREAM = [(0.42, 1.36), (0.44, 0.95), (0.58, 0.4), (0.86, -0.1), (1.05, -0.6)]

honey = lambda: paint('#e6a745', light='#f8c257', dark='#cd8f3f', top='#facb5e', under='#ae7a40', var=.6, scale=2.6, bump=.65, bump_scale=11, cavity=.75, edge=.12, top_range=(-.05, .8))
peach = lambda: paint('#ea8458', light='#f7a877', dark='#cf6547', top='#f9ab78', under='#a84f3f', var=.6, scale=3, bump=.6, bump_scale=13, cavity=.75, edge=.12, top_range=(-.05, .8))
olive = lambda: paint('#9fae4d', light='#bccb62', dark='#7b9144', top='#c0cc64', under='#5f7440', var=.6, scale=3.4, bump=.6, bump_scale=14, cavity=.75, top_range=(-.05, .8))
fir = lambda: paint('#6f9058', light='#8fae62', dark='#4f7350', top='#a2ba66', under='#42604a', var=.6, scale=4, bump=.5, bump_scale=20, cavity=.8)
leaf = lambda: paint('#8aa64c', light='#aec45f', dark='#648446', var=.5, bump=.25)
bark = lambda: paint('#8e6248', light='#ad7f60', dark='#5f4238', bump=.6, bump_scale=9, cavity=.8)
wood = lambda: paint('#c48258', light='#dc9f70', dark='#94583d', grain=('X', 2.4, .45), bump=.3, bump_scale=22)
darkwood = lambda: paint('#80523b', light='#9b694d', dark='#5a3a30', grain=('Z', 3, .4), bump=.3, bump_scale=18)
stone = lambda: paint('#a3938a', light='#c4b5a3', dark='#776972', top='#b9ab97', under='#5c4f5a', var=.7, bump=.45, bump_scale=10, cavity=.85, edge=.3)
cliff = lambda: paint('#85756f', light='#a5938a', dark='#64565e', top='#a9b45e', under='#51444f', var=.7, bump=.5, bump_scale=8, cavity=.85, edge=.3)
cream = lambda: paint('#f7e6c6', light='#fff5dc', dark='#e2c9a0', bump=.12)
coral = lambda: paint('#e8623f', light='#f98149', dark='#c94b38', bump=.12)
black = lambda: paint('#33262a', bump=0, cavity=.2)


def seg_dist(p, line):
    best, at = 9, 0
    q = Vector(p)
    for i, (a, b) in enumerate(zip(line, line[1:])):
        a, b = Vector(a), Vector(b)
        t = max(0, min(1, (q - a).dot(b - a) / (b - a).length_squared))
        d = (q - a - (b - a) * t).length
        if d < best:
            best, at = d, i + t
    return best, at


def pond(x, y):
    """Below 1 inside the pond."""
    return math.hypot((x - 1.3) / 1.2, (y + 1.2) / 1.12) + .07 * noise.noise(Vector((x * 1.6, y * 1.6, 3)))


def height(x, y, raw=False):
    n = noise.noise(Vector((x * .9, y * .9, 1.5)))
    h = T + .05 * n + .03 * noise.noise(Vector((x * 2.6, y * 2.6, 9)))
    h += .34 * smoothstep(-.35, -1.5, x) * smoothstep(-.1, 1.3, y)          # hill under the big tree
    ledge = 1.3 + .07 * noise.noise(Vector((x * 2.2, 0, 4)))
    up = smoothstep(ledge - .05, ledge + .07, y) * smoothstep(-.75, -.45, x)
    h = max(h, T + .72 * up)                                                # cliff behind the waterfall
    d, _ = seg_dist((x, y), PATH)
    h -= .035 * smoothstep(.24, .1, d) * (1 - up)
    s, _ = seg_dist((x, y), STREAM)
    if y < ledge:
        h = min(h, h + (.66 - h) * smoothstep(.27, .1, s))
        h = min(h, h + (.42 - h) * smoothstep(1.04, .74, pond(x, y)))
    else:
        h -= .09 * smoothstep(.2, .08, abs(x - .42))
    e = 2 - max(abs(x), abs(y))
    return h - .1 * max(0, 1 - e / .16) ** 2


def terrain(w):
    n = 150
    R = .24

    def clamp(x, y):
        c = 2 - R
        ax, ay = abs(x) - c, abs(y) - c
        if ax > 0 and ay > 0:
            d = math.hypot(ax, ay)
            if d > R:
                x = math.copysign(c + ax / d * R, x)
                y = math.copysign(c + ay / d * R, y)
        return x, y

    def build(s):
        bm = bmesh.new()
        grid = []
        for i in range(n + 1):
            row = []
            for j in range(n + 1):
                x, y = clamp(-2 + 4 * i / n, -2 + 4 * j / n)
                row.append(bm.verts.new((x, y, height(x, y))))
            grid.append(row)
        for i in range(n):
            for j in range(n):
                bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))
        rim = [grid[i][0] for i in range(n)] + [grid[n][j] for j in range(n)] + [grid[i][n] for i in range(n, 0, -1)] + [grid[0][j] for j in range(n, 0, -1)]
        low = [bm.verts.new((v.co.x, v.co.y, 0)) for v in rim]
        m = len(rim)
        for i in range(m):
            bm.faces.new((rim[i], low[i], low[(i + 1) % m], rim[(i + 1) % m]))
        bm.faces.new(low[::-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        s.add_bm(bm, stone())

    def disp(p, nn):
        side = 1 - abs(nn.z)
        return side * (.03 * noise.noise(Vector((p.x * 2.4, p.y * 2.4, p.z * 3.2))) + .012 * noise.noise(p * 9)) - .02 * side

    C = {k: Vector(lin(v)[:3]) for k, v in dict(
        moss='#b0c05a', moss2='#8fb15c', moss3='#c9cf6c', path='#e3c493', path2='#cfa878', sand='#dcc090', bed='#b5a88c', deep='#7d9c94',
        rock='#8a7a76', rock2='#665861', earth='#8f654a', earth2='#6d4b40', side='#86a866', side2='#6d9164').items()}

    def colour(p, nn):
        x, y, z = p
        k = noise.noise(Vector((x * 1.7, y * 1.7, z)))
        k2 = noise.noise(Vector((x * 5, y * 5, z * 5)))
        c = C['moss'].lerp(C['moss2'], smoothstep(-.1, .45, k)).lerp(C['moss3'], smoothstep(.05, .5, -k + .3 * k2))
        d, _ = seg_dist((x, y), PATH)
        ground = smoothstep(.45, .8, nn.z)
        c = c.lerp(C['path'].lerp(C['path2'], smoothstep(-.2, .4, k2)), smoothstep(.22 + .05 * k2, .12, d) * ground)
        s, _ = seg_dist((x, y), STREAM)
        wet = max(smoothstep(1.12, .98, pond(x, y)), smoothstep(.33, .24, s) if y < 1.3 else 0)
        c = c.lerp(C['sand'], wet * smoothstep(1.06, .98, z))
        c = c.lerp(C['bed'].lerp(C['sand'], smoothstep(-.2, .4, k)), smoothstep(.92, .74, z) * ground * wet)
        inner = 2 - max(abs(x), abs(y))
        steep = 1 - ground
        if inner > .1:
            c = c.lerp(C['rock'].lerp(C['rock2'], smoothstep(-.25, .35, k2)), steep)
        else:
            cc = C['side'].lerp(C['side2'], smoothstep(.95, .3, z + .12 * k))
            line = .5 + .2 * noise.noise(Vector((x * 1.4, y * 1.4, 7))) + .07 * k2
            cc = cc.lerp(C['earth'].lerp(C['earth2'], smoothstep(-.2, .3, k2)), smoothstep(line + .05, line - .05, z))
            if y > 1.25 and x > -.6:
                cc = cc.lerp(C['rock'].lerp(C['rock2'], smoothstep(-.25, .35, k2)), smoothstep(1.05, 1.2, z) * smoothstep(1.78, 1.66, z))
            c = c.lerp(cc, steep)
        return (*c, 1)
    m = paint('#ffffff', bump=.6, bump_scale=26, cavity=.75, edge=.12, attr=True, var=.35, scale=6, light='#d9dc84', dark='#6f8a4c')
    w.merge(build, m, voxel=.03, smooth=4, tris=19000, displace=disp, colour=colour)


def soft_tree(w, x, y, h, crown, mat, seed, trunk=.12, lean=(0, 0)):
    z = height(x, y)
    cx, cy, cz, rx, ry, rz = crown

    def build(s):
        s.tube([(x, y, z - .12), (x + .02, y, z + h * .35), (x + lean[0] * .6, y + lean[1] * .6, z + h * .7), (cx, cy, cz)], [trunk * 1.5, trunk, trunk * .85, trunk * .6], bark(), ring=12)
        for i in range(6):
            a = i / 6 * math.tau + seed
            s.tube([(x, y, z + trunk * 1.6), (x + math.cos(a) * trunk * 1.5, y + math.sin(a) * trunk * 1.5, z + .04), (x + math.cos(a) * trunk * 2.9, y + math.sin(a) * trunk * 2.9, z - .07)],
                   [trunk * .6, trunk * .42, trunk * .2], bark(), ring=8)
        for i in range(5):
            a = i / 5 * math.tau + seed * 1.7
            s.tube([(x + lean[0] * .5, y + lean[1] * .5, z + h * .55), (cx + math.cos(a) * rx * .35, cy + math.sin(a) * ry * .35, cz - rz * .75), (cx + math.cos(a) * rx * .62, cy + math.sin(a) * ry * .62, cz - rz * .25)],
                   [trunk * .7, trunk * .5, trunk * .3], bark(), ring=8)
    w.merge(build, bark(), voxel=max(.018, trunk * .2), smooth=3, tris=3000, displace=lambda p, n: .016 * noise.noise(Vector((p.x * 15, p.y * 15, p.z * 3))))
    canopy(w, (cx, cy, cz), rx, ry, rz, mat, seed=seed, lobes=int(16 + rx * 16), tris=int(3500 + 8500 * rx * rx / 1.4))


def trees(w):
    soft_tree(w, -1.2, .82, 1.9, (-1.1, .78, 3.12, 1.22, 1.14, .72), honey(), 3, .2, (.05, 0))
    canopy(w, (-1.72, .1, 2.62), .46, .44, .29, honey(), seed=21, lobes=13, tris=2600)
    canopy(w, (-.22, .52, 2.66), .42, .4, .26, honey(), seed=22, lobes=12, tris=2400)
    soft_tree(w, 1.5, 1.62, .95, (1.46, 1.55, 3.0, .6, .56, .42), peach(), 5, .085)
    soft_tree(w, -1.7, -.42, .8, (-1.7, -.44, 2.06, .4, .38, .33), olive(), 8, .062)
    # A long bough that carries the big lantern.
    w.tube([(-1.12, .7, 2.25), (-.75, .42, 2.42), (-.42, .15, 2.45), (-.2, -.02, 2.38)], [.075, .055, .042, .028], bark(), ring=10)
    w.tube([(-.24, .01, 2.38), (-.24, .01, 2.16)], .007, darkwood(), ring=5, refine=0)
    lantern(w, (-.24, .01, 2.17), 1.75)
    canopy(w, (-.12, -.06, 2.5), .16, .15, .1, honey(), seed=31, lobes=8, tris=700)
    for x, y, s in ((-.18, 1.68, 1.0), (.86, 1.72, .82), (-.62, 1.78, .78), (1.9, 1.35, .5)):
        z = height(x, y)
        h = 1.15 * s
        w.cyl(.05 * s, .04 * s, .3 * s, bark(), (x, y, z - .05), seg=10)
        for i in range(5):
            f = i / 5
            r = (.36 - .27 * f) * s
            zz = z + (.2 + f * .82) * s

            def tier(q, r=r, zz=zz, i=i):
                q.lathe([(0, 0), (r * .8, -.03 * s), (r, -.015 * s), (r * .82, .07 * s), (r * .4, .2 * s), (.02, .33 * s)], fir(), (x, y, zz), seg=20, smooth=180)
                for k in range(9):
                    a = k / 9 * math.tau + i * .35
                    q.ball(r * .24, fir(), (x + math.cos(a) * r * .88, y + math.sin(a) * r * .88, zz - .01 * s), (1, 1, .7), sub=2)
            w.merge(tier, fir(), voxel=.021 * max(s, .6), smooth=2, tris=700, displace=lambda p, n: .012 * noise.noise(p * 14))
    # Bushes.
    for x, y, r, m in ((-1.86, 1.62, .2, olive()), (-1.2, 1.78, .22, fir()), (1.72, .32, .17, olive()), (1.86, .62, .12, fir()), (-1.88, -1.78 + .9, .13, fir()), (-.42, -1.75, .17, olive()), (-.02, 1.22, .13, olive()), (-1.62, 1.35, .15, peach())):
        z = height(x, y)
        w.merge(lambda s: [s.ball(r * q, m, (x + dx * r, y + dy * r, z + r * .5 + dz * r)) for q, dx, dy, dz in ((1, 0, 0, 0), (.72, .7, .2, -.1), (.65, -.65, .4, 0), (.7, .1, -.65, -.1), (.55, .2, .5, .5))], m, voxel=.022, smooth=1, tris=520, displace=lambda p, n: .014 * noise.noise(p * 20))


def falls(w):
    """Rocks around the waterfall; the site draws the falling water."""
    m = cliff()
    for x, y, z, s, sc in ((.12, 1.36, 1.05, .25, (1, .8, 1.5)), (.74, 1.36, 1.05, .25, (1, .8, 1.45)), (.02, 1.4, 1.5, .2, (1.1, .9, 1.1)), (.84, 1.42, 1.52, .19, (1.1, .9, 1.0)),
                         (-.3, 1.38, 1.18, .24, (1.1, .8, 1.3)), (1.08, 1.4, 1.1, .2, (1, .7, 1.6)), (.2, 1.08, .92, .12, (1, 1, .8)), (.7, 1.05, .92, .13, (1.1, 1, .8)), (.42, 1.5, 1.62, .1, (1.5, 1, .5)),
                         (1.86, 1.42, 1.25, .2, (.7, .9, 1.7)), (-.5, 1.42, 1.3, .16, (1, .8, 1.2))):
        rock(w, (x, y, z), s, m, sc)
    for x, y, s in ((.28, .7, .09), (.72, .72, .1), (.86, .28, .08), (.34, .18, .07), (1.12, -.1, .1), (.62, -.28, .11), (.18, -.72, .14), (.05, -1.75, .13), (1.86, -.14, .14), (1.62, -.02, .1), (.3, -1.62, .1), (-1.78, -1.75, .15), (-1.52, -1.86, .1), (-.95, .12, .12), (-.8, .02, .08), (-1.9, .75, .12)):
        rock(w, (x, y, height(x, y) + s * .25), s, stone(), sub=2)
    # Pond bed.
    for x, y, s in ((1.4, -1.8, .13), (1.75, -1.2, .15), (.85, -1.78, .1), (1.82, -.62, .12), (1.1, -1.2, .12), (1.65, -1.75, .08)):
        rock(w, (x, y, .46), s, paint('#8d9a90', light='#b7c3a8', dark='#5d6f74', bump=.4), sub=2)
    weed = paint('#7aa062', light='#a7c066', dark='#557f5e', var=.6, bump=.1)
    for x, y in ((1.86, -1.62), (1.25, -1.84), (1.84, -.92), (.72, -1.86), (1.55, -.72), (1.82, -1.4)):
        for i in range(6):
            a, h = w.rng.uniform(0, math.tau), w.rng.uniform(.18, .4)
            bx, by = x + math.cos(a) * .06, y + math.sin(a) * .06
            w.tube([(bx, by, .4), (bx + .03, by, .4 + h * .5), (bx - .02, by + .02, .4 + h)], [.018, .015, .004], weed, ring=5, flat=.5, refine=3)
    for x, y, z, a, c in ((1.55, -1.7, .68, 15, coral()), (1.8, -1.05, .62, 95, cream()), (1.2, -.95, .7, 210, coral()), (1.05, -1.55, .64, 140, honey())):
        with w.at((x, y, z), (0, 0, a)):
            w.ball(.09, c, (0, 0, 0), (1.3, .5, .6), sub=2)
            w.tube([(-.09, 0, 0), (-.15, .01, 0), (-.21, .03, 0)], [.028, .014, .045], cream(), ring=6, flat=.3, refine=2)
            w.ball(.04, cream(), (.03, 0, .03), (1.3, 1, .7), sub=1)


def path_things(w):
    # Stepping stones.
    total = 23
    for i in range(total):
        t = i / (total - 1) * (len(PATH) - 1.001)
        k = int(t)
        p = Vector(PATH[k]).lerp(Vector(PATH[k + 1]), t - k)
        if .38 < p.x < .9 or p.x < -1.9:
            continue
        side = (Vector(PATH[k + 1]) - Vector(PATH[k])).normalized().orthogonal() * (.055 if i % 2 else -.055)
        p += side
        r = w.rng.uniform(.095, .13)
        out = []
        for a in range(11):
            q = r * (1 + .16 * noise.noise(Vector((i * 3.1, a * .9, 0))))
            out.append((math.cos(a / 11 * math.tau) * q * 1.12, math.sin(a / 11 * math.tau) * q * .92))
        w.plate(out, .06, paint('#d9c3a4', light='#efdcbc', dark='#ae9484', bump=.4, bump_scale=14, cavity=.7), (p.x, p.y, height(p.x, p.y) - .022), (w.rng.uniform(-3, 3), w.rng.uniform(-3, 3), w.rng.uniform(0, 360)), r=.02)
    # Footbridge.
    a = Vector((.24, .26))
    b = Vector((.98, .47))
    ang = math.degrees(math.atan2(b.y - a.y, b.x - a.x))
    mid = (a + b) / 2
    L = (b - a).length
    with w.at((mid.x, mid.y, 1.03), (0, 0, ang)):
        arch = lambda u: .15 * (1 - (2 * u) ** 2)
        n = 11
        for i in range(n):
            u = (i + .5) / n - .5
            tilt = math.degrees(math.atan2(.15 * 8 * u, 1) / 1) * .8
            w.box(L * 1.08 / n - .012, .44, .04, wood(), (u * L * 1.08, 0, arch(u)), (0, tilt, w.rng.uniform(-1.5, 1.5)), r=.012)
        for sg in (-1, 1):
            w.tube([(u * L * 1.08, sg * .17, arch(u) - .03) for u in (-.5, -.25, 0, .25, .5)], .03, darkwood(), ring=8)
            w.tube([(u * L * 1.02, sg * .205, arch(u) + .24) for u in (-.5, -.25, 0, .25, .5)], .022, darkwood(), ring=8)
            for u in (-.48, -.16, .16, .48):
                w.cyl(.024, .02, .3, darkwood(), (u * L * 1.02, sg * .205, arch(u) - .02), seg=8)
                w.ball(.03, darkwood(), (u * L * 1.02, sg * .205, arch(u) + .285), sub=1)
    # Lantern posts.
    for x, y, dx, dy in ((-1.62, -.86, .1, -.1), (-1.14, -.56, .1, -.12), (-.02, .56, .06, -.13), (1.06, .22, -.03, .13), (1.62, .96, -.14, .02)):
        z = height(x, y)
        w.tube([(x, y, z - .05), (x, y, z + .5), (x + dx * .3, y + dy * .3, z + .62), (x + dx, y + dy, z + .62), (x + dx * 1.25, y + dy * 1.25, z + .56)], [.026, .022, .019, .016, .013], darkwood(), ring=7)
        w.cyl(.05, .035, .05, stone(), (x, y, z - .01), seg=10)
        lantern(w, (x + dx * 1.2, y + dy * 1.2, z + .57), 1.0)
    # The round door in the cliff.
    with w.at((1.42, 1.27, 1.03), (0, 0, 4)):
        w.torus(.19, .042, stone(), (0, 0, .19), (90, 0, 0), seg=26, ring=8)
        w.cyl(.185, .185, .05, paint('#6fa08f', light='#93c0a4', dark='#4d7c74', grain=('X', 6, .4), bump=.2), (0, .03, .19), (90, 0, 0), seg=26)
        w.cyl(.07, .07, .02, paint('#ffcf74', glow=2.2), (0, -.018, .25), (90, 0, 0), seg=16)
        w.torus(.07, .012, darkwood(), (0, -.035, .25), (90, 0, 0), seg=18, ring=6)
        w.box(.14, .012, .012, darkwood(), (0, -.036, .244), r=.004)
        w.box(.012, .012, .14, darkwood(), (0, -.036, .18), r=.004)
        w.ball(.018, honey(), (.1, -.03, .14), sub=1)
        w.box(.46, .2, .05, stone(), (0, -.08, -.045), r=.02)
        for i in range(9):
            q = i / 8 * math.pi
            mushroom(w, (math.cos(q) * .28, -.02 + .02 * (i % 2), .19 + math.sin(q) * .27), .07, peach(), cream(), tilt=0) if i in (2, 6) else tufts(w, (math.cos(q) * .25, -.03, .19 + math.sin(q) * .25), leaf(), n=3, h=.06, spread=.03)
    # Signpost.
    with w.at((-1.18, -1.52, height(-1.18, -1.52)), (0, 0, 18), 1.15):
        w.cyl(.028, .024, .52, darkwood(), seg=8)
        w.plate([(-.17, -.05), (.12, -.05), (.19, 0), (.12, .05), (-.17, .05)], .03, wood(), (.03, -.02, .42), (90, 0, -4), r=.01)
        w.plate([(.15, -.045), (-.1, -.045), (-.16, 0), (-.1, .045), (.15, .045)], .03, wood(), (-.02, -.02, .3), (90, 0, 5), r=.01)
        for i in range(3):
            w.box(.05, .008, .012, cream(), (-.05 + i * .065, -.055, .415), r=.003)
        for i in range(2):
            w.box(.05, .008, .012, cream(), (-.03 + i * .065, -.055, .295), r=.003)


def shore(w):
    """Dock, rowing boat, pads and reeds."""
    y0 = -1.28
    for i in range(8):
        x = .12 + i * .118
        w.box(.107, .36, .042, wood(), (x, y0 + w.rng.uniform(-.01, .01), 1.0), (0, 0, w.rng.uniform(-2, 2)), r=.012)
    for y in (y0 - .13, y0 + .13):
        w.box(.95, .04, .05, darkwood(), (.52, y, .95), r=.01)
    for x in (.42, .92):
        for sg in (-1, 1):
            w.cyl(.034, .03, .78, darkwood(), (x, y0 + sg * .165, .4), seg=9)
            w.ball(.036, darkwood(), (x, y0 + sg * .165, 1.18), (1, 1, .6), sub=1)
    lantern(w, (.92, y0 - .175, 1.36), .85)
    w.tube([(.92, y0 - .165, 1.15), (.92, y0 - .165, 1.38), (.92, y0 - .175, 1.36)], [.014, .011, .008], darkwood(), ring=6, refine=2)
    reed = paint('#8fa552', light='#b6c566', dark='#66854a', bump=.1)
    for x, y in ((.08, -1.92), (1.86, -.18), (1.3, -.02), (.3, -.42), (1.7, .0), (.02, -1.62)):
        z = height(x, y)
        for i in range(6):
            a, h = w.rng.uniform(0, math.tau), w.rng.uniform(.3, .52)
            bx, by = x + math.cos(a) * .06, y + math.sin(a) * .06
            tip = (bx + math.cos(a) * .06, by + math.sin(a) * .06, z + h)
            w.tube([(bx, by, z - .04), (bx + math.cos(a) * .02, by + math.sin(a) * .02, z + h * .6), tip], [.011, .009, .004], reed, ring=4, refine=2)
            if i % 2 == 0:
                w.tube([(tip[0], tip[1], tip[2] - .09), (tip[0], tip[1], tip[2])], .021, paint('#9a5f3f', light='#b9774f', bump=.2), ring=8, refine=0)
    pad = paint('#a3b552', light='#c8d06a', dark='#7a9147', bump=.2, cavity=.3)
    pink = paint('#f3a08c', light='#fdc9b2', dark='#dd7a70', bump=.05)
    w.part = 'pads'
    for x, y, r in ((1.78, -1.7, .14), (1.55, -1.84, .1), (1.84, -1.42, .1), (1.3, -.4, .12), (1.52, -.3, .09), (1.02, -.5, .08), (.62, -1.72, .11), (.78, -1.86, .08)):
        a0 = w.rng.uniform(0, 6)
        out = [(0, 0)] + [(math.cos(a0 + t / 18 * 5.6) * r, math.sin(a0 + t / 18 * 5.6) * r) for t in range(19)]
        w.plate(out, .018, pad, (x, y, WATER + .002), r=.006)
    for x, y in ((1.76, -1.68), (1.3, -.38)):
        for k, (n, r, h) in enumerate(((7, .062, .05), (5, .036, .075))):
            for i in range(n):
                a = i / n * math.tau + k * .4
                w.tube([(x, y, WATER + .02), (x + math.cos(a) * r, y + math.sin(a) * r, WATER + .045), (x + math.cos(a) * r * 1.25, y + math.sin(a) * r * 1.25, WATER + .03 + h)], [.012, .022, .004], pink, ring=6, flat=.5, refine=2)
        w.ball(.016, honey(), (x, y, WATER + .06), sub=1)
    w.part = 'boat'
    with w.at((1.36, -1.12, WATER), (0, 0, -28), .95):
        hull = [((-.36 + .72 * t / 8), 0, .055 + .09 * abs(t / 4 - 1) ** 2.4) for t in range(9)]
        rad = [.03, .1, .135, .15, .155, .15, .135, .1, .035]
        bm = bmesh.new()
        rings = []
        for p, r in zip(hull, rad):
            rings.append([bm.verts.new((p[0], math.cos(q) * r * 1.1, p[2] + .07 - math.sin(q) * r * .95)) for q in (math.pi * j / 12 for j in range(13))])
        inner = []
        for p, r in zip(hull, rad):
            rr = max(r - .022, .008)
            inner.append([bm.verts.new((p[0] * .94, math.cos(q) * rr * 1.1, p[2] + .072 - math.sin(q) * rr * .8)) for q in (math.pi * j / 12 for j in range(13))])
        for A, flip in ((rings, 0), (inner, 1)):
            for a1, b1 in zip(A, A[1:]):
                for j in range(12):
                    f = (a1[j], b1[j], b1[j + 1], a1[j + 1])
                    bm.faces.new(f[::-1] if flip else f)
        for a1, b1, c1, d1 in zip(rings, rings[1:], inner, inner[1:]):
            for j in (0, 12):
                bm.faces.new((a1[j], b1[j], d1[j], c1[j]))
        for A, B in ((rings[0], inner[0]), (rings[-1], inner[-1])):
            for j in range(12):
                bm.faces.new((A[j], A[j + 1], B[j + 1], B[j]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        w.add_bm(bm, wood(), smooth=60)
        for sg in (-1, 1):
            w.tube([(p[0], sg * r * 1.12, p[2] + .075) for p, r in zip(hull, rad)], .016, coral(), ring=6, refine=2)
        for x in (-.14, .12):
            w.box(.075, .27, .022, darkwood(), (x, 0, .1), r=.006)
        w.tube([(-.2, .12, .15), (.05, .3, .17), (.22, .42, .1)], .011, wood(), ring=6, refine=2)
        w.ball(.045, wood(), (.26, .45, .085), (1.5, .8, .25), (0, 12, 50), sub=2)
    w.part = 'static'


def wanderer(w):
    """The small purple triangle."""
    p = paint('#8f74c4', light='#ab93dc', dark='#6f559f', bump=.35, bump_scale=40, cavity=.4)
    x, y = -.72, -.66
    with w.at((x, y, height(x, y) + .02), (0, 0, 32), 1.15):
        def body(s):
            tri = [(-.27, .02), (.27, .02), (.0, .56)]
            pts = []
            for i in range(3):
                a, b = Vector(tri[i]), Vector(tri[(i + 1) % 3])
                for t in range(8):
                    pts.append(a.lerp(b, t / 8))
            for q in pts:
                s.ball(.075, p, (q.x, 0, q.y + .1), (1, 1.15, 1), sub=2)
            for u in range(1, 7):
                f = u / 7
                ww = .27 * (1 - f)
                s.box(ww * 2 + .02, .19, .1, p, (0, 0, .07 + f * .5), r=.03)
            s.box(.5, .2, .16, p, (0, 0, .06), r=.05)
        w.merge(body, p, voxel=.02, smooth=5, tris=3600)
        for sx in (-.11, .11):
            w.ball(.055, paint('#6b5199', light='#8068b0', bump=.2), (sx, -.03, .035), (1, 1.35, .75), sub=2)
        for sx in (-.075, .075):
            w.ball(.034, black(), (sx, -.105, .28), (.8, .5, 1.25), sub=2)
            w.ball(.01, cream(), (sx + .01, -.124, .3), sub=1)
            w.ball(.028, paint('#ee8f9a', bump=0), (sx * 1.9, -.1, .215), (1.2, .4, .7), sub=2)
        w.tube([(-.022, -.118, .222), (0, -.122, .212), (.022, -.118, .222)], .006, black(), ring=5, refine=2)
        # Scarf, walking stick and a little pack.
        w.tube([(-.2, -.06, .17), (-.1, -.13, .145), (0, -.142, .14), (.1, -.13, .145), (.2, -.06, .17), (.18, .1, .18), (0, .14, .18), (-.18, .1, .18)], .03, coral(), ring=8, closed=True, refine=3)
        w.tube([(.1, -.135, .14), (.13, -.155, .07), (.12, -.16, .0)], [.03, .033, .036], coral(), ring=8, flat=.45, refine=2)
        w.box(.2, .12, .2, wood(), (0, .16, .16), r=.04, seg=3)
        w.tube([(-.13, .16, .39), (.13, .16, .39)], .045, cream(), ring=10, refine=0)
        w.tube([(.33, -.06, -.02), (.32, -.06, .3), (.34, -.05, .62), (.29, -.06, .7), (.24, -.07, .66)], .014, darkwood(), ring=6)
        lantern(w, (.235, -.075, .665), .72)
        # A leaf for a hat.
        w.ball(.07, leaf(), (.02, 0, .735), (1.5, .9, .22), (0, -18, 20), sub=2)
        w.tube([(-.02, 0, .73), (-.06, 0, .8)], .008, leaf(), ring=5, refine=0)


def undergrowth(w):
    R = w.rng

    def spot(ok=lambda x, y: True):
        while True:
            x, y = R.uniform(-1.92, 1.92), R.uniform(-1.92, 1.92)
            d, _ = seg_dist((x, y), PATH)
            s, _ = seg_dist((x, y), STREAM)
            if d > .24 and s > .3 and pond(x, y) > 1.1 and abs(y - 1.32) > .1 and ok(x, y):
                return x, y, height(x, y)
    petals = [paint(c, bump=0) for c in ('#f7957f', '#fff0cf', '#ffc94d', '#c9a5e0', '#fbb7a0')]
    for _ in range(64):
        flower(w, spot(), R.choice(petals), honey(), leaf(), h=R.uniform(.07, .14), s=R.uniform(.024, .034))
    for _ in range(80):
        tufts(w, spot(), leaf(), n=5, h=R.uniform(.09, .17))
    redcap = paint('#dd5238', light='#f4744c', dark='#b83f33', bump=.1, cavity=.4)
    amber = paint('#eda649', light='#ffc873', dark='#c97c35', bump=.1, cavity=.4)
    stem = paint('#f6e3c2', light='#fff3dc', dark='#d9bd96', bump=.15)
    for cx, cy, n, m in ((-1.42, -.62, 4, redcap), (-1.72, .72, 5, amber), (-.98, .3, 4, redcap), (-.9, -1.5, 4, amber), (-1.5, 1.15, 3, redcap), (1.72, .95, 3, amber), (-.3, -1.42, 4, redcap), (-1.82, -1.3, 3, amber), (.0, .92, 3, redcap)):
        for i in range(n):
            a, r = i * 2.4 + cx, .02 + .055 * i
            x, y = cx + math.cos(a) * r, cy + math.sin(a) * r
            if abs(x) < 1.93 and abs(y) < 1.93:
                mushroom(w, (x, y, height(x, y)), (.3, .2, .15, .12, .1)[i] * (1.0 if m is redcap else .85), m, stem, cream() if m is redcap else None, tilt=R.uniform(-9, 9))
    # Ferns.
    g = paint('#7f9f4e', light='#a5bf5e', dark='#5b7f47', bump=.1)
    for x, y in ((-1.58, 1.62), (-.62, .98), (-1.86, .28), (-.32, -1.12), (1.86, 1.05), (-1.62, -1.32), (-.95, 1.28), (.12, -.38)):
        z = height(x, y)
        for i in range(7):
            a = i / 7 * math.tau + x
            L = R.uniform(.18, .27)
            pts = [Vector((x + math.cos(a) * L * f, y + math.sin(a) * L * f, z + .2 * math.sin(f * 2.3))) for f in (0, .33, .66, 1)]
            w.tube([tuple(p) for p in pts], [.01, .009, .007, .003], g, ring=4, refine=2)
            sd = Vector((-math.sin(a), math.cos(a), 0))
            for j in range(1, 7):
                f = j / 7
                k = min(int(f * 3), 2)
                p = pts[k].lerp(pts[k + 1], f * 3 - k)
                for sg in (-1, 1):
                    q = p + sd * sg * .055 * (1.1 - f) + Vector((math.cos(a) * .02, math.sin(a) * .02, -.008))
                    w.tube([tuple(p), tuple(p.lerp(q, .5)), tuple(q)], [.007, .013, .003], g, ring=4, flat=.4, refine=0)
    # Hollow log and stump.
    with w.at((-1.55, -1.72, height(-1.55, -1.72) + .08), (0, 0, 24)):
        w.lathe([(.075, 0), (.115, -.0), (.125, .03), (.12, .3), (.125, .56), (.11, .6), (.075, .6), (.07, .3), (.075, .0)], bark(), (-.3, 0, .03), (0, 90, 0), seg=18)
        w.merge(lambda s: [s.ball(.07, leaf(), (-.15 + i * .09, .01, .135), (1, .9, .4), sub=2) for i in range(4)], olive(), voxel=.02, smooth=2, tris=400)
    z = height(-1.0, -1.75)
    w.lathe([(.17, -.05), (.13, .06), (.12, .17), (.115, .185), (0, .185)], bark(), (-.98, -1.74, z), seg=18)
    w.cyl(.1, .1, .01, paint('#e4b983', light='#f3d3a3', dark='#c08f5f', bump=.1), (-.98, -1.74, z + .182), seg=18)
    for r in (.03, .055, .08):
        w.torus(r, .004, wood(), (-.98, -1.74, z + .193), seg=16, ring=4)
    # Leaves drifting down from the big tree.
    for _ in range(90):
        x, y = R.gauss(-1.0, .7), R.gauss(.45, .7)
        if abs(x) < 1.9 and abs(y) < 1.9 and seg_dist((x, y), STREAM)[0] > .3 and pond(x, y) > 1.1 and not (y > 1.2 and x > -.8):
            w.ball(.026, honey(), (x, y, height(x, y) + .012), (1.25, .75, .25), (R.uniform(-20, 20), 0, R.uniform(0, 360)), sub=1)


def build():
    w = World(5)
    terrain(w)
    trees(w)
    falls(w)
    path_things(w)
    shore(w)
    wanderer(w)
    undergrowth(w)
    w.water = WATER_BOX
    w.pivots = {'boat': (1.36, -1.12, WATER), 'pads': (0, 0, WATER)}
    return w
