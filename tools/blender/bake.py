"""Build a world, bake its light into one texture and export it for the site.

blender -b -P tools/blender/bake.py -- <world> <out dir> [texture size] [samples]
"""
import importlib
import json
import math
import os
import sys
import time

sys.path.insert(0, os.path.dirname(__file__))
import bmesh
import bpy
import numpy as np
import kit

a = sys.argv[sys.argv.index('--') + 1:]
name, out = a[0], os.path.abspath(a[1])
SIZE = int(a[2]) if len(a) > 2 else 4096
SAMPLES = int(a[3]) if len(a) > 3 else 256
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

bpy.ops.object.select_all(action='DESELECT')
for o in meshes.values():
    while o.data.uv_layers:
        o.data.uv_layers.remove(o.data.uv_layers[0])
    o.data.uv_layers.new(name='UVMap')
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes['static']
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(70), island_margin=0, area_weight=0.2)
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.average_islands_scale()
bpy.ops.uv.pack_islands(rotate=True, margin_method='FRACTION', margin=1.6 / SIZE, shape_method='CONVEX')
bpy.ops.object.mode_set(mode='OBJECT')
uv = np.concatenate([np.array([c for l in o.data.uv_layers[0].uv for c in l.vector]).reshape(-1, 2) for o in meshes.values()])
log('unwrapped; uv range', uv.min(0).round(3), uv.max(0).round(3))


def bake(objs, size, label):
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
    bk.use_pass_direct = bk.use_pass_indirect = bk.use_pass_diffuse = bk.use_pass_emit = bk.use_pass_transmission = True
    bk.use_pass_glossy = False
    bpy.ops.object.bake(type='COMBINED', margin=max(3, size // 512), margin_type='EXTEND', use_clear=True)
    px = np.empty(size * size * 4, np.float32)
    img.pixels.foreach_get(px)
    for m, n in nodes:
        m.node_tree.nodes.remove(n)
    np.save(os.path.join(out, f'{name}-{label}.npy'), px.reshape(size, size, 4)[::-1].astype(np.float16))
    log('baked', label, size)


bake(list(meshes.values()), SIZE, 'light')
sc.cycles.samples = max(256, SAMPLES)
bake([table], 512, 'table')

# Light falling on the water surface.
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
    for at in [q.name for q in o.data.attributes if q.name in ('piece', 'Col')]:
        o.data.attributes.remove(o.data.attributes[at])
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(out, name + '.glb'), export_format='GLB', use_selection=True, export_materials='NONE', export_normals=True, export_yup=True, export_apply=False)
lamps = [[round(q, 3) for q in (p.x, p.z, -p.y)] + [round(e, 2)] for p, e in w.lights]
json.dump({'water': w.water, 'pivots': w.pivots, 'prop': getattr(w, 'prop_axis', None), 'lamps': lamps, 'chimney': getattr(w, 'chimney', None)}, open(os.path.join(out, name + '.json'), 'w'))
log('done', os.path.getsize(os.path.join(out, name + '.glb')) // 1024, 'KB glb')
