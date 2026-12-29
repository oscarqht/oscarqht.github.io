// Copies Okimora, a landing craft, the Stone Burner, field gear, rocks and
// soldiers out of Battle of Enfeil, so battle_of_enfeil.py can rebuild them in
// clay. The soldiers are posed here, by the game's own animation code.
//
// node tools/blender/battle-of-enfeil-models.mjs <checkout>    (Node 22.18 or later, no packages needed)

import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const game = resolve(process.argv[2] ?? '');
const { B, BONES, Rig, makePose } = await import(pathToFileURL(join(game, 'src', 'actors', 'rig.ts')).href);

// The game's paints by number, as listed in its src/render/materials.ts.
const SOLDIER = [, 'armour', 'cloth', 'rubber', 'glass', 'steel', 'lamp', 'gun'];
const SHIP = [, 'hull', 'frame', 'rubber', 'glass', 'steel', 'beacon', 'jet'];
const PROPS = [, 'painted', 'gun', 'rubber', 'glass', 'steel', 'lamp', 'ember', 'rock'];
const WEAPON = [, 'stone', 'raw', 'ember'];

const round = (v) => Math.round(v * 1e3) / 1e3;

/** The meshes of a .glb by name: plain arrays, without a loader. */
function open(name) {
  const file = readFileSync(join(game, 'public', 'assets', 'models', `${name}.glb`));
  const length = file.readUInt32LE(12), gltf = JSON.parse(file.subarray(20, 20 + length)), bin = file.subarray(28 + length);
  const read = (index) => {
    const { bufferView, byteOffset = 0, componentType, count, type } = gltf.accessors[index], view = gltf.bufferViews[bufferView];
    const [size, get] = { 5121: [1, 'readUInt8'], 5123: [2, 'readUInt16LE'], 5125: [4, 'readUInt32LE'], 5126: [4, 'readFloatLE'] }[componentType];
    const wide = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[type], from = (view.byteOffset ?? 0) + byteOffset, step = view.byteStride ?? size * wide;
    return Array.from({ length: count * wide }, (_, i) => bin[get](from + Math.floor(i / wide) * step + (i % wide) * size));
  };
  const meshes = {};
  for (const node of gltf.nodes) {
    if (node.mesh === undefined) continue;
    const { attributes: a, indices } = gltf.meshes[node.mesh].primitives[0];
    meshes[node.name] = { p: read(a.POSITION), data: read(a.COLOR_0), i: read(indices), joints: a.JOINTS_0 && read(a.JOINTS_0), weights: a.WEIGHTS_0 && read(a.WEIGHTS_0) };
  }
  return { meshes, extras: { ...gltf.scenes[0].extras, ...gltf.extras } };
}

/** Weld the points, and sort the triangles by paint. */
function copy({ p, data, i }, paints) {
  const seen = new Map(), points = [], weld = [], faces = {};
  for (let v = 0; v < p.length; v += 3) {
    const at = [round(p[v]), round(p[v + 1]), round(p[v + 2])], key = at.join();
    if (!seen.has(key)) { seen.set(key, points.length / 3); points.push(...at); }
    weld.push(seen.get(key));
  }
  for (let k = 0; k < i.length; k += 3) {
    const tri = [weld[i[k]], weld[i[k + 1]], weld[i[k + 2]]];
    if (new Set(tri).size === 3) (faces[paints[Math.round(data[i[k] * 4 + 3] / 16)]] ??= []).push(...tri);
  }
  return { points, faces };
}

const [weapon, ship, props, soldier] = ['weapon', 'dropship', 'props', 'soldier'].map(open);

/** One soldier, bent into a pose. Also says where the hands ended up. */
function pose(options) {
  const rig = new Rig(soldier.extras), bones = new Float32Array(BONES * 12);
  rig.solve(Object.assign(makePose(() => 0), { breath: 0, seed: 0.5 }, options), bones, 0);
  const { p, joints, weights, ...rest } = soldier.meshes.lod2, total = (v) => weights[v] + weights[v + 1] + weights[v + 2] + weights[v + 3];
  const bent = Array.from({ length: p.length }, (_, n) => {
    const v = (n - (n % 3)) / 3 * 4, at = p.slice(n - (n % 3), n - (n % 3) + 3);
    let sum = 0;
    for (let k = v; k < v + 4; k++) {
      const m = joints[k] * 12 + (n % 3) * 4;
      sum += (weights[k] / total(v)) * (bones[m] * at[0] + bones[m + 1] * at[1] + bones[m + 2] * at[2] + bones[m + 3]);
    }
    return sum;
  });
  return { ...copy({ p: bent, ...rest }, SOLDIER), hands: [B.handR, B.handL].map((b) => Array.from(rig.P[b], round)) };
}

const at = (x, y, z) => ({ p: [x, y, z], hand: [0, 0.25, -1], bar: [x > 0 ? 1 : -1, 0, 0] });
const data = {
  // Okimora's outline and firing ports: each port's place, then the way it faces.
  ports: weapon.extras.ports,
  stone: copy(weapon.meshes.stone1, WEAPON),
  craft: copy(ship.meshes.ship1, SHIP),
  ramp: copy(ship.meshes.ramp, SHIP),
  ...Object.fromEntries(['sled1', 'barricade0', 'crate0', 'rockA1', 'rockB1', 'rockD1'].map((name) => [name.slice(0, -1), copy(props.meshes[name], PROPS)])),
  haulA: pose({ haul: 1, speed: 1.7, phase: 0.06, gun: false, lean: 0.12 }),
  haulB: pose({ haul: 1, speed: 1.7, phase: 0.52, gun: false, lean: 0.12, lookYaw: 0.25 }),
  push: pose({ speed: 1.5, phase: 0.3, gun: false, lean: 0.42, grip: 1, gripR: at(0.27, 1.02, -0.72), gripL: at(-0.27, 1.02, -0.72) }),
  guard: pose({ aim: 1, speed: 1.3, phase: 0.1, crouch: 0.25, lookPitch: 0.42 }),
  kneel: pose({ aim: 1, crouch: 1, lookPitch: 0.4 }),
};
writeFileSync(new URL('battle-of-enfeil-models.json.gz', import.meta.url), gzipSync(JSON.stringify(data), { level: 9 }));
for (const [name, { faces }] of Object.entries(data)) {
  if (faces) console.log(name.padEnd(11), Object.entries(faces).map(([paint, f]) => `${paint} ${f.length / 3}`).join(', '));
}
