"""Turn the Blender bakes into web assets.

python tools/pack.py <bake dir> [world ...]   (needs numpy and Pillow, and gltf-transform on PATH)
"""
import json
import os
import subprocess
import sys

import numpy as np
from PIL import Image

src, names = sys.argv[1], sys.argv[2:] or ['captain_kopi', 'little_wander', 'voxelume', 'revenge_of_the_sip', 'battle_of_enfeil', 'anime_world_skill']
out = os.path.join(os.path.dirname(__file__), '..', 'assets', 'worlds')
os.makedirs(out, exist_ok=True)


def srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - 0.055)


def fit(c, top):
    """Bring light into 0..1 of `top`. Anything brighter keeps its colour."""
    return np.maximum(c, 0) / np.maximum(c.max(-1, keepdims=True), top)


for name in names:
    slug = name.replace('_', '-')
    # Whole blocks of pixels, so the smaller textures keep the charts apart.
    # The page's shader (js/materials.js) knows how bright a full sky or lamp is.
    for kind, top, sizes in ('paint', 1, {4096: ('-4k', 84), 2048: ('', 86)}), ('sky', 1.6, {2048: ('', 82)}), ('lamps', 2, {1024: ('', 82)}):
        full = fit(np.load(f'{src}/{name}-{kind}.npy')[..., :3].astype(np.float32), top)
        for size, (suffix, quality) in sizes.items():
            n = len(full) // size
            if n:
                part = full.reshape(size, n, size, n, 3).mean((1, 3))
                Image.fromarray((srgb(part) * 255 + .5).astype(np.uint8)).save(f'{out}/{slug}-{kind}{suffix}.webp', quality=quality, method=6)

    # The model's shadow as a see-through brown picture: how much darker the
    # table is than its open corners, fading out before the picture ends.
    t = np.load(f'{src}/{name}-table.npy')[..., :3].astype(np.float32).mean(-1)
    k = 512 // 16
    open_ = np.median(np.concatenate([t[:k, :k].ravel(), t[:k, -k:].ravel(), t[-k:, :k].ravel(), t[-k:, -k:].ravel()]))
    dark = np.clip(1 - np.clip(t / open_, 0, 1) ** (1 / 1.5), 0, 1)
    q = np.abs((np.arange(len(dark)) + .5) / len(dark) * 2 - 1)
    edge = np.clip((1 - np.maximum(q[:, None], q[None])) / .2, 0, 1)
    a = (dark * .8 * edge * edge * (3 - 2 * edge))[..., None]
    tint = np.array([.60, .40, .23]) * (1 - a) + np.array([.33, .20, .15]) * a
    Image.fromarray((np.concatenate([tint, a], -1) * 255 + .5).astype(np.uint8), 'RGBA').save(f'{out}/{slug}-shadow.webp', quality=90, method=6)

    # Room light on the water, where there is any.
    if os.path.exists(f'{src}/{name}-surface.npy'):
        s = np.load(f'{src}/{name}-surface.npy')[..., :3].astype(np.float32)
        s = s / np.percentile(s.mean(-1), 97)
        Image.fromarray((srgb(np.clip(s, 0, 1)) * 255 + .5).astype(np.uint8)).resize((256, 256), Image.LANCZOS).save(f'{out}/{slug}-surface.webp', quality=88, method=6)
    subprocess.run(['gltf-transform', 'meshopt', f'{src}/{name}.glb', f'{out}/{slug}.glb', '--level', 'high',
                    '--quantize-position', '14', '--quantize-normal', '8', '--quantize-texcoord', '16'], check=True, stdout=subprocess.DEVNULL)
    print(name, {f: os.path.getsize(f'{out}/{f}') // 1024 for f in sorted(os.listdir(out)) if f.startswith(slug)})

# Positions the page needs for live water, floating parts and lamp glows.
# Worlds without a fresh bake keep what they had.
path = os.path.join(os.path.dirname(__file__), '..', 'js', 'world-data.js')
data = json.loads(open(path).read().split('export default ')[1].rstrip(';\n')) if os.path.exists(path) else {}
data.update({n.replace('_', '-'): json.load(open(f'{src}/{n}.json')) for n in ('captain_kopi', 'little_wander', 'voxelume', 'revenge_of_the_sip', 'battle_of_enfeil', 'anime_world_skill') if os.path.exists(f'{src}/{n}.json')})
with open(path, 'w') as f:
    f.write('// Written by tools/pack.py from the Blender scenes.\nexport default ' + json.dumps(data, indent=1, separators=(',', ':')).replace('\n   ', '').replace('\n  ]', ']') + ';\n')
