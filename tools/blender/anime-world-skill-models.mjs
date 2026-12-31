// Copies Dawn Boulevard (晨光大道) out of the anime-world skill, so
// anime_world_skill.py can rebuild it at the size of a toy. The skill's own engine
// lays the scene out, exactly as in the published world; this only notes what goes
// where.
//
// node tools/blender/anime-world-skill-models.mjs <checkout>
// (Node 22.15 or later, after `npm install` in the checkout's anime-world/assets/engine)

import { writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const skill = resolve(process.argv[2] ?? ''), engine = join(skill, 'anime-world', 'assets', 'engine', 'src', 'engine');
const load = (...path) => import(pathToFileURL(join(...path)).href);
// An example only holds its own files; the engine comes from the skill.
registerHooks({ resolve: (name, context, next) => (name.startsWith('./engine/') ? next(pathToFileURL(join(engine, name.slice(9))).href, context) : next(name, context)) });
// The engine draws its signs on a canvas. There are none on this road.
const pen = new Proxy({}, { get: () => () => ({ width: 0 }), set: () => true });
globalThis.document = { createElement: () => ({ getContext: () => pen }) };

const { Scene } = await load(engine, '..', '..', 'node_modules', 'three', 'build', 'three.module.js');
const { createKit } = await load(engine, 'kit.js');
const { default: scene } = await load(skill, 'examples', 'dawn-boulevard', 'src', 'scene.js');

const round = (v) => (typeof v === 'number' ? Math.round(v * 1e3) / 1e3 : Array.isArray(v) ? v.map(round) : v);
const kit = createKit(new Scene(), { H: scene.height, hill: scene.hill });

// Metres, x to the right, y up and z towards the viewer. A group is a thing
// with a place of its own (a lamp, a tower, the truck); its parts start there.
const roads = [], groups = [], loose = [], pads = [];
let open = null, inside = 0;
const note = (thing, name, write) => {
  const make = thing[name];
  thing[name] = function noted(...args) {
    // Only what the scene itself asks for, not what the engine makes of it.
    if (!inside) write(...round(args));
    inside++;
    try { return make.apply(this, args); } finally { inside--; }
  };
};
const { b } = kit, part = (...values) => (open ? open.parts : loose).push(values);
note(b, 'push', (x, y, z, turn = 0) => groups.push(open = { at: [x, y, z], turn, parts: [] }));
note(b, 'pop', () => { open = null; });
note(b, 'box', (x, y, z, w, h, d, colour, { rz = 0 } = {}) => part('box', [x, y, z], [w, h, d], colour, rz));
note(b, 'cyl', (from, to, r0, r1, _, colour) => part('tube', [from, to], [r0, r1], colour));
note(b, 'tube', (points, r, _, colour) => part('tube', points, Array.isArray(r) ? r : points.map(() => r), colour));
note(b, 'sph', (x, y, z, rx, ry, rz, _, __, colour) => part('ball', [x, y, z], [rx, ry, rz], colour));
note(b, 'quad', (p, q, r, s, colour) => part('leaf', [p, q, r, s], colour));
// Trees and bushes stand closer together on the toy, so their places are its own.
for (const name of ['tree', 'bush']) note(kit, name, () => {});
note(kit, 'blob', (x, y, z, rx, ry, rz) => pads.push([[x, y, z], [rx, ry, rz]]));
const road = kit.road;
kit.road = (path, options) => { roads.push({ x: round(path.pts[0][0]), half: round(options.half), colour: options.color }); return road(path, options); };
// So are the ground and the grass, and there are no far hills. These come last in
// the scene, so leaving them out moves nothing else.
kit.ground = kit.turf = kit.range = () => {};
const palettes = [], { of } = kit.pal;
kit.pal.of = (colours) => { palettes.push(colours); return of(colours); };
scene.build(kit);

// Long rows of the same block (kerbs, lines, drains): note one of them, and
// where the others stand, as far as the towers.
const rows = new Map(), rest = [];
for (const item of loose) {
  const [kind, [x, y, z], size, colour] = item, key = `${x} ${y}`;
  if (kind !== 'box') { rest.push(item); continue; }
  if (!rows.has(key)) rows.set(key, { x, y, size, colour, z: [] });
  if (z > -160) rows.get(key).z.push(z);
}
// What is left are the young trees: a trunk, eight twigs and three stakes each,
// with two pads of leaves to every twig.
const saplings = [];
for (const [, points, r] of rest) {
  if (points.length === 4) saplings.push({ at: points[0], trunk: [points, r], twigs: [], stakes: [], pads: pads.splice(0, 16) });
  else saplings.at(-1)[points.length === 3 ? 'twigs' : 'stakes'].push([points, r]);
}
const has = (group, kind) => group.parts.some(([k]) => k === kind), tall = (group) => Math.max(...group.parts.map(([, , size]) => size[1]));
const things = groups.filter((group) => has(group, 'box'));
const data = {
  roads, rows: [...rows.values()],
  lamps: things.filter((group) => has(group, 'ball')),
  towers: things.filter((group) => !has(group, 'tube') && tall(group) > 10),
  truck: things.find((group) => has(group, 'tube') && !has(group, 'ball')),
  leaves: groups.filter((group) => has(group, 'leaf')).map(({ at, turn, parts: [[, points, colour]] }) => [at, turn, points[2][0], colour]),
  saplings,
  palettes: Object.fromEntries(['shrubs', 'grove', 'shade', 'sapling'].map((name, i) => [name, palettes[i]])),
};
writeFileSync(new URL('anime-world-skill-models.json.gz', import.meta.url), gzipSync(JSON.stringify(data), { level: 9 }));
for (const [name, list] of Object.entries(data)) if (Array.isArray(list)) console.log(name.padEnd(9), list.length);
