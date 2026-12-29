"""blender -b -P tools/blender/preview.py -- <world> <out.png> [width] [samples] [yaw] [pitch] [zoom] [x,y,z]"""
import importlib, os, sys, time
sys.path.insert(0, os.path.dirname(__file__))
import bpy
import kit
a = sys.argv[sys.argv.index('--') + 1:]
pos = a[:a.index('--fn')] if '--fn' in a else [v for v in a if v != '--nowater']
name, out = pos[0], pos[1]
W = int(pos[2]) if len(pos) > 2 else 480
S = int(pos[3]) if len(pos) > 3 else 48
yaw = float(pos[4]) if len(pos) > 4 else -0.62
pitch = float(pos[5]) if len(pos) > 5 else 0.52
fov = 20 / (float(pos[6]) if len(pos) > 6 else 1)
t = time.time()
kit.reset()
mod = importlib.import_module(name)
if '--fn' in a:
    # Render single builders on their own: --fn "seaplane(w); palm(w, 0, 0, 1)"
    w = kit.World(3)
    exec(a[a.index('--fn') + 1], {**vars(mod), 'w': w})
    sys.argv.append('--nowater')
else:
    w = mod.build()
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in w.objs)
print('OBJECTS', len(w.objs), 'TRIS', tris, 'build s', round(time.time() - t, 1))
for o in w.objs:
    c = [o.matrix_world @ v.co for v in o.data.vertices]
    if not c or any(not (abs(q) < 6) for v in c for q in v):
        print('BAD', o.name, o['part'], len(c))
kit.studio(w, S)
kit.camera(yaw, pitch, fov=fov, target=[float(v) for v in pos[7].split(',')] if len(pos) > 7 else (0, 0, 1.75))
sc = bpy.context.scene
sc.render.resolution_x, sc.render.resolution_y = W, int(W * 1.08)
sc.cycles.use_denoising = True
if w.water and '--nowater' not in sys.argv:
    # Stand-in water for previews only; the site draws its own.
    x0, x1, y0, y1, z0, z1 = w.water
    bpy.ops.mesh.primitive_cube_add(size=1, location=((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
    o = bpy.context.object
    o.scale = (x1 - x0, y1 - y0, z1 - z0)
    m = bpy.data.materials.new('water'); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = kit.lin('#8cc0c4'); b.inputs['Roughness'].default_value = 0.1
    b.inputs['Alpha'].default_value = 0.5
    o.data.materials.append(m); o.visible_shadow = False
sc.render.filepath = os.path.abspath(out)
bpy.ops.render.render(write_still=True)
print('DONE s', round(time.time() - t, 1))
