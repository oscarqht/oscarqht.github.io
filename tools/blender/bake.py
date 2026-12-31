"""Build a world, bake its paint and soft light and export it for the site.

The page adds sunlight and moonlight itself, so they are left out here. What it
cannot work out live is baked: the painted colours, the light that reaches each
spot from the whole room, and the glow of the lamps.

blender -b -P tools/blender/bake.py -- <world> <out dir> [texture size] [samples]

Needs the xatlas package in tools/blender/lib (see the README).
"""
import ctypes
import importlib
import json
import math
import os
import sys
import time

sys.path[:0] = [os.path.dirname(__file__), os.path.join(os.path.dirname(__file__), 'lib')]
import bmesh
import bpy
import numpy as np
import xatlas
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import kit

a = sys.argv[sys.argv.index('--') + 1:]
name, out = a[0], os.path.abspath(a[1])
SIZE = int(a[2]) if len(a) > 2 else 4096
SAMPLES = int(a[3]) if len(a) > 3 else 256
GUTTER = 4  # empty texels between charts, so neighbours never bleed into each other
os.makedirs(out, exist_ok=True)
t0 = time.time()
log = lambda *m: print('BAKE', f'{time.time() - t0:6.1f}s', *m, flush=True)

kit.reset()
w = importlib.import_module(name).build()
table = kit.studio(w, SAMPLES)
sc = bpy.context.scene

# One mesh per moving part.
parts = {}
for o in w.objs:
    parts.setdefault(o['part'], []).append(o)
meshes = {}
for part, objs in parts.items():
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = part
    meshes[part] = o
# Faces resting on the table are never seen.
bm = bmesh.new()
me = meshes['static'].data
bm.from_mesh(me)
bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z < -.9 and f.calc_center_median().z < .03], context='FACES')
bm.to_mesh(me)
bm.free()
log('tris', {p: sum(len(q.vertices) - 2 for q in o.data.polygons) for p, o in meshes.items()})


def sphere(n):
    """n directions spread evenly over a sphere."""
    k = np.arange(n) + .5
    z, t = 1 - 2 * k / n, k * math.pi * (3 - 5 ** .5)
    r = np.sqrt(1 - z * z)
    # Far-apart directions first, so open faces are settled in a few rays.
    order = np.random.default_rng(1).permutation(n)
    return [Vector(v) for v in np.stack([r * np.cos(t), r * np.sin(t), z], 1)[order]]


RAYS = sphere(160)


