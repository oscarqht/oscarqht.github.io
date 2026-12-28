# oscarqht.github.io

**A shelf of tiny worlds** is Oscar's personal project portfolio, published with GitHub Pages.

Each project is a small clay-like model, and all three stand together on one wooden shelf. Drag one to turn it: the body lags behind, twists and wobbles like jelly. Click or tap it to open a larger view with tilt and zoom.

| Project | Diorama | Repository |
| --- | --- | --- |
| Captain Kopi | Marina Bay: the captain waving in front of his kopi stall, the Merlion spouting into the bay, a seaplane on clear water, shophouses and Marina Bay Sands | [oscarqht/captain-kopi](https://github.com/oscarqht/captain-kopi) |
| Little Wander | Mossy forest: the small purple triangle on a lantern-lit path, with a footbridge, a waterfall, a round door and a pond | [oscarqht/little-wander](https://github.com/oscarqht/little-wander) |
| Voxelume | Voxelume's own Sakura Cottage schematic, rebuilt in clay blocks | [oscarqht/voxelume](https://github.com/oscarqht/voxelume) |

## How it works

- **Models and light:** each world is modelled by a Python script in Blender. Cycles then traces the light once and bakes it into a single texture, so the page shows soft, ray-traced shading without lighting anything live.
- **Water:** drawn live in the browser. It bends what you see through it, tints with real depth, mirrors the scenery, and carries ripples, drifting light and floating boats.
- **One shelf:** a single camera looks at the whole shelf, and each model is drawn through its own window onto that view. `styles.css` holds the camera and each model's place; it draws the wood and lays the shadows flat on it, and `js/stage.js` reads the same numbers. Phones give each model its own short shelf.
- **Jelly:** every material shares one vertex shader that leans, twists, squashes and dents the model.
- **Keyboard:** Tab to a diorama, use ←/→ to turn it, and Enter to open it. In the larger view, ↑/↓ tilt it and Esc returns to the page.
- **Reduced motion:** with `prefers-reduced-motion`, the sway, wobble and spin momentum are off and the water stands still.
- **Fallback:** without WebGL or JavaScript, each diorama shows a still image of itself.

## Structure

```
index.html                    Page markup and the enlarged viewer dialog
styles.css                    All styling
js/main.js                    Loads each world when it nears the screen and runs the viewer
js/stage.js                   Rendering passes, framing, drag controls and jelly motion
js/materials.js               Shaders: baked clay, water, waterfall, glows
js/worlds.js                  Live details of each world: ripples, waterfall, glows, petals
js/world-data.js              Positions exported from Blender (generated)
js/vendor/                    The parts of three.js r188 listed in three-entry.js
assets/worlds/                Per world: model (.glb), baked light (2K and 4K), shadow, water light
assets/dioramas/*.webp        Still images used as the fallback (`-shelf`: as seen on the shared shelf)
assets/fonts/                 Klee One (latin, SIL OFL)
tools/blender/                The scenes, shared modelling kit, preview and bake scripts
tools/pack.py                 Turns bakes into the files in assets/worlds
```

There's no build step for the site itself. Plain ES modules load straight from `js/`.

## Preview locally

```sh
python3 -m http.server 4317
```

Then open http://127.0.0.1:4317/. Use a local server rather than opening the file directly, because browsers don't load ES modules from `file://`.

## Publish

Push to the default branch of `oscarqht/oscarqht.github.io`, then turn on **Settings → Pages → Deploy from a branch** (root folder). The site is served at https://oscarqht.github.io/.

## Changing or adding a world

Needs Blender 5.1, Python with NumPy and Pillow, and `gltf-transform` (`npm i -g @gltf-transform/cli`). The bake also uses `xatlas` to unwrap the models. Install it once for Blender's own Python: `pip install --target tools/blender/lib --python-version 3.13 --only-binary :all: --no-deps xatlas`. The scripts use the Metal GPU backend and the macOS Arial Rounded font; change `studio()` and `FONT` in `tools/blender/kit.py` for other systems.

```sh
blender -b -P tools/blender/preview.py -- captain_kopi preview.png     # quick look, a few seconds
blender -b -P tools/blender/bake.py -- captain_kopi bakes 4096 80      # full light bake, several minutes
python tools/pack.py bakes                                             # writes assets/worlds and js/world-data.js
```

1. Add `tools/blender/<name>.py` with a `build()` that returns a `World`. Keep the base inside x and y from −2 to 2, about 4 tall at most, with water in the front right corner.
2. Set `w.detail` above 1 around small shapes that need a sharper texture, and below 1 for large plain ones.
3. Bake and pack it, then describe its live details in `js/worlds.js`.
4. Copy one `<li class="world">` block in `index.html`, then give the new model its `--x` and `--z` in `styles.css` and widen the shelf there (`--u`, `--half`, `--fit` and the grid columns). For the stills, run `window.__tinyWorlds[i].stage.capture()` in the browser console, once at phone width and once at desktop width, and save the results as `<name>.webp` and `<name>-shelf.webp` in `assets/dioramas/`.

The captain and the Merlion are the game's own models. To copy them again after they change in [captain-kopi](https://github.com/oscarqht/captain-kopi), run `npm install` in that checkout, then:

```sh
node tools/blender/captain-kopi-models.mjs ../captain-kopi    # writes captain-kopi-models.json.gz
```

## Updating three.js

`js/vendor/three.bundle.min.js` is built from `js/vendor/three-entry.js`. If you need something from three.js that isn't listed there, add it to the entry file, then rebuild in any folder that has `three` and `esbuild` installed:

```sh
esbuild three-entry.js --bundle --format=esm --minify --outfile=three.bundle.min.js
```
