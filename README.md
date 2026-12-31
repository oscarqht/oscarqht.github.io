# oscarqht.github.io

**A shelf of tiny worlds** is Oscar's personal project portfolio, published with GitHub Pages.

Each project is a small handmade-looking model on one of two wooden shelves. Drag sideways anywhere on the wall, wood or models to see the shelves from another angle. The view coasts briefly after a quick drag. Click or tap a model to look closer. There, drag anywhere to go all the way around it and to look from higher or lower, with the room, the light and the shadows turning along, and scroll or pinch to zoom. Going back restores its place and keeps the shelf angle.

| Project | Diorama | Repository |
| --- | --- | --- |
| Captain Kopi | Marina Bay: the captain waving in front of his kopi stall, the Merlion spouting into the bay, a seaplane on clear water, shophouses and Marina Bay Sands | [oscarqht/captain-kopi](https://github.com/oscarqht/captain-kopi) |
| Little Wander | Mossy forest: the small purple triangle on a lantern-lit path, with a footbridge, a waterfall, a round door and a pond | [oscarqht/little-wander](https://github.com/oscarqht/little-wander) |
| Anime World Skill | Dawn Boulevard (晨光大道), the skill's example world, painted the way the skill paints: lamps with two arms, young trees on stakes, a hedge, a meadow and a wall of leafy trees line a wide road, shafts of sunlight fall between them, and a delivery truck heads for two far towers under one great cloud | [oscarqht/anime-world-skill](https://github.com/oscarqht/anime-world-skill) |
| Voxelume | Voxelume's own Sakura Cottage schematic, rebuilt in clay blocks | [oscarqht/voxelume](https://github.com/oscarqht/voxelume) |
| Captain Kopi: Revenge of the Sip | The Serious edition: Sirocco banks past the armoured warship Bardiche, above half a globe of the city planet Tessera, covered in ring cities and golden roads | [oscarqht/Revenge-of-the-Sip](https://github.com/oscarqht/Revenge-of-the-Sip) |
| Battle of Enfeil | The Stone Burner mission: Okimora, a giant upright stone with six firing ports, floats inside its blue shield over a muddy beach while soldiers haul the Stone Burner towards it, past their landing craft and burning wreckage | [oscarqht/battle-of-enfeil](https://github.com/oscarqht/battle-of-enfeil) |

## Screenshots

![Six dioramas on two wooden shelves, three to each, in morning light](assets/screenshots/shelf-morning.jpg)

| Sunset | Moonlight |
| --- | --- |
| ![The shelf in warm sunset light](assets/screenshots/shelf-sunset.jpg) | ![The shelf under moonlight with miniature lamps glowing](assets/screenshots/shelf-moonlight.jpg) |

| Captain Kopi close-up | Little Wander close-up |
| --- | --- |
| ![The Captain Kopi viewer in daylight, with ripples across Marina Bay](assets/screenshots/captain-kopi-viewer.jpg) | ![The Little Wander viewer under moonlight, with lanterns along the forest path](assets/screenshots/little-wander-viewer.jpg) |

| Anime World Skill close-up | Anime World Skill by moonlight |
| --- | --- |
| ![The Anime World Skill viewer in daylight, with sunlit trees and grass along a warm grey boulevard and a towering cream and blue cloud at its end](assets/screenshots/anime-world-skill-viewer.jpg) | ![The Anime World Skill viewer under moonlight, with warm lamplight along the blue boulevard and a moonlit cloud behind it](assets/screenshots/anime-world-skill-moonlight.jpg) |

| Captain Kopi: Revenge of the Sip close-up | Battle of Enfeil close-up |
| --- | --- |
| ![The Revenge of the Sip viewer in daylight, with Sirocco banking past Bardiche above Tessera](assets/screenshots/revenge-of-the-sip-viewer.jpg) | ![The Battle of Enfeil viewer in daylight, with Okimora inside its blue shield, the squad hauling the Stone Burner under fire and a piece of wreckage burning](assets/screenshots/battle-of-enfeil-viewer.jpg) |

### Phone layout

<img src="assets/screenshots/shelf-phone.jpg" width="390" alt="The dioramas stacked vertically on a phone, with the time-of-day controls open">

## How it works

- **Models:** each world is modelled by a Python script in Blender. Cycles bakes three textures: the painted colours, the soft light that reaches each spot from the whole room, and the glow of the lamps.
- **Sun and moon:** drawn live. The light passes a window and a dense tree on the left on its way in, so leaf and window shadows drift over the wall, the wood and the models in one unbroken pattern, with misty beams between the leaves. Every model casts a real shadow.
- **Time of day:** the round button at the top right opens a slider that runs from dawn through noon and sunset to moonlight. A manual time is remembered until you choose **Follow device time**.
- **Local weather:** on load and every 15 minutes in **Automatic** mode, [GeoJS](https://www.geojs.io/) estimates the area from the connection IP. The browser sends coordinates rounded to one decimal place to [Open-Meteo](https://open-meteo.com/) for the current weather code ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). VPNs and mobile networks can shift the estimate. Clouds and fog use the dry scene. Failed lookups keep the last result or start clear. The browser remembers the last weather choice. Manual weather pauses requests, even after a reload, until you choose **Automatic** again.
- **Weather:** rain, a heavy storm or snow, chosen in the same panel and kept for your next visit, only change the light that comes through the window. Drops of all sizes, most of them tiny, slide down the glass at their own pace, each with a dark rim and a bright middle, storm water comes down in sheets with an occasional flash of lightning, and snowflakes drift past while snow lies on the window's bars. Their light and shadow fall on the wall, the wood and the models together with the window's own.
- **Water:** one set of waves does everything. It bends the view of what is underneath, gathers the sunlight into moving lines on the bed, tints it with the distance travelled, throws ripples back onto nearby walls, and mirrors the scenery and the sunlit wall. Light that crosses a pool lands on the shelf tinted.
- **Shield and fire:** also drawn live. The shield is a clear blue shell that gets denser towards its outline, and the flames and smoke are flat pictures made of moving noise that always face the viewer. Okimora's ports fire at random around the soldiers. The Blender scene works out beforehand what each bolt hits, so the sparks fly from the right spot and no soldier is hit.
- **Painted world:** Anime World Skill is the one diorama that isn't clay. Its road, lamps and trunks come from Blender like everything else, but `js/anime.js` paints them as the skill does, in two clear tones with blue shade. It grows the leaves from cards that take their light from the crown they belong to, and the grass from blades that share one field of light with the ground. The cloud is a real volume, lit again whenever the sun moves. Bright spots glow, and shafts of light fall wherever the trees let the sun through. The sun, the window's shadows and the exposure are the same as on the clay, so it is as bright and as warm as its neighbours. Only the tint of the shade and the strength of the glow change with the hour and the weather.
- **Shelves:** the camera orbits at a fixed distance and field of view. Each model is drawn through its own window onto that view. The heading and captions turn with the shelves. `styles.css` draws the wood and sets the camera and model positions that `js/stage.js` and `js/room.js` use for the models and light. Three models share each shelf on desktop. Phones give each model its own short shelf with room for both ends to swing into view.
- **Enlarged view:** here too the camera moves and the model stands still, so its light and shadows stay where they were on the shelf. The wall behind the shelves goes on around the model as a room with wide round corners. The part of it between the camera and the model is left out, and the sunny wall lights the back of the model a little.
- **Scrolling:** the shelves keep their size and the page scrolls when they don't fit. The light is drawn onto the page itself, so windows, leaves and shadows stay on the wall and the wood. Between two shelves the pattern on the wall runs on without a seam.
- **Model motion:** the miniature holds its angle at rest, while effects such as rippling water, fire and drifting clouds keep moving. Opening and closing the viewer smoothly moves the miniature between the shelf and the enlarged view.
- **Keyboard:** Use ←/→ to turn the shelves. Tab to a diorama and press Enter or Space to open it. In the larger view, ←/→ go around the model, ↑/↓ look from lower or higher and Esc returns to the page.
- **Sharing:** the open diorama is kept in the address as `?world=<slug>` (for example `/?world=voxelume`), so a copied link opens straight on that model. The browser's Back button closes the larger view, and stepping to the previous or next model updates the address without adding to the history.
- **Reduced motion:** with `prefers-reduced-motion`, the viewer opens and closes instantly, momentum is off, water, clouds and leaf shadows hold still, and Okimora holds its fire.
- **Fallback:** without WebGL or JavaScript, each diorama shows a still image of itself.

## Structure

```
index.html                    Page markup and the enlarged viewer dialog
styles.css                    All styling
js/main.js                    Loads each world when it nears the screen and runs the viewer
js/shelf.js                   Shared shelf camera angle, drag gestures, momentum and keyboard controls
js/stage.js                   Rendering passes, framing and the camera around the enlarged model
js/materials.js               Shaders: clay, water, waterfall, shield, bolts, glows, fire
js/anime.js                   The painted look of Anime World Skill: leaves, grass, cloud, glow, shafts of light
js/daylight.js                The hours: where the sun and moon stand and the colour of their light
js/sunlight.js                Shared light: window, leaves, beams, shadows, waves and the walls of the room
js/room.js                    Light and shadow on the wall, the shelf and the room of the enlarged view
js/time-panel.js              The time of day button and panel
js/worlds.js                  Live details of each world: ripples, waterfall, glows, petals, shield, bolts, fire
js/world-data.js              Positions exported from Blender (generated)
js/vendor/                    The parts of three.js r188 listed in three-entry.js
assets/worlds/                Per world: model (.glb), paint (2K and 4K), room light, lamps, water light, still shadow
assets/dioramas/*.webp        Still images used as the fallback (`-shelf`: as seen on the shared shelf)
assets/fonts/                 Klee One (latin, SIL OFL)
tools/blender/                The scenes, shared modelling kit, preview and bake scripts
tools/blender/*-models.mjs    Copy models out of the games, for the scenes that use them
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

Needs Blender 5.1, Python with NumPy and Pillow, and `gltf-transform` (`npm i -g @gltf-transform/cli`). The bake also uses `xatlas` to unwrap the models. Install it once for Blender's own Python: `pip install --target tools/blender/lib --python-version 3.13 --only-binary :all: --no-deps xatlas`. To change the light itself, edit the table in `js/daylight.js`; no new bake is needed. The scripts use the Metal GPU backend and the macOS Arial Rounded font; change `studio()` and `FONT` in `tools/blender/kit.py` for other systems.

```sh
blender -b -P tools/blender/preview.py -- captain_kopi preview.png     # quick look, a few seconds
blender -b -P tools/blender/bake.py -- captain_kopi bakes 4096 80      # full bake, up to half an hour
python tools/pack.py bakes                                             # writes assets/worlds and js/world-data.js
```

1. Add `tools/blender/<name>.py` with a `build()` that returns a `World`. Keep the base inside x and y from −2 to 2, about 4 tall at most. Water usually goes in the front right corner; set `w.water` to `None` to do without. For a round base, add `round: true` in `js/worlds.js`.
2. Set `w.detail` above 1 around small shapes that need a sharper texture, and below 1 for large plain ones.
3. Bake and pack it, then describe its live details in `js/worlds.js`.
4. Copy one `<li class="world">` block in `index.html`. `styles.css` puts three models on a shelf, and the first of them draws the board; a shelf with fewer needs its own `--x`, `--z` and grid columns there. Raise `MOST` in `js/room.js` to the number of models, and add the name to the lists in `tools/pack.py`. For the stills, run `window.__tinyWorlds[i].stage.capture()` in the browser console, once at phone width and once at desktop width, and save the results as `<name>.webp` and `<name>-shelf.webp` in `assets/dioramas/`.

The captain and the Merlion are the game's own models. To copy them again after they change in [captain-kopi](https://github.com/oscarqht/captain-kopi), run `npm install` in that checkout, then:

```sh
node tools/blender/captain-kopi-models.mjs ../captain-kopi    # writes captain-kopi-models.json.gz
```

Sirocco and Bardiche come from [Revenge-of-the-Sip](https://github.com/oscarqht/Revenge-of-the-Sip) in the same way. The script leaves out the small machinery on their hulls, which would only be noise at this size:

```sh
node tools/blender/revenge-of-the-sip-models.mjs ../Revenge-of-the-Sip    # writes revenge-of-the-sip-models.json.gz
```

Everything on the beach but the ground comes from [battle-of-enfeil](https://github.com/oscarqht/battle-of-enfeil). Its script needs Node.js 22.18 or later but no `npm install`, and poses the soldiers with the game's own animation code:

```sh
node tools/blender/battle-of-enfeil-models.mjs ../battle-of-enfeil    # writes battle-of-enfeil-models.json.gz
```

Dawn Boulevard is laid out by the engine of [anime-world-skill](https://github.com/oscarqht/anime-world-skill), and its script notes the size, place and colour of everything on the road. The scene leaves out leaves, grass and clouds; it hands the page a list of what grows where (`w.plants`), so `js/anime.js` can be changed without a new bake. Run `npm install` in that checkout's `anime-world/assets/engine`, then, with Node.js 22.15 or later:

```sh
node tools/blender/anime-world-skill-models.mjs ../anime-world-skill    # writes anime-world-skill-models.json.gz
```

## Updating three.js

`js/vendor/three.bundle.min.js` is built from `js/vendor/three-entry.js`. If you need something from three.js that isn't listed there, add it to the entry file, then rebuild in any folder that has `three` and `esbuild` installed:

```sh
esbuild three-entry.js --bundle --format=esm --minify --outfile=three.bundle.min.js
```