def cull(o):
    """Triangulate, and drop faces buried inside other shapes: nobody can see
    them, and they would take up a good part of the texture."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.dissolve_degenerate(bm, dist=1e-6, edges=bm.edges)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.normal_update()
    tree = BVHTree.FromBMesh(bm)

    def seen(f):
        # Points about 0.012 apart, close enough to find a gap between planks.
        edge = max(f.loops, key=lambda q: q.edge.calc_length())
        a, b, c = edge.vert.co, edge.link_loop_next.vert.co, edge.link_loop_prev.vert.co
        long, n = (b - a).length, f.normal
        rays = [d for d in RAYS if d.dot(n) > .02]
        rows = max(3, min(40, math.ceil(2 * f.calc_area() / long / .012)))
        for i in range(rows):
            v = (i + .5) / rows
            cols = max(3, min(40, math.ceil(long * (1 - v) / .012)))
            for j in range(cols):
                p = a.lerp(b, (j + .5) / cols).lerp(c, v) + n * 4e-4
                if any(tree.ray_cast(p, d)[0] is None for d in rays):
                    return True
        return False
    buried = [f for f in bm.faces if f.calc_area() < 1e-10 or not seen(f)]
    total = len(bm.faces)
    bmesh.ops.delete(bm, geom=buried, context='FACES')
    bm.to_mesh(o.data)
    bm.free()
    log(o.name, 'dropped', len(buried), 'of', total, 'tris')


def unwrap(objs):
    """Few, large charts with a clear gutter around each one."""
    atlas = xatlas.Atlas()
    jobs = []
    for o in objs:
        me = o.data
        while me.uv_layers:
            me.uv_layers.remove(me.uv_layers[0])
        me.uv_layers.new(name='UVMap')
        co = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get('co', co)
        tri = np.empty(len(me.loops), np.int32)
        me.loops.foreach_get('vertex_index', tri)
        detail = np.empty(len(me.polygons), np.float32)
        me.attributes['detail'].data.foreach_get('value', detail)
        co, tri = co.reshape(-1, 3), tri.reshape(-1, 3)
        for d in np.unique(detail):
            faces = np.flatnonzero(detail == d)
            used, local = np.unique(tri[faces], return_inverse=True)
            atlas.add_mesh(co[used] * d, local.reshape(-1, 3).astype(np.uint32))
            jobs.append((me, faces))
    chart, pack = xatlas.ChartOptions(), xatlas.PackOptions()
    chart.max_cost, chart.normal_deviation_weight, chart.max_iterations = 6, 1.2, 3
    pack.padding, pack.bilinear, pack.rotate_charts = GUTTER, True, True
    pack.resolution = SIZE
    lo, hi, density = 0, None, .7 * SIZE / sum(texture_share(o) for o in objs) ** .5
    for _ in range(9):
        pack.texels_per_unit = density
        atlas.generate(chart, pack)
        fits = atlas.atlas_count == 1 and max(atlas.width, atlas.height) <= SIZE
        log(f'{density:.0f} texels per unit: {atlas.chart_count} charts, {atlas.width} x {atlas.height} x {atlas.atlas_count}', 'fits' if fits else 'too big')
        if fits:
            lo = density
            best = [atlas[i] for i in range(len(jobs))], (atlas.width, atlas.height)
            if hi and hi / lo < 1.02:
                break
        else:
            hi = density
        density = (lo + hi) / 2 if hi and lo else density * (1.12 if fits else .88)
    charts, size = best
    for me, layer in {me.name: (me, np.zeros((len(me.polygons), 3, 2), np.float32)) for me, _ in jobs}.values():
        for (other, faces), (_, tri, uv) in zip(jobs, charts):
            if other == me:
                layer[faces] = uv[tri] * np.array(size) / SIZE
        me.uv_layers[0].uv.foreach_set('vector', layer.ravel())


def texture_share(o):
    d = np.empty(len(o.data.polygons), np.float32)
    o.data.attributes['detail'].data.foreach_get('value', d)
    area = np.empty(len(o.data.polygons), np.float32)
    o.data.polygons.foreach_get('area', area)
    return float((area * d * d).sum())


for o in meshes.values():
    cull(o)
unwrap(list(meshes.values()))
uv = np.concatenate([np.array([c for l in o.data.uv_layers[0].uv for c in l.vector]).reshape(-1, 2) for o in meshes.values()])
log('unwrapped; uv range', uv.min(0).round(3), uv.max(0).round(3))


def bake(objs, size, label, kind='COMBINED', light=True, colour=True):
    img = bpy.data.images.new(label, size, size, float_buffer=True, alpha=True)
    img.colorspace_settings.name = 'Linear Rec.709'
    mats = {s.material for o in objs for s in o.material_slots if s.material}
    nodes = []
    for m in mats:
        n = m.node_tree.nodes.new('ShaderNodeTexImage')
        n.image = img
        m.node_tree.nodes.active = n
        nodes.append((m, n))
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bk = sc.render.bake
    bk.use_pass_direct = bk.use_pass_indirect = light
    bk.use_pass_color = colour
    bk.use_pass_diffuse = bk.use_pass_emit = bk.use_pass_transmission = True
    bk.use_pass_glossy = False
    bpy.ops.object.bake(type=kind, margin=0 if kind == 'AO' else max(3, size // 512), margin_type='EXTEND', use_clear=True)
    px = np.empty(size * size * 4, np.float32)
    img.pixels.foreach_get(px)
    for m, n in nodes:
        m.node_tree.nodes.remove(n)
    np.save(os.path.join(out, f'{name}-{label}.npy'), px.reshape(size, size, 4)[::-1].astype(np.float16))
    log('baked', label, size)


def spread(img, ok, reach=96):
    """Grow the good texels over the gutters and the hidden spots, one ring at
    a time, so filtering and mipmaps never pick up a dark or foreign colour."""
    h, w = ok.shape
    img, ok = np.pad(img, ((1, 1), (1, 1), (0, 0))).reshape(-1, 3), np.pad(ok, 1)
    flat, w = ok.reshape(-1), w + 2
    around = (-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1)
    for _ in range(reach):
        near = np.zeros_like(ok)
        near[1:-1, 1:-1] = ok[:-2, 1:-1] | ok[2:, 1:-1] | ok[1:-1, :-2] | ok[1:-1, 2:]
        ring = np.flatnonzero(near.reshape(-1) & ~flat)
        if not len(ring):
            break
        total, count = np.zeros((len(ring), 3), np.float32), np.zeros((len(ring), 1), np.float32)
        for d in around:
            good = flat[ring + d][:, None]
            total += img[ring + d] * good
            count += good
        img[ring] = total / count
        flat[ring] = True
    img[~flat] = img[flat].mean(0)
    return img.reshape(h + 2, w, 3)[1:-1, 1:-1]


def denoise(img):
    """Blender's own denoiser, called directly: during a bake it would run
    before the gutters are filled and smear their black into the chart edges."""
    P, N = ctypes.c_void_p, ctypes.c_size_t
    lib = ctypes.CDLL(os.path.join(os.path.dirname(bpy.app.binary_path), '..', 'Resources', 'lib', 'libOpenImageDenoise.dylib'))
    for f in (lib.oidnNewDevice, lib.oidnNewBuffer, lib.oidnNewFilter):
        f.restype = P
    img = np.ascontiguousarray(img, np.float32)
    h, w = img.shape[:2]
    device = P(lib.oidnNewDevice(0))
    lib.oidnCommitDevice(device)
    buffer = P(lib.oidnNewBuffer(device, N(img.nbytes)))
    lib.oidnWriteBuffer(buffer, N(0), N(img.nbytes), img.ctypes.data_as(P))
    run = P(lib.oidnNewFilter(device, b'RT'))
    for slot in (b'color', b'output'):
        lib.oidnSetFilterImage(run, slot, buffer, 3, N(w), N(h), N(0), N(0), N(0))
    lib.oidnSetFilterBool(run, b'hdr', ctypes.c_bool(True))
    lib.oidnCommitFilter(run)
    lib.oidnExecuteFilter(run)
    why = ctypes.c_char_p()
    if lib.oidnGetDeviceError(device, ctypes.byref(why)):
        raise RuntimeError(why.value.decode())
    out = np.empty_like(img)
    lib.oidnReadBuffer(buffer, N(0), N(img.nbytes), out.ctypes.data_as(P))
    return out


def shine(sky=False, sun=False, lamps=False):
    """Choose which lights are on."""
    bg = sc.world.node_tree.nodes['Background']
    # The room's own light is baked white; the page gives it the colour of the hour.
    bg.inputs[0].default_value = (1, 1, 1, 1) if not sun else kit.SKY[0]
    bg.inputs[1].default_value = 0 if not sky else 1 if not sun else kit.SKY[1]
    for o in sc.objects:
        if o.type == 'LIGHT':
            kind = o.name.split('.')[0]
            o.hide_render = not {'key': sun, 'fill': sky, 'lamp': lamps}[kind]
            if kind == 'fill':
                o.data.color = (1, 1, 1) if not sun else kit.FILL[0]
                o.data.energy = 1.1 if not sun else kit.FILL[1]
    for m in bpy.data.materials:
        for n in m.node_tree.nodes if m.node_tree else ():
            if n.type == 'EMISSION':
                n['full'] = n.get('full', n.inputs[1].default_value)
                n.inputs[1].default_value = n['full'] if lamps else 0


clay = list(meshes.values())
sc.cycles.use_denoising = False
# Where light can reach at all; the rest is hidden under other shapes.
sc.cycles.samples = 32
shine(sky=True)
bake(clay, SIZE, 'open', 'AO')
reached = np.load(os.path.join(out, f'{name}-open.npy'))[..., 0] > .004
sc.cycles.samples = 16
bake(clay, SIZE, 'paint', 'DIFFUSE', light=False)
sc.cycles.samples = SAMPLES
bake(clay, SIZE, 'sky', 'DIFFUSE', colour=False)
shine(lamps=True)
bake(clay, SIZE, 'lamps')
for label in ('paint', 'sky', 'lamps'):
    path = os.path.join(out, f'{name}-{label}.npy')
    img = spread(np.load(path)[..., :3].astype(np.float32), reached)
    np.save(path, (img if label == 'paint' else denoise(img)).astype(np.float16))
log('filled the gutters and denoised')
shine(sky=True, sun=True, lamps=True)
sc.cycles.use_denoising = True
sc.cycles.samples = max(256, SAMPLES)
bake([table], 512, 'table')

# Room light falling on the water surface, where there is any.
if w.water:
    shine(sky=True)
    x0, x1, y0, y1, z0, z1 = w.water
    me = bpy.data.meshes.new('surface')
    me.from_pydata([(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], [], [(0, 1, 2, 3)])
    me.uv_layers.new(name='UVMap')
    for i, q in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)]):
        me.uv_layers[0].data[i].uv = q
    surf = bpy.data.objects.new('surface', me)
    sc.collection.objects.link(surf)
    m = bpy.data.materials.new('surface')
    m.use_nodes = True
    m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.8, .8, .8, 1)
    m.node_tree.nodes['Principled BSDF'].inputs['Specular IOR Level'].default_value = 0
    me.materials.append(m)
    bake([surf], 512, 'surface')
    bpy.data.objects.remove(surf)

# Export the meshes, one node per part, without materials.
bpy.ops.object.select_all(action='DESELECT')
for part, o in meshes.items():
    o.data.materials.clear()
    for at in [q.name for q in o.data.attributes if q.name in ('piece', 'detail', 'Col')]:
        o.data.attributes.remove(o.data.attributes[at])
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(out, name + '.glb'), export_format='GLB', use_selection=True, export_materials='NONE', export_normals=True, export_yup=True, export_apply=False)
lamps = [[round(q, 3) for q in (p.x, p.z, -p.y)] + [round(e, 2)] for p, e, *_ in w.lights]
extras = {k: getattr(w, k) for k in ('shots', 'plants') if getattr(w, k, None)}
if 'plants' in extras:
    extras['plants'].update({k: [[round(v, 3) for v in q] for q in extras['plants'][k]] for k in ('trees', 'bushes', 'pads', 'flowers')})
json.dump({'water': w.water, 'pivots': w.pivots, 'prop': getattr(w, 'prop_axis', None), 'lamps': lamps, 'chimney': getattr(w, 'chimney', None), **extras}, open(os.path.join(out, name + '.json'), 'w'))
log('done', os.path.getsize(os.path.join(out, name + '.glb')) // 1024, 'KB glb')
